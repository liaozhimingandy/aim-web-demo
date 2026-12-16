import { chromium } from 'playwright';
import fs from 'fs';
const token = fs.readFileSync('reports/u1.token.txt','utf8').trim();
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read','clipboard-write'] });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
const results = [];
async function step(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); console.log('PASS', name); }
  catch (e) { results.push({ name, status: 'FAIL', error: e.message.split('\n').slice(0,3).join(' | ') }); console.log('FAIL', name, e.message.split('\n')[0]); }
}
const shot = async n => page.screenshot({ path: `reports/screenshots/product-${n}.png`, fullPage: false });
const cid = 'si_u_demo2_20261217_u_demo_20261217';

await step('token 登录', async () => {
  await page.goto('http://localhost:5173/login', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '直接填 Token' }).click();
  await page.getByLabel('用户 Token').fill(token);
  await page.getByRole('button', { name: '用 Token 进入' }).click();
  await page.waitForURL(/\/app\/conversations/, { timeout: 30000 });
  await page.waitForTimeout(2000);
});
await shot('conversations');

await step('会话右键置顶/取消置顶', async () => {
  await page.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=u_demo2_20261217`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const item = page.locator('.MuiListItemButton-root').filter({ hasText: '测试好友' }).first();
  await item.click({ button: 'right' });
  await page.getByRole('menu').waitFor({ timeout: 5000 });
  if (await page.getByRole('menuitem', { name: '取消置顶' }).isVisible().catch(() => false)) {
    await page.getByRole('menuitem', { name: '取消置顶' }).click();
    await page.waitForTimeout(1500);
    await item.click({ button: 'right' });
  }
  const pin = page.getByRole('menuitem', { name: '置顶会话' });
  await pin.waitFor({ timeout: 5000 });
  await pin.click();
  await page.waitForTimeout(1800);
  const err = await page.locator('.MuiAlert-message').allInnerTexts();
  if (err.some(t => t.includes('失败') || t.includes('不支持'))) throw new Error(err.join(' | '));
  await item.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '取消置顶' }).waitFor({ timeout: 5000 });
  await page.keyboard.press('Escape');
});
await shot('chat');

await step('Emoji 面板并发送带表情消息', async () => {
  await page.getByRole('button', { name: '表情与贴纸' }).click();
  await page.getByTestId('emoji-picker').waitFor({ timeout: 5000 });
  await shot('emoji-picker');
  await page.getByTestId('emoji-picker').getByRole('button', { name: '😀' }).click();
  const input = page.getByPlaceholder(/发送消息给/);
  await input.click();
  await input.pressSequentially(' 产品化联调消息');
  await input.press('Enter');
  await page.getByText('😀 产品化联调消息', { exact: true }).last().waitFor({ timeout: 15000 });
});

await step('消息右键回复并发送', async () => {
  await page.getByText('😀 产品化联调消息', { exact: true }).last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: '回复' }).click();
  const input = page.getByPlaceholder(/发送消息给/);
  await input.fill('收到，这是一条引用回复');
  await input.press('Enter');
  await page.getByText('收到，这是一条引用回复').last().waitFor({ timeout: 15000 });
  await shot('reply');
});

await step('会话内搜索 Ctrl+F', async () => {
  await page.keyboard.press('Control+f');
  await page.waitForTimeout(500);
  if (!(await page.getByText('搜索聊天记录').isVisible().catch(() => false))) {
    await page.getByRole('button', { name: '搜索聊天记录' }).click();
  }
  await page.getByText('搜索聊天记录').waitFor({ timeout: 5000 });
  await page.getByLabel('关键词').fill('产品化联调');
  await page.getByRole('button', { name: /搜索/ }).last().click();
  await page.waitForTimeout(2000);
  await page.locator('text=产品化联调消息').last().waitFor({ timeout: 5000 });
  await page.keyboard.press('Escape');
});

await step('全局搜索 Ctrl+K', async () => {
  await page.keyboard.press('Control+k');
  const box = page.getByPlaceholder(/全局搜索/);
  await box.waitFor({ timeout: 5000 });
  await box.fill('测试');
  await page.waitForTimeout(2000);
  await shot('global-search');
  await page.keyboard.press('Escape');
});

await step('联系人备注保存', async () => {
  await page.goto('http://localhost:5173/app/contacts', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await page.getByText(/^测试好友/).first().click();
  await page.getByText('好友资料').waitFor({ timeout: 5000 });
  const remark = page.getByPlaceholder('设置备注名');
  await remark.fill('测试好友-备注');
  await page.getByRole('dialog').getByRole('button', { name: '保存', exact: true }).click();
  await page.getByText('备注已保存').waitFor({ timeout: 8000 });
  await shot('contacts-remark');
  await page.keyboard.press('Escape');
});

await step('个人设置切换深色模式', async () => {
  await page.goto('http://localhost:5173/app/settings', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.getByLabel('深色模式').check();
  await page.waitForTimeout(1200);
  await shot('settings-dark');
  await page.getByLabel('浅色模式').check();
  await page.waitForTimeout(500);
});

await step('群组资料编辑保存与进入群聊', async () => {
  await page.goto('http://localhost:5173/app/groups', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await page.getByText('产品测试群', { exact: true }).first().click();
  await page.getByText('群组详情').waitFor({ timeout: 5000 });
  await page.getByLabel('群公告', { exact: true }).fill('产品测试群公告-联调更新');
  await page.getByRole('button', { name: '保存群资料' }).click();
  await page.getByText('群资料已保存').waitFor({ timeout: 8000 });
  await shot('groups-detail');
  await page.getByRole('dialog').getByRole('button', { name: '进入群聊' }).click();
  await page.waitForURL(/conversations\?c=sg_g_demo_product_1/, { timeout: 8000 });
  await page.getByText('产品测试群公告-联调更新').waitFor({ timeout: 8000 }).catch(()=>{});
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 10000 });
  await page.getByPlaceholder(/发送消息给/).fill('群聊联调消息');
  await page.getByPlaceholder(/发送消息给/).press('Enter');
  await page.getByText('群聊联调消息', { exact: true }).last().waitFor({ timeout: 15000 });
  await shot('group-chat');
});

await step('移动端视口检查', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=u_demo2_20261217`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  if (overflow) throw new Error('移动端出现横向滚动溢出');
  await shot('mobile-chat');
  await page.setViewportSize({ width: 1440, height: 900 });
});

console.log('RESULTS', JSON.stringify(results, null, 2));
console.log('CONSOLE_ERRORS', JSON.stringify(errors.filter(e => !e.includes('setAppSDKVersion')).slice(0,15), null, 2));
fs.writeFileSync('reports/product-e2e-results.json', JSON.stringify({ results, errors }, null, 2));
await browser.close();



import { chromium } from 'playwright';
import fs from 'fs';
const token = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const OLD = '测试好友-备注';
const NEW = '测试好友-备注R';
const results = [];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !m.text().includes('setAppSDKVersion')) errors.push(m.text().slice(0, 200)); });
async function step(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); console.log('PASS', name); }
  catch (e) { results.push({ name, status: 'FAIL', error: String(e).slice(0, 300) }); console.log('FAIL', name, String(e).slice(0, 200)); }
}
async function setRemark(value) {
  await page.goto('http://localhost:5173/app/contacts', { waitUntil: 'domcontentloaded' });
  await page.getByText(new RegExp('^测试好友-备注')).first().waitFor({ timeout: 15000 });
  await page.getByText(new RegExp('^测试好友-备注')).first().click();
  await page.getByText('好友资料').waitFor({ timeout: 5000 });
  await page.getByPlaceholder('设置备注名').fill(value);
  await page.getByRole('dialog').getByRole('button', { name: '保存', exact: true }).click();
  await page.getByText('备注已保存').waitFor({ timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
}
await page.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
await page.getByRole('button', { name: '直接填 Token' }).click();
await page.getByLabel('用户 Token').fill(token);
await page.getByRole('button', { name: '用 Token 进入' }).click();
await page.waitForURL(/\/app\/conversations/, { timeout: 30000 });
await page.waitForTimeout(2000);

try {
  await step('A 修改 B 的好友备注', async () => {
    await setRemark(NEW);
    const body = await page.locator('body').innerText();
    if (!body.includes(NEW)) throw new Error('通讯录未显示新备注');
  });
  await step('新备注同步到会话列表、聊天顶部与聊天详情', async () => {
    await page.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
    await page.getByText(NEW).first().waitFor({ timeout: 10000 });
    await page.locator('.MuiListItemButton-root').filter({ hasText: NEW }).first().click();
    await page.getByPlaceholder(`发送消息给 ${NEW}`).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '聊天详情' }).click();
    await page.getByRole('button', { name: '当前聊天' }).waitFor({ timeout: 5000 });
    const body = await page.locator('body').innerText();
    if (!body.includes(NEW)) throw new Error('聊天顶部/详情未显示新备注');
  });
  await step('新备注同步到好友资料卡', async () => {
    await page.goto('http://localhost:5173/app/contacts', { waitUntil: 'domcontentloaded' });
    await page.getByText(NEW).first().waitFor({ timeout: 10000 });
    await page.getByText(NEW).first().click();
    await page.getByRole('dialog').waitFor({ timeout: 5000 });
    const dialogText = await page.getByRole('dialog').innerText();
    if (!dialogText.includes(NEW)) throw new Error('资料卡未显示新备注');
    await page.keyboard.press('Escape');
  });
} finally {
  try {
    await setRemark(OLD);
    await page.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
    await page.getByText(OLD).first().waitFor({ timeout: 10000 });
    console.log('RESTORED', OLD);
  } catch (e) {
    console.log('RESTORE_FAILED', String(e).slice(0, 200));
  }
  await page.screenshot({ path: 'reports/screenshots/polish-remark-restored.png' });
  fs.writeFileSync('reports/polish-remark-results.json', JSON.stringify({ results, consoleErrors: errors }, null, 2));
  await browser.close();
}
import { chromium } from 'playwright';
import fs from 'fs';
const token1 = fs.readFileSync('reports/u1.token.txt','utf8').trim();
const token2 = fs.readFileSync('reports/u2.token.txt','utf8').trim();
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx1.newPage();
const errors = []; const results = [];
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
async function step(name, fn) { try { await fn(); results.push({name,status:'PASS'}); console.log('PASS', name); } catch(e) { results.push({name,status:'FAIL',error:e.message.split('\n')[0]}); console.log('FAIL', name, e.message.split('\n')[0]); } }
const shot = async n => page.screenshot({ path: `reports/screenshots/product-${n}.png` });
async function login(page, token) {
  await page.goto('http://localhost:5173/login', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '直接填 Token' }).click();
  await page.getByLabel('用户 Token').fill(token);
  await page.getByRole('button', { name: '用 Token 进入' }).click();
  await page.waitForURL(/\/app\/conversations/, { timeout: 30000 }); await page.waitForTimeout(2000);
}
const cid = 'si_u_demo2_20261217_u_demo_20261217';
await step('登录并打开与测试好友的会话', async () => {
  await login(page, token1);
  await page.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=u_demo2_20261217`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 10000 });
});
await step('上传图片消息并预览', async () => {
  const before = await page.locator('img').evaluateAll(els => els.map(e => e.getAttribute('src')).filter(Boolean));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=', 'base64');
  await page.locator('input[type=file]').nth(1).setInputFiles({ name: 'product-test.png', mimeType: 'image/png', buffer: png });
  let after = before;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(800);
    after = await page.locator('img').evaluateAll(els => els.map(e => e.getAttribute('src')).filter(Boolean));
    if (after.some(s => !before.includes(s))) break;
    const alerts = await page.locator('.MuiAlert-message').allInnerTexts();
    if (alerts.some(t => t.includes('失败'))) throw new Error(alerts.join(' | '));
  }
  const added = after.filter(s => !before.includes(s));
  if (!added.length) throw new Error('未出现新图片消息，images=' + after.length);
  console.log('uploaded image src', added[0].slice(0,120));
  await shot('image-message');
  const img = page.locator(`img[src="${added[0]}"]`).last();
  await img.click();
  await page.waitForTimeout(1000);
  await shot('image-preview');
  await page.keyboard.press('Escape');
});
await step('会话免打扰切换', async () => {
  await page.keyboard.press('Escape');
  const item = page.locator('.MuiListItemButton-root').filter({ hasText: '测试好友' }).first();
  await item.click({ button: 'right' });
  await page.getByRole('menu').waitFor({ timeout: 5000 });
  if (await page.getByRole('menuitem', { name: '取消免打扰' }).isVisible().catch(() => false)) {
    await page.getByRole('menuitem', { name: '取消免打扰' }).click(); await page.waitForTimeout(1500); await item.click({ button: 'right' });
    await page.getByRole('menuitem', { name: '消息免打扰' }).waitFor({ timeout: 5000 });
  } else {
    await page.getByRole('menuitem', { name: '消息免打扰' }).click(); await page.waitForTimeout(1500); await item.click({ button: 'right' });
    await page.getByRole('menuitem', { name: '取消免打扰' }).waitFor({ timeout: 5000 });
  }
  await page.keyboard.press('Escape');
});
await step('群成员设为管理员/取消管理员', async () => {
  await page.goto('http://localhost:5173/app/groups', { waitUntil: 'networkidle' }); await page.waitForTimeout(2500);
  await page.getByText('产品测试群', { exact: true }).first().click();
  await page.getByText('群组详情').waitFor({ timeout: 5000 }); await page.waitForTimeout(1500);
  const row = page.locator('div').filter({ has: page.getByText('u_demo2_20261217', { exact: true }) }).filter({ has: page.locator('button') }).last();
  const buttons = row.locator('button');
  const n = await buttons.count();
  if (n < 1) throw new Error('未找到成员操作按钮');
  await buttons.first().click();
  await page.getByText('已设为管理员').waitFor({ timeout: 8000 });
  await shot('group-admin-set');
  await page.getByText('已设为管理员').waitFor({ state: 'detached', timeout: 8000 }).catch(()=>{});
  const row2 = page.locator('div').filter({ has: page.getByText('u_demo2_20261217', { exact: true }) }).filter({ has: page.locator('button') }).last();
  await row2.locator('button').first().click();
  await page.getByText('已取消管理员').waitFor({ timeout: 8000 });
});
await step('双端实时消息收发', async () => {
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page2 = await ctx2.newPage();
  await login(page2, token2);
  await page2.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=u_demo_20261217`, { waitUntil: 'networkidle' });
  await page2.waitForTimeout(2500);
  await page2.getByPlaceholder(/发送消息给/).fill('来自测试好友的实时消息');
  await page2.getByPlaceholder(/发送消息给/).press('Enter');
  await page2.getByText('来自测试好友的实时消息', { exact: true }).last().waitFor({ timeout: 15000 });
  await page.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=u_demo2_20261217`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await page.getByText('来自测试好友的实时消息', { exact: true }).last().waitFor({ timeout: 15000 });
  await shot('bidirectional');
  await ctx2.close();
});
console.log('RESULTS', JSON.stringify(results, null, 2));
console.log('ERRORS', JSON.stringify(errors.filter(e => !e.includes('setAppSDKVersion')).slice(0,10), null, 2));
fs.writeFileSync('reports/product-e2e-extra-results.json', JSON.stringify({ results, errors }, null, 2));
await browser.close();

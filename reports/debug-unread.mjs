import { chromium } from 'playwright';
import fs from 'fs';
const token2 = fs.readFileSync('reports/u2.token.txt', 'utf8').trim();
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
const quick = page.getByRole('button', { name: '直接填 Token' });
await quick.waitFor({ timeout: 15000 });
if (await quick.isVisible().catch(() => false)) await quick.click();
await page.getByLabel('用户 Token').fill(token2);
await page.getByRole('button', { name: '用 Token 进入' }).click();
await page.waitForURL(/\/app\/conversations/, { timeout: 30000 });
await page.waitForTimeout(1500);
await page.waitForFunction(() => document.body.innerText.includes('产品测试群') || document.body.innerText.includes('走查群'), null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(2500);
const dump = async (tag) => {
  const data = await page.evaluate(async () => {
    const { aimClient } = await import('/src/services/aim/client.ts');
    const list = await aimClient.getConversations();
    return list.map(c => ({ id: c.conversationID, name: c.displayName, unread: c.unreadCount, preview: c.msgInfo?.content?.slice(0, 24) }));
  });
  console.log(tag, JSON.stringify(data));
  return data;
};
const list = await dump('BEFORE');
await page.screenshot({ path: 'reports/screenshots/debug-unread.png' });
console.log('BODY', (await page.locator('body').innerText()).slice(0, 400).replace(/\n/g, ' | '));
let target = list.find(c => c.id.startsWith('sg_') && c.unread > 0) || list.find(c => c.name?.includes('走查群'));
if (!target) { console.log('no unread group'); await browser.close(); process.exit(0); }
console.log('clicking', target.name, target.id);
await page.locator('.MuiListItemButton-root').filter({ hasText: target.name }).first().click();
await page.waitForTimeout(2500);
await dump('AFTER_CLICK');
const after = await page.locator('.MuiListItemButton-root').filter({ hasText: target.name }).first().locator('.MuiBadge-badge').innerText().catch(() => 'none');
console.log('badge text', after);
const res = await page.evaluate(async (id) => {
  const { aimClient } = await import('/src/services/aim/client.ts');
  try { const r = await aimClient.markConversationRead(id); return { ok: true, r }; } catch (e) { return { ok: false, err: String(e) }; }
}, target.id);
console.log('manual markRead', JSON.stringify(res));
await page.waitForTimeout(1000);
await dump('AFTER_MANUAL');
console.log('badge after manual', await page.locator('.MuiListItemButton-root').filter({ hasText: target.name }).first().locator('.MuiBadge-badge').innerText().catch(() => 'none'));
await browser.close();


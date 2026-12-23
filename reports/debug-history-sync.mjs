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
const item = page.locator('.MuiListItemButton-root').filter({ hasText: '演示用户' }).first();
await item.waitFor({ timeout: 10000 });
await item.click();
await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
const t0 = Date.now();
const early = await page.locator('[data-msgid]').count();
console.log('early bubbles', early);
try {
  await page.waitForFunction(() => document.querySelectorAll('[data-msgid]').length > 0, null, { timeout: 15000 });
  console.log('SYNC_HISTORY_OK after ms', Date.now() - t0, 'count', await page.locator('[data-msgid]').count());
} catch {
  console.log('SYNC_HISTORY_FAIL count', await page.locator('[data-msgid]').count());
}
await page.screenshot({ path: 'reports/screenshots/debug-sync-click.png' });
await browser.close();
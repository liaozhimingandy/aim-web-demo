import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
page.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0, 200)));
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => localStorage.setItem('aim.session', JSON.stringify({ token: 'invalid.expired.token', user: { userID: 'u_demo_20261217', nickname: '演示用户' } })));
await page.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
for (let i = 0; i < 10; i++) {
  await page.waitForTimeout(3000);
  console.log('T', (i + 1) * 3, 'url=', page.url(), 'text=', (await page.locator('body').innerText()).slice(0, 180).replace(/\n/g, ' | '), 'session=', await page.evaluate(() => localStorage.getItem('aim.session')));
}
await page.screenshot({ path: 'reports/screenshots/debug-invalid-token.png' });
await browser.close();

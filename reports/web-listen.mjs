import { chromium } from 'playwright';
import fs from 'fs';
const token2 = fs.readFileSync('reports/u2.token.fresh.txt', 'utf8').trim();
const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone', 'camera'] });
const B = await ctx.newPage();
await B.goto('http://127.0.0.1:5173/login', { waitUntil: 'domcontentloaded' });
const quick = B.getByRole('button', { name: '直接填 Token' });
await quick.waitFor({ timeout: 20000 });
await quick.click();
await B.getByLabel('用户 Token').fill(token2);
await B.getByRole('button', { name: '用 Token 进入' }).click();
await B.waitForURL(/\/app\/conversations/, { timeout: 30000 });
console.log('web ready as u_demo2');
const cw = B.locator('[data-testid="call-window"]');
try {
  await cw.waitFor({ timeout: 90000 });
  console.log('incoming call window visible');
  await B.screenshot({ path: 'reports/screenshots/web-incoming.png' });
  const accept = B.getByRole('button', { name: '接听' });
  if (await accept.count()) { await accept.first().click(); console.log('accepted'); }
} catch (e) {
  console.log('no incoming call within 90s');
}
await B.waitForTimeout(120000);
await B.screenshot({ path: 'reports/screenshots/web-call-state.png' });
await browser.close();

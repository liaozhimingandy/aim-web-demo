import { chromium } from 'playwright';
import fs from 'fs';
const token2 = fs.readFileSync('reports/u2.token.fresh.txt', 'utf8').trim();
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone', 'camera'] });
const B = await ctx.newPage();
B.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await B.goto('http://127.0.0.1:5173/login', { waitUntil: 'domcontentloaded' });
const quick = B.getByRole('button', { name: '直接填 Token' });
await quick.waitFor({ timeout: 20000 });
await quick.click();
await B.getByLabel('用户 Token').fill(token2);
await B.getByRole('button', { name: '用 Token 进入' }).click();
await B.waitForURL(/\/app\/conversations/, { timeout: 30000 });
await B.goto(`http://127.0.0.1:5173/app/conversations?c=${cid}&peer=u_demo_20261217`, { waitUntil: 'domcontentloaded' });
await B.getByPlaceholder(/发送消息给/).waitFor({ timeout: 20000 });
await B.waitForTimeout(1500);
await B.getByRole('button', { name: '视频通话', exact: true }).click();
for (const s of [3, 6]) {
  await B.waitForTimeout(3000);
  const cw = await B.locator('[data-testid="call-window"]').count();
  const body = await B.locator('body').innerText();
  const errLine = body.split('\n').filter((l) => /错误|失败|进行中|繁忙|busy|error|无法/.test(l)).slice(0, 5);
  console.log(`t=${s}s callWindow=${cw}`, JSON.stringify(errLine));
}
await B.screenshot({ path: 'reports/screenshots/call-attempt2.png' });
await browser.close();

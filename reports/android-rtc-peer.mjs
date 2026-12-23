// 让 Web 端（u_demo2）主动发起视频通话给 Android 端（u_demo），用于在 AVD 上验证
// Android 视频通话界面的横竖屏自适应与大小画面互换。
import { chromium } from 'playwright';
import fs from 'fs';

const token2 = fs.readFileSync('reports/u2.token.fresh.txt', 'utf8').trim();
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const log = (m) => console.log(new Date().toISOString().slice(11, 19), m);

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  permissions: ['microphone', 'camera'],
});
const B = await ctx.newPage();
B.on('pageerror', (e) => log('PAGEERROR ' + e.message));

await B.goto('http://127.0.0.1:5173/login', { waitUntil: 'domcontentloaded' });
const quick = B.getByRole('button', { name: '直接填 Token' });
await quick.waitFor({ timeout: 20000 });
await quick.click();
await B.getByLabel('用户 Token').fill(token2);
await B.getByRole('button', { name: '用 Token 进入' }).click();
await B.waitForURL(/\/app\/conversations/, { timeout: 30000 });
log('web logged in as u_demo2');

await B.goto(`http://127.0.0.1:5173/app/conversations?c=${cid}&peer=u_demo_20261217`, {
  waitUntil: 'domcontentloaded',
});
await B.getByPlaceholder(/发送消息给/).waitFor({ timeout: 20000 });
await B.waitForTimeout(1500);

await B.getByRole('button', { name: '视频通话', exact: true }).click();
log('video call started, waiting for Android to accept');
const cw = B.locator('[data-testid="call-window"]');
await cw.waitFor({ timeout: 15000 });
await cw.getByText(/视频通话|视频来电|正在呼叫/).first().waitFor({ timeout: 10000 });

const deadline = Date.now() + 240000;
let connected = false;
while (Date.now() < deadline) {
  if (await B.locator('[data-testid="call-top-timer"]').count()) {
    connected = true;
    break;
  }
  await B.waitForTimeout(1000);
}
log(connected ? 'call connected on web side' : 'call not connected within 240s');
await B.screenshot({ path: 'reports/screenshots/android-rtc-web-side.png' });
await B.waitForTimeout(180000);
log('done');
await browser.close();

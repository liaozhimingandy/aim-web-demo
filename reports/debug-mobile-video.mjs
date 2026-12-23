import { chromium } from 'playwright';
import fs from 'fs';
const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['microphone', 'camera'] });
const A = await ctx.newPage();
A.on('response', r => { if (r.url().includes('/object/') || r.url().includes(':10005')) console.log('RESP', r.status(), r.url().slice(0, 130)); });
A.on('requestfailed', r => console.log('REQFAIL', r.url().slice(0, 130), r.failure()?.errorText));
await A.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
const quick = A.getByRole('button', { name: '直接填 Token' });
await quick.waitFor(); if (await quick.isVisible().catch(() => false)) await quick.click();
await A.getByLabel('用户 Token').fill(token1);
await A.getByRole('button', { name: '用 Token 进入' }).click();
await A.waitForURL(/\/app\/conversations/, { timeout: 30000 });
await A.waitForTimeout(2000);
await A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first().click();
await A.getByPlaceholder(/发送消息给/).waitFor({ timeout: 10000 });
await A.waitForTimeout(1200);
console.log('play attempt');
await A.waitForFunction(() => Array.from(document.querySelectorAll('[data-msgid] video')).some(v => v.currentSrc.includes('/object/')), null, { timeout: 15000 }).catch(() => {});
const target = A.locator('[data-msgid] video').filter({ has: A.locator('xpath=.') });
for (let i = 0; i < 8; i++) {
  const info = await A.evaluate(() => Array.from(document.querySelectorAll('[data-msgid] video')).map(v => ({ src: v.getAttribute('src'), cs: v.currentSrc, rs: v.readyState, vw: v.videoWidth, err: v.error && v.error.message })));
  console.log('page', i, JSON.stringify(info));
  const hasObj = info.some(v => v.cs.includes('/object/'));
  if (hasObj) break;
  const btn = A.getByRole('button', { name: /加载更早消息/ });
  if (!(await btn.isVisible().catch(() => false))) break;
  await btn.click();
  await A.waitForTimeout(1200);
}
const playInfo = await A.evaluate(async () => {
  const v = Array.from(document.querySelectorAll('[data-msgid] video')).find(x => x.currentSrc.includes('/object/'));
  if (!v) return { error: 'no obj video' };
  v.scrollIntoView({ block: 'center' });
  v.muted = true;
  let playErr = '';
  try { await Promise.race([v.play().then(() => {}).catch(e => { playErr = String(e); }), new Promise(r => setTimeout(r, 3000))]); } catch (e) { playErr = String(e); }
  await new Promise(r => setTimeout(r, 1500));
  let fetchInfo = '';
  try { const r = await fetch(v.currentSrc, { headers: { Range: 'bytes=0-200' } }); fetchInfo = `${r.status} ${r.headers.get('content-type')} ${r.headers.get('content-length')}`; } catch (e) { fetchInfo = 'ERR ' + e.message; }
  return { paused: v.paused, ct: v.currentTime, rs: v.readyState, vw: v.videoWidth, err: v.error && v.error.message, playErr, fetchInfo, src: v.currentSrc };
});
console.log('playInfo', JSON.stringify(playInfo, null, 2));
await browser.close();
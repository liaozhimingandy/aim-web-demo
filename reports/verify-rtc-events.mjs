import { chromium } from 'playwright';
import fs from 'fs';

const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const token2 = fs.readFileSync('reports/u2.token.txt', 'utf8').trim();
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const results = [];
const logs = [];

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone', 'camera'] });
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone', 'camera'] });
const A = await ctxA.newPage();
const B = await ctxB.newPage();
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('pageerror', e => logs.push(`[${n}] PAGEERROR ${e.message}`));
  p.on('console', m => { if (m.type() === 'error' && !/setAppSDKVersion|favicon/.test(m.text())) logs.push(`[${n}] ${m.text().slice(0, 220)}`); });
}

async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ name, status: 'PASS', ms: Date.now() - t }); console.log('PASS', name); }
  catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 3).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - t }); console.log('FAIL', name, msg);
    try { await A.screenshot({ path: `reports/screenshots/rtc-failA-${results.length}.png` }); } catch {}
    try { await B.screenshot({ path: `reports/screenshots/rtc-failB-${results.length}.png` }); } catch {}
  }
}
async function login(page, token) {
  await page.goto('http://127.0.0.1:5173/login', { waitUntil: 'domcontentloaded' });
  const quick = page.getByRole('button', { name: '直接填 Token' });
  await quick.waitFor({ timeout: 15000 });
  if (await quick.isVisible().catch(() => false)) await quick.click();
  await page.getByLabel('用户 Token').fill(token);
  await page.getByRole('button', { name: '用 Token 进入' }).click();
  await page.waitForURL(/\/app\/conversations/, { timeout: 30000 });
  await page.waitForTimeout(2600);
}
async function gotoDM(page, peer) {
  await page.goto(`http://127.0.0.1:5173/app/conversations?c=${cid}&peer=${peer}`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1800);
}
const cw = p => p.locator('[data-testid="call-window"]');

await step('双用户登录并进入私聊，RTC 环境可用', async () => {
  await login(A, token1);
  await login(B, token2);
  await gotoDM(A, 'u_demo2_20261217');
  await gotoDM(B, 'u_demo_20261217');
  await A.locator('button').filter({ hasText: /^connected$/ }).first().waitFor({ timeout: 15000 });
});

await step('语音通话：B 在好友页收到来电，接听接通真实远端音频，静音切换后挂断，双端窗口关闭', async () => {
  // B 离开会话页，验证全局来电提醒
  await B.locator('.MuiDrawer-paper .MuiListItemButton-root').filter({ hasText: /^好友$/ }).first().click();
  await B.waitForURL(/\/app\/contacts/, { timeout: 10000 });
  await B.waitForTimeout(800);

  await A.getByRole('button', { name: '语音通话', exact: true }).click();
  await cw(A).waitFor({ timeout: 15000 });
  await cw(A).getByText(/语音通话/).first().waitFor({ timeout: 8000 });
  await cw(B).waitFor({ timeout: 15000 });
  await cw(B).getByText(/语音来电/).waitFor({ timeout: 8000 });
  await B.screenshot({ path: 'reports/screenshots/rtc-incoming-audio.png' });

  await cw(B).getByRole('button', { name: '接听' }).click();
  await A.locator('[data-testid="call-top-timer"]').waitFor({ timeout: 15000 });
  await B.locator('[data-testid="call-top-timer"]').waitFor({ timeout: 15000 });
  await A.waitForTimeout(1200);
  const aAudio = await cw(A).locator('audio').count();
  const bAudio = await cw(B).locator('audio').count();
  if (aAudio < 1 || bAudio < 1) throw new Error(`接通后未挂载远端音频元素 A=${aAudio} B=${bAudio}`);
  const aTrackLive = await A.evaluate(() => Array.from(document.querySelectorAll('[data-testid="call-window"] audio')).some((el) => {
    const s = el.srcObject;
    return s && typeof s.getAudioTracks === 'function' && s.getAudioTracks().some((t) => t.readyState === 'live');
  }));
  const bTrackLive = await B.evaluate(() => Array.from(document.querySelectorAll('[data-testid="call-window"] audio')).some((el) => {
    const s = el.srcObject;
    return s && typeof s.getAudioTracks === 'function' && s.getAudioTracks().some((t) => t.readyState === 'live');
  }));
  if (!aTrackLive || !bTrackLive) throw new Error(`远端音频轨道未处于 live A=${aTrackLive} B=${bTrackLive}`);
  await A.screenshot({ path: 'reports/screenshots/rtc-audio-active.png' });

  // 麦克风静音/恢复
  await cw(A).getByRole('button', { name: '麦克风' }).click();
  await cw(A).getByRole('button', { name: '已静音' }).waitFor({ timeout: 5000 });
  await cw(A).getByRole('button', { name: '已静音' }).click();
  await cw(A).getByRole('button', { name: '麦克风' }).waitFor({ timeout: 5000 });

  await cw(A).getByRole('button', { name: '挂断' }).click();
  await cw(A).waitFor({ state: 'detached', timeout: 8000 });
  await cw(B).waitFor({ state: 'detached', timeout: 8000 });
});

await step('语音通话结束后生成正式 IM 通话记录（A/B 双方可见）', async () => {
  await gotoDM(B, 'u_demo_20261217');
  await A.waitForTimeout(1500);
  const rec = (p) => p.locator('main').getByText('语音通话', { exact: true }).last().locator('xpath=..');
  await rec(A).waitFor({ timeout: 15000 });
  await rec(B).waitFor({ timeout: 15000 });
  const textA = await rec(A).innerText();
  const textB = await rec(B).innerText();
  if (!/已结束|通话时长|已接通|\d+:\d+/.test(textA + textB)) throw new Error(`通话记录缺少状态/时长: A=${textA} B=${textB}`);
  await A.screenshot({ path: 'reports/screenshots/rtc-call-record.png' });
});

await step('语音通话拒绝：来电界面点击拒绝，主叫窗口收起', async () => {
  await gotoDM(B, 'u_demo_20261217');
  await A.getByRole('button', { name: '语音通话', exact: true }).click();
  await cw(B).waitFor({ timeout: 15000 });
  await cw(B).getByRole('button', { name: '拒绝' }).click();
  await cw(A).getByText(/对方已拒绝|通话已结束/).first().waitFor({ timeout: 8000 }).catch(() => {});
  await cw(A).waitFor({ state: 'detached', timeout: 8000 });
  await cw(B).waitFor({ state: 'detached', timeout: 8000 });
});

await step('视频通话：接听后双端真实视频画面、摄像头/麦克风开关、最大化/还原、挂断', async () => {
  await A.getByRole('button', { name: '视频通话', exact: true }).click();
  await cw(B).waitFor({ timeout: 15000 });
  await cw(B).getByText(/视频来电/).waitFor({ timeout: 8000 });
  await cw(B).getByRole('button', { name: '接听' }).click();
  await A.locator('[data-testid="call-top-timer"]').waitFor({ timeout: 15000 });
  await B.locator('[data-testid="call-top-timer"]').waitFor({ timeout: 15000 });
  // 等待真实视频帧：远端 + 本地 PiP 至少 2 个 video，且存在有画面的视频
  await A.waitForFunction(() => {
    const vids = Array.from(document.querySelectorAll('[data-testid="call-window"] video'));
    return vids.length >= 2 && vids.some((v) => v.videoWidth > 0 && v.readyState >= 2);
  }, null, { timeout: 20000 });
  await B.waitForFunction(() => {
    const vids = Array.from(document.querySelectorAll('[data-testid="call-window"] video'));
    return vids.length >= 2 && vids.some((v) => v.videoWidth > 0 && v.readyState >= 2);
  }, null, { timeout: 20000 });
  const videoStats = await A.evaluate(() => Array.from(document.querySelectorAll('[data-testid="call-window"] video')).map((v) => ({
    w: v.videoWidth, h: v.videoHeight, ready: v.readyState,
    live: Boolean(v.srcObject && v.srcObject.getVideoTracks && v.srcObject.getVideoTracks().some((t) => t.readyState === 'live')),
  })));
  if (!videoStats.some((v) => v.live && v.w > 0)) throw new Error('A 端无 live 视频轨道: ' + JSON.stringify(videoStats));
  await A.screenshot({ path: 'reports/screenshots/rtc-video-active.png' });
  await B.screenshot({ path: 'reports/screenshots/rtc-video-remote.png' });

  // 摄像头开关
  await cw(A).getByRole('button', { name: '摄像头' }).click();
  await cw(A).getByRole('button', { name: '已关摄像头' }).waitFor({ timeout: 5000 });
  await cw(A).getByRole('button', { name: '已关摄像头' }).click();
  await cw(A).getByRole('button', { name: '摄像头' }).waitFor({ timeout: 5000 });
  // 麦克风开关
  await cw(B).getByRole('button', { name: '麦克风' }).click();
  await cw(B).getByRole('button', { name: '已静音' }).waitFor({ timeout: 5000 });
  await cw(B).getByRole('button', { name: '已静音' }).click();
  await cw(B).getByRole('button', { name: '麦克风' }).waitFor({ timeout: 5000 });
  // 最大化/还原
  await cw(A).getByRole('button', { name: '最大化' }).click();
  await cw(A).getByRole('button', { name: '还原窗口' }).waitFor({ timeout: 5000 });
  await A.waitForTimeout(300);
  await A.screenshot({ path: 'reports/screenshots/rtc-video-maximized.png' });
  await cw(A).getByRole('button', { name: '还原窗口' }).click();
  await cw(A).getByRole('button', { name: '最大化' }).waitFor({ timeout: 5000 });

  await cw(A).getByRole('button', { name: '挂断' }).click();
  await cw(A).waitFor({ state: 'detached', timeout: 8000 });
  await cw(B).waitFor({ state: 'detached', timeout: 8000 });
});

await step('视频通话结束后生成正式 IM 视频通话记录（A/B 双方可见）', async () => {
  const rec = (p) => p.locator('main').getByText('视频通话', { exact: true }).last().locator('xpath=..');
  await rec(A).waitFor({ timeout: 15000 });
  await rec(B).waitFor({ timeout: 15000 });
  const textA = await rec(A).innerText();
  if (!/已结束|通话时长|已接通|\d+:\d+/.test(textA)) throw new Error(`视频通话记录缺少状态/时长: ${textA}`);
  await B.screenshot({ path: 'reports/screenshots/rtc-video-record.png' });
});

console.log('RESULTS', JSON.stringify(results, null, 2));
console.log('LOGS', JSON.stringify(logs.slice(0, 20), null, 2));
fs.writeFileSync('reports/rtc-events-results.json', JSON.stringify({ results, logs }, null, 2));
const failed = results.some(r => r.status === 'FAIL');
await browser.close();
if (failed) process.exitCode = 2;


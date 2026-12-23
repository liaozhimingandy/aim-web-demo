// 验证：移动端提示音资源、浏览器自动播放解锁、来电/消息事件回调、后台系统通知、截图发送。
import { chromium } from 'playwright';
import fs from 'fs';

const BASE = 'http://127.0.0.1:5173';
const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const token2 = fs.readFileSync('reports/u2.token.txt', 'utf8').trim();
const peerA = 'u_demo_20261217';
const peerB = 'u_demo2_20261217';
const cid = `si_${peerB}_${peerA}`;
const sfx = Date.now().toString(36).slice(-5);
const results = [];
const pageErrors = [];

function assert(cond, msg) { if (!cond) throw new Error(msg); }
async function restorePageState(page) {
  await page.evaluate(() => {
    try { Reflect.deleteProperty(document, 'hidden'); } catch {}
    try { Reflect.deleteProperty(document, 'hasFocus'); } catch {}
  }).catch(() => {});
}
async function bindAppModules(page) {
  await page.evaluate(async () => {
    const names = performance.getEntriesByType('resource').map((e) => e.name);
    const spURL = names.find((n) => /\/src\/services\/soundPlayer\.ts(\?|$)/.test(n)) || '/src/services/soundPlayer.ts';
    const rtcURL = names.find((n) => /\/src\/services\/rtc\/events\.ts(\?|$)/.test(n)) || '/src/services/rtc/events.ts';
    window.__sp = (await import(spURL)).soundPlayer;
    window.__rtcEvents = (await import(rtcURL)).rtcEvents;
  });
}
async function step(name, fn) {
  const started = Date.now();
  try { await fn(); results.push({ name, status: 'PASS', ms: Date.now() - started }); console.log('PASS', name); }
  catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 5).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - started }); console.log('FAIL', name, msg);
    await restorePageState(A);
    try { await A.screenshot({ path: `reports/screenshots/sound-notify-fail-${results.length}.png` }); } catch {}
    try { await B.screenshot({ path: `reports/screenshots/sound-notify-failB-${results.length}.png` }); } catch {}
  }
}

async function login(page, token) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  const quick = page.getByRole('button', { name: '直接填 Token' });
  await quick.waitFor({ timeout: 15000 });
  if (await quick.isVisible().catch(() => false)) await quick.click();
  await page.getByLabel('用户 Token').fill(token);
  await page.getByRole('button', { name: '用 Token 进入' }).click();
  await page.waitForURL(/\/app\/conversations/, { timeout: 30000 });
  await page.waitForTimeout(1500);
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctxA.grantPermissions(['notifications'], { origin: BASE });
const ctxB = await browser.newContext({ viewport: { width: 1100, height: 820 } });
const A = await ctxA.newPage();
const B = await ctxB.newPage();
for (const [name, page] of [['A', A], ['B', B]]) {
  page.on('pageerror', (e) => pageErrors.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|setAppSDKVersion/.test(m.text())) pageErrors.push(`${name} console: ${m.text().slice(0, 220)}`);
  });
}

const input = (p) => p.getByPlaceholder(/发送消息给/);
async function openDM(page, peer) {
  await page.goto(`${BASE}/app/conversations?c=${cid}&peer=${peer}`, { waitUntil: 'domcontentloaded' });
  await input(page).waitFor({ timeout: 15000 });
  await page.waitForTimeout(900);
}

await step('双账号登录并准备单聊会话', async () => {
  await login(A, token1);
  await login(B, token2);
  await openDM(B, peerA);
});

await step('移动端 message.wav / live.wav 已部署到 Web 且可被浏览器解码', async () => {
  const media = await A.evaluate(async () => {
    const files = [{ url: '/sounds/message.wav', size: 80044 }, { url: '/sounds/live.wav', size: 190044 }];
    const out = [];
    for (const item of files) {
      const res = await fetch(item.url);
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const header = String.fromCharCode(...bytes.slice(0, 4)) + '/' + String.fromCharCode(...bytes.slice(8, 12));
      const duration = await new Promise((resolve) => {
        const audio = new Audio(item.url);
        const timer = setTimeout(() => resolve(-1), 5000);
        audio.addEventListener('loadedmetadata', () => { clearTimeout(timer); resolve(audio.duration); }, { once: true });
        audio.addEventListener('error', () => { clearTimeout(timer); resolve(-2); }, { once: true });
      });
      out.push({ url: item.url, status: res.status, bytes: buf.byteLength, expected: item.size, header, duration, type: res.headers.get('content-type') });
    }
    return out;
  });
  for (const m of media) {
    assert(m.status === 200, `${m.url} HTTP ${m.status}`);
    assert(m.bytes === m.expected, `${m.url} 文件大小不符: ${m.bytes}`);
    assert(m.header === 'RIFF/WAVE', `${m.url} 不是 WAV: ${m.header}`);
    assert(m.duration > 0.3, `${m.url} 解码时长异常: ${m.duration}`);
  }
  results.push({ name: 'media-metadata', status: 'INFO', media });
});

await step('设置页显示提示音开关与试听；真实音频在用户手势后成功播放且时间推进', async () => {
  await A.goto(`${BASE}/app/settings`, { waitUntil: 'domcontentloaded' });
  await A.getByText('通知与提醒').waitFor({ timeout: 15000 });
  // 任意页面点击解锁浏览器自动播放限制
  await A.mouse.click(24, 24);
  await A.waitForTimeout(500);
  await bindAppModules(A);
  let state = await A.evaluate(() => window.__sp.getState());
  assert(state.unlocked, `点击后提示音未解锁: ${JSON.stringify(state)}`);
  assert(state.messageSrc.includes('/sounds/message.wav'), `消息提示音资源路径异常: ${state.messageSrc}`);
  assert(state.liveSrc.includes('/sounds/live.wav'), `来电铃声资源路径异常: ${state.liveSrc}`);

  const msgRow = A.locator('li').filter({ hasText: '新消息提示音' }).first();
  await msgRow.getByRole('button', { name: '试听' }).click();
  await A.waitForFunction(() => window.__sp.getState().lastPlayed?.kind === 'message', null, { timeout: 5000 });
  await A.waitForTimeout(220);
  state = await A.evaluate(() => window.__sp.getState());
  assert(state.lastError === '', `消息试听报错: ${state.lastError}`);
  assert(state.messagePaused === false, `消息提示音播放后处于暂停状态: ${JSON.stringify(state)}`);
  assert(state.messageDuration > 0.3, `消息提示音时长异常: ${state.messageDuration}`);
  assert(state.messageCurrentTime > 0, `消息提示音 currentTime 未推进: ${state.messageCurrentTime}`);

  const ringRow = A.locator('li').filter({ hasText: '语音/视频来电铃声' }).first();
  await ringRow.getByRole('button', { name: '试听' }).click();
  await A.waitForFunction(() => window.__sp.getState().lastPlayed?.kind === 'live' && window.__sp.getState().lastPlayed?.loop === false, null, { timeout: 5000 });
  await A.waitForTimeout(220);
  state = await A.evaluate(() => window.__sp.getState());
  assert(state.lastError === '', `来电铃声试听报错: ${state.lastError}`);
  assert(state.livePaused === false, `来电铃声播放后处于暂停状态: ${JSON.stringify(state)}`);
  assert(state.liveCurrentTime > 0, `来电铃声 currentTime 未推进: ${state.liveCurrentTime}`);
  assert(state.ringingCallID === '', '试听不应进入振铃循环状态');
  await A.screenshot({ path: 'reports/screenshots/sound-settings.png' });
  results.push({ name: 'sound-settings-state', status: 'INFO', state });
});

await step('后台收到真实消息：事件回调触发 message.wav 与系统通知，点击通知跳转会话', async () => {
  await A.evaluate(() => {
    window.__testNotifications = [];
    class FakeNotification {
      static permission = 'granted';
      constructor(title, opts) {
        this.title = title;
        this.body = opts?.body || '';
        this.opts = opts || {};
        this.closed = false;
        window.__testNotifications.push(this);
      }
      close() { this.closed = true; }
      static requestPermission() { return Promise.resolve('granted'); }
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true, writable: true });
    // 模拟用户切到其他标签页/浏览器最小化
    window.__origHasFocus = document.hasFocus.bind(document);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
  });
  const beforeAt = await A.evaluate(() => window.__sp.getState().lastPlayed?.at || 0);
  const text = `提示音通知测试-${sfx}`;
  await input(B).fill(text);
  await input(B).press('Enter');
  await A.waitForFunction((msg) => {
    const list = window.__testNotifications || [];
    return list.some((n) => String(n.body).includes(msg)) && window.__sp.getState().lastPlayed?.kind === 'message' && window.__sp.getState().lastPlayed?.at > 0;
  }, text, { timeout: 12000 });
  const state = await A.evaluate(() => ({ sound: window.__sp.getState(), notifications: window.__testNotifications.map((n) => ({ title: n.title, body: n.body, opts: n.opts, closed: n.closed })) }));
  const target = state.notifications.find((n) => n.body.includes(text));
  assert(target, `未收到包含消息正文的系统通知: ${JSON.stringify(state.notifications)}`);
  assert(target.title === '测试好友' || target.title === '测试好友-备注' || target.title.includes('测试好友'), `通知标题异常: ${target.title}`);
  assert(target.opts.tag === cid, `通知 tag 不是当前会话: ${target.opts.tag}`);
  assert(target.opts.silent === true, '已播放 message.wav 时系统通知应静音避免双响');
  assert(String(target.opts.icon).endsWith('/favicon.svg'), `通知图标异常: ${target.opts.icon}`);
  assert(state.sound.lastPlayed.kind === 'message' && state.sound.lastPlayed.at > beforeAt, `收到消息未重新播放提示音: ${JSON.stringify(state.sound)}`);
  assert(state.sound.lastError === '', `消息提示音播放报错: ${state.sound.lastError}`);
  assert(state.sound.messagePaused === false, '收到消息时 message.wav 未处于播放状态');

  // 点击系统通知：聚焦窗口并跳转到对应会话
  await A.evaluate((msg) => {
    const n = window.__testNotifications.find((item) => String(item.body).includes(msg));
    n?.onclick?.();
  }, text);
  await A.waitForURL(new RegExp(`c=${cid}`), { timeout: 8000 });
  await A.waitForTimeout(300);
  await A.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden');
    Reflect.deleteProperty(document, 'hasFocus');
  });
  results.push({ name: 'message-notification', status: 'INFO', targetTitle: target.title, sound: state.sound });
});

await step('来电事件回调：live.wav 循环振铃 + 后台语音来电通知，来电取消后停止铃声', async () => {
  await A.evaluate(() => {
    window.__testNotifications = [];
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
  });
  const callID = `e2e_call_${sfx}`;
  const fakeCall = {
    callID, roomName: `e2e_${callID}`, callType: 1, callerID: peerB, calleeID: peerA,
    callerDevice: 'web-b', calleeDevice: 'web-a', state: 2, endReason: '', createTime: Date.now(),
    updateTime: Date.now(), answeredTime: 0, endTime: 0,
  };
  let incomingActive = true;
  await A.route('**/api/rtc/get_incoming_calls', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ errCode: 0, errMsg: '', data: { calls: incomingActive ? [fakeCall] : [] } }),
    });
  });
  // 走真实链路：RTC incoming 轮询 → useRtcCall 事件 → AppShell 来电回调 → 铃声与系统通知
  await A.waitForFunction((id) => window.__sp.getState().ringingCallID === id && window.__sp.getState().livePaused === false, callID, { timeout: 8000 });
  await A.waitForSelector('[data-testid="call-window"]', { timeout: 4000 });
  await A.waitForTimeout(420);
  const during = await A.evaluate(() => ({ sound: window.__sp.getState(), notifications: window.__testNotifications.map((n) => ({ title: n.title, body: n.body, opts: n.opts })) }));
  assert(during.sound.ringingCallID === callID, `振铃 callID 丢失: ${JSON.stringify(during.sound)}`);
  assert(during.sound.lastPlayed?.kind === 'live' && during.sound.lastPlayed?.loop === true, `来电未循环播放 live.wav: ${JSON.stringify(during.sound)}`);
  assert(during.sound.liveCurrentTime > 0, `来电铃声 currentTime 未推进: ${JSON.stringify(during.sound)}`);
  assert(during.sound.lastError === '', `来电铃声报错: ${during.sound.lastError}`);
  const callNotice = during.notifications.find((n) => n.title === '语音来电');
  assert(callNotice, `后台来电未弹系统通知: ${JSON.stringify(during.notifications)}`);
  assert(callNotice.body.includes(peerB), `来电通知缺少呼叫方: ${callNotice.body}`);
  assert(callNotice.opts.tag === `call-${callID}`, `来电通知 tag 异常: ${callNotice.opts.tag}`);
  assert(callNotice.opts.silent === true, '已播放 live.wav 时系统通知应静音避免双响');
  await A.screenshot({ path: 'reports/screenshots/sound-call-ringing.png' });

  // 服务端 incoming 列表变为空（对方取消/超时）后应停止振铃
  incomingActive = false;
  await A.waitForFunction(() => window.__sp.getState().ringingCallID === '' && window.__sp.getState().livePaused === true, null, { timeout: 6000 });
  const after = await A.evaluate(() => window.__sp.getState());
  assert(after.ringingCallID === '' && after.livePaused === true, `来电取消后铃声未停止: ${JSON.stringify(after)}`);
  await A.unroute('**/api/rtc/get_incoming_calls');
  await restorePageState(A);
  results.push({ name: 'call-ringtone', status: 'INFO', during: during.sound, after });
});

await step('聊天输入框旁截图按钮：框选、预览、发送为真实图片消息', async () => {
  await openDM(A, peerB);
  const beforeCount = await A.locator('[data-msgid] img').count();
  await A.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 960; canvas.height = 640;
    const ctx = canvas.getContext('2d');
    let frame = 0;
    const draw = () => {
      frame += 1;
      ctx.fillStyle = '#0f2e54'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#37a6ff'; ctx.fillRect(80, 70, 500, 260);
      ctx.fillStyle = '#ffd166'; ctx.fillRect(460, 300, 400, 240);
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 54px sans-serif'; ctx.fillText('AIM Screenshot', 130, 540);
      ctx.fillStyle = '#16c784'; ctx.beginPath(); ctx.arc(760, 180, 80 + (frame % 3) * 4, 0, Math.PI * 2); ctx.fill();
    };
    draw();
    window.__shotTimer = setInterval(draw, 80);
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      configurable: true,
      value: async () => {
        const stream = canvas.captureStream(10);
        window.__shotStream = stream;
        return stream;
      },
    });
  });

  await A.getByRole('button', { name: '截图发送' }).click();
  const dialog = A.getByTestId('screenshot-dialog');
  await dialog.waitFor({ timeout: 8000 });
  await A.waitForFunction(() => {
    const v = document.querySelector('[data-testid="screenshot-video"]');
    return v && v.videoWidth > 0 && v.videoHeight > 0 && !v.paused;
  }, null, { timeout: 8000 });
  await A.waitForTimeout(260);

  const surface = A.getByTestId('screenshot-surface');
  const box = await surface.boundingBox();
  assert(box && box.width > 300 && box.height > 200, `截图区域尺寸异常: ${JSON.stringify(box)}`);
  const x1 = box.x + box.width * 0.25;
  const y1 = box.y + box.height * 0.25;
  const x2 = box.x + box.width * 0.75;
  const y2 = box.y + box.height * 0.75;
  await A.mouse.move(x1, y1);
  await A.mouse.down();
  await A.mouse.move(x2, y2, { steps: 12 });
  await A.mouse.up();
  await A.getByTestId('screenshot-selection').waitFor({ timeout: 4000 });
  const selBox = await A.getByTestId('screenshot-selection').boundingBox();
  assert(selBox && selBox.width > 100 && selBox.height > 100, `框选区域过小: ${JSON.stringify(selBox)}`);

  await A.getByRole('button', { name: '截取选区' }).click();
  const preview = A.getByTestId('screenshot-preview');
  await preview.waitFor({ timeout: 5000 });
  await A.waitForFunction(() => {
    const img = document.querySelector('[data-testid="screenshot-preview"]');
    return img && img.complete && img.naturalWidth > 100 && img.naturalHeight > 100;
  }, null, { timeout: 5000 });
  const previewSize = await A.evaluate(() => {
    const img = document.querySelector('[data-testid="screenshot-preview"]');
    return { width: img.naturalWidth, height: img.naturalHeight };
  });
  assert(previewSize.width > 100 && previewSize.height > 100, `预览图尺寸异常: ${JSON.stringify(previewSize)}`);
  await A.screenshot({ path: 'reports/screenshots/screenshot-tool-preview.png' });

  await A.getByTestId('screenshot-send').click();
  await dialog.waitFor({ state: 'detached', timeout: 6000 }).catch(async () => { await dialog.waitFor({ state: 'hidden', timeout: 4000 }); });
  await A.waitForFunction((count) => document.querySelectorAll('[data-msgid] img').length >= count + 1, beforeCount, { timeout: 30000 });
  await A.waitForTimeout(600);
  const afterCount = await A.locator('[data-msgid] img').count();
  assert(afterCount >= beforeCount + 1, `截图未作为图片消息发送: before=${beforeCount} after=${afterCount}`);
  const trackState = await A.evaluate(() => {
    clearInterval(window.__shotTimer);
    return window.__shotStream?.getVideoTracks?.()[0]?.readyState || '';
  });
  assert(trackState === 'ended', `发送后屏幕共享轨道未停止: ${trackState}`);
  await A.screenshot({ path: 'reports/screenshots/screenshot-sent-message.png' });
  results.push({ name: 'screenshot-message', status: 'INFO', beforeCount, afterCount, previewSize, trackState });
});

await step('页面无运行时异常', async () => {
  assert(pageErrors.length === 0, `捕获到页面错误: ${pageErrors.slice(0, 6).join(' || ')}`);
});

fs.writeFileSync('reports/sound-notify-screenshot-results.json', JSON.stringify({ results, pageErrors }, null, 2));
const failed = results.filter((r) => r.status === 'FAIL');
console.log(`\nSUMMARY: ${results.filter((r) => r.status === 'PASS').length} passed, ${failed.length} failed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
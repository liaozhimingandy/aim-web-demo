import { chromium } from 'playwright';
import fs from 'fs';

const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const token2 = fs.readFileSync('reports/u2.token.txt', 'utf8').trim();
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const sfx = Date.now().toString(36).slice(-4);
const tSeq1 = '顺序测试-1-' + sfx;
const tSeq2 = '顺序测试-2-' + sfx;
const tQuote = '引用回复-来自B-' + sfx;
const tRevoke = '撤回测试消息-' + sfx;
const tLocalDel = '本地删除测试消息-' + sfx;
const emojiBase = 'A' + sfx + 'B';
const emojiExpected = 'A' + sfx + '😀B';
const results = [];
const consoleErrors = [];

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'] });
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] });
await ctx1.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:5173' });
const pageA = await ctx1.newPage();
const pageB = await ctx2.newPage();
for (const [name, p] of [['A', pageA], ['B', pageB]]) {
  p.on('pageerror', e => consoleErrors.push(`[${name}] PAGEERROR: ${e.message}`));
  p.on('console', m => { if (m.type() === 'error') consoleErrors.push(`[${name}] ${m.text()}`); });
}

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, status: 'PASS', ms: Date.now() - started });
    console.log('PASS', name);
  } catch (e) {
    const msg = (e && e.stack ? e.stack : String(e)).split('\n').slice(0, 3).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - started });
    console.log('FAIL', name, msg);
    try { await pageA.screenshot({ path: `reports/screenshots/polish-fail-${results.length}.png` }); } catch {}
  }
}

async function login(page, token) {
  await page.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
  const quick = page.getByRole('button', { name: '直接填 Token' });
  await quick.waitFor({ timeout: 15000 });
  if (await quick.isVisible().catch(() => false)) await quick.click();
  await page.getByLabel('用户 Token').fill(token);
  await page.getByRole('button', { name: '用 Token 进入' }).click();
  await page.waitForURL(/\/app\/conversations/, { timeout: 30000 });
  await page.waitForTimeout(2500);
}

async function gotoDM(page, peer = 'u_demo2_20261217') {
  await page.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=${peer}`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
}

async function input(page) { return page.getByPlaceholder(/发送消息给/); }
function bubble(page, text) { return page.locator('[data-msgid]').filter({ hasText: text }).last(); }
async function waitBubble(page, text, timeout = 15000) {
  await page.locator('[data-msgid]').filter({ hasText: text }).last().waitFor({ timeout });
}
async function sendText(page, text, waitAppear = true) {
  const box = await input(page);
  await box.fill(text);
  await box.press('Enter');
  if (waitAppear) await waitBubble(page, text);
}
async function openBubbleMenu(page, text) {
  const b = bubble(page, text);
  await b.scrollIntoViewIfNeeded();
  await b.click({ button: 'right' });
  await page.getByRole('menu').waitFor({ timeout: 5000 });
}
async function shot(page, name) { await page.screenshot({ path: `reports/screenshots/polish-${name}.png` }); }

await step('A/B 双用户登录并进入同一私聊', async () => {
  await login(pageA, token1);
  await login(pageB, token2);
  await gotoDM(pageA, 'u_demo2_20261217');
  await pageA.waitForTimeout(500);
  await gotoDM(pageB, 'u_demo_20261217');
  await shot(pageA, 'core-chat-desktop');
});

await step('好友备注在会话列表、聊天顶部、通讯录、资料卡、聊天详情一致显示', async () => {
  await pageA.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
  await pageA.waitForTimeout(1500);
  await pageA.getByText('测试好友-备注').first().waitFor({ timeout: 8000 });
  await gotoDM(pageA);
  await pageA.locator('body').getByText('测试好友-备注', { exact: true }).first().waitFor({ timeout: 5000 });
  await pageA.getByRole('button', { name: '聊天详情' }).click();
  await pageA.getByRole('button', { name: '当前聊天' }).waitFor({ timeout: 5000 });
  const detailsText = await pageA.locator('div').filter({ has: pageA.getByRole('button', { name: '当前聊天' }) }).filter({ hasText: '聊天详情' }).last().innerText();
  if (!detailsText.includes('测试好友-备注')) throw new Error(`聊天详情缺少备注: ${detailsText.slice(0, 120)}`);
  await shot(pageA, 'chat-details');
  await pageA.goto('http://localhost:5173/app/contacts', { waitUntil: 'domcontentloaded' });
  await pageA.waitForTimeout(1800);
  await pageA.getByText('测试好友-备注').first().waitFor({ timeout: 8000 });
  await pageA.getByText('测试好友-备注').first().click();
  await pageA.getByRole('dialog').waitFor({ timeout: 5000 });
  const cardText = await pageA.getByRole('dialog').innerText();
  if (!cardText.includes('测试好友-备注')) throw new Error(`好友资料卡缺少备注: ${cardText.slice(0, 120)}`);
  await shot(pageA, 'contact-card');
  await pageA.keyboard.press('Escape');
  await gotoDM(pageA);
});

await step('Emoji 光标插入位置正确且发送后双端收到', async () => {
  const box = await input(pageA);
  await box.fill(emojiBase);
  await box.press('ArrowLeft');
  await pageA.getByRole('button', { name: '表情与贴纸' }).click();
  await pageA.getByTestId('emoji-picker').waitFor({ timeout: 5000 });
  await pageA.getByTestId('emoji-picker').getByText('笑脸与人物').waitFor({ timeout: 3000 });
  await pageA.getByTestId('emoji-picker').getByRole('button', { name: '😀' }).click();
  const value = await box.inputValue();
  if (value !== emojiExpected) throw new Error(`Emoji 插入位置错误，实际=${JSON.stringify(value)}`);
  await box.press('Enter');
  await waitBubble(pageA, emojiExpected);
  await waitBubble(pageB, emojiExpected);
  // 关闭表情面板
  await pageA.keyboard.press('Escape');
});

await step('连续发送消息顺序正确且 B 收到', async () => {
  await sendText(pageA, tSeq1);
  await sendText(pageA, tSeq2);
  await waitBubble(pageB, tSeq2);
  const order = await pageB.evaluate(() => {
    const nodes = [...document.querySelectorAll('[data-msgid]')];
    return nodes.map(n => n.textContent || '');
  });
  const i1 = order.findIndex(t => t.includes(tSeq1));
  const i2 = order.findIndex(t => t.includes(tSeq2));
  if (i1 < 0 || i2 < 0 || i1 > i2) throw new Error(`消息顺序错误 i1=${i1} i2=${i2}`);
});

await step('引用回复双端同步，点击引用卡片可定位并高亮原消息', async () => {
  await openBubbleMenu(pageB, tSeq1);
  await pageB.getByRole('menuitem', { name: '回复' }).click();
  await pageB.getByText(/回复 /).first().waitFor({ timeout: 3000 });
  await sendText(pageB, tQuote);
  await waitBubble(pageA, tQuote, 15000);
  const quoteBubble = bubble(pageA, tQuote);
  await quoteBubble.getByRole('button', { name: '定位被引用的原消息' }).click();
  await pageA.waitForTimeout(500);
  const highlighted = await pageA.locator('[data-msgid]').evaluateAll((els) => els.some((el) => getComputedStyle(el).backgroundColor.includes('2, 122, 255')));
  await shot(pageA, 'quote-locate');
  if (!highlighted) throw new Error('点击引用卡片后未高亮原消息');
});

await step('复制消息写入剪贴板并提示', async () => {
  await pageA.keyboard.press('Escape');
  await openBubbleMenu(pageA, tSeq1);
  await pageA.getByRole('menuitem', { name: '复制' }).click();
  await pageA.waitForTimeout(400);
  const clip = await pageA.evaluate(() => navigator.clipboard.readText());
  if (!clip.includes(tSeq1)) throw new Error(`剪贴板内容不正确: ${clip}`);
});

let imageSrcA = '';
await step('发送图片：上传、双端展示、预览缩放与关闭', async () => {
  const beforeA = await pageA.locator('[data-msgid] img').count();
  const beforeB = await pageB.locator('[data-msgid] img').count();
  await pageA.locator('input[accept="image/*"]').setInputFiles('reports/screenshots/product-chat.png');
  await pageA.waitForFunction((n) => document.querySelectorAll('[data-msgid] img').length > n, beforeA, { timeout: 30000 });
  await pageA.waitForTimeout(1200);
  const srcsA = await pageA.locator('[data-msgid] img').evaluateAll(els => els.map(e => e.getAttribute('src')).filter(Boolean));
  imageSrcA = srcsA[srcsA.length - 1];
  await pageB.waitForFunction((n) => document.querySelectorAll('[data-msgid] img').length > n, beforeB, { timeout: 20000 });
  const srcsB = await pageB.locator('[data-msgid] img').evaluateAll(els => els.map(e => e.getAttribute('src')).filter(Boolean));
  if (!srcsB.includes(imageSrcA)) throw new Error('B 端未收到同一张图片');
  const imgB = pageB.locator(`[data-msgid] img[src="${imageSrcA}"]`).last();
  await imgB.scrollIntoViewIfNeeded();
  await imgB.click();
  await pageB.getByRole('dialog').waitFor({ timeout: 5000 });
  await pageB.getByRole('button', { name: /放大/ }).click();
  await shot(pageB, 'image-preview');
  await pageB.keyboard.press('Escape');
  await pageB.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
});

let videoBuffer;
await step('准备真实 WebM 视频测试素材', async () => {
  const genCtx = await browser.newContext();
  const gen = await genCtx.newPage();
  await gen.goto('about:blank');
  const b64 = await gen.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 160; c.height = 120;
    const g = c.getContext('2d'); let t = 0;
    const timer = setInterval(() => { g.fillStyle = `hsl(${(t * 24) % 360} 70% 50%)`; g.fillRect(0, 0, 160, 120); g.fillStyle = '#fff'; g.font = '16px sans-serif'; g.fillText(`AIM ${t}`, 12, 64); t += 1; }, 60);
    const stream = c.captureStream(15);
    const mr = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks = [];
    mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise(res => { mr.onstop = res; });
    mr.start();
    await new Promise(r => setTimeout(r, 1300));
    mr.stop(); await stopped; clearInterval(timer); stream.getTracks().forEach(x => x.stop());
    const buf = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 1) bin += String.fromCharCode(buf[i]);
    return btoa(bin);
  });
  await gen.close();
  await genCtx.close();
  videoBuffer = Buffer.from(b64, 'base64');
  if (videoBuffer.length < 500) throw new Error('生成的 WebM 过小');
});

await step('发送视频：上传、双端可播放、切换页面后释放媒体资源', async () => {
  const beforeA = await pageA.locator('[data-msgid] video').count();
  const beforeB = await pageB.locator('[data-msgid] video').count();
  await pageA.locator('input[accept="video/*"]').setInputFiles({ name: 'polish-demo.webm', mimeType: 'video/webm', buffer: videoBuffer });
  await pageA.waitForFunction((n) => document.querySelectorAll('[data-msgid] video').length > n, beforeA, { timeout: 40000 });
  await pageB.waitForFunction((n) => document.querySelectorAll('[data-msgid] video').length > n, beforeB, { timeout: 30000 });
  await pageB.waitForTimeout(1500);
  await pageB.waitForFunction(() => {
    const v = Array.from(document.querySelectorAll('[data-msgid] video')).pop();
    return v && v.readyState >= 2 && v.videoWidth > 0;
  }, null, { timeout: 10000 });
  const playable = await pageB.evaluate(async () => {
    const video = Array.from(document.querySelectorAll('[data-msgid] video')).pop();
    if (!video) return { ok: false, reason: 'no video' };
    video.muted = true;
    let playError = '';
    try {
      await Promise.race([
        video.play().catch((e) => { playError = e?.message || String(e); }),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
    } catch (e) { playError = e?.message || String(e); }
    await new Promise(r => setTimeout(r, 700));
    return { ok: video.videoWidth > 0 && video.readyState >= 2 && !playError && (!video.paused || video.currentTime > 0.05), playError, paused: video.paused, currentTime: video.currentTime, readyState: video.readyState, videoWidth: video.videoWidth, src: video.currentSrc };
  });
  if (!playable.ok) throw new Error('视频播放失败: ' + JSON.stringify(playable));
  await pageB.evaluate(() => { window.__testVideo = Array.from(document.querySelectorAll('[data-msgid] video')).pop(); });
  await pageB.getByText('好友', { exact: true }).first().click();
  await pageB.waitForTimeout(800);
  const released = await pageB.evaluate(() => {
    const v = window.__testVideo;
    if (!v) return { ok: false, reason: 'ref missing' };
    return { ok: v.paused && !v.getAttribute('src'), paused: v.paused, src: v.getAttribute('src') };
  });
  if (!released.ok) throw new Error('视频卸载后资源未释放: ' + JSON.stringify(released));
  await pageB.getByText('消息', { exact: true }).first().click();
  await pageB.waitForTimeout(800);
  await pageB.locator('.MuiListItemButton-root').filter({ hasText: '演示用户' }).first().click();
  await pageB.getByPlaceholder(/发送消息给/).waitFor({ timeout: 8000 });
  await pageB.waitForTimeout(1200);
  await shot(pageA, 'video-message');
});

await step('发送普通文件：B 收到并真实下载，校验内容与下载状态', async () => {
  const fileName = 'polish-file-' + sfx + '.txt';
  const content = 'AIM 文件下载验证内容 ' + sfx;
  await pageA.locator('input[type=file]:not([accept])').setInputFiles({ name: fileName, mimeType: 'text/plain', buffer: Buffer.from(content, 'utf8') });
  await waitBubble(pageA, fileName, 20000);
  const bBubble = bubble(pageB, fileName);
  await bBubble.waitFor({ timeout: 20000 });
  await bBubble.scrollIntoViewIfNeeded();
  const [download] = await Promise.all([
    pageB.waitForEvent('download', { timeout: 20000 }),
    bBubble.locator('a[download]').click(),
  ]);
  const p = await download.path();
  const downloaded = fs.readFileSync(p, 'utf8');
  if (downloaded !== content) throw new Error(`下载内容不一致: ${downloaded}`);
  await bBubble.getByText('已下载').waitFor({ timeout: 5000 });
  await shot(pageB, 'file-downloaded');
});

await step('录制并发送语音消息：双端展示且 B 可播放', async () => {
  const beforeB = await pageB.locator('[data-msgid] audio').count();
  await pageA.getByRole('button', { name: '录制语音消息' }).click();
  await pageA.getByRole('button', { name: /结束录音并发送/ }).waitFor({ timeout: 8000 });
  await pageA.waitForTimeout(1600);
  await pageA.getByRole('button', { name: /结束录音并发送/ }).click();
  await pageB.waitForFunction((n) => document.querySelectorAll('[data-msgid] audio').length > n, beforeB, { timeout: 30000 });
  await pageB.waitForTimeout(1000);
  const voiceBubble = pageB.locator('[data-msgid]:has(audio)').last();
  await voiceBubble.scrollIntoViewIfNeeded();
  await pageB.waitForFunction(() => {
    const a = Array.from(document.querySelectorAll('[data-msgid] audio')).pop();
    return a && a.readyState >= 2 && a.duration > 0;
  }, null, { timeout: 10000 });
  await voiceBubble.getByRole('button', { name: '播放语音' }).click();
  await pageB.waitForTimeout(900);
  const playing = await voiceBubble.evaluate((el) => {
    const a = el.querySelector('audio');
    return { paused: a?.paused, currentTime: a?.currentTime || 0, readyState: a?.readyState, duration: a?.duration, label: el.querySelector('button[aria-label]')?.getAttribute('aria-label') };
  });
  if (!(playing.readyState >= 2 && playing.currentTime > 0.05)) throw new Error('语音未真实播放: ' + JSON.stringify(playing));
  await shot(pageB, 'voice-message');
});

await step('服务端撤回有二次确认、双端实时更新为已撤回', async () => {
  await sendText(pageA, tRevoke);
  await waitBubble(pageB, tRevoke);
  await openBubbleMenu(pageA, tRevoke);
  await pageA.getByRole('menuitem', { name: '撤回消息' }).click();
  await pageA.getByRole('dialog').getByText('撤回后').waitFor({ timeout: 3000 });
  await pageA.getByRole('button', { name: '取消' }).click();
  await waitBubble(pageA, tRevoke);
  await openBubbleMenu(pageA, tRevoke);
  await pageA.getByRole('menuitem', { name: '撤回消息' }).click();
  await pageA.getByRole('button', { name: '确认撤回' }).click();
  await waitBubble(pageA, '消息已撤回');
  await waitBubble(pageB, '消息已撤回', 12000);
});

await step('仅本地删除有二次确认，仅 A 本地消失、B 保留', async () => {
  await sendText(pageA, tLocalDel);
  await waitBubble(pageB, tLocalDel);
  await openBubbleMenu(pageA, tLocalDel);
  await pageA.getByRole('menuitem', { name: '仅本地删除' }).click();
  await pageA.getByRole('dialog').getByText('仅本地删除消息').waitFor({ timeout: 3000 });
  await pageA.getByRole('button', { name: '取消' }).click();
  await waitBubble(pageA, tLocalDel);
  await openBubbleMenu(pageA, tLocalDel);
  await pageA.getByRole('menuitem', { name: '仅本地删除' }).click();
  await pageA.getByRole('button', { name: '确认删除' }).click();
  await pageA.waitForTimeout(700);
  if (await bubble(pageA, tLocalDel).count()) throw new Error('A 本地消息未删除');
  await waitBubble(pageB, tLocalDel);
});

await step('危险操作：删除会话先弹确认，取消后会话保留', async () => {
  await pageA.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
  await pageA.waitForTimeout(1500);
  const item = pageA.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first();
  await item.click({ button: 'right' });
  await pageA.getByRole('menu').waitFor({ timeout: 5000 });
  await pageA.getByRole('menuitem', { name: '删除会话' }).click();
  await pageA.getByRole('dialog').getByText('删除会话？').waitFor({ timeout: 3000 });
  await pageA.getByRole('button', { name: '取消' }).click();
  await pageA.waitForTimeout(500);
  await pageA.getByText('测试好友-备注').first().waitFor({ timeout: 3000 });
  await gotoDM(pageA);
});

console.log('RESULTS', JSON.stringify(results, null, 2));
const realErrors = [...new Set(consoleErrors.filter(e => !e.includes('setAppSDKVersion')))];
console.log('ERRORS', JSON.stringify(realErrors.slice(0, 20), null, 2));
fs.writeFileSync('reports/polish-core-results.json', JSON.stringify({ results, errors: realErrors }, null, 2));
await browser.close();
if (results.some(r => r.status === 'FAIL')) process.exitCode = 2;

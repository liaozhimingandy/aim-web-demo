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
const ctxA = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  permissions: ['microphone', 'camera'],
});
const A = await ctxA.newPage();
const Bctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone', 'camera'] });
const B = await Bctx.newPage();
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('pageerror', e => logs.push(`[${n}] PAGEERROR ${e.message}`));
  p.on('console', m => { if (m.type() === 'error' && !/setAppSDKVersion|favicon/.test(m.text())) logs.push(`[${n}] ${m.text().slice(0, 200)}`); });
}
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ name, status: 'PASS', ms: Date.now() - t }); console.log('PASS', name); }
  catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 3).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - t }); console.log('FAIL', name, msg);
    try { await A.screenshot({ path: `reports/screenshots/mobile-fail-${results.length}.png` }); } catch {}
    try { await B.screenshot({ path: `reports/screenshots/mobile-failB-${results.length}.png` }); } catch {}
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
const overflow = async (page) => page.evaluate(() => ({
  inner: window.innerWidth, doc: document.documentElement.scrollWidth, body: document.body.scrollWidth,
  offenders: Array.from(document.querySelectorAll('body *')).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.right > window.innerWidth + 1 && getComputedStyle(el).position !== 'fixed';
  }).slice(0, 5).map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}:${Math.round(el.getBoundingClientRect().right)}`),
}));
const cw = p => p.locator('[data-testid="call-window"]');

await step('移动端 390x844 登录：会话列表全宽展示、无横向溢出、侧栏默认收起', async () => {
  await login(A, token1);
  await A.getByPlaceholder('搜索会话').waitFor({ timeout: 10000 });
  const o = await overflow(A);
  if (o.doc > o.inner + 1 || o.body > o.inner + 1) throw new Error(`会话列表横向溢出 ${JSON.stringify(o)}`);
  if (await A.locator('.MuiDrawer-paper').isVisible().catch(() => false)) throw new Error('移动端侧栏默认可见，应临时抽屉收起');
  await A.screenshot({ path: 'reports/screenshots/mobile-conversations.png' });
});

await step('移动端导航抽屉：汉堡菜单打开、切换好友页后自动关闭、返回消息页', async () => {
  await A.locator('header button').first().click();
  await A.locator('.MuiDrawer-paper').waitFor({ state: 'visible', timeout: 5000 });
  await A.locator('.MuiDrawer-paper .MuiListItemButton-root').filter({ hasText: /^好友$/ }).click();
  await A.waitForURL(/\/app\/contacts/, { timeout: 8000 });
  await A.waitForTimeout(600);
  if (await A.locator('.MuiDrawer-paper').isVisible().catch(() => false)) throw new Error('路由切换后移动侧栏未关闭');
  await A.locator('header button').first().click();
  await A.locator('.MuiDrawer-paper .MuiListItemButton-root').filter({ hasText: /消息$/ }).click();
  await A.waitForURL(/\/app\/conversations/, { timeout: 8000 });
  await A.getByPlaceholder('搜索会话').waitFor({ timeout: 8000 });
});

await step('移动端会话列表→聊天切换与返回：聊天占满视野、输入栏在视口内、无横向溢出', async () => {
  await A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first().click();
  await A.waitForURL(/\/app\/conversations\?c=/, { timeout: 8000 });
  await A.getByPlaceholder(/发送消息给/).waitFor({ timeout: 10000 });
  await A.waitForTimeout(900);
  if (await A.getByPlaceholder('搜索会话').isVisible().catch(() => false)) throw new Error('进入聊天后会话列表仍可见');
  const back = A.getByRole('button', { name: '返回会话列表' });
  await back.waitFor({ state: 'visible', timeout: 5000 });
  const o = await overflow(A);
  if (o.doc > o.inner + 1 || o.body > o.inner + 1) throw new Error(`聊天页横向溢出 ${JSON.stringify(o)}`);
  const send = await A.getByRole('button', { name: '发送', exact: true }).boundingBox();
  if (!send || send.y + send.height > 844 + 1 || send.x < 0) throw new Error(`发送按钮不在视口内 ${JSON.stringify(send)}`);
  const input = await A.getByPlaceholder(/发送消息给/).boundingBox();
  if (!input || input.y < 56 || input.y + input.height > 800) throw new Error(`输入框位置异常 ${JSON.stringify(input)}`);
  await A.screenshot({ path: 'reports/screenshots/mobile-chat.png' });
});
await step('移动端返回会话列表', async () => {
  await A.getByRole('button', { name: '返回会话列表' }).click();
  await A.waitForURL((u) => !u.search.includes('c='), { timeout: 8000 });
  await A.getByPlaceholder('搜索会话').waitFor({ state: 'visible', timeout: 8000 });
  await A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first().click();
  await A.getByPlaceholder(/发送消息给/).waitFor({ timeout: 8000 });
  await A.waitForTimeout(600);
});

await step('移动端 Emoji 面板：尺寸不超视口、插入与发送、面板内无横向溢出', async () => {
  await A.getByRole('button', { name: '表情与贴纸' }).click();
  const picker = A.locator('[data-testid="emoji-picker"]');
  await picker.waitFor({ state: 'visible', timeout: 5000 });
  const bb = await picker.boundingBox();
  if (!bb || bb.x < -1 || bb.x + bb.width > 391 || bb.y < -1 || bb.y + bb.height > 845) throw new Error(`Emoji 面板超出视口 ${JSON.stringify(bb)}`);
  const po = await picker.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  if (po.sw > po.cw + 1) throw new Error(`Emoji 面板内部横向溢出 ${JSON.stringify(po)}`);
  await A.screenshot({ path: 'reports/screenshots/mobile-emoji.png' });
  await picker.locator('button[aria-label="😀"]').first().click();
  const input = A.getByPlaceholder(/发送消息给/);
  const val = await input.inputValue();
  if (!val.includes('😀')) throw new Error(`Emoji 未插入输入框: ${val}`);
  await A.getByRole('button', { name: '表情与贴纸' }).click();
  await picker.waitFor({ state: 'detached', timeout: 3000 }).catch(() => picker.waitFor({ state: 'hidden', timeout: 3000 }));
  await input.press('Escape');
  await input.fill('移动端验证消息 😀');
  await A.getByRole('button', { name: '发送', exact: true }).click();
  await A.locator('[data-msgid]').filter({ hasText: '移动端验证消息 😀' }).last().waitFor({ timeout: 12000 });
});

await step('移动端消息长按菜单：长按弹出、回复进入引用态、Escape 取消', async () => {
  const target = A.locator('[data-msgid]').filter({ hasText: '移动端验证消息 😀' }).last();
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error('目标消息不可见');
  const cdp = await ctxA.newCDPSession(A);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await A.evaluate(([px, py]) => { window.__dbgX = px; window.__dbgY = py; }, [x, y]);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] });
  await A.waitForTimeout(750);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  try { await A.getByRole('menuitem', { name: '回复' }).waitFor({ state: 'visible', timeout: 4000 }); }
  catch (e) {
    const dbg = await A.evaluate(() => ({
      menus: Array.from(document.querySelectorAll('[role="menu"], .MuiMenu-paper')).map((el) => el.textContent),
      items: Array.from(document.querySelectorAll('[role="menuitem"]')).map((el) => el.textContent),
      atPoint: document.elementFromPoint(window.__dbgX || 0, window.__dbgY || 0)?.outerHTML?.slice(0, 120),
    }));
    throw new Error(`长按未弹出菜单 dbg=${JSON.stringify(dbg)} box=${JSON.stringify(box)}`);
  }
  const items = await A.getByRole('menuitem').allInnerTexts();
  if (!items.some((t) => t.includes('仅本地删除')) || !items.some((t) => t.includes('复制'))) throw new Error(`长按菜单项不完整: ${items.join(',')}`);
  await A.screenshot({ path: 'reports/screenshots/mobile-longpress-menu.png' });
  await A.getByRole('menuitem', { name: '回复' }).click();
  await A.getByText(/回复 演示用户/).waitFor({ state: 'visible', timeout: 4000 });
  await A.getByPlaceholder(/发送消息给/).press('Escape');
  await A.getByText(/回复 演示用户/).waitFor({ state: 'hidden', timeout: 3000 });
  await cdp.detach();
});

await step('移动端图片预览：打开弹窗不撑破视口、图片加载成功、Escape 关闭无残留溢出', async () => {
  for (let i = 0; i < 8; i += 1) {
    if (await A.locator('main [data-msgid] img[alt]').count()) break;
    const more = A.getByRole('button', { name: /加载更早消息/ });
    if (!(await more.isVisible().catch(() => false))) break;
    await more.click();
    await A.waitForTimeout(1000);
  }
  const imgs = A.locator('main [data-msgid] img[alt]');
  const n = await imgs.count();
  if (!n) throw new Error('历史消息中未找到图片消息');
  const img = imgs.first();
  await img.scrollIntoViewIfNeeded();
  await img.click();
  const dialog = A.locator('.MuiDialog-root');
  await dialog.waitFor({ state: 'visible', timeout: 5000 });
  const dbb = await dialog.locator('.MuiDialog-paper').boundingBox();
  if (!dbb || dbb.x < -1 || dbb.x + dbb.width > 391) throw new Error(`图片预览弹窗超出视口 ${JSON.stringify(dbb)}`);
  const loaded = await dialog.locator('img').evaluate((el) => el.complete && el.naturalWidth > 0);
  if (!loaded) throw new Error('预览图片未成功加载');
  await A.screenshot({ path: 'reports/screenshots/mobile-image-preview.png' });
  await A.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached', timeout: 5000 });
  const o = await overflow(A);
  if (o.doc > o.inner + 1) throw new Error(`关闭预览后横向溢出 ${JSON.stringify(o)}`);
});

await step('移动端视频：气泡宽度不溢出、可真实加载播放、返回列表后元素卸载释放', async () => {
  // 加载更早历史页，确保包含真实上传的视频消息
  for (let i = 0; i < 8; i += 1) {
    const hasObjectVideo = await A.evaluate(() => Array.from(document.querySelectorAll('main [data-msgid] video')).some((v) => v.currentSrc.includes('/object/')));
    if (hasObjectVideo) break;
    const more = A.getByRole('button', { name: /加载更早消息/ });
    if (!(await more.isVisible().catch(() => false))) break;
    await more.click();
    await A.waitForTimeout(1200);
  }
  const vids = A.locator('main [data-msgid] video');
  const vn = await vids.count();
  if (!vn) throw new Error('历史消息中未找到视频消息');
  let vid = null;
  let vstate = null;
  for (let i = 0; i < vn && !vstate; i += 1) {
    const cand = vids.nth(i);
    await cand.scrollIntoViewIfNeeded();
    await A.waitForTimeout(500);
    const src = await cand.evaluate((el) => el.currentSrc);
    if (!src.includes('/object/')) continue;
    const vb = await cand.boundingBox();
    if (!vb || vb.x < 0 || vb.x + vb.width > 391) throw new Error(`视频气泡超出视口 ${JSON.stringify(vb)}`);
    await cand.evaluate((el) => { el.muted = true; void el.play().catch(() => undefined); });
    await A.waitForTimeout(1500);
    const st = await cand.evaluate((el) => ({ paused: el.paused, ct: el.currentTime, vw: el.videoWidth, vh: el.videoHeight, rs: el.readyState, err: el.error?.code, src: el.currentSrc.slice(0, 100) }));
    console.log('video candidate', i, JSON.stringify(st));
    if (st.vw > 0 || st.ct > 0.05) { vid = cand; vstate = st; }
  }
  if (!vid || !vstate) throw new Error('所有视频消息均无可播放媒体帧');
  await A.screenshot({ path: 'reports/screenshots/mobile-video.png' });
  await vid.evaluate((el) => el.pause());
  await A.getByRole('button', { name: '返回会话列表' }).click();
  await A.waitForURL((u) => !u.search.includes('c='), { timeout: 8000 });
  await A.waitForTimeout(400);
  if (await A.locator('main video').count()) throw new Error('返回列表后视频元素仍挂载');
});

await step('移动端横屏 844x390：聊天栏与 Emoji 面板不溢出且完整可操作', async () => {
  try {
  if (await A.getByRole('button', { name: '返回会话列表' }).isVisible().catch(() => false)) {
    await A.getByRole('button', { name: '返回会话列表' }).click();
  }
  await A.getByPlaceholder('搜索会话').waitFor({ timeout: 8000 });
  await A.setViewportSize({ width: 844, height: 390 });
  await A.waitForTimeout(500);
  const o = await overflow(A);
  if (o.doc > o.inner + 1 || o.body > o.inner + 1) throw new Error(`横屏会话列表横向溢出 ${JSON.stringify(o)}`);
  await A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first().click();
  await A.getByPlaceholder(/发送消息给/).waitFor({ timeout: 8000 });
  await A.waitForTimeout(700);
  const o2 = await overflow(A);
  if (o2.doc > o2.inner + 1 || o2.body > o2.inner + 1) throw new Error(`横屏聊天页横向溢出 ${JSON.stringify(o2)}`);
  const send = await A.getByRole('button', { name: '发送', exact: true }).boundingBox();
  if (!send || send.y + send.height > 390 + 1) throw new Error(`横屏发送按钮超出视口 ${JSON.stringify(send)}`);
  await A.getByRole('button', { name: '表情与贴纸' }).click();
  const picker = A.locator('[data-testid="emoji-picker"]');
  await picker.waitFor({ state: 'visible', timeout: 5000 });
  const bb = await picker.boundingBox();
  await A.screenshot({ path: 'reports/screenshots/mobile-landscape-emoji.png' });
  if (!bb || bb.y < -1 || bb.y + bb.height > 391 || bb.x < -1 || bb.x + bb.width > 845) throw new Error(`横屏 Emoji 面板超出视口 ${JSON.stringify(bb)}`);
  await picker.locator('button[aria-label="😀"]').first().click();
  const v = await A.getByPlaceholder(/发送消息给/).inputValue();
  if (!v.includes('😀')) throw new Error('横屏 Emoji 不可用');
  await A.getByRole('button', { name: '表情与贴纸' }).click();
  await A.getByPlaceholder(/发送消息给/).fill('');
  await A.setViewportSize({ width: 390, height: 844 });
  await A.waitForTimeout(500);
  } finally {
    await A.setViewportSize({ width: 390, height: 844 }).catch(() => undefined);
    await A.waitForTimeout(300);
  }
});

await step('移动端通话界面：语音通话与控制按钮位于视口内，可挂断', async () => {
  await login(B, token2);
  await B.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=u_demo_20261217`, { waitUntil: 'domcontentloaded' });
  await B.getByPlaceholder(/发送消息给/).waitFor({ timeout: 12000 });
  await B.waitForTimeout(1200);
  await A.getByRole('button', { name: '语音通话', exact: true }).click();
  await cw(B).waitFor({ timeout: 15000 });
  await cw(B).getByRole('button', { name: '接听' }).click();
  await A.locator('[data-testid="call-top-timer"]').waitFor({ timeout: 15000 });
  await A.waitForTimeout(700);
  const bb = await cw(A).boundingBox();
  if (!bb || bb.x < -1 || bb.y < -1 || bb.x + bb.width > 391 || bb.y + bb.height > 845) throw new Error(`移动端来电窗口超出视口 ${JSON.stringify(bb)}`);
  for (const name of ['麦克风', '挂断']) {
    const b = await cw(A).getByRole('button', { name }).boundingBox();
    if (!b || b.x < 0 || b.x + b.width > 390 || b.y < 0 || b.y + b.height > 844) throw new Error(`按钮 ${name} 不可点击/超出视口 ${JSON.stringify(b)}`);
  }
  await A.screenshot({ path: 'reports/screenshots/mobile-call-audio.png' });
  await cw(A).getByRole('button', { name: '挂断' }).click();
  await cw(A).waitFor({ state: 'detached', timeout: 8000 });
  await cw(B).waitFor({ state: 'detached', timeout: 8000 });
  await A.waitForTimeout(500);
});

await step('移动端视频通话界面：真实视频画面与本地小窗在视口内，摄像头/挂断可见', async () => {
  await A.getByRole('button', { name: '视频通话', exact: true }).click();
  await cw(B).waitFor({ timeout: 15000 });
  await cw(B).getByRole('button', { name: '接听' }).click();
  await A.locator('[data-testid="call-top-timer"]').waitFor({ timeout: 15000 });
  await A.waitForFunction(() => {
    const vids = Array.from(document.querySelectorAll('[data-testid="call-window"] video'));
    return vids.length >= 2 && vids.some((v) => v.videoWidth > 0 && v.readyState >= 2);
  }, null, { timeout: 20000 });
  const bb = await cw(A).boundingBox();
  if (!bb || bb.x < -1 || bb.y < -1 || bb.x + bb.width > 391 || bb.y + bb.height > 845) throw new Error(`移动端视频通话窗口超出视口 ${JSON.stringify(bb)}`);
  for (const name of ['麦克风', '摄像头', '挂断']) {
    const b = await cw(A).getByRole('button', { name }).boundingBox();
    if (!b || b.x < 0 || b.x + b.width > 390 || b.y < 0 || b.y + b.height > 844) throw new Error(`视频通话按钮 ${name} 超出视口 ${JSON.stringify(b)}`);
  }
  const o = await overflow(A);
  if (o.doc > o.inner + 1 || o.body > o.inner + 1) throw new Error(`视频通话页横向溢出 ${JSON.stringify(o)}`);
  await A.screenshot({ path: 'reports/screenshots/mobile-call-video.png' });
  await cw(A).getByRole('button', { name: '挂断' }).click();
  await cw(A).waitFor({ state: 'detached', timeout: 8000 });
  await cw(B).waitFor({ state: 'detached', timeout: 8000 });
});

console.log('RESULTS', JSON.stringify(results, null, 2));
console.log('LOGS', JSON.stringify(logs.slice(0, 25), null, 2));
fs.writeFileSync('reports/polish-mobile-results.json', JSON.stringify({ results, logs }, null, 2));
const failed = results.some((r) => r.status === 'FAIL');
await browser.close();
if (failed) process.exitCode = 2;
// 验证：刷新自动登录、当前会话主题色高亮、消息事件驱动 UI、无效 token 清理回登录页。
import { chromium } from 'playwright';
import fs from 'fs';

const BASE = 'http://127.0.0.1:5173';
const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const token2 = fs.readFileSync('reports/u2.token.txt', 'utf8').trim();
const peerA = 'u_demo_20261217';
const peerB = 'u_demo2_20261217';
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const sfx = Date.now().toString(36).slice(-4);
const results = [];
const pageErrors = [];

function fakeJwt(payload) {
  const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc(payload)}.sig`;
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const A = await ctxA.newPage();
const B = await ctxB.newPage();
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('pageerror', (e) => pageErrors.push(`[${n}] ${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|setAppSDKVersion/.test(m.text())) pageErrors.push(`[${n}] CONSOLE: ${m.text().slice(0, 220)}`);
  });
}

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, status: 'PASS', ms: Date.now() - started });
    console.log('PASS', name);
  } catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 5).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - started });
    console.log('FAIL', name, msg);
    try { await A.screenshot({ path: `reports/screenshots/events-failA-${results.length}.png` }); } catch {}
    try { await B.screenshot({ path: `reports/screenshots/events-failB-${results.length}.png` }); } catch {}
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
  await page.waitForFunction(() => document.body.innerText.includes('CONNECTED'), null, { timeout: 25000 });
  await page.waitForTimeout(1200);
}

async function waitConnected(page) {
  await page.waitForFunction(() => document.body.innerText.includes('CONNECTED'), null, { timeout: 25000 });
  await page.waitForTimeout(500);
}

const input = (p) => p.getByPlaceholder(/发送消息给/);
const bubble = (p, text) => p.locator('[data-msgid]').filter({ hasText: text }).last();
const convItem = (p, id) => p.locator(`[data-conversation-id="${id}"]`).first();

async function openDM(page, peer) {
  await page.goto(`${BASE}/app/conversations?c=${cid}&peer=${peer}`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(900);
}

await step('双账号登录并打开单聊', async () => {
  await login(A, token1);
  await login(B, token2);
  await openDM(A, peerB);
  await openDM(B, peerA);
});

await step('有效 token 刷新页面保持登录并自动重连', async () => {
  const before = await A.evaluate(() => localStorage.getItem('aim.session'));
  if (!before) throw new Error('登录后 aim.session 未持久化');
  await A.reload({ waitUntil: 'domcontentloaded' });
  await A.waitForTimeout(400);
  // 不应出现登录页或 BootSplash 长时间卡住；连接在后台自动恢复
  await A.getByText('演示用户').first().waitFor({ timeout: 15000 });
  if (!/\/app\/conversations/.test(A.url())) throw new Error(`刷新后被踢出应用: ${A.url()}`);
  await waitConnected(A);
  const after = await A.evaluate(() => localStorage.getItem('aim.session'));
  if (!after) throw new Error('刷新后 aim.session 被清除');
  const notice = await A.evaluate(() => sessionStorage.getItem('aim.loginNotice'));
  if (notice) throw new Error(`刷新出现登录失败提示: ${notice}`);
  await A.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
});

await step('当前会话在会话列表以主题色背景高亮', async () => {
  const item = convItem(A, cid);
  await item.waitFor({ timeout: 15000 });
  const active = await item.getAttribute('data-active');
  if (active !== 'true') throw new Error(`当前会话 data-active=${active}`);
  const style = await item.evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, color: s.color };
  });
  if (style.bg !== 'rgb(2, 122, 255)') throw new Error(`当前会话背景不是主题色 #027AFF: ${JSON.stringify(style)}`);
  if (style.color !== 'rgb(255, 255, 255)') throw new Error(`当前会话文字未使用对比色: ${JSON.stringify(style)}`);
  const other = A.locator('[data-conversation-id][data-active="false"]').first();
  await other.waitFor({ timeout: 10000 });
  const otherBg = await other.evaluate((el) => getComputedStyle(el).backgroundColor);
  if (otherBg === 'rgb(2, 122, 255)') throw new Error('非当前会话也被主题色高亮');
  await A.screenshot({ path: 'reports/screenshots/events-active-highlight.png' });
});

const msg1 = `事件回调消息-${sfx}`;
await step('收到消息时事件回调实时更新聊天气泡与会话预览（无刷新）', async () => {
  const started = Date.now();
  await input(B).fill(msg1);
  await input(B).press('Enter');
  await bubble(A, msg1).waitFor({ timeout: 6000 });
  await convItem(A, cid).filter({ hasText: msg1 }).waitFor({ timeout: 6000 });
  const elapsed = Date.now() - started;
  results.push({ name: 'message-event-latency-ms', status: 'INFO', elapsed });
  console.log('message event latency ms', elapsed);
});

const msg2 = `未读事件消息-${sfx}`;
await step('离开聊天页后新消息事件更新会话预览与未读角标', async () => {
  await A.goto(`${BASE}/app/conversations`, { waitUntil: 'domcontentloaded' });
  await convItem(A, cid).waitFor({ timeout: 15000 });
  await A.waitForTimeout(500);
  await input(B).fill(msg2);
  await input(B).press('Enter');
  const item = convItem(A, cid);
  await item.filter({ hasText: msg2 }).waitFor({ timeout: 6000 });
  const badge = item.locator('.MuiBadge-badge');
  await badge.waitFor({ state: 'visible', timeout: 6000 });
  const text = (await badge.innerText()).trim();
  if (!/^[1-9]\d*$/.test(text)) throw new Error(`未读角标未更新: ${text}`);
  // 全局未读总数由 OnTotalUnreadMessageCountChanged 事件回调驱动标题与侧栏角标
  await A.waitForFunction(() => /^\(\d+\) AIM$/.test(document.title), null, { timeout: 8000 });
  await A.screenshot({ path: 'reports/screenshots/events-unread-update.png' });
});

await step('刷新时接口暂时不可用不清登录态，恢复后自动重连', async () => {
  const pattern = '**/api/user/get_users_info';
  await A.route(pattern, (route) => route.abort());
  await A.reload({ waitUntil: 'domcontentloaded' });
  await A.getByText('演示用户').first().waitFor({ timeout: 15000 });
  await A.waitForTimeout(700);
  if (!/\/app\/conversations/.test(A.url())) throw new Error(`接口抖动时刷新被退回登录页: ${A.url()}`);
  const session = await A.evaluate(() => localStorage.getItem('aim.session'));
  if (!session) throw new Error('接口抖动时刷新清除了 aim.session');
  await A.unroute(pattern);
  await waitConnected(A);
  const notice = await A.evaluate(() => sessionStorage.getItem('aim.loginNotice'));
  if (notice) throw new Error(`临时网络错误不应写入登录失效提示: ${notice}`);
});

await step('无效 token 恢复会话时自动清理并回登录页', async () => {
  const ctxC = await browser.newContext();
  const session = { token: fakeJwt({ UserID: 'u_fake_token', PlatformID: 5, exp: Math.floor(Date.now() / 1000) + 3600 }), user: { userID: 'u_fake_token', nickname: '无效会话', faceURL: '' }, savedAt: Date.now(), expiresAt: Date.now() + 3600_000 };
  await ctxC.addInitScript((raw) => { try { localStorage.setItem('aim.session', raw); } catch {} }, JSON.stringify(session));
  const C = await ctxC.newPage();
  await C.goto(`${BASE}/app/conversations`, { waitUntil: 'domcontentloaded' });
  await C.waitForURL(/\/login/, { timeout: 20000 });
  const stored = await C.evaluate(() => localStorage.getItem('aim.session'));
  if (stored) throw new Error('无效 token 未清理本地会话');
  const notice = await C.evaluate(() => sessionStorage.getItem('aim.loginNotice'));
  if (!notice) throw new Error('无效 token 回登录页缺少提示');
  console.log('invalid token notice:', notice);
  await ctxC.close();
});

await step('越界 token 本地过期直接清理', async () => {
  const ctxD = await browser.newContext();
  const session = { token: fakeJwt({ UserID: 'u_fake_expired', PlatformID: 5, exp: Math.floor(Date.now() / 1000) - 60 }), user: { userID: 'u_fake_expired', nickname: '过期会话', faceURL: '' } };
  await ctxD.addInitScript((raw) => { try { localStorage.setItem('aim.session', raw); } catch {} }, JSON.stringify(session));
  const D = await ctxD.newPage();
  await D.goto(`${BASE}/app/conversations`, { waitUntil: 'domcontentloaded' });
  await D.waitForURL(/\/login/, { timeout: 15000 });
  const stored = await D.evaluate(() => localStorage.getItem('aim.session'));
  if (stored) throw new Error('过期 token 未清理');
  await ctxD.close();
});

const output = { sfx, results, pageErrors };
fs.writeFileSync('reports/events-autologin-results.json', JSON.stringify(output, null, 2));
console.log(JSON.stringify(output, null, 2));
await browser.close();
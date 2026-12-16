import { chromium } from 'playwright';
import fs from 'fs';

const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const token2 = fs.readFileSync('reports/u2.token.txt', 'utf8').trim();
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const sfx = Math.random().toString(36).slice(2, 6);
const results = [];
const logs = [];
let mode = '';

const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
async function step(name, fn) {
  const t = Date.now();
  try { const extra = await fn(); results.push({ name, status: 'PASS', detail: extra || '', ms: Date.now() - t }); console.log('PASS', name, extra ? `(${extra})` : ''); }
  catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 3).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - t }); console.log('FAIL', name, msg);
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
  await page.waitForTimeout(2200);
}
async function gotoDM(page, peer) {
  await page.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=${peer}`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1800);
}

const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const tab1 = await ctxA.newPage();
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const B = await ctxB.newPage();
for (const [n, p] of [['tab1', tab1], ['B', B]]) {
  p.on('pageerror', e => logs.push(`[${n}] PAGEERROR ${e.message}`));
  p.on('console', m => { if (m.type() === 'error' && !/setAppSDKVersion|favicon/.test(m.text())) logs.push(`[${n}] ${m.text().slice(0, 200)}`); });
}

await step('多标签页：同浏览器新开标签页恢复登录态，状态符合单会话/多连接策略', async () => {
  await login(tab1, token1);
  await gotoDM(tab1, 'u_demo2_20261217');
  const tab2 = await ctxA.newPage();
  tab2.on('pageerror', e => logs.push(`[tab2] PAGEERROR ${e.message}`));
  tab2.on('console', m => { if (m.type() === 'error' && !/setAppSDKVersion|favicon/.test(m.text())) logs.push(`[tab2] ${m.text().slice(0, 200)}`); });
  await tab2.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=u_demo2_20261217`, { waitUntil: 'domcontentloaded' });
  await tab2.waitForTimeout(5000);
  const u1 = tab1.url(); const u2 = tab2.url();
  globalThis.tab2 = tab2;
  if (u1.includes('/login') || u2.includes('/login')) {
    mode = 'exclusive';
    const kicked = u1.includes('/login') ? tab1 : tab2;
    const active = kicked === tab1 ? tab2 : tab1;
    if (!active.url().includes('/app/')) throw new Error(`两个标签页均未保持登录: tab1=${u1} tab2=${u2}`);
    await active.getByPlaceholder(/发送消息给/).waitFor({ timeout: 12000 });
    const notice = await kicked.locator('.MuiAlert-message, [role=alert]').allInnerTexts().catch(() => []);
    return `mode=exclusive 旧标签被踢回登录页；提示=${notice.join('/') || '无'}`;
  }
  mode = 'concurrent';
  await tab1.getByPlaceholder(/发送消息给/).waitFor({ timeout: 12000 });
  await tab2.getByPlaceholder(/发送消息给/).waitFor({ timeout: 12000 });
  return 'mode=concurrent 两个标签页同时在线';
});

await step('多标签页并发：B 连续发送 3 条消息，两个标签页各只显示一次且顺序一致，无重复投递', async () => {
  await login(B, token2);
  await gotoDM(B, 'u_demo_20261217');
  const tab2 = globalThis.tab2;
  const msgs = [`多标签A-${sfx}`, `多标签B-${sfx}`, `多标签C-${sfx}`];
  for (const m of msgs) {
    await B.getByPlaceholder(/发送消息给/).fill(m);
    await B.getByRole('button', { name: '发送', exact: true }).click();
    await B.waitForTimeout(350);
  }
  for (const m of msgs) await B.locator('[data-msgid]').filter({ hasText: m }).waitFor({ timeout: 12000 });
  await tab1.waitForTimeout(1200);
  for (const [name, tab] of [['tab1', tab1], ['tab2', tab2]]) {
    for (const m of msgs) {
      await tab.locator('[data-msgid]').filter({ hasText: m }).waitFor({ timeout: 12000 });
      const n = await tab.locator('[data-msgid]').filter({ hasText: m }).count();
      if (n !== 1) throw new Error(`${name} 消息「${m}」显示 ${n} 次，疑似重复投递`);
    }
    const order = await tab.locator('[data-msgid]').filter({ hasText: `多标签` }).allInnerTexts();
    const idx = msgs.map((m) => order.findIndex((t) => t.includes(m)));
    if (idx.some((i) => i < 0) || !(idx[0] < idx[1] && idx[1] < idx[2])) throw new Error(`${name} 消息顺序异常: ${JSON.stringify(idx)}`);
  }
  return `${mode}，每页各出现 1 次且顺序 A→B→C`;
});

await step('多标签页发送：tab1 发送消息，B 只收到一次，tab2 不重复渲染', async () => {
  const msg = `多标签发送-${sfx}`;
  const tab2 = globalThis.tab2;
  await tab1.getByPlaceholder(/发送消息给/).fill(msg);
  await tab1.getByRole('button', { name: '发送', exact: true }).click();
  await B.locator('[data-msgid]').filter({ hasText: msg }).waitFor({ timeout: 12000 });
  await B.waitForTimeout(1000);
  const bCount = await B.locator('[data-msgid]').filter({ hasText: msg }).count();
  if (bCount !== 1) throw new Error(`B 收到 ${bCount} 次`);
  await tab2.locator('[data-msgid]').filter({ hasText: msg }).waitFor({ timeout: 12000 });
  await tab2.waitForTimeout(700);
  const t2Count = await tab2.locator('[data-msgid]').filter({ hasText: msg }).count();
  if (t2Count !== 1) throw new Error(`tab2 显示 ${t2Count} 次`);
});

await step('Token 失效（本地缓存无效 Token）：刷新进入应用时自动清理会话并回登录页显示错误原因', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('aim.session', JSON.stringify({ token: 'invalid.expired.token', user: { userID: 'u_demo_20261217', nickname: '演示用户' } }));
  });
  await page.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/login/, { timeout: 10000 });
  await page.getByRole('button', { name: '直接填 Token' }).waitFor({ timeout: 10000 });
  const session = await page.evaluate(() => localStorage.getItem('aim.session'));
  if (session !== null) throw new Error('失效会话未被清理: ' + session);
  const alerts = await page.locator('[role=alert], .MuiAlert-message').allInnerTexts();
  if (!alerts.some((t) => t.trim())) throw new Error('登录页未显示失效原因');
  await page.screenshot({ path: 'reports/screenshots/state-invalid-token.png' });
  await ctx.close();
  return `提示：${alerts.join(' / ').slice(0, 80)}`;
});

await step('损坏的本地会话数据：自动清理并回到登录页，不白屏', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.setItem('aim.session', '{broken-json'));
  await page.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/login/, { timeout: 15000 });
  await page.getByRole('button', { name: '直接填 Token' }).waitFor({ timeout: 10000 });
  const session = await page.evaluate(() => localStorage.getItem('aim.session'));
  if (session !== null) throw new Error('损坏会话未清理');
  await ctx.close();
});

await step('退出登录后另一标签页不会继续保留旧账号状态（storage 同步检查）', async () => {
  const tab2 = globalThis.tab2;
  // 当前策略若为单会话独占，tab1 已被踢；并发模式下点击 tab1 退出并观察 tab2
  if (mode === 'exclusive') {
    // 关闭旧标签即可，避免影响后续测试
    await tab1.close().catch(() => {});
    return 'exclusive 模式：旧标签已回登录页，无需额外处理';
  }
  await tab1.locator('.MuiDrawer-paper').getByRole('button', { name: '账号菜单' }).click();
  await tab1.getByRole('menuitem', { name: '退出登录' }).click();
  await tab1.waitForURL(/\/login/, { timeout: 10000 });
  await tab2.waitForURL(/\/login/, { timeout: 10000 });
  const left = await tab2.evaluate(() => localStorage.getItem('aim.session'));
  if (left !== null) throw new Error('退出后 aim.session 仍残留');
  return '其他标签页通过 storage 事件同步退出并回到登录页';
});

console.log('RESULTS', JSON.stringify(results, null, 2));
console.log('LOGS', JSON.stringify(logs.slice(0, 20), null, 2));
fs.writeFileSync('reports/polish-state-results.json', JSON.stringify({ results, logs, mode }, null, 2));
const failed = results.some((r) => r.status === 'FAIL');
await browser.close();
if (failed) process.exitCode = 2;
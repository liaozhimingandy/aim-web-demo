// 本轮 Web 增强的浏览器 E2E：撤回倒计时/撤回事件、事件诊断面板、黑名单增删。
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

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const A = await ctxA.newPage();
const B = await ctxB.newPage();
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('pageerror', (e) => pageErrors.push(`[${n}] ${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|setAppSDKVersion/.test(m.text())) {
      pageErrors.push(`[${n}] CONSOLE: ${m.text().slice(0, 240)}`);
    }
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
    try { await A.screenshot({ path: `reports/screenshots/web-enhance-failA-${results.length}.png` }); } catch {}
    try { await B.screenshot({ path: `reports/screenshots/web-enhance-failB-${results.length}.png` }); } catch {}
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
  await page.waitForTimeout(2500);
}

async function gotoDM(page, peer) {
  await page.goto(`${BASE}/app/conversations?c=${cid}&peer=${peer}`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
}

const input = (p) => p.getByPlaceholder(/发送消息给/);
const bubble = (p, text) => p.locator('[data-msgid]').filter({ hasText: text }).last();

async function waitBubble(p, text, timeout = 15000) {
  await p.locator('[data-msgid]').filter({ hasText: text }).last().waitFor({ timeout });
}

async function sendText(p, text) {
  const box = input(p);
  await box.fill(text);
  await box.press('Enter');
  await waitBubble(p, text);
}

await step('双用户登录并进入单聊', async () => {
  await login(A, token1);
  await login(B, token2);
  await gotoDM(A, peerB);
  await gotoDM(B, peerA);
});

const recallText = `撤回验证-${sfx}`;
await step('撤回入口展示 2 分钟倒计时且每秒刷新', async () => {
  await sendText(A, recallText);
  await waitBubble(B, recallText);
  const b = bubble(A, recallText);
  await b.scrollIntoViewIfNeeded();
  await b.click({ button: 'right' });
  const menu = A.getByRole('menu');
  await menu.waitFor({ timeout: 5000 });
  const item = menu.getByRole('menuitem', { name: /撤回消息/ });
  await item.waitFor({ timeout: 3000 });
  const first = (await item.innerText()).replace(/\s+/g, ' ');
  if (!/剩余\s*[12]:\d{2}/.test(first)) throw new Error(`未显示撤回剩余时间: ${first}`);
  if (await item.getAttribute('aria-disabled')) throw new Error(`新消息撤回入口不应禁用: ${first}`);
  await A.waitForTimeout(1500);
  const second = (await item.innerText()).replace(/\s+/g, ' ');
  if (second === first) throw new Error(`倒计时未刷新: ${first}`);
  if (!/剩余\s*[12]:\d{2}/.test(second)) throw new Error(`倒计时格式异常: ${second}`);
  await A.screenshot({ path: 'reports/screenshots/web-enhance-recall-menu.png' });
  await A.keyboard.press('Escape');
});

await step('确认撤回后双方实时显示 [消息已撤回]', async () => {
  const b = bubble(A, recallText);
  await b.scrollIntoViewIfNeeded();
  await b.click({ button: 'right' });
  const menu = A.getByRole('menu');
  await menu.waitFor({ timeout: 5000 });
  await menu.getByRole('menuitem', { name: /撤回消息/ }).click();
  const dialog = A.getByRole('dialog');
  await dialog.waitFor({ timeout: 5000 });
  const dialogText = await dialog.innerText();
  if (!dialogText.includes('2 分钟') || !dialogText.includes('引用消息也可撤回')) throw new Error(`撤回确认文案异常: ${dialogText}`);
  await dialog.getByRole('button', { name: '确认撤回' }).click();
  await A.waitForFunction(() => [...document.querySelectorAll('[data-msgid]')].some((el) => (el.textContent || '').includes('[消息已撤回]')), null, { timeout: 15000 });
  await B.waitForFunction(() => [...document.querySelectorAll('[data-msgid]')].some((el) => (el.textContent || '').includes('[消息已撤回]')), null, { timeout: 15000 });
});

await step('DevTools 事件总线诊断展示内核事件与分发计数', async () => {
  await A.goto(`${BASE}/dev-tools`, { waitUntil: 'domcontentloaded' });
  await A.getByText('事件总线 / 回调分发诊断').waitFor({ timeout: 15000 });
  await A.waitForTimeout(1500);
  const panel = A.locator('.MuiPaper-root').filter({ hasText: '事件总线 / 回调分发诊断' });
  const text = await panel.innerText();
  if (text.includes('暂无内核事件')) throw new Error(`诊断面板未见内核事件: ${text}`);
  if (!/内核事件\s*\d+/.test(text) || !/已分发\s*\d+/.test(text)) throw new Error(`缺少事件统计: ${text}`);
  if (!/OnRecvNewMessage|OnNewRecvMessageRevoked|OnConnectSuccess|OnRecvNewMessages/.test(text)) throw new Error(`最近事件缺少业务事件名: ${text}`);
  await A.screenshot({ path: 'reports/screenshots/web-enhance-event-diagnostics.png' });
});

await step('设置页黑名单：加入、刷新后仍在、移出', async () => {
  await A.goto(`${BASE}/app/settings`, { waitUntil: 'domcontentloaded' });
  const panel = A.locator('.MuiPaper-root').filter({ hasText: '隐私与安全 · 黑名单' });
  await panel.waitFor({ timeout: 15000 });
  await panel.getByText('黑名单为空').or(panel.locator('.MuiListItem-root')).first().waitFor({ timeout: 10000 }).catch(() => undefined);
  const existing = panel.locator('.MuiListItem-root').filter({ hasText: peerB });
  if (await existing.count() > 0) {
    await existing.getByRole('button', { name: `移出黑名单 ${peerB}` }).click();
    await existing.waitFor({ state: 'detached', timeout: 10000 });
  }
  await panel.getByPlaceholder('输入要拉黑的 AIM 用户 ID').fill(peerB);
  await panel.getByRole('button', { name: '拉黑', exact: true }).click();
  const row = panel.locator('.MuiListItem-root').filter({ hasText: peerB });
  await row.waitFor({ timeout: 15000 });
  await panel.getByRole('button', { name: '刷新黑名单' }).click();
  await row.waitFor({ timeout: 10000 });
  await row.getByRole('button', { name: `移出黑名单 ${peerB}` }).click();
  await row.waitFor({ state: 'detached', timeout: 15000 });
  await A.screenshot({ path: 'reports/screenshots/web-enhance-blacklist.png' });
});

const output = { sfx, results, pageErrors };
fs.writeFileSync('reports/web-enhance-results.json', JSON.stringify(output, null, 2));
console.log(JSON.stringify(output, null, 2));
await browser.close();
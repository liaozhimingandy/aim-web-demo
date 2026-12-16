import { chromium } from 'playwright';
import fs from 'fs';

const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const token2 = fs.readFileSync('reports/u2.token.txt', 'utf8').trim();
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const sfx = Date.now().toString(36).slice(-4);
const results = [];
const consoleErrors = [];

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const pageA = await ctxA.newPage();
const pageB = await ctxB.newPage();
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
    try { await pageA.screenshot({ path: `reports/screenshots/resilience-fail-${results.length}.png` }); } catch {}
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
async function gotoDM(page, peer = 'u_demo2_20261217') {
  await page.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=${peer}`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
}
const input = p => p.getByPlaceholder(/发送消息给/);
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
async function shot(p, name) { await p.screenshot({ path: `reports/screenshots/resilience-${name}.png` }); }

await step('双用户登录并准备私聊', async () => {
  await login(pageA, token1);
  await login(pageB, token2);
  await gotoDM(pageA, 'u_demo2_20261217');
  await gotoDM(pageB, 'u_demo_20261217');
});

const draftDM = '草稿-DM-' + sfx;
const draftGroup = '草稿-群-' + sfx;
await step('会话切换时草稿隔离、不串会话', async () => {
  await input(pageA).fill(draftDM);
  await pageA.waitForTimeout(400);
  await pageA.locator('.MuiListItemButton-root').filter({ hasText: '产品测试群' }).first().click();
  await pageA.getByPlaceholder('发送消息给 产品测试群').waitFor({ timeout: 10000 });
  if ((await input(pageA).inputValue()) !== '') throw new Error('切到群聊后出现了私聊草稿');
  await input(pageA).fill(draftGroup);
  await pageA.waitForTimeout(400);
  await pageA.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first().click();
  await pageA.getByPlaceholder('发送消息给 测试好友-备注').waitFor({ timeout: 10000 });
  if ((await input(pageA).inputValue()) !== draftDM) throw new Error(`切回私聊草稿丢失: ${await input(pageA).inputValue()}`);
  await pageA.locator('.MuiListItemButton-root').filter({ hasText: '产品测试群' }).first().click();
  await pageA.getByPlaceholder('发送消息给 产品测试群').waitFor({ timeout: 10000 });
  if ((await input(pageA).inputValue()) !== draftGroup) throw new Error(`切回群聊草稿丢失: ${await input(pageA).inputValue()}`);
  await shot(pageA, 'draft-isolation');
  await pageA.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first().click();
  await pageA.getByPlaceholder('发送消息给 测试好友-备注').waitFor({ timeout: 10000 });
  await input(pageA).fill('');
});

const searchText = '搜索定位-' + sfx;
await step('会话内搜索 Ctrl+F 并点击结果定位高亮', async () => {
  await sendText(pageA, searchText);
  await waitBubble(pageB, searchText);
  await pageA.keyboard.press('Control+f');
  const dialog = pageA.getByRole('dialog');
  await dialog.getByText('搜索聊天记录').waitFor({ timeout: 5000 });
  await dialog.getByLabel('关键词').fill(searchText);
  await dialog.getByRole('button', { name: '搜索', exact: true }).click();
  await dialog.getByText(searchText).first().waitFor({ timeout: 8000 });
  await dialog.getByText(searchText).first().click();
  await pageA.waitForTimeout(500);
  const highlighted = await pageA.locator('[data-msgid]').evaluateAll((els) => els.some((el) => getComputedStyle(el).backgroundColor.includes('2, 122, 255')));
  if (!highlighted) throw new Error('会话内搜索定位后未高亮');
});

const globalText = '全局搜索定位-' + sfx;
await step('全局搜索 Ctrl+K 搜索消息并跳转定位', async () => {
  await sendText(pageA, globalText);
  await waitBubble(pageB, globalText);
  await pageA.keyboard.press('Control+k');
  const dialog = pageA.getByRole('dialog');
  const searchBox = dialog.getByPlaceholder(/全局搜索/);
  await searchBox.waitFor({ timeout: 5000 });
  await searchBox.fill(globalText);
  await pageA.waitForTimeout(1800);
  const hit = dialog.getByText(globalText, { exact: false }).last();
  await hit.waitFor({ timeout: 8000 });
  await hit.click();
  await pageA.waitForTimeout(1500);
  if (!pageA.url().includes(cid)) throw new Error('全局搜索未跳转到目标会话: ' + pageA.url());
  await waitBubble(pageA, globalText);
  await shot(pageA, 'global-search-located');
});

const unreadText = '未读排序-' + sfx;
await step('未读消息：会话列表角标、排序与进入会话后清零；自己发送不计未读', async () => {
  await pageA.locator('.MuiListItemButton-root').filter({ hasText: /好友$/ }).first().click();
  await pageA.waitForTimeout(1000);
  await sendText(pageB, unreadText);
  await pageA.locator('.MuiListItemButton-root').filter({ hasText: /消息$/ }).first().click();
  await pageA.waitForTimeout(1800);
  const item = pageA.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first();
  await item.waitFor({ timeout: 8000 });
  if (!(await item.innerText()).includes(unreadText)) throw new Error('会话列表未更新最新消息: ' + (await item.innerText()).slice(0, 80));
  const badge = item.locator('.MuiBadge-badge');
  const badgeCount = await badge.count();
  const badgeText = badgeCount ? (await badge.first().innerText()).trim() : '';
  const badgeVisible = badgeCount ? await badge.first().isVisible().catch(() => false) : false;
  if (!badgeVisible || !(Number(badgeText) > 0)) throw new Error(`未读角标未显示 count=${badgeCount} text=${badgeText}`);
  const listTitles = await pageA.locator('.MuiListItemButton-root').allInnerTexts();
  const idxDM = listTitles.findIndex(t => t.includes('测试好友-备注'));
  const idxGroup = listTitles.findIndex(t => t.includes('产品测试群'));
  if (!(idxDM >= 0 && idxGroup >= 0 && idxDM < idxGroup)) throw new Error(`有新消息的会话未排到前面 DM=${idxDM} group=${idxGroup}`);
  await shot(pageA, 'unread-list');
  await item.click();
  await pageA.waitForTimeout(1800);
  const itemAfter = pageA.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first();
  const badgeAfter = itemAfter.locator('.MuiBadge-badge');
  const stillUnread = (await badgeAfter.count()) > 0 && await badgeAfter.first().isVisible().catch(() => false);
  if (stillUnread) throw new Error('打开会话后未读角标未清零');
  // 自己发送消息后，自己会话列表不应增加未读
  const ownText = '自己发送不计未读-' + sfx;
  await sendText(pageA, ownText);
  await pageA.waitForTimeout(1200);
  const remainingBadge = pageA.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first().locator('.MuiBadge-badge');
  if (await remainingBadge.count() && await remainingBadge.first().isVisible().catch(() => false)) {
    const n = Number((await remainingBadge.first().innerText()).trim());
    if (n > 0) throw new Error('自己发送消息后出现未读数 ' + n);
  }
});

const offlineText = '离线发送重试-' + sfx;
await step('断网发送失败有错误与重试，恢复网络后 WS 重连成功并可重试送达', async () => {
  const box = input(pageA);
  await ctxA.setOffline(true);
  try {
  await pageA.waitForTimeout(1200);
  await box.fill(offlineText);
  await box.press('Enter');
  const b = bubble(pageA, offlineText);
  await b.getByText(/未送达|发送失败/).first().waitFor({ timeout: 20000 });
  await shot(pageA, 'offline-failed');
  await ctxA.setOffline(false);
  await pageA.locator('button').filter({ hasText: /^connected$/ }).first().waitFor({ timeout: 25000 }).catch(() => {});
  await pageA.waitForTimeout(1200);
  const retryBtn = b.locator('button[aria-label="重试发送"]');
  if (await retryBtn.count()) await retryBtn.first().click();
  else await b.locator('button').last().click();
  await waitBubble(pageB, offlineText, 20000);
  await pageB.waitForTimeout(500);
  } finally {
    await ctxA.setOffline(false).catch(() => undefined);
  }
});

await step('页面刷新后登录态与历史消息保留', async () => {
  await pageA.reload({ waitUntil: 'domcontentloaded' });
  await input(pageA).waitFor({ timeout: 15000 });
  await waitBubble(pageA, offlineText, 10000);
  await waitBubble(pageA, unreadText, 10000);
  await pageA.locator('button').filter({ hasText: /^connected$/ }).first().waitFor({ timeout: 20000 }).catch(() => {});
});

await step('退出登录清理运行时状态，重新登录后数据恢复', async () => {
  const menuBtn = pageA.locator('button').filter({ has: pageA.locator('[data-testid="SettingsOutlinedIcon"]') }).last();
  await menuBtn.click();
  await pageA.getByRole('menuitem', { name: '退出登录' }).click();
  await pageA.waitForURL(/\/login/, { timeout: 15000 });
  if (await pageA.evaluate(() => localStorage.getItem('aim.session'))) throw new Error('退出登录后 aim.session 未清理');
  await login(pageA, token1);
  await gotoDM(pageA, 'u_demo2_20261217');
  await waitBubble(pageA, offlineText, 10000);
  await waitBubble(pageA, globalText, 10000);
});

await step('非法 Token 登录被拒绝且停留在登录页并有错误提示', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const p = await ctx.newPage();
  await p.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
  const quick = p.getByRole('button', { name: '直接填 Token' });
  await quick.waitFor({ timeout: 15000 });
  if (await quick.isVisible().catch(() => false)) await quick.click();
  await p.getByLabel('用户 Token').fill('invalid.token.value');
  await p.getByRole('button', { name: '用 Token 进入' }).click();
  await p.waitForTimeout(3500);
  if (!p.url().includes('/login')) throw new Error('非法 Token 未停留在登录页: ' + p.url());
  const alertText = await p.locator('.MuiAlert-message, [role="alert"]').allInnerTexts().catch(() => []);
  const bodyText = await p.locator('body').innerText();
  if (!alertText.length && !/失败|错误|无效|过期|error/i.test(bodyText)) throw new Error('非法 Token 无错误提示');
  await ctx.close();
});

console.log('RESULTS', JSON.stringify(results, null, 2));
const realErrors = [...new Set(consoleErrors.filter(e => !e.includes('setAppSDKVersion')))];
console.log('ERRORS', JSON.stringify(realErrors.slice(0, 20), null, 2));
fs.writeFileSync('reports/polish-resilience-results.json', JSON.stringify({ results, errors: realErrors }, null, 2));
await browser.close();
if (results.some(r => r.status === 'FAIL')) process.exitCode = 2;

// 验证：好友/群组合并为「通讯录」三列布局（列表可展开、选中高亮、资料页、旧路由兼容、移动端单列）
import { chromium } from 'playwright';
import fs from 'fs';

const BASE = 'http://127.0.0.1:5173';
const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const FRIEND_ID = 'u_demo2_20261217';
const results = [];
const pageErrors = [];
let A;

function assert(cond, msg) { if (!cond) throw new Error(msg); }
async function step(name, fn) {
  const started = Date.now();
  try { await fn(); results.push({ name, status: 'PASS', ms: Date.now() - started }); console.log('PASS', name); }
  catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 6).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - started });
    console.log('FAIL', name, msg);
    try { await A.screenshot({ path: `reports/screenshots/contacts-merged-fail-${results.length}.png`, fullPage: false }); } catch {}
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

const bg = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
const fg = (locator) => locator.evaluate((el) => getComputedStyle(el).color);
/** 判断背景是否为主题色 #027AFF（忽略 alpha 与渲染微差，MUI 可能输出带透明度的中间值） */
function isBrandColor(value) {
  const m = String(value).match(/rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
  if (!m) return false;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return Math.abs(r - 2) <= 8 && Math.abs(g - 122) <= 8 && Math.abs(b - 255) <= 8;
}
const isWhite = (value) => {
  const m = String(value).match(/rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
  return Boolean(m) && [1, 2, 3].every((i) => Number(m[i]) >= 245);
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
A = await ctx.newPage();
A.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message}`));
A.on('console', (m) => {
  if (m.type() === 'error' && !/favicon|setAppSDKVersion/.test(m.text())) pageErrors.push(`console: ${m.text().slice(0, 240)}`);
});

await step('登录测试账号', async () => { await login(A, token1); });

await step('侧边栏只剩一个「通讯录」入口（好友/群组已合并）', async () => {
  const drawer = A.locator('.MuiDrawer-paper').first();
  await drawer.waitFor({ timeout: 10000 });
  const text = await drawer.innerText();
  assert(text.includes('通讯录'), `侧边栏缺少通讯录：${text}`);
  assert(!/\b好友\b/.test(text), `侧边栏仍存在独立「好友」入口：${text}`);
  assert(!/\b群组\b/.test(text), `侧边栏仍存在独立「群组」入口：${text}`);
  assert((text.match(/通讯录/g) || []).length === 1, '通讯录入口应唯一');
});

await step('通讯录为三列布局：列表列 + 右侧资料列', async () => {
  await A.locator('.MuiDrawer-paper').first().getByRole('button', { name: '通讯录' }).click();
  await A.waitForURL(/\/app\/contacts/, { timeout: 10000 });
  await A.getByTestId('contacts-list').waitFor({ timeout: 10000 });
  const list = await A.getByTestId('contacts-list').boundingBox();
  const detail = await A.getByTestId('contacts-detail').boundingBox();
  assert(list && detail, '未渲染列表列或资料列');
  assert(Math.abs(list.width - 320) <= 2, `列表列宽度应约 320px，实际 ${list.width}`);
  assert(detail.x >= list.x + list.width - 2, '资料列未位于列表列右侧');
  assert(detail.width > 600, `桌面端资料列过窄：${detail.width}`);
  await A.getByText('选择好友或群组查看资料').waitFor({ timeout: 5000 });
  await A.waitForTimeout(900); // 等好友/群组列表加载完成再截图
  await A.screenshot({ path: 'reports/screenshots/contacts-merged-desktop.png' });
});

await step('群组 / 好友分组可展开收起', async () => {
  const groupItems = A.getByTestId('contacts-group-items');
  // 群组默认收起，好友列表优先可见
  assert(!(await groupItems.count()), '群组分组默认应收起');
  await A.getByTestId('contacts-section-groups').click();
  await groupItems.waitFor({ timeout: 8000 });
  await A.getByTestId('contacts-section-groups').click();
  await groupItems.waitFor({ state: 'detached', timeout: 5000 });
  await A.getByTestId('contacts-section-groups').click();
  await groupItems.waitFor({ timeout: 5000 });
  const friendItems = A.getByTestId('contacts-friend-items');
  await friendItems.waitFor({ timeout: 8000 });
  await A.getByTestId('contacts-section-friends').click();
  await friendItems.waitFor({ state: 'detached', timeout: 5000 });
  await A.getByTestId('contacts-section-friends').click();
  await friendItems.waitFor({ timeout: 5000 });
});

let groupID = '';
await step('选中群组：最右列显示群组资料且列表项主题色高亮', async () => {
  const first = A.locator('[data-testid="contacts-group-items"] [data-group-id]').first();
  await first.waitFor({ timeout: 8000 });
  groupID = (await first.getAttribute('data-group-id')) || '';
  assert(groupID, '群组项缺少 data-group-id');
  await first.click();
  await A.getByTestId('contact-detail-group').waitFor({ timeout: 8000 });
  const detailText = await A.getByTestId('contact-detail-group').innerText();
  assert(detailText.includes('群成员'), '群资料页缺少群成员区块');
  assert(detailText.includes(groupID), '群资料页未展示群号');
  const selected = A.locator(`[data-group-id="${groupID}"]`);
  assert((await selected.getAttribute('data-active')) === 'true', '选中的群组未标记 active');
  const color = await bg(selected);
  assert(isBrandColor(color), `选中群组背景应为主题色，实际 ${color}`);
  assert(isWhite(await fg(selected)), '选中群组文字应为反色（白色）');
  assert(new URL(A.url()).searchParams.get('group') === groupID, 'URL 未记录选中的群组，刷新后无法保持');
  await A.screenshot({ path: 'reports/screenshots/contacts-merged-group-selected.png' });
});

await step('切换选中好友：资料列切换为好友资料，高亮从群组迁移到好友', async () => {
  await A.getByPlaceholder('搜索好友 / 群组 / 用户ID').fill('测试好友');
  const friendItem = A.locator(`[data-friend-id="${FRIEND_ID}"]`);
  await friendItem.waitFor({ timeout: 8000 });
  await friendItem.click();
  await A.getByTestId('contact-detail-friend').waitFor({ timeout: 8000 });
  await A.waitForTimeout(400); // 等待选中态背景色过渡结束
  const detailText = await A.getByTestId('contact-detail-friend').innerText();
  assert(detailText.includes('好友备注'), '好友资料页缺少备注编辑区');
  assert(detailText.includes(FRIEND_ID), '好友资料页未展示 AIM ID');
  assert((await A.locator(`[data-friend-id="${FRIEND_ID}"]`).getAttribute('data-active')) === 'true', '选中的好友未标记 active');
  const friendBg = await bg(A.locator(`[data-friend-id="${FRIEND_ID}"]`));
  assert(isBrandColor(friendBg), `选中好友背景不是主题色，实际 ${friendBg}`);
  assert(isWhite(await fg(A.locator(`[data-friend-id="${FRIEND_ID}"]`))), '选中好友文字应为反色（白色）');
  // 搜索过滤后旧群组项可能已被过滤出列表，存在时必须已取消高亮
  const oldGroup = A.locator(`[data-group-id="${groupID}"]`);
  if (await oldGroup.count()) {
    assert((await oldGroup.getAttribute('data-active')) === 'false', '旧群组选中项未取消高亮');
    assert(!isBrandColor(await bg(oldGroup)), '旧群组仍保留主题色背景');
  }
  await A.screenshot({ path: 'reports/screenshots/contacts-merged-friend-highlight.png' });
});

await step('旧路由 /app/groups 自动跳转到 /app/contacts', async () => {
  await A.goto(`${BASE}/app/groups`, { waitUntil: 'domcontentloaded' });
  await A.waitForURL(/\/app\/contacts/, { timeout: 10000 });
  await A.getByTestId('contacts-list').waitFor({ timeout: 8000 });
});

await step('深链 ?friend=<id> 自动选中并高亮（全局搜索跳转兼容）', async () => {
  await A.goto(`${BASE}/app/contacts?friend=${FRIEND_ID}`, { waitUntil: 'domcontentloaded' });
  await A.getByTestId('contact-detail-friend').waitFor({ timeout: 10000 });
  assert((await A.getByTestId('contact-detail-friend').getAttribute('data-contact-id')) === FRIEND_ID, '深链未选中目标好友');
  assert((await A.locator(`[data-friend-id="${FRIEND_ID}"]`).getAttribute('data-active')) === 'true', '深链选中的好友未高亮');
});

await step('刷新后保持选中（URL 驱动）', async () => {
  await A.reload({ waitUntil: 'domcontentloaded' });
  await A.getByTestId('contact-detail-friend').waitFor({ timeout: 15000 });
  assert((await A.getByTestId('contact-detail-friend').getAttribute('data-contact-id')) === FRIEND_ID, '刷新后丢失选中项');
});

await step('移动端单列：列表占满，选中后显示资料并可返回', async () => {
  await A.setViewportSize({ width: 390, height: 844 });
  await A.goto(`${BASE}/app/contacts`, { waitUntil: 'domcontentloaded' });
  await A.getByTestId('contacts-list').waitFor({ timeout: 10000 });
  await A.waitForTimeout(600);
  const list = await A.getByTestId('contacts-list').boundingBox();
  assert(list && list.width >= 380, `移动端列表未占满宽度：${list?.width}`);
  assert(!(await A.getByTestId('contacts-detail').isVisible()), '移动端未选中时不应展示资料列');
  await A.getByTestId('contacts-section-groups').click();
  const first = A.locator('[data-testid="contacts-group-items"] [data-group-id]').first();
  await first.waitFor({ timeout: 8000 });
  await first.click();
  await A.getByTestId('contact-detail-group').waitFor({ timeout: 8000 });
  assert(await A.getByTestId('contact-detail-group').isVisible(), '移动端未显示群资料');
  assert(!(await A.getByTestId('contacts-list').isVisible()), '移动端选中后列表应隐藏');
  await A.waitForTimeout(1200); // 等群成员列表拉取完成再截图
  await A.screenshot({ path: 'reports/screenshots/contacts-merged-mobile.png' });
  await A.getByRole('button', { name: '返回通讯录' }).click();
  await A.getByTestId('contacts-list').waitFor({ timeout: 5000 });
  assert(await A.getByTestId('contacts-list').isVisible(), '返回后列表未恢复');
  await A.setViewportSize({ width: 1440, height: 900 });
});

await step('页面无运行时异常', async () => { assert(pageErrors.length === 0, `运行时报错：${pageErrors.slice(0, 3).join(' ｜ ')}`); });

const passed = results.filter((r) => r.status === 'PASS').length;
fs.writeFileSync('reports/contacts-merged-results.json', JSON.stringify({ passed, total: results.length, results, pageErrors }, null, 2));
console.log(`\n${passed}/${results.length} passed`);
await browser.close();
if (passed !== results.length) process.exit(1);

// 验证微信风格发起群聊：好友多选/筛选、用户 ID 搜索、自动群名、邀请成员复用选择器。
import { chromium } from 'playwright';
import fs from 'fs';

const BASE = 'http://127.0.0.1:5173';
const tokenA = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const peerB = 'u_demo2_20261217';
const friendName = '测试好友-备注';
const selfID = 'u_demo_20261217';
const sfx = Date.now().toString(36).slice(-5);
const results = [];
const pageErrors = [];

function assert(cond, msg) { if (!cond) throw new Error(msg); }
async function step(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); console.log('PASS', name); }
  catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 4).join(' | ');
    results.push({ name, status: 'FAIL', error: msg }); console.log('FAIL', name, msg);
    try { await page.screenshot({ path: `reports/screenshots/group-picker-fail-${results.length}.png` }); } catch {}
  }
}

async function registerTemp(prefix) {
  const userID = `u_${prefix}_${sfx}`;
  const nickname = `${prefix === 'c' ? '临时用户C' : '临时用户D'}-${sfx}`;
  const res = await fetch(`${BASE}/broker/api/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userID, nickname, faceURL: '' }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.errCode !== 0) throw new Error(`注册临时用户失败 status=${res.status} body=${JSON.stringify(json).slice(0, 200)}`);
  return { userID, nickname, token: json.data?.token };
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|setAppSDKVersion/.test(m.text())) pageErrors.push(`console: ${m.text().slice(0, 220)}`); });

async function login() {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  const quick = page.getByRole('button', { name: '直接填 Token' });
  await quick.waitFor({ timeout: 15000 });
  if (await quick.isVisible().catch(() => false)) await quick.click();
  await page.getByLabel('用户 Token').fill(tokenA);
  await page.getByRole('button', { name: '用 Token 进入' }).click();
  await page.waitForURL(/\/app\/conversations/, { timeout: 30000 });
  await page.waitForTimeout(1800);
}
async function gotoGroups() {
  await page.goto(`${BASE}/app/groups`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '发起群聊' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
}

let tempC;
let tempD;
let groupName = '';
let groupID = '';

await step('登录并打开微信风格「发起群聊」弹窗，好友列表展示备注与用户 ID', async () => {
  tempC = await registerTemp('c');
  tempD = await registerTemp('d');
  await login();
  await gotoGroups();
  await page.getByRole('button', { name: '发起群聊' }).click();
  const dlg = page.getByRole('dialog').filter({ hasText: '发起群聊' });
  await dlg.waitFor({ timeout: 10000 });
  const search = dlg.getByLabel('搜索好友或输入用户 ID');
  await search.waitFor({ timeout: 10000 });
  await dlg.locator('[data-testid="friend-option"]').first().waitFor({ timeout: 15000 });
  const friendRows = dlg.locator('[data-testid="friend-option"]');
  assert((await friendRows.count()) >= 1, '好友列表未展示好友');
  const body = await dlg.innerText();
  assert(body.includes(friendName) && body.includes(peerB), `好友行未显示备注/用户ID: ${body.slice(0, 300)}`);
  const createBtn = dlg.getByRole('button', { name: /创建群聊/ });
  assert(await createBtn.isDisabled(), '未选择成员时创建群聊按钮应禁用');
});

await step('好友列表支持关键词筛选、多选与取消，已选成员显示为可移除标签', async () => {
  const dlg = page.getByRole('dialog').filter({ hasText: '发起群聊' });
  const search = dlg.getByLabel('搜索好友或输入用户 ID');
  const friendRows = dlg.locator('[data-testid="friend-option"]');
  await search.fill('zzz-不存在的昵称');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="friend-option"]').length === 0, null, { timeout: 5000 });
  assert((await dlg.innerText()).includes('没有匹配的好友'), '无匹配好友时未展示提示');
  await search.fill('测试好友');
  await friendRows.first().waitFor({ timeout: 5000 });
  assert((await friendRows.count()) === 1, `筛选“测试好友”结果数量异常: ${await friendRows.count()}`);
  await friendRows.first().click();
  await dlg.locator('[data-testid="selected-member"]').first().waitFor({ timeout: 5000 });
  assert((await dlg.locator('[data-testid="selected-member"]').count()) === 1, '选择好友后未出现已选标签');
  assert((await dlg.innerText()).includes('已选择 1 人'), '未显示已选择人数');
  const createBtn = dlg.getByRole('button', { name: /^创建群聊/ });
  assert(!(await createBtn.isDisabled()), '选择 1 人后创建按钮仍禁用');
  assert((await createBtn.innerText()).includes('（1）'), `创建按钮未显示已选人数: ${await createBtn.innerText()}`);
  await friendRows.first().click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="selected-member"]').length === 0, null, { timeout: 3000 });
  assert(await createBtn.isDisabled(), '取消选择后创建按钮应恢复禁用');
  await friendRows.first().click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="selected-member"]').length === 1, null, { timeout: 3000 });
});

await step('输入用户 ID 搜索可找到非好友并加入多选，自己与不存在用户有明确提示', async () => {
  const dlg = page.getByRole('dialog').filter({ hasText: '发起群聊' });
  const search = dlg.getByLabel('搜索好友或输入用户 ID');
  await search.fill(tempC.userID);
  await search.press('Enter');
  const result = dlg.locator('[data-testid="user-search-result"]');
  await result.waitFor({ timeout: 10000 });
  const resultText = await result.innerText();
  assert(resultText.includes(tempC.nickname) && resultText.includes(tempC.userID), `用户 ID 搜索结果异常: ${resultText}`);
  await result.locator('[role="checkbox"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="selected-member"]').length === 2, null, { timeout: 3000 });
  const chips = await dlg.locator('[data-testid="selected-member"]').allInnerTexts();
  assert(chips.some((t) => t.includes('测试好友-备注')) && chips.some((t) => t.includes(tempC.nickname)), `已选成员缺少好友或搜索用户: ${chips}`);
  assert(!(await dlg.getByRole('button', { name: /创建群聊（2）/ }).isDisabled()), '选择 2 人后创建按钮不可用');
  // 自己
  await search.fill(selfID);
  await search.press('Enter');
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="user-search-result"]');
    return Boolean(el && el.textContent.includes('这是你自己'));
  }, null, { timeout: 10000 });
  const selfResult = dlg.locator('[data-testid="user-search-result"]');
  assert(await selfResult.locator('[role="checkbox"]').isDisabled(), '搜索自己时结果应禁用');
  // 不存在
  await search.fill(`u_not_exist_${sfx}`);
  await search.press('Enter');
  await dlg.getByText('未找到该用户').waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'reports/screenshots/group-create-picker.png' });
});

await step('留空群名自动按已选成员昵称生成，创建群聊并进入会话，成员包含所选好友与搜索用户', async () => {
  const dlg = page.getByRole('dialog').filter({ hasText: '发起群聊' });
  groupName = `${friendName}、${tempC.nickname}`;
  const placeholder = await dlg.getByLabel(/群名称/).getAttribute('placeholder');
  assert(placeholder && placeholder.includes(friendName), `群名称占位未提示自动名称: ${placeholder}`);
  await dlg.getByRole('button', { name: /创建群聊（2）/ }).click();
  await page.waitForURL(/\/app\/conversations\?c=sg_/, { timeout: 20000 });
  groupID = (new URL(page.url()).searchParams.get('c') || '').replace(/^sg_/, '');
  assert(groupID, `未解析到群 ID: ${page.url()}`);
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await gotoGroups();
  const item = page.locator('.MuiListItemButton-root').filter({ hasText: groupName }).first();
  await item.waitFor({ timeout: 15000 });
  await item.click();
  const detail = page.getByRole('dialog').filter({ hasText: groupName });
  await detail.waitFor({ timeout: 10000 });
  await detail.getByText(tempC.userID).waitFor({ timeout: 10000 });
  const detailText = await detail.innerText();
  assert(detailText.includes(selfID) && detailText.includes(peerB) && detailText.includes(tempC.userID), `群成员缺少预期用户: ${detailText.slice(0, 500)}`);
  await page.screenshot({ path: 'reports/screenshots/group-created-detail.png' });
});

await step('邀请成员弹窗复用好友/用户ID选择器：排除已在群成员，搜索新用户ID多选邀请成功', async () => {
  const detail = page.getByRole('dialog').filter({ hasText: groupName });
  await detail.getByRole('button', { name: '邀请成员' }).click();
  const inviteDlg = page.getByRole('dialog').filter({ hasText: '邀请成员入群' });
  await inviteDlg.waitFor({ timeout: 10000 });
  const search = inviteDlg.getByLabel('搜索好友或输入用户 ID');
  await search.waitFor({ timeout: 10000 });
  await page.waitForFunction(() => {
    const d = [...document.querySelectorAll('[role="dialog"]')].find((el) => (el.textContent || '').includes('邀请成员入群'));
    return Boolean(d && !d.textContent.includes('加载中'));
  }, null, { timeout: 8000 });
  // 唯一好友已在群中，不应出现在可选好友列表
  const friendOptions = await inviteDlg.locator('[data-testid="friend-option"]').allInnerTexts();
  assert(!friendOptions.some((t) => t.includes(peerB)), `已在群成员仍出现在邀请好友列表: ${friendOptions}`);
  await search.fill(peerB);
  await search.press('Enter');
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="user-search-result"]');
    return Boolean(el && el.textContent.includes('已在群中'));
  }, null, { timeout: 10000 });
  assert(await inviteDlg.locator('[data-testid="user-search-result"] [role="checkbox"]').isDisabled(), '已在群成员搜索结果应禁用');
  // 搜索新用户 D 并邀请
  await search.fill(tempD.userID);
  await search.press('Enter');
  await inviteDlg.locator('[data-testid="user-search-result"]').filter({ hasText: tempD.nickname }).waitFor({ timeout: 10000 });
  await inviteDlg.locator('[data-testid="user-search-result"] [role="checkbox"]').click();
  assert((await inviteDlg.locator('[data-testid="selected-member"]').count()) === 1, '邀请弹窗未出现已选标签');
  assert(!(await inviteDlg.getByRole('button', { name: /发送邀请（1）/ }).isDisabled()), '选择 1 人后发送邀请按钮仍禁用');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'reports/screenshots/group-invite-picker.png' });
  await inviteDlg.getByRole('button', { name: /发送邀请（1）/ }).click();
  await detail.getByText('已邀请 1 位成员').waitFor({ timeout: 15000 });
  await detail.getByText(tempD.userID).waitFor({ timeout: 12000 });
});

await step('移动端发起群聊弹窗全屏适配且好友多选可用', async () => {
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mctx.newPage();
  await mp.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  const quick = mp.getByRole('button', { name: '直接填 Token' });
  await quick.waitFor({ timeout: 15000 });
  if (await quick.isVisible().catch(() => false)) await quick.click();
  await mp.getByLabel('用户 Token').fill(tokenA);
  await mp.getByRole('button', { name: '用 Token 进入' }).click();
  await mp.waitForURL(/\/app\/conversations/, { timeout: 30000 });
  await mp.goto(`${BASE}/app/groups`, { waitUntil: 'domcontentloaded' });
  const openBtn = mp.getByRole('button', { name: '发起群聊' });
  await openBtn.waitFor({ timeout: 15000 });
  await openBtn.click();
  const dlg = mp.getByRole('dialog').filter({ hasText: '发起群聊' });
  await dlg.waitFor({ timeout: 10000 });
  const box = await dlg.boundingBox();
  assert(box && box.width >= 385 && box.height >= 830, `移动端弹窗未全屏: ${JSON.stringify(box)}`);
  await dlg.locator('[data-testid="friend-option"]').first().waitFor({ timeout: 15000 });
  await dlg.locator('[data-testid="friend-option"]').first().click();
  await dlg.locator('[data-testid="selected-member"]').first().waitFor({ timeout: 5000 });
  await mp.waitForTimeout(400);
  await mp.screenshot({ path: 'reports/screenshots/group-create-mobile.png' });
  await mctx.close();
});

await ctx.close();
await browser.close();
const summary = { at: new Date().toISOString(), groupID, groupName, tempC, tempD: tempD ? { userID: tempD.userID, nickname: tempD.nickname } : null, results, pageErrors };
fs.writeFileSync('reports/group-picker-results.json', JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
process.exit(results.some((r) => r.status === 'FAIL') ? 1 : 0);
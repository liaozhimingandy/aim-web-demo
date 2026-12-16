import { chromium } from 'playwright';
import fs from 'fs';

const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const token2 = fs.readFileSync('reports/u2.token.txt', 'utf8').trim();
const sfx = Date.now().toString(36).slice(-4);
const groupName = '走查群-' + sfx;
const renamed = groupName + '-改';
const notice = '群公告内容-' + sfx;
const results = [];
const pageErrors = [];

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const A = await ctxA.newPage();
const B = await ctxB.newPage();
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('pageerror', e => pageErrors.push(`[${n}] ${e.message}`));
  p.on('console', m => { if (/markConversationRead|\[aim\]|\[chat\]/.test(m.text())) console.log('LOG', n, m.text().slice(0, 300)); });
}

async function step(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); console.log('PASS', name); }
  catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 3).join(' | ');
    results.push({ name, status: 'FAIL', error: msg }); console.log('FAIL', name, msg);
    try { await A.screenshot({ path: `reports/screenshots/groups-fail-${results.length}.png` }); } catch {}
    try { await B.screenshot({ path: `reports/screenshots/groups-failB-${results.length}.png` }); } catch {}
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
  await page.waitForTimeout(2600);
}
const input = p => p.getByPlaceholder(/发送消息给/);
const waitBubble = (p, text, timeout = 15000) => p.locator('[data-msgid]').filter({ hasText: text }).last().waitFor({ timeout });
async function sendText(p, text) {
  const box = input(p);
  await box.fill(text); await box.press('Enter');
  await waitBubble(p, text);
}

let gid = '';
await step('双用户登录', async () => {
  await login(A, token1);
  await login(B, token2);
});

await step('创建群组并进入群聊', async () => {
  await A.goto('http://localhost:5173/app/groups', { waitUntil: 'domcontentloaded' });
  await A.locator('.MuiListItemButton-root').filter({ hasText: '产品测试群' }).first().waitFor({ timeout: 15000 });
  await A.getByRole('button', { name: '创建群组' }).click();
  const dialog = A.getByRole('dialog').filter({ hasText: '创建群组' });
  await dialog.getByLabel('群名称').fill(groupName);
  const createBtn = dialog.getByRole('button', { name: '创建', exact: true });
  if (!(await createBtn.isEnabled())) throw new Error('填写群名称后创建按钮仍不可用');
  await createBtn.click();
  await A.waitForURL(/\/app\/conversations\?c=sg_/, { timeout: 15000 });
  const c = new URL(A.url()).searchParams.get('c') || '';
  gid = c.replace(/^sg_/, '');
  if (!gid) throw new Error('未能从 URL 解析新群 ID: ' + A.url());
  await input(A).waitFor({ timeout: 15000 });
  await A.waitForTimeout(800);
});

await step('群主邀请成员：空输入禁用、填写用户 ID 后可邀请且成员列表更新', async () => {
  await A.goto('http://localhost:5173/app/groups', { waitUntil: 'domcontentloaded' });
  const item = A.locator('.MuiListItemButton-root').filter({ hasText: groupName }).first();
  await item.waitFor({ timeout: 12000 });
  await item.click();
  const detail = A.getByRole('dialog').filter({ hasText: groupName });
  await detail.getByText('群成员').waitFor({ timeout: 10000 });
  await detail.getByRole('button', { name: '邀请成员' }).click();
  const inviteDlg = A.getByRole('dialog').filter({ hasText: '邀请成员入群' });
  const sendBtn = inviteDlg.getByRole('button', { name: '发送邀请' });
  if (await sendBtn.isEnabled()) throw new Error('未填写用户 ID 时发送邀请按钮应为禁用');
  await inviteDlg.getByLabel('用户 ID').fill('u_demo2_20261217');
  await sendBtn.click();
  await detail.getByText('已邀请 1 位成员').waitFor({ timeout: 12000 });
  await detail.getByText('u_demo2_20261217').first().waitFor({ timeout: 10000 });
  await A.screenshot({ path: 'reports/screenshots/groups-detail-members.png' });
});

const gMsg = '群消息-' + sfx;
const gReply = '群回复-' + sfx;
await step('群消息：A 发送后 B 会话列表出现未读，进入群聊收到并可回复，A 收到回复', async () => {
  // A 进入群聊并发送
  const detail = A.getByRole('dialog').filter({ hasText: groupName });
  if (await detail.count()) await detail.getByRole('button', { name: '进入群聊' }).click();
  else await A.locator('li').filter({ hasText: groupName }).getByRole('button', { name: '进入群聊' }).click();
  await input(A).waitFor({ timeout: 15000 });
  await A.waitForTimeout(1000);
  await sendText(A, gMsg);
  // B 回到消息列表等待新群会话与未读角标
  await B.locator('.MuiDrawer-paper .MuiListItemButton-root').filter({ hasText: '消息' }).first().click();
  const bItem = B.locator('.MuiListItemButton-root').filter({ hasText: groupName }).first();
  await bItem.waitFor({ timeout: 15000 });
  const badge = bItem.locator('.MuiBadge-badge');
  const visible = (await badge.count()) > 0 && await badge.first().isVisible().catch(() => false);
  const badgeText = visible ? (await badge.first().innerText()).trim() : '0';
  if (!visible || !(Number(badgeText) > 0)) throw new Error(`B 群聊新消息未显示未读角标 visible=${visible} text=${badgeText}`);
  await B.screenshot({ path: 'reports/screenshots/groups-unread-list.png' });
  await bItem.click();
  await input(B).waitFor({ timeout: 15000 });
  await waitBubble(B, gMsg, 15000);
  await B.waitForTimeout(1200);
  const bItemAfter = B.locator('.MuiListItemButton-root').filter({ hasText: groupName }).first();
  const badge2 = bItemAfter.locator('.MuiBadge-badge');
  const stillVisible = (await badge2.count()) > 0 && await badge2.first().isVisible().catch(() => false);
  const stillText = stillVisible ? (await badge2.first().innerText()).trim() : '0';
  if (Number(stillText) > 0) throw new Error('B 进入群聊后未读角标未清零 text=' + stillText);
  await sendText(B, gReply);
  await waitBubble(A, gReply, 15000);
});

await step('群资料：群名称与群公告修改保存，列表与公告展示同步', async () => {
  await A.locator('.MuiDrawer-paper .MuiListItemButton-root').filter({ hasText: '群组' }).first().click();
  await A.waitForURL(/\/app\/groups/, { timeout: 10000 });
  await A.getByRole('button', { name: '创建群组' }).waitFor({ timeout: 10000 });
  const item = A.locator('.MuiListItemButton-root').filter({ hasText: groupName }).first();
  await item.waitFor({ timeout: 10000 });
  await item.click();
  const detail = A.getByRole('dialog').filter({ hasText: groupName });
  const nameField = detail.getByLabel('群名称');
  await nameField.waitFor({ timeout: 10000 });
  // 群名称空校验
  await nameField.fill('   ');
  await detail.getByRole('button', { name: '保存群资料' }).click();
  await detail.getByText('群名称不能为空').waitFor({ timeout: 5000 });
  await nameField.fill(renamed);
  await detail.getByLabel('群公告').fill(notice);
  await detail.getByRole('button', { name: '保存群资料' }).click();
  await detail.getByText('群资料已保存').waitFor({ timeout: 12000 });
  await A.waitForTimeout(800);
  const detail2 = A.getByRole('dialog').filter({ hasText: renamed });
  if (!(await detail2.getByLabel('群公告').inputValue()).includes(notice)) throw new Error('群公告保存后回显不一致');
  await A.screenshot({ path: 'reports/screenshots/groups-detail-updated.png' });
  await detail2.getByRole('button', { name: '关闭' }).click();
  await A.locator('.MuiListItemButton-root').filter({ hasText: renamed }).first().waitFor({ timeout: 10000 });
});

await step('群危险操作：移出成员/解散群聊均需二次确认，可取消且不产生副作用', async () => {
  const item = A.locator('.MuiListItemButton-root').filter({ hasText: renamed }).first();
  await item.click();
  const detail = A.getByRole('dialog').filter({ hasText: renamed });
  await detail.getByText('u_demo2_20261217').first().waitFor({ timeout: 10000 });
  // 移出成员确认 -> 取消
  const kickBtn = detail.locator('button[aria-label="移出群聊"]').first();
  await kickBtn.click();
  const kickDlg = A.getByRole('dialog').filter({ hasText: '移出成员' }).last();
  await kickDlg.getByText(/确定将 .* 移出群聊/).waitFor({ timeout: 5000 });
  await kickDlg.getByRole('button', { name: '取消' }).click();
  await A.waitForTimeout(500);
  await detail.getByText('u_demo2_20261217').first().waitFor({ timeout: 5000 });
  // 解散确认 -> 取消
  await detail.getByRole('button', { name: '解散群聊' }).click();
  const dismissDlg = A.getByRole('dialog').filter({ hasText: '解散后所有成员将被移出群聊' }).last();
  await dismissDlg.getByRole('button', { name: '取消' }).click();
  await A.waitForTimeout(500);
  if (!(await detail.isVisible().catch(() => false))) throw new Error('取消解散后群详情不应关闭');
  await A.screenshot({ path: 'reports/screenshots/groups-confirm-cancel.png' });
  await detail.getByRole('button', { name: '关闭' }).click();
});

await step('普通成员退出群组需二次确认，确认后群从成员列表消失', async () => {
  await B.locator('.MuiDrawer-paper .MuiListItemButton-root').filter({ hasText: '群组' }).first().click();
  await B.waitForURL(/\/app\/groups/, { timeout: 10000 });
  await B.getByRole('button', { name: '创建群组' }).waitFor({ timeout: 10000 });
  const item = B.locator('.MuiListItemButton-root').filter({ hasText: renamed }).first();
  await item.waitFor({ timeout: 10000 });
  await item.click();
  const detail = B.getByRole('dialog').filter({ hasText: renamed });
  await detail.getByRole('button', { name: '退出群组' }).waitFor({ timeout: 10000 });
  await detail.getByRole('button', { name: '退出群组' }).click();
  const confirmDlg = B.getByRole('dialog').filter({ hasText: '退出后将不再接收该群消息' }).last();
  await confirmDlg.getByRole('button', { name: '确认退出' }).waitFor({ timeout: 5000 });
  await confirmDlg.getByRole('button', { name: '取消' }).click();
  await B.waitForTimeout(400);
  if (!(await detail.isVisible().catch(() => false))) throw new Error('取消退出后详情不应关闭');
  await detail.getByRole('button', { name: '退出群组' }).click();
  await confirmDlg.getByRole('button', { name: '确认退出' }).click();
  await B.waitForTimeout(1800);
  if (await B.locator('.MuiListItemButton-root').filter({ hasText: renamed }).count()) throw new Error('退出后群仍出现在成员群组列表');
});

console.log('RESULTS', JSON.stringify(results, null, 2));
fs.writeFileSync('reports/polish-groups-results.json', JSON.stringify({ results, pageErrors }, null, 2));
const failed = results.some(r => r.status === 'FAIL');
await browser.close();
if (failed) process.exitCode = 2;







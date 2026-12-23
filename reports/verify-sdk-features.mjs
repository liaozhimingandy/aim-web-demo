import { chromium } from 'playwright';
import fs from 'fs';

const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const token2 = fs.readFileSync('reports/u2.token.txt', 'utf8').trim();
const peerA = 'u_demo_20261217';
const peerB = 'u_demo2_20261217';
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const sfx = Date.now().toString(36).slice(-4);
const results = [];
const pageErrors = [];

async function api(path, token, body) {
  const r = await fetch(`http://127.0.0.1:10002${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', token, operationID: `verify-sdk-${Date.now()}` },
    body: JSON.stringify(body),
  });
  return r.json();
}
const resetPin = (isPinned) => api('/friend/update_friends', token1, { ownerUserID: peerA, friendUserIDs: [peerB], isPinned });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const A = await ctxA.newPage();
const B = await ctxB.newPage();
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('pageerror', (e) => pageErrors.push(`[${n}] ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|setAppSDKVersion/.test(m.text())) { const loc = m.location(); pageErrors.push(`[${n}] CONSOLE: ${m.text().slice(0, 200)} @${loc.url}:${loc.lineNumber}`); console.log('CONSOLE_ERR', n, m.text().slice(0,120), loc.url, loc.lineNumber); } });
}

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, status: 'PASS', ms: Date.now() - started });
    console.log('PASS', name);
  } catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 4).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - started });
    console.log('FAIL', name, msg);
    try { await A.screenshot({ path: `reports/screenshots/sdk-features-failA-${results.length}.png` }); } catch {}
    try { await B.screenshot({ path: `reports/screenshots/sdk-features-failB-${results.length}.png` }); } catch {}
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

async function gotoDM(page, peer) {
  await page.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=${peer}`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
}

const input = (p) => p.getByPlaceholder(/发送消息给/);
const bubble = (p, text) => p.locator('[data-msgid]').filter({ hasText: text }).last();
const bubbleCount = (p, text) => p.locator('[data-msgid]').filter({ hasText: text }).count();
async function waitBubble(p, text, timeout = 15000) {
  await p.locator('[data-msgid]').filter({ hasText: text }).last().waitFor({ timeout });
}
async function sendText(p, text) {
  const box = input(p);
  await box.fill(text);
  await box.press('Enter');
  await waitBubble(p, text);
}
async function openBubbleMenu(p, text) {
  const b = bubble(p, text);
  await b.scrollIntoViewIfNeeded();
  await b.click({ button: 'right' });
  await p.getByRole('menu').waitFor({ timeout: 5000 });
}

let gid = '';
const readText = `已读回执-${sfx}`;
const typingText = `输入状态-${sfx}`;
const src1 = `转发源一-${sfx}`;
const src2 = `转发源二-${sfx}`;
const groupName = `转让群-${sfx}`;

await step('准备：重置 A 对 B 的置顶状态并双用户登录', async () => {
  const r = await resetPin(false);
  if (r.errCode !== 0) throw new Error(`重置置顶失败: ${JSON.stringify(r)}`);
  await login(A, token1);
  await login(B, token2);
});

await step('单聊已读回执：B 未打开会话时 A 显示未读，B 打开后 A 实时变为已读', async () => {
  await B.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
  await B.waitForTimeout(1200);
  await gotoDM(A, peerB);
  await sendText(A, readText);
  const receipt = bubble(A, readText).getByTestId('read-receipt');
  await receipt.waitFor({ timeout: 5000 });
  if ((await receipt.getAttribute('data-read')) !== 'false') throw new Error(`发送初期应为未读，实际=${await receipt.getAttribute('data-read')} text=${await receipt.innerText()}`);
  await gotoDM(B, peerA);
  await waitBubble(B, readText);
  await A.waitForFunction((text) => {
    const bubbles = [...document.querySelectorAll('[data-msgid]')].filter((el) => (el.textContent || '').includes(text));
    const last = bubbles[bubbles.length - 1];
    return last?.querySelector('[data-testid="read-receipt"]')?.getAttribute('data-read') === 'true';
  }, readText, { timeout: 12000 });
  const text = await bubble(A, readText).getByTestId('read-receipt').innerText();
  if (!text.startsWith('已读')) throw new Error(`回执文案异常: ${text}`);
  await A.screenshot({ path: 'reports/screenshots/sdk-features-read-receipt.png' });
});

await step('输入状态：A 输入时 B 显示“对方正在输入…”，清空输入后消失', async () => {
  await gotoDM(A, peerB);
  await gotoDM(B, peerA);
  const box = input(A);
  await box.fill(typingText);
  const indicator = B.getByTestId('typing-indicator');
  await B.waitForFunction(() => document.querySelector('[data-testid="typing-indicator"]')?.textContent?.includes('正在输入'), null, { timeout: 12000 });
  const label = await indicator.innerText();
  if (!label.includes('对方正在输入…')) throw new Error(`输入状态文案异常: ${label}`);
  await B.screenshot({ path: 'reports/screenshots/sdk-features-typing-on.png' });
  await box.fill('');
  await B.waitForFunction(() => !(document.querySelector('[data-testid="typing-indicator"]')?.textContent || '').includes('正在输入'), null, { timeout: 12000 });
});

await step('单条转发：右键转发到当前单聊，目标会话收到同内容消息', async () => {
  await gotoDM(A, peerB);
  await gotoDM(B, peerA);
  await sendText(A, src1);
  const beforeA = await bubbleCount(A, src1);
  if (beforeA < 1) throw new Error('源消息未出现');
  await openBubbleMenu(A, src1);
  await A.getByRole('menuitem', { name: '转发' }).click();
  const dlg = A.getByTestId('forward-dialog');
  await dlg.waitFor({ timeout: 5000 });
  await dlg.getByTestId(`forward-target-${cid}`).click();
  await dlg.getByRole('button', { name: /转发给/ }).click();
  await A.getByText(/已转发 1 条消息至/).waitFor({ timeout: 10000 });
  await A.waitForFunction((t) => [...document.querySelectorAll('[data-msgid]')].filter((el) => (el.textContent || '').includes(t)).length >= 2, src1, { timeout: 12000 });
  await B.waitForFunction((t) => [...document.querySelectorAll('[data-msgid]')].filter((el) => (el.textContent || '').includes(t)).length >= 2, src1, { timeout: 12000 });
  await A.screenshot({ path: 'reports/screenshots/sdk-features-forward-single.png' });
});

await step('合并转发：多选两条消息合并为一条聊天记录，可展开查看两条原文', async () => {
  await sendText(A, src2);
  await openBubbleMenu(A, src2);
  await A.getByRole('menuitem', { name: '多选' }).click();
  await A.getByText('已选择 1 条消息').waitFor({ timeout: 5000 });
  await bubble(A, src1).click();
  await A.getByText('已选择 2 条消息').waitFor({ timeout: 5000 });
  await A.getByRole('button', { name: '转发所选' }).click();
  const dlg = A.getByTestId('forward-dialog');
  await dlg.waitFor({ timeout: 5000 });
  const mergeCheckbox = dlg.getByRole('checkbox', { name: '合并为一条聊天记录' });
  if (!(await mergeCheckbox.isChecked())) throw new Error('合并转发默认未勾选');
  await dlg.getByTestId(`forward-target-${cid}`).click();
  await dlg.getByRole('button', { name: /转发给/ }).click();
  await A.getByText(/已转发 2 条消息至/).waitFor({ timeout: 10000 });
  const mergeCard = A.getByTestId('merge-message').last();
  await mergeCard.waitFor({ timeout: 15000 });
  const cardText = await mergeCard.innerText();
  if (!cardText.includes('的聊天记录') || !cardText.includes(src1) || !cardText.includes(src2)) {
    throw new Error(`合并卡片内容异常: ${cardText.replace(/\n/g, ' / ')}`);
  }
  if (!cardText.includes('共 2 条')) throw new Error(`合并卡片条目数异常: ${cardText.replace(/\n/g, ' / ')}`);
  await mergeCard.click();
  const mergeDlg = A.getByRole('dialog').filter({ hasText: '的聊天记录' }).last();
  await mergeDlg.waitFor({ timeout: 5000 });
  const body = await mergeDlg.innerText();
  if (!body.includes(src1) || !body.includes(src2)) throw new Error(`合并详情缺少源消息: ${body.slice(0, 200)}`);
  await A.screenshot({ path: 'reports/screenshots/sdk-features-forward-merged.png' });
  await mergeDlg.getByRole('button', { name: '关闭' }).click();
  await B.getByTestId('merge-message').last().waitFor({ timeout: 15000 });
  const bCard = await B.getByTestId('merge-message').last().innerText();
  if (!bCard.includes(src1) || !bCard.includes(src2)) throw new Error(`接收方合并卡片异常: ${bCard.replace(/\n/g, ' / ')}`);
});

await step('群主转让：创建群并邀请 B，确认转让后角色与群主信息刷新', async () => {
  await A.goto('http://localhost:5173/app/groups', { waitUntil: 'domcontentloaded' });
  await A.getByRole('button', { name: '创建群组' }).waitFor({ timeout: 15000 });
  await A.getByRole('button', { name: '创建群组' }).click();
  const createDlg = A.getByRole('dialog').filter({ hasText: '创建群组' });
  await createDlg.getByLabel('群名称').fill(groupName);
  await createDlg.getByRole('button', { name: '创建', exact: true }).click();
  await A.waitForURL(/\/app\/conversations\?c=sg_/, { timeout: 15000 });
  gid = (new URL(A.url()).searchParams.get('c') || '').replace(/^sg_/, '');
  if (!gid) throw new Error('创建群后未解析到 gid: ' + A.url());
  await A.goto('http://localhost:5173/app/groups', { waitUntil: 'domcontentloaded' });
  const item = A.locator('.MuiListItemButton-root').filter({ hasText: groupName }).first();
  await item.waitFor({ timeout: 12000 });
  await item.click();
  const detail = A.getByRole('dialog').filter({ hasText: groupName });
  await detail.getByText('群成员').waitFor({ timeout: 10000 });
  await detail.getByRole('button', { name: '邀请成员' }).click();
  const inviteDlg = A.getByRole('dialog').filter({ hasText: '邀请成员入群' });
  await inviteDlg.getByLabel('用户 ID').fill(peerB);
  await inviteDlg.getByRole('button', { name: '发送邀请' }).click();
  await detail.getByText('已邀请 1 位成员').waitFor({ timeout: 12000 });
  await detail.getByText(peerB).first().waitFor({ timeout: 10000 });
  const transferBtn = detail.locator('button[aria-label="转让群主"]').first();
  await transferBtn.waitFor({ timeout: 8000 });
  await transferBtn.click();
  const confirm = A.getByRole('dialog').filter({ hasText: '确认转让' }).last();
  await confirm.getByText('转让群主').first().waitFor({ timeout: 5000 });
  await A.screenshot({ path: 'reports/screenshots/sdk-features-transfer-confirm.png' });
  await confirm.getByRole('button', { name: '确认转让' }).click();
  await detail.getByText(new RegExp(`群主已转让给`)).waitFor({ timeout: 15000 });
  await detail.getByText(new RegExp(`群主 ${peerB}`)).waitFor({ timeout: 12000 });
  await A.waitForFunction((name) => {
    const dlg = [...document.querySelectorAll('[role="dialog"]')].find((el) => (el.textContent || '').includes(name));
    return Boolean(dlg) && !(dlg.textContent || '').includes('我是群主') && !(dlg.textContent || '').includes('转让群主');
  }, groupName, { timeout: 8000 });
  const detailText = await detail.innerText();
  if (detailText.includes('转让群主')) throw new Error('转让后仍显示转让群主按钮');
  await A.screenshot({ path: 'reports/screenshots/sdk-features-transfer-done.png' });
  // B 侧刷新群组列表应看到自己已成为群主
  await B.goto('http://localhost:5173/app/groups', { waitUntil: 'domcontentloaded' });
  const bItem = B.locator('.MuiListItemButton-root').filter({ hasText: groupName }).first();
  await bItem.waitFor({ timeout: 15000 });
  await B.waitForFunction((name) => [...document.querySelectorAll('.MuiListItemButton-root')].some((el) => (el.textContent || '').includes(name) && (el.textContent || '').includes('我是群主')), groupName, { timeout: 10000 });
});

await step('服务端好友置顶：置顶/刷新保持/取消置顶并同步服务端', async () => {
  await A.goto('http://localhost:5173/app/contacts', { waitUntil: 'domcontentloaded' });
  await A.getByText(/测试好友-备注/).first().waitFor({ timeout: 15000 });
  await A.getByText(/测试好友-备注/).first().click();
  await A.getByText('好友资料').waitFor({ timeout: 5000 });
  await A.getByRole('button', { name: '置顶好友（服务端同步）' }).click();
  await A.getByText('已置顶好友（服务端已保存）').waitFor({ timeout: 10000 });
  await A.waitForTimeout(800);
  await A.keyboard.press('Escape');
  // 服务端已持久化
  let list = await api('/friend/get_friend_list', token1, { userID: peerA, pagination: { pageNumber: 1, showNumber: 100 } });
  let friend = (list.data?.friendsInfo || []).find((f) => (f.friendUserID || f.friendUser?.userID) === peerB);
  if (!friend?.isPinned) throw new Error(`服务端 isPinned 未变为 true: ${JSON.stringify(friend)}`);
  await A.reload({ waitUntil: 'domcontentloaded' });
  await A.getByText(/测试好友-备注/).first().waitFor({ timeout: 15000 });
  const body = await A.locator('body').innerText();
  if (!body.includes('置顶')) throw new Error('刷新后通讯录未显示置顶分栏');
  await A.screenshot({ path: 'reports/screenshots/sdk-features-friend-pinned.png' });
  // 再次打开取消置顶
  await A.getByText(/测试好友-备注/).first().click();
  await A.getByText('好友资料').waitFor({ timeout: 5000 });
  await A.getByRole('button', { name: '取消置顶', exact: true }).last().click();
  await A.getByText('已取消置顶').waitFor({ timeout: 10000 });
  await A.waitForTimeout(800);
  list = await api('/friend/get_friend_list', token1, { userID: peerA, pagination: { pageNumber: 1, showNumber: 100 } });
  friend = (list.data?.friendsInfo || []).find((f) => (f.friendUserID || f.friendUser?.userID) === peerB);
  if (friend?.isPinned) throw new Error(`服务端 isPinned 未恢复为 false: ${JSON.stringify(friend)}`);
});

fs.writeFileSync('reports/sdk-features-results.json', JSON.stringify({ sfx, gid, results, pageErrors }, null, 2));
console.log('SUMMARY', results.filter((r) => r.status === 'PASS').length + '/' + results.length, 'errors=' + pageErrors.length);
if (pageErrors.length) console.log('PAGE_ERRORS', pageErrors.slice(0, 10).join('\n'));
await browser.close();
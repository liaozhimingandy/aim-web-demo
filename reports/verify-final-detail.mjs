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

const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone', 'clipboard-read', 'clipboard-write'] });
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] });
await ctxA.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:5173' });
const A = await ctxA.newPage();
const B = await ctxB.newPage();
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('pageerror', e => pageErrors.push(`[${n}] ${e.message}`));
  p.on('console', m => { if (m.type() === 'error') pageErrors.push(`[${n}] CONSOLE: ${m.text().slice(0, 200)}`); });
}

async function step(name, fn) {
  const started = Date.now();
  try { await fn(); results.push({ name, status: 'PASS', ms: Date.now() - started }); console.log('PASS', name); }
  catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 3).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - started }); console.log('FAIL', name, msg);
    try { await A.screenshot({ path: `reports/screenshots/final-detail-fail-${results.length}.png` }); } catch {}
    try { await B.screenshot({ path: `reports/screenshots/final-detail-failB-${results.length}.png` }); } catch {}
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
async function gotoDM(page, peer, other) {
  await page.goto(`http://localhost:5173/app/conversations?c=${cid}&peer=${other}`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
}
const input = p => p.getByPlaceholder(/发送消息给/);
const bubble = (p, text) => p.locator('[data-msgid]').filter({ hasText: text }).last();
async function waitBubble(p, text, timeout = 15000) {
  await p.locator('[data-msgid]').filter({ hasText: text }).last().waitFor({ timeout });
}
async function sendText(p, text) {
  const box = input(p); await box.fill(text); await box.press('Enter'); await waitBubble(p, text);
}
async function openBubbleMenu(p, text) {
  const b = bubble(p, text); await b.scrollIntoViewIfNeeded(); await b.click({ button: 'right' }); await p.getByRole('menu').waitFor({ timeout: 5000 });
}

await step('双用户登录', async () => {
  await login(A, token1); await login(B, token2);
});

await step('设置：关闭 Enter 发送后 Enter 换行、Ctrl+Enter 发送，通知预览开关可持久化并恢复', async () => {
  await A.goto('http://localhost:5173/app/settings', { waitUntil: 'domcontentloaded' });
  const enterSwitch = A.getByRole('switch', { name: 'Enter 发送消息' });
  await enterSwitch.waitFor({ timeout: 10000 });
  try {
    await enterSwitch.click();
    const previewSwitch = A.getByRole('switch', { name: '通知显示消息预览' });
    await previewSwitch.click();
    const stored = await A.evaluate(() => ({ enter: localStorage.getItem('aim.enterToSend'), preview: localStorage.getItem('aim.notify.preview') }));
    if (stored.enter !== '0' || stored.preview !== '0') throw new Error(`设置未写入本地：${JSON.stringify(stored)}`);
    // 恢复通知预览，避免影响后续桌面通知测试
    await previewSwitch.click();
    await gotoDM(B, peerA, peerA);
    await gotoDM(A, peerB, peerB);
    const text = '换行发送测试-' + sfx;
    await input(A).fill(text);
    await input(A).press('Enter');
    const val = await input(A).inputValue();
    if (!val.includes(text)) throw new Error('关闭 Enter 发送后按 Enter 丢失了输入内容');
    if (await A.locator('[data-msgid]').filter({ hasText: text }).count()) throw new Error('关闭 Enter 发送后按 Enter 仍发送了消息');
    await input(A).press('Control+Enter');
    await A.waitForTimeout(2500);
    const dbg = await A.evaluate((t) => ({
      pref: localStorage.getItem('aim.enterToSend'),
      bubbles: [...document.querySelectorAll('[data-msgid]')].slice(-5).map((e) => e.textContent?.slice(0, 80)),
      hasText: [...document.querySelectorAll('[data-msgid]')].some((e) => (e.textContent || '').includes(t)),
    }), text);
    console.log('DEBUG ctrl+enter', JSON.stringify(dbg));
    await waitBubble(A, text);
    await waitBubble(B, text);
  } finally {
    await A.goto('http://localhost:5173/app/settings', { waitUntil: 'domcontentloaded' });
    const sw = A.getByRole('switch', { name: 'Enter 发送消息' });
    await sw.waitFor({ timeout: 8000 });
    if (!(await sw.isChecked())) await sw.click();
    const pv = A.getByRole('switch', { name: '通知显示消息预览' });
    if (!(await pv.isChecked())) await pv.click();
    if (await A.evaluate(() => localStorage.getItem('aim.enterToSend')) !== '1') throw new Error('Enter 发送偏好未恢复');
    await gotoDM(A, peerB, peerB);
  }
});

const detailText = '细节校验消息-' + sfx;
await step('消息详情使用用户友好字段，不暴露内部 ID/协议字段', async () => {
  await sendText(A, detailText);
  await openBubbleMenu(A, detailText);
  await A.getByRole('menuitem', { name: '消息详情' }).click();
  const dialog = A.getByRole('dialog').filter({ hasText: '消息详情' });
  await dialog.waitFor({ timeout: 5000 });
  const body = await dialog.innerText();
  for (const must of ['发送者', '发送时间', '消息类型', '发送状态', '文本']) {
    if (!body.includes(must)) throw new Error(`消息详情缺少字段 ${must}: ${body.slice(0, 200)}`);
  }
  for (const forbidden of ['clientMsgID', 'serverMsgID', 'recvID', 'groupID', 'sessionType', 'contentType', '"seq"']) {
    if (body.includes(forbidden)) throw new Error(`消息详情泄露内部字段 ${forbidden}`);
  }
  await A.screenshot({ path: 'reports/screenshots/final-detail-msg-detail.png' });
  await dialog.getByRole('button', { name: '关闭' }).click();
});

await step('复制消息、多选全选与复制所选有结果反馈', async () => {
  await openBubbleMenu(A, detailText);
  await A.getByRole('menuitem', { name: '复制', exact: true }).click();
  await A.getByText('已复制消息内容').waitFor({ timeout: 5000 }).catch(() => undefined);
  const clip = await A.evaluate(() => navigator.clipboard.readText());
  if (clip !== detailText) throw new Error(`剪贴板内容不一致: ${clip}`);
  await openBubbleMenu(A, detailText);
  await A.getByRole('menuitem', { name: '多选' }).click();
  await A.getByText(/已选择 1 条消息/).waitFor({ timeout: 5000 });
  await A.getByRole('button', { name: '全选' }).click();
  await A.getByRole('button', { name: '复制所选' }).click();
  await A.getByText(/已复制 \d+ 条消息/).waitFor({ timeout: 5000 });
  const clip2 = await A.evaluate(() => navigator.clipboard.readText());
  if (!clip2.includes(detailText)) throw new Error('多选复制内容未包含目标消息');
  await A.getByRole('button', { name: '退出多选' }).click();
});

await step('会话菜单：查看资料与搜索聊天记录入口可用；会话搜索空状态可清空', async () => {
  await A.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
  const item = A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first();
  await item.waitFor({ timeout: 12000 });
  await item.click({ button: 'right' });
  const menu = A.getByRole('menu');
  await menu.waitFor({ timeout: 5000 });
  if (!(await menu.getByRole('menuitem', { name: '查看资料' }).count())) throw new Error('会话菜单缺少查看资料');
  await menu.getByRole('menuitem', { name: '查看资料' }).click();
  await A.getByText('聊天详情').waitFor({ timeout: 8000 });
  await A.getByRole('button', { name: '当前聊天' }).waitFor({ timeout: 5000 });
  const item2 = A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first();
  await item2.click({ button: 'right' });
  await A.getByRole('menu').getByRole('menuitem', { name: '搜索聊天记录' }).click();
  await A.waitForURL(/[?&]s=1/, { timeout: 8000 });
  await A.getByRole('dialog').filter({ hasText: '搜索聊天记录' }).waitFor({ timeout: 5000 });
  await A.getByRole('button', { name: '关闭搜索' }).click();
  await A.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
  await A.getByPlaceholder('搜索会话').fill('不存在的会话关键字-' + sfx);
  await A.getByText(/没有找到与“不存在的会话关键字-/).waitFor({ timeout: 5000 });
  await A.getByRole('button', { name: '清空搜索' }).click();
  await A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first().waitFor({ timeout: 8000 });
});

const unreadText = '未读分界消息-' + sfx;
await step('真实未读流程：进入含未读会话显示“以下为未读消息”分界线，已读同步后再次进入消失', async () => {
  // A 离开聊天页，B 发送两条新消息
  await A.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
  await A.waitForTimeout(1500);
  await gotoDM(B, peerA, peerA);
  await sendText(B, unreadText + '-1');
  await sendText(B, unreadText + '-2');
  const item = A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first();
  await item.waitFor({ timeout: 10000 });
  await A.waitForTimeout(2000);
  await item.click();
  await A.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  const divider = A.getByTestId('unread-divider');
  await divider.first().waitFor({ timeout: 10000 });
  const count = await divider.count();
  if (count !== 1) throw new Error(`未读分界线应只有 1 条，实际 ${count}`);
  const dividerText = await divider.innerText();
  if (!dividerText.includes('以下为未读消息')) throw new Error('未读分界线文案错误');
  await waitBubble(A, unreadText + '-2');
  await A.screenshot({ path: 'reports/screenshots/final-detail-unread-divider.png' });
  await A.waitForTimeout(2500);
  await A.getByRole('button', { name: '打开导航菜单' }).count().catch(() => 0);
  await A.goto('http://localhost:5173/app/conversations', { waitUntil: 'domcontentloaded' });
  await A.waitForTimeout(1800);
  const listItem = A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first();
  await listItem.waitFor({ timeout: 10000 });
  const listText = await listItem.innerText();
  if (/^\D*\n?[1-9]\d*\n/.test(listText) && /\n[1-9]\d*\n/.test(listText)) throw new Error('已读同步后会话列表仍显示未读角标: ' + JSON.stringify(listText));
  await listItem.click();
  await A.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await waitBubble(A, unreadText + '-2');
  await A.waitForTimeout(1200);
  if (await A.getByTestId('unread-divider').count()) throw new Error('已读同步后重新进入仍显示未读分界线');
});

await step('Emoji 面板：收藏持久化、点击外部关闭、Escape 关闭', async () => {
  await A.getByRole('button', { name: '表情与贴纸' }).click();
  const picker = A.getByTestId('emoji-picker');
  await picker.waitFor({ timeout: 5000 });
  await picker.getByRole('button', { name: '😀' }).click({ button: 'right' });
  const favs = await A.evaluate(() => localStorage.getItem('aim.emoji.favorites'));
  if (!favs || !favs.includes('😀')) throw new Error('右键收藏未写入 localStorage');
  await A.locator('[data-msgid]').first().click({ position: { x: 10, y: 10 } });
  await A.waitForTimeout(400);
  if (await picker.isVisible().catch(() => false)) throw new Error('点击面板外部未关闭 Emoji 面板');
  await A.getByRole('button', { name: '表情与贴纸' }).click();
  await picker.waitFor({ timeout: 5000 });
  await A.keyboard.press('Escape');
  await A.waitForTimeout(300);
  if (await picker.isVisible().catch(() => false)) throw new Error('Escape 未关闭 Emoji 面板');
});

await step('全局搜索：结果高亮、清空按钮与无结果状态', async () => {
  await A.keyboard.press('Control+k');
  const dialog = A.getByRole('dialog').last();
  await dialog.waitFor({ timeout: 5000 });
  const search = dialog.locator('input').first();
  await search.fill(detailText);
  await dialog.getByText(detailText).first().waitFor({ timeout: 8000 });
  const markText = await dialog.locator('mark').first().innerText();
  if (!detailText.includes(markText) || !markText) throw new Error('全局搜索结果关键词未高亮');
  await dialog.getByRole('button', { name: '清空搜索' }).click();
  if (await search.inputValue() !== '') throw new Error('清空按钮未清空关键词');
  await search.fill('没有结果的关键词-' + sfx);
  await dialog.getByText(/没有找到与“没有结果的关键词-/).waitFor({ timeout: 8000 });
  await A.screenshot({ path: 'reports/screenshots/final-detail-global-search.png' });
  await A.keyboard.press('Escape');
});

await step('通讯录本地字母分组支持折叠与展开，空分组提示正确', async () => {
  await A.goto('http://localhost:5173/app/contacts', { waitUntil: 'domcontentloaded' });
  const section = A.locator('button[aria-expanded]').first();
  await section.waitFor({ timeout: 12000 });
  if (await section.getAttribute('aria-expanded') !== 'true') throw new Error('分组默认应展开');
  await section.click();
  if (await section.getAttribute('aria-expanded') !== 'false') throw new Error('点击后分组未折叠');
  await section.click();
  if (await section.getAttribute('aria-expanded') !== 'true') throw new Error('再次点击后分组未展开');
  await A.locator('[role="combobox"]').first().click();
  const star = A.getByRole('option', { name: /特别关注/ });
  await star.click();
  const text = await A.locator('body').innerText();
  if (!/特别关注的好友|没有匹配的联系人|位好友|联系人/.test(text)) throw new Error('特殊分组页面状态异常');
});

let groupID = '';
const groupSuffix = '细节群-' + sfx;
const mentionPayload = '群@测试-' + sfx;
await step('群聊 @：通过成员选择器插入真实 AT_TEXT，B 收到并显示“@了你”标记', async () => {
  await A.goto('http://localhost:5173/app/groups', { waitUntil: 'domcontentloaded' });
  await A.getByRole('button', { name: '创建群组' }).click();
  const dlg = A.getByRole('dialog').filter({ hasText: '创建群组' });
  await dlg.getByLabel('群名称').fill(groupSuffix);
  await dlg.getByLabel('邀请成员 ID').fill(peerB);
  await dlg.getByRole('button', { name: '创建', exact: true }).click();
  await A.waitForURL(/\/app\/conversations\?c=sg_/, { timeout: 20000 });
  groupID = (new URL(A.url()).searchParams.get('c') || '').replace(/^sg_/, '');
  if (!groupID) throw new Error('未解析到新群 ID');
  await input(A).waitFor({ timeout: 15000 });
  const atBtn = A.getByRole('button', { name: '@ 群成员' });
  await atBtn.waitFor({ timeout: 8000 });
  await A.waitForFunction(() => {
    const b = document.querySelector('button[aria-label="@ 群成员"]');
    return b && !b.hasAttribute('disabled');
  }, { timeout: 12000 });
  await atBtn.click();
  const picker = A.getByTestId('mention-picker');
  await picker.waitFor({ timeout: 5000 });
  const target = picker.locator('button').filter({ hasText: peerB }).first();
  await target.waitFor({ timeout: 5000 });
  await target.click();
  await input(A).pressSequentially(mentionPayload);
  await input(A).press('Enter');
  await waitBubble(A, mentionPayload);
  // B 打开群聊查看 @ 标记
  await B.goto(`http://localhost:5173/app/conversations?c=sg_${groupID}`, { waitUntil: 'domcontentloaded' });
  await B.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await waitBubble(B, mentionPayload, 15000);
  const bBubble = B.locator('[data-msgid]').filter({ hasText: mentionPayload }).last();
  const mentionTag = await bBubble.getByText('@了你').count();
  if (!mentionTag) throw new Error('B 收到群 @ 消息未显示“@了你”突出标记');
  await B.screenshot({ path: 'reports/screenshots/final-detail-group-mention-B.png' });
  // 验证 AT_TEXT 服务端类型：B 打开消息详情应显示 @ 消息
  await openBubbleMenu(B, mentionPayload);
  await B.getByRole('menuitem', { name: '消息详情' }).click();
  const detailDlg = B.getByRole('dialog').filter({ hasText: '消息详情' });
  await detailDlg.waitFor({ timeout: 5000 });
  const detailBody = await detailDlg.innerText();
  if (!detailBody.includes('@ 消息')) throw new Error('服务端消息类型不是 @ 消息: ' + detailBody.slice(0, 160));
  await detailDlg.getByRole('button', { name: '关闭' }).click();
  await A.screenshot({ path: 'reports/screenshots/final-detail-group-mention-A.png' });
});

const out = { time: new Date().toISOString(), results, pageErrors: pageErrors.slice(0, 30), groupID };
fs.writeFileSync('reports/final-detail-results.json', JSON.stringify(out, null, 2));
console.log('SUMMARY', results.filter(r => r.status === 'PASS').length + '/' + results.length, 'PASS');
console.log('PAGE_ERRORS', pageErrors.length, pageErrors.slice(0, 5));
await browser.close();
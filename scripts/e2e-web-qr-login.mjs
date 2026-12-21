/**
 * Web 扫码登录 E2E：真实浏览器 + 真实 AIM Server。
 *
 * 流程：浏览器 /login 生成二维码 → 用移动端真实 AIM Token 调 /auth/qr/scan
 * → /auth/qr/confirm approve → 浏览器轮询到 COMPLETED 并进入会话列表。
 *
 * 用法：
 *   MOBILE_TOKEN=<移动端 AIM token> node scripts/e2e-web-qr-login.mjs
 * 环境变量：WEB_BASE（默认 http://127.0.0.1:5173）、API_BASE（默认 http://127.0.0.1:10002）、SHOT_DIR
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const WEB_BASE = process.env.WEB_BASE || 'http://127.0.0.1:5173';
const API_BASE = process.env.API_BASE || 'http://127.0.0.1:10002';
const MOBILE_TOKEN = process.env.MOBILE_TOKEN || '';
const SHOT_DIR = process.env.SHOT_DIR || 'D:/temp/im/screenshots';

if (!MOBILE_TOKEN) {
  console.error('缺少 MOBILE_TOKEN');
  process.exit(2);
}
fs.mkdirSync(SHOT_DIR, { recursive: true });

const log = (...args) => console.log('[e2e]', ...args);

async function api(pathname, body) {
  const resp = await fetch(`${API_BASE}${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      operationID: `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      // 全局 AIM 中间件读 token 头；/auth/qr/scan|confirm 走 requireAIM，读 Authorization: Bearer
      token: MOBILE_TOKEN,
      Authorization: `Bearer ${MOBILE_TOKEN}`,
    },
    body: JSON.stringify(body),
  });
  const payload = await resp.json().catch(() => ({}));
  if (payload.errCode !== 0) throw new Error(`${pathname} 失败: ${payload.errCode} ${payload.errMsg || payload.errDlt || ''}`);
  return payload.data;
}

// 浏览器可执行文件：优先 PW_CHANNEL（chrome/msedge），其次 PW_EXECUTABLE，最后用 Playwright 自带 chromium
const browser = await chromium.launch(
  process.env.PW_EXECUTABLE
    ? { executablePath: process.env.PW_EXECUTABLE }
    : process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {},
);
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'zh-CN' });
const page = await context.newPage();

let created = null;
page.on('response', async (resp) => {
  if (!resp.url().includes('/api/auth/qr/create')) return;
  try {
    const body = await resp.json();
    if (body?.data?.qr_login_id) created = body.data;
  } catch { /* ignore */ }
});
page.on('console', (msg) => { if (msg.type() === 'error') log('console.error:', msg.text()); });

let failed = false;
try {
  log('打开登录页', `${WEB_BASE}/login`);
  await page.goto(`${WEB_BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('img[alt="扫码登录二维码"]', { timeout: 30000 });
  await page.waitForFunction(() => document.title.length > 0, { timeout: 5000 });
  const title = await page.title();
  const tabs = await page.locator('button[role="tab"]').allInnerTexts();
  log('页面标题:', title, '| 登录方式 Tabs:', JSON.stringify(tabs));
  await page.screenshot({ path: path.join(SHOT_DIR, 'web-01-login-dev.png') });

  for (let i = 0; i < 60 && !created; i += 1) await page.waitForTimeout(250);
  if (!created) throw new Error('没有捕获到 /auth/qr/create 响应');
  log('二维码已创建:', created.qr_login_id, '有效期', created.expires_in, '秒, 轮询', created.poll_interval, 'ms');

  const ticket = String(created.qr_code).split('ticket=')[1] || '';
  const scanInfo = await api('/auth/qr/scan', { qr_code: created.qr_code, ticket });
  log('移动端扫码成功:', JSON.stringify({ status: scanInfo.status, device: scanInfo.device_name, type: scanInfo.device_type }));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(SHOT_DIR, 'web-02-login-scanned.png') });
  const scannedHint = await page.getByText('请在手机上确认登录').count();
  log('浏览器显示「已扫码待确认」:', scannedHint > 0);

  const confirmInfo = await api('/auth/qr/confirm', { qr_login_id: created.qr_login_id, action: 'approve' });
  log('移动端确认授权:', JSON.stringify(confirmInfo));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOT_DIR, 'web-03-login-confirmed.png') });

  log('等待浏览器领取令牌并进入会话列表…');
  await page.waitForURL('**/app/conversations', { timeout: 120000 });
  await page.waitForTimeout(6000);
  await page.screenshot({ path: path.join(SHOT_DIR, 'web-04-conversations.png') });

  const stored = await page.evaluate(() => ({
    session: localStorage.getItem('aim.session'),
    qrAuth: localStorage.getItem('aim.auth.qr'),
    deviceId: localStorage.getItem('aim.web.deviceId'),
  }));
  const session = stored.session ? JSON.parse(stored.session) : null;
  const qrAuth = stored.qrAuth ? JSON.parse(stored.qrAuth) : null;
  log('登录成功 userID:', session?.user?.userID, '| 浏览器 device:', stored.deviceId);
  log('已保存 Refresh Token:', qrAuth ? `device_id=${qrAuth.device_id}, refresh=${String(qrAuth.refresh_token).slice(0, 12)}…` : '无');
  log('页面标题（应用内）:', await page.title());

  fs.writeFileSync(path.join(SHOT_DIR, 'web-qr-login-result.json'), JSON.stringify({
    userID: session?.user?.userID || '',
    deviceID: qrAuth?.device_id || stored.deviceId || '',
    qrLoginID: created.qr_login_id,
    title: await page.title(),
    at: new Date().toISOString(),
  }, null, 2));
} catch (error) {
  failed = true;
  log('失败:', error instanceof Error ? error.message : String(error));
  await page.screenshot({ path: path.join(SHOT_DIR, 'web-99-failed.png') }).catch(() => undefined);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);

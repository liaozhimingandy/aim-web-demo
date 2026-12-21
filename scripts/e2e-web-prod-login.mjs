/**
 * 生产构建的登录页检查：只允许扫码、没有 Token 输入、没有连接设置、应用名为 AIM。
 * 用法：PW_CHANNEL=msedge node scripts/e2e-web-prod-login.mjs
 */
import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';

const WEB_BASE = process.env.WEB_BASE || 'http://127.0.0.1:4173';
const SHOT_DIR = process.env.SHOT_DIR || 'D:/temp/im/screenshots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'zh-CN' });
let failed = false;
try {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${WEB_BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const title = await page.title();
  const tabs = await page.locator('button[role="tab"]').count();
  const tokenInput = await page.getByPlaceholder('粘贴 /auth/get_user_token 返回的 token').count();
  const connSettings = await page.getByText('连接设置').count();
  const bodyText = await page.locator('body').innerText();
  console.log('[prod] title =', title);
  console.log('[prod] 登录方式 Tabs 数量 =', tabs, '(生产应为 0)');
  console.log('[prod] Token 输入框 =', tokenInput, '(生产应为 0)');
  console.log('[prod] 连接设置入口 =', connSettings, '(生产应为 0)');
  console.log('[prod] 页面是否含「扫码」提示 =', bodyText.includes('扫一扫'));
  console.log('[prod] 页面是否含「AIM测试版」 =', bodyText.includes('AIM测试版'), '(生产应为 false)');
  await page.screenshot({ path: path.join(SHOT_DIR, 'web-10-login-prod.png'), fullPage: true });
  if (title !== 'AIM' || tabs !== 0 || tokenInput !== 0 || connSettings !== 0 || bodyText.includes('AIM测试版')) failed = true;
  if (errors.length) console.log('[prod] page errors:', errors.slice(0, 3));
} catch (error) {
  failed = true;
  console.log('[prod] 失败:', error instanceof Error ? error.message : String(error));
  await page.screenshot({ path: path.join(SHOT_DIR, 'web-19-prod-failed.png') }).catch(() => undefined);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);

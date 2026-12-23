import { chromium } from 'playwright';
import fs from 'fs';
const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['microphone', 'camera'] });
const A = await ctx.newPage();
await A.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
const quick = A.getByRole('button', { name: '直接填 Token' });
await quick.waitFor(); if (await quick.isVisible().catch(() => false)) await quick.click();
await A.getByLabel('用户 Token').fill(token1);
await A.getByRole('button', { name: '用 Token 进入' }).click();
await A.waitForURL(/\/app\/conversations/, { timeout: 30000 });
await A.waitForTimeout(2000);
await A.locator('.MuiListItemButton-root').filter({ hasText: '测试好友-备注' }).first().click();
await A.getByPlaceholder(/发送消息给/).waitFor({ timeout: 10000 });
await A.waitForTimeout(1200);
const target = A.locator('[data-msgid]').filter({ hasText: '移动端验证消息 😀' }).last();
await target.scrollIntoViewIfNeeded();
await A.evaluate(() => {
  window.__ev = [];
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'contextmenu', 'pointerdown', 'pointerup']) {
    document.addEventListener(type, (e) => window.__ev.push(`${type}:${e.touches ? e.touches.length : ''}`), true);
  }
});
const box = await target.boundingBox();
console.log('box', box);
const cdp = await ctx.newCDPSession(A);
const x = box.x + box.width / 2, y = box.y + box.height / 2;
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] });
await A.waitForTimeout(1200);
console.log('mid', await A.evaluate(() => ({ ev: window.__ev, menu: !!document.querySelector('[role="menu"]') })));
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await A.waitForTimeout(500);
console.log('after', await A.evaluate(() => ({ ev: window.__ev, menu: !!document.querySelector('[role="menu"]'), items: Array.from(document.querySelectorAll('[role="menuitem"]')).map(e => e.textContent) })));
// Fallback: Playwright dispatchEvent
await A.evaluate(() => { window.__ev = []; });
await target.dispatchEvent('touchstart', { touches: [{ identifier: 1, clientX: x, clientY: y }], targetTouches: [{ identifier: 1, clientX: x, clientY: y }], changedTouches: [{ identifier: 1, clientX: x, clientY: y }] });
await A.waitForTimeout(700);
console.log('dispatchEvent', await A.evaluate(() => ({ ev: window.__ev, menu: !!document.querySelector('[role="menu"]'), items: Array.from(document.querySelectorAll('[role="menuitem"]')).map(e => e.textContent) })));
await browser.close();
import { chromium } from 'playwright';
import fs from 'fs';

const token = fs.readFileSync('reports/u2.token.fresh.txt', 'utf8').trim();
const file = process.argv[2] || 'reports/shots/r7-home.png';
const b = await chromium.launch({ channel: 'msedge', headless: true });
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await p.goto('http://127.0.0.1:5173/login', { waitUntil: 'domcontentloaded' });
const quick = p.getByRole('button', { name: '直接填 Token' });
await quick.waitFor();
if (await quick.isVisible().catch(() => false)) await quick.click();
await p.getByLabel('用户 Token').fill(token);
await p.getByRole('button', { name: '用 Token 进入' }).click();
await p.waitForURL(/\/app\/conversations/, { timeout: 30000 });
await p.goto('http://127.0.0.1:5173/app/conversations?c=si_u_demo2_20261217_u_demo_20261217&peer=u_demo_20261217', { waitUntil: 'domcontentloaded' });
await p.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
await p.waitForTimeout(2000);
const input = p.locator('input[type=file][accept="image/*"]');
await input.setInputFiles(file);
await p.waitForTimeout(6000);
const mine = await p.evaluate(() => {
  const imgs = [...document.querySelectorAll('[data-msgid] img')];
  return imgs.slice(-1).map(i => ({ src: i.currentSrc.slice(0, 60), w: i.naturalWidth, h: i.naturalHeight }));
});
console.log(JSON.stringify({ file, sent: mine }));
await p.screenshot({ path: 'reports/screenshots/send-image-u2.png' });
await b.close();

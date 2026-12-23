// 验证图片消息气泡自适应 + 开发/生产环境可见性隔离。
import { chromium } from 'playwright';
import fs from 'fs';
import zlib from 'zlib';

const DEV = 'http://127.0.0.1:5173';
const PROD = 'http://127.0.0.1:4173';
const token = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const peer = 'u_demo2_20261217';
const results = [];
const errors = [];

function png(width, height, rgb) {
  const crcTable = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c; }
  const crc = (buf) => { let c = -1; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) { row[1 + x * 3] = rgb[0]; row[2 + x * 3] = rgb[1]; row[3 + x * 3] = rgb[2]; }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ name, status: 'PASS', ms: Date.now() - t }); console.log('PASS', name); }
  catch (e) {
    const msg = String(e?.stack || e).split('\n').slice(0, 5).join(' | ');
    results.push({ name, status: 'FAIL', error: msg, ms: Date.now() - t }); console.log('FAIL', name, msg);
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const browser = await chromium.launch({ channel: 'msedge', headless: true });

async function makePage() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|setAppSDKVersion/.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`); });
  return { ctx, p };
}
async function tokenLogin(page, base) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  const quick = page.getByRole('button', { name: '直接填 Token' });
  await quick.waitFor({ timeout: 15000 });
  if (await quick.isVisible().catch(() => false)) await quick.click();
  await page.getByLabel('用户 Token').fill(token);
  await page.getByRole('button', { name: '用 Token 进入' }).click();
  await page.waitForURL(/\/app\/conversations/, { timeout: 30000 });
  await page.getByPlaceholder(/发送消息给|搜索|会话/).first().waitFor({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1800);
}

const { ctx: devCtx, p: dev } = await makePage();

await step('开发环境：登录页显示连接设置，侧栏显示测试控制台', async () => {
  await dev.goto(`${DEV}/login`, { waitUntil: 'domcontentloaded' });
  await dev.getByRole('button', { name: '连接设置' }).waitFor({ timeout: 15000 });
  await tokenLogin(dev, DEV);
  await dev.getByText('测试控制台').waitFor({ timeout: 15000 });
  const body = await dev.locator('body').innerText();
  assert(body.includes('内核：'), '开发环境应显示 SDK 内核信息');
  await dev.goto(`${DEV}/app/settings`, { waitUntil: 'domcontentloaded' });
  await dev.getByText('Gateway 地址').waitFor({ timeout: 15000 });
  assert((await dev.locator('body').innerText()).includes('API 地址'), '开发环境设置页应显示 API 地址');
  await dev.goto(`${DEV}/app/profile`, { waitUntil: 'domcontentloaded' });
  await dev.getByText('Gateway', { exact: true }).waitFor({ timeout: 15000 });
});

await step('开发环境：上传宽图/小图/长图，图片气泡按比例自适应且无背景空隙', async () => {
  await dev.goto(`${DEV}/app/conversations?c=${cid}&peer=${peer}`, { waitUntil: 'domcontentloaded' });
  await dev.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await dev.waitForTimeout(1600);
  const fileInput = dev.locator('input[type=file][accept="image/*"]').first();
  const cases = [
    { name: `wide-${Date.now()}.png`, w: 800, h: 100, rgb: [220, 60, 60] },
    { name: `small-${Date.now()}.png`, w: 60, h: 40, rgb: [60, 180, 110] },
    { name: `tall-${Date.now()}.png`, w: 100, h: 600, rgb: [70, 110, 220] },
  ];
  for (const c of cases) {
    const before = await dev.locator('[data-testid="image-bubble"]').count();
    await fileInput.setInputFiles({ name: c.name, mimeType: 'image/png', buffer: png(c.w, c.h, c.rgb) });
    await dev.waitForFunction((n) => document.querySelectorAll('[data-testid="image-bubble"]').length >= n, before + 1, { timeout: 20000 });
    await dev.waitForFunction(() => {
      const imgs = [...document.querySelectorAll('[data-testid="image-bubble"] img')];
      return imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0);
    }, null, { timeout: 15000 });
    const last = dev.locator('[data-testid="image-bubble"]').last();
    await last.scrollIntoViewIfNeeded();
    await dev.waitForTimeout(450);
    const m = await last.evaluate((box) => {
      const img = box.querySelector('img');
      const br = box.getBoundingClientRect(); const ir = img.getBoundingClientRect();
      const chain = []; let el = box;
      for (let i = 0; i < 5 && el; i++, el = el.parentElement) chain.push(getComputedStyle(el).backgroundColor);
      return {
        natural: [img.naturalWidth, img.naturalHeight], box: [br.width, br.height], img: [ir.width, ir.height],
        bg: getComputedStyle(box).backgroundColor, objectFit: getComputedStyle(img).objectFit, chain,
        wrapperBg: box.closest('[data-msgid]') ? getComputedStyle(box.closest('[data-msgid]')).backgroundColor : '',
      };
    });
    const [bw, bh] = m.box; const [iw, ih] = m.img;
    const scale = Math.min(1, 260 / c.w, 280 / c.h);
    const expW = Math.max(1, Math.round(c.w * scale)); const expH = Math.max(1, Math.round(c.h * scale));
    assert(Math.abs(bw - expW) <= 1.5 && Math.abs(bh - expH) <= 1.5, `${c.name} 气泡尺寸不符: box=${m.box} expect=${[expW, expH]}`);
    assert(Math.abs(bw - iw) <= 1.2 && Math.abs(bh - ih) <= 1.2, `${c.name} 图片与气泡有间隙: box=${m.box} img=${m.img}`);
    assert(m.bg === 'rgba(0, 0, 0, 0)', `${c.name} 加载完成后气泡背景未透明: ${m.bg}`);
    assert(m.objectFit === 'contain', `${c.name} objectFit 应为 contain: ${m.objectFit}`);
    assert(!m.chain.includes('rgb(2, 122, 255)') && !m.wrapperBg.includes('2, 122, 255'), `${c.name} 图片周围出现主题蓝背景: ${m.chain}`);
    assert(m.natural[0] === c.w && m.natural[1] === c.h, `${c.name} natural 尺寸异常: ${m.natural}`);
    console.log(`  ${c.name}: box=${bw.toFixed(1)}x${bh.toFixed(1)} img=${iw.toFixed(1)}x${ih.toFixed(1)} bg=${m.bg}`);
  }
  await dev.screenshot({ path: 'reports/screenshots/image-bubble-after.png' });
});

await step('生产环境：登录页/侧栏/设置/资料均不显示开发控制台与配置地址', async () => {
  const { ctx, p } = await makePage();
  await p.goto(`${PROD}/login`, { waitUntil: 'domcontentloaded' });
  await p.getByRole('button', { name: '用 Token 进入' }).waitFor({ timeout: 3000 }).catch(() => {});
  await p.getByRole('button', { name: '直接填 Token' }).waitFor({ timeout: 15000 });
  let body = await p.locator('body').innerText();
  assert((await p.getByRole('button', { name: '连接设置' }).count()) === 0, '生产登录页仍显示连接设置按钮');
  assert(!body.includes('Gateway WebSocket') && !body.includes('HTTP API'), '生产登录页仍显示配置地址项');
  assert(!/token broker/i.test(body) && !body.includes('admin secret') && !body.includes('/auth/get_admin_token'), '生产登录页仍显示开发/测试说明');
  await p.screenshot({ path: 'reports/screenshots/prod-login-hidden.png' });

  await tokenLogin(p, PROD);
  body = await p.locator('body').innerText();
  assert((await p.getByText('测试控制台').count()) === 0, '生产侧栏仍显示测试控制台');
  assert(!body.includes('内核：'), '生产侧栏仍显示 SDK 内核信息');
  assert(!body.includes('Gateway'), '生产会话页仍显示 Gateway 字样');
  assert((await p.getByRole('button', { name: /^CONNECTED$/ }).count()) === 0, '生产底部仍存在可跳转 dev-tools 的连接按钮');

  await p.goto(`${PROD}/app/settings`, { waitUntil: 'domcontentloaded' });
  await p.getByText('应用版本').waitFor({ timeout: 15000 });
  body = await p.locator('body').innerText();
  for (const forbidden of ['运行环境', '测试控制台', 'API 地址', 'Gateway 地址', '修改连接地址']) {
    assert(!body.includes(forbidden), `生产设置页仍显示“${forbidden}”`);
  }
  assert(!/\/broker|ws:\/\/|wss:\/\/|127\.0\.0\.1:1000[12]|token broker|admin secret/i.test(body), `生产设置页泄露配置/开发信息: ${body.slice(0, 200)}`);
  await p.screenshot({ path: 'reports/screenshots/prod-settings-hidden.png' });

  await p.goto(`${PROD}/app/profile`, { waitUntil: 'domcontentloaded' });
  await p.getByText('个人资料').first().waitFor({ timeout: 15000 });
  body = await p.locator('body').innerText();
  assert(!/Gateway/.test(body) && !/\bAPI\b/.test(body), '生产资料页仍显示 Gateway/API 地址信息');
  assert(!/127\.0\.0\.1|ws:\/\/|wss:\/\/|\/api|\/broker/.test(body), '生产资料页泄露连接地址');

  await p.goto(`${PROD}/dev-tools`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => !location.pathname.includes('/dev-tools'), null, { timeout: 10000 });
  await p.waitForFunction(() => {
    const t = document.body.innerText.trim();
    return t.length > 0 && !t.includes('正在加载基础组件');
  }, null, { timeout: 10000 });
  body = await p.locator('body').innerText();
  assert(body.length > 0, '生产环境 /dev-tools 重定向后页面为空');
  assert(!/测试控制台|事件总线诊断|API 地址|Gateway/.test(body), `生产环境 /dev-tools 仍可访问开发控制台: ${body.slice(0, 160)}`);
  assert(!/\/dev-tools/.test(p.url()), `生产环境 /dev-tools 未重定向: ${p.url()}`);
  await p.screenshot({ path: 'reports/screenshots/prod-devtools-blocked.png' });
  await ctx.close();
});

await ctxClose(devCtx);
await browser.close();
function ctxClose(c) { return c.close(); }
const summary = { at: new Date().toISOString(), results, errors };
fs.writeFileSync('reports/bubble-env-results.json', JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
process.exit(results.some((r) => r.status === 'FAIL') ? 1 : 0);
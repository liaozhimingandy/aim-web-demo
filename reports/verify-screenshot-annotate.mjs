// 验证：微信风格截图标注工具（框选后自动进入标注、矩形/椭圆/箭头/画笔/文字、颜色/线宽、撤销/清空、导出发送）
import { chromium } from 'playwright';
import fs from 'fs';

const BASE = 'http://127.0.0.1:5173';
const token1 = fs.readFileSync('reports/u1.token.txt', 'utf8').trim();
const cid = 'si_u_demo2_20261217_u_demo_20261217';
const peerB = 'u_demo2_20261217';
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
    try { await A.screenshot({ path: `reports/screenshots/screenshot-annotate-fail-${results.length}.png` }); } catch {}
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

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
A = await ctx.newPage();
A.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message}`));
A.on('console', (m) => {
  if (m.type() === 'error' && !/favicon|setAppSDKVersion/.test(m.text())) pageErrors.push(`console: ${m.text().slice(0, 240)}`);
});

const countAnnotations = async () => Number(await A.getByTestId('screenshot-editor').getAttribute('data-annotations'));
const waitAnnotations = async (n) => {
  await A.waitForFunction((expected) => Number(document.querySelector('[data-testid="screenshot-editor"]')?.getAttribute('data-annotations')) === expected, n, { timeout: 5000 });
};

async function drag(page, box, x1, y1, x2, y2, steps = 12) {
  await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * x2, box.y + box.height * y2, { steps });
  await page.mouse.up();
}

async function waitDialogClosed() {
  const dialog = A.getByTestId('screenshot-dialog');
  await dialog.waitFor({ state: 'detached', timeout: 8000 }).catch(async () => {
    await dialog.waitFor({ state: 'hidden', timeout: 5000 });
  });
}

async function waitNotice(text) {
  await A.waitForFunction((expected) => document.body.innerText.includes(expected), text, { timeout: 5000 });
}

async function reopenAnnotate() {
  await A.getByRole('button', { name: '截图发送' }).click();
  const pageImage = A.getByTestId('screenshot-page-image');
  await pageImage.waitFor({ timeout: 12000 });
  await A.waitForFunction(() => {
    const img = document.querySelector('[data-testid="screenshot-page-image"]');
    return img && img.complete && img.naturalWidth > 800 && img.naturalHeight > 500;
  }, null, { timeout: 12000 });
  const surface = A.getByTestId('screenshot-surface');
  const box = await surface.boundingBox();
  assert(box && box.width > 300 && box.height > 200, `截图区域尺寸异常: ${JSON.stringify(box)}`);
  await drag(A, box, 0.24, 0.22, 0.78, 0.78, 10);
  await A.getByTestId('screenshot-editor').waitFor({ timeout: 6000 });
  await A.locator('[data-testid="screenshot-editor"] canvas.upper-canvas').waitFor({ timeout: 6000 });
  await A.waitForTimeout(250);
}

await step('登录并打开单聊会话', async () => {
  await login(A, token1);
  await A.goto(`${BASE}/app/conversations?c=${cid}&peer=${peerB}`, { waitUntil: 'domcontentloaded' });
  await A.getByPlaceholder(/发送消息给/).waitFor({ timeout: 15000 });
  await A.getByText('已显示全部消息').waitFor({ timeout: 15000 }).catch(() => {});
  await A.waitForTimeout(1800);
});

await step('点击截图直接冻结当前页面，不弹浏览器共享选择器', async () => {
  await A.evaluate(() => {
    window.__getDisplayMediaCalled = false;
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      configurable: true,
      value: async () => {
        window.__getDisplayMediaCalled = true;
        throw new Error('不应调用 getDisplayMedia');
      },
    });
  });

  await A.getByRole('button', { name: '截图发送' }).click();
  const dialog = A.getByTestId('screenshot-dialog');
  await dialog.waitFor({ timeout: 12000 });
  const pageImage = A.getByTestId('screenshot-page-image');
  await pageImage.waitFor({ timeout: 12000 });
  await A.waitForFunction(() => {
    const img = document.querySelector('[data-testid="screenshot-page-image"]');
    return img && img.complete && img.naturalWidth > 800 && img.naturalHeight > 500;
  }, null, { timeout: 12000 });
  const called = await A.evaluate(() => window.__getDisplayMediaCalled);
  assert(called === false, '点击截图仍调用了 getDisplayMedia（会弹出共享选择提示）');
  const pageSize = await pageImage.evaluate((img) => ({ width: img.naturalWidth, height: img.naturalHeight }));
  results.push({ name: 'page-capture', status: 'INFO', pageSize, getDisplayMediaCalled: called });
  await A.screenshot({ path: 'reports/screenshots/screenshot-page-capture.png' });

  const surface = A.getByTestId('screenshot-surface');
  const box = await surface.boundingBox();
  assert(box && box.width > 300 && box.height > 200, `截图区域尺寸异常: ${JSON.stringify(box)}`);
  const x1 = box.x + box.width * 0.24;
  const y1 = box.y + box.height * 0.22;
  const x2 = box.x + box.width * 0.78;
  const y2 = box.y + box.height * 0.78;
  await A.mouse.move(x1, y1);
  await A.mouse.down();
  await A.mouse.move(x2, y2, { steps: 12 });
  await A.getByTestId('screenshot-selection').waitFor({ timeout: 4000 });
  const selBox = await A.getByTestId('screenshot-selection').boundingBox();
  assert(selBox && selBox.width > 100 && selBox.height > 100, `框选区域过小: ${JSON.stringify(selBox)}`);
  await A.mouse.up();

  const editor = A.getByTestId('screenshot-editor');
  await editor.waitFor({ timeout: 6000 });
  await editor.locator('canvas.upper-canvas').waitFor({ timeout: 6000 });
  await A.waitForTimeout(300);
  const canvasBox = await editor.locator('canvas.upper-canvas').boundingBox();
  assert(canvasBox && canvasBox.width > 180 && canvasBox.height > 120, `标注画布尺寸异常: ${JSON.stringify(canvasBox)}`);
  results.push({ name: 'editor-canvas', status: 'INFO', selection: selBox, canvas: canvasBox });
});

await step('矩形、椭圆、箭头、画笔、文字标注及颜色/线宽切换', async () => {
  const editor = A.getByTestId('screenshot-editor');
  const box = await editor.locator('canvas.upper-canvas').boundingBox();
  assert(box, '未找到标注画布');

  const readPixelCounts = () => A.evaluate(() => {
    const canvas = document.querySelector('[data-testid="screenshot-editor"] canvas.lower-canvas');
    const ctx = canvas.getContext('2d');
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const targets = { red: [250, 81, 81], green: [52, 199, 89], blue: [10, 132, 255], orange: [255, 159, 10] };
    const counts = {};
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      for (const [key, [tr, tg, tb]] of Object.entries(targets)) {
        if (Math.abs(r - tr) < 38 && Math.abs(g - tg) < 38 && Math.abs(b - tb) < 38) {
          counts[key] = (counts[key] || 0) + 1;
        }
      }
    }
    return { width: canvas.width, height: canvas.height, counts };
  });
  const beforeStats = await readPixelCounts();

  // 1. 默认矩形（微信红）
  await drag(A, box, 0.12, 0.18, 0.42, 0.52);
  await waitAnnotations(1);

  // 2. 绿色粗线椭圆圈选
  await A.getByTestId('screenshot-tool-ellipse').click();
  await A.getByTestId('screenshot-color-34c759').click();
  await A.getByTestId('screenshot-width-8').click();
  await drag(A, box, 0.54, 0.24, 0.86, 0.62);
  await waitAnnotations(2);

  // 3. 蓝色箭头
  await A.getByTestId('screenshot-tool-arrow').click();
  await A.getByTestId('screenshot-color-0a84ff').click();
  await A.getByTestId('screenshot-width-5').click();
  await drag(A, box, 0.20, 0.76, 0.58, 0.52);
  await waitAnnotations(3);

  // 4. 橙色自由画笔
  await A.getByTestId('screenshot-tool-brush').click();
  await A.getByTestId('screenshot-color-ff9f0a').click();
  await A.mouse.move(box.x + box.width * 0.66, box.y + box.height * 0.72);
  await A.mouse.down();
  for (const [px, py] of [[0.72, 0.66], [0.77, 0.74], [0.83, 0.67], [0.88, 0.73]]) {
    await A.mouse.move(box.x + box.width * px, box.y + box.height * py, { steps: 5 });
  }
  await A.mouse.up();
  await waitAnnotations(4);

  // 5. 文字标注，切换到矩形退出编辑并提交文字
  await A.getByTestId('screenshot-tool-text').click();
  await A.getByTestId('screenshot-color-fa5151').click();
  await A.mouse.click(box.x + box.width * 0.34, box.y + box.height * 0.84);
  await A.waitForTimeout(250);
  await A.keyboard.type('重点标注');
  await A.waitForTimeout(200);
  await A.getByTestId('screenshot-tool-rect').click();
  await A.waitForTimeout(300);
  await waitAnnotations(5);

  const pressed = await A.evaluate(() => ({
    rect: document.querySelector('[data-testid="screenshot-tool-rect"]')?.getAttribute('aria-pressed'),
    colorRed: document.querySelector('[data-testid="screenshot-color-fa5151"]')?.getAttribute('aria-pressed'),
    width5: document.querySelector('[data-testid="screenshot-width-5"]')?.getAttribute('aria-pressed'),
  }));
  assert(pressed.rect === 'true', `矩形工具未选中: ${JSON.stringify(pressed)}`);
  assert(pressed.colorRed === 'true', `颜色选中态异常: ${JSON.stringify(pressed)}`);
  assert(pressed.width5 === 'true', `线宽选中态异常: ${JSON.stringify(pressed)}`);

  // 验证画布实际渲染了多种标注颜色（对比标注前后像素增量）
  const afterStats = await readPixelCounts();
  const deltas = Object.fromEntries(Object.keys(afterStats.counts).map((k) => [k, afterStats.counts[k] - (beforeStats.counts[k] || 0)]));
  assert(deltas.red > 150, `未检测到红色标注像素增量: ${JSON.stringify({ beforeStats, afterStats, deltas })}`);
  assert(deltas.green > 200, `未检测到绿色圈选像素增量: ${JSON.stringify({ beforeStats, afterStats, deltas })}`);
  assert(deltas.blue > 80, `未检测到蓝色箭头像素增量: ${JSON.stringify({ beforeStats, afterStats, deltas })}`);
  assert(deltas.orange > 50, `未检测到橙色画笔像素增量: ${JSON.stringify({ beforeStats, afterStats, deltas })}`);
  results.push({ name: 'annotation-pixels', status: 'INFO', beforeStats, afterStats, deltas });
  await A.screenshot({ path: 'reports/screenshots/screenshot-annotate-toolbar.png' });
});

await step('清空/撤销按钮状态正确，清空与撤销后可继续标注并导出为真实图片消息', async () => {
  const beforeCount = await A.locator('[data-msgid] img').count();
  const editor = A.getByTestId('screenshot-editor');
  const box = await editor.locator('canvas.upper-canvas').boundingBox();
  assert(box, '未找到标注画布');

  // 清空全部标注，撤销/清空按钮应禁用
  await A.getByTestId('screenshot-clear').click();
  await waitAnnotations(0);
  const clearedControls = await A.evaluate(() => ({
    undo: document.querySelector('[data-testid="screenshot-undo"]')?.disabled,
    clear: document.querySelector('[data-testid="screenshot-clear"]')?.disabled,
  }));
  assert(clearedControls.undo === true && clearedControls.clear === true, `清空后按钮未禁用: ${JSON.stringify(clearedControls)}`);
  await A.screenshot({ path: 'reports/screenshots/screenshot-annotate-cleared.png' });

  // 清空后补画红色矩形与绿色椭圆
  await A.getByTestId('screenshot-tool-rect').click();
  await A.getByTestId('screenshot-color-fa5151').click();
  await drag(A, box, 0.12, 0.18, 0.44, 0.52, 8);
  await waitAnnotations(1);
  await A.getByTestId('screenshot-tool-ellipse').click();
  await A.getByTestId('screenshot-color-34c759').click();
  await drag(A, box, 0.54, 0.24, 0.86, 0.62, 8);
  await waitAnnotations(2);

  // 撤销椭圆后画蓝色箭头，确认可继续标注
  await A.getByTestId('screenshot-undo').click();
  await waitAnnotations(1);
  await A.getByTestId('screenshot-tool-arrow').click();
  await A.getByTestId('screenshot-color-0a84ff').click();
  await drag(A, box, 0.20, 0.76, 0.58, 0.52, 8);
  await waitAnnotations(2);
  await A.screenshot({ path: 'reports/screenshots/screenshot-annotate-after-undo.png' });

  await A.getByTestId('screenshot-send').click();
  const dialog = A.getByTestId('screenshot-dialog');
  await dialog.waitFor({ state: 'detached', timeout: 8000 }).catch(async () => { await dialog.waitFor({ state: 'hidden', timeout: 5000 }); });
  await A.waitForFunction((count) => document.querySelectorAll('[data-msgid] img').length >= count + 1, beforeCount, { timeout: 30000 });
  await A.waitForTimeout(900);
  const afterCount = await A.locator('[data-msgid] img').count();
  assert(afterCount >= beforeCount + 1, `标注截图未作为图片消息发送: before=${beforeCount} after=${afterCount}`);
  const lastImg = A.locator('[data-msgid] img').last();
  const imgSize = await lastImg.evaluate((img) => ({ naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, src: img.currentSrc || img.src }));
  assert(imgSize.naturalWidth > 100 && imgSize.naturalHeight > 100, `发送后图片尺寸异常: ${JSON.stringify(imgSize)}`);
  const called = await A.evaluate(() => window.__getDisplayMediaCalled);
  assert(called === false, '发送截图链路触发了浏览器共享选择器');
  await A.screenshot({ path: 'reports/screenshots/screenshot-annotate-sent.png' });
  results.push({ name: 'screenshot-annotate-send', status: 'INFO', beforeCount, afterCount, imgSize, getDisplayMediaCalled: called });
});

await step('复制、保存与 Ctrl+C 完成后自动关闭截图层并回到原聊天操作', async () => {
  await A.evaluate(() => {
    window.__copied = [];
    if (typeof window.ClipboardItem === 'undefined') {
      window.ClipboardItem = class ClipboardItem {
        constructor(map) { this.map = map; }
        get types() { return Object.keys(this.map); }
        async getType(type) { return this.map[type]; }
      };
    }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async (items) => {
          const item = items[0];
          const types = Array.from(item.types || []);
          const blob = types.includes('image/png') ? await item.getType('image/png') : null;
          window.__copied.push({ types, size: blob?.size || 0, mime: blob?.type || '' });
        },
      },
    });
  });

  const composer = A.getByPlaceholder(/发送消息给/);
  const verifyChatUsable = async () => {
    await composer.waitFor({ state: 'visible', timeout: 5000 });
    await A.waitForFunction(() => !document.querySelector('[data-testid="screenshot-dialog"]'), null, { timeout: 5000 });
    await composer.click();
    await A.keyboard.type('继续聊天');
    const typed = await composer.inputValue();
    assert(typed === '继续聊天', `关闭截图层后输入框不可继续操作: ${typed}`);
    await composer.fill('');
  };

  // 1) 点击“复制”：写入剪贴板后关闭截图层，聊天区可继续操作
  await reopenAnnotate();
  let box = await A.getByTestId('screenshot-editor').locator('canvas.upper-canvas').boundingBox();
  assert(box, '未找到标注画布');
  await A.getByTestId('screenshot-tool-rect').click();
  await drag(A, box, 0.15, 0.2, 0.45, 0.55, 8);
  await waitAnnotations(1);
  await A.getByTestId('screenshot-copy').click();
  await waitDialogClosed();
  let copied = await A.evaluate(() => window.__copied);
  assert(copied.length === 1 && copied[0].types.includes('image/png') && copied[0].size > 1000, `复制到剪贴板结果异常: ${JSON.stringify(copied)}`);
  await waitNotice('截图已复制到剪贴板');
  await A.screenshot({ path: 'reports/screenshots/screenshot-copy-closed-chat.png' });
  await verifyChatUsable();

  // 2) 点击“保存”：下载 PNG 后关闭截图层并提示保存文件名
  await reopenAnnotate();
  const downloadPromise = A.waitForEvent('download', { timeout: 8000 });
  await A.getByTestId('screenshot-save').click();
  const download = await downloadPromise;
  const filename = download.suggestedFilename();
  assert(/^screenshot-\d{8}-\d{6}\.png$/.test(filename), `保存文件名异常: ${filename}`);
  await waitDialogClosed();
  await waitNotice(`截图已保存为 ${filename}`);
  await verifyChatUsable();

  // 3) Ctrl+C 快捷键：复制成功后关闭截图层
  await reopenAnnotate();
  await A.keyboard.press('Control+c');
  await A.waitForFunction(() => window.__copied.length >= 2, null, { timeout: 5000 });
  await waitDialogClosed();
  copied = await A.evaluate(() => window.__copied);
  assert(copied.length >= 2 && copied[1].size > 1000, `Ctrl+C 未触发复制: ${JSON.stringify(copied)}`);
  await waitNotice('截图已复制到剪贴板');
  await verifyChatUsable();

  results.push({ name: 'copy-save-close-return-chat', status: 'INFO', copied, filename });
});

await step('页面无运行时异常', async () => {
  assert(pageErrors.length === 0, `捕获到页面错误: ${pageErrors.slice(0, 6).join(' || ')}`);
});

fs.writeFileSync('reports/screenshot-annotate-results.json', JSON.stringify({ results, pageErrors }, null, 2));
const failed = results.filter((r) => r.status === 'FAIL');
console.log(`\nSUMMARY: ${results.filter((r) => r.status === 'PASS').length} passed, ${failed.length} failed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
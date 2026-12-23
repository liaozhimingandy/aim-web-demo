import { chromium } from 'playwright';
const src = 'http://127.0.0.1:10002/object/u_demo_20261217/1797445366219_polish-demo.webm';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
for (const cfg of [{ name: 'desktop', ctx: { viewport: { width: 1280, height: 800 } } }, { name: 'mobile', ctx: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }]) {
  const ctx = await browser.newContext(cfg.ctx);
  const p = await ctx.newPage();
  p.on('response', r => { if (r.url().includes('10005') || r.url().includes('/object/')) console.log(cfg.name, 'RESP', r.status(), r.url().slice(0, 80), r.headers()['content-disposition'] || r.headers()['content-type']); });
  p.on('requestfailed', r => console.log(cfg.name, 'FAIL', r.url().slice(0, 80), r.failure()?.errorText));
  await p.goto('http://localhost:5173/login', { waitUntil: 'domcontentloaded' });
  const res = await p.evaluate(async (u) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.src = u; v.style.cssText = 'position:fixed;inset:0;width:200px;height:150px;z-index:99999';
    document.body.appendChild(v);
    let err = '';
    v.addEventListener('error', () => { err = v.error ? `code=${v.error.code} msg=${v.error.message}` : 'error'; });
    let playErr = '';
    try { await Promise.race([v.play().then(() => {}, (e) => { playErr = String(e); }), new Promise(r => setTimeout(r, 4000))]); } catch (e) { playErr = String(e); }
    await new Promise(r => setTimeout(r, 1500));
    return { rs: v.readyState, vw: v.videoWidth, ct: v.currentTime, paused: v.paused, err, playErr, net: v.networkState };
  }, src);
  console.log(cfg.name, JSON.stringify(res));
  await ctx.close();
}
await browser.close();
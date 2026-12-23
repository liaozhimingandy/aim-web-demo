import { chromium } from 'playwright';
import fs from 'fs';
const token = fs.readFileSync('reports/u1.token.txt','utf8').trim();
const b = await chromium.launch({ channel:'msedge', headless:true });
const p = await (await b.newContext({ viewport:{width:1440,height:900} })).newPage();
await p.goto('http://127.0.0.1:5173/login',{waitUntil:'domcontentloaded'});
const quick=p.getByRole('button',{name:'直接填 Token'}); await quick.waitFor(); if(await quick.isVisible().catch(()=>false)) await quick.click();
await p.getByLabel('用户 Token').fill(token); await p.getByRole('button',{name:'用 Token 进入'}).click();
await p.waitForURL(/\/app\/conversations/,{timeout:30000});
await p.goto('http://127.0.0.1:5173/app/conversations?c=si_u_demo2_20261217_u_demo_20261217&peer=u_demo2_20261217',{waitUntil:'domcontentloaded'});
await p.getByPlaceholder(/发送消息给/).waitFor({timeout:15000}); await p.waitForTimeout(2000);
await p.locator('input[type=file][accept="image/*"]').setInputFiles('D:/temp/aim-web-demo/src/assets/hero.png');
await p.locator('[data-msgid] img').last().waitFor({timeout:15000});
await p.waitForFunction(() => { const imgs=[...document.querySelectorAll('[data-msgid] img')]; return imgs.length>0 && imgs.every(i=>i.complete && i.naturalWidth>0); }, null, {timeout:15000});
await p.waitForTimeout(800);
const info = await p.evaluate(() => {
 const img=[...document.querySelectorAll('[data-msgid] img')].pop();
 const chain=[]; let el=img;
 for(let i=0;i<6 && el;i++){ const r=el.getBoundingClientRect(); const s=getComputedStyle(el); chain.push({tag:el.tagName, cls:String(el.className).slice(0,60), w:Math.round(r.width), h:Math.round(r.height), bg:s.backgroundColor, padding:s.padding, display:s.display, maxWidth:s.maxWidth, maxHeight:s.maxHeight, width:s.width, height:s.height, objectFit:s.objectFit}); el=el.parentElement; }
 return {natural:[img.naturalWidth,img.naturalHeight], chain};
});
console.log(JSON.stringify(info,null,2));
await p.screenshot({path:'reports/screenshots/image-bubble-before.png'});
await b.close();

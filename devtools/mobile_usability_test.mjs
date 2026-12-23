import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
const base = new URL(process.argv[2] || 'http://127.0.0.1:5173');
assert(['localhost','127.0.0.1'].includes(base.hostname));
const out = new URL('../review-temp/mobile/', import.meta.url);
await mkdir(out,{recursive:true});
const browser = await chromium.launch();
const errors=[];
try {
for (const [width,height] of [[320,740],[390,844],[768,1024],[1366,700]]) {
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(origin=>{if(location.origin===origin)localStorage.setItem('cpjc_cookie_consent','declined');},base.origin);
 await page.route('**/*',async route=>{
  const r=route.request(),url=new URL(r.url());
  if(url.pathname.startsWith('/api/')) {
   const action=r.postDataJSON()?.action;
   let body={};
   if(url.pathname==='/api/auth') {
    assert.equal(action, 'send_contact_code', 'fixture must not attempt a real login');
    assert.equal(r.postDataJSON().channel, 'phone');
    body={devCode:'123456'};
   } else { assert.equal(r.method(),'GET');
    if(url.pathname==='/api/tables')body=url.searchParams.has('dates')?{dates:{blockedDates:[]}}:{tables:[]};
    if(url.pathname==='/api/events')body={events:[]};
    if(url.pathname==='/api/reviews')body={reviews:[]};
    if(url.pathname==='/api/team')body={members:[]};
    if(url.pathname==='/api/bar-menu')body={menu:[],stories:{}};
   }
   return route.fulfill({json:body});
  }
  if(url.origin!==base.origin)return route.abort();
  return route.continue();
 });
 await page.goto(new URL('/booking',base).href);
 const date=page.locator('.visit-dates button').first();
 await date.waitFor();
 assert((await date.boundingBox()).height>=44);
 await date.click();
 const time=page.locator('.visit-times button').first();
 await time.waitFor();
 assert((await time.boundingBox()).height>=44);
 await page.screenshot({path:new URL(`booking-readable-${width}.png`,out).pathname.replace(/^\/(\w:)/,'$1')});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.goto(new URL('/auth?next=/profile',base).href);
 for(const selector of ['.auth-sub','.auth-label','.auth-link']) {
  const ratio=await page.locator(selector).first().evaluate(el=>{
   const channels=css=>css.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;});
   const luminance=css=>{const [r,g,b]=channels(css);return .2126*r+.7152*g+.0722*b;};
   const fg=luminance(getComputedStyle(el).color),bg=luminance(getComputedStyle(el.closest('.auth-card')).backgroundColor);
   return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
  });
  assert(ratio>=4.5,`${selector} contrast ${ratio}`);
 }
 const phone=page.locator('input[type=tel]');
 await phone.fill('+79001234567');
 await page.locator('.auth-label').first().click();
 assert.equal(await phone.evaluate(el=>el===document.activeElement),true);
 await page.locator('button.auth-btn').click();
 const otp=page.locator('input[autocomplete=one-time-code]');await otp.waitFor();
 assert.equal(await otp.evaluate(el=>el.labels.length),1);
 await page.screenshot({path:new URL(`auth-readable-${width}.png`,out).pathname.replace(/^\/(\w:)/,'$1')});
 await page.locator('.auth-back-link a').click();assert.equal(new URL(page.url()).pathname,'/booking');
 await page.goto(base.href);await page.locator('.hero__content').waitFor();
 assert.equal(await page.locator('.hero__content').evaluate(el=>getComputedStyle(el).animationName),'none');
 assert.equal(await page.locator('.hero__content').evaluate(el=>getComputedStyle(el).opacity),'1');
 assert.equal(await page.locator('.hero__curtain-wrap').isVisible(),false);
 if(width<=900){const burger=page.locator('.nav__burger');await burger.click();assert.equal(await burger.getAttribute('aria-expanded'),'true');await page.keyboard.press('Escape');assert.equal(await burger.getAttribute('aria-expanded'),'false');assert.equal(await burger.evaluate(el=>el===document.activeElement),true);assert.equal(await page.locator('.nav__mobile').evaluate(el=>el.inert),true);}
 await page.close();console.log(`PASS mobile usability ${width}x${height}`);
}
assert.deepEqual(errors,[]);
}finally{await browser.close();}

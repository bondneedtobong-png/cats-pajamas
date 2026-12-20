import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';
const root=path.resolve(process.argv[2] || 'dist');
const browser=await chromium.launch();
try {
 for(const width of [390,768,1366]){
  const page=await browser.newPage({viewport:{width,height:900}});
  page.setDefaultTimeout(3500);
  await page.clock.install();
  let fail=true, status='pending';
  await page.addInitScript(()=>{
   localStorage.setItem('cpjc_token','fixture');
   localStorage.setItem('cpjc_cookie_consent','declined');
   localStorage.setItem('cpjc_user',JSON.stringify({id:'fixture',role:'admin',name:'Смена'}));
  });
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/api/reservations'){
    const row={id:'1',date:'2026-12-12',timeFrom:'21:00',timeTo:'23:00',guestName:'Тестовый гость',guestPhone:'+7 000 000-00-00',guestsCount:3,tableId:'4',status,source:'web'};
    return route.fulfill(fail?{status:503,json:{}}:{json:{reservations:url.searchParams.has('source')?[]:[row]}});
   }
   if(url.pathname.startsWith('/api/')) return route.fulfill({json:{}});
   if(url.hostname!=='localhost')return route.abort();
   const file=path.resolve(root,url.pathname==='/admin'?'index.html':'.'+url.pathname);
   return file.startsWith(root+path.sep)?route.fulfill({path:file}):route.abort();
  });
  await page.goto('http://localhost/admin');
  const rows=page.locator('.adm-res-list tbody tr');
  await page.locator('.adm-stale').waitFor();
  assert.equal(await page.locator('.adm-empty').count(),0);
  fail=false;
  await page.locator('.adm-sync button').click();
  await rows.waitFor();
  assert.equal(await page.locator('.adm-counts dd').nth(1).innerText(),'1');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.ADMIN_SHOTS)await page.screenshot({path:path.join(process.env.ADMIN_SHOTS,'bookings-'+width+'.png')});
  fail=true;
  await page.clock.fastForward(16000);
  await page.locator('.adm-stale').waitFor();
  assert.equal(await rows.count(),1);
  status='confirmed'; fail=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await rows.getByText('Подтверждена').waitFor();
  assert.equal(await page.locator('.adm-stale').count(),0);
  await page.locator('.adm-filters select').first().selectOption('telegram_bot');
  await page.getByText('Нет броней по выбранным фильтрам').waitFor();
  assert.equal(await rows.count(),0);
  console.log('PASS',width);
  await page.close();
 }
} finally {await browser.close()}

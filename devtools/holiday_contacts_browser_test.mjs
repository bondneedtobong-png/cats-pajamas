import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.argv[2] || 'http://127.0.0.1:5173');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname));
const b = await chromium.launch();
try {
  for (const [instant, dates] of [
    ['2026-12-23T12:00:00Z', ['24 декабря', '31 декабря', '1 января']],
    ['2026-12-25T01:59:00Z', ['24 декабря', '31 декабря', '1 января']],
    ['2026-12-25T02:00:00Z', ['31 декабря', '1 января']],
    ['2027-01-01T02:00:00Z', ['1 января']],
    ['2027-01-02T02:00:00Z', []],
  ]) {
    const page = await b.newPage();
    await page.clock.setFixedTime(new Date(instant));
    await page.route('**/*', async r => {
      const u = new URL(r.request().url());
      if (u.origin !== base.origin) return r.abort();
      if (u.pathname.startsWith('/api/')) return r.fulfill({json:{members:[],events:[],reviews:[],menu:[],stories:{}}});
      return r.continue();
    });
    await page.goto(base.href);
    await page.locator('.contacts__hours').waitFor();
    const text = await page.locator('.contacts__hours').textContent();
    for(const d of ['24 декабря','31 декабря','1 января']) assert.equal(text.includes(d), dates.includes(d), instant+': '+d);
    if(dates.includes('1 января')) assert.match(text,/1 января — открываемся в 20:00/);
    if(dates.length) assert.equal(await page.locator('.contacts__holiday').count(),1);
    await page.close();
  }
  console.log('PASS homepage holiday notices expire in Samara service dates');
} finally { await b.close(); }

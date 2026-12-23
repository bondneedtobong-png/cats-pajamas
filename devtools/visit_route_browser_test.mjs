import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.argv[2] || 'http://127.0.0.1:5173');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'localhost only');
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addInitScript(() => localStorage.setItem('cpjc_cookie_consent', 'declined'));
  const requests = [], unexpected = [], errors = [];
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== base.origin) return route.abort('blockedbyclient');
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (req.method() === 'GET' && url.pathname === '/api/tables' && url.searchParams.has('dates')) {
      return route.fulfill({ json: { dates: { blockToday: true, blockTomorrow: false, blockedDates: [] } } });
    }
    if (req.method() === 'POST' && url.pathname === '/api/reservations') {
      requests.push(req.postDataJSON());
      if (requests.length === 1) return route.fulfill({ status: 503, json: { error: 'Тест: повторите отправку' } });
      return route.fulfill({ status: 200, json: { reservation: { id: 'fixture', status: 'pending' } } });
    }
    unexpected.push(req.method() + ' ' + url.pathname);
    return route.fulfill({ status: 403, json: { error: 'Unexpected fixture request' } });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2031-08-01T08:00:00Z'));
  await page.goto(new URL('/booking', base).href);
  await page.getByRole('heading', { name: 'На какой вечер вас записать?' }).waitFor();
  await page.locator('.visit-dates button').first().click();
  await page.locator('.visit-times button').first().click();
  await page.getByRole('spinbutton', { name: 'Гостей' }).fill('3');
  await page.getByRole('button', { name: 'Дальше' }).click();
  await page.getByRole('textbox', { name: 'Имя' }).fill('Тестовый гость');
  await page.getByRole('button', { name: 'Дальше' }).click();
  await page.getByRole('button', { name: 'Telegram' }).click();
  await page.getByRole('textbox', { name: 'Telegram' }).fill('@fixture_guest');
  await page.getByRole('button', { name: 'Дальше' }).click();
  await page.getByRole('textbox', { name: 'Пожелания' }).fill('Тестовая заявка');
  await page.getByRole('button', { name: 'Проверить заявку' }).click();
  await page.getByRole('heading', { name: 'Всё верно?' }).waitFor();
  assert.equal(requests.length, 0, 'draft review must not send');
  await page.getByRole('button', { name: 'Отправить заявку' }).click();
  await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').textContent(), /повторите отправку/i);
  await page.getByRole('button', { name: 'Отправить заявку' }).click();
  await page.getByRole('heading', { name: 'Заявка принята' }).waitFor();
  assert.match(await page.locator('form').textContent(), /ещё не подтверждение брони/);
  assert.equal(await page.getByRole('link', {name:'@cats_pajamas_club'}).getAttribute('href'), 'https://t.me/cats_pajamas_club');
  assert.equal(await page.getByRole('link', {name:'+7 (908) 418-00-09'}).getAttribute('href'), 'tel:+79084180009');
  assert.match(await page.locator('form').textContent(), /только после подтверждения сотрудником/);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], requests[0], 'a retry preserves the original id and exact request');
  const { date, timeFrom, requestId, ...rest } = requests[0];
  assert.equal(date, '2031-08-02');
  assert.match(timeFrom, /^\d\d:\d\d$/);
  assert.match(requestId, /^[a-f0-9]{32}$/);
  assert.deepEqual(rest, { action: 'request_visit', guestsCount: 3, guestName: 'Тестовый гость',
    channel: 'telegram', contact: '@fixture_guest', note: 'Тестовая заявка' });
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log('PASS current /booking visit flow: review, pending acknowledgement, retry identity, localhost fixtures only');
} finally {
  await browser.close();
}

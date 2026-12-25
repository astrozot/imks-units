// The almanac's Tonight list: instruments, More, clouds, dates, translation and taps.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const {chromium} = await import(path.join(process.env.PLAYWRIGHT, 'index.mjs'));
const root = fileURLToPath(new URL('../', import.meta.url));
const server = http.createServer((req, res) => {
  const file = path.join(root, new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch(process.env.CHROME ? {executablePath: process.env.CHROME} : {});
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, serviceWorkers: 'block'});
  await context.route('https://**', r => r.fulfill({contentType: 'application/json', body: '[]'}));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/coelum/`);
  await page.waitForSelector('.coelum-full');
  await page.evaluate(async () => {
    document.querySelector('#coelum').remove();
    const root = document.createElement('main'); root.id = 'coelum'; root.className = 'coelum-explorer'; document.body.append(root);
    const {mountCoelum} = await import('/js/coelumui.js');
    window.explorer = mountCoelum(root, {t: Date.parse('2026-12-25T21:00Z') / 1000, place: [45.5, 9.2, 120], label: 'Milan'}, t => new Date(t * 1000).toISOString(), {standalone: true, timeZone: () => 'Europe/Rome'});
  });
  const list = page.locator('[data-almanac-tonight]'), rows = page.locator('[data-tonight-name]');
  const names = () => rows.evaluateAll(all => all.map(e => e.dataset.tonightName));
  const settled = (before) => page.waitForFunction(b => { const now = document.querySelector('[data-almanac-tonight]').textContent; return now !== b && document.querySelector('[data-tonight-name]'); }, before);
  // a forecast of its own: clearing after 01:00
  await page.evaluate(() => {
    const from = Date.parse('2026-12-25T00:00Z') / 1000, time = Array.from({length: 72}, (_, i) => from + i * 3600);
    explorer.nightForecast = async () => ({time, cloud: time.map((_, i) => i === 24 ? 5 : 40)});
  });
  await page.click('[data-action="almanac"]');
  await rows.first().waitFor();
  assert.equal(await rows.count(), 8);
  assert.ok((await names()).includes('Jupiter'));
  assert.match(await page.locator('.almanac-tonight').textContent(), /2026-12-25 → 2026-12-26/);
  await page.waitForSelector('[data-tonight-clouds]:not([hidden])');
  assert.match(await page.locator('[data-tonight-clouds]').textContent(), /least near 01:00 \(5%\)/);
  if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT});
  let before = await list.textContent();
  await page.click('[data-tonight-aid="telescope"]');
  await settled(before);
  assert.equal(await page.locator('[data-tonight-aid="telescope"]').getAttribute('aria-pressed'), 'true');
  assert.match(await list.textContent(), /″ apart/);
  before = await list.textContent();
  await page.click('[data-tonight-more]');
  await settled(before);
  assert.ok(await rows.count() > 8);
  for (const width of [320, 390, 900]) {
    await page.setViewportSize({width, height: 844});
    assert.ok(await page.locator('[data-panel="almanac"]').evaluate(e => e.scrollWidth <= e.clientWidth), `fits ${width}px`);
    assert.ok(await page.locator('.almanac-tonight .coelum-seg').evaluate(e => e.getBoundingClientRect().right <= e.parentElement.getBoundingClientRect().right), `buttons fit ${width}px`);
  }
  if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', '-wide.png')});
  await page.setViewportSize({width: 390, height: 844});
  // a double star's name keeps its Greek letter; the tap goes to its time
  const m45 = page.locator('[data-tonight-name="M45"]'), time = Number(await m45.getAttribute('data-tonight-time'));
  await m45.click();
  assert.equal(await page.locator('[data-panel="almanac"]').isVisible(), false);
  assert.equal(await page.locator('.coelum-full').getAttribute('data-selected'), 'M45');
  assert.equal(await page.evaluate(() => explorer.time), time);
  // the card gives the same best time
  await page.evaluate(() => explorer.select('M45', {details: true}));
  await page.waitForSelector('[data-object-night] svg');
  const card = await page.locator('[data-object-night] dl').textContent();
  await page.click('[data-action="almanac"]');
  await rows.first().waitFor();
  assert.equal(await page.locator('[data-tonight-aid="telescope"]').getAttribute('aria-pressed'), 'true', 'the instrument is kept');
  if (await page.locator('[data-tonight-more]').count()) { before = await list.textContent(); await page.click('[data-tonight-more]'); await settled(before); }
  const range = /\d\d:\d\d–\d\d:\d\d/;
  assert.equal(range.exec(await m45.textContent())[0], range.exec(card)[0]);
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it', {persist: false}));
  before = await list.textContent();
  await page.click('[data-tonight-aid="eye"]');
  await settled(before);
  const italian = await page.locator('.almanac-tonight').textContent();
  assert.doesNotMatch(italian, /Tonight|night|highest|apart|magnitude|Moon|cluster|Ranked|Forecast|Naked/, italian);
  before = await list.textContent();
  await page.click('[data-almanac-step="1"]');
  await page.waitForFunction(() => document.querySelector('.almanac-tonight').textContent.includes('2026-12-26 → 2026-12-27') && document.querySelector('[data-tonight-name]'));
  assert.deepEqual(errors, []);
  console.log('Tonight list: instruments, More, clouds, widths, taps, the card’s times, translation and dates passed');
} finally { await browser?.close(); server.close(); }

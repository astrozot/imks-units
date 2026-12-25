// The selected object's night on its card: drawn, translated, following time.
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
  const night = page.locator('[data-object-night]'), mark = page.locator('[data-night-now]');
  const select = name => page.evaluate(name => explorer.select(name, {details: true}), name);
  await select('M42');
  await page.waitForSelector('[data-object-night] svg');
  assert.match(await night.textContent(), /2026-12-25 → 2026-12-26.*Transit.*Best time.*Moon at that time/s);
  const before = await mark.getAttribute('d'), chart = await page.locator('.coelum-night-chart').elementHandle();
  assert.match(before, /^M/);
  await page.evaluate(() => explorer.setTime(Date.parse('2026-12-26T01:00Z') / 1000));
  await page.waitForFunction(d => document.querySelector('[data-night-now]').getAttribute('d') !== d, before);
  assert.ok(await chart.evaluate(el => el.isConnected), 'past midnight, the same night stays');
  if (process.env.SCREENSHOT) { await night.scrollIntoViewIfNeeded(); await page.screenshot({path: process.env.SCREENSHOT}); }
  await page.evaluate(() => explorer.setTime(Date.parse('2026-12-26T12:00Z') / 1000));
  await page.waitForFunction(() => document.querySelector('[data-object-night]').textContent.includes('2026-12-26 → 2026-12-27'));
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it', {persist: false}));
  await select('Canopus');
  await page.waitForFunction(() => document.querySelector('[data-object-night]').textContent.includes('Sotto l’orizzonte tutta la notte'));
  await select('M42');
  await page.waitForSelector('.coelum-night-best');
  const italian = await night.textContent();
  assert.doesNotMatch(italian, /Best|Highest|Moon|Weather|night|away|illuminated/, italian);
  await page.evaluate(() => explorer.select(null));
  await page.waitForFunction(() => document.querySelector('[data-object-night]').hidden);
  assert.deepEqual(errors, []);
  console.log('Detail night on the card: chart, time mark, change of night and translation passed');
} finally { await browser?.close(); server.close(); }

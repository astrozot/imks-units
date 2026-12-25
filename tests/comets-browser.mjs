// Bright comets: shown by themselves in both views, the layer, search, card, Tonight, offline and translation.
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
  const comets = fs.readFileSync(path.join(root, 'tests/fixtures/comets.txt'), 'utf8'); let asked = 0, online = true;
  await context.route(/^https:/, r => !/CometEls/.test(r.request().url()) ? r.fulfill({contentType: 'application/json', body: '[]'}) : online ? (asked++, r.fulfill({contentType: 'text/plain', body: comets, headers: {'access-control-allow-origin': '*'}})) : r.abort());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.drawnTexts = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) { window.drawnTexts.push(String(text)); return fillText.call(this, text, ...rest); };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/coelum/`);
  await page.waitForSelector('.coelum-full');
  const mount = () => page.evaluate(async () => {
    document.querySelector('#coelum').remove();
    const root = document.createElement('main'); root.id = 'coelum'; root.className = 'coelum-explorer'; document.body.append(root);
    const {mountCoelum} = await import('/js/coelumui.js');
    window.explorer = mountCoelum(root, {t: Date.parse('2027-01-25T17:45Z') / 1000, place: [45.5, 9.2, 120], label: 'Milan'}, t => new Date(t * 1000).toISOString(), {standalone: true, timeZone: () => 'Europe/Rome'});
  });
  await mount();
  const settled = () => page.waitForTimeout(900), shot = async name => { if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', `-${name}.png`)}); };
  const labelled = async () => { await page.evaluate(() => { window.drawnTexts = []; explorer.setTime(explorer.time + 1); }); await settled(); return page.evaluate(() => [...window.drawnTexts, ...[...document.querySelectorAll('.coelum-full text')].map(e => e.textContent)].some(x => x.includes('2P/Encke'))); };
  await settled();
  assert.equal(asked, 1, 'the file is fetched once');
  assert.ok(await labelled(), 'Encke on the whole chart, nothing asked');
  await shot('chart');
  // the layer hides it, and the search says why
  await page.click('[data-action="layers"]');
  const toggle = page.locator('[data-toggle-layer="comets"]');
  await toggle.scrollIntoViewIfNeeded();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  await toggle.click();
  assert.equal(await labelled(), false);
  const input = page.locator('.coelum-search input');
  await input.fill('Encke');
  const option = page.locator('[role="option"]').filter({hasText: 'Encke'}).first();
  await option.waitFor();
  assert.match(await option.getAttribute('aria-label'), /Bright comets layer is off/);
  await input.fill('');
  if (!await toggle.isVisible()) await page.click('[data-action="layers"]');
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  assert.ok(await labelled());
  // its settings: what is bright now, and the age of the orbits
  await toggle.scrollIntoViewIfNeeded();
  const b = await toggle.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up();
  await page.waitForSelector('[data-comets-now]:visible');
  assert.match(await page.locator('[data-comets-now]').textContent(), /^At this date: 2P\/Encke \(6\.\d\)\.$/);
  assert.match(await page.locator('[data-comets-note]').textContent(), /^Orbits from the Minor Planet Center, \d{4}-/);
  await shot('settings');
  await page.keyboard.press('Escape');
  // the sky view, close up, and the card
  await page.evaluate(() => explorer.focus('2P/Encke', {mode: 'sky', fit: true, field: 25}));
  await settled(); await settled();
  await page.evaluate(() => document.querySelector('[data-action="deselect"]').click());
  assert.ok(await labelled(), 'in the sky view');
  await shot('sky');
  await input.fill('Encke'); await option.waitFor(); await input.press('Enter');
  await page.waitForFunction(() => document.querySelector('.coelum-detail').textContent.includes('about 6'));
  await shot('card');
  await page.evaluate(() => document.querySelector('[data-action="deselect"]').click());
  // Tonight, with binoculars
  await page.click('[data-action="almanac"]');
  await page.click('[data-tonight-aid="binoculars"]');
  const row = page.locator('[data-tonight-name="2P/Encke"]');
  await row.waitFor({timeout: 60000});
  assert.match(await row.textContent(), /magnitude about \d\.\d/);
  await row.scrollIntoViewIfNeeded();
  await shot('tonight');
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it', {persist: false}));
  await settled();
  assert.match(await page.locator('[data-tonight-name="2P/Encke"]').textContent(), /magnitudine circa/);
  // offline after a reload: the file kept
  online = false;
  await page.reload();
  await page.waitForSelector('.coelum-full');
  await mount(); await page.click('[data-view="chart"]'); await settled();
  assert.ok(await labelled(), 'offline, from the file kept');
  assert.equal(asked, 1);
  assert.deepEqual(errors, []);
  console.log('Bright comets: chart, layer, search, settings, sky, card, Tonight, translation and offline passed');
} finally { await browser?.close(); server.close(); }

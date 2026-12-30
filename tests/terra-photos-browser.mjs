// Photos on their own in the browser: added in My places and in a place's panel, put on
// the map by hand, moved, shown by month, kept without a trip. Every other site is blocked.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { exifBlock, withExif } from '../js/photometa.js';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer(async (req, res) => {
  try {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + '/')) throw new Error('Invalid path');
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
    res.setHeader('content-type', ({ '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' })[path.extname(file)] || 'application/octet-stream');
    res.end(await fs.readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`, base = `${origin}/terra/`, shot = process.env.TERRA_PHOTOS_SCREENSHOT;
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Rome' });
  await context.route('**/*', route => { const url = route.request().url(); return url.startsWith(origin) || url.startsWith('blob:') ? route.continue() : route.abort(); });
  // One trip, on 14 August 2026, 8:00–9:00 in Italy.
  const T = Date.UTC(2026, 7, 14, 6), MIN = 60000, DAY = 1440;
  const log = [0, 20, 40, 60].map((m, i) => [T + m * MIN, 10.86 + i * .012, 45.87, 8, T, 0]);
  await context.addInitScript(log => { if (!localStorage.getItem('terra:log')) { localStorage.setItem('terra:log', JSON.stringify(log)); localStorage.setItem('imks.terra.language', 'en'); localStorage.setItem('terra:camera', JSON.stringify({ center: [10.9, 45.9], zoom: 12, bearing: 0, pitch: 0 })); } }, log);
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message));
  const ready = async () => { await page.goto(base); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled); };
  const text = selector => page.textContent(selector), said = pattern => page.waitForFunction(p => new RegExp(p).test(document.querySelector('#notice').textContent), pattern);
  const records = () => page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('terra-photos', 1); r.onsuccess = () => { const q = r.result.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => resolve(q.result.map(({ thumb, ...p }) => p)); }; }));
  const count = (selector, n) => page.waitForFunction(([s, n]) => document.querySelectorAll(s).length === n, [selector, n]);
  const marks = n => count('.trip-photo-mark', n);
  const list = async () => { await page.click('#open-places'); await page.click('#places-filter [data-filter="photos"]'); };
  const picture = name => ({ name, mimeType: 'image/jpeg' });
  await ready();
  const plain = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const g = c.getContext('2d'); g.fillStyle = '#4f8fd0'; g.fillRect(0, 0, 1600, 700); g.fillStyle = '#5b7d4a'; g.fillRect(0, 700, 1600, 500); return c.toDataURL('image/jpeg', .8).split(',')[1]; }), 'base64');
  let n = 0;
  const photo = (minute, gps = null) => { const ms = T + minute * MIN; return { ...picture(`IMG_${++n}.jpg`), buffer: Buffer.from(withExif(plain, exifBlock({ taken: { ms, local: new Date(ms + 120 * MIN).toISOString().slice(0, 19), offset: 120 }, focal35: 26, ...(gps ? { lat: gps[0], lon: gps[1] } : {}) }))) }; };

  // In My places: one with its position, one from the trip's log, one without a position, one without anything.
  await list(); assert.ok(await page.locator('#photos-empty').isVisible()); assert.ok(await page.locator('#places-saved').isHidden());
  const first = photo(-30 * DAY, [45.91, 10.89]);
  await page.setInputFiles('#photos-file', [first, photo(30), photo(5 * DAY), { ...picture('chat.jpg'), buffer: plain }]);
  await page.waitForSelector('#photo-place-sheet:not([hidden])'); assert.equal(await text('#photo-place-title'), '2 photos without a position');
  assert.equal(await text('#photo-aim span'), '2');
  // Its tip is over the middle of the map left visible, at the centre's coordinates.
  await page.waitForFunction(() => { const a = document.querySelector('#photo-aim').getBoundingClientRect(), s = document.querySelector('#photo-place-sheet').getBoundingClientRect(); return Math.abs(a.left - innerWidth / 2) < 1 && a.top > 100 && a.top < s.top; });
  if (shot) { await page.waitForTimeout(400); await page.screenshot({ path: `${shot}-place.png` }); }
  // A tap moves the map there, and opens nothing.
  await page.touchscreen.tap(120, 250); await page.waitForTimeout(500); assert.ok(await page.locator('#photo-place-sheet').isVisible()); assert.ok(await page.locator('#point-sheet').isHidden());
  await page.click('#photo-place-here'); await said('^4 photos added$'); assert.ok(await page.locator('#photo-place-sheet').isHidden());
  let kept = await records(); assert.equal(kept.length, 4); assert.ok(kept.every(p => p.kept));
  const by = name => kept.find(p => p.name === name), hand = by('IMG_3.jpg').at;
  assert.deepEqual(by('chat.jpg').at, hand); assert.equal(by('chat.jpg').time, null); assert.ok(hand[1] < 10.9 && Math.abs(hand[0] - 45.9) < .1, String(hand));
  assert.ok(Math.abs(by('IMG_2.jpg').near[1] - 10.878) < 1e-3); assert.equal(by('IMG_1.jpg').at, undefined);

  // By month, those without a date last; the same again is not added twice.
  await list(); assert.deepEqual(await page.locator('#photos-grid h3').allTextContents(), ['August 2026', 'July 2026', 'Without a date']); await count('#photos-grid button', 4);
  await page.setInputFiles('#photos-file', [first]); await said('^No photo added · 1 already here$');
  if (shot) await page.screenshot({ path: `${shot}-list.png` });
  // Cancelled: left out.
  await page.setInputFiles('#photos-file', [photo(6 * DAY)]); await page.waitForSelector('#photo-place-sheet:not([hidden])'); assert.equal(await text('#photo-place-title'), '1 photo without a position'); await page.click('#photo-place-cancel'); await said('^No photo added · 1 without a position$'); assert.equal((await records()).length, 4);

  // The switch: hidden, but for the one looked for.
  await list(); await page.waitForFunction(() => document.querySelectorAll('.trip-photo-mark').length > 0);
  // (Those on their own and those taken during trips each have theirs.)
  const zoom = z => page.evaluate(async z => { const { map } = await import('/terra/app.js'); map.jumpTo({ zoom: z }); }, z);
  await zoom(11);
  await page.click('#photos-map'); await marks(1); await page.click('#photos-map'); await page.click('#trip-photos-map'); await page.waitForFunction(() => document.querySelectorAll('.trip-photo-mark').length > 0); await page.click('#photos-map'); await marks(0); await zoom(13);
  await page.locator('#photos-grid button').nth(2).click(); assert.equal(await text('#photo-view-count'), '3 / 4'); await page.click('#photo-view-map'); await marks(1);
  await page.click('#photos-map'); await page.locator('#photos-grid button').last().click(); assert.equal(await text('#photo-view-time'), 'Without a date');
  if (shot) await page.screenshot({ path: `${shot}-view.png` });
  // Outlined: where it was put is offered.
  await page.click('#photo-view-outline'); await page.waitForFunction(() => !document.querySelector('.photo-sheet').hidden); assert.match(await text('.photo-sheet'), /Where it is on the map/); await page.click('.photo-sheet [data-act=cancel]'); await page.waitForFunction(() => document.querySelector('#photo-view').open);

  // Moved, and back.
  await page.click('#photo-view-move'); assert.equal(await text('#photo-place-title'), 'Move the photo'); await page.waitForTimeout(300); await page.touchscreen.tap(300, 200); await page.waitForTimeout(500); await page.click('#photo-place-here'); await said('^Photo moved');
  const at = async () => (await records()).find(p => p.name === 'chat.jpg').at, moved = await at(); assert.ok(moved[1] > hand[1] + 1e-4 && moved[0] > hand[0], `${hand} → ${moved}`);
  await page.click('#notice button'); for (const until = Date.now() + 5000; JSON.stringify(await at()) !== JSON.stringify(hand);) { assert.ok(Date.now() < until, 'Undone'); await page.waitForTimeout(50); }

  // At a place, not saved: there, whatever the photo says; and shown in its panel.
  await page.click('#center-readout'); await page.waitForSelector('#point-sheet:not([hidden])');
  const before = await page.locator('#point-photo-strip button').count();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#point-photo-add')]); await chooser.setFiles([photo(-60 * DAY, [44, 9])]);
  await said('^1 photo added$'); await count('#point-photo-strip button', before + 1); assert.ok(await page.locator('#point-sheet').isVisible());
  if (shot) await page.screenshot({ path: `${shot}-point.png` });
  await page.click('#point-marker'); assert.ok(await page.locator('#point-photos').isHidden()); await page.click('#place-cancel');

  // The panels fit in every language.
  for (const language of ['en', 'it', 'fr', 'de', 'es']) {
    await page.evaluate(async language => { (await import('/js/i18n.js')).setLanguage(language); await new Promise(r => setTimeout(r, 200)); document.querySelector('#point-photo-strip button').click(); await new Promise(r => setTimeout(r, 150)); }, language);
    const wide = await page.evaluate(() => { const a = document.querySelector('.photo-view-actions'); return [...a.children].filter(c => c.offsetWidth).map(c => [c.scrollWidth - c.clientWidth, c.scrollHeight - c.clientHeight]); });
    assert.ok(wide.every(([w, h]) => w <= 0 && h <= 0), `${language}: ${JSON.stringify(wide)}`); await page.click('#photo-view-close');
  }
  await page.click('#point-sheet [data-close]');
  for (const language of ['en', 'it', 'fr', 'de', 'es']) {
    await page.evaluate(async language => { (await import('/js/i18n.js')).setLanguage(language); await new Promise(r => setTimeout(r, 200)); }, language);
    await list(); const [body, head] = await page.evaluate(() => ['.sheet-body', '.sheet-head'].map(s => { const e = document.querySelector(`#places-sheet ${s}`); return e.scrollWidth - e.clientWidth; }));
    assert.ok(body <= 0 && head <= 0, `${language}: ${body}, ${head}`); if (shot && language === 'de') await page.screenshot({ path: `${shot}-de.png` });
    await page.click('#places-sheet [data-close]');
  }
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('en'));

  // The one of the trip is with it too.
  await page.click('#open-track'); await page.waitForFunction(() => /1 photo/.test(document.querySelector('#log-list').textContent));
  // Removing the trip asks about its photos (another, only the trip's, is added first).
  await page.locator('#log-list .log-trip').first().click(); await page.waitForSelector('#trip-photos:not([hidden])'); await page.setInputFiles('#trip-photo-file', [photo(10)]); await said('^1 photo added$'); await page.click('#route-sheet [data-close]');
  const openLog = async () => { await page.click('#open-track'); await page.waitForSelector('#log-list .log-remove'); }, answer = i => page.locator('.log-ask button').nth(i).click(), gone = () => page.waitForFunction(() => !document.querySelector('#log-list .log-remove'));
  await openLog(); await page.click('.log-remove'); assert.equal(await text('.log-ask p'), 'Remove only the trip, or its 2 photos too?');
  for (const language of ['it', 'fr', 'de', 'es', 'en']) { await page.evaluate(async language => { (await import('/js/i18n.js')).setLanguage(language); await new Promise(r => setTimeout(r, 200)); }, language); assert.ok(await page.evaluate(() => { const e = document.querySelector('.log-ask'); return e.scrollWidth <= e.clientWidth && e.offsetWidth <= innerWidth; }), language); if (shot && language === 'de') await page.screenshot({ path: `${shot}-ask.png` }); }
  await answer(0); await count('.log-ask', 0); assert.equal(await page.locator('.log-remove').count(), 1);
  // Both, undone; both again would delete them at the next start.
  await page.click('.log-remove'); await answer(2); await said('^Trip and photos removed'); await gone(); assert.equal((await records()).filter(p => p.gone).length, 2);
  await page.click('#notice button'); await page.waitForFunction(() => /2 photos/.test(document.querySelector('#log-list').textContent)); assert.equal((await records()).filter(p => p.gone).length, 0);
  // Only the trip: the photos stay, where they were, also after a restart.
  await page.click('.log-remove'); await answer(1); await said('^Trip removed, photos kept'); await gone();
  const alone = (await records()).find(p => p.time === T + 10 * MIN); assert.ok(alone.kept && Math.abs(alone.near[1] - 10.866) < 1e-3, JSON.stringify(alone));
  await page.click('#notice button'); await page.waitForFunction(() => /2 photos/.test(document.querySelector('#log-list').textContent)); assert.equal((await records()).find(p => p.time === T + 10 * MIN).kept, false);
  await page.click('.log-remove'); await answer(1); await gone(); await ready(); await page.waitForTimeout(500); assert.equal((await records()).length, 6);
  // With its photos: they are deleted at the next start.
  await page.evaluate(log => localStorage.setItem('terra:log', JSON.stringify(log)), log); await ready(); await openLog(); await page.click('.log-remove'); await answer(2); await gone(); assert.equal((await records()).length, 6);
  await ready(); for (const until = Date.now() + 5000; (await records()).length > 4;) { assert.ok(Date.now() < until, 'Deleted'); await page.waitForTimeout(100); } assert.equal((await records()).length, 4);
  await list(); await count('#photos-grid button', 4); await page.locator('#photos-grid button').first().click(); await page.click('#photo-view-remove'); await page.click('#photo-view-remove'); await count('#photos-grid button', 3); await page.click('#photo-view-close');
  assert.deepEqual(errors, []);
} finally { await browser.close(); server.close(); }
console.log('Terra photos on their own in the browser: added, placed by hand, listed, moved, at a place and kept without a trip passed.');

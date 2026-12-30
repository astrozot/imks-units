// Photos of a recorded trip in the browser: several picked at once, those of the
// trip kept, on the strip and the map, opened, kept after a reload, outlined and
// removed. Every other site is blocked, so the track is straight between points.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { exifBlock, withExif, readPhotoMeta } from '../js/photometa.js';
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
const origin = `http://127.0.0.1:${server.address().port}`, base = `${origin}/terra/`, shot = process.env.TERRA_TRIP_PHOTOS_SCREENSHOT;
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Rome' });
  await context.route('**/*', route => { const url = route.request().url(); return url.startsWith(origin) || url.startsWith('blob:') ? route.continue() : route.abort(); });
  // Two trips on 14 August 2026, 8:00–10:00 and 14:00–15:00 in Italy; about 1 km every 20 minutes.
  const T = Date.UTC(2026, 7, 14, 6), MIN = 60000;
  const log = [0, 20, 40, 60, 80, 100, 120].map((m, i) => [T + m * MIN, 10.86 + i * .012, 45.87 + (i % 2) * .004, 8, T, 0]).concat([360, 380, 400, 420].map((m, i) => [T + m * MIN, 10.95 + i * .01, 45.9, 8, T + 360 * MIN, 0]));
  await context.addInitScript(log => { if (!localStorage.getItem('terra:log')) { localStorage.setItem('terra:log', JSON.stringify(log)); localStorage.setItem('imks.terra.language', 'en'); } }, log);
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message));
  const ready = async () => { await page.goto(base); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled); };
  const text = selector => page.textContent(selector), said = pattern => page.waitForFunction(p => new RegExp(p).test(document.querySelector('#notice').textContent), pattern);
  const strip = () => page.locator('#trip-photo-strip button').count();
  const openTrip = async i => { await page.click('#open-track'); await page.locator('#log-list .log-trip').nth(i).click(); await page.waitForFunction(() => !document.querySelector('#trip-photos').hidden); };
  await ready();
  // A picture 2400 × 1800, with EXIF as a phone writes it.
  const plain = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 2400; c.height = 1800; const g = c.getContext('2d'), s = g.createLinearGradient(0, 0, 0, 1800); s.addColorStop(0, '#4f8fd0'); s.addColorStop(.6, '#dbe9f2'); s.addColorStop(.61, '#5b7d4a'); s.addColorStop(1, '#2f4a2a'); g.fillStyle = s; g.fillRect(0, 0, 2400, 1800); return c.toDataURL('image/jpeg', .8).split(',')[1]; }), 'base64');
  let n = 0;
  const photo = (minute, gps = null, zone = true) => {
    const ms = T + minute * MIN, local = new Date(ms + 120 * MIN).toISOString().slice(0, 19);
    return { name: `IMG_${++n}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(withExif(plain, exifBlock({ taken: { ms, local, offset: zone ? 120 : null }, focal35: 26, ...(gps ? { lat: gps[0], lon: gps[1] } : {}) }))) };
  };
  const pick = files => page.setInputFiles('#trip-photo-file', files);
  assert.ok(await page.locator('#trip-photos').isHidden());
  await openTrip(1);
  assert.equal(await strip(), 0); assert.ok(await page.locator('#trip-photo-hint').isVisible());

  // Picked out of order: three of this trip, one of the other, one timeless, one not a picture.
  const mine = [photo(110, [45.8745, 10.925]), photo(10), photo(50, null, false)];
  await pick([...mine, photo(380), { name: 'chat.jpg', mimeType: 'image/jpeg', buffer: plain }, { ...photo(70), buffer: withBroken(photo(70).buffer) }]);
  await said('^3 photos added · 1 not taken during this trip · 1 without the time · 1 could not be opened$');
  assert.deepEqual(await page.locator('#trip-photo-strip small').allTextContents(), ['08:10 AM', '08:50 AM', '09:50 AM']);
  assert.ok(await page.locator('#trip-photo-hint').isHidden());
  // The same ones again.
  await pick([mine[1]]); await said('^No photo added · 1 already here$'); assert.equal(await strip(), 3);
  // On the map: all three, the first halfway between the first two points, the last where it says.
  await page.waitForFunction(() => document.querySelectorAll('.trip-photo-mark').length > 0);
  if (shot) await page.screenshot({ path: `${shot}-sheet.png` });

  // One at a time.
  await page.locator('#trip-photo-strip button').first().click(); await page.waitForFunction(() => document.querySelector('#photo-view').open && document.querySelector('#photo-view-image').naturalWidth === 1000);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'photo-view', 'no button is selected');
  assert.equal(await text('#photo-view-time'), 'Fri, Aug 14, 08:10 AM'); assert.equal(await text('#photo-view-count'), '1 / 3'); assert.ok(await page.locator('#photo-view-prev').isDisabled());
  if (shot) await page.screenshot({ path: `${shot}-view.png` });
  // Share, where nothing can be shared: a download of the picture as shown.
  { const [file] = await Promise.all([page.waitForEvent('download'), page.click('#photo-view-share')]); assert.match(file.suggestedFilename(), /^terra-2026-08-14-06-10\.jpg$/); await page.waitForFunction(() => { const r = document.querySelector('#photo-view-said').getBoundingClientRect(); return r.width > 50 && r.left >= 0 && r.right <= innerWidth; }); assert.equal(await text('#photo-view-said'), 'Image saved in your downloads'); if (shot) await page.screenshot({ path: `${shot}-shared.png` }); }
  await page.click('#photo-view-next'); assert.equal(await text('#photo-view-count'), '2 / 3'); await page.keyboard.press('ArrowRight'); assert.equal(await text('#photo-view-count'), '3 / 3');
  // The keys still work at the end, where Next is off; Escape closes the photo, not the sheet beneath.
  await page.waitForTimeout(200); await page.keyboard.press('ArrowLeft'); assert.equal(await text('#photo-view-count'), '2 / 3'); await page.click('#photo-view-next'); await page.waitForTimeout(200);
  await page.keyboard.press('Escape'); assert.ok(!await page.evaluate(() => document.querySelector('#photo-view').open)); assert.ok(await page.locator('#route-sheet').isVisible());
  await page.locator('#trip-photo-strip button').nth(2).click(); await page.click('#photo-view-map');
  await page.waitForFunction(() => { const [lat, lon] = [45.8745, 10.925], c = JSON.parse(localStorage.getItem('terra:camera')); return c.zoom >= 15 && Math.abs(c.center[0] - lon) < .02 && Math.abs(c.center[1] - lat) < .02; });
  const mark = await page.evaluate(() => { const s = document.querySelector('#route-sheet').getBoundingClientRect(); return [...document.querySelectorAll('.trip-photo-mark')].map(m => m.getBoundingClientRect()).some(r => r.left > 0 && r.right < innerWidth && r.top > 0 && r.bottom < s.top); });
  assert.ok(mark, 'The photo is on the map above the sheet');

  // The copy keeps its time, place and lens.
  const kept = Buffer.from(await page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('terra-photos', 1); r.onsuccess = () => { const q = r.result.transaction('images').objectStore('images').getAll(); q.onsuccess = async () => resolve([...new Uint8Array(await q.result.at(-1).arrayBuffer())]); }; }))), meta = readPhotoMeta(kept);
  assert.equal(meta.taken.ms, T + 110 * MIN); assert.ok(Math.abs(meta.gps.lat - 45.8745) < 1e-5); assert.equal(meta.focal35, 26); assert.equal(meta.width, 1000);

  // Kept after a reload; counted in the list of trips; the other trip has none.
  await ready(); await page.click('#open-track'); await page.waitForFunction(() => /3 photos/.test(document.querySelector('#log-list').textContent)); assert.ok(!/photo/.test(await page.locator('#log-list li').first().textContent()));
  await page.click('#log-sheet [data-close]'); await openTrip(1); await page.waitForFunction(() => document.querySelectorAll('#trip-photo-strip button').length === 3);
  // Editing: only the track's own points on the map.
  await page.click('#route-edit'); await page.waitForFunction(() => !document.querySelector('.trip-photo-mark')); await page.click('#route-edit'); await page.waitForFunction(() => document.querySelector('.trip-photo-mark'));
  // Removed, with a second tap.
  await page.locator('#trip-photo-strip button').first().click(); await page.click('#photo-view-remove'); assert.equal(await strip(), 3); await page.click('#photo-view-remove'); await page.waitForFunction(() => document.querySelectorAll('#trip-photo-strip button').length === 2); assert.equal(await text('#photo-view-count'), '1 / 2');
  // The skyline on it: the panorama's photo mode knows where and when.
  await page.click('#photo-view-next'); await page.click('#photo-view-outline'); await page.waitForFunction(() => !document.querySelector('.photo-sheet').hidden); assert.match(await text('.photo-sheet'), /Where the photo says.*45\.87450, 10\.92500/); await page.click('.photo-sheet [data-act=cancel]');
  // Closed: back at the photo, still without an outline.
  await page.waitForFunction(() => document.querySelector('#photo-view').open); assert.equal(await text('#photo-view-count'), '2 / 2'); assert.equal(await page.getAttribute('#photo-view-outline', 'aria-pressed'), 'false'); assert.ok(await page.locator('#photo-view-adjust').isHidden());
  // Closer (by the wheel); a double tap fits it again.
  const main = () => page.evaluate(() => { const m = document.querySelector('#photo-view-main'), r = document.querySelector('#photo-view-image').getBoundingClientRect(); return { ...m.dataset, width: Math.round(r.width), height: Math.round(r.height), screen: [innerWidth, innerHeight] }; });
  await page.waitForFunction(() => document.querySelector('#photo-view-image').naturalWidth === 1000); await page.waitForTimeout(100); const fit = await main();
  await page.evaluate(() => document.querySelector('#photo-view-main').dispatchEvent(new WheelEvent('wheel', { deltaY: -700, clientX: 150, clientY: 350, bubbles: true, cancelable: true }))); await page.waitForFunction(() => Number(document.querySelector('#photo-view-main').dataset.zoom) > 1.5);
  await page.mouse.click(150, 350); await page.mouse.click(150, 350); await page.waitForFunction(() => document.querySelector('#photo-view-main').dataset.zoom === '1.00'); assert.deepEqual(await main(), fit);
  // Over the whole screen, a landscape photo is turned; Escape goes back to the photo.
  await page.click('#photo-view-full'); await page.waitForFunction(() => document.querySelector('#photo-view-main').dataset.turned === 'true'); await page.waitForTimeout(100); const whole = await main();
  assert.ok(whole.height > fit.width * 1.3 && whole.height > whole.width, JSON.stringify([fit, whole])); assert.ok(await page.locator('.photo-view-actions').isHidden());
  if (shot) await page.screenshot({ path: `${shot}-full.png` });
  await page.keyboard.press('Escape'); await page.waitForFunction(() => document.querySelector('#photo-view-main').dataset.turned === 'false'); assert.ok(await page.evaluate(() => document.querySelector('#photo-view').open)); await page.click('#photo-view-close');
  // The panel and the photo fit in every language.
  await page.evaluate(() => document.querySelector('#route-sheet').hidden && document.querySelector('#open-route').click());
  for (const language of ['en', 'it', 'fr', 'de', 'es']) {
    await page.evaluate(async language => { (await import('/js/i18n.js')).setLanguage(language); await new Promise(r => setTimeout(r, 200)); document.querySelector('#trip-photo-strip button').click(); await new Promise(r => setTimeout(r, 150)); }, language);
    const wide = await page.evaluate(() => { const a = document.querySelector('.photo-view-actions'), b = document.querySelector('#route-sheet .sheet-body'); return [Math.max(a.scrollWidth - a.clientWidth, ...[...a.children].filter(c => !c.hidden).map(c => Math.max(c.scrollWidth - c.clientWidth, c.scrollHeight - c.clientHeight))), b.scrollWidth - b.clientWidth, document.querySelector('#trip-photo-add').textContent]; });
    assert.ok(wide[0] <= 0 && wide[1] <= 0, `${language}: ${wide}`);
    const head = await page.evaluate(() => { const parts = [...document.querySelector('#photo-view-share').parentElement.children].filter(c => c.offsetWidth).map(c => c.getBoundingClientRect()).sort((a, b) => a.left - b.left); return parts.every((r, i) => r.left >= 0 && r.right <= innerWidth && (!i || r.left >= parts[i - 1].right - 1)); });
    assert.ok(head, `${language}: the head fits`); if (shot && language === 'de') await page.screenshot({ path: `${shot}-de.png` });
    await page.click('#photo-view-close');
  }
  // The link to the original; a video leaves its central frame.
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('en'));
  await page.locator('#trip-photo-strip button').first().click(); assert.match(await page.getAttribute('#photo-view-google', 'href'), /^https:\/\/photos\.google\.com\/search\/%22IMG_\d+\.jpg%22$/); assert.ok(await page.locator('#photo-view-google').isVisible());
  // Apple's Photos, on its devices: the shortcut offered first, then used at once.
  if (await page.evaluate(() => /Macintosh|iPhone/.test(navigator.userAgent))) {
    await page.evaluate(() => { window.ran = []; document.addEventListener('click', e => { const a = e.target.closest('a[href^="shortcuts:"]'); if (a && !e.defaultPrevented) { window.ran.push(a.href); e.preventDefault(); } }); });
    const ran = () => page.evaluate(() => window.ran.length);
    await page.click('#photo-view-apple'); assert.equal(await ran(), 0); assert.ok(await page.locator('#photo-view-original').isVisible()); assert.match(await page.getAttribute('#photo-view-get', 'href'), /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/);
    await page.evaluate(async () => { (await import('/js/i18n.js')).setLanguage('it'); await new Promise(r => setTimeout(r, 200)); }); if (shot) await page.screenshot({ path: `${shot}-apple.png` });
    await page.click('#photo-view-original'); assert.equal(await ran(), 1); assert.ok(await page.locator('#photo-view-original').isHidden()); assert.ok(await page.locator('#photo-view-get').isVisible());
    await page.click('#photo-view-apple'); assert.equal(await ran(), 2); const sent = JSON.parse(new URL(await page.evaluate(() => window.ran[1])).searchParams.get('text')); assert.match(sent.name, /^IMG_\d+$/); assert.equal(sent.missing, `Not found in Photos: ${sent.name}`); assert.ok(!sent.video && !sent.safari);
    await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('en'));
  } else console.log('(not an Apple device: the shortcut was not tested)');
  await page.click('#photo-view-close');
  const film = await page.evaluate(async () => {
    const type = 'video/mp4;codecs=vp9'; if (!MediaRecorder.isTypeSupported(type)) return null;
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d'), r = new MediaRecorder(c.captureStream(20), { mimeType: type }), parts = [];
    r.ondataavailable = e => parts.push(e.data); const over = new Promise(done => { r.onstop = done; }); r.start();
    for (let i = 0; i < 20; i++) { g.fillStyle = `hsl(${i * 9} 80% 50%)`; g.fillRect(0, 0, 1280, 720); await new Promise(done => setTimeout(done, 50)); }
    r.stop(); await over; return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
  });
  if (!film) console.log('(no MP4 recorder here: the video was not tested)');
  else {
    const bytes = Buffer.from(film), mvhd = bytes.indexOf('mvhd') + 4, seconds = (T + 30 * MIN) / 1000 + 2082844800;
    if (bytes[mvhd] === 1) bytes.writeBigUInt64BE(BigInt(seconds), mvhd + 4); else bytes.writeUInt32BE(seconds, mvhd + 4);
    const before = await strip(); await pick([{ name: 'PXL_20260814_063000000.mp4', mimeType: 'video/mp4', buffer: bytes }]); await said('^1 photo added$');
    assert.equal(await strip(), before + 1); assert.equal(await page.locator('#trip-photo-strip .video small').textContent(), '08:30 AM');
    await page.locator('#trip-photo-strip .video').click(); await page.waitForFunction(() => document.querySelector('#photo-view-image').naturalWidth === 1000);
    if (shot) await page.screenshot({ path: `${shot}-video.png` });
    await page.click('#photo-view-remove'); await page.click('#photo-view-remove'); await page.waitForFunction(n => document.querySelectorAll('#trip-photo-strip button').length === n, before); await page.click('#photo-view-close');
  }
  // The trip removed: its photos go at the next start, not before (Undo).
  await page.evaluate(() => { const list = JSON.parse(localStorage.getItem('terra:log')); localStorage.setItem('terra:log', JSON.stringify(list.slice(7))); });
  const left = () => page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('terra-photos', 1); r.onsuccess = () => { const s = r.result.transaction(['photos', 'images']), a = s.objectStore('photos').count(), b = s.objectStore('images').count(); s.oncomplete = () => resolve([a.result, b.result]); }; }));
  assert.deepEqual(await left(), [2, 2]); await ready(); for (const until = Date.now() + 5000; (await left())[0];) { assert.ok(Date.now() < until, 'Pruned'); await page.waitForTimeout(100); } assert.deepEqual(await left(), [0, 0]);
  assert.deepEqual(errors, []);
} finally { await browser.close(); server.close(); }
// The metadata without the picture.
function withBroken(buffer) { return Buffer.from(buffer.subarray(0, 700)); }
console.log('Terra trip photos in the browser: picked, sorted out, shown, reloaded, outlined, removed and pruned passed.');

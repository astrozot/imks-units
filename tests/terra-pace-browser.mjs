// The learned pace in the browser, on a synthetic slope (1000 m at 45.90° N rising
// north to 2600 m at 46.00°): two winter hikes with snow above 1800 m, one with
// slower friends, one by bike. Learned, a trip left out, its snow corrected, and
// used on a planned route with snow. Every site is answered here or blocked.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fixesKey } from '../terra/position-log.js';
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
const RAD = Math.PI / 180;
const heightAt = lat => 1000 + Math.max(-1000, Math.min(3000, (lat - 45.9) * 16000));
// Terrarium PNG tiles (512 px), encoded here.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xFFFFFFFF; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const chunk = (type, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data]))); return Buffer.concat([head, data, tail]); };
const tileCache = new Map();
function tile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const n = 512, raw = Buffer.alloc(n * (1 + n * 3));
  for (let j = 0; j < n; j++) {
    raw[j * (1 + n * 3)] = 0;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + .5) / n) / 2 ** z))) / RAD;
    for (let i = 0; i < n; i++) {
      const lon = (x + (i + .5) / n) / 2 ** z * 360 - 180, v = heightAt(lat, lon) + 32768, o = j * (1 + n * 3) + 1 + i * 3;
      raw[o] = Math.floor(v / 256); raw[o + 1] = Math.floor(v) % 256; raw[o + 2] = Math.floor((v % 1) * 256);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 2;
  const png = Buffer.concat([Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
  tileCache.set(key, png);
  return png;
}

const origin = `http://127.0.0.1:${server.address().port}`, base = `${origin}/terra/`, shot = process.env.TERRA_PACE_SCREENSHOT;
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
// Straight north from 45.90 to 46.00 in ten-minute fixes: `low` and `high` km/h below and above 1800 m.
const MIN = 60000, hike = (start, low, high) => {
  const fixes = []; let lat = 45.9, time = start;
  for (; lat < 46; time += 10 * MIN) { fixes.push([time, 10.86, +lat.toFixed(6), 8, start, 0]); lat += (heightAt(lat) < 1800 ? low : high) / 6 / 111.195; }
  return fixes;
};
const D = (m, d) => Date.UTC(2026, m, d, 8), A = hike(D(1, 14), 2.4, 1.2), B = hike(D(1, 20), 2.4, 1.2), SLOW = hike(D(2, 5), 1.2, .6), BIKE = hike(D(5, 5), 9, 9), NEW = hike(D(5, 9), 2, 2);
const kept = [A, B, SLOW, BIKE].map((fixes, i) => ({ id: fixes[0][4], key: fixesKey(fixes), mode: i === 3 ? 'bike' : 'hike', version: 1e9, built: 1, track: { segments: [fixes.map(e => [e[1], e[2], null, e[0]])], joined: [false], guessed: 0, rides: 0, skipped: [] }, legs: [] }));
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Rome' }), asked = [];
  let snowLine = 1800;
  await context.route('**/*', route => {
    const url = new URL(route.request().url()), cors = { 'access-control-allow-origin': '*' };
    if (url.origin === origin || url.protocol === 'blob:') return route.continue();
    if (url.hostname === 'tiles.mapterhorn.com') { const [z, x, y] = url.pathname.slice(1).replace(/\.\w+$/, '').split('/').map(Number); return route.fulfill({ contentType: 'image/png', body: tile(z, x, y), headers: cors }); }
    if (/open-meteo/.test(url.hostname) && url.searchParams.get('hourly')?.includes('snow_depth')) {
      asked.push(url.hostname);
      const lats = url.searchParams.get('latitude').split(',').map(Number), past = url.searchParams.has('start_date'), t0 = Math.floor(Date.now() / 864e5) * 86400 - 86400, n = past ? 24 : 9 * 24;
      return route.fulfill({ headers: cors, json: lats.map((lat, i) => { const h = 900 + i * 45, value = name => name === 'snow_depth' ? (h > snowLine ? .5 : 0) : name === 'freezing_level_height' ? 1500 : 1; return { latitude: lat, longitude: 10.86, elevation: h, hourly: { time: Array.from({ length: n }, (_, k) => t0 + k * 3600), ...Object.fromEntries(url.searchParams.get('hourly').split(',').map(name => [name, Array(n).fill(value(name))])) } }; }) });
    }
    return route.abort();
  });
  await context.addInitScript(([log, route]) => {
    window.IMKS_WEATHER_ONLINE = true;
    if (localStorage.getItem('terra:log')) return;
    localStorage.setItem('terra:log', JSON.stringify(log)); localStorage.setItem('imks.terra.language', 'en');
    localStorage.setItem('terra:route', JSON.stringify(route));
  }, [[...A, ...B, ...SLOW, ...BIKE, ...NEW], { mode: 'hike', points: [[10.86, 45.91, 1], [10.86, 45.99]], loop: false }]);
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message));
  const ready = async () => { await page.goto(base); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled); };
  const text = selector => page.textContent(selector), said = (id, pattern) => page.waitForFunction(([id, p]) => new RegExp(p).test(document.querySelector(id).textContent), [id, pattern]).catch(async e => { throw new Error(`${id}: “${await text(id)}” is not ${pattern}`, { cause: e }); });
  await ready();
  await page.evaluate(kept => new Promise(resolve => { const r = indexedDB.open('terra-trips', 1); r.onupgradeneeded = () => r.result.createObjectStore('tracks', { keyPath: 'id' }); r.onsuccess = () => { const tx = r.result.transaction('tracks', 'readwrite'); for (const k of kept) tx.objectStore('tracks').put(k); tx.oncomplete = () => { r.result.close(); resolve(); }; }; }), kept);

  // Off at first: nothing measured, nothing asked; snow goes at the same pace.
  await page.click('#open-settings'); assert.equal(await page.isChecked('#learn-pace'), false); assert.equal(await text('#snow-pace-value'), '100 %');
  assert.equal(asked.filter(h => /historical/.test(h)).length, 0);
  await page.locator('#learn-pace').evaluate(el => el.click());
  await said('#pace-hint', 'Without snow: \\d+ %, from \\d+ h.*On snow: \\d+ %, from \\d+ h.*once you open them: 1\\.');
  await page.waitForFunction(() => Object.keys(JSON.parse(localStorage.getItem('terra:trip-paces') || '{}')).length === 4); await page.waitForTimeout(200);
  const paces = async () => [await text('#pace-value'), await text('#snow-pace-value')].map(parseFloat);
  const [clean, snow] = await paces(); assert.ok(clean > 1.7 * snow && clean < 2.3 * snow, `Half as fast on snow: ${clean}, ${snow}`);
  assert.equal(asked.filter(h => /historical/.test(h)).length, 3, 'Once for each hike, not for the ride');
  assert.ok(await page.isDisabled('#pace') && await page.isDisabled('#snow-pace'));
  if (shot) { await page.locator('#pace-hint').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shot}-options.png` }); }

  // The planned route: slower above the snow line; quicker again without snow.
  await page.click('#settings-dialog [data-close]'); await page.click('#open-route'); await said('#route-note', `pace ${clean} %, ${snow} % on snow \\(above about 1,8\\d\\d m\\)`);
  const minutes = async () => { const [, h, m] = /(\d+) h (\d+)/.exec(await text('#route-time')); return 60 * h + +m; }, withSnow = await minutes();
  if (shot) await page.screenshot({ path: `${shot}-route.png` });

  // The trip with slower friends: left out, the pace is the others'.
  const openTrip = async i => { await page.click('#route-sheet [data-close]'); await page.click('#open-track'); await page.locator('#log-list .log-trip').nth(i).click(); await page.waitForFunction(() => !document.querySelector('#record-learn').hidden); };
  await openTrip(2); await said('#record-learn-text', '^Snow that day above about 1,8\\d\\d m \\(estimated\\)\\. Without snow: \\d+ %\\. On snow: \\d+ %\\.$');
  assert.ok(await page.isHidden('#record-use'));
  if (shot) { await page.locator('#record-learn-text').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shot}-trip.png` }); }
  const stored = key => page.evaluate(key => JSON.parse(localStorage.getItem(`terra:${key}`)), key), slow = String(SLOW[0][4]);
  await page.locator('#record-count').evaluate(el => el.click()); assert.deepEqual((await stored('trip-pace-choices'))[slow], { skip: true }); assert.ok(await page.isDisabled('#record-ground'));
  const [alone] = await paces(); assert.ok(alone >= clean, `${alone} without the slow trip, ${clean} with it`);
  // Counted again, as all on snow: nothing of it counts as without snow.
  await page.locator('#record-count').evaluate(el => el.click()); await page.selectOption('#record-ground', 'snow'); await said('#record-learn-text', '^On snow: \\d+ %\\.$'); assert.deepEqual((await stored('trip-pace-choices'))[slow], { ground: 'snow' });
  await page.selectOption('#record-ground', 'auto'); assert.deepEqual(await stored('trip-pace-choices'), {});

  // After a reload: the same, asking for nothing again.
  const before = asked.filter(h => /historical/.test(h)).length; await ready(); await page.waitForFunction(v => document.querySelector('#pace-value').textContent === v, `${clean} %`); await page.waitForTimeout(500); assert.equal(asked.filter(h => /historical/.test(h)).length, before);
  // Off: your own settings, one for each ground.
  await page.click('#open-settings'); await page.locator('#learn-pace').evaluate(el => el.click()); assert.deepEqual(await paces(), [100, 100]);
  await page.$eval('#snow-pace', el => { el.value = '4'; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }); assert.deepEqual(await paces(), [100, 70]); assert.equal((await stored('settings')).snowPace, .7);
  // Options and the trip's panel fit in every language.
  for (const language of ['en', 'it', 'fr', 'de', 'es']) {
    await page.evaluate(async language => { (await import('/js/i18n.js')).setLanguage(language); await new Promise(r => setTimeout(r, 200)); }, language);
    const wide = await page.evaluate(() => { const b = document.querySelector('#settings-dialog .sheet-body'); return [b.scrollWidth - b.clientWidth, ...[...document.querySelectorAll('.pace-row')].map(r => r.scrollWidth - r.clientWidth)]; }); assert.ok(wide.every(w => w <= 0), `${language}: ${wide}`);
  }
  assert.ok(withSnow > 0); assert.deepEqual(errors, []);
} finally { await browser.close(); server.close(); }
console.log('Terra pace in the browser: learned with and without snow, left out, corrected, planned with and set by hand passed.');

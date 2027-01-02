// The place panel's contacts in the browser: a hut's numbers from OpenStreetMap
// and Overture, confirming, deleting (with Undo), adding, all kept after a
// reload; its website; corrections and their list; a restaurant's number from Overture; the links to other maps; a peak's Wikipedia link.
// Every outside service is mocked. CHROME=… PLAYWRIGHT=… node tests/terra-contacts-browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { nameHash } from '../terra/contacts.js';
import { layer } from './terra-fixtures.mjs';
import { toLonLat } from '../terra/route-graph.js';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try {
    let target = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!target.startsWith(root + path.sep)) throw new Error('Outside root');
    if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html');
    res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream');
    res.end(await fs.readFile(target));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const HUT = { lat: 45.786, lon: 10.8864, name: 'Rifugio Prova' }, PEAK = { lat: 46.4345, lon: 11.8513, name: 'Punta Penia' };
const units = ({ lat, lon }) => [Math.round((lon + 180) / 360 * 2 ** 26), Math.round((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** 26)];
const [x, y] = units(HUT), json = body => ({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
// place-phones.bin with one restaurant (its format is in tools/trails/place-phones.py).
const EAT = { lat: 45.8856, lon: 10.8411, name: 'Ristorante Prova' }, [ex, ey] = units(EAT), tag = nameHash(EAT.name) << 4 | 1, at = (ex & 4095) << 12 | ey & 4095;
const varint = v => { const out = []; do { out.push(v % 128 | (v > 127 ? 128 : 0)); v = Math.floor(v / 128); } while (v); return out; };
const record = [at >> 16, at >> 8 & 255, at & 255, tag >> 8, tag & 255, ...varint(390464791003)];
const placePhones = gzipSync(Buffer.from([...Buffer.from('TPP1'), ...varint(ey >> 12), ...varint(ex >> 12), ...varint(record.length), ...record]));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  // No service worker, so the hut tiles can be mocked here.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'en-GB' });
  // Forecasts for the maps from a pack of this test's (or none), not from the open data.
  await context.addInitScript(() => { globalThis.WEATHER_PACK = '/terra/weather-data/'; });
  await context.route('**/*', route => route.request().url().startsWith(origin) || route.request().url().startsWith('blob:') ? route.continue() : route.abort());
  await context.route('**/weather-data/**', route => route.fulfill({ status: 404 }));
  await context.route('**/tiles/auto/huts/8/**', route => route.fulfill(json([{ kind: 1, ele: 1500, name: HUT.name, phone: '+39 0464 391450', x, y }])));
  await context.route('**/hut-phones.json*', route => route.fulfill(json({ huts: [[x, y, '+393331234567']] })));
  await context.route('**/place-phones.bin*', route => route.fulfill({ contentType: 'application/octet-stream', body: placePhones }));
  await context.route('https://photon.komoot.io/**', route => {
    const q = new URL(route.request().url()).searchParams.get('q') || '', p = /penia/i.test(q) ? PEAK : /ristorante/i.test(q) ? EAT : HUT;
    route.fulfill(json({ features: [{ geometry: { coordinates: [p.lon, p.lat] }, properties: { name: p.name, osm_key: p === PEAK ? 'natural' : p === EAT ? 'amenity' : 'tourism', osm_value: p === PEAK ? 'peak' : p === EAT ? 'restaurant' : 'alpine_hut', osm_id: 1, osm_type: 'N' } }] }));
  });
  const asked = [];
  await context.route('https://nominatim.openstreetmap.org/**', route => {
    const url = new URL(route.request().url()); asked.push(url);
    if (/ristorante/i.test(url.searchParams.get('q'))) { route.abort(); return; } // as offline
    route.fulfill(json(/penia/i.test(url.searchParams.get('q')) ? [{ category: 'natural', type: 'peak', lat: PEAK.lat, lon: PEAK.lon, name: PEAK.name, extratags: { wikidata: 'Q3925700' } }]
      : [{ category: 'tourism', type: 'alpine_hut', lat: HUT.lat, lon: HUT.lon, name: HUT.name, osm_type: 'node', osm_id: 42, extratags: { website: 'www.rifugioprova.it' }, address: { postcode: '38060', city: 'Brentonico' } }]));
  });
  await context.route('https://www.wikidata.org/**', route => route.fulfill(json({ entities: { Q3925700: { sitelinks: { enwiki: { url: 'https://en.wikipedia.org/wiki/Punta_Penia' } } } } })));
  const routed = [];
  await context.route('https://brouter.de/**', route => {
    const url = new URL(route.request().url()); routed.push(url.searchParams.get('nogos'));
    route.fulfill(json({ features: [{ geometry: { coordinates: url.searchParams.get('lonlats').split('|').map(p => [...p.split(',').map(Number), 1000]) }, properties: {} }] }));
  });
  const path = layer('transportation', [[2, [[500, 2000], [3500, 2000]], { class: 'path', subclass: 'path' }]]);
  await context.route('**/test-tiles/**', route => route.fulfill({ contentType: 'application/octet-stream', body: route.request().url().endsWith('/8686/5834') ? path : Buffer.alloc(0) }));
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.TERRA_DEBUG) page.on('console', m => console.log(m.type(), m.text()));
  const open = async (name, { world = false } = {}) => {
    if (await page.locator('#point-sheet').isVisible()) await page.locator('#point-sheet [data-close]').click();
    await page.click('#open-search');
    if (world) await page.click('#search-scope');
    await page.locator('input[type="search"]:visible').fill(name);
    await page.locator(`button:visible:has-text("${name}")`).first().click();
    await page.waitForFunction(n => document.querySelector('#point-title').textContent === n, name);
  };
  const load = async () => { await page.goto(origin + '/terra/'); await page.waitForFunction(async () => (await import('/terra/app.js')).map); };
  const numbers = () => page.$$eval('.phone', all => all.map(p => [p.querySelector('a').getAttribute('href'), p.querySelector('small').textContent, p.querySelector('.phone-ok').getAttribute('aria-pressed')].join(' ')));
  const OSM = 'tel:+390464391450 OpenStreetMap', OVERTURE = 'tel:+393331234567 Overture', MINE = 'tel:+39067654321 Your own';
  await load();
  await open(HUT.name);
  await page.waitForSelector('a.website');
  assert.deepEqual(await numbers(), [`${OSM} false`, `${OVERTURE} false`], 'numbers that differ are both shown');
  assert.equal(await page.getAttribute('a.website', 'href'), 'https://www.rifugioprova.it/');
  assert.match(await page.getAttribute('#point-google', 'href'), /search\/Rifugio%20Prova\/@45\.78[56]/);
  assert.ok(await page.locator('#point-apple').isVisible() && await page.locator('#point-wikipedia').isHidden());
  await page.locator('.phone').nth(1).locator('.phone-ok').click();
  assert.deepEqual(await numbers(), [`${OVERTURE} true`, `${OSM} false`], 'the confirmed one comes first');
  await page.locator('.phone').nth(1).getByLabel('Delete this number').click();
  assert.deepEqual(await numbers(), [`${OVERTURE} true`]);
  await page.locator('#notice button').click();
  assert.equal((await numbers()).length, 2, 'Undo');
  await page.locator('.phone').nth(1).getByLabel('Delete this number').click();
  await page.click('text=Add a number');
  await page.fill('.phone-form input', 'abc'); await page.keyboard.press('Enter');
  assert.equal(await page.locator('.phone-form').count(), 1, 'not a number: still asking');
  await page.fill('.phone-form input', '+39 06 7654321'); await page.keyboard.press('Enter');
  assert.deepEqual(await numbers(), [`${OVERTURE} true`, `${MINE} false`]);
  const box = await page.$$eval('.phones, .phone, .phone button', all => all.every(e => e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth + 1));
  assert.ok(box, 'the row fits a phone');
  // Lines of one place's numbers are closer than the rows of the panel.
  const [line, pitch] = await page.evaluate(() => { const top = s => [...document.querySelectorAll(s)].map(e => e.getBoundingClientRect().top), p = top('.phone'), dt = top('#point-rows dt'); return [p[1] - p[0], dt.at(-1) - dt.at(-2)]; });
  assert.ok(line < pitch, `numbers ${line} px apart, rows ${pitch}`);
  if (process.env.TERRA_CONTACTS_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_CONTACTS_SCREENSHOT });
  await load();
  await open(HUT.name);
  await page.waitForSelector('a.website');
  assert.deepEqual(await numbers(), [`${OVERTURE} true`, `${MINE} false`], 'remembered after a reload');
  assert.equal(asked.length, 1, 'the website too');
  await page.click('text=Restore deleted');
  assert.equal((await numbers()).length, 3);
  assert.deepEqual(await page.$$eval('.phone a', all => all.map(a => a.textContent)), ['+39 333 1234567', '+39 06 7654321', '+39 0464 391450']);
  // A correction: the website replaced, the hut closed; then the list, its link, and Undo.
  const shot = process.env.TERRA_CONTACTS_SCREENSHOT, snap = async name => { if (shot) await page.screenshot({ path: shot.replace('.png', `-${name}.png`) }); };
  await page.click('#point-correct');
  assert.equal(await page.inputValue('#correct-website'), 'https://www.rifugioprova.it/');
  await page.fill('#correct-website', 'not a site'); await page.click('#correct-done');
  assert.ok(await page.locator('#correct-form').isVisible(), 'not an address: still asking');
  await page.fill('#correct-website', 'nuovo.example.org'); await page.fill('#correct-comment', 'Sold in autumn');
  assert.ok(await page.locator('#point-weather').isHidden(), 'no weather while correcting');
  await page.fill('#correct-name', 'Rifugio Nuovo'); await page.selectOption('#correct-from', '6'); await page.click('#correct-done');
  assert.ok(await page.locator('#correct-form').isVisible(), 'one month only: still asking');
  await page.selectOption('#correct-to', '9'); await page.click('[data-hut="winter"]');
  await snap('form');
  await page.click('#correct-done');
  await page.waitForSelector('a.website[href="https://nuovo.example.org/"]');
  assert.equal(await page.textContent('#point-correction p'), 'Sold in autumn'); assert.equal(await page.textContent('#point-title'), 'Rifugio Nuovo');
  assert.match(await page.textContent('#point-correction'), /June – September/);
  await page.waitForTimeout(300); assert.equal(await page.locator('a.website').count(), 1, 'one website, yours');
  await snap('corrected');
  await page.click('#point-sheet [data-close]'); await page.click('#open-settings'); await page.click('#open-corrections');
  assert.equal(await page.locator('#corrections-list > li').count(), 1, 'phones and website of a place together');
  assert.match(await page.getAttribute('.fix-actions a', 'href'), /edit\?node=42#map=19\/45\.78/);
  assert.match(await page.textContent('#corrections-list'), /rifugioprova\.it → nuovo\.example\.org/);
  assert.ok(await page.$$eval('#corrections-sheet *', all => all.every(e => e.getBoundingClientRect().right <= innerWidth + 1)), 'the list fits a phone');
  await snap('list');
  await page.click('.fix-actions button'); assert.ok(await page.locator('#corrections-empty').isVisible());
  await page.locator('#notice button').click(); assert.equal(await page.locator('#corrections-list > li').count(), 1, 'Undo');
  await page.click('.fix-open'); await page.waitForSelector('a.website[href="https://nuovo.example.org/"]');
  await page.click('#point-correct'); await page.click('[data-state="closed"]'); await page.click('#correct-done');
  await page.waitForFunction(() => document.querySelector('#point-correction b')?.textContent === 'Closed for good');
  // A trail's problem: noted at the tapped point, found again by tapping its sign.
  await page.evaluate(async () => {
    localStorage.setItem('terra:corrections', JSON.stringify([...JSON.parse(localStorage.getItem('terra:corrections')), { id: 't1', lat: 45.7845, lon: 10.8864, subject: 'trail', kind: 'Trail', subclass: 'path', state: 'landslide', at: Date.now() - 100 * 864e5 }]));
    localStorage.setItem('terra:route', JSON.stringify({ mode: 'hike', points: [[10.8814, 45.7845], [10.8914, 45.7845]] }));
  });
  await load();
  await page.evaluate(async () => { const { map } = await import('/terra/app.js'); map.jumpTo({ center: [10.8864, 45.7845], zoom: 15 }); });
  await page.waitForFunction(async () => { const { map } = await import('/terra/app.js'); return map.queryRenderedFeatures({ layers: ['own-corrections'] }).length && map.queryRenderedFeatures({ layers: ['place-corrections'] }).length; });
  // (Taps count once start-up is over, and the signs fade in.)
  await page.waitForFunction(async () => !document.querySelector('#open-places').disabled && (await import('/terra/app.js')).map.loaded());
  await page.waitForTimeout(500);
  await snap('map');
  const at = await page.evaluate(async () => { const { map } = await import('/terra/app.js'), p = map.project([10.8864, 45.7845]), r = map.getCanvas().getBoundingClientRect(); return [p.x + r.left, p.y + r.top]; });
  await page.mouse.click(...at);
  await page.waitForSelector('#point-correction .still');
  await snap('trail');
  await page.click('.still button >> nth=0'); assert.equal(await page.locator('.still').count(), 0, 'still true');
  // Avoided there: the planned route is asked for again, around the spot; undone, it is as before.
  const waitRouted = async n => { for (let i = 0; i < 50 && routed.length < n; i++) await page.waitForTimeout(100); assert.equal(routed.length, n); };
  await waitRouted(1); assert.equal(routed[0], null);
  await page.click('#point-correct'); await page.check('#correct-avoid'); await page.waitForTimeout(300); await snap('avoid');
  const toggle = await page.locator('#correct-avoid').boundingBox(); assert.ok(toggle.width > 40 && toggle.x + toggle.width <= 390, 'the switch is whole');
  await page.click('#correct-done');
  await waitRouted(2); assert.equal(routed[1], '10.886400,45.784500,25');
  await page.waitForTimeout(500); await snap('avoided');
  await page.locator('#notice button').click(); await page.waitForTimeout(300); assert.equal(routed.length, 2, 'the first line is still known');
  // A problem in your own words: asked for, shown as written.
  await page.click('#point-correct'); assert.ok(await page.locator('#correct-problem').isHidden());
  await page.click('[data-state="other"]'); await page.click('#correct-done');
  assert.ok(await page.locator('#correct-problem').isVisible(), 'nothing written: still asking');
  await page.fill('#correct-problem', 'Hunting on Sundays'); await snap('other'); await page.keyboard.press('Enter');
  assert.ok(await page.locator('#correct-done').isHidden() && await page.locator('#point-sheet [data-close]').isVisible(), 'the cross is back');
  assert.equal(await page.textContent('#point-correction b'), 'Hunting on Sundays');
  // The route sheet names it, and a tap on it shows the spot.
  await page.click('#point-sheet [data-close]'); await page.click('#open-route');
  await page.waitForSelector('#route-problems button'); assert.match(await page.textContent('#route-problems'), /^Hunting on SundaysAt 0\.4 km, noted /);
  await page.waitForTimeout(400); await snap('route');
  await page.click('#route-problems button'); await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden && document.querySelector('#point-correction b')?.textContent === 'Hunting on Sundays');
  // Left without Done: saved, with Undo; opened and left as it was: nothing said.
  const comment = () => page.evaluate(() => JSON.parse(localStorage.getItem('terra:corrections')).find(c => c.id === 't1').comment);
  await page.click('#point-correct'); assert.ok(await page.locator('#correct-done').evaluate(b => b.getBoundingClientRect().bottom <= innerHeight), 'Done is in sight');
  await snap('done'); await page.fill('#correct-comment', 'Until noon'); assert.ok(await page.locator('#point-sheet [data-close]').isHidden()); await page.keyboard.press('Escape');
  assert.equal(await comment(), 'Until noon'); await page.locator('#notice button').click(); assert.equal(await comment(), '');
  await page.click('#open-route'); await page.click('#route-problems button'); await page.click('#point-correct');
  await page.fill('#correct-comment', 'In the background');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; });
  assert.equal(await comment(), 'In the background'); assert.ok(await page.locator('#correct-form').isVisible());
  await page.fill('#correct-comment', ''); await page.evaluate(() => { document.querySelector('#notice').textContent = ''; });
  await page.keyboard.press('Escape'); assert.equal(await comment(), ''); assert.equal(await page.textContent('#notice'), '');
  await page.click('#open-route'); await page.click('#route-problems button');
  // The on-device router, in its worker.
  const onDevice = avoid => page.evaluate(({ from, to, avoid }) => new Promise(done => {
    const worker = new Worker('/terra/route-worker.js', { type: 'module' });
    worker.onmessage = ({ data }) => { worker.terminate(); done(data.code || 'routed'); };
    worker.postMessage({ id: 1, mode: 'hike', from, to, template: location.origin + '/test-tiles/{z}/{x}/{y}', allowed: null, maxTiles: 250, avoid });
  }), { from: tilePoint(500), to: tilePoint(3500), avoid });
  const tilePoint = x => toLonLat(8686 * 4096 + x, 5834 * 4096 + 2000);
  assert.equal(await onDevice([]), 'routed'); assert.equal(await onDevice([tilePoint(2000)]), 'no-route');
  // Nothing mapped here: what is missing.
  await page.click('#point-sheet [data-close]'); await page.mouse.click(at[0] - 120, at[1] + 60);
  await page.click('#point-correct'); assert.ok(await page.locator('#correct-website').isHidden());
  await page.click('[data-state="spring"]'); await page.fill('#correct-name', 'Fontana'); await snap('missing'); await page.click('#correct-done');
  await page.waitForFunction(() => document.querySelector('#point-title').textContent === 'Fontana');
  await page.click('#point-sheet [data-close]'); await page.click('#open-settings'); await page.click('#open-corrections');
  assert.equal(await page.locator('#corrections-list > li').count(), 3); await page.click('.fix-open >> nth=0');
  await page.waitForFunction(() => document.querySelector('#point-title').textContent === 'Fontana'); await snap('found');
  await open(EAT.name, { world: true });
  await page.waitForSelector('.phone');
  assert.deepEqual(await numbers(), ['tel:+390464791003 Overture false'], "a restaurant's number, without the geocoder");
  assert.equal(await page.textContent('.phone a'), '+39 0464 791003');
  if (process.env.TERRA_CONTACTS_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_CONTACTS_SCREENSHOT.replace('.png', '-eat.png') });
  await open(PEAK.name);
  await page.waitForSelector('#point-wikipedia:not([hidden])');
  assert.equal(await page.getAttribute('#point-wikipedia', 'href'), 'https://en.wikipedia.org/wiki/Punta_Penia');
  assert.match(await page.getAttribute('#point-google', 'href'), /api=1&query=46\.434\d+%2C11\.851\d+$/);
  assert.equal(await page.locator('.phones').count(), 0, 'no phone row on a peak');
  if (process.env.TERRA_CONTACTS_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_CONTACTS_SCREENSHOT.replace('.png', '-peak.png') });
  assert.deepEqual(errors, []);
  console.log('Terra contacts browser: both numbers, confirm, delete, undo, add, reload, website, corrections, avoided spots, map and Wikipedia links passed.');
} finally { await browser.close(); server.close(); }

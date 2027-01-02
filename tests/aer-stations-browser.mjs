// Aer's weather stations with made-up networks: the list, the sheet of one, the map.
// No request leaves the machine. PLAYWRIGHT and CHROME as terra-browser.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT.');

// Eight stations north of Trento in Italy's hub, each 1 km farther, 1° colder and, as
// it says itself when asked, at 1000 m. All the other networks are down.
const HOUR = 36e5, now = Math.floor(Date.now() / 9e5) * 9e5, LAT = 46.07, LON = 11.12, NAMES = ['T0129 - SM Trento <b>', 'Gardolo', 'Lavis', 'Zambana', 'Mezzolombardo', 'Mezzocorona', 'Roverè', 'trn099'];
const stamp = t => new Date(t).toISOString().slice(0, 19), places = NAMES.map((name, i) => ({ name, lat: LAT + (i + 1) / 111.2, lon: LON, net: name === 'trn099' ? 'mnw' : 'open-trentino', i }));
const hub = url => {
  const q = new URL(url).searchParams;
  if (q.get('stationDetails')) return { data: [{ stat: { details: [{ var: 'B07030', val: 1000 }] }, prod: [] }] };
  const box = ['latmin', 'latmax', 'lonmin', 'lonmax'].map(k => +q.get(k)), val = (f, every = HOUR / 4) => Array.from({ length: 96 }, (_, k) => ({ ref: stamp(now - k * every), val: f(k), rel: 1 }));
  return { data: places.filter(p => p.lat >= box[0] && p.lat <= box[1] && p.lon >= box[2] && p.lon <= box[3]).map(({ name, lat, lon, net, i }) => ({ stat: { lat, lon, net, details: [{ var: 'B01019', val: name }] }, prod: [
    { var: 'B12101', trange: '254,0,0', val: val(k => 283.15 - i + (k === 40 ? 9 : 0)) }, { var: 'B11002', trange: '254,0,0', val: val(() => 5) }, { var: 'B11001', trange: '254,0,0', val: val(() => 270) },
    ...(i ? [] : [{ var: 'B13011', trange: '1,0,900', val: val(() => .5) }, { var: 'B13003', trange: '254,0,0', val: val(() => 64) }])] })) };
};
// Every long series is this one.
const days = []; for (let y = 1990; y <= 2025; y++) for (let m = 1; m <= 12; m++) for (let d = 1; d <= 28; d++) { const at = `X,${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`; days.push(`${at},TMAX,${m === 7 && d === 9 && y === 2003 ? 388 : 200},,,E,`, `${at},TMIN,50,,,E,`, `${at},PRCP,10,,,E,`); }
const series = gzipSync(days.map(l => l.replace(/^X/, 'IT000000001')).join('\n'));

const root = path.resolve(new URL('..', import.meta.url).pathname), types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try { let target = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if (target.includes('weather-data')) throw new Error('none'); if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html'); res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream'); res.end(await fs.readFile(target)); } catch { res.statusCode = 404; res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch({ executablePath: process.env.CHROME }), deadline = setTimeout(() => { console.error('Too slow'); process.exit(1); }, 60000);
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', serviceWorkers: 'block' }), errors = []; let down = false, asked = 0;
  // Forecasts for the maps from a pack of this test's (or none), not from the open data.
  await context.addInitScript(() => { globalThis.WEATHER_PACK = '/terra/weather-data/'; });
  await context.addInitScript(place => { if (!localStorage.getItem('aer:place')) localStorage.setItem('aer:place', JSON.stringify(place)); }, { name: 'Trento', lat: LAT, lon: LON });
  await context.route(url => url.origin !== site, route => {
    const url = route.request().url(), headers = { 'Access-Control-Allow-Origin': '*' };
    if (/meteohub/.test(url)) { asked++; return down ? route.abort() : route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify(hub(url)) }); }
    if (/noaa-ghcn/.test(url)) return route.fulfill({ headers, contentType: 'application/octet-stream', body: series });
    if (/openfreemap\.org\/planet$/.test(url)) return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify({ tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/none/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }) });
    if (/openfreemap/.test(url)) return route.fulfill({ status: 204, headers });
    return route.abort();
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
  const open = async () => { await page.goto(`${site}/aer/`); await page.evaluate(async () => { window.A = await import('/aer/app.js'); }); assert.ok(!await page.isVisible('#stations')); const before = asked; await page.waitForTimeout(300); assert.equal(asked, before, 'nothing is asked before the view is opened'); await page.click('#views [data-view="stations"]'); assert.ok(!await page.isVisible('#view') && !await page.isVisible('#days') && await page.isVisible('#almanac-place')); assert.ok((await page.textContent('#almanac-place')).length > 2); };
  await open(); await page.waitForSelector('.station'); await page.waitForFunction(() => /MeteoGate/.test(document.querySelector('.station-note').textContent));

  // The nearest, from the top; names and units in order; markup in a name is only text.
  const list = () => page.$$eval('.station', all => all.map(b => b.innerText.replace(/\s+/g, ' ')));
  let rows = await list(); assert.equal(rows.length, 8); assert.ok(await page.evaluate(() => document.querySelector('.station').getBoundingClientRect().top < 200)); assert.match(rows[0], /^Trento <b> 1\.0 km N.*10\.0° 18 km\/h W · 2\.0 mm$/); assert.match(rows[1], /^Gardolo 2\.0 km N.*9\.0°/);
  assert.match(rows[7], /^MeteoNetwork trn099/);

  // One station: where, what it measures, the day, the records; its own altitude instead of the terrain's.
  await page.click('.station'); assert.equal(await page.evaluate(() => document.activeElement.id), 'station-name', 'not its closing button'); await page.waitForSelector('#station table'); await page.waitForSelector('#station svg'); await page.waitForFunction(() => /1000 m/.test(document.querySelector('#station dl').textContent));
  const sheet = await page.innerText('#station'); assert.equal(await page.textContent('#station-name'), 'Trento <b>'); assert.ok(!sheet.includes('≈') && !/undefined|NaN|null/.test(sheet), sheet);
  for (const wanted of [/N of Trento/, /19\.0°/, /64 %/, /18 km\/h W/, /48\.0 mm|47\.5 mm/, /1990–2025/, /38\.8°/, /9 July? 2003/, /Mean min \/ max: the average .* years 19\d\d–2025/, /38\.8° 2003/, /ItaliaMeteo MeteoHub/, /NOAA GHCN-Daily/]) assert.match(sheet, wanted);
  assert.equal(await page.locator('#station table tr').count(), 13); assert.ok(await page.evaluate(() => { const d = document.querySelector('#station'); return d.scrollWidth <= d.clientWidth; }), 'nothing wider than the phone');
  for (const width of [320, 360, 390]) { await page.setViewportSize({ width, height: 844 }); assert.ok(await page.evaluate(() => { const d = document.querySelector('#station'), t = d.querySelector('table'); return d.scrollWidth <= d.clientWidth && t.getBoundingClientRect().right <= d.getBoundingClientRect().right - 8; }), `the table fits ${width} px`); }
  await page.click('#station .close');

  // The map: a number for each, another quantity, a tap.
  await page.click('.stations-on-map'); await page.waitForFunction(() => A.stationsLayer?.state === 'shown' && A.stationsLayer.count === 8 && A.map.getSource('stations') && A.map.isSourceLoaded('stations'));
  const legend = () => page.textContent('#legend'); assert.match(await legend(), /8 stations/); assert.deepEqual(await page.$$eval('#variant option', all => all.map(o => o.value)), ['temperature', 'wind', 'gust', 'rain', 'humidity', 'msl', 'snow']);
  await page.selectOption('#variant', 'rain'); await page.waitForFunction(() => /1 stations?/.test(document.querySelector('#legend').textContent)); await page.selectOption('#variant', 'snow'); await page.waitForFunction(() => /No station here/.test(document.querySelector('#legend').textContent)); await page.selectOption('#variant', 'wind');
  await page.waitForFunction(() => A.map.queryRenderedFeatures({ layers: ['stations-arrows'] }).length >= 8);
  const spot = await page.evaluate(([lon, lat]) => { const p = A.map.project([lon, lat]), b = document.querySelector('#map').getBoundingClientRect(); return [b.left + p.x, b.top + p.y]; }, [LON, places[1].lat]); await page.mouse.click(...spot);
  await page.waitForFunction(() => document.querySelector('#station').open); assert.equal(await page.textContent('#station-name'), 'Gardolo');
  // Its forecast, in place of that of the town.
  await page.click('#station .wide'); await page.waitForFunction(() => A.state().place.name === 'Gardolo'); assert.ok(!await page.evaluate(() => document.querySelector('#station').open));
  await page.click('#views [data-view="map"]'); await page.waitForFunction(() => A.stationsLayer.state === 'shown'); await page.evaluate(() => A.map.jumpTo({ zoom: 4 })); await page.waitForFunction(() => A.stationsLayer.state === 'far' && /Zoom in/.test(document.querySelector('#legend').textContent));

  // Nothing answers: said, in the reader's language.
  down = true; await page.evaluate(() => localStorage.setItem('imks.aer.language', 'it')); const before = asked; await open();
  // The six names of the views fit a small phone in every language.
  await page.setViewportSize({ width: 320, height: 640 }); for (const code of ['it', 'fr', 'de', 'es', 'en']) { await page.evaluate(async c => (await import('/js/i18n.js')).setLanguage(c), code); for (const name of ['forecast', 'almanac', 'stations']) { await page.click(`#views [data-view="${name}"]`); assert.deepEqual(await page.$$eval('#views button', all => all.filter(b => b.querySelector('span').getBoundingClientRect().width > b.getBoundingClientRect().width - 2).map(b => b.textContent)), [], `${code}, ${name}`); } }
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it'));
  await page.waitForFunction(() => document.querySelector('.station-note').textContent.length > 10 && !document.querySelector('.station')); assert.match(await page.textContent('.station-note'), /stazioni/i); assert.ok(asked > before);
  assert.deepEqual(errors, []);
  console.log('Aer stations: list, one station, its day and records, map, quantities, tap, no network.');
} finally { clearTimeout(deadline); await browser.close(); server.close(); }

// Two of Aer's maps together, and the heights in feet, with the same made-up forecast as aer-browser.mjs: no request leaves the machine.
// PLAYWRIGHT and CHROME as terra-browser.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { gzipSync, deflateSync, crc32 } from 'node:zlib';
import { rainCode, chanceCode, speedCode, temperatureCode, coverCode, snowCode, stormCode, visibilityCode, groundCode, sunCode, pressureCode, airCode, dustCode, pollenCode, waveCode, differences, PACK_FORMAT } from '../terra/weather-pack.js';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT.');

// Rain of 4 mm/h east of 11° E for 24 hours, a chance of 60 % for ten days,
// wind from the west, storms every half hour. The place's own forecast lasts seven days.
const start = Math.floor(Date.now() / 36e5) * 3600, grid = { west: 0, south: 38, dLon: .25, dLat: .25, nx: 97, ny: 65 };
const plane = f => differences(Uint8Array.from({ length: grid.nx * grid.ny }, (_, k) => f(grid.west + (k % grid.nx) * grid.dLon)), grid.nx), file = (planes, n) => gzipSync(Buffer.concat(Array(n).fill(planes).flat()));
const layer = (name, planes, n, every) => ({ path: `w/${name}`, times: Array.from({ length: n }, (_, i) => start + i * 3600 * every), perFile: n, planes, grid });
const files = { 'w/rain/0.bin': file([plane(lon => rainCode(lon > 11 ? 4 : 0))], 25), 'w/chance/0.bin': file([plane(() => chanceCode(60))], 41), 'w/wind0/0.bin': file([30, 0, 50].map(v => plane(() => speedCode(v))), 25),
  'w/temperature/0.bin': file([plane(() => temperatureCode(-7))], 25), 'w/cloud/0.bin': file([plane(() => coverCode(90)), plane(() => coverCode(30))], 25), 'w/snow/0.bin': file([plane(lon => snowCode(lon > 11 ? 40 : 0))], 9),
  'w/rain24/0.bin': file([plane(lon => rainCode(lon > 11 ? 30 : 0))], 9), 'w/fresh24/0.bin': file([plane(() => 0)], 9), 'w/storm/0.bin': file([plane(lon => stormCode(lon > 11 ? 2 : 0))], 25),
  'w/wind3000/0.bin': file([plane(() => speedCode(0)), plane(() => speedCode(80))], 9), 'w/fog/0.bin': file([plane(lon => visibilityCode(lon > 11 ? 300 : 20000))], 25),
  'w/zero/0.bin': file([plane(() => groundCode(2100))], 9), 'w/sun24/0.bin': file([plane(lon => sunCode(lon > 11 ? 0 : 7))], 9),
  'w/pressure/0.bin': file([plane(lon => pressureCode(1000 + lon))], 9), 'w/air/0.bin': file([plane(() => airCode(55))], 9), 'w/dust/0.bin': file([plane(() => dustCode(0))], 9),
  'w/pollen/0.bin': file([plane(() => pollenCode(2.5))], 9), 'w/pollen-olive/0.bin': file([plane(() => 0)], 9), 'w/waves/0.bin': file([plane(lon => lon < 11 ? 255 : waveCode(2)), plane(lon => speedCode(lon < 11 ? NaN : 100)), plane(lon => speedCode(lon < 11 ? NaN : 0))], 9), 'w/sea/0.bin': file([plane(() => 255)], 9),
  'latest.json': JSON.stringify({ format: PACK_FORMAT, kept: [], entries: [{ model: 'wide', name: 'WIDE', run: new Date(start * 1000).toISOString(), bounds: [0, 38, 24, 54], layers: { rain: layer('rain', 1, 25, 1), wind0: layer('wind0', 3, 25, 1), wind3000: layer('wind3000', 2, 9, 3), fog: layer('fog', 1, 25, 1), zero: layer('zero', 1, 9, 3), sun24: layer('sun24', 1, 9, 3), temperature: layer('temperature', 1, 25, 1), cloud: layer('cloud', 2, 25, 1), snow: layer('snow', 1, 9, 3), rain24: layer('rain24', 1, 9, 3), fresh24: layer('fresh24', 1, 9, 3), storm: layer('storm', 1, 25, .5), ...Object.fromEntries(['pressure', 'air', 'dust', 'pollen', 'pollen-olive', 'waves', 'sea'].map(name => [name, layer(name, name === 'waves' ? 3 : 1, 9, 3)])), chance: layer('chance', 1, 41, 6) } }] }) };
const VALUES = { temperature_2m: 12, relative_humidity_2m: 60, weather_code: 61, precipitation: .4, rain: .4, is_day: 1, wind_speed_10m: 18, wind_gusts_10m: 33, wind_direction_10m: 270, surface_pressure: 1000, apparent_temperature: 7, uv_index: 4, freezing_level_height: 2340, visibility: 7400, european_aqi: 45, european_aqi_pm10: 45, pm10: 30 };
// Three models, the finest for ten hours only; alone, it has no weather code.
const MODEL_T = { icon_d2: 16, icon_eu: 9, ecmwf_ifs: -3 }, MODEL_MM = { icon_d2: .4, icon_eu: 1.2, ecmwf_ifs: 0 }, SHORT = i => i < 34;
const openMeteo = url => {
  const q = new URL(url).searchParams, names = (q.get('hourly') || '').split(',').filter(Boolean), time = Array.from({ length: 24 * 8 }, (_, i) => start - 24 * 3600 + i * 3600);
  const models = q.get('models') || '';
  if (models.includes(',')) return JSON.stringify({ hourly: { time, ...Object.fromEntries(Object.entries(MODEL_T).flatMap(([id, v]) => [[`temperature_2m_${id}`, v], [`precipitation_${id}`, MODEL_MM[id]], [`weather_code_${id}`, 61], [`wind_speed_10m_${id}`, v + 9], [`wind_direction_10m_${id}`, 270]].map(([name, value]) => [name, time.map((_, i) => id !== 'icon_d2' || SHORT(i) ? value : null)]))) } });
  // The ensemble: 0.1 mm an hour in 30 of its 51 forecasts.
  if (/ensemble-api/.test(url)) return JSON.stringify({ hourly: { time, ...Object.fromEntries(Array.from({ length: 51 }, (_, m) => [`precipitation${m ? `_member${String(m).padStart(2, '0')}` : ''}`, time.map(() => m < 30 ? .1 : 0)])) } });
  if (models in MODEL_T) return JSON.stringify({ hourly: { time, ...Object.fromEntries(names.map(n => [n, time.map((_, i) => n === 'weather_code' || !SHORT(i) ? null : n === 'temperature_2m' ? MODEL_T[models] : n === 'wind_speed_10m' ? 44 : 0)])) } });
  const one = (lat, i) => ({ latitude: +lat, longitude: +q.get('longitude').split(',')[i], elevation: 70, hourly: { time, ...Object.fromEntries(names.map(n => [n, time.map(() => VALUES[n] ?? 0)])) } });
  const all = q.get('latitude').split(',').map(one);
  return JSON.stringify(all.length > 1 ? all : all[0]);
};
const root = path.resolve(new URL('..', import.meta.url).pathname), types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname), packed = url.startsWith('/terra/weather-data/') && url.slice(20);
    if (packed) { if (!(packed in files)) throw new Error('none'); res.setHeader('Content-Type', types[path.extname(packed)] || 'application/octet-stream'); return res.end(files[packed]); }
    let target = path.join(root, url); if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html');
    res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream'); res.end(await fs.readFile(target));
  } catch { res.statusCode = 404; res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch({ executablePath: process.env.CHROME });
const deadline = setTimeout(() => { console.error('Too slow'); process.exit(1); }, 80000);
try {
  const radarTime = start * 1000 + 5 * 6e4; let radarTiles = 0; const seenTime = start * 1000 - 20 * 6e4, pictures = new Set(), strikes = []; let strikesDown = false;
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([size, body, sum]); };
  const grey = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.from('00000100000001000800000000', 'hex')), chunk('IDAT', deflateSync(Buffer.alloc(256 * 257, 128).map((v, i) => i % 257 ? v : 0))), chunk('IEND', Buffer.alloc(0))]);
  let asked = 0, meteoDown = false;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', timezoneId: 'America/New_York', serviceWorkers: 'block', permissions: ['geolocation'], geolocation: { latitude: 46.07, longitude: 11.12 } }), errors = [];
  // Forecasts for the maps from a pack of this test's (or none), not from the open data.
  await context.addInitScript(() => { globalThis.WEATHER_PACK = '/terra/weather-data/'; });
  // The page's clock starts ten minutes into the hour, whenever the test runs.
  await context.addInitScript(from => { globalThis.IMKS_WEATHER_ONLINE = true; Date.now = () => Math.round(from + performance.now()); }, start * 1000 + 6e5);
  await context.route(url => url.origin !== site, route => {
    const url = route.request().url(), headers = { 'Access-Control-Allow-Origin': '*' };
    if (/open-meteo\.com/.test(url) && meteoDown) return route.abort();
    if (/open-meteo\.com/.test(url)) asked++;
    if (/open-meteo\.com/.test(url)) return route.fulfill({ headers, contentType: 'application/json', body: openMeteo(url) });
    if (/openfreemap\.org\/planet$/.test(url)) return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify({ tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/none/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }) });
    if (/tile\.openstreetmap\.org/.test(url)) return route.fulfill({ headers, contentType: 'image/png', body: grey });
    if (/openfreemap/.test(url)) return route.fulfill({ status: 204, headers });
    // Italy's radars: 30 dBZ everywhere; Europe's do not answer.
    if (/findLastProductByType/.test(url)) return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify({ lastProducts: [{ time: radarTime }] }) });
    if (/vmi\.webp$/.test(url)) { radarTiles++; return route.fulfill({ headers, contentType: 'image/png', body: grey }); }
    // The satellite: any picture will do.
    if (/eumetsat.*GetCapabilities/.test(url)) return route.fulfill({ headers, contentType: 'text/xml', body: `<Dimension name="time" default="${new Date(seenTime).toISOString().replace('.000', '')}" units="ISO8601">` });
    if (/li_afa/.test(url)) { strikes.push(url); return strikesDown ? route.abort() : route.fulfill({ headers, contentType: 'image/png', body: grey }); }
    if (/eumetsat.*GetMap/.test(url)) { pictures.add(url); return route.fulfill({ headers, contentType: 'image/png', body: grey }); }
    if (/photon/.test(url)) return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify({ features: [{ geometry: { coordinates: [23.73, 37.98] }, properties: { name: 'Athína <b>', osm_key: 'place', osm_value: 'city', osm_type: 'N', osm_id: 1, countrycode: 'GR' } }] }) });
    return route.abort();
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${site}/aer/`);
  await page.evaluate(async () => { window.A = await import('/aer/app.js'); });
  // The forecast first, without a map; the panorama stays where it is while the page under it scrolls.
  await page.waitForFunction(() => A.state().hours.some(h => h.maybe));
  const view = name => page.click(`#views [data-view="${name}"]`), box = id => page.evaluate(id => { const { top, bottom, width } = document.querySelector(id).getBoundingClientRect(); return { top, bottom, width }; }, id);
  assert.equal(await page.evaluate(() => A.map), null); assert.ok(!await page.isVisible('#map') && !await page.isVisible('#open-maps'));
  const fixed = await box('#view'); assert.equal(fixed.top, 0); assert.ok(Math.abs(fixed.bottom - 390 * .75) < 2);
  assert.ok(await page.evaluate(() => { const m = document.querySelector('main'); m.scrollTop = 200; return m.scrollTop > 100; })); assert.deepEqual(await box('#view'), fixed); await page.evaluate(() => { document.querySelector('main').scrollTop = 0; });
  // The map on request, on the whole screen but the time and the bar.
  await view('map'); await page.waitForFunction(() => A.state().shown?.amount);
  const full = await box('#map'); assert.ok(full.top === 0 && full.width === 390 && full.bottom > 844 * .75, JSON.stringify(full)); assert.ok(!await page.isVisible('#view') && !await page.isVisible('#days') && await page.isVisible('#hours') && await page.isVisible('#map-credit'));
  const state = () => page.evaluate(() => { const s = A.state(); return { time: s.time, layer: s.layer, place: s.place, hours: s.hours.length, first: s.hours[0].t, last: s.hours.at(-1).t, maybe: s.hours.findIndex(h => h.maybe) }; });
  const text = id => page.textContent(`#${id}`), settle = f => page.waitForFunction(f);

  const reloadPage = async () => { await page.reload(); await page.evaluate(async () => { window.A = await import('/aer/app.js'); }); await page.waitForFunction(() => A.state().hours.length); };
  // Hold a map in the list: it comes with the one shown; tapped, it is alone.
  const hold = async name => { await page.click('#open-maps'); const b = page.locator(`[data-layer="${name}"]`); await b.scrollIntoViewIfNeeded(); const r = await b.boundingBox(); await page.mouse.move(r.x + 20, r.y + 15); await page.mouse.down(); await page.waitForTimeout(600); await page.mouse.up(); await page.waitForFunction(() => !document.querySelector('#maps').open); };
  const pick = async name => { await page.click('#open-maps'); await page.click(`[data-layer="${name}"]`); assert.ok(!await page.isVisible('#maps')); };
  const both = (a, b) => page.waitForFunction(([a, b]) => { const s = A.state(); return s.shown?.layer === a && s.also?.layer === b; }, [a, b]), how = () => page.evaluate(() => [A.state().shown.as, A.state().also?.as]);
  const shows = id => page.evaluate(id => !!A.map.getLayer(id) && A.map.getLayoutProperty(id, 'visibility') !== 'none', id), under = (a, b) => page.evaluate(([a, b]) => { const ids = A.map.getStyle().layers.map(l => l.id); return ids.indexOf(a) >= 0 && ids.indexOf(a) < ids.indexOf(b); }, [a, b]);
  await hold('cloud'); await both('rain', 'cloud'); assert.deepEqual(await how(), ['alone', 'alone']); assert.equal((await state()).place.name, 'Riva del Garda', 'no tap falls on the map');
  assert.ok(await shows('picture') && await shows('picture-under') && await under('picture-under', 'picture') && !await shows('contours')); assert.match(await text('legend'), /^Rain, mm\/h.*Low cloud.*WIDE, run of \w{3} \d\d:\d\d$/, 'one source, said once');
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#map-name').textContent, document.querySelector('#second-name').textContent, localStorage['aer:second'], document.querySelector('[data-second]').dataset.layer, document.querySelectorAll('#layers [aria-checked=true]').length]), ['Rain', 'Clouds', '"cloud"', 'cloud', 1]);
  // Pressure by its lines over the colours of the other, whichever came first; the strip rests at times that both have.
  await hold('pressure'); await both('rain', 'pressure'); assert.deepEqual(await how(), ['alone', 'lines']); assert.ok(await shows('isobars') && await shows('isobars-edge') && !await shows('picture-under')); assert.match(await text('legend'), /Pressure, hPaA line every 2 hPa/);
  await pick('pressure'); await page.waitForFunction(() => A.state().shown?.layer === 'pressure' && !A.state().also); assert.ok(!await shows('isobars-edge') && await shows('picture') && !await page.isVisible('#second')); await hold('fresh24'); await both('pressure', 'fresh24');
  assert.deepEqual(await how(), ['lines', 'alone']); assert.equal(await page.evaluate(() => (A.state().stops[1] - A.state().stops[0]) / 36e5), 3, 'the steps of the fresh snow');
  // Lines of any map; the chip takes the second one away.
  await pick('temperature'); await hold('zero'); await both('temperature', 'zero'); assert.deepEqual(await how(), ['alone', 'lines']); assert.match(await text('legend'), /Freezing level, m/);
  await hold('storm'); await both('temperature', 'storm'); assert.deepEqual(await how(), ['lines', 'alone']); await pick('gusts'); await hold('storm'); await both('gusts', 'storm'); assert.deepEqual(await how(), ['lines', 'alone']);
  await pick('rain'); await hold('storm'); await both('rain', 'storm'); assert.ok(await shows('contours')); assert.ok(await page.evaluate(async () => { const { features } = await A.map.getSource('contours').getData(); return features.length > 0 && features.every(f => ['Possible', 'Likely'].includes(f.properties.text) && f.geometry.coordinates.every(([lon]) => lon > 10.3 && lon < 11.5)); }));
  await page.click('#second'); await page.waitForFunction(() => A.state().shown?.layer === 'rain' && !A.state().also); assert.ok(!await shows('contours') && !await page.isVisible('#extras'));
  // With a key instead; the moving wind leaves the colours to the other. Held again, a map goes.
  await page.click('#open-maps'); await page.click('[data-layer=motion]', { modifiers: ['Shift'] }); await both('rain', 'motion'); assert.deepEqual(await how(), ['alone', 'bare']); assert.ok(await page.isVisible('.wind-particles') && await page.isVisible('#variant'));
  await hold('rain'); await page.waitForFunction(() => A.state().layer === 'motion' && A.state().shown?.as === 'alone' && !A.state().second);
  // A hold that moves is a scroll; two lists for two choices.
  await page.click('#open-maps'); { const r = await page.locator('[data-layer=radar]').boundingBox(); await page.mouse.move(r.x + 20, r.y + 15); await page.mouse.down(); await page.mouse.move(r.x + 60, r.y + 15, { steps: 4 }); await page.waitForTimeout(600); assert.ok(await page.isVisible('#maps')); await page.mouse.move(r.x + 300, r.y - 300); await page.mouse.up(); } assert.equal(await page.evaluate(() => A.state().second), ''); if (await page.isVisible('#maps')) await page.keyboard.press('Escape');
  await hold('pollen'); await both('motion', 'pollen'); assert.deepEqual(await page.$$eval('#extras select:not([hidden])', all => all.map(s => s.getAttribute('aria-label'))), ['Wind height', 'Kind of pollen']); await page.selectOption('#variant-2', 'olive'); await page.waitForFunction(() => localStorage['aer:pollen'] === '"olive"'); await page.selectOption('#variant', '3000'); await page.waitForFunction(() => localStorage['aer:height'] === '3000');
  // The satellite has its own times: the forecast is that of the picture, and follows it.
  await pick('satellite'); await hold('pressure'); await both('satellite', 'pressure'); await page.waitForFunction(seen => A.state().also.time === seen || A.state().also.field, seenTime); assert.ok(await page.isVisible('#observed-times') && !await page.isVisible('#hours')); await page.waitForFunction(() => A.map.getLayer('satellite')); assert.ok(await under('satellite', 'isobars') && await shows('isobars-edge'));
  const pressedAt = () => page.evaluate(() => A.state().also.time); assert.equal(await pressedAt(), start * 1000, 'its first hour, not far'); assert.match(await text('legend'), /EUMETSAT.*Pressure, hPa/);
  // The radar leads, its rain over the satellite's picture.
  await hold('radar'); await both('satellite', 'radar'); await page.waitForFunction(() => A.map.getLayer('radar-a') && A.map.getLayer('satellite') && document.querySelectorAll('#observed-times .h').length === 22); assert.ok(await under('satellite', 'radar-a')); await page.waitForFunction(seen => A.observed.satellite.frame?.time === seen, seenTime);
  await page.waitForTimeout(300); await page.evaluate(() => { document.querySelector('#observed-times').scrollLeft = 44 * 6 + 22; }); await page.waitForFunction(() => A.observed.radar.index === 6 && Math.abs(A.observed.satellite.frame.time - A.observed.radar.frame.time) <= 5 * 6e4);
  // Kept for the next time.
  await reloadPage(); await view('map'); await page.waitForFunction(() => A.state().layer === 'satellite' && A.state().second === 'radar' && A.observed.radar?.frame); await pick('temperature'); await page.waitForFunction(() => A.state().shown?.layer === 'temperature' && !A.map.getLayer('radar-a') && !A.map.getLayer('satellite'));
  // Heights in feet: the lists, the legends, the lines and the hours.
  await view('options'); await page.check('[data-row=freezing]'); await page.selectOption('#unit-height', 'ft'); await view('forecast'); assert.match(await text('rows'), /0 °C, ft/); assert.match(await text('hours'), /7700/);
  await view('map'); await pick('wind'); await page.waitForFunction(() => A.state().shown?.layer === 'wind'); assert.deepEqual(await page.$$eval('#variant option', all => all.map(o => o.textContent)), ['Ground', '4,900 ft', '6,600 ft', '8,200 ft', '9,800 ft', '11,500 ft', '13,100 ft']);
  await pick('zero'); await page.waitForFunction(() => A.state().shown?.layer === 'zero'); assert.match(await text('legend'), /^Freezing level, ft2000700012000/); await pick('waves'); await page.waitForFunction(() => A.state().shown?.layer === 'waves'); assert.match(await text('legend'), /^Waves, ft361220/);
  await page.evaluate(async () => { (await import('/js/i18n.js')).setLanguage('de'); }); await pick('wind'); await page.waitForFunction(() => /13\.100 ft/.test(document.querySelector('#variant').textContent)); await hold('pressure'); await both('wind', 'pressure'); assert.equal(await text('second-name'), 'Druck'); assert.equal(await page.getAttribute('#second', 'title'), 'Druck entfernen');
  assert.deepEqual(errors, []);
  console.log('Aer, two maps: together, apart, their times, lines, and heights in feet.');
} finally { clearTimeout(deadline); await browser.close(); server.close(); }

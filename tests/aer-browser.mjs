// Aer's page with a made-up forecast: no request leaves the machine.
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
  // The days of other years, for the typical temperatures: 8 and -1, and 2 more in the forecasts archived.
  if (/\/\/(archive|historical-forecast)-api/.test(url) && q.get('daily')) { const from = Date.parse(q.get('start_date')) / 864e5, n = Date.parse(q.get('end_date')) / 864e5 - from + 1, by = /archive-api/.test(url) ? 0 : 2; return JSON.stringify({ daily: { time: Array(n).fill(''), temperature_2m_max: Array.from({ length: n }, (_, i) => 8 + by + i * 7 % 11 - 5), temperature_2m_min: Array.from({ length: n }, (_, i) => -1 + by + i * 7 % 11 - 5) } }); }
  // The days of the ensemble, two weeks of them: 6° warmer by day than the forecast is, 3° apart from the first to the last of the 51.
  if (/ensemble-api/.test(url) && q.get('daily')) { const days = Array.from({ length: 16 }, (_, i) => new Date(Date.parse(new Date(start * 1000).toLocaleDateString('sv', { timeZone: q.get('timezone') })) + i * 864e5).toISOString().slice(0, 10));
    return JSON.stringify({ daily: { time: days, ...Object.fromEntries(Array.from({ length: 51 }, (_, m) => m ? `_member${String(m).padStart(2, '0')}` : '').flatMap((of, m) => [[`temperature_2m_max${of}`, days.map(() => 13.5 + m * .06)], [`temperature_2m_min${of}`, days.map(() => m * .06)], [`precipitation_sum${of}`, days.map(() => m < 30 ? 2.4 : 0)]])) } }); }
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
  // OpenStreetMap's credit goes after five seconds; it stays on the credits' page.
  await page.waitForSelector('#map-credit', { state: 'hidden', timeout: 7000 }); assert.match(await page.textContent('#credits .sources'), /© OpenStreetMap contributors.*Mapterhorn/);
  const state = () => page.evaluate(() => { const s = A.state(); return { time: s.time, layer: s.layer, place: s.place, hours: s.hours.length, first: s.hours[0].t, last: s.hours.at(-1).t, maybe: s.hours.findIndex(h => h.maybe) }; });
  const text = id => page.textContent(`#${id}`), settle = f => page.waitForFunction(f);

  // The hours of the place (Rome's), wherever the reader is, and its numbers.
  const now = await state(), rome = t => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
  assert.equal(now.first, start * 1000); assert.ok((await text('when')).endsWith(rome(now.time)));
  // One button names the map; its list has them all, by touch or by keyboard, and closes on a choice or outside.
  assert.equal(await text('map-name'), 'Rain'); await page.click('#open-maps'); assert.equal(await page.locator('#layers [role=radio]').count(), 23); assert.deepEqual(await page.$$eval('#layers h3', all => all.map(h => `${h.textContent}: ${h.nextElementSibling.textContent}`)), ['Rain and storms: Rain', 'Sky: Satellite', 'Temperature: Temperature', 'Wind and pressure: Wind', 'Snow: Fresh snow in 24 hours', 'Air: Air quality', 'Sea: Waves', 'Other: Weather stations']);
  // No focus ring after a tap, even where the browser would draw one (Safari); with the keyboard there is.
  const ring = () => page.evaluate(() => [document.querySelector('#maps').classList.contains('tapped'), getComputedStyle(document.activeElement).outlineStyle, document.activeElement.dataset.layer]);
  assert.deepEqual(await ring(), [true, 'none', 'rain']); await page.keyboard.press('ArrowDown'); assert.deepEqual((await ring()).slice(0, 2), [false, 'solid']);
  await page.keyboard.press('Escape'); await page.focus('#open-maps'); await page.keyboard.press('Enter'); assert.deepEqual(await ring(), [false, 'solid', 'rain']);
  assert.ok(await page.evaluate(() => { const { bottom, right } = document.querySelector('#maps').getBoundingClientRect(), d = document.querySelector('#maps'); return bottom < innerHeight && right <= innerWidth && d.scrollHeight <= d.clientHeight && document.activeElement.dataset.layer === 'rain'; }));
  await page.keyboard.press('ArrowDown'); assert.equal(await page.evaluate(() => document.activeElement.dataset.layer), 'radar'); await page.mouse.click(380, 700); assert.ok(!await page.isVisible('#maps')); assert.equal((await state()).layer, 'rain');
  assert.equal(await text('now-number'), '9°'); assert.equal(await text('now-range'), '3–16°', 'the interval of 68 %'); assert.equal(await text('now-sky'), 'Light rain'); assert.match(await text('now-more'), /^0\.4 mm \(0–\d\.\d\) · 60% chance of rain · Wind 18 \(1[0-7]–[2-5]\d\) km\/h W, gusts 33$/);
  assert.match(await text('legend'), /Rain, mm\/h.*Chance.*WIDE, run of/);

  await view('forecast'); assert.ok(await page.isVisible('#view') && !await page.isVisible('#map'));

  // Under each hour, in the order of the labels: 12° that feel like 7° become the median, 9° like 4°.
  const column = id => page.$$eval(`${id} > :not(.hour, em, svg, u)`, all => all.map(e => e.textContent));
  assert.deepEqual(await column('#hours .h:nth-child(3)'), ['9°', '4°', '60%', '18/33', '445']); assert.deepEqual(await column('#rows'), ['°C', 'feels', 'chance', 'km/h', 'UV · air']);
  // Three more on request, remembered.
  const low = (await box('.ribbon')).bottom - (await box('.ribbon')).top; assert.ok(low < 160, `${low} px`);
  await view('options'); assert.ok(await page.isVisible('#options') && !await page.isVisible('#credits') && !await page.isVisible('header') && !await page.isVisible('#hours')); for (const name of ['visibility', 'freezing', 'humidity']) await page.check(`[data-row="${name}"]`);
  await page.click('#open-credits'); assert.ok(await page.isVisible('#credits .sources') && !await page.isVisible('#options')); assert.equal(await page.getAttribute('#views [data-view="options"]', 'aria-current'), 'true'); await page.click('#close-credits'); assert.ok(await page.isVisible('#options')); await view('forecast');
  assert.deepEqual((await column('#hours .h:nth-child(3)')).slice(5), ['2350', '60', '7.4']); assert.deepEqual((await column('#rows')).slice(5), ['0 °C, m', 'humid. %', 'visib. km']); assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage['aer:rows'])), ['freezing', 'humidity', 'visibility']); assert.equal((await state()).time, now.first);
  const tops = id => page.$$eval(`${id} > :not(em)`, all => all.map(e => Math.round(e.getBoundingClientRect().top))), rows = await tops('#rows'), cells = await tops('#hours .h:nth-child(3)'); assert.ok(rows.length === cells.length && rows.every((y, i) => Math.abs(y - cells[i]) <= 1), `${rows} / ${cells}`);
  assert.ok((await box('#rows')).width < 75, 'the labels leave the hours in sight');
  assert.equal(await page.$eval('#view', e => getComputedStyle(e).userSelect), 'none');

  // One model: its numbers for its hours, the median after them; what it lacks stays.
  const options = () => page.$$eval('#model option', all => all.map(o => o.textContent));
  assert.deepEqual(await options(), ['Median of 3 models · 9°', 'ICON-D2 (DWD) · 16°', 'ICON-EU (DWD) · 9°', 'IFS (ECMWF) · -3°']);
  await page.selectOption('#model', 'icon_d2'); await settle(() => A.state().hours[0].temperature === 16);
  assert.equal(await text('now-number'), '16°'); assert.equal(await text('now-sky'), 'Clear sky', 'its own dry hour, though it has no code'); assert.match(await text('now-more'), /60% chance.*Wind 44/);
  await page.evaluate(() => A.setTime(A.state().hours[12].t));
  assert.equal(await text('now-number'), '3°'); assert.deepEqual(await options(), ['Median of 2 models · 3°', 'ICON-D2: not at this time', 'ICON-EU (DWD) · 9°', 'IFS (ECMWF) · -3°']);
  assert.equal(await page.inputValue('#model'), 'icon_d2');
  // One that does not load leaves the page as it was.
  meteoDown = true; await page.selectOption('#model', 'icon_eu'); await settle(() => document.querySelector('#view-note').textContent === 'The forecast did not load');
  assert.equal(await page.inputValue('#model'), 'icon_d2'); assert.equal(await text('now-number'), '3°'); meteoDown = false;
  await page.selectOption('#model', ''); await settle(() => A.state().hours[0].temperature === 9); await page.click('#to-now');

  await view('map'); await settle(() => A.state().shown?.amount);
  // The mountains are over the colours, but under the clouds (below).
  const under = (a, b) => page.evaluate(([a, b]) => { const ids = A.map.getStyle().layers.map(l => l.id); return ids.indexOf(a) < ids.indexOf(b); }, [a, b]); assert.ok(await under('picture', 'relief'));
  // Rain is drawn east of 11° E, and its texture is thinner over the west.
  const share = () => page.evaluate(() => { const c = A.map.getSource('picture').getCanvas(), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, b = A.map.getBounds(), sum = [0, 0], n = [0, 0], blue = [0, 0]; for (let i = 0; i < d.length; i += 4) { const lon = b.getWest() + (i / 4 % c.width) / c.width * (b.getEast() - b.getWest()), k = lon > 11.3 ? 1 : lon < 10.7 ? 0 : -1; if (k < 0) continue; n[k]++; if (d[i + 3] > 110) { sum[k]++; blue[k] += d[i]; } } return { west: sum[0] / n[0], east: sum[1] / n[1], red: blue.map((v, k) => v / sum[k]) }; });
  const wet = await share();
  assert.ok(Math.abs(wet.west - .588) < .08 && Math.abs(wet.east - .588) < .08, `60 % covers ${wet.west}, ${wet.east}`); assert.ok(wet.red[0] > wet.red[1] + 60, 'the lightest blue where the forecast is dry');

  // Scrolling the hours moves everything; past the last amounts only the chance.
  await page.waitForTimeout(200); // just after a jump the strip's own scrolling is ignored
  await page.evaluate(() => { document.querySelector('#hours').scrollLeft = 44 * 30 + 22; });
  await settle(() => A.state().time === A.state().hours[30].t && A.state().shown.chance && !A.state().shown.amount);
  assert.doesNotMatch(await text('legend'), /Rain, mm/);
  // The maps are hourly: with the map the strip stops on the hours, and so does the time.
  await page.evaluate(() => { document.querySelector('#hours').scrollLeft = 44 * 20 + 33; });
  await settle(() => A.state().moment === A.state().hours[20].t && document.querySelector('#hours').scrollLeft === 44 * 20 + 22); assert.ok((await text('when')).endsWith(':00'));
  // Where the map has fewer times (the chance, every 6 hours), it stops at those only.
  await page.evaluate(() => { document.querySelector('#hours').scrollLeft = 44 * 34 + 22; }); await settle(() => A.state().mapTime === A.state().hours[0].t + 36 * 36e5 && document.querySelector('#hours').scrollLeft === 44 * 36 + 22);
  assert.deepEqual(await page.$$eval('#hours .h', all => [24, 25, 30, 34, 36].map(i => all[i].classList.contains('off'))), [false, true, false, true, false]);
  // Between two hours the sky's time runs on; the numbers keep the nearest hour.
  await view('forecast'); await page.waitForTimeout(200);
  await page.evaluate(() => { document.querySelector('#hours').scrollLeft = 44 * 30 + 33; });
  await settle(() => A.state().moment === A.state().hours[30].t + 9e5); assert.ok(await page.evaluate(() => A.state().time === A.state().hours[30].t && !A.state().live)); assert.ok((await text('when')).endsWith(':15'));
  // Far ahead: no sky, no temperature.
  await page.evaluate(i => A.setTime(A.state().hours[i + 3].t), now.maybe);
  await settle(() => document.querySelector('#view').classList.contains('far'));
  assert.equal(await text('now-number'), '60%'); assert.equal(await text('now-more'), '31 of 51 forecasts have rain'); assert.ok(await page.isDisabled('#model')); assert.equal(await text('now-range'), ''); assert.equal(await text('view-note'), 'Too far ahead to draw the sky');
  assert.ok(now.last > start * 1000 + 9 * 864e5);
  // A day: its noon there. Now: back.
  await view('forecast');
  await page.click('.d:nth-of-type(2)'); assert.ok((await text('when')).endsWith('12:00')); assert.equal(await page.getAttribute('.d:nth-of-type(2)', 'aria-current'), 'true');
  // The day's amount and its chance are of the ensemble where few models have the whole day; its interval is of the models, here far apart.
  assert.match(await text('days'), /2\.4 mm\s*0(\.\d)?–\d+(\.\d)? mm\s*≥ 1 mm: 59%/);
  // Its chart opens under it: a tap goes to an hour, a finger along it too, and another tap on the day closes it.
  assert.equal(await page.getAttribute('.d:nth-of-type(2)', 'aria-expanded'), 'true'); assert.equal(await page.$eval('#days .chart', e => e.previousElementSibling.dataset.day === document.querySelector('.d:nth-of-type(2)').dataset.day), true);
  assert.deepEqual(await page.evaluate(() => ['.temperature .main', '.temperature .band:not(.likely)', '.temperature .band.likely', '.rain .bar', '.rain .whisker.likely', '.wind .band.likely', '.wind .main', '.wind .gusts', '.cursor[visibility=visible]'].map(s => document.querySelectorAll(`#days .chart ${s}`).length > 0)), Array(9).fill(true));
  assert.match(await text('days'), /Only 2 models have this whole day/);
  const drawnChart = await page.locator('#days .chart svg').boundingBox(), tapAt = share => [drawnChart.x + drawnChart.width * share, drawnChart.y + 60]; await page.mouse.click(...tapAt(.99)); assert.ok((await text('when')).endsWith('23:00'), await text('when'));
  await page.mouse.move(...tapAt(.8)); await page.mouse.down(); await page.mouse.move(...tapAt(.5), { steps: 4 }); await page.mouse.move(...tapAt(.09), { steps: 4 }); await page.mouse.up(); assert.ok((await text('when')).endsWith('00:00'), await text('when')); assert.equal(await page.locator('#days .chart').count(), 1);
  await page.click('.d:nth-of-type(2)'); assert.equal(await page.locator('#days .chart').count(), 0); assert.ok((await text('when')).endsWith('00:00'), 'closing it leaves the time'); await page.click('.d:nth-of-type(2)'); assert.ok((await text('when')).endsWith('12:00')); await page.click('.d:nth-of-type(2)');
  // The next two weeks, under the days: a tap tells a day's numbers, in the time shown nothing changes.
  await settle(() => document.querySelectorAll('#outlook circle').length >= 26); const daysAhead = await page.locator('#outlook circle').count() / 2; assert.ok(daysAhead === 14 || daysAhead === 15, String(daysAhead)); assert.equal(await page.locator('#outlook .split').count(), 1); assert.equal(await page.locator('#outlook .likelihood').count(), daysAhead); assert.equal(await page.locator('#days .maybe').count(), 0); assert.match(await page.textContent('#outlook .sure'), /^Confidence intervals: 68% 95%$/);
  // The size of the text: normal at first, and small as it was; the chart of two weeks makes room for it.
  { const sizes = () => page.evaluate(() => { const px = s => parseFloat(getComputedStyle(document.querySelector(s)).fontSize); return [px('.h .hour'), px('#outlook .name text'), px('#outlook .grid + text'), document.querySelector('#outlook .name text').textContent.length]; });
    await page.waitForSelector('#outlook svg', { state: 'attached' }); assert.deepEqual(await sizes(), [13, 14.5, 13, 1]);
    const choose = size => page.evaluate(v => { const b = document.querySelector('#text-size'); b.value = v; b.dispatchEvent(new Event('change')); }, size);
    await choose('small'); assert.deepEqual(await sizes(), [12, 11, 11, 3]); assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('aer:text'))), 'small'); await choose('normal'); assert.deepEqual(await sizes(), [13, 14.5, 13, 1]); }
  // The typical temperatures, only where they are wanted: two lines in their bands, and how a day compares.
  { const lines = () => page.locator('#outlook path.typical').count(), tick = on => page.evaluate(v => { const b = document.querySelector('#typical'); b.checked = v; b.dispatchEvent(new Event('change')); }, on); assert.equal(await lines(), 0);
    const before = asked; await tick(true); await settle(() => document.querySelectorAll('#outlook path.typical').length === 2); assert.ok(asked - before >= 22 && asked - before <= 26, String(asked - before)); assert.match(await text('outlook'), /typical for these days, 20\d\d–20\d\d/);
    await page.locator('#outlook svg').click({ position: { x: 200, y: 60 } }); assert.equal(await page.locator('#outlook path.season').count(), 2); assert.match(await page.textContent('#outlook .than'), /^Typical: highest 10° \(\d+–\d+°\), lowest 1° \(−\d+ – \d+°\)\. Forecast: highest much colder than usual, lowest usual for these days\.$/);
    if (process.env.SHOTS) { await page.evaluate(() => document.querySelector('#outlook').scrollIntoView()); await page.screenshot({ path: `${process.env.SHOTS}/typical.png` }); }
    await tick(false); assert.equal(await lines(), 0); const then = asked; await tick(true); await settle(() => document.querySelectorAll('#outlook path.typical').length === 2); assert.equal(asked, then, 'kept'); await tick(false); }
  const shownThen = await text('when'), fortnight = await page.locator('#outlook svg').boundingBox(); await page.locator('#outlook svg').click({ position: { x: fortnight.width - 12, y: 60 } });
  assert.match(await page.textContent('#outlook .told'), /highest \d+° \(\d+–\d+°\), lowest .*° \(.*\) · Rain 2\.4 mm \(0–2\.4\) · ≥ 1 mm: 59%$/); assert.equal(await text('when'), shownThen); assert.ok(await page.evaluate(() => document.querySelector('main').scrollWidth <= innerWidth));
  await page.click('#to-now'); assert.equal((await state()).time, now.first);
  // Now is the present, to the minute, and goes on with it.
  assert.ok(await page.evaluate(() => A.state().live && Math.abs(A.state().moment - Date.now()) < 5e3));
  assert.ok(await page.evaluate(() => { const real = Date.now, before = A.state().moment; Date.now = () => real() + 5 * 6e4; document.dispatchEvent(new Event('visibilitychange')); const gone = A.state().moment - before; Date.now = real; return gone >= 5 * 6e4 && A.state().live; })); await page.click('#to-now');
  // Playing advances, and stops.
  await page.click('#play'); await settle(() => A.state().time > A.state().hours[0].t); await page.click('#play'); const held = (await state()).time; await page.waitForTimeout(900); assert.equal((await state()).time, held);

  // Wind.
  const pick = async name => { await page.click('#open-maps'); await page.click(`[data-layer="${name}"]`); assert.ok(!await page.isVisible('#maps')); };
  await view('map');
  await pick('wind'); await settle(() => A.state().shown?.wind);
  assert.equal(await page.evaluate(() => A.map.getLayoutProperty('picture', 'visibility')), 'none'); assert.match(await text('legend'), /Wind, km\/h/);
  // The other fields; the legend follows.
  await pick('temperature'); await settle(() => A.state().shown?.layer === 'temperature'); assert.match(await text('legend'), /Temperature, °C−20.*WIDE/);
  await pick('cloud'); await settle(() => A.state().shown?.layer === 'cloud'); assert.match(await text('legend'), /Low cloud.*Middle and high cloud/); assert.ok(await under('relief', 'picture'));
  await pick('snow'); await settle(() => A.state().shown?.layer === 'snow'); assert.match(await text('legend'), /Snow, cm/);
  // The wind in motion: its particles, over its speed; none in another view, and again on coming back.
  const drifting = () => page.evaluate(async limit => { const c = document.querySelector('.wind-particles'); if (!c || c.hidden || !c.width) return false; const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }), g = copy.getContext('2d', { willReadFrequently: true }); for (let n = 0; n < 12; n++) { await new Promise(requestAnimationFrame); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > limit) return true; } return false; }, 60);
  await pick('motion'); await settle(() => A.state().shown?.layer === 'motion'); assert.match(await text('legend'), /Wind, km\/h.*WIDE/); await page.waitForTimeout(500); assert.ok(await drifting());
  await view('forecast'); assert.ok(!await drifting()); await view('map'); await page.waitForTimeout(700); assert.ok(await drifting());
  // The wind at a height: its own arrows, every 3 hours, for both maps of the wind, and remembered; the other maps have no heights.
  await page.selectOption('#variant', '3000'); await settle(() => document.querySelectorAll('#hours .between').length === 16); assert.equal(await page.evaluate(() => A.state().stops[1] - A.state().stops[0]), 36e5); await pick('wind');
  await settle(async () => (await A.map.getSource('wind').getData()).features.every(f => Math.abs(f.properties.speed - 80) < 2)); assert.match(await text('legend'), /2060120/, 'sizes for a height');
  // An arrow every 22 to 44 pixels, every other row half a cell aside; longer up to 150 km/h.
  const laid = await page.evaluate(async () => { const all = (await A.map.getSource('wind').getData()).features.map(f => A.map.project(f.geometry.coordinates)), rows = [...new Set(all.map(p => Math.round(p.y)))].sort((a, b) => a - b), row = y => all.filter(p => Math.round(p.y) === y).map(p => p.x).sort((a, b) => a - b), [a, b] = rows.slice(3, 5).map(row), { arrowLength } = await import('/terra/wind-arrows.js'); return { wide: a[1] - a[0], tall: rows[4] - rows[3], aside: Math.abs((b[0] - a[0]) / (a[1] - a[0])) % 1, lengths: [5, 20, 60, 120, 150].map(arrowLength) }; });
  assert.ok(laid.wide > 21 && laid.wide < 45 && Math.abs(laid.tall - laid.wide) < 2 && Math.abs(laid.aside - .5) < .05 && laid.lengths.every((v, i, all) => !i || v > all[i - 1] + 2), JSON.stringify(laid)); assert.deepEqual(await page.evaluate(() => [localStorage['aer:height'], document.querySelector('#variant').selectedOptions[0].textContent]), ['3000', '3,000 m']);
  await pick('fog'); await settle(() => A.state().shown?.layer === 'fog'); assert.ok(!await page.isVisible('#variant')); assert.match(await text('legend'), /^Low overcastPoor visibilityFogWIDE/); assert.ok(await under('relief', 'picture'));
  await pick('motion'); assert.ok(await page.isVisible('#variant')); await page.selectOption('#variant', '0'); await settle(() => A.state().shown?.layer === 'motion' && !document.querySelector('#hours .between'));
  await pick('zero'); await settle(() => A.state().shown?.layer === 'zero'); assert.match(await text('legend'), /^Freezing level, m500.*3500WIDE/); assert.ok(await under('picture', 'relief'));
  await pick('sun24'); await settle(() => A.state().shown?.layer === 'sun24'); assert.match(await text('legend'), /^Sunshine, h.*(\w{3} \d\d:00) – (?!\1)\w{3} \d\d:00WIDE/); await pick('motion'); await settle(() => A.state().shown?.layer === 'motion');
  // Pressure: lines from south to north, every 2 hPa, the fine ones from near, gone with another map; and the letters of the language.
  const shows = id => page.evaluate(id => !!A.map.getLayer(id) && A.map.getLayoutProperty(id, 'visibility') !== 'none', id);
  await pick('pressure'); await settle(() => A.state().shown?.layer === 'pressure'); assert.match(await text('legend'), /^Pressure, hPa985.*1035WIDE/); assert.ok(!await page.isVisible('#variant') && await under('picture', 'relief') && await shows('isobars') && await shows('isobars-fine'));
  assert.deepEqual(await page.evaluate(async () => { const { features } = await A.map.getSource('isobars').getData(), line = features.find(f => f.properties.text === '1012'); return [features.length, line.properties.main, line.geometry.coordinates.every(([lon]) => Math.abs(lon - 12) < .3)]; }), [12, true, true]);
  await pick('air'); await settle(() => A.state().shown?.layer === 'air'); assert.ok(!await shows('isobars') && !await shows('centres')); assert.match(await text('legend'), /^Air quality index20.*100WIDE/);
  await pick('dust'); await settle(() => A.state().shown?.layer === 'dust'); assert.match(await text('legend'), /^Dust, µg\/m³.*No dust here/);
  // Pollen: all kinds, or one, remembered; the same list serves the heights of the wind.
  await pick('pollen'); await settle(() => A.state().shown?.layer === 'pollen'); assert.match(await text('legend'), /^WeakMediumStrongVery strong(\w{3} \d\d:00) – (?!\1)\w{3} \d\d:00WIDE/);
  assert.deepEqual(await page.evaluate(() => { const v = document.querySelector('#variant'); return [v.getAttribute('aria-label'), v.options.length, v.selectedOptions[0].textContent]; }), ['Kind of pollen', 7, 'All kinds']);
  await page.selectOption('#variant', 'olive'); await settle(() => /No pollen here/.test(document.querySelector('#legend').textContent)); assert.equal(await page.evaluate(() => localStorage['aer:pollen']), '"olive"');
  await page.selectOption('#variant', 'birch'); await settle(() => /No forecast here at this time/.test(document.querySelector('#legend').textContent)); await page.selectOption('#variant', '');
  // Waves: arrows over the sea only, towards where they go; no sea at all says so.
  await pick('waves'); await settle(() => A.state().shown?.layer === 'waves'); assert.match(await text('legend'), /^Waves, m1.*WIDE/); assert.ok(!await page.isVisible('#variant') && await shows('wind'));
  assert.ok(await page.evaluate(async () => { const { features } = await A.map.getSource('wind').getData(); return features.length > 3 && features.every(f => f.geometry.coordinates[0] > 11 && f.properties.direction === 270 && f.properties.speed === 20); }));
  await pick('sea'); await settle(() => A.state().shown?.layer === 'sea'); assert.match(await text('legend'), /^Sea, °C.*No sea here/); assert.ok(!await shows('wind')); await pick('motion'); await settle(() => A.state().shown?.layer === 'motion');
  // The legend, at the bottom right, folds into its arrow and stays so.
  const right = await page.evaluate(() => innerWidth - document.querySelector('#legend-box').getBoundingClientRect().right); assert.equal(right, 10);
  await page.click('#fold-legend'); assert.ok(!await page.isVisible('#legend') && await page.isVisible('#fold-legend')); assert.equal(await page.evaluate(() => localStorage['aer:folded']), 'true'); await page.click('#fold-legend'); assert.ok(await page.isVisible('#legend'));
  // The radar: two hours back and 90 minutes ahead, on a strip of its own; Now is the latest, the other maps keep their time.
  const before = (await state()).time; await pick('radar'); assert.ok(!await drifting() && !await page.isVisible('#hours')); await settle(() => document.querySelectorAll('#observed-times .h').length === 22);
  const frame = () => page.evaluate(() => [A.observed.radar.index, document.querySelector('#observed-times').scrollLeft / 44 - .5]), latest = rome(radarTime); assert.deepEqual(await frame(), [12, 12]); assert.ok((await text('when')).endsWith(latest), await text('when'));
  await settle(() => /Measured by radars.*OPERA\) are not available.*Radar-DPC/.test(document.querySelector('#legend').textContent)); await settle(() => ['radar-a', 'radar-b'].some(id => A.map.getPaintProperty(id, 'raster-opacity') === 1));
  assert.ok(radarTiles > 0); assert.ok(await page.evaluate(() => { const ids = A.map.getStyle().layers.map(l => l.id); return ids.indexOf('radar-a') < ids.indexOf('relief') && A.map.getLayoutProperty('picture', 'visibility') === 'none'; }));
  // Lightning over it, under the names: flashes everywhere, so all of the last ten minutes; none on the forecast, and back again without asking anew.
  const crosses = () => page.evaluate(async () => { const s = A.map.getSource('lightning'); return s && [...new Set((await s.getData()).features.map(f => f.properties.kind))].join(); });
  await settle(() => /Lightning, 10 min30 min/.test(document.querySelector('#legend').textContent)); assert.equal(await crosses(), 'recent'); assert.ok(await under('lightning', 'villages') && await under('borders', 'lightning')); assert.equal(strikes.length, 3);
  assert.ok(strikes.every(url => Date.parse(url.split(',').at(-1)) <= start * 1000 - 3e5), strikes[0]);
  await page.waitForTimeout(200); await page.evaluate(() => { document.querySelector('#observed-times').scrollLeft = 44 * 15.3 + 22; }); await settle(() => A.observed.radar.index === 15 && document.querySelector('#observed-times').scrollLeft === 44 * 15 + 22); assert.match(await text('legend'), /Forecast, \+30 min/); assert.doesNotMatch(await text('legend'), /Lightning/); assert.equal(await crosses(), ''); assert.ok((await text('when')).endsWith(rome(radarTime + 18e5)));
  await page.focus('#observed-times'); await page.keyboard.press('ArrowLeft'); assert.equal((await frame())[0], 14); await page.click('#to-now'); assert.deepEqual(await frame(), [12, 12]); await settle(() => /Lightning/.test(document.querySelector('#legend').textContent)); assert.equal(await crosses(), 'recent'); assert.equal(strikes.length, 3);
  await page.click('#play'); await settle(() => A.observed.radar.index > 12); assert.equal(await page.getAttribute('#play', 'aria-label'), 'Pause');
  // The satellite on the same strip: one picture a moment, under the borders and over the relief; kept when played again; asked anew for another view.
  await pick('satellite'); assert.equal(await page.getAttribute('#play', 'aria-label'), 'Play'); await settle(() => A.map.getLayer('satellite') && document.querySelectorAll('#observed-times .h').length === 13);
  assert.deepEqual(await page.evaluate(() => [!!A.map.getLayer('radar-a'), A.observed.satellite.index, A.observed.radar.frame.time === A.observed.satellite.frame.time]), [false, 12, false]);
  assert.ok((await text('when')).endsWith(rome(seenTime))); assert.match(await text('legend'), /^Fog and low cloud at night.*EUMETSAT/); assert.deepEqual([pictures.size, await under('relief', 'satellite'), await under('satellite', 'shores')], [1, true, true]);
  const [one] = pictures, size = new URL(one).searchParams; assert.ok(size.get('time') === new Date(seenTime).toISOString().replace('.000', '') && +size.get('width') < 900, one);
  await page.focus('#observed-times'); await page.keyboard.press('ArrowLeft'); await settle(() => A.observed.satellite.index === 11); assert.ok((await text('when')).endsWith(rome(seenTime - 6e5)));
  await page.click('#play'); await settle(() => A.observed.satellite.index === 1); await page.click('#play'); assert.ok(pictures.size >= 4 && pictures.size <= 6, String(pictures.size));
  await page.evaluate(() => A.map.jumpTo({ center: [-100, 40] })); await settle(() => /does not see this place/.test(document.querySelector('#legend').textContent) && !A.map.getLayer('satellite')); await page.evaluate(() => A.map.jumpTo({ center: [11, 46] })); await settle(() => A.map.getLayer('satellite') && !/does not see/.test(document.querySelector('#legend').textContent));
  strikesDown = true; await pick('radar'); await page.click('#to-now'); await settle(() => /The lightning is not available/.test(document.querySelector('#legend').textContent)); assert.equal(await crosses(), ''); strikesDown = false;
  await settle(() => document.querySelectorAll('#observed-times .h').length === 22 && !A.map.getLayer('satellite'));
  // Gusts from the wind's files; the totals say their 24 hours; storms by their risk, or that there are none.
  await pick('gusts'); await settle(() => A.state().shown?.layer === 'gusts'); assert.equal(await page.getAttribute('#play', 'aria-label'), 'Play'); assert.equal((await state()).time, before); assert.ok(await page.isVisible('#hours') && !await page.evaluate(() => !!A.map.getLayer('radar-a') || !!A.map.getLayer('lightning'))); assert.match(await text('legend'), /Gusts, km\/h.*WIDE/); assert.equal(await text('map-name'), 'Gusts');
  await pick('rain24'); await settle(() => A.state().shown?.layer === 'rain24'); assert.match(await text('legend'), /Rain, mm.*(\w{3} \d\d:00) – (?!\1)\w{3} \d\d:00WIDE/);
  await pick('fresh24'); await settle(() => A.state().shown?.layer === 'fresh24'); assert.match(await text('legend'), /Fresh snow, cm.*No fresh snow here/);
  await pick('storm'); await settle(() => A.state().shown?.layer === 'storm'); assert.match(await text('legend'), /PossibleLikelyExpected.*WIDE/); assert.doesNotMatch(await text('legend'), /No thunder/);
  assert.equal(await page.evaluate(() => A.map.getLayoutProperty('wind', 'visibility')), 'none');
  // Pressure every 3 hours, with the hours in between a little fainter: they are drawn too, in proportion.
  await pick('pressure'); await settle(() => A.state().shown?.layer === 'pressure'); await page.evaluate(() => A.setTime(A.state().hours[7].t));
  assert.deepEqual(await page.evaluate(() => [(A.state().mapTime - A.state().hours[0].t) / 36e5, ...[6, 7, 8, 9, 30].map(i => document.querySelectorAll('#hours .h')[i].classList.contains('between'))]), [7, false, true, true, false, false]);
  // Under a finger the time runs freely, and the map with it, without the lines' numbers; let go, it goes to the nearest hour. Held still, it stays.
  const finger = type => page.evaluate(type => document.querySelector('#hours').dispatchEvent(new Event(type)), type), drag = async cell => page.evaluate(cell => { const e = document.querySelector('#hours'); e.style.scrollSnapType = 'none'; e.scrollLeft = 44 * cell + 22; }, cell), unhand = () => page.evaluate(() => { document.querySelector('#hours').style.scrollSnapType = ''; });
  await page.waitForTimeout(200); await finger('touchstart'); await drag(7.4); await settle(() => A.state().shown?.layer === 'pressure' && A.map.getLayoutProperty('isobar-names', 'visibility') === 'none'); await page.waitForTimeout(300);
  const free = await page.evaluate(() => (A.state().mapTime - A.state().hours[0].t) / 36e5); assert.ok(Math.abs(free - 7.4) < .03, String(free)); assert.match(await text('when'), /:2\d$/);
  await finger('touchend'); await unhand(); await settle(() => A.state().mapTime === A.state().hours[7].t && document.querySelector('#hours').scrollLeft === 44 * 7 + 22 && A.map.getLayoutProperty('isobar-names', 'visibility') === 'visible');
  // Played, it glides; a pause runs on to the next hour.
  const seen = await page.evaluate(async () => { const times = []; document.querySelector('#play').click(); for (const from = performance.now(); performance.now() - from < 1000;) { await new Promise(requestAnimationFrame); times.push((A.state().mapTime - A.state().hours[0].t) / 36e5); } document.querySelector('#play').click(); return times; });
  assert.ok(seen.filter(v => v % 1).length > 5 && seen.every((v, i) => !i || v >= seen[i - 1] && v - seen[i - 1] < .3), seen.join()); assert.equal(await page.getAttribute('#play', 'aria-label'), 'Play');
  await settle(() => !document.querySelector('#hours').classList.contains('gliding')); const rested = await page.evaluate(() => [(A.state().mapTime - A.state().hours[0].t) / 36e5, (document.querySelector('#hours').scrollLeft - 22) / 44]); assert.ok(rested[0] % 1 === 0 && rested[0] === Math.ceil(seen.at(-1)) && rested[1] === rested[0], rested.join());
  // The maps that are not blended show one of their own times all the way, under a cursor just as free.
  await pick('rain24'); await settle(() => A.state().shown?.layer === 'rain24'); await page.evaluate(() => A.setTime(A.state().hours[3].t)); await page.waitForTimeout(200); await finger('touchstart'); await drag(4.8); await page.waitForTimeout(300);
  assert.deepEqual(await page.evaluate(() => [(A.state().mapTime - A.state().hours[0].t) / 36e5, Math.round((document.querySelector('#hours').scrollLeft - 22) / 4.4) / 10]), [6, 4.8]); await finger('touchend'); await unhand(); await settle(() => document.querySelector('#hours').scrollLeft === 44 * 6 + 22);
  // Fresh snow every 3 hours, storms every half hour: the strip, the arrows and the time shown follow the map's own.
  const stands = () => page.evaluate(() => (A.state().mapTime - A.state().hours[0].t) / 36e5), at = () => page.$eval('#hours', e => (e.scrollLeft - 22) / 44), arrow = async () => { await page.focus('#hours'); await page.keyboard.press('ArrowRight'); };
  await pick('fresh24'); await settle(() => A.state().shown?.layer === 'fresh24'); await page.evaluate(() => A.setTime(A.state().hours[7].t)); assert.equal(await stands(), 6); await arrow(); assert.equal(await stands(), 9); assert.equal(await at(), 9);
  await pick('storm'); await settle(() => A.state().shown?.layer === 'storm'); await arrow(); assert.equal(await stands(), 9.5); assert.ok((await text('when')).endsWith(':30')); assert.equal(await at(), 9.5);
  await page.waitForTimeout(200); await page.evaluate(() => { document.querySelector('#hours').scrollLeft = 44 * 3.4 + 22; }); await settle(() => A.state().mapTime === A.state().hours[0].t + 3.5 * 36e5); await settle(() => document.querySelector('#hours').scrollLeft === 44 * 3.5 + 22);
  await pick('snow'); await settle(() => A.state().shown?.layer === 'snow' && A.state().mapTime === A.state().hours[3].t); await page.click('#to-now');
  await page.evaluate(() => A.setTime(A.state().hours.at(-1).t)); await settle(() => /Only the chance/.test(document.querySelector('#legend').textContent)); await page.click('#to-now');
  await pick('rain'); await settle(() => A.state().shown?.amount || A.state().shown?.chance);

  // An hour later, back on screen: the hours move on without clearing the page; a later time stays.
  const later = async () => { await page.evaluate(() => { const real = Date.now.bind(Date); Date.now = () => real() + 3600e3; window.cleared = false; new MutationObserver(() => { window.cleared ||= !document.querySelector('#hours .h'); }).observe(document.querySelector('#hours'), { childList: true }); document.dispatchEvent(new Event('visibilitychange')); }); };
  asked = 0; await later(); await settle(() => A.state().loaded === Math.floor(Date.now() / 36e5) * 36e5);
  const next = await state(); assert.equal(next.first, now.first + 36e5); assert.equal(next.time, next.first, 'now moves on'); assert.ok(next.maybe > 0 && asked > 0); assert.equal(await page.evaluate(() => window.cleared), false);
  await page.evaluate(() => A.setTime(A.state().hours[5].t)); const kept = (await state()).time; await later(); await settle(() => A.state().loaded === Math.floor(Date.now() / 36e5) * 36e5);
  assert.equal((await state()).time, kept, 'a chosen time stays');
  // Without a connection the hours gone by still go.
  meteoDown = true; await later(); await settle(f => A.state().hours[0].t === Math.floor(Date.now() / 36e5) * 36e5); assert.ok(await page.evaluate(() => A.state().loaded < A.state().hours[0].t)); meteoDown = false;
  await page.reload(); await page.evaluate(async () => { window.A = await import('/aer/app.js'); }); await settle(() => A.state().hours.length);

  // Search: a name is text, never markup; the clock becomes the place's.
  await page.click('#open-search'); await page.fill('#search-input', 'athi'); await page.waitForSelector('#search-results button');
  assert.equal(await page.textContent('#search-results b'), 'Athína <b>'); await page.click('#search-results button');
  await settle(() => A.state().place.lat === 37.98 && A.state().hours.length);
  assert.equal(await text('place-name'), 'Athína <b>'); assert.ok(new Date(await page.evaluate(() => A.state().moment)).toLocaleTimeString('en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit' }) === (await text('when')).slice(-5));
  // The lens widens into a bar over the page; Escape, the cross and a tap outside close it.
  const closed = () => settle(() => document.querySelector('.field').getBoundingClientRect().width === 40);
  await closed(); await page.click('#open-search'); await settle(() => document.querySelector('.field').getBoundingClientRect().width === 370); assert.equal(await page.evaluate(() => document.activeElement.id), 'search-input');
  if (process.env.SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS}/search.png` }); }
  await page.keyboard.press('Escape'); await closed(); await page.click('#place-name'); await page.click('#close-search'); await closed(); await page.click('#open-search'); await page.mouse.click(200, 700); await closed(); assert.ok(!await page.isVisible('#search-input'));
  // Coordinates, and the recent searches when nothing is typed.
  await page.click('#open-search'); assert.equal(await page.textContent('#search-hint'), 'Recent searches'); assert.equal(await page.textContent('#search-results'), 'Athína <b>Town or village · Greece');
  // OpenStreetMap's map to tap: two taps only zoom, one chooses and closes it; the cross leaves the place.
  const ready = () => settle(() => A.picker?.map.isStyleLoaded()), centre = async () => { const b = await page.locator('#picker-map').boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await page.click('#open-picker'); await ready(); await closed(); if (process.env.SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS}/picker.png` }); }
  await page.mouse.dblclick(...await centre()); await settle(() => A.picker.map.getZoom() > 8.9 && !A.picker.map.isZooming()); await page.waitForTimeout(500); assert.ok(await page.isVisible('#picker')); assert.equal((await state()).place.lat, 37.98);
  await page.click('#picker .close'); await settle(() => A.picker === null); assert.equal((await state()).place.lat, 37.98);
  await page.click('#open-search'); await page.fill('#search-input', 'a'); assert.ok(!await page.isVisible('#open-picker')); await page.fill('#search-input', ''); await page.click('#open-picker'); await ready();
  { const [x, y] = await centre(); await page.mouse.click(x + 60, y); } await settle(() => A.picker === null && A.state().place.lon > 23.8 && A.state().hours.length); assert.equal((await state()).place.name, null); assert.ok(!await page.isVisible('#picker'));
  await page.click('#open-search');
  await page.fill('#search-input', '45.8835, 10.8415'); await page.click('#search-results button'); await settle(() => A.state().place.lat === 45.8835 && A.state().hours.length);
  // Here, from the bar at the top.
  await page.click('#here'); await settle(() => A.state().place.lat === 46.07 && A.state().hours.length); assert.equal(await text('place-name'), 'My location'); assert.ok(await page.isEnabled('#here'));
  // A tap on the map.
  await view('map'); await settle(() => A.map?.isStyleLoaded()); await page.mouse.click(120, 200); await settle(() => A.state().place.lat !== 46.07 && A.state().hours.length); assert.equal((await state()).place.name, null); assert.match(await text('place-name'), /\d/);
  // Neither the position nor the tap is a search.
  await page.click('#open-search'); assert.equal(await page.locator('#search-results button').count(), 2); assert.ok(!await page.isVisible('#open-picker')); if (process.env.SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS}/search-map.png` }); } await page.keyboard.press('Escape');

  // Favourites: the star asks a name for a point without one, the row changes place and keeps the time.
  const row = () => page.$$eval('#favourites button', all => all.map(b => [b.textContent, b.getAttribute('aria-current')])), named = answer => page.once('dialog', d => answer === null ? d.dismiss() : d.accept(answer));
  await view('forecast'); assert.ok(!await page.isVisible('#favourites')); named(null); await page.click('.named .star'); assert.deepEqual(await row(), []);
  named('Home <b>'); await page.click('.named .star'); assert.deepEqual(await row(), [['Home <b>', 'true']]); assert.equal(await text('place-name'), 'Home <b>'); const home = (await state()).place;
  // The empty search has them only where that row is not.
  await page.click('#open-search'); assert.equal(await page.textContent('#search-hint'), 'Recent searches'); assert.ok(!(await page.textContent('#search-results')).includes('Home')); await page.keyboard.press('Escape'); await closed(); await view('almanac');
  await page.click('#open-search'); assert.equal(await page.textContent('#search-hint'), 'Favourites'); assert.deepEqual(await page.$$eval('#search-results li', all => all.map(e => e.className || e.querySelector('b').textContent)).then(all => all.slice(0, 3)), ['Home <b>', 'heading', '45°53\'00.6"N 10°50\'29.4"E']);
  await page.click('#search-results li:last-child button'); await settle(() => A.state().place.lat === 37.98 && A.state().hours.length); await view('forecast'); assert.deepEqual(await row(), [['Home <b>', 'false']]);
  await page.click('.named .star'); assert.deepEqual(await row(), [['Home <b>', 'false'], ['Athína <b>', 'true']]);
  if (process.env.SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOTS}/favourites.png` }); await page.click('#open-search'); await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/favourites-search.png` }); await page.keyboard.press('Escape'); await closed(); }
  // Dragged into another order, which is kept: by a mouse, and by the keyboard; letting go is no tap.
  const order = async () => (await row()).map(([name]) => name), pullTo = async (x, drop = true) => { const b = await page.locator('#favourites button').first().boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + x, b.y + b.height / 2, { steps: 6 }); if (drop) await page.mouse.up(); };
  await pullTo(150); assert.deepEqual(await order(), ['Athína <b>', 'Home <b>']); assert.equal((await state()).place.lat, 37.98); assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('aer:favourites')).map(p => p.name)), await order());
  await pullTo(150, false); await page.keyboard.press('Escape'); await page.mouse.up(); assert.deepEqual(await order(), ['Athína <b>', 'Home <b>']);
  await page.focus('#favourites button:last-child'); await page.keyboard.press('Shift+ArrowLeft'); assert.deepEqual(await order(), ['Home <b>', 'Athína <b>']); assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Home <b>');
  await page.evaluate(() => A.setTime(A.state().hours[5].t)); const then = (await state()).time; await page.click('#favourites button'); await settle(() => A.state().place.name === "Home <b>" && A.state().hours.length); assert.equal((await state()).time, then); assert.deepEqual((await state()).place, home);
  await view('map'); assert.ok(!await page.isVisible('#favourites')); await view('almanac'); assert.equal(await page.getAttribute('#almanac-name .star', 'aria-pressed'), 'true');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/favourites-almanac.png` });
  await page.click('#almanac-name .star'); await view('forecast'); assert.deepEqual(await row(), [['Athína <b>', 'false']]); await page.click('#to-now');

  // Landscapes: those of the last four favourites used and of the last two other places are kept.
  assert.deepEqual(await page.evaluate(async () => {
    const L = await import('/aer/landscapes.js'), one = n => ({ n, profile: new Float32Array(1000).fill(n) }), out = [], there = async () => { const db = await new Promise(r => { const q = indexedDB.open('aer-landscapes', 1); q.onsuccess = () => r(q.result); }), keys = await new Promise(r => { const q = db.transaction('landscapes').objectStore('landscapes').getAllKeys(); q.onsuccess = () => r(q.result); }); db.close(); return keys.join(''); };
    let mine = 'abcdef'; const fav = k => mine.includes(k), save = async all => { for (const k of all) await L.saveLandscape(k, one(k.charCodeAt(0)), fav); };
    await L.trimLandscapes(() => false); for (const k of JSON.parse(localStorage['aer:landscapes'])) await L.forgetLandscape(k);
    // Four favourites; one opened again stays; two others, which take no favourite's room.
    await save('abcd'); out.push((await L.restoreLandscape('a', fav)).profile[999], await L.restoreLandscape('z', fav)); await save('e'); out.push(await there());
    await save('xyz'); out.push(await there()); await save('f'); out.push(await there());
    // No longer a favourite: among the others, by when it was seen. And the reverse.
    mine = 'acde'; await L.trimLandscapes(fav); out.push(await there()); mine = 'aez'; await L.trimLandscapes(fav); out.push(await there());
    await L.forgetLandscape('a'); out.push(await there(), await L.restoreLandscape('a', fav)); mine = ''; for (const k of 'defz') await L.forgetLandscape(k); out.push(await there()); return out;
  }), [97, null, 'acde', 'acdeyz', 'adefyz', 'adefz', 'adefz', 'defz', null, '']);

  // The last picture of a place, of another hour, is there before its forecast; as none can be drawn here, it goes.
  await page.evaluate(async () => {
    const { lat, lon } = A.state().place, canvas = new OffscreenCanvas(8, 6); canvas.getContext('2d').fillRect(0, 0, 8, 6); const blob = await canvas.convertToBlob({ type: 'image/jpeg' });
    const cache = await caches.open('aer-pictures'); for (const back of [30, 5]) await cache.put(`https://aer.invalid/${lat.toFixed(3)},${lon.toFixed(3)}/view/${Math.round(Date.now() / 36e5) - back}`, new Response(blob, { headers: { 'X-Gain': String(back) } }));
  });
  let answer; const wait = new Promise(r => { answer = r; }), hold = async route => { await wait; await route.fallback(); };
  await page.evaluate(async () => { for (const k of await caches.keys()) if (/weather|forecast/i.test(k)) await caches.delete(k); });
  await context.route(/open-meteo/, hold); await page.reload(); await page.evaluate(async () => { window.A = await import('/aer/app.js'); });
  await settle(() => document.querySelector('#pano.drawn')?.style.getPropertyValue('--gain') === '5' && !A.state().hours.length); answer();
  await settle(() => A.state().hours.length && !document.querySelector('#pano.drawn')); await context.unroute(/open-meteo/, hold);

  // The almanac: the Sun and the Moon alone, from day to day, over the skyline
  // kept from before (none can be made here), 10° high with a peak in the south.
  await page.evaluate(() => localStorage.setItem('aer:skylines', JSON.stringify({ [`${(45.8835).toFixed(3)},${(10.8415).toFixed(3)}`]: { ground: 70, profile: Array.from({ length: 3600 }, (_, i) => Math.abs(i - 1800) < 80 ? 50 : 10) } })));
  await page.click('#open-search'); await page.fill('#search-input', '45.8835, 10.8415'); await page.click('#search-results button'); await settle(() => A.state().place.lat === 45.8835 && A.state().hours.length);
  await view('almanac'); assert.ok(await page.isVisible('#almanac') && !await page.isVisible('#view') && !await page.isVisible('#map') && !await page.isVisible('#hours') && !await page.isVisible('#days'));
  const day = () => page.inputValue('#almanac-day'), today = await page.evaluate(() => new Date(Date.now()).toLocaleDateString('sv', { timeZone: 'Europe/Rome' })); assert.equal(await day(), today);
  await page.click('#day-after'); assert.equal(await day(), new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10)); await page.click('#to-today'); assert.equal(await day(), today);
  await page.fill('#almanac-day', '2026-11-12'); assert.match(await text('almanac-date'), /12 Nov 2026/);
  const table = () => page.$$eval('#almanac-cards dl div', all => Object.fromEntries(all.map(e => [...e.children].map(c => c.textContent)))), expected = await page.evaluate(async () => {
    const { dailyAlmanac } = await import('/js/dayalmanac.js'), { skylineTimes } = await import('/aer/almanac.js'), here = [45.8835, 10.8415, 70], d = dailyAlmanac(Date.UTC(2026, 10, 12, 11) / 1000, here, 'Europe/Rome'), [sun, moon] = ['sun', 'moon'].map(body => skylineTimes(body, d.start, d.end, here, az => Math.abs(az - 180) < 8 ? 50 : 10)), at = s => new Date(Math.round(s / 60) * 6e4).toLocaleTimeString('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
    return { 'Civil dawn': at(d.civil.rise[0]), Sunrise: at(sun.rise[0]), 'Solar noon': at(d.noon), Sunset: at(sun.set[0]), 'Civil dusk': at(d.civil.set[0]), Moonrise: at(moon.rise[0]), Moonset: at(moon.set[0]) };
  });
  const { 'Sun in view': inView, 'Behind the mountains': behind, ...rest } = await table(); assert.deepEqual(rest, { ...expected, 'First quarter': 'Tue 17 Nov', 'Full Moon': 'Tue 24 Nov', 'Last quarter': 'Tue 1 Dec', 'New Moon': 'Wed 9 Dec' }); assert.match(inView, /^\d h \d\d min$/); assert.match(behind, /^1\d:\d\d–1\d:\d\d$/); assert.match(await text('almanac-note'), /own skyline/); assert.match(await text('almanac-cards'), /Waxing crescent\d+% illuminated3\.\d days old/);
  // The Sun through the year: no bar until a tap, then the times of that day, the same as on its card.
  await settle(() => document.querySelector('.year-chart svg')); assert.equal(await page.getAttribute('.year-chart .chosen', 'visibility'), 'hidden'); assert.match(await text('sun-year'), /The Sun through 2026.*Tap a day/);
  await page.locator('.year-chart').scrollIntoViewIfNeeded(); const plot = await page.locator('.year-chart svg').boundingBox(); await page.mouse.click(plot.x + plot.width * .5, plot.y + 100);
  assert.equal(await page.getAttribute('.year-chart .chosen', 'visibility'), 'visible'); const told = () => page.$$eval('#sun-year dd', all => all.map(e => e.textContent)), tapped = await text('sun-year');
  await page.keyboard.press('Home'); for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight'); assert.match(await text('sun-year'), /Sat,? 3 Jan 2026/); assert.notEqual(await text('sun-year'), tapped);
  const marked = await told(); await page.fill('#almanac-day', '2026-01-03'); const card = await table(); assert.deepEqual(marked, [card.Sunrise, card.Sunset, card['Sun in view']]);
  await page.fill('#almanac-day', '2026-11-12'); await page.evaluate(() => { document.querySelector('main').scrollTop = 0; });
  // The Moon three days old: lit on the right, dark on the left.
  await settle(() => { const c = document.querySelector('.phase canvas'), g = c.getContext('2d'), at = x => g.getImageData(x, 126, 1, 1).data[0]; return at(246) > at(60) + 40; });
  if (process.env.SHOTS) for (const [scheme, width, height] of [['light', 390, 844], ['dark', 390, 844], ['light', 1280, 800]]) { await page.emulateMedia({ colorScheme: scheme }); await page.setViewportSize({ width, height }); await page.waitForTimeout(200); await page.screenshot({ path: `${process.env.SHOTS}/almanac-${scheme}-${width}.png` }); }
  await page.emulateMedia({ colorScheme: 'light' }); await page.setViewportSize({ width: 390, height: 844 });
  // Without a skyline there are no such times, and it says why; the rest stays.
  await page.click('#here'); await settle(() => A.state().place.lat === 46.07 && /could not be prepared/.test(document.querySelector('#almanac-note').textContent)); const without = await table(); assert.equal(without.Sunrise, '–'); assert.equal(without.Moonset, '–'); assert.match(without['Civil dawn'], /^\d\d:\d\d$/);

  await view('forecast');
  // Languages: words change at once, the clear sky is not "erase".
  await view('options'); await page.selectOption('#language', 'it'); await view('forecast');
  await settle(() => A.state().hours.length); assert.equal(await page.textContent('[data-layer="rain"]'), 'Pioggia'); assert.match(await text('now-more'), /probabilità di pioggia 60%.*raffiche 33/);
  assert.match(await text('days'), /Oggi/); assert.match(await text('outlook'), /Le prossime due settimane.*Intervalli di confidenza/);

  // Nothing is wider than the screen, on a phone or a computer, and the place is remembered.
  for (const [width, height] of [[360, 640], [1280, 800]]) { await page.setViewportSize({ width, height }); for (const name of ['map', 'stations', 'almanac', 'climate', 'options', 'credits', 'forecast']) { if (name === 'credits') await page.click('#open-credits'); else await view(name); assert.ok(await page.evaluate(() => document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth && document.documentElement.scrollWidth <= innerWidth), `${width} px, ${name}`); } }
  const chosen = (await state()).place; await page.reload(); await page.evaluate(async () => { window.A = await import('/aer/app.js'); }); await settle(() => A.state().hours.length); assert.deepEqual((await state()).place, chosen);
  // Without the pack the map says so; the place's own forecast still shows.
  await context.route('**/latest.json*', route => route.abort()); await page.reload(); await page.evaluate(async () => { window.A = await import('/aer/app.js'); });
  await view('map'); await settle(() => A.state().shown === 'failed' && A.state().hours.length); assert.equal(await text('legend'), 'Le previsioni non sono state caricate'); assert.match(await text('now-number'), /°/);
  assert.deepEqual(errors, []);
  console.log('Aer page: hours, rain and its chance, wind, far days, search, tap, almanac, languages, sizes.');
} finally { clearTimeout(deadline); await browser.close(); server.close(); }

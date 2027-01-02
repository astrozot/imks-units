// Aer's options, with the same made-up forecast as aer-browser.mjs: no request leaves the machine.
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

  // The air of an hour: a tap on its number opens it, one elsewhere only moves it, another on the same number closes it.
  await view('forecast'); assert.ok(!await page.isVisible('#air')); const tapHour = n => page.click(`#hours .h:nth-child(${n}) .wx-aq`), since = async () => { const s = await state(); return (s.time - s.first) / 36e5; };
  await page.click('#hours .h:nth-child(3) .hour'); assert.equal(await since(), 2); assert.ok(!await page.isVisible('#air'), 'not from elsewhere in the hour');
  // A swipe that starts on the number moves the strip alone, by finger or as a click after a movement.
  const spot = await page.locator('#hours .h:nth-child(4) .wx-aq').boundingBox(), cdp = await context.newCDPSession(page), [sx, sy] = [spot.x + spot.width / 2, spot.y + spot.height / 2];
  await cdp.send('Input.synthesizeScrollGesture', { x: sx, y: sy, xDistance: -90, gestureSourceType: 'touch', speed: 600 }); assert.ok(await since() > 2, 'swiped'); assert.ok(!await page.isVisible('#air'));
  await page.evaluate(() => A.setTime(A.state().hours[2].t)); await page.waitForTimeout(300); await page.mouse.move(sx, sy); await page.mouse.down(); await page.evaluate(() => { document.querySelector('#hours').scrollLeft += 12; }); await page.mouse.up(); assert.ok(!await page.isVisible('#air')); await page.waitForTimeout(300);
  // A finger's tap.
  await cdp.send('Input.synthesizeTapGesture', { ...await page.locator('#hours .h:nth-child(3) .wx-aq').boundingBox().then(b => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })), gestureSourceType: 'touch' }); assert.ok(await page.isVisible('#air')); await page.waitForTimeout(300); await tapHour(3); assert.ok(!await page.isVisible('#air'));
  await tapHour(3); assert.equal(await since(), 2); assert.match(await text('air'), /^Air moderate European index 45, set by PM10\.µg\/m³PM2\.5.*PM1030.*NO₂.*O₃.*SO₂.*Dust/);
  await page.click('#hours .h:nth-child(4) .hour'); assert.equal(await since(), 3); assert.ok(await page.isVisible('#air'), 'it follows'); await tapHour(4); assert.ok(!await page.isVisible('#air')); assert.equal(await since(), 3, 'closing it leaves the time');
  await page.focus('#hours'); await page.keyboard.press('Enter'); assert.ok(await page.isVisible('#air')); await page.evaluate(() => A.setTime(A.state().hours.at(-1).t)); assert.ok(!await page.isVisible('#air'), 'none that far'); await page.keyboard.press('Enter');
  // A day's chart has the index of its hours and the pollutants of the one shown.
  await page.click('#days .d:nth-of-type(2)'); assert.equal(await page.locator('#days .chart .index').count(), 24); assert.match(await page.textContent('#days .chart .air'), /PM1030/); await page.click('#days .d:nth-of-type(2)'); await page.click('#to-now');
  // A column for three hours: hours 0, 3, 6… and the first; the rain is added up; the time runs through all hours.
  const columns = () => page.$$eval('#hours .h:not(.maybe)', all => all.map(e => +e.querySelector('.hour').textContent)), each = (await columns()).length; await page.click('#step'); const third = await columns();
  assert.ok(third.slice(1, -1).every(h => h % 3 === 0) && third.length < each / 3 + 3 && await page.getAttribute('#step', 'aria-pressed') === 'true', third.join()); assert.match(await text('rows'), /mm\/3h/);
  const tall = n => page.$eval(`#hours .h:nth-child(${n}) u`, e => parseFloat(e.style.getPropertyValue('--mm'))), threefold = await tall(4);
  const ran = await page.evaluate(async () => { const out = []; document.querySelector('#play').click(); for (const from = performance.now(); performance.now() - from < 1800;) { await new Promise(requestAnimationFrame); out.push((A.state().moment - A.state().hours[0].t) / 36e5); } document.querySelector('#play').click(); return out; });
  assert.ok(ran.at(-1) > 3 && ran.every((v, i) => !i || v >= ran[i - 1] && v - ran[i - 1] < .7), ran.join());
  await page.waitForTimeout(200); await page.evaluate(() => { document.querySelector('#hours').scrollLeft = 44 * 3.5 + 22; }); await settle(() => { const s = A.state(), cells = [...document.querySelectorAll('#hours .h')]; return Math.abs((s.moment - s.hours[0].t) / 36e5 % 1 - .5) < .1 && cells.length; });
  // While it runs the switch does not stop it nor move the time; the map has every hour.
  await page.click('#play'); const from = (await page.evaluate(() => A.state().moment)); await page.click('#step'); const on = await page.evaluate(() => [A.state().moment, document.querySelector('#play').classList.contains('on')]); assert.ok(on[1] && on[0] >= from && on[0] - from < 36e5 * 4, JSON.stringify(on)); await page.click('#play'); assert.ok(await tall(8) < threefold);
  await page.click('#step'); await view('map'); assert.ok(!await page.isVisible('#step') && (await columns()).length === each); await view('forecast'); assert.equal((await columns()).length, third.length); await page.click('#step'); await page.click('#to-now');
  // The options: units, yesterday, the colours, the starting place.
  const shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); };
  const reload = async () => { await page.reload(); await page.evaluate(async () => { window.A = await import('/aer/app.js'); }); await page.waitForFunction(() => A.state().hours.some(h => h.maybe)); };
  await view('options'); assert.ok(!await page.isVisible('#upright-row'), 'no lock with a mouse');
  await page.selectOption('#unit-temperature', 'F'); await page.selectOption('#unit-wind', 'kn'); await shot('options');
  await view('forecast'); assert.equal(await text('now-number'), '48°'); assert.equal(await text('now-range'), '37–60°'); assert.match(await text('now-more'), /Wind 10 \(\d+–\d+\) kn W, gusts 18$/);
  assert.match(await text('rows'), /°F.*kn/);
  await view('map'); await settle(() => A.state().shown?.amount); await page.click('#open-maps'); await page.click('[data-layer=gusts]'); await settle(() => A.state().shown?.layer === 'gusts'); assert.match(await text('legend'), /Gusts, kn.*1020304060/); await shot('gusts');
  await page.click('#open-maps'); await page.click('[data-layer=temperature]'); await settle(() => A.state().shown?.layer === 'temperature'); assert.match(await text('legend'), /Temperature, °F.*032507090/);
  // Yesterday: its hours and the day's own row, without a chance; the time stays the present.
  await view('options'); await page.check('#yesterday'); await view('forecast'); await settle(() => A.state().hours[0]?.t < Date.now() - 36e5 * 2 && A.state().hours.some(h => h.maybe));
  const y = await page.evaluate(() => { const s = A.state(), now = Math.floor(Date.now() / 36e5) * 36e5; return { first: s.hours[0].t, now, time: s.time, live: s.live, gone: document.querySelectorAll('#hours .gone').length, before: s.hours.filter(h => h.t < now).length, chances: s.hours.filter(h => h.t < now && h.chance !== undefined).length, next: s.hours.find(h => h.t > now).chance, left: document.querySelector('#hours').scrollLeft, day: document.querySelector('#days .d').textContent }; });
  assert.ok(y.before >= 20 && y.gone === y.before && y.time === y.now && y.live && !y.chances && y.next === 60 && y.left > 44 * y.before, JSON.stringify(y)); assert.match(y.day, /^Yesterday/); assert.ok(!/≥|chance/.test(y.day), y.day); assert.ok(await page.$eval('#days .d .yesterday', e => e.scrollWidth <= e.clientWidth), 'clear of the picture'); await shot('yesterday');
  await page.click('#days .d'); assert.ok(await page.isVisible('#days .chart')); assert.match(await page.textContent('#days .chart'), /°F.*kn/); assert.ok((await state()).time < y.now); await shot('chart'); await page.click('#to-now');
  await page.click('#days .d:nth-of-type(2)'); assert.ok((await state()).time >= y.now, 'today opens no earlier than now'); await page.click('#to-now');
  // The colours chosen hold against the device's, and from the start.
  const colours = () => page.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor, document.querySelector('meta[name=theme-color]').content]);
  assert.deepEqual(await colours(), ['light', 'rgb(251, 250, 247)', '#fbfaf7']); await view('options'); await page.selectOption('#scheme', 'dark'); const dark = ['dark', 'rgb(20, 26, 32)', '#141a20']; assert.deepEqual(await colours(), dark); await shot('dark');
  await reload(); assert.deepEqual(await colours(), dark); assert.match(await text('rows'), /°F.*kn/);
  await page.emulateMedia({ colorScheme: 'dark' }); await view('options'); await page.selectOption('#scheme', 'light'); assert.equal((await colours())[0], 'light'); await page.selectOption('#scheme', 'auto'); assert.equal((await colours())[0], 'dark'); await page.emulateMedia({ colorScheme: 'light' }); await settle(() => document.documentElement.dataset.theme === 'light');
  // Where it starts: the place shown, though another was the last; where one is; the last.
  const home = (await state()).place; await page.selectOption('#start', { index: 2 });
  await page.evaluate(() => localStorage.setItem('aer:place', JSON.stringify({ name: 'Elsewhere', lat: 50, lon: 5 }))); await reload(); assert.deepEqual((await state()).place, home);
  await view('options'); assert.equal(await page.$eval('#start', e => e.selectedIndex), 2); await page.selectOption('#start', 'here'); await reload(); await settle(() => A.state().place.name === 'My location' && Math.abs(A.state().place.lat - 46.07) < .01);
  await view('options'); await page.selectOption('#start', 'last'); await page.evaluate(() => localStorage.setItem('aer:place', JSON.stringify({ name: 'Elsewhere', lat: 50, lon: 5 }))); await reload(); assert.equal((await state()).place.name, 'Elsewhere');
  assert.deepEqual(errors, []);
  console.log('Aer options: units, yesterday, colours, starting place.');
} finally { clearTimeout(deadline); await browser.close(); server.close(); }

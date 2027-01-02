// Aer's maps drawn from the open data, with a made-up bucket of it (om-fake.js): its own and those of any model, kept for when there
// is no connection. No request leaves the machine. PLAYWRIGHT and CHROME as terra-browser.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fakeBucket } from './om-fake.js';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT.');
const H = 36e5, now = Math.floor(Date.now() / H) * H, run = now - 6 * H, hours = Array.from({ length: 37 }, (_, i) => i), east = (lat, lon) => lon > 11;
const fields = warm => ({ temperature_2m: (lat, lon) => warm + Math.round(lon), precipitation: (lat, lon) => east(lat, lon) ? 4 : 0, pressure_msl: (lat, lon) => (1000 + lat) * 100, wind_u_component_10m: () => 8, wind_v_component_10m: () => 6, wind_gusts_10m: () => 15, cloud_cover: () => 50, direct_radiation: () => 100, snowfall_water_equivalent: () => 0, temperature_500hPa: () => -20, temperature_850hPa: () => 2, geopotential_height_500hPa: lat => 5600 - 4 * lat, cloud_cover_low: () => 90 });
const scales = { pressure_msl: .1, geopotential_height_500hPa: 1 };
const bucket = fakeBucket({ ecmwf_ifs: { box: [-90, -180, 90, 178], ny: 91, nx: 180, runs: [run - 12 * H, run], steps: hours, scales, variables: fields(0) }, italia_meteo_arpae_icon_2i: { box: [33.7, 3, 48.9, 22], ny: 77, nx: 96, runs: [run], steps: hours, scales, variables: fields(5) } });
// The forecast of the place, the same at every hour.
const forecast = url => { const q = new URL(url).searchParams, names = (q.get('hourly') ?? '').split(',').filter(Boolean), time = Array.from({ length: 24 * 8 }, (_, i) => Math.floor(now / (24 * H)) * 86400 + (i - 24) * 3600), all = (q.get('latitude') ?? '44').split(',').map((lat, i) => ({ latitude: +lat, longitude: +(q.get('longitude') ?? '12').split(',')[i], elevation: 70, hourly: { time, ...Object.fromEntries(names.map(n => [n, time.map(() => ({ is_day: 1, weather_code: 3, surface_pressure: 1000, temperature_2m: 12 })[n] ?? 0)])) } })); return JSON.stringify(all.length > 1 ? all : all[0]); };
const root = path.resolve(new URL('..', import.meta.url).pathname), types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer(async (req, res) => { try { let target = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html'); res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream'); res.end(await fs.readFile(target)); } catch { res.statusCode = 404; res.end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch({ executablePath: process.env.CHROME }), deadline = setTimeout(() => { console.error('Too slow'); process.exit(1); }, 75000);
try {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'en-GB', timezoneId: 'Europe/Rome', serviceWorkers: 'block' }), errors = []; let down = false;
  await context.route(url => url.origin !== site, route => {
    const url = route.request().url(), headers = { 'Access-Control-Allow-Origin': '*' }, got = !down && bucket.answer(url, route.request().headers()); if (got) return route.fulfill({ status: got.status, headers: got.headers, body: Buffer.from(got.body) });
    if (/openfreemap\.org\/planet$/.test(url)) return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify({ tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/none/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }) });
    if (/open-meteo\.com/.test(url) && !down) return route.fulfill({ headers, contentType: 'application/json', body: forecast(url) });
    return /openfreemap/.test(url) ? route.fulfill({ status: 204, headers }) : route.abort();
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
  // ---- Aer on the same data: its own maps ----
  await context.addInitScript(() => { globalThis.IMKS_WEATHER_ONLINE = true; localStorage.setItem('aer:place', JSON.stringify({ name: 'Here', lat: 44, lon: 12 })); if (!localStorage.getItem('aer:camera')) localStorage.setItem('aer:camera', JSON.stringify({ center: [12, 44], zoom: 6 })); });
  const aer = async () => { await page.goto(`${site}/aer/`); await page.evaluate(async () => { window.A = await import('/aer/app.js'); }); await page.click('#views [data-view="map"]'); };
  await aer(); await page.waitForFunction(() => A.state().shown?.amount); assert.match(await page.textContent('#legend'), /Rain, mm\/h.*ICON-2I/); assert.ok(bucket.asked.some(u => /icon_2i.*\.om/.test(u)));
  // Without a connection what was seen last is there.
  await page.waitForFunction(async () => (await (await caches.open('imks-forecast-fields')).keys()).length > 0); down = true; await aer(); await page.waitForFunction(() => A.state().shown?.amount); assert.match(await page.textContent('#legend'), /ICON-2I/);
  // With nothing kept either, it says so and goes on once there is an answer again.
  await page.evaluate(async () => { await caches.delete('imks-forecast-fields'); localStorage.removeItem('imks-forecast-runs'); }); await aer(); await page.waitForFunction(() => /did not load/.test(document.querySelector('#legend').textContent));
  down = false; await aer(); await page.waitForFunction(() => A.state().shown?.amount);
  // ---- Maps of any model, in their page of the list ----
  await page.evaluate(() => { localStorage.removeItem('aer:more'); });
  const more = (f, ...a) => page.evaluate(f, ...a), shown = n => page.waitForFunction(n => { const s = A.more.stack?.shown ?? []; return !A.more.loading && s.length === n && s.every(x => x.key) && s.every(x => x.from[0].model === A.more.state.model || /seamless|^aer$/.test(A.more.state.model)); }, n);
  const text = id => page.textContent(id), value = (lon, lat) => more(([lon, lat]) => A.more.stack.shown.map(s => A.more.stack.valueAt(s.id, lon, lat)?.value ?? null), [lon, lat]), kind = (name, options) => page.click(`[data-kind="${name}"]`, options), pressed = () => page.locator('#more [data-kind][aria-pressed=true]').allTextContents();
  // Under "Other", with the weather stations; the first time two maps that go together.
  await page.click('#open-maps'); assert.match(await text('#layers'), /Other\s*Weather stations\s*More maps…$/); await page.click('[data-layer=more]'); assert.ok(await page.isHidden('#list') && await page.isVisible('#more'));
  await page.waitForFunction(() => document.querySelector('#more select').value === 'ecmwf_ifs025' && /not load/.test(document.querySelector('.more-note')?.textContent)); assert.match(await text('#legend'), /did not load/);
  // A model with everything: what is there is listed, in Aer's groups, and nothing else.
  await page.selectOption('#more > select', 'ecmwf_ifs'); await shown(2); assert.equal(await text('#map-name'), 'Temperature at 850 hPa, height of 500 hPa');
  assert.match(await text('.more-about'), /The whole world · \d+ km · until /); assert.ok(!await page.locator('[data-kind="Dust"]').count()); assert.match(await text('#more'), /Rain and storms.*Precipitation.*Wind and pressure.*Upper air.*Geopotential height/); assert.match(await text('#more details'), /All the others.*Direct radiation/);
  await kind('Precipitation'); await shown(1); assert.deepEqual(await pressed(), ['Precipitation']); assert.deepEqual((await value(15, 45)).map(Math.round), [4]); assert.match(await text('#legend'), /Precipitation, mm.*ECMWF IFS HRES, run of/); assert.equal(await text('#map-name'), 'Precipitation');
  // Pressure is there in Pa: shown in hPa all the same. Held with a key it is added, as lines; a third one too, and a fourth takes the place of the first.
  await kind('Pressure at sea level', { modifiers: ['Shift'] }); await shown(2); assert.deepEqual((await value(14, 44)).map(Math.round), [4, 1044]); assert.deepEqual(await more(() => A.more.state.maps.map(m => m.as)), [['colors'], ['lines']]); await page.waitForFunction(() => /A line every \d+ hPa/.test(document.querySelector('#legend').textContent));
  await page.waitForFunction(() => A.map.queryRenderedFeatures({ layers: A.map.getLayersOrder().filter(id => /^weather-m\d+-lines$/.test(id)) }).length > 2); const order = await more(() => A.map.getLayersOrder()), at = pattern => order.findIndex(id => pattern.test(id)); assert.ok(at(/^weather-m\d+$/) < at(/^relief$/) && at(/^relief$/) < at(/-lines$/) && at(/-lines$/) < at(/^villages$/), order.join());
  await page.locator('[data-kind="Wind"]').scrollIntoViewIfNeeded(); const there = await page.locator('[data-kind="Wind"]').boundingBox(); await page.mouse.move(there.x + 20, there.y + 15); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up(); await shown(3); assert.ok(await page.isVisible('.wind-particles')); assert.equal((await pressed()).length, 3); assert.equal(await text('#map-name'), 'Precipitation +2');
  await kind('Cloud cover low', { modifiers: ['Shift'] }); await shown(3); assert.ok(!(await pressed()).includes('Precipitation') && await more(() => A.more.state.maps.filter(m => m.as.includes('colors')).length) === 1, 'three at most, one in colours');
  // How a map is shown, and taken away.
  await page.click('.more-shown li:first-child button[aria-label$="Colours"]'); assert.deepEqual(await more(() => A.more.state.maps.map(m => m.as.includes('colors'))), [false, false, true]); await page.click('.more-shown .away >> nth=0'); await shown(2);
  // A set that goes together, and the level of a map, from the map too.
  await page.click('.charts button:has-text("Precipitation and pressure")'); await shown(2); assert.equal(await text('#map-name'), 'Precipitation and pressure'); await kind('Temperature'); await shown(1); await page.click('[data-key=close]'); assert.ok(!await page.evaluate(() => document.querySelector('#maps').open));
  await page.selectOption('#variant', 'temperature_500hPa'); await shown(1); assert.equal(await text('#map-name'), 'Temperature, 500 hPa'); assert.deepEqual(await value(12, 44), [-20]);
  // Units and language.
  await page.evaluate(() => { const s = document.querySelector('#language'); s.value = 'it'; s.dispatchEvent(new Event('change')); }); await page.waitForFunction(() => document.querySelector('#map-name').textContent === 'Temperatura, 500 hPa'); await page.click('#open-maps'); assert.match(await text('.more-head'), /Altre mappe/); assert.match(await text('#more'), /In quota.*Altezza di geopotenziale/);
  await page.evaluate(() => { const s = document.querySelector('#language'); s.value = 'en'; s.dispatchEvent(new Event('change')); });
  // A model of a part of the world keeps what was chosen where it has it, and the finer of several comes first.
  await kind('Temperature'); await page.selectOption('.more-shown select', 'temperature_2m'); await shown(1); await page.selectOption('#more > select', 'italia_meteo_arpae_icon_2i'); await page.waitForFunction(() => Math.round(A.more.stack.valueAt(A.more.state.maps[0].id, 12, 42)?.value) === 17); assert.match(await text('#legend'), /ICON 2I, run of/);
  await more(() => { A.map.jumpTo({ zoom: 4 }); }); await page.selectOption('#more > select', 'aer'); await page.waitForFunction(() => { const v = (lon, lat) => Math.round(A.more.stack.valueAt(A.more.state.maps[0].id, lon, lat)?.value); return v(12, 42) === 17 && v(0, 44) === 0; });
  // Time: the strip has the model's hours; the map goes with it.
  await page.click('[data-key=close]'); await page.waitForFunction(() => A.state().hours.length && A.state().stops.includes(A.state().mapTime)); await page.focus('#hours'); const from = await more(() => A.state().mapTime); await page.keyboard.press('ArrowRight'); await page.waitForFunction(t => A.state().mapTime === t && A.more.stack.shown[0].from.every(f => f.time === t) && !A.more.loading, from + H);
  await page.click('#play'); await page.waitForFunction(t => A.state().mapTime >= t, from + 3 * H); await page.click('#play');
  // Back in the list one of Aer's own takes its place, and nothing of these is left; they are there again on coming back, also in the dark.
  await page.click('#open-maps'); await page.click('[data-key=back]'); assert.equal(await page.getAttribute('[data-layer=more]', 'aria-checked'), 'true'); await page.click('[data-layer=rain]'); await page.waitForFunction(() => A.state().shown?.amount && !A.map.getLayersOrder().some(id => /^weather-/.test(id)));
  await page.emulateMedia({ colorScheme: 'dark' }); await page.click('#open-maps'); await page.click('[data-layer=more]'); await shown(1); await page.waitForFunction(() => A.map.getLayersOrder().some(id => /^weather-m\d+$/.test(id))); await page.click('[data-key=close]');
  // Without a connection, after a new start, the map seen last.
  await page.waitForFunction(async () => (await (await caches.open('imks-more-fields')).keys()).length > 0); await page.waitForTimeout(300); down = true; await aer(); await page.waitForFunction(() => A.more.stack?.shown[0]?.key); assert.match(await text('#legend'), /Temperature, °C.*Alps, Italy, world/); down = false;
  assert.deepEqual(errors, []);
  console.log('open data in the browser: ok');
} finally { clearTimeout(deadline); await browser.close(); server.close(); }

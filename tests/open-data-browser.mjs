// The maps drawn from the open data, with a made-up bucket of it (om-fake.js): the page of any maps with its links, and Aer's map
// on the same forecasts, kept for when there is no connection. No request leaves the machine. PLAYWRIGHT and CHROME as terra-browser.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fakeBucket } from './om-fake.js';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT.');
const H = 36e5, now = Math.floor(Date.now() / H) * H, run = now - 6 * H, hours = Array.from({ length: 37 }, (_, i) => i), east = (lat, lon) => lon > 11;
const fields = warm => ({ temperature_2m: (lat, lon) => warm + Math.round(lon), precipitation: (lat, lon) => east(lat, lon) ? 4 : 0, pressure_msl: (lat, lon) => 1000 + lat, wind_u_component_10m: () => 8, wind_v_component_10m: () => 6, wind_gusts_10m: () => 15, cloud_cover: () => 50, direct_radiation: () => 100, snowfall_water_equivalent: () => 0, temperature_500hPa: () => -20, geopotential_height_500hPa: lat => 5600 - 4 * lat, cloud_cover_low: () => 90 });
const bucket = fakeBucket({ ecmwf_ifs: { box: [-90, -180, 90, 178], ny: 91, nx: 180, runs: [run - 12 * H, run], steps: hours, variables: fields(0) }, italia_meteo_arpae_icon_2i: { box: [33.7, 3, 48.9, 22], ny: 77, nx: 96, runs: [run], steps: hours, variables: fields(5) } });
const root = path.resolve(new URL('..', import.meta.url).pathname), types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer(async (req, res) => { try { let target = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html'); res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream'); res.end(await fs.readFile(target)); } catch { res.statusCode = 404; res.end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch({ executablePath: process.env.CHROME }), deadline = setTimeout(() => { console.error('Too slow'); process.exit(1); }, 75000);
try {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, locale: 'en-GB', timezoneId: 'Europe/Rome', serviceWorkers: 'block' }), errors = []; let down = false;
  await context.route(url => url.origin !== site, route => {
    const url = route.request().url(), headers = { 'Access-Control-Allow-Origin': '*' }, got = !down && bucket.answer(url, route.request().headers()); if (got) return route.fulfill({ status: got.status, headers: got.headers, body: Buffer.from(got.body) });
    if (/openfreemap\.org\/planet$/.test(url)) return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify({ tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/none/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }) });
    return /openfreemap/.test(url) ? route.fulfill({ status: 204, headers }) : route.abort();
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
  const stamp = t => new Date(t).toISOString().slice(0, 16).replace(/:/g, ''), done = n => page.waitForFunction(n => { const w = globalThis.weatherMaps; return w && !document.body.hasAttribute('data-loading') && w.stack.shown.length === n && w.stack.shown.every(s => s.key); }, n);
  // ---- The page of any maps ----
  await page.goto(`${site}/maps/?variable=wind_u_component_10m&time=${stamp(now)}#4/44/10`); await done(1);
  const value = (lon, lat) => page.evaluate(([lon, lat]) => weatherMaps.stack.shown.map(s => weatherMaps.stack.valueAt(s.id, lon, lat)?.value ?? null), [lon, lat]), link = () => page.evaluate(() => location.search + location.hash);
  assert.ok(Math.abs((await value(10, 44))[0] - 10) < .1, 'the wind, m/s'); assert.equal(await link(), `?domain=ecmwf_ifs&time=${stamp(now)}&variable=wind_speed_10m#4/44/10`);
  assert.ok(await page.evaluate(() => !document.querySelector('.wind-particles').hidden), 'the wind moves'); assert.match(await page.textContent('#legend'), /Wind, 10 m.*m\/s/);
  // What is drawn: blue rain east of 11°, nothing west of it.
  await page.selectOption('#chart', 'rain_mslp'); await done(2); assert.match(await link(), /chart=rain_mslp/); await page.waitForTimeout(600);
  const colour = (lon, lat) => page.evaluate(([lon, lat]) => new Promise(done => { const { map } = weatherMaps; map.once('render', () => { const gl = map.painter.context.gl, p = map.project([lon, lat]), r = gl.canvas.width / map.getCanvas().clientWidth, out = new Uint8Array(4); gl.readPixels(Math.round(p.x * r), gl.canvas.height - Math.round(p.y * r), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out); done([...out]); }); map.triggerRepaint(); }), [lon, lat]);
  const wet = await colour(15, 45.5), dry = await colour(7, 45.5); assert.ok(Math.max(...wet.map((v, k) => Math.abs(v - dry[k]))) > 60, `${wet} ${dry}`); assert.deepEqual((await value(15, 45.5)).map(Math.round), [4, 1046]); assert.ok(await page.evaluate(() => weatherMaps.map.queryRenderedFeatures({ layers: [`weather-${weatherMaps.state.maps[1].id}-lines`] }).length > 2), 'isobars');
  // One more over them, of another model; then the lowest is taken away and the order changed.
  await page.selectOption('#add', 'temperature_2m'); await done(3); assert.match(await link(), /sources=precipitation:r,pressure_msl:c,temperature_2m:c/);
  const first = page.locator('#maps li').first(); await first.locator('select[aria-label="Model of this map"]').selectOption('italia_meteo_arpae_icon_2i'); await done(3); await page.waitForFunction(() => Math.round(weatherMaps.stack.valueAt(weatherMaps.state.maps[2].id, 12, 42)?.value) === 17); assert.match(await link(), /temperature_2m:c@italia_meteo_arpae_icon_2i/);
  await first.getByRole('button', { name: 'Temperature, 2 m: colours' }).click(); await page.locator('#maps li').first().getByRole('button', { name: 'Under the next one' }).click(); await done(3); assert.match(await link(), /precipitation:r,temperature_2m:rc@italia_meteo_arpae_icon_2i,pressure_msl:c/);
  const order = await page.evaluate(() => weatherMaps.map.getLayersOrder().filter(id => /^weather-m\d+$|^shores$|^weather-m\d+-lines$/.test(id))), ids = await page.evaluate(() => weatherMaps.state.maps.map(m => m.id)); assert.ok(order.indexOf(`weather-${ids[0]}`) < order.indexOf(`weather-${ids[1]}`) && order.indexOf(`weather-${ids[1]}`) < order.indexOf(`weather-${ids[2]}-lines`) && order.indexOf(`weather-${ids[2]}-lines`) < order.indexOf('shores'), order.join());
  await page.locator('#maps li').last().getByRole('button', { name: 'Remove' }).click(); await done(2); assert.ok(!await page.evaluate(id => weatherMaps.map.getLayer(`weather-${id}`), ids[0]), 'its layer is gone');
  // Time: a step, play and pause; the steps after are there before they are shown.
  await page.click('#after'); await page.waitForFunction(t => location.search.includes(`time=${t}`), stamp(now + H)); await done(2);
  await page.click('#play'); await page.waitForFunction(t => weatherMaps.state.time >= t, now + 4 * H); await page.click('#play'); const still = await page.evaluate(() => weatherMaps.state.time); await page.waitForTimeout(700); assert.equal(await page.evaluate(() => weatherMaps.state.time), still);
  // An older run, and one that is gone.
  await page.selectOption('#run', String(run - 12 * H)); await done(2); assert.match(await link(), new RegExp(`model_run=${stamp(run - 12 * H)}`));
  await page.goto('about:blank'); await page.goto(`${site}/maps/?variable=temperature_2m&model_run=2020-01-01T0000#4/44/10`); await done(1); assert.match(await page.textContent('#note'), /no longer there/);
  // The whole world and over the date line; a variable or a model that is not there says so.
  await page.evaluate(() => weatherMaps.map.jumpTo({ center: [179, 0], zoom: 0 })); await done(1); await page.waitForFunction(() => weatherMaps.stack.valueAt(weatherMaps.state.maps[0].id, -179, 10)?.value < -170); assert.ok((await value(-60, 10))[0] < -50);
  await page.goto('about:blank'); await page.goto(`${site}/maps/?variable=no_such_thing#4/44/10`); await page.waitForFunction(() => /Not in this model/.test(document.querySelector('#maps small')?.textContent));
  await page.goto('about:blank'); await page.goto(`${site}/maps/?domain=no_such_model#4/44/10`); await page.waitForFunction(() => /not there/.test(document.querySelector('#note').textContent));
  // ---- Aer on the same data ----
  await context.addInitScript(() => { globalThis.IMKS_WEATHER_ONLINE = true; localStorage.setItem('aer:place', JSON.stringify({ name: 'Here', lat: 44, lon: 12 })); localStorage.setItem('aer:camera', JSON.stringify({ center: [12, 44], zoom: 6 })); });
  const aer = async () => { await page.goto(`${site}/aer/`); await page.evaluate(async () => { window.A = await import('/aer/app.js'); }); await page.click('#views [data-view="map"]'); };
  await aer(); await page.waitForFunction(() => A.state().shown?.amount); assert.match(await page.textContent('#legend'), /Rain, mm\/h.*ICON-2I/); assert.ok(bucket.asked.some(u => /icon_2i.*\.om/.test(u)));
  // Without a connection what was seen last is there.
  await page.waitForFunction(async () => (await (await caches.open('imks-forecast-fields')).keys()).length > 0); down = true; await aer(); await page.waitForFunction(() => A.state().shown?.amount); assert.match(await page.textContent('#legend'), /ICON-2I/);
  // With nothing kept either, it says so and goes on once there is an answer again.
  await page.evaluate(async () => { await caches.delete('imks-forecast-fields'); localStorage.removeItem('imks-forecast-runs'); }); await aer(); await page.waitForFunction(() => /did not load/.test(document.querySelector('#legend').textContent));
  down = false; await aer(); await page.waitForFunction(() => A.state().shown?.amount);
  assert.deepEqual(errors, []);
  console.log('open data in the browser: ok');
} finally { clearTimeout(deadline); await browser.close(); server.close(); }

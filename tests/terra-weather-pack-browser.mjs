// Terra's rain forecast and wind from a made-up forecast pack: no request to
// Open-Meteo, any zoom, arrows or particles but never both, and the way back
// to the grids outside the pack. PLAYWRIGHT and CHROME as terra-browser.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { rainCode, rainOf, chanceCode, speedCode, coverCode, snowCode, snowOf, visibilityCode, groundCode, temperatureCode, differences, PACK_FORMAT } from '../terra/weather-pack.js';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT.');
// A wide model: rain of 4 mm/h east of 11° E, wind from the west, 30 km/h at
// the ground and 70 aloft, a chance of rain of 60 % for longer; a fine one
// around Lake Garda with rain of 9 mm/h.
const start = Math.floor(Date.now() / 36e5) * 3600, hours = 12;
const wide = { west: 3, south: 33.7, dLon: .25, dLat: .2, nx: 77, ny: 77 }, fine = { west: 10, south: 45, dLon: .1, dLat: .1, nx: 21, ny: 21 };
const plane = (g, f) => differences(Uint8Array.from({ length: g.nx * g.ny }, (_, k) => f(g.west + (k % g.nx) * g.dLon)), g.nx), file = planes => gzipSync(Buffer.concat(Array(hours + 1).fill(planes).flat()));
const slope = f => differences(Uint8Array.from({ length: wide.nx * wide.ny }, (_, k) => f(Math.floor(k / wide.nx))), wide.nx);
const files = { 'w/rain/0.bin': file([plane(wide, lon => rainCode(lon > 11 ? 4 : 0))]), 'w/wind0/0.bin': file([30, 0, 50].map(v => plane(wide, () => speedCode(v)))), 'w/wind2500/0.bin': file([70, 0].map(v => plane(wide, () => speedCode(v)))),
  // Snow of 40 cm above 1,500 m: the ground rises northwards. Low overcast, fog east of 11° E.
  'w/snow/0.bin': file([slope(k => snowCode(k > 60 ? 40 : 0))]), 'w/ground/0.bin': gzipSync(slope(k => groundCode(k * 25))), 'w/temperature/0.bin': file([slope(k => temperatureCode(k > 60 ? -4 : 12))]), 'w/cloud/0.bin': file([95, 90].map(v => plane(wide, () => coverCode(v)))), 'w/fog/0.bin': file([plane(wide, lon => visibilityCode(lon > 11 ? 400 : 20000))]),
  'w/chance/0.bin': file([plane(wide, () => chanceCode(60))]), 'f/rain/0.bin': file([plane(fine, () => rainCode(9))]) };
const layer = (path, planes, grid, every = 1) => ({ path, times: Array.from({ length: hours + 1 }, (_, i) => start + i * 3600 * every), perFile: hours + 1, planes, grid });
const run = new Date(start * 1000).toISOString();
files['latest.json'] = JSON.stringify({ format: PACK_FORMAT, kept: [], entries: [
  { model: 'fine', name: 'FINE', run, bounds: [10, 45, 12, 47], layers: { rain: layer('f/rain', 1, fine) } },
  { model: 'wide', name: 'WIDE', run, bounds: [3, 33.7, 22, 48.9], layers: { rain: layer('w/rain', 1, wide), wind0: layer('w/wind0', 3, wide), wind2500: layer('w/wind2500', 2, wide), snow: layer('w/snow', 1, wide), ground: { ...layer('w/ground', 1, wide), times: [start], perFile: 1 }, temperature: layer('w/temperature', 1, wide), cloud: layer('w/cloud', 2, wide), fog: layer('w/fog', 1, wide), chance: layer('w/chance', 1, wide, 6) } }] });

const root = path.resolve(new URL('..', import.meta.url).pathname), types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (url.startsWith('/terra/weather-data/')) { const f = files[url.slice(20)]; res.writeHead(f ? 200 : 404); res.end(f); return; }
    let target = path.join(root, url);
    if (!target.startsWith(root + path.sep)) throw new Error('Outside root');
    if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html');
    res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream');
    res.end(await fs.readFile(target));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: 'allow' }), meteo = [];
  // Forecasts for the maps from a pack of this test's (or none), not from the open data.
  await context.addInitScript(() => { globalThis.WEATHER_PACK = '/terra/weather-data/'; });
  await context.route('**/*', route => { const url = route.request().url(); if (url.includes('api.open-meteo.com')) meteo.push(url); return url.startsWith(origin) || url.startsWith('blob:') ? route.continue() : route.abort(); });
  await context.addInitScript(() => { globalThis.IMKS_WEATHER_ONLINE = true; localStorage.setItem('terra:camera', JSON.stringify({ center: [12, 44], zoom: 5 })); });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${origin}/terra/`);
  await page.evaluate(async () => { const app = await import('/terra/app.js'); Object.defineProperty(window, 'testMap', { get: () => app.map }); });
  await page.waitForFunction(() => window.testMap?.getLayer('hillshade'));
  const pick = async kind => { await page.click('#toggle-weather'); await page.click(`#weather-bar [data-weather="${kind}"]`); };
  const text = (bar, start) => page.waitForFunction(([bar, start]) => document.querySelector(`${bar} .layer-text`).textContent.startsWith(start), [bar, start]);
  const arrows = () => page.evaluate(async () => (await window.testMap.getSource('wind-arrows').getData()).features.map(f => f.properties));

  // The rain bar's two views.
  await pick('radar');
  const radarBar = '.radar-bar:not(.layer-bar)';
  await page.click(`${radarBar} .layer-mode button:nth-child(2)`);
  await page.waitForFunction(() => window.testMap.getLayer('rain-forecast'));
  await text('.rain-bar', 'Rain or snow here: 4.0 mm/h');
  assert.ok(await page.isHidden(radarBar));
  assert.ok(!await page.evaluate(() => window.testMap.getLayer('radar-a')), 'no radar under the forecast');
  assert.match(await page.textContent('#map-credit'), /Rain: MeteoSwiss, ItaliaMeteo–ARPAE, ECMWF, Open-Meteo/);
  assert.equal(await page.getAttribute('.rain-bar .layer-slider', 'max'), String(hours));
  await page.evaluate(() => window.testMap.jumpTo({ center: [8, 44] }));
  await text('.rain-bar', 'No rain here');
  assert.match(await page.textContent('.rain-bar .model-note'), /^WIDE, run of /);
  // Close up, the finer model fills the view.
  await page.evaluate(() => window.testMap.jumpTo({ center: [10.84, 45.9], zoom: 10 }));
  await text('.rain-bar', `Rain or snow here: ${rainOf(rainCode(9)).toFixed(1)} mm/h`);
  assert.match(await page.textContent('.rain-bar .model-note'), /^FINE, run of /);
  // The chance of rain, further ahead; the choice is remembered.
  await page.click('.rain-bar [data-mode="chance"]');
  await text('.rain-bar', 'Chance of rain here: 60 %');
  assert.match(await page.textContent('.rain-bar .rain-note'), /^Out of 51 forecasts/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).rainView), 'chance');
  await page.evaluate(() => window.testMap.jumpTo({ center: [8, 44], zoom: 5 }));
  await page.click('.rain-bar [data-mode="radar"]');
  assert.ok(await page.isVisible(radarBar) && await page.isHidden('.rain-bar'));
  assert.ok(!await page.evaluate(() => window.testMap.getLayer('rain-forecast')));

  // Wind across the whole view, far out and close up.
  await pick('wind');
  await text('.wind-bar', '2,500 m: 70 km/h from the west');
  await page.waitForFunction(() => window.testMap.getLayer('wind-arrows'));
  const far = await arrows();
  assert.ok(far.length > 60 && far.every(a => a.speed === 70 && a.direction === 270), `${far.length} arrows`);
  await page.evaluate(() => window.testMap.jumpTo({ center: [10.84, 45.9], zoom: 12 }));
  assert.ok((await arrows()).length > 100, 'the view is full close up');
  await page.selectOption('.wind-height', '0');
  await text('.wind-bar', 'Ground: 30 km/h from the west, gusts 50');
  await page.click('.wind-animate');
  assert.equal((await arrows()).length, 0, 'particles instead of arrows');
  assert.ok(await page.isVisible('.wind-particles'));
  await page.click('.wind-animate');
  assert.ok((await arrows()).length > 100 && await page.isHidden('.wind-particles'));
  assert.deepEqual(meteo, [], 'nothing asked of Open-Meteo');

  // Fog and snow from the pack: far out and close up.
  await page.evaluate(() => window.testMap.jumpTo({ center: [14, 44], zoom: 5 }));
  await pick('cloud'); await text('.cloud-bar', 'Fog here (visibility under 1 km)'); assert.ok(await page.evaluate(() => !!window.testMap.getLayer('fog-pack')));
  await page.evaluate(() => window.testMap.jumpTo({ center: [8, 44], zoom: 10 })); await text('.cloud-bar', 'Low overcast here');
  assert.match(await page.textContent('.cloud-bar .model-note'), /^WIDE, run of /); assert.match(await page.textContent('#map-credit'), /Fog: MeteoSwiss/);
  await pick('snow'); await page.evaluate(() => window.testMap.jumpTo({ center: [8, 47], zoom: 5 }));
  await text('.snow-bar', 'Snow on the ground here: 40 cm'); assert.ok(await page.evaluate(() => !!window.testMap.getLayer('snow-depth') && !window.testMap.getLayer('fog-pack')));
  await page.evaluate(() => window.testMap.jumpTo({ center: [8, 45.8], zoom: 10 })); await text('.snow-bar', 'Snow above about 1,5');
  assert.ok(await page.evaluate(() => !window.testMap.getLayer('snow-depth') && window.testMap.getLayoutProperty('snow-line', 'visibility') === 'visible'));
  assert.ok(meteo.every(u => !/snow_depth|visibility/.test(u)), 'neither snow nor fog asked of Open-Meteo'); meteo.length = 0;
  // Temperature: words with the model's ground, colours and numbers.
  await page.evaluate(() => window.testMap.jumpTo({ center: [8, 45], zoom: 10 }));
  await pick('temperature'); await text('.temperature-bar', 'Temperature here: 12 °C at 1,400 m');
  const degrees = () => page.evaluate(async () => (await window.testMap.getSource('temperature-numbers').getData()).features.map(f => f.properties.text));
  assert.ok(await page.evaluate(() => !!window.testMap.getLayer('temperature') && !window.testMap.getLayer('snow-line')));
  await page.evaluate(() => window.testMap.jumpTo({ center: [8, 47], zoom: 5 })); await text('.temperature-bar', 'Temperature here: −4 °C');
  assert.deepEqual([...new Set(await degrees())].filter(v => v === '12°' || v === '-4°').length, 2);
  assert.match(await page.textContent('#map-credit'), /Temperature: MeteoSwiss/); assert.match(await page.textContent('.temperature-bar .model-note'), /^WIDE, run of /);
  await page.evaluate(() => window.testMap.jumpTo({ center: [-3, 54], zoom: 9 })); await page.waitForFunction(() => /No temperature forecast here/.test(document.querySelector('.temperature-bar .radar-status').textContent));
  assert.ok(!await page.evaluate(() => window.testMap.getLayer('temperature') || window.testMap.getLayer('temperature-numbers')));
  await page.evaluate(() => window.testMap.jumpTo({ center: [8, 45], zoom: 10 })); await text('.temperature-bar', 'Temperature here: 12 °C');
  assert.deepEqual(meteo, [], 'temperature asks nothing of Open-Meteo');
  await pick('wind');
  assert.ok(!await page.evaluate(() => window.testMap.getLayer('temperature') || window.testMap.getLayer('temperature-numbers')));

  // Outside the pack: Open-Meteo's grid (blocked here), and back.
  await page.evaluate(() => window.testMap.jumpTo({ center: [-3, 54], zoom: 9 }));
  await page.waitForFunction(() => /not available|connection/.test(document.querySelector('.wind-bar .radar-status').textContent));
  assert.ok(meteo.length > 0);
  await page.evaluate(() => window.testMap.jumpTo({ center: [12, 44], zoom: 7 }));
  await text('.wind-bar', 'Ground: 30 km/h from the west');
  await page.waitForFunction(() => document.querySelector('.wind-bar .radar-status').textContent === '');
  await pick('wind');
  assert.ok(!await page.evaluate(() => window.testMap.getLayer('wind-arrows')));
  assert.deepEqual(errors, []);
  console.log('Terra forecast pack in the browser: rain views, wind at every zoom, arrows or particles, and the grids outside it passed.');
} finally { await browser.close(); server.close(); }

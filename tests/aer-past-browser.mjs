// Aer's past and climate with made-up archives: back to a day, its forecast, what a
// station measured then, the present again, and two periods of many years.
// No request leaves the machine. PLAYWRIGHT and CHROME as terra-browser.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT.');

const HOUR = 36e5, DAY = 24 * HOUR, THEN = Date.UTC(2026, 5, 10, 10), LAT = 48.2, LON = 11.5, CORS = { 'Access-Control-Allow-Origin': '*' };
// Forecasts: 12° in the present, 20° in the runs of the past, 25° in the stitched ones.
const asked = [], forecast = url => {
  const u = new URL(url), q = u.searchParams, host = u.host.split('.')[0], ids = (q.get('models') ?? '').split(','), run = q.get('run'), day = q.get('start_date'), from = run ? Date.parse(`${run}:00Z`) : day ? Date.parse(`${day}T00:00Z`) : Math.floor(Date.now() / HOUR) * HOUR - DAY;
  asked.push({ host, run: run && from, daily: q.get('daily') });
  if (host === 'archive-api') {
    // The days since December 1960, 2° warmer after 1990.
    const first = Date.parse(q.get('start_date')), time = Array.from({ length: (Date.parse(q.get('end_date')) - first) / DAY + 1 }, (_, i) => first + i * DAY), warm = t => 10 - 12 * Math.cos(2 * Math.PI * (t / DAY % 365.25 - 15) / 365.25) + (new Date(t).getUTCFullYear() > 1990 ? 2 : 0) + Math.abs(t / DAY * 7919 % 50) / 10;
    return { elevation: 500, daily: { time: time.map(t => new Date(t).toISOString().slice(0, 10)), temperature_2m_max: time.map(t => warm(t) + 5), temperature_2m_min: time.map(t => warm(t) - 5), precipitation_sum: time.map(t => t / DAY % 3 ? 0 : 6), relative_humidity_2m_mean: time.map(() => 70) } };
  }
  const time = Array.from({ length: 24 * 9 }, (_, i) => from / 1000 + i * 3600), value = { temperature_2m: host === 'single-runs-api' ? 20 : host === 'historical-forecast-api' ? 25 : 12, weather_code: 3, is_day: 1, surface_pressure: 950, freezing_level_height: 3000, visibility: 20000 };
  return { elevation: 500, hourly: { time, ...Object.fromEntries((q.get('hourly') ?? '').split(',').flatMap(n => ids.map(id => [ids.length > 1 ? `${n}_${id}` : n, time.map(() => value[n] ?? 0)]))) } };
};
// One station, an hour a row: its temperature is the hour (UTC).
const station = [['10865', LAT + .02, LON, 515, 1950, 'Testheim']], csv = gzipSync(['year,month,day,hour,temp,temp_source,prcp,prcp_source', ...Array.from({ length: 24 * 300 }, (_, i) => { const d = new Date(Date.UTC(2026, 0, 1) + i * HOUR); return `${d.getUTCFullYear()},${d.getUTCMonth() + 1},${d.getUTCDate()},${d.getUTCHours()},${d.getUTCHours()},isd_lite,0,isd_lite`; })].join('\n'));

const root = path.resolve(new URL('..', import.meta.url).pathname), types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try { let target = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname)); if (target.includes('weather-data')) throw new Error('none'); if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html'); res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream'); res.end(await fs.readFile(target)); } catch { res.statusCode = 404; res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch({ executablePath: process.env.CHROME }), deadline = setTimeout(() => { console.error('Too slow'); process.exit(1); }, 60000);
try {
  // The reader is in New York, the place in Bavaria: hours are the place's.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', timezoneId: 'America/New_York', serviceWorkers: 'block' }), errors = [];
  // Forecasts for the maps from a pack of this test's (or none), not from the open data.
  await context.addInitScript(() => { globalThis.WEATHER_PACK = '/terra/weather-data/'; });
  await context.addInitScript(place => { globalThis.IMKS_WEATHER_ONLINE = true; if (!localStorage.getItem('aer:place')) localStorage.setItem('aer:place', JSON.stringify(place)); }, { name: 'Dachau', lat: LAT, lon: LON });
  await context.route(url => url.origin !== site, route => { const url = route.request().url(); return /open-meteo\.com/.test(url) ? route.fulfill({ headers: CORS, contentType: 'application/json', body: JSON.stringify(forecast(url)) }) : /data\.meteostat\.net\/hourly\/2026\/10865/.test(url) ? route.fulfill({ headers: CORS, contentType: 'application/octet-stream', body: csv }) : /openfreemap\.org\/planet$/.test(url) ? route.fulfill({ headers: CORS, contentType: 'application/json', body: JSON.stringify({ tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/none/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }) }) : /openfreemap/.test(url) ? route.fulfill({ status: 204, headers: CORS }) : route.abort(); });
  await context.route('**/station-history.json', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(station) }));
  await context.route('**/station-records.json', route => route.fulfill({ contentType: 'application/json', body: '[]' }));
  const page = await context.newPage(); page.setDefaultTimeout(12000); page.on('pageerror', e => errors.push(e.message));
  const view = name => page.click(`#views [data-view="${name}"]`), text = id => page.textContent(`#${id}`), settle = (f, arg) => page.waitForFunction(f, arg), fits = () => page.evaluate(() => document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth && document.documentElement.scrollWidth <= innerWidth);
  await page.goto(`${site}/aer/`); await page.evaluate(async () => { window.A = await import('/aer/app.js'); }); await settle(() => A.state().hours.length);
  assert.match(await text('now-number'), /12°/); assert.ok(!await page.isVisible('#past')); assert.ok(asked.every(a => !/single|historical|archive/.test(a.host)), 'nothing of the past is asked unless wanted');

  // Back to noon of 10 June, by the field: only runs there were then.
  asked.length = 0; await page.fill('#back-time', '2026-06-10T12:00'); await settle(() => A.state().then && A.state().hours.length);
  const state = await page.evaluate(() => { const { past, hours, then, live } = A.state(); return { past, first: hours[0].t, kind: then.kind, live }; }); assert.deepEqual(state, { past: THEN, first: THEN, kind: 'runs', live: false });
  const runs = asked.filter(a => a.run); assert.ok(runs.length && runs.every(a => a.run < THEN)); assert.match(await text('now-number'), /2\d°|1\d°/); assert.match(await text('past-date'), /10 Jun.* 2026, 12:00/); assert.match(await text('past-note'), /as it was then: runs of/); assert.ok(await fits());
  // A day before and after, by the buttons.
  await page.click('#past-before'); await settle(t => A.state().past === t && A.state().then, THEN - DAY); await page.click('#past-after'); await settle(t => A.state().past === t && A.state().then, THEN);

  // What was measured then, and the hours around it.
  await view('stations'); await page.waitForSelector('.station'); assert.match(await page.innerText('.station'), /Testheim[^]*10\.0°/); assert.match(await text('past-date'), /12:00/);
  await page.click('.station'); await page.waitForSelector('#station .chart svg'); const sheet = await page.innerText('#station'); assert.match(sheet, /The 24 hours around it/); assert.match(sheet, /12:00/); assert.match(sheet, /Meteostat/); assert.ok(!/undefined|NaN|null/.test(sheet), sheet); await page.click('#station .close');
  // The maps say that they do not go back.
  await view('map'); await settle(() => /do not go back in time/.test(document.querySelector('#legend').textContent));

  // Older: stitched; older still: no forecast, and it says so. Then the present.
  await view('forecast'); await page.evaluate(() => A.goBack(Date.UTC(2020, 5, 10, 10))); await settle(() => A.state().then?.kind === 'stitched'); assert.match(await text('now-number'), /25°/); assert.match(await text('past-note'), /shortly before/);
  asked.length = 0; await page.evaluate(() => A.goBack(Date.UTC(2005, 5, 10, 10))); await settle(() => /2017/.test(document.querySelector('#now-more').textContent)); assert.ok(asked.every(a => !/single|historical/.test(a.host))); assert.ok(!await page.isVisible('#model-row'));
  await page.click('#to-now'); await settle(() => A.state().past === null && A.state().live && A.state().hours.length); assert.match(await text('now-number'), /12°/); assert.ok(!await page.isVisible('#past')); assert.ok(await page.isVisible('#model-row'));

  // The climate: asked once, only when opened.
  const climates = () => asked.filter(a => a.host === 'archive-api').length; assert.equal(climates(), 0); await view('climate'); await page.waitForSelector('.climate-chart svg'); const parts = climates(); assert.ok(parts >= 7 && parts < 11, `${parts} parts`);
  const row = name => page.$eval(`[data-quantity="${name}"]`, b => [...b.closest('tr').querySelectorAll('td')].map(c => c.textContent).concat(b.closest('tr').lastChild.className));
  const warmth = await row('temperature'); assert.ok(/^\+(1\.9|2\.0|2\.1)°$/.test(warmth[2]) && warmth[3] === 'clear', warmth.join()); const rain = await row('rain'); assert.equal(rain[3], 'unclear', rain.join()); assert.ok((await row('hot'))[2].startsWith('+')); assert.ok((await row('frost'))[2].startsWith('−'));
  assert.ok(!/undefined|NaN|null/.test(await page.innerText('#climate'))); assert.equal(await page.locator('.climate-chart svg').count(), 2);
  // The humidity is asked only when its row is tapped, then shown, and kept.
  assert.ok(asked.every(a => !/humidity/.test(a.daily ?? ''))); assert.deepEqual((await row('humidity')).slice(0, 3), ['–', '–', '–']); await page.click('[data-quantity="humidity"]'); await page.waitForSelector('[data-quantity="humidity"][aria-pressed="true"]'); assert.equal((await row('humidity'))[0], '70 %'); const once = climates(); assert.equal(once, 2 * parts);
  // Another quantity, a year under the finger, a season, two other periods, which are remembered.
  await page.click('[data-quantity="hot"]'); assert.equal(await page.getAttribute('[data-quantity="hot"]', 'aria-pressed'), 'true'); await page.locator('.climate-chart').first().hover(); assert.match(await page.textContent('#climate .reading'), /^\d{4}: [\d.]+ days/);
  await page.selectOption('[data-climate="season"]', 'winter'); assert.equal(await page.locator('.climate-chart svg').count(), 1); assert.ok(!await page.locator('[data-quantity="hot"]').count(), 'no hot days in winter'); await page.selectOption('[data-climate="season"]', 'year');
  await page.selectOption('[data-climate="early"]', '1991-2020'); assert.match((await row('temperature'))[2], /^[±+−]0?\.?[01]?°$|^±0°$/);
  await page.reload(); await page.evaluate(async () => { window.A = await import('/aer/app.js'); }); await view('climate'); await page.waitForSelector('.climate-chart svg'); assert.equal(await page.inputValue('[data-climate="early"]'), '1991-2020'); assert.equal(climates(), once, 'kept on the device'); assert.equal((await row('humidity'))[0], '70 %');
  // A few hundred metres off, over a border between two rounded places: the same days, under the new name.
  const moveTo = (name, lat, lon) => page.evaluate(([name, lat, lon]) => A.choose({ name, lat, lon }), [name, lat, lon]), here = await page.evaluate(() => A.state().place);
  await moveTo('Next door', here.lat + .006, here.lon); await page.waitForFunction(() => /Next door/.test(document.querySelector('[data-climate="source"]').textContent)); assert.equal(climates(), once); assert.ok(await page.isVisible('.climate-chart svg'));
  await moveTo('Far', here.lat + .2, here.lon); await page.waitForFunction(() => /Far/.test(document.querySelector('[data-climate="source"]').textContent)); await page.waitForSelector('.climate-chart svg'); assert.equal(climates(), once + parts);
  // In every language, on a small phone and a computer.
  for (const [width, height] of [[320, 640], [390, 844], [1280, 800]]) { await page.setViewportSize({ width, height }); for (const code of ['it', 'fr', 'de', 'es', 'en']) { await page.evaluate(async c => (await import('/js/i18n.js')).setLanguage(c), code); assert.ok(await fits(), `${width} px, ${code}`); assert.ok(await page.evaluate(() => [...document.querySelectorAll('.compared button')].every(b => b.getBoundingClientRect().width > 90)), `${width} px, ${code}: the names have room`); } }
  assert.deepEqual(errors, []);
  console.log('Aer past: back to a day, its runs, stations then, the present again; climate, periods, seasons, sizes.');
} finally { clearTimeout(deadline); await browser.close(); server.close(); }

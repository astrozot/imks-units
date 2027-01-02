import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fixtures } from './terra-fixtures.mjs';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT to run Terra browser verification.');
const root = path.resolve(new URL('..', import.meta.url).pathname), fixture = fixtures();
const contentType = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  try {
    let target = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!target.startsWith(root + path.sep)) throw new Error('Outside root');
    if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html');
    res.setHeader('Content-Type', contentType[path.extname(target)] || 'application/octet-stream');
    res.end(await fs.readFile(target));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 }, acceptDownloads: true });
  // Forecasts for the maps from a pack of this test's (or none), not from the open data.
  await context.addInitScript(() => { globalThis.WEATHER_PACK = '/terra/weather-data/'; });
  await context.route('**/*', route => (route.request().url().startsWith(origin) || route.request().url().startsWith('blob:')) ? route.continue() : route.abort());
  // No forecast pack (a local one may be lying about): the layers' own grids.
  await context.route('**/weather-data/**', route => route.fulfill({ status: 404 }));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.TERRA_DEBUG) page.on('console', message => console.log(message.type(), message.text()));
  page.on('dialog', dialog => { errors.push('Unexpected JavaScript dialog'); dialog.dismiss(); });
  await page.goto(origin + '/terra/');
  await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/terra/sw.js'));
  await page.waitForFunction(() => document.querySelector('#connection').textContent.includes('Online'));
  await page.click('#open-packs');
  await page.locator('#advanced-import').evaluate(el => { el.open = true; });
  await page.fill('#pack-name', 'Test mountain region');
  // A canceled network download must not create even a region metadata record.
  await context.route(origin + '/delayed.pmtiles', () => {});
  await page.locator('#pack-form details').evaluate(el => { el.open = true; });
  await page.fill('#base-url', origin + '/delayed.pmtiles');
  await page.click('#save-pack');
  await page.waitForFunction(() => document.querySelector('#download-status').textContent.includes('Downloading vector'));
  await page.click('#cancel-download');
  await page.waitForFunction(() => document.querySelector('#download-status').textContent.includes('canceled'));
  assert.equal(await page.locator('.pack').count(), 0);
  await page.fill('#base-url', '');
  await page.setInputFiles('#base-file', { name: 'map.pmtiles', mimeType: 'application/octet-stream', buffer: fixture.base });
  await page.click('#save-pack');
  await page.waitForFunction(() => document.querySelector('#download-status').textContent.includes('Choose a Terrarium elevation'));
  assert.equal(await page.locator('.pack').count(), 0, 'A partial region must not be stored');
  await page.setInputFiles('#dem-file', { name: 'elevation.pmtiles', mimeType: 'application/octet-stream', buffer: fixture.dem });
  await page.click('#save-pack');
  await page.waitForFunction(() => document.querySelector('#download-status').textContent.includes('ready offline'), null, { timeout: 30000 });
  assert.equal(await page.locator('.pack').count(), 1);
  await page.locator('#packs-dialog [data-close]').click();
  await page.evaluate(async () => { window.terraTestMap = (await import('/terra/app.js')).map; });
  await page.waitForFunction(() => window.terraTestMap.loaded() && window.terraTestMap.queryRenderedFeatures({ layers: ['contour-lines'] }).length > 0, null, { timeout: 30000 });
  let visible = await page.evaluate(async () => { const { map } = await import('/terra/app.js'); return ['hiking', 'cycling', 'outdoor-points', 'contour-lines', 'landcover', 'water'].filter(id => map.queryRenderedFeatures({ layers: [id] }).length); });
  if (process.env.TERRA_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_SCREENSHOT });
  for (const id of ['hiking', 'cycling', 'outdoor-points', 'contour-lines', 'landcover', 'water']) assert.ok(visible.includes(id), `${id} must render: ${visible}`);
  await page.click('#open-settings');
  // Geological map and aerial photos: one at a time.
  const overlays = () => page.evaluate(async () => { const { map } = await import('/terra/app.js'); const checked = base => document.querySelector(`#base-map [data-base="${base}"]`).getAttribute('aria-checked') === 'true'; return [checked('aerial'), checked('geology'), map.getLayoutProperty('aerial', 'visibility'), map.getLayoutProperty('geology', 'visibility')]; });
  await page.click('#base-map [data-base="geology"]');
  // Rock types by default (Macrostrat + national rock tiles), survey maps on request.
  const rockLayers = () => page.evaluate(async () => { const { map } = await import('/terra/app.js'); return ['geology', 'rocks-world', 'rocks'].map(id => map.getLayoutProperty(id, 'visibility')); });
  assert.deepEqual(await rockLayers(), ['none', 'visible', 'visible']);
  assert.deepEqual(await page.locator('#rock-legend li').allTextContents(), await page.evaluate(() => globalThis.TerraGeology.ROCKS.map(r => r.label)), 'every rock type in the legend');
  // One kind highlighted, from the legend; its name on the map puts all back.
  const shown = () => page.evaluate(async () => { const { map } = await import('/terra/app.js'); return [map.getSource('rocks').tiles[0].split('?')[1] ?? '', JSON.stringify(map.getPaintProperty('rocks-world', 'fill-color')).includes(globalThis.TerraGeology.strong('dolomite'))]; });
  assert.deepEqual(await shown(), ['', false]);
  await page.click('#rock-legend [data-rock="dolomite"]'); assert.deepEqual(await shown(), ['only=dolomite', true]);
  assert.equal(await page.getAttribute('#rock-legend [data-rock="dolomite"]', 'aria-pressed'), 'true'); assert.equal((await page.textContent('#rock-shown')).trim(), 'Dolomite');
  await page.evaluate(() => document.querySelector('#rock-shown').click()); assert.deepEqual(await shown(), ['', false]); assert.ok(await page.locator('#rock-shown').isHidden());
  await page.click('#geology-style [data-style="maps"]');
  assert.deepEqual(await rockLayers(), ['visible', 'none', 'none']);
  assert.ok(await page.locator('#rock-legend').isHidden());
  // The note on sheet edges: with ISPRA's own map only, following the map's centre.
  const sheetsNote = center => page.evaluate(async center => { const { map } = await import('/terra/app.js'), before = map.getCenter(); map.jumpTo({ center }); const hidden = document.querySelector('#geology-sheets').hidden; map.jumpTo({ center: before }); return !hidden; }, center);
  assert.equal(await sheetsNote([12.957, 42.452]), true, 'Italy'); assert.equal(await sheetsNote([7.45, 46.95]), false, 'Switzerland');
  await page.click('#geology-style [data-style="rocks"]'); assert.equal(await sheetsNote([12.957, 42.452]), false, 'rock types');
  await page.click('#geology-style [data-style="maps"]');
  assert.deepEqual(await overlays(), [false, true, 'none', 'visible']);
  await page.click('#base-map [data-base="aerial"]');
  assert.deepEqual(await overlays(), [true, false, 'visible', 'none']);
  await page.click('#base-map [data-base="map"]');
  assert.deepEqual(await overlays(), [false, false, 'none', 'none']);
  assert.ok(await page.locator('#geology-options').isHidden());
  for (const [id, value] of [['hiking-color', '#ff7700'], ['cycling-color', '#0044ff']]) await page.locator(`#${id}`).evaluate((el, color) => { el.value = color; el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
  // Switching template restyles the running map and the panels; custom path colours stay.
  const look = () => page.evaluate(async () => { const { map } = await import('/terra/app.js'); return [document.documentElement.dataset.theme, map.getPaintProperty('background', 'background-color'), map.getPaintProperty('hiking', 'line-color'), map.getPaintProperty('saved-areas', 'line-color')]; });
  await page.click('[data-template="night"]');
  assert.deepEqual(await look(), ['dark', '#1b1d1b', '#ff7700', '#5b9bd5']);
  await page.click('[data-template="classic"]');
  assert.deepEqual(await look(), ['light', '#f4f2ea', '#ff7700', '#1f6fb5']);
  // The cycling map restyles in place too.
  const bikeLook = () => page.evaluate(async () => { const { map } = await import('/terra/app.js'); return [map.getLayoutProperty('unpaved-roads', 'visibility'), map.getPaintProperty('footways', 'line-opacity')]; });
  await page.locator('#bike').check();
  assert.deepEqual(await bikeLook(), ['visible', .3]);
  await page.locator('#bike').uncheck();
  assert.deepEqual(await bikeLook(), ['none', .8]);
  await page.selectOption('#interval', '50');
  await page.locator('#settings-dialog [data-close]').click();
  await page.waitForFunction(() => window.terraTestMap.isStyleLoaded());
  const colors = () => page.evaluate(async () => { const { map } = await import('/terra/app.js'); return ['hiking', 'cycling'].map(id => map.getPaintProperty(id, 'line-color')); });
  assert.deepEqual(await colors(), ['#ff7700', '#0044ff']);
  // Verify selected feature text stays text, including malicious archive names.
  const poiView = await page.evaluate(async () => { const { map } = await import('/terra/app.js'); const f = map.queryRenderedFeatures({ layers: ['outdoor-points'] })[0]; const point = map.project(f.geometry.coordinates); map.fire('click', { point, lngLat: map.unproject(point) }); return { center: f.geometry.coordinates, zoom: map.getZoom() }; });
  await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden);
  assert.ok((await page.locator('#point-sheet').textContent()).includes('<img src=x onerror=alert(1)>'));
  assert.equal(await page.locator('#point-sheet img').count(), 0);
  await page.locator('#point-sheet [data-close]').click();
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#connection').textContent.startsWith('Offline · Test mountain region'));
  await page.evaluate(async () => { window.terraTestMap = (await import('/terra/app.js')).map; });
  await page.waitForFunction(() => window.terraTestMap.isStyleLoaded() && window.terraTestMap.queryRenderedFeatures({ layers: ['contour-lines'] }).length > 0, null, { timeout: 30000 });
  assert.deepEqual(await colors(), ['#ff7700', '#0044ff']);
  assert.match(await page.locator('#connection').textContent(), /Offline · Test mountain region/);
  if (process.env.TERRA_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_SCREENSHOT });
  // Map centre: a cross on the screen centre and its elevation (saved DEM, offline) and coordinates.
  await page.waitForFunction(() => /\d m$/.test(document.querySelector('#center-height').textContent), null, { timeout: 15000 });
  const centre = await page.evaluate(async () => {
    const { map } = await import('/terra/app.js'), c = map.getCenter(), cross = document.querySelector('#crosshair').getBoundingClientRect();
    return { lat: c.lat, lon: c.lng, text: document.querySelector('#center-place').textContent, x: cross.left + cross.width / 2 - innerWidth / 2, y: cross.top + cross.height / 2 - innerHeight / 2 };
  });
  assert.ok(Math.abs(centre.x) < 1 && Math.abs(centre.y) < 1, `cross must be at the centre: ${centre.x}, ${centre.y}`);
  const [shownLat, shownLon] = centre.text.match(/[\d.]+/g).map(Number);
  assert.ok(Math.abs(shownLat - Math.abs(centre.lat)) < 1e-4 && Math.abs(shownLon - Math.abs(centre.lon)) < 1e-4, `readout ${centre.text} vs ${centre.lat}, ${centre.lon}`);
  const before = await page.locator('#center-place').textContent();
  await page.evaluate(async () => { const { map } = await import('/terra/app.js'); map.panBy([60, 40], { duration: 0 }); });
  await page.waitForFunction(old => document.querySelector('#center-place').textContent !== old, before);
  await page.click('#center-readout');
  await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden);
  await page.locator('#point-sheet [data-close]').click();
  // Credits: no MapLibre (i) popup; the map line opens Credits & details.
  assert.equal(await page.locator('.maplibregl-ctrl-attrib').count(), 0);
  await page.click('#map-credit');
  await page.waitForFunction(() => !document.querySelector('#credits-sheet').hidden);
  assert.ok(await page.locator('#credits').isVisible() && /OpenStreetMap contributors/.test((await page.locator('.credits').allTextContents()).join(' ')));
  await page.locator('#credits-sheet [data-close]').click();
  // Options ends with a way to Credits & details; the walking pace is a log slider from ½ to 2.
  await page.click('#open-settings');
  await page.click('#open-credits');
  await page.waitForFunction(() => !document.querySelector('#credits-sheet').hidden && document.querySelector('#settings-dialog').hidden);
  await page.locator('#credits-sheet [data-close]').click();
  await page.click('#open-settings');
  assert.equal(await page.inputValue('#pace'), '10');
  await page.$eval('#pace', (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }, '0');
  assert.equal(await page.locator('#pace-value').textContent(), '50 %');
  await page.$eval('#pace', (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }, '20');
  assert.equal(await page.locator('#pace-value').textContent(), '200 %');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).pace), 2);
  await page.$eval('#pace', (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }, '10');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).pace), 1);
  await page.uncheck('#center');
  assert.ok(await page.locator('#crosshair').isHidden() && await page.locator('#center-readout').isHidden());
  await page.check('#center');
  assert.ok(await page.locator('#crosshair').isVisible());
  await page.locator('#settings-dialog [data-close]').click();
  await page.click('#open-settings');
  assert.equal(await page.inputValue('#interval'), '50');
  await page.uncheck('#contours');
  assert.equal(await page.evaluate(async () => (await import('/terra/app.js')).map.getLayoutProperty('contour-lines', 'visibility')), 'none');
  await page.check('#contours');
  await page.locator('#settings-dialog [data-close]').click();
  await page.click('#open-packs');
  const downloadWait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export map', exact: true }).click();
  const download = await downloadWait;
  assert.deepEqual(await fs.readFile(await download.path()), fixture.base);
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'Tap again to remove', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.pack').length === 0);
  const counts = await page.evaluate(async () => { const { read } = await import('/terra/storage.js'); return [(await read('regions')).length, (await read('archives')).length]; });
  assert.deepEqual(counts, [0, 0]);
  // The download path saves the same paired files as local import.
  await context.setOffline(false);
  await context.route(origin + '/prepared-map.pmtiles', route => route.fulfill({ contentType: 'application/octet-stream', body: fixture.base }));
  await context.route(origin + '/prepared-dem.pmtiles', route => route.fulfill({ contentType: 'application/octet-stream', body: fixture.dem }));
  await page.locator('#advanced-import').evaluate(el => { el.open = true; });
  await page.fill('#pack-name', 'Downloaded region');
  await page.locator('#pack-form details').evaluate(el => { el.open = true; });
  await page.fill('#base-url', origin + '/prepared-map.pmtiles');
  await page.fill('#dem-url', origin + '/prepared-dem.pmtiles');
  await page.click('#save-pack');
  await page.waitForFunction(() => document.querySelector('#download-status').textContent.includes('Downloaded region is saved'));
  assert.equal(await page.locator('.pack').count(), 1);
  await page.locator('#packs-dialog [data-close]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  // One top bar on a phone: status symbol, full centre readout and search on one line, buttons below it.
  const top = await page.evaluate(() => {
    const box = id => document.getElementById(id).getBoundingClientRect(), place = document.getElementById('center-place');
    return { bar: document.querySelector('.top .bar').getBoundingClientRect().toJSON(), status: box('open-packs').toJSON(), readout: box('center-readout').toJSON(), search: box('open-search').toJSON(), north: box('north').toJSON(), clipped: place.scrollWidth > place.clientWidth };
  });
  assert.ok(top.bar.height <= 44 && top.bar.right <= 390 - 11, `bar ${JSON.stringify(top.bar)}`);
  for (const k of ['status', 'readout', 'search']) assert.ok(Math.abs(top[k].top - top.bar.top) < 1, `${k} must be on the bar's line`);
  assert.ok(top.status.right <= top.readout.left + 1 && top.readout.right <= top.search.left + 1 && !top.clipped, 'status, coordinates and search fit on one line');
  assert.ok(top.north.top >= top.bar.bottom, 'map buttons start below the bar');
  // Offline maps open from the status cloud, which shows the saved-area count; the dock has no Offline button.
  assert.equal(await page.locator('.dock button').count(), 5);
  const dock = await page.evaluate(() => [...document.querySelectorAll('.dock button')].map(b => { const r = b.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, clipped: b.scrollWidth > b.clientWidth }; }));
  assert.ok(dock[0].left >= 0 && dock.at(-1).right <= 390 && dock.every(b => Math.abs(b.top - dock[0].top) < 1 && !b.clipped), `five dock buttons on one phone-wide row: ${JSON.stringify(dock)}`);
  assert.ok(await page.locator('#pack-count').isVisible() && (await page.textContent('#pack-count')) === '1');
  const badge = await page.locator('#pack-count').boundingBox();
  assert.ok(badge.x + badge.width <= top.readout.left + 1, 'badge must not cover the readout');
  // Open, the cloud's segment is highlighted edge to edge: the whole left part of the bar.
  await page.click('#open-packs');
  const lit = await page.evaluate(() => { const b = document.getElementById('open-packs'), r = b.getBoundingClientRect(), bar = b.parentElement.getBoundingClientRect(); return { bg: getComputedStyle(b).backgroundColor, dx: r.left - bar.left, dy: r.top - bar.top, dh: r.height - bar.height }; });
  assert.ok(lit.bg !== 'rgba(0, 0, 0, 0)' && Math.abs(lit.dx) < .5 && Math.abs(lit.dy) < .5 && Math.abs(lit.dh) < .5, JSON.stringify(lit));
  if (process.env.TERRA_OPEN_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_OPEN_SCREENSHOT, clip: { x: 0, y: 0, width: 390, height: 70 } });
  await page.locator('#packs-dialog [data-close]').click();
  // The search field opens exactly over the top bar.
  await page.click('#open-search');
  const field = await page.locator('#search .search-bar').boundingBox();
  for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(field[k] - top.bar[k]) < 1.5, `search bar ${k}: ${field[k]} vs ${top.bar[k]}`);
  await page.fill('#search-input', 'peak');
  if (process.env.TERRA_SEARCH_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_SEARCH_SCREENSHOT });
  // Worldwide: the globe switch queries Photon once per query (then from
  // memory), lists region and country, frames a result's extent, and is remembered.
  const photonQueries = [];
  await context.route('https://photon.komoot.io/**', route => { photonQueries.push(new URL(route.request().url())); route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { osm_type: 'N', osm_id: 1, osm_key: 'natural', osm_value: 'peak', name: 'Matterhorn', state: 'Valais/Wallis', countrycode: 'CH' }, geometry: { type: 'Point', coordinates: [7.6586, 45.9763] } },
    { type: 'Feature', properties: { osm_type: 'R', osm_id: 2, osm_key: 'place', osm_value: 'town', name: 'Zermatt', state: 'Valais/Wallis', countrycode: 'CH', extent: [7.57, 46.06, 7.91, 45.92] }, geometry: { type: 'Point', coordinates: [7.7491, 46.0207] } },
  ] }) }); });
  const scope = page.locator('#search-scope');
  assert.ok(await scope.isVisible() && (await scope.getAttribute('aria-pressed')) === 'false');
  const scopeBox = await scope.boundingBox(), inputBox = await page.locator('#search-input').boundingBox();
  assert.ok(scopeBox.x + scopeBox.width <= field.x + field.width && inputBox.width >= 200, `globe and a usable field fit the phone bar: ${inputBox.width}`);
  await scope.click();
  assert.equal(await scope.getAttribute('aria-pressed'), 'true');
  const closeBox = await page.locator('#search-close').boundingBox();
  assert.ok(Math.abs(scopeBox.x + scopeBox.width - closeBox.x) < .5, 'the lit globe reaches the close button with no gap');
  assert.equal(await page.evaluate(() => localStorage.getItem('terra:searchScope')), '"world"');
  await page.fill('#search-input', 'zerm');
  await page.locator('#search-results button', { hasText: 'Zermatt' }).waitFor();
  assert.equal(photonQueries.length, 1);
  assert.match(await page.textContent('#search-results'), /Valais\/Wallis, Switzerland/);
  if (process.env.TERRA_WORLD_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_WORLD_SCREENSHOT, clip: { x: 0, y: 0, width: 390, height: 300 } });
  await page.locator('#search-results button', { hasText: 'Zermatt' }).click();
  const framed = await page.evaluate(async () => { const { map } = await import('/terra/app.js'); const c = map.getCenter(); return [c.lat, c.lng]; });
  assert.ok(Math.abs(framed[0] - 45.99) < .05 && Math.abs(framed[1] - 7.74) < .05, `framed Zermatt's extent: ${framed}`);
  // Opened again, the search lists what was chosen last; Enter alone does not pick it.
  await page.click('#open-search');
  assert.match(await page.textContent('#search-results'), /^Recent searchesClearZermattTown or village · Valais\/Wallis, Switzerland/);
  if (process.env.TERRA_RECENT_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_RECENT_SCREENSHOT, clip: { x: 0, y: 0, width: 390, height: 300 } });
  await page.press('#search-input', 'Enter');
  assert.ok(await page.locator('#search').isVisible());
  await page.locator('#search-results button', { hasText: 'Zermatt' }).click();
  assert.equal(await page.textContent('#point-title'), 'Zermatt');
  // The cross forgets one place, Clear all of them.
  await page.evaluate(() => { const list = JSON.parse(localStorage.getItem('terra:searches')); localStorage.setItem('terra:searches', JSON.stringify([...list, { name: 'Pinzolo', lat: 46.16, lon: 10.76, code: 'PPL' }])); });
  await page.click('#open-search');
  await page.getByRole('button', { name: 'Remove “Pinzolo” from recent searches' }).click();
  assert.ok(await page.locator('#search').isVisible());
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:searches')).map(f => f.name)), ['Zermatt']);
  assert.equal(await page.locator('#search-results .recent').count(), 1);
  await page.locator('#search-results .heading button').click();
  assert.equal(await page.locator('#search-results li').count(), 0);
  await page.fill('#search-input', 'zerm');
  await page.locator('#search-results button', { hasText: 'Zermatt' }).waitFor();
  assert.equal(photonQueries.length, 1, 'a repeated query comes from memory');
  await scope.click();
  assert.equal(await scope.getAttribute('aria-pressed'), 'false');
  await page.click('#search-close');
  await page.keyboard.press('Escape');
  await context.unroute('https://photon.komoot.io/**');
  if (process.env.TERRA_PHONE_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_PHONE_SCREENSHOT });
  // Saved places: a mapped point as a favourite (type guessed, comment), a bare point as a marker.
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('terra:places') || '[]'));
  await page.evaluate(async view => {
    const { map } = await import('/terra/app.js');
    map.jumpTo(view); await new Promise(resolve => map.once('idle', resolve));
    const point = map.project(view.center); map.fire('click', { point, lngLat: map.unproject(point) });
  }, poiView);
  await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden && !document.querySelector('#point-save').hidden);
  await page.click('#point-favourite');
  assert.ok(await page.locator('#place-form').isVisible() && await page.locator('#point-panorama').isHidden(), 'the form replaces the details');
  assert.equal(await page.inputValue('#place-name'), '<img src=x onerror=alert(1)>');
  assert.equal(await page.getAttribute('#place-form [data-favourite="true"]', 'aria-checked'), 'true');
  await page.fill('#place-comment', 'Water here\nall summer');
  const form = await page.locator('#point-sheet').boundingBox();
  assert.ok(form.y >= 0 && form.y + form.height <= 844, `place form fits the phone: ${JSON.stringify(form)}`);
  if (process.env.TERRA_PLACE_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_PLACE_SCREENSHOT });
  await page.click('#place-save');
  await page.waitForFunction(() => !document.querySelector('#point-saved').hidden && document.querySelector('#place-form').hidden);
  assert.equal(await page.textContent('#point-comment'), 'Water here\nall summer');
  if (process.env.TERRA_SAVED_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_SAVED_SCREENSHOT });
  assert.match(await page.textContent('#point-kind'), /^Favourite · /);
  let saved = await stored();
  assert.equal(saved.length, 1); assert.equal(saved[0].favourite, true); assert.notEqual(saved[0].type, 'place');
  // The favourite is drawn on the map.
  await page.waitForFunction(() => window.terraTestMap.queryRenderedFeatures({ layers: ['saved-places'] }).length === 1, null, { timeout: 5000 });
  await page.locator('#point-sheet [data-close]').click();
  await page.evaluate(async () => { const { map } = await import('/terra/app.js'); map.panBy([0, 150], { duration: 0 }); });
  await page.click('#center-readout');
  await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden && !document.querySelector('#point-save').hidden);
  await page.click('#point-marker');
  assert.equal(await page.getAttribute('#place-form [data-favourite="false"]', 'aria-checked'), 'true');
  await page.fill('#place-name', 'Car');
  await page.click('#place-types [data-type="parking"]');
  await page.click('#place-save');
  await page.waitForFunction(() => !document.querySelector('#point-saved').hidden);
  assert.equal(await page.textContent('#point-title'), 'Car');
  saved = await stored();
  assert.deepEqual(saved.map(p => [p.type, p.favourite]).at(-1), ['parking', false]);
  // My places: list (text stays text), filters, tap to show, edit, remove.
  await page.locator('#point-sheet [data-close]').click();
  await page.click('#open-places');
  await page.waitForFunction(() => document.querySelectorAll('#places-list li').length === 2);
  assert.equal(await page.locator('#places-list img').count(), 0);
  // Favourites and markers hidden on the map, each on its own.
  const pins = () => page.evaluate(async () => { const { map } = await import('/terra/app.js'); return (await map.getSource('saved-places').getData()).features.map(f => f.properties.favourite); });
  assert.deepEqual((await pins()).sort(), [false, true]);
  await page.click('#markers-map'); assert.deepEqual(await pins(), [true]); await page.click('#favourites-map'); assert.deepEqual(await pins(), []);
  assert.equal(await page.locator('#places-list li').count(), 2); await page.click('#markers-map'); await page.click('#favourites-map'); assert.equal((await pins()).length, 2);
  await page.click('#places-filter [data-filter="favourites"]');
  assert.equal(await page.locator('#places-list li').count(), 1);
  await page.click('#places-filter [data-filter="all"]');
  await page.selectOption('#places-type', 'parking');
  assert.equal(await page.locator('#places-list li').count(), 1);
  if (process.env.TERRA_PLACES_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_PLACES_SCREENSHOT });
  await page.selectOption('#places-type', '');
  const gpxWait = page.waitForEvent('download');
  await page.click('#places-export');
  const gpx = await fs.readFile(await (await gpxWait).path(), 'utf8');
  assert.equal((gpx.match(/<wpt /g) || []).length, 2); assert.match(gpx, /&lt;img src=x/);
  await page.locator('#places-list button', { hasText: 'Car' }).click();
  await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden && document.querySelector('#point-title').textContent === 'Car');
  await page.click('#point-edit');
  assert.equal(await page.inputValue('#place-name'), 'Car');
  await page.fill('#place-comment', 'Free on Sundays');
  await page.click('#place-save');
  await page.waitForFunction(() => document.querySelector('#point-comment').textContent === 'Free on Sundays');
  assert.equal((await stored()).length, 2, 'editing keeps one record');
  await page.click('#point-remove');
  assert.equal((await stored()).length, 2, 'one tap does not remove');
  await page.click('#point-remove');
  await page.waitForFunction(() => document.querySelector('#point-sheet').hidden);
  assert.equal((await stored()).length, 1);
  // Import puts back only what is missing.
  await page.click('#open-places');
  await page.setInputFiles('#places-file', { name: 'places.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx) });
  await page.waitForFunction(() => document.querySelectorAll('#places-list li').length === 2);
  assert.match(await page.textContent('#notice'), /Imported 1 of 2/);
  // Swipe left: a long swipe removes, Undo puts the place back where it was.
  const swipe = async (text, fraction) => {
    const row = await page.locator('#places-list .place-row', { hasText: text }).boundingBox();
    const y = row.y + row.height / 2, x0 = row.x + row.width - 20;
    await page.mouse.move(x0, y); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x0 - row.width * fraction * i / 8, y);
    await page.mouse.up();
  };
  await swipe('Car', .3);
  await page.waitForFunction(() => document.querySelector('#places-list li.open'));
  assert.equal((await stored()).length, 2, 'a short swipe only uncovers Remove');
  assert.equal(await page.isHidden('#point-sheet'), true, 'a swipe is not a tap');
  const uncovered = await page.locator('#places-list li.open .swipe-remove').boundingBox();
  await page.mouse.click(uncovered.x + uncovered.width - 30, uncovered.y + uncovered.height / 2);
  await page.waitForFunction(() => document.querySelectorAll('#places-list li').length === 1);
  const order = (await stored()).map(p => p.id);
  await page.locator('#notice button', { hasText: 'Undo' }).click();
  await page.waitForFunction(() => document.querySelectorAll('#places-list li').length === 2);
  await swipe('Car', .75);
  await page.waitForFunction(() => document.querySelectorAll('#places-list li').length === 1);
  assert.match(await page.textContent('#notice'), /removed/);
  assert.deepEqual((await stored()).map(p => p.id), order);
  await page.locator('#places-sheet [data-close]').click();
  // Saved-area frames only while Offline maps is open; the photo button switches to aerial photos.
  const frames = () => page.evaluate(() => window.terraTestMap.getLayoutProperty('saved-areas', 'visibility'));
  assert.equal(await frames(), 'none');
  await page.click('#open-packs');
  assert.equal(await frames(), 'visible');
  await page.locator('#packs-dialog [data-close]').click();
  assert.equal(await frames(), 'none');
  // Base-map button: map → aerial photos → geological map → map, green off the plain map; radar button.
  const visibility = id => page.evaluate(id => window.terraTestMap.getLayoutProperty(id, 'visibility'), id);
  const baseButton = () => page.evaluate(() => { const b = document.querySelector('#toggle-base'); return [b.querySelector('use').getAttribute('href'), b.classList.contains('active')]; });
  assert.deepEqual(await baseButton(), ['#i-map', false]);
  await page.click('#toggle-base');
  assert.equal(await visibility('aerial'), 'visible');
  assert.deepEqual(await baseButton(), ['#i-photo', true]);
  if (process.env.TERRA_LAYERS_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_LAYERS_SCREENSHOT });
  await page.click('#toggle-base');
  assert.equal(await visibility('aerial'), 'none', 'Geology replaces aerial photos');
  assert.ok([await visibility('rocks'), await visibility('geology')].includes('visible'), 'Geological map shown (in either style)');
  assert.deepEqual(await baseButton(), ['#i-rock', true]);
  await page.click('#toggle-base');
  assert.deepEqual([await visibility('rocks'), await visibility('geology')], ['none', 'none']);
  assert.deepEqual(await baseButton(), ['#i-map', false]);
  // Meteosat lightning, with the rain radar and in the storm layer's Live view.
  const eumetsat = [];
  await context.route('https://view.eumetsat.int/**', route => { eumetsat.push(route.request().url()); route.fulfill({ contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') }); });
  // Weather button: a column of weather layers, one at a time, green while one is on.
  const weatherState = () => page.evaluate(() => { const b = document.querySelector('#toggle-weather'); return [b.querySelector('use').getAttribute('href'), b.classList.contains('active'), document.querySelector('#weather-layer [aria-checked="true"]').dataset.weather]; });
  assert.deepEqual(await weatherState(), ['#i-weather', false, 'none']);
  await page.click('#toggle-weather');
  assert.equal(await page.getAttribute('#toggle-weather', 'aria-expanded'), 'true');
  await page.click('#weather-bar [data-weather="radar"]');
  assert.ok(await page.isHidden('#weather-bar'), 'Choosing a layer closes the column');
  assert.deepEqual(await weatherState(), ['#i-rain', true, 'radar']);
  assert.ok(await page.isVisible('.radar-bar:not(.layer-bar)'));
  // The last hour's lightning on top of the rain, as crosses (one image of the view each window).
  await page.waitForFunction(() => window.terraTestMap.getLayer('radar-lightning'));
  const radarOrder = await page.evaluate(() => window.terraTestMap.getStyle().layers.map(l => l.id).filter(id => /^radar/.test(id)));
  assert.equal(radarOrder.at(-1), 'radar-lightning', radarOrder.join());
  assert.equal(await page.evaluate(() => window.terraTestMap.getLayer('radar-lightning').type), 'symbol', 'crosses, not filled areas');
  assert.ok(radarOrder.length > 1, 'rain layers under the lightning');
  for (let k = 0; k < 100 && eumetsat.length < 2; k++) await page.waitForTimeout(50);
  assert.ok(eumetsat.length >= 2, 'the last hour and the last 15 minutes');
  assert.ok(eumetsat.every(u => !u.includes('{bbox') && /width=\d+&height=\d+/.test(u)), 'a picture of the view, not tiles');
  assert.deepEqual([...new Set(eumetsat.map(u => u.split('&time=')[1].split(',').length))].sort(), [3, 9], 'lists of times, not intervals');
  assert.match(await page.textContent('#map-credit'), /Radar DPC, OPERA · Lightning © EUMETSAT/);
  // Snow, forecast view: a fake 7×7 grid whose places above 1,800 m are snowy.
  const meteo = [];
  await context.route('https://api.open-meteo.com/**', route => {
    const q = new URL(route.request().url()).searchParams; meteo.push(q);
    const lats = q.get('latitude').split(','), start = Math.floor(Date.now() / 36e5) * 3600 - 86400, time = Array.from({ length: 8 * 24 }, (_, i) => start + i * 3600);
    // Storm grids: a thunderstorm everywhere 20 hours from now, calm otherwise.
    const storm = q.get('hourly').startsWith('cape'), wind = q.get('hourly').startsWith('wind_speed_10m'), profile = q.get('hourly').startsWith('cloud_cover_1000hPa');
    // Cloud profile: overcast at 850 and 800 hPa (1,500 and 2,000 m), clear elsewhere.
    if (profile) {
      const heights = { 1000: 100, 975: 300, 950: 500, 925: 750, 900: 1000, 850: 1500, 800: 2000, 700: 3000, 600: 4200, 500: 5500, 400: 7000, 300: 9000, 250: 10300, 200: 11800 };
      const hourly = { time, cloud_cover_low: time.map(() => 100), cloud_cover_mid: time.map(() => 0), cloud_cover_high: time.map(() => 0), precipitation: time.map(() => 0), cape: time.map(() => 0) };
      for (const [p, z] of Object.entries(heights)) { hourly[`geopotential_height_${p}hPa`] = time.map(() => z); hourly[`cloud_cover_${p}hPa`] = time.map(() => (p === '850' || p === '800') ? 100 : 0); hourly[`temperature_${p}hPa`] = time.map(() => 10 - z * .0065); }
      return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ elevation: 900, hourly }) });
    }
    // Fog grids: fog (300 m visibility) in the southern half, clear further north, low cloud everywhere.
    if (q.get('hourly') === 'visibility,cloud_cover_low') return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(lats.map((_, k) => ({ elevation: 500, hourly: { time, visibility: time.map(() => k <= 40 ? 300 : 20000), cloud_cover_low: time.map(() => 100) } }))) });
    // Wind grids: 10 km/h from the south at the ground (1,000 m), westerly aloft, stronger with height.
    const level = (z, speed) => ({ z: time.map(() => z), speed: time.map(() => speed), dir: time.map(() => 270) });
    const levels = { 900: level(950, 20), 850: level(1500, 30), 800: level(2000, 45), 700: level(3000, 70), 600: level(4200, 90), 500: level(5500, 100) };
    if (wind) return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(lats.map(() => ({ elevation: 1000, hourly: { time, wind_speed_10m: time.map(() => 10), wind_direction_10m: time.map(() => 180), wind_gusts_10m: time.map(() => 35),
      ...Object.fromEntries(Object.entries(levels).flatMap(([p, l]) => [[`wind_speed_${p}hPa`, l.speed], [`wind_direction_${p}hPa`, l.dir], [`geopotential_height_${p}hPa`, l.z]])) } }))) });
    const body = lats.map((_, k) => { const elevation = 400 + k * 60; return { elevation, hourly: storm
      ? { time, cape: time.map(() => 300), lightning_potential: time.map((t, i) => i === 44 ? 3 : null), weather_code: time.map((t, i) => i === 44 ? 96 : 3), precipitation: time.map(() => 0), precipitation_probability: time.map(() => 10) }
      : { time, snow_depth: time.map((t, i) => elevation > 1800 + (i > 100 ? 400 : 0) ? .4 : 0), freezing_level_height: time.map(() => 2000) } }; });
    route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
  });
  await page.evaluate(() => { globalThis.IMKS_WEATHER_ONLINE = true; window.terraTestMap.jumpTo({ zoom: Math.max(10, window.terraTestMap.getZoom()) }); });
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="snow"]');
  assert.deepEqual(await weatherState(), ['#i-snow', true, 'snow']);
  assert.ok(await page.isHidden('.radar-bar:not(.layer-bar)'), 'Snow replaces the radar');
  await page.waitForFunction(() => /Snow above about 1,8\d0 m/.test(document.querySelector('.snow-bar .layer-text').textContent));
  assert.equal(meteo.length, 1); assert.equal(meteo[0].get('hourly'), 'snow_depth,freezing_level_height');
  assert.equal(await visibility('snow-line'), 'visible');
  const ramp = await page.evaluate(() => window.terraTestMap.getPaintProperty('snow-line', 'color-relief-color'));
  assert.ok(ramp[3] < 1850 && ramp[5] > 1750, `snow tint around the line: ${JSON.stringify(ramp)}`);
  // Later in the week the line rises (the fake grid's snow melts below 2,200 m).
  await page.locator('.snow-bar .layer-slider').evaluate(el => { el.value = el.max; el.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.match(await page.textContent('.snow-bar .layer-text'), /Snow above about 2,[12]\d0 m/);
  assert.match(await page.textContent('.snow-bar .radar-time span'), /in \d+ days/);
  // Satellite view: the last six days of VIIRS snow maps, newest on top.
  await page.click('.snow-bar .layer-mode [data-mode="satellite"]');
  assert.ok(await page.isHidden('.snow-bar .layer-time') && await page.isVisible('.snow-bar .layer-note'));
  await page.waitForFunction(() => window.terraTestMap.getSource('snow-sat-5')?.tiles);
  const satellite = await page.evaluate(() => { const map = window.terraTestMap, ids = map.getStyle().layers.map(l => l.id); return { order: ids.filter(id => id.startsWith('snow-sat-')), newest: map.getSource('snow-sat-5').tiles[0], line: !!map.getLayer('snow-line') }; });
  assert.deepEqual(satellite.order, ['snow-sat-0', 'snow-sat-1', 'snow-sat-2', 'snow-sat-3', 'snow-sat-4', 'snow-sat-5']);
  assert.ok(satellite.newest.includes(`/VIIRS_NOAA21_NDSI_Snow_Cover/default/${new Date().toISOString().slice(0, 10)}/`), satellite.newest);
  assert.ok(!satellite.line);
  assert.match(await page.textContent('#map-credit'), /NASA GIBS/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).snowView), 'satellite');
  if (process.env.TERRA_SNOW_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_SNOW_SCREENSHOT });
  await page.click('.snow-bar .layer-mode [data-mode="forecast"]');
  // Tapping the shown layer again turns weather off.
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="snow"]');
  assert.deepEqual(await weatherState(), ['#i-weather', false, 'none']);
  assert.ok(await page.isHidden('.snow-bar'));
  assert.ok(!await page.evaluate(() => window.terraTestMap.getLayer('snow-line')));
  // Thunderstorms, forecast view: calm now, the jump goes to the storm 20 hours ahead.
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="storms"]');
  assert.deepEqual(await weatherState(), ['#i-storm', true, 'storms']);
  await page.waitForFunction(() => document.querySelector('.storm-bar .layer-text').textContent === 'No thunderstorms expected');
  const stormRequests = meteo.filter(q => q.get('hourly').startsWith('cape'));
  assert.equal(stormRequests.length, 3, '121 places in batches of 50');
  assert.equal(stormRequests[0].get('hourly'), 'cape,lightning_potential,weather_code,precipitation,precipitation_probability');
  assert.equal(await page.evaluate(() => window.terraTestMap.getSource('storm-risk')?.type), 'image');
  assert.match(await page.textContent('.storm-next'), /^Next: /);
  await page.click('.storm-next');
  assert.equal(await page.textContent('.storm-bar .layer-text'), 'Thunderstorms expected here, with hail');
  assert.match(await page.textContent('.storm-bar .radar-time span'), /in (19|20) h/);
  assert.ok(await page.isHidden('.storm-next'));
  assert.match(await page.textContent('#map-credit'), /Storm forecast/);
  // Live view: the last hour and the last 15 minutes of Meteosat lightning, newest on top.
  await page.click('.storm-bar .layer-mode [data-mode="live"]');
  assert.ok(await page.isHidden('.storm-bar .layer-time') && await page.isVisible('.storm-bar .layer-note'));
  await page.waitForFunction(() => window.terraTestMap.getSource('storm-live-recent')?.tiles);
  const live = await page.evaluate(() => { const map = window.terraTestMap; return { order: map.getStyle().layers.map(l => l.id).filter(id => id.startsWith('storm-')), tiles: ['storm-live-hour', 'storm-live-recent'].map(id => map.getSource(id).tiles[0]) }; });
  assert.deepEqual(live.order, ['storm-live-hour', 'storm-live-recent']);
  const times = live.tiles.map(url => { assert.ok(url.includes('layers=mtg_fd%3Ali_afa')); return url.split('&time=')[1].split(',').map(Date.parse); });
  assert.deepEqual(times.map(l => l.length), [9, 3]); assert.equal(times[1][0] - times[0][8], 300e3);
  assert.match(await page.textContent('.storm-bar .layer-text'), /^Lightning to /);
  assert.match(await page.textContent('#map-credit'), /EUMETSAT/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).stormView), 'live');
  if (process.env.TERRA_STORM_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_STORM_SCREENSHOT });
  await page.click('.storm-bar .layer-mode [data-mode="forecast"]');
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="storms"]');
  assert.ok(await page.isHidden('.storm-bar'));
  assert.ok(!await page.evaluate(() => window.terraTestMap.getLayer('storm-risk')));
  // Wind: arrows at 2,500 m (between the 2,000 and 3,000 m levels), then at the ground.
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="wind"]');
  assert.deepEqual(await weatherState(), ['#i-wind', true, 'wind']);
  await page.waitForFunction(() => /^2,500 m: /.test(document.querySelector('.wind-bar .layer-text').textContent));
  assert.equal(await page.textContent('.wind-bar .layer-text'), '2,500 m: 58 km/h from the west');
  const windRequests = meteo.filter(q => q.get('hourly').startsWith('wind_speed_10m'));
  assert.equal(windRequests.length, 2, '81 places in batches of 50');
  assert.ok(windRequests[0].get('hourly').includes('geopotential_height_700hPa'));
  assert.ok(await page.isHidden('.wind-bar .layer-mode'), 'one view: no view buttons');
  const arrows = await page.evaluate(async () => { const map = window.terraTestMap, f = (await map.getSource('wind-arrows').getData()).features; return { n: f.length, labels: f.filter(a => a.properties.label).length, first: (({ speed, direction }) => ({ speed, direction }))(f[0].properties), top: map.getStyle().layers.at(-1).id }; });
  assert.ok(arrows.n >= 130 && arrows.labels > arrows.n / 14 && arrows.labels < arrows.n / 6, `arrows across the view: ${arrows.n}, ${arrows.labels} with their speed`);
  assert.deepEqual([arrows.first, arrows.top], [{ speed: 58, direction: 270 }, 'wind-arrows']);
  await page.selectOption('.wind-height', '0');
  assert.equal(await page.textContent('.wind-bar .layer-text'), 'Ground: 10 km/h from the south, gusts 35');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).windHeight), 0);
  assert.match(await page.textContent('#map-credit'), /Wind: Open-Meteo/);
  // Animate: particles on their own canvas over the map, remembered; off again clears it.
  await page.click('.wind-animate');
  assert.equal(await page.getAttribute('.wind-animate', 'aria-pressed'), 'true');
  await page.waitForFunction(async limit => { const c = document.querySelector('.wind-particles'); if (!c || c.hidden || !c.width) return false; const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }), g = copy.getContext('2d', { willReadFrequently: true }); for (let n = 0; n < 12; n++) { await new Promise(requestAnimationFrame); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > limit) return true; } return false; }, 0);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).windAnimate), true);
  assert.equal(await page.evaluate(async () => (await window.terraTestMap.getSource('wind-arrows').getData()).features.length), 0, 'particles instead of arrows');
  if (process.env.TERRA_WIND_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_WIND_SCREENSHOT });
  await page.click('.wind-animate');
  assert.ok(await page.isHidden('.wind-particles'));
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="wind"]');
  assert.ok(await page.isHidden('.wind-bar'));
  assert.ok(!await page.evaluate(() => window.terraTestMap.getLayer('wind-arrows')));
  // Fog: the grid's fog as a soft image, fog at the centre, the cloud deck's heights in the note.
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="cloud"]');
  assert.deepEqual(await weatherState(), ['#i-fog', true, 'cloud']);
  await page.waitForFunction(() => /^Fog here/.test(document.querySelector('.cloud-bar .layer-text').textContent));
  const fogRequests = meteo.filter(q => q.get('hourly') === 'visibility,cloud_cover_low');
  assert.equal(fogRequests.length, 2, '81 places in batches of 50');
  assert.equal(fogRequests[0].get('past_days'), '0');
  assert.equal(await page.evaluate(() => window.terraTestMap.getSource('fog-field')?.type), 'image');
  assert.notEqual(await visibility('fog-field'), 'none');
  await page.waitForFunction(() => /cloud 1,250–2,500 m, clear above/.test(document.querySelector('.cloud-bar .fog-cloud').textContent));
  assert.match(await page.textContent('#map-credit'), /Fog: Open-Meteo/);
  await page.waitForFunction(() => document.querySelector('#toggle-weather').getAttribute('aria-busy') === 'false');
  // A small pan keeps the grid (no new request).
  await page.evaluate(() => { const map = window.terraTestMap, c = map.getCenter(); map.jumpTo({ center: [c.lng + .05, c.lat + .03] }); });
  await page.waitForTimeout(300);
  assert.equal(meteo.filter(q => q.get('hourly') === 'visibility,cloud_cover_low').length, 2);
  if (process.env.TERRA_CLOUD_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_CLOUD_SCREENSHOT });
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="cloud"]');
  assert.ok(await page.isHidden('.cloud-bar'));
  assert.ok(!await page.evaluate(() => window.terraTestMap.getLayer('fog-field')));
  // Avalanches: fake bulletins for every region of the areas asked for, 3 above 2,000 m and 2 below.
  await import('../terra/avalanche-regions.js');
  const avalancheAreas = new Map(globalThis.TERRA_AVALANCHE_REGIONS.map(a => [a.key, a.regions.map(r => r.id)]));
  const avalancheFiles = [];
  await context.route('https://static.avalanche.report/**', route => {
    const url = route.request().url(), [, date, key] = url.match(/(\d{4}-\d{2}-\d{2})-([^/]+)\.json$/) || [];
    avalancheFiles.push(key);
    const start = new Date(`${date}T00:00:00`), end = new Date(+start + 864e5);
    const bulletins = [{ bulletinID: `${key}-${date}`, publicationTime: start.toISOString(), validTime: { startTime: start.toISOString(), endTime: end.toISOString() },
      regions: (avalancheAreas.get(key) || []).map(id => ({ regionID: id, name: `Region ${id}` })),
      dangerRatings: [{ mainValue: 'considerable', elevation: { lowerBound: '2000' } }, { mainValue: 'moderate', elevation: { upperBound: '2000' } }],
      avalancheProblems: [{ problemType: 'wind_slab', aspects: ['N', 'NE', 'NW'], elevation: { lowerBound: '2200' } }] }];
    route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ bulletins }) });
  });
  await page.evaluate(() => { globalThis.IMKS_AVALANCHE_ONLINE = true; });
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="avalanche"]');
  assert.deepEqual(await weatherState(), ['#i-avalanche', true, 'avalanche']);
  await page.waitForFunction(() => /considerable/.test(document.querySelector('.avalanche-bar .layer-text').textContent));
  assert.equal(await page.textContent('.avalanche-bar .layer-text'), '3 considerable above 2,000 m, 2 below');
  assert.match(await page.textContent('.avalanche-bar .av-detail'), /^Region [^:]+: wind slab \(N, NE, NW above 2,200 m\)$/);
  assert.ok(avalancheFiles.length >= 3, 'yesterday, today and tomorrow');
  const avalancheMap = await page.evaluate(async () => { const map = window.terraTestMap, data = await map.getSource('avalanche-regions').getData(); return { n: data.features.length, first: data.features[0].properties, layers: ['avalanche-regions', 'avalanche-lines', 'avalanche-labels'].map(id => !!map.getLayer(id)) }; });
  assert.ok(avalancheMap.n > 0);
  assert.deepEqual([avalancheMap.first.level, avalancheMap.first.label, avalancheMap.layers], [3, '3 above 2,000 m\n2 below', [true, true, true]]);
  assert.match(await page.textContent('#map-credit'), /Avalanches: EAWS services/);
  if (process.env.TERRA_AVALANCHE_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_AVALANCHE_SCREENSHOT });
  // Slopes: from zoom 12, image tiles of care/avoid slopes in place of the regions.
  await page.click('.avalanche-bar .layer-mode [data-mode="slopes"]');
  await page.evaluate(() => window.terraTestMap.jumpTo({ zoom: 12.5 }));
  await page.waitForFunction(() => window.terraTestMap.getStyle().layers.some(l => l.id.startsWith('avalanche-slope-')));
  assert.ok(!await page.evaluate(() => window.terraTestMap.getLayer('avalanche-regions')));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).avalancheView), 'slopes');
  await page.click('.avalanche-bar .layer-mode [data-mode="regions"]');
  await page.click('#toggle-weather');
  await page.click('#weather-bar [data-weather="avalanche"]');
  assert.ok(await page.isHidden('.avalanche-bar'));
  assert.ok(!await page.evaluate(() => window.terraTestMap.getStyle().layers.some(l => l.id.startsWith('avalanche-'))));
  await page.evaluate(() => { globalThis.IMKS_AVALANCHE_ONLINE = false; });
  await page.evaluate(() => { globalThis.IMKS_WEATHER_ONLINE = false; });
  // North: turned map → north up; north up → follows the compass (green); again → north up.
  await page.evaluate(() => window.terraTestMap.jumpTo({ bearing: 40 }));
  await page.click('#north');
  await page.waitForFunction(() => Math.abs(window.terraTestMap.getBearing()) < .5);
  assert.equal(await page.getAttribute('#north', 'aria-pressed'), 'false');
  await context.grantPermissions(['accelerometer', 'gyroscope', 'magnetometer'], { origin });
  await page.click('#north');
  assert.equal(await page.getAttribute('#north', 'aria-pressed'), 'true');
  // A phone lying flat, its top edge toward 70°, read as a sensor would: again and again.
  await page.waitForFunction(() => {
    dispatchEvent(Object.assign(new Event('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'), { alpha: 290, beta: 0, gamma: 0, absolute: true }));
    return Math.abs(window.terraTestMap.getBearing() - 70) < 2;
  }, null, { polling: 30 });
  await page.click('#north');
  assert.equal(await page.getAttribute('#north', 'aria-pressed'), 'false');
  await page.waitForFunction(() => Math.abs(window.terraTestMap.getBearing()) < .5);
  // Track recorder: start, a point on request (and why not, when too close), live track, pause, resume, stop.
  await context.grantPermissions(['geolocation'], { origin });
  await context.setGeolocation({ latitude: 46.5, longitude: 11.35, accuracy: 8 });
  assert.ok(await page.isHidden('#rec-chip'));
  await page.click('#open-track');
  assert.ok(await page.isVisible('#rec-start') && await page.isHidden('#rec-stop'));
  await page.click('#rec-start');
  await page.waitForFunction(() => /Recording · 1 point/.test(document.querySelector('#rec-chip-text').textContent));
  assert.ok(await page.isVisible('#rec-chip') && await page.isVisible('#rec-pause') && await page.isHidden('#rec-start'));
  await page.click('#rec-now');
  await page.waitForFunction(() => /No new point: you are \d+ m from the last one/.test(document.querySelector('#notice').textContent));
  await context.setGeolocation({ latitude: 46.5006, longitude: 11.35, accuracy: 8 });
  await page.click('#rec-now');
  await page.waitForFunction(() => /Point 2 added/.test(document.querySelector('#notice').textContent));
  const liveFixes = () => page.evaluate(async () => (await window.terraTestMap.getSource('live-track').getData()).features?.find(f => f.properties.kind === 'fix')?.geometry.coordinates.length ?? 0);
  // (Seconds apart, so drawn as a ride: only the fixes and the last position.)
  await page.waitForFunction(async () => (await window.terraTestMap.getSource('live-track').getData()).features?.find(f => f.properties.kind === 'fix')?.geometry.coordinates.length === 2);
  assert.ok(await page.evaluate(async () => (await window.terraTestMap.getSource('live-track').getData()).features.some(f => f.properties.kind === 'last')), 'the trip is drawn live');
  if (process.env.TERRA_REC_SCREENSHOT) { await page.screenshot({ path: `${process.env.TERRA_REC_SCREENSHOT}-sheet.png` }); await page.locator('#log-sheet [data-close]').click(); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.TERRA_REC_SCREENSHOT}-map.png` }); await page.click('#open-track'); }
  await page.uncheck('#rec-live');
  await page.waitForFunction(async () => !(await window.terraTestMap.getSource('live-track').getData()).features?.length);
  await page.check('#rec-live');
  await page.click('#rec-pause');
  assert.match(await page.textContent('#rec-chip-text'), /Paused · 2 points/);
  assert.ok(await page.isVisible('#rec-resume') && await page.isHidden('#rec-now'));
  await page.click('#rec-resume');
  await page.waitForFunction(() => /Recording · 3 points/.test(document.querySelector('#rec-chip-text').textContent), null, { timeout: 30000 });
  assert.match(await page.locator('#log-list .log-trip').first().textContent(), /recording.*3 points.*1 pause/);
  await page.click('#rec-stop');
  // (The track ends where you stopped: one more point.)
  await page.waitForFunction(() => document.querySelector('#rec-chip').hidden && /Trip saved: 4 points/.test(document.querySelector('#notice').textContent));
  assert.equal(await liveFixes(), 0, 'no live track once stopped');
  // Stop builds the trip's track and keeps it (here: two rides, nothing to route).
  // (Read only once Terra has made the database: opening it first would make it without its store.)
  const keptTracks = () => page.evaluate(async () => {
    if (!(await indexedDB.databases()).some(d => d.name === 'terra-trips')) return [];
    return new Promise(resolve => {
      const request = indexedDB.open('terra-trips');
      request.onsuccess = () => { const db = request.result; if (!db.objectStoreNames.contains('tracks')) { db.close(); resolve([]); return; } const all = db.transaction('tracks').objectStore('tracks').getAll(); all.onsuccess = () => { db.close(); resolve(all.result); }; };
      request.onerror = () => resolve([]);
    });
  });
  for (let i = 0; i < 100 && !(await keptTracks()).length; i++) await page.waitForTimeout(100);
  const [kept] = await keptTracks();
  assert.match(kept.key, /^4:/); assert.equal(kept.mode, 'hike'); assert.ok(Number.isInteger(kept.version), 'kept with the version of the trace rules'); assert.ok(kept.track.segments.every(line => line.every(p => p[0] === line[0][0] && p[1] === line[0][1])), 'nothing walked: two rides, then standing still');
  assert.equal(await page.locator('#log-list li').count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // Last trip opens the kept track (no routing again): here, nothing walked.
  await page.click('#rec-show');
  await page.waitForFunction(() => /too far apart to have been walked/.test(document.querySelector('#notice').textContent));
  assert.ok(await page.isVisible('#route-sheet'));
  // Names, saved routes, and everything kept on the map: an imported track
  // (with times) is named, saved, listed, drawn with the trips, and found
  // again by tapping its line.
  const here = await page.evaluate(() => { const c = window.terraTestMap.getCenter(); return [c.lng, c.lat]; });
  const T1 = Date.UTC(2026, 6, 4, 7, 0);
  const trkpts = Array.from({ length: 13 }, (_, i) => `<trkpt lat="${(here[1] - .004 + i * .0007).toFixed(6)}" lon="${(here[0] - .006 + i * .001).toFixed(6)}"><ele>${900 + i * 10}</ele><time>${new Date(T1 + i * 600000).toISOString()}</time></trkpt>`).join('');
  await page.setInputFiles('#route-file', { name: 'Morning walk.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(`<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${trkpts}</trkseg></trk></gpx>`) });
  await page.waitForFunction(() => !document.querySelector('#route-naming').hidden && !document.querySelector('#route-save').disabled, null, { timeout: 30000 });
  assert.equal(await page.inputValue('#route-name'), 'Morning walk', 'named after the file');
  assert.match(await page.textContent('#route-when'), /\d:\d\d\D*–\d+:\d\d\D* · 2 h 00$/, 'its day, times and total duration');
  await page.fill('#route-name', 'Ridge loop'); await page.press('#route-name', 'Enter');
  await page.click('#route-save');
  await page.waitForFunction(() => /Saved “Ridge loop”/.test(document.querySelector('#notice').textContent));
  assert.equal(await page.textContent('#route-save'), 'Saved'); assert.ok(await page.isDisabled('#route-save'));
  assert.match(await page.textContent('#route-when'), /Saved /);
  await page.locator('#route-saved summary').click();
  await page.waitForFunction(() => document.querySelectorAll('#route-saved-list li').length === 1);
  assert.match(await page.textContent('#route-saved-list'), /Ridge loop · shown.*Hike · .*km/);
  await page.check('#route-saved-map');
  const mineKinds = () => page.evaluate(() => window.terraTestMap.getSource('mine').serialize().data.features.map(f => f.properties.kind).sort().join());
  await page.waitForFunction(() => window.terraTestMap.getSource('mine').serialize().data.features.length === 1);
  assert.equal(await mineKinds(), 'route');
  if (process.env.TERRA_MINE_SCREENSHOT) { await page.waitForTimeout(300); await page.locator('#route-sheet .sheet-body').evaluate(el => { el.scrollTop = el.scrollHeight; }); await page.screenshot({ path: `${process.env.TERRA_MINE_SCREENSHOT}-route.png` }); await page.locator('#route-sheet .sheet-body').evaluate(el => { el.scrollTop = 0; }); await page.screenshot({ path: `${process.env.TERRA_MINE_SCREENSHOT}-route-top.png` }); }
  // The trips join them on the map from the Track sheet; a trip's row shows its times and duration.
  await page.locator('#route-sheet [data-close]').click();
  await page.click('#open-track');
  assert.match(await page.locator('#log-list .log-trip').first().textContent(), /\d:\d\d(?: [AP]M)? · \d+ min4 points/);
  await page.check('#log-on-map');
  await page.waitForFunction(() => window.terraTestMap.getSource('mine').serialize().data.features.length === 2);
  assert.equal(await mineKinds(), 'route,trip');
  if (process.env.TERRA_MINE_SCREENSHOT) await page.screenshot({ path: `${process.env.TERRA_MINE_SCREENSHOT}-track.png` });
  // Closed sheets: a tap on the saved route's line says which it is, and opens it.
  await page.locator('#log-sheet [data-close]').click();
  await page.evaluate(() => new Promise(resolve => window.terraTestMap.once('idle', resolve)));
  const at = await page.evaluate(([lon, lat]) => { const p = window.terraTestMap.project([lon, lat]), r = window.terraTestMap.getCanvas().getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }, [here[0] - .006 + 6 * .001, here[1] - .004 + 6 * .0007]);
  await page.mouse.click(at[0], at[1]);
  await page.waitForSelector('.mine-menu .mine-item');
  assert.match(await page.textContent('.mine-menu'), /Ridge loop.*Hike/);
  if (process.env.TERRA_MINE_SCREENSHOT) await page.screenshot({ path: `${process.env.TERRA_MINE_SCREENSHOT}-map.png` });
  await page.click('.mine-menu .mine-item');
  await page.waitForFunction(() => !document.querySelector('#route-sheet').hidden && document.querySelector('#route-name').value === 'Ridge loop' && document.querySelector('#route-save').textContent === 'Saved');
  // Removed: no longer saved, and gone from the map.
  await page.click('#route-saved-list .log-remove'); await page.click('#route-saved-list .log-remove');
  await page.waitForFunction(() => !document.querySelectorAll('#route-saved-list li').length && window.terraTestMap.getSource('mine').serialize().data.features.length === 1);
  assert.equal(await page.textContent('#route-save'), 'Save');
  await page.uncheck('#route-saved-map');
  await page.locator('#route-clear').click(); await page.locator('#route-clear').click();
  await page.locator('#route-sheet [data-close]').click();
  // Route here: from your position to the tapped place; with a route on the map, one more point.
  const routePoints = () => page.evaluate(() => JSON.parse(localStorage.getItem('terra:route'))?.points ?? []);
  const canvasBox = await page.locator('#map canvas').first().boundingBox();
  const tapMap = async (dx, dy) => {
    await page.evaluate(() => new Promise(resolve => { const m = window.terraTestMap; if (m.isMoving()) m.once('moveend', resolve); else resolve(); }));
    await page.mouse.click(canvasBox.x + canvasBox.width / 2 + dx, canvasBox.y + canvasBox.height / 2 + dy);
    await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden);
  };
  await context.setGeolocation({ latitude: 46.501, longitude: 11.351, accuracy: 8 });
  await tapMap(120, 60);
  assert.equal(await page.getAttribute('#point-route', 'aria-label'), 'Route here');
  if (process.env.TERRA_ROUTE_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_ROUTE_SCREENSHOT });
  await page.click('#point-route');
  await page.waitForFunction(() => !document.querySelector('#route-sheet').hidden && JSON.parse(localStorage.getItem('terra:route')).points.length === 2);
  const firstPoints = await routePoints();
  assert.ok(Math.abs(firstPoints[0][0] - 11.351) < 1e-3 && Math.abs(firstPoints[0][1] - 46.501) < 1e-3, `starts at your position: ${firstPoints[0]}`);
  await page.locator('#route-sheet [data-close]').click();
  await page.waitForTimeout(700);
  await tapMap(60, 120);
  assert.equal(await page.getAttribute('#point-route', 'aria-label'), 'Add to route');
  await page.click('#point-route');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('terra:route')).points.length === 3);
  assert.deepEqual((await routePoints()).slice(0, 2), firstPoints, 'the place is added at the end');
  assert.ok(await page.isVisible('#route-sheet'));
  await page.locator('#route-clear').click(); await page.locator('#route-clear').click();
  await page.locator('#route-sheet [data-close]').click();
  // Phones: a sheet is dragged lower by its header (and stays open, its
  // actions in reach), a tap on the header brings it back, dragged away it closes.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#open-route');
  await page.waitForTimeout(400);
  const sheetBox = () => page.locator('#route-sheet').boundingBox();
  const tall = await sheetBox();
  const dragHead = async (from, to) => { await page.mouse.move(195, from); await page.mouse.down(); await page.mouse.move(195, (from + to) / 2, { steps: 4 }); await page.mouse.move(195, to, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(300); };
  await dragHead(tall.y + 10, tall.y + 10 + (tall.height - 70) / 2);
  const low = await sheetBox();
  assert.ok(await page.isVisible('#route-sheet') && low.height < tall.height - 40 && low.height >= 120, `dragged lower: ${JSON.stringify([tall, low])}`);
  const undo = await page.locator('#route-undo').boundingBox();
  assert.ok(undo.y >= low.y && undo.y + undo.height <= 844 + 1, `the route actions stay in reach: ${JSON.stringify(undo)}`);
  await page.mouse.click(195, low.y + 10); await page.waitForTimeout(300);
  assert.ok(Math.abs((await sheetBox()).height - tall.height) < 4, 'a tap brings it back');
  await dragHead(tall.y + 10, 840);
  assert.ok(await page.locator('#route-sheet').isHidden(), 'dragged away: closed');
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.click('#open-settings');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, [], 'No uncaught errors');
  console.log('Terra browser: paired import, vector/DEM rendering, generated contours, recoloring, persistence, offline reload, safe details, map centre readout, saved places, export, deletion and phone layout passed.');
  await context.close();
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

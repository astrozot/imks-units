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
  await context.route('**/*', route => (route.request().url().startsWith(origin) || route.request().url().startsWith('blob:')) ? route.continue() : route.abort());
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
  const overlays = () => page.evaluate(async () => { const { map } = await import('/terra/app.js'); return [document.querySelector('#aerial').checked, document.querySelector('#geology').checked, map.getLayoutProperty('aerial', 'visibility'), map.getLayoutProperty('geology', 'visibility')]; });
  await page.click('label:has(#geology)');
  // Rock types by default (Macrostrat + national rock tiles), survey maps on request.
  const rockLayers = () => page.evaluate(async () => { const { map } = await import('/terra/app.js'); return ['geology', 'rocks-world', 'rocks'].map(id => map.getLayoutProperty(id, 'visibility')); });
  assert.deepEqual(await rockLayers(), ['none', 'visible', 'visible']);
  assert.equal(await page.locator('#rock-legend li').count(), 10);
  await page.click('#geology-style [data-style="maps"]');
  assert.deepEqual(await rockLayers(), ['visible', 'none', 'none']);
  assert.ok(await page.locator('#rock-legend').isHidden());
  assert.deepEqual(await overlays(), [false, true, 'none', 'visible']);
  await page.click('label:has(#aerial)');
  assert.deepEqual(await overlays(), [true, false, 'visible', 'none']);
  await page.click('label:has(#aerial)');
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
  // Credits: no MapLibre (i) popup; the map line opens Credits in Options.
  assert.equal(await page.locator('.maplibregl-ctrl-attrib').count(), 0);
  await page.click('#map-credit');
  await page.waitForFunction(() => !document.querySelector('#settings-dialog').hidden);
  assert.ok(await page.locator('#credits').isVisible() && /OpenStreetMap contributors/.test(await page.locator('.credits').textContent()));
  await page.locator('#settings-dialog [data-close]').click();
  await page.click('#open-settings');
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
  await page.click('#open-search');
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
  // Layers button: a strip with aerial photos, rain radar and geology, green while one is on.
  const visibility = id => page.evaluate(id => window.terraTestMap.getLayoutProperty(id, 'visibility'), id);
  assert.ok(await page.isHidden('#layer-bar'));
  await page.click('#toggle-layers');
  assert.equal(await page.getAttribute('#toggle-layers', 'aria-expanded'), 'true');
  await page.click('#layer-bar [data-layer="aerial"]');
  assert.equal(await visibility('aerial'), 'visible');
  assert.equal(await page.getAttribute('#layer-bar [data-layer="aerial"]', 'aria-pressed'), 'true');
  assert.ok(await page.evaluate(() => document.querySelector('#toggle-layers').classList.contains('active')));
  if (process.env.TERRA_LAYERS_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_LAYERS_SCREENSHOT });
  await page.click('#layer-bar [data-layer="geology"]');
  assert.equal(await visibility('aerial'), 'none', 'Geology replaces aerial photos');
  assert.equal(await page.getAttribute('#layer-bar [data-layer="aerial"]', 'aria-pressed'), 'false');
  assert.equal(await page.getAttribute('#layer-bar [data-layer="geology"]', 'aria-pressed'), 'true');
  await page.click('#layer-bar [data-layer="geology"]');
  assert.ok(!await page.evaluate(() => document.querySelector('#toggle-layers').classList.contains('active')));
  await page.click('#toggle-layers');
  assert.ok(await page.isHidden('#layer-bar'), 'The layers button closes its column');
  assert.equal(await page.getAttribute('#toggle-layers', 'aria-expanded'), 'false');
  await page.click('#toggle-layers');
  await page.mouse.click(200, 400);
  assert.ok(await page.isHidden('#layer-bar'), 'A tap elsewhere closes the strip');
  await page.keyboard.press('Escape'); // and the tap opened that place's details
  await page.waitForFunction(() => document.querySelector('#point-sheet').hidden);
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
  await page.waitForFunction(() => document.querySelector('#rec-chip').hidden && /Trip saved: 3 points/.test(document.querySelector('#notice').textContent));
  assert.equal(await liveFixes(), 0, 'no live track once stopped');
  assert.equal(await page.locator('#log-list li').count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('#log-sheet [data-close]').click();
  await page.click('#open-settings');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, [], 'No uncaught errors');
  console.log('Terra browser: paired import, vector/DEM rendering, generated contours, recoloring, persistence, offline reload, safe details, map centre readout, saved places, export, deletion and phone layout passed.');
  await context.close();
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

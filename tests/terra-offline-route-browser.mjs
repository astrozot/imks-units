// A route saved for offline use in the browser: saved from its sheet, then
// Terra restarted without a connection: the same line, its map, its turns and
// its forecast, and nothing claimed beside it. Synthetic sources.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fixtures, layer } from './terra-fixtures.mjs';
import { toLonLat } from '../terra/route-graph.js';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname), shot = process.env.TERRA_OFFLINE_SCREENSHOT;
const trail = { class: 'path', subclass: 'path' };
const fixture = fixtures(layer('transportation', [[2, [[0, 2000], [2000, 2000], [4096, 2000]], trail], [2, [[2000, 0], [2000, 2000], [2000, 4096]], trail]]));
const at = (x, y) => toLonLat(8686 * 4096 + x, 5837 * 4096 + y);
const server = http.createServer(async (req, res) => {
  try {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + '/')) throw new Error('Invalid path');
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
    res.setHeader('content-type', ({ '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' })[path.extname(file)] || 'application/octet-stream');
    res.end(await fs.readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { longitude: at(1000, 2000)[0], latitude: at(1000, 2000)[1], accuracy: 5 } });
  let tiles = 0, routed = 0, living = 0, silent = true, hold = null; const forecasts = [], cors = { 'Access-Control-Allow-Origin': '*' };
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === 'blob:') return route.continue();
    if (url.hostname.startsWith('terra-tiles.')) {
      if (url.pathname === '/tilejson') return route.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/planet/20260101_000000_pt/{z}/{x}/{y}.pbf'] }, headers: cors });
      tiles++; if (hold && tiles > 5) await hold;
      return route.fulfill({ contentType: 'application/x-protobuf', body: fixture.vectorTile, headers: cors }).catch(() => {});
    }
    if (url.hostname === 'tiles.mapterhorn.com') return route.fulfill({ contentType: 'image/png', body: fixture.demTile, headers: cors }).catch(() => {});
    // BRouter goes a little beside the path, as the on-device router never would.
    if (url.hostname.includes('brouter')) {
      routed++; const [a, b] = url.searchParams.get('lonlats').split('|').map(p => p.split(',').map(Number)), corner = [b[0], a[1]];
      return route.fulfill({ json: { features: [{ geometry: { coordinates: [a, [(a[0] + corner[0]) / 2, a[1] + .00005], corner, b].map(p => [...p, 700]) }, properties: { 'total-time': 600 } }] }, headers: cors });
    }
    if (url.hostname.endsWith('open-meteo.com')) {
      const lats = url.searchParams.get('latitude').split(','), names = url.searchParams.get('hourly').split(','), start = Math.floor(Date.now() / 864e5) * 86400;
      if (url.hostname.startsWith('api.')) forecasts.push(lats.length);
      const one = () => ({ elevation: 700, hourly: { time: Array.from({ length: 192 }, (_, i) => start + i * 3600), ...Object.fromEntries(names.map(name => [name, Array.from({ length: 192 }, () => 7)])) } });
      return route.fulfill({ json: lats.length > 1 ? lats.map(one) : one(), headers: cors });
    }
    // One plant and one bird, seen here; `silent`: iNaturalist does not answer.
    if (url.hostname === 'api.inaturalist.org' && !silent) {
      living++; const get = k => url.searchParams.get(k), one = get('iconic_taxa') === 'Plantae' ? [1, 'Plantae'] : [2, 'Aves'], small = id => ({ url: `https://inaturalist-open-data.s3.amazonaws.com/photos/${id}/square.png`, license_code: 'cc-by', attribution_name: 'Anna Foto' });
      if (url.pathname.endsWith('/observations')) return route.fulfill({ json: { total_results: 1, results: [{ location: `${get('lat')},${get('lng')}`, user: { id: 1 }, taxon: { id: one[0], rank: 'species', ancestor_ids: [one[0]], iconic_taxon_name: one[1] } }] }, headers: cors });
      return route.fulfill({ json: { results: url.pathname.split('/').pop().split(',').map(id => ({ id: +id, name: `Species ${id}`, preferred_common_name: id === '1' ? 'Alpine poppy' : 'Alpine chough', iconic_taxon_name: id === '1' ? 'Plantae' : 'Aves', default_photo: small(id) })) }, headers: cors });
    }
    if (url.hostname === 'inaturalist-open-data.s3.amazonaws.com' && !silent) return route.fulfill({ contentType: 'image/png', body: fixture.demTile, headers: cors });
    return route.abort();
  });
  await context.addInitScript(({ points, camera }) => {
    globalThis.IMKS_WEATHER_ONLINE = globalThis.IMKS_NATURE_ONLINE = true;
    if (!localStorage.getItem('terra:route')) { localStorage.setItem('terra:route', JSON.stringify({ mode: 'hike', points, loop: false, name: 'Test ride' })); localStorage.setItem('terra:camera', JSON.stringify(camera)); localStorage.setItem('terra:offline-tip', 'true'); }
  }, { points: [at(1000, 2000), at(2000, 3000)], camera: { center: at(1000, 2000), zoom: 14 } });
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  const ready = () => page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
  const label = text => page.waitForFunction(text => new RegExp(text).test(document.querySelector('#route-offline').textContent) && !document.querySelector('#route-offline').hidden, text).catch(async error => { console.log(await page.evaluate(() => ['route-offline', 'route-note', 'notice', 'area-progress'].map(id => document.getElementById(id).textContent)), errors); throw error; });
  const regions = () => page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions')));
  await page.goto(origin + '/terra/'); await ready(); await page.click('#open-route');
  await label('^Save for offline use$');
  if (shot) await page.screenshot({ path: `${shot}-save.png` });
  // Following it unsaved: a reminder that saves it. Cancelled half way: nothing is kept.
  let release; hold = new Promise(resolve => { release = resolve; }); tiles = 0;
  await page.click('#route-follow'); await page.waitForFunction(() => /turns of this route are not known/.test(document.querySelector('#notice').textContent)); await page.click('#notice button:has-text("Save")'); await page.click('#follow-stop'); await page.click('#open-route'); await label('^Saving for offline use… \\d+%$');
  if (shot) await page.screenshot({ path: `${shot}-saving.png` });
  await page.click('#route-offline'); release(); hold = null; await label('^Save for offline use$'); assert.equal((await regions()).length, 0);
  // Saved while following: the turns are known then.
  await page.click('#route-follow'); assert.equal(await page.locator('#follow-what').textContent().then(text => text === 'Turn right'), false);
  await page.click('#open-route'); forecasts.length = 0; await page.click('#route-offline'); await label('^Ready offline · forecast 1 min old$');
  await page.waitForFunction(() => document.querySelector('#follow-what').textContent === 'Turn right'); await page.click('#follow-stop');
  const [region, ...others] = await regions(); assert.equal(others.length, 0); assert.equal(region.name, 'Test ride'); assert.equal(region.strip.legs.length, 1); assert.ok(forecasts.length);
  assert.ok(await page.locator('#route-offline').isDisabled());
  await page.click('#open-packs'); assert.match(await page.locator('#saved-packs .pack').textContent(), /Along a route/); assert.equal(await page.locator('#saved-packs button', { hasText: 'Add panoramas' }).count(), 0);
  await page.locator('#saved-packs button', { hasText: 'Check' }).click(); await page.waitForFunction(() => /verified/.test(document.querySelector('#notice').textContent));
  if (shot) await page.screenshot({ path: `${shot}-packs.png` });
  // iNaturalist did not answer: the route is saved all the same, and opening it again asks again.
  const caught = () => page.evaluate(async () => { const { savedNature } = await import('/terra/nature-saved.js'), [{ id }] = await (await import('/terra/storage.js')).read('regions'), r = await savedNature(id); return r && [r.complete, r.places.length > 0, r.bytes > 100, (await (await caches.open(`terra-nature-${id}`)).keys()).length]; });
  assert.equal(await caught(), null); assert.equal(living, 0);
  silent = false; await page.reload(); await ready(); await page.click('#open-route'); await label('^Ready offline');
  for (let i = 0; i < 60 && !await caught(); i++) await page.waitForTimeout(250);
  assert.deepEqual(await caught(), [true, true, true, 3], 'Species and two photos'); const requests = living;
  await page.reload(); await ready(); await page.click('#open-route'); await label('^Ready offline'); await page.waitForTimeout(1500); assert.equal(living, requests, 'Asked once');
  await page.click('#open-packs'); await page.locator('#saved-packs .badge:visible', { hasText: 'Plants and animals' }).waitFor();
  // The same map from a saved area, not a route: ready, and its plants and animals offered; the area's files are reused.
  await page.evaluate(async () => { const { read, saveTileRegion } = await import('/terra/storage.js'), [area] = await read('regions'); delete area.strip; area.name = 'An area'; await saveTileRegion(area); await caches.delete(`terra-nature-${area.id}`); });
  await page.reload(); await ready(); await page.click('#open-route'); await label('^Ready offline'); assert.equal((await regions()).length, 1);
  if (shot) await page.screenshot({ path: `${shot}-area.png` });
  const before = tiles; await page.click('#route-nature'); await page.waitForFunction(() => /“Test ride” is ready offline\.$/.test(document.querySelector('#notice span')?.textContent || document.querySelector('#notice').textContent));
  assert.equal(tiles, before, 'No map tile again'); assert.deepEqual((await regions()).map(r => !!r.strip).sort(), [false, true]); assert.ok(await page.locator('#route-nature').isHidden());
  assert.deepEqual(await page.evaluate(async () => { const { savedNature } = await import('/terra/nature-saved.js'), route = (await (await import('/terra/storage.js')).read('regions')).find(r => r.strip); return (await savedNature(route.id)).complete; }), true);
  await page.evaluate(async () => { const { read, removeRegion } = await import('/terra/storage.js'); await removeRegion((await read('regions')).find(r => !r.strip).id); }); await page.reload(); await ready();
  const line = region.strip.legs[0].coords.length, asked = routed;
  // Restarted without a connection.
  silent = true; await context.setOffline(true); await page.reload(); await ready(); await page.click('#open-route'); await label('^Ready offline · forecast');
  assert.equal(routed, asked); assert.match(await page.locator('#route-note').textContent(), /BRouter/, 'The line as it was saved, not routed again');
  assert.equal(await page.evaluate(async () => { const { map } = await import('/terra/app.js'); for (let i = 0; i < 50 && !map.getSource('route'); i++) await new Promise(r => setTimeout(r, 200)); return (await map.getSource('route').getData()).features[0].geometry.coordinates.length; }), line);
  await page.waitForFunction(() => !/No forecast/.test(document.querySelector('#route-weather .wx-now').textContent));
  const served = (z, x, y) => page.evaluate(async key => (await fetch(`/terra/tiles/auto/base/${key}`)).headers.get('x-terra-missing'), `${z}/${x}/${y}`);
  assert.equal(await served(14, 8686, 5837), null); assert.equal(await served(14, 8700, 5837), '1', 'Not beside the route');
  assert.match(await page.locator('#connection').textContent(), /Test ride/);
  if (shot) await page.screenshot({ path: `${shot}-ready.png` });
  // (A new position: the first one is old by now, and an old one does not start the route.)
  await context.setGeolocation({ longitude: at(1000, 2000)[0], latitude: at(1000, 2000)[1], accuracy: 5 });
  await page.click('#route-follow'); await page.waitForFunction(() => document.querySelector('#follow-what').textContent === 'Turn right'); await page.click('#follow-stop');
  // Nature here beside the route, from what was saved, with its photos.
  if (await page.locator('#route-sheet').isVisible()) await page.click('#route-sheet [data-close]');
  await page.evaluate(async ([lon, lat]) => { const { map } = await import('/terra/app.js'); const p = map.project([lon, lat]); map.fire('click', { lngLat: map.unproject(p), point: p, originalEvent: new MouseEvent('click') }); }, at(1200, 2600));
  await page.locator('#point-nature summary').click(); await page.locator('.species-card', { hasText: 'Alpine poppy' }).waitFor();
  assert.match(await page.locator('#point-nature').textContent(), /Alpine chough.*Saved with a route on .*, for a place [\d.]+ km away/);
  await page.waitForFunction(() => { const all = [...document.querySelectorAll('.species-card img')]; return all.length === 2 && all.every(i => i.src.startsWith('blob:') && i.naturalWidth > 0); });
  await page.locator('.species-card').first().click(); await page.waitForFunction(() => { const i = document.querySelector('.species-more img'); return i?.src.startsWith('blob:') && i.naturalWidth > 0; });
  if (shot) await page.screenshot({ path: `${shot}-nature.png` });
  // A route elsewhere is not on the device, and says so.
  await page.evaluate(url => { location.href = url; }, `${origin}/terra/#route=${(await import('../terra/share.js')).packLine([[11.5, 46.5], [11.51, 46.51, 1]])}&straight=0&mode=hike`);
  await label('is not on this device'); assert.ok(await page.locator('#route-offline').isDisabled());
  // Removed, with its files.
  await context.setOffline(false); await label('^Save for offline use$'); await page.click('#open-packs'); const remove = page.locator('#saved-packs button.danger'); await remove.click(); await remove.click();
  await page.waitForFunction(async () => !(await (await caches.open('terra-saved')).keys()).length); assert.equal((await regions()).length, 0);
  await page.waitForFunction(async () => !(await caches.keys()).some(name => name.startsWith('terra-nature-')));
  assert.deepEqual(errors, []);
  console.log(`Route saved for offline use: ${tiles} map tiles, cancel, save, restart offline, follow, elsewhere and removal passed.`);
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

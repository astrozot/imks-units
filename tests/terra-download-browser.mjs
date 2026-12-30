import assert from 'node:assert/strict';
import { dropTrips } from './terra-log-helper.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fixtures, trailWays } from './terra-fixtures.mjs';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname), fixture = fixtures();
const server = http.createServer(async (req, res) => {
  try {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + '/')) throw new Error('Outside repository');
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
    res.setHeader('Content-Type', ({ '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' })[path.extname(file)] || 'application/octet-stream');
    res.end(await fs.readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
  let snapshot = 'test_snapshot', requestedTiles = [], baseRequests = 0, concurrent = 0, maximum = 0, providerRequests = 0, tileDelay = 2, offline = false, failMountains = false, buildingMountains = false, failArea = false;
  let grass, low, high, jpeg, aerialRequests = 0, surveyRequests = 0, esriRequests = 0, ageaRequests = 0, trailRequests = 0, failTrails = false;
  // One trail cell around the default map centre (Riva, z12 2171/1459 in z8 cell 135/91),
  // packed by tools/trails: a signed route along the middle of the fixture's hiking path.
  const g = lx => [(2171 * 4096 + lx) * 4, (1459 * 4096 + 2200) * 4], ways = path.join(os.tmpdir(), `terra-ways-${process.pid}`);
  await fs.writeFile(ways, trailWays([{ id: 1, rank: 2, sac: 2, refs: '434', nodes: [g(1000), g(1500), g(2000)] }]));
  const packed = path.join(os.tmpdir(), `terra-cells-${process.pid}`);
  execFileSync(process.execPath, [path.join(root, 'tools/trails/package.mjs'), ways, packed, 'test'], { stdio: 'ignore' });
  const trailCell = await fs.readFile(path.join(packed, 'v3/135-91.trw'));
  await fs.rm(ways); await fs.rm(packed, { recursive: true });
  const row = Buffer.from(JSON.stringify([[1, 'Synthetic summit', 45.9, 10.85, 2000, 'PK', 'O']]));
  const checksum = crypto.createHash('sha256').update(row).digest('hex');
  await context.route('**/*', async route => {
    const url = new URL(route.request().url()), pathname = url.pathname;
    if (url.origin === origin) {
      if (pathname.includes('/data/terrain-names/')) {
        if (offline) throw new Error('Offline view unexpectedly requested a name catalogue');
        if (pathname.endsWith('/index.json')) return route.fulfill({ json: { version: 2, tileDegrees: 10, tiles: pathname.endsWith('/terrain-names/index.json') ? { '13-19': { count: 1, sha256: checksum } } : {} } });
        return route.fulfill({ contentType: 'application/json', body: row });
      }
      return route.continue();
    }
    providerRequests++;
    if (offline) return route.abort();
    if (url.hostname === 'terra-tiles.marco-lombardi.workers.dev') {
      if (pathname === '/tilejson') return route.fulfill({ json: { tiles: [`https://tiles.openfreemap.org/planet/${snapshot}/{z}/{x}/{y}.pbf`] }, headers: { 'Access-Control-Allow-Origin': '*' } });
      if (failArea) return route.fulfill({ status: 404, body: 'Synthetic missing tile', headers: { 'Access-Control-Allow-Origin': '*' } });
      baseRequests++; requestedTiles.push(pathname.replace(/^\/tiles\/[^/]+\/|\.pbf$/g, '')); concurrent++; maximum = Math.max(maximum, concurrent);
      await new Promise(resolve => setTimeout(resolve, tileDelay));
      await route.fulfill({ contentType: 'application/x-protobuf', body: fixture.vectorTile, headers: { 'Access-Control-Allow-Origin': '*' } });
      concurrent--; return;
    }
    if (url.hostname === 'tiles.mapterhorn.com') {
      if (failMountains && pathname.startsWith('/14/')) return route.fulfill({ status: 503, body: 'Synthetic source failure', headers: { 'Access-Control-Allow-Origin': '*' } });
      return route.fulfill({ contentType: 'image/png', body: buildingMountains ? (pathname.startsWith('/10/') ? high : low) : fixture.demTile, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    if (url.hostname === 'geoservices.buergernetz.bz.it') { aerialRequests++; return route.fulfill({ contentType: 'image/jpeg', body: jpeg, headers: { 'Access-Control-Allow-Origin': '*' } }); }
    // AgEA: Trentino is in the 2023 flight; other years have nothing there.
    if (url.hostname === 'geoportale.agea.gov.it') { ageaRequests++; return pathname.includes('AgEA_2023') ? route.fulfill({ contentType: 'image/jpeg', body: jpeg, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.fulfill({ status: 404, body: '', headers: { 'Access-Control-Allow-Origin': '*' } }); }
    if (url.hostname === 'sinacloud.isprambiente.it') { surveyRequests++; return route.fulfill({ contentType: 'image/png', body: grass, headers: { 'Access-Control-Allow-Origin': '*' } }); }
    if (url.hostname === 'server.arcgisonline.com') { esriRequests++; return route.fulfill({ contentType: 'image/jpeg', body: jpeg, headers: { 'Access-Control-Allow-Origin': '*' } }); }
    if (url.hostname === 'planetarycomputer.microsoft.com') return route.fulfill({ contentType: 'image/png', body: grass, headers: { 'Access-Control-Allow-Origin': '*' } });
    if (url.hostname === 'terra-trails.marco-lombardi.workers.dev') {
      trailRequests++;
      if (failTrails) return route.fulfill({ status: 503, body: 'Synthetic trail failure', headers: { 'Access-Control-Allow-Origin': '*' } });
      return pathname === '/v3/135-91.trw' ? route.fulfill({ contentType: 'application/octet-stream', body: trailCell, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.fulfill({ status: 404, body: '', headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    return route.abort();
  });
  const page = await context.newPage(), errors = [];
  // The screen is kept on during downloads (a recording stand-in for the Screen Wake Lock API).
  await page.addInitScript(() => {
    window.__wake = { requests: 0, held: 0 };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { __wake.requests++; __wake.held++; const lock = new EventTarget(); lock.release = async () => { __wake.held--; lock.dispatchEvent(new Event('release')); }; return lock; } } });
  });
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.TERRA_DEBUG) page.on('console', message => console.log(message.type(), message.text()));
  await page.goto(origin + '/terra/');
  await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/terra/sw.js'));
  await page.waitForFunction(() => document.querySelector('#connection').textContent.includes('Online'));
  const png = async (size, color) => Buffer.from((await page.evaluate(([size, color]) => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = size; const ctx = canvas.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, size, size); return canvas.toDataURL(); }, [size, color])).split(',')[1], 'base64');
  jpeg = Buffer.from((await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256; const ctx = canvas.getContext('2d'); ctx.fillStyle = 'rgb(60,110,50)'; ctx.fillRect(0, 0, 256, 256); return canvas.toDataURL('image/jpeg'); })).split(',')[1], 'base64');
  grass = await png(512, 'rgb(30,30,30)'); low = await png(512, 'rgb(128,0,0)'); high = await png(512, 'rgb(135,208,0)');
  await page.click('#open-packs');
  await page.fill('#area-name', 'Direct area'); await page.selectOption('#area-radius', '5'); await page.uncheck('#area-mountains');
  await page.click('#download-area');
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('saved and verified'), null, { timeout: 90000 });
  assert.ok(baseRequests > 10 && baseRequests <= 3000); assert.ok(maximum <= 4);
  await page.waitForFunction(() => __wake.held === 0);
  assert.equal(await page.evaluate(() => __wake.requests), 1, 'The screen stayed on during the download, then the lock was released');
  const region = await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions')).find(record => record.type === 'tiles'));
  assert.ok(region.inventory.length > baseRequests && region.inventory.every(tile => tile.sha256.length === 64));
  // Trail cells come with the area and are served from it (cells outside the built area are skipped).
  assert.deepEqual(region.trailCells, ['8/135/91']); assert.equal(region.trailBytes, trailCell.length);
  assert.ok(await page.locator('#saved-packs .pack').first().locator('.badge', { hasText: 'Trail routes' }).isVisible());
  // Base tiles asked for with ?trails=1 carry the route on the hiking path; without, they are as saved.
  const trailServed = () => page.evaluate(async () => { const text = async url => new TextDecoder('latin1').decode(await (await fetch(url)).arrayBuffer()); const tagged = await text('/terra/tiles/auto/base/12/2171/1459?trails=1'), plain = await text('/terra/tiles/auto/base/12/2171/1459'); return [tagged.includes('trail_rank') && tagged.includes('434'), plain.includes('trail_rank'), plain.length]; });
  assert.deepEqual(await trailServed(), [true, false, fixture.vectorTile.length]);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('verified'));
  console.log('Direct area download and stored tile verification passed.');
  // The offer of a new version waits for a download; one cut short by a reload is reported at the next start.
  const offered = () => page.locator('#update').isVisible(), progressText = () => page.textContent('#area-progress');
  const areasBefore = await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions')).length);
  const moved = await page.evaluate(async () => { const { map } = await import('/terra/app.js'), c = map.getCenter(); document.querySelector('#update').hidden = false; map.jumpTo({ center: [c.lng + 1, c.lat] }); return [c.lng, c.lat]; });
  assert.equal(await offered(), true);
  tileDelay = 150;
  const begin = async name => { await page.fill('#area-name', name); await page.click('#download-area'); await page.waitForFunction(() => /[1-9]\d*\/\d+/.test(document.querySelector('#area-progress').textContent)); };
  await begin('Cancelled area');
  assert.equal(await offered(), false, 'No reload is offered during a download');
  await page.click('#cancel-area'); await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('cancelled'));
  assert.equal(await offered(), true, 'Offered again afterwards');
  await page.reload(); await page.waitForFunction(() => !document.querySelector('#open-places').disabled); await page.waitForTimeout(1000);
  assert.equal(await progressText(), '', 'A cancelled download is not reported');
  await page.click('#open-packs'); await page.selectOption('#area-radius', '5'); await page.uncheck('#area-mountains');
  await page.evaluate(async ([lng, lat]) => (await import('/terra/app.js')).map.jumpTo({ center: [lng + 1, lat] }), moved);
  await begin('Interrupted area');
  // Another tab does not take a running download for an interrupted one.
  const other = await context.newPage(); await other.goto(origin + '/terra/'); await other.waitForFunction(() => !document.querySelector('#open-places').disabled); await other.waitForTimeout(1000);
  assert.equal(await other.textContent('#area-progress'), ''); await other.close();
  assert.match(await progressText(), /Downloading tiles/, 'Still running');
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('“Interrupted area” was interrupted and nothing was saved'), null, { timeout: 60000 });
  assert.match(await progressText(), /“Interrupted area” was interrupted/);
  assert.equal(await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions')).length), areasBefore);
  tileDelay = 2;
  await page.reload(); await page.waitForFunction(() => !document.querySelector('#open-places').disabled); await page.waitForTimeout(1000);
  assert.equal(await progressText(), '', 'Reported once');
  await page.evaluate(async center => (await import('/terra/app.js')).map.jumpTo({ center }), moved);
  await page.click('#open-packs'); await page.selectOption('#area-radius', '5'); await page.uncheck('#area-mountains');
  console.log('New version held back during a download, interrupted download reported once passed.');
  // Saved areas share one file cache: the same area again needs no map
  // requests and stores nothing new; removing it keeps the files the other lists.
  const savedFiles = () => page.evaluate(async () => (await (await caches.open('terra-saved')).keys()).length);
  const packCard = name => page.locator('#saved-packs .pack', { hasText: name });
  const removeArea = async name => {
    await packCard(name).getByRole('button', { name: 'Remove' }).click(); await packCard(name).getByRole('button', { name: 'Tap again to remove' }).click();
    await page.waitForFunction(name => ![...document.querySelectorAll('#saved-packs .pack')].some(card => card.textContent.includes(name)), name);
    await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('removed'));
  };
  const filesBefore = await savedFiles(), requestsBefore = baseRequests;
  // Reopening the sheet after a reload moves the map: the camera is put back at the end.
  const home = await page.evaluate(async () => { const { map } = await import('/terra/app.js'); const c = map.getCenter(); return { center: [c.lng, c.lat], zoom: map.getZoom() }; });
  assert.equal(await page.evaluate(async () => (await caches.keys()).filter(key => key.startsWith('terra-region-')).length), 0, 'No per-area tile cache');
  await page.fill('#area-name', 'Same area'); await page.click('#download-area');
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('“Same area” is saved and verified'), null, { timeout: 90000 });
  // The frame may have moved a little: only tiles the first area lacks are new.
  const same = await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions')).find(record => record.name === 'Same area'));
  const listedKeys = area => new Set(area.inventory.map(t => `${t.kind}/${t.key}`)), first = listedKeys(region), added = [...listedKeys(same)].filter(key => !first.has(key));
  assert.equal(same.store, 'shared'); assert.ok(added.length < same.inventory.length / 4, `${added.length} new files`);
  assert.equal(baseRequests - requestsBefore, added.filter(key => key.startsWith('base/')).length, 'Tiles saved by another area are not requested again');
  assert.equal(await savedFiles(), filesBefore + added.length, 'Overlapping areas store each file once');
  await removeArea('Same area');
  assert.equal(await savedFiles(), filesBefore, 'Removing an area keeps files another area lists');
  await packCard('Direct area').getByRole('button', { name: 'Check', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('verified'));
  // Show frames the area beside the open sheet and blinks it three times.
  // Sampling starts before the click: on a slow machine the click returns after the first blink.
  await page.evaluate(() => import('/terra/app.js'));
  const sampling = page.evaluate(async () => {
    const { map } = await import('/terra/app.js'), seen = [];
    const start = performance.now();
    while (performance.now() - start < 6000) { seen.push(map.getPaintProperty('area-flash', 'line-opacity')); await new Promise(r => setTimeout(r, 40)); }
    return { changes: seen.filter((v, i) => i && v !== seen[i - 1]).length, ons: seen.filter((v, i) => v === 1 && seen[i - 1] !== 1).length, cleared: !map.querySourceFeatures('area-flash').length };
  });
  await packCard('Direct area').getByRole('button', { name: 'Show', exact: true }).click();
  const blinks = await sampling;
  assert.ok(await page.locator('#packs-dialog').isVisible(), 'The sheet stays open');
  assert.equal(blinks.ons, 3, JSON.stringify(blinks));
  // Areas saved with one cache each (before the shared cache) are moved into it at start.
  await page.evaluate(async () => {
    const { read, saveTileRegion } = await import('/terra/storage.js'), { savedKey } = await import('/terra/saved-tiles.js');
    const direct = (await read('regions')).find(record => record.name === 'Direct area'), id = 'legacy-area';
    const legacy = await caches.open(`terra-region-${id}`), shared = await caches.open('terra-saved');
    for (const t of direct.inventory) {
      const saved = await shared.match(savedKey(t.kind, t.key, direct.sourceVersion));
      await legacy.put(new URL(`/terra/tiles/${id}/${t.kind}/${t.key}`, location.href).href, new Response(await saved.arrayBuffer(), { headers: { 'Content-Type': saved.headers.get('Content-Type') } }));
    }
    const { store, ...old } = direct;
    await saveTileRegion({ ...old, id, name: 'Legacy area', inventory: direct.inventory.map(t => ({ ...t })) });
  });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('Offline storage updated'), null, { timeout: 60000 });
  assert.equal(await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions')).find(record => record.id === 'legacy-area').store), 'shared');
  assert.equal(await page.evaluate(async () => (await caches.keys()).includes('terra-region-legacy-area')), false, 'The old per-area cache is gone');
  assert.equal(await savedFiles(), filesBefore, 'Moved files already saved by another area are not stored twice');
  assert.equal(await page.evaluate(async () => (await fetch('/terra/tiles/auto/base/12/2171/1459')).headers.get('x-terra-missing')), null);
  await page.click('#open-packs');
  await packCard('Legacy area').getByRole('button', { name: 'Check', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('verified'));
  await removeArea('Legacy area');
  assert.equal(await savedFiles(), filesBefore);
  console.log('Shared saved files: overlapping area without requests, removal keeping shared files, migration of per-area caches passed.');
  // A new OpenFreeMap snapshot: an overlapping area reuses the tiles saved from
  // the earlier one (each tile records its version), then "Update map" moves
  // both areas to the new snapshot, keeping each tile once.
  snapshot = 'test_snapshot2';
  const regionNamed = name => page.evaluate(async name => (await (await import('/terra/storage.js')).read('regions')).find(record => record.name === name), name);
  // The online map also asks for the new snapshot's tiles in view: only saved tiles are counted.
  requestedTiles = [];
  await page.fill('#area-name', 'Newer area'); await page.click('#download-area');
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('“Newer area” is saved and verified'), null, { timeout: 90000 });
  const newer = await regionNamed('Newer area'), direct = await regionNamed('Direct area');
  const directBase = new Set(direct.inventory.filter(t => t.kind === 'base').map(t => t.key)), newerBase = newer.inventory.filter(t => t.kind === 'base');
  assert.ok(!requestedTiles.some(key => directBase.has(key)), 'Tiles from an earlier snapshot are not requested again');
  assert.ok(newerBase.filter(t => !directBase.has(t.key)).every(t => requestedTiles.includes(t.key)));
  assert.ok(newerBase.every(t => t.version === (directBase.has(t.key) ? 'test_snapshot' : 'test_snapshot2')));
  assert.deepEqual(newer.mapVersions, ['test_snapshot2', 'test_snapshot'].filter(v => newerBase.some(t => t.version === v)));
  // Saved areas (here with panoramas, which reuse the map's tiles for water outlines) list every shared file.
  const distinctFiles = () => page.evaluate(async () => {
    const { read } = await import('/terra/storage.js'), { entryKey } = await import('/terra/saved-tiles.js'), { packageOnly } = await import('/terra/terrain-source.js'), urls = new Set();
    for (const region of await read('regions')) {
      if (region.type === 'tiles') for (const t of region.inventory) urls.add(entryKey(region, t));
      for (const resource of region.terrain?.resources || []) if (!packageOnly(resource.url)) urls.add(resource.url);
    }
    return urls.size;
  });
  assert.ok(newer.terrain?.resources.filter(r => r.url.includes('/planet/test_snapshot/')).length > 0, 'Water outlines reuse map tiles from the earlier snapshot');
  // Offline panoramas ask for the package snapshot's address: the store reads the earlier copy.
  const readsWater = (version = 'test_snapshot2') => page.evaluate(async ([id, version]) => {
    const { read } = await import('/terra/storage.js'), { offlineTerrainStore } = await import('/terra/terrain-source.js');
    const pkg = (await read('regions')).find(record => record.terrain?.id === id).terrain, store = await offlineTerrainStore(id);
    const keys = pkg.resources.map(r => /\/planet\/[^/]+\/(\d+\/\d+\/\d+)\.pbf$/.exec(r.url)?.[1]).filter(Boolean);
    // The package's TileJSON gives the address the views ask for.
    const template = (await (await store.fetch('https://tiles.openfreemap.org/planet')).json()).tiles[0];
    if (!template.includes(`/${version}/`)) return false;
    for (const key of keys) if (!(await store.fetch(template.replace('{z}/{x}/{y}', key))).ok) return false;
    return keys.length;
  }, [newer.terrain.id, version]);
  assert.ok(await readsWater() > 0);
  assert.equal(await savedFiles(), await distinctFiles(), 'Each tile is stored once across snapshots');
  requestedTiles = [];
  await packCard('Direct area').getByRole('button', { name: 'Update map' }).click();
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('now has the map'), null, { timeout: 90000 });
  const updated = requestedTiles.filter(key => directBase.has(key));
  assert.ok(updated.length === directBase.size && new Set(updated).size === directBase.size, 'The older tiles are downloaded once each');
  assert.ok(!requestedTiles.some(key => newerBase.some(t => t.key === key && !directBase.has(key))), 'Tiles already from the new snapshot are not downloaded');
  for (const name of ['Direct area', 'Newer area']) {
    const area = await regionNamed(name);
    assert.ok(area.inventory.filter(t => t.kind === 'base').every(t => t.version === 'test_snapshot2'), `${name} moved to the new snapshot`);
    assert.deepEqual(area.mapVersions, ['test_snapshot2']); assert.equal(area.bytes, area.inventory.reduce((sum, t) => sum + t.bytes, 0) + (area.terrain ? area.terrain.resources.reduce((sum, r) => sum + r.bytes, 0) : 0));
  }
  assert.ok(!(await regionNamed('Newer area')).terrain.resources.some(r => r.url.includes('/planet/test_snapshot/')), 'Water outlines moved to the new snapshot');
  assert.ok(await readsWater() > 0);
  await page.waitForFunction(count => caches.open('terra-saved').then(c => c.keys()).then(keys => keys.length === count), await distinctFiles());
  assert.equal(await page.locator('#saved-packs button', { hasText: 'Update map' }).count(), 0);
  assert.equal(await page.evaluate(async () => (await fetch('/terra/tiles/auto/base/12/2171/1459')).headers.get('x-terra-missing')), null);
  await packCard('Newer area').getByRole('button', { name: 'Check', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('verified'));
  // Update map also refreshes the panoramas' water tiles beyond the map.
  snapshot = 'test_snapshot3'; requestedTiles = [];
  const third = await page.evaluate(async () => {
    const { read } = await import('/terra/storage.js'), { updateAreaMap } = await import('/terra/download.js');
    return updateAreaMap((await read('regions')).find(record => record.name === 'Newer area'), { signal: new AbortController().signal });
  });
  const newest = await regionNamed('Newer area'), waterOnly = newest.terrain.resources.filter(r => /\/planet\//.test(r.url) && !newest.inventory.some(t => t.kind === 'base' && r.url.endsWith(`/${t.key}.pbf`)));
  assert.ok(third.water > 0 && third.water === waterOnly.length && third.skipped === 0, JSON.stringify(third));
  assert.ok(newest.terrain.resources.filter(r => /\/planet\//.test(r.url)).every(r => r.url.includes('/planet/test_snapshot3/')), 'Water tiles moved to the new snapshot');
  assert.ok(!newest.terrain.resources.some(r => r.url.endsWith('osm-versions.json')), 'Every water tile is from the TileJSON snapshot');
  assert.equal(new Set(requestedTiles).size, requestedTiles.length, 'Each tile is downloaded once');
  assert.ok(await readsWater('test_snapshot3') > 0);
  await page.waitForFunction(count => caches.open('terra-saved').then(c => c.keys()).then(keys => keys.length === count), await distinctFiles());
  assert.ok(await page.evaluate(async () => {
    const { read } = await import('/terra/storage.js'), { verifyRegion } = await import('/terra/download.js');
    return verifyRegion((await read('regions')).find(record => record.name === 'Newer area'));
  }));
  await page.reload(); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled); await page.click('#open-packs');
  await removeArea('Newer area');
  assert.equal(await savedFiles(), filesBefore);
  console.log('Map snapshots: tiles reused across snapshots, Update map moving overlapping areas and panorama water tiles to the new one, Show blinking the area passed.');
  // A failed download leaves nothing behind (elsewhere: here every tile is already saved).
  await page.evaluate(async () => { const { map } = await import('/terra/app.js'); map.jumpTo({ center: [9.6, 46.2], zoom: 12 }); });
  failArea = true; await page.fill('#area-name', 'Incomplete area'); await page.click('#download-area');
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('HTTP 404'));
  assert.equal(await page.locator('#saved-packs .pack').count(), 1);
  await page.waitForFunction(count => caches.open('terra-saved').then(c => c.keys()).then(keys => keys.length === count), filesBefore);
  failArea = false;
  await page.evaluate(async camera => { const { map } = await import('/terra/app.js'); map.jumpTo(camera); }, home);
  // Aerial photos: AgEA around the fixture area (Italy), none in Slovenia, so the option is off there;
  // in South Tyrol the national orthophoto is saved with the area, never Esri.
  await page.waitForFunction(() => !document.querySelector('#area-aerial').disabled && /AgEA/.test(document.querySelector('#area-aerial-info').textContent));
  const camera = await page.evaluate(async () => { const { map } = await import('/terra/app.js'); const c = map.getCenter(), zoom = map.getZoom(); map.jumpTo({ center: [14.5, 46.05], zoom: 12 }); return { center: [c.lng, c.lat], zoom }; });
  await page.waitForFunction(() => document.querySelector('#area-aerial').disabled && /Not available/.test(document.querySelector('#area-aerial-info').textContent));
  await page.evaluate(async () => { const { map } = await import('/terra/app.js'); map.jumpTo({ center: [11.35, 46.5], zoom: 12 }); });
  await page.waitForFunction(() => !document.querySelector('#area-aerial').disabled && /South Tyrol/.test(document.querySelector('#area-aerial-info').textContent));
  failTrails = true; const trailsBefore = trailRequests;
  await page.fill('#area-name', 'Aerial area'); await page.check('#area-aerial');
  await page.waitForFunction(() => /ISPRA.*rock types and survey maps/.test(document.querySelector('#area-geology-info').textContent)); await page.check('#area-geology');
  await page.click('#download-area');
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('saved and verified'), null, { timeout: 90000 });
  const aerialRegion = await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions')).find(record => record.name === 'Aerial area'));
  assert.ok(aerialRegion.aerialTiles > 100 && aerialRegion.aerialMaxZoom === 16 && aerialRequests + ageaRequests >= aerialRegion.aerialTiles, JSON.stringify({ tiles: aerialRegion.aerialTiles, zoom: aerialRegion.aerialMaxZoom, aerialRequests, ageaRequests }));
  assert.equal(esriRequests, 0, 'Esri imagery is never saved');
  // The geological map in both styles; the surveys that did not answer (Macrostrat, Austria: z6-8) are left out.
  assert.ok(aerialRegion.geologyTiles > 100 && aerialRegion.geologyMaxZoom === 14 && aerialRegion.geologyMissing > 0 && aerialRegion.geologySources.includes('ISPRA'), JSON.stringify({ tiles: aerialRegion.geologyTiles, missing: aerialRegion.geologyMissing, zoom: aerialRegion.geologyMaxZoom }));
  const surveysBefore = surveyRequests, rockTiles = await page.evaluate(async () => Promise.all(['rocks', 'geology'].map(async style => { const r = await fetch(`/terra/tiles/auto/${style}/14/8708/5795`); return [r.status, r.headers.get('content-type')]; })));
  assert.deepEqual(rockTiles, [[200, 'image/webp'], [200, 'image/webp']]); assert.equal(surveyRequests, surveysBefore, 'geological tiles served from the area');
  // Trail cells are optional: a failing trail server leaves the area saved without them.
  assert.ok(trailRequests > trailsBefore && !aerialRegion.trailCells, 'Area saved without unavailable trail cells');
  failTrails = false;
  for (const badge of ['Aerial photos', 'Geological map']) assert.ok(await page.locator('#saved-packs .pack', { hasText: 'Aerial area' }).locator('.badge', { hasText: badge }).isVisible());
  const aerialBefore = aerialRequests;
  const served = await page.evaluate(async () => {
    const z = 16, n = 2 ** z, x = Math.floor((11.35 + 180) / 360 * n), y = Math.floor((1 - Math.asinh(Math.tan(46.5 * Math.PI / 180)) / Math.PI) / 2 * n);
    const inside = await fetch(`/terra/tiles/auto/aerial/${z}/${x}/${y}`), trento = await fetch('/terra/tiles/auto/aerial/14/8698/5835'), slovenia = await fetch('/terra/tiles/auto/aerial/14/8851/5825');
    return { inside: [inside.status, inside.headers.get('Content-Type')], trento: trento.status, slovenia: slovenia.status };
  });
  assert.deepEqual(served.inside, [200, 'image/jpeg']); assert.equal(aerialRequests, aerialBefore, 'Saved aerial tile served from the area');
  assert.equal(served.trento, 200); assert.ok(ageaRequests > 0, 'Trento comes from AgEA');
  assert.equal(served.slovenia, 200); assert.equal(esriRequests, 1, 'Outside national coverage, online photos come from Esri');
  // The map layer and its credit line.
  await page.locator('#packs-dialog [data-close]').click();
  await page.click('#open-settings'); await page.click('#base-map [data-base="aerial"]');
  assert.equal(await page.evaluate(async () => (await import('/terra/app.js')).map.getLayoutProperty('aerial', 'visibility')), 'visible');
  assert.match(await page.locator('#map-credit').textContent(), /Bolzano/);
  await page.click('#base-map [data-base="map"]'); await page.locator('#settings-dialog [data-close]').click();
  await page.click('#open-packs');
  const removeAerial = page.locator('#saved-packs .pack', { hasText: 'Aerial area' }).getByRole('button', { name: 'Remove' });
  await removeAerial.click(); await page.locator('#saved-packs .pack', { hasText: 'Aerial area' }).getByRole('button', { name: 'Tap again to remove' }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll('#saved-packs .pack')].some(card => card.textContent.includes('Aerial area')));
  await page.evaluate(async camera => { const { map } = await import('/terra/app.js'); map.jumpTo(camera); }, camera);
  console.log('Aerial photos: national tiles saved and served offline, Esri online only, map layer and credit passed.');
  // A saved local hourly forecast drives precipitation even without weather network access.
  await page.evaluate(async () => {
    const { map } = await import('/terra/app.js'), p = map.getCenter(), hour = Math.floor(Date.now() / 3600e3);
    const time = Array.from({ length: 240 }, (_, i) => (hour - 24 + i) * 3600), series = value => time.map(() => value);
    const f = { format: 1, fetched: Date.now(), place: [p.lat, p.lng], elevation: 1500, time,
      rain: series(.37), showers: series(.11), snowfall: series(.14), precipitation: series(.68), code: series(61),
      temperature: series(4), humidity: series(70), pressure: series(850), wind: series(36), windDirection: series(270), visibility: series(5000) };
    await (await caches.open('imks-data-weather')).put(`https://weather.imks.invalid/v1/${p.lat.toFixed(2)},${p.lng.toFixed(2)},1500`, new Response(JSON.stringify(f)));
  });
  // Online, a panorama can be computed anywhere: tap the map, then "Panorama from here".
  buildingMountains = true;
  await page.locator('#packs-dialog [data-close]').click();
  await page.evaluate(async () => { const { map } = await import('/terra/app.js'); const point = map.project(map.getCenter()); map.fire('click', { point, lngLat: map.unproject(point) }); });
  await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden && !document.querySelector('#point-panorama').disabled);
  await page.evaluate(() => { window.__panoStates = []; new MutationObserver(() => { const c = document.querySelector('#mountain-canvas'), s = c.dataset.state; if (window.__panoStates.at(-1) !== s) window.__panoStates.push(s); }).observe(document.querySelector('#mountain-canvas'), { attributes: true, attributeFilter: ['data-state'] }); });
  await page.click('#point-panorama');
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.ready === 'true', null, { timeout: 180000 });
  // Names come after the view: it is shown with "Adding names…", then ready.
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.state === 'ready', null, { timeout: 60000 });
  assert.deepEqual((await page.evaluate(() => window.__panoStates)).slice(-2), ['labelling', 'ready'], 'The panorama is shown before its names');
  assert.ok(await page.locator('#mountain-dialog').isVisible());
  await page.waitForFunction(() => Number(document.querySelector('#mountain-precipitation').dataset.rain) === .48);
  assert.equal(await page.locator('#mountain-precipitation').getAttribute('data-snow'), '0.14');
  const wind = JSON.parse(await page.locator('#mountain-precipitation').getAttribute('data-wind'));
  assert.ok(Math.abs(wind[0] - 10) < 1e-10 && Math.abs(wind[1]) < 1e-10, 'Terra uses the local forecast wind without rounding');
  assert.match(await page.locator('#mountain-note').textContent(), /computed online/);
  const bearing = await page.locator('#mountain-bearing').textContent();
  await page.locator('#mountain-canvas').focus(); await page.keyboard.press('ArrowRight');
  await page.waitForFunction(previous => document.querySelector('#mountain-bearing').textContent !== previous, bearing);
  await page.click('#mountain-zoom-in');
  await page.click('#mountain-time'); assert.ok(await page.locator('#time-panel').isVisible());
  await page.locator('#time-slider').evaluate(el => { el.value = '720'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#time-slider').evaluate(el => el.dispatchEvent(new Event('change', { bubbles: true })));
  assert.match(await page.locator('#time-label').textContent(), /^12:00 · Sun/);
  // Scrubbing: pressing the thumb keeps the time; the same 20 px sideways
  // move is worth less and less as the finger moves up from the slider.
  {
    const box = await page.locator('#time-slider').boundingBox(), y = box.y + box.height / 2;
    const thumb = box.x + 14 + 720 / 1439 * (box.width - 28), minutes = () => page.locator('#time-slider').evaluate(el => Number(el.value));
    await page.mouse.move(thumb, y); await page.mouse.down();
    assert.equal(await minutes(), 720);
    await page.mouse.move(thumb + 20, y, { steps: 4 });
    const coarse = await minutes() - 720;
    await page.mouse.move(thumb + 20, y - 70); await page.mouse.move(thumb + 40, y - 70, { steps: 4 });
    const fine = await minutes() - 720 - coarse;
    assert.match(await page.locator('#time-label').textContent(), / · fine$/);
    await page.mouse.move(thumb + 40, y - 150); await page.mouse.move(thumb + 60, y - 150, { steps: 4 });
    const finest = await minutes() - 720 - coarse - fine;
    assert.match(await page.locator('#time-label').textContent(), / · finest$/);
    await page.mouse.up();
    assert.ok(coarse > 40 && Math.abs(fine - coarse / 5) <= 1 && Math.abs(finest - coarse / 25) <= 1, `${coarse} ${fine} ${finest}`);
    assert.match(await page.locator('#time-label').textContent(), / · Sun/);
    await page.locator('#time-slider').evaluate(el => { el.value = '720'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  }
  await page.click('#mountain-time');
  // Layers: the skyline outline (Options' switch too), the sky and the
  // ground colours, one panel at a time.
  await page.click('#mountain-layers');
  assert.ok(await page.locator('#layers-panel').isVisible() && await page.locator('#time-panel').isHidden());
  await page.click('#skyline-modes [data-skyline="on"]');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).skyline), true);
  assert.equal(await page.locator('#skyline').isChecked(), true);
  await page.click('#skyline-modes [data-skyline="off"]');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).skyline), false);
  // Sky › Clear: no forecast clouds or air (Options' Weather switch too).
  await page.click('#sky-clear');
  assert.equal(await page.locator('#sky-clear').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#time-label').textContent(), /^12:00 · clear sky · Sun/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).weather), false);
  await page.waitForFunction(() => document.querySelector('#mountain-precipitation').hidden);
  await page.click('#sky-forecast');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:settings')).weather), true);
  await page.waitForFunction(() => !document.querySelector('#mountain-precipitation').hidden);
  await page.click('#mountain-layers'); assert.ok(await page.locator('#layers-panel').isHidden());
  // Hold on a slope: a magnifier with elevation and distance while held,
  // then a card for the ground point.
  await page.locator('#mountain-north').evaluate(button => button.click());
  const scene = await page.locator('#mountain-canvas').boundingBox();
  await page.mouse.move(scene.x + scene.width / 2, scene.y + scene.height * .5); await page.mouse.down();
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.probe === 'holding' && !document.querySelector('#pano-lens').hidden);
  assert.ok(Number(await page.locator('#pano-lens').getAttribute('data-distance')) > 0, 'The magnifier reads the ground distance');
  await page.mouse.move(scene.x + scene.width / 2 + 30, scene.y + scene.height * .5, { steps: 3 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('#pano-card').dataset.kind === 'terrain' && !document.querySelector('#pano-card').hidden);
  assert.ok(await page.locator('#pano-lens').isHidden(), 'The magnifier closes on release');
  assert.match(await page.locator('#pano-card .kicker').textContent(), /Point on the terrain · -?\d+\.\d{6}, -?\d+\.\d{6}/);
  assert.ok(Number.isFinite(Number(await page.locator('#pano-card').getAttribute('data-elevation'))));
  await page.locator('#pano-card .close').click();
  assert.ok(await page.locator('#pano-card').isHidden());
  // Compass: the view follows the phone's back camera (Coelum's tracker);
  // a drag recalibrates the heading instead of being overridden.
  await page.evaluate(() => {
    DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted');
    window.panoSensor = setInterval(() => {
      const event = new Event('deviceorientation');
      Object.defineProperties(event, { alpha: { value: 0 }, beta: { value: 90 }, gamma: { value: 0 }, webkitCompassHeading: { value: 180 }, webkitCompassAccuracy: { value: 2 } });
      dispatchEvent(event);
    }, 16);
  });
  await page.click('#mountain-compass');
  // The compass's 180° is magnetic: true south plus the declination, a few
  // degrees east in the Alps (World Magnetic Model).
  await page.waitForFunction(() => /^S 18[1-6]°/.test(document.querySelector('#mountain-bearing').textContent));
  assert.equal(await page.locator('#mountain-compass').getAttribute('aria-pressed'), 'true');
  await page.mouse.move(scene.x + scene.width / 2, scene.y + scene.height / 2); await page.mouse.down();
  await page.mouse.move(scene.x + scene.width / 2 + 120, scene.y + scene.height / 2, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(100);
  const turned = Number((await page.locator('#mountain-bearing').textContent()).match(/(\d+)°/)[1]);
  assert.ok(turned < 175 && turned > 120, `Dragging right while following turns the view left (got ${turned}°)`);
  // Camera overlay over a stand-in stream: the panorama becomes see-through
  // and takes the camera's field of view.
  await page.evaluate(() => {
    const source = document.createElement('canvas'); source.width = 640; source.height = 480;
    const g = source.getContext('2d'); setInterval(() => { g.fillStyle = `hsl(${Date.now() / 20 % 360} 50% 50%)`; g.fillRect(0, 0, 640, 480); }, 50);
    navigator.mediaDevices.getUserMedia = async () => source.captureStream(20);
  });
  await page.click('#pano-camera');
  await page.waitForFunction(() => document.querySelector('#mountain-dialog').dataset.camera === 'on');
  assert.ok(await page.locator('#mountain-dialog').evaluate(el => el.classList.contains('camera-on') && getComputedStyle(el.querySelector('#mountain-canvas')).opacity < 1 && !!el.querySelector('canvas.coelum-camera')));
  assert.equal(await page.locator('#pano-camera').getAttribute('aria-pressed'), 'true');
  // The camera's own projection at the scale fitting its whole 4:3 frame
  // across the screen: the estimated main lens, 2·atan(1/(2·0.772)) ≈ 66°.
  await page.waitForFunction(() => /· 66° wide/.test(document.querySelector('#mountain-bearing').textContent));
  if (process.env.TERRA_CAMERA_SCREENSHOT) { await page.waitForTimeout(1500); await page.screenshot({ path: process.env.TERRA_CAMERA_SCREENSHOT }); }
  // Two-peak alignment from the lens panel: the first drag lines up one
  // point (20 px); the second drags a point half a screen (450 px) from it
  // 60 px farther out, so the two are 1.13× as far apart: the focal length
  // grows about as much, and the field across narrows from 66° to ~59.5°.
  await page.click('#pano-lens-button');
  await page.locator('.camera-lens [data-lens="align"]').click();
  await page.waitForFunction(() => /Align two peaks · 1 of 2/.test(document.querySelector('.camera-lens').textContent));
  const ya = scene.y + scene.height * .62, xa = scene.x + scene.width * .25, xb = scene.x + scene.width * .75;
  await page.mouse.move(xa, ya); await page.mouse.down(); await page.mouse.move(xa + 20, ya, { steps: 4 }); await page.mouse.up();
  await page.waitForFunction(() => /Align two peaks · 2 of 2/.test(document.querySelector('.camera-lens').textContent));
  await page.mouse.move(xb + 20, ya); await page.mouse.down(); await page.mouse.move(xb + 80, ya, { steps: 6 }); await page.mouse.up();
  await page.waitForFunction(() => /Measured: /.test(document.querySelector('.camera-lens').textContent));
  const aligned = Number((await page.locator('#mountain-bearing').textContent()).match(/· (\d+)° wide/)[1]);
  assert.ok(aligned >= 58 && aligned <= 61, `Two-peak alignment narrows the field to ~59.5° (got ${aligned}°)`);
  const lensStore = await page.evaluate(() => JSON.parse(localStorage.getItem('imks-camera-lens-v2')));
  assert.equal(Object.values(lensStore.lenses)[0].source, 'peaks');
  assert.match(await page.locator('.camera-lens').textContent(), /measured on two peaks/);
  await page.locator('.camera-lens [data-lens="reset"]').click();
  await page.waitForFunction(() => /· 66° wide/.test(document.querySelector('#mountain-bearing').textContent));
  await page.locator('.camera-lens [data-lens="close"]').click();
  await page.click('#pano-camera');
  await page.waitForFunction(() => document.querySelector('#mountain-dialog').dataset.camera === 'off' && !document.querySelector('canvas.coelum-camera'));
  // The Compass was on before the camera: it stays on; turned off here.
  assert.equal(await page.locator('#mountain-compass').getAttribute('aria-pressed'), 'true');
  await page.click('#mountain-compass');
  assert.equal(await page.locator('#mountain-compass').getAttribute('aria-pressed'), 'false');
  // The camera turns the Compass on, and off again when it closes.
  await page.click('#pano-camera');
  await page.waitForFunction(() => document.querySelector('#mountain-dialog').dataset.camera === 'on');
  assert.equal(await page.locator('#mountain-compass').getAttribute('aria-pressed'), 'true');
  // The zoom buttons stay under an open panel.
  await page.click('#mountain-layers');
  assert.ok(await page.evaluate(() => { const z = document.querySelector('.camera-zoom'), p = document.querySelector('#layers-panel'); return Number(getComputedStyle(z).zIndex) < Number(getComputedStyle(p).zIndex); }));
  await page.click('#mountain-layers');
  await page.click('#pano-camera');
  await page.waitForFunction(() => document.querySelector('#mountain-dialog').dataset.camera === 'off');
  assert.equal(await page.locator('#mountain-compass').getAttribute('aria-pressed'), 'false');
  await page.evaluate(() => clearInterval(window.panoSensor));
  console.log('Panorama ground probe, phone following and camera overlay passed.');
  await page.locator('#mountain-dialog [data-close]').click();
  assert.ok(await page.locator('#map').isVisible());
  buildingMountains = false;
  console.log('Online panorama build, light and camera controls passed.');
  // Coelum's raw tile/name caches are intentionally dispensable: Terra has
  // saved the completed geometry, material maps and visible label snapshot.
  await page.evaluate(async () => { for (const key of await caches.keys()) if (key.startsWith('imks-data-')) await caches.delete(key); });
  offline = true; await context.setOffline(true);
  const before = providerRequests;
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#connection').textContent.startsWith('Offline · Direct area'));
  await page.evaluate(async () => { window.terraTestMap = (await import('/terra/app.js')).map; });
  await page.waitForFunction(() => window.terraTestMap.isStyleLoaded() && window.terraTestMap.queryRenderedFeatures({ layers: ['hiking'] }).length > 0, null, { timeout: 30000 });
  // Signed routes offline, from the area's saved trail cell: drawn on the base map's own path.
  assert.deepEqual(await trailServed(), [true, false, fixture.vectorTile.length]);
  await page.evaluate(() => {
    const box = document.querySelector('#trails'); box.checked = true; box.dispatchEvent(new Event('change'));
    // Routes start at z12: the middle of the fixture tile (z12 2171/1459).
    const n = 4096, lon = 2171.5 / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * 1459.5 / n))) * 180 / Math.PI;
    window.terraTestMap.jumpTo({ center: [lon, lat], zoom: 12.5 });
  });
  await page.waitForFunction(() => window.terraTestMap.queryRenderedFeatures({ layers: ['routes'] }).some(f => f.properties.trail_refs === '434'), null, { timeout: 30000 });
  await page.evaluate(() => { const box = document.querySelector('#trails'); box.checked = false; box.dispatchEvent(new Event('change')); });
  // Offline, an area saved without panorama terrain cannot compute one.
  await page.evaluate(async () => { const { map } = await import('/terra/app.js'); const point = map.project(map.getCenter()); map.fire('click', { point, lngLat: map.unproject(point) }); });
  await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden);
  assert.ok(await page.locator('#point-panorama').isDisabled());
  if (process.env.TERRA_MOUNTAIN_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_MOUNTAIN_SCREENSHOT });
  // Offline, routes are computed on the device from the saved map tiles, with
  // the profile from the saved elevations. Two points on the synthetic hiking
  // path (local y = 2200 in every z14 tile).
  await page.locator('#point-sheet [data-close]').click();
  const ends = await page.evaluate(async () => {
    const { map } = await import('/terra/app.js'), c = map.getCenter(), n = 2 ** 14, world = n * 4096;
    const tx = Math.floor((c.lng + 180) / 360 * n), ty = Math.floor((1 - Math.asinh(Math.tan(c.lat * Math.PI / 180)) / Math.PI) / 2 * n);
    const lngLat = (x, y) => ({ lng: (tx * 4096 + x) / world * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty * 4096 + y) / world))) * 180 / Math.PI });
    return [lngLat(800, 2215), lngLat(3200, 2190)];
  });
  await page.click('#open-route');
  for (const lngLat of ends) await page.evaluate(async lngLat => { const { map } = await import('/terra/app.js'); map.fire('click', { point: map.project(lngLat), lngLat, originalEvent: { target: map.getCanvas() } }); }, lngLat);
  await page.waitForFunction(() => /Routed on this device from saved maps/.test(document.querySelector('#route-note').textContent), null, { timeout: 30000 });
  const figures = await page.evaluate(() => ['route-distance', 'route-up', 'route-down', 'route-time'].map(id => document.getElementById(id).textContent));
  assert.match(figures[0], /^\d+ m$|^\d\.\d\d km$/, `Route distance: ${figures}`);
  assert.ok(figures.slice(1).every(text => text !== '–'), `Route figures: ${figures}`);
  assert.ok(await page.locator('#route-profile').isVisible());
  // Partial figures at each point, on demand.
  assert.ok(await page.locator('#route-stops').isVisible());
  await page.locator('#route-stops summary').click();
  const stops = await page.locator('#route-stop-list li').allTextContents();
  assert.equal(stops.length, 2, `Route points: ${stops}`);
  assert.match(stops[1], /^2/, `Last point: ${stops[1]}`);
  assert.ok(stops[1].includes(figures[0]), `The last point carries the route distance: ${stops[1]} / ${figures[0]}`);
  if (process.env.TERRA_ROUTE_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_ROUTE_SCREENSHOT });
  await page.click('[data-mode="bike"]');
  await page.waitForFunction(() => !document.querySelector('#route-sheet').classList.contains('routing') && /Routed on this device/.test(document.querySelector('#route-note').textContent));
  // Edit a planned route: Loop stays, a leg joined straight, a point added by
  // dragging the line, Undo / Redo through the edits.
  assert.ok(await page.locator('#route-edit').isVisible() && await page.locator('#route-loop').isVisible());
  const planIdle = () => page.waitForFunction(() => /^Editing/.test(document.querySelector('#route-note').textContent) && !document.querySelector('#route-sheet').classList.contains('routing'), null, { timeout: 30000 });
  await page.click('#route-edit');
  await planIdle();
  assert.ok(await page.locator('#route-redo').isVisible() && await page.locator('#route-gpx').isHidden());
  const planView = () => page.evaluate(async () => (await window.terraTestMap.getSource('route').getData()).features.filter(f => Number.isInteger(f.properties.stretch)).map(f => ({ ...f.properties, coords: f.geometry.coordinates })));
  // The middle of leg 1, on the map clear of the sheet.
  const legMiddle = () => page.evaluate(async () => {
    const map = window.terraTestMap, line = (await map.getSource('route').getData()).features.find(f => f.properties.stretch === 1).geometry.coordinates;
    const c = line[Math.floor(line.length / 2)], mid = line.length > 2 ? c : [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2];
    const idle = new Promise(resolve => map.once('idle', resolve));
    map.easeTo({ center: mid, offset: [220, 0], duration: 0 }); map.triggerRepaint();
    await idle;
    const box = map.getCanvas().getBoundingClientRect(), p = map.project(mid);
    return [box.left + p.x, box.top + p.y];
  });
  let [px, py] = await legMiddle();
  await page.mouse.click(px, py);
  await page.waitForSelector('.edit-menu', { timeout: 3000 });
  assert.match(await page.locator('.edit-menu b').textContent(), /^Leg 1 → 2/);
  await page.getByRole('button', { name: 'Join with a straight line' }).click();
  await planIdle();
  const planShows = async (test, what) => { for (let i = 0; i < 50; i++) { if (test(await planView())) return; await page.waitForTimeout(100); } assert.fail(what); };
  await planShows(view => view.length === 1 && view[0].state === 'straight', 'leg 1 drawn straight');
  assert.match(await page.textContent('#route-note'), /Straight lines between the points/);
  [px, py] = await legMiddle();
  await page.mouse.move(px, py); await page.mouse.down(); await page.mouse.move(px + 20, py + 30, { steps: 5 }); await page.mouse.move(px + 40, py + 60, { steps: 5 }); await page.mouse.up();
  await planIdle();
  await planShows(view => view.length === 2 && view.every(f => f.state === 'straight'), 'a point added: both halves straight');
  assert.equal(await page.locator('.route-point').count(), 3);
  await page.click('#route-undo'); await planIdle();
  assert.equal(await page.locator('.route-point').count(), 2);
  await page.click('#route-redo'); await planIdle();
  assert.equal(await page.locator('.route-point').count(), 3);
  await page.click('#route-undo'); await page.click('#route-undo'); await planIdle();
  await planShows(view => view.length === 1 && view[0].state === 'ok', 'routed again after undo');
  assert.ok(await page.locator('#route-undo').isDisabled());
  await page.click('#route-edit');
  assert.equal(await page.getAttribute('#route-edit', 'aria-pressed'), 'false');
  assert.match(await page.textContent('#route-note'), /^Routed on this device/);
  assert.ok(await page.locator('#route-gpx').isVisible() && await page.locator('#route-redo').isHidden());
  console.log('Planned route editing passed.');
  await page.locator('#route-clear').click(); await page.locator('#route-clear').click();
  await page.waitForFunction(() => document.querySelectorAll('.route-point').length === 0);
  console.log('Offline on-device route with profile passed.');
  // An imported track takes the route's place: two recorded parts (a day
  // apart), elevations from the saved terrain, fixed markers, GPX export.
  const [a, b] = ends, mid = { lng: (a.lng + b.lng) / 2, lat: (a.lat + b.lat) / 2 };
  const trkpt = (p, t) => `<trkpt lat="${p.lat}" lon="${p.lng}"><time>${t}</time></trkpt>`;
  const trackGpx = `<?xml version="1.0"?><gpx><trk><name>Two days</name><trkseg>${trkpt(a, '2026-07-01T08:00:00Z')}${trkpt(mid, '2026-07-01T09:00:00Z')}</trkseg><trkseg>${trkpt(mid, '2026-07-02T08:00:00Z')}${trkpt(b, '2026-07-02T08:30:00Z')}</trkseg></trk></gpx>`;
  await page.locator('#route-file').setInputFiles([{ name: 'two-days.gpx', mimeType: 'application/octet-stream', buffer: Buffer.from(trackGpx) }, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }]);
  await page.waitForFunction(() => /Imported “Two days” \(2 parts\).*Recorded: 1 h 30/.test(document.querySelector('#route-note').textContent), null, { timeout: 30000 });
  assert.match(await page.locator('#notice').textContent(), /Skipped notes\.txt: not a GPX or KML file/);
  const trackFigures = await page.evaluate(() => ['route-distance', 'route-up', 'route-time'].map(id => document.getElementById(id).textContent));
  assert.ok(trackFigures.every(text => text !== '–'), `Track figures: ${trackFigures}`);
  assert.equal(await page.locator('.route-point.fixed').count(), 3);
  assert.equal(await page.locator('#route-stop-list li').count(), 3);
  assert.ok(await page.locator('#route-undo').isDisabled() && await page.locator('#route-loop').isDisabled());
  // Map taps do not add points to a track.
  await page.evaluate(async lngLat => { const { map } = await import('/terra/app.js'); map.fire('click', { point: map.project(lngLat), lngLat, originalEvent: { target: map.getCanvas() } }); }, mid);
  assert.equal(await page.locator('.route-point').count(), 3);
  const download = page.waitForEvent('download');
  await page.locator('#route-gpx').click();
  const exported = await fs.readFile(await (await download).path(), 'utf8');
  assert.equal((await download).suggestedFilename(), 'Two-days.gpx');
  assert.equal(exported.match(/<trkseg>/g).length, 2);
  assert.equal(exported.match(/<time>/g).length, 4);
  assert.equal(exported.match(/<ele>/g).length, 4, 'Export carries the profile elevations');
  // The track survives a reload of the sheet's state (remembered).
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:route')).track.segments.length), 2);
  await page.locator('#route-reverse').click();
  await page.waitForFunction(() => /Imported “Two days”/.test(document.querySelector('#route-note').textContent) && !document.querySelector('#route-sheet').classList.contains('routing'));
  await page.locator('#route-clear').click(); await page.locator('#route-clear').click();
  await page.waitForFunction(() => document.querySelectorAll('.route-point').length === 0 && /Tap the map/.test(document.querySelector('#route-note').textContent));
  await page.locator('#route-sheet [data-close]').click();
  console.log('Imported GPX track with parts, profile, export and clear passed.');
  // The position log: hundreds of fixes (walking out, a break, routed stretches
  // back, then a car ride) rebuilt along the saved trails, offline.
  const logged = (() => {
    const t0 = Date.parse('2026-07-03T07:00:00Z'), m = 60000, out = [];
    const along = f => [a.lng + (b.lng - a.lng) * f, a.lat + (b.lat - a.lat) * f];
    for (let i = 0; i <= 250; i++) out.push([t0 + i * 0.4 * m, ...along(i / 250), 8]);
    for (let i = 1; i <= 20; i++) out.push([t0 + (100 + i * 2) * m, ...along(1), 12]);
    for (let i = 1; i <= 3; i++) out.push([t0 + (140 + i * 8) * m, ...along(1 - i / 3), 10]);
    out.push([t0 + 175 * m, a.lng + .3, a.lat + .1, 10]);
    return out;
  })();
  await page.evaluate(log => { localStorage.setItem('terra:log', JSON.stringify(log)); }, logged);
  await page.click('#open-route'); await page.click('[data-mode="hike"]'); await page.click('#open-track');
  await page.waitForFunction(() => document.querySelectorAll('#log-list .log-trip').length === 1);
  assert.match(await page.locator('#log-list .log-trip').textContent(), /275 points/);
  await page.locator('#log-list .log-trip').click();
  await page.waitForFunction(() => /likely walk between your logged positions.*one ride left out/.test(document.querySelector('#route-note').textContent) && !document.querySelector('#route-sheet').classList.contains('routing'), null, { timeout: 60000 }).catch(async error => { throw new Error(`${error.message}: ${await page.locator('#route-note').textContent()} | ${await page.locator('#notice').textContent()}`); });
  assert.ok(!(await page.locator('#route-sheet').isHidden()));
  const logStops = await page.locator('#route-stop-list li').count();
  assert.ok(logStops >= 10 && logStops <= 25, `A route point every ten minutes: ${logStops}`);
  assert.equal(await page.locator('.route-point').count(), logStops, 'A marker at every route point, as listed');
  assert.match(await page.locator('#route-stop-list li').first().textContent(), /\d\d:\d\d/, 'Points carry their clock times');
  const recordText = await page.locator('#route-record').textContent();
  assert.ok(await page.locator('#route-record').isVisible(), 'Track statistics');
  assert.match(recordText, /On the move.*Breaks\s*(\d+ min|\d h \d\d)/, recordText);
  assert.equal(await page.evaluate(async () => { const { map } = await import('/terra/app.js'); return (await map.getSource('route').getData()).features.filter(f => f.properties.state === 'fix')[0].geometry.coordinates.length; }), 275);
  if (process.env.TERRA_LOG_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_LOG_SCREENSHOT });
  await page.locator('#route-clear').click(); await page.locator('#route-clear').click();
  await page.waitForFunction(() => document.querySelectorAll('.route-point').length === 0);
  await page.locator('#route-sheet [data-close]').click();
  console.log('Position log rebuilt offline with statistics passed.');
  // Editing a trip: the waypoints change, the line is traced again from them
  // (offline, on the device). Five fixes along the hiking path, 5 min apart.
  await dropTrips(page);
  await page.evaluate(([a, b]) => {
    const t0 = Date.parse('2026-07-05T07:00:00Z');
    localStorage.setItem('terra:log', JSON.stringify(Array.from({ length: 5 }, (_, i) => [t0 + i * 300000, a.lng + (b.lng - a.lng) * i / 4, a.lat + (b.lat - a.lat) * i / 4, 8, t0, 0])));
  }, [a, b]);
  await page.click('#open-track');
  await page.waitForFunction(() => /5 points/.test(document.querySelector('#log-list .log-trip')?.textContent));
  await page.locator('#log-list .log-trip').click();
  await page.waitForFunction(() => /likely walk between your logged positions/.test(document.querySelector('#route-note').textContent) && !document.querySelector('#route-sheet').classList.contains('routing'), null, { timeout: 30000 });
  assert.ok(await page.locator('#route-edit').isVisible() && await page.locator('#route-loop').isHidden());
  const editIdle = () => page.waitForFunction(() => /^Editing/.test(document.querySelector('#route-note').textContent) && !document.querySelector('#route-sheet').classList.contains('routing'), null, { timeout: 30000 });
  await page.click('#route-edit');
  await editIdle();
  assert.equal(await page.getAttribute('#route-edit', 'aria-pressed'), 'true');
  const editView = () => page.evaluate(async () => (await window.terraTestMap.getSource('route').getData()).features.map(f => ({ ...f.properties, coords: f.geometry.coordinates })));
  assert.equal((await editView()).filter(f => f.state === 'anchor').length, 5, 'every waypoint is a handle');
  const keptTrip = () => page.evaluate(() => new Promise(resolve => {
    const request = indexedDB.open('terra-trips');
    request.onsuccess = () => { const one = request.result.transaction('tracks').objectStore('tracks').get(Date.parse('2026-07-05T07:00:00Z')); one.onsuccess = () => { request.result.close(); resolve(one.result); }; };
  }));
  // A routed stretch, close up, and a place in its middle on the screen.
  const span = f => Math.hypot(f.coords.at(-1)[0] - f.coords[0][0], f.coords.at(-1)[1] - f.coords[0][1]);
  const stretch = (await editView()).filter(f => f.state === 'ok').sort((a, b) => span(b) - span(a))[0];
  assert.ok(stretch, 'a routed stretch');
  const screenAt = coords => page.evaluate(async c => { const map = window.terraTestMap, box = map.getCanvas().getBoundingClientRect(), p = map.project(c); return [box.left + p.x, box.top + p.y]; }, coords);
  // (Fixes closer than the GPS noise count as staying put: their handles can lie on a stretch.)
  await page.evaluate(c => window.terraTestMap.jumpTo({ center: c, zoom: 16 }), stretch.coords[0]);
  await page.waitForFunction(() => window.terraTestMap.loaded());
  const freeSpot = i => page.evaluate(async i => {
    const map = window.terraTestMap, features = (await map.getSource('route').getData()).features;
    const line = features.find(f => f.properties.stretch === i && f.properties.state !== 'anchor').geometry.coordinates;
    const handles = features.filter(f => f.properties.state === 'anchor').map(f => map.project(f.geometry.coordinates));
    let best = null;
    for (let t = .05; t < .96; t += .01) {
      const c = [line[0][0] + (line.at(-1)[0] - line[0][0]) * t, line[0][1] + (line.at(-1)[1] - line[0][1]) * t], p = map.project(c);
      const room = Math.min(...handles.map(h => Math.hypot(h.x - p.x, h.y - p.y)));
      if (!best || room > best.room) best = { c, room };
    }
    const idle = new Promise(resolve => map.once('idle', resolve));
    map.jumpTo({ center: best.c }); map.triggerRepaint();
    await idle;
    return best.c;
  }, i);
  const middle = await freeSpot(stretch.stretch);
  // Tap: the stretch's menu; join it straight.
  let [x, y] = await screenAt(middle);
  await page.mouse.click(x, y);
  await page.waitForFunction(() => document.querySelector('.edit-menu'), null, { timeout: 3000 }).catch(async error => { throw new Error(`${error.message}: ${await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return `${el?.tagName}.${el?.className} ${innerWidth}x${innerHeight} at ${x},${y}`; }, [x, y])} ${JSON.stringify(errors)} ${await page.evaluate(() => JSON.stringify(window.terraTestMap.queryRenderedFeatures({ layers: ["route-line", "route-handles", "route-pending"] }).map(f => f.properties).slice(0, 8)))}`); });
  if (process.env.TERRA_EDIT_SCREENSHOT) await page.screenshot({ path: `${process.env.TERRA_EDIT_SCREENSHOT}-menu.png` });
  assert.match(await page.locator('.edit-menu b').textContent(), /^Stretch \d\d?:\d\d.*–\d\d?:\d\d/);
  await page.getByRole('button', { name: 'Join with a straight line' }).click();
  await editIdle();
  // (The map's source takes the new data a moment later.)
  const viewShows = async (test, what) => { for (let i = 0; i < 50; i++) { if (test(await editView())) return; await page.waitForTimeout(100); } assert.fail(what); };
  await viewShows(view => view.some(f => f.state === 'straight' && f.stretch === stretch.stretch), 'drawn straight');
  let kept = await keptTrip();
  for (let i = 0; i < 50 && !kept.edited; i++) { await page.waitForTimeout(100); kept = await keptTrip(); }
  assert.ok(kept.edited && kept.waypoints[stretch.stretch - 1][6] === 1, 'saved with the trip');
  assert.ok(await page.locator('#route-edit-tools').isVisible(), 'Start again is offered');
  // Drag the straight stretch's middle aside: a new waypoint, placed by hand.
  [x, y] = await screenAt(await freeSpot(stretch.stretch));
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y + 30, { steps: 5 }); await page.mouse.move(x + 40, y + 60, { steps: 5 }); await page.mouse.up();
  await editIdle();
  await viewShows(view => view.filter(f => f.state === 'anchor').length === 6, 'a waypoint added');
  assert.equal((await editView()).filter(f => f.state === 'anchor' && f.hand).length, 1, 'placed by hand');
  assert.equal(await page.evaluate(() => document.querySelectorAll('.route-point').length), 2);
  // Both halves stay straight, like the stretch they split.
  await viewShows(view => view.filter(f => f.state === 'straight').length === 2, 'both halves straight');
  if (process.env.TERRA_EDIT_SCREENSHOT) await page.screenshot({ path: `${process.env.TERRA_EDIT_SCREENSHOT}-dragged.png` });
  // Undo, then Start again: back to the recorded points.
  await page.click('#route-undo');
  await editIdle();
  await viewShows(view => view.filter(f => f.state === 'anchor').length === 5, 'undone');
  // Redo brings the dragged point back; undo again.
  assert.ok(await page.locator('#route-redo').isVisible() && await page.locator('#route-redo').isEnabled(), 'Redo offered');
  await page.click('#route-redo');
  await editIdle();
  await viewShows(view => view.filter(f => f.state === 'anchor').length === 6, 'redone');
  assert.ok(await page.locator('#route-redo').isDisabled());
  await page.click('#route-undo');
  await editIdle();
  await viewShows(view => view.filter(f => f.state === 'anchor').length === 5, 'undone again');
  await page.click('#route-restore');
  await editIdle();
  await viewShows(view => !view.some(f => f.state === 'straight'), 'started again');
  assert.ok(await page.locator('#route-edit-tools').isHidden());
  // Kept edits come back: join straight again, close, open the trip again.
  [x, y] = await screenAt(middle);
  await page.mouse.click(x, y);
  await page.getByRole('button', { name: 'Join with a straight line' }).click();
  await editIdle();
  await page.click('#route-edit');
  await viewShows(view => !view.some(f => f.state === 'anchor'), 'no handles once done');
  assert.ok(await page.locator('#route-redo').isHidden(), 'Redo only while editing');
  await page.locator('#route-sheet [data-close]').click();
  await page.click('#open-track');
  await page.locator('#log-list .log-trip').click();
  const shownAs = word => page.waitForFunction(word => new RegExp(`likely ${word} between your logged positions.*stretch`).test(document.querySelector('#route-note').textContent) && !document.querySelector('#route-sheet').classList.contains('routing'), word, { timeout: 30000 });
  await shownAs('walk');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:route')).track.waypoints.filter(f => f[6] === 1).length), 1);
  // Another mode while the trip is shown: traced again for it, the edits kept.
  await page.click('#route-modes [data-mode="bike"]');
  await shownAs('ride');
  let bike = await keptTrip();
  for (let i = 0; i < 50 && bike.mode !== 'bike'; i++) { await page.waitForTimeout(100); bike = await keptTrip(); }
  assert.ok(bike.mode === 'bike' && bike.edited && bike.waypoints.filter(f => f[6] === 1).length === 1, 'traced for cycling, edits kept');
  await page.click('#route-modes [data-mode="hike"]');
  await shownAs('walk');
  // A trip opens in its own mode, not the planner's (here set to Car).
  await page.locator('#route-clear').click(); await page.locator('#route-clear').click();
  await page.click('#route-modes [data-mode="car"]');
  await page.locator('#route-sheet [data-close]').click();
  await page.click('#open-track');
  await page.locator('#log-list .log-trip').click();
  await shownAs('walk');
  assert.equal(await page.getAttribute('#route-modes [data-mode="hike"]', 'aria-checked'), 'true');
  await page.locator('#route-clear').click(); await page.locator('#route-clear').click();
  await page.locator('#route-sheet [data-close]').click();
  console.log('Editing a rebuilt trip (join straight, add by dragging, undo/redo, start again, kept, mode change) passed.');
  assert.equal(providerRequests, before, 'Offline reload must make no provider requests');
  await page.click('#open-packs');
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'Tap again to remove', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('#saved-packs .pack').length === 0);
  assert.equal(await page.evaluate(async id => (await caches.keys()).includes(`terra-region-${id}`), region.id), false);
  await page.waitForFunction(() => caches.open('terra-saved').then(c => c.keys()).then(keys => keys.length === 0));
  assert.deepEqual(errors, []);
  console.log('Terra: direct download, bounded requests, offline map reload from saved tiles without network, offline panorama refusal and deletion passed.');
  await context.close();
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

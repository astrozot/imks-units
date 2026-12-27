import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fixtures } from './terra-fixtures.mjs';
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
  const context = await browser.newContext({ viewport: { width: 900, height: 800 }, geolocation: { latitude: 45.89, longitude: 10.84, accuracy: 10 } });
  await context.grantPermissions(['geolocation'], { origin });
  let offline = false, failTerrain = false, providerRequests = 0, localDataRequests = 0, terrainRequests = 0;
  const unexpected = [], images = new Map(); let grass;
  const row = Buffer.from(JSON.stringify([[1, 'Synthetic summit', 45.9, 10.85, 2000, 'PK', 'O']])), checksum = crypto.createHash('sha256').update(row).digest('hex');
  await context.route('**/*', async route => {
    const url = new URL(route.request().url()), pathname = url.pathname;
    if (url.origin === origin) {
      if (pathname.startsWith('/data/')) {
        localDataRequests++;
        if (offline) { unexpected.push(url.href); return route.abort(); }
        if (pathname.includes('/terrain-names/')) {
          if (pathname.endsWith('/index.json')) return route.fulfill({ json: { version: 2, tileDegrees: 10, tiles: pathname.endsWith('/terrain-names/index.json') ? { '13-19': { count: 1, sha256: checksum } } : {} } });
          return route.fulfill({ contentType: 'application/json', body: row });
        }
      }
      return route.continue();
    }
    providerRequests++;
    // Terrain files (lake-colour samples from Sentinel-2, STAC searches and
    // crops, are not saved files).
    if (['tiles.mapterhorn.com', 'planetarycomputer.microsoft.com'].includes(url.hostname) && !/\/api\/(stac|data)\//.test(pathname)) terrainRequests++;
    if (offline) { unexpected.push(url.href); return route.abort(); }
    if (url.hostname === 'terra-tiles.marco-lombardi.workers.dev') {
      if (pathname === '/tilejson') return route.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/planet/walking_test/{z}/{x}/{y}.pbf'] }, headers: { 'Access-Control-Allow-Origin': '*' } });
      return route.fulfill({ contentType: 'application/x-protobuf', body: fixture.vectorTile, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    if (url.hostname === 'tiles.mapterhorn.com') {
      const [z, x] = pathname.slice(1).split('/').map(Number);
      if (failTerrain && z === 14) return route.fulfill({ status: 503, body: 'Synthetic source failure', headers: { 'Access-Control-Allow-Origin': '*' } });
      const height = z === 14 ? 500 + x % 16 * 20 : z === 10 ? 2000 : 500;
      return route.fulfill({ contentType: 'image/png', body: images.get(height) || fixture.demTile, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    if (url.hostname === 'planetarycomputer.microsoft.com') return route.fulfill({ contentType: 'image/png', body: grass, headers: { 'Access-Control-Allow-Origin': '*' } });
    return route.abort();
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.TERRA_DEBUG) page.on('console', message => console.log(message.type(), message.text()));
  await page.goto(origin + '/terra/');
  await page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
  const png = async (size, color) => Buffer.from((await page.evaluate(([size, color]) => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = size; const ctx = canvas.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, size, size); return canvas.toDataURL(); }, [size, color])).split(',')[1], 'base64');
  for (const height of [2000, ...Array.from({ length: 16 }, (_, i) => 500 + i * 20)]) { const v = height + 32768; images.set(height, await png(512, `rgb(${v >> 8},${v & 255},0)`)); }
  grass = await png(512, 'rgb(30,30,30)');
  // Upgrade a map-only download, as required for previously saved areas.
  await page.click('#open-packs'); await page.fill('#area-name', 'Walking area'); await page.selectOption('#area-radius', '5'); await page.uncheck('#area-mountains'); await page.click('#download-area');
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('saved and verified'), null, { timeout: 90000 });
  failTerrain = true;
  await page.getByRole('button', { name: 'Add panoramas', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('HTTP 503'), null, { timeout: 60000 });
  assert.equal(await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions'))[0].terrain), undefined);
  assert.equal(await page.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('terra-terrain-')).length), 0);
  failTerrain = false;
  await page.getByRole('button', { name: 'Add panoramas', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('now has offline panoramas'), null, { timeout: 120000 });
  let region = await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions'))[0]);
  assert.ok(region.terrain.resources.some(r => r.url.includes('/14/')));
  assert.ok(region.terrain.resources.some(r => r.url.includes('terrain-names/')));
  assert.ok(region.terrain.resources.some(r => r.url.includes('/data/water/')));
  assert.ok(region.terrain.resources.some(r => /\/data\/building-heights\/\d+_\d+\.bin\?v=/.test(r.url)), 'heights of the buildings');
  assert.ok(region.terrain.resources.some(r => r.url.includes('planetarycomputer')));
  // New area downloads must also prepare reusable terrain in the primary
  // download flow, without creating or depending on any fixed snapshots.
  // Its terrain overlaps the first area's: those files are reused, not downloaded or stored again.
  const firstTerrain = region.terrain, terrainBefore = terrainRequests;
  const savedFiles = () => page.evaluate(async () => (await (await caches.open('terra-saved')).keys()).map(r => r.url));
  const filesBefore = new Set(await savedFiles());
  await page.fill('#area-name', 'New walking download'); await page.check('#area-mountains'); await page.click('#download-area');
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('“New walking download” is saved and verified'), null, { timeout: 120000 });
  region = await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions')).find(record => record.name === 'New walking download'));
  assert.ok(region.terrain); assert.equal(await page.locator('#saved-views .pack').count(), 0);
  const firstURLs = new Set(firstTerrain.resources.map(r => r.url)), shared = region.terrain.resources.filter(r => firstURLs.has(r.url));
  assert.ok(shared.length > region.terrain.resources.length / 2, `${shared.length} of ${region.terrain.resources.length} terrain files shared`);
  assert.ok(terrainRequests - terrainBefore <= region.terrain.resources.length - shared.length, `${terrainRequests - terrainBefore} terrain requests`);
  const filesAfter = await savedFiles();
  assert.equal(filesAfter.length, new Set(filesAfter).size);
  const packageFile = url => url.endsWith('/index.json') || ['https://tiles.openfreemap.org/planet', 'https://imks.invalid/terra/lake-colours.json'].includes(url);
  assert.ok(shared.every(r => packageFile(r.url) || filesBefore.has(new URL(r.url).href)), 'Shared terrain files are stored once');
  // Each package keeps only its catalogue indexes in its own cache.
  assert.deepEqual(await page.evaluate(async id => (await (await caches.open(`terra-terrain-${id}`)).keys()).map(r => new URL(r.url).pathname.split('/').pop()), region.terrain.id), [...Array(7).fill('index.json'), 'planet', 'lake-colours.json']); // catalogues, the water outlines' TileJSON, lake colours
  // Remove every other source cache, then force a cold offline worker start.
  await page.evaluate(async () => { for (const key of await caches.keys()) if (key.startsWith('imks-data-')) await caches.delete(key); });
  offline = true; await context.setOffline(true); const before = [providerRequests, localDataRequests];
  await page.reload(); await page.waitForFunction(() => !document.querySelector('#open-mountains').disabled);
  await page.click('#open-mountains');
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.ready === 'true' && document.querySelector('#mountain-canvas').dataset.state === 'ready', null, { timeout: 120000 });
  const firstPlace = JSON.parse(await page.locator('#mountain-canvas').getAttribute('data-place')), firstEye = await page.locator('#mountain-canvas').getAttribute('data-eye');
  // Offline views read the area's saved OSM water outlines (and its lake
  // colour table) instead of falling back to the DEM shoreline.
  const offlineWater = await page.evaluate(([id, place]) => new Promise((resolve, reject) => {
    const w = new Worker('/terra/mountain-worker.js', { type: 'module' });
    w.onmessage = ({ data }) => { if (data.type === 'ready') { w.terminate(); resolve({ osm: data.surface.metrics.water.osm, lakes: data.surface.metrics.landCover?.lakes }); } else if (data.type === 'error') { w.terminate(); reject(new Error(data.text)); } };
    w.postMessage({ place, options: { strictOffline: true, offlineRegion: id, retainTiles: false, helperWorkers: { ring: new URL('/terra/mountain-ring-worker.js', location.href).href, cover: new URL('/terra/mountain-cover-worker.js', location.href).href }, divisions: [256, 512, 512, 512, 256], gridSizes: [256, 1024, 1024, 1024, 1024] } });
  }), [region.terrain.id, firstPlace]);
  assert.ok(offlineWater.osm?.available, `Offline views use the saved water outlines: ${JSON.stringify(offlineWater)}`);
  await page.evaluate(async () => {
    const map = (await import('/terra/app.js')).map;
    window.walkingMap = map; window.mapMovesBehindViewer = 0;
    map.on('movestart', () => { if (!document.querySelector('#mountain-dialog').hidden) window.mapMovesBehindViewer++; });
  });
  const initialBearing = await page.locator('#mountain-bearing').textContent();
  await page.locator('#mountain-canvas').focus(); await page.keyboard.press('ArrowRight');
  await page.waitForFunction(previous => document.querySelector('#mountain-bearing').textContent !== previous, initialBearing);
  const bearing = await page.locator('#mountain-bearing').textContent();
  await page.click('#mountain-follow');
  const second = [45.89, 10.88]; await context.setGeolocation({ latitude: second[0], longitude: second[1], accuracy: 10 });
  await page.waitForFunction(point => { const c = document.querySelector('#mountain-canvas'); return c.dataset.state === 'ready' && c.dataset.ready === 'true' && c.dataset.place === JSON.stringify(point); }, second, { timeout: 120000 });
  assert.notDeepEqual(firstPlace, second);
  assert.notEqual(await page.locator('#mountain-canvas').getAttribute('data-eye'), firstEye, 'Ground/eye elevation must be resampled at the new location');
  assert.equal(await page.locator('#mountain-bearing').textContent(), bearing, 'Moving preserves viewing direction and zoom');
  assert.equal(await page.evaluate(() => window.mapMovesBehindViewer), 0, 'GPS must not keep moving the hidden map while rendering mountains');
  if (process.env.TERRA_WALKING_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_WALKING_SCREENSHOT });
  await page.setViewportSize({ width: 390, height: 844 });
  // MapLibre emits a move event when its viewport is resized. That is a
  // layout event, distinct from following GPS behind the mountain dialog.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const resizedMoves = await page.evaluate(() => window.mapMovesBehindViewer);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Walking controls must fit a phone');
  if (process.env.TERRA_WALKING_MOBILE_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_WALKING_MOBILE_SCREENSHOT });
  await context.setGeolocation({ latitude: 48, longitude: 15, accuracy: 10 });
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.state === 'outside');
  assert.equal(await page.locator('#mountain-canvas').getAttribute('data-place'), JSON.stringify(second));
  // Re-enter at the corner: its horizon and material requests must already
  // be downloaded, not just those of the original center and first GPS fix.
  const edge = [region.bounds[3] - .00001, region.bounds[2] - .00001];
  await context.setGeolocation({ latitude: edge[0], longitude: edge[1], accuracy: 10 });
  await page.waitForFunction(point => { const c = document.querySelector('#mountain-canvas'); return c.dataset.state === 'ready' && c.dataset.place === JSON.stringify(point); }, edge, { timeout: 120000 });
  assert.deepEqual([providerRequests, localDataRequests], before);
  assert.deepEqual(unexpected, [], 'Moving offline must not request source tiles/catalogues, even on the same origin');
  assert.equal(await page.evaluate(() => window.mapMovesBehindViewer), resizedMoves, 'GPS must not keep moving the hidden map after a viewport resize');
  await page.locator('#mountain-dialog [data-close]').click();
  await page.waitForFunction(point => { const p = window.walkingMap.getCenter(); return Math.abs(p.lat - point[0]) < 1e-8 && Math.abs(p.lng - point[1]) < 1e-8; }, edge);
  await context.setGeolocation({ latitude: 45.89, longitude: 10.84, accuracy: 10 });
  await page.click('#open-packs');
  for (let count = 2; count > 0; count--) {
    await page.getByRole('button', { name: 'Remove', exact: true }).first().click();
    await page.getByRole('button', { name: 'Tap again to remove', exact: true }).first().click();
    await page.waitForFunction(expected => document.querySelectorAll('#saved-packs .pack').length === expected, count - 1);
  }
  assert.equal(await page.evaluate(async id => (await caches.keys()).includes(`terra-terrain-${id}`), region.terrain.id), false);
  assert.equal(await page.evaluate(async () => (await caches.keys()).filter(key => key.startsWith('terra-terrain-')).length), 0);
  await page.waitForFunction(() => caches.open('terra-saved').then(c => c.keys()).then(keys => keys.length === 0));
  assert.deepEqual(errors, []);
  console.log('Terra walking browser: map upgrade/rollback, verified reusable data, cold offline rebuilds at center/GPS/edge, changed ground elevation, coverage exit/re-entry, zero source requests and package deletion passed.');
  await context.close();
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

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
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
  let baseRequests = 0, concurrent = 0, maximum = 0, providerRequests = 0, offline = false, failMountains = false, buildingMountains = false, failArea = false;
  let grass, low, high;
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
      if (pathname === '/tilejson') return route.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/planet/test_snapshot/{z}/{x}/{y}.pbf'] }, headers: { 'Access-Control-Allow-Origin': '*' } });
      if (failArea) return route.fulfill({ status: 404, body: 'Synthetic missing tile', headers: { 'Access-Control-Allow-Origin': '*' } });
      baseRequests++; concurrent++; maximum = Math.max(maximum, concurrent);
      await new Promise(resolve => setTimeout(resolve, 2));
      await route.fulfill({ contentType: 'application/x-protobuf', body: fixture.vectorTile, headers: { 'Access-Control-Allow-Origin': '*' } });
      concurrent--; return;
    }
    if (url.hostname === 'tiles.mapterhorn.com') {
      if (failMountains && pathname.startsWith('/14/')) return route.fulfill({ status: 503, body: 'Synthetic source failure', headers: { 'Access-Control-Allow-Origin': '*' } });
      return route.fulfill({ contentType: 'image/png', body: buildingMountains ? (pathname.startsWith('/10/') ? high : low) : fixture.demTile, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    if (url.hostname === 'planetarycomputer.microsoft.com') return route.fulfill({ contentType: 'image/png', body: grass, headers: { 'Access-Control-Allow-Origin': '*' } });
    return route.abort();
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.TERRA_DEBUG) page.on('console', message => console.log(message.type(), message.text()));
  await page.goto(origin + '/terra/');
  await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/terra/sw.js'));
  await page.waitForFunction(() => document.querySelector('#connection').textContent.includes('Online'));
  const png = async (size, color) => Buffer.from((await page.evaluate(([size, color]) => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = size; const ctx = canvas.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, size, size); return canvas.toDataURL(); }, [size, color])).split(',')[1], 'base64');
  grass = await png(256, 'rgb(30,30,30)'); low = await png(512, 'rgb(128,0,0)'); high = await png(512, 'rgb(135,208,0)');
  await page.click('#open-packs');
  await page.fill('#area-name', 'Direct area'); await page.selectOption('#area-radius', '5'); await page.uncheck('#area-mountains');
  await page.click('#download-area');
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('verified and ready offline'), null, { timeout: 90000 });
  assert.ok(baseRequests > 10 && baseRequests <= 3000); assert.ok(maximum <= 4);
  const region = await page.evaluate(async () => (await (await import('/terra/storage.js')).read('regions')).find(record => record.type === 'tiles'));
  assert.ok(region.inventory.length > baseRequests && region.inventory.every(tile => tile.sha256.length === 64));
  await page.getByRole('button', { name: 'Check offline data', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('verified'));
  console.log('Direct area download and stored tile verification passed.');
  failArea = true; await page.fill('#area-name', 'Incomplete area'); await page.click('#download-area');
  await page.waitForFunction(() => document.querySelector('#area-progress').textContent.includes('HTTP 404'));
  assert.equal(await page.locator('#saved-packs .pack').count(), 1);
  assert.equal(await page.evaluate(async () => (await caches.keys()).filter(key => key.startsWith('terra-region-')).length), 1, 'Failed area leaves no partial tile cache');
  failArea = false;
  // A failed required mountain source must not publish a ready panorama.
  buildingMountains = true; failMountains = true;
  await page.fill('#view-name', 'Failed view'); await page.click('#save-view');
  await page.waitForFunction(() => /failed|incomplete/i.test(document.querySelector('#view-progress').textContent), null, { timeout: 90000 });
  assert.equal(await page.locator('#saved-views .pack').count(), 0);
  failMountains = false;
  await page.fill('#view-name', 'Saved Coelum mountains'); await page.click('#save-view');
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.ready === 'true', null, { timeout: 180000 });
  assert.ok(await page.locator('#mountain-dialog').isVisible());
  const bearing = await page.locator('#mountain-bearing').textContent();
  await page.locator('#mountain-canvas').focus(); await page.keyboard.press('ArrowRight');
  await page.waitForFunction(previous => document.querySelector('#mountain-bearing').textContent !== previous, bearing);
  await page.click('#mountain-zoom-in');
  await page.locator('#mountain-dialog [data-close]').click();
  console.log('Coelum terrain build, strict source failure, view persistence and camera controls passed.');
  // Coelum's raw tile/name caches are intentionally dispensable: Terra has
  // saved the completed geometry, material maps and visible label snapshot.
  await page.evaluate(async () => { for (const key of await caches.keys()) if (key.startsWith('imks-data-')) await caches.delete(key); });
  offline = true; await context.setOffline(true);
  const before = providerRequests;
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#connection').textContent.startsWith('Saved region'));
  await page.evaluate(async () => { window.terraTestMap = (await import('/terra/app.js')).map; });
  await page.waitForFunction(() => window.terraTestMap.isStyleLoaded());
  await page.click('#open-packs');
  await page.getByRole('button', { name: 'Open mountain view', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.ready === 'true');
  assert.match(await page.locator('#mountain-note').textContent(), /Saved offline/);
  if (process.env.TERRA_MOUNTAIN_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_MOUNTAIN_SCREENSHOT });
  assert.equal(providerRequests, before, 'Offline reload and mountain view must make no provider requests');
  await page.locator('#mountain-dialog [data-close]').click();
  await page.click('#open-packs');
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('#saved-packs .pack').length === 0);
  assert.equal(await page.evaluate(async id => (await caches.keys()).includes(`terra-region-${id}`), region.id), false);
  await page.getByRole('button', { name: 'Remove mountain view', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('#saved-views .pack').length === 0);
  assert.deepEqual(errors, []);
  console.log('Terra: direct download, bounded requests, strict mountains, offline map/view reload without network and independent deletion passed.');
  await context.close();
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fixtures } from './terra-fixtures.mjs';
const engine = process.env.TERRA_BROWSER || 'chromium';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { browserType = (await import(name))[engine]; break; } catch {} }
if (!browserType) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const fixture = fixtures(process.env.TERRA_PERF_VECTOR ? await fs.readFile(process.env.TERRA_PERF_VECTOR) : undefined);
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
const origin = `http://127.0.0.1:${server.address().port}`, browser = await browserType.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await context.route('**/*', route => (route.request().url().startsWith(origin) || route.request().url().startsWith('blob:')) ? route.continue() : route.abort());
  await context.addInitScript(() => {
    window.contourStats = { started: 0, active: 0, duringMovement: 0 };
    const Native = window.Worker;
    window.Worker = class extends Native {
      postMessage(data, transfer) {
        if (data.name === 'init' && data.args?.[0]?.demUrlPattern && !this.isContour) { this.isContour = true; window.contourStats.started++; window.contourStats.active++; }
        if (data.name === 'fetchContourTile' && window.perfMap?.isMoving()) window.contourStats.duringMovement++;
        super.postMessage(data, transfer);
      }
      terminate() { if (this.isContour) { window.contourStats.active--; this.isContour = false; } super.terminate(); }
    };
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.TERRA_DEBUG) page.on('console', message => console.log(message.type(), message.text()));
  await page.goto(origin + '/terra/');
  await page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
  // Use the ordinary tile-pack representation. The test owns all responses;
  // neither map downloads nor the benchmark contact any external provider.
  await page.evaluate(async ({ bounds, vector, dem }) => {
    const { downloadPlan, tileURL, tileCacheName } = await import('/terra/download.js');
    const { saveTileRegion } = await import('/terra/storage.js');
    const { sourceHash } = await import('/terra/terrain-source.js');
    const id = 'performance-fixture', cache = await caches.open(tileCacheName(id)), plan = downloadPlan(bounds), inventory = [];
    for (const [kind, tiles, bytes, type] of [['base', plan.base, Uint8Array.from(vector), 'application/x-protobuf'], ['dem', plan.dem, Uint8Array.from(dem), 'image/png']]) {
      const digest = await sourceHash(bytes);
      for (const tile of tiles) {
        await cache.put(tileURL(id, kind, tile.key), new Response(bytes, { headers: { 'Content-Type': type } }));
        inventory.push({ kind, key: tile.key, bytes: bytes.byteLength, sha256: digest });
      }
    }
    await saveTileRegion({ id, type: 'tiles', name: 'Performance fixture', bounds, demBounds: bounds, created: Date.now(), bytes: inventory.reduce((n, t) => n + t.bytes, 0), inventory, baseMinZoom: 0, baseMaxZoom: 14, demMinZoom: 0, demMaxZoom: 12 });
  }, { bounds: fixture.bounds, vector: [...fixture.vectorTile], dem: [...fixture.demTile] });
  // Saved areas are served by the service worker; tell it, as the app does.
  await page.evaluate(() => navigator.serviceWorker.controller.postMessage({ type: 'regions-changed' }));
  await page.reload(); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
  await page.click('#open-packs'); await page.getByRole('button', { name: 'Show', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#connection').textContent.includes('Performance fixture'));
  await page.evaluate(async () => { window.perfMap = (await import('/terra/app.js')).map; window.perfMap.jumpTo({ zoom: 14 }); });
  await page.waitForFunction(() => window.perfMap.loaded() && window.perfMap.queryRenderedFeatures({ layers: ['contour-lines', 'contour-major', 'contour-major-fine', 'contour-minor-fine'] }).length > 0);
  assert.equal(await page.evaluate(() => window.perfMap.getPixelRatio()), 1.5);
  const samples = [];
  for (const ratio of [1.5, 3, 3, 1.5]) {
    const sample = await page.evaluate(async ratio => {
      const map = window.perfMap, center = map.getCenter();
      map.setPixelRatio(ratio); map.jumpTo({ zoom: 14 });
      if (!map.loaded()) await new Promise(resolve => map.once('idle', resolve));
      const frames = []; let previous = performance.now(), running = true;
      const frame = time => { frames.push(time - previous); previous = time; if (running) requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
      const start = performance.now();
      await new Promise(resolve => { map.once('moveend', resolve); map.easeTo({ center: [center.lng + .003, center.lat + .001], zoom: 14.6, duration: 1000, easing: t => t }); });
      running = false;
      if (!map.loaded()) await new Promise(resolve => map.once('idle', resolve));
      frames.sort((a, b) => a - b);
      return { ratio, pixels: map.getCanvas().width * map.getCanvas().height, frames: frames.length, medianMs: +frames[Math.floor(frames.length / 2)].toFixed(2), p95Ms: +frames[Math.floor(frames.length * .95)].toFixed(2), settledMs: Math.round(performance.now() - start) };
    }, ratio);
    samples.push(sample);
  }
  await page.evaluate(() => window.perfMap.setPixelRatio(1.5));
  const optimized = samples.find(s => s.ratio === 1.5), high = samples.find(s => s.ratio === 3);
  assert.ok(optimized.pixels <= high.pixels * .251);
  assert.equal(await page.evaluate(() => window.contourStats.duringMovement), 0, 'Do not start new contour extraction during pan/zoom');
  // All saved areas share one map source: opening areas never adds contour workers.
  for (let i = 0; i < 2; i++) {
    // Show keeps the sheet open (and flashes the area).
    if (await page.locator('#packs-dialog').isHidden()) await page.click('#open-packs');
    await page.getByRole('button', { name: 'Show', exact: true }).click();
  }
  assert.ok(await page.locator('#packs-dialog').isVisible());
  assert.equal(await page.evaluate(() => window.contourStats.active), 1);
  // Exercise Safari's main-thread image-decode fallback with the actual
  // canvas and the vendored library's Terrarium decoding primitive.
  const fallback = await page.evaluate(async data => {
    const { ContourActor } = await import('/terra/contour-actor.js'); let response;
    class Fixture { postMessage(message) { response = message; } terminate() {} }
    const actor = new ContourActor('', { WorkerClass: Fixture });
    await actor.decode({ id: 1, name: 'decodeImage', args: [new Blob([Uint8Array.from(data)]), 'terrarium'] });
    actor.destroy(); return response.error || { width: response.response.width, height: response.response.height, first: response.response.data[0] };
  }, [...fixture.demTile]);
  assert.deepEqual(fallback, { width: 512, height: 512, first: 700 });
  await page.evaluate(() => window.perfMap.jumpTo({ zoom: 14 }));
  await page.waitForFunction(() => window.perfMap.loaded() && window.perfMap.queryRenderedFeatures({ layers: ['contour-lines', 'contour-major', 'contour-major-fine', 'contour-minor-fine'] }).length > 0);
  if (process.env.TERRA_MAP_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_MAP_SCREENSHOT });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ engine, deviceScaleFactor: 3, samples, contourWorkers: await page.evaluate(() => window.contourStats) }));
  await context.close();
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

// The slope layer in the browser: drawn from a saved area's elevations
// without a connection, its key and limits, the slope at a point, and the
// gradients under a route's chart.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fixtures, layer } from './terra-fixtures.mjs';
import { toLonLat } from '../terra/route-graph.js';
const { chromium } = await import(process.env.PLAYWRIGHT ? path.join(process.env.PLAYWRIGHT, 'index.mjs') : 'playwright-core');
const root = path.resolve(new URL('..', import.meta.url).pathname), trail = { class: 'path', subclass: 'path' };
const fixture = fixtures(layer('transportation', [[2, [[0, 2000], [4096, 2000]], trail]])), at = (x, y) => toLonLat(8686 * 4096 + x, 5837 * 4096 + y);
// Elevations: every tile rises to its middle and falls again, west to east (a
// ridge at any zoom; at zoom 12, 13.3 m a pixel, 10 m a pixel is about 37°).
const crc = b => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8); out.writeUInt32BE(data.length); out.writeUInt32BE(crc(body), 4); return Buffer.concat([out.subarray(0, 4), body, out.subarray(4)]); };
const S = 512, rows = Buffer.alloc(S * (S * 3 + 1));
for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const v = 32768 + 500 + 10 * (S / 2 - Math.abs(i - S / 2)), o = j * (S * 3 + 1) + 1 + i * 3; rows[o] = v >> 8; rows[o + 1] = v & 255; }
const head = Buffer.alloc(13); head.writeUInt32BE(S); head.writeUInt32BE(S, 4); head[8] = 8; head[9] = 2;
const dem = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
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
const origin = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', route => (route.request().url().startsWith(origin) || route.request().url().startsWith('blob:')) ? route.continue() : route.abort());
  const ready = () => page.waitForFunction(() => !document.querySelector('#open-packs').disabled), shot = name => process.env.TERRA_SLOPE_SCREENSHOT ? page.screenshot({ path: `${process.env.TERRA_SLOPE_SCREENSHOT}-${name}.png` }) : null;
  await page.goto(origin + '/terra/'); await ready();
  await page.evaluate(async ({ bounds, vector, dem, points }) => {
    const { downloadPlan, tileURL, tileCacheName } = await import('/terra/download.js'), { saveTileRegion } = await import('/terra/storage.js'), { sourceHash } = await import('/terra/terrain-source.js');
    const id = 'slope-fixture', cache = await caches.open(tileCacheName(id)), plan = downloadPlan(bounds), inventory = [];
    for (const [kind, tiles, bytes, type] of [['base', plan.base, Uint8Array.from(vector), 'application/x-protobuf'], ['dem', plan.dem, Uint8Array.from(dem), 'image/png']]) {
      const digest = await sourceHash(bytes);
      for (const tile of tiles) { await cache.put(tileURL(id, kind, tile.key), new Response(bytes, { headers: { 'Content-Type': type } })); inventory.push({ kind, key: tile.key, bytes: bytes.byteLength, sha256: digest }); }
    }
    await saveTileRegion({ id, type: 'tiles', name: 'Slope fixture', bounds, demBounds: bounds, created: Date.now(), bytes: inventory.reduce((n, t) => n + t.bytes, 0), inventory, baseMinZoom: 0, baseMaxZoom: 14, demMinZoom: 0, demMaxZoom: 12 });
    navigator.serviceWorker.controller.postMessage({ type: 'regions-changed' });
    localStorage.setItem('terra:route', JSON.stringify({ mode: 'hike', points, loop: false }));
    localStorage.setItem('terra:camera', JSON.stringify({ center: points[0], zoom: 13 }));
  }, { bounds: fixture.bounds, vector: [...fixture.vectorTile], dem: [...dem], points: [at(300, 2000), at(3800, 2000)] });
  // Counts the slope tiles made.
  await context.addInitScript(() => { window.images = 0; const make = window.createImageBitmap; window.createImageBitmap = (...args) => { if (args[0] instanceof ImageData) window.images++; return make(...args); }; });
  await page.reload(); await ready(); await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => window.images), 0, 'Off at first: nothing is computed'); assert.ok(await page.locator('#slope-key').isHidden());
  const toggle = () => page.evaluate(() => document.querySelector('#slope').click());
  const pixel = async () => { const png = await page.screenshot({ clip: { x: 60, y: 500, width: 60, height: 60 } }); return page.evaluate(async b64 => { const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = new OffscreenCanvas(60, 60).getContext('2d'); c.drawImage(image, 0, 0); return [...c.getImageData(30, 30, 1, 1).data.slice(0, 3)]; }, png.toString('base64')); };
  const before = await pixel(); await toggle();
  await page.waitForFunction(() => window.images > 0); await page.waitForTimeout(1500); await shot('map');
  const after = await pixel(); assert.ok(after[0] - after[2] > before[0] - before[2] + 60, `Orange ground: ${before} → ${after}`);
  assert.match(await page.locator('#slope-key').textContent(), /^Slope25°30°35°40°45°$/); await page.click('#slope-key'); assert.match(await page.locator('#notice').textContent(), /does not tell whether a slope is safe/);
  // The slope at a point.
  await page.touchscreen.tap(90, 530); await page.waitForFunction(() => /\d+° \(\d+ %\), facing [EW]/.test(document.querySelector('#point-rows').textContent)); await shot('point');
  const degrees = Number((await page.locator('#point-rows').textContent()).match(/(\d+)° \(\d+ %\)/)[1]); assert.ok(degrees >= 35 && degrees <= 39, String(degrees));
  // The route's gradients, and the setting kept.
  await page.reload(); await ready(); await page.click('#open-route'); await page.waitForFunction(() => /^Steepest over 300 m: [↑↓] \d+ % \(km \d+\.\d\)/.test(document.querySelector('#route-steepest').textContent), null, { timeout: 30000 }); await page.waitForTimeout(500); await shot('route');
  await page.evaluate(() => localStorage.setItem('imks.terra.language', 'it')); await page.reload(); await ready();
  assert.match(await page.locator('#slope-key').textContent(), /^Pendenza/); await toggle(); assert.ok(await page.locator('#slope-key').isHidden());
  assert.deepEqual(errors, []);
  console.log('Slope layer in the browser: drawn offline, key, limits, slope at a point, gradients of a route and the setting passed.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

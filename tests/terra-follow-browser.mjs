// Following a route in the browser: a planned route in a saved area is
// followed with simulated positions: the card's figures, the spoken turn, the
// warning off the route, going on after a reload, and the arrival.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fixtures, layer } from './terra-fixtures.mjs';
import { toLonLat } from '../terra/route-graph.js';
const engine = process.env.TERRA_BROWSER || 'chromium';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { browserType = (await import(name))[engine]; break; } catch {} }
if (!browserType) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname);
// Every tile has a crossing of two trails in its middle.
const trail = { class: 'path', subclass: 'path' };
const fixture = fixtures(layer('transportation', [[2, [[0, 2000], [2000, 2000], [4096, 2000]], trail], [2, [[2000, 0], [2000, 2000], [2000, 4096]], trail]]));
const X = 8686, Y = 5837, at = (x, y) => toLonLat(X * 4096 + x, Y * 4096 + y);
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
const origin = `http://127.0.0.1:${server.address().port}`, browser = await browserType.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), ...(engine === 'chromium' ? { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] } : {}) });
try {
  const start = at(1000, 2000), context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { longitude: start[0], latitude: start[1], accuracy: 5 } });
  await context.route('**/*', route => (route.request().url().startsWith(origin) || route.request().url().startsWith('blob:')) ? route.continue() : route.abort());
  await context.addInitScript(() => {
    window.spoken = [];
    Object.defineProperty(window, 'speechSynthesis', { value: { speak: u => window.spoken.push(u.text), cancel() {}, getVoices: () => [] } });
    // Whether the screen is asked to stay on.
    window.awake = 0; Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { window.awake++; return { release: async () => { window.awake--; }, addEventListener(type, listener) { window.dropLock = () => { window.awake--; listener(); }; } }; } } });
  });
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  const ready = () => page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
  const text = id => page.locator(id).textContent();
  await page.goto(origin + '/terra/'); await ready();
  await page.evaluate(async ({ bounds, vector, dem, points }) => {
    const { downloadPlan, tileURL, tileCacheName } = await import('/terra/download.js');
    const { saveTileRegion } = await import('/terra/storage.js');
    const { sourceHash } = await import('/terra/terrain-source.js');
    const id = 'follow-fixture', cache = await caches.open(tileCacheName(id)), plan = downloadPlan(bounds), inventory = [];
    for (const [kind, tiles, bytes, type] of [['base', plan.base, Uint8Array.from(vector), 'application/x-protobuf'], ['dem', plan.dem, Uint8Array.from(dem), 'image/png']]) {
      const digest = await sourceHash(bytes);
      for (const tile of tiles) { await cache.put(tileURL(id, kind, tile.key), new Response(bytes, { headers: { 'Content-Type': type } })); inventory.push({ kind, key: tile.key, bytes: bytes.byteLength, sha256: digest }); }
    }
    await saveTileRegion({ id, type: 'tiles', name: 'Follow fixture', bounds, demBounds: bounds, created: Date.now(), bytes: inventory.reduce((n, t) => n + t.bytes, 0), inventory, baseMinZoom: 0, baseMaxZoom: 14, demMinZoom: 0, demMaxZoom: 12 });
    navigator.serviceWorker.controller.postMessage({ type: 'regions-changed' });
    localStorage.setItem('terra:route', JSON.stringify({ mode: 'hike', points, loop: false }));
    localStorage.setItem('terra:camera', JSON.stringify({ center: points[0], zoom: 14 }));
  }, { bounds: fixture.bounds, vector: [...fixture.vectorTile], dem: [...fixture.demTile], points: [start, at(2000, 3000)] });
  const open = async () => { await page.reload(); await ready(); };
  await open();
  await page.click('#open-route');
  await page.waitForFunction(() => !document.querySelector('#route-follow').hidden, null, { timeout: 30000 });
  if (process.env.TERRA_FOLLOW_SCREENSHOT) await page.screenshot({ path: `${process.env.TERRA_FOLLOW_SCREENSHOT}-sheet.png` });
  await page.click('#route-follow');
  assert.ok(await page.locator('#route-sheet').isHidden() && await page.locator('#follow-card').isVisible());
  await page.waitForFunction(() => document.querySelector('#follow-what').textContent === 'Turn right', null, { timeout: 30000 });
  // About 420 m to the crossing, as much again to the end; with climb and time.
  const metres = Number((await text('#follow-distance')).match(/^(\d+) m$/)[1]); assert.ok(metres > 380 && metres < 460, String(metres));
  assert.match(await text('#follow-next'), /(↑|↓|level).* · \d+ min$/); assert.match(await text('#follow-left'), /^8\d0 m · .* · \d+ min$/); assert.match(await text('#follow-arrival'), /\d\d:\d\d/);
  assert.equal(await page.evaluate(() => window.awake), 1, 'The screen stays on');
  assert.deepEqual(await page.evaluate(() => window.spoken), ['Following the route', 'You are on the route']);
  const go = async (x, y) => { const [longitude, latitude] = at(x, y); await context.setGeolocation({ longitude, latitude, accuracy: 5 }); };
  if (process.env.TERRA_FOLLOW_SCREENSHOT) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env.TERRA_FOLLOW_SCREENSHOT}-on.png` }); }
  await go(1500, 2000); await go(1920, 2000);
  await page.waitForFunction(() => window.spoken.some(s => /^In \d+ metres: Turn right$/.test(s)));
  // Straight on at the crossing: off the route, after some ten seconds.
  for (let i = 0; i < 9; i++) { await go(2250 + 5 * i, 2000); await page.waitForTimeout(1300); }
  await page.waitForFunction(() => document.querySelector('#follow-card').dataset.phase === 'off');
  assert.equal(await text('#follow-what'), 'Off the route'); assert.ok((await page.evaluate(() => window.spoken.at(-1))).startsWith('You are off the route'));
  if (process.env.TERRA_FOLLOW_SCREENSHOT) await page.screenshot({ path: `${process.env.TERRA_FOLLOW_SCREENSHOT}-off.png` });
  await go(2000, 2300); await page.waitForFunction(() => document.querySelector('#follow-card').dataset.phase === 'on');
  // After a reload the same route goes on being followed; the words follow the language.
  await page.evaluate(() => localStorage.setItem('imks.terra.language', 'it'));
  await open(); await page.waitForFunction(() => document.querySelector('#follow-card').dataset.phase === 'on', null, { timeout: 30000 });
  assert.equal(await text('#follow-what'), 'Alla fine del percorso');
  await go(2000, 2985); await page.waitForFunction(() => document.querySelector('#follow-card').hidden);
  assert.ok((await page.evaluate(() => window.spoken)).includes('Sei arrivato alla fine del percorso.'));
  assert.equal(await page.evaluate(() => localStorage.getItem('terra:follow')), 'null'); assert.equal(await page.evaluate(() => window.awake), 0);
  // Followed no more once stopped by hand, and not for cars.
  await go(1200, 2000); await page.click('#open-route'); await page.click('#route-follow');
  // (Locking the phone drops the screen lock: it is taken again, and let go at the end.)
  await page.waitForFunction(() => window.awake === 1); await page.evaluate(() => { window.dropLock(); document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForFunction(() => window.awake === 1);
  await page.click('#follow-stop'); await page.waitForFunction(() => window.awake === 0); assert.ok(await page.locator('#follow-card').isHidden());
  await page.click('#open-route'); await page.click('#route-modes [data-mode="car"]'); assert.ok(await page.locator('#route-follow').isHidden());
  assert.deepEqual(errors, []);
  console.log(`Following a route in ${engine}: figures, spoken turn, off the route, restart, arrival and stop passed.`);
  await context.close();
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

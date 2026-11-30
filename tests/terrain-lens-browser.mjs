// Terrain magnifier integration: restored offline terrain and real pointer gestures.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean))
  try { browserType = (await import(name))[process.env.TERRAIN_BROWSER || 'chromium']; break; } catch {}
if (!browserType) throw new Error('Playwright required');
const root = fileURLToPath(new URL('../', import.meta.url));
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/data/terrain-names/')) {
    res.end(JSON.stringify({ version: 2, tileDegrees: 10, tiles: {} })); return;
  }
  if (url.pathname === '/') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><body style="margin:0;background:#15202a">'); return; }
  const name = path.resolve(root, '.' + url.pathname.replace(/\/$/, '/index.html'));
  if (!name.startsWith(root) || !fs.existsSync(name)) { res.writeHead(404); res.end(); return; }
  res.setHeader('content-type', name.endsWith('.css') ? 'text/css' : name.endsWith('.js') ? 'text/javascript' : name.endsWith('.json') ? 'application/json' : 'application/octet-stream');
  fs.createReadStream(name).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await browserType.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: process.env.TERRAIN_MOBILE ? { width: 390, height: 844 } : { width: 900, height: 600 }, hasTouch: true });
  await context.route('https://**', route => route.abort());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.addStyleTag({ url: '/styles.css' });
  await page.evaluate(async () => {
    const { makeRing, meshHorizon, TERRAIN_SURFACE_VERSION } = await import('/js/terrainmesh.js');
    const { terrainKey, restoreTerrain, terrainAppearance } = await import('/js/skyterrain.js');
    const place = [0,0,0], mesh = makeRing({ place: [0,0,2], sample: (lat,lon) => Math.max(0, 900 - Math.abs(lat * 111195 - 2000) * .5), extent: 10000, divisions: 128, zoom: 14, gridSize: 128 });
    const surface = { version: TERRAIN_SURFACE_VERSION, place, eye: 2, meshes: Array(5).fill(mesh), metrics: { nearField: 2 }, profile: meshHorizon([mesh]) };
    await restoreTerrain(place);
    await new Promise((resolve,reject) => {
      const request = indexedDB.open('imks-terrain-surfaces-v2',2);
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction('surfaces','readwrite');
        tx.objectStore('surfaces').put({ key: terrainKey(place), time: Date.now(), surface });
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error);
      };
    });
    localStorage.setItem('imks-coelum-horizon','terrain');
    localStorage.setItem('imks-coelum-mode','sky');
    terrainAppearance({ style:'natural', shadows:false, peakNames:false });
    const host = document.createElement('div'); host.className = 'coelum-explorer';
    document.body.replaceChildren(host);
    const { mountCoelum } = await import('/js/coelumui.js');
    mountCoelum(host, { t: Date.parse('2026-06-21T12:00Z')/1000, place, label:'Test terrain' }, String, { standalone:true });
  });
  await page.waitForFunction(() => document.querySelector('.coelum-canvas').dataset.terrainSurface === 'true');
  const svg = page.locator('.coelum-full'), lens = page.locator('.coelum-terrain-lens');
  const box = await svg.boundingBox();
  // Terrain fills the bottom of the default view.
  const p = { x: box.x + box.width/2, y: box.y + box.height*.8 };
  const view = await svg.getAttribute('data-az');
  await page.mouse.move(p.x,p.y); await page.mouse.down();
  await page.waitForTimeout(650);
  assert.equal(await lens.isVisible(),true,'A hold on an unnamed slope opens the lens');
  assert.ok(Number(await lens.getAttribute('data-distance')) > 2);
  assert.match(await lens.getAttribute('aria-label'),/Elevation.*m.*Distance.*km/);
  const oldDistance = await lens.getAttribute('data-distance');
  await page.mouse.move(p.x + 30,p.y - 20);
  assert.notEqual(await lens.getAttribute('data-distance'),oldDistance,'Dragging measures the new centre');
  assert.equal(await svg.getAttribute('data-az'),view,'Dragging the active lens does not pan');
  await page.screenshot({ path:'/private/tmp/imks-terrain-lens.png' });
  await page.mouse.up(); assert.equal(await lens.isVisible(),false,'Releasing dismisses the lens');
  // Cancel and a second pointer both dismiss it without selecting an object.
  const dispatch = (type, pointerId, x=p.x, y=p.y) => svg.dispatchEvent(type,{ pointerId, isPrimary:pointerId===10, pointerType:'touch', clientX:x, clientY:y, bubbles:true });
  await dispatch('pointerdown',10); await page.waitForTimeout(650);
  assert.equal(await lens.isVisible(),true);
  await dispatch('pointercancel',10); assert.equal(await lens.isVisible(),false);
  await dispatch('pointerdown',10); await page.waitForTimeout(650);
  await dispatch('pointerdown',11,p.x+50,p.y); assert.equal(await lens.isVisible(),false);
  await dispatch('pointercancel',10); await dispatch('pointercancel',11);
  await page.mouse.move(p.x,box.y+box.height*.3); await page.mouse.down();
  await page.waitForTimeout(650);
  assert.equal(await lens.isVisible(),false,'Holding on the sky does not open a terrain lens');
  await page.mouse.up();
  // Moving before the hold timeout keeps the existing pan gesture.
  await page.mouse.move(p.x,p.y); await page.mouse.down();
  await page.mouse.move(p.x+60,p.y); await page.waitForTimeout(650);
  assert.equal(await lens.isVisible(),false); await page.mouse.up();
  assert.deepEqual(errors,[]);
  console.log('Terrain magnifier browser gestures passed');
} finally { await browser.close(); await new Promise(r => server.close(r)); }

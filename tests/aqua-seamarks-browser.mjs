import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { packageFeatures } from '../tools/aqua/seamarks.mjs';
import { toGeoJSON } from '../aqua/seamarks.js';
const root = path.resolve(new URL('..', import.meta.url).pathname);
const { elements } = JSON.parse(await fs.readFile(new URL('./fixtures/aqua-seamarks.json', import.meta.url)));
const rows = packageFeatures(elements, [5, 27]);
// A second buoy at nearly the same position exercises icon collision handling.
const buoy = rows.find(r => r[0] === 'n1424070341');
const data = toGeoJSON([...rows, ['nearby', buoy[1] + .00002, buoy[2], { type: 'buoy_special_purpose' }]]);
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { ({ chromium } = await import(name)); break; } catch {}
}
if (!chromium) throw new Error('Playwright is required.');
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/') { res.setHeader('content-type', 'text/html'); res.end('<style>body{margin:0}#map{width:1024px;height:768px}</style><div id="map"></div><script src="/terra/vendor/maplibre-gl.js"></script>'); return; }
  if (url.pathname.startsWith('/base/') || url.pathname.startsWith('/fonts/')) { res.end(Buffer.alloc(0)); return; }
  try {
    const file = path.join(root, url.pathname);
    if (!file.startsWith(root + path.sep)) throw new Error('Outside root');
    res.setHeader('content-type', 'application/javascript'); res.end(await fs.readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {});
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const results = await page.evaluate(async data => {
    const { mapStyle } = await import('/aqua/style.js');
    const { installSymbols } = await import('/aqua/symbols.js');
    const settings = { safety: 2.8, seamarks: true };
    const makeStyle = night => ({ ...mapStyle({ vector: { type: 'vector', tiles: [location.origin + '/base/{z}/{x}/{y}'] }, settings: { ...settings, night } }), glyphs: location.origin + '/fonts/{fontstack}/{range}.pbf' });
    const map = new maplibregl.Map({ container: 'map', style: makeStyle(false), center: [11.350733, 54.54125], zoom: 10, fadeDuration: 0, attributionControl: false });
    installSymbols(map);
    const mapErrors = []; map.on('error', e => mapErrors.push(e.error.message));
    const idle = () => new Promise(resolve => map.once('idle', resolve));
    await idle(); map.getSource('seamarks').setData(data); await idle();
    const ids = layer => map.queryRenderedFeatures({ layers: [layer] }).map(f => f.properties.id);
    const at10 = ids('seamark-icons');
    map.jumpTo({ zoom: 9 }); await idle(); const at9 = ids('seamark-icons');
    map.jumpTo({ center: [11.5341667, 54.5599722], zoom: 11 }); await idle();
    const atReference = map.queryRenderedFeatures(map.project([11.5341667, 54.5599722]), { layers: ['seamark-area-fill'] }).map(f => f.properties.id);
    const boundaries = ids('seamark-area-boundaries');
    map.setLayoutProperty('seamark-area-fill', 'visibility', 'none');
    map.setLayoutProperty('seamark-area-boundaries', 'visibility', 'none'); await idle();
    const hidden = ids('seamark-area-fill');
    map.setStyle(makeStyle(true)); await idle(); map.getSource('seamarks').setData(data); await idle();
    const night = ids('seamark-area-boundaries');
    const color = map.getPaintProperty('seamark-area-boundaries', 'line-color');
    window.testMap = map;
    return { at10, at9, atReference, boundaries, hidden, night, color, mapErrors };
  }, data);
  assert.ok(results.at10.includes('n1424070341'), 'Reference safe-water buoy visible at z10');
  assert.ok(results.at10.includes('nearby'), 'Nearby buoy also visible despite overlap');
  assert.ok(!results.at9.includes('n1424070341'), 'Buoy threshold is respected');
  assert.ok(results.atReference.includes('w156048341'), 'Reference coordinate lies in rendered wind-farm area');
  assert.ok(results.boundaries.includes('w156048341'));
  assert.deepEqual(results.hidden, []);
  assert.ok(results.night.includes('w156048341')); assert.equal(results.color, '#d070b0');
  assert.deepEqual(results.mapErrors, []); assert.deepEqual(errors, []);
  await page.screenshot({ path: '/tmp/aqua-seamarks-test.png' });
  await page.evaluate(() => window.testMap.remove());
  console.log('Aqua seamarks browser: z10 reference buoy, overlapping marks, wind-farm boundary and picking, layer toggle and night mode passed.');
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }

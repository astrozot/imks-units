// A synthetic coast isolates Terrarium byte-boundary filtering from source data.
// Run with AQUA_BROWSER=webkit to exercise the Safari regression.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import '../aqua/depth.js';

const engine = process.env.AQUA_BROWSER || 'chromium';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { browserType = (await import(name))[engine]; break; } catch {}
}
if (!browserType) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const heights = Float32Array.from({ length: 512 * 512 }, (_, i) => i % 512 < 256 ? 1 : -8);
const tile = await AquaDepth.encode(heights, 'depth');
const zeroTile = await AquaDepth.encode(new Float32Array(512 * 512), 'depth');
const shallowTile = await AquaDepth.encode(new Float32Array(512 * 512).fill(-.01), 'depth');
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/') {
    res.setHeader('content-type', 'text/html');
    res.end('<style>body{margin:0}#map{width:512px;height:256px}</style><div id="map"></div><script src="/terra/vendor/maplibre-gl.js"></script>');
    return;
  }
  if (url.pathname.startsWith('/depth/')) {
    res.setHeader('content-type', 'image/png'); res.end(tile); return;
  }
  if (url.pathname.startsWith('/sea-level/') || url.pathname.startsWith('/very-shallow/')) {
    res.setHeader('content-type', 'image/png'); res.end(url.pathname.startsWith('/sea-level/') ? zeroTile : shallowTile); return;
  }
  try {
    const file = path.join(root, url.pathname);
    if (!file.startsWith(root + path.sep)) throw new Error('Outside root');
    res.setHeader('content-type', 'application/javascript'); res.end(await fs.readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await browserType.launch(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {});
  const page = await browser.newPage({ viewport: { width: 512, height: 256 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const { rows, shallows } = await page.evaluate(async () => {
    const { depthColors, PALETTES } = await import('/aqua/style.js');
    const bounds = [8.4375, 44.087585, 8.7890625, 44.339565];
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * 371.5 / 1024))) * 180 / Math.PI;
    const map = new maplibregl.Map({
      container: 'map', center: [(bounds[0] + bounds[2]) / 2, lat], zoom: 16,
      preserveDrawingBuffer: true, attributionControl: false, fadeDuration: 0,
      style: { version: 8, sources: { depth: {
        type: 'raster-dem', tiles: [location.origin + '/depth/{z}/{x}/{y}'],
        encoding: 'terrarium', tileSize: 512, minzoom: 10, maxzoom: 10,
      } }, layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#f4ead0' } },
        { id: 'depth', type: 'color-relief', source: 'depth', paint: { 'color-relief-color': depthColors({ safety: 2.8, night: false }) } },
      ] },
    });
    await new Promise(resolve => map.once('idle', resolve));
    const gl = map.getCanvas().getContext('webgl2');
    const rows = [];
    for (const y of [64, 128, 192]) {
      const pixels = new Uint8Array(512 * 4);
      gl.readPixels(0, y, 512, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      rows.push(Array.from({ length: 512 }, (_, x) => Array.from(pixels.slice(x * 4, x * 4 + 3))));
    }
    const shallows = [];
    // Both exact sea level and tiny negative depths that quantise to zero
    // must remain fully opaque shallow water, at every enlargement and mode.
    for (const kind of ['sea-level', 'very-shallow']) {
      const idle = new Promise(resolve => map.once('idle', resolve));
      map.getSource('depth').setTiles([location.origin + '/' + kind + '/{z}/{x}/{y}']);
      await idle;
      for (const night of [false, true]) for (const zoom of [12, 14, 17]) {
        const idle = new Promise(resolve => map.once('idle', resolve));
        map.setPaintProperty('depth', 'color-relief-color', depthColors({ safety: 2.8, night }));
        map.jumpTo({ zoom });
        await idle;
        const p = new Uint8Array(4);
        gl.readPixels(256, 128, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
        shallows.push({ kind, night, zoom, rgb: [...p.slice(0, 3)], expected: PALETTES[night ? 'night' : 'day'].shoal2 });
      }
    }
    map.remove();
    return { rows, shallows };
  });
  assert.deepEqual(errors, []);
  for (const row of rows) {
    const land = row.map(([r, , b]) => r > 230 && b < 220);
    assert.equal(land[0], true, 'Land side must show the background');
    assert.equal(land.at(-1), false, 'Sea side must show depth shading');
    let crossings = 0;
    for (let x = 1; x < land.length; x++) if (land[x] !== land[x - 1]) crossings++;
    assert.equal(crossings, 1, 'A single coast must not produce repeated land/sea stripes');
    let changes = 0;
    for (let x = 1; x < row.length; x++) if (row[x].some((v, k) => Math.abs(v - row[x - 1][k]) > 5)) changes++;
    assert.ok(changes <= 10, `Depth bands must stay smooth across zero (${changes} sharp color changes)`);
  }
  for (const sample of shallows) {
    const expected = [1, 3, 5].map(i => parseInt(sample.expected.slice(i, i + 2), 16));
    assert.ok(sample.rgb.every((v, k) => Math.abs(v - expected[k]) <= 2), `${sample.kind}, night=${sample.night}, zoom=${sample.zoom}: zero-depth water must not turn pale (${sample.rgb})`);
  }
  console.log(`Aqua depth shading (${engine}): clean Terrarium interpolation; sea-level and quantised shallow water stay blue across zooms in both modes.`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}

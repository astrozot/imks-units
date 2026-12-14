// An atoll with no usable DEM data must retain its open lagoon. Synthetic
// water rings also include a tile frame, which must not become a shoal.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { layer } from './terra-fixtures.mjs';
import '../aqua/land.js';
import '../aqua/depth.js';

const frame = [[-8, -8], [4104, -8], [4104, 4104], [-8, 4104]];
const circle = radius => Array.from({ length: 96 }, (_, i) => [
  Math.round(2048 + radius * Math.cos(i * 2 * Math.PI / 96)),
  Math.round(2048 + radius * Math.sin(i * 2 * Math.PI / 96)),
]);
const outer = circle(900).reverse(), lagoon = circle(600);
assert.deepEqual(AquaLand.coastLines([frame], 4096), [], 'Clipped ocean tile edges are not coasts');
assert.deepEqual(AquaLand.coastLines([[[0, 0], [4096, 0], [4096, 4096], [0, 4096]]], 4096), []);
const shores = AquaLand.coastLines([frame, outer, lagoon], 4096);
assert.equal(shores.length, 2, 'The atoll retains distinct outer and lagoon shores');
assert.deepEqual(shores.map(line => line.length), [97, 97]);
const vector = AquaLand.addLand(layer('water', [frame, outer, lagoon].map(ring => [3, ring, {}])));
const small = AquaLand.addLand(layer('water', [frame, circle(200).reverse(), circle(100)].map(ring => [3, ring, {}])));
const coast = AquaLand.addLand(layer('water', [[3, [[1024, -8], [4104, -8], [4104, 4104], [1024, 4104]], {}]]));
const unknown = await AquaDepth.encode(new Float32Array(512 * 512).fill(1), 'depth');
const marine = await AquaDepth.encode(new Float32Array(512 * 512).fill(-8), 'depth');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const engine = process.env.AQUA_BROWSER || 'chromium';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { browserType = (await import(name))[engine]; break; } catch {}
}
if (!browserType) throw new Error('Playwright is required.');
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/') {
    res.setHeader('content-type', 'text/html');
    res.end('<style>body{margin:0}#map{width:1024px;height:768px}</style><div id="map"></div><script src="/terra/vendor/maplibre-gl.js"></script>');
    return;
  }
  if (url.pathname.startsWith('/base/')) { res.setHeader('content-type', 'application/x-protobuf'); res.end(vector); return; }
  if (url.pathname.startsWith('/small/')) { res.setHeader('content-type', 'application/x-protobuf'); res.end(small); return; }
  if (url.pathname.startsWith('/coast/')) { res.setHeader('content-type', 'application/x-protobuf'); res.end(coast); return; }
  if (url.pathname.startsWith('/depth/') || url.pathname.startsWith('/marine/')) {
    res.setHeader('content-type', 'image/png'); res.end(url.pathname.startsWith('/marine/') ? marine : unknown); return;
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
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const samples = await page.evaluate(async () => {
    const { mapStyle, PALETTES } = await import('/aqua/style.js');
    const settings = { safety: 2.8, depthShading: true, contours: false, seabed: false, seamarks: false };
    const makeStyle = (night = false, known = false, small = false) => mapStyle({
      vector: { type: 'vector', tiles: [location.origin + (small === 'coast' ? '/coast/' : small ? '/small/' : '/base/') + '{z}/{x}/{y}'], maxzoom: 14 },
      depth: { type: 'raster-dem', tiles: [location.origin + (known ? '/marine/' : '/depth/') + '{z}/{x}/{y}'], encoding: 'terrarium', tileSize: 512, minzoom: 10, maxzoom: 10 },
      settings: { ...settings, night },
    });
    const map = new maplibregl.Map({
      container: 'map', center: [(8578.5 / 16384) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * 5938.5 / 16384))) * 180 / Math.PI],
      zoom: 15, pixelRatio: 1, preserveDrawingBuffer: true, attributionControl: false, fadeDuration: 0, style: makeStyle(),
    });
    const idle = () => new Promise(resolve => map.once('idle', resolve));
    await idle();
    const pixel = dx => {
      const gl = map.getCanvas().getContext('webgl2'), p = new Uint8Array(4);
      gl.readPixels(512 + dx, 384, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
      return [...p.slice(0, 3)];
    };
    const sample = () => ({ center: pixel(0), lagoonShore: pixel(110), land: pixel(187), oceanShore: pixel(265), ocean: pixel(450) });
    const day = sample();
    map.setStyle(makeStyle(true)); await idle(); const night = sample();
    map.setStyle(makeStyle(false, false, true)); await idle();
    const small = { center: pixel(0), lagoonShore: pixel(20), land: pixel(37) };
    map.setStyle(makeStyle(false, false, 'coast')); await idle();
    const strip = pixel(-106); // 150 px seaward: beyond the old 96 px band.
    map.setStyle(makeStyle(false, true)); await idle(); const known = sample();
    map.remove();
    return { day, night, small, strip, known, palettes: PALETTES };
  });
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const near = (actual, expected, message) => assert.ok(actual.every((v, k) => Math.abs(v - expected[k]) <= 2), `${message}: ${actual} vs ${expected}`);
  for (const mode of ['day', 'night']) {
    const s = samples[mode], p = samples.palettes[mode];
    near(s.center, rgb(p.sea), `${mode}: lagoon remains open`);
    near(s.lagoonShore, rgb(p.shoal2), `${mode}: shallow ring follows lagoon shore`);
    near(s.land, rgb(p.land), `${mode}: atoll land remains a ring`);
    near(s.oceanShore, rgb(p.shoal2), `${mode}: outer shallow ring`);
    near(s.ocean, rgb(p.sea), `${mode}: distant water remains unfilled`);
  }
  near(samples.known.lagoonShore, rgb(samples.palettes.day.mid2), 'Known lagoon depth overrides inferred fill');
  near(samples.known.oceanShore, rgb(samples.palettes.day.mid2), 'Known sea depth overrides inferred fill');
  near(samples.small.center, rgb(samples.palettes.day.sea), 'Even a small lagoon retains an open centre');
  near(samples.small.lagoonShore, rgb(samples.palettes.day.shoal2), 'Small lagoon has a narrow shallow ring');
  near(samples.small.land, rgb(samples.palettes.day.land), 'Small atoll keeps its land ring');
  near(samples.strip, rgb(samples.palettes.day.shoal2), 'Coastal raster/interpolation fringe does not leave a pale strip beyond the fill');
  assert.deepEqual(errors, []);
  console.log(`Aqua coastal fill (${engine}): atoll/lagoon rings, open water, tile edges, night mode and marine-depth precedence passed.`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}

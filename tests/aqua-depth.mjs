import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { inflateSync } from 'node:zlib';
import { APP_SHELL_VERSION, DEPTH_REVISION } from '../aqua/config.js';
import '../aqua/depth.js';

const box = AquaDepth.tileBounds(10, 544, 325), req = { box };
const sampled = values => AquaDepth.resample({ width: 2, height: 2, data: Float32Array.from(values) }, req, 10, 544, 325);
const mixed = sampled([0, -.2, 0, -.4]);
assert.ok(mixed.every(h => h <= 0 && h >= -.4), 'Sea-level samples must interpolate with shallow water, without holes or copied corners');
assert.ok(mixed.some(h => h > -.1 && h < 0), 'Interpolation must retain the transition to zero');
assert.ok(sampled([0, 0, 0, 0]).every(h => h === 0));
assert.ok(AquaDepth.contourValue(0) === 0, 'Sea level is contour zero, not land');
assert.equal(AquaDepth.contourValue(1), 1);

// Small, uncompressed float TIFF returned by the mock coverage service.
function tiff(values) {
  const tags = [[256, 2], [257, 2], [258, 32], [259, 1], [273, 8 + 2 + 7 * 12 + 4], [278, 2], [339, 3]];
  const bytes = new ArrayBuffer(8 + 2 + tags.length * 12 + 4 + 16), v = new DataView(bytes);
  v.setUint16(0, 0x4949); v.setUint16(2, 42, true); v.setUint32(4, 8, true); v.setUint16(8, tags.length, true);
  for (const [i, [tag, value]] of tags.entries()) {
    const at = 10 + i * 12;
    v.setUint16(at, tag, true); v.setUint16(at + 2, 4, true); v.setUint32(at + 4, 1, true); v.setUint32(at + 8, value, true);
  }
  values.forEach((value, i) => v.setFloat32(bytes.byteLength - 16 + i * 4, value, true));
  return bytes;
}
const fetchGrid = values => async () => new Response(tiff(values));
assert.equal(await AquaDepth.heights(10, 544, 325, fetchGrid([0, 0, 0, 0])), null, 'Entirely empty WCS responses remain unavailable');
assert.ok((await AquaDepth.heights(10, 544, 325, fetchGrid([0, -.2, 0, -.4]))).every(h => h <= 0 && h >= -.4));

// Tiny negative depths quantise to zero. They must survive encoding without
// being converted to land or an arbitrary invented minimum depth.
const elevations = new Float32Array(512 * 512);
elevations.set([0, -.01, -.125, 1]);
const png = await AquaDepth.encode(elevations, 'depth');
const idat = []; let at = 8;
while (at < png.length) {
  const n = new DataView(png.buffer, png.byteOffset + at, 4).getUint32(0);
  if (new TextDecoder().decode(png.subarray(at + 4, at + 8)) === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + n));
  at += n + 12;
}
const raw = inflateSync(Buffer.concat(idat));
assert.equal(raw[1] * 256 + raw[2] + raw[3] / 256 - 32768, 0);
assert.equal(raw[4] * 256 + raw[5] + raw[6] / 256 - 32768, 0);

// Execute the actual worker cache path: old saved/browsed images must not
// mask regenerated tiles, and corrected saved areas must keep working offline.
const cacheStores = new Map(), pending = [];
const cache = name => {
  if (!cacheStores.has(name)) cacheStores.set(name, new Map());
  const store = cacheStores.get(name);
  return { match: async key => store.get(key)?.clone(), put: async (key, response) => store.set(key, response.clone()), keys: async () => [...store.keys()], delete: async key => store.delete(key) };
};
let generated = 0;
const self = { registration: { scope: 'https://test.invalid/aqua/' }, navigator: { onLine: true }, addEventListener() {} };
const context = vm.createContext({ self, URL, Response, Blob, DecompressionStream, fetch, console,
  importScripts() {}, caches: { open: async name => cache(name) },
  AquaDepth: { ...AquaDepth, heights: async () => { generated++; return new Float32Array(512 * 512); } },
});
const sw = await fs.readFile(new URL('../aqua/sw.js', import.meta.url), 'utf8');
assert.ok(sw.includes(`const VERSION = '${APP_SHELL_VERSION}'`));
assert.equal(DEPTH_REVISION, AquaDepth.REVISION);
vm.runInContext(sw + '\nthis.testDepthTile = depthTile;', context);
const key = 'https://test.invalid/aqua/tiles/auto/depth/10/544/325';
await cache('aqua-saved').put(key, new Response('legacy saved image'));
await cache('aqua-browse-depth').put(key, new Response('legacy browsed image'));
const event = { waitUntil: p => pending.push(p) };
let response = await context.testDepthTile(event, 'depth', 10, 544, 325, key);
assert.equal(response.headers.get('X-Aqua-Depth'), DEPTH_REVISION);
assert.equal(generated, 1);
await Promise.all(pending.splice(0));
assert.equal((await cache('aqua-saved').match(key)).headers.get('X-Aqua-Depth'), DEPTH_REVISION);
self.navigator.onLine = false;
await cache('aqua-saved').put(key, new Response('legacy saved image'));
response = await context.testDepthTile(event, 'depth', 10, 544, 325, key);
assert.equal(response.status, 200); assert.equal(generated, 1);
await Promise.all(pending.splice(0));
assert.equal((await cache('aqua-saved').match(key)).headers.get('X-Aqua-Depth'), DEPTH_REVISION, 'A revised browsed tile also upgrades its saved copy');
await cache('aqua-saved').put(key, new Response('legacy saved image'));
await cache('aqua-browse-depth').put(key, new Response('legacy browsed image'));
response = await context.testDepthTile(event, 'depth', 10, 544, 325, key);
assert.equal(response.status, 404, 'Offline legacy images must not restore the artifacts');
console.log('Aqua depth: sea-level interpolation, empty coverage, contour zero and saved/browse cache migration passed.');

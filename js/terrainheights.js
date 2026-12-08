// Decoded elevation tiles (decodeTerrainPixels: 16-bit heights, scale, offset)
// kept in Cache Storage. Decoding is mostly the browser's WebP decoder plus a
// canvas readback: ~0.9 s for a panorama's 144 tiles in Safari, against ~30 ms
// to read the 75 MB of raw heights back. Compressed heights (deltas + deflate)
// halved the size but took ~0.35 s to read and ~3 s to write.
// Entries are keyed by a hash of the encoded tile, so they match whatever
// copy was used (network, Terra's map tiles, a saved area) and a re-downloaded
// tile never meets stale heights. The heights of the last KEEP builds stay.
import { decodeTerrainPixels } from './terrainmodel.js';

const CACHE = 'imks-data-terrain-heights', INDEX = 'https://imks.invalid/terrain-height-builds', KEEP = 2;
// Part of every key: change it whenever decodeTerrainPixels changes its output.
export const HEIGHTS_FORMAT = 1;
const hex = buffer => Array.from(new Uint8Array(buffer), n => n.toString(16).padStart(2, '0')).join('');

// WebKit: a cache first created inside a worker stays invisible to every other
// context, other workers included (its entries vanished between builds). The
// page opens the shared terrain caches before it starts a build.
export async function openTerrainCaches(cacheStorage = globalThis.caches) {
  try { await Promise.all([CACHE, 'imks-data-terrain-tiles'].map(name => cacheStorage?.open(name))); } catch { /* storage unavailable */ }
}

export function terrainHeights({ cacheStorage = globalThis.caches } = {}) {
  let opened = null, canvas = null, context = null;
  const open = () => opened ??= (async () => { try { return cacheStorage ? await cacheStorage.open(CACHE) : null; } catch { return null; } })();
  const stats = { cached: 0, decoded: 0, decodeMs: 0, readMs: 0, writeMs: 0 }, keys = [];
  async function decodeImage(bytes) {
    const t = performance.now();
    if (!canvas) { canvas = new OffscreenCanvas(512, 512); context = canvas.getContext('2d', { willReadFrequently: true }); context.globalCompositeOperation = 'copy'; }
    const bitmap = await createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    if (bitmap.width !== 512 || bitmap.height !== 512) { bitmap.close(); throw new Error('Unexpected tile dimensions'); }
    context.drawImage(bitmap, 0, 0); bitmap.close();
    const tile = decodeTerrainPixels(context.getImageData(0, 0, 512, 512).data, 512);
    stats.decoded++; stats.decodeMs += performance.now() - t;
    return tile;
  }
  // Encoded tile bytes → { size, h, scale, offset, noData }. Writes are
  // awaited: a helper worker is terminated as soon as it replies.
  async function decode(bytes) {
    const cache = await open();
    if (!cache) return decodeImage(bytes);
    let key;
    try { key = `https://imks.invalid/terrain-heights/${HEIGHTS_FORMAT}/${hex(await crypto.subtle.digest('SHA-256', bytes))}`; }
    catch { return decodeImage(bytes); }
    keys.push(key);
    let t = performance.now();
    try {
      const hit = await cache.match(key);
      if (hit) {
        const scale = Number(hit.headers.get('x-scale')), offset = Number(hit.headers.get('x-offset')), h = new Uint16Array(await hit.arrayBuffer());
        if (h.length === 512 * 512 && Number.isFinite(scale) && Number.isFinite(offset)) { stats.cached++; stats.readMs += performance.now() - t; return { size: 512, h, scale, offset, noData: 65535 }; }
      }
    } catch { /* unreadable: decode again */ }
    const tile = await decodeImage(bytes);
    t = performance.now();
    // String(number) round-trips exactly, so cached tiles sample identically.
    try { await cache.put(key, new Response(tile.h, { headers: { 'content-type': 'application/octet-stream', 'x-scale': String(tile.scale), 'x-offset': String(tile.offset) } })); } catch { /* full: still usable */ }
    stats.writeMs += performance.now() - t;
    return tile;
  }
  return { decode, stats, keys };
}

// After a successful build: remember the heights it read, drop older ones.
export async function commitTerrainHeights(keys, { cacheStorage = globalThis.caches } = {}) {
  let cache;
  try { cache = cacheStorage && await cacheStorage.open(CACHE); } catch { return; }
  if (!cache) return;
  try {
    let builds = [];
    try { builds = (await (await cache.match(INDEX))?.json()) || []; } catch { builds = []; }
    builds = [...builds.filter(Array.isArray), [...new Set(keys)]].slice(-KEEP);
    await cache.put(INDEX, new Response(JSON.stringify(builds), { headers: { 'content-type': 'application/json' } }));
    const keep = new Set(builds.flat());
    for (const request of await cache.keys()) if (request.url !== INDEX && !keep.has(request.url)) await cache.delete(request);
  } catch { /* pruning is best effort */ }
}

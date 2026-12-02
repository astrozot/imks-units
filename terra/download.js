import { TILE_RELAY } from './config.js';
import { saveTileRegion } from './storage.js';

export const MAX_BASE_TILES = 3000, MAX_BASE_BYTES = 50_000_000, MAX_VECTOR_TILE = 2_000_000;
export const tileCacheName = id => `terra-region-${id}`;
const tileXY = (lon, lat, z) => [(lon + 180) / 360 * 2 ** z, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z];
export function areaBounds([lon, lat], radiusKm) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 80 || ![5, 10, 20, 40].includes(radiusKm)) throw new Error('Choose a map center within 80° latitude and a supported area size.');
  const dy = radiusKm / 111.195, dx = dy / Math.cos(lat * Math.PI / 180);
  if (lon - dx < -180 || lon + dx > 180 || Math.abs(lat) + dy > 80) throw new Error('Choose an area away from the poles and the date line.');
  return [lon - dx, lat - dy, lon + dx, lat + dy];
}
export function tileJobs(bounds, minzoom, maxzoom, padding = 0) {
  const jobs = [];
  for (let z = minzoom; z <= maxzoom; z++) {
    const n = 2 ** z, [west, south] = tileXY(bounds[0], bounds[1], z), [east, north] = tileXY(bounds[2], bounds[3], z);
    const seen = new Set();
    for (let y = Math.max(0, Math.floor(north) - padding); y <= Math.min(n - 1, Math.floor(south) + padding); y++) {
      for (let x = Math.floor(west) - padding; x <= Math.floor(east) + padding; x++) {
        const wrapped = (x % n + n) % n, key = `${z}/${wrapped}/${y}`;
        if (!seen.has(key)) { seen.add(key); jobs.push({ z, x: wrapped, y, key }); }
      }
    }
    if (jobs.length > 20000) throw new Error('This area needs too many tiles. Choose a smaller area.');
  }
  return jobs;
}
export function downloadPlan(bounds) {
  if (bounds.length !== 4 || !bounds.every(Number.isFinite) || bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) throw new Error('Invalid download bounds.');
  const base = tileJobs(bounds, 0, 14);
  if (base.length > MAX_BASE_TILES) throw new Error(`This area needs ${base.length.toLocaleString()} map tiles; the limit is 3,000. Choose a smaller area.`);
  const dem = tileJobs(bounds, 0, 12, 1);
  return { base, dem, total: base.length + dem.length };
}
export const tileURL = (id, kind, key) => new URL(`tiles/${id}/${kind}/${key}`, import.meta.url).href;
const hash = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), v => v.toString(16).padStart(2, '0')).join('');
export async function verifyRegion(region, { signal, progress = () => {} } = {}) {
  const cache = await caches.open(tileCacheName(region.id)); let done = 0;
  for (const tile of region.inventory) {
    signal?.throwIfAborted();
    const response = await cache.match(tileURL(region.id, tile.kind, tile.key));
    if (!response) throw new Error(`Offline tile is missing: ${tile.kind} ${tile.key}. Download this area again.`);
    const data = await response.arrayBuffer();
    if (data.byteLength !== tile.bytes || await hash(data) !== tile.sha256) throw new Error('An offline tile failed verification. Download this area again.');
    progress(`Checking saved tiles… ${++done}/${region.inventory.length}`);
  }
  return true;
}
export async function fetchTile(url, signal) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted();
    const request = new AbortController(), abort = () => request.abort(signal.reason);
    const timer = setTimeout(() => request.abort(new DOMException('Tile request timed out. Check the connection and try again.', 'TimeoutError')), 30000);
    signal.addEventListener('abort', abort, { once: true });
    try {
      const response = await fetch(url, { signal: request.signal });
      if (response.ok) {
        const reader = response.body?.getReader(), parts = []; let size = 0;
        if (reader) for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength;
          if (size > MAX_VECTOR_TILE) { await reader.cancel(); throw Object.assign(new Error('A source tile exceeds the download size limit.'), { status: 413 }); }
          parts.push(value);
        }
        const headers = new Headers(response.headers); headers.delete('Content-Encoding'); headers.delete('Content-Length');
        return new Response(response.status === 204 ? null : new Blob(parts), { status: response.status, headers });
      }
      await response.body?.cancel();
      const error = Object.assign(new Error(`Tile download failed (HTTP ${response.status}).`), { status: response.status });
      throw error;
    } catch (error) {
      signal.throwIfAborted(); last = error;
      if (error.status && error.status !== 429 && error.status < 500) throw error;
      if (attempt < 2) await new Promise((resolve, reject) => {
        const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason); };
        const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 500 * 2 ** attempt);
        signal.addEventListener('abort', abort, { once: true });
      });
    } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
  }
  throw last;
}
export function validateVectorTile(bytes) {
  // An empty MVT is valid. Every non-empty top-level field is a layer message.
  let offset = 0;
  const value = () => { let n = 0, scale = 1; for (let k = 0; k < 8; k++) { if (offset >= bytes.length) throw new Error('Incomplete vector tile'); const b = bytes[offset++]; n += (b & 127) * scale; if (!(b & 128)) return n; scale *= 128; } throw new Error('Invalid vector tile'); };
  while (offset < bytes.length) { if (value() !== 26) throw new Error('The map source returned an invalid vector tile.'); const size = value(); if (size < 1 || offset + size > bytes.length) throw new Error('Incomplete vector tile'); offset += size; }
}
export async function downloadArea({ name, bounds, signal, progress = () => {}, relay = TILE_RELAY, beforeCommit = async () => {} }) {
  const plan = downloadPlan(bounds), id = crypto.randomUUID(), cache = await caches.open(tileCacheName(id));
  const controller = new AbortController(), abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const workSignal = controller.signal;
  let done = 0, bytes = 0, baseBytes = 0, reserved = 0, index = 0;
  const inventory = [];
  try {
    signal.throwIfAborted();
    progress('Reading the map tile catalogue…');
    const metadata = await (await fetchTile(`${relay}/tilejson`, workSignal)).json();
    const template = metadata.tiles?.[0], version = template && /^https:\/\/tiles\.openfreemap\.org\/planet\/([a-zA-Z0-9_]+)\//.exec(template)?.[1];
    if (!version) throw new Error('The map source returned an unsupported tile catalogue.');
    await navigator.storage?.persist?.();
    progress(`Downloading tiles… 0/${plan.total}`, 0);
    // At most four requests, including elevation requests. Reserve a full
    // maximum-size vector response before dispatching to stay below 50 MB.
    const jobs = [...plan.base.map(tile => ({ ...tile, kind: 'base' })), ...plan.dem.map(tile => ({ ...tile, kind: 'dem' }))];
    const results = await Promise.allSettled(Array.from({ length: 4 }, async () => {
      while (index < jobs.length) {
        workSignal.throwIfAborted();
        const tile = jobs[index++];
        if (tile.kind === 'base') {
          if (baseBytes + reserved + MAX_VECTOR_TILE > MAX_BASE_BYTES) { controller.abort(new Error('The map approaches its 50 MB download limit. Choose a smaller area.')); throw workSignal.reason; }
          reserved += MAX_VECTOR_TILE;
        }
        try {
          const url = tile.kind === 'base' ? `${relay}/tiles/${version}/${tile.key}.pbf` : `https://tiles.mapterhorn.com/${tile.key}.webp`;
          const response = await fetchTile(url, workSignal), data = await response.arrayBuffer();
          workSignal.throwIfAborted();
          if (tile.kind === 'base') {
            if (data.byteLength > MAX_VECTOR_TILE) throw new Error('A vector tile exceeds the download limit. Choose a different area.');
            validateVectorTile(new Uint8Array(data)); baseBytes += data.byteLength;
          } else {
            const bitmap = await createImageBitmap(new Blob([data]));
            const valid = bitmap.width === 512 && bitmap.height === 512; bitmap.close();
            if (!valid) throw new Error('An elevation tile has invalid dimensions.');
          }
          bytes += data.byteLength;
          await cache.put(tileURL(id, tile.kind, tile.key), new Response(data, { headers: { 'Content-Type': tile.kind === 'base' ? 'application/x-protobuf' : 'image/webp' } }));
          inventory.push({ kind: tile.kind, key: tile.key, bytes: data.byteLength, sha256: await hash(data) });
          progress(`Downloading tiles… ${++done}/${plan.total} · ${(bytes / 1e6).toFixed(1)} MB`, done / plan.total * .9);
        } catch (error) { controller.abort(error); throw error; }
        finally { if (tile.kind === 'base') reserved -= MAX_VECTOR_TILE; }
      }
    }));
    const failure = results.find(r => r.status === 'rejected');
    if (failure) throw controller.signal.reason || failure.reason;
    signal.throwIfAborted();
    const region = { id, type: 'tiles', name, created: Date.now(), bytes, bounds, demBounds: [-180, -85.0511287, 180, 85.0511287], baseMinZoom: 0, baseMaxZoom: 14, demMinZoom: 0, demMaxZoom: 12, inventory, sourceVersion: version, attribution: 'OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors; Mapterhorn elevations' };
    await verifyRegion(region, { signal, progress });
    await beforeCommit(region);
    signal.throwIfAborted();
    await saveTileRegion(region);
    return region;
  } catch (error) { await caches.delete(tileCacheName(id)); throw error; }
  finally { signal.removeEventListener('abort', abort); }
}

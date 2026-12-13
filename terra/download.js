import { fetchTile } from './fetch.js';
export { fetchTile } from './fetch.js';
import { TILE_RELAY } from './config.js';
import { saveTileRegion } from './storage.js';
import { downloadWalkingTerrain } from './terrain-region.js';
import { verifyTerrainPackage, terrainCacheName, sourceHash as hash } from './terrain-source.js';
import { savedKey, sharedTiles, savedWriter, holdingStore, sweepSavedTiles } from './saved-tiles.js';
import './aerial-coverage.js';
import './aerial.js';
import './trails.js';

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
// Aerial photos for offline use: national orthophotos only (Esri's terms do
// not allow storing its imagery), from z8 to the deepest zoom up to 16
// (about 2 m per pixel) that stays within the tile budget.
export const MAX_AERIAL_TILES = 4000, MAX_AERIAL_ZOOM = 16, MAX_AERIAL_TILE = 1_000_000, AERIAL_TILE_BYTES = 20_000;
export function aerialPlan(bounds) {
  const { pick, nationalIn, MIN_ZOOM } = globalThis.TerraAerial;
  if (!nationalIn(bounds).length) return { jobs: [], maxzoom: null, sources: [] };
  let jobs = [], maxzoom = null;
  for (let z = MIN_ZOOM; z <= MAX_AERIAL_ZOOM; z++) {
    const level = tileJobs(bounds, z, z).filter(t => pick(t.z, t.x, t.y).offline);
    if (jobs.length + level.length > MAX_AERIAL_TILES) break;
    jobs = jobs.concat(level); if (level.length) maxzoom = z;
  }
  const sources = [...new Set(jobs.map(t => pick(t.z, t.x, t.y).name))];
  return { jobs, maxzoom, sources };
}
// Trail cells (signed routes, difficulty) and hut files for the area: a few small
// files. Optional like the layers themselves: a file outside the built area, or
// one that cannot be fetched, is left out and the area saves without it.
async function downloadTrailCells(bounds, file, signal) {
  const { cellsFor, cellUrl, parseCell, MAX_CELL_BYTES, hutsUrl, parseHuts, MAX_HUT_BYTES } = globalThis.TerraTrails;
  const kinds = [['trails', cellUrl, parseCell, MAX_CELL_BYTES], ['huts', hutsUrl, parseHuts, MAX_HUT_BYTES]];
  for (const cell of cellsFor(bounds)) for (const [kind, url, parse, maxBytes] of kinds) {
    signal.throwIfAborted();
    try {
      if (await file.reuse(kind, cell.key)) continue;
      const response = await fetchTile(url(cell.x, cell.y), signal, { allowMissing: true, maxBytes });
      if (!response.ok) continue;
      const data = await response.arrayBuffer();
      await parse(data);
      await file.put(kind, cell.key, data, 'application/octet-stream');
    } catch (error) { signal.throwIfAborted(); }
  }
}
// Areas saved before the shared cache (see saved-tiles.js) keep one cache each
// until they are moved; these name it and its files.
export const tileURL = (id, kind, key) => new URL(`tiles/${id}/${kind}/${key}`, import.meta.url).href;
// `only` limits the check to some files (those a download just wrote).
export async function verifyRegion(region, { signal, progress = () => {}, only = null } = {}) {
  const shared = region.store === 'shared', cache = shared ? await sharedTiles() : await caches.open(tileCacheName(region.id)), tiles = only ? region.inventory.filter(t => only.has(t)) : region.inventory; let done = 0;
  for (const tile of tiles) {
    signal?.throwIfAborted();
    const response = await cache.match(shared ? savedKey(tile.kind, tile.key, region.sourceVersion) : tileURL(region.id, tile.kind, tile.key));
    if (!response) throw new Error(`Offline tile is missing: ${tile.kind} ${tile.key}. Download this area again.`);
    const data = await response.arrayBuffer();
    if (data.byteLength !== tile.bytes || await hash(data) !== tile.sha256) throw new Error('An offline tile failed verification. Download this area again.');
    progress(`Checking saved tiles… ${++done}/${tiles.length}`);
  }
  if (region.terrain) await verifyTerrainPackage(region.terrain, { signal, progress });
  return true;
}
export function validateVectorTile(bytes) {
  // An empty MVT is valid. Every non-empty top-level field is a layer message.
  let offset = 0;
  const value = () => { let n = 0, scale = 1; for (let k = 0; k < 8; k++) { if (offset >= bytes.length) throw new Error('Incomplete vector tile'); const b = bytes[offset++]; n += (b & 127) * scale; if (!(b & 128)) return n; scale *= 128; } throw new Error('Invalid vector tile'); };
  while (offset < bytes.length) { if (value() !== 26) throw new Error('The map source returned an invalid vector tile.'); const size = value(); if (size < 1 || offset + size > bytes.length) throw new Error('Incomplete vector tile'); offset += size; }
}
// Files another saved area already holds are reused without a request, so
// overlapping or neighbouring areas download (and store) only what is new.
// The store lock is held until the area is committed; afterwards, files no
// saved area lists (a failed or cancelled download) are swept away.
export async function downloadArea(options) {
  try { return await holdingStore(() => saveArea(options)); }
  finally { await sweepSavedTiles().catch(() => {}); }
}
async function saveArea({ name, bounds, signal, progress = () => {}, relay = TILE_RELAY, beforeCommit = async () => {}, walking = false, aerial = false }) {
  const plan = downloadPlan(bounds), photos = aerial ? aerialPlan(bounds) : { jobs: [], maxzoom: null }, id = crypto.randomUUID(), writer = savedWriter(await sharedTiles());
  const controller = new AbortController(), abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const workSignal = controller.signal;
  let done = 0, fetched = 0, reused = 0, baseBytes = 0, reserved = 0, index = 0, aerialBytes = 0, aerialTiles = 0, version;
  const total = plan.total + photos.jobs.length;
  // Written files are read back before committing; reused ones were checked when reused.
  const inventory = [], fresh = new Set();
  const file = {
    async reuse(kind, key) {
      const kept = await writer.reuse(savedKey(kind, key, version)); if (!kept) return null;
      const entry = { kind, key, bytes: kept.bytes, sha256: kept.sha256 }; inventory.push(entry); reused++; return entry;
    },
    async put(kind, key, data, type) {
      const kept = await writer.put(savedKey(kind, key, version), data, { 'Content-Type': type });
      const entry = { kind, key, bytes: kept.bytes, sha256: kept.sha256 }; inventory.push(entry); fresh.add(entry); fetched += kept.bytes; return entry;
    },
  };
  const step = () => progress(`Downloading tiles… ${++done}/${total} · ${(fetched / 1e6).toFixed(1)} MB${reused ? ` · ${reused.toLocaleString()} already saved` : ''}`, done / total * .9);
  let terrain;
  try {
    signal.throwIfAborted();
    progress('Reading the map tile catalogue…');
    const metadata = await (await fetchTile(`${relay}/tilejson`, workSignal)).json();
    const template = metadata.tiles?.[0];
    version = template && /^https:\/\/tiles\.openfreemap\.org\/planet\/([a-zA-Z0-9_]+)\//.exec(template)?.[1];
    if (!version) throw new Error('The map source returned an unsupported tile catalogue.');
    await navigator.storage?.persist?.();
    progress(`Downloading tiles… 0/${total}`, 0);
    // At most four requests, including elevation requests. Reserve a full
    // maximum-size vector response before dispatching to stay below 50 MB.
    const jobs = [...plan.base.map(tile => ({ ...tile, kind: 'base' })), ...plan.dem.map(tile => ({ ...tile, kind: 'dem' })), ...photos.jobs.map(tile => ({ ...tile, kind: 'aerial' }))];
    const results = await Promise.allSettled(Array.from({ length: 4 }, async () => {
      while (index < jobs.length) {
        workSignal.throwIfAborted();
        const tile = jobs[index++];
        let reserving = false;
        try {
          if (await file.reuse(tile.kind, tile.key)) { step(); continue; }
          if (tile.kind === 'base') {
            if (baseBytes + reserved + MAX_VECTOR_TILE > MAX_BASE_BYTES) { controller.abort(new Error('The map approaches its 50 MB download limit. Choose a smaller area.')); throw workSignal.reason; }
            reserved += MAX_VECTOR_TILE; reserving = true;
          }
          if (tile.kind === 'aerial') {
            // A missing national tile is skipped: online, the map shows Esri there.
            const get = async url => {
              const response = await fetchTile(url, workSignal, { allowMissing: true, maxBytes: MAX_AERIAL_TILE })
                .catch(error => { if (error.status >= 400 && error.status < 500 && error.status !== 429) return null; throw error; });
              return response?.ok ? { data: new Uint8Array(await response.arrayBuffer()), type: response.headers.get('Content-Type') } : null;
            };
            const { TerraAerial } = globalThis, image = await TerraAerial.loadTile(TerraAerial.pick(tile.z, tile.x, tile.y), tile.z, tile.x, tile.y, get);
            workSignal.throwIfAborted();
            if (image) { await file.put('aerial', tile.key, image.data, image.type); aerialTiles++; aerialBytes += image.data.byteLength; }
            step();
            continue;
          }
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
          await file.put(tile.kind, tile.key, data, tile.kind === 'base' ? 'application/x-protobuf' : 'image/webp');
          step();
        } catch (error) { controller.abort(error); throw error; }
        finally { if (reserving) reserved -= MAX_VECTOR_TILE; }
      }
    }));
    const failure = results.find(r => r.status === 'rejected');
    if (failure) throw controller.signal.reason || failure.reason;
    signal.throwIfAborted();
    progress('Downloading trail details…', .9);
    await downloadTrailCells(bounds, file, workSignal);
    const trailCells = inventory.filter(entry => entry.kind === 'trails'), hutCells = inventory.filter(entry => entry.kind === 'huts');
    // Aerial totals count reused photos too.
    for (const entry of inventory) if (entry.kind === 'aerial' && !fresh.has(entry)) { aerialTiles++; aerialBytes += entry.bytes; }
    const bytes = inventory.reduce((sum, entry) => sum + entry.bytes, 0);
    const region = { id, type: 'tiles', store: 'shared', name, created: Date.now(), bytes, bounds, demBounds: [-180, -85.0511287, 180, 85.0511287], baseMinZoom: 0, baseMaxZoom: 14, demMinZoom: 0, demMaxZoom: 12, inventory, sourceVersion: version, attribution: 'OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors; Mapterhorn elevations' };
    if (trailCells.length) Object.assign(region, { trailCells: trailCells.map(cell => cell.key), trailBytes: trailCells.reduce((sum, cell) => sum + cell.bytes, 0) });
    if (hutCells.length) Object.assign(region, { hutCells: hutCells.map(cell => cell.key) });
    if (aerialTiles) Object.assign(region, { aerialMaxZoom: photos.maxzoom, aerialTiles, aerialBytes, aerialSources: photos.sources });
    await verifyRegion(region, { signal, progress, only: fresh });
    if (walking) {
      // One user-started download: the panoramas' water outlines share
      // OpenFreeMap's limits with the map.
      terrain = await downloadWalkingTerrain({ bounds, signal, progress, relay, osmBudget: { tiles: MAX_BASE_TILES - plan.base.length, bytes: MAX_BASE_BYTES - baseBytes } });
      region.terrain = terrain; region.bytes += terrain.bytes;
    }
    await beforeCommit(region);
    signal.throwIfAborted();
    await saveTileRegion(region);
    return region;
  } catch (error) { if (terrain) await caches.delete(terrainCacheName(terrain.id)); throw error; }
  finally { signal.removeEventListener('abort', abort); }
}

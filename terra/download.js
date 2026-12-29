import { fetchTile } from './fetch.js';
export { fetchTile } from './fetch.js';
import { TILE_RELAY } from './config.js';
import { read, saveTileRegion } from './storage.js';
import { downloadWalkingTerrain } from './terrain-region.js';
import { verifyTerrainPackage, terrainCacheName, sourceHash as hash, OSM_VERSIONS_URL, osmVersionsFile } from './terrain-source.js';
import { savedKey, entryKey, tileVersion, planetTile, sharedTiles, savedWriter, holdingStore, sweepSavedTiles, savedMapVersions, reuseMapTile, newestFirst } from './saved-tiles.js';
import { OSM_WATER_TILEJSON } from '../js/terrainosmwater.js';
import { tilesAlong } from './offline-route.js';
import './aerial-coverage.js';
import './aerial.js';
import './geology-tiles.js';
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
  if (base.length > MAX_BASE_TILES) throw new Error(`Too large here: this area needs ${base.length.toLocaleString()} map tiles, and OpenFreeMap allows 3,000 per download. Choose a smaller size, or save it as several neighbouring areas.`);
  const dem = tileJobs(bounds, 0, 12, 1);
  return { base, dem, total: base.length + dem.length };
}
// The same along a route (lines of [lon, lat]): the detailed tiles within about
// 1.5 km of it, and the overview of the box around it. → also its bounds.
export const STRIP_MARGIN = 1500;
export function stripPlan(lines) {
  const all = lines.flat(), dy = STRIP_MARGIN / 111195, lats = all.map(p => p[1]), lons = all.map(p => p[0]);
  if (!all.length || !all.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[1]) <= 80)) throw new Error('Invalid download bounds.');
  const [south, north] = lats.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [90, -90]), [west, east] = lons.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [180, -180]);
  const dx = dy / Math.cos(Math.max(Math.abs(south), Math.abs(north)) * Math.PI / 180), bounds = [Math.max(-180, west - dx), south - dy, Math.min(180, east + dx), north + dy];
  const job = key => { const [z, x, y] = key.split('/').map(Number); return { z, x, y, key }; }, up = (key, by) => { const { z, x, y } = job(key); return `${z - by}/${x >> by}/${y >> by}`; };
  const full = [...tilesAlong(lines, 14, STRIP_MARGIN)], tooLong = () => new Error('This route is too long to save at once: split it in two.');
  if (full.length > MAX_BASE_TILES) throw tooLong();
  const base = [...tileJobs(bounds, 0, 11), ...[...new Set([2, 1, 0].flatMap(by => full.map(key => up(key, by))))].map(job)];
  if (base.length > MAX_BASE_TILES) throw tooLong();
  // (With their neighbours from zoom 8, where contours start: these read across tile edges.)
  const around = new Set();
  for (const z of [11, 12]) for (const key of tilesAlong(lines, z, STRIP_MARGIN)) { const { x, y } = job(key); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (x + i >= 0 && y + j >= 0 && x + i < 2 ** z && y + j < 2 ** z) around.add(`${z}/${x + i}/${y + j}`); }
  const dem = [...tileJobs(bounds, 0, 7), ...tileJobs(bounds, 8, 10, 1), ...[...around].map(job)];
  return { base, dem, total: base.length + dem.length, bounds };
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
// The geological map for offline use, in both styles, from z6 to the deepest
// zoom up to 14 (the surveys are at 1:100,000 or coarser) within the budget.
export const MAX_GEOLOGY_TILES = 4000, MAX_GEOLOGY_ZOOM = 14, GEOLOGY_TILE_BYTES = 18_000;
export function geologyPlan(bounds) {
  const { savedKinds, PALETTE } = globalThis.TerraGeology, sources = new Set();
  let jobs = [], maxzoom = null;
  for (let z = 6; z <= MAX_GEOLOGY_ZOOM; z++) {
    const level = tileJobs(bounds, z, z).flatMap(t => { const found = savedKinds(t.z, t.x, t.y); return found.kinds.map(kind => ({ ...t, kind, key: kind === 'rocks' ? `${PALETTE}/${t.key}` : t.key, sources: found.sources })); });
    if (jobs.length + level.length > MAX_GEOLOGY_TILES) break;
    jobs = jobs.concat(level); if (level.length) maxzoom = z;
  }
  for (const job of jobs) for (const s of job.sources) sources.add(s);
  return { jobs, maxzoom, sources: [...sources] };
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
    const response = await cache.match(shared ? entryKey(region, tile) : tileURL(region.id, tile.kind, tile.key));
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
// Map tiles are reused from an earlier snapshot too (each inventory entry
// names its own: `version`); "Update map" (updateAreaMap) refreshes them.
// The store lock is held until the area is committed; afterwards, files no
// saved area lists (a failed or cancelled download) are swept away.
export async function downloadArea(options) {
  try { return await holdingStore(() => saveArea(options)); }
  finally { await sweepSavedTiles().catch(() => {}); }
}
// `strip` ({ lines, legs, forecast }) in place of `bounds`: along a route.
async function saveArea({ name, bounds, strip = null, signal, progress = () => {}, relay = TILE_RELAY, beforeCommit = async () => {}, walking = false, aerial = false, geology = false }) {
  const plan = strip ? stripPlan(strip.lines) : downloadPlan(bounds);
  bounds = strip ? plan.bounds : bounds;
  const photos = aerial ? aerialPlan(bounds) : { jobs: [], maxzoom: null }, rocks = geology ? geologyPlan(bounds) : { jobs: [], maxzoom: null }, id = crypto.randomUUID(), writer = savedWriter(await sharedTiles());
  const controller = new AbortController(), abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const workSignal = controller.signal;
  let done = 0, fetched = 0, reused = 0, baseBytes = 0, reserved = 0, index = 0, aerialBytes = 0, aerialTiles = 0, geologyMissing = 0, version, versions;
  const total = plan.total + photos.jobs.length + rocks.jobs.length;
  // Written files are read back before committing; reused ones were checked when reused.
  const inventory = [], fresh = new Set();
  const file = {
    async reuse(kind, key) {
      let kept, tileVersion;
      if (kind === 'base') { const found = await reuseMapTile(writer, versions, key, version); kept = found?.kept; tileVersion = found?.version; }
      else kept = await writer.reuse(savedKey(kind, key));
      if (!kept) return null;
      const entry = { kind, key, ...(tileVersion ? { version: tileVersion } : {}), bytes: kept.bytes, sha256: kept.sha256 }; inventory.push(entry); reused++; return entry;
    },
    async put(kind, key, data, type) {
      const kept = await writer.put(savedKey(kind, key, version), data, { 'Content-Type': type });
      const entry = { kind, key, ...(kind === 'base' ? { version } : {}), bytes: kept.bytes, sha256: kept.sha256 }; inventory.push(entry); fresh.add(entry); fetched += kept.bytes; return entry;
    },
  };
  const step = () => progress(`Downloading tiles… ${++done}/${total} · ${(fetched / 1e6).toFixed(1)} MB${reused ? ` · ${reused.toLocaleString()} already saved` : ''}`, done / total * .9);
  let terrain;
  try {
    signal.throwIfAborted();
    progress('Reading the map tile catalogue…');
    version = await currentMapVersion(relay, workSignal);
    versions = await savedMapVersions();
    await navigator.storage?.persist?.();
    progress(`Downloading tiles… 0/${total}`, 0);
    // At most four requests, including elevation requests. Reserve a full
    // maximum-size vector response before dispatching to stay below 50 MB.
    const jobs = [...plan.base.map(tile => ({ ...tile, kind: 'base' })), ...plan.dem.map(tile => ({ ...tile, kind: 'dem' })), ...photos.jobs.map(tile => ({ ...tile, kind: 'aerial' })), ...rocks.jobs];
    const results = await Promise.allSettled(Array.from({ length: 4 }, async () => {
      while (index < jobs.length) {
        workSignal.throwIfAborted();
        const tile = jobs[index++];
        let reserving = false;
        try {
          if (await file.reuse(tile.kind, tile.key)) { step(); continue; }
          if (tile.kind === 'base') {
            if (baseBytes + reserved + MAX_VECTOR_TILE > MAX_BASE_BYTES) { controller.abort(new Error(strip ? 'This route is too long to save at once: split it in two.' : 'The map approaches its 50 MB download limit. Choose a smaller area.')); throw workSignal.reason; }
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
          if (tile.kind === 'rocks' || tile.kind === 'geology' || tile.kind === 'macrostrat') {
            // Optional: a survey that does not answer leaves its tiles out.
            let image = null;
            const get = async url => { const response = await fetchTile(url, workSignal, { allowMissing: true, maxBytes: MAX_VECTOR_TILE }); return response.ok && response.status !== 204 ? { data: new Uint8Array(await response.arrayBuffer()), type: response.headers.get('Content-Type') } : null; };
            try {
              if (tile.kind !== 'macrostrat') image = await globalThis.TerraGeology.renderTile(tile.z, tile.x, tile.y, get, tile.kind === 'rocks' ? 'rocks' : 'maps');
              else { const units = await get(`https://tiles.macrostrat.org/carto/${tile.key}.mvt`); image = units ? { data: units.data, type: 'application/x-protobuf', complete: true } : { complete: true }; }
            } catch { image = null; }
            workSignal.throwIfAborted();
            if (!image?.complete) geologyMissing++; else if (image.data) await file.put(tile.kind, tile.key, image.data, image.type);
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
    const region = { id, type: 'tiles', store: 'shared', name, created: Date.now(), bytes, bounds, demBounds: [-180, -85.0511287, 180, 85.0511287], baseMinZoom: 0, baseMaxZoom: 14, demMinZoom: 0, demMaxZoom: 12, inventory, sourceVersion: version, mapVersions: newestFirst(inventory.filter(t => t.kind === 'base').map(t => t.version)), attribution: 'OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors; Mapterhorn elevations' };
    if (strip) region.strip = { legs: strip.legs, forecast: strip.forecast };
    if (trailCells.length) Object.assign(region, { trailCells: trailCells.map(cell => cell.key), trailBytes: trailCells.reduce((sum, cell) => sum + cell.bytes, 0) });
    if (hutCells.length) Object.assign(region, { hutCells: hutCells.map(cell => cell.key) });
    if (aerialTiles) Object.assign(region, { aerialMaxZoom: photos.maxzoom, aerialTiles, aerialBytes, aerialSources: photos.sources });
    const geological = inventory.filter(entry => ['rocks', 'geology', 'macrostrat'].includes(entry.kind));
    if (geological.length) Object.assign(region, { geologyMaxZoom: rocks.maxzoom, geologyTiles: geological.length, geologyBytes: geological.reduce((sum, entry) => sum + entry.bytes, 0), geologySources: rocks.sources });
    if (geologyMissing) region.geologyMissing = geologyMissing;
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


// The snapshot OpenFreeMap serves now (requests are pinned to it).
export async function currentMapVersion(relay = TILE_RELAY, signal) {
  const metadata = await (await fetchTile(`${relay}/tilejson`, signal)).json();
  const version = /^https:\/\/tiles\.openfreemap\.org\/planet\/([a-zA-Z0-9_]+)\//.exec(metadata.tiles?.[0] || '')?.[1];
  if (!version) throw new Error('The map source returned an unsupported tile catalogue.');
  return version;
}
// "Update map": the area's map tiles from earlier snapshots are fetched from
// the current one (one user-started download, within OpenFreeMap's limits),
// then, as far as those limits allow, its panoramas' water outlines too.
// Every saved area and panorama package listing one of those tiles then
// moves to the new copy, so each tile is still stored once, and the sweep
// removes the old copies no area lists any more.
// → { version, tiles (map tiles updated), water (water tiles updated),
//     skipped (water tiles left on their snapshot), fetched (bytes), changed (area ids) }
export async function updateAreaMap(region, options) {
  try { return await holdingStore(() => refreshAreaMap(region, options)); }
  finally { await sweepSavedTiles().catch(() => {}); }
}
async function refreshAreaMap(region, { signal, progress = () => {}, relay = TILE_RELAY }) {
  signal.throwIfAborted();
  progress('Reading the map tile catalogue…');
  const version = await currentMapVersion(relay, signal);
  const area = (await read('regions')).find(record => record.id === region.id);
  if (area?.type !== 'tiles' || area.store !== 'shared') throw new Error('This area cannot be updated. Download it again.');
  const stale = area.inventory.filter(t => t.kind === 'base' && tileVersion(area, t) !== version).map(t => ({ key: t.key }));
  if (stale.length > MAX_BASE_TILES) throw new Error(`This update needs ${stale.length.toLocaleString()} map tiles; OpenFreeMap allows 3,000 per download.`);
  // The panoramas' water outlines beyond the map (best effort: those that do not fit keep their snapshot).
  const mapKeys = new Set(stale.map(t => t.key));
  for (const resource of area.terrain?.resources || []) {
    const tile = planetTile(resource.url);
    if (tile && tile.version !== version && !mapKeys.has(tile.key)) { mapKeys.add(tile.key); stale.push({ key: tile.key, water: true }); }
  }
  if (!stale.length) return { version, tiles: 0, water: 0, skipped: 0, fetched: 0, changed: [] };
  const writer = savedWriter(await sharedTiles()), fresh = new Map(), written = [];
  const controller = new AbortController(), abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const workSignal = controller.signal;
  let index = 0, done = 0, bytes = 0, reserved = 0, requests = 0, skipped = 0;
  try {
    await navigator.storage?.persist?.();
    progress(`Updating map tiles… 0/${stale.length}`, 0);
    // Four requests at a time, a maximum-size tile reserved before each (as saveArea).
    const results = await Promise.allSettled(Array.from({ length: 4 }, async () => {
      while (index < stale.length) {
        workSignal.throwIfAborted();
        const { key, water } = stale[index++], url = savedKey('base', key, version);
        let reserving = false;
        try {
          // Another area may already hold it from this snapshot.
          let kept = await writer.reuse(url);
          if (!kept) {
            // Map tiles come first: a water tile past the limits is left as it is.
            const over = requests >= MAX_BASE_TILES || bytes + reserved + MAX_VECTOR_TILE > MAX_BASE_BYTES;
            if (over && water) { skipped++; progress(`Updating map tiles… ${++done}/${stale.length}`, done / stale.length * .9); continue; }
            if (over) { controller.abort(new Error('The update approaches the 50 MB download limit.')); throw workSignal.reason; }
            reserved += MAX_VECTOR_TILE; reserving = true; requests++;
            const response = await fetchTile(`${relay}/tiles/${version}/${key}.pbf`, workSignal).catch(error => { if (water && !workSignal.aborted) return null; throw error; });
            if (!response) { skipped++; progress(`Updating map tiles… ${++done}/${stale.length}`, done / stale.length * .9); continue; }
            const data = await response.arrayBuffer();
            workSignal.throwIfAborted();
            if (data.byteLength > MAX_VECTOR_TILE) throw new Error('A vector tile exceeds the download limit.');
            validateVectorTile(new Uint8Array(data)); bytes += data.byteLength;
            kept = await writer.put(url, data, { 'Content-Type': 'application/x-protobuf' });
            written.push({ kind: 'base', key, version, bytes: kept.bytes, sha256: kept.sha256 });
          }
          fresh.set(key, kept);
          progress(`Updating map tiles… ${++done}/${stale.length} · ${(bytes / 1e6).toFixed(1)} MB`, done / stale.length * .9);
        } catch (error) { controller.abort(error); throw error; }
        finally { if (reserving) reserved -= MAX_VECTOR_TILE; }
      }
    }));
    const failure = results.find(r => r.status === 'rejected');
    if (failure) throw controller.signal.reason || failure.reason;
    signal.throwIfAborted();
    await verifyRegion({ store: 'shared', inventory: written }, { signal, progress });
    // Every area and package listing an updated tile from another snapshot moves to the new copy.
    const changed = [];
    for (const record of await read('regions')) {
      let tiles = false, water = false;
      if (record.type === 'tiles' && record.store === 'shared') for (const t of record.inventory) {
        if (t.kind !== 'base') continue;
        const from = tileVersion(record, t), now = fresh.get(t.key);
        t.version = from;
        if (now && from !== version) { Object.assign(t, { version, bytes: now.bytes, sha256: now.sha256 }); tiles = true; }
      }
      const pkg = record.terrain;
      for (const resource of pkg?.resources || []) {
        const tile = planetTile(resource.url), now = tile && tile.version !== version && fresh.get(tile.key);
        if (now) { Object.assign(resource, { url: savedKey('base', tile.key, version), bytes: now.bytes, sha256: now.sha256 }); water = true; }
      }
      if (!tiles && !water) continue;
      if (water) await rewriteOsmVersions(pkg);
      if (tiles) {
        record.mapVersions = newestFirst(record.inventory.filter(t => t.kind === 'base').map(t => t.version));
        record.sourceVersion = record.mapVersions[0];
      }
      record.bytes = record.inventory.reduce((sum, t) => sum + t.bytes, 0) + (pkg?.bytes || 0);
      await saveTileRegion(record); changed.push(record.id);
    }
    const waterTiles = stale.filter(t => t.water).length;
    return { version, tiles: stale.length - waterTiles, water: waterTiles - skipped, skipped, fetched: bytes, changed };
  } finally { signal.removeEventListener('abort', abort); }
}
// A package's water tiles after some moved to a new snapshot: its TileJSON
// names the snapshot most of them are from, and OSM_VERSIONS_URL the others.
async function rewriteOsmVersions(pkg) {
  const own = await caches.open(terrainCacheName(pkg.id)), writer = savedWriter(own);
  const counts = new Map();
  for (const resource of pkg.resources) { const tile = planetTile(resource.url); if (tile) counts.set(tile.version, (counts.get(tile.version) || 0) + 1); }
  const version = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]?.[0];
  const tilejson = pkg.resources.find(resource => resource.url === OSM_WATER_TILEJSON);
  if (version && tilejson) {
    const body = new TextEncoder().encode(JSON.stringify({ tiles: [`https://tiles.openfreemap.org/planet/${version}/{z}/{x}/{y}.pbf`] }));
    Object.assign(tilejson, await writer.put(OSM_WATER_TILEJSON, body.buffer, { 'content-type': 'application/json' }));
  }
  pkg.resources = pkg.resources.filter(resource => resource.url !== OSM_VERSIONS_URL);
  const file = version && tilejson && osmVersionsFile(pkg.resources, version);
  if (file) pkg.resources.push({ url: OSM_VERSIONS_URL, ...await writer.put(OSM_VERSIONS_URL, await file.arrayBuffer(), { 'content-type': 'application/json' }) });
  else await own.delete(OSM_VERSIONS_URL);
  pkg.bytes = pkg.resources.reduce((sum, resource) => sum + resource.bytes, 0);
}

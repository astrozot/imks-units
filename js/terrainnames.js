import { EARTH, RAD } from './terrainmodel.js';
import { terrainFeaturePosition, TERRAIN_NAME_RADIUS, TERRAIN_NAME_GROUPS } from './terrainfeatures.js';

const BASE = new URL('../data/terrain-names/', import.meta.url), CACHE = 'imks-data-terrain-names-v2', LIMIT = 48;
const SOURCES = { O: ['osm', 'OpenStreetMap'], G: ['geonames', 'GeoNames'] };
const VISIBILITY_CACHE = 'imks-data-terrain-visibility-v2', VISIBILITY_VERSION = 5;
const aborted = signal => { if (signal?.aborted) throw new DOMException('Ground labels cancelled', 'AbortError'); };
const hash = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
export async function decodeTerrainNameResponse(response) {
  let bytes = await response.arrayBuffer();
  const header = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (header[0] === 31 && header[1] === 139) bytes = await new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return { data: JSON.parse(new TextDecoder().decode(bytes)), bytes };
}
export async function validateTerrainNameRows(rows, bytes, info) {
  if (!Array.isArray(rows) || rows.length !== info.count || rows.some(r => !Array.isArray(r) || r.length !== 7 || !SOURCES[r[6]] || !Number.isSafeInteger(r[0]) || r[0] <= 0 || typeof r[1] !== 'string' || !r[1].trim() || !Number.isFinite(r[2]) || Math.abs(r[2]) > 90 || !Number.isFinite(r[3]) || Math.abs(r[3]) > 180 || !(r[4] === null || Number.isFinite(r[4])) || !['MT', 'PK', 'HLL', 'VLC', 'PPL', 'LK', 'STM', 'SEA', 'HUT', 'PASS', 'LOC', 'FARM', 'QTR'].includes(r[5]))) throw new Error('Invalid ground label tile');
  if (await hash(bytes) !== info.sha256) throw new Error('Ground label catalog changed. Download ground labels again');
}

// Spherical-cap bounds, including longitude wrap and circles touching a pole.
export function terrainNameTiles(place, radius = TERRAIN_NAME_RADIUS, degrees = 10) {
  const delta = radius / EARTH, lat = place[0] * RAD;
  const south = Math.max(-90, place[0] - delta / RAD), north = Math.min(90, place[0] + delta / RAD);
  const dl = south <= -90 || north >= 90 ? 180 : Math.asin(Math.min(1, Math.sin(delta) / Math.cos(lat))) / RAD;
  const lon = ((place[1] + 180) % 360 + 360) % 360 - 180, keys = new Set();
  for (let y = Math.max(0, Math.floor((south + 90) / degrees)); y <= Math.min(180 / degrees - 1, Math.floor((north + 90) / degrees)); y++)
    for (let x = Math.floor((lon - dl + 180) / degrees); x <= Math.floor((lon + dl + 180) / degrees); x++) keys.add(`${y}-${(x % (360 / degrees) + 360 / degrees) % (360 / degrees)}`);
  return [...keys];
}

// Four requests at a time across all categories, rather than a serial chain
// of category -> tile -> next tile. Cache integrity is still checked on reads.
async function mapDownloads(items, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    for (;;) { const i = next++; if (i >= items.length) return; results[i] = await fn(items[i]); }
  }));
  return results;
}
async function nameReader({ signal, fetchImpl = globalThis.fetch, cacheStorage = globalThis.caches } = {}) {
  let cache = null, persisted = true;
  try { cache = await cacheStorage?.open(CACHE); } catch {}
  if (!cache) persisted = false;
  const decode = decodeTerrainNameResponse;
  const read = async (url, validator, preferNetwork = false) => {
    aborted(signal);
    let saved = null;
    try { saved = await cache?.match(url); } catch { persisted = false; }
    if (saved && !preferNetwork) {
      try { const { data, bytes } = await decode(saved); await validator(data, bytes); return data; } catch { /* refetch corrupt cache */ }
      // A response body is single-use; keep a fresh fallback for a network failure.
      try { saved = await cache?.match(url); } catch { persisted = false; }
    }
    try {
      const response = await fetchImpl(url, { signal, cache: 'no-cache' });
      if (!response.ok) throw new Error(`Ground labels download failed (HTTP ${response.status})`);
      const { data, bytes } = await decode(response.clone()); await validator(data, bytes); aborted(signal);
      try { if (cache) { await cache.delete(url); await cache.put(url, response); } } catch { persisted = false; }
      return data;
    } catch (e) {
      aborted(signal);
      if (saved) { const { data, bytes } = await decode(saved); await validator(data, bytes); return data; }
      throw e;
    }
  };
  return { read, get persisted() { return persisted; }, async prune() {
    try {
      const keys = (await cache?.keys())?.filter(k => !k.url.endsWith('/index.json'));
      if (keys) for (const key of keys.slice(0, Math.max(0, keys.length - LIMIT))) await cache.delete(key);
    } catch { persisted = false; }
  } };
}
// Catalogs: the ground labels' groups, and two for name search only: passes
// (as labels they would be taken for summits) and localities (too many).
const CATALOGS = new Set([...Object.keys(TERRAIN_NAME_GROUPS), 'passes', 'localities']);
async function nameCatalogs(place, groups, reader, refresh) {
  const selected = [...new Set(groups)];
  if (selected.some(group => !CATALOGS.has(group))) throw new Error('Invalid terrain name group');
  return mapDownloads(selected, async group => {
    const base = group === 'peaks' ? BASE : new URL(`${group}/`, BASE);
    const index = await reader.read(new URL('index.json', base).href, data => {
      if (data?.version !== 2 || ![5, 10].includes(data.tileDegrees) || !data.tiles) throw new Error('Invalid ground label index');
    }, refresh);
    const tiles = terrainNameTiles(place, TERRAIN_NAME_RADIUS, index.tileDegrees).filter(key => index.tiles[key]).map(key => {
      const info = index.tiles[key];
      if (!/^[a-f0-9]{64}$/.test(info.sha256)) throw new Error('Invalid ground label tile revision');
      return { key, info, url: new URL(`${key}.json.gz?v=${info.sha256}`, base).href };
    });
    return { group, tiles };
  });
}
async function catalogFeatures(place, catalogs, reader, signal) {
  const tiles = catalogs.flatMap(catalog => catalog.tiles);
  const chunks = await mapDownloads(tiles, async ({ info, url }) => {
    const rows = await reader.read(url, (rows, bytes) => validateTerrainNameRows(rows, bytes, info));
    const features = [];
    for (const [id, name, lat, lon, elevation, code, source] of rows) if (terrainFeaturePosition(place, lat, lon).distance <= TERRAIN_NAME_RADIUS) {
      const [prefix, label] = SOURCES[source], key = `terrain:${prefix}:${id}`;
      features.push({ key, source: label, id, name, lat, lon, elevation, code });
    }
    aborted(signal);
    return features;
  });
  return [...new Map(chunks.flat().map(f => [f.key, f])).values()];
}

// Download the catalog tiles a place needs into the cache, without parsing
// them, alongside a terrain build: the labels then need no network once the
// surface is ready. Best effort (reads still validate and refetch).
export async function prefetchTerrainNames(place, { groups = ['peaks'], signal } = {}) {
  try {
    const cache = await globalThis.caches?.open(CACHE);
    if (!cache) return;
    const reader = await nameReader({ signal }), catalogs = await nameCatalogs(place, groups, reader, false);
    await mapDownloads(catalogs.flatMap(c => c.tiles), async ({ url }) => {
      if (signal?.aborted || await cache.match(url)) return;
      const response = await fetch(url, { signal, cache: 'no-cache' });
      if (response.ok) await cache.put(url, response);
    });
  } catch { /* labels download on their own */ }
}

// Looks for newer catalogs: only their small indexes are downloaded (the tiles
// that changed follow when read), so a time limit here never cuts off a tile.
export async function refreshTerrainNames(place, { groups = ['peaks'], ...options } = {}) {
  await nameCatalogs(place, groups, await nameReader(options), true);
}

// Standalone reader for catalog tools/tests. In the app, cold downloads,
// decompression, parsing, summit snapping and sightlines all run in the worker.
export async function fetchTerrainNames(place, { groups = ['peaks'], refresh = false, ...options } = {}) {
  const reader = await nameReader(options), catalogs = await nameCatalogs(place, groups, reader, refresh);
  const features = await catalogFeatures(place, catalogs, reader, options.signal);
  await reader.prune();
  return { features, persisted: reader.persisted };
}

const RETIRED = ['imks-data-terrain-names-v1', 'imks-data-terrain-visibility-v1'];
export async function prepareTerrainNames(surface, { signal, refresh = false, groups = ['peaks'], onProgress = () => {} } = {}) {
  for (const name of RETIRED) globalThis.caches?.delete(name).catch(() => {});
  const job = new AbortController(), abort = () => job.abort();
  const timer = setTimeout(abort, 60000); signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const work = async () => {
    onProgress('Reading saved ground labels…');
    const reader = await nameReader({ signal: job.signal });
    const catalogs = await nameCatalogs(surface.place, groups, reader, refresh);
    aborted(job.signal);
    // Check small catalog revisions and exact terrain hashes BEFORE opening
    // large tiles or snapping peaks. Each category has its own visibility cache,
    // so enabling cabins does not recompute already processed mountains.
    const geometry = await Promise.all(surface.meshes.map(async m => [await hash(m.positions), await hash(m.indices)]));
    const grids = groups.includes('peaks') ? await Promise.all(surface.meshes.map(async m => m.grid && {
      hash: await hash(m.grid.heights), size: m.grid.size, extent: m.grid.extent, scale: m.grid.scale, offset: m.grid.offset,
    })) : null;
    const terrainRevision = { geometry, profile: surface.profile ? await hash(surface.profile) : null, eye: surface.eye, place: surface.place,
      near: surface.metrics?.nearField ?? 2, version: VISIBILITY_VERSION };
    let cache = null;
    try { cache = await globalThis.caches?.open(VISIBILITY_CACHE); } catch {}
    const results = new Map(), missing = [];
    for (const catalog of catalogs) {
      if (!catalog.tiles.length) { results.set(catalog.group, { features: [], total: 0 }); continue; }
      const revision = await hash(new TextEncoder().encode(JSON.stringify({ ...terrainRevision, grids: catalog.group === 'peaks' ? grids : null,
        group: catalog.group, tiles: catalog.tiles.map(t => [t.key, t.info.sha256, t.info.count]) })));
      const key = new URL(`visibility-${revision}.json`, BASE).href;
      let saved = null;
      try { saved = await cache?.match(key); } catch {}
      try {
        const data = saved && await saved.json();
        if (data?.version === VISIBILITY_VERSION && Number.isSafeInteger(data.total) && Array.isArray(data.features) && data.features.every(f => typeof f.key === 'string' && Array.isArray(f.vector) && f.vector.length === 3 && f.vector.every(Number.isFinite))) {
          results.set(catalog.group, data); continue;
        }
      } catch { /* Recalculate corrupt sightlines. */ }
      missing.push({ group: catalog.group, key });
    }
    aborted(job.signal);
    let persisted = reader.persisted && Boolean(cache);
    if (missing.length) {
      const needed = missing.map(c => c.group);
      const calculated = await new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./terrainnamesworker.js', import.meta.url), { type: 'module' });
        const finish = (fn, value) => { worker.terminate(); job.signal.removeEventListener('abort', cancel); fn(value); };
        const cancel = () => finish(reject, new DOMException('Ground labels cancelled', 'AbortError'));
        job.signal.addEventListener('abort', cancel, { once: true });
        worker.onerror = e => finish(reject, new Error(e.message || 'Ground label visibility calculation failed'));
        worker.onmessage = ({ data }) => {
          if (data.progress) { onProgress(data.progress); return; }
          if (data.error) finish(reject, new Error(data.error)); else finish(resolve, data);
        };
        // Shading/water/landcover buffers stay on the UI thread. Height grids
        // are copied only when new peaks actually need summit snapping.
        worker.postMessage({ groups: needed, surface: { place: surface.place, eye: surface.eye, profile: surface.profile,
          metrics: { nearField: surface.metrics?.nearField }, meshes: surface.meshes.map(m => ({ positions: m.positions, indices: m.indices,
            ...(needed.includes('peaks') && m.grid ? { grid: m.grid } : {}) })) } });
      });
      persisted &&= calculated.persisted;
      for (const { group, key } of missing) {
        const result = { version: VISIBILITY_VERSION, ...calculated.groups[group] };
        results.set(group, result);
        aborted(job.signal);
        try { if (cache) await cache.put(key, new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } })); }
        catch { persisted = false; }
      }
      try {
        const keys = await cache?.keys();
        if (keys) for (const old of keys.slice(0, Math.max(0, keys.length - 48))) await cache.delete(old);
      } catch { persisted = false; }
    }
    aborted(job.signal);
    return { features: catalogs.flatMap(c => results.get(c.group).features), total: catalogs.reduce((sum, c) => sum + results.get(c.group).total, 0), persisted };
  };
  let interrupt;
  try {
    const interrupted = new Promise((_, reject) => {
      interrupt = () => reject(new DOMException('Ground label download interrupted', 'AbortError'));
      job.signal.addEventListener('abort', interrupt, { once: true });
      if (job.signal.aborted) interrupt();
    });
    return await Promise.race([work(), interrupted]);
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); job.signal.removeEventListener('abort', interrupt); }
}

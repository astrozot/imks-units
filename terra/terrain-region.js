import { fetchTile } from './fetch.js';
import { terrainTilePlan, expandedBounds, catalogueKeys, sourceTiles } from './terrain-plan.js';
import { TERRAIN_PACKAGE_VERSION, terrainCacheName, verifyTerrainPackage, OSM_VERSIONS_URL, osmVersionsFile } from './terrain-source.js';
import { sharedTiles, savedWriter, savedKey, savedMapVersions, reuseMapTile } from './saved-tiles.js';
import { decodeWaterTile } from '../js/terrainwater.js';
import { LANDCOVER_SCHEMES } from '../js/terrainlandcover.js';
import { decodeTerrainNameResponse, validateTerrainNameRows } from '../js/terrainnames.js';
import { HEIGHTS_INDEX_URL, heightTiles } from '../js/buildingheights.js';
import { LAMP_RINGS } from '../js/nightlights.js';
import { OSM_WATER_RINGS, OSM_WATER_TILEJSON, decodeWater, rasterizeWaterTile } from '../js/terrainosmwater.js';
import { TILE_RELAY } from './config.js';
// OpenFreeMap's per-download limits (download.js MAX_BASE_TILES, MAX_BASE_BYTES).
const MAX_BASE_TILES = 3000, MAX_BASE_BYTES = 50_000_000;
import { lakeTable, LAKE_TABLE_URL } from '../js/terrainlakes.js';
import { PANORAMA_RINGS } from '../js/terrainmesh.js';
import { saveAreaSeasonTemperatures } from '../js/weather.js';

// The area's lakes with their Sentinel-2 colours (terrainlakes.js), for
// views built offline: the saved OSM water tiles rasterised around the
// area's centre at two scales (z13 tiles out to ring 1, z11 to ring 2,
// as the views' rings), lakes found and sampled as online.
export async function areaLakeTable(bounds, tiles, read, { signal, progress }) {
  const centre = [(bounds[1] + bounds[3]) / 2, (bounds[0] + bounds[2]) / 2];
  const halfSide = Math.max((bounds[3] - bounds[1]) * 111195, (bounds[2] - bounds[0]) * 111195 * Math.cos(centre[0] * Math.PI / 180)) / 2;
  const grid = async (ring, minCell) => {
    const extent = halfSide + Math.SQRT2 * PANORAMA_RINGS[ring][1] + 1000, size = Math.min(4096, Math.ceil(2 * extent / minCell)), sum = new Float32Array(size * size);
    for (const t of tiles.filter(t => t.ring === ring)) {
      signal.throwIfAborted();
      const response = await read(t.url); if (!response?.ok) continue;
      rasterizeWaterTile(sum, { place: centre, extent, size }, t, decodeWater(await response.arrayBuffer()));
    }
    const coverage = new Uint8Array(sum.length);
    for (let i = 0; i < sum.length; i++) coverage[i] = Math.round(Math.min(1, Math.max(0, sum[i])) * 255);
    return { size, extent, coverage };
  };
  progress('Finding lakes for their colours…');
  const grids = [await grid(1, 8), await grid(2, 30)];
  // Lakes another saved area already sampled keep their colour.
  const known = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith('terra-terrain-')) continue;
    try { known.push(...((await (await (await caches.open(name)).match(LAKE_TABLE_URL))?.json())?.lakes || [])); } catch { /* none */ }
  }
  progress('Sampling lake colours (Sentinel-2)…');
  return lakeTable(grids, centre, { fetchTile: url => fetch(url, { signal }), known });
}

// Files another saved area already holds are reused without a request (a
// neighbouring area shares most of its distant terrain). Callers hold
// holdingStore() until the package is committed, and sweep afterwards.
// Requests in flight. OpenFreeMap's cap of four applies to map tiles only;
// these come from Mapterhorn, the land-cover tiler and Terra's own data, and
// slow land-cover tiles otherwise hold up most of the slots.
const TERRAIN_CONCURRENCY = 8;
// OpenFreeMap (the water outlines) asks for at most four at a time.
function limiter(n) {
  let active = 0; const waiting = [];
  return async task => {
    if (active >= n) await new Promise(resolve => waiting.push(resolve));
    active++;
    try { return await task(); } finally { active--; waiting.shift()?.(); }
  };
}
export async function downloadWalkingTerrain({ bounds, signal, progress = () => {}, relay = TILE_RELAY, osmBudget = { tiles: MAX_BASE_TILES, bytes: MAX_BASE_BYTES } }) {
  const jobs = terrainTilePlan(bounds), id = crypto.randomUUID();
  const own = await caches.open(terrainCacheName(id)), fresh = new Set(), resources = [];
  const sharedCache = await sharedTiles(), shared = savedWriter(sharedCache), catalogues = savedWriter(own);
  const controller = new AbortController(), abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const localSignal = controller.signal;
  let bytes = 0, fetched = 0, reused = 0, index = 0, done = 0;
  const openFreeMap = limiter(4);
  let osmBytes = 0, osmReserved = 0;
  // Written files are read back at the end; reused ones were just checked.
  const record = (url, entry, written) => { const resource = { url, ...entry }; resources.push(resource); bytes += entry.bytes; if (written) fresh.add(resource); };
  const save = async (job, response, into = shared) => {
    const data = await response.arrayBuffer(); fetched += data.byteLength;
    record(job.url, await into.put(job.url, data, response.headers, response.status), true);
  };
  const step = () => progress(`Downloading walking terrain… ${++done}/${jobs.length + 9} · ${(fetched / 1e6).toFixed(1)} MB${reused ? ` · ${reused} already saved` : ''}`);
  const read = async job => {
    localSignal.throwIfAborted();
    const kept = await shared.reuse(job.url, { okOnly: false });
    if (kept) { record(job.url, kept, false); reused++; step(); return; }
    // OpenFreeMap's byte limit: reserve a maximum-size tile before asking;
    // past it the remaining outlines are left out (offline, those rings
    // keep the DEM shoreline).
    if (job.kind === 'osm') { if (osmBytes + osmReserved + 2_000_000 > osmBudget.bytes) { step(); return; } osmReserved += 2_000_000; }
    try { await fetchAndSave(job); } finally { if (job.kind === 'osm') osmReserved -= 2_000_000; }
  };
  const fetchAndSave = async job => {
    const get = () => fetchTile(job.source || job.url, localSignal, { allowMissing: job.allowMissing, maxBytes: job.kind === 'names' ? 64_000_000 : 2_000_000 });
    const response = job.kind === 'osm' ? await openFreeMap(get) : await get();
    if (response.ok && ['elevation', 'landcover'].includes(job.kind)) {
      const bitmap = await createImageBitmap(await response.clone().blob(), { colorSpaceConversion: 'none' });
      const size = job.kind === 'elevation' ? 512 : 256 * LANDCOVER_SCHEMES.current.scale, valid = bitmap.width === size && bitmap.height === size; bitmap.close();
      if (!valid) throw new Error('A walking terrain source tile has invalid dimensions.');
    }
    if (job.kind === 'water') decodeWaterTile(await response.clone().json());
    if (job.kind === 'osm' && response.ok) decodeWater(await response.clone().arrayBuffer());
    if (job.kind === 'names') {
      const { data, bytes } = await decodeTerrainNameResponse(response.clone());
      await validateTerrainNameRows(data, bytes, job.info);
    }
    const before = fetched;
    await save(job, response);
    if (job.kind === 'osm') osmBytes += fetched - before;
    step();
  };
  try {
    localSignal.throwIfAborted();
    progress('Preparing terrain coverage for every position in this area…');
    await navigator.storage?.persist?.();
    const waterRoot = new URL('../data/water/', import.meta.url), waterURL = new URL('index.json', waterRoot).href;
    const waterResponse = await fetchTile(waterURL, localSignal), water = await waterResponse.clone().json();
    if (water.version !== 1 || !water.tiles || !(water.tileSize > 0) || !Number.isFinite(water.south)) throw new Error('Invalid offline water catalogue.');
    await save({ url: waterURL }, waterResponse, catalogues); done++;
    for (const [x, y] of catalogueKeys(expandedBounds(bounds, Math.SQRT2 * 150000 + 5000), water.tileSize, water.south)) {
      if (water.tiles[`${x}_${y}`] === 'p') jobs.push({ kind: 'water', url: new URL(`${x}_${y}.json`, waterRoot).href });
    }
    for (const group of ['peaks', 'settlements', 'water', 'cabins', 'passes', 'localities']) {
      const root = new URL(`../data/terrain-names/${group === 'peaks' ? '' : group + '/'}`, import.meta.url), url = new URL('index.json', root).href;
      const response = await fetchTile(url, localSignal), catalogue = await response.clone().json();
      if (catalogue.version !== 2 || ![5, 10].includes(catalogue.tileDegrees) || !catalogue.tiles) throw new Error('Invalid offline name catalogue.');
      await save({ url }, response, catalogues); done++;
      for (const [x, y] of catalogueKeys(expandedBounds(bounds, 151000), catalogue.tileDegrees)) {
        const key = `${y}-${x}`, info = catalogue.tiles[key]; if (!info) continue;
        if (!/^[a-f0-9]{64}$/.test(info.sha256) || !Number.isSafeInteger(info.count) || info.count < 0) throw new Error('Invalid name catalogue revision.');
        jobs.push({ kind: 'names', info, url: new URL(`${key}.json.gz?v=${info.sha256}`, root).href });
      }
    }
    // The heights of its buildings, where there are any (best effort: without
    // them they are guessed).
    try {
      const response = await fetchTile(HEIGHTS_INDEX_URL, localSignal), index = await response.clone().json(), z = OSM_WATER_RINGS[LAMP_RINGS - 1].zoom;
      const found = heightTiles(index, sourceTiles(expandedBounds(bounds, Math.SQRT2 * PANORAMA_RINGS[LAMP_RINGS - 1][1] + 1000), z));
      if (found.length) { await save({ url: HEIGHTS_INDEX_URL }, response, catalogues); for (const { url } of found) jobs.push({ kind: 'heights', url }); }
    } catch (error) { localSignal.throwIfAborted(); console.info('Building heights not saved:', error.message); }
    done++;
    // OpenStreetMap water outlines for the views' inner rings: OpenFreeMap
    // tiles of the current snapshot, saved under their own URLs (as the
    // saved map's, which they mostly are: those are reused). New ones come
    // through Terra's relay, four at a time, within what is left of
    // OpenFreeMap's per-download limits (osmBudget); if they do not fit, the
    // area's views keep the DEM shoreline. A small TileJSON in the package
    // points the offline worker at them.
    const osmTiles = [];
    let osmVersion = null;
    try {
      const metadata = await (await fetchTile(`${relay}/tilejson`, localSignal)).json();
      const version = /^https:\/\/tiles\.openfreemap\.org\/planet\/([a-zA-Z0-9_]+)\//.exec(metadata.tiles?.[0] || '')?.[1];
      if (!version) throw new Error('unsupported tile catalogue');
      osmVersion = version;
      const planned = [], versions = await savedMapVersions();
      OSM_WATER_RINGS.forEach(({ zoom }, ring) => {
        for (const t of sourceTiles(expandedBounds(bounds, Math.SQRT2 * PANORAMA_RINGS[ring][1] + 1000), zoom))
          if (!planned.some(p => p.key === t.key)) planned.push({ ...t, ring, url: `https://tiles.openfreemap.org/planet/${version}/${t.key}.pbf`, source: `${relay}/tiles/${version}/${t.key}.pbf` });
      });
      // Tiles saved from an earlier snapshot are reused under their own address.
      let missing = 0;
      for (const t of planned) {
        const found = await reuseMapTile(shared, versions, t.key, version);
        if (!found) missing++; else if (found.version !== version) t.url = savedKey('base', t.key, found.version);
      }
      if (missing > osmBudget.tiles || missing * 60_000 > osmBudget.bytes) throw new Error(`${missing} more map tiles would exceed OpenFreeMap's download limits`);
      const tilejson = new Response(JSON.stringify({ tiles: [`https://tiles.openfreemap.org/planet/${version}/{z}/{x}/{y}.pbf`] }), { headers: { 'content-type': 'application/json' } });
      await save({ url: OSM_WATER_TILEJSON }, tilejson, catalogues);
      for (const t of planned) { osmTiles.push(t); jobs.push({ kind: 'osm', url: t.url, source: t.source }); }
    } catch (error) { localSignal.throwIfAborted(); console.info('Panorama water outlines not saved:', error.message); }
    done++;
    const results = await Promise.allSettled(Array.from({ length: TERRAIN_CONCURRENCY }, async () => {
      while (index < jobs.length) {
        localSignal.throwIfAborted();
        try { await read(jobs[index++]); } catch (error) { controller.abort(error); throw error; }
      }
    }));
    if (results.some(result => result.status === 'rejected')) throw controller.signal.reason;
    localSignal.throwIfAborted();
    const versionsFile = osmVersion && osmVersionsFile(resources, osmVersion);
    if (versionsFile) await save({ url: OSM_VERSIONS_URL }, versionsFile, catalogues);
    // Lake colours: best effort (without them offline views model the colours).
    let table = { version: 1, lakes: [] };
    try { table = await areaLakeTable(bounds, osmTiles, url => sharedCache.match(url), { signal: localSignal, progress }); }
    catch (error) { localSignal.throwIfAborted(); console.info('Lake colours unavailable for this area:', error.message); }
    await save({ url: LAKE_TABLE_URL }, new Response(JSON.stringify({ version: table.version, lakes: table.lakes }), { headers: { 'content-type': 'application/json' } }), catalogues);
    // The season's temperatures, for lake ice offline (best effort).
    await saveAreaSeasonTemperatures(id, [(bounds[1] + bounds[3]) / 2, (bounds[0] + bounds[2]) / 2]).catch(() => {});
    // water: what the package holds for the views' water (older ones: none).
    const pkg = { id, version: TERRAIN_PACKAGE_VERSION, bounds: [...bounds], horizon: 150000, bytes, resources, shared: true, created: Date.now(), water: { outlines: osmTiles.length > 0, lakes: table.lakes.length } };
    await verifyTerrainPackage(pkg, { signal: localSignal, progress, only: fresh });
    return pkg;
  } catch (error) { await caches.delete(terrainCacheName(id)); throw error; }
  finally { signal.removeEventListener('abort', abort); }
}

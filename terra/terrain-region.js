import { fetchTile } from './fetch.js';
import { terrainTilePlan, expandedBounds, catalogueKeys } from './terrain-plan.js';
import { TERRAIN_PACKAGE_VERSION, terrainCacheName, sourceHash, verifyTerrainPackage } from './terrain-source.js';
import { decodeWaterTile } from '../js/terrainwater.js';
import { LANDCOVER_SCHEMES } from '../js/terrainlandcover.js';
import { decodeTerrainNameResponse, validateTerrainNameRows } from '../js/terrainnames.js';

export async function downloadWalkingTerrain({ bounds, signal, progress = () => {}, mapCacheId }) {
  const jobs = terrainTilePlan(bounds), id = crypto.randomUUID();
  const cache = await caches.open(terrainCacheName(id)), resources = [];
  const controller = new AbortController(), abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const localSignal = controller.signal;
  let bytes = 0, index = 0, done = 0;
  const mapCache = mapCacheId ? await caches.open(`terra-region-${mapCacheId}`) : null;
  const save = async (job, response) => {
    const data = await response.arrayBuffer(), digest = await sourceHash(data);
    const headers = new Headers(response.headers); headers.set('x-terra-sha256', digest);
    headers.delete('Content-Encoding'); headers.delete('Content-Length');
    await cache.put(job.url, new Response(data, { status: response.status, headers }));
    resources.push({ url: job.url, status: response.status, bytes: data.byteLength, sha256: digest }); bytes += data.byteLength;
  };
  const read = async job => {
    localSignal.throwIfAborted();
    let response;
    if (mapCache && job.kind === 'elevation') response = await mapCache.match(new URL(`tiles/${mapCacheId}/dem/${job.key}`, import.meta.url));
    response ||= await fetchTile(job.url, localSignal, { allowMissing: job.allowMissing, maxBytes: job.kind === 'names' ? 64_000_000 : 2_000_000 });
    if (response.ok && ['elevation', 'landcover'].includes(job.kind)) {
      const bitmap = await createImageBitmap(await response.clone().blob(), { colorSpaceConversion: 'none' });
      const size = job.kind === 'elevation' ? 512 : 256 * LANDCOVER_SCHEMES.current.scale, valid = bitmap.width === size && bitmap.height === size; bitmap.close();
      if (!valid) throw new Error('A walking terrain source tile has invalid dimensions.');
    }
    if (job.kind === 'water') decodeWaterTile(await response.clone().json());
    if (job.kind === 'names') {
      const { data, bytes } = await decodeTerrainNameResponse(response.clone());
      await validateTerrainNameRows(data, bytes, job.info);
    }
    await save(job, response);
    progress(`Downloading walking terrain… ${++done}/${jobs.length + 5} · ${(bytes / 1e6).toFixed(1)} MB`);
  };
  try {
    localSignal.throwIfAborted();
    progress('Preparing terrain coverage for every position in this area…');
    await navigator.storage?.persist?.();
    const waterRoot = new URL('../data/water/', import.meta.url), waterURL = new URL('index.json', waterRoot).href;
    const waterResponse = await fetchTile(waterURL, localSignal), water = await waterResponse.clone().json();
    if (water.version !== 1 || !water.tiles || !(water.tileSize > 0) || !Number.isFinite(water.south)) throw new Error('Invalid offline water catalogue.');
    await save({ url: waterURL }, waterResponse); done++;
    for (const [x, y] of catalogueKeys(expandedBounds(bounds, Math.SQRT2 * 150000 + 5000), water.tileSize, water.south)) {
      if (water.tiles[`${x}_${y}`] === 'p') jobs.push({ kind: 'water', url: new URL(`${x}_${y}.json`, waterRoot).href });
    }
    for (const group of ['peaks', 'settlements', 'water', 'cabins']) {
      const root = new URL(`../data/terrain-names/${group === 'peaks' ? '' : group + '/'}`, import.meta.url), url = new URL('index.json', root).href;
      const response = await fetchTile(url, localSignal), catalogue = await response.clone().json();
      if (catalogue.version !== 2 || ![5, 10].includes(catalogue.tileDegrees) || !catalogue.tiles) throw new Error('Invalid offline name catalogue.');
      await save({ url }, response); done++;
      for (const [x, y] of catalogueKeys(expandedBounds(bounds, 151000), catalogue.tileDegrees)) {
        const key = `${y}-${x}`, info = catalogue.tiles[key]; if (!info) continue;
        if (!/^[a-f0-9]{64}$/.test(info.sha256) || !Number.isSafeInteger(info.count) || info.count < 0) throw new Error('Invalid name catalogue revision.');
        jobs.push({ kind: 'names', info, url: new URL(`${key}.json.gz?v=${info.sha256}`, root).href });
      }
    }
    const results = await Promise.allSettled(Array.from({ length: 4 }, async () => {
      while (index < jobs.length) {
        localSignal.throwIfAborted();
        try { await read(jobs[index++]); } catch (error) { controller.abort(error); throw error; }
      }
    }));
    if (results.some(result => result.status === 'rejected')) throw controller.signal.reason;
    localSignal.throwIfAborted();
    const pkg = { id, version: TERRAIN_PACKAGE_VERSION, bounds: [...bounds], horizon: 150000, bytes, resources, created: Date.now() };
    await verifyTerrainPackage(pkg, { signal: localSignal, progress });
    return pkg;
  } catch (error) { await caches.delete(terrainCacheName(id)); throw error; }
  finally { signal.removeEventListener('abort', abort); }
}

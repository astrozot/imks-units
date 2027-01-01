// Decode elevation and construct surfaces off the UI thread. Terminating this
// worker aborts fetches and computation; no app state is written here.
import { providers, tilesFor, tileSampler, tileXY } from './terrainmodel.js';
import { terrainHeights, commitTerrainHeights } from './terrainheights.js';
import { loadWaterMask, waterLevels, WATER_TOLERANCE } from './terrainwater.js';
import { loadOsmWater, osmWaterTemplate, decodeLayer, osmWaterTiles, OSM_WATER_RINGS } from './terrainosmwater.js';
import { ROAD_LAMP, roadLamps, litRoad, buildingWindows, buildingOutlines, streetLines, groundStreet, litBuilding, BUILDING_LAYER, LAMP_LAYER, LAMP_RINGS } from './nightlights.js';
import { loadHeights } from './buildingheights.js';
import { findLakes, nearbyPalette, lakeMemory, paletteFromTable, LAKE_TABLE_URL } from './terrainlakes.js';
import { PANORAMA_RINGS, TERRAIN_GEOMETRY_REVISION, TERRAIN_SURFACE_VERSION, nearFieldFor, EYE_HEIGHT, TERRAIN_GRID_SIZES, TERRAIN_DIVISIONS, meshHorizon } from './terrainmesh.js';
import { terrainTileStore } from './terraintiles.js';
import { terrainDrawGroups } from './terrainlighting.js';
// Coordinator. Elevation tiles stay encoded here (~150 KB each); the rings
// are built in short-lived workers (terrainringworker.js), outermost first,
// one zoom group at a time, and land cover in another (terrainlandcoverworker.js).
// When a helper ends, Safari frees all its memory at once: one long build
// left hundreds of MB of uncollected garbage, enough to crash an iPhone page.
// An app may pass its own helper URLs (options.helperWorkers): Safari loads a
// nested worker through the service worker only if the helper's own URL lies
// in the app's scope, which js/ does not for Terra.
let RING_WORKER = new URL('./terrainringworker.js', import.meta.url), COVER_WORKER = new URL('./terrainlandcoverworker.js', import.meta.url);
// One request to a fresh helper worker; it is terminated on the reply.
function helper(url, message, { progress = null } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(url, { type: 'module' });
    const finish = (fn, value) => { worker.terminate(); fn(value); };
    worker.onerror = e => finish(reject, new Error(e.message || 'Terrain helper failed'));
    worker.onmessage = ({ data }) => {
      if (data.progress) { progress?.(data.progress); return; }
      if (data.error) finish(reject, new Error(data.error)); else finish(resolve, data);
    };
    worker.postMessage(message);
  });
}
const zoomOf = key => Number(key.slice(0, key.indexOf('/')));
// Ground height at the place (bilinear, finest zoom first, as the full
// sampler would): only the tiles around it are decoded.
async function groundAt(encoded, place, heights) {
  const tiles = new Map();
  const zooms = [...new Set([...encoded.keys()].map(zoomOf))].sort((a, b) => b - a);
  for (const z of zooms) {
    if (z > 14) continue;
    const [fx, fy] = tileXY(place[0], place[1], z), n = 2 ** z;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const key = `${z}/${((Math.floor(fx) + dx) % n + n) % n}/${Math.floor(fy) + dy}`, bytes = encoded.get(key);
      if (!bytes || tiles.has(key)) continue;
      tiles.set(key, await heights.decode(bytes));
    }
    const value = tileSampler(tiles, false, true)(place[0], place[1], 14);
    if (value !== null) return value;
  }
  return null;
}
// A ring helper: answers its requests for the outer seam's band (`needBand`)
// and reports its own band (`band`) as soon as it has one.
function ringHelper(message, { needBand, onBand }) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(RING_WORKER, { type: 'module' });
    const finish = (fn, value) => { worker.terminate(); fn(value); };
    worker.onerror = e => finish(reject, new Error(e.message || 'Terrain helper failed'));
    worker.onmessage = ({ data }) => {
      if (data.needBand) needBand().then(band => worker.postMessage({ band }), error => finish(reject, error));
      else if (data.band) onBand(data.band);
      else if (data.error) finish(reject, new Error(data.error)); else finish(resolve, data);
    };
    worker.postMessage(message);
  });
}
// Ring helpers alive at once. One keeps the build's peak footprint at about
// 300 MB in WebKit (Riva: 460–680 MB as a single worker); two save ~15 % of
// the time but peak at 540–590 MB, too close to what crashed an iPhone page.
const RING_HELPERS = 1;
// Ring meshes and height grids, built by helpers (outermost first; rings
// sharing a zoom share one), then skyline and draw groups here.
async function buildMeshes({ encoded, place, eye, rings, divisions, gridSizes, angularError, cover = null, stages = null, progress = () => {}, helpers = RING_HELPERS }) {
  const groups = [];
  for (let i = rings.length - 1; i >= 0; i--) {
    if (groups.length && rings[groups.at(-1)[0]][0] === rings[i][0]) groups.at(-1).push(i); else groups.push([i]);
  }
  const heightKeys = [], heightStats = { cached: 0, decoded: 0 };
  const meshes = new Array(rings.length), samplingCoverage = { queries: 0, fallbackSamples: 0, missingSamples: 0, fallbackZooms: {} };
  // bands[g]: the band group g gives group g + 1 (its outer seam).
  const bands = groups.map(() => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; });
  let denseTriangles = 0, missingVertices = 0, built = 0;
  const run = async g => {
    const group = groups[g], zoom = rings[group[0]][0], inside = group.at(-1) - 1;
    const tiles = [...encoded].filter(([key]) => zoomOf(key) === zoom), fallback = [...encoded].filter(([key]) => zoomOf(key) < zoom);
    try {
      const reply = await ringHelper({ place, eye, angularError, bandPending: g > 0, bandFor: inside >= 0 ? { extent: rings[inside][1] } : null, tiles, fallback,
        rings: group.map(i => ({ index: i, zoom: rings[i][0], extent: rings[i][1], inner: i ? rings[i - 1][1] : 0, divisions: divisions[i], gridSize: gridSizes[i] })) },
        { needBand: () => bands[g - 1].promise, onBand: band => bands[g].resolve(band) });
      for (const { index, mesh, grid, denseTriangles: dense } of reply.results) {
        meshes[index] = { ...mesh, grid };
        if (cover) meshes[index].cover = cover[index];
        denseTriangles += dense; missingVertices += mesh.missing; built++;
      }
      progress(`Building terrain… ${rings[group.at(-1)][1] / 1000} km`, .65 + .2 * built / rings.length);
      if (stages) for (const [k, v] of Object.entries(reply.stages)) stages[k] = (stages[k] || 0) + v;
      heightKeys.push(...(reply.heightKeys || [])); for (const k in heightStats) heightStats[k] += reply.heights?.[k] || 0;
      for (const k of ['queries', 'fallbackSamples', 'missingSamples']) samplingCoverage[k] += reply.stats[k] || 0;
      for (const [k, v] of Object.entries(reply.stats.fallbackZooms || {})) samplingCoverage.fallbackZooms[k] = (samplingCoverage.fallbackZooms[k] || 0) + v;
    } finally { bands[g].resolve(null); }
  };
  progress(`Building terrain… ${rings.at(-1)[1] / 1000} km`, .65);
  const running = new Set();
  for (let g = 0; g < groups.length; g++) {
    if (running.size >= helpers) await Promise.race(running);
    const task = run(g); running.add(task); task.then(() => running.delete(task), () => running.delete(task));
  }
  await Promise.all(running);
  progress('Tracing the mountain surface horizon…', .85);
  const time = (stage, fn) => { const t = performance.now(), value = fn(); if (stages) stages[stage] = (stages[stage] || 0) + performance.now() - t; return value; };
  const nearField = nearFieldFor(meshes[0].grid), horizon = time('horizon', () => meshHorizon(meshes, { nearField }));
  time('groups', () => { for (const mesh of meshes) { const grouped = terrainDrawGroups({ vertices: mesh.positions, indices: mesh.indices }, 32, 3); mesh.indices = grouped.indices; mesh.groups = grouped.groups; } });
  return { meshes, denseTriangles, missingVertices, nearField, horizon, samplingCoverage, heightKeys, heightStats };
}
const transfers = surface => [surface.profile.buffer, ...(surface.lamps ? [surface.lamps.points.buffer, surface.lamps.windows.buffer, ...(surface.lamps.buildings ? [surface.lamps.buildings.buffer] : []), ...(surface.lamps.streets ? [surface.lamps.streets.buffer] : [])] : []), ...surface.meshes.flatMap(m => [m.positions.buffer, m.indices.buffer, m.grid.heights.buffer, ...(m.water ? [m.water.levels.buffer, ...(m.water.osm ? [m.water.osm.coverage.buffer, ...(m.water.osm.lakes ? [m.water.osm.lakes.buffer] : [])] : [])] : []), ...(m.cover ? [m.cover.classes.buffer] : [])])];
// Parallel requests per source. Both tile servers are latency-bound (about a
// second per request), not bandwidth-bound.
const DOWNLOAD_SLOTS = 8;
self.onmessage = async ({ data }) => {
  try {
    const started = performance.now(), { place } = data;
    const helperWorkers = data.options?.helperWorkers;
    if (helperWorkers?.ring) RING_WORKER = helperWorkers.ring;
    if (helperWorkers?.cover) COVER_WORKER = helperWorkers.cover;
    // Experiments may override the ring zooms; the app always uses defaults.
    const rings = data.options?.rings ?? PANORAMA_RINGS;
    // Per-stage timings (ms). Fetch and decode are summed over the parallel
    // download slots; the others are wall time in this worker.
    const stages = { fetch: 0, decode: 0, download: 0, waitSources: 0, resample: 0, mesh: 0, pack: 0, stitch: 0, simplify: 0, horizon: 0, groups: 0, water: 0 }, bytesByZoom = {};
    // Encoded tiles by "z/x/y": decoding happens in the ring helpers.
    const encoded = new Map(), jobs = tilesFor(place, rings, 150000), errors = [], unavailable = [];
    let requested = jobs.length, done = 0, bytes = 0;
    // Tiles kept from earlier builds nearby are not downloaded again.
    const offline = data.options?.offlineRegion;
    // Terra passes its map's tile URL prefix: elevation tiles it has shown are reused.
    const sharedDem = data.options?.sharedDem, mapterhorn = /^https:\/\/tiles\.mapterhorn\.com\/(\d+)\/(\d+)\/(\d+)\.webp$/;
    const store = offline ? await (await import('../terra/terrain-source.js')).offlineTerrainStore(offline)
      : terrainTileStore({ alternates: url => { const m = sharedDem && mapterhorn.exec(url); return m ? [`${sharedDem}${m[1]}/${m[2]}/${m[3]}`] : []; } });
    const gridSizes = data.options?.gridSizes ?? TERRAIN_GRID_SIZES;
    let fractionDone = 0;
    const progress = (text, fraction) => { fractionDone = Math.max(fractionDone, fraction); self.postMessage({ type: 'progress', text: offline ? text.replace(/^Downloading /, 'Reading saved ') : text, fraction: fractionDone }); };
    const waterTask = (async () => {
      try { const result = await loadWaterMask(place, { fetchImpl: offline ? store.fetch : undefined, progress: text => progress(text, 0) }); return { water: result.mask,
        waterMetrics: { ...result.metrics, available: !result.metrics.missing.length, observer: null } }; }
      catch (e) { return { water: null, waterMetrics: { available: false, error: e.message } }; }
    })();
    // OpenStreetMap water outlines for the inner rings (an app may pass its
    // own tile template); offline, from the saved area (its TileJSON and
    // tiles; an area saved before they were included has none). Without
    // them the rings keep the DEM contour.
    const osmTask = (async () => {
      try {
        // The buildings' heights, where there are any (else they are guessed).
        const heightsTask = loadHeights(OSM_WATER_RINGS.slice(0, LAMP_RINGS).flatMap(({ zoom }, k) => osmWaterTiles(place, rings[k][1], zoom).map(t => ({ z: zoom, x: t.ux, y: t.y }))), offline ? store.fetch : undefined).catch(() => null);
        const template = data.options?.osmWaterTemplate || await osmWaterTemplate(offline ? store.fetch : undefined), known = await heightsTask;
        // The same tiles' streets give the lamps (nightlights.js), as far out
        // as all tiles were read. A failure there never costs the water.
        const lamps = Array.from({ length: LAMP_RINGS }, () => []), windows = lamps.map(() => []), buildings = lamps.map(() => []), streets = lamps.map(() => []);
        const onTile = ({ ring, z, ux, y }, buffer) => {
          if (!lamps[ring]) return;
          const area = { place, inner: ring ? rings[ring - 1][1] : 0, extent: rings[ring][1] }, tile = { z, x: ux, y };
          try { roadLamps(lamps[ring], area, tile, decodeLayer(buffer, LAMP_LAYER, litRoad, 2)); const houses = decodeLayer(buffer, BUILDING_LAYER, litBuilding); buildingWindows(windows[ring], area, tile, houses, known); buildingOutlines(buildings[ring], area, tile, houses, known);
            streetLines(streets[ring], area, ring, tile, decodeLayer(buffer, LAMP_LAYER, groundStreet, 2)); streetLines(streets[ring], area, ring, tile, decodeLayer(buffer, LAMP_LAYER, p => p.subclass === 'pedestrian'), true); }
          catch { lamps[ring] = null; }
        };
        const result = await loadOsmWater(place, rings.slice(0, OSM_WATER_RINGS.length).map(r => r[1]), { onTile, template, fetchTile: url => store.fetch(url), progress: text => progress(text, 0) });
        let whole = 0; while (whole < LAMP_RINGS && lamps[whole] && !result.metrics.failedRings.includes(whole)) whole++;
        const town = whole ? { extent: rings[whole - 1][1], each: ROAD_LAMP, points: Float32Array.from(lamps.slice(0, whole).flat()), windows: Float32Array.from(windows.slice(0, whole).flat()), buildings: Float32Array.from(buildings.slice(0, whole).flat()), streets: Float32Array.from(streets.slice(0, whole).flat()) } : null;
        return { grids: result.grids, lamps: town, metrics: { ...result.metrics, available: result.grids.some(Boolean) } };
      } catch (e) { return { grids: [], metrics: { available: false, error: e.message } }; }
    })();
    // Lakes in the OSM outlines, and their colours from Sentinel-2 (online;
    // they come with the land cover, which also waits for them).
    const lakesTask = osmTask.then(osm => { try { return osm.grids.some(Boolean) ? findLakes(osm.grids, place) : null; } catch { return null; } });
    const paletteTask = lakesTask.then(async found => {
      if (!found?.lakes.length) return { palette: null, metrics: { lakes: 0, coloured: 0, failed: 0 } };
      try {
        // Offline: the saved area's table of lake colours.
        if (offline) { const osm = await osmTask; return paletteFromTable(await (await store.fetch(LAKE_TABLE_URL)).json(), found.ids, osm.grids, place); }
        // knownLakes: the colours of the view shown nearby, which this one
        // replaces complete, so new lakes may not hold it back for long.
        const osm = await osmTask, memory = lakeMemory(), walking = data.options?.knownLakes;
        const result = await nearbyPalette(found, osm.grids, place, { known: [...(walking || []), ...await memory.read()], ...(walking ? { patience: 3000 } : {}), onSampled: memory.add, fetchTile: url => store.fetch(url) });
        await memory.settled();
        return result;
      }
      catch (e) { return { palette: null, metrics: { lakes: found.lakes.length, coloured: 0, error: e.message } }; }
    });
    const coverTask = (async () => {
      try {
        const result = await helper(COVER_WORKER, { place, rings, sizes: gridSizes.map(s => Math.min(1024, s)), offlineRegion: offline || null,
          scheme: data.options?.landcoverScheme ?? 'current', concurrency: data.options?.concurrency ?? DOWNLOAD_SLOTS }, { progress: text => progress(text, 0) });
        store.markUsed?.(result.urls);
        const coverMetrics = { ...result.metrics, available: result.metrics.failed < result.metrics.tiles / 4 };
        // The lakes' colours travel with the land cover (ring 0's grid).
        const lakes = await paletteTask; coverMetrics.lakes = lakes.metrics; if (lakes.table) coverMetrics.lakeTable = lakes.table;
        if (coverMetrics.available && lakes.palette && result.grids[0]) result.grids[0].lakeColours = lakes.palette;
        return { cover: coverMetrics.available ? result.grids : null, coverMetrics };
      } catch (e) { return { cover: null, coverMetrics: { available: false, error: e.message } }; }
    })();
    const download = async jobs => Promise.all(Array.from({ length: data.options?.concurrency ?? DOWNLOAD_SLOTS }, async () => {
      while (jobs.length) {
        const [z, x, y] = jobs.shift();
        try {
          const t = performance.now();
          const response = await store.fetch(providers.mapterhorn.url(z, x, y));
          if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { unavailable: response.status === 404 });
          const bytesOfTile = await response.arrayBuffer(); bytes += bytesOfTile.byteLength; bytesByZoom[z] = (bytesByZoom[z] || 0) + bytesOfTile.byteLength;
          encoded.set(`${z}/${x}/${y}`, bytesOfTile);
          stages.fetch += performance.now() - t;
        } catch (e) { (e.unavailable ? unavailable : errors).push({ z, x, y, message: e.message }); }
        ++done; progress(store.stats.fetched ? `Downloading terrain… ${done}/${requested} tiles · ${(store.stats.bytes / 1e6).toFixed(1)} MB${store.stats.cached ? ` (${store.stats.cached} already saved)` : ''}` : `Reading saved terrain… ${done}/${requested} tiles`, done / requested * .65);
      }
    }));
    let t0 = performance.now();
    // Experiments may override the mesh budget; the app always uses defaults.
    const divisions = data.options?.divisions ?? TERRAIN_DIVISIONS, angularError = data.options?.angularError ?? .05;
    await download(jobs);
    // Sparse coverage includes absent open-sea tiles at the outermost zoom,
    // not just missing high-resolution regional data. Load lower whole-area
    // levels until a complete baseline is available. Never invent zero heights
    // for a 404: coastal tiles and land retain the provider's own elevations.
    for (let z = rings.at(-1)[0] - 1; z >= 0 && unavailable.some(t => t.z === z + 1); z--) {
      const baseline = tilesFor(place, [[z, 150000]], 150000);
      requested += baseline.length;
      await download(baseline);
    }
    if (offline && !encoded.has('0/0/0')) { requested++; await download([[0, 0, 0]]); }
    stages.download = performance.now() - t0;
    if (errors.length > requested / 4) throw new Error('Could not download enough terrain. Check your connection');
    if (data.options?.strictOffline && errors.length) throw new Error(offline ? 'Saved walking terrain is incomplete. Download this area again.' : 'Some mountain elevation downloads failed. Try again when online.');
    const heights = terrainHeights(), pointGround = await groundAt(encoded, place, heights);
    if (pointGround === null) throw new Error('Elevation at this viewpoint is unavailable');
    // place[2] is the ground elevation (looked up or set by the user); the eye
    // is EYE_HEIGHT above it. Without one, use the terrain model's own ground.
    const eye = (Number.isFinite(place[2]) ? place[2] : pointGround) + EYE_HEIGHT;
    t0 = performance.now();
    // deferCover: land cover (tens of tiles rendered on the fly by the tiler,
    // often the slowest source by far) does not hold the view back. If it is
    // not ready when the meshes are, the surface goes out without it and the
    // classes follow in a 'cover' message.
    const deferCover = !!data.options?.deferCover && !data.options?.strictOffline;
    let coverResult = null; coverTask.then(result => { coverResult = result; });
    const { water, waterMetrics } = await waterTask, osm = await osmTask;
    if (!deferCover) await coverTask;
    stages.waitSources = performance.now() - t0;
    const coverNow = () => coverResult && { cover: coverResult.cover, coverMetrics: coverResult.coverMetrics };
    const { cover, coverMetrics } = coverNow() || { cover: null, coverMetrics: { available: false, pending: true } };
    // Terra saves self-contained panoramas. Coelum retains its existing
    // graceful colour/water fallback; a strict offline download must finish
    // every required source before it can be advertised as complete.
    if (data.options?.strictOffline && (!waterMetrics.available || !coverMetrics?.available || coverMetrics.failed)) throw new Error('Mountain download is incomplete: water or land-cover data is unavailable. Try again when online.');
    const loadMs = performance.now() - started;
    const tileCount = encoded.size;
    const { meshes, denseTriangles, missingVertices, nearField, horizon, samplingCoverage, heightKeys, heightStats } = await buildMeshes({ encoded, place, eye, rings, divisions, gridSizes, angularError, cover, stages, progress, helpers: data.options?.ringHelpers ?? RING_HELPERS });
    encoded.clear();
    t0 = performance.now();
    // Water: each lake's DEM level, searched for near its (coarse) outline.
    if (water) { const result = waterLevels({ water, place, eye, grids: meshes.map(m => m.grid) }); meshes.forEach((m, i) => { m.water = result.maps[i]; }); waterMetrics.bodies = result.metrics;
      // Standing in water only if the DEM at the observer lies at that level.
      const centre = result.maps[0], level = centre.levels[(centre.size >> 1) * centre.size + (centre.size >> 1)] + eye;
      waterMetrics.observer = Number.isFinite(level) && Math.abs(pointGround - level) < WATER_TOLERANCE ? (Math.abs(level) < WATER_TOLERANCE ? 'ocean' : 'lake') : null; }
    // OSM outlines join the level maps of their rings (a ring without
    // Natural Earth water gets an empty level map: OSM water anywhere in it
    // is drawn at the DEM's height).
    const lakes = await lakesTask;
    osm.grids.forEach((grid, i) => {
      const m = meshes[i];
      if (!grid || !m) return;
      m.water ||= { size: 256, extent: m.grid.extent, levels: new Float32Array(256 * 256).fill(NaN) };
      m.water.osm = { size: grid.size, coverage: grid.coverage, ...(lakes?.ids[i] ? { lakes: lakes.ids[i] } : {}) };
    });
    waterMetrics.osm = osm.metrics;
    stages.water = performance.now() - t0;
    const surface = { version: TERRAIN_SURFACE_VERSION, place, eye, pointGround, profile: horizon, meshes, ...(osm.lamps ? { lamps: osm.lamps } : {}), metrics: { source: 'Mapterhorn', geometryRevision:TERRAIN_GEOMETRY_REVISION,eyeHeight:EYE_HEIGHT,gridTexels:meshes.reduce((s,m)=>s+m.grid.heights.length,0), divisions, angularError, denseTriangles, water:waterMetrics, landCover:coverMetrics, bytes, bytesByZoom, stages, rings, tiles: tileCount, requested, errors, unavailable, downloaded: store.stats.bytes, cachedTiles: store.stats.cached, loadMs, buildMs: performance.now() - started - loadMs, triangles: meshes.reduce((s,m)=>s+m.indices.length/3,0), vertices: meshes.reduce((s,m)=>s+m.positions.length/3,0), missingVertices, samplingCoverage, decodedTiles: { cached: heightStats.cached + heights.stats.cached, decoded: heightStats.decoded + heights.stats.decoded }, sourceUrl: 'https://mapterhorn.com/attribution/', nearField, radius:150000 } };
    if (surface.metrics.missingVertices) throw new Error('Terrain surface coverage is incomplete. Try again when online');
    if (data.options?.strictOffline && (surface.profile.some(v => !Number.isFinite(v)) || meshes.some(m => m.grid.heights.some(v => v === 65535)))) throw new Error('Mountain elevation coverage is incomplete. It has not been saved.');
    // Land cover that arrived while the rings were built is attached now.
    const late = !cover && coverNow();
    if (late) { if (late.cover) meshes.forEach((m, i) => { m.cover = late.cover[i]; }); surface.metrics.landCover = late.coverMetrics; }
    const pending = surface.metrics.landCover.pending;
    if (data.options?.retainTiles !== false) await commitTerrainHeights([...heights.keys, ...heightKeys]);
    if (!pending) {
      if (data.options?.retainTiles !== false) await store.commit();
      self.postMessage({ type:'ready', surface }, transfers(surface)); return;
    }
    self.postMessage({ type:'ready', surface, coverPending: true }, transfers(surface));
    const { cover: grids, coverMetrics: later } = await coverTask;
    // One commit, after the land-cover tiles are marked used: pruning first
    // could drop cached tiles the land-cover helper is about to read.
    if (data.options?.retainTiles !== false) await store.commit();
    self.postMessage({ type: 'cover', cover: grids, coverMetrics: later }, grids ? grids.map(g => g.classes.buffer) : []);
  } catch(e) { self.postMessage({type:'error',text:e.message}); }
};

// Decode elevation and construct surfaces off the UI thread. Terminating this
// worker aborts fetches and computation; no app state is written here.
import { providers, tilesFor, tileSampler, resampleGrid, decodeTerrainPixels } from './terrainmodel.js';
import { loadWaterMask, waterLevels, WATER_TOLERANCE } from './terrainwater.js';
import { loadLandcover, savedLandcoverScheme, LANDCOVER_SCHEMES } from './terrainlandcover.js';
import { PANORAMA_RINGS, TERRAIN_GEOMETRY_REVISION, TERRAIN_SURFACE_VERSION, nearFieldFor, EYE_HEIGHT, TERRAIN_GRID_SIZES, TERRAIN_DIVISIONS, makeRing, stitchRings, meshHorizon, packGrid, compactMesh } from './terrainmesh.js';
import { simplifyTerrainRTIN } from './terrainlod.js';
import { terrainTileStore } from './terraintiles.js';
import { terrainDrawGroups } from './terrainlighting.js';
// Ring meshes and height grids from decoded tiles; skyline and draw groups.
// `release`: decoded tiles finer than every remaining ring are dropped as
// soon as the rings that read them are built (fallbacks only go coarser).
async function buildMeshes({ tiles, sample, place, eye, rings, divisions, gridSizes, angularError, cover = null, timed, progress = () => {}, release = false, pause = 0 }) {
  const meshes = [];
  let inner = 0, denseTriangles = 0, missingVertices = 0;
  // Scratch buffers shared by the rings: Safari collects worker garbage late,
  // and fresh buffers per ring (~100 MB each) once took a phone past its
  // memory limit. Two lattices alternate (a ring waits for the next one's
  // seam); compaction copies what is kept.
  const lattice = Math.max(...divisions.map(d => d + 1)) ** 2, values = new Float32Array(lattice), grid = new Float32Array(Math.max(...gridSizes) ** 2);
  const lattices = [new Float32Array(lattice * 3), new Float32Array(lattice * 3)];
  const tile = Math.max(...divisions), rtin = { errors: new Float32Array(lattice), out: new Uint32Array(tile * tile * 6) }, remap = new Int32Array(lattice);
  const simplify = mesh => compactMesh(simplifyTerrainRTIN(mesh, { angularError, scratch: rtin }), { remap });
  for (const [index, [zoom, extent]] of rings.entries()) {
    progress(`Building terrain… ${extent / 1000} km`, .65 + .03 * meshes.length);
    const size = gridSizes[index], n = divisions[index] + 1;
    const heights = timed('resample', () => resampleGrid({ tiles, place, zoom, extent, size: n, eye, fallback: sample, corners: true, out: values }));
    const mesh = timed('mesh', () => makeRing({ place: [place[0], place[1], eye], extent, inner, divisions: divisions[index], values: heights, positions: lattices[index % 2], triangles: false }));
    const gridValues = timed('resample', () => resampleGrid({ tiles, place, zoom, extent, size, eye, fallback: sample, out: grid }));
    mesh.grid = timed('pack', () => packGrid(gridValues, extent, size));
    if (cover) mesh.cover = cover[index];
    denseTriangles += mesh.indices.length ? mesh.indices.length / 3 : 2 * divisions[index] ** 2 * (1 - (inner / extent) ** 2); missingVertices += mesh.missing;
    if (meshes.length) {
      // Only two dense lattices need coexist. Once its outer seam is
      // stitched, the previous ring can be simplified and compacted now.
      const last = meshes.length - 1;
      timed('stitch', () => stitchRings([meshes[last], mesh]));
      meshes[last] = timed('simplify', () => simplify(meshes[last]));
    }
    meshes.push(mesh); inner = extent;
    // A pause between rings lets Safari collect the last ring's garbage
    // (it collects late in a busy worker, and the peak decides a crash).
    if (pause) await new Promise(resolve => setTimeout(resolve, pause));
    if (release && index + 1 < rings.length) {
      const needed = Math.max(...rings.slice(index + 1).map(([z]) => z));
      for (const key of [...tiles.keys()]) if (Number(key.slice(0, key.indexOf('/'))) > needed) tiles.delete(key);
    }
  }
  const last = meshes.length - 1;
  meshes[last] = timed('simplify', () => simplify(meshes[last]));
  if (pause) await new Promise(resolve => setTimeout(resolve, pause));
  progress('Tracing the mountain surface horizon…',.85);
  const nearField = nearFieldFor(meshes[0].grid), horizon = timed('horizon', () => meshHorizon(meshes, { nearField }));
  timed('groups', () => { for (const mesh of meshes) { const grouped = terrainDrawGroups({ vertices: mesh.positions, indices: mesh.indices }, 32, 3); mesh.indices = grouped.indices; mesh.groups = grouped.groups; } });
  return { meshes, denseTriangles, missingVertices, nearField, horizon };
}
const transfers = surface => [surface.profile.buffer, ...surface.meshes.flatMap(m => [m.positions.buffer, m.indices.buffer, m.grid.heights.buffer, ...(m.water ? [m.water.levels.buffer] : []), ...(m.cover ? [m.cover.classes.buffer] : [])])];
// Post a provisional surface (`preview: true`) from the tiles so far. It is
// never stored; any failure just leaves the page waiting for the full one.
async function postPreview({ tiles, place, rings, divisions, gridSizes, angularError }) {
  try {
    const started = performance.now(), sample = tileSampler(tiles, false, true), ground = sample(place[0], place[1], 14);
    if (ground === null) return;
    const eye = (Number.isFinite(place[2]) ? place[2] : ground) + EYE_HEIGHT, quarter = sizes => sizes.map(n => Math.max(32, n / 4));
    const built = await buildMeshes({ tiles, sample, place, eye, rings, divisions: quarter(divisions), gridSizes: quarter(gridSizes), angularError, timed: (stage, fn) => fn() });
    if (built.missingVertices) return;
    const surface = { version: TERRAIN_SURFACE_VERSION, preview: true, place, eye, pointGround: ground, profile: built.horizon, meshes: built.meshes,
      metrics: { source: 'Mapterhorn', preview: true, geometryRevision: TERRAIN_GEOMETRY_REVISION, eyeHeight: EYE_HEIGHT, rings, missingVertices: 0, nearField: built.nearField, radius: 150000, buildMs: performance.now() - started,
        triangles: built.meshes.reduce((s, m) => s + m.indices.length / 3, 0), sourceUrl: 'https://mapterhorn.com/attribution/' } };
    self.postMessage({ type: 'preview', surface }, transfers(surface));
  } catch { /* no preview */ }
}
// Parallel requests per source. Both tile servers are latency-bound (about a
// second per request), not bandwidth-bound.
const DOWNLOAD_SLOTS = 8;
// Milliseconds between ring builds (and before the final stage): in WebKit
// the build peaked at 0.75–0.95 GB without them, 0.70–0.73 GB with them.
const BUILD_PAUSE = 40;
self.onmessage = async ({ data }) => {
  try {
    const started = performance.now(), { place } = data;
    // Experiments may override the ring zooms; the app always uses defaults.
    const rings = data.options?.rings ?? PANORAMA_RINGS;
    // Per-stage timings (ms). Fetch and decode are summed over the parallel
    // download slots; the others are wall time in this worker.
    const stages = { fetch: 0, decode: 0, download: 0, waitSources: 0, resample: 0, mesh: 0, pack: 0, stitch: 0, simplify: 0, horizon: 0, groups: 0, water: 0 }, bytesByZoom = {};
    const timed = (stage, fn) => { const t = performance.now(), value = fn(); stages[stage] += performance.now() - t; return value; };
    const tiles = new Map(), jobs = tilesFor(place, rings, 150000), errors = [], unavailable = [];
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
    // With a preview, its 18 tiles get the connection first: land cover and
    // water wait for them (on a phone they otherwise delayed it by seconds).
    const previewing = !!data.options?.preview;
    let releaseSources = () => {};
    const sourcesGate = previewing ? new Promise(resolve => { releaseSources = resolve; }) : null;
    const waterTask = (async () => {
      await sourcesGate;
      try { const result = await loadWaterMask(place, { fetchImpl: offline ? store.fetch : undefined, progress: text => progress(text, 0) }); return { water: result.mask,
        waterMetrics: { ...result.metrics, available: !result.metrics.missing.length, observer: null } }; }
      catch (e) { return { water: null, waterMetrics: { available: false, error: e.message } }; }
    })();
    const coverTask = (async () => {
      await sourcesGate;
      try {
        const canvas = new OffscreenCanvas(256, 256), g = canvas.getContext('2d', { willReadFrequently: true });
        g.globalCompositeOperation = 'copy';
        const decode = async blob => {
          const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
          if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) { canvas.width = bitmap.width; canvas.height = bitmap.height; g.globalCompositeOperation = 'copy'; }
          g.drawImage(bitmap, 0, 0); bitmap.close(); return g.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const scheme = offline ? await savedLandcoverScheme(place, store.fetch) : LANDCOVER_SCHEMES[data.options?.landcoverScheme ?? 'current'];
        const result = await loadLandcover({ fetchImpl: store.fetch, place, rings, scheme,
          sizes: gridSizes.map(s => Math.min(1024, s)), decode, concurrency: data.options?.concurrency ?? DOWNLOAD_SLOTS, progress: text => progress(text, 0) });
        const coverMetrics = { ...result.metrics, available: result.metrics.failed < result.metrics.tiles / 4 };
        return { cover: coverMetrics.available ? result.grids : null, coverMetrics };
      } catch (e) { return { cover: null, coverMetrics: { available: false, error: e.message } }; }
    })();
    const download = async jobs => Promise.all(Array.from({ length: data.options?.concurrency ?? DOWNLOAD_SLOTS }, async () => {
      const canvas = new OffscreenCanvas(512, 512), g = canvas.getContext('2d', { willReadFrequently: true });
      g.globalCompositeOperation = 'copy';
      while (jobs.length) {
        const [z, x, y] = jobs.shift();
        try {
          let t = performance.now();
          const response = await store.fetch(providers.mapterhorn.url(z, x, y));
          if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { unavailable: response.status === 404 });
          const blob = await response.blob(); bytes += blob.size; bytesByZoom[z] = (bytesByZoom[z] || 0) + blob.size;
          stages.fetch += performance.now() - t; t = performance.now();
          const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
          const size = bitmap.width;
          if (size !== 512 || bitmap.height !== size) { bitmap.close(); throw new Error('Unexpected tile dimensions'); }
          g.drawImage(bitmap, 0, 0); bitmap.close();
          tiles.set(`${z}/${x}/${y}`, decodeTerrainPixels(g.getImageData(0, 0, size, size).data, size));
          stages.decode += performance.now() - t;
        } catch (e) { (e.unavailable ? unavailable : errors).push({ z, x, y, message: e.message }); }
        ++done; progress(store.stats.fetched ? `Downloading terrain… ${done}/${requested} tiles · ${(store.stats.bytes / 1e6).toFixed(1)} MB${store.stats.cached ? ` (${store.stats.cached} already saved)` : ''}` : `Reading saved terrain… ${done}/${requested} tiles`, done / requested * .65);
      }
    }));
    let t0 = performance.now();
    // Experiments may override the mesh budget; the app always uses defaults.
    const divisions = data.options?.divisions ?? TERRAIN_DIVISIONS, angularError = data.options?.angularError ?? .05;
    if (previewing) {
      // A coarse preview first: every ring two zooms coarser (18 tiles at
      // Riva, 8 of them reused below), a quarter of the mesh and grid sizes,
      // no land cover or water. The rest downloads while it is built.
      const previewRings = rings.map(([z, e]) => [Math.max(0, z - 2), e]), previewJobs = tilesFor(place, previewRings, 150000);
      const keys = new Set(previewJobs.map(j => j.join('/'))), rest = jobs.filter(j => !keys.has(j.join('/')));
      requested = previewJobs.length + rest.length;
      await download(previewJobs);
      // Preview-only tiles that failed are not failures of the surface.
      const needed = new Set(jobs.map(j => j.join('/')));
      for (const list of [errors, unavailable]) for (let i = list.length - 1; i >= 0; i--) if (!needed.has(`${list[i].z}/${list[i].x}/${list[i].y}`)) list.splice(i, 1);
      releaseSources();
      const remaining = download(rest);
      // Even from the local cache, decoding and building take many seconds
      // on a phone, so the preview is always posted.
      await postPreview({ tiles, place, rings: previewRings, divisions, gridSizes, angularError });
      await remaining;
    } else await download(jobs);
    // Sparse coverage includes absent open-sea tiles at the outermost zoom,
    // not just missing high-resolution regional data. Load lower whole-area
    // levels until a complete baseline is available. Never invent zero heights
    // for a 404: coastal tiles and land retain the provider's own elevations.
    for (let z = rings.at(-1)[0] - 1; z >= 0 && unavailable.some(t => t.z === z + 1); z--) {
      const baseline = tilesFor(place, [[z, 150000]], 150000);
      requested += baseline.length;
      await download(baseline);
    }
    if (offline && !tiles.has('0/0/0')) { requested++; await download([[0, 0, 0]]); }
    stages.download = performance.now() - t0;
    if (errors.length > requested / 4) throw new Error('Could not download enough terrain. Check your connection');
    if (data.options?.strictOffline && errors.length) throw new Error(offline ? 'Saved walking terrain is incomplete. Download this area again.' : 'Some mountain elevation downloads failed. Try again when online.');
    const sample = tileSampler(tiles, false, true), pointGround = sample(place[0], place[1], 14);
    if (pointGround === null) throw new Error('Elevation at this viewpoint is unavailable');
    // place[2] is the ground elevation (looked up or set by the user); the eye
    // is EYE_HEIGHT above it. Without one, use the terrain model's own ground.
    const eye = (Number.isFinite(place[2]) ? place[2] : pointGround) + EYE_HEIGHT;
    t0 = performance.now();
    const [{ water, waterMetrics }, { cover, coverMetrics }] = await Promise.all([waterTask, coverTask]);
    stages.waitSources = performance.now() - t0;
    // Terra saves self-contained panoramas. Coelum retains its existing
    // graceful colour/water fallback; a strict offline download must finish
    // every required source before it can be advertised as complete.
    if (data.options?.strictOffline && (!waterMetrics.available || !coverMetrics.available || coverMetrics.failed)) throw new Error('Mountain download is incomplete: water or land-cover data is unavailable. Try again when online.');
    const loadMs = performance.now() - started;
    const tileCount = tiles.size;
    const { meshes, denseTriangles, missingVertices, nearField, horizon } = await buildMeshes({ tiles, sample, place, eye, rings, divisions, gridSizes, angularError, cover, timed, progress, release: true, pause: data.options?.pause ?? BUILD_PAUSE });
    tiles.clear();
    t0 = performance.now();
    // Water: each lake's DEM level, searched for near its (coarse) outline.
    if (water) { const result = waterLevels({ water, place, eye, grids: meshes.map(m => m.grid) }); meshes.forEach((m, i) => { m.water = result.maps[i]; }); waterMetrics.bodies = result.metrics;
      // Standing in water only if the DEM at the observer lies at that level.
      const centre = result.maps[0], level = centre.levels[(centre.size >> 1) * centre.size + (centre.size >> 1)] + eye;
      waterMetrics.observer = Number.isFinite(level) && Math.abs(pointGround - level) < WATER_TOLERANCE ? (Math.abs(level) < WATER_TOLERANCE ? 'ocean' : 'lake') : null; }
    stages.water = performance.now() - t0;
    const surface = { version: TERRAIN_SURFACE_VERSION, place, eye, pointGround, profile: horizon, meshes, metrics: { source: 'Mapterhorn', geometryRevision:TERRAIN_GEOMETRY_REVISION,eyeHeight:EYE_HEIGHT,gridTexels:meshes.reduce((s,m)=>s+m.grid.heights.length,0), divisions, angularError, denseTriangles, water:waterMetrics, landCover:coverMetrics, bytes, bytesByZoom, stages, rings, tiles: tileCount, requested, errors, unavailable, downloaded: store.stats.bytes, cachedTiles: store.stats.cached, loadMs, buildMs: performance.now() - started - loadMs, triangles: meshes.reduce((s,m)=>s+m.indices.length/3,0), vertices: meshes.reduce((s,m)=>s+m.positions.length/3,0), missingVertices, samplingCoverage: sample.stats, sourceUrl: 'https://mapterhorn.com/attribution/', nearField, radius:150000 } };
    if (surface.metrics.missingVertices) throw new Error('Terrain surface coverage is incomplete. Try again when online');
    if (data.options?.strictOffline && (surface.profile.some(v => !Number.isFinite(v)) || meshes.some(m => m.grid.heights.some(v => v === 65535)))) throw new Error('Mountain elevation coverage is incomplete. It has not been saved.');
    if (data.options?.retainTiles !== false) await store.commit();
    self.postMessage({ type:'ready', surface }, transfers(surface));
  } catch(e) { self.postMessage({type:'error',text:e.message}); }
};

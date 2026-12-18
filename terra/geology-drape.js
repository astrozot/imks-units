// Geological colours for the panorama's ground: the geological map's tiles
// (drawn by the service worker, see geology-tiles.js) resampled onto each
// terrain ring, as land cover is. 'rocks': one rock-type palette everywhere
// ('rocks-full' tiles: the national rock maps over Macrostrat's units);
// 'maps': each survey's own map and colours. Online only; the tiles stay in
// the service worker's recently-viewed geology cache.
import { tilesForRing } from '../js/terrainlandcover.js';
import { PANORAMA_RINGS } from '../js/terrainmesh.js';

export const DRAPE_STYLES = Object.freeze({ rocks: 'rocks-full', maps: 'geology' });
// Tile zoom per ring (rings of 1, 4, 16, 64 and 150 km): 512-px tiles a
// little finer than each ring's texels, and at most ~16 tiles a ring. The
// maps' own scales (1:25,000 to 1:1,000,000) are coarser still.
export const DRAPE_ZOOMS = Object.freeze([13, 12, 11, 9, 8]);
const TILE = 512;

// → [{ size, rgba }] per ring (RGBA rows like the land-cover grids; alpha 0
// where no map covers the ground). Throws when nothing could be loaded.
export async function loadGeologyDrape(surface, style, { signal, concurrency = 6 } = {}) {
  const kind = DRAPE_STYLES[style];
  if (!kind) throw new Error(`Unknown geology style ${style}`);
  if (!navigator.serviceWorker?.controller) throw new Error('reload Terra once online first');
  const place = surface.place, rings = surface.metrics?.rings ?? PANORAMA_RINGS;
  const sizes = surface.meshes.map(m => m.cover?.size ?? Math.min(1024, m.grid?.size ?? 1024));
  const jobs = new Map();
  // Keyed by the wrapped tile, as resampleTexels looks tiles up.
  rings.forEach(([, extent], r) => { for (const job of tilesForRing(place, DRAPE_ZOOMS[r], extent).values()) jobs.set(job.join('/'), job); });
  const queue = [...jobs], tiles = [];
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (queue.length) {
      signal?.throwIfAborted();
      const [key, [z, x, y]] = queue.shift();
      try {
        const response = await fetch(new URL(`tiles/auto/${kind}/${z}/${x}/${y}`, location.href), { signal });
        if (response.ok) tiles.push([key, await response.blob()]);
      } catch (error) { if (signal?.aborted) throw error; }
    }
  }));
  if (!tiles.length) throw new Error('no geological map could be loaded');
  return resample({ place, rings, sizes, tiles }, signal);
}

function resample(payload, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./geology-drape-worker.js', import.meta.url), { type: 'module' });
    const finish = (fn, value) => { signal?.removeEventListener('abort', abort); worker.terminate(); fn(value); };
    const abort = () => finish(reject, signal.reason);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = event => finish(reject, new Error(event.message || 'Geological colours failed'));
    worker.onmessage = ({ data }) => data.error ? finish(reject, new Error(data.error)) : finish(resolve, data.grids);
    worker.postMessage({ ...payload, zooms: DRAPE_ZOOMS, tileSize: TILE });
  });
}

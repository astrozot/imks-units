// Offline areas: the chart tiles (z0–14, through Terra's relay), depth tiles
// (z7–10) and seamark cells of a box, stored in the 'aqua-saved' cache under
// the service worker's own URLs, which it consults first. The list of areas
// lives in localStorage; tiles shared by several areas stay until the last
// of them is removed.
import { TILE_RELAY, DEPTH_REVISION } from './config.js';
import { cellsFor, cellKey } from './seamarks.js';

export const SAVED = 'aqua-saved';
const BASE_MAX = 14, DEPTH_MIN = 7, DEPTH_MAX = 10, MAX_TILES = 12000;
const RAD = Math.PI / 180;
const tileX = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const tileY = (lat, z) => Math.floor((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z);
const scope = () => new URL('./', location.href).href;

export function areaBounds([lon, lat], km) {
  const dLat = km / 111.32, dLon = km / (111.32 * Math.cos(lat * RAD));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}
function tilesIn([w, s, e, n], z) {
  const out = [];
  for (let x = tileX(w, z); x <= tileX(e, z); x++) for (let y = tileY(n, z); y <= tileY(s, z); y++) out.push([z, x, y]);
  return out;
}
// Every file an area needs: { base: [[z,x,y]], depth: [[z,x,y]], cells: [[x,y]] },
// at most MAX_TILES base tiles (large areas stop at z13).
export function plan(bounds) {
  let base = [], maxZoom = BASE_MAX;
  for (let z = 0; z <= BASE_MAX; z++) base.push(...tilesIn(bounds, z));
  if (base.length > MAX_TILES) { maxZoom = 13; base = base.filter(([z]) => z <= 13); }
  const depth = [];
  for (let z = DEPTH_MIN; z <= DEPTH_MAX; z++) depth.push(...tilesIn(bounds, z));
  return { base, depth, cells: cellsFor(bounds), maxZoom };
}
export const keysOf = p => [
  ...p.base.map(([z, x, y]) => `${scope()}tiles/auto/base/${z}/${x}/${y}`),
  ...p.depth.flatMap(([z, x, y]) => [`${scope()}tiles/auto/depth/${z}/${x}/${y}`, `${scope()}tiles/auto/depthc/${z}/${x}/${y}`]),
  ...p.cells.map(([x, y]) => `${scope()}seamarks/${cellKey(x, y)}.json`)];
export const estimate = p => ({ files: p.base.length + 2 * p.depth.length + p.cells.length, bytes: p.base.length * 25e3 + p.depth.length * 200e3 + p.cells.length * 150e3 });

const AREAS = 'aqua:areas';
export const listAreas = () => { try { return JSON.parse(localStorage.getItem(AREAS)) || []; } catch { return []; } };
const storeAreas = areas => localStorage.setItem(AREAS, JSON.stringify(areas));
export const areaAt = ([lat, lon]) => listAreas().find(a => lon >= a.bounds[0] && lon <= a.bounds[2] && lat >= a.bounds[1] && lat <= a.bounds[3]);

async function fetchOk(url, signal, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal });
      if (r.ok || r.status === 204 || r.status === 404) return r;
      throw new Error(`HTTP ${r.status}`);
    } catch (error) {
      if (signal.aborted || i + 1 >= tries) throw error;
      await new Promise(res => setTimeout(res, 800 * (i + 1)));
    }
  }
}

// Downloads and stores an area; progress(done, total, bytes).
export async function saveArea({ name, bounds, signal, progress = () => {} }) {
  const p = plan(bounds), cache = await caches.open(SAVED), base = scope();
  const meta = await (await fetchOk(`${TILE_RELAY}/tilejson`, signal)).json();
  const version = /\/planet\/([^/]+)\/\{z\}/.exec(meta.tiles?.[0] || '')?.[1];
  if (!version) throw new Error('The map source did not answer as expected. Try again later.');
  const jobs = [
    ...p.base.map(([z, x, y]) => ({ key: `${base}tiles/auto/base/${z}/${x}/${y}`, url: `${TILE_RELAY}/tiles/${version}/${z}/${x}/${y}.pbf`, kind: 'base' })),
    // Depth tiles and seamark cells through the service worker, which builds and keeps them.
    ...p.depth.flatMap(([z, x, y]) => ['depth', 'depthc'].map(kind => ({ key: `${base}tiles/auto/${kind}/${z}/${x}/${y}`, url: `${base}tiles/auto/${kind}/${z}/${x}/${y}`, kind }))),
    ...p.cells.map(([x, y]) => ({ key: `${base}seamarks/${cellKey(x, y)}.json`, url: `${base}seamarks/${cellKey(x, y)}.json`, kind: 'cell' }))];
  let done = 0, bytes = 0, next = 0;
  const failed = [];
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      const kept = await cache.match(job.key), depth = job.kind === 'depth' || job.kind === 'depthc';
      if (!kept || (depth && kept.headers.get('X-Aqua-Depth') !== DEPTH_REVISION)) {
        try {
          const r = await fetchOk(job.url, signal);
          if (r.ok) {
            const data = await r.arrayBuffer(); bytes += data.byteLength;
            const headers = { 'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream' };
            if (depth) headers['X-Aqua-Depth'] = r.headers.get('X-Aqua-Depth') || '';
            await cache.put(job.key, new Response(data, { headers }));
          } else if (r.status !== 404) failed.push(job);
        } catch (error) { if (signal.aborted) throw error; failed.push(job); }
      }
      progress(++done, jobs.length, bytes);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  // A few chart tiles may fail (the map degrades locally). Depths and
  // seamarks are the chart's safety content: any failure fails the save.
  const lost = kind => failed.filter(job => kind.includes(job.kind)).length;
  const missing = [lost(['base']) > p.base.length * 0.02 && `${lost(['base'])} chart tiles`, lost(['depth', 'depthc']) && `${lost(['depth', 'depthc'])} depth tiles`, lost(['cell']) && `${lost(['cell'])} seamark cells`].filter(Boolean);
  if (missing.length) throw new Error(`${missing.join(', ')} could not be downloaded. Try again; files already saved are kept.`);
  const area = { id: crypto.randomUUID(), name, bounds, created: Date.now(), bytes, files: jobs.length, maxZoom: p.maxZoom };
  storeAreas([...listAreas(), area]);
  navigator.serviceWorker?.controller?.postMessage({ type: 'saved-changed' });
  return area;
}

// Removes an area and the files no other area needs.
export async function removeArea(id) {
  const areas = listAreas(), area = areas.find(a => a.id === id);
  if (!area) return;
  const rest = areas.filter(a => a.id !== id), keep = new Set(rest.flatMap(a => keysOf(plan(a.bounds))));
  const cache = await caches.open(SAVED);
  for (const key of keysOf(plan(area.bounds))) if (!keep.has(key)) await cache.delete(key);
  storeAreas(rest);
  navigator.serviceWorker?.controller?.postMessage({ type: 'saved-changed' });
}

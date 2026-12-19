// The shared cache of saved files (see tile-store.js): writing, reusing,
// removing what no saved area lists any more, and moving areas saved before it
// existed (one cache per area) into it.
import './trails.js';
import './tile-store.js';
import { read, saveTileRegion } from './storage.js';
import { SAVED_TILES, savedEntry, sourceHash, packageOnly, terrainCacheName } from './terrain-source.js';

const { key: savedKey, entryKey, tileVersion, mapVersions } = globalThis.TerraStore;
export { savedKey, entryKey, tileVersion, mapVersions };
// An OpenFreeMap tile's address: its snapshot version and z/x/y.
const PLANET = /^https:\/\/tiles\.openfreemap\.org\/planet\/([a-zA-Z0-9_]+)\/(\d+\/\d+\/\d+)\.pbf$/;
export const planetTile = url => { const m = PLANET.exec(String(url)); return m ? { version: m[1], key: m[2] } : null; };
// Every snapshot an area's tiles come from: its map's and its panoramas' water outlines'.
export const areaSnapshots = region => newestFirst([...mapVersions(region), ...(region.terrain?.resources || []).map(r => planetTile(r.url)?.version).filter(Boolean)]);
// Snapshot versions are dated (20250604_231001_pt): newest sorts last.
export const newestFirst = versions => [...new Set(versions)].sort().reverse();

// The snapshots under which saved areas (maps and panorama water outlines)
// hold each map tile: z/x/y → versions, newest first.
export async function savedMapVersions(records) {
  const versions = new Map(), add = (key, version) => { const list = versions.get(key); if (!list) versions.set(key, [version]); else if (!list.includes(version)) list.push(version); };
  for (const region of records || await read('regions')) {
    if (region.type === 'tiles' && region.store === 'shared') for (const t of region.inventory) if (t.kind === 'base') add(t.key, tileVersion(region, t));
    for (const resource of region.terrain?.resources || []) { const tile = planetTile(resource.url); if (tile) add(tile.key, tile.version); }
  }
  for (const [key, list] of versions) versions.set(key, newestFirst(list));
  return versions;
}
// A map tile already saved: under `current` if it is there, else under the
// newest earlier snapshot that holds it (a map tile hardly changes between
// snapshots, and "Update map" refreshes them). → { version, kept } or null.
export async function reuseMapTile(writer, versions, key, current, options) {
  for (const version of [current, ...(versions.get(key) || []).filter(v => v !== current)]) {
    const kept = await writer.reuse(savedKey('base', key, version), options);
    if (kept) return { version, kept };
  }
  return null;
}
export const sharedTiles = () => caches.open(SAVED_TILES);
// Downloads hold this lock (shared: several can run); the sweep takes it
// exclusively and only when free, so it never removes files a download in any
// tab has written or reused but not yet committed.
const LOCK = 'terra-saved-tiles';
export const holdingStore = fn => navigator.locks ? navigator.locks.request(LOCK, { mode: 'shared' }, fn) : fn();
const whenFree = fn => navigator.locks ? navigator.locks.request(LOCK, { mode: 'exclusive', ifAvailable: true }, lock => lock ? fn() : false) : fn();

// A file of a download: reused when another area already saved it intact (no
// request), otherwise written by `put`.
export function savedWriter(cache) {
  return {
    async reuse(url, { okOnly = true } = {}) {
      const kept = await savedEntry(cache, url);
      return kept && (!okOnly || kept.response.ok) ? { status: kept.status, bytes: kept.bytes, sha256: kept.sha256 } : null;
    },
    async put(url, data, headers = {}, status = 200) {
      const sha256 = await sourceHash(data), all = new Headers(headers);
      all.set('x-terra-sha256', sha256); all.delete('Content-Encoding'); all.delete('Content-Length');
      await cache.put(url, new Response(data, { status, headers: all }));
      return { status, bytes: data.byteLength, sha256 };
    },
  };
}

// The URLs every saved area lists. Imported archives keep their maps in
// IndexedDB, but can have a panorama package.
async function listed() {
  const keep = new Set();
  for (const region of await read('regions')) {
    if (region.type === 'tiles' && region.store === 'shared') for (const t of region.inventory) keep.add(new URL(entryKey(region, t)).href);
    for (const resource of region.terrain?.resources || []) keep.add(new URL(resource.url).href);
  }
  return keep;
}
// Removes files no saved area lists (after Remove, a failed or cancelled
// download, a replaced panorama package). Skipped while a download runs; the
// next one (or the next start) catches up.
export function sweepSavedTiles() {
  return whenFree(async () => {
    const keep = await listed(), cache = await sharedTiles();
    let removed = 0;
    for (const request of await cache.keys()) if (!keep.has(request.url)) { await cache.delete(request); removed++; }
    return removed;
  });
}

// Areas saved with one cache per area are moved into the shared cache once.
// Until an area is moved, its old cache is still read. Each step can be
// interrupted: files are copied first, then the record changes, then the old
// copies go.
const legacyURL = (id, kind, tile) => new URL(`tiles/${id}/${kind}/${tile}`, import.meta.url).href;
async function adopt(shared, url, response) {
  // The same file saved by another area: use that copy (and its hash).
  const kept = await savedEntry(shared, url);
  if (kept) return { status: kept.status, bytes: kept.bytes, sha256: kept.sha256 };
  const data = await response.arrayBuffer(), headers = new Headers(response.headers);
  headers.set('x-terra-sha256', await sourceHash(data));
  await shared.put(url, new Response(data, { status: response.status, headers }));
  return null; // its record is unchanged (a damaged copy still fails Check)
}
export function migrateSavedAreas({ progress = () => {} } = {}) {
  return whenFree(async () => {
    const shared = await sharedTiles(), moved = [];
    for (const region of await read('regions')) {
      const tiles = region.type === 'tiles' && region.store !== 'shared', pkg = region.terrain?.resources && !region.terrain.shared ? region.terrain : null;
      if (!tiles && !pkg) continue;
      progress(`Updating offline storage: “${region.name}”…`);
      if (tiles) {
        const legacy = await caches.open(`terra-region-${region.id}`);
        for (const tile of region.inventory) {
          const response = await legacy.match(legacyURL(region.id, tile.kind, tile.key)); if (!response) continue;
          const kept = await adopt(shared, entryKey(region, tile), response);
          if (kept) Object.assign(tile, { bytes: kept.bytes, sha256: kept.sha256 });
        }
        region.store = 'shared';
      }
      const copied = [];
      if (pkg) {
        const own = await caches.open(terrainCacheName(pkg.id));
        for (const resource of pkg.resources) {
          if (packageOnly(resource.url)) continue;
          const response = await own.match(resource.url); if (!response) continue;
          const kept = await adopt(shared, resource.url, response);
          if (kept) Object.assign(resource, kept);
          copied.push(resource.url);
        }
        pkg.shared = true;
      }
      await saveTileRegion(region);
      if (tiles) await caches.delete(`terra-region-${region.id}`);
      if (pkg) { const own = await caches.open(terrainCacheName(pkg.id)); for (const url of copied) await own.delete(url); }
      moved.push(region.id);
    }
    return moved;
  });
}

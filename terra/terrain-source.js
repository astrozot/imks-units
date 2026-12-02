// Regional source caches are independent of Coelum's bounded tile cache.
// Rebuilding a landscape must NEVER fall through to a network fetch.
export const TERRAIN_PACKAGE_VERSION = 1;
export const terrainCacheName = id => {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Invalid offline terrain package');
  return `terra-terrain-${id}`;
};
export const sourceHash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
export function containsPosition(bounds, place) {
  return Array.isArray(bounds) && Number.isFinite(place?.[0]) && Number.isFinite(place?.[1]) && place[1] >= bounds[0] && place[1] <= bounds[2] && place[0] >= bounds[1] && place[0] <= bounds[3];
}
export async function offlineTerrainStore(id) {
  const cache = await caches.open(terrainCacheName(id)), checked = new Set();
  const stats = { cached: 0, fetched: 0, bytes: 0 };
  return {
    stats,
    async fetch(input) {
      const url = String(input), response = await cache.match(url);
      if (!response) throw new Error('Required offline terrain data is missing. Download walking terrain for this area again.');
      if (!checked.has(url)) {
        const digest = response.headers.get('x-terra-sha256');
        if (!digest || await sourceHash(await response.clone().arrayBuffer()) !== digest) throw new Error('Saved terrain data failed its integrity check. Download walking terrain for this area again.');
        checked.add(url);
      }
      stats.cached++; return response;
    },
    async commit() {},
  };
}
export async function verifyTerrainPackage(pkg, { signal, progress = () => {} } = {}) {
  if (pkg?.version !== TERRAIN_PACKAGE_VERSION || !pkg.resources?.length) throw new Error('This area needs an updated walking terrain download.');
  const cache = await caches.open(terrainCacheName(pkg.id)); let done = 0;
  for (const resource of pkg.resources) {
    signal?.throwIfAborted();
    const response = await cache.match(resource.url);
    if (!response || response.status !== resource.status) throw new Error('Offline walking terrain is incomplete. Download it again.');
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== resource.bytes || await sourceHash(bytes) !== resource.sha256) throw new Error('Offline walking terrain failed verification. Download it again.');
    progress(`Checking walking terrain… ${++done}/${pkg.resources.length}`);
  }
  return true;
}

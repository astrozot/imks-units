// Regional source caches are independent of Coelum's bounded tile cache.
// Rebuilding a landscape must NEVER fall through to a network fetch.
export const TERRAIN_PACKAGE_VERSION = 1;
// Files of all saved areas live in one cache keyed by their source URL, so
// overlapping areas store each file once (the name is repeated in
// tile-store.js for the service worker). A file stays while any saved area
// lists it. Catalogue indexes change between releases: each panorama package
// keeps the ones it was planned with in its own small cache.
export const SAVED_TILES = 'terra-saved';
// Kept in each package's own cache: catalogue indexes, the water outlines'
// TileJSON (it pins their snapshot) and the area's lake colours.
// The water outlines' map tiles another area saved from an earlier snapshot
// are reused: OSM_VERSIONS_URL lists them (z/x/y → version), and the store
// reads those instead of the TileJSON's snapshot.
export const OSM_VERSIONS_URL = 'https://imks.invalid/terra/osm-versions.json';
const PACKAGE_FILES = new Set(['https://tiles.openfreemap.org/planet', 'https://imks.invalid/terra/lake-colours.json', OSM_VERSIONS_URL]);
const PLANET = /^(https:\/\/tiles\.openfreemap\.org\/planet\/)([a-zA-Z0-9_]+)\/(\d+\/\d+\/\d+)\.pbf$/;
// The versions file of a package whose TileJSON names snapshot `version`
// (null when every water tile is from it).
export function osmVersionsFile(resources, version) {
  const tiles = {};
  for (const { url } of resources) { const m = PLANET.exec(url); if (m && m[2] !== version) tiles[m[3]] = m[2]; }
  return Object.keys(tiles).length ? new Response(JSON.stringify({ version: 1, tiles }), { headers: { 'content-type': 'application/json' } }) : null;
}
export const packageOnly = url => new URL(url).pathname.endsWith('/index.json') || PACKAGE_FILES.has(String(url));
// A file another area already saved, if intact. It is reused as it is: its
// hash may differ from today's source, but every area listing it agrees.
export async function savedEntry(cache, url) {
  const response = await cache.match(url); if (!response) return null;
  const data = await response.clone().arrayBuffer(), sha256 = await sourceHash(data);
  return response.headers.get('x-terra-sha256') === sha256 ? { response, status: response.status, bytes: data.byteLength, sha256 } : null;
}
export const terrainCacheName = id => {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Invalid offline terrain package');
  return `terra-terrain-${id}`;
};
export const sourceHash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
export function containsPosition(bounds, place) {
  return Array.isArray(bounds) && Number.isFinite(place?.[0]) && Number.isFinite(place?.[1]) && place[1] >= bounds[0] && place[1] <= bounds[2] && place[0] >= bounds[1] && place[0] <= bounds[3];
}
// The package's own cache first (its catalogues; everything, for packages
// saved before the shared cache), then the shared one.
async function packageReader(id) {
  const own = await caches.open(terrainCacheName(id)), shared = await caches.open(SAVED_TILES);
  return async url => (await own.match(url)) || shared.match(url);
}
export async function offlineTerrainStore(id) {
  const match = await packageReader(id), checked = new Set();
  const stats = { cached: 0, fetched: 0, bytes: 0 };
  let versions;
  const resolve = async url => {
    const m = PLANET.exec(url); if (!m) return url;
    versions ??= await match(OSM_VERSIONS_URL).then(r => r?.json()).then(j => j?.tiles || {}).catch(() => ({}));
    return versions[m[3]] ? `${m[1]}${versions[m[3]]}/${m[3]}.pbf` : url;
  };
  return {
    stats,
    async fetch(input) {
      const url = await resolve(String(input)), response = await match(url);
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
// `only` limits the check to some resources (those just written: reused
// files were checked when they were reused).
export async function verifyTerrainPackage(pkg, { signal, progress = () => {}, only = null } = {}) {
  if (pkg?.version !== TERRAIN_PACKAGE_VERSION || !pkg.resources?.length) throw new Error('This area needs an updated walking terrain download.');
  const match = await packageReader(pkg.id), resources = only ? pkg.resources.filter(r => only.has(r)) : pkg.resources; let done = 0;
  for (const resource of resources) {
    signal?.throwIfAborted();
    const response = await match(resource.url);
    if (!response || response.status !== resource.status) throw new Error('Offline walking terrain is incomplete. Download it again.');
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== resource.bytes || await sourceHash(bytes) !== resource.sha256) throw new Error('Offline walking terrain failed verification. Download it again.');
    progress(`Checking walking terrain… ${++done}/${resources.length}`);
  }
  return true;
}

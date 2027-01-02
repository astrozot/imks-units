// Aqua's service worker. Own scope and caches: installing or updating Aqua
// never evicts the other apps. Routes (under the scope):
//   tiles/auto/base/{z}/{x}/{y}    OpenFreeMap vector tiles + the land layer (land.js)
//   tiles/auto/dem/{z}/{x}/{y}     Mapterhorn elevations (the panorama)
//   tiles/auto/depth|depthc/{z}/{x}/{y}  depth tiles built from EMODnet (depth.js)
//   seamarks/{x}-{y}.json          seamark cells (tools/aqua/seamarks.mjs)
// Each comes from saved areas first ('aqua-saved', written by offline.js),
// then from recently viewed copies, then from the network.
importScripts('land.js', 'depth.js');
const VERSION = 'aqua-v159';
const FILES = ['./', 'index.html', 'aqua.css', 'app.js', 'style.js', 'seamarks.js', 'symbols.js', 'marine.js', 'nav.js', 'offline.js', 'land.js', 'depth.js', 'config.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'README.md',
  // Shared with Terra: look, map engine, search, orientation and the panorama.
  '../terra/terra.css', '../terra/vendor/maplibre-gl.js', '../terra/vendor/maplibre-gl.css', '../terra/vendor/maplibre-contour.js', '../terra/vendor/maplibre-LICENSE.txt', '../terra/vendor/contour-LICENSE.txt',
  '../terra/contour-actor.js', '../terra/storage-status.js', '../terra/map-performance.js', '../terra/search.js', '../terra/coordinates.js', '../terra/orientation.js', '../terra/mountains.js', '../terra/pano-phone.js', '../terra/pano-overlay.js', '../terra/pano-photo.js', '../terra/send-image.js', '../terra/photo-place.js', '../terra/terrain-source.js', '../terra/walking.js', '../terra/sun.js', '../terra/sky.js', '../terra/stars.js',
  '../terra/mountain-worker.js', '../terra/mountain-ring-worker.js', '../terra/mountain-cover-worker.js', '../terra/mountain-names-worker.js',
  '../js/startup.js', '../js/drawquality.js', '../js/updateoffer.js', '../js/errorbox.js', '../js/terrainringworker.js', '../js/terrainheights.js', '../js/terrainlandcoverworker.js', '../js/terrainrender.js', '../js/aerialperspective.js', '../js/scattering.js', '../js/refraction.js', '../js/refracteddisc.js', '../js/atmosphere.js', '../js/weather.js', '../js/omsnow.js', '../js/omweather.js', '../js/omfile.js', '../js/omgrid.js', '../js/radar.js', '../js/radar-core.js', '../js/radar-worker.js', '../js/cloudlayer.js', '../js/terrainlighting.js', '../js/terrainmesh.js', '../js/terrainmodel.js', '../js/terrainwater.js', '../js/terrainosmwater.js', '../js/nightlights.js', '../js/lampfixtures.js', '../js/buildingheights.js', '../js/roofs.js', '../js/facades.js', '../js/terrainlakes.js', '../js/lakeice.js', '../js/terrainworker.js', '../js/terrainlandcover.js', '../js/terrainlod.js', '../js/terraintiles.js', '../js/terrainnamesworker.js', '../js/terrainnames.js', '../js/terrainfeatures.js', '../js/terrainlens.js', '../js/phoneorientation.js', '../js/phonecamera.js', '../js/lenscalibration.js', '../js/cameradevices.js', '../js/twopoint.js', '../js/guidemarker.js', '../js/photometa.js', '../js/resection.js', '../js/geomag.js',
  '../js/astro.js', '../js/longterm.js', '../js/moons.js', '../js/moonseries.js', '../js/moongeometry.js', '../js/starmotion.js', '../js/binarydata.js', '../js/moonposition.js', '../js/sgp4.js', '../js/precisionframes.js', '../js/precision-nutation.js', '../js/precision-cio.js', '../js/precision-cio-longterm.js', '../js/deltatshift.js', '../img/moon.webp'];
const SHELL_URLS = new Set(FILES.map(file => new URL(file, self.registration.scope).href));
// The site's root (files.json) and this worker's path from it; the cache of this version.
const ROOT = new URL('../', self.registration.scope), WORKER = 'aqua/sw.js', CACHE = VERSION;
// --- Incremental updates: the same code in sw.js, terra/sw.js, aqua/sw.js, aer/sw.js ---
// files.json (written by tools/stamp-apps.mjs) holds the content hash of
// every file the apps keep offline, and the version each service worker was
// stamped for. A file whose hash is unchanged is copied from an app cache
// already on this device (this app's previous version, or another app here
// with the same file) instead of being downloaded again. Without a
// files.json made for this very version, every file is downloaded, as
// before: a list left stale can never mix old and new files. A cache stores
// its own hashes last, so only a complete install lends files.
const SHELL_CACHES = /^(imks|coelum|terra|aqua|aer)-v\d+$/, SHELL_HASHES = new URL('.shell-files.json', ROOT).href;
async function shellHashes() {
  try {
    const url = new URL('files.json', ROOT);
    url.searchParams.set('v', CACHE);
    const response = await fetch(url, { cache: 'reload' });
    if (!response.ok) return null;
    const { workers, files } = await response.json();
    return workers?.[WORKER]?.version === VERSION && files ? files : null;
  } catch { return null; }
}
// "url hash" → the name of an installed cache holding that file. This
// version's own cache counts too: a worker updated without a new version
// (only sw.js changed) then downloads nothing again.
async function installedFiles() {
  const lenders = new Map();
  for (const name of await caches.keys()) {
    if (!SHELL_CACHES.test(name)) continue;
    try {
      const listed = await caches.match(SHELL_HASHES, { cacheName: name });
      if (listed) for (const [url, hash] of Object.entries(await listed.json())) lenders.set(`${url} ${hash}`, name);
    } catch { /* not a lender */ }
  }
  return lenders;
}
// FILES, relative to `base`, into this version's cache.
async function installShell(base) {
  const cache = await caches.open(CACHE), hashes = await shellHashes(), lenders = hashes ? await installedFiles() : new Map(), own = {};
  await Promise.all(FILES.map(async file => {
    const key = new URL(file, base).href, hash = hashes?.[key.slice(ROOT.href.length)];
    if (hash) {
      own[key] = hash;
      const lender = lenders.get(`${key} ${hash}`), kept = lender && await caches.match(key, { cacheName: lender });
      if (kept) { await cache.put(key, kept); return; }
    }
    // The version in the query bypasses the HTTP cache and GitHub Pages' CDN
    // (10 minutes): right after a push either could still answer with older
    // files, and a mix of old and new modules breaks the app.
    const url = new URL(file, base);
    url.searchParams.set('v', CACHE);
    const response = await fetch(url, { cache: 'reload' });
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    await cache.put(key, response);
  }));
  if (hashes) await cache.put(SHELL_HASHES, new Response(JSON.stringify(own), { headers: { 'Content-Type': 'application/json' } }));
}
// --- End of incremental updates ---
const SAVED = 'aqua-saved', BROWSE = 'aqua-browse', BROWSE_LIMIT = 6000, DEPTHS = 'aqua-browse-depth', DEPTHS_LIMIT = 1500, MARKS = 'aqua-browse-seamarks', MARKS_LIMIT = 200;
const OPENFREEMAP = 'https://tiles.openfreemap.org/planet', MAPTERHORN = (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`;
const SEAMARKS = 'https://aqua-seamarks.marco-lombardi.workers.dev/v1/';
const MARKS_REFRESH = 7 * 864e5;
// A weak signal at sea must not hold the chart. Every download gives up after
// NETWORK_LIMIT (a stuck request would keep one of the map's few request
// slots). Where a recently viewed copy can answer, the network gets
// NETWORK_WAIT first; it then goes on in the background and refreshes the
// copy for next time.
const NETWORK_WAIT = 4000, NETWORK_LIMIT = 30000;
// Slow network: once a download is still going after NETWORK_WAIT, kept
// copies answer at once for SLOW_FOR (downloads still go on in the
// background and refresh them); slow downloads extend it, and one that
// succeeds within FAST ends it. Saved areas never wait: they come first.
const SLOW_FOR = 60000, FAST = 1500;
let slowUntil = 0;
const netFetch = (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout?.(NETWORK_LIMIT) });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// `network`: the fresh answer, or null when it failed (it never rejects).
// `kept`: the copy to use when the network is slow, or null.
async function preferNetwork(event, network, kept) {
  event.waitUntil(network);
  const started = Date.now(), slow = setTimeout(() => { slowUntil = Date.now() + SLOW_FOR; }, NETWORK_WAIT);
  network.then(answer => { clearTimeout(slow); if (answer && Date.now() - started < FAST) slowUntil = 0; });
  const copy = await kept;
  if (!copy) return network;
  if (Date.now() < slowUntil) return copy;
  return await Promise.race([network, pause(NETWORK_WAIT).then(() => null)]) || copy;
}

self.addEventListener('install', event => event.waitUntil(installShell(self.registration.scope).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('aqua-v') && key !== VERSION).map(key => caches.delete(key)))).then(() => self.clients.claim())));

const online = () => self.navigator.onLine !== false;
const untilTrim = {};
async function remember(key, response, name, limit) {
  const cache = await caches.open(name);
  await cache.put(key, response);
  // A fresh worker (iOS starts them often) checks on its first put; after that,
  // only once a tenth of the limit has been added, so a cache may briefly run
  // ~10% over. Oldest entries come first in keys(); they go together.
  if (untilTrim[name] > 0) { untilTrim[name]--; return; }
  untilTrim[name] = Math.ceil(limit / 10);
  const keys = await cache.keys(), extra = keys.length - limit;
  if (extra > 0) await Promise.all(keys.slice(0, extra).map(old => cache.delete(old)));
}
let savedCache = null;
const saved = key => (savedCache ||= caches.open(SAVED)).then(cache => cache.match(key));
const gunzip = bytes => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

let template = null;
const baseTemplate = () => template ||= netFetch(OPENFREEMAP).then(r => r.json()).then(json => {
  const url = json.tiles?.[0];
  if (!/^https:\/\/tiles\.openfreemap\.org\//.test(url)) throw new Error('Unexpected tile catalogue');
  return url;
}).catch(error => { template = null; throw error; });

// Vector and elevation tiles: saved, then the network (kept as recently
// viewed), then the recently viewed copy (also when the network is slow).
async function rawTile(event, kind, z, x, y, key) {
  const hit = await saved(key);
  if (hit) return hit;
  const network = (async () => {
    if (!online()) return null;
    const url = kind === 'base' ? (await baseTemplate()).replace('{z}', z).replace('{x}', x).replace('{y}', y) : MAPTERHORN(z, x, y);
    const response = await netFetch(url);
    if (!response.ok) return null;
    const data = await response.arrayBuffer();
    const copy = () => new Response(data, { headers: { 'Content-Type': kind === 'base' ? 'application/x-protobuf' : 'image/webp' } });
    event.waitUntil(remember(key, copy(), BROWSE, BROWSE_LIMIT).catch(() => {}));
    return copy();
  })().catch(() => null);
  return await preferNetwork(event, network, caches.open(BROWSE).then(cache => cache.match(key))) || null;
}
async function baseTile(event, z, x, y, key) {
  const response = await rawTile(event, 'base', z, x, y, key);
  // No tile (offline outside saved areas): an error, so that the map neither
  // draws open sea nor land there.
  if (!response) return new Response('Map tile unavailable offline', { status: 503 });
  let bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = new Uint8Array(await gunzip(bytes));
  try { bytes = AquaLand.addLand(bytes); } catch { /* the tile without land */ }
  return new Response(bytes, { headers: { 'Content-Type': 'application/x-protobuf' } });
}

// Depth tiles: both kinds from one EMODnet request per tile.
const grids = new Map();
function depthGrid(z, x, y) {
  const id = `${z}/${x}/${y}`;
  let found = grids.get(id);
  if (!found) {
    found = AquaDepth.heights(z, x, y, netFetch);
    grids.set(id, found);
    found.catch(() => grids.delete(id));
    if (grids.size > 12) grids.delete(grids.keys().next().value);
  }
  return found;
}
async function depthTile(event, kind, z, x, y, key) {
  if (z < AquaDepth.MIN_ZOOM || z > AquaDepth.MAX_ZOOM) return new Response(null, { status: 404 });
  const stored = await saved(key), recent = await (await caches.open(DEPTHS)).match(key);
  const current = response => response?.headers.get('X-Aqua-Depth') === AquaDepth.REVISION;
  if (current(stored)) return stored;
  if (current(recent)) {
    if (stored) {
      const copy = recent.clone();
      event.waitUntil(caches.open(SAVED).then(cache => cache.put(key, copy)).catch(() => {}));
    }
    return recent;
  }
  if (!online()) return new Response(null, { status: 404 });
  const heights = await depthGrid(z, x, y);
  if (!heights) return new Response(null, { status: 404 });
  const png = await AquaDepth.encode(heights, kind), copy = () => new Response(png, { headers: { 'Content-Type': 'image/png', 'X-Aqua-Depth': AquaDepth.REVISION } });
  event.waitUntil(remember(key, copy(), DEPTHS, DEPTHS_LIMIT).catch(() => {}));
  // Upgrade already-saved areas as they are viewed online, preserving their
  // other tiles. Legacy images must not restore the zero-depth holes offline.
  if (stored) event.waitUntil(caches.open(SAVED).then(cache => cache.put(key, copy())).catch(() => {}));
  return copy();
}

// Seamark cells: saved, else the recently viewed copy (refreshed weekly
// online), else the network. A cell the server does not have is empty; one
// that could not be fetched is an error.
const EMPTY_CELL = () => new Response('{"features":[]}', { headers: { 'Content-Type': 'application/json' } });
async function seamarkCell(event, name, key) {
  const hit = await saved(key);
  if (hit) return hit;
  const cache = await caches.open(MARKS), kept = await cache.match(key);
  const age = kept ? Date.now() - Number(kept.headers.get('x-aqua-fetched') || 0) : Infinity;
  if (online() && age > MARKS_REFRESH) {
    const network = (async () => {
      const response = await netFetch(`${SEAMARKS}${name}`, { cache: 'no-cache' });
      if (response.status === 404) return EMPTY_CELL();
      if (!response.ok) return null;
      const text = await response.text();
      JSON.parse(text);
      const copy = () => new Response(text, { headers: { 'Content-Type': 'application/json', 'x-aqua-fetched': String(Date.now()) } });
      event.waitUntil(remember(key, copy(), MARKS, MARKS_LIMIT).catch(() => {}));
      return copy();
    })().catch(() => null);
    const answer = await preferNetwork(event, network, kept);
    if (answer) return answer;
  }
  // Unreachable and never fetched: an error, not an empty cell, so that the
  // map retries later and offline saving does not keep a cell without marks.
  return kept || new Response('Seamarks unavailable', { status: 503 });
}

self.addEventListener('message', event => {
  if (event.data?.type === 'shell-version') event.ports[0]?.postMessage(VERSION);
  if (event.data?.type === 'saved-changed') savedCache = null;
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url), scope = new URL(self.registration.scope);
  if (event.request.method !== 'GET' || url.origin !== scope.origin) return;
  const path = url.pathname.slice(scope.pathname.length), key = new URL(path, scope).href;
  const tile = /^tiles\/auto\/(base|dem|depth|depthc)\/(\d+)\/(\d+)\/(\d+)$/.exec(path);
  if (tile) {
    const [kind, z, x, y] = [tile[1], +tile[2], +tile[3], +tile[4]];
    const job = kind === 'base' ? baseTile(event, z, x, y, key)
      : kind === 'dem' ? rawTile(event, 'dem', z, x, y, key).then(r => r || new Response(null, { status: 404 }))
        : depthTile(event, kind, z, x, y, key);
    event.respondWith(job.catch(error => new Response(error.message, { status: 500 })));
    return;
  }
  const cell = /^seamarks\/(-?\d+--?\d+\.json)$/.exec(path);
  if (cell) { event.respondWith(seamarkCell(event, cell[1], key).catch(() => new Response('Seamarks unavailable', { status: 503 }))); return; }
  url.search = ''; url.hash = '';
  if (!SHELL_URLS.has(url.href)) return;
  event.respondWith(caches.open(VERSION).then(async cache => (await cache.match(event.request, { ignoreSearch: true })) || fetch(event.request)));
});

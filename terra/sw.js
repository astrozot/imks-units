// Separate scope/cache: installing or updating Terra never evicts the other apps.
importScripts('vendor/pmtiles.js', 'aerial-coverage.js', 'aerial.js', 'geology-tiles.js', 'trails.js', 'tile-store.js');
const VERSION = 'terra-v354';
const FILES = ['./', 'index.html', 'terra.css', 'app.js', 'translations.js', 'map-performance.js', 'contour-actor.js', 'model.js', 'style.js', 'themes.js', 'icons.js', 'sun.js', 'search.js', 'contacts.js', 'nature.js', 'nature-saved.js', 'rock-guide.js', 'rock-pictures.js', 'rock-book.js', 'time-scale.js', 'time-texts.js', 'geology-page.js', 'geology-letters.js', 'paleo.js', 'paleo-maps.js', 'paleo-view.js', 'paleo-globe.js', 'corrections.js', 'corrections-ui.js', 'hut-phones.json', 'place-phones.bin', 'coordinates.js', 'orientation.js', 'pano-phone.js', 'pano-overlay.js', 'pano-photo.js', 'photo-place.js', 'route.js', 'route-graph.js', 'route-profile.js', 'route-worker.js', 'trail-match.js', 'follow.js', 'follow-turns.js', 'follow-back.js', 'follow-ahead.js', 'slope-layer.js', 'follow-ui.js', 'here.js', 'here-ui.js', 'share.js', 'friends.js', 'groups.js', 'qr.js', 'friends-ui.js', 'trip-photos.js', 'photo-stage.js', 'send-image.js', 'video-meta.js', 'trip-photos-ui.js', 'offline-route.js', 'track-file.js', 'track-stats.js', 'walk-pace.js', 'pace-ui.js', 'position-log.js', 'trip-log.js', 'log-trace.js', 'log-ui.js', 'keep-ahead.js', 'trip-tracks.js', 'route-store.js', 'saved-routes.js', 'my-map.js', 'places.js', 'places-ui.js', 'weather-ui.js', 'weather-layers.js', 'weather-pack.js', 'live-fields.js', 'live-pack.js', 'live-worker.js', 'wind-arrows.js', 'wind-flow.js', 'geology.js', 'geology-tiles.js', 'route-weather.js', 'avalanche.js', 'avalanche-regions.js', 'avalanche-layer.js', 'storage.js', 'storage-status.js', 'location.js', 'config.js', 'aerial.js', 'aerial-coverage.js', 'trails.js', 'tile-store.js', 'saved-tiles.js', 'trail-coverage.js', 'sources-map.js', 'download.js', 'mountains.js', 'walking.js', 'glide.js', 'fetch.js', 'terrain-source.js', 'terrain-plan.js', 'terrain-region.js', 'sky.js', 'stars.js', 'mountain-worker.js', 'mountain-ring-worker.js', 'mountain-cover-worker.js', 'geology-drape.js', 'geology-drape-worker.js', 'mountain-names-worker.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'README.md', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/pmtiles.js', 'vendor/maplibre-contour.js', 'vendor/maplibre-LICENSE.txt', 'vendor/pmtiles-LICENSE.txt', 'vendor/contour-LICENSE.txt', 'vendor/jsqr.js', 'vendor/jsqr-LICENSE.txt',
  '../js/terraintemperature.js', '../js/terraintemperaturedata.js', '../js/precipitation.js', '../js/i18n.js', '../js/orthographic.js', '../js/translations.js', '../js/startup.js', '../js/textsize.js', '../js/drawquality.js', '../js/updateoffer.js', '../js/errorbox.js', '../js/terrainringworker.js', '../js/terrainheights.js', '../js/terrainlandcoverworker.js', '../js/terrainrender.js', '../js/aerialperspective.js', '../js/scattering.js', '../js/skyglow.js', '../js/refraction.js', '../js/refracteddisc.js', '../js/atmosphere.js', '../js/weather.js', '../js/radar.js', '../js/radar-core.js', '../js/radar-worker.js', '../js/cloudlayer.js', '../js/terrainlighting.js', '../js/terrainmesh.js', '../js/terrainmodel.js', '../js/terrainwater.js', '../js/terrainosmwater.js', '../js/nightlights.js', '../js/omfile.js', '../js/omgrid.js', '../js/omweather.js', '../js/omsnow.js', '../js/lampfixtures.js', '../js/buildingheights.js', '../js/roofs.js', '../js/facades.js', '../js/terrainlakes.js', '../js/lakeice.js', '../js/terrainworker.js', '../js/terrainlandcover.js', '../js/terrainlod.js', '../js/terraintiles.js', '../js/terrainnamesworker.js', '../js/terrainnames.js', '../js/terrainfeatures.js', '../js/terrainlens.js', '../js/phoneorientation.js', '../js/phonecamera.js', '../js/lenscalibration.js', '../js/cameradevices.js', '../js/twopoint.js', '../js/guidemarker.js', '../js/photometa.js', '../js/resection.js', '../js/geomag.js',
  // The panorama sky: Coelum's ephemerides and the Moon's map.
  '../js/astro.js', '../js/longterm.js', '../js/moons.js', '../js/moonseries.js', '../js/moongeometry.js', '../js/starmotion.js', '../js/binarydata.js', '../js/moonposition.js', '../js/sgp4.js', '../js/precisionframes.js', '../js/precision-nutation.js', '../js/precision-cio.js', '../js/precision-cio-longterm.js', '../js/deltatshift.js', '../img/moon.webp',
  // The rocks' pictures and the crystals' drawings, for the geology page offline.
  ...'amphibolite andesite basalt breccia calcschist chert-and-radiolarite conglomerate diorite dolomite eclogite flysch gabbro glacier gneiss granite granodiorite granulite greenstone gypsum hornfels lake-deposits landslide-deposit limestone loose-sediments marble marl mica-schist migmatite moraine peat pegmatite peridotite phyllite quartzite rhyolite river-deposits sandstone schist scree serpentinite shale-and-claystone slate syenite tonalite travertine tuff'.split(' ').map(name => `rocks/${name}.webp`),
  ...'cubic-f cubic-i cubic-p hexagonal-p monoclinic-c monoclinic-p orthorhombic-c orthorhombic-f orthorhombic-i orthorhombic-p tetragonal-i tetragonal-p triclinic-c triclinic-p trigonal-r'.split(' ').map(name => `crystals/${name}.svg`)];
const SHELL_URLS = new Set(FILES.map(file => new URL(file, self.registration.scope).href));
// The site's root (files.json) and this worker's path from it; the cache of this version.
const ROOT = new URL('../', self.registration.scope), WORKER = 'terra/sw.js', CACHE = VERSION;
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
// Tiles seen while browsing online, so recently viewed places keep working
// without a connection. Bounded; saved areas are never pruned from here.
const BROWSE = 'terra-browse', BROWSE_LIMIT = 9000;
const OPENFREEMAP = 'https://tiles.openfreemap.org/planet', MAPTERHORN = (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`;
// A weak signal (one bar in a valley) must not hold the map. Every download
// gives up after NETWORK_LIMIT (a stuck request would keep one of the map's
// few request slots). Where a recently viewed copy can answer, the network
// gets NETWORK_WAIT first; it then goes on in the background and refreshes
// the copy for next time.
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
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('terra-v') && key !== VERSION).map(key => caches.delete(key)))).then(() => self.clients.claim())));

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('terra-regions', 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('regions', { keyPath: 'id' }); request.result.createObjectStore('archives'); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
async function readStore(store, key) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const get = db.transaction(store).objectStore(store)[key === undefined ? 'getAll' : 'get'](key);
      get.onsuccess = () => resolve(get.result); get.onerror = () => reject(get.error);
    });
  } finally { db.close(); }
}
// The page announces changes ('regions-changed'); a short expiry also covers
// other tabs and direct storage writes.
let regionList = null, regionTime = 0;
const savedRegions = () => {
  if (Date.now() - regionTime > 10000) regionList = null;
  return regionList ||= (regionTime = Date.now(), readStore('regions').then(rows => rows.filter(r => r.type !== 'panorama')).catch(() => { regionList = null; return []; }));
};
const archives = new Map();
async function archive(id, kind) {
  const key = `${id}:${kind}`;
  let found = archives.get(key);
  if (!found) {
    const blob = await readStore('archives', key);
    if (!blob) return null;
    found = new pmtiles.PMTiles(new pmtiles.FileSource(new File([blob], key)));
    // Keep only a few archive handles, not all saved regions.
    if (archives.size >= 6) archives.delete(archives.keys().next().value);
    archives.set(key, found);
  }
  return found;
}
async function fromArchive(id, kind, z, x, y) {
  const source = await archive(id, kind); if (!source) return null;
  const tile = await source.getZxy(z, x, y); if (!tile) return null;
  const type = (await source.getHeader()).tileType;
  return new Response(tile.data, { headers: { 'Content-Type': kind === 'base' ? 'application/x-protobuf' : type === 4 ? 'image/webp' : 'image/png' } });
}
const tileBounds = (z, x, y) => {
  const n = 2 ** z, lat = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) * 180 / Math.PI;
  return [x / n * 360 - 180, lat(y + 1), (x + 1) / n * 360 - 180, lat(y)];
};
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
// A saved area's file: in the shared cache (tile-store.js), or, for an area
// saved before it and not yet moved, in the area's own cache.
let savedCache = null;
async function savedFile(region, kind, key) {
  if (region.store === 'shared') {
    const cache = await (savedCache ||= caches.open(TerraStore.SAVED));
    if (kind !== 'base') return cache.match(TerraStore.key(kind, key));
    // Map tiles can come from several snapshots (TerraStore.mapVersions): usually one or two.
    for (const version of TerraStore.mapVersions(region)) { const hit = await cache.match(TerraStore.key(kind, key, version)); if (hit) return hit; }
    return undefined;
  }
  return caches.match(new URL(`tiles/${region.id}/${kind}/${key}`, self.registration.scope).href, { cacheName: `terra-region-${region.id}` });
}

// Saved areas first (any of them, so adjacent downloads join seamlessly),
// then walking-terrain and recently viewed tiles, then the network.
async function savedTile(kind, z, x, y) {
  const box = tileBounds(z, x, y);
  for (const region of await savedRegions()) {
    // Downloaded areas also hold a ring of neighbouring elevation tiles
    // (contours read across tile edges), so their cache is simply asked.
    if (kind === 'base' || region.type !== 'tiles') { if (!overlaps(box, kind === 'base' ? region.bounds : region.demBounds || region.bounds)) continue; }
    if (region.type === 'tiles') {
      if (z > (kind === 'base' ? region.baseMaxZoom ?? 14 : region.demMaxZoom ?? 12)) continue;
      const hit = await savedFile(region, kind, `${z}/${x}/${y}`);
      if (hit?.ok) return hit;
    } else if (z >= (kind === 'base' ? region.baseMinZoom : region.demMinZoom) && z <= (kind === 'base' ? region.baseMaxZoom : region.demMaxZoom)) {
      const hit = await fromArchive(region.id, kind, z, x, y).catch(() => null);
      if (hit) return hit;
    }
  }
  if (kind === 'dem') {
    // Walking-terrain packages (and Coelum's terrain cache) hold Mapterhorn tiles by URL.
    const hit = await caches.match(MAPTERHORN(z, x, y));
    if (hit?.ok) return hit;
  }
  return null;
}
let template = null;
const baseTemplate = () => template ||= netFetch(OPENFREEMAP).then(r => r.json()).then(json => {
  const url = json.tiles?.[0];
  if (!/^https:\/\/tiles\.openfreemap\.org\//.test(url)) throw new Error('Unexpected tile catalogue');
  return url;
}).catch(error => { template = null; throw error; });
const untilTrim = {};
async function remember(request, response, name = BROWSE, limit = BROWSE_LIMIT) {
  const cache = await caches.open(name);
  await cache.put(request, response);
  // A fresh worker (iOS starts them often) checks on its first put; after that,
  // only once a tenth of the limit has been added, so a cache may briefly run
  // ~10% over. Oldest entries come first in keys(); they go together.
  if (untilTrim[name] > 0) { untilTrim[name]--; return; }
  untilTrim[name] = Math.ceil(limit / 10);
  const keys = await cache.keys(), extra = keys.length - limit;
  if (extra > 0) await Promise.all(keys.slice(0, extra).map(old => cache.delete(old)));
}
// Aerial photos: saved national tiles first, then the national source (inside
// its outline), else Esri. Only national tiles are kept for offline use: Esri's
// terms do not allow storing its imagery.
const BROWSE_AERIAL = 'terra-browse-aerial', BROWSE_AERIAL_LIMIT = 1500;
const photo = (data, type = 'image/jpeg') => new Response(data, { headers: { 'Content-Type': type } });
// Geological maps (online services, see geology-tiles.js): recently viewed
// tiles first (the maps hardly change), else drawn from the national maps.
// Tiles missing a part (a service failed) are shown but not kept.
const BROWSE_GEOLOGY = 'terra-browse-geology', BROWSE_GEOLOGY_LIMIT = 3000;
// `only`: a kind of rock highlighted; made from the plain tile, which is the one kept.
async function rockTile(event, only, z, x, y) {
  const plain = await geologyTile(event, 'rocks', z, x, y);
  return plain.ok ? photo(await TerraGeology.highlight(await plain.blob(), only), 'image/png') : plain;
}
async function geologyTile(event, style, z, x, y) {
  // Rock tiles are kept under their palette's name: after a change of colours they are drawn again.
  const key = event.request.url.split('?')[0] + (/^rocks/.test(style) ? `?palette=${TerraGeology.PALETTE}` : ''), kept = await (await caches.open(BROWSE_GEOLOGY)).match(key);
  if (kept) return kept;
  // Saved with an area (not the panorama's 'rocks-full' tiles).
  if (style !== 'rocks-full') {
    const box = tileBounds(z, x, y);
    for (const region of await savedRegions()) {
      if (region.type !== 'tiles' || !(z <= region.geologyMaxZoom) || !overlaps(box, region.bounds)) continue;
      const hit = await savedFile(region, style, style === 'rocks' ? `${TerraGeology.PALETTE}/${z}/${x}/${y}` : `${z}/${x}/${y}`);
      if (hit) return hit;
    }
  }
  if (self.navigator.onLine === false) return new Response(null, { status: 404 });
  // Macrostrat's vector units, for the rock-type style (drawn by the map).
  if (style === 'macrostrat') {
    const response = await netFetch(`https://tiles.macrostrat.org/carto/${z}/${x}/${y}.mvt`);
    if (!response.ok) return new Response(null, { status: 404 });
    const data = await response.arrayBuffer(), copy = () => new Response(data, { headers: { 'Content-Type': 'application/x-protobuf' } });
    event.waitUntil(remember(key, copy(), BROWSE_GEOLOGY, BROWSE_GEOLOGY_LIMIT).catch(() => {}));
    return copy();
  }
  // 'rocks-full' (the panorama's rock colours) also draws Macrostrat's units.
  const image = await TerraGeology.renderTile(z, x, y, getImage, style === 'geology' ? 'maps' : style);
  if (!image) return new Response(null, { status: 404 });
  if (image.complete) event.waitUntil(remember(key, photo(image.data, image.type), BROWSE_GEOLOGY, BROWSE_GEOLOGY_LIMIT).catch(() => {}));
  return photo(image.data, image.type);
}
// A missing tile is null; other failures throw (so a failing source falls back to Esri).
const getImage = async url => {
  const response = await netFetch(url);
  if (response.status === 404 || response.status === 204) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return { data: new Uint8Array(await response.arrayBuffer()), type: response.headers.get('Content-Type') };
};
async function aerialTile(event, z, x, y) {
  const box = tileBounds(z, x, y);
  for (const region of await savedRegions()) {
    if (region.type !== 'tiles' || !(z <= region.aerialMaxZoom) || !overlaps(box, region.bounds)) continue;
    const hit = await savedFile(region, 'aerial', `${z}/${x}/${y}`);
    if (hit) return hit;
  }
  const key = event.request.url;
  const network = (async () => {
    if (self.navigator.onLine === false) return null;
    const source = TerraAerial.pick(z, x, y);
    if (source.offline) {
      try {
        const image = await TerraAerial.loadTile(source, z, x, y, getImage);
        if (image) { event.waitUntil(remember(key, photo(image.data, image.type), BROWSE_AERIAL, BROWSE_AERIAL_LIMIT).catch(() => {})); return photo(image.data, image.type); }
      } catch { /* Esri, then the recently viewed copy */ }
    }
    try {
      const response = await netFetch(TerraAerial.ESRI.url(z, x, y));
      if (response.ok) {
        const data = new Uint8Array(await response.arrayBuffer());
        if (TerraAerial.isPhoto(response.headers.get('Content-Type'), data)) return photo(data);
      }
    } catch { /* the recently viewed copy */ }
    return null;
  })().catch(() => null);
  return await preferNetwork(event, network, caches.open(BROWSE_AERIAL).then(cache => cache.match(key))) || new Response(null, { status: 404 });
}
// Trail cells (signed routes, difficulty) and hut files: saved areas first, then
// recently viewed files, then the network. A file is fetched whole and kept
// parsed in memory. Base tiles asked for with ?trails=1 get the cell's
// attributes on their trails, with ?huts=1 the cell's huts in their poi layer;
// without a file they are served as they are.
// Viewed files are checked daily: the browser revalidates its copy (ETag), so
// an unchanged file costs no download. A copy that cannot be read (an older
// format) is dropped and fetched again.
const BROWSE_TRAILS = 'terra-browse-trails', BROWSE_TRAILS_LIMIT = 160, TRAILS_REFRESH = 864e5;
const CELL_KINDS = {
  trails: { url: TerraTrails.cellUrl, parse: TerraTrails.parseCell, saved: region => region.trailCells },
  huts: { url: TerraTrails.hutsUrl, parse: TerraTrails.parseHuts, saved: region => region.hutCells },
};
const trailCells = new Map(), trailMisses = new Map();
async function cellData(event, kind, x, y) {
  const key = TerraTrails.cellKey(x, y), { url: urlOf, parse, saved } = CELL_KINDS[kind], miss = `${kind}:${key}`;
  // Hut files saved before they had phone numbers: only when there is no newer one.
  let older = null;
  for (const region of await savedRegions()) {
    if (region.type !== 'tiles' || !saved(region)?.includes(key)) continue;
    const hit = await savedFile(region, kind, key);
    // Areas saved before the current format hold files it cannot read: use the network instead.
    if (hit) try { const cell = await parse(await hit.arrayBuffer()); if (kind !== 'huts' || cell.phones) return cell; older ||= cell; } catch { /* next source */ }
  }
  const url = urlOf(x, y), browse = await caches.open(BROWSE_TRAILS), cached = await browse.match(url);
  let kept = null;
  if (cached) try { kept = await parse(await cached.arrayBuffer()); } catch { await browse.delete(url).catch(() => {}); }
  const age = kept ? Date.now() - Number(cached.headers.get('x-terra-fetched') || 0) : Infinity;
  if (self.navigator.onLine !== false && age > TRAILS_REFRESH && !(trailMisses.get(miss) > Date.now())) {
    // { cell } when the network answered (cell null: the server has none), else null.
    const network = (async () => {
      const response = await netFetch(url, { cache: 'no-cache' });
      // Outside the built area: ask again in an hour, not for every tile.
      if (response.status === 404) { trailMisses.set(miss, Date.now() + 36e5); if (cached) await browse.delete(url).catch(() => {}); return { cell: null }; }
      if (!response.ok) return null;
      const data = await response.arrayBuffer(), cell = await parse(data);
      event.waitUntil(remember(url, new Response(data, { headers: { 'x-terra-fetched': String(Date.now()) } }), BROWSE_TRAILS, BROWSE_TRAILS_LIMIT).catch(() => {}));
      return { cell };
    })().catch(() => null);
    const answer = await preferNetwork(event, network, (kept || older) && { cell: kept || older });
    if (answer) return answer.cell || older;
  }
  return kept || older;
}
function cellFile(event, kind, x, y) {
  // One request per file, shared by all its tiles; a few files stay parsed.
  const key = `${kind}:${TerraTrails.cellKey(x, y)}`;
  let found = trailCells.get(key);
  if (!found) {
    found = cellData(event, kind, x, y).catch(() => null);
    trailCells.set(key, found);
    found.then(cell => { if (!cell) trailCells.delete(key); });
    if (trailCells.size > 24) trailCells.delete(trailCells.keys().next().value);
  }
  return found;
}
async function withTrails(event, response, z, x, y, { trails, huts }) {
  trails &&= z >= TerraTrails.MIN_ZOOM && z <= TerraTrails.MAX_ZOOM;
  huts &&= z >= TerraTrails.HUT_FIRST_ZOOM;
  if (!response.ok || (!trails && !huts)) return response;
  try {
    const at = TerraTrails.cellOf(z, x, y);
    const [cell, hutFile] = await Promise.all([trails ? cellFile(event, 'trails', at.x, at.y) : null, huts ? cellFile(event, 'huts', at.x, at.y) : null]);
    if (!cell && !hutFile) return response;
    let bytes = new Uint8Array(await response.clone().arrayBuffer());
    if (TerraTrails.isGzip(bytes)) bytes = new Uint8Array(await TerraTrails.gunzip(bytes));
    const tagged = (cell && TerraTrails.tagTile(bytes, z, x, y, cell)) || bytes;
    const result = (hutFile && TerraTrails.addHuts(tagged, z, x, y, hutFile)) || tagged;
    return result !== bytes ? new Response(result, { headers: { 'Content-Type': 'application/x-protobuf' } }) : response;
  } catch { return response; }
}
// A map tile: saved areas, then the network (fresh), then recently viewed.
// null when none of them has it.
const autoKey = (kind, z, x, y) => new URL(`tiles/auto/${kind}/${z}/${x}/${y}`, self.registration.scope).href;
async function loadAutoTile(event, kind, z, x, y) {
  const saved = await savedTile(kind, z, x, y);
  if (saved) return saved;
  // The tile's own address: ?trails=1 and ?huts=1 ask for the same tile.
  const browse = await caches.open(BROWSE), key = autoKey(kind, z, x, y), tile = `${z}/${x}/${y}`;
  const fetched = (async () => {
    if (self.navigator.onLine === false || (kind === 'dem' && demMissing.has(tile))) return null;
    const url = kind === 'base' ? (await baseTemplate()).replace('{z}', z).replace('{x}', x).replace('{y}', y) : MAPTERHORN(z, x, y);
    const response = await netFetch(url);
    if (!response.ok) {
      if (response.status === 404 && kind === 'dem') { if (demMissing.size > 20000) demMissing.clear(); demMissing.add(tile); }
      return null;
    }
    const data = await response.arrayBuffer();
    const copy = new Response(data, { headers: { 'Content-Type': kind === 'base' ? 'application/x-protobuf' : 'image/webp', 'x-terra-fetched': String(Date.now()) } });
    event.waitUntil(remember(key, copy.clone()).catch(() => {}));
    return copy;
  })().catch(() => null);
  // Prefer fresh tiles online; a recently viewed copy answers offline, or
  // when the network is slow.
  return await preferNetwork(event, fetched, browse.match(key)) || null;
}
// Asked for quietly by keep-ahead.js: downloaded only if this device does not
// have it (or has had it for long), and only when the network is not slow.
const KEEP_FRESH = 30 * 864e5;
async function keepTile(event, kind, z, x, y) {
  const done = new Response(null, { status: 204 });
  if (await savedTile(kind, z, x, y)) return done;
  const copy = await (await caches.open(BROWSE)).match(autoKey(kind, z, x, y));
  if (copy && Date.now() - Number(copy.headers.get('x-terra-fetched') || 0) < KEEP_FRESH) return done;
  if (Date.now() < slowUntil) return new Response(null, { status: 503 });
  return await loadAutoTile(event, kind, z, x, y) || (kind === 'dem' && demMissing.has(`${z}/${x}/${y}`)) ? done : new Response(null, { status: 503 });
}
async function autoTile(event, kind, z, x, y) {
  const tile = await loadAutoTile(event, kind, z, x, y);
  if (tile) return tile;
  if (kind === 'dem' && z > DEM_FULL_ZOOM) {
    const enlarged = await enlargedDem(event, z, x, y).catch(() => null);
    if (enlarged) return enlarged;
  }
  // An empty vector tile keeps MapLibre quiet; missing elevation is a 404.
  return kind === 'base' ? new Response(new ArrayBuffer(0), { headers: { 'Content-Type': 'application/x-protobuf', 'x-terra-missing': '1' } }) : new Response(null, { status: 404 });
}

// Elevation beyond z12. Mapterhorn has every land tile through z12 and deeper
// tiles only where regional high-resolution data exists; saved areas stop at
// z12. A z13-14 tile that is not there is cut from its nearest parent and
// enlarged, interpolating heights (not colours, which would break the
// Terrarium encoding), so MapLibre and the contours both get a whole tile.
const DEM_FULL_ZOOM = 12, demMissing = new Set(), demParents = new Map();
async function demHeights(event, z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (demParents.has(key)) { const hit = demParents.get(key); demParents.delete(key); demParents.set(key, hit); return hit; }
  const job = (async () => {
    const response = await loadAutoTile(event, 'dem', z, x, y);
    if (!response) return null;
    const image = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const size = image.width, context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0); image.close?.();
    const pixels = context.getImageData(0, 0, size, size).data, heights = new Float32Array(size * size);
    for (let i = 0; i < heights.length; i++) heights[i] = pixels[4 * i] * 256 + pixels[4 * i + 1] + pixels[4 * i + 2] / 256 - 32768;
    return { size, heights };
  })();
  demParents.set(key, job);
  while (demParents.size > 8) demParents.delete(demParents.keys().next().value);
  job.then(result => { if (!result) demParents.delete(key); }, () => demParents.delete(key));
  return job;
}
async function enlargedDem(event, z, x, y) {
  if (typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') return null;
  for (let pz = z - 1; pz >= DEM_FULL_ZOOM; pz--) {
    const d = z - pz, parent = await demHeights(event, pz, x >> d, y >> d);
    if (!parent) continue;
    // Output pixel centres in parent pixels; bilinear. Within half a pixel of
    // the parent's edge the slope is extended rather than the height held, so
    // hillshade shows no flat seam where two parents meet.
    const { size, heights } = parent, n = 1 << d, ox = (x - ((x >> d) << d)) * size / n, oy = (y - ((y >> d) << d)) * size / n;
    const out = new ImageData(size, size), data = out.data, last = size - 1;
    for (let j = 0; j < size; j++) {
      const v = oy + (j + .5) / n - .5, y0 = Math.min(last - 1, Math.max(0, Math.floor(v))), fy = v - y0;
      for (let i = 0; i < size; i++) {
        const u = ox + (i + .5) / n - .5, x0 = Math.min(last - 1, Math.max(0, Math.floor(u))), fx = u - x0, k = y0 * size + x0;
        const h = (heights[k] * (1 - fx) + heights[k + 1] * fx) * (1 - fy) + (heights[k + size] * (1 - fx) + heights[k + size + 1] * fx) * fy;
        const value = Math.min(65535.996, Math.max(0, h + 32768)), whole = Math.floor(value), o = 4 * (j * size + i);
        data[o] = whole >> 8; data[o + 1] = whole & 255; data[o + 2] = Math.floor((value - whole) * 256); data[o + 3] = 255;
      }
    }
    const canvas = new OffscreenCanvas(size, size);
    canvas.getContext('2d').putImageData(out, 0, 0);
    // PNG: lossless, so the encoded heights survive.
    return new Response(await canvas.convertToBlob({ type: 'image/png' }), { headers: { 'Content-Type': 'image/png', 'x-terra-enlarged': String(pz) } });
  }
  return null;
}

self.addEventListener('message', event => {
  if (event.data?.type === 'regions-changed' || event.data?.type === 'forget-region') { regionList = null; trailCells.clear(); for (const key of [...archives.keys()]) if (!event.data.id || key.startsWith(event.data.id)) archives.delete(key); }
  if (event.data?.type === 'shell-version') event.ports[0]?.postMessage(VERSION);
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url), scope = new URL(self.registration.scope);
  if (event.request.method !== 'GET' || url.origin !== scope.origin) return;
  const path = url.pathname.slice(scope.pathname.length);
  if (path.startsWith('tiles/')) {
    const aerial = /^tiles\/auto\/aerial\/(\d+)\/(\d+)\/(\d+)$/.exec(path);
    if (aerial) { event.respondWith(aerialTile(event, +aerial[1], +aerial[2], +aerial[3]).catch(() => new Response(null, { status: 404 }))); return; }
    const geology = /^tiles\/auto\/(geology|rocks|rocks-full|macrostrat)\/(\d+)\/(\d+)\/(\d+)$/.exec(path);
    const only = geology?.[1] === 'rocks' && url.searchParams.get('only');
    if (only && TerraGeology.ROCKS.some(rock => rock.id === only)) { event.respondWith(rockTile(event, only, +geology[2], +geology[3], +geology[4]).catch(() => new Response(null, { status: 404 }))); return; }
    if (geology) { event.respondWith(geologyTile(event, geology[1], +geology[2], +geology[3], +geology[4]).catch(() => new Response(null, { status: 404 }))); return; }
    const auto = /^tiles\/auto\/(base|dem)\/(\d+)\/(\d+)\/(\d+)$/.exec(path);
    if (auto) {
      const [kind, z, x, y] = [auto[1], +auto[2], +auto[3], +auto[4]], trails = kind === 'base' && url.searchParams.has('trails'), huts = kind === 'base' && url.searchParams.has('huts');
      if (url.searchParams.has('keep')) { event.respondWith(keepTile(event, kind, z, x, y).catch(() => new Response(null, { status: 503 }))); return; }
      event.respondWith(autoTile(event, kind, z, x, y).then(response => trails || huts ? withTrails(event, response, z, x, y, { trails, huts }) : response).catch(error => new Response(error.message, { status: 500 })));
      return;
    }
    // A cell's huts for the search, from the same sources as the map's.
    const huts = /^tiles\/auto\/huts\/8\/(\d+)\/(\d+)$/.exec(path);
    if (huts) { event.respondWith(cellFile(event, 'huts', +huts[1], +huts[2]).then(file => Response.json(file?.huts || []))); return; }
    const match = /^tiles\/([a-z0-9-]+)\/(base|dem|aerial|trails)\/\d+\/\d+\/\d+$/.exec(path);
    event.respondWith((async () => {
      if (!match) return new Response('Invalid saved tile', { status: 400 });
      return await caches.match(url.href, { cacheName: `terra-region-${match[1]}` }) || new Response('Tile is outside the saved area or missing. Download the area again.', { status: 404 });
    })());
    return;
  }
  if (path.startsWith('dem/')) {
    const match = /^dem\/([a-z0-9-]+)\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(path);
    event.respondWith((match ? fromArchive(match[1], 'dem', +match[2], +match[3], +match[4]) : Promise.resolve(null))
      .then(r => r || new Response('Elevation is outside the saved region', { status: 404 })).catch(error => new Response(error.message, { status: 500 })));
    return;
  }
  // Only the explicit app shell is cached. Regional data has its own lifecycle.
  url.search = ''; url.hash = '';
  if (!SHELL_URLS.has(url.href)) return;
  event.respondWith(caches.open(VERSION).then(async cache => (await cache.match(event.request, { ignoreSearch: true })) || fetch(event.request)));
});

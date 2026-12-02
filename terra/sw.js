// Separate scope/cache: installing or updating Terra never evicts the other apps.
importScripts('vendor/pmtiles.js');
const VERSION = 'terra-v4';
const FILES = ['./', 'index.html', 'terra.css', 'app.js', 'map-performance.js', 'contour-actor.js', 'model.js', 'style.js', 'storage.js', 'config.js', 'download.js', 'mountains.js', 'walking.js', 'fetch.js', 'terrain-source.js', 'terrain-plan.js', 'terrain-region.js', 'mountain-worker.js', 'mountain-names-worker.js', 'manifest.webmanifest', 'icon.svg', 'README.md', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/pmtiles.js', 'vendor/maplibre-contour.js', 'vendor/maplibre-LICENSE.txt', 'vendor/pmtiles-LICENSE.txt', 'vendor/contour-LICENSE.txt',
  '../js/terrainrender.js', '../js/aerialperspective.js', '../js/scattering.js', '../js/atmosphere.js', '../js/terrainlighting.js', '../js/terrainmesh.js', '../js/terrainmodel.js', '../js/terrainwater.js', '../js/terrainworker.js', '../js/terrainlandcover.js', '../js/terrainlod.js', '../js/terraintiles.js', '../js/terrainnamesworker.js', '../js/terrainnames.js', '../js/terrainfeatures.js'];
const SHELL_URLS = new Set(FILES.map(file => new URL(file, self.registration.scope).href));
self.addEventListener('install', event => event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(FILES.map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('terra-v') && key !== VERSION).map(key => caches.delete(key)))).then(() => self.clients.claim())));
const archives = new Map();
async function savedElevation(id) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('terra-regions', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('archives')) { db.close(); resolve(null); return; }
      const transaction = db.transaction('archives');
      const get = transaction.objectStore('archives').get(`${id}:dem`);
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
      transaction.oncomplete = () => db.close();
    };
  });
}
async function elevation(url) {
  const path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  const match = /^dem\/([a-z0-9-]+)\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(path);
  if (!match) return new Response('Invalid elevation request', { status: 400 });
  const [, id, z, x, y] = match;
  let archive = archives.get(id);
  if (!archive) {
    const blob = await savedElevation(id);
    if (!blob) return new Response('Elevation region is not saved', { status: 404 });
    archive = new pmtiles.PMTiles(new pmtiles.FileSource(new File([blob], `${id}:dem`)));
    // Keep only a small number of archive handles, not all saved regions.
    if (archives.size >= 3) archives.delete(archives.keys().next().value);
    archives.set(id, archive);
  }
  const tile = await archive.getZxy(+z, +x, +y);
  if (!tile) return new Response('Elevation is outside the saved region', { status: 404 });
  return new Response(tile.data, { headers: { 'Content-Type': (await archive.getHeader()).tileType === 4 ? 'image/webp' : 'image/png' } });
}
self.addEventListener('message', event => {
  if (event.data?.type === 'forget-region') archives.delete(event.data.id);
  if (event.data?.type === 'shell-version') event.ports[0]?.postMessage(VERSION);
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url), scope = new URL(self.registration.scope);
  if (event.request.method !== 'GET' || url.origin !== scope.origin) return;
  if (url.pathname.startsWith(scope.pathname + 'tiles/')) {
    const match = /^tiles\/([a-z0-9-]+)\/(base|dem)\/\d+\/\d+\/\d+$/.exec(url.pathname.slice(scope.pathname.length));
    event.respondWith((async () => {
      if (!match) return new Response('Invalid saved tile', { status: 400 });
      const cache = await caches.open(`terra-region-${match[1]}`);
      return await cache.match(url.href) || new Response('Tile is outside the saved area or missing. Download the area again.', { status: 404 });
    })());
    return;
  }
  if (url.pathname.startsWith(scope.pathname + 'dem/')) {
    event.respondWith(elevation(url).catch(error => new Response(error.message, { status: 500 })));
    return;
  }
  // Only the explicit app shell is cached. Regional data has its own lifecycle.
  url.search = ''; url.hash = '';
  if (!SHELL_URLS.has(url.href)) return;
  event.respondWith(caches.open(VERSION).then(async cache => (await cache.match(event.request, { ignoreSearch: true })) || fetch(event.request)));
});

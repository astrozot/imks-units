// Aer's service worker: the app itself, kept on the device. Own scope and
// caches: installing or updating Aer never evicts the other apps. Forecasts,
// map tiles and terrain are not handled here: they come from the network, the
// browser's cache and the stores of the modules that use them.
const VERSION = 'aer-v175';
const FILES = ['./', 'index.html', 'aer.css', 'almanac.js', 'app.js', 'arrows.js', 'climate-charts.js', 'climate-page.js', 'climate.js', 'confidence.js', 'config.js', 'daychart.js', 'fields.js', 'landscapes.js', 'lightning.js', 'map.js', 'stack.js', 'raster.js', 'charts.js', 'more-maps.js', 'kept-maps.js', 'observed.js', 'outlook.js', 'pack-ahead.js', 'panorama.js', 'place-time.js', 'pressure.js', 'rain.js', 'satellite.js', 'station-heights.json', 'station-records.js', 'stations-map.js', 'stations-page.js', 'stations.js', 'sort-row.js', 'sun-year.js', 'symbols.js', 'translations.js', 'units.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'README.md',
  // Shared with Terra: the map engine, the forecast pack, search and the panorama.
  '../terra/vendor/maplibre-gl.js', '../terra/vendor/maplibre-gl.css', '../terra/vendor/maplibre-LICENSE.txt', '../terra/config.js', '../terra/coordinates.js', '../terra/geology-drape-worker.js', '../terra/geology-drape.js', '../terra/geology.js', '../terra/mountain-cover-worker.js', '../terra/mountain-names-worker.js', '../terra/mountain-ring-worker.js', '../terra/mountain-worker.js', '../terra/mountains.js', '../terra/pano-overlay.js', '../terra/pano-phone.js', '../terra/pano-photo.js', '../terra/photo-place.js', '../terra/search.js', '../terra/sky.js', '../terra/stars.js', '../terra/sun.js', '../terra/terrain-source.js', '../terra/translations.js', '../terra/walking.js', '../terra/weather-layers.js', '../terra/weather-pack.js', '../terra/live-fields.js', '../terra/live-pack.js', '../terra/live-worker.js', '../terra/wind-arrows.js', '../terra/wind-flow.js', '../terra/weather-ui.js',
  '../js/terraintemperature.js', '../js/terraintemperaturedata.js', '../js/startup.js', '../js/textsize.js', '../js/drawquality.js', '../js/updateoffer.js', '../js/errorbox.js', '../js/aerialperspective.js', '../js/astro.js', '../js/atmosphere.js', '../js/binarydata.js', '../js/cameradevices.js', '../js/cloudlayer.js', '../js/coelumtime.js', '../js/dayalmanac.js', '../js/deltatshift.js', '../js/geomag.js', '../js/i18n.js', '../js/lakeice.js', '../js/lenscalibration.js', '../js/longterm.js', '../js/moongeometry.js', '../js/moonposition.js', '../js/moons.js', '../js/moonseries.js', '../js/phonecamera.js', '../js/phoneorientation.js', '../js/photometa.js', '../js/precipitation.js', '../js/precision-cio-longterm.js', '../js/precision-cio.js', '../js/precision-nutation.js', '../js/precisionframes.js', '../js/radar-core.js', '../js/radar-worker.js', '../js/radar.js', '../js/refracteddisc.js', '../js/refraction.js', '../js/skyglow.js', '../js/resection.js', '../js/scattering.js', '../js/sgp4.js', '../js/starmotion.js', '../js/terrainfeatures.js', '../js/terrainheights.js', '../js/terrainlakes.js', '../js/terrainlandcover.js', '../js/terrainlandcoverworker.js', '../js/terrainlens.js', '../js/terrainlighting.js', '../js/terrainlod.js', '../js/terrainmesh.js', '../js/terrainmodel.js', '../js/terrainnames.js', '../js/terrainnamesworker.js', '../js/terrainosmwater.js', '../js/nightlights.js', '../js/omfile.js', '../js/omgrid.js', '../js/omweather.js', '../js/omsnow.js', '../js/omcatalog.js', '../js/lampfixtures.js', '../js/buildingheights.js', '../js/roofs.js', '../js/facades.js', '../js/terrainrender.js', '../js/terrainringworker.js', '../js/terraintiles.js', '../js/terrainwater.js', '../js/terrainworker.js', '../js/translations.js', '../js/twopoint.js', '../js/tzlookup.js', '../js/weather.js', '../js/weatherpast.js', '../img/moon.webp'];
const SHELL_URLS = new Set(FILES.map(file => new URL(file, self.registration.scope).href));
// The site's root (files.json) and this worker's path from it; the cache of this version.
const ROOT = new URL('../', self.registration.scope), WORKER = 'aer/sw.js', CACHE = VERSION;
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

self.addEventListener('install', event => event.waitUntil(installShell(self.registration.scope).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('aer-v') && key !== VERSION).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('message', event => { if (event.data?.type === 'shell-version') event.ports[0]?.postMessage(VERSION); });
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== ROOT.origin) return;
  url.search = ''; url.hash = '';
  if (!SHELL_URLS.has(url.href)) return;
  event.respondWith(caches.open(VERSION).then(async cache => (await cache.match(event.request, { ignoreSearch: true })) || fetch(event.request)));
});

// Offline support for iMKS Units and Coelum (coelum/, registered there
// for that folder): the apps' own files are served from the cache of their
// version; other requests (exchange rates) go to the network. Both apps share the files, each registration with a cache of
// its own (imks-v…, coelum-v…), so that an update of one leaves the other
// working offline. Caches named imks-data… hold downloads the user asked
// for (coelum's fainter stars) and survive updates.
const APP = new URL(self.registration.scope).pathname.endsWith("/coelum/") ? "coelum" : "imks";
const VERSION = 'v454', CACHE = `${APP}-${VERSION}`;
// The site's root (files.json) and this worker's path from it.
const ROOT = new URL('./', location.href), WORKER = 'sw.js';
const FILES = ["./", "index.html", "styles.css", "js/data.js", "js/unum.js", "js/units.js", "js/interp.js", "js/defs.js", "js/dates.js", "js/calendars.js", "js/sensors.js", "js/longterm.js", "js/moons.js", "js/moongeometry.js", "js/moonposition.js", "js/moonseries.js", "js/astro.js", "js/skyview.js", "js/lunarfeatures.js", "js/marsfeatures.js", "js/marsdata.js", "js/lunardata.js", "js/coelum.js", "js/skycoordinates.js", "js/coelumsky.js", "js/coelumui.js", "js/mountswitch.js", "js/coelumtime.js", "js/almanac.js", "js/dayalmanac.js", "js/meteors.js", "js/skydateinput.js", "js/skydatewheel.js", "js/timezonemap.js", "js/globegl.js", "js/timezoneboundaries.js", "data/timezones.topo.json", "data/timezones-LICENSE.txt", "data/timezones-SOURCE.md", "data/coast-SOURCE.md", "js/pagezoom.js", "js/tzlookup.js", "data/tzlookup-LICENSE.txt", "data/lucide-LICENSE.txt", "js/phoneorientation.js", "js/phonecamera.js", "js/lenscalibration.js", "js/cameradevices.js", "js/geomag.js", "js/followguide.js", "js/guidemarker.js", "js/skyraster.js", "js/skyhorizon.js", "js/skydata.js", "js/stardata.js", "js/eclipsemap.js", "js/orthographic.js", "js/osmmap.js", "js/snapshot.js", "js/coast.js", "js/countries.js", "data/countries-SOURCE.md", "js/catalog.js", "js/deepcatalog.js", "js/minorplanets.js", "js/sgp4.js", "js/lookup.js", "js/sky.js", "js/app.js", "js/functionhelp.js", "js/diagnostics.js", "js/eventview.js", "js/eventspanel.js", "js/mooneventspanel.js", "js/mooneventstime.js", "js/coelumapp.js", "js/satellites.js", "js/satmags.js", "js/occultations.js", "coelum/", "coelum/index.html", "coelum/manifest.webmanifest", "coelum/icon-180.png", "coelum/icon-192.png", "coelum/icon-512.png", "coelum/icon-maskable-512.png", "img/moon.webp", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "favicon.ico", "favicon-16.png", "favicon-32.png"];

FILES.push('js/precipitation.js', 'js/skytransport.js', 'js/aerialperspective.js', 'js/scattering.js', 'js/refraction.js', 'js/refracteddisc.js', 'js/atmosphere.js', 'js/weather.js', 'js/omsnow.js', 'js/omweather.js', 'js/omfile.js', 'js/omgrid.js', 'js/cloudlayer.js', 'js/terrainlighting.js', 'js/skyterrain.js', 'js/terrainmodel.js', 'js/terrainmesh.js', 'js/terrainlod.js', 'js/terrainheights.js', 'js/terrainworker.js', 'js/terrainrender.js', 'js/terrainraster.js', 'data/water/index.json', 'js/terrainwater.js', 'js/terrainosmwater.js', 'js/nightlights.js', 'js/lampfixtures.js', 'js/buildingheights.js', 'js/roofs.js', 'js/facades.js', 'js/terrainlakes.js', 'js/lakeice.js');

FILES.push('js/precisionui.js', 'js/precisionworker.js', 'coelum/precisionworker.js', 'js/precisionload.js', 'js/precisionpack.js', 'js/precisionephem.js', 'js/precisionframes.js', 'js/precision-nutation.js', 'js/precision-gm.js');
FILES.push('js/precisionconfig.js', 'js/lunarlimb.js', 'js/lunarcontacts.js', 'js/lunarlimbtiles.js', 'js/lunarlimbindex.js', 'js/lunarlimbworker.js', 'coelum/lunarlimbworker.js');
FILES.push('js/avm.js', 'js/coelumphoto.js', 'js/photometa.js', 'js/photooverlay.js', 'js/platesolve.js', 'js/platesolveworker.js');
FILES.push('js/spk.js', 'js/precisionr2.js', 'js/precisiondata.js', 'js/precisionstatic.js', 'js/precisionnative.js');
FILES.push('js/precisioncatalog.js', 'js/precisionpositions.js', 'js/precisionmoons.js', 'js/precisioninterpolate.js', 'js/precision-cio.js', 'js/precision-cio-longterm.js', 'js/deltatshift.js');
FILES.push('js/i18n.js', 'js/translations.js');
FILES.push('js/geolines.js');
FILES.push('js/starmotion.js', 'js/binarydata.js');

FILES.push('js/skytrajectory.js', 'js/detailriseset.js', 'js/detailnight.js', 'js/tonight.js', 'js/redmode.js', 'js/framing.js', 'js/equipment.js', 'js/angulardistance.js', 'js/comets.js', 'js/skyglow.js', 'js/archaeo.js', 'js/heliacal.js', 'js/alignment.js', 'js/skylinechart.js');
// the parts of js/coelumui.js
FILES.push('js/calendarexport.js', 'js/eventsky.js', 'js/appupdate.js', 'js/chartcamera.js', 'js/coelumair.js', 'js/coelumalignment.js', 'js/coelumdetail.js', 'js/coelumdownloads.js', 'js/coelumframing.js', 'js/coelumgestures.js', 'js/coelumicons.js', 'js/coelumlens.js', 'js/coelummarkup.js', 'js/coelummeasure.js', 'js/coelummoons.js', 'js/coelumphone.js', 'js/coelumplace.js', 'js/coelumsearch.js', 'js/coelumterrain.js', 'js/coelumtimebar.js', 'js/faintstars.js');
FILES.push('js/terrainlandcover.js', 'js/terraintiles.js', 'js/terrainfeatures.js', 'js/terrainnames.js', 'js/terrainnamesworker.js');
FILES.push('js/terrainlens.js', 'js/startup.js', 'js/updateoffer.js', 'js/shellversion.js', 'js/errorbox.js', 'js/terrainringworker.js', 'js/terrainlandcoverworker.js');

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

self.addEventListener("install", (ev) => {
  // Each version caches one consistent set of files.
  ev.waitUntil(installShell(location.href).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.startsWith(`${APP}-v`)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// the app asks for the version, to show it and to check for updates
self.addEventListener("message", (ev) => {
  if (ev.data === "version" && ev.ports[0]) ev.ports[0].postMessage(CACHE);
  // the version alone, as the other apps' workers answer (js/updateoffer.js)
  if (ev.data?.type === "shell-version") ev.ports[0]?.postMessage(VERSION);
});

// The other apps' pages lie under this scope too, and until they have a
// worker of their own (their first visit) their requests come here. Kept or
// answered from this app's set, their files would be a mix of old and new:
// they go to the network, past stale copies in the browser's cache. The
// workers such a page starts are told by the id they are given.
const otherApp = (url) => APP === "imks" && /^[^/]+\/(?:.*\/)?(?:[^/]*\.html)?$/.test(new URL(url).pathname.slice(ROOT.pathname.length));
const otherWorkers = new Set();
async function forOtherApp(ev) {
  if (!ev.clientId) return false;
  if (otherWorkers.has(ev.clientId)) return true;
  const client = await self.clients.get(ev.clientId);
  return Boolean(client) && otherApp(client.url);
}

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  // no-store requests (the app's update check) go straight to the network
  if (req.method !== "GET" || req.cache === "no-store" || new URL(req.url).origin !== location.origin || /\/data\/(?:precision(?:-satellites)?|terrain-names|lunar-limb)\//.test(new URL(req.url).pathname)) return;
  if (req.mode === "navigate" && otherApp(req.url)) return;
  // Cached files are never refreshed in the background: a refresh could put
  // an older copy (HTTP cache, CDN) into this version's set. Updates come
  // with a new version. Files outside the set are fetched and kept.
  ev.respondWith(
    caches.open(CACHE).then(async (cache) => {
      if (await forOtherApp(ev)) {
        if (/worker$/.test(req.destination) && ev.resultingClientId) otherWorkers.add(ev.resultingClientId);
        return fetch(req, { cache: "no-cache" });
      }
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }),
  );
});

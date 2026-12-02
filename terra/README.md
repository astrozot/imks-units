# Terra

The third standalone application in this repository: a topographic map for
walking and cycling. Serve the repository over HTTPS or localhost and open
`terra/`. Like iMKS and Coelum, this is a buildless static application. Its
service worker, preferences and regional data have separate namespaces.

## Map and appearance

The initial online map uses [OpenFreeMap](https://openfreemap.org/), the
[OpenMapTiles schema](https://openmaptiles.org/schema/), and
[Mapterhorn elevations](https://mapterhorn.com/data-access/). Online browsing
does **not** save an offline region. Mapped land cover distinguishes woods,
grass, farmland, wetlands, ice, sand and rock; land use distinguishes settlements
and industrial areas. Names, roads, paths, waterways, lakes, bridges, peaks,
drinking-water points and outdoor places come from the vector tiles. Features
depend on mapping completeness and what the archive producer retained.

**Layers & colors** independently changes hiking and cycling colors, contour
visibility, shaded relief, outdoor points and contour detail. Choices persist
across reloads and apply to downloaded maps. Hiking includes OpenMapTiles
`path` and `track` features except cycling paths. Cycling includes `path`
features with `subclass=cycleway` or `bicycle=designated/official`. These are
path classifications, not a reconstruction of named hiking or cycling route
relations. A shared path uses the cycling color. Roads remain visible.
Contour intervals coarsen at low zoom and reach the selected 20/50/100 m
interval at zoom 14. Elevation values are metres; resolution and accuracy
depend on the DEM. Shaded relief and contours are generated locally.

Tap a feature to inspect retained names, elevation, surface, access, bicycle
designation, bridge/tunnel status, and difficulty where provided. Missing
access or difficulty tags do not establish suitability. Water points are
mapped locations, not verified present-day supply or potability. Springs
are distinguished from points explicitly mapped as drinking water.

## Download an area inside Terra

Center the map on your destination, open **Offline maps**, name the area and
choose a size (10, 20, 40 or 80 km across). **Show area on map** previews its
boundary. **Download this area** fetches map tiles through zoom 14 and
elevations through zoom 12, including a one-tile elevation margin at each
level so contour generation can read neighbouring tiles. No external tools
or prepared files are required. Closer map zooms overzoom the saved tiles.

OpenFreeMap's [offline download terms](https://openfreemap.org/tos/) permit
at most 3,000 vector tiles and 50 MB per user-started download, with at most
four concurrent requests and an app-specific User-Agent. Terra limits each
download accordingly and uses the small `workers/terra-tiles` relay to set
that header reliably. Requests are pinned to the returned source snapshot.
The app conservatively reserves the maximum tile size before issuing each
request, and asks for a smaller area when the byte budget is nearly exhausted.
Elevations and optional walking terrain require additional storage. Large
areas can be saved as separate downloads, each explicitly started by the user.

Every downloaded tile is checked for a usable response, stored in a separate
regional cache, then read back and checked against its size and SHA-256 hash.
The area becomes visible in the saved list only when all required tiles and
the optional regional walking terrain have finished. Failed/canceled downloads remove
their staging cache. **Check offline data** repeats the tile verification
without contacting a provider. Saved regions never silently fetch missing
tiles from the network. A missing source tile causes an explicit failure;
the app does not manufacture elevations for it. Downloads retry transient
network/429/5xx errors up to three attempts, bound each request (including its
body) to 30 seconds, and support cancellation.

The tile relay is deployed at
`https://terra-tiles.marco-lombardi.workers.dev`; its address is in `config.js`.
It accepts the GitHub Pages app origin and local development origins. It
proxies only the fixed OpenFreeMap tile catalogue and bounded z0–14 tile
paths, without retaining user data. See its [deployment notes](../workers/terra-tiles/README.md).

## Moving mountain views during a walk

Leave **Include moving mountain views** checked when downloading an area.
For an existing map-only or older fixed-view download, choose **Download
walking terrain** on its saved-area card. This upgrades the area without
replacing its saved map. Failed or canceled upgrades leave that map intact.

Inside the downloaded area, open **Mountain view** and tap **Follow GPS**.
Allow device location when prompted. Terra then computes the landscape from
your position entirely offline, including fresh ground/eye elevation, terrain
meshes, land-cover colors, water surfaces and visible names. Without GPS,
move the map center to another point and reopen **Mountain view** to compute
that position. The eye remains 2 m above the DEM ground, rather than using
uncalibrated GPS altitude.

The downloader saves source data for **every position in the walking area**,
not just its center. For each of Coelum's five rings it expands the whole area
by a spherical cap enclosing the ring's square and its interpolation margin.
Thus a viewpoint at an edge still has the surrounding terrain needed for the
150 km horizon. It saves near-field z14 elevation and WorldCover tiles over
the area, progressively coarser data farther out, all potentially needed lower
DEM fallback levels, water polygons and pinned peak/settlement/water/hut
catalogues. Known sparse DEM and open-sea land-cover 404s are recorded, not
confused with missing cache entries. Other failures prevent a ready package.

Sources live in a separate `terra-terrain-<id>` Cache Storage package with a
SHA-256 inventory. All source responses are validated and read back before
the region record is published. Raw source readers used by the workers are
**cache-only**, even when the device is online: a missing/corrupt resource
fails explicitly, with no network fallback or assumed sea-level geometry.
Coelum's tile/name/surface retention cannot prune a Terra walking package.
Deleting a saved area removes its regional source package too.

GPS fixes coalesce while one terrain job runs, so frequent fixes do not
continually cancel a view before it finishes. Updates normally require about
20 m of movement (or the fix's accuracy, if larger), with at least five seconds
between automatic builds. Fixes with accuracy worse than 100 m wait for a
better reading. **Update here** requests an immediate recomputation at the
latest usable position. The displayed coordinates always identify the actual
rendered viewpoint; during a rebuild the last completed view stays visible.
Outside coverage Terra shows an explicit warning and keeps that last view at
its old coordinates. Re-entry resumes computation. Adjacent saved walking
areas can be selected automatically as you cross their boundaries.

**Stop GPS** stops following; closing the viewer cancels pending computation
and clears the geolocation watch. GPS updates run while the app is active;
this is not background route recording. Permission/location errors are shown
without losing the last view. Old fixed snapshots remain under **Saved fixed
snapshots**; they can follow GPS too after walking terrain is available there.

Terra uses Coelum's actual terrain builder and renderer, with a smaller moving
mesh/grid budget to reduce CPU and memory use during updates. The five-ring
geometry, material/shadow model and ground-label visibility algorithms are
shared. Drag to look around, pinch/scroll to zoom, or use arrow keys and +/−
on the focused canvas. GPS movement preserves the viewing direction and zoom.
North resets the camera. Lighting uses an illustrative fixed daylight Sun
(azimuth 225°, altitude 45°), without the astronomical sky/time controls or
individual tree/building models.

**Ready offline** means the required data has been saved and verified,
including the current renderer/worker app shell. Browser/user storage clearing
can still remove it; Terra requests persistent storage. Prepare downloads
before trekking: the surrounding horizon needs more data than the 2D map.
Current regional walking downloads exclude date-line-crossing horizon bounds;
the UI reports an unsupported/oversized area instead of claiming coverage.

## Advanced: import a region

Open **Offline maps → Advanced: import prepared map archives**, give the
region a name, and choose both files:

- An MVT **PMTiles v3** archive using OpenMapTiles layer names. Required
  layers are `transportation`, `landcover`, and `water`; additional layers
  used by the style are `landuse`, `park`, `building`, `waterway`, `water_name`,
  `transportation_name`, `place`, `mountain_peak`, and `poi`.
- A **PMTiles v3** archive of **512 px Terrarium PNG or WebP** elevation
  tiles, covering the whole vector region **plus neighbouring DEM tiles**.
  Do not substitute Mapbox terrain RGB. Header validation cannot determine
  pixel encoding when the archive has no `encoding` metadata.

Alternatively enter URLs for **prepared regional** archives with CORS enabled.
Terra downloads the complete files. Do not enter a planet archive URL. For
very large regions prefer file import, which avoids buffering a network
response in memory. Regional files remain seekable Blobs in IndexedDB;
PMTiles reads byte ranges without loading a whole archive into JavaScript.
Saving the map, elevations and region record is one atomic transaction.
Failed or canceled downloads do not appear as saved regions.

Once saved, open the region; its maps, labels (rendered using local system
fonts), relief and contours work offline. The offline status names the selected
region and identifies when the map center is outside its bounds. No online
fallback fills gaps in a saved region. The geolocation button uses device GPS;
it does not require the map server. There is no route planning, turn-by-turn
navigation or activity recording in this version.

Regions can be switched, exported back to two original PMTiles files, and
removed. Browser quotas and eviction policies still apply: Terra requests
persistent storage, but keep the original files. The app shell must finish its
first installation before going offline. Installability varies by browser;
the manifest uses an SVG icon, and no store-specific packaging is included.

## Prepare large regions

Use [Planetiler](https://github.com/onthegomap/planetiler) with its default
OpenMapTiles profile, a [Geofabrik OSM extract](https://download.geofabrik.de/)
covering your area, and the [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli).
Install the native executables and put `planetiler` and `pmtiles` on PATH.
The helper does not install software or overwrite existing archives:

```sh
python3 tools/terra-region.py \
  --osm /path/to/nord-est-latest.osm.pbf \
  --bbox=10.4,45.6,11.4,46.4 \
  --output /path/to/terra-garda
```

Add `--dry-run` to review the two commands. Planetiler builds a vector archive
through zoom 14 from the OSM extract (overzoomed for closer viewing). It also
downloads its auxiliary datasets. The elevation step extracts the same region
with a 0.2° margin from Mapterhorn's z0–12 planet archive using HTTP range
requests. It does **not** download that entire archive. This is roughly 10–20 m
DEM pixel spacing in mid-latitudes; it cannot represent every small landform.
Preparing big vector regions can require substantial RAM, disk space and time.
The helper rejects antimeridian-crossing regions; use two separate regions.

Mapterhorn's [official extraction instructions](https://mapterhorn.com/data-access/)
also describe optional z13–17 regional archives and merging with the z0–12
baseline for finer DEMs. Preserve the baseline and extract with enough padding
for contours to sample neighbouring tiles. Prefer server-built regional packs
for a public catalogue; this first version has no hosted catalogue.

No bulk downloads use `tile.openstreetmap.org` or public Overpass instances.
OSM's [standard raster tile policy](https://operations.osmfoundation.org/policies/tiles/)
prohibits offline prefetching, and raster paths would not be recolorable.

## Map rendering on phones

The map caps its drawing density at 1.5 pixels per CSS pixel. On a 3x display
such as iPhone 12, this uses one quarter of the previous drawing pixels, at
the cost of slightly softer map edges. Vector data, configurable path colors,
contour intervals and downloaded detail are unchanged.

Existing contours move with the map during gestures; new contour extraction
waits until movement ends. Map tile caches are bounded, and contour caches use
16 entries on narrow screens and 32 on larger screens. Each region owns its
contour worker, which is terminated when switching regions. The adapter in
`contour-actor.js` implements the vendored maplibre-contour 0.1.0 worker protocol;
run its browser compatibility checks when upgrading that dependency.

While a mountain view is open, its GPS updates are coalesced without moving
the hidden map. Closing the view applies the latest position to the map.

## Dependencies and attribution

Vendored browser distributions, with no runtime CDN dependency:

- MapLibre GL JS **5.14.0**, BSD-3-Clause: `vendor/maplibre-gl.js`, `.css`,
  `maplibre-LICENSE.txt` (from unpkg's npm distribution).
- PMTiles **4.3.0**, BSD-3-Clause: `vendor/pmtiles.js`, `pmtiles-LICENSE.txt`
  (unpkg npm distribution; license from the upstream repository).
- maplibre-contour **0.1.0**, BSD-3-Clause plus included notices:
  `vendor/maplibre-contour.js`, `contour-LICENSE.txt` (unpkg npm distribution).

Map data © OpenStreetMap contributors, ODbL; OpenMapTiles schema credits;
elevation © Mapterhorn and its [underlying sources](https://mapterhorn.com/attribution/).
Supply the corresponding licensing/provenance when distributing archives.
Imported archive attribution is shown as plain text in the saved-region list.

## Verification

```sh
node tests/terra.mjs
node tests/terra-relay.mjs
node tests/terra-walking.mjs
node tests/terra-map-performance.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-download-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-walking-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-map-performance-browser.mjs
```

The browser check uses synthetic vector and elevation archives and blocks
external map requests. It exercises paired import, map rendering, contour
generation through the service worker, independent path colors and persistence,
offline reload, export, cancellation/failure behavior and deletion. It does
not establish geographic completeness or real-world DEM accuracy.

The download integration check exercises the user-facing area downloader,
four-request limit, stored tile hashes, missing-tile rollback, strict mountain
source failure, Coelum's terrain builder/renderer, camera controls, and offline
map/panorama reload without any provider requests. It deletes Coelum's shared
source caches before the offline check to verify Terra's independent storage.
`TERRA_MOUNTAIN_SCREENSHOT=/tmp/terra.png` captures the synthetic panorama.

The walking tests compare regional source plans with Coelum's actual per-view
request planner at boundaries/interior points and several latitudes. They also
exercise GPS coalescing, jitter/accuracy rejection, adjacent areas and watch
cleanup. The browser check upgrades an older map, rejects an incomplete
upgrade, removes Coelum's caches, reloads offline, and rebuilds at the center,
a GPS position with different sampled ground elevation, and the area's edge.
It checks that no tile, water or name source is requested from the network and
that leaving/re-entering coverage cannot relabel a stale view as current.
`TERRA_WALKING_SCREENSHOT=/tmp/walking.png` saves a synthetic walking view.

The map performance browser check uses a 390×844 viewport at 3x density,
checks contour deferral and worker cleanup, and reports frame timings at both
drawing densities. Set `TERRA_BROWSER=webkit` to exercise WebKit, `CHROME` to
override the selected engine's executable, and `TERRA_MAP_SCREENSHOT` to save
the map. Optional `TERRA_PERF_VECTOR=/path/to/tile.pbf` substitutes a denser
OpenMapTiles fixture. Requests stay local. Desktop WebKit timings do not
establish performance on a physical iPhone.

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
Elevations and optional mountain panoramas require additional storage. Large
areas can be saved as separate downloads, each explicitly started by the user.

Every downloaded tile is checked for a usable response, stored in a separate
regional cache, then read back and checked against its size and SHA-256 hash.
The area becomes visible in the saved list only when all required tiles and
the optional mountain view have finished. Failed/canceled downloads remove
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

## Save a Coelum mountain view

**Include mountain view at the center** is selected by default for area
downloads. Alternatively, center the map at an exact viewpoint, open
**Mountain view**, enter a name and choose **Download mountain view**.
The completed panorama opens automatically. Previously saved viewpoints are
listed under **Local mountain views** and can be reopened or removed.

Terra uses Coelum's actual `terrainworker.js` and `terrainrender.js`: the same
five adaptive terrain rings out to a 150 km horizon, WorldCover material
colors, water surfaces, shading, shadows and mountain-name visibility. Drag
to look around, pinch/scroll to zoom, or use arrow keys and +/− on the focused
canvas. North restores the initial camera. This is a daylight terrain preview
with an illustrative fixed Sun (azimuth 225°, altitude 45°), without the
astronomical sky, time controls or building/individual-tree models.

A view is tied to its exact saved coordinates, with the eye 2 m above DEM
ground. It does not promise a panorama at every possible point in a downloaded
map area. Save additional viewpoints while online. The builder downloads
the terrain beyond the map boundary as needed, checks elevations, land-cover
and water-source completeness, computes visible peak/settlement/water/hut
names, and stores the final geometry, material/water grids and labels in
Terra's own IndexedDB records. It reads the stored copy back and compares all
rendering buffers and labels before reporting it ready. Coelum's three-view
surface retention and source-tile/name-cache pruning cannot remove these saved
Terra views. Opening a saved panorama launches no data-download workers.

**Ready offline** means the required data has been successfully saved and
verified, including the app's shared renderer/worker modules. Device storage
eviction or clearing can still remove browser data; Terra requests persistence,
but no web app can prevent the browser or user from clearing it. Old terrain
formats are detected and require a new viewpoint download after a model update.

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
PLAYWRIGHT=/path/to/playwright-core node tests/terra-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-download-browser.mjs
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

Terrain names
=============

Named summits (peaks, volcanoes, hills, mountains) for Coelum's terrain labels,
merged from two sources:

* **OpenStreetMap**: `natural=peak|volcano|hill` nodes with a name.
  © OpenStreetMap contributors, Open Database License 1.0:
  https://www.openstreetmap.org/copyright
* **GeoNames**: feature codes `MT`, `PK`, `HLL`, `VLC` (ranges and groups are
  excluded). Creative Commons Attribution 4.0: https://www.geonames.org/
  (source: https://download.geonames.org/export/dump/allCountries.zip,
  field definitions: https://download.geonames.org/export/dump/readme.txt).

OSM is preferred. It is denser in mountains (around Riva del Garda, 3,015
named summits within 60 km against GeoNames' 785) and its positions are
usually surveyed. A GeoNames record is kept only when no OSM summit lies
within 300 m and no OSM summit with the same name (accents and case ignored)
lies within 1.5 km. `index.json` lists the 10° cells that had OSM input in
`osmTiles`; elsewhere the names are GeoNames only.

Tiles are 10-degree latitude/longitude cells, named `latitudeIndex-longitudeIndex`
from origins -90/-180 degrees. Rows contain:

```
[id, name, latitude, longitude, elevationMetresOrNull, featureCode, source]
```

`source` is `O` (OSM node id) or `G` (geonameId). OSM `natural` values map to
`PK` (peak), `VLC` (volcano) and `HLL` (hill). OSM `ele` is parsed as metres
(feet when marked); GeoNames' coarse DEM field is never substituted for a
recorded elevation. Missing elevations remain null. Longitude is normalized
to [-180,180).

`index.json` (version 2) records each source's licence and count, the
GeoNames source date and SHA-256, feature counts, and the SHA-256 of each
uncompressed tile. The `.json.gz` assets are explicitly gzip-compressed to
keep downloads and offline storage small on static hosting; the client
decompresses them when the server does not provide Content-Encoding. Only
cells within the observer's 150 km surroundings are requested. The global
catalog is not part of the app-shell download.

Regenerate (keep raw inputs outside the repository):

```
# OSM, worldwide: a planet file (or a Geofabrik extract) and osmium-tool
osmium tags-filter planet-latest.osm.pbf n/natural=peak,volcano,hill -o /tmp/peaks.osm.pbf
osmium export /tmp/peaks.osm.pbf -f geojsonseq -o /tmp/peaks.geojsonseq
# GeoNames
curl -O https://download.geonames.org/export/dump/allCountries.zip
python3 tools/terrain-names.py --geonames allCountries.zip --osm /tmp/peaks.geojsonseq data/terrain-names
node tests/terrain-names.mjs
```

`--osm` may be repeated, and also accepts Overpass CSV for a region (see the
tool's help). Regional inputs are fine for experiments; a release should use
whole-planet OSM so every cell gets the same treatment. Output is
deterministic for given inputs, and the index is written last. Deploy the
tiles and index together. A catalog update is picked up through **Download
ground labels**; cached names keep working offline across app updates. Computed
sightlines are cached separately per category, with up to 48 category entries
(roughly twelve complete viewpoints), keyed by hashes of the exact mesh buffers,
observer position/elevation, peak height grids and catalog tile revisions.

How the app uses the points: each catalogued point climbs the terrain
model's height grid to its summit (at most 250 m, never across a lower
saddle); records reaching the same summit are merged. A summit is named when
nearer terrain hides it by no more than 0.08° (the displayed mesh's own
accuracy) or 5 m, ignoring its own slope within 300 m (or 1% of the
distance) in front of it. Buildings, trees, haze and weather are not part of
these tests; no survey-grade identification is claimed.

Additional ground labels
------------------------

`settlements/`, `water/` and `cabins/` contain GeoNames catalogs,
using the same row format and hashed index, with 5° tiles. These are downloaded
only for enabled categories. The source date and SHA-256 are in each index.
GeoNames attribution and CC BY 4.0 apply to them, and © OpenStreetMap
contributors, ODbL 1.0, to the records marked `O` (see below).

* Settlements: populated-place points (`PPL`, current administrative seats,
  capitals, farm villages and populated localities), normalized to `PPL`.
  Administrative boundaries (`ADM*`), grouped, abandoned, destroyed and
  historical settlements are excluded. Coordinates identify the settlement,
  never the municipality's territory. Source accuracy still varies.
* Water: individual lakes and reservoirs (`LK`), rivers/streams (`STM`) and
  seas/oceans/bays/gulfs (`SEA`). Labels use representative catalog points;
  the catalog does not trace rivers or move a sea's point to the nearest coast.
* Cabins: individually named `HUT` points (`HUT`); coverage varies by region.

Only peaks climb the height grid or merge at summits. Other categories retain
source coordinates and are visibility-tested at the terrain surface there,
without the summit-specific exclusion of the foreground slope. Buildings and
trees remain outside the terrain model.

Regenerate these three catalogs independently of the summit catalog:

```
python3 tools/terrain-place-names.py /tmp/allCountries.zip data/terrain-names
```

The builder streams the source through a temporary SQLite index to bound memory.
`node tests/terrain-names.mjs` verifies all supplemental tile hashes and checks
real Riva del Garda, Lake Garda and nearby mountain-cabin coverage.

Then complete them with OpenStreetMap (GeoNames lacks many hamlets, small lakes
and nearly all passes):

```
tools/osm-names/build.sh        # the Alps, Italy, CH, LI, Austria, Norway, New Zealand
python3 tests/terrain-osm-names.py
```

It reads Geofabrik extracts (shared with `tools/trails`) and adds, with source
`O`, the named `place=city|town|village|hamlet` nodes and lakes (`natural=water`
or `landuse=reservoir` areas, not rivers or basins) of which GeoNames has none
of the same name, in any language, within 3 km (settlements) or 2 km (lakes;
more for large ones). GeoNames records are never changed. The ids of ways and
relations are offset by 10^11 and 2*10^11. Each index lists the regions.

`passes/` (code `PASS`) holds OSM's named `natural=saddle` and
`mountain_pass=yes` nodes, and GeoNames' passes and saddles where OSM has none
within 2 km. Only Terra's search reads it: it is not a ground-label category.

`localities/`, also for the search only, holds OSM's named `place=locality`
(code `LOC`), `farm` and `isolated_dwelling` (`FARM`), `suburb`, `quarter` and
`neighbourhood` (`QTR`), nodes or areas, plus the buildings, farmyards, inns
and huts named as an alpine pasture (malga, alm, alpage…; `FARM`). Those with
the name of a settlement within 1 km are left out. Outside the extracts there
are none.

Performance
-----------

Cold catalog downloads use a single pool of four concurrent requests across all
selected categories. Decompression, JSON parsing, radius filtering, summit
snapping and sightline calculations run in the background worker. The UI thread
reads only the small indexes and checks exact terrain hashes before cache lookup.
Warm sightlines skip downloading/decoding the name tiles and summit snapping.
Adding a category reuses the saved results for the categories already processed.
Rapid switch changes queue additional categories instead of terminating active work.

Sightlines still intersect the exact displayed triangles, with the same visibility
tolerances and summit positions. Shared vertex bearings, typed numeric buffers,
conservative radial rejection and allocation-free clipping reduce the CPU cost;
there is no coarser terrain or label sampling. Empty catalog regions start no worker.

Run `node tests/terrain-names-visibility.mjs` for comparisons against the independent
pre-optimization algorithm, and `node tools/terrain-names-benchmark.mjs` for a
repeatable comparison using real Riva names and deterministic synthetic terrain.
See `data/terrain-names-performance.json` for measured results. These are local CPU
measurements, not a phone or network-throughput guarantee. Geographic tiles still
cover more than the 150 km circle, so first-time download size depends on location.

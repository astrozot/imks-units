# Aqua

Sea charts for small boats (draft in progress).

**Rain radar** (Chart settings, online) is Terra's radar overlay: the last two
hours every 10 minutes and a 90-minute extrapolated forecast, from Radar-DPC
in Italy and EUMETNET OPERA elsewhere in Europe, drawn over sea and land and
under seamarks, names and routes. Radars see little beyond about 200 km
offshore. See Terra's README (Rain radar) for sources and method; checks:
`node tests/radar.mjs`.

Coastal gaps in the coarse depth grid receive an inferred below-1.2 m tint.
The fill is a bounded band along each shoreline, underneath marine depth
shading and land. Island and lagoon shores remain separate rings, and vector
tile clipping edges are excluded. It adds no numerical depths or contours;
existing marine model depths take precedence over the inferred fill.

Exact-zero samples inside a covered depth tile remain sea-level samples;
only an entirely empty WCS response is rejected. Zero and very shallow depths
rounded to zero keep an opaque shallow tint. Generated depth tiles carry a
revision header: obsolete browsed and saved images are regenerated online,
and saved copies are upgraded as they are viewed or downloaded again.

Navigation buoys, beacons and point hazards appear from zoom 10; their symbols
remain visible when they overlap other marks or place labels. Labels and light
characteristics still have separate thresholds to keep the overview readable.

Restricted, military, production (including wind farms), marine farm, dumping,
precautionary, cable and pipeline areas use magenta dashed boundaries and a
light tint from zoom 9–10. Tap an area to read its mapped category and
restrictions. A wind-farm boundary does not by itself imply an entry prohibition;
only explicitly tagged restrictions are shown.

The seamark builder preserves closed ways and multipolygon members, including
holes, as an optional fifth entry in each AQS1 row. Old four-entry point cells
remain readable. Areas are copied into every cell their bounds intersect, then
deduplicated by OSM ID when loaded. Centre-only raw snapshots must be harvested
again to obtain geometry:

```sh
node tools/aqua/seamarks.mjs harvest --refresh --work /tmp/aqua-seamarks
node tools/aqua/seamarks.mjs package --work /tmp/aqua-seamarks
```

Publish the rebuilt `public` directory using `workers/aqua-static/wrangler.jsonc`.
The map code alone cannot recover boundaries from the existing hosted centre-only
cells. Browsed cells refresh weekly; previously saved offline areas need to be
downloaded again after the rebuilt data is published.

Run `node tests/aqua-seamarks.mjs` and `node tests/aqua-seamarks-browser.mjs`
(the latter requires Playwright). Fixtures contain OSM data under ODbL and cover
the KO 8-T 65 buoy and Rødsand II wind farm reported in the visibility issue.

# Aqua

Sea charts for small boats (draft in progress).

**Courses and bearings** (Boat › Your boat) are true (°T), as on the
chart, or magnetic (°M), for steering by the compass: true minus the
magnetic variation of the World Magnetic Model 2025 (`js/geomag.js`, valid
to 2030) at the place: the boat for course over ground, man overboard and
the course to a target, each leg's start for route legs. Tapping the chart
shows the variation there. Deviation of the boat's own compass is not
included. Checks: `node tests/geomag.mjs`.

**Rain radar** (Chart settings, online) is Terra's radar overlay: the last two
hours every 10 minutes and a 90-minute extrapolated forecast, from Radar-DPC
in Italy and EUMETNET OPERA elsewhere in Europe, drawn over sea and land and
under seamarks, names and routes. Radars see little beyond about 200 km
offshore. See Terra's README (Rain radar) for sources and method; checks:
`node tests/radar.mjs`.

Along low shores EMODnet's terrain model often has near-zero "land" cells
mixed with shallow sea for a few hundred metres beyond the vector coastline.
Depth tiles treat land cells within 400 m of EMODnet sea as sea level (0 m),
so the shallowest tint runs continuously from the beach to the surveyed
shallows instead of leaving pale gaps that look like deep water. The vector
land is drawn on top, so the coast stays the map's own; tapping it reports
land. Cells outside EMODnet's survey are left unknown. The fill is applied to
EMODnet's grid with a margin beyond each tile, so neighbouring tiles agree.

Harbour basins and marinas (OSM `seamark:type=harbour_basin` and
`leisure=marina` outlines, harvested with the seamark cells) are tinted grey
as **depth unknown**: they are narrower than a few EMODnet cells, so any
shading or contour there would be interpolated from the open water outside.
Tapping inside one reports the depth as unknown, and route checks skip
points inside basins instead of counting them as land or shoals. Basins only
appear once the seamark cells are rebuilt and redeployed (see below); untagged
harbours keep EMODnet's shading. No open, harbour-scale depth data was found
for Italy; this may be revised if such data becomes available (TODO.md).

Exact-zero samples inside a covered depth tile remain sea-level samples (and
water, not land, for point depths and route checks);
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

Saving an area fails, keeping what was already saved, if any depth tile or
seamark cell cannot be downloaded: a saved chart never silently lacks depths
or marks. A seamark cell that cannot be fetched is an error rather than an
empty cell, so the map retries it later.

Run `node tests/aqua-seamarks.mjs` and `node tests/aqua-seamarks-browser.mjs`
(the latter requires Playwright). Fixtures contain OSM data under ODbL and cover
the KO 8-T 65 buoy and Rødsand II wind farm reported in the visibility issue.

# Riva del Garda OSM obstruction preview

Isolated research render; no production application imports or settings are changed.

Serve the repository root (`python3 -m http.server 8766 --bind 127.0.0.1`) and open
http://127.0.0.1:8766/work/riva-osm-preview/ . Requires WebGL2-compatible browser.
Drag either panel to look around; scroll to zoom; compare terrain alone against
terrain with OSM buildings. The estimated-height switch leaves only the one
building with an explicit height (Torre Apponale).

## View and time

- Piazza III Novembre: 45.88472 N, 10.83960 E, outside all loaded solid footprints.
- 25 November 2026, 16:30 Europe/Rome = 15:30 UTC.
- Eye 1.7 m above sampled DEM ground; current values are recorded in the metrics.
- Sun direction from the production `horizontal()` astronomy function, geometric
  altitude about +0.185 degrees and bearing 239.059 degrees.
- Simple sky gradient and ambient illumination; no photographic sky or weather.
  Direct sunlight is disabled when the DEM skyline toward the Sun obscures it.

## Sources and assumptions

`osm.json` is a filtered small-area extract retrieved 25 November 2026 from
https://api.openstreetmap.org/api/0.6/map?bbox=10.834,45.881,10.846,45.890 .
It retains OSM IDs, tags and coordinates. Map data © OpenStreetMap contributors,
https://www.openstreetmap.org/copyright , Open Database License 1.0.

The extract contains 576 ways (building outlines/parts), 2 building relations
and 81 lamp nodes. The
preview creates 547 solid building volumes: 1 explicit height, 93 floor-derived
heights and 453 fallback heights. It excludes open shelters, roof-only structures
and ruins. Building multipolygon relations are assembled from member ways; courtyard
holes remain open and receive inner walls. Parent
outlines containing mapped parts are omitted to avoid double volumes.

Explicit `height` is the full height including roof, never wall height plus
another roof. Floor-derived buildings use 3 m per storey plus roof height;
missing total heights use 9 m. Each building has a flat base at the lowest
sampled footprint-vertex height minus 0.3 m to avoid small ground cracks.

All 30 tagged roof shapes are honoured: 14 hipped, 4 gabled, 1 mansard, 1 dome
and 10 flat. Untagged shapes remain flat. Roof dimensions prefer explicit roof
height, roof floors (3 m each), or pitch; remaining non-flat roof heights use a
1.2–3.2 m estimate based on footprint width (12 cases). A minimum-area oriented
bounding rectangle supplies the ridge direction unless mapped orientation or
direction overrides it. Roofs are clipped to the original footprint; complex
footprints have approximate ridge layouts. Mansard roofs use a generic two-slope
profile, domes an elliptical cap. These are simple visual models, not surveyed
roof geometry. Roof floors of zero do not imply a flat roof.

All 18 mapped façade colours and 6 mapped roof colours are applied, accepting
CSS colour names and hexadecimal values. Missing colours use known material
where possible, otherwise a stable generated façade palette and muted roof
defaults. These defaults are not observations. Material attributes select colours,
not photographic textures. `building-model.mjs` contains the geometry and colour
logic. Roof faces and walls have separate materials.

Portals, windows, vegetation, building shadows and interior viewpoints are
omitted. Lamp poles use recorded height or a 5 m assumption; lamp positions are
mapped, but operating schedules are unknown. No street illumination is simulated
at the requested time. The Roof overview control moves to an elevated inspection
camera 140 m above the street-view eye elevation; the original four street views retain the
1.7 m eye height, location and 16:30 CET date/time.

`tiles/` contains 75 Mapterhorn elevation tiles; `tile-index.json` records z/x/y.
Source URLs are `https://tiles.mapterhorn.com/{z}/{x}/{y}.webp`. Credits and
underlying elevation sources: https://mapterhorn.com/attribution/ . Data is
bilinearly sampled with lower-zoom fallback. Three square terrain rings extend
1.5, 12 and 60 km with 256 divisions each. This simplified mesh can show seams.
No separate lake surface or land classification is applied.

Three.js 0.180.0 is vendored from the jsDelivr npm distribution under MIT; see
`vendor/LICENSE.three`. All rendering data is local after download. The astronomy
module and its dependencies are read from the repository's existing `js/` folder.

## Outputs and checks

- `riva-comparison.png`: northwest, terrain versus buildings.
- `riva-tower.png`: northeast toward Torre Apponale.
- `riva-roofs.png`: elevated view of mapped roofs and façade/roof colours.
- `metrics.json`: source counts, observer height and computed Sun direction.

Rendered and visually inspected in Chromium. Confirmed that the observer is
outside modelled footprints, no browser exceptions occur, the two views share
the camera, and the estimated-height switch changes the building view. These
checks establish a rendering prototype, not measured skyline accuracy.

Geometry validation: `node work/riva-osm-preview/check-building-model.mjs`.
Checks roof coverage without gaps/overlap on a rectangular fixture, total height
including roof for all five supported shapes, floor-derived dimensions and
mapped named/hexadecimal colours. Browser verification checks the estimate
switch, shared terrain view and observer footprint exclusion. Updated screenshots
were rendered and visually inspected in Chromium with no page exceptions.

## Piazza Garibaldi and mapped trees

Open `?location=garibaldi` to use Piazza Garibaldi, 45.88495 N, 10.84195 E.
The default view looks west at 260 degrees, with a 12 degree upward tilt. Eye
height remains 1.7 m above sampled ground, and time remains 25 November 2026,
16:30 CET. Location buttons retain the original Piazza III Novembre preset.
The same elevation tiles and OSM building/colour data cover both locations.

`trees.json` contains 782 individual OSM `natural=tree` nodes from the same
25 November small-area XML extract (same source, attribution and ODbL as above).
There are 62 mapped trees within 120 m of the Garibaldi viewpoint. The tree
positions are mapped, but only 3 heights and 2 crown diameters are recorded.
Defaults use 9–13 m broadleaf/unknown trees, 12 m needle trees and 9 m palms;
crown dimensions and trunk/branch geometry are generated estimates.

The November view assumes leafless branches for broadleaf/unknown trees without
an evergreen tag, while needle trees, tagged evergreens and palms retain foliage.
This is an estimated seasonal state, not a survey of November leaf retention.
The foliage button enables a leaf-on comparison for the assumed deciduous trees.
Trees use instanced low-detail branch/crown meshes, hide objects behind their
actual rendered geometry, and can be independently switched off. They are not
added to the application's astronomical horizon profile. No invented tree
positions, woodland filling or photographic tree textures are used.

Outputs: `garibaldi-west.png`, `garibaldi-northwest.png`, `garibaldi-east.png`,
`garibaldi-overview.png`, `garibaldi-leaf-on.png` and `garibaldi-metrics.json`.
Browser checks verify the viewpoint is outside building footprints, that toggling
trees changes the obstruction view while preserving the terrain view, and that
both foliage modes render without page errors. All five views were captured;
west and overview were visually inspected.

## La Rocca correction

La Rocca (OSM building multipolygon relation 939915) was absent from the first
prototype because its outer way has no building tag. The importer now also reads
building multipolygons, stitches member ways, rejects incomplete rings, and
preserves inner courtyards. This adds La Rocca and one apartment building.
`import-building-relations.py` reproduces the import from the original OSM XML.
`building-model.mjs` triangulates roofs with holes and adds courtyard walls.

La Rocca's relation has no height, floor count, roof shape or colour information
in this extract. It therefore uses the labelled 9 m height fallback and generated
colours; tower heights and detailed castle roofs are not reconstructed. Its OSM
footprint and courtyard are represented. The La Rocca button aims at the building
from either square. Open `?location=garibaldi&view=rocca` for the direct view;
`garibaldi-rocca.png` is the verified screenshot.

Courtyard geometry tests verify projected roof area, open roof holes and inner
walls for flat, gabled and hipped roofs. Browser checks confirm relation 939915
is rendered with one courtyard and no page exceptions. Earlier screenshots
predating this correction omit these two buildings; the live preview includes them.

## Detailed visual pass and data provenance

Mapped ground surfaces now come from `surfaces.json`: 462 paving polygons,
412 grass polygons, 305 road polygons, 3 small water polygons and Lake Garda's
full multipolygon outline (OSM relation 8569). These counts include buffered
road/path centre lines: tagged widths are used where present, otherwise 3 m for
pedestrian routes and 5.5 m for roads. Surface polygons are clipped to the local
area, triangulated with holes and draped over the terrain. `import-surfaces.py`
reproduces extraction from the local XML plus the lake relation XML, using
Shapely (`python3 -m pip install --target /tmp/riva-preview-deps shapely`).
The lake source is https://api.openstreetmap.org/api/0.6/relation/8569/full,
retrieved 25 November 2026, ODbL with the same OSM attribution. OSM's nominal lake
elevation is 65 m; this is not the observed water level for the simulated date.
The water mask lowers terrain vertices underneath mapped water so DEM bumps
do not protrude. Shoreline/ground intersections remain approximate.

Ground height still originates in Mapterhorn. Nearby elevation is filtered with
nine samples spaced 10 m apart, averaging the middle five, cached on a 2 m grid
inside 900 m. This suppresses some source/model bumps without asserting accurate
street levels. The near terrain mesh now has 512 divisions. The displayed eye
height is based on this filtered ground; raw samples remain available through
`preview.rawSample`. No survey, LiDAR or orthophoto has been added.

`appearance.mjs` generates paving, plaster/stone, roof-tile and window textures.
They are deterministic procedural illustrations, not photographs or measured
façades. Window sizes, repetitions, shutters and sills are invented visual detail;
OSM roof/façade colours still take priority where available. Stone appearance for
historic castles is an inferred default. Textures do not certify actual building
materials. Rough materials and an approximate sky-fill light add depth; its
shadowing is an artistic diffuse-sky proxy, not a second Sun or a calibrated
illumination model. No physical cloud/weather or atmospheric scattering model
has been added. `tree-model.mjs` now uses forked branch skeletons and clustered
crowns instead of plain cones; these shapes remain generated estimates.

The left comparison panel now includes mapped ground/water surfaces. Both panels
share time, camera, source terrain and surface materials; only the right includes
buildings and trees. Updated Garibaldi screenshots and browser checks cover the
new version. This increases visual detail but does not produce a photogrammetric
reconstruction or validate the inferred geometry against street photographs.

## Night street-light experiment

Open `?night=1&location=novembre` or `?night=1&location=garibaldi`.
Both retain the original square coordinates and 1.7 m eye height. The simulated
instant is 25 November 2026 at **22:00 CET (21:00 UTC)**. Daytime remains available
without `night=1`. Both panels contain the same lamps; the right panel adds the
existing local buildings and trees. The Street lights and Beyond 1 km controls
allow direct on/off comparisons. Distant lights · elevated selects an explicitly labelled inspection camera 140 m above the street viewpoint, looking east. Return to a bearing button for eye level. This extra view exposes distant lights otherwise hidden by local buildings.

`night-lamps.json` holds 19,672 OSM `highway=street_lamp` nodes within a nominal
55 km radius, downloaded 26 November 2026. Source is the public VK Maps Overpass
endpoint, https://maps.mail.ru/osm/tools/overpass/api/interpreter, with the exact
bounding-box query, OSM source timestamp and radius filter recorded in the file.
The previous local extract is merged by OSM node ID. Map data © OpenStreetMap
contributors, ODbL 1.0, https://www.openstreetmap.org/copyright. No lamp positions
are generated from roads or settlement polygons. Lamp mapping is incomplete;
an unlit-looking town is not evidence that its streets are actually dark.

All lamps are assumed operating except explicit no/disused tags. Mapped heights,
light colours and sodium/LED technology are used where available; missing heights
use 5 m and missing colours use warm white. Most heights and all rendered light
outputs are estimates. Twenty-four nearby lamps (within 180 m) illuminate local
surfaces with estimated 600 cd downward spotlights of 45 m range; six cast shadow
maps. The remaining lamps have luminous point cores and a small screen-space
halo with distance/atmospheric fading. This is illustrative visibility and
exposure, not measured photometry, a fixture beam-pattern model, or a prediction
that a particular distant lamp can be seen. No building-window lights are invented.

The existing terrain already spans 60 km in each square-ring direction, so the
larger lamp area needs no additional elevation tiles. Lamp bases follow the
actual rendered triangles to avoid lights sinking into the coarser distant mesh;
this inherits that mesh's elevation/interpolation errors. Curvature with the
existing fixed refraction factor is included. Terrain and loaded buildings/trees
depth-test light cores. Buildings and trees are only available in the original
small local extract: distant building occlusion remains incomplete. Lake
reflections, headlights, skyglow, weather and measured extinction are omitted.
Sky fill and approximate moonlight make the geometry readable at night. The
Moon direction comes from the production astronomy module; phase-dependent
surface illumination is not calibrated.

Screenshots: `night-novembre.png`, `night-garibaldi.png`, and the corresponding
`-lake.png` (elevated distant-light inspection) and `-south.png` views. `night-metrics.json` records browser checks,
source counts and Sun/Moon directions. `check-night-browser.mjs` checks both
viewpoints, light toggles, distant-light visibility, absence of browser/shader
errors, and that the daytime entry still loads.

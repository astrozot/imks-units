[![iMKS](https://img.shields.io/badge/Web_App-[@]-blue)](https://astrozot.github.io/imks-units/)

[![Coelum](https://img.shields.io/badge/Web_App-[@]-blue)](https://astrozot.github.io/imks-units/coelum/)

[![Terra](https://img.shields.io/badge/Web_App-Terra-green)](https://astrozot.github.io/imks-units/terra/)

**[Terra](terra/)** is the third standalone app: a phone-first hiking and
cycling map with trails, cycle paths, contours, shaded relief, huts, water
points and passes. Save areas for offline use directly in the app; saved
areas join seamlessly with the online map. Tap any point for its details and
a **realistic panorama** from there (Coelum's terrain renderer, lit by the real
Sun at any time of day, with labelled peaks, towns, lakes and huts). Panoramas
are computed online anywhere, and offline anywhere inside areas saved with
panorama terrain, including while following GPS. Advanced users can also
import paired vector/elevation PMTiles archives. See [Terra's guide](terra/README.md)
and the regional preparation tool (`tools/terra-region.py`).

[![Aqua](https://img.shields.io/badge/Web_App-Aqua-teal)](https://astrozot.github.io/imks-units/aqua/)

**[Aqua](aqua/)** is the fourth standalone app (a draft in progress): sea
charts for small boats, with depth shading, navigation buoys, beacons and
hazards, restricted and other marine areas, and Terra's rain radar over sea
and land. Browse online or save areas for offline use. See
[Aqua's guide](aqua/README.md).

[![Aer](https://img.shields.io/badge/Web_App-Aer-lightblue)](https://astrozot.github.io/imks-units/aer/)

**[Aer](aer/)** is the fifth standalone app (a first version): each
place's own skyline under the forecast sky, and on request a quiet map of
Europe with the amount of rain and how likely it is, wind and more; the chance
of rain goes up to 15 days ahead. It also goes back to past forecasts and
measurements, and compares a place's climate over decades. See [Aer's guide](aer/README.md).

# iMKS Units

For implemented astronomical corrections, validation results, remaining limits
and future accuracy work, see [Astronomical accuracy](ACCURACY.md).

A unit calculator for phones, tablets and computers: numbers carry units,
`@` converts, uncertainties propagate, and it includes CODATA constants,
solar-system data, cosmology and lensing functions, equation solving,
integrals and derivatives, lists and tables, and plots.

Open `index.html` from any web server. Served over HTTPS (for example
GitHub Pages) it can be installed with **Add to Home Screen** and then
works offline. Exchange rates are refreshed daily when online.

The **History** button searches past expressions and results. Long-press a
calculation (or right-click) to pin its expression; saved expressions are in
History → **Pinned** and survive clearing the results. Pins are included in
backups and reuse the current variables. **Clear…** in History clears results
or starts over in the current session; Ctrl/⌘F opens History from a hardware keyboard.

Tap the session name at the top of History to switch, create, rename or
duplicate sessions. Existing calculations become **Main session**. Each
session keeps its own history, variables, functions, numbered results and
unfinished expression (including cursor position). Settings, **My definitions**
and pins are shared. Switching saves automatically; backups include all
sessions and restore the active one. Older backups open as Main session.

Constants and functions use one spelling, such as `H_0`, `Omega_M`,
`M_Sun`, and `Gamma`. Older names such as `H0`, `OmegaM`, `Msun`, and
`gamma` are no longer aliases. Equivalent symbols such as `Ω_M` and `Γ`
remain accepted.

The scripts are ES modules, so the page does not work when opened as a
local file. To try it locally, run `python3 -m http.server 8000` in this
folder and open `http://localhost:8000/` (use Shift-reload after editing,
as the service worker serves the cached copy first).

Before committing changes to any app file, run `node tools/stamp-apps.mjs`.
It records the content hash of every file the apps keep offline in
`files.json` and bumps the version of each app whose files changed (Terra's,
Aqua's and Aer's `config.js` and `js/shellversion.js` too). Installed apps
then download only the changed files when they update. All five apps look
for a new version at the start, on coming back to the screen and every hour,
install it in the background and then offer **Update now**
(`js/updateoffer.js`); the next start has it in any case. `node
tools/stamp-apps.mjs --check` (also run by `tests/app-files.mjs`) reports an
out-of-date `files.json`, and `--staged` checks the files staged for commit,
also listing any file the apps keep offline that is not staged. A local
`.git/hooks/pre-commit` runs `--staged` and stops such a commit (`git commit
--no-verify` skips it). An app whose `files.json` was not stamped for its
version downloads every file, as before.

`coelum(now, "Rome")` shows the sky above a place, offline, in two views.
Use `coelum(now, here)` for the device position, or omit the place to use the
location in Settings. The table gives the solar-system bodies' geometric
altitudes and azimuths, including those below the horizon. Dates from year
−13000 through 16999 are available (UTC), the span of JPL's DE441. Accuracy
varies by date and model; native JPL refinement requires hosted data coverage (−13000–16999
for planet-system barycentres). See [ACCURACY.md](ACCURACY.md). These are signed astronomical
years in the proleptic Gregorian calendar: 0 is 1 BCE, −1 is 2 BCE, and
−1000 is 1001 BCE. The date panel always displays `YYYY-MM-DD hh:mm:ss`
with a 24-hour clock. Tap the field to open a separate dialog with iOS-style scroll wheels for the
date and time, including year zero and negative years. Date and Time tabs
switch between the two sets of wheels. Valid changes are kept as you edit; the
cross at the top right closes the dialog and applies the selected time. The
underlying date panel, daily events, and sky update only when the dialog closes. Each wheel
shows three rows on either side of the selection, with a curved effect. Swipe
the values or their column headings to adjust them. Its inset keyboard button focuses the field for direct entry.
Press Enter or leave the field to finish editing; the icon stays a keyboard.
Standalone Coelum defaults to device time. The date panel’s Time row offers
UTC, device, and local. Local opens the existing offline globe with vector coastlines and timezone
boundaries: tap a place
to apply its timezone immediately. The globe rotates and supports pinch/scroll zoom.
Auto uses the observing location’s timezone. The cross at the top right closes the
window and keeps the selected timezone. The date panel and event timestamps identify
the zone and UTC offset; date entry and events follow the same choice.
The compact bottom bar omits the timezone and stays within its original height.
The globe and map selection use geographic polygons from
[Timezone Boundary Builder 2026f](https://github.com/evansiroky/timezone-boundary-builder/releases/tag/2026f),
based on OpenStreetMap administrative and timezone boundaries. Shared borders
are generalized at a 250 m threshold for display, not reconstructed from a grid.
The bundled TopoJSON and its license, provenance, and build instructions are in
`data/timezones-SOURCE.md` (ODbL; © OpenStreetMap contributors). These are modern
geographic boundaries, not historical borders for every supported date.
Source overlaps are preserved; tapping one offers an explicit choice between
the matching zones. The close control and the footer’s selected timezone and Auto button remain visible.
Long timezone names are truncated with an ellipsis.
All globe maps share the finer Natural Earth 1:10m coastlines, with adaptive
detail up to a 250 m simplification threshold (see `data/coast-SOURCE.md`).
All interactive Earth globes use WebGL when available: geographic line buffers stay on
the GPU, while camera uniforms control rotation and zoom. Solar-eclipse and
occultation paths, filled bands, night hemispheres, and moving eclipse shadows
use GPU layers too. Time labels and small markers remain lightweight SVG
annotations. Display detail and
visibility culling reduce work without changing the polygons used for selection.
A spatial index filters candidate polygons on the CPU; GPU stencil tests then
resolve their rings and holes, with one small pixel readback per completed tap
and none during rotation. Taps select immediately, without the former 350 ms
delay. SVG rendering and CPU polygon selection remain compatibility fallbacks.
`node tests/globe-gpu-browser.mjs` checks GPU picking against the CPU reference,
including overlaps and small zones; `BROWSER=webkit` selects the Safari engine.
`node tests/all-globes-browser.mjs` covers eclipse/occultation maps, simulation,
place selection, rotation/zoom, resizing, SVG fallback, tile-map transitions, and
PNG export. Static history previews remain SVG to avoid creating GPU contexts
for every thumbnail, and share the same country-boundary/coastline data.
Country borders use Natural Earth 1:10m land boundaries, generalized at the
same display-detail levels as the coasts; provenance is in `data/countries-SOURCE.md`.

Before the geographic dataset has loaded, automatic location inference uses
[@photostructure/tz-lookup](https://github.com/photostructure/tz-lookup)
11.7.0 as a compact approximate fallback (CC0; see `data/tzlookup-LICENSE.txt`).
Choose a location’s timezone on the globe (with automatic daylight-saving rules);
**Auto** restores the observing location’s timezone. Existing saved IANA zones and
fixed offsets such as `UTC+02:00` are also supported.
Overrides are saved per location. Browser timezone rules govern historical
and future dates, so fixed offsets are available for manual adjustments. The range is an application
limit, shared with the supported interval of the season formulas;
extending it needs validation of the position and event models.
Galactic longitude (l) and latitude (b) appear in object details, and an
optional galactic grid is available in both views (off by default).
The Place panel opens a large map dialog with an offline globe and online maps;
tap a point and confirm with **Use this place**. “Original place” is offered
only in iMKS. Search results mark objects hidden by their layer or magnitude
settings with a crossed-eye symbol; tap the symbol for its explanation.
Search also accepts coordinate pairs: J2000 RA/Dec by default, `GA` for
Galactic longitude/latitude, or `AZ` for local azimuth/altitude (north = 0°,
east = 90°). Examples: `01 23 45.67 +23 32 13.23`,
`01h 23m 45.67s +23° 32' 13.23"`, `01:23.5 -23:32.5`,
`123.45 -23.32`, `123d 25m -23d 32m`, `GA 12.3453 -23.32132`,
and `AZ 180 +45`. The second coordinate always requires an explicit `+` or `-`
sign, including zero. Unmarked sexagesimal RA uses hours; decimal RA uses degrees.
Explicit `d` or `°` selects degrees, and minutes/seconds accept `m`/`s` or
prime/double-prime symbols. Declination, Galactic latitude and altitude must
be within ±90°. Choosing a coordinate result centers the view there.
Click either value of a coordinate pair in object details to copy the pair:
equatorial coordinates use explicit `h m s` and `d m s` units, Galactic
coordinates start with `GA`, and azimuth/altitude starts with `AZ` (azimuth
first). Copies use the displayed values and precision; clicking apparent
altitude copies the refracted altitude. The second coordinate always has a sign.
The daylight/twilight and Sun altitude status always occupies a separate line.
Browser page zoom is disabled within Coelum, including cards and event sheets;
zoom gestures still control the sky and maps.

- **Chart** is a map-like whole-sky chart in the style of a printed atlas:
  zenith at the center, north up, east left; stars to magnitude 6 sized by
  brightness, double stars with a bar and variable stars with a ring
  (Hipparcos), the Sun, planets and the Moon's phase, galaxies, clusters and
  nebulae with the usual atlas symbols, constellation figures, boundaries,
  the ecliptic and the Milky Way. The legend button explains the symbols.
  Drag to roll the sky as seen from inside the celestial sphere; near the
  zenith it turns freely, and further away it keeps the horizon level (the
  zenith up, or down once dragged past it, so it never flips over).
- **Sky** is a realistic view toward the horizon, like a planetarium
  program: the sky's colour follows the Sun (daylight, sunset glow,
  twilight, night), the Sun has its glare, the Moon its texture, phase and
  glow, stars fade with twilight, moonlight and extinction near the horizon,
  the Milky Way appears in a dark sky, and a landscape hides what is below
  it. With the atmosphere on, positions include refraction (configured pressure and temperature; by default pressure follows
  the place's height, giving about 34′ at the sea-level horizon), and the
  details card gives the apparent altitude. Dragging keeps the grabbed
  point under the finger with the horizon level, also across the zenith;
  it opens toward the Sun around sunrise and sunset, otherwise toward the
  equator.

Switching between the views keeps the direction at the center and the
scale there. In both, pinch (touch or trackpad) or scroll to zoom, double-tap to reset the view, and tap an
object or its label for a details card (name, type, equatorial and
horizontal coordinates, magnitude, designations, spectral type, parallax
and distance, proper motion, double/variable flags). The search field finds
stars (by name, Bayer letter as "α Lyr", "alpha Lyr" or "alf Lyr",
Flamsteed number, HIP, HD and HR numbers), planets, deep-sky objects (also
by their other names, as "Andromeda Galaxy") and constellations, and flies
to the object. The layers button opens a single row of icon buttons to its
left: ground, atmosphere (Sky), Milky Way, constellations, boundaries, the
ecliptic, grids, deep-sky objects, minor planets, satellites, labels, peak labels and town lights (Sky).
Selected icons mark visible layers; ground cycles through local terrain,
flat and off. On narrow screens the whole row scrolls, including the configure gear;
subdued arrows fade over the row’s edges to indicate available scroll
directions without moving the icons. Sky drags and pinches leave the bar open; tapping Layers again or
opening another panel or an object card closes it. The gear opens the full
Layers settings; holding the Layers button opens them directly. On small screens,
the settings keep two columns with truncated labels and padding at both sides. Each view keeps
its own layers, with ground shared, and the last view used opens next
time. Grids get finer as you zoom (30° down to 2′; RA from 2h down to
20s), labelled along the left edge and low in the view. Star sizes follow
the magnitude below the view's limit, which deepens with zoom, so a
magnified cluster keeps its bright and faint members apart. **Horizon** chooses a generic landscape, a flat horizon or the
**local terrain**: the first time for a place, Mapterhorn elevation tiles
(typically 30–50 MB) are downloaded and processed in a cancellable background
worker. The sky draws overlapping mountain surfaces, slope shading, terrain
shadows, and phase-dependent moonlight; the chart draws the shared 0.1° horizon
as a green line out to 150 km. The horizon is traced from the displayed triangles;
the shaded mesh defines its own sky boundary, avoiding a separate dark skyline
protruding above it. A lightweight coverage filter softens pixel stair steps
without blurring interior terrain. Logarithmic scene depth separates closely
spaced distant ridges that the former depth mapping could merge. The 4–64 km grids use twice the former linear
sampling density, with adaptive triangulation constrained by height, normal and
water boundaries. Conservative direction cones skip off-camera triangles while
shadow maps separately skip geometry entirely outside their own footprint,
retaining off-camera casters. Earth curvature and fixed terrestrial refraction
are included. The three most recently used surfaces are retained in IndexedDB
for offline use across both apps, with up to twelve lightweight skyline profiles.
Existing offline surfaces still work; **Download terrain** again to obtain finer
geometry. The silhouette/compositing and drawing improvements apply immediately
to saved surfaces. Downloads use the same tile levels and coverage as before.
The [Riva rendering comparison](data/terrain-rendering-performance.json) records
source-skyline agreement, build/upload cost, camera movement and shadow updates.
It uses desktop Chromium's software renderer, not physical-phone timings or
surveyed skyline accuracy. The finer mesh improves average source agreement;
it increases surface memory and can make shadow-regenerating light updates slower.
**Horizon** in Configuration contains terrain appearance controls: land cover colours by default,
shadows on, ridge outlines off, both exposure controls centred. The centred day and night settings retain the
reviewed brightness independently, with night exposure applied automatically after twilight. Preferences are saved on the device.

Hold a finger or mouse button on local terrain for half a second to open a
circular 3× magnifier above the pressed point. Its crosshair shows the centre,
with model elevation above sea level and ground distance from the observer.
Drag while holding to inspect another slope; the magnifier stays visible after
release. Tap its share icon to copy the centre’s latitude and longitude as
decimal degrees (ready to paste into Google Maps). The adjacent location-pin
icon moves the observer to that point, using its model elevation as the ground
height. After release, the magnifier stays anchored to the same terrain point
when dragging or pinching the sky; its measurements stay unchanged. It hides
while the point is offscreen and returns when it comes back into view.
Tap the sky view to dismiss it. Measurements
use the first visible terrain surface, including unnamed mountains, and work
offline with downloaded terrain.
In a peak’s detail view, tap either coordinate to copy its latitude and
longitude together; the separate **Go there** link beside the peak heading moves
the observer to the peak.

**Peak names** in Configuration → Ground labels toggles summit markers and names.
The mountain icon in the Layers bar also cycles through positions with labels,
positions only, and off, independently of the sky Labels switch.
The icon shows tiny summit text, a summit dot, or an unselected mountain;
its lines turn grey when local terrain is not displayed.

**Town lights** (the street lamp in the Layers bar, or Configuration → Town lights and
streets; off at first) shows, on local terrain at night, the lamps and lit windows of the
towns, and the ground under the lamps near by. They are those of Terra and Aer, with the
same glow in rain, snow and fog, the same masts, wall brackets and cables, and the same
layer of fog when the forecast's visibility is low; streets, shown by default, are wet after rain
([how](aer/README.md)). Buildings are not drawn, as near ones would hide the sky. The
lights do not change the brightness of the sky: that is **Light pollution**.
Markers and names hide when the Sun is below −6° (civil dusk), and return
at civil dawn if enabled.
Names come from a static, geographically tiled [catalog](data/terrain-names/README.md)
merging OpenStreetMap (preferred: denser, surveyed positions; © OpenStreetMap
contributors, ODbL) with GeoNames (CC BY 4.0) where OSM has nothing nearby.
It is downloaded alongside local terrain and cached separately for offline use.
Catalogued points often lie a little off the summit, so each one climbs the
terrain's height grid to its top (up to 250 m, never across a saddle), and
duplicates reaching the same summit merge. A summit is named when it is
visible or hidden only slightly, as a person would still name it: by no more
than 0.08° (the displayed mesh's own accuracy) or 5 m, ignoring its own slope
just in front of it. A taller mountain behind never hides it. The label then
sits on the visible crest. Tap a summit or its name for its recorded
elevation (when known), distance, bearing and source. Search also finds loaded
local summits by name, ignoring accents, including those outside the current
view. Selecting a result opens Sky, centres the summit and shows its details;
the selected summit stays marked at night. With phone orientation on, search
keeps following the phone and shows a direction arrow toward the summit,
preserving zoom and calibration. Labels use the terrain
surface's height and projection, including terrestrial refraction, and stay
above their summit with a leader when crowded; skyline summits and higher
ones are labelled first, more as you zoom. The sightline work runs in a
worker; camera movement reuses its results. Downloads use four concurrent
requests. Catalog parsing and visibility run off the UI thread, and each category
caches its own sightlines so enabling another category reuses prior calculations. Turn off Peak names (in Configuration → Ground labels) to
hide them. **Download ground labels** updates the catalog without rebuilding
the terrain; name failures leave the terrain usable. The bounded name cache
retains up to 48 geographic tiles. Configuration → Ground labels offers **Peak names**, **Mountain cabins**,
**Lakes and seas** (including rivers), and **Villages and cities**, in that order.
Each category has an independent switch and one colour for both markers and names.
The defaults are green for peaks, red for cabins, blue for water, and violet for settlements.
Switches and colours are saved on the device. Peaks default to on; the other categories default to off. Settlement labels use GeoNames
populated-place points, excluding administrative territories, abandoned places
and historical settlements. Only peaks snap to summits: the other categories keep
their catalog coordinates. Water labels use representative points rather than
tracing the full river or shoreline; cabin coverage varies by region. Selected
categories download nearby tiles on demand and work offline, in search and in
the feature details panel. Named ranges and valleys are not yet labelled. Run `node tests/terrain-names.mjs` for geometry, snapping,
catalog and offline checks; the existing terrain browser checks also verify
name downloads and caching. `node tests/terrain-names-browser.mjs` checks
worker visibility, projection, label picking keys, cache invalidation and
offline reuse in Chromium or WebKit (the usual `PLAYWRIGHT`, `CHROME` and
`TERRAIN_BROWSER` options apply).
A supplied altitude is the eye elevation and is never automatically raised to
the DEM; a below-ground mismatch is reported. The first 100 m is omitted to avoid
local model obstructions. Source resolution, mesh detail and vertical datums vary;
buildings and trees are excluded. General Natural Earth polygons find oceans and
major lakes, with no regional overrides or assumed lake levels: each lake's level
is its own flat DEM surface. Within 16 km the shoreline follows OpenStreetMap's
water areas (OpenFreeMap vector tiles, about 1 MB, cached with the terrain tiles),
antialiased, so flat land near a lake's level is not painted as water and small
lakes and rivers show (saved panoramas keep them offline); farther out it is the
DEM contour at the level. Water mirrors the sky, the forecast clouds and the terrain (a separate pass
marches the mirrored rays through the height grids), and the forecast wind sets
how rough it is: calm lakes are mirrors, wind blurs the reflections and widens
the glitter; the water stays glassy in the lee of an upwind shore or ridge and
roughens with the distance the wind has blown over it, in gusty patches. Waves
long enough to span several pixels are drawn (from a wind-wave spectrum whose
peak grows with that distance, and on the sea the forecast swell from
Open-Meteo's marine model): near the viewer the glitter and reflections break
into facets, farther away they become the smooth statistical blur. Strong wind
raises whitecaps (frozen in time, like the waves). Waves reaching an exposed
shore break into surf: small breakers leave short white foam trails visible
from beach level, while distant surf blends into a pale shoreline. Calm water
and shores sheltered from the incoming waves have no surf. Each
lake within 16 km takes its own colour from Sentinel-2 (the median of clear
summer scenes, sampled in its interior; Microsoft Planetary Computer, cached
with the terrain tiles, arriving with the land cover); other water is modelled
(sea, lake, or glacial where glaciers lie above it), and shallow water near a
gently sloping shore shows its bottom. In winter lakes freeze from the season's daily
temperatures (Open-Meteo archive and forecast, moved to each lake's altitude):
ice forms once a lake has given up its heat, so shallow margins and small tarns
first and deep lakes late or never, thickens with the cold and melts with the
warmth; above the snow line it is snow-covered, below it bare grey ice. Blue water
can be disabled in Configuration → Horizon. Elevation, water and land-cover loading overlap with bounded request pools.
Tile decoders reuse canvases, and grid resampling resolves most interpolation
footprints with one tile lookup. Skyline tracing and seam construction retain
the exact terrain geometry. Dense rings are stitched and compacted incrementally so only two dense lattices
need coexist; already compact meshes upload directly. The renderer
reuses its shaded colour/depth textures for unchanged views (including UI redraws
and partial shadow updates), and invalidates them when the camera, lighting,
appearance, size or surface changes. Initial shadows, like later updates, build
progressively by default; the terrain appears first and the complete shadows
replace the temporary full-light maps when ready. **Shadows in sync** retains
all-at-once lighting. Resolution and download bytes are unchanged.
While the light keeps moving (playback in Aer and Coelum, Terra's time slider) a
quick set of shadows stands in for the full one: half the resolution, only the
ground in view, and complete within four frames however slow the device. Where it
takes more than one, each set is made for where the light will be, and the picture
has shadows between the last two sets, so that they move evenly. Once the
light rests, the full set replaces it.
Run `node tests/terrain-build-performance.mjs` for exact numerical comparisons,
`node tools/terrain-3d-benchmark.mjs` for the CPU benchmark, and
`node tools/terrain-3d-render-benchmark.mjs` (with the usual Playwright options)
for GPU timings. The optional `TERRAIN_BASELINE` points to an earlier `js/` directory.
Measured CPU results and their limits are in `data/terrain-3d-performance.json`.
Without WebGL2, the
saved skyline still works with the original ground renderer. **Fainter stars** can be downloaded from the app's
own `data/`: to magnitude 8 (40,000 more stars, 1.5 MB), 10 (349,000,
9.7 MB), 11 (937,000, 22.2 MB) or 12 (2,308,822, 68.1 MB), with available
parallaxes, proper motions and radial velocities and found by their HIP, HD or TYC numbers
(new Gaia stars also by their Gaia DR3 number); one set at a time is stored in Cache
Storage (the service worker keeps caches named `imks-data…` across
updates) and appears as you zoom in, in the chart up to the chosen
magnitude. The stars are kept in tiles of the sky, and only those in view
are read.

The experimental online Gaia/HiPS layer has been withdrawn: its providers
were not reliable in normal use, and no mobile performance advantage over
Stellarium Web was established. The provider list, future catalog candidates
(2MASS and SIMBAD), investigation findings and restart criteria are preserved
in [catalog research](work/catalog-providers.json). These are research records,
not active layers. Existing downloadable star catalogs remain available.

The layer bar’s wheel opens **Configuration**, also available by holding the
Layers icon. Both apps offer English, Italian, French and German: choose
**Settings → Language** in iMKS, or **Configuration → Language** in Coelum.
The initial language follows `navigator.language` (including regional variants
such as `it-IT`); unsupported device languages fall back to English. An explicit
choice takes effect immediately and is saved separately for each app on this
device, taking precedence over the device language. Calculator expressions, unit symbols, catalogue identifiers and
user-defined names keep their original spelling. Some detailed scientific
reference documentation and catalogue descriptions retain their English source.

Settings are grouped into expandable sections. Hold an individual
layer to open its settings in a small modal. Layer visibility controls stay in
Configuration; tap the layer icon to change visibility directly. Horizon contains
local terrain downloads and appearance;
Milky Way contains the fainter-star and Moon-detail downloads; Deep sky contains
OpenNGC; Satellites contains catalog groups and updates. Atmosphere controls local pressure in hPa (empty follows elevation), temperature
in °C, relative humidity, aerosol haze (0–5; 1 clear) and light pollution
(0 dark sky–9 inner city). *Light pollution of the place*, on by default, sets the
last one from David Lorenz's [Light Pollution Atlas](https://djlorenz.github.io/astronomy/lp/)
(`js/skyglow.js`): the artificial brightness of the sky at the zenith, modelled
from a year of VIIRS satellite images, turned into the setting that lowers the
faintest visible star as much. The panel gives it in magnitudes per square
arcsecond; it is not a Bortle class. It also ranks *Tonight*. A tile of 5° (about
100 kB) is fetched for the place and kept for offline use; beyond 65° S–75° N,
or offline without the tile, the value set by hand applies. `node tests/skyglow.mjs`
and `node tests/skyglow-browser.mjs` check it. Humidity increases aerosol scattering: distant
mountains lose contrast toward the sky’s own colours, sunset light is
attenuated, and the Moon’s diffuse halo grows brighter and broader, strongest
at full Moon. Aerosol density decreases with height; molecular scattering
follows pressure and temperature. Light pollution brightens the night sky and
reduces star and Milky Way visibility. Settings persist on the device and
Reset all restores their defaults. Sky colours and mountain haze come from radiative transfer through a spherical
atmosphere: Rayleigh and aerosol scattering, ozone absorption, Earth shadow,
and directional sunlight/moonlight attenuation. With a loaded local terrain
surface and Ground enabled, mountains shadow the air as well as the ground;
scattering points above or beyond a ridge can still receive sunlight.
Surface and air reuse one GPU shadow job per light direction.
WebGL caches the sky in world space (panning and zooming never integrate it
again) and a finite-path volume for terrain; terrain resolution is reduced during
Play and dragging, then restored when paused.
A saved skyline alone cannot supply volumetric terrain shadows.
Light scattered more than once (all orders, after Hillaire 2020, including
light reflected by the ground) brightens the horizon, haze and twilight.
Terrain combines finite-path in-scattering with transmitted surface light in
linear RGB. The model uses three colour bands; scattering beyond the first
order is treated as isotropic.
Relative humidity alone cannot predict visibility without aerosol composition,
and clouds, fog formation and ice-crystal halo rings are not simulated (fog is
drawn from the forecast's visibility).
With **From the weather forecast**, Sky also shows falling rain and snow at
this place and time. Hourly rain and convective-shower totals (mm) and new
snowfall (cm) control particle density continuously; drizzle uses finer,
more numerous droplets. Mixed precipitation can show both phases. Local
10 m wind speed and direction carry particles in world coordinates, so drift
changes correctly when turning or tilting the view. Forecast visibility adds
a distance-dependent precipitation veil over terrain. Ground snow remains a
separate forecast state. Hourly totals describe mean intensity, not the exact
timing of individual showers. Unknown or out-of-range amounts add no particles.
Precipitation uses an independent canvas capped at 30 fps (60 in Aer), with a lower pixel
budget on phones; it stops when hidden, outside the view, or playback is
paused. Reduced motion keeps a static frame. It is omitted over the live
camera and in geocentric/barycentric views. No lightning location or distant
rain curtain is invented from the point forecast.

Rise and set calculations continue to use standard refraction. Constellations, boundaries and minor planets have no
topic settings yet. Ecliptic and each grid offer seven colours. Labels offers text size and separate constellation, star, solar-system
and satellite name switches. Ground labels contains peak-name downloads and
separate position and text colours. Colour and label preferences are saved on
the device and shared between Chart and Sky. **Reset all** at the end of
Configuration restores default settings and keeps downloaded data.

The time bar steps an hour, plays forward or backward (÷2 and ×2
change the speed, ⇄ the direction) and resets. **Full screen** fills the
display; its controls float over the sky and fade after a few seconds
without input, coming back on any movement, tap or key; Escape closes an
open panel, then full screen. Eclipse, occultation and lunar eclipse sheets
computed for a place have a **Show in the sky** button that opens the sky
there at the event, centered on the Sun, the Moon or the occulted body.
The chart's positions are geometric (no refraction); clouds are not modeled. Both views draw on one canvas under the SVG,
at most once per display frame while dragging or pinching; the chart's
drags and flights are drawn there and settle as SVG over its sky and
Milky Way, which stay on the canvas. The sky's colours, the Milky Way and
the ground are drawn by WebGL2. Physical sky transport uses about 45,000
view rays (22,000 while moving), smoothly upscaled; the chart background
uses up to two samples per pixel. Without WebGL2 the physical sky uses a
cached directional lookup computed by the same integrator in JavaScript. Tapping the date opens a date and time
panel with the day's sunrise, sunset, twilights, moonrise and moonset
(through the drawn sky's refraction, over a level horizon);
tapping the place opens a place panel (cities, coordinates, a search
online, the device's position). A Minor planets layer adds the built-in
minor planets and dwarf planets (and those looked up in the calculator),
which search also finds; zoomed in, the major moons of Mars, Jupiter,
Saturn, Uranus and Neptune appear around their planets, and the planets
become disks with their phases (Saturn with its rings); the card of a
planet with moons opens their view as in `moons()` (shared code in
`js/skyview.js`) over the whole screen, at the chart's time, with the
planet's phase, size, magnitude and distance; Mercury and Venus have a
close-up too, for their phases. The planet there is ray-traced (its bands,
phase, Saturn's rings and the shadows of the globe, the rings and the
moons) by a WebGL shader, four rays a pixel, at every frame of a drag,
pinch or playback; without WebGL the same tracing runs in JavaScript, a
ray a pixel, after the view stops. The moons' shadows on the planet are
the part of the Sun each moon covers, seen from each point: an umbra
narrowing away from the moon in a widening penumbra. The moons are
traced too, as lit spheres in their colours (`MOON_LOOK` in
`js/skyview.js`), hidden behind the planet or in front of it, dark in
its shadow. In Sky, the Moon zoomed in is traced on the GPU (`traceMoon`
in `js/coelumsky.js`) from NASA's CGI Moon Kit (`img/planets/moon.jpg`,
LRO colours, and `moon-heights.jpg`, LOLA heights at 4 pixels a degree,
0–255 for −9 to +11 km; public domain), turned by the IAU's rotation
(`moonDisk` in `js/astro.js`, the librations checked against JPL
Horizons), lit by the Lommel–Seeliger law, with its relief (twice as
steep) and soft shadows marched toward the Sun near the terminator. The
relief normals stay facing the observer, and a matching march toward the
observer hides shared terrain occlusion: crater rims must not paint false
dark shadows at the full Moon's limb. `node tests/lunar-relief-browser.mjs`
checks full and nearly full phases, both limbs and polar lighting, and
preserves deep quarter-Moon shadows (set `LUNAR_RELIEF_SCREENSHOT` to save
a preview). At deep zoom, magnified map texels use one filtered ray per
pixel; the silhouette retains four-ray smoothing. This removes three
quarters of the repeated terrain shading work in the interior.

Deep close-ups also keep a GPU lighting cache, separate from the albedo
texture and eclipse illumination. Small pans and zooms reuse a padded
rectangle. Its grid has three lighting samples per elevation texel at the
disk center, independent of display resolution, and is limited to
2048 × 2048 RGBA texels per renderer (16 MiB). Lighting is interpolated;
the colour texture remains sampled at display resolution. Near the limb,
the renderer retains direct shading and four-ray edge smoothing.
Every change of Sun direction, observer direction, libration or elevation
map rebuilds the lighting grid immediately. Animation therefore still
benefits from a smaller terrain pass, without holding outdated shadows.
Earthshine brightness, eclipse geometry and exposure remain live in the
display pass. If the optional target is unsupported, direct shading is
retained. `node tests/lunar-cache-browser.mjs` checks image differences,
cache reuse/invalidation, actual lunar motion, live eclipses, GPU recovery
and both repeated-frame and changing-light rendering costs. Set
`LUNAR_CACHE_SCREENSHOT` to save the direct/cached image comparison.

**Configuration → Milky Way → Moon detail → Download high resolution** adds an optional
34.2 MB offline download: an 8192 × 4096 colour map and 5760 × 2880 LOLA
elevations from [NASA's CGI Moon Kit](https://svs.gsfc.nasa.gov/4720/).
Elevation spacing improves from about 7.6 km to 1.9 km at the equator.
The default JPEG has 8-bit heights (about 78 m per level); the optional
lossless PNG preserves NASA's 16-bit half-metre increments in its red
and green channels. These are height increments, not an accuracy claim.
NASA's floating-point version encodes the same measurements; additional
numeric precision would not add terrain detail. The finer map uses actual
slopes rather than the default map's doubled relief, and finer shadow
steps. At a displayed radius of 80 pixels or more, Sky also uses a physical
terrain silhouette for solar eclipses, lunar occultations and the Moon's
edge. A line-of-sight maximum across both sides of the nominal limb includes
ridges behind the tangent plane, using the current topocentric libration,
observer distance and celestial orientation. The same outline masks the Sun, stars and
resolved background bodies and shapes the GPU Moon. Heights are never
exaggerated in the outline. Surface lighting remains bump mapped; its outer
2% is fitted to the outline rather than traced as a fully displaced mesh.
The default map supplies a coarser outline when the optional map is absent.
This illustrates terrain effects, including approximate Baily's beads; it
does not refine calculated contact times or eclipse maps.
Devices with smaller GPU texture limits use scaled maps. Both apps share
the download; it survives app updates and can be removed in Layers. Encoded
files remain on disk; decoded optional maps, GPU lunar textures, lighting
caches and the compact elevation working set are released after 30 seconds
without use. Returning to a lunar view restores the maps from disk, including
offline. The limb holds at most two small angular profiles and reuses them
within one eighth of an elevation texel in orientation during playback;
positions and screen rotation stay live. The line-of-sight maxima are built
in parallel on the GPU, sharing the Moon renderer's elevation texture. Only
the small radial profile is read back for Canvas foreground masks. Explicit
bilinear height interpolation preserves terrain precision; views entirely
inside the lunar disk skip the outline pass. Unsupported GPUs retain the
CPU fallback, which decodes elevations in short strips.
`node tests/lunar-limb.mjs` checks analytic circles, far-side ridges, libration,
seams and orientation. `node tests/lunar-limb-browser.mjs` checks real terrain
against GPU edge coverage, valley sunlight and star occultation, physical
height scaling, idle memory cleanup and offline restoration.
`node tests/lunar-limb-performance-browser.mjs` exercises changing lunar
geometry with both map resolutions, compares GPU profiles with the independent
CPU terrain model, and measures playback against the former CPU calculation.
`js/lunarcontacts.js` corrects local solar-eclipse and lunar-occultation
contacts for the Moon's terrain, and their tables show each contact's shift.
They load the part of the limb an event needs (LOLA at 1/32°, 0.2–3.5 MB from
`data/lunar-limb/`, made by `tools/lunar-limb-tiles.mjs`) by themselves and
keep it for offline use; without it they use the detailed Moon if downloaded,
else a smooth limb, and say which. `node tests/lunar-contacts.mjs` checks it
against observed occultations and limb-corrected eclipse predictions;
`tools/lunar-dem.mjs` reads the elevation map in Node.
Phones, touch iPads and devices reporting at most 4 GB of memory use a
pre-sized 9.1 MB pack instead: 4096 × 2048 colour and 2880 × 1440
16-bit heights (about 3.8 km spacing at the equator). The pair decodes to
about 48 MiB instead of 191 MiB, before GPU copies. These are smaller
source files; decoding the desktop maps and then resizing them would still
incur the large memory peak. Existing desktop-sized phone downloads are
replaced automatically when online; offline they fall back to the standard
maps until the smaller files can be fetched. Heights are averaged before
packing their two bytes, preserving half-metre encoding.
Only the active Moon texture level is retained during zooming, temporary
resize canvases are released after upload, and phone Moon rendering is
limited to about one million pixels with a 1024 × 1024 lighting-cache
limit (4 MiB). These are memory budgets in addition to GPU size limits.
`node tests/lunar-mobile-browser.mjs` checks phone asset selection,
migration without decoding old large files, repeated zoom allocation,
Retina buffer limits, partial-decode cleanup and offline restoration.
Use `BROWSER_ENGINE=webkit` to run it in WebKit (omit `CHROME`). These
checks emulate the phone profile; they do not measure memory on an iPhone.
`tools/lunarmaps.py` reproduces the assets from NASA's
`lroc_color_poles_8k.tif` and `ldem_16_uint.tif` (Pillow and numpy required).
`node tests/lunar-detail-browser.mjs` checks height-map selection, deep-zoom
rendering against four rays, offline restoration and download failures.

The planets have
maps of their surfaces or clouds (`img/planets/`, from Solar System
Scope, CC BY 4.0, based on NASA's missions; Venus's clouds at a third of
their contrast, Uranus and Neptune reduced to their bands, Neptune in the
paler colour of Irwin et al. 2024; Saturn's, created by Björn Jónsson
from Cassini and Voyager 2 images), and so do Saturn's rings (Jónsson's
profiles from Voyager and Cassini: the light of their lit and unlit
faces and their transparency, more opaque seen more obliquely)
and the Galilean moons (Jónsson's maps from Voyager and Galileo images,
at the brightness of their albedos beside Jupiter's map, turned with
their longitude 0 toward Jupiter); `python3 tools/planetmaps.py <dir>`
writes Jónsson's (https://bjj.mmedia.is/data/planetary_maps.html), all
fetched the first time a
close-up shows them and kept in Cache Storage (`imks-data-planets`), so
they are not part of the offline download. Saturn's globe and rings cast
finite-Sun penumbras on each other. Solar-disk sampling starts above
256 rendering pixels per Saturn radius, and only where the estimated
transition spans at least 0.75 pixels; smaller shadows use the single ray.
The Sun's angular radius uses the planet's current distance, as for moon
shadows; older saved views retain the mean-distance fallback.
`facing` in `js/astro.js`
gives the longitude below the Earth: the IAU prime meridians (checked
against JPL Horizons; Venus's clouds turn in 4 days), Meeus's Systems I and II for
Jupiter, whose equatorial zone turns on System I. Jupiter's clouds drift,
so its map is turned to put the Great Red Spot where observers measure
it (`GRS` in `js/skyview.js`: 91° in System II on 2026 June 1, +1.75° a
month, from Sky & Telescope's transit tool; update it now and then). In Sky, a solar
eclipse cuts the Moon out of the Sun, its glare and (at totality) the
corona, and darkens the sky as a lower Sun would (to 8° below the horizon
at totality); the Moon in the Earth's shadow (`earthShadow` in
`js/astro.js`, as the lunar eclipses) is darkened in the penumbra and
reddened in the umbra, and lights the sky less. The **Events** panel (`js/eventspanel.js`,
shared with the Coelum app below) lists the events after the chart's time;
in iMKS, an eclipse or an occultation tapped there is computed as
`solareclipse`, `lunareclipse` or `occultation`, with its map or drawing.
Every planet's card also gives its geocentric solar elongation in degrees,
with east or west of the Sun. Cards give apparent diameters (the Sun,
the Moon, the planets and their moons) and the sizes of deep-sky objects
(OpenNGC's axes). A star's card
shows its B−V colour index, an estimated temperature and spectral type,
and a black-body spectrum. On phones the orientation button makes the
view follow where the phone points. Hold that button for 0.8 seconds and
release to open the outward-facing main camera beneath a translucent overlay
of the current Sky view. This uses the same gyro/compass tracker as normal
phone following: turning or tilting the phone moves the rendered sky, terrain
and labels automatically. Camera startup waits for motion access and preserves
tracking through the camera permission prompt. Pan aligns the model with the
real landscape, and pinch zooms both camera and overlay. **Close camera** returns to phone following;
a short tap of the phone button stops both. Loaded terrain and peak labels
remain available in the overlay through the existing Ground and Peaks layers.
Camera mode uses the phone's full roll even if Keep the horizon level is enabled.
The camera needs HTTPS and browser permission. Only video is requested; the
feed is processed locally, with no recording or upload. Camera access stops
on close, switching to Chart, hiding/leaving the app or closing the explorer.
The field of view comes from the phone model's published 35 mm-equivalent
focal lengths (`js/cameradevices.js`: iPhones, iPads, common Android phones),
adjusted for the actual video dimensions and viewport crop. iOS does not name
the model: the screen narrows it, and **Phone model** (Terra's Options,
Coelum's Configuration › Phone orientation) lets the user choose it; Android
Chrome reports it. Otherwise a 78° diagonal main camera is assumed. In
Terra's camera overlay, zoom buttons (.5, 1×, 3, from the phone's lenses) pick
the lens; the active one (yellow on grey) shows the zoom reached by pinching
and resets it when tapped, and a pinch that crosses a lens's step switches to
that lens at once, keeping the zoom shown, as phone camera apps do (back to
the wider lens 2% below the step; the last frame stays until the new lens's
first). A video frame still shaped against the screen (iOS) once the camera
and screen have been quiet for a second is asked for again, then with the
other shape: iOS Safari in portrait seems to take the size asked for the
other way round, so the request that brings the screen's shape is learnt per
screen orientation and saved; at start, the camera is opened afresh once if
neither works.
Video formats may use less of the sensor than the photo, so in Terra's
panorama the Lens panel's **Align two peaks** measures the video itself: drag
one peak of the drawing onto the camera image, then a second far from it; the
first stays put while the field of view and heading follow (`js/twopoint.js`).
Distortion is not modelled, and manual alignment remains necessary. Both views zoom to the same largest
magnification. The AZ/EQ/GA button chooses the mount: alt-az keeps the
horizon level with the zenith up; equatorial keeps RA and Dec of date fixed
with the celestial pole up; galactic keeps longitude and latitude fixed
with the galactic pole up. Clicks within one second cycle all three.
After a longer pause, clicks alternate between the endpoints of the last
fast sequence, skipping its intermediate mode. Three fast presses (or a
multiple of three) return to the starting mode and preserve the previous
pair. Holding selects the same next mode as a tap and sets ground and
atmosphere on for AZ, off for EQ or GA. The mode and pair are saved
for the next opening. The views keep
their cameras in the mount's frame and turn them to the horizon's to draw.
The lock button holds the selected object where it
is on the screen as time runs, in any mount; a drag moves it (and the
sky with it) under the finger, and it keeps tracking from there; zooms
keep it in place. The bottom bar shows a ruler under the
speed, a round angle at the center of the view, and the play button points backward when
time runs backward.

A normal selection has a yellow circle and four spikes, without a playback trail. Holding an object
for half a second selects it in red with the same marker, before release,
and keeps its playback trajectory as another object is selected. Hold more
objects to add their trajectories; hold a red object again to deselect it and
remove its trail. The yellow selection becomes the trajectories’ moving
reference; changing it rebases their existing histories. With no separate reference the trail follows the display's
coordinate frame. Camera locking remains independent of the trajectory reference.
Binary-system centers of mass appear as small grey crosses when their
components are resolved, and can be selected or found by searching, for example,
`Toliman barycenter` or `α Centauri barycenter`. Select that cross and long-press
a component to show its orbit relative to the center of mass. Empty-sky
selection clears all selections and trails.

The chart's built-in stars and downloads through magnitude 11 come from
[AT-HYG](https://codeberg.org/astronexus/athyg) v4.0 (David Nash): Tycho-2,
Hipparcos, the Yale Bright Star and Gliese catalogs, Gaia DR3 distances and
proper motions, and the IAU star names. V, B−V and the double and variable
flags of Hipparcos stars come from the Hipparcos catalogue (ESA, 1997), and
their positions from its new reduction (van Leeuwen, 2007), as AT-HYG gives
those of the brightest stars at 1991.25. AT-HYG is licensed CC BY-SA 4.0,
and so are the files made from it: `js/stardata.js` (the base catalogue;
5,800 stars after the binary-component overlay, to V 6 and all with a name,
a Bayer letter or a Flamsteed number, plus the modelled binary components) and
`data/stars-8.bin`, `stars-10.bin` and `stars-11.bin` (the others, in sky
tiles of 3°, each brightest first, 20 bytes a star plus the HIP and HD
numbers; the layout is described in the tool). To regenerate, download
`athyg_40.csv.gz` (AT-HYG's `data/`), `hip_main.dat` (VizieR I/239),
`hip2.dat.gz` (I/311) and `suppl_1.dat.gz` (I/259) — the last three from
https://vizier.cfa.harvard.edu/ftp/cats/ — into a directory and run
`node tools/stars.mjs <directory>`.

The magnitude-12 download retains the magnitude-11 stars and adds sources
from [ESA Gaia DR3](https://www.cosmos.esa.int/web/gaia/dr3), matched against
the retained catalog by HIP/TYC identifiers and J2000 position (within 2″,
or 10″ for Hipparcos systems whose integrated light is already represented).
Gaia's J2016.0 positions are propagated to J2000.0 before packing. New
sources have exact, searchable `Gaia DR3` identifiers; available HIP/TYC
cross-identifications are retained. The existing stars keep their original
astrometry, photometry and names.

For new sources, Johnson V and display B−V are **estimates**, derived from
observed Gaia G and BP−RP using the [DR3 photometric relationships](https://gea.esac.esa.int/archive/documentation/GDR3/Data_processing/chap_cu5pho/cu5pho_sec_photSystem/cu5pho_ssec_photRelations.html)
(Tables 5.9 and 5.10). The V selection uses −0.5 ≤ BP−RP ≤ 5; B−V is obtained
by inverting the published BP−RP versus B−V polynomial inside its validity
range. No dereddening is applied. Gaia sources without usable colour or
outside the V transformation's range are excluded, so this is not a claim
of a completely exhaustive V≤12 catalog. Missing proper motions are stored
as zero, missing/nonpositive parallaxes as unknown. Cards identify estimated
photometry; colours, temperatures and inferred spectral classes remain
approximate.

To regenerate, run `tools/gaia-stars.adql` as an asynchronous query in the
[Gaia Archive](https://gea.esac.esa.int/archive/), requesting CSV and
`MAXREC=10000000`, and save the complete result as `gaia-v12.csv`. Then run
`node tools/gaia-stars.mjs /path/to/gaia-v12.csv`. The importer checks the
independent DR3 selection count (2,323,409 unique sources, deduplicating
cross-match rows) and refuses a truncated
extract. It writes `data/stars-12.bin` and `data/stars-12.json`, including
source and output checksums, counts and attribution. STAR version 2 keeps
the original arrays and appends 8 bytes per star for Gaia's 64-bit ID (zero
for retained AT-HYG entries). Version 3 appends a float32 radial velocity
to version 1; version 4 appends it to version 2 (km/s, NaN unknown).
The reader accepts all four versions. The file
stays an optional download shared by both apps, outside their offline shell.
Validate with `node tests/gaia-stars.mjs` and, with Playwright configured as
for the other browser checks, `node tests/gaia-stars-browser.mjs`.
The 2026-11-11 browser check at 390×844 with 4× CPU throttling measured
median canvas chart renders of 4–42 ms and Sky renders of 5–25 ms across
dense Sagittarius and high-latitude fields at several zoom levels. Full
SVG chart generation took 9–71 ms. These are desktop browser measurements,
not a physical-phone benchmark; the densest fields can reduce frame rates.

This work has made use of data from the European Space Agency (ESA) mission
Gaia, processed by the Gaia Data Processing and Analysis Consortium (DPAC).
Funding for the DPAC has been provided by national institutions, in
particular the institutions participating in the Gaia Multilateral
Agreement. The combined downloadable catalog retains AT-HYG's CC BY-SA 4.0
license; full Gaia acknowledgement is included in `data/stars-12.json`.

`js/skydata.js` bundles the 88 constellation figures, boundaries and Latin
labels, and the Milky Way isophotes, via
[d3-celestial](https://github.com/ofrohn/d3-celestial), BSD-3-Clause (the
license is retained in the generated file). The figures are drawn between the
chart's own stars, so they change shape with their motions. To regenerate, download
`data/constellations.lines.json`, `data/constellations.json`,
`data/constellations.bounds.json`, `data/mw.json` and `LICENSE` from that
repository into a directory, then run `node tools/coelum.mjs <directory>`.
Chart positions include precession, nutation, proper motion, annual stellar
parallax where known, solar gravitational light deflection, and annual and
diurnal aberration. The shared frame uses IAU 2006 bias/precession, the
full IAU 2000A nutation (ERFA `nut06a`, evaluated every half day of TT and
expanded between) and CIO Earth rotation. Its matrix is cached at each TT timestamp. The compact
analytic ephemerides retain their original frame internally and are converted
to this modern frame at their output; the precision provider already returns
modern coordinates. The dated `radec`, `ecl`, `eq2ecl` and `ecl2eq` functions
use the same equinox and obliquity, including longitude-event searches. Earth position and velocity are shared across a frame;
downloaded stars retain tile culling,
with bounds expanded for these corrections. Playback caches catalog space
motion bases for at most a day while advancing stellar positions and updating
the frame, parallax, deflection and aberration each frame.
Coordinate grids retain their geometric rotations. Standard local `altaz`
and `radec` stellar positions include solar light deflection, and local
positions include diurnal aberration; geocentric positions exclude the latter.
Stellar detail cards report the included solar deflection. The solar monopole
model uses the ERFA angular limiter inside the opaque solar disk; magnification,
multiple images and planetary gravitational deflection are not simulated in
the chart; native refinement includes the planets' deflection.
Full-model ERFA checks span 1900–2099, with a sampled maximum discrepancy of
0.0123″, improved from 0.1681″ with the older frame. This is not an all-date
accuracy guarantee. Separate frame/rotation checks sample year −2000 through
6000 and agree with ERFA to within 0.001″ in the axes, and to 0.01 mas from
year 0 to 4000. The compact engine retains its heliocentric Earth state and first-order
aberration, which dominate the remaining modern-date stellar residual.
Frame-upgrade drawing/playback measurements are in `data/modern-frame-performance.json`.
Solar-deflection performance measurements are in
`data/solar-deflection-performance.json`. Artificial satellites retain their
geometric SGP4 convention. Stellarium desktop's
[Accuracy chapter](https://github.com/Stellarium/stellarium/blob/master/guide/app_accuracy.tex)
explicitly excludes solar light deflection, so near-Sun apparent stellar
positions can intentionally differ from Stellarium.

Radial velocities now come from AT-HYG for retained stars and Gaia DR3 for
new Gaia entries. They enter shared three-dimensional space propagation in
the chart, calculator, occultation targets and optional JPL reductions.
The vector retains its distance: radial motion changes annual parallax and
introduces perspective acceleration, without a first-order angular shift.
Missing velocities remain `null`/NaN, with zero assumed only for propagation;
cards distinguish unknown from measured zero. HYG-source zeros are treated
as unknown because that source historically uses zero for missing RV.
`tools/stellar-uncertainty.py` (after `tools/stellar-catalogs.py`) checks the
built-in stars against Hipparcos 2007, Gaia DR3, Pulkovo, GCRV, SB9, XHIP and
the Soubiran 2018 velocity standards: it fills
missing velocities (5,787 of the 5,799 chart stars have one), replaces those
that two catalogues contradict, and stores each star's errors and sources
(`data/stellar-uncertainty.json`). Run `tools/stellar-velocity-audit.py` with the
same source folder after it (`data/stellar-velocity-audit.json`).
`node tests/star-uncertainty.mjs` checks how the errors grow with time.
The V12 download contains 2,156,108 available radial velocities. Existing
catalogue positions and proper motions are retained; this enrichment is
not a new astrometric calibration or a treatment of variable spectroscopic RV.
Old offline catalogues still work; Layers offers **Update star motions** to
replace one explicitly. No catalogue is downloaded automatically.

Twenty visual binaries have fixed Kepler models, with both components
built in: α Centauri, Sirius, 61 Cygni, γ Virginis, Alula Australis, Achird,
ε¹ and ε² Lyrae, β Muscae, Dalim, ψ Velorum, ρ Ophiuchi, ζ Herculis and
η Ophiuchi, Castor, Procyon, 70 Ophiuchi, μ Cassiopeiae, β Coronae Borealis
(Nusakan) and 80 Tauri. Each system propagates its barycentre and adds mass-weighted
orbital displacements; component proper motions are not added again.
The component V magnitudes are separate rather than duplicated integrated
light. Common names and catalog IDs remain searchable; append A or B to
select a component. Chart playback updates the orbits on every frame.
Cards show the orbital period and USNO grade, flagging grades 4–5 as uncertain.
ρ Ophiuchi uses an explicitly adopted equal-mass, AT-HYG mean barycentre;
its absolute component positions are approximate. These fixed orbits do not
provide reliable millennial extrapolations, inner subsystems, or mutual eclipses.

The expansion screen requires ORB6 grades 1–3, primary V ≤ 6, secondary
V ≤ 12 and relative semimajor axis ≥ 0.2 arcsec. Of 129 screened pairs,
9 were already modelled and 6 have passed identity, barycentre,
mass-ratio and hierarchy review; 114 remain candidates, not accepted models.
The complete screening report is `data/binary-selection.json` and the
reviewed additions and source provenance are `data/binary-reviewed-additions.json`.
Castor represents the outer A–B orbit only; its Hipparcos component-A position
is corrected to the barycentre. Procyon uses the explicitly barycentric
Hipparcos solution. 70 Ophiuchi retains Gaia's actual J2016.0 reference epoch.
μ Cassiopeiae and β Coronae Borealis use explicitly barycentric Hipparcos
orbital solutions at J1991.25, with published dynamical masses and adopted
parallaxes from [Bond et al. (2020)](https://arxiv.org/abs/2010.06609) and
[Muterspaugh et al. (2010)](https://arxiv.org/abs/1010.4043), respectively.
The selected Hipparcos rows and Tycho identifiers are retained in
`data/binary-hipparcos-sources.json`. β Coronae Borealis takes its
systemic velocity, −18.0 ± 2 km/s, from SB9.
The ORB6 secondary magnitude occupies columns 74–78; the corrected parser
retains the tens digit, including Procyon B at V 10.8 and μ Cas B at V 10.7.

80 Tauri uses the grade-3 Torres (2019) relative orbit, published dynamical
component masses, parallax and fitted barycentric proper motion. Its absolute
position is the mass-weighted resolved Gaia DR3 pair at J2016.0; component
proper motions are not reused as systemic motion. Both Tycho component IDs
and Gaia IDs are retained. The predicted Gaia-epoch separation vector agrees
within 0.015 arcsec. Its systemic RV is the primary's (Pulkovo, 29.3 km/s),
with its orbital velocity as the error; the published masses have
appreciable uncertainties. Sources are in `data/binary-resolved-sources.json`.

The follow-up investigation covers all 115 pairs that were pending before
80 Tauri was accepted. `data/binary-candidate-audit.json` contains a separate
record for every pair, including the relative-orbit comparison, catalogue
identity, Hipparcos reference flag, available mass evidence and remaining
work. All 575 published separation/position-angle samples agree within
0.002 arcsec and 0.3 degrees after precessing the position angles to their
prediction dates. This validates reproduction of published models, not their
agreement with observations. Seven pairs would exceed the position-angle
tolerance if equinox-of-date precession were omitted.

None of these 115 Hipparcos entries is explicitly marked as a barycentre;
that does not rule out recovering a valid barycentre from other data, as
80 Tauri demonstrates. The other 114 pairs currently comprise 95 needing
an absolute solution, 17 with additional component/hierarchy scope flags,
one with missing Hipparcos astrometry (HIP 78727, ξ Sco AB), and one with a
corrected source identifier (ε Equ AB). These are follow-up categories,
not rejection decisions; other unreviewed hierarchy issues may remain.

Fifty-five pairs cross-match the Söderhjelm (1999) mass catalogue. Its
Table 1 astrometric mass ratios are distinguished from the photometric
estimates in Tables 3–4, and a HIP match is not treated as a match to a
particular hierarchy level. Twelve pairs have focused literature notes in
`data/binary-candidate-notes.json`. Especially useful follow-ups are:

| Pair | Available evidence | Remaining work |
| --- | --- | --- |
| δ Equ | PHASES dynamical masses and distance | Reconstruct the Hipparcos photocentre position and motion, or obtain a barycentric solution |
| η CrB AB | PHASES dynamical masses | Establish the absolute AB anchor and keep the wide companion outside this model |
| 10 UMa | Published astrometric mass ratio | Recover compatible barycentre astrometry |
| α Oph | Combined visual/RV dynamical solution | Adopt a consistent absolute anchor and systemic motion |
| 99 Her | Published component masses | Remove orbital motion from both primary position and proper motion |
| κ Peg | Published triple-system solution | Use subsystem masses and distinguish barycentre from photocentre |

ORB6 prints HIP 103579 for ε Equ AB; that points to an unrelated star about
40 degrees away. HIP 103569 matches both the source coordinates and HD 199766.
The selection report now uses HIP 103569 and preserves the printed identifier
as `cataloguePrimaryHip`. Almach BC also needs care: its orbit is for BC,
while the bright HIP 9640/Almach chart row is A. It must not be replaced with B.
Retained catalogue extracts and original download hashes are in
`data/binary-candidate-sources.json`. Reproduce the investigation with
`python tools/binary-candidate-audit.py` and check it with
`python tests/binary-candidate-audit.py` (NumPy, SciPy and ERFA). This is a
catalogue-level review of every pair with focused paper review for selected
systems, rather than an exhaustive literature survey.

Fixed orbital geometry is compiled once. Both components share one exact
orbit solve per system and timestamp, with a bounded cache of 20 systems
and no accumulated time history or interpolation. The six reviewed additional
pairs do not enlarge the optional catalogue downloads.

Relative elements and V magnitudes come from the
[USNO Sixth Catalog of Orbits of Visual Binary Stars](https://crf.usno.navy.mil/wds-orb6).
The barycentres and masses are made by `python tools/binary_barycentres.py`
(`--check` to compare) from the rows and papers in
`data/binary-barycentre-sources.json`: both stars in Gaia DR3 weighted by mass,
or the primary in Hipparcos freed of its orbital motion, with published masses
where there are some. Otherwise masses follow from the magnitudes (γ Vir, ε Lyr,
ψ Vel), or, for α Fornacis, from both stars' motion between Hipparcos and Gaia;
that method gives the published mass fraction of 61 Cyg, η Cas and 70 Oph within
0.02. The motions of ζ Her, γ Vir and Sirius agree with the century-long ones of the
Bright Star Catalogue within some 10 mas/yr; ξ UMa, in neither Hipparcos nor
Gaia, has Tycho-2's, which differs from it by 22. This app implements the actual ρ Ophiuchi AB, with equal masses.
Source hashes, attribution and assumptions are in `data/stellar-motion.json`.
Displayed stellar temperatures remain colour-derived in this release; Gaia NSS orbital
solutions are not substituted for relative visual orbits.

To reproduce the enrichment, put `athyg_40.csv.gz`, `gaia-rv.csv` (query
`tools/gaia-radial-velocities.adql`, CSV, MAXREC=10000000), and USNO's `orb6.txt`/`orb6-ephemerides.txt` in one
directory, together with the additional Hipparcos/Gaia source files listed
in `data/binary-reviewed-additions.json`. Run `python tools/stellar-catalogs.py <directory>` (NumPy), then
`python tools/space-motion-reference.py` (ERFA and SciPy). Source snapshots
must match the recorded hashes to reproduce the same output. To refresh only
the reviewed Hipparcos/Gaia additions and correct retained component photometry,
run `python tools/binary_expansion.py <directory>` with the pinned `orb6.txt`
and `orb6-ephemerides.txt`; this leaves optional downloads intact and uses
the checked-in Hipparcos/Gaia source rows. Run `python tests/binary-expansion.py`
to check photometric fields, band flags and barycentre rejection rules. The Gaia RV
extract is checked against an independent count of 2,161,040 source rows.
`node tests/starmotion.mjs` checks ERFA space motion, independent orbital
solutions, 100 published USNO ephemerides, barycentre conservation, drawing/
calculator agreement, playback, culling and unique components. Numerical
results are in `data/stellar-motion-validation.json`; agreement with these
models is not an estimate of observed astrometric accuracy.
`tests/starmotion-browser.mjs` checks mobile layout, binary selection,
legacy catalogue updates, shared caches and offline use in Chromium.
Interleaved before/after desktop Chromium measurements at 4× CPU throttling
are in `data/stellar-motion-performance.json`: stars-only playback was
7.7/7.8 ms and default playback 17.7/19.0 ms in that run. These are desktop
measurements, not a physical-phone performance guarantee.
The earlier 14-to-17-system expansion benchmark is
`data/binary-expansion-performance.json`. With the V12 catalogue loaded,
stars-only playback at 4× CPU throttling was 5.7/5.7 ms before/after;
default playback was 14.5/14.7 ms. Updating all binary components took
0.037/0.040 ms. At 6× throttling, combined playback and rendering was
99.9/99.0 ms. These measurements show little incremental cost; they do
not imply that dense V12 rendering meets a phone's frame budget.
`node tools/binary-orbit-audit.mjs` checks all seven elements of every system
against its USNO source record, and 100 published USNO ephemerides
(`data/binary-orbit-audit.json`). It does not validate the barycentres or masses.

Satellites (`js/satellites.js`) come from CelesTrak's groups: the space
stations and the brightest ones by default, science, amateur radio and
weather satellites on request (Layers). Their elements are fetched once a
day and kept in Cache Storage for offline use; SGP4 follows near-Earth
orbits only, so geostationary and navigation satellites are left out. In
the sky they are exact at every frame, sunlit (filled diamonds) or in the
Earth's shadow (outlines), with a short trail; modules and craft docked to
a station go with it. Their brightness is estimated from Mike McCants'
standard magnitudes (`js/satmags.js`; regenerate with
`node tools/satmags.mjs quicksat.mag`, the file in `qsmag.zip` from
<https://www.mmccants.org/programs/>), or a default of the group. The
calculator knows them by CelesTrak's names (`passes("SL-16 R/B #22285",
today)` for one of several with a name).

Comets (`js/comets.js`) come from the Minor Planet Center's file of their orbits
(`CometEls.txt`, 170 kB), fetched once a day and kept like the satellites. The
*Bright comets* layer, on by default in both views, shows those brighter than
about magnitude 8.5 at the date shown and at least 15° from the Sun; those to
magnitude 11 are found by the search, and the *Minor planets* layer draws them
too. Lost comets and fragments of a listed comet are left out, and so are dates
too far from the orbits' epoch. Magnitudes are forecasts, M1 + 5 log Δ + K log r,
often a magnitude or two off, more for new comets. For 2P, 7P, 10P and 104P, where
the MPC's values are magnitudes too faint, H1 and K1 are the BAA Comet
Section's (*Comet Prospects for 2027*). The calculator reads the same list
(`mag("2P", now)`). `node tests/comets.mjs` and `node tests/comets-browser.mjs`
check it, with some lines of the file in `tests/fixtures/comets.txt`.

The bottom location selector also offers **Earth center** (geocentric) and
**Sun** (the solar system barycenter; barycentric, close to heliocentric).
These origins update positions, distances, parallax and aberration, including
playback. Barycentric stars show astrometric space motion and binary orbits,
without observer parallax, aberration or solar light deflection. They offer EQ and GA mounts; AZ, ground, atmosphere, horizon grids
and rise/set times require a surface location. The barycenter display uses a
mass-weighted compact planetary model; selected-object JPL refinement uses
the kernel’s barycentric origin. The Sun is always hidden in the barycentric view. The standalone app remembers the chosen origin.

### Coelum, the app

The calendar-and-sun button on the right rail opens the **Daily almanac**,
a separate view that starts on the observing night of the app’s selected sky
time, in the selected sky timezone. Before sunrise it keeps the previous date;
after sunrise it shows the coming night. The boundary uses the first terrain
sunrise when a skyline is available, otherwise the theoretical sunrise. Dates
without a sunrise use local noon. Today returns to the observing night for the
current device time. Previous,
Next, Today and the shared Date and Time wheel picker (date only) browse civil
days without changing the sky. Square day arrows match the date input’s height.
Opening the page focuses its close button, keeping mobile keyboards closed.
The picker supports signed years and B.C. dates; its keyboard button enables
direct date entry, matching the Date and Time control.
It summarizes sunrise, sunset, daylight duration, solar noon, three levels of
twilight, Moon rise/set, lunar age and illumination at noon. Daily highlights
cover Moon phases, seasons, eclipses, planetary conjunctions, oppositions and
greatest elongations; tap one to show its time in the sky. Conjunctions frame
both objects together, using the same view as the Events window. Meteor maxima are
calculated separately for each year (2000–2100) by solving for the Sun's
geometric longitude in the J2000 ecliptic at the IMO 2027 working-list value.
The view gives the date/time in the selected timezone, marks peaks on the
current day, and shows Moon illumination at maximum. These are nominal regular
maxima, not dust-trail/outburst forecasts; broad peaks and timing uncertainty
are identified. The parameters and source link live in `js/meteors.js`.
The same almanac is available in iMKS's sky explorer and works offline.
Sun times and twilight share one card, with calculated times shown to the second.
Sun and Moon rise/set always show separate local-terrain and theoretical
columns. Theoretical times are amber; terrain
times show as unavailable until the location’s skyline is downloaded. A download button prepares missing
terrain. Seconds indicate calculation resolution; weather, buildings, trees and
terrain detail still limit observational accuracy.
The Moon and seven planets have a noon-to-noon visibility chart with thin
lines for the theoretical horizon and thick lines for local terrain, over a
daylight/twilight/night background. The lines overlap on the same centerline, with terrain rise and set times
rounded to the nearest minute at the bar endpoints. Select a row to open crossing times
and a sky view button in a modal, without expanding the chart. The Moon card
shows a textured lunar disk at local midday, including phase and libration. Repeated disappearances behind ridges are retained; crossings
shorter than the 30-second sampling may be missed. The night follows local
civil time, including daylight-saving transitions. Dates with no crossing say so.

*Tonight* (*On this night* for other dates) heads the page: what is worth
looking at from the place in that observing night, with the naked eye,
binoculars or a small telescope (`js/tonight.js`; the choice is kept).
Candidates are the Moon, the planets, the built-in deep-sky objects (not the
nebulae that want a filter or a camera; to magnitude 14, with a large telescope), 24 double stars and the comets to
magnitude 11 (a bright one within reach is always on the first page). The ranking adds up the height at the highest dark moment, the hours of the
best time (up to four), the light to spare over the instrument's limit (magnitude
4.8, 7.5 or 10.5; for doubles, of the fainter star) and how much there is to
see; moonlight, *Light pollution* and nights without full darkness lower
galaxies, nebulae and comets most. No more than four clusters, galaxies,
nebulae or doubles are listed. Times are those of the object card, over the
local skyline when it is downloaded; a tap shows the object at its highest dark
moment. When the forecast is on and covers the night, a line gives the cloud
cover while it is dark; it does not change the order.

With equipment saved in *Framing*, a button under each object names the
binoculars, or the eyepiece (with a Barlow if it is worth the change), that suit
it best; a tap shows the object in that field. With several telescopes, choose
one above the list. An object with a size gets the highest magnification that
leaves half its size of sky around it, up to 120× (150× for clusters); planets
the highest up to 200×; double stars the lowest that sets them 8′ apart to the eye,
from 30× to 200×; the Moon the highest that shows all of it; comets a field of
at least 1°, up to 60×. If nothing fits, the nearest is given. The
telescope's aperture may be saved too. The list is then for that telescope: its
limit is magnitude 10.5 for 80 mm (assumed where the aperture is not known) and
5 log₁₀(D/80 mm) more for another, double stars must be 150″/D(mm) apart, *More*
shows up to six (from 150 mm) or eight (from 250 mm) of each kind, and the exit
pupil stays above 0.5 mm (1 mm for clusters, 1.5 mm for galaxies and nebulae,
2 mm for comets) where an eyepiece allows. The panel gives the exit pupil and
says when it is over 7 mm or under 0.5 mm. These are rules of thumb: optics,
central obstruction and eyesight are not considered.
`node tests/tonight.mjs`, `node tests/tonight-browser.mjs` and
`node tests/tonight-equipment-browser.mjs` check it.

The card of a selected object follows it through the same observing night
(`js/detailnight.js`): its transit, and a chart of its altitude over the
twilights and, once the terrain is downloaded, the skyline beneath its path.
*Best time* is the stretch around its highest dark moment when it stays clear
of the skyline and above 30° (or within 5° of its peak, if that is below 35°).
Dark means the Sun 6° down for objects to magnitude 1, 12° to magnitude 4, and
18° for fainter ones and all deep-sky objects; where the night never gets that
dark, the next twilight is used, and the card says which. It gives the Moon's
phase and distance at the highest moment, but neither the Moon nor the weather
changes the best time. Artificial satellites have no such chart: the Events
panel lists their passes. `node tests/detail-night.mjs` and
`node tests/detail-night-browser.mjs` check it.

`coelum/` is the sky explorer as an app of its own, without the calculator:
it opens in full screen, now, at the place last chosen there (or the
location in iMKS's Settings), and installs separately (its own manifest and
icons). Its Events panel lists the visible passes of the satellites in the
next day (from 10° high, magnitude 4.5 or brighter; tap one to see it in
the sky at its start, at the real pace), the occultations by the Moon of
the planets and of the stars to magnitude 5 in the next month
(`js/occultations.js`: the Moon's path scanned hourly, the close ones
computed as `occultation` does; from the place, those seen there, with the
limbs and the contacts not seen), and the next solar and lunar eclipses
seen from the place, or anywhere on the Earth, after the time of the sky.
"Use my horizon and conditions" (`js/eventsky.js`) lists only what clears the
local skyline, through the air of the sky shown, and says when an event is
partly hidden.
It also lists the four Moon phases, conjunctions between planets and
between a planet and the Moon, planetary oppositions to the Sun, and
equinoxes and solstices (named by month for either hemisphere; from the
place, with the azimuths where the Sun rises and sets nearest each, over the
local skyline once its terrain is downloaded), and the lunar standstills
(see Archaeoastronomy below). Greatest elongations lists Mercury and Venus at their maximum angular
distance from the Sun, with eastern/evening or western/morning labels
and the angle in degrees. These Earth-centered events are listed in
both scopes regardless of local altitude; tap one to center the planet.
Phases, conjunctions and oppositions use geocentric ecliptic longitudes;
the lists show local altitudes when a place is selected. Local conjunctions require both bodies above the
horizon and show their average height; Moon conjunctions also show the
Moon's illuminated fraction. Phases and oppositions remain listed even
below the horizon. Tap a phase, opposition or seasonal event to center its body in the
sky, or a conjunction to frame both bodies together. More extends each list.
The telescope page for a planet with moons has its own Events button:
transits, shadow transits, eclipses and occultations of that planet's
moons, computed by the same engine as `moonevents()`. It searches a day
at a time; More extends the list. Tap an event to show the system at its
midpoint, keeping the telescope page open. Events already underway are
included. Times span first to last limb contact, including the penumbra
for eclipses and shadow transits; a second line gives the full phase when
there is one. Predictions are geocentric and cover each system's
span: 1600–2600 for Mars and Jupiter, 1750–2250 for Saturn, 1600–2400 for
Uranus and 1800–2200 for Neptune. The button
disappears when the telescope page closes and is
absent from Mercury and Venus close-ups.
Each occultation or eclipse opens the same map or drawing as
`occultation`, `solareclipse` and `lunareclipse` in iMKS, and Show in the
sky goes to it. Both apps load the same modules from `js/`
(`js/coelumapp.js` is the app's own part; the Events panel is
`js/eventspanel.js`, the eclipse sheets `js/eventview.js`), so a change to
either shows in both. In iMKS, `occultations(t, place)` lists the same
occultations as a table. On the same site
they share their storage (the places and objects looked up, the downloaded
fainter stars, the UTC setting) and `sw.js`, registered for each folder with
a cache of its own.

**Add to calendar** (`js/calendarexport.js`) makes a calendar file (iCalendar,
`.ics`) of an event, with the button beside it, or of all those listed: in the
Events panel, in the sheet of an eclipse or occultation, in the almanac (*On this
day*, the meteor maxima, and the *Tonight* list as one entry for the dark hours)
and in the events of a planet's moons. The file goes to the share menu of a
phone that accepts it, or is saved. Times are in UTC, so the calendar shows them
in its own zone; the text is in the language of the page, with the contacts of an
eclipse. An eclipse or occultation lasts from its first contact to its last (a
lunar one, its umbral part), or while it is in view over the local skyline; an
instant, such as a phase, lasts one minute. Seen from the place, passes carry a
notice 10 minutes before, occultations 30 and eclipses 60, which some calendars
ignore. The place is written in the file, and nothing is sent anywhere. Years
1800–9998. `node tests/calendarexport.mjs` and
`node tests/calendarexport-browser.mjs` check it.

The explorer, `js/coelumui.js`, keeps the views, the drawing, the selection and
the panels; its other parts are modules of their own: `js/coelummarkup.js` (the
page), `js/coelumicons.js`, `js/chartcamera.js`, `js/faintstars.js`,
`js/appupdate.js`, `js/updateoffer.js`, `js/shellversion.js`, and `js/coelum…` `air`, `alignment`, `detail`, `downloads`,
`framing`, `gestures`, `lens`, `measure`, `moons`, `phone`, `place`, `search`,
`terrain` and `timebar`. Each of the last group is a function called once, in
place, with `ui`: the explorer's shared state and functions, read when used.
A new module goes in the list of `sw.js` too; `node tests/offline-modules.mjs`
fails if one is left out, as the app would then not start offline.

**Framing** (a layer of the chart and the sky view: tap it in the Layers bar,
hold it to choose the equipment; `js/framing.js`) outlines at the centre of the
view what a telescope and eyepiece, binoculars or a camera would show, with its
magnification and field. The camera takes a focal length, a sensor (common ones
are listed) and a rotation: the position angle of the top of the frame, from
celestial north through east, or from the zenith for a level camera on a
tripod. Its sides are straight on the sensor, so they curve on the chart when
the field is wide; lens distortion is not included. The true field of an
eyepiece is taken as its apparent field over the magnification. Drag the sky
under the frame, or lock an object to keep it there. The equipment is saved on
the device. `node tests/framing.mjs` checks the outline against the directions
a camera would record, and `node tests/framing-browser.mjs` the layer.

Its panel also keeps a list of your equipment (`js/equipment.js`): telescopes
and lenses, eyepieces, Barlows and reducers, binoculars and cameras. Set the
values, save the piece under a name, and combine the pieces at a tap; tap a
Barlow again to take it off. With two or more eyepieces (or binoculars, or
cameras) saved, a bar over the sky switches between them; its name opens the
panel. The list stays on the device, and Reset all does not clear it.
`node tests/equipment.mjs` and `node tests/equipment-browser.mjs` check it.

**Angular distance** (the arc in the Layers bar, or Measure distance from here
on an object's card; `js/angulardistance.js`) draws the great circle between two
objects or points of the chart or the sky view and gives its length, with the
position angle of the second end from the first (PA, from J2000 celestial north
through east). A selected object is taken as the first end; further taps move the
second. Objects are followed as time runs, and free points stay fixed among the
stars. Values are between true directions, as seen from the chosen place: the
refraction that the sky view draws is taken out. They are as good as the drawn
positions, so for a close pair the last digit can exceed their accuracy. The ×,
the button or Escape ends it. `node tests/angular-distance.mjs` checks the
geometry, and `node tests/angular-distance-browser.mjs` the tool.

**Red night mode** (the eye in the Layers bar, Coelum only) shows the whole
app in shades of red, dialogs included, to keep the eyes adapted to the dark
(`js/redmode.js`). It is kept until turned off, and set before the page is
first painted. The system's own parts (keyboard, menus, status bar) keep their
colours, and so do the pictures saved or shared.
`node tests/red-mode-browser.mjs` checks that no pixel has visible green or blue in it
(`ENGINE=webkit` for Safari's engine).

**Stars in a photo** (the photo button on the right rail, Coelum only):
choose a photo of the night sky. Coelum finds its stars, works out where it
points, its field of view and its lens, and draws on it the constellation
lines and names, the named stars and the deep-sky objects. Switch each of
them on or off with the sky view's own layer symbols, along with the stars
it matched and the sky view's RA/Dec and galactic grids (curved through the
lens, denser as you zoom in). With the photo's time it also draws the
planets, Sun and Moon. With its time and place it gives the altitude and
azimuth it was pointing at, and adds the Alt/Az grid and *Horizon and
peaks*: the local terrain's skyline, the cardinal points and the peak names,
downloaded as for Coelum's Horizon and kept offline. No photo data is
needed: the stars alone are enough, about eight or more. *Solve up to*
picks the longest zoom to try:

- **5×:** phone lenses, fields wider than about 12°, with the built-in stars.
- **10×:** digital zoom or binoculars, fields down to about 6°. Needs the
  star catalog to magnitude 8 (Configuration › Milky Way).
- **20×:** small telescopes, fields down to about 3°. Needs the catalog to
  magnitude 10.

A wide photo is solved in a fraction of a second. Each longer zoom is tried
only when the shorter ones fail, and adds about one to a few seconds. When
the stars alone don't match and the photo has its time, place, tilt (iPhone)
and lens, Coelum searches around that. With its time and place, the solved
camera also sees through the air: the refraction of standard air at the
place's height is fitted across the frame, so stars low in the sky stay on
their marks (temperature and pressure are not known; they change it by
about 1% per 3 °C or 10 hPa). The summary says when it was. Show in the sky turns Coelum's view
to the photo, at its time and place when the photo has them, and pins the
photo on the sky view, its lens distortion included (`js/photooverlay.js`,
WebGL). A slider at the top blends it with the drawn sky; the labels stay
on top and objects are picked as usual. The × takes the photo away. Everything runs
on the device, in a worker (`js/coelumphoto.js`, `js/platesolveworker.js`,
`js/platesolve.js`). For the method, its tests and its limits, see
`work/plate-solving/README.md`.

There are two ways to save. *Save as shown* saves the photo at full size
with the drawings that are on, as a JPEG. *Save photo with AVM* saves the
photo itself, with its sky coordinates added as AVM (Astronomy
Visualization Metadata, XMP), which WorldWide Telescope, Aladin, PyAVM and
other astronomy tools read. A JPEG or PNG keeps its own bytes; other
formats are re-encoded as JPEG. Both carry the photo's EXIF and the AVM
(`js/avm.js`). The AVM gives the lens axis, the scale and the rotation
(TAN). Its embedded FITS header also models the lens distortion as SIP
polynomials, fitted to the solved lens within a few hundredths of a pixel
on typical phone photos.

### Archaeoastronomy

`js/archaeo.js` serves the study of alignments over the whole range of
dates, −13000 to 16999. Horizon altitudes are apparent, as surveyed, and the
refraction of a standard atmosphere for the eye's height is added to the
bodies.

- **Risings and settings over a horizon**: the first gleam (upper limb), the
  center or the whole disc of the Sun and the Moon over a level horizon or a
  skyline, with the time and the azimuth. Coelum's rise and set detail lists
  the azimuth of each event, theoretical and over the local terrain;
  `riseaz` and `setaz` give it in the calculator for a level horizon at a
  chosen altitude.
- **Declinations of horizon points**: `horizondec((alt, az), place)` gives
  the declination a point of the horizon marks (the refraction taken off; with
  `"Moon"`, its parallax too), and `decaz(dec, place[, horizon])` the
  azimuths where a declination rises and sets. Compare them with the Sun's
  or the Moon's declination at the epoch of interest (`radec`), which follow
  the obliquity's slow change.
- **Lunar standstills**: the major standstill, when the Moon's ascending node
  is at the equinox and its declination reaches ±(ε + i) in a month, and the
  minor one 9.3 years later. `standstill(t[, place[, horizon]])` dates the
  next by the mean node of Chapront et al. (2002) and gives the Moon's
  extreme apparent geocentric declinations within 550 days of it, with their
  times, to about 2″ of DE441; with a place, the azimuths where those
  declinations rise and set (the Moon's center, its mean parallax). Coelum's
  Events panel lists them, from the place with those azimuths (over its
  skyline, if chosen); a tap shows the Moon at its farthest north.

- **Heliacal risings and settings**: the first morning a star or a planet is
  seen in the twilight after its days lost in the Sun's glare, and its last
  evening before them; for Mercury and Venus also their first evening and
  last morning (`js/heliacal.js`). Whether a point of light is seen follows
  Schaefer's model of the limits of vision (1993, 2000): the extinction of
  Rayleigh scattering, aerosols, ozone and water vapour, the brightness of
  the twilight, daylight and night sky, and the eye's threshold, scotopic
  or photopic, for an observer of 36 in clear air (40% humidity), with the
  parameters of the Swiss Ephemeris' implementation. Each twilight is
  searched minute by minute from the Sun 18° below the horizon. Moonlight
  is left out: it would hide the fainter stars for days each month and make
  their dates jump. `heliacal("Sirius", t, place[, kind])` gives the next one,
  with when the object is first and last seen that day, the Sun's altitude
  and where it stands; Coelum's Events panel lists those of the planets and
  of the brightest stars in the coming year, from the place.

- **Alignment search**: what a direction pointed to (`js/alignment.js`).
  `alignment(azimuth, place[, horizon[, from[, to]]])` takes the declination
  the direction marks and lists the Sun, the Moon and the named stars to
  magnitude 2 that rose there (an azimuth east of the meridian) or set there
  (west of it), over the years given, −3000 to 2000 by default. A body counts
  when its declination is within two sigmas of the direction's. The sigma
  comes from the azimuth's and the horizon's uncertainties (0.1° each when
  none is given) and from 0.15° of refraction, and the Sun's and the Moon's
  discs widen the window. The Sun matches at a solstice in the years when
  the obliquity brought it there; otherwise on two days a year, counted from
  the nearest solstice or equinox, with the cross-quarter days flagged. The
  Moon matches at the limits of a major (ε + 5.29°) or minor (ε − 5.29°)
  standstill, or in some years of its cycle between them. Stars match in the
  spans of years their precession and proper motion brought them there,
  each with the year of the best match. A star counts where it is first
  seen rising or last seen setting: at its extinction angle, from the
  vision model of the heliacal events on a dark, moonless night in clear
  air (about 2.5° up for a first-magnitude star at sea level, by when it
  has moved several degrees of azimuth), or over the skyline if that is
  higher; `"geometric"` as a last argument matches where it crosses the
  horizon instead. In Coelum, the terrain lens'
  *What aligned here?* runs the same search for the point held, over the
  chart's year ± 1000; a match goes to its best year and selects the body.
  A match is a coincidence of directions, not evidence of intent: over
  centuries some bright star rises or sets at almost any azimuth.
- **Skyline declinations**: with local terrain loaded, Horizon's *Skyline
  declinations* (and the terrain lens' *What aligned here?*) charts the
  declination each point of the skyline marks, east (risings) and west
  (settings), against the lines of the chart's year: the Sun's center at
  the solstices, cross-quarter days and equinoxes, and the Moon's at its
  standstill limits, these with its parallax along the skyline. A table
  gives the azimuths where the skyline crosses each line, and a tap on a
  chart or an azimuth lists what aligned there. *Copy as CSV* copies the
  profile every 0.2°: azimuth, skyline altitude, declination and the
  Moon's declination. The terrain models leave out buildings and trees.

ΔT limits the times, not the directions: far in the past a rising's azimuth
stays precise while its hour is uncertain by up to hours (see
[ACCURACY.md](ACCURACY.md#long-range-accuracy)).

## Checks

`node tests/coelum.mjs` checks sky-chart geometry and catalog positions at
northern, southern and polar locations, and calculator integration.
`node tests/stellar-positions.mjs` compares stellar positions with independent
ERFA references, checks the shared frame/rotation from year −2000 through
6000 (the long-term precession and an integrated CIO locator far from J2000;
the reference tool takes about 20 minutes), isolates diurnal aberration and solar light deflection, and checks annual
parallax,
tile culling, selection and forward/reverse playback. Regenerate those
references with `python tools/stellar-reference.py` (development dependency:
pyerfa). `node tools/stellar-benchmark.mjs /path/to/baseline-checkout` measures
before/after drawing and playback with the magnitude-12 catalog in a phone
viewport, using the browser-test Playwright settings and 4× CPU throttling.
This desktop approximation does not replace measurements on a real phone.
The saved Horizons RA/Dec checks in `tests/run.mjs` are normalized from their
IAU76/80 observer frame with independent ERFA rotations in
`tests/fixtures/horizons-frames.json`; regenerate these with
`python tools/horizons-frame-reference.py`. Original Horizons values remain
unchanged. After normalization, the compact Uranus sample peaks at 4.017″;
its test allowance is 4.1″ instead of the previously rounded 4″.

`node tests/coelum-browser.mjs` checks the chart and realistic views,
search, layers, legend, fading full-screen controls, the eclipse link,
history and offline reuse in Chromium, using the Playwright options
described below.

`node tests/phoneorientation.mjs` checks phone tracking response at different
sample rates, compass rejection, stationary noise, zenith continuity, screen
rotation and manual alignment. `node tests/phoneorientation-browser.mjs` checks
panning as calibration and zooming while following in both apps, using the
same Playwright options. The explorer's `orientationDiagnostics` getter reports
sample rate, sample age, filtering error and the 95th-percentile draw duration
while following. Physical-device tests are still needed to measure sensor-to-screen
latency and compass accuracy.

Phone following uses relative attitude when available, with time-based adaptive
quaternion filtering. The compass gives magnetic north, turned to true north
by the declination of the World Magnetic Model 2025 (`js/geomag.js`, checked
against NOAA's test values). On iOS the heading names the direction of the
phone's back when it is upright and of its top when flat; north follows it
slowly (at most 2°/s) and only from fresh, steady readings while the phone is
still, because Safari does not expose a compass timestamp and its heading lags
behind turns. Panning calibrates alignment without stopping following. For
accurate north, select a known object, point the phone at it and use
**Configuration → Phone orientation → Align**. The heading part of an alignment
or drag is remembered for a week, in both apps, and applied to the next
session's compass. In Terra, `?compass` in the address shows the compass's raw
reading and what the tracker made of it above the compass scale. The
horizon-level option is remembered across sessions.

`node tests/phonecamera.mjs` checks camera field-of-view and projection geometry.
`node tests/twopoint.mjs` checks the two-peak alignment (focal length and
heading from synthetic sensors with errors) and the camera model database.
`node tests/phonecamera-browser.mjs` uses synthetic video and sensors to check
long press/tap behavior, initial field, pan/pinch, upright GPU video pixels,
permission denial, sensor-driven motion, delayed camera permission,
cancellation during a prompt, mode changes, page suspension
and track release on unmount. It does not open a physical camera. Test camera
permission, lens choice, rotation and alignment on real iOS/Android phones
before claiming calibrated landscape registration.

`node tests/functionhelp.mjs` checks function-help coverage and calling forms.

`node tests/diagnostics.mjs` checks error guidance and expression locations.

`node tests/run.mjs` checks dates and time zones, the calendars (against
the calendars of `Intl` where it has them), the holidays, and the Sun, the
Moon, the planets and the stars (against times from PyEphem and positions
from JPL Horizons and astropy). It needs no packages and takes a few seconds.

`js/longterm.js` holds the Sun, the planets and the Moon over −13000 to
17000, fitted to JPL's DE441: heliocentric series of the planets (fixed J2000
ecliptic) and a lunar series in the mean ecliptic of date, both with slowly
varying amplitudes. `python tools/de441-samples.py de441.bsp samples.npz` and
`python tools/de441-samples.py de441.bsp grid.npz grid` sample DE441 (the
3.3 GB `de441.bsp` of ssd.jpl.nasa.gov/ftp/eph/planets/bsp/; needs numpy and
jplephem), and `python tools/longterm-fit.py samples.npz grid.npz <dir>` fits
the series (needs numpy and pyerfa; `<dir>` holds `VSOP87B.mer` …
`VSOP87B.nep` of ftp.imcce.fr/pub/ephem/planets/vsop87/, whose largest terms
seed the frequency search; about 3 minutes on 8 cores).

`js/precisionframes.js` holds the long-term precession of Vondrák, Capitaine
and Wallace (2011), used before 1000 and after 3000 and blended into IAU 2006
in between. `js/precision-cio-longterm.js` tabulates the CIO locator integrated
along that pole: `node tools/longterm-cio.mjs` writes it. ΔT in `js/astro.js`
follows Table S15.2020 of Morrison, Stephenson, Hohenkerk and Zawilski (2021)
from −720 to 2019 (the same values as Skyfield's and Stellarium's copies), the
long-term parabola before it, and from 2010 yearly IERS values with their
predictions: `node tools/refresh-iers.mjs --write` updates them (monthly;
`node tests/iers-snapshot.mjs` warns after 60 days and fails after 120).
`js/precision-nutation.js` holds the IAU 2000A nutation: `python3
tools/nutation-2000a.py nut00a.c` writes it from ERFA's source, and
`--reference` (pyerfa) the references of `node tests/nutation.mjs`. `node
tests/longterm-positions.mjs` compares the Sun, Moon and planets with DE441
from −13000 to 17000; `python tools/horizons-longterm-reference.py` fetches its
references again. `node tests/heliacal.mjs` checks heliacal events against
the Swiss Ephemeris (`python tools/heliacal-reference.py ephe-dir`, with
pyswisseph). `node tests/archaeo.mjs` checks the lunar standstills
against DE441 (`python tools/standstill-reference.py de441.bsp`) and the
risings over skylines. `node tests/alignment.mjs` checks the alignment search: the Moon's
limits against the same standstills, the stars' spans of years against a
scan of their declinations, and their azimuths where first seen against
their risings over a horizon at that altitude, and the skyline's crossings
of the lines of reference against the risings and settings over it. `node tests/seasons.mjs` checks the equinoxes and solstices
against DE441 over the same span (`python tools/seasons-reference.py
de441.bsp`), and `node tests/star-motion.mjs` the space motion of chart stars
against ERFA at −13000 and 16999 (`python tools/star-motion-reference.py`).
`node tests/far-epoch.mjs` probes far epochs and the edges of each model's
span (the planets' moons, the Moon's librations and Saturn's rings against
Horizons, the seasons, the whole sky), `node tests/minor-bodies.mjs` the minor
bodies' errors and limits far from their epochs, and `node tests/riseset.mjs`
risings and settings against Skyfield, up to 78° N and 10 km.
`python tools/native-chunk-reference.py --positions de441.bsp
tests/fixtures/extended-native-states.json` recomputes the apparent positions
that `tests/precision-extended.mjs` checks, with the app's clock and frames.
See [ACCURACY.md](ACCURACY.md#long-range-accuracy).

`js/moons.js` holds series for the major moons of Mars, Jupiter, Saturn,
Uranus and Neptune, fitted to Horizons to the ends of its satellite
ephemerides: Mars and Jupiter 1600–2600, Saturn 1750–2250, Uranus 1600–2400,
Neptune 1800–2200. `MOON_SPANS` gives each system's interval, outside which a
planet is drawn without its moons. Their periodic amplitudes have cubic
secular terms, sharing the base series' trigonometric evaluations. To
regenerate them, use `node tools/moons.mjs <dir> --fetch`, `--validate` and
`--audit`, then `OPENBLAS_NUM_THREADS=1 python tools/refine-moons.py <dir>`;
with the result installed, run `--audit` and the refinement again (the fits
are cached), so that the allowances come from the new audit (development
dependencies: NumPy, SciPy and FINUFFT). The original constant-amplitude
fitter remains available as `node tools/moons.mjs <dir>`.

`js/moonseries.js`, the Moon over 1600–2400, has linear secular amplitudes.
Use `node tools/moon.mjs <dir> --fetch`, then
`OPENBLAS_NUM_THREADS=1 python tools/refine-moon.py <dir>` (NumPy and SciPy).
The original lunar fitter remains `node tools/moon.mjs <dir> 2`.
The training samples begin in 1601; the independent audit explicitly
includes both 1600 and 2400. `js/coast.js`, the coastlines of the maps of
the eclipses, comes from Natural Earth with
`node tools/coast.mjs ne_110m_coastline.geojson`.

Independent audits and reproducible comparisons are in
`data/astronomy-accuracy.json`. On the same 1,002 audit dates per body,
the Moon's maximum geometric error falls from 3.47″ to 1.42″ (RMS 0.59″
to 0.37″). Every planetary moon improves by at least a factor of two;
Io's maximum is 21 km, Europa's 22 km and Triton's 4 km. Hyperion and
Iapetus remain approximate (about 2,727 km and 1,122 km). These are sampled
errors, not certified bounds or statistical confidence intervals.

Moon event calculations account for finite moon disks, planetary
flattening, the Sun's actual angular size, umbra and penumbra, visible
shadow contacts at the Earth-facing limb, and differential light travel
time. They refine local minima between coarse samples to catch short
grazes. Returned event arrays retain `[kind, begin, end]`, with `contacts`
(C1–C4, penumbral P1/P4, center crossings) and `errors` properties.
Contact uncertainties use the motion perpendicular to the boundary, so
they increase for grazing events. Atmospheric limbs, mutual moon events,
rings covering moons, and local-observer parallax are not modeled here.

The satellite apparent offsets match Horizons' convention
`(RA_moon − RA_planet) cos(Dec_planet), Dec_moon − Dec_planet`; drawing
coordinates remain tangent-plane coordinates. The reduction includes
nutation, differential annual aberration, and the moon's and parent's
motion during differential light travel time. Rendered shadows use their
own casting positions and the current solar angular radius.

For an independent comparison, `tools/stellarium-check.py <dir> <sources>
--fetch` downloads and compiles the pinned Stellarium analytic ephemerides
(C compiler and NumPy needed). The report names the revision and exact
configuration: VSOP87/ELP82B, MarsSat, L1.2, TASS 1.7 and GUST86. Stellarium
using DE440/441 is a different configuration. Differences between these
older satellite theories and current Horizons are recorded, rather than
assumed to be errors in this app. Triton has no matching routine in this
comparison. The C sources remain in the development cache and are not
shipped in the app.

Run `node tools/moons.mjs <dir> --audit` and
`node tools/moon.mjs <lunar-dir> --audit`, then
`node tools/astronomy-accuracy.mjs <dir> <lunar-dir>` to regenerate the
budget and compact offline fixtures. The audit dates are independent of
the fitting and initial validation samples. Satellite validation uses
stratified dates over the entire interval, fixing the former
sorted-then-sliced date selection. `tools/astronomy-benchmark.mjs` measures
frame calculations and event searches; an optional baseline directory
allows interleaved comparisons (`data/astronomy-performance.json`).

Solar-eclipse and lunar-occultation contact calculations still use a smooth
mean lunar limb. The refined ephemeris improves their positional input;
Sky's visual terrain silhouette does not provide validated terrain-dependent
contact times or precise Baily's bead predictions. Earth-rotation uncertainty
still limits long-range eclipse geography. Precise stellar occultations
by Uranus and Neptune should use the native JPL refinement rather than
the approximate VSOP87 positions. Independent moon-event checks now include
246 limb, eclipse and visible-shadow contacts; the native shadow observer
uses the Earth-to-planet ray. A pinned Stellarium 26.3 satellite-orbit
comparison and the terrain-data requirements are documented in
[`workers/ephemeris-static/README.md`](workers/ephemeris-static/README.md).

Event detail sheets offer a fixed-size **JPL Ephemeris** switch. DE440 is
preferred in its coverage; DE441 supplies the supported historical dates.
It computes local solar-eclipse or occultation contacts at the selected
place, or geocentric lunar-eclipse contacts, in a dedicated worker. The
sky and calculator retain their compact ephemerides. With JPL selected,
eclipse/occultation maps and local contacts use the same native provider.
Solar-shadow playback interpolates a small worker-generated position grid
instead of evaluating native coefficients on animation frames. Refinement is explicit; opening a sheet or playing the sky
does not download a year or start a precision worker. Selecting another
place invalidates the refined contacts. Closing the sheet, cancelling,
starting another refinement or finishing the calculation releases the
worker. A stalled job times out after 60 seconds.

`data/precision/1900.bin` through `2100.bin` retain the native Float64
Chebyshev records from JPL DE440s, with three-day overlaps at the year
boundaries. The largest year is 122,440 bytes; all years together occupy
about 21.5 MiB on the host. The phone loads one year per calculation.
Downloads are streamed with a 512 KiB file limit and checked against the
index's exact size and SHA-256. The separate `imks-data-precision-v1`
CacheStorage cache, shared by both apps, is limited to 8 MiB and evicts
older downloads. Neither service worker puts these data in its app asset
cache. The clear button removes downloaded event data; a cached year can
be reused offline. These buffer/storage limits do not describe the whole
JavaScript worker heap, which also contains code and compact models.
Asynchronous streaming, integrity checks and cache access run in the page;
the validated buffer is transferred to the worker without copying. This
also avoids WebKit cache inconsistencies between restarted workers.

The optional reduction uses barycentric light time, light
deflection by the Sun, Jupiter to Neptune and, for a local observer, the Earth
(checked by `node tests/planetary-deflection.mjs` against Skyfield and ERFA), relativistic aberration, IAU 2006 precession and IAU 2000A
nutation, with CIO Earth rotation. IERS daily UT1 and polar motion are included where available;
elsewhere the app retains its ΔT model and reports rotation uncertainty.
The packed IERS series includes both observations and predictions, not a
live feed. Future civil-time labels outside that series are estimated UT;
unknown future leap seconds are not predicted. Planetary system
barycentres are corrected using the compact satellite models; this does
not supply precise orbits for individual satellites or make outer-planet
occultations authoritative. Stellar positions retain the catalog's own
proper-motion and parallax limitations. Lunar terrain and atmospheric
limb effects remain outside this refinement; lunar eclipses retain the
existing enlarged-Earth shadow convention. Seconds displayed are not an
accuracy guarantee for observed contacts.
The cached index pins the downloaded Earth-orientation snapshot. Published
endpoint versions provide updated snapshots; old fragments are evicted
automatically within the bounded cache.

`node tests/precision.mjs` checks all yearly checksums and boundaries,
588 native SPK states, ERFA frame matrices, 108 independent Skyfield
apparent positions and 13 event cases (including a no-event case).
It also checks 798 apparent positions of Mars to Neptune and their 20 major
moons against Skyfield, at 13 dates from 1610 to 2490 (`node
tests/precision-outer.mjs`; references and kernel excerpts from
`tools/outer-native-reference.py`, which needs 3.6 GB of NAIF kernels).
Sampled position discrepancies are below 0.0006″ and contact differences
below 0.08 s, using common time/radius/shadow assumptions; these measure
implementation agreement, not DE440's physical uncertainty over two
centuries. The detailed report is `data/precision-accuracy.json`.
`tests/precision-browser.mjs` checks phone layout, CPU-throttled animation,
worker cancellation/release, checksum recovery, bounded cache eviction,
and offline reuse in both apps using Chromium. WebKit verifies online
calculation and cache-only reuse; its test browser's offline emulator
prevents even a trivial local worker from starting, so actual offline
behavior on iPhone remains to be checked. Reports record this limitation.
Desktop browser throttling does not replace testing
on an actual iPhone 12.

Regenerate the year files with `python tools/precision-data.py de440s.bsp
--eop finals2000A.all` (NumPy and jplephem). Generate independent references
with `python tools/precision-reference.py de440s.bsp --eop finals2000A.all`
(Skyfield, SciPy and ERFA), then `node tests/precision.mjs --report`.
Preparation tools contact no service at app runtime. DE440s and the full
DE440 have the same solution within the smaller kernel's interval.
The retained yearly-pack path covers 1900–2100; the native path below
provides the extended dates and bodies.

The preferred replacement is free static hosting: see
[`workers/ephemeris-static`](workers/ephemeris-static/README.md). Verified
original ephemeris and IERS files are split once into exact 256/512 KiB chunks;
phones request the chunks for the selected date on explicit refinement.
The original native coefficients are preserved, with per-chunk SHA-256
verification. There are no yearly extracts on this path. Extraction and
calculations run in a background worker, with at most 1 MiB of resident
raw chunks and an 8 MiB persistent payload cache. No R2 bucket or server
calculation is used; static asset requests use Cloudflare's free hosting.
The versioned catalogue adds DE441 outside DE440, through the hosted
astronomical-year range `HISTORICAL_YEARS` of `js/precisioncatalog.js`
(now −13000–16999; `node tools/prepare-native-chunks.mjs` prepares the
years it is given, by default −13000–16999), plus MAR099, JUP365, SAT441, URA184 and
NEP097 for native planet centres and 20 natural moons within their coverage.
DE440 remains preferred whenever it covers the requested interval.
`STATIC_DATA_URL` in
`js/precisionconfig.js` selects this path. Existing yearly data remains
available as an alternative configuration and is not requested with a
static URL configured.

`node tests/precision-static.mjs` checks native extraction, offline reuse,
checksum verification, cancellation, cross-chunk reads and cache eviction.
Set `STATIC_STAGED` to test the full data against 13 independent event
references. `tests/precision-static-browser.mjs` exercises the actual app
against a separate CORS-enabled static server, or a live `STATIC_URL`.
Desktop animation measurements are in `data/static-ephemeris-performance.json`
and `data/static-ephemeris-webkit-performance.json`; real iPhone memory and
animation checks remain necessary before public release. The previous
R2 range transport remains optional; see [`tools/r2`](tools/r2/README.md).

Planet, Sun, Moon and natural-moon detail cards offer a Local/Geocentric
segmented switch, styled like Chart/Sky, followed by the JPL Ephemeris button.
The coordinate switch works for both models. JPL updates the existing fields;
turning off its highlight restores the compact model without another download
or worker. The button keeps its JPL Ephemeris label in both states.
With JPL selected, positions follow the chart clock during forward or backward
playback and time changes, using a retained worker and the loaded records.
A request covers about one day centred on its time (less at kernel boundaries);
leaving this interval restores approximate coordinates with a prompt to load
the new time. Playback does not download more data. Changing the object or
place, hiding the card or closing it releases the worker. Results
identify a system barycentre or compact planet-centre correction when
native centre data is unavailable. No download or numeric worker starts
merely by opening a card or playing the animation. The first day of Jupiter/Saturn moon events also offers JPL refinement
using native planet-centre and satellite records. Other systems, the
calculator and unrefined searches retain the compact models. Native
searches run one day at a time; Next day opens a new explicit request. Extended numerical checks and
phone-sized browser checks are documented with the static-data service.
`node tests/precision-playback.mjs` checks exact evaluation throughout the loaded
interval, forward/backward time changes, coverage limits and record reuse.
During loading the same button reads Downloading…; clicking it cancels the
job and discards its new fragments, retaining previously cached ephemerides.
There is no manual clear-cache control; the bounded cache evicts old data.

The earlier extraction Worker prototype is retained in
[`workers/ephemeris`](workers/ephemeris/README.md), named
`astrolabium-ephemeris` for the intended Astrolabium branding. It reads
bounded native SPK byte ranges from JPL and returns only a short date-window
extract; it needs no yearly production files or full-kernel phone
downloads. It also supports separate planetary-satellite kernels.
To use that prototype instead, set `EPHEMERIS_SERVICE` in
`js/precisionconfig.js` with both static and R2 URLs empty. With a service configured,
DE440 dates are offered from 1550 through early 2650 where native coverage
exists; satellite coverage is the intersection with the selected kernel.
The active historical DE441 implementation uses the versioned static
catalogue above rather than this prototype service.

`node tests/ephemeris-service.mjs` checks 140 native states against
independent jplephem evaluations, type 2/3 records, exact native planet
centres and satellite positions, bounded range reads, origin restrictions,
checksum validation and offline cache reuse. The native service browser
test runs the actual app at 6× CPU throttling and verifies zero annual-file
requests; see `data/native-ephemeris-performance.json`. Satellite event
searches still use their existing compact models; supplying native
satellite positions does not yet switch those event searches.

OpenNGC is available in **Configuration → Deep sky → Download OpenNGC**
in both apps. The optional 0.85 MB download expands the 232 built-in objects
to 13,366 distinct objects from NGC, IC and the OpenNGC addendum. Search
finds every downloaded object; fainter atlas symbols appear progressively
with zoom, and a selected object is always shown when the Deep sky layer
is on. The calculator also resolves the downloaded designations. Removing
the download restores the built-in selection. Cache Storage keeps the data
for offline use across app updates and shares it between the two apps;
where storage is unavailable, the download lasts for the current session.

The data is by Mattia Verga / [OpenNGC](https://github.com/mattiaverga/OpenNGC),
licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
(license text: `data/openngc-LICENSE.txt`). `data/openngc.json` records the
pinned revision, source checksums and attribution. To regenerate, download
`database_files/NGC.csv` and `database_files/addendum.csv` from revision
`be3cd6c5498806a2fbb2f7e0452ef802dbb02be0`, then run
`node tools/openngc.mjs <directory>`. The conversion retains positions,
types, angular sizes and common names, folds duplicate designations into
their master entry, and omits nonexistent entries or missing positions.
The original built-in rows keep their positions and names. Magnitudes use
V where available, otherwise B (identified as blue magnitude on the card);
missing magnitudes stay unknown. This covers NGC/IC rather than all the
catalogs included in Stellarium. Check with `node tests/openngc.mjs` and
`node tests/openngc-browser.mjs` (the usual Playwright options).

`js/catalog.js` holds the stars named by the IAU (IAU Catalog of Star
Names, with proper motions and parallaxes from the HYG database), the
Messier and other named deep-sky objects (OpenNGC, CC BY-SA 4.0) and the
capitals and cities of 500 000 people or more, with their elevation
(GeoNames, CC BY 4.0): `node tools/catalog.mjs <dir>` writes it from the
files listed at the top of the tool. Other names are looked up online when
asked for: objects in SIMBAD (CDS, through Sesame), places in OpenStreetMap
(Nominatim, ODbL) with their elevation from Open-Meteo (Copernicus DEM).

`js/minorplanets.js` holds the orbits of about 175 minor planets (the
brighter ones, the dwarf planets, some visited or famous) on the first of
January of each year from 2016 to 2040: `node tools/minorplanets.mjs <dir>`
fetches them from the JPL Small-Body Database and Horizons into `<dir>`
(once). Pluto's are those of the Pluto–Charon barycentre. More than a year from
those epochs a minor body's card gives its estimated error, and where that
passes 2° the sky no longer draws it and the calculator gives an error. Other minor planets and the comets come online from the Minor
Planet Center, artificial satellites from CelesTrak, followed with SGP4
(`js/sgp4.js`, near-Earth orbits only), checked against python-sgp4.

`img/moon.webp`, the near side of the Moon for the lunar eclipses, comes
from NASA's LRO colour map (Scientific Visualization Studio, CGI Moon Kit,
public domain): `python3 tools/moondisk.py lroc_color_poles_1k.jpg` writes
it (numpy and Pillow).

Lunar eclipses in Sky use the visible area of the finite solar disk at each
point on the Moon, plus faint atmospheric red light that fades toward the
umbra's center. Lighting and exposure are calculated in floating-point linear
RGB before conversion to the display; totality increases the disk's exposure
smoothly, while the surrounding sky follows the Moon's actual integrated
illumination. The GPU and Canvas fallback share this model. The lunar eclipse
sheet's Simulation close-up uses the same surface renderer, with libration
and relief. Click an event time in either tab to open Sky at that instant,
centered on the Moon at a close-up zoom; worldwide events keep the current
observing location. Atmospheric colours represent a typical eclipse; clouds and volcanic aerosols can make
real eclipses brighter or darker. `node tests/lunar-eclipse.mjs` checks the
light model against numerical solar-disk integration;
`node tests/lunar-eclipse-browser.mjs` checks rendered lighting, crop/rotation
and the fallback (`ECLIPSE_SCREENSHOT=/path/to/preview.png` saves a preview).
`node tests/lunar-page-browser.mjs` checks the eclipse sheet, image export,
and event navigation in Coelum and iMKS.

At high zoom in Sky, sunlit lunar features appear in blue when Labels is on.
Tap a feature (also with Labels off) for its name, type, size and coordinates.
The selected feature is outlined by an ellipse projected onto the lunar surface;
its size follows the catalogue diameter/extent, rather than a surveyed boundary.
Lunar names also appear in Search, distinguished from stars with the same name.
Selecting one opens Sky, centers the feature and sets a useful zoom. Permanently
hidden lunar centers are excluded from Search using a conservative libration
envelope (±10° longitude, ±8° latitude); potentially observable limb features
remain searchable. Temporarily hidden or unlit features are identified in the
results. Selecting an unlit feature on the visible hemisphere keeps the entire
Moon in view and marks the searched location, even below the automatic label
zoom threshold. Features beyond the limb frame the Moon without a highlight. Other search results
also reset the zoom to suit the object's angular size or surrounding field.
The feature layer starts when the Moon is 240 CSS pixels across; smaller
features become selectable as their apparent size grows. Features beyond the
limb, on the night side or inside Earth's umbra are excluded. The detailed
Moon texture and WebGL renderer are required for surface alignment.

Mars surface features are available on the textured disk in **Sky** and in
**Moons of Mars**, opened from Mars's detail card. The offline catalogue contains 2,054 unique approved
IAU/USGS names. At a globe diameter of 240 CSS pixels, feature centers become
selectable, with labels added progressively by apparent size and prominence.
Search switches to Sky and frames a visible, sunlit feature directly; small
craters get a closer view. An unavailable feature frames Mars without a
highlight. Tap a surface feature or its label to select it and show its contour
and details.

Contours use measured crater ellipses from Robbins's 2020 release, mapped
USGS/OpenPlanetary polygon footprints, or derived ellipses for suitable compact
landforms. Eight familiar albedo markings have approximate identification
contours digitised from Martin Lewis's 2022–23 reference map; their cards show
the epoch and the fact that these markings can change. Other albedo names
retain center markers. Each card identifies its geometry source and shows
ellipse axes when available. All shapes rotate, foreshorten and clip at the
limb/terminator with the same globe as the texture. Polar caps are unchanged.
Sources, filters, caveats and rebuilding instructions are in
[data/mars-features.md](data/mars-features.md). Tests:
`node tests/marsfeatures.mjs`, `node tests/marsfeatures-browser.mjs`.

Surface features follow ordinary objects in Search; use a Moon/Mars prefix
to search them directly. Search uses status icons with a key containing only
symbols in the current results; tap or hover an icon for its meaning.

`js/lunardata.js` bundles 9,087 approved IAU/USGS lunar names, including
lettered craters, from the [Gazetteer of Planetary Nomenclature](https://planetarynames.wr.usgs.gov/Page/MOON/target)
(LOLA 2011 coordinates). `python3 tools/lunar-features.py <official KMZ>`
regenerates it. `node tests/lunarfeatures.mjs` checks surface alignment,
illumination and feature selection; the high-zoom browser tests cover labels
and taps on the rendered Moon (`node tests/lunarfeatures-browser.mjs`).

`node tests/languages.mjs` checks translation parameters, localized planet search,
label picking and date parsing. `node tests/languages-browser.mjs` checks both
apps in all four languages, live updates, persistence, separate preferences,
protected user data, and calculator conversions. They use the same Playwright
options as the other browser checks. `node tests/tooltips-browser.mjs` also
checks complete hover instructions across mount, layer and playback changes in
both apps. UI messages live in `js/translations.js`
(Italian, French, German columns); missing messages fall back to their English
source. `translate="no"` protects user content from presentation localization.

`node tests/almanac.mjs` checks civil-day bounds, polar daylight, lunar
crossings, known event dates, meteor activity windows, terrain crossings,
repeated ridge occultations and daylight-saving night bounds.
`node tests/almanac-browser.mjs` checks date navigation, sky-time independence,
responsive layout, cached terrain, keyboard-accessible planet modals, textured Moon rendering and
opening daily highlights or planets, with the same Playwright options.

`node tests/coelum-app.mjs` checks the Coelum app: its place at the start,
full screen, the eclipses from a place and anywhere, their sheets and the
sky then, phases and oppositions centered on their bodies, conjunctions
framed around both bodies in both views, the satellites and their passes,
the occultations, and offline
use, with the same
Playwright options. CelesTrak is not reached by the tests: this one serves
`tests/fixtures/celestrak.json` (some satellites of November 2026), the
others an empty list.

`node tests/eventsky.mjs` and `node tests/events-horizon-browser.mjs` check the
events over a local skyline, `node tests/constellation-motion.mjs` the moving
figures and the labels, `node tests/search-language-browser.mjs` the names in the
search field.
`node tests/eventspanel.mjs` checks the event searches, their longitude
conditions, local horizon filtering, average heights, Moon illumination,
seasons, chronological order, pagination and cancellation.
`node tests/mooneventspanel.mjs` checks planetary moon events, their
midpoint states, chronological order, ongoing events and cancellation.
`node tests/moon-contacts.mjs` checks finite disks and shadows, projected
ellipses, visible shadow contacts, short grazes and validation-date coverage.
`node tests/astronomy-accuracy.mjs` checks the Moon and all 20 planetary
moons against independent Horizons samples and pinned Stellarium references.
`node tests/moon-events-browser.mjs` checks the contact UI on a phone,
full-phase times, ongoing events, pagination and offline use, with the same
Playwright options as the other browser checks.

`node tests/browser.mjs` checks the app in Chromium at phone size, with
simulated sensors (position, motion, compass, microphone). It needs
Playwright (`npm install playwright-core`, then `CHROME=/path/to/chrome`;
`PLAYWRIGHT=/path/to/playwright-core` if it is installed elsewhere), and
skips without it.

`node tests/places.mjs` checks online search, selection and offline reuse in
the Places modal, using the same Playwright and Chromium options.
`node tests/place-lookup.mjs` checks settlement selection over namesake
administrative areas, including Carisolo's separate village node and Rieti's
city centre. Unlinked municipal boundaries are resolved through Photon's OSM
place nodes within the selected boundary; an unresolved centre asks for an
address or coordinates rather than choosing an arbitrary point in the area.
`node tests/place-cache-browser.mjs` checks migration of older saved coordinates,
including the selected location on reopening Coelum, corrected offline reuse,
and preservation of manually edited elevations. Older online lookups refresh
once before reuse; current lookups continue to work offline.

`node tests/history.mjs` checks history search, pinning, persistence and backup
compatibility, using the same Playwright and Chromium options.

`node tests/sky-picking.mjs` checks sky selection visibility and brightness
priority for unresolved stars and planetary moons. `node tests/sky-picking-browser.mjs`
checks the rendered visibility rules, label targets and zoom behavior, using
the same Playwright and Chromium options.

`node tests/sessions.mjs` checks session migration, isolation, drafts, duplication
and backup restoration, using the same Playwright and Chromium options.

## Publishing on GitHub Pages

1. Create a new public repository (e.g. `imks-units`).
2. Upload all files of this folder to the repository root
   (Add file → Upload files; include `.nojekyll`).
3. Settings → Pages → Build and deployment → Source: *Deploy from a branch*,
   Branch: `main`, folder `/ (root)` → Save.
4. After a minute the app is at `https://<user>.github.io/imks-units/`.

To publish a new version, upload the changed files (`index.html`,
`styles.css`, `js/`, `coelum/`) and bump the version in `CACHE` in `sw.js`
(e.g. `imks-v2`) so installed copies of both apps pick it up. Coelum is then
at `https://<user>.github.io/imks-units/coelum/`.


Terrain integration checks:

```sh
node tests/terrain.mjs
node tests/terrain-quality.mjs
PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/terrain-fallback-browser.mjs
PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/terrain-quality-browser.mjs
PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/terrain-limbs-browser.mjs
PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/terrain-browser.mjs
```

`TERRAIN_BROWSER=webkit` with the matching WebKit launcher in `CHROME` runs the
same integration checks in Safari's engine. They cover worker generation,
explicit height cache keys, cancellation, offline reload, shared Coelum/iMKS
storage, and the June 21, 2026 20:35 UTC twilight-lighting regression. The
terrain lab in `tools/terrain-lab` remains available for source comparisons.
Sparse DEM coverage, including missing offshore tiles around Rieti, uses
lower source zooms until a complete baseline covers the panorama. Expected
404s are recorded separately from download errors; missing land is never
silently replaced with an assumed sea-level height.


Terrain shadow and water regression checks:

```sh
node tests/terrain-water.mjs
node tests/terrain-osm-water.mjs
PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/terrain-shadows-browser.mjs
node tests/terrain-shadows-moving.mjs
PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/terrain-shadows-moving-browser.mjs
PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/terrain-water-reflection-browser.mjs
```

The same shadow check supports `TERRAIN_BROWSER=webkit`. It tests a known lit
slope at sixteen Sun positions, including near/far shadow-map transitions;
shadow-on must match shadow-off without false dark bands, while a separate ridge
still casts a real shadow. Receiver plane normals,
per-tap depth correction, subpixel-rasterisation bias and cascade blending keep
this independent of camera zoom. The centred exposure controls retain the previous
approved brightness (day 2^0.7 and night 4 as internal exposure multipliers).

Atmospheric rendering checks: `node tests/atmosphere.mjs` and
`PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/atmosphere-browser.mjs`.
The browser checks compare dry/humid lunar halos in CPU and GPU rendering,
phase dependence, dawn/dusk/day terrain, atmosphere-off behavior and saved controls.
`node tests/scattering.mjs` checks physical and numerical transport invariants.
`PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/scattering-browser.mjs`
compares GPU and CPU skies to reference transport integrations. Set
`SCATTERING_PREVIEW=/tmp/sky.png` to export a daylight/sunset/twilight/moonlight gallery.

Volumetric mountain-shadow check:
`PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/atmosphere-terrain-shadow-browser.mjs`.

Precipitation checks: `node tests/precipitation.mjs` and
`PLAYWRIGHT=/path/to/playwright-core CHROME=/path/to/chromium node tests/precipitation-browser.mjs`.

## Copyright and licence

© 2026–2027 Marco Lombardi. The programs may be used, changed
and shared for any noncommercial purpose, under the [PolyForm Noncommercial License
1.0.0](LICENSE). Data, map
services and the libraries in `terra/vendor/` keep the licences of their authors, named in each
app's credits and in the files beside them.

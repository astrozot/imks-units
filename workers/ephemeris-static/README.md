# Astrolabium native ephemeris data: free static hosting

This is the preferred hosted-data path. Original JPL DE440 and IERS files
are repackaged once into exact 256 or 512 KiB byte chunks. The bytes and native
polynomials are unchanged; there are no yearly fitted ephemerides. Phones
fetch the chunks required by the selected date only when refinement is
requested. SPK parsing and astronomical calculations run in a background
worker, which is terminated when the calculation completes or is cancelled.

The current endpoint is
https://astrolabium-ephemeris-data.marco-lombardi.workers.dev/v3/ .
The original root endpoint is retained for older app versions. The public
app itself must still be released through its normal publication workflow.

The complete deployment contains 11,160 assets (including the retained old
dataset) and about 5.6 GB of logical payload. These are hosted files, not a
phone download or app-install bundle. The phone normally fetches only a
few MiB for a first date/body, then reuses cached chunks. Published data:

| Source | Native coverage used | Bodies |
| --- | --- | --- |
| DE440 | 1549-12-31 to 2650-01-25 | Sun, Earth/Moon and planet-system barycentres |
| DE441 parts 1/2 | App years −13000 to 16999, outside DE440 | Historical/future Sun, Moon and planet-system barycentres |
| MAR099 | 1600-01-01 to 2600-01-02 | Mars centre, Phobos, Deimos |
| JUP365 | 1600-01-10 to 2200-01-10 | Jupiter centre and four Galilean moons |
| SAT441 | 1749-12-30 to 2250-01-06 | Saturn centre and eight major moons |
| URA184 part 3 | 1600-01-04 to 2399-12-17 | Uranus centre and five major moons |
| NEP097 | 1600-01-10 to 2399-12-31 | Neptune centre and Triton |

Date limits are TDB boundaries; a calculation needs its short light-time
or contact window within native coverage. Compatible native record grids
are joined across solution epochs with SPICE's inclusive-boundary
precedence retained. Gaps or incompatible grids remain unavailable.
No polynomial is extrapolated. DE440 is preferred whenever it covers the
whole requested interval. DE441 covers astronomical years −13000–16999
(13001 BCE–16999 CE), the sky's whole range. `tools/prepare-native-chunks.mjs` takes the years
to prepare, by default the sky's whole range −13000–16999: about 5,900 DE441
chunks (3.1 GB) instead of about 590, about 11,000 assets in all, which keeps the deployment below the
Free plan's 20,000 files. `HISTORICAL_YEARS` in
`js/precisioncatalog.js` names the published years (now −13000–16999); the
app offers refinement only within them, while the worker itself accepts
DE441's whole span, `DE441_YEARS`, bounded by the published records. Change
it together with the published records.

To extend an existing deployment, mirror it into a static directory (root
v2 catalogue, `_headers`, `404.html` and `v3/` without the old DE441 chunk
directories, every chunk checked against its index), then run
`node tools/prepare-native-chunks.mjs static static/v3 cache` and deploy
`static` as below. Check a local copy with
`EXTENDED_STAGED=static/v3 node tests/precision-extended.mjs` and
`node tools/verify-native-data.mjs <url>/v3/` against a local server or the
deployment.

The object detail card offers on-demand precise positions for the Sun,
Moon, planets and the 20 existing natural moons. Topocentric and
geocentric apparent coordinates share one calculation. Results show the
requested time while the sky clock animates; changing the object/place
resets them. A fixed-size JPL/Approx. toggle replaces the existing detail
fields and event contact times, with no duplicate result block. The
Local/Geocentric selector works with either model. Cancelling Downloading…
discards the unfinished job’s new fragments. Old cached fragments are
evicted automatically; there is no clear-cache button. No automatic
download or recalculation runs during playback. When native planet-centre
data is unavailable, the result explicitly identifies the compact centre
correction or the system barycentre. Jupiter and Saturn moon-event panels now offer native refinement for one
day at a time, including transits, occultations, eclipses and visible shadow
transits. Other systems and unrefined searches retain the compact models.
The search requires native planet-centre records and uses separate
planet/moon emission epochs and the additional shadow light path. Radii,
fixed adopted poles, oblateness and smooth limbs still limit physical
accuracy; atmospheres and mutual satellite events are not modelled.

Eclipse and occultation refinement also returns native global map tracks.
Solar playback uses a bounded 30-second apparent-position grid generated
in the worker, with no SPK/frame computation on animation frames. Exact
selected-location contacts remain worker calculations. Tapping a new
place returns the map/contacts to the compact model until JPL is explicitly
requested there. No new hosted assets or service calculations are needed.

`tests/precision-moon-events.mjs` checks nine dates (1900, 2000, 2007,
2009, 2024, 2025, two in 2046, 2099) for Mars, Jupiter, Saturn, Uranus and
Neptune with `EXTENDED_STAGED` pointing to the published v3 snapshot.
It checks each event boundary and midpoint, null full contacts, the raw
1 MiB cap, native maps and sampled solar-shadow playback. The committed
reference fixture (regenerated 23 December 2026, with the IERS ΔT) has 558
limb, penumbral, umbral and full-shadow contacts of all five systems
independently solved
with jplephem and SciPy, using the same declared physical and clock models.
The maximum timing difference is recorded in
[`../../data/precision-moon-events-validation.json`](../../data/precision-moon-events-validation.json).
This is a seeded comparison, not a proof that every event is found, nor an
observational accuracy guarantee. Shadow contacts use a separately implemented
192-bracket limb search with SciPy minimization. This identified a native
shadow-viewing correction: the illuminated planet is viewed along the
Earth-to-planet ray, not the independently retarded moon ray. The largest
change in these cases is about 0.50 s (a Callisto final contact in 2099).
Compact animation geometry is unchanged.

Regenerate independent contacts from authenticated requested chunks:

`EXTENDED_STAGED` may also be the published URL
(`https://…/v3/`) with `STAGED_CACHE` a directory for the fetched chunks.

```sh
EXTENDED_STAGED=/path/to/release/v3 \
  SEEDS=/tmp/native-moon-seeds.json \
  REFERENCE_KERNELS=/tmp/native-moon-reference-kernels \
  node tests/precision-moon-events.mjs
/path/to/python tools/native-moon-contacts-reference.py \
  /tmp/native-moon-seeds.json tests/fixtures/native-moon-contacts.json \
  /tmp/native-moon-reference-kernels
```

Remove the seed file before regenerating to avoid accumulating duplicate
seeds. The sparse BSPs are development-only: they contain only the native
chunks requested by these cases and must never be published as full kernels.
The standalone browser test `tests/precision-moon-events-browser.mjs`
checks Jupiter/Saturn at phone width, explicit downloads, cache-only
switching and cancellation in Chromium and WebKit.

## Pinned Stellarium orbit comparison

`tools/prepare-stellarium-comparison.py` downloads checksum-verified official
Stellarium 26.3 source at commit
`3f23cf3a1a59523a9c7b1ec4540c33bca77addfa` to an external directory and
compiles its L1.2/TASS1.7 routines without Qt. Upstream source and the
compiled library remain outside the app/repository. The wrapper confirms
that these are Stellarium's Galilean/Saturnian satellite theories:
[EphemWrapper.cpp](https://github.com/Stellarium/stellarium/blob/3f23cf3a1a59523a9c7b1ec4540c33bca77addfa/src/core/planetsephems/EphemWrapper.cpp).

```sh
python tools/prepare-stellarium-comparison.py /tmp/stellarium-comparison
/path/to/python tools/stellarium-comparison.py \
  /tmp/stellarium-comparison /tmp/native-moon-reference-kernels \
  /tmp/native-moon-seeds.json data/stellarium-comparison-validation.json
```

The comparison uses six epochs from 1900 to 2099, geometric planet-centred
ICRF positions, TT for analytic theories and TDB for SPK. Its frame
conversion is checked against Stellarium's own documented J2000 matrix.
These are sampled differences from JUP365/SAT441, not observed errors,
interval-wide error bounds, apparent-coordinate comparisons, or a claim
about Stellarium's optional JPL planetary modes.

| Relative moon orbits | Samples | Stellarium maximum difference | App compact maximum difference |
|---|---:|---:|---:|
| Galilean moons | 24 | 428 km | 55 km |
| Eight Saturnian moons | 48 | 6297 km | 2940 km |

The app's compact series is closer to these reference kernels in 69 of
72 samples, not every sample. Hyperion is a significant remaining compact
model limitation. Native mode evaluates JUP365/SAT441 directly, avoiding
these compact/theory approximation differences. Full per-moon vectors,
source checksums and model settings are recorded in
[`stellarium-comparison-validation.json`](../../data/stellarium-comparison-validation.json).
No source routine is imported into the animation or delivered to phones.

## Terrain stage: data and memory requirements

The current optional display elevation maps are 2880 × 1440 on phones
and 5760 × 2880 on desktop (about 3.8 km and 1.9 km equatorial sample
spacing). Their 16-bit encoding does not restore narrow ridges/valleys lost
to that sampling. Event corrections need a scientific DEM with traceable
vertical units, no-data values, registration, and a matched lunar frame.

The initial scientific target is roughly 50–100 m horizontal sampling and
a few metres vertical accuracy, not a universal subsecond timing guarantee.
NASA's [SLDEM2015](https://pgda.gsfc.nasa.gov/products/54) offers approximately
60 m sampling and typical 3–4 m vertical accuracy between ±60° latitude;
polar LOLA products are required to complete limb coverage. Height errors
and horizontal misregistration both enter the silhouette error, with much
greater timing sensitivity at grazing contacts.

The orientation route is the DE440 lunar binary PCK plus the compatible
[NAIF lunar frame kernel](https://naif.jpl.nasa.gov/pub/naif/generic_kernels/fk/satellites/moon_de440_250416.tf).
A ME-registered DEM must be transformed using its matching ME realization,
rather than assuming a PA or IAU display frame. NASA's
[LOLA frame discussion](https://pgda.gsfc.nasa.gov/products/95) illustrates
why confusing these systems introduces hundreds of metres of error.

Proposed implementation, pending scientific and device validation:

- Add bounded binary-PCK orientation reads in the calculation worker and
  validate orientation matrices independently with SPICE before using DEMs.
- Repackage source elevations as independently checksummed 512 × 512
  numeric tiles (512 KiB for a 16-bit tile), preserving the documented
  source precision and datum. Group neighbouring tiles in small static
  assets to stay below the hosting file-count limit; stream and retain only
  needed tiles instead of decoding whole large elevation images.
- Do not depend on HTTP byte ranges: the current static endpoint returned
  a full 200 response to a small Range request in the delivery probe. A
  grouped asset therefore needs bounded streaming and explicit download
  accounting/cancellation, or the hosting layout must change first.
- Compute observer-dependent limb sectors/profiles only on explicit event
  refinement. Use the same bounded persistent-cache budget and keep the
  display maps and animation path unchanged. Validate cache/memory use on
  an actual iPhone 12 before claiming device performance.
- Validate normal, grazing, polar and near-hybrid cases against independent
  terrain-aware predictions, with separate spatial and timing error budgets.
  The silhouette is a line-of-sight envelope of terrain, not simply the
  elevation at a point on a spherical limb.

These corrections are not enabled by the current release. The source/data
preparation and orientation validation must precede a user-facing terrain
accuracy option. No large DEM, new hosting deployment or paid service has
been introduced by the validation work.

## Hosting and cost

This configuration has static assets and no application Worker script,
Functions, R2 bucket, KV or other metered storage. Cloudflare currently
documents static asset requests as free and unlimited, with no additional
asset-storage charge. The Free plan's file-count and per-asset limits
still apply; retain an explicit inventory before adding large kernels.
No `run_worker_first` route or server calculation is needed. The normal
100,000/day dynamic Workers request limit does not apply to asset requests.

See [static asset pricing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
and [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
Free service is subject to Cloudflare terms and future policy changes;
this is not a guarantee of unlimited availability forever.

The data is deliberately public and read-only. No credentials are shipped
in the app. Upload/delete permissions remain authenticated. Wildcard CORS
permits reuse of public scientific data; it does not grant write access.

## Prepare and deploy

Download and verify originals as described in
[`tools/r2`](../../tools/r2/README.md), using only its preparation step.
R2 activation and all R2 bucket/upload commands can be skipped.

```sh
node tools/prepare-r2-data.mjs /tmp/de440.bsp /tmp/finals2000A.all /tmp/verified-originals
node tools/prepare-static-data.mjs /tmp/verified-originals /tmp/astrolabium-static
npx wrangler login
npx wrangler deploy --config workers/ephemeris-static/wrangler.jsonc --assets /tmp/astrolabium-static
```

Preparation verifies full source hashes (and JPL's published DE440 MD5),
creates a binary SHA-256 list for each source and publishes the manifest
last. Each descriptor pins its checksum index. Every downloaded index and
chunk is checked before use, including already cached content. The loader
rejects oversized responses, malformed metadata and out-of-coverage dates.
It downloads whole small chunks and requires no HTTP Range support.

Set `STATIC_DATA_URL` in `js/precisionconfig.js` to the validated real URL.
Leave R2 and extraction-service URLs empty. The existing yearly files
remain a fallback configuration until the hosted data is verified; they
are not requested when static hosting is configured. App publication is
separate from deployment of this data endpoint.

Keep older hash-named directories in subsequent deployments while cached
manifests may reference them. The preparation tool preserves existing
output directories. Do not deploy from a clean folder containing only a
replacement IERS snapshot if older clients still need the previous one.
Users can clear downloaded event data to pick up a newer manifest/IERS
snapshot; no metadata network request is required for offline reuse.

## Prepare the extended catalogue

After creating the original v2 DE440/IERS static directory above:

```sh
node tools/prepare-native-chunks.mjs /tmp/astrolabium-static /tmp/astrolabium-static/v3 /tmp/native-source-cache
node tools/stage-ephemeris-release.mjs /tmp/astrolabium-static /tmp/astrolabium-static/v3/manifest.json /tmp/native-release
npx wrangler deploy --config workers/ephemeris-static/wrangler.jsonc --assets /tmp/native-release
```

Preparation adds immutable cache rules for `/v3/kernels/*` and `/v3/iers/*`,
and `max-age=3600` for `/v3/manifest.json`, to the root `_headers` file.
Keep wildcard CORS on the root `/*` rule. The release helper validates every published
chunk/index and checks the 20,000-asset Free limit before snapshotting the
files, so continued source preparation cannot mutate a running deployment.

The extended preparation uses exact HTTP ranges over HTTPS, pins each
origin's revision and validates Content-Range/length. It records JPL's
published whole-file MD5 for provenance; it does **not** claim to verify
that whole-file checksum without downloading the complete source. Every
published chunk is SHA-256 indexed and verified again before release.
Sparse index entries are explicit zero hashes and fail locally before an
unpublished chunk can be requested. Partial-source descriptors are bound
to their checksum-index hash; they do not advertise a fictitious full-file
SHA-256. All coefficient bytes are original; there is no resampling or fit.

The v3 path preserves the original root catalogue and old cache keys.
Never replace v2 with a partial-source catalogue: older loaders require
complete-source descriptors. Keep hash-named directories from the current
v3 catalogue when publishing subsequent updates.

## Refresh the IERS snapshot

Refresh monthly, and at the latest when `node tests/iers-snapshot.mjs`
warns (observations over 60 days old; it fails over 120).
`HOSTED=1 node tests/iers-snapshot.mjs` also checks the published copy.

```sh
node tools/refresh-iers.mjs --write --save /tmp/finals2000A.all \
  --static /path/to/static-root
node tools/stage-ephemeris-release.mjs /path/to/static-root \
  /path/to/static-root/v3/manifest.json /tmp/native-release
npx wrangler deploy --config workers/ephemeris-static/wrangler.jsonc --assets /tmp/native-release
```

`--write` rewrites the ΔT table in `js/astro.js` and
`data/iers-snapshot.json`; review the diff and run the tests before
committing. `--static` adds the new `finals2000A.all` as hash-named chunks
under `v3/iers/`, points `v3/manifest.json` at it and lists the previous
snapshot under `retainedEarthOrientation`, which the staging tool keeps
published for clients with an older manifest. The tool downloads only; the
deployment is a separate, manual step. If the tool reports a new leap
second, add it to `LEAPS` in `js/precisionephem.js` first.

## Phone resource limits and validation

Raw chunks share a 1 MiB budget (four 256 KiB or two 512 KiB chunks), plus
at most two checksum indexes (hard bound 1 MiB total).
These limits exclude short-lived I/O copies, extracted coefficients and
the app's other allocations. The complete kernel is never loaded on the
phone. Persistent ephemeris payloads share an 8 MiB eviction budget;
clearing event data removes them. Requests abort and the background worker
terminates on cancellation. No data download or numerical worker starts
with the sky animation alone.

```sh
node tests/precision-static.mjs
STATIC_STAGED=/tmp/astrolabium-static node tests/precision-static.mjs
node tests/precision-static-browser.mjs
node tools/verify-static-data.mjs https://astrolabium-ephemeris-data.marco-lombardi.workers.dev/
```

The full-data numerical test compares 13 events against independent
Skyfield/ERFA references. Browser tests use the actual app with cross-origin
static downloads, cancellation and cache reuse. Set `STATIC_STAGED` for
full local data, or `STATIC_URL` for a live deployed endpoint. Set
`PLAYWRIGHT` and `CHROME`/`WEBKIT` for locally installed browser runtimes.
WebKit's offline emulator prevents module workers from starting, so its
test checks cache-only reuse online; Chromium also checks offline reuse.
The reports in `data/static-ephemeris-*-performance.json` are desktop
measurements, not real iPhone memory measurements. A real iPhone 12 check
is still required before a public app release.

Extended validation:

```sh
python tools/native-chunk-reference.py /tmp/native-release/v3 /tmp/native-release/v3/manifest.json tests/fixtures/extended-native-states.json
EXTENDED_STAGED=/tmp/native-release/v3 node tests/precision-extended.mjs
node tests/precision-data-v3.mjs
node tests/precision-positions.mjs
node tests/precision-positions-browser.mjs
```

The independent reference uses jplephem, Skyfield and ERFA; only the
declared ΔT assumption is shared for unmeasured Earth rotation. Native
ICRF states and apparent positions are checked separately. For historical
apparent positions, the worker retains full IERS fundamental arguments in
the bounded 77-term nutation series and uses ERFA-derived IAU 2006 CIO/sidereal
rotation. This avoids extrapolating modern sidereal approximations over
millennia. Results are in `data/precision-extended-validation.json` and
`data/precision-positions-performance.json`. These are model/implementation
checks, not guarantees of historical event accuracy or real-phone memory.

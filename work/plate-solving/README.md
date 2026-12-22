# Plate solving phone photos: design and feasibility

Status: feasibility study, December 2026. A prototype in this folder solves both
synthetic and real phone photos. None of it is in the apps yet.

**Verdict: feasible, and cheap on a phone.** The solve itself takes milliseconds when
the photo carries its metadata. Even with none, it takes seconds to tens of seconds.
Star detection is the main cost: about 0.3–0.5 s on a 2-megapixel image in Node on
an M-series Mac, so roughly 1–2 s on a phone. The open risks are about real photos
(what phone processing does to stars, and which metadata survives sharing), not
about the algorithm.

## 1. What the solver is for

Take a sky photo and find the camera that took it: its pointing, roll, focal length
and lens distortion. Then every star, planet, deep-sky object and constellation line
can be drawn on the photo.

- **Coelum:** open a photo and overlay the sky on it, with names and grids.
- **Terra:** the photo-outline feature (`terra/`, `js/resection.js`, `js/twopoint.js`)
  needs the camera's rotation and focal length. On a night photo, the stars give
  these to about 0.01°, with no peaks to drag. The lens calibration (focal and
  distortion) carries over to daytime photos from the same phone and lens.

## 2. The hint

A phone photo usually says where the camera pointed, roughly. `js/photometa.js`
already reads all of it:

| Hint | Source | Typical accuracy | Already in the repo |
|---|---|---|---|
| Time | EXIF DateTimeOriginal + OffsetTimeOriginal | seconds; the zone is sometimes missing | `meta.taken` |
| Place | EXIF GPS, a Terra trip log, or a rough pick | metres to ~50 km (50 km ≈ 0.5° of tilt) | `meta.gps` |
| Tilt and roll | Apple maker note, AccelerationVector (gravity) | ~1° | `pictureGravity`, `tiltOf` |
| Heading | GPSImgDirection (compass), magnetic on iPhone | 5–20° (an 18° offset was seen on an iPhone 12) | `photoHeading` + `js/geomag.js` |
| Focal length | FocalLengthIn35mmFilm | ~2% | `photoFocal`, `js/cameradevices.js` |
| Attitude, in-app capture | DeviceOrientation | tilt ~1°, heading 5–20° | `js/phoneorientation.js` |

`photoRotation(heading, down)` already builds the hinted camera rotation, in the
same convention as the solver: rows are left, up and forward, in east/north/up.

Hint levels the solver should accept:

1. **Full:** time, place, gravity, heading and focal length. This is the normal
   iPhone photo when GPS was let through (see the photo-outline notes about iOS
   stripping GPS).
2. **No heading:** time, place and gravity. The heading is free (±180°).
3. **No hint at all:** pasted or shared images. The solve is blind over the whole
   sky, scanning the focal length. Slower, but the study shows it works (§5).

A wrong clock is not a disaster. A time error turns the sky about the pole, and the
solve absorbs it into the rotation. The RA/Dec solution stays exact; only the
alt/az attitude is off, by 15″ per second of error. A missing time zone (±1 h steps)
would break the tilt check, so when the zone is unknown, retry at ±1 h, or solve
blind and recover the time from the result.

## 3. The pipeline

This would become a pure module, `js/platesolve.js`, run in a worker. The prototype
is `solver.mjs`.

1. **Decode and bin** to about 2000 px on the long side (2×2 binning of a 12 MP
   photo), in grey, and undo the gamma (sRGB ≈ γ 2.2). Rotate by the EXIF
   orientation.
2. **Detect stars.**
   - Estimate the background on a 64 px mesh (median per cell, then a 3×3 median of
     the mesh, then bilinear interpolation).
   - Apply a Gaussian matched filter (σ ≈ 1.2 px).
   - Estimate the noise as the MAD per cell, with a floor of half an 8-bit step,
     because crushed blacks have no measurable scatter.
   - Keep local maxima above 5σ, but reject:
     - **hot pixels**: the peak stands far above its 4 neighbours;
     - **edges** (skyline, roofs, cloud borders, wires): a ring at 4 px is lopsided.
   - Measure centroids and fluxes, and keep the 400 brightest.
3. **Predict the sky.** Take the catalog (built-in stars to V 6, plus
   `stars-10.bin` as deep as needed) to apparent alt/az for the hinted time and
   place, with refraction and extinction. In the app, use Coelum's own
   apparent-place code (precession, nutation, aberration). The prototype only
   applies precession for real photos.
4. **Mask the ground.** Drop detections that the hint puts below the horizon by
   more than the tilt tolerance plus 1°. These are street lights, windows and cars,
   often brighter than every star. Terra's DEM skyline could raise this line later.
5. **Generate hypotheses.**
   - Take the 12 brightest detections and the brightest catalog stars in the cone
     the hint allows. Size that list to about 3× the expected number, scaled by
     cone area over field area.
   - Index all catalog pairs by separation.
   - For each detection pair, the catalog pairs with the same separation (within
     the focal tolerance) each give a rotation (triad) and a focal length (from the
     separation ratio).
   - Discard hypotheses that break the hint: gravity tilt beyond ±4°, heading
     beyond ±3σ, focal length beyond ±3σ.
   - Score a hypothesis by how many of the other top-12 detections land on a
     candidate star (a spatial hash on the sphere). Stop early once one explains
     70% of them.
6. **Refine.** Match mutual nearest neighbours against deeper stars and up to 150
   detections. Fit the rotation and ln f by Gauss–Newton; also fit the radial
   distortion k1 and k2 when there are at least 10 matches on wide fields, or 20 on
   narrow ones. Shrink the match radius to 3× rms, over 5 rounds.
7. **Verify.** Among the 40 brightest detections, compare the number matched with
   the binomial chance of matching at the catalog's density. Subtract log₁₀ of the
   number of hypotheses tried, and accept at log-odds ≥ 6. Each match short of 6
   costs 2 more, down to an absolute minimum of 4 matches. The fitted distortion
   must not fold back inside the field (that is checked in `project()`).
8. **Output:**
   - camera attitude in alt/az and RA/Dec;
   - focal length, k1 and k2, and the rms;
   - the matched stars, with names;
   - the difference from the hint (useful in itself: the compass error!).
   Keep the lens calibration (f, k1, k2) per device and lens from good solves, so
   later photos get tight focal priors, and sparse fields (too few stars to fit k)
   still get their distortion.

## 4. The feasibility study (synthetic)

`study.mjs` renders realistic synthetic photos, solves them and scores the result
against the truth. `grid.sh` runs the full grid; `summarize.mjs` prints the table
saved in `results.txt`.

**The simulated photos** are 2016×1512, binned from 12 MP. They include:
- stars from the repo's catalog, placed in alt/az with refraction and extinction;
- a Gaussian PSF;
- a sky background with a light dome towards the horizon, and vignetting;
- shot and read noise;
- the ground below the horizon, with lights brighter than the stars;
- hot pixels, and sometimes a planet missing from the catalog;
- optionally, patchy clouds;
- a phone-like tone curve, then a real JPEG round trip at quality 80 (macOS `sips`).

**The lenses** (35 mm-equivalent): ultrawide 13 mm, main 26 mm, tele 77 mm, and
a phone on a small telescope at about 300 mm (7°×5° field, round field stop,
distortion). The ultrawide and main lenses are given some residual radial
distortion.

**The skies**, given as the main camera's 5σ limit:

| Sky | Limit |
|---|---|
| City | V 4.0 |
| Suburb | V 5.5 |
| Dark | V 7.0 |
| Cloudy | V 5.5 with clouds |

The ultrawide reaches 1.5 mag less, the tele 0.7 mag more, the telescope 4.5 more.

**The hints:** tilt σ 1° and focal length σ 2% throughout, plus one of:

| Hint | Heading | Tolerance |
|---|---|---|
| Good | σ 5° | ±15° |
| Poor | σ 15° | ±45° |
| No heading | free | ±180° |
| Wrong | 90° off | ±30° (must fail) |

For the telescope, the focal length has σ 7% and a tolerance of 10%.

Average stars in the field, by lens and limiting magnitude, from the repo's catalog:

| Lens | Field | V≤3 | V≤4 | V≤5 | V≤6 | V≤7 | V≤8 | V≤10 |
|---|---|---|---|---|---|---|---|---|
| Ultrawide 13 mm | 106°×90° | 34 | 100 | 312 | 983 | 3060 | 8997 | 67864 |
| Main 26 mm | 67°×53° | 14 | 42 | 130 | 410 | 1275 | 3748 | 28271 |
| Tele 77 mm | 25°×19° | 2 | 6 | 19 | 60 | 186 | 546 | 4121 |
| Telescope 300 mm | 7°×5° | 0 | 0 | 1 | 4 | 13 | 37 | 281 |

### Results

1,400 photos in total: 56 scenarios × 25. The success rate counts solves within
3 px of the truth.

| | City | Suburb | Cloudy | Dark |
|---|---|---|---|---|
| Ultrawide, good / poor / no heading | 36% / 44% / 32% | 100% / 100% / 100% | 8% / 36% / 28% | 100% / 100% / 100% |
| Main, good / poor / no heading | 76% / 92% / 88% | 100% / 100% / 100% | 96% / 72% / 88% | 100% / 100% / 100% |
| Tele, good / poor / no heading | 88% / 64% / 68% | 100% / 100% / 100% | 48% / 32% / 32% | 100% / 100% / 100% |
| Telescope, good / poor / no heading | n/a | 100% / 52% / 28% | n/a | 92% / 88% / 16% |

- **No false identifications in 1,400 photos.** That includes all 350 with a hint
  90° off, which were all rejected.
- Another 20 solves were accepted but landed 3–30 px from the truth. These are
  right identifications with a weak fit: ultrawide frames with fewer than 10
  stars, where k1 cannot be fitted, and the telescope's eyepiece distortion. A
  stored lens calibration would fix the first.
- **Precision:** the median error is 0.02–0.1 px on main and ultrawide in decent
  skies, and 0.1–0.5 px on tele. The fitted focal length is within 0.1% and k1
  within ~10%.
- **Time:** detection takes about 450 ms on 3 MP in Node. The median solve takes
  5–60 ms (wide) or 20–200 ms (tele, telescope), and at most about 0.8 s.
- **Where it fails, the stars aren't there:**
  - an ultrawide in a city sees about 13 stars, most behind the light dome;
  - clouds leave 4–7 detections;
  - a tele in a city sees about 5.
  Those cases need one of: a better exposure, a lower acceptance threshold made
  safe by a tighter hint, or user help (tap two stars).
- **The telescope needs a hint.** With no heading it is 16–28%. Phone gyros are
  fine for this, but a compass near a metal mount is not; the user could name the
  target instead ("I'm on M13").

## 5. Real photos (no hint at all)

These are four photos the user supplied: two iPhone shots at full 12 MP, and two
images from the web. All EXIF was stripped, so `blind.mjs` solved them over the
whole sky (J2000), scanning focal lengths of 12–56 mm. The prototype has no
fisheye model.

| Photo | What it shows | Result |
|---|---|---|
| iPhone, soft focus, 3024×4032 | Perseus, the α Persei cluster, Cassiopeia, Capella | **Solved** at 29 mm-equiv. Centre RA 2.0 h, Dec +55.8°; 52°×67°; 60 matches; rms 2.0 px (the stars are blobs); log-odds 68. About 14 s at that focal length, about 40 s over 4 focal lengths |
| iPhone night mode, 3024×4032 | Crux and the Coalsack, α/β Cen, Canopus, Carina; clouds, trees, wires | **Solved** at 23.5 mm-equiv. Centre RA 10.85 h, Dec −67.8°; 57°×72°; 110 matches; rms 0.58 px; log-odds 78. **86 ms** at the right focal length |
| Web JPEG, 1200×675, fisheye-like | northern sky over trees | **Solved** at 23.5–29 mm. 119 matches, but rms 3.3 px and log-odds only 14: the polynomial can't follow a fisheye |
| Web PNG, 608×1080 | summer Milky Way, trees | **Not solved** at 12–29 mm (70 s). It is small and heavily edited, and the bright Milky Way knots probably crowd the 12 brightest detections. A hint (time, place, gravity) would cut the candidates to a small cone, which is untested here |

The overlays (`<photo>.solved.png`, written by `blind.mjs`) put every predicted
bright star on a real one, including stars hidden behind the trees.

Two lessons from the real photos:

- **Detection works on real processed photos.** That covers night-mode
  stacking, sharpening, soft-focus blobs, thin cloud, Milky Way glow, trees and
  wires.
- **Without hints, the focal length is the expensive unknown.** At the right focal
  length, a solve takes 0.1–2 s; at wrong ones, the search grinds through about 1
  million hypotheses, about 10 s each (40 s or more at long focal lengths). So even the EXIF focal length alone, or a
  stored per-device value, makes a pasted photo fast. A blind mode for the app
  should use scale-invariant features: triangles or quads, as in Astrometry.net
  and tetra3.

## 6. Risks and unknowns

- Night-mode photos and their EXIF. Does the iPhone keep the AccelerationVector
  and heading on long night-mode exposures? Does Android write anything like it?
  (Android has no gravity tag as far as I know: Android photos only get the "no
  heading" level from in-app capture, or the blind mode.)
- Metadata is lost when photos are shared (see the photo-outline notes). The
  fallback is the blind mode, or the user taps two stars.
- HEIC decodes only in Safari, which is fine on iOS; Android shoots JPEG.
- Ultrawide lenses need k1 and k2, and maybe a per-model table. A real fisheye
  needs a fisheye projection.
- Planets are not in the catalog. Add them from the ephemeris, so they count as
  matches instead of noise.
- Trails (satellites, planes), meteors and the Moon's glare are untested.
- Telescopes: the eyepiece's field stop, a mirrored image (add a parity flip:
  one more triad sign), and a catalog deeper than V 10 for fields under 2°
  (Coelum's `stars-11`/`stars-12` exist).

## 7. Next steps

1. **More real photos with full EXIF** (HEIC or AirDrop, not shared through apps).
   This tests the hinted path end to end and how good the compass hint is. The
   prototype reads any image macOS can decode (`readImage` uses `sips`).
2. Port `solver.mjs` to `js/platesolve.js` with a worker and tests. Use the
   simulator as a test fixture.
3. Coelum: "open a photo" → overlay the sky.
4. Terra: the stars set the camera of a night photo, and the per-device lens
   calibration is stored.
5. A blind mode based on quads, for pasted images.

## Files

- `catalog.mjs`: the repo's stars (built-in + `stars-10.bin`), alt/az with
  refraction and extinction.
- `camera.mjs`: the camera model (rotation, focal length, radial distortion).
- `sim.mjs`: the synthetic photo renderer; BMP/JPEG input and output via `sips`.
- `solver.mjs`: detection, matching, refinement and verification.
- `study.mjs`, `grid.sh`, `summarize.mjs`, `results.txt`: the synthetic study.
- `blind.mjs`: `node blind.mjs <photo> [focal mm list]` solves with no hint and
  writes an overlay.

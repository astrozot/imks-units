# Plate solving phone photos: design and feasibility

Status: feasibility study, December 2026. The solver is ported to
`js/platesolve.js` (tests: `tests/platesolve.mjs`). No app uses it yet; when
Coelum or Terra imports it, add it to the worker's FILES and run
`tools/stamp-apps.mjs`. The scripts in this folder are the prototype the study
ran on.

The port fixes five weaknesses the prototype still has:

- **Hypotheses from sure sky first.** Detections within the tilt's reach of the
  horizon (ground lights that outshine every star) come last.
- **Blind windows.** With no horizon to mask, `solveBlind` retries hypotheses from
  the 10th and 20th brightest detections.
- **The five best distinct hypotheses** are refined in turn, not only the best.
- **Exact focal length from a star pair.** The prototype's f ∝ 1/separation holds
  only for small angles; wide pairs on phone fields were off by several percent.
- **Candidate stars sized for the smallest allowed field.** The soft-focus iPhone
  photo now solves blind from its true 26 mm, where it used to need a start at
  29 mm.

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

1. **Time, place and gravity**, with or without a heading. This is the normal
   iPhone photo when GPS was let through (see the photo-outline notes about iOS
   stripping GPS).
2. **No hint at all:** pasted or shared images. The solve is blind over the whole
   sky, scanning the focal length. Slower, but the study shows it works (§5).

**Policy: trust the time, the place and the tilt; don't trust the compass.**

- On phone lenses (fields wider than about 15°), search all headings (±180°). On
  real photos, this costs 20–40 ms and solved every trial whatever the heading
  error (§5.2). A tolerance sized to the compass (±30° or ±60°) is a few ms faster
  but fails as soon as the compass is worse than assumed.
- Use the compass only on narrow fields (a phone on a telescope), where the search
  without it is slow and unreliable, and report its error after the solve.
- Tilt tolerance ±4°: the solver held up to 3° of tilt error, and failed safely
  (no wrong solutions) beyond. If the solve fails, retry with a wider tilt (±12°)
  before falling back to the blind mode. That retry is proposed, not yet tested.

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
   - Discard hypotheses that break the hint: gravity tilt beyond ±4°, focal
     length beyond ±3σ, and heading (narrow fields only, see the policy in §2).
   - Score a hypothesis by how many of the other top-12 detections land on a
     candidate star (a spatial hash on the sphere). Stop early once one explains
     70% of them.
6. **Refine.**
   - Match mutual nearest neighbours against deeper stars and up to 150
     detections, and fit by Gauss–Newton. Shrink the match radius to 3× rms, over
     6 rounds.
   - Fit only the rotation and ln f in the first 2 rounds. From round 3 on, also
     fit the radial distortion k1 and k2, when there are at least 10 matches on
     wide fields or 20 on narrow ones. Freed earlier, on partly wrong matches, the
     distortion absorbs a pointing error and settles into a bent fit.
   - If the rms still exceeds 2.5 px, restart once from the refined pose with the
     distortion reset, and keep the better fit.
7. **Verify.** Among the 40 brightest detections, compare the number matched with
   the binomial chance of matching at the catalog's density. Subtract log₁₀ of the
   number of hypotheses tried, and accept at log-odds ≥ 6. Each match short of 6
   costs 2 more, down to an absolute minimum of 4 matches. Also reject when:
   - the rms exceeds 4 px: such a fit is bent, not a solution;
   - the fitted distortion folds back inside the field (checked in `project()`).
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
| Ultrawide, good / poor / no heading | 32% / 44% / 32% | 100% / 100% / 100% | 8% / 28% / 28% | 100% / 100% / 100% |
| Main, good / poor / no heading | 80% / 92% / 88% | 100% / 100% / 100% | 96% / 72% / 84% | 100% / 100% / 100% |
| Tele, good / poor / no heading | 88% / 64% / 68% | 100% / 100% / 100% | 48% / 32% / 32% | 100% / 100% / 100% |
| Telescope, good / poor / no heading | n/a | 96% / 52% / 32% | n/a | 100% / 88% / 16% |

- **No false identifications in 1,400 photos.** That includes all 350 with a hint
  90° off, which were all rejected.
- Another 14 solves were accepted but landed 3–30 px from the truth. These are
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

## 5. Real photos

### 5.1 No hint at all

These are four photos the user supplied: two iPhone shots at full 12 MP, and two
images from the web. All EXIF was stripped, so `blind.mjs` solved them over the
whole sky (J2000), scanning focal lengths of 12–56 mm. The prototype has no
fisheye model.

| Photo | What it shows | Result |
|---|---|---|
| iPhone, soft focus, 3024×4032 | Perseus, the α Persei cluster, Cassiopeia, Capella | **Solved** at 29 mm-equiv. Centre RA 2.0 h, Dec +55.8°; 52°×67°; 60 matches; rms 2.0 px (the stars are blobs); log-odds 68. About 14 s at that focal length, about 40 s over 4 focal lengths |
| iPhone night mode, 3024×4032 | Crux and the Coalsack, α/β Cen, Canopus, Carina; clouds, trees, wires | **Solved** at 23.5 mm-equiv. Centre RA 10.85 h, Dec −67.8°; 57°×71°; 121 matches; rms 1.14 px; log-odds 63. **86 ms** at the right focal length |
| Web JPEG, 1200×675, fisheye-like | the north celestial pole region over trees | **Solved** at 23.5–29 mm. Centre Dec +81.6°; 114 matches, but rms 3.1 px and log-odds only 16: the polynomial can't follow a fisheye |
| Web PNG, 608×1080 | summer Milky Way, trees | **Not solved** at 12–29 mm (70 s). It is small and heavily edited, and the bright Milky Way knots probably crowd the 12 brightest detections. A hint (time, place, gravity) would cut the candidates to a small cone, which is untested here |

(Numbers from the final solver. Before the refinement change in §3, the
night-mode photo fitted at 0.58 px rms on 110 matches. The final solver keeps a
wider radius and 11 more, fainter or blended stars. Weighting matches by
brightness, or a robust loss, should tighten it.)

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

### 5.2 The same photos with realistic hints

There is no photo with full metadata yet, so `semi.mjs` simulates the metadata on
real pixels:

1. The blind solve of the photo gives the truth (the J2000 attitude and the lens).
2. The photo is placed at a plausible site and sidereal time: the iPhone 14 Pro
   Max photo in Sydney with its bottom edge at 5° (the trees), the soft-focus one
   at latitude 45.5° with its bottom edge at 20°.
3. The hint is what the phone would write: exact time and GPS, tilt with σ 1°
   error, the EXIF focal length (24 mm; 28 mm for the soft-focus photo, 6% off on
   purpose), and a heading off by 0–180°.

Each cell is solved/trials (8 trials each, random tilt errors and heading
signs), then the median solve time. Full output in `semi-results.txt`.

iPhone 14 Pro Max, night mode:

| Heading error → | 0° | 20° | 30° | 45° | 60° | 90° | 180° |
|---|---|---|---|---|---|---|---|
| tolerance ±30° | 8/8, 7 ms | 8/8, 5 ms | 6/8, 12 ms | 0/8 | 0/8 | 0/8 | 0/8 |
| tolerance ±60° | 8/8, 7 ms | 8/8, 7 ms | 8/8, 7 ms | 8/8, 8 ms | 4/8, 34 ms | 0/8 | 0/8 |
| tolerance ±90° | 8/8, 12 ms | 8/8, 11 ms | 8/8, 11 ms | 8/8, 11 ms | 8/8, 11 ms | 7/8, 11 ms | 0/8 |
| **any heading (±180°)** | **8/8, 20 ms** | **8/8, 18 ms** | **8/8, 18 ms** | **8/8, 19 ms** | **8/8, 18 ms** | **8/8, 18 ms** | **8/8, 20 ms** |

Soft-focus iPhone photo, focal hint 6% off:

| Heading error → | 0° | 20° | 30° | 45° | 60° | 90° | 180° |
|---|---|---|---|---|---|---|---|
| tolerance ±30° | 8/8, 29 ms | 8/8, 26 ms | 5/8 | 0/8 | 0/8 | 0/8 | 0/8 |
| tolerance ±60° | 8/8, 57 ms | 8/8, 58 ms | 8/8 | 8/8 | 6/8 | 0/8 | 0/8 |
| **any heading (±180°)** | **8/8, 38 ms** | **8/8, 39 ms** | **8/8** | **8/8** | **8/8** | **8/8** | **8/8** |

- **Ignoring the compass is the right default for phone lenses.** It costs 20–40
  ms and never failed. A tolerance sized to the compass fails as soon as the
  compass is worse than assumed, which is exactly the 18° problem seen in Terra.
  Hence the policy in §2.
- **The fitted focal lengths name the camera.** They come out at 24.0 mm for the
  photo whose Reddit post says iPhone 14 Pro Max (whose main camera is 24 mm), and
  26.3 mm for the other (the classic 26 mm main camera). A good sign for storing
  the lens calibration per device.
- **Tilt errors.** Up to 3° of error, all trials solved. At 6°, beyond the ±4°
  tolerance, only some solve. At 10° and 20°, nothing solves and nothing wrong is
  accepted.
- **A bug the test caught.** Before the refinement changes in §3, two runs at a 6°
  tilt error accepted the right field with a bent fit: 0.3° off, wild distortion,
  rms 5.6 px. Delaying the distortion terms, restarting, and the 4 px rms ceiling
  fixed it. The synthetic grid was rerun afterwards, with the same results
  (above).

### 5.3 Fast blind solving: the quad index

`quadIndex` and `solveQuads` in `js/platesolve.js` use geometric hashing, after
Astrometry.net (Lang et al. 2010):

- **The code.** Take four stars, A and B farthest apart, C and D inside the
  circle on AB. In the frame that puts A at (0,0) and B at (1,1), the positions
  of C and D are a 4-number code. It doesn't change with the photo's scale,
  rotation or position.
- **The index.** It holds about 50,000 catalog quads with A–B sizes of 5–10°,
  10–20° and 20–40°. They come from the stars to V 6.5 (`CHART_STARS`), taken
  as the brightest few in regions spread evenly over the sky. Building it takes
  about 0.2 s in Node.
- **The solve.**
  - Take quads of the photo's 30 brightest detections, at a few guesses of the
    focal length: 26, 13, 77, 36, 18, 52 and 105 mm, the commonest first. Each
    guess turns pixels into directions; a wrong guess changes the code only a
    little.
  - Look each code up, with a tolerance of 0.02.
  - Each find gives the pointing (from A and B) and the focal length (from the
    size of A–B). It is checked on the quad's own C and D, then scored on the
    bright detections.
  - The best hypotheses are refined and confirmed as in the hinted solve, but at
    odds of 10⁹, as Astrometry.net does. With no hint, chance has many more ways
    to fit: one wrong 7-star fit reached 10^6.8 in the first run of this study.

**Real photos, no metadata:** all four solve, each in 6–18 ms. That includes the
edited Milky Way web image, which the pair search never solved: it is the
Sagittarius–Scorpius field, 36 mm-equivalent, 110 stars, 0.43 px rms.

**Synthetic photos** (`quadstudy.mjs`, as in §4, with no metadata at all; table in
`quad-results.txt`): 20 photos per cell. Each cell shows how many solved within
3 px; in brackets, the median and the slowest solve time.

| | City | Suburb | Cloudy | Dark |
|---|---|---|---|---|
| Ultrawide 13 mm | 4 (6 ms, 448 ms) | 19 (64 ms, 228 ms) | 4 (2 ms, 750 ms) | 20 (94 ms, 338 ms) |
| Main 26 mm | 17 (2 ms, 527 ms) | 20 (9 ms, 23 ms) | 13 (2 ms, 320 ms) | 20 (13 ms, 25 ms) |
| Tele 77 mm | 10 (2 ms, 5 ms) | 19 (57 ms, 102 ms) | 5 (0 ms, 6 ms) | 17 (77 ms, 139 ms) |

- **No false solutions in 240 photos.** The quad tests also check that 10 fields
  of random dots, tried in both handednesses, are all rejected.
- Another 7 solves are 3–5 px off. They are correct, low in the sky, where the
  blind solve cannot model refraction (it has no time or place).
- **Failures happen where the stars are missing,** as with hints: a city
  ultrawide sees about 13 stars, and clouds leave a handful. Hinted solving does
  somewhat better in those sparse cases (§4), because the hint is evidence too.
- **Zoom limit, measured** (`quadstudy.mjs`, lenses `z5` to `z10`, 20 photos
  per sky):

  | Zoom | Field | Suburb | Dark |
  |---|---|---|---|
  | 5× (120 mm) | 16°×12° | 20/20 identified | 20/20 identified |
  | 6× (150 mm) | 13°×10° | 20/20 identified | 19/20 identified |
  | 8× (200 mm) | 10°×7.4° | 0/20 | 0/20 |
  | 10× (260 mm) | 7.6°×5.7° | 0/20 | 0/20 |

  There were no false solutions. At 5× and 6×, half of the photos are 1–4′
  off. That offset falls from 3.6′ at 16° altitude to 1.2′ at 41°: it is
  refraction, which a solve without time and place cannot correct. The limit is
  the smallest band of quads (5–10°): from 8× on, too few of the index's quads
  fit in the field.
### 5.4 Zoom levels: 10× and 20×

Beyond 6× the index needs smaller quads from fainter stars. `QUAD_LEVELS` in
`js/platesolve.js` gives three levels. You pick one with "solve up to 5×, 10× or
20×" (`quadIndex(stars, { zoom })`). Times are for Node on an M-series Mac:

| Level | Quads (A–B) | Stars | Quads | Arrays | Build |
|---|---|---|---|---|---|
| 5× | 5–40° | V ≤ 6.5 (chart) | 50,000 | 1.9 MB | 0.16 s |
| 10× | + 2.5–5° | V ≤ 8 (`stars-8.bin`) | + 156,000 | 8.1 MB in all | 0.7 s |
| 20× | + 1.25–2.5° | V ≤ 9.5 (`stars-10.bin`) | + 237,000 | 18.7 MB in all | 1.8 s |

The 20× level is thinned: its regions are a third of its band apart instead of
a quarter, with 4 quads each instead of 6. In full it was 623,000 quads, 40 MB
and 3 s, and the solve rate was the same. Typed-array hashes and 16-bit codes
replace the earlier `Map`. Building makes about 150 MB of short-lived garbage;
only the arrays are kept.

Three changes keep the wide fields as good as before:

- **Scoring by field.** A hypothesis is scored only on the catalog's brightest
  stars, about 5 × 30 of them in a field of that size. Scoring on every star to
  V 6.5 let chance hits lift wrong hypotheses past the early stop in wide
  fields. The soft-focus Perseus photo then failed.
- **Levels match the field.** A narrow level's quads and stars are used only
  for focal guesses whose field fits them (at most 4× the band).
- **No duplicate stars.** `catalogStars` drops a file star that the chart
  already has.

**Results** (`zoom-results.txt`, lenses `z15` = 390 mm and `z20` = 520 mm added;
20 photos per row):

| Zoom of the photo | Index 5× | Index 10× | Index 20× |
|---|---|---|---|
| 8× (200 mm), suburb / dark | 0 / 0 | 18 / 20 | 18 / 20 |
| 10× (260 mm), suburb / dark | 0 / 0 | 12 / 20 | 12 / 19 |
| 15× (390 mm), suburb / dark | – | – | 1 / 14 |
| 20× (520 mm), suburb / dark | – | – | 0 / 1 |

- **No false solutions at any level,** including wide-lens photos solved with
  the deep index. The 8 px to 30 px offsets at 10× and 20× are refraction,
  as in §5.3.
- **The failures have no stars to solve.** Every failure had at most about 8
  detections. The simulated 20× is the 5× tele cropped 4×: no deeper, with
  coarser pixels, so it sees 1–5 stars. Whenever a 15× or 20× photo shows 8
  or more stars, it solves. A phone on binoculars or a telescope shows many
  more, which is where 20× is useful.

**`solveZoom`** (Coelum's entry point) takes one level at a time:

1. The 5× index, every time (0.2 s).
2. Only if that fails, and the user allows it, the 10× level on its own. It is
   tried at a 260 mm guess in both handednesses, since a telescope's star
   diagonal mirrors the view.
3. Then the 20× level the same way, at 520 mm.

Each level is dropped before the next one is built, so a wide photo costs no
more than before. No more than one level's index (≤ 11 MB) is held at a time.
The worst case is a photo that fails at every level: about 3 s on the Mac with
10 runs in parallel (`zsout/`). On the same photos it solves exactly the ones
the single index solves.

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

1. **Real photos with full EXIF** (HEIC or AirDrop, not shared through apps), to
   confirm §5.2 with metadata the phone wrote itself. The
   prototype reads any image macOS can decode (`readImage` uses `sips`).
2. ~~Port `solver.mjs` to `js/platesolve.js` with a worker and tests~~: done
   (`tests/platesolve.mjs`, `tests/coelum-photo-browser.mjs`).
3. ~~Coelum: "open a photo" → overlay the sky~~: done. Stars in a photo
   (`js/coelumphoto.js`, `js/platesolveworker.js`) solves with `solveZoom` up
   to the chosen zoom, and falls back to `solveHinted` when the photo has its
   time, place, tilt and lens.
4. Terra: the stars set the camera of a night photo, and the per-device lens
   calibration is stored.
5. ~~A blind mode based on quads~~: done (§5.3), with zoom levels to 20× (§5.4).
   The index is rebuilt for each solve, not cached: it takes 0.2–2 s, and a cache
   would hold up to 19 MB.

## Files

- `catalog.mjs`: the repo's stars (built-in + `stars-10.bin`), alt/az with
  refraction and extinction.
- `camera.mjs`: the camera model (rotation, focal length, radial distortion).
- `sim.mjs`: the synthetic photo renderer; BMP/JPEG input and output via `sips`.
- `solver.mjs`: detection, matching, refinement and verification.
- `study.mjs`, `grid.sh`, `summarize.mjs`, `results.txt`: the synthetic study.
- `blind.mjs`: `node blind.mjs <photo> [focal mm list]` solves with no hint and
  writes an overlay.
- `semi.mjs`, `semi-results.txt`: real photos with simulated metadata (§5.2).
- `quadstudy.mjs`, `quad-results.txt`: synthetic photos solved by the quad index
  with no metadata (§5.3); raw results in `qout/`.
  `TILT=<deg>` fixes the size of the tilt error.
- `ZOOM=10|20 [STAGED=1] node quadstudy.mjs <lens> <sky>`: the zoom levels (§5.4).
  `zsummary.mjs` builds `zoom-results.txt` from the raw results in `zout/` and
  `zsout/`.

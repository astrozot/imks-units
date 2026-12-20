# Astronomical accuracy

Updated: 19 December 2026.

This document records the astronomical models in Astrolabium/Coelum, what has
been validated, the remaining limitations, and possible future improvements.
It is a record of engineering decisions as well as an accuracy reference.
Update it when changing a model, reference frame, catalog, event geometry or
accuracy claim. Implementation and regeneration details remain in [README.md](README.md).

## How to interpret the results

The compact model powers normal calculator use and sky drawing without an
ephemeris download. Optional JPL calculations provide a more precise reduction
for supported position and event requests. Selecting that refinement does not
turn the entire animated sky into a JPL calculation. Selected detail-card positions
follow playback using exact evaluation of the loaded native records in a worker.
The loaded position interval is about one day; outside it the card labels its
coordinates as approximate until another JPL request. No extrapolation or
automatic playback downloads are used.

Keep these kinds of evidence separate:

- A sampled maximum describes the stated dates and objects, not every possible
  observation or a statistical confidence interval.
- Agreement between implementations using the same JPL kernel tests the
  evaluator/reduction. It does not measure the kernel's observational error.
- Frame agreement does not establish the accuracy of an orbit, catalog, clock,
  atmospheric model, terrain or physical limb.
- More displayed digits do not establish greater accuracy. Detail windows for
  stars and deep-sky objects show the same coordinate resolution as JPL
  positions: RA seconds to 3 decimal places, angular arcseconds to 2.

The sky explorer accepts astronomical years −13000 through 16999, including
year 0: the span of JPL's DE441, to which its Sun, Moon and planets are fitted.
A supported UI date is not a uniform accuracy promise. Individual models and
validation sets cover narrower intervals.

Since December 2026 the planets, the Moon, the frame and ΔT are built for long
spans: see [Long-range accuracy](#long-range-accuracy) for what was measured
against DE441 over the whole interval. Far from the present ΔT, catalog
motion and DE441's own uncertainty, not the compact series, are the limits.

Equinoxes and solstices cover the whole range. Native JPL requests still
require the entire requested window inside published coverage; hosted DE441
records cover −13000–16999, with narrower
planetary-moon intervals. No native records are extrapolated. Wider sky dates
do not expand downloaded data coverage. Regression checks exercise timezone
round trips, date boundaries and finite sky geometry over the expanded range;
these test operation, not agreement with independent astronomical references.

## Implemented stellar corrections and shared frame

| Component | Current treatment |
|---|---|
| Catalog position and motion | ICRS/J2000 catalog directions, propagated by rectilinear space motion: proper motion, parallax and radial velocity (5,761 of the 5,783 chart stars have one; the Gaia catalogue where it gives one); modelled binaries follow their orbits about a moving barycentre. |
| Annual stellar parallax | Included where a positive catalog parallax is known. Missing/nonpositive parallax is treated as unknown. |
| Observer position | Local WGS 84 position includes stellar diurnal parallax naturally. It is much smaller than annual parallax. |
| Annual aberration | Included in drawing, selection/detail coordinates and calculator positions. Compact reduction uses an approximate heliocentric Earth velocity and first-order aberration. |
| Diurnal aberration | Included in local apparent positions from Earth's rotational velocity; excluded from geocentric positions. |
| Solar gravitational deflection | Included for stars and distant catalog objects before aberration. A bounded solar monopole model handles directions within the opaque solar disk safely. Detail cards report the included angular shift. |
| Bias and precession | Shared IAU 2006 frame within 1500–2500; the long-term Vondrák et al. (2011) precession before 1000 and after 3000, blended smoothly between. Compact analytic ephemerides retain their original frame internally and their outputs are converted. |
| Nutation | Shared 77-term IAU 2000B series with full fundamental arguments; tested against ERFA's full IAU 2000A model. |
| Earth rotation | Shared frame uses CIO/equation-of-origins rotation, with a CIO locator integrated along the long-term pole far from J2000. Compact calculations retain modelled TT/UT1; native refinement can use available IERS information. |
| Coordinate conversions | Dated `radec`, `ecl`, `eq2ecl` and `ecl2eq` use a consistent equinox/obliquity, also used in longitude-event searches. |

Solar deflection here is an astrometric direction correction. Magnification,
multiple images and gravitational deflection by planets are not simulated in
the compact drawing. Artificial satellites retain the geometric SGP4
convention rather than receiving the stellar reduction.

The shared frame and Earth/observer quantities are computed per timestamp,
not independently for every star. Downloaded catalogs retain spatial tile
culling, with conservative bounds for motion and apparent displacement.
Double-precision tile centres prevent omissions in very narrow cones.
Playback caches catalog space motion for at most a day while updating the
shared frame, parallax, deflection and aberration. Selection coordinates for
downloaded stars follow the drawing's current observer state.

### Measured stellar results

| Measurement | Sampled result | Evidence |
|---|---:|---|
| Compact stellar apparent positions against full ERFA reduction, 1900–2099 | Maximum discrepancy ≈0.0131″ (13.1 mas) | [Stellar checks](tests/stellar-positions.mjs), [independent references](tests/fixtures/stellar-positions.json) |
| Shared frame against ERFA, 13 dates from −2000 through 6000 (IAU 2006/2000A within 1000 years of J2000, the long-term precession beyond) | Maximum axis discrepancy ≈0.00101″ | Same checks/references |
| Shared Earth rotation at those dates | Maximum discrepancy ≈0.0050″, at the dates beyond 2000 years from J2000; the CIO locator there is integrated, not a series | Same checks/references |

The full stellar comparison shares the app's TT/UT1 clock assumptions and
disables atmospheric refraction and polar motion. Its synthetic catalog
entries have zero radial velocity. It tests the reduction, not the errors of
real stars' catalog parameters. The dated frame checks are sparse samples,
not an exhaustive audit over four millennia.

During development the largest sampled stellar discrepancy changed from
0.924″ to 0.1681″ after solar deflection, then to 0.0123″ after the frame
upgrade; 0.0131″ after the long-range frame changes of December 2026 and 0.0130″
with the series fitted to DE441. The original 0.924″ case was a synthetic star near the Sun on
21 March 2026; most of that discrepancy was omitted solar deflection.

### Remaining stellar discrepancy and decision

The main remaining contribution is the compact Earth state: heliocentric
position/velocity from the series fitted to DE441, versus the barycentric observer state
needed for more precise stellar parallax and aberration. Other contributions
include first-order aberration, the finite nutation series and small
differences in space-motion propagation.

An exploratory substitution study with the **full ERFA frame** reduced the
sampled maximum from about 0.01235″ to 0.000521″ when the Earth/observer state
was replaced by ERFA's, and to 0.000153″ after relativistic aberration. These
are successive diagnostic substitutions, not independent additive error
terms or the accuracy of the shipped 77-term implementation. This diagnostic
is explanatory evidence from implementation work; it is not a separate
checked-in regression fixture.

**Decision, 14 November 2026:** defer a barycentric Earth-state model and fully
relativistic aberration for the compact renderer. The current sampled stellar
agreement is sufficient for visualization and the intended compact-model
uses. The existing JPL precision engine already provides a barycentric
reduction where higher accuracy matters.

This decision is about model maintenance, dependencies, consistency and
validation, not a claim that barycentric calculations would be too slow.
Earth state is shared across stars, so runtime cost could be modest.
Revisit the decision if a concrete requirement arises for precise stellar
occultation timing, telescope pointing, or milliarcsecond astrometry in the
normal calculator/renderer. A future change must use consistent barycentric
position **and** velocity, declare its date range and data dependencies, and
be validated and benchmarked before changing the default.

## Solar-system models and events

The compact Sun/planet model uses series fitted to JPL's DE441 over −13000 to
17000 (`js/longterm.js`), in the fixed J2000 ecliptic, with planetary light
time and observer aberration. “Planetary aberration” is the combined effect of
light time and aberration, not a third independent correction to add. The Moon
uses a refined compact series over 1600–2400 and, outside it, a lunar series
fitted to DE441 in the mean ecliptic of date. Major planetary-moon series were fitted and audited over 1900–2100.

Implemented event geometry includes finite disks, planetary flattening,
differential light time, the Sun's angular size, umbra/penumbra, visible
shadow contacts and searches for short grazes. Optional native JPL refinement
uses barycentric light time, solar deflection, relativistic aberration and
modern frames, with available IERS UT1/polar motion. Its data may include
predictions as well as observations; it is not a live Earth-orientation feed.

Representative committed validation results:

| Scope | Result and interpretation | Evidence |
|---|---|---|
| Refined compact Moon, independent audit including 1600 and 2400 | Sampled maximum geometric error 1.42″; RMS 0.37″, versus 3.47″/0.59″ before refinement. The separate validation set has different maxima. | [Astronomy audit](data/astronomy-accuracy.json) |
| Compact planetary moons, 1,002 audit dates per moon over 1900–2100 | Examples: maximum errors ≈21 km for Io, 22 km for Europa, 4 km for Triton. Hyperion and Iapetus remain much less accurate, at ≈2,727 km and 1,122 km. | Same audit; individual allowances and interval bins are recorded there. |
| Native DE440s evaluator | 588 state checks; maximum recorded position-component difference ≈0.029 m. This is evaluator agreement on the same kernel. | [Precision audit](data/precision-accuracy.json) |
| Native apparent positions against Skyfield | 108 comparisons; recorded maxima for Sun, Moon, Mercury and Venus ≈0.0016″. | Same audit |
| Native eclipse/occultation event comparisons | 13 cases; maximum contact difference ≈0.079 s, maximum-time difference ≈0.133 s, under declared common physical/time assumptions. | Same audit |
| Independently solved native planetary-moon contacts | 246 contacts; consult the current report for the maximum timing difference. Seeded checks do not prove every event is found. | [Moon-event audit](data/precision-moon-events-validation.json), [method and data requirements](workers/ephemeris-static/README.md) |

Prefer native refinement for critical outer-planet occultation calculations.
More accurate parent-planet positions alone do not make compact satellite
orbits or event geometry authoritative.

## Long-range accuracy

For long phenomena and archaeoastronomy, December 2026 changed the frame, the
planetary series and ΔT so that they keep their accuracy far from J2000.

| Part | Before | Now |
|---|---|---|
| Planets | VSOP87D (ecliptic of date), truncated for 1000–3000, with Meeus's FK5 correction | Heliocentric longitude, latitude and distance fitted to DE441 over −13000 to 17000 (Earth's centre; system barycentres from Mars on), in the VSOP87 J2000 ecliptic rotated to the ICRS (VSOP87→FK5 from vsop87.txt, FK5→ICRS from ERFA `fk5hip`). Each is a mean longitude plus a Chebyshev polynomial in time and periodic terms whose amplitudes are Chebyshev polynomials too, so they drift and the great inequalities keep their phase. The frequencies come from a frequency analysis of DE441, seeded by VSOP87B's largest terms. Largest heliocentric difference from DE441 over 200,000 random epochs: 2.1″ (Saturn's longitude); about 22,000 numbers for the eight planets |
| Moon | Meeus's series outside 1600–2400 | Outside 1600–2400, a lunar series fitted to DE441 in the plane of the long-term mean ecliptic of date: Meeus's fundamental arguments (not refitted: they stay within about 1′ of DE441's motion even at −13000), periodic terms with slowly varying amplitudes, planetary terms from the 1600–2400 series. Within 13.7″ in longitude, 4.6″ in latitude and 3.3″ (6 km) in distance of DE441 over the whole span; about 4,600 numbers. Blended with the 1600–2400 series over three years at each of its ends |
| Precession | IAU 2006 polynomial everywhere; the Moon and legacy coordinates in IAU 1976 | IAU 2006 within 1500–2500, [Vondrák, Capitaine and Wallace (2011)](https://doi.org/10.1051/0004-6361/201117274) before 1000 and after 3000, a smoothstep blend of the matrices between; the obliquity, the Moon's frame and sidereal time follow the same matrix |
| Nutation | IAU 2000B with polynomial arguments | Unchanged, with the cubic and quartic argument terms frozen beyond ±4000 years of J2000 |
| CIO locator *s* | IAU 2006 series (142″ wrong at −2000) | Far from J2000, integrated along the long-term pole (`js/precision-cio-longterm.js`, every 25 years from −14000 to 19000) with the secular, order-0 periodic and nutation cross terms; within 5 mas of ERFA over ±4000 years |
| ΔT | Espenak and Meeus (2006) polynomials from −500, the Morrison and Stephenson (2004) parabola before | Table S15.2020 splines of [Morrison, Stephenson, Hohenkerk and Zawilski (2021)](https://doi.org/10.1080/00218828.2021.1873622) from −720 to 2019, the long-term parabola −320 + 32.5 u² before, joined by an 800-year cubic Hermite patch; measured values from 2010, extrapolation after. Uncertainty model unchanged |
| Calendar | Proleptic Gregorian only | Optional historical calendar: Julian before 15 October 1582 |

Measured against JPL DE441 (geocentric astrometric directions at TT, six dates
in each of 28 years from −9500 to 9500 from JPL Horizons, and in 12 more years
out to −13000 and 16999 from DE441 itself; maxima by era;
[test](tests/longterm-positions.mjs),
[Horizons fixture](tests/fixtures/horizons-longterm.json) and its
[generator](tools/horizons-longterm-reference.py),
[DE441 fixture](tests/fixtures/de441-longterm.json) and its
[generator](tools/de441-samples.py); the two agree within 0.005″ at ±9500):

| Body | 1000–3000 | −9500–9500 | −13000–16999 |
|---|---|---|---|
| Sun | 0.4″ | 0.6″ | 0.9″ |
| Mercury | 0.6″ | 1.1″ | 1.3″ |
| Venus | 1.3″ | 2.5″ | 2.8″ |
| Mars | 2.0″ | 2.2″ | 1.8″ |
| Jupiter | 0.7″ | 0.6″ | 0.9″ |
| Saturn | 0.8″ | 1.4″ | 0.9″ |
| Uranus | 0.8″ | 0.7″ | 1.2″ |
| Neptune | 0.3″ | 0.3″ | 0.4″ |
| Moon | 4.7″ (1.4″ in 1600–2400) | 7.7″ | 10.9″ |

Over −6000 to 8000 the earlier models were off by up to 16″ (Sun), 2.2′
(Mars), 59′ (Jupiter), 86′ (Saturn), 2.6′ (Neptune) and 48′ (the Moon), and
VSOP87 was not meant for use beyond that. Near the present the fitted series
match VSOP87 for the inner planets and improve on it for Uranus and Neptune
(Uranus 1.3″ against Horizons over 1600–2400 in `tests/run.mjs`, from 4.0″).
Venus and Mars are larger geocentrically than heliocentrically because the
Earth's position error is magnified near inferior conjunction and opposition.
DE441 itself is an integration fitted to modern observations, and its own
uncertainty grows far from the present, most of all for the Moon, whose
tidal acceleration is extrapolated. These figures measure the compact series
against DE441, not DE441 against the sky.
These positions are at TT. A date's local sky also depends on ΔT, which near
−2000 is known only to about ±20 minutes (1σ) and is the dominant uncertainty
for anything tied to the Earth's rotation.

Further checks:

| Scope | Result | Evidence |
|---|---|---|
| Long-term frame against ERFA `ltpb`, `nut06a` and an independently integrated *s*, −2000 to 6000 | Frame discrepancy ≤0.005″ beyond 2000 years from J2000, ≤0.002″ nearer | [Stellar references](tests/fixtures/stellar-positions.json), [generator](tools/stellar-reference.py) |
| ΔT against Skyfield's copy of Table S15.2020 and its long-term patch | Within 0.05 s over −2000 to 2019; Stellarium's copy of the table is identical | Development comparison; source values in `js/astro.js` |
| Calendar conversion | Julian and Gregorian dates agree with `js/calendars.js` on 20,000 random dates; the ten dropped days of October 1582 are rejected | [Browser test](tests/coelum-calendar-browser.mjs) |

Equinoxes and solstices are solved from the Sun's apparent longitude of the
date, for any year of the range, rather than from Meeus's −1000–3000
polynomials. Against DE441 with ERFA's long-term ecliptic, nutation and
aberration ([test](tests/seasons.mjs), [fixture](tests/fixtures/seasons-de441.json),
[generator](tools/seasons-reference.py)) they agree within 22 s from −2000 to
6000. Further out the difference reaches 6 minutes: there the app freezes the
higher-order terms of the nutation arguments while ERFA extrapolates its
polynomials, and the nutation in longitude (up to 17″, 7 minutes of the Sun's
motion) is not known so far from the present. ΔT's uncertainty is far larger
in those eras. The Gregorian calendar drifts from the seasons over these
spans: in 16999 the March equinox falls on 4 March, in −13000 on 16 March.

The lunar standstills (`js/archaeo.js`) are dated by the mean node
of Chapront et al. (2002), and their extremes are the Moon's own apparent
geocentric declination, the greatest (major) or least (minor) of its
monthly extremes within 550 days of the node. Against DE441 with ERFA's
aberration and the long-term frame of `tools/longterm_frames.py`, at 22
standstills from −12000 to 16000, they pick the same months and agree within
1.2″ in declination ([test](tests/archaeo.mjs),
[fixture](tests/fixtures/standstills-de441.json),
[generator](tools/standstill-reference.py)). Their azimuths from a place
are those of the extreme declinations with the Moon's mean parallax and
standard refraction; refraction near the horizon, which varies by about
0.15°, limits them more than the ephemeris. The declination reached grows
into the past with the obliquity: 29.25° at the major standstill of −2498,
28.72° at that of 2025.

Heliacal events (`js/heliacal.js`) follow Schaefer's model of the limits
of vision with the parameters of the Swiss Ephemeris' implementation, which
the [test](tests/heliacal.mjs) compares with ([fixture](tests/fixtures/heliacal-swisseph.json),
[generator](tools/heliacal-reference.py)): of 67 risings, settings, first
evenings and last mornings of stars from Memphis and Babylon from −2500 to
2027 and of the planets in −568 and 2027, 51 fall on the same day, 14 a day
apart, one two days, and Saturn's rising of −568 four days earlier, where the
app's magnitude, with the rings, is half a magnitude brighter. Sirius rises
heliacally from Memphis on 20 July 139 (Gregorian; 21 July Julian), a day
after the date Censorinus records. The model itself, and the clarity of the
air, which it takes as typical, limit these dates more: real sightings
spread over several days. ΔT moves the times of day, not the days.

The alignment search (`js/alignment.js`) puts the Moon's standstill limits
at ε ± 5.29°, the mean obliquity plus or minus the greatest inclination of
the Moon's orbit. Against the 22 standstills of DE441 from −12000 to 16000
these agree within 0.024°, well inside the window of a surveyed direction
(about ±0.4°). The stars' spans of years are found to the year, from
declinations sampled every 200 years and refined where a star could enter
the window (it moves at most 0.7° a century); the
[test](tests/alignment.mjs) checks every span against a scan every 5 years.
Stars are matched where first seen rising or last seen setting, at the
extinction angle of Schaefer's model (the heliacal events' model, on a dark,
moonless night in clear air at 40% humidity): 1.4° for Sirius, 2.5° for a
first-magnitude star and 3.2° for the second at sea level, as observers
report. The clarity of the air limits it: at 80% humidity a first-magnitude
star is first seen at 5°. The search allows a fifth of the angle for this,
which may be too little in hazy air; there, the geometric match (where a
star crosses the horizon) and the seen one bound the truth.

Star positions follow their space motion over the whole range. Against
ERFA's `pmsafe` at −13000 and 16999, for the fastest and the brightest chart
stars, they agree within 0.05″ for most and within 2.3×10⁻⁴ of the
displacement for the fastest (14.6″ for Kapteyn's Star, which moves 17.8°),
the light-time effect on the radial motion that the app leaves out
([test](tests/star-motion.mjs), [generator](tools/star-motion-reference.py)).

Native refinement with hosted DE441 records agrees with Skyfield, given the
app's clock and frames (and beyond 4000 years its nutation angles, which no
model knows there), within 0.0011″ at −13000, −8000, −4000, −1000, −653, 1,
1500, 3000, 6000, 12000 and 16999; distances within 0.5 m, and within 11 m
beyond 4000 years, where the integrated CIO locators differ by a fraction of
an arcsecond ([test](tests/precision-extended.mjs), references from
`tools/native-chunk-reference.py`). The states rebuilt from the prepared
chunks equal those of the complete `de441.bsp`. The earlier references used
the IAU 2006 precession and an older ΔT even at −1000, and the test failed
there by 6″ and 48 km. The fixture now describes the extended catalogue:
until it is published, run the test with `EXTENDED_STAGED`.

ΔT changed by up to about +550 s near −2000 and −140 s at year 0 compared with
the earlier model. That is within its uncertainty, but it moves ancient eclipse
tracks by up to a few degrees of longitude. In the settings, ΔT can be shifted
by ±1σ or ±2σ for all views and workers. Times stay universal time, so a shift
leaves the stars in place and moves events and the Moon along its orbit. The
historical calendar changes only how dates are written and entered.

Decisions: the sky explorer covers −13000 to 16999, DE441's span. The
long-term Moon is fitted to about 10″ rather than to the 1″ of the
1600–2400 series: far from the present the uncertainties of ΔT (hours) and of
DE441's lunar orbit are far larger, and the smaller series keeps the download
small (`js/longterm.js` is 220 KB, against 115 KB for the truncated VSOP87B it
replaces). Evaluating a body takes about 17 µs (14 µs before). The proleptic
Gregorian calendar stays the default, matching ISO dates and the other
calculators.

## Limits that remain important

| Area | Limitation / possible improvement |
|---|---|
| Stellar catalogs | Missing or uncertain parallax/radial velocity, catalog epoch transformations, binaries and long extrapolations can dominate numerical reduction errors. Over millennia the catalog errors grow with time (a 1 mas/yr proper-motion error is 15″ after 15,000 years), and real stars do not move in straight lines through the Galaxy. |
| Earth rotation and civil time | Modelled ΔT, future UT1 and unknown future leap seconds limit event timing/geography. Before about 700 BCE ΔT rests on the tidal parabola alone, and its uncertainty reaches hours by −4000; the settings can shift it by ±1σ or ±2σ to show the effect. Native calculations report rotation uncertainty where IERS data are unavailable. |
| Lunar terrain | Solar-eclipse and lunar-occultation contacts use a smooth mean limb. Terrain-dependent grazing contacts and Baily's beads require a validated DEM, orientation and line-of-sight limb model. Sky's terrain silhouette illustrates lunar edge effects using the loaded elevation map and topocentric orientation; it does not change contact calculations or provide validated bead timings. Surface lighting remains bump mapped. |
| Planetary-moon events | Compact orbit errors, adopted radii, atmospheric limbs and grazing geometry affect timing. Mutual moon events, rings covering moons and local-observer parallax are outside the current geocentric event model. |
| Atmospheric refraction | Sky uses configurable local pressure and temperature (pressure follows elevation by default); rise/set times retain standard refraction. Real vertical weather profiles near the horizon can dominate astrometric improvements. |
| Camera overlay | Live main-camera video is reprojected to the sky’s stereographic view. Initial zoom uses an estimated 78° diagonal video field and actual frame/viewport crop. Sensor heading, selected lens, stabilization, crop, optical distortion and uncalibrated lens intrinsics limit registration. Pan aligns the model; pinch zooms both layers. This is a visual aid, not calibrated surveying. |
| Local landscape | Local terrain uses Mapterhorn surfaces and a shared 0.1° skyline traced from the rendered triangles out to a circular 150 km cutoff, with fixed refraction k=0.13. Elevations come from Mapterhorn zoom 14 to 4 km, zoom 12 to 16 km, zoom 10 to 64 km and zoom 9 to 150 km (about 3, 13, 53 and 106 m pixels at 46° N); shading and shadow height grids use 3.9, 15.6, 62.5 and 146 m texels, and the dense meshes 2–7.8, 31, 125 and 586 m cells before simplification. Adaptive triangulation targets 0.005° elevation deviation at sampled grid vertices and preserves normal and water boundaries; this is a simplification criterion, not a bound on absolute skyline error or native DEM accuracy. Supplied eye elevations are not raised to the DEM; the nearest 100 m is omitted and receives a neutral fill up to the mesh's near boundary. Source resolution, quarter-metre decoded height quantisation, rendered mesh spacing, datum seams and finite shadow maps limit the result. Sun/Moon illumination is an approximate clear-sky visual model; no PeakFinder parity or terrain-dependent event-timing accuracy is claimed. |
| Artificial satellites | SGP4/TLE age and orbit quality dominate; brightness and attitude are approximate. Stellar correction accuracy does not describe satellite accuracy. |
| Photometry and appearance | Gaia-derived visual magnitudes/colours, approximate stellar temperatures, cloud patterns and rendered textures are not precision observational predictions. |

## Future work and priorities

| Status | Work | Reason to revisit |
|---|---|---|
| Deferred by explicit decision | Barycentric Earth state and relativistic aberration in the compact path | A demonstrated requirement below the present ≈12 mas sampled residual; use existing native refinement first. |
| Done (long range, phase 3) | Hosted DE441 records for −13000 to 16999 (5,945 chunks, 2.9 GB; 11,144 assets in all), published and verified live | `HISTORICAL_YEARS` in `js/precisioncatalog.js` is −13000–16999. |
| Candidate | Better stellar space-motion/radial-velocity coverage and explicit catalog uncertainty | High-proper-motion/nearby stars or long extrapolations become limiting. |
| Candidate | Denser stellar/frame audits, especially near the Sun, poles, high proper motion and date limits | Expand evidence before tightening accuracy claims. |
| Candidate | Full nutation series | A requirement below the present sub-mas sampled frame discrepancy justifies the additional model. |
| Candidate | Planetary gravitational deflection | A specific close planetary encounter requires milliarcsecond astrometry; benchmark and validate separately. |
| Candidate | More precise planetary-moon orbits and event models | Required event uncertainty is dominated by orbit/limb geometry rather than parent-planet ephemeris. |
| Candidate | Terrain-aware lunar contacts | DEM preparation, orientation and limb validation are complete; account for Earth rotation and physical radii in the timing budget. |
| Candidate | Further local-terrain validation, atmospheric inputs and Earth-orientation updates | Actual observing conditions or event geography dominate the error budget. |

These are options, not scheduled work or promises of an accuracy level.

## Comparisons and performance

Normalize reference frames, clocks, observer origin and enabled corrections
before comparing positions. Saved Horizons observer RA/Dec uses an IAU76/80
frame; the main tests use independently generated ERFA rotations to compare
it with modern apparent coordinates. Original Horizons values remain intact.
See [frame references](tests/fixtures/horizons-frames.json) and their
[generator](tools/horizons-frame-reference.py).

The Stellarium desktop Accuracy chapter inspected during this work explicitly
excludes solar gravitational light deflection, so near-Sun stellar coordinates
can intentionally differ. This is a documented difference, not a measured
end-to-end accuracy ranking. See the [Stellarium guide source](https://github.com/Stellarium/stellarium/blob/master/guide/app_accuracy.tex).

The pinned [Stellarium 26.3 comparison](data/stellarium-comparison-validation.json)
uses commit `3f23cf3a1a59523a9c7b1ec4540c33bca77addfa` and six epochs in
1900–2099. It compares selected satellite **orbit models** with JUP365/SAT441;
it does not compare full apparent positions, event timings, or Stellarium's
optional JPL configuration.

Performance reports use interleaved, warmed before/after measurements with
2,308,825 catalog stars, a 390×844 viewport and 4× desktop CPU throttling.
The solar-deflection upgrade added at most about 0.7 ms in the sampled drawing
fields and 0.6 ms to default playback updates. The frame upgrade changed
default playback updates from 9.7 to 9.8 ms. These measurements exclude catalog
loading/network, time drawing and updates separately, and do not substitute
for physical-phone measurements. Raw results:
[stellar corrections](data/stellar-performance.json),
[solar deflection](data/solar-deflection-performance.json),
[modern frame](data/modern-frame-performance.json).

## Maintaining this document

For each future accuracy change, record the model and date range, coordinate
and time conventions, reference implementation/dataset and version, sampled
errors and remaining limits, relevant commands, and any rendering/data cost.
Keep implementation-completed work distinct from proposed improvements.

Useful regression entry points:

```sh
node tests/stellar-positions.mjs
node tests/longterm-positions.mjs
node tests/run.mjs
node tests/astronomy-accuracy.mjs
node tests/precision.mjs
node tests/precision-moon-events.mjs
node tests/coelum.mjs
node tests/gaia-stars.mjs
node tests/gaia-stars-browser.mjs
```

Browser checks need the Playwright/Chrome configuration in the README; native
moon-event checks need their staged ephemeris data. Reference regeneration
uses development dependencies, including pyerfa, Skyfield or jplephem/SciPy as
specified by the individual tools. Do not infer a scientific accuracy result
from a skipped check or from a test whose required data were unavailable.

The visual atmosphere (`js/scattering.js`) integrates the radiative-transfer
equation along straight rays through a spherical Earth (6371 km radius) and a
100 km atmosphere. Rayleigh scattering uses 8 km density scale height and
RGB coefficients [5.802, 13.558, 33.1] × 10⁻⁶ m⁻¹; aerosol extinction uses
1.5 km scale height, 3 × 10⁻⁵ m⁻¹ at the reference setting, single-scattering
albedo 0.9, and a normalized Henyey–Greenstein phase function. Ozone absorption
uses a triangular 10–40 km profile peaking at 25 km. Optical columns are
precomputed numerically with 96 quadratic intervals; Earth occultation and a
finite source limb give the illuminated/shadowed atmosphere at twilight.
These are standard transport equations ([Bruneton's documentation](https://ebruneton.github.io/precomputed_atmospheric_scattering/atmosphere/functions.glsl.html));
this is an independent implementation, not a port of the complete solver.

Directional single scattering uses 32 intervals in the sky and
12 for terrain paths.
WebGL caches the sky in world space: without terrain shadows the sky is
symmetric about each light's vertical plane, so one 96 × 192 table per light
(azimuth difference to the light, quadratically finer toward it; elevation,
finer toward the horizon) covers every view. It is integrated again only when
the Sun, Moon, exposure or weather change, never when panning or zooming;
narrow features such as the aureole are limited by its resolution. Terrain
paths use a camera-space 32 × 24 × 20 finite-path volume, avoiding integration
in every terrain fragment.
Scattering of all higher orders follows Hillaire (2020, "A Scalable and
Production Ready Sky and Atmosphere Rendering Technique", §5.5): a 48 × 20
table over source elevation and height stores the angular mean of order-one
radiance (32 directions, 20 path intervals). It includes light reflected by a
Lambertian ground of albedo 0.3. That mean is divided by 1 − f, where f is the
fraction of isotropic radiance scattered back to the point, so all orders
are summed as a geometric series. Higher orders are treated as isotropic,
while order one keeps the full phase functions. This does not match
ShowMySky's spectral treatment. The ground is a uniform sphere of fixed
albedo, not the local terrain or snow cover. RGB transport approximates spectral
transport; it has no spectral-to-CIE integration. Source and view extinction
are both included. Solar eclipses scale source irradiance by disk coverage;
the model does not propagate the Moon’s shadow through the atmosphere. Sunlight is normalized to unit incident irradiance; lunar
irradiance uses the Krisciunas–Schaefer phase law, distance and eclipse dimming.

Relative humidity enhances aerosol scattering with a bounded hygroscopic growth
law, normalized at 40% RH and capped at 95%. Its exponent (0.65) represents
mixed aerosols rather than site measurements; composition can change it
substantially ([Zieger et al., 2013](https://acp.copernicus.org/articles/13/10609/2013/)).
Humidity also changes aerosol anisotropy from g=0.76 toward 0.86. It does not
simulate cloud droplets, fog formation or ice-crystal rings.

Terrain uses finite-path in-scattering and transmission from the same transport
model, combined with reflected direct and hemispherical sky irradiance in linear
RGB before display conversion. Terrain geometry still uses its existing
approximate refractive curvature; radiative-transfer rays do not bend. Loaded
local terrain casts shadows through the atmosphere. One GPU shadow job per
light direction (quantized to 0.05°, progressive over frames) marches the
full-resolution ring height grids toward the light, reading every sample
bilinearly from the finest ring that holds it (nearest texels of coarser rings
gave sawtooth shadow edges at low Sun). For the surface it stores
(up to 1024² per ring, 16-bit) the margin between the light's slope and the
steepest occluder slope toward it, which varies continuously over the grid; each
pixel interpolates the margin and computes the uncovered fraction of the
source's disc itself, so shadow edges fall inside grid cells rather than
following texel squares. From the same heights it writes a 256² per ring
shadow ceiling: the height of the light ray grazing the highest occluder above
each texel, plus that occluder's distance. Air below the ceiling is shaded,
with a penumbra as wide as the source disc seen from the occluder. Air above or
beyond a ridge stays lit. Only single scattering is removed. Each terrain pixel
removes it along its own ray at 10 stratified points, distributed
like the in-scattered light (by the path's transmission), each averaged over
its own stretch of the ray. Air above lit ground (no occluder) is never shaded. So the
camera-space volume, which stays unshadowed and smooth, never mixes rays on
either side of a silhouette. Air beyond the 150 km terrain cutoff, and air in
the sky dome itself, is unshadowed: the sky's paths through local shadow
volumes are short beside its total path. Missing terrain is unoccluded. The
second-order isotropic source field is computed without local terrain, so
indirect light is approximate within mountain shadows. Volumetric
terrain shadows apply when Ground and Local terrain are enabled with a loaded
surface and half-float render targets are available. A saved skyline alone
lacks the distances and heights needed for them.
The diffuse surface irradiance uses a hemisphere quadrature at observer height
and an isotropic approximation for slope orientation. Exposure/tone mapping,
natural night-sky floor, artificial skyglow and stellar limiting magnitude remain
empirical display approximations. Light pollution is a relative 0–9 control,
not a Bortle or SQM calibration. Refraction and the stellar extinction fast path
retain their existing analytical approximations.

`tests/scattering.mjs` checks phase-function normalization, analytic vertical
optical depth, Earth shadow, segment composition, the optically thin limit,
positive second-order radiance, view-quadrature convergence, sunset reddening
and humid lunar scattering. Selected 32-interval cases differ by less than 1%
from 256-interval integrations with the same optical/source tables. This checks
numerical convergence, not atmospheric accuracy against measured skies.
`tests/scattering-browser.mjs` compares CPU/GPU display values against numerical
reference rays through daylight, sunset, twilight and lunar humidity cases.

`tests/atmosphere-terrain-shadow-browser.mjs` compares the GPU shadow ceiling
behind a synthetic ridge with an exact fine march on the same grid, and checks
that shaded air in front of the ridge darkens its haze and never brightens it.
`tests/atmosphere-performance-browser.mjs` checks that camera movement does not
recompute shadows, and synchronized full-frame timings.

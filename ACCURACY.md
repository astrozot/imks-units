# Astronomical accuracy

Updated: 23 December 2026.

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
| Catalog position and motion | ICRS/J2000 catalog directions, propagated by rectilinear space motion: proper motion, parallax and radial velocity (5,787 of the 5,799 chart stars have one, 40 of the 5,799 being components of 20 binaries; from Gaia DR3, the Pulkovo compilation or GCRV where they confirm or fill it, with 189 values replaced in December 2026: single-epoch velocities of binaries by SB9's systemic ones, and Gaia's of hot stars by Pulkovo's or XHIP's; sources in [the report](data/stellar-uncertainty.json)); modelled binaries follow their orbits about a moving barycentre. Each built-in star carries the errors of its proper motion, parallax and radial velocity, and the calculator's uncertainties carry them to the date (`catalogError` in `js/starmotion.js`). Radial velocities ([audit](data/stellar-velocity-audit.json)): median difference 0.10 km/s from 314 ground-based standards (all within 5) and 0.30 km/s from the systemic velocities of 257 well-observed SB9 binaries (254 within 5) |
| Annual stellar parallax | Included where a positive catalog parallax is known. Missing/nonpositive parallax is treated as unknown. |
| Observer position | Local WGS 84 position includes stellar diurnal parallax naturally. It is much smaller than annual parallax. |
| Annual aberration | Included in drawing, selection/detail coordinates and calculator positions. Compact reduction uses an approximate heliocentric Earth velocity and first-order aberration. |
| Diurnal aberration | Included in local apparent positions from Earth's rotational velocity; excluded from geocentric positions. |
| Solar gravitational deflection | Included for stars and distant catalog objects before aberration. A bounded solar monopole model handles directions within the opaque solar disk safely. Detail cards report the included angular shift. |
| Bias and precession | Shared IAU 2006 frame within 1500–2500; the long-term Vondrák et al. (2011) precession before 1000 and after 3000, blended smoothly between. Compact analytic ephemerides retain their original frame internally and their outputs are converted. |
| Nutation | Shared IAU 2000A series (678 luni-solar and 687 planetary terms, ERFA `nut00a`) with the IAU 2006 adjustments (`nut06a`), evaluated every half day of TT with its derivatives and expanded between; within 0.01 µas of ERFA within 2000 years of J2000 ([tests](tests/nutation.mjs)). Beyond, the rate of the IAU 2006 adjustments is held, and beyond 4000 years the cubic and quartic terms of the arguments, so it stays bounded (\|Δψ\| ≤ 21″). |
| Earth rotation | Shared frame uses CIO/equation-of-origins rotation, in the native refinement too (ERFA `gst06a` within 0.03 µas near the present), with a CIO locator integrated along the long-term pole far from J2000. Compact calculations take UT1 = UTC (at most 0.9 s, about 13″ of hour angle, since 1972; under 1.5″ now) and TT from modelled ΔT; native refinement can use available IERS information. |
| Coordinate conversions | Dated `radec`, `ecl`, `eq2ecl` and `ecl2eq` use a consistent equinox/obliquity, also used in longitude-event searches. |

Solar deflection here is an astrometric direction correction. Deflection by
the planets (at most 16 mas, at Jupiter's limb) is included in the native JPL
refinement since 23 December 2026, but not in the compact drawing, whose
sampled residual is already 13 mas. Magnification and multiple images are not
simulated. Artificial satellites retain the geometric SGP4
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
| Compact stellar apparent positions against full ERFA reduction, 1900–2099 | Maximum discrepancy ≈0.0130″ (13.0 mas) | [Stellar checks](tests/stellar-positions.mjs), [independent references](tests/fixtures/stellar-positions.json) |
| Shared frame against ERFA, 13 dates from −2000 through 6000 (IAU 2006/2000A within 1000 years of J2000, the long-term precession beyond) | Maximum axis discrepancy ≈0.00097″ (at −2000; under 0.01 mas from year 0 to 4000) | Same checks/references |
| Shared Earth rotation at those dates | Maximum discrepancy ≈0.0050″, at the dates beyond 2000 years from J2000; the CIO locator there is integrated, not a series. Equal to ERFA `gst06a` to µas from 1600 to 2400 | Same checks/references |
| Catalog errors carried to the date, against 4,000 catalogs drawn within them | Within 15% at ±1,000 and ±10,000 years for eight stars. At +10,000 years: 1.2″ for half the chart stars, 14″ for nine in ten; Arcturus 4.9″, 61 Cyg A 149″, Barnard's Star 189″, α Cen A 914″ | [Uncertainty checks](tests/star-uncertainty.mjs) |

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
include first-order aberration and small differences in space-motion
propagation.

An exploratory substitution study with the **full ERFA frame** reduced the
sampled maximum from about 0.01235″ to 0.000521″ when the Earth/observer state
was replaced by ERFA's, and to 0.000153″ after relativistic aberration. These
are successive diagnostic substitutions, not independent additive error
terms or the accuracy of the shipped implementation (then with the 77-term
IAU 2000B nutation). This diagnostic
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
fitted to DE441 in the mean ecliptic of date. Major planetary-moon series were
fitted to Horizons and audited over each system's span (`MOON_SPANS` in
`js/moons.js`), to the ends of the Horizons satellite ephemerides: 1600–2600
for Mars and Jupiter; Saturn from 30 December 1749 to 1 January 2250 (SAT441);
Uranus from 1600 to 15 December 2399; Neptune from 1800, where Horizons begins
Triton, to 29 December 2199. The series are not valid outside them: their
polynomial amplitudes diverge within decades. Since 23 December 2026 a planet
is drawn without its moons outside its system's span, the planet's card and
close-up say so with the span, and the calculator's `moons`, `moonpos` and
`moonevents` give an error there. Before that day's refits the series covered
1900–2100.

Implemented event geometry includes finite disks, planetary flattening,
differential light time, the Sun's angular size, umbra/penumbra, visible
shadow contacts and searches for short grazes. Optional native JPL refinement
uses barycentric light time, solar and planetary deflection, relativistic aberration and
modern frames, with available IERS UT1/polar motion. Its data may include
predictions as well as observations; it is not a live Earth-orientation feed.

Representative committed validation results:

| Scope | Result and interpretation | Evidence |
|---|---|---|
| Refined compact Moon, independent audit including 1600 and 2400 | Sampled maximum geometric error 1.42″; RMS 0.37″, versus 3.47″/0.59″ before refinement. The separate validation set has different maxima. | [Astronomy audit](data/astronomy-accuracy.json) |
| Compact planetary moons, independent audit dates over each system's span (about 1,000 per 200 years; 5,003 for Io, 2,503 for Titan, 2,003 for Triton), both ends included | Examples: maximum errors ≈21 km for Io, 23 km for Europa, 57 km for Callisto, 22 km for Titan, 6 km for Triton, 2 km for Phobos. Hyperion and Iapetus remain much less accurate, at ≈2,370 km and 714 km. The errors after 2100 are at the level of those before. | Same audit; individual allowances and interval bins are recorded there. |
| Native DE440s evaluator | 588 state checks; maximum recorded position-component difference ≈0.029 m. This is evaluator agreement on the same kernel, run on the legacy yearly DE440s packs (`data/precision/`, 1900–2100), which the app no longer loads while hosted records are configured; the hosted records' own check is the extended test below. | [Precision audit](data/precision-accuracy.json) |
| Native apparent positions against Skyfield | Sun, Moon, Mercury and Venus: 108 comparisons, maximum 0.0005″ (0.0016″ with the former IAU 2000B nutation). Mars to Neptune and their 20 major moons: 798 comparisons (13 dates, 1610–2490, within each satellite kernel; geocentric, Milan, Sydney), maximum 0.0005″ and 1.3 m. All of the latter is the Earth's light deflection for bodies well below the horizon, which Skyfield (as NOVAS) omits; where both apply the same deflections they agree within 2 µas. The compact model differs there by up to 0.89″ (Mars), its moon series by up to 10 mas from their planets (Hyperion 0.14″, Iapetus 0.06″, Triton 0.04″). | Same audit; [outer planets and moons](tests/precision-outer-check.js), references from `tools/outer-native-reference.py` |
| Native planetary light deflection against Skyfield and ERFA | 83 cases: approaches of chart stars to Jupiter and Saturn, 1906–2049, stars at the limbs of the four giant planets, moons near their planet's limb, the Earth for local observers. Shifts up to 15.95 mas; agreement within 0.0033 mas (Skyfield, planets before the Sun) and 0.0016 mas (ERFA `ld`/`ldn`). The occultation of 45 Cap by Jupiter in 2009 moves by ≈6 s at each contact. | [Report](data/planetary-deflection-validation.json), [test](tests/planetary-deflection.mjs) |
| Native eclipse/occultation event comparisons | 13 cases (12 events and one no-event case); maximum contact difference ≈0.079 s, maximum-time difference ≈0.124 s, under declared common physical/time assumptions. The same 13 cases give identical results through the hosted DE440 records. | Same audit, regenerated 23 December 2026 |
| Independently solved native planetary-moon contacts | 558 contacts (Mars, Jupiter, Saturn, Uranus and Neptune; nine dates from 1900 to 2099, from the published records); maximum timing difference 0.041 s (0.029–0.041 s by system) in the report of 23 December 2026, regenerated with the current ΔT. Without staged data the test checks only 2024 (52 contacts, 0.036 s). Phobos and Deimos are spheres of 11.1 and 6.2 km. Seeded checks do not prove every event is found. | [Moon-event audit](data/precision-moon-events-validation.json), [method and data requirements](workers/ephemeris-static/README.md) |

Prefer native refinement for critical outer-planet occultation calculations.
More accurate parent-planet positions alone do not make compact satellite
orbits or event geometry authoritative.

Native refinement details that bound its results:

- Independent apparent-position checks (Skyfield) cover the Sun, the Moon,
  the planets and the 20 major moons, but not dates where a planet falls back
  to its system barycentre.
- Light is deflected by the Sun, Jupiter, Saturn, Uranus and Neptune, and by
  the Earth for a local observer (since 23 December 2026; before, by the Sun
  only). A body does not deflect its own light; a moon's planet does, from the
  moon's actual distance behind it (≤0.04 mas). Mercury, Venus, Mars and the
  Moon (under 0.5 mas at their limbs) are left out.
- Planetary-moon kernels: MAR099 1600–2600, JUP365 1600–2200, SAT441
  1749–2250, URA184 and NEP097 1600–2399. Outside them position cards fall
  back to the system barycentre, labelled as such (up to about 0.07″ for
  Jupiter), and moon events are refused.
- Earth orientation comes from a frozen USNO `finals2000A.all` snapshot:
  observations to 17 December 2026, predictions to 24 December 2027
  (`node tools/refresh-iers.mjs --static` prepares a newer one to deploy;
  `HOSTED=1 node tests/iers-snapshot.mjs` reports its age). While
  predictions are used no uncertainty is shown. After them UT1 = UTC and TT
  follows modelled ΔT, a step of about 0.3 s. Leap seconds are tabulated to
  2017; a new one needs a code change.
- Before 1972 TT comes from modelled ΔT with UT1 = UTC.
- Asteroids, comets, Pluto and artificial satellites have no native
  refinement.
- Event windows are placed in TT (since 23 December 2026; before, the UTC day
  was used and refinement failed where ΔT exceeds about 2.5 days, e.g. at
  −10000, −7000 and 12000).

## Long-range accuracy

For long phenomena and archaeoastronomy, December 2026 changed the frame, the
planetary series and ΔT so that they keep their accuracy far from J2000.

| Part | Before | Now |
|---|---|---|
| Planets | VSOP87D (ecliptic of date), truncated for 1000–3000, with Meeus's FK5 correction | Heliocentric longitude, latitude and distance fitted to DE441 over −13000 to 17000 (Earth's centre; system barycentres from Mars on), in the VSOP87 J2000 ecliptic rotated to the ICRS (VSOP87→FK5 from vsop87.txt, FK5→ICRS from ERFA `fk5hip`). Each is a mean longitude plus a Chebyshev polynomial in time and periodic terms whose amplitudes are Chebyshev polynomials too, so they drift and the great inequalities keep their phase. The frequencies come from a frequency analysis of DE441, seeded by VSOP87B's largest terms. Largest heliocentric difference from DE441 over 200,000 random epochs: 2.1″ (Saturn's longitude); about 22,000 numbers for the eight planets |
| Moon | Meeus's series outside 1600–2400 | Outside 1600–2400, a lunar series fitted to DE441 in the plane of the long-term mean ecliptic of date: Meeus's fundamental arguments (not refitted: they stay within about 1′ of DE441's motion even at −13000), periodic terms with slowly varying amplitudes, planetary terms from the 1600–2400 series. Within 13.7″ in longitude, 4.6″ in latitude and 3.3″ (6 km) in distance of DE441 over the whole span; about 4,600 numbers. Blended with the 1600–2400 series over three years at each of its ends |
| Precession | IAU 2006 polynomial everywhere; the Moon and legacy coordinates in IAU 1976 | IAU 2006 within 1500–2500, [Vondrák, Capitaine and Wallace (2011)](https://doi.org/10.1051/0004-6361/201117274) before 1000 and after 3000, a smoothstep blend of the matrices between; the obliquity, the Moon's frame and sidereal time follow the same matrix |
| Nutation | IAU 2000B with polynomial arguments | IAU 2000A with the IAU 2006 adjustments (since 23 December 2026; IAU 2000B before, up to 1.5 mas off near the present), the cubic and quartic argument terms frozen beyond ±4000 years of J2000 and the rate of the adjustments beyond ±2000 |
| CIO locator *s* | IAU 2006 series (142″ wrong at −2000) | Far from J2000, integrated along the long-term pole (`js/precision-cio-longterm.js`, every 25 years from −14000 to 19000) with the secular, order-0 periodic and nutation cross terms; within 5 mas of ERFA over ±4000 years |
| ΔT | Espenak and Meeus (2006) polynomials from −500, the Morrison and Stephenson (2004) parabola before | Table S15.2020 splines of [Morrison, Stephenson, Hohenkerk and Zawilski (2021)](https://doi.org/10.1080/00218828.2021.1873622) from −720 to 2010, the long-term parabola −320 + 32.5 u² before, joined by an 800-year cubic Hermite patch; from 2010 the IERS values (TT − UT1, `finals2000A.all`), yearly and linear between them, to the last observation (17 December 2026) and through the IERS predictions to 24 December 2027; after them extrapolation toward the parabola, starting at the last year's rate (+0.20 s a year; 69.97 s in 2030). The uncertainty grows from the last observation (0.44 s in 2030) |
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
| Long-term frame against ERFA `ltpb`, `nut06a` and an independently integrated *s*, −2000 to 6000 | Frame axes within 0.0010″ at all 13 dates; Earth rotation within 0.005″ beyond 2000 years from J2000, where *s* is integrated, ≤0.002″ nearer | [Stellar references](tests/fixtures/stellar-positions.json), [generator](tools/stellar-reference.py) |
| ΔT against Skyfield's copy of Table S15.2020 and its long-term patch | Within 0.05 s over −2000 to 2010; Stellarium's copy of the table is identical. Over 2010–2019 the yearly IERS values depart from the S15 spline by up to 0.06 s (2017) | Development comparison, not a checked-in test; source values in `js/astro.js` |
| ΔT extrapolation tried on IERS data, 1975–2026 | Starting from the last year's rate it misses by 0.43 s RMS after 3 years, 0.99 s after 5 and 2.7 s after 10 (0.83, 1.44 and 2.9 s with the last ten years' rate); the stated σ gives 0.42, 0.90 and 2.5 s | Development comparison; the [snapshot test](tests/iers-snapshot.mjs) checks the table's age and continuity |
| Calendar conversion | The Julian leap day of 1500 and the reform of October 1582 (its ten dropped days rejected, 4 October followed by 15 October) are checked; agreement with `js/calendars.js` on 20,000 random dates was a development comparison, not a checked-in test | [Browser test](tests/coelum-calendar-browser.mjs) |

Equinoxes and solstices are solved from the Sun's apparent longitude of the
date, for any year of the range, rather than from Meeus's −1000–3000
polynomials, and returned in UT by inverting the app's own clock (since
23 December 2026: before, ΔT was read at the TT date with a different year
length, up to about 30 s off at the ends of the range; the test now checks
the round trip through that clock). Against DE441 with ERFA's long-term ecliptic, nutation and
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
2027 and of the planets in −568 and 2027, 52 fall on the same day and 15 a
day apart. (Until 23 December 2026 Saturn's rising of −568 came four days
early: the ring tilt used Saturn's J2000 pole without precession, 22° instead
of 7.5°, half a magnitude too bright.) Sirius rises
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
model knows there), within 0.0008″ at −13000, −8000, −4000, −1000, −653, 1,
1500, 3000, 6000, 12000 and 16999; distances within 0.5 m, and within 11 m
beyond 4000 years, where the integrated CIO locators differ by a fraction of
an arcsecond ([test](tests/precision-extended.mjs), references from
`tools/native-chunk-reference.py`, [report](data/precision-extended-validation.json):
227 states and 88 apparent positions, 0.0007″ and 10.6 m, run against the
hosted records on 23 December 2026). The states rebuilt from the prepared
chunks equal those of the complete `de441.bsp`. The earlier references used
the IAU 2006 precession and an older ΔT even at −1000, and the test failed
there by 6″ and 48 km. Run the test with `EXTENDED_URL` set to the hosted
`v3/` address, or `EXTENDED_STAGED` set to a staged copy; without either it
stops with an error.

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

## Other models

These parts of Coelum have their own models and validation, separate from the
stellar and planetary reductions above.

| Area | Model | Validation |
|---|---|---|
| Rise, set, transit, twilight, almanac | Top of the Sun (fixed 0.2666°) and the Moon (semidiameter from its distance, with its topocentric parallax), or the centre of other bodies, on the horizon through the drawn sky's ray-traced atmosphere: the air settings (default 10 °C and the pressure of the height: 34.3′ at sea level, 23.1′ at 3,000 m), and in Coelum's Events panel those of the sky shown, on request. The almanac uses the standard air of the height. The height is above sea level; the horizon is level unless the calculator is asked for `"sea"` (the sea's edge from that height, its dip traced along the grazing ray) or a plain a given distance below. Twilights use the centre's true altitude. A 10-minute scan over two days, refined where the altitude turns near the horizon (polar grazes minutes apart are found), then bisection to 0.05 s; circumpolar bodies return none. The detail card scans at 30 s and 5 s and can use the terrain horizon; the Events panel's horizon is level unless "Use my horizon and conditions" is on. (Since 23 December 2026: before, a pressure-scaled 34′ without dip, and some polar grazes were missed.) | PyEphem at three sites and Horizons for the planets, in 2026 ([main checks](tests/run.mjs)); Skyfield (DE421) given the same horizon altitudes, at 45–78° N from 0, 2,000, 3,000 and 10,000 m, level and sea horizons, every event of 2026: none missed or false, median within 0.1 s, worst 4.5 s on a graze (0.35″ of altitude) ([rise/set checks](tests/riseset.mjs)). The refraction itself is the model's, not checked against observations. [Detail and terrain checks](tests/detail-riseset.mjs) test operation |
| Best time on the object card | Altitudes every 2 minutes from local noon to noon, through the air settings; edges refined to 1 s, transits to 0.5 s, the highest dark moment to the sampling. Twilight limits by magnitude (−6°, −12°, −18°) are a rule of thumb, not a visibility model; a gap behind a ridge shorter than the sampling can be missed. Moonlight, extinction and clouds are not considered | Transits against `transit()`; synthetic skylines, a white night and polar day ([checks](tests/detail-night.mjs)) |
| Tonight list | An editorial ranking, not a visibility prediction: fixed magnitude limits for each instrument, a simple moonlight term (illuminated fraction and distance at the highest moment, not the Moon's height), Bortle-like light pollution from the user's setting. Ranked on 20-minute samples for fixed objects; the times shown come from the 2-minute calculation of the object card | Separations and magnitudes of the doubles from the Washington Double Star Catalog, December 2026; the pairs that orbit fast enough to change within decades (Castor, 61 Cygni, Algieba) are not updated with the date ([checks](tests/tonight.mjs)) |
| Events seen from a place | The Events panel uses a level horizon and standard air. With "Use my horizon and conditions", the local skyline and the drawn sky's temperature and pressure (ray-traced, without the forecast's surface layer) decide which events are listed and when they are in view, sampled every minute and refined to 0.5 s. That air is applied to every date; clouds, and today's humidity and haze, are not considered | Synthetic skylines: a flat one gives the same lists, a wall, a 20° valley and a pit that hides everything ([checks](tests/eventsky.mjs)) |
| Constellation figures | The 893 line vertices are chart stars (each within 12″ of the published J2000 figure), so the figures follow the stars' space motion; names move by the mean shift of their figure (since 23 December 2026: before, the figures kept their J2000 shape). The boundaries stay fixed, as defined by the IAU | [Checks](tests/constellation-motion.mjs) at −13000, J2000 and 16999, and during playback |
| Planet magnitudes, phases, diameters | Mallama and Hilton (2018), as in the Astronomical Almanac. Saturn: only the formula for phase ≤6.5° and ring tilt ≤27°, the tilt taken as \|B\| even when Earth and Sun see opposite faces of the rings. Neptune's 1980–2000 brightening applies at all dates. The Moon: Allen's formula. Planetary moons: a fixed magnitude offset from their planet, so Saturn's ring brightening (up to 0.8 mag) also brightens its moons | Horizons, 2022–2026; Saturn's ring tilt within 0.02° of Horizons in 1760, 1900, 2026 and 2240 ([far-epoch checks](tests/far-epoch.mjs)) |
| Minor planets and comets | Two-body orbits from the nearest of yearly osculating elements (1 January, 2016–2040, 175 bodies); comets and other minor planets from a single MPC epoch, without non-gravitational terms. H, G magnitudes; comets M1 + 5 log Δ + K log r (a forecast, often 1–2 magnitudes off; BAA values for 2P, 7P, 10P and 104P). The calculator's error is 5″ + 200″·a² at 1 au (a: years from the nearest epoch) up to ten years, then 2000″·a, seen from the Earth; rising, setting and transit times carry it too. More than a year from the epochs the detail card gives the estimated error. Where it passes 2° seen from where the body comes nearest the Earth (about 2008–2048 for the main belt and the near-Earth asteroids, 1914–2142 for Pluto, 1746–2310 for Sedna, ±6 years for a comet near the Sun) the body is no longer drawn, search and card say so, and the calculator gives an error. (Since 23 December 2026: before, the error was 5″ + 60″·a², three to four times too small, with no limit; and Pluto's elements were its own rather than the Pluto–Charon barycentre's, up to 17″ off seen from the Earth, now about 1″.) | Ceres, Vesta, Eros and Apophis against Horizons within 30″ near the epochs ([main checks](tests/run.mjs)). The error model from Horizons vectors 3 months to 400 years from the elements, for 21 minor planets and 11 comets: it covers 57–93% of the main-belt dates at each offset and 65–97% near the Earth; comets are alike up to ten years, but two to five times worse beyond 30 (encounters with Jupiter). The calculator's errors cover six Horizons positions 2–100 years from the epochs within 3σ ([test](tests/minor-bodies.mjs)) |
| Artificial satellites | SGP4 (Vallado 2006), near-Earth orbits only (geostationary, GPS and Molniya orbits are rejected), CelesTrak elements refreshed daily, shown within ±30 days of the elements' epoch. Magnitudes from McCants standard magnitudes and a Lambertian phase; the Earth's shadow is a cylinder without penumbra or refraction. The detail card gives the elements' age at the chart's time (since 23 December 2026; before, at the present) | SGP4 against python-sgp4 for one ISS case; passes and visibility not checked independently |
| Compact eclipses and occultations | Smooth limbs (the terrain is a separate correction, below), finite disks, the Earth's parallax enlarged by 1% for its atmosphere in the shadow's radii | Eclipse kinds 2023–2028 against NASA, the 8 April 2024 γ against Horizons, the 3 March 2026 umbral magnitude |
| Lunar terrain in contacts (since 23 December 2026) | `js/lunarcontacts.js`: the line-of-sight limb from LOLA heights over the 1737.4 km sphere, oriented by the librations seen from the place at each contact; the Sun or the star from its topocentric place every 10 s, so the Earth's rotation is included. The limb is LOLA's at 1/32° (`js/lunarlimbtiles.js`, tiles made from LDEM_128 by `tools/lunar-limb-tiles.mjs`), else the stored detailed Moon (1/16°), else a smooth one; the table says which. Shifts are from the smooth radii (1737.4 km for eclipses, k = 0.2725076 for occultations) and are added to the compact or native times; with JPL Ephemeris chosen the terrain uses the JPL places too | Limb heights within 0.05″ (scatter, after the 0.32″ between the two radii) of the Lunar Occultation Archive at 416 contacts. 13 observed disappearances: 1.93 s rms with a smooth limb, 0.55 s with the 1/16° map and the compact Moon, 0.33 s with JPL places and the map averaged to 1/32° (0.31 s at 1/128°). Near the path's edge (Vale 2017, Stephenville 2024) C2/C3 are within 0.4 s of the published values with JPL places, but up to 7.5 s off with the compact Moon, whose place was about 0.7″ off. On central lines within 0.2 s of Jubier (Svalbard 2015) and 0.4–1.8 s of NASA's bulletins (2009–2012). The ZC 2061 graze (Otsu 2022) lacks an observed reappearance at every map resolution ([checks](tests/lunar-contacts.mjs), [tiles](tests/lunar-limb-tiles.mjs)) |
| The Moon's orientation and librations | Cassini's laws (Meeus ch. 53) with Meeus's physical librations: the lunar equator inclined 1.5424° to the ecliptic of date, its node on the orbit's mean node, the rotation locked to the Moon's mean argument of latitude; the mean arguments are those of the long-term lunar series, with the secular correction its DE441 fit adds to the mean longitude and its node carried through the same long-term frame. Seen from the observer's place, so the diurnal libration is included. (Since 23 December 2026: the IAU 2009 model used before is a fit for centuries, and its mean sub-Earth longitude drifted to −15° at −13000 and +3.6° at 16999.) | Horizons libration in November 2026 within 0.03° ([main checks](tests/run.mjs)); same as the IAU model within 0.01° in longitude and 0.04° in the pole near the present; against Horizons (DE441's librations) within 0.05° in 1000, 1700, 2300 and 3000; farther (−13000 to 16999) only checked for a mean sub-Earth longitude within 0.25° of zero (0.04° at most), librations within ±8.5° and ±7°, and the pole 1.54° ± 0.07° from the ecliptic's ([far-epoch checks](tests/far-epoch.mjs)) |
| Central meridians, planetary features | IAU 2009/2015 rotation models (Jupiter per Meeus ch. 43); poles fixed at J2000 for Mars and Saturn (secular terms dropped: negligible except for Mars, up to about 16° at ±10,000 years). Lunar and Mars features from IAU catalogues through these rotations | Reference values near the present only |
| Meteor showers | IMO peak solar longitudes (J2000), offered for 2000–2100 | 2026–2027 peaks against IMO predictions |
| Earthshine | Earth geometric albedo 0.434, Lambertian phase | Internal consistency only |
| Geomagnetic declination | WMM2025, used as given outside 2025–2030 without warning; photo headings are corrected with the present field, not the photo date (1–2° after a decade) | 12 NOAA test values |
| Time zones | Zone from tz-lookup 11.7.0's approximate offline map; offsets from the browser's IANA tzdata, so they vary with the browser. Before standard time, the local mean time of the zone's reference city (e.g. +0:49:56 for Europe/Rome), not of the observer's longitude, even in antiquity. Fixed offsets are available | DST, BCE and fixed-offset operation |
| Stars in a photo | Stars detected in the photo are matched to the catalog (about V 6.5; V 8 and 9.5 at the 10× and 20× levels) by a quad index, or, failing that, with the photo's time, place and tilt; that solve is made on the refracted horizon sky and then refitted on the same stars' J2000 directions (since 23 December 2026: before, its camera was used unchanged and everything drawn over the photo, and its WCS, lay about one refraction low, 1.4 px on average in the synthetic test). The camera is a pinhole with two radial distortion terms and, for fields over 30°, a fitted optical centre. Catalog J2000 directions are used without proper motion. When the photo gives its time and place (since 23 December 2026), the camera is then refitted on the apparent sky and sees through the air: true directions are raised by the standard refraction (Sæmundsson) scaled to the density of standard air at the place's height, so the refraction's change across the frame is followed (in the synthetic test, the worst star 9.2 px off with a J2000 camera, 0.4 px through the air; rms 0.44 → 0.32 px). The temperature and pressure of the day are not known: about 1% of the refraction for 3 °C or 10 hPa, a few tenths of a pixel at most except at the horizon. The viewer says when refraction was fitted. Without time and place, refraction and aberration are absorbed into a J2000 camera, and differential refraction is not (several pixels near the horizon). Fisheyes, tangential distortion, panoramas and stacked or heavily edited images are not modelled. The time is EXIF's with its offset, else the GPS time, else the clock read in the time zone of the photo's GPS place (offline zone map; since 23 December 2026), else in the device's own zone, which the viewer then says, as it says the zone of the place; without GPS the Moon is drawn from the Earth's centre (up to about 1° off), which the viewer also says | Synthetic photos ([test](tests/platesolve.mjs); [study](work/plate-solving/README.md)): 0.02–0.5 px median precision, focal length within 0.1%, no false identifications. Against a local astrometry.net (its own detections, solving blind) on five real photos, both find the same field: centres within 2 px, scale within 0.1%, roll within 0.1°. Scored on the same stars, Coelum fits as many about as closely (0.18–2.4 px rms, against 0.22–2.2 px). Where there are stars they agree to a median of 0.1–1.6 px; in corners and over the ground, where both extrapolate, they part by up to tens of pixels on 12 MP frames ([study](work/plate-solving/README.md), [test](tests/platesolve-astrometry.mjs)). The refraction fit is checked on synthetic photos only On two real photos reaching 2° above the horizon the predicted refraction brings the misfit below 6° from 2.5 to 0.3 px and from 2.7 to 0.5 px; the strength fitted from the stars is 0.910 ± 0.011 (predicted 0.949) and 0.819 ± 0.011 (predicted 0.818; this photo's clock was corrected by 2 h 49 min) ([check](tests/platesolve-refraction.mjs)) |
| Saved AVM/WCS | ICRS TAN projection with its reference pixel on the lens axis (CRPIX 1-based, Y up) and SIP distortion (order 3–7, fitted within 0.05 px where it converges) in `Spatial.FITSheader`; the AVM-native scale and rotation fields are TAN only. When refraction was fitted, SIP absorbs it with the lens's distortion: within 0.01 px (order 7) for a 64° field whose lower edge is 15° up, but 1 to 7 px at the lower edge of fields that reach the horizon, where the refraction bends faster than an order-7 polynomial follows. It inherits the solve's refraction and distortion errors | Round trips through the app's own WCS code ([test](tests/avm.mjs)); read back through astropy (wcslib) and PyAVM: the app and wcslib agree to 10⁻⁶″, and the saved WCS follows Coelum's camera within 0.03 px for a wide phone lens in all orientations, mirrored or saved smaller. A 13 mm ultrawide is 0.3 px off, or 20–27 px with strong barrel distortion, beyond what TAN-SIP can hold; the saved quality then says so ([test](tests/avm-wcslib.mjs)). (Before 23 December 2026 the misfit was not measured in the corners and could be reported two to three times too small.) |

## Forecast temperatures in the Alps

Since 1 January 2027 the median temperature of a place in and around the Alps
is corrected for its terrain in Terra and Aer
([terraintemperature.js](js/terraintemperature.js)). What the median of the
models misses on average is a linear function, for every 3 hours of the day, of
how each model departs from the median, of the wind and of the season, each
multiplied by the height of the place and by how far it is above the mean
ground within 1.5 and 5 km. It was fitted on the day-ahead forecasts
(Open-Meteo's archive) and the measurements of 147 MeteoSwiss stations, in
every other fortnight of 2026. There is one fit for each of the 8 sets of models that can be
there beside ICON-CH2, ICON-EU, IFS and GFS. No measurement of the day is used.

Errors are root mean squares against the plain median of the same models, always
at stations (and, in Switzerland, months) left out of the fit:

| Test | Stations | Error, °C | Change | Over 5% worse |
|---|---|---|---|---|
| Switzerland, a day ahead, 7 models | 147 | 2.01 → 1.73 | −14% | 11 |
| of these, exposed places | 24 | 1.94 → 1.36 | −30% | 1 |
| of these, slopes | 43 | 1.58 → 1.50 | −5% | 6 |
| of these, valley floors and plains | 80 | 2.22 → 1.93 | −13% | 4 |
| Switzerland, the other sets of models | 147 | | −12% to −18% | 5 to 16 |
| Switzerland, 2 days ahead | 45 | 2.10 → 1.78 | −15% | 6 |
| Switzerland, 4 days ahead | 45 | 2.43 → 2.04 | −16% | 4 |
| Switzerland, 5 days ahead, IFS and GFS alone | 45 | 3.24 → 2.61 | −20% | 2 |
| Switzerland, 7 days ahead, IFS and GFS alone | 45 | 3.78 → 3.26 | −14% | 1 |
| Austria above 700 m, a day ahead, the app's own code | 58 | 2.18 → 1.85 | −15% | 8 |

- ICON-CH2 and ICON-EU end after 5 days. From then on a fit of its own for IFS and GFS, also on
  their day-ahead forecasts, corrects the mean of the two (since 2 January 2027; before, the
  correction faded out over the fifth day). In 22 whole runs, at 13 Alpine stations left out, the error fell by
  11% at 5 to 6 days and 14% at 6 to 8, as much outside Switzerland as in it. Day 6 was not
  tested on its own. Valley floors gain little at 7 days (−3%), exposed places most (−24%).
- In the lowlands around the Alps it was of no use, or made them up to 10%
  worse, so it fades out over 30 km from an outline of the Alps and the Swiss
  Plateau. The French and Italian Alps were hardly tested (Chamonix only).
- ICON-CH1 is not in the archive, so it has no part in the corrected
  temperature. A correction is never over 6 °C.
- The same for the wind failed: it helped most exposed places, but made two of
  11 Austrian ones more than 40% worse. Wind is not corrected.

## Confidence intervals of Aer's forecasts

Since 1 January 2027 Aer shows intervals of 68 and 95% around the temperature,
wind, gusts and precipitation of a place ([confidence.js](aer/confidence.js)),
instead of the lowest and the highest of the models. Their width grows with the
spread of the models and the days ahead and is larger in the Alps; wind and
rain are fitted in square roots, rain as a distribution cut at zero. They were
fitted on Open-Meteo's archive of 2026 and measurements: day-ahead forecasts at 42
stations of Europe (gusts and rain at fewer) and, for temperature and wind, about 200 in
the Swiss and Austrian Alps; 2 and 4 days ahead at 45 Swiss ones (for temperature also 5 and 7); and 22 whole runs up to 8 days.

How often the measurement was inside, at stations and in months left out of the fit:

| | 68% | 95% | Lowest to highest of the models |
|---|---|---|---|
| Temperature, lowlands | 69% | 95% | 51% |
| Temperature, Alps | 69% | 95% | 55% |
| of these, after 5 days | 67 to 70% | 94 to 95% | 32 to 33% |
| Wind, lowlands | 75% | 96% | 50% |
| Wind, Alps | 70% | 96% | 51% |
| of these, exposed places | 50% | 87% | 29% |
| Gusts | 71% | 95% | 61% |
| Rain of a day | 85% | 97% | 77% |
| Rain of a day, 3 to 8 mm forecast | 71% | 97% | 53% |

- All leads count alike, whatever their number of forecasts. Rain is inside more
  often than the 68% says because a dry hour or day is mostly inside for certain.
- Summits that stand free have more wind than the models say: 13% of the
  measurements were above the interval of 95%. Letting the interval depend on the terrain
  mended that over all stations and made the Austrian ones worse (95%: 89% to 86%), so it does not.
- Single places can be much worse: at 22 of 249 stations the 95% interval of the
  temperature held less than 85% of the measurements (La Brévine, a cold hollow, 63%).
- Gusts in the lowlands after 5 days: 90 to 91% for 95%, mostly too high a forecast.
- ICON-CH1 is not in the archive, and mountains outside the Alps had no stations. The
  later days rest on only 22 runs, from April to December. The highest and the lowest
  temperature of a day have theirs in the outlook, below.
- A day's rain that is the median of the 51 ensemble forecasts has the interval fitted
  on the models, not its own.

## Aer's outlook of two weeks

ECMWF's ensemble was taken from its open archive for 24 runs of 2026 (every two weeks, at
0 UTC; 16 of the 51 members; 1, 3, 7, 10 and 14 days ahead) and compared with the highest and the lowest
temperature of the day at up to 285 stations, and with its rain at about 30. The temperatures are moved by
what the ensemble differs from the forecast in the first days, here days 1 and 3. Root mean square errors, °C:

| | Ensemble as it is | Moved | Usual for the season |
|---|---|---|---|
| Highest, lowlands, 7 / 10 / 14 days | 3.5 / 4.4 / 4.5 | 3.1 / 3.9 / 4.0 | 3.6 / 4.1 / 3.6 |
| Highest, Alps | 5.7 / 6.1 / 6.7 | 2.7 / 3.8 / 4.6 | 3.3 / 4.3 / 4.1 |
| Lowest, lowlands | 2.7 / 3.6 / 3.6 | 2.6 / 3.4 / 3.5 | 3.1 / 3.4 / 3.1 |
| Lowest, Alps | 4.7 / 5.6 / 5.3 | 2.8 / 3.9 / 3.8 | 2.6 / 3.3 / 3.0 |

- "Usual for the season" is a smooth yearly course fitted to the same year, which flatters it. Even so:
  from about the tenth day the forecast's middle is no better than it.
- The intervals, at stations and in runs left out of the fit, held 68% and 94% of the measurements, for
  68 and 95%; on single leads and regions 60 to 83% and 89 to 99%.
- Rain is that of the ensemble as it is: 7 to 14 days ahead its intervals held 76 to 81% and 89 to 95%
  (with 16 members; 51 reach somewhat further). It has a wet day too often, 34 to 40% against 25 to 30%.
- Only 24 runs: the numbers of one lead are uncertain by some tenths of a degree. In the apps the
  temperatures are moved by up to six days, not two, and the days are those of the place, not of UTC.

## Aer's typical temperatures

ERA5's mean highest and lowest of a day (2021–2025, windows of 70 days through the year) were compared with 12 stations:
7 in Alpine valleys, 2 summits, Lugano, Vienna and Paris. Then again, moved by the mean difference between archived
forecasts and ERA5 on the same days of 2024 and 2025, which uses no measurement:

| | Root mean square, °C | Within 1° | Within 2° |
|---|---|---|---|
| Highest, ERA5 as it is | 1.9 | 35% | 67% |
| Highest, moved (best match): used | 0.8 | 85% | 100% |
| Lowest, ERA5 as it is | 2.4 | 39% | 61% |
| Lowest, moved (best match) | 1.6 | 59% | 74% |
| Lowest, moved (in the Alps IFS and GFS, corrected for the terrain): used | 1.5 | 67% | 88% |

- The worst is the lowest at Samedan, a basin of cold air: 2 to 6° too warm. Without it the lowest are
  0.95° off. Some of the Swiss stations were also among those the terrain correction was fitted to.
- A parabola through 70 days of 20 years is 0.3° (at its other end 0.45°) from a smooth year of the same 20 years; 14 days alone, with
  a line, 0.55°. Means of 20 years are of a climate slightly colder than now.
- ERA5's spread of the days around the parabola is 0.97 (highest) and 1.01 (lowest) of the stations' on average, from 0.73 to 1.37 at
  single ones. The bands of 68% held 65 and 63% of the days measured in 2021–2025, those of 95% 92 and 91%; where the line is
  off, far fewer (31% at worst). A day's percentile would be wrong by up to 14 (highest) and 22 points (lowest) 9 times in 10: so
  Aer says it in words. Of the days beyond 95%, 91 and 77% were truly in the outer tenth at either end.

## Terra's avalanche check

Tried on 28 December 2026 with Terra's own code (`terra/avalanche.js`) and
elevation tiles, at noon, for dry snow, without the forecast snow line:

- **Accidents**: 2,226 Swiss avalanche accidents on ski tours and off piste since
  October 2001, located to 100 m or better, with the danger level and core zone
  recorded for each ([SLF, EnviDat](https://www.envidat.ch/dataset/aa035efb-630a-4b7f-a406-f7a579a74de9)).
- **Triggered or not**: 265 places where people triggered avalanches and 3,377
  points of ordinary ski-tour GPS tracks, winter 2023/24, with that day's bulletin
  ([Techel et al., EnviDat](https://www.envidat.ch/dataset/f821b651-245a-47b6-95d4-64c5497b8b21)).
- **Routes**: 154 of swisstopo's ski routes chosen at random, every 40 m, with an
  assumed bulletin (core zone NW to E above 2,200 m).

| | Slopes above within 1.2 km at every level (before) | As the Swiss leaflet (now) | Only the slope you are on |
|---|---|---|---|
| "Avoid" where people triggered avalanches | 79 % | 66 % | 59 % |
| "Avoid" at ordinary track points | 52 % | 13 % | 4 % |
| Ratio of the two (95 % interval) | 1.5 (1.4–1.6) | 5.1 (4.5–5.8) | 14 (12–17) |
| Accidents with any warning | 87 % | 83 % | 76 % |
| Fatal accidents with any warning | 88 % | 85 % | 80 % |
| Routes with an "avoid" stretch, moderate | 71 % | 23 % | 23 % |
| Length of the routes at "avoid", moderate | 34 % | 1 % | 1 % |
| Length of the routes at "avoid", considerable | 59 % | 34 % | 4 % |

The slope you are on tells dangerous places from ordinary ones well. The slopes
above did not, because they counted from too far: that is why the rule was
changed. About one accident in six still has no warning.

What this does not show:

- how well Terra warns of avalanches from above: the records say where the
  avalanche started, not where the people were;
- anything about wet and gliding snow, which therefore keep the wider reach;
- a probability: how the track points were selected is not described, so the
  ratios only compare rules with each other;
- how Terra compares with White Risk or Skitourenguru.

## Known defects

None recorded at present. Those found in the review of 23 December 2026 (minor
bodies drawn at any date without a note, four linear ΔT nodes for 2010–2026,
moon-event references older than ΔT, unused satellite packs) were fixed the
same day. The packs, Hyperion and Iapetus over 2020–2040, were removed: the
compact series differ from them by at most 2,320 km (0.38″) and 644 km (0.1″),
and native refinement reads both moons from SAT441.

## Limits that remain important

| Area | Limitation / possible improvement |
|---|---|
| Stellar catalogs | Missing or uncertain parallax/radial velocity, catalog epoch transformations, binaries and long extrapolations can dominate numerical reduction errors. Over millennia the catalog errors grow with time (a 1 mas/yr proper-motion error is 15″ after 15,000 years), and real stars do not move in straight lines through the Galaxy. Twelve chart stars have no radial velocity (30 km/s is assumed for their error), and 74 parallaxes disagree with Hipparcos 2007 or Gaia DR3 beyond 3σ (listed in the report, their errors widened to match). The downloadable catalogues carry no errors per star, and those of the binaries' orbits are not included. |
| Earth rotation and civil time | Modelled ΔT, future UT1 and unknown future leap seconds limit event timing/geography. Before about 700 BCE ΔT rests on the tidal parabola alone, and its uncertainty reaches hours by −4000; the settings can shift it by ±1σ or ±2σ to show the effect. Native calculations report rotation uncertainty where IERS data are unavailable. |
| Lunar terrain | The contact tables of solar eclipses and lunar occultations use the terrain; a smooth limb is used until its tiles are there, and the table says so. Near the edge of a path or in a graze the compact Moon's place can move a contact by several seconds: choose JPL Ephemeris. A place just outside the smooth limit gets no terrain result. The lists of events, Saturn's ring contacts and the light of Baily's beads are not corrected. Surface lighting remains bump mapped. |
| Planetary-moon events | Compact orbit errors, adopted radii, atmospheric limbs and grazing geometry affect timing. Mutual moon events, rings covering moons and local-observer parallax are outside the current geocentric event model. |
| Atmospheric refraction | Sky ray-traces a layered atmosphere to 80 km at three wavelengths, with mirages and ducts: from the forecast's vertical profiles where a forecast covers the time (eight azimuth sectors below 4–6°, sea and land), otherwise a standard 6.5 K/km profile from the pressure and temperature settings; faded to zero between −3° and −10°; water vapour ignored. Rise/set times use the same traced atmosphere and air settings over a level horizon, or the sea's edge with its dip on request; twilights use true altitudes, and the almanac the standard air of the height. Real profiles are still only forecasts: near the horizon they can dominate astrometric improvements. |
| Camera overlay | Live main-camera video is reprojected to the sky’s stereographic view. Initial zoom uses an estimated 78° diagonal video field and actual frame/viewport crop. Sensor heading, selected lens, stabilization, crop, optical distortion and uncalibrated lens intrinsics limit registration. Pan aligns the model; pinch zooms both layers. This is a visual aid, not calibrated surveying. |
| Local landscape | Local terrain uses Mapterhorn surfaces and a shared 0.1° skyline traced from the rendered triangles out to a circular 150 km cutoff, with fixed refraction k=0.13. Elevations come from Mapterhorn zoom 14 to 4 km, zoom 12 to 16 km, zoom 10 to 64 km and zoom 9 to 150 km (about 3, 13, 53 and 106 m pixels at 46° N); shading and shadow height grids use 3.9, 15.6, 62.5 and 146 m texels, and the dense meshes 2–7.8, 31, 125 and 586 m cells before simplification. Adaptive triangulation targets 0.005° elevation deviation at sampled grid vertices and preserves normal and water boundaries; this is a simplification criterion, not a bound on absolute skyline error or native DEM accuracy. Supplied eye elevations are not raised to the DEM; the nearest 100 m is omitted and receives a neutral fill up to the mesh's near boundary. Source resolution, quarter-metre decoded height quantisation, rendered mesh spacing, datum seams and finite shadow maps limit the result. Sun/Moon illumination is an approximate clear-sky visual model; no PeakFinder parity or terrain-dependent event-timing accuracy is claimed. |
| Artificial satellites | SGP4/TLE age and orbit quality dominate; brightness and attitude are approximate. Stellar correction accuracy does not describe satellite accuracy. |
| Photometry and appearance | Gaia-derived visual magnitudes/colours, approximate stellar temperatures, cloud patterns and rendered textures are not precision observational predictions. |

## Future work and priorities

Only open items are listed here; completed work follows below.

| Status | Work | Reason to revisit |
|---|---|---|
| Deferred by explicit decision | Barycentric Earth state and relativistic aberration in the compact path | A demonstrated requirement below the present ≈13 mas sampled residual; use existing native refinement first. |
| Candidate | A SIMBAD cross-check of the radial velocities | SIMBAD was down when they were revised (23 December 2026); 121 stars still differ from XHIP by over 10 km/s and three of our errors ([audit](data/stellar-velocity-audit.json)). |
| Assessed, not planned | Errors per star for the downloadable catalogues; errors of the binary orbits | The first would add about 10% to the download and nothing uses them; the second needs uncertainties of all 20 orbits. |
| Candidate | Denser stellar/frame audits, especially near the Sun, poles, high proper motion and date limits | Expand evidence before tightening accuracy claims. |
| Candidate | More precise planetary-moon orbits and event models; moons before 1600 (Saturn 1750, Neptune 1800) or after the Horizons ephemerides end (Neptune 2200, Saturn 2250, Uranus 2400), from a long-term theory | Required event uncertainty is dominated by orbit/limb geometry rather than parent-planet ephemeris; historical views of the moons. |
| Candidate | Terrain-corrected event lists; JPL places by themselves for contacts near path and graze limits | The lists use the smooth limb, and the JPL Ephemeris is still the user's choice. |
| Candidate | Further local-terrain validation, atmospheric inputs and Earth-orientation updates | Actual observing conditions or event geography dominate the error budget. |
| Recurring | Refresh the IERS snapshot monthly: `node tools/refresh-iers.mjs --write` for ΔT, `--static` and a deployment for the hosted copy | `tests/iers-snapshot.mjs` warns when the observations are 60 days old and fails after 120. |

These are options, not scheduled work or promises of an accuracy level.

### Completed in December 2026

- Hosted DE441 records for −13000 to 16999 (5,945 chunks, 2.9 GB; 11,160
  assets in all), published and verified live.
- Models: full IAU 2000A nutation; light deflection by the planets (native
  refinement only); yearly IERS values of ΔT; radial velocities and catalog
  errors of the built-in stars; planetary moons to the ends of the Horizons
  ephemerides; validity limits of the minor bodies; lunar librations far from
  the present; rise and set with the drawn refraction and the horizon's dip;
  lunar terrain in eclipse and occultation contacts, to 1/32°; refraction
  across a photo; events over the local skyline and through the current air;
  constellation figures that follow their stars.
- Independent checks: Mars to Neptune and the major moons against Skyfield;
  photo solutions against astrometry.net; the saved WCS through wcslib;
  far-epoch probes; radial velocities against SB9 and velocity standards;
  refraction in two real photos; minor planets outside their dates in the app.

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
node tests/nutation.mjs
node tests/longterm-positions.mjs
node tests/far-epoch.mjs
node tests/minor-bodies.mjs
node tests/riseset.mjs
node tests/iers-snapshot.mjs
node tests/run.mjs
node tests/astronomy-accuracy.mjs
node tests/precision.mjs
node tests/precision-outer.mjs
node tests/planetary-deflection.mjs
node tests/lunar-contacts.mjs
node tests/precision-moon-events.mjs
node tests/coelum.mjs
node tests/gaia-stars.mjs
node tests/gaia-stars-browser.mjs
node tests/seasons.mjs
node tests/archaeo.mjs
node tests/heliacal.mjs
node tests/star-motion.mjs
node tests/star-uncertainty.mjs
node tests/platesolve.mjs
node tests/platesolve-astrometry.mjs
node tests/avm.mjs
node tests/avm-wcslib.mjs
node tests/precision.mjs --report          # rewrites data/precision-accuracy.json
EXTENDED_URL=https://astrolabium-ephemeris-data.marco-lombardi.workers.dev/v3/ node tests/precision-extended.mjs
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
not a Bortle or SQM calibration. Taken from the place, it follows the Light
Pollution Atlas (a model of the zenith on an average clear night, not a
measurement) and matches the loss in limiting magnitude of Schaefer's (1990)
relation; the drawn sky glow is then fainter than the real one, and the light
domes of towns near the horizon are not placed. Refraction is ray-traced (see the Limits
table). The stellar extinction fast path uses the Rozenberg airmass times the
extinction setting, while colour transmission uses Kasten–Young: the two
airmass models differ slightly near the horizon.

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

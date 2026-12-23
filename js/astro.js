// The Sun, the Moon and the planets: positions, rising and setting, phases
// and sidereal time, after Meeus, "Astronomical Algorithms". The Sun, the
// planets and, far from the present, the Moon come from longterm.js, fitted
// to JPL DE441 for the years −13000 to 17000; the Moon from 1600 to 2400
// from moonseries.js. The positions are turned to the mean ecliptic and
// equinox of the date of the shared frame (precisionframes.js: IAU 2006,
// long-term precession far from J2000), with a short nutation series;
// apparentFrame turns their results to the modern apparent frame. Times are Unix seconds (UT), angles degrees, places
// [latitude, longitude] in degrees, east positive, or [latitude,
// longitude, height] with the height above sea level in metres. The bodies
// are "sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn",
// "uranus" and "neptune"; a star or other object outside the solar
// system, as { ra, dec, pmra, pmdec, plx, rv } (ICRS, epoch J2000: degrees,
// mas/yr with μα cos δ, mas, km/s); a minor planet or a comet, as { orbit:
// { q, e, i, node, peri, tp } } (heliocentric, ecliptic and equinox of
// J2000: au, degrees, the time of perihelion as a Julian day of TT) or as
// { orbits: [[epoch (Julian day), q, e, i, node, peri, tp]…] }, the
// elements of the epoch nearest to the date; or an artificial satellite,
// as { sgp4, epoch } (sgp4.js, the epoch in Unix seconds).

import { SPAN, PLANETS, MOON as MOON_LONGTERM } from "./longterm.js";
import { MOONS, MOON_SPANS } from "./moons.js";
import { MOON } from "./moonseries.js";
import { moonContactGeometry, contactIntervals } from "./moongeometry.js";
import { stellarState } from './starmotion.js';
import { moonSeriesPosition } from "./moonposition.js";
import { sgp4 } from "./sgp4.js";
import { precisionFrame, meanFrame, eclipticPole } from "./precisionframes.js";
import { deltaTShift } from "./deltatshift.js";
import { standardTable, tableAt, horizonElevation } from "./refraction.js";

const RAD = Math.PI / 180;
const sin = (x) => Math.sin(x * RAD), cos = (x) => Math.cos(x * RAD);
const mod360 = (x) => x - 360 * Math.floor(x / 360);

// ---------------------------------------------------------------------
// Time

const jdOf = (t) => t / 86400 + 2440587.5;

// TT − UT in seconds. From −720 to 2010 the cubic splines of Morrison,
// Stephenson, Hohenkerk and Zawilski (2021, Proc. R. Soc. A 477, 20200776,
// Table S15.2020: [first year, last year, a0, a1, a2, a3] for
// a0 + a1 t + a2 t² + a3 t³, t the fraction of the interval), fitted to
// ancient and medieval eclipses, occultations and, since 1962, to
// measurements. From 2010 the IERS values (TT − UT1 = 32.184 s + TAI − UTC
// − (UT1 − UTC)), linear between yearly values, to the last observed day
// and on through the IERS predictions, about a year more. Before −720,
// where no records constrain it, the long-term parabola of Stephenson,
// Morrison and Hohenkerk (2016), the mean slowing of the Earth by the
// tides, reached over 800 years by a cubic matching value and rate (as
// Skyfield). After the last prediction, the same parabola, its rate going
// from that of the last year to that of the parabola in some fifty years
// (over 1975–2026 the last year's rate predicts ΔT three to ten years
// ahead better than that of the last three, five or ten years).
const parabola = (y) => -320 + 32.5 * ((y - 1825) / 100) ** 2;
const parabolaRate = (y) => 65 * (y - 1825) / 1e4;
const DELTA_T_S15 = [
  [-720,-100,20371.848,-9999.586,776.247,409.16], [-100,400,11557.668,-5822.27,1303.151,-503.433], [400,1000,6535.116,-5671.519,-298.291,1085.087], [1000,1150,1650.393,-753.21,184.811,-25.346],
  [1150,1300,1056.647,-459.628,108.771,-24.641], [1300,1500,681.149,-421.345,61.953,-29.414], [1500,1600,292.343,-192.841,-6.572,16.197], [1600,1650,109.127,-78.697,10.505,3.018],
  [1650,1720,43.952,-68.089,38.333,-2.127], [1720,1800,12.068,2.507,41.731,-37.939], [1800,1810,18.367,-3.481,-1.126,1.918], [1810,1820,15.678,0.021,4.629,-3.812],
  [1820,1830,16.516,-2.157,-6.806,3.25], [1830,1840,10.804,-6.018,2.944,-0.096], [1840,1850,7.634,-0.416,2.658,-0.539], [1850,1855,9.338,1.642,0.261,-0.883],
  [1855,1860,10.357,-0.486,-2.389,1.558], [1860,1865,9.04,-0.591,2.284,-2.477], [1865,1870,8.255,-3.456,-5.148,2.72], [1870,1875,2.371,-5.593,3.011,-0.914],
  [1875,1880,-1.126,-2.314,0.269,-0.039], [1880,1885,-3.21,-1.893,0.152,0.563], [1885,1890,-4.388,0.101,1.842,-1.438], [1890,1895,-3.884,-0.531,-2.474,1.871],
  [1895,1900,-5.017,0.134,3.138,-0.232], [1900,1905,-1.977,5.715,2.443,-1.257], [1905,1910,4.923,6.828,-1.329,0.72], [1910,1915,11.142,6.33,0.831,-0.825],
  [1915,1920,17.479,5.518,-1.643,0.262], [1920,1925,21.617,3.02,-0.856,0.008], [1925,1930,23.789,1.333,-0.831,0.127], [1930,1935,24.418,0.052,-0.449,0.142],
  [1935,1940,24.164,-0.419,-0.022,0.702], [1940,1945,24.426,1.645,2.086,-1.106], [1945,1950,27.05,2.499,-1.232,0.614], [1950,1953,28.932,1.127,0.22,-0.277],
  [1953,1956,30.002,0.737,-0.61,0.631], [1956,1959,30.76,1.409,1.282,-0.799], [1959,1962,32.652,1.577,-1.115,0.507], [1962,1965,33.621,0.868,0.406,0.199],
  [1965,1968,35.093,2.275,1.002,-0.414], [1968,1971,37.956,3.035,-0.242,0.202], [1971,1974,40.951,3.157,0.364,-0.229], [1974,1977,44.244,3.199,-0.323,0.172],
  [1977,1980,47.291,3.069,0.193,-0.192], [1980,1983,50.361,2.878,-0.384,0.081], [1983,1986,52.936,2.354,-0.14,-0.165], [1986,1989,54.984,1.577,-0.637,0.448],
  [1989,1992,56.373,1.648,0.708,-0.276], [1992,1995,58.453,2.235,-0.121,0.11], [1995,1998,60.678,2.324,0.21,-0.313], [1998,2001,62.898,1.804,-0.729,0.109],
  [2001,2004,64.083,0.674,-0.402,0.199], [2004,2007,64.553,0.466,0.194,-0.017], [2007,2010,65.197,0.804,0.144,-0.084], [2010,2013,66.061,0.839,-0.109,0.128],
  [2013,2016,66.92,1.007,0.277,-0.095], [2016,2019,68.109,1.277,-0.007,-0.139],
];
// ΔT from IERS Bulletin A (finals2000A.all of 2026-12-23, written by
// tools/refresh-iers.mjs): on 1 January (Julian epochs) from 2011, the last
// observed day (2026-12-17), then the predictions to their end.
const DELTA_T_IERS = [
  [2011, 66.325], [2012, 66.604], [2013, 66.907], [2014, 67.281], [2015, 67.644], [2016, 68.103],
  [2017, 68.592], [2018, 68.968], [2019, 69.22], [2020, 69.361], [2021, 69.36], [2022, 69.294],
  [2023, 69.204], [2024, 69.175], [2025, 69.138], [2026, 69.11], [2026.9582, 69.29], [2027, 69.309],
  [2027.9767, 69.502],
];
const DELTA_T_OBSERVED = 2026.9582;
// from the end of the splines (IERS gives 66.070 s there, 9 ms more)
const S15_END = 2010, PATCH = 800;
const DELTA_T = [[S15_END, s15(S15_END)[0]], ...DELTA_T_IERS];

// the spline and its rate (s a year)
function s15(y) {
  const [y0, y1, a0, a1, a2, a3] = DELTA_T_S15.find((r) => y <= r[1]) ?? DELTA_T_S15.at(-1);
  const h = y1 - y0, t = (y - y0) / h;
  return [a0 + t * (a1 + t * (a2 + t * a3)), (a1 + t * (2 * a2 + 3 * t * a3)) / h];
}

// The modelled ΔT, shifted by the chosen multiple of its uncertainty
// (deltatshift.js; zero unless chosen)
function deltaT(y) {
  const k = deltaTShift();
  return k ? modelDeltaT(y) + k * deltaTError(y) : modelDeltaT(y);
}
function modelDeltaT(y) {
  const first = DELTA_T_S15[0][0], last = DELTA_T.at(-1);
  if (y < first - PATCH) return parabola(y);
  if (y < first) {
    // cubic Hermite from the parabola to the start of the splines
    const x0 = first - PATCH, h = PATCH, t = (y - x0) / h;
    const [p1, m1] = s15(first), p0 = parabola(x0), m0 = parabolaRate(x0) * h;
    return (2 * t ** 3 - 3 * t * t + 1) * p0 + (t ** 3 - 2 * t * t + t) * m0 + (-2 * t ** 3 + 3 * t * t) * p1 + (t ** 3 - t * t) * m1 * h;
  }
  if (y < S15_END) return s15(y)[0];
  if (y >= last[0]) {
    // the rate of the last year, against that of the parabola
    const [y0, d0] = last, tau = 50;
    const dr = d0 - modelDeltaT(y0 - 1) - parabolaRate(y0);
    return d0 + parabola(y) - parabola(y0) + dr * tau * (1 - Math.exp(-(y - y0) / tau));
  }
  const i = DELTA_T.findIndex(([x]) => x > y);
  const [x0, d0] = DELTA_T[i - 1], [x1, d1] = DELTA_T[i];
  return d0 + (d1 - d0) * (y - x0) / (x1 - x0);
}

// The uncertainty of ΔT (s): before the telescope 0.8 s a century² from
// 1820 (Morrison and Stephenson 2004; beyond −720, where no records
// constrain the curve, an extrapolation), 20 s in 1600, 5 s in 1700, 1 s
// in 1800;
// after the last measurement the rate of the Earth's rotation wanders,
// some tenths of a second a year from decade to decade: about 10 s in 25
// years, growing as the years^1.5 (the extrapolation above, tried over
// 1975–2026, missed by 0.43 s RMS after 3 years, 0.99 s after 5 and 2.7 s
// after 10; this gives 0.42, 0.90 and 2.5 s). The year of IERS
// predictions counts as extrapolated.
const DELTA_T_ERR = [[1600, 20], [1700, 5], [1800, 1], [1900, 0.1]];
function deltaTError(y) {
  const n = y - DELTA_T_OBSERVED;
  if (n > 0) return Math.hypot(0.1, 0.08 * n ** 1.5);
  if (y < DELTA_T_ERR[0][0]) return Math.max(20, 0.8 * ((y - 1820) / 100) ** 2);
  const i = DELTA_T_ERR.findIndex(([x]) => x > y);
  if (i < 0) return 0.1;
  const [x0, e0] = DELTA_T_ERR[i - 1], [x1, e1] = DELTA_T_ERR[i];
  return e0 + (e1 - e0) * (y - x0) / (x1 - x0);
}

// Julian centuries of TT since J2000.0
function centuries(t) {
  const jd = jdOf(t);
  return (jd + deltaT(2000 + (jd - 2451545) / 365.25) / 86400 - 2451545) / 36525;
}

// The Unix time (UT) of a TT Julian day: the inverse of centuries(), ΔT
// read at the UT date as there (iterated: ΔT moves days far from now)
function unixOfTT(jd) {
  let ut = jd;
  for (let i = 0; i < 4; i++) ut = jd - deltaT(2000 + (ut - 2451545) / 365.25) / 86400;
  return (ut - 2440587.5) * 86400;
}

// The mean frame of the date (GCRS to the mean equator and equinox, rows,
// and the mean obliquity), for the last few dates: light time and the
// planets' moons ask for several near each other
const meanCache = new Map();
function meanOf(T) {
  let m = meanCache.get(T);
  if (!m) {
    m = meanFrame(T);
    if (meanCache.size > 16) meanCache.delete(meanCache.keys().next().value);
    meanCache.set(T, m);
  }
  return m;
}

// Analytic-theory nutation (the four largest terms) and the mean obliquity
// of the shared frame (degrees). Final apparent coordinates use
// apparentFrame, which undoes this nutation exactly.
function nutation(T) {
  const om = 125.04452 - 1934.136261 * T, ls = 280.4665 + 36000.7698 * T, lm = 218.3165 + 481267.8813 * T;
  const dpsi = (-17.2 * sin(om) - 1.32 * sin(2 * ls) - 0.23 * sin(2 * lm) + 0.21 * sin(2 * om)) / 3600;
  const deps = (9.2 * cos(om) + 0.57 * cos(2 * ls) + 0.1 * cos(2 * lm) - 0.09 * cos(2 * om)) / 3600;
  const eps0 = meanOf(T).obliquity / RAD;
  return { dpsi, eps: eps0 + deps, eps0 };
}

// Compact analytic ephemerides retain their original mean/ecliptic frame.
// Convert their final vectors to the shared IAU 2006/2000A apparent frame.
// Cache by TT century: all objects at a timestamp share the series/matrices.
let frameCentury, frameCache;
export function apparentFrame(T) {
  if (T !== frameCentury) {
    const modern = precisionFrame(2451545 + T * 36525);
    const mean = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => precessVector(v, T));
    const legacy = mean.map((v) => nutateVector(v, T));
    const columns = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(modern.apply);
    const fromLegacy = (v) => modern.apply(legacy.map((col) => dot(col, v)));
    const toLegacy = (v) => {
      const q = modern.inverse(v);
      return [0, 1, 2].map((i) => legacy[0][i] * q[0] + legacy[1][i] * q[1] + legacy[2][i] * q[2]);
    };
    frameCache = { ...modern, columns, fromLegacy, toLegacy, fromMeanLegacy: (v) => modern.apply(mean.map((col) => dot(col, v))) };
    frameCentury = T;
  }
  return frameCache;
}

// ---------------------------------------------------------------------
// The Sun and the planets (longterm.js, in the VSOP87 frame)

const AU = 149597870.7;        // km
const C_AU = 173.1446327;      // the speed of light, au per day

// The dynamical ecliptic and equinox of J2000 of VSOP87 to the equator of
// the GCRS: to FK5 (Bretagnon and Francou), then FK5 to the ICRS (the
// orientation of Hipparcos, as ERFA fk5hip; some 30 mas)
const VSOP_GCRS = (() => {
  const toFK5 = [[1, 0.000000440360, -0.000000190919], [-0.000000479966, 0.917482137087, -0.397776982902], [0, 0.397776982902, 0.917482137087]];
  const as = RAD / 3600, [x, y, z] = [-19.9e-3 * as, -9.1e-3 * as, 22.9e-3 * as];
  const toICRS = [[1, z, -y], [-z, 1, x], [y, -x, 1]];
  return toICRS.map((r) => [0, 1, 2].map((j) => r[0] * toFK5[0][j] + r[1] * toFK5[1][j] + r[2] * toFK5[2][j]));
})();
// A J2000 VSOP87 vector to the mean ecliptic and equinox of the date T
function vsopOfDate(v, T) {
  const g = VSOP_GCRS.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const { matrix: m, obliquity: e } = meanOf(T), q = m.map((r) => r[0] * g[0] + r[1] * g[1] + r[2] * g[2]);
  return [q[0], q[1] * Math.cos(e) + q[2] * Math.sin(e), -q[1] * Math.sin(e) + q[2] * Math.cos(e)];
}

// The Chebyshev polynomials T_k(u) of longterm.js, u = T / SPAN, and their
// derivatives in u, for the last T asked
const CHEB = 34, chebValues = new Float64Array(CHEB), chebSlopes = new Float64Array(CHEB);
let chebAt = NaN;
function chebyshev(T) {
  if (T === chebAt) return;
  const u = Math.max(-1, Math.min(1, T / SPAN));
  let u0 = 1, u1 = 2 * u;  // U_k, for the derivatives k U_(k−1)
  chebValues[0] = 1; chebValues[1] = u; chebSlopes[0] = 0; chebSlopes[1] = 1;
  for (let k = 2; k < CHEB; k++) {
    chebValues[k] = 2 * u * chebValues[k - 1] - chebValues[k - 2];
    chebSlopes[k] = k * u1;
    [u0, u1] = [u1, 2 * u * u1 - u0];
  }
  chebAt = T;
}
// A series of longterm.js at the angle (tau) of its planet's terms: its value
// and rate per millennium (units of 1e-10). The amplitudes of the periodic
// terms change over millennia: they are evaluated at the middle of 16-day
// segments, with their rates, and carried linearly within one (an error
// below 0.001″); the secular part is evaluated exactly.
const SEGMENT = 16 / 36525, amplitudes = new Map();
function segmentAmplitudes(s, seg) {
  let c = amplitudes.get(s);
  if (c !== undefined && c.seg === seg) return c;
  if (c === undefined) {
    const f = [];
    for (let i = 1 + s[0]; i < s.length; i += 2 + 2 * s[i + 1]) f.push(s[i]);
    c = { seg: NaN, tau: 0, f: Float64Array.from(f), v: new Float64Array(4 * f.length) };
    amplitudes.set(s, c);
  }
  // the middle of the segment, kept within the span (where u is clamped)
  const T = Math.max(-SPAN, Math.min(SPAN, seg * SEGMENT)), du = 10 / SPAN;
  chebyshev(T);
  let i = 1 + s[0], j = 0;
  while (i < s.length) {
    const n = s[i + 1];
    i += 2;
    let a = 0, b = 0, da = 0, db = 0;
    for (let k = 0; k < n; k++) {
      a += s[i + k] * chebValues[k]; da += s[i + k] * chebSlopes[k];
      b += s[i + n + k] * chebValues[k]; db += s[i + n + k] * chebSlopes[k];
    }
    i += 2 * n;
    c.v[j++] = a; c.v[j++] = b; c.v[j++] = da * du; c.v[j++] = db * du;
  }
  c.seg = seg; c.tau = T / 10;
  return c;
}
function planetSeries(s, T, rate) {
  const tau = T / 10, c = segmentAmplitudes(s, Math.round(T / SEGMENT)), dt = tau - c.tau, v = c.v, freq = c.f;
  // the secular part, and its rate: T_k(u) and T_k'(u) = k U_(k−1)(u)
  const n = s[0], u = Math.max(-1, Math.min(1, T / SPAN));
  let x = n > 0 ? s[1] : 0, dx = 0;
  if (n > 1) {
    let t0 = 1, t1 = u, u0 = 1, u1 = 2 * u;
    x += s[2] * u;
    dx += s[2];
    for (let k = 2; k < n; k++) {
      const t2 = 2 * u * t1 - t0, w = s[k + 1];
      t0 = t1; t1 = t2;
      x += w * t2;
      dx += w * k * u1;
      const u2 = 2 * u * u1 - u0;
      u0 = u1; u1 = u2;
    }
    dx *= 10 / SPAN;
  }
  for (let m = 0, j = 0; m < freq.length; m++, j += 4) {
    const f = freq[m], a = v[j] + v[j + 2] * dt, b = v[j + 1] + v[j + 3] * dt;
    const cs = Math.cos(f * tau), sn = Math.sin(f * tau);
    x += a * cs + b * sn;
    if (rate) dx += v[j + 2] * cs + v[j + 3] * sn + f * (b * cs - a * sn);
  }
  return [x, dx];
}

// Heliocentric position of a planet (au, rectangular, mean ecliptic and
// equinox of the date, or of frameT); with velocity, also its velocity
// (au per day). longterm.js gives it in the fixed ecliptic of J2000.
export function heliocentric(planet, T, velocity = false, frameT = T) {
  const p = PLANETS[planet], tau = T / 10;
  const [l, dl] = planetSeries(p.lon, T, velocity), [b, db] = planetSeries(p.lat, T, velocity), [r, dr] = planetSeries(p.dist, T, velocity);
  const L = p.mean[0] + p.mean[1] * tau + l * 1e-10, dL = p.mean[1] + dl * 1e-10;
  const B = b * 1e-10, dB = db * 1e-10, R = r * 1e-10, dR = dr * 1e-10;
  const cb = Math.cos(B), sb = Math.sin(B), cl = Math.cos(L), sl = Math.sin(L);
  const pos = vsopOfDate([R * cb * cl, R * cb * sl, R * sb], frameT);
  if (!velocity) return pos;
  // per millennium to per day
  const v = [dR * cb * cl - R * sb * dB * cl - R * cb * sl * dL, dR * cb * sl - R * sb * dB * sl + R * cb * cl * dL, dR * sb + R * cb * dB]
    .map((x) => x / 365250);
  return [pos, vsopOfDate(v, frameT)];
}

// Special display locations retain a reference terrestrial orientation in the
// first three entries; the fourth selects the physical coordinate origin.
export const observerOrigin = (place) => place?.[3] === 'geocentric' || place?.[3] === 'barycentric' ? place[3] : 'topocentric';

// Approximate solar-system barycentre relative to the Sun, in the analytic
// theories' ecliptic of date (au, au/day). Planet/Sun mass ratios; omitted
// minor bodies and the compact theories limit this to a display model.
const PLANET_MASS = { mercury: 1/6023600, venus: 1/408523.71, earth: 1/328900.56, mars: 1/3098708, jupiter: 1/1047.3486, saturn: 1/3497.898, uranus: 1/22902.98, neptune: 1/19412.24 };
let baryTime = NaN, baryState;
export function barycentricObserver(T) {
  if (T === baryTime) return baryState;
  const position = [0,0,0], velocity = [0,0,0];
  let total = 1;
  for (const [body, mass] of Object.entries(PLANET_MASS)) {
    const [p,v] = heliocentric(body,T,true); total += mass;
    for (let i=0;i<3;i++) { position[i] += mass*p[i]; velocity[i] += mass*v[i]; }
  }
  baryTime = T; baryState = [position.map(x=>x/total),velocity.map(x=>x/total)];
  return baryState;
}

// Apparent directions from the approximate barycentre. Recompute light time
// from this origin, rather than translating an Earth-retarded planet ray.
function barycentricEquatorial(body, t) {
  const T = centuries(t), origin = barycentricObserver(T), [E,V] = origin, n = nutation(T);
  let p;
  if (typeof body === 'object' && !body.orbit && !body.orbits && !body.sgp4) p = starEcliptic(body,T,null,origin);
  else {
    const position = (delay) => {
      const epoch = T-delay/36525;
      if (body === 'sun') return [0,0,0];
      if (body === 'moon' || body?.sgp4) {
        const q = body === 'moon' ? moonEcliptic(epoch) : null;
        let v;
        if (q) v = [cos(q.lat)*cos(q.lon-nutation(epoch).dpsi),cos(q.lat)*sin(q.lon-nutation(epoch).dpsi),sin(q.lat)].map(x=>x*q.dist/AU);
        else {
          const a = equatorial(body,t-delay*86400), e = nutation(epoch);
          const x = a.dist*cos(a.dec)*cos(a.ra), y = a.dist*cos(a.dec)*sin(a.ra), z = a.dist*sin(a.dec);
          const b = y*cos(e.eps)+z*sin(e.eps);
          v = [x*cos(e.dpsi)+b*sin(e.dpsi),-x*sin(e.dpsi)+b*cos(e.dpsi),-y*sin(e.eps)+z*cos(e.eps)].map(x=>x/AU);
        }
        return heliocentric('earth',epoch,false,T).map((x,i)=>x+v[i]);
      }
      return typeof body === 'object' ? eclipticOfDate(orbitPosition(orbitOf(body,epoch),2451545+epoch*36525),T) : heliocentric(body,epoch,false,T);
    };
    let g, delay=0;
    for(let i=0;i<3;i++) { g=position(delay).map((x,k)=>x-E[k]); delay=Math.hypot(...g)/C_AU; }
    const dist=Math.hypot(...g), a=g.map((x,k)=>x+dist*V[k]/C_AU);
    p={lon:Math.atan2(a[1],a[0])/RAD+n.dpsi,lat:Math.atan2(a[2],Math.hypot(a[0],a[1]))/RAD,dist:dist*AU};
  }
  const v=apparentFrame(T).fromLegacy([cos(p.lat)*cos(p.lon),cos(p.lat)*sin(p.lon)*cos(n.eps)-sin(p.lat)*sin(n.eps),cos(p.lat)*sin(p.lon)*sin(n.eps)+sin(p.lat)*cos(n.eps)]);
  return {ra:mod360(Math.atan2(v[1],v[0])/RAD),dec:Math.atan2(v[2],Math.hypot(v[0],v[1]))/RAD,dist:p.dist};
}

// The apparent ecliptic longitude and latitude (degrees) and distance (km)
// of the Sun or a planet: the planet where it was when its light left
// (light time), seen from the moving Earth (aberration), with nutation
function planetEcliptic(body, T) {
  const [E, V] = heliocentric("earth", T, true);
  let g = E.map((x) => -x);
  if (body !== "sun") {
    let tau = 0;
    for (let i = 0; i < 3; i++) {
      const P = heliocentric(body, T - tau / 36525, false, T);
      g = P.map((x, k) => x - E[k]);
      tau = Math.hypot(...g) / C_AU;
    }
  }
  const dist = Math.hypot(...g);
  const a = g.map((x, k) => x + dist * V[k] / C_AU);
  const lon = Math.atan2(a[1], a[0]) / RAD, lat = Math.atan2(a[2], Math.hypot(a[0], a[1])) / RAD;
  return { lon: mod360(lon + nutation(T).dpsi), lat, dist: dist * AU };
}

// ---------------------------------------------------------------------
// The Moon: apparent ecliptic longitude and latitude (degrees), distance
// (km)

// The lunar series give the ecliptic and equinox of the date of IAU 1976,
// with the obliquity of IAU 1980, in which they were fitted: their
// longitude (with nutation) and latitude to the mean ecliptic of the date
// of the shared frame. The two differ by 0.1″ in 1600 and 2400, by
// arcseconds by −1000.
function fromLunarFrame(p, T) {
  const m = meanOf(T);
  if (!m.lunar) {
    // lunar ecliptic → IAU 1976 mean equator of date → GCRS → shared mean
    // equator of date → its ecliptic, applied to the axes (columns)
    const e = (23.439291111 - 0.013004167 * T - 1.639e-7 * T * T + 5.036e-7 * T ** 3) * RAD, f = m.obliquity;
    const unitAxes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    m.lunar = unitAxes.map(([x, y, z]) => {
      const w = [x, y * Math.cos(e) - z * Math.sin(e), y * Math.sin(e) + z * Math.cos(e)];
      const g = unitAxes.map((axis) => dot(precess1976(axis, T), w));
      const q = precessVector(g, T);
      return [q[0], q[1] * Math.cos(f) + q[2] * Math.sin(f), -q[1] * Math.sin(f) + q[2] * Math.cos(f)];
    });
  }
  const n = nutation(T).dpsi, l = (p.lon - n) * RAD, b = p.lat * RAD;
  const u = [Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)];
  const v = [0, 1, 2].map((i) => m.lunar[0][i] * u[0] + m.lunar[1][i] * u[1] + m.lunar[2][i] * u[2]);
  return { lon: mod360(Math.atan2(v[1], v[0]) / RAD + n), lat: Math.atan2(v[2], Math.hypot(v[0], v[1])) / RAD, dist: p.dist };
}

// The Moon of moonseries.js (1600 to 2400): its apparent longitude (light
// time, about 0.7″, and nutation), latitude and distance
function moonSeries(T) {
  const deg = (c) => c.reduce((s, a, k) => s + a * T ** k, 0) * RAD;
  const L = deg([218.3164477, 481267.88123421, -0.0015786, 1 / 538841, -1 / 65194000]);
  const D = deg([297.8501921, 445267.1114034, -0.0018819, 1 / 545868, -1 / 113065000]);
  const M = deg([357.5291092, 35999.0502909, -0.0001536, 1 / 24490000]);
  const Mp = deg([134.9633964, 477198.8675055, 0.0087414, 1 / 69699, -1 / 14712000]);
  const F = deg([93.272095, 483202.0175233, -0.0036539, -1 / 3526000, 1 / 863310000]);
  const E = 1 - 0.002516 * T - 0.0000074 * T * T, days = T * 36525;
  const sum = ({ poly, delaunay, fixed, secular }) => {
    let v = poly.reduce((s, a, k) => s + a * T ** k, 0);
    for (let i = 0; i < delaunay.length; i += 6) {
      const d = delaunay[i], m = delaunay[i + 1], mp = delaunay[i + 2], f = delaunay[i + 3], k = i / 3;
      const a = delaunay[i + 4] + T * (secular?.delaunay[k] || 0), b = delaunay[i + 5] + T * (secular?.delaunay[k + 1] || 0);
      const x = d * D + m * M + mp * Mp + f * F;
      v += (m === 0 ? 1 : Math.abs(m) === 1 ? E : E ** Math.abs(m)) * (a * Math.sin(x) + b * Math.cos(x));
    }
    for (let i = 0; i < fixed.length; i += 3) {
      const k = i / 3 * 2, a = fixed[i + 1] + T * (secular?.fixed[k] || 0), b = fixed[i + 2] + T * (secular?.fixed[k + 1] || 0);
      v += a * Math.sin(fixed[i] * days) + b * Math.cos(fixed[i] * days);
    }
    return v;
  };
  const dist = sum(MOON.dist);
  // 13.176° a day, for the time the light takes
  const lon = (L + sum(MOON.lon)) / RAD - 13.176358 / 86400 * dist / 299792.458;
  return { lon: mod360(lon + nutation(T).dpsi), lat: sum(MOON.lat) / RAD, dist };
}

// The Moon of longterm.js far from the present, of moonseries.js from 1600
// to 2400; the two are blended over the years 1597.5–1600.5 and 2399.5–2402.5
// (they differ by about 6″ there; moonseries.js diverges soon after its ends)
function moonEcliptic(T) {
  const w = Math.min(1, Math.max(0, (Math.abs(T) - 3.995) / 0.03)), k = w * w * (3 - 2 * w);
  if (k === 1) return moonLongTerm(T);
  const near = fromLunarFrame(moonSeries(T), T);
  if (k === 0) return near;
  const far = moonLongTerm(T);
  return { lon: mod360(near.lon + k * (((far.lon - near.lon + 540) % 360) - 180)), lat: near.lat + k * (far.lat - near.lat), dist: near.dist + k * (far.dist - near.dist) };
}
// A Moon series of longterm.js (units of 1e-10 rad or 1e-4 km): lunar terms
// begin with four integers (multipliers of D, M, M′, F), planetary terms
// with a frequency (rad per day)
function moonSeries3(s, args, days) {
  let i = 1, x = 0;
  for (let k = 0; k < s[0]; k++, i++) x += s[i] * chebValues[k];
  while (i < s.length) {
    let phase;
    if (Number.isInteger(s[i])) { phase = s[i] * args[0] + s[i + 1] * args[1] + s[i + 2] * args[2] + s[i + 3] * args[3]; i += 4; }
    else { phase = s[i] * days; i += 1; }
    const n = s[i++];
    let a = 0, b = 0;
    for (let k = 0; k < n; k++) { a += s[i + k] * chebValues[k]; b += s[i + n + k] * chebValues[k]; }
    i += 2 * n;
    x += a * Math.cos(phase) + b * Math.sin(phase);
  }
  return x;
}
// The Moon of longterm.js: in the plane of the mean ecliptic of date, from
// the J2000 equinox, turned back to the J2000 ecliptic about their node,
// then to the mean ecliptic of the date; with nutation and the light time,
// as moonSeries
// moonLongTerm's frame (the plane of the mean ecliptic of date, from the
// J2000 equinox) to the mean ecliptic and equinox of date: turned back to
// the J2000 ecliptic about the node of the two, then precessed
function moonFrameToDate(v, T) {
  // the pole of the ecliptic of date in the J2000 ecliptic (VSOP87 axes)
  const e = eclipticPole(T), k = [0, 1, 2].map((i) => VSOP_GCRS[0][i] * e[0] + VSOP_GCRS[1][i] * e[1] + VSOP_GCRS[2][i] * e[2]);
  const s = Math.hypot(k[0], k[1]), c = k[2], n = s > 0 ? [-k[1] / s, k[0] / s, 0] : [1, 0, 0];
  const nv = n[0] * v[0] + n[1] * v[1], cross = [n[1] * v[2], -n[0] * v[2], n[0] * v[1] - n[1] * v[0]];
  return vsopOfDate(v.map((x, i) => x * c + cross[i] * s + n[i] * nv * (1 - c)), T);
}
function moonLongTerm(T) {
  chebyshev(T);
  const deg = (c) => c.reduce((s, a, k) => s + a * T ** k, 0) * RAD;
  const L = deg([218.3164477, 481267.88123421, -0.0015786, 1 / 538841, -1 / 65194000]) - (5028.796195 * T + 1.1054348 * T * T) / 3600 * RAD;
  const args = [deg([297.8501921, 445267.1114034, -0.0018819, 1 / 545868, -1 / 113065000]), deg([357.5291092, 35999.0502909, -0.0001536, 1 / 24490000]),
    deg([134.9633964, 477198.8675055, 0.0087414, 1 / 69699, -1 / 14712000]), deg([93.272095, 483202.0175233, -0.0036539, -1 / 3526000, 1 / 863310000])];
  const days = T * 36525;
  const lon = L + moonSeries3(MOON_LONGTERM.lon, args, days) * 1e-10, lat = moonSeries3(MOON_LONGTERM.lat, args, days) * 1e-10;
  const dist = moonSeries3(MOON_LONGTERM.dist, args, days) * 1e-4;
  const q = moonFrameToDate([Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)], T);
  const longitude = Math.atan2(q[1], q[0]) / RAD - 13.176358 / 86400 * dist / 299792.458;
  return { lon: mod360(longitude + nutation(T).dpsi), lat: Math.atan2(q[2], Math.hypot(q[0], q[1])) / RAD, dist };
}

// The apparent ecliptic longitude and latitude (degrees) and distance (km)
// of a star: moved by its proper motion and radial velocity to the date,
// precessed to the mean equator of the date and turned to its ecliptic,
// seen from the Earth (the annual parallax, where known) as it moves
// (aberration), with solar light deflection and nutation. Without a
// parallax, 1e18 km (about a
// hundred light years), far enough for no parallax from the surface
// Solar monopole deflection for distant sources, before aberration. The
// observer position is heliocentric, in au. Use the ERFA/SOFA angular
// limiter inside the opaque solar disk: finite everywhere and zero on axis.
// See ERFA ldsun/ld and data/precision/ERFA-LICENSE.txt.
export function solarDeflectionState(position) {
  const distance = Math.hypot(...position), limiter = 1e-6 / Math.max(1, distance * distance);
  // Neutral state for astrometric views, which have no local light bending.
  if (distance === 0) return { direction: [0,0,0], strength: 0, limiter: 1, maxShift: 0 };
  const strength = 1.97412574336e-8 / distance;
  return { direction: position.map((x) => x / distance), strength, limiter, maxShift: strength * Math.sqrt(2 / limiter) };
}

// Preserve the input vector's distance scale; its direction is corrected.
export function solarDeflection(v, state) {
  const r = Math.hypot(...v), e = state.direction, pe = (v[0] * e[0] + v[1] * e[1] + v[2] * e[2]) / r;
  const w = state.strength / Math.max(1 + pe, state.limiter);
  return v.map((x, i) => x + w * (r * e[i] - pe * x));
}

function starEcliptic(s, T, observer = null, origin = null) {
  const { vector: p, plx } = stellarState(s, 2451545 + T * 36525);
  const [qx, qy, qz] = precessVector(p, T), eps0 = nutation(T).eps0;
  let g = [qx, qy * cos(eps0) + qz * sin(eps0), -qy * sin(eps0) + qz * cos(eps0)];
  const [earth, V] = origin || heliocentric("earth", T, true);
  let E = earth;
  if (observer) {
    // True equatorial km -> mean ecliptic au, undoing nutation in longitude.
    const [x, y, z] = observer, n = nutation(T);
    const b = y * cos(n.eps) + z * sin(n.eps), c = -y * sin(n.eps) + z * cos(n.eps);
    const offset = [x * cos(n.dpsi) + b * sin(n.dpsi), -x * sin(n.dpsi) + b * cos(n.dpsi), c];
    E = earth.map((v, i) => v + offset[i] / AU);
  }
  // Scale the propagated vector by the catalog distance; normalizing it
  // here would discard the distance change from space motion.
  const d = plx > 0 ? 206264806 / plx : 0;
  if (d) g = g.map((x, k) => x * d - (origin ? 0 : E[k]));
  const r = Math.hypot(...g);
  // The barycentric display uses astrometric stellar directions. Applying
  // observer-side solar deflection near/inside the Sun produces spurious
  // multi-year wiggles as the Sun moves around the barycentre.
  const natural = origin ? g : solarDeflection(g, solarDeflectionState(E));
  const a = natural.map((x, k) => x + (origin ? 0 : r * V[k] / C_AU));
  const lon = Math.atan2(a[1], a[0]) / RAD, lat = Math.atan2(a[2], Math.hypot(a[0], a[1])) / RAD;
  return { lon: mod360(lon + nutation(T).dpsi), lat, dist: d ? r * AU : 1e18 };
}

// The root of f(x) = M, f growing on [−b, b] (Kepler's equation): Newton's
// method, kept within the bracket (near-parabolic orbits), starting from
// the cube root that holds near 0 for e near 1
function kepler(f, df, M, b) {
  let lo = -b, hi = b, x = Math.max(lo, Math.min(hi, Math.sign(M) * Math.min(Math.abs(M), Math.cbrt(6 * Math.abs(M)))));
  for (let k = 0; k < 100; k++) {
    const v = f(x) - M;
    if (v > 0) hi = x; else lo = x;
    let next = x - v / df(x);
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    const done = Math.abs(next - x) <= 1e-15 * Math.max(1, Math.abs(x));
    x = next;
    if (done) break;
  }
  return x;
}

// Minor planets and comets: the heliocentric position (au, ecliptic and
// equinox of J2000) on a fixed orbit (two bodies), at the Julian day jd of
// TT; elliptic, parabolic or hyperbolic
const GAUSS = 0.01720209895;
function orbitPosition(o, jd) {
  const { q, e } = o, dt = jd - o.tp;
  let x, y;
  if (Math.abs(e - 1) < 1e-6) {
    // Barker's equation
    const W = 3 * GAUSS / Math.SQRT2 / q ** 1.5 * dt;
    const Y = Math.cbrt(W / 2 + Math.sqrt(W * W / 4 + 1)), s = Y - 1 / Y;
    x = q * (1 - s * s);
    y = 2 * q * s;
  } else {
    const a = q / Math.abs(1 - e), M = GAUSS / a ** 1.5 * dt;
    if (e < 1) {
      const E = kepler((E) => E - e * Math.sin(E), (E) => 1 - e * Math.cos(E), M - 2 * Math.PI * Math.round(M / (2 * Math.PI)), Math.PI);
      x = a * (Math.cos(E) - e);
      y = a * Math.sqrt(1 - e * e) * Math.sin(E);
    } else {
      const H = kepler((H) => e * Math.sinh(H) - H, (H) => e * Math.cosh(H) - 1, M, Math.asinh(Math.abs(M) / e) + 1);
      x = a * (e - Math.cosh(H));
      y = a * Math.sqrt(e * e - 1) * Math.sinh(H);
    }
  }
  // from the plane of the orbit to the ecliptic
  const cw = cos(o.peri), sw = sin(o.peri), cn = cos(o.node), sn = sin(o.node), ci = cos(o.i), si = sin(o.i);
  const xp = x * cw - y * sw, yp = x * sw + y * cw;
  return [xp * cn - yp * ci * sn, xp * sn + yp * ci * cn, yp * si];
}

// from the ecliptic of J2000 to the ecliptic of the date
function eclipticOfDate([x, y, z], T) {
  const e0 = 23.4392911;
  const v = precessVector([x, y * cos(e0) - z * sin(e0), y * sin(e0) + z * cos(e0)], T);
  const eps = nutation(T).eps0;
  return [v[0], v[1] * cos(eps) + v[2] * sin(eps), -v[1] * sin(eps) + v[2] * cos(eps)];
}

// The apparent ecliptic longitude and latitude (degrees) and distance (km)
// of a minor planet or a comet, as for the planets: light time, aberration,
// nutation
function orbitEcliptic(o, T) {
  const [E, V] = heliocentric("earth", T, true);
  const jd = 2451545 + T * 36525;
  let g, tau = 0;
  for (let k = 0; k < 3; k++) {
    const P = eclipticOfDate(orbitPosition(o, jd - tau), T);
    g = P.map((x, i) => x - E[i]);
    tau = Math.hypot(...g) / C_AU;
  }
  const dist = Math.hypot(...g), a = g.map((x, k) => x + dist * V[k] / C_AU);
  const lon = Math.atan2(a[1], a[0]) / RAD, lat = Math.atan2(a[2], Math.hypot(a[0], a[1])) / RAD;
  return { lon: mod360(lon + nutation(T).dpsi), lat, dist: dist * AU };
}

// ---------------------------------------------------------------------
// Coordinates

// Greenwich mean sidereal time (degrees) at the Unix time t (UT)
function gmst(t) {
  const d = jdOf(t) - 2451545, T = d / 36525;
  return mod360(280.46061837 + 360.98564736629 * d + 0.000387933 * T * T - T ** 3 / 38710000);
}

// Apparent geocentric ecliptic longitude and latitude (degrees) and
// distance (km) of a body
const ecliptic = (body, T) => (typeof body === "object" ? (body.orbits || body.orbit ? orbitEcliptic(orbitOf(body, T), T) : starEcliptic(body, T))
  : body === "moon" ? moonEcliptic(T) : planetEcliptic(body, T));

// the orbit of a minor planet or comet at T: of the epoch nearest to it
function orbitOf(body, T) {
  if (body.orbit) return body.orbit;
  const jd = 2451545 + T * 36525;
  let best = body.orbits[0];
  for (const o of body.orbits) if (Math.abs(o[0] - jd) < Math.abs(best[0] - jd)) best = o;
  const [, q, e, i, node, peri, tp] = best;
  return { q, e, i, node, peri, tp };
}
// the years from the date to the nearest epoch of the orbits
const orbitAge = (body, t) => Math.min(...body.orbits.map((o) => Math.abs(o[0] - jdOf(t)))) / 365.25;
// How far a fixed orbit holds. Heliocentric osculating elements leave the
// true path as the planets pull the body and the Sun (Jupiter's pull on the
// Sun alone moves it 145″ a², at 1 au, in a years). Against JPL Horizons
// (21 minor planets of the main belt, near the Earth and beyond Neptune,
// and 11 comets, from 3 months to 400 years from the epoch of their
// elements), the error of the position is, at two dates in three, within
// 5″ + 200″ a² at 1 au up to ten years and 2000″ a beyond (comets beyond
// 30 years: two to five times that): orbitDrift (km), a from the nearest
// epoch. orbitRange: 0 within a year of the epochs (arcminutes at most);
// 1 beyond, approximate; 2 not shown, beyond the dates of orbitLimits
// (Julian days), where that error passes 2° seen from where the body comes
// nearest the Earth (its perihelion distance less 1 au, at least 1 au):
// 6 to 8 years from the epochs within the main belt, a century or more
// beyond Neptune.
// orbitYears: the years of the epochs, as "2016–2040".
const orbitDrift = (body, t) => { const a = orbitAge(body, t); return (5 + Math.min(200 * a * a, 2000 * a)) / 206265 * AU; };
function orbitLimits(body) {
  const q = Math.min(...body.orbits.map((o) => o[1])), e = 2 * 3600 * Math.max(q - 1, 1) - 5;
  const years = e <= 20000 ? Math.sqrt(e / 200) : e / 2000, jds = body.orbits.map((o) => o[0]);
  return [Math.min(...jds) - years * 365.25, Math.max(...jds) + years * 365.25];
}
function orbitRange(body, t) {
  if (!body.orbits) return 0;
  const [a, b] = orbitLimits(body), jd = jdOf(t);
  return !(jd >= a && jd <= b) ? 2 : orbitAge(body, t) > 1 ? 1 : 0;
}
const orbitYears = (body) => [...new Set([Math.min, Math.max].map((f) => f(...body.orbits.map((o) => o[0]))).map((jd) => new Date((jd - 2440587.5) * 86400000).getUTCFullYear()))].join("–");

// An artificial satellite: its geocentric position (TEME, km) at the time
// t, or null when SGP4 no longer holds
const satellitePosition = (body, t) => sgp4(body.sgp4, (t - body.epoch) / 60);

// Right ascension and declination (degrees) of a body, its distance (km):
// apparent, geocentric by default. The internal observer offset (true
// equatorial km) reduces stars from a local place before diurnal aberration.
function equatorial(body, t, ephemeris = null, observer = null) {
  if (ephemeris) { const p = ephemeris.equatorial(body, t); if (p) return p; }
  const T = centuries(t);
  if (body.sgp4) {
    // TEME: the true equator, from the mean equinox (the equation of the
    // equinoxes); NaN once SGP4 fails
    const p = satellitePosition(body, t);
    if (!p) return { ra: NaN, dec: NaN, dist: NaN };
    return { ra: mod360(Math.atan2(p[1], p[0]) / RAD + siderealTime(t, 0) - gmst(t)), dec: Math.atan2(p[2], Math.hypot(p[0], p[1])) / RAD, dist: Math.hypot(...p) };
  }
  const frame = apparentFrame(T);
  const p = observer ? starEcliptic(body, T, frame.toLegacy(observer)) : ecliptic(body, T);
  const eps = nutation(T).eps;
  const v = frame.fromLegacy([cos(p.lat) * cos(p.lon), cos(p.lat) * sin(p.lon) * cos(eps) - sin(p.lat) * sin(eps), cos(p.lat) * sin(p.lon) * sin(eps) + sin(p.lat) * cos(eps)]);
  return { ra: mod360(Math.atan2(v[1], v[0]) / RAD), dec: Math.atan2(v[2], Math.hypot(v[0], v[1])) / RAD, dist: p.dist };
}

// Public ecliptic coordinates share the equinox of apparent RA/Dec. The
// internal ecliptic(body, T) retains the analytic theories' original frame.
export function apparentEcliptic(body, t, place = null) {
  const p = place ? topocentric(body, t, place) : equatorial(body, t);
  const f = apparentFrame(centuries(t)), eps = (f.eps + f.deps) / RAD;
  const x = cos(p.dec) * cos(p.ra), y = cos(p.dec) * sin(p.ra) * cos(eps) + sin(p.dec) * sin(eps);
  const z = -cos(p.dec) * sin(p.ra) * sin(eps) + sin(p.dec) * cos(eps);
  return { lon: mod360(Math.atan2(y, x) / RAD), lat: Math.atan2(z, Math.hypot(x, y)) / RAD, dist: p.dist };
}

// WGS 84 observer position (km) and rotational velocity / c in the true
// equator/equinox of date. Height is treated as ellipsoidal, as elsewhere.
export function surfaceObserver(t, place) {
  if (observerOrigin(place) !== 'topocentric') return { position: [0,0,0], beta: [0,0,0] };
  const [lat, lon, h = 0] = place;
  const lst = siderealTime(t, lon), u = Math.atan(0.99664719 * Math.tan(lat * RAD));
  const rc = 6378.137 * Math.cos(u) + h / 1000 * cos(lat), rs = 6378.137 * 0.99664719 * Math.sin(u) + h / 1000 * sin(lat);
  const position = [rc * cos(lst), rc * sin(lst), rs], spin = 7.29211514670698e-5 / 299792.458;
  return { position, beta: [-position[1] * spin, position[0] * spin, 0] };
}

// Local apparent position: translate to the observer, then include the
// observer's rotational velocity (diurnal aberration). Precision providers
// already include both effects and return before this compact reduction.
function topocentric(body, t, place, ephemeris = null) {
  if (ephemeris) { const p = ephemeris.topocentric(body, t, place); if (p) return p; }
  if (observerOrigin(place) === 'geocentric') return equatorial(body,t);
  if (observerOrigin(place) === 'barycentric') return barycentricEquatorial(body,t);
  const obs = surfaceObserver(t, place), stellar = typeof body === 'object' && !body.orbit && !body.orbits && !body.sgp4;
  // Stellar deflection uses the local Sun-observer ray; parallax is already
  // included by that reduction. Other bodies retain their own models.
  const { ra, dec, dist } = equatorial(body, t, null, stellar ? obs.position : null);
  const g = unit(ra, dec).map((x, k) => dist * x - (stellar ? 0 : obs.position[k])), r = Math.hypot(...g);
  // SGP4 coordinates are geometric and retain their existing convention.
  const a = body.sgp4 ? g : g.map((x, k) => x + r * obs.beta[k]);
  return { ra: mod360(Math.atan2(a[1], a[0]) / RAD), dec: Math.atan2(a[2], Math.hypot(a[0], a[1])) / RAD, dist: r };
}

// The hour angle of a body (degrees, −180 to 180), zero on the meridian
function hourAngle(body, t, lon) {
  return mod360(siderealTime(t, lon) - equatorial(body, t).ra + 180) - 180;
}

// Altitude and azimuth (from north, through east) of a body seen from a
// place, with its parallax. Without refraction.
function horizontal(body, t, place, ephemeris = null) {
  const { ra, dec, dist } = topocentric(body, t, place, ephemeris);
  const lat = place[0], H = (ephemeris ? ephemeris.siderealTime(t, place[1]) : siderealTime(t, place[1])) - ra;
  const alt = Math.asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(H)) / RAD;
  const az = mod360(Math.atan2(-cos(dec) * sin(H), sin(dec) * cos(lat) - cos(dec) * sin(lat) * cos(H)) / RAD);
  return { alt, az, dist };
}

// ---------------------------------------------------------------------
// Events

// The first time after t when f crosses zero upwards (rising) or
// downwards, within two days, or null
function crossing(f, t, rising, span = 2 * 86400, step = 600) {
  let a = t, fa = f(a);
  for (let k = 1; k <= span / step; k++) {
    const b = t + k * step;
    const fb = f(b);
    if (rising ? fa < 0 && fb >= 0 : fa > 0 && fb <= 0) {
      let lo = a, hi = b;
      for (let i = 0; i < 60 && hi - lo > 0.05; i++) {
        const m = (lo + hi) / 2;
        if ((f(m) < 0) === rising) lo = m;
        else hi = m;
      }
      return (lo + hi) / 2;
    }
    a = b;
    fa = fb;
  }
  return null;
}

// The refraction at a level horizon (degrees), as the sky is drawn: traced
// through a standard atmosphere (refraction.js) from the air settings, by
// default 10 °C and the pressure of the height h (m): 34.3′ at sea level,
// 23.1′ at 3000 m
const horizonRefraction = (h = 0, settings = null) => -horizonElevation(standardTable(h || 0, settings)) / RAD;

// The true altitude (degrees) of a point seen on the horizon, for an eye
// at height (m above sea level), through the air of a refraction table:
// horizon is the horizon's apparent altitude (degrees; 0, level, as the
// ground of the drawn sky), or a function of the azimuth (a skyline), or
// "sea", the sea's edge under the eye, or { below } a level plain that
// many metres under it (both lower than level by their dip)
function horizonAltitude(table, horizon, az, height) {
  const below = horizon === "sea" ? height : horizon?.below;
  if (below != null) return horizonElevation(table, 0, below) / RAD;
  return horizonElevation(table, (typeof horizon === "function" ? horizon(az) : horizon ?? 0) * RAD) / RAD;
}

// The first time after t (within span) when f crosses zero upwards
// (rising) or downwards, or null: crossing's steps, and where f turns
// between steps within 1° of zero without changing sign (a Sun or Moon
// grazing the horizon near the poles), its turning point, by golden
// sections, so that a rising and a setting minutes apart are not missed
function grazingCrossing(f, t, rising, span, step) {
  const root = (lo, hi) => {
    for (let i = 0; i < 60 && hi - lo > 0.05; i++) {
      const m = (lo + hi) / 2;
      if ((f(m) < 0) === rising) lo = m; else hi = m;
    }
    return (lo + hi) / 2;
  };
  let x0 = t - step, f0 = f(x0), x1 = t, f1 = f(t);
  for (let k = 1; k <= span / step; k++) {
    const x2 = t + k * step, f2 = f(x2);
    if (rising ? f1 < 0 && f2 >= 0 : f1 > 0 && f2 <= 0) return root(x1, x2);
    const top = f1 > f0 && f1 > f2, bottom = f1 < f0 && f1 < f2;
    if ((top && f1 < 0 || bottom && f1 > 0) && Math.abs(f1) < 1) {
      let a = x0, b = x2;
      for (let i = 0; i < 40; i++) {
        const m1 = b - 0.618 * (b - a), m2 = a + 0.618 * (b - a);
        if ((f(m1) < f(m2)) === top) a = m1; else b = m2;
      }
      const m = (a + b) / 2, fm = f(m);
      if (top ? fm >= 0 : fm <= 0) {
        // up then down above zero (rising, then setting), or the reverse
        const e = top === rising ? root(x0, m) : root(m, x2);
        if (e > t) return e;
      }
    }
    x0 = x1; f0 = f1; x1 = x2; f1 = f2;
  }
  return null;
}

// Rising or setting: the top of the Sun and the Moon, the center of the
// planets, stars and satellites, on the horizon, seen through the air as
// the sky is drawn (refraction.js). The place's height (m) is above sea
// level: it sets the eye in the atmosphere; the horizon is level unless
// air.horizon says otherwise (horizonAltitude: "sea" adds the dip of the
// sea's edge). air.settings: the temperature (°C) and pressure (hPa) at
// the eye; with air.forecast, the forecast's air while the sky uses one
// (refraction.js tableAt), at the event's time and azimuth. With h0, when
// the center is at that true altitude (degrees: twilights), without
// refraction.
function riseSet(body, t, place, rising, h0 = null, air = null) {
  const limb = (h) => body === "sun" ? 0.2666 : body === "moon" ? Math.asin(RADIUS.moon / h.dist) / RAD : 0;
  // satellites pass in minutes: steps of 20 s
  const span = 2 * 86400, step = body.sgp4 ? 20 : 600;
  let f;
  const solve = (from, span, step, target) => grazingCrossing(f = (x) => { const h = horizontal(body, x, place); return h.alt - target(h); }, from, rising, span, step);
  let e;
  if (h0 !== null) e = solve(t, span, step, () => h0);
  else {
    const H = place[2] || 0, settings = air?.settings ?? null, horizon = air?.horizon ?? 0;
    const target = (table) => {
      const fixed = typeof horizon === "function" ? null : horizonAltitude(table, horizon, 0, H);
      return (h) => (fixed ?? horizonAltitude(table, horizon, h.az, H)) - limb(h);
    };
    let table = standardTable(H, settings);
    e = solve(t, span, step, target(table));
    // the forecast's air at the event, then again at the new time
    for (let k = 0; air?.forecast && e !== null && k < 2; k++) {
      const next = tableAt(H, settings, horizontal(body, e, place).az, e * 1000);
      if (next === table) break;
      table = next;
      const from = Math.max(t, e - 1800), again = solve(from, e + 1800 - from, Math.min(step, 60), target(table));
      if (again === null) break;
      e = again;
    }
  }
  if (e === null) return null;
  // how fast the altitude changes, for the uncertainty
  return { t: e, rate: Math.abs(f(e + 30) - f(e - 30)) / 60 };
}

// The passes of a satellite over a place from t, for the days given: its
// rising, highest point and setting (time, altitude, azimuth), and whether
// it can be seen, sunlit (outside the Earth's shadow, taken as a cylinder)
// with the Sun 6° or more below the horizon. A pass under way at t counts
function satellitePasses(body, t, place, days) {
  const passes = [], end = t + days * 86400;
  const alt = (x) => horizontal(body, x, place).alt, r = horizonRefraction(place[2]);
  let x = t;
  // under way: from its rising, up to 20 minutes before
  if (alt(t) > -r) {
    const back = crossing((y) => alt(t - y) + r, 0, false, 1200, 10);
    x = back === null ? t : t - back - 1;
  }
  while (x < end && passes.length < 30) {
    const rise = riseSet(body, x, place, true);
    if (!rise || rise.t > end) break;
    const set = riseSet(body, rise.t + 1, place, false);
    if (!set) break;
    // the highest point, by golden sections
    let a = rise.t, b = set.t;
    for (let k = 0; k < 40; k++) {
      const m1 = b - 0.618 * (b - a), m2 = a + 0.618 * (b - a);
      if (alt(m1) < alt(m2)) a = m1; else b = m2;
    }
    const top = (a + b) / 2;
    let visible = false;
    for (let y = rise.t; y <= set.t && !visible; y += 10) {
      const p = satellitePosition(body, y), sun = equatorial("sun", y);
      const sv = [cos(sun.dec) * cos(sun.ra), cos(sun.dec) * sin(sun.ra), sin(sun.dec)];
      const along = p[0] * sv[0] + p[1] * sv[1] + p[2] * sv[2];
      const lit = along > 0 || Math.hypot(...p.map((v, k) => v - along * sv[k])) > 6378.137;
      visible = lit && horizontal("sun", y, place).alt < -6;
    }
    const at = (y) => { const h = horizontal(body, y, place); return { t: y, alt: h.alt, az: h.az }; };
    passes.push({ rise: { ...at(rise.t), rate: rise.rate }, max: at(top), set: { ...at(set.t), rate: set.rate }, visible });
    x = set.t + 60;
  }
  return passes;
}

// The next passage of a body on the meridian of a longitude after t
// (upper transit), or null
const transit = (body, t, lon) => crossing((x) => hourAngle(body, x, lon), t, true);

// The elongation of the Moon from the Sun in longitude (degrees)
function elongation(t) {
  const T = centuries(t);
  return mod360(moonEcliptic(T).lon - planetEcliptic("sun", T).lon);
}

// The next time after t at which the elongation is target (0 new moon,
// 90 first quarter, 180 full moon, 270 last quarter)
function nextPhase(t, target) {
  const rate = 360 / 29.530589 / 86400;   // degrees per second, on average
  let x = t + (360 - mod360(elongation(t) - target)) / rate;
  for (let i = 0; i < 30; i++) {
    const d = mod360(elongation(x) - target + 180) - 180;
    x -= d / rate;
    if (Math.abs(d) < 1e-7) break;
  }
  return x < t ? nextPhase(t + 86400, target) : x;
}

// Illuminated fraction of the Moon's disk, and its age (days since the
// last new moon)
function moonPhase(t) {
  let n = nextPhase(t - 31 * 86400, 0);
  for (let k = nextPhase(n + 86400, 0); k <= t; k = nextPhase(n + 86400, 0)) n = k;
  return { fraction: (1 + cos(aspect("moon", t).phase)) / 2, age: (t - n) / 86400 };
}

// ---------------------------------------------------------------------
// Aspect and brightness

// The geometry of a body: its distances from the Sun (r) and from the
// Earth (delta), and the Earth's from the Sun (R), in km; the phase angle
// (Sun–body–Earth) and the elongation (Sun–Earth–body, positive east of the
// Sun), in degrees
function aspect(body, t, place = null) {
  if (observerOrigin(place) === 'barycentric') {
    const s = apparentEcliptic('sun',t,place), p = body === 'sun' ? s : apparentEcliptic(body,t,place);
    const c = Math.max(-1,Math.min(1,sin(s.lat)*sin(p.lat)+cos(s.lat)*cos(p.lat)*cos(p.lon-s.lon)));
    const E = Math.acos(c)/RAD, R=s.dist, D=p.dist;
    return {r:body==='sun'?0:Math.sqrt(R*R+D*D-2*R*D*c),delta:D,R,phase:body==='sun'?0:Math.atan2(R*sin(E),D-R*cos(E))/RAD,elong:mod360(p.lon-s.lon)<180?E:-E};
  }
  const T = centuries(t);
  const s = ecliptic("sun", T);
  if (body === "sun") return { r: 0, delta: s.dist, R: s.dist, phase: 0, elong: 0 };
  const p = ecliptic(body, T), R = s.dist, D = p.dist;
  const c = Math.max(-1, Math.min(1, sin(s.lat) * sin(p.lat) + cos(s.lat) * cos(p.lat) * cos(p.lon - s.lon)));
  const E = Math.acos(c) / RAD;
  return {
    r: Math.sqrt(R * R + D * D - 2 * R * D * c), delta: D, R,
    phase: Math.atan2(R * sin(E), D - R * cos(E)) / RAD,
    elong: mod360(p.lon - s.lon) < 180 ? E : -E,
  };
}

// The next local maximum of angular distance from the Sun, geocentric.
// Daily samples bracket the maximum; refine the smooth angular distance
// rather than its signed form, which jumps at conjunction/opposition.
function greatestElongation(body, t, years = 3) {
  const day = 86400, end = t + years * 31557600;
  const angle = (u) => Math.abs(aspect(body, u).elong);
  let x = t, before = angle(x - day), current = angle(x);
  while (x <= end) {
    const after = angle(x + day);
    if (current > before && current > after) {
      const at = least((u) => -angle(u), x, day);
      if (at > t && at <= end) return { t: at, elong: aspect(body, at).elong };
    }
    before = current;
    current = after;
    x += day;
  }
  return null;
}

// Equatorial radii (km, IAU 2015) and north poles (right ascension and
// declination of J2000, degrees) of the bodies
const RADIUS = { sun: 695700, moon: 1737.4, mercury: 2440.53, venus: 6051.8, mars: 3396.19, jupiter: 71492, saturn: 60268, uranus: 25559, neptune: 24764 };
const POLE = { saturn: [40.589, 83.537], uranus: [257.311, -15.175] };

// The latitudes (degrees) of the points of a planet below the Earth and
// below the Sun: for Saturn, the tilts of its rings. The pole is carried
// to the true equator of date, the frame of equatorial(); left at J2000 it
// tilted the rings by 15° in −568.
function subLatitudes(body, t) {
  const [a0, d0] = POLE[body];
  const vec = ({ ra, dec, dist }) => [dist * cos(dec) * cos(ra), dist * cos(dec) * sin(ra), dist * sin(dec)];
  const p = vec(equatorial(body, t)), s = vec(equatorial("sun", t)), n = apparentFrame(centuries(t)).apply([cos(d0) * cos(a0), cos(d0) * sin(a0), sin(d0)]);
  const lat = (v) => -Math.asin(v.reduce((x, y, i) => x + y * n[i], 0) / Math.hypot(...v)) / RAD;
  return [lat(p), lat(p.map((x, i) => x - s[i]))];
}

// Visual magnitude: the Sun, the Moon (Allen), and the planets of Mallama
// and Hilton (2018), as in the Astronomical Almanac; Saturn with its rings
function magnitude(body, t, place = null) {
  const { r, delta, phase: a } = aspect(body, t, place);
  const d = 5 * Math.log10(r / AU * delta / AU);
  // comets: total magnitude M1 + 5 log Δ + K log r; minor planets: the H, G
  // system (Bowell et al. 1989)
  if (typeof body === "object") {
    if (body.M1 !== undefined) return body.M1 + 5 * Math.log10(delta / AU) + body.K * Math.log10(r / AU);
    const ta = Math.tan(a * RAD / 2);
    const phi1 = Math.exp(-3.33 * ta ** 0.63), phi2 = Math.exp(-1.87 * ta ** 1.22);
    return body.H + d - 2.5 * Math.log10((1 - body.G) * phi1 + body.G * phi2);
  }
  const poly = (cs) => cs.reduce((s, c, k) => s + c * a ** k, 0);
  switch (body) {
    case "sun": return -26.74 + 5 * Math.log10(delta / AU);
    case "moon": return 0.23 + d + 0.026 * a + 4e-9 * a ** 4;
    case "mercury": return d + poly([-0.613, 6.328e-2, -1.6336e-3, 3.3644e-5, -3.4265e-7, 1.6893e-9, -3.0334e-12]);
    case "venus": return d + (a <= 163.7 ? poly([-4.384, -1.044e-3, 3.687e-4, -2.814e-6, 8.938e-9]) : poly([236.05828, -2.81914, 8.39034e-3]));
    case "mars": return d + (a <= 50 ? poly([-1.601, 2.267e-2, -1.302e-4]) : poly([-0.367, -2.573e-2, 3.445e-4]));
    case "jupiter": {
      if (a <= 12) return d + poly([-9.395, -3.7e-4, 6.16e-4]);
      const x = a / 180;
      return d - 9.428 - 2.5 * Math.log10(1 - 1.507 * x - 0.363 * x ** 2 - 0.062 * x ** 3 + 2.809 * x ** 4 - 1.876 * x ** 5);
    }
    case "saturn": {
      // the tilt of the rings, between the Earth's and the Sun's
      const [e, h] = subLatitudes("saturn", t), b = Math.sqrt(Math.abs(sin(e) * sin(h)));
      return d - 8.914 - 1.825 * b + 0.026 * a - 0.378 * b * Math.exp(-2.25 * a);
    }
    case "uranus": {
      const [e, h] = subLatitudes("uranus", t);
      return d - 7.11 - 8.4e-4 * Math.abs(e + h) / 2 + 6.587e-3 * a + 1.045e-4 * a * a;
    }
    case "neptune": {
      // brighter by 0.11 from 1980 to 2000
      const y = 1970 + t / 31557600;
      return d + (y < 1980 ? -6.89 : y > 2000 ? -7 : -6.89 - 0.11 * (y - 1980) / 20) + 7.944e-3 * a + 9.617e-5 * a * a;
    }
  }
  return NaN;
}

// The apparent equatorial diameter (degrees), seen from the center of the
// Earth or from a place
function diameter(body, t, place) {
  const D = place ? topocentric(body, t, place).dist : equatorial(body, t).dist;
  return 2 * Math.asin(RADIUS[body] / D) / RAD;
}

// ---------------------------------------------------------------------
// The moons of the planets (moons.js)

// A vector of the GCRS (J2000) to the mean equator and equinox of the date
// of the shared frame, T in Julian centuries
export function precessVector([x, y, z], T) {
  const m = meanOf(T).matrix;
  return m.map((r) => r[0] * x + r[1] * y + r[2] * z);
}

// The same with the precession of IAU 1976 (Meeus 21.2), in which the
// lunar series of moonseries.js was fitted (tools/moon.mjs)
function precess1976([x, y, z], T) {
  const as = RAD / 3600;
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T ** 3) * as;
  const zz = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T ** 3) * as;
  const th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T ** 3) * as;
  const x1 = x * Math.cos(zeta) - y * Math.sin(zeta), y1 = x * Math.sin(zeta) + y * Math.cos(zeta);
  const x2 = x1 * Math.cos(th) - z * Math.sin(th), z2 = x1 * Math.sin(th) + z * Math.cos(th);
  return [x2 * Math.cos(zz) - y1 * Math.sin(zz), x2 * Math.sin(zz) + y1 * Math.cos(zz), z2];
}

// Legacy mean equator of date to its original nutated equator. Used only
// to construct the conversion from analytic-theory coordinates.
function nutateVector([x, y, z], T) {
  const { eps0, eps, dpsi } = nutation(T);
  const a = y * cos(eps0) + z * sin(eps0), b = -y * sin(eps0) + z * cos(eps0);
  const qx = x * cos(dpsi) - a * sin(dpsi), qy = x * sin(dpsi) + a * cos(dpsi);
  return [qx, qy * cos(eps) - b * sin(eps), qy * sin(eps) + b * cos(eps)];
}

// Satellite vectors and poles use the same modern apparent frame as their
// parent positions; their analytic inputs remain mean coordinates of date.
function trueVector(v, T) { return apparentFrame(T).fromMeanLegacy(v); }

const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const unit = (a, d) => [cos(d) * cos(a), cos(d) * sin(a), sin(d)];

// Flattening of the planets with moons
const FLATTENING = { mars: 0.00589, jupiter: 0.06487, saturn: 0.09796, uranus: 0.02293, neptune: 0.01708 };

// A planet with moons at the time t: the direction to it (u), east and
// north on the sky there, the sunlight (l, from the Sun), its pole (of the
// date), its distance (km) and the time of its moons (days of TT from
// J2000, when their light left)
function system(planet, t, place = null) {
  const sys = MOONS[planet], T = centuries(t);
  const P = place ? topocentric(planet,t,place) : equatorial(planet,t), S = place ? topocentric("sun",t,place) : equatorial("sun",t);
  const zAxis = unit(sys.pole[0], sys.pole[1]), h = Math.hypot(zAxis[0], zAxis[1]);
  const xAxis = [-zAxis[1] / h, zAxis[0] / h, 0];
  const yAxis = [zAxis[1] * xAxis[2] - zAxis[2] * xAxis[1], zAxis[2] * xAxis[0] - zAxis[0] * xAxis[2], zAxis[0] * xAxis[1] - zAxis[1] * xAxis[0]];
  const u = unit(P.ra, P.dec), east = [-sin(P.ra), cos(P.ra), 0], north = [-sin(P.dec) * cos(P.ra), -sin(P.dec) * sin(P.ra), cos(P.dec)];
  // Remove annual aberration for the physical observer ray and sunlight.
  // Applying the apparent directions directly to a million-km orbit can
  // move its projected limb crossings by tens of km.
  const [, V] = observerOrigin(place) === 'barycentric' ? barycentricObserver(T) : heliocentric('earth',T,true), n = nutation(T);
  const beta = trueVector([V[0], V[1] * cos(n.eps0) - V[2] * sin(n.eps0), V[1] * sin(n.eps0) + V[2] * cos(n.eps0)], T).map((x) => x / C_AU);
  const geometric = (a) => {
    const b = a.map((x, k) => x * (1 + dot(a, beta)) - beta[k]), len = Math.hypot(...b);
    return b.map((x) => x / len);
  };
  const observer = geometric(u), pv = observer.map((x) => x * P.dist), sv = geometric(unit(S.ra, S.dec)).map((x) => x * S.dist);
  const light = pv.map((x, k) => x - sv[k]), ln = Math.hypot(...light);
  const [, hostVelocity] = heliocentric(planet, T - P.dist / AU / C_AU / 36525, true, T);
  const velocity = trueVector([hostVelocity[0], hostVelocity[1] * cos(n.eps0) - hostVelocity[2] * sin(n.eps0), hostVelocity[1] * sin(n.eps0) + hostVelocity[2] * cos(n.eps0)], T).map((x) => x * AU / 86400);
  return {
    sys, T, P, u, observer, beta, velocity, east, north, l: light.map((x) => x / ln), axes: [xAxis, yAxis, zAxis], pole: trueVector(precessVector(zAxis, T), T),
    days: T * 36525 - P.dist / 299792.458 / 86400, f: FLATTENING[planet], sunDistance: ln,
  };
}

// The position of a moon from its planet (km, equator and equinox of the
// date)
function moonVector(g, name, days = g.days) {
  const [x, y, z] = moonSeriesPosition(g.sys.moons[name], days);
  const [ax, ay, az] = g.axes;
  return trueVector(precessVector([0, 1, 2].map((k) => x * ax[k] + y * ay[k] + z * az[k]), g.T), g.T);
}

function apparentMoonVector(g, name) {
  const first = moonVector(g, name), delay = dot(first, g.observer) / 299792.458;
  // Retard both the moon's orbit and the motion of its parent. Retarding
  // only the relative orbit leaves errors of tens of km for outer moons.
  return moonVector(g, name, g.days - delay / 86400).map((x, k) => x - delay * g.velocity[k]);
}

// How far the line through the moon at v along the direction w passes from
// the planet's center, in radii of the planet stretched along its pole to
// a sphere: below 1, the line meets the planet
function miss(g, v, w) {
  const k = 1 / (1 - g.f), pz = dot(v, g.pole), wz = dot(w, g.pole);
  const q = v.map((x, i) => (x + (k - 1) * pz * g.pole[i]) / g.sys.radius), d = w.map((x, i) => x + (k - 1) * wz * g.pole[i]);
  const dn = Math.hypot(...d), a = dot(q, d) / dn;
  return Math.sqrt(Math.max(0, dot(q, q) - a * a));
}

// What a moon at v is doing: in front of the disk or behind it (transit,
// occulted), in the planet's shadow or casting its shadow on the planet
// (eclipsed, shadow). The flags refer to center crossings and include cone
// geometry and shadow visibility; disk/shade retain normalized axis distances.
function moonState(g, v, name, shadowVector) {
  const behind = dot(v, g.observer), along = dot(v, g.l), disk = miss(g, v, g.observer), shade = miss(g, v, g.l);
  const eclipseVector = v.map((x, k) => x + (along + behind) / 299792.458 * g.velocity[k]);
  const ray = g.observer.map((x, k) => x * g.P.dist + v[k]), distance = Math.hypot(...ray);
  const q = moonContactGeometry({ v, eclipseVector, shadowVector, observer: ray.map((x) => x / distance), light: g.l, pole: g.pole,
    radius: g.sys.radius, flattening: g.f, moonRadius: MOON_RADIUS[name], sunDistance: g.sunDistance });
  return {
    behind, disk, shade,
    transit: q.transitCenter < 0, occulted: q.occultedCenter < 0, eclipsed: q.eclipsedCenter < 0, shadow: q.shadowCenter < 0,
  };
}

// Radii of the moons (km)
const MOON_RADIUS = {
  Phobos: 11.1, Deimos: 6.2, Io: 1821.6, Europa: 1560.8, Ganymede: 2634.1, Callisto: 2410.3, Mimas: 198.2, Enceladus: 252.1,
  Tethys: 531.1, Dione: 561.4, Rhea: 763.8, Titan: 2574.7, Hyperion: 135, Iapetus: 734.5, Miranda: 235.8, Ariel: 578.9,
  Umbriel: 584.7, Titania: 788.9, Oberon: 761.4, Triton: 1353.4,
};

// The face of a planet turned to the Earth, for its map (skyview.js): the
// longitude below the Earth (degrees, east of the prime meridian), from
// the IAU's prime meridians (W, at the time the light left); for
// Jupiter's clouds, those of System II and of System I (its equatorial
// zone, which turns faster), west longitudes made east, of Meeus (chapter
// 43, lower accuracy: 0.1°); those of Saturn, Uranus and Neptune (System
// III, the interior's, as the IAU's); for Venus, the surface, and its
// clouds (clouds), which circle it in 4 days (backward, as its surface:
// longitude 0 is arbitrary). Longitudes count around the IAU's north pole
// by the right hand (east for Uranus and Venus, which turn backward).
// pole: of J2000; P: the planet (equatorial)
const MERIDIAN = { mercury: [329.5988, 6.1385108], venus: [160.2, -1.4813688], mars: [176.630, 350.89198226], saturn: [38.9, 810.7939024], uranus: [203.81, -501.1600928], neptune: [249.978, 541.1397757] };
function facing(planet, pole, P, t) {
  const T = centuries(t), d = T * 36525 - P.dist / 299792.458 / 86400;
  if (planet === "jupiter") {
    const V = 172.74 + 0.00111588 * d, M = 357.529 + 0.9856003 * d, N = 20.02 + 0.0830853 * d + 0.329 * sin(V), J = 66.115 + 0.9025179 * d - 0.329 * sin(V);
    const A = 1.915 * sin(M) + 0.02 * sin(2 * M), B = 5.555 * sin(N) + 0.168 * sin(2 * N), K = J + A - B;
    const R = 1.00014 - 0.01671 * cos(M) - 0.00014 * cos(2 * M), r = 5.20872 - 0.25208 * cos(N) - 0.00611 * cos(2 * N);
    const delta = Math.sqrt(r * r + R * R - 2 * r * R * cos(K)), psi = Math.asin(R / delta * sin(K)) / RAD;
    // (d − Δ/173: the light time, already in d)
    const dl = d + P.dist / 299792.458 / 86400;
    const w1 = 210.98 + 877.8169088 * (dl - delta / 173) + psi - B, w2 = 187.23 + 870.1869088 * (dl - delta / 173) + psi - B;
    return { lon: -mod360(w2), lon1: -mod360(w1) };
  }
  if (!MERIDIAN[planet]) return null;
  const [w0, rate] = MERIDIAN[planet], below = (W) => lonBelow(pole, W, P, T);
  return { lon: below(w0 + rate * d), ...(planet === "venus" && { clouds: below(-90 * d) }) };
}
// The longitude (east, degrees) below the observer of a body seen at P
// (ra, dec), its pole (of J2000) and its prime meridian at W (degrees from
// the node of its equator on the ICRF's, IAU)
function lonBelow(pole, W, P, T) {
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const h = Math.hypot(pole[0], pole[1]), Q = [-pole[1] / h, pole[0] / h, 0], E = cross(pole, Q), observer = unit(P.ra, P.dec).map((x) => -x);
  const M = Q.map((x, i) => cos(W) * x + sin(W) * E[i]), m = precessVector(M, T), e = precessVector(cross(pole, M), T);
  return Math.atan2(dot(observer, e), dot(observer, m)) / RAD;
}

// The moons' series (moons.js) were fitted over each system's span,
// MOON_SPANS (TT JD), to the ends of the Horizons satellite ephemerides:
// Mars and Jupiter 1600–2600, Saturn 1750–2250 (SAT441), Uranus
// 1600–2400, Neptune 1800–2200 (Triton). Outside it their polynomial amplitudes
// diverge within decades, so they give no moons there. moonSpan: the span
// in whole years, for messages.
const moonsInRange = (planet, t) => {
  const s = MOON_SPANS[planet], jd = 2451545 + 36525 * centuries(t);
  return !!s && jd >= s[0] && jd <= s[1];
};
const moonSpan = (planet) => MOON_SPANS[planet]?.map((jd) => Math.round(2000 + (jd - 2451545) / 365.25));

// The moons of a planet seen from the center of the Earth: for each, its
// offsets from the planet to the east and to the north (degrees), its
// distance behind the planet's center (km, negative in front), what it is
// doing (moonState), and the error of its position (degrees); and the
// planet's equatorial radius (degrees). For drawing (view): in planet
// radii, on axes to the west, to the north and toward the Earth, the moons
// (x, y, z, radius), the north pole and the direction of the Sun. Outside
// its span (moonsInRange) the planet alone, with outOfRange set.
function moons(planet, t, place = null) {
  const g = system(planet, t, place), { sys, P, u, east, north } = g, inRange = moonsInRange(planet, t);
  const toView = (v) => [-dot(v, east), dot(v, north), -dot(v, u)];
  const out = (inRange ? Object.keys(sys.moons) : []).map((name) => {
    const v = apparentMoonVector(g, name);
    const delay = dot(v, g.l) / 299792.458;
    const shadow = moonVector(g, name, g.days + delay / 86400).map((x, k) => x + delay * g.velocity[k]);
    const st = moonState(g, v, name, shadow), ub = dot(g.observer, g.beta), vb = dot(v, g.beta);
    const apparent = v.map((x, k) => x * (1 - ub) + st.behind * g.beta[k] + g.observer[k] * (st.behind * ub - vb));
    const [vx, vy, vz] = toView(apparent);
    const p = apparent.map((x, k) => x + P.dist * u[k]);
    const ra = Math.atan2(p[1], p[0]) / RAD, dec = Math.atan2(p[2], Math.hypot(p[0], p[1])) / RAD;
    const [sx, sy, sz] = toView(shadow).map((x) => x / sys.radius);
    return {
      ...st, name,
      // seen at its own distance, which differs from the planet's by 0.1 %
      // for Callisto
      east: (mod360(ra - P.ra + 180) - 180) * cos(P.dec), north: dec - P.dec,
      err: sys.moons[name][2] / P.dist / RAD,
      view: { x: vx / sys.radius, y: vy / sys.radius, z: vz / sys.radius, r: (MOON_RADIUS[name] || 0) / sys.radius, shadow: { x: sx, y: sy, z: sz } },
    };
  });
  return { moons: out, ...(!inRange && { outOfRange: true }), radius: Math.asin(sys.radius / P.dist) / RAD, pole: toView(g.pole), sun: toView(g.l.map((x) => -x)), sunAngle: Math.asin(695700 / g.sunDistance), facing: facing(planet, g.axes[2], P, t) };
}

// A planet without moons (Mercury, Venus) for drawing, as moons() gives
// one with them: its radius (degrees), and on axes to the west, to the
// north and toward the Earth its north pole (IAU 2015, of the date) and the
// direction of the Sun
const DISK_POLE = { mercury: [281.0103, 61.4155], venus: [272.76, 67.16] };
function planetDisk(planet, t, place = null) {
  const P = place ? topocentric(planet,t,place) : equatorial(planet,t), S = place ? topocentric("sun",t,place) : equatorial("sun",t), [a0, d0] = DISK_POLE[planet];
  const u = unit(P.ra, P.dec), east = [-sin(P.ra), cos(P.ra), 0], north = [-sin(P.dec) * cos(P.ra), -sin(P.dec) * sin(P.ra), cos(P.dec)];
  const toView = (v) => [-dot(v, east), dot(v, north), -dot(v, u)];
  const sv = unit(S.ra, S.dec).map((x) => x * S.dist), toSun = u.map((x, k) => sv[k] - x * P.dist), n = Math.hypot(...toSun);
  const pole = unit(a0, d0);
  return { moons: [], radius: Math.asin(RADIUS[planet] / P.dist) / RAD, pole: toView(precessVector(pole, centuries(t))), sun: toView(toSun.map((x) => x / n)), facing: facing(planet, pole, P, t) };
}

// The Moon for drawing (skyview.js), as planetDisk gives a planet, seen
// from P (its place, from a point of the Earth: ra, dec, dist): its radius
// (degrees), on axes to the west, to the north and toward the observer its
// north pole and the direction of the Sun, and the longitude below the
// observer (facing). Its rotation follows Cassini's laws
// (moonOrientation), with the librations: up to 8° in longitude and 7° in
// latitude (the pole's tilt), and the diurnal one of the place's 1°.
function moonDisk(t, P, place = null) {
  const T = centuries(t), orientation = moonOrientation(T, P);
  const S = place ? topocentric("sun",t,place) : equatorial("sun",t), u = unit(P.ra, P.dec), east = [-sin(P.ra), cos(P.ra), 0], north = [-sin(P.dec) * cos(P.ra), -sin(P.dec) * sin(P.ra), cos(P.dec)];
  const toView = (v) => [-dot(v, east), dot(v, north), -dot(v, u)];
  const sv = unit(S.ra, S.dec).map((x) => x * S.dist), toSun = u.map((x, k) => sv[k] - x * P.dist), n = Math.hypot(...toSun);
  // Earthlight: Earth's phase is seen from the Moon, independent of the
  // observer's location. A Lambert phase curve includes foreshortening of
  // both illuminated and visible terrain; illuminated fraction alone does not.
  const M = equatorial("moon", t), GS = equatorial("sun",t), em = unit(M.ra, M.dec), es = unit(GS.ra, GS.dec);
  const alpha = Math.acos(Math.max(-1, Math.min(1, dot(em, es))));
  const phase = Math.max(0, (Math.sin(alpha) + (Math.PI - alpha) * Math.cos(alpha)) / Math.PI);
  const moonSun = Math.hypot(...es.map((x, k) => x * GS.dist - em[k] * M.dist));
  // Irradiance relative to direct sunlight at the Moon. Mean Earth radius
  // (km), geometric albedo (NASA Earth Fact Sheet), inverse-square dilution.
  // Fixed mean reflectivity: clouds, continents and ocean glint are not resolved.
  // https://nssdc.gsfc.nasa.gov/planetary/factsheet/earthfact.html
  // Lambert phase: https://doi.org/10.1088/0004-637X/747/1/25
  const earthshine = 0.434 * phase * (6371 / M.dist) ** 2 * (moonSun / GS.dist) ** 2;
  return { planet: "moon", t, moons: [], radius: Math.asin(1737.4 / P.dist) / RAD, pole: toView(orientation.pole), sun: toView(toSun.map((x) => x / n)),
    earth: toView(em.map((x) => -x)), earthshine, facing: { lon: orientation.lon } };
}

// The Moon's orientation by Cassini's laws (Meeus ch. 53), valid over the
// whole span: the lunar equator inclined I to the ecliptic of date, its
// descending node on the orbit's mean ascending node Ω, the rotation locked
// to the mean argument of latitude F; with the physical librations (ρ, σ,
// τ, some 0.03°). The arguments are those of the long-term Moon
// (moonLongTerm), Ω = L − F. The IAU model's secular terms (W quadratic in
// time, the pole linear) hold for centuries only: at −13000 its mean
// sub-Earth longitude was 14° off. For the Moon seen at P (true equator of
// date: ra, dec): the north pole (true equator of date, unit) and the
// longitude and latitude below the observer (degrees).
function moonOrientation(T, P) {
  // all in degrees (sin and cos here take degrees)
  const poly = (c) => c.reduce((s, a, k) => s + a * T ** k, 0);
  const L = poly([218.3164477, 481267.88123421, -0.0015786, 1 / 538841, -1 / 65194000]);
  const D = poly([297.8501921, 445267.1114034, -0.0018819, 1 / 545868, -1 / 113065000]), M = poly([357.5291092, 35999.0502909, -0.0001536, 1 / 24490000]);
  // the rotation follows the Moon's true mean longitude: Meeus's, plus the
  // secular part the DE441 fit added to it (the Chebyshev polynomial that
  // opens the long-term series; 5° by 16999)
  chebyshev(T);
  let drift = 0;
  for (let k = 0, s = MOON_LONGTERM.lon; k < s[0]; k++) drift += s[1 + k] * chebValues[k];
  const Mp = poly([134.9633964, 477198.8675055, 0.0087414, 1 / 69699, -1 / 14712000]), F = poly([93.272095, 483202.0175233, -0.0036539, -1 / 3526000, 1 / 863310000]) + drift * 1e-10 / RAD;
  // the node, as the long-term Moon has it: from the J2000 equinox in the
  // plane of date (Meeus's L less the polynomial precession, as there), to
  // the equinox of date through the long-term frame (3° apart at −13000)
  const Om0 = L - (5028.796195 * T + 1.1054348 * T * T) / 3600 - (F - drift * 1e-10 / RAD), q = moonFrameToDate([cos(Om0), sin(Om0), 0], T);
  const Om = Math.atan2(q[1], q[0]) / RAD, I = 1.54242, K1 = 119.75 + 131.849 * T, K2 = 72.56 + 20.186 * T;
  // physical librations; Meeus's eccentricity factor E on M's term is left
  // at 1 (0.01° at most within ±4000 years; its polynomial runs away beyond)
  const rho = -0.02752 * cos(Mp) - 0.02245 * sin(F) + 0.00684 * cos(Mp - 2 * F) - 0.00293 * cos(2 * F) - 0.00085 * cos(2 * F - 2 * D) - 0.00054 * cos(Mp - 2 * D)
    - 0.0002 * sin(Mp + F) - 0.0002 * cos(Mp + 2 * F) - 0.0002 * cos(Mp - F) + 0.00014 * cos(Mp + 2 * F - 2 * D);
  const sigma = -0.02816 * sin(Mp) + 0.02244 * cos(F) - 0.00682 * sin(Mp - 2 * F) - 0.00279 * sin(2 * F) - 0.00083 * sin(2 * F - 2 * D) + 0.00069 * sin(Mp - 2 * D)
    + 0.0004 * cos(Mp + F) - 0.00025 * sin(2 * Mp) - 0.00023 * sin(Mp + 2 * F) + 0.0002 * cos(Mp - F) + 0.00019 * sin(Mp - F) + 0.00013 * sin(Mp + 2 * F - 2 * D) - 0.0001 * cos(Mp - 3 * F);
  const tau = 0.0252 * sin(M) + 0.00473 * sin(2 * Mp - 2 * F) - 0.00467 * sin(Mp) + 0.00396 * sin(K1) + 0.00276 * sin(2 * Mp - 2 * D) + 0.00196 * sin(Om) - 0.00183 * cos(Mp - F)
    + 0.00115 * sin(Mp - 2 * D) - 0.00096 * sin(Mp - D) + 0.00046 * sin(2 * F - 2 * D) - 0.00039 * sin(Mp - F) - 0.00032 * sin(Mp - M - D) + 0.00027 * sin(2 * Mp - M - 2 * D)
    + 0.00023 * sin(K2) - 0.00014 * sin(2 * D) + 0.00014 * cos(2 * Mp - 2 * F) - 0.00012 * sin(Mp - 2 * F) - 0.00012 * sin(2 * Mp) + 0.00011 * sin(2 * Mp - 2 * M - 2 * D);
  // the Moon's direction in the ecliptic of date, from the mean equinox
  const f = apparentFrame(T), eps = (f.eps + f.deps) / RAD, dpsi = nutation(T).dpsi;
  const x = cos(P.dec) * cos(P.ra), y = cos(P.dec) * sin(P.ra) * cos(eps) + sin(P.dec) * sin(eps), z = -cos(P.dec) * sin(P.ra) * sin(eps) + sin(P.dec) * cos(eps);
  const lam = Math.atan2(y, x) / RAD - dpsi, beta = Math.atan2(z, Math.hypot(x, y)) / RAD;
  const W = lam - Om, A = Math.atan2(sin(W) * cos(beta) * cos(I) - sin(beta) * sin(I), cos(W) * cos(beta)) / RAD;
  const b1 = Math.asin(-sin(W) * cos(beta) * sin(I) - sin(beta) * cos(I)) / RAD;
  const l2 = -tau + (rho * cos(A) + sigma * sin(A)) * Math.tan(b1 * RAD), b2 = sigma * cos(A) - rho * sin(A);
  // the pole: inclination I + ρ, at ecliptic longitude Ω + σ + 90° (Cassini:
  // across the ecliptic pole from the orbit's), then to the true equator
  const inc = I + rho, node = Om + sigma + 90 + dpsi, pe = [sin(inc) * cos(node), sin(inc) * sin(node), cos(inc)];
  const pole = [pe[0], pe[1] * cos(eps) - pe[2] * sin(eps), pe[1] * sin(eps) + pe[2] * cos(eps)];
  return { pole, lon: mod360(A - F + l2 + 180) - 180, lat: b1 + b2 };
}

// The planet of a moon, or undefined
const planetOf = (name) => Object.keys(MOONS).find((p) => MOONS[p].moons[name]);

// The transits, shadows on the planet, eclipses and occultations of a moon
// that end after t and begin within the next days: [kind, begin, end] in
// time order. The interval spans first/last limb contact (penumbral for
// eclipses and shadows). contacts also contains umbral/full and center
// crossings; null inner contacts denote a grazing/partial event.
// Computation is to 0.1 s, not a statement of ephemeris accuracy.
function moonEvents(name, t, days = 30, ephemeris = null) {
  const planet = planetOf(name);
  if (!planet || !Number.isFinite(t) || !Number.isFinite(days) || days <= 0) return [];
  if (!ephemeris && !(moonsInRange(planet, t) && moonsInRange(planet, t + days * 86400))) throw new RangeError(`Moon event predictions cover ${moonSpan(planet).join("–")}. Choose a date within that interval.`);
  const cache = new Map();
  const at = (x) => {
    if (!cache.has(x)) {
      if(ephemeris){cache.set(x,ephemeris.moonGeometry(name,x));return cache.get(x);}
      const g = system(planet, x);
      // A moon behind its planet is seen at an earlier emission time.
      // This differential light time reaches several seconds for the
      // outer satellites, independently of the common planet light time.
      const v = apparentMoonVector(g, name);
      const first = moonVector(g, name), moonDelay = -dot(first, g.observer) / 299792.458, shadowDelay = dot(first, g.l) / 299792.458;
      // Shadow transits are observed on the planet, eclipses on the moon.
      // Account for the additional moon↔planet flight of the blocked light;
      // the casting body is not at its independently observed position.
      const shadowVector = moonVector(g, name, g.days + shadowDelay / 86400).map((u, k) => u + shadowDelay * g.velocity[k]);
      const eclipseVector = moonVector(g, name, g.days + moonDelay / 86400).map((u, k) => u + shadowDelay * g.velocity[k]);
      const ray = g.observer.map((u, k) => u * g.P.dist + v[k]), distance = Math.hypot(...ray);
      cache.set(x, moonContactGeometry({ v, eclipseVector, shadowVector, observer: ray.map((u) => u / distance), light: g.l, pole: g.pole,
        radius: g.sys.radius, flattening: g.f, moonRadius: MOON_RADIUS[name], sunDistance: g.sunDistance }));
    }
    return cache.get(x);
  };
  // Without an ephemeris, the whole interval is within the span (above).
  const out = [], end = t + days * 86400;
  for (const kind of ["transit", "occulted", "eclipsed", "shadow"]) {
    for (const [begin, finish] of contactIntervals((x) => at(x)[kind], t - 86400, end + 86400)) {
      if (finish <= t || begin > end) continue;
      const inner = (key) => contactIntervals((x) => at(x)[key], begin, finish, Math.min(300, (finish - begin) / 4))[0] || [null, null];
      const [C1, C4] = kind === "eclipsed" || kind === "shadow" ? inner(kind + "Umbra") : [begin, finish];
      const [C2, C3] = inner(kind + "Full"), [centerBegin, centerEnd] = inner(kind + "Center");
      const contacts = { C1, C2, C3, C4, centerBegin, centerEnd,
        P1: kind === "eclipsed" || kind === "shadow" ? begin : null,
        P4: kind === "eclipsed" || kind === "shadow" ? finish : null };
      // Normal speed at each boundary, rather than the total sky speed:
      // uncertainty correctly grows for grazing contacts.
      const sigma = (x) => {
        const rate = Math.abs(at(x + 1)[kind] - at(x - 1)[kind]) / 2;
        return rate > 0 ? MOONS[planet].moons[name][2] / rate : Infinity;
      };
      const event = [kind, begin, finish];
      event.contacts = contacts;
      event.errors = ephemeris?{begin:null,end:null}:{ begin: sigma(begin), end: sigma(finish) };
      out.push(event);
    }
  }
  return out.sort((a, b) => a[1] - b[1]);
}

// ---------------------------------------------------------------------
// Eclipses

const R_EARTH = 6378.137, R_SUN = 695700;
const vec = ({ ra, dec, dist }) => [dist * cos(dec) * cos(ra), dist * cos(dec) * sin(ra), dist * sin(dec)];
const sep = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / Math.hypot(...a) / Math.hypot(...b)))) / RAD;

// the time of the least of f within h seconds of t (golden section)
function least(f, t, h) {
  let a = t - h, b = t + h;
  for (let i = 0; i < 60 && b - a > 0.5; i++) {
    const m1 = a + (b - a) * 0.382, m2 = a + (b - a) * 0.618;
    if (f(m1) < f(m2)) b = m2; else a = m1;
  }
  return (a + b) / 2;
}
// the time between a and b where f, monotonic there, is zero, or null
function zero(f, a, b) {
  let fa = f(a);
  if ((fa < 0) === (f(b) < 0)) return null;
  for (let i = 0; i < 60 && b - a > 0.2; i++) {
    const m = (a + b) / 2, fm = f(m);
    if ((fm < 0) === (fa < 0)) { a = m; fa = fm; } else b = m;
  }
  return (a + b) / 2;
}

// A lunar eclipse at the time t: the Moon's distance from the axis of the
// Earth's shadow, the radii of the umbra and penumbra (Danjon: the Earth
// larger by 1/85), and the Moon's (degrees)
function lunarAt(t, ephemeris = null) {
  const m = equatorial("moon", t, ephemeris), s = equatorial("sun", t, ephemeris);
  const pm = Math.asin(R_EARTH / m.dist) / RAD, ps = Math.asin(R_EARTH / s.dist) / RAD, ss = Math.asin(R_SUN / s.dist) / RAD;
  return {
    d: sep(vec(m), vec(s).map((x) => -x)), moon: Math.asin(1737.4 / m.dist) / RAD,
    umbra: 1.01 * pm + ps - ss, penumbra: 1.01 * pm + ps + ss,
  };
}

// The Earth's shadow at the time t, as lunarAt: its center (opposite the
// Sun) and the Moon's, as (right ascension, declination), and the radii of
// the umbra, the penumbra and the Moon (degrees)
function earthShadow(t) {
  const m = equatorial("moon", t), s = equatorial("sun", t);
  const pm = Math.asin(R_EARTH / m.dist) / RAD, ps = Math.asin(R_EARTH / s.dist) / RAD, ss = Math.asin(R_SUN / s.dist) / RAD;
  return {
    center: { ra: (s.ra + 180) % 360, dec: -s.dec }, moon: { ra: m.ra, dec: m.dec, r: Math.asin(1737.4 / m.dist) / RAD },
    umbra: 1.01 * pm + ps - ss, penumbra: 1.01 * pm + ps + ss,
  };
}

// The next lunar eclipse after t (by the full moons): its kind, umbral and
// penumbral magnitudes, maximum and contacts (Unix times, null when there
// is no such phase)
function lunarEclipse(t, ephemeris = null, until = Infinity) {
  let full = nextPhase(t, 180);
  for (let n = 0; n < 60 && full < until; n++, full = nextPhase(full + 86400, 180)) {
    const max = least((x) => lunarAt(x, ephemeris).d, full, 0.3 * 86400), g = lunarAt(max, ephemeris);
    const pen = (g.penumbra + g.moon - g.d) / (2 * g.moon), umb = (g.umbra + g.moon - g.d) / (2 * g.moon);
    if (pen <= 0 || max < t) continue;
    const contact = (r, sign, side) => {
      const f = (x) => { const a = lunarAt(x, ephemeris); return a.d - (a[r] + sign * a.moon); };
      return side < 0 ? zero(f, max - 0.4 * 86400, max) : zero(f, max, max + 0.4 * 86400);
    };
    return {
      kind: umb >= 1 ? "total" : umb > 0 ? "partial" : "penumbral", umbral: umb, penumbral: pen, max,
      P1: contact("penumbra", 1, -1), U1: umb > 0 ? contact("umbra", 1, -1) : null, U2: umb >= 1 ? contact("umbra", -1, -1) : null,
      U3: umb >= 1 ? contact("umbra", -1, 1) : null, U4: umb > 0 ? contact("umbra", 1, 1) : null, P4: contact("penumbra", 1, 1),
    };
  }
  return null;
}

// For drawing a lunar eclipse e (of lunarEclipse): the radii of the
// umbra, the penumbra and the Moon at the maximum, and the Moon's center
// from the center of the shadow (degrees, to the east and to the north)
// every five minutes and at the contacts; with a place, whether the Moon is
// up there
function lunarDiagram(e, place = null, ephemeris = null) {
  const at = (t) => {
    const m = vec(equatorial("moon", t, ephemeris)), S = equatorial("sun", t, ephemeris);
    const ra = S.ra + 180, dec = -S.dec, a = [cos(dec) * cos(ra), cos(dec) * sin(ra), sin(dec)];
    const east = [-sin(ra), cos(ra), 0], north = [-sin(dec) * cos(ra), -sin(dec) * sin(ra), cos(dec)], along = dot(m, a);
    const p = { x: Math.atan2(dot(m, east), along) / RAD, y: Math.atan2(dot(m, north), along) / RAD };
    if (place) p.up = horizontal("moon", t, place, ephemeris).alt > -0.8;
    return p;
  };
  const g = lunarAt(e.max, ephemeris), path = [];
  for (let t = e.P1 - 1800; t <= e.P4 + 1800; t += 300) path.push({ t, ...at(t) });
  const marks = [["P1", e.P1], ["U1", e.U1], ["U2", e.U2], ["max", e.max], ["U3", e.U3], ["U4", e.U4], ["P4", e.P4]]
    .filter(([, t]) => t !== null).map(([name, t]) => ({ name, t, ...at(t) }));
  return { umbra: g.umbra, penumbra: g.penumbra, moon: g.moon, path, marks, ...(place ? { place: [...place] } : {}) };
}

// The Moon's shadow at the time t, on the Earth made a sphere (its axes
// stretched to the polar radius): the closest approach of the shadow's
// axis to the Earth's center (gamma, Earth radii, positive north) and the
// radii of the penumbra and of the umbra there and at the surface (Earth
// radii; the umbra negative past its tip, where the eclipse is annular)
function shadowAt(t, ephemeris = null) {
  const k = 1 / 0.99664719, st = (v) => [v[0], v[1], v[2] * k].map((x) => x / R_EARTH);
  const m = st(vec(equatorial("moon", t, ephemeris))), s = st(vec(equatorial("sun", t, ephemeris)));
  const ms = m.map((x, i) => x - s[i]), len = Math.hypot(...ms), d = ms.map((x) => x / len);
  // from the Moon along the axis to the plane through the Earth's center
  const along = -dot(m, d), foot = m.map((x, i) => x + along * d[i]), gamma = Math.hypot(...foot);
  const rm = 1737.4 / R_EARTH, rs = R_SUN / R_EARTH;
  const f1 = (rs + rm) / len, f2 = (rs - rm) / len;
  const surf = along - Math.sqrt(Math.max(0, 1 - gamma * gamma));
  // from the point under the axis to the Moon and to the Sun (km)
  return {
    gamma: Math.sign(foot[2]) * gamma, penumbra: rm + along * f1, umbra: rm - along * f2, umbraSurface: rm - surf * f2,
    toMoon: surf * R_EARTH, toSun: (surf + len) * R_EARTH,
  };
}

// The next solar eclipse after t (by the new moons): kind (total, annular,
// hybrid, partial), the time of greatest eclipse (the shadow's axis closest
// to the Earth's center), gamma and the magnitude there
function solarEclipse(t, ephemeris = null, until = Infinity) {
  let nm = nextPhase(t, 0);
  for (let n = 0; n < 60 && nm < until; n++, nm = nextPhase(nm + 86400, 0)) {
    const max = least((x) => Math.abs(shadowAt(x, ephemeris).gamma), nm, 0.3 * 86400), g = shadowAt(max, ephemeris), a = Math.abs(g.gamma);
    if (a > 1 + g.penumbra || max < t) continue;
    // the umbra still open (positive) at the Earth: total; past its tip: annular
    let kind = "partial", magnitude = (g.penumbra - (a - 1)) / (g.penumbra - g.umbra);
    if (a < 1) {
      kind = g.umbra > 0 && g.umbraSurface > 0 ? "total" : g.umbra < 0 && g.umbraSurface < 0 ? "annular" : "hybrid";
      // the ratio of the apparent diameters, under the axis
      magnitude = (1737.4 / g.toMoon) / (R_SUN / g.toSun);
    }
    return { kind, max, gamma: g.gamma, magnitude };
  }
  return null;
}

// The Moon's shadow at t, the Earth made a sphere of radius 1 (its axes
// stretched to the polar radius): the axis d (away from the Sun), axes e1,
// e2 across it, the foot of the axis (x0, y0) on the plane through the
// Earth's center, the Moon's height zm along d, its radius rm, the slopes of
// the penumbra (f1) and of the umbra (f2), and the sidereal time (degrees).
// For an occultation (occ: { target, front }), the shadow of the body in
// front in the light of the target: of the Moon's mean limb, a cylinder
// for a star; for a planet behind, its penumbra where it is partly covered
// and its umbra where wholly (the disks taken round)
function shadowGeometry(t, occ = null, ephemeris = null) {
  const k = 1 / 0.99664719, st = (v) => [v[0], v[1], v[2] * k].map((x) => x / R_EARTH);
  const m = st(vec(equatorial(occ ? occ.front : "moon", t, ephemeris))), s = st(vec(equatorial(occ ? occ.target : "sun", t, ephemeris)));
  const ms = m.map((x, i) => x - s[i]), len = Math.hypot(...ms), d = ms.map((x) => x / len);
  const h = Math.hypot(d[0], d[1]), e1 = [-d[1] / h, d[0] / h, 0];
  const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
  const rm = (occ ? limbRadius(occ.front) : 1737.4) / R_EARTH, rs = (occ ? limbRadius(occ.target) : R_SUN) / R_EARTH;
  // the axis unstretched (D), for the shape of the shadow across it
  const D = ms.map((x, i) => (i === 2 ? x / k : x)), Dn = Math.hypot(...D);
  return { d, e1, e2, x0: dot(m, e1), y0: dot(m, e2), zm: dot(m, d), rm, f1: (rs + rm) / len, f2: (rs - rm) / len, gast: ephemeris ? ephemeris.siderealTime(t, 0) : siderealTime(t, 0), D: D.map((x) => x / Dn) };
}

// A point (x, y) of the plane of a shadow g (shadowGeometry), on the sunlit
// side of the Earth, to [lat, lon] (geodetic, degrees), or null
function shadowGeo(g, x, y) {
  const q = x * x + y * y;
  if (q > 1) return null;
  const z = -Math.sqrt(1 - q), P = [0, 1, 2].map((i) => x * g.e1[i] + y * g.e2[i] + z * g.d[i]);
  const lon = mod360(Math.atan2(P[1], P[0]) / RAD - g.gast + 180) - 180;
  return [Math.atan2(P[2] / (1 / 0.99664719), 0.99330562 * Math.hypot(P[0], P[1])) / RAD, lon];
}

// The Moon's shadow on the Earth at the time t: the point with the Sun
// overhead (sun), the outlines (lines of [lat, lon], closed) of where the
// eclipse is partial with a magnitude above each of levels (the penumbra
// at 0), and of the umbra (total) or antumbra (annular) with its kind and
// its center (or null when it misses the Earth)
function shadowMap(t, levels = [0], ephemeris = null) {
  const g = shadowGeometry(t, null, ephemeris), S = equatorial("sun", t, ephemeris);
  // the radius of the penumbra (L1) and the signed one of the umbra (L2,
  // negative past its tip) at the height z
  const L1 = (z) => g.rm + (z - g.zm) * g.f1, L2 = (z) => g.rm - (z - g.zm) * g.f2;
  // the outline of the disk of radius rad(z) around the axis on the sunlit
  // side: its edge where it is on that side, then the terminator back to
  // where the edge comes in again
  const outline = (rad) => {
    const at = (th) => {
      let z = -Math.sqrt(Math.max(0, 1 - g.x0 * g.x0 - g.y0 * g.y0)), x, y;
      for (let i = 0; i < 3; i++) {
        const r = rad(z);
        x = g.x0 + r * Math.cos(th);
        y = g.y0 + r * Math.sin(th);
        z = -Math.sqrt(Math.max(0, 1 - x * x - y * y));
      }
      return [x, y];
    };
    const ins = (p) => p[0] * p[0] + p[1] * p[1] < 1, d0 = Math.hypot(g.x0, g.y0), r0 = rad(0);
    if (r0 <= 0) return null;
    const N = 120, ths = Array.from({ length: N }, (_, j) => (2 * Math.PI * j) / N), pts = ths.map(at), inside = pts.map(ins);
    const circle = (a, b, n) => Array.from({ length: n + 1 }, (_, j) => { const u = a + ((b - a) * j) / n; return [Math.cos(u), Math.sin(u)]; });
    let plane;
    if (inside.every(Boolean)) plane = pts;
    else if (!inside.some(Boolean)) {
      // all of the sunlit side, or none of it
      if (d0 + 1 > r0) return null;
      plane = circle(0, 2 * Math.PI, 120).slice(1);
    } else {
      // from where the edge comes in, around to where it goes out
      const i0 = inside.findIndex((v, i) => v && !inside[(i + N - 1) % N]);
      const cross = (a, b) => {
        let lo = a, hi = b;
        for (let m = 0; m < 30; m++) { const mid = (lo + hi) / 2; if (ins(at(mid))) lo = mid; else hi = mid; }
        return at(lo);
      };
      const enter = cross(ths[i0], ths[i0] - (2 * Math.PI) / N);
      plane = [enter];
      let j = i0;
      for (; inside[j % N]; j++) plane.push(pts[j % N]);
      const leave = cross(ths[(j - 1) % N] + (j - 1 >= N ? 2 * Math.PI : 0), ths[j % N] + (j >= N ? 2 * Math.PI : 0));
      plane.push(leave);
      // the terminator from leave to enter, the way inside the disk
      const a = Math.atan2(leave[1], leave[0]);
      let b = Math.atan2(enter[1], enter[0]);
      while (b < a) b += 2 * Math.PI;
      const mid = (a + b) / 2;
      if (Math.hypot(Math.cos(mid) - g.x0, Math.sin(mid) - g.y0) > r0) b -= 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(b - a) / (3 * RAD)));
      plane.push(...circle(a, b, n).slice(1, -1));
    }
    return plane.map(([x, y]) => shadowGeo(g, x * 0.999999, y * 0.999999)).filter(Boolean)
      .map((p) => p.map((v) => Math.round(v * 1000) / 1000));
  };
  // a magnitude m at the distance from the axis L1 − m (L1 + L2)
  const partial = levels.map((m) => ({ m, line: outline((z) => L1(z) - m * (L1(z) + L2(z))) })).filter((p) => p.line);
  const z0 = -Math.sqrt(Math.max(0, 1 - g.x0 * g.x0 - g.y0 * g.y0)), axis = g.x0 * g.x0 + g.y0 * g.y0 < 1 ? shadowGeo(g, g.x0, g.y0) : null;
  const line = outline((z) => Math.abs(L2(z)));
  const umbra = line && { kind: L2(z0) > 0 ? "total" : "annular", line, center: axis };
  return { sun: [S.dec, mod360(S.ra - g.gast + 180) - 180], partial, umbra };
}

// The contacts of a solar eclipse with its greatest phase at tmax with the
// Earth (made a sphere as in shadowGeometry): P1 and P4, the penumbra
// first and last on the Earth, U1 and U4, the umbra (or antumbra; null
// when it misses)
function solarContacts(tmax, ephemeris = null) {
  const off = (sign) => (t) => {
    const g = shadowGeometry(t, null, ephemeris), z = sign > 0 ? 0 : -Math.sqrt(Math.max(0, 1 - g.x0 * g.x0 - g.y0 * g.y0));
    return Math.hypot(g.x0, g.y0) - 1 - Math.abs(g.rm + sign * (z - g.zm) * (sign > 0 ? g.f1 : g.f2));
  };
  const c = (sign, side) => (side < 0 ? zero(off(sign), tmax - 5 * 3600, tmax) : zero(off(sign), tmax, tmax + 5 * 3600));
  return { P1: c(1, -1), U1: c(-1, -1), max: tmax, U4: c(-1, 1), P4: c(1, 1) };
}

// A solar eclipse seen from a place at the time t: its phase (none,
// partial, total, annular), magnitude, the part of the Sun covered, and
// the Sun's altitude
function solarPhase(t, place, ephemeris = null) {
  const a = solarLocalAt(t, place, ephemeris), mag = Math.max(0, (a.sun + a.moon - a.d) / (2 * a.sun));
  const phase = a.d >= a.sun + a.moon ? "none" : a.d < Math.abs(a.sun - a.moon) ? (a.moon > a.sun ? "total" : "annular") : "partial";
  return { phase, magnitude: mag, obscuration: obscuration(a.sun, a.moon, a.d), alt: horizontal("sun", t, place, ephemeris).alt };
}

// The track of a solar eclipse on the Earth around its greatest phase at
// tmax, from the Moon's shadow every 30 s (on the Earth made a sphere, as in
// shadowGeometry), all as lines of [latitude, longitude] (geodetic,
// degrees):
// - center: the central line, with the UTC hour (from 0h of the day)
// - band: the outlines of the central phase (total or annular): the limits
//   of the umbra, and at the ends where its edge meets the terminator
// - penN, penS: the limits of the partial eclipse, north and south
// - begin, end: [hour, lines] at each UTC hour, the edge of the penumbra
//   coming in (the eclipse begins then) and going out (it ends)
// - rise: { begin, end, max }, where the eclipse begins, ends or is greatest
//   at sunrise or sunset
// - greatest: the point of greatest eclipse; sun: the point with the Sun
//   overhead then
// - step: the hours between the lines of the hours, tick: between the
//   times on the central line
// For an occultation (occ, as in shadowGeometry) the same with its shadow,
// sunrise and sunset there the target's rising and setting, and the lines
// closer when it crosses the Earth in minutes (a planet in front)
function eclipseTrack(tmax, occ = null, ephemeris = null) {
  const sg = (t) => shadowGeometry(t, occ, ephemeris);
  const k = 1 / 0.99664719, f2e = 0.99330562, day = Math.floor(tmax / 86400) * 86400, r2 = (x) => Math.round(x * 100) / 100;
  // the plane of a shadow and the Earth: a point (x, y) of the sunlit side
  // to [lat, lon], and back (with its height z, negative on the sunlit side)
  const toGeo = (g, x, y) => {
    const q = x * x + y * y;
    if (q > 1) return null;
    const z = -Math.sqrt(1 - q), P = [0, 1, 2].map((i) => x * g.e1[i] + y * g.e2[i] + z * g.d[i]);
    const lon = mod360(Math.atan2(P[1], P[0]) / RAD - g.gast + 180) - 180;
    return [Math.atan2(P[2] / k, f2e * Math.hypot(P[0], P[1])) / RAD, lon];
  };
  const toPlane = (g, [lat, lon]) => {
    const u = Math.atan(0.99664719 * Math.tan(lat * RAD)), l = (lon + g.gast) * RAD;
    const P = [Math.cos(u) * Math.cos(l), Math.cos(u) * Math.sin(l), Math.sin(u)];
    return [dot(P, g.e1), dot(P, g.e2), dot(P, g.d)];
  };
  // the shadow, round across its axis, made an ellipse by the stretched
  // Earth (0.34 %: 6 km at the edge of the Moon's shadow, which matters
  // for the limits of an occultation; under a km at the edge of a total
  // eclipse, left out for eclipses): its radius toward th, in parts of
  // the round one
  const shape = (g, th) => {
    if (!occ || th === undefined) return 1;
    const u = [0, 1, 2].map((i) => Math.cos(th) * g.e1[i] + Math.sin(th) * g.e2[i]);
    u[2] /= k;
    const a = dot(u, g.D);
    return 1 / Math.hypot(...u.map((x, i) => x - a * g.D[i]));
  };
  // a cone's radius at the height z (toward th): penumbra (+1) and umbra
  // (−1, its size)
  const radius = (g, sign, z, th) => Math.abs(g.rm + sign * (z - g.zm) * (sign > 0 ? g.f1 : g.f2)) * shape(g, th);
  // how far a place is outside a cone (negative inside)
  const outside = (g, p, sign) => {
    const [x, y, z] = toPlane(g, p);
    return Math.hypot(x - g.x0, y - g.y0) - radius(g, sign, z, Math.atan2(y - g.y0, x - g.x0));
  };
  // the points of the terminator at a cone's edge (two circles meeting)
  const meet = (g, sign) => {
    const L = radius(g, sign, 0), d = Math.hypot(g.x0, g.y0);
    if (d < 1e-9 || d > 1 + L || d < Math.abs(1 - L)) return [];
    const a = (1 + d * d - L * L) / (2 * d), h = Math.sqrt(Math.max(0, 1 - a * a)), ux = g.x0 / d, uy = g.y0 / d;
    return [[a * ux - h * uy, a * uy + h * ux], [a * ux + h * uy, a * uy - h * ux]].map(([x, y]) => toGeo(g, x * 0.999999, y * 0.999999));
  };
  // the point at a cone's radius from the axis across its motion (n), or null
  const edge = (g, n, sign, side) => {
    let z = -Math.sqrt(Math.max(0, 1 - g.x0 * g.x0 - g.y0 * g.y0)), x, y;
    for (let i = 0; i < 3; i++) {
      const r = radius(g, sign, z, Math.atan2(side * n[1], side * n[0]));
      x = g.x0 + side * r * n[0];
      y = g.y0 + side * r * n[1];
      z = -Math.sqrt(Math.max(0, 1 - x * x - y * y));
    }
    return toGeo(g, x, y);
  };
  // points found time after time joined into lines, each to the nearest
  // end of a line from the time before (within 3°)
  const chain = (frames) => {
    const done = [];
    let open = [];
    for (const pts of frames) {
      const next = [];
      for (const p of pts) {
        let best = null, bd = 3;
        for (const l of open) {
          const q = l[l.length - 1], dd = Math.hypot(p[0] - q[0], (((p[1] - q[1] + 540) % 360) - 180) * Math.cos(p[0] * RAD));
          if (dd < bd && !next.includes(l)) { bd = dd; best = l; }
        }
        if (best) { best.push(p); next.push(best); } else next.push([p]);
      }
      for (const l of open) if (!next.includes(l)) done.push(l);
      open = next;
    }
    return [...done, ...open].filter((l) => l.length > 1).map((l) => l.map((p) => p.map(r2)));
  };

  // The limits of a cone's track at the time of g (a and b, a little before
  // and after): the points of its edge, on the sunlit side, where it stops
  // coming in and starts going out over the turning Earth (the envelope of
  // its edges)
  const limitPoints = (g, a, b, sign) => {
    const at = (th) => {
      let z = -Math.sqrt(Math.max(0, 1 - g.x0 * g.x0 - g.y0 * g.y0)), x, y;
      for (let m = 0; m < 3; m++) {
        const r = radius(g, sign, z, th);
        x = g.x0 + r * Math.cos(th);
        y = g.y0 + r * Math.sin(th);
        z = -Math.sqrt(Math.max(0, 1 - x * x - y * y));
      }
      const p = toGeo(g, x, y);
      return { p, kind: p ? (outside(b, p, sign) < outside(a, p, sign) ? 1 : -1) : 0 };
    };
    // samples every 5°, with the terminator found exactly between them (its
    // visible side), then the switches between visible neighbors
    const N = 72, sm = [];
    for (let j = 0; j <= N; j++) {
      const th = (2 * Math.PI * j) / N, q = at(th);
      const last = sm[sm.length - 1];
      if (last && !last.q.kind !== !q.kind) {
        let lo = last.th, hi = th;
        for (let m = 0; m < 25; m++) {
          const mid = (lo + hi) / 2;
          if (!at(mid).kind === !last.q.kind) lo = mid; else hi = mid;
        }
        const tb = last.q.kind ? lo : hi;
        sm.push({ th: tb, q: at(tb) });
      }
      sm.push({ th, q });
    }
    const out = [];
    for (let j = 1; j < sm.length; j++) {
      const A = sm[j - 1], B = sm[j];
      if (!A.q.kind || !B.q.kind || A.q.kind === B.q.kind) continue;
      let lo = A.th, hi = B.th;
      for (let m = 0; m < 25; m++) {
        const mid = (lo + hi) / 2, q = at(mid);
        if (!q.kind) break;
        if (q.kind === A.q.kind) lo = mid; else hi = mid;
      }
      const q = at((lo + hi) / 2);
      if (q.p) out.push(q.p);
    }
    return out;
  };
  const gap = (p, q) => Math.hypot(p[0] - q[0], (((p[1] - q[1] + 540) % 360) - 180) * Math.cos(p[0] * RAD));
  const northness = (g, nN, p) => { const [x, y] = toPlane(g, p); return (x - g.x0) * nN[0] + (y - g.y0) * nN[1]; };
  // every 30 s, every 2 s while the umbra grazes the Earth (the ends of
  // the band, where its two sides close), for four hours each side; for
  // an occultation, steps in which the shadow moves as far (0.005 Earth
  // radii), while it crosses the Earth; the lines of the hours at least
  // three
  let step = 30, span = 4 * 3600, lineStep = 1;
  if (occ) {
    const a = sg(tmax - 30), b = sg(tmax + 30), v = Math.hypot(b.x0 - a.x0, b.y0 - a.y0) / 60;
    step = Math.min(30, Math.max(0.2, 0.005 / v));
    span = Math.min(4 * 3600, (1.3 + radius(sg(tmax), 1, 0)) / v);
    lineStep = [1, 0.5, 0.25, 1 / 6, 1 / 12, 1 / 30, 1 / 60].find((x) => (2 * span) / 3600 / x >= 3) ?? 1 / 60;
  }
  const ts = [], G = [];
  for (let t = tmax - span; t <= tmax + span;) {
    const g = sg(t);
    ts.push(t);
    G.push(g);
    // (and while the edge of the penumbra grazes it, from outside or inside:
    // the ends of the limits and of the curves at sunrise or sunset)
    const r0 = Math.hypot(g.x0, g.y0), L1 = radius(g, 1, 0);
    t += Math.abs(r0 - 1) < radius(g, -1, 0) + 0.03 || Math.abs(r0 - 1 - L1) < 0.03 || Math.abs(r0 - 1 + L1) < 0.03 ? step / 15 : step;
  }
  // At the time t: where the penumbra's edge meets the terminator, the
  // eclipse beginning there (rb) or ending (re) at sunrise or sunset, and
  // where the greatest eclipse is at sunrise or sunset (pts)
  const risesAt = (t) => {
    const g = sg(t), a = sg(t - step / 2), b = sg(t + step / 2);
    // where the penumbra's edge meets the terminator: the eclipse begins or
    // ends there at sunrise or sunset, as the edge comes in or goes out
    const rb = [], re = [];
    for (const p of meet(g, 1)) {
      if (!p) continue;
      (outside(b, p, 1) < outside(a, p, 1) ? rb : re).push(p);
    }
    // the greatest eclipse at sunrise or sunset: on the arc of the
    // terminator inside the penumbra (200 steps along it, however short),
    // where the distance from the axis stops falling
    const L = radius(g, 1, 0), d0 = Math.hypot(g.x0, g.y0), pts = [];
    if (d0 > 1e-9 && d0 < 1 + L && d0 > L - 1) {
      // the arc: around the direction of the axis, half-width w (all of the
      // terminator when the penumbra covers it)
      const c = (1 + d0 * d0 - L * L) / (2 * d0), w = c <= -1 ? Math.PI : Math.acos(Math.max(-1, Math.min(1, c))), th0 = Math.atan2(g.y0, g.x0);
      const slope = (th) => {
        const p = toGeo(g, Math.cos(th) * 0.999999, Math.sin(th) * 0.999999);
        if (!p) return NaN;
        const [xa, ya] = toPlane(a, p), [xb, yb] = toPlane(b, p);
        return Math.hypot(xb - b.x0, yb - b.y0) - Math.hypot(xa - a.x0, ya - a.y0);
      };
      const N = 200;
      let thPrev = th0 - w, prev = slope(thPrev);
      for (let j = 1; j <= N; j++) {
        const th = th0 - w + (2 * w * j) / N, cur = slope(th);
        if (!Number.isNaN(prev) && !Number.isNaN(cur) && (prev < 0) !== (cur < 0)) {
          let lo = thPrev, hi = th, flo = prev;
          for (let m = 0; m < 30; m++) {
            const mid = (lo + hi) / 2, fm = slope(mid);
            if (Number.isNaN(fm)) break;
            if ((fm < 0) === (flo < 0)) { lo = mid; flo = fm; } else hi = mid;
          }
          const p = toGeo(g, Math.cos((lo + hi) / 2) * 0.999999, Math.sin((lo + hi) / 2) * 0.999999);
          if (p) pts.push(p);
        }
        prev = cur;
        thPrev = th;
      }
    }
    return { rb, re, pts };
  };
  // frames of points at the times ts, with more in between where those of
  // two following times do not match (another number, or 0.5° apart): the
  // curves born or ending where they run fast
  const refined = (fn) => {
    const far = (P, Q) => P.length !== Q.length || P.some((p) => !Q.some((q) => gap(p, q) < 0.5));
    const out = [];
    const rec = (t1, F1, t2, F2, depth) => {
      if (depth >= 7 || !far(F1.pts, F2.pts) && !far(F1.rb, F2.rb) && !far(F1.re, F2.re)) return;
      const tm = (t1 + t2) / 2, Fm = fn(tm);
      rec(t1, F1, tm, Fm, depth + 1);
      out.push(Fm);
      rec(tm, Fm, t2, F2, depth + 1);
    };
    let tPrev = ts[0], Fprev = fn(ts[0]);
    out.push(Fprev);
    for (let i = 1; i < ts.length; i++) {
      const F = fn(ts[i]);
      rec(tPrev, Fprev, ts[i], F, 0);
      out.push(F);
      tPrev = ts[i];
      Fprev = F;
    }
    return out;
  };
  const center = [], penN = [], penS = [], bandN = [], bandS = [], riseB = [], riseE = [], riseM = [];
  G.forEach((g, i) => {
    const a = G[Math.max(0, i - 1)], b = G[Math.min(G.length - 1, i + 1)];
    const vx = b.x0 - a.x0, vy = b.y0 - a.y0, vn = Math.hypot(vx, vy), n = [-vy / vn, vx / vn];
    // the side of the north pole of the plane first
    const north = n[1] >= 0 ? 1 : -1, nN = [north * n[0], north * n[1]];
    const central = g.x0 * g.x0 + g.y0 * g.y0 < 1;
    const c = central ? toGeo(g, g.x0, g.y0) : null;
    center.push(c && [...c, (ts[i] - day) / 3600]);
    // the limits of the partial eclipse: of the two points, the one more to
    // the north for the north
    // (of two points, the one more to the north for the north; a single
    // one to the side whose point before is nearer)
    const pl = limitPoints(g, a, b, 1);
    let plN = null, plS = null;
    if (pl.length >= 2) [plN, plS] = northness(g, nN, pl[0]) > northness(g, nN, pl[1]) ? pl : [pl[1], pl[0]];
    else if (pl.length === 1) {
      const lN = penN[penN.length - 1], lS = penS[penS.length - 1];
      const toN = lN && lS ? gap(pl[0], lN) < gap(pl[0], lS) : lN ? true : lS ? false : northness(g, nN, pl[0]) > 0;
      if (toN) plN = pl[0]; else plS = pl[0];
    }
    penN.push(plN);
    penS.push(plS);
    // the band: the limits of the umbra, or where its edge meets the terminator
    // (the points where its edge meets the terminator, followed in time:
    // each side takes the one nearest to its point before, and at first
    // the one more to the north for the north side)
    const ends = meet(g, -1).filter(Boolean);
    // (the limits of the umbra's track wherever they are on the sunlit side,
    // the axis there or not)
    const touch = Math.hypot(g.x0, g.y0) < 1 + radius(g, -1, 0);
    const ul = touch ? limitPoints(g, a, b, -1) : [];
    let uN = null, uS = null;
    if (ul.length === 2) [uN, uS] = northness(g, nN, ul[0]) > northness(g, nN, ul[1]) ? ul : [ul[1], ul[0]];
    else if (ul.length === 1) { if (northness(g, nN, ul[0]) > 0) uN = ul[0]; else uS = ul[0]; }
    const near = (prevP, list) => list.reduce((best, p) => (!best || gap(p, prevP) < gap(best, prevP) ? p : best), null);
    let pN = uN, pS = uS;
    const lastN = bandN[bandN.length - 1], lastS = bandS[bandS.length - 1];
    if (!pN && ends.length) pN = lastN ? near(lastN, ends.filter((p) => p !== pS)) : ends.reduce((a, b) => (northness(g, nN, a) > northness(g, nN, b) ? a : b));
    if (!pS && ends.length) pS = lastS ? near(lastS, ends.filter((p) => p !== pN)) : ends.find((p) => p !== pN) || null;
    bandN.push(pN && pS ? pN : null);
    bandS.push(pN && pS ? pS : null);

  });
  const frames = refined(risesAt);
  for (const F of frames) { riseB.push(F.rb); riseE.push(F.re); riseM.push(F.pts); }
  // runs of points, broken where there is none
  const runs = (arr) => {
    const out = [[]];
    for (const p of arr) {
      if (p) out[out.length - 1].push(p.map(r2));
      else if (out[out.length - 1].length) out.push([]);
    }
    return out.filter((l) => l.length > 1);
  };
  // the band: for each run of times, its north side forward and its south
  // side back, a closed outline
  const band = [];
  let cur = null;
  bandN.forEach((pN, i) => {
    const pS = bandS[i];
    if (pN && pS) {
      if (!cur) band.push((cur = { n: [], s: [] }));
      cur.n.push(pN.map(r2));
      cur.s.push(pS.map(r2));
    } else cur = null;
  });
  // the lines of the hours: the edge of the penumbra at each hour, in pieces
  // coming in (beginning) and going out (end), which share their ends; the
  // ends found exactly, at the terminator too
  const hours = { begin: [], end: [] };
  for (let n = Math.ceil((ts[0] - day) / 3600 / lineStep); n <= Math.floor((ts[ts.length - 1] - day) / 3600 / lineStep); n++) {
    const h = n * lineStep, t = day + h * 3600, g = sg(t), a = sg(t - step), b = sg(t + step);
    const at = (th) => {
      let z = -Math.sqrt(Math.max(0, 1 - g.x0 * g.x0 - g.y0 * g.y0)), x, y;
      for (let m = 0; m < 3; m++) {
        const r = radius(g, 1, z, th);
        x = g.x0 + r * Math.cos(th);
        y = g.y0 + r * Math.sin(th);
        z = -Math.sqrt(Math.max(0, 1 - x * x - y * y));
      }
      const p = toGeo(g, x, y);
      return { p, kind: p && (outside(b, p, 1) < outside(a, p, 1) ? "begin" : "end") };
    };
    const pieces = [];
    let cur = null, prev = at(0), thPrev = 0;
    const open = (kind) => { cur = kind ? { kind, pts: [] } : null; if (cur) pieces.push(cur); };
    open(prev.kind);
    if (cur) cur.pts.push([0, prev.p]);
    for (let j = 1; j <= 360; j++) {
      const th = (j * Math.PI) / 180, q = at(th);
      if (q.kind !== prev.kind) {
        // the boundary between thPrev and th
        let lo = thPrev, hi = th;
        for (let m = 0; m < 30; m++) {
          const mid = (lo + hi) / 2;
          if (at(mid).kind === prev.kind) lo = mid; else hi = mid;
        }
        const left = at(lo), right = at(hi);
        // the point of the boundary, for both sides where they are seen
        const edgePt = left.p ? [lo, left.p] : right.p ? [hi, right.p] : null;
        if (cur && edgePt) cur.pts.push(edgePt);
        open(q.kind);
        if (cur && edgePt) cur.pts.push(edgePt);
      }
      if (cur) cur.pts.push([th, q.p]);
      prev = q;
      thPrev = th;
    }
    // the circle closes: the last piece goes on with the first
    if (pieces.length > 1 && pieces[0].kind && pieces[0].kind === pieces[pieces.length - 1].kind && at(0).kind) {
      const last = pieces.pop();
      pieces[0].pts = [...last.pts, ...pieces[0].pts];
    }
    // more points where they are far apart (near the terminator)
    const far = (p, q) => Math.hypot(p[0] - q[0], (((p[1] - q[1] + 540) % 360) - 180) * Math.cos(p[0] * RAD)) > 0.8;
    const dense = (pts) => {
      const out = [pts[0]];
      const split = (A, B, depth) => {
        if (depth < 8 && far(A[1], B[1])) {
          const th = (A[0] + B[0]) / 2, m = at(th);
          if (m.p) { split(A, [th, m.p], depth + 1); out.push([th, m.p]); split([th, m.p], B, depth + 1); }
        }
      };
      for (let i = 1; i < pts.length; i++) {
        // across 0 the angles go on from 2π
        const A = out[out.length - 1], B = pts[i][0] < A[0] - Math.PI ? [pts[i][0] + 2 * Math.PI, pts[i][1]] : pts[i];
        split(A, B, 0);
        out.push(pts[i]);
      }
      return out.map(([, p]) => p);
    };
    for (const k2 of ["begin", "end"]) {
      const list = pieces.filter((pc) => pc.kind === k2 && pc.pts.length > 1).map((pc) => dense(pc.pts).map((p) => p.map(r2)));
      if (list.length) hours[k2].push([h, list]);
    }
  }
  const g = sg(tmax), rr = Math.hypot(g.x0, g.y0), S = equatorial("sun", tmax, ephemeris);
  // a star: the umbra is the penumbra, no band of its own
  const point = occ && !limbRadius(occ.target);
  const greatest = rr < 1 ? toGeo(g, g.x0, g.y0) : toGeo(g, (g.x0 / rr) * 0.9999, (g.y0 / rr) * 0.9999);
  // fewer points: 0.3° apart at least, the ends kept (the lines are drawn
  // as curves through them)
  const thin = (l) => l.filter((p, i) => {
    if (i === 0 || i === l.length - 1) return true;
    const q = thin.last;
    if (!q || Math.hypot(p[0] - q[0], (((p[1] - q[1] + 540) % 360) - 180) * Math.cos(p[0] * RAD)) >= 0.3) { thin.last = p; return true; }
    return false;
  });
  const lines = (ls) => ls.map((l) => { thin.last = null; return thin(l); });
  // the curves where the eclipse begins and where it ends at sunrise or
  // sunset meet (at the limits): each end of a line of the first goes on to
  // the nearest end of the second, within 2°
  // lines whose ends meet (within 1.5°) made one: the two halves of a
  // curve born where two points start together
  const merge = (ls) => {
    const out = ls.map((l) => l.slice());
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < out.length && !again; i++) {
        for (let j = i + 1; j < out.length && !again; j++) {
          const a = out[i], b = out[j];
          const ways = [[a[a.length - 1], b[0], () => [...a, ...b]], [a[a.length - 1], b[b.length - 1], () => [...a, ...b.slice().reverse()]],
            [a[0], b[b.length - 1], () => [...b, ...a]], [a[0], b[0], () => [...b.slice().reverse(), ...a]]];
          const w = ways.find(([p, q]) => gap(p, q) < 1.5);
          if (w) { out[i] = w[2](); out.splice(j, 1); again = true; }
        }
      }
    }
    return out;
  };
  const joinEnds = (begin0, end0, max0) => {
    const begin = merge(begin0), end = merge(end0), max = merge(max0);
    for (const l of begin) {
      for (const at of [0, l.length - 1]) {
        let best = null, bd = 2;
        for (const m of end) for (const q of [m[0], m[m.length - 1]]) if (gap(l[at], q) < bd) { bd = gap(l[at], q); best = q; }
        if (best && bd > 0) { if (at === 0) l.unshift(best); else l.push(best); }
      }
    }
    return { begin, end, max };
  };
  return {
    center: lines(runs(center)), band: point ? [] : lines(band.map((b) => [...b.n, ...b.s.reverse()])), penN: lines(runs(penN)), penS: lines(runs(penS)),
    begin: hours.begin.map(([h, ls]) => [h, lines(ls)]), end: hours.end.map(([h, ls]) => [h, lines(ls)]),
    rise: joinEnds(lines(chain(riseB)), lines(chain(riseE)), occ ? [] : lines(chain(riseM))),
    greatest, sun: [S.dec, mod360(S.ra - (ephemeris ? ephemeris.siderealTime(tmax, 0) : siderealTime(tmax, 0)) + 180) - 180], t: tmax, step: lineStep, tick: Math.min(0.5, lineStep),
  };
}

// A solar eclipse seen from a place at the time t: the distance between
// the centers of the Sun and the Moon and their apparent radii (degrees)
function solarLocalAt(t, place, ephemeris = null) {
  const m = topocentric("moon", t, place, ephemeris), s = topocentric("sun", t, place, ephemeris);
  return { d: sep(vec(m), vec(s)), moon: Math.asin(1737.4 / m.dist) / RAD, sun: Math.asin(R_SUN / s.dist) / RAD };
}

// the part of the Sun's disk (radius R) that the Moon's (radius r) at the
// distance d covers
function obscuration(R, r, d) {
  if (d >= R + r) return 0;
  if (d <= Math.abs(R - r)) return r >= R ? 1 : (r / R) ** 2;
  const a = r * r * Math.acos((d * d + r * r - R * R) / (2 * d * r)) + R * R * Math.acos((d * d + R * R - r * r) / (2 * d * R))
    - 0.5 * Math.sqrt((-d + r + R) * (d + r - R) * (d - r + R) * (d + r + R));
  return a / (Math.PI * R * R);
}

// The solar eclipse with its greatest phase near t seen from a place: its
// kind there, magnitude, obscuration, the maximum and the contacts (C2, C3
// null when not central there), the altitudes of the Sun at the contacts
// and at the maximum; or null when the Moon does not cover the Sun there
function solarLocal(t, place, ephemeris = null) {
  const max = least((x) => solarLocalAt(x, place, ephemeris).d, t, 3 * 3600), g = solarLocalAt(max, place, ephemeris);
  if (g.d >= g.sun + g.moon) return null;
  const outer = (x) => { const a = solarLocalAt(x, place, ephemeris); return a.d - (a.sun + a.moon); };
  const inner = (x) => { const a = solarLocalAt(x, place, ephemeris); return a.d - Math.abs(a.sun - a.moon); };
  const C1 = zero(outer, max - 4 * 3600, max), C4 = zero(outer, max, max + 4 * 3600);
  const central = g.d < Math.abs(g.sun - g.moon);
  const alt = (x) => (x === null ? null : horizontal("sun", x, place, ephemeris).alt);
  const e = {
    kind: central ? (g.moon > g.sun ? "total" : "annular") : "partial", max, C1, C4,
    C2: central ? zero(inner, C1, max) : null, C3: central ? zero(inner, max, C4) : null,
    magnitude: (g.sun + g.moon - g.d) / (2 * g.sun), obscuration: obscuration(g.sun, g.moon, g.d),
  };
  return { ...e, altC1: alt(e.C1), altMax: alt(max), altC4: alt(e.C4) };
}

// ---------------------------------------------------------------------
// Conjunctions and occultations

// The fastest motions in right ascension (degrees a day), seen from a
// place (the Moon also moves by its parallax as the Earth turns), so that
// steps of the difference over them cannot jump over a conjunction; stars
// barely move, minor planets and comets seldom faster than 5° a day
const RA_SPEED = { moon: 27, sun: 1.3, mercury: 3, venus: 2, mars: 1.2, jupiter: 0.3, saturn: 0.2, uranus: 0.1, neptune: 0.1 };
const raSpeed = (body) => (typeof body === "string" ? RA_SPEED[body] : body.orbits ? 5 : 0.01);
const seenFrom = (body, t, place) => (place ? topocentric(body, t, place) : equatorial(body, t));
// the position angle (degrees) of q from p, from the north through the east
function positionAngle(p, q) {
  const da = q.ra - p.ra;
  return mod360(Math.atan2(sin(da), cos(p.dec) * Math.tan(q.dec * RAD) - sin(p.dec) * cos(da)) / RAD);
}

// The next conjunction in right ascension of the bodies a and b after t,
// seen from the center of the Earth or from a place, within the years
// given: its time and the rate of the difference (degrees a second), the
// declination of a, and b north of a by sep (degrees, south when
// negative); their closest approach (closest) and least separation; or
// null
function conjunctionRA(a, b, t, place = null, years = 200) {
  const f = (x) => mod360(seenFrom(a, x, place).ra - seenFrom(b, x, place).ra + 180) - 180;
  const v = (raSpeed(a) + raSpeed(b)) / 86400, end = t + years * 31557600;
  let x = t, fx = f(x), c = null;
  // steps of the difference over the speed: no conjunction in between
  while (x < end && c === null) {
    const y = x + Math.max(Math.abs(fx), 0.01) / v, fy = f(y);
    if (fx < 0 !== fy < 0 && Math.abs(fx - fy) < 180) c = zero(f, x, y);
    x = y;
    fx = fy;
  }
  if (c === null) return null;
  const A = seenFrom(a, c, place), B = seenFrom(b, c, place);
  const d = (u) => sep(vec(seenFrom(a, u, place)), vec(seenFrom(b, u, place)));
  // the closest approach, near the conjunction: days for the slow planets,
  // months for Uranus and Neptune
  let h = Math.max(0.5, 2 / (v * 86400)) * 86400, closest = least(d, c, h);
  while (Math.abs(closest - c) > 0.9 * h && h < 365 * 86400) closest = least(d, c, h *= 2);
  return { t: c, rate: Math.abs(f(c + 30) - f(c - 30)) / 60, dec: A.dec, sep: B.dec - A.dec, closest, least: d(closest) };
}

// Apparent ecliptic coordinates of date, geocentric or topocentric.
function seenEcliptic(body, t, place) {
  return apparentEcliptic(body, t, place);
}

// The next equality (or 180° difference) of apparent ecliptic longitudes.
// Conjunction also gives the closest approach; opposition the greatest
// separation nearby. The signed conjunction separation is in latitude.
function longitudeEvent(a, b, t, place, years, opposed) {
  const f = (x) => mod360(seenEcliptic(a, x, place).lon - seenEcliptic(b, x, place).lon + (opposed ? 0 : 180)) - 180;
  const v = (raSpeed(a) + raSpeed(b)) / 86400, end = t + years * 31557600;
  let x = t, fx = f(x), c = null;
  while (x < end && c === null) {
    const y = Math.min(end, x + Math.max(Math.abs(fx), 0.01) / v), fy = f(y);
    if ((fx < 0) !== (fy < 0) && Math.abs(fx - fy) < 180) c = zero(f, x, y);
    x = y;
    fx = fy;
  }
  if (c === null) return null;
  const A = seenEcliptic(a, c, place), B = seenEcliptic(b, c, place);
  const d = (u) => sep(vec(seenFrom(a, u, place)), vec(seenFrom(b, u, place)));
  const objective = (u) => opposed ? -d(u) : d(u);
  let h = Math.max(0.5, 2 / (v * 86400)) * 86400, closest = least(objective, c, h);
  while (Math.abs(closest - c) > 0.9 * h && h < 365 * 86400) closest = least(objective, c, h *= 2);
  return { t: c, rate: Math.abs(mod360(f(c + 30) - f(c - 30) + 180) - 180) / 60,
    lat: A.lat, lat2: B.lat, sep: opposed ? d(c) : B.lat - A.lat, closest, least: d(closest) };
}
const conjunction = (a, b, t, place = null, years = 200) => longitudeEvent(a, b, t, place, years, false);
const opposition = (a, b, t, place = null, years = 200) => longitudeEvent(a, b, t, place, years, true);

// A broad catalog prefilter, using J2000 positions, for modern observing
// dates. The lunar belt allows for inclination, parallax and the disk;
// the planetary belt is deliberately generous. This only trims pickers:
// manually entered names still use the full moving-position calculation.
function occultationCandidate(front, ra, dec) {
  const band = front === "moon" ? 8 : ["mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune"].includes(front) ? 15 : null;
  if (band === null || !Number.isFinite(ra) || !Number.isFinite(dec)) return true;
  const eps = 23.4392911;
  const lat = Math.asin(sin(dec) * cos(eps) - cos(dec) * sin(eps) * sin(ra)) / RAD;
  return Math.abs(lat) <= band;
}

// The radii (km) of the bodies in front: the Moon's mean limb, k = 0.2725076
// Earth radii as in the predictions of occultations; the planets
// equatorial; stars, minor planets and comets as points
const limbRadius = (body) => (body === "moon" ? 0.2725076 * R_EARTH : RADIUS[body] ?? 0);
const angularRadius = (body, dist) => Math.asin(Math.min(1, limbRadius(body) / dist)) / RAD;

// The limb of an oblate planet seen at s, toward the point q of the sky,
// as a part of its equatorial radius: an ellipse, its minor axis along the
// pole as seen, b′ = √(b² cos²D + a² sin²D) with D the latitude of the
// Earth from the planet; across the line of the centers, so within 0.05″
// for touching disks
function limbShape(body, s, q, T) {
  const f = FLATTENING[body];
  if (!f) return 1;
  const u = unit(s.ra, s.dec), w = unit(q.ra, q.dec), pole = precessVector(unit(...MOONS[body].pole), T);
  const sinD = -dot(u, pole), b = Math.sqrt((1 - f) ** 2 * (1 - sinD * sinD) + sinD * sinD);
  // the pole and q on the sky, from the planet's center
  const P = pole.map((x, k) => x + sinD * u[k]), Q = w.map((x, k) => x - dot(w, u) * u[k]);
  const n = Math.hypot(...P) * Math.hypot(...Q);
  const c = n > 0 ? dot(P, Q) / n : 0;
  return b / Math.sqrt(c * c + b * b * (1 - c * c));
}

// An occultation seen from a place, near its geocentric closest approach
// at t: the separation of the centers and the radii of the body in front
// (R) and of the other (r) toward each other, in degrees
function occultationAt(target, front, t, place, ephemeris = null) {
  const p = topocentric(target, t, place, ephemeris), o = topocentric(front, t, place, ephemeris), T = centuries(t);
  return {
    d: sep(vec(o), vec(p)), o, p,
    R: angularRadius(front, o.dist) * limbShape(front, o, p, T), r: angularRadius(target, p.dist) * limbShape(target, p, o, T),
  };
}
// Saturn's rings: the outer edge of the A ring (km), in the plane of its
// equator
const RING_A = 136775;
// The nearest and the farthest points of the outer edge of the rings from
// the direction o (degrees): the edge seen from the place, Saturn at s
// (topocentric), around the circle in steps of 4°, then refined
function ringReach(o, s, T) {
  const n = precessVector(unit(...MOONS.saturn.pole), T), h = Math.hypot(n[0], n[1]);
  const e1 = [-n[1] / h, n[0] / h, 0], e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
  const c = vec(s), w = vec(o);
  const d = (a) => sep(w, c.map((x, k) => x + RING_A * (Math.cos(a) * e1[k] + Math.sin(a) * e2[k])));
  const extreme = (sign) => {
    let best = 0;
    for (let k = 1; k < 90; k++) if (sign * d(k * Math.PI / 45) < sign * d(best)) best = k * Math.PI / 45;
    // golden section, to 0.01° along the edge
    let a = best - Math.PI / 45, b = best + Math.PI / 45;
    while (b - a > 2e-4) {
      const m1 = a + (b - a) * 0.382, m2 = a + (b - a) * 0.618;
      if (sign * d(m1) < sign * d(m2)) b = m2; else a = m1;
    }
    return sign * d((a + b) / 2);
  };
  return { near: extreme(1), far: -extreme(-1) };
}

function occultationLocal(target, front, t, place, ephemeris = null) {
  const at = (x) => occultationAt(target, front, x, place, ephemeris);
  // the parallax of the Moon shifts the time by up to two hours, and it
  // passes a star in up to two hours more; the planets take minutes
  const h = front === "moon" ? 4 * 3600 : 12 * 3600;
  const max = least((x) => at(x).d, t, h), g = at(max);
  if (g.o.dist > g.p.dist) return null;
  // Saturn's rings: they reach out to 2.3 times its radius, and may be
  // covered without the globe
  const rings = target === "saturn";
  const reach = (x) => { const a = at(x); return { ...ringReach(a.o, a.p, centuries(x)), R: a.R }; };
  const G = rings ? reach(max) : null;
  if (g.d >= g.R + g.r && !(rings && G.near < G.R)) return null;
  const outer = (x) => { const a = at(x); return a.d - (a.R + a.r); };
  const inner = (x) => { const a = at(x); return a.d - Math.abs(a.R - a.r); };
  const hit = g.d < g.R + g.r;
  const C1 = hit ? zero(outer, max - h, max) : null, C4 = hit ? zero(outer, max, max + h) : null;
  const full = hit && g.r > 0 && g.d < Math.abs(g.R - g.r);
  const C2 = full ? zero(inner, C1, max) : null, C3 = full ? zero(inner, max, C4) : null;
  // the rings: their first and last contacts (the nearest point of the
  // edge on the limb), and while they are wholly covered (the farthest)
  const ringOut = (x) => { const a = reach(x); return a.near - a.R; };
  const ringIn = (x) => { const a = reach(x); return a.far - a.R; };
  const R1 = rings ? zero(ringOut, max - h, max) : null, R4 = rings ? zero(ringOut, max, max + h) : null;
  const ringsFull = rings && G.far < G.R;
  const R2 = ringsFull ? zero(ringIn, R1, max) : null, R3 = ringsFull ? zero(ringIn, max, R4) : null;
  const rate = (f, x) => (x === null ? null : Math.abs(f(x + 5) - f(x - 5)) / 10);
  // where on the limb it goes in and out (its center, at the first and the
  // last contacts), and whether the Sun lights the limb there
  const first = R1 ?? C1, last = R4 ?? C4;
  const pa = (x) => { const a = at(x); return positionAngle(a.o, a.p); };
  const sunPA = (x) => positionAngle(topocentric(front, x, place, ephemeris), topocentric("sun", x, place, ephemeris));
  const lit = (x) => cos(pa(x) - sunPA(x)) > 0;
  return {
    max, C1, C2, C3, C4, R1, R2, R3, R4, first, last, least: g.d, R: g.R, r: g.r, covers: g.R > g.r,
    rates: { C1: rate(outer, C1), C2: rate(inner, C2), C3: rate(inner, C3), C4: rate(outer, C4), R1: rate(ringOut, R1), R2: rate(ringIn, R2), R3: rate(ringIn, R3), R4: rate(ringOut, R4) },
    paIn: pa(first), paOut: pa(last), litIn: lit(first), litOut: lit(last),
  };
}

// The next occultation of target by the body in front (the Moon or a
// planet) after t seen from a place, above the horizon or not, within the
// years given: the times of the contacts (C1, C4 the outer ones; C2, C3
// the inner ones, null for a star or when it is not wholly covered; for
// Saturn also those of its rings, R1… R4, and C1… C4 null when only the
// rings are covered), the first and the last of them, their rates
// (degrees a second), the position angles on the limb where the target
// goes in and out and whether the Sun lights the limb there; or
// null. The conjunctions in right ascension, then their geocentric closest
// approach within the parallax, then the place. Without a place, find
// the greatest phase globally and verify contacts at a point under the
// shadow (or nearest its axis when the axis misses the Earth), returning
// only { max, covers }; contact times and limb angles depend on a place.
function occultation(target, front, t, place, years) {
  const end = t + years * 31557600;
  for (let u = t; u < end;) {
    const c = conjunctionRA(front, target, u, null, (end - u) / 31557600);
    if (c === null) return null;
    const g = (x) => sep(vec(equatorial(front, x)), vec(equatorial(target, x)));
    const tg = least(g, c.t, (front === "moon" ? 0.3 : 2) * 86400);
    const o = equatorial(front, tg), p = equatorial(target, tg);
    const parallax = Math.asin(R_EARTH / o.dist) / RAD - Math.asin(Math.min(1, R_EARTH / p.dist)) / RAD;
    const reach = target === "saturn" ? Math.asin(RING_A / p.dist) / RAD : angularRadius(target, p.dist);
    if (g(tg) < parallax + angularRadius(front, o.dist) + reach + 0.01) {
      if (!place) {
        const occ = { target, front };
        const max = least((x) => { const s = shadowGeometry(x, occ); return Math.hypot(s.x0, s.y0); }, tg, 3 * 3600);
        const s = shadowGeometry(max, occ), scale = Math.max(1, Math.hypot(s.x0, s.y0) / 0.999999);
        const point = shadowGeo(s, s.x0 / scale, s.y0 / scale);
        const e = occultationLocal(target, front, max, point);
        if (e && e.first !== null && e.last !== null && max > t) return { max, covers: e.covers };
      } else {
        const e = occultationLocal(target, front, tg, place);
        if (e && e.first !== null && e.last !== null && e.last > t) return e;
      }
    }
    u = c.t + 86400;
  }
  return null;
}

// The track on the Earth of an occultation of target by the body in front
// with its local maximum near t (eclipseTrack, with the shadow's axis
// nearest to the Earth's center then)
function occultationTrack(target, front, t, ephemeris = null) {
  const occ = { target, front };
  const tmax = least((x) => { const g = shadowGeometry(x, occ, ephemeris); return Math.hypot(g.x0, g.y0); }, t, 3 * 3600);
  return eclipseTrack(tmax, occ, ephemeris);
}

// Local sidereal time in degrees (apparent: with the equation of the
// equinoxes)
function siderealTime(t, lon) {
  return apparentFrame(centuries(t)).sidereal(jdOf(t), lon);
}

// ---------------------------------------------------------------------
// Equinoxes and solstices: k = 0 March equinox, 1 June solstice,
// 2 September equinox, 3 December solstice. The moment the Sun's apparent
// longitude (of the date, with nutation and aberration) reaches 90k°,
// solved from a nominal Gregorian date, for the years −13000 to 16999
// (the span of longterm.js; the event nearest that date when the calendar
// has drifted from the seasons)

const SEASON_DATES = [[2, 20], [5, 21], [8, 22], [11, 21]];   // month (0–11), day

// The Unix time (UT) of an equinox or solstice, or null out of range
function season(year, k) {
  if (!(Number.isInteger(year) && year >= -13000 && year <= 16999)) return null;
  const d = new Date(0); d.setUTCFullYear(year, ...SEASON_DATES[k]); d.setUTCHours(12);
  let jd = d.getTime() / 864e5 + 2440587.5;   // TT
  for (let i = 0; i < 20; i++) {
    const lon = planetEcliptic("sun", (jd - 2451545) / 36525).lon;
    // 0.9856° a day, from 0.953 in July to 1.019 in January
    const step = ((lon - 90 * k + 540) % 360 - 180) / 0.9856;
    jd -= step;
    if (Math.abs(step) < 1e-7) break;
  }
  return unixOfTT(jd);
}

// The apparent longitude of the Sun (degrees) at the Unix time t
const solarLongitude = (t) => planetEcliptic("sun", centuries(t)).lon;

// Geometric geocentric solar longitude in the fixed J2000 ecliptic. Meteor
// stream reference longitudes use this frame, rather than the moving equinox
// and apparent longitude used for seasons. Undo precession with the transpose
// of its orthogonal matrix, then rotate the J2000 equator to its ecliptic.
export function solarLongitudeJ2000(t) {
  const T = centuries(t), p = heliocentric('earth', T).map((x) => -x);
  const e = nutation(T).eps0 * RAD, e0 = 23.439291111 * RAD;
  const q = [p[0], p[1] * Math.cos(e) - p[2] * Math.sin(e), p[1] * Math.sin(e) + p[2] * Math.cos(e)];
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((axis) => dot(precessVector(axis, T), q));
  return mod360(Math.atan2(v[1] * Math.cos(e0) + v[2] * Math.sin(e0), v[0]) / RAD);
}

export { MOON_RADIUS, planetDisk, greatestElongation, conjunction, opposition, occultationCandidate, occultation, occultationLocal, occultationTrack, orbitPosition, orbitAge, orbitDrift, orbitLimits, orbitRange, orbitYears, satellitePosition, satellitePasses, horizonRefraction, aspect, magnitude, diameter, transit, moons, moonsInRange, moonSpan, moonOrientation, moonEvents, planetOf, lunarEclipse, lunarDiagram, earthShadow, moonDisk, solarEclipse, shadowAt, solarLocal, eclipseTrack, shadowMap, solarContacts, solarPhase, elongation, solarLongitude, equatorial, topocentric, ecliptic, centuries, unixOfTT, nutation, horizontal, riseSet, crossing, nextPhase, moonPhase, siderealTime, season, hourAngle, deltaT, deltaTError };

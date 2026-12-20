// What a direction on the horizon pointed to: an alignment search. From a
// place, an azimuth and the apparent altitude of the horizon there, the
// declination the direction marks (archaeo.js: the refraction taken off),
// with its uncertainty; then, over a span of years, the Sun, the Moon and
// the bright stars that rose (an eastern azimuth) or set (a western one)
// there.
//
// - The Sun: at a solstice when the declination is the obliquity's (the
//   years when it was), otherwise on two days a year, given by the Sun's
//   longitude: an equinox, a cross-quarter day, or so many days from a
//   solstice. Its disc counts: the direction may mark its first gleam.
// - The Moon: its declination reaches ±(ε + 5.29°) at a major standstill
//   and ±(ε − 5.29°) at a minor one (5.29°: the inclination of its orbit at
//   its greatest, as the standstills' extremes of archaeo.js show), and any
//   declination between in some years of the 18.6-year cycle. With its
//   parallax and its disc.
// - Stars: those of the IAU's names to a magnitude, their declinations
//   with precession and space motion, and the years when they were within
//   the window. Where they are first seen rising or last seen setting: a
//   star is lost in the haze near the horizon, and a first-magnitude star
//   is first seen some 2.5° up (its extinction angle), by then several
//   degrees of azimuth from where it rose.
//
// A match is a coincidence of directions, not evidence of intent: with
// enough stars and years, some star fits almost any azimuth.

import { equatorial, apparentFrame } from './astro.js';
import { horizonDeclination } from './archaeo.js';
import { heliacalConditions, visibleAltitude } from './heliacal.js';
import { STARS } from './catalog.js';
import { CHART_STARS } from './stardata.js';

const RAD = Math.PI / 180;
// the Moon's greatest inclination, mean parallax and semidiameters
const MOON_I = 5.29, MOON_PARALLAX = 0.951, MOON_SD = 0.259, SUN_SD = 0.267;
const timeOfYear = (y) => { const d = new Date(0); d.setUTCFullYear(Math.round(y), 6, 1); return d.getTime() / 1000; };
// the mean obliquity (degrees) at a year
export const obliquity = (y) => apparentFrame((y - 2000) / 100).eps / RAD;

// The direction's declination and its uncertainty (degrees): from the
// errors of the azimuth and of the horizon's altitude, and the refraction
// near the horizon (0.15°); for the Moon with its parallax. slope: how the
// declination changes with the altitude (for a disc's limb).
export function directionDeclination(az, alt, lat, { height = 0, sigmaAz = 0.1, sigmaAlt = 0.1, parallax = 0 } = {}) {
  const f = (a, h) => horizonDeclination(a, h, lat, { height, parallax });
  const dec = f(az, alt), e = 1e-4;
  const dAz = (f(az + e, alt) - f(az - e, alt)) / (2 * e), dAlt = (f(az, alt + e) - f(az, alt - e)) / (2 * e);
  return { dec, sigma: Math.hypot(dAz * sigmaAz, dAlt * Math.hypot(sigmaAlt, 0.15)), slope: dAlt };
}

// The bright named stars (those of the chart: not the pulsars and the
// planetary hosts the IAU has named), to a magnitude; a companion (within
// 1′ of a brighter star, as Toliman of Rigil Kentaurus) goes with it
const CHART_NAMES = new Set(CHART_STARS.map((s) => s[9]).filter(Boolean));
const near = (a, b) => Math.abs(a.dec - b.dec) < 1 / 60 && Math.abs(((a.ra - b.ra + 540) % 360) - 180) * Math.cos(a.dec * RAD) < 1 / 60;
const STAR_OBJECTS = STARS.filter((s) => CHART_NAMES.has(s[0]))
  .map(([name, ra, dec, pmra, pmdec, plx, rv, mag]) => ({ name, ra, dec, pmra, pmdec, plx, rv, mag, kind: 'star' }))
  .filter((s, _, all) => !all.some((o) => o !== s && o.mag < s.mag && near(o, s)));
export const alignmentStars = (limit) => STAR_OBJECTS.filter((s) => s.mag <= limit);

// The spans of years within [from, to] when f(y) (a declination) is within
// [lo, hi]: sampled every step years, more finely where it could enter (it
// moves at most rate degrees a year), the edges to a year. Each span with
// its year of best match (nearest to the window's center).
function spans(f, lo, hi, from, to, step = 200, rate = 0.007) {
  const mid = (lo + hi) / 2, half = (hi - lo) / 2, inside = (y) => Math.abs(f(y) - mid) <= half;
  const years = [];
  for (let y = from; y < to + step; y += step) {
    const a = y, b = Math.min(y + step, to);
    if (b < a) break;
    // could it be within between a and b?
    const da = Math.abs(f(a) - mid) - half, db = Math.abs(f(b) - mid) - half;
    if (da > rate * (b - a) && db > rate * (b - a) && da + db > rate * (b - a)) continue;
    for (let x = Math.ceil(a); x <= b; x += Math.max(1, Math.floor((b - a) / 50))) years.push(x);
    years.push(b);
  }
  const unique = [...new Set(years)].sort((a, b) => a - b), out = [];
  let open = null;
  // refine each edge between two samples to the year, by bisection
  const edge = (a, b) => { while (b - a > 1) { const m = Math.floor((a + b) / 2); if (inside(m) === inside(a)) a = m; else b = m; } return inside(a) ? a : b; };
  for (let i = 0; i < unique.length; i++) {
    const y = unique[i], ok = inside(y), prev = unique[i - 1];
    if (ok && !open) open = { from: prev !== undefined && prev >= y - 1 - step && !inside(prev) ? edge(prev, y) : y };
    if (!ok && open) { open.to = edge(prev, y); out.push(open); open = null; }
  }
  if (open) { open.to = unique.at(-1); out.push(open); }
  for (const s of out) {
    let best = s.from, gap = Infinity;
    for (let y = s.from; y <= s.to; y += Math.max(1, Math.floor((s.to - s.from) / 100))) {
      const g = Math.abs(f(y) - mid);
      if (g < gap) { gap = g; best = y; }
    }
    s.best = best; s.offset = f(best) - mid;
  }
  return out;
}

// The Sun's days for a declination, in words: its longitudes λ (sin δ =
// sin ε sin λ) and l = 180° − λ, by the nearest solstice or equinox, in days
// (the Sun moves about a degree a day). With cross: near a cross-quarter
// day (45° from both).
export function sunDays(dec, eps) {
  const s = Math.sin(dec * RAD) / Math.sin(eps * RAD);
  if (Math.abs(s) > 1) return null;
  const l = Math.asin(s) / RAD, d = Math.round(Math.abs(l)), north = l >= 0;
  const cross = Math.abs(Math.abs(l) - 45) < 4;
  if (d === 0) return { text: 'at the equinoxes', cross: false };
  if (Math.abs(l) <= 45) return { text: north ? `about ${d} days after the March equinox and ${d} before the September one` : `about ${d} days before the March equinox and ${d} after the September one`, cross };
  const e = 90 - d;
  if (e === 0) return { text: `at the ${north ? 'June' : 'December'} solstice`, cross: false };
  return { text: `about ${e} days before and after the ${north ? 'June' : 'December'} solstice`, cross };
}

// The search. az, alt (apparent, degrees); place [lat, lon, height];
// years from, to; options: sigmaAz, sigmaAlt (degrees), the window in
// sigmas (2), the stars' limiting magnitude (2), and seen (true: the stars
// where first or last seen; false: where they cross the horizon). Returns
// { dec, sigma, moonDec, rising, matches: [{ body, what, from, to, best,
// offset (degrees, the body's declination less the direction's then),
// decl (the body's declination then), alt (a star's, where seen) }] }, the
// Sun's and the Moon's first.
export function alignmentSearch(az, alt, place, { from = -3000, to = 2000, sigmaAz = 0.1, sigmaAlt = 0.1, window = 2, magnitude: limit = 2, seen = true } = {}) {
  const lat = place[0], height = place[2] || 0;
  const rising = ((az % 360) + 360) % 360 < 180;
  const point = directionDeclination(az, alt, lat, { height, sigmaAz, sigmaAlt });
  const half = window * point.sigma, matches = [];
  const verb = rising ? 'rise' : 'set', side = rising ? 'sunrise' : 'sunset';
  // the Sun: its disc may touch the point
  const sunHalf = half + SUN_SD * Math.abs(point.slope), lo = point.dec - sunHalf, hi = point.dec + sunHalf;
  const solstice = point.dec > 0 ? 'June' : 'December', sign = point.dec > 0 ? 1 : -1;
  for (const s of spans((y) => sign * obliquity(y), lo, hi, from, to)) matches.push({ body: 'Sun', what: `${solstice} solstice ${side}`, decl: point.dec + s.offset, ...s });
  if (Math.abs(point.dec) < obliquity((from + to) / 2) - sunHalf) {
    const mid = (from + to) / 2, days = Math.abs(point.dec) <= sunHalf ? { text: 'at the equinoxes', cross: false } : sunDays(point.dec, obliquity(mid));
    matches.push({ body: 'Sun', what: `${side} ${days.text}${days.cross ? ' (near the cross-quarter days)' : ''}`, from, to, best: mid, offset: 0, decl: point.dec });
  }
  // the Moon, with its parallax: the declination of its center there
  const moon = directionDeclination(az, alt, lat, { height, sigmaAz, sigmaAlt, parallax: MOON_PARALLAX });
  const moonHalf = window * moon.sigma + MOON_SD * Math.abs(moon.slope), mlo = moon.dec - moonHalf, mhi = moon.dec + moonHalf;
  const msign = moon.dec > 0 ? 1 : -1, north = moon.dec > 0 ? 'northern' : 'southern';
  for (const [kind, f] of [['major', (y) => msign * (obliquity(y) + MOON_I)], ['minor', (y) => msign * (obliquity(y) - MOON_I)]]) {
    for (const s of spans(f, mlo, mhi, from, to)) matches.push({ body: 'Moon', what: `Moon${verb === 'rise' ? 'rise' : 'set'} at the ${north} limit of a ${kind} standstill`, decl: moon.dec + s.offset, ...s });
  }
  const eps = obliquity((from + to) / 2);
  if (Math.abs(moon.dec) > eps - MOON_I + moonHalf && Math.abs(moon.dec) < eps + MOON_I - moonHalf) {
    matches.push({ body: 'Moon', what: `Moon${verb === 'rise' ? 'rise' : 'set'} in some years of its 18.6-year cycle`, from, to, best: (from + to) / 2, offset: 0, decl: moon.dec });
  }
  // the stars: where they are first seen rising (last seen setting), at
  // their extinction angle above a lower horizon (heliacal.js: Schaefer's
  // model, a dark moonless night, clear air), which the clarity of the air
  // moves by about a fifth (seen: false, where they cross the horizon)
  const air = heliacalConditions({ height });
  for (const star of alignmentStars(limit)) {
    const above = seen ? visibleAltitude(star.mag, lat, air) : -Infinity;
    if (above === null) continue;
    const high = above > alt, at = high ? above : alt;
    const p = high ? directionDeclination(az, at, lat, { height, sigmaAz, sigmaAlt: Math.hypot(sigmaAlt, 0.2 * above) }) : point;
    const w = window * p.sigma, f = (y) => equatorial(star, timeOfYear(y)).dec;
    const mag = star.mag.toFixed(1).replace(/^-0\.0$/, '0.0').replace('-', '−');
    const note = high ? `, ${rising ? 'first' : 'last'} seen ${at.toFixed(1)}° high` : '';
    for (const s of spans(f, p.dec - w, p.dec + w, from, to)) matches.push({ body: star.name, what: `${star.name} ${verb}s (magnitude ${mag}${note})`, mag: star.mag, alt: at, decl: p.dec + s.offset, ...s });
  }
  return { dec: point.dec, sigma: point.sigma, moonDec: moon.dec, rising, matches };
}

// The skyline's declinations: at each azimuth (every step degrees) the
// skyline's apparent altitude (skyline(az), degrees) and the declinations
// it marks, of a point (the Sun's center, a star) and of the Moon's center
// (its mean parallax). { az, alt, dec, moon } arrays.
export function skylineDeclinations(skyline, lat, height = 0, step = 0.5) {
  const n = Math.round(360 / step), az = new Float64Array(n), alt = new Float64Array(n), dec = new Float64Array(n), moon = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    az[i] = i * step; alt[i] = skyline(az[i]);
    dec[i] = horizonDeclination(az[i], alt[i], lat, { height });
    moon[i] = horizonDeclination(az[i], alt[i], lat, { height, parallax: MOON_PARALLAX });
  }
  return { az, alt, dec, moon, step };
}

// The declinations of reference in a year: the Sun's center at the
// solstices, the equinoxes and the cross-quarter days (45° of longitude
// from both), and the Moon's center at the limits of the major and minor
// standstills
export function referenceLines(year) {
  const eps = obliquity(year), cross = Math.asin(Math.sin(eps * RAD) * Math.SQRT1_2) / RAD;
  return [
    { key: 'june', name: 'June solstice', dec: eps, moon: false },
    { key: 'may', name: 'May and August cross-quarters', dec: cross, moon: false },
    { key: 'equinox', name: 'Equinoxes', dec: 0, moon: false },
    { key: 'november', name: 'November and February cross-quarters', dec: -cross, moon: false },
    { key: 'december', name: 'December solstice', dec: -eps, moon: false },
    { key: 'major-north', name: 'Major standstill, north', dec: eps + MOON_I, moon: true },
    { key: 'minor-north', name: 'Minor standstill, north', dec: eps - MOON_I, moon: true },
    { key: 'minor-south', name: 'Minor standstill, south', dec: -(eps - MOON_I), moon: true },
    { key: 'major-south', name: 'Major standstill, south', dec: -(eps + MOON_I), moon: true },
  ];
}

// Where the skyline marks a declination: the azimuths (interpolated) where
// its declination (the Moon's, for a line of the Moon) crosses it, each
// with the skyline's altitude there and whether it is a rising (east)
export function skylineCrossings(s, line) {
  const d = line.moon ? s.moon : s.dec, n = d.length, out = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = d[i] - line.dec, b = d[j] - line.dec;
    if (a === 0 || (a < 0) !== (b < 0)) {
      const u = a === 0 ? 0 : a / (a - b), az = (s.az[i] + u * s.step) % 360;
      out.push({ az, alt: s.alt[i] + u * (s.alt[j] - s.alt[i]), rising: az < 180 });
    }
  }
  return out;
}

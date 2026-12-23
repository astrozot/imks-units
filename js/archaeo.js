// Archaeoastronomy: risings and settings over a real horizon (a skyline
// from the terrain, or a level horizon at some altitude), with their
// azimuths; the declination a point of the horizon marks, and the azimuths
// where a declination rises and sets; the Moon's standstills. Shared by
// the calculator (sky.js) and Coelum (its events and its rise and set).
//
// Altitudes of the horizon are apparent (as seen and as surveyed), so the
// refraction is added to the bodies: the ray-traced standard atmosphere of
// refraction.js for the eye's height, faded below −3°, as in the sky.
// Azimuths are from the north through the east, in degrees.

import { horizontal, equatorial, deltaT, unixOfTT } from './astro.js';
import { refractionAt, standardTable, apparentElevation } from './refraction.js';

const RAD = Math.PI / 180, DAY = 86400;
const mod360 = (x) => ((x % 360) + 360) % 360;
// the refraction (degrees) to add to a true altitude; settings: through a
// standard atmosphere from that air at the eye ({ temperature °C, pressure
// hPa }; {}: 10 °C, the pressure of the elevation), whatever the sky shows
export function refraction(alt, height = 0, settings = null) {
  const a = Math.max(alt, -3), r = settings ? apparentElevation(standardTable(height, settings), a * RAD) / RAD - a : refractionAt(a, height);
  return alt >= -3 ? r : r * Math.max(0, (alt + 10) / 7);
}
// the true altitude whose apparent altitude is alt
export function unrefract(alt, height = 0) {
  let h = alt;
  for (let i = 0; i < 20; i++) {
    const next = alt - refraction(h, height);
    if (Math.abs(next - h) < 1e-9) return next;
    h = next;
  }
  return h;
}
// the horizon as a function of the azimuth: a skyline, or a level horizon
const horizonOf = (horizon) => (typeof horizon === 'function' ? horizon : () => Number(horizon) || 0);
// which part of a disc: its upper limb (the first or last gleam), its
// center, or its lower limb (the whole disc above the horizon)
const LIMBS = { upper: 1, center: 0, lower: -1 };
const limbOf = (limb) => {
  if (!(limb in LIMBS)) throw new Error(`limb: "upper", "center" or "lower", not ${limb}`);
  return LIMBS[limb];
};
// the radii (km) of the discs whose limbs count
const RADII = { sun: 695700, moon: 1737.4 };
const semidiameter = (body, dist) => (RADII[body] ? Math.asin(RADII[body] / dist) / RAD : 0);

// How far the limb of a body stands above the horizon (degrees, apparent)
// at the time t, and where it is
function clearance(body, t, place, horizon, k, settings) {
  const h = horizontal(body, t, place);
  const limb = h.alt + k * semidiameter(body, h.dist), alt = limb + refraction(limb, place[2] || 0, settings);
  return { above: alt - horizon(h.az), az: h.az, alt, dist: h.dist };
}

// The first rising (or setting) of a body after t, within span seconds,
// over a horizon (degrees, or a function of the azimuth), of its upper
// limb, center or lower limb: { t, az, alt } (alt the apparent altitude
// of the horizon there), or null. Over a skyline the body may set behind
// a peak and reappear: each appearance is a rising.
export function horizonEvent(body, t, place, rising, { horizon = 0, limb = 'upper', span = 2 * DAY, settings = null } = {}) {
  const sky = horizonOf(horizon), k = limbOf(limb);
  const f = (x) => clearance(body, x, place, sky, k, settings).above;
  // a level horizon: ten-minute steps, as for the usual rise and set; a
  // skyline: two minutes, not to step over a notch
  const step = typeof horizon === 'function' ? 120 : 600;
  let a = t, fa = f(a);
  for (let b = t + step; b <= t + span; b += step) {
    const fb = f(b);
    if (rising ? fa < 0 && fb >= 0 : fa >= 0 && fb < 0) {
      let lo = a, hi = b;
      while (hi - lo > 0.05) {
        const m = (lo + hi) / 2;
        if ((f(m) < 0) === rising) lo = m; else hi = m;
      }
      const x = (lo + hi) / 2, c = clearance(body, x, place, sky, k, settings);
      return { t: x, az: c.az, alt: sky(c.az) };
    }
    a = b; fa = fb;
  }
  return null;
}

// The declination (degrees) that a point of the horizon marks: its
// azimuth and apparent altitude, seen from a latitude, the refraction
// taken off (for an eye at height metres). With the horizontal parallax
// of a body (the Moon's, 0.95° on average), the geocentric declination of
// that body when its center is there.
export function horizonDeclination(az, alt, lat, { height = 0, parallax = 0 } = {}) {
  // the geocentric altitude g, its parallax lowering it by π cos g
  const seen = unrefract(alt, height);
  let h = seen;
  for (let i = 0; i < 20 && parallax; i++) h = seen + parallax * Math.cos(h * RAD);
  const s = Math.sin(lat * RAD) * Math.sin(h * RAD) + Math.cos(lat * RAD) * Math.cos(h * RAD) * Math.cos(az * RAD);
  return Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
}

// Where a declination rises or sets over a horizon: the point whose
// declination it is (horizonDeclination), on the side where it crosses
// upward (rising) or downward. Along the diurnal circle from its lowest
// point: the first appearance over the skyline (the first gleam), or the
// last disappearance; a body of that semidiameter and parallax (degrees),
// its upper limb, center or lower limb. { az, alt } (alt the horizon's
// apparent altitude there), or null if the declination never crosses it.
export function declinationEvent(dec, lat, rising, { horizon = 0, limb = 'center', semidiameter: s = 0, parallax = 0, height = 0, settings = null } = {}) {
  const sky = horizonOf(horizon), k = limbOf(limb) * s;
  const sl = Math.sin(lat * RAD), cl = Math.cos(lat * RAD), sd = Math.sin(dec * RAD), cd = Math.cos(dec * RAD);
  // at the hour angle H (degrees): the apparent altitude of the limb above
  // the horizon, and the azimuth
  const at = (H) => {
    const ch = Math.cos(H * RAD), sh = Math.sin(H * RAD);
    let alt = Math.asin(Math.max(-1, Math.min(1, sl * sd + cl * cd * ch))) / RAD;
    const az = mod360(Math.atan2(-cd * sh, sd * cl - cd * sl * ch) / RAD);
    alt -= parallax * Math.cos(alt * RAD);
    alt += k;
    alt += refraction(alt, height, settings);
    return { above: alt - sky(az), az };
  };
  // rising: from the lowest point (H = −180°) forward; setting: from the
  // lowest point (H = 180°) backward, the time reversed
  const dir = rising ? 1 : -1, H0 = -180 * dir, step = typeof horizon === 'function' ? 0.25 : 2;
  let a = H0, fa = at(a).above;
  for (let i = 1; i * step <= 360; i++) {
    const b = H0 + dir * i * step, fb = at(b).above;
    if (fa < 0 && fb >= 0) {
      let lo = a, hi = b;
      for (let j = 0; j < 50; j++) {
        const m = (lo + hi) / 2;
        if (at(m).above < 0) lo = m; else hi = m;
      }
      const az = at((lo + hi) / 2).az;
      return { az, alt: sky(az) };
    }
    a = b; fa = fb;
  }
  return null;
}

// ---------------------------------------------------------------------
// The lunar standstills

// The Moon's orbit turns, its node going round the ecliptic backward in
// 18.6 years. With the ascending node at the equinox (a major standstill)
// its inclination adds to the obliquity, and in a month the Moon reaches
// declinations of ±(ε + i), 28.7° today; with the node at 180° (a minor
// standstill) only ±(ε − i), 18.3°. Each is dated by the mean node of
// Chapront et al. (2002), and its extremes are the Moon's apparent
// geocentric declination itself, month by month for 550 days either side:
// for a major standstill the greatest, north and south, for a minor one
// the least of the monthly extremes.
const jdOf = (t) => t / DAY + 2440587.5 + deltaT(1970 + t / 31557600) / DAY;
const timeOf = unixOfTT;
function meanNode(jd) {
  const T = (jd - 2451545) / 36525;
  return mod360(125.0445479 - 1934.1362891 * T + 0.0020754 * T * T + T ** 3 / 467441 - T ** 4 / 60616000);
}
// the time (TT Julian day) near jd when the mean node reaches target
function nodeAt(jd, target) {
  for (let i = 0; i < 20; i++) {
    const step = ((meanNode(jd) - target + 540) % 360 - 180) / -0.0529539;
    jd -= step;
    if (Math.abs(step) < 1e-6) break;
  }
  return jd;
}
const moonDec = (t) => equatorial('moon', t).dec;
// the extreme of sign × declination within a day of t, by golden sections
function decExtreme(t, sign) {
  let a = t - DAY, b = t + DAY;
  for (let i = 0; i < 40; i++) {
    const m1 = b - 0.618034 * (b - a), m2 = a + 0.618034 * (b - a);
    if (sign * moonDec(m1) > sign * moonDec(m2)) b = m2; else a = m1;
  }
  const x = (a + b) / 2;
  return { t: x, dec: moonDec(x) };
}
// The monthly extremes (sign 1: north, −1: south) from a to b, from the
// declinations sampled daily from a − 1 day (samples, or sampled here);
// with keep(sampled, all sampled), only those that may matter are refined
// (a daily sample is within 0.2° of its extreme).
export function monthlyExtremes(a, b, sign, keep = () => true, samples = null) {
  samples ??= Array.from({ length: Math.floor((b - a) / DAY) + 3 }, (_, i) => moonDec(a + (i - 1) * DAY));
  const found = [];
  for (let i = 1; i + 1 < samples.length; i++) {
    const [p, q, r] = [samples[i - 1], samples[i], samples[i + 1]].map((x) => sign * x);
    if (q >= p && q > r) found.push([a + (i - 1) * DAY, q]);
  }
  return found.filter(([, v]) => keep(v, found)).map(([t]) => decExtreme(t, sign)).filter((e) => e.t >= a && e.t <= b);
}
const STANDSTILL_WINDOW = 550 * DAY;
// The standstill whose node passage is the first after t: { kind ("major"
// or "minor"), t (the mean node at 0° or 180°), north, south: { t, dec } },
// times in seconds (UTC); null outside years −13000 to 16999.
export function lunarStandstill(t) {
  const jd = jdOf(t);
  // the next passage of the node at 0° or 180° (they alternate every 9.3
  // years); the node moves back 0.053° a day
  let best = null;
  for (const [kind, target] of [['major', 0], ['minor', 180]]) {
    let x = nodeAt(jd, target);
    while (x <= jd) x += 6798.38;
    while (x - 6798.38 > jd) x -= 6798.38;
    x = nodeAt(x, target);
    if (x <= jd) x = nodeAt(x + 6798.38, target);
    if (!best || x < best.jd) best = { kind, jd: x };
  }
  const node = timeOf(best.jd);
  if (!(new Date(node * 1000).getUTCFullYear() >= -13000 && new Date(node * 1000).getUTCFullYear() <= 16999)) return null;
  const a = node - STANDSTILL_WINDOW, b = node + STANDSTILL_WINDOW;
  const major = best.kind === 'major';
  // the sampled extremes within 0.5° of the greatest (major) or least
  const keep = (v, all) => (major ? Math.max(...all.map((x) => x[1])) - v : v - Math.min(...all.map((x) => x[1]))) < 0.5;
  const samples = Array.from({ length: Math.floor((b - a) / DAY) + 3 }, (_, i) => moonDec(a + (i - 1) * DAY));
  const pick = (sign) => monthlyExtremes(a, b, sign, keep, samples).reduce((m, e) => (major === (sign * e.dec > sign * m.dec) ? e : m));
  return { kind: best.kind, t: node, north: pick(1), south: pick(-1) };
}

// Where the Moon rises and sets at a standstill's extremes, from a
// latitude, over a horizon: the azimuths of the extreme declinations
// (declinationEvent), for the Moon's center or a limb, with its mean
// parallax (0.951°) and semidiameter (0.259°) ({ az, alt } or null where
// that declination does not rise and set). The Moon itself rises up to
// half a day from an extreme, its declination by then up to 0.2° less.
export function standstillAzimuths(s, place, { horizon = 0, limb = 'center', settings = null } = {}) {
  const options = { horizon, limb, settings, semidiameter: 0.259, parallax: 0.951, height: place[2] || 0 };
  const side = (e) => ({ rise: declinationEvent(e.dec, place[0], true, options), set: declinationEvent(e.dec, place[0], false, options) });
  return { north: side(s.north), south: side(s.south) };
}

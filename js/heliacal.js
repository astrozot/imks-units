// Heliacal phenomena: the first and last days a star or a planet is seen
// in the twilight, near the Sun, from a place (its heliacal rising, the
// first morning; its heliacal setting, the last evening; and for the
// planets also the last morning and the first evening).
//
// Whether a point of light is seen follows Schaefer's model of the limits
// of vision (B. E. Schaefer, "Astronomy and the limits of vision", Vistas
// in Astronomy 36, 311, 1993; Archaeoastronomy 15, 128, 2000): the
// extinction of the air (Rayleigh scattering, aerosols, ozone and water
// vapour, each with its own scale height), the brightness of the sky (the
// night sky, the twilight, the daylight and the moonlight, in nanolamberts)
// and the eye's threshold against it (Hecht's law, with scotopic and
// photopic vision, the pupil by age, after Garstang). Its parameters are
// those of the Swiss Ephemeris' implementation (swehel.c, by Victor Reijs
// and Dieter Koch), which the tests compare with: scale heights of 8515 m
// (Rayleigh), 3745 m (aerosols), 3000 m (water) and 20 km (ozone); an
// observer of 36 with normal sight; 40% humidity, 15 °C at sea level less
// 6.5 °C a km.
//
// Times are in seconds (UTC), angles in degrees.

import { horizontal, equatorial, riseSet, magnitude, aspect } from './astro.js';
import { refraction } from './archaeo.js';

const RAD = Math.PI / 180, DAY = 86400;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const log10 = Math.log10;
const ERG2NL = 1 / 1.02e-15;
// scale heights (m) and the Earth's equatorial radius (m)
const H_RAYLEIGH = 8515, H_AEROSOL = 3745, H_WATER = 3000, H_OZONE = 20000, R_EARTH = 6378136.6;
// the magnitudes of the Sun and of the Moon in Schaefer's units
const M_SUN = -26.74, M0 = -11.05;

// The conditions: of the air at the place's height (pressure, hPa;
// temperature at sea level, °C; relative humidity, %) and of the observer
// (age, years; Snellen ratio of the sight)
export function heliacalConditions({ height = 0, pressure = null, temperature = null, humidity = 40, age = 36, acuity = 1 } = {}) {
  return {
    height,
    pressure: pressure ?? 1013.25 * (1 - 0.0065 * height / 288) ** 5.255,
    temperature: temperature ?? 15 - 0.0065 * height,
    humidity: clamp(humidity, 1e-8, 100 - 1e-8), age, acuity,
  };
}

// The angle between two directions (altitude, azimuth)
function separation(alt1, az1, alt2, az2) {
  const c = Math.sin(alt1 * RAD) * Math.sin(alt2 * RAD) + Math.cos(alt1 * RAD) * Math.cos(alt2 * RAD) * Math.cos((az1 - az2) * RAD);
  return Math.acos(clamp(c, -1, 1)) / RAD;
}

// Extinction coefficients (magnitudes per air mass) of each component, for
// the eye's response, which moves toward the blue as the sky darkens (the
// Sun from 12° to 18° below the horizon); the aerosols and the ozone with
// the season (the Sun's right ascension) and the latitude
function coefficients(sunAlt, sunRa, lat, c) {
  const dark = clamp(-sunAlt - 12, 0, 6), lambda = 0.55 - 0.04 * dark / 6;
  const R = 0.1066 * Math.exp(-c.height / H_RAYLEIGH) * (lambda / 0.55) ** -4;
  const A = Math.max(0, 0.1 * Math.exp(-c.height / H_AEROSOL) * (1 - 0.32 / Math.log(c.humidity / 100)) ** 1.33
    * (1 + 0.33 * (lat < 0 ? -1 : 1) * Math.sin(sunRa * RAD)) * (lambda / 0.55) ** -1.3);
  const L = lat * RAD;
  const O = 0.031 * (3 + 0.4 * (L * Math.cos(sunRa * RAD) - Math.cos(3 * L))) / 3 * (100 - 11.6 * Math.min(6, dark)) / 100;
  const W = 0.031 * 0.94 * (c.humidity / 100) * Math.exp(c.temperature / 15) * Math.exp(-c.height / H_WATER);
  return { R, A, O, W, total: R + A + O + W };
}
// The extinction (magnitudes) toward a true altitude: the air mass of each
// component, of an exponential atmosphere or (the ozone) a layer
function extinction(alt, k, c) {
  const app = alt + refraction(alt, c.height), z = Math.min(90, 90 - app) * RAD, p = c.pressure / 1013;
  const ext = (H) => { const s = Math.sqrt(H / 1000); return p / (Math.cos(z) + 0.01 * s * Math.exp(-30 / s * Math.cos(z))); };
  const lay = (H) => p / Math.sqrt(1 - (Math.sin(z) / (1 + H / R_EARTH)) ** 2);
  return k.R * ext(H_RAYLEIGH) + k.A * ext(H_AEROSOL) + k.O * lay(H_OZONE) + k.W * ext(H_WATER);
}
// The light scattered toward a direction at an angle r (degrees) from a
// source, as in Schaefer's daylight and moonlight
const scattered = (r, kx) => {
  const C = 10 ** (-0.4 * kx), F = 6.2e7 / (r * r) + 10 ** (6.15 - r / 40) + 10 ** 5.36 * (1.06 + Math.cos(r * RAD) ** 2);
  return F * C + 440000 * (1 - C);
};

// The brightness of the sky (nanolamberts) toward an object at a true
// altitude and an azimuth, with the Sun and the Moon where they are
// ({ alt, az }; the Moon also its phase angle), at a year (for the
// eleven-year cycle of the night sky's airglow)
export function skyBrightness(o, sun, moon, sunRa, lat, year, c) {
  const k = coefficients(sun.alt, sunRa, lat, c), kx = extinction(o.alt, k, c), dim = 1 - 10 ** (-0.4 * kx);
  const app = o.alt + refraction(o.alt, c.height), rs = Math.max(separation(o.alt, o.az, sun.alt, sun.az), 1e-6);
  const twilight = () => 10 ** (-0.4 * (M_SUN - M0 + 32.5 - sun.alt - (90 - app) / (360 * k.total))) * (100 / rs) * dim * ERG2NL;
  const day = () => scattered(rs, extinction(sun.alt, k, c)) * 10 ** (-0.4 * (M_SUN - M0 + 43.27)) * dim * ERG2NL;
  let B = sun.alt < -3 ? twilight() : sun.alt > 4 ? day() : Math.min(day(), twilight());
  if (B < 2e8 && moon && moon.alt > -0.26) {
    const rm = Math.max(separation(o.alt, o.az, moon.alt, moon.az), 0.25);
    const mag = -21.62 + 5 * log10(384410.4978 / (R_EARTH / 1000)) + 0.026 * Math.abs(moon.phase) + 4e-9 * moon.phase ** 4;
    B += scattered(rm, extinction(moon.alt, k, c)) * 10 ** (-0.4 * (mag - M0 + 43.27)) * dim * ERG2NL;
  }
  if (B < 5000) {
    // the night sky, brighter toward the horizon, with the solar cycle
    const z = (90 - Math.max(10, app)) * RAD;
    B += 1e-13 * (1 + 0.3 * Math.cos(2 * Math.PI * (year - 1990.33) / 11.1)) * (0.4 + 0.6 / Math.sqrt(1 - 0.96 * Math.sin(z) ** 2)) * 10 ** (-0.4 * kx) * ERG2NL;
  }
  return { B, kx };
}

// The pupil's diameter (mm) at an age and a sky brightness (Garstang)
const pupil = (age, B) => (0.534 - 0.00211 * age - (0.236 - 0.00127 * age) * Math.tanh(0.4 * log10(B) - 2.2)) * 10;
// The faintest point of light seen against a sky of brightness B (nL),
// through an extinction kx, by the naked eye: Hecht's threshold, scotopic
// in a dark sky, corrected for the observer's age and sight and, in
// scotopic vision, for the colours of the star and the sky
export function limitingMagnitude(B, kx, c) {
  const scotopic = B < 1645;
  const Fp = Math.max(1, (pupil(23, B) / pupil(c.age, B)) ** 2);
  const background = Fp * (scotopic ? 10 ** (-0.4 * (1 - 0.7 / 2)) : 1);
  const intensity = Fp * 10 ** ((scotopic ? 0.48 : 0.4) * kx) * (scotopic ? 10 ** (-0.4 * (1 - 0.5 / 2)) : 1) / c.acuity ** 2;
  const [C1, C2] = scotopic ? [10 ** -9.8, 10 ** -1.9] : [10 ** -8.35, 10 ** -5.9];
  return -16.57 - 2.5 * log10(C1 * (1 + Math.sqrt(C2 * B * background)) ** 2 * intensity);
}

// The apparent altitude (degrees) where a star of a magnitude is first
// seen as it rises (or last seen as it sets) in a dark, moonless night:
// its "extinction angle", where the air's extinction, which grows toward
// the horizon, no longer hides it against the night sky. At latitude lat,
// in the conditions c; the night sky at the mean of the solar cycle, the
// aerosols at their mean through the year. -Infinity if seen as soon as it
// clears the horizon, null if never seen.
const extinctionMemo = new Map();
export function visibleAltitude(mag, lat, c) {
  const key = `${mag}|${lat}|${c.height}|${c.pressure}|${c.temperature}|${c.humidity}|${c.age}|${c.acuity}`;
  if (extinctionMemo.has(key)) return extinctionMemo.get(key);
  const sun = { alt: -60, az: 0 }, year = 1990.33 + 11.1 / 4;
  const margin = (alt) => { const { B, kx } = skyBrightness({ alt, az: 180 }, sun, null, 0, lat, year, c); return limitingMagnitude(B, kx, c) - mag; };
  let a = 0, b = null;
  if (margin(0) >= 0) b = 0;
  else for (let x = 0.25; x <= 60; x += 0.25) { if (margin(x) >= 0) { b = x; break; } a = x; }
  let alt = null;
  if (b !== null) {
    if (b > 0) for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (margin(m) >= 0) b = m; else a = m; }
    alt = b > 0 ? b + refraction(b, c.height) : -Infinity;
  }
  if (extinctionMemo.size > 10000) extinctionMemo.clear();
  extinctionMemo.set(key, alt);
  return alt;
}

// The Sun and the Moon seen from a place at a time, shared by the objects
// searched together, whose twilights are sampled at the same times
const lightMemo = new Map();
function lights(t, place, withMoon) {
  const key = `${t}|${place[0]}|${place[1]}|${place[2] || 0}`;
  let x = lightMemo.get(key);
  if (!x) {
    if (lightMemo.size > 50000) lightMemo.clear();
    const s = horizontal('sun', t, place);
    x = { sun: { alt: s.alt, az: s.az }, ra: equatorial('sun', t).ra };
    lightMemo.set(key, x);
  }
  if (withMoon && x.moon === undefined) {
    const m = horizontal('moon', t, place);
    x.moon = m.alt > -0.26 ? { alt: m.alt, az: m.az, phase: aspect('moon', t).phase } : null;
  }
  return x;
}

// How far an object is within the limit of vision (magnitudes; positive:
// seen) at the time t, from the place: { margin, alt, az, sun } (null if
// it is below the horizon). body: a planet's name or a star ({ mag });
// moon: whether the moonlight counts.
const yearOf = (t) => 1970 + t / 31557600;
export function visibility(body, t, place, c, mag = null, moon = true) {
  const o = horizontal(body, t, place);
  if (o.alt < 0) return null;
  const l = lights(t, place, moon);
  const { B, kx } = skyBrightness(o, l.sun, moon ? l.moon : null, l.ra, place[0], yearOf(t), c);
  mag ??= typeof body === 'string' ? magnitude(body, t) : body.mag;
  return { margin: limitingMagnitude(B, kx, c) - mag, alt: o.alt, az: o.az, sun: l.sun.alt };
}

// The Sun's rising or setting after a time, shared in the same way
const edgeMemo = new Map();
function sunEdge(day, place, morning) {
  const key = `${day}|${place[0]}|${place[1]}|${place[2] || 0}|${morning}`;
  if (!edgeMemo.has(key)) {
    if (edgeMemo.size > 20000) edgeMemo.clear();
    edgeMemo.set(key, riseSet('sun', day, place, morning)?.t ?? null);
  }
  return edgeMemo.get(key);
}
// The twilight of a day: from the Sun 18° below the horizon to its rising
// (morning), or from its setting to 18° below (evening). With detail,
// sampled every minute: when the object is seen in it, { t (first seen),
// end (last seen), best (best seen), alt, az (where first seen), sun (the
// Sun's altitude when best seen), margin (the best) }, else null. Without,
// only whether it is seen: every six minutes, every minute near the limit.
// day: a time before that twilight. sky (eventsky.js): only while the object
// is clear of its skyline.
function twilightView(body, day, place, c, morning, mag, moon, detail, sky = null) {
  const edge = sunEdge(day, place, morning);
  if (edge === null) return null;
  // a planet's magnitude changes little in a twilight
  mag ??= magnitude(body, edge);
  const at = (k, step) => edge + (morning ? -k : k) * step;
  const scan = (step, from = 0, to = Infinity, clear = sky && ((t) => sky.clear(body, t))) => {
    const out = [];
    for (let k = from; k <= to && k * step <= 9000; k++) {
      const t = at(k, step);
      if (k > 0 && lights(t, place, false).sun.alt < -18) break;
      const v = visibility(body, t, place, c, mag, moon);
      if (v && (!clear || clear(t))) out.push({ t, ...v });
    }
    return out;
  };
  if (!detail && sky) {
    // bright enough at all, skyline aside, before looking every minute
    // for the moment it clears the skyline
    const coarse = scan(360, 0, Infinity, null);
    if (!coarse.some((v) => v.margin > -0.3)) return false;
    if (coarse.some((v) => v.margin > 0 && sky.clear(body, v.t))) return true;
    return scan(60).some((v) => v.margin > 0);
  }
  if (!detail) {
    const coarse = scan(360), best = coarse.reduce((m, v) => Math.max(m, v.margin), -Infinity);
    if (best > 0) return true;
    if (best < -0.3) return false;
    const k = Math.round(Math.abs(coarse.find((v) => v.margin === best).t - edge) / 60);
    return scan(60, Math.max(0, k - 6), k + 6).some((v) => v.margin > 0);
  }
  const seen = scan(60).filter((v) => v.margin > 0).sort((a, b) => a.t - b.t);
  if (!seen.length) return null;
  const best = seen.reduce((a, b) => (b.margin > a.margin ? b : a)), first = seen[0];
  return { t: first.t, end: seen.at(-1).t, best: best.t, margin: best.margin, alt: first.alt, az: first.az, sun: best.sun };
}

// The heliacal events
export const HELIACAL_KINDS = {
  rising: { morning: true, appears: true, text: 'heliacal rising (first morning)' },
  setting: { morning: false, appears: false, text: 'heliacal setting (last evening)' },
  'evening first': { morning: false, appears: true, text: 'first evening' },
  'morning last': { morning: true, appears: false, text: 'last morning' },
};
// the search: over a synodic period (Mercury's, 116 days, may pass
// without its being seen at all, so over a year), stars a year
const SPANS = { mercury: 400, venus: 600, mars: 800, jupiter: 420, saturn: 400 };
// days between looks: the inner planets daily (their times of invisibility
// may be short), the others five days apart, then day by day
const STEPS = { mercury: 1, venus: 1 };

const lookMemo = new Map();
// The first event of a kind after t: the first day the object is seen
// (appears) after days it is not, or the last day it is seen before days
// it is not; { t, end, best, alt, az, sun, margin } of that day's twilight
// view, or null within the search span. The days are local: each look is
// at the twilight after the previous sunset (or sunrise). The moonlight is
// left out unless options.moon: it hides the fainter stars for days each
// month, which would make their dates jump from year to year. options.sky:
// the skyline that must not hide it (eventsky.js).
export function heliacalEvent(body, t, place, kind = 'rising', options = {}) {
  const k = HELIACAL_KINDS[kind];
  if (!k) throw new Error(`heliacal: the kinds are ${Object.keys(HELIACAL_KINDS).join(', ')}`);
  if (typeof body === 'string' && !(body in SPANS)) throw new Error('heliacal: Mercury, Venus, Mars, Jupiter, Saturn or a star');
  // the first evening and the last morning of the inner planets (those of
  // the outer planets and of the stars, near opposition, are other events)
  if (!k.morning === k.appears && body !== 'mercury' && body !== 'venus') throw new Error(`heliacal: the ${k.text} is for Mercury and Venus`);
  const c = heliacalConditions({ height: place[2] || 0, ...options }), sky = options.sky ?? null;
  const mag = typeof body === 'string' ? null : body.mag;
  if (typeof body !== 'string' && !Number.isFinite(mag)) throw new Error('heliacal: the star has no magnitude');
  const span = (SPANS[body] ?? 400) * DAY, step = STEPS[body] ?? 5, moon = !!options.moon;
  // the days from the local mean midnight (morning) or noon (evening)
  // before t, so that searches from different times, and of different
  // kinds, look at the same twilights and share them
  const shift = place[1] / 360 * DAY + (k.morning ? 0 : DAY / 2), start = Math.floor((t + shift) / DAY) * DAY - shift;
  const id = `${typeof body === 'string' ? body : `${body.name}|${body.ra}|${body.dec}`}|${place.join(',')}|${k.morning}|${moon}|${JSON.stringify(c)}|${sky?.key ?? ''}`;
  // whether it is seen in the twilight of day i from start, and the view
  const look = (i) => {
    const key = `${id}|${start + i * DAY}`;
    if (!lookMemo.has(key)) {
      if (lookMemo.size > 50000) lookMemo.clear();
      lookMemo.set(key, twilightView(body, start + i * DAY, place, c, k.morning, mag, moon, false, sky));
    }
    return lookMemo.get(key);
  };
  const view = (i) => twilightView(body, start + i * DAY, place, c, k.morning, mag, moon, true, sky);
  // a transition from not seen to seen (appears) or from seen to not seen
  const before = (v) => (k.appears ? !v : v), after = (v) => (k.appears ? v : !v);
  let previous = look(0);
  for (let i = 0; i * DAY <= span; i += step) {
    const j = i + step, v = look(j);
    if (before(previous) && after(v)) {
      // refine day by day between them
      let p = previous;
      for (let d = i + 1; d <= j; d++) {
        const w = d === j ? v : look(d);
        if (before(p) && after(w)) {
          const e = view(k.appears ? d : d - 1);
          if (e && e.t >= t) return e;
        }
        p = w;
      }
    }
    previous = v;
  }
  return null;
}

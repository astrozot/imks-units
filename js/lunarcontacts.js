// Lunar-limb contacts: the local contacts of a solar eclipse (solarLocal)
// or of a lunar occultation (occultationLocal) with the Moon's terrain in
// place of its smooth limb.
//
// The outline is the line-of-sight limb of lunarlimb.js from the elevation
// map (LOLA, heights above the 1737.4 km sphere about the centre of mass),
// oriented as moonDisk at the observer: Cassini's laws, the physical and the
// topocentric librations. The Sun's or the target's place comes from the
// topocentric positions every 10 s (so the Earth's rotation carries the
// observer through the event), interpolated in between. Each contact is
// searched near its smooth time with the outline of that moment, in steps
// that cannot jump over a crossing (the limb moves no faster than the two
// bodies against each other), then bisected to 0.01 s.
//
// The same search with a circle of the smooth radius gives the smooth
// contact again, so the corrections are differences of two runs of one
// method: they are added to the contacts of the event given, whichever
// ephemeris computed them. The smooth radii are those of astro.js: the
// mean 1737.4 km for eclipses, k = 0.2725076 Earth radii (1738.09 km) for
// occultations, as in the occultation predictions. The terrain's mean
// height on the limb is about +0.5 km, so occultation corrections are
// mostly negative and eclipse C2/C3 ones shorten totality only where the
// valleys go deeper than the mean sphere.
import { topocentric, moonDisk } from './astro.js';
import { limbSampler, LUNAR_RADIUS_KM } from './lunarlimb.js';

const RAD = Math.PI / 180, TAU = 2 * Math.PI;
const R_SUN = 695700, AU = 149597870.7, K_LIMB = 0.2725076 * 6378.137;
// how far the terrain can move a contact (km of limb), searched around
// each smooth contact; the steps are safe whatever the window
const REACH_KM = 12, NODE = 10;

// The Moon's and a target's topocentric places from an ephemeris that is
// not at hand where the contacts are worked out (the precision worker's),
// at the nodes of geometry(): every place the search asks for.
export function contactTable(e, target, place, ephemeris) {
  if (!e || !Number.isFinite(e.C1) || !Number.isFinite(e.C4)) return null;
  const first = Math.floor(e.C1 / NODE) - 185, count = Math.ceil(e.C4 / NODE) + 186 - first;
  if (!(count > 0 && count < 4000)) return null;
  const data = new Float64Array(6 * count);
  for (let i = 0; i < count; i++) ['moon', target].forEach((body, j) => {
    const p = topocentric(body, (first + i) * NODE, place, ephemeris);
    data.set([p.ra, p.dec, p.dist], 6 * i + 3 * j);
  });
  return { first, count, data };
}
export function tableEphemeris({ first, count, data }) {
  return { topocentric(body, t) {
    const i = Math.round(t / NODE) - first;
    if (!(i >= 0 && i < count)) throw new RangeError('Time outside the contact table');
    const at = 6 * i + (body === 'moon' ? 0 : 3);
    return { ra: data[at], dec: data[at + 1], dist: data[at + 2] };
  } };
}

// The geometry, every NODE seconds and linear in between (the topocentric
// curvature from the Earth's rotation is below 1e-4″ over 10 s): the target
// west and north of the Moon's centre, the Moon's radius (1737.4 km) and the
// target's (degrees).
function geometry(target, place, ephemeris, radius) {
  const nodes = new Map();
  const node = (i) => {
    if (!nodes.has(i)) {
      const t = i * NODE, M = topocentric('moon', t, place, ephemeris), S = topocentric(target, t, place, ephemeris);
      const ra = M.ra * RAD, dec = M.dec * RAD, u = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
      const east = [-Math.sin(ra), Math.cos(ra), 0], north = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
      const w = [Math.cos(S.dec * RAD) * Math.cos(S.ra * RAD), Math.cos(S.dec * RAD) * Math.sin(S.ra * RAD), Math.sin(S.dec * RAD)];
      // azimuthal equidistant about the Moon's centre: the separation exact
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], wx = -dot(w, east), wy = dot(w, north), s = Math.hypot(wx, wy);
      const rho = Math.atan2(s, dot(w, u)) / RAD / (s || 1);
      nodes.set(i, { M, x: wx * rho, y: wy * rho,
        moon: Math.asin(LUNAR_RADIUS_KM / M.dist) / RAD, target: radius(S) });
    }
    return nodes.get(i);
  };
  const at = (t) => {
    const i = Math.floor(t / NODE), f = t / NODE - i, a = node(i), b = node(i + 1);
    const g = {};
    for (const k of ['x', 'y', 'moon', 'target']) g[k] = a[k] + (b[k] - a[k]) * f;
    return g;
  };
  // the relative speed (degrees a second), a bound on how fast any contact
  // function changes
  const speed = (t) => { const a = at(t - 5), b = at(t + 5); return Math.hypot(b.x - a.x, b.y - a.y) / 10 + Math.abs(b.moon - a.moon) / 5 + Math.abs(b.target - a.target) / 10; };
  return { at, speed, moon: (t) => node(Math.round(t / NODE)).M };
}

// The outline at the time t, in Moon radii (1737.4 km) every TAU / n,
// sampled lazily: most contacts need only a few degrees of it. smooth: a
// circle of that radius instead.
function outline(t, place, field, geo, smooth) {
  const n = 2 ** Math.ceil(Math.log2(field ? field.width : 4096));
  if (smooth) return { n, value: () => smooth, low: smooth, high: smooth };
  const radius = limbSampler(moonDisk(t, geo.moon(t), place), field), cache = new Float64Array(n).fill(NaN);
  const high = 1 + field.highest / LUNAR_RADIUS_KM, low = 1 + field.lowest / LUNAR_RADIUS_KM;
  return { n, low, high, value: (i) => { i = ((i % n) + n) % n; if (Number.isNaN(cache[i])) cache[i] = radius(TAU * i / n); return cache[i]; } };
}

// The contact functions, positive inside the phase, degrees:
// touch, some of the target behind the Moon; cover, all of it; ring, the
// Moon wholly on the target (annular). A point target has only touch.
function phases(geo, p) {
  const rays = (g) => {
    const d = Math.hypot(g.x, g.y), a0 = Math.atan2(g.y, g.x), r = g.target;
    // rays from the Moon's centre that meet the target's disk
    const half = d > r ? Math.asin(r / d) : Math.PI, k = Math.ceil(half / TAU * p.n);
    const i0 = Math.round(a0 / TAU * p.n);
    return { d, a0, r, from: half >= Math.PI ? 0 : i0 - k, to: half >= Math.PI ? p.n - 1 : i0 + k };
  };
  // the target's nearest and farthest points along the ray at angle a
  const span = (q, a) => {
    const s = q.d * Math.sin(a - q.a0), c = q.d * Math.cos(a - q.a0);
    if (Math.abs(s) >= q.r) return null;
    const h = Math.sqrt(q.r * q.r - s * s);
    return c + h <= 0 ? null : [Math.max(0, c - h), c + h];
  };
  const point = (g) => {
    const d = Math.hypot(g.x, g.y), x = (Math.atan2(g.y, g.x) / TAU * p.n % p.n + p.n) % p.n, i = Math.floor(x), f = x - i;
    return (p.value(i) * (1 - f) + p.value(i + 1) * f) * g.moon - d;
  };
  // the extreme of sign * (R - edge) over the rays, skipping those that
  // the outline's bounds rule out
  const extreme = (g, edge, sign) => {
    const q = rays(g);
    let best = -Infinity;
    const bound = (sign > 0 ? p.high : -p.low) * g.moon;
    const list = [];
    for (let i = q.from; i <= q.to; i++) {
      const e = span(q, TAU * i / p.n);
      if (e) list.push([i, -sign * e[edge]]);
    }
    // the most promising rays first
    list.sort((a, b) => b[1] - a[1]);
    for (const [i, v] of list) {
      if (bound + v <= best) break;
      best = Math.max(best, sign * p.value(i) * g.moon + v);
    }
    return best;
  };
  return {
    // without a ray on the target (rounding at a tiny disk), a safe bound
    touch: (t) => {
      const g = geo.at(t);
      if (!(g.target > 0)) return point(g);
      const v = extreme(g, 0, 1);
      return v > -Infinity ? v : p.high * g.moon - (Math.hypot(g.x, g.y) - g.target);
    },
    cover: (t) => -extreme(geo.at(t), 1, -1),
    ring: (t) => -extreme(geo.at(t), 1, 1),
  };
}

// The crossings of f through zero over [a, b], stepping by |f| / rate (f
// cannot change faster), at least minimum seconds: [time, rising]. A
// blink shorter than that minimum can be missed.
function crossings(f, a, b, rate, minimum = 0.02) {
  const out = [];
  let t = a, v = f(a);
  while (t < b) {
    const u = Math.min(b, t + Math.max(minimum, Math.abs(v) / rate)), w = f(u);
    if ((v > 0) !== (w > 0)) {
      let lo = t, hi = u;
      while (hi - lo > 0.01) { const m = (lo + hi) / 2; if ((f(m) > 0) === (v > 0)) lo = m; else hi = m; }
      out.push([(lo + hi) / 2, w > 0]);
    }
    t = u; v = w;
  }
  return out;
}

// The contacts of one phase near their smooth times: begin (null when the
// phase is never reached) and end, and every crossing between (events),
// with the windows merged when they meet. Each window takes the outline of
// its middle: the libration moves the terrain by under 0.3 km in 5 min.
function search(which, begin, end, ctx) {
  const run = (limb) => {
    const reach = REACH_KM / LUNAR_RADIUS_KM;
    const windows = [];
    for (const t of [begin, end]) {
      const g = ctx.geo.at(t), radial = Math.abs(Math.hypot(ctx.geo.at(t + 1).x, ctx.geo.at(t + 1).y) - Math.hypot(ctx.geo.at(t - 1).x, ctx.geo.at(t - 1).y)) / 2;
      const w = Math.min(1800, Math.max(20, 2 * reach * g.moon / Math.max(radial, 1e-9)));
      windows.push([t - w, t + w]);
    }
    if (windows[0][1] >= windows[1][0]) windows.splice(0, 2, [windows[0][0], windows[1][1]]);
    const events = [];
    for (const [a, b] of windows) {
      const mid = Math.max(a, Math.min(b, (a + b) / 2)), p = limb(mid);
      // a star slides along the outline too: allow for its slopes
      events.push(...crossings(phases(ctx.geo, p)[which], a, b, 3 * ctx.geo.speed(mid) + 1e-9));
    }
    const rise = events.find(([, up]) => up), fall = [...events].reverse().find(([, up]) => !up);
    return { begin: rise ? rise[0] : null, end: fall ? fall[0] : null, events };
  };
  return { limb: run((t) => outline(t, ctx.place, ctx.field, ctx.geo)), smooth: run((t) => outline(t, ctx.place, ctx.field, ctx.geo, ctx.smooth)) };
}

const shift = (a, b) => (a === null || b === null ? null : a - b);

// A solar eclipse seen at a place (solarLocal's e) with the lunar terrain:
// the contacts corrected (e's plus the shifts), the shifts (s), the
// contacts and the smooth ones of this method (absolute, smooth), whether
// the central phase survives, and the Sun's radius used. options: field
// (the elevation map: width, height, data as lunarlimb.js, highest and
// lowest in km), ephemeris, sunRadius (″ at 1 au; else astro.js's 695700
// km).
export function solarLimbContacts(e, place, { field, ephemeris = null, sunRadius = null } = {}) {
  if (!e || !field) return null;
  const km = sunRadius ? sunRadius / 206264.806 * AU : R_SUN;
  const geo = geometry('sun', place, ephemeris, (S) => Math.asin(km / S.dist) / RAD);
  const ctx = { geo, place, field: withBounds(field), smooth: 1 };
  const outer = search('touch', e.C1, e.C4, ctx);
  const central = e.C2 !== null && e.C3 !== null;
  const inner = central ? search(e.kind === 'annular' ? 'ring' : 'cover', e.C2, e.C3, ctx) : null;
  const absolute = { C1: outer.limb.begin, C2: inner ? inner.limb.begin : null, C3: inner ? inner.limb.end : null, C4: outer.limb.end };
  const smooth = { C1: outer.smooth.begin, C2: inner ? inner.smooth.begin : null, C3: inner ? inner.smooth.end : null, C4: outer.smooth.end };
  const s = {}, contacts = {};
  for (const k of ['C1', 'C2', 'C3', 'C4']) { s[k] = shift(absolute[k], smooth[k]); contacts[k] = s[k] === null ? null : e[k] + s[k]; }
  // beads: totality (or annularity) broken and resumed near the limits
  return { contacts, shifts: s, absolute, smooth, central: central && absolute.C2 !== null, beads: inner ? inner.limb.events.length : 0, sunRadius: km / AU * 206264.806 };
}

// A lunar occultation seen at a place (occultationLocal's e) with the
// lunar terrain: for a star, its disappearances and reappearances (a graze
// can have several: events, [time, disappears]); for a planet, C1–C4 as
// for the Sun. As solarLimbContacts, with the smooth limb of k.
export function occultationLimbContacts(e, target, place, { field, ephemeris = null } = {}) {
  if (!e || !field || e.C1 === null || e.C4 === null) return null;
  const geo = geometry(target, place, ephemeris, () => e.r);
  const ctx = { geo, place, field: withBounds(field), smooth: K_LIMB / LUNAR_RADIUS_KM };
  const outer = search('touch', e.C1, e.C4, ctx);
  const full = e.C2 !== null && e.C3 !== null ? search('cover', e.C2, e.C3, ctx) : null;
  const absolute = { C1: outer.limb.begin, C2: full ? full.limb.begin : null, C3: full ? full.limb.end : null, C4: outer.limb.end };
  const smooth = { C1: outer.smooth.begin, C2: full ? full.smooth.begin : null, C3: full ? full.smooth.end : null, C4: outer.smooth.end };
  const s = {}, contacts = {};
  for (const k of ['C1', 'C2', 'C3', 'C4']) { s[k] = shift(absolute[k], smooth[k]); contacts[k] = s[k] === null ? null : e[k] + s[k]; }
  // on the time scale of e, as the contacts
  const base = smooth.C1 === null ? 0 : e.C1 - smooth.C1;
  const events = e.r > 0 ? [] : outer.limb.events.map(([t, up]) => [t + base, up]);
  return { contacts, shifts: s, absolute, smooth, events, occulted: absolute.C1 !== null };
}

// the extremes of the map (km), once per field
function withBounds(field) {
  if (field.highest === undefined || field.lowest === undefined) {
    let lo = Infinity, hi = -Infinity;
    for (const v of field.data) { if (v < lo) lo = v; if (v > hi) hi = v; }
    field.highest = -10 + hi * 0.0005; field.lowest = -10 + lo * 0.0005;
  }
  return field;
}

// Avalanche terrain along a planned route: the official bulletin (EAWS
// members' CAAMLv6 bulletins, collected by avalanche.report) read against
// the terrain the route crosses and the slopes above it, at the time you get
// there.
//
// Method (a planning aid in the spirit of Munter's reduction method and the
// SLF's graphical reduction method; it never replaces the bulletin or
// judgement on the spot):
// - Terrain: from the same z12 terrain model as the map (~13 m pixels), the
//   steepest slope within 15 m of the route (the slope you are on), and the
//   slopes above that can reach the route: 25–55° steep over ~50 m, facing the route
//   (fall line within 60°), with no ridge or counter-slope in between, and
//   steep enough a line of sight from the route (the "alpha angle": ≥ 28°
//   for medium avalanches, ≥ 24° at danger 3, ≥ 20° from danger 4, where
//   large avalanches run further).
// - Bulletin: the danger level at each slope's elevation and at the time of
//   passage (morning/afternoon ratings), and whether the slope is in a
//   problem's "core zone" (its aspects and elevations). Wet-snow problems
//   count only while the slope is warming: in the sun, above 1 °C (lapse
//   rate from the forecast) or in rain.
// - Steepness limits (Munter): at the level in the core zone, one level
//   lower outside it: avoid ≥ 40° at moderate, ≥ 35° at considerable, ≥ 30°
//   at high (red), with an orange band 5° below (care, one at a time); at
//   low, only extremely steep slopes (≥ 40°) are flagged. A "+" (the Swiss
//   3+) counts half a level. Slopes above count one class less when only
//   large avalanches reach the route.
// - How far up (classAbove): as in the Swiss avalanche leaflet, near the
//   track below considerable, the whole slope at considerable, the runout
//   zone too from high. Wet and gliding snow, which often release on their
//   own, count from everywhere at every level. Checked against Swiss
//   accidents and tracks: ACCURACY.md.
// - Snow: slopes below the forecast snow line (the Snow layer's, from the
//   snow depths of nearby places, higher on south faces) or in a bulletin's
//   "no snow" band are left out: a rating for "all elevations" does not put
//   snow on the cliffs above a lake.
// - Forest (the map's): only noted, where every slope that flags a stretch is
//   in it. The map does not tell how dense it is, so it never lowers a class.
// Not seen: cornices, patchy snow, small terrain traps,
// the snowpack itself. Pure parts are tested in Node; the UI is at the end.
import { sunPosition } from './sun.js';
import { measureLines, linePart } from './route-profile.js';
import { decodeLayer } from './route-graph.js';
import { snowForecasts, snowLineFrom } from '../js/weather.js';
import { t, getLocale, onLanguageChange } from '../js/i18n.js';

const DEG = Math.PI / 180;
export const DANGER_NAMES = ['no rating', 'low', 'moderate', 'considerable', 'high', 'very high'];
export const DANGER_COLOURS = ['#9aa3a9', '#ccff66', '#ffff00', '#ff9900', '#ff0000', '#800000'];
const LEVELS = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };
export const PROBLEMS = { new_snow: 'new snow', wind_slab: 'wind slab', persistent_weak_layers: 'persistent weak layers', wet_snow: 'wet snow', gliding_snow: 'gliding snow', cornices: 'cornices' };
// "treeline" in a bulletin's elevation bounds, for the Alps.
export const TREELINE = 2000;
const ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const aspectName = deg => ASPECTS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
// In the interface language. Texts put together from translated parts are
// translated as they are built (tf: a message with its {1}, {2}… filled in).
export const tf = (key, ...values) => t(key).replace(/\{(\d+)\}/g, (_, n) => values[n - 1]);
export const aspectWord = aspect => t(ASPECTS.join(' ')).split(' ')[ASPECTS.indexOf(aspect)] ?? aspect;
export const dangerName = level => t(DANGER_NAMES[level]);
export const problemName = type => t(PROBLEMS[type]);
const bound = v => v == null ? null : v === 'treeline' ? TREELINE : Number.isFinite(+v) ? +v : null;
const angleDiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 360) % 360); return d > 180 ? 360 - d : d; };

export const BULLETIN_URL = 'https://static.avalanche.report/eaws_bulletins';
export const AVALANCHE_ATTRIBUTION = 'Avalanche bulletins: the EAWS warning services, via avalanche.report; regions: EAWS (CC BY 4.0)';
// Alpha angles (°): medium avalanches reach the route; large ones (danger 3);
// large and very large (danger ≥ 4).
const FULL_REACH = 28;
const reach = L => L >= 4 ? 20 : L >= 3 ? 24 : FULL_REACH;
// How far (m) slopes above the route count: "the vicinity of the track" and
// "the entire slope" of the Swiss leaflet, which gives no distances.
export const NEAR_TRACK = 100, WHOLE_SLOPE = 300;
const RELEASE_ALONE = new Set(['wet_snow', 'gliding_snow']);
// The class of a slope above the route, from its class by steepness, the
// bulletin's level (also outside the core zone, where only the steepness is
// judged one level lower), its distance and the problems whose core zone it is in.
function classAbove(cls, D, dist, core) {
  const alone = core.some(p => RELEASE_ALONE.has(p.type));
  if (D < 3) return alone || dist <= NEAR_TRACK ? Math.min(cls, 1) : 0;
  return D >= 4 || alone || dist <= WHOLE_SLOPE ? cls : Math.min(cls, 1);
}
// Steepness limits (°) at an effective level L (1–5, halves for "+").
export function limits(L) {
  if (L < 1.5) return { orange: 40, red: Infinity };
  const red = 50 - 5 * Math.min(5, L);
  return { orange: red - 5, red };
}

// --- Bulletins ---------------------------------------------------------------------
// CAAMLv6 bulletins (a file of avalanche.report's eaws_bulletins) → plain
// records. Ratings 'no_snow' / 'no_rating' are dropped (no danger given).
export function parseBulletins(json, key = '') {
  return (json?.bulletins || []).map(b => ({
    key, id: b.bulletinID,
    regions: (b.regions || []).map(r => r.regionID),
    names: Object.fromEntries((b.regions || []).map(r => [r.regionID, r.name || r.regionID])),
    from: Date.parse(b.validTime?.startTime), to: Date.parse(b.validTime?.endTime), published: Date.parse(b.publicationTime),
    bare: (b.dangerRatings || []).filter(r => r.mainValue === 'no_snow').map(r => ({ lower: bound(r.elevation?.lowerBound), upper: bound(r.elevation?.upperBound), period: r.validTimePeriod || 'all_day' })),
    ratings: (b.dangerRatings || []).map(r => ({ level: LEVELS[r.mainValue] ?? 0, lower: bound(r.elevation?.lowerBound), upper: bound(r.elevation?.upperBound), period: r.validTimePeriod || 'all_day', plus: r.customData?.CH?.subdivision === 'plus' })).filter(r => r.level > 0),
    problems: (b.avalancheProblems || []).filter(p => PROBLEMS[p.problemType]).map(p => ({ type: p.problemType, aspects: new Set(p.aspects || []), lower: bound(p.elevation?.lowerBound), upper: bound(p.elevation?.upperBound), period: p.validTimePeriod || 'all_day', size: p.avalancheSize ?? null })),
    highlights: String(b.highlights || b.avalancheActivity?.highlights || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    provider: b.source?.provider?.name || '', website: b.source?.provider?.website || '',
    tendency: b.tendency?.find(t => t.tendencyType)?.tendencyType || null,
  })).filter(b => Number.isFinite(b.from) && Number.isFinite(b.to));
}
// Bulletins by micro-region id, each list oldest first.
export function byRegion(bulletins) {
  const out = new Map();
  for (const b of bulletins) for (const id of b.regions) { if (!out.has(id)) out.set(id, []); out.get(id).push(b); }
  for (const list of out.values()) list.sort((a, b) => a.from - b.from || a.published - b.published);
  return out;
}
// The bulletin for a region at a time: the one valid then (the latest
// published), else the newest before it (assumed unchanged: `assumed`),
// else the first after it.
export function bulletinAt(list, time) {
  if (!list?.length) return null;
  let valid = null, before = null;
  for (const b of list) {
    if (b.from <= time && time < b.to && (!valid || b.published >= valid.published)) valid = b;
    if (b.from <= time) before = b;
  }
  if (valid) return { bulletin: valid, assumed: false };
  return { bulletin: before || list[0], assumed: true };
}
// Morning ("earlier") and afternoon ("later") halves split at 12:00.
const periodOk = (period, time) => period === 'all_day' || (period === 'earlier') === (new Date(time).getHours() < 12);
const inBand = (x, ele) => (x.lower == null || ele >= x.lower) && (x.upper == null || ele < x.upper);
// The danger level (0–5, +0.5 for a "+") at an elevation and time.
export function dangerAt(b, ele, time) {
  let level = 0;
  for (const r of b.ratings) if (periodOk(r.period, time) && inBand(r, ele)) level = Math.max(level, r.level + (r.plus ? .5 : 0));
  return level;
}
// The bulletin's problems whose core zone holds a slope (aspect, elevation)
// at a time; wet snow only when `wet`.
export function problemsAt(b, slope, time, wet = true) {
  const aspect = aspectName(slope.aspect);
  return b.problems.filter(p => periodOk(p.period, time) && inBand(p, slope.ele) && p.aspects.has(aspect) && (p.type !== 'wet_snow' || wet));
}
// A slope's class at a time: 0 none, 1 orange (care), 2 red (avoid), with
// the level, effective level and core problems. `alpha` (°) for slopes
// above the route.
export function classify(slope, b, time, { wet = true } = {}) {
  const D = dangerAt(b, slope.ele, time);
  if (!D) return null;
  const core = problemsAt(b, slope, time, wet);
  if (!core.length && D < 2) return null;
  const L = core.length ? D : Math.max(1, D - 1), { orange, red } = limits(L);
  let cls = slope.slope >= red ? 2 : slope.slope >= orange ? 1 : 0;
  if (cls && slope.alpha != null) {
    if (slope.alpha < reach(L)) cls = 0;
    else if (slope.alpha < FULL_REACH) cls--;
    cls = classAbove(cls, D, slope.dist ?? 0, core);
  }
  return cls ? { cls, D, L, core } : null;
}
// Is a slope snow-free at a time? In a bulletin's "no snow" band, or below
// the snow line (snowLineFrom's { line, width, south }; on south faces
// higher by up to `south`) by more than its transition width.
export function snowFree(slope, b, time, snow = null) {
  if (b.bare?.some(r => periodOk(r.period, time) && inBand(r, slope.ele))) return true;
  if (!snow || !Number.isFinite(snow.line)) return false;
  const line = snow.line + (snow.south ?? 0) * Math.max(0, -Math.cos(slope.aspect * DEG));
  return slope.ele < line - (snow.width ?? 0);
}
// Is a slope warming (wet snow)? In the Sun (incidence > 0.35, not overcast),
// above 1 °C (the forecast brought to the slope's elevation) or in rain.
// Without a forecast: yes.
export function warming(slope, sun, w) {
  const incidence = Math.cos(slope.slope * DEG) * Math.sin(sun.alt * DEG) + Math.sin(slope.slope * DEG) * Math.cos(sun.alt * DEG) * Math.cos((sun.az - slope.aspect) * DEG);
  const sunny = sun.alt > 2 && incidence > .35 && (w?.cloud == null || w.cloud < 75);
  if (!w || w.temperature == null) return true;
  const t = w.temperature - .0065 * (slope.ele - (w.ele ?? slope.ele));
  return sunny || t > 1 || ((w.precipitation ?? 0) >= .3 && t > 0);
}

// --- Regions -------------------------------------------------------------------------
function inRings(rings, lon, lat) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// The warning region at a place ({ key, id } or null): inside an outline,
// else the nearest outline within ~2 km (outlines are simplified).
export function regionAt(areas, lat, lon) {
  let near = null, nearD = .02 ** 2;
  for (const area of areas) {
    const [w, s, e, n] = area.bbox;
    if (lon < w - .03 || lon > e + .03 || lat < s - .03 || lat > n + .03) continue;
    for (const r of area.regions) {
      const [rw, rs, re, rn] = r.bbox;
      if (lon < rw - .03 || lon > re + .03 || lat < rs - .03 || lat > rn + .03) continue;
      if (lon >= rw && lon <= re && lat >= rs && lat <= rn && inRings(r.rings, lon, lat)) return { key: area.key, id: r.id };
      const k = Math.cos(lat * DEG);
      for (const ring of r.rings) for (let i = 2; i < ring.length; i += 2) {
        // Distance to the edge (degrees of latitude, longitude scaled).
        const ax = (ring[i - 2] - lon) * k, ay = ring[i - 1] - lat, bx = (ring[i] - lon) * k, by = ring[i + 1] - lat;
        const dx = bx - ax, dy = by - ay, f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        const d = (ax + f * dx) ** 2 + (ay + f * dy) ** 2;
        if (d < nearD) { nearD = d; near = { key: area.key, id: r.id }; }
      }
    }
  }
  return near;
}

// --- Terrain -------------------------------------------------------------------------
// A height grid over z12 terrain tiles ({ size, heights: Float32Array } by
// "x/y"), in global pixel coordinates. Slope (°) and aspect (° from north,
// the downhill direction) by Horn's method, computed per tile on first use.
export class DemGrid {
  constructor(zoom = 12, size = 512) { this.zoom = zoom; this.size = size; this.world = 2 ** zoom * size; this.tiles = new Map(); this.woods = new Map(); }
  static decode({ size, data }) {
    const heights = new Float32Array(size * size);
    for (let i = 0; i < heights.length; i++) heights[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
    return heights;
  }
  add(x, y, heights) { this.tiles.set(`${x}/${y}`, { heights, slope: null, aspect: null, x, y }); }
  project(lat, lon) { return [(lon + 180) / 360 * this.world, (1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI) / 2 * this.world]; }
  // Forest (woodMask) of a tile, and whether the ~50 m around a pixel (what
  // coarse() measures) are all in it; false where the map is not known.
  addWood(x, y, mask) { this.woods.set(`${x}/${y}`, mask); }
  wooded(gx, gy, r = 2) {
    const n = this.size;
    for (const [i, j] of [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]]) {
      const x = gx + i, y = gy + j, tx = Math.floor(x / n), ty = Math.floor(y / n);
      if (!this.woods.get(`${tx}/${ty}`)?.[(y - ty * n) * n + (x - tx * n)]) return false;
    }
    return true;
  }
  // Metres per pixel at a global row.
  mpp(gy) { const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * gy / this.world))); return 40075016.686 * Math.cos(lat) / this.world; }
  tile(gx, gy) { return this.tiles.get(`${Math.floor(gx / this.size)}/${Math.floor(gy / this.size)}`); }
  height(gx, gy) {
    const t = this.tile(gx, gy); if (!t) return NaN;
    return t.heights[(gy - t.y * this.size) * this.size + (gx - t.x * this.size)];
  }
  slopes(t) {
    if (t.slope) return t;
    const n = this.size, slope = new Float32Array(n * n), aspect = new Float32Array(n * n), m = this.mpp((t.y + .5) * n), x0 = t.x * n, y0 = t.y * n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const edge = i === 0 || j === 0 || i === n - 1 || j === n - 1;
      const h = edge ? (di, dj) => { const v = this.height(x0 + i + di, y0 + j + dj); return Number.isFinite(v) ? v : t.heights[j * n + i]; } : (di, dj) => t.heights[(j + dj) * n + i + di];
      const a = h(-1, -1), b = h(0, -1), c = h(1, -1), d = h(-1, 0), f = h(1, 0), g = h(-1, 1), hh = h(0, 1), k = h(1, 1);
      const dx = ((c + 2 * f + k) - (a + 2 * d + g)) / (8 * m), dy = ((g + 2 * hh + k) - (a + 2 * b + c)) / (8 * m);
      slope[j * n + i] = Math.atan(Math.hypot(dx, dy)) / DEG;
      aspect[j * n + i] = (Math.atan2(-dx, dy) / DEG + 360) % 360;
    }
    t.slope = slope; t.aspect = aspect;
    return t;
  }
  // Slope and aspect over a wider window (±r pixels, ~50 m at r = 2): a
  // release area's mean steepness rather than one pixel of rock.
  coarse(gx, gy, r = 2) {
    const h = (di, dj) => this.height(gx + di * r, gy + dj * r);
    const a = h(-1, -1), b = h(0, -1), c = h(1, -1), d = h(-1, 0), f = h(1, 0), g = h(-1, 1), hh = h(0, 1), k = h(1, 1);
    if (![a, b, c, d, f, g, hh, k].every(Number.isFinite)) return null;
    const m = this.mpp(gy) * r, dx = ((c + 2 * f + k) - (a + 2 * d + g)) / (8 * m), dy = ((g + 2 * hh + k) - (a + 2 * b + c)) / (8 * m);
    return { slope: Math.atan(Math.hypot(dx, dy)) / DEG, aspect: (Math.atan2(-dx, dy) / DEG + 360) % 360 };
  }
  at(gx, gy) {
    const t = this.tile(gx, gy); if (!t) return null;
    this.slopes(t);
    const k = (gy - t.y * this.size) * this.size + (gx - t.x * this.size);
    return { slope: t.slope[k], aspect: t.aspect[k], ele: t.heights[k] };
  }
  // The tiles (x, y) within `margin` metres of the samples.
  static tilesFor(samples, margin, zoom = 12) {
    const n = 2 ** zoom, out = new Set();
    for (const s of samples) {
      const dLat = margin / 111320, dLon = margin / (111320 * Math.cos(s.lat * DEG));
      for (const [lat, lon] of [[s.lat - dLat, s.lon - dLon], [s.lat + dLat, s.lon + dLon], [s.lat - dLat, s.lon + dLon], [s.lat + dLat, s.lon - dLon]]) {
        const x = Math.floor((lon + 180) / 360 * n), y = Math.floor((1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI) / 2 * n);
        out.add(`${x}/${y}`);
      }
    }
    return [...out].map(k => k.split('/').map(Number));
  }
}

// The woods of a vector tile (OpenMapTiles) as size × size pixels, 1 in them.
export function woodMask(buffer, size = 512) {
  const mask = new Uint8Array(size * size), { extent, ways } = decodeLayer(buffer, 'landcover', 3), k = size / extent;
  for (const { props, lines: rings } of ways) {
    if (props.class !== 'wood') continue;
    let top = Infinity, bottom = -Infinity;
    for (const r of rings) for (let i = 1; i < r.length; i += 2) { top = Math.min(top, r[i]); bottom = Math.max(bottom, r[i]); }
    // Even-odd along each row of pixel centres: the holes stay out.
    for (let j = Math.max(0, Math.floor(top * k)); j < Math.min(size, bottom * k); j++) {
      const y = (j + .5) / k, xs = [];
      for (const r of rings) for (let i = 0; i < r.length; i += 2) {
        const n = (i + 2) % r.length, y0 = r[i + 1], y1 = r[n + 1];
        if ((y0 <= y) !== (y1 <= y)) xs.push((r[i] + (y - y0) / (y1 - y0) * (r[n] - r[i])) * k);
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) mask.fill(1, j * size + Math.min(size, Math.max(0, Math.ceil(xs[i] - .5))), j * size + Math.min(size, Math.max(0, Math.ceil(xs[i + 1] - .5))));
    }
  }
  return mask;
}

// The slopes that matter at one route sample ({ at, t, lat, lon, ele }):
// the steepest within `near` metres up to 55° over ~50 m (steeper: rock;
// alpha null) and those above that can
// reach it, one per aspect (16), 100 m of elevation, reach band, distance band
// (NEAR_TRACK, WHOLE_SLOPE) and forest or not (the steepest). Each { slope, aspect, ele, alpha, dist, forest }.
export function slopesAt(sample, grid, { radius = 1200, near = 15, stride = 2 } = {}) {
  const [fx, fy] = grid.project(sample.lat, sample.lon), ix = Math.round(fx), iy = Math.round(fy), mpp = grid.mpp(fy);
  const h0 = Number.isFinite(sample.ele) ? sample.ele : grid.height(ix, iy);
  const out = { at: sample.at, t: sample.t ?? 0, lat: sample.lat, lon: sample.lon, ele: h0, slopes: [] };
  if (!Number.isFinite(h0)) return out;
  const rn = Math.max(1, Math.round(near / mpp));
  // The slope you are on, over ~50 m like release areas (a road cut or a
  // bank of a few metres is not an avalanche slope).
  const on = [null, null]; // In the open, in forest.
  for (let dy = -rn; dy <= rn; dy++) for (let dx = -rn; dx <= rn; dx++) {
    if (dx * dx + dy * dy > rn * rn) continue;
    const w = grid.coarse(ix + dx, iy + dy), e = grid.height(ix + dx, iy + dy);
    if (!w || w.slope > 55) continue;
    const forest = grid.wooded(ix + dx, iy + dy), k = +forest;
    if (!on[k] || w.slope > on[k].slope) on[k] = { ...w, ele: e, forest };
  }
  for (const s of on.filter(s => s?.slope >= 20).sort((a, b) => b.slope - a.slope)) out.slopes.push({ slope: s.slope, aspect: s.aspect, ele: s.ele, alpha: null, dist: 0, forest: s.forest });
  const R = Math.round(radius / mpp), kept = new Map();
  for (let dy = -R; dy <= R; dy += stride) for (let dx = -R; dx <= R; dx += stride) {
    const d2 = dx * dx + dy * dy;
    if (d2 > R * R || d2 <= rn * rn) continue;
    const p = grid.at(ix + dx, iy + dy);
    if (!p || p.slope < 25 || p.ele - h0 < 30) continue;
    // Release areas: 25–55° over ~50 m (steeper rock sluffs, rarely slabs).
    const wide = grid.coarse(ix + dx, iy + dy);
    if (!wide || wide.slope < 25 || wide.slope > 55) continue;
    const c = { ...wide, ele: p.ele }, dh = c.ele - h0;
    const dist = Math.sqrt(d2) * mpp, alpha = Math.atan2(dh, dist) / DEG;
    if (alpha < 20) continue;
    if (angleDiff(c.aspect, (Math.atan2(-dx, dy) / DEG + 360) % 360) > 60) continue;
    // The way down: no ridge (it keeps falling at least half as fast as the
    // straight line, give or take 15 m) and no hollow deeper than 40 m
    // before the route (a counter-slope stops it).
    let clear = true;
    for (let k = 1; k < 6 && clear; k++) {
      const f = k / 6, h = grid.height(Math.round(ix + dx * (1 - f)), Math.round(iy + dy * (1 - f)));
      if (Number.isFinite(h) && (h > c.ele - .5 * f * dh + 15 || h < h0 - 40)) clear = false;
    }
    if (!clear) continue;
    const forest = grid.wooded(ix + dx, iy + dy);
    const key = `${Math.round(c.aspect / 22.5) % 16},${Math.round(c.ele / 100)},${alpha >= FULL_REACH ? 0 : alpha >= 24 ? 1 : 2},${dist <= NEAR_TRACK ? 0 : dist <= WHOLE_SLOPE ? 1 : 2},${+forest}`, old = kept.get(key);
    if (!old || c.slope > old.slope) kept.set(key, { slope: c.slope, aspect: c.aspect, ele: c.ele, alpha, dist, forest });
  }
  out.slopes.push(...kept.values());
  return out;
}

// --- Assessment ------------------------------------------------------------------------
// Each analysed point (slopesAt, with `region`) at a start (ms): its class
// and the slope that sets it (`forest`: every slope that flags it is in one). regions: Map id → bulletins; conditions(at,
// time): the forecast there (for wet snow), or null; snow(point, time): the
// snow line there, or null (then only the bulletin's "no snow" bands count).
export function assess(points, regions, start, { conditions = null, snow = null } = {}) {
  let sun = null, sunAt = -Infinity;
  return points.map(p => {
    const time = start + p.t * 1000, pick = bulletinAt(regions.get(p.region), time);
    if (!pick || !p.slopes.length) return { ...p, time, cls: 0, bulletin: pick?.bulletin ?? null, assumed: pick?.assumed ?? false };
    if (Math.abs(time - sunAt) > 600e3) { sun = sunPosition(new Date(time), p.lat, p.lon); sunAt = time; }
    let w, best = null, open = false;
    const line = snow?.(p, time) ?? null;
    for (const s of p.slopes) {
      if (snowFree(s, pick.bulletin, time, line)) continue;
      const wet = pick.bulletin.problems.some(q => q.type === 'wet_snow') ? warming(s, sun, w === undefined ? (w = conditions?.(p.at, time) ?? null) : w) : false;
      const c = classify(s, pick.bulletin, time, { wet });
      if (c && !s.forest) open = true;
      if (c && (!best || c.cls > best.cls || (c.cls === best.cls && (s.alpha == null) && best.slope.alpha != null))) best = { ...c, slope: s };
    }
    return { ...p, time, cls: best?.cls ?? 0, why: best, forest: !!best && !open, bulletin: pick.bulletin, assumed: pick.assumed };
  });
}
// Only the slopes some rating of the region's bulletins could flag (steep
// enough at its highest level, reached at that level's alpha angle).
export function prune(points, regions) {
  const top = new Map();
  for (const [id, list] of regions) top.set(id, Math.max(0, ...list.flatMap(b => b.ratings.map(r => r.level + (r.plus ? .5 : 0)))));
  return points.map(p => {
    const D = top.get(p.region) ?? 0;
    if (!D) return { ...p, slopes: [] };
    const min = limits(D).orange;
    return { ...p, slopes: p.slopes.filter(s => s.slope >= min && (s.alpha == null || s.alpha >= reach(D))) };
  });
}
// Consecutive flagged points as stretches ({ from, to, cls, why, points,
// forest: at all of them }), bridging single unflagged points.
export function stretches(assessed) {
  const out = [];
  let cur = null, gap = 0;
  for (const p of assessed) {
    if (p.cls) {
      if (cur && gap <= 1) { cur.to = p.at; cur.points.push(p); cur.forest &&= p.forest; if (p.cls > cur.cls || (p.cls === cur.cls && p.why.slope.slope > cur.why.slope.slope)) { cur.cls = p.cls; cur.why = p.why; } }
      else { cur = { from: p.at, to: p.at, cls: p.cls, why: p.why, points: [p], forest: p.forest }; out.push(cur); }
      gap = 0;
    } else gap++;
  }
  return out;
}
// The score the route weather adds for a start: 4 with a red stretch
// ("bad" in its scale), 1 with an orange one.
export const avalancheScore = assessed => { let m = 0; for (const p of assessed) if (p.cls > m) { m = p.cls; if (m === 2) break; } return m === 2 ? 4 : m; };
// Words for a stretch's reason.
export function describe(s) {
  const { slope, D, core } = s.why, aspect = aspectWord(aspectName(slope.aspect)), ele = Math.round(slope.ele / 10) * 10;
  const where = slope.alpha == null ? tf('{1}° {2} slope at {3} m', Math.round(slope.slope), aspect, ele) : tf('below {1}° {2} slopes at {3} m ({4} away, {5}° up)', Math.round(slope.slope), aspect, ele, slope.dist < 1000 ? `${Math.round(slope.dist / 10) * 10} m` : `${(slope.dist / 1000).toFixed(1)} km`, Math.round(slope.alpha));
  const level = `${dangerName(Math.floor(D))}${D % 1 ? '+' : ''}`;
  return core.length ? tf('{1}: {2}, {3} on this aspect and elevation', where, level, core.map(p => problemName(p.type)).join(` ${t('and')} `)) : tf('{1}: {2}, outside the problems’ aspects and elevations', where, level);
}

// --- Loading -------------------------------------------------------------------------
const CACHE = 'imks-data-avalanche', HOUR = 3600e3;
const localDate = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// One bulletin file (date, key): from the network (cached for an hour), else
// the cached copy; null when there is none (404: not published, out of season).
async function bulletinFile(date, key) {
  const url = `${BULLETIN_URL}/${date}/${date}-${key}.json`;
  let cache = null, cached = null;
  try { cache = await caches.open(CACHE); cached = await cache.match(url); } catch { /* no Cache Storage */ }
  const age = cached ? Date.now() - Number(cached.headers.get('x-fetched') || 0) : Infinity;
  // Automated browsers (tests) stay offline unless the page opts in.
  const offline = navigator.onLine === false || (navigator.webdriver === true && !globalThis.IMKS_AVALANCHE_ONLINE);
  if (cached && (age < HOUR || offline)) return cached.json();
  if (offline) return null;
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    try { await cache?.put(url, new Response(JSON.stringify(json), { headers: { 'content-type': 'application/json', 'x-fetched': String(Date.now()) } })); } catch { /* not kept */ }
    return json;
  } catch (error) {
    if (cached) return cached.json();
    throw error;
  }
}
// Removes kept bulletins of days before `date` (never read again).
export async function dropOldBulletins(date, store = globalThis.caches) {
  try {
    const cache = await store.open(CACHE);
    for (const request of await cache.keys()) { const day = /\/(\d{4}-\d\d-\d\d)\//.exec(request.url)?.[1]; if (day && day < date) await cache.delete(request); }
  } catch { /* no Cache Storage */ }
}
// The bulletins of some areas (keys) for yesterday, today and tomorrow (the
// next day's appears around 17:00).
export async function loadBulletins(keys, now = Date.now()) {
  const dates = [-1, 0, 1].map(k => localDate(now + k * 864e5)), out = [];
  let failed = null;
  await Promise.all(keys.flatMap(key => dates.map(async date => {
    try { const json = await bulletinFile(date, key); if (json) out.push(...parseBulletins(json, key)); } catch (error) { failed = error; }
  })));
  await dropOldBulletins(dates[0]);
  if (!out.length && failed) throw new Error(`Could not reach avalanche.report (${failed.message})`);
  // The same bulletin can be in two days' files.
  const seen = new Set();
  return out.filter(b => !seen.has(b.id + b.from) && seen.add(b.id + b.from));
}
let regionsPromise = null;
export function loadRegions() {
  regionsPromise ||= import('./avalanche-regions.js').then(() => globalThis.TERRA_AVALANCHE_REGIONS || []).catch(error => { regionsPromise = null; throw error; });
  return regionsPromise;
}

// --- UI -----------------------------------------------------------------------------
const pad = n => String(n).padStart(2, '0');
const clock = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const km = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
const DAY = { format: ms => new Date(ms).toLocaleDateString(getLocale(), { weekday: 'short', day: 'numeric' }) };
export const CLASS_COLOURS = ['', '#f08c00', '#d42a1e'];
const escapeHTML = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const REACH_NOTE = 'Slopes above the route count within 100 m up to moderate danger, as care at most; at considerable fully within 300 m, and as care farther up; at high, all of them. Slopes with a wet or gliding snow problem count at any distance, below considerable as care. No warning does not mean that a slope is safe.';

// A stretch is shown this far (m) beyond its first and last points.
const MARGIN = 20;
// The Avalanches section of the route sheet. demTile(x, y) → z12 RGBA tile;
// mapTile(z, x, y, signal) → the map's vector tile, or null (forests);
// conditions(at, time) → forecast; onChange() redraws the chart and the map
// overlay; onScores() when the start scores change; onFocus(stretch) shows it.
export function routeAvalanche(root, { demTile, mapTile = null, conditions = () => null, onChange = () => {}, onScores = () => {}, onFocus = () => {} } = {}) {
  const summary = root.querySelector('summary .av-now'), body = root.querySelector('.av-bulletins'), list = root.querySelector('.av-stretches'), source = root.querySelector('.av-source');
  let job = 0, geometry = '', grid = null, points = null, active = null, regions = null, start = Date.now(), assessed = null, found = [];
  const scores = new Map();
  let floor = null, lines = [];
  // Snow lines: forecast grids (snowForecasts) around places ~30 km apart
  // along the route, each point tied to its nearest (p.snowGrid); lines by
  // grid and hour.
  let snowGrids = [], snowFor = '', snowAt = 0;
  const snowLines = new Map();
  const snow = (p, time) => {
    const forecasts = snowGrids[p.snowGrid];
    if (!forecasts) return null;
    const k = `${p.snowGrid}:${Math.round(time / HOUR)}`;
    if (!snowLines.has(k)) snowLines.set(k, snowLineFrom(forecasts, time));
    return snowLines.get(k);
  };
  async function loadSnow(key) {
    const centres = [];
    for (const p of points) {
      let k = centres.findIndex(c => Math.hypot(c[0] - p.lat, (c[1] - p.lon) * Math.cos(p.lat * DEG)) < .14);
      if (k < 0) { k = centres.length; centres.push([p.lat, p.lon]); }
      p.snowGrid = k;
    }
    const offline = navigator.onLine === false || (navigator.webdriver === true && !globalThis.IMKS_AVALANCHE_ONLINE);
    const grids = await Promise.all(centres.map(c => snowForecasts(c, { offline }).catch(() => null)));
    if (snowFor !== key || geometry !== key || !grids.some(Boolean)) return;
    snowGrids = grids; snowLines.clear();
    if (!active) return;
    active = prune(points, regions);
    scores.clear(); floor = null; render(); onScores();
  }
  const hide = () => { job++; root.hidden = true; points = null; active = null; assessed = null; found = []; geometry = ''; scores.clear(); floor = null; snowGrids = []; snowFor = ''; snowLines.clear(); onChange(); };
  async function update(profile) {
    const samples = profile?.samples;
    if (!samples?.length || !samples.some(s => Number.isFinite(s.ele))) { hide(); return; }
    const key = `${samples.length}:${samples[0].lat},${samples[0].lon}:${samples.at(-1).lat},${samples.at(-1).lon}:${profile.length}`;
    const mine = ++job;
    try {
      // Which warning regions the route crosses (every ~250 m).
      const areas = await loadRegions();
      if (mine !== job) return;
      const step = Math.max(1, Math.floor(samples.length / Math.max(1, profile.length / 250)));
      const ids = new Map();
      for (let i = 0; i < samples.length; i += step) { const r = regionAt(areas, samples[i].lat, samples[i].lon); if (r) ids.set(r.id, r.key); }
      if (!ids.size) { hide(); return; }
      if (key !== geometry) { points = null; active = null; assessed = null; found = []; }
      root.hidden = false; summary.textContent = 'Avalanches: loading the bulletin…';
      const bulletins = await loadBulletins([...new Set(ids.values())]);
      if (mine !== job) return;
      regions = byRegion(bulletins);
      if (![...ids.keys()].some(id => regions.get(id)?.some(b => b.ratings.length))) { hide(); return; }
      if (key !== geometry || !points) {
        summary.textContent = 'Avalanches: reading the slopes along the route…';
        points = await analyse(samples, mine, areas);
        if (mine !== job) return;
        geometry = key; lines = measureLines(profile.lines);
      }
      active = prune(points, regions);
      scores.clear(); floor = null; render(); onScores();
      // The snow line follows (the check stands without it meanwhile).
      if (snowFor !== key || Date.now() - snowAt > HOUR) {
        snowFor = key; snowAt = Date.now(); snowGrids = []; snowLines.clear();
        loadSnow(key);
      }
    } catch (error) {
      if (mine !== job) return;
      root.hidden = false; root.dataset.level = '0';
      summary.textContent = `${t('Avalanches:')} ${t(error.message)}`; body.replaceChildren(); list.replaceChildren();
    }
  }
  // The forests on the map, for a note: the check goes on without those not
  // read within a few seconds.
  async function loadWoods(tiles) {
    if (!mapTile) return;
    const into = grid, controller = new AbortController(), timer = setTimeout(() => controller.abort(), 6000), queue = [...tiles];
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length && !controller.signal.aborted) {
        const [x, y] = queue.shift();
        try { const data = await mapTile(into.zoom, x, y, controller.signal); if (data) into.addWood(x, y, woodMask(data, into.size)); } catch { /* not known: no note there */ }
      }
    }));
    clearTimeout(timer);
  }
  // Slopes at a point every 40 m (in chunks, so the page stays responsive).
  async function analyse(samples, mine, areas) {
    grid = new DemGrid();
    const picked = [];
    let next = 0;
    for (const s of samples) if (s.at >= next || s === samples.at(-1)) { picked.push(s); next = s.at + 40; }
    const tiles = DemGrid.tilesFor(picked, 1300);
    let missing = 0;
    await Promise.all(tiles.map(async ([x, y]) => { try { grid.add(x, y, DemGrid.decode(await demTile(x, y))); } catch { missing++; } }));
    if (missing === tiles.length) throw new Error('no terrain model here (offline?)');
    await loadWoods(tiles);
    if (mine !== job) return [];
    const out = [];
    for (let i = 0; i < picked.length; i++) {
      const p = slopesAt(picked[i], grid);
      p.region = regionAt(areas, p.lat, p.lon)?.id ?? null;
      out.push(p);
      if (i % 25 === 24) {
        summary.textContent = `Avalanches: reading the slopes along the route… ${Math.round(i / picked.length * 100)} %`;
        await new Promise(resolve => setTimeout(resolve, 0));
        if (mine !== job) return out;
      }
    }
    grid = null;
    return out;
  }
  function setStart(ms) { start = ms; if (active) render(); }
  // The forecast arrived or changed (wet snow depends on it).
  function weatherChanged() { scores.clear(); floor = null; if (active) render(); }
  // The score for a start, by half hour (the timeline asks ~400 times),
  // above the best of the week: terrain flagged at every start says so in
  // this section and on the map, but would only hide the weather's
  // differences on the timeline; what remains are the starts that are worse
  // (afternoon ratings, wet snow in the sun, a worse bulletin).
  const raw = ms => {
    const k = Math.round(ms / 1800e3);
    if (!scores.has(k)) scores.set(k, avalancheScore(assess(active, regions, ms, { conditions, snow })));
    return scores.get(k);
  };
  function score(ms) {
    if (!active) return 0;
    if (floor === null) {
      const day = new Date(); day.setHours(0, 0, 0, 0);
      floor = Infinity;
      for (let d = 0; d < 7 && floor > 0; d++) for (const h of [3, 7, 10, 13, 16, 20]) floor = Math.min(floor, raw(+day + d * 864e5 + h * 3600e3));
    }
    return Math.max(0, raw(ms) - floor);
  }
  function render() {
    assessed = assess(active, regions, start, { conditions, snow });
    found = stretches(assessed);
    const used = new Map();
    for (const p of assessed) if (p.bulletin && !used.has(p.bulletin)) used.set(p.bulletin, p);
    const worst = Math.max(0, ...found.map(s => s.cls));
    root.dataset.level = String(worst ? worst + 1 : 0);
    const top = [...used.keys()].reduce((m, b) => Math.max(m, ...b.ratings.map(r => r.level + (r.plus ? .5 : 0))), 0);
    const red = found.filter(s => s.cls === 2).length, orange = found.length - red;
    summary.innerHTML = `<span class="av-level" style="--c:${DANGER_COLOURS[Math.floor(top)]}">${Math.floor(top)}${top % 1 ? '+' : ''}</span><span>${t('Avalanches:')} ${dangerName(Math.floor(top))}${top % 1 ? '+' : ''} · ${found.length ? `${red ? `<b>${tf(red > 1 ? '{1} stretches to avoid' : '{1} stretch to avoid', red)}</b>` : ''}${red && orange ? ', ' : ''}${orange ? tf('{1} for care', orange) : ''}` : t('no steep slopes flagged')}</span>`;
    body.innerHTML = [...used].map(([b, p]) => {
      const names = [...new Set(points.filter(q => b.regions.includes(q.region)).map(q => b.names[q.region]))].join(', ');
      const ratings = b.ratings.map(r => `<span class="av-level" style="--c:${DANGER_COLOURS[r.level]}">${r.level}${r.plus ? '+' : ''}</span> ${r.lower != null ? tf('above {1} m', r.lower) : r.upper != null ? tf('below {1} m', r.upper) : t('all elevations')}${r.period !== 'all_day' ? ` ${t(r.period === 'earlier' ? '(morning)' : '(afternoon)')}` : ''}`).join(' · ');
      const problems = b.problems.map(q => `${problemName(q.type)} (${[...q.aspects].map(aspectWord).join(' ')}${q.lower != null ? `, ${tf('above {1} m', q.lower)}` : ''}${q.upper != null ? `, ${tf('below {1} m', q.upper)}` : ''}${q.period !== 'all_day' ? `, ${t(q.period === 'earlier' ? 'morning' : 'afternoon')}` : ''})`).join('; ');
      const valid = `${DAY.format(b.from)} ${clock(b.from)} – ${DAY.format(b.to)} ${clock(b.to)}`;
      return `<li><p><b>${escapeHTML(names || b.regions[0])}</b>: ${ratings || t('no rating')}${p.assumed ? ` <span class="av-assumed">${tf('(bulletin valid {1}; assumed unchanged at your start)', valid)}</span>` : ''}</p>${problems ? `<p>${t('Problems:')} ${escapeHTML(problems)}</p>` : ''}${b.highlights ? `<p class="av-highlights">${escapeHTML(b.highlights)}</p>` : ''}<p class="hint">${escapeHTML(b.provider)}${b.website ? ` · <a href="${escapeHTML(b.website)}" target="_blank" rel="noopener">${t('full bulletin')}</a>` : ''}${b.tendency ? ` · ${t('tendency:')} ${escapeHTML(t(b.tendency))}` : ''}</p></li>`;
    }).join('');
    list.innerHTML = found.map((s, i) => `<li data-level="${s.cls}"><button type="button" data-i="${i}"><b>${t(s.cls === 2 ? 'Avoid' : 'Care')}</b> ${km(s.from)}${km(s.to) !== km(s.from) ? `–${km(s.to)}` : ''} ${tf('at {1}:', clock(s.points[0].time))} ${escapeHTML(describe(s))}.${s.forest ? ` <span class="av-forest">${t('Steep slope in forest: may be less exposed if the trees are dense.')}</span>` : ''}</button></li>`).join('');
    list.hidden = !found.length;
    for (const b of list.querySelectorAll('button')) b.onclick = () => onFocus(found[Number(b.dataset.i)]);
    source.innerHTML = `${t('Each point of the route every 40 m is checked against the bulletin at the time you get there: the steepest slope within 15 m, and the slopes above (25–55° over ~50 m, facing the route, within 1.2 km) that avalanches from them could reach. Red: steeper than the reduction method allows at that danger level (40° moderate, 35° considerable, 30° high; one level lower outside the problems’ aspects and elevations); orange: within 5° of it. Wet snow counts only where the slope is in the sun or above freezing.')} ${t(REACH_NOTE)} ${t(snowGrids.some(Boolean) ? 'Slopes below the forecast snow line or in the bulletin’s “no snow” band are left out.' : 'Slopes below the forecast snow line (not loaded) or in the bulletin’s “no snow” band are left out.')} ${t('Terrain from a ~13 m elevation model: cornices, small terrain traps and the actual snow are not seen. Forest comes from the map, which does not tell how dense it is: it is only noted and never lowers a warning.')} <b>${t('A planning aid only: read the full bulletin and judge on the spot.')}</b> ${t(AVALANCHE_ATTRIBUTION)}.`;
    onChange();
  }
  // The chart band and the map overlay.
  function band(at) {
    if (!assessed) return null;
    for (const s of found) if (at >= s.from - MARGIN && at <= s.to + MARGIN) return CLASS_COLOURS[s.cls];
    return null;
  }
  // (The overlay follows the route's own line, not the points checked.)
  function features() {
    return found.map(s => ({ type: 'Feature', properties: { cls: s.cls }, geometry: { type: 'MultiLineString', coordinates: linePart(lines, s.from - MARGIN, s.to + MARGIN) } }));
  }
  function readout(at) {
    const s = found.find(f => at >= f.from - MARGIN && at <= f.to + MARGIN);
    return s ? ` · ${t(s.cls === 2 ? 'avalanche terrain: avoid' : 'avalanche terrain: care')}` : '';
  }
  // The stretches as they are when the start of the route is (or would have
  // been) passed at `ms`: for a route being followed, whatever start is chosen here.
  const risksAt = ms => active ? stretches(assess(active, regions, ms, { conditions, snow })) : null;
  // The section's texts are put together in the interface language: again in the new one.
  onLanguageChange(() => { if (active && !root.hidden) render(); });
  return { update, setStart, weatherChanged, score, band, readout, features, risksAt, hide };
}

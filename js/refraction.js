// Atmospheric refraction by ray tracing through a layered (spherically
// symmetric) atmosphere: for each apparent elevation at the eye, the true
// direction the light comes from (or the ground, or a trapped ray), for
// three wavelengths (red, green, blue: dispersion, the green rim), with the
// air columns along the bent path (the transmission of a setting Sun).
//
// A profile is { key, seaPressure (hPa at sea level), temperature(z) (K at
// height z, metres above sea level) }; pressure follows hydrostatically.
// standardProfile: a standard lapse rate from the conditions at the eye;
// weather.js builds profiles from the forecast, with the surface layer over
// the sea or the ground where mirages form.
//
// Method: in a spherically symmetric medium n·r·cos e = K is constant along
// a ray (Bouguer). With m(r) = n(r)·r piecewise linear between height
// levels, the central angle ∫ K dr / (r √(m² − K²)) and the path length
// have closed forms per level (acosh), exact through turning points. A ray
// turns back where m falls below K: going down, at its lowest point (an
// inferior mirage when that happens in a warm surface layer); going up, it
// is trapped (a duct). Rays reaching the sea surface see the ground.
import { EARTH_RADIUS } from './scattering.js';

const G = 9.80665, RD = 287.053, TOP = 80000, D2R = Math.PI / 180;
// Effective wavelengths (µm) of the display's red, green and blue.
export const REFRACTION_WAVELENGTHS = [0.61, 0.55, 0.465];
// (n − 1) per hPa/K of dry air at a wavelength (Edlén-type dispersion);
// water vapour changes optical refractivity by under 0.1 % and is left out.
export const refractivityScale = lambda => 7.76e-5 * (1 + 7.52e-3 / (lambda * lambda));
const SCALES = REFRACTION_WAVELENGTHS.map(refractivityScale);

// Height levels (m): 2 cm apart at the surface (mirages form in its lowest
// metres), 6 % apart above, at most 1 km apart, to 80 km.
const LEVELS = (() => {
  const z = [0];
  while (z[z.length - 1] < TOP) { const h = z[z.length - 1]; z.push(Math.min(TOP, h + Math.min(1000, Math.max(0.02, 0.06 * h)))); }
  return z;
})();

// The 1976 standard atmosphere's temperature above 11 km.
const STD = [[11000, 216.65, 0], [20000, 216.65, 0.001], [32000, 228.65, 0.0028], [47000, 270.65, 0], [51000, 270.65, -0.0028], [71000, 214.65, -0.002]];
export function upperTemperature(z) {
  let k = STD.length - 1;
  while (k > 0 && z < STD[k][0]) k--;
  const [z0, t0, l] = STD[k];
  return t0 + l * (z - z0);
}
// A standard lapse rate (6.5 K/km) from the eye's air: temperature (°C) and
// pressure (hPa) at height h (m), to the tropopause; the standard atmosphere
// above. No surface layer: no mirages.
export function standardProfile({ temperature = 10, pressure = null } = {}, h = 0) {
  const T0 = 273.15 + temperature, p0 = pressure ?? 1013.25 * Math.max(0.001, 1 - 2.25577e-5 * h) ** 5.25588;
  const Tsea = T0 + 0.0065 * h, seaPressure = p0 * (Tsea / T0) ** (G / (RD * 0.0065));
  const trop = Math.max(216.65, Tsea - 0.0065 * 11000);
  return {
    key: `std:${temperature.toFixed(2)}:${p0.toFixed(2)}:${Math.round(h)}`, seaPressure,
    temperature: z => z < 11000 ? Math.max(216.65, Tsea - 0.0065 * z) : z < 12000 ? trop + (upperTemperature(z) - trop) * (z - 11000) / 1000 : upperTemperature(z),
  };
}

const ozone = z => Math.max(0, 1 - Math.abs(z - 25000) / 15000);
// One ray of invariant K (channel c): its true elevation, or NaN when it
// meets the ground (L.status 1) or is trapped (2). out (optional): the air
// columns along it. F: acosh(m/K) at the levels, filled lazily.
function traceRay(L, c, K, down, F, out) {
  const { r, m, s, ie, n } = L, mc = m[c], sc = s[c];
  const acosh = x => { const d = x - K; return d <= 0 ? 0 : Math.log1p((d + Math.sqrt(d * (x + K))) / K); };
  let theta = 0, cR = 0, cA = 0, cO = 0;
  // A level from its lower end (or from the lowest point ra, where m = K),
  // k times (2: down and back up).
  const add = (i, ra, ma, fa, k) => {
    const rb = r[i + 1], mb = mc[i + 1];
    let I;
    if (Math.abs(sc[i]) > 1e-9) I = ((F[i + 1] ??= acosh(mb)) - fa) / sc[i];
    else { const mm = (ma + mb) / 2; I = (rb - ra) / Math.sqrt(Math.max(1e-6, (mm - K) * (mm + K))); }
    const rm = (ra + rb) / 2;
    theta += K / rm * I * k;
    if (out) { const z = rm - EARTH_RADIUS, path = (ma + mb) / 2 * I * k; cR += Math.exp(-z / 8000) * path; cA += Math.exp(-z / 1500) * path; cO += ozone(z) * path; }
  };
  L.status = 0;
  if (down) {
    // The lowest point: where m first falls below K under the eye.
    let j = ie;
    while (j > 0 && mc[j - 1] >= K) j--;
    if (j === 0) { L.status = 1; return NaN; }
    const rp = r[j - 1] + (K - mc[j - 1]) / (mc[j] - mc[j - 1]) * (r[j] - r[j - 1]);
    add(j - 1, rp, K, 0, 2);
    for (let i = j; i < ie; i++) add(i, r[i], mc[i], F[i] ??= acosh(mc[i]), 2);
  }
  for (let i = ie; i < n - 1; i++) {
    if (mc[i + 1] < K) { L.status = 2; return NaN; }
    add(i, r[i], mc[i], F[i] ??= acosh(mc[i]), 1);
  }
  if (out) { out[0] = cR; out[1] = cA; out[2] = cO; }
  return Math.acos(Math.min(1, K / mc[n - 1])) - theta;
}

// Apparent elevations traced: dense (0.005°, 18") from 0.5° below the
// geometric horizon to 1.2° above it, where mirages and the squashed discs
// are; 0.02° to 3°, then coarser to the zenith.
function elevations(dip) {
  const e = [], lo = Math.floor((-dip - 0.5) / 0.005) * 0.005, mid = lo + 340 * 0.005;
  for (let i = 0; i < 340; i++) e.push(lo + i * 0.005);
  for (let x = mid, i = 0; mid + i * 0.02 < 3 - 1e-9; i++) e.push(mid + i * 0.02);
  for (let i = 0; i < 27; i++) e.push(3 + i * 0.1 * (1 + i / 9));
  const from = e[e.length - 1];
  for (let i = 1; i <= 14; i++) e.push(from + (30 - from) * i / 14);
  for (let i = 1; i <= 24; i++) e.push(30 + i * 2.5);
  return Float64Array.from(e, x => x * D2R);
}

// The refraction table for an eye at height `eye` (m above sea level).
// e: apparent elevations (rad, ascending); a[c]: true elevations (rad; NaN:
// the ray meets the ground or is trapped); kind (green): 0 sky, 1 ground,
// 2 trapped; columns (green, 3 per elevation): the molecular (e^(−z/8 km)),
// aerosol (e^(−z/1.5 km)) and ozone columns (m) along the ray, as
// scattering.js integrates them; horizon: the apparent elevation (rad) where
// the ground ends; k: the refraction coefficient (ray curvature over the
// Earth's) that puts a terrain's sea horizon there.
export function traceRefraction(profile, eye = 0) {
  const H = Math.max(0, eye), z = LEVELS.filter(x => Math.abs(x - H) > 1e-3);
  z.push(H); z.sort((x, y) => x - y);
  const n = z.length, ie = z.indexOf(H), r = new Float64Array(n), T = new Float64Array(n), p = new Float64Array(n);
  for (let i = 0; i < n; i++) { r[i] = EARTH_RADIUS + z[i]; T[i] = profile.temperature(z[i]); }
  p[0] = profile.seaPressure;
  for (let i = 1; i < n; i++) p[i] = p[i - 1] * Math.exp(-G * (z[i] - z[i - 1]) / (RD * (T[i] + T[i - 1]) / 2));
  const m = SCALES.map(k => Float64Array.from(r, (x, i) => (1 + k * p[i] / T[i]) * x));
  const s = m.map(mc => Float64Array.from({ length: n - 1 }, (_, i) => (mc[i + 1] - mc[i]) / (r[i + 1] - r[i])));
  const dip = Math.acos(EARTH_RADIUS / (EARTH_RADIUS + H)) / D2R, e = elevations(dip), N = e.length;
  const a = SCALES.map(() => new Float64Array(N)), kind = new Uint8Array(N), columns = new Float32Array(N * 3), out = [0, 0, 0];
  const L = { r, m, s, ie, n, status: 0 };
  for (let j = 0; j < N; j++) for (let c = 0; c < 3; c++) {
    a[c][j] = traceRay(L, c, m[c][ie] * Math.cos(e[j]), e[j] < 0, new Array(n), c === 1 ? out : null);
    if (c === 1) { kind[j] = L.status; columns[j * 3] = out[0]; columns[j * 3 + 1] = out[1]; columns[j * 3 + 2] = out[2]; }
  }
  let horizon = e[0];
  for (let j = 0; j < N - 1; j++) if (kind[j] === 1) horizon = (e[j] + e[j + 1]) / 2;
  // A constant-k sea horizon from height H dips √(2H(1−k)/R); from near the
  // sea, k is the profile's in its lowest 100 m.
  let k;
  if (H >= 2) k = 1 - horizon * horizon * EARTH_RADIUS / (2 * H);
  else { const i = z.findIndex(x => x >= 100); k = -EARTH_RADIUS * ((m[1][i] / r[i] - 1) - (m[1][0] / r[0] - 1)) / (z[i] - z[0]); }
  k = Math.max(-2, Math.min(0.95, k));
  // (ray: the levels, to trace single rays later: horizonElevation)
  return { key: `${profile.key}@${Math.round(H)}`, eye: H, e, a, kind, columns, horizon, k, direct: a.map(ac => directBranch(e, ac)), ray: { r, m, s, ie, n, status: 0 } };
}

// The direct (upper) image: from the zenith down, the elevations whose true
// elevation keeps decreasing; below its lowest point (the "sunset" of a
// mirage, or the horizon) a point source has no direct image.
function directBranch(e, a) {
  const de = [], da = [];
  let last = Infinity;
  for (let j = e.length - 1; j >= 0; j--) {
    if (!(a[j] < last)) break;
    de.push(e[j]); da.push(a[j]); last = a[j];
  }
  return { e: Float64Array.from(de), a: Float64Array.from(da) };
}

const search = (x, v, N) => { let lo = 0, hi = N - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (v[mid] <= x) lo = mid; else hi = mid; } return lo; };
// The true elevation seen at apparent elevation x (rad), channel c (0 red,
// 1 green, 2 blue); NaN on the ground or along a trapped ray. Above the
// table, refraction falls as the cotangent.
export function trueElevation(table, x, c = 1) {
  const { e } = table, a = table.a[c], N = e.length;
  // (the table reaches the zenith, where the refraction is none)
  if (x >= e[N - 1]) { const top = Math.tan(Math.PI / 2 - e[N - 1]); return top < 1e-12 ? x : x - (e[N - 1] - a[N - 1]) * Math.tan(Math.PI / 2 - x) / top; }
  if (x <= e[0]) return NaN;
  const lo = search(x, e, N), t = (x - e[lo]) / (e[lo + 1] - e[lo]);
  return a[lo] + (a[lo + 1] - a[lo]) * t;
}
// The apparent elevation (rad) of a point at true elevation y: its direct
// image. Below the lowest direct image (hidden by the horizon), the
// refraction there is kept, so positions stay continuous.
export function apparentElevation(table, y, c = 1) {
  const { e, a } = table.direct[c], N = e.length;
  if (!N) return y;
  if (y >= a[0]) { const base = Math.tan(Math.PI / 2 - a[0]); if (base < 1e-12) return y; const top = Math.min(y, Math.PI / 2 - 1e-6); return y + (e[0] - a[0]) * Math.tan(Math.PI / 2 - top) / base; }
  if (y <= a[N - 1]) return y + e[N - 1] - a[N - 1];
  let lo = 0, hi = N - 1; // a descending
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (a[mid] >= y) lo = mid; else hi = mid; }
  const t = (y - a[lo]) / (a[hi] - a[lo]);
  return e[lo] + (e[hi] - e[lo]) * t;
}
// Whether a point at true elevation y has a direct image (above the
// horizon and above the lowest point of any mirage).
export const directlyVisible = (table, y, c = 1) => { const d = table.direct[c]; return d.a.length > 0 && y >= d.a[d.a.length - 1]; };
// The air columns along the ray at apparent elevation x (green), or null
// when it meets the ground or is trapped.
export function rayColumns(table, x, out = [0, 0, 0]) {
  const { e, columns, kind } = table, N = e.length;
  if (x <= e[0]) return null;
  let lo = N - 1, hi = N - 1;
  if (x < e[N - 1]) { lo = search(x, e, N); hi = lo + 1; }
  if (kind[lo] || kind[hi]) return null;
  const t = hi > lo ? (x - e[lo]) / (e[hi] - e[lo]) : 0;
  for (let k = 0; k < 3; k++) out[k] = columns[lo * 3 + k] * (1 - t) + columns[hi * 3 + k] * t;
  return out;
}
// The apparent elevations (rad) where true elevations within [lo, hi] are
// seen (all images), channel c: [from, to], or null.
export function imageRange(table, lo, hi, c = 1) {
  const { e } = table, a = table.a[c], N = e.length, within = v => v >= lo && v <= hi;
  let from = Infinity, to = -Infinity;
  for (let j = 0; j < N; j++) {
    const crosses = j + 1 < N && (within(a[j + 1]) || (a[j] - lo) * (a[j + 1] - lo) < 0 || (a[j] - hi) * (a[j + 1] - hi) < 0);
    if (within(a[j]) || crosses) { from = Math.min(from, e[Math.max(0, j - 1)]); to = Math.max(to, e[Math.min(N - 1, j + 1)]); }
  }
  if (hi > a[N - 1]) { from = Math.min(from, Math.max(e[N - 1], apparentElevation(table, lo, c))); to = Math.max(to, apparentElevation(table, hi, c)); }
  return from <= to ? [from, to] : null;
}

// Tables are kept for the last few profiles and eye heights.
const tables = new Map();
export function refractionTable(profile, eye = 0) {
  const H = Math.round(Math.max(0, eye)), key = `${profile.key}@${H}`;
  let t = tables.get(key);
  if (t) { tables.delete(key); tables.set(key, t); return t; }
  t = traceRefraction(profile, H);
  tables.set(key, t); if (tables.size > 24) tables.delete(tables.keys().next().value);
  return t;
}

// The weather's refraction (weather.js refractionSource): { place, profile(
// date ms, sector | null) → profile or null }, with the time it is for (ms).
// Set by the apps for the time they show; without it (or for hours it does
// not cover) the standard profile from the air settings.
let weather = null, weatherDate = null;
export function setWeatherRefraction(source, date = null) {
  const d = date == null ? null : Math.round(+date / 60000) * 60000;
  if (source === weather && d === weatherDate) return;
  // Only while the forecast covers the time.
  weather = source && d != null && source.profile(d, null) ? source : null; weatherDate = d;
}
// Directions: the forecast's surface layer differs over sea and land, so
// low objects use the table of their azimuth's sector (blended between the
// two nearest; one per forecast point), higher ones (above 5°, where the surface layer no longer
// matters) the general table.
export const REFRACTION_SECTORS = 8;
let memo = null;
function weatherProfile(sector) {
  if (!weather || weatherDate == null) return null;
  return weather.profile(weatherDate, sector);
}
// The table for an eye at height (m above sea level) with air settings
// ({ temperature °C, pressure hPa } at the eye), toward a sector (null:
// the general table).
export function currentTable(height = 0, settings = null, sector = null) {
  const T = settings?.temperature ?? 10, P = settings?.pressure ?? null, H = Math.round(Math.max(0, height));
  if (sector === null && memo && memo.H === H && memo.T === T && memo.P === P && memo.weather === weather && memo.date === weatherDate) return memo.table;
  const profile = weatherProfile(sector) || standardProfile({ temperature: T, pressure: P }, H);
  const table = refractionTable(profile, H);
  if (sector === null) memo = { H, T, P, weather, date: weatherDate, table };
  return table;
}
const sectorOf = az => { const x = ((az % 360) + 360) % 360 / (360 / REFRACTION_SECTORS); const i = Math.floor(x); return [i % REFRACTION_SECTORS, (i + 1) % REFRACTION_SECTORS, x - i]; };
// The nearest sector's table for an azimuth (degrees), e.g. for a disc.
export const tableToward = (height, settings, az) => weather ? currentTable(height, settings, Math.round(((az % 360) + 360) % 360 / (360 / REFRACTION_SECTORS)) % REFRACTION_SECTORS) : currentTable(height, settings);
// The table of the standard profile from the air settings, without the
// forecast.
export function standardTable(height = 0, settings = null) {
  const H = Math.round(Math.max(0, height));
  return refractionTable(standardProfile({ temperature: settings?.temperature ?? 10, pressure: settings?.pressure ?? null }, H), H);
}
// The table for the air at a time (ms) toward an azimuth (degrees): the
// forecast's, while the sky uses one and it covers that hour, else the
// standard one from the settings.
export function tableAt(height = 0, settings = null, az = null, date = null) {
  const sector = az == null ? null : Math.round(((az % 360) + 360) % 360 / (360 / REFRACTION_SECTORS)) % REFRACTION_SECTORS;
  const profile = weather && date != null ? weather.profile(date, sector) : null;
  return profile ? refractionTable(profile, Math.round(Math.max(0, height))) : standardTable(height, settings);
}
// The true elevation (rad) of a point seen on a horizon, along one traced
// ray (green): at apparent elevation x (rad), or with `below` (m), on the
// edge of a level surface that far under the eye (the sea when it is the
// eye's height), the ray that grazes it. Where that ray meets the ground
// or is trapped, or a mirage ends the direct image above the sea's edge,
// the lowest point with a direct image.
export function horizonElevation(table, x = 0, below = null) {
  const L = table.ray, m = L.m[1], eye = m[L.ie], d = table.direct[1], lowest = d.a.length ? d.a[d.a.length - 1] : NaN;
  let K = eye * Math.cos(x), down = x < 0;
  if (below > 0.01) {
    const r0 = EARTH_RADIUS + Math.max(0, table.eye - below);
    if (r0 === EARTH_RADIUS && d.e.length && d.e[d.e.length - 1] - table.horizon > 2e-4) return lowest;
    let i = 0;
    while (i < L.n - 2 && L.r[i + 1] < r0) i++;
    // just above m there, so the ray turns at r0
    K = Math.min(eye, (m[i] + (m[i + 1] - m[i]) * (r0 - L.r[i]) / (L.r[i + 1] - L.r[i])) * (1 + 1e-12));
    down = K < eye;
  }
  const y = traceRay(L, 1, K, down, new Array(L.n), null);
  return Number.isFinite(y) ? y : lowest;
}
// The refraction (degrees) of a point at true altitude alt (degrees) and
// azimuth az: its direct image's lift.
export function refractionAt(alt, height = 0, settings = null, az = null) {
  const y = alt * D2R, general = apparentElevation(currentTable(height, settings), y) - y;
  if (!weather || az == null || alt > 6) return general / D2R;
  const [i, j, f] = sectorOf(az), low = (apparentElevation(currentTable(height, settings, i), y) - y) * (1 - f) + (apparentElevation(currentTable(height, settings, j), y) - y) * f;
  const w = Math.max(0, Math.min(1, (alt - 4) / 2));
  return (low * (1 - w) + general * w) / D2R;
}
// Refraction (degrees) to add to a true altitude, by ray tracing
// for an eye at `height` metres with the configured local
// pressure and temperature (by default pressure follows height), or the
// forecast's profile (setWeatherRefraction) toward azimuth az (degrees,
// optional: low objects over sea or land). Below −3° it fades out, so the
// sky below the horizon stays continuous.
export function refraction(alt, height = 0, settings = null, az = null) {
  const r = refractionAt(Math.max(alt, -3), height, settings, az);
  return alt >= -3 ? r : r * Math.max(0, (alt + 10) / 7);
}
// The refraction coefficient for terrain seen toward an azimuth (blended).
export function refractionCoefficient(height = 0, settings = null, az = null) {
  if (!weather || az == null) return currentTable(height, settings).k;
  const [i, j, f] = sectorOf(az);
  return currentTable(height, settings, i).k * (1 - f) + currentTable(height, settings, j).k * f;
}

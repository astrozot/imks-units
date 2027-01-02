// Forecast packs: whole fields of weather models, repacked by
// tools/weather-pack.mjs into small files the map reads directly (no
// request limit, and one file serves every pan and zoom).
//
// <base>/latest.json, the manifest: { format, entries, kept }. Each entry is
//   one run of one model, finest model first: { model, name, run, bounds,
//   members (how many forecasts an ensemble has), layers: { <layer>: { path, times, perFile, planes, grid } } }, with
//   times in Unix seconds and grid { west, south, dLon, dLat, nx, ny }. A
//   model can have a second, older entry that reaches further ahead. `kept`
//   lists files of the last manifest still there for pages that use it.
// <base>/<path>/<k>.bin: steps k·perFile … of a layer, gzipped. Each step
//   has its planes one after the other, one byte a place, rows south to
//   north, places west to east, each byte the difference from the one
//   before it in its row (smooth fields compress far better so).
// Layers: `rain` (rainCode: mm/h, the mean since the step before), `chance`
// (chanceCode: the share of an ensemble's forecasts with rain),
// `wind<height>` (east and north components, speedCode; at the ground, 0,
// also the gusts), `temperature` (2 m above the ground), `cloud` (two
// planes, coverCode: the whole sky, and low cloud alone), `snow` (depth on
// the ground), `fog` (visibility) and `ground` (one step: the elevations of
// the model that `snow` is for, on the same grid). A layer may be missing
// from a model. Aer's own: `rain24` (rainCode, but mm) and `fresh24` (snowCode:
// fresh snow) are totals of the 24 hours from their time on, and so is `sun24`
// (sunCode: hours of sunshine); `storm` (stormCode) the risk of thunderstorms,
// `zero` (groundCode) the freezing level above the sea, `pressure`
// (pressureCode) at the sea's level, `air` (airCode) the European index,
// `dust` (dustCode) near the ground, `pollen` and `pollen-<kind>` (pollenCode:
// the class, means of the 24 hours from their time on), `waves` (their
// height, waveCode, and 100 times where they go, east and north, speedCode)
// and `sea` (the temperature of its surface). This module is shared by the page and the packing tool.
export const PACK_FORMAT = 2;
export const NONE = 255; // rain and chance: no forecast there

// Rain (mm/h) ↔ byte: 0 dry, then a logarithmic scale from 0.1 to 200 mm/h,
// 3 % a step.
const RAIN_MIN = .1, RAIN_MAX = 200, RAIN_SPAN = Math.log(RAIN_MAX / RAIN_MIN);
export const rainCode = mm => Number.isNaN(mm) ? NONE : !(mm >= RAIN_MIN) ? 0 : 1 + Math.round(Math.min(1, Math.log(mm / RAIN_MIN) / RAIN_SPAN) * 253);
export const rainOf = code => code === NONE ? NaN : code ? RAIN_MIN * Math.exp((code - 1) / 253 * RAIN_SPAN) : 0;
// Risk of thunderstorms (0 none to 3 expected, stormLevel in weather-layers.js) ↔ byte, with room between.
export const stormCode = level => level * 80;
export const stormOf = code => code === NONE ? NaN : code / 80;
// Hours of sunshine ↔ byte: six minutes a step.
export const sunCode = hours => Number.isFinite(hours) ? Math.max(0, Math.min(250, Math.round(hours * 10))) : NONE;
export const sunOf = code => code === NONE ? NaN : code / 10;
// Pressure (hPa) ↔ byte: half a hPa a step.
export const pressureCode = hPa => Number.isFinite(hPa) ? Math.max(0, Math.min(254, Math.round((hPa - 930) * 2))) : NONE;
export const pressureOf = code => code === NONE ? NaN : 930 + code / 2;
// Air quality index ↔ byte: half a point a step.
export const airCode = index => Number.isFinite(index) ? Math.max(0, Math.min(254, Math.round(index * 2))) : NONE;
export const airOf = code => code === NONE ? NaN : code / 2;
// Dust (µg/m³) ↔ byte: 0 under 1, then a logarithmic scale to 3000, 3 % a step.
export const dustCode = v => Number.isNaN(v) ? NONE : !(v >= 1) ? 0 : 1 + Math.round(Math.min(1, Math.log(v) / Math.log(3000)) * 250);
export const dustOf = code => code === NONE ? NaN : code ? Math.exp((code - 1) / 250 * Math.log(3000)) : 0;
// Class of pollen (1 to 2 low, to 3 moderate, to 4 high, over 4 very high) ↔ byte.
export const pollenCode = level => Number.isFinite(level) ? Math.max(0, Math.min(250, Math.round(level * 50))) : NONE;
export const pollenOf = code => code === NONE ? NaN : code / 50;
// Height of waves (m) ↔ byte: 10 cm a step.
export const waveCode = m => Number.isFinite(m) ? Math.max(0, Math.min(250, Math.round(m * 10))) : NONE;
export const waveOf = code => code === NONE ? NaN : code / 10;
export const chanceCode = percent => Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent))) : NONE;
export const chanceOf = code => code === NONE ? NaN : code;
// Wind component (km/h) ↔ byte: 2 km/h a step, 0 where there is none.
export const speedCode = kmh => Number.isFinite(kmh) ? 128 + Math.max(-127, Math.min(127, Math.round(kmh / 2))) : 0;
export const speedOf = code => code ? (code - 128) * 2 : NaN;
// Temperature (°C) ↔ byte: half a degree a step.
export const temperatureCode = c => Number.isFinite(c) ? Math.max(1, Math.min(254, Math.round(c * 2) + 130)) : NONE;
export const temperatureOf = code => code === NONE ? NaN : (code - 130) / 2;
// Cloud cover (%) ↔ byte: 5 % a step (finer steps are noise, twice the size).
export const coverCode = percent => Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent / 5) * 5)) : NONE;
// Snow depth (cm) ↔ byte: 0 none, then a logarithmic scale from 1 to 500 cm, 5 % a step.
const SNOW_MAX = 500, SNOW_STEPS = 125;
export const snowCode = cm => !(cm >= 1) ? 0 : 1 + Math.round(Math.log(Math.min(cm, SNOW_MAX)) / Math.log(SNOW_MAX) * SNOW_STEPS);
export const snowOf = code => code === NONE ? NaN : code ? Math.exp((code - 1) / SNOW_STEPS * Math.log(SNOW_MAX)) : 0;
// Visibility (m) ↔ byte: a logarithmic scale from 50 m to 50 km, 7 % a step.
export const visibilityCode = m => Number.isFinite(m) ? Math.round(Math.max(0, Math.min(1, Math.log(Math.max(m, 1) / 50) / Math.log(1000))) * 100) : NONE;
export const visibilityOf = code => code === NONE ? NaN : 50 * Math.exp(code / 100 * Math.log(1000));
// Elevation (m) ↔ byte: 20 m a step.
export const groundCode = m => Number.isFinite(m) ? Math.max(0, Math.min(254, Math.round(m / 20))) : NONE;
export const groundOf = code => code === NONE ? NaN : code * 20;
// The files of a manifest entry.
export const entryFiles = entry => Object.values(entry.layers).flatMap(l => Array.from({ length: Math.ceil(l.times.length / l.perFile) }, (_, k) => `${l.path}/${k}.bin`));

export function differences(bytes, nx) {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = i % nx ? bytes[i] - bytes[i - 1] : bytes[i];
  return out;
}
export function undoDifferences(bytes, nx) {
  for (let row = 0; row < bytes.length; row += nx) for (let i = row + 1; i < row + nx; i++) bytes[i] += bytes[i - 1];
  return bytes;
}

// The steps around a time (ms): [index before, index after, fraction], or null outside.
export function stepsAround(times, t) {
  const s = t / 1000;
  if (!times.length || s < times[0] || s > times.at(-1)) return null;
  let i = times.findIndex(x => x >= s);
  if (times[i] === s) return [i, i, 0];
  return [i - 1, i, (s - times[i - 1]) / (times[i] - times[i - 1])];
}

// Which entries serve a view { centre: [lat, lon], bounds: [w, s, e, n] }:
// those with the centre and nearly all of the view inside, so that one
// model fills the screen; the widest serves any view with its centre inside.
// Finest first, but before them those in the view's `prefer` (model names).
const FILLS = .9;
export function entriesFor(entries, layer, { centre: [lat, lon], bounds, prefer = [] }) {
  const having = (entries || []).filter(e => e.layers[layer]), area = ([w, s, e, n]) => Math.max(0, e - w) * Math.max(0, n - s);
  const widest = Math.max(...having.map(e => area(e.bounds)));
  return having.filter(({ bounds: b }) => {
    if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) return false;
    if (!bounds || area(b) === widest) return true;
    const inside = [Math.max(b[0], bounds[0]), Math.max(b[1], bounds[1]), Math.min(b[2], bounds[2]), Math.min(b[3], bounds[3])];
    return area(inside) >= FILLS * area(bounds);
  }).sort((a, b) => prefer.includes(b.model) - prefer.includes(a.model));
}
const has = (entry, layer, s) => { const { times } = entry.layers[layer]; return s >= times[0] && s <= times.at(-1); };

const KEEP_FILES = 24, RECHECK = 30 * 60e3, RETRY = 60e3, LATE = 18 * 3600e3;
export function weatherPack(base, { fetch: get = (...a) => fetch(...a) } = {}) {
  let manifest = null, checked = 0, opening = null;
  const files = new Map(); // url → promise of the bytes, least recently used first
  async function read(l, k) {
    const url = `${base}${l.path}/${k}.bin`;
    let bytes = files.get(url);
    files.delete(url);
    if (!bytes) {
      bytes = (async () => {
        const response = await get(url);
        if (!response.ok) throw Object.assign(new Error(`Forecast HTTP ${response.status}`), { status: response.status });
        const raw = new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        return undoDifferences(raw, l.grid.nx);
      })();
      // A failed file is asked for again next time.
      bytes.catch(() => { if (files.get(url) === bytes) files.delete(url); });
    }
    files.set(url, bytes);
    while (files.size > KEEP_FILES) files.delete(files.keys().next().value);
    return bytes;
  }
  // One step's planes, as views of its file.
  async function planes(l, i) {
    const size = l.grid.nx * l.grid.ny, bytes = await read(l, Math.floor(i / l.perFile));
    return Array.from({ length: l.planes }, (_, p) => { const at = ((i % l.perFile) * l.planes + p) * size; return bytes.subarray(at, at + size); });
  }
  return packOf({
    // The newest manifest, or null without a usable one (checked again after
    // half an hour, a failure after a minute; never throws).
    open(now = Date.now()) {
      if (now - checked < (manifest ? RECHECK : RETRY)) return Promise.resolve(manifest);
      return opening ||= (async () => {
        try {
          const response = await get(`${base}latest.json`, { cache: 'no-cache' });
          const next = response.ok ? await response.json() : null;
          if (next?.format === PACK_FORMAT) manifest = next;
        } catch { /* the one we have, if any */ }
        if (manifest && !manifest.entries.some(e => Object.values(e.layers).some(l => l.times.at(-1) * 1000 > now))) manifest = null;
        checked = now; opening = null;
        return manifest;
      })();
    },
    entries: () => manifest?.entries ?? null,
    step: async (entry, layer, i) => ({ grid: entry.layers[layer].grid, planes: await planes(entry.layers[layer], i) }),
    ahead: (entry, layer, i) => read(entry.layers[layer], Math.floor(i / entry.layers[layer].perFile)),
  });
}
// What the maps ask of forecasts, whoever makes them (files as above, or live-pack.js), from
// { open(now), entries() (as in a manifest, or null), step(entry, layer, index, view, as?) → { grid, planes } or null when it
// is not wanted any more, ahead(entry, layer, index, view): have that step ready }.
export function packOf({ open, entries, step, ahead, serving = entriesFor }) {
  // The finest entry with a layer at a time for a view.
  const entryAt = (layer, t, view) => serving(entries(), layer, view).find(e => has(e, layer, t / 1000));
  return {
    open,
    get ready() { return !!entries(); },
    // No model has had a new run for long: the packing has stopped.
    late: (now = Date.now()) => !!entries() && now - Math.max(...entries().map(e => Date.parse(e.run))) > LATE,
    // The times (ms) of a layer for a view, from `from` on: at each moment
    // the steps of the finest model that has it.
    times(layer, view, from = -Infinity) {
      const able = serving(entries(), layer, view), out = new Set();
      able.forEach((e, i) => { for (const s of e.layers[layer].times) if (s * 1000 >= from && !able.slice(0, i).some(finer => has(finer, layer, s))) out.add(s * 1000); });
      return [...out].sort((a, b) => a - b);
    },
    // Rain or its chance at a time: { grid, codes, of, hours, name, run }
    // (`of`: byte → value; `hours`: the length of the step), or null.
    async rain(t, view, layer = 'rain') {
      const entry = entryAt(layer, t, view), l = entry?.layers[layer], at = l && stepsAround(l.times, t);
      if (!at) return null;
      const i = at[1], hours = i ? (l.times[i] - l.times[i - 1]) / 3600 : (l.times[1] - l.times[0]) / 3600 || 1, got = await step(entry, layer, i, view);
      return got && { grid: got.grid, codes: got.planes[0], of: layer === 'chance' ? chanceOf : rainOf, hours, members: entry.members ?? 51, name: entry.name, run: Date.parse(entry.run) };
    },
    // Any other layer at a time: { grid, planes, name, run }, one array of
    // bytes a plane (or of numbers between two bytes, where the forecasts are that fine), in proportion between two steps (`between`: those, each
    // { time, planes }, with the second's `share`); or null.
    async field(layer, t, view) {
      const entry = entryAt(layer, t, view), l = entry?.layers[layer], at = l && stepsAround(l.times, t);
      if (!at) return null;
      const [a, b] = await Promise.all([step(entry, layer, at[0], view), step(entry, layer, at[1], view)]), q = at[2];
      if (!a || !b) return null;
      const mix = q ? a.planes.map((from, k) => {
        const to = b.planes[k], out = new from.constructor(from.length), half = from instanceof Uint8Array ? .5 : 0;
        for (let i = 0; i < out.length; i++) out[i] = from[i] === NONE || to[i] === NONE ? NONE : from[i] + (to[i] - from[i]) * q + half;
        return out;
      }) : a.planes;
      return { grid: a.grid, planes: mix, between: [a, b].map(({ planes }, k) => ({ time: l.times[at[k]], planes })), share: q, name: entry.name, run: Date.parse(entry.run), entry, view };
    },
    // The elevations of a field's model, on the field's grid, or null.
    async ground({ entry, view, grid }) {
      return entry.layers.ground ? (await step(entry, 'ground', 0, view, grid))?.planes[0] ?? null : null;
    },
    // Wind at a time and height (m, 0 the ground) as a field for fieldAt:
    // { shape, u, v, gusts, name, run } in km/h, interpolated between steps
    // as vectors.
    async wind(t, height, view) {
      const layer = `wind${height}`, entry = entryAt(layer, t, view), l = entry?.layers[layer], at = l && stepsAround(l.times, t);
      if (!at) return null;
      const [from, to] = await Promise.all([step(entry, layer, at[0], view), step(entry, layer, at[1], view)]);
      if (!from || !to) return null;
      const { grid, planes: a } = from, b = to.planes, mix = p => a[p] && Float32Array.from(a[p], (code, i) => { const x = speedOf(code); return at[2] ? x + (speedOf(b[p][i]) - x) * at[2] : x; });
      return { shape: { ...grid, east: grid.west + (grid.nx - 1) * grid.dLon, north: grid.south + (grid.ny - 1) * grid.dLat }, u: mix(0), v: mix(1), gusts: mix(2) ?? null, name: entry.name, run: Date.parse(entry.run) };
    },
    // Fetch ahead what a time needs, for playing.
    prefetch(layer, t, view) {
      const entry = entryAt(layer, t, view), at = entry && stepsAround(entry.layers[layer].times, t);
      if (at) ahead(entry, layer, at[1], view)?.catch?.(() => {});
    },
  };
}

// The value at a place, bilinear (mm/h or %); null outside the forecast.
export function rainAt({ grid, codes, of = rainOf }, lon, lat) {
  const x = (lon - grid.west) / grid.dLon, y = (lat - grid.south) / grid.dLat;
  if (!(x >= 0 && y >= 0 && x <= grid.nx - 1 && y <= grid.ny - 1)) return null;
  const i = Math.min(grid.nx - 2, Math.floor(x)), j = Math.min(grid.ny - 2, Math.floor(y)), fx = x - i, fy = y - j, k = j * grid.nx + i;
  const value = (of(codes[k]) * (1 - fx) + of(codes[k + 1]) * fx) * (1 - fy) + (of(codes[k + grid.nx]) * (1 - fx) + of(codes[k + grid.nx + 1]) * fx) * fy;
  return Number.isNaN(value) ? null : value;
}
// The picture of a latitude–longitude grid for a Mercator map: for each of
// its rows, from the north, the grid's row; and its corners.
const mercator = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)), latitude = y => (Math.atan(Math.exp(y)) - Math.PI / 4) * 360 / Math.PI;
export function mercatorRows({ west, south, dLon, dLat, nx, ny }) {
  const s = south - dLat / 2, n = south + (ny - .5) * dLat, w = west - dLon / 2, e = west + (nx - .5) * dLon;
  const top = mercator(n), bottom = mercator(s), height = Math.ceil((top - bottom) / Math.min(mercator(s + dLat) - bottom, top - mercator(n - dLat))); // no row is skipped
  const rows = Int32Array.from({ length: height }, (_, r) => Math.max(0, Math.min(ny - 1, Math.round((latitude(top - (r + .5) / height * (top - bottom)) - south) / dLat))));
  return { rows, coordinates: [[w, n], [e, n], [e, s], [w, s]] };
}

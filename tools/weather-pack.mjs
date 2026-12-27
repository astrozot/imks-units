// Packs weather models' whole fields for Terra's map (terra/weather-pack.js).
//
//   npm install --ignore-scripts --prefix <folder> @openmeteo/file-reader
//   node tools/weather-pack.mjs --reader <folder>
//
//   --out <folder>      where the pack goes (terra/weather-data)
//   --models a,b        only these (default: all in MODELS)
//   --previous <url>    the published pack: what is still good is copied from
//                       it, not made again (default: the pack in --out)
//   --check             only say whether a model has a new run (changed=…)
//
// Reads the newest complete run of each model from Open-Meteo's open data on
// AWS (CC BY 4.0, https://github.com/open-meteo/open-data), only the parts
// of each file it needs. The manifest is written last. A model that fails
// keeps its old run. Open-Meteo's reader is GPL-2.0-only, so it stays out of
// this repository and of the page: it is loaded from the folder given.
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { PACK_FORMAT, NONE, rainCode, chanceCode, speedCode, temperatureCode, coverCode, snowCode, visibilityCode, groundCode, stormCode, sunCode, pressureCode, airCode, dustCode, pollenCode, waveCode, differences, entryFiles } from '../terra/weather-pack.js';
import { stormLevel } from '../terra/weather-layers.js';

const BUCKET = 'https://openmeteo.s3.amazonaws.com', HOUR = 3600e3, RAD = Math.PI / 180;
const FILES_AT_ONCE = 6, HEIGHTS = [1500, 2000, 2500, 3000, 3500, 4000];

const option = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const say = (...text) => console.error(...text);

// The wind at a height above one place as [east, north], or null: between
// the ground wind (10 m up) and the levels above the ground, as a vector
// (windAt in terra/weather-layers.js does the same for single forecasts).
export function windAtHeight(ground, surface, levels, height) {
  if (height < ground - 300) return null;
  if (height <= ground + 10) return surface;
  let z0 = ground + 10, a = surface;
  for (const [z, wind] of levels) {
    if (!(z > z0)) continue;
    if (z >= height) { const q = (height - z0) / (z - z0); return [a[0] + (wind[0] - a[0]) * q, a[1] + (wind[1] - a[1]) * q]; }
    z0 = z; a = wind;
  }
  return null;
}
// The freezing level, m above the sea, from the temperatures (°C) at some
// heights [[m, °C], …] from below: the highest place where it freezes above
// and not beneath. All below zero: down from the lowest by 6.5 °C a km.
export function freezingLevel(levels) {
  for (let i = levels.length - 1; i > 0; i--) {
    const [z1, t1] = levels[i], [z0, t0] = levels[i - 1];
    if (t1 <= 0 && t0 > 0) return z0 + (z1 - z0) * t0 / (t0 - t1);
  }
  const [z, t] = levels[levels[0][1] > 0 ? levels.length - 1 : 0];
  return Math.max(0, z + t / .0065);
}
// The Sun over a grid in the `hours` before a time: for each place the mean
// of the sine of its height (0 below the horizon) and how many of the hours
// it stands 3° high, enough to count as sunshine.
export function sunOver({ west, south, dLon, dLat, nx, ny }, time, hours) {
  const n = Math.max(6, Math.round(hours * 4)), mean = new Float32Array(nx * ny), up = new Float32Array(nx * ny);
  for (let i = 0; i < n; i++) {
    const d = (time - (i + .5) / n * hours * HOUR) / 864e5 - 10957.5, g = (357.529 + .98560028 * d) * RAD, l = (280.459 + .98564736 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * RAD;
    const sin = Math.sin(.4091) * Math.sin(l), cos = Math.sqrt(1 - sin * sin), turn = (280.46062 + 360.98564737 * d) * RAD - Math.atan2(Math.cos(.4091) * Math.sin(l), Math.cos(l));
    const around = Float64Array.from({ length: nx }, (_, x) => Math.cos(turn + (west + x * dLon) * RAD));
    for (let y = 0, k = 0; y < ny; y++) {
      const lat = (south + y * dLat) * RAD, a = Math.sin(lat) * sin, b = Math.cos(lat) * cos;
      for (let x = 0; x < nx; x++, k++) { const h = a + b * around[x]; if (h > 0) mean[k] += h / n; if (h > .052) up[k] += hours / n; }
    }
  }
  return { mean, up };
}
// The share of the time the Sun shines, from its direct light on a surface
// that faces it (W/m²): fitted to ICON-CH1, which has both.
export const sunShare = beam => { const q = Math.max(0, Math.min(1, (beam - 130) / 390)); return q * q * (3 - 2 * q); };
// Speed (m/s) and the direction it comes from → [east, north] in km/h.
export const toVector = (speed, direction) => [-3.6 * speed * Math.sin(direction * RAD), -3.6 * speed * Math.cos(direction * RAD)];

// ---- Grids: where a place's value is in what is read of a field ----
// { dims: the whole field's, ranges: the part read, at(lat, lon): the index
// of the nearest value in that part, −1 outside }.

// Rows south to north, places west to east, from (south, west), all read or
// the part within `crop` [west, south, east, north].
export function plainGrid({ west, south, dLon, dLat, nx, ny }, crop = null) {
  const x0 = crop ? Math.floor((crop[0] - west) / dLon) : 0, y0 = crop ? Math.floor((crop[1] - south) / dLat) : 0;
  const x1 = crop ? Math.ceil((crop[2] - west) / dLon) + 1 : nx, y1 = crop ? Math.ceil((crop[3] - south) / dLat) + 1 : ny;
  return { dims: [ny, nx], ranges: [{ start: y0, end: y1 }, { start: x0, end: x1 }], at(lat, lon) {
    const x = Math.round((lon - west) / dLon), y = Math.round((lat - south) / dLat);
    return x < x0 || x >= x1 || y < y0 || y >= y1 ? -1 : (y - y0) * (x1 - x0) + x - x0;
  } };
}
// The same in latitudes and longitudes turned so that (lat0, lon0) is their
// origin (MeteoSwiss). The winds are true east and north all the same.
export function turnedGrid({ lat0, lon0, ...grid }) {
  const plain = plainGrid(grid), s0 = Math.sin(lat0 * RAD), c0 = Math.cos(lat0 * RAD);
  return { ...plain, at(lat, lon) {
    const s = Math.sin(lat * RAD), c = Math.cos(lat * RAD), l = (lon - lon0) * RAD;
    return plain.at(Math.asin(c0 * s - s0 * c * Math.cos(l)) / RAD, Math.atan2(c * Math.sin(l), s0 * s + c0 * c * Math.cos(l)) / RAD);
  } };
}
// ECMWF's octahedral reduced Gaussian grid O<n>: rows at the Gaussian
// latitudes from the north, 20, 24, … places from 0° east. Read: the rows
// between two latitudes.
export function gaussianLatitudes(n) {
  return Float64Array.from({ length: 2 * n }, (_, k) => {
    let x = Math.cos(Math.PI * (k + .75) / (2 * n + .5));
    for (let turn = 0; turn < 6; turn++) {
      let a = 1, b = x;
      for (let m = 2; m <= 2 * n; m++) { const c = ((2 * m - 1) * x * b - (m - 1) * a) / m; a = b; b = c; }
      x -= b * (x * x - 1) / (2 * n * (x * b - a));
    }
    return Math.asin(x) / RAD;
  });
}
export function reducedGrid(n, [south, north]) {
  const lats = gaussianLatitudes(n), count = k => 4 * Math.min(k, 2 * n - 1 - k) + 20, offsets = [0];
  for (let k = 0; k < 2 * n; k++) offsets.push(offsets[k] + count(k));
  const first = lats.findIndex(l => l <= north), last = lats.findLastIndex(l => l >= south), step = (lats[first] - lats[last]) / (last - first);
  return { dims: [1, offsets.at(-1)], ranges: [{ start: 0, end: 1 }, { start: offsets[first], end: offsets[last + 1] }], at(lat, lon) {
    const k = first + Math.round((lats[first] - lat) / step); // the rows are evenly spaced to 0.001°
    if (k < first || k > last) return -1;
    const places = count(k);
    return offsets[k] - offsets[first] + ((Math.round(lon / 360 * places) % places) + places) % places;
  } };
}

// The mean of a field (rows × places) over the squares of 2·radius + 1 cells
// around each place, twice, which makes them nearly round. Few forecasts of
// a fine model never put a shower in the same valley: what they say of a
// place is what they have around it.
export function around(field, [ny, nx], radius) {
  for (const [lines, n, line, step] of [[ny, nx, nx, 1], [nx, ny, 1, nx], [ny, nx, nx, 1], [nx, ny, 1, nx]]) {
    const out = new Float32Array(field.length), sum = new Float64Array(n + 1), count = new Int32Array(n + 1);
    for (let l = 0; l < lines; l++) {
      for (let i = 0; i < n; i++) { const v = field[l * line + i * step], ok = Number.isFinite(v); sum[i + 1] = sum[i] + (ok ? v : 0); count[i + 1] = count[i] + ok; }
      for (let i = 0; i < n; i++) { const a = Math.max(0, i - radius), b = Math.min(n, i + radius + 1), k = count[b] - count[a]; out[l * line + i * step] = k ? (sum[b] - sum[a]) / k : NaN; }
    }
    field = out;
  }
  return field;
}

// The highest byte within `radius` cells (rows of nx): a storm is never
// forecast to the place. Places without a forecast stay so.
export function highest(codes, nx, radius) {
  const ny = codes.length / nx;
  return codes.map((code, k) => {
    if (code === NONE) return NONE;
    let top = code; const x = k % nx, y = (k - x) / nx;
    for (let j = Math.max(0, y - radius); j <= Math.min(ny - 1, y + radius); j++) for (let i = Math.max(0, x - radius); i <= Math.min(nx - 1, x + radius); i++) { const c = codes[j * nx + i]; if (c !== NONE && c > top) top = c; }
    return top;
  });
}
// Totals of 24 hours: [[index of the first step, of the last], …] for a
// window every 3 hours of a run, where the steps have both its ends.
export const DAY_WINDOWS = (times, run) => times.flatMap((t, a) => { const b = times.indexOf(t + 24 * HOUR); return b < 0 || (t - run) % (3 * HOUR) ? [] : [[a, b]]; });
// Fresh snow, in cm, of a mm of water.
const FLUFF = .7;

// The European air quality index of the hour (2025: 20 points a class), the
// worst of its pollutants in µg/m³; as Open-Meteo's, but without sulphur dioxide.
const AIR = [[0, 5, 15, 50, 90, 140], [0, 15, 45, 120, 195, 270], [0, 10, 25, 60, 100, 150], [0, 60, 100, 120, 160, 180]];
export const airIndex = (...amounts) => Math.max(...amounts.map((v, i) => { const b = AIR[i], k = Math.min(4, Math.max(0, b.findLastIndex(x => v >= x))); return 20 * (k + (v - b[k]) / (b[k + 1] - b[k])); }));
// Kinds of pollen and where their classes begin, grains/m³ in a day's mean:
// low, moderate, high, very high. MeteoSwiss's (2024); the olive's are
// Spain's network's (REA), which has no fourth.
export const POLLEN = { alder: [1, 11, 70, 250], birch: [1, 11, 70, 300], grass: [1, 20, 50, 150], olive: [1, 51, 201], mugwort: [1, 6, 15, 50], ragweed: [1, 6, 11, 40] };
// The class of an amount, with its place between the beginnings of two.
export function pollenLevel(kind, v) {
  const b = POLLEN[kind], k = b.findLastIndex(x => v >= x);
  if (Number.isNaN(v)) return NaN;
  return k < 0 ? Math.max(0, v) : k === b.length - 1 ? k + 1 + Math.min(.9, Math.log(v / b[k]) / Math.log(4)) : k + 1 + Math.log(v / b[k]) / Math.log(b[k + 1] / b[k]);
}

// ---- Models, finest first ----
// `hours`: how far ahead; `long`: the runs (UTC) that reach that far, when
// others stop earlier (the last long one is then kept too); `bounds`: where
// all of the screen can be the model's; `members`: the forecasts of an
// ensemble; `day`: the grid of the 24-hour totals, `flakes` also of snow;
// `sun` also of the sunshine, from the field named; `zero`: the grid of the
// freezing level where it has to come from the temperatures at `levels`;
// `each`: only the steps at every so many hours; `pollen`: the grid of its
// daily means; `storm`: that of the thunderstorms, `lightning` if the model has the index,
// `reach` the cells of about 10 km; `around`: the cells its chances are averaged over (around()).
const EUROPE = [-11, 33.1, 37, 70.9];
const grid = (west, south, east, north, dLon, dLat) => ({ west, south, dLon, dLat, nx: Math.floor((east - west) / dLon + 1e-6) + 1, ny: Math.floor((north - south) / dLat + 1e-6) + 1 });
// Layers of plain values: the model's fields, one a plane, as bytes. Every
// `every`-th step of the model (snow on the ground changes slowly). Or `all`:
// the bytes of the `planes` from all fields together; `none`: where there is no forecast.
const FIELDS = {
  temperature: { from: ['temperature_2m'], code: temperatureCode },
  cloud: { from: ['cloud_cover', 'cloud_cover_low'], code: coverCode },
  snow: { from: ['snow_depth'], code: m => snowCode(m * 100) },
  fog: { from: ['visibility'], code: visibilityCode },
  zero: { from: ['freezing_level_height'], code: groundCode },
  pressure: { from: ['pressure_msl'], code: pressureCode },
  air: { from: ['pm2_5', 'pm10', 'nitrogen_dioxide', 'ozone'], planes: 1, none: [NONE], all: (...v) => [airCode(airIndex(...v))] },
  dust: { from: ['dust'], code: dustCode },
  // Unlike the wind's, this direction is the one the waves go to.
  waves: { from: ['wave_height', 'wave_direction'], planes: 3, none: [NONE, 0, 0], all: (h, to) => [waveCode(h), ...(Number.isFinite(h + to) ? toVector(100 / 3.6, to + 180) : [NaN, NaN]).map(speedCode)] },
  sea: { from: ['sea_surface_temperature'], code: temperatureCode },
};
// Météo-France's seas: a twelfth of a degree, the part read and its own places in it.
const OCEAN = () => plainGrid({ west: -180, south: -79.958333, dLon: 1 / 12, dLat: 1 / 12, nx: 4320, ny: 2041 }, EUROPE), SEA = grid(-11, 33.125, 37, 70.875, 1 / 12, 1 / 12);
const uv = { u: 'wind_u_component_', v: 'wind_v_component_' };
export const MODELS = {
  'icon-ch1': { source: 'meteoswiss_icon_ch1', name: 'ICON-CH1', hours: 33, bounds: [1.4, 43, 16, 49.4],
    from: () => turnedGrid({ lat0: 47, lon0: 10, west: -6.46, south: -4.06, dLon: .01, dLat: .01, nx: 1089, ny: 705 }),
    rain: grid(1.25, 42.6, 16.85, 49.78, .015, .01), wind: grid(1.25, 42.6, 16.85, 49.78, .06, .04), parts: uv,
    fields: { temperature: grid(1.25, 42.6, 16.85, 49.78, .03, .02), cloud: grid(1.25, 42.6, 16.85, 49.78, .03, .02), snow: grid(1.25, 42.6, 16.85, 49.78, .03, .02), zero: grid(1.25, 42.6, 16.85, 49.78, .06, .04) }, every: { snow: 3 }, day: grid(1.25, 42.6, 16.85, 49.78, .03, .02), sun: 'sunshine_duration' },
  'icon-2i': { source: 'italia_meteo_arpae_icon_2i', name: 'ICON-2I', hours: 72, bounds: [3, 33.7, 22, 48.9],
    from: () => plainGrid({ west: 3, south: 33.7, dLon: .025, dLat: .02, nx: 761, ny: 761 }),
    rain: grid(3, 33.7, 22, 48.9, .025, .02), wind: grid(3, 33.7, 22, 48.9, .075, .06), aloft: grid(3, 33.7, 22, 48.9, .075, .06), levels: [925, 850, 700, 500], aloftEvery: 3, parts: { speed: 'wind_speed_', direction: 'wind_direction_' },
    fields: { temperature: grid(3, 33.7, 22, 48.9, .05, .04), cloud: grid(3, 33.7, 22, 48.9, .05, .04), snow: grid(3, 33.7, 22, 48.9, .05, .04), zero: grid(3, 33.7, 22, 48.9, .075, .06) }, every: { snow: 3, zero: 3 },
    day: grid(3, 33.7, 22, 48.9, .05, .04), flakes: true, sun: 'direct_radiation', storm: grid(3, 33.7, 22, 48.9, .05, .04), lightning: true, reach: 2 },
  ecmwf: { source: 'ecmwf_ifs', name: 'ECMWF', hours: 168, long: [0, 12], bounds: EUROPE,
    from: () => reducedGrid(1280, [33, 71]),
    rain: grid(...EUROPE, .1, .07), wind: grid(...EUROPE, .2, .14), parts: uv,
    fields: { temperature: grid(...EUROPE, .1, .07), cloud: grid(...EUROPE, .2, .14), fog: grid(...EUROPE, .2, .14) },
    day: grid(...EUROPE, .1, .07), flakes: true, sun: 'direct_radiation', storm: grid(...EUROPE, .1, .07), reach: 1 },
  'ecmwf-aloft': { source: 'ecmwf_ifs025', name: 'ECMWF', hours: 168, long: [0, 12], bounds: EUROPE,
    from: () => plainGrid({ west: -180, south: -90, dLon: .25, dLat: .25, nx: 1440, ny: 721 }, EUROPE),
    aloft: grid(-11, 33.25, 37, 70.75, .25, .25), levels: [925, 850, 700, 600, 500], parts: uv,
    fields: { snow: grid(-11, 33.25, 37, 70.75, .25, .25), pressure: grid(-11, 33.25, 37, 70.75, .25, .25) }, zero: grid(-11, 33.25, 37, 70.75, .25, .25) },
  cams: { source: 'cams_europe', name: 'CAMS', hours: 96, each: 3, bounds: EUROPE,
    from: () => plainGrid({ west: -24.95, south: 71.95, dLon: .1, dLat: -.1, nx: 700, ny: 420 }), // rows from the north
    fields: { air: grid(-10.95, 33.15, 36.95, 70.85, .1, .1), dust: grid(-10.95, 33.15, 36.95, 70.85, .1, .1) }, pollen: grid(-10.95, 33.15, 36.95, 70.85, .2, .2) },
  waves: { source: 'meteofrance_wave', name: 'Météo-France', hours: 168, bounds: EUROPE, from: () => OCEAN(), fields: { waves: SEA } },
  sea: { source: 'meteofrance_sea_surface_temperature', name: 'Météo-France', hours: 168, bounds: EUROPE, from: () => OCEAN(), fields: { sea: SEA }, every: { sea: 2 } },
  'chance-ch1': { source: 'meteoswiss_icon_ch1_ensemble', name: 'ICON-CH1', hours: 33, members: 11, around: 5, bounds: [1.4, 43, 16, 49.4],
    from: () => turnedGrid({ lat0: 47, lon0: 10, west: -6.46, south: -4.06, dLon: .01, dLat: .01, nx: 1089, ny: 705 }), chance: grid(1.25, 42.6, 16.85, 49.78, .06, .04) },
  'chance-ch2': { source: 'meteoswiss_icon_ch2_ensemble', name: 'ICON-CH2', hours: 120, members: 21, around: 3, bounds: [1.4, 43, 16, 49.4],
    from: () => turnedGrid({ lat0: 47, lon0: 10, west: -6.46, south: -4.06, dLon: .02, dLat: .02, nx: 545, ny: 353 }), chance: grid(1.25, 42.6, 16.85, 49.78, .06, .04) },
  'ecmwf-chance': { source: 'ecmwf_ifs025_ensemble', name: 'ECMWF', hours: 360, members: 51, long: [0, 12], bounds: EUROPE,
    from: () => plainGrid({ west: -180, south: -90, dLon: .25, dLat: .25, nx: 1440, ny: 721 }, EUROPE),
    chance: grid(-11, 33.25, 37, 70.75, .25, .25) },
};
// The layers a run of a model has in the pack.
export const layersOf = m => [...(m.rain ? ['rain'] : []), ...(m.chance ? ['chance'] : []), ...(m.wind ? ['wind0'] : []), ...(m.aloft ? HEIGHTS.map(h => `wind${h}`) : []), ...Object.keys(m.fields ?? {}), ...(m.fields?.snow ? ['ground'] : []), ...(m.day ? ['rain24'] : []), ...(m.flakes ? ['fresh24'] : []), ...(m.sun ? ['sun24'] : []), ...(m.zero ? ['zero'] : []), ...(m.pollen ? ['pollen', ...Object.keys(POLLEN).map(kind => `pollen-${kind}`)] : []), ...(m.storm ? ['storm'] : [])];
const stamp = time => new Date(time).toISOString().slice(0, 13).replace(/[-T]/g, '');
const runFolder = run => { const t = new Date(run).toISOString(); return `${t.slice(0, 10).replaceAll('-', '/')}/${t.slice(11, 13)}00Z`; };
// The runs of a model to have, newest first, given its newest one.
export function wantedRuns(model, newest) {
  const run = Date.parse(newest), { long } = model;
  return [run, ...(long && !long.includes(new Date(run).getUTCHours()) ? [run - 6 * HOUR] : [])];
}

async function retry(what, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await what(); }
    catch (error) { if (i >= tries || error.final) throw error; await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** i)); }
  }
}
const getJSON = url => retry(async () => { const r = await fetch(url); if (!r.ok) throw Object.assign(new Error(`${url}: HTTP ${r.status}`), { status: r.status, final: r.status === 404 }); return r.json(); });
const metaOf = (model, run = null) => getJSON(`${BUCKET}/data_spatial/${model.source}/${run ? `${runFolder(run)}/meta` : 'latest'}.json`);

// Makes one run of a model: writes its files and returns its entry.
async function build(id, model, run, reader, out) {
  const { OmHttpBackend, OmDataType, LruBlockCache } = reader, started = Date.now();
  const open = url => retry(() => new OmHttpBackend({ url }).asCachedReader(new LruBlockCache(65536, 512)));
  const from = model.from(), meta = await metaOf(model, run);
  const times = meta.valid_times.map(t => Date.parse(t)).filter(t => t >= run && t <= run + model.hours * HOUR && (t - run) % ((model.each ?? 1) * HOUR) === 0);
  const part = async field => {
    const dims = field.getDimensions();
    if (dims.join() !== from.dims.join()) throw new Error(`${id}: a grid of ${dims.join('×')}, not ${from.dims.join('×')}`);
    return retry(() => field.read({ type: OmDataType.FloatArray, ranges: from.ranges }));
  };
  const places = g => Int32Array.from({ length: g.nx * g.ny }, (_, k) => from.at(g.south + Math.floor(k / g.nx) * g.dLat, g.west + (k % g.nx) * g.dLon));
  const layers = {}, add = (name, g, perFile, planes) => { layers[name] = { perFile, planes, grid: g, steps: [] }; };
  if (model.rain) add('rain', model.rain, 6, 1);
  if (model.chance) add('chance', model.chance, 12, 1);
  if (model.wind) add('wind0', model.wind, 6, 3);
  if (model.aloft) for (const h of HEIGHTS) add(`wind${h}`, model.aloft, 8, 2);
  for (const [name, g] of Object.entries(model.fields ?? {})) add(name, g, name === 'snow' || name === 'zero' ? 8 : 6, FIELDS[name].planes ?? FIELDS[name].from.length);
  if (model.day) add('rain24', model.day, 4, 1);
  if (model.flakes) add('fresh24', model.day, 4, 1);
  if (model.sun) add('sun24', model.day, 4, 1);
  if (model.zero) add('zero', model.zero, 8, 1);
  if (model.storm) add('storm', model.storm, 6, 1);
  const grains = Object.fromEntries(model.pollen ? Object.keys(POLLEN).map(kind => [kind, []]) : []); // of each kind, by step
  if (model.pollen) for (const name of ['pollen', ...Object.keys(POLLEN).map(kind => `pollen-${kind}`)]) add(name, model.pollen, 8, 1);
  const lit = []; // hours of sunshine since the step before, likewise
  const fell = [], snowed = []; // mm of water since the step before, on the grid of the totals
  const at = Object.fromEntries(['rain', 'chance', 'wind', 'aloft', 'day', 'storm', 'zero', 'pollen'].filter(k => model[k]).map(k => [k, places(model[k])])), fieldAt = Object.fromEntries(Object.entries(model.fields ?? {}).map(([name, g]) => [name, places(g)]));
  const ground = (model.aloft || model.fields?.snow) && await part(await open(`${BUCKET}/data/${model.source}/static/HSURF.om`));

  if (model.fields?.snow) {
    add('ground', model.fields.snow, 1, 1);
    layers.ground.steps[0] = { time: run / 1000, planes: [Uint8Array.from(fieldAt.snow, k => k < 0 ? NONE : groundCode(ground[k] || 0))] };
  }

  async function step(time, i) {
    if (!i && !model.wind && !model.aloft && !model.fields) return; // nothing at the run's start (nor a file)
    const file = await open(`${BUCKET}/data_spatial/${model.source}/${runFolder(run)}/${new Date(time).toISOString().slice(0, 16).replace(':', '')}.om`);
    const read = new Map(), field = name => { // each once
      if (!read.has(name)) read.set(name, (async () => {
        const v = await retry(() => file.getChildByName(name));
        if (!v) throw new Error(`${id}: no ${name} at ${new Date(time).toISOString()}`);
        return part(v);
      })());
      return read.get(name);
    };
    // The wind at a level as a function of the place's index → [east, north] km/h.
    const wind = async level => {
      const [a, b] = await Promise.all(Object.values(model.parts).map(p => field(p + level)));
      return model.parts.u ? k => [a[k] * 3.6, b[k] * 3.6] : k => toVector(a[k], b[k]);
    };
    const put = (name, planes) => { layers[name].steps[i] = { time: time / 1000, planes }; };
    const jobs = [], since = i ? (time - times[i - 1]) / HOUR : 0;
    // Totals since the step before: none at the run's start.
    if (model.rain && since) jobs.push(field('precipitation').then(f => put('rain', [Uint8Array.from(at.rain, k => k < 0 ? 255 : rainCode(f[k] / since))])));
    if (model.day && since) jobs.push(field('precipitation').then(f => { fell[i] = Float32Array.from(at.day, k => k < 0 ? NaN : f[k]); }));
    if (model.flakes && since) jobs.push(field('snowfall_water_equivalent').then(f => { snowed[i] = Float32Array.from(at.day, k => k < 0 ? NaN : f[k]); }));
    if (model.sun && since) jobs.push(field(model.sun).then(f => {
      if (model.sun === 'sunshine_duration') { lit[i] = Float32Array.from(at.day, k => k < 0 ? NaN : f[k] / 3600); return; }
      const { mean, up } = sunOver(model.day, time, since);
      lit[i] = Float32Array.from(at.day, (k, n) => k < 0 ? NaN : up[n] && up[n] * sunShare(f[k] / mean[n]));
    }));
    if (model.pollen && since) for (const kind of Object.keys(POLLEN)) jobs.push(field(`${kind}_pollen`).then(f => { grains[kind][i] = Float32Array.from(at.pollen, k => k < 0 ? NaN : f[k]); }));
    if (model.zero) jobs.push(Promise.all(model.levels.flatMap(p => [field(`geopotential_height_${p}hPa`), field(`temperature_${p}hPa`)])).then(all =>
      put('zero', [Uint8Array.from(at.zero, k => k < 0 ? NONE : groundCode(freezingLevel(model.levels.map((_, j) => [all[2 * j][k], all[2 * j + 1][k]]))))])));
    if (model.storm && since) jobs.push(Promise.all([field('cape'), field('precipitation'), model.lightning ? field('lightning_potential') : null]).then(([cape, rain, lightning]) =>
      put('storm', [highest(Uint8Array.from(at.storm, k => k < 0 ? NONE : stormCode(stormLevel({ cape: cape[k], precipitation: rain[k] / since, lightning: lightning?.[k] ?? null }))), model.storm.nx, model.reach)])));
    if (model.chance && since) jobs.push(field('precipitation_probability').then(f => model.around ? around(f, from.dims, model.around) : f).then(f => put('chance', [Uint8Array.from(at.chance, k => k < 0 ? 255 : chanceCode(f[k]))])));
    if (model.wind) jobs.push(Promise.all([wind('10m'), field('wind_gusts_10m').catch(error => { if (since) throw error; return null; })]).then(([w, gusts]) => {
      const winds = Array.from(at.wind, k => k < 0 ? [NaN, NaN] : w(k));
      put('wind0', [Uint8Array.from(winds, x => speedCode(x[0])), Uint8Array.from(winds, x => speedCode(x[1])), Uint8Array.from(at.wind, k => k < 0 || !gusts ? 0 : speedCode(gusts[k] * 3.6))]);
    }));
    if (model.aloft && i % (model.aloftEvery ?? 1) === 0) jobs.push((async () => {
      const [surface, ...winds] = await Promise.all(['10m', ...model.levels.map(p => `${p}hPa`)].map(wind)), heights = await Promise.all(model.levels.map(p => field(`geopotential_height_${p}hPa`)));
      const planes = HEIGHTS.map(() => [new Uint8Array(at.aloft.length), new Uint8Array(at.aloft.length)]);
      at.aloft.forEach((k, n) => {
        if (k < 0) return;
        const levels = winds.map((w, j) => [heights[j][k], w(k)]), low = surface(k);
        HEIGHTS.forEach((h, j) => { const w = windAtHeight(Math.max(0, ground[k]) || 0, low, levels, h); if (w) { planes[j][0][n] = speedCode(w[0]); planes[j][1][n] = speedCode(w[1]); } });
      });
      HEIGHTS.forEach((h, j) => put(`wind${h}`, planes[j]));
    })());
    // The sea has no snow depth: none there. Some fields are missing at the run's start.
    for (const [name, places] of Object.entries(fieldAt)) if (i % (model.every?.[name] ?? 1) === 0) {
      const { from: names, code, planes, none, all: together } = FIELDS[name];
      if (together) jobs.push(Promise.all(names.map(field)).then(all => {
        const out = Array.from({ length: planes }, () => new Uint8Array(places.length));
        places.forEach((k, n) => (k < 0 ? none : together(...all.map(f => f[k]))).forEach((byte, p) => { out[p][n] = byte; }));
        put(name, out);
      }));
      else jobs.push(Promise.all(names.map(field)).then(all => put(name, all.map(f => Uint8Array.from(places, k => k < 0 ? NONE : code(f[k])))), error => { if (since) throw error; }));
    }
    await Promise.all(jobs);
  }
  let next = 0, failed = null;
  await Promise.all(Array.from({ length: FILES_AT_ONCE }, async () => {
    while (next < times.length && !failed) { const i = next++; try { await step(times[i], i); } catch (error) { failed ||= error; } }
  }));
  if (failed) throw failed;
  for (const [name, steps, code] of [['rain24', fell, rainCode], ['fresh24', snowed, mm => snowCode(mm * FLUFF)], ['sun24', lit, sunCode]]) if (layers[name]) for (const [a, b] of DAY_WINDOWS(times, run)) {
    const sum = new Float32Array(at.day.length);
    for (let i = a + 1; i <= b; i++) for (let k = 0; k < sum.length; k++) sum[k] += steps[i][k];
    layers[name].steps.push({ time: times[a] / 1000, planes: [Uint8Array.from(sum, v => Number.isNaN(v) ? NONE : code(v))] });
  }

  if (model.pollen) for (const [a, b] of DAY_WINDOWS(times, run)) {
    const worst = new Uint8Array(at.pollen.length);
    for (const kind of Object.keys(POLLEN)) {
      const codes = Uint8Array.from(worst, (_, k) => { let sum = 0; for (let i = a + 1; i <= b; i++) sum += grains[kind][i][k]; return pollenCode(pollenLevel(kind, sum / (b - a))); });
      codes.forEach((code, k) => { if (code > worst[k]) worst[k] = code; });
      layers[`pollen-${kind}`].steps.push({ time: times[a] / 1000, planes: [codes] });
    }
    layers.pollen.steps.push({ time: times[a] / 1000, planes: [worst] });
  }

  const zip = promisify(gzip), entry = { model: id, name: model.name, run: new Date(run).toISOString(), bounds: model.bounds, ...(model.members && { members: model.members }), layers: {} };
  let bytes = 0;
  for (const [name, l] of Object.entries(layers)) {
    const steps = l.steps.filter(Boolean), dir = `${id}/${stamp(run)}/${name}`;
    await mkdir(path.join(out, dir), { recursive: true });
    for (let k = 0; k * l.perFile < steps.length; k++) {
      const packed = await zip(Buffer.concat(steps.slice(k * l.perFile, (k + 1) * l.perFile).flatMap(s => s.planes.map(p => differences(p, l.grid.nx)))), { level: 9 });
      await writeFile(path.join(out, dir, `${k}.bin`), packed); bytes += packed.length;
    }
    entry.layers[name] = { path: dir, times: steps.map(s => s.time), perFile: l.perFile, planes: l.planes, grid: l.grid };
  }
  say(`  ${id} ${entry.run.slice(0, 13)}Z: ${times.length} steps, ${(bytes / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - started) / 1000)} s`);
  return entry;
}

async function main() {
  const out = path.resolve(option('out', path.join(import.meta.dirname, '../terra/weather-data'))), site = option('previous', '')?.replace(/\/?$/, '/');
  const ids = option('models', Object.keys(MODELS).join()).split(','), remote = site !== '/';
  for (const id of ids) if (!MODELS[id]) throw new Error(`No model ${id}: ${Object.keys(MODELS).join(', ')}`);
  // The pack there is: none (404) is a first time; another failure stops here
  // rather than publish a pack without what was in it.
  let old = null;
  if (remote) old = await getJSON(`${site}latest.json`).catch(error => { if (error.status === 404) return null; throw error; });
  else old = await readFile(path.join(out, 'latest.json'), 'utf8').then(JSON.parse, () => null);
  if (old?.format !== PACK_FORMAT) old = null;
  // A run packed before a layer was added here is made again.
  const oldEntry = (id, run) => old?.entries.find(e => e.model === id && Date.parse(e.run) === run && layersOf(MODELS[id]).every(name => e.layers[name]));
  const problems = [], wanted = new Map();
  await Promise.all(ids.map(async id => {
    try { wanted.set(id, wantedRuns(MODELS[id], (await metaOf(MODELS[id])).reference_time)); }
    catch (error) { problems.push(`${id}: ${error.message}`); }
  }));
  const news = ids.filter(id => wanted.get(id)?.some(run => !oldEntry(id, run)));
  say(news.length ? `New: ${news.join(', ')}` : 'Nothing new');
  if (process.argv.includes('--check')) { console.log(`changed=${news.length > 0}`); return problems; }
  if (!news.length) return problems;

  const readerDir = option('reader');
  if (!readerDir) throw new Error('Give the folder with @openmeteo/file-reader: --reader <folder>');
  const reader = await import(pathToFileURL(createRequire(path.resolve(readerDir, 'x.js')).resolve('@openmeteo/file-reader')));
  await mkdir(out, { recursive: true });
  const entries = [];
  for (const id of Object.keys(MODELS)) {
    const before = old?.entries.filter(e => e.model === id) ?? [];
    if (!news.includes(id)) { entries.push(...before); continue; }
    try { const now = []; for (const run of wanted.get(id)) now.push(oldEntry(id, run) ?? await build(id, MODELS[id], run, reader, out)); entries.push(...now); }
    catch (error) { problems.push(`${id}: ${error.message}`); entries.push(...before); }
  }
  const current = new Set(entries.flatMap(entryFiles)), kept = (old?.entries.flatMap(entryFiles) ?? []).filter(f => !current.has(f));
  if (remote) {
    const made = new Set(entries.filter(e => !old?.entries.includes(e)).flatMap(entryFiles)), copy = [...current, ...kept].filter(f => !made.has(f));
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let f; (f = copy.pop());) {
        const data = await retry(async () => { const r = await fetch(site + f); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); });
        await mkdir(path.dirname(path.join(out, f)), { recursive: true }); await writeFile(path.join(out, f), data);
      }
    }));
  }
  // For static hosting: open to the apps' pages, runs never change.
  await writeFile(path.join(out, '_headers'), `/*\n  Access-Control-Allow-Origin: *\n${Object.keys(MODELS).map(id => `/${id}/*\n  Cache-Control: public, max-age=604800, immutable\n`).join('')}/latest.json\n  Cache-Control: public, max-age=300\n`);
  await writeFile(path.join(out, 'latest.json.new'), JSON.stringify({ format: PACK_FORMAT, entries, kept }));
  await rename(path.join(out, 'latest.json.new'), path.join(out, 'latest.json'));
  // Runs of this tool (model/run folders) no manifest uses any more.
  const used = new Set([...current, ...kept].map(f => f.split('/').slice(0, 2).join('/')));
  for (const id of Object.keys(MODELS)) for (const run of await readdir(path.join(out, id)).catch(() => [])) if (/^\d{10}$/.test(run) && !used.has(`${id}/${run}`)) await rm(path.join(out, id, run), { recursive: true });
  say(`${current.size} files${kept.length ? ` and ${kept.length} of the last pack` : ''} in ${out}`);
  return problems;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = await main();
  for (const p of problems) say(`${process.env.GITHUB_ACTIONS ? '::warning::' : 'Problem: '}${p}`);
  process.exit(0);
}

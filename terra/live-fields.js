// The forecasts of the apps' maps, made in the page from Open-Meteo's open data (../js/omweather.js): which
// models there are, which layers each has and at which times, and how a layer of a piece of the world is made, as the
// bytes that weather-pack.js describes. Runs in a worker (live-worker.js) for live-pack.js.
import { NONE, rainCode, chanceCode, snowCode, visibilityCode, groundCode, stormCode, sunCode, dustCode, pollenCode } from './weather-pack.js';
import { recent, latticeKey } from '../js/omweather.js';

const HOUR = 3600e3, RAD = Math.PI / 180;
export const HEIGHTS = [1500, 2000, 2500, 3000, 3500, 4000];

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

// The mean of a field (rows × places) over the squares of 2·radius + 1 cells
// around each place, twice, which makes them nearly round. Few forecasts of
// a fine model never put a shower in the same valley: what they say of a
// place is what they have around it. `tall`: the radius in rows, if another.
export function around(field, [ny, nx], wide, tall = wide) {
  for (const [lines, n, line, step, radius] of [[ny, nx, nx, 1, wide], [nx, ny, 1, nx, tall], [ny, nx, nx, 1, wide], [nx, ny, 1, nx, tall]]) {
    const out = new Float32Array(field.length), sum = new Float64Array(n + 1), count = new Int32Array(n + 1);
    for (let l = 0; l < lines; l++) {
      for (let i = 0; i < n; i++) { const v = field[l * line + i * step], ok = Number.isFinite(v); sum[i + 1] = sum[i] + (ok ? v : 0); count[i + 1] = count[i] + ok; }
      for (let i = 0; i < n; i++) { const a = Math.max(0, i - radius), b = Math.min(n, i + radius + 1), k = count[b] - count[a]; out[l * line + i * step] = k ? (sum[b] - sum[a]) / k : NaN; }
    }
    field = out;
  }
  return field;
}

// The highest byte within `wide` places (rows of nx) and `tall` rows: a storm is never
// forecast to the place. Places without a forecast stay so.
export function highest(codes, nx, wide, tall = wide) {
  const ny = codes.length / nx; let from = codes.map(c => c === NONE ? 0 : c);
  for (const [lines, n, line, step, radius] of [[ny, nx, nx, 1, wide], [nx, ny, 1, nx, tall]]) {
    const out = new Uint8Array(codes.length);
    for (let l = 0; l < lines; l++) for (let i = 0; i < n; i++) {
      let top = 0; for (let k = Math.max(0, i - radius), end = Math.min(n - 1, i + radius); k <= end; k++) { const c = from[l * line + k * step]; if (c > top) top = c; }
      out[l * line + i * step] = top;
    }
    from = out;
  }
  return from.map((c, k) => codes[k] === NONE ? NONE : c);
}
// Totals of 24 hours: [[index of the first step, of the last], …] for a
// window every 3 hours of a run, where the steps have both its ends.
export const DAY_WINDOWS = (times, run) => times.flatMap((t, a) => { const b = times.indexOf(t + 24 * HOUR); return b < 0 || (t - run) % (3 * HOUR) ? [] : [[a, b]]; });
// Fresh snow, in cm, of a mm of water.
export const FLUFF = .7;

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

// The risk of one place at one hour: 0 none, 1 possible, 2 likely, 3
// expected. The weather code (95 thunderstorm, 96/99 with hail) is the
// model's own storm, expected when its lightning potential index (DWD
// ICON-D2, J/kg) or instability (CAPE, J/kg) backs it, else likely: in
// heavy winter rain and snow models flag storms place by place and hour by
// hour without either. A high index alone is expected too. Instability with
// rain likely is the route warnings' rule (route-weather.js); stronger
// instability counts more.
export function stormLevel({ cape = null, lightning = null, code = null, precipitation = null, precipitationProbability = null } = {}) {
  const storm = code === 95 || code === 96 || code === 99;
  if (lightning >= 10 || (storm && (lightning >= 2 || cape >= 500))) return 3;
  const wet = precipitationProbability >= 30 || precipitation >= .1;
  if (storm || lightning >= 3 || (cape >= 1500 && wet)) return 2;
  if (lightning >= 1.5 || (cape >= 800 && wet)) return 1;
  return 0;
}

// ---- Models, finest first ----
// `source`: its name in the open data; `hours`: how far ahead it is used; `long`: the runs (UTC) that reach that far, when
// others stop earlier (the last long one is then used too); `bounds`: where all of the screen can be the model's; `grid`: its
// places, as latticeFor wants them (js/omweather.js); `members`: the forecasts of an ensemble; `each`: only the steps at every so many hours; `layers`: those it has,
// with what they need (RECIPES); `every`: of some only every so many steps; `most`: how wide a view may be (degrees of longitude)
// for a layer, beyond which a coarser model, which costs less to read, does as well.
const plain = (x0, y0, dx, dy = dx) => ({ kind: 'plain', x0, y0, dx, dy, cell: dy }), WORLD = [-180, -90, 180, 90], ALPS = [1.4, 43, 16, 49.4], ITALY = [3, 33.7, 22, 48.9], EUROPE = [-24.95, 30.05, 44.95, 71.95];
const aloft = levels => Object.fromEntries(HEIGHTS.map(h => [`wind${h}`, { levels }])), pollen = { pollen: {}, ...Object.fromEntries(Object.keys(POLLEN).map(kind => [`pollen-${kind}`, {}])) };
const heightsOnly = keys => Object.fromEntries(HEIGHTS.map(h => [`wind${h}`, keys]));
export const MODELS = {
  'icon-ch1': { source: 'meteoswiss_icon_ch1', name: 'ICON-CH1', hours: 33, bounds: ALPS, grid: { kind: 'turned', cell: .01 },
    layers: { rain: {}, wind0: {}, temperature: {}, cloud: {}, snow: {}, zero: {}, rain24: {}, sun24: { from: 'sunshine_duration' }, ground: {} }, every: { snow: 3 } },
  'icon-2i': { source: 'italia_meteo_arpae_icon_2i', name: 'ICON-2I', hours: 72, bounds: ITALY, grid: plain(3, 33.7, .025, .02),
    layers: { rain: {}, wind0: {}, temperature: {}, cloud: {}, snow: {}, zero: {}, rain24: {}, fresh24: {}, sun24: { from: 'direct_radiation' }, storm: { lightning: true }, ground: {}, ...aloft([925, 850, 700, 500]) },
    every: { snow: 3, zero: 3, ...heightsOnly(3) }, most: heightsOnly(12) },
  ecmwf: { source: 'ecmwf_ifs', name: 'ECMWF', hours: 168, long: [0, 12], bounds: WORLD, grid: { kind: 'reduced', cell: .0702979 },
    layers: { rain: {}, wind0: {}, temperature: {}, cloud: {}, fog: {}, rain24: {}, fresh24: {}, sun24: { from: 'direct_radiation' }, storm: {}, ground: {} },
    most: { rain: 60, wind0: 60, temperature: 60, cloud: 50, rain24: 25, fresh24: 25, storm: 60 } },
  'ecmwf-aloft': { source: 'ecmwf_ifs025', name: 'ECMWF', hours: 168, long: [0, 12], bounds: WORLD, grid: plain(-180, -90, .25),
    layers: { snow: {}, pressure: {}, zero: { levels: [925, 850, 700, 600, 500] }, ground: {}, ...aloft([925, 850, 700, 600, 500]), rain: {}, wind0: {}, temperature: {}, cloud: {}, rain24: {}, fresh24: {}, storm: {} } },
  cams: { source: 'cams_europe', name: 'CAMS', hours: 96, each: 3, bounds: EUROPE, grid: plain(-24.95, 71.95, .1, -.1), layers: { air: {}, dust: {}, ...pollen } },
  'cams-world': { source: 'cams_global', name: 'CAMS', hours: 120, each: 3, bounds: WORLD, grid: plain(-180, -90, .4), layers: { air: {}, dust: {} } },
  waves: { source: 'meteofrance_wave', name: 'Météo-France', hours: 168, bounds: WORLD, grid: plain(-180, -80, 1 / 12), layers: { waves: {} } },
  sea: { source: 'meteofrance_sea_surface_temperature', name: 'Météo-France', hours: 168, bounds: WORLD, grid: plain(-180, -80, 1 / 12), layers: { sea: {} } },
  'chance-ch1': { source: 'meteoswiss_icon_ch1_ensemble', name: 'ICON-CH1', hours: 33, members: 11, around: 5, bounds: ALPS, grid: { kind: 'turned', cell: .01 }, layers: { chance: {} } },
  'chance-ch2': { source: 'meteoswiss_icon_ch2_ensemble', name: 'ICON-CH2', hours: 120, members: 21, around: 3, bounds: ALPS, grid: { kind: 'turned', cell: .02 }, layers: { chance: {} } },
  'ecmwf-chance': { source: 'ecmwf_ifs025_ensemble', name: 'ECMWF', hours: 360, members: 51, long: [0, 12], bounds: WORLD, grid: plain(-180, -90, .25), layers: { chance: {} } },
};
for (const m of Object.values(MODELS)) m.grid = { ...m.grid, cell: Math.abs(m.grid.cell), global: m.bounds === WORLD, bounds: m.bounds === WORLD ? WORLD : { cams_europe: [-24.95, 30.05, 44.95, 71.95], italia_meteo_arpae_icon_2i: ITALY }[m.source] ?? [1.25, 42.6, 16.85, 49.78] };
// The runs of a model to use, newest first, given its newest one.
export const wantedRuns = ({ long }, run) => [run, ...(long && !long.includes(new Date(run).getUTCHours()) ? [run - 6 * HOUR] : [])];
// The times of a model that are used, of all those of a run.
export const stepsOf = ({ hours, each = 1 }, run, times) => times.filter(t => t >= run && t <= run + hours * HOUR && (t - run) % (each * HOUR) === 0);
const TOTAL = /24$|^pollen/;
// A layer's own times among those steps. Some fields are missing at the run's start, and nothing has fallen yet: it is left out.
export function timesOf(model, layer, run, steps) {
  if (layer === 'ground') return [run];
  return TOTAL.test(layer) ? DAY_WINDOWS(steps, run).map(([a]) => steps[a]) : steps.filter((t, i) => i && i % (model.every?.[layer] ?? 1) === 0);
}

// ---- How finely each layer is read: latticeFor's options ----
const SMOOTH = { px: 2, cap: 4e5 }, DAY = { px: 2, cap: 3e5 }, FLOW = { px: 4, cap: 1.5e5 };
export function finenessOf(layer) {
  if (layer === 'wind0') return { px: 2.5, cap: 3e5 };
  if (/^wind/.test(layer)) return FLOW;
  if (TOTAL.test(layer)) return DAY;
  return { rain: { px: 1.3, cap: 8e5 }, ground: null, snow: { px: 1.5, cap: 5e5, least: .6 }, pressure: { px: 4, cap: 1.5e5, least: 6 }, cloud: { px: 1.5, cap: 6e5 } }[layer] ?? SMOOTH;
}

// ---- The layers ----
// Smooth fields are drawn over many pixels a place, where whole bytes would show as steps: these are numbers between two bytes,
// in sixteenths, on the scales of weather-pack.js.
const fine = (least, most, none, of) => v => Number.isFinite(v) ? Math.max(least, Math.min(most, Math.round(of(v) * 16) / 16)) : none;
const FINE = { temperature: fine(1, 254, NONE, c => c * 2 + 130), speed: fine(1, 255, 0, kmh => 128 + kmh / 2), height: fine(0, 254, NONE, m => m / 20), pressure: fine(0, 254, NONE, hPa => (hPa - 930) * 2), air: fine(0, 254, NONE, v => v * 2), wave: fine(0, 250, NONE, m => m * 10) };
const WHOLE = percent => Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent))) : NONE;
export const isFine = layer => /^(wind\d+|temperature|zero|pressure|air|waves|sea)$/.test(layer);
// Plain ones: the fields, one a plane, as bytes, or `all`: the bytes of the `planes` from all fields together, `none` where
// one of them has no value.
const FIELDS = {
  temperature: { from: ['temperature_2m'], code: FINE.temperature },
  cloud: { from: ['cloud_cover', 'cloud_cover_low'], code: WHOLE },
  snow: { from: ['snow_depth'], code: m => snowCode(m * 100) },
  fog: { from: ['visibility'], code: visibilityCode },
  zero: { from: ['freezing_level_height'], code: FINE.height },
  pressure: { from: ['pressure_msl'], code: FINE.pressure },
  chance: { from: ['precipitation_probability'], code: chanceCode },
  air: { from: ['pm2_5', 'pm10', 'nitrogen_dioxide', 'ozone'], planes: 1, none: [NONE], all: (...v) => [FINE.air(airIndex(...v))] },
  dust: { from: ['dust'], code: dustCode },
  // Unlike the wind's, this direction is the one the waves go to.
  waves: { from: ['wave_height', 'wave_direction'], planes: 3, none: [NONE, 0, 0], all: (h, to) => [FINE.wave(h), ...(Number.isFinite(h + to) ? toVector(100 / 3.6, to + 180) : [NaN, NaN]).map(FINE.speed)] },
  sea: { from: ['sea_surface_temperature'], code: FINE.temperature },
};
// The pressure levels to read for a height: those that can stand just below and above it, whatever the weather.
const USUAL = { 1000: 110, 925: 760, 850: 1460, 700: 3010, 600: 4200, 500: 5570 };
export const levelsFor = (levels, height) => { const low = levels.findLast(p => USUAL[p] < height - 350) ?? levels[0], high = levels.find(p => USUAL[p] > height + 350) ?? levels.at(-1); return levels.filter(p => p <= low && p >= high); };
// Kilometres around a place where a storm may be instead.
const REACH = 9;

// makes({ id, run, times, layer, time, lattice, signal, ahead }) → its planes. `times`: all of the run's that are used (stepsOf).
export function liveFields(weather) {
  // What one step adds to a total: the next one starts three hours later and shares most of it.
  const parts = recent(60);
  return async function make({ id, run, times, layer, time, lattice, signal, ahead }) {
    const model = MODELS[id], needs = model.layers[layer], { dLon, dLat, nx, ny, south } = lattice, total = nx * ny, i = times.indexOf(time), cos = Math.cos((south + ny / 2 * dLat) * RAD);
    const what = at => ({ model: model.source, run, time: at, lattice, signal, ahead }), field = (variable, at = time) => weather.field({ ...what(at), variable });
    const hours = k => k ? (times[k] - times[k - 1]) / HOUR : 0, blank = () => new (isFine(layer) ? Float32Array : Uint8Array)(total), coded = (values, code) => { const out = blank(); for (let k = 0; k < total; k++) out[k] = code(values[k]); return out; };
    const heights = () => weather.heights({ model: model.source, lattice, signal, ahead });
    // The sum of the steps of 24 hours from the time on.
    // `thin`: of hourly steps one in so many, for all of them.
    const day = async (name, of, thin = 1) => {
      const b = times.indexOf(time + 24 * HOUR), sum = new Float32Array(total); if (b < 0) throw new Error('No 24 hours from this time');
      const steps = Array.from({ length: b - i }, (_, k) => i + 1 + k).filter(k => hours(k) > 1 || (times[k] - run) / HOUR % thin === thin >> 1);
      const got = await Promise.all(steps.map(k => parts.get([id, run, name, k, latticeKey(lattice)].join('|'), () => of(k))));
      got.forEach((part, n) => { const share = hours(steps[n]) > 1 ? 1 : thin; for (let k = 0; k < total; k++) sum[k] += part[k] * share; });
      return { sum, steps: b - i };
    };
    if (layer === 'ground') return [coded(await heights(), m => groundCode(m || 0))];
    if (layer === 'rain') { const since = hours(i); return [coded(await field('precipitation'), mm => rainCode(mm / since))]; }
    if (layer === 'chance' && model.around) {
      const values = await field('precipitation_probability'), size = model.around * model.grid.cell, mean = around(values, [ny, nx], Math.round(size / cos / dLon), Math.round(size / dLat));
      return [coded(mean.map((v, k) => Number.isNaN(values[k]) ? NaN : v), chanceCode)];
    }
    if (layer === 'wind0') {
      const [{ u, v }, gusts] = await Promise.all([weather.wind({ ...what(time), level: '10m', from: id === 'icon-2i' ? 'speed' : 'u' }), field('wind_gusts_10m')]), kmh = x => FINE.speed(x * 3.6);
      return [coded(u, kmh), coded(v, kmh), coded(gusts, kmh)];
    }
    if (/^wind/.test(layer)) {
      const height = +layer.slice(4), levels = levelsFor(needs.levels, height), from = id === 'icon-2i' ? 'speed' : 'u';
      const [ground, surface, winds, tall] = await Promise.all([heights(), weather.wind({ ...what(time), level: '10m', from }), Promise.all(levels.map(p => weather.wind({ ...what(time), level: `${p}hPa`, from }))), Promise.all(levels.map(p => field(`geopotential_height_${p}hPa`)))]);
      const u = blank(), v = blank();
      for (let k = 0; k < total; k++) {
        const w = windAtHeight(Math.max(0, ground[k]) || 0, [surface.u[k] * 3.6, surface.v[k] * 3.6], levels.map((_, j) => [tall[j][k], [winds[j].u[k] * 3.6, winds[j].v[k] * 3.6]]), height);
        if (w) { u[k] = FINE.speed(w[0]); v[k] = FINE.speed(w[1]); }
      }
      return [u, v];
    }
    if (layer === 'zero' && needs.levels) {
      const all = await Promise.all(needs.levels.map(p => Promise.all([field(`geopotential_height_${p}hPa`), field(`temperature_${p}hPa`)]))), out = blank();
      for (let k = 0; k < total; k++) out[k] = FINE.height(freezingLevel(all.map(([z, t]) => [z[k], t[k]])));
      return [out];
    }
    if (layer === 'storm') {
      const since = hours(i), [cape, rain, lightning] = await Promise.all([field('cape'), field('precipitation'), needs.lightning ? field('lightning_potential') : null]), out = new Uint8Array(total);
      for (let k = 0; k < total; k++) out[k] = Number.isNaN(rain[k]) ? NONE : stormCode(stormLevel({ cape: cape[k], precipitation: rain[k] / since, lightning: lightning?.[k] ?? null }));
      return [highest(out, nx, Math.round(REACH / 111 / cos / dLon), Math.round(REACH / 111 / dLat))];
    }
    if (layer === 'rain24') return [coded((await day('precipitation', k => field('precipitation', times[k]))).sum, rainCode)];
    if (layer === 'fresh24') return [coded((await day('snowfall', k => field('snowfall_water_equivalent', times[k]))).sum, mm => Number.isNaN(mm) ? NONE : snowCode(mm * FLUFF))];
    if (layer === 'sun24') return [coded((await day('sun', async k => {
      const values = await field(needs.from, times[k]);
      if (needs.from === 'sunshine_duration') return values.map(s => s / 3600);
      const { mean, up } = sunOver(lattice, times[k], hours(k));
      return values.map((beam, n) => Number.isNaN(beam) ? NaN : up[n] && up[n] * sunShare(beam / mean[n]));
      // Every third hour tells the day well enough from afar.
    }, nx * dLon > 30 ? 3 : 1)).sum, sunCode)];
    if (/^pollen/.test(layer)) {
      const kinds = layer === 'pollen' ? Object.keys(POLLEN) : [layer.slice(7)], out = new Uint8Array(total);
      for (const kind of kinds) { const { sum, steps } = await day(kind, k => field(`${kind}_pollen`, times[k])); for (let k = 0; k < total; k++) { const code = pollenCode(pollenLevel(kind, sum[k] / steps)); if (code > out[k]) out[k] = code; } }
      return [out];
    }
    const { from, code, planes, none, all: together } = FIELDS[layer], all = await Promise.all(from.map(name => field(name)));
    if (!together) return all.map(values => coded(values, code));
    const out = Array.from({ length: planes }, blank);
    for (let k = 0; k < total; k++) { const values = all.map(f => f[k]); (values.some(Number.isNaN) ? none : together(...values)).forEach((byte, p) => { out[p][k] = byte; }); }
    return out;
  };
}

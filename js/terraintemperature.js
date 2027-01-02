// The forecast temperature of a place in the Alps, corrected for its terrain:
// models smooth the mountains, so that summits come out too cold, valley
// floors too warm at night, and so on. What the median of the models misses,
// on average, is a linear function of how each model departs from it, of the
// wind and of the season, each for the height of the place and for how far it
// is above (or below) the ground around it, within 1.5 and 5 km. It knows no
// measurement of the day. For loadMedianForecast in weather.js (Terra) and
// withMedian (Aer).
//
// Tested on stations not used for it: see ACCURACY.md.
import { readCached, store, weatherOffline } from './weather.js';
import { CORE, TABLES, LATE } from './terraintemperaturedata.js';

const RAD = Math.PI / 180, DAY = 24 * 3600, NEAR = 1500, FAR = 5000, LARGEST = 6;
// Of the stations: no further than they go.
const RANGE = { elevation: [203, 3571], near: [-378, 532], far: [-887, 1059] };
const clamp = (v, [low, high]) => Math.max(low, Math.min(high, v));
// [0, 1]: from all of the correction to none, over the eighth day; it was not tested further.
const ofLead = seconds => clamp(8 - seconds / DAY, [0, 1]);
const SETS = new Map(Object.entries(TABLES).map(([more, table]) => [more, { ids: [...CORE, ...more.split(',').filter(Boolean)], table }]));
const EXTRAS = [...new Set([...SETS.keys()].flatMap(k => k.split(',').filter(Boolean)))];

// The Alps and the Swiss Plateau ([lat, lon]). The stations are all Swiss; the
// correction was as good at those of Austria, and of no use in the lowlands
// around, so that it fades out over FADE km.
const FADE = 30, ALPS = [
  [46.15, 5.8], [46.7, 6], [47.1, 6.55], [47.5, 6.85], [47.65, 7.6], [47.85, 8.6], [47.75, 9.2], [47.7, 10.3], [47.75, 11.2], [47.75, 12.2], [47.7, 13], [47.9, 13.8], [47.95, 14.5], [48, 15.6], [47.8, 16], [47.4, 16], [47.2, 15.5],
  [46.7, 15.2], [46.2, 14.7], [46, 13.7], [46.2, 13.1], [46, 12.3], [45.8, 11.7], [45.6, 11], [45.6, 10.5], [45.75, 9.7], [45.8, 9], [45.8, 8.6], [45.55, 8], [45.4, 7.7], [44.9, 7.3], [44.35, 7.5], [44.2, 7.9], [44, 7.8],
  [43.8, 7.5], [43.7, 6.9], [43.8, 6.1], [44.1, 5.3], [44.7, 5.2], [45.2, 5.5], [45.6, 5.7],
];
export function inAlps(lat, lon) {
  const kx = 111.32 * Math.cos(lat * RAD), ky = 111.32;
  let inside = false, nearest = Infinity;
  ALPS.forEach((a, i) => {
    const b = ALPS[(i + 1) % ALPS.length];
    if (a[0] > lat !== b[0] > lat && lon < a[1] + (lat - a[0]) / (b[0] - a[0]) * (b[1] - a[1])) inside = !inside;
    const ax = (a[1] - lon) * kx, ay = (a[0] - lat) * ky, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky, u = clamp(-(ax * dx + ay * dy) / (dx * dx + dy * dy), [0, 1]);
    nearest = Math.min(nearest, Math.hypot(ax + u * dx, ay + u * dy));
  });
  return inside ? 1 : Math.max(0, 1 - nearest / FADE);
}

// --- The mean height (m) of the ground within NEAR and FAR of a place, from
// Mapterhorn's tiles of zoom 9 (about 100 m a pixel; 1 to 4 tiles).
const ZOOM = 9;
async function download(x, y, zoom, signal) {
  const response = await fetch(`https://tiles.mapterhorn.com/${zoom}/${x}/${y}.webp`, { signal });
  if (!response.ok) throw new Error(`terrain tile ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), canvas = document.createElement('canvas');
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0); bitmap.close();
  return { size: canvas.width, data: g.getImageData(0, 0, canvas.width, canvas.height).data };
}
export async function groundAround([lat, lon], tile = download, signal) {
  const n = 2 ** ZOOM, fx = (lon + 180) / 360 * n, fy = (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n, tiles = new Map();
  const km = 40075.017 / n * Math.cos(lat * RAD), reach = FAR / 1000 / km;
  await Promise.all([Math.floor(fx - reach), Math.floor(fx + reach)].flatMap(x => [Math.floor(fy - reach), Math.floor(fy + reach)].map(y => [x, y])).map(([x, y]) => {
    const key = `${x}/${y}`; if (tiles.has(key)) return null;
    tiles.set(key, null); return tile(x, y, ZOOM, signal).then(got => tiles.set(key, got));
  }));
  const { size } = tiles.values().next().value, metres = km * 1000 / size, r = Math.ceil(FAR / metres), cx = Math.floor(fx * size), cy = Math.floor(fy * size), sums = [[0, 0], [0, 0]];
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const d = Math.hypot(i, j) * metres; if (d > FAR) continue;
    const x = cx + i, y = cy + j, { data } = tiles.get(`${Math.floor(x / size)}/${Math.floor(y / size)}`), k = ((y % size) * size + x % size) * 4, h = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
    sums[1][0] += h; sums[1][1]++; if (d <= NEAR) { sums[0][0] += h; sums[0][1]++; }
  }
  return { near: sums[0][0] / sums[0][1], far: sums[1][0] / sums[1][1] };
}

const median = values => { const v = values.filter(Number.isFinite).sort((a, b) => a - b), i = v.length >> 1; return v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2; };
// The correction at a place of this elevation with this ground around it:
// (time in s, { model: °C }, { model: km/h }) → °C, what the temperature is
// from the corrected models; null where they are not enough. From the fifth day on, when
// ICON-CH2 and ICON-EU end, from IFS and GFS alone: not while there are finer models too,
// whose median is as good.
export function terrainTemperature({ elevation, ground }) {
  const place = [1, clamp(elevation, RANGE.elevation) / 1500, Math.asinh(clamp(elevation - ground.near, RANGE.near) / 50) / 2, Math.asinh(clamp(elevation - ground.far, RANGE.far) / 150) / 2];
  return (time, temperatures, winds) => {
    const has = id => Number.isFinite(temperatures[id]), late = !CORE.every(has);
    if (late && !(LATE.ids.every(has) && Object.keys(temperatures).every(id => !has(id) || CORE.includes(id)))) return null;
    const { ids, table } = late ? LATE : SETS.get(EXTRAS.filter(has).join());
    // The archive has no wind of AROME HD.
    const middle = median(ids.map(id => temperatures[id])), wind = median(ids.filter(id => id !== 'meteofrance_arome_france_hd').map(id => winds[id]));
    if (!Number.isFinite(wind)) return null;
    const season = 2 * Math.PI * (time - 1767225600) / 3600 / 8766, row = table[Math.floor(time % DAY / 3600 / 3)];
    const error = [1, ...ids.map(id => (temperatures[id] - middle) / 2), wind / 10, Math.cos(season), Math.sin(season)].reduce((sum, v, i) => sum + v * place.reduce((s, p, j) => s + p * row[i * 4 + j], 0), 0);
    return middle - clamp(error, [-LARGEST, LARGEST]);
  };
}

// What withMedian needs to correct a place's forecast, or null outside the
// Alps or without the ground around it: (elevation of the forecast, when it
// was fetched) → (time, temperatures, winds, their plain median) → °C to add.
// `elevation`: as asked for, or null; `tile`: (x, y, zoom) → { size, data }.
const GROUND_CACHE = 'imks-data-terrain-ground', TIMEOUT = 6000;
export async function terrainAdjuster([lat, lon], { elevation = null, offline = false, tile } = {}) {
  // Without an elevation, the forecast is for the ground at the rounded place.
  const at = Number.isFinite(elevation) ? [lat, lon] : [lat, lon].map(v => Math.round(v * 100) / 100), share = inAlps(...at);
  if (!share) return null;
  const key = at.map(v => v.toFixed(3)).join(',');
  let ground = await readCached(key, GROUND_CACHE);
  if (!ground) {
    if (weatherOffline(offline)) return null;
    const ctl = new AbortController(); let timer;
    try { ground = await Promise.race([groundAround(at, tile, ctl.signal), new Promise((_, no) => { timer = setTimeout(() => { ctl.abort(); no(new Error('The terrain did not load in time')); }, TIMEOUT); })]); }
    catch (error) { console.warn('Terrain of the forecast:', error); return null; }
    finally { clearTimeout(timer); }
    store(key, { format: 1, ...ground }, { cacheName: GROUND_CACHE });
  }
  return (height, fetched) => {
    if (!Number.isFinite(height)) return null;
    const corrected = terrainTemperature({ elevation: height, ground });
    return (time, temperatures, winds, plain) => {
      const part = share * ofLead(time - fetched / 1000), value = part > 0 ? corrected(time, temperatures, winds) : null;
      return value == null ? 0 : part * (value - plain);
    };
  };
}

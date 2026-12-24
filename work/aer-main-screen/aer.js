import { weatherPack, mercatorRows, rainAt, rainOf, entriesFor, stepsAround } from '../../terra/weather-pack.js';
import { windFeatures, compassName } from '../../terra/weather-layers.js';
import { loadForecast, weatherKind } from '../../js/weather.js';

const HOUR = 3600e3, DAY = 24 * HOUR, $ = s => document.querySelector(s);
const PLACE = [45.8835, 10.8415], DRAWN = new Date(2026, 11, 24);
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const BASE = 'https://terra-weather.marco-lombardi.workers.dev/';

// ---- Files fetched ahead: kept compressed in memory (a day of rain is about
// 1 to 2 MB), so any layer and time already here is drawn at once.
const kept = new Map();
let manifest = null, moved = 0;
const pack = weatherPack(BASE, { fetch: async (url, options) => {
  if (kept.has(url)) return new Response(await kept.get(url));
  const response = await fetch(url, options);
  if (response.ok && url.endsWith('latest.json')) manifest = await response.clone().json();
  return response;
} });
function keep(url) {
  if (!kept.has(url)) {
    const bytes = fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); });
    kept.set(url, bytes); bytes.catch(() => kept.delete(url));
  }
  return kept.get(url);
}
// The chance of rain whole (15 days: 0.6 MB), then rain and wind for the
// next two days (none of it with the phone's data saver on), two files at a
// time, nearest first; starting over when the map moves.
const AHEAD = 48 * 3600e3;
async function fetchAhead() {
  const mineNow = ++moved, seen = view(), now = Date.now(), wanted = new Map();
  if (navigator.connection?.saveData || new URLSearchParams(location.search).has('noahead')) return;
  for (const [layer, span] of [['chance', Infinity], ['rain', AHEAD], ['wind0', AHEAD]]) for (const t of pack.times(layer, seen, now)) {
    if (t > now + span) break;
    const l = entriesFor(manifest?.entries, layer, seen).map(e => e.layers[layer]).find(l => t / 1000 >= l.times[0] && t / 1000 <= l.times.at(-1)), at = l && stepsAround(l.times, t);
    if (at) { const url = `${BASE}${l.path}/${Math.floor(at[1] / l.perFile)}.bin`; if (!wanted.has(url)) wanted.set(url, layer === 'chance' ? 0 : t); }
  }
  const queue = [...wanted].sort((a, b) => a[1] - b[1]).map(([url]) => url);
  await Promise.all([0, 1].map(async () => { while (queue.length && mineNow === moved) await keep(queue.shift()).catch(() => {}); }));
}

// ---- The quiet map: land, water, borders and names, nothing else. Rain is
// drawn under the coasts, borders and names, so they stay readable.
const C = dark ? { land: '#20282f', water: '#12181e', shore: '#53626d', border: '#7d8b95', river: '#2b3944', text: '#dfe6ea', halo: '#171d23' }
  : { land: '#f4f2ec', water: '#dbe2e6', shore: '#9fb0bc', border: '#8c8f93', river: '#c3d3dd', text: '#2b3740', halo: '#ffffff' };
const NAME = ['coalesce', ['get', 'name:latin'], ['get', 'name'], ''];
const names = (id, filter, size, minzoom = 0, maxzoom = 24, font = 'Medium') => ({ id, type: 'symbol', source: 'base', 'source-layer': 'place', filter, minzoom, maxzoom,
  layout: { 'text-field': NAME, 'text-font': [font], 'text-size': size, 'text-padding': 14, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': C.text, 'text-halo-color': C.halo, 'text-halo-width': 1.4 } });
const map = new maplibregl.Map({ container: 'map', center: [10.6, 46.0], zoom: 6.1, minZoom: 3, maxZoom: 11, dragRotate: false, pitchWithRotate: false, attributionControl: false, style: {
  version: 8, sources: { base: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': C.land } },
    { id: 'water', type: 'fill', source: 'base', 'source-layer': 'water', paint: { 'fill-color': C.water } },
    { id: 'rivers', type: 'line', source: 'base', 'source-layer': 'waterway', minzoom: 7, filter: ['==', ['get', 'class'], 'river'], paint: { 'line-color': C.river, 'line-width': 1 } },
    { id: 'shores', type: 'line', source: 'base', 'source-layer': 'water', paint: { 'line-color': C.shore, 'line-width': .8 } },
    { id: 'regions', type: 'line', source: 'base', 'source-layer': 'boundary', minzoom: 6, filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': C.border, 'line-width': .6, 'line-dasharray': [3, 3], 'line-opacity': .6 } },
    { id: 'borders', type: 'line', source: 'base', 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': C.border, 'line-width': 1.2 } },
    names('towns', ['==', ['get', 'class'], 'town'], 12, 8, 24, 'Regular'),
    names('cities', ['all', ['==', ['get', 'class'], 'city'], ['<=', ['get', 'rank'], ['step', ['zoom'], 3, 5, 5, 6, 7, 7, 12]]], 13, 4),
    names('countries', ['==', ['get', 'class'], 'country'], 13, 0, 5, 'Bold'),
  ] } });
new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'dot' }) }).setLngLat([PLACE[1], PLACE[0]]).addTo(map);
const view = () => { const c = map.getCenter(), b = map.getBounds(); return { centre: [c.lat, c.lng], bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] }; };
const here = { centre: PLACE, bounds: null };

// ---- The layer on the map at the chosen time.
const canvases = { rain: document.createElement('canvas'), chance: document.createElement('canvas') };
// How the chance is drawn (?mix=): 'contours' over the amounts (filled once
// there are no amounts), or cut from them as scattered 'holes' or a 'grain'.
let mix = new URLSearchParams(location.search).get('mix') || 'grain';
const palette = of => Array.from({ length: 256 }, (_, k) => of(k));
// Rain by its logarithm, from light blue at 0.1 mm/h: a little rain shows
// clearly, and only heavy rain leaves the blues.
const RATES = dark
  ? [[.1, 50, 84, 116], [.5, 58, 112, 163], [2, 72, 150, 222], [5, 60, 176, 140], [10, 214, 196, 70], [20, 232, 140, 52], [50, 214, 60, 70]]
  : [[.1, 172, 211, 243], [.5, 128, 184, 234], [2, 62, 136, 215], [5, 36, 158, 120], [10, 240, 205, 70], [20, 240, 142, 44], [50, 205, 45, 60]];
const RAIN_ALPHA = 225, place = mm => Math.log(mm / .1) / Math.log(500);
function rainColor(mm) {
  if (!(mm > 0)) return [0, 0, 0, 0];
  const k = RATES.findIndex(x => x[0] >= mm), b = RATES[k < 0 ? RATES.length - 1 : k], a = RATES[Math.max(0, (k < 0 ? RATES.length : k) - 1)];
  const q = a === b || mm >= b[0] ? 1 : Math.max(0, Math.log(mm / a[0]) / Math.log(b[0] / a[0]));
  return [1, 2, 3].map(c => Math.round(a[c] + (b[c] - a[c]) * q)).concat(RAIN_ALPHA);
}
const rainRamp = `linear-gradient(90deg,${RATES.map(([mm, ...c]) => `rgb(${c}) ${Math.round(place(mm) * 100)}%`).join(',')})`;
const COLORS = { rain: palette(k => k && k < 255 ? rainColor(Math.max(.1, rainOf(k))) : [0, 0, 0, 0]), fill: palette(k => k < 255 ? [106, 99, 207, Math.max(0, Math.min(100, k) - 8) * 1.5] : [0, 0, 0, 0]) };
let layer = 'rain', time = Date.now(), mine = 0;
const lastRain = () => pack.times('rain', here).at(-1) ?? Infinity;
function picture(id, { grid, codes }, colors) {
  const canvas = canvases[id];
  const { rows, coordinates } = mercatorRows(grid), { nx } = grid, edge = 24;
  canvas.width = nx; canvas.height = rows.length;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(nx, rows.length);
  rows.forEach((row, y) => { for (let x = 0, o = y * nx * 4; x < nx; x++, o += 4) {
    const [r, g, b, a] = colors[codes[row * nx + x]];
    image.data.set([r, g, b, a * Math.min(1, Math.min(x, nx - 1 - x, y, rows.length - 1 - y) / edge)], o);
  } });
  ctx.putImageData(image, 0, 0);
  const source = map.getSource(id);
  if (source) { source.setCoordinates(coordinates); source.play(); source.pause(); }
  else { map.addSource(id, { type: 'canvas', canvas, animate: false, coordinates }); map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0 } }, id === 'chance' && map.getLayer('rain') ? 'rain' : 'shores'); }
}
// The amounts with an irregular texture cut from them: the share of the
// ground covered grows with the chance of rain, from nothing at 10 % to all
// of it at 95 %. Where rain is possible but the finest forecast is dry, the
// colour is the lightest one. Drawn for the screen, so the texture keeps its
// size at any zoom.
const cover = chance => Math.max(0, Math.min(1, (chance - .1) / .85));
// A tile (SIDE × SIDE pixels, joining at its edges) of ranks from 0 to 1,
// all equally common: covering the ranks under x covers a share x of it.
const ALONE = 70; // the chance alone: a stronger blue (the code of about 0.8 mm/h)
const SIDE = 512, tiles = {};
function ranks(kind) {
  if (tiles[kind]) return tiles[kind];
  let seed = 7;
  const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
  const n = SIDE * SIDE, z = new Float32Array(n), wrap = v => (v + SIDE) % SIDE;
  if (kind === 'holes') {
    // Points at random but never close together; the ground nearest to them is
    // covered last. Each has its own size.
    const gap = 6.5, points = [], cell = 8, C = SIDE / cell, near = Array.from({ length: C * C }, () => []), apart = (a, b) => { const d = Math.abs(a - b); return Math.min(d, SIDE - d); };
    const around = (x, y) => { const out = []; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) out.push(...near[((y / cell | 0) + v + C) % C * C + ((x / cell | 0) + u + C) % C]); return out; };
    for (let k = 0; k < 40000; k++) { const x = random() * SIDE, y = random() * SIDE; if (around(x, y).every(p => Math.hypot(apart(p[0], x), apart(p[1], y)) > gap)) { const q = [x, y, .75 + random() * .6]; points.push(q); near[(y / cell | 0) * C + (x / cell | 0)].push(q); } }
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) z[y * SIDE + x] = -Math.min(...around(x, y).map(p => Math.hypot(apart(p[0], x), apart(p[1], y)) / p[2]));
  } else {
    // Noise with only one scale left: neither finer specks nor larger clouds.
    const blur = (a, sigma) => { const R = Math.ceil(sigma * 3), g = Array.from({ length: 2 * R + 1 }, (_, k) => Math.exp(-((k - R) ** 2) / 2 / sigma ** 2)), sum = g.reduce((x, v) => x + v); for (const [dx, dy] of [[1, 0], [0, 1]]) { const b = new Float32Array(n); for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) { let v = 0; for (let k = -R; k <= R; k++) v += g[k + R] * a[wrap(y + k * dy) * SIDE + wrap(x + k * dx)]; b[y * SIDE + x] = v / sum; } a = b; } return a; };
    const noise = Float32Array.from({ length: n }, () => random() - .5), fine = blur(noise, 1.7), wide = blur(noise, 2.8);
    fine.forEach((v, i) => { z[i] = v - wide[i]; });
  }
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => z[a] - z[b]), out = new Float32Array(n);
  order.forEach((i, k) => { out[i] = k / n; });
  return tiles[kind] = out;
}
const sampler = ({ grid, codes }, bad) => (lon, lat) => {
  const x = (lon - grid.west) / grid.dLon, y = (lat - grid.south) / grid.dLat;
  if (!(x >= 0 && y >= 0 && x < grid.nx - 1 && y < grid.ny - 1)) return -1;
  const i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * grid.nx + i, a = codes[k], b = codes[k + 1], c = codes[k + grid.nx], d = codes[k + grid.nx + 1];
  return a === bad || b === bad || c === bad || d === bad ? -1 : (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
};
function texture(amount, chance) {
  const canvas = canvases.rain, ratio = Math.min(2, devicePixelRatio), box = map.getContainer(), W = canvas.width = Math.round(box.clientWidth * ratio), H = canvas.height = Math.round(box.clientHeight * ratio);
  const M = maplibregl.MercatorCoordinate, [w, s, e, n] = view().bounds, a = M.fromLngLat([w, n]), b = M.fromLngLat([e, s]);
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(W, H), out = image.data, rain = amount && sampler(amount, 255), maybe = sampler(chance, 255);
  const world = 512 * 2 ** (Math.round(map.getZoom() * 2) / 2), tile = ranks(mix), soft = .1;
  const lats = Float64Array.from({ length: H }, (_, y) => new M(0, a.y + (y + .5) / H * (b.y - a.y)).toLngLat().lat);
  for (let y = 0, o = 0; y < H; y++) {
    const my = (a.y + (y + .5) / H * (b.y - a.y)) * world;
    for (let x = 0; x < W; x++, o += 4) {
      const q = (x + .5) / W, lon = w + q * (e - w), c = maybe(lon, lats[y]) / 100, mm = rain ? rain(lon, lats[y]) : 0, wet = mm > .5;
      if (!wet && !(c >= .1)) continue;
      // The tile's rank here, between its pixels.
      const mx = (a.x + q * (b.x - a.x)) * world, i = Math.floor(mx), j = Math.floor(my), u = mx - i, v = my - j, i0 = i % SIDE, i1 = (i + 1) % SIDE, j0 = j % SIDE * SIDE, j1 = (j + 1) % SIDE * SIDE;
      const rank = (tile[j0 + i0] * (1 - u) + tile[j0 + i1] * u) * (1 - v) + (tile[j1 + i0] * (1 - u) + tile[j1 + i1] * u) * v;
      // A forecast's own rain never vanishes entirely.
      const share = c < 0 ? 1 : wet ? Math.max(.35, cover(c)) : cover(c), ink = Math.max(0, Math.min(1, (share * (1 + soft) - rank) / soft));
      if (!ink) continue;
      const K = COLORS.rain[wet ? Math.max(1, Math.round(mm)) : amount ? 1 : ALONE];
      out[o] = K[0]; out[o + 1] = K[1]; out[o + 2] = K[2]; out[o + 3] = K[3] * ink;
    }
  }
  ctx.putImageData(image, 0, 0);
  const coordinates = [[w, n], [e, n], [e, s], [w, s]], source = map.getSource('rain');
  if (source) { source.setCoordinates(coordinates); source.play(); source.pause(); }
  else { map.addSource('rain', { type: 'canvas', canvas, animate: false, coordinates }); map.addLayer({ id: 'rain', type: 'raster', source: 'rain', paint: { 'raster-fade-duration': 0 } }, 'shores'); }
}
// Lines of equal chance (marching squares on the smoothed chance), joined.
function isolines({ grid, codes }, level) {
  const { nx, ny } = grid, z = new Float32Array(nx * ny), next = new Map(), at = (i, j) => z[j * nx + i];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let sum = 0, k = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const c = codes[(j + v) * nx + i + u]; if (i + u >= 0 && i + u < nx && c < 255) { const g = Math.exp(-(u * u + v * v) / 3); sum += c * g; k += g; } } z[j * nx + i] = k ? sum / k : 0; }
  const cut = (i, j, di, dj) => { const a = at(i, j), b = at(i + di, j + dj), q = (level - a) / (b - a); return [i + di * q, j + dj * q].map(v => +v.toFixed(4)); };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const A = at(i, j) >= level, B = at(i + 1, j) >= level, C = at(i + 1, j + 1) >= level, D = at(i, j + 1) >= level;
    // Edges in turn, each with whether it enters (−1) or leaves (1) the inside.
    const edges = [[A, B, i, j, 1, 0], [B, C, i + 1, j, 0, 1], [C, D, i, j + 1, 1, 0], [D, A, i, j, 0, 1]].filter(e => e[0] !== e[1]);
    for (const out of edges.filter(e => e[0])) { const back = edges[(edges.indexOf(out) + 1) % edges.length]; next.set(String(cut(...out.slice(2))), cut(...back.slice(2))); }
  }
  // Corners cut twice, for smooth lines (Chaikin).
  const rounded = line => { const closed = String(line[0]) === String(line.at(-1)), out = closed ? [] : [line[0]]; for (let i = 0; i + 1 < line.length; i++) { const [a, b] = [line[i], line[i + 1]]; out.push([.75 * a[0] + .25 * b[0], .75 * a[1] + .25 * b[1]], [.25 * a[0] + .75 * b[0], .25 * a[1] + .75 * b[1]]); } out.push(closed ? out[0] : line.at(-1)); return out; };
  const lines = [], ends = new Set([...next.values()].map(String));
  const walk = key => { const line = [key.split(',').map(Number)]; while (next.has(key)) { const p = next.get(key); next.delete(key); line.push(p); key = String(p); } if (line.length > 14) lines.push(rounded(rounded(line)).map(([x, y]) => [grid.west + x * grid.dLon, grid.south + y * grid.dLat])); };
  for (const key of [...next.keys()]) if (!ends.has(key)) walk(key);
  while (next.size) walk(next.keys().next().value);
  return lines;
}
function contours(got) {
  const data = { type: 'FeatureCollection', features: [20, 50, 80].map(chance => ({ type: 'Feature', properties: { chance }, geometry: { type: 'MultiLineString', coordinates: isolines(got, chance) } })) };
  if (map.getSource('contours')) return map.getSource('contours').setData(data);
  const color = dark ? '#b9b6ff' : '#5a52c4';
  map.addSource('contours', { type: 'geojson', data });
  map.addLayer({ id: 'contours', type: 'line', source: 'contours', layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': ['match', ['get', 'chance'], 20, 1, 50, 1.8, 2.8], 'line-opacity': .85 } }, 'towns');
  map.addLayer({ id: 'contour-names', type: 'symbol', source: 'contours', layout: { 'symbol-placement': 'line', 'symbol-spacing': 260, 'text-field': ['concat', ['get', 'chance'], '%'], 'text-font': ['Medium'], 'text-size': 12 }, paint: { 'text-color': color, 'text-halo-color': C.halo, 'text-halo-width': 2 } }, 'towns');
}
const show = (id, on) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
function arrows(data) {
  if (!map.hasImage('arrow')) {
    const c = Object.assign(document.createElement('canvas'), { width: 48, height: 48 }), g = c.getContext('2d');
    g.lineCap = g.lineJoin = 'round'; g.strokeStyle = C.text; g.lineWidth = 4;
    g.beginPath(); g.moveTo(24, 43); g.lineTo(24, 6); g.moveTo(14, 17); g.lineTo(24, 6); g.lineTo(34, 17); g.stroke();
    map.addImage('arrow', g.getImageData(0, 0, 48, 48), { pixelRatio: 2 });
  }
  if (map.getSource('wind')) return map.getSource('wind').setData(data);
  map.addSource('wind', { type: 'geojson', data });
  map.addLayer({ id: 'wind', type: 'symbol', source: 'wind', layout: { 'icon-image': 'arrow', 'icon-rotate': ['+', ['get', 'direction'], 180], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
    'icon-size': ['interpolate', ['linear'], ['get', 'speed'], 0, .45, 20, .8, 60, 1.35] }, paint: { 'icon-opacity': ['interpolate', ['linear'], ['get', 'speed'], 2, .3, 25, 1] } }, 'towns');
}
const day = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }), clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
async function drawMap() {
  const token = ++mine;
  await pack.open();
  if (!map.getLayer('shores')) return;
  const wet = layer === 'rain', seen = view();
  try {
    // Rain: the amounts of the finest forecast, over the chance of rain;
    // past the last amounts the chance goes on alone.
    const [amount, chance, wind] = await Promise.all([wet && time <= lastRain() ? pack.rain(time, seen) : null, wet ? pack.rain(time, seen, 'chance') : null, wet ? null : pack.wind(time, 0, seen)]);
    if (token !== mine) return;
    const cut = chance && (mix !== 'contours');
    if (cut) texture(amount, chance);
    else if (amount) picture('rain', amount, COLORS.rain);
    if (chance && !cut) contours(chance);
    const filled = !!chance && !amount && mix === 'contours';
    if (filled) picture('chance', chance, COLORS.fill);
    if (wind) arrows(windFeatures(wind, seen.bounds, map.getZoom(), { cell: 46 }));
    show('rain', !!amount || cut); show('chance', filled); show('contours', !!chance && mix === 'contours'); show('contour-names', !!chance && mix === 'contours'); show('wind', !!wind);
    const words = got => `${got.name}, run of ${day(got.run).slice(0, 3)} ${clock(got.run)}`;
    $('#legend').innerHTML = (amount ? `<b>Rain, mm/h</b><i style="background:${rainRamp}"></i><span class="rates">${[.1, .5, 2, 10, 50].map(mm => `<s style="left:${place(mm) * 100}%">${mm}</s>`).join('')}</span>` : '')
      + (!chance ? '' : cut ? `<b>Chance</b><span class="swatches">${[20, 50, 80, 100].map(p => `<s><canvas data-p="${p}" width="60" height="32"></canvas>${p}%</s>`).join('')}</span>`
        : '<b>Chance</b><span class="lines"><s><i style="height:1px"></i>20%</s><s><i style="height:2px"></i>50%</s><s><i style="height:3px"></i>80%</s></span>')
      + (wind ? '<b>Wind</b><span></span>' : '')
      + `<small>${amount || wind ? words(amount || wind) : chance ? words(chance) : 'No forecast here at this time'}</small>`;
    // Swatches cut from the same texture as the map.
    for (const c of $('#legend').querySelectorAll('canvas')) {
      const g = c.getContext('2d'), im = g.createImageData(60, 32), K = COLORS.rain[ALONE], tile = ranks(mix);
      for (let y = 0; y < 32; y++) for (let x = 0; x < 60; x++) im.data.set([K[0], K[1], K[2], 255 * Math.max(0, Math.min(1, (cover(c.dataset.p / 100) * 1.1 - tile[(y >> 1) * SIDE + (x >> 1)]) / .1))], (y * 60 + x) * 4);
      g.putImageData(im, 0, 0);
    }
  } catch (error) { console.warn(error); $('#legend').textContent = 'The forecast did not load'; }
}
const settled = () => drawMap().then(fetchAhead);
map.on('load', settled); map.on('moveend', settled);

// ---- Usual symbols.
const SUN = '<circle cx="16" cy="16" r="6.5" fill="#f3a712"/><path d="M16 3v4M16 25v4M3 16h4M25 16h4M7 7l2.6 2.6M22.4 22.4 25 25M25 7l-2.6 2.6M9.6 22.4 7 25" stroke="#f3a712" stroke-width="2.4" stroke-linecap="round"/>';
const MOON = '<path d="M21 20A9 9 0 0 1 12.500 7 9.500 9.500 0 1 0 25 19a9 9 0 0 1-4 1Z" fill="#8fa2c4"/>';
const cloud = (fill = '#93a1ad', dy = 0) => `<path transform="translate(0 ${dy})" d="M9 24a5.500 5.500 0 0 1 0-11 8 8 0 0 1 15-1 6 6 0 0 1-1 12Z" fill="${fill}"/>`;
const drops = c => [10, 16, 22].map(x => `<path d="m${x + 1} 23-2 6" stroke="${c}" stroke-width="2.400" stroke-linecap="round"/>`).join('');
const small = body => `<g transform="translate(9 -3) scale(.75)">${body}</g>`;
function symbol(code, isDay) {
  const star = isDay ? SUN : MOON, { kind } = weatherKind(code), wet = cloud('#7f8e9b', -5);
  return `<svg viewBox="0 0 32 32" aria-hidden="true">${({ clear: star, 'mostly-clear': star + `<g transform="translate(0 9) scale(.6)">${cloud()}</g>`, 'partly-cloudy': small(star) + cloud('#a9b5bf', 3), overcast: cloud(), fog: '<path d="M5 11h22M7 16h18M5 21h22" stroke="#93a1ad" stroke-width="2.600" stroke-linecap="round"/>',
    snow: wet + [10, 16, 22].map(x => `<circle cx="${x}" cy="26" r="1.900" fill="#74b6e8"/>`).join(''), thunder: wet + '<path d="m17 18-4 7h4l-2 6 6-8h-4l2-5Z" fill="#f3a712"/>' })[kind] || wet + drops('#3c8fe0')}</svg>`;
}

// ---- The place: numbers, picture, hours and days.
const midnight = t => new Date(t).setHours(0, 0, 0, 0), dayIndex = t => Math.round((midnight(t) - midnight(DRAWN)) / DAY);
const SHOTS = [480, 600, 720, 840, 960, 990, 1230];
function shot(t) {
  const d = Math.max(0, dayIndex(t)), m = new Date(t).getHours() * 60 + new Date(t).getMinutes();
  if (d > 6) return null;
  const night = m < 440 || m > 1050, best = night ? 1230 : d === 0 ? 1020 : SHOTS.slice(0, 6).reduce((a, b) => Math.abs(b - m) < Math.abs(a - m) ? b : a);
  return { src: `pictures/riva-${d}-${String(best).padStart(4, '0')}.jpg`, night };
}
let hours = [], shown = null;
const nearest = t => hours.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a);
function showPlace() {
  const h = nearest(time), s = h.maybe ? null : shot(time), box = $('.view');
  $('#when').textContent = `${day(time)}, ${clock(time)}`;
  box.classList.toggle('none', !s); $('#far').hidden = !!s;
  if (s && s.src !== shown) { shown = s.src; const old = $('#old'), pano = $('#pano'); old.src = pano.src; old.className = pano.className; pano.src = s.src; pano.className = s.night ? 'night' : ''; }
  if (h.maybe) { $('#temp').textContent = `${Math.round(h.chance)}%`; $('#sky').textContent = 'chance of rain'; $('#more').textContent = `${Math.round(h.chance * .51)} of 51 forecasts have rain`; }
  else { $('#temp').textContent = `${Math.round(h.temperature)}°`; $('#sky').textContent = weatherKind(h.code).label; $('#more').textContent = `${h.precipitation >= .1 ? `${h.precipitation.toFixed(1)} mm · ` : ''}${h.chance >= 10 ? `${Math.round(h.chance)}% chance of rain · ` : ''}Wind ${Math.round(h.wind)} km/h ${compassName(h.windDirection)}, gusts ${Math.round(h.gusts)}`; }
  for (const d of document.querySelectorAll('.d')) d.setAttribute('aria-current', String(+d.dataset.day === midnight(time)));
}
const WIDTH = 44, strip = $('#hours');
let quiet = 0, timer = 0;
function setTime(t, scroll = true) {
  time = nearest(t).t; showPlace();
  if (scroll) { quiet = performance.now() + 150; strip.scrollLeft = hours.indexOf(nearest(t)) * WIDTH + WIDTH / 2; }
  clearTimeout(timer); timer = setTimeout(drawMap, 90);
}
strip.onscroll = () => { if (performance.now() < quiet || !hours.length) return; const h = hours[Math.max(0, Math.min(hours.length - 1, Math.floor(strip.scrollLeft / WIDTH)))]; if (h.t !== time) setTime(h.t, false); };
strip.onclick = e => { const k = [...strip.children].indexOf(e.target.closest('.h')); if (k >= 0) setTime(hours[k].t); };
strip.onkeydown = e => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key], k = hours.indexOf(nearest(time)) + s; if (s && hours[k]) { e.preventDefault(); setTime(hours[k].t); } };
$('#days').onclick = e => { const b = e.target.closest('.d'); if (b) setTime(Math.max(hours[0].t, +b.dataset.day + 12 * HOUR)); };
$('#back').onclick = () => setTime(hours[0].t);
let playing = 0;
$('#play').onclick = () => { if (playing) { clearInterval(playing); playing = 0; } else playing = setInterval(() => { const n = hours[hours.indexOf(nearest(time)) + 1]; if (n) setTime(n.t); else $('#play').click(); }, 700); $('#play').textContent = playing ? '❚❚' : '▶'; };
$('.layers').onclick = e => { const b = e.target.closest('[data-layer]'); if (!b) return; layer = b.dataset.layer; for (const x of document.querySelectorAll('[data-layer]')) x.setAttribute('aria-checked', String(x === b)); drawMap(); };

function render() {
  strip.innerHTML = hours.map((h, i) => {
    const d = new Date(h.t), first = !i || midnight(h.t) !== midnight(hours[i - 1].t), label = first ? `<em>${day(h.t)}</em>` : '';
    return h.maybe ? `<div class="h maybe">${label}<small>${clock(h.t).slice(0, 2)}</small><u style="--mm:${h.chance * .6}px"></u><b>${Math.round(h.chance)}%</b></div>`
      : `<div class="h">${label}<small>${clock(h.t).slice(0, 2)}</small>${symbol(h.code, h.day)}<span>${Math.round(h.temperature)}°</span><u style="--mm:${h.precipitation < .1 ? 0 : Math.min(22, 4 + h.precipitation * 5)}px"></u><b>${h.chance >= 10 ? `${Math.round(h.chance)}%` : ''}</b></div>`;
  }).join('');
  const days = Map.groupBy(hours, h => midnight(h.t));
  let split = false;
  $('#days').innerHTML = [...days].map(([d, list]) => {
    const name = `<span><b>${d === midnight(Date.now()) ? 'Today' : new Date(d).toLocaleDateString('en-GB', { weekday: 'short' })}</b><small>${new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</small></span>`;
    if (list[0].maybe || list.filter(h => !h.maybe).length < 6 && list.some(h => h.maybe)) {
      const most = Math.round(Math.max(...list.map(h => h.chance ?? 0))), head = split ? '' : '<h2>Further ahead<small>Only the chance of rain, from 51 forecasts</small></h2>';
      split = true;
      return `${head}<button class="d maybe" data-day="${d}">${name}<span class="meter"><i style="width:${most}%"></i></span><span class="t">up to ${most}%</span></button>`;
    }
    const own = list.filter(h => !h.maybe), mm = own.reduce((s, h) => s + h.precipitation, 0),
      // A wet day shows its wettest hour, a dry one the hour of its picture.
      noon = own.reduce((a, b) => Math.abs(b.t - d - 12 * HOUR) < Math.abs(a.t - d - 12 * HOUR) ? b : a), worst = mm >= .5 ? own.reduce((a, b) => b.precipitation > a.precipitation ? b : a) : noon, most = Math.round(Math.max(...own.map(h => h.chance ?? 0))), T = own.map(h => h.temperature), s = shot(Math.max(own[0].t, d + 12 * HOUR));
    return `<button class="d" data-day="${d}">${name}<img src="${s?.src ?? ''}" ${s ? '' : 'hidden'} alt="">${symbol(worst.code, mm >= .5 || worst.day)}<small>${mm >= .1 ? `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm` : 'Dry'}${most >= 10 ? `<i>${most}% chance</i>` : ''}</small><span class="t"><b>${Math.round(Math.max(...T))}°</b><small>${Math.round(Math.min(...T))}°</small></span></button>`;
  }).join('');
  setTime(Math.max(hours[0].t, time));
}
const ask = () => loadForecast(PLACE, { elevation: 70 });
const f = await ask().catch(ask).catch(error => { $('#sky').textContent = 'The forecast did not load'; $('#more').textContent = 'Reload the page to try again'; throw error; }), from = Math.floor(Date.now() / HOUR) * HOUR;
hours = f.time.map((s, i) => ({ t: s * 1000, temperature: f.temperature[i], code: f.code[i], day: f.day[i], precipitation: f.precipitation[i] ?? 0, wind: f.wind[i], gusts: f.gusts[i], windDirection: f.windDirection[i] })).filter(h => h.t >= from && h.temperature != null);
time = hours[0].t; render();
await pack.open();
// The chance at the place: for the hours each step covers, then on its own.
const later = [], last = hours.at(-1).t;
let before = 0;
for (const t of pack.times('chance', here)) {
  const got = t >= from && await pack.rain(t, here, 'chance'), chance = got && rainAt(got, PLACE[1], PLACE[0]);
  if (chance != null && got) { for (const h of hours) if (h.t > before && h.t <= t) h.chance = chance; if (t > last) later.push({ t, chance, maybe: true }); }
  before = t;
}
hours.push(...later); render();
globalThis.aer = { map, drawMap, kept, set mix(m) { mix = m; }, setTime, get hours() { return hours; }, set layer(l) { $(`[data-layer="${l}"]`).click(); } };

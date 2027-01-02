// Lines of equal pressure at sea level and the centres of highs and lows,
// from a field of the pack ({ grid, planes }, pressureCode).
import { pressureOf, NONE } from '../terra/weather-pack.js';
import { mercatorY, latitudeOf } from './rain.js';

const short = v => Math.round(v * 1e4) / 1e4; // degrees
// The field in hPa, smoothed: the bytes are half a hPa apart, and over the
// mountains the pressure at sea level is made up and rough.
export const smoothPressure = ({ grid: { nx, ny }, planes: [codes] }, passes = 5) => smooth(Float32Array.from(codes, pressureOf), nx, ny, passes);
function smooth(values, nx, ny, passes) {
  for (let pass = 0; pass < passes; pass++) for (const [step, size] of [[1, nx], [nx, ny]]) {
    const out = values.slice();
    for (let k = 0; k < values.length; k++) {
      const at = step === 1 ? k % nx : Math.floor(k / nx);
      if (at === 0 || at === size - 1) continue;
      const v = (values[k - step] + 2 * values[k] + values[k + step]) / 4;
      if (!Number.isNaN(v)) out[k] = v;
    }
    values = out;
  }
  return values;
}
// The same at the field's time: its two steps, each smoothed once, in
// proportion. The bytes in proportion would make the lines tremble.
const steps = new Map();
export function pressureNow(field) {
  if (!field.between) return smoothPressure(field);
  const [a, b] = field.between.map(({ time, planes }) => {
    const { west, south, dLon, nx, ny } = field.grid, key = [field.name, field.run, time, west, south, dLon, nx, ny].join();
    if (!steps.has(key)) steps.set(key, smoothPressure({ grid: field.grid, planes }));
    return steps.get(key);
  });
  while (steps.size > 8) steps.delete(steps.keys().next().value);
  return field.share ? a.map((v, k) => v + (b[k] - v) * field.share) : a;
}
// The lines where a field is `level`, as lists of [lon, lat]: a crossing on
// each side of a cell, followed from cell to cell. Sides: 2k from place k
// eastwards, 2k + 1 northwards. `part`: only these cells, [i0, j0, i1, j1].
export function contour({ west, south, dLon, dLat, nx, ny }, values, level, [i0, j0, i1, j1] = [0, 0, nx - 1, ny - 1]) {
  const high = k => values[k] >= level, links = new Map();
  const join = (a, b) => { for (const [x, y] of [[a, b], [b, a]]) links.has(x) ? links.get(x).push(y) : links.set(x, [y]); };
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    // Most cells have no line: this first, without making anything.
    const k = j * nx + i, above = high(k) + high(k + 1) + high(k + nx) + high(k + nx + 1);
    if (above === 0 || above === 4) continue;
    const corners = [k, k + 1, k + nx + 1, k + nx];
    if (corners.some(c => Number.isNaN(values[c]))) continue;
    const sides = [2 * k, 2 * (k + 1) + 1, 2 * (k + nx), 2 * k + 1], cut = sides.filter((_, s) => high(corners[s]) !== high(corners[(s + 1) % 4]));
    if (cut.length === 2) join(...cut);
    // A saddle: the corners like the middle stay together.
    else if (cut.length === 4) { const middle = corners.reduce((a, c) => a + values[c], 0) / 4 >= level; if (middle === high(k)) { join(sides[0], sides[1]); join(sides[2], sides[3]); } else { join(sides[3], sides[0]); join(sides[1], sides[2]); } }
  }
  const point = side => {
    const k = side >> 1, up = side & 1, a = values[k], b = values[k + (up ? nx : 1)], q = (level - a) / (b - a);
    return [short(west + (k % nx + (up ? 0 : q)) * dLon), short(south + (Math.floor(k / nx) + (up ? q : 0)) * dLat)];
  };
  const lines = [], used = new Set();
  const follow = start => {
    const line = []; let side = start;
    while (side !== undefined) { used.add(side); line.push(point(side)); side = links.get(side).find(next => !used.has(next)); }
    if (line.length > 2 && links.get(start).length === 2) line.push(line[0]); // closed
    return line;
  };
  for (const [side, next] of links) if (next.length === 1 && !used.has(side)) lines.push(follow(side));
  for (const side of links.keys()) if (!used.has(side)) lines.push(follow(side));
  return lines;
}
// Highs and lows: the highest or lowest place within about 450 km, by at
// least 1 hPa over the edge of that circle's mean.
export function centres({ west, south, dLon, dLat, nx, ny }, values, [i0, j0, i1, j1] = [0, 0, nx, ny], km = 450) {
  const found = [], rows = Math.round(km / 111 / dLat);
  for (let j = Math.max(j0, rows); j < Math.min(j1, ny - rows); j++) {
    const cols = Math.round(km / 111 / dLon / Math.cos((south + j * dLat) * Math.PI / 180));
    for (let i = Math.max(i0, cols); i < Math.min(i1, nx - cols); i++) {
      const k = j * nx + i, v = values[k];
      if (Number.isNaN(v)) continue;
      const side = Math.sign(v - values[k - 3]) || Math.sign(v - values[k + 3]);
      if (!side) continue;
      let top = true, sum = 0, n = 0;
      for (let y = -rows; top && y <= rows; y++) for (let x = -cols; x <= cols; x++) {
        const r = (y / rows) ** 2 + (x / cols) ** 2; if (r > 1 || !(x || y)) continue;
        const other = values[k + y * nx + x], d = (v - other) * side;
        if (d < 0 || (d === 0 && (y < 0 || (y === 0 && x < 0)))) { top = false; break; }
        if (r > .8 && !Number.isNaN(other)) { sum += d; n++; }
      }
      // Its place between the grid's, so that it glides as the time does.
      const off = by => { const q = (values[k - by] - values[k + by]) / (2 * (values[k - by] - 2 * v + values[k + by])); return Math.abs(q) <= .5 ? q : 0; };
      if (top && n && sum / n >= 1) found.push({ lon: west + (i + off(1)) * dLon, lat: south + (j + off(nx)) * dLat, high: side > 0, value: Math.round(v) });
    }
  }
  return found;
}
// A line without its corners: each is cut at a quarter of its sides, twice.
export function rounded(line, times = 2) {
  const closed = String(line[0]) === String(line.at(-1));
  for (; times; times--) {
    const cut = line.slice(1).flatMap((b, i) => [[line[i], b, .25], [line[i], b, .75]]).map(([a, b, q]) => [short(a[0] + (b[0] - a[0]) * q), short(a[1] + (b[1] - a[1]) * q)]);
    line = closed ? [...cut, cut[0]] : [line[0], ...cut, line.at(-1)];
  }
  return line;
}
// Everything as GeoJSON: lines every 2 hPa (`main` every 4) with their value,
// and centres with the letter given for each. `bounds`: only what is in
// [west, south, east, north] or a little out of it.
export function pressureFeatures(field, [high, low], bounds = null) {
  const { grid } = field, { nx, ny } = grid, values = pressureNow(field), features = [], within = (v, most) => Math.max(0, Math.min(most, v));
  const cell = (lon, lat, margin) => [within(Math.floor((lon - grid.west) / grid.dLon) + margin, nx - 1), within(Math.floor((lat - grid.south) / grid.dLat) + margin, ny - 1)];
  const part = bounds ? [...cell(bounds[0], bounds[1], -2), ...cell(bounds[2], bounds[3], 3)] : [0, 0, nx - 1, ny - 1];
  let least = Infinity, most = -Infinity;
  for (let j = part[1]; j <= part[3]; j++) for (let i = part[0]; i <= part[2]; i++) { const v = values[j * nx + i]; if (v < least) least = v; if (v > most) most = v; }
  for (let level = Math.ceil(least / 2) * 2; level <= most; level += 2) for (const line of contour(grid, values, level + 1e-3, part)) if (line.length > 5 || String(line[0]) !== String(line.at(-1)))
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: rounded(line) }, properties: { text: String(level), main: level % 4 === 0 } });
  for (const c of centres(grid, values, part)) features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [c.lon, c.lat] }, properties: { letter: c.high ? high : low, value: String(c.value), high: c.high } });
  return { type: 'FeatureCollection', features };
}
// The same field, smoothed, for the colours under the lines.
export const smoothField = field => { const values = pressureNow(field); return { ...field, planes: [Float32Array.from(values, v => Number.isNaN(v) ? NONE : (v - 930) * 2)] }; };

// ---- Lines of any other field ----
// Forecasts are finer than the screen from afar and coarser from near, so the
// lines are drawn through a lattice of the screen (CELL pixels, fixed to the
// map at each half zoom level), each place the mean of what is around it.
const CELL = 8, APART = 60;
// `lines`: how they are shown (linesOf in fields.js); `step`: that of the last
// drawing, to keep while the time moves. Gives { data (GeoJSON), step }.
export function contourFeatures({ grid, planes: [codes] }, { value, steps, levels, text }, { bounds: [west, south, east, north], zoom }, { margin = .15, step = null } = {}) {
  const size = CELL / (512 * 2 ** (Math.round(zoom * 2) / 2)), xOf = lon => (lon / 360 + .5) / size, lonOf = x => (x * size - .5) * 360, dx = (east - west) * margin, dy = (mercatorY(south) - mercatorY(north)) * margin;
  const i0 = Math.floor(xOf(Math.max(grid.west, west - dx))), i1 = Math.ceil(xOf(Math.min(grid.west + (grid.nx - 1) * grid.dLon, east + dx)));
  const j0 = Math.floor(Math.max(mercatorY(north) - dy, mercatorY(grid.south + (grid.ny - 1) * grid.dLat)) / size), j1 = Math.ceil(Math.min(mercatorY(south) + dy, mercatorY(grid.south)) / size);
  const nx = i1 - i0 + 1, ny = j1 - j0 + 1, data = { type: 'FeatureCollection', features: [] };
  if (!(nx > 2 && ny > 2)) return { data, step };
  // The part of the field that is seen, smoothed where its own steps would show.
  const lats = [latitudeOf(j1 * size), latitudeOf(j0 * size)], within = (v, most) => Math.max(0, Math.min(most, v));
  const a0 = within(Math.floor((lonOf(i0) - grid.west) / grid.dLon) - 3, grid.nx - 1), a1 = within(Math.ceil((lonOf(i1) - grid.west) / grid.dLon) + 3, grid.nx - 1), b0 = within(Math.floor((lats[0] - grid.south) / grid.dLat) - 3, grid.ny - 1), b1 = within(Math.ceil((lats[1] - grid.south) / grid.dLat) + 3, grid.ny - 1), wide = a1 - a0 + 1, tall = b1 - b0 + 1;
  // Without `value` the plane holds the values themselves, and not codes of them.
  const shown = value && Float32Array.from({ length: 256 }, (_, code) => value(code)), one = value ? code => shown[code] : v => v;
  let own = Float32Array.from({ length: wide * tall }, (_, k) => one(codes[(b0 + Math.floor(k / wide)) * grid.nx + a0 + k % wide]));
  const share = grid.dLon / 360 / size;
  if (share > .7) own = smooth(own, wide, tall, 3);
  const many = Math.max(1, Math.min(4, Math.round(1 / share))), at = (x, y) => {
    if (!(x >= 0 && y >= 0 && x <= wide - 1 && y <= tall - 1)) return NaN;
    const i = Math.min(wide - 2, x | 0), j = Math.min(tall - 2, y | 0), u = x - i, v = y - j, k = j * wide + i;
    return (own[k] * (1 - u) + own[k + 1] * u) * (1 - v) + (own[k + wide] * (1 - u) + own[k + wide + 1] * u) * v;
  };
  const xs = Float64Array.from({ length: nx * many }, (_, q) => (lonOf(i0 + Math.floor(q / many) + ((q % many) + .5) / many - .5) - grid.west) / grid.dLon - a0);
  const ys = Float64Array.from({ length: ny * many }, (_, q) => (latitudeOf((j0 + Math.floor(q / many) + ((q % many) + .5) / many - .5) * size) - grid.south) / grid.dLat - b0);
  let values = new Float32Array(nx * ny);
  for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
    let sum = 0, n = 0;
    for (let q = 0; q < many * many; q++) { const v = at(xs[i * many + q % many], ys[j * many + Math.floor(q / many)]); if (v === v) { sum += v; n++; } }
    values[k] = n ? sum / n : NaN;
  }
  values = smooth(values, nx, ny, 2);
  if (steps && !steps.includes(step)) {
    // On average no closer to each other than APART pixels.
    let slope = 0, n = 0;
    for (let k = nx; k < values.length; k++) { const s = Math.hypot(values[k] - values[k - 1], values[k] - values[k - nx]); if (k % nx && s === s) { slope += s; n++; } }
    step = steps.find(s => s >= slope / n * APART / CELL) ?? (n ? steps.at(-1) : steps[0]);
  }
  let least = Infinity, most = -Infinity;
  for (const v of values) { if (v < least) least = v; if (v > most) most = v; }
  const all = levels ?? Array.from({ length: most >= least ? Math.floor(most / step) - Math.ceil(least / step) + 1 : 0 }, (_, i) => (Math.ceil(least / step) + i) * step);
  for (const level of all) for (const line of contour({ west: 0, south: 0, dLon: 1, dLat: 1, nx, ny }, values, level + 1e-4)) {
    // Spots too small to be read are left out.
    if (line.length < 12 && String(line[0]) === String(line.at(-1))) continue;
    data.features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: rounded(line).map(([x, y]) => [+lonOf(x + i0).toFixed(5), +latitudeOf((y + j0) * size).toFixed(5)]) }, properties: { text: text(level), main: !!levels || Math.round(level / step) % 2 === 0 } });
  }
  return { data, step };
}

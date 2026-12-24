// Rain on the map: how much, by colour, and how likely, by an irregular
// texture cut from it. Certain rain is solid; where the chance falls, holes
// open until only specks are left. The texture has no repeated shape, since
// the eye follows a regular one instead of the rain.
import { rainOf, NONE } from '../terra/weather-pack.js';

// mm/h → colour, by the logarithm: a clear light blue at 0.1 mm/h already,
// and only heavy rain leaves the blues.
const STOPS = {
  light: [[.1, 172, 211, 243], [.5, 128, 184, 234], [2, 62, 136, 215], [5, 36, 158, 120], [10, 240, 205, 70], [20, 240, 142, 44], [50, 205, 45, 60]],
  dark: [[.1, 50, 84, 116], [.5, 58, 112, 163], [2, 72, 150, 222], [5, 60, 176, 140], [10, 214, 196, 70], [20, 232, 140, 52], [50, 214, 60, 70]],
};
export const RATES = [.1, .5, 2, 10, 50];
const MIN = .1, MAX = 50, ALPHA = 225;
// A rate's place on the scale, 0 to 1.
export const ratePlace = mm => Math.max(0, Math.min(1, Math.log(mm / MIN) / Math.log(MAX / MIN)));
export function rainColor(mm, theme = 'light') {
  if (!(mm > 0)) return [0, 0, 0, 0];
  const stops = STOPS[theme], x = Math.max(MIN, Math.min(MAX, mm)), k = Math.max(1, stops.findIndex(s => s[0] >= x)), a = stops[k - 1], b = stops[k];
  const q = Math.log(x / a[0]) / Math.log(b[0] / a[0]);
  return [1, 2, 3].map(c => Math.round(a[c] + (b[c] - a[c]) * q)).concat(ALPHA);
}
export const rainGradient = theme => `linear-gradient(90deg,${STOPS[theme].map(([mm, ...c]) => `rgb(${c}) ${Math.round(ratePlace(mm) * 100)}%`).join(',')})`;
const palettes = {};
const palette = theme => palettes[theme] ||= Array.from({ length: 255 }, (_, code) => rainColor(code && rainOf(code), theme));
// The chance on its own (past the last amounts): one blue, stronger than
// that of the lightest rain.
export const chanceAlone = theme => rainColor(.8, theme);

// The share of the ground covered at a chance of rain (0 to 1): nothing at
// 10 %, or faint chances would speckle half of Europe, and all at 95 %.
export const cover = chance => Math.max(0, Math.min(1, (chance - .1) / .85));
// Rain of the finest forecast keeps at least this share, so that a small
// shower that few forecasts have does not vanish.
export const LEAST = .35;

// The texture: a tile (SIDE × SIDE, joining at its edges) of ranks from 0
// to 1, all equally common, so covering the ranks under x covers a share x.
// From noise with a single scale left: neither fine specks nor wide clouds.
export const SIDE = 512;
let tile = null;
export function ranks() {
  if (tile) return tile;
  let seed = 7;
  const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
  const n = SIDE * SIDE, mask = SIDE - 1;
  const blur = (a, sigma) => {
    const R = Math.ceil(sigma * 3), g = Float32Array.from({ length: 2 * R + 1 }, (_, k) => Math.exp(-((k - R) ** 2) / 2 / sigma ** 2)), sum = g.reduce((x, v) => x + v);
    for (const across of [true, false]) {
      const b = new Float32Array(n);
      for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
        let v = 0;
        for (let k = -R; k <= R; k++) v += g[k + R] * (across ? a[y * SIDE + (x + k & mask)] : a[(y + k & mask) * SIDE + x]);
        b[y * SIDE + x] = v / sum;
      }
      a = b;
    }
    return a;
  };
  const noise = Float32Array.from({ length: n }, () => random() - .5), fine = blur(noise, 1.7), wide = blur(noise, 2.8);
  const z = fine.map((v, i) => v - wide[i]), sorted = Float32Array.from(z).sort();
  // Each value's rank, through a table (exact ranks need no more than this).
  const low = sorted[0], span = sorted[n - 1] - low || 1, BINS = 4096, below = new Float32Array(BINS + 2);
  for (let i = 0, k = 0; k <= BINS; k++) { const edge = low + span * k / BINS; while (i < n && sorted[i] < edge) i++; below[k] = i / n; }
  below[BINS] = below[BINS + 1] = 1;
  return tile = z.map(v => { const x = (v - low) / span * BINS, k = Math.floor(x); return below[k] + (below[k + 1] - below[k]) * (x - k); });
}
// How much of a pixel with a rank is covered (soft over a tenth of the ranks).
export const inkOf = (share, rank) => Math.max(0, Math.min(1, (share * 1.1 - rank) / .1));

const RAD = Math.PI / 180;
export const mercatorY = lat => .5 - Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)) / (2 * Math.PI);
export const latitudeOf = y => (Math.atan(Math.exp((.5 - y) * 2 * Math.PI)) - Math.PI / 4) * 2 / RAD;
// A field's bytes at a place, bilinear; −1 outside it.
export const sampler = ({ grid, codes }) => (lon, lat) => {
  const x = (lon - grid.west) / grid.dLon, y = (lat - grid.south) / grid.dLat;
  if (!(x >= 0 && y >= 0 && x < grid.nx - 1 && y < grid.ny - 1)) return -1;
  const i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * grid.nx + i, a = codes[k], b = codes[k + 1], c = codes[k + grid.nx], d = codes[k + grid.nx + 1];
  return a === NONE || b === NONE || c === NONE || d === NONE ? -1 : (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
};
// The picture (RGBA, W × H) of a view: `bounds` [west, south, east, north] of
// a Mercator map at `zoom`. `amount` and `chance` are the pack's fields, or
// null; without a chance all rain is solid. Where rain is possible but the
// finest forecast is dry, the colour is that of the lightest rain. The
// texture keeps its size on screen and its place on the map (its scale steps
// at half zoom levels).
export function paintRain(out, { W, H, bounds: [west, south, east, north], zoom, amount, chance, theme = 'light' }) {
  out.fill(0);
  const colors = palette(theme), alone = chanceAlone(theme), rain = amount && sampler(amount), maybe = chance && sampler(chance);
  const top = mercatorY(north), tall = mercatorY(south) - top, world = 512 * 2 ** (Math.round(zoom * 2) / 2), grain = ranks(), mask = SIDE - 1;
  for (let y = 0, o = 0; y < H; y++) {
    const m = top + (y + .5) / H * tall, lat = latitudeOf(m), my = m * world, j = Math.floor(my), v = my - j, j0 = (j & mask) * SIDE, j1 = (j + 1 & mask) * SIDE;
    for (let x = 0; x < W; x++, o += 4) {
      const lon = west + (x + .5) / W * (east - west), code = rain ? rain(lon, lat) : 0, c = maybe ? maybe(lon, lat) : -1, wet = code > .5;
      const share = wet ? c < 0 ? 1 : Math.max(LEAST, cover(c / 100)) : c < 0 ? 0 : cover(c / 100);
      if (!share) continue;
      const mx = (lon / 360 + .5) * world, i = Math.floor(mx), u = mx - i, i0 = i & mask, i1 = i + 1 & mask;
      const ink = inkOf(share, (grain[j0 + i0] * (1 - u) + grain[j0 + i1] * u) * (1 - v) + (grain[j1 + i0] * (1 - u) + grain[j1 + i1] * u) * v);
      if (!ink) continue;
      const color = wet ? colors[Math.max(1, Math.round(code))] : amount ? colors[1] : alone;
      out[o] = color[0]; out[o + 1] = color[1]; out[o + 2] = color[2]; out[o + 3] = color[3] * ink;
    }
  }
  return out;
}

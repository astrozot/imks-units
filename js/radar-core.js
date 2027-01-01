// Rain radar for Terra and Aqua: the parts without network or canvas, so
// Node can test them. The worker (radar-worker.js) fetches and composes;
// radar.js puts the frames on the map.
//
// Sources, both keyless and CORS-enabled:
// - Italy: the Civil Protection's Radar-DPC (CC BY-SA 4.0). Its own viewer's
//   WebP tiles (z5–z7, ~1 km, every 5 min, ~14 days back) carry values, not
//   colours: the grey level is the vertical maximum reflectivity (VMI),
//   linear in 0–60 dBZ; transparent outside the radars' reach. These tiles
//   are not a documented service and may change.
// - Elsewhere in Europe: EUMETNET OPERA's CIRRUS maximum-reflectivity
//   composite (CC BY 4.0; 1 km, every 5 min, ~4 min late, 24 h kept), a
//   cloud-optimised GeoTIFF read by HTTP ranges. Italian radars are not in it.
// Both are reflectivities (dBZ), so one colour scale serves both.
//
// The forecast (nowcast) is Lagrangian persistence, as in pysteps' basic
// extrapolation: the motion of the rain is measured between two composites
// half an hour apart (dense pyramidal Lucas–Kanade optical flow, then
// smoothed: measureMotion), and the latest
// composite is carried along it. Rain is neither born nor dies, so skill fades
// with time, quickest for showers and thunderstorms; see AHEAD.

const RAD = Math.PI / 180;

export const DPC = {
  base: 'https://s3-prod-dpc-radar-webp-cache.s3.eu-south-1.amazonaws.com',
  api: 'https://radar-api.protezionecivile.it',
  product: 'VMI', min: 0, max: 60, minZoom: 5, maxZoom: 7,
  // The tiles DPC's viewer asks for (others are 403): [z, y, x0, x1].
  tiles: [[7, 44, 66, 69], [7, 45, 66, 69], [7, 46, 66, 69], [7, 47, 66, 70], [7, 48, 66, 70], [7, 49, 66, 70], [7, 50, 68, 70],
    [6, 22, 33, 34], [6, 23, 33, 35], [6, 24, 33, 35], [6, 25, 34, 35], [5, 11, 16, 17], [5, 12, 16, 17]],
};
export const dpcHasTile = (z, x, y) => DPC.tiles.some(([tz, ty, x0, x1]) => tz === z && ty === y && x >= x0 && x <= x1);
const pad = (n, d = 2) => String(n).padStart(d, '0');
export function dpcTileUrl(time, z, x, y) {
  const d = new Date(time);
  return `${DPC.base}/${DPC.product}/${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}/${z}/${x}/${y}/${DPC.product.toLowerCase()}.webp`;
}

export const OPERA = {
  base: 'https://s3.r1.cloud.eumetsat.int/openradar-24h',
  // Lambert azimuthal equal-area on WGS 84 (from the files' GeoKeys); the
  // grid's top-left corner is the projection's origin.
  lat0: 55, lon0: 10, falseEasting: 1950000, falseNorthing: -2100000, cell: 1000, width: 3800, height: 4400,
};
const stamp = time => { const d = new Date(time); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`; };
const dayPath = time => { const d = new Date(time); return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`; };
export const operaFileUrl = time => `${OPERA.base}/${dayPath(time)}/OPERA/COMP/OPERA@${stamp(time)}@0@DBZH.tiff`;
// Bucket listing (S3 ListObjectsV2) of one UTC day's composites, from `after`.
export const operaListUrl = (day, after) => `${OPERA.base}?list-type=2&prefix=${encodeURIComponent(`${dayPath(day)}/OPERA/COMP/`)}${after ? `&start-after=${encodeURIComponent(`${dayPath(after)}/OPERA/COMP/OPERA@${stamp(after)}`)}` : ''}`;
// Composite times in a listing (the files' end times).
export function operaTimes(xml) {
  const times = [];
  for (const m of xml.matchAll(/OPERA@(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)@0@DBZH\.tiff/g)) times.push(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]));
  return times;
}

// --- Lambert azimuthal equal-area (EPSG method 9820, ellipsoidal) -------------------
const A = 6378137, F = 1 / 298.257223563;
export function laea({ lat0, lon0, falseEasting, falseNorthing, a = A, f = F }) {
  const e2 = f * (2 - f), e = Math.sqrt(e2);
  const q = s => (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e));
  const qP = q(1), Rq = a * Math.sqrt(qP / 2), s0 = Math.sin(lat0 * RAD);
  const b0 = Math.asin(q(s0) / qP), sb0 = Math.sin(b0), cb0 = Math.cos(b0);
  const D = a * Math.cos(lat0 * RAD) / Math.sqrt(1 - e2 * s0 * s0) / (Rq * cb0);
  return (lat, lon) => {
    const b = Math.asin(Math.max(-1, Math.min(1, q(Math.sin(lat * RAD)) / qP))), sb = Math.sin(b), cb = Math.cos(b);
    const dl = (lon - lon0) * RAD, B = Rq * Math.sqrt(2 / (1 + sb0 * sb + cb0 * cb * Math.cos(dl)));
    return [falseEasting + B * D * cb * Math.sin(dl), falseNorthing + B / D * (cb0 * sb - sb0 * cb * Math.cos(dl))];
  };
}
const operaProject = laea(OPERA);
// Position in OPERA's full-resolution grid (pixel units, 0 at the top-left edge).
export function operaPixel(lat, lon) {
  const [E, N] = operaProject(lat, lon);
  return [E / OPERA.cell, -N / OPERA.cell];
}

// --- Web Mercator tiles -------------------------------------------------------------
export const TILE = 256;
export const tileLon = (gx, z) => gx / (TILE * 2 ** z) * 360 - 180;
export const tileLat = (gy, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * gy / (TILE * 2 ** z)))) / RAD;
// Ground size of a tile pixel (m) at a latitude.
export const pixelMetres = (z, lat) => 40075016.686 * Math.cos(lat * RAD) / (TILE * 2 ** z);
// The OPERA overview (0 = 1 km, 1 = 2 km…) for a map tile: about as fine as its pixels.
export const operaLevel = (z, lat, levels = 5) => Math.max(0, Math.min(levels - 1, Math.floor(Math.log2(pixelMetres(z, lat) / OPERA.cell) + .25)));
// For each pixel of tile (z, x, y), its position in the OPERA grid at overview
// `level` (x then y, interleaved), interpolated from a coarse lattice of exact
// projections (the error is far below a pixel).
export function operaLookup(z, x, y, level, step = 16) {
  const n = TILE / step + 1, lattice = new Float64Array(n * n * 2), out = new Float32Array(TILE * TILE * 2), scale = 2 ** level;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [px, py] = operaPixel(tileLat(y * TILE + j * step, z), tileLon(x * TILE + i * step, z));
    lattice[(j * n + i) * 2] = px / scale; lattice[(j * n + i) * 2 + 1] = py / scale;
  }
  for (let py = 0; py < TILE; py++) {
    const fy = (py + .5) / step, j = Math.min(n - 2, Math.floor(fy)), ty = fy - j;
    for (let px = 0; px < TILE; px++) {
      const fx = (px + .5) / step, i = Math.min(n - 2, Math.floor(fx)), tx = fx - i, k = (j * n + i) * 2, o = (py * TILE + px) * 2;
      for (let c = 0; c < 2; c++) {
        const a = lattice[k + c], b = lattice[k + 2 + c], d = lattice[k + 2 * n + c], e = lattice[k + 2 * n + 2 + c];
        out[o + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
      }
    }
  }
  return out;
}

// --- Values -------------------------------------------------------------------------
// Composites are kept as one byte a pixel: 0 no radar, 1 no rain (below
// 5 dBZ), 2–255 the reflectivity from 5 dBZ in quarter-dBZ steps.
export const NO_DATA = 0, DRY = 1, CODE_MIN_DBZ = 5;
export const encodeDbz = dbz => Number.isNaN(dbz) ? NO_DATA : dbz < CODE_MIN_DBZ ? DRY : Math.min(255, 2 + Math.round((dbz - CODE_MIN_DBZ) * 4));
export const decodeDbz = code => code === NO_DATA ? NaN : code === DRY ? -Infinity : CODE_MIN_DBZ + (code - 2) / 4;
// Marshall–Palmer, Z = 200 R^1.6 (mm/h).
export const rainRate = dbz => (10 ** (dbz / 10) / 200) ** (1 / 1.6);
export const rateDbz = rate => 10 * Math.log10(200 * rate ** 1.6);

// One scale from drizzle to hail: light blue, blue, green, yellow, orange,
// red, purple, pale. Below 10 dBZ (clear-air echoes, clutter, ~0.15 mm/h)
// nothing is drawn; it fades in up to 16 dBZ.
export const STOPS = [[10, 140, 200, 255, 0], [16, 120, 185, 250, .55], [22, 60, 140, 230, .7], [28, 25, 90, 200, .78], [34, 20, 150, 80, .82],
  [40, 245, 210, 30, .85], [46, 245, 130, 20, .88], [52, 215, 35, 30, .9], [58, 165, 25, 160, .9], [64, 245, 220, 255, .92]];
export function dbzColor(dbz) {
  if (!(dbz >= STOPS[0][0])) return [0, 0, 0, 0];
  let i = 1;
  while (i < STOPS.length - 1 && dbz > STOPS[i][0]) i++;
  const a = STOPS[i - 1], b = STOPS[i], t = Math.min(1, (dbz - a[0]) / (b[0] - a[0]));
  return [0, 1, 2].map(c => Math.round(a[c + 1] + (b[c + 1] - a[c + 1]) * t)).concat(Math.round(255 * (a[4] + (b[4] - a[4]) * t)));
}
// Code → RGBA, as one table.
export const PALETTE = (() => {
  const table = new Uint8ClampedArray(256 * 4);
  for (let q = 2; q < 256; q++) table.set(dbzColor(decodeDbz(q)), q * 4);
  return table;
})();
export function colorize(codes, out = new Uint8ClampedArray(codes.length * 4)) {
  for (let i = 0; i < codes.length; i++) { const p = codes[i] * 4; out[i * 4] = PALETTE[p]; out[i * 4 + 1] = PALETTE[p + 1]; out[i * 4 + 2] = PALETTE[p + 2]; out[i * 4 + 3] = PALETTE[p + 3]; }
  return out;
}
// The legend: CSS gradient over 10–64 dBZ, with rain rates to label it.
export function legendGradient() {
  const lo = STOPS[0][0], hi = STOPS.at(-1)[0];
  return `linear-gradient(to right, ${STOPS.map(([d, r, g, b, a]) => `rgba(${r},${g},${b},${Math.max(a, .35)}) ${((d - lo) / (hi - lo) * 100).toFixed(1)}%`).join(', ')})`;
}
export const LEGEND_RATES = [0.5, 2, 10, 50];
export const legendPosition = rate => (rateDbz(rate) - STOPS[0][0]) / (STOPS.at(-1)[0] - STOPS[0][0]);

// DPC tile pixels (RGBA of the grey WebP) → codes.
export function dpcCodes(rgba, out = new Uint8Array(rgba.length / 4)) {
  for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4 + 3] < 128 ? NO_DATA : encodeDbz(DPC.min + rgba[i * 4] / 255 * (DPC.max - DPC.min));
  return out;
}
// OPERA block samples: NaN means no echo; the fill value means no radar.
export function operaCodes(values, samples, out = new Uint8Array(values.length / samples)) {
  for (let i = 0; i < out.length; i++) { const v = values[i * samples]; out[i] = Number.isNaN(v) ? DRY : v < -1e6 ? NO_DATA : encodeDbz(v); }
  return out;
}

// --- GeoTIFF (just what OPERA's cloud-optimised files use) --------------------------
export class NeedBytes extends Error { constructor(bytes) { super(`TIFF header needs ${bytes} bytes`); this.bytes = bytes; } }
// The image file directories: full resolution first, then the overviews.
export function parseTiff(buffer) {
  const view = new DataView(buffer), little = view.getUint16(0) === 0x4949;
  if (!little && view.getUint16(0) !== 0x4d4d) throw new Error('Not a TIFF file');
  if (view.getUint16(2, little) !== 42) throw new Error('BigTIFF is not supported');
  const need = end => { if (end > buffer.byteLength) throw new NeedBytes(end); };
  const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 11: 4, 12: 8, 16: 8 };
  const read = (type, at) => type === 3 ? view.getUint16(at, little) : type === 4 ? view.getUint32(at, little) : type === 1 || type === 2 ? view.getUint8(at) : type === 12 ? view.getFloat64(at, little) : type === 11 ? view.getFloat32(at, little) : NaN;
  const ifds = [];
  let offset = view.getUint32(4, little);
  while (offset) {
    need(offset + 2);
    const count = view.getUint16(offset, little), tags = {};
    need(offset + 2 + count * 12 + 4);
    for (let i = 0; i < count; i++) {
      const at = offset + 2 + i * 12, tag = view.getUint16(at, little), type = view.getUint16(at + 2, little), n = view.getUint32(at + 4, little);
      const size = (SIZE[type] || 1) * n, start = size <= 4 ? at + 8 : view.getUint32(at + 8, little);
      need(start + size);
      tags[tag] = type === 2 ? new TextDecoder().decode(new Uint8Array(buffer, start, n)).replace(/\0+$/, '') : Array.from({ length: n }, (_, k) => read(type, start + k * (SIZE[type] || 1)));
    }
    ifds.push({ width: tags[256][0], height: tags[257][0], bits: tags[258][0], compression: tags[259]?.[0] ?? 1, samples: tags[277]?.[0] ?? 1,
      planar: tags[284]?.[0] ?? 1, predictor: tags[317]?.[0] ?? 1, tileWidth: tags[322]?.[0], tileHeight: tags[323]?.[0],
      offsets: tags[324], counts: tags[325], format: tags[339]?.[0] ?? 1 });
    offset = view.getUint32(offset + 2 + count * 12, little);
  }
  for (const ifd of ifds) {
    if (!ifd.tileWidth || !ifd.offsets) throw new Error('Not a tiled TIFF');
    if (ifd.bits !== 32 || ifd.format !== 3 || ifd.planar !== 1 || ifd.predictor !== 1 || ![1, 8, 32946].includes(ifd.compression)) throw new Error('Unexpected OPERA GeoTIFF layout');
    ifd.across = Math.ceil(ifd.width / ifd.tileWidth);
  }
  return ifds;
}

// --- Motion (optical flow) ----------------------------------------------------------
// Box sums over (2r+1)² windows, clamped at the edges, in O(n).
export function boxSum(src, w, h, r, out = new Float32Array(w * h)) {
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    const row = y * w;
    for (let x = -r; x <= r; x++) s += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = s;
      s += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  // All columns together, row by row: going down one column at a time misses
  // the processor's cache at every step, and takes several times as long.
  const sums = new Float64Array(w);
  for (let y = -r; y <= r; y++) { const row = Math.min(h - 1, Math.max(0, y)) * w; for (let x = 0; x < w; x++) sums[x] += tmp[row + x]; }
  for (let y = 0; y < h; y++) {
    const row = y * w, enter = Math.min(h - 1, y + r + 1) * w, leave = Math.max(0, y - r) * w;
    for (let x = 0; x < w; x++) { out[row + x] = sums[x]; sums[x] += tmp[enter + x] - tmp[leave + x]; }
  }
  return out;
}
// Close to a Gaussian of the given sigma (three box passes).
export function blur(src, w, h, sigma) {
  const r = Math.max(1, Math.round(Math.sqrt(4 * sigma * sigma / 3 + 1) / 2 - .5) || 1), n = (2 * r + 1) ** 2;
  let a = src;
  for (let k = 0; k < 3; k++) { a = boxSum(a, w, h, r); for (let i = 0; i < a.length; i++) a[i] /= n; }
  return a;
}
export function bilinear(src, w, h, x, y, outside = 0) {
  if (!(x >= 0 && y >= 0 && x <= w - 1 && y <= h - 1)) return outside;
  const i = Math.min(w - 2, Math.floor(x)), j = Math.min(h - 2, Math.floor(y)), tx = x - i, ty = y - j, k = j * w + i;
  return (src[k] * (1 - tx) + src[k + 1] * tx) * (1 - ty) + (src[k + w] * (1 - tx) + src[k + w + 1] * tx) * ty;
}
function halve(src, w, h) {
  const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = 2 * y * w + 2 * x; out[y * W + x] = (src[k] + src[k + 1] + src[k + w] + src[k + w + 1]) / 4; }
  return out;
}
// Composite codes → the field tracked: dBZ above 10, capped at 55 (hail
// cores would dominate), 0 for no rain or no radar.
export function trackingField(codes) {
  const out = new Float32Array(codes.length);
  for (let i = 0; i < codes.length; i++) { const d = decodeDbz(codes[i]); out[i] = d > 10 ? Math.min(d, 55) - 10 : 0; }
  return out;
}
// Dense pyramidal Lucas–Kanade: the displacement (u, v), in pixels, that
// carries `before` onto `after` (after(x) ≈ before(x − (u, v))), and its
// confidence (the smaller eigenvalue of the structure tensor).
export function opticalFlow(before, after, w, h, { levels = 4, iterations = 4, radius = 3 } = {}) {
  const P0 = [before], P1 = [after], dims = [[w, h]];
  for (let l = 1; l < levels; l++) { const [pw, ph] = dims[l - 1]; if (pw < 16 || ph < 16) break; P0.push(halve(P0[l - 1], pw, ph)); P1.push(halve(P1[l - 1], pw, ph)); dims.push([pw >> 1, ph >> 1]); }
  let u = null, v = null, weight = null;
  for (let l = P0.length - 1; l >= 0; l--) {
    const [lw, lh] = dims[l], n = lw * lh, I0 = P0[l], I1 = P1[l];
    const nu = new Float32Array(n), nv = new Float32Array(n);
    // The coarser estimate, doubled: a fine pixel's centre is at x/2 − 1/4 there.
    if (u) {
      const [uw, uh] = dims[l + 1];
      for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
        const sx = Math.min(uw - 1, Math.max(0, x / 2 - .25)), sy = Math.min(uh - 1, Math.max(0, y / 2 - .25));
        nu[y * lw + x] = 2 * bilinear(u, uw, uh, sx, sy); nv[y * lw + x] = 2 * bilinear(v, uw, uh, sx, sy);
      }
    }
    u = nu; v = nv;
    const xx = new Float32Array(n), xy = new Float32Array(n), yy = new Float32Array(n), xt = new Float32Array(n), yt = new Float32Array(n), warped = new Float32Array(n);
    for (let it = 0; it < iterations; it++) {
      for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) { const k = y * lw + x; warped[k] = bilinear(I0, lw, lh, x - u[k], y - v[k], 0); }
      for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
        const k = y * lw + x, xl = x > 0 ? k - 1 : k, xr = x < lw - 1 ? k + 1 : k, yu = y > 0 ? k - lw : k, yd = y < lh - 1 ? k + lw : k;
        // Central differences (one-sided at the edges) of the mean of both images.
        const gx = (warped[xr] - warped[xl] + I1[xr] - I1[xl]) / (2 * ((xr - xl) || 1)), gy = (warped[yd] - warped[yu] + I1[yd] - I1[yu]) / (2 * ((yd - yu) / lw || 1)), gt = I1[k] - warped[k];
        xx[k] = gx * gx; xy[k] = gx * gy; yy[k] = gy * gy; xt[k] = gx * gt; yt[k] = gy * gt;
      }
      const Sxx = boxSum(xx, lw, lh, radius), Sxy = boxSum(xy, lw, lh, radius), Syy = boxSum(yy, lw, lh, radius), Sxt = boxSum(xt, lw, lh, radius), Syt = boxSum(yt, lw, lh, radius);
      if (l === 0 && it === iterations - 1) weight = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        const a = Sxx[k], b = Sxy[k], c = Syy[k], det = a * c - b * b, tr = a + c;
        const lmin = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
        if (weight) weight[k] = lmin;
        if (lmin < 1e-3 || det <= 0) continue;
        // after − warped ≈ −∇·du, so (Σ∇∇ᵀ) du = −Σ∇(after − warped).
        let du = -(c * Sxt[k] - b * Syt[k]) / det, dv = -(a * Syt[k] - b * Sxt[k]) / det;
        const m = Math.hypot(du, dv);
        if (m > 2) { du *= 2 / m; dv *= 2 / m; }
        u[k] += du; v[k] += dv;
      }
    }
  }
  return { u, v, weight };
}
// One smooth motion field: confidence-weighted averages over ~`sigma`
// pixels, filled where there is no rain from ever wider neighbourhoods, and
// finally from the mean motion (or none).
export function smoothFlow({ u, v, weight }, w, h, sigma) {
  const n = w * h, wu = new Float32Array(n), wv = new Float32Array(n), ww = new Float32Array(n);
  let su = 0, sv = 0, sw = 0;
  for (let k = 0; k < n; k++) { const c = Math.max(0, weight[k]); ww[k] = c; wu[k] = c * u[k]; wv[k] = c * v[k]; su += wu[k]; sv += wv[k]; sw += c; }
  const U = new Float32Array(n), V = new Float32Array(n), filled = new Uint8Array(n);
  const mean = sw > 0 ? [su / sw, sv / sw] : [0, 0];
  for (const s of [sigma, sigma * 3, sigma * 9]) {
    const bu = blur(wu, w, h, s), bv = blur(wv, w, h, s), bw = blur(ww, w, h, s), floor = sw / n * 1e-3;
    for (let k = 0; k < n; k++) if (!filled[k] && bw[k] > floor && bw[k] > 0) { U[k] = bu[k] / bw[k]; V[k] = bv[k] / bw[k]; filled[k] = 1; }
  }
  for (let k = 0; k < n; k++) if (!filled[k]) { U[k] = mean[0]; V[k] = mean[1]; }
  return { u: U, v: V };
}
// The motion used for forecasts, between two tracking fields `gap` apart:
// both smoothed a little (single pixels are noise), flow over ±8-pixel
// windows, shifts beyond `maxShift` discarded (clutter, cells born or gone),
// then one field smooth over ~20 pixels. Tuned on OPERA's composite on the
// z4 grid (≈6 km pixels, 30 minutes apart): it beat persistence by ~30 % in
// critical success index at 20 dBZ, 30 and 60 minutes ahead, on both days
// tried; the unsmoothed flow gained only half as much.
export function measureMotion(before, after, w, h, { maxShift = 14 } = {}) {
  const flow = opticalFlow(blur(before, w, h, 2), blur(after, w, h, 2), w, h, { levels: 5, radius: 8 });
  for (let k = 0; k < flow.weight.length; k++) if (Math.hypot(flow.u[k], flow.v[k]) > maxShift) flow.weight[k] = 0;
  return smoothFlow(flow, w, h, 20);
}
// Backward trajectory (semi-Lagrangian): where the air now at (x, y) was
// `minutes` ago, with velocity(x, y) → [px/min, px/min]; a few steps, so
// curved motion is followed.
export function traceBack(x, y, minutes, velocity, steps = Math.max(1, Math.ceil(minutes / 10))) {
  const dt = minutes / steps;
  for (let s = 0; s < steps; s++) {
    const [vx, vy] = velocity(x, y);
    const [mx, my] = velocity(x - vx * dt / 2, y - vy * dt / 2);
    x -= mx * dt; y -= my * dt;
  }
  return [x, y];
}
// traceBack for the pixels of the tile whose top-left is global pixel
// (left, top): the displacements at a lattice of (TILE / step + 1)² points,
// x then y. The motion is smooth over far more than `step` pixels, so between
// them the displacement is interpolated (carry).
export const TRACE_STEP = 8;
export function traceLattice(left, top, minutes, velocity, step = TRACE_STEP) {
  const n = TILE / step + 1, out = new Float32Array(n * n * 2);
  for (let j = 0, o = 0; j < n; j++) for (let i = 0; i < n; i++, o += 2) {
    const [sx, sy] = traceBack(left + i * step, top + j * step, minutes, velocity);
    out[o] = sx - left - i * step; out[o + 1] = sy - top - j * step;
  }
  return out;
}
// The tile's forecast codes: each pixel's source, `pick(column, row)` giving
// the codes of the tile that many tiles right and down of this one (or null).
export function carry(lattice, pick, step = TRACE_STEP) {
  const n = TILE / step + 1, out = new Uint8Array(TILE * TILE);
  let column = NaN, row = NaN, tile = null;
  for (let py = 0; py < TILE; py++) {
    const j = Math.floor(py / step), ty = (py + .5) / step - j;
    for (let px = 0; px < TILE; px++) {
      const i = Math.floor(px / step), tx = (px + .5) / step - i, k = (j * n + i) * 2, d = k + 2 * n;
      const sx = px + .5 + (lattice[k] * (1 - tx) + lattice[k + 2] * tx) * (1 - ty) + (lattice[d] * (1 - tx) + lattice[d + 2] * tx) * ty;
      const sy = py + .5 + (lattice[k + 1] * (1 - tx) + lattice[k + 3] * tx) * (1 - ty) + (lattice[d + 1] * (1 - tx) + lattice[d + 3] * tx) * ty;
      const cx = Math.floor(sx / TILE), cy = Math.floor(sy / TILE);
      if (cx !== column || cy !== row) { column = cx; row = cy; tile = pick(cx, cy); }
      if (tile) out[py * TILE + px] = tile[Math.floor(sy - cy * TILE) * TILE + Math.floor(sx - cx * TILE)];
    }
  }
  return out;
}
// The tiles those sources can lie in: [first column, last, first row, last].
export function latticeTiles(lattice, step = TRACE_STEP) {
  const n = TILE / step + 1;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let j = 0, o = 0; j < n; j++) for (let i = 0; i < n; i++, o += 2) {
    const x = i * step + lattice[o], y = j * step + lattice[o + 1];
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return [x0, x1, y0, y1].map(v => Math.floor(v / TILE));
}

// --- Frames ---------------------------------------------------------------------------
// AHEAD: checked against 14 days of OPERA (55 cases) and DPC (17 rainy
// cases in Italy), extrapolation beat persistence on average to +90 min; at
// +120 min it no longer did over Italy.
export const STEP = 10 * 60e3, PAST = 12, AHEAD = 9, FLOW_GAP = 30 * 60e3, MATCH = 10 * 60e3;
// The time line: PAST frames before the latest composite, the latest, AHEAD
// forecast frames (2 hours back, 90 minutes ahead). Each observed frame names the DPC and OPERA times it is
// made of (null where a source has nothing within MATCH before it).
export function timeline(dpcLatest, operaAvailable) {
  const opera = [...operaAvailable].sort((a, b) => a - b), latest = Math.max(dpcLatest || 0, opera.at(-1) || 0);
  if (!latest) return [];
  const pick = t => { let best = null; for (const o of opera) if (o <= t && t - o <= MATCH) best = o; return best; };
  const frames = [];
  for (let k = PAST; k >= 0; k--) {
    const t = latest - k * STEP;
    // DPC keeps every 5 minutes: the frame's own time, or its latest if that is a little older.
    const dpc = !dpcLatest ? null : t <= dpcLatest ? t : t - dpcLatest <= MATCH ? dpcLatest : null;
    frames.push({ time: t, lead: 0, dpc, opera: pick(t) });
  }
  for (let k = 1; k <= AHEAD; k++) frames.push({ time: latest + k * STEP, lead: k * STEP / 60e3, base: latest });
  return frames;
}

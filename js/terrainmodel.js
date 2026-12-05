// Terrain tile sampling and horizon geometry shared by the background worker.
export const RAD = Math.PI / 180, EARTH = 6371008.8;
export const providers = {
  mapterhorn: { size: 512, url: (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp` },
};
// Two passes over the decoded bytes avoid a temporary Float32 elevation
// buffer per tile. The RGB encoding is an exact multiple of 1/256 metre.
export function decodeTerrainPixels(p, size = 512) {
  const h = new Uint16Array(size * size);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < h.length; i++) {
    const value = p[i * 4] * 256 + p[i * 4 + 1] + p[i * 4 + 2] / 256 - 32768;
    if (p[i * 4 + 3] && value >= -1000 && value <= 9000) { if (value < lo) lo = value; if (value > hi) hi = value; }
  }
  const scale = Math.max(1 / 256, (hi - lo) / 65534), offset = Number.isFinite(lo) ? lo : 0;
  for (let i = 0; i < h.length; i++) {
    const value = p[i * 4] * 256 + p[i * 4 + 1] + p[i * 4 + 2] / 256 - 32768;
    h[i] = p[i * 4 + 3] && value >= -1000 && value <= 9000 ? Math.round((value - offset) / scale) : 65535;
  }
  return { size, h, scale, offset, noData: 65535 };
}
export const tileXY = (lat, lon, z) => [(lon + 180) / 360 * 2 ** z, (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z];
export const spacing = (lat, z, size) => 2 * Math.PI * 6378137 * Math.cos(lat * RAD) / (size * 2 ** z);
export function destination(lat, lon, az, distance) {
  const a = distance / EARTH, p = lat * RAD, t = az * RAD;
  const q = Math.asin(Math.sin(p) * Math.cos(a) + Math.cos(p) * Math.sin(a) * Math.cos(t));
  return [q / RAD, lon + Math.atan2(Math.sin(t) * Math.sin(a) * Math.cos(p), Math.cos(a) - Math.sin(p) * Math.sin(q)) / RAD];
}
// Latitude/longitude bounds of a ring's square (local east/north, half-side
// `extent`, mapped as the meshes are). Corners lie √2·extent away and, away
// from the equator, meridians converge: a box from extent/cos(lat) misses
// tiles near the poleward corners. A smooth one-to-one map takes its extremes
// on the boundary, so sampling the perimeter is enough (chord error ≪ 1 m).
export function squareBounds(place, extent, steps = 64) {
  const [lat, lon] = place;
  let s = 90, n = -90, w = Infinity, e = -Infinity;
  for (let k = 0; k <= steps; k++) {
    const t = -extent + 2 * extent * k / steps;
    for (const [x, y] of [[t, -extent], [t, extent], [-extent, t], [extent, t]]) {
      const [a, b] = destination(lat, lon, Math.atan2(x, y) / RAD, Math.hypot(x, y));
      s = Math.min(s, a); n = Math.max(n, a); w = Math.min(w, b); e = Math.max(e, b);
    }
  }
  return { south: Math.max(-85, s), north: Math.min(85, n), west: w, east: e };
}
export function tilesFor(place, rings, radius) {
  const jobs = new Map();
  for (const [z, end] of rings) {
    const { south, north, west, east } = squareBounds(place, Math.min(end, radius));
    const [x0, y1] = tileXY(south, west, z), [x1, y0] = tileXY(north, east, z);
    // One pixel of padding for interpolation across tile boundaries.
    const pad = 1 / 256;
    for (let y = Math.max(0, Math.floor(y0 - pad)); y <= Math.min(2 ** z - 1, Math.floor(y1 + pad)); y++)
      for (let x = Math.floor(x0 - pad); x <= Math.floor(x1 + pad); x++) jobs.set(`${z}/${x}/${y}`, [z, x, y]);
    if (end >= radius) break;
  }
  return [...jobs.values()];
}
export function tileSampler(tiles, legacyEdges = false, fallback = false) {
  const height = (tile, index) => { const raw = tile.h[index]; return raw === tile.noData ? null : raw * (tile.scale ?? 1) + (tile.offset ?? 0); };
  function pixel(z, x, y, size) {
    const n = 2 ** z, tx = Math.floor(x / size), ty = Math.floor(y / size);
    const tile = tiles.get(`${z}/${((tx % n) + n) % n}/${ty}`);
    return tile ? height(tile, ((y % size + size) % size) * size + ((x % size + size) % size)) : null;
  }
  const atZoom = (lat, lon, z) => {
    const [fx, fy] = tileXY(lat, lon, z), tx = Math.floor(fx), ty = Math.floor(fy);
    const tile = tiles.get(`${z}/${((tx % 2 ** z) + 2 ** z) % 2 ** z}/${ty}`);
    if (!tile) return null;
    const s = tile.size;
    let x = fx * s - 0.5, y = fy * s - 0.5;
    let i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, values;
    if (legacyEdges) {
      x = (fx - tx) * s - 0.5; y = (fy - ty) * s - 0.5;
      i = Math.max(0, Math.min(s - 2, Math.floor(x))); j = Math.max(0, Math.min(s - 2, Math.floor(y)));
      u = Math.max(0, Math.min(1, x - i)); v = Math.max(0, Math.min(1, y - j));
      values = [j*s+i,j*s+i+1,(j+1)*s+i,(j+1)*s+i+1].map(index => height(tile,index));
    } else values = [pixel(z, i, j, s), pixel(z, i + 1, j, s), pixel(z, i, j + 1, s), pixel(z, i + 1, j + 1, s)];
    if (values.some((h) => h === null || !Number.isFinite(h))) return null;
    return (values[0] * (1 - u) + values[1] * u) * (1 - v) + (values[2] * (1 - u) + values[3] * u) * v;
  };
  const zooms = [...new Set([...tiles.keys()].map((key) => Number(key.split('/')[0])))].sort((a, b) => b - a);
  const stats = { queries: 0, fallbackSamples: 0, missingSamples: 0, fallbackZooms: {} };
  const sample = (lat, lon, z) => {
    stats.queries++;
    const value = atZoom(lat, lon, z);
    if (value !== null) return value;
    if (fallback) for (const lower of zooms) if (lower < z) {
      const height = atZoom(lat, lon, lower);
      if (height !== null) { stats.fallbackSamples++; const key = `${z}->${lower}`; stats.fallbackZooms[key] = (stats.fallbackZooms[key] ?? 0) + 1; return height; }
    }
    stats.missingSamples++; return null;
  };
  sample.stats = stats;
  return sample;
}
export async function profile({ place, sample, rings, radius = 60000, legacy = false, size = 512, step = 0.05, distanceFraction = 0.75, startDistance = 20, onProgress = () => {}, depth = false }) {
  const started = performance.now(), [lat, lon, altitude] = place, n = Math.round(360 / step);
  let ground = sample(lat, lon, rings[0][0]);
  if (ground === null) throw new Error('Observer terrain is missing');
  const pointGround = ground;
  if (legacy) for (let k = 0; k < 8; k++) for (const d of [50, 100, 150]) ground = Math.max(ground, sample(...destination(lat, lon, k * 45, d), rings[0][0]) ?? 0);
  const eye = (legacy ? Math.max(altitude ?? 0, ground) : altitude ?? pointGround) + 2;
  const alt = [], distance = [], missing = [];
  const depthWidth = Math.min(n, 1800), depthStride = Math.max(1, Math.floor(n / depthWidth));
  const depthRaster = depth ? { width: depthWidth, height: 300, lo: -5, hi: 45, columns: [] } : null;
  const distances = [];
  for (let d = legacy ? 300 : startDistance; d <= radius;) {
    const z = rings.find((r) => d < r[1])?.[0] ?? rings.at(-1)[0];
    distances.push([d, z]);
    d = legacy ? d * 1.025 : d + Math.max(2, spacing(lat, z, size) * distanceFraction);
  }
  // Include ring boundaries so a thin crest at a resolution transition is not skipped.
  if (!legacy) {
    for (const [z, d] of rings) if (d <= radius) distances.push([d, z]);
    distances.sort((a, b) => a[0] - b[0]);
  }
  for (let k = 0; k < n; k++) {
    const az = k * 360 / n; let best = -90, bestD = null, absent = 0;
    const column = depth && k % depthStride === 0 && k / depthStride < depthWidth ? new Array(300).fill(0) : null;
    let nextHeight = 0;
    for (const [d, z] of distances) {
      let h = sample(...destination(lat, lon, az, d), z);
      if (h === null) { absent++; continue; }
      if (legacy) h = Math.max(0, h);
      const a = Math.atan2(h - eye - d * d * 0.87 / (2 * EARTH), d) / RAD;
      if (a > best) {
        best = a; bestD = d;
        if (column) while (nextHeight < 300 && -5 + nextHeight / 300 * 50 <= a) column[nextHeight++] = Math.round(d);
      }
    }
    alt.push(bestD === null ? null : best); distance.push(bestD); missing.push(absent / distances.length);
    if (column) depthRaster.columns.push(column);
    if (k % 120 === 0) { onProgress(k / n); await new Promise((r) => setTimeout(r, 0)); }
  }
  return { alt, distance, missing, depthRaster, eye, pointGround, nearbyGround: ground, step: 360 / n, radius, distanceFraction, samplesPerRay: distances.length, samplingCoverage: sample.stats ? structuredClone(sample.stats) : null, computeMs: performance.now() - started };
}
// Fast resampling of decoded tiles onto a local east/north lattice: texel
// centres -extent+(i+0.5)*2*extent/size, or with `corners` the mesh vertices
// -extent+i*2*extent/(size-1). The azimuthal → Web Mercator map
// is evaluated exactly on a lattice every `block` texels and interpolated in
// between (error far below 0.01 source pixel); the DEM is then bilinear.
// Texels whose source pixels are missing use `fallback` (lower zooms).
// Returns heights relative to `eye`, NaN where no data exists.
// `out` may supply a reusable buffer (at least size² long; it is returned as a view).
// Texel positions are bilinear in 32×32 blocks of reprojected corners. A block
// whose footprint lies in one tile runs a tight loop (fillBlock); others cache
// the tile per texel (mixedBlock); edges, gaps and fallbacks go per texel.
// Small monomorphic loops matter: Safari ran the earlier single loop 15–30×
// slower than Chrome (3.6 s per build on a Mac, 2.6 s on an iPhone).
export function resampleGrid({ tiles, place, zoom, extent, size, eye, fallback = null, block = 32, corners = false, out: scratch = null }) {
  const out = scratch && scratch.length >= size * size ? scratch.subarray(0, size * size) : new Float32Array(size * size), step = extent * 2 / (corners ? size - 1 : size), start = corners ? 0 : 0.5, nb = Math.ceil(size / block), L = nb + 1;
  const tileList = [...tiles].filter(([key]) => key.startsWith(zoom + '/'));
  const P = tileList[0]?.[1].size ?? 512, n = 2 ** zoom, gx = new Float64Array(L * L), gy = new Float64Array(L * L);
  const index = new Map(tileList.map(([key, tile]) => [key.slice(key.indexOf('/') + 1), tile]));
  const lookup = (tx, ty) => index.get(`${((tx % n) + n) % n}/${ty}`) ?? null;
  for (let b = 0; b < L; b++) for (let a = 0; a < L; a++) {
    const x = -extent + (a * block + start) * step, y = -extent + (b * block + start) * step;
    const [fx, fy] = tileXY(...destination(place[0], place[1], Math.atan2(x, y) / RAD, Math.hypot(x, y)), zoom);
    gx[b * L + a] = fx * P; gy[b * L + a] = fy * P;
  }
  const pixel = (i, j) => {
    const tx = Math.floor(i / P), ty = Math.floor(j / P), tile = lookup(tx, ty);
    if (!tile) return NaN;
    const raw = tile.h[(j - ty * P) * P + (i - tx * P)];
    return raw === tile.noData ? NaN : raw * (tile.scale ?? 1) + (tile.offset ?? 0);
  };
  // Per pixel, the general path: any tile, edges, missing data, fallback.
  const general = (i, j, a, b, u, v) => {
    const k0 = b * L + a, k1 = k0 + L;
    const px = (gx[k0] * (1 - u) + gx[k0 + 1] * u) * (1 - v) + (gx[k1] * (1 - u) + gx[k1 + 1] * u) * v - 0.5;
    const py = (gy[k0] * (1 - u) + gy[k0 + 1] * u) * (1 - v) + (gy[k1] * (1 - u) + gy[k1 + 1] * u) * v - 0.5;
    const pi = Math.floor(px), pj = Math.floor(py), fu = px - pi, fv = py - pj;
    let h = (pixel(pi, pj) * (1 - fu) + pixel(pi + 1, pj) * fu) * (1 - fv) + (pixel(pi, pj + 1) * (1 - fu) + pixel(pi + 1, pj + 1) * fu) * fv;
    if (Number.isNaN(h) && fallback) {
      const x = -extent + (i + start) * step, y = -extent + (j + start) * step;
      h = fallback(...destination(place[0], place[1], Math.atan2(x, y) / RAD, Math.hypot(x, y)), zoom) ?? NaN;
    }
    return h - eye;
  };
  for (let b = 0; b < nb; b++) for (let a = 0; a < nb; a++) {
    const j0 = b * block, j1 = Math.min(size, j0 + block), i0 = a * block, i1 = Math.min(size, i0 + block), k0 = b * L + a, k1 = k0 + L;
    // Bilinear positions inside a block lie within its corners' range: if the
    // whole 2×2 footprint stays in one tile, a tight loop needs no checks.
    const xs0 = Math.min(gx[k0], gx[k0 + 1], gx[k1], gx[k1 + 1]) - 0.5, xs1 = Math.max(gx[k0], gx[k0 + 1], gx[k1], gx[k1 + 1]) - 0.5;
    const ys0 = Math.min(gy[k0], gy[k0 + 1], gy[k1], gy[k1 + 1]) - 0.5, ys1 = Math.max(gy[k0], gy[k0 + 1], gy[k1], gy[k1 + 1]) - 0.5;
    const tx = Math.floor(Math.floor(xs0) / P), ty = Math.floor(Math.floor(ys0) / P);
    const tile = tx === Math.floor((Math.floor(xs1) + 1) / P) && ty === Math.floor((Math.floor(ys1) + 1) / P) ? lookup(tx, ty) : null;
    if (tile) {
      if (fillBlock(out, size, tile.h, tile.scale ?? 1, tile.offset ?? 0, tile.noData, P, tx * P, ty * P, i0, i1, j0, j1, block, gx[k0], gx[k0 + 1], gx[k1], gx[k1 + 1], gy[k0], gy[k0 + 1], gy[k1], gy[k1 + 1], eye))
        for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (Number.isNaN(out[j * size + i])) out[j * size + i] = general(i, j, a, b, (i - i0) / block, (j - j0) / block);
    } else if (mixedBlock(out, size, lookup, P, i0, i1, j0, j1, block, gx[k0], gx[k0 + 1], gx[k1], gx[k1 + 1], gy[k0], gy[k0 + 1], gy[k1], gy[k1 + 1], eye))
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (Number.isNaN(out[j * size + i])) out[j * size + i] = general(i, j, a, b, (i - i0) / block, (j - j0) / block);
  }
  return out;
}

// One block inside one tile; returns whether any texel had missing data
// (left NaN for the general path).
function fillBlock(out, size, data, scale, offset, missing, P, ox, oy, i0, i1, j0, j1, block, g00, g01, g10, g11, h00, h01, h10, h11, eye) {
  let gaps = false;
  for (let j = j0; j < j1; j++) {
    const v = (j - j0) / block, row = j * size;
    for (let i = i0; i < i1; i++) {
      const u = (i - i0) / block;
      const px = (g00 * (1 - u) + g01 * u) * (1 - v) + (g10 * (1 - u) + g11 * u) * v - 0.5;
      const py = (h00 * (1 - u) + h01 * u) * (1 - v) + (h10 * (1 - u) + h11 * u) * v - 0.5;
      const pi = Math.floor(px), pj = Math.floor(py), fu = px - pi, fv = py - pj, k = (pj - oy) * P + (pi - ox);
      const va = data[k], vb = data[k + 1], vc = data[k + P], vd = data[k + P + 1];
      if (va === missing || vb === missing || vc === missing || vd === missing) { out[row + i] = NaN; gaps = true; }
      else out[row + i] = ((va * scale + offset) * (1 - fu) + (vb * scale + offset) * fu) * (1 - fv) + ((vc * scale + offset) * (1 - fu) + (vd * scale + offset) * fu) * fv - eye;
    }
  }
  return gaps;
}

// A block across tile edges: the tile is cached per texel; footprints that
// straddle an edge (or miss data) are left NaN for the general path.
function mixedBlock(out, size, lookup, P, i0, i1, j0, j1, block, g00, g01, g10, g11, h00, h01, h10, h11, eye) {
  let gaps = false, cx = -1e9, cy = -1e9, data = null, scale = 1, offset = 0, missing = 65535;
  for (let j = j0; j < j1; j++) {
    const v = (j - j0) / block, row = j * size;
    for (let i = i0; i < i1; i++) {
      const u = (i - i0) / block;
      const px = (g00 * (1 - u) + g01 * u) * (1 - v) + (g10 * (1 - u) + g11 * u) * v - 0.5;
      const py = (h00 * (1 - u) + h01 * u) * (1 - v) + (h10 * (1 - u) + h11 * u) * v - 0.5;
      const pi = Math.floor(px), pj = Math.floor(py), fu = px - pi, fv = py - pj, tx = Math.floor(pi / P), ty = Math.floor(pj / P), ix = pi - tx * P, iy = pj - ty * P;
      if (tx !== cx || ty !== cy) { cx = tx; cy = ty; const tile = lookup(tx, ty); data = tile ? tile.h : null; scale = tile ? tile.scale ?? 1 : 1; offset = tile ? tile.offset ?? 0 : 0; missing = tile ? tile.noData : 65535; }
      if (data === null || ix + 1 >= P || iy + 1 >= P) { out[row + i] = NaN; gaps = true; continue; }
      const k = iy * P + ix, va = data[k], vb = data[k + 1], vc = data[k + P], vd = data[k + P + 1];
      if (va === missing || vb === missing || vc === missing || vd === missing) { out[row + i] = NaN; gaps = true; }
      else out[row + i] = ((va * scale + offset) * (1 - fu) + (vb * scale + offset) * fu) * (1 - fv) + ((vc * scale + offset) * (1 - fu) + (vd * scale + offset) * fu) * fv - eye;
    }
  }
  return gaps;
}

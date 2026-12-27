// Water outlines from OpenStreetMap for the inner rings: the `water` layer
// of OpenFreeMap's OpenMapTiles vector tiles (sea, lakes, river areas,
// ponds), as an antialiased coverage grid per ring. Where it is drawn the
// shoreline follows OSM, not the DEM contour: flat land near a lake's level
// no longer turns into puddles, and lakes and rivers too small for Natural
// Earth show. Levels still come from the DEM (terrainwater.js).
import { RAD, EARTH, squareBounds, tileXY } from './terrainmodel.js';

// Rings 0–2 (1, 4, 16 km): tile zoom and coverage grid size. A z14 tile is
// ~1.7 km wide in the Alps, z11 ~14 km; the coarser zooms keep the download
// near 1 MB, with outlines still finer than the grid.
export const OSM_WATER_RINGS = [{ zoom: 14, size: 512 }, { zoom: 13, size: 1024 }, { zoom: 11, size: 1024 }];
export const OSM_WATER_TILEJSON = 'https://tiles.openfreemap.org/planet';
export const OSM_WATER_ATTRIBUTION = 'Water outlines © OpenStreetMap contributors (ODbL), OpenMapTiles, via OpenFreeMap';

// --- Minimal Mapbox Vector Tile reader: one layer's polygons or lines ---------
const utf8 = new TextDecoder();
function varint(r) {
  let value = 0, scale = 1, byte;
  do { byte = r.b[r.p++]; value += (byte & 127) * scale; scale *= 128; } while (byte & 128);
  return value;
}
function skip(r, wire) {
  if (wire === 0) varint(r); else if (wire === 1) r.p += 8; else if (wire === 2) { const n = varint(r); r.p += n; } else if (wire === 5) r.p += 4;
  else throw new Error('Unreadable map tile');
}
function value(r, end) {
  let v = null;
  while (r.p < end) {
    const tag = varint(r), field = tag >> 3;
    if (field === 1) { const n = varint(r); v = utf8.decode(r.b.subarray(r.p, r.p + n)); r.p += n; }
    else if (field === 2) { v = new DataView(r.b.buffer, r.b.byteOffset + r.p, 4).getFloat32(0, true); r.p += 4; }
    else if (field === 3) { v = new DataView(r.b.buffer, r.b.byteOffset + r.p, 8).getFloat64(0, true); r.p += 8; }
    else if (field === 4 || field === 5) v = varint(r);
    else if (field === 6) { const n = varint(r); v = n % 2 ? -(n + 1) / 2 : n / 2; }
    else if (field === 7) v = !!varint(r);
    else skip(r, tag & 7);
  }
  return v;
}
function packed(r) { const n = varint(r), end = r.p + n, out = []; while (r.p < end) out.push(varint(r)); return out; }
// Polygon rings (closed implicitly) from geometry commands, in tile units.
// Lines (open) alike, with at least `least` numbers.
function rings(commands, least = 6) {
  const out = []; let x = 0, y = 0, ring = null;
  for (let i = 0; i < commands.length;) {
    const command = commands[i] & 7, count = commands[i++] >> 3;
    if (command === 7) { ring = null; continue; }
    for (let k = 0; k < count; k++) {
      const dx = commands[i++], dy = commands[i++];
      x += dx % 2 ? -(dx + 1) / 2 : dx / 2; y += dy % 2 ? -(dy + 1) / 2 : dy / 2;
      if (command === 1) { ring = [x, y]; out.push(ring); } else if (ring) ring.push(x, y);
    }
  }
  return out.filter(r => r.length >= least);
}
// Water areas drawn as water: not in tunnels (culverts), not intermittent
// (dry riverbeds most of the year).
const shown = p => p.brunnel !== 'tunnel' && !(p.intermittent === 1 || p.intermittent === true);
// { extent, features: [{ props, rings: [[x0, y0, x1, y1, …], …] }] }; y down.
export const decodeWater = buffer => decodeLayer(buffer, 'water', shown);
// The features of a layer that `keep(props)`; kind: 3 polygons, 2 lines.
export function decodeLayer(buffer, layer, keep, kind = 3) {
  const r = { b: buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer), p: 0 };
  while (r.p < r.b.length) {
    const tag = varint(r);
    if (tag >> 3 !== 3 || (tag & 7) !== 2) { skip(r, tag & 7); continue; }
    const size = varint(r), end = r.p + size; let name = '', extent = 4096; const features = [], keys = [], values = [];
    while (r.p < end) {
      const t = varint(r), field = t >> 3;
      if (field === 1) { const n = varint(r); name = utf8.decode(r.b.subarray(r.p, r.p + n)); r.p += n; }
      else if (field === 2) { const n = varint(r); features.push([r.p, r.p + n]); r.p += n; }
      else if (field === 3) { const n = varint(r); keys.push(utf8.decode(r.b.subarray(r.p, r.p + n))); r.p += n; }
      else if (field === 4) { const n = varint(r); values.push(value(r, r.p + n)); }
      else if (field === 5) extent = varint(r);
      else skip(r, t & 7);
    }
    r.p = end;
    if (name !== layer) continue;
    const out = [];
    for (const [start, stop] of features) {
      const f = { b: r.b, p: start }; let type = 0, tags = [], geometry = [];
      while (f.p < stop) {
        const t = varint(f), field = t >> 3;
        if (field === 2) tags = packed(f); else if (field === 3) type = varint(f); else if (field === 4) geometry = packed(f); else skip(f, t & 7);
      }
      if (type !== kind) continue;
      const props = {};
      for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = values[tags[i + 1]];
      if (!keep(props)) continue;
      const geom = rings(geometry, kind === 2 ? 4 : 6);
      if (geom.length) out.push({ props, rings: geom });
    }
    return { extent, features: out };
  }
  return { extent: 4096, features: [] };
}

// Local east/north metres of a point around `place`: the inverse of
// terrainmodel.js destination() (azimuthal equidistant, as the meshes).
export function localXY(place, lat, lon) {
  const p1 = place[0] * RAD, p2 = lat * RAD, dl = (lon - place[1]) * RAD;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const d = 2 * Math.asin(Math.min(1, Math.sqrt(h))) * EARTH, az = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl));
  return [d * Math.sin(az), d * Math.cos(az)];
}
// A ring clipped to the tile's own square (0..extent): neighbouring tiles
// then abut without overlapping in their buffers. Sutherland–Hodgman per
// ring keeps each ring's winding, so holes still cancel.
function clipRing(ring, extent) {
  let pts = ring;
  for (const [axis, bound, keep] of [[0, 0, 1], [0, extent, -1], [1, 0, 1], [1, extent, -1]]) {
    const out = [], n = pts.length / 2;
    if (!n) break;
    for (let i = 0; i < n; i++) {
      const ax = pts[i * 2], ay = pts[i * 2 + 1], j = (i + 1) % n, bx = pts[j * 2], by = pts[j * 2 + 1];
      const a = (axis ? ay : ax) - bound, b = (axis ? by : bx) - bound, ina = a * keep >= 0, inb = b * keep >= 0;
      if (ina) out.push(ax, ay);
      if (ina !== inb) { const t = a / (a - b); out.push(ax + (bx - ax) * t, ay + (by - ay) * t); }
    }
    pts = out;
  }
  return pts.length >= 6 ? pts : null;
}
const SUBROWS = 4;
// Adds one tile's water to `coverage` (Float32, size², rows from the south,
// texel i covering [−extent + i·cell, −extent + (i+1)·cell]): the nonzero
// winding area, exact along each of SUBROWS sample lines per texel row.
export function rasterizeWaterTile(coverage, { place, extent, size }, { z, x, y }, tile) {
  const cell = 2 * extent / size, n = 2 ** z, edges = [];
  const toGrid = (px, py) => {
    const lon = (x + px / tile.extent) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + py / tile.extent) / n))) / RAD;
    const [ex, ny] = localXY(place, lat, lon);
    return [(ex + extent) / cell, (ny + extent) / cell];
  };
  for (const f of tile.features) for (const raw of f.rings) {
    const ring = clipRing(raw, tile.extent);
    if (!ring) continue;
    const m = ring.length / 2, g = new Float64Array(ring.length);
    for (let i = 0; i < m; i++) { const [u, v] = toGrid(ring[i * 2], ring[i * 2 + 1]); g[i * 2] = u; g[i * 2 + 1] = v; }
    for (let i = 0; i < m; i++) { const j = (i + 1) % m; if (g[i * 2 + 1] !== g[j * 2 + 1]) edges.push(g[i * 2], g[i * 2 + 1], g[j * 2], g[j * 2 + 1]); }
  }
  if (!edges.length) return;
  // Crossings per sample line: x and winding direction.
  let top = -Infinity, bottom = Infinity;
  for (let e = 0; e < edges.length; e += 4) { bottom = Math.min(bottom, edges[e + 1], edges[e + 3]); top = Math.max(top, edges[e + 1], edges[e + 3]); }
  const s0 = Math.max(0, Math.ceil(bottom * SUBROWS - 0.5)), s1 = Math.min(size * SUBROWS - 1, Math.floor(top * SUBROWS - 0.5));
  if (s1 < s0) return;
  const lines = Array.from({ length: s1 - s0 + 1 }, () => []);
  for (let e = 0; e < edges.length; e += 4) {
    const x0 = edges[e], y0 = edges[e + 1], x1 = edges[e + 2], y1 = edges[e + 3], dir = y1 > y0 ? 1 : -1;
    const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
    // Half-open in y: a vertex on a sample line counts once.
    for (let s = Math.max(s0, Math.ceil(lo * SUBROWS - 0.5)); s <= s1; s++) {
      const v = (s + 0.5) / SUBROWS;
      if (v >= hi) break;
      if (v < lo) continue;
      lines[s - s0].push(x0 + (x1 - x0) * (v - y0) / (y1 - y0), dir);
    }
  }
  const w = 1 / SUBROWS;
  for (let s = s0; s <= s1; s++) {
    const list = lines[s - s0];
    if (list.length < 4) continue;
    const order = Array.from({ length: list.length / 2 }, (_, k) => k).sort((a, b) => list[a * 2] - list[b * 2]);
    const row = Math.floor(s / SUBROWS) * size;
    let wind = 0, start = 0;
    for (const k of order) {
      const cx = list[k * 2], before = wind;
      wind += list[k * 2 + 1];
      if (!before && wind) start = cx;
      else if (before && !wind) {
        // Span [start, cx] in texel units, clipped to the grid.
        const a = Math.max(0, start), b = Math.min(size, cx);
        if (b <= a) continue;
        const ia = Math.floor(a), ib = Math.min(size - 1, Math.floor(b));
        if (ia === ib) { coverage[row + ia] += (b - a) * w; continue; }
        coverage[row + ia] += (ia + 1 - a) * w;
        for (let i = ia + 1; i < ib; i++) coverage[row + i] += w;
        if (ib < size) coverage[row + ib] += (b - ib) * w;
      }
    }
  }
}
// The tiles (z, x, y) covering a ring's square.
export function osmWaterTiles(place, extent, z) {
  const b = squareBounds(place, extent), n = 2 ** z;
  const [x0, y0] = tileXY(b.north, b.west, z), [x1, y1] = tileXY(b.south, b.east, z), out = [];
  for (let ty = Math.max(0, Math.floor(y0)); ty <= Math.min(n - 1, Math.floor(y1)); ty++)
    for (let tx = Math.floor(x0); tx <= Math.floor(x1); tx++) out.push({ z, x: ((tx % n) + n) % n, y: ty, ux: tx });
  return out;
}
// The tile URL template ({z}/{x}/{y}) of the current OpenFreeMap snapshot.
export async function osmWaterTemplate(fetchImpl = fetch) {
  const response = await fetchImpl(OSM_WATER_TILEJSON);
  if (!response.ok) throw new Error(`Map tiles HTTP ${response.status}`);
  const template = (await response.json())?.tiles?.[0];
  if (typeof template !== 'string' || !template.includes('{z}')) throw new Error('Map tiles: no tile URL');
  return template;
}
// Coverage grids for the rings in OSM_WATER_RINGS whose extents are given
// (null for a ring whose tiles could not all be read: it keeps the DEM
// contour). fetchTile(url) → Response. onTile({ ring, z, ux, y }, buffer): each
// tile read, for what else it holds.
export async function loadOsmWater(place, extents, { template, fetchTile, concurrency = 6, progress = () => {}, onTile = () => {} }) {
  const plans = OSM_WATER_RINGS.slice(0, extents.length).map((r, k) => ({ ...r, extent: extents[k], tiles: osmWaterTiles(place, extents[k], r.zoom) }));
  const jobs = plans.flatMap((p, k) => p.tiles.map(t => ({ ...t, ring: k }))), total = jobs.length, decoded = new Map(), failed = new Set();
  let done = 0, bytes = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
    while (jobs.length) {
      const job = jobs.shift(), url = template.replace('{z}', job.z).replace('{x}', job.x).replace('{y}', job.y);
      try {
        const response = await fetchTile(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = await response.arrayBuffer(); bytes += buffer.byteLength;
        decoded.set(`${job.ring}/${job.z}/${job.ux}/${job.y}`, decodeWater(buffer));
        onTile(job, buffer);
      } catch { failed.add(job.ring); }
      progress(`Loading water outlines… ${++done}/${total}`);
    }
  }));
  const grids = plans.map((p, k) => {
    if (failed.has(k)) return null;
    const sum = new Float32Array(p.size * p.size);
    for (const t of p.tiles) rasterizeWaterTile(sum, { place, extent: p.extent, size: p.size }, { z: t.z, x: t.ux, y: t.y }, decoded.get(`${k}/${t.z}/${t.ux}/${t.y}`));
    const coverage = new Uint8Array(sum.length);
    for (let i = 0; i < sum.length; i++) coverage[i] = Math.round(Math.min(1, Math.max(0, sum[i])) * 255);
    return { size: p.size, extent: p.extent, coverage };
  });
  return { grids, metrics: { tiles: total, bytes, failedRings: [...failed] } };
}

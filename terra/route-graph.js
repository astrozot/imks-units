// Routing on the device, from the same OpenMapTiles vector tiles as the map
// (the z14 `transportation` layer), so saved areas route with no connection.
// Pure functions: used by route-worker.js and by the Node tests.
export const ROUTE_ZOOM = 14;
const EXTENT = 4096, WORLD = 2 ** ROUTE_ZOOM * EXTENT, EARTH = 40075016.686;
const RAD = Math.PI / 180;

// --- Minimal Mapbox Vector Tile reader: one layer (the transportation layer here) ---
const utf8 = new TextDecoder();
function varint(r) {
  let value = 0, scale = 1, byte;
  do { byte = r.b[r.p++]; value += (byte & 127) * scale; scale *= 128; } while (byte & 128);
  return value;
}
function int64(r) {
  let value = 0n, shift = 0n, byte;
  do { byte = r.b[r.p++]; value |= BigInt(byte & 127) << shift; shift += 7n; } while (byte & 128);
  return Number(BigInt.asIntN(64, value));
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
    else if (field === 4) v = int64(r);
    else if (field === 5) v = varint(r);
    else if (field === 6) { const n = varint(r); v = n % 2 ? -(n + 1) / 2 : n / 2; }
    else if (field === 7) v = !!varint(r);
    else skip(r, tag & 7);
  }
  return v;
}
function packed(r) { const n = varint(r), end = r.p + n, out = []; while (r.p < end) out.push(varint(r)); return out; }
function lines(commands) {
  const out = []; let x = 0, y = 0, line = null;
  for (let i = 0; i < commands.length;) {
    const command = commands[i] & 7, count = commands[i++] >> 3;
    if (command === 7) continue;
    for (let k = 0; k < count; k++) {
      const dx = commands[i++], dy = commands[i++];
      x += dx % 2 ? -(dx + 1) / 2 : dx / 2; y += dy % 2 ? -(dy + 1) / 2 : dy / 2;
      if (command === 1) { line = [x, y]; out.push(line); } else if (line) line.push(x, y);
    }
  }
  return out.filter(l => l.length >= 4);
}
// A vector tile's bytes. (Tiles normally arrive decompressed; be safe with
// gzip-stored ones.)
export async function tileBytes(response) {
  const data = new Uint8Array(await response.arrayBuffer());
  if (data[0] === 0x1f && data[1] === 0x8b && typeof DecompressionStream === 'function') return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return data;
}
export const decodeTransportation = buffer => decodeLayer(buffer, 'transportation', 2);
// The features of one layer and geometry type (2 lines, 3 polygons: `lines`
// are their rings). Returns { extent, ways: [{ props, lines: [[x0, y0, x1, y1, …], …] }] }.
export function decodeLayer(buffer, layer, geometryType) {
  const r = { b: buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer), p: 0 };
  while (r.p < r.b.length) {
    const tag = varint(r);
    if (tag >> 3 !== 3 || (tag & 7) !== 2) { skip(r, tag & 7); continue; }
    const size = varint(r), end = r.p + size; let name = '', extent = EXTENT; const features = [], keys = [], values = [];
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
    const ways = [];
    for (const [start, stop] of features) {
      const f = { b: r.b, p: start }; let type = 0, tags = [], geometry = [];
      while (f.p < stop) {
        const t = varint(f), field = t >> 3;
        if (field === 2) tags = packed(f); else if (field === 3) type = varint(f); else if (field === 4) geometry = packed(f); else skip(f, t & 7);
      }
      if (type !== geometryType) continue;
      const props = {};
      for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = values[tags[i + 1]];
      const geom = lines(geometry);
      if (geom.length) ways.push({ props, lines: geom });
    }
    return { extent, ways };
  }
  return { extent: EXTENT, ways: [] };
}

// --- Travel modes ------------------------------------------------------------------
// Cost per metre relative to the best way (walking and cycling), or seconds per
// metre (driving). Infinity forbids a direction.
export const MODES = ['hike', 'bike', 'car'];
const CAR_KMH = { motorway: 110, trunk: 90, primary: 70, secondary: 60, tertiary: 50, minor: 35, service: 15, track: 8 };
const yes = v => ['yes', 'designated', 'permissive', 'official', 'destination'].includes(v);
export function carSpeed(p) { return (CAR_KMH[p.class] || 30) / 3.6; }
// Private ways (OpenMapTiles access=no) are strongly avoided but not cut out:
// the map tiles cannot say who may pass, and the start or end may lie on one.
const PRIVATE = 8;
function factor(p, mode) {
  const f = baseFactor(p, mode);
  const allowed = mode === 'hike' ? yes(p.foot) : mode === 'bike' ? yes(p.bicycle) : false;
  return p.access === 'no' && !allowed ? f * PRIVATE : f;
}
function baseFactor(p, mode) {
  const cls = p.class, sub = p.subclass;
  if (!cls || /_construction$|^(rail|transit|ferry|raceway|bus_guideway|busway|aerialway|pier)$/.test(cls)) return Infinity;
  if (mode === 'hike') {
    if (p.foot === 'no') return Infinity;
    if (cls === 'path') return sub === 'cycleway' ? (yes(p.foot) ? 1 : 1.5) : sub === 'steps' ? 1.15 : ['corridor', 'platform'].includes(sub) ? 1.2 : 1;
    return { track: 1.05, service: 1.3, minor: 1.3, tertiary: 1.7, secondary: 2.3, primary: 3.5, trunk: yes(p.foot) ? 3.5 : 8 }[cls] ?? Infinity;
  }
  if (mode === 'bike') {
    if (p.bicycle === 'no') return Infinity;
    if (cls === 'path') {
      if (sub === 'cycleway' || yes(p.bicycle)) return sub === 'cycleway' || p.bicycle === 'designated' ? 1 : 1.5;
      if (sub === 'steps') return 15;
      if (Number(p.mtb_scale) >= 2) return 5;
      return ['footway', 'pedestrian', 'corridor', 'platform'].includes(sub) ? 2.5 : sub === 'bridleway' ? 3 : 2.2;
    }
    if (cls === 'track') return p.surface === 'paved' ? 1.2 : 1.5;
    return { service: 1.3, minor: 1.15, tertiary: 1.25, secondary: 1.5, primary: 2.2, trunk: 5 }[cls] ?? Infinity;
  }
  if (!(cls in CAR_KMH)) return Infinity;
  return 1 / carSpeed(p);
}
// Factors for travelling along / against the drawn direction.
export function wayCost(p, mode) {
  const f = factor(p, mode);
  if (mode === 'hike' || !Number.isFinite(f)) return [f, f];
  const oneway = Number(p.oneway) || 0;
  return [oneway === -1 ? Infinity : f, oneway === 1 ? Infinity : f];
}
const MIN_FACTOR = { hike: 1, bike: 1, car: 1 / (CAR_KMH.motorway / 3.6) };

// --- Geometry helpers ------------------------------------------------------------
export const toGlobal = ([lon, lat]) => [(lon + 180) / 360 * WORLD, (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * WORLD];
export const toLonLat = (x, y) => [x / WORLD * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD))) / RAD];
export const metresPerUnit = y => EARTH / WORLD * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD))));
export function tileRange(bounds) {
  // bounds: [west, south, east, north] → inclusive z14 tile ranges.
  const n = 2 ** ROUTE_ZOOM, [x0, y1] = toGlobal([bounds[0], bounds[1]]), [x1, y0] = toGlobal([bounds[2], bounds[3]]);
  const clamp = v => Math.max(0, Math.min(n - 1, Math.floor(v / EXTENT)));
  return { x0: clamp(x0), x1: clamp(x1), y0: clamp(y0), y1: clamp(y1) };
}
// Tiles around a leg: its bounding box grown by `margin` (fraction of the
// leg's length, at least `minimum` metres).
export function legTiles(a, b, margin = .3, minimum = 1500) {
  const lat = (a[1] + b[1]) / 2, mLat = 111320, mLon = 111320 * Math.cos(lat * RAD);
  const length = Math.hypot((a[0] - b[0]) * mLon, (a[1] - b[1]) * mLat), pad = Math.max(minimum, length * margin);
  const range = tileRange([Math.min(a[0], b[0]) - pad / mLon, Math.min(a[1], b[1]) - pad / mLat, Math.max(a[0], b[0]) + pad / mLon, Math.max(a[1], b[1]) + pad / mLat]);
  const tiles = [];
  for (let x = range.x0; x <= range.x1; x++) for (let y = range.y0; y <= range.y1; y++) tiles.push({ z: ROUTE_ZOOM, x, y });
  return tiles;
}
export function tileBounds({ z, x, y }) {
  const n = 2 ** z, lat = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) / RAD;
  return [x / n * 360 - 180, lat(y + 1), (x + 1) / n * 360 - 180, lat(y)];
}

// Liang–Barsky: the part of segment p→q inside [0, E]², as [t0, t1] or null.
function clipSegment(px, py, qx, qy, E) {
  let t0 = 0, t1 = 1; const dx = qx - px, dy = qy - py;
  for (const [p, q] of [[-dx, px], [dx, E - px], [-dy, py], [dy, E - py]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return t0 < t1 ? [t0, t1] : null;
}

// --- The graph ---------------------------------------------------------------------
// Tiles are clipped exactly at their edges. Vertices inside a tile have integer
// global coordinates shared by neighbouring tiles; crossings of a tile edge are
// joined to the matching crossing of the next tile within a small tolerance.
// `avoid`: places [lon, lat] not to pass: ways are cut within AVOID_METRES.
export const AVOID_METRES = 25;
// The part of segment a→b inside a circle, as [t0, t1] within 0…1, or null.
function insideCircle(ax, ay, bx, by, { x, y, r }) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; if (!l2) return null;
  const t = ((x - ax) * dx + (y - ay) * dy) / l2, off2 = (ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2;
  if (off2 >= r * r) return null;
  const half = Math.sqrt((r * r - off2) / l2), t0 = Math.max(0, t - half), t1 = Math.min(1, t + half);
  return t0 < t1 ? [t0, t1] : null;
}
const BORDER_TOLERANCE = 6, SNAP_GAP = 4, CELL = 128;
export function buildGraph(tiles, mode, avoid = []) {
  const circles = avoid.map(p => { const [x, y] = toGlobal(p); return { x, y, r: AVOID_METRES / metresPerUnit(y) }; });
  const xs = [], ys = [], border = [], ways = [], costs = [];
  const segA = [], segB = [], segWay = [];
  const nodeOf = new Map(), borderCells = new Map();
  // Edge crossings join only crossings of the same kind of way.
  const tags = [];
  const node = (x, y, onBorder, tag) => {
    if (!onBorder) {
      const key = x * WORLD + y; let id = nodeOf.get(key);
      if (id === undefined) { id = xs.length; xs.push(x); ys.push(y); border.push(false); nodeOf.set(key, id); }
      return id;
    }
    const cx = Math.floor(x / 8), cy = Math.floor(y / 8);
    let best = -1, bestD = BORDER_TOLERANCE;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const id of borderCells.get((cx + i) * 1e8 + cy + j) || []) {
      if (tags[id] !== tag) continue;
      const d = Math.hypot(xs[id] - x, ys[id] - y); if (d <= bestD) { best = id; bestD = d; }
    }
    if (best >= 0) return best;
    const id = xs.length; xs.push(x); ys.push(y); border.push(true); tags[id] = tag;
    const key = cx * 1e8 + cy; (borderCells.get(key) || borderCells.set(key, []).get(key)).push(id);
    return id;
  };
  const segment = (a, b, w, from = 0) => {
    for (let i = from; i < circles.length; i++) {
      const cut = insideCircle(xs[a], ys[a], xs[b], ys[b], circles[i]); if (!cut) continue;
      // The two ends left are new dead ends (as on a border: never joined to a way nearby).
      const end = t => { xs.push(xs[a] + (xs[b] - xs[a]) * t); ys.push(ys[a] + (ys[b] - ys[a]) * t); border.push(true); return xs.length - 1; };
      if (cut[0] > 0) segment(a, end(cut[0]), w, i + 1);
      if (cut[1] < 1) segment(end(cut[1]), b, w, i + 1);
      return;
    }
    segA.push(a); segB.push(b); segWay.push(w);
  };
  for (const tile of tiles) {
    const data = tile.data; if (!data?.ways?.length) continue;
    const E = data.extent || EXTENT, scale = EXTENT / E, ox = tile.x * EXTENT, oy = tile.y * EXTENT;
    for (const way of data.ways) {
      const cost = wayCost(way.props, mode);
      if (!Number.isFinite(cost[0]) && !Number.isFinite(cost[1])) continue;
      const w = ways.length; ways.push(way.props); costs.push(cost);
      const p = way.props, tag = `${p.class}|${p.subclass}|${p.brunnel}|${p.layer}|${p.oneway}`;
      for (const line of way.lines) {
        let last = -1;
        for (let i = 0; i + 3 < line.length; i += 2) {
          const px = line[i], py = line[i + 1], qx = line[i + 2], qy = line[i + 3];
          const clip = clipSegment(px, py, qx, qy, E); if (!clip) { last = -1; continue; }
          const [t0, t1] = clip;
          const ax = ox + (px + (qx - px) * t0) * scale, ay = oy + (py + (qy - py) * t0) * scale;
          const bx = ox + (px + (qx - px) * t1) * scale, by = oy + (py + (qy - py) * t1) * scale;
          const a = t0 === 0 && last >= 0 ? last : node(ax, ay, t0 > 0 || !Number.isInteger(ax) || !Number.isInteger(ay), tag);
          const b = node(bx, by, t1 < 1 || !Number.isInteger(bx) || !Number.isInteger(by), tag);
          if (a !== b) segment(a, b, w);
          last = t1 === 1 ? b : -1;
        }
      }
    }
  }
  // Segment grid, for joining near-misses and snapping waypoints.
  const grid = new Map();
  for (let s = 0; s < segA.length; s++) {
    const a = segA[s], b = segB[s];
    const cx0 = Math.floor(Math.min(xs[a], xs[b]) / CELL), cx1 = Math.floor(Math.max(xs[a], xs[b]) / CELL);
    const cy0 = Math.floor(Math.min(ys[a], ys[b]) / CELL), cy1 = Math.floor(Math.max(ys[a], ys[b]) / CELL);
    for (let i = cx0; i <= cx1; i++) for (let j = cy0; j <= cy1; j++) { const key = i * 1e7 + j; (grid.get(key) || grid.set(key, []).get(key)).push(s); }
  }
  const graph = { mode, xs, ys, border, ways, costs, segA, segB, segWay, grid, extra: [] };
  // A way ending a hair away from another (its junction vertex simplified out
  // of the tile) still connects.
  const degree = new Uint32Array(xs.length);
  for (let s = 0; s < segA.length; s++) { degree[segA[s]]++; degree[segB[s]]++; }
  for (let n = 0; n < xs.length; n++) {
    if (degree[n] !== 1 || border[n]) continue;
    const hit = nearestSegment(graph, xs[n], ys[n], SNAP_GAP, s => segA[s] !== n && segB[s] !== n);
    if (hit) attach(graph, n, hit);
  }
  // Connected pieces (ignoring direction), so waypoints snap to the network
  // rather than to an isolated stub.
  const parent = Int32Array.from({ length: xs.length }, (_, i) => i);
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let s = 0; s < segA.length; s++) parent[find(segA[s])] = find(segB[s]);
  for (const e of graph.extra) parent[find(e[0])] = find(e[1]);
  graph.piece = new Int32Array(xs.length); graph.pieceSize = new Map();
  for (let i = 0; i < xs.length; i++) { const r = find(i); graph.piece[i] = r; graph.pieceSize.set(r, (graph.pieceSize.get(r) || 0) + 1); }
  return graph;
}
function nearestSegment(g, x, y, radius, accept = () => true) {
  let best = null;
  const cx0 = Math.floor((x - radius) / CELL), cx1 = Math.floor((x + radius) / CELL), cy0 = Math.floor((y - radius) / CELL), cy1 = Math.floor((y + radius) / CELL);
  const seen = new Set();
  for (let i = cx0; i <= cx1; i++) for (let j = cy0; j <= cy1; j++) for (const s of g.grid.get(i * 1e7 + j) || []) {
    if (seen.has(s)) continue; seen.add(s);
    if (!accept(s)) continue;
    const a = g.segA[s], b = g.segB[s], dx = g.xs[b] - g.xs[a], dy = g.ys[b] - g.ys[a], l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - g.xs[a]) * dx + (y - g.ys[a]) * dy) / l2)) : 0;
    const px = g.xs[a] + dx * t, py = g.ys[a] + dy * t, d = Math.hypot(px - x, py - y);
    if (d <= radius && (!best || d < best.d)) best = { s, t, x: px, y: py, d };
  }
  return best;
}
// Connect node n to the point `hit` on a segment: edges to both segment ends,
// following the segment's directions.
function attach(g, n, hit, length = null) {
  const a = g.segA[hit.s], b = g.segB[hit.s], w = g.segWay[hit.s], [fwd, back] = g.costs[w];
  const mpu = metresPerUnit(hit.y), gap = (length ?? Math.hypot(g.xs[n] - hit.x, g.ys[n] - hit.y)) * mpu;
  const toA = Math.hypot(hit.x - g.xs[a], hit.y - g.ys[a]) * mpu, toB = Math.hypot(hit.x - g.xs[b], hit.y - g.ys[b]) * mpu;
  // A→n→B travels "forwards" along the segment.
  if (Number.isFinite(fwd)) { g.extra.push([a, n, toA + gap, w, fwd, hit, 0]); g.extra.push([n, b, toB + gap, w, fwd, hit, 1]); }
  if (Number.isFinite(back)) { g.extra.push([b, n, toB + gap, w, back, hit, 1]); g.extra.push([n, a, toA + gap, w, back, hit, 0]); }
}

// Compressed adjacency, built once all edges are known.
export function adjacency(g) {
  const n = g.xs.length, count = new Uint32Array(n + 1), edges = [];
  for (let s = 0; s < g.segA.length; s++) {
    const a = g.segA[s], b = g.segB[s], w = g.segWay[s], [fwd, back] = g.costs[w];
    const length = Math.hypot(g.xs[b] - g.xs[a], g.ys[b] - g.ys[a]) * metresPerUnit((g.ys[a] + g.ys[b]) / 2);
    if (Number.isFinite(fwd)) edges.push([a, b, length, w, fwd, null]);
    if (Number.isFinite(back)) edges.push([b, a, length, w, back, null]);
  }
  for (const e of g.extra) edges.push(e);
  for (const e of edges) count[e[0] + 1]++;
  for (let i = 0; i < n; i++) count[i + 1] += count[i];
  const fill = count.slice(0, n), to = new Int32Array(edges.length), len = new Float64Array(edges.length), cost = new Float64Array(edges.length), way = new Int32Array(edges.length);
  for (const e of edges) { const k = fill[e[0]]++; to[k] = e[1]; len[k] = e[2]; way[k] = e[3]; cost[k] = e[2] * e[4]; }
  return { start: count, to, len, cost, way };
}
class Heap {
  constructor() { this.keys = []; this.items = []; }
  get size() { return this.items.length; }
  push(item, key) {
    const k = this.keys, it = this.items; let i = it.length; k.push(key); it.push(item);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; it[i] = it[p]; i = p; }
    k[i] = key; it[i] = item;
  }
  pop() {
    const k = this.keys, it = this.items, top = it[0], lastK = k.pop(), lastI = it.pop(), n = it.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lastK) break; k[i] = k[c]; it[i] = it[c]; i = c; }
      k[i] = lastK; it[i] = lastI;
    }
    return top;
  }
}

// A new node where a place snaps to the nearest way within `metres`, or null.
export function snapTo(g, place, metres) {
  const [x, y] = toGlobal(place), hit = nearestSegment(g, x, y, metres / metresPerUnit(y));
  if (!hit) return null;
  const id = g.xs.length; g.xs.push(hit.x); g.ys.push(hit.y); g.border.push(false);
  attach(g, id, hit, 0);
  return { id, hit };
}
// The cheapest ways from node s: to `goal` (guided by the estimate h), or to
// everything within `limit` of cost. `prev` and `before`: the edge and the node
// each node is reached by.
export function explore(g, adj, s, { goal = -1, h = () => 0, limit = Infinity } = {}) {
  const n = g.xs.length, dist = new Float64Array(n).fill(Infinity), length = new Float64Array(n), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n), before = new Int32Array(n).fill(-1);
  const heap = new Heap(); dist[s] = 0; heap.push(s, h(s));
  while (heap.size) {
    const u = heap.pop(); if (done[u]) continue; done[u] = 1;
    if (u === goal) break;
    for (let k = adj.start[u]; k < adj.start[u + 1]; k++) {
      const v = adj.to[k], d = dist[u] + adj.cost[k];
      if (d < dist[v] && d <= limit) { dist[v] = d; length[v] = length[u] + adj.len[k]; prev[v] = k; before[v] = u; heap.push(v, d + h(v)); }
    }
  }
  return { dist, length, prev, before, done };
}
// The path from node s to t found by explore(), as route() returns it.
export function tracePath(g, adj, prev, s, t) {
  const n = g.xs.length, path = [], props = [];
  let length = 0, seconds = 0;
  const from = new Int32Array(adj.to.length);
  for (let u = 0; u < n; u++) for (let k = adj.start[u]; k < adj.start[u + 1]; k++) from[k] = u;
  for (let v = t; v !== s;) {
    const k = prev[v]; path.push(v); props.push(adj.way[k]);
    length += adj.len[k]; if (g.mode === 'car') seconds += adj.len[k] / carSpeed(g.ways[adj.way[k]]);
    v = from[k];
  }
  path.push(s); path.reverse(); props.reverse();
  // brunnel[i] marks a bridge or tunnel between coords[i] and coords[i + 1].
  const coords = [], brunnel = [];
  for (let i = 0; i < path.length; i++) {
    const c = toLonLat(g.xs[path[i]], g.ys[path[i]]), last = coords.at(-1);
    if (last && c[0] === last[0] && c[1] === last[1]) continue;
    if (last) brunnel.push(['bridge', 'tunnel'].includes(g.ways[props[i - 1]]?.brunnel) ? 1 : 0);
    coords.push(c);
  }
  return { coords, brunnel, length, seconds: g.mode === 'car' ? seconds : null };
}

export class RouteError extends Error { constructor(code, message) { super(message); this.code = code; } }
// Route from a to b ([lon, lat]) on graph g. Waypoints snap to the nearest
// usable way within `snapMetres`.
export function route(g, a, b, { snapMetres = 300 } = {}) {
  // Prefer a way in a sizeable piece of network, and the end in the start's piece.
  const largest = Math.max(0, ...g.pieceSize.values()), big = s => g.pieceSize.get(g.piece[g.segA[s]]) >= Math.min(40, largest);
  let startPiece = -1;
  const ends = [a, b].map((p, i) => {
    const [x, y] = toGlobal(p), r = snapMetres / metresPerUnit(y);
    const hit = (i && nearestSegment(g, x, y, r, s => g.piece[g.segA[s]] === startPiece)) || nearestSegment(g, x, y, r, big) || nearestSegment(g, x, y, r);
    if (hit && !i) startPiece = g.piece[g.segA[hit.s]];
    if (!hit) throw new RouteError('no-way', `No mapped ${g.mode === 'car' ? 'road' : 'way'} near point ${i + 1}`);
    const id = g.xs.length; g.xs.push(hit.x); g.ys.push(hit.y); g.border.push(false);
    attach(g, id, hit, 0);
    return { id, hit };
  });
  const [s, t] = ends;
  // Both on the same segment: travel along it directly when its direction allows.
  if (s.hit.s === t.hit.s) {
    const [fwd, back] = g.costs[g.segWay[s.hit.s]], forwards = t.hit.t >= s.hit.t, f = forwards ? fwd : back;
    if (Number.isFinite(f)) {
      const length = Math.hypot(s.hit.x - t.hit.x, s.hit.y - t.hit.y) * metresPerUnit(s.hit.y);
      g.extra.push([s.id, t.id, length, g.segWay[s.hit.s], f, null]);
    }
  }
  const adj = adjacency(g), tx = g.xs[t.id], ty = g.ys[t.id];
  const { prev, done } = explore(g, adj, s.id, { goal: t.id, h: i => Math.hypot(g.xs[i] - tx, g.ys[i] - ty) * metresPerUnit(ty) * MIN_FACTOR[g.mode] * .98 });
  if (!done[t.id]) throw new RouteError('no-route', 'No connected route between these points in the available map data');
  return tracePath(g, adj, prev, s.id, t.id);
}

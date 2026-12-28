// The junctions along a route where you need to be told something, from the
// same z14 map tiles as the on-device router (route-graph.js): so it works
// alike for routes from BRouter, routes made on the device and imported
// tracks, online or in a saved area. Pure functions: used by route-worker.js
// and by the Node tests.
import { toGlobal, toLonLat, tileRange, ROUTE_ZOOM } from './route-graph.js';
import { haversine } from './route-profile.js';

const RAD = Math.PI / 180, CELL = 64;
// How far along each branch its direction is taken, and how far apart two
// junctions may be to count as one (a crossing slightly out of line).
const LOOK = 20, MERGE = 15, STUB = 12;
export const wrap = a => ((a % 360) + 540) % 360 - 180;
export function bearing(a, b) {
  const east = wrap(b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * RAD), north = b[1] - a[1];
  return Math.atan2(east, north) / RAD;
}

// The route as one line: `parts` are { coords, straight, gap } (gap: the part
// does not continue the one before, and the distance goes on without the jump).
export function routeLine(parts) {
  const points = [], at = [], straight = [], gap = [];
  let travelled = 0;
  for (const part of parts) part.coords.forEach((c, i) => {
    const last = points.at(-1);
    // (A leg starts where the last one ended, but for a metre or two.)
    if (last && !i && !part.gap && haversine(last, c) < .5) return;
    const jump = !i && !!part.gap && !!last;
    if (last && !jump && i) travelled += haversine(last, c);
    // straight[k], gap[k]: the stretch from point k - 1 to point k.
    points.push([c[0], c[1]]); at.push(travelled); straight.push(!!part.straight && i > 0); gap.push(jump);
  });
  return { points, at, straight, gap, length: travelled };
}
export function pointAt(line, where) {
  const { points, at } = line; let lo = 0, hi = at.length - 1;
  if (where <= 0) return points[0];
  if (where >= at[hi]) return points[hi];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (at[mid] <= where) lo = mid; else hi = mid; }
  const f = at[hi] > at[lo] ? (where - at[lo]) / (at[hi] - at[lo]) : 0, a = points[lo], b = points[hi];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
// The z14 tiles a route passes, in its order.
export function lineTiles(line, margin = 40) {
  const seen = new Set(), out = [];
  for (let d = 0; ; d += 150) {
    const [lon, lat] = pointAt(line, d), dy = margin / 111320, dx = dy / Math.cos(lat * RAD);
    const { x0, x1, y0, y1 } = tileRange([lon - dx, lat - dy, lon + dx, lat + dy]);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (!seen.has(`${x}/${y}`)) { seen.add(`${x}/${y}`); out.push({ z: ROUTE_ZOOM, x, y }); }
    if (d >= line.length) return out;
  }
}

// What to say at a junction: the route turns by `angle` (degrees, right
// positive); `others`: the directions of the other ways, seen the same way.
// Null where the route simply goes on.
export function turnKind(angle, others) {
  if (!others.length) return null;
  const size = Math.abs(angle), side = angle < 0 ? 'left' : 'right';
  if (size > 160) return 'back';
  if (size >= 120) return `sharp-${side}`;
  if (size >= 60) return side;
  // The other ways all lead back: nothing to choose.
  if (others.every(o => Math.abs(o) > 120)) return null;
  if (size >= 30) return `slight-${side}`;
  // Going on: only a way that could be mistaken for the route matters.
  const near = others.filter(o => Math.abs(o) < 60 && Math.abs(wrap(o - angle)) < 50);
  if (!near.length) return null;
  const left = near.some(o => wrap(o - angle) < 0), right = near.some(o => wrap(o - angle) > 0);
  return left && right ? 'straight' : left ? 'keep-right' : 'keep-left';
}

// graph: buildGraph() of the tiles along the line. Returns
// [{ at, lon, lat, angle, kind }] in the order of the route.
export function routeTurns(graph, line, { tolerance = 4 } = {}) {
  const { xs, ys, segA, segB, extra, border } = graph, n = xs.length;
  if (line.points.length < 2 || !n) return [];
  // Neighbours of each node. A way ending on the middle of another
  // (graph.extra) cuts that one there: its two ends are neighbours of the
  // junction, no longer of each other (the junction would be passed by).
  const start = new Uint32Array(n + 1), pairs = [], cuts = new Map();
  for (const [a, b, , , , hit, side] of extra) if (hit) {
    const joined = a === (side ? segB[hit.s] : segA[hit.s]) ? b : a;
    (cuts.get(hit.s) || cuts.set(hit.s, new Map()).get(hit.s)).set(joined, hit.t);
  }
  for (let s = 0; s < segA.length; s++) {
    const between = cuts.has(s) ? [...cuts.get(s)].sort((a, b) => a[1] - b[1]).map(c => c[0]) : [], chain = [segA[s], ...between, segB[s]];
    for (let i = 1; i < chain.length; i++) pairs.push(chain[i - 1], chain[i], chain[i], chain[i - 1]);
  }
  for (let i = 0; i < pairs.length; i += 2) start[pairs[i] + 1]++;
  for (let i = 0; i < n; i++) start[i + 1] += start[i];
  const fill = start.slice(0, n), to = new Uint32Array(pairs.length / 2);
  for (let i = 0; i < pairs.length; i += 2) to[fill[pairs[i]]++] = pairs[i + 1];
  const neighbours = i => [...new Set(to.subarray(start[i], start[i + 1]))].filter(j => j !== i);

  // Junctions, by cell; then those on the route, at each passage.
  const cells = new Map();
  for (let i = 0; i < n; i++) if (start[i + 1] - start[i] > 2 && neighbours(i).length > 2) {
    const key = Math.floor(xs[i] / CELL) * 1e7 + Math.floor(ys[i] / CELL); (cells.get(key) || cells.set(key, []).get(key)).push(i);
  }
  const metre = 1 / (40075016.686 / (2 ** ROUTE_ZOOM * 4096) * Math.cos(line.points[0][1] * RAD)), reach = tolerance * metre;
  const passages = new Map();
  let [px, py] = toGlobal(line.points[0]);
  for (let k = 1; k < line.points.length; k++) {
    const [qx, qy] = toGlobal(line.points[k]), dx = qx - px, dy = qy - py, l2 = dx * dx + dy * dy;
    if (!line.gap[k] && !line.straight[k] && l2) {
      const long = Math.max(1, Math.ceil(Math.sqrt(l2) / (4 * CELL))), seen = new Set();
      for (let part = 0; part < long; part++) {
        const ax = px + dx * part / long, bx = px + dx * (part + 1) / long, ay = py + dy * part / long, by = py + dy * (part + 1) / long;
        for (let i = Math.floor((Math.min(ax, bx) - reach) / CELL); i <= Math.floor((Math.max(ax, bx) + reach) / CELL); i++) for (let j = Math.floor((Math.min(ay, by) - reach) / CELL); j <= Math.floor((Math.max(ay, by) + reach) / CELL); j++) for (const id of cells.get(i * 1e7 + j) || []) {
          if (seen.has(id)) continue; seen.add(id);
          const t = Math.max(0, Math.min(1, ((xs[id] - px) * dx + (ys[id] - py) * dy) / l2)), d = Math.hypot(px + dx * t - xs[id], py + dy * t - ys[id]);
          if (d > reach) continue;
          const at = line.at[k - 1] + (line.at[k] - line.at[k - 1]) * t, list = passages.get(id) || passages.set(id, []).get(id), last = list.at(-1);
          // The same passage as on the stretch before: keep the nearest point.
          if (last && at - last.until < 30) { last.until = at; if (d < last.d) { last.d = d; last.at = at; } } else list.push({ id, at, until: at, d });
        }
      }
    }
    px = qx; py = qy;
  }
  const hits = [...passages.values()].flat().sort((a, b) => a.at - b.at);
  const clusters = [];
  for (const hit of hits) { const last = clusters.at(-1); if (last && hit.at - last.at(-1).at <= MERGE) last.push(hit); else clusters.push([hit]); }

  // A branch's direction LOOK metres along it (null for a stub that ends there).
  const place = i => toLonLat(xs[i], ys[i]);
  const branch = (from, first) => {
    const origin = place(from); let previous = from, node = first, length = haversine(origin, place(first)), here = place(first), last = origin;
    while (length < LOOK) {
      const next = neighbours(node).filter(j => j !== previous);
      if (next.length !== 1) { if (!next.length && !border[node] && length < STUB) return null; break; }
      previous = node; node = next[0]; last = here; here = place(node); length += haversine(last, here);
    }
    if (length > LOOK) { const step = haversine(last, here), f = step ? 1 - (length - LOOK) / step : 1; here = [last[0] + (here[0] - last[0]) * f, last[1] + (here[1] - last[1]) * f]; }
    return bearing(origin, here);
  };
  // The turn at a cluster of junctions taken as one; undefined when the route
  // does not come and leave by their ways.
  const turnAt = cluster => {
    const first = cluster[0].at, last = cluster.at(-1).at;
    // (At the very start or end there is no turn, nor where the line jumps.)
    if (first < 8 || last > line.length - 8) return null;
    if (line.gap.some((g, k) => g && Math.abs(line.at[k] - first) < LOOK)) return null;
    const arrive = bearing(pointAt(line, first - LOOK), pointAt(line, first)), leave = bearing(pointAt(line, last), pointAt(line, last + LOOK));
    const ids = new Set(cluster.map(h => h.id)), ways = [];
    for (const id of ids) for (const next of neighbours(id)) {
      if (ids.has(next)) continue;
      const direction = branch(id, next); if (direction === null) continue;
      if (!ways.some(w => Math.abs(wrap(w - direction)) < 8)) ways.push(direction);
    }
    const take = direction => {
      let best = -1; ways.forEach((w, i) => { if (Math.abs(wrap(w - direction)) < 45 && (best < 0 || Math.abs(wrap(w - direction)) < Math.abs(wrap(ways[best] - direction)))) best = i; });
      return best < 0 ? null : ways.splice(best, 1)[0];
    };
    const angle = wrap(leave - arrive);
    if (take(leave) === null) return undefined;
    if (Math.abs(angle) < 160 && take(arrive + 180) === null) return undefined;
    const kind = turnKind(angle, ways.map(w => wrap(w - arrive)));
    if (!kind) return null;
    const [lon, lat] = pointAt(line, first);
    return { at: first, lon, lat, angle: Math.round(angle), kind };
  };
  return clusters.flatMap(cluster => {
    const turn = turnAt(cluster);
    // (Close junctions that do not work as one: each by itself.)
    return turn === undefined && cluster.length > 1 ? cluster.map(hit => turnAt([hit])).filter(Boolean) : turn || [];
  });
}

// The way walked between recorded positions, taken from the mapped trails
// around them (the z14 tiles of the map, route-graph.js), without asking a
// router. Each position may be anywhere in a circle around it; for all
// positions in a row together, the places on the trails are chosen that lie
// near them and are joined by ways about as long as the positions are apart (a
// hidden Markov model, after Newson and Krumm 2009): so the positions before
// and after decide between a road and the trail beside it, and a side path at
// a junction is not run into. Over a longer gap that only holds when a single
// way could have been walked: with another one, the pair is left to the router.
// Pure: used by route-worker.js and by the Node tests.
import { toGlobal, toLonLat, metresPerUnit, legTiles } from './route-graph.js';

// The circle: twice the accuracy (which about two positions in three keep to),
// at least CIRCLE m, for the map has its errors too; 0 is a point set by hand.
const CIRCLE = 20;
export const circleOf = accuracy => Math.max(CIRCLE, 2 * (accuracy ?? CIRCLE));
// The longest way taken (m), and from where on it has to be the only one.
export const LONGEST = 2000, SURE = 500;
// Another way counts up to this length, and only this far (m) from the first.
const OTHER = length => 1.5 * length + 100, APART = 20;
// Weights: a metre of way more than the distance, against one off the trail.
const DETOUR = 15, SIGMA = 8;
const PLACES = 10, CELL = 128;
const TILES = 60;

// The graph for matching: nodes with their neighbours, both ways (you did walk
// there), and its pieces: the segments, cut where another way ends on them.
const indexes = new WeakMap();
function indexOf(graph) {
  let index = indexes.get(graph); if (index) return index;
  const { xs, ys, segA, segB, extra } = graph, pieces = [], near = new Map(), grid = new Map(), cuts = new Map();
  for (const [a, b, , , , hit, side] of extra) if (hit) {
    const joined = a === (side ? segB[hit.s] : segA[hit.s]) ? b : a;
    (cuts.get(hit.s) || cuts.set(hit.s, new Map()).get(hit.s)).set(joined, hit.t);
  }
  const link = (from, to, length) => (near.get(from) || near.set(from, []).get(from)).push([to, length]);
  for (let s = 0; s < segA.length; s++) {
    const chain = [segA[s], ...(cuts.has(s) ? [...cuts.get(s)].sort((p, q) => p[1] - q[1]).map(c => c[0]) : []), segB[s]];
    for (let i = 1; i < chain.length; i++) {
      const u = chain[i - 1], v = chain[i], id = pieces.length, length = Math.hypot(xs[v] - xs[u], ys[v] - ys[u]) * metresPerUnit((ys[u] + ys[v]) / 2);
      pieces.push([u, v, length]); link(u, v, length); link(v, u, length);
      for (let x = Math.floor(Math.min(xs[u], xs[v]) / CELL); x <= Math.floor(Math.max(xs[u], xs[v]) / CELL); x++) for (let y = Math.floor(Math.min(ys[u], ys[v]) / CELL); y <= Math.floor(Math.max(ys[u], ys[v]) / CELL); y++) { const key = x * 1e7 + y; (grid.get(key) || grid.set(key, []).get(key)).push(id); }
    }
  }
  index = { xs, ys, pieces, near, grid, known: new Map(), legs: new Map() }; indexes.set(graph, index); return index;
}

// The places on the trails in a position's circle, the nearest first, some way apart.
function placesAt({ xs, ys, pieces, grid }, fix) {
  const [x, y] = toGlobal(fix), metre = metresPerUnit(y), circle = circleOf(fix[2]), radius = circle / metre, seen = new Set(), all = [];
  for (let i = Math.floor((x - radius) / CELL); i <= Math.floor((x + radius) / CELL); i++) for (let j = Math.floor((y - radius) / CELL); j <= Math.floor((y + radius) / CELL); j++) for (const id of grid.get(i * 1e7 + j) || []) {
    if (seen.has(id)) continue; seen.add(id);
    const [u, v] = pieces[id], dx = xs[v] - xs[u], dy = ys[v] - ys[u], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - xs[u]) * dx + (y - ys[u]) * dy) / l2)) : 0;
    const px = xs[u] + dx * t, py = ys[u] + dy * t, d = Math.hypot(px - x, py - y) * metre;
    if (d <= circle) all.push({ id, t, x: px, y: py, d });
  }
  all.sort((a, b) => a.d - b.d || a.x - b.x || a.y - b.y);
  const apart = Math.max(8, circle / 5) / metre, kept = [];
  for (const p of all) if (kept.length < PLACES && kept.every(k => Math.hypot(k.x - p.x, k.y - p.y) >= apart)) kept.push(p);
  return kept;
}

// Shortest ways from some places to every node within `limit` metres:
// node → [distance, node before (-1: straight from a place), place].
function reachFrom({ pieces, near }, places, limit) {
  const found = new Map(), done = new Set(), heap = [];
  const less = (i, j) => heap[i][0] < heap[j][0], swap = (i, j) => { [heap[i], heap[j]] = [heap[j], heap[i]]; };
  const offer = (node, d, before, place) => {
    if (d > limit || found.has(node) && found.get(node)[0] <= d) return;
    found.set(node, [d, before, place]); heap.push([d, node]);
    for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (!less(i, p)) break; swap(i, p); i = p; }
  };
  places.forEach((p, k) => { if (p.node !== undefined) { offer(p.node, 0, -1, k); return; } const [u, v, length] = pieces[p.id]; offer(u, p.t * length, -1, k); offer(v, (1 - p.t) * length, -1, k); });
  while (heap.length) {
    const [d, node] = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; for (let i = 0; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && less(c + 1, c)) c++; if (!less(c, i)) break; swap(c, i); i = c; } }
    if (done.has(node)) continue; done.add(node);
    const { 2: place } = found.get(node);
    for (const [next, length] of near.get(node) || []) offer(next, d + length, node, place);
  }
  return found;
}
const back = (found, node) => { const out = []; for (let n = node; n !== -1; n = found.get(n)[1]) out.push(n); return out; };

// From place p to place q: { length, end } (end: the last node; -1: along one piece).
function between({ pieces }, found, p, q) {
  const [u, v, length] = pieces[q.id];
  let best = p.id === q.id ? { length: Math.abs(p.t - q.t) * length, end: -1 } : null;
  for (const [node, rest] of [[u, q.t * length], [v, (1 - q.t) * length]]) { const r = found.get(node); if (r && (!best || r[0] + rest < best.length)) best = { length: r[0] + rest, end: node }; }
  return best;
}

// The graph with its pieces cut at some places, which become nodes ({ node }).
function cutAt({ xs, ys, pieces, near }, places) {
  const x = new Map(), y = new Map(), cuts = new Map(), changed = new Map(), extra = [];
  const nodes = places.map((p, k) => { const node = xs.length + k; x.set(node, p.x); y.set(node, p.y); (cuts.get(p.id) || cuts.set(p.id, []).get(p.id)).push([node, p.t]); return { node }; });
  const of = node => { if (!changed.has(node)) changed.set(node, [...near.get(node) || []]); return changed.get(node); };
  for (const [id, list] of cuts) {
    const [u, v, length] = pieces[id], drop = (a, b) => { const links = of(a), i = links.findIndex(l => l[0] === b && l[1] === length); if (i >= 0) links.splice(i, 1); };
    drop(u, v); drop(v, u);
    const chain = [[u, 0], ...list.sort((a, b) => a[1] - b[1]), [v, 1]];
    for (let i = 1; i < chain.length; i++) { const [a, s] = chain[i - 1], [b, t] = chain[i], d = (t - s) * length; of(a).push([b, d]); of(b).push([a, d]); extra.push([a, b, d]); }
  }
  return { nodes, near: { get: node => changed.get(node) || near.get(node) }, pieces: [...pieces.filter((_, id) => !cuts.has(id)), ...extra], x: n => x.get(n) ?? xs[n], y: n => y.get(n) ?? ys[n] };
}

// Is there a clearly different way of a reasonable length from one circle to the other?
function anotherWay(index, a, b, from, to, line, longest) {
  const cut = cutAt(index, [...from, ...to]), { x: xOf, y: yOf } = cut, out = reachFrom(cut, cut.nodes.slice(0, from.length), longest), home = reachFrom(cut, cut.nodes.slice(from.length), longest), metre = metresPerUnit(line[0][1]);
  const circles = [a, b].map(f => [...toGlobal(f), (circleOf(f[2]) + 10) / metre]), apart = APART / metre;
  const aside = (x, y) => {
    if (circles.some(([cx, cy, r]) => Math.hypot(x - cx, y - cy) <= r)) return false;
    for (let i = 1; i < line.length; i++) {
      const [px, py] = line[i - 1], dx = line[i][0] - px, dy = line[i][1] - py, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - px) * dx + (y - py) * dy) / l2)) : 0;
      if (Math.hypot(px + dx * t - x, py + dy * t - y) <= apart) return false;
    }
    return true;
  };
  for (const [s, e, length] of cut.pieces) for (const [u, v] of [[s, e], [e, s]]) {
    const p = out.get(u), q = home.get(v);
    // (Not out and back over this very piece.)
    if (!p || !q || p[0] + length + q[0] > longest || p[1] === v || q[1] === u) continue;
    const there = back(out, u), on = back(home, v), nodes = new Set(there);
    if (on.some(n => nodes.has(n))) continue;
    const way = [...there.reverse(), ...on];
    for (let i = 0; i < way.length; i++) {
      const x = xOf(way[i]), y = yOf(way[i]); if (aside(x, y)) return true;
      if (!i) continue;
      const x0 = xOf(way[i - 1]), y0 = yOf(way[i - 1]), steps = Math.ceil(Math.hypot(x - x0, y - y0) / apart);
      for (let k = 1; k < steps; k++) if (aside(x0 + (x - x0) * k / steps, y0 + (y - y0) * k / steps)) return true;
    }
  }
  return false;
}

const apartOf = (a, b) => { const [ax, ay] = toGlobal(a), [bx, by] = toGlobal(b); return Math.hypot(ax - bx, ay - by) * metresPerUnit((ay + by) / 2); };
// The longest way believed between two positions (log-trace.js: unbelievable()).
const mostOf = (a, b, maxKmh) => Math.min(LONGEST, 2.5 * apartOf(a, b) + 150, a[2] === 0 || b[2] === 0 ? Infinity : maxKmh / 3.6 * Math.max(1, b[3] - a[3]));

// fixes: [lon, lat, accuracy (m), time (s)] in a row; usable[i]: whether the
// map is known around the pair i (fixes i and i + 1). Returns, for each pair,
// { coords, length } or null.
export function matchTrace(graph, fixes, maxKmh, usable = null) {
  if (fixes.length < 2) return [];
  const index = indexOf(graph), { xs, ys } = index, places = fixes.map(f => placesAt(index, f)), pairs = fixes.length - 1, out = new Array(pairs).fill(null);
  // The ways between the places of a pair (kept: a growing track asks again).
  const ways = i => {
    const a = fixes[i], b = fixes[i + 1], key = `${a}|${b}|${maxKmh}`;
    if (!index.known.has(key)) {
      const most = mostOf(a, b, maxKmh);
      index.known.set(key, places[i].map(p => { const found = reachFrom(index, [p], most); return places[i + 1].map(q => { const w = between(index, found, p, q); return w && w.length <= most ? { ...w, nodes: w.end < 0 ? [] : back(found, w.end).reverse() } : null; }); }));
    }
    return index.known.get(key);
  };
  const off = i => { const s = Math.max(SIGMA, fixes[i][2] ?? CIRCLE); return places[i].map(p => .5 * (p.d / s) ** 2); };
  let first = 0, cost = off(0), from = [];
  // The best places up to position `last`, and the ways between them.
  const settle = last => {
    let k = cost.indexOf(Math.min(...cost));
    for (let i = last - 1; i >= first; i--) { const j = from[i][k]; out[i] = legOf(i, j, k); k = j; }
  };
  // (Kept like the ways: looking for another way is what takes longest.)
  const legOf = (i, j, k) => {
    const key = `${fixes[i]}|${fixes[i + 1]}|${maxKmh}|${j}|${k}`;
    if (!index.legs.has(key)) index.legs.set(key, findLeg(i, j, k));
    return index.legs.get(key);
  };
  const findLeg = (i, j, k) => {
    const p = places[i][j], q = places[i + 1][k], way = ways(i)[j][k], line = [[p.x, p.y], ...way.nodes.map(n => [xs[n], ys[n]]), [q.x, q.y]];
    if (way.length > SURE && anotherWay(index, fixes[i], fixes[i + 1], places[i], places[i + 1], line, Math.min(mostOf(fixes[i], fixes[i + 1], maxKmh), OTHER(way.length)))) return null;
    const coords = line.filter((c, n) => !n || n === line.length - 1 || Math.hypot(c[0] - line[n - 1][0], c[1] - line[n - 1][1]) > .01).map(c => toLonLat(...c));
    return { coords, length: way.length };
  };
  for (let i = 0; i < pairs; i++) {
    const straight = apartOf(fixes[i], fixes[i + 1]), next = off(i + 1), known = !usable || usable[i], step = known ? ways(i) : [], best = next.map(() => -1);
    const total = next.map((own, k) => {
      let least = Infinity;
      step.forEach((row, j) => { const c = row[k] ? cost[j] + Math.abs(row[k].length - straight) / DETOUR : Infinity; if (c < least) { least = c; best[k] = j; } });
      return least + own;
    });
    // No way on: what came before is settled, and a new row starts here.
    if (!total.some(Number.isFinite)) { settle(i); first = i + 1; cost = next; continue; }
    from[i] = best; cost = total;
  }
  settle(pairs);
  return out;
}

// The positions in rows that one graph can hold: [{ start, end, tiles }] (the
// pairs start … end - 1), with the tiles of each pair in `pairTiles`.
export function matchRows(fixes) {
  const rows = [], pairTiles = [];
  for (let i = 0; i + 1 < fixes.length; i++) {
    const tiles = apartOf(fixes[i], fixes[i + 1]) > LONGEST ? null : legTiles(fixes[i], fixes[i + 1], .6, 500);
    pairTiles.push(tiles);
    if (!tiles) continue;
    let row = rows.at(-1);
    const fresh = row ? tiles.filter(t => !row.tiles.has(`${t.x}/${t.y}`)) : tiles;
    if (!row || row.end !== i || row.tiles.size + fresh.length > TILES) { row = { start: i, end: i, tiles: new Map() }; rows.push(row); }
    for (const t of tiles) row.tiles.set(`${t.x}/${t.y}`, t);
    row.end = i + 1;
  }
  return { rows, pairTiles };
}

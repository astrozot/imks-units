// The way back to a route you have left: along the mapped ways from where you
// are to where one of them meets the route. Pure: used by route-worker.js and
// by the Node tests; follow-ui.js shows it.
import { toGlobal, snapTo, adjacency, explore, tracePath, metresPerUnit } from './route-graph.js';
import { pointAt, routeLine, routeTurns } from './follow-turns.js';

// Which way to turn on reaching the route is told from this much of it (m).
const ONWARD = 60;
// How far along the route it may be joined (m): behind and ahead of where you
// left it; how far you may be from the nearest way; the longest way back.
const BEHIND = 2000, AHEAD = 2500, NEAR = 100, LONGEST = 6000;
// Joining further on may leave out a stretch of route, but not one much
// longer than the way there (a summit you were going to, most of a loop).
const SKIP = 1.5;
// The way back counts a little more than the same distance on the route, so
// it ends where it first meets it.
const EXTRA = 1.1;

// line: routeLine() of the route; at: where along it you left it; place: [lon,
// lat]. → { coords, brunnel, length, rejoin } (rejoin: where along the route),
// { direct: true } when the route itself is the nearest way, or null.
export function wayBack(graph, line, at, place, { tolerance = 8 } = {}) {
  const metre = 1 / metresPerUnit(toGlobal(place)[1]), reach = tolerance * metre, cell = 4 * reach, { xs, ys } = graph;
  // The route around where you left it, every few metres, by cell.
  const cells = new Map(), from = Math.max(0, at - BEHIND), to = Math.min(line.length, at + AHEAD);
  const inGap = d => line.gap.some((gap, k) => gap && Math.abs(line.at[k] - d) < 1);
  for (let d = from; ; d = Math.min(to, d + tolerance)) {
    if (!inGap(d)) {
      const [x, y] = toGlobal(pointAt(line, d)), key = Math.floor(x / cell) * 1e7 + Math.floor(y / cell);
      (cells.get(key) || cells.set(key, []).get(key)).push([x, y, d]);
    }
    if (d >= to) break;
  }
  // The passage at a point nearest (along the route) to where you left it: on a
  // path walked both ways the first pass comes first.
  const passage = (x, y) => {
    let best = null; const i = Math.floor(x / cell), j = Math.floor(y / cell);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, py, d] of cells.get((i + a) * 1e7 + j + b) || [])
      if (Math.hypot(px - x, py - y) <= reach && (best === null || Math.abs(d - at) < Math.abs(best - at))) best = d;
    return best;
  };
  const start = snapTo(graph, place, NEAR);
  if (!start) return null;
  if (passage(start.hit.x, start.hit.y) !== null) return { direct: true };
  const adj = adjacency(graph), found = explore(graph, adj, start.id, { limit: LONGEST });
  // Nodes from the nearest on; `aside`: how much of the way to each is not on the
  // route itself (walking on along it does not earn leaving more of it out).
  const nodes = []; for (let i = 0; i < xs.length; i++) if (found.done[i] && i !== start.id) nodes.push(i);
  nodes.sort((a, b) => found.dist[a] - found.dist[b] || found.length[a] - found.length[b]);
  const aside = new Float64Array(xs.length), on = new Uint8Array(xs.length);
  let best = null;
  for (const i of nodes) {
    const u = found.before[i], rejoin = passage(xs[i], ys[i]); on[i] = rejoin === null ? 0 : 1;
    aside[i] = aside[u] + (on[u] && on[i] ? 0 : found.length[i] - found.length[u]);
    if (rejoin === null || rejoin - at > SKIP * aside[i]) continue;
    const score = EXTRA * found.dist[i] - rejoin;
    if (!best || score < best.score) best = { i, rejoin, score };
  }
  return best && { ...tracePath(graph, adj, found.prev, start.id, best.i), rejoin: best.rejoin };
}
// The junctions along a way back, the one where it meets the route included:
// you may reach it from another side than the route does.
export function backTurns(graph, line, { coords, rejoin }, { tolerance = 8 } = {}) {
  const path = routeLine([{ coords }]), end = Math.min(line.length, rejoin + ONWARD);
  // (The meeting point along the route is known to a few metres.)
  const onward = line.points.filter((p, k) => line.at[k] > rejoin + 6 && line.at[k] < end);
  const whole = end > rejoin + 20 ? routeLine([{ coords: [...coords, ...onward, pointAt(line, end)] }]) : path;
  return routeTurns(graph, whole, { tolerance }).filter(turn => turn.at < path.length + 6).map(turn => ({ ...turn, at: Math.min(turn.at, path.length) }));
}

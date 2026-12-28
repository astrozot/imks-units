// The trails walked between recorded positions, taken from the map
// (terra/trail-match.js): node tests/terra-trail-match.mjs
import assert from 'node:assert/strict';
import { layer } from './terra-fixtures.mjs';
import { decodeTransportation, buildGraph, toLonLat, toGlobal, metresPerUnit } from '../terra/route-graph.js';
import { matchTrace, matchRows, circleOf } from '../terra/trail-match.js';

// Places in metres from a tile's corner (x east, y south).
const X = 8686, Y = 5834, U = 1 / metresPerUnit(Y * 4096 + 2000), path = { class: 'path', subclass: 'path' }, road = { class: 'minor' };
const at = (x, y) => toLonLat(X * 4096 + x * U, Y * 4096 + y * U);
const graph = (...ways) => buildGraph([{ z: 14, x: X, y: Y, data: decodeTransportation(Buffer.concat([layer('transportation', ways.map(([points, kind = path]) => [2, points.map(p => p.map(v => Math.round(v * U))), kind]))])) }], 'hike');
const metres = c => { const [x, y] = toGlobal(c); return [(x - X * 4096) / U, (y - Y * 4096) / U]; };
// A position every `every` seconds.
const fixes = (list, { accuracy = 8, every = 120 } = {}) => list.map(([x, y, a = accuracy], i) => [...at(x, y), a, i * every]);
const match = (g, list, options = {}) => matchTrace(g, fixes(list, options), 12, options.usable);
const near = (a, b, tolerance, what = '') => assert.ok(Math.abs(a - b) <= tolerance, `${what} ${a} ≉ ${b} ± ${tolerance}`);
const highest = leg => Math.max(...leg.coords.map(c => metres(c)[1])), lowest = leg => Math.min(...leg.coords.map(c => metres(c)[1]));

assert.equal(circleOf(8), 20); assert.equal(circleOf(15), 30); assert.equal(circleOf(0), 20); assert.equal(circleOf(null), 40);
const trail = [[100, 500], [1600, 500]];
// A single trail: followed, bends and all, over a short or a long gap.
{
  const [leg] = match(graph([trail]), [[200, 510], [300, 493]]); near(leg.length, 100, 2); near(metres(leg.coords[0])[1], 500, 1); near(metres(leg.coords.at(-1))[0], 300, 1);
  near(match(graph([trail]), [[200, 510], [1400, 493]], { every: 1200 })[0].length, 1200, 3);
  const bend = match(graph([[[100, 500], [300, 500], [300, 600], [500, 600]]]), [[250, 500], [350, 600]])[0]; near(bend.length, 200, 3); assert.equal(bend.coords.length, 4);
}
// Two ways: over a long gap it is not known which one was walked. A dead end,
// a loop at the end of a side path, or a way much longer, does not count.
{
  const fork = [[500, 500], [700, 700], [900, 500]], ends = [[200, 500], [1200, 500]], long = { every: 900 };
  assert.deepEqual(match(graph([trail], [fork]), ends, long), [null]);
  assert.ok(match(graph([trail], [fork]), [[450, 500], [600, 503]])[0], 'Close positions tell');
  assert.ok(match(graph([trail], [[[500, 500], [700, 700]]]), ends, long)[0], 'Dead end');
  assert.ok(match(graph([trail], [[[600, 500], [600, 600], [650, 650], [550, 650], [600, 600]]]), ends, long)[0], 'Loop on a side path');
  assert.ok(match(graph([trail], [[[500, 500], [500, 1100], [900, 1100], [900, 500]]]), ends, long)[0], 'Far longer');
  assert.ok(match(graph([trail], [[[500, 500], [510, 512], [890, 512], [900, 500]]]), ends, long)[0], 'Drawn twice');
  // A road that is not even joined to the trail is another way too.
  assert.deepEqual(match(graph([trail], [[[100, 535], [1600, 535]], road]), [[200, 515, 20], [1200, 515, 20]], long), [null]);
}
// A road beside the trail: the positions before and after tell which.
{
  const g = graph([trail], [[[100, 524], [1600, 524]], road]);
  const legs = match(g, [[200, 498], [300, 501], [400, 513], [500, 499], [600, 502]]);
  assert.equal(legs.length, 4); for (const leg of legs) assert.ok(highest(leg) < 502, 'On the trail, also where the road was nearer');
  for (const leg of match(g, [[200, 526], [300, 523], [400, 511], [500, 525]])) assert.ok(lowest(leg) > 522, 'On the road');
}
// Near a junction the side path is not run into, though it is nearer; joined legs meet.
{
  const g = graph([trail], [[[400, 500], [400, 700]]]), [a, b] = match(g, [[300, 500], [401, 508], [500, 500]]);
  near(a.length + b.length, 200, 4); assert.ok(highest(a) < 502); assert.deepEqual(a.coords.at(-1), b.coords[0]);
  // Taken, it is followed.
  near(match(g, [[300, 500], [401, 580]])[0].length, 180, 4);
}
// No trail near a position, no map around a pair, or no time for the way: left
// to the router; the pairs before and after are still known.
{
  const g = graph([trail]);
  assert.deepEqual(match(g, [[200, 500], [300, 500], [400, 600], [500, 500], [600, 500]]).map(Boolean), [true, false, false, true]);
  assert.deepEqual(match(g, [[200, 500], [300, 500], [400, 500]], { usable: [false, true] }).map(Boolean), [false, true]);
  assert.deepEqual(match(g, [[200, 500], [500, 500]], { every: 30 }), [null]);
  assert.ok(match(g, [[200, 500, 0], [500, 500, 0]], { every: 30 })[0], 'The time of a point set by hand is only a guess');
  assert.deepEqual(match(graph([[[100, 500], [300, 500]]], [[[400, 500], [600, 500]]]), [[200, 500], [500, 500]]), [null], 'Not joined');
  assert.deepEqual(match(g, [[200, 500]]), []);
}
// The tiles for a row of positions; one that jumps far away starts a new row.
{
  const { rows, pairTiles } = matchRows(fixes([[200, 500], [300, 500], [9000, 500], [9100, 500]]));
  assert.deepEqual(rows.map(r => [r.start, r.end]), [[0, 1], [2, 3]]); assert.equal(pairTiles[1], null); assert.ok(pairTiles[0].some(t => t.x === X && t.y === Y));
}
console.log('Trails walked: single ways, forks, dead ends, a road beside a trail, junctions, gaps in the map passed.');

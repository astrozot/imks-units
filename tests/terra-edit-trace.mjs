// Terra: after an edit only what is around it is traced again, with the same
// result as tracing the whole trip; and which tiles are kept around a place.
import assert from 'node:assert/strict';
import { fitTrace, assemble, editWindow, joinWindow, pairsFromLegs, waypointsOf, moveWaypoint, insertWaypoint, removeWaypoint, setStraight } from '../terra/log-trace.js';
import { tilesToKeep, boxAround, keeper, MOST } from '../terra/keep-ahead.js';

const T = Date.UTC(2026, 6, 4, 6, 0), MIN = 60000, E = 10.8, N = 45.9, x = m => E + m / 77500, y = m => N + m / 111200;
// A trail along the parallel; 60 fixes 150 m apart, a rest, a pause, there and back.
const fixes = Array.from({ length: 60 }, (_, i) => [T + (i + (i > 40 ? 30 : 0)) * 2 * MIN, x(150 * (i < 30 ? i : 60 - i)), y(i % 3), 8, T, i === 41 ? 1 : 0]);
fixes[20][1] = fixes[19][1];
const counting = () => {
  const count = { routed: 0 }, leg = (a, b) => { count.routed++; return { coords: [[a[1], y(0)], [(a[1] + b[1]) / 2, y(0)], [b[1], y(0)]], source: 'brouter' }; };
  return { count, tools: { routeAll: async pairs => { for (const p of pairs) if (p.route && !p.leg) p.leg = leg(p.a, p.b); }, routeOne: async (a, b) => leg(a, b) } };
};
const full = async list => ({ list, ...await fitTrace(list, 12, counting().tools) });
const strip = pairs => pairs.map(p => [p.i, p.route ? 'route' : p.stay ? 'stay' : p.gap ? 'gap' : p.forced ? 'forced' : 'ride', p.leg?.coords, p.a.slice(0, 3), p.b.slice(0, 3)]);
const list = waypointsOf(fixes), last = await full(list);
const edits = {
  moved: moveWaypoint(list, 25, x(25 * 150 + 40), y(0)), first: moveWaypoint(list, 0, x(-60), y(0)), end: moveWaypoint(list, 59, x(100), y(0)),
  added: insertWaypoint(list, 12, x(11.5 * 150), y(0), .5), removed: removeWaypoint(list, 33), straight: setStraight(list, 45, true),
  'at the pause': moveWaypoint(list, 41, x(18.5 * 150), y(0)), 'at the rest': moveWaypoint(list, 20, x(19.5 * 150), y(0)),
};
for (const [name, next] of Object.entries(edits)) {
  const around = editWindow(list, next, last.pairs), { count, tools } = counting();
  assert.ok(around.hi - around.lo < 14, `${name}: ${around.lo}–${around.hi}`);
  const joined = joinWindow(last, around, await fitTrace(next.slice(around.lo, around.hi + around.shift + 1), 12, tools));
  assert.ok(joined, name); assert.ok(count.routed < 16, `${name}: ${count.routed} routed`);
  const whole = await full(next);
  assert.deepEqual(strip(joined.pairs), strip(whole.pairs), name); assert.deepEqual(joined.skipped, whole.skipped, name);
  assert.deepEqual(assemble(joined.pairs, 12), assemble(whole.pairs, 12), name);
}
assert.equal(editWindow(list, waypointsOf(fixes), last.pairs), null, 'nothing changed');
// Several edits before the first was traced: one window over them.
{ const { lo, hi } = editWindow(list, moveWaypoint(edits.moved, 30, x(4400), y(0)), last.pairs, 0); assert.ok(lo < 25 && hi > 30 && hi - lo < 10); }
// The window ends staying put: not joined, all is traced.
assert.equal(joinWindow(last, { lo: 5, hi: 9, shift: 0 }, { pairs: [{ i: 4, stay: true }], skipped: [] }), null);
// Where the window took another trail point than before, the old legs beside it stay.
{
  const next = edits.moved, around = editWindow(list, next, last.pairs), part = await fitTrace(next.slice(around.lo, around.hi + 1), 12, counting().tools);
  const first = part.pairs[0]; first.leg = { ...first.leg, coords: [[first.a[1], y(9)], ...first.leg.coords.slice(1)] };
  assert.deepEqual(strip(joinWindow(last, around, part).pairs), strip((await full(next)).pairs));
}
// The trace of a trip kept earlier, from its legs.
{
  const legs = last.pairs.filter(p => p.route).map(p => ({ from: [p.a[1], p.a[2]], to: [p.b[1], p.b[2]], coords: p.leg.coords, source: 'brouter' }));
  assert.deepEqual(strip(pairsFromLegs(list, last.skipped, legs, 12)), strip(last.pairs)); assert.equal(pairsFromLegs(list, last.skipped, legs.slice(1), 12), null);
}
// Tiles kept around a place.
{
  const near = tilesToKeep(boxAround([45.9, 10.8])); assert.ok(near.length > 12 && near.length < 40, `${near.length}`); assert.ok(near.some(k => k.startsWith('dem/12/')) && near[0].startsWith('base/14/'));
  assert.equal(tilesToKeep([0, 40, 20, 50]).filter(k => k.startsWith('base/')).length, MOST);
  const middle = 'base/14/' + [Math.floor((10.8 + 180) / 360 * 2 ** 14), Math.floor((1 - Math.asinh(Math.tan(45.9 * Math.PI / 180)) / Math.PI) / 2 * 2 ** 14)].join('/'); assert.ok(near.slice(0, 4).includes(middle), 'the nearest first');
  const asked = [], real = globalThis.fetch; let online = true;
  globalThis.fetch = async url => { asked.push(url); return { ok: !url.endsWith(near[1]) }; };
  try {
    const keep = keeper({ url: tile => tile, allowed: () => online, wait: 0 }), idle = () => new Promise(resolve => setTimeout(resolve, 20));
    keep.at(45.9, 10.8); await idle(); assert.equal(asked.length, near.length); assert.equal(new Set(asked).size, asked.length);
    keep.at(45.901, 10.8); await idle(); assert.equal(asked.length, near.length, 'not moved far');
    keep.looked(boxAround([45.9, 10.8]), 14); await idle(); assert.equal(asked.length, near.length + 1, 'only the one that failed');
    keep.looked(boxAround([46.9, 10.8]), 11); await idle(); assert.equal(asked.length, near.length + 1, 'zoomed out');
    online = false; keep.at(47, 10.8); keep.looked(boxAround([47, 10.8]), 14); await idle(); assert.equal(asked.length, near.length + 1);
  } finally { globalThis.fetch = real; }
}
console.log('Edited trips: a window around the edit, as the whole trip traced again; tiles kept around a place passed.');

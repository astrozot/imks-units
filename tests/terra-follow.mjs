// Following a route in Terra: the junctions found in the map tiles, and the
// follower's position along the route, figures and warnings.
import assert from 'node:assert/strict';
import { layer } from './terra-fixtures.mjs';
import { decodeTransportation, buildGraph, toLonLat } from '../terra/route-graph.js';
import { routeLine, pointAt, lineTiles, routeTurns, turnKind, bearing } from '../terra/follow-turns.js';
import { Follower } from '../terra/follow.js';

const X = 8686, Y = 5834, path = { class: 'path', subclass: 'path' };
const at = (x, y) => toLonLat(X * 4096 + x, Y * 4096 + y);
const tile = (...ways) => ({ z: 14, x: X, y: Y, data: decodeTransportation(Buffer.concat([layer('transportation', ways.map(points => [2, points, path]))])) });
const near = (a, b, tolerance, what = '') => assert.ok(Math.abs(a - b) <= tolerance, `${what} ${a} ≉ ${b} ± ${tolerance}`);
const turnsOf = (ways, points, options) => { const line = routeLine([{ coords: points.map(p => at(...p)) }]); return { line, turns: routeTurns(buildGraph([tile(...ways)], 'hike'), line, options) }; };

// Kinds of turn (right is positive).
assert.equal(turnKind(90, [0]), 'right'); assert.equal(turnKind(-90, [0]), 'left');
assert.equal(turnKind(-40, [10]), 'slight-left'); assert.equal(turnKind(130, [0]), 'sharp-right'); assert.equal(turnKind(175, [0]), 'back');
assert.equal(turnKind(0, [-30]), 'keep-right'); assert.equal(turnKind(0, [30]), 'keep-left'); assert.equal(turnKind(0, [30, -30]), 'straight');
assert.equal(turnKind(0, [90, -90]), null, 'Side paths at a right angle are passed in silence');
assert.equal(turnKind(40, [170]), null, 'Only a way back: nothing to choose');
assert.equal(turnKind(90, []), null, 'A bend without a junction');

// A crossing: a turn there is told, going straight over it is not. A bend is not a turn.
const cross = [[[500, 2000], [2000, 2000], [3500, 2000]], [[2000, 500], [2000, 2000], [2000, 3500]]];
{
  const { turns } = turnsOf(cross, [[500, 2000], [2000, 2000], [2000, 500]]);
  assert.equal(turns.length, 1); assert.equal(turns[0].kind, 'left'); near(turns[0].angle, -90, 2);
  near(turns[0].at, routeLine([{ coords: [at(500, 2000), at(2000, 2000)] }]).length, 1, 'Junction distance');
  assert.equal(turnsOf(cross, [[500, 2000], [2000, 2000], [2000, 3500]]).turns[0].kind, 'right');
  assert.deepEqual(turnsOf(cross, [[500, 2000], [2000, 2000], [3500, 2000]]).turns, []);
  assert.deepEqual(turnsOf([[[500, 2000], [2000, 2000], [2000, 500]]], [[500, 2000], [2000, 2000], [2000, 500]]).turns, []);
}
// A side path whose junction vertex was simplified away; a crossing passed twice.
{
  const side = [[[500, 2000], [3500, 2000]], [[2000, 2002], [2000, 3500]]];
  assert.equal(turnsOf(side, [[500, 2000], [2000, 2000], [2000, 3500]]).turns[0]?.kind, 'right');
  const twice = turnsOf(cross, [[500, 2000], [2000, 2000], [2000, 500], [2000, 2000], [3500, 2000]]).turns;
  assert.deepEqual(twice.map(t => t.kind), ['left', 'left']);
}
// Another path running beside the route has junctions of its own.
{
  const beside = [[[500, 2000], [3500, 2000]], [[500, 2025], [2000, 2025], [3500, 2025]], [[2000, 2025], [2000, 3500]]];
  assert.deepEqual(turnsOf(beside, [[500, 2000], [3500, 2000]]).turns, []);
  assert.deepEqual(turnsOf(beside, [[500, 2000], [3500, 2000]], { tolerance: 12 }).turns, []);
}
// A leg joined straight follows no path; tiles come in the route's order.
{
  const line = routeLine([{ coords: [at(500, 2000), at(2000, 2000)] , straight: true }, { coords: [at(2000, 2000), at(2000, 500)], straight: true }]);
  assert.deepEqual(routeTurns(buildGraph([tile(...cross)], 'hike'), line), []);
  const long = routeLine([{ coords: [at(500, 2000), at(9000, 2000)] }]);
  assert.deepEqual(lineTiles(long).map(t => t.x), [X, X + 1, X + 2]);
}

// --- The follower ------------------------------------------------------------------
const M = Math.PI / 180 * 6371008.8, LAT = 45.89, kx = M * Math.cos(LAT * Math.PI / 180);
const xy = (x, y) => [10.84 + x / kx, LAT + y / M];
// Samples every 25 m: 10 % up to the middle, then 10 % down; 1 m/s.
function plan(...points) {
  const parts = [{ coords: points.map(p => xy(...p)) }], { length } = routeLine(parts), samples = [];
  for (let d = 0; ; d += 25) { const a = Math.min(d, length); samples.push({ at: a, ele: 500 + Math.min(a, length - a) / 10, t: a }); if (d >= length) break; }
  return { parts, samples };
}
function walk(follower, points, { step = 5, accuracy = 6, start = 0, noise = 0 } = {}) {
  const events = []; let time = start, state, seed = 7;
  const random = () => ((seed = seed * 16807 % 2147483647) / 2147483647 - .5) * 2 * noise;
  const line = routeLine([{ coords: points.map(p => xy(...p)) }]);
  for (let d = 0; d <= line.length + step; d += step) { const [lon, lat] = pointAt(line, d); const r = follower.fix([lon + random() / kx, lat + random() / M], accuracy, time, 1.2); state = r.state; events.push(...r.events.map(e => ({ ...e, state }))); time += 4000; }
  return { state, events, time, types: events.map(e => e.type) };
}
const turn = (where, kind = 'left', angle = -90) => ({ at: where, kind, angle, lon: 0, lat: 0 });

// Along the route: the turn is told in time with its distance, climb and time; then the arrival.
{
  const follower = new Follower(plan([0, 0], [1000, 0], [1000, 1000]), { turns: [turn(1000), turn(1020, 'right', 90)] });
  const first = follower.fix(xy(0, 3), 6, 0).state;
  near(first.next.distance, 1000, 5); near(first.next.up, 100, 2, 'Climb to the turn'); assert.equal(first.next.down, 0); near(first.next.seconds, 1000, 5, 'Time to the turn');
  near(first.left.distance, 2000, 5); near(first.left.down, 100, 2); near(first.left.seconds, 2000, 5);
  const { events, types, state } = walk(follower, [[0, 0], [1000, 0], [1000, 1000]], { noise: 5, start: 4000 });
  assert.deepEqual(types, ['turn', 'arrived'], 'Each turn once; the second is told with the first');
  near(events[0].turn.distance, 40, 12); assert.equal(events[0].turn.then.kind, 'right'); assert.equal(state.phase, 'arrived');
}
// Turns that arrive after a fix are shown without waiting for the next one.
{
  const follower = new Follower(plan([0, 0], [1000, 0], [1000, 1000]));
  assert.equal(follower.fix(xy(0, 0), 6, 0).state.next, null);
  follower.setTurns([turn(1000)]); near(follower.state.next.distance, 1000, 5); assert.equal(follower.state.phase, 'on');
}
// Off the route: only after a while, with the way back; and the return.
{
  const follower = new Follower(plan([0, 0], [2000, 0]));
  walk(follower, [[0, 0], [500, 0]]);
  assert.deepEqual(follower.fix(xy(500, 200), 8, 1e6).events, [], 'One bad fix is not leaving the route');
  assert.deepEqual(follower.fix(xy(505, 0), 8, 1e6 + 4000).events, []);
  const away = walk(follower, [[500, 0], [500, 160]], { start: 2e6 });
  assert.deepEqual(away.types, ['off', 'further'], 'Told again a minute later, once farther away'); assert.equal(away.state.phase, 'off'); near(away.state.away, 160, 6); near(away.state.at, 500, 40); near(away.state.direction, 180, 2, 'Direction of the route');
  assert.deepEqual(walk(follower, [[500, 160], [600, 0], [700, 0]], { start: 3e6 }).types, ['on']);
  assert.deepEqual(walk(follower, [[700, 0], [700, 300]], { start: 4e6, accuracy: 200 }).types, [], 'Very uncertain positions raise no alarm');
}
// The same path there and back, a loop, and joining on the way.
{
  const follower = new Follower(plan([0, 0], [1000, 0], [0, 0]));
  const out = walk(follower, [[0, 0], [600, 0]]); near(out.state.at, 600, 10);
  const back = walk(follower, [[600, 0], [1000, 0], [400, 0]], { start: out.time, noise: 4 }); near(back.state.at, 1600, 12, 'On the way back'); assert.deepEqual(back.types, []);
  const loop = new Follower(plan([0, 0], [500, 0], [500, 500], [0, 500], [0, 0]));
  near(loop.fix(xy(0, 0), 6, 0).state.at, 0, 1, 'A loop starts at its start');
  assert.deepEqual(walk(loop, [[0, 0], [500, 0], [500, 500], [0, 500], [0, 0]], { noise: 4, start: 1000 }).types, ['arrived']);
  const joining = new Follower(plan([0, 0], [2000, 0]));
  assert.equal(joining.fix(xy(800, 300), 8, 0).state.phase, 'approach');
  const joined = walk(joining, [[800, 300], [800, 0], [900, 0]]); assert.deepEqual(joined.types, ['joined']); near(joined.state.at, 900, 6);
}
// Going back along the route is said once; a restart goes on from where you were.
{
  const follower = new Follower(plan([0, 0], [2000, 0]));
  walk(follower, [[0, 0], [600, 0]]);
  const back = walk(follower, [[600, 0], [300, 0]], { start: 1e6 }); assert.deepEqual(back.types, ['back']); near(back.state.at, 300, 6);
  const again = new Follower(plan([0, 0], [1000, 0], [0, 0]), { at: 1600, place: xy(400, 0) });
  near(again.fix(xy(395, 0), 8, 0).state.at, 1605, 2);
}
// Where a track has a hole no alarm is raised; straight legs are followed loosely.
{
  const parts = [{ coords: [xy(0, 0), xy(500, 0)] }, { coords: [xy(500, 400), xy(1000, 400)], gap: true }];
  const samples = [0, 250, 500, 750, 1000].map(d => ({ at: d, ele: null, t: d }));
  const follower = new Follower({ parts, samples });
  const hole = walk(follower, [[0, 0], [500, 0], [500, 400], [800, 400]]); assert.deepEqual(hole.types, ['joined']); near(hole.state.at, 800, 6);
  assert.equal(hole.state.left.up, null, 'No climb without elevations');
  const loose = new Follower({ parts: [{ coords: [xy(0, 0), xy(1000, 0)], straight: true }], samples });
  assert.deepEqual(walk(loose, [[0, 0], [300, 100], [600, 0]]).types, ['joined']);
}
near(bearing([10, 46], [10, 47]), 0, .01); near(bearing([10, 46], [11, 46]), 90, .5);
console.log('Following a route: junctions, turns, position, warnings and arrival passed.');

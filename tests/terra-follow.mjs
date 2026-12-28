// Following a route in Terra: the junctions found in the map tiles, and the
// follower's position along the route, figures and warnings.
import assert from 'node:assert/strict';
import { layer } from './terra-fixtures.mjs';
import { decodeTransportation, buildGraph, toLonLat } from '../terra/route-graph.js';
import { routeLine, pointAt, lineTiles, routeTurns, turnKind, bearing } from '../terra/follow-turns.js';
import { Follower } from '../terra/follow.js';
import { wayBack, backTurns } from '../terra/follow-back.js';
import { paceFactor, nextSunset, lookAhead, isNews, positionEvery, riskAhead } from '../terra/follow-ahead.js';
import { routePoints } from '../terra/route-weather.js';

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
// A real crossing (46.2082 N, 10.8010 E, in metres): a path joins the route from
// the right between two of its vertices, where it bends left; the next one 30 m on.
{
  const m = list => list.map(([x, y]) => [Math.round(2000 + x / .413), Math.round(2000 - y / .413)]);
  const way = m([[46.2, 95.2], [32.5, 79.9], [17.6, 65.5], [11.9, 63.4], [6.5, 51.8], [3.6, 47.7], [-5.1, 43.2], [-8.4, 39], [-11.7, 21.7], [-9.2, 18], [1.5, 7.6], [7.7, 3.5], [15.6, -11.4], [16.8, -20.1], [14.8, -26.7], [7.7, -32.9], [-1.4, -38.2], [-18.3, -54]]);
  const west = m([[-10.5, 25.8], [-17.1, 22.9], [-36.9, 27], [-72.9, 10.1]]), east = m([[80.9, -10.6], [52.8, -15.5], [41.2, -18], [32.9, -12.6], [23.4, -1.9], [12.3, 7.6], [7.7, 3.5]]);
  const { turns } = turnsOf([way, west, east], way);
  assert.deepEqual(turns.map(t => t.kind), ['slight-left', 'keep-right']); near(turns[1].at - turns[0].at, 31, 3);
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

// --- The way back to the route --------------------------------------------------------
{
  const UNIT = routeLine([{ coords: [at(1000, 2000), at(2000, 2000)] }]).length / 1000;
  const back = (ways, points, left, place, { avoid = [], ...options } = {}) => {
    const line = routeLine([{ coords: points.map(p => at(...p)) }]), graph = () => buildGraph([tile(...ways)], 'hike', avoid);
    const found = wayBack(graph(), line, left * UNIT, at(...place), options);
    return found?.coords ? { ...found, turns: backTurns(graph(), line, found, options) } : found;
  };
  // The junction missed (the route turned right): back to it, then left.
  const missed = back(cross, [[500, 2000], [2000, 2000], [2000, 3500]], 1500, [2300, 2010]);
  near(missed.length, 300 * UNIT, 2); near(missed.rejoin, 1500 * UNIT, 8); assert.deepEqual(missed.turns.map(t => t.kind), ['left']); near(missed.turns[0].at, missed.length, 2);
  // On the route's own way, or with no way near, or none that leads there.
  assert.deepEqual(back(cross, [[500, 2000], [3500, 2000]], 500, [1000, 2100]), { direct: true });
  assert.equal(back(cross, [[500, 2000], [2000, 2000], [2000, 3500]], 1500, [2800, 2800]), null);
  assert.equal(back([...cross, [[2500, 2500], [3000, 2500]]], [[500, 2000], [2000, 2000], [2000, 3500]], 1500, [2700, 2500]), null);
  // A shortcut that meets the route again: on along it when little is left out.
  const ladder = [[[500, 2000], [2000, 2000], [3500, 2000]], [[1000, 2000], [1000, 2300], [2000, 2300], [2000, 2000]]];
  const ahead = back(ladder, [[500, 2000], [2000, 2000], [3500, 2000]], 500, [1300, 2300]);
  near(ahead.rejoin, 1500 * UNIT, 8); near(ahead.length, 1000 * UNIT, 3); assert.deepEqual(ahead.turns.map(t => t.kind), ['right']);
  // (Refused where it meets the route, it is not taken further along it either.)
  near(back(ladder, [[500, 2000], [2000, 2000], [3500, 2000]], 500, [1700, 2300]).rejoin, 500 * UNIT, 8);
  // A short cut across a long loop would leave most of it out: back instead.
  const loop = [[500, 2000], [1500, 2000], [1500, 500], [2500, 500], [2500, 2000], [3500, 2000]];
  const kept = back([loop, [[1500, 2000], [2500, 2000]]], loop, 1000, [2100, 2000]);
  near(kept.rejoin, 1000 * UNIT, 8); near(kept.length, 600 * UNIT, 3);
  // There and back on one path: the way out, not the way home past the summit.
  const summit = back([[[500, 2000], [3500, 2000]], [[1500, 2000], [1500, 3000]]], [[500, 2000], [2500, 2000], [500, 2000]], 1000, [1500, 2300]);
  near(summit.rejoin, 1000 * UNIT, 8);
  // Not through a place marked as closed.
  const closed = at(1850, 2300), open = back(ladder, [[500, 2000], [2000, 2000], [3500, 2000]], 500, [1300, 2300], { avoid: [closed] });
  near(open.rejoin, 500 * UNIT, 8); near(open.length, 600 * UNIT, 3);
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
  assert.deepEqual(types, ['turn', 'turn', 'turn', 'arrived'], 'Told ahead (the second with the first), then each at its place');
  near(events[0].turn.distance, 78, 12); assert.deepEqual(events.slice(1, 3).map(e => [e.now, e.turn.kind]), [[true, 'left'], [true, 'right']]); near(events[1].turn.distance, 12, 10); assert.equal(events[0].turn.then.kind, 'right'); assert.equal(state.phase, 'arrived');
}
// Seen late (the phone was off), a turn is told at once, and not again; a
// glitch in the speed does not tell it earlier.
{
  const follower = new Follower(plan([0, 0], [1000, 0], [1000, 1000]), { turns: [turn(1000)] });
  assert.deepEqual(follower.fix(xy(860, 0), 6, 0, 9).events.map(e => e.type), ['joined']);
  const late = follower.fix(xy(970, 0), 6, 30000, 1.2).events; assert.equal(late[0].type, 'turn'); near(late[0].turn.distance, 30, 1);
  assert.deepEqual(follower.fix(xy(990, 0), 6, 40000, 1.2).events, []);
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

// --- What lies ahead ------------------------------------------------------------------
{
  const H = 3600e3, min = 60e3, noon = Date.UTC(2026, 5, 21, 12), sunset = nextSunset(noon, 45.89, 10.84);
  // Riva del Garda, 21 June: 21:09 local time (flat horizon 21:06 to 21:12).
  near(sunset, Date.UTC(2026, 5, 21, 19, 9), 4 * min, 'Sunset'); assert.equal(nextSunset(sunset + H, 45.89, 10.84), null); assert.equal(nextSunset(noon, 75, 10), null, 'Midnight sun');
  // 14.4 km at 1 m/s: four hours.
  const route = plan([0, 0], [14400, 0]); route.samples = route.samples.map(s => ({ ...s, lat: LAT, lon: 10.84 + s.at / kx }));
  const on = (at, options) => { const f = new Follower(route, { at, place: xy(at, 0), ...options }); return f; };
  const f = on(3600);
  near(paceFactor(f, { time: noon - H, at: 0 }, noon), 1, .01); near(paceFactor(f, { time: noon - 2 * H, at: 0 }, noon), 1.5, .01, 'Slower than planned'); assert.equal(paceFactor(f, null, noon), 1);
  const began = time => ({ time, at: 0 });
  assert.deepEqual(lookAhead(f, { began: began(noon - H), now: noon }), [], 'Back long before sunset');
  // Three hours to go, two hours of light: an hour late; turn around in half an hour.
  const now = sunset - 2 * H, [dark] = lookAhead(f, { began: began(now - H), now });
  assert.equal(dark.key, 'dark'); near(dark.late, H, 3 * min); near(dark.turnBack, now + H / 2, 2 * min);
  assert.equal(lookAhead(f, { began: { time: now, at: 3600 }, now })[0].turnBack, null, 'The start is not where you began');
  assert.equal(lookAhead(f, { began: began(sunset - 1.2 * H), now: sunset - .2 * H })[0].turnBack, null, 'Too late to be back');
  assert.deepEqual(lookAhead(f, { began: began(sunset), now: sunset + H }), [], 'Started in the dark: not told');
  // Rain from 15:00 UTC: met on the way, at your pace; not once it is behind you.
  const points = routePoints(route.samples), t0 = Date.UTC(2026, 5, 21) / 1000, time = Array.from({ length: 48 }, (_, i) => t0 + i * 3600);
  const wet = points.map(() => ({ time, fetched: noon, elevation: 500, temperature: time.map(() => 15), precipitation: time.map((_, i) => i >= 15 ? 3 : 0), precipitationProbability: time.map(() => 0), code: time.map((_, i) => i >= 15 ? 63 : 1), gusts: time.map(() => 10) }));
  const [rain, ...others] = lookAhead(f, { began: began(noon - H), now: noon, points, forecasts: wet });
  assert.equal(rain.key, 'rain'); assert.ok(rain.time > noon + 1.9 * H && rain.time <= noon + 3 * H, new Date(rain.time).toISOString()); assert.deepEqual(others, []);
  assert.deepEqual(lookAhead(on(12600), { began: began(noon - 3.5 * H), now: noon, points, forecasts: wet }), []);
  assert.deepEqual(lookAhead(f, { began: began(noon - H), now: noon, points, forecasts: points.map(() => null) }), []);
  // Told again only when clearly worse.
  assert.ok(isNews(rain)); assert.ok(!isNews({ ...rain, time: rain.time - 30 * min }, rain)); assert.ok(isNews({ ...rain, time: rain.time - H }, rain));
  assert.ok(!isNews({ ...dark, late: dark.late + 20 * min }, dark)); assert.ok(isNews({ ...dark, late: dark.late + 40 * min }, dark));
  // The position: seldom on the way, always near a turn or the end, and in doubt.
  const g = on(1000, { turns: [turn(2000)] }), go = x => g.fix(xy(x, 0), 6, x * 1000, 1.2);
  go(1005); assert.equal(positionEvery(g), 30000); go(1870); assert.equal(positionEvery(g), 0); go(2050); assert.equal(positionEvery(g), 30000);
  go(1700); assert.equal(positionEvery(g, null, { mode: 'bike' }), 0); go(14350); assert.equal(positionEvery(g), 0);
  const lost = on(1000); lost.fix(xy(1000, 0), 6, 0); lost.fix(xy(1000, 80), 6, 30000); assert.equal(positionEvery(lost), 0, 'Off the route? Look again at once');
  for (const s of [35, 41]) lost.fix(xy(1000, 200), 6, s * 1000); assert.equal(lost.state.phase, 'off'); assert.equal(positionEvery(lost), 30000);
}

// Avalanche terrain: told once ahead of a stretch, or in it; again only where it is worse.
{
  const list = [{ from: 1000, to: 1200, cls: 1 }, { from: 1300, to: 1400, cls: 1 }, { from: 1500, to: 1600, cls: 2 }, { from: 3000, to: 3000, cls: 1 }], told = [];
  const at = d => { const r = riskAhead(list, d, told); return r && [r.risk.from, r.distance, r.news]; };
  assert.equal(at(800), null); assert.deepEqual(at(850), [1000, 130, true]); assert.deepEqual(at(1100), [1000, 0, false]);
  assert.deepEqual(at(1250), [1300, 30, false], 'The next one soon after is not told again'); assert.deepEqual(at(1410), [1300, 0, false]);
  assert.deepEqual(at(1450), [1500, 30, true], 'but a worse one is'); assert.equal(at(1700), null); assert.deepEqual(at(3000), [3000, 0, true]);
  assert.equal(riskAhead(null, 0, []), null);
}

console.log('Following a route: junctions, turns, position, warnings and arrival passed.');

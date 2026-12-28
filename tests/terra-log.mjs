// Terra's position log (fixes taken only while the app is open) and the
// statistics of tracks with times (speeds, climbing rates, pace).
import assert from 'node:assert/strict';
import { addFix, settle, validLog, trips, removeTrip, joinTrips, logGpx, distance, fixesKey, LOG_LIMIT } from '../terra/position-log.js';
import { planPairs, assemble, believable, despike, skippable, fitTrace, waypointsOf, moveWaypoint, insertWaypoint, removeWaypoint, setStraight, editableStretch, extendWaypoints } from '../terra/log-trace.js';
import { timedStretches, trackStats, nearestPace } from '../terra/track-stats.js';
import { resample, walkingSeconds, lineLength } from '../terra/route-profile.js';

const T0 = Date.UTC(2026, 6, 4, 6, 0), MIN = 60000;
const fix = (minutes, dLat, accuracy = 10) => ({ time: T0 + minutes * MIN, lon: 10.8, lat: 45.9 + dLat, accuracy });
const add = (log, f, explicit = false) => addFix(log, f, { explicit, trip: T0 });

// While a route is followed: a point every half minute, but none that only
// repeats the straight line between its neighbours.
{
  const M = 111195, k = Math.cos(45.9 * Math.PI / 180), T = T0;
  const go = (log, minutes, east, north, options = {}) => addFix(log, { time: T0 + minutes * MIN, lon: 10.8 + east / M / k, lat: 45.9 + north / M, accuracy: 8 }, { trip: T, dense: true, ...options });
  let log = go([], 0, 0, 0).log, result;
  ({ log, result } = go(log, .2, 30, 0)); assert.equal(result, 'recent', 'too soon');
  ({ log, result } = go(log, .5, 5, 0)); assert.notEqual(result, 'added', 'not moved');
  for (let i = 1; i <= 8; i++) log = go(log, i / 2, 40 * i, i % 2 ? 3 : 0).log;
  assert.deepEqual(log.map(e => (e[0] - T) / MIN), [0, 2, 4], 'straight: one every two minutes');
  // A bend stays, and so does a point you asked for.
  log = go(log, 4.5, 320, 40).log; log = go(log, 5, 320, 80).log; log = go(log, 5.5, 280, 80).log; log = go(log, 6, 240, 80).log;
  assert.deepEqual(log.map(e => (e[0] - T) / MIN), [0, 2, 4, 5, 6]);
  assert.equal(go(log, 6.5, 200, 80).log.length, 5); assert.equal(go(log, 6.5, 200, 80, { keep: log.at(-1)[0] }).log.length, 6);
  // A track edited meanwhile goes on: only the last point is ever replaced.
  const next = go(log, 6.5, 200, 80).log; assert.deepEqual(next.slice(0, -1), log.slice(0, -1));
}

// A point that turns out to have been off gives its place to the next good fix;
// a real side trip, a pause's first point and one you asked for stay.
{
  const M = 111195, k = Math.cos(45.9 * Math.PI / 180);
  const go = (log, seconds, east, north, accuracy = 8, options = {}) => addFix(log, { time: T0 + seconds * 1000, lon: 10.8 + east / M / k, lat: 45.9 + north / M, accuracy }, { trip: T0, dense: true, ...options });
  const off = go(go([], 0, 0, 0).log, 60, 60, 200, 20).log; assert.equal(off.length, 2);
  const fixed = go(off, 80, 80, 0); assert.equal(fixed.result, 'improved'); assert.equal(fixed.log.length, 2); assert.equal(fixed.log[1][0], T0 + 80000);
  assert.equal(go(off, 80, 80, 0, 30).log, off, 'Not for a worse fix'); assert.equal(go(off, 80, 80, 0, 8, { keep: off[1][0] }).log, off);
  assert.equal(go(off, 160, 80, 0).log.length, 3, 'Walked back in time: you were there');
  const right = go(go([], 0, 0, 0).log, 60, 60, 0).log; assert.equal(go(right, 80, 80, 200).log, right, 'The new fix is the one that is off');
}

// Throttling: explicit fixes once moved beyond the noise or after a minute;
// while following, after 2 min if moved, after 15 min if not.
{
  const T = T0;
  let { log, result } = add([], fix(0, 0, 65), true);
  assert.equal(result, 'inaccurate', 'never worse than ± 50 m'); assert.equal(log.length, 0);
  ({ log, result } = add(log, fix(0, 0, 40), true)); assert.equal(result, 'added');
  assert.equal(log[0][4], T, 'trip id'); assert.equal(log[0][5], 0);
  // A clearly better fix moments later replaces it; a similar one does not.
  ({ log, result } = add(log, fix(.5, 0, 8))); assert.equal(result, 'improved'); assert.equal(log.length, 1); assert.equal(log[0][3], 8);
  let outcome = add(log, fix(.7, 0, 7), true); assert.equal(outcome.result, 'same', 'asked for, but not moved');
  assert.ok(outcome.moved < 1 && outcome.seconds === 12 && outcome.noise === 25, 'says why');
  ({ log, result } = add(log, fix(.8, .0003), true)); assert.equal(result, 'added', 'asked for and moved 33 m');
  ({ log, result } = add(log, fix(1.5, .002))); assert.equal(result, 'recent', 'under two minutes');
  ({ log, result } = add(log, fix(3, .002))); assert.equal(result, 'added', 'moved 190 m in over 2 min');
  ({ log, result } = add(log, fix(8, .0021))); assert.equal(result, 'recent', 'not moved');
  ({ log, result } = add(log, fix(8, .0021), true)); assert.equal(result, 'added', 'asked for');
  ({ log, result } = add(log, fix(24, .0021))); assert.equal(result, 'added', 'a quarter of an hour later');
  ({ log, result } = add(log, fix(20, .003))); assert.equal(result, 'old');
  // After a pause: the first fix is added however close, and marked.
  ({ log, result } = addFix(log, fix(24.2, .0021), { trip: T, gap: true })); assert.equal(result, 'added'); assert.equal(log.at(-1)[5], 1);
  // A new trip starts with its first fix.
  ({ log, result } = addFix(log, fix(24.4, .0021), { trip: T + 1 })); assert.equal(result, 'added');
  assert.equal(log.length, 7);
  assert.deepEqual(validLog([...log, ['x'], [1, 200, 0]]), log);
  assert.ok(validLog(Array.from({ length: LOG_LIMIT + 5 }, (_, i) => [i, 10, 45, 5, 0])).length === LOG_LIMIT);
  const list = trips(log);
  assert.deepEqual(list.map(t => [t.id, t.fixes.length, t.pauses]), [[T, 6, 1], [T + 1, 1, 0]]);
  // Join and split again by removing.
  const joined = joinTrips(log, list[0], list[1]);
  assert.deepEqual(trips(joined).map(t => [t.fixes.length, t.pauses]), [[7, 2]]);
  // The time paused: from the last fix before each pause to the first after it.
  assert.equal(list[0].paused, .2 * MIN);
  assert.equal(trips(joined)[0].paused, .4 * MIN, 'the time between joined trips counts as a pause');
  assert.equal(removeTrip(log, list[1]).length, 6);
  // A kept track is reused only for the same fixes: a join, a new or improved fix changes the key.
  const key = fixesKey(list[0].fixes);
  assert.equal(fixesKey(trips(log)[0].fixes), key, 'same fixes, same key');
  assert.match(key, /^6:[0-9a-z]+$/);
  assert.notEqual(fixesKey(trips(joined)[0].fixes), key, 'joined');
  assert.notEqual(fixesKey(list[0].fixes.slice(0, -1)), key, 'one fix fewer');
  const moved = list[0].fixes.map((e, i) => i === 2 ? [e[0], e[1], e[2] + 1e-5, e[3], e[4], e[5]] : e);
  assert.notEqual(fixesKey(moved), key, 'a fix improved in place');
  const accuracy = list[0].fixes.map(e => [e[0], e[1], e[2], 99, e[4], e[5]]);
  assert.equal(fixesKey(accuracy), key, 'accuracy alone does not change the track');
}

// Older logs without trips: one per day, split after four hours without fixes.
{
  const dayOf = t => new Date(t).toISOString().slice(0, 10);
  const log = validLog([[T0, 10, 45, 5], [T0 + 60 * MIN, 10.01, 45, 5], [T0 + 6 * 60 * MIN, 10.02, 45, 5], [T0 + 26 * 60 * MIN, 10, 45, 5]], { dayOf });
  const list = trips(log);
  assert.deepEqual(list.map(t => t.fixes.length), [2, 1, 1]);
  near(list[0].straight, distance(log[0], log[1]), 1e-6);
  assert.equal(removeTrip(log, list[0]).length, 2);
  const text = logGpx(list);
  assert.equal((text.match(/<trkseg>/g) || []).length, 3);
  assert.ok(text.includes('<time>2026-07-04T06:00:00.000Z</time>'));
}

// Waiting for a settled position: the best fix, at once within 10 m, after 15 s within 50 m.
{
  const at = (s, accuracy) => ({ time: T0 + s * 1000, accuracy }), now = s => T0 + s * 1000;
  let step = settle(null, at(0, 65), now(0));
  assert.ok(!step.take && step.waiting.best.accuracy === 65);
  step = settle(step.waiting, at(5, 30), now(5)); assert.ok(!step.take, 'not good enough yet');
  step = settle(step.waiting, at(8, 35), now(8)); assert.equal(step.waiting.best.accuracy, 30, 'keeps the best');
  const timed = settle(step.waiting, null, now(16)); assert.equal(timed.take.accuracy, 30, 'after 15 s the best within 50 m');
  assert.equal(settle(step.waiting, at(9, 6), now(9)).take.accuracy, 6, 'at once when good');
  const poor = settle(settle(null, at(0, 80), now(0)).waiting, null, now(40));
  assert.ok(!poor.take && poor.waiting, 'never worse than 50 m: keeps waiting');
  assert.equal(settle(settle(null, at(0, 15), now(0)).waiting, at(70, 45), now(70)).take.accuracy, 45, 'a best over a minute old is forgotten');
}

// The track between fixes: routed legs joined at the trail; nothing is cut from them.
const fakeRouter = legs => {
  const key = (a, b) => `${a[1]},${a[2]}|${b[1]},${b[2]}`, asked = [];
  const leg = (a, b) => { asked.push(key(a, b)); const coords = legs[key(a, b)]; return coords ? { coords, length: lineLength(coords) } : { error: 'no route' }; };
  return { asked, routeAll: async pairs => { for (const p of pairs) if (p.route && !p.leg) p.leg = leg(p.a, p.b); }, routeOne: async (a, b) => leg(a, b) };
};
{
  const E = 10.8, N = 45.9, f = (min, lon, lat, acc = 10, gap = 0) => [T0 + min * MIN, lon, lat, acc, T0, gap];
  const leg = coords => ({ coords, length: lineLength(coords) });
  // Three fixes along a street; the middle one 33 m up a side street.
  const fixes = [f(0, E, N + .0001), f(2, E + .001, N + .0003), f(4, E + .002, N - .0001), f(5, E + .00201, N - .0001), f(10, E + .2, N), f(60, E + .2, N + .001, 10, 1)];
  const pairs = planPairs(fixes, 12);
  assert.deepEqual(pairs.map(p => p.route ? 'route' : p.stay ? 'stay' : p.ride ? 'ride' : 'gap'), ['route', 'route', 'stay', 'ride', 'gap']);
  pairs[0].leg = leg([[E, N], [E + .001, N], [E + .001, N + .0003]]);
  pairs[1].leg = leg([[E + .001, N + .0003], [E + .001, N], [E + .002, N]]);
  const { segments, joined, guessed, rides } = assemble(pairs, 12);
  assert.equal(guessed, 0); assert.equal(rides, 1);
  assert.equal(segments.length, 1); assert.deepEqual(joined, [false]);
  assert.deepEqual(segments[0].map(c => [c[0], c[1]]), [[E, N], [E + .001, N], [E + .001, N + .0003], [E + .001, N], [E + .002, N], [E + .002, N]], 'starts on the street, not at the fix; nothing cut; ends with the stay');
  assert.equal(segments[0][2][3], T0 + 2 * MIN, 'the fix has its time where the legs meet');
  assert.equal(segments[0].at(-1)[3], T0 + 5 * MIN);
  // A long detour is drawn straight.
  const far = planPairs([f(0, E, N), f(10, E, N + .001)], 12);
  far[0].leg = leg([[E, N], [E + .01, N], [E + .01, N + .001], [E, N + .001]]);
  assert.equal(assemble(far, 12).guessed, 1);
}
// Fixes that do not fit are left out and the trip routed again without them.
{
  const E = 10.8, N = 45.9, f = (min, lon, lat, acc = 10) => [T0 + min * MIN, lon, lat, acc, T0, 0];
  const k = (a, b) => `${a[1]},${a[2]}|${b[1]},${b[2]}`;
  // The middle fix 33 m up a side street (± 10 m): the route without it passes 33 m away.
  const side = [f(0, E, N), f(2, E + .001, N + .0003), f(4, E + .002, N)];
  const router = fakeRouter({
    [k(side[0], side[1])]: [[E, N], [E + .001, N], [E + .001, N + .0003]],
    [k(side[1], side[2])]: [[E + .001, N + .0003], [E + .001, N], [E + .002, N]],
    [k(side[0], side[2])]: [[E, N], [E + .001, N], [E + .002, N]],
  });
  const fitted = await fitTrace(side, 12, router);
  assert.deepEqual(fitted.skipped, [1], 'the side-street fix is left out');
  assert.deepEqual(fitted.pairs.map(p => p.i), [2], 'one leg from the first fix to the last');
  assert.ok(assemble(fitted.pairs, 12).segments[0].every(c => c[1] === N), 'the line stays on the street');
  assert.ok(fitted.routed.some(p => p.a === side[0] && p.b === side[2]), 'the leg skipping it is kept');
  // A walk 333 m up and back (the fix at the end): the route without it passes far away. Kept.
  const walk = [f(0, E, N), f(10, E, N + .003), f(20, E + .0005, N)];
  const there = await fitTrace(walk, 12, fakeRouter({
    [k(walk[0], walk[1])]: [[E, N], [E, N + .003]], [k(walk[1], walk[2])]: [[E, N + .003], [E, N], [E + .0005, N]], [k(walk[0], walk[2])]: [[E, N], [E + .0005, N]],
  }));
  assert.deepEqual(there.skipped, []);
  // Matched to a lane 120 m north, up one way and down another, the fix on the street: left out.
  const lane = [f(0, E, N), f(3, E + .002, N + .0001), f(6, E + .004, N)];
  const lanes = { [k(lane[0], lane[1])]: [[E, N], [E + .0018, N], [E + .0019, N + .0011], [E + .002, N + .0011]], [k(lane[1], lane[2])]: [[E + .002, N + .0011], [E + .0021, N + .0011], [E + .0022, N + .00002], [E + .004, N]], [k(lane[0], lane[2])]: [[E, N], [E + .004, N]] };
  assert.deepEqual((await fitTrace(lane, 12, fakeRouter(lanes))).skipped, [1], 'the lanes are left out');
  // The same with the fix up there (you went there): kept.
  const went = [lane[0], f(3, E + .002, N + .0011), lane[2]];
  assert.deepEqual((await fitTrace(went, 12, fakeRouter({ [k(went[0], went[1])]: lanes[k(lane[0], lane[1])], [k(went[1], went[2])]: lanes[k(lane[1], lane[2])], [k(went[0], went[2])]: lanes[k(lane[0], lane[2])] }))).skipped, []);
  // A bend around a corner at the fix (11 m in, 28 m out, the ends 37 m apart) does not even raise a doubt.
  const x = m => E + m / 77500, y = m => N + m / 111200;
  const bend = [f(0, x(-27), y(-137)), f(3, x(0), y(0), 5), f(6, x(22), y(163))];
  const corner = fakeRouter({ [k(bend[0], bend[1])]: [[x(-27), y(-137)], [x(11), y(-18)], [x(6), y(-10)], [x(5), y(-7)], [x(-2), y(-3)]], [k(bend[1], bend[2])]: [[x(-2), y(-3)], [x(-6), y(-1)], [x(-16), y(6)], [x(-14), y(15)], [x(-12), y(22)], [x(-2), y(41)], [x(22), y(163)]] });
  const round = await fitTrace(bend, 12, corner);
  assert.deepEqual(round.skipped, []); assert.equal(corner.asked.length, 2, 'no leg skipping it asked for');
  assert.ok(assemble(round.pairs, 12).segments[0].some(c => Math.abs(c[0] - x(-16)) < 1e-9), 'the track goes round the corner');
  // A waypoint placed by hand is never left out.
  const hand = [side[0], [...side[1].slice(0, 3), 0, T0, 0, 0], side[2]];
  assert.deepEqual((await fitTrace(hand, 12, fakeRouter({ [k(hand[0], hand[1])]: [[E, N], [E + .001, N], [E + .001, N + .0003]], [k(hand[1], hand[2])]: [[E + .001, N + .0003], [E + .001, N], [E + .002, N]], [k(hand[0], hand[2])]: [[E, N], [E + .002, N]] }))).skipped, []);
}

function near(a, b, tolerance) { assert.ok(Math.abs(a - b) <= tolerance, `${a} ≉ ${b} ± ${tolerance}`); }

// A synthetic day with hundreds of fixes: 2 h up 800 m (4 km), a 40 min break,
// 1 h 20 down. Elevation from a profile function of the distance.
{
  const up = 4000, down = 4000, total = up + down;
  const ele = d => d <= up ? 1000 + 800 * d / up : 1800 - 800 * (d - up) / down;
  // A straight line north; about 111 m per 0.001°.
  const at = d => [10.8, 45.9 + d / 111195];
  const times = []; // [distance, minutes]
  for (let m = 0; m <= 120; m += 1) times.push([up * m / 120, m]);
  for (let m = 121; m <= 160; m += 1) times.push([up, m]);
  for (let m = 161; m <= 240; m += 1) times.push([up + down * (m - 160) / 80, m]);
  assert.ok(times.length > 200);
  const coords = times.map(([d, m]) => [...at(d), null, T0 + m * MIN]);
  const length = lineLength(coords);
  const samples = resample(coords.map(c => c.slice(0, 2)), 25).map(s => ({ ...s, ele: ele(s.at) }));
  near(length, total, 2);
  const model = samples => walkingSeconds(samples, 'tobler-mod');
  const stretches = timedStretches([{ coords, samples }], model);
  assert.ok(stretches.length >= 45 && stretches.length <= 50, `${stretches.length} stretches of about 5 min`);
  const stats = trackStats(stretches);
  near(stats.breaks, 40 * 60, 5 * 60 + 1);
  near(stats.moving, 200 * 60, 5 * 60 + 1);
  near(stats.ascent, 400, 20);
  near(stats.descent, 600, 30);
  near(stats.speed, 8 / (200 / 60), .2);
  // Pace: the model's time over the time taken, on the moving stretches.
  const modelTime = model(samples.filter(s => s.at <= up)) + model(samples.filter(s => s.at >= up));
  near(stats.pace, modelTime / (200 * 60), .08);
  assert.equal(nearestPace(1.16, [.7, .8, .9, 1, 1.1, 1.2, 1.3, 1.4]), 1.2);
  assert.equal(nearestPace(2.5, [.7, 1, 1.4]), 1.4);
  assert.equal(nearestPace(NaN, [1]), null);
  // A car ride between fixes is transport, not walking.
  const ride = trackStats(timedStretches([{ coords: [[10.8, 45.9, null, T0], [10.8, 46.1, null, T0 + 20 * MIN]], samples: resample([[10.8, 45.9], [10.8, 46.1]], 100).map(s => ({ ...s, ele: 500 })) }], model));
  assert.equal(ride.moving, 0); assert.equal(ride.transport, 1200);
  // No times, no stretches.
  assert.equal(timedStretches([{ coords: coords.map(c => [c[0], c[1], null, null]), samples }], model).length, 0);
}
// Editing a rebuilt trip: the waypoints change, the line is traced again from them.
{
  const T = T0, at = (m, lon, lat, gap = 0) => [T + m * MIN, lon, lat, 10, T, gap];
  const fixes = [at(0, 10.8, 45.9), at(10, 10.81, 45.9), at(20, 10.82, 45.9), at(40, 10.83, 45.9, 1), at(50, 10.84, 45.9)];
  const list = waypointsOf(fixes);
  assert.deepEqual(list[0], [...fixes[0], 0], 'a seventh field: straight to the next');
  assert.notEqual(list[0], fixes[0]);
  // Moved by hand: keeps its time, accuracy 0 (placed exactly).
  const moved = moveWaypoint(list, 1, 10.8123456, 45.9011);
  assert.deepEqual(moved[1], [T + 10 * MIN, 10.812346, 45.9011, 0, T, 0, 0]);
  assert.deepEqual(list[1], [...fixes[1], 0], 'the list itself is not changed');
  // Added on stretch 2 (waypoint 1 → 2), a quarter of the way: the time in between.
  const added = insertWaypoint(setStraight(list, 2, true), 2, 10.812, 45.9005, .25);
  assert.equal(added.length, 6);
  assert.deepEqual(added[2], [T + 12.5 * MIN, 10.812, 45.9005, 0, T, 0, 1], 'joins on straight, like the stretch it split');
  assert.equal(added[1][6], 1);
  assert.equal(insertWaypoint(list, 3, 10.8, 45.9).length, 5, 'not across a pause');
  assert.ok(editableStretch(list, 2) && !editableStretch(list, 3) && !editableStretch(list, 0) && !editableStretch(list, 5));
  // Removed: not the ends; a pause it started moves on; the new stretch is straight only if both were.
  assert.equal(removeWaypoint(list, 0).length, 5); assert.equal(removeWaypoint(list, 4).length, 5);
  const gone = removeWaypoint(list, 3);
  assert.deepEqual(gone.map(f => f[5]), [0, 0, 0, 1]);
  assert.equal(removeWaypoint(setStraight(list, 2, true), 2)[1][6], 0);
  assert.equal(removeWaypoint(setStraight(setStraight(list, 2, true), 3, true), 2)[1][6], 1);
  // Straight by choice: never routed, never a ride, drawn from the track's end to the waypoint.
  const straight = setStraight(list, 2, true), pairs = planPairs(straight, 12);
  assert.deepEqual(pairs.map(p => [p.i, p.route ? 'route' : p.forced ? 'forced' : p.gap ? 'gap' : '?']), [[1, 'route'], [2, 'forced'], [3, 'gap'], [4, 'route']]);
  const far = setStraight(waypointsOf([at(0, 10.8, 45.9), at(1, 11.3, 45.9)]), 1, true);
  assert.ok(planPairs(far, 12)[0].forced, 'even faster than walking');
  const trail = (a, b) => ({ coords: [[a[1], a[2] + .0002], [(a[1] + b[1]) / 2, a[2] + .0003], [b[1], b[2] + .0002]] });
  for (const p of pairs) if (p.route) p.leg = trail(p.a, p.b);
  const result = assemble(pairs, 12, { stopEvery: 3600000 });
  assert.equal(result.straightened, 1); assert.equal(result.guessed, 0);
  const first = result.segments[0];
  assert.deepEqual(first.at(-1).slice(0, 2), [10.82, 45.9], 'the straight stretch ends at its waypoint');
  assert.deepEqual(first.at(-2).slice(0, 2), [10.81, 45.9002], 'and starts where the routed track was');
  // A waypoint placed by hand beside the trail (11 m): the line stays on the trail.
  const street = (a, b) => ({ coords: [[a[1], 45.9002], [(a[1] + b[1]) / 2, 45.9002], [b[1], 45.9002]] });
  const handTrace = (lat, legs = street) => {
    const pairs = planPairs(moveWaypoint(list, 1, 10.81, lat).slice(0, 3), 12);
    for (const p of pairs) p.leg = legs(p.a, p.b);
    return assemble(pairs, 12, { stopEvery: 3600000 });
  };
  const beside = handTrace(45.9001);
  assert.ok(beside.segments[0].every(c => c[1] === 45.9002), 'joins the trail, no spike out to it');
  assert.equal(beside.segments[0][2][3], T + 10 * MIN, 'the trail point there has its time');
  // Farther off (67 m): the line goes there and back.
  const off = handTrace(45.9008);
  assert.ok(off.segments[0].some(c => c[0] === 10.81 && c[1] === 45.9008 && c[3] === T + 10 * MIN), 'the line reaches the waypoint');
  // Never merged into a stay, even 5 m from the last point; the time next to it is not checked.
  const close = planPairs([at(0, 10.8, 45.9), [T + MIN, 10.80005, 45.9, 0, T, 0, 0]], 12);
  assert.ok(close[0].route);
  assert.ok(believable({ ...close[0], seconds: 1 }, { coords: [[10.8, 45.9], [10.80005, 45.9]], length: 4 }, 5), 'no speed check by a hand-placed point');
}
// Out-and-backs inside a routed leg (into a lane and straight back) go; hairpins stay.
{
  const E = 10.8, N = 45.9, x = m => E + m / 77500, y = m => N + m / 111200;
  const stub = [[x(0), y(0)], [x(20), y(0)], [x(20), y(15)], [x(21), y(15)], [x(21.5), y(1)], [x(40), y(0)]];
  const clean = despike(stub);
  assert.deepEqual(clean, [[x(0), y(0)], [x(20), y(0)], [x(40), y(0)]], 'the lane is gone');
  // A switchback: up 40 m, turn, back 40 m 8 m beside it.
  const hairpin = [[x(0), y(0)], [x(40), y(0)], [x(44), y(4)], [x(40), y(8)], [x(0), y(8)]];
  assert.equal(despike(hairpin).length, 5);
  // A long walk out and back is not a quirk to clean (over 100 m each way).
  const long = [[x(0), y(0)], [x(0), y(150)], [x(1), y(150)], [x(1), y(1)], [x(50), y(0)]];
  assert.equal(despike(long).length, 5);
}
// Left out when going through it is a detour and the route skipping it passes within its reach.
{
  const E = 10.8, N = 45.9, x = m => E + m / 77500, y = m => N + m / 111200;
  const leg = coords => ({ coords, length: lineLength(coords) });
  const across = leg([[x(0), y(0)], [x(200), y(0)]]);
  // Matched to a lane 60 m north: in and out along it.
  const inLeg = leg([[x(0), y(0)], [x(100), y(0)], [x(100), y(60)]]), outLeg = leg([[x(100), y(60)], [x(100), y(0)], [x(200), y(0)]]);
  const fixAt = (northM, accuracy) => [T0, x(100), y(northM), accuracy, T0, 0];
  assert.ok(skippable(fixAt(30, 35), inLeg, outLeg, across), '± 35 m, 30 m off the way on, 120 m detour');
  assert.ok(!skippable(fixAt(50, 10), inLeg, outLeg, across), 'a good fix 50 m off is kept');
  assert.ok(skippable(fixAt(30, 10), inLeg, outLeg, across), 'a good fix 30 m off, 120 m detour: left out');
  assert.ok(!skippable(fixAt(30, 0), inLeg, outLeg, across), 'a point placed by hand is kept');
  assert.ok(!skippable(fixAt(85, 35), inLeg, outLeg, across), 'far from the way on: you were there');
  assert.ok(!skippable(fixAt(30, 70), inLeg, outLeg, across), 'detour within twice its accuracy');
  assert.ok(!skippable(fixAt(30, 35), inLeg, outLeg, { error: 'x' }));
}
// An edit made while recording goes on as the trip grows.
{
  const T = T0, at = (m, lon, lat, accuracy = 10, gap = 0) => [T + m * MIN, lon, lat, accuracy, T, gap];
  const early = [at(0, 10.8, 45.9), at(10, 10.81, 45.9), at(20, 10.82, 45.9)];
  const edited = insertWaypoint(waypointsOf(early), 2, 10.815, 45.91, .5);
  const kept = { key: fixesKey(early), prior: fixesKey(early.slice(0, -1)), waypoints: edited };
  assert.deepEqual(extendWaypoints(kept, early), edited, 'not grown: the edit as it is');
  const grown = [...early, at(30, 10.83, 45.9), at(45, 10.84, 45.9, 10, 1)];
  const out = extendWaypoints(kept, grown);
  assert.equal(out.length, edited.length + 2);
  assert.deepEqual(out.slice(0, edited.length), edited, 'the detour stays');
  assert.deepEqual(out.at(-1), [...grown.at(-1), 0], 'then the fixes taken since, with their pauses');
  // The last fix replaced by a more accurate one moments later.
  const better = [...early.slice(0, -1), [T + 20.5 * MIN, 10.8201, 45.9, 4, T, 0], at(30, 10.83, 45.9)];
  const followed = extendWaypoints(kept, better);
  assert.deepEqual(followed.at(-2).slice(0, 4), better[2].slice(0, 4), 'the last waypoint follows it');
  assert.equal(followed.length, edited.length + 1);
  const moved = { ...kept, waypoints: moveWaypoint(edited, edited.length - 1, 10.825, 45.9) };
  assert.equal(extendWaypoints(moved, better).at(-2)[1], 10.825, 'unless it was moved by hand');
  // Changed otherwise (split, other fixes): not carried on.
  assert.equal(extendWaypoints(kept, early.slice(0, 2)), null);
  assert.equal(extendWaypoints(kept, [at(0, 10.7, 45.9), ...grown.slice(1)]), null);
  assert.equal(extendWaypoints({ ...kept, prior: undefined }, better), null, 'older records: only exact prefixes');
  assert.equal(extendWaypoints({ key: kept.key }, grown), null, 'not edited');
}
console.log('terra-log: ok');

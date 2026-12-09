// Terra's position log (fixes taken only while the app is open) and the
// statistics of tracks with times (speeds, climbing rates, pace).
import assert from 'node:assert/strict';
import { addFix, validLog, trips, removeTrip, joinTrips, logGpx, distance, LOG_LIMIT } from '../terra/position-log.js';
import { planPairs, assemble } from '../terra/log-trace.js';
import { timedStretches, trackStats, nearestPace } from '../terra/track-stats.js';
import { resample, walkingSeconds, lineLength } from '../terra/route-profile.js';

const T0 = Date.UTC(2026, 6, 4, 6, 0), MIN = 60000;
const fix = (minutes, dLat, accuracy = 10) => ({ time: T0 + minutes * MIN, lon: 10.8, lat: 45.9 + dLat, accuracy });
const add = (log, f, explicit = false) => addFix(log, f, { explicit, trip: T0 });

// Throttling: explicit fixes once moved beyond the noise or after a minute;
// while following, after 2 min if moved, after 15 min if not.
{
  const T = T0;
  let { log, result } = add([], fix(0, 0, 400), true);
  assert.equal(result, 'inaccurate'); assert.equal(log.length, 0);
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
  assert.equal(removeTrip(log, list[1]).length, 6);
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

// The track between fixes: routed legs joined at the trail, short spurs cut.
{
  const E = 10.8, N = 45.9, f = (min, lon, lat, acc = 10, gap = 0) => [T0 + min * MIN, lon, lat, acc, T0, gap];
  const leg = coords => ({ coords, length: lineLength(coords) });
  // Three fixes along a street; the middle one 33 m up a side street.
  const fixes = [f(0, E, N + .0001), f(2, E + .001, N + .0003), f(4, E + .002, N - .0001), f(5, E + .00201, N - .0001), f(10, E + .2, N), f(60, E + .2, N + .001, 10, 1)];
  const pairs = planPairs(fixes, 12);
  assert.deepEqual(pairs.map(p => p.route ? 'route' : p.stay ? 'stay' : p.ride ? 'ride' : 'gap'), ['route', 'route', 'stay', 'ride', 'gap']);
  pairs[0].leg = leg([[E, N], [E + .001, N], [E + .001, N + .0003]]);
  pairs[1].leg = leg([[E + .001, N + .0003], [E + .001, N], [E + .002, N]]);
  const { segments, joined, guessed, rides, cut } = assemble(pairs, 12);
  assert.equal(cut, 1, 'the spur up the side street is cut'); assert.equal(guessed, 0); assert.equal(rides, 1);
  assert.equal(segments.length, 1); assert.deepEqual(joined, [false]);
  assert.deepEqual(segments[0].map(c => [c[0], c[1]]), [[E, N], [E + .001, N], [E + .002, N], [E + .002, N]], 'starts on the street, not at the fix; ends with the stay');
  assert.equal(segments[0][1][3], T0 + 2 * MIN, 'the cut fix keeps its time at the junction');
  assert.equal(segments[0].at(-1)[3], T0 + 5 * MIN);
  // A long walk out and back is kept; a long detour is drawn straight.
  const out = planPairs([f(0, E, N), f(10, E, N + .003), f(20, E + .0005, N)], 12);
  out[0].leg = leg([[E, N], [E, N + .003]]); out[1].leg = leg([[E, N + .003], [E, N], [E + .0005, N]]);
  assert.equal(assemble(out, 12).cut, 0);
  const far = planPairs([f(0, E, N), f(10, E, N + .001)], 12);
  far[0].leg = leg([[E, N], [E + .01, N], [E + .01, N + .001], [E, N + .001]]);
  assert.equal(assemble(far, 12).guessed, 1);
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
console.log('terra-log: ok');

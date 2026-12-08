// Terra's position log (fixes taken only while the app is open) and the
// statistics of tracks with times (speeds, climbing rates, pace).
import assert from 'node:assert/strict';
import { addFix, validLog, trips, removeTrip, logGpx, distance, LOG_LIMIT } from '../terra/position-log.js';
import { timedStretches, trackStats, nearestPace } from '../terra/track-stats.js';
import { resample, walkingSeconds, lineLength } from '../terra/route-profile.js';

const T0 = Date.UTC(2026, 6, 4, 6, 0), MIN = 60000;
const fix = (minutes, dLat, accuracy = 10) => ({ time: T0 + minutes * MIN, lon: 10.8, lat: 45.9 + dLat, accuracy });
const add = (log, f, explicit = false) => addFix(log, f, { explicit });

// Throttling: explicit fixes always; while following, after 2 min if moved, after 15 min if not.
{
  let { log, result } = add([], fix(0, 0, 400), true);
  assert.equal(result, 'inaccurate'); assert.equal(log.length, 0);
  ({ log, result } = add(log, fix(0, 0, 40), true)); assert.equal(result, 'added');
  // A clearly better fix moments later replaces it; a similar one does not.
  ({ log, result } = add(log, fix(.5, 0, 8))); assert.equal(result, 'improved'); assert.equal(log.length, 1); assert.equal(log[0][3], 8);
  ({ log, result } = add(log, fix(.7, 0, 7))); assert.equal(result, 'same');
  ({ log, result } = add(log, fix(1.5, .002))); assert.equal(result, 'recent', 'under two minutes');
  ({ log, result } = add(log, fix(3, .002))); assert.equal(result, 'added', 'moved 220 m in 3 min');
  ({ log, result } = add(log, fix(8, .0021))); assert.equal(result, 'recent', 'not moved');
  ({ log, result } = add(log, fix(8, .0021), true)); assert.equal(result, 'added', 'asked for');
  ({ log, result } = add(log, fix(24, .0021))); assert.equal(result, 'added', 'a quarter of an hour later');
  ({ log, result } = add(log, fix(20, .003))); assert.equal(result, 'old');
  assert.equal(log.length, 4);
  assert.deepEqual(validLog([...log, ['x'], [1, 200, 0]]), log);
  assert.ok(validLog(Array.from({ length: LOG_LIMIT + 5 }, (_, i) => [i, 10, 45, 5])).length === LOG_LIMIT);
}

// Trips: one per day, split after four hours without fixes.
{
  const dayOf = t => new Date(t).toISOString().slice(0, 10);
  const log = [[T0, 10, 45, 5], [T0 + 60 * MIN, 10.01, 45, 5], [T0 + 6 * 60 * MIN, 10.02, 45, 5], [T0 + 26 * 60 * MIN, 10, 45, 5]];
  const list = trips(log, { dayOf });
  assert.deepEqual(list.map(t => t.fixes.length), [2, 1, 1]);
  near(list[0].straight, distance(log[0], log[1]), 1e-6);
  assert.equal(removeTrip(log, list[0]).length, 2);
  const text = logGpx(list);
  assert.equal((text.match(/<trkseg>/g) || []).length, 3);
  assert.ok(text.includes('<time>2026-07-04T06:00:00.000Z</time>'));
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

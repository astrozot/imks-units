// Terra: where a recorded trip ends, and correcting when it was paused,
// resumed or stopped.
import assert from 'node:assert/strict';
import { closeTrip, tripEvents, eventRange, moveEvent, replaceTrip, stillSince, trips, fixesKey } from '../terra/position-log.js';
import { placeOnTrack, waypointsOf, moveWaypoint } from '../terra/log-trace.js';

const T = Date.UTC(2026, 6, 4, 6, 0), MIN = 60000, M = 111195;
// [minutes, metres north, gap]
const at = (m, north, gap = 0, accuracy = 8) => [T + m * MIN, 10.8, +(45.9 + north / M).toFixed(6), accuracy, T, gap];
const minutes = list => list.map(f => (f[0] - T) / MIN), north = f => Math.round((f[2] - 45.9) * M);
const fix = (metres, accuracy = 8) => ({ lon: 10.8, lat: 45.9 + metres / M, accuracy });

// The trip ends where you were when you tapped, at that time.
{
  const log = [at(0, 0), at(10, 500)];
  const moved = closeTrip(log, T, fix(700), T + 14 * MIN);
  assert.deepEqual(minutes(moved), [0, 10, 14]); assert.equal(north(moved.at(-1)), 700);
  assert.deepEqual(minutes(closeTrip(log, T, fix(503), T + 10.5 * MIN)), [0, 10.5], 'the same place moments later: that point, at the new time');
  assert.deepEqual(minutes(closeTrip(log, T, fix(503), T + 20 * MIN)), [0, 10, 20], 'a rest at the end stays one');
  assert.equal(closeTrip(log, T, fix(900, 80), T + 14 * MIN), log, 'never a cell position');
  assert.equal(closeTrip(log, T, fix(900), T + 9 * MIN), log);
  const better = closeTrip(log, T, fix(515, 30), T + 20 * MIN).at(-1); assert.equal(north(better), 500, 'the better position of the same place'); assert.equal(better[3], 8);
  assert.equal(closeTrip([...log, at(30, 500, 1)], T, fix(502), T + 30.5 * MIN).length, 4, 'the first point after a pause stays');
}
// Paused at 20, resumed at 40, stopped at 60.
const trip = [at(0, 0), at(10, 500), at(20, 520), at(40, 1000, 1), at(50, 1500), at(60, 1500)];
const event = (kind, list = trip, state) => tripEvents(list, state).find(e => e.kind === kind);
assert.deepEqual(tripEvents(trip).map(e => [e.kind, e.n, e.i]), [['pause', 0, 2], ['resume', 0, 3], ['stop', 0, 5]]);
assert.deepEqual(tripEvents(trip, 'on').map(e => e.kind), ['pause', 'resume']);
assert.deepEqual(tripEvents(trip, 'paused').map(e => [e.kind, e.n]), [['pause', 0], ['resume', 0], ['pause', 1]]);
// Paused earlier: what was recorded since goes; the end is where you were then.
{
  const earlier = moveEvent(trip, event('pause'), T + 5 * MIN);
  assert.deepEqual(minutes(earlier), [0, 5, 40, 50, 60]); assert.equal(north(earlier[1]), 250); assert.equal(earlier[2][5], 1);
  assert.deepEqual(minutes(moveEvent(trip, event('pause'), T + 10 * MIN)), [0, 10, 40, 50, 60], 'exactly at a point');
  const place = moveEvent(trip, event('pause'), T + 5 * MIN, [10.81, 45.901])[1]; assert.deepEqual(place.slice(1, 3), [10.81, 45.901], 'along the trail when that is known');
  const later = moveEvent(trip, event('pause'), T + 30 * MIN); assert.deepEqual(minutes(later), [0, 10, 20, 30, 40, 50, 60]); assert.equal(north(later[3]), 520);
  assert.deepEqual(minutes(moveEvent(later, event('pause', later), T + 25 * MIN)), [0, 10, 20, 25, 40, 50, 60]);
  assert.equal(moveEvent(trip, event('pause'), T + 45 * MIN), null, 'not into the next stretch'); assert.equal(moveEvent(trip, event('pause'), T - MIN), null);
}
// Resumed earlier: from where you had paused; later: from where you were then.
{
  const earlier = moveEvent(trip, event('resume'), T + 30 * MIN);
  assert.deepEqual(minutes(earlier), [0, 10, 20, 30, 40, 50, 60]); assert.deepEqual(earlier.map(f => f[5]), [0, 0, 0, 1, 0, 0, 0]); assert.equal(north(earlier[3]), 520);
  assert.equal(trips(earlier)[0].paused, 10 * MIN);
  assert.deepEqual(minutes(moveEvent(earlier, event('resume', earlier), T + 25 * MIN)), [0, 10, 20, 25, 40, 50, 60], 'corrected again');
  const later = moveEvent(trip, event('resume'), T + 45 * MIN); assert.deepEqual(minutes(later), [0, 10, 20, 45, 50, 60]); assert.equal(later[3][5], 1); assert.equal(north(later[3]), 1250);
  assert.deepEqual(moveEvent(trip, event('resume'), T + 50 * MIN).map(f => f[5]), [0, 0, 0, 1, 0], 'exactly at a point');
  const none = moveEvent(trip, event('resume'), T + 20 * MIN); assert.equal(none.length, 6); assert.ok(none.every(f => !f[5]), 'no pause at all');
  assert.equal(moveEvent(trip, event('resume'), T + 60 * MIN), null);
}
// Stopped earlier and later, within its limits.
{
  assert.deepEqual(minutes(moveEvent(trip, event('stop'), T + 52 * MIN)), [0, 10, 20, 40, 50, 52]);
  assert.deepEqual(minutes(moveEvent(trip, event('stop'), T + 65 * MIN, null, T + 70 * MIN)), [0, 10, 20, 40, 50, 65], 'still resting there');
  assert.equal(moveEvent(trip, event('stop'), T + 75 * MIN, null, T + 70 * MIN), null);
  assert.deepEqual(eventRange(trip, event('stop'), T + 70 * MIN), [T + 40 * MIN + 1000, T + 70 * MIN]);
  assert.equal(moveEvent(trip, event('stop'), T + 60 * MIN).length, 6);
  const other = [T + 100 * MIN, 10, 45, 8, T + 100 * MIN, 0], next = moveEvent(trip, event('stop'), T + 52 * MIN), log = replaceTrip([...trip, other], T, next);
  assert.deepEqual(log.at(-1), other); assert.equal(trips(log)[0].end, T + 52 * MIN); assert.notEqual(fixesKey(next), fixesKey(trip));
}
// An edited trip's waypoints take the same change.
{
  const points = moveWaypoint(waypointsOf(trip), 1, 10.82, 45.91), next = moveEvent(points, event('pause', points), T + 12 * MIN);
  assert.deepEqual(next[1], points[1]); assert.equal(next[2].length, 7); assert.equal(next[2][0], T + 12 * MIN); assert.ok(next[2][3] > 0);
}
// Since when you had not moved.
assert.equal(stillSince(trip), T + 50 * MIN); assert.equal(stillSince(trip, 2), T + 10 * MIN, 'within the noise'); assert.equal(stillSince(trip, 1), null);
assert.equal(stillSince([at(0, 0), at(1, 0)]), null, 'only a minute'); assert.equal(stillSince([at(0, 0), at(20, 0, 1)]), null, 'not across a pause'); assert.equal(stillSince([]), null);
// Along a track with times only at the fixes.
{
  const track = [[[10, 45, null, T], [10, 45.01, null, null], [10.01, 45.01, null, T + 10 * MIN]], [[11, 45, null, T + 20 * MIN], [11, 45.01, null, T + 30 * MIN]]];
  const [lon, lat] = placeOnTrack(track, T + 2 * MIN); assert.equal(lon, 10); assert.ok(lat > 45.002 && lat < 45.005);
  assert.ok(placeOnTrack(track, T + 9 * MIN)[0] > 10.005); assert.equal(placeOnTrack(track, T + 15 * MIN), null); assert.deepEqual(placeOnTrack(track, T + 30 * MIN), [11, 45.01]);
}
console.log('Trip times: the end of a stretch, corrected pauses, resumptions and stops passed.');

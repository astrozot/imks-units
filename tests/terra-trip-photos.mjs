// Photos of recorded trips: which trip each belongs to, and where on the track.
import assert from 'node:assert/strict';
import { tripOf, placeOnTrack, grouped, MARGIN } from '../terra/trip-photos.js';
import { trips, joinTrips, removeTrip } from '../terra/position-log.js';

const T = Date.UTC(2026, 7, 14, 6), MIN = 60000, at = m => T + m * MIN;
const log = [[at(0), 10.8, 45.9, 8, 1, 0], [at(60), 10.81, 45.9, 8, 1, 0], [at(120), 10.82, 45.9, 8, 1, 0], [at(150), 10.83, 45.9, 8, 2, 0], [at(200), 10.84, 45.9, 8, 2, 0]];
const list = trips(log), of = (m, options, trip) => tripOf({ time: at(m), trip }, list, options);
assert.equal(of(30), 1); assert.equal(of(0), 1); assert.equal(of(120), 1); assert.equal(of(160), 2);
// Near the ends: the nearest trip.
assert.equal(of(-29), 1); assert.equal(of(-31), null); assert.equal(of(130), 1); assert.equal(of(140), 2); assert.equal(of(200 + MARGIN / MIN), 2); assert.equal(of(231), null);
// A trip going on lasts until now, however old its last point.
assert.equal(of(300), null); assert.equal(of(300, { recording: 2, now: at(310) }), 2); assert.equal(of(300, { recording: 2, now: at(310) }, 1), 2);
// Afterwards the photo stays with the trip it was added to, unless taken during another.
assert.equal(of(300, {}, 2), 2); assert.equal(of(30, {}, 2), 1); assert.equal(of(300, {}, 9), null); assert.equal(tripOf({ time: null }, list), null);
// Joined, and removed.
const joined = trips(joinTrips(log, list[0], list[1]));
for (const m of [30, 140, 160]) assert.equal(tripOf({ time: at(m), trip: 2 }, joined), 1);
assert.equal(tripOf({ time: at(160), trip: 2 }, trips(removeTrip(log, list[1]))), null);

// Along the track: an L walked in an hour, half of its length at the corner.
const close = (a, b, e = 2e-5) => { assert.ok(a && Math.abs(a[0] - b[0]) < e && Math.abs(a[1] - b[1]) < e, `${a} is not ${b}`); };
const k = Math.cos(45.9 * Math.PI / 180), L = [[[10.8, 45.9, null, at(0)], [10.8 + .01 / k, 45.9, null, null], [10.8 + .01 / k, 45.91, null, at(60)]], [[10.9, 45.95, null, at(90)], [10.9, 45.96, null, at(120)]]];
close(placeOnTrack(L, log, at(30)), [45.9, 10.8 + .01 / k]); close(placeOnTrack(L, log, at(15)), [45.9, 10.8 + .005 / k]); close(placeOnTrack(L, log, at(45)), [45.905, 10.8 + .01 / k]);
// In a pause, before and after: the nearest end.
close(placeOnTrack(L, log, at(70)), [45.91, 10.8 + .01 / k]); close(placeOnTrack(L, log, at(85)), [45.95, 10.9]); close(placeOnTrack(L, log, at(-20)), [45.9, 10.8]); close(placeOnTrack(L, log, at(400)), [45.96, 10.9]);
// Without times on the line: between the fixes. With nothing: nowhere.
close(placeOnTrack([[[10.8, 45.9], [10.9, 45.9]]], log, at(30)), [45.9, 10.805]); assert.equal(placeOnTrack([], [], at(0)), null);
// Two points of the same moment do not divide by zero.
close(placeOnTrack([[[10.8, 45.9, 0, at(0)], [10.8, 45.9, 0, at(0)], [10.8, 45.92, 0, at(10)]]], log, at(5)), [45.91, 10.8]);

assert.deepEqual(grouped([{ x: 0, y: 0, item: 'a' }, { x: 100, y: 0, item: 'b' }, { x: 20, y: 0, item: 'c' }]).map(g => g.items), [['a', 'c'], ['b']]);
console.log('Terra trip photos: trips by time, joins and removals, places along the track and grouping passed.');

// node tests/photo-place.mjs
// Where a photo was taken, from Terra's own data (terra/photo-place.js):
// the trip log at the photo's time, and the eye's elevation in a panorama.
import assert from 'node:assert/strict';
import { logPositionAt, surfaceEyeAt } from '../terra/photo-place.js';
import { destination, EARTH } from '../js/terrainmodel.js';
import { EYE_HEIGHT } from '../js/terrainmesh.js';

const near = (a, b, eps, what = '') => assert.ok(Math.abs(a - b) < eps, `${what} ${a} vs ${b}`);
const min = 60000;
// Entries [time, lon, lat, accuracy, trip, gap].
const log = [
  [0, 10.0, 46.0, 5, 1, 0], [10 * min, 10.01, 46.0, 5, 1, 0], [20 * min, 10.01, 46.01, 5, 1, 0],
  // A pause, then on again: no interpolation across it.
  [80 * min, 10.05, 46.05, 5, 1, 1], [90 * min, 10.06, 46.05, 5, 1, 0],
  // Another trip, days later.
  [5 * 1440 * min, 11.0, 45.0, 5, 2, 0],
];
{
  const p = logPositionAt(log, 5 * min);
  near(p.place[0], 46.0, 1e-9); near(p.place[1], 10.005, 1e-9); assert.equal(p.gap, 5 * min); assert.equal(p.trip, 1);
  const q = logPositionAt(log, 15 * min);
  near(q.place[0], 46.005, 1e-9); near(q.place[1], 10.01, 1e-9);
  // In the pause: the nearer fix, not a line across it.
  const r = logPositionAt(log, 30 * min);
  assert.deepEqual(r.place, [46.01, 10.01]); assert.equal(r.gap, 10 * min);
  const s = logPositionAt(log, 75 * min);
  assert.deepEqual(s.place, [46.05, 10.05]);
  // On a fix: that fix.
  assert.deepEqual(logPositionAt(log, 90 * min).place, [46.05, 10.06]);
  // Too far from any fix: nothing.
  assert.equal(logPositionAt(log, 3 * 1440 * min), null);
  assert.equal(logPositionAt(log, 5 * 1440 * min + 4 * 60 * min), null, 'beyond maxGap');
  assert.deepEqual(logPositionAt(log, 5 * 1440 * min + 2 * 60 * min).place, [45.0, 11.0]);
  assert.equal(logPositionAt([], 0), null); assert.equal(logPositionAt(log, NaN), null); assert.equal(logPositionAt(null, 0), null);
}
// The eye's elevation over a grid: the ground rises 10 m per 100 m east;
// heights are stored relative to the eye and lowered by the curvature, as
// the panorama's ring grids are.
{
  const place = [46.2, 9.8], eye = 1002, size = 256, extent = 4000;
  const ground = x => 1000 + .1 * x, scale = .02, offset = -500;
  const heights = new Uint16Array(size * size), step = 2 * extent / size;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = -extent + (i + .5) * step, y = -extent + (j + .5) * step;
    heights[j * size + i] = Math.round((ground(x) - eye - (x * x + y * y) * .87 / (2 * EARTH) - offset) / scale);
  }
  const surface = { place, eye, meshes: [{ grid: { size, extent, heights, scale, offset } }] };
  near(surfaceEyeAt(surface, ...place), eye, .02, 'at the place: its own eye');
  const east = destination(...place, 90, 1500), north = destination(...place, 0, 2000);
  near(surfaceEyeAt(surface, ...east), ground(1500) + EYE_HEIGHT, .5, '1.5 km east (bilinear cells of 31 m)');
  near(surfaceEyeAt(surface, ...north), ground(0) + EYE_HEIGHT, .5, '2 km north');
  assert.equal(surfaceEyeAt(surface, ...destination(...place, 45, 9000)), null, 'outside the grid');
}
console.log('photo-place: ok');

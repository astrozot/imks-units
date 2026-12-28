// The slope layer (terra/slope-layer.js) and the gradients of a route
// (route-profile.js) on synthetic ground. Run with: node tests/terra-slope.mjs
import assert from 'node:assert/strict';
import { slopeTile, slopeAt, tileMetres, SLOPE_CLASSES } from '../terra/slope-layer.js';
import { gradeClass, steepest } from '../terra/route-profile.js';

const N = 16, metres = 13, tan = deg => Math.tan(deg * Math.PI / 180);
const plane = (deg, x0 = 0, y0 = 0, dir = [1, 0]) => Float32Array.from({ length: N * N }, (_, k) => 1000 + tan(deg) * metres * ((k % N + x0) * dir[0] + (Math.floor(k / N) + y0) * dir[1]));
const colours = pixels => [...new Set(Array.from({ length: N * N }, (_, k) => pixels[k * 4 + 3] ? `#${[0, 1, 2].map(i => pixels[k * 4 + i].toString(16).padStart(2, '0')).join('')}` : ''))];
const colour = deg => SLOPE_CLASSES.filter(([from]) => deg >= from).at(-1)?.[1] ?? '';
// Even slopes, in any direction, with or without the tiles around: one colour up to the edges.
for (const deg of [0, 24, 26, 32, 37, 42, 50, 70]) for (const dir of [[1, 0], [0, -1], [Math.SQRT1_2, Math.SQRT1_2]]) for (const r of [1, 2]) {
  assert.deepEqual(colours(slopeTile(plane(deg, 0, 0, dir), N, metres, { r })), [colour(deg)], `${deg}°`);
  const around = { w: plane(deg, -N, 0, dir), e: plane(deg, N, 0, dir), n: plane(deg, 0, -N, dir), s: plane(deg, 0, N, dir) };
  assert.deepEqual(colours(slopeTile(plane(deg, 0, 0, dir), N, metres, { r, ...around })), [colour(deg)], `${deg}° with neighbours`);
}
// A neighbour's ground counts at the edge: a wall beginning there.
{
  const flat = new Float32Array(N * N).fill(500), wall = new Float32Array(N * N).fill(600), out = slopeTile(flat, N, metres, { e: wall });
  assert.ok(out[(N - 1) * 4 + 3]); assert.equal(out[3], 0);
}
// Metres per pixel: zoom 12 tiles of 512 pixels at 46° N.
assert.ok(Math.abs(tileMetres(1460, 12, 512) - 13.3) < .15, String(tileMetres(1460, 12, 512)));
// The slope at a place: ground rising to the east at 30° faces west.
{
  const size = 512, zoom = 12, step = 40075016.686 / (2 ** zoom * size) * Math.cos(45.9 * Math.PI / 180);
  const demTile = async x => { const data = new Uint8ClampedArray(size * size * 4); for (let k = 0; k < size * size; k++) { const v = 32768 + ((x - 2171) * size + k % size) * step * tan(30) + 5000, i = Math.floor(v); data.set([i >> 8, i & 255, Math.floor((v - i) * 256), 255], k * 4); } return { size, data }; };
  const at = await slopeAt(demTile, 45.9, 10.85); assert.ok(Math.abs(at.slope - 30) < .3, String(at.slope)); assert.ok(Math.abs(at.aspect - 270) < 1, String(at.aspect));
  await assert.rejects(slopeAt(async () => { throw new Error('offline'); }, 45.9, 10.85));
}
// Gradients of a path: classes, and the steepest stretches.
assert.deepEqual([5, -15, 25, 35, -50].map(g => gradeClass(g, 'hike')), [0, 1, 2, 3, 4]); assert.equal(gradeClass(9, 'bike'), 2);
{
  // 1 km flat, 400 m at 25 %, 1 km flat, 600 m down at 15 %.
  const height = d => d < 1000 ? 500 : d < 1400 ? 500 + (d - 1000) / 4 : d < 2400 ? 600 : 600 - (d - 2400) * .15;
  const samples = Array.from({ length: 121 }, (_, i) => ({ at: i * 25, ele: height(i * 25) })), { up, down } = steepest(samples);
  assert.ok(Math.abs(up.grade - 25) < 1e-6 && up.at >= 1000 && up.at <= 1100); assert.ok(Math.abs(down.grade + 15) < 1e-6 && down.at >= 2400);
  assert.deepEqual(steepest(samples.slice(0, 30)), { up: null, down: null }, 'Flat'); assert.deepEqual(steepest(samples.slice(0, 5)), { up: null, down: null }, 'Too short');
  assert.deepEqual(steepest(samples.map(s => ({ ...s, ele: null }))), { up: null, down: null });
}
console.log('Slopes: classes, tile edges, scale, slope at a place, and the steepest stretches of a route passed.');

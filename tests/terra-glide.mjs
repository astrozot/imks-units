// The panorama's eye while following the GPS: smoothing, rest and glide.
import assert from 'node:assert/strict';
import { EyeGlide, offsetBetween, placeAt } from '../terra/glide.js';
import { destination } from '../js/terrainmodel.js';
import { pickTerrainPoint } from '../js/terrainlens.js';
import { raisedVector } from '../terra/mountains.js';
const far = (a, b) => Math.hypot(...offsetBetween(a, b)), start = [45.9, 10.8];
{
  const at = destination(...start, 30, 200), [x, y] = offsetBetween(start, at);
  assert.ok(Math.abs(x - 100) < .05 && Math.abs(y - 200 * Math.cos(Math.PI / 6)) < .05, `${x}, ${y}`);
  assert.ok(far(placeAt(start, [x, y]), at) < 1e-3);
  assert.ok(Math.abs(offsetBetween([0, 179.9999], [0, -179.9999])[0] - 22.24) < .1, 'Across the date line');
}
let seed = 7; const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647, noise = s => s * Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
// Standing still under GPS noise: the smoothed position is steadier, and the eye rests.
{
  const g = new EyeGlide(); let raw = 0, smooth = 0, moves = 0;
  g.go(g.fix(start, 8, 0), start);
  for (let i = 1; i <= 300; i++) {
    const fix = placeAt(start, [noise(4), noise(4)]), p = g.fix(fix, 8, i * 1000); g.go(p, start);
    raw += far(start, fix); smooth += far(start, p);
    for (let k = 0; k < 20; k++) g.step(.05); if (g.moving) moves++;
  }
  assert.ok(smooth < .6 * raw, `${smooth / 300} of ${raw / 300} m`); assert.ok(moves < 30, `The eye rests (${moves} of 300 s moving)`);
}
// Walking at 1.4 m/s: smooth motion, a few metres behind.
{
  const g = new EyeGlide(); let previous = null, slowest = 9, fastest = 0;
  g.go(g.fix(start, 8, 0), start);
  for (let i = 1; i <= 120; i++) {
    g.go(g.fix(placeAt(start, [i * 1.4 + noise(2), noise(2)]), 8, i * 1000), start);
    for (let k = 0; k < 20; k++) { g.step(.05); if (i > 30) { if (previous) { const v = far(previous, g.eye) / .05; slowest = Math.min(slowest, v); fastest = Math.max(fastest, v); } previous = g.eye; } }
  }
  assert.ok(far(g.eye, placeAt(start, [168, 0])) < 12); assert.ok(slowest > .2 && fastest < 4, `Between ${slowest} and ${fastest} m/s`);
}
// One step without further fixes arrives; a jump is taken at once.
{
  const g = new EyeGlide(); g.go(g.fix(start, 8, 0), start);
  const to = placeAt(start, [15, 0]); g.go(g.fix(to, 8, 5000), start);
  for (let t = 7000; t < 30000; t += 1000) { const p = g.settle(t); if (p) g.go(p, start); for (let k = 0; k < 20; k++) g.step(.05); }
  assert.ok(far(g.eye, to) < 5, `${far(g.eye, to)} m short`); assert.equal(g.moving, false);
  const away = [46, 10.9]; assert.deepEqual(g.fix(away, 10, 31000), away);
  g.stop(); const eye = g.eye; g.step(1); assert.deepEqual(g.eye, eye);
}
// Labels and ground points from the moved eye.
{
  const v = raisedVector([0, 1, 0], 1000, 100, [100, 0]);
  assert.ok(Math.abs(Math.atan2(v[0], v[1]) + Math.atan(.1)) < 1e-12 && Math.abs(v[2] / Math.hypot(v[0], v[1]) + 100 / Math.hypot(1000, 100)) < 1e-12);
  const surface = { place: start, eye: 502, metrics: { nearField: 2 }, meshes: [{ positions: Float32Array.of(-900, -900, -2, 900, -900, -2, -900, 900, -2, 900, 900, -2), indices: Uint32Array.of(0, 1, 2, 1, 3, 2) }] };
  const ray = [0, 10, -2].map(q => q / Math.hypot(10, 2)), hit = pickTerrainPoint(surface, ray, 0, [50, 20]), [x, y] = offsetBetween(start, [hit.lat, hit.lon]);
  assert.ok(Math.abs(hit.distance - 10) < .01 && Math.abs(x - 50) < .01 && Math.abs(y - 30) < .01, `${x}, ${y}`);
}
console.log('Terra glide: smoothing, rest, walking pace, arrival, jumps, labels and ground points from the moved eye passed.');

// Lens calibration by panning, on synthetic frames of a textured landscape:
// node tests/lenscalibration.mjs
import assert from 'node:assert/strict';
import { grayBytes, grayFrame, pyramid, measureRotation, relativeRotation, expectedRotation, logRotation, mul, transpose, calibrateFrames } from '../js/lenscalibration.js';
import { attitude, camera } from '../js/phoneorientation.js';

// The world: a skyline with ridges, and texture on the slopes (east, north, up).
const scene = v => {
  const az = Math.atan2(v[0], v[1]), el = Math.asin(v[2]);
  const ridge = .08 + .05 * Math.sin(5 * az) + .03 * Math.sin(13 * az + 1) + .015 * Math.sin(31 * az + 2);
  if (el > ridge) return 200 - 40 * el; // sky
  return 90 + 40 * Math.sin(40 * az) * Math.sin(35 * el) + 25 * Math.sin(97 * az + 3 * el) + 30 * Math.cos(60 * el + 9 * az);
};
const W = 200, H = 150;
// A frame (RGBA) for a phone camera (rows: negative screen x, up, forward)
// and a focal length in pixels.
const render = (r, focal) => {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = [-(x - (W - 1) / 2) / focal, -(y - (H - 1) / 2) / focal, 1];
    const v = [0, 1, 2].map(i => r[i] * c[0] + r[3 + i] * c[1] + r[6 + i] * c[2]), n = Math.hypot(...v);
    const g = scene(v.map(a => a / n)), i = 4 * (y * W + x);
    out[i] = out[i + 1] = out[i + 2] = g; out[i + 3] = 255;
  }
  return out;
};
// The phone pans left and right (alpha), with a little tilt and roll.
const pose = t => camera(attitude(30 * Math.sin(t / 900) + 8 * Math.sin(t / 370), 92 + 3 * Math.sin(t / 700), 2 * Math.sin(t / 500)));
const angle = R => Math.hypot(...logRotation(R));

// One pair with the right focal length: the measured rotation is the true one.
{
  const f = 160, r0 = pose(0), r1 = pose(60), truth = relativeRotation(r0, r1);
  const a = pyramid(grayFrame(render(r0, f), W, H)), b = pyramid(grayFrame(render(r1, f), W, H));
  const m = measureRotation(a, b, f);
  assert.ok(m, 'Rotation measured');
  assert.ok(angle(mul(m.rotation, transpose(truth))) * f < .1, `Rotation off by ${(angle(mul(m.rotation, transpose(truth))) * f).toFixed(3)} px`);
  // With a wrong focal length, the prediction says what is measured.
  const wrong = measureRotation(a, b, 1.25 * f, truth), expected = expectedRotation(truth, f, 1.25 * f, wrong.cells);
  assert.ok(angle(mul(wrong.rotation, transpose(expected))) * f < .1, `Prediction off by ${(angle(mul(wrong.rotation, transpose(expected))) * f).toFixed(3)} px`);
  assert.ok(angle(mul(wrong.rotation, transpose(truth))) * f > .3, 'A wrong focal length shows');
  // Plain sky has nothing to track.
  const sky = pyramid(grayFrame(new Uint8ClampedArray(W * H * 4).fill(128), W, H));
  assert.equal(measureRotation(sky, sky, f), null, 'A featureless view is rejected');
}

// The whole calibration: frames at 30 Hz show the scene as it was `delay`
// ms earlier; the sensors are exact, the lens estimate 20 % off. Recover
// focal length and delay, for main, ultra-wide and telephoto lenses.
for (const [focal, delay, guess] of [[155, 80, 1.2], [80, 30, .8], [300, 120, 1.2]]) {
  const frames = [];
  for (let t = 0; t < 8000; t += 33.3) frames.push({ t, gray: grayBytes(render(pose(t - delay), focal), W, H), width: W, height: H });
  const started = performance.now(), fit = await calibrateFrames(frames, pose, guess * focal), ms = performance.now() - started;
  assert.ok(fit, 'Fit found');
  assert.ok(Math.abs(fit.focal / focal - 1) < .005, `Focal ${fit.focal.toFixed(2)} vs ${focal}`);
  assert.ok(Math.abs(fit.delay - delay) < 5, `Delay ${fit.delay.toFixed(1)} vs ${delay}`);
  assert.ok(fit.relativeError < .02, `Error ${fit.relativeError}`);
  console.log(`  focal ${focal} px (assumed ${(guess * focal).toFixed(0)}), delay ${delay} ms → ${fit.focal.toFixed(2)} px, ${fit.delay.toFixed(1)} ms (±${(100 * fit.relativeError).toFixed(2)} %, ${fit.n} pairs, ${fit.passes} passes, ${ms.toFixed(0)} ms)`);
}
// Frames of plain sky: no calibration rather than a wrong one.
{
  const frames = [];
  for (let t = 0; t < 3000; t += 33.3) frames.push({ t, gray: new Uint8Array(W * H).fill(180), width: W, height: H });
  assert.equal(await calibrateFrames(frames, pose, 155), null, 'Featureless frames give no result');
}
console.log('Lens calibration: rotations, featureless rejection, focal length and video delay from panning passed');

// node tests/twopoint.mjs
// Two-peak alignment (js/twopoint.js) and the camera database
// (js/cameradevices.js), with synthetic cameras and sensors.
import assert from 'node:assert/strict';
import { landmark, fitTwoPoints, cameraRay, quaternionMatrix, mul, transpose, apply, turnedCamera } from '../js/twopoint.js';
import { DEVICES, candidates, lensFocal, deviceHints, focalFromEquivalent, deviceById } from '../js/cameradevices.js';
import { cameraRotation } from '../terra/mountains.js';

const RAD = Math.PI / 180;
const near = (a, b, eps, what = '') => assert.ok(Math.abs(a - b) < eps, `${what} ${a} vs ${b}`);
const axisQ = (axis, deg) => { const q = [0, 0, 0, Math.cos(deg * RAD / 2)]; q[axis] = Math.sin(deg * RAD / 2); return q; };
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const dir = (az, alt) => [Math.sin(az * RAD) * Math.cos(alt * RAD), Math.cos(az * RAD) * Math.cos(alt * RAD), Math.sin(alt * RAD)];
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / RAD;
// Rows of a camera with roll (degrees) about its line of sight.
const rolled = (V, roll) => { const c = Math.cos(roll * RAD), s = Math.sin(roll * RAD); return [...[0, 1, 2].map(i => c * V[i] + s * V[3 + i]), ...[0, 1, 2].map(i => -s * V[i] + c * V[3 + i]), V[6], V[7], V[8]]; };

// The image point (u, twopoint.js's units) of world direction w for a true
// camera Vtrue and focal length k: v ∝ (−u/k, 1).
const imagePoint = (Vtrue, k, w) => { const v = apply(Vtrue, w); assert.ok(v[2] > 0); return [-k * v[0] / v[2], -k * v[1] / v[2]]; };

// cameraRay inverts imagePoint.
{
  const V = rolled(cameraRotation(30, 5), 7), w = dir(41, 9), k = .8, u = imagePoint(V, k, w);
  near(angle(apply(transpose(V), cameraRay(u, k)), w), 0, 1e-9, 'ray');
}

// A synthetic session: the sensors' raw frame is off the true one by Ctrue
// (heading 7°, a little tilt), the tracker's correction differs at each
// landmark (drags in between), the phone moved between the two, and the
// real lens is 8% longer than assumed. The fit recovers both.
for (const [kTrue, k0, roll] of [[.81, .75, 0], [.75, .81, 12], [1.8, 2.2, -5], [.38, .4, 3]]) {
  const Ctrue = quaternionMatrix(qmul(axisQ(2, 7), axisQ(0, .8)));
  const trackerView = (Vtrue, corr) => mul(mul(Vtrue, Ctrue), transpose(quaternionMatrix(corr)));
  const fov = 2 * Math.atan(.5 / kTrue) / RAD; // across the long side
  const wA = dir(120, 3), wB = dir(120 + .6 * fov, 6);
  const VtA = rolled(cameraRotation(120 + .15 * fov, 4), roll), VtB = rolled(cameraRotation(120 + .4 * fov, 5), roll + 1);
  const corrA = axisQ(2, 4), corrB = qmul(axisQ(2, -2), axisQ(1, 1));
  const a = landmark(imagePoint(VtA, kTrue, wA), trackerView(VtA, corrA), corrA, wA);
  const b = landmark(imagePoint(VtB, kTrue, wB), trackerView(VtB, corrB), corrB, wB);
  const fit = fitTwoPoints(a, b, k0);
  assert.ok(fit, `fit for k=${kTrue}`);
  near(fit.k / kTrue, 1, 1e-6, 'focal length');
  for (let i = 0; i < 9; i++) near(fit.C[i], Ctrue[i], 1e-6, 'rotation');
  near(fit.residual, 0, 1e-6, 'second landmark');
  // Applied as the views do: the tracker's camera turned by D = C·Q⁻¹
  // shows both landmarks where they are in the image.
  const D = mul(fit.C, transpose(quaternionMatrix(corrB))), Vnew = turnedCamera(trackerView(VtB, corrB), D);
  for (const w of [wA, wB]) {
    const p = imagePoint(Vnew, fit.k, w), q = imagePoint(VtB, kTrue, w);
    near(p[0], q[0], 1e-6); near(p[1], q[1], 1e-6);
  }
}

// Landmarks too close together, or a focal length out of range: no fit.
{
  const V = cameraRotation(0, 0), q = [0, 0, 0, 1], k = .75;
  const a = landmark(imagePoint(V, k, dir(-2, 0)), V, q, dir(-2, 0)), b = landmark(imagePoint(V, k, dir(2, 0)), V, q, dir(2, 0));
  assert.equal(fitTwoPoints(a, b, k), null, 'peaks 4° apart');
  const c = landmark(imagePoint(V, k, dir(-20, 0)), V, q, dir(-20, 0)), d = landmark(imagePoint(V, k, dir(20, 0)), V, q, dir(20, 0));
  near(fitTwoPoints(c, d, .7).k, k, 1e-6);
  assert.equal(fitTwoPoints(c, d, 4, { range: 2 }), null, 'far from the assumed focal length');
}

// --- Camera database.
assert.equal(new Set(DEVICES.map(d => d.id)).size, DEVICES.length, 'unique ids');
for (const d of DEVICES) {
  assert.ok(d.focal.main > .5 && d.focal.main < 1, `${d.name} main`);
  if (d.focal.ultra) assert.ok(d.focal.ultra < d.focal.main);
  if (d.focal.tele) assert.ok(d.focal.tele > d.focal.main);
  if (d.family !== 'Android') assert.equal(d.screen.length, 3);
}
// 26 mm: the 4:3 frame’s long side (34.6 mm) spans 2·atan(17.31/26) ≈ 67.3°.
near(2 * Math.atan(.5 / focalFromEquivalent(26)) / RAD, 67.3, .05, '26 mm');
// An iPhone 12-sized screen: models sharing a 26 mm main camera, but not
// the same telephoto (none, 52 or 77 mm).
const ios = deviceHints({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 }, { width: 390, height: 844 }, 3);
assert.equal(ios.platform, 'ios');
const twelve = candidates(ios);
assert.ok(twelve.some(d => d.id === 'iphone-12') && twelve.every(d => d.family === 'iPhone'));
near(lensFocal('main', null, twelve).focal, focalFromEquivalent(26), 1e-12);
assert.equal(lensFocal('tele', null, twelve), null);
assert.equal(lensFocal('tele', deviceById('iphone-13-pro'), twelve).focal, focalFromEquivalent(77));
// Landscape reports the same models; Display Zoom (another size) none.
assert.equal(candidates({ ...ios, width: 844, height: 390 }).length, twelve.length);
assert.equal(candidates({ ...ios, width: 320, height: 693 }).length, 0);
// iPadOS Safari reads as a Mac with touch.
assert.equal(deviceHints({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }, { width: 820, height: 1180 }, 2).platform, 'ipados');
// Android: by model name.
assert.deepEqual(candidates({ platform: 'android', model: 'SM-S918B' }).map(d => d.id), ['galaxy-s23']);
assert.deepEqual(candidates({ platform: 'android', model: 'Pixel 8 Pro' }).map(d => d.id), ['pixel-8']);
assert.deepEqual(candidates({ platform: 'android', model: 'Pixel 8a' }).map(d => d.id), ['pixel-8a']);
assert.equal(candidates({ platform: 'android', model: 'XQ-DQ54' }).length, 0);
console.log('twopoint: ok');

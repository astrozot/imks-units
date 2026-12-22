// node tests/resection.mjs
// Resection (js/resection.js): a photo's position, rotation and lens from
// landmarks, on synthetic scenes (summits around a point in the Alps, an
// eye that follows a sloping ground).
import assert from 'node:assert/strict';
import { resect, landmarkDirection, picturePoint, pictureRay, minimumLandmarks } from '../js/resection.js';
import { destination } from '../js/terrainmodel.js';
import { terrainFeaturePosition } from '../js/terrainfeatures.js';
import { cameraRotation } from '../terra/mountains.js';

const RAD = Math.PI / 180;
const near = (a, b, eps, what = '') => assert.ok(Math.abs(a - b) < eps, `${what} ${a} vs ${b}`);
const rolled = (V, roll) => { const c = Math.cos(roll * RAD), s = Math.sin(roll * RAD); return [...[0, 1, 2].map(i => c * V[i] + s * V[3 + i]), ...[0, 1, 2].map(i => -s * V[i] + c * V[3 + i]), V[6], V[7], V[8]]; };
const distance = (a, b) => terrainFeaturePosition(a, b[0], b[1]).distance;
const angleBetween = (A, B) => { // degrees between two rotations
  const t = [0, 1, 2].reduce((s, i) => s + [0, 1, 2].reduce((x, j) => x + A[3 * i + j] * B[3 * i + j], 0), 0);
  return Math.acos(Math.max(-1, Math.min(1, (t - 1) / 2))) / RAD;
};
// A deterministic generator (noise).
let seed = 7;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());

// The scene: the true eye stands on a slope (ground rises 8 m per 100 m to
// the north-east), looking south-west over summits 4–60 km away.
const TRUE = [46.2085, 9.8];
const ground = (lat, lon) => 1800 + .08 * (distance(TRUE, [lat, TRUE[1]]) * Math.sign(lat - TRUE[0]) + distance(TRUE, [TRUE[0], lon]) * Math.sign(lon - TRUE[1])) / Math.SQRT2;
const eyeAt = (lat, lon) => ground(lat, lon) + 2;
const summit = (az, km, rise) => { // a summit seen `rise` degrees above the true eye's horizontal
  const d = km * 1000, [lat, lon] = destination(TRUE[0], TRUE[1], az, d);
  return [lat, lon, eyeAt(...TRUE) + Math.tan(rise * RAD) * d + d * d * .87 / (2 * 6371008.8)];
};
const SUMMITS = [summit(205, 18, 3.1), summit(222, 6.5, 9.5), summit(231, 42, 1.2), summit(244, 11, 5.8), summit(258, 27, 2.4), summit(214, 60, .6), summit(250, 4.2, 12)];
const k = .82; // a 26 mm lens across the long side (4:3)
const Vtrue = rolled(cameraRotation(232, 4), 2.5);
const observed = (targets, noise = 0, V = Vtrue, focal = k) => targets.map(target => {
  const w = landmarkDirection(TRUE, eyeAt(...TRUE), target), u = picturePoint(V, focal, w);
  assert.ok(u && Math.abs(u[0]) < .5 && Math.abs(u[1]) < .375, 'in the frame');
  return { u: [u[0] + noise * RAD * focal * gauss(), u[1] + noise * RAD * focal * gauss()], target };
});
// The rough guess: 2.5 km off, the heading 6° off, the tilt 2° off, level.
const START = { place: destination(TRUE[0], TRUE[1], 120, 2500), rotation: cameraRotation(238, 2), focal: k };

// Exact data, three summits: the place, the camera and the lens exactly.
{
  const fit = resect(observed(SUMMITS.slice(0, 3)), START, { eyeAt });
  assert.ok(fit.ok, fit.reason);
  assert.ok(distance(fit.place, TRUE) < .05, `place ${distance(fit.place, TRUE)} m off`);
  near(fit.eye, eyeAt(...TRUE), .01, 'eye');
  assert.ok(angleBetween(fit.rotation, Vtrue) < 1e-5, 'rotation');
  near(fit.focal, k, 1e-12, 'focal kept');
  assert.ok(fit.rms < 1e-5, `rms ${fit.rms}`);
  near(fit.moved, 2500, 1, 'moved');
}
// Noisy marks (0.05°, a careful finger on a zoomed photo), six summits:
// within a few times the stated uncertainty, which is tens of metres.
{
  const fit = resect(observed(SUMMITS.slice(0, 6), .05), START, { eyeAt });
  assert.ok(fit.ok, fit.reason);
  const off = distance(fit.place, TRUE);
  assert.ok(fit.uncertainty > 5 && fit.uncertainty < 300, `uncertainty ${fit.uncertainty}`);
  assert.ok(off < 3 * fit.uncertainty, `${off} m off, uncertainty ${fit.uncertainty}`);
  assert.ok(fit.rms < .2, `rms ${fit.rms}`);
}
// One summit misplaced by a degree: it has the worst residual.
{
  const marks = observed(SUMMITS.slice(0, 6));
  marks[3] = { ...marks[3], u: [marks[3].u[0] + RAD * k, marks[3].u[1]] };
  const fit = resect(marks, START, { eyeAt });
  assert.ok(fit.ok); assert.equal(fit.worst, 3); assert.ok(fit.residuals[3] > .3, `${fit.residuals[3]}`);
}
// Unknown lens (a pasted picture): four summits, the focal length 15% off.
{
  const fit = resect(observed(SUMMITS.slice(0, 4)), { ...START, focal: k * 1.15 }, { eyeAt, focal: true });
  assert.ok(fit.ok, fit.reason);
  near(fit.focal / k, 1, 1e-6, 'focal');
  assert.ok(distance(fit.place, TRUE) < .1, `place ${distance(fit.place, TRUE)}`);
  assert.equal(resect(observed(SUMMITS.slice(0, 3)), START, { eyeAt, focal: true }).reason, 'few');
}
// From a tower: the eye 40 m above the terrain's eye.
{
  const high = (lat, lon) => eyeAt(lat, lon) + 40;
  const marks = SUMMITS.slice(0, 6).map(target => ({ u: picturePoint(Vtrue, k, landmarkDirection(TRUE, high(...TRUE), target)), target }));
  const fit = resect(marks, START, { eyeAt, height: true });
  assert.ok(fit.ok, fit.reason);
  near(fit.eye, high(...TRUE), .05, 'eye'); assert.ok(distance(fit.place, TRUE) < .1);
}
// An exact place: only the camera (and here the lens), from two summits,
// as the two-peak alignment.
{
  const marks = observed(SUMMITS.slice(0, 2));
  const fit = resect(marks, { place: TRUE, rotation: cameraRotation(238, 2), focal: k * .9, eye: eyeAt(...TRUE) }, { position: false, focal: true });
  assert.ok(fit.ok, fit.reason);
  near(fit.focal, k, 1e-6); assert.ok(angleBetween(fit.rotation, Vtrue) < 1e-5); assert.equal(fit.uncertainty, null);
  assert.deepEqual(fit.place, TRUE);
}
// Without eyeAt (no terrain beyond the view): the start's eye throughout.
{
  const fit = resect(observed(SUMMITS.slice(0, 4)), { ...START, eye: eyeAt(...TRUE) }, {});
  assert.ok(fit.ok); assert.ok(distance(fit.place, TRUE) < 40, `${distance(fit.place, TRUE)} m: only the slope's error`);
}
// Refusals: too few landmarks, a solution too far away, no start.
{
  assert.equal(resect(observed(SUMMITS.slice(0, 2)), START, { eyeAt }).reason, 'few');
  assert.equal(resect(observed(SUMMITS.slice(0, 4)), START, { eyeAt, maxMove: 1000 }).reason, 'far');
  assert.equal(resect(observed(SUMMITS.slice(0, 4)), { ...START, focal: 0 }, { eyeAt }).reason, 'start');
  assert.deepEqual([minimumLandmarks(), minimumLandmarks({ focal: true }), minimumLandmarks({ position: false })], [3, 4, 2]);
}
// The rays: pictureRay inverts picturePoint.
{
  const w = landmarkDirection(TRUE, 2000, SUMMITS[0]), u = picturePoint(Vtrue, k, w), m = pictureRay(u, k);
  const v = [0, 1, 2].map(r => Vtrue[3 * r] * w[0] + Vtrue[3 * r + 1] * w[1] + Vtrue[3 * r + 2] * w[2]);
  for (let i = 0; i < 3; i++) near(m[i], v[i], 1e-12);
  assert.equal(picturePoint(cameraRotation(52, 0), k, w), null, 'behind');
}
console.log('resection: ok');

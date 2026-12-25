import assert from 'node:assert/strict';
import { FRAMING_DEFAULTS, SENSORS, framingSettings, framingField, framingExtent, framingText, framingOutline } from '../js/framing.js';
import { skyFrame, findObject, lookAt, projectVector, horizonToJ2000, horizontalVector, chartRadius, vec } from '../js/coelum.js';
import { skyRadius } from '../js/coelumsky.js';

const near = (a, b, tolerance, note) => assert.ok(Math.abs(a - b) <= tolerance, `${note}: ${a} instead of ${b}`);
// Fields
const eyepiece = framingField(framingSettings({ telescope: 1200, eyepiece: 24, apparent: 68, barlow: 2 }));
assert.equal(eyepiece.power, 100); near(eyepiece.width, 0.68, 1e-9, 'eyepiece');
const camera = framingSettings({ kind: 'camera', lens: 50 }), wide = framingField(camera);
near(wide.width, 39.6, 0.05, 'a 50 mm lens on full frame'); near(wide.height, 27.0, 0.05, 'its height'); near(framingExtent(wide), 46.8, 0.05, 'its diagonal');
assert.equal(framingText(camera), '50 mm · 39.6° × 27.0°');
assert.equal(framingText(framingSettings()), '25 mm · 40× · 1.25°');
assert.equal(framingText(framingSettings({ kind: 'binoculars' })), '6.50°');
assert.match(framingText(framingSettings({ eyepiece: 5 })), /200× · 15′/);
// Settings: nonsense is refused, a sensor brings its size, the angle wraps
assert.deepEqual(framingSettings({ telescope: 0, eyepiece: '7', kind: 'x', angle: NaN, sensor: 'none' }), { ...FRAMING_DEFAULTS });
assert.equal(framingSettings({ sensor: 'IMX533', width: 50 }).width, 11.31);
assert.equal(framingSettings({ sensor: 'custom', width: 50 }).width, 50);
assert.equal(framingSettings({ angle: -30 }).angle, 330);
assert.deepEqual(framingSettings(null), { ...FRAMING_DEFAULTS });
assert.ok(SENSORS.every(([, w, h]) => w >= h));

// The outline against the sky itself: in both projections a frame on M31
// passes through the directions a real camera would record at its corners.
const R = Math.PI / 180, time = Date.parse('2026-12-25T20:00Z') / 1000, place = [45.5, 9.2, 120], frame = skyFrame(time, place), M = horizonToJ2000(frame);
const toHorizon = (v) => [0, 1, 2].map((j) => v[0] * M[j] + v[1] * M[3 + j] + v[2] * M[6 + j]);
const J2000 = (v) => [0, 1, 2].map((i) => M[3 * i] * v[0] + M[3 * i + 1] * v[1] + M[3 * i + 2] * v[2]);
for (const stereographic of [false, true]) for (const angle of [0, 35, 200]) for (const lens of [35, 600]) {
  const m31 = findObject(frame, 'M31'), rotation = lookAt(m31.az, m31.alt), radius = (stereographic ? skyRadius : chartRadius)(390, 844, 3);
  const s = framingSettings({ kind: 'camera', lens, angle }), o = framingOutline(s, rotation, M.slice(6), radius, stereographic), f = framingField(s);
  const c = J2000(horizontalVector(m31.alt, m31.az)), ra = Math.atan2(c[1], c[0]), dec = Math.asin(c[2]);
  const north = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)], east = [-Math.sin(ra), Math.cos(ra), 0];
  // the top left corner; position angle from north through east
  const a = angle * R, up = north.map((x, i) => Math.cos(a) * x + Math.sin(a) * east[i]), left = north.map((x, i) => -Math.sin(a) * x + Math.cos(a) * east[i]);
  const X = Math.tan(f.width / 2 * R), Y = Math.tan(f.height / 2 * R), v = c.map((x, i) => x + X * left[i] + Y * up[i]), n = Math.hypot(...v);
  const p = projectVector(toHorizon(v.map((x) => x / n)), rotation, stereographic);
  near(o.points[0][0], p.x * radius, 0.01, `corner x, ${angle}°, ${lens} mm`); near(o.points[0][1], p.y * radius, 0.01, `corner y, ${angle}°, ${lens} mm`);
}
// Two stars as far apart as the field is wide touch the circle
for (const stereographic of [false, true]) {
  const a = horizontalVector(40, 100), b = horizontalVector(43.25, 100), rotation = lookAt(100, 40), radius = 5000, p = projectVector(b, rotation, stereographic);
  near(framingOutline(framingSettings({ kind: 'binoculars' }), rotation, [0, 0, 1], radius, stereographic).r, Math.hypot(p.x, p.y) * radius, 0.01, 'circle');
  assert.ok(a);
}
// A level camera: its top is up on the screen; at the zenith itself it still draws
const level = framingOutline(framingSettings({ kind: 'camera', up: 'zenith' }), lookAt(200, 30), [0, 0, 1], 5000, true);
near(level.top[0], 0, 1e-6, 'level'); assert.ok(level.top[1] < 0);
assert.ok(framingOutline(framingSettings({ kind: 'camera', up: 'zenith' }), lookAt(200, 90), [0, 0, 1], 5000, true).points.flat().every(Number.isFinite));
assert.ok(vec(0, 90)[2] === 1);
console.log('Framing: fields, settings, outlines against the sky in both projections, circles and level cameras passed');

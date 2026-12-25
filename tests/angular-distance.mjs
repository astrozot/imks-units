import assert from 'node:assert/strict';
import { separation, positionAngle, greatCircle, unrefractVector, separationText, positionAngleText } from '../js/angulardistance.js';
import { vec, skyFrame, findObject, pointVector, horizonToJ2000, refractVector, horizontalVector } from '../js/coelum.js';

const near = (a, b, tolerance, note) => assert.ok(Math.abs(a - b) <= tolerance, `${note}: ${a} instead of ${b}`);
const pole = [0, 0, 1];
// Tiny, right and opposite angles
near(separation(vec(10, 20), vec(10, 20 + 0.1 / 3600)) * 3600, 0.1, 1e-6, 'a tenth of an arcsecond');
near(separation(vec(0, 0), vec(90, 0)), 90, 1e-12, 'a right angle');
near(separation(vec(30, 40), vec(210, -40 + 1e-6)), 180 - 1e-6, 1e-10, 'almost opposite');
// Position angles: north 0, east 90; none at the pole or for one point
near(positionAngle(vec(50, 10), vec(50, 11), pole), 0, 1e-9, 'north');
near(positionAngle(vec(50, 0), vec(51, 0), pole), 90, 1e-9, 'east');
near(positionAngle(vec(50, 10), vec(50, 9), pole), 180, 1e-9, 'south');
near(positionAngle(vec(50, 0), vec(49, 0), pole), 270, 1e-9, 'west');
assert.equal(positionAngle(vec(50, 10), vec(50, 10), pole), null);
assert.equal(positionAngle(pole, vec(50, 10), pole), null);
// Mizar and Alcor (J2000, from their catalogue coordinates): 11.8′, 71°
const mizar = vec(200.98142, 54.92536), alcor = vec(201.30641, 54.98796);
near(separation(mizar, alcor) * 60, 11.8, 0.1, 'Mizar and Alcor'); near(positionAngle(mizar, alcor, pole), 71, 1, 'their position angle');
// The same from the sky as drawn, at a place, in the horizon's frame
const frame = skyFrame(Date.parse('2026-12-25T21:00Z') / 1000, [45.5, 9.2, 120]), M = horizonToJ2000(frame);
const star = (name) => pointVector(findObject(frame, name)), betelgeuse = star('Betelgeuse'), rigel = star('Rigel');
near(separation(betelgeuse, rigel), 18.6, 0.05, 'Betelgeuse and Rigel');
const J2000 = (v) => [0, 1, 2].map((i) => M[3 * i] * v[0] + M[3 * i + 1] * v[1] + M[3 * i + 2] * v[2]);
near(positionAngle(betelgeuse, rigel, M.slice(6)), positionAngle(J2000(betelgeuse), J2000(rigel), pole), 1e-6, 'one angle in both frames');
near(positionAngle(betelgeuse, rigel, M.slice(6)), 213, 2, 'Rigel is south-west of Betelgeuse');
// The great circle: unit vectors, equal steps, both ends
const arc = greatCircle(vec(10, 50), vec(150, 40));
near(separation(arc[0], vec(10, 50)), 0, 1e-9, 'start'); near(separation(arc.at(-1), vec(150, 40)), 0, 1e-9, 'end');
for (let i = 1; i < arc.length; i++) { near(Math.hypot(...arc[i]), 1, 1e-12, 'unit'); assert.ok(separation(arc[i - 1], arc[i]) <= 1 + 1e-9); }
assert.equal(greatCircle(pole, pole).length, 2);
// Refraction undone, down to the horizon and a little below
for (const alt of [-1, -0.5, 0, 0.3, 2, 10, 45, 89.9]) {
  const v = horizontalVector(alt, 130);
  near(separation(unrefractVector(refractVector(v, 120), 120), v) * 3600, 0, 0.1, `altitude ${alt}°`);
}
// Text, with no 60 minutes or seconds
assert.equal(separationText(12 + 20 / 60), '12° 20′'); assert.equal(separationText(31 / 60 + 20 / 3600), '31′ 20″'); assert.equal(separationText(34.31 / 3600), '34.3″');
assert.equal(separationText(59.99 / 3600), '1′ 00″'); assert.equal(separationText(0.99999), '1° 00′'); assert.equal(separationText(1.9999), '2° 00′'); assert.equal(separationText(180), '180° 00′');
assert.equal(positionAngleText(359.7), '0°');
console.log('Angular distance: separations, position angles, great circles, refraction undone and text passed');

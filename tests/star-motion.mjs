// Long-term space motion of chart stars against ERFA's pmsafe at −13000 and
// 16999: node tests/star-motion.mjs. References from
// tools/star-motion-reference.py: the fastest and the brightest stars with a
// parallax and a radial velocity (modelled binaries follow their orbits).
// The app's rectilinear space motion leaves out the light-time effect on the
// radial motion, up to 2.3e-4 of the displacement for the fastest stars.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spaceVector } from '../js/starmotion.js';

const { rows } = JSON.parse(fs.readFileSync(new URL('fixtures/star-motion-erfa.json', import.meta.url)));
const R = Math.PI / 180, unit = (a, d) => [Math.cos(d * R) * Math.cos(a * R), Math.cos(d * R) * Math.sin(a * R), Math.sin(d * R)];
let worst = 0;
for (const s of rows) {
  const v = spaceVector(s.ra, s.dec, s.pmra, s.pmdec, s.plx, s.rv, s.years), n = Math.hypot(...v), e = unit(s.ra2, s.dec2);
  const error = Math.acos(Math.min(1, v.reduce((sum, x, i) => sum + x / n * e[i], 0))) / R * 3600;
  const moved = Math.acos(Math.min(1, unit(s.ra, s.dec).reduce((sum, x, i) => sum + x * e[i], 0))) / R * 3600;
  worst = Math.max(worst, error / Math.max(moved, 1));
  assert.ok(error <= 0.1 + 4e-4 * moved, `${s.name} after ${s.years} years: ${error.toFixed(2)}″ from ERFA (moved ${(moved / 3600).toFixed(1)}°)`);
}
console.log(`Star motion: ${rows.length} positions within ${(worst * 1e4).toFixed(2)}e-4 of their displacement from ERFA`);

// Equinoxes and solstices against JPL DE441 from -13000 to 16999:
// node tests/seasons.mjs. References from tools/seasons-reference.py (TT, so
// ΔT is not involved). Within 4000 years of 2000 the Sun's position limits
// them (a 0.5″ error is 12 s); beyond, the nutation, whose arguments the app
// freezes there while ERFA extrapolates its polynomials (17″ in longitude at
// most, 7 minutes).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { season, centuries } from '../js/astro.js';

const { rows } = JSON.parse(fs.readFileSync(new URL('fixtures/seasons-de441.json', import.meta.url)));
const worst = [0, 0];
for (const [year, k, jd] of rows) {
  // back to TT through the app's own clock, so the UT returned is checked
  const t = season(year, k), tt = centuries(t) * 36525 + 2451545;
  const error = Math.abs(tt - jd) * 86400, near = Math.abs(year - 2000) <= 4000;
  worst[near ? 0 : 1] = Math.max(worst[near ? 0 : 1], error);
  assert.ok(error <= (near ? 30 : 420), `season ${k} of ${year}: ${error.toFixed(1)} s from DE441`);
  // the event falls near its nominal date, in its year
  assert.equal(new Date(t * 1000).getUTCFullYear(), year, `season ${k} of ${year} in its year`);
}
assert.equal(season(-13001, 0), null);
assert.equal(season(17000, 0), null);
// consecutive events a season apart, also where the calendar has drifted
for (const year of [-13000, -6000, 2027, 16999]) {
  const t = [0, 1, 2, 3].map((k) => season(year, k));
  for (let k = 1; k < 4; k++) assert.ok(t[k] - t[k - 1] > 88 * 86400 && t[k] - t[k - 1] < 95 * 86400, `seasons of ${year} in order`);
}
console.log(`Seasons against DE441: ${worst[0].toFixed(1)} s within 4000 years of 2000, ${worst[1].toFixed(0)} s beyond`);

// Compact Sun, Moon and planets against JPL DE441 from -13000 to 16999:
// node tests/longterm-positions.mjs. References from
// tools/horizons-longterm-reference.py over -9500 to 9500 and, beyond what
// Horizons serves, from DE441 itself by tools/de441-samples.py (geocentric
// astrometric, ICRF, TT), so ΔT is not involved. The allowances are per body
// and era, about 1.5 times the sampled errors: they record what the series of
// longterm.js, the long-term precession and the lunar series achieve, not a
// promise between the sampled dates.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ecliptic, nutation, apparentFrame, heliocentric } from '../js/astro.js';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`fixtures/${name}`, import.meta.url))).positions;
const horizons = read('horizons-longterm.json'), de441 = read('de441-longterm.json');
const positions = Object.fromEntries(Object.entries(horizons).map(([body, rows]) =>
  [body, rows.concat(de441[body].filter(([jd]) => Math.abs(2000 + (jd - 2451545) / 365.25) > 9600))]));
const R = Math.PI / 180, C_AU_DAYS = 173.1446327;
// [within 1000 years of 2000, -9500…9500, -13000…16999], arcseconds
const ALLOWANCES = {
  sun: [0.6, 1, 1.5],
  mercury: [1, 1.7, 2],
  venus: [2, 4, 4],
  mars: [3, 3.3, 3],
  jupiter: [1, 1, 1.4],
  saturn: [1.2, 2, 1.4],
  uranus: [1.2, 1.1, 1.8],
  neptune: [0.5, 0.5, 0.6],
  moon: [7, 12, 16],
};
const era = year => Math.abs(year - 2000) <= 1000 ? 0 : Math.abs(year) <= 9600 ? 1 : 2;
const toEquator = (lon, lat, eps) => [Math.cos(lat * R) * Math.cos(lon * R), Math.cos(lat * R) * Math.sin(lon * R) * Math.cos(eps * R) - Math.sin(lat * R) * Math.sin(eps * R), Math.cos(lat * R) * Math.sin(lon * R) * Math.sin(eps * R) + Math.sin(lat * R) * Math.cos(eps * R)];
const unit = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
const angle = (a, b) => Math.atan2(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / R * 3600;
const worst = {};
for (const [body, rows] of Object.entries(positions)) {
  worst[body] = [0, 0, 0];
  for (const [jd, ra, dec] of rows) {
    const T = (jd - 2451545) / 36525, year = 2000 + T * 100, frame = apparentFrame(T), n = nutation(T);
    const p = ecliptic(body, T);
    const apparent = frame.inverse(frame.fromLegacy(toEquator(p.lon, p.lat, n.eps)));
    // Undo the annual aberration to compare with astrometric directions
    const [, V] = heliocentric('earth', T, true), speed = Math.hypot(...V);
    const velocity = frame.inverse(frame.fromLegacy(toEquator(Math.atan2(V[1], V[0]) / R + n.dpsi, Math.atan2(V[2], Math.hypot(V[0], V[1])) / R, n.eps))).map(x => x * speed / C_AU_DAYS);
    const error = angle(unit(apparent.map((x, i) => x - velocity[i])), [Math.cos(dec * R) * Math.cos(ra * R), Math.cos(dec * R) * Math.sin(ra * R), Math.sin(dec * R)]);
    const e = era(year);
    worst[body][e] = Math.max(worst[body][e], error);
    assert.ok(error <= ALLOWANCES[body][e], `${body} ${year.toFixed(1)}: ${error.toFixed(2)}″ against DE441, allowed ${ALLOWANCES[body][e]}″`);
  }
}
const show = x => x < 60 ? `${x.toFixed(1)}″` : `${(x / 60).toFixed(1)}′`;
console.log('Long-range positions against DE441, maximum by era (1000–3000, −9500–9500, −13000–16999):');
for (const [body, w] of Object.entries(worst)) console.log(`  ${body.padEnd(8)} ${w.map(show).join('  ')}`);

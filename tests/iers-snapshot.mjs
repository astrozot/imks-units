// The IERS data behind ΔT are recent: node tests/iers-snapshot.mjs.
// Warns when the last observation in js/astro.js is over 60 days old and
// fails over 120 days; refresh with node tools/refresh-iers.mjs --write.
// HOSTED=1 also checks the snapshot served to native refinement (network).
// Also checks that the table joins the splines and the extrapolation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { deltaT, deltaTError } from '../js/astro.js';

const WARN_DAYS = 60, FAIL_DAYS = 120;
const snapshot = JSON.parse(fs.readFileSync(new URL('../data/iers-snapshot.json', import.meta.url)));
const astro = fs.readFileSync(new URL('../js/astro.js', import.meta.url), 'utf8');
assert.ok(astro.includes(`const DELTA_T_OBSERVED = ${snapshot.observedYear};`), 'ΔT table and data/iers-snapshot.json come from the same snapshot');
assert.ok(astro.includes(`observed day (${snapshot.lastObserved})`), 'ΔT table comment names the last observed day');

const problems = [];
function age(name, day) {
  const days = (Date.now() - Date.parse(day + 'T00:00Z')) / 864e5;
  const text = `${name}: IERS observations end ${day}, ${days.toFixed(0)} days ago`;
  if (days > FAIL_DAYS) problems.push(text);
  else if (days > WARN_DAYS) console.warn(`WARNING ${text}; refresh soon (node tools/refresh-iers.mjs)`);
  else console.log(text);
}
age('ΔT table', snapshot.lastObserved);
if (process.env.HOSTED) {
  const { hostedStatus } = await import('../tools/refresh-iers.mjs');
  const hosted = await hostedStatus();
  age(`hosted ${hosted.path}`, hosted.lastObserved);
}

// continuous at the end of the splines, at the last observation and after
// the last prediction; the error grows after the last observation only
const step = (y) => Math.abs(deltaT(y + 1e-6) - deltaT(y - 1e-6));
for (const y of [2010, snapshot.observedYear, 2026, 2030]) assert.ok(step(y) < 1e-4, `ΔT continuous at ${y}`);
const end = 2000 + (Date.parse(snapshot.lastPredicted + 'T00:00Z') / 864e5 + 2440587.5 - 2451545) / 365.25;
assert.ok(step(end) < 1e-4, 'ΔT continuous after the IERS predictions');
assert.ok(Math.abs(deltaT(2015) - 67.644) < 0.002 && Math.abs(deltaT(2020) - 69.361) < 0.002, 'IERS values in 2015 and 2020');
assert.equal(deltaTError(snapshot.observedYear - 0.01), 0.1);
assert.ok(deltaTError(snapshot.observedYear + 3) > 0.4 && deltaTError(snapshot.observedYear + 3) < 0.5);
assert.ok(Math.abs(deltaT(end + 1) - deltaT(end)) < 1.5, 'extrapolated rate under 1.5 s a year');

if (problems.length) {
  console.error(`FAIL ${problems.join('; ')}: over ${FAIL_DAYS} days. Run node tools/refresh-iers.mjs --write (and --static for the hosted copy).`);
  process.exit(1);
}

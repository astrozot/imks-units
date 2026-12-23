// Catalog errors and radial velocities of the built-in stars
// (tools/stellar-uncertainty.py): node tests/star-uncertainty.mjs.
// The error of a direction carried to a date (starmotion.js, catalogError)
// against random catalogs drawn within those errors and moved by the app's
// own space motion, near and far from J2000.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CHART_STARS } from '../js/stardata.js';
import { STARS } from '../js/catalog.js';
import { BINARY_SYSTEMS } from '../js/binarydata.js';
import { catalogError, spaceVector } from '../js/starmotion.js';

const R = Math.PI / 180;
// Every star carries its errors and sources
const SOURCES = /^[GHA][GPRSAgprsxc-]$/;
for (const r of CHART_STARS) {
  assert.ok(Array.isArray(r[14]) && r[14].length === 3 && r[14][0] > 0 && r[14][1] > 0, `${r[9] || r[10]}: catalog errors ${JSON.stringify(r[14])}`);
  assert.match(r[15], SOURCES, `${r[9] || r[10]}: sources`);
  assert.equal(Number.isFinite(r[12]), r[15][1] !== '-', `${r[9] || r[10]}: a radial velocity has a source`);
  assert.equal(Number.isFinite(r[12]), Number.isFinite(r[14][2]), `${r[9] || r[10]}: a radial velocity has an error`);
}
for (const s of STARS) assert.match(s[9], SOURCES, `${s[0]}: sources`);
for (const s of BINARY_SYSTEMS) assert.ok(s.barycentre.errors && Number.isFinite(s.barycentre.rv), `${s.name}: barycentre errors and velocity`);
const known = CHART_STARS.filter((r) => Number.isFinite(r[12])).length;
assert.ok(known >= 5785, `radial velocities: ${known} of ${CHART_STARS.length}`);

// The velocities against independent sources
// (tools/stellar-velocity-audit.py): ground-based standards, and the
// systemic velocities of well-observed spectroscopic binaries.
{
  const audit = JSON.parse(fs.readFileSync(new URL('../data/stellar-velocity-audit.json', import.meta.url), 'utf8'));
  const byHip = new Map(CHART_STARS.filter((r) => r[0] && !r[13]).map((r) => [r[0], r]));
  const off = (rows, k) => rows.filter(([hip]) => byHip.has(hip)).map(([hip, name, ...x]) => { const r = byHip.get(hip); return { name, d: Math.abs(r[12] - x[k]), error: r[14][2] }; }).sort((a, b) => a.d - b.d);
  const standards = off(audit.standards, 1), orbits = off(audit.orbits, 2);
  assert.ok(standards.length > 300 && standards[standards.length >> 1].d < 0.2 && standards.at(-1).d < 6, `standards: ${JSON.stringify(standards.at(-1))}`);
  assert.ok(orbits.length > 250 && orbits[orbits.length >> 1].d < 0.5, 'SB9: median');
  // near the systemic velocity, or with an error that says so (HD 169981:
  // SB9's +7.5 is Pulkovo's −7.5, one of them of the wrong sign)
  for (const o of orbits) if (o.name !== 'HD 169981') assert.ok(o.d <= Math.max(5, 3 * o.error), `${o.name}: ${o.d.toFixed(1)} km/s from its orbit's, error ${o.error}`);
  // Gaia's of the hot or double-lined stars, and the Pleiades left alone
  const rv = (name) => CHART_STARS.find((r) => r[9] === name || r[10].split('|').includes(name))[12];
  for (const [name, v] of [['ν And', -23.5], ['χ² Ori', 16.8], ['68 Cyg', -30], ['μ Ori', 42.4], ['ν Pav', 16.95], ['ζ Ari', 7.3]]) assert.ok(Math.abs(rv(name) - v) < 0.2, `${name}: ${rv(name)} km/s`);
  assert.ok(rv('Atlas') > 3 && rv('Electra') > 3, 'Atlas and Electra move with the Pleiades');
}

// a normal deviate
let seed = 12345;
const uniform = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) + 0.5) / 2147483648;
const normal = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
const EPOCH = { G: 2016, H: 1991.25 };
function spread(star, years) {
  // the catalog at its epoch: its J2000 place moved back by the drawn error
  const [pmError, plxError, rvError] = star.err, back = (EPOCH[star.src[0]] ?? 2000) - 2000;
  const rv = Number.isFinite(star.rv) ? star.rv : 0, n = 4000, at = (v) => v.map((x) => x / Math.hypot(...v));
  const nominal = at(spaceVector(star.ra, star.dec, star.pmra, star.pmdec, star.plx, rv, years));
  const alpha = Math.atan2(nominal[1], nominal[0]), east = [-Math.sin(alpha), Math.cos(alpha), 0];
  const north = [nominal[1] * east[2] - nominal[2] * east[1], nominal[2] * east[0] - nominal[0] * east[2], nominal[0] * east[1] - nominal[1] * east[0]];
  let ee = 0, nn = 0, en = 0;
  for (let i = 0; i < n; i++) {
    const a = normal() * pmError, d = normal() * pmError;
    const ra = star.ra - a * back / 3.6e6 / Math.cos(star.dec * R), dec = star.dec - d * back / 3.6e6;
    const v = at(spaceVector(ra, dec, star.pmra + a, star.pmdec + d, star.plx + normal() * plxError, rv + normal() * (Number.isFinite(rvError) ? rvError : 30), years));
    const x = v.reduce((s, c, k) => s + c * east[k], 0), y = v.reduce((s, c, k) => s + c * north[k], 0);
    ee += x * x; nn += y * y; en += x * y;
  }
  // the larger axis of the scatter (arcseconds)
  ee /= n; nn /= n; en /= n;
  return Math.sqrt((ee + nn) / 2 + Math.hypot((ee - nn) / 2, en)) / R * 3600;
}
const find = (name) => {
  const r = CHART_STARS.find((s) => s[9] === name || s[10].split('|').includes(name));
  return { name, ra: r[1], dec: r[2], pmra: r[6], pmdec: r[7], plx: r[8], rv: r[12], err: r[14], src: r[15] };
};
const rows = [];
for (const name of ["Barnard's Star", 'Rigil Kentaurus', '61 Cygni A', 'Arcturus', 'Sirius', 'Vega', 'Groombridge 1830', 'Kapteyn\'s Star']) {
  let star;
  try { star = find(name); } catch { continue; }
  const row = [name];
  for (const years of [-10000, -1000, 1000, 10000]) {
    const model = catalogError(star, 2451545 + years * 365.25), drawn = spread(star, years);
    assert.ok(Math.abs(model - drawn) <= 0.15 * drawn + 0.002, `${name} ${years > 0 ? '+' : ''}${years} years: catalogError ${model.toFixed(3)}″, drawn catalogs ${drawn.toFixed(3)}″`);
    row.push(model);
  }
  rows.push(row);
}
// At the epoch of a Gaia catalog, no error from its proper motion: only
// the perspective's, of microarcseconds
const gaia = CHART_STARS.find((r) => r[15][0] === 'G');
assert.ok(catalogError({ pmra: gaia[6], pmdec: gaia[7], plx: gaia[8], rv: gaia[12], err: gaia[14], src: gaia[15] }, 2457389) < 1e-4, 'No error at the catalog epoch');
console.log(`Star catalog errors: ${known} of ${CHART_STARS.length} radial velocities; errors at −10,000, −1,000, +1,000, +10,000 years from J2000 (″):`);
for (const [name, ...e] of rows) console.log(`  ${name}: ${e.map((x) => x < 10 ? x.toFixed(2) : x.toFixed(0)).join(', ')}`);

// The calculator: its positions carry these errors, and Barnard's Star is
// at its place of 2000 (it was at that of 1991.25, 90″ off)
{
  const window = {};
  new Function('window', fs.readFileSync(new URL('../js/data.js', import.meta.url), 'utf8'))(window);
  const { createCalculator } = await import('../js/defs.js');
  const { calc } = createCalculator({ constants: window.IMKS_DATA.constants });
  const barnard = STARS.find((s) => s[0] === "Barnard's Star"), chart = CHART_STARS.find((r) => r[9] === "Barnard's Star");
  assert.deepEqual([barnard[1], barnard[2]], [chart[1], chart[2]]);
  const star = { pmra: barnard[3], pmdec: barnard[4], plx: barnard[5], rv: barnard[6], err: barnard[8], src: barnard[9] };
  for (const year of [2026, 2100, 4000, 12000]) {
    const r = calc.run(`radec("Barnard's Star", ${year}.01.01 0:00 Z)`), std = r.q[1].x.std / R * 3600;
    const expected = Math.hypot(0.2, catalogError(star, 2451545 + (year - 2000) * 365.25));
    // with that of the Earth's rotation (ΔT), which grows faster
    assert.ok(std >= expected * 0.999 && (year > 2030 || std <= expected + 0.1), `Barnard's Star in ${year}: ±${std.toFixed(2)}″, its catalog ±${expected.toFixed(2)}″`);
  }
  const d = calc.run('dist("Barnard\'s Star")').q.x;
  assert.ok(Math.abs(d.std / d.n - barnard[8][1] / barnard[5]) < 1e-9, 'The distance to the error of the parallax');
}

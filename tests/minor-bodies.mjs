// Minor planets and comets far from the epochs of their orbital elements:
// run with node tests/minor-bodies.mjs
//
// A fixed (two-body) orbit drifts from the true path (astro.js,
// orbitDrift): the calculator's errors follow it, and against JPL Horizons
// they cover the true positions years from the epochs; beyond orbitLimits
// the calculator gives an error and the sky keeps the body for the search
// and the card but does not draw it; over a year from the epochs the card
// gives the estimated error.

import assert from "node:assert/strict";
import fs from "node:fs";

const root = new URL("../", import.meta.url);
const window = {};
new Function("window", fs.readFileSync(new URL("js/data.js", root), "utf8"))(window);
const { createCalculator } = await import(new URL("js/defs.js", root));
const A = await import(new URL("js/astro.js", root));
const { skyFrame, objectDetails, searchSky } = await import(new URL("js/coelum.js", root));
const { EPOCHS, MINOR_PLANETS } = await import(new URL("js/minorplanets.js", root));
const { calc } = createCalculator({ constants: window.IMKS_DATA.constants });

const body = (n) => {
  const r = MINOR_PLANETS.find((x) => x[0] === n);
  return { name: r[1], orbits: r[4].map(([q, e, i, node, peri, tp], k) => [EPOCHS[k], q, e, i, node, peri, EPOCHS[k] + tp]) };
};
const year = (jd) => 2000 + (jd - 2451545) / 365.25;
const unix = (y) => (y - 1970) * 31557600;
const at = (jd) => `${(jd - 2440587.5) * 86400 - A.deltaT(year(jd))}[s] + 1970.01.01 0:00 Z`;

// The model: 5″ + 200″ a² up to ten years, 2000″ a beyond, at 1 au.
{
  const ceres = body(1), AU = 149597870.7;
  const arcsec = (y) => A.orbitDrift(ceres, unix(y)) / AU * 206265;
  assert.ok(Math.abs(arcsec(2030) - 5) < 1 && Math.abs(arcsec(2043) - 1805) < 15 && Math.abs(arcsec(1996) - 40005) < 100, `${arcsec(2030)} ${arcsec(2043)} ${arcsec(1996)}`);
  assert.equal(A.orbitYears(ceres), "2016–2040");
  assert.equal(A.orbitYears({ orbits: [[2461000.5, 2.5, 0.1, 10, 80, 70, 2461100]] }), "2025");
  // the limits: where 2° is reached seen from the body's nearest to the
  // Earth (q − 1 au, at least 1 au)
  for (const [n, from, to] of [[1, 2008, 2009], [4, 2009, 2010], [433, 2009.5, 2010.5], [99942, 2009.5, 2010.5], [134340, 1900, 1930], [90377, 1700, 1800]]) {
    const [a, b] = A.orbitLimits(body(n)).map(year);
    assert.ok(a > from && a < to && Math.abs(b - 2040 - (2016 - a)) < 0.01, `${n}: ${a} ${b}`);
  }
  assert.deepEqual([2026, 2041.2, 2047, 2049, 1990].map((y) => A.orbitRange(ceres, unix(y))), [0, 1, 1, 2, 2]);
  assert.equal(A.orbitRange({ orbit: { q: 1, e: 0.5, i: 0, node: 0, peri: 0, tp: 2451545 } }, 0), 0);
}

// The calculator: errors that cover JPL Horizons (apparent geocentric RA
// and Dec, TT) years from the epochs; [name, JD, ra, dec]. Pluto is the
// body itself, its orbit that of the Pluto–Charon barycentre.
for (const [name, jd, ra, dec, lo, hi] of [["Ceres", 2466900.5, 234.805861233, -12.779929359, 60, 600], ["Vesta", 2456000.5, 9.374196375, -1.550603377, 300, 3000],
  ["Pallas", 2455500.5, 251.614343219, 5.941354132, 600, 6000], ["Eris", 2433282.5, 15.908315174, -19.981788135, 300, 3000],
  ["Pluto", 2426048.5, 108.95237933, 22.115298799, 600, 10000], ["Eros", 2468000.5, 340.545105869, -0.706881648, 600, 9000]]) {
  const r = calc.run(`radec("${name}", ${at(jd)})`);
  assert.equal(r.kind, "value", `${name}: ${r.message}`);
  const [a, d] = r.q.map((q) => q.x.n * 180 / Math.PI), e = r.q[1].x.std * 180 / Math.PI * 3600, k = Math.PI / 180;
  const sep = Math.acos(Math.min(1, Math.sin(dec * k) * Math.sin(d * k) + Math.cos(dec * k) * Math.cos(d * k) * Math.cos((ra - a) * k))) / k * 3600;
  assert.ok(sep <= 3 * e, `${name} at JD ${jd}: ${sep.toFixed(0)}″ from Horizons, more than 3σ (${e.toFixed(0)}″)`);
  assert.ok(e >= lo && e <= hi, `${name} at JD ${jd}: error ${e.toFixed(0)}″`);
}

// beyond the limits: an error, for positions and the rest
for (const src of ['radec("Ceres", 1990.01.01)', 'altaz("Ceres", 1990.01.01, (45[deg], 9[deg]))', 'ecl("Vesta", 2060.01.01)', 'dist("Ceres", 1990.01.01)', 'mag("Ceres", 1990.01.01)',
  'illum("Ceres", 1990.01.01)', 'elong("Ceres", 1990.01.01)', 'rising("Ceres", 1990.01.01, (45[deg], 9[deg]))', 'transit("Ceres", 1990.01.01, (45[deg], 9[deg]))', 'riseaz("Ceres", 1990.01.01, (45[deg], 9[deg]))']) {
  const r = calc.run(src);
  assert.equal(r.kind, "error", src);
  assert.match(r.message, /^(1 Ceres|4 Vesta): its elements \(2016–2040\) hold from 20\d\d-\d\d-\d\d to 20\d\d-\d\d-\d\d; choose a date within that interval$/, `${src}: ${r.message}`);
}
// within them: values, with errors that grow from the epochs
{
  const err = (src) => { const r = calc.run(src); assert.equal(r.kind, "value", `${src}: ${r.message}`); return r.q.x?.std ?? r.q[1].x.std; };
  assert.ok(err('radec("Ceres", 2026.06.01)') * 206265 < 30);
  assert.ok(err('radec("Ceres", 2044.06.01)') > 20 * err('radec("Ceres", 2026.06.01)'));
  assert.ok(err('rising("Ceres", 2044.06.01, (45[deg], 9[deg]))') > err('rising("Ceres", 2026.06.01, (45[deg], 9[deg]))'));
  assert.ok(err('transit("Ceres", 2044.06.01, (45[deg], 9[deg]))') > 60 && err('transit("Ceres", 2026.06.01, (45[deg], 9[deg]))') < 5);
  assert.equal(calc.run('radec("Pluto", 1950.01.01)').kind, "value");
}

// The sky: the card's note, and not drawn beyond the limits
{
  const place = [45.46, 9.19, 120];
  const now = skyFrame(Date.UTC(2026, 10, 30, 21) / 1000, place), ceres = now.bodies.find((o) => o.name === "Ceres");
  assert.ok(!ceres.orbitYears && !ceres.hidden && !objectDetails(ceres, now).includes("Orbital elements"));
  const later = skyFrame(Date.UTC(2043, 5, 1) / 1000, place), c2 = later.bodies.find((o) => o.name === "Ceres");
  assert.ok(!c2.hidden && c2.orbitYears === "2016–2040" && c2.orbitOff > 0.05 && c2.orbitOff < 0.5, JSON.stringify(c2.orbitOff));
  assert.match(objectDetails(c2, later), /Orbital elements for 2016–2040: about \d+′ off at this date/);
  const past = skyFrame(Date.UTC(1990, 0, 1) / 1000, place), c3 = past.bodies.find((o) => o.name === "Ceres");
  assert.ok(c3.hidden && c3.outOfRange && c3.orbitYears === "2016–2040");
  assert.match(objectDetails(c3, past), /Orbital elements for 2016–2040: not shown at this date/);
  assert.equal(searchSky(past, "ceres")[0].name, "Ceres");
  const pluto = past.bodies.find((o) => o.name === "Pluto"), sedna = past.bodies.find((o) => o.name === "Sedna");
  assert.ok(!pluto.hidden && pluto.orbitOff < 1 && !sedna.hidden, `${pluto.orbitOff}`);
  // far in the past, none of them is drawn, and nothing fails
  const ancient = skyFrame(unix(-3000), place);
  assert.ok(ancient.bodies.filter((o) => o.body === "minor" || o.body === "comet").every((o) => o.hidden && o.outOfRange));
}

console.log("minor-bodies: ok");

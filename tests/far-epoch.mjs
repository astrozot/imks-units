// Far epochs, −13000 to 16999, and the edges of each model's span: run with
// node tests/far-epoch.mjs
//
// The planets' moons only within their series' spans (MOON_SPANS, read
// here, not copied), the Moon's rotation locked to its mean motion,
// Saturn's rings and the planets' faces, the seasons, and the sky as a
// whole: finite where they should be, against JPL Horizons where it is
// cheap, within sane bounds elsewhere.

import assert from "node:assert/strict";
import fs from "node:fs";

const root = new URL("../", import.meta.url);
const window = {};
new Function("window", fs.readFileSync(new URL("js/data.js", root), "utf8"))(window);
const { createCalculator } = await import(new URL("js/defs.js", root));
const A = await import(new URL("js/astro.js", root));
const { MOONS, MOON_SPANS } = await import(new URL("js/moons.js", root));
const { MIN_SKY_YEAR, MAX_SKY_YEAR } = await import(new URL("js/coelumtime.js", root));
const { skyFrame, objectDetails } = await import(new URL("js/coelum.js", root));
const { calc } = createCalculator({ constants: window.IMKS_DATA.constants });

const DAY = 86400, R = Math.PI / 180;
const finite = (x) => Number.isFinite(x);
const allFinite = (v) => (Array.isArray(v) ? v : Object.values(v)).every((x) => typeof x !== "number" || finite(x));
// the Unix time (UT) of 1 January (noon) of an astronomical year, and of
// a Julian day of TT
const yearStart = (y) => { const d = new Date(0); d.setUTCFullYear(y, 0, 1); d.setUTCHours(12); return d.getTime() / 1000; };
const tt = (jd) => A.unixOfTT(jd);
const at = (t) => `${t}[s] + 1970.01.01 0:00 Z`;
const EDGES = [MIN_SKY_YEAR, -8000, -3000, 1000, 2026, 6000, 12000, MAX_SKY_YEAR];

// The planets' moons: within each span, moons with finite places; a day
// outside it, the planet alone (outOfRange), no events, and the
// calculator's errors naming the span.
for (const [planet, [from, to]] of Object.entries(MOON_SPANS)) {
  const span = A.moonSpan(planet).join("–"), Name = planet[0].toUpperCase() + planet.slice(1);
  for (const jd of [from, from + 1, (from + to) / 2, to - 1, to]) {
    const t = tt(jd);
    assert.ok(A.moonsInRange(planet, t), `${planet} at JD ${jd} in range`);
    const m = A.moons(planet, t);
    assert.ok(!m.outOfRange && m.moons.length > 0, `${planet} at JD ${jd}: moons`);
    for (const o of m.moons) assert.ok(finite(o.east) && finite(o.north) && finite(o.view.x) && finite(o.view.y) && finite(o.view.z), `${planet} ${o.name} at JD ${jd}`);
  }
  for (const jd of [from - 1, to + 1]) {
    const t = tt(jd);
    assert.ok(!A.moonsInRange(planet, t), `${planet} at JD ${jd} out of range`);
    const m = A.moons(planet, t);
    assert.ok(m.outOfRange && m.moons.length === 0 && finite(m.radius) && m.pole.every(finite), `${planet} at JD ${jd}: the planet alone`);
    const first = Object.keys(MOONS[planet].moons)[0];
    assert.throws(() => A.moonEvents(first, t, 1), RangeError, `${first} events at JD ${jd}`);
    const r = calc.run(`moons("${Name}", ${at(t)})`);
    assert.equal(r.kind, "error", `moons("${Name}") at JD ${jd}`);
    assert.ok(r.message.includes(span), r.message);
    const p = calc.run(`moonpos("${first}", ${at(t)})`);
    assert.equal(p.kind, "error", `moonpos("${first}") at JD ${jd}`);
    assert.ok(p.message.includes(span), p.message);
  }
  // the card says so
  const far = skyFrame(yearStart(MIN_SKY_YEAR + 1), [45, 9, 0]), body = far.bodies.find((o) => o.body === planet);
  assert.match(objectDetails(body, far), new RegExp(`Fitted for ${span}: not shown at this date`));
}

// The Moon's rotation (moonOrientation, through moonDisk): over 13
// anomalistic months the point below the Earth averages the mean meridian
// within 0.25°, swings within the librations (±8.5° in longitude, ±7°
// in latitude), and the pole stays 1.54° ± 0.07° (the physical
// librations) from the ecliptic's
for (const y of EDGES) {
  const t0 = Math.min(Math.max(yearStart(y), yearStart(MIN_SKY_YEAR)), yearStart(MAX_SKY_YEAR) - 360 * DAY);
  const lons = [], lats = [];
  for (let k = 0; k < 1000; k++) {
    const t = t0 + k * 13 * 27.554550 / 1000 * DAY, P = A.equatorial("moon", t), m = A.moonDisk(t, P), o = A.moonOrientation(A.centuries(t), P);
    assert.ok(finite(m.facing.lon) && m.pole.every(finite) && o.pole.every(finite) && finite(o.lat), `Moon at ${t}`);
    lons.push(m.facing.lon); lats.push(Math.asin(m.pole[2]) / R);
    if (k % 100 === 0) {
      // the pole from the ecliptic's pole of date (true equator: the
      // ecliptic pole at the true obliquity)
      const f = A.apparentFrame(A.centuries(t)), eps = f.eps + f.deps, tilt = Math.acos(o.pole[1] * -Math.sin(eps) + o.pole[2] * Math.cos(eps)) / R;
      assert.ok(Math.abs(Math.hypot(...o.pole) - 1) < 1e-12 && Math.abs(tilt - 1.5424) < 0.07, `the Moon's pole in ${y}: ${tilt}° from the ecliptic's`);
    }
  }
  const mean = lons.reduce((s, x) => s + x, 0) / lons.length;
  assert.ok(Math.abs(mean) <= 0.25, `the Moon's mean sub-Earth longitude in ${y}: ${mean.toFixed(3)}°`);
  assert.ok(Math.max(...lons.map(Math.abs)) < 8.5 && Math.max(...lats.map(Math.abs)) < 7, `the Moon's librations in ${y}: ${Math.min(...lons).toFixed(2)}…${Math.max(...lons).toFixed(2)}, ${Math.min(...lats).toFixed(2)}…${Math.max(...lats).toFixed(2)}`);
}
// against Horizons (DE441's own librations): the point below the Earth's
// center, east longitude and latitude, at 0h TT of 1 January of 1000, 1700,
// 2300 and 3000, to 0.05°
for (const [jd, lon, lat] of [[2086302.5, 4.823814, -6.516675], [2341972.5, -7.69, 5.291517], [2561117.5, -3.847798, 5.785518], [2816787.5, -4.361103, -6.644701]]) {
  const t = tt(jd), m = A.moonDisk(t, A.equatorial("moon", t)), gotLat = Math.asin(m.pole[2]) / R;
  assert.ok(Math.abs(m.facing.lon - lon) < 0.05 && Math.abs(gotLat - lat) < 0.05, `the Moon's libration at JD ${jd}: ${m.facing.lon.toFixed(3)}, ${gotLat.toFixed(3)}, not ${lon}, ${lat}`);
}

// Saturn's rings: the Earth's latitude above them (planetocentric), from
// Horizons' planetodetic sub-observer latitude (Saturn's centre, 1750–2250),
// to 0.05°; and at all epochs within ±29°, turning over in half a Saturn
// year (15 years)
const centric = (deg) => Math.atan(0.90204 ** 2 * Math.tan(deg * R)) / R;
for (const [jd, lat] of [[2364161.5, -1.897131], [2415020.5, 31.65022], [2461041.5, -1.170179], [2539203.5, -29.208169]]) {
  const B = Math.asin(A.moons("saturn", tt(jd)).pole[2]) / R;
  assert.ok(Math.abs(B - centric(lat)) < 0.05, `Saturn's rings at JD ${jd}: ${B.toFixed(3)}°, not ${centric(lat).toFixed(3)}°`);
}
for (const y of EDGES) {
  const t0 = Math.min(yearStart(y), yearStart(MAX_SKY_YEAR) - 30 * 365.25 * DAY), Bs = [];
  for (let k = 0; k <= 60; k++) {
    const t = t0 + k * 0.5 * 365.25 * DAY, s = A.moons("saturn", t), B = Math.asin(s.pole[2]) / R;
    assert.ok(finite(B) && Math.abs(B) < 29 && finite(A.magnitude("saturn", t)) && finite(s.facing.lon), `Saturn in ${y} + ${k / 2}: B ${B}`);
    Bs.push(B);
  }
  assert.ok(Math.max(...Bs) > 15 && Math.min(...Bs) < -15, `Saturn's rings in ${y}–${y + 30}: ${Math.min(...Bs).toFixed(1)}…${Math.max(...Bs).toFixed(1)}`);
}

// The planets' disks and central meridians, the Moon's disk: finite at
// every epoch, the poles unit vectors
for (const y of EDGES) for (const day of [0, 100, 200]) {
  const t = yearStart(y) + day * DAY;
  for (const planet of ["mercury", "venus"]) {
    const d = A.planetDisk(planet, t);
    assert.ok(finite(d.radius) && d.radius > 0 && Math.abs(Math.hypot(...d.pole) - 1) < 1e-9 && d.sun.every(finite) && finite(d.facing.lon), `${planet} in ${y}`);
  }
  for (const planet of ["mars", "jupiter", "saturn", "uranus", "neptune"]) {
    const m = A.moons(planet, t);
    assert.ok(finite(m.radius) && Math.abs(Math.hypot(...m.pole) - 1) < 1e-9 && m.sun.every(finite) && allFinite(m.facing), `${planet} in ${y}: ${JSON.stringify(m.facing)}`);
    assert.ok(finite(A.magnitude(planet, t)), `${planet}'s magnitude in ${y}`);
  }
  for (const body of ["sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune"]) {
    const p = A.equatorial(body, t), a = A.aspect(body, t);
    assert.ok(allFinite(p) && finite(a.phase) && finite(a.elong), `${body} in ${y}`);
  }
}

// The seasons: the Sun's apparent longitude at each equinox and solstice
// is the season's (to 0.1″), in its year and in order, at both ends of the
// span and at the years around them; none outside it
for (const y of [MIN_SKY_YEAR, MIN_SKY_YEAR + 1, -6000, 0, 2026, 9000, MAX_SKY_YEAR - 1, MAX_SKY_YEAR]) {
  const ts = [0, 1, 2, 3].map((k) => A.season(y, k));
  ts.forEach((t, k) => {
    assert.ok(finite(t), `season ${k} of ${y}`);
    const off = ((A.solarLongitude(t) - 90 * k + 540) % 360) - 180;
    assert.ok(Math.abs(off) * 3600 < 0.1, `season ${k} of ${y}: the Sun ${(off * 3600).toFixed(3)}″ from ${90 * k}°`);
    assert.equal(new Date(t * 1000).getUTCFullYear(), y, `season ${k} of ${y} in its year`);
  });
  for (let k = 1; k < 4; k++) assert.ok(ts[k] - ts[k - 1] > 88 * DAY && ts[k] - ts[k - 1] < 95 * DAY, `seasons of ${y} in order`);
}
assert.equal(A.season(MIN_SKY_YEAR - 1, 0), null);
assert.equal(A.season(MAX_SKY_YEAR + 1, 0), null);

// The whole sky at the ends of the span: every body, star and moon placed
// or hidden, nothing NaN; and the calculator's positions there
for (const t of [yearStart(MIN_SKY_YEAR) + 3600, yearStart(MAX_SKY_YEAR) + 360 * DAY]) {
  const f = skyFrame(t, [45.46, 9.19, 120]);
  for (const o of f.bodies) assert.ok(o.hidden || finite(o.ra) && finite(o.dec) && finite(o.alt) && finite(o.az), `${o.name} at ${t}`);
  assert.ok(f.bodies.filter((o) => o.body === "minor" || o.body === "comet").every((o) => o.hidden && o.outOfRange), "minor bodies far from their epochs");
  assert.ok(f.stars.every((o) => finite(o.ra) && finite(o.dec)), `stars at ${t}`);
  for (const name of ["Sun", "Moon", "Mars", "Saturn", "Neptune", "Sirius"]) {
    const r = calc.run(`radec("${name}", ${at(t)})`);
    assert.equal(r.kind, "value", `radec("${name}") at ${t}: ${r.message}`);
    assert.ok(r.q.every((q) => finite(q.x.n) && finite(q.x.std)), `radec("${name}") at ${t}`);
  }
  const r = calc.run(`radec("Ceres", ${at(t)})`);
  assert.equal(r.kind, "error");
  assert.match(r.message, /its elements \(2016–2040\) hold from/);
}

console.log("far-epoch: ok");

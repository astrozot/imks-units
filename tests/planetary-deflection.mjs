// Planetary light deflection in the native/DE440 reduction against
// Skyfield and ERFA (tools/planetary-deflection-reference.py): real close
// approaches of chart stars to Jupiter and Saturn, 1900–2100, stars at the
// limbs of the giant planets, moons near their planet's limb and the
// Earth's deflection for a local observer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readPrecisionPack } from '../js/precisionpack.js';
import { makePrecisionEphemeris } from '../js/precisionephem.js';
import { nativeEphemerisPack } from '../js/precisionnative.js';

const R = Math.PI / 180, MAS = 3.6e6;
const fixtures = new URL('fixtures/', import.meta.url);
const reference = JSON.parse(fs.readFileSync(new URL('planetary-deflection.json', fixtures)));
const legacy = new Map(), legacyPack = (year) => {
  if (!legacy.has(year)) { const b = fs.readFileSync(new URL(`../data/precision/${year}.bin`, import.meta.url)); legacy.set(year, readPrecisionPack(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))); }
  return legacy.get(year);
};
const files = Object.fromEntries(['de440', 'jup365', 'sat441'].map((id) => [id, fs.readFileSync(new URL(`${id}-native.bsp`, fixtures))]));
const descriptors = Object.fromEntries(Object.entries(files).map(([id, b]) => [id, { bytes: b.length }]));
const read = async (id, offset, length) => new Uint8Array(files[id].subarray(offset, offset + length));
// RA × cos Dec and Dec, mas, from a to b.
const shift = (a, b) => [((b.ra - a.ra + 540) % 360 - 180) * Math.cos(a.dec * R) * MAS, (b.dec - a.dec) * MAS];

const rows = [];
let maxSkyfield = 0, maxErfa = 0, maxShift = 0;
for (const q of reference.cases) {
  const pack = q.kind === 'moon' ? readPrecisionPack(await nativeEphemerisPack({ kind: 'position', body: q.body, t: q.t, place: q.place || [0, 0, 0] }, descriptors, read)) : legacyPack(new Date(q.t * 1000).getUTCFullYear());
  const on = makePrecisionEphemeris(pack, { allowBarycentres: true }), off = makePrecisionEphemeris(pack, { allowBarycentres: true, planetaryDeflection: false });
  const body = q.kind === 'moon' ? q.body : q.star;
  const at = (e) => q.place ? e.topocentric(body, q.t, q.place) : e.equatorial(body, q.t);
  const d = shift(at(off), at(on)), size = Math.hypot(...d);
  const sky = Math.hypot(d[0] - q.skyfield[0], d[1] - q.skyfield[1]), erfa = Math.hypot(d[0] - q.erfa[0], d[1] - q.erfa[1]);
  // Shifts up to 16 mas; Skyfield takes the deflectors at their exact
  // positions, ERFA and the app back them up linearly.
  assert.ok(sky < 0.01, `${q.label} ${q.ratio}: ${sky} mas vs Skyfield`);
  assert.ok(erfa < 0.005, `${q.label} ${q.ratio}: ${erfa} mas vs ERFA`);
  maxSkyfield = Math.max(maxSkyfield, sky); maxErfa = Math.max(maxErfa, erfa); maxShift = Math.max(maxShift, size);
  rows.push({ label: q.label, ratio: q.ratio, place: Boolean(q.place), shiftMas: +size.toFixed(4), skyfieldMas: +sky.toFixed(4), erfaMas: +erfa.toFixed(4) });
}
// The planet's own light is never deflected by itself; a moon's light,
// passing its planet, by hundredths of a mas at most.
const year = legacyPack(2009), t = Date.UTC(2009, 7, 3, 12) / 1000;
for (const body of ['jupiter', 'saturn']) {
  const a = makePrecisionEphemeris(year).equatorial(body, t), b = makePrecisionEphemeris(year, { planetaryDeflection: false }).equatorial(body, t);
  assert.ok(Math.hypot(...shift(a, b)) < 1e-3, `${body} is not deflected by itself`);
}
for (const q of reference.cases.filter((x) => x.kind === 'moon')) assert.ok(Math.hypot(...q.skyfield) < (q.place ? 0.5 : 0.02), q.label);

// Cost (not asserted): local star positions at new instants, each reading
// the four deflectors' records, and a local occultation of 45 Cap by
// Jupiter (3 August 2009), medians of interleaved runs.
const { occultationLocal } = await import('../js/astro.js');
const star = reference.cases.find((q) => q.hip === 107302).star, place = [-33.87, 151.21, 50], begin = Date.parse('2009-08-03T23:56:00Z') / 1000;
const timing = { without: { star: [], occultation: [] }, with: { star: [], occultation: [] } };
const contacts = {};
for (let run = 0; run < 25; run++) for (const on of [false, true]) {
  const e = makePrecisionEphemeris(year, { planetaryDeflection: on, allowBarycentres: true }), k = on ? 'with' : 'without';
  let s = performance.now();
  for (let i = 0; i < 2000; i++) e.topocentric(star, begin + i * 60, place);
  timing[k].star.push((performance.now() - s) / 2000 * 1000);
  s = performance.now(); contacts[k] = occultationLocal(star, 'jupiter', begin, place, e); timing[k].occultation.push(performance.now() - s);
}
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const performanceReport = Object.fromEntries(Object.entries(timing).map(([k, v]) => [k, { starPositionMicroseconds: +median(v.star).toFixed(2), occultationMilliseconds: +median(v.occultation).toFixed(2) }]));
// Jupiter pushes the star outward: it disappears later and reappears earlier.
const contactShiftSeconds = { C1: contacts.with.C1 - contacts.without.C1, C4: contacts.with.C4 - contacts.without.C4 };
assert.ok(contactShiftSeconds.C1 > 3 && contactShiftSeconds.C4 < -3, 'Jupiter deflection moves the 45 Cap contacts by seconds');
const report = { status: 'Planetary deflection agrees with Skyfield and ERFA', reference: reference.source, cases: rows.length, maxShiftMas: maxShift, maxDifferenceSkyfieldMas: maxSkyfield, maxDifferenceErfaMas: maxErfa, occultation45CapContactShiftSeconds: contactShiftSeconds, performance: { node: process.version, method: 'Medians of 25 interleaved runs; legacy DE440s pack (all four deflectors present)', ...performanceReport }, rows };
if (process.argv.includes('--report')) fs.writeFileSync(new URL('../data/planetary-deflection-validation.json', import.meta.url), JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({ ...report, rows: undefined }, null, 1));

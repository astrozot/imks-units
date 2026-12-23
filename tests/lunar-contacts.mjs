// Terrain-aware lunar contacts (js/lunarcontacts.js): the method against
// analytic circles, then the LOLA map against published limb-corrected
// eclipse contacts, IOTA occultation timings and their limb heights, and a
// graze. Absolute times allow for ΔT and ephemeris updates; shifts and
// durations are compared more tightly.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { solarLocal, occultationLocal, topocentric, moonDisk } from '../js/astro.js';
import { solarLimbContacts, occultationLimbContacts } from '../js/lunarcontacts.js';
import { limbSampler } from '../js/lunarlimb.js';
import { readLunarDEM } from '../tools/lunar-dem.mjs';

const RAD = Math.PI / 180, K_LIMB = 0.2725076 * 6378.137;
const T = (s) => Date.parse(s) / 1000;
const dms = (d, m = 0, s = 0) => Math.sign(d || 1) * (Math.abs(d) + m / 60 + s / 3600);
const sep = (a, b) => {
  const u = (p) => [Math.cos(p.dec * RAD) * Math.cos(p.ra * RAD), Math.cos(p.dec * RAD) * Math.sin(p.ra * RAD), Math.sin(p.dec * RAD)];
  const x = u(a), y = u(b);
  return Math.atan2(Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]), x[0] * y[0] + x[1] * y[1] + x[2] * y[2]) / RAD;
};
const root = (f, a, b) => { let fa = f(a); for (let i = 0; i < 60; i++) { const m = (a + b) / 2, fm = f(m); if ((fm > 0) === (fa > 0)) { a = m; fa = fm; } else b = m; } return (a + b) / 2; };

// 1. A Moon of constant height is a circle: the contacts are those of a
// sphere 2 km larger, found here by bisection of the topocentric distance.
const flat = { width: 1024, height: 512, data: new Uint16Array(1024 * 512).fill((2 + 10) * 2000) };
{
  const place = [32.7767, -96.797, 140], e = solarLocal(T('2024-04-08T18:42Z'), place);
  const r = solarLimbContacts(e, place, { field: flat });
  for (const k of ['C1', 'C2', 'C3', 'C4']) assert.ok(Math.abs(r.smooth[k] - e[k]) < 0.12, `smooth ${k} reproduces solarLocal (its bisection stops at 0.2 s)`);
  const gap = (big, inner) => (t) => {
    const m = topocentric('moon', t, place), s = topocentric('sun', t, place);
    const moon = Math.asin((1737.4 + big) / m.dist) / RAD, sun = Math.asin(695700 / s.dist) / RAD;
    return sep(m, s) - (inner ? Math.abs(moon - sun) : moon + sun);
  };
  const expected = { C1: root(gap(2), e.C1 - 60, e.C1 + 60), C2: root(gap(2, true), e.C2 - 30, e.C2 + 30), C3: root(gap(2, true), e.C3 - 30, e.C3 + 30), C4: root(gap(2), e.C4 - 60, e.C4 + 60) };
  for (const k of ['C1', 'C2', 'C3', 'C4']) assert.ok(Math.abs(r.absolute[k] - expected[k]) < 0.05, `uniform 2 km terrain moves ${k} as a larger sphere: ${r.absolute[k] - expected[k]}`);
  assert.ok(r.shifts.C2 < -0.5 && r.shifts.C3 > 0.5 && r.central, 'a larger Moon lengthens totality');
  // occultations: the smooth limb is k = 0.2725076 Earth radii
  const spica = { ra: 201.29824736, dec: -11.16131949, pmra: -42.35, pmdec: -30.67, plx: 13.06, rv: 1 };
  const where = [-33.87, 151.21, 50], o = occultationLocal(spica, 'moon', T('2025-03-17T00:00Z'), where);
  if (o) {
    const c = occultationLimbContacts(o, spica, where, { field: flat });
    assert.ok(Math.abs(c.smooth.C1 - o.C1) < 0.12 && Math.abs(c.smooth.C4 - o.C4) < 0.12, 'smooth occultation contacts reproduce occultationLocal');
    const g = (t) => { const m = topocentric('moon', t, where), s = topocentric(spica, t, where); return sep(m, s) - Math.asin((1737.4 + 2) / m.dist) / RAD; };
    assert.ok(Math.abs(c.absolute.C1 - root(g, o.C1 - 60, o.C1 + 60)) < 0.05 && Math.abs(c.absolute.C4 - root(g, o.C4 - 60, o.C4 + 60)) < 0.05, 'star contacts on a 1739.4 km sphere');
    assert.equal(c.events.length, 2);
    assert.ok(1737.4 + 2 > K_LIMB && c.shifts.C1 < 0 && c.shifts.C4 > 0);
  }
}

const dem = new URL('../img/planets/moon-heights-16.png', import.meta.url);
if (!fs.existsSync(dem)) { console.log('Lunar contacts: analytic checks passed; elevation map missing, skipped references'); process.exit(0); }
const field = readLunarDEM(dem);
const hms = (t) => (t === null ? '—' : new Date(t * 1000).toISOString().slice(11, 22));
const at = (date, clock) => (clock ? T(`${date}T${clock}Z`) : null);

// 2. Limb heights against the Lunar Occultation Archive (Herald & Gault,
// VizieR VI/132C: LOLA 1/512°, DE440, limb heights in ″ above the mean limb
// of k): time, site, PA, LimbH. The k limb is 0.69 km (≈0.37″) above the
// 1737.4 km sphere of the map.
const ARCHIVE = [
  ['2020-11-22T20:48:54.48Z', [dms(51, 55, 41.2), -dms(1, 18, 46.3), 120], 96.37, 1.467],
  ['2021-04-21T07:17:26.11Z', [-dms(43, 28, 52.9), dms(172, 6, 24.4), 210], 106.40, 1.504],
  ['2021-04-22T20:48:39.64Z', [dms(51, 54, 13.6), dms(6, 15, 36.9), 22], 104.30, 1.399],
  ['2021-04-27T21:52:35.25Z', [dms(51, 54, 13.6), dms(6, 15, 36.9), 22], 283.36, -2.031],
  ['2021-06-21T18:30:59.215Z', [dms(44, 1, 55.3), dms(42, 50, 43.8), 621], 92.38, 0.855],
  ['2021-08-02T23:32:29.41Z', [dms(43, 44, 9.9), dms(42, 40, 3.2), 2107], 276.52, -1.072],
  ['2021-08-14T09:10:54.80Z', [-dms(43, 28, 52.9), dms(172, 6, 24.4), 210], 143.25, 0.980],
  ['2021-08-18T10:02:19.89Z', [-dms(43, 28, 52.9), dms(172, 6, 24.4), 210], 155.79, 2.222],
];
const heights = ARCHIVE.map(([time, place, pa, limbH]) => {
  const t = T(time), M = topocentric('moon', t, place), disk = moonDisk(t, M, place);
  return (limbSampler(disk, field)((pa + 90) * RAD) - 1) * disk.radius * 3600 - limbH;
});
const mean = heights.reduce((a, b) => a + b) / heights.length;
assert.ok(mean > 0.25 && mean < 0.42, `limb heights offset by the radii (k − 1737.4 km): ${mean}`);
for (const d of heights) assert.ok(Math.abs(d - mean) < 0.15, `limb height within 0.15″ of the archive's: ${d - mean}`);

// 3. Observed occultation times (same archive; GPS/NTP, ≤ 0.1 s), star
// places from XZ80Q (I/291): the terrain must explain most of the smooth
// limb's residuals.
const star = (ra, dec, pmRA, pmDE, plx, rv = 0) => ({ ra: 15 * ra, dec, pmra: pmRA * 150 * Math.cos(dec * RAD), pmdec: pmDE * 10, plx, rv });
const X50394 = star(dms(21, 31, 45.1588), -dms(20, 9, 39.826), -0.058, -0.48, 0), S190434 = star(dms(21, 33, 4.2738), -dms(20, 17, 13.541), 0.287, -1.9, 0);
const ZC2033 = star(dms(14, 12, 53.7458), -dms(10, 16, 25.326), 0.0545, 14.079, 15, -4), S186332 = star(dms(18, 8, 7.2011), -dms(25, 20, 58.021), 0.016, -0.42, 0);
const ZC25 = star(dms(0, 14, 1.2297), -dms(3, 54, 31.766), 0.3141, -1.886, 4, -23), S79470 = star(dms(7, 31, 39.1889), dms(23, 59, 59.515), -0.0487, -0.555, 2);
const TIMINGS = [
  [X50394, '2020-12-18T16:55:33.50Z', [dms(50, 55, 17.7), dms(4, 20, 25.4), 28]],
  [S190434, '2020-12-18T17:38:15.67Z', [dms(50, 55, 17.7), dms(4, 20, 25.4), 28]],
  [S79470, '2021-02-23T19:14:27.60Z', [dms(51, 54, 13.6), dms(6, 15, 36.9), 22]],
  [ZC2033, '2021-08-14T09:10:54.80Z', [-dms(43, 28, 52.9), dms(172, 6, 24.4), 210]],
  [S186332, '2021-08-18T09:19:07.13Z', [-dms(43, 28, 52.9), dms(172, 6, 24.4), 210]],
  [ZC25, '2021-10-18T12:54:51.30Z', [dms(22, 27, 6.2), dms(114, 10, 33.8), 6]],
];
let smoothSq = 0, limbSq = 0;
for (const [target, time, place] of TIMINGS) {
  const t = T(time), e = occultationLocal(target, 'moon', t, place), c = occultationLimbContacts(e, target, place, { field });
  smoothSq += (t - e.C1) ** 2; limbSq += (t - c.contacts.C1) ** 2;
  assert.ok(Math.abs(t - c.contacts.C1) < 1.2, `${time}: limb-corrected disappearance within 1.2 s: ${t - c.contacts.C1}`);
}
const rms = (s) => Math.sqrt(s / TIMINGS.length);
assert.ok(rms(limbSq) < 0.6 * rms(smoothSq), `terrain reduces occultation residuals: ${rms(smoothSq)} → ${rms(limbSq)}`);

// 4. A graze (ZC 709, 2021-09-27, Agrigento, IOTA/ES): observed from
// 01:23:29.4 (first disappearance) to 01:28:47.9 (last reappearance) with
// nine blinks in between.
{
  const ain = star(dms(4, 42, 14.7007), dms(22, 57, 24.943), -0.0206, -2.033, 8, 15), place = [dms(37, 19, 2.3), dms(13, 29, 37.2), 170];
  const e = occultationLocal(ain, 'moon', T('2021-09-27T01:25Z'), place), c = occultationLimbContacts(e, ain, place, { field });
  assert.ok(c.events.length >= 6, `the graze blinks: ${c.events.length}`);
  assert.ok(Math.abs(c.events[0][0] - T('2021-09-27T01:23:29.42Z')) < 3 && Math.abs(c.events.at(-1)[0] - T('2021-09-27T01:28:47.85Z')) < 3, 'graze span');
}

// 5. Limb-corrected eclipse contacts. Jubier's Solar Eclipse Maestro (BAA
// sheets, Kaguya/LRO profile) and NASA eclipse bulletins (Espenak), all at
// 959.63″; Irwin (JOA 2024-4) at 959.95″ near the southern limit.
const ECLIPSES = [
  ['Longyearbyen 2015', '2015-03-20', [78 + 13.328 / 60, 15 + 39.028 / 60, 6.1], 959.63, '10:10:44.3', '10:13:08.7', 1.0, 0.8],
  ['Kapp Linné 2015', '2015-03-20', [78 + 3.723 / 60, 13 + 36.98 / 60, 2.8], 959.63, '10:09:50.6', '10:12:18.9', 1.0, 0.8],
  ['2009 central line', '2009-07-22', [dms(30, 49, 0.1), dms(116, 16, 9.9), 0], 959.63, '01:27:09.6', '01:32:44.4', 1.5, 2],
  ['2010 central line', '2010-07-11', [-dms(19, 18, 36.1), -dms(122, 59, 21.3), 0], 959.63, '19:27:22.9', '19:32:37.0', 2.0, 2],
  ['2012 central line', '2012-11-13', [-dms(16, 25, 20.7), dms(145, 4, 43.2), 0], 959.63, '20:37:56.1', '20:39:57.9', 2.5, 2],
  ['Vale 2017 (Irwin, ApJS 256, 36)', '2017-08-21', [dms(43, 57, 10.9), -dms(117, 13, 9.8), 711], 959.63, '17:25:34.3', '17:26:06.9', 8, 10],
  ['Stephenville 2024', '2024-04-08', [dms(32, 12, 58.2), -dms(98, 12, 9.7), 348], 959.95, '18:39:06.1', '18:39:19.0', 8, 10],
];
const rows = [];
for (const [name, date, place, sunRadius, C2, C3, tolerance, durationTolerance] of ECLIPSES) {
  const e = solarLocal(at(date, C2), place), r = solarLimbContacts(e, place, { field, sunRadius });
  const c2 = at(date, C2), c3 = at(date, C3);
  rows.push([name, (r.smooth.C3 - r.smooth.C2).toFixed(1), (r.absolute.C3 - r.absolute.C2).toFixed(1), (c3 - c2).toFixed(1), hms(r.absolute.C2), C2, hms(r.absolute.C3), C3]);
  assert.ok(Math.abs(r.absolute.C2 - c2) < tolerance && Math.abs(r.absolute.C3 - c3) < tolerance, `${name}: limb-corrected C2/C3 within ${tolerance} s`);
  assert.ok(Math.abs(r.absolute.C3 - r.absolute.C2 - (c3 - c2)) < durationTolerance, `${name}: duration within ${durationTolerance} s`);
}
console.log('Lunar contacts: limb-corrected totality (s, smooth → terrain vs reference):');
for (const row of rows) console.log(`  ${row[0]}: ${row[1]} → ${row[2]} vs ${row[3]}; C2 ${row[4]} vs ${row[5]}, C3 ${row[6]} vs ${row[7]}`);
console.log(`Lunar contacts checks passed: limb heights ${mean.toFixed(3)}″ ± ${Math.max(...heights.map((d) => Math.abs(d - mean))).toFixed(3)}″; occultation rms ${rms(smoothSq).toFixed(2)} s → ${rms(limbSq).toFixed(2)} s`);

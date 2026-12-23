// The Events panel over a local horizon (js/eventsky.js): flat, as without
// it; a wall to the east; a valley 20° deep; one nothing rises over.
import assert from 'node:assert/strict';
import { eventSky, eventSkyKey } from '../js/eventsky.js';
import { horizontal, solarLocal } from '../js/astro.js';
import { horizonEvent } from '../js/archaeo.js';
import { lunarOccultations } from '../js/occultations.js';
import { heliacalEvent } from '../js/heliacal.js';
import { solarEclipses, lunarEclipses, planetConjunctions, equinoxesSolstices, lunarStandstills, satellitePassesSeen } from '../js/eventspanel.js';

const day = 86400, start = Date.UTC(2026, 6, 1) / 1000, place = [45.4642, 9.19, 120];
const at = (terrain, air = {}) => eventSky({ place, terrain, ...air });
const flat = at(null), level = at(() => 0), east = at((az) => (az < 180 ? 60 : 0)), bowl = at(() => 20), pit = at(() => 89.9);
const times = (r) => r.list.map((x) => Math.round(x.t));

// Keys: the same skyline and air again, another skyline, another air
const wall = () => 5;
assert.equal(eventSkyKey({ place, terrain: wall }), at(wall).key);
assert.notEqual(at(wall).key, at(() => 5).key);
assert.notEqual(at(wall).key, at(wall, { temperature: -20 }).key);

// Spans: the Sun over a level horizon in a day, against horizonEvent
const noon = Date.UTC(2026, 6, 10, 11) / 1000;
const [[rise, set]] = flat.spans('sun', noon - day / 2, noon + day / 2);
assert.ok(Math.abs(rise - horizonEvent('sun', noon - day / 2, place, true, { settings: {} }).t) < 1);
assert.ok(Math.abs(set - horizonEvent('sun', noon - day / 2, place, false, { settings: {} }).t) < 1);
// colder and denser air lifts it: it rises earlier
const cold = at(null, { temperature: -20, pressure: 1040 }).spans('sun', noon - day / 2, noon + day / 2)[0];
assert.ok(rise - cold[0] > 10 && rise - cold[0] < 120, `${rise - cold[0]} s`);
// a peak in the Sun's way splits the day in two; what hides it is told
const azNoon = horizontal('sun', noon, place).az, peak = at((az) => (Math.abs(az - azNoon) < 5 ? 80 : 0));
assert.equal(peak.spans('sun', noon - day / 2, noon + day / 2).length, 2);
assert.equal(peak.look('sun', noon).hidden, 'skyline');
assert.equal(peak.look('sun', noon - day / 2).hidden, 'horizon');
assert.equal(flat.look('sun', noon).hidden, null);

// Solar eclipses: flat, those of the level horizon without it
const solar = solarEclipses(start, place, 6);
assert.deepEqual(times(solarEclipses(start, place, 6, flat)), times(solar));
assert.deepEqual(times(solarEclipses(start, place, 6, level)), times(solar));
// 12 August 2026 at Milan: the Sun sets eclipsed; in the valley it never shows
const august = solarEclipses(start, place, 1, flat).list[0];
assert.equal(new Date(august.t * 1000).toISOString().slice(0, 10), '2026-08-12');
assert.ok(!august.view.whole && august.view.spans.length === 1);
assert.notEqual(times(solarEclipses(start, place, 1, bowl))[0], times(solar)[0], 'hidden by the valley: not listed');
for (const x of solarEclipses(start, place, 6, bowl).list) {
  assert.ok(x.view.spans.flat().every((t) => horizontal('sun', t, place).alt > 19.5));
  if (x.view.max) assert.ok(x.view.covered < x.l.obscuration);
}
// behind the eastern wall until noon: seen from the time it clears it
const partly = solarEclipses(start, place, 6, east).list.find((x) => x.view.spans[0][0] > x.l.C1 + 1);
if (partly) assert.equal(east.look('sun', partly.l.C1).hidden === null, false);

const lunar = lunarEclipses(start, place, 8);
assert.deepEqual(times(lunarEclipses(start, place, 8, flat)), times(lunar));
const deep = lunarEclipses(start, place, 8, bowl).list;
assert.ok(deep.every((x) => x.view.spans.length) && deep.some((x) => !x.view.whole));
assert.ok(deep.at(-1).t > lunar.list.at(-1).t, 'some are hidden: the list goes further');
// nothing in view: the searches end, with nothing
const began = Date.now();
assert.equal(solarEclipses(start, place, 4, pit).list.length, 0);
assert.equal(lunarEclipses(start, place, 4, pit).list.length, 0);
assert.ok(Date.now() - began < 60000, `${Date.now() - began} ms`);

const occ = (sky) => lunarOccultations(start, 240, place, {}, sky), o0 = await occ(null), o1 = await occ(flat), o2 = await occ(bowl), o3 = await occ(pit);
assert.ok(o0.length > 3);
assert.deepEqual(o1.map((x) => x.name), o0.map((x) => x.name));
assert.ok(o2.length < o0.length && o2.every((x) => [x.in, x.out].some((c) => c.seen && c.alt > 19.5)));
assert.equal(o3.length, 0);
const stop = {}, pending = lunarOccultations(start, 45, place, stop, bowl);
stop.stop = true;
assert.equal(await pending, null, 'cancelled');

const conj = async (sky) => (await planetConjunctions(start, 60 * day, place, {}, sky)).map((x) => Math.round(x.t));
const c0 = await conj(null), c1 = await conj(flat), c2 = await conj(bowl);
assert.deepEqual(c1, c0);
assert.ok(c2.length < c0.length && c2.every((t) => c0.includes(t)));

// Azimuths: level without the option, narrower in the valley
const az = (sky) => equinoxesSolstices(start, place, 1, sky).list[0].azimuths;
assert.ok(Math.abs(az(flat).rise - az(null).rise) < 1e-6 && Math.abs(az(flat).set - az(null).set) < 1e-6);
assert.ok(az(bowl).rise > az(null).rise + 10 && az(bowl).set < az(null).set - 10);
assert.deepEqual(az(pit), { rise: null, set: null });
const st = (sky) => lunarStandstills(start, place, 1, sky).list[0].azimuths;
assert.ok(Math.abs(st(flat).north.rise.az - st(null).north.rise.az) < 1e-6);
assert.ok(st(bowl).north.rise.az > st(null).north.rise.az + 10);

// Heliacal: Sirius later over a wall, never in the pit
const rome = [41.9, 12.5, 20], sirius = { name: 'Sirius', kind: 'star', ra: 101.287155, dec: -16.716116, pmra: -546.01, pmdec: -1223.07, plx: 379.21, mag: -1.46 };
const first = (terrain) => heliacalEvent(sirius, start, rome, 'rising', { sky: eventSky({ place: rome, terrain }) })?.t ?? null;
const open = heliacalEvent(sirius, start, rome, 'rising').t;
assert.equal(first(null), open);
assert.ok(first(() => 12) > open + 5 * day && first(() => 12) < open + 60 * day, `${(first(() => 12) - open) / day} days later`);
assert.equal(first(() => 89.9), null);
// Satellite passes: an ISS-like orbit, flat, in the valley, behind a wall
const epoch = Date.UTC(2026, 6, 1);
globalThis.fetch = async () => ({ ok: true, json: async () => [{ OBJECT_NAME: 'ISS (ZARYA)', NORAD_CAT_ID: 25544, EPOCH: new Date(epoch).toISOString().slice(0, 23), MEAN_MOTION: 15.5, ECCENTRICITY: 0.0005,
  INCLINATION: 51.64, RA_OF_ASC_NODE: 120, ARG_OF_PERICENTER: 60, MEAN_ANOMALY: 40, BSTAR: 1e-4, MEAN_MOTION_DOT: 1e-4, MEAN_MOTION_DDOT: 0, EPHEMERIS_TYPE: 0, ELEMENT_SET_NO: 1, REV_AT_EPOCH: 1, CLASSIFICATION_TYPE: 'U' }] });
const { loadSatellites } = await import('../js/satellites.js');
await loadSatellites();
const passes = (sky) => satellitePassesSeen(epoch / 1000, place, 24 * 10, {}, sky);
const p0 = await passes(null), p1 = await passes(flat), p2 = await passes(at(() => 30)), p3 = await passes(pit);
assert.ok(p0.length > 3, `${p0.length} passes`);
assert.deepEqual(p1.map((x) => [x.from, x.to, x.mag]), p0.map((x) => [x.from, x.to, x.mag]));
assert.ok(p2.length < p0.length && p2.every((x) => x.top > 29.5) && p2.some((x) => x.behind[0] || x.behind[1]));
assert.equal(p3.length, 0);
console.log(`Events over a local horizon passed: flat as without it, partial views, a valley (${o0.length} → ${o2.length} occultations, ${c0.length} → ${c2.length} conjunctions, ${p0.length} → ${p2.length} passes), nothing in view ends`);

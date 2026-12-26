import assert from 'node:assert/strict';
import { AIDS, DOUBLES, tonight, tonightCandidates, rankTonight, tonightScore, nightClouds, darkHours, wantedView } from '../js/tonight.js';
import { equipmentList, bestSetup } from '../js/equipment.js';
import { objectNight } from '../js/detailnight.js';
import { almanacNight, tonightRow } from '../js/almanac.js';
import { skyFrame, findObject } from '../js/coelum.js';

const zone = 'Europe/Rome', place = [45.5, 9.2, 120], pause = async () => {};
const night = (date, p = place, terrain = null, options = {}) => tonight(...almanacNight(Date.parse(`${date}T18:00Z`) / 1000, zone), p, terrain, { pause, ...options });
const names = (list) => list.map((c) => c.o.name);

const frame = skyFrame(Date.parse('2026-12-25T20:00Z') / 1000, place), candidates = tonightCandidates(frame);
for (const [name] of DOUBLES) assert.ok(findObject(frame, name), `${name} is on the chart`);
assert.ok(names(candidates).includes('M42') && !names(candidates).includes('NGC 7000') && !names(candidates).includes('Sun'));

// A moonlit and a moonless night of the same season
const [full, dark] = await Promise.all([night('2026-12-25'), night('2027-01-07')]);
for (const list of [full, dark]) for (const aid of AIDS) {
  const ranked = rankTonight(list.candidates, aid);
  assert.ok(ranked.length >= 7, aid);
  assert.equal(new Set(names(ranked)).size, ranked.length, 'each object once');
  assert.ok(ranked.every((c, i) => !i || c.score <= ranked[i - 1].score), 'best first');
  for (const kind of ['cluster', 'galaxy', 'nebula', 'double']) assert.ok(ranked.filter((c) => c.kind === kind).length <= 4, kind);
  assert.equal(names(ranked).includes('Neptune') && aid === 'eye', false);
}
assert.ok(names(rankTonight(full.candidates, 'eye')).includes('Moon') && !names(rankTonight(dark.candidates, 'eye')).includes('Moon'));
const score = (list, name, aid, light) => tonightScore(list.candidates.find((c) => c.o.name === name), aid, light);
assert.ok((score(full, 'M33', 'telescope') ?? 0) < score(dark, 'M33', 'telescope') - 0.5, 'moonlight drowns a faint galaxy');
assert.ok(Math.abs(score(full, 'Jupiter', 'eye') - score(dark, 'Jupiter', 'eye')) < 0.2, 'but not Jupiter');
assert.equal(score(dark, 'M31', 'eye', 9), null, 'nor is M31 seen by eye from a city');
assert.equal(score(dark, 'Castor', 'binoculars'), null, 'too close for binoculars');

// The user's equipment for each object
const kit = equipmentList([{ type: 'telescope', name: 'C8', focal: 2032 }, { type: 'telescope', name: 'ED80', focal: 600 }, { type: 'eyepiece', name: 'N31', focal: 31, apparent: 82 }, { type: 'eyepiece', name: 'P10', focal: 10, apparent: 50 },
  { type: 'barlow', name: 'B2', factor: 2 }, { type: 'binoculars', name: '10×50', field: 6.5 }, { type: 'binoculars', name: '20×80', field: 3.2 }]);
const suits = (name, telescope, aid = 'telescope') => bestSetup(kit, aid, wantedView(dark.candidates.find((c) => c.o.name === name) || full.candidates.find((c) => c.o.name === name)), kit.find((p) => p.name === telescope));
assert.equal(suits('Moon', 'C8').name, 'N31'); assert.ok(suits('Moon', 'C8').field > 0.6);
assert.equal(suits('Jupiter', 'C8').name, 'N31 + B2', '203× is more than the air allows'); assert.equal(suits('Jupiter', 'ED80').name, 'P10 + B2');
assert.deepEqual([suits('M45', 'C8').name, suits('M45', 'C8').beyond], ['N31', true]); assert.deepEqual([suits('M45', 'ED80').name, suits('M45', 'ED80').beyond], ['N31', false]);
assert.equal(suits('Castor', 'ED80').name, 'P10 + B2', 'a close pair'); assert.equal(suits('Mesarthim', 'ED80').name, 'P10', 'a wider one needs no Barlow');
assert.equal(suits('M44', null, 'binoculars').name, '20×80'); assert.equal(suits('M31', null, 'binoculars').name, '10×50');
assert.equal(suits('M31', null), null); assert.equal(bestSetup([], 'binoculars', { field: 1, most: 200 }), null); assert.equal(bestSetup(kit.filter((p) => p.type !== 'eyepiece'), 'telescope', { field: 1, most: 200 }, kit[0]), null);
for (const c of dark.candidates) for (const p of kit.filter((p) => p.type === 'telescope')) { const s = bestSetup(kit, 'telescope', wantedView(c), p); assert.ok(s.field > 0 && s.power > 0 && s.settings.telescope === p.focal, c.o.name); }

// What an aperture brings within reach, and the magnification it bears
const at = (aperture, light = 0) => rankTonight(dark.candidates, 'telescope', { aperture, lightPollution: light, each: 99 }), found = (aperture) => new Set(names(at(aperture)));
assert.deepEqual(names(at(80)), names(at(0)), '80 mm is the telescope assumed');
assert.ok(found(60).size < found(80).size && found(80).size < found(200).size && found(200).size < found(400).size);
assert.ok(!found(80).has('NGC 40') && found(300).has('NGC 40')); assert.ok(!found(40).has('Izar') && !found(50).has('Izar'));
const small = { ...kit.find((p) => p.name === 'ED80'), aperture: 80 }, view = (name) => wantedView(dark.candidates.find((c) => c.o.name === name));
assert.equal(bestSetup(kit, 'telescope', view('Jupiter'), small).power, 120); assert.equal(bestSetup(kit, 'telescope', view('Jupiter'), { ...small, aperture: 50 }).power, 60);
for (const c of dark.candidates) { const v = wantedView(c), s = bestSetup(kit, 'telescope', v, small); assert.ok(s.power <= 80 / (v.pupil || 0.5) || s.power < 20, `${c.o.name}: ${s.power}`); }

// The times shown are the card's
const m42 = await dark.refine(dark.candidates.find((c) => c.o.name === 'M42'));
assert.deepEqual(m42.night.best, (await objectNight(m42.o, dark.start, dark.end, place, null, { yieldTask: pause })).best);
assert.match(tonightRow(m42, zone), /data-tonight-name="M42".*highest at \d\d:\d\d, 39°/);
assert.match(tonightRow(m42, zone, 0, { ...suits('M42', 'C8'), name: 'N <31>' }), /N &lt;31&gt;.*66× · 1\.25°.*larger than the field/);
assert.match(tonightRow({ ...m42, o: { ...m42.o, mag: -0.03 } }, zone), /magnitude 0\.0/);

// A wall to the south takes Orion away and leaves the north
const walled = names(rankTonight((await night('2027-01-07', place, (az) => (az > 90 && az < 270 ? 60 : 0))).candidates, 'telescope'));
assert.ok(!walled.includes('M42') && walled.includes('Mizar'));

// The southern sky, a white night, no night at all, and a stop
assert.ok(names(rankTonight((await night('2027-05-05', [-33, 18, 50])).candidates, 'eye')).includes('NGC 3372'));
assert.equal(rankTonight((await night('2026-06-21', [70, 20, 0])).candidates, 'telescope').length, 0);
let calls = 0;
assert.equal(await night('2026-12-25', place, null, { stopped: () => ++calls > 50 }), null);

// Clouds: only when the forecast covers the night
const start = 1.8e9, hours = Array.from({ length: 13 }, (_, i) => start + i * 3600), sun = (t) => (t < start + 7200 ? -5 : -30);
const times = darkHours(start, start + 12 * 3600, sun);
assert.equal(times[0], start + 7200);
const clouds = nightClouds({ time: hours, cloud: hours.map((_, i) => (i === 8 ? 10 : 50)) }, times);
assert.ok(clouds.least === 10 && clouds.t === start + 8 * 3600 && clouds.mean > 40 && clouds.mean < 50);
assert.equal(nightClouds({ time: hours.slice(0, 6), cloud: Array(6).fill(0) }, times), null);
assert.equal(nightClouds({ time: hours, cloud: hours.map(() => 0) }, []), null);
console.log('Tonight: candidates, ranking by instrument, moonlight, skyline, latitudes, card times, clouds and stopping passed');

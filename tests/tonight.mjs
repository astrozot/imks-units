import assert from 'node:assert/strict';
import { AIDS, DOUBLES, tonight, tonightCandidates, rankTonight, tonightScore, nightClouds, darkHours } from '../js/tonight.js';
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

// The times shown are the card's
const m42 = await dark.refine(dark.candidates.find((c) => c.o.name === 'M42'));
assert.deepEqual(m42.night.best, (await objectNight(m42.o, dark.start, dark.end, place, null, { yieldTask: pause })).best);
assert.match(tonightRow(m42, zone), /data-tonight-name="M42".*highest at \d\d:\d\d, 39°/);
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

import assert from 'node:assert/strict';
import { objectNight, darknessFor, nightMarkup, nightX } from '../js/detailnight.js';
import { skyFrame, findObject } from '../js/coelum.js';
import { transit, horizontal } from '../js/astro.js';
import { almanacNight, observingAlmanacDate, observingNightChange } from '../js/almanac.js';

const zone = 'Europe/Rome', place = [45.5, 9.2, 120], time = Date.parse('2026-12-25T20:00Z') / 1000;
const quick = { yieldTask: async () => {} }, frame = skyFrame(time, place), [start, end] = almanacNight(time, zone);
const sun = t => horizontal('sun', t, place).alt;

for (const [name, body] of [['Moon', 'moon'], ['Jupiter', 'jupiter'], ['Venus', 'venus'], ['Sun', 'sun']]) {
  const night = await objectNight(findObject(frame, name), start, end, place, null, quick), expected = transit(body, start, place[1]);
  assert.equal(night.transits.length, 1, name);
  assert.ok(Math.abs(night.transits[0].t - expected) < 2, `${name} transit agrees with the calculator: ${night.transits[0].t - expected}`);
}
assert.equal((await objectNight(findObject(frame, 'Sun'), start, end, place, null, quick)).best, null, 'no best time for the Sun');

// The best time is dark, high enough, and holds the peak
for (const name of ['M42', 'Sirius', 'Polaris', 'Ceres']) {
  const o = findObject(frame, name), { best, limit } = await objectNight(o, start, end, place, null, quick);
  assert.equal(limit, darknessFor(o), name);
  assert.ok(best.start < best.t && best.t < best.end, name);
  for (const t of [best.start, best.t, best.end]) assert.ok(sun(t) < limit + 0.01, `${name} in the dark`);
  assert.ok(best.moon.separation > 0 && best.moon.fraction > 0.9, name);
}
assert.equal(darknessFor(findObject(frame, 'M42')), -18, 'deep-sky objects need full darkness, whatever their magnitude');
assert.equal(darknessFor(findObject(frame, 'Venus')), -6);
assert.equal((await objectNight(findObject(frame, 'Canopus'), start, end, place, null, quick)).none, 'horizon');
assert.equal((await objectNight(findObject(frame, 'Mercury'), start, end, place, null, quick)).none, 'day', 'Mercury near the Sun');

// The skyline: a wall hides everything, a western one ends the best time early
const m42 = findObject(frame, 'M42'), open = (await objectNight(m42, start, end, place, null, quick)).best;
assert.equal((await objectNight(m42, start, end, place, () => 80, quick)).none, 'terrain');
const west = (await objectNight(m42, start, end, place, az => (az > 190 ? 80 : 0), quick)).best;
assert.ok(west.end < open.end && Math.abs(west.start - open.start) < 2, 'western wall');

// Summer nights: no astronomical darkness at 55° N, no night at all at 70° N
const june = Date.parse('2026-06-21T20:00Z') / 1000;
const nightAt = (name, p) => objectNight(findObject(skyFrame(june, p), name), ...almanacNight(june, 'UTC'), p, null, quick);
assert.equal((await nightAt('M13', [55, 0, 0])).limit, -6);
assert.equal((await nightAt('M13', [70, 0, 0])).none, 'light');

// The night is the almanac's, before and after its change at sunrise
for (const terrain of [null, () => 10]) {
  const change = observingNightChange(time, place, zone, terrain);
  assert.ok(observingAlmanacDate(change - 60, place, zone, terrain) < observingAlmanacDate(change + 60, place, zone, terrain));
}

const night = await objectNight(m42, start, end, place, () => 5, quick), html = nightMarkup(night, zone, true);
assert.ok(html.includes('coelum-night-ground') && html.includes('coelum-night-best') && !/NaN|undefined/.test(html));
assert.equal(nightX(night, end), 300);
const dst = almanacNight(Date.parse('2026-10-24T20:00Z') / 1000, zone);
assert.equal((await objectNight(m42, ...dst, place, null, quick)).samples.at(-1).t - dst[0], 25 * 3600, 'the longer night of the clock change');

const controller = new AbortController();
await assert.rejects(objectNight(m42, start, end, place, null, { signal: controller.signal, yieldTask: async () => controller.abort() }), { name: 'AbortError' });
await assert.rejects(objectNight({}, start, end, place, null, { ...quick, position: () => null }), /Position unavailable/);
console.log('Detail night: transits, best time, skyline, white nights, night change, DST and cancellation passed');

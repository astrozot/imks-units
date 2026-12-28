// The learned walking pace: each trip's with and without snow, the median of
// them, your corrections, times along a route with snow, and the snow of a past day.
import assert from 'node:assert/strict';
import { measure, learn, tells, snowyAt, pacedTimes, ENOUGH } from '../terra/walk-pace.js';
import { pastSnow } from '../js/weather.js';
const near = (a, b, e = .011) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

const SNOW = { line: 2000, width: 200 };
assert.equal(snowyAt(2101, SNOW), true); assert.equal(snowyAt(1899, SNOW), false); assert.equal(snowyAt(2050, SNOW), null); assert.equal(snowyAt(2500, null), null); assert.equal(snowyAt(null, SNOW), null);
// Stretches of 5 minutes walked at `pace` (400 m of flat ground at 100 %).
const walk = (n, ele, pace) => Array.from({ length: n }, () => ({ ele, length: 400 * pace, up: 0, down: 0, seconds: 300, model: 300 * pace }));
const day = measure([...walk(12, 1500, 1.1), ...walk(12, 2500, .7), ...walk(3, 2000, .3)], SNOW);
near(day.clean[0], 1.1); near(day.snow[0], .7); assert.equal(day.clean[1], 3600); assert.equal(day.snow[1], 3600); assert.equal(day.all[1], 27 * 300);
// Too little on one side says nothing; an unknown snow line neither.
assert.equal(measure([...walk(12, 1500, 1), ...walk(2, 2500, .5)], SNOW).snow, null);
assert.deepEqual([measure(walk(12, 1500, 1), null).snow, measure(walk(12, 1500, 1), null).clean], [null, null]);
// Breaks and rides are not walking.
near(measure([...walk(12, 1500, 1), ...walk(12, 1500, 0), ...walk(12, 1500, 20)], SNOW).clean[0], 1);

const record = (pace, hours, snow = null) => ({ snow: SNOW, paces: { m: { all: [pace, hours * 3600], clean: snow ? null : [pace, hours * 3600], snow: snow ? [pace, hours * 3600] : null } } });
const records = { 1: record(1.1, 4), 2: record(1.2, 5), 3: record(.6, 4), 4: record(1.15, 3), 5: record(.75, 3, true) };
// One slow day barely moves the median; left out, not at all.
assert.equal(learn(records, {}, 'm').clean.pace, 1.15); assert.equal(learn(records, { 3: { skip: true } }, 'm').clean.pace, 1.15); assert.equal(learn(records, {}, 'm').snow.pace, .75);
assert.deepEqual(learn(records, { 3: { skip: true } }, 'm').clean, { pace: 1.15, trips: 3, seconds: 12 * 3600 });
// The same walk three times, once at half the pace (twice the hours): it does not decide.
assert.equal(learn({ 1: record(1, 3), 2: record(1, 3), 3: record(.5, 6) }, {}, 'm').clean.pace, 1);
// Corrected by you: the slow day was all on snow.
assert.equal(learn(records, { 3: { ground: 'snow' } }, 'm').snow.trips, 2); assert.equal(learn(records, { 5: { ground: 'clean' } }, 'm').snow.pace, null);
assert.deepEqual(tells({ snow: null, paces: records[1].paces }, 'm'), { snow: null, clean: null }); assert.deepEqual(tells({ snow: null, paces: records[1].paces }, 'm', { ground: 'clean' }).clean, [1.1, 14400]);
// Not from too little, nor from old trips when there are many.
assert.equal(learn({ 1: record(1.3, (ENOUGH - 60) / 3600) }, {}, 'm').clean.pace, null); assert.equal(learn({}, {}, 'm').clean.pace, null);
const many = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [1000 + i, record(i < 50 ? .8 : 1.2, 3)])); assert.equal(learn(many, {}, 'm').clean.pace, 1.2); assert.equal(learn(many, {}, 'm').clean.trips, 30);
// A trip of a week weighs as a long day.
assert.equal(learn({ 1: record(.5, 60), 2: record(1, 6), 3: record(1.1, 6) }, {}, 'm').clean.pace, 1);

// Along a route: 1000 m below the line and 1000 m above it.
const samples = [0, 500, 1000, 1500, 2000].map((at, i) => ({ at, ele: [1000, 1500, 1990, 2400, 2800][i] })), shape = [0, 1, 2, 3, 4];
const plain = pacedTimes(samples, shape, 4000, { pace: 1.25, snowPace: .5 }); assert.deepEqual([...plain.times], [0, 800, 1600, 2400, 3200]); assert.equal(plain.snowy, 0);
const snowy = pacedTimes(samples, shape, 4000, { pace: 1.25, snowPace: .5 }, SNOW); assert.deepEqual([...snowy.times], [0, 800, 1600, 3600, 5600]); assert.equal(snowy.snowy, 1000);
assert.deepEqual([...pacedTimes([], [], 0, { pace: 1 }).times], []);

// The snow of a past day: 49 places on the lattice, not where you were.
const asked = []; let depth = h => h > 1800 ? .4 : 0;
globalThis.fetch = async url => { asked.push(new URL(url)); return Response.json(Array.from({ length: 49 }, (_, i) => ({ elevation: 600 + i * 50, hourly: { snow_depth: Array.from({ length: 24 }, (_, h) => h === 11 ? depth(600 + i * 50) : null) } }))); };
const line = await pastSnow([45.92345, 10.87654], Date.UTC(2026, 1, 14, 11, 30)); assert.ok(line.line >= 1800 && line.line <= 1850, String(line.line));
assert.equal(asked[0].hostname, 'historical-forecast-api.open-meteo.com'); assert.equal(asked[0].searchParams.get('start_date'), '2026-02-14'); assert.equal(asked[0].searchParams.get('latitude').split(',').length, 49); assert.ok(!asked[0].searchParams.get('latitude').includes('45.9235'));
await pastSnow([45.9, 10.8], Date.UTC(2021, 1, 14, 11)); assert.equal(asked[1].hostname, 'archive-api.open-meteo.com');
depth = () => 0; assert.ok((await pastSnow([45.9, 10.8], Date.UTC(2026, 7, 14, 11))).line > 3000);
depth = () => null; assert.equal(await pastSnow([45.9, 10.8], Date.UTC(2026, 7, 14, 11)), null);
console.log('Terra walking pace: by surface, median, left out and corrected trips, times on snow and past snow passed.');

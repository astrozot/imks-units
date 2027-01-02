// Aer's parts without a browser. node tests/aer.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { rainCode, chanceCode, temperatureCode, snowCode, stormCode, coverCode, NONE } from '../terra/weather-pack.js';
import { rainColor, ratePlace, RATES, cover, LEAST, ranks, inkOf, SIDE, paintRain, mercatorY, latitudeOf } from '../aer/rain.js';
import { breezeColor, breezeField, gustColor, soakColor, freshColor, riskColor, gustField, heatColor, depthColor, cloudColor, SCALES, paintField } from '../aer/fields.js';
import { placeTime, HOUR, DAY } from '../aer/place-time.js';
import { packAhead, filesFor } from '../aer/pack-ahead.js';
import { compassMarks, openView, lookUp, nightGain, createQuality, QUALITIES } from '../aer/panorama.js';
import { toMinute, duration, skylineTimes, skylineAt } from '../aer/almanac.js';
import { sunYear, sunPath, yearColumns, hoursOf } from '../aer/sun-year.js';
import { dailyAlmanac } from '../js/dayalmanac.js';
import { horizontal } from '../js/astro.js';
import { messages } from '../aer/translations.js';
import { messages as shared } from '../js/translations.js';
import { messages as terra } from '../terra/translations.js';

// Colours: a clear light blue at the lightest rain, none without rain, and never clearer again.
assert.deepEqual(rainColor(0), [0, 0, 0, 0]);
for (const theme of ['light', 'dark']) {
  assert.equal(rainColor(.1, theme)[3], rainColor(50, theme)[3], 'light rain is as solid as heavy rain');
  assert.deepEqual(rainColor(.05, theme), rainColor(.1, theme)); assert.deepEqual(rainColor(500, theme), rainColor(50, theme));
}
assert.equal(ratePlace(RATES[0]), 0); assert.equal(ratePlace(RATES.at(-1)), 1);
assert.ok(RATES.every((r, i) => !i || ratePlace(r) > ratePlace(RATES[i - 1])));

// The texture: ranks equally common, and joining at the tile's edges.
const grain = ranks(), tenths = new Array(10).fill(0);
for (const r of grain) tenths[Math.min(9, Math.floor(r * 10))]++;
for (const count of tenths) assert.ok(Math.abs(count / grain.length - .1) < .002, 'every tenth of the ranks covers a tenth of the ground');
const step = (a, b) => Math.abs(grain[a] - grain[b]); let inside = 0, across = 0;
for (let y = 0; y < SIDE; y++) { inside += step(y * SIDE + 100, y * SIDE + 101); across += step(y * SIDE + SIDE - 1, y * SIDE); }
assert.ok(across < inside * 1.3, 'no seam between tiles');
// Not regular: no shift repeats it (a lattice would, at its own period).
const mean = grain.reduce((a, b) => a + b) / grain.length, like = (dx, dy) => { let s = 0, v = 0; for (let y = 0; y < SIDE; y += 2) for (let x = 0; x < SIDE; x += 2) { const a = grain[y * SIDE + x] - mean; s += a * (grain[(y + dy) % SIDE * SIDE + (x + dx) % SIDE] - mean); v += a * a; } return s / v; };
for (let d = 14; d < 60; d += 1) for (const [dx, dy] of [[d, 0], [0, d], [d, d]]) assert.ok(like(dx, dy) < .15, `repeats after ${dx}, ${dy}`);

// The picture: the share covered follows the chance; amounts keep their least share.
assert.equal(cover(.1), 0); assert.equal(cover(.95), 1); assert.equal(inkOf(1, 1), 1); assert.equal(inkOf(0, .001), 0);
assert.ok(Math.abs(latitudeOf(mercatorY(46.3)) - 46.3) < 1e-9);
const grid = { west: 0, south: 40, dLon: 1, dLat: 1, nx: 21, ny: 16 }, flat = code => ({ grid, codes: new Uint8Array(grid.nx * grid.ny).fill(code) });
const W = 300, H = 300, covered = (amount, chance, bounds = [5, 44, 9, 47]) => { const out = paintRain(new Uint8ClampedArray(W * H * 4), { W, H, bounds, zoom: 7, amount, chance }); let sum = 0, top = 0; for (let i = 3; i < out.length; i += 4) { sum += out[i]; top = Math.max(top, out[i]); } return top ? sum / 225 / W / H : 0; };
for (const p of [20, 40, 60, 80]) assert.ok(Math.abs(covered(null, flat(chanceCode(p))) - cover(p / 100)) < .06, `${p} % covers ${covered(null, flat(chanceCode(p)))}`);
assert.equal(covered(flat(0), flat(chanceCode(5))), 0, 'dry and unlikely: nothing');
assert.ok(covered(flat(rainCode(3)), flat(chanceCode(100))) > .999, 'certain rain is solid');
assert.ok(Math.abs(covered(flat(rainCode(3)), flat(chanceCode(5))) - LEAST) < .06, 'an unlikely shower stays visible');
assert.ok(covered(flat(rainCode(3)), null) > .999, 'without a chance the amounts are solid');
assert.equal(covered(flat(NONE), flat(NONE)), 0); assert.equal(covered(flat(rainCode(3)), flat(90), [30, 44, 34, 47]), 0, 'outside the forecast');

// Temperature, clouds and snow: colours, picture and numbers.
assert.deepEqual([heatColor(NaN), depthColor(.5), cloudColor(0, 0)].map(c => c[3]), [0, 0, 0]);
assert.ok(cloudColor(100, 100)[3] > cloudColor(100, 0)[3] && cloudColor(100, 100)[0] < cloudColor(100, 0)[0], 'low cloud is denser and darker');
for (const { marks, place, value } of Object.values(SCALES)) for (const m of marks) assert.ok(place(m) >= 0 && place(m) <= 1 && Math.abs(value(place(m)) - m) < 1e-9);
const field = (...codes) => ({ grid, planes: codes.map(c => flat(c).codes) }), dot = (layer, f, bounds = [5, 44, 9, 47]) => [...paintField(new Uint8ClampedArray(16), { W: 2, H: 2, bounds, layer, field: f })].slice(0, 4);
assert.deepEqual(dot('temperature', field(temperatureCode(12))), heatColor(12)); assert.deepEqual(dot('cloud', field(coverCode(80), coverCode(40))), cloudColor(80, 40));
assert.equal(dot('snow', field(0))[3], 0); assert.equal(dot('temperature', field(temperatureCode(12)), [30, 44, 34, 47])[3], 0, 'outside the forecast');
assert.ok([1.2, 2].every(cm => depthColor(cm)[3] < 60) && depthColor(100)[3] > 190 && depthColor(100, 'dark')[0] > depthColor(100)[0], 'thin snow melts into the map');

// Gusts, 24-hour totals and storms: nothing for little, then their colours and round numbers.
assert.deepEqual([gustColor(5), soakColor(.2), freshColor(.3), riskColor(0)].map(c => c[3]), [0, 0, 0, 0]);
assert.ok(gustColor(80)[3] > 200 && soakColor(40)[3] > 200 && freshColor(30)[3] > 200 && riskColor(3)[3] > riskColor(1)[3]);
const blow = gustField({ shape: grid, gusts: new Float32Array(grid.nx * grid.ny).fill(63), name: 'X', run: 0 });
assert.deepEqual(dot('gusts', blow), gustColor(64)); const air = breezeField({ shape: grid, u: new Float32Array(grid.nx * grid.ny).fill(30), v: new Float32Array(grid.nx * grid.ny).fill(-40), name: 'X', run: 0 }); assert.deepEqual(dot('motion', air), breezeColor(50));
assert.equal(dot('gusts', gustField({ shape: grid, gusts: new Float32Array(grid.nx * grid.ny).fill(NaN) }))[3], 0);

assert.deepEqual(dot('storm', field(stormCode(2))), riskColor(2));

// The place's clock, also across the changes of March and October.
const rome = placeTime(45.88, 10.84), athens = placeTime(37.98, 23.73), t = Date.UTC(2027, 0, 5, 23, 30);
assert.equal(rome.zone, 'Europe/Rome'); assert.equal(rome.clock(t), '00:30'); assert.equal(rome.hour(t), '00'); assert.equal(athens.clock(t), '01:30');
assert.equal(rome.dayOf(t), rome.dayOf(t + HOUR)); assert.notEqual(rome.dayOf(t), rome.dayOf(t - HOUR));
for (const day of [Date.UTC(2027, 0, 5), Date.UTC(2027, 2, 28), Date.UTC(2027, 9, 31)].map(x => x / DAY)) for (const hour of [0, 12]) { const at = rome.at(day, hour); assert.equal(rome.dayOf(at), day); assert.equal(rome.hourOf(at), hour); }

// The almanac: to the nearest minute, never of the next day, on the place's days.
assert.equal(toMinute(3629, 86400), 3600e3); assert.equal(toMinute(3631, 86400), 3660e3); assert.equal(toMinute(86390, 86400), 86340e3);
assert.equal(duration(31499), '8 h 45 min'); assert.equal(duration(3599), '1 h 00 min'); assert.equal(duration(86400), '24 h 00 min');
{
  const day = Date.UTC(2026, 10, 12) / DAY, d = dailyAlmanac(rome.at(day, 12) / 1000, [45.4642, 9.19, 120], rome.zone), shown = s => rome.clock(toMinute(s, d.end));
  assert.equal(d.start * 1000, rome.at(day)); assert.equal(d.end * 1000, rome.at(day + 1));
  assert.equal(shown(d.sun.rise[0]), '07:18'); assert.equal(shown(d.sun.set[0]), '16:56');
  assert.ok(d.civil.rise[0] < d.sun.rise[0] && d.civil.set[0] > d.sun.set[0]);
  // Over a skyline: later out and sooner gone behind 10° all around; a peak in
  // the south hides the Sun for a while, without a second sunrise.
  const at = [45.4642, 9.19, 120], over = (body, f, s = d.start, e = d.end) => skylineTimes(body, s, e, at, skylineAt(Float32Array.from({ length: 3600 }, (_, i) => f(i / 10))));
  // (The skyline's refraction is that of the Sun's centre, not of its edge: up to half a minute.)
  assert.ok(Math.abs(skylineAt([0, 10, 20, 30])(-45) - 15) < 1e-9, 'joins at north');
  const level = over('sun', () => 0), high = over('sun', () => 10), peak = over('sun', az => Math.abs(az - 180) < 10 ? 50 : 0);
  assert.ok(Math.abs(level.rise[0] - d.sun.rise[0]) < 30 && Math.abs(level.set[0] - d.sun.set[0]) < 30); assert.ok(high.rise[0] > level.rise[0] + 3000 && high.set[0] < level.set[0] - 3000);
  assert.ok(Math.abs(high.seen - (high.set[0] - high.rise[0])) < 1);
  assert.deepEqual([peak.rise.length, peak.set.length, peak.hidden.length], [1, 1, 1]); assert.ok(peak.hidden[0][0] < d.noon && peak.hidden[0][1] > d.noon && Math.abs(peak.rise[0] - level.rise[0]) < 1);
  assert.deepEqual(over('sun', () => 60), { rise: [], set: [], hidden: [], seen: 0 });
  // The Moon behind a peak at midnight neither sets nor rises there.
  const night = rome.at(Date.UTC(2026, 10, 25) / DAY) / 1000, az = horizontal('moon', night, at).az, before = over('moon', x => Math.abs(x - az) < 6 ? 85 : 0, night - 86400, night), after = over('moon', x => Math.abs(x - az) < 6 ? 85 : 0, night, night + 86400);
  assert.ok(before.set.every(s => s < night - 7200) && after.rise.every(s => s > night + 7200)); assert.equal(before.hidden.at(-1)[1], night); assert.equal(after.hidden[0][0], night);
}

// The Sun through a year: every day as on its own card, also where it does not rise or set and when the clock changes.
for (const [lat, lon, metres] of [[45.8835, 10.8415, 70], [69.65, 18.96, 10]]) {
  const clock = placeTime(lat, lon), here = [lat, lon, metres], profile = Float32Array.from({ length: 3600 }, (_, i) => Math.max(0, 10 + 9 * Math.sin(i / 190) + 5 * Math.sin(i / 37))), days = sunYear({ year: 2028, clock, place: here, profile });
  assert.equal(days.length, 366); assert.ok(days.every((d, i) => d.start * 1000 === clock.at(d.day) && (!i || d.start === days[i - 1].end)));
  const where = sunPath(days[0].start, days.at(-1).end, here);
  for (let i = 0; i < 366; i += 15) {
    const d = days[i], own = skylineTimes('sun', d.start, d.end, here, skylineAt(profile)), noon = d.start + 43200, a = where(noon), b = horizontal('sun', noon, here);
    assert.ok(Math.abs(a.alt - b.alt) < 2e-4 && Math.abs(a.az - b.az) < 2e-4); assert.ok(Math.abs(d.seen - own.seen) < .5);
    for (const what of ['rise', 'set', 'hidden']) { const x = d[what].flat(), y = own[what].flat(); assert.equal(x.length, y.length, `${lat} ${i} ${what}`); assert.ok(x.every((v, k) => Math.abs(v - y[k]) < .5)); }
  }
  if (lat > 66) { assert.deepEqual([days[0].level.length, days[0].seen], [0, 0]); assert.deepEqual(days[172].level, [[days[172].start, days[172].end]]); assert.deepEqual(hoursOf(days, clock), [0, 24]); }
  const { x, at } = yearColumns(366, 358); assert.ok([0, 100, 365].every(i => at(x(i)) === i)); assert.deepEqual([at(-50), at(900)], [0, 365]);
}

// The compass points over the panorama: the one looked at in the middle, its
// neighbours 45° on either side, east to the right of north, the others unseen.
{
  const { cameraRotation } = await import('../terra/mountains.js'), W = 1000, H = 400, view = az => ({ W, H, radius: W / (2 * Math.tan(100 * Math.PI / 720)), rotation: cameraRotation(az, 12) });
  const north = compassMarks(view(0), 80); assert.deepEqual(north.map(m => m[0]), [0, 1, 7]); const x = Object.fromEntries(north);
  assert.ok(Math.abs(x[0] - 500) < .01 && x[1] > 850 && x[1] <= 1000 && Math.abs(x[1] + x[7] - 1000) < .01, JSON.stringify(north));
  assert.ok(Object.fromEntries(compassMarks(view(10), 80))[0] < 450, 'turned right, north goes left');
  assert.deepEqual(compassMarks({ ...view(22.5), radius: 5000 }, 80), []);
}

// Files fetched ahead: those of the finest model first, each once, the
// chance whole; other layers for two days; nothing with a data saver.
const T0 = 1_800_000_000, times = (n, every = 1) => Array.from({ length: n }, (_, i) => T0 + i * every * 3600), made = (path, n, every, perFile) => ({ path, times: times(n, every), perFile, planes: 1, grid });
const manifest = { format: 2, kept: [], entries: [
  { model: 'fine', name: 'F', run: new Date(T0 * 1000).toISOString(), bounds: [5, 43, 12, 48], layers: { rain: made('f/rain', 13, 1, 6) } },
  { model: 'wide', name: 'W', run: new Date(T0 * 1000).toISOString(), bounds: [0, 40, 20, 55], layers: { rain: made('w/rain', 100, 1, 6), wind0: made('w/wind0', 100, 1, 6), chance: made('w/chance', 60, 6, 12) } }] };
const near = { centre: [46, 8], bounds: [7, 45, 9, 47] }, start = T0 * 1000;
assert.deepEqual(filesFor(manifest, 'rain', near, start, start + 20 * HOUR).map(f => f[0]), ['f/rain/0.bin', 'f/rain/1.bin', 'f/rain/2.bin', 'w/rain/2.bin', 'w/rain/3.bin']);
for (const saving of [false, true]) {
  const asked = [], { pack, ahead, kept } = packAhead('https://pack.invalid/', { saveData: () => saving, fetch: async url => { asked.push(url.slice(21)); return url.endsWith('.json') ? new Response(JSON.stringify(manifest)) : new Response(new Uint8Array(4)); } });
  await pack.open(start); await ahead(near, ['rain'], start);
  const files = asked.slice(1);
  if (saving) { assert.deepEqual(files, []); continue; }
  assert.deepEqual(files.slice(0, 5), [0, 1, 2, 3, 4].map(k => `w/chance/${k}.bin`), 'the chance first, whole');
  assert.ok(files.includes('f/rain/0.bin') && files.includes('w/rain/8.bin') && !files.includes('w/rain/9.bin'), 'two days of rain');
  assert.ok(!files.some(f => f.includes('wind')), 'no wind unless asked'); assert.equal(new Set(files).size, files.length);
  await ahead(near, ['rain'], start); assert.equal(asked.length, files.length + 1, 'nothing twice'); assert.equal(kept.size, files.length);
}

// Which way to look: the opening nearest south.
const skyline = open => Float32Array.from({ length: 3600 }, (_, i) => Math.abs(i / 10 - open) < 35 ? 2 : 25);
assert.ok(Math.abs(openView(skyline(200)) - 200) <= 8); assert.equal(openView(new Float32Array(3600)), 180);
assert.ok(openView(skyline(20)) >= 110, 'never towards the north');
assert.equal(lookUp(new Float32Array(3600), 180), 4); assert.ok(lookUp(skyline(20), 180) > 10);
assert.equal(nightGain(20), 1); assert.equal(nightGain(-3), 1); assert.ok(nightGain(-20) > 2); assert.ok(nightGain(-20, .14) < 2 && nightGain(-20, .14) > 1.3); assert.equal(nightGain(20, .14), 1);

// A landscape kept: the same after packing, NaN and odd lengths included, and smaller.
{
  const { pack, unpack } = await import('../aer/landscapes.js'), same = new Uint8Array([1, 2, 3]), surface = { place: [45, 11], none: NaN, gone: undefined, meshes: [{ positions: new Float32Array(5000).fill(.5), classes: same, water: null }, { classes: same, heights: new Uint16Array(new Uint16Array([9, 8, 7, 6]).buffer, 2, 2) }] };
  const packed = await pack(surface), back = await unpack(structuredClone(packed)); assert.deepEqual(back, surface); assert.ok(packed.data.byteLength < 2000); assert.equal(packed.arrays.length, 3);
  await assert.rejects(unpack({ ...packed, arrays: packed.arrays.slice(1) }));
}

// The chart of a day: round marks, the hours of a day of 23, gaps and what a string may hold.
{
  const { scaleOf, columns, dayChart } = await import('../aer/daychart.js'), H = 36e5;
  assert.deepEqual(scaleOf(-3.8, .5).marks, [-4, -2, 0, 2]); assert.deepEqual(scaleOf(0, 1, 2).marks, [0, .5, 1]); assert.equal(scaleOf(5, 5).marks.length, 2);
  const c = columns(0, 23 * H, 330); assert.equal(c.n, 23); for (const i of [0, 7, 22]) assert.equal(c.timeAt(c.x(i * H)), i * H); assert.equal(c.timeAt(-50), 0); assert.equal(c.timeAt(999), 22 * H);
  const hours = [5, 6, 7, 9, 10].map(i => ({ t: i * H, temperature: i, precipitation: i === 6 ? 2 : 0, wind: 5, gusts: null, intervals: { temperature: [i - 3, i - 1, i + 1, i + 3], precipitation: i === 6 ? [0, 1, 3, 6] : [0, 0, 0, 0], wind: [1, 3, 8, 12] } }));
  const text = { title: '<b>"', temperature: 'T', rain: 'R', wind: 'W', gusts: 'g', hour: t => String(t / H).padStart(2, '0') }, svg = dayChart({ hours, start: 0, end: 24 * H, width: 358, text });
  assert.ok(!/NaN|undefined|Infinity|<b>/.test(svg)); assert.equal(svg.match(/class="bar"/g).length, 1); assert.deepEqual(['whisker', 'whisker likely', 'band', 'band likely'].map(name => svg.match(new RegExp(`class="${name}"`, 'g')).length), [1, 1, 4, 4]); assert.equal(svg.match(/class="line main"/g).length, 4, 'a missing hour parts the lines'); assert.ok(!svg.includes('line gusts'));
  assert.ok(!/NaN|undefined|Infinity/.test(dayChart({ hours: [{ t: 0, temperature: 1, precipitation: 0, wind: null, gusts: null }], start: 0, end: 24 * H, width: 358, text })));
}

// The confidence intervals: in order, around the forecast, wider further ahead and where the models differ.
{
  const { intervalOf, rainInterval, intervals, holding, daysAhead } = await import('../aer/confidence.js'), ordered = v => v.every((x, i) => Number.isFinite(x) && (!i || x >= v[i - 1])), wide = v => v[3] - v[0];
  const near = intervalOf('temperature', 10, { a: 9.5, b: 10, c: 10.5 }, 1), far = intervalOf('temperature', 10, { a: 9.5, b: 10, c: 10.5 }, 6), apart = intervalOf('temperature', 10, { a: 6, b: 10, c: 14 }, 1), alps = intervalOf('temperature', 10, { a: 9.5, b: 10, c: 10.5 }, 1, 1);
  for (const v of [near, far, apart, alps]) assert.ok(ordered(v) && v[1] < 10 && v[2] > 10, v.join()); assert.ok(wide(far) > 1.5 * wide(near) && wide(apart) > 1.5 * wide(near) && wide(alps) > wide(near)); assert.ok(wide(near) > 3 && wide(near) < 6, near.join());
  const calm = intervalOf('wind', 1, { a: 0, b: 1, c: 3 }, 2), gale = intervalOf('gusts', 90, { a: 80, b: 90, c: 110 }, 2); assert.ok(ordered(calm) && calm[0] === 0 && calm[1] <= 1 && ordered(gale) && wide(gale) > wide(calm));
  assert.equal(intervalOf('wind', 5, { a: 5, b: null }, 1), null); assert.equal(intervalOf('wind', null, { a: 5, b: 6 }, 1), null); assert.equal(rainInterval('hour', { a: 1 }, 1, 0), null); assert.equal(rainInterval('hour', undefined, 1, 0), null);
  const july = Date.UTC(2027, 6, 1), rain = (...mm) => rainInterval('day', { ...mm }, 1, july), dry = rain(0, 0, 0, 0), wet = rain(8, 10, 12, 14); assert.ok(dry[2] === 0 && dry[3] < 1, dry.join()); assert.ok(ordered(wet) && wet[0] < 8 && wet[1] > 0 && wet[1] <= 11 && wet[2] >= 11 && wet[3] > 14, wet.join());
  assert.ok(rain(0, 0, 0, 5)[3] > dry[3], 'a shower in one of them'); assert.deepEqual(holding([2, 3, 4, 5], 1), [1, 1, 4, 5]); assert.deepEqual(holding([2, 3, 4, 5], 6), [2, 3, 6, 6]); assert.equal(holding(null, 1), null);
  assert.ok(Math.abs(daysAhead(24 * HOUR, 0) - 29 / 24) < 1e-9); assert.equal(daysAhead(0, 99 * HOUR), 0);
  const f = intervals({ time: [3600, 7200], temperature: [5, 5], wind: [3, 3], gusts: [9, 9], models: [{ a: 4, b: 6 }, {}], winds: [{ a: 3, b: 3 }, {}], blows: [{}, {}], amounts: [{ a: 0, b: 1 }, {}] }, [46.5, 8], 0);
  assert.deepEqual(f.map(Object.keys), [['precipitation', 'temperature', 'wind'], []]);
}

// The next two weeks: the forecast's own days, then the ensemble moved to them; the chart has them all.
{
  const { outlookOf, outlookChart, dayColumns, closeScale } = await import('../aer/outlook.js'), ordered = v => v.every((x, i) => Number.isFinite(x) && (!i || x >= v[i - 1]));
  const n = 14, days = Array.from({ length: n + 2 }, (_, i) => 100 + i), fan = (middle, by) => Array.from({ length: 51 }, (_, m) => middle + (m - 25) / 25 * by);
  const ensemble = { days, highest: days.map((_, i) => i > n ? Array(51).fill(null) : fan(10, .5 + i / 3)), lowest: days.map((_, i) => fan(2, .5 + i / 3)), rain: days.map(() => Array.from({ length: 51 }, (_, m) => m < 30 ? 0 : m - 29)) };
  const own = new Map([101, 102, 103].map(d => [d, { highest: 13, lowest: 1, chance: 80, rain: { median: 4, interval: [0, 1, 7, 15] } }])), out = outlookOf(ensemble, own, 101);
  assert.deepEqual([out.length, out[0].day, out.at(-1).day], [n, 101, 114], 'from the day asked, while there are all the numbers'); assert.deepEqual(out.map(d => d.ahead).indexOf(true), 3);
  assert.equal(out[0].highest.value, 13); assert.ok(Math.abs(out[9].highest.value - 13) < 1e-9 && Math.abs(out[9].lowest.value - 1) < 1e-9, 'moved by what the first days differ');
  for (const d of out) for (const what of ['highest', 'lowest']) assert.ok(ordered(d[what].interval) && d[what].interval[1] < d[what].value && d[what].interval[2] > d[what].value);
  assert.ok(out[13].highest.interval[3] - out[13].highest.interval[0] > out[0].highest.interval[3] - out[0].highest.interval[0]);
  assert.deepEqual(out[0].rain, { value: 4, interval: [0, 1, 7, 15] }); assert.equal(out[9].rain.value, 0); assert.ok(ordered(out[9].rain.interval) && out[9].rain.interval[2] > 10 && out[9].rain.interval[3] < 21);
  assert.equal(out[0].chance, 80); assert.ok(Math.abs(out[9].chance - 100 * 21 / 51) < 1e-9);
  const tight = closeScale(-7.2, 17); assert.ok(tight.low > -9 && tight.high < 19); assert.deepEqual(tight.marks, [-5, 0, 5, 10, 15]);
  assert.equal(outlookOf(ensemble, new Map(), 101)[0].highest.value, 10, 'nothing to move them to');
  const svg = outlookChart({ days: out, width: 358, warmth: v => v * 1.8 + 32, holiday: d => d % 7 < 2, text: { title: '<b>"', temperature: 'T', highest: 'h', lowest: 'l', rain: 'R', chance: 'C', weekday: () => 'Mon', date: String } });
  assert.ok(!/NaN|undefined|Infinity|<b>/.test(svg)); assert.deepEqual(['whole', 'likely', 'bar', 'likelihood', 'split', 'pick'].map(name => svg.match(new RegExp(`class="${name}"`, 'g')).length), [28, 28, 3, 14, 1, 1]); assert.equal(svg.match(/<circle/g).length, 28);
  const usual = outlookChart({ days: out, width: 358, typical: out.map(() => ({ highest: { value: 40, interval: [30, 35, 45, 50] }, lowest: { value: -20, interval: [-30, -25, -15, -10] } })), text: { title: 'T', temperature: 'T', highest: 'h', lowest: 'l', rain: 'R', chance: 'C', weekday: () => 'M', date: String } }); assert.equal(usual.match(/ typical"/g).length, 2); assert.ok(!/NaN/.test(usual) && !/ typical"/.test(svg)); assert.match(usual, />40</, 'the scale has room for them'); assert.equal(usual.match(/ season"/g).length, 2);
  { const { against } = await import('../aer/outlook.js'), year = { value: 5, interval: [-5, 0, 10, 15] }, day = (value, by = 2) => against({ value, interval: [value - 2 * by, value - by, value + by, value + 2 * by] }, year); assert.deepEqual([-6, -3, 1, 9, 12, 16].map(v => day(v)), ['much colder', 'colder', 'usual', 'usual', 'warmer', 'much warmer']); assert.equal(day(12, 5), null, 'as uncertain as the season'); }
  const { x, at } = dayColumns(n, 358); assert.deepEqual([0, 5, 13].map(i => at(x(i))), [0, 5, 13]); assert.deepEqual([at(-9), at(999)], [0, 13]);
}

// Units: only what is written changes; whole Beaufort numbers begin where the table has them.
{
  const { setUnits, warmth, warmthBy, windy, inUnits, chartHours, marksOf, WINDS } = await import('../aer/units.js'), { SCALES } = await import('../aer/fields.js');
  const hour = { t: 0, temperature: 10, wind: 36, gusts: null, intervals: { temperature: [0, 5, 15, 20] } }; assert.equal(chartHours([hour])[0], hour);
  setUnits({ temperature: 'F', wind: 'ms' }); assert.equal(warmth(-40), -40); assert.equal(warmthBy(1), 1.8); assert.equal(windy(36), 10); assert.equal(inUnits('Vento, km/h; °C'), 'Vento, m/s; °F');
  assert.deepEqual(chartHours([hour])[0], { t: 0, temperature: 50, wind: 10, gusts: null, intervals: { temperature: [32, 41, 59, 68] } });
  setUnits({ wind: 'bft' }); assert.deepEqual([0, 1, 5, 6, 11, 12, 19, 20, 28, 29, 38, 39, 49, 50, 61, 62, 74, 75, 88, 89, 102, 103, 117, 118, 300].map(v => Math.round(windy(v))), [0, 0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12].map((v, i) => i === 1 ? 0 : v));
  for (const wind of Object.keys(WINDS)) { setUnits({ temperature: 'F', wind }); for (const name of ['temperature', 'sea', 'gusts', 'motion']) for (const [, v] of marksOf(name, SCALES[name].marks)) assert.ok(SCALES[name].place(v) >= 0 && SCALES[name].place(v) <= 1, `${name}, ${wind}`); }
  // Heights: metres only at the end of a message; round numbers in both units.
  const { high, roughly, heightText, stepsOf } = await import('../aer/units.js');
  setUnits({ height: 'ft' }); assert.equal(Math.round(high(1000)), 3281); assert.deepEqual([1500, 4000].map(roughly), [4900, 13100]); assert.equal(heightText(100), '328 ft'); assert.equal(inUnits('Zero termico, m'), 'Zero termico, ft'); assert.equal(inUnits('Rain, mm'), 'Rain, mm');
  for (const name of ['zero', 'waves']) for (const [, v] of marksOf(name, SCALES[name].marks)) assert.ok(SCALES[name].place(v) > 0 && SCALES[name].place(v) < 1, name); assert.ok(stepsOf('zero').includes(1000));
  setUnits({ height: 'yd' }); assert.equal(heightText(100), '100 m'); assert.equal(roughly(2340), 2350); assert.deepEqual(marksOf('zero', [500]), [[500, 500]]);
  setUnits({ temperature: 'K', wind: '' }); assert.equal(warmth(5), 5); assert.equal(windy(5), 5);
}

// Two maps together: whichever two, one has the colours or both can be seen; the order does not matter.
{
  const { arrange, linesOf, SCALES } = await import('../aer/fields.js'), { contourFeatures } = await import('../aer/pressure.js'), { temperatureCode } = await import('../terra/weather-pack.js');
  const names = [...new Set([...Object.keys(SCALES), 'satellite', 'radar', 'rain', 'cloud', 'fog', 'storm', 'pollen', 'wind', 'stations'])], bare = ['wind', 'stations'], sky = ['satellite', 'cloud', 'fog'], falling = ['rain', 'radar'];
  for (const a of names) { assert.deepEqual(arrange([a]), { [a]: 'alone' }); for (const b of names) if (a !== b) {
    const how = arrange([a, b]), coloured = [a, b].filter(n => how[n] === 'alone' && !bare.includes(n)); assert.deepEqual(how, { ...arrange([b, a]) }, `${a}, ${b}`);
    assert.ok(coloured.length === 1 || coloured.length === 0 && bare.includes(a) && bare.includes(b) || coloured.length === 2 && coloured.some(n => sky.includes(n)) && coloured.some(n => falling.includes(n)), `${a}, ${b}`);
    for (const n of [a, b]) if (how[n] === 'lines' && n !== 'pressure') { const l = linesOf(n); assert.ok(l.levels?.length || l.steps?.length, n); assert.ok(!/undefined|NaN/.test(l.text((l.levels ?? l.steps)[0])), n); }
  } }
  assert.equal(arrange(['satellite', 'pressure']).pressure, 'lines'); assert.equal(arrange(['temperature', 'motion']).motion, 'bare'); assert.equal(arrange(['gusts', 'temperature']).temperature, 'lines');
  // Warmer by a degree each degree eastwards: straight lines from south to north, where they should be.
  const grid = { west: 0, south: 40, dLon: .25, dLat: .25, nx: 81, ny: 41 }, codes = Uint8Array.from({ length: 81 * 41 }, (_, k) => temperatureCode((k % 81) * .25)), view = { bounds: [3, 42, 17, 48], zoom: 5 };
  const { data, step } = contourFeatures({ grid, planes: [codes] }, linesOf('temperature'), view); assert.equal(step, 2); assert.ok(data.features.length >= 6);
  for (const f of data.features) { const level = parseFloat(f.properties.text); assert.equal(f.properties.main, level % 4 === 0); for (const [lon, lat] of f.geometry.coordinates) assert.ok(Math.abs(lon - level) < .3 && lat > 39 && lat < 51, `${level}: ${lon}`); }
  // The step stays while the time moves; a field with nothing, or elsewhere, has no lines.
  assert.equal(contourFeatures({ grid, planes: [codes] }, linesOf('temperature'), view, { step: 5 }).step, 5);
  for (const [c, v] of [[new Uint8Array(codes.length).fill(255), view], [codes, { bounds: [60, 42, 70, 48], zoom: 5 }]]) assert.deepEqual(contourFeatures({ grid, planes: [c] }, linesOf('temperature'), v).data.features, []);
}

// Messages: all four languages, same values; every one the app uses is there.
const holes = text => [...text.matchAll(/\{\d+\}/g)].map(m => m[0]).sort();
for (const [key, list] of Object.entries(messages)) {
  assert.equal(list.length, 4, key); assert.ok(!(key in shared) && !(key in terra), `already there: ${key}`);
  for (const text of list) { assert.ok(text.trim(), key); assert.deepEqual(holes(text), holes(key), key); }
}
const source = (await Promise.all(['app.js', 'almanac.js', 'sun-year.js'].map(name => readFile(new URL(`../aer/${name}`, import.meta.url), 'utf8')))).join('\n'), known = key => key in messages || key in shared || key in terra;
for (const [, body] of source.matchAll(/(?:\bt|say)\(((?:[^()]|\([^()]*\))*)\)/g)) for (const [, key] of body.matchAll(/'([^']+)'/g)) assert.ok(known(key), `not translated: ${key}`);
// The stations' page puts units and marks in its calls too: only words are looked for.
for (const [, key] of (await readFile(new URL('../aer/stations-page.js', import.meta.url), 'utf8')).matchAll(/\b(?:t|say|add)\('([^']+)'/g)) assert.ok(known(key), `not translated: ${key}`);
for (const [words] of Object.values((await import('../aer/stations-map.js')).SHOWN)) assert.ok(known(words), `not translated: ${words}`);
for (const [, key] of (await readFile(new URL('../aer/more-maps.js', import.meta.url), 'utf8')).matchAll(/\b(?:t|say)\('([^']+)'/g)) assert.ok(known(key), `not translated: ${key}`);
for (const [, key] of (await readFile(new URL('../js/omcatalog.js', import.meta.url), 'utf8')).split('const SPECIAL')[1].split('\n];')[0].matchAll(/'([A-Z1][^'$]{6,})'/g)) assert.ok(known(key), `not translated: ${key}`);
for (const [, key] of (await readFile(new URL('../aer/more-maps.js', import.meta.url), 'utf8')).split('WEEKS = {')[1].split('\n};')[0].matchAll(/^  '?([^':]+)'?: \[\[/gm)) assert.ok(known(key), `not translated: ${key}`);
for (const [words] of Object.values((await import('../aer/charts.js')).CHARTS)) assert.ok(known(words), `not translated: ${words}`);
const page = (await readFile(new URL('../aer/index.html', import.meta.url), 'utf8')).split(/<body[^>]*>/)[1].replace(/<(\w+)[^>]*translate="no"[^>]*>.*?<\/\1>/gs, '');
for (const [, key] of [...page.matchAll(/(?:aria-label|title|placeholder)="([^"]+)"/g), ...page.matchAll(/>([^<>]*[A-Za-z][^<>]*)</g)]) assert.ok(known(key.trim()), `not translated: ${key}`);
// The satellite: one picture a little larger than the view, no finer than what it sees, and only where it sees.
{
  const { latestTime, pictureFor, stillGood, pictureUrl } = await import('../aer/satellite.js'), alps = [7, 44, 14, 48.5];
  assert.equal(latestTime('<Dimension name="time" default="2026-12-27T00:30:00Z" units="ISO8601">'), Date.UTC(2026, 11, 27, 0, 30)); assert.ok(Number.isNaN(latestTime('<html>')));
  const p = pictureFor(alps, 390, 3), fine = pictureFor([10.8, 45.8, 10.9, 45.9], 390, 3), wide = pictureFor([-90, 0, 120, 80], 2000, 2);
  assert.ok(Math.abs(p.W - 390 * 1.4 * 2) <= 2 && p.box[0] < 7 * 111319 && p.box[2] > 14 * 111319, JSON.stringify(p));
  assert.ok(fine.W < 60 && wide.W <= 2400 && wide.H <= 2400 && wide.box[0] > -90 * 111319); assert.equal(pictureFor([-120, 30, -100, 45], 390), null);
  assert.ok(stillGood(p, [7.5, 44.3, 14.5, 48.8], 390, 3) && !stillGood(p, [10, 44, 17, 48.5], 390, 3) && stillGood(p, [10, 45.5, 11, 46], 390, 3) && !stillGood(pictureFor(alps, 390), [10, 45.5, 11, 46], 390) && !stillGood(null, alps, 390, 3) && stillGood(null, [-120, 30, -100, 45], 390, 3));
  assert.match(pictureUrl(p, Date.UTC(2026, 11, 27)), /time=2026-12-27T00:00:00Z$/);
}
// Lightning: three times ten minutes, never sooner than the server has them, and times in a list.
{
  const { slotsFor, slotUrl } = await import('../aer/lightning.js'), noon = Date.UTC(2026, 11, 27, 12), minutes = (time, now) => slotsFor(time, now).map(t => (t - noon) / 6e4);
  assert.deepEqual([minutes(noon, noon + 36e5), minutes(noon, noon + 7 * 6e4)], [[0, -10, -20], [-10, -20, -30]]);
  assert.match(slotUrl({ cols: 10, rows: 20, minx: 0, miny: 0, maxx: 1, maxy: 2 }, noon), /width=30&height=60&bbox=0\.0,0\.0,1\.0,2\.0&time=2026-12-27T11:55:00Z,2026-12-27T12:00:00Z$/);
}
// Fog: the visibility decides, then the low cloud; from two forecasts the legend names both.
{
  const { fogField, fogColor, zeroColor, shineColor } = await import('../aer/fields.js'), { visibilityCode } = await import('../terra/weather-pack.js'), all = v => new Uint8Array(grid.nx * grid.ny).fill(v);
  const level = (low, m) => fogField({ grid, planes: [all(90), all(low)], name: 'A', run: 1 }, m === null ? null : { grid, planes: [all(visibilityCode(m))], name: 'B' }).planes[0][grid.nx + 1] / 80;
  assert.deepEqual([level(0, 300), level(100, 5000), level(100, 20000), level(20, 20000), level(100, null)].map(v => Math.round(v * 5) / 5), [3, 2, 1, 0, 1]); const mist = level(0, 2500); assert.ok(mist > 2.2 && mist < 2.8);
  assert.equal(fogField({ grid, planes: [all(0), all(0)], name: 'A' }, { grid, planes: [all(0)], name: 'B' }).name, 'A + B'); assert.equal(fogColor(0)[3], 0); assert.equal(shineColor(0)[3], 0); assert.ok(shineColor(8)[3] > shineColor(2)[3]); assert.ok(zeroColor(500)[2] > zeroColor(500)[0] && zeroColor(4500)[0] > zeroColor(4500)[2]); assert.ok(fogColor(3)[3] > fogColor(1)[3]);
}
// Pressure: closed round lines at their distance from the centre of a high, one going around a low, letters, missing places.
{
  const { contour, centres, rounded, pressureNow, pressureFeatures, smoothField } = await import('../aer/pressure.js'), { pressureCode, pressureOf } = await import('../terra/weather-pack.js');
  const g = { west: -11, south: 33, dLon: .25, dLat: .25, nx: 193, ny: 151 }, far = (k, lon, lat) => Math.hypot((g.west + k % g.nx * g.dLon - lon) * Math.cos(50 * Math.PI / 180), g.south + Math.floor(k / g.nx) * g.dLat - lat);
  const hill = Float32Array.from({ length: g.nx * g.ny }, (_, k) => 1035 - far(k, 5, 50)), rings = contour(g, hill, 1030);
  assert.equal(rings.length, 1); assert.deepEqual(rings[0][0], rings[0].at(-1)); assert.ok(rings[0].every(([lon, lat]) => Math.abs(Math.hypot((lon - 5) * Math.cos(50 * Math.PI / 180), lat - 50) - 5) < .02));
  assert.equal(contour(g, hill, 1040).length, 0); const soft = rounded(rings[0]); assert.deepEqual(soft[0], soft.at(-1)); assert.ok(soft.length > 3 * rings[0].length && soft.every(([lon, lat]) => Math.abs(Math.hypot((lon - 5) * Math.cos(50 * Math.PI / 180), lat - 50) - 5) < .03));
  assert.deepEqual([rounded([[0, 0], [1, 0], [1, 1]])].map(l => [l[0], l.at(-1)]), [[[0, 0], [1, 1]]]);
  // Every line of a saddle ends at an edge or closes.
  const saddle = Float32Array.from({ length: 25 }, (_, k) => (k % 5 - 1.7) * (Math.floor(k / 5) - 2.2)), square = { west: 0, south: 0, dLon: 1, dLat: 1, nx: 5, ny: 5 };
  for (const line of contour(square, saddle, .001)) assert.ok([line[0], line.at(-1)].every(([x, y]) => [0, 4].includes(x) || [0, 4].includes(y)) || String(line[0]) === String(line.at(-1)));
  const codes = Uint8Array.from({ length: g.nx * g.ny }, (_, k) => k < g.nx * 8 ? NONE : pressureCode(1013 + 25 * Math.exp(-((far(k, 0, 45) / 5) ** 2)) - 30 * Math.exp(-((far(k, 25, 58) / 5) ** 2))));
  const { features } = pressureFeatures({ grid: g, planes: [codes] }, 'HT'), points = features.filter(f => f.geometry.type === 'Point');
  assert.deepEqual(points.map(f => [f.properties.letter, ...f.geometry.coordinates.map(Math.round)]).sort(), [['H', 0, 45], ['T', 25, 58]]);
  assert.ok(features.length > 20 && features.some(f => f.properties.text === '1020' && f.properties.main) && features.some(f => f.properties.text === '1018' && !f.properties.main));
  const smooth = smoothField({ grid: g, planes: [codes] }).planes[0]; assert.equal(smooth[0], NONE); assert.ok(Math.abs(pressureOf(smooth[60 * g.nx + 100]) - pressureOf(codes[60 * g.nx + 100])) <= 1);
  // A part of it: the same lines there, and no others.
  const some = pressureFeatures({ grid: g, planes: [codes] }, 'HT', [-6, 40, 8, 51]).features; assert.deepEqual(some.filter(f => f.properties.letter).map(f => f.properties.letter), ['H']); assert.ok(some.length > 4 && some.length < features.length && some.filter(f => f.properties.text).every(f => f.geometry.coordinates.every(([lon, lat]) => lon >= -7 && lon <= 9 && lat >= 39 && lat <= 52)));
  // Between two steps the lines and the centres are on their way: a high moving 2° east is 1° on at half time.
  const highAt = lon => [Uint8Array.from({ length: g.nx * g.ny }, (_, k) => pressureCode(1013 + 25 * Math.exp(-((far(k, lon, 50) / 6) ** 2))))], place = share => pressureNow({ grid: g, planes: highAt(0), between: [{ time: 1, planes: highAt(0) }, { time: 2, planes: highAt(2) }], share, name: 'A', run: 1 });
  assert.deepEqual([0, .5, 1].map(q => { const [c] = centres(g, place(q)); return Math.round(c.lon * 5) / 5; }), [0, 1, 2]);
  assert.equal(centres(g, new Float32Array(g.nx * g.ny).fill(1013)).length, 0);
}
// Air, dust, pollen and the sea: nothing where there is nothing; the sea reaches the coast and stops there, and a calm one is seen.
{
  const { airColor, dustColor, pollenColor, waveColor, seaColor, pressureColor, waveFields } = await import('../aer/fields.js'), { waveCode, speedCode: speed, airCode, dustCode, pollenCode } = await import('../terra/weather-pack.js');
  assert.deepEqual([dustColor(2), pollenColor(0), pressureColor(1013), waveColor(NaN), seaColor(NaN), airColor(NaN)].map(c => c[3]), [0, 0, 0, 0, 0, 0]);
  assert.ok(airColor(5)[3] < 60 && airColor(90)[3] > 200 && waveColor(0)[3] > 40 && dustColor(200)[3] > 200 && pollenColor(4)[3] > pollenColor(2)[3]);
  assert.deepEqual(dot('air', field(airCode(50))), airColor(50)); assert.deepEqual(dot('pollen', field(pollenCode(3.5))), pollenColor(3.5)); assert.equal(dot('dust', field(dustCode(.4)))[3], 0);
  // Land west of 6° E: at 5.8 the sea still counts for 80 %, at 5.2 for 20 %.
  const shore = Uint8Array.from({ length: grid.nx * grid.ny }, (_, k) => k % grid.nx < 6 ? NONE : waveCode(2)), at = lon => dot('waves', { grid, planes: [shore] }, [lon, 45, lon + .001, 45.001]);
  assert.deepEqual([at(5.8), at(8), at(5.2)].map(c => c[3]), [waveColor(2)[3], waveColor(2)[3], 0]); assert.deepEqual(at(5.8).slice(0, 3), waveColor(2).slice(0, 3));
  // Arrows all alike, whatever the height, and none on land.
  const { field: high, way } = waveFields({ grid, planes: [shore, flat(speed(60)).codes, flat(speed(-80)).codes], name: 'A' }); assert.equal(high.planes.length, 1); assert.ok(Number.isNaN(way.u[0])); assert.deepEqual([way.u[8], way.v[8]].map(Math.round), [12, -16]);
}
{
  // The panorama's quality while it moves: lower by steps on a slow device,
  // unmoved by a few long frames, higher again when there is time to spare.
  const q = createQuality(), run = (n, gap) => { for (let i = 0; i < n; i++) q.add(gap); return q.share; };
  assert.equal(run(40, 17), 1); for (let i = 0; i < 10; i++) { run(3, 150); run(9, 17); } assert.equal(q.share, 1);
  assert.equal(run(12, 90), QUALITIES[1]); assert.equal(run(24, 90), QUALITIES[2]); assert.ok(q.lowest);
  assert.equal(run(12, 17), QUALITIES[1]); assert.equal(run(12, 17), 1);
  // Time in proportion to the pixels: it settles instead of going up and down.
  const seen = []; for (let i = 0; i < 300; i++) { q.add(70 * q.share ** 2); seen.push(q.share); } assert.equal(new Set(seen.slice(50)).size, 1); assert.equal(q.share, QUALITIES[1]);
}
console.log('Aer: rain colours, irregular texture and its share, place clock, almanac, files ahead, view direction and messages.');

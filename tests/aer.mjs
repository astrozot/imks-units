// Aer's parts without a browser. node tests/aer.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { rainCode, chanceCode, temperatureCode, snowCode, stormCode, coverCode, NONE } from '../terra/weather-pack.js';
import { rainColor, ratePlace, RATES, cover, LEAST, ranks, inkOf, SIDE, paintRain, mercatorY, latitudeOf } from '../aer/rain.js';
import { breezeColor, breezeField, gustColor, soakColor, freshColor, riskColor, gustField, heatColor, depthColor, cloudColor, SCALES, paintField } from '../aer/fields.js';
import { placeTime, HOUR, DAY } from '../aer/place-time.js';
import { packAhead, filesFor } from '../aer/pack-ahead.js';
import { openView, lookUp, nightGain } from '../aer/panorama.js';
import { toMinute, duration, skylineTimes, skylineAt } from '../aer/almanac.js';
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
assert.equal(nightGain(20), 1); assert.equal(nightGain(-3), 1); assert.ok(nightGain(-20) > 2);

// Messages: all four languages, same values; every one the app uses is there.
const holes = text => [...text.matchAll(/\{\d+\}/g)].map(m => m[0]).sort();
for (const [key, list] of Object.entries(messages)) {
  assert.equal(list.length, 4, key); assert.ok(!(key in shared) && !(key in terra), `already there: ${key}`);
  for (const text of list) { assert.ok(text.trim(), key); assert.deepEqual(holes(text), holes(key), key); }
}
const source = (await Promise.all(['app.js', 'almanac.js'].map(name => readFile(new URL(`../aer/${name}`, import.meta.url), 'utf8')))).join('\n'), known = key => key in messages || key in shared || key in terra;
for (const [, body] of source.matchAll(/(?:\bt|say)\(((?:[^()]|\([^()]*\))*)\)/g)) for (const [, key] of body.matchAll(/'([^']+)'/g)) assert.ok(known(key), `not translated: ${key}`);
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
console.log('Aer: rain colours, irregular texture and its share, place clock, almanac, files ahead, view direction and messages.');

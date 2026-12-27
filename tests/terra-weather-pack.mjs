// Forecast packs: the byte codes, the reader (steps, files, failures), the
// Mercator picture and the packing tool's wind at a height.
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { rainCode, rainOf, speedCode, speedOf, differences, undoDifferences, stepsAround, weatherPack, rainAt, mercatorRows, chanceCode, chanceOf, temperatureCode, temperatureOf, coverCode, snowCode, snowOf, visibilityCode, visibilityOf, groundCode, groundOf, sunCode, sunOf, pressureCode, pressureOf, airCode, airOf, dustCode, dustOf, pollenCode, pollenOf, waveCode, waveOf, entriesFor, entryFiles, NONE, PACK_FORMAT } from '../terra/weather-pack.js';
import { windAtHeight, toVector, plainGrid, turnedGrid, reducedGrid, wantedRuns, layersOf, MODELS, around, highest, DAY_WINDOWS, freezingLevel, sunOver, sunShare, airIndex, pollenLevel, POLLEN } from '../tools/weather-pack.mjs';

assert.deepEqual([0, .05, NaN].map(rainCode), [0, 0, NONE]);
assert.ok(Number.isNaN(rainOf(NONE)) && Number.isNaN(chanceOf(chanceCode(NaN))));
assert.deepEqual([0, 49.6, 100].map(chanceCode), [0, 50, 100]);
for (const mm of [.1, .7, 5, 60, 200]) assert.ok(Math.abs(rainOf(rainCode(mm)) / mm - 1) < .016, `${mm} mm: ${rainOf(rainCode(mm))}`);
assert.equal(rainCode(500), 254);
for (const v of [-254, -31, 0, 1, 148]) assert.ok(Math.abs(speedOf(speedCode(v)) - v) <= 1);
assert.ok(Number.isNaN(speedOf(speedCode(NaN))));
for (const c of [-60, -7.5, 0, 21.3, 60]) assert.ok(Math.abs(temperatureOf(temperatureCode(c)) - c) <= .25);
for (const cm of [1, 3, 40, 500]) assert.ok(Math.abs(snowOf(snowCode(cm)) / cm - 1) < .026, `${cm} cm`);
for (const m of [50, 999, 5000, 5e4]) assert.ok(Math.abs(visibilityOf(visibilityCode(m)) / m - 1) < .036, `${m} m`);
assert.deepEqual([snowCode(.5), snowCode(NaN), snowOf(snowCode(4000)) | 0, coverCode(83), coverCode(100), groundOf(groundCode(-3)), groundOf(groundCode(4808))], [0, 0, 499, 85, 100, 0, 4800]);
assert.deepEqual([temperatureCode(NaN), coverCode(NaN), visibilityCode(NaN), groundCode(NaN)], [NONE, NONE, NONE, NONE]);
const bytes = Uint8Array.from([5, 250, 3, 9, 9, 200]);
assert.deepEqual(undoDifferences(differences(bytes, 3), 3), bytes);

const T = 1.8e9, H = 3600;
assert.deepEqual(stepsAround([T, T + 3 * H], (T + H) * 1000), [0, 1, 1 / 3]);
assert.deepEqual(stepsAround([T, T + 3 * H], (T + 3 * H) * 1000), [1, 1, 0]);
assert.equal(stepsAround([T], (T - 1) * 1000), null);

// Two models: a fine one (rain for an hour, no wind aloft) inside a wide one
// that has rain every three hours and wind with a place inside a mountain.
const file = (nx, planes) => gzipSync(Buffer.concat(planes.map(p => differences(Uint8Array.from(p), nx))));
const box = (west, south, d) => ({ west, south, dLon: d, dLat: d, nx: 2, ny: 2 });
const layer = (path, times, perFile, planes, grid) => ({ path, times, perFile, planes, grid });
const manifest = { format: PACK_FORMAT, kept: [], entries: [
  { model: 'fine', name: 'FINE', run: new Date(T * 1000).toISOString(), bounds: [9, 45, 10, 46], layers: { rain: layer('f', [T, T + H], 1, 1, box(9, 45, 1)) } },
  { model: 'wide', name: 'WIDE', run: new Date((T - 6 * H) * 1000).toISOString(), bounds: [0, 40, 20, 60], layers: { rain: layer('r', [T, T + 3 * H, T + 6 * H], 3, 1, box(0, 40, 20)), wind2000: layer('w', [T, T + 3 * H], 2, 2, box(0, 40, 20)), cloud: layer('c', [T, T + 3 * H], 2, 2, box(0, 40, 20)), ground: layer('g', [T], 1, 1, box(0, 40, 20)) } }] };
const wind = (u, v, hole) => [[u, u, u, hole ? NaN : u].map(speedCode), [v, v, v, hole ? NaN : v].map(speedCode)];
const files = { 'x/latest.json': JSON.stringify(manifest), 'x/f/0.bin': file(2, [[0, 0, 0, 0]]), 'x/f/1.bin': file(2, [[4, 4, 4, 4].map(rainCode)]),
  'x/r/0.bin': file(2, [1, 2, NaN].map(v => Array(4).fill(rainCode(v)))), 'x/w/0.bin': file(2, [...wind(0, 30), ...wind(60, 0, true)]),
  'x/c/0.bin': file(2, [[10, 20, 30, NONE], [0, 0, 0, 0], [40, 20, 0, 50], [30, 30, 30, 30]]), 'x/g/0.bin': file(2, [[1, 2, 3, 4]]) };
const asked = [], missing = new Set(['x/f/1.bin']);
const get = async url => { asked.push(url); return missing.has(url) || !files[url] ? new Response(null, { status: 503 }) : new Response(files[url]); };
const pack = weatherPack('x/', { fetch: get }), near = { centre: [45.5, 9.5], bounds: [9.2, 45.2, 9.8, 45.8] }, far = { centre: [45.5, 9.5], bounds: [5, 42, 15, 50] };
assert.deepEqual(pack.times('rain', near), [], 'nothing before it is open');
assert.equal(await pack.wind(T * 1000, 2000, near), null);
await pack.open(T * 1000);
// The finest model that fills the view, then the wide one further ahead.
assert.deepEqual(pack.times('rain', near).map(t => (t / 1000 - T) / H), [0, 1, 3, 6]);
assert.deepEqual(pack.times('rain', far).map(t => (t / 1000 - T) / H), [0, 3, 6]);
assert.deepEqual(pack.times('rain', near, (T + 2 * H) * 1000).length, 2);
assert.deepEqual(pack.times('rain', { centre: [30, 9.5] }), []);
{
  const all = entriesFor(manifest.entries, 'rain', { centre: [45.5, 9.5], bounds: null }).map(e => e.model), last = all.at(-1);
  assert.deepEqual(entriesFor(manifest.entries, 'rain', { centre: [45.5, 9.5], bounds: null, prefer: [last] }).map(e => e.model), [last, ...all.slice(0, -1)], 'a preferred model comes first, the others in order');
}
assert.deepEqual(entriesFor(manifest.entries, 'rain', { centre: [45.5, 9.5], bounds: [-90, 0, 90, 80] }).map(e => e.model), ['wide'], 'a view beyond the widest');
const w = await pack.wind((T + H) * 1000, 2000, near);
assert.ok(Math.abs(w.u[0] - 20) < 1e-4 && Math.abs(w.v[0] - 20) < 1e-4 && Number.isNaN(w.u[3]) && w.gusts === null && w.name === 'WIDE');
await pack.wind((T + 2 * H) * 1000, 2000, near);
assert.equal(asked.filter(u => u === 'x/w/0.bin').length, 1, 'a file is fetched once');
// Plain fields: every plane in proportion between steps, none stays none.
const cloud = await pack.field('cloud', (T + H) * 1000, near);
assert.deepEqual(cloud.planes.map(p => [...p]), [[20, 20, 20, NONE], [10, 10, 10, 10]]); assert.equal(cloud.name, 'WIDE');
assert.deepEqual([...await pack.ground(cloud)], [1, 2, 3, 4]);
assert.equal(await pack.field('snow', (T + H) * 1000, near), null, 'a layer the models lack');
assert.equal(await pack.wind((T + 4 * H) * 1000, 2000, near), null, 'after the end');
await assert.rejects(pack.rain((T + H) * 1000, near), /503/);
missing.clear();
const rain = await pack.rain((T + H) * 1000, near);
assert.ok(Math.abs(rainAt(rain, 9.5, 45.5) - 4) < .07, 'a failed file is asked for again');
assert.deepEqual([rain.name, rain.hours, rainAt(rain, 8, 45)], ['FINE', 1, null]);
const later = await pack.rain((T + 3 * H) * 1000, near);
assert.deepEqual([later.name, later.hours], ['WIDE', 3]);
assert.equal(rainAt(await pack.rain((T + 6 * H) * 1000, near), 9.5, 45.5), null, 'no forecast is not dry');
assert.ok(pack.late((T + 19 * H) * 1000) && !pack.late((T + H) * 1000));
await pack.open((T + 8 * H) * 1000);
assert.ok(!pack.ready, 'an ended forecast is not used');
assert.equal(await weatherPack('none/', { fetch: get }).open(), null);
assert.deepEqual(entryFiles(manifest.entries[0]), ['f/0.bin', 'f/1.bin']);

// North first, every row used, stretched towards the pole.
const { rows, coordinates } = mercatorRows({ west: 3, south: 33.7, dLon: .025, dLat: .02, nx: 761, ny: 761 });
assert.deepEqual([rows[0], rows.at(-1)], [760, 0]);
assert.equal(new Set(rows).size, 761);
assert.ok(rows.filter(r => r > 700).length > rows.filter(r => r < 60).length);
assert.ok(Math.abs(coordinates[0][1] - 48.91) < 1e-9 && Math.abs(coordinates[2][0] - 22.0125) < 1e-9);

// The tool's wind at a height: as windAt, levels under the ground left out.
assert.ok(toVector(10, 270).every((v, i) => Math.abs(v - [36, 0][i]) < 1e-9));
const levels = [[800, [999, 999]], [2010, [40, 0]], [3010, [60, 0]]];
assert.equal(windAtHeight(1000, [0, 10], levels, 600), null);
assert.deepEqual(windAtHeight(1000, [0, 10], levels, 900), [0, 10]);
assert.deepEqual(windAtHeight(1000, [0, 10], levels, 1510), [20, 5]);
assert.deepEqual(windAtHeight(1000, [0, 10], levels, 2510), [50, 0]);
assert.equal(windAtHeight(1000, [0, 10], levels, 3500), null);

// Where the models' values are. ECMWF's octahedral grid: 6,599,680 places,
// 157,257 of them in the box of its regional files (a check from outside).
const europe = reducedGrid(1280, [33, 71]);
assert.equal(europe.dims[1], 6599680);
assert.equal(europe.at(75, 0), -1);
assert.equal(europe.at(45, 0) , europe.at(45, 360));
assert.ok(europe.at(45, 1) > europe.at(45, 0) && europe.at(44, 0) > europe.at(45, 0), 'eastwards, then southwards');
assert.ok(europe.at(33.1, 359.9) < europe.ranges[1].end - europe.ranges[1].start);
const crop = plainGrid({ west: -180, south: -90, dLon: .25, dLat: .25, nx: 1440, ny: 721 }, [-11, 33.1, 37, 70.9]);
assert.deepEqual([crop.at(33, -11), crop.at(33, 38), crop.at(33.25, -11)], [0, -1, crop.ranges[1].end - crop.ranges[1].start]);
// MeteoSwiss's corners, as its files give them.
const swiss = MODELS['icon-ch1'].from();
assert.deepEqual([swiss.at(42.57854, 1.2333984), swiss.at(49.786846, 16.846222)], [0, 1089 * 705 - 1]);
assert.equal(turnedGrid({ lat0: 47, lon0: 10, west: -1, south: -1, dLon: 1, dLat: 1, nx: 3, ny: 3 }).at(47, 10), 4);
// Every model has values all over the box where it may fill the screen.
for (const [id, m] of Object.entries(MODELS)) {
  const from = m.from(), [w, s, e, n] = m.bounds;
  for (let q = 0; q <= 1; q += .05) for (const [lat, lon] of [[s, w + q * (e - w)], [n, w + q * (e - w)], [s + q * (n - s), w], [s + q * (n - s), e]]) assert.ok(from.at(lat, lon) >= 0, `${id}: nothing at ${lat}, ${lon}`);
}
assert.deepEqual(layersOf(MODELS['icon-ch1']), ['rain', 'wind0', 'temperature', 'cloud', 'snow', 'zero', 'ground', 'rain24', 'sun24']);
assert.ok(['rain24', 'fresh24', 'sun24', 'storm'].every(l => layersOf(MODELS['icon-2i']).includes(l) && layersOf(MODELS.ecmwf).includes(l)));
assert.ok(['icon-ch1', 'icon-2i', 'ecmwf-aloft'].every(id => layersOf(MODELS[id]).includes('zero')));
assert.ok(layersOf(MODELS['ecmwf-aloft']).includes('ground') && layersOf(MODELS.ecmwf).includes('fog'));
// Chances averaged around each place: an even field stays, a single shower
// spreads without loss, evenly to all sides, and missing places do not count.
const [tall, places] = [21, 31], spike = new Float32Array(tall * places); spike[10 * places + 15] = 100;
const spread = around(spike, [tall, places], 2), beside = (y, x) => spread[(10 + y) * places + 15 + x];
assert.ok(Math.abs(spread.reduce((a, b) => a + b) - 100) < 1e-3 && beside(0, 0) === Math.max(...spread) && beside(5, 0) === 0);
assert.ok([[2, 1], [-2, 1], [1, 2], [1, -2]].every(([y, x]) => Math.abs(beside(y, x) - beside(1, 2)) < 1e-6));
const even = new Float32Array(tall * places).fill(40); even[3] = NaN; assert.ok(around(even, [tall, places], 2).every(v => Math.abs(v - 40) < 1e-4));
assert.deepEqual(['chance-ch1', 'chance-ch2', 'ecmwf-chance'].map(id => MODELS[id].members), [11, 21, 51]);
assert.deepEqual(Object.keys(MODELS).filter(id => MODELS[id].chance), ['chance-ch1', 'chance-ch2', 'ecmwf-chance'], 'finest first');
// The highest around a place, and never where there is no forecast.
assert.deepEqual([...highest(Uint8Array.from([0, 0, 0, 0, 80, 0, 0, NONE, 0, 0, 0, 0]), 4, 1)], [80, 80, 0, 0, 80, 80, 0, NONE, 80, 80, 0, 0]);
// Windows of 24 hours every three hours, only where the run has both ends: hourly for two days, then every three.
const hourly = [...Array.from({ length: 49 }, (_, i) => i), 51, 54].map(h => h * 36e5), windows = DAY_WINDOWS(hourly, 0).map(([a, b]) => [hourly[a] / 36e5, hourly[b] / 36e5]);
assert.deepEqual(windows, Array.from({ length: 11 }, (_, i) => [i * 3, i * 3 + 24]));
// The freezing level: the highest crossing, over an inversion too; under the lowest temperature all is frost, over the highest none.
assert.equal(freezingLevel([[800, 6], [1500, 5], [3000, -5]]), 2250); assert.equal(freezingLevel([[800, -2], [1500, 5], [3000, -5]]), 2250);
assert.deepEqual([freezingLevel([[800, -2.6], [1500, -5]]), freezingLevel([[300, -20], [1500, -25]]), freezingLevel([[800, 20], [5500, 6.5]])].map(Math.round), [400, 0, 6500]);
// The Sun: 12 hours at the equinox on the equator, overhead at noon, short winter days, none in the polar night; and what counts as sunshine.
const sunGrid = lat => ({ west: 0, south: lat, dLon: 1, dLat: 1, nx: 1, ny: 1 }), sunny = (lat, time, hours) => { const { mean, up } = sunOver(sunGrid(lat), time, hours); return [mean[0], up[0]]; };
assert.ok(sunny(0, Date.UTC(2026, 2, 20, 12, 10), .1)[0] > .998 && Math.abs(sunny(0, Date.UTC(2026, 2, 21), 24)[1] - 11.6) < .3);
assert.ok(Math.abs(sunny(46, Date.UTC(2026, 11, 22), 24)[1] - 7.8) < .4); assert.deepEqual(sunny(75, Date.UTC(2026, 11, 22), 24), [0, 0]);
assert.deepEqual([0, 130, 325, 520, 900].map(sunShare), [0, 0, .5, 1, 1]);
assert.deepEqual([sunCode(7.52), sunOf(75), sunCode(NaN)], [75, 7.5, NONE]);
// Pressure, air, dust, pollen and waves: there and back, and nothing where there is none.
for (const [code, of, values, near] of [[pressureCode, pressureOf, [950, 1013.5, 1050], .25], [airCode, airOf, [0, 33.5, 120], .25], [pollenCode, pollenOf, [0, 1.5, 4.9], .01], [waveCode, waveOf, [0, 2.5, 14], .05]]) { assert.ok(values.every(v => Math.abs(of(code(v)) - v) <= near + 1e-9)); assert.equal(code(NaN), NONE); assert.ok(Number.isNaN(of(NONE))); }
assert.ok([1, 12, 400, 2900].every(v => Math.abs(dustOf(dustCode(v)) / v - 1) < .02)); assert.deepEqual([dustCode(.5), dustOf(0), dustCode(NaN), dustCode(9999)], [0, 0, NONE, 251]);
// The air index is the worst pollutant's: 20 points a class, on beyond the last; nothing if one is missing.
assert.deepEqual([[5, 0, 0, 0], [61.7, 40, 20, 30], [0, 45, 0, 0], [0, 0, 0, 180], [0, 0, 0, 0], [NaN, 1, 1, 1]].map(v => Math.round(airIndex(...v))), [20, 66, 40, 100, 0, NaN]);
// Classes of pollen begin at whole numbers, and never fall as there is more.
for (const [kind, begin] of Object.entries(POLLEN)) { assert.deepEqual(begin.map(v => pollenLevel(kind, v)), begin.map((_, i) => i + 1)); let last = 0; for (let v = 0; v < 2000; v += .5) { const level = pollenLevel(kind, v); assert.ok(level >= last && level < begin.length + 1); last = level; } }
assert.equal(pollenLevel('grass', 0), 0); assert.ok(Number.isNaN(pollenLevel('grass', NaN)));
assert.deepEqual(layersOf(MODELS.cams), ['air', 'dust', 'pollen', ...Object.keys(POLLEN).map(k => `pollen-${k}`)]); assert.deepEqual([layersOf(MODELS.waves), layersOf(MODELS.sea)], [['waves'], ['sea']]); assert.ok(layersOf(MODELS['ecmwf-aloft']).includes('pressure'));
// A short run keeps the last long one for the days after it.
const at = h => `2026-12-24T${h}:00:00Z`, hoursOf = runs => runs.map(r => new Date(r).toISOString().slice(8, 13));
assert.deepEqual(hoursOf(wantedRuns(MODELS.ecmwf, at('12'))), ['24T12']);
assert.deepEqual(hoursOf(wantedRuns(MODELS.ecmwf, at('06'))), ['24T06', '24T00']);
assert.deepEqual(hoursOf(wantedRuns(MODELS['icon-ch1'], at('09'))), ['24T09']);
console.log('Terra forecast packs: codes, steps, reader, failures, which model fills a view, Mercator rows, wind at a height, grids and runs of the models passed.');

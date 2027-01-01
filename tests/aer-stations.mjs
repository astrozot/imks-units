// Aer's weather stations without a browser and without a network. node tests/aer-stations.mjs
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { distance, bearing, cleanRow, rainIn, latest, summary, hourly, gateRows, coveragesOf, trentinoRows, venetianValue, hubRows, merge, joinRows, stationsIn, heightOf, withDistance } from '../aer/stations.js';
import { fromDays, fromMonths, fromSeries, gunzip, choose } from '../aer/station-records.js';

const MINUTE = 6e4, HOUR = 36e5, now = Date.UTC(2026, 6, 15, 12), close = (a, b, e = .01) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

// Where.
close(distance({ lat: 45, lon: 11 }, { lat: 46, lon: 11 }), 111.2, .1); close(bearing({ lat: 45, lon: 11 }, { lat: 45, lon: 12 }), 90, 1); close(bearing({ lat: 45, lon: 11 }, { lat: 44, lon: 11 }), 180);

// Values that cannot be are left out; a row with none is no row.
assert.deepEqual(cleanRow({ t: 1, temperature: -999, humidity: 103, pressure: 1638.2, radiation: -3 }), { t: 1, humidity: 100, radiation: 0 });
assert.equal(cleanRow({ t: 1, temperature: null, wind: '' }), null); assert.equal(cleanRow({ t: NaN, temperature: 3 }), null);

// Rain: amounts that overlap are not added twice, and a time with gaps has none.
const wet = (minutes, span, mm, n) => Array.from({ length: n }, (_, i) => ({ t: now - (n - 1 - i) * minutes * MINUTE, rain: mm, span: span * MINUTE }));
close(rainIn(wet(10, 10, 1, 12), now, HOUR), 6); close(rainIn(wet(10, 60, 5, 13), now, HOUR), 5); close(rainIn(wet(10, 60, 5, 13), now, 2 * HOUR), 10);
assert.equal(rainIn(wet(10, 10, 1, 3), now, HOUR), null); assert.equal(rainIn([], now, HOUR), null);
assert.equal(rainIn([{ t: now, rain: 9, span: 24 * HOUR }], now, HOUR), null, 'the rain of a day is not that of an hour');

// The day: extremes, the pressure three hours before, the chart's hours.
const rows = Array.from({ length: 145 }, (_, i) => ({ t: now - (144 - i) * 10 * MINUTE, temperature: i === 50 ? 31 : i === 20 ? 4 : 15, msl: 1000 + i / 18, gust: i === 100 ? 77 : 10, rain: .1, span: 10 * MINUTE })), day = summary(rows, now);
assert.equal(day.high.value, 31); assert.equal(day.high.t, rows[50].t); assert.equal(day.low.value, 4); assert.equal(day.gust.value, 77); close(day.rain, 14.4); close(day.tendency, 1);
const chart = hourly(rows, now); assert.equal(chart.hours.length, 24); assert.equal(chart.hours.at(-1).t, now); close(chart.hours.at(-1).precipitation, .6); assert.equal(Math.max(...chart.hours.map(h => h.gusts)), 77);
assert.deepEqual(latest([{ t: now - 3 * HOUR, snow: 20 }, { t: now - HOUR, humidity: 50 }, { t: now, temperature: 9 }]), { t: now, temperature: 9, humidity: 50 }, 'what is old is not the present');

// Europe's gate: of more series the best, in our units; fill values make a series useless.
const at = [now - HOUR, now].map(t => new Date(t).toISOString()), cover = ranges => ({ domain: { axes: { t: { values: at } } }, ranges: Object.fromEntries(Object.entries(ranges).map(([k, values]) => [k, { values }])) });
const gated = gateRows([cover({ 'air_temperature:2.0:point:PT0S': [-32767, -32767], 'air_temperature:2.0:mean:PT10M': [7, 8] }), cover({ 'wind_speed:10.0:mean:PT10M': [1, 10] }), cover({ 'precipitation_amount:1.5:sum:PT1H': [0, 2.5] })]);
assert.equal(gated.at(-1).temperature, 8); close(gated.at(-1).wind, 36); assert.equal(gated.at(-1).rain, 2.5); assert.equal(gated.at(-1).span, HOUR);
assert.equal(coveragesOf({ ranges: {} }).length, 1); assert.deepEqual(coveragesOf({}), []);

// Trentino's and Veneto's answers.
const trento = trentinoRows('<x><air_temperature UM="C"><date>2026-07-15T13:45:00+02</date><value>21.5</value></air_temperature><wind10m><date>2026-07-15T13:45:00+02</date><speed_value>5</speed_value><direction_value>180</direction_value></wind10m></x>');
assert.equal(trento.length, 1); assert.equal(trento[0].t, now - 15 * MINUTE); assert.equal(trento[0].temperature, 21.5); close(trento[0].wind, 18); assert.equal(trento[0].gust, undefined);
close(venetianValue('VVENTO10M', '{"VELOCITA":2,"DIREZIONE":90}').wind, 7.2); assert.deepEqual(venetianValue('TARIA2M', null), {}); assert.deepEqual(venetianValue('OTHER', 3), {});

// Italy's hub: kelvin, pascal and metres; the shortest rain that serves; values that failed a check.
const ref = new Date(now).toISOString().slice(0, 19), product = (name, trange, val, rel = 1) => ({ var: name, trange, val: [{ val, ref, rel }] });
const [italian] = hubRows([product('B12101', '0,0,3600', 280), product('B12101', '254,0,0', 290.15), product('B10004', '254,0,0', 163820), product('B13013', '254,0,0', .42), product('B11002', '254,0,0', 5, 0), product('B13011', '1,0,86400', 30), product('B13011', '1,0,3600', 4), product('B13011', '1,0,900', 1)]);
assert.deepEqual(italian, { t: now, temperature: 17, rain: 1, snow: 42, span: 15 * MINUTE });
assert.deepEqual(hubRows([product('B13011', '1,0,86400', 30)]), []);

// One site in several networks is one station.
const site = (source, code, more) => ({ id: `${source}:${code}`, source, code, name: 'Arco', lat: 45.9, lon: 10.88, elevation: 90, rows: [], now: { t: now, temperature: 20 }, also: [], ...more });
let all = merge({ trentino: [site('trentino', 'A')], italia: [site('italia', 'a', { elevation: null, terrain: true, now: { t: now, temperature: 25, humidity: 40 } })], metar: [site('metar', 'X', { lat: 46.2 })] });
assert.equal(all.length, 2); assert.deepEqual(all[0].now, { t: now, temperature: 20, humidity: 40 }, 'its own network comes first'); assert.equal(all[0].also.length, 1);
[all] = [merge({ lombardia: [site('lombardia', 'A', { now: { t: now - 4 * HOUR, temperature: 11, snow: 3 } })], italia: [site('italia', 'a', { now: { t: now, temperature: 25 } })] })]; assert.deepEqual(all[0].now, { t: now, temperature: 25 }, 'four hours later, the fresher values');
assert.equal(merge({ trentino: [site('trentino', 'A')], gate: [site('gate', 'B', { elevation: 900 })] }).length, 2, 'a summit is not its valley');
const aside = { lat: 45.908 };
assert.equal(merge({ bolzano: [site('bolzano', 'A', { name: 'Silandro · Schlanders' })], italia: [site('italia', 'a', { name: 'Silandro', ...aside })] }).length, 1, 'rough coordinates, same name');
assert.equal(merge({ bolzano: [site('bolzano', 'A', { name: 'Passo Rolle' })], italia: [site('italia', 'a', { name: 'Passo Mendola', ...aside })] }).length, 2); assert.equal(merge({ italia: [site('italia', 'a'), site('italia', 'b')] }).length, 2, 'not within one network');

// Rows of the same site: earlier and later hours, and the quantities it has not.
const joined = joinRows([{ t: now - HOUR, temperature: 10 }], [[{ t: now - 2 * HOUR, temperature: 1 }, { t: now - HOUR, temperature: 2, humidity: 70 }, { t: now, temperature: 3 }]]);
assert.deepEqual(joined.map(r => [r.temperature, r.humidity]), [[1, undefined], [10, 70], [3, undefined]]);

// Networks that fail are named, the others still count; old measurements do not.
const networks = { trentino: { name: 'Good', area: [10, 45, 12, 47], list: async () => [site('trentino', 'A', { rows: [{ t: now, temperature: 5 }] }), site('trentino', 'B', { lat: 46.5, rows: [{ t: now - 48 * HOUR, temperature: 5 }] })] }, gate: { name: 'Bad', area: [0, 30, 40, 70], list: async () => { throw new Error('no'); } }, japan: { name: 'Far', area: [120, 20, 150, 50], list: () => assert.fail('asked in vain') } };
const quiet = console.info; console.info = () => {}; const got = await stationsIn([10.5, 45.5, 11.5, 46.6], { now, networks }); console.info = quiet;
assert.deepEqual(got.failed, ['Bad']); assert.deepEqual(got.stations.map(s => s.id), ['trentino:A']); assert.ok(withDistance(got.stations, { lat: 45.9, lon: 10.88 })[0].distance < .01);
assert.equal(await heightOf(site('italia', 'a', { terrain: true }), { networks: { italia: { height: async () => 2600 } } }), 2600); assert.equal(await heightOf(site('trentino', 'a')), null);

// ---- Records ----
const line = (date, element, value, flag = '') => `IT000000001,${date},${element},${value},,${flag},E,`;
const days = []; for (let y = 1996; y <= 2025; y++) for (let d = 1; d <= 31; d++) { const date = `${y}07${String(d).padStart(2, '0')}`; days.push(line(date, 'TMAX', 300), line(date, 'TMIN', 150), line(date, 'PRCP', 20)); }
days.push(line('19500810', 'TMAX', 401), line('19500811', 'TMAX', 990, 'X'), line('19500812', 'TMAX', 9999), line('19850110', 'TMIN', -185), line('19660904', 'PRCP', 1500));
const long = fromDays(days.join('\n'), new Date(2026, 6, 15));
assert.deepEqual(long.high, { value: 40.1, when: { y: 1950, m: 8, d: 10 } }, 'not the values that failed a check'); assert.equal(long.low.value, -18.5); assert.equal(long.wet.value, 150); assert.equal(long.from, 1950); assert.equal(long.to, 2025);
close(long.months[6].warm, 30); close(long.months[6].rain, 62); assert.equal(long.months[0].rain, null); close(long.today.cold, 15);
const months = fromMonths([{ y: 1900, m: 1, high: 12, low: -20, mean: 9, rain: 90 }, { y: 2024, m: 1, high: 15, low: -5, mean: 1, rain: 50 }, { y: 2025, m: 1, high: 11, low: -7, mean: 3, rain: 70 }], new Date(2026, 6, 15));
assert.equal(months.low.when.y, 1900); close(months.months[0].mean, 2); close(months.months[0].rain, 60);
const warmth = (date, low, high) => ({ date, data: { 'tmin(°C)': String(low), 'tmax(°C)': String(high) } });
const trentine = fromSeries([warmth('1985-07-15', 9, 20), warmth('2000-07-15', 12, 39.6), warmth('2012-02-06', -9.9, 1), warmth('2025-07-15', 16, 30), warmth('2026-07-15', -50, 50)], [{ date: '2023-10-30', data: { 'totprec(mm)': '124.4' } }], new Date(2026, 6, 15));
assert.deepEqual(trentine.high, { value: 39.6, when: { y: 2000, m: 7, d: 15 } }, 'with its year, and without the day under way'); assert.deepEqual(trentine.low.when, { y: 2012, m: 2, d: 6 }); assert.equal(trentine.wet.value, 124.4);
assert.deepEqual(trentine.means, [1996, 2025]); close(trentine.months[6].cold, 14, .001); close(trentine.today.warm, 34.8); assert.equal(trentine.from, 1985);
assert.deepEqual(long.means, [1996, 2025]); assert.deepEqual(months.means, [1996, 2025]);
// NOAA's files may be several streams in one.
assert.equal(await gunzip(new Uint8Array(Buffer.concat([gzipSync('one\n'), gzipSync('two\n')]))), 'one\ntwo\n'); assert.equal(await gunzip(new TextEncoder().encode('open')), 'open');
// The station's own series if it is long enough, else the most alike, never one too far.
const series = (name, lat, elevation, from) => ({ name, lat, lon: 10.88, elevation, from }), here = site('trentino', 'A');
assert.equal(choose([series('own', 45.9, 95, 1990), series('longer', 46, 95, 1900)], here, 2026).r.name, 'own'); assert.ok(choose([series('own', 45.9, 95, 1990)], here, 2026).same);
assert.equal(choose([series('own', 45.9, 95, 2022), series('summit', 45.95, 2100, 1900), series('valley', 46.05, 100, 1900)], here, 2026).r.name, 'valley'); assert.equal(choose([series('far', 47, 90, 1900)], here, 2026), null);
console.log('Stations: all well');

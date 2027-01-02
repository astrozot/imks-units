// Open-Meteo's open data read without a server of ours: the numbers of .om files (real chunks against the official reader's values),
// grids, fields over a lattice, variables made from others, several models in one, series, failures; and the names, sets and scales of Aer's maps of any model.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeChunk, byteSource, openOm } from '../js/omfile.js';
import { gridOf, cells, reduced, gaussianLatitudes } from '../js/omgrid.js';
import { omWeather, latticeFor, latticeKey, derivable, righted, Missing } from '../js/omweather.js';
import { describe, choices, shades, autoScale, modelTitle, ofMembers, COMPOSITES, SHADES } from '../js/omcatalog.js';
import { CHARTS, mapsOfChart, chartFits } from '../aer/charts.js';
import { scaleFor, marksFor } from '../aer/more-maps.js';
import { setUnits, shownIn } from '../aer/units.js';
import { omFile, fakeBucket, plainWkt } from './om-fake.js';

const near = (a, b, e, what) => assert.ok(Math.abs(a - b) <= e, `${what}: ${a}, not ${b}`), H = 36e5;
// ---- Numbers ----
const { chunks } = JSON.parse(readFileSync(new URL('./om-chunks.json', import.meta.url)));
assert.ok(chunks.length > 8);
for (const c of chunks) {
  const out = new Float32Array(c.count), bytes = Uint8Array.from(Buffer.from(c.bytes, 'base64')); decodeChunk(bytes, c, c.count, c.across, out);
  for (let k = 0; k < out.length; k++) out[k] = out[k] === out[k] ? out[k] + 0 : NaN;
  assert.deepEqual([...out.slice(0, 3)].map(v => v === v ? v : null), c.first, `${c.from} ${c.name}`);
  assert.equal(createHash('sha256').update(Buffer.from(out.buffer)).digest('hex'), c.sha256, `${c.from} ${c.name}`);
  // Cut off or with more behind it, it is not taken for good.
  assert.throws(() => decodeChunk(bytes.subarray(0, -1), c, c.count, c.across, out)); assert.throws(() => decodeChunk(Uint8Array.from([...bytes, 0]), c, c.count, c.across, out));
}
{ const out = new Float32Array(4); decodeChunk(new Uint8Array(0), { type: 20, compression: 0 }, 4, 2, out); assert.ok(out.every(Number.isNaN)); }

// ---- Files ----
const serve = (body, log = []) => byteSource({ pause: 1, fetch: async (url, { headers: { Range: r }, signal }) => { log.push(r); await null; signal?.throwIfAborted(); const [, a, b] = r.match(/=(\d*)-(\d*)/), from = a ? +a : Math.max(0, body.length - b), to = a && b ? Math.min(body.length, +b + 1) : body.length; return new Response(body.slice(from, to), { status: 206, headers: { 'content-range': `bytes ${from}-${to - 1}/${body.length}` } }); } });
{
  const value = (y, x) => y === 7 && x === 31 ? NaN : Math.round(400 * Math.sin(y / 9) * Math.cos(x / 7)) / 20, body = omFile({ a: { dims: [150, 170], chunks: [20, 20], values: value }, b: { dims: [5], chunks: [3], values: x => x * 2 }, crs_wkt: 'grid', c: { dims: [3, 4, 30], chunks: [2, 2, 12], values: (y, x, t) => y * 10 + x + t / 10 } });
  const log = [], file = await openOm('x', serve(body, log), { tail: 512 }), a = await file.get('a'), all = await a.whole();
  for (let k = 0; k < all.length; k++) { const v = value(Math.floor(k / 170), k % 170); v === v ? near(all[k], v, 1e-4, `place ${k}`) : assert.ok(Number.isNaN(all[k])); }
  assert.equal(await file.get('crs_wkt'), 'grid'); assert.equal(await file.get('none'), undefined); assert.deepEqual([...await (await file.get('b')).whole()], [0, 2, 4, 6, 8]);
  assert.deepEqual((await file.names()).sort(), ['a', 'b', 'c', 'crs_wkt']); assert.deepEqual(a.shape(8), [20, 10]);
  const c = await file.get('c'); assert.ok(c.deep); near((await c.readAt(5))[1], 2 + 2.5, 1e-4, 'a deep array, second place pair, last times');
  const before = log.length; await a.read([0, 1]); assert.equal(log.length, before, 'what came before is not asked for again');
  await assert.rejects(openOm('x', serve(new Uint8Array(100))), /Not a forecast file/);
}
// Failures: tried again after a server error, not after a 404; a request nobody waits for is dropped.
{
  let n = 0; const answers = [503, 206], source = byteSource({ pause: 1, fetch: async () => { const status = answers[n++]; return new Response(new Uint8Array(8192), { status, headers: { 'content-range': 'bytes 0-8191/8192' } }); } });
  assert.equal((await source.read('x', [[0, 10]]))[0].length, 10); assert.equal(n, 2);
  n = 0; const gone = byteSource({ pause: 1, fetch: async () => { n++; return new Response('', { status: 404 }); } }); await assert.rejects(gone.read('x', [[0, 1]]), e => e.status === 404); assert.equal(n, 1);
  let dropped = false; const ctl = new AbortController(), slow = byteSource({ fetch: (_, { signal }) => new Promise((_, fail) => signal.addEventListener('abort', () => { dropped = true; fail(signal.reason); })) }), waiting = slow.read('x', [[0, 1]], { signal: ctl.signal });
  setTimeout(() => ctl.abort(), 5); await assert.rejects(waiting, { name: 'AbortError' }); await new Promise(r => setTimeout(r, 5)); assert.ok(dropped);
}

// ---- Grids: a field that is the latitude, and one that is the east–west position, come back where they belong ----
const at = new Int32Array(12), weight = new Float64Array(12);
function checks(name, grid, latOf, lonOf, places, close) {
  for (const [lon, lat] of places) { const n = grid.locate(lon, lat, at, weight); assert.ok(n, `${name}: nothing at ${lon}, ${lat}`); let la = 0, x = 0, y = 0, all = 0; for (let q = 0; q < n; q++) { la += weight[q] * latOf(at[q]); x += weight[q] * Math.cos(lonOf(at[q]) * Math.PI / 180); y += weight[q] * Math.sin(lonOf(at[q]) * Math.PI / 180); all += weight[q]; } near(all, 1, 1e-6, `${name}: weights`); near(la, lat, close, `${name}: latitude at ${lon}, ${lat}`); near(Math.sin((Math.atan2(y, x) * 180 / Math.PI - lon) * Math.PI / 180) * 57.3 * Math.cos(lat * Math.PI / 180), 0, close, `${name}: longitude at ${lon}, ${lat}`); }
}
{
  const g = gridOf(plainWkt([-90, -180, 90, 179]), [181, 360]); assert.ok(g.global); checks('plain', g, k => -90 + Math.floor(k / 360), k => -180 + k % 360, [[11, 46], [179.5, -20.3], [-179.9, 88.2], [540.2, 0]], 1e-3);
  const small = gridOf(plainWkt([40, 5, 48, 15]), [81, 101]); assert.equal(small.global, false); assert.equal(small.locate(4.9, 45, at, weight), 0); assert.equal(small.locate(10, 48.1, at, weight), 0);
  const o = reduced(32), lats = gaussianLatitudes(32), rowOf = k => o.rows.findLast(r => r.start <= k); assert.equal(o.count, 4 * 32 * (32 + 9)); near(lats[0], 87.8638, 1e-3, 'the first Gaussian latitude of N32');
  checks('reduced', o, k => rowOf(k).lat, k => { const r = rowOf(k); return (k - r.start) * 360 / r.places; }, [[11, 46], [-.5, 10], [359.9, -60], [-179.9, 3]], .06);
  // Cells anywhere: a spiral over the whole Earth, and a part of it.
  const many = 20000, la = [], lo = []; for (let k = 0; k < many; k++) { la.push(Math.asin(1 - 2 * (k + .5) / many) * 180 / Math.PI); lo.push((k * 137.50776405 + 180) % 360 - 180); }
  const all = cells(la, lo); assert.ok(all.global); near(all.cell, Math.sqrt(41253 / many), .01, 'the distance of cells'); checks('cells', all, k => la[k], k => lo[k], [[11, 46], [180, 0], [-179.99, -45], [30, 85], [-75, -89]], .5);
  const some = la.map((_, k) => k).filter(k => la[k] > 40 && la[k] < 55 && lo[k] > 0 && lo[k] < 20), part = cells(some.map(k => la[k]), some.map(k => lo[k])); assert.equal(part.global, false); checks('some cells', part, k => la[some[k]], k => lo[some[k]], [[11, 46], [5, 50]], .5); assert.equal(part.locate(11, 60, at, weight), 0); assert.equal(part.locate(30, 46, at, weight), 0);
  assert.throws(() => gridOf('PROJCRS["Something else", BBOX[0,0,1,1]]', [2, 2]), /projection/); assert.throws(() => gridOf('nothing', [2, 2]), /grid/);
}

// ---- Fields ----
const run = Date.parse('2027-01-02T00:00Z'), old = run - 6 * H, steps = [0, 1, 2, 3, 6], wave = (lat, lon, t) => Math.round(20 * (10 + lat / 5 + 3 * Math.sin(lon / 8) + (t - run) / H)) / 20;
const world = { box: [-90, -180, 90, 178], ny: 91, nx: 180, runs: [old, run], steps, variables: { temperature_2m: wave, dew_point_2m: (...a) => wave(...a) - 5, precipitation: () => 2, snowfall_water_equivalent: () => .5, pressure_msl: lat => 1000 + lat / 10, wind_u_component_10m: () => 3, wind_v_component_10m: () => -4, wave_direction: (lat, lon) => Math.abs(lon) % 4 ? 350 : 10, ground_anomaly: () => 1 }, long: 48, height: lat => Math.max(0, lat * 10) };
const alps = { box: [40, 0, 50, 20], ny: 51, nx: 101, runs: [run], steps: [0, 1, 2], variables: { temperature_2m: (lat, lon) => lon < 5 ? NaN : 30, wind_speed_10m: () => 5, wind_direction_10m: () => 270 } };
const bucket = fakeBucket({ world, alps }), weather = omWeather({ source: byteSource({ fetch: bucket.fetch, pause: 1 }), fetch: bucket.fetch, now: () => run + 2 * H });
assert.deepEqual((await weather.models()).sort(), ['alps', 'world']); assert.deepEqual(await weather.runs('world'), [run, old]);
const meta = await weather.latest('world'); assert.equal(meta.run, run); assert.equal(meta.times.length, steps.length);
const grid = await weather.grid('world'), view = { bounds: [-8, 38, 24, 52], zoom: 5 }, lattice = latticeFor(grid, view), what = { model: 'world', run, time: run + H, lattice };
const placeOf = k => [lattice.south + Math.floor(k / lattice.nx) * lattice.dLat, lattice.west + k % lattice.nx * lattice.dLon];
assert.ok(lattice.west <= -8 && lattice.south <= 38 && lattice.west + (lattice.nx - 1) * lattice.dLon >= 24, 'the lattice holds the view'); assert.equal(latticeKey(latticeFor(grid, { bounds: [-7.9, 38.1, 24.1, 52.1], zoom: 5 })), latticeKey(lattice), 'a small move keeps it');
{
  const t = await weather.field({ ...what, variable: 'temperature_2m' }); t.forEach((v, k) => near(v, wave(...placeOf(k), run + H), .08, `temperature at ${placeOf(k)}`));
  const h = await weather.field({ ...what, variable: 'relative_humidity_2m' }); assert.ok(h.every(v => v > 60 && v < 80), 'humidity from the dew point'); near((await weather.field({ ...what, variable: 'rain' }))[0], 1.5, .05, 'rain without snow'); near((await weather.field({ ...what, variable: 'snowfall' }))[0], .35, .05, 'snow in cm');
  const { u, v } = await weather.wind({ ...what, level: '10m' }); near(u[5], 3, .01, 'u'); near(v[5], -4, .01, 'v'); near((await weather.field({ ...what, variable: 'wind_speed_10m' }))[5], 5, .01, 'speed'); near((await weather.field({ ...what, variable: 'wind_direction_10m' }))[5], 323.13, .1, 'where the wind comes from');
  const fine = { west: 1, south: 41, dLon: .5, dLat: .5, nx: 20, ny: 10 }, d = await weather.field({ ...what, lattice: fine, variable: 'wave_direction' }); assert.ok(d.every(a => a >= 349.9 || a <= 10.1), `between 350° and 10° is north, not south: ${d.slice(0, 5)}`);
  await assert.rejects(weather.field({ ...what, variable: 'nothing' }), Missing); await assert.rejects(weather.field({ ...what, time: run + 50 * H, variable: 'temperature_2m' }), e => e.status === 404);
  const ctl = new AbortController(); ctl.abort(); await assert.rejects(weather.field({ ...what, time: run + 2 * H, variable: 'temperature_2m', signal: ctl.signal }), { name: 'AbortError' });
  // Of directions, and back.
  const w = await weather.wind({ model: 'alps', run, time: run, level: '10m', lattice: latticeFor(await weather.grid('alps'), { bounds: [6, 42, 12, 46], zoom: 7 }) }); near(w.u[9], 5, .02, 'a west wind blows east'); near(w.v[9], 0, .02, 'and not north');
  assert.deepEqual(derivable(Object.keys(world.variables)), ['rain', 'relative_humidity_2m', 'snowfall', 'wind_direction_10m', 'wind_speed_10m']); assert.deepEqual(derivable(['temperature_2m_anomaly', 'dew_point_2m_anomaly']), []);
  // All the way round, and over the date line.
  const round = latticeFor(grid, { bounds: [-200, -80, 200, 80], zoom: 1 }); assert.ok((round.nx - 1) * round.dLon >= 359.9); assert.ok((await weather.field({ ...what, lattice: round, variable: 'temperature_2m' })).every(Number.isFinite));
  const pacific = latticeFor(grid, { bounds: [170, -10, 200, 10], zoom: 5 }), p = await weather.field({ ...what, lattice: pacific, variable: 'temperature_2m' }); assert.ok(p.every(Number.isFinite));
}
// Several models as one: the finer where it has values, the other around it and where the finer fails.
{
  const from = [{ model: 'alps', run, time: run }, { model: 'world', run, time: run }], wide = { west: -6, south: 41, dLon: 1, dLat: 1, nx: 30, ny: 8 }, [t] = await weather.planes({ from, variable: 'temperature_2m', lattice: wide }); near(t[14], 30, .01, 'inside'); near(t[2], wave(41, -4, run), .1, 'outside'); near(t[9], wave(41, 3, run), .1, 'where the finer has none');
  const [p] = await weather.planes({ from, variable: 'pressure_msl', lattice: wide }); near(p[14], 1004.1, .06, 'only the other has it'); await assert.rejects(weather.planes({ from, variable: 'nothing', lattice: wide }), Missing); assert.equal((await weather.planes({ from, wind: '10m', lattice: wide })).length, 2);
}
// By place, over time.
{
  const s = await weather.series({ model: 'world', variable: 'temperature_2m', place: [46, 10], from: run, until: run + 50 * H }); assert.equal(s.length, 51); s.forEach(p => near(p.value, wave(46, 10, p.time), .06, `series at ${(p.time - run) / H} h`));
  const cells = await weather.cellsAt('world', [[46, 10], [46.1, 10.2], [-30, 20]]); assert.equal(cells.length, 2); assert.deepEqual((await weather.heightsAt('world', cells)).map(Math.round), [460, 0]); assert.deepEqual(await weather.series({ model: 'alps', variable: 'temperature_2m', place: [0, 0], from: run, until: run }).catch(e => e.status), 404);
}

// All forecasts of an ensemble together: the value of member m is m, and m mm every 6 hours.
{
  const six = [0, 6, 12, 18, 24, 30], many = Array.from({ length: 21 }, (_, m) => m), named = (name, of) => Object.fromEntries(many.map(m => [m ? `${name}_member${String(m).padStart(2, '0')}` : name, () => of(m)]));
  const made = fakeBucket({ all: { box: [30, 0, 50, 20], ny: 41, nx: 41, runs: [run], steps: six, scales: Object.fromEntries(Object.keys(named('pressure_msl', m => m)).map(n => [n, .1])), variables: { ...named('temperature_2m', m => m - 5), ...named('pressure_msl', m => 1e5 + 100 * m), ...named('wind_gusts_10m', m => m), ...named('precipitation', m => m / 4), alone: () => 1 } } });
  const weather = omWeather({ source: byteSource({ fetch: made.fetch }), fetch: made.fetch }), lattice = { west: 8, south: 40, dLon: .5, dLat: .5, nx: 4, ny: 3 }, of = async (variable, h = 0, l = lattice) => (await weather.field({ model: 'all', run, time: run + h * H, variable, lattice: l }))[5];
  for (const [name, wanted] of [['temperature_2m_members_median', 5], ['temperature_2m_members_low', -3], ['temperature_2m_members_high', 13], ['temperature_2m_members_spread', Math.sqrt(38.5)], ['temperature_2m_members_below_0', 100 * 5 / 21], ['temperature_2m_members_above_10', 100 * 5 / 21], ['pressure_msl_members_median', 1010], ['pressure_msl_members_spread', Math.sqrt(38.5)], ['wind_gusts_10m_members_above_50', 100 * 7 / 21], ['precipitation_members_above_10_24h', 100 * 10 / 21]]) near(await of(name), wanted, .05, name);
  near(await of('precipitation_members_above_10_24h', 6), 100 * 10 / 21, .01, 'from a later time'); await assert.rejects(of('precipitation_members_above_10_24h', 12), Missing, 'not 24 hours left'); await assert.rejects(of('alone_members_median'), Missing); assert.ok(Number.isNaN(await of('temperature_2m_members_median', 0, { ...lattice, west: 60 })));
  const names = Object.keys({ ...named('temperature_2m', m => m), ...named('precipitation', m => m) }); assert.ok(ofMembers(names, 6 * H).includes('precipitation_members_above_10_24h') && !ofMembers(names, H).some(n => /precipitation/.test(n)) && ofMembers(names, H).includes('temperature_2m_members_spread')); assert.deepEqual(ofMembers(['temperature_2m'], 6 * H), []);
}

// ---- Names and colours ----
assert.deepEqual([describe('wind_speed_10m').kind, describe('wind_u_component_850hPa').level, describe('temperature_2m_member07').member, describe('snow_depth').factor, describe('something_new_5m').title, describe('wind_speed_10m_spread').kind], ['wind', '850hPa', 7, 100, 'Something new', 'plain']);
assert.deepEqual(['ecmwf_ifs025', 'ncep_gfs013', 'meteofrance_arome_france0025', 'italia_meteo_arpae_icon_2i', 'ecmwf_ifs'].map(modelTitle), ['ECMWF IFS 0.25°', 'NOAA GFS 0.13°', 'Météo-France AROME France 0.025°', 'ItaliaMeteo–ARPAE ICON 2I', 'ECMWF IFS HRES']);
{
  const c = choices(['wind_u_component_10m', 'wind_v_component_10m', 'wind_speed_850hPa', 'temperature_500hPa', 'temperature_2m', 'temperature_2m_member01']); assert.deepEqual(c.map(g => g.title), ['Temperature', 'Wind']); assert.deepEqual(c[1].options.map(o => o.name), ['wind_speed_10m', 'wind_speed_850hPa']); assert.deepEqual(c[0].options.map(o => o.name), ['temperature_2m', 'temperature_2m_member01', 'temperature_500hPa']);
  for (const name of ['temperature_2m', 'precipitation', 'visibility', 'wave_direction']) { const s = shades(describe(name).scale); assert.equal(s.colors.length, 4 * SHADES); assert.ok(s.high > s.low); } const s = shades(autoScale(3, 3)); assert.ok(s.high > s.low);
}

// ---- Units that differ from model to model ----
{
  const list = a => Array.from(a, v => v === v ? v : null), f = (...v) => Float32Array.from(v);
  assert.deepEqual(list(righted('ecmwf_ifs', 'pressure_msl', f(NaN, 101300, 99200))), [null, 1013, 992]); assert.deepEqual(list(righted('ecmwf_ifs025', 'pressure_msl', f(1013, 992))), [1013, 992]);
  assert.deepEqual(list(righted('jma_gsm', 'geopotential_height_500hPa', f(560))), [5600]); assert.deepEqual(list(righted('ncep_gfs013', 'geopotential_height_500hPa', f(5600))), [5600]);
  assert.deepEqual(list(righted('x', 'freezing_level_height', f(-100000, 2500, 100000))), [null, 2500, null]); assert.deepEqual(list(righted('x', 'temperature_2m', f(1, 2))), [1, 2]);
  assert.deepEqual(list(righted('x', 'sea_surface_temperature_mean', f(NaN, 283.15))).map(v => v && Math.round(v)), [null, 10]); assert.deepEqual(list(righted('x', 'sea_surface_temperature_anomaly', f(-2))), [-2]);
}

// ---- Aer's maps of any model: sets that go together, scales ----
{
  for (const id of Object.keys(CHARTS)) {
    const maps = mapsOfChart(id), names = new Set(maps.map(m => m.variable)); assert.ok(maps.length <= 3 && maps.every(m => m.as.length && m.as.every(Boolean)), id);
    assert.ok(chartFits(id, names)); names.delete(maps[0].variable); assert.ok(!chartFits(id, names));
  }
  for (const theme of ['light', 'dark']) for (const name of ['temperature_2m', 'temperature_500hPa', 'precipitation', 'wind_speed_10m', 'wind_gusts_10m', 'pressure_msl', 'cloud_cover', 'snow_depth', 'visibility', 'cape', 'wave_height']) {
    const info = describe(name), scale = scaleFor(info, theme) ?? info.scale; assert.ok(scale, name); scale.stops.forEach((s, k) => assert.ok(!k || s[0] > scale.stops[k - 1][0], name));
    const marks = marksFor(info, scale); assert.ok(marks.length > 1, `${name}: ${marks}`); marks.forEach(([text, q], k) => assert.ok(text && q >= 0 && q <= 1 && (!k || q > marks[k - 1][1]), name));
  }
  // In the units chosen: the same places of the scale, other numbers.
  setUnits({ temperature: 'F', wind: 'kmh' }); const { to, from, unit } = shownIn('°C'); assert.equal(unit, '°F'); near(to(10), 50, 1e-6, 'in °F'); near(from(50), 10, 1e-6, 'and back'); setUnits({ temperature: 'C' });
  for (const c of Object.values(COMPOSITES)) assert.ok(c.models.length > 1);
  // ECMWF's weeks and what the members say together: a limit is a level, a difference of temperatures is no temperature.
  assert.deepEqual(['temperature_2m_anomaly_gt1', 'temperature_2m_anomaly_ltm2', 'precipitation_anomaly_gt10', 'temperature_2m_members_low', 'wind_gusts_10m_members_above_75'].map(n => { const d = describe(n); return [d.title, d.level, d.special]; }), [['Chance of warmer than usual', '> 1 °C', 'weeks'], ['Chance of colder than usual', '> 2 °C', 'weeks'], ['Chance of wetter than usual', '> 10 mm', 'weeks'], ['Temperature of all forecasts', '1 in 10 is lower', 'members'], ['Chance of strong gusts', '> 75 km/h', 'members']]);
  assert.equal(scaleFor(describe('temperature_2m_anomaly'), 'light'), null); assert.equal(scaleFor(describe('temperature_2m_mean'), 'light'), scaleFor(describe('temperature_2m'), 'light')); assert.equal(scaleFor(describe('wind_gusts_10m_members_above_50'), 'light'), null);
  setUnits({ temperature: 'F' }); near(shownIn('°C', false, true).to(10), 18, 1e-9, 'a difference in °F'); assert.ok(marksFor(describe('temperature_2m_anomaly'), describe('temperature_2m_anomaly').scale).some(([text, q]) => text === '0' && Math.abs(q - .5) < .01)); setUnits({ temperature: 'C' });
}
console.log('open data: ok');

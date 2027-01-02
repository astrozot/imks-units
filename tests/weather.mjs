// Forecast module (js/weather.js) with a fake network and Cache Storage:
// normalisation, caching and staleness, interpolation, and the atmosphere
// settings derived from the forecast. Run with: node tests/weather.mjs
import assert from 'node:assert/strict';
import { atmosphericState, aerosolGrowth, AEROSOL_DEPTH } from '../js/atmosphere.js';

const stores = new Map();
globalThis.caches = {
  open: async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async url => { const v = m.get(String(url)); return v ? new Response(v) : undefined; },
      put: async (url, response) => { m.delete(String(url)); m.set(String(url), await response.text()); },
      keys: async () => [...m.keys()].map(url => ({ url, toString: () => url })),
      delete: async request => m.delete(String(request.url ?? request)),
    };
  },
};
const T0 = Date.UTC(2026, 11, 8, 0) / 1000, HOURS = 48;
const hours = Array.from({ length: HOURS }, (_, i) => T0 + i * 3600);
const ramp = (a, b) => hours.map((_, i) => a + (b - a) * i / (HOURS - 1));
let calls = [], online = true;
globalThis.fetch = async url => {
  calls.push(String(url));
  if (!online) throw new TypeError('Failed to fetch');
  const u = new URL(url), lats = u.searchParams.get('latitude').split(',').map(Number), lons = u.searchParams.get('longitude').split(',').map(Number);
  const answer = list => Response.json(list.length === 1 ? list[0] : list);
  if (u.hostname === 'air-quality-api.open-meteo.com') return answer(lats.map(() => ({ elevation: 3000, hourly: { time: hours, aerosol_optical_depth: hours.map(() => 0.06), dust: hours.map(() => 0) } })));
  const heights = u.searchParams.get('elevation')?.split(',').map(Number);
  return answer(lats.map((lat, j) => {
    // Without an elevation, the terrain rises 1000 m per 0.1° north of 46°;
    // snow lies above 1500 m.
    const ground = heights ? heights[j] : Math.round(Math.max(0, (lat - 46) * 10000));
    const h = { time: hours };
    for (const name of u.searchParams.get('hourly').split(',')) h[name] = hours.map(() => 0);
    Object.assign(h, { temperature_2m: ramp(-5, 42), relative_humidity_2m: hours.map(() => 40), surface_pressure: hours.map(() => 800), weather_code: hours.map((_, i) => i % 2 ? 61 : 2), precipitation: hours.map((_, i) => i % 2), snow_depth: hours.map(() => ground > 1500 ? 0.2 : 0), freezing_level_height: hours.map(() => 1800) });
    return { latitude: lat, longitude: lons[j], elevation: ground, hourly: h };
  }));
};
const W = await import('../js/weather.js');
assert.equal(W.cloudCoverPercent(.999),99);
assert.equal(W.cloudCoverPercent(1),100);
assert.equal(W.cloudCoverPercent(.78),78);

// Download, normalised series, the elevation passed on.
const f = await W.loadForecast([45.8871, 10.8462], { elevation: 2004 });
assert.equal(f.stale, false);
assert.equal(calls.length, 2);
assert.match(calls[0], /latitude=45\.8900&longitude=10\.8500/);
assert.match(calls[0], /elevation=2004/);
assert.equal(f.time.length, HOURS);
assert.ok(new URL(calls[0]).searchParams.get('hourly').split(',').includes('rain'));
assert.ok(new URL(calls[0]).searchParams.get('hourly').split(',').includes('showers'));
assert.equal(f.rain.length, HOURS); assert.equal(f.showers.length, HOURS);
assert.equal(f.air.ground, 3000);
assert.equal(f.elevation, 2004);

// A nearby place at the same rounded elevation uses the cache.
await W.loadForecast([45.8868, 10.8459], { elevation: 2001 });
assert.equal(calls.length, 2);
// A different elevation is another forecast.
await W.loadForecast([45.8868, 10.8459], { elevation: 1500 });
assert.equal(calls.length, 4);

// Expired and offline: the cached one, stale; never seen and offline: an error.
const old = Date.now; Date.now = () => old() + 2 * 3600e3;
online = false;
const stale = await W.loadForecast([45.8871, 10.8462], { elevation: 2004 });
assert.equal(stale.stale, true);
assert.ok(stale.error);
await assert.rejects(W.loadForecast([46.5, 11.3], { elevation: 1000 }));
Date.now = old; online = true;

// Interpolation: temperature ramps one degree an hour; the code and the
// precipitation belong to the hour that contains the moment.
const at = W.forecastAt(f, (T0 + 3.5 * 3600) * 1000);
assert.equal(at.temperature, -1.5);
assert.equal(at.code, 2);
assert.equal(at.precipitation, 0);
assert.equal(W.forecastAt(f, (T0 + 3600) * 1000).code, 61);
assert.equal(W.forecastAt(f, (T0 - 60) * 1000), null);
assert.equal(W.forecastAt(f, (T0 + 50 * 3600) * 1000), null);

// Strips: hours from a moment on; with a step, precipitation is summed.
const strip = W.forecastHours(f, (T0 + 10 * 3600 + 120) * 1000, { hours: 6, step: 3 });
assert.deepEqual(strip.map(r => (r.time - T0) / 3600), [10, 13]);
assert.equal(strip[1].precipitation, 2);
assert.equal(W.forecastHours(f, T0 * 1000, { hours: 48 }).length, 48);

// Atmosphere: the setting reproduces CAMS's optical depth above the CAMS
// ground (capped at 1500 m) once atmosphere.js applies the humidity growth.
const air = W.atmosphereFromForecast(f, (T0 + 5 * 3600) * 1000);
assert.equal(air.temperature, 0);
assert.equal(air.pressure, 800);
assert.equal(air.humidity, 40);
const state = atmosphericState(air, 1500);
assert.ok(Math.abs(AEROSOL_DEPTH * state.aerosol - 0.06) < 1e-9);
assert.equal(aerosolGrowth(40), 1);
assert.equal(W.weatherKind(95).kind, 'thunder');
assert.equal(W.weatherKind(1234).kind, 'unknown');

// Only the newest places are kept.
for (let i = 0; i < 45; i++) await W.loadForecast([40 + i * 0.1, 10], {});
await new Promise(resolve => setTimeout(resolve, 20));
assert.ok(stores.get(W.WEATHER_CACHE).size <= 40);
// Grids: one request for many places; a saved area's grid answers offline
// for any point near it, brought to the point's elevation.
calls = [];
const area = [10.0, 46.0, 10.3, 46.3];
const pts = W.gridPoints(area);
assert.equal(pts.length, 20);   // 23 × 33 km at 8 km spacing: 4 × 5
const grid = await W.loadForecastGrid('area-test', area);
assert.equal(grid.forecasts.length, pts.length);
assert.equal(calls.length, 2);
assert.equal((await W.loadForecastGrid('area-test', area)).stale, false);
assert.equal(calls.length, 2);
online = false;
const near = await W.loadForecast([46.11, 10.12], { elevation: 2100, offline: true });
assert.ok(near.nearby && near.nearby.km < 5);
assert.equal(near.elevation, 2100);
const from = grid.forecasts.find(f => f.place[0] === near.nearby.place[0] && f.place[1] === near.nearby.place[1]);
assert.ok(Math.abs(near.temperature[0] - (from.temperature[0] - 0.0065 * (2100 - from.elevation))) < 1e-9);
assert.ok(near.pressure[0] < 800 === (2100 > from.elevation));
await assert.rejects(W.loadForecast([47.5, 12], { elevation: 100, offline: true }));
online = true;
await W.deleteForecastGrid('area-test');
await assert.rejects(W.loadForecastGrid('area-test', area, { offline: true }));

// Layer grids lie on a fixed lattice: grids around nearby centres share
// their places, so a new grid redraws nothing where they overlap.
{
  const a = W.latticeGrid([46.02, 10.51], { spacing: 10, half: 5 }), b = W.latticeGrid([46.13, 10.66], { spacing: 10, half: 5 });
  assert.equal(a.points.length, 121);
  const key = p => p.join(','), shared = b.points.filter(p => new Set(a.points.map(key)).has(key(p)));
  assert.ok(shared.length >= 80, `shared ${shared.length}`);
  assert.notEqual(a.key, b.key);
  assert.equal(W.latticeGrid([46.021, 10.512], { spacing: 10, half: 5 }).key, a.key, 'a small move keeps the grid');
  // West to east, then south to north, about 10 km apart.
  assert.ok(a.points[1][1] > a.points[0][1] && a.points[11][0] > a.points[0][0]);
  assert.ok(Math.abs((a.points[1][1] - a.points[0][1]) * 111.32 * Math.cos(46 * Math.PI / 180) - 10) < .3);
  // The storm grid: three days ahead only, no past day; the failure is thrown with its reason.
  calls = [];
  const storm = await W.stormGrid([46.02, 10.51]);
  assert.equal(storm.forecasts.length, 121);
  assert.ok(storm.centre && Math.abs(storm.centre[0] - 46.02) < .05);
  const q = new URL(calls[0]).searchParams;
  assert.equal(q.get('past_days'), '0'); assert.equal(q.get('forecast_days'), '4');
  online = false;
  await assert.rejects(W.windGrid([30, 30]), /Could not reach Open-Meteo/);
  online = true;
}

// Snow line: places 0–3000 m, snowy above 1500 m.
const snowGrid = await W.loadForecastGrid('pano-x', [10, 46, 10.3, 46.3], { kind: 'snow', spacing: 5 });
assert.ok(!('temperature' in snowGrid.forecasts[0]) || !snowGrid.forecasts[0].temperature.length);
const line = W.snowLineFrom(snowGrid.forecasts, (T0 + 3600) * 1000);
assert.ok(line.line > 1300 && line.line < 1800, JSON.stringify(line));
assert.equal(line.width, 120);
assert.ok(line.snowy > 0 && line.snowy < line.samples);
// No snowy place: above the highest place and the freezing level; all snowy: below the lowest.
const bare = snowGrid.forecasts.map(f => ({ ...f, snowDepth: f.snowDepth.map(() => 0) }));
const top = Math.max(...bare.map(f => f.elevation));
assert.equal(W.snowLineFrom(bare, (T0 + 3600) * 1000).line, Math.round(Math.max(top, 1800) + 300));
const white = snowGrid.forecasts.map(f => ({ ...f, snowDepth: f.snowDepth.map(() => 1) }));
assert.equal(W.snowLineFrom(white, (T0 + 3600) * 1000).line, Math.min(...white.map(f => f.elevation)) - 200);
assert.equal(W.snowLineFrom(snowGrid.forecasts.slice(0, 3), (T0 + 3600) * 1000), null);
assert.equal(W.snowLineFrom(snowGrid.forecasts, (T0 - 7200) * 1000), null);
// Cloud layers from a profile: runs of cloudy levels, split low/middle/high,
// kinds by rules; the point forecast's three covers without a profile.
const levels = [[1000, 100], [950, 500], [925, 750], [900, 1000], [850, 1500], [800, 2000], [700, 3000], [600, 4200], [500, 5600], [400, 7200], [300, 9200], [250, 10400], [200, 11800]];
const profile = { elevation: 100, time: [T0], cape: [0], precipitation: [0], convectiveBase: [0], convectiveTop: [0] };
const cc = { 900: 90, 850: 95, 700: 0, 600: 60, 500: 30, 400: 0, 300: 40, 250: 40 };
for (const [l, z] of levels) { profile[`z${l}`] = [z]; profile[`cc${l}`] = [cc[l] ?? 0]; }
for (const l of [850, 700, 500, 300]) { profile[`ws${l}`] = [10]; profile[`wd${l}`] = [270]; }
let ls = W.cloudLayersAt(profile, null, T0 * 1000, 100);
assert.deepEqual(ls.map(l => l.kind), ['stratus', 'altocumulus', 'cirrus']);
assert.ok(ls[0].base > 750 && ls[0].base < 1000 && ls[0].top <= 2500 && ls[0].cover === .95);
assert.ok(Math.abs(ls[0].wind[0] - 10) < 1e-9 && Math.abs(ls[0].wind[1]) < 1e-9);   // from the west: toward the east
assert.equal(ls[2].level, 300);
// Unstable air with deep convection: cumulonimbus.
Object.assign(profile, { cape: [1500], convectiveBase: [1200], convectiveTop: [9000] });
profile.cc850 = [40]; profile.cc900 = [40];
assert.equal(W.cloudLayersAt(profile, null, T0 * 1000, 100)[0].kind, 'cumulonimbus');
// The levels' humidity-diagnosed cover under steady snow is far below the
// model's own (Madonna di Campiglio, 18 Dec 2026 16 UTC: 45 % at most per
// level, model low 53 % / middle 42 %, 0.8 mm): layers take the model's
// cover per band and leave at most 5 % of the sky clear while it snows.
const snowing = { elevation: 1611, time: [T0], cape: [0], precipitation: [.8], convectiveBase: [0], convectiveTop: [0], cloudLow: [53], cloudMid: [42], cloudHigh: [0] };
for (const [l, z, c] of [[1000, 93, 20], [975, 303, 27], [950, 517, 32], [925, 736, 36], [900, 960, 39], [850, 1423, 45], [800, 1910, 37], [700, 2962, 33], [600, 4149, 16], [500, 5508, 5], [400, 7101, 0], [300, 9037, 0], [250, 10217, 0], [200, 11630, 0]]) { snowing[`z${l}`] = [z]; snowing[`cc${l}`] = [c]; }
for (const l of [850, 700, 500, 300]) { snowing[`ws${l}`] = [5]; snowing[`wd${l}`] = [200]; }
const clearSky = layers => layers.reduce((a, l) => a * (1 - l.cover), 1);
ls = W.cloudLayersAt({ ...snowing, precipitation: [0], cloudLow: undefined, cloudMid: undefined, cloudHigh: undefined }, null, T0 * 1000, 1550);
assert.ok(clearSky(ls) > .4, JSON.stringify(ls));                          // the levels alone: much blue sky
ls = W.cloudLayersAt(snowing, null, T0 * 1000, 1550);
assert.ok(Math.abs(clearSky(ls) - .05) < 1e-3, JSON.stringify(ls));
assert.equal(ls[0].kind, 'nimbostratus');
// Dry: each band's combined cover is the model's, a band the levels miss
// gets a layer at typical heights, and one the model calls clear goes.
const dry = { ...snowing, precipitation: [0], cloudLow: [53], cloudMid: [42], cloudHigh: [30] };
dry.cc300 = [80];
ls = W.cloudLayersAt(dry, null, T0 * 1000, 1550);
assert.deepEqual(ls.map(l => Math.round(l.cover * 100)), [53, 42, 30], JSON.stringify(ls));
ls = W.cloudLayersAt({ ...dry, cc300: [0] }, null, T0 * 1000, 1550);
assert.ok(ls[2].base === 8000 && Math.abs(ls[2].cover - .3) < 1e-9);
ls = W.cloudLayersAt({ ...dry, cloudHigh: [0] }, null, T0 * 1000, 1550);
assert.equal(ls.length, 2);
// Without a profile: the point forecast's covers at typical heights.
const point = { time: [T0], cloudLow: [90], cloudMid: [0], cloudHigh: [50], precipitation: [2] };
ls = W.cloudLayersAt(null, point, T0 * 1000, 300);
assert.deepEqual(ls.map(l => l.kind), ['nimbostratus', 'cirrus']);
assert.equal(W.cloudLayersAt(null, point, (T0 + 7200) * 1000, 300), null);
// Between hours: layers interpolated by group; a layer present at one hour
// only fades its cover.
const two = { elevation: 100, time: [T0, T0 + 3600], cape: [0, 0], precipitation: [0, 0], convectiveBase: [0, 0], convectiveTop: [0, 0] };
for (const [l, z] of levels) { two[`z${l}`] = [z, z]; two[`cc${l}`] = [0, 0]; }
for (const l of [850, 700, 500, 300]) { two[`ws${l}`] = [10, 10]; two[`wd${l}`] = [270, 270]; }
two.cc900 = [60, 20]; two.cc300 = [0, 50];
const half = W.cloudLayersSmooth(two, null, (T0 + 1800) * 1000, 100);
assert.equal(half.length, 2);
assert.ok(Math.abs(half[0].cover - .4) < 1e-9, JSON.stringify(half));      // 60 % → 20 %
assert.ok(Math.abs(half[1].cover - .25) < 1e-9);                           // 0 → 50 %: fading in
assert.deepEqual(W.cloudLayersSmooth(two, null, T0 * 1000, 100).map(l => l.cover), [.6]);
// The cover grid at a moment: values per place and the box around the eye.
const coverGridT = { bounds: [10, 45, 11, 46], forecasts: Array.from({ length: 4 }, (_, k) => ({ time: [T0], cloudLow: [k * 20], cloudMid: [50], cloudHigh: [100] })) };
const cov = W.coverAt(coverGridT, T0 * 1000, [45.5, 10.5]);
assert.equal(cov.n, 2); assert.deepEqual([...cov.values.slice(0, 3)].map(v => +v.toFixed(2)), [0, .5, 1]);
assert.ok(cov.box[0] < 0 && cov.box[2] > 0 && cov.box[1] < 0 && cov.box[3] > 0);
assert.equal(W.coverAt(coverGridT, (T0 + 7200) * 1000, [45.5, 10.5]), null);

// Drift: 10 m/s from the west for an hour.
const drifting = { time: [T0, T0 + 3600, T0 + 7200], ws850: [10, 10, 10], wd850: [270, 270, 270] };
assert.ok(Math.abs(W.cloudDrift(drifting, (T0 + 3600) * 1000)[850][0] - 36000) < 1e-6);

// Cloud cover thresholds and light (cloudlayer.js, without WebGL).
const C = await import('../js/cloudlayer.js');
for (const kind of ['cumulus', 'stratus', 'cirrus']) assert.ok(C.coverThreshold(.2, kind) > C.coverThreshold(.5, kind) && C.coverThreshold(.5, kind) > C.coverThreshold(.8, kind), kind);
assert.ok(Math.abs(C.coverThreshold(.5, 'stratus')) < .02);   // gradient noise: centred on 0
assert.equal(C.coverThreshold(0, 'cumulus'), 9); assert.equal(C.coverThreshold(1, 'cumulus'), -9);
const { physicalSky } = await import('../js/scattering.js');
const noon = physicalSky(null, 100, { alt: 40, vector: [0, -0.77, 0.64], flux: 1 }, null);
const overcast = C.cloudLight([{ kind: 'nimbostratus', base: 800, top: 3000, cover: 1 }], noon), thin = C.cloudLight([{ kind: 'cirrus', base: 8000, top: 9000, cover: .5 }], noon);
assert.ok(overcast.direct < 1e-6 && overcast.diffuse < 2, JSON.stringify(overcast));
assert.ok(thin.direct > .6 && thin.direct < 1 && thin.diffuse > 1, JSON.stringify(thin));
// Cloud kinds from the air: a thin deck under an inversion at 4 km is
// altocumulus even when overcast; a deep stable one altostratus; ice at any
// height the cirrus family; fog touching the ground stratus; a low deck under
// an inversion stratocumulus; an unstable broken low layer cumulus.
const airIn = (lapse, cap, mean, top = mean) => ({ lapse, cap, mean, top });
assert.equal(W.cloudKind(1, { base: 3700, top: 4500, cover: .95, air: airIn(5, -1, -14) }), 'altocumulus');
assert.equal(W.cloudKind(1, { base: 3000, top: 5800, cover: .95, air: airIn(3, 5, -15) }), 'altostratus');
assert.equal(W.cloudKind(1, { base: 5000, top: 5900, cover: .5, air: airIn(7, 6, -32) }), 'cirrus');
assert.equal(W.cloudKind(0, { base: 50, top: 600, cover: 1, air: airIn(-3, 1, 4) }, { ground: 100 }), 'stratus');
assert.equal(W.cloudKind(0, { base: 900, top: 1500, cover: 1, air: airIn(5, -2, 2) }, { ground: 100 }), 'stratocumulus');
assert.equal(W.cloudKind(0, { base: 1200, top: 2200, cover: .4, air: airIn(8, 6, 8) }, { ground: 100 }), 'cumulus');
assert.equal(W.cloudKind(1, { base: 3700, top: 4500, cover: .95, air: null }), 'altostratus');
// The air under clouds: an overcast deck takes the direct light from the air
// below it (not above), and the low sky toward the Sun darkens under it.
const { shadeAt, skyRadiance } = await import('../js/scattering.js');
const shade = C.cloudShade([{ kind: 'altostratus', base: 3000, top: 4000, cover: 1 }], noon);
assert.equal(shade.length, 1); assert.ok(shade[0].direct < .01, JSON.stringify(shade));
assert.deepEqual(shadeAt(shade, 5000), [1, 1]); assert.ok(shadeAt(shade, 1000)[0] < .01 && Math.abs(shadeAt(shade, 3500)[0] - (1 + shade[0].direct) / 2) < 1e-9);
// (With a low Sun the glow toward it goes; at noon the air under an overcast
// is lit by the bright cloud base instead and the horizon stays bright.)
const low = physicalSky(null, 100, { alt: 10, vector: [0, -1, 0], flux: 1 }, null), lowShade = C.cloudShade([{ kind: 'altostratus', base: 3000, top: 4000, cover: 1 }], low);
const toward = [0, -0.9962, 0.0872], clearY = skyRadiance(low, toward)[1], shadedY = skyRadiance(low, toward, Infinity, lowShade)[1];
assert.ok(shadedY < clearY * .4, `${shadedY} ${clearY}`);
// Twilight stays visible: 6° below the horizon the sky toward the Sun is
// still bright on screen (display, not black).
const { displayRadiance } = await import('../js/scattering.js');
const dusk = physicalSky(null, 100, { alt: -6, vector: [0, -1, 0], flux: 1 }, null);
assert.ok(displayRadiance(skyRadiance(dusk, [0, -0.9986, 0.0523]), dusk.exposure)[0] > .7);
// Single models: their median at each hour, and one model's values where it has them.
const base = { time: [1, 2, 3], temperature: [10, 10, 10], code: [1, 2, 3], wind: [5, 5, 5] }, some = { time: [2, 1], models: { a: { temperature: [8, 4] }, b: { temperature: [6, 6] }, c: { temperature: [null, 11] } } };
assert.equal(W.median([11, 4, 6]), 6); assert.equal(W.median([8, 6]), 7);
const mid = W.withMedian(base, some);
assert.deepEqual(mid.temperature, [6, 7, 10], 'aligned by time; its own without two models'); assert.deepEqual(mid.models, [{ a: 4, b: 6, c: 11 }, { a: 8, b: 6 }, {}]);
const one = W.withModel(mid, { time: [1, 2], temperature: [0, null], code: [], wind: [7, 8] });
assert.deepEqual([one.temperature, one.code, one.wind], [[0, 7, 10], [1, 2, 3], [7, 8, 5]], 'zero is a value, null is not'); assert.equal(one.models, mid.models);
assert.deepEqual([mid.code, mid.wind], [base.code, base.wind], 'what the models do not have stays');
// Rifugio Trivena, 2 January 2027 at 14: the only wet model of four is also the only one above zero.
{
  const own = { time: [1], temperature: [.5], precipitation: [.1], rain: [.1], showers: [0], snowfall: [0], code: [61], cloud: [100], wind: [5], gusts: [9], windDirection: [350], apparent: [-3] };
  const m = (temperature, precipitation, code, wind, windDirection) => ({ temperature: [temperature], precipitation: [precipitation], rain: [precipitation], snowfall: [0], code: [code], cloud: [100], wind: [wind], windDirection: [windDirection] });
  const f = W.withMedian(own, { time: [1], models: { eu: m(.5, .1, 61, 4, 350), ch2: m(-2.3, 0, 3, 6, 10), ifs: m(-3.8, 0, 3, 8, 350), gfs: m(-1.2, 0, 3, 10, 10) } });
  assert.deepEqual([f.temperature[0], f.precipitation[0], f.rain[0], f.code[0], f.wind[0]], [-1.75, 0, 0, 3, 7]);
  assert.deepEqual([f.winds[0], f.blows[0]], [{ eu: 4, ch2: 6, ifs: 8, gfs: 10 }, {}]); assert.ok(f.windDirection[0] < 5, 'across north');
  assert.ok(Math.abs(f.apparent[0] + 5.25) < 1e-9); assert.deepEqual(own.code, [61], 'the forecast given is not changed');
}
// Code, kind and amount agree with each other and with the temperature.
{
  const row = (precipitation, code, snowfall = 0) => ({ precipitation, code, snowfall }), of = (rows, T, cloud) => W.weatherOf(rows, T, cloud);
  assert.deepEqual(of([row(1, 61), row(2, 61)], -1), { precipitation: 1.5, rain: 0, showers: 0, snowfall: 1.5 * .7, code: 73 }, 'no rain below zero');
  assert.equal(of([row(1, 66), row(1, 67)], -1).code, 66, 'but freezing rain'); assert.equal(of([row(1, 66), row(1, 67)], -1).snowfall, 0);
  assert.equal(of([row(1, 73, .7), row(1, 73, .7), row(1, 61)], 1).code, 73); assert.equal(of([row(1, 73, .7), row(1, 61), row(1, 61)], 1).code, 61);
  assert.equal(of([row(1, 73, .7), row(1, 73, .7)], 5).code, 61); assert.equal(of([{ precipitation: 1 }], 1).snowfall, .35, 'without codes, by the temperature');
  assert.equal(of([row(3, 81), row(3, 80), row(3, 63)], 9).code, 81); assert.equal(of([row(.2, 51), row(.2, 51)], 9).code, 51);
  assert.deepEqual([5, 30, 60, 90].map(c => of([row(0, 3), row(0, 3)], 9, c).code), [0, 1, 2, 3]); assert.equal(of([row(0, 45), row(0, 3)], 9, 90).code, 45);
  assert.equal(of([row(0, 3), row(0, 3), row(2, 95)], 20, 90).code, 95); assert.equal(of([row(0, 3), row(0, 3), row(0, 3), row(2, 95)], 20, 90).code, 3);
  // A shower at another hour in each model is still in the day's total.
  assert.deepEqual(W.totalOf([{ a: 3, b: 0, c: 0 }, { a: 0, b: 2, c: 0 }, { a: 0, b: 0, c: 4 }]), { median: 3, totals: { a: 3, b: 2, c: 4 }, count: 3 });
  assert.equal(W.totalOf([{ a: 1, b: 1 }, { a: 1 }]), null, 'only models with all the hours'); assert.equal(W.totalOf([undefined]), null);
  // An ensemble's day: 20 forecasts, six of them with 2 mm, each at another hour or two.
  { const rows = [0, 1, 2].map(h => Array.from({ length: 20 }, (_, m) => m < 6 && m % 3 === h ? 2 : 0)), e = W.ensembleTotal(rows);
    assert.deepEqual(e, { median: 0, interval: [0, 0, 2, 2], count: 20, chance: 30 }); assert.equal(W.ensembleTotal([rows[0], undefined]), null); assert.equal(W.ensembleTotal([rows[0], rows[1].with(3, null)]), null); assert.equal(W.ensembleTotal([]), null); }
  // AROME HD has amounts and no codes.
  const g = W.withModel({ time: [1], temperature: [4], precipitation: [2], rain: [2], showers: [0], snowfall: [0], code: [61], cloud: [100] }, { time: [1], temperature: [4], precipitation: [0], cloudLow: [0], cloudMid: [30], cloudHigh: [0] });
  assert.deepEqual([g.code[0], g.rain[0], g.precipitation[0]], [1, 0, 0]);
  const p = W.profileWithForecast({ time: [1, 2], cloudLow: [9, 9], cloudMid: [9, 9], cloudHigh: [9, 9], precipitation: [0, 0], z850: [1, 2] }, { time: [2], cloudLow: [50], precipitation: [1] });
  assert.deepEqual([p.cloudLow, p.cloudMid, p.precipitation, p.z850], [[9, 50], [9, 9], [0, 1], [1, 2]]);
}
{
  const real = globalThis.fetch, asked = [];
  globalThis.fetch = async url => { asked.push(new URL(url).searchParams.get('models')); return Response.json({ hourly: { time: hours, temperature_2m: hours.map(() => 3), temperature_2m_icon_d2: hours.map(() => 9), temperature_2m_icon_eu: hours.map(() => null) } }); };
  assert.deepEqual(Object.keys((await W.loadModels([1, 2])).models), ['icon_d2'], 'only models that cover the place');
  assert.equal((await W.loadModelForecast([1, 2], 'icon_d2')).temperature[0], 3);
  await W.loadModels([1, 2]); await W.loadModelForecast([1, 2], 'icon_d2');
  assert.deepEqual(asked, [W.PLACE_MODELS.map(m => m.id).join(','), 'icon_d2'], 'each kept for an hour');
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  assert.equal((await W.loadModelForecast([1, 2], 'icon_d2', { maxAge: 0 })).stale, true); await assert.rejects(W.loadModelForecast([1, 2], 'icon_eu'));
  await assert.rejects(W.loadForecast([1, 2]), 'a single model never stands in for the forecast');
  globalThis.fetch = real;
}
// A place's median: all at its elevation; the best model's own without the others.
{
  const real = globalThis.fetch, asked = [], n = hours.length; let fail = false;
  globalThis.fetch = async url => {
    const u = new URL(url), q = u.searchParams; if (u.hostname.startsWith('air')) return Response.json({});
    asked.push([q.get('models') === 'best_match' ? 'best' : 'models', q.get('elevation')]);
    if (q.get('models') === 'best_match') return Response.json({ elevation: 2100, hourly: { time: hours, temperature_2m: Array(n).fill(9), apparent_temperature: Array(n).fill(7), precipitation: Array(n).fill(0), weather_code: Array(n).fill(0), cloud_cover: Array(n).fill(0), wind_speed_10m: Array(n).fill(5), wind_gusts_10m: Array(n).fill(9), relative_humidity_2m: Array(n).fill(50) } });
    if (fail) throw new TypeError('no answer');
    return Response.json({ hourly: { time: hours, ...Object.fromEntries([['icon_d2', 1, 0], ['icon_eu', 3, 1], ['ecmwf_ifs', 4, 2]].flatMap(([id, T, at]) => [[`temperature_2m_${id}`, Array(n).fill(T)], [`precipitation_${id}`, hours.map((_, i) => i === at ? 3 : 0)]])) } });
  };
  const f = await W.loadMedianForecast([44.1, 7.1], { elevation: 2100 });
  assert.deepEqual(asked.sort(), [['best', '2100'], ['models', '2100']]);
  assert.deepEqual([f.count, f.temperature[0], f.apparent[0], f.humidity[0], f.elevation], [3, 3, 1, 50, 2100]);
  assert.equal(f.precipitation[0] + f.precipitation[1] + f.precipitation[2], 0); assert.equal(W.totalOf(f.amounts.slice(0, 3)).median, 3, 'a shower at another hour in each');
  await W.loadModels([44.1, 7.1], { elevation: 1200 }); await W.loadModels([44.1, 7.1]);
  assert.deepEqual(asked.slice(2), [['models', '1200'], ['models', null]], 'kept apart by elevation');
  fail = true; const own = await W.loadMedianForecast([44.2, 7.2], { elevation: 2100 });
  assert.deepEqual([own.count, own.temperature[0], own.stale], [undefined, 9, false]);
  globalThis.fetch = real;
}
// The temperature corrected for the terrain.
{
  const { terrainTemperature, terrainAdjuster, groundAround, inAlps } = await import('../js/terraintemperature.js'), { CORE, TABLES, LATE } = await import('../js/terraintemperaturedata.js');
  for (const [more, table] of Object.entries(TABLES)) assert.ok(table.length === 8 && table.every(row => row.length === 4 * (4 + CORE.length + more.split(',').filter(Boolean).length) && row.every(Number.isFinite)), more);
  assert.equal(Object.keys(TABLES).length, 8); assert.ok([...CORE, ...Object.keys(TABLES).join().split(',').filter(Boolean)].every(id => W.PLACE_MODELS.some(m => m.id === id)));
  assert.deepEqual([[46.95, 7.45], [47.27, 11.39], [47.5, 13.6], [45.9, 6.87], [45.45, 9.2], [48.85, 2.35], [40, -105]].map(p => inAlps(...p)), [1, 1, 1, 1, 0, 0, 0]);
  const near = inAlps(47.82, 12.9); assert.ok(near > 0 && near < 1, 'fading out');
  // A cone 1000 m high on a plain at 500 m, across four tiles.
  const n = 2 ** 9, corner = [Math.atan(Math.sinh(Math.PI * (1 - 2 * 180 / n))) * 180 / Math.PI, 270 / n * 360 - 180], metres = 40075017 / n / 512 * Math.cos(corner[0] * Math.PI / 180), asked = [];
  const tile = async (x, y, z) => { asked.push(`${z}/${x}/${y}`); const data = new Uint8ClampedArray(512 * 512 * 4); for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) { const d = Math.hypot((x - 270) * 512 + i, (y - 180) * 512 + j) * metres, h = 32768 + 500 + Math.max(0, 1000 - d / 2), k = (j * 512 + i) * 4; data[k] = h >> 8; data[k + 1] = h & 255; } return { size: 512, data }; };
  const ground = await groundAround(corner, tile);
  assert.equal(new Set(asked).size, 4); assert.equal(asked.length, 4); assert.ok(Math.abs(ground.near - 1000) < 15 && Math.abs(ground.far - 553.3) < 5, JSON.stringify(ground));
  const all = Object.fromEntries(W.PLACE_MODELS.map(m => [m.id, 2])), wind = Object.fromEntries(W.PLACE_MODELS.map(m => [m.id, 10])), night = Date.UTC(2027, 0, 5, 3) / 1000;
  const top = terrainTemperature({ elevation: 3000, ground: { near: 2700, far: 2200 } }), floor = terrainTemperature({ elevation: 500, ground: { near: 520, far: 1100 } });
  assert.ok(top(night, all, wind) > 2 && floor(night, all, wind) < 2, 'summits warmer than the models, valley floors colder at night');
  assert.equal(top(night, { ...all, meteoswiss_icon_ch1: 30 }, { ...wind, meteofrance_arome_france_hd: 90 }), top(night, all, wind), 'what it was not fitted on counts for nothing');
  const without = { ...all }; delete without.meteofrance_arome_france_hd; delete without.icon_d2; assert.ok(Number.isFinite(top(night, without, wind)));
  delete without.ecmwf_ifs; assert.equal(top(night, without, wind), null); assert.equal(top(night, all, {}), null);
  // The later days: IFS and GFS alone, also beside one of the two that end; not without one of them, nor in place of finer models.
  const two = { ecmwf_ifs: 2, gfs_seamless: 2 }; assert.ok(LATE.table.length === 8 && LATE.table.every(row => row.length === 4 * (4 + LATE.ids.length) && row.every(Number.isFinite)));
  assert.ok(top(night, two, wind) > 2 && floor(night, two, wind) < 2.5); assert.equal(top(night, { ...two, icon_eu: 9 }, wind), top(night, two, wind));
  assert.equal(top(night, { ecmwf_ifs: 2 }, wind), null); assert.equal(top(night, { ...two, icon_d2: 2 }, wind), null);
  assert.ok(Math.abs(top(night, { ...all, icon_eu: 60 }, wind) - 2) <= 6, 'never more than 6 °C');
  // In the forecast: all of it for 7 days, none after the eighth; the kind of precipitation goes with it.
  const day = 86400, start = night, time = [0, 1, 6.9, 7.5, 8, 9].map(d => start + d * day), flat = v => time.map(() => v), rows = v => ({ temperature: flat(v), precipitation: flat(1), code: flat(61), snowfall: flat(0), cloud: flat(100), wind: flat(10), windDirection: flat(0) });
  const adjust = (await terrainAdjuster([46.5, 8], { elevation: 3000, tile: async () => ({ size: 512, data: new Uint8ClampedArray(512 * 512 * 4).fill(0).map((_, i) => i % 4 === 0 ? 136 : i % 4 === 1 ? 152 : 0) }) }))(3000, start * 1000);
  const own = { time, ...rows(0), showers: flat(0), rain: flat(1), apparent: flat(-4), freezingLevel: flat(1000) }, f = W.withMedian(own, { time, models: Object.fromEntries(W.PLACE_MODELS.map(m => [m.id, rows(0)])) }, adjust);
  const [a, b, c, half, none, later] = f.adjusted; assert.ok(a > 0 && b > 0 && c > 0 && half > 0 && Math.abs(half) < Math.abs(c) && none === 0 && later === 0, f.adjusted.join());
  f.temperature.forEach((v, i) => assert.ok(Math.abs(v - f.adjusted[i]) < 1e-9 && Math.abs(f.apparent[i] + 4 - v) < 1e-9)); assert.equal(f.models[0].icon_eu, 0, 'the models stay their own');
  assert.equal(W.withMedian(own, { time, models: { a: rows(0), b: rows(0) } }).adjusted, undefined);
  assert.equal(await terrainAdjuster([45.45, 9.2], { tile: () => assert.fail('no terrain outside the Alps') }), null);
  const warn = console.warn; console.warn = () => {}; assert.equal(await terrainAdjuster([46.6, 8.1], { tile: async () => { throw new Error('404'); } }), null, 'without terrain, not corrected'); console.warn = warn;
}
console.log('weather: ok');

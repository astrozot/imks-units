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

// Download, normalised series, the elevation passed on.
const f = await W.loadForecast([45.8871, 10.8462], { elevation: 2004 });
assert.equal(f.stale, false);
assert.equal(calls.length, 2);
assert.match(calls[0], /latitude=45\.8900&longitude=10\.8500/);
assert.match(calls[0], /elevation=2004/);
assert.equal(f.time.length, HOURS);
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
console.log('weather: ok');

// Weather along a route (terra/route-weather.js) with synthetic forecasts:
// points picked along the route, arrival times, hazards, grouped warnings,
// darkness, and the best start. Run with: node tests/terra-route-weather.mjs
import assert from 'node:assert/strict';
import { routePoints, hazardsOf, evaluateRoute, routeSummary, bestStart, startScore, goodness, dayOverview } from '../terra/route-weather.js';

// A 12 km route at Riva over 4 hours, climbing to 2000 m at 6 km.
const samples = Array.from({ length: 121 }, (_, i) => ({ at: i * 100, t: i * 120, lat: 45.88 + i * 1e-4, lon: 10.84, ele: 100 + 1900 * (1 - Math.abs(i - 60) / 60) }));
const points = routePoints(samples);
assert.ok(points.length >= 8 && points.length <= 25, `points ${points.length}`);
assert.equal(points[0].at, 0); assert.equal(points.at(-1).at, 12000);
assert.ok(points.some(p => p.ele === 2000), 'the highest point is included');

// Forecasts: hourly from today 00:00 UTC for 3 days; showers with storms from
// 14:00 local on day 0, dry and calm on day 1.
const day0 = new Date(); day0.setHours(0, 0, 0, 0);
const t0 = Math.floor(+day0 / 1000) - 86400, hours = Array.from({ length: 24 * 5 }, (_, i) => t0 + i * 3600);
const forecast = (ele) => {
  const f = { time: hours, elevation: ele, fetched: Date.now() };
  const local = t => new Date(t * 1000), stormy = t => local(t).getDate() === day0.getDate() && local(t).getHours() >= 14;
  f.temperature = hours.map(() => 12 - ele / 200); f.humidity = hours.map(() => 60); f.pressure = hours.map(() => 900);
  f.precipitation = hours.map(t => stormy(t) ? 3 : 0); f.precipitationProbability = hours.map(t => stormy(t) ? 80 : 0);
  f.code = hours.map(t => stormy(t) ? 95 : 1); f.cape = hours.map(t => stormy(t) ? 1200 : 0);
  f.wind = hours.map(() => 10); f.gusts = hours.map(() => 20); f.windDirection = hours.map(() => 270);
  f.freezingLevel = hours.map(() => 3000); f.visibility = hours.map(() => 30000); f.day = hours.map(() => 1);
  for (const k of ['cloud', 'cloudLow', 'cloudMid', 'cloudHigh', 'snowDepth']) f[k] = hours.map(() => 0);
  return f;
};
const forecasts = points.map(p => forecast(p.ele));

// Hazards of single conditions.
assert.deepEqual(hazardsOf({ code: 95, precipitation: 3, temperature: 10, gusts: 20 }).map(([k]) => k), ['thunder', 'rain']);
assert.deepEqual(hazardsOf({ code: 1, precipitation: 0, temperature: 10, gusts: 65 }).map(([k]) => k), ['wind']);
assert.deepEqual(hazardsOf({ code: 1, precipitation: 0, temperature: 10, gusts: 35 }, { mode: 'bike' }).map(([k]) => k), ['wind']);
assert.deepEqual(hazardsOf({ code: 73, precipitation: 1, temperature: -2, gusts: 10 }).map(([k]) => k), ['snow']);
assert.deepEqual(hazardsOf({ code: 1, precipitation: 0, temperature: 10, gusts: 10 }, { sunAlt: -10 }).map(([k]) => k), ['dark']);
// Heat and cold as they feel: apparent temperature; on a bike, the riding wind.
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: 29, apparent: 33, gusts: 10 }), [['heat', 1]]);
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: 33, apparent: 37, gusts: 10 }), [['heat', 2]]);
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: 33, apparent: 37, gusts: 10 }, { mode: 'car' }), [], 'no heat for cars');
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: -6, apparent: -9, wind: 10, gusts: 15 }), []);
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: -6, apparent: -9, wind: 10, gusts: 15 }, { mode: 'bike' }), [['cold', 1]], 'riding wind chill');
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: -18, apparent: -29, gusts: 30 }), [['cold', 3]]);
// UV: very high from 8, from 6 on snow; air: poor from index 60.
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: 15, gusts: 10, uv: 8.2 }), [['uv', 1]]);
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: 0, gusts: 10, uv: 6, snowDepth: .4 }), [['uv', 1]]);
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: 15, gusts: 10, uv: 6 }), []);
assert.deepEqual(hazardsOf({ code: 0, precipitation: 0, temperature: 15, gusts: 10, aqi: 72, pm25: 40, aqiPm25: 72, o3: 60, aqiO3: 20 }), [['air', 1]]);
{
  // Warnings name the feels-like temperature and the pollutant.
  const hot = points.map(p => { const f = forecast(p.ele); f.temperature = f.time.map(() => 33); f.apparent = f.time.map(() => 38); f.air = { time: f.time, aqi: f.time.map(() => 85), pm10: f.time.map(() => 120), aqiPm10: f.time.map(() => 85) }; return f; });
  const r = evaluateRoute(points, hot, +day0 + 36 * 3600e3);
  assert.match(r.warnings.find(w => w.key === 'heat').text, /feels like 38 °C \(air 33 °C\)/);
  assert.match(r.warnings.find(w => w.key === 'air').text, /very poor \(index 85, PM10\)/);
  // An extra score (avalanches) is added to each start's.
  assert.equal(evaluateRoute(points, hot, +day0 + 36 * 3600e3, { extra: () => 4 }).score, r.score + 4);
}

// A start at 12:00 today walks into the storms of the hour 13–14 (Open-Meteo
// gives each hour's weather at its end), from 13:30 (km 4.5).
const noon = new Date(day0); noon.setHours(12);
const stormy = evaluateRoute(points, forecasts, +noon);
assert.equal(stormy.warnings[0].key, 'thunder');
assert.match(stormy.warnings[0].text, /^Thunderstorms possible from 13:30 /);
assert.match(routeSummary(stormy), /Thunderstorms/);
// Arrival times follow the samples' times.
assert.equal(stormy.rows.at(-1).time, +noon + 4 * 3600e3);
// At 7:00 tomorrow: dry (unless dark in a winter morning: then dark only at the start).
const tomorrow = new Date(day0); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(9);
const calm = evaluateRoute(points, forecasts, +tomorrow);
assert.ok(!calm.warnings.some(w => w.key === 'thunder' || w.key === 'rain'));
assert.ok(calm.score < stormy.score);
// Beyond the forecast: unknown points.
const far = new Date(day0); far.setDate(far.getDate() + 10);
assert.equal(evaluateRoute(points, forecasts, +far).known, 0);
assert.equal(routeSummary(evaluateRoute(points, forecasts, +far)), 'No forecast for this time');

// The best start: never in the past, never into the storms; within the forecast.
const best = bestStart(points, forecasts, { now: +noon, days: 3 });
assert.ok(best && best.start >= +noon);
assert.ok(!best.result.warnings.some(w => w.key === 'thunder'), JSON.stringify(best.result.warnings));

// The timeline: a start's score as evaluateRoute's; a day's overview with
// daylight every 15 min, start goodness every 30 min, icons every 3 hours.
assert.ok(Math.abs(startScore(points, forecasts, +noon) - stormy.score) < 1e-9);
assert.equal(startScore(points, forecasts, +far), null);
assert.equal(goodness(null), 'none'); assert.equal(goodness(0), 'good'); assert.equal(goodness(9), 'bad');
const today = dayOverview(points, forecasts, +day0);
assert.equal(today.light.length, Math.ceil(today.length / 900e3)); assert.equal(today.good.length, Math.ceil(today.length / 1800e3));
assert.equal(today.icons.length, 8);
assert.equal(today.light[0].from, 0); assert.ok(Math.abs(today.light.at(-1).to - 1) < 1e-12);
assert.equal(today.light[0].light, 'night'); assert.equal(today.light[48].light, 'day');
const at = h => today.good.find(g => g.start === +day0 + h * 3600e3);
assert.equal(goodness(at(13).score), 'bad', 'into the storms');
assert.ok(at(9).score < at(13).score);
assert.ok(today.icons.some(i => i.code === 95) && today.icons.some(i => i.code === 1));
console.log('Terra route weather: points, hazards, warnings, arrival times, best start, timeline passed');

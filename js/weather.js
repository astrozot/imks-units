// Weather forecasts for a place, shared by Terra and Coelum: Open-Meteo's
// forecast API (best available model for the place: MeteoSwiss ICON-CH,
// DWD ICON, ECMWF IFS…, downscaled to the requested elevation) and its
// air-quality API (CAMS: aerosol optical depth, dust, the European air
// quality index and its pollutants). Both are free for
// non-commercial use, CC BY 4.0, keyless and CORS-enabled. This module is
// the only place that knows the provider: callers see the normalised
// forecast below, so a paid plan, a self-hosted Open-Meteo or another
// provider only changes this file.
//
// Forecasts are kept in Cache Storage (imks-data-weather, left alone by the
// apps' updates), refreshed after an hour, and served stale (with their age)
// when the network fails, so a forecast fetched before going offline stays
// usable.
import { aerosolGrowth, AEROSOL_DEPTH } from './atmosphere.js';
import { upperTemperature, REFRACTION_SECTORS } from './refraction.js';
import { seasonStart } from './lakeice.js';

export const WEATHER_CACHE = 'imks-data-weather';
const FORMAT = 1, KEEP = 40, HOUR = 3600e3, TIMEOUT = 20000;
export const WEATHER_MAX_AGE = HOUR;
export const WEATHER_ATTRIBUTION = 'Weather: Open-Meteo (CC BY 4.0), from MeteoSwiss, DWD, ECMWF and other national services; aerosols: Copernicus CAMS';
export const WEATHER_SOURCE_URL = 'https://open-meteo.com/';

// Forecast series: our name → Open-Meteo's hourly variable.
export const HOURLY = {
  temperature: 'temperature_2m', humidity: 'relative_humidity_2m', pressure: 'surface_pressure',
  rain: 'rain', showers: 'showers', precipitation: 'precipitation', precipitationProbability: 'precipitation_probability', code: 'weather_code',
  cloud: 'cloud_cover', cloudLow: 'cloud_cover_low', cloudMid: 'cloud_cover_mid', cloudHigh: 'cloud_cover_high',
  wind: 'wind_speed_10m', gusts: 'wind_gusts_10m', windDirection: 'wind_direction_10m',
  freezingLevel: 'freezing_level_height', snowDepth: 'snow_depth', visibility: 'visibility', cape: 'cape', day: 'is_day',
  // Feels-like temperature (with humidity, wind and sunshine), the UV index
  // under the forecast clouds, and new snow (cm in the hour).
  apparent: 'apparent_temperature', uv: 'uv_index', snowfall: 'snowfall',
};
// Air quality (CAMS Europe, 5 days): the European air quality index (EEA,
// the worst of its pollutants' sub-indices) and the pollutants in µg/m³.
const AIR = {
  aod: 'aerosol_optical_depth', dust: 'dust',
  aqi: 'european_aqi', pm25: 'pm2_5', pm10: 'pm10', no2: 'nitrogen_dioxide', o3: 'ozone', so2: 'sulphur_dioxide',
  aqiPm25: 'european_aqi_pm2_5', aqiPm10: 'european_aqi_pm10', aqiNo2: 'european_aqi_nitrogen_dioxide', aqiO3: 'european_aqi_ozone', aqiSo2: 'european_aqi_sulphur_dioxide',
};
const AIR_FIELDS = Object.keys(AIR);
// Interpolated linearly in time; the rest are taken from the hour they belong to.
const CONTINUOUS = ['temperature', 'humidity', 'pressure', 'cloud', 'cloudLow', 'cloudMid', 'cloudHigh', 'wind', 'gusts', 'freezingLevel', 'snowDepth', 'visibility', 'cape', 'apparent', 'uv'];

// Places are rounded to 0.01° (about 1 km, finer than the best model) and
// elevations to 10 m, so nearby requests share one forecast.
const round = (x, step) => Math.round(x / step) * step;
export const placeKey = (lat, lon, elevation) => `${round(lat, .01).toFixed(2)},${round(lon, .01).toFixed(2)}${Number.isFinite(elevation) ? `,${Math.round(elevation / 10) * 10}` : ''}`;
const cacheURL = k => `https://weather.imks.invalid/v${FORMAT}/${k}`;

// One request for many places (Open-Meteo takes lists of coordinates and
// answers with a list). Elevations: one per place, or null for the
// provider's terrain model at each place.
const BATCH = 50;
// `days`: [past, forecast] days, of UTC: two, to hold the whole of yesterday in any time zone.
function forecastURL(points, elevations, hourly, days = [2, 7], models = 'best_match') {
  const q = new URLSearchParams({ latitude: points.map(p => p[0].toFixed(4)).join(','), longitude: points.map(p => p[1].toFixed(4)).join(','), hourly: Object.values(hourly).join(','), models, timezone: 'GMT', timeformat: 'unixtime', past_days: String(days[0]), forecast_days: String(days[1]) });
  if (elevations) q.set('elevation', elevations.map(h => String(Math.round(h))).join(','));
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}
const airURL = points => `https://air-quality-api.open-meteo.com/v1/air-quality?${new URLSearchParams({ latitude: points.map(p => p[0].toFixed(4)).join(','), longitude: points.map(p => p[1].toFixed(4)).join(','), hourly: Object.values(AIR).join(','), timezone: 'GMT', timeformat: 'unixtime', past_days: '2', forecast_days: '5' })}`;

export async function getJSON(url, signal, timeout = TIMEOUT) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeout);
  const abort = () => ctl.abort(); signal?.addEventListener('abort', abort);
  try {
    const response = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(body?.reason || `HTTP ${response.status}`), { status: response.status });
    return body;
  } catch (error) {
    if (signal?.aborted) throw error;
    // status 429: Open-Meteo's free request limit (per minute, hour or day);
    // 'timeout': no answer in time.
    throw Object.assign(new Error(`Could not reach Open-Meteo (${error.name === 'AbortError' ? 'timed out' : error.message})`), { status: error.name === 'AbortError' ? 'timeout' : error.status });
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
export const series = (hourly, names) => Object.fromEntries(Object.entries(names).map(([ours, theirs]) => [ours, hourly?.[theirs] || []]));
const list = body => Array.isArray(body) ? body : [body];

// Forecasts for places ([[lat, lon], …]), in batches; air quality only
// when `air` (haze is a refinement: a forecast without it is still one).
async function download(points, { elevations = null, hourly = HOURLY, air = true, days, timeout, signal } = {}) {
  const out = [], fetched = Date.now();
  for (let i = 0; i < points.length; i += BATCH) {
    const part = points.slice(i, i + BATCH), heights = elevations?.slice(i, i + BATCH) ?? null;
    const [forecasts, airs] = await Promise.all([
      getJSON(forecastURL(part, heights, hourly, days), signal, timeout).then(list),
      air ? getJSON(airURL(part), signal).then(list).catch(error => { if (signal?.aborted) throw error; return []; }) : [],
    ]);
    part.forEach((place, j) => {
      const f = forecasts[j], a = airs[j];
      if (!Array.isArray(f?.hourly?.time) || !f.hourly.time.length) throw new Error('Open-Meteo returned no forecast');
      out.push({
        format: FORMAT, place, elevation: Number.isFinite(heights?.[j]) ? heights[j] : f.elevation,
        fetched, provider: 'Open-Meteo', model: 'best match',
        time: f.hourly.time, ...series(f.hourly, hourly),
        // The air-quality API's elevation is the terrain model at the point.
        air: Array.isArray(a?.hourly?.time) ? { time: a.hourly.time, ground: a.elevation, ...series(a.hourly, AIR) } : null,
      });
    });
  }
  return out;
}

export async function readCached(k, cacheName = WEATHER_CACHE) {
  try {
    const response = await (await caches.open(cacheName)).match(cacheURL(k));
    const value = response && await response.json();
    return value?.format === FORMAT ? value : null;
  } catch { return null; }
}
// Store, then keep only the newest `keep` entries that `prunable` accepts
// (Cache Storage lists in insertion order).
export async function store(k, value, { cacheName = WEATHER_CACHE, keep = KEEP, prunable = () => true } = {}) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(cacheURL(k), new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } }));
    // A saved area's season (season-area-…) stays until the area goes.
    const keys = (await cache.keys()).filter(r => { const name = decodeURIComponent(new URL(r.url).pathname.split('/').pop()); return !name.startsWith('season-area-') && prunable(name); });
    for (const old of keys.slice(0, Math.max(0, keys.length - keep))) await cache.delete(old);
  } catch { /* kept for this session only */ }
}
// Automated browsers (tests) never call the weather service, so their sky
// and controls do not change with the weather; a page can opt in by
// setting globalThis.IMKS_WEATHER_ONLINE.
const automated = () => typeof navigator !== 'undefined' && navigator.webdriver === true && !globalThis.IMKS_WEATHER_ONLINE;
const isOffline = offline => offline || automated() || (typeof navigator !== 'undefined' && navigator.onLine === false);

export { isOffline as weatherOffline };

const pending = new Map();
// The forecast for [lat, lon] at an elevation (metres; omitted: the
// provider's terrain model). Fresh cached forecasts are returned without
// a request; offline or on failure the last one is returned with
// stale: true, else the nearest saved one within 15 km (a saved area's grid
// or another place), brought to this elevation, with `nearby`; without any,
// it throws. { maxAge, offline, signal }.
export async function loadForecast([lat, lon], { elevation = null, maxAge = WEATHER_MAX_AGE, offline = false, signal } = {}) {
  const k = placeKey(lat, lon, elevation);
  const cached = await readCached(k);
  const age = cached ? Date.now() - cached.fetched : Infinity;
  if (cached && (age < maxAge || offline)) return { ...cached, stale: age >= maxAge };
  const fallback = async error => {
    if (cached) return { ...cached, stale: true, ...(error ? { error } : {}) };
    const near = await nearbyForecast([lat, lon], elevation);
    if (near) return { ...near, stale: Date.now() - near.fetched >= maxAge, ...(error ? { error } : {}) };
    throw new Error(error ? `No forecast: ${error}` : 'No forecast saved for this place (offline)');
  };
  if (isOffline(offline)) return fallback(null);
  if (!pending.has(k)) pending.set(k, download([[round(lat, .01), round(lon, .01)]], { elevations: Number.isFinite(elevation) ? [elevation] : null, signal })
    .then(([value]) => { store(k, value); return value; }).finally(() => pending.delete(k)));
  try { return { ...await pending.get(k), stale: false }; }
  catch (error) { if (signal?.aborted) throw error; return fallback(error.message); }
}
// Forecasts for several points ([{ lat, lon, ele }]) in one request, each at
// its own elevation (a route's points). Kept in memory for an hour; offline
// or on failure each point takes the nearest saved forecast (null if none).
const pointsMemo = new Map();
export async function loadPointsForecast(points, { maxAge = WEATHER_MAX_AGE, offline = false, signal } = {}) {
  const k = points.map(p => `${p.lat.toFixed(3)},${p.lon.toFixed(3)},${Number.isFinite(p.ele) ? Math.round(p.ele / 10) : ''}`).join(';');
  const memo = pointsMemo.get(k);
  if (memo && Date.now() - memo.fetched < maxAge) return memo.forecasts;
  const nearby = () => Promise.all(points.map(p => nearbyForecast([p.lat, p.lon], Number.isFinite(p.ele) ? p.ele : null, 25)));
  if (isOffline(offline)) return memo?.forecasts || nearby();
  try {
    const heights = points.every(p => Number.isFinite(p.ele)) ? points.map(p => p.ele) : null;
    const forecasts = await download(points.map(p => [p.lat, p.lon]), { elevations: heights, signal });
    pointsMemo.set(k, { fetched: Date.now(), forecasts });
    if (pointsMemo.size > 8) pointsMemo.delete(pointsMemo.keys().next().value);
    return forecasts;
  } catch (error) {
    if (signal?.aborted) throw error;
    return memo?.forecasts || nearby();
  }
}
// --- Single models at a place, for comparing them (Aer). Finest first; each
// covers its own region and reaches its own number of days.
export const PLACE_MODELS = [
  { id: 'meteoswiss_icon_ch1', name: 'ICON-CH1', by: 'MeteoSwiss' },
  { id: 'meteofrance_arome_france_hd', name: 'AROME HD', by: 'Météo-France' },
  { id: 'meteoswiss_icon_ch2', name: 'ICON-CH2', by: 'MeteoSwiss' },
  { id: 'italia_meteo_arpae_icon_2i', name: 'ICON-2I', by: 'ItaliaMeteo–ARPAE' },
  { id: 'icon_d2', name: 'ICON-D2', by: 'DWD' },
  { id: 'icon_eu', name: 'ICON-EU', by: 'DWD' },
  { id: 'ecmwf_ifs', name: 'IFS', by: 'ECMWF' },
  { id: 'gfs_seamless', name: 'GFS', by: 'NOAA' },
];
// Kept apart from the forecasts, which nearbyForecast looks through. At
// `elevation` (metres; omitted: the provider's terrain model), as loadForecast.
const MODELS_CACHE = 'imks-data-weather-models';
async function loadOfModels([lat, lon], what, models, hourly, read, { elevation = null, maxAge = WEATHER_MAX_AGE, offline = false, timeout, ensemble = false } = {}) {
  const k = `${placeKey(lat, lon, elevation)},${what}`, cached = await readCached(k, MODELS_CACHE), stale = cached && { ...cached, stale: true };
  if (cached && Date.now() - cached.fetched < maxAge) return { ...cached, stale: false };
  if (isOffline(offline)) { if (stale) return stale; throw new Error('No forecast saved for this place (offline)'); }
  try {
    const url = forecastURL([[round(lat, .01), round(lon, .01)]], Number.isFinite(elevation) ? [elevation] : null, hourly, undefined, models);
    const { hourly: got } = await getJSON(ensemble ? url.replace('//api.open-meteo.com/v1/forecast', '//ensemble-api.open-meteo.com/v1/ensemble') : url, undefined, timeout);
    if (!got?.time?.length) throw new Error('Open-Meteo returned no forecast');
    const value = { format: FORMAT, fetched: Date.now(), time: got.time, ...read(got) };
    store(k, value, { cacheName: MODELS_CACHE });
    return { ...value, stale: false };
  } catch (error) { if (stale) return stale; throw error; }
}
// What the models are compared in, for all that cover a place, in one request:
// { time, models: { model id: { series, those with any value } } }.
export const COMPARED = Object.fromEntries(['temperature', 'precipitation', 'rain', 'showers', 'snowfall', 'code', 'cloud', 'cloudLow', 'cloudMid', 'cloudHigh', 'wind', 'gusts', 'windDirection', 'freezingLevel'].map(name => [name, HOURLY[name]]));
export const loadModels = (place, options) => loadOfModels(place, 'compared', PLACE_MODELS.map(m => m.id).join(','), COMPARED, got => ({
  models: Object.fromEntries(PLACE_MODELS.map(({ id }) => [id, Object.fromEntries(Object.entries(COMPARED).map(([ours, theirs]) => [ours, got[`${theirs}_${id}`]]).filter(([, list]) => list?.some(Number.isFinite)))]).filter(([, own]) => own.temperature)) }), options);
// One model's forecast: { time, and the series of loadForecast }, with null
// where it has no value.
export const loadModelForecast = (place, id, options) => loadOfModels(place, id, id, HOURLY, got => series(got, HOURLY), options);

// The precipitation of ECMWF's ensemble, of 51 forecasts, at a place:
// { time, members: [[mm]] }, one list a forecast.
export const loadEnsemble = (place, options) => loadOfModels(place, 'ensemble', 'ecmwf_ifs025', { precipitation: 'precipitation' }, got => ({
  members: Object.entries(got).filter(([name, list]) => name.startsWith('precipitation') && list?.some(Number.isFinite)).map(([, list]) => list) }), { ...options, ensemble: true });

// The days of the same 51 at a place, of its own time `zone`, as far as they go (about two weeks):
// { days: [days since 1970], highest, lowest: [[°C]], rain: [[mm]] }, one list a day.
export async function loadEnsembleDays([lat, lon], { zone = 'GMT', maxAge = 3 * HOUR, offline = false, timeout } = {}) {
  const k = `${placeKey(lat, lon)},days`, cached = await readCached(k, MODELS_CACHE), stale = cached && { ...cached, stale: true };
  if (cached && Date.now() - cached.fetched < maxAge) return { ...cached, stale: false };
  if (isOffline(offline)) { if (stale) return stale; throw new Error('No forecast saved for this place (offline)'); }
  try {
    const DAILY = { highest: 'temperature_2m_max', lowest: 'temperature_2m_min', rain: 'precipitation_sum' };
    const q = new URLSearchParams({ latitude: round(lat, .01).toFixed(4), longitude: round(lon, .01).toFixed(4), daily: Object.values(DAILY).join(','), models: 'ecmwf_ifs025', timezone: zone, forecast_days: '16' });
    const { daily } = await getJSON(`https://ensemble-api.open-meteo.com/v1/ensemble?${q}`, undefined, timeout);
    if (!daily?.time?.length) throw new Error('Open-Meteo returned no forecast');
    const of = name => { const lists = Object.entries(daily).filter(([key]) => key === name || key.startsWith(`${name}_member`)).map(([, list]) => list); return daily.time.map((_, i) => lists.map(list => list[i] ?? null)); };
    const value = { format: FORMAT, fetched: Date.now(), days: daily.time.map(date => Date.parse(date) / (24 * HOUR)), ...Object.fromEntries(Object.entries(DAILY).map(([ours, theirs]) => [ours, of(theirs)])) };
    store(k, value, { cacheName: MODELS_CACHE });
    return { ...value, stale: false };
  } catch (error) { if (stale) return stale; throw error; }
}

export function median(values) {
  const v = [...values].sort((a, b) => a - b), i = v.length >> 1;
  return v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2;
}
const known = (rows, name) => rows.map(r => r[name]).filter(Number.isFinite);
const most = (rows, test) => rows.length > 0 && 2 * rows.filter(test).length >= rows.length;
const step = (v, ...limits) => limits.filter(l => v >= l).length;
// Precipitation (mm), its kind and the weather code of an hour that agree with
// each other and with the temperature, from one or more models' values: a code
// has no median. The amount is the median, and under 0.1 mm none. Whether it is
// snow is said by the models that have any, by the temperature alone at 0 °C
// and below (freezing rain apart) and from 3 °C, or where none says. Thunder:
// already where a third of the models have it.
const SNOW_CM = .7; // cm of new snow for 1 mm of water, as Open-Meteo
export function weatherOf(rows, temperature, cloud = null) {
  const total = median(known(rows, 'precipitation')), precipitation = total < .1 ? 0 : total;
  const coded = rows.filter(r => Number.isFinite(r.code)), wet = rows.filter(r => r.precipitation >= .1), wetCoded = wet.filter(r => Number.isFinite(r.code));
  const thunder = coded.length > 0 && 3 * coded.filter(r => r.code >= 95).length >= coded.length;
  if (!precipitation) {
    const code = thunder ? 95 : most(coded, r => r.code === 45 || r.code === 48) ? 45 : cloud == null ? 3 : step(cloud, 20, 50, 80);
    return { precipitation, rain: 0, showers: 0, snowfall: 0, code };
  }
  const freezing = most(wetCoded, r => [56, 57, 66, 67].includes(r.code)), showery = most(wetCoded, r => r.code >= 80 && r.code <= 86);
  const shares = wet.filter(r => Number.isFinite(r.snowfall)).map(r => Math.min(1, r.snowfall / SNOW_CM / r.precipitation));
  const snowy = freezing || temperature >= 3 ? 0 : temperature <= 0 ? 1 : shares.length ? median(shares) : Math.max(0, 1 - temperature / 2);
  const snow = precipitation * snowy, liquid = precipitation - snow;
  const code = thunder ? 95 : freezing ? (precipitation < 1 ? 56 : 66) : snowy >= .5 ? (showery ? [85, 86][step(precipitation, 2.5)] : [71, 73, 75][step(precipitation, 1, 2.5)])
    : showery ? [80, 81, 82][step(precipitation, 2.5, 30)] : precipitation < 1 && most(wetCoded, r => r.code >= 51 && r.code <= 57) ? [51, 53][step(precipitation, .5)] : [61, 63, 65][step(precipitation, 2.5, 7.6)];
  return { precipitation, rain: showery ? 0 : liquid, showers: showery ? liquid : 0, snowfall: snow * SNOW_CM, code };
}
// The mean direction of the winds, the stronger counting more, or null.
function meanDirection(rows) {
  let e = 0, n = 0;
  for (const { wind, windDirection } of rows) if (Number.isFinite(wind) && Number.isFinite(windDirection)) { const a = windDirection * Math.PI / 180; e += wind * Math.sin(a); n += wind * Math.cos(a); }
  return Math.hypot(e, n) < 1e-6 ? null : (Math.atan2(e, n) * 180 / Math.PI + 360) % 360;
}
// A forecast with the medians of the models at each hour (loadModels), and:
// `models`: [{ id: °C }], `amounts`: [{ id: mm }], `winds` and `blows` (the gusts):
// [{ id: km/h }], of each model, an hour. What fewer than two models have
// stays its own. How warm it feels moves with the temperature. `adjust`, of
// terraintemperature.js: what it adds to the median temperature is in `adjusted` (°C).
const MEDIANS = ['temperature', 'cloud', 'cloudLow', 'cloudMid', 'cloudHigh', 'wind', 'gusts', 'freezingLevel'];
const shifted = (apparent, from, to) => apparent == null || from == null || to == null ? apparent ?? null : apparent + to - from;
export function withMedian(forecast, { time, models }, adjust = null) {
  const at = new Map(time.map((s, i) => [s, i])), ids = Object.keys(models), names = Object.keys(COMPARED);
  const out = { ...forecast, models: [], amounts: [], winds: [], blows: [], ...(adjust ? { adjusted: [] } : {}) };
  for (const name of names) out[name] = [...forecast[name] ?? []];
  forecast.time.forEach((s, i) => {
    const j = at.get(s), all = ids.map(id => [id, Object.fromEntries(names.map(name => [name, models[id][name]?.[j]]))]), rows = all.map(([, r]) => r);
    const each = name => Object.fromEntries(all.map(([id, r]) => [id, r[name]]).filter(([, v]) => Number.isFinite(v)));
    out.models.push(each('temperature')); out.amounts.push(each('precipitation'));
    out.winds.push(each('wind')); out.blows.push(each('gusts'));
    for (const name of MEDIANS) { const v = known(rows, name); if (v.length > 1) out[name][i] = median(v); }
    if (adjust) { const change = known(rows, 'temperature').length > 1 ? adjust(s, out.models[i], each('wind'), out.temperature[i]) : 0; out.adjusted.push(change); if (change) out.temperature[i] += change; }
    if (known(rows, 'wind').length > 1) out.windDirection[i] = meanDirection(rows) ?? out.windDirection[i] ?? null;
    if (known(rows, 'precipitation').length > 1) for (const [name, v] of Object.entries(weatherOf(rows, out.temperature[i], out.cloud[i]))) out[name][i] = v;
  });
  out.apparent = out.temperature.map((t, i) => shifted(forecast.apparent?.[i], forecast.temperature[i], t));
  return out;
}
// The forecast of a place (as loadForecast, whose options it takes) with the
// medians of the models, all at the same elevation; `count`: how many models.
// Without two models, or with only a nearby saved forecast, it is
// loadForecast's own. Old models only beside a forecast as old. `adjuster`:
// terrainAdjuster (terraintemperature.js), to correct the temperatures.
const MODELS_OLDER = 6 * HOUR;
export async function loadMedianForecast(place, { timeout = 8000, adjuster = null, ...options } = {}) {
  const [own, all, adjust] = await Promise.all([loadForecast(place, options), loadModels(place, { ...options, timeout }).catch(() => null), adjuster?.(place, options).catch(() => null)]);
  const count = Object.keys(all?.models ?? {}).length;
  return count < 2 || own.nearby || all.fetched <= own.fetched - MODELS_OLDER ? own : { ...withMedian(own, all, adjust?.(own.elevation, all.fetched)), count };
}
// The precipitation of several hours, from their `amounts`: { median, totals:
// { id: mm }, count } of the models' own totals, or null with fewer than two that have all
// the hours. Not the sum of the medians: that loses a shower which each model
// has at another hour.
export function totalOf(amounts) {
  const ids = Object.keys(amounts[0] ?? {}).filter(id => amounts.every(a => a && id in a));
  if (ids.length < 2) return null;
  const totals = Object.fromEntries(ids.map(id => [id, amounts.reduce((sum, a) => sum + a[id], 0)]));
  return { median: median(Object.values(totals)), totals, count: ids.length };
}
// The same from an ensemble, `rows`: [[mm of each forecast]] an hour. `interval`:
// what holds 95 and 68 in 100 of them, as in aer/confidence.js; `chance`: the % of the
// forecasts with DAY_WET mm or more in all. Null unless it has all the hours.
export const DAY_WET = 1;
export function ensembleTotal(rows) {
  if (!rows.length || !rows.every(r => r?.length >= 10 && r.length === rows[0].length && r.every(Number.isFinite))) return null;
  const totals = rows[0].map((_, m) => rows.reduce((sum, r) => sum + r[m], 0)).sort((a, b) => a - b), n = totals.length, at = share => totals[Math.round(share * (n - 1))];
  return { median: median(totals), interval: [.025, .16, .84, .975].map(at), count: n, chance: 100 * totals.filter(v => v >= DAY_WET - 1e-6).length / n };
}
// A forecast with one model's values wherever it has them. A model without
// weather codes (AROME HD) gets them from its own amounts and clouds.
export function withModel(forecast, model) {
  const at = new Map(model.time.map((s, i) => [s, i]));
  const out = { ...forecast, ...Object.fromEntries(Object.keys(HOURLY).map(name => [name, forecast.time.map((s, i) => model[name]?.[at.get(s)] ?? forecast[name]?.[i] ?? null)])) };
  out.apparent = forecast.time.map((s, i) => model.apparent?.[at.get(s)] ?? shifted(forecast.apparent?.[i], forecast.temperature[i], out.temperature[i]));
  forecast.time.forEach((s, i) => {
    const row = Object.fromEntries(['code', 'precipitation', 'snowfall', 'cloud', 'cloudLow', 'cloudMid', 'cloudHigh'].map(name => [name, model[name]?.[at.get(s)]]));
    if (Number.isFinite(row.code) || !Number.isFinite(row.precipitation) || out.temperature[i] == null) return;
    const bands = known([row], 'cloudLow').concat(known([row], 'cloudMid'), known([row], 'cloudHigh'));
    if (!Number.isFinite(row.cloud) && bands.length === 3) out.cloud[i] = 100 * (1 - bands.reduce((clear, c) => clear * (1 - c / 100), 1));
    for (const [name, v] of Object.entries(weatherOf([row], out.temperature[i], out.cloud[i]))) out[name][i] = v;
  });
  return out;
}
// A forecast already in the cache (any age), without the network.
export const cachedForecast = ([lat, lon], { elevation = null } = {}) => readCached(placeKey(lat, lon, elevation));

// --- Grids: forecasts for many places, fetched and kept together.
// Saved areas keep a full forecast grid ('area-<id>', never pruned here:
// the app deletes it with the area); panoramas fetch a light grid of snow
// depth and freezing level around the eye ('pano-…', newest 6 kept).
export const WEATHER_GRID_CACHE = 'imks-data-weather-grids';
const SNOW_HOURLY = { snowDepth: 'snow_depth', freezingLevel: 'freezing_level_height' };
const COVER_HOURLY = { cloudLow: 'cloud_cover_low', cloudMid: 'cloud_cover_mid', cloudHigh: 'cloud_cover_high' };
// Thunderstorm ingredients: instability (CAPE), DWD ICON-D2's lightning
// potential index (central Europe, first two days; null elsewhere and
// later), the weather code and rain.
const STORM_HOURLY = { cape: 'cape', lightning: 'lightning_potential', code: 'weather_code', precipitation: 'precipitation', precipitationProbability: 'precipitation_probability' };
// Wind 10 m above the ground and, for the air above, speed, direction and
// height of the pressure levels from about 900 m to 5,500 m.
export const RIDGE_WIND_LEVELS = [900, 850, 800, 700, 600, 500];
const WIND_HOURLY = {
  wind: 'wind_speed_10m', windDirection: 'wind_direction_10m', gusts: 'wind_gusts_10m',
  ...Object.fromEntries(RIDGE_WIND_LEVELS.flatMap(p => [[`wind${p}`, `wind_speed_${p}hPa`], [`windDirection${p}`, `wind_direction_${p}hPa`], [`height${p}`, `geopotential_height_${p}hPa`]])),
};
const FOG_HOURLY = { visibility: 'visibility', cloudLow: 'cloud_cover_low' };
const GRID_HOURLY = { snow: SNOW_HOURLY, cover: COVER_HOURLY, storm: STORM_HOURLY, wind: WIND_HOURLY, fog: FOG_HOURLY };
const KM = 111.32;
// Places on a square grid over bounds [west, south, east, north] about
// `spacing` km apart, at most max×max (the spacing grows for big areas).
export function gridPoints([west, south, east, north], { spacing = 8, max = 7 } = {}) {
  const midLat = (south + north) / 2, w = (east - west) * KM * Math.cos(midLat * Math.PI / 180), h = (north - south) * KM;
  const nx = Math.max(1, Math.min(max, Math.round(w / spacing) + 1)), ny = Math.max(1, Math.min(max, Math.round(h / spacing) + 1));
  const out = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push([south + (ny > 1 ? j / (ny - 1) : .5) * (north - south), west + (nx > 1 ? i / (nx - 1) : .5) * (east - west)].map(v => +v.toFixed(4)));
  return out;
}
// Bounds of a square of half-side `km` around a place.
export function boundsAround([lat, lon], km) {
  const dLat = km / KM, dLon = km / (KM * Math.cos(lat * Math.PI / 180));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}
// A square grid of (2·half + 1)² places on a fixed lattice `spacing` km
// apart, around the lattice place nearest to `place`. Grids around nearby
// places share their places, so a grid fetched after the map moved shows
// the same values where it overlaps the last one (a grid of its own around
// each centre would sample the model elsewhere and redraw everything). The
// longitude step is set per 5° of latitude. Places run west to east, then
// south to north. { key, centre, bounds, points }.
export function latticeGrid([lat, lon], { spacing, half }) {
  const band = Math.round(lat / 5) * 5, dLat = spacing / KM, dLon = spacing / (KM * Math.cos(band * Math.PI / 180));
  const ci = Math.round(lat / dLat), cj = Math.round(lon / dLon), points = [];
  for (let j = -half; j <= half; j++) for (let i = -half; i <= half; i++) points.push([+((ci + j) * dLat).toFixed(4), +((cj + i) * dLon).toFixed(4)]);
  return { key: `${spacing}k${half}@${band},${ci},${cj}`, centre: [ci * dLat, cj * dLon], points,
    bounds: [(cj - half) * dLon, (ci - half) * dLat, (cj + half) * dLon, (ci + half) * dLat].map(v => +v.toFixed(4)) };
}
const gridPending = new Map();
// The grid `id` over `bounds` (see gridPoints; or the given `points`).
// kind 'full' (every variable, with haze), 'snow', 'storm', 'wind',
// 'cover' or 'fog'; `days`: [past, forecast] days to fetch. Returns { id,
// kind, bounds, fetched, forecasts, stale }; offline or on failure the
// saved one (stale) or throws. `first()`: another way to get the forecasts, tried before.
export async function loadForecastGrid(id, bounds, { kind = 'full', spacing = 8, max = 7, points = null, days, maxAge = 3 * HOUR, offline = false, signal, first = null } = {}) {
  const cached = await readCached(`grid/${id}`, WEATHER_GRID_CACHE);
  const age = cached ? Date.now() - cached.fetched : Infinity;
  if (cached && (age < maxAge || isOffline(offline))) return { ...cached, stale: age >= maxAge };
  if (isOffline(offline)) throw new Error('No forecast saved for this area (offline)');
  // Grids are big (up to 121 places): more time than a single forecast.
  if (!gridPending.has(id)) gridPending.set(id, Promise.resolve(first?.()).catch(error => { console.info('Open data:', error.message); return null; }).then(got => got || download(points || gridPoints(bounds, { spacing, max }), { hourly: GRID_HOURLY[kind] || HOURLY, air: kind === 'full', days, timeout: 2 * TIMEOUT, signal })).then(async forecasts => {
    const value = { format: FORMAT, id, kind, bounds, fetched: Date.now(), forecasts };
    await store(`grid/${id}`, value, { cacheName: WEATHER_GRID_CACHE, keep: 12, prunable: k => !k.startsWith('area-') });
    return value;
  }).finally(() => gridPending.delete(id)));
  try { return { ...await gridPending.get(id), stale: false }; }
  catch (error) { if (cached && !signal?.aborted) return { ...cached, stale: true, error: error.message }; throw error; }
}
export async function deleteForecastGrid(id) {
  try { await (await caches.open(WEATHER_GRID_CACHE)).delete(cacheURL(`grid/${id}`)); } catch { /* nothing kept */ }
}
// Every saved grid (for offline fallbacks), optionally only those whose
// bounds come within `km` of a place.
async function savedGrids(place = null, km = 0) {
  const out = [];
  try {
    const cache = await caches.open(WEATHER_GRID_CACHE);
    for (const request of await cache.keys()) {
      const value = await (await cache.match(request))?.json().catch(() => null);
      if (value?.format !== FORMAT) continue;
      if (place) {
        const [w, s, e, n] = boundsAround(place, km), b = value.bounds;
        if (b[0] > e || b[2] < w || b[1] > n || b[3] < s) continue;
      }
      out.push(value);
    }
  } catch { /* none */ }
  return out;
}
const distanceKm = (a, b) => Math.hypot((a[0] - b[0]) * KM, (a[1] - b[1]) * KM * Math.cos((a[0] + b[0]) * Math.PI / 360));

// The nearest saved full forecast within `km` (single places and full
// grids), brought to `elevation`: temperature by the standard lapse rate
// (6.5 °C/km), pressure by the barometric law; marked `nearby`.
export async function nearbyForecast(place, elevation = null, km = 15) {
  let best = null, bestKm = km;
  try {
    const cache = await caches.open(WEATHER_CACHE);
    for (const request of await cache.keys()) {
      const [lat, lon] = decodeURIComponent(new URL(request.url).pathname.split('/').pop()).split(',').map(Number);
      const d = distanceKm(place, [lat, lon]);
      if (d < bestKm) { const f = await readCached(decodeURIComponent(new URL(request.url).pathname.split('/').pop())); if (f) { best = f; bestKm = d; } }
    }
  } catch { /* none */ }
  for (const grid of await savedGrids(place, km)) {
    if (grid.kind !== 'full') continue;
    for (const f of grid.forecasts) { const d = distanceKm(place, f.place); if (d < bestKm) { best = f; bestKm = d; } }
  }
  if (!best) return null;
  return { ...atElevation(best, elevation), nearby: { km: bestKm, place: best.place, elevation: best.elevation } };
}
export function atElevation(f, elevation) {
  if (!Number.isFinite(elevation) || !Number.isFinite(f.elevation)) return f;
  const dh = elevation - f.elevation;
  return {
    ...f, elevation,
    temperature: f.temperature.map(t => t == null ? t : t - 0.0065 * dh),
    ...(f.apparent ? { apparent: f.apparent.map(t => t == null ? t : t - 0.0065 * dh) } : {}),
    pressure: f.pressure.map((p, i) => p == null ? p : p * Math.exp(-dh * 9.80665 * 0.0289644 / (8.31446 * (273.15 + (f.temperature[i] ?? 10) - 0.00325 * dh)))),
  };
}

// Daily mean temperatures (°C) of the season (from 1 September) holding
// `date`, at a place and elevation (m; null: the provider's terrain), for
// lake ice (lakeice.js): the archive up to two days ago, then the forecast
// (the last 14 days and the next 16). { elevation, start (ms), temps } with
// null for missing days; cached (refreshed after 6 hours); offline the
// saved one, or null.
// Offline without one for this place, the nearest saved one of the same
// season within 40 km (a saved Terra area's, saveAreaSeasonTemperatures):
// lakeice.js moves temperatures to each lake's altitude anyway.
export async function loadSeasonTemperatures([lat, lon], { elevation = null, date = Date.now(), offline = false, signal, cacheKey = null } = {}) {
  const start = seasonStart(date), k = cacheKey || `season-${placeKey(lat, lon, elevation)}-${new Date(start).toISOString().slice(0, 10)}`;
  const cached = await readCached(k);
  if (cached && (Date.now() - cached.fetched < 6 * HOUR || isOffline(offline))) return cached;
  const nearest = async () => {
    try {
      const cache = await caches.open(WEATHER_CACHE); let best = null, bestKm = 40;
      for (const request of await cache.keys()) {
        if (!decodeURIComponent(new URL(request.url).pathname.split('/').pop()).startsWith('season-')) continue;
        const v = await (await cache.match(request))?.json();
        if (v?.format !== FORMAT || v.start !== start || !Number.isFinite(v.lat)) continue;
        const km = distanceKm([lat, lon], [v.lat, v.lon]);
        if (km < bestKm) { best = v; bestKm = km; }
      }
      return best;
    } catch { return null; }
  };
  if (isOffline(offline)) return cached || nearest();
  const day = 864e5, today = Math.floor(Date.now() / day) * day, iso = ms => new Date(ms).toISOString().slice(0, 10);
  const place = { latitude: round(lat, .01).toFixed(2), longitude: round(lon, .01).toFixed(2), ...(Number.isFinite(elevation) ? { elevation: String(Math.round(elevation / 10) * 10) } : {}), daily: 'temperature_2m_mean', timezone: 'GMT' };
  const get = async url => { const r = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT) }); if (!r.ok) throw new Error(`Weather HTTP ${r.status}`); return r.json(); };
  try {
    const archiveEnd = Math.min(today - 2 * day, start + 400 * day);
    const [archive, recent] = await Promise.all([
      archiveEnd >= start ? get(`https://archive-api.open-meteo.com/v1/archive?${new URLSearchParams({ ...place, start_date: iso(start), end_date: iso(archiveEnd) })}`) : null,
      today - start < 400 * day ? get(`https://api.open-meteo.com/v1/forecast?${new URLSearchParams({ ...place, past_days: '14', forecast_days: '16' })}`) : null]);
    const temps = [];
    for (const part of [recent, archive]) for (let i = 0; i < (part?.daily?.time?.length || 0); i++) {
      const t = part.daily.temperature_2m_mean[i], n = Math.round((Date.parse(part.daily.time[i] + 'T00:00:00Z') - start) / day);
      if (n >= 0 && t != null) temps[n] = t;
    }
    const value = { format: FORMAT, fetched: Date.now(), lat: round(lat, .01), lon: round(lon, .01), elevation: (archive || recent)?.elevation ?? elevation, start, temps: Array.from(temps, t => t ?? null) };
    await store(k, value, { keep: 6, prunable: name => name.startsWith('season-') && !name.startsWith('season-area-') });
    return value;
  } catch (error) { if (signal?.aborted) throw error; return cached || nearest(); }
}
// A saved Terra area's season (at its centre, the provider's terrain
// elevation), kept until the area is removed: its lakes freeze offline.
export const saveAreaSeasonTemperatures = (id, place) => loadSeasonTemperatures(place, { cacheKey: `season-area-${id}` });
export async function deleteAreaSeasonTemperatures(id) {
  try { await (await caches.open(WEATHER_CACHE)).delete(cacheURL(`season-area-${id}`)); } catch { /* best effort */ }
}

// The sea's state for resolved waves (terrainrender.js draw's sea): swell
// height (m), period (s) and direction (° from), and the wind waves' period
// and height (surf), hourly, from Open-Meteo's marine forecast at the nearest sea point (the
// place, else 16 points 15 and 40 km around it: an inland viewpoint may
// overlook the sea). Cached per 0.1° for 3 hours; null where there is no sea
// within reach, offline without a saved one, or on failure.
const MARINE = { swellHeight: 'swell_wave_height', swellPeriod: 'swell_wave_period', swellDirection: 'swell_wave_direction', windWavePeriod: 'wind_wave_period', windWaveHeight: 'wind_wave_height' };
export async function loadMarineForecast([lat, lon], { offline = false, signal } = {}) {
  const k = `marine-${round(lat, .1).toFixed(1)},${round(lon, .1).toFixed(1)}`, cached = await readCached(k);
  if (cached && (Date.now() - cached.fetched < 3 * HOUR || isOffline(offline))) return cached.sea ? cached : null;
  if (isOffline(offline)) return null;
  const points = [[lat, lon]];
  for (const km of [15, 40]) for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; points.push([lat + km / 111.2 * Math.cos(a), lon + km / (111.2 * Math.cos(lat * Math.PI / 180)) * Math.sin(a)]); }
  try {
    const q = new URLSearchParams({ latitude: points.map(p => p[0].toFixed(3)).join(','), longitude: points.map(p => p[1].toFixed(3)).join(','), hourly: Object.values(MARINE).join(','), timezone: 'GMT', timeformat: 'unixtime', past_days: '1', forecast_days: '7' });
    const r = await fetch(`https://marine-api.open-meteo.com/v1/marine?${q}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT) });
    if (!r.ok) throw new Error(`Marine forecast HTTP ${r.status}`);
    const answers = [].concat(await r.json());
    const sea = answers.find(a => a?.hourly?.swell_wave_height?.some(v => v != null));
    const value = { format: FORMAT, fetched: Date.now(), sea: !!sea, ...(sea ? { time: sea.hourly.time.map(t => t * 1000), ...Object.fromEntries(Object.entries(MARINE).map(([name, field]) => [name, sea.hourly[field]])) } : {}) };
    await store(k, value, { keep: 6, prunable: name => name.startsWith('marine-') });
    return value.sea ? value : null;
  } catch (error) { if (signal?.aborted) throw error; return cached?.sea ? cached : null; }
}
// The sea's state at a moment (the nearest hour), for draw's sea.
export function marineAt(marine, date) {
  if (!marine?.time?.length) return null;
  let i = 0, best = Infinity;
  marine.time.forEach((t, k) => { const d = Math.abs(t - +date); if (d < best) { best = d; i = k; } });
  if (best > 3 * HOUR) return null;
  const v = name => marine[name]?.[i];
  return { swell: v('swellHeight') != null ? { height: Math.round(v('swellHeight') * 20) / 20, period: Math.round(v('swellPeriod') * 2) / 2, direction: Math.round(v('swellDirection') / 5) * 5 } : null, windWavePeriod: v('windWavePeriod') != null ? Math.round(v('windWavePeriod') * 2) / 2 : null, windWaveHeight: v('windWaveHeight') != null ? Math.round(v('windWaveHeight') * 20) / 20 : null };
}

// The grids of the map's weather layers, on fixed lattices (latticeGrid)
// around a place, fetched for the days the layers show. Offline or on
// failure: the newest saved grid that covers the place and has what the
// layer needs, with stale: true; without one the error is thrown (its
// status says why: 429 Open-Meteo's request limit, 'timeout').
async function layerGrid(prefix, place, { spacing, half, kind, days, maxAge = 3 * HOUR, has, offline, signal }) {
  const g = latticeGrid(place, { spacing, half });
  try { return { ...await loadForecastGrid(`${prefix}-${g.key}`, g.bounds, { kind, points: g.points, days, maxAge, offline, signal }), centre: g.centre }; }
  catch (error) {
    if (signal?.aborted) throw error;
    const saved = (await savedGrids(place, 0)).filter(x => x.forecasts?.some(has)).sort((x, y) => y.fetched - x.fetched)[0];
    if (saved) return { ...saved, stale: true };
    throw error;
  }
}
// Thunderstorm ingredients: an 11×11 grid 100 km wide (10 km apart), three
// days ahead, kept two hours (saved areas' full grids have all but the
// lightning index).
export const stormGrid = (place, { offline = false, signal } = {}) =>
  layerGrid('storm', place, { spacing: 10, half: 5, kind: 'storm', days: [0, 4], maxAge: 2 * HOUR, has: f => Array.isArray(f.cape), offline, signal });
// Wind through the height of the mountains: a 9×9 grid 96 km wide (12 km
// apart; the air above the ground changes slowly across it), four days
// ahead, kept three hours (saved areas' grids have only the wind near the
// ground).
export const windGrid = (place, { offline = false, signal } = {}) =>
  layerGrid('wind', place, { spacing: 12, half: 4, kind: 'wind', days: [0, 5], has: f => Array.isArray(f.wind), offline, signal });
// Fog and low cloud: a 9×9 grid 80 km wide (10 km apart) of visibility and
// low cloud cover, three days ahead, kept two hours.
export const fogGrid = (place, { offline = false, signal } = {}) =>
  layerGrid('fog', place, { spacing: 10, half: 4, kind: 'fog', days: [0, 4], maxAge: 2 * HOUR, has: f => Array.isArray(f.visibility) && Array.isArray(f.cloudLow), offline, signal });

// Forecasts of snow depth around a place for snowLineFrom: a light grid
// 42 km wide (7×7 places, 7 km apart, on a fixed lattice) fetched for it and
// kept six hours (snow changes slowly), from the models' own files (omsnow.js)
// or else from Open-Meteo's service, where each place counts as a request;
// else, offline or on failure, the places of any saved grid within 25 km.
// Null without any.
export async function snowForecasts(place, { offline = false, signal } = {}) {
  const g = latticeGrid(place, { spacing: 7, half: 3 });
  try { return (await loadForecastGrid(`pano-${g.key}`, g.bounds, { kind: 'snow', points: g.points, maxAge: 6 * HOUR, offline, signal, first: () => import('./omsnow.js').then(m => m.openSnow(g.points)) })).forecasts; }
  catch (error) {
    if (signal?.aborted) throw error;
    const near = (await savedGrids(place, 25)).flatMap(x => x.forecasts).filter(f => distanceKm(place, f.place) <= 25);
    return near.length ? near : null;
  }
}

// Cloud cover around a place, for clouds that differ across a panorama: a
// coarse grid 200 km wide (7×7 places, 33 km apart) of low, middle and high
// cover. Null offline without one.
export async function cloudCoverGrid(place, { offline = false, signal } = {}) {
  const c = [+place[0].toFixed(1), +place[1].toFixed(1)];
  try { return await loadForecastGrid(`cover-${c.join(',')}`, boundsAround(c, 100), { kind: 'cover', spacing: 33, max: 7, offline, signal }); }
  catch (error) { if (signal?.aborted) throw error; return null; }
}
// The grid's cover at a moment, for cloudlayer.js: { values (n×n×3, 0–1,
// rows south to north), n, box: [west, south, east, north] in metres from
// the eye }.
export function coverAt(grid, date, eye) {
  const fs = grid?.forecasts, n = Math.round(Math.sqrt(fs?.length || 0));
  if (!n || n * n !== fs.length) return null;
  const values = new Float32Array(n * n * 3);
  for (let k = 0; k < fs.length; k++) {
    const w = forecastAt(fs[k], date);
    if (!w) return null;
    values.set([w.cloudLow, w.cloudMid, w.cloudHigh].map(v => Math.max(0, Math.min(1, (v ?? 0) / 100))), k * 3);
  }
  const [west, south, east, north] = grid.bounds, kx = 111320 * Math.cos(eye[0] * Math.PI / 180), ky = 110574;
  return { values, n, box: [(west - eye[1]) * kx, (south - eye[0]) * ky, (east - eye[1]) * kx, (north - eye[0]) * ky] };
}

// --- Snow line: the elevation above which the ground is snowy, from the
// snow depths of a grid's places (each at its own terrain elevation) at a
// moment. The line minimises how far snowy places (≥ 3 cm) lie below it and
// bare places above it (robust to a few odd places: it settles where those
// two counts balance); the transition widens with that misfit. With no
// snowy place, the line is above the highest place and the freezing level;
// with all snowy, below the lowest. `south`: how much higher it lies on
// sunny south faces.
export function snowLineFrom(forecasts, date) {
  const t = Math.round(+date / HOUR) * HOUR, samples = [], freezing = [];
  for (const f of forecasts || []) {
    const w = forecastAt(f, t);
    if (!w || w.snowDepth == null || !Number.isFinite(f.elevation)) continue;
    samples.push({ h: f.elevation, snowy: w.snowDepth >= 0.03 });
    if (w.freezingLevel != null) freezing.push(w.freezingLevel);
  }
  return snowLineOf(samples, freezing);
}
// The snow line around a place on a past day (ms), from Open-Meteo's kept
// forecasts (since 2022) or its reanalysis (coarser): the same 7×7 places.
export async function pastSnow(place, time, { signal } = {}) {
  const { points } = latticeGrid(place, { spacing: 7, half: 3 }), day = new Date(time).toISOString().slice(0, 10), hour = new Date(time).getUTCHours();
  const q = new URLSearchParams({ latitude: points.map(p => p[0].toFixed(4)).join(','), longitude: points.map(p => p[1].toFixed(4)).join(','), hourly: 'snow_depth', start_date: day, end_date: day, timezone: 'GMT' });
  const response = await fetch(`https://${day >= '2022' ? 'historical-forecast-api.open-meteo.com/v1/forecast' : 'archive-api.open-meteo.com/v1/archive'}?${q}`, { signal: signal ?? AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const samples = [].concat(await response.json()).map(f => ({ h: f.elevation, depth: f.hourly?.snow_depth?.[hour] })).filter(s => Number.isFinite(s.h) && Number.isFinite(s.depth));
  return snowLineOf(samples.map(s => ({ h: s.h, snowy: s.depth >= .03 })));
}
// The same from the places themselves: { h: elevation, snowy }, and the
// freezing levels there, if known.
export function snowLineOf(samples, freezing = []) {
  if (samples.length < 4) return null;
  samples.sort((a, b) => a.h - b.h); freezing.sort((a, b) => a - b);
  const n = samples.length, snowy = samples.filter(s => s.snowy).length, south = 250;
  const result = (line, misfit) => ({ line: Math.round(line), width: Math.round(Math.min(450, 120 + 4 * misfit)), south, samples: n, snowy });
  if (!snowy) return result(Math.max(samples[n - 1].h + 300, (freezing[freezing.length >> 1] ?? 0) + 300), 0);
  if (snowy === n) return result(samples[0].h - 200, 0);
  const cost = L => samples.reduce((c, s) => c + (s.snowy ? Math.max(0, L - s.h) : Math.max(0, s.h - L)), 0);
  // Piecewise linear: the minimum is at a sample's elevation (or a flat
  // stretch between two, then its middle).
  let best = Infinity, lo = 0, hi = 0;
  for (const { h } of samples) {
    const c = cost(h);
    if (c < best - 1e-6) { best = c; lo = hi = h; } else if (Math.abs(c - best) <= 1e-6) hi = h;
  }
  return result((lo + hi) / 2, best / n);
}

// --- Clouds: a vertical profile (cloud cover, height and temperature at 14
// pressure levels, wind at four, convection) for a place, turned into cloud layers
// for an hour. Kept in its own cache (newest 12 places), refreshed hourly.
export const WEATHER_PROFILE_CACHE = 'imks-data-weather-profiles';
const LEVELS = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200];
const WIND_LEVELS = [850, 700, 500, 300];
const PROFILE_HOURLY = {
  ...Object.fromEntries(LEVELS.flatMap(l => [[`cc${l}`, `cloud_cover_${l}hPa`], [`z${l}`, `geopotential_height_${l}hPa`], [`t${l}`, `temperature_${l}hPa`]])),
  ...Object.fromEntries(WIND_LEVELS.flatMap(l => [[`ws${l}`, `wind_speed_${l}hPa`], [`wd${l}`, `wind_direction_${l}hPa`]])),
  convectiveBase: 'convective_cloud_base', convectiveTop: 'convective_cloud_top', cape: 'cape', precipitation: 'precipitation',
  cloudLow: 'cloud_cover_low', cloudMid: 'cloud_cover_mid', cloudHigh: 'cloud_cover_high',
};
const profilePending = new Map();
// The profile for a place (rounded to 0.05°: cloud fields are coarse), or
// the saved one offline / on failure (stale), or throws.
export async function loadCloudProfile([lat, lon], { maxAge = HOUR, offline = false, signal } = {}) {
  const p = [round(lat, .05), round(lon, .05)].map(v => +v.toFixed(2)), k = `profile/${p.join(',')}`;
  const cached = await readCached(k, WEATHER_PROFILE_CACHE);
  const age = cached ? Date.now() - cached.fetched : Infinity;
  if (cached && (age < maxAge || isOffline(offline))) return { ...cached, stale: age >= maxAge };
  if (isOffline(offline)) throw new Error('No cloud forecast saved for this place (offline)');
  if (!profilePending.has(k)) {
    const url = forecastURL([p], null, PROFILE_HOURLY) + '&wind_speed_unit=ms';
    profilePending.set(k, getJSON(url, signal).then(async body => {
      const f = list(body)[0];
      if (!Array.isArray(f?.hourly?.time)) throw new Error('Open-Meteo returned no cloud forecast');
      const value = { format: FORMAT, place: p, elevation: f.elevation, fetched: Date.now(), time: f.hourly.time, ...series(f.hourly, PROFILE_HOURLY) };
      await store(k, value, { cacheName: WEATHER_PROFILE_CACHE, keep: 12 });
      return value;
    }).finally(() => profilePending.delete(k)));
  }
  try { return { ...await profilePending.get(k), stale: false }; }
  catch (error) { if (cached && !signal?.aborted) return { ...cached, stale: true, error: error.message }; throw error; }
}

// A profile whose cover and precipitation are those of a forecast, where it has
// them: the clouds' heights of one, their amounts of the other.
export function profileWithForecast(profile, forecast) {
  const at = new Map(forecast.time.map((s, i) => [s, i]));
  return { ...profile, ...Object.fromEntries(['cloudLow', 'cloudMid', 'cloudHigh', 'precipitation'].map(name => [name, profile.time.map((s, i) => forecast[name]?.[at.get(s)] ?? profile[name]?.[i] ?? null)])) };
}

// --- Refraction: the air's temperature from the sea (or ground) surface
// up, for refraction.js's ray tracing. Near the horizon the light grazes the
// surface one horizon distance away (√(2·eye·R) with refraction, ~90 km
// from 530 m), where the surface layer bends it most (mirages over a sea
// warmer or colder than the air). So the surface layer comes from 8 points
// that far around the eye: the surface (sea or ground skin) temperature,
// air at 2, 80, 120 and 180 m and the sea-level pressure; above them the
// eye's pressure levels (loadCloudProfile), then the standard atmosphere.
const SURFACE_HOURLY = { skin: 'surface_temperature', t2: 'temperature_2m', t80: 'temperature_80m', t120: 'temperature_120m', t180: 'temperature_180m', msl: 'pressure_msl' };
export const surfaceDistance = eye => Math.max(2000, Math.min(150000, 3860 * Math.sqrt(Math.max(0, eye))));
const destination = ([lat, lon], az, d) => {
  const R = 6371000, f = lat * Math.PI / 180, t = az * Math.PI / 180, c = d / R;
  const f2 = Math.asin(Math.sin(f) * Math.cos(c) + Math.cos(f) * Math.sin(c) * Math.cos(t));
  return [f2 * 180 / Math.PI, lon + Math.atan2(Math.sin(t) * Math.sin(c) * Math.cos(f), Math.cos(c) - Math.sin(f) * Math.sin(f2)) * 180 / Math.PI];
};
const surfacePending = new Map();
export async function loadSurfaceLayer([lat, lon], eye = 0, { maxAge = HOUR, offline = false, signal } = {}) {
  const p = [round(lat, .05), round(lon, .05)].map(v => +v.toFixed(2)), d = Math.round(surfaceDistance(eye) / 5000) * 5000, k = `surface/${p.join(',')},${d}`;
  const cached = await readCached(k, WEATHER_PROFILE_CACHE);
  const age = cached ? Date.now() - cached.fetched : Infinity;
  if (cached && (age < maxAge || isOffline(offline))) return { ...cached, stale: age >= maxAge };
  if (isOffline(offline)) throw new Error('No surface forecast saved for this place (offline)');
  if (!surfacePending.has(k)) {
    const points = Array.from({ length: 8 }, (_, i) => destination(p, i * 45, d));
    surfacePending.set(k, getJSON(forecastURL(points, null, SURFACE_HOURLY), signal).then(async body => {
      const fs = list(body);
      if (fs.length !== 8 || fs.some(f => !Array.isArray(f?.hourly?.time))) throw new Error('Open-Meteo returned no surface forecast');
      const value = { format: FORMAT, place: p, distance: d, fetched: Date.now(), time: fs[0].hourly.time,
        points: fs.map((f, i) => ({ az: i * 45, elevation: f.elevation, ...series(f.hourly, SURFACE_HOURLY) })) };
      await store(k, value, { cacheName: WEATHER_PROFILE_CACHE, keep: 12 });
      return value;
    }).finally(() => surfacePending.delete(k)));
  }
  try { return { ...await surfacePending.get(k), stale: false }; }
  catch (error) { if (cached && !signal?.aborted) return { ...cached, stale: true, error: error.message }; throw error; }
}
// Thermal roughness length of the sea surface (m): the log profile between
// the skin and 2 m.
const SEA_Z0 = 1e-3;
// A refraction profile source (refraction.js setWeatherRefraction) from the
// surface layer and, if loaded, the eye's pressure-level profile: profiles
// at the forecast hour nearest a time, toward a sector (REFRACTION_SECTORS
// around the eye; null: all directions alike), or null outside the
// forecast's hours. Points are weighted by direction (the two nearest a
// sector's centre); their fields are averaged, the skin temperature over
// the sea points only, and the surface is the sea when most of the weight
// is (else the mean ground, with no skin layer).
export function refractionSource(surface, profile = null) {
  const cache = new Map();
  const at = (date) => surface.time.indexOf(Math.round(+date / HOUR) * 3600);
  return {
    place: surface.place,
    profile(date, sector) {
      const i = at(date);
      if (i < 0) return null;
      const key = `${i}:${sector}`;
      if (cache.has(key)) return cache.get(key);
      const parts = surface.points.map((pt) => {
        let w = 1;
        if (sector != null) { const az = sector * 360 / REFRACTION_SECTORS, d = Math.abs(((az - pt.az + 540) % 360) - 180); w = Math.max(0, 1 - d / 45); }
        return { pt, w, sea: (pt.elevation ?? 0) < 20 };
      }).filter(x => x.w > 0 && x.pt.t2?.[i] != null);
      const wsum = parts.reduce((s, x) => s + x.w, 0);
      if (!wsum) { cache.set(key, null); return null; }
      const seaShare = parts.reduce((s, x) => s + (x.sea ? x.w : 0), 0) / wsum;
      const mean = (name, only = null) => { let s = 0, w = 0; for (const x of parts) { const v = x.pt[name]?.[i]; if (v != null && (!only || only(x))) { s += v * x.w; w += x.w; } } return w ? s / w : null; };
      const sea = seaShare > 0.5, ground = sea ? 0 : parts.reduce((s, x) => s + (x.pt.elevation ?? 0) * x.w, 0) / wsum, nodes = [];
      const skin = sea ? mean('skin', x => x.sea) : null;
      if (skin != null) nodes.push({ z: 0, T: skin + 273.15 });
      for (const [h, name] of [[2, 't2'], [80, 't80'], [120, 't120'], [180, 't180']]) { const v = mean(name); if (v != null) nodes.push({ z: ground + h, T: v + 273.15 }); }
      const msl = mean('msl') ?? 1013.25;
      // The eye's pressure levels above the surface layer.
      const j = profile?.time ? profile.time.indexOf(surface.time[i]) : -1, top = nodes.length ? nodes[nodes.length - 1].z : 0;
      if (j >= 0) for (const l of LEVELS) {
        const z = profile[`z${l}`]?.[j], T = profile[`t${l}`]?.[j];
        if (z != null && T != null && z > top + 50) nodes.push({ z, T: T + 273.15 });
      }
      nodes.sort((a, b) => a.z - b.z);
      if (!nodes.length) { cache.set(key, null); return null; }
      const layer = nodes[0].z === 0 && nodes[1]?.z === 2;
      const temperature = z => {
        if (z <= nodes[0].z) return nodes[0].T + 0.0065 * (nodes[0].z - z);
        if (layer && z < 2) return nodes[0].T + (nodes[1].T - nodes[0].T) * Math.log1p(z / SEA_Z0) / Math.log1p(2 / SEA_Z0);
        const last = nodes[nodes.length - 1];
        if (z >= last.z) return z >= 12000 || last.z >= 12000 ? upperTemperature(Math.max(z, 11000)) : last.T + (upperTemperature(12000) - last.T) * (z - last.z) / (12000 - last.z);
        let k = 0; while (nodes[k + 1].z < z) k++;
        const a = nodes[k], b = nodes[k + 1];
        // Logarithmic in height within the surface layer, linear above.
        const f = a.z > 0 && b.z <= 400 ? Math.log(z / a.z) / Math.log(b.z / a.z) : (z - a.z) / (b.z - a.z);
        return a.T + (b.T - a.T) * f;
      };
      const value = { key: `wx:${surface.place.join(',')}:${surface.time[i]}:${sector}:${j >= 0 ? 'p' : ''}`, seaPressure: msl, temperature, nodes, sea: seaShare };
      cache.set(key, value);
      return value;
    },
  };
}

// Cloud kinds, by layer and conditions (see cloudLayersAt). tau: typical
// vertical optical depth (two-stream transmission and the drawn opacity).
// Reserve the displayed 100% for actual full coverage, rather than rounding
// a broken 99.5% layer up to overcast.
export const cloudCoverPercent = cover => cover >= 1 ? 100 : Math.max(0, Math.min(99, Math.round(cover * 100)));
export const CLOUD_KINDS = {
  cumulus: { tau: 15 }, cumulonimbus: { tau: 80 }, stratocumulus: { tau: 10 }, stratus: { tau: 15 }, nimbostratus: { tau: 40 },
  altocumulus: { tau: 6 }, altostratus: { tau: 8 }, cirrus: { tau: 0.6 }, cirrostratus: { tau: 1.2 },
};
// Wind (m/s, toward east and north) at the level nearest a height.
function windAt(profile, i, h) {
  let best = WIND_LEVELS[0], d = Infinity;
  for (const l of WIND_LEVELS) { const z = profile[`z${l}`]?.[i]; if (z != null && Math.abs(z - h) < d) { d = Math.abs(z - h); best = l; } }
  const speed = profile[`ws${best}`]?.[i] ?? 0, from = (profile[`wd${best}`]?.[i] ?? 0) * Math.PI / 180;
  return { level: best, wind: [-speed * Math.sin(from), -speed * Math.cos(from)] };
}
// Cloud layers ({ base, top (m above sea level), cover 0–1, kind, wind,
// level }) at the hour nearest `date`, lowest first. From the profile:
// runs of levels with ≥ 10 % cloud (above the ground) make a layer, its
// cover the largest of its levels; low (base below 2500 m and below 2 km
// over the ground), middle (below 6000 m) or high. The kind (cloudKind)
// follows from the band, the cover, the depth and, where the profile has
// temperatures, the layer's stability, whether an inversion caps it and
// whether it is cold enough to be ice.
// Without a profile, `forecast` (a point forecast) gives three layers at
// typical heights from its low, middle and high cover. Null if neither
// covers the time.
export function cloudLayersAt(profile, forecast, date, ground = 0) {
  const t = Math.round(+date / HOUR) * 3600;
  const at = f => { if (!f?.time?.length) return -1; const i = f.time.indexOf(t); return i; };
  const i = at(profile);
  if (i < 0) {
    const j = at(forecast);
    if (j < 0) return null;
    const c = name => Math.max(0, Math.min(1, (forecast[name]?.[j] ?? 0) / 100));
    const out = [];
    if (c('cloudLow') >= .05) out.push({ base: ground + 800, top: ground + 1600, cover: c('cloudLow'), kind: (forecast.precipitation?.[j] ?? 0) >= .5 ? 'nimbostratus' : c('cloudLow') >= .8 ? 'stratus' : 'stratocumulus' });
    if (c('cloudMid') >= .05) out.push({ base: Math.max(ground + 2000, 3500), top: Math.max(ground + 3500, 5000), cover: c('cloudMid'), kind: c('cloudMid') >= .8 ? 'altostratus' : 'altocumulus' });
    if (c('cloudHigh') >= .05) out.push({ base: 8000, top: 9500, cover: c('cloudHigh'), kind: c('cloudHigh') >= .8 ? 'cirrostratus' : 'cirrus' });
    return out.map(l => ({ ...l, wind: [0, 0], level: null }));
  }
  // Every level above sea level counts: under a summit's eye the valleys'
  // clouds lie below it (a sea of clouds). ground0, the lower of the eye's and
  // the point's ground, only sets where low clouds end.
  const ground0 = Math.min(ground, profile.elevation ?? ground) - 50;
  const levels = LEVELS.map(l => ({ z: profile[`z${l}`]?.[i], c: (profile[`cc${l}`]?.[i] ?? 0) / 100, t: profile[`t${l}`]?.[i] ?? null })).filter(v => v.z != null && v.z > 0).sort((a, b) => a.z - b.z);
  // Runs of cloudy levels, split where they cross from low to middle or
  // middle to high, so a deep system becomes stratus under altostratus
  // under cirrostratus.
  const lowTop = Math.max(2500, ground0 + 2000), band = z => z < lowTop ? 0 : z < 6000 ? 1 : 2, layers = [];
  for (let k = 0; k < levels.length; k++) {
    if (levels[k].c < .1) continue;
    let e = k; while (e + 1 < levels.length && levels[e + 1].c >= .1 && band(levels[e + 1].z) === band(levels[k].z)) e++;
    const b = band(levels[k].z), floor = [-Infinity, lowTop, 6000][b], ceiling = [lowTop, 6000, Infinity][b];
    const base = Math.max(floor, k ? (levels[k - 1].z + levels[k].z) / 2 : Math.max(0, levels[k].z - 150));
    const top = Math.min(ceiling, e + 1 < levels.length ? (levels[e].z + levels[e + 1].z) / 2 : levels[e].z + 500);
    // Depth of the run's core (levels with at least half its largest cover):
    // a weakly cloudy level at either end must not make a thin deck deep.
    const cover = Math.min(1, Math.max(...levels.slice(k, e + 1).map(v => v.c))), core = [];
    for (let j = k; j <= e; j++) if (levels[j].c >= cover / 2) core.push(j);
    const ka = core[0], ea = core[core.length - 1];
    const depth = Math.min(top, ea < e ? (levels[ea].z + levels[ea + 1].z) / 2 : top) - Math.max(base, ka > k ? (levels[ka - 1].z + levels[ka].z) / 2 : base);
    layers.push({ base, top, cover, depth, air: airOf(levels, k, e) });
    k = e;
  }
  const cape = profile.cape?.[i] ?? 0, precipitation = profile.precipitation?.[i] ?? 0;
  let cb = profile.convectiveBase?.[i] ?? 0, ct = profile.convectiveTop?.[i] ?? 0;
  if (cb > 0 && cb < ground0) cb += ground0;
  if (ct > 0 && ct < cb) ct += ground0;
  const convective = cape >= 100 && cb > 0 && ct - cb >= 1000;
  calibrateCover(layers, profile, i, { ground0, lowTop, precipitation, convective });
  for (let k = layers.length - 1; k >= 0; k--) if (layers[k].cover < .01) layers.splice(k, 1);
  layers.sort((a, b) => a.base - b.base);
  for (const l of layers) {
    const band = l.base < lowTop ? 0 : l.base < 6000 ? 1 : 2;
    if (band === 0 && convective && l.top >= cb - 300) l.kind = ct >= 7000 && cape >= 800 ? 'cumulonimbus' : 'cumulus';
    else l.kind = cloudKind(band, l, { precipitation, ground: ground0 });
    if ((l.kind === 'cumulus' || l.kind === 'cumulonimbus') && convective) { l.base = Math.max(l.base, cb); l.top = Math.max(l.top, ct); }
    delete l.air; delete l.depth;
    Object.assign(l, windAt(profile, i, (l.base + l.top) / 2));
  }
  return layers;
}
// The pressure levels' cloud cover (diagnosed from humidity) runs well below
// the model's own low, middle and high cover in a precipitating column (ice
// clouds below 100 % relative humidity over water): 30–50 % per level under
// an overcast snowfall. So the layers keep their heights from the levels but
// take their cover from the model's: each band's combined cover (random
// overlap) is scaled to the band's forecast cover, a band the levels miss
// gets a layer at typical heights, and steady (not convective) precipitation
// leaves at most PRECIPITATION_GAP of the sky clear overhead.
const PRECIPITATION_MIN = .1, PRECIPITATION_GAP = .05;
const combined = covers => 1 - covers.reduce((a, c) => a * (1 - Math.min(1, c)), 1);
// The factor k (covers × k, each at most 1) whose combined cover is `target`.
function scaleTo(covers, target) {
  let lo = 0, hi = 1 / Math.min(...covers.filter(c => c > 0));
  for (let n = 0; n < 40; n++) { const k = (lo + hi) / 2; if (combined(covers.map(c => c * k)) < target) lo = k; else hi = k; }
  return covers.map(c => Math.min(1, c * hi));
}
function calibrateCover(layers, profile, i, { ground0, lowTop, precipitation, convective }) {
  const bandOf = l => l.base < lowTop ? 0 : l.base < 6000 ? 1 : 2;
  const typical = [[ground0 + 600, Math.min(lowTop, ground0 + 1600)], [Math.max(lowTop, 3500), Math.min(6000, Math.max(lowTop, 3500) + 1500)], [8000, 9500]];
  ['cloudLow', 'cloudMid', 'cloudHigh'].forEach((name, b) => {
    const v = profile[name]?.[i];
    if (v == null) return;
    const target = Math.max(0, Math.min(1, v / 100)), own = layers.filter(l => bandOf(l) === b && l.cover > 0);
    if (own.length) scaleTo(own.map(l => l.cover), target).forEach((c, k) => { own[k].cover = c; });
    else if (target >= .05 && typical[b][1] > typical[b][0]) layers.push({ base: typical[b][0], top: typical[b][1], cover: target, depth: typical[b][1] - typical[b][0], air: null });
  });
  if (convective || precipitation < PRECIPITATION_MIN) return;
  // The precipitating deck: the lowest band below 6 km with a layer (or a new
  // low layer), its largest layer raised until the whole sky is covered enough.
  const floor = 1 - PRECIPITATION_GAP, clear = 1 - combined(layers.map(l => l.cover));
  if (1 - clear >= floor) return;
  let deck = null;
  for (const b of [0, 1]) { const own = layers.filter(l => bandOf(l) === b); if (own.length) { deck = own.reduce((x, y) => y.cover > x.cover ? y : x); break; } }
  if (!deck) { deck = { base: typical[0][0], top: Math.max(typical[0][1], typical[0][0] + 500), cover: 0, depth: 0, air: null }; deck.depth = deck.top - deck.base; layers.push(deck); }
  const others = clear / (1 - Math.min(.999999, deck.cover));
  deck.cover = Math.min(1, 1 - PRECIPITATION_GAP / others);
}
// The air in and around a run of levels k…e: lapse rate inside (K/km, from
// the neighbours for a single level), lapse rate from its top to the level
// above (null at the top of the profile), mean and top temperature (°C).
// Null without temperatures.
function airOf(levels, k, e) {
  const run = levels.slice(k, e + 1);
  if (run.some(v => v.t == null)) return null;
  const lapse = (a, b) => a && b && a.t != null && b.t != null && b.z > a.z ? (a.t - b.t) / (b.z - a.z) * 1000 : null;
  const inside = e > k ? lapse(levels[k], levels[e]) : lapse(levels[k - 1] || levels[k], levels[e + 1] || levels[e]);
  return { lapse: inside, cap: lapse(levels[e], levels[e + 1]), mean: run.reduce((a, v) => a + v.t, 0) / run.length, top: levels[e].t };
}
// The kind of a layer (not convective) in band 0 (low), 1 (middle) or 2
// (high). With temperatures: ice (mean ≤ −30 °C, or top ≤ −38 °C) makes the
// cirrus family at any height; low layers are fair-weather cumulus where
// the layer is unstable (lapse ≥ 6.5 K/km), deep enough and broken,
// stratus where they touch the ground in stable air, stratocumulus under an
// inversion (the common grey deck, even when overcast); middle ones are
// altostratus when deep (≥ 2 km) or stable and overcast without a cap, else
// altocumulus (thin decks under an inversion, the cellular kind); warm high
// layers (mean above −20 °C) are altocumulus. Without temperatures: by cover.
export function cloudKind(band, { base, top, cover, air, depth = top - base }, { precipitation = 0, ground = 0 } = {}) {
  if (band === 0 && precipitation >= .5 && cover >= .8 && (!air || depth >= 1000)) return 'nimbostratus';
  if (!air) return band === 0 ? (cover >= .8 ? 'stratus' : 'stratocumulus') : band === 1 ? (cover >= .8 ? 'altostratus' : 'altocumulus') : (cover >= .8 ? 'cirrostratus' : 'cirrus');
  const ice = air.mean <= -30 || (air.top <= -38 && air.mean <= -25), capped = air.cap != null && air.cap < 2, stable = air.lapse != null && air.lapse < 4;
  const unstable = air.lapse != null && air.lapse >= 6.5;
  if (ice && band > 0) return cover >= .8 || depth >= 2000 ? 'cirrostratus' : 'cirrus';
  if (band === 0) {
    if (unstable && !capped && depth >= 500 && cover < .7) return 'cumulus';
    if (base <= ground + 250 && !unstable) return 'stratus';
    if (capped) return 'stratocumulus';
    return cover >= .8 && stable ? 'stratus' : 'stratocumulus';
  }
  if (band === 1) return depth >= 2000 || (stable && cover >= .8 && !capped) ? 'altostratus' : 'altocumulus';
  return air.mean > -20 ? 'altocumulus' : cover >= .8 || depth >= 2000 ? 'cirrostratus' : 'cirrus';
}
// Layers between forecast hours: those of the hours before and after,
// matched by group (low, middle, high; in order within a group), their
// heights, cover and wind interpolated; a layer without a partner fades its
// cover in or out. The kind is the nearer hour's.
const GROUP = { cumulus: 0, cumulonimbus: 0, stratocumulus: 0, stratus: 0, nimbostratus: 0, altocumulus: 1, altostratus: 1, cirrus: 2, cirrostratus: 2 };
export function cloudLayersSmooth(profile, forecast, date, ground = 0) {
  const t = +date, h0 = Math.floor(t / HOUR) * HOUR, f = (t - h0) / HOUR;
  const a = cloudLayersAt(profile, forecast, h0, ground), b = cloudLayersAt(profile, forecast, h0 + HOUR, ground);
  if (!a || !b) return a || b;
  const out = [], lerp = (x, y) => x + (y - x) * f;
  for (const g of [0, 1, 2]) {
    const la = a.filter(l => GROUP[l.kind] === g), lb = b.filter(l => GROUP[l.kind] === g);
    for (let k = 0; k < Math.max(la.length, lb.length); k++) {
      const x = la[k], y = lb[k];
      if (x && y) out.push({ ...(f < .5 ? x : y), base: lerp(x.base, y.base), top: lerp(x.top, y.top), cover: lerp(x.cover, y.cover), wind: [lerp(x.wind[0], y.wind[0]), lerp(x.wind[1], y.wind[1])] });
      else if (x) out.push({ ...x, cover: x.cover * (1 - f) });
      else out.push({ ...y, cover: y.cover * f });
    }
  }
  return out.filter(l => l.cover > .01).sort((p, q) => p.base - q.base);
}

// How far the wind at each level has carried the air (metres, east and
// north) since the profile began, at a moment: the integral of the hourly
// winds, so the cloud pattern drifts smoothly across hours.
export function cloudDrift(profile, date) {
  const t = +date / 1000, out = {};
  for (const l of WIND_LEVELS) {
    let e = 0, n = 0;
    const times = profile?.time || [];
    for (let k = 0; k + 1 < times.length && times[k] < t; k++) {
      const dt = Math.min(times[k + 1], t) - times[k], s = profile[`ws${l}`]?.[k] ?? 0, from = (profile[`wd${l}`]?.[k] ?? 0) * Math.PI / 180;
      e -= s * Math.sin(from) * dt; n -= s * Math.cos(from) * dt;
    }
    out[l] = [e, n];
  }
  return out;
}

// Index and fraction of a time (seconds) in a series, or null outside it.
function bracket(times, t) {
  const n = times.length;
  if (!n || t < times[0] || t > times[n - 1]) return null;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
  const span = times[hi] - times[lo];
  return { i: lo, j: hi, f: span > 0 ? (t - times[lo]) / span : 0 };
}
const lerp = (a, b, f) => a == null ? b : b == null ? a : a + (b - a) * f;

// Whether a weather code is of fog: 1 or 0, or null without a code.
export const fogCode = code => Number.isFinite(code) ? +(code === 45 || code === 48) : null;
// The weather at a moment (Date or ms): continuous values interpolated
// between hours; precipitation, its probability, the weather code and
// day/night from the hour that contains it (Open-Meteo's precipitation is
// the sum over the preceding hour). Null outside the forecast.
export function forecastAt(forecast, date) {
  const t = +date / 1000, b = forecast && bracket(forecast.time, t);
  if (!b) return null;
  const out = { time: t };
  for (const name of CONTINUOUS) out[name] = lerp(forecast[name]?.[b.i] ?? null, forecast[name]?.[b.j] ?? null, b.f);
  const hour = t > forecast.time[b.i] ? b.j : b.i;
  for (const name of ['rain', 'showers', 'precipitation', 'precipitationProbability', 'code', 'day', 'snowfall']) out[name] = forecast[name]?.[hour] ?? null;
  // Whether the code is of fog comes and goes with the visibility, not at once.
  const before = fogCode(forecast.code?.[b.i]), after = fogCode(forecast.code?.[b.j]);
  out.foggy = lerp(before ?? after, after ?? before, b.f);
  const from = forecast.windDirection?.[b.i], to = forecast.windDirection?.[b.j];
  out.windDirection = from == null ? to ?? null : to == null ? from : (from + (((to - from + 540) % 360) - 180) * b.f + 360) % 360;
  const a = forecast.air && bracket(forecast.air.time, t);
  for (const name of AIR_FIELDS) out[name] = a && forecast.air[name] ? lerp(forecast.air[name][a.i] ?? null, forecast.air[name][a.j] ?? null, a.f) : null;
  out.uv = uvAtElevation(out.uv, forecast);
  return out;
}
// The UV index grows about 8 % per kilometre of height (less air above;
// WHO: 10–12 %). Open-Meteo's index is for its model's ground, taken here as
// the air-quality model's terrain (the only ground height it reports); a
// forecast without it is left as it is.
const UV_PER_KM = 0.08;
function uvAtElevation(uv, forecast) {
  const ground = forecast.air?.ground;
  if (uv == null || !Number.isFinite(ground) || !Number.isFinite(forecast.elevation)) return uv;
  return uv * (1 + UV_PER_KM * Math.max(0, forecast.elevation - ground) / 1000);
}
// The air at an hour of the forecast (seconds), or null.
function airHour(forecast, t) {
  const i = forecast.air?.time?.indexOf(t) ?? -1;
  if (i < 0) return null;
  return Object.fromEntries(AIR_FIELDS.map(name => [name, forecast.air[name]?.[i] ?? null]));
}

// The forecast's hours from a moment on (every `step` hours), for strips.
export function forecastHours(forecast, from = Date.now(), { hours = 48, step = 1 } = {}) {
  const t0 = Math.floor(+from / HOUR) * 3600, out = [];
  for (let i = 0; i < forecast.time.length && out.length * step < hours; i++) {
    const t = forecast.time[i];
    if (t < t0 || Math.round((t - t0) / 3600) % step) continue;
    const row = { time: t };
    for (const name of Object.keys(HOURLY)) row[name] = forecast[name]?.[i] ?? null;
    row.uv = uvAtElevation(row.uv, forecast);
    Object.assign(row, airHour(forecast, t) || Object.fromEntries(AIR_FIELDS.map(name => [name, null])));
    // Precipitation over the step, not just its last hour.
    if (step > 1) row.precipitation = forecast.precipitation.slice(Math.max(0, i - step + 1), i + 1).reduce((s, v) => s + (v || 0), 0);
    out.push(row);
  }
  return out;
}

// The atmosphere settings (atmosphere.js) for a moment of the forecast:
// station pressure, 2 m temperature and humidity, and the aerosol setting
// that reproduces CAMS's optical depth. CAMS's depth is the column above the
// ground of its model cell (already swollen by the humidity), taken here as
// the point's terrain, capped at 1500 m since CAMS's coarse cells smooth the
// mountains away: the setting is that column brought to sea level, without
// the growth that atmosphere.js adds back. Null outside the forecast.
export function atmosphereFromForecast(forecast, date) {
  const w = forecastAt(forecast, date);
  if (!w || w.temperature == null) return null;
  const humidity = Math.max(0, Math.min(100, w.humidity ?? 40));
  const settings = { temperature: w.temperature, humidity, pressure: w.pressure ?? null };
  if (w.aod != null) {
    const ground = Math.max(0, Math.min(1500, forecast.air?.ground ?? 0));
    settings.aerosol = Math.max(0, Math.min(5, w.aod * Math.exp(ground / 1500) / (AEROSOL_DEPTH * aerosolGrowth(humidity))));
    // Dust's share of the depth, for the haze's colour (Ångström exponent,
    // atmosphere.js): CAMS gives dust near the ground (µg/m³); ~0.6 m²/g of
    // extinction through a ~3 km dust layer makes 1.8e-3 of depth per µg/m³.
    // Rough: Saharan dust often travels above the surface layer.
    if (w.dust != null && w.aod > 0) settings.dust = Math.max(0, Math.min(1, w.dust * 1.8e-3 / w.aod));
  }
  return settings;
}
// WMO weather codes as a few kinds of sky, for symbols and words.
const CODES = [
  [0, 'clear', 'Clear'], [1, 'mostly-clear', 'Mostly clear'], [2, 'partly-cloudy', 'Partly cloudy'], [3, 'overcast', 'Overcast'],
  [45, 'fog', 'Fog'], [48, 'fog', 'Rime fog'],
  [51, 'drizzle', 'Light drizzle'], [53, 'drizzle', 'Drizzle'], [55, 'drizzle', 'Heavy drizzle'], [56, 'sleet', 'Freezing drizzle'], [57, 'sleet', 'Freezing drizzle'],
  [61, 'rain', 'Light rain'], [63, 'rain', 'Rain'], [65, 'rain', 'Heavy rain'], [66, 'sleet', 'Freezing rain'], [67, 'sleet', 'Freezing rain'],
  [71, 'snow', 'Light snow'], [73, 'snow', 'Snow'], [75, 'snow', 'Heavy snow'], [77, 'snow', 'Snow grains'],
  [80, 'showers', 'Showers'], [81, 'showers', 'Showers'], [82, 'showers', 'Violent showers'], [85, 'snow', 'Snow showers'], [86, 'snow', 'Heavy snow showers'],
  [95, 'thunder', 'Thunderstorm'], [96, 'thunder', 'Thunderstorm, hail'], [99, 'thunder', 'Thunderstorm, heavy hail'],
];
const BY_CODE = new Map(CODES.map(([code, kind, label]) => [code, { kind, label }]));
export const weatherKind = code => BY_CODE.get(code) || { kind: 'unknown', label: 'Unknown' };


// UV index bands (WHO): level 0–4 with the WHO colours.
const UV_BANDS = [[3, 'Low', '#3ea72d'], [6, 'Moderate', '#d8b600'], [8, 'High', '#f18b00'], [11, 'Very high', '#e53210'], [Infinity, 'Extreme', '#8e44ad']];
export function uvLevel(uv) {
  if (uv == null) return null;
  const level = UV_BANDS.findIndex(([below]) => Math.round(uv) < below);
  return { level, label: UV_BANDS[level][1], colour: UV_BANDS[level][2] };
}
// European air quality index bands (EEA): level 0–5 with the EEA colours.
const AQI_BANDS = [[20, 'Good', '#50f0e6'], [40, 'Fair', '#50ccaa'], [60, 'Moderate', '#d8c200'], [80, 'Poor', '#ff5050'], [100, 'Very poor', '#960032'], [Infinity, 'Extremely poor', '#7d2181']];
export function airLevel(aqi) {
  if (aqi == null) return null;
  const level = AQI_BANDS.findIndex(([below]) => aqi < below);
  return { level, label: AQI_BANDS[level][1], colour: AQI_BANDS[level][2] };
}
// The pollutants (µg/m³) of a forecastAt / forecastHours row, worst sub-index
// first; `main` is the one that sets the index.
export const POLLUTANTS = [['pm25', 'aqiPm25', 'PM2.5'], ['pm10', 'aqiPm10', 'PM10'], ['no2', 'aqiNo2', 'NO₂'], ['o3', 'aqiO3', 'O₃'], ['so2', 'aqiSo2', 'SO₂']];
export function pollutants(w) {
  const list = POLLUTANTS.filter(([value]) => w?.[value] != null).map(([value, index, label]) => ({ label, value: w[value], index: w[index] ?? null }));
  list.sort((a, b) => (b.index ?? -1) - (a.index ?? -1));
  return { list, main: list[0]?.index != null ? list[0].label : null };
}
// Wind chill (°C; Environment Canada / NWS 2001) for air at t °C and wind
// (km/h, at face height); only below 10 °C with some wind, else t itself.
export function windChill(t, wind) {
  if (t == null || t > 10 || wind == null || wind < 4.8) return t;
  const v = wind ** 0.16;
  return 13.12 + 0.6215 * t - 11.37 * v + 0.3965 * t * v;
}
// How warm or cold it feels: the forecast's apparent temperature (humidity,
// wind, sunshine), else the air temperature; with `airflow` (km/h: riding
// speed) the wind chill of wind + airflow when that is colder.
export function feelsLike(w, { airflow = 0 } = {}) {
  if (!w || w.temperature == null) return null;
  const apparent = w.apparent ?? w.temperature;
  return airflow > 0 ? Math.min(apparent, windChill(w.temperature, (w.wind ?? 0) + airflow)) : apparent;
}

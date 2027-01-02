// The weather of the past at a place, from Open-Meteo's archives: what was forecast
// at a moment gone by, and the days since 1961 as ECMWF's reanalysis ERA5 has
// them. As weather.js, the only other place that knows the provider. For Aer.
import { PLACE_MODELS, HOURLY, COMPARED, WEATHER_ATTRIBUTION, getJSON, series, placeKey, readCached, store, weatherOffline } from './weather.js';
import { terrainAdjuster } from './terraintemperature.js';

const HOUR = 36e5, DAY = 24 * HOUR, FORMAT = 1, CACHE = 'imks-data-weather-past', KEEP = 30;
const round = x => Math.round(x * 100) / 100, iso = t => new Date(t).toISOString().slice(0, 16);
export { WEATHER_ATTRIBUTION };

// --- What the archives have ---
// RUNS: every run of every model on its own, so that what was known then can be told
// exactly. ECMWF: the same, of ECMWF's IFS alone. STITCHED: no runs, only the
// first hours of each one after the other: every hour as it was forecast shortly before.
export const PAST_SINCE = { runs: Date.UTC(2026, 3, 3, 12), ecmwf: Date.UTC(2024, 2, 15, 12), stitched: Date.UTC(2017, 0, 1) };
export const pastKind = at => Object.keys(PAST_SINCE).find(kind => at >= PAST_SINCE[kind]) ?? null;
// Hours between the starts of a model's runs that are archived, and from the start until
// Open-Meteo has the forecast (its own report of 1 January 2027, rounded up). `long`:
// between the runs that go further ahead, which continue the others, as they do in the present.
const MODELS = {
  meteoswiss_icon_ch1: { every: 3, delay: 2 }, meteofrance_arome_france_hd: { every: 3, delay: 4.25 }, meteoswiss_icon_ch2: { every: 6, delay: 3 }, italia_meteo_arpae_icon_2i: { every: 12, delay: 2.5 },
  icon_d2: { every: 3, delay: 2.75 }, icon_eu: { every: 3, delay: 3, long: 6 }, ecmwf_ifs: { every: 6, delay: 6.25, long: 12 }, gfs_seamless: { every: 6, delay: 5.5 },
};
const BEST = { every: 6, delay: 6.25 };
const newest = (at, every, delay) => Math.floor((at - delay * HOUR) / (every * HOUR)) * every * HOUR;
// The runs to ask for a moment, `ids` of the models: [[start, [id]]], the newest first.
export function runsAt(at, ids = Object.keys(MODELS)) {
  const runs = new Map();
  for (const id of ids) { const { every, delay, long } = MODELS[id]; for (const run of new Set([every, long ?? every].map(h => newest(at, h, delay)))) runs.set(run, [...runs.get(run) ?? [], id]); }
  return [...runs].sort((a, b) => b[0] - a[0]);
}

// Hours from the moment on.
const AHEAD = 7 * 24;
const askURL = (host, place, hourly, models, more) => `https://${host}.open-meteo.com/v1/forecast?${new URLSearchParams({ latitude: place[0].toFixed(4), longitude: place[1].toFixed(4), hourly: Object.values(hourly).join(','), models: models.join(','), timezone: 'GMT', timeformat: 'unixtime', ...more })}`;
// At most a few at once: more are refused.
async function inTurn(jobs, most = 3) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: most }, async () => { while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); } }));
  return out;
}
const sleep = ms => new Promise(done => setTimeout(done, ms));
async function patient(url) {
  for (let tries = 0; ; tries++) try { return await getJSON(url); } catch (error) { if (tries === 2 || !/concurrent/i.test(error.message)) throw error; await sleep(1500 * (tries + 1)); }
}
// The archive has not that run, or the model not this place.
const missing = error => error.status === 400 && /not available|no data/i.test(error.message);
// The values of some models in an answer: { id: { series } }. Without the name of the model where only one was asked.
function valuesOf(hourly, ids, names) {
  return Object.fromEntries(ids.map(id => [id, Object.fromEntries(Object.entries(names).map(([ours, theirs]) => [ours, hourly[`${theirs}_${id}`] ?? (ids.length === 1 ? hourly[theirs] : undefined)]).filter(([, list]) => list?.some(Number.isFinite)))]).filter(([, own]) => own.temperature));
}
// Onto the hours `time`: what is not there yet.
function fill(own, time, got, values) {
  const at = new Map(got.map((s, i) => [s, i]));
  for (const [name, list] of Object.entries(values)) { const mine = own[name] ??= Array(time.length).fill(null); time.forEach((s, i) => { mine[i] ??= list[at.get(s)] ?? null; }); }
}
const withTemperature = models => Object.fromEntries(Object.entries(models).filter(([, own]) => own.temperature?.some(Number.isFinite)));

// One run of some models; where a run is missing (a model's list is refused whole), one model at a time, or the run before.
async function runOf(place, run, ids, hourly) {
  const ask = (ids, run) => patient(askURL('single-runs-api', place, hourly, ids, { run: iso(run), forecast_days: 8 })).then(body => ({ run, elevation: body.elevation, time: body.hourly.time, models: valuesOf(body.hourly, ids, hourly) }));
  // Where only one of them covers the place, the answer does not say which.
  try { const got = await ask(ids, run); if (Object.keys(got.models).length) return [got]; } catch (error) { if (!missing(error)) throw error; }
  const out = [];
  for (const id of ids) for (let back = ids.length > 1 ? 0 : 1; back <= 2; back++) try { out.push(await ask([id], run - back * (MODELS[id] ?? BEST).every * HOUR)); break; } catch (error) { if (!missing(error)) throw error; if (/no data/i.test(error.message)) break; }
  return out;
}

// What was forecast at [lat, lon] at the moment `at` (ms), from that hour on:
// { kind, runs: [first, last start] | null, base, all }, where `base` is as loadForecast's
// answer and `all` as loadModels's, both for withMedian. Kept on the device: it never changes.
export async function loadPastForecast([lat, lon], at) {
  const hour = Math.floor(at / HOUR) * HOUR, kind = pastKind(hour), k = `${placeKey(lat, lon)},${hour / HOUR}`;
  if (!kind) throw new Error('No forecasts archived so far back');
  const kept = await readCached(k, CACHE); if (kept) return kept;
  if (weatherOffline()) throw new Error('No forecast saved for this moment (offline)');
  const place = [round(lat), round(lon)], time = Array.from({ length: AHEAD }, (_, i) => hour / 1000 + i * 3600), models = {}, best = {}, used = [];
  let elevation;
  const take = parts => { for (const { run, elevation: e, time: when, models: own } of parts) { elevation ??= e; for (const [id, values] of Object.entries(own)) { const first = !models[id]; fill(models[id] ??= {}, time, when, values); if (first) used.push(run); } } };
  if (kind === 'stitched') {
    const days = { start_date: iso(hour).slice(0, 10), end_date: iso(hour + AHEAD * HOUR).slice(0, 10) }, modern = hour >= Date.UTC(2022, 10, 25), ids = modern ? PLACE_MODELS.map(m => m.id) : ['ecmwf_ifs'];
    const [own, all] = await inTurn([() => patient(askURL('historical-forecast-api', place, HOURLY, [modern ? 'best_match' : 'ecmwf_ifs'], days)), () => modern ? patient(askURL('historical-forecast-api', place, COMPARED, ids, days)) : null]);
    elevation = own.elevation; fill(best, time, own.hourly.time, series(own.hourly, HOURLY));
    if (!all) models.ecmwf_ifs = { ...best };
    if (all) for (const [id, values] of Object.entries(valuesOf(all.hourly, ids, COMPARED))) fill(models[id] = {}, time, all.hourly.time, values);
  } else {
    const whole = kind === 'ecmwf', groups = runsAt(hour, whole ? ['ecmwf_ifs'] : undefined);
    const jobs = groups.map(([run, ids]) => () => runOf(place, run, ids, whole ? HOURLY : COMPARED));
    // The rest (humidity, visibility…) is of the best model, or else of ECMWF's.
    if (!whole) jobs.push(() => runOf(place, newest(hour, BEST.every, BEST.delay), ['best_match'], HOURLY).then(parts => parts.length ? parts : runOf(place, newest(hour, 12, 6.25), ['ecmwf_ifs'], HOURLY)));
    const answers = await inTurn(jobs), rest = whole ? [] : answers.pop();
    for (const { time: when, elevation: e, models: own } of rest) for (const values of Object.values(own)) { elevation ??= e; fill(best, time, when, values); }
    answers.forEach(take);
    if (whole) Object.assign(best, models.ecmwf_ifs);
  }
  if (!best.temperature?.some(Number.isFinite)) throw new Error('No forecast archived for this moment');
  for (const name of Object.keys(HOURLY)) best[name] ??= Array(time.length).fill(null);
  const value = { format: FORMAT, kind, runs: used.length ? [Math.min(...used), Math.max(...used)] : null,
    base: { format: FORMAT, place, elevation, fetched: hour, provider: 'Open-Meteo', model: 'best match', time, ...best, air: null }, all: { fetched: hour, time, models: withTemperature(models) } };
  store(k, value, { cacheName: CACHE, keep: KEEP });
  return value;
}

// --- The climate: every day since 1961 ---
// ERA5 (temperature and humidity of ERA5-Land, 9 km, brought to the place's height; rain 25 km).
// { at, since (day), elevation, high, low (°C), rain (mm), humidity? (%) }, one value a day of the place's own
// time; days are counted from 1970. All years of the first three count as some 520 of Open-Meteo's
// 10,000 requests a day (and 600 a minute), those of the humidity as 170 more, asked only when wanted
// (`withHumidity`). Kept for good, and only the last months are asked again. In one request
// they may take minutes, and count even when no answer comes: so ten years at a time, each part
// kept as it comes, and what failed is taken up where it stopped.
const CLIMATE_CACHE = 'imks-data-climate', CLIMATE_KEEP = 40, PARTS_CACHE = 'imks-data-climate-parts', PARTS_KEEP = 32, SINCE = Date.UTC(1960, 11, 1) / DAY /* the winter of 1961 is whole */, LATE = 6, AGAIN = 30 * DAY;
const DAILY = { high: 'temperature_2m_max', low: 'temperature_2m_min', rain: 'precipitation_sum' }, HUMIDITY = { humidity: 'relative_humidity_2m_mean' };
const dayText = day => new Date(day * DAY).toISOString().slice(0, 10);
// [first, last day] of each ten years (from a year ending in 1, the first with up to a year more), the latest first.
export function partsOf(from, until) {
  const out = [], start = year => Date.UTC(year, 0, 1) / DAY;
  for (let first = from; first <= until;) { let next = Math.ceil(new Date(first * DAY).getUTCFullYear() / 10) * 10 + 1; if (start(next) - first < 366) next += 10; const last = Math.min(until, start(next) - 1); out.push([first, last]); first = last + 1; }
  return out.reverse();
}
// The series `names` from a day until another: { elevation, and each of them }. No further part is asked
// once one has failed or `signal` is aborted; those on their way are still waited for, and kept.
async function daysFrom(at, from, until, names, { signal, progress } = {}) {
  const [lat, lon] = at.split(',').map(Number), parts = partsOf(from, until), got = []; let done = 0, failed = null;
  const ask = async ([first, last]) => {
    const k = `${at},${dayText(first)},${dayText(last)},${Object.keys(names).join('-')}`, kept = await readCached(k, PARTS_CACHE); if (kept) return kept;
    const url = `https://archive-api.open-meteo.com/v1/archive?${new URLSearchParams({ latitude: round(lat).toFixed(4), longitude: round(lon).toFixed(4), start_date: dayText(first), end_date: dayText(last), daily: Object.values(names).join(','), models: 'era5_seamless', timezone: 'auto' })}`;
    let body;
    // Once more where no answer came; a refusal (429…) is one.
    try { body = await getJSON(url, undefined, 30e3); } catch (error) { if (failed || signal?.aborted || error.status >= 400 && error.status < 500) throw error; body = await getJSON(url, undefined, 45e3); }
    const time = body.daily?.time;
    if (time?.length !== last - first + 1 || Date.parse(time[0]) / DAY !== first) throw new Error('Open-Meteo returned no climate');
    const part = { format: FORMAT, elevation: body.elevation, ...Object.fromEntries(Object.entries(names).map(([ours, theirs]) => [ours, body.daily[theirs]])) };
    await store(k, part, { cacheName: PARTS_CACHE, keep: PARTS_KEEP });
    return part;
  };
  await inTurn(parts.map((part, i) => async () => {
    if (failed || signal?.aborted) return;
    try { got[i] = await ask(part); progress?.(++done, parts.length); } catch (error) { failed ??= error; }
  }));
  if (failed) throw failed;
  signal?.throwIfAborted();
  got.reverse();
  return { elevation: got[0].elevation, ...Object.fromEntries(Object.keys(names).map(name => [name, got.flatMap(part => part[name])])) };
}
const keepClimate = ({ at, ...value }) => store(`climate-${at}`, value, { cacheName: CLIMATE_CACHE, keep: CLIMATE_KEEP });
// The climate kept for a place within CLOSE km, or in the same square of ERA5-Land (a tenth of a degree),
// is that of this one too, brought to its height as Open-Meteo does: 6.5° a km. LEVEL: the metres of
// height under which that says little.
export const CLOSE = 2, LEVEL = 100;
const SQUARE = 10, LAPSE = .0065, WAIT = 250, WAITS = 20, PAUSE = 600;
const squareOf = ([lat, lon]) => `${Math.round(lat * SQUARE)},${Math.round(lon * SQUARE)}`;
async function keptNear([lat, lon]) {
  const own = placeKey(lat, lon), places = [];
  try { for (const { url } of await (await caches.open(CLIMATE_CACHE)).keys()) { const at = decodeURIComponent(url).match(/climate-(-?[\d.]+,-?[\d.]+)$/)?.[1]; if (at) places.push(at); } } catch { /* nothing kept */ }
  if (places.includes(own)) return own;
  const near = places.map(at => { const [a, b] = at.split(',').map(Number); return { at, same: squareOf([a, b]) === squareOf([lat, lon]), km: 111.2 * Math.hypot(a - lat, (b - lon) * Math.cos(lat * Math.PI / 180)) }; }).filter(p => p.same || p.km <= CLOSE);
  return near.sort((p, q) => p.km - q.km)[0]?.at ?? own;
}
const atHeight = (climate, height) => {
  const by = (climate.elevation - height) * LAPSE; if (!Number.isFinite(by) || !by) return climate;
  const moved = list => list.map(v => v === null ? null : v + by);
  return { ...climate, elevation: height, high: moved(climate.high), low: moved(climate.low) };
};
// `ground()`: the height of the place, or null while it is not known. `progress(done, all)`: as the
// parts come. `signal`: aborted when they are no longer wanted.
export async function loadReanalysis(place, { ground = () => null, signal, progress } = {}) {
  const own = placeKey(...place); let at = await keptNear(place);
  // That of a place nearby serves only with the height of this one, which may still be on its way.
  if (at !== own) { for (let i = 0; i < WAITS && !Number.isFinite(ground()) && !signal?.aborted; i++) await sleep(WAIT); if (!Number.isFinite(ground())) at = own; }
  const here = climate => at === own ? climate : atHeight(climate, ground());
  // What is added later is of the place it was first asked for.
  const kept = await readCached(`climate-${at}`, CLIMATE_CACHE), now = Date.now();
  if (kept && (now - kept.fetched < AGAIN || weatherOffline())) return here({ ...kept, at });
  if (weatherOffline()) throw new Error('No climate saved for this place (offline)');
  // Who goes through several places asks nothing for those in between.
  if (!kept) { await sleep(PAUSE); signal?.throwIfAborted(); }
  // The last three months are of a first version, replaced later. What was kept earlier may begin in 1950.
  const since = kept?.since ?? SINCE, from = kept ? since + kept.high.length - 100 : since, until = Math.floor(now / DAY) - LATE, names = kept?.humidity ? { ...DAILY, ...HUMIDITY } : DAILY;
  try {
    const { elevation, ...got } = await daysFrom(at, from, until, names, { signal, progress });
    const value = { format: FORMAT, at, fetched: now, since, elevation, ...Object.fromEntries(Object.entries(got).map(([name, list]) => [name, [...kept?.[name].slice(0, from - since) ?? [], ...list]])) };
    await keepClimate(value);
    return here(value);
  } catch (error) { if (kept) return here({ ...kept, at }); throw error; }
}
// The same climate (of loadReanalysis) with its humidity.
export async function withHumidity(climate, options) {
  if (climate.humidity) return climate;
  if (weatherOffline()) throw new Error('No humidity saved for this place (offline)');
  const { humidity } = await daysFrom(climate.at, climate.since, climate.since + climate.high.length - 1, HUMIDITY, options);
  // Kept as it was asked for, not at the height of a place nearby.
  const kept = await readCached(`climate-${climate.at}`, CLIMATE_CACHE);
  if (kept?.since === climate.since && kept.high.length === humidity.length) await keepClimate({ ...kept, at: climate.at, humidity });
  return { ...climate, humidity };
}

// --- The typical temperatures of these weeks ---
// The mean highest and lowest of a day as a parabola over SPAN days from BEFORE ago, fitted to those same
// days of the last YEARS years in ERA5: a request a year, each counting as one. ERA5 has neither the valleys
// nor the summits, so it is moved by what the forecasts archived for the last MENDED years differ from it on the same days:
// the highest of the best match; the lowest, in the Alps, of IFS and GFS with terraintemperature.js,
// elsewhere also of the best match. Compared with stations in ACCURACY.md.
const TYPICAL_CACHE = 'imks-data-typical', TYPICAL_KEEP = 40, YEARS = 20, FEWEST = 15, MENDED = 2, BEFORE = 7, SPAN = 70, AHEAD_DAYS = 16;
const TYPICAL = { high: DAILY.high, low: DAILY.low }, HALF = SPAN / 2;
// The same date `back` years ago, as days from 1970.
const yearsBack = (day, back) => { const d = new Date(day * DAY); return Date.UTC(d.getUTCFullYear() - back, d.getUTCMonth(), d.getUTCDate()) / DAY; };
// The parabola c0 + c1 x + c2 x² nearest to [[x, value]].
export function parabola(rows) {
  const a = Array.from({ length: 3 }, () => [0, 0, 0, 0]);
  for (const [x, v] of rows) { const p = [1, x, x * x]; for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) a[i][j] += p[i] * p[j]; a[i][3] += p[i] * v; } }
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) if (k !== i) { const f = a[k][i] / a[i][i]; for (let j = i; j < 4; j++) a[k][j] -= f * a[i][j]; }
  return a.map((row, i) => row[3] / row[i]);
}
const mean = list => list.reduce((sum, v) => sum + v, 0) / list.length;
// What loadTypical gives, on a day: { highest, lowest }, each { value, interval } in °C as in aer/outlook.js (the
// interval is what holds 95 and 68 in 100 of such days), or null outside its days.
export function typicalOn(typical, day) {
  const k = day - typical.first; if (k < 0 || k >= SPAN) return null;
  const x = (k - HALF) / HALF, of = w => { const [a, b, c] = typical[w], value = a + b * x + c * x * x; return { value, interval: typical.spread[w].map(v => value + v) }; };
  return { highest: of('high'), lowest: of('low') };
}
// The highest and the lowest of each whole day from hours of IFS and GFS, corrected: Map of day → { high, low }.
function terrainDays({ hourly, utc_offset_seconds: offset = 0 }, adjust) {
  const ids = ['ecmwf_ifs', 'gfs_seamless'], days = new Map(), of = (name, i) => Object.fromEntries(ids.map(id => [id, hourly[`${name}_${id}`]?.[i] ?? null]));
  hourly.time.forEach((t, i) => {
    const warm = of('temperature_2m', i), wind = of('wind_speed_10m', i); if ([...Object.values(warm), ...Object.values(wind)].some(v => v === null)) return;
    const plain = mean(Object.values(warm)), v = plain + adjust(t, warm, wind, plain), day = Math.floor((t + offset) * 1000 / DAY), own = days.get(day) ?? { high: -Infinity, low: Infinity, n: 0 };
    own.high = Math.max(own.high, v); own.low = Math.min(own.low, v); own.n++; days.set(day, own);
  });
  return new Map([...days].filter(([, d]) => d.n >= 23));
}
const typicalHere = new Map();
// For [lat, lon] at `elevation` (of its forecast): { first (day), years: [first, last], high, low (parabolas),
// spread: { high, low } (how far from them the days go: four ends, °C) }; typicalOn
// reads it. `today`: as days from 1970. Kept for the seven weeks it serves; `adjuster`: terrainAdjuster, or that of a test.
export async function loadTypical([lat, lon], { elevation, today, signal, adjuster = terrainAdjuster } = {}) {
  const k = `typical-${placeKey(lat, lon, elevation)}`, kept = typicalHere.get(k) ?? await readCached(k, TYPICAL_CACHE);
  // Those kept at first had no spread.
  if (kept?.spread && kept.first <= today && kept.first + SPAN > today + AHEAD_DAYS) return kept;
  if (weatherOffline()) throw new Error('No typical temperatures saved for this place (offline)');
  // Who goes through several places asks nothing for those in between.
  await sleep(PAUSE); signal?.throwIfAborted();
  const first = today - BEFORE, place = { latitude: round(lat).toFixed(4), longitude: round(lon).toFixed(4), elevation: String(Math.round(elevation)) }, last = new Date(first * DAY).getUTCFullYear() - 1, years = Array.from({ length: YEARS }, (_, i) => i + 1);
  const ask = (host, path, back, more) => patient(`https://${host}.open-meteo.com/v1/${path}?${new URLSearchParams({ ...place, start_date: dayText(yearsBack(first, back)), end_date: dayText(yearsBack(first, back) + SPAN - 1), timezone: 'auto', ...more })}`);
  const daily = (host, path, back, models) => ask(host, path, back, { daily: Object.values(TYPICAL).join(','), models }).then(body => Object.fromEntries(Object.entries(TYPICAL).map(([ours, theirs]) => [ours, body.daily[theirs]])));
  // All years may be there already, for the climate's view.
  const near = await readCached(`climate-${await keptNear([lat, lon])}`, CLIMATE_CACHE), climate = near && atHeight(near, elevation), got = new Map(); let refused = null;
  const ofClimate = back => { const from = yearsBack(first, back) - climate.since, part = Object.fromEntries(['high', 'low'].map(w => [w, climate[w].slice(from, from + SPAN)])); return from >= 0 && part.high.length === SPAN ? part : null; };
  await inTurn(years.map(back => async () => {
    if (refused || signal?.aborted) return;
    try { got.set(back, climate && ofClimate(back) || await daily('archive-api', 'archive', back, 'era5_seamless')); } catch (error) { if (error.status === 429) refused = error; else console.info('Typical temperatures:', error.message); }
  }));
  signal?.throwIfAborted(); if (refused) throw refused;
  if (got.size < FEWEST) throw new Error('Too few years of typical temperatures');
  const adjust = (await adjuster([lat, lon]))?.(elevation, 0) ?? null, gaps = { high: [], low: [] };
  for (let back = 1; back <= MENDED; back++) {
    const era = got.get(back); if (!era) continue;
    const from = yearsBack(first, back), [best, hours] = await Promise.all([daily('historical-forecast-api', 'forecast', back, 'best_match'), adjust && ask('historical-forecast-api', 'forecast', back, { hourly: 'temperature_2m,wind_speed_10m', models: 'ecmwf_ifs,gfs_seamless', timeformat: 'unixtime' })]), fine = hours && terrainDays(hours, adjust);
    for (let i = 0; i < SPAN; i++) for (const w of ['high', 'low']) { const v = w === 'low' && fine ? fine.get(from + i)?.low : best[w][i]; if (Number.isFinite(v) && Number.isFinite(era[w][i])) gaps[w].push(v - era[w][i]); }
  }
  signal?.throwIfAborted();
  if (Math.min(gaps.high.length, gaps.low.length) < HALF) throw new Error('No forecasts to correct the typical temperatures by');
  const rows = Object.fromEntries(['high', 'low'].map(w => [w, [...got.values()].flatMap(year => year[w].map((v, i) => [(i - HALF) / HALF, v])).filter(([, v]) => Number.isFinite(v))])), curves = Object.fromEntries(['high', 'low'].map(w => [w, parabola(rows[w])]));
  // The spread is ERA5's own, which is about as wide as that of stations.
  const spread = w => { const [a, b, c] = curves[w], off = rows[w].map(([x, v]) => v - (a + b * x + c * x * x)).sort((p, q) => p - q); return [.025, .16, .84, .975].map(share => off[Math.round(share * (off.length - 1))]); };
  const moved = w => { const [a, ...rest] = curves[w]; return [a + mean(gaps[w]), ...rest]; };
  const value = { format: FORMAT, first, years: [last - YEARS + 1, last], high: moved('high'), low: moved('low'), spread: { high: spread('high'), low: spread('low') } };
  typicalHere.set(k, value); await store(k, value, { cacheName: TYPICAL_CACHE, keep: TYPICAL_KEEP });
  return value;
}

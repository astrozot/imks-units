// Aer's past without a browser and without a network: the runs there were at a moment,
// the archives of the stations, and the climate. node tests/aer-past.mjs
import assert from 'node:assert/strict';
import { partOf, trentinoWeek, meteostatRows, forgetAnswers } from '../aer/stations.js';
import { byDay, daysOf } from '../aer/station-records.js';
import { SEASONS, prepare, yearly, baseOf, limitsOf, periodOf, change, trendOf, smooth, periodsOf, usualPeriods } from '../aer/climate.js';
import { pastKind, runsAt, loadPastForecast, loadReanalysis, withHumidity, partsOf, loadTypical, typicalOn, parabola } from '../js/weatherpast.js';

const MINUTE = 6e4, HOUR = 36e5, DAY = 24 * HOUR, close = (a, b, e = .01) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const answer = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

// ---- The runs ----
const at = Date.UTC(2026, 9, 1, 10), known = runsAt(at);
// Delays of publication, in hours: no run may be one that was not there yet.
const DELAY = { meteoswiss_icon_ch1: 1.9, meteofrance_arome_france_hd: 4.07, meteoswiss_icon_ch2: 3, italia_meteo_arpae_icon_2i: 2.05, icon_d2: 2.7, icon_eu: 3, ecmwf_ifs: 6.1, gfs_seamless: 5.45 };
for (let t = at; t < at + DAY; t += HOUR) for (const [run, ids] of runsAt(t)) for (const id of ids) assert.ok(run + DELAY[id] * HOUR <= t, `${id} of ${new Date(run).toISOString()} at ${new Date(t).toISOString()}`);
const of = id => known.filter(([, ids]) => ids.includes(id)).map(([run]) => new Date(run).getUTCHours());
assert.deepEqual(of('meteoswiss_icon_ch1'), [6]); assert.deepEqual(of('italia_meteo_arpae_icon_2i'), [0]); assert.deepEqual(of('ecmwf_ifs'), [0]);
assert.ok(known.every(([run], i) => !i || run < known[i - 1][0]), 'the newest first');
assert.equal(new Date(runsAt(Date.UTC(2026, 9, 1, 13), ['ecmwf_ifs'])[0][0]).getUTCHours(), 6); assert.equal(runsAt(Date.UTC(2026, 9, 1, 13), ['ecmwf_ifs']).length, 2, 'a short run is continued by the long one before');
assert.equal(pastKind(at), 'runs'); assert.equal(pastKind(Date.UTC(2025, 0, 1)), 'ecmwf'); assert.equal(pastKind(Date.UTC(2020, 0, 1)), 'stitched'); assert.equal(pastKind(Date.UTC(2010, 0, 1)), null);

// ---- A forecast of the past: never a run later than the moment ----
const asked = [], real = globalThis.fetch;
const forecast = url => {
  const u = new URL(url), q = u.searchParams, ids = q.get('models').split(','), run = q.get('run') && Date.parse(`${q.get('run')}:00Z`), from = (run ?? Date.parse(`${q.get('start_date')}T00:00Z`)) / 1000; asked.push({ host: u.host.split('.')[0], run, ids });
  // ICON-D2 does not have the place: a list with it is refused, as by the real archive.
  if (ids.includes('icon_d2')) return answer({ error: true, reason: 'No data is available for this location' }, 400);
  const time = Array.from({ length: 192 }, (_, i) => from + i * 3600);
  return answer({ elevation: 70, hourly: { time, ...Object.fromEntries(q.get('hourly').split(',').flatMap(n => ids.map(id => [ids.length > 1 ? `${n}_${id}` : n, time.map(s => n === 'temperature_2m' ? (s * 1000 - (run ?? 0)) / HOUR % 100 : 1)]))) } });
};
globalThis.fetch = async url => forecast(url);
const past = await loadPastForecast([45.88, 10.84], at);
assert.equal(past.kind, 'runs'); assert.equal(past.base.time.length, 168); assert.equal(past.base.time[0], at / 1000); assert.ok(past.runs[1] <= at && asked.every(a => a.run <= at && a.host === 'single-runs-api'));
assert.ok(!past.all.models.icon_d2 && past.all.models.icon_eu && past.all.models.meteoswiss_icon_ch1, 'the models that do not have the place take none away'); close(past.all.models.meteoswiss_icon_ch1.temperature[0], 4);
asked.length = 0; const one = await loadPastForecast([45.88, 10.84], Date.UTC(2025, 5, 1, 12)); assert.equal(one.kind, 'ecmwf'); assert.deepEqual(Object.keys(one.all.models), ['ecmwf_ifs']); assert.ok(asked.every(a => a.run <= Date.UTC(2025, 5, 1, 12)));
asked.length = 0; const stitched = await loadPastForecast([45.88, 10.84], Date.UTC(2018, 5, 1, 12)); assert.equal(stitched.runs, null); assert.ok(asked.every(a => a.host === 'historical-forecast-api')); assert.equal(stitched.base.time[0], Date.UTC(2018, 5, 1, 12) / 1000);
asked.length = 0; await assert.rejects(loadPastForecast([45.88, 10.84], Date.UTC(2005, 5, 1)), /so far back/); assert.equal(asked.length, 0);
// The climate: ten years at a time, without gaps or overlaps; an answer that does not begin where asked is none.
const daysAt = url => { const q = new URL(url).searchParams, first = Date.parse(q.get('start_date')) / DAY, n = Date.parse(q.get('end_date')) / DAY - first + 1, list = f => Array.from({ length: n }, (_, i) => f(first + i)); return answer({ elevation: 70, daily: { time: list(d => new Date(d * DAY).toISOString().slice(0, 10)), ...Object.fromEntries(q.get('daily').split(',').map(name => [name, list(d => d)])) } }); };
for (const [from, until] of [[Date.UTC(1950, 0, 1) / DAY, Date.UTC(2026, 11, 27) / DAY], [Date.UTC(2020, 11, 20) / DAY, Date.UTC(2021, 0, 5) / DAY], [Date.UTC(2030, 5, 1) / DAY, Date.UTC(2031, 0, 1) / DAY]]) { const parts = partsOf(from, until).reverse(); assert.equal(parts[0][0], from); assert.equal(parts.at(-1)[1], until); assert.ok(parts.every(([a, b], i) => a <= b && b - a < 4020 && (!i || a === parts[i - 1][1] + 1))); }
{
  const SINCE = Date.UTC(1960, 11, 1) / DAY, names = []; globalThis.fetch = async url => { names.push(new URL(url).searchParams.get('daily')); return daysAt(url); };
  const old = await loadReanalysis([45.88, 10.84]); assert.equal(old.since, SINCE); for (const name of ['high', 'low', 'rain']) assert.ok(old[name].length > 24000 && old[name].every((v, i) => v === SINCE + i), name);
  assert.ok(!old.humidity && names.every(n => !/humidity/.test(n)), 'the humidity only when wanted'); names.length = 0;
  const more = await withHumidity(old); assert.ok(more.humidity.length === old.high.length && more.humidity.every((v, i) => v === SINCE + i)); assert.ok(names.every(n => n === 'relative_humidity_2m_mean'));
}
globalThis.fetch = async () => answer({ daily: { time: ['1980-01-01'] } }); await assert.rejects(loadReanalysis([46, 10]), /no climate/);
// What is kept for a place serves another a short way off or in the same square, brought to its height; not one farther, or of unknown height.
{
  const kept = new Map(), before = globalThis.caches; let asks = [];
  globalThis.caches = { open: async () => ({ match: async url => kept.get(String(url.url ?? url))?.clone(), put: async (url, r) => { kept.set(String(url), r); }, keys: async () => [...kept.keys()].map(url => ({ url })), delete: async r => kept.delete(r.url) }) };
  let broken = '', part = 0; const SINCE = Date.UTC(1960, 11, 1) / DAY, all = partsOf(SINCE, Math.floor(Date.now() / DAY) - 6).length, places = () => [...new Set(asks)];
  globalThis.fetch = async url => { const q = new URL(url).searchParams; part++; asks.push(+q.get('latitude')); return q.get('start_date') === broken ? answer({ error: true, reason: 'Minutely API request limit exceeded.' }, 429) : daysAt(url); };
  const at = (lat, lon, height) => loadReanalysis([lat, lon], { ground: () => height });
  await at(45.88, 10.84, 75); assert.equal(asks.length, all);
  const above = await at(45.888, 10.842, 470); assert.equal(asks.length, all, 'near'); close(above.high[0], SINCE - 2.6); close(above.low[9], SINCE + 9 - 2.6); assert.equal(above.rain[0], SINCE); assert.equal(above.elevation, 470);
  close((await at(45.94, 10.76, 170)).high[0], SINCE - .65); assert.equal(asks.length, all, 'the same square');
  let height = null; setTimeout(() => { height = 270; }, 300); close((await loadReanalysis([45.9, 10.8], { ground: () => height })).high[0], SINCE - 1.3); assert.equal(asks.length, all, 'a height that comes later');
  // Its humidity is kept with the days as they were asked for, not at the other height.
  assert.ok((await withHumidity(above)).humidity.length); const own = await at(45.88, 10.84, 75); assert.ok(own.humidity && own.high[0] === SINCE);
  await at(45.96, 10.84, 75); await loadReanalysis([45.87, 10.84]); assert.deepEqual(places(), [45.88, 45.96, 45.87]);
  // Passed by quickly: nothing is asked.
  { part = 0; const gone = new AbortController(), asking = loadReanalysis([30, 10], { signal: gone.signal }); setTimeout(() => gone.abort(), 50); await assert.rejects(asking); assert.equal(part, 0); }
  // One kept since 1950 goes on from there.
  { const url = [...kept.keys()].find(k => /climate-45.96/.test(decodeURIComponent(k))), was = await kept.get(url).clone().json(), more = SINCE - Date.UTC(1950, 0, 1) / DAY; for (const name of ['high', 'low', 'rain']) was[name] = [...Array.from({ length: more }, (_, i) => SINCE - more + i), ...was[name]]; was.since = SINCE - more; was.fetched -= 40 * DAY; kept.set(url, answer(was)); const got = await at(45.96, 10.84, 75); assert.ok(got.since === was.since && got.high.every((v, i) => v === got.since + i)); }
  // A part refused: it alone is asked again. A place left: no more parts than those on their way.
  broken = '1960-12-01'; part = 0; await assert.rejects(loadReanalysis([10, 10]), e => e.status === 429); assert.equal(part, all); broken = ''; part = 0;
  const whole = await loadReanalysis([10, 10]); assert.equal(part, 1, 'only what was missing'); assert.ok(whole.high.every((v, i) => v === whole.since + i));
  part = 0; const left = new AbortController(); await assert.rejects(loadReanalysis([20, 10], { signal: left.signal, progress: () => left.abort() })); assert.ok(part <= 3, `${part} parts of a place left`);
  // A month later only the last days; the humidity stays, and is kept too.
  await withHumidity(whole); const key = [...kept.keys()].find(k => /climate-10/.test(decodeURIComponent(k))), was = await kept.get(key).clone().json(); assert.ok(was.humidity && !was.at);
  was.fetched -= 40 * DAY; for (const name of ['high', 'low', 'rain', 'humidity']) was[name].length -= 40; kept.set(key, answer(was)); part = 0;
  const later = await loadReanalysis([10, 10]); assert.ok(part <= 2); for (const name of ['high', 'humidity']) assert.ok(later[name].length === whole.high.length && later[name].every((v, i) => v === whole.since + i), name);
  // The typical temperatures: a course that is known, 2° higher in the forecasts of the last two years; the lowest, with a terrain, by its hours.
  { const today = Math.floor(Date.UTC(2027, 0, 2) / DAY), course = d => 5 + 10 * Math.cos(2 * Math.PI * (new Date(d * DAY).getUTCMonth() * 30.4 + new Date(d * DAY).getUTCDate() - 200) / 365); let hosts = [], refuse = 0;
    globalThis.fetch = async url => { const u = new URL(url), q = u.searchParams, from = Date.parse(q.get('start_date')) / DAY, n = Date.parse(q.get('end_date')) / DAY - from + 1, archive = u.hostname.startsWith('archive'); hosts.push(archive ? 'era' : q.get('hourly') ? 'hours' : 'best'); assert.equal(n, 70); assert.equal(q.get('elevation'), '500');
      if (refuse) return answer({ error: true, reason: 'Hourly API request limit exceeded.' }, 429);
      if (q.get('hourly')) { const time = Array.from({ length: n * 24 }, (_, i) => from * 86400 + i * 3600), warm = time.map(t => course(Math.floor(t / 86400)) - 8 + (t % 86400 ? 3 : 0)), wind = time.map(() => 5); return answer({ utc_offset_seconds: 0, hourly: { time, temperature_2m_ecmwf_ifs: warm, temperature_2m_gfs_seamless: warm, wind_speed_10m_ecmwf_ifs: wind, wind_speed_10m_gfs_seamless: wind } }); }
      const by = archive ? 0 : 2, high = Array.from({ length: n }, (_, i) => course(from + i) + by); return answer({ daily: { time: high, temperature_2m_max: high, temperature_2m_min: high.map(v => v - 8) } }); };
    const count = () => { const c = { era: 0, best: 0, hours: 0 }; for (const h of hosts) c[h]++; hosts = []; return c; }, plain = { elevation: 500, today, adjuster: async () => null };
    const a = await loadTypical([47, 12], plain); assert.deepEqual(count(), { era: 20, best: 2, hours: 0 }); assert.deepEqual(a.years, [2006, 2025]);
    for (const k of [0, 7, 14, 40]) { const v = typicalOn(a, today + k); close(v.highest.value, course(today + k) + 2, .4); close(v.lowest.value, course(today + k) - 6, .4); } assert.equal(typicalOn(a, today - 8), null); assert.equal(typicalOn(a, today + 63), null);
    await loadTypical([47, 12], { ...plain, today: today + 46 }); assert.deepEqual(count(), { era: 0, best: 0, hours: 0 }, 'kept for seven weeks'); await loadTypical([47, 12], { ...plain, today: today + 48 }); assert.equal(count().era, 20);
    const b = await loadTypical([47, 13], { ...plain, adjuster: async () => () => () => -1.5 }); assert.deepEqual(count(), { era: 20, best: 2, hours: 2 }); close(typicalOn(b, today).highest.value, course(today) + 2, .4); close(typicalOn(b, today).lowest.value, course(today) - 9.5, .4);
    // What 68 and 95 in 100 days hold; one kept without them is asked again.
    { const was = globalThis.fetch; let day = 0; globalThis.fetch = async url => { const body = await (await was(url)).json(); if (/archive-api/.test(url)) for (const list of [body.daily.temperature_2m_max, body.daily.temperature_2m_min]) list.forEach((v, i) => { list[i] = v + (day++ % 101 - 50) / 10; }); return answer(body); };
      const e = typicalOn(await loadTypical([47, 14], plain), today + 5); [-4.75, -3.4, 3.4, 4.75].forEach((v, i) => { close(e.highest.interval[i] - e.highest.value, v, .5); close(e.lowest.interval[i] - e.lowest.value, v, .5); }); globalThis.fetch = was; count();
      const key = [...kept.keys()].find(k => /typical-47.00,12/.test(decodeURIComponent(k))), old = await kept.get(key).clone().json(); delete old.spread; kept.set(key.replace('47.00,12', '47.00,15'), answer(old)); await loadTypical([47, 15], plain); assert.equal(count().era, 20); }
    // The years the climate has are not asked again: only the correction.
    const since = Date.UTC(1960, 11, 1) / DAY, all = Array.from({ length: today - 6 - since }, (_, i) => course(since + i)), model = [...kept.keys()].find(k => /climate-10/.test(decodeURIComponent(k))), form = await kept.get(model).clone().json();
    kept.set(model.replace(/climate-.*/, 'climate-48.00,12.00'), answer({ ...form, fetched: Date.now(), since, elevation: 700, high: all, low: all.map(v => v - 8), rain: all, humidity: undefined }));
    const c = await loadTypical([48.01, 12], plain); assert.deepEqual(count(), { era: 0, best: 2, hours: 0 }, 'the years of the climate'); close(typicalOn(c, today).highest.value, course(today) + 2, .4);
    // Refused: nothing more is asked, nothing kept. Passed by: nothing asked.
    refuse = 1; await assert.rejects(loadTypical([49, 12], plain), e => e.status === 429); assert.ok(count().era <= 3); refuse = 0;
    const gone = new AbortController(), asking = loadTypical([50, 12], { ...plain, signal: gone.signal }); setTimeout(() => gone.abort(), 50); await assert.rejects(asking); assert.equal(hosts.length, 0);
    const p = parabola([-1, -.5, 0, .5, 1].map(x => [x, 3 - 2 * x + 4 * x * x])); [3, -2, 4].forEach((v, i) => close(p[i], v, 1e-9)); }
  globalThis.caches = before;
}

// ---- Part of a large file ----
// A year and a half of ten minutes, with lines of different lengths and a gap of three weeks.
const two = n => String(n).padStart(2, '0'), first = Date.UTC(2020, 0, 1), lines = [];
for (let t = first, i = 0; t < first + 550 * DAY; t += 10 * MINUTE, i++) { if (t > first + 200 * DAY && t < first + 221 * DAY) continue; const d = new Date(t); lines.push(`LUG;${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())};${(i % 997) / 10};${i % 5 ? '' : '1013.25'}`); }
const text = `station_abbr;reference_timestamp;tre200s0;prestas0\n${lines.join('\n')}\n`; let requests = 0, bytes = 0;
globalThis.fetch = async (url, { headers }) => { requests++; const [a, b] = headers.Range.match(/\d+/g).map(Number); if (a >= text.length) return answer('', 416); const part = text.slice(a, b + 1); bytes += part.length; return answer(part, 206); };
for (const day of [0, 1, 100, 199, 222, 400, 548]) {
  forgetAnswers(); requests = bytes = 0; const from = first + day * DAY + 3 * HOUR, rows = await partOf('https://x.test/big.csv', from, from + DAY - 10 * MINUTE);
  const expected = lines.filter(l => { const m = l.match(/(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d)/), t = Date.UTC(m[3], m[2] - 1, m[1], m[4], m[5]); return t >= from && t <= from + DAY - 10 * MINUTE; });
  assert.deepEqual(rows?.map(r => Object.values(r).join(';')), expected, `day ${day}`); assert.ok(requests <= 18 && bytes < text.length / 10, `${requests} requests, ${bytes} bytes`);
}
forgetAnswers(); assert.equal(await partOf('https://x.test/big.csv', first + 205 * DAY, first + 206 * DAY), null, 'in the gap'); assert.equal(await partOf('https://x.test/big.csv', first - 9 * DAY, first - 8 * DAY), null, 'before the file'); assert.equal(await partOf('https://x.test/big.csv', first + 900 * DAY, first + 901 * DAY), null, 'after it');
globalThis.fetch = real;

// ---- Other archives ----
const [hour] = trentinoWeek({ features: [{ properties: { datetime: '2026-12-30T10:00:00+01', 'ta(°C)': '4.5', 'vvmed(m/s)': '10', 'umid(%)': null } }] }); assert.equal(hour.t, Date.UTC(2026, 11, 30, 9)); assert.equal(hour.temperature, 4.5); close(hour.wind, 36); assert.equal(hour.humidity ?? null, null);
const stat = meteostatRows('year,month,day,hour,temp,temp_source,prcp,prcp_source,cldc,cldc_source\n2021,6,15,11,30.5,isd_lite,,,8,isd_lite\n2021,6,15,12,31,dwd_mosmix,2,isd_lite,,\n2021,6,16,12,20,isd_lite,,,,\n', Date.UTC(2021, 5, 15), Date.UTC(2021, 5, 15, 23));
assert.equal(stat.length, 2); assert.equal(stat[0].temperature, 30.5); assert.equal(stat[0].cloud, 100); assert.equal(stat[1].temperature ?? null, null, 'a forecast that fills a gap is no measurement'); assert.equal(stat[1].rain, 2);
const ghcn = daysOf('IT1,20200101,TMAX,105,,,E,\nIT1,20200101,TMIN,-12,,,E,\nIT1,20200103,PRCP,254,,,E,\n'); assert.equal(ghcn.since, Date.UTC(2020, 0, 1) / DAY); close(ghcn.high[0], 10.5); close(ghcn.low[0], -1.2); close(ghcn.rain[2], 25.4); assert.equal(ghcn.high[1] ?? null, null); assert.equal(typeof byDay, 'function');

// ---- The climate ----
// 1951 to 2025: a year of sines, 2° warmer from 1991 on, rain of 10 mm on the first of each month.
const since = Date.UTC(1951, 0, 1) / DAY, n = Date.UTC(2026, 0, 1) / DAY - since, date = i => new Date((since + i) * DAY), warm = i => 12 - 10 * Math.cos(2 * Math.PI * (date(i).getUTCMonth() + .5) / 12) + (date(i).getUTCFullYear() > 1990 ? 2 : 0) + (date(i).getUTCFullYear() % 7) / 10;
const made = (change = {}) => ({ since, high: Array.from({ length: n }, (_, i) => warm(i) + 5), low: Array.from({ length: n }, (_, i) => warm(i) - 5), rain: Array.from({ length: n }, (_, i) => date(i).getUTCDate() === 1 ? 10 : 0), ...change }), days = prepare(made());
const warmth = yearly(days, 'temperature'), a = periodOf(warmth, [1961, 1990]), b = periodOf(warmth, [2006, 2025]); assert.equal(warmth.length, 75); close(change(a, b).by, 2, .1); assert.ok(change(a, b).clear);
const wet = yearly(days, 'rain'); assert.ok(wet.every(y => y.value === 120)); assert.ok(!change(periodOf(wet, [1961, 1990]), periodOf(wet, [1996, 2025])).clear); close(yearly(days, 'wettest')[0].value, 10); assert.ok(yearly(days, 'dry').every(y => y.value === 30), 'the longest run of dry days');
assert.ok(!trendOf(wet).clear); const trend = trendOf(warmth); assert.ok(trend.clear && trend.slope > .2 && trend.slope < .6, JSON.stringify(trend)); assert.equal(trendOf(warmth.slice(0, 14)), null);
// A steady rise is found exactly, whatever a few odd years do.
const rise = Array.from({ length: 40 }, (_, i) => ({ year: 1980 + i, value: i * .03 })); close(trendOf(rise).slope, .3, 1e-9); rise[5].value = 50; rise[30].value = -50; close(trendOf(rise).slope, .3, .02);
// December is of the next winter; a winter without it is no winter.
const winter = yearly(days, 'temperature', { months: SEASONS.winter }); assert.equal(winter[0].year, 1952); assert.equal(winter.at(-1).year, 2025);
// Years with many days missing are left out, and a period with many such years is none.
const gaps = made(); for (let i = 0; i < n; i++) { const d = date(i), y = d.getUTCFullYear(); if (y === 1970 && d.getUTCMonth() === 1 || y > 1974 && y < 1990) gaps.high[i] = null; }
const holed = yearly(prepare(gaps), 'temperature'); assert.ok(!holed.some(y => y.year === 1970 || y.year === 1980)); assert.equal(periodOf(holed, [1961, 1990]), null); assert.ok(periodOf(holed, [1991, 2020]));
// Exceptional: of the base years' own part of the year, about one day in a hundred.
const noisy = prepare(made({ high: Array.from({ length: n }, (_, i) => warm(i) + 5 + (i * 7919 % 1000) / 100) })); assert.deepEqual(baseOf(noisy), [1961, 1990]); const limits = limitsOf(noisy, [1961, 1990]), often = periodOf(yearly(noisy, 'warmest', { limits }), [1961, 1990]); close(often.mean, 3.65, .5); assert.ok(periodOf(yearly(noisy, 'warmest', { limits }), [1996, 2025]).mean > 2 * often.mean); assert.ok(limitsOf(noisy, [1961, 1990], SEASONS.winter).high < limits.high - 8);
// The lines and the periods.
const line = smooth(rise.map((r, i) => ({ ...r, value: i }))); close(line[0].value, 4.5); close(line[0].year, 1984.5); close(line.at(-1).value, 34.5);
assert.deepEqual(usualPeriods(1950, 2026), [[1961, 1990], [2007, 2026]]); const short = usualPeriods(1985, 2026); assert.ok(short[0][1] < short[1][0], `they do not overlap: ${JSON.stringify(short)}`); assert.ok(periodsOf(1950, 2026).every(([x, y]) => x >= 1950 && y <= 2026 && [9, 19, 29].includes(y - x)));
console.log('Aer past: runs, archives of the stations, climate.');

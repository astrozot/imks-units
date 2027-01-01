// What a station measured over the years: its records, and the means of each
// month. From the long series of the network itself where it gives
// them (Trentino, Switzerland, Austria), else from NOAA's GHCN-Daily. A
// station without a long series gets that of the nearest and most alike one,
// said to be so. All give the same:
//   { site: { name, lat, lon, elevation }, source, url, from, to,
//     means: [first, last year], high, low, wet, gust, snow: { value, when } — when: { y, m, d? } —,
//     months: 12 × { high, low, warm, cold, mean, rain }, today: { high, low, warm, cold } | null }
// The same series day by day, for the climate (climate.js): `seriesNear` and the `days` of each.
// high, low: the highest and lowest ever (°C); wet: a day's rain, mm; gust km/h; snow
// cm; warm, cold: the mean highest and lowest of a day; rain: a month's mean; both over `means`.
import { ask, distance, swissStations, table, cleanRow } from './stations.js';

const DAY = 864e5, AUSTRIA = 'https://dataset.api.hub.geosphere.at/v1/station/historical/klima-v2-1m', TRENTO = 'https://dati.meteotrentino.it/service.asmx/', SWISS = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/', GHCN = 'https://noaa-ghcn-pds.s3.amazonaws.com/csv.gz/by_station/';
// Means are of the last so many full years, records of all.
const MEAN_YEARS = 30, meanYears = (last, now) => { const until = Math.min(last, now.getFullYear() - 1); return [until - MEAN_YEARS + 1, until]; };
const number = v => v === undefined || v === null || v === '' ? null : Number.isFinite(+v) ? +v : null;
const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
const higher = (a, b) => a > b, lower = (a, b) => a < b;
// Keeps the record of `box[name]`; the first one, when equalled later.
const beat = (box, name, value, when, better) => { if (value !== null && (!box[name] || better(value, box[name].value))) box[name] = { value, when }; };
const plausible = (q, v) => v !== null && cleanRow({ t: 0, [q]: v }) ? v : null;

// Monthly values, one at a time: { y, m, high, low, warm, cold, mean, rain, gust }.
export function fromMonths(list, now = new Date()) {
  const out = { months: [], today: null }, years = list.map(r => r.y), to = Math.max(...years), [since, until] = meanYears(to, now), recent = list.filter(r => r.y >= since && r.y <= until);
  for (const r of list) { const when = { y: r.y, m: r.m }; beat(out, 'high', r.high, when, higher); beat(out, 'low', r.low, when, lower); beat(out, 'gust', r.gust ?? null, when, higher); beat(out, 'snow', r.snow ?? null, when, higher); }
  for (let m = 1; m <= 12; m++) {
    const own = list.filter(r => r.m === m), late = recent.filter(r => r.m === m), month = {};
    for (const r of own) { beat(month, 'high', r.high, { y: r.y, m }, higher); beat(month, 'low', r.low, { y: r.y, m }, lower); }
    for (const q of ['warm', 'cold', 'mean', 'rain']) month[q] = mean(late.map(r => r[q] ?? null).filter(v => v !== null));
    out.months.push(month);
  }
  return { ...out, from: Math.min(...years), to, means: [Math.max(Math.min(...years), since), until] };
}
// GHCN-Daily's file of a station: ID,DATE,ELEMENT,DATA_VALUE,M_FLAG,Q_FLAG,S_FLAG,OBS_TIME;
// tenths of °C, mm and m/s, snow in mm. A Q_FLAG marks a value that failed a check.
const DAILY = { TMAX: ['high', .1, 'temperature', higher], TMIN: ['low', .1, 'temperature', lower], PRCP: ['wet', .1, 'rain', higher], SNWD: ['snow', .1, 'snow', higher], WSFG: ['gust', .36, 'gust', higher] };
export function fromDays(text, now = new Date()) {
  let last = 0; for (const [, y] of text.matchAll(/^[^,]{11},(\d{4})/gm)) last = Math.max(last, +y);
  const all = daily(last, now);
  for (let i = 0, end; i < text.length; i = end + 1) {
    end = text.indexOf('\n', i); if (end < 0) end = text.length;
    const [, date, element, value, , bad] = text.slice(i, end).split(',');
    if (DAILY[element] && !bad) all.add(element, +date.slice(0, 4), +date.slice(4, 6), +date.slice(6, 8), value * DAILY[element][1]);
  }
  return all.done();
}
// Meteotrentino's series of an area: { date: 'YYYY-MM-DD', data: { 'tmin(°C)', 'tmax(°C)' } or
// { 'totprec(mm)' } }. The day that is not over yet is left out.
export function fromSeries(temperatures, rain = [], now = new Date()) {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, past = temperatures.filter(r => r.date < today), all = daily(+(past.at(-1)?.date.slice(0, 4) ?? 0), now);
  for (const { date, data } of [...past, ...rain.filter(r => r.date < today)]) { const [y, m, d] = date.split('-').map(Number); for (const [name, element] of [['tmax(°C)', 'TMAX'], ['tmin(°C)', 'TMIN'], ['totprec(mm)', 'PRCP']]) { const v = number(data[name]); if (v !== null) all.add(element, y, m, d, v); } }
  return all.done();
}
// A value a day, in any order: put(day, { high, low… }), then the series of climate.js.
const DAILY_NAMES = ['high', 'low', 'mean', 'rain', 'humidity'], AS = { high: 'temperature', low: 'temperature', mean: 'temperature', rain: 'rain', humidity: 'humidity' };
export function byDay() {
  const all = new Map(); let first = Infinity, last = -Infinity;
  return {
    put(day, values) { if (!Number.isFinite(day)) return; const own = all.get(day) ?? {}; let any = false; for (const [q, v] of Object.entries(values)) if (v !== null && (q === 'rain' ? v >= 0 && v < 2000 : plausible(AS[q], v) !== null)) { own[q] = v; any = true; } if (!any) return; all.set(day, own); first = Math.min(first, day); last = Math.max(last, day); },
    done: () => ({ since: first, ...Object.fromEntries(DAILY_NAMES.map(q => [q, all.size ? Array.from({ length: last - first + 1 }, (_, i) => all.get(first + i)?.[q] ?? null) : []])) }),
  };
}
export function daysOf(text) {
  const all = byDay();
  for (let i = 0, end; i < text.length; i = end + 1) {
    end = text.indexOf('\n', i); if (end < 0) end = text.length;
    const [, date, element, value, , bad] = text.slice(i, end).split(','), q = { TMAX: 'high', TMIN: 'low', PRCP: 'rain' }[element];
    if (q && !bad) all.put(Date.UTC(+date.slice(0, 4), date.slice(4, 6) - 1, +date.slice(6, 8)) / DAY, { [q]: value / 10 });
  }
  return all.done();
}
// Daily values one at a time, then what they amount to. `last`: their last year.
function daily(last, now) {
  const out = { months: Array.from({ length: 12 }, () => ({})), today: {} }, [since, until] = meanYears(last, now), M = now.getMonth() + 1, D = now.getDate();
  const sums = Array.from({ length: 12 }, () => ({ TMAX: [], TMIN: [], wet: new Map() })), same = { TMAX: [], TMIN: [] }; let from = Infinity, to = 0;
  return {
    add(element, y, m, d, value) {
      const [name, , q, better] = DAILY[element], v = plausible(q, Math.round(value * 10) / 10); if (v === null) return;
      const when = { y, m, d }, late = y >= since && y <= until;
      if (element[0] === 'T') { from = Math.min(from, y); to = Math.max(to, y); beat(out.months[m - 1], name, v, when, better); if (late) sums[m - 1][element].push(v); if (m === M && d === D) { beat(out.today, name, v, when, better); if (late) same[element].push(v); } }
      beat(out, name, v, when, better);
      if (element === 'PRCP' && late) { const { wet } = sums[m - 1], [mm, n] = wet.get(y) ?? [0, 0]; wet.set(y, [mm + v, n + 1]); }
    },
    done() {
      // A month's rain only where hardly a day is missing.
      out.months = out.months.map((month, i) => { const wet = [...sums[i].wet.values()].filter(([, n]) => n >= 26).map(([mm]) => mm); return { ...month, warm: mean(sums[i].TMAX), cold: mean(sums[i].TMIN), mean: null, rain: wet.length >= 8 ? mean(wet) : null }; });
      out.today = out.today.high && out.today.low ? { ...out.today, warm: mean(same.TMAX), cold: mean(same.TMIN) } : null;
      return { ...out, from, to, means: [Math.max(from, since), until] };
    },
  };
}

// NOAA's files may be several gzip streams one after the other, of which
// DecompressionStream reads only the first: each is opened by itself. They
// begin with ten bytes that are always the same.
export async function gunzip(bytes) {
  const starts = []; for (let i = bytes.indexOf(31); i >= 0; i = bytes.indexOf(31, i + 1)) if (bytes[i + 1] === 139 && bytes[i + 2] === 8 && !bytes.subarray(i + 3, i + 8).some(Boolean)) starts.push(i);
  if (starts[0] !== 0) return new TextDecoder().decode(bytes); // opened by the browser already
  return (await Promise.all(starts.map((from, i) => new Response(new Blob([bytes.subarray(from, starts[i + 1])]).stream().pipeThrough(new DecompressionStream('gzip'))).text()))).join('');
}

// The long series there are, by network: where each is, and how to read it.
const AREAS = { trento: [10.3, 45.5, 12.1, 46.7], swiss: [5.7, 45.6, 10.7, 48], austria: [9.3, 46.2, 17.3, 49.2] };
const near = ([w, s, e, n], { lat, lon }) => lon > w && lon < e && lat > s && lat < n;
const INDEXES = {
  trento: async () => (await ask(`${TRENTO}datiStoriciCaratteristiciJsonListaAree`, 'json', DAY)).aree.filter(a => a.inizioTemperature).map(a => ({ name: a.stazioneriferimento, lat: a.lat, lon: a.lon, elevation: a.quotastazione, from: +a.inizioTemperature.slice(0, 4), source: 'Meteotrentino', url: 'https://www.meteotrentino.it/',
    async read() {
      const series = kind => ask(`${TRENTO}datiStoriciCaratteristiciTimeSerie${kind}UnArea?codice=${a.codice}`, 'json', DAY, 40e3).then(d => d.features[0].properties.timeseries);
      return fromSeries(...await Promise.all([series('Temperature'), series('Precipitazioni').catch(() => [])]));
    },
    async days() {
      const series = kind => ask(`${TRENTO}datiStoriciCaratteristiciTimeSerie${kind}UnArea?codice=${a.codice}`, 'json', DAY, 40e3).then(d => d.features[0].properties.timeseries), all = byDay();
      for (const list of await Promise.all([series('Temperature'), series('Precipitazioni').catch(() => [])])) for (const { date, data } of list) all.put(Date.parse(date) / DAY, { high: number(data['tmax(°C)']), low: number(data['tmin(°C)']), rain: number(data['totprec(mm)']) });
      return all.done();
    } })),
  swiss: async () => (await swissStations()).map(s => ({ ...s, from: s.since, source: 'MeteoSwiss', url: 'https://www.meteoswiss.admin.ch/',
    async read() {
      const code = s.code.toLowerCase(), rows = table(await ask(`${SWISS}${code}/ogd-smn_${code}_m.csv`, 'text', DAY));
      return fromMonths(rows.map(r => ({ y: +r.reference_timestamp.slice(6, 10), m: +r.reference_timestamp.slice(3, 5), high: number(r.tre200mx), low: number(r.tre200mn), mean: number(r.tre200m0), rain: number(r.rre150m0), gust: number(r.fu3010m1) })).filter(r => r.high !== null || r.low !== null || r.mean !== null));
    },
    // Some twenty stations have their temperatures also homogenised: as if nothing around them had changed.
    async days() {
      const code = s.code.toLowerCase(), all = byDay(), read = (set, part) => ask(`${SWISS.replace('ogd-smn', set)}${code}/${set}_${code}_d_${part}.csv`, 'text', DAY, 40e3).then(text => table(text)), day = r => Date.UTC(+r.reference_timestamp.slice(6, 10), r.reference_timestamp.slice(3, 5) - 1, +r.reference_timestamp.slice(0, 2)) / DAY;
      const even = table(await ask(`${SWISS.replace('ogd-smn', 'ogd-nbcn')}ogd-nbcn_meta_stations.csv`, 'latin1', DAY).catch(() => '')).some(x => x.station_abbr === s.code);
      const [own, better] = await Promise.all([['ogd-smn'], even ? ['ogd-nbcn'] : []].map(sets => Promise.all(sets.flatMap(set => ['historical', 'recent'].map(part => read(set, part)))).then(lists => lists.flat())));
      for (const x of own) all.put(day(x), { ...(even ? {} : { high: number(x.tre200dx), low: number(x.tre200dn), mean: number(x.tre200d0) }), rain: number(x.rre150d0), humidity: number(x.ure200d0) });
      for (const x of better) all.put(day(x), { high: number(x.ths200dx), low: number(x.ths200dn), mean: number(x.ths200d0) });
      return { ...all.done(), even };
    } })),
  austria: async () => (await ask(`${AUSTRIA}/metadata`, 'json', DAY)).stations.filter(s => s.is_active).map(s => ({ name: s.name, lat: s.lat, lon: s.lon, elevation: Math.round(s.altitude), from: +s.valid_from.slice(0, 4), source: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/',
    async read() {
      const text = await ask(`${AUSTRIA}?parameters=tlmax,tlmin,tlmax_mittel,tlmin_mittel,rr,rr_max,sh_manu_max&start=1850-01-01&end=${new Date().toISOString().slice(0, 10)}&station_ids=${s.id}&output_format=csv`, 'text', DAY, 30e3);
      const rows = table(text, ',').map(r => ({ y: +r.time.slice(0, 4), m: +r.time.slice(5, 7), high: number(r.tlmax), low: number(r.tlmin), warm: number(r.tlmax_mittel), cold: number(r.tlmin_mittel), mean: null, rain: number(r.rr), wet: number(r.rr_max), snow: number(r.sh_manu_max) })), got = fromMonths(rows.filter(r => r.high !== null || r.low !== null));
      for (const r of rows) beat(got, 'wet', r.wet, { y: r.y, m: r.m }, higher);
      return got;
    },
    async days() {
      const text = await ask(`${AUSTRIA.replace('1m', '1d')}?parameters=tlmax,tlmin,tl_mittel,rr,rf_mittel&start=${Math.max(1850, +s.valid_from.slice(0, 4))}-01-01&end=${new Date().toISOString().slice(0, 10)}&station_ids=${s.id}&output_format=csv`, 'text', DAY, 60e3), all = byDay();
      // −1: not even a trace of rain.
      for (const x of table(text, ',')) all.put(Date.parse(x.time.slice(0, 10)) / DAY, { high: number(x.tlmax), low: number(x.tlmin), mean: number(x.tl_mittel), rain: number(x.rr) === null ? null : Math.max(0, +x.rr), humidity: number(x.rf_mittel) });
      return all.done();
    } })),
  world: async () => (await ask(new URL('station-records.json', import.meta.url).href, 'json', DAY)).map(([id, lat, lon, elevation, from, to, name]) => ({ id, to, name: name.toLowerCase().replace(/(^|[\s/().-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()), lat, lon, elevation, from, source: 'NOAA GHCN-Daily', url: 'https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily',
    async read() {
      return fromDays(await gunzip(new Uint8Array(await ask(`${GHCN}${id}.csv.gz`, 'arrayBuffer', DAY, 40e3))));
    },
    async days() { return daysOf(await gunzip(new Uint8Array(await ask(`${GHCN}${id}.csv.gz`, 'arrayBuffer', DAY, 40e3)))); } })),
};
const ENOUGH = 10, FAR = 60;
// The series to show for a station: one of the very place if it is long enough,
// else the most alike, where 25 m of height count as 1 km. `same`: it is this station's.
export function choose(all, s, year = new Date().getFullYear()) {
  const rated = all.filter(r => r.from && year - r.from >= ENOUGH).map(r => { const km = distance(s, r), up = s.elevation === null || r.elevation === null ? 0 : Math.abs(r.elevation - s.elevation); return { r, km, same: km < 1.5 && (up < 80 || !!s.terrain), worth: km + up / 25 }; });
  const same = rated.filter(c => c.same).sort((a, b) => a.r.from - b.r.from || a.km - b.km)[0];
  return same ?? rated.filter(c => c.km <= FAR && c.worth <= FAR).sort((a, b) => a.worth - b.worth)[0] ?? null;
}
export async function recordsOf(s) {
  const wanted = [...Object.keys(AREAS).filter(name => near(AREAS[name], s)), 'world'], lists = await Promise.allSettled(wanted.map(name => INDEXES[name]()));
  if (lists.every(l => l.status === 'rejected')) throw lists[0].reason;
  let all = lists.flatMap(l => l.value ?? []);
  // A series that cannot be read gives way to the next best.
  for (let tries = 0; tries < 3; tries++) {
    const best = choose(all, s); if (!best) return null;
    const { read, ...site } = best.r;
    try { const got = await read.call(best.r); if (got.high && got.low) return { ...got, site, source: site.source, url: site.url, same: best.same, distance: best.km }; } catch (error) { console.info('Records:', site.name, error.message); if (tries === 2) throw error; }
    all = all.filter(r => r !== best.r);
  }
  return null;
}
// The long series around a place ({ lat, lon, elevation }), the most alike first, for its climate: at least
// thirty years, and still going. Each { name, distance, elevation, from, source, url, days() }.
const CLIMATE_YEARS = 30, LATELY = 3, SEVERAL = 6;
export async function seriesNear(place, year = new Date().getFullYear()) {
  const lists = await Promise.allSettled([...Object.keys(AREAS).filter(name => near(AREAS[name], place)), 'world'].map(name => INDEXES[name]()));
  if (lists.every(l => l.status === 'rejected')) throw lists[0].reason;
  const out = [];
  for (const r of lists.flatMap(l => l.value ?? []).filter(r => r.from && year - r.from > CLIMATE_YEARS && !(r.to < year - LATELY)).map(r => ({ r, km: distance(place, r), worth: distance(place, r) + (place.elevation == null || r.elevation === null ? 0 : Math.abs(r.elevation - place.elevation) / 25) })).filter(c => c.km <= FAR).sort((a, b) => a.worth - b.worth)) {
    // The networks' own before NOAA's copy.
    if (out.length < SEVERAL && !out.some(o => distance(o, r.r) < 2 && Math.abs((o.elevation ?? 0) - (r.r.elevation ?? 0)) < 80)) out.push({ ...r.r, distance: r.km });
  }
  return out;
}

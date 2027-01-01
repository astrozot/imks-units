// What a station measured over the years: its records, and what each month is
// usually like. From the long series of the network itself where it gives
// them (Trentino, Switzerland, Austria), else from NOAA's GHCN-Daily. A
// station without a long series gets that of the nearest and most alike one,
// said to be so. All give the same:
//   { site: { name, lat, lon, elevation }, source, url, from, to,
//     high, low, wet, gust, snow: { value, when } — when: { y?, m, d? } —,
//     months: 12 × { high, low, warm, cold, mean, rain }, today: { high, low, warm, cold } | null }
// high, low: the highest and lowest ever (°C); wet: a day's rain, mm; gust km/h; snow
// cm; warm, cold: the mean highest and lowest of a day; rain: a month's mean.
import { ask, distance, swissStations, table, cleanRow } from './stations.js';

const DAY = 864e5, AUSTRIA = 'https://dataset.api.hub.geosphere.at/v1/station/historical/klima-v2-1m', TRENTO = 'https://dati.meteotrentino.it/service.asmx/', SWISS = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/', GHCN = 'https://noaa-ghcn-pds.s3.amazonaws.com/csv.gz/by_station/';
// Means are of the last so many years, records of all.
const MEAN_YEARS = 30;
const number = v => v === undefined || v === null || v === '' ? null : Number.isFinite(+v) ? +v : null;
const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
const higher = (a, b) => a > b, lower = (a, b) => a < b;
// Keeps the record of `box[name]`; the first one, when equalled later.
const beat = (box, name, value, when, better) => { if (value !== null && (!box[name] || better(value, box[name].value))) box[name] = { value, when }; };
const plausible = (q, v) => v !== null && cleanRow({ t: 0, [q]: v }) ? v : null;

// Monthly values, one at a time: { y, m, high, low, warm, cold, mean, rain, gust }.
export function fromMonths(list) {
  const out = { months: [], today: null }, years = list.map(r => r.y), to = Math.max(...years), recent = list.filter(r => r.y > to - MEAN_YEARS - 1);
  for (const r of list) { const when = { y: r.y, m: r.m }; beat(out, 'high', r.high, when, higher); beat(out, 'low', r.low, when, lower); beat(out, 'gust', r.gust ?? null, when, higher); beat(out, 'snow', r.snow ?? null, when, higher); }
  for (let m = 1; m <= 12; m++) {
    const own = list.filter(r => r.m === m), late = recent.filter(r => r.m === m), month = {};
    for (const r of own) { beat(month, 'high', r.high, { y: r.y, m }, higher); beat(month, 'low', r.low, { y: r.y, m }, lower); }
    for (const q of ['warm', 'cold', 'mean', 'rain']) month[q] = mean(late.map(r => r[q] ?? null).filter(v => v !== null));
    out.months.push(month);
  }
  return { ...out, from: Math.min(...years), to };
}
// GHCN-Daily's file of a station: ID,DATE,ELEMENT,DATA_VALUE,M_FLAG,Q_FLAG,S_FLAG,OBS_TIME;
// tenths of °C, mm and m/s, snow in mm. A Q_FLAG marks a value that failed a check.
const DAILY = { TMAX: ['high', .1, 'temperature', higher], TMIN: ['low', .1, 'temperature', lower], PRCP: ['wet', .1, 'rain', higher], SNWD: ['snow', .1, 'snow', higher], WSFG: ['gust', .36, 'gust', higher] };
export function fromDays(text, now = new Date()) {
  const out = { months: Array.from({ length: 12 }, () => ({})), today: {} }; let last = 0;
  for (const [, y] of text.matchAll(/^[^,]{11},(\d{4})/gm)) last = Math.max(last, +y);
  const sums = Array.from({ length: 12 }, () => ({ TMAX: [], TMIN: [], wet: new Map() })), same = { TMAX: [], TMIN: [] };
  const M = now.getMonth() + 1, D = now.getDate(), since = last - MEAN_YEARS; let from = Infinity, to = 0;
  for (let i = 0, end; i < text.length; i = end + 1) {
    end = text.indexOf('\n', i); if (end < 0) end = text.length;
    const [, date, element, value, , bad] = text.slice(i, end).split(','), kind = DAILY[element];
    if (!kind || bad) continue;
    const [name, factor, q, better] = kind, v = plausible(q, Math.round(value * factor * 10) / 10); if (v === null) continue;
    const y = +date.slice(0, 4), m = +date.slice(4, 6), d = +date.slice(6, 8), when = { y, m, d };
    if (element[0] === 'T') { from = Math.min(from, y); to = Math.max(to, y); beat(out.months[m - 1], name, v, when, better); if (y > since) sums[m - 1][element].push(v); if (m === M && d === D) { beat(out.today, name, v, when, better); same[element].push(v); } }
    beat(out, name, v, when, better);
    if (element === 'PRCP' && y > since) { const { wet } = sums[m - 1], [mm, n] = wet.get(y) ?? [0, 0]; wet.set(y, [mm + v, n + 1]); }
  }
  // A month's rain only where hardly a day is missing.
  out.months = out.months.map((month, i) => { const wet = [...sums[i].wet.values()].filter(([, n]) => n >= 26).map(([mm]) => mm); return { ...month, warm: mean(sums[i].TMAX), cold: mean(sums[i].TMIN), mean: null, rain: wet.length >= 8 ? mean(wet) : null }; });
  out.today = out.today.high && out.today.low ? { ...out.today, warm: mean(same.TMAX), cold: mean(same.TMIN) } : null;
  return { ...out, from, to };
}
// Meteotrentino's tables: for each day of the year the extremes and means of all
// years, without the year; and the rain summed from the first of January on.
export function fromCalendar(days, sums = [], now = new Date()) {
  const out = { months: Array.from({ length: 12 }, () => ({})), today: null }, means = Array.from({ length: 12 }, () => ({ warm: [], cold: [] }));
  for (const { mese: m, giorno: d, minass, maxass, medmin, medmax } of days) {
    const when = { m, d }, low = plausible('temperature', number(minass)), high = plausible('temperature', number(maxass));
    for (const box of [out, out.months[m - 1]]) { beat(box, 'high', high, when, higher); beat(box, 'low', low, when, lower); }
    if (number(medmax) !== null) means[m - 1].warm.push(+medmax); if (number(medmin) !== null) means[m - 1].cold.push(+medmin);
    if (m === now.getMonth() + 1 && d === now.getDate() && high !== null && low !== null) out.today = { high: { value: high, when }, low: { value: low, when }, warm: number(medmax), cold: number(medmin) };
  }
  const ends = Array.from({ length: 12 }, (_, i) => sums.findLast(r => r.mese === i + 1)?.media ?? null);
  out.months = out.months.map((month, i) => ({ ...month, warm: mean(means[i].warm), cold: mean(means[i].cold), mean: null, rain: ends[i] === null ? null : ends[i] - (i ? ends[i - 1] ?? 0 : 0) }));
  return out;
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
      const at = `UnArea?codice=${a.codice}`, [days, rain] = await Promise.all([ask(`${TRENTO}datiStoriciCaratteristiciSerieTemperatureAssolute${at}`, 'json', DAY), ask(`${TRENTO}datiStoriciCaratteristiciMinMaxPrecipitazioni${at}`, 'json', DAY).catch(() => ({ dati: [] }))]);
      return { ...fromCalendar(days.dati, rain.dati), from: +a.inizioTemperature.slice(0, 4), to: +a.fineTemperature.slice(0, 4) };
    } })),
  swiss: async () => (await swissStations()).map(s => ({ ...s, from: s.since, source: 'MeteoSwiss', url: 'https://www.meteoswiss.admin.ch/',
    async read() {
      const code = s.code.toLowerCase(), rows = table(await ask(`${SWISS}${code}/ogd-smn_${code}_m.csv`, 'text', DAY));
      return fromMonths(rows.map(r => ({ y: +r.reference_timestamp.slice(6, 10), m: +r.reference_timestamp.slice(3, 5), high: number(r.tre200mx), low: number(r.tre200mn), mean: number(r.tre200m0), rain: number(r.rre150m0), gust: number(r.fu3010m1) })).filter(r => r.high !== null || r.low !== null || r.mean !== null));
    } })),
  austria: async () => (await ask(`${AUSTRIA}/metadata`, 'json', DAY)).stations.filter(s => s.is_active).map(s => ({ name: s.name, lat: s.lat, lon: s.lon, elevation: Math.round(s.altitude), from: +s.valid_from.slice(0, 4), source: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/',
    async read() {
      const text = await ask(`${AUSTRIA}?parameters=tlmax,tlmin,tlmax_mittel,tlmin_mittel,rr,rr_max,sh_manu_max&start=1850-01-01&end=${new Date().toISOString().slice(0, 10)}&station_ids=${s.id}&output_format=csv`, 'text', DAY, 30e3);
      const rows = table(text, ',').map(r => ({ y: +r.time.slice(0, 4), m: +r.time.slice(5, 7), high: number(r.tlmax), low: number(r.tlmin), warm: number(r.tlmax_mittel), cold: number(r.tlmin_mittel), mean: null, rain: number(r.rr), wet: number(r.rr_max), snow: number(r.sh_manu_max) })), got = fromMonths(rows.filter(r => r.high !== null || r.low !== null));
      for (const r of rows) beat(got, 'wet', r.wet, { y: r.y, m: r.m }, higher);
      return got;
    } })),
  world: async () => (await ask(new URL('station-records.json', import.meta.url).href, 'json', DAY)).map(([id, lat, lon, elevation, from, , name]) => ({ id, name: name.toLowerCase().replace(/(^|[\s/().-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()), lat, lon, elevation, from, source: 'NOAA GHCN-Daily', url: 'https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily',
    async read() {
      return fromDays(await gunzip(new Uint8Array(await ask(`${GHCN}${id}.csv.gz`, 'arrayBuffer', DAY, 40e3))));
    } })),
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

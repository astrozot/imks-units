// Weather stations: what they measure now and measured in the last 24 hours,
// from every network that a page may read without a key; and, for a moment of the
// past, what they measured around it (`past`: see "The past" below). Each network has its
// own reader below; all give the same stations and the same rows:
//   station { id, source, code, name, lat, lon, elevation, terrain?, now, also }
//   row     { t (ms), temperature, dew °C, humidity %, wind, gust km/h, direction °,
//             pressure, msl hPa, rain mm in the `span` ms before t, snow cm,
//             sun min in `sunSpan`, radiation W/m², visibility km, cloud % }
// No page code here, so that it runs in tests too.
const MINUTE = 60e3, HOUR = 36e5, DAY = 24 * HOUR, KMH = 3.6;
const number = v => v === null || v === undefined || v === '' ? null : Number.isFinite(+v) ? +v : null;
const iso = t => new Date(t).toISOString().slice(0, 16);

// ---- Where ----
const RAD = Math.PI / 180;
export function distance(a, b) { // km
  const s = Math.sin((b.lat - a.lat) * RAD / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
}
// From a towards b, degrees from north.
export function bearing(a, b) {
  const d = (b.lon - a.lon) * RAD, y = Math.sin(d) * Math.cos(b.lat * RAD), x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(d);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
export const boxAround = ({ lat, lon }, km) => { const h = km / 111.2, w = h / Math.max(.1, Math.cos(lat * RAD)); return [lon - w, lat - h, lon + w, lat + h]; };
const inside = ([w, s, e, n], { lat, lon }) => lon >= w && lon <= e && lat >= s && lat <= n;
const meets = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const middle = ([w, s, e, n]) => ({ lat: (s + n) / 2, lon: (w + e) / 2 });

// ---- Values ----
// Networks also send fill values (−32767, −273, a pressure of 0…): what cannot be is left out.
const POSSIBLE = { temperature: [-80, 60], dew: [-90, 40], humidity: [1, 105], wind: [0, 400], gust: [0, 450], direction: [0, 360], pressure: [300, 1090], msl: [850, 1090], rain: [0, 200], snow: [0, 2000], sun: [0, 60], radiation: [-20, 1700], visibility: [0, 200], cloud: [0, 100] };
export const QUANTITIES = Object.keys(POSSIBLE);
export function cleanRow(row) {
  const out = { t: row.t }; let any = false;
  for (const q of QUANTITIES) {
    const v = number(row[q]), [low, high] = POSSIBLE[q];
    if (v === null || v < low || v > high) continue;
    out[q] = q === 'humidity' ? Math.min(100, v) : q === 'radiation' ? Math.max(0, v) : v; any = true;
  }
  if (out.rain !== undefined) out.span = row.span;
  if (out.sun !== undefined) out.sunSpan = row.sunSpan;
  return any && Number.isFinite(row.t) ? out : null;
}
const cleaned = rows => rows.map(cleanRow).filter(Boolean).sort((a, b) => a.t - b.t);
// Rows collected value by value: put(t, { … }).
function gather() { const at = new Map(); return { put: (t, values) => { if (Number.isFinite(t)) at.set(t, { ...at.get(t) ?? { t }, ...values }); }, rows: () => cleaned([...at.values()]) }; }
// The rain in the `span` before `end`. Some networks give every ten minutes
// the rain of a whole hour, so amounts that overlap are never added. Null
// where less than three quarters of the time is covered.
export function rainIn(rows, end, span) {
  let mm = 0, covered = 0, before = Infinity;
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]; if (r.t <= end - span) break;
    if (r.rain === undefined || r.t > end || r.t > before + MINUTE || r.span > span * 1.01) continue;
    mm += r.rain; covered += r.span; before = r.t - r.span;
  }
  return covered >= span * .75 ? mm : null;
}
// The latest of each quantity, none older than an hour and a half before the last row.
const LATEST = QUANTITIES.filter(q => !['rain', 'sun'].includes(q));
export function latest(rows) {
  if (!rows.length) return null;
  const now = { t: rows.at(-1).t };
  for (const q of LATEST) { const r = rows.findLast(r => r[q] !== undefined); if (r && r.t >= now.t - 1.5 * HOUR) now[q] = r[q]; }
  const wet = rows.findLast(r => r.rain !== undefined), rain = wet && wet.t >= now.t - 1.5 * HOUR ? rainIn(rows, wet.t, HOUR) : null;
  if (rain !== null) now.rain = rain;
  return now;
}
// The last 24 hours: extremes with their times, the rain, how the pressure moves in three.
export function summary(rows, now = Date.now()) {
  const own = rows.filter(r => r.t > now - DAY && r.t <= now + 10 * MINUTE), out = {};
  const most = (q, better) => own.reduce((best, r) => r[q] !== undefined && (!best || better(r[q], best.value)) ? { value: r[q], t: r.t } : best, null);
  out.high = most('temperature', (a, b) => a > b); out.low = most('temperature', (a, b) => a < b); out.gust = most('gust', (a, b) => a > b);
  const wet = own.findLast(r => r.rain !== undefined); out.rain = wet ? rainIn(own, wet.t, DAY) : null;
  const q = own.some(r => r.msl !== undefined) ? 'msl' : 'pressure', last = own.findLast(r => r[q] !== undefined), old = last && own.filter(r => r[q] !== undefined).reduce((a, b) => Math.abs(b.t - last.t + 3 * HOUR) < Math.abs(a.t - last.t + 3 * HOUR) ? b : a);
  out.tendency = last && Math.abs(old.t - last.t + 3 * HOUR) <= 40 * MINUTE ? last[q] - old[q] : null;
  const hours = new Set(own.filter(r => r.temperature !== undefined).map(r => Math.floor(r.t / HOUR)));
  out.hours = hours.size;
  return out;
}
// Hour by hour, as the day's chart (daychart.js) takes them: at each full hour,
// with the rain and the strongest gust of the hour before it.
export function hourly(rows, now = Date.now()) {
  const end = Math.floor(now / HOUR) * HOUR, out = [];
  for (let t = end - 23 * HOUR; t <= end; t += HOUR) {
    const at = q => { let best = null; for (const r of rows) if (r[q] !== undefined && Math.abs(r.t - t) <= 31 * MINUTE && (!best || Math.abs(r.t - t) < Math.abs(best.t - t))) best = r; return best?.[q] ?? null; };
    const gusts = rows.filter(r => r.gust !== undefined && r.t > t - HOUR && r.t <= t).map(r => r.gust);
    out.push({ t, temperature: at('temperature'), precipitation: rainIn(rows, t, HOUR), wind: at('wind'), gusts: gusts.length ? Math.max(...gusts) : null });
  }
  return { hours: out, start: end - 23 * HOUR, end: end + HOUR };
}

// ---- Asking ----
// Answers are shared and kept in memory: lists of stations for a day, measurements for five minutes.
const FRESH = 5 * MINUTE, kept = new Map();
async function ask(url, as = 'json', keep = FRESH, timeout = 15e3, range = '') {
  const key = url + range, old = kept.get(key);
  if (old && Date.now() - old.at < keep) return old.answer;
  const answer = (async () => {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeout), ...(range ? { headers: { Range: `bytes=${range}` } } : {}) });
    // Past the end of the file.
    if (range && r.status === 416) return null;
    if (!r.ok) throw new Error(`${new URL(url).host}: HTTP ${r.status}`);
    return as === 'latin1' ? new TextDecoder('latin1').decode(await r.arrayBuffer()) : r[as]();
  })();
  kept.set(key, { at: Date.now(), answer });
  answer.catch(() => { if (kept.get(key)?.answer === answer) kept.delete(key); });
  if (kept.size > 300) kept.delete(kept.keys().next().value);
  return answer;
}
export { ask };
export const forgetAnswers = () => kept.clear();
// `;`-separated text with a line of names.
export function table(text, mark = ';') { const [head, ...lines] = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean), names = head.split(mark); return lines.map(line => { const cells = line.split(mark); return Object.fromEntries(names.map((name, i) => [name, cells[i]])); }); }
const station = (source, code, s) => ({ id: `${source}:${code}`, source, code: String(code), ...s, name: s.name.replaceAll('_', ' ').replace(/\s+/g, ' ').trim(), also: [] });
// Names all in capitals are hard to read.
const calm = name => /\p{Ll}/u.test(name) ? name : name.toLowerCase().replace(/(^|[\s/().'’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

// ---- EUMETNET MeteoGate: the national services of Europe ----
const GATE = 'https://api.meteogate.eu/eu-eumetnet-surface-observations/collections/observations';
// Of each quantity the best of a station's many series: [name, methods and periods in order, height].
const GATED = {
  temperature: ['air_temperature', ['point:PT0S', 'point:PT1M', 'mean:PT1M', 'mean:PT10M'], 2], dew: ['dew_point_temperature', ['point:PT0S', 'point:PT1M'], 2],
  humidity: ['relative_humidity', ['point:PT0S', 'point:PT1M', 'mean:PT1M'], 2], wind: ['wind_speed', ['point:PT10M', 'mean:PT10M', 'point:PT0S', 'mean:PT1H'], 10, KMH],
  direction: ['wind_from_direction', ['point:PT10M', 'mean:PT10M', 'point:PT0S', 'mean:PT1H'], 10], gust: ['wind_speed_of_gust', ['maximum:PT1H', 'point:PT1H', 'maximum:PT10M', 'point:PT10M', 'point:PT30M'], 10, KMH],
  msl: ['air_pressure_at_mean_sea_level', ['point:PT0S', 'mean:PT1M'], 0], pressure: ['air_pressure|surface_air_pressure', ['point:PT0S', 'mean:PT1M'], 0],
  rain: ['precipitation_amount|rainfall_amount', ['sum:PT1H', 'point:PT1H', 'sum:PT10M', 'point:PT10M'], 1], snow: ['surface_snow_thickness', ['point:PT0S'], 0],
  sun: ['duration_of_sunshine', ['sum:PT1H', 'sum:PT10M'], 2, 1 / 60], radiation: ['surface_downwelling_shortwave_flux_in_air', ['mean:PT1M', 'mean:PT10M', 'mean:PT1H'], 2],
  visibility: ['visibility_in_air', ['point:PT0S'], 2, .001], cloud: ['cloud_area_fraction', ['point:PT0S'], 0, 12.5],
};
const SPANS = { PT1H: HOUR, PT10M: 10 * MINUTE };
export function gateRows(coverages) {
  const series = new Map(), { put, rows } = gather();
  for (const c of coverages) for (const [name, { values }] of Object.entries(c.ranges)) series.set(name, [...series.get(name) ?? [], [c.domain.axes.t.values, values]]);
  for (const [q, [names, ways, height, factor = 1]] of Object.entries(GATED)) {
    const best = [...series.keys()].map(key => { const [name, level, method, period] = key.split(':'), way = ways.indexOf(`${method}:${period}`); return { key, period, way, off: Math.abs(level - height), ok: way >= 0 && names.split('|').includes(name) }; })
      .filter(s => s.ok && series.get(s.key).some(([, values]) => values.some(v => cleanRow({ t: 0, [q]: v * factor })))).sort((a, b) => a.way - b.way || a.off - b.off)[0];
    if (best) for (const [times, values] of series.get(best.key)) times.forEach((t, i) => { if (values[i] !== null) put(Date.parse(t), { [q]: values[i] * factor, ...(q === 'rain' ? { span: SPANS[best.period] } : q === 'sun' ? { sunSpan: SPANS[best.period] } : {}) }); });
  }
  return rows();
}
// One result comes alone, not in a list; none is a 404.
export const coveragesOf = data => data.coverages ?? (data.ranges ? [data] : []);
const gateAsk = (url, ...more) => ask(url, ...more).then(coveragesOf, error => { if (/HTTP 404/.test(error.message)) return []; throw error; });
const gate = {
  name: 'EUMETNET MeteoGate', url: 'https://www.eumetnet.eu/', licence: 'CC BY 4.0', area: [-32, 27, 46, 82], reach: 21 * HOUR,
  async list(box, { now }) {
    const [w, s, e, n] = box.map(v => v.toFixed(3)), span = `${iso(now - 3 * HOUR)}:00Z/${iso(now)}:00Z`;
    const [data, { heights, terrain }, names] = await Promise.all([gateAsk(`${GATE}/area?coords=POLYGON((${w}+${s},${e}+${s},${e}+${n},${w}+${n},${w}+${s}))&datetime=${span}`),
      ask(new URL('station-heights.json', import.meta.url).href, 'json', DAY), ask(`${GATE}/locations?bbox=${[w, s, e, n]}`, 'json', DAY).catch(() => ({ features: [] }))]);
    const all = new Map(), named = new Map(names.features.map(f => [f.id, f.properties.name]));
    for (const c of data) { const id = c['metocean:wigosId']; all.set(id, [...all.get(id) ?? [], c]); }
    return [...all].map(([id, list]) => { const { x, y } = list[0].domain.axes; return station('gate', id, { name: calm(named.get(id) ?? id), lat: y.values[0], lon: x.values[0], elevation: heights[id] ?? terrain[id] ?? null, terrain: !(id in heights), rows: gateRows(list) }); });
  },
  series: async ({ code }, { now }) => gateRows(await gateAsk(`${GATE}/locations/${code}?datetime=${iso(now - DAY - HOUR)}:00Z/${iso(now)}:00Z`)),
};

// ---- MeteoSwiss ----
const SWISS = 'https://data.geo.admin.ch/ch.meteoschweiz.';
const SWISS_NOW = { temperature: ['tre200s0', 'ta1tows0'], dew: ['tde200s0', 'tdetows0'], humidity: ['ure200s0', 'uretows0'], wind: ['fu3010z0', 'fu3towz0'], gust: ['fu3010z1', 'fu3towz1'], direction: ['dkl010z0', 'dv1towz0'], pressure: ['prestas0'], msl: ['pp0qffs0'], rain: ['rre150z0'], sun: ['sre000z0'], radiation: ['gre000z0'], snow: ['htoauts0'] };
const swissRow = (r, t) => ({ t, span: 10 * MINUTE, sunSpan: 10 * MINUTE, ...Object.fromEntries(Object.entries(SWISS_NOW).map(([q, codes]) => [q, codes.map(c => number(r[c])).find(v => v !== null)])) });
export const swissStations = async () => table(await ask(`${SWISS}ogd-smn/ogd-smn_meta_stations.csv`, 'latin1', DAY)).map(s => ({ code: s.station_abbr, wigos: s.station_wigos_id, name: s.station_name, since: +(s.station_data_since ?? '').slice(6, 10) || null, lat: +s.station_coordinates_wgs84_lat, lon: +s.station_coordinates_wgs84_lon, elevation: Math.round(+s.station_height_masl) }));
const swiss = {
  name: 'MeteoSwiss', url: 'https://www.meteoswiss.admin.ch/', area: [5.8, 45.7, 10.6, 47.9],
  async list(box) {
    const [all, text] = await Promise.all([swissStations(), ask(`${SWISS}messwerte-aktuell/VQHA80.csv`, 'text')]), now = new Map(table(text).map(r => [r['Station/Location'], r]));
    return all.filter(s => now.has(s.code) && inside(box, s)).map(({ code, ...s }) => { const r = now.get(code), d = r.Date; return station('swiss', code, { ...s, rows: cleaned([swissRow(r, Date.UTC(+d.slice(0, 4), d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12)))]) }); });
  },
  // From midnight UTC on; the hours before come from MeteoGate (`also`).
  series: async ({ code }) => cleaned(table(await ask(`${SWISS}ogd-smn/${code.toLowerCase()}/ogd-smn_${code.toLowerCase()}_t_now.csv`, 'text')).map(r => { const [d, m, y, h, min] = r.reference_timestamp.split(/[. :]/); return swissRow(r, Date.UTC(+y, m - 1, +d, +h, +min)); })),
};

// The past is in files of a year or of ten, of up to 40 MB: only the part with the time wanted
// is asked for. A line is ten minutes, so that where a time is can be told from
// the length of the lines, better and better. Rows from `from` to `to`, or null where the file has them not.
const swissTime = s => { const m = s?.match(/(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d)/); return m ? Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5]) : NaN; };
export async function partOf(url, from, to, timeOf = swissTime, step = 10 * MINUTE) {
  const part = (a, b) => ask(url, 'text', DAY, 15e3, `${Math.round(a)}-${Math.round(b)}`), head = await part(0, 2999), names = head.slice(0, head.indexOf('\n') + 1), lines = head.slice(names.length).split('\n'), start = timeOf(lines[0]);
  if (!(start <= to)) return null;
  let low = { at: names.length, t: start }, high = null, length = lines[0].length + 1;
  const aim = Math.max(start, from - step);
  for (let tries = 0; tries < 16 && aim - low.t > 3 * HOUR; tries++) {
    const guess = low.at + (aim - low.t) / step * length, at = high && guess >= high.at ? (low.at + high.at) / 2 : guess, text = await part(at, at + 999);
    if (high && high.at - low.at < 1000) break;
    const skipped = text === null ? -1 : text.indexOf('\n') + 1, t = text === null ? NaN : timeOf(text.slice(skipped));
    if (!Number.isFinite(t)) { high = { at }; continue; }
    length = Math.max(20, (at + skipped - low.at) / Math.max(1, (t - low.t) / step));
    if (t <= aim) low = { at: at + skipped, t }; else high = { at };
  }
  const text = await part(low.at, low.at + ((to - low.t) / step + 20) * (length + 30));
  if (text === null) return null;
  const whole = text.slice(0, text.lastIndexOf('\n')), rows = table(names + whole).filter(r => { const t = timeOf(Object.values(r)[1]); return t >= from && t <= to; });
  return rows.length ? rows : null;
}
async function swissPast(code, from, to) {
  const c = code.toLowerCase(), file = name => `${SWISS}ogd-smn/${c}/ogd-smn_${c}_t_${name}.csv`, year = new Date(from).getUTCFullYear(), ten = Math.floor(year / 10) * 10, today = Math.floor(Date.now() / DAY) * DAY;
  const read = name => partOf(file(name), from, to).catch(error => { if (/HTTP 404/.test(error.message)) return null; throw error; });
  const old = from >= today ? [] : (year >= new Date().getUTCFullYear() - 1 ? await read('recent') : null) ?? await read(`historical_${ten}-${ten + 9}`) ?? [];
  const late = to >= today ? table(await ask(file('now'), 'text')) : [];
  return cleaned([...old, ...late].map(r => swissRow(r, swissTime(r.reference_timestamp))));
}
Object.assign(swiss, {
  listPast: async (box, more) => eachOf(swiss, (await swissStations()).filter(s => inside(box, s) && !(s.since > new Date(more.now).getUTCFullYear())).map(({ code, ...s }) => station('swiss', code, s)), more),
  seriesPast: ({ code }, { now }) => swissPast(code, now - DAY - HOUR, now),
});

// ---- GeoSphere Austria ----
const AUSTRIA = 'https://dataset.api.hub.geosphere.at/v1/station/', TAWES = { TL: 'temperature', TP: 'dew', RF: 'humidity', FF: 'wind', FFX: 'gust', DD: 'direction', P: 'pressure', PRED: 'msl', RR: 'rain', SO: 'sun', GLOW: 'radiation', SCHNEE: 'snow' };
export function austrianRows({ timestamps, features }) {
  return new Map(features.map(({ properties: { station: id, parameters } }) => [String(id), cleaned(timestamps.map((t, i) => {
    const row = { t: Date.parse(t.replace('+00:00', ':00Z')), span: 10 * MINUTE, sunSpan: 10 * MINUTE };
    for (const [name, q] of Object.entries(TAWES)) { const v = number(parameters[name]?.data[i]); if (v !== null) row[q] = q === 'wind' || q === 'gust' ? v * KMH : q === 'sun' ? v / 60 : v; }
    return row;
  }))]));
}
const austrian = (ids, from, now) => ask(`${AUSTRIA}historical/tawes-v1-10min?parameters=${Object.keys(TAWES)}&start=${iso(from)}&end=${iso(now)}&station_ids=${ids}`).then(austrianRows);
const geosphere = {
  name: 'GeoSphere Austria', url: 'https://data.hub.geosphere.at/', licence: 'CC BY 4.0', area: [9.4, 46.3, 17.2, 49.1],
  async list(box, { now }) {
    const { stations } = await ask(`${AUSTRIA}current/tawes-v1-10min/metadata`, 'json', DAY), here = stations.filter(s => s.is_active && inside(box, s));
    if (!here.length) return [];
    const rows = await austrian(here.map(s => s.id), now - 80 * MINUTE, now);
    return here.filter(s => rows.has(String(s.id))).map(s => station('geosphere', s.id, { name: calm(s.name), lat: s.lat, lon: s.lon, elevation: Math.round(s.altitude), rows: rows.get(String(s.id)) }));
  },
  series: async ({ code }, { now }) => (await austrian([code], now - DAY - HOUR, now)).get(code) ?? [],
};

// The network in use has three months; before, the checked values since 1992, with other names and stations.
const KLIMA = { tl: 'temperature', rf: 'humidity', ff: 'wind', ffx: 'gust', dd: 'direction', p: 'pressure', pred: 'msl', rr: 'rain', so: 'sun', cglo: 'radiation', sh: 'snow' }, TAWES_REACH = 85 * DAY;
const klimaRows = data => { for (const { properties } of data.features) properties.parameters = Object.fromEntries(Object.entries(KLIMA).flatMap(([name, q]) => properties.parameters[name] ? [[Object.keys(TAWES).find(k => TAWES[k] === q), properties.parameters[name]]] : [])); return austrianRows(data); };
const klima = (ids, from, now) => ask(`${AUSTRIA}historical/klima-v2-10min?parameters=${Object.keys(KLIMA)}&start=${iso(from)}&end=${iso(now)}&station_ids=${ids}`, 'json', DAY, 30e3).then(data => klimaRows(structuredClone(data)));
Object.assign(geosphere, {
  async listPast(box, { now, centre, most }) {
    if (now > Date.now() - TAWES_REACH) return geosphere.list(box, { now });
    const { stations } = await ask(`${AUSTRIA}historical/klima-v2-10min/metadata`, 'json', DAY), here = stations.filter(s => inside(box, s) && Date.parse(s.valid_from) <= now && Date.parse(s.valid_to) >= now).filter((s, i, all) => all.findIndex(o => o.name === s.name && Math.abs(o.lat - s.lat) + Math.abs(o.lon - s.lon) < .01) === i).sort((a, b) => distance(centre, a) - distance(centre, b)).slice(0, 3 * most);
    if (!here.length) return [];
    const rows = await klima(here.map(s => s.id), now - 80 * MINUTE, now);
    return here.filter(s => rows.has(String(s.id))).map(s => station('geosphere', s.id, { name: calm(s.name), lat: s.lat, lon: s.lon, elevation: Math.round(s.altitude), klima: true, rows: rows.get(String(s.id)) }));
  },
  seriesPast: async (s, { now }) => s.klima ? (await klima([s.code], now - DAY - HOUR, now)).get(s.code) ?? [] : geosphere.series(s, { now }),
});

// ---- South Tyrol ----
const BOLZANO = 'https://geoservices.buergernetz.bz.it/services/meteo/v1/', SENSORS = { LT: 'temperature', LF: 'humidity', WG: 'wind', 'WG.BOE': 'gust', WR: 'direction', 'LD.RED': 'msl', N: 'rain', HS: 'snow', GS: 'radiation', SD: 'sun' };
const bolzanoTime = s => Date.parse(s.replace(/CES?T$/, zone => zone === 'CEST' ? '+02:00' : '+01:00'));
const bolzanoValue = (q, v) => ({ [q]: q === 'wind' || q === 'gust' ? v * KMH : q === 'sun' ? v / 60 : v });
const bolzano = {
  name: 'Meteo Alto Adige', url: 'https://meteo.provincia.bz.it/', licence: 'CC0', area: [10.3, 46.2, 12.5, 47.1],
  async list(box) {
    const [{ features }, sensors] = await Promise.all([ask(`${BOLZANO}stations`, 'json', DAY), ask(`${BOLZANO}sensors`)]), at = new Map();
    for (const { SCODE, TYPE, VALUE, DATE } of sensors) if (TYPE in SENSORS && DATE && Number.isFinite(VALUE)) { if (!at.has(SCODE)) at.set(SCODE, { types: [], ...gather() }); at.get(SCODE).types.push(TYPE); at.get(SCODE).put(bolzanoTime(DATE), bolzanoValue(SENSORS[TYPE], VALUE)); }
    // The rain of this list is of the last reading only, too short to show.
    return features.map(f => f.properties).filter(p => at.has(p.SCODE) && inside(box, { lat: p.LAT, lon: p.LONG })).map(p => station('bolzano', p.SCODE, { name: p.NAME_I === p.NAME_D ? p.NAME_I : `${p.NAME_I} · ${p.NAME_D}`, lat: p.LAT, lon: p.LONG, elevation: p.ALT, sensors: at.get(p.SCODE).types, rows: at.get(p.SCODE).rows().map(({ rain, span, ...row }) => row) }));
  },
  async series({ code, sensors }, { now }) {
    const day = t => new Date(t + HOUR).toISOString().replace(/\D/g, '').slice(0, 12), { put, rows } = gather();
    await Promise.all(sensors.map(async type => {
      const list = (await ask(`${BOLZANO}timeseries?station_code=${code}&sensor_code=${type}&date_from=${day(now - DAY - HOUR)}&date_to=${day(now + 2 * HOUR)}`).catch(() => [])).filter(r => r.DATE && Number.isFinite(r.VALUE)).map(r => [bolzanoTime(r.DATE), r.VALUE]).sort((a, b) => a[0] - b[0]);
      // How often it reports: five minutes for the rain, ten for the rest.
      const gaps = list.slice(1).map(([t], i) => t - list[i][0]).sort((a, b) => a - b), step = gaps[gaps.length >> 1] || 10 * MINUTE;
      for (const [t, v] of list) put(t, { ...bolzanoValue(SENSORS[type], v), ...(type === 'N' ? { span: step } : type === 'SD' ? { sunSpan: step } : {}) });
    }));
    return rows();
  },
};

// Every value since about 2010, one station and one quantity at a time.
bolzano.listPast = async (box, more) => eachOf(bolzano, (await bolzano.list(box)).map(({ rows, ...s }) => s), more);

// ---- Trentino ----
// One answer for each station, of today and yesterday: only the nearest are asked.
const TRENTO = 'https://dati.meteotrentino.it/service.asmx/';
export function trentinoRows(xml) {
  const { put, rows } = gather(), each = (tag, fields) => { for (const [, body] of xml.matchAll(new RegExp(`<${tag}[ >]([\\s\\S]*?)</${tag}>`, 'g'))) { const at = body.match(/<date>([^<]+)/)?.[1]; if (at) put(Date.parse(at.replace(/([+-]\d\d)$/, '$1:00')), fields(name => number(body.match(new RegExp(`<${name}>([^<]+)`))?.[1]))); } };
  each('air_temperature', v => ({ temperature: v('value') })); each('precipitation', v => ({ rain: v('value'), span: 15 * MINUTE })); each('relative_humidity', v => ({ humidity: v('value') }));
  each('global_radiation', v => ({ radiation: v('value') })); each('snow_depth', v => ({ snow: v('value') }));
  each('wind10m', v => ({ wind: v('speed_value') * KMH, gust: v('windgust') === null ? null : v('windgust') * KMH, direction: v('direction_value') }));
  return rows();
}
const trentino = {
  name: 'Meteotrentino', url: 'https://www.meteotrentino.it/', licence: 'CC BY 4.0', area: [10.4, 45.6, 12, 46.6],
  async list(box, { centre, most }) {
    const { sites } = await ask(`${TRENTO}listaStazioniJson`, 'json', DAY), at = s => ({ lat: s.latitudine, lon: s.longitudine });
    const near = sites.filter(s => !s.fine && inside(box, at(s))).sort((a, b) => distance(centre, at(a)) - distance(centre, at(b))).slice(0, most);
    const all = await Promise.all(near.map(async s => station('trentino', s.codice, { name: s.nome, ...at(s), elevation: s.quota, rows: await this.series({ code: s.codice }).catch(() => []) })));
    return all;
  },
  series: async ({ code }) => trentinoRows(await ask(`${TRENTO}getLastDataOfMeteoStation?codice=${code}`, 'text')),
};

// A week, in another form.
const TRENTINE = { 'prec(mm)': 'rain', 'ta(°C)': 'temperature', 'vvmed(m/s)': 'wind', 'vvmax(m/s)': 'gust', 'dvmed(gN)': 'direction', 'umid(%)': 'humidity', 'press(hPa)': 'pressure', 'radsg(W/mq)': 'radiation', 'hs(cm)': 'snow' };
export function trentinoWeek({ features }) {
  const { put, rows } = gather();
  for (const { properties: p } of features) put(Date.parse(p.datetime.replace(/([+-]\d\d)$/, '$1:00')), { span: 5 * MINUTE, ...Object.fromEntries(Object.entries(TRENTINE).flatMap(([name, q]) => number(p[name]) === null ? [] : [[q, p[name] * (q === 'wind' || q === 'gust' ? KMH : 1)]])) });
  return rows();
}
Object.assign(trentino, {
  reach: 5.9 * DAY,
  async listPast(box, more) { const { sites } = await ask(`${TRENTO}listaStazioniJson`, 'json', DAY); return eachOf(trentino, sites.filter(s => !s.fine && inside(box, { lat: s.latitudine, lon: s.longitudine })).map(s => station('trentino', s.codice, { name: s.nome, lat: s.latitudine, lon: s.longitudine, elevation: s.quota })), more); },
  seriesPast: async ({ code }, { now }) => trentinoWeek(await ask(`${TRENTO}datiRealtimeUnaStazione?stazione=${code}&h=${Math.min(168, Math.ceil((Date.now() - now) / HOUR) + 26)}`, 'json', FRESH, 30e3)),
});

// ---- Veneto ----
// Hours are of winter time all year.
const VENETO = 'https://api.arpa.veneto.it/REST/v1/meteo_meteogrammi', VENETIAN = { TARIA2M: 'temperature', UMID2M: 'humidity', VVENTO10M: 'wind', DVENTO10M: 'direction', PRESS: 'msl', RADSOL: 'radiation', PREC: 'rain' }, winter = s => Date.parse(`${s.slice(0, 19)}+01:00`);
export function venetianValue(tipo, valore) {
  const q = VENETIAN[tipo]; if (!q || valore === null) return {};
  const wind = q === 'wind' && String(valore).startsWith('{') ? JSON.parse(valore) : null;
  return wind ? { wind: wind.VELOCITA * KMH, direction: wind.DIREZIONE } : { [q]: q === 'wind' ? valore * KMH : +valore };
}
const veneto = {
  name: 'ARPA Veneto', url: 'https://www.arpa.veneto.it/', licence: 'CC BY 4.0', area: [10.6, 44.7, 13.2, 46.7],
  async list(box) {
    const answers = await Promise.allSettled([18, 19, 12, 20, 22].map(kind => ask(`${VENETO}?rete=MGRAMMI&coordcd=${kind}&orario=0`))), at = new Map();
    if (answers.every(a => a.status === 'rejected')) throw answers[0].reason;
    for (const { value } of answers) for (const r of value?.data ?? []) {
      if (!inside(box, { lat: r.latitudine, lon: r.longitudine })) continue;
      if (!at.has(r.codseqst)) at.set(r.codseqst, { about: r, ...gather() });
      at.get(r.codseqst).put(winter(r.dataora), venetianValue(r.tipo, r.valore));
    }
    return [...at].map(([code, { about: r, rows }]) => station('veneto', code, { name: r.nome_stazione, lat: r.latitudine, lon: r.longitudine, elevation: Math.round(r.quota), rows: rows() }));
  },
  async series({ code }) {
    const { data } = await ask(`${VENETO}_tabella?codseqst=${code}`), { put, rows } = gather();
    for (const r of data) put(winter(r.dataora), { ...venetianValue(r.tipo, r.valore), ...(r.tipo === 'PREC' ? { span: 5 * MINUTE } : {}) });
    return rows();
  },
};

// The table of a station begins two days ago, at midnight.
Object.assign(veneto, { reach: 1.9 * DAY, listPast: async (box, more) => eachOf(veneto, (await veneto.list(box)).map(({ rows, ...s }) => s), more) });

// ---- All of Italy ----
// ItaliaMeteo collects the networks of the regions, and MeteoNetwork's volunteers.
// What is older than some ten days it gives only to who has logged in (`reach`).
// Values in the codes of WMO's BUFR: [quantity, periods in order, factor, offset].
const HUB = 'https://meteohub.agenziaitaliameteo.it/api/observations', BUFR = { B12101: ['temperature', ['254,0,0', '0,0,900', '0,0,3600'], 1, -273.15], B13003: ['humidity', ['254,0,0', '0,0,900', '0,0,3600']], B11002: ['wind', ['254,0,0', '0,0,900', '200,0,900', '0,0,3600'], KMH], B11001: ['direction', ['254,0,0', '200,0,900', '200,0,3600']], B11041: ['gust', ['2,0,3600', '2,0,900', '254,0,0'], KMH],
  B13011: ['rain', [900, 600, 300, 1800, 3600, 60].map(s => `1,0,${s}`)], B10004: ['pressure', ['254,0,0'], .01], B13013: ['snow', ['254,0,0'], 100], B14198: ['radiation', ['254,0,0', '0,0,900', '0,0,3600']] };
export function hubRows(products) {
  const { put, rows } = gather();
  for (const [code, [q, ways, factor = 1, offset = 0]] of Object.entries(BUFR)) {
    const best = products.filter(p => p.var === code && ways.includes(p.trange) && p.val.length).sort((a, b) => ways.indexOf(a.trange) - ways.indexOf(b.trange))[0];
    // `rel` 0 marks a value that failed a check.
    for (const { val, ref, rel } of best?.val ?? []) if (rel !== 0) put(Date.parse(`${ref}Z`), { [q]: Math.round((val * factor + offset) * 100) / 100, ...(q === 'rain' ? { span: +best.trange.split(',')[2] * 1000 } : {}) });
  }
  return rows();
}
const hub = ([w, s, e, n], from, now, more = '') => ask(`${HUB}?q=reftime: >=${iso(from).replace('T', ' ')},<=${iso(now).replace('T', ' ')};license:CCBY_COMPLIANT;product:${Object.keys(BUFR).join(' or ')}&lonmin=${w.toFixed(4)}&latmin=${s.toFixed(4)}&lonmax=${e.toFixed(4)}&latmax=${n.toFixed(4)}${more}`, 'json', FRESH, 30e3).then(d => d.data ?? []);
export const hubKey = (lat, lon) => `${lat.toFixed(3)},${lon.toFixed(3)}`;
const italia = {
  name: 'ItaliaMeteo MeteoHub', url: 'https://meteohub.agenziaitaliameteo.it/', licence: 'CC BY 4.0', reach: 7.5 * DAY, area: [6.5, 35.4, 18.6, 47.2],
  async list(box, { now }) {
    const [data, { italy }] = await Promise.all([hub(box, now - 3 * HOUR, now), ask(new URL('station-heights.json', import.meta.url).href, 'json', DAY)]);
    return data.map(({ stat: { lat, lon, net, details }, prod }) => {
      const name = String(details?.find(d => d.var === 'B01019')?.val ?? net).replace(/^T\d{4} - (SM )?/, '');
      return station('italia', `${net}|${lat}|${lon}`, { name: net === 'mnw' ? `MeteoNetwork ${name}` : calm(name), lat, lon, net, elevation: italy?.[hubKey(lat, lon)] ?? null, terrain: true, rows: hubRows(prod) });
    });
  },
  series: async ({ lat, lon, net }, { now }) => hubRows((await hub([lon - .0006, lat - .0006, lon + .0006, lat + .0006], now - DAY, now)).filter(d => d.stat.net === net).flatMap(d => d.prod)),
  // The altitude it declares, one station at a time.
  async height({ lat, lon, net }, { now }) {
    const d = await ask(`${HUB}?q=reftime: >=${iso(now - 3 * HOUR).replace('T', ' ')},<=${iso(now).replace('T', ' ')};license:CCBY_COMPLIANT&lat=${lat}&lon=${lon}&networks=${net}&stationDetails=true`), v = number(d.data?.[0]?.stat.details.find(x => x.var === 'B07030')?.val);
    return v === null ? null : Math.round(v);
  },
};

// ---- Lombardy and Catalonia ----
// Open-data portals of the same make: a list of stations, and measurements one value a line.
const LOMBARDY = 'https://www.dati.lombardia.it/resource/', LOMBARD = { Temperatura: 'temperature', 'Umidità Relativa': 'humidity', 'Velocità Vento': 'wind', 'Direzione Vento': 'direction', Precipitazione: 'rain', 'Radiazione Globale': 'radiation', 'Altezza Neve': 'snow' };
const local = t => new Date(t + HOUR).toISOString().slice(0, 19);
const lombardRows = (sensors, lines) => { const { put, rows } = gather(); for (const { idsensore, data, valore } of lines) { const q = sensors[idsensore]; if (q && +valore > -900) put(winter(data), { [q]: q === 'wind' ? valore * KMH : +valore, ...(q === 'rain' ? { span: 10 * MINUTE } : {}) }); } return rows(); };
const lombardia = {
  name: 'ARPA Lombardia', url: 'https://www.dati.lombardia.it/', licence: 'CC0', area: [8.4, 44.6, 11.5, 46.7],
  async list(box) {
    const all = await ask(`${LOMBARDY}nf78-nj6b.json?$select=idsensore,tipologia,idstazione,nomestazione,quota,lat,lng&$where=datastop is null&$limit=5000`, 'json', DAY), at = new Map();
    for (const s of all) if (LOMBARD[s.tipologia] && inside(box, { lat: +s.lat, lon: +s.lng })) { if (!at.has(s.idstazione)) at.set(s.idstazione, { about: s, sensors: {} }); at.get(s.idstazione).sensors[s.idsensore] = LOMBARD[s.tipologia]; }
    if (!at.size) return [];
    // They come some hours late: the last hour there is.
    const [{ last }] = await ask(`${LOMBARDY}647i-nhxk.json?$select=max(data) as last`);
    const lines = await ask(`${LOMBARDY}647i-nhxk.json?$select=idsensore,data,valore&$where=data > '${local(winter(last) - 70 * MINUTE)}'&$limit=50000`), by = new Map();
    for (const l of lines) by.set(l.idsensore, [...by.get(l.idsensore) ?? [], l]);
    return [...at].map(([code, { about: s, sensors }]) => station('lombardia', code, { name: s.nomestazione, lat: +s.lat, lon: +s.lng, elevation: Math.round(+s.quota), sensors, rows: lombardRows(sensors, Object.keys(sensors).flatMap(id => by.get(id) ?? [])) }));
  },
  series: async ({ sensors }, { now }) => lombardRows(sensors, await ask(`${LOMBARDY}647i-nhxk.json?$select=idsensore,data,valore&$where=idsensore in(${Object.keys(sensors).map(id => `'${id}'`)}) and data > '${local(now - DAY - 5 * HOUR)}'&$limit=20000`)),
};
// This table has the current months; those of each quantity, all since 2011.
const LOMBARD_PAST = { Temperatura: ['w9wd-u6jh', 'd4kj-kbpj'], 'Umidità Relativa': ['823w-fh4c', 'xpun-8722'], 'Velocità Vento': ['hu5q-68e3', 'x9gp-z9xx'], 'Direzione Vento': ['purm-rsjf', 'ypty-e75m'], Precipitazione: ['pstb-pga6', '2kar-pnuk'] };
const LOMBARD_TABLES = Object.fromEntries(Object.entries(LOMBARD_PAST).map(([name, ids]) => [LOMBARD[name], ids]));
async function lombardLines(sensors, from, to) {
  const lines = async (id, own) => own.length ? ask(`${LOMBARDY}${id}.json?$select=idsensore,data,valore&$where=idsensore in(${own.map(s => `'${s}'`)}) and data between '${local(from)}' and '${local(to)}'&$limit=50000`, 'json', DAY, 30e3) : [];
  const all = Object.keys(sensors), early = from < Date.UTC(2021, 0, 1) - HOUR ? 1 : 0;
  const parts = await Promise.all([early ? [] : lines('647i-nhxk', all), ...(Date.now() - to < 60 * DAY ? [] : Object.entries(LOMBARD_TABLES).map(([q, ids]) => lines(ids[early], all.filter(s => sensors[s] === q))))]);
  return parts.flat();
}
Object.assign(lombardia, {
  async listPast(box, { now, centre, most }) {
    if (now < Date.UTC(2011, 0, 2)) return [];
    const all = await ask(`${LOMBARDY}nf78-nj6b.json?$select=idsensore,tipologia,idstazione,nomestazione,quota,lat,lng,datastart,datastop&$limit=5000`, 'json', DAY), at = new Map();
    for (const s of all) if (LOMBARD[s.tipologia] && inside(box, { lat: +s.lat, lon: +s.lng }) && !(winter(s.datastart ?? '') > now) && !(winter(s.datastop ?? '') < now)) { if (!at.has(s.idstazione)) at.set(s.idstazione, { about: s, sensors: {} }); at.get(s.idstazione).sensors[s.idsensore] = LOMBARD[s.tipologia]; }
    const near = [...at].sort(([, a], [, b]) => distance(centre, { lat: +a.about.lat, lon: +a.about.lng }) - distance(centre, { lat: +b.about.lat, lon: +b.about.lng })).slice(0, 2 * most); if (!near.length) return [];
    const lines = await lombardLines(Object.assign({}, ...near.map(([, { sensors }]) => sensors)), now - 70 * MINUTE, now);
    return near.map(([code, { about: s, sensors }]) => station('lombardia', code, { name: s.nomestazione, lat: +s.lat, lon: +s.lng, elevation: Math.round(+s.quota), sensors, rows: lombardRows(sensors, lines) }));
  },
  seriesPast: async ({ sensors }, { now }) => lombardRows(sensors, await lombardLines(sensors, now - DAY - HOUR, now)),
});
const CATALONIA = 'https://analisi.transparenciacatalunya.cat/resource/', CATALAN = { 30: 'wind', 31: 'direction', 32: 'temperature', 33: 'humidity', 34: 'pressure', 35: 'rain', 36: 'radiation', 38: 'snow', 50: 'gust' };
const catalanRows = lines => { const { put, rows } = gather(); for (const { codi_variable, data_lectura, valor_lectura } of lines) { const q = CATALAN[codi_variable]; if (q) put(Date.parse(`${data_lectura.slice(0, 19)}Z`), { [q]: q === 'wind' || q === 'gust' ? valor_lectura * KMH : +valor_lectura, ...(q === 'rain' ? { span: 30 * MINUTE } : {}) }); } return rows(); };
const catalanLines = (where, limit) => ask(`${CATALONIA}nzvn-apee.json?$select=codi_estacio,codi_variable,data_lectura,valor_lectura&$where=codi_variable in(${Object.keys(CATALAN).map(v => `'${v}'`)}) and ${where}&$limit=${limit}`);
// The portal gives altitudes in tenths of a metre.
const catalunya = {
  name: 'Meteocat', url: 'https://www.meteo.cat/', area: [.1, 40.4, 3.4, 42.9],
  async list(box, { now }) {
    const [all, lines] = await Promise.all([ask(`${CATALONIA}yqwd-vj5e.json?$limit=2000`, 'json', DAY), catalanLines(`data_lectura > '${iso(Math.floor(now / HOUR) * HOUR - 4 * HOUR)}:00'`, 50000)]), by = new Map();
    for (const l of lines) by.set(l.codi_estacio, [...by.get(l.codi_estacio) ?? [], l]);
    return all.filter(s => by.has(s.codi_estacio) && inside(box, { lat: +s.latitud, lon: +s.longitud })).map(s => station('catalunya', s.codi_estacio, { name: s.nom_estacio, lat: +s.latitud, lon: +s.longitud, elevation: Math.round(+s.altitud / 10), rows: catalanRows(by.get(s.codi_estacio)) }));
  },
  series: async ({ code }, { now }) => catalanRows(await catalanLines(`codi_estacio='${code}' and data_lectura > '${iso(now - DAY - 3 * HOUR)}:00'`, 5000)),
};

const between = (from, to) => `data_lectura between '${iso(from)}:00' and '${iso(to)}:00'`;
Object.assign(catalunya, {
  async listPast(box, { now }) {
    const [all, lines] = await Promise.all([ask(`${CATALONIA}yqwd-vj5e.json?$limit=2000`, 'json', DAY), catalanLines(between(now - 80 * MINUTE, now), 50000)]), by = new Map();
    for (const l of lines) by.set(l.codi_estacio, [...by.get(l.codi_estacio) ?? [], l]);
    return all.filter(s => by.has(s.codi_estacio) && inside(box, { lat: +s.latitud, lon: +s.longitud })).map(s => station('catalunya', s.codi_estacio, { name: s.nom_estacio, lat: +s.latitud, lon: +s.longitud, elevation: Math.round(+s.altitud / 10), rows: catalanRows(by.get(s.codi_estacio)) }));
  },
  seriesPast: async ({ code }, { now }) => catalanRows(await catalanLines(`codi_estacio='${code}' and ${between(now - DAY - HOUR, now)}`, 5000)),
});

// ---- Japan ----
const JAPAN = 'https://www.jma.go.jp/bosai/amedas/', tokyo = t => new Date(t + 9 * HOUR).toISOString().replace(/\D/g, '');
const japaneseRow = (r, t) => { const v = name => r[name]?.[1] === 0 ? r[name][0] : null, wind = v('wind'); return { t, temperature: v('temp'), humidity: v('humidity'), wind: wind === null ? null : wind * KMH, direction: v('windDirection') ? v('windDirection') * 22.5 % 360 : null, pressure: v('pressure'), msl: v('normalPressure'), rain: v('precipitation10m'), span: 10 * MINUTE, sun: v('sun10m'), sunSpan: 10 * MINUTE, snow: v('snow'), visibility: v('visibility') === null ? null : v('visibility') / 1000 }; };
const japan = {
  name: 'Japan Meteorological Agency', url: 'https://www.jma.go.jp/', licence: 'PDL 1.0', area: [122, 20, 154, 46], reach: 9 * DAY,
  async list(box, { now: at, past } = {}) {
    const [all, last] = await Promise.all([ask(`${JAPAN}const/amedastable.json`, 'json', DAY), past ? null : ask(`${JAPAN}data/latest_time.txt`, 'text')]), t = past ? Math.floor(at / 6e5) * 6e5 : Date.parse(last.trim()), now = await ask(`${JAPAN}data/map/${tokyo(t).slice(0, 14)}.json`);
    return Object.entries(all).map(([code, s]) => ({ code, name: s.enName, lat: s.lat[0] + s.lat[1] / 60, lon: s.lon[0] + s.lon[1] / 60, elevation: s.alt, now: now[code] })).filter(s => s.now && inside(box, s))
      .map(({ code, now: r, ...s }) => station('japan', code, { ...s, rows: cleaned([japaneseRow(r, t)]), hour: number(r.precipitation1h?.[0]) }));
  },
  async series({ code }, { now }) {
    const from = Math.floor(now / (3 * HOUR)) * 3 * HOUR, parts = await Promise.allSettled(Array.from({ length: 9 }, (_, i) => { const s = tokyo(from - i * 3 * HOUR); return ask(`${JAPAN}data/point/${code}/${s.slice(0, 8)}_${s.slice(8, 10)}.json`); }));
    return cleaned(parts.flatMap(p => Object.entries(p.value ?? {})).map(([s, r]) => japaneseRow(r, Date.UTC(+s.slice(0, 4), s.slice(4, 6) - 1, +s.slice(6, 8), s.slice(8, 10) - 9, +s.slice(10, 12)))));
  },
};

// ---- Airports of the whole world (METAR), through Iowa State University ----
const IOWA = 'https://iem.weather.im/', celsius = f => f === null || f === undefined ? null : (f - 32) / 1.8;
// A network's extent is a rectangle in well-known binary, as hexadecimal digits.
export function extentOf(hex) {
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], h => parseInt(h, 16)); if (bytes.length < 29) return null;
  const view = new DataView(bytes.buffer), from = view.getUint32(1, true) & 0x20000000 ? 17 : 13, xs = [], ys = [];
  for (let i = from; i + 16 <= bytes.length; i += 16) { xs.push(view.getFloat64(i, true)); ys.push(view.getFloat64(i + 8, true)); }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
// A visibility of 10 km means that or more. Only North America's reports have the rain (networks by
// state, as CO_ASOS): for the others (IT__ASOS) the 0 given is not a measurement.
export const metarRow = (r, wet) => ({ t: Date.parse(r.utc_valid.replace(/(T\d\d:\d\d)Z$/, '$1:00Z')), temperature: celsius(r.tmpf), dew: celsius(r.dwpf), humidity: r.relh, wind: r.sknt === null ? null : r.sknt * 1.852, gust: r.gust == null ? null : r.gust * 1.852, direction: r.drct, msl: r.mslp ?? (r.alti ? r.alti * 33.8639 : null), visibility: r.vsby === null ? null : r.vsby * 1.609, rain: !wet || r.p01i == null ? null : r.p01i * 25.4, span: HOUR });
const metar = {
  name: 'Iowa Environmental Mesonet (METAR)', url: 'https://iem.weather.im/', area: [-180, -90, 180, 90],
  async list(box) {
    const { data } = await ask(`${IOWA}api/1/networks.json`, 'json', DAY), c = middle(box);
    const near = data.filter(n => n.id.endsWith('_ASOS') && n.extent).map(n => ({ id: n.id, extent: extentOf(n.extent) })).filter(n => n.extent && meets(n.extent, box)).sort((a, b) => distance(c, middle(a.extent)) - distance(c, middle(b.extent))).slice(0, 6);
    const parts = await Promise.allSettled(near.map(async ({ id }) => {
      const [now, { features }] = await Promise.all([ask(`${IOWA}api/1/currents.json?network=${id}`), ask(`${IOWA}geojson/network/${id}.geojson`, 'json', DAY)]), heights = new Map(features.map(f => [f.id, f.properties.elevation]));
      return now.data.filter(r => r.utc_valid && inside(box, r)).map(r => station('metar', r.station, { name: r.name, lat: r.lat, lon: r.lon, elevation: number(heights.get(r.station)) === null ? null : Math.round(heights.get(r.station)), network: r.network, raw: r.raw, hour: id.includes('__') ? null : number(r.phour) === null ? null : r.phour * 25.4, rows: cleaned([metarRow(r, false)]) }));
    }));
    if (near.length && parts.every(p => p.status === 'rejected')) throw parts[0].reason;
    return parts.flatMap(p => p.value ?? []);
  },
  async series({ code, network, lon }, { now }) {
    // Days are the station's own; its clock by the longitude, with two hours to spare.
    const days = [...new Set([-26, -12, 2].map(h => iso(now + (h + lon / 15) * HOUR).slice(0, 10)))];
    const parts = await Promise.allSettled(days.map(d => ask(`${IOWA}api/1/obhistory.json?station=${code}&network=${network}&date=${d}`)));
    return cleaned(parts.flatMap(p => p.value?.data ?? []).map(r => metarRow(r, !network.includes('__')))).filter(r => r.t <= now + 10 * MINUTE);
  },
};
// Of the past, all stations of the networks around in one answer: that of each airport would be many.
metar.listPast = async function (box, { now, centre, most }) {
  const { data } = await ask(`${IOWA}api/1/networks.json`, 'json', DAY), c = middle(box);
  const near = data.filter(n => n.id.endsWith('_ASOS') && n.extent).map(n => ({ id: n.id, extent: extentOf(n.extent) })).filter(n => n.extent && meets(n.extent, box)).sort((a, b) => distance(c, middle(a.extent)) - distance(c, middle(b.extent))).slice(0, 6);
  const lists = await Promise.allSettled(near.map(({ id }) => ask(`${IOWA}geojson/network/${id}.geojson`, 'json', DAY))), day = iso(now).slice(0, 10);
  if (near.length && lists.every(l => l.status === 'rejected')) throw lists[0].reason;
  const all = lists.flatMap(l => l.value?.features ?? []).map(({ id, properties: p, geometry }) => ({ id, name: p.sname, network: p.network, elevation: number(p.elevation) === null ? null : Math.round(p.elevation), lat: geometry.coordinates[1], lon: geometry.coordinates[0], from: p.archive_begin, to: p.archive_end })).filter(s => inside(box, s) && s.from && s.from <= day && !(s.to && s.to < day)).sort((a, b) => distance(centre, a) - distance(centre, b)).slice(0, 2 * most);
  if (!all.length) return [];
  // It wants a pause between two requests.
  const patient = (...of) => ask(...of).catch(error => { if (!/HTTP (429|503)/.test(error.message)) throw error; return new Promise(done => setTimeout(done, 2000)).then(() => ask(...of)); });
  const minute = t => `${iso(t)}Z`, text = await patient(`${IOWA}cgi-bin/request/asos.py?${all.map(s => `station=${s.id}`).join('&')}&${['tmpf', 'dwpf', 'relh', 'drct', 'sknt', 'gust', 'alti', 'mslp', 'vsby', 'p01i'].map(d => `data=${d}`).join('&')}&sts=${minute(now - 80 * MINUTE)}&ets=${minute(now + MINUTE)}&tz=UTC&format=onlycomma&latlon=no&missing=empty&trace=0.0001&report_type=3&report_type=4`, 'text', DAY, 30e3), by = new Map();
  for (const { station: id, valid, ...values } of table(text, ',')) by.set(id, [...by.get(id) ?? [], { ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, number(v)])), utc_valid: `${valid.replace(' ', 'T')}Z` }]);
  return all.filter(s => by.has(s.id)).map(({ id, from, to, ...s }) => station('metar', id, { ...s, rows: cleaned(by.get(id).map(r => metarRow(r, !s.network.includes('__')))) }));
};

// ---- National stations of the whole world, hour by hour, through Meteostat ----
// Only for the past: what MeteoGate, Japan and others keep no longer. station-history.json (made by
// ../tools/weather-stations.mjs) has the stations. Gaps are filled there with forecasts, which are left out.
const METEOSTAT = 'https://data.meteostat.net/hourly/', STAT = { temp: ['temperature'], rhum: ['humidity'], prcp: ['rain'], wdir: ['direction'], wspd: ['wind'], wpgt: ['gust'], pres: ['msl'], snwd: ['snow'], tsun: ['sun'], cldc: ['cloud', 12.5] };
export function meteostatRows(text, from = -Infinity, to = Infinity) {
  const [head, ...lines] = text.split(/\r?\n/), names = head.split(','), out = [];
  for (const line of lines) {
    const c = line.split(','), t = Date.UTC(+c[0], c[1] - 1, +c[2], +c[3]); if (!(t >= from && t <= to)) continue;
    const row = { t, span: HOUR, sunSpan: HOUR };
    names.forEach((name, i) => { const of = STAT[name]; if (of && c[i] !== '' && !/mosmix|model|metno|forecast/i.test(c[names.indexOf(`${name}_source`)] ?? '')) row[of[0]] = c[i] * (of[1] ?? 1); });
    out.push(row);
  }
  return cleaned(out);
}
const unzipped = async bytes => { const u = new Uint8Array(bytes); return u[0] === 31 && u[1] === 139 ? new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(u); };
const meteostat = {
  name: 'Meteostat', url: 'https://meteostat.net/', licence: 'CC BY 4.0', area: [-180, -90, 180, 90], since: 18 * HOUR,
  async listPast(box, more) {
    const all = await ask(new URL('station-history.json', import.meta.url).href, 'json', DAY), year = new Date(more.now).getUTCFullYear();
    return eachOf(meteostat, all.map(([code, lat, lon, elevation, from, name]) => ({ code, lat, lon, elevation, from, name })).filter(s => s.from <= year && inside(box, s)).map(({ code, from, ...s }) => station('meteostat', code, s)), more);
  },
  async seriesPast({ code }, { now }) {
    const from = now - DAY - HOUR, years = [...new Set([from, now].map(t => new Date(t).getUTCFullYear()))];
    const parts = await Promise.allSettled(years.map(async y => meteostatRows(await unzipped(await ask(`${METEOSTAT}${y}/${code}.csv.gz`, 'arrayBuffer', DAY, 30e3)), from, now)));
    if (parts.every(p => p.status === 'rejected')) { if (/HTTP 404/.test(parts[0].reason.message)) return []; throw parts[0].reason; }
    return parts.flatMap(p => p.value ?? []);
  },
};

// In order: where two networks have the same station, the first gives the values.
export const NETWORKS = { bolzano, trentino, veneto, lombardia, swiss, geosphere, catalunya, japan, italia, gate, metar, meteostat };

// ---- The past ----
// A network's own `list` and `series` are for the present; where they cannot tell of another time
// (`now`), `listPast` and `seriesPast` do. `reach`: how far back it has anything, where
// not for years; `since`: how old the moment must be for it to be asked at all.
const readerOf = (network, what, past) => (past && network[`${what}Past`] || network[what]).bind(network);
const tells = (network, age, past) => past ? age <= (network.reach ?? Infinity) && age >= (network.since ?? 0) : !!network.list;
// The list of a network with one answer a station: the nearest, each with the rows of its day.
async function eachOf(network, stations, { centre, most, now }) {
  const near = stations.sort((a, b) => distance(centre, a) - distance(centre, b)).slice(0, Math.min(most, 10)), series = readerOf(network, 'series', true);
  const parts = await Promise.allSettled(near.map(s => series(s, { now })));
  if (near.length && parts.every(p => p.status === 'rejected')) throw parts[0].reason;
  return near.map((s, i) => ({ ...s, rows: parts[i].value ?? [] }));
}

// ---- All together ----
const OLDEST = 6 * HOUR;
// Two stations of one name up to 1.2 km apart are one too where ItaliaMeteo's copy has rough coordinates.
const COMMON = /^(meteo.*|passo|lago|monte|cima|ponte|valle|santa|santo|aeroporto|diga|rifugio|centro|citta|stazione)$/;
const wordsOf = name => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3 && !COMMON.test(w));
const named = (a, b) => (a.source === 'italia' || b.source === 'italia') && wordsOf(a.name).some(w => wordsOf(b.name).includes(w));
const level = (a, b, most) => a.elevation === null || b.elevation === null || Math.abs(a.elevation - b.elevation) < most;
function sameSite(a, b) {
  if (a.source === b.source) return false;
  if (a.wigos && a.wigos === b.code) return true;
  if (Math.abs(a.lat - b.lat) > .015) return false;
  const km = distance(a, b);
  return km < (b.source === 'metar' || b.source === 'meteostat' ? 1.5 : .6) ? a.terrain || b.terrain || level(a, b, 80) : km < 1.2 && level(a, b, 200) && named(a, b);
}
// The same site seen by more than one network becomes one station: what its own network lacks
// comes from the others, and everything where they are much fresher.
export function merge(lists) {
  const out = [];
  for (const source of Object.keys(NETWORKS)) for (const s of lists[source] ?? []) {
    const one = out.find(o => sameSite(o, s));
    if (!one) { out.push({ ...s, now: { ...s.now }, also: [] }); continue; }
    one.also.push(s);
    if (one.elevation === null || one.terrain && !s.terrain && s.elevation !== null) { one.elevation = s.elevation; one.terrain = s.terrain; }
    if (s.raw) one.raw = s.raw;
    if (s.now.t - one.now.t > 45 * MINUTE) one.now = { ...(s.now.t - one.now.t <= 1.5 * HOUR ? one.now : {}), ...s.now };
    else if (Math.abs(s.now.t - one.now.t) <= 1.5 * HOUR) for (const q of [...LATEST, 'rain']) if (one.now[q] === undefined && s.now[q] !== undefined) one.now[q] = s.now[q];
  }
  return out;
}
// The stations in a box [west, south, east, north]. `centre`, `most`: where networks with
// one answer a station begin and stop; `past`: `now` is a moment gone by. onUpdate(stations, done) is called as each network answers.
// Resolves with { stations, failed: [network names] }.
export async function stationsIn(box, { centre = middle(box), most = 12, now = Date.now(), past = false, onUpdate = () => {}, networks = NETWORKS } = {}) {
  const lists = {}, failed = [];
  await Promise.all(Object.entries(networks).filter(([, n]) => meets(n.area, box) && tells(n, Date.now() - now, past)).map(async ([id, network]) => {
    try {
      lists[id] = (await readerOf(network, 'list', past)(box, { centre, most, now, past })).map(s => { const at = latest(past ? s.rows.filter(r => r.t <= now + MINUTE) : s.rows); if (at && at.rain === undefined && s.hour != null) at.rain = s.hour; return { ...s, now: at }; }).filter(s => s.now && s.now.t > now - OLDEST && s.now.t < now + HOUR);
      onUpdate(merge(lists));
    } catch (error) { console.info('Stations:', id, error.message); failed.push(network.name); }
  }));
  return { stations: merge(lists), failed };
}
// The stations nearest to a place, each with its distance (km) and bearing; farther away where there are few.
export const withDistance = (stations, place) => stations.map(s => ({ ...s, distance: distance(place, s), bearing: bearing(place, s) })).sort((a, b) => a.distance - b.distance);
export async function stationsNear(place, { enough = 6, onUpdate = () => {}, ...options } = {}) {
  let got;
  for (const km of [30, 120]) {
    const near = list => withDistance(list, place).filter(s => s.distance <= km);
    got = await stationsIn(boxAround(place, km), { centre: place, ...options, onUpdate: list => onUpdate(near(list)) });
    got.stations = near(got.stations);
    if (got.stations.length >= enough) break;
  }
  return got;
}
// The rows of the last 24 hours: the station's own, then from the same site in
// other networks the hours before and after them and the quantities it has not.
export function joinRows(own, others) {
  let rows = own;
  for (const more of others) {
    const first = rows[0]?.t ?? Infinity, last = rows.at(-1)?.t ?? -Infinity, has = new Set(rows.flatMap(r => Object.keys(r)));
    // Not the rain of an hour which its own ten minutes already have in part.
    const extra = more.map(r => r.t < first - 5 * MINUTE || r.t > last + 5 * MINUTE ? r : cleanRow({ ...Object.fromEntries(Object.entries(r).filter(([q]) => !has.has(q))), t: r.t, span: r.span, sunSpan: r.sunSpan })).filter(Boolean);
    const at = new Map(rows.map(r => [r.t, r])); for (const r of extra) at.set(r.t, { ...r, ...at.get(r.t) });
    rows = [...at.values()].sort((a, b) => a.t - b.t);
  }
  return rows;
}
// The altitude of a station known only from the terrain, where its network can tell.
export async function heightOf(s, { now = Date.now(), networks = NETWORKS } = {}) {
  const one = s.terrain && [s, ...s.also].find(o => networks[o.source].height);
  return one ? networks[one.source].height(one, { now }) : null;
}
export async function seriesOf(s, { now = Date.now(), past = false, networks = NETWORKS } = {}) {
  const parts = await Promise.allSettled([s, ...s.also].map(one => readerOf(networks[one.source], 'series', past)(one, { now })));
  if (parts.every(p => p.status === 'rejected')) throw parts[0].reason;
  const [own, ...others] = parts.map(p => p.value ?? []);
  return joinRows(own, others).filter(r => r.t > now - DAY - HOUR && (!past || r.t <= now));
}

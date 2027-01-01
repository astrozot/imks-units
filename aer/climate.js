// How the climate of a place has changed, from a value a day over many years:
// years and seasons, two periods side by side, extremes and trends. The days come from
// ERA5 (../js/weatherpast.js) or a station (station-records.js), all as
//   { since (day, counted from 1970), high, low, mean? (°C), rain (mm), humidity? (%) }, null where there is none.
// No page code here, so that it runs in tests too.
const DAY = 864e5;
export const SEASONS = { year: null, winter: [12, 1, 2], spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11] };
// A year counts where hardly a day is missing; a period where most years count.
const WHOLE = .93, MOST = .7;
// The quantities: of which series, and what of it: 'mean', 'sum', the 'most' of a day, the
// 'longest' run of days, or the number of days that `test` is true of. `bar`: an amount, drawn from zero.
export const QUANTITIES = {
  temperature: { of: 'mean', make: 'mean', unit: '°' },
  rain: { of: 'rain', make: 'sum', unit: 'mm', bar: true },
  humidity: { of: 'humidity', make: 'mean', unit: '%' },
  hot: { of: 'high', test: v => v > 30, unit: 'd', bar: true },
  warmest: { of: 'high', test: (v, { high }) => v > high, unit: 'd', bar: true },
  tropical: { of: 'low', test: v => v >= 20, unit: 'd', bar: true },
  frost: { of: 'low', test: v => v < 0, unit: 'd', bar: true },
  coldest: { of: 'low', test: (v, { low }) => v < low, unit: 'd', bar: true },
  heavy: { of: 'rain', test: (v, { rain }) => v > rain, unit: 'd', bar: true },
  wettest: { of: 'rain', make: 'most', unit: 'mm', bar: true },
  dry: { of: 'rain', make: 'longest', test: v => v < 1, unit: 'd', bar: true },
};

// The days as arrays of numbers (NaN: none), each with its year and month.
export function prepare(series) {
  const n = series.high.length, numbers = list => Float32Array.from({ length: n }, (_, i) => list?.[i] ?? NaN), out = { n, high: numbers(series.high), low: numbers(series.low), rain: numbers(series.rain), humidity: numbers(series.humidity), year: new Int16Array(n), month: new Int8Array(n) };
  // A station's own mean only where it goes as far back as the lowest and highest: never two kinds in one series.
  const count = list => list.reduce((k, v) => k + !Number.isNaN(v), 0), middle = out.high.map((v, i) => (v + out.low[i]) / 2), own = numbers(series.mean);
  out.mean = count(own) >= count(middle) && count(own) ? own : middle;
  for (let i = 0; i < n; i++) { const d = new Date((series.since + i) * DAY); out.year[i] = d.getUTCFullYear(); out.month[i] = d.getUTCMonth() + 1; }
  return out;
}
// Each year's value of a quantity, over all its days or those of some months: [{ year, value }], only
// of whole years. December belongs to the winter of the next. `limits`: of limitsOf.
export function yearly(days, name, { months = null, limits = {} } = {}) {
  const { of, make = 'count', test } = QUANTITIES[name], list = days[of], all = new Map(), turns = months?.includes(12) && months.includes(1);
  let run = 0, before = null;
  for (let i = 0; i < days.n; i++) {
    const m = days.month[i]; if (months && !months.includes(m)) continue;
    const year = days.year[i] + (turns && m === 12 ? 1 : 0);
    if (year !== before) { all.set(year, { n: 0, sum: 0, count: 0, most: -Infinity, longest: 0 }); before = year; run = 0; }
    const y = all.get(year), v = list[i]; if (Number.isNaN(v)) { run = 0; continue; }
    y.n++; y.sum += v; if (v > y.most) y.most = v;
    if (test?.(v, limits)) { y.count++; y.longest = Math.max(y.longest, ++run); } else run = 0;
  }
  const out = [];
  for (const [year, y] of all) {
    const whole = (months ?? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).reduce((sum, m) => sum + new Date(Date.UTC(turns && m === 12 ? year - 1 : year, m, 0)).getUTCDate(), 0);
    if (y.n < whole * WHOLE) continue;
    // The few days that are missing are taken to be as the others.
    out.push({ year, value: make === 'mean' ? y.sum / y.n : make === 'sum' ? y.sum * whole / y.n : make === 'count' ? y.count * whole / y.n : y[make] });
  }
  return out;
}
// The years that say what was unusual: 1961–1990, or the first thirty there are.
export function baseOf(days) {
  const years = yearly(days, 'temperature').map(y => y.year), usual = years.filter(y => y >= 1961 && y <= 1990);
  return usual.length >= 25 ? [1961, 1990] : years.length ? [years[0], years[Math.min(29, years.length - 1)]] : null;
}
// What one day in a hundred went beyond in those years: { high, low, rain }.
export function limitsOf(days, [from, to], months = null) {
  const beyond = (name, share) => { const v = days[name].filter((v, i) => !Number.isNaN(v) && days.year[i] >= from && days.year[i] <= to && (!months || months.includes(days.month[i]))).sort(); return v.length ? v[Math.round(share * (v.length - 1))] : NaN; };
  return { high: beyond('high', .99), low: beyond('low', .01), rain: beyond('rain', .99) };
}
// The mean of a period's years, or null where too many are missing.
export function periodOf(rows, [from, to]) {
  const v = rows.filter(r => r.year >= from && r.year <= to).map(r => r.value), n = v.length;
  if (n < 3 || n < MOST * (to - from + 1)) return null;
  const mean = v.reduce((a, b) => a + b, 0) / n;
  return { mean, n, spread: Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) };
}
// From one period to another; `clear`: more than years differ by chance (about 95 in 100).
export function change(a, b) {
  if (!a || !b) return null;
  const by = b.mean - a.mean;
  return { by, share: a.mean > 0 ? by / a.mean : null, clear: Math.abs(by) > 1e-9 && Math.abs(by) > 2 * Math.sqrt(a.spread ** 2 / a.n + b.spread ** 2 / b.n) };
}
// The trend in ten years: the median of the slopes between all pairs of years (Theil and Sen), which a few
// odd years do not move; `clear` by the test of Mann and Kendall, at 95 %.
export function trendOf(rows) {
  const n = rows.length; if (n < 15) return null;
  const slopes = [], same = new Map(); let s = 0;
  for (let i = 0; i < n; i++) { same.set(rows[i].value, (same.get(rows[i].value) ?? 0) + 1); for (let j = i + 1; j < n; j++) { const d = rows[j].value - rows[i].value; slopes.push(d / (rows[j].year - rows[i].year)); s += Math.sign(d); } }
  slopes.sort((a, b) => a - b);
  const ties = [...same.values()].reduce((sum, t) => sum + t * (t - 1) * (2 * t + 5), 0), variance = (n * (n - 1) * (2 * n + 5) - ties) / 18, k = slopes.length >> 1;
  return { slope: 10 * (slopes.length % 2 ? slopes[k] : (slopes[k - 1] + slopes[k]) / 2), clear: variance > 0 && Math.abs(s) - 1 > 1.96 * Math.sqrt(variance) };
}
// The mean of the ten years around each: [{ year, value }], where seven of them are there.
export function smooth(rows, wide = 10) {
  const at = new Map(rows.map(r => [r.year, r.value])), out = [];
  for (let y = (rows[0]?.year ?? 0) + wide / 2; y <= (rows.at(-1)?.year ?? -1) - wide / 2 + 1; y++) { const v = []; for (let k = y - wide / 2; k < y + wide / 2; k++) if (at.has(k)) v.push(at.get(k)); if (v.length >= MOST * wide) out.push({ year: y - .5, value: v.reduce((a, b) => a + b, 0) / v.length }); }
  return out;
}
// The periods one can choose, [first, last year], the latest last: of thirty years, of ten, and the last ones.
export function periodsOf(first, last) {
  const out = [];
  for (let y = Math.ceil((first - 1) / 10) * 10 + 1; y + 29 <= last; y += 10) out.push([y, y + 29]);
  for (let y = Math.ceil((first - 1) / 10) * 10 + 1; y + 9 <= last; y += 10) out.push([y, y + 9]);
  for (const n of [30, 20, 10]) if (last - n + 1 >= first) out.push([last - n + 1, last]);
  return [...new Map(out.map(p => [p.join('-'), p])).values()];
}
// Those shown at first: 1961–1990, or the earliest thirty or ten years, and the last twenty.
export function usualPeriods(first, last) {
  const all = periodsOf(first, last), early = all.find(([a, b]) => a === 1961 && b === 1990) ?? all.find(([a, b]) => b - a === 29 && b <= last - 20) ?? all.find(([a, b]) => b - a === 9) ?? all[0];
  return [early, all.find(([a, b]) => b === last && b - a === 19 && a > early[1]) ?? all.at(-1)];
}

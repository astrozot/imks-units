// The next two weeks at a place, day by day: the highest and the lowest temperature
// and the amount of rain, each with its intervals of 68 and 95 %, and the chance of rain. As far as the hours
// of the forecast go they are its own; further ahead they are the medians of
// ECMWF's 51 ensemble forecasts, the temperatures moved by what those differ from the
// forecast in the first days: they are of a grid of 25 km, which has neither the
// place's height nor its valley. The chart is an SVG string, for app.js.
import { median, DAY_WET } from '../js/weather.js';
import { sized } from '../js/textsize.js';
import { scaleOf } from './daychart.js';

// The width of an interval, from the standard deviation of the 51, and its four ends in
// widths: [lowest of 95 %, lowest of 68 %, highest of 68 %, highest of 95 %]. From the archived
// ensembles of 24 days of 2026 and what stations then measured. See ACCURACY.md.
const FITS = {
  highest: { width: [1.1, .85], at: [-2.419, -.878, 1.359, 2.746] },
  lowest: { width: [1.4, .85], at: [-2.651, -1.343, .985, 2.279] },
};
const mean = values => values.reduce((sum, v) => sum + v, 0) / values.length;
const spread = values => { const m = mean(values); return Math.sqrt(values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1)); };
const ENOUGH = 10;
const members = list => { const own = (list ?? []).filter(Number.isFinite); return own.length >= ENOUGH ? own : null; };

// `ensemble`: loadEnsembleDays (weather.js); `own`: Map of day → { highest, lowest, rain: { median,
// interval }, chance } of the days the forecast has whole; `from`: the first day. → [{ day, ahead (only the
// ensemble), highest, lowest, rain: { value, interval }, chance (%, of DAY_WET mm or more) }], without the days that have not all of them.
export function outlookOf(ensemble, own, from) {
  const days = ensemble.days.map((day, i) => ({ day, highest: members(ensemble.highest[i]), lowest: members(ensemble.lowest[i]), rain: members(ensemble.rain[i]) })).filter(d => d.day >= from && d.highest && d.lowest && d.rain);
  const moved = Object.fromEntries(['highest', 'lowest'].map(what => { const by = days.filter(d => own.has(d.day)).map(d => own.get(d.day)[what] - median(d[what])); return [what, by.length ? mean(by) : 0]; }));
  return days.map(d => {
    const mine = own.get(d.day), out = { day: d.day, ahead: !mine };
    for (const what of ['highest', 'lowest']) {
      const { width: [least, weight], at } = FITS[what], value = mine ? mine[what] : median(d[what]) + moved[what], width = Math.hypot(least, weight * spread(d[what]));
      out[what] = { value, interval: at.map(z => value + z * width) };
    }
    out.rain = mine?.rain ? { value: mine.rain.median, interval: mine.rain.interval } : rainOf(d.rain);
    out.chance = mine?.chance ?? 100 * d.rain.filter(v => v >= DAY_WET - 1e-6).length / d.rain.length;
    return out;
  });
}
function rainOf(amounts) {
  const sorted = [...amounts].sort((a, b) => a - b), at = share => { const x = share * (sorted.length - 1), i = Math.floor(x); return sorted[i] + (x - i) * ((sorted[i + 1] ?? sorted[i]) - sorted[i]); };
  return { value: median(sorted), interval: [.025, .16, .84, .975].map(at) };
}

const left = () => sized(30, 34), head = () => sized(20, 24), under = () => sized(32, 36), RIGHT = 6, GAP = 12, PANELS = { temperature: 130, rain: 70, chance: 46 };
const n1 = v => Math.round(v * 10) / 10;
// From the lowest to the highest and little more, with the round marks that are between: marks
// at both ends, as scaleOf has, would make room for 10 degrees that no day has.
export function closeScale(low, high, count = 5) {
  const room = Math.max(1, (high - low) * .04), { marks } = scaleOf(low, high, count);
  return { low: low - room, high: high + room, marks: marks.filter(v => v >= low - room && v <= high + room) };
}
// Where the days lie, `width` px wide.
export const dayColumns = (n, width) => { const w = (width - left() - RIGHT) / n; return { w, x: i => left() + (i + .5) * w, at: x => Math.max(0, Math.min(n - 1, Math.floor((x - left()) / w))) }; };
// `days`: of outlookOf; `text`: { title, temperature, highest, lowest, rain, chance, weekday(day), date(day) };
// `warmth`: °C to the unit shown; `holiday(day)`: of a weekend. The hidden `.pick` is for the day chosen.
// How a day's forecast compares with what is typical, both { value, interval }: 'usual' within 68 in 100 of such days,
// 'warmer', 'colder', or beyond 95 in 100 'much warmer', 'much colder'; null where the forecast says no more than the
// season does. Words and no numbers: what is typical is itself uncertain by a degree or two.
export function against({ value, interval }, typical) {
  const [a, b, c, d] = typical.interval; if (interval[2] - interval[1] >= c - b) return null;
  return value < a ? 'much colder' : value < b ? 'colder' : value > d ? 'much warmer' : value > c ? 'warmer' : 'usual';
}
// `typical`: { highest, lowest } of each of the days, each { value, interval } (°C), drawn as two lines with a band of 68 %, or null.
export function outlookChart({ days, width, text, warmth = v => v, holiday = () => false, typical = null }) {
  const { x, w } = dayColumns(days.length, width), safe = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), thick = Math.max(4, Math.min(9, w * .3)), apart = w * .2;
  let top = 0, body = '';
  const panel = (name, title, scale, draw) => {
    const base = top + head() + PANELS[name], y = v => base - (Math.max(scale.low, Math.min(scale.high, v)) - scale.low) / (scale.high - scale.low) * PANELS[name];
    body += `<g class="${name}"><text class="title" x="0" y="${top + 12}">${title}</text>` + scale.marks.map(v => `<path class="grid${v === 0 ? ' zero' : ''}" d="M${left()} ${n1(y(v))}H${width - RIGHT}"/><text x="${left() - 6}" y="${n1(y(v) + 3.5)}" text-anchor="end">${String(v).replace('-', '−')}</text>`).join('') + draw(y) + '</g>';
    top = base + GAP;
  };
  const upright = (name, at, from, to, y) => `<path class="${name}" d="M${n1(at)} ${n1(y(from))}V${n1(y(to))}"/>`;
  const warm = [...days.flatMap(d => [...d.highest.interval, ...d.lowest.interval]), ...(typical ?? []).flatMap(d => [d.highest, d.lowest].flatMap(({ interval }) => interval.slice(1, 3)))].map(warmth);
  // From one edge of the days to the other.
  const along = (what, of, y) => { const at = typical.map((d, i) => [x(i), y(warmth(of(d[what])))]); return [[x(0) - w / 2, at[0][1]], ...at, [x(at.length - 1) + w / 2, at.at(-1)[1]]].map(p => p.map(n1).join(' ')); };
  const usual = y => typical ? ['lowest', 'highest'].map(what => `<path class="${what} season" d="M${along(what, v => v.interval[2], y).join('L')}L${along(what, v => v.interval[1], y).reverse().join('L')}Z"/>`).join('') + ['lowest', 'highest'].map(what => `<path class="${what} typical" d="M${along(what, v => v.value, y).join('L')}"/>`).join('') : '';
  panel('temperature', `${safe(text.temperature)}<tspan class="key highest" dx="10">● ${safe(text.highest)}</tspan><tspan class="key lowest" dx="8">● ${safe(text.lowest)}</tspan>`, closeScale(Math.min(...warm), Math.max(...warm)), y => usual(y) + days.map((d, i) => [['lowest', -apart], ['highest', apart]].map(([what, by]) => {
    const { value, interval } = d[what], [a, b, c, e] = interval.map(warmth), at = x(i) + by;
    return `<g class="${what}">${upright('whole', at, a, e, y)}<rect class="likely" x="${n1(at - thick / 2)}" y="${n1(y(c))}" width="${n1(thick)}" height="${n1(Math.max(1, y(b) - y(c)))}" rx="${n1(thick / 2)}"/><circle cx="${n1(at)}" cy="${n1(y(warmth(value)))}" r="2.6"/></g>`;
  }).join('')).join(''));
  const wet = days.flatMap(d => [d.rain.value, ...d.rain.interval]);
  panel('rain', safe(text.rain), scaleOf(0, Math.max(5, ...wet), 3), y => days.map((d, i) => {
    const [a, b, c, e] = d.rain.interval, wide = Math.min(16, w * .6);
    return (d.rain.value >= .1 ? `<rect class="bar" x="${n1(x(i) - wide / 2)}" y="${n1(y(d.rain.value))}" width="${n1(wide)}" height="${n1(Math.max(1, y(0) - y(d.rain.value)))}"/>` : '') + (e >= .1 ? upright('whisker', x(i), a, e, y) : '') + (c >= .1 ? upright('whisker likely', x(i), b, c, y) : '');
  }).join(''));
  panel('chance', safe(text.chance), { low: 0, high: 100, marks: [0, 50, 100] }, y => days.map((d, i) => { const wide = Math.min(16, w * .6); return d.chance >= .5 ? `<rect class="likelihood" x="${n1(x(i) - wide / 2)}" y="${n1(y(d.chance))}" width="${n1(wide)}" height="${n1(y(0) - y(d.chance))}"/>` : ''; }).join(''));
  const foot = top - GAP, split = days.findIndex(d => d.ahead);
  // Under every day its name and number; a line where the ensemble alone goes on.
  const names = days.map((d, i) => `<g class="name${holiday(d.day) ? ' rest' : ''}"><text x="${n1(x(i))}" y="${foot + sized(13, 15)}" text-anchor="middle">${safe(text.weekday(d.day))}</text><text x="${n1(x(i))}" y="${foot + sized(26, 31)}" text-anchor="middle">${safe(text.date(d.day))}</text></g>`).join('');
  const pick = `<rect class="pick" visibility="hidden" x="${n1(left())}" y="${head() - 2}" width="${n1(w)}" height="${foot + under() - head() + 2}" rx="6"/>`;
  return `<svg viewBox="0 0 ${width} ${foot + under()}" role="img" aria-label="${safe(text.title)}">${pick}${split > 0 ? `<path class="split" d="M${n1(x(split) - w / 2)} ${head()}V${foot}"/>` : ''}${body}${names}</svg>`;
}

// The chart of one day: temperature, precipitation and wind hour by hour, each
// on a scale of its own, one over the other on the same hours. Lines and bars
// are the forecast shown; around them, the darker shading and the thicker strokes
// on the bars are the intervals of 68 %, the lighter and the thinner those of 95 %
// (confidence.js). The air quality index, where it is known, in the colours of its classes. An SVG string, for app.js.
import { sized } from '../js/textsize.js';
import { airLevel } from '../js/weather.js';
const left = () => sized(30, 34), head = () => sized(20, 23), RIGHT = 8, GAP = 10, FOOT = 18;
const PANELS = { temperature: 92, rain: 58, wind: 66, quality: 44 };
const n1 = v => Math.round(v * 10) / 10;

// Round marks that cover lowest to highest: about `count` steps.
export function scaleOf(low, high, count = 3) {
  const raw = Math.max(high - low, 1e-6) / count, size = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find(k => k * size >= raw * .999) * size;
  const from = Math.floor(low / step + 1e-9), to = Math.max(from + 1, Math.ceil(high / step - 1e-9));
  return { low: from * step, high: to * step, marks: Array.from({ length: to - from + 1 }, (_, i) => +((from + i) * step).toFixed(6)) };
}
// Where the hours lie, `width` px wide: each in the middle of its own column
// (23 or 25 of them when the clock changes).
export function columns(start, end, width) {
  const n = Math.round((end - start) / 36e5), w = (width - left() - RIGHT) / n;
  return { n, w, x: t => left() + ((t - start) / 36e5 + .5) * w, timeAt: x => start + Math.max(0, Math.min(n - 1, Math.floor((x - left()) / w))) * 36e5 };
}
// Runs of neighbouring hours for which `value` gives something: [[hour, value]].
function runs(hours, value) {
  const out = []; let last = null;
  for (const h of hours) {
    const v = value(h);
    if (v == null) { last = null; continue; }
    if (last === null || h.t - last > 36e5) out.push([]);
    out.at(-1).push([h, v]); last = h.t;
  }
  return out;
}

// `hours`: those of the day with a forecast ({ t, temperature, precipitation,
// wind, gusts, intervals }); `start`, `end`: the day; `text`: { title,
// temperature, rain, wind, gusts, air, hour(t) }, plain text (no `air`: no panel of it); `least`: the wind its scale reaches at least.
export function dayChart({ hours, start, end, width, text, least = 10 }) {
  const { x, w, n } = columns(start, end, width), safe = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const within = what => h => h.intervals?.[what] ?? null, finite = v => Number.isFinite(v) ? v : null;
  let top = 0, body = '';
  // One panel: its title, its marks, and what `draw(y)` puts on them.
  const panel = (name, title, scale, draw) => {
    const tall = PANELS[name], base = top + head() + tall, y = v => base - (v - scale.low) / (scale.high - scale.low) * tall;
    body += `<g class="${name}"><text class="title" x="0" y="${top + 12}">${title}</text>` + scale.marks.map(v => `<path class="grid${v === 0 ? ' zero' : ''}" d="M${left()} ${n1(y(v))}H${width - RIGHT}"/><text x="${left() - 6}" y="${n1(y(v) + 3.5)}" text-anchor="end">${String(v).replace('-', '−')}</text>`).join('') + draw(y) + '</g>';
    top = base + GAP;
  };
  const line = (value, y, name) => runs(hours, h => finite(value(h))).map(run => run.length > 1 ? `<path class="line ${name}" d="M${run.map(([h, v]) => `${n1(x(h.t))} ${n1(y(v))}`).join('L')}"/>` : `<circle class="dot-one ${name}" cx="${n1(x(run[0][0].t))}" cy="${n1(y(run[0][1]))}" r="2"/>`).join('');
  const band = (what, y) => [['band', 0, 3], ['band likely', 1, 2]].map(([name, low, high]) => runs(hours, within(what)).filter(run => run.length > 1).map(run => `<path class="${name}" d="M${run.map(([h, v]) => `${n1(x(h.t))} ${n1(y(v[high]))}`).join('L')}L${run.toReversed().map(([h, v]) => `${n1(x(h.t))} ${n1(y(v[low]))}`).join('L')}Z"/>`).join('')).join('');
  const all = (...of) => hours.flatMap(h => of.flatMap(f => f(h) ?? [])).filter(Number.isFinite);

  const warm = all(h => h.temperature, within('temperature'));
  if (warm.length) panel('temperature', safe(text.temperature), scaleOf(Math.min(...warm), Math.max(...warm)), y => band('temperature', y) + line(h => h.temperature, y, 'main'));
  // Never finer than 1 mm: a trace should look like one.
  // No panel where the rain is not measured.
  if (hours.some(h => h.precipitation != null)) panel('rain', safe(text.rain), scaleOf(0, Math.max(1, ...all(h => h.precipitation, within('precipitation'))), 2), y => hours.map(h => {
    const wide = Math.max(2, Math.min(w - 2, 14)), at = x(h.t), mm = h.precipitation, [low, from, to, high] = h.intervals?.precipitation ?? [0, 0, 0, 0], r = Math.min(3, wide / 2, y(0) - y(mm));
    return (mm >= .05 ? `<path class="bar" d="M${n1(at - wide / 2)} ${n1(y(0))}V${n1(y(mm) + r)}q0 ${-n1(r)} ${n1(r)} ${-n1(r)}h${n1(wide - 2 * n1(r))}q${n1(r)} 0 ${n1(r)} ${n1(r)}V${n1(y(0))}Z"/>` : '')
      + [['whisker', low, high], ['whisker likely', from, to]].map(([name, a, b]) => b >= .05 && b > a ? `<path class="${name}" d="M${n1(at)} ${n1(y(a))}V${n1(y(b))}"/>` : '').join('');
  }).join(''));
  const windy = all(h => h.wind, h => h.gusts, within('wind'));
  if (windy.length) panel('wind', `${safe(text.wind)}<tspan class="key" dx="10">- - ${safe(text.gusts)}</tspan>`, scaleOf(0, Math.max(least, ...windy), 2), y => band('wind', y) + line(h => h.gusts, y, 'gusts') + line(h => h.wind, y, 'main'));

  const airs = text.air ? hours.filter(h => Number.isFinite(h.aqi)) : [];
  // Marks at the limits of its classes, every 20.
  if (airs.length) {
    const most = Math.max(40, ...airs.map(h => h.aqi)), step = 20 * Math.ceil(most / 80), high = Math.ceil(most / step) * step;
    panel('quality', safe(text.air), { low: 0, high, marks: Array.from({ length: high / step + 1 }, (_, i) => i * step) }, y => airs.map(h => `<path class="index" style="fill:${airLevel(h.aqi).colour}" d="M${n1(x(h.t) - w / 2 + .5)} ${n1(y(0))}V${n1(y(h.aqi))}h${n1(w - 1)}V${n1(y(0))}Z"/>`).join(''));
  }

  const foot = top - GAP, tall = foot + FOOT;
  const every = Array.from({ length: n }, (_, i) => start + i * 36e5).filter(t => +text.hour(t) % 6 === 0);
  const marks = every.map(t => `<path class="grid" d="M${n1(x(t))} ${head()}V${foot}"/><text x="${n1(x(t))}" y="${foot + 13}" text-anchor="middle">${safe(text.hour(t))}</text>`).join('');
  return `<svg viewBox="0 0 ${width} ${tall}" role="img" aria-label="${safe(text.title)}">${marks}${body}<path class="cursor" d="M0 ${head() - 4}V${foot}" visibility="hidden"/></svg>`;
}

// The climate's two charts, as SVG strings: a quantity year by year, with the two
// periods compared in their colours, and month by month in each of them.
import { sized } from '../js/textsize.js';
import { scaleOf } from './daychart.js';

const left = () => sized(36, 41), RIGHT = 8, TOP = 18, TALL = 150, FOOT = 20;
const n1 = v => Math.round(v * 10) / 10, safe = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const number = v => String(v).replace('-', '−');
const column = (x, wide, y, base) => { const r = Math.min(wide / 2, 3, base - y); return base - y < .3 ? '' : `M${n1(x - wide / 2)} ${n1(base)}V${n1(y + r)}q0 ${-n1(r)} ${n1(r)} ${-n1(r)}h${n1(wide - 2 * n1(r))}q${n1(r)} 0 ${n1(r)} ${n1(r)}V${n1(base)}Z`; };
const grid = (scale, y, width) => scale.marks.map(v => `<path class="grid${v === 0 ? ' zero' : ''}" d="M${left()} ${n1(y(v))}H${width - RIGHT}"/><text x="${left() - 6}" y="${n1(y(v) + 3.5)}" text-anchor="end">${number(v)}</text>`).join('');
const svg = (width, title, body) => `<svg viewBox="0 0 ${width} ${TOP + TALL + FOOT}" role="img" aria-label="${safe(title)}">${body}</svg>`;

// Where the years lie.
export function yearsAt(first, last, width) {
  const w = (width - left() - RIGHT) / (last - first + 1);
  return { w, x: year => left() + (year - first + .5) * w, yearAt: x => Math.max(first, Math.min(last, first + Math.floor((x - left()) / w))) };
}
// `rows`, `line` (their running mean): [{ year, value }]; `periods`: two of { from, to, mean }; `bar`: from zero.
export function yearsChart({ rows, line, periods, first, last, bar, width, title }) {
  const values = rows.map(r => r.value), scale = scaleOf(bar ? 0 : Math.min(...values), Math.max(...values, bar ? 1 : -Infinity), 4), base = TOP + TALL, y = v => base - (v - scale.low) / (scale.high - scale.low) * TALL, { x, w } = yearsAt(first, last, width);
  // The later one where they overlap.
  const of = year => year >= periods[1].from && year <= periods[1].to ? 'late' : year >= periods[0].from && year <= periods[0].to ? 'early' : '';
  const wide = Math.max(1.5, Math.min(w - 1, 12)), marks = rows.map(r => bar ? `<path class="mark ${of(r.year)}" d="${column(x(r.year), wide, y(r.value), base)}"/>` : `<circle class="mark ${of(r.year)}" cx="${n1(x(r.year))}" cy="${n1(y(r.value))}" r="${n1(Math.max(1.8, Math.min(4, w * .42)))}"/>`).join('');
  const means = periods.map((p, i) => p.mean == null ? '' : `<path class="mean ${i ? 'late' : 'early'}" d="M${n1(x(p.from) - w / 2)} ${n1(y(p.mean))}H${n1(x(p.to) + w / 2)}"/>`).join('');
  const every = last - first > 90 && width < 500 ? 40 : last - first > 45 ? 20 : 10, years = []; for (let v = Math.ceil(first / every) * every; v <= last; v += every) years.push(v);
  return svg(width, title, grid(scale, y, width) + years.map(v => `<text x="${n1(x(v))}" y="${base + 14}" text-anchor="middle">${v}</text>`).join('') + marks
    + (line.length > 1 ? `<path class="halo" d="M${line.map(r => `${n1(x(r.year))} ${n1(y(r.value))}`).join('L')}"/><path class="running" d="M${line.map(r => `${n1(x(r.year))} ${n1(y(r.value))}`).join('L')}"/>` : '') + means + `<path class="cursor" d="M0 ${TOP - 4}V${base}" visibility="hidden"/>`);
}
// `early`, `late`: twelve values or null each; `names`: of the months, short.
export function monthsChart({ early, late, names, bar, width, title }) {
  const values = [...early, ...late].filter(v => v !== null); if (!values.length) return '';
  const scale = scaleOf(bar ? 0 : Math.min(...values), Math.max(...values, bar ? 1 : -Infinity), 4), base = TOP + TALL, y = v => base - (v - scale.low) / (scale.high - scale.low) * TALL, w = (width - left() - RIGHT) / 12, x = i => left() + (i + .5) * w, wide = Math.min(w / 2 - 3, 16);
  const draw = (list, name, side) => bar ? list.map((v, i) => v === null ? '' : `<path class="mark ${name}" d="${column(x(i) + side * (wide / 2 + 1), wide, y(v), base)}"/>`).join('')
    : `<path class="months ${name}" d="${list.map((v, i) => v === null ? '' : `${i && list[i - 1] !== null ? 'L' : 'M'}${n1(x(i))} ${n1(y(v))}`).join('')}"/>` + list.map((v, i) => v === null ? '' : `<circle class="mark ringed ${name}" cx="${n1(x(i))}" cy="${n1(y(v))}" r="4"/>`).join('');
  return svg(width, title, grid(scale, y, width) + names.map((m, i) => `<text x="${n1(x(i))}" y="${base + 14}" text-anchor="middle">${safe(m)}</text>`).join('') + draw(early, 'early', -1) + draw(late, 'late', 1) + `<path class="cursor" d="M0 ${TOP - 4}V${base}" visibility="hidden"/>`);
}
export const monthAt = (x, width) => Math.max(0, Math.min(11, Math.floor((x - left()) / ((width - left() - RIGHT) / 12)))), monthX = (i, width) => left() + (i + .5) * (width - left() - RIGHT) / 12;

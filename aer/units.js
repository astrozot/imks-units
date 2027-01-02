// The units that temperatures, winds and heights are shown in. Everything is reckoned in
// °C, km/h and metres; only what is written on the page passes through here.
export const TEMPERATURES = { C: '°C', F: '°F' };
// Each unit of wind: its sign, from km/h, back to km/h, and the least a chart's scale reaches.
// Beaufort's numbers go between the whole ones: rounded, they are those of its table.
const same = v => v, times = k => [v => v / k, v => v * k];
export const WINDS = {
  kmh: ['km/h', same, same, 10], ms: ['m/s', ...times(3.6), 3], mph: ['mph', ...times(1.609344), 6], kn: ['kn', ...times(1.852), 6],
  bft: ['Bft', v => Math.min(12, (Math.max(0, v) / 3.01) ** (2 / 3)), v => 3.01 * v ** 1.5, 3],
};
// Each unit of height: its sign, how many in a metre, and what the height of a forecast is rounded to.
export const HEIGHTS = { m: ['m', 1, 50], ft: ['ft', 1 / .3048, 100] };
let degree = 'C', speed = 'kmh', tall = 'm';
export function setUnits({ temperature = degree, wind = speed, height = tall }) {
  degree = Object.hasOwn(TEMPERATURES, temperature) ? temperature : 'C';
  speed = Object.hasOwn(WINDS, wind) ? wind : 'kmh';
  tall = Object.hasOwn(HEIGHTS, height) ? height : 'm';
}
// A temperature, a difference between two, a wind: as they are shown, not rounded.
export const warmth = v => degree === 'F' ? v * 1.8 + 32 : v;
export const warmthBy = v => degree === 'F' ? v * 1.8 : v;
export const windy = v => WINDS[speed][1](v);
export const windUnit = () => WINDS[speed][0];
export const leastWind = () => WINDS[speed][3];
export const high = m => m * HEIGHTS[tall][1];
export const heightUnit = () => HEIGHTS[tall][0];
// The height of a forecast in round numbers; any height with its unit.
export const roughly = m => { const step = HEIGHTS[tall][2]; return Math.round(high(m) / step) * step; };
export const heightText = m => `${Math.round(high(m))} ${heightUnit()}`;
// A message that names the units, already translated, with those chosen (metres only at its end: "Waves, m").
export const inUnits = text => text.replaceAll('°C', TEMPERATURES[degree]).replaceAll('km/h', windUnit()).replace(/, m$/, `, ${heightUnit()}`);
// How a value of the open data's (°C, m/s of the wind, m) is shown: { unit, to: as shown, from: and back }. `difference`: of two temperatures.
export function shownIn(unit, wind = false, difference = false) {
  if (unit === '°C' && difference) return { unit: TEMPERATURES[degree], to: warmthBy, from: degree === 'F' ? v => v / 1.8 : same };
  if (unit === '°C') return { unit: TEMPERATURES[degree], to: warmth, from: degree === 'F' ? v => (v - 32) / 1.8 : same };
  if (wind) return { unit: windUnit(), to: v => windy(v * 3.6), from: v => WINDS[speed][2](v) / 3.6 };
  return unit === 'm' ? { unit: heightUnit(), to: high, from: v => v / HEIGHTS[tall][1] } : { unit, to: same, from: same };
}
// The hours of a chart (daychart.js).
export const chartHours = hours => degree === 'C' && speed === 'kmh' ? hours : hours.map(h => {
  const out = { ...h }, sure = { ...h.intervals };
  for (const [name, of] of [['temperature', warmth], ['wind', windy], ['gusts', windy]]) {
    if (Number.isFinite(h[name])) out[name] = of(h[name]);
    if (sure[name]) sure[name] = sure[name].map(of);
  }
  return { ...out, intervals: sure };
});
// The marks of a map's legend, [[what is written, its value in °C, km/h or m]]: round ones in every unit.
const MARKS = {
  temperature: { F: [0, 32, 50, 70, 90] }, sea: { F: [40, 50, 60, 70, 80] },
  gusts: { ms: [5, 10, 15, 20, 30], mph: [10, 20, 30, 40, 60], kn: [10, 20, 30, 40, 60], bft: [3, 5, 7, 9, 11] },
  motion: { ms: [5, 10, 15, 20, 25], mph: [10, 20, 30, 40, 50], kn: [10, 20, 30, 40, 50], bft: [2, 4, 6, 8, 10] },
  zero: { ft: [2000, 7000, 12000] }, waves: { ft: [3, 6, 12, 20] },
};
export function marksOf(layer, usual) {
  const own = MARKS[layer]?.[degree], winds = MARKS[layer]?.[speed], heights = MARKS[layer]?.[tall];
  return own ? own.map(v => [v, (v - 32) / 1.8]) : winds ? winds.map(v => [v, WINDS[speed][2](v)]) : heights ? heights.map(v => [v, v / HEIGHTS[tall][1]]) : usual.map(v => [v, v]);
}
// The steps that lines of equal value can have, in the unit shown (fields.js).
const STEPS = {
  temperature: { C: [1, 2, 5, 10], F: [2, 5, 10, 20] }, sea: { C: [1, 2, 5], F: [1, 2, 5, 10] },
  gusts: { kmh: [10, 20, 40], ms: [5, 10], mph: [5, 10, 20], kn: [5, 10, 20], bft: [1, 2] },
  zero: { m: [100, 200, 500, 1000], ft: [200, 500, 1000, 2000] }, waves: { m: [.5, 1, 2], ft: [1, 2, 5] },
};
export const stepsOf = layer => { const own = STEPS[layer]; return own && (own[degree] ?? own[speed] ?? own[tall]); };

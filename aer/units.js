// The units that temperatures and winds are shown in. Everything is reckoned in
// °C and km/h; only what is written on the page passes through here.
export const TEMPERATURES = { C: '°C', F: '°F' };
// Each unit of wind: its sign, from km/h, back to km/h, and the least a chart's scale reaches.
// Beaufort's numbers go between the whole ones: rounded, they are those of its table.
const same = v => v, times = k => [v => v / k, v => v * k];
export const WINDS = {
  kmh: ['km/h', same, same, 10], ms: ['m/s', ...times(3.6), 3], mph: ['mph', ...times(1.609344), 6], kn: ['kn', ...times(1.852), 6],
  bft: ['Bft', v => Math.min(12, (Math.max(0, v) / 3.01) ** (2 / 3)), v => 3.01 * v ** 1.5, 3],
};
let degree = 'C', speed = 'kmh';
export function setUnits({ temperature = degree, wind = speed }) {
  degree = Object.hasOwn(TEMPERATURES, temperature) ? temperature : 'C';
  speed = Object.hasOwn(WINDS, wind) ? wind : 'kmh';
}
// A temperature, a difference between two, a wind: as they are shown, not rounded.
export const warmth = v => degree === 'F' ? v * 1.8 + 32 : v;
export const warmthBy = v => degree === 'F' ? v * 1.8 : v;
export const windy = v => WINDS[speed][1](v);
export const windUnit = () => WINDS[speed][0];
export const leastWind = () => WINDS[speed][3];
// A message that names the units, already translated, with those chosen.
export const inUnits = text => text.replaceAll('°C', TEMPERATURES[degree]).replaceAll('km/h', windUnit());
// The hours of a chart (daychart.js).
export const chartHours = hours => degree === 'C' && speed === 'kmh' ? hours : hours.map(h => {
  const out = { ...h }, sure = { ...h.intervals };
  for (const [name, of] of [['temperature', warmth], ['wind', windy], ['gusts', windy]]) {
    if (Number.isFinite(h[name])) out[name] = of(h[name]);
    if (sure[name]) sure[name] = sure[name].map(of);
  }
  return { ...out, intervals: sure };
});
// The marks of a map's legend, [[what is written, its value in °C or km/h]]: round ones in every unit.
const MARKS = {
  temperature: { F: [0, 32, 50, 70, 90] }, sea: { F: [40, 50, 60, 70, 80] },
  gusts: { ms: [5, 10, 15, 20, 30], mph: [10, 20, 30, 40, 60], kn: [10, 20, 30, 40, 60], bft: [3, 5, 7, 9, 11] },
  motion: { ms: [5, 10, 15, 20, 25], mph: [10, 20, 30, 40, 50], kn: [10, 20, 30, 40, 50], bft: [2, 4, 6, 8, 10] },
};
export function marksOf(layer, usual) {
  const own = MARKS[layer]?.[degree], winds = MARKS[layer]?.[speed];
  return own ? own.map(v => [v, (v - 32) / 1.8]) : winds ? winds.map(v => [v, WINDS[speed][2](v)]) : usual.map(v => [v, v]);
}

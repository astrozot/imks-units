// Lake ice from the season's daily mean temperatures: a table of ice
// thickness by lake altitude and by how much cold the lake must first give
// up (its heat content, from its depth), for the terrain renderer.
//
// A lake cools from 1 °C down (cold days add 1 − T to a cooling sum, warm
// days take half of T − 1 back); ice forms once the sum passes F0 = 20 +
// 1.5·min(depth, 150 m) degree-days, so shallow margins and tarns freeze
// first and deep lakes late or never. Ice then thickens with the freezing
// degree-days (Stefan: h² grows by 2.2² cm² per °C·day below 0) and melts
// 0.35 cm per °C·day above 0 (snow-covered ice reflects most sunlight).
// Calibrated on archive temperatures 2022–2025: Braies (1496 m) freezes in
// late November or December and thaws in mid-April or early May, Sils
// (1797 m) from about Christmas to early May, Resia (1498 m) from January to
// mid-April; Garda never freezes, Achensee (929 m) only briefly in 2025.
// Temperatures move to each altitude with a 6.5 K/km lapse rate.

export const ICE_ALTITUDES = { start: 0, step: 200, count: 17 };   // 0–3200 m
export const ICE_DEPTHS = [0, 2, 5, 10, 20, 40, 80, 150];          // m
const LAPSE = 0.0065, COOL_FROM = 1, STEFAN = 2.2, MELT = 0.35;
export const iceThreshold = depth => 20 + 1.5 * Math.min(Math.max(depth, 0), 150);

// Ice thickness (cm) on the last day of `temps` (daily means, °C, from the
// season's start; null days skipped) for a lake needing F0 degree-days.
export function iceThickness(temps, F0) {
  let cooling = 0, h = 0;
  for (const T of temps) {
    if (T == null || !Number.isFinite(T)) continue;
    if (h <= 0) {
      cooling = T < COOL_FROM ? cooling + (COOL_FROM - T) : Math.max(0, cooling - 0.5 * (T - COOL_FROM));
      if (cooling > F0) h = 1;
    } else {
      h = T < 0 ? Math.sqrt(h * h + STEFAN * STEFAN * -T) : h - MELT * T;
      if (h <= 0) { h = 0; cooling = 0; }
    }
  }
  return h;
}
// The season a date belongs to starts on 1 September.
export function seasonStart(date) {
  const d = new Date(date), y = d.getUTCMonth() >= 8 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return Date.UTC(y, 8, 1);
}
// The renderer's table (draw's lakeIce): ice thickness (cm) for
// ICE_ALTITUDES × ICE_DEPTHS, from { elevation (m), start (ms, the
// season's first day), temps (daily means at that elevation) } up to `date`.
// Null if the history does not reach the date's day.
export function lakeIceTable(history, date) {
  if (!history?.temps?.length) return null;
  const days = Math.floor((+date - history.start) / 864e5) + 1;
  if (days < 1 || days > history.temps.length) return null;
  const temps = history.temps.slice(0, days), { start, step, count } = ICE_ALTITUDES;
  const table = new Float32Array(count * ICE_DEPTHS.length);
  for (let a = 0; a < count; a++) {
    const shift = -LAPSE * (start + a * step - history.elevation), local = temps.map(T => T == null ? null : T + shift);
    ICE_DEPTHS.forEach((depth, d) => { table[a * ICE_DEPTHS.length + d] = iceThickness(local, iceThreshold(depth)); });
  }
  return table;
}

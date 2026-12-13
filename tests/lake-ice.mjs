// Lake ice (js/lakeice.js): ice forms once a lake has given up its heat
// (shallow water first, deep lakes late or never), thickens with the cold
// (Stefan's law) and melts with warmth; the renderer's table follows the
// altitude (6.5 K/km) and returns null outside the history.
import assert from 'node:assert/strict';
import { iceThickness, iceThreshold, lakeIceTable, seasonStart, ICE_ALTITUDES, ICE_DEPTHS } from '../js/lakeice.js';

const days = (n, T) => new Array(n).fill(T);
assert.equal(iceThickness(days(120, 3), iceThreshold(5)), 0, 'Above freezing: no ice');
// 30 days at −4 °C: cooling 5 per day = 150 degree-days.
assert.ok(iceThickness(days(30, -4), iceThreshold(5)) > 10, 'A shallow tarn freezes within a cold month');
assert.equal(iceThickness(days(30, -4), iceThreshold(150)), 0, 'A deep lake does not, yet');
assert.ok(iceThickness(days(90, -4), iceThreshold(150)) > 0, '…but does after a cold winter');
// Stefan: from 1 cm, 100 freezing degree-days give √(1 + 2.2²·100) ≈ 22 cm.
const grown = iceThickness([...days(10, -10), ...days(25, -4)], 50);
assert.ok(grown > 15 && grown < 30, `Ice thickens as the square root of the cold: ${grown}`);
assert.equal(iceThickness([...days(60, -6), ...days(40, 6)], iceThreshold(10)), 0, 'Forty days at +6 °C melt winter ice');
assert.ok(iceThickness([...days(60, -6), ...days(5, 2)], iceThreshold(10)) > 20, 'A short thaw does not');
assert.equal(new Date(seasonStart(Date.UTC(2026, 0, 15))).toISOString().slice(0, 10), '2025-09-01');
assert.equal(new Date(seasonStart(Date.UTC(2026, 9, 15))).toISOString().slice(0, 10), '2026-09-01');
// Table: 0 °C at 1000 m for 90 days → colder (ice) above, none below.
const history = { elevation: 1000, start: Date.UTC(2025, 8, 1), temps: days(90, 0) };
const table = lakeIceTable(history, history.start + 89 * 864e5);
assert.equal(table.length, ICE_ALTITUDES.count * ICE_DEPTHS.length);
const at = (z, d) => table[((z - ICE_ALTITUDES.start) / ICE_ALTITUDES.step) * ICE_DEPTHS.length + d];
assert.equal(at(600, 2), 0, 'Below: warmer, open');
assert.ok(at(2000, 2) > 10, 'A kilometre higher (6.5 °C colder): frozen');
assert.ok(at(2000, 7) < at(2000, 2), 'Deep water freezes later than shallow');
assert.equal(lakeIceTable(history, history.start + 200 * 864e5), null, 'No table beyond the history');
console.log('Lake ice: freezing by heat content (shallow first), Stefan growth, melt, altitude table');

// node tests/geomag.mjs
// The World Magnetic Model 2025 (js/geomag.js) against NOAA's official test
// values (WMM2025_TEST_VALUES.txt): date, height (km), latitude, longitude,
// X, Y, Z (nT), declination (°).
import assert from 'node:assert/strict';
import { magneticField, declination, decimalYear, formatVariation, WMM_VALID_UNTIL } from '../js/geomag.js';

const NOAA = [
  [2025.0, 0.0, 80.0, 0.0, 6521.6, 145.9, 54791.5, 1.28],
  [2025.0, 0.0, 0.0, 120.0, 39677.8, -109.6, -10580.2, -0.16],
  [2025.0, 0.0, -80.0, 240.0, 6117.5, 15751.9, -52022.5, 68.78],
  [2025.0, 100.0, 80.0, 0.0, 6216.0, 92.4, 52598.8, 0.85],
  [2025.0, 100.0, 0.0, 120.0, 37688.6, -96.2, -10152.1, -0.15],
  [2025.0, 100.0, -80.0, 240.0, 5907.6, 14780.3, -49540.7, 68.21],
  [2027.5, 0.0, 80.0, 0.0, 6500.8, 294.5, 54869.4, 2.59],
  [2027.5, 0.0, 0.0, 120.0, 39701.6, -167.4, -10381.8, -0.24],
  [2027.5, 0.0, -80.0, 240.0, 6200.7, 15730.3, -51783.7, 68.49],
  [2027.5, 100.0, 80.0, 0.0, 6196.7, 233.8, 52670.5, 2.16],
  [2027.5, 100.0, 0.0, 120.0, 37711.5, -148.7, -9969.8, -0.23],
  [2027.5, 100.0, -80.0, 240.0, 5984.0, 14760.1, -49317.7, 67.93],
];
for (const [year, height, lat, lon, x, y, z, d] of NOAA) {
  const f = magneticField(lat, lon, height, year);
  for (const [got, want, what] of [[f.x, x, 'X'], [f.y, y, 'Y'], [f.z, z, 'Z']]) assert.ok(Math.abs(got - want) < .15, `${what} at ${lat}, ${lon}, ${height} km, ${year}: ${got} vs ${want}`);
  assert.ok(Math.abs(f.declination - d) < .006, `Declination at ${lat}, ${lon}: ${f.declination} vs ${d}`);
}
// Decimal years; the convenience form (metres, a Date).
assert.equal(decimalYear(new Date(Date.UTC(2026, 0, 1))), 2026);
assert.ok(Math.abs(decimalYear(new Date(Date.UTC(2027, 6, 2, 12))) - 2027.5) < .002);
const arco = declination(45.896, 10.843, { height: 90, date: new Date(Date.UTC(2026, 11, 22)) });
assert.ok(arco > 3.5 && arco < 4.6, `Arco, December 2026: ${arco}° E`);
assert.equal(formatVariation(4.08), '4.1° E');
assert.equal(formatVariation(-2.34), '2.3° W');
assert.equal(WMM_VALID_UNTIL, 2030);
console.log(`Geomagnetic model: ${NOAA.length} NOAA test values (field within 0.15 nT, declination within 0.006°), dates and formatting passed.`);

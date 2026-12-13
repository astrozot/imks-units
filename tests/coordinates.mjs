import assert from 'node:assert/strict';
import { parseCoordinates, formatCoordinates } from '../terra/coordinates.js';

const sample = `46°01'42.2"N 11°06'05.9"E`;
assert.deepEqual(parseCoordinates('46.028394 11.101640'), [46.028394, 11.101640]);
assert.deepEqual(parseCoordinates('  -46.028394, +11.101640  '), [-46.028394, 11.101640]);
assert.equal(formatCoordinates([46.028394, 11.101640]), sample);
assert.equal(formatCoordinates([12 + 59 / 60 + 59.99 / 3600, -180]), `13°00'00.0"N 180°00'00.0"W`);
assert.equal(formatCoordinates([0, 0]), `0°00'00.0"N 0°00'00.0"E`);
for (const [text, expected] of [
  [sample, [46.02838888888889, 11.101638888888889]],
  [`46°01′42.2″s, 11°06′05.9″w`, [-46.02838888888889, -11.101638888888889]],
  ['90 180', [90, 180]], ['-90 -180', [-90, -180]],
]) {
  const result = parseCoordinates(text);
  assert.ok(result, text);
  result.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-10, text));
  const roundTrip = parseCoordinates(formatCoordinates(result));
  roundTrip.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= 0.05 / 3600 + 1e-10));
}
for (const text of ['', 'Trento', '46', '91 11', '46 181', 'NaN 11', '46 11 extra', `46°60'00"N 11°00'00"E`, `46°00'60"N 11°00'00"E`, `90°00'00.1"N 11°00'00"E`, `46°00'00"E 11°00'00"N`]) assert.equal(parseCoordinates(text), null, text);
console.log('Coordinate parsing, formatting, boundaries and round trips passed.');

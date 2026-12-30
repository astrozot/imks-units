import assert from 'node:assert/strict';
import { parseCoordinates, parseShortPlusCode, formatCoordinates } from '../terra/coordinates.js';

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
// Plus Codes: the cell centres of Open Location Code's own decoding test data.
for (const [text, expected] of [
  ['7FG49Q00+', null], ['7FG49QCJ+2V', [20.3700625, 2.7821875]], ['7FG49QCJ+2VX', [20.3701125, 2.782234375]],
  ['7FG49QCJ+2VXGJ', [20.3701135, 2.78223535156]], ['8FVC2222+22', [47.0000625, 8.0000625]], ['4VCPPQGP+Q9', [-41.2730625, 174.7859375]],
  ['62G20000+', null], ['8fqff57r+mq', [45.4641875, 9.1919375]], ['8FQFF57R+MQ Milano, Italy', [45.4641875, 9.1919375]], ['8FQFF57R+', [45.46375, 9.19125]],
  ['8FQFF57R+M', null], ['8FQFF57RMQ', null], ['8FQFF57A+MQ', null], ['F2222222+22', null], ['2X222222+22', null], ['F57R+MQ', null], ['F57R+MQ Milano', null],
]) {
  const result = parseCoordinates(text);
  if (!expected) { assert.equal(result, null, text); continue; }
  assert.ok(result, text);
  result.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-7, `${text}: ${result}`));
}
const short = parseShortPlusCode(' f57r+mq  Milan, Metropolitan City of Milan, Italy ');
assert.equal(short.place, 'Milan, Metropolitan City of Milan, Italy');
assert.deepEqual(short.near(45.46, 9.19), [45.4641875, 9.1919375]);
assert.deepEqual(short.near(45.9, 9.6), [45.4641875, 9.1919375], 'the nearest, up to half a degree away');
assert.deepEqual(short.near(45.99, 8.6), [46.4641875, 8.1919375], 'also over the edge of a 1° square');
assert.deepEqual(parseShortPlusCode('22X2+22 Fiji').near(-17, 179.99), [-16.9524375, -179.9999375], 'over the antimeridian');
for (const text of ['F57R+MQ', '8FQFF57R+MQ Milano', 'F57R+M Milano', 'F57R+MQMilano', 'Milano', 'F57A+MQ Milano']) assert.equal(parseShortPlusCode(text), null, text);
console.log('Coordinate parsing, formatting, boundaries and round trips passed.');

// "Where am I": the SMS, its links, the nearest place and the Sun.
import assert from 'node:assert/strict';
import { positionMessage, plainCoordinates, dialNumber, smsLink, nearestPlace, nextSun, DIRECTIONS } from '../terra/here.js';
import { parseCoordinates } from '../terra/coordinates.js';
import { addMessages, setLanguage } from '../js/i18n.js';
import { messages, translatedParts } from '../terra/translations.js';
addMessages(messages, { translated: translatedParts });

const time = new Date(2026, 6, 12, 14, 32).getTime(), fix = { lat: 45.867241, lon: 10.859863, accuracy: 11.6, time };
assert.deepEqual(parseCoordinates(plainCoordinates([fix.lat, fix.lon])), [45.86724, 10.85986], 'Terra’s search takes them back');
assert.equal(positionMessage(fix, { elevation: 1234.4, now: time + 5000 }), 'I am here at 14:32: 45.86724, 10.85986, +/-12 m, elevation 1234 m. https://maps.google.com/?q=45.86724,10.85986');
assert.match(positionMessage(fix, { now: time + 6e5 }), /^I was here at 14:32: /);
assert.match(positionMessage(fix, { now: time + 864e5 }), /^I was here at 12\/07 14:32: /);
assert.doesNotMatch(positionMessage({ ...fix, accuracy: undefined }, { now: time }), /elevation|\+\/-|NaN|null/);
// One SMS in every language: the basic alphabet, at most 160 characters.
const GSM = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/;
const far = { lat: -45.867241, lon: -170.859863, accuracy: 1234, time };
const said = new Set();
for (const language of ['en', 'it', 'fr', 'de', 'es']) {
  setLanguage(language, { persist: false });
  for (const now of [time, time + 6e5, time + 864e5]) {
    const text = positionMessage(far, { elevation: 1234, now });
    assert.match(text, GSM, `${language}: ${text}`); assert.ok(text.length <= 160, `${language}: ${text.length}`); said.add(text);
  }
}
assert.equal(said.size, 15, 'Translated');
setLanguage('en', { persist: false });

assert.equal(dialNumber(' +39 0464 / 12-34.56 '), '+390464123456'); assert.equal(dialNumber('+43 (0)664 123456'), '+43664123456'); assert.equal(dialNumber('+39 (0)464 123456'), '+390464123456');
for (const bad of ['', 'Anna', '12', '+39 333 CALL', '1,2;3']) assert.equal(dialNumber(bad), null, bad);
const two = ['+391', '+392'], body = 'a & b+c?';
assert.equal(smsLink(two, body), 'sms:+391,+392?body=a%20%26%20b%2Bc%3F');
assert.equal(smsLink([], body), 'sms:?body=a%20%26%20b%2Bc%3F');
assert.equal(smsLink(two, 'x', { apple: true }), 'sms:/open?addresses=+391,+392&body=x');
assert.equal(smsLink(['+391'], 'x', { apple: true }), 'sms:+391&body=x'); assert.equal(smsLink([], 'x', { apple: true }), 'sms:&body=x');

const here = [45, 10], at = (n, e) => ({ name: `${n},${e}`, lat: 45 + n / 111195, lon: 10 + e / 111195 / Math.cos(45 * Math.PI / 180) });
[[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].forEach(([n, e], i) => assert.equal(nearestPlace(here, [at(n * 300, e * 300)]).direction, DIRECTIONS[i]));
const near = nearestPlace(here, [at(900, 0), at(0, 400), at(0, -4000)]); assert.equal(near.place.name, '0,400'); assert.ok(Math.abs(near.away - 400) < 1);
assert.equal(nearestPlace(here, [at(6000, 0)]), null); assert.equal(nearestPlace(here, []), null);
assert.ok(nearestPlace([0, 179.999], [{ lat: 0, lon: -179.999 }]).away < 300, 'Across the date line');

// Milan, 21 June 2026: the Sun sets at 19:15 and rises at 3:35 UTC.
const about = (sun, set, iso) => { assert.equal(sun.set, set); assert.ok(Math.abs(sun.time - Date.parse(iso)) < 3 * 60e3, new Date(sun.time).toISOString()); };
about(nextSun(Date.parse('2026-06-21T12:00Z'), 45.4642, 9.19), true, '2026-06-21T19:15Z');
about(nextSun(Date.parse('2026-06-21T22:00Z'), 45.4642, 9.19), false, '2026-06-22T03:35Z');
assert.equal(nextSun(Date.parse('2026-06-21T12:00Z'), 78, 15), null, 'Midnight Sun');
console.log('Where am I: message, SMS links, nearest place and Sun passed.');

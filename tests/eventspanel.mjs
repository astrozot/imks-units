import assert from 'node:assert/strict';
import { heliacalEvents, lunarStandstills, moonPhases, planetConjunctions, planetOppositions, equinoxesSolstices, planetElongations } from '../js/eventspanel.js';
import { ecliptic, centuries, elongation, horizontal, aspect, solarLongitude, greatestElongation } from '../js/astro.js';

const start = Date.UTC(2026, 10, 8, 12) / 1000, day = 86400;
for (const body of ['mercury', 'venus', 'mars']) {
  const e = greatestElongation(body, start);
  assert.ok(e && e.t > start);
  for (const offset of [-day, -3600, 3600, day]) assert.ok(Math.abs(e.elong) > Math.abs(aspect(body, e.t + offset).elong), `${body}: a maximum of angular distance from the Sun`);
  assert.ok(greatestElongation(body, e.t + 1).t > e.t + day, `${body}: next event skips this maximum`);
  assert.equal(greatestElongation(body, start, 1 / 36525), null, 'Respect a short search limit');
}
const angle = (x) => (x % 360 + 540) % 360 - 180;
const longitude = (body, t) => ecliptic(body, centuries(t)).lon;
const ordered = (list) => list.forEach((e, i) => assert.ok(e.t >= start && (!i || e.t > list[i - 1].t)));
const elongations = planetElongations(start, null, 16);
ordered(elongations.list);
assert.ok(elongations.list.some((e) => e.body === 'mercury'));
assert.ok(elongations.list.some((e) => e.body === 'venus'));
for (const body of ['mercury', 'venus']) {
  const events = elongations.list.filter((e) => e.body === body);
  assert.ok(events.length >= 2);
  events.forEach((e, i) => {
    assert.match(e.name, e.elong > 0 ? /eastern/ : /western/);
    assert.ok(Math.abs(e.elong) < 50 && Math.abs(e.elong) > 15);
    if (i) assert.equal(Math.sign(e.elong), -Math.sign(events[i - 1].elong));
  });
}
const firstElongations = planetElongations(start, null, 4);
const pagedElongations = [...firstElongations.list, ...planetElongations(firstElongations.next, null, 12).list];
assert.equal(pagedElongations.length, elongations.list.length);
pagedElongations.forEach((e, i) => {
  assert.equal(e.name, elongations.list[i].name);
  assert.ok(Math.abs(e.t - elongations.list[i].t) < 1, 'Pagination preserves events to the search precision');
});
assert.deepEqual(planetElongations(start, [45.4642, 9.19, 120], 16), elongations, 'Geocentric elongations are retained regardless of local altitude');
const phases = moonPhases(start, null, 8);
ordered(phases.list);
phases.list.forEach((e, i) => assert.ok(Math.abs(angle(elongation(e.t) - i % 4 * 90)) < 1e-5));
assert.deepEqual([...moonPhases(start, null, 4).list, ...moonPhases(moonPhases(start, null, 4).next, null, 4).list], phases.list);
const oppositions = planetOppositions(start, null, 8);
ordered(oppositions.list);
for (const e of oppositions.list) {
  assert.ok(!['mercury', 'venus', 'moon'].includes(e.body));
  assert.ok(Math.abs(angle(longitude(e.body, e.t) - longitude('sun', e.t) - 180)) < 1e-5);
}
const conjunctions = await planetConjunctions(start, 60 * day, null, {});
ordered(conjunctions);
assert.ok(conjunctions.some((e) => e.body === 'moon'));
assert.ok(conjunctions.some((e) => e.body === 'mars' && e.other === 'jupiter'));
for (const e of conjunctions) {
  assert.ok(e.t < start + 60 * day);
  assert.ok(Math.abs(angle(longitude(e.body, e.t) - longitude(e.other, e.t))) < 1e-5);
}
const split = [...await planetConjunctions(start, 30 * day, null, {}), ...await planetConjunctions(start + 30 * day, 30 * day, null, {})];
assert.equal(split.length, conjunctions.length);
split.forEach((e, i) => assert.ok(e.body === conjunctions[i].body && e.other === conjunctions[i].other && Math.abs(e.t - conjunctions[i].t) < 1));
assert.equal(await planetConjunctions(start, 30 * day, null, { stop: true }), null);
const place = [45.4642, 9.19, 120];
const local = await planetConjunctions(start, 60 * day, place, {});
const heights = (e, p) => [e.body, e.other].map((b) => horizontal(b, e.t, p).alt);
assert.deepEqual(local.map((e) => e.t), conjunctions.filter((e) => heights(e, place).every((a) => a >= 0)).map((e) => e.t));
assert.ok(local.length < conjunctions.length);
for (const e of local) {
  const alt = heights(e, place);
  assert.ok(Math.abs(e.alt - (alt[0] + alt[1]) / 2) < 1e-10);
}
for (const e of conjunctions) {
  if (e.body === 'moon' || e.other === 'moon') assert.ok(Math.abs(e.lit - (1 + Math.cos(aspect('moon', e.t).phase * Math.PI / 180)) / 2) < 1e-10);
  else assert.equal(e.lit, undefined);
}
// A pair straddling the horizon must be excluded even if its average is positive.
const first = conjunctions[0];
const straddling = Array.from({ length: 360 }, (_, lon) => [45, lon - 180, 0]).find((p) => {
  const a = heights(first, p);
  return Math.min(...a) < 0 && Math.max(...a) > 0 && a[0] + a[1] > 0;
});
assert.ok(straddling);
assert.ok(!(await planetConjunctions(start, 30 * day, straddling, {})).some((e) => e.t === first.t));
assert.deepEqual(moonPhases(start, place, 8), phases, 'Local phases include below-horizon events');
assert.deepEqual(planetOppositions(start, place, 8), oppositions, 'Local oppositions include below-horizon events');
const seasons = equinoxesSolstices(start, null, 8);
ordered(seasons.list);
assert.deepEqual(seasons.list.slice(0, 4).map((e) => e.name), ['December solstice', 'March equinox', 'June solstice', 'September equinox']);
seasons.list.forEach((e, i) => assert.ok(Math.abs(angle(solarLongitude(e.t) - (i + 3) % 4 * 90)) < 0.01));
// from here, the same events, with the azimuths of the sunrise and sunset
// nearest each: north of east at the June solstice, south at December's
const localSeasons = equinoxesSolstices(start, place, 8);
assert.deepEqual(localSeasons.list.map(({ azimuths, ...e }) => e), seasons.list);
for (const e of localSeasons.list) {
  assert.ok(e.azimuths.rise < 180 && e.azimuths.set > 180, `${e.name}: rises east, sets west`);
  if (e.name === 'June solstice') assert.ok(e.azimuths.rise < 60 && e.azimuths.set > 300);
  if (e.name.endsWith('equinox')) assert.ok(Math.abs(e.azimuths.rise - 90) < 2);
}
// over a skyline, the Sun rises later, further south (northern summer)
const skyline = { terrain: () => 5, settings: {} }, june = localSeasons.list.find((e) => e.name === 'June solstice');
const high = equinoxesSolstices(june.t - 1, place, 1, skyline).list[0];
assert.ok(high.azimuths.rise > june.azimuths.rise + 2 && high.azimuths.set < june.azimuths.set - 2, 'a higher horizon narrows the day');
const fourSeasons = equinoxesSolstices(start, null, 4);
assert.deepEqual([...fourSeasons.list, ...equinoxesSolstices(fourSeasons.next, null, 4).list], seasons.list);
assert.equal(equinoxesSolstices(Date.UTC(17000, 0, 1) / 1000, null, 4).list.length, 0);
assert.equal(equinoxesSolstices(Date.UTC(16999, 11, 1) / 1000, null, 4).list.length, 1);
// Lunar standstills, two at a time, a major and a minor in turn; from
// here with the azimuths of their extreme declinations
const standstills = lunarStandstills(start, null, 4);
assert.equal(standstills.list.length, 2);
ordered(standstills.list);
assert.notEqual(standstills.list[0].kind, standstills.list[1].kind);
const nextStandstills = lunarStandstills(standstills.next, place, 4);
assert.notEqual(nextStandstills.list[0].kind, standstills.list[1].kind, 'More continues the alternation');
for (const e of nextStandstills.list) {
  assert.match(e.name, /^(Major|Minor) lunar standstill$/);
  assert.ok(e.azimuths.north.rise.az < e.azimuths.south.rise.az, 'the northern extreme rises north of the southern');
}
// Heliacal events from Rome in a year: in time order, the planets and the
// bright stars, Sirius's rising in August
const heliacal = await heliacalEvents(Date.UTC(2026, 10, 22) / 1000, 365 * day, [41.9, 12.5, 20], {});
ordered(heliacal);
const siriusRising = heliacal.find((e) => e.name === 'Sirius: heliacal rising (first morning)');
assert.equal(new Date(siriusRising.t * 1000).toISOString().slice(0, 7), '2027-08');
assert.ok(heliacal.some((e) => e.body === 'Venus' && /first evening/.test(e.name)) && heliacal.every((e) => e.sun < 0 && e.alt > 0 && e.best >= e.t));
const stopped = { stop: false };
const pending = heliacalEvents(start, 365 * day, place, stopped);
stopped.stop = true;
assert.equal(await pending, null, 'a heliacal search can be stopped');
console.log('Event searches passed: phases, local conjunction filtering, average altitude, Moon illumination, oppositions, seasons, pagination and cancellation, standstills and heliacal events');

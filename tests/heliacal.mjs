// Heliacal events (js/heliacal.js): node tests/heliacal.mjs.
// Against the Swiss Ephemeris' implementation of the same model of vision
// (tools/heliacal-reference.py): stars from Memphis and Babylon from -2500
// on, the planets in -568 and 2027. The dates agree within a day and a half,
// more where the two magnitudes of the object differ (Saturn's rings): the
// object's brightness against the brightening sky changes by about 0.12
// magnitudes a day near the event, so a magnitude moves it by about 8 days.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findObject } from '../js/lookup.js';
import { heliacalEvent, visibility, heliacalConditions, limitingMagnitude } from '../js/heliacal.js';
import { magnitude } from '../js/astro.js';

const DAY = 86400, PLANETS = ['mercury', 'venus', 'mars', 'jupiter', 'saturn'];
const ut = (jd) => (jd - 2440587.5) * DAY;
const { rows } = JSON.parse(fs.readFileSync(new URL('fixtures/heliacal-swisseph.json', import.meta.url)));
const off = {};
for (const [name, where, lat, lon, h, kind, start, ref, mag] of rows) {
  const body = PLANETS.includes(name) ? name : findObject({}, name), place = [lat, lon, h];
  const e = heliacalEvent(body, ut(start), place, kind);
  assert.ok(e, `${name} from ${where}, ${kind} after ${start}: none found`);
  const own = PLANETS.includes(name) ? magnitude(name, e.t) : body.mag;
  const days = (e.t - ut(ref)) / DAY, allowed = 1.5 + 8 * Math.abs(own - mag);
  assert.ok(Math.abs(days) <= allowed, `${name} from ${where}, ${kind}: ${days.toFixed(2)} days from the Swiss Ephemeris (allowed ${allowed.toFixed(1)})`);
  off[Math.round(days)] = (off[Math.round(days)] || 0) + 1;
  // seen that day, not the day before (appearing) or after (disappearing)
  assert.ok(e.margin > 0 && e.t <= e.best && e.best <= e.end);
  const appears = kind === 'rising' || kind === 'evening first';
  const other = heliacalEvent(body, e.t + (appears ? -2 : -1) * DAY, place, kind);
  assert.ok(Math.abs(other.t - e.t) < DAY / 2, `${name} ${kind}: the same event from a day earlier`);
}

// Sirius from Memphis in 139: Censorinus dates its rising to 20 July
// (Julian), a day before the model's 21 July (Julian, 20 July Gregorian)
{
  const sirius = findObject({}, 'Sirius'), d = new Date(0);
  d.setUTCFullYear(139, 5, 1);
  const e = heliacalEvent(sirius, d.getTime() / 1000, [29.85, 31.25, 50], 'rising');
  const g = new Date(e.t * 1000);
  assert.deepEqual([g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate()], [139, 7, 20]);
  // seen before sunrise, low in the east-southeast, the Sun some 6–8° down
  assert.ok(e.alt > 0 && e.alt < 10 && e.az > 100 && e.az < 125 && e.sun < -5 && e.sun > -9, JSON.stringify(e));
}

// The model: in a dark sky, at the zenith, about magnitude 6.5; less near
// the horizon, in twilight, with moonlight and with age
{
  const c = heliacalConditions(), old = heliacalConditions({ age: 70 });
  const dark = limitingMagnitude(150, 0.25, c);
  assert.ok(dark > 6 && dark < 7, `dark-sky limit ${dark}`);
  assert.ok(limitingMagnitude(150, 0.25, old) < dark, 'an older eye sees less');
  assert.ok(limitingMagnitude(150, 1.5, c) < dark - 1, 'extinction near the horizon');
  assert.ok(limitingMagnitude(1e5, 0.25, c) < 3.5 && limitingMagnitude(1e7, 0.25, c) < 1, 'bright twilight');
  const place = [29.85, 31.25, 50], night = Date.UTC(2027, 0, 10, 22) / 1000;
  const v = visibility(findObject({}, 'Sirius'), night, place, c);
  assert.ok(v.margin > 5, 'Sirius in a dark sky');
  assert.equal(visibility(findObject({}, 'Sirius'), night + 12 * 3600, place, c), null, 'below the horizon');
}
// moonlight, if asked for, can only delay an appearance; the same events
// from different start times
{
  const sirius = findObject({}, 'Sirius'), place = [41.9, 12.5, 20], t = Date.UTC(2027, 0, 1) / 1000;
  const plain = heliacalEvent(sirius, t, place), moonlit = heliacalEvent(sirius, t, place, 'rising', { moon: true });
  assert.ok(moonlit.t >= plain.t - 3600, 'moonlight does not hasten it');
  assert.equal(heliacalEvent(sirius, t + 37 * DAY + 5000, place).t, plain.t, 'a later start finds the same event');
  assert.ok(heliacalEvent(sirius, plain.t + 3600, place).t > plain.t + 300 * DAY, 'after it, the next year\'s');
}
assert.throws(() => heliacalEvent('mars', 0, [30, 31, 0], 'evening first'), /Mercury and Venus/);
assert.throws(() => heliacalEvent('moon', 0, [30, 31, 0]), /Mercury, Venus/);
// In the calculator (sky.js)
{
  const window = {};
  new Function('window', fs.readFileSync(new URL('../js/data.js', import.meta.url), 'utf8'))(window);
  const { createCalculator } = await import('../js/defs.js');
  const { calc } = createCalculator({ constants: window.IMKS_DATA.constants });
  const r = calc.run('heliacal("Sirius", -1300.06.01, (29.85, 31.25) deg)');
  assert.equal(r.kind, 'value', r.message);
  assert.deepEqual(r.q.rows, ['first seen', 'seen until', "Sun's altitude, best seen", 'altitude, first seen', 'azimuth, first seen']);
  assert.equal(r.q.heads[0], 'Sirius: heliacal rising (first morning)');
  const first = new Date(r.q[0][0].relative().x.n * 1000);
  assert.deepEqual([first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate()], [-1300, 6, 8]);
  const setting = calc.run('heliacal("Jupiter", 2027.01.01, (41.9 deg, 12.5 deg, 20 m), "setting")');
  assert.equal(setting.kind, 'value', setting.message);
  assert.equal(setting.q.rows[1], 'last seen');
  assert.match(calc.run('heliacal("Mars", 2027.01.01, (41.9, 12.5) deg, "morning last")').message, /Mercury and Venus/);
  assert.match(calc.run('heliacal("Polaris", 2027.01.01, (41.9, 12.5) deg)').message, /no heliacal rising/);
  assert.match(calc.run('heliacal("Sirius", 2027.01.01, (41.9, 12.5) deg, "dawn")').message, /the kinds are/);
}
console.log(`Heliacal events against the Swiss Ephemeris: ${rows.length} events, days off ${JSON.stringify(off)}`);

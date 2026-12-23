// Rising and setting through the air the sky is drawn with (refraction.js):
// the level horizon's refraction, the dip of a sea or a plain below the
// eye, the air settings and the forecast, a skyline, the calculator's
// horizon argument, and times against Skyfield (DE421) with the same
// horizon altitudes, at mid and high latitudes and from heights.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { riseSet, horizonRefraction } from '../js/astro.js';
import { standardTable, horizonElevation, setWeatherRefraction, standardProfile } from '../js/refraction.js';

const D = 180 / Math.PI, arcmin = (rad) => rad * D * 60;

// The level horizon: 34′ at sea level, less with the pressure of the height.
assert.ok(Math.abs(horizonRefraction(0) * 60 - 34.25) < 0.1, `sea-level horizon refraction ${horizonRefraction(0) * 60}′`);
assert.ok(Math.abs(horizonRefraction(3000) * 60 - 23.06) < 0.1, `3000 m horizon refraction ${horizonRefraction(3000) * 60}′`);
assert.ok(horizonRefraction(0, { temperature: -20, pressure: 1030 }) > horizonRefraction(0) + 4 / 60, 'cold dense air refracts more');

// The sea's edge: the sea-level horizon's refraction and the dip, about
// 2.07′ √(h/m) with the bending of the ray below the eye (as in the sunrise
// equation), the same for any plain lower than the sea; a plain 0 m below
// is level.
const R0 = arcmin(horizonElevation(standardTable(0)));
for (const h of [10, 100, 1000, 3000]) {
  const T = standardTable(h), sea = arcmin(horizonElevation(T, 0, h));
  assert.ok(Math.abs(sea - (R0 - 2.07 * Math.sqrt(h))) < 0.03 * 2.07 * Math.sqrt(h) + 0.3, `sea horizon from ${h} m: ${sea.toFixed(2)}′`);
  assert.equal(horizonElevation(T, 0, h), horizonElevation(T, 0, h + 500), `the sea is the lowest surface from ${h} m`);
  assert.ok(Math.abs(horizonElevation(T, 0, 0) - horizonElevation(T)) < 1e-9);
}
const T3 = standardTable(3000), plain = arcmin(horizonElevation(T3, 0, 1000));
assert.ok(plain < arcmin(horizonElevation(T3)) - 50 && plain > arcmin(horizonElevation(T3, 0, 3000)) + 30, `a plain 1000 m below from 3000 m: ${plain.toFixed(1)}′`);

// Events: a level horizon by default; the sea from a height is later at
// sunset; a skyline 2° high is the horizon 2° high.
const t0 = Date.UTC(2026, 5, 1) / 1000, rome = [41.9, 12.5, 0], peak = [46.0, 7.75, 3000];
const set = (place, air) => riseSet('sun', t0, place, false, null, air).t;
assert.equal(set(rome), set(rome, { horizon: 0 }));
assert.ok(set(peak, { horizon: 'sea' }) - set(peak) > 600, 'the sea from 3000 m sets the Sun 10 minutes or more later');
assert.ok(Math.abs(set(rome, { horizon: () => 2 }) - set(rome, { horizon: 2 })) < 0.2, 'a skyline function');
assert.ok(set(rome, { horizon: 2 }) < set(rome) - 600, 'a horizon 2° high sets the Sun earlier');
// Twilights keep the center's true altitude, the Moon too.
const dusk = riseSet('sun', t0, rome, false, -6), moonUp = riseSet('moon', t0, rome, true, 5);
assert.ok(dusk.t > set(rome) + 1200 && dusk.t < set(rome) + 3000);
assert.ok(moonUp && moonUp.t > riseSet('moon', t0, rome, true).t, 'the Moon reaches 5° after it rises');

// The air settings and the forecast: a forecast of cold air moves the
// event as the same settings would, only when asked for.
const cold = { temperature: -15, pressure: 1035 };
const withCold = set(rome, { settings: cold });
assert.ok(withCold > set(rome) + 5, 'more refraction, later sunset');
const fake = { place: rome, profile: (date, sector) => standardProfile(cold, 0) };
setWeatherRefraction(fake, t0 * 1000);
try {
  assert.equal(set(rome), set(rome, { horizon: 0 }), 'without forecast: true the forecast is not used');
  assert.ok(Math.abs(set(rome, { forecast: true }) - withCold) < 0.5, 'the forecast\'s air at the event');
} finally { setWeatherRefraction(null); }

// Near the poles: a Sun up for eight minutes, from 10 km at 70° N
// (Skyfield: 10:42:00 and 10:49:56 UT), is not missed between steps.
const graze = Date.UTC(2026, 10, 23) / 1000, plane = [70, 15, 10000];
assert.ok(Math.abs(riseSet('sun', graze, plane, true).t - Date.UTC(2026, 10, 23, 10, 42, 0.2) / 1000) < 10);
assert.ok(Math.abs(riseSet('sun', graze, plane, false).t - Date.UTC(2026, 10, 23, 10, 49, 55.7) / 1000) < 10);

// The calculator: "sea", a length below the eye, and errors.
const window = {};
new Function('window', fs.readFileSync(new URL('../js/data.js', import.meta.url), 'utf8'))(window);
const { createCalculator } = await import('../js/defs.js');
const { calc } = createCalculator({ constants: window.IMKS_DATA.constants });
const value = (src) => { const r = calc.run(src); assert.equal(r.kind, 'value', `${src}: ${r.message}`); return r.q.relative().x.n; };
const santorini = '(36.4 deg, 25.4 deg, 300 m)';
const level = value(`sunset(2026.12.21, ${santorini})`), sea = value(`sunset(2026.12.21, ${santorini}, "sea")`);
assert.ok(Math.abs(level - riseSet('sun', Date.UTC(2026, 11, 21) / 1000, [36.4, 25.4, 300], false).t) < 0.01);
assert.ok(sea - level > 150 && sea - level < 260, `the sea from 300 m: ${sea - level} s later`);
assert.ok(Math.abs(value(`sunset(2026.12.21, ${santorini}, 300 m)`) - sea) < 0.01 && value(`sunset(2026.12.21, ${santorini}, 200 m)`) < sea);
assert.equal(calc.run(`sunset(2026.12.21, ${santorini}, "hills")`).kind, 'error');
assert.equal(calc.run(`sunset(2026.12.21, ${santorini}, -1 m)`).kind, 'error');

// Against Skyfield (DE421, its own ΔT): when the top of the Sun or the Moon
// (its semidiameter from its distance; the Sun's 0.2666°) reaches the same
// true altitude as here, the topocentric apparent altitude without
// refraction found on a 5-minute grid, in 2026 at 15° E: for each latitude,
// height, horizon and event, the event of the slowest altitude change (the
// most grazing) and one of the median, searched from the previous one.
// [lat, height m, body, horizon, event, search from (unix s), Skyfield (UT1)]
const REFERENCE = JSON.parse(fs.readFileSync(new URL('./fixtures/riseset-skyfield.json', import.meta.url), 'utf8'));
let worst = 0;
for (const [lat, h, body, horizon, event, from, ref] of REFERENCE) {
  const e = riseSet(body, from, [lat, 15, h], event === 'rise', null, { horizon });
  assert.ok(e, `${body} ${event} at ${lat}° ${h} m ${horizon}: none, Skyfield ${new Date(ref * 1000).toISOString()}`);
  // a second (ΔT, UT1 − UTC), or 1.5″ of altitude where the body grazes
  // the horizon (measured: within 0.7″, 4.6 s)
  const tol = Math.max(1, 1.5 / 3600 / e.rate);
  assert.ok(Math.abs(e.t - ref) < tol, `${body} ${event} at ${lat}° ${h} m ${horizon}: ${(e.t - ref).toFixed(1)} s from Skyfield (tolerance ${tol.toFixed(0)} s)`);
  worst = Math.max(worst, Math.abs(e.t - ref));
}

console.log(`Rise/set: level and sea horizons, air settings, forecast, skyline; ${REFERENCE.length} events within ${worst.toFixed(1)} s of Skyfield`);

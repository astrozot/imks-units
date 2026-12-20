// Archaeoastronomy (js/archaeo.js): node tests/archaeo.mjs.
// The lunar standstills against JPL DE441 from -12000 to 16000 (references
// from tools/standstill-reference.py, TT, so ΔT is not involved); risings
// over level horizons and skylines, and the declinations of horizon
// points, against each other and against the usual rise and set.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { horizonEvent, horizonDeclination, declinationEvent, lunarStandstill, standstillAzimuths, refraction, unrefract } from '../js/archaeo.js';
import { deltaT, riseSet, horizontal, equatorial } from '../js/astro.js';

const DAY = 86400;
const tt = (t) => t / DAY + 2440587.5 + deltaT(1970 + t / 31557600) / DAY;
const ut = (jd) => (jd - 2440587.5) * DAY - deltaT(2000 + (jd - 2451545) / 365.25);

// The standstills: their kind and node, and the extreme declinations of
// the same months as DE441's (the Moon's position: 1.5″ near the present,
// up to 12″ beyond 4000 years, where the app's nutation also differs)
const { windows } = JSON.parse(fs.readFileSync(new URL('fixtures/standstills-de441.json', import.meta.url)));
let worst = [0, 0];
for (const w of windows) {
  const s = lunarStandstill(ut(w.node) - 30 * DAY);
  assert.equal(s.kind, w.kind, `standstill of ${w.year}`);
  assert.ok(Math.abs(tt(s.t) - w.node) < 1e-3, `node of the ${w.kind} standstill of ${w.year}`);
  const near = Math.abs(w.year - 2000) <= 4000;
  for (const [side, list, sign] of [['north', w.north, 1], ['south', w.south, -1]]) {
    const ref = list.reduce((m, e) => ((w.kind === 'major') === (sign * e[1] > sign * m[1]) ? e : m));
    const e = s[side], error = Math.abs(e.dec - ref[1]) * 3600;
    worst[near ? 0 : 1] = Math.max(worst[near ? 0 : 1], error);
    assert.ok(error < (near ? 3 : 20), `${w.kind} standstill of ${w.year}, ${side}: ${error.toFixed(2)}″ from DE441`);
    assert.ok(Math.abs(tt(e.t) - ref[0]) < 0.05, `${w.kind} standstill of ${w.year}, ${side}: the same extreme as DE441`);
  }
}
// in turn, a major and a minor 9.3 years apart; none beyond the range
{
  let t = Date.UTC(2000, 0, 1) / 1000;
  const kinds = [];
  for (let i = 0; i < 4; i++) {
    const s = lunarStandstill(t);
    kinds.push(s.kind);
    if (i) assert.ok(Math.abs((s.t - t) / DAY / 365.25 - 9.3) < 0.1, 'standstills 9.3 years apart');
    t = s.t;
  }
  assert.deepEqual(kinds, ['major', 'minor', 'major', 'minor']);
  assert.equal(lunarStandstill(Date.UTC(16999, 0, 1) / 1000 + 2e8), null);
}

// Refraction undone
for (const alt of [-2, -0.5, 0, 0.5, 2, 10]) assert.ok(Math.abs(unrefract(alt + refraction(alt)) - alt) < 1e-8, `unrefract at ${alt}°`);

// Declinations of horizon points and their azimuths, both ways, over a
// level horizon and over a skyline, for the centers and for limbs
const skyline = (az) => 1.5 + 1.2 * Math.sin(3 * az * Math.PI / 180) + 0.4 * Math.cos(7 * az * Math.PI / 180);
for (const lat of [-35, 0, 30, 51.18, 64]) {
  for (const dec of [-28.7, -18, 0, 12, 24.0, 28.7]) {
    for (const horizon of [0, 2, skyline]) {
      for (const rising of [true, false]) {
        const e = declinationEvent(dec, lat, rising, { horizon, parallax: 0.95, height: 300 });
        if (!e) continue;
        assert.ok(rising ? e.az < 180 : e.az > 180, `rising in the east, setting in the west (${lat}°, ${dec}°)`);
        const back = horizonDeclination(e.az, e.alt, lat, { parallax: 0.95, height: 300 });
        assert.ok(Math.abs(back - dec) < 1e-6, `declination of ${dec}° from ${lat}° back: ${back}`);
      }
    }
  }
}
// at 64° north the major standstill's northern Moon never sets, its
// southern one barely rises (centers, a level horizon)
assert.equal(declinationEvent(28.7, 64, false), null);
assert.ok(declinationEvent(-25, 64, true), 'rises at 64°');
// the disc's limbs: the upper limb first, the lower last
{
  const o = { semidiameter: 0.26, parallax: 0.95 };
  const [u, c, l] = ['upper', 'center', 'lower'].map((limb) => declinationEvent(20, 50, true, { ...o, limb }).az);
  assert.ok(u < c && c < l, 'a northern declination rising: the upper limb first, at a smaller azimuth');
}

// Risings over a level horizon: the Sun's upper limb, as the usual rise
// and set (34′ of refraction against the ray-traced profile: within a
// minute at mid-latitudes)
{
  const place = [45.46, 9.19, 0];
  for (const day of [0, 80, 172, 266, 355]) {
    const t = Date.UTC(2027, 0, 1 + day) / 1000;
    for (const rising of [true, false]) {
      const e = horizonEvent('sun', t, place, rising), r = riseSet('sun', t, place, rising);
      assert.ok(Math.abs(e.t - r.t) < 60, `sunrise ${day}: ${(e.t - r.t).toFixed(0)} s from riseSet`);
      const h = horizontal('sun', e.t, place);
      assert.ok(Math.abs(e.az - h.az) < 1e-9, 'the azimuth of the event');
    }
  }
}
// over a skyline: later than over a level horizon, the limb on it; the
// skyline's own declination there agrees with the Sun's
{
  const place = [46.0, 7.75, 1600], t = Date.UTC(2027, 5, 21) / 1000;
  const level = horizonEvent('sun', t, place, true), e = horizonEvent('sun', t, place, true, { horizon: skyline });
  assert.ok(e.t > level.t, 'rises later over the skyline');
  assert.ok(Math.abs(e.alt - skyline(e.az)) < 1e-12);
  const h = horizontal('sun', e.t, place), limb = h.alt + Math.asin(695700 / h.dist) * 180 / Math.PI;
  assert.ok(Math.abs(limb + refraction(limb, 1600) - skyline(h.az)) < 1e-4, 'the upper limb on the skyline');
  const center = horizonEvent('sun', t, place, true, { horizon: skyline, limb: 'center' });
  const dec = horizonDeclination(center.az, center.alt, place[0], { height: 1600 });
  assert.ok(Math.abs(dec - equatorial('sun', center.t).dec) < 0.01, `skyline declination ${dec} against the Sun's`);
  // a notch: the Sun hides behind a ridge, then appears again
  const ridge = (az) => (az > 60 && az < 62 ? 25 : 0);
  const first = horizonEvent('sun', t, place, true, { horizon: ridge }), again = horizonEvent('sun', first.t + 60, place, true, { horizon: ridge });
  assert.ok(again && again.t - first.t < 6 * 3600, 'appears again past the ridge');
}

// A standstill seen from Stonehenge: the major standstill of 2025, the
// Moon's center over a level horizon, near the azimuths of the Moon's own
// risings and settings around the extremes
{
  const place = [51.1789, -1.8262, 100], s = lunarStandstill(Date.UTC(2024, 0, 1) / 1000);
  assert.equal(s.kind, 'major');
  assert.equal(new Date(s.t * 1000).toISOString().slice(0, 7), '2025-01');
  const az = standstillAzimuths(s, place);
  for (const [side, rising, key] of [['north', true, 'rise'], ['north', false, 'set'], ['south', true, 'rise'], ['south', false, 'set']]) {
    let best = null;
    for (let x = s[side].t - 1.5 * DAY; ;) {
      const e = horizonEvent('moon', x, place, rising, { limb: 'center', span: s[side].t + 1.5 * DAY - x });
      if (!e) break;
      if (!best || Math.abs(e.t - s[side].t) < Math.abs(best.t - s[side].t)) best = e;
      x = e.t + 3600;
    }
    assert.ok(Math.abs(best.az - az[side][key].az) < 0.6, `${side} ${key}: ${best.az.toFixed(2)}° against ${az[side][key].az.toFixed(2)}°`);
  }
}
console.log(`Archaeoastronomy: standstills within ${worst[0].toFixed(2)}″ of DE441 within 4000 years of 2000, ${worst[1].toFixed(2)}″ beyond`);

// In the calculator (sky.js)
{
  const window = {};
  new Function('window', fs.readFileSync(new URL('../js/data.js', import.meta.url), 'utf8'))(window);
  const { createCalculator } = await import('../js/defs.js');
  const { calc } = createCalculator({ constants: window.IMKS_DATA.constants });
  const run = (src) => {
    const r = calc.run(src);
    assert.equal(r.kind, 'value', `${src}: ${r.message}`);
    return r.q;
  };
  const degrees = (q) => q.x.n * 180 / Math.PI;
  const stonehenge = '(51.1789, -1.8262) deg';
  const s = run(`standstill(2024.01.01, ${stonehenge})`);
  assert.deepEqual(s.rows.slice(0, 5), ["Major standstill (the Moon's node at 0°)", 'Moon farthest north', 'declination north', 'Moon farthest south', 'declination south']);
  assert.equal(s.rows.length, 9);
  assert.ok(Math.abs(degrees(s[0][2]) - 28.7167) < 1e-3 && s[0][2].x.std * 180 / Math.PI * 3600 < 3, 'major standstill of 2025, north');
  // far in the past, the declinations stay precise (ΔT moves the times)
  const old = run('standstill(-2500.01.01)');
  assert.ok(old[0][2].x.std * 180 / Math.PI * 3600 < 15, 'the declination of -2498, not blurred by ΔT');
  assert.ok(degrees(run(`standstill(2024.01.01)."declination south"`)) < -28.7);
  // the azimuths of a declination and back
  const [rise, set] = run(`decaz(28.7 deg, ${stonehenge}, 0.5 deg)`);
  assert.ok(Math.abs(degrees(rise) + degrees(set) - 360) < 1e-6, 'symmetric about the meridian');
  assert.ok(Math.abs(degrees(run(`horizondec((0.5 deg, ${degrees(rise)} deg), ${stonehenge})`)) - 28.7) < 1e-6, 'horizondec inverts decaz');
  const [mr] = run(`decaz(28.7 deg, ${stonehenge}, 0, "Moon")`);
  assert.ok(degrees(mr) > degrees(rise) - 0.5 && Math.abs(degrees(run(`horizondec((0, ${degrees(mr)}) deg, ${stonehenge}, "Moon")`)) - 28.7) < 1e-6, 'with the Moon\'s parallax');
  assert.match(calc.run('decaz(40 deg, (64, 0) deg)').message, /stays above/);
  assert.match(calc.run('horizondec((0, 50) deg, (45, 9) deg, "Mars")').message, /"Moon"/);
  // the azimuth of the next sunrise, as horizonEvent, with its uncertainty
  const t = Date.UTC(2027, 5, 21) / 1000, az = run(`riseaz("Sun", 2027.06.21 00:00 Z, ${stonehenge})`);
  assert.ok(Math.abs(degrees(az) - horizonEvent('sun', t, [51.1789, -1.8262, 0], true).az) < 1e-9);
  assert.ok(az.x.std * 180 / Math.PI > 0.1 && az.x.std * 180 / Math.PI < 0.5, 'the refraction moves the azimuth');
  assert.ok(degrees(run(`setaz("Sun", 2027.06.21 00:00 Z, ${stonehenge}, 2 deg)`)) < degrees(run(`setaz("Sun", 2027.06.21 00:00 Z, ${stonehenge})`)), 'a higher horizon: an earlier, more southern sunset');
  // a star in antiquity: its azimuth is not blurred by ΔT
  assert.ok(run('riseaz("Sirius", -2500.07.01, (30, 31) deg)').x.std * 180 / Math.PI < 0.2);
}
console.log('Archaeoastronomy calculator functions checked');

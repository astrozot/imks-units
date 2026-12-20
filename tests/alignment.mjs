// The alignment search (js/alignment.js): node tests/alignment.mjs.
// The Moon's limits (ε ± 5.29°) against the standstills of JPL DE441; the
// Sun's solstices against its risings; the stars' spans of years against a
// brute-force scan of their declinations; and the calculator's alignment().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { alignmentSearch, alignmentStars, directionDeclination, obliquity, sunDays } from '../js/alignment.js';
import { horizonEvent, horizonDeclination } from '../js/archaeo.js';
import { equatorial, season } from '../js/astro.js';
import { heliacalConditions, visibleAltitude } from '../js/heliacal.js';

const yearOf = (y) => { const d = new Date(0); d.setUTCFullYear(y, 6, 1); return d.getTime() / 1000; };
const stonehenge = [51.1789, -1.8262, 100];

// The Moon's limits: ε ± 5.29° within 0.05° of the extremes of DE441, from
// -12000 to 16000
{
  const { windows } = JSON.parse(fs.readFileSync(new URL('fixtures/standstills-de441.json', import.meta.url)));
  let worst = 0;
  for (const w of windows) {
    const major = w.kind === 'major';
    const north = w.north.reduce((m, e) => (major === (e[1] > m[1]) ? e : m))[1];
    const south = w.south.reduce((m, e) => (major === (e[1] < m[1]) ? e : m))[1];
    const limit = obliquity(w.year) + (major ? 5.29 : -5.29);
    worst = Math.max(worst, Math.abs(north - limit), Math.abs(-south - limit));
  }
  assert.ok(worst < 0.05, `the Moon's limits within ${worst.toFixed(3)}° of DE441`);
  console.log(`Alignments: the Moon's limits within ${worst.toFixed(3)}° of DE441's standstills`);
}

// The Sun: the solstice sunrise and sunset of -2500 at Stonehenge (the
// first gleam, over a level horizon) match a solstice in that year
for (const [k, rising, words] of [[1, true, 'June solstice sunrise'], [3, false, 'December solstice sunset']]) {
  const t = season(-2500, k), e = horizonEvent('sun', t - (rising ? 43200 : 0), stonehenge, rising);
  const r = alignmentSearch(e.az, 0, stonehenge, { from: -2600, to: -2400 });
  const m = r.matches.find((x) => x.what === words);
  assert.ok(m && m.from <= -2500 && m.to >= -2500, `${words} of -2500: ${JSON.stringify(r.matches.slice(0, 2))}`);
  assert.equal(r.rising, rising);
}
// the equinoxes, the cross-quarter days and the days from a solstice
assert.equal(sunDays(0, 23.44).text, 'at the equinoxes');
assert.ok(sunDays(Math.asin(Math.sin(23.44 * Math.PI / 180) * Math.SQRT1_2) * 180 / Math.PI, 23.44).cross, 'the cross-quarter days');
assert.equal(sunDays(20, 23.44).text, 'about 31 days before and after the June solstice');
assert.equal(sunDays(-10, 23.44).text, 'about 26 days before the March equinox and 26 after the September one');
assert.equal(sunDays(30, 23.44), null);
{
  const r = alignmentSearch(90, 0, [41.9, 12.5, 20]);
  assert.ok(r.matches.some((m) => m.what === 'sunrise at the equinoxes'), 'due east: the equinoxes');
  assert.ok(Math.abs(r.dec) < 1, 'due east: near the equator');
}

// The direction's declination: as horizonDeclination, its uncertainty from
// the azimuth's, the altitude's and the refraction's
{
  const d = directionDeclination(50, 0.6, 51.18, { height: 100 });
  assert.ok(Math.abs(d.dec - horizonDeclination(50, 0.6, 51.18, { height: 100 })) < 1e-12);
  assert.ok(d.sigma > 0.1 && d.sigma < 0.3, `σ ${d.sigma}`);
  assert.ok(directionDeclination(50, 0.6, 51.18, { sigmaAz: 1 }).sigma > 3 * d.sigma, 'a looser azimuth, a wider window');
}

// The stars: each span against a scan of the star's declination every 5
// years; every year within the window is in a span, every span within it
// (where they cross the horizon: one window for all)
for (const [az, alt] of [[49.9, 0.6], [229.9, 0.6], [120, 0], [300, 0.5], [160, 2]]) {
  const r = alignmentSearch(az, alt, stonehenge, { seen: false });
  const half = 2 * r.sigma;
  const stars = r.matches.filter((m) => m.mag !== undefined);
  for (const star of alignmentStars(2)) {
    const dec = (y) => equatorial(star, yearOf(y)).dec;
    const spans = stars.filter((m) => m.body === star.name);
    for (const s of spans) {
      assert.ok(Math.abs(dec(s.best) - r.dec) <= half + 1e-9, `${star.name} at ${az}°: best year ${s.best} within the window`);
      assert.ok(Math.abs(s.offset - (dec(s.best) - r.dec)) < 1e-9);
      if (s.from > -3000) assert.ok(Math.abs(dec(s.from - 1) - r.dec) > half, `${star.name} at ${az}°: outside before ${s.from}`);
      if (s.to < 2000) assert.ok(Math.abs(dec(s.to + 1) - r.dec) > half, `${star.name} at ${az}°: outside after ${s.to}`);
    }
    for (let y = -3000; y <= 2000; y += 5) {
      if (Math.abs(dec(y) - r.dec) <= half) assert.ok(spans.some((s) => s.from <= y && y <= s.to), `${star.name} at ${az}°: ${y} missed`);
    }
  }
  // the Sun first, then the Moon, then the stars
  const order = r.matches.map((m) => (m.body === 'Sun' ? 0 : m.body === 'Moon' ? 1 : 2));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
}
// The extinction angle: where a star is first seen on a clear, dark night,
// about 2.5° up for the first magnitude at sea level (Schaefer; Ruggles,
// Astronomy in Prehistoric Britain and Ireland); higher in humid air and
// for fainter stars, lower from a mountain
{
  const sea = heliacalConditions({ height: 0 });
  const at = (mag, c = sea) => visibleAltitude(mag, 51, c);
  assert.ok(at(-1.5) > 1 && at(-1.5) < 2, `Sirius: ${at(-1.5)}`);
  assert.ok(at(1) > 2 && at(1) < 3, `first magnitude: ${at(1)}`);
  assert.ok(at(2) > at(1) && at(1) > at(0) && at(5) > 2 * at(2), 'fainter, higher');
  assert.ok(at(1, heliacalConditions({ height: 0, humidity: 80 })) > at(1) + 1, 'humid air');
  assert.ok(at(1, heliacalConditions({ height: 1000 })) < at(1) - 0.5, 'from a height');
  assert.equal(at(1, heliacalConditions({ height: 3000 })), -Infinity, 'from a mountain, at the horizon itself');
}
// Seen: each star's azimuth where first seen rising (last seen setting) in
// its best year, at the altitude given, is the direction's; it rose over
// the skyline farther from it
for (const [az, alt] of [[49.9, 0.6], [229.9, 0.6], [120, 0], [300, 0.5]]) {
  const r = alignmentSearch(az, alt, stonehenge);
  for (const m of r.matches.filter((x) => x.mag !== undefined)) {
    const star = alignmentStars(2).find((s) => s.name === m.body);
    assert.ok(m.alt >= alt, `${m.body}: seen above the horizon`);
    assert.match(m.what, r.rising ? /first seen \d\.\d° high\)$/ : /last seen \d\.\d° high\)$/);
    const seen = horizonEvent(star, yearOf(Math.round(m.best)), stonehenge, r.rising, { horizon: m.alt, limb: 'center', span: 2 * 86400 });
    const off = Math.abs(((seen.az - az + 540) % 360) - 180);
    // near the window's middle, the direction itself; at its edge, within it
    assert.ok(off < (Math.abs(m.offset) < 0.05 ? 0.1 : 2.5), `${m.body} at ${az}°, ${Math.round(m.best)}: seen at ${seen.az.toFixed(2)}°`);
    assert.ok(Math.abs(m.decl - equatorial(star, yearOf(Math.round(m.best))).dec) < 1e-9);
  }
}
{
  const seen = alignmentSearch(49.9, 0.6, stonehenge).matches.find((m) => m.body === 'Arcturus');
  const geometric = alignmentSearch(49.9, 0.6, stonehenge, { seen: false }).matches.find((m) => m.body === 'Arcturus');
  assert.ok(seen.best < geometric.best - 100, `Arcturus seen there earlier: ${seen.best} against ${geometric.best}`);
  assert.equal(geometric.what, 'Arcturus rises (magnitude −0.1)');
}
// companions go with their primaries; the pulsars are not stars here
{
  const names = alignmentStars(6).map((s) => s.name);
  assert.ok(names.includes('Rigil Kentaurus') && !names.includes('Toliman'));
  assert.ok(!names.includes('Geminga') && !names.includes('Lich'));
  assert.ok(alignmentStars(2).length >= 40);
}
// Stonehenge's axis: the solstices, and a few stars
{
  const r = alignmentSearch(49.9, 0.6, stonehenge);
  assert.equal(r.matches[0].what, 'June solstice sunrise');
  const s = alignmentSearch(229.9, 0.6, stonehenge);
  assert.equal(s.matches[0].what, 'December solstice sunset');
  assert.ok(s.matches.some((m) => m.what.startsWith('Rigel sets')));
}
// the Moon at its major limit: Callanish's southern moonset (about 28.6°
// south in -2000)
{
  const place = [58.1975, -6.745, 20];
  const dec = -(obliquity(-2000) + 5.29);
  // the azimuth where the Moon's center at that declination sets there
  let a = 180, b = 270;
  const f = (x) => horizonDeclination(x, 0, place[0], { height: 20, parallax: 0.951 });
  for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (f(m) < dec) a = m; else b = m; }
  const r = alignmentSearch(a, 0, place, { from: -2500, to: -1500 });
  assert.ok(r.matches.some((m) => m.what === 'Moonset at the southern limit of a major standstill' && m.from <= -2000 && m.to >= -2000), JSON.stringify(r.matches.slice(0, 3)));
}

// The skyline's declinations: over a hilly skyline, each crossing of a line
// of reference where declinationEvent puts that declination's rising or
// setting over the skyline's altitude there; the Moon's lines with its
// parallax
{
  const { skylineDeclinations, referenceLines, skylineCrossings } = await import('../js/alignment.js');
  const { declinationEvent } = await import('../js/archaeo.js');
  const skyline = (az) => 1.5 + 1.2 * Math.sin(az * Math.PI / 30) + 0.6 * Math.cos(az * Math.PI / 7);
  const lat = 51.1789, s = skylineDeclinations(skyline, lat, 100, 0.2);
  assert.equal(s.az.length, 1800);
  const lines = referenceLines(-2500);
  assert.equal(lines.length, 9);
  assert.ok(Math.abs(lines[0].dec - obliquity(-2500)) < 1e-12 && Math.abs(lines[5].dec - obliquity(-2500) - 5.29) < 1e-12);
  let checked = 0;
  for (const l of lines) {
    for (const c of skylineCrossings(s, l)) {
      assert.ok(Math.abs(c.alt - skyline(c.az)) < 0.05, `${l.name}: the skyline's altitude at ${c.az}`);
      const e = declinationEvent(l.dec, lat, c.rising, { horizon: skyline(c.az), height: 100, parallax: l.moon ? 0.951 : 0 });
      assert.ok(Math.abs(e.az - c.az) < 0.05, `${l.name}: ${c.az.toFixed(3)}° against ${e.az.toFixed(3)}°`);
      checked++;
    }
  }
  assert.ok(checked >= 18, `${checked} crossings`);
  const { skylineChart, skylineChartAzimuth, skylineCSV, SKYLINE_CHART } = await import('../js/skylinechart.js');
  const east = skylineChart(s, lines, { marker: 49.9 }), west = skylineChart(s, lines, { west: true, marker: 49.9 });
  assert.match(east, /^<svg class="coelum-skyline-chart" viewBox="0 0 440 220" data-az0="0"/);
  assert.equal((east.match(/class="marker"/g) || []).length, 1);
  assert.equal((west.match(/class="marker"/g) || []).length, 0, 'the marker on its half only');
  assert.equal((east.match(/class="sun"/g) || []).length, 5, 'five lines of the Sun');
  assert.equal((east.match(/class="label sun"/g) || []).length, 5, 'labelled');
  assert.equal((east.match(/class="moon"/g) || []).length, 4, 'four of the Moon');
  assert.equal((east.match(/class="label moon"/g) || []).length, 4, 'labelled');
  assert.equal(skylineChartAzimuth(180, SKYLINE_CHART.left), 180);
  assert.equal(skylineChartAzimuth(180, SKYLINE_CHART.width - SKYLINE_CHART.right), 360);
  assert.equal(skylineChartAzimuth(0, 2), null);
  const csv = skylineCSV(s).trim().split('\n');
  assert.equal(csv.length, 1801);
  assert.equal(csv[0], 'azimuth (deg),skyline altitude (deg),declination (deg),Moon declination (deg)');
}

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
  const place = '(51.1789 deg, -1.8262 deg, 100 m)';
  const v = run(`alignment(49.9 deg, ${place}, 0.6 deg)`);
  assert.deepEqual(v.heads, ['from', 'to', 'best', 'declination']);
  assert.equal(v.rows[0], 'direction (rising)');
  assert.equal(v.rows[1], 'June solstice sunrise');
  assert.ok(Math.abs(degrees(v[3][0]) - 23.94) < 0.02 && v[3][0].x.std > 0);
  const arcturus = run(`alignment(49.9 deg, ${place}, 0.6 deg)."Arcturus rises"`);
  assert.ok(arcturus[0].x.n > 700 && arcturus[1].x.n < 1100, 'Arcturus in the early Middle Ages');
  // an uncertain azimuth widens the window: more stars
  const loose = run(`alignment((49.9 ± 1) deg, ${place}, 0.6 deg)`);
  assert.ok(loose.rows.length > v.rows.length);
  const narrow = run(`alignment(229.9 deg, ${place}, 0.6 deg, -2600, -2400)`);
  assert.equal(narrow[0][0].x.n, -2600);
  assert.ok(narrow.rows.includes('December solstice sunset'));
  assert.match(calc.run(`alignment(49.9 deg, ${place}, 0, 2000, 1000)`).message, /years/);
  assert.match(calc.run(`alignment(49.9 deg, ${place}, 0, -20000)`).message, /years/);
  assert.match(calc.run(`alignment("east", ${place})`).message, /alignment\(azimuth/);
  assert.match(calc.run(`alignment(49.9 deg, ${place}, 0, -3000, 2000, "x")`).message, /"geometric"/);
  const geometric = run(`alignment(49.9 deg, ${place}, 0.6 deg, -3000, 2000, "geometric")."Arcturus rises"`);
  assert.ok(geometric[2].x.n > arcturus[2].x.n + 100, 'geometric: later');
  assert.ok(Math.abs(degrees(arcturus[3]) - degrees(v[3][0])) > 0.5, 'the declination of where Arcturus is first seen');
}
console.log('Alignment checks passed');

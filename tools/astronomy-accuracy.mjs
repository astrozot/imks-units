// Build the reproducible error budget and compact offline reference fixture:
// node tools/astronomy-accuracy.mjs <Horizons-cache>
// Requires tools/moons.mjs --audit and tools/stellarium-check.py first.
// Without the Stellarium files in the cache, the Stellarium comparisons
// (and, without the lunar directory, the Moon's) already in the report and
// the fixture are kept.
import fs from 'node:fs';
import { MOONS } from '../js/moons.js';
import { moonSeriesPosition } from '../js/moonposition.js';
import { frame, SYSTEMS, startOf, endOf } from './moons.mjs';
import { MOON_SPANS } from '../js/moons.js';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node tools/astronomy-accuracy.mjs <Horizons-cache>');
const read = (name) => JSON.parse(fs.readFileSync(`${dir}/${name}`, 'utf8'));
const has = (name) => fs.existsSync(`${dir}/${name}`);
const systems = read('systems.json');
const previousReport = JSON.parse(fs.readFileSync(new URL('../data/astronomy-accuracy.json', import.meta.url), 'utf8'));
const previousFixture = JSON.parse(fs.readFileSync(new URL('../tests/fixtures/astronomy-positions.json', import.meta.url), 'utf8'));
const stellarium = has('stellarium-comparison.json') ? read('stellarium-comparison.json') : { commit: previousFixture.stellariumCommit, ...previousReport.stellarium };
const stellariumPositions = has('stellarium-positions.json') ? read('stellarium-positions.json') : null;
const year = (jd) => Math.round(2000 + (jd - 2451545) / 365.25);
const fixture = { source: 'JPL Horizons geometric ICRF vectors, planet-centered, km, TT Julian days; independent of fitting data', moons: {} };
const report = { interval: [Math.min(...Object.values(MOON_SPANS).map((s) => year(s[0]))), Math.max(...Object.values(MOON_SPANS).map((s) => year(s[1])))], spans: Object.fromEntries(Object.entries(MOON_SPANS).map(([planet, s]) => [planet, s.map(year)])), samplesPerMoon: 'about 1000 per 200 years of span (5000 for 1600–2600), with both endpoints', method: 'Independent stratified audit plus endpoints; eight coverage bins per span. Maxima are sampled, not guaranteed bounds. Working allowances include a 25% margin over training/validation/audit maxima.', moons: {}, stellarium };
const icrf = (model, axes, jd) => {
  const p = moonSeriesPosition(model, jd - 2451545);
  return [0, 1, 2].map((k) => p.reduce((sum, x, j) => sum + x * axes[j][k], 0));
};
for (const [planet, sys] of Object.entries(systems)) {
  const axes = frame(sys.pole);
  for (const [name, [id]] of Object.entries(sys.moons)) {
    const rows = read(`${id}-audit-v4.json`), model = MOONS[planet].moons[name], J0 = startOf(SYSTEMS[planet]), J1 = endOf(SYSTEMS[planet]);
    const errors = rows.map(([jd, ...r]) => Math.hypot(...icrf(model, axes, jd).map((x, k) => x - r[k])));
    const indices = new Set([0, rows.length - 1]);
    const bins = [];
    for (let k = 0; k < 8; k++) {
      const within = rows.map((r, i) => [r, i]).filter(([r]) => Math.min(7, Math.floor(8 * (r[0] - J0) / (J1 - J0))) === k).map(([, i]) => i);
      const worst = within.reduce((a, b) => errors[a] > errors[b] ? a : b);
      indices.add(worst);
      bins.push(errors[worst]);
    }
    report.moons[name] = { planet, span: [rows[0][0], rows.at(-1)[0]], maxKm: Math.max(...errors), rmsKm: Math.sqrt(errors.reduce((s, x) => s + x * x, 0) / rows.length), allowanceKm: model[2], binsKm: bins };
    const selected = [...indices].sort((a, b) => a - b).map((i) => rows[i]);
    fixture.moons[name] = { planet, rows: selected };
    if (!stellariumPositions && previousFixture.moons[name]?.stellarium) fixture.moons[name].stellarium = previousFixture.moons[name].stellarium;
    else if (stellariumPositions?.[name]) {
      const tests = read(`${id}-test-v2.json`);
      fixture.moons[name].stellarium = Array.from({ length: 9 }, (_, i) => {
        const index = Math.round((tests.length - 1) * i / 8);
        return { horizons: tests[index], stellarium: stellariumPositions[name][index] };
      });
    }
  }
}
fixture.stellariumCommit = stellarium.commit;
fixture.stellariumMain = has('stellarium-main-positions.json') ? read('stellarium-main-positions.json') : previousFixture.stellariumMain;
report.stellarium = has('stellarium-comparison.json') ? report.stellarium : previousReport.stellarium;
if (!process.argv[3]) { fixture.moon = previousFixture.moon; report.moon = previousReport.moon; }
if (process.argv[3]) {
  const lunar = process.argv[3], load = (file) => JSON.parse(fs.readFileSync(`${lunar}/${file}`, 'utf8'));
  const audit = load('moon-audit.json'), fit = load('moon-refined-validation.json'), rows = load('moon-audit-v1.json');
  const selected = new Set([0, rows.length - 1]);
  for (let c = 0; c < 8; c++) {
    const indices = audit.errors.map((e, i) => [e, i]).filter(([e]) => Math.min(7, Math.floor((e.jd - 2305447.5) / (2597641.5 - 2305447.5) * 8)) === c).map(([, i]) => i);
    selected.add(indices.reduce((a, b) => audit.errors[a].arcsec > audit.errors[b].arcsec ? a : b));
    selected.add(indices.reduce((a, b) => audit.errors[a].distanceKm > audit.errors[b].distanceKm ? a : b));
  }
  fixture.moon = { source: 'JPL Horizons geocentric geometric ICRF vectors, km, TT Julian days', rows: [...selected].sort((a, b) => a - b).map((i) => rows[i]) };
  report.moon = { interval: [1600, 2400], samples: audit.samples, before: fit.beforeAudit,
    maxArcsec: audit.maxArcsec, rmsArcsec: audit.rmsArcsec, maxDistanceKm: audit.maxDistanceKm, validation: fit.validation,
    limitations: 'Sampled ephemeris errors; apparent-position reduction, Earth rotation, lunar limb terrain and adopted radii also affect contacts. Training begins in 1601; audit explicitly includes 1600 and 2400.' };
}
fs.writeFileSync(new URL('../data/astronomy-accuracy.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
fs.writeFileSync(new URL('../tests/fixtures/astronomy-positions.json', import.meta.url), JSON.stringify(fixture) + '\n');
console.log('Wrote independent error budget and regression references for all 20 moons, plus Stellarium main-body comparisons');

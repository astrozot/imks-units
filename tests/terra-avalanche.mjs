// Avalanche terrain along a route (terra/avalanche.js) with a synthetic
// terrain model and bulletin: bulletin parsing and selection by time,
// danger by elevation and half day, core zones, the steepness limits, slopes
// on and above the route (alpha angle, ridges), wet snow and the score.
// Run with: node tests/terra-avalanche.mjs
import assert from 'node:assert/strict';
import { parseBulletins, byRegion, bulletinAt, dangerAt, problemsAt, classify, limits, warming, snowFree, regionAt, DemGrid, woodMask, slopesAt, assess, prune, stretches, avalancheScore, describe, aspectName } from '../terra/avalanche.js';
import { layer } from './terra-fixtures.mjs';

// --- Bulletins
const day = new Date(); day.setHours(0, 0, 0, 0);
const iso = ms => new Date(ms).toISOString();
const caaml = (from, to, ratings, problems, id = 'b1') => ({ bulletins: [{ bulletinID: id, publicationTime: iso(from - 3600e3), validTime: { startTime: iso(from), endTime: iso(to) },
  regions: [{ regionID: 'XX-01', name: 'Test range' }], dangerRatings: ratings, avalancheProblems: problems, source: { provider: { name: 'Test service', website: 'https://example.org' } } }] });
const json = caaml(+day, +day + 864e5,
  [{ mainValue: 'moderate', elevation: { upperBound: 'treeline' }, validTimePeriod: 'all_day' }, { mainValue: 'considerable', elevation: { lowerBound: 'treeline' }, validTimePeriod: 'all_day' }, { mainValue: 'no_snow', elevation: { upperBound: '800' } }],
  [{ problemType: 'wind_slab', aspects: ['N', 'NE', 'E'], elevation: { lowerBound: '2200' }, validTimePeriod: 'all_day' }, { problemType: 'wet_snow', aspects: ['S', 'SE', 'SW'], elevation: { upperBound: '2400' }, validTimePeriod: 'later' }, { problemType: 'favourable_situation', aspects: ['N'] }]);
const [b] = parseBulletins(json, 'XX');
assert.equal(b.ratings.length, 2, 'no_snow is dropped');
assert.equal(b.problems.length, 2, 'favourable_situation is not a problem');
assert.deepEqual(b.bare, [{ lower: null, upper: 800, period: 'all_day' }], 'no_snow is kept as a bare band');
// Snow-free: in the bare band, or below the snow line less its width (higher on south faces).
const noon = +day + 12 * 3600e3, line = { line: 1500, width: 200, south: 250 };
assert.ok(snowFree({ ele: 500, aspect: 0 }, b, noon), 'in the no-snow band');
assert.ok(!snowFree({ ele: 900, aspect: 0 }, b, noon), 'above it, no snow line: snowy');
assert.ok(snowFree({ ele: 1250, aspect: 0 }, b, noon, line), 'north face below the line');
assert.ok(!snowFree({ ele: 1350, aspect: 0 }, b, noon, line), 'north face within the transition');
assert.ok(snowFree({ ele: 1500, aspect: 180 }, b, noon, line), 'south face: the line is higher');
assert.equal(dangerAt(b, 1500, +day + 10 * 3600e3), 2);
assert.equal(dangerAt(b, 2500, +day + 10 * 3600e3), 3);
assert.equal(aspectName(44), 'NE'); assert.equal(aspectName(350), 'N');
const morning = +day + 9 * 3600e3, afternoon = +day + 14 * 3600e3;
assert.deepEqual(problemsAt(b, { aspect: 45, ele: 2500 }, morning).map(p => p.type), ['wind_slab']);
assert.deepEqual(problemsAt(b, { aspect: 45, ele: 2000 }, morning), [], 'below the wind slabs');
assert.deepEqual(problemsAt(b, { aspect: 180, ele: 2000 }, morning), [], 'wet snow only in the afternoon');
assert.deepEqual(problemsAt(b, { aspect: 180, ele: 2000 }, afternoon).map(p => p.type), ['wet_snow']);
assert.deepEqual(problemsAt(b, { aspect: 180, ele: 2000 }, afternoon, false), [], 'not warming: no wet snow');

// Selection by time: valid, else the newest before (assumed unchanged).
const later = parseBulletins(caaml(+day + 864e5, +day + 2 * 864e5, [{ mainValue: 'high' }], [], 'b2'), 'XX');
const regions = byRegion([b, ...later]);
assert.equal(bulletinAt(regions.get('XX-01'), morning).bulletin.id, 'b1');
assert.equal(bulletinAt(regions.get('XX-01'), morning + 864e5).bulletin.id, 'b2');
const far = bulletinAt(regions.get('XX-01'), morning + 4 * 864e5);
assert.equal(far.bulletin.id, 'b2'); assert.equal(far.assumed, true);

// Limits and classes: considerable in the core zone → red from 35°, orange from 30°;
// outside it (one level lower) → red from 40°.
assert.deepEqual(limits(3), { orange: 30, red: 35 });
assert.deepEqual(limits(2), { orange: 35, red: 40 });
assert.equal(limits(1).red, Infinity);
assert.equal(classify({ slope: 36, aspect: 45, ele: 2500, alpha: null }, b, morning).cls, 2);
assert.equal(classify({ slope: 32, aspect: 45, ele: 2500, alpha: null }, b, morning).cls, 1);
assert.equal(classify({ slope: 36, aspect: 270, ele: 2500, alpha: null }, b, morning).cls, 1, 'outside the core zone');
assert.equal(classify({ slope: 28, aspect: 270, ele: 2500, alpha: null }, b, morning), null);
// Above the route: full class when medium avalanches reach (alpha ≥ 28°),
// one less down to 24° at considerable, none below.
assert.equal(classify({ slope: 38, aspect: 45, ele: 2500, alpha: 30 }, b, morning).cls, 2);
assert.equal(classify({ slope: 38, aspect: 45, ele: 2500, alpha: 26 }, b, morning).cls, 1);
assert.equal(classify({ slope: 38, aspect: 45, ele: 2500, alpha: 22 }, b, morning), null);
// How far up: near the track to moderate (care at most), the whole slope at
// considerable (care beyond), everything from high.
const rated = (level, type = 'wind_slab') => parseBulletins(caaml(+day, +day + 864e5, [{ mainValue: level }], [{ problemType: type, aspects: ['NE'], validTimePeriod: 'all_day' }]), 'XX')[0];
const above = (level, dist, type, slope = 42) => classify({ slope, aspect: 45, ele: 2500, alpha: 30, dist }, rated(level, type), morning)?.cls ?? 0;
assert.deepEqual([99, 101, 900].map(d => above('moderate', d)), [1, 0, 0], 'moderate: the vicinity of the track');
assert.deepEqual([99, 299, 301, 900].map(d => above('considerable', d)), [2, 2, 1, 1], 'considerable: the entire slope');
assert.deepEqual([99, 900].map(d => above('high', d)), [2, 2], 'high: the runout zone too');
assert.equal(classify({ slope: 42, aspect: 45, ele: 2500, alpha: null, dist: 0 }, rated('moderate'), morning).cls, 2, 'the slope you are on is judged as ever');
// Wet and gliding snow release on their own: from any distance, care below considerable.
for (const type of ['wet_snow', 'gliding_snow']) {
  assert.deepEqual([99, 900].map(d => above('moderate', d, type)), [1, 1], type);
  assert.deepEqual([99, 900].map(d => above('considerable', d, type)), [2, 2], type);
}
assert.equal(classify({ slope: 42, aspect: 45, ele: 2500, alpha: 30, dist: 900 }, rated('moderate', 'wet_snow'), morning, { wet: false }), null, 'wet snow only while warming');
assert.equal(classify({ slope: 42, aspect: 225, ele: 2500, alpha: 30, dist: 900 }, rated('moderate', 'gliding_snow'), morning), null, 'not outside its core zone');
// Outside the core zone the steepness is judged one level lower, the distance is not.
assert.deepEqual([299, 301].map(d => classify({ slope: 42, aspect: 225, ele: 2500, alpha: 30, dist: d }, rated('considerable'), morning)?.cls ?? 0), [2, 1], 'the bulletin’s level sets the distance');

// Warming: a south slope in the noon sun; a north slope in the cold shade.
assert.equal(warming({ slope: 35, aspect: 180, ele: 2000 }, { alt: 25, az: 180 }, { temperature: -8, ele: 2000, cloud: 10 }), true);
assert.equal(warming({ slope: 35, aspect: 0, ele: 2000 }, { alt: 25, az: 180 }, { temperature: -8, ele: 2000, cloud: 10 }), false);
assert.equal(warming({ slope: 35, aspect: 0, ele: 2000 }, { alt: 25, az: 180 }, { temperature: 6, ele: 1500, cloud: 10 }), true, '6 °C at 1500 m: 2.75 °C at 2000 m');
assert.equal(warming({ slope: 35, aspect: 0, ele: 2000 }, { alt: 25, az: 180 }, { temperature: 4, ele: 1500, cloud: 10 }), false, '4 °C at 1500 m: 0.75 °C at 2000 m');

// --- Regions: point in an outline, else the nearest within ~2 km.
const areas = [{ key: 'XX', bbox: [10, 46, 11, 47], regions: [{ id: 'XX-01', bbox: [10, 46, 11, 47], rings: [[10, 46, 11, 46, 11, 47, 10, 47, 10, 46]] }] }];
assert.deepEqual(regionAt(areas, 46.5, 10.5), { key: 'XX', id: 'XX-01' });
assert.deepEqual(regionAt(areas, 46.5, 11.01), { key: 'XX', id: 'XX-01' }, 'just outside');
assert.equal(regionAt(areas, 46.5, 12), null);

// --- Terrain: a flat valley floor at 2000 m with a 40° slope rising to the
// north-east of the trail (so the slope faces south-west, towards it), and
// a separate 40° north-east-facing slope the trail climbs across.
const grid = new DemGrid(), n = 512, lat0 = 46.5, lon0 = 10.5;
const [gx0, gy0] = grid.project(lat0, lon0), tx = Math.floor(gx0 / n), ty = Math.floor(gy0 / n), mpp = grid.mpp(gy0);
const heights = new Float32Array(n * n), tan40 = Math.tan(40 * Math.PI / 180);
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
  const x = (tx * n + i - gx0) * mpp, y = (gy0 - (ty * n + j)) * mpp; // metres east, north of the trail
  // Face: rises north-eastwards beyond 150 m (distance along the NE axis).
  const ne = (x + y) / Math.SQRT2;
  heights[j * n + i] = 2000 + Math.max(0, Math.min(500, (ne - 150) * tan40));
}
grid.add(tx, ty, heights);
const at = (dx, dy) => grid.at(Math.round(gx0) + dx, Math.round(gy0) + dy);
const face = at(Math.round(300 / mpp), -Math.round(300 / mpp));
assert.ok(Math.abs(face.slope - 40) < 1.5, `face slope ${face.slope}`);
assert.ok(Math.abs(face.aspect - 225) < 3, `face aspect ${face.aspect} (faces SW, towards the trail)`);
const sample = { at: 0, t: 0, lat: lat0, lon: lon0, ele: 2000 };
const here = slopesAt(sample, grid);
assert.ok(here.slopes.some(s => s.alpha != null && s.slope > 38), 'the face above reaches the trail');
assert.ok(!here.slopes.some(s => s.alpha == null), 'the trail itself is flat');
// The face is SW-facing at 2000–2500 m: at considerable outside the core
// (wind slab is N–E), a 40° slope → red at L 2 … red from 40°.
here.region = 'XX-01';
const [graded] = assess([here], regions, morning);
assert.ok(graded.cls >= 1, `class ${graded.cls}`);
assert.match(describe({ cls: graded.cls, why: graded.why }), /below 4\d° SW slopes/);
// The same face with the snow line well above it: nothing to flag.
assert.equal(assess([here], regions, morning, { snow: () => ({ line: 3500, width: 200, south: 250 }) })[0].cls, 0, 'below the snow line');
assert.ok(assess([here], regions, morning, { snow: () => ({ line: 1200, width: 200, south: 250 }) })[0].cls >= 1, 'above the snow line');
// Far from the face (1.5 km to the south-west): nothing reaches.
const away = slopesAt({ at: 0, t: 0, lat: lat0 - .01, lon: lon0 - .012, ele: 2000 }, grid);
assert.ok(!away.slopes.some(s => s.slope > 38 && s.alpha >= 24), 'out of reach');

// --- Stretches and score.
const pts = [0, 1, 2, 3, 4, 5].map(i => ({ ...here, at: i * 40, t: i * 30 }));
pts[4] = { ...pts[4], slopes: [] };
const graded6 = assess(prune(pts, regions), regions, morning);
const found = stretches(graded6);
assert.equal(found.length, 1, 'a single unflagged point is bridged');
assert.equal(found[0].from, 0); assert.equal(found[0].to, 200);
assert.equal(avalancheScore(graded6), graded6.some(p => p.cls === 2) ? 4 : 1);
assert.equal(avalancheScore(assess(pts.map(p => ({ ...p, slopes: [] })), regions, morning)), 0);
// --- Forest: noted only where every slope that flags is in it.
const square = (a, b) => [[a, a], [b, a], [b, b], [a, b]], tile = (...items) => layer('landcover', items);
const mask = woodMask(tile([3, square(0, 2048), { class: 'wood' }], [3, square(3072, 4096), { class: 'grass' }]), 512);
assert.deepEqual([mask[0], mask[255 * 512 + 255], mask[256 * 512 + 256], mask[500 * 512 + 500]], [1, 1, 0, 0], 'woods only');
assert.equal(mask.reduce((a, v) => a + v, 0), 256 * 256);
assert.equal(woodMask(tile([3, square(-64, 4160), { class: 'wood' }]), 512).reduce((a, v) => a + v, 0), 512 * 512, 'the tile buffer is clipped');
const graded1 = () => assess([{ ...slopesAt(sample, grid), region: 'XX-01' }], regions, morning)[0];
assert.equal(graded1().forest, false, 'forest not known: no note');
grid.addWood(tx, ty, new Uint8Array(n * n).fill(1));
const inForest = graded1();
assert.equal(inForest.forest, true); assert.equal(inForest.cls, graded.cls, 'the class stays');
// A clearing on the face: some of the slopes that flag are in the open.
const half = new Uint8Array(n * n).fill(1);
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (tx * n + i - gx0 > gy0 - (ty * n + j)) half[j * n + i] = 0;
grid.addWood(tx, ty, half);
assert.equal(graded1().forest, false, 'partly open'); assert.equal(graded1().cls, graded.cls);
assert.equal(stretches([inForest, { ...inForest, at: 40 }])[0].forest, true);
assert.equal(stretches([inForest, { ...inForest, at: 40, forest: false }])[0].forest, false);
console.log('Terra avalanche terrain: bulletins, danger, core zones, limits, alpha angle, warming, regions, slopes, stretches, forest passed');

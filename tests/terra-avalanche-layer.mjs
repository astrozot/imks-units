// Terra's avalanche layer: region outlines as polygons, the danger split by
// elevation, the region in words, the times shown, and steep slopes
// classified on a synthetic slope.
import assert from 'node:assert/strict';
import { DemGrid } from '../terra/avalanche.js';
import { ringsToPolygons, dangerSplit, regionText, regionFeatures, avalancheSteps, tileTerrain, slopePixels, slopeDem } from '../terra/avalanche-layer.js';

// Even-odd rings: an outline with a hole, and a second outline; windings made opposite.
const square = (w, s, e, n) => [w, s, e, s, e, n, w, n, w, s];
const polygons = ringsToPolygons([square(0, 0, 10, 10), square(4, 4, 6, 6), square(20, 0, 22, 2)]);
assert.equal(polygons.length, 2);
assert.deepEqual(polygons.map(p => p.length), [2, 1], 'the hole belongs to the first outline');
const signed = ring => ring.reduce((a, [x, y], i) => { const [x2, y2] = ring[(i + 1) % ring.length]; return a + (x2 - x) * (y2 + y); }, 0);
assert.ok(Math.sign(signed(polygons[0][0])) !== Math.sign(signed(polygons[0][1])), 'outline and hole wind opposite ways');
assert.equal(Math.sign(signed(polygons[0][0])), Math.sign(signed(polygons[1][0])), 'outlines wind the same way');

// A bulletin: considerable above 2,000 m, moderate below; wind slab on north slopes above 2,200 m.
const day = Date.UTC(2026, 11, 19, 16), from = day - 8 * 3600e3, to = day + 16 * 3600e3;
const bulletin = (extra = {}) => ({ id: 'b1', regions: ['R-1'], names: { 'R-1': 'Test Alps' }, from, to, published: from,
  ratings: [{ level: 3, lower: 2000, upper: null, period: 'all_day', plus: false }, { level: 2, lower: null, upper: 2000, period: 'all_day', plus: false }],
  problems: [{ type: 'wind_slab', aspects: new Set(['N', 'NE', 'NW']), lower: 2200, upper: null, period: 'all_day' }], ...extra });
assert.deepEqual(dangerSplit(bulletin(), day), { high: 3, low: 2, limit: 2000, upper: true });
assert.deepEqual(dangerSplit(bulletin({ ratings: [{ level: 2, lower: null, upper: null, period: 'all_day', plus: true }] }), day), { high: 2.5, low: null, limit: null, upper: true });
assert.deepEqual(regionText({ bulletin: bulletin(), assumed: false }, 'R-1', day), { title: '3 considerable above 2,000 m, 2 below', detail: 'Test Alps: wind slab (N, NE, NW above 2,200 m)' });
assert.equal(regionText(null, 'R-1', day).title, 'No bulletin here');
const all = bulletin({ problems: [{ type: 'new_snow', aspects: new Set(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']), lower: null, upper: null, period: 'all_day' }] });
assert.equal(regionText({ bulletin: all, assumed: true }, 'R-1', day).detail, 'Test Alps: new snow (all aspects) (latest bulletin, assumed unchanged)');

// Features: one per region with a bulletin, labelled with both levels.
const areas = [{ key: 'T', bbox: [9, 46, 9.2, 46.2], regions: [{ id: 'R-1', bbox: [9, 46, 9.2, 46.2], rings: [square(9, 46, 9.2, 46.2)] }, { id: 'R-2', bbox: [9.2, 46, 9.4, 46.2], rings: [square(9.2, 46, 9.4, 46.2)] }] }];
const regions = new Map([['R-1', [bulletin()]]]);
const fc = regionFeatures(areas, regions, day);
assert.equal(fc.features.length, 1);
assert.deepEqual(fc.features[0].properties, { id: 'R-1', level: 3, label: '3 above 2,000 m\n2 below' });

// Times: now and, once it is out, tomorrow morning; afternoons only when a bulletin splits the day.
const tomorrow = bulletin({ id: 'b2', from: to, to: to + 864e5 });
const local = (days, hour) => { const d = new Date(day); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return +d; };
assert.deepEqual(avalancheSteps([bulletin(), tomorrow], day), [day, local(1, 9)].filter(t => t < to + 864e5));
assert.deepEqual(avalancheSteps([bulletin()], day), [day]);

// Slopes: a plane falling to the south at 37°, about 2,900 m in its middle, in region R-1.
const size = 64, x = Math.floor((9.1 + 180) / 360 * 4096), y = Math.floor((1 - Math.asinh(Math.tan(46.1 * Math.PI / 180)) / Math.PI) / 2 * 4096);
const grid = new DemGrid(12, size), mpp = grid.mpp((y + .5) * size), heights = new Float32Array(size * size);
for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) heights[j * size + i] = 5500 - j * mpp * Math.tan(37 * Math.PI / 180);
grid.add(x, y, heights);
const tileAreas = [{ key: 'T', bbox: [8, 45, 10, 47], regions: [{ id: 'R-1', bbox: [8, 45, 10, 47], rings: [square(8, 45, 10, 47)] }] }];
const terrain = tileTerrain(grid, x, y, tileAreas);
const mid = (terrain.n / 2) * terrain.n + terrain.n / 2;
assert.ok(Math.abs(terrain.slope[mid] - 37) < .5, `slope ${terrain.slope[mid]}`);
assert.ok(Math.abs(terrain.aspect[mid] - 180) < 1, `aspect ${terrain.aspect[mid]}`);
assert.ok(Number.isNaN(terrain.slope[0]), 'no neighbour tile: no slope at the edge');
const colourAt = (data, k) => Array.from(data.slice(k * 4, k * 4 + 4));
// South-facing and outside the wind slab's aspects: level 3 counts as 2 → 37° is care (orange).
assert.deepEqual(colourAt(slopePixels(terrain, new Map([['R-1', [bulletin()]]]), day), mid), [240, 140, 0, 150]);
// With the wind slab on south slopes too: level 3 → 37° is avoid (red).
const south = bulletin({ problems: [{ type: 'wind_slab', aspects: new Set(['S']), lower: 2200, upper: null, period: 'all_day' }] });
assert.deepEqual(colourAt(slopePixels(terrain, new Map([['R-1', [south]]]), day), mid), [212, 42, 30, 190]);
// Without a bulletin nothing is coloured.
assert.ok(slopePixels(terrain, new Map(), day).every(v => v === 0));
// From zoom 12 the z12 tiles, below it z11 with half the window in pixels (the same ~50 m).
assert.deepEqual(slopeDem(12.3), { zoom: 12, step: 2, r: 2 });
assert.deepEqual(slopeDem(10.6), { zoom: 11, step: 2, r: 1 });

console.log('Terra avalanche layer: region polygons, danger split, region in words, times and slope classes passed.');

// The map saved along a route: its tiles, what it covers, how much of a route
// is saved, and its outline.
import assert from 'node:assert/strict';
import { alongLines, tilesAlong, areaContains, areaBoxes, areaOutline, savedAlong, replaces } from '../terra/offline-route.js';
import { stripPlan, downloadPlan, areaBounds, MAX_BASE_TILES } from '../terra/download.js';
const line = Array.from({ length: 60 }, (_, i) => [10.8 + i * .004, 45.9 + .02 * Math.sin(i / 8)]), lines = [line.slice(0, 30), line.slice(29)];
const steps = [...alongLines([[[10, 46], [10.1, 46]]])]; assert.ok(steps.length > 50 && steps.length < 56); assert.deepEqual(steps[0], [10, 46]); assert.deepEqual(steps.at(-1), [10.1, 46]);
assert.equal([...alongLines([[[10, 46]]])].length, 1);

const plan = stripPlan(lines), keys = new Set(plan.base.map(t => t.key)), dem = new Set(plan.dem.map(t => t.key));
assert.equal(keys.size, plan.base.length, 'No tile twice'); assert.equal(dem.size, plan.dem.length); assert.equal(plan.total, keys.size + dem.size);
for (const t of [...plan.base, ...plan.dem]) assert.equal(t.key, `${t.z}/${t.x}/${t.y}`);
// Every tile's parents are there down to the overview, so the map shows at all zooms.
for (const t of plan.base) if (t.z) assert.ok(keys.has(`${t.z - 1}/${t.x >> 1}/${t.y >> 1}`), t.key);
for (const t of plan.dem) if (t.z > 8) assert.ok(dem.has(`${t.z - 1}/${t.x >> 1}/${t.y >> 1}`), t.key);
for (const key of tilesAlong(lines, 14, 1400)) assert.ok(keys.has(key)); for (const key of tilesAlong(lines, 12, 1400)) assert.ok(dem.has(key));
const square = downloadPlan(areaBounds([10.92, 45.9], 10)), z14 = list => list.filter(t => t.z === 14).length;
assert.ok(z14(plan.base) < 80 && z14(plan.base) < z14(square.base), `${z14(plan.base)} detailed tiles`);
assert.throws(() => stripPlan([[[-9, 38], [9, 45], [28, 60], [20, 70], [10, 60], [0, 45]]]), /too long/); assert.throws(() => stripPlan([[[NaN, 1]]])); assert.throws(() => stripPlan([]));
assert.ok(plan.base.length < MAX_BASE_TILES);

const area = (plan, extra = {}) => ({ id: String(Math.random()), type: 'tiles', name: 'R', bounds: plan.bounds, inventory: [...plan.base.map(t => ({ kind: 'base', key: t.key })), ...plan.dem.map(t => ({ kind: 'dem', key: t.key }))], ...extra });
const strip = area(plan, { strip: { legs: [] } });
assert.ok(line.every(([lon, lat]) => areaContains(strip, [lat, lon])));
const [w, s, e, n] = plan.bounds, corner = [n - .001, e - .001];
const inside = [[s, w], [n, w], [s, e], [n, e]].map(([lat, lon]) => areaContains(strip, [lat + (lat === s ? .001 : -.001), lon + (lon === w ? .001 : -.001)]));
assert.ok(inside.includes(false), 'The box around the route is not all saved'); assert.equal(areaContains(area(plan), corner), true, 'A square area is');
assert.equal(areaContains(strip, [50, 10]), false);
assert.equal(savedAlong([strip], lines), 1); assert.equal(savedAlong([], lines), 0);
const part = savedAlong([area(stripPlan([line.slice(0, 20)]), { strip: {} })], lines); assert.ok(part > .2 && part < .9, String(part));
assert.equal(savedAlong([area(stripPlan([line.slice(0, 30)]), { strip: {} }), area(stripPlan([line.slice(29)]), { strip: {} })], lines), 1, 'Two areas together');
assert.equal(savedAlong([area(plan, { inventory: strip.inventory.filter(t => t.kind === 'base') })], lines) < 1, true, 'Elevations count');
assert.equal(savedAlong([{ id: 'x', bounds: [10, 45, 12, 47] }], lines), 1, 'An imported archive');
// The outline closes: every corner has an even number of edges.
const corners = new Map(); for (const edge of areaOutline(strip).coordinates) for (const p of edge) { const k = p.map(v => v.toFixed(8)).join(); corners.set(k, (corners.get(k) || 0) + 1); }
assert.ok(corners.size > 8 && [...corners.values()].every(c => c % 2 === 0)); assert.equal(areaOutline(area(plan)).type, 'Polygon');
assert.equal(areaBoxes(strip).length, z14(plan.base)); assert.deepEqual(areaBoxes(area(plan)), [plan.bounds]);
const short = area(stripPlan([line.slice(0, 20)]), { strip: {} });
assert.equal(replaces(strip, short), true); assert.equal(replaces(short, strip), false); assert.equal(replaces(strip, strip), false); assert.equal(replaces(strip, { ...short, name: 'Other' }), false); assert.equal(replaces(strip, area(plan)), false);
console.log(`Offline routes: ${z14(plan.base)} detailed map tiles for ${Math.round(59 * .004 * 77)} km (a 20 km square: ${z14(square.base)}), coverage, outline passed.`);

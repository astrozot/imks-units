// Town lights (js/nightlights.js): lamps along streets, evenly spaced and
// once each across tile borders, only in built-up ground; beyond the
// streets' reach, from the built-up land cover, as many as its area gives.
import assert from 'node:assert/strict';
import { roadLamps, buildingWindows, buildingHeights, buildingOutlines, nightBuildings, nightLights, triangulate, townHorizon, streetLines, streetGrids, WALL_VALUES, windowShare, hourNear, litRoad, LAMP, LAMP_VALUES } from '../js/nightlights.js';
import { tileXY } from '../js/terrainmodel.js';

const place = [45.88, 10.84], z = 14, [fx, fy] = tileXY(...place, z), x = Math.floor(fx), y = Math.floor(fy);
assert(litRoad({ class: 'minor' }) && litRoad({ class: 'path', subclass: 'pedestrian' }));
assert(!litRoad({ class: 'path', subclass: 'footway' }) && !litRoad({ class: 'rail' }) && !litRoad({ class: 'primary', brunnel: 'tunnel' }), 'no lamps on trails, railways or in tunnels');

// A street right across the tile and into its margins, in one or two pieces.
const street = lines => { const out = []; roadLamps(out, { place, extent: 1e5 }, { z, x, y }, { extent: 4096, features: [{ props: { class: 'minor' }, rings: lines }] }); return out; };
const whole = street([[-64, 2000, 4160, 2000]]), bent = street([[-64, 2000, 1500, 2000, 1511, 2000, 4160, 2000]]);
const width = 40075017 * Math.cos(place[0] * Math.PI / 180) / 2 ** z;
assert(Math.abs(whole.length / 3 - width / 30) <= 1, `a lamp every 30 m inside the tile only (${whole.length / 3} on ${width.toFixed(0)} m)`);
assert.equal(bent.length, whole.length, 'spacing runs on through the bends');
const step = Math.hypot(whole[6] - whole[0], whole[7] - whole[1]);
assert(Math.abs(step - 60) < 1, `lamps of one side 60 m apart (${step})`);
const inner = []; roadLamps(inner, { place, inner: 300, extent: 600 }, { z, x, y }, { extent: 4096, features: [{ props: { class: 'minor' }, rings: [[0, 2000, 4096, 2000]] }] });
for (let k = 0; k < inner.length; k += 3) { const far = Math.max(Math.abs(inner[k]), Math.abs(inner[k + 1])); assert(far >= 300 && far < 600); }

// A plane rising to the east at 10 %, built-up in its northern half.
const mesh = (extent, size = 64, cover = 256) => {
  const heights = new Uint16Array(size * size), classes = new Uint8Array(cover * cover), s = extent * 2 / size;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) heights[j * size + i] = Math.round((((i + .5) * s - extent) * .1 + 1000) * 10);
  for (let j = cover / 2; j < cover; j++) classes.fill(5, j * cover, (j + 1) * cover);
  return { grid: { size, extent, heights, scale: .1, offset: -1000 }, cover: { size: cover, classes } };
};
const each = (lights, fn) => { for (let k = 0; k < lights.length; k += LAMP_VALUES) fn(...lights.subarray(k, k + LAMP_VALUES)); };
const surface = { meshes: [mesh(1000), mesh(4000)], lamps: { extent: 1000, points: Float32Array.from([200, 500, 120, 200, -500, 120, 2000, 500, 120]) } };
const lights = nightLights(surface), near = [], far = [];
each(lights, (...l) => l[5] === LAMP && (Math.max(Math.abs(l[0]), Math.abs(l[1])) < 1000 ? near : far).push(l));
assert.equal(near.length, 1, 'of the streets near, only the lamp in the town'); assert(Math.abs(near[0][2] - 28) < .5, 'eight metres above the ground');
for (const [e, n, h, , random] of far) { assert(n > -1); assert(Math.abs(h - 8 - e * .1) < 8); assert(random >= 0 && random < 1); }
const candela = far.reduce((s, l) => s + l[3], 0), expected = (8000 * 4000 - 2000 * 1000) / 2200 * 130;
assert(Math.abs(candela / expected - 1) < .1, `light in proportion to the built-up area (${(candela / expected).toFixed(2)})`);
assert.deepEqual(nightLights(surface), lights, 'the same every time');
assert(nightLights({ meshes: surface.meshes }).length > lights.length, 'a surface kept without streets is lit from its land cover');
assert.equal(nightLights({ meshes: [mesh(1000), { ...mesh(4000), cover: null }] }), null, 'none before the land cover');
// Rooms on a building of 40 × 40 m around a courtyard: on the walls, up to
// its height, facing out.
const unit = 4096 / width, B = 40 * unit, C = 10 * unit, X = 2000, rooms = [], origin = [];
buildingWindows(rooms, { place, extent: 1e5 }, { z, x, y }, { extent: 4096, features: Array.from({ length: 30 }, () => ({ props: { render_height: 20 }, rings: [[X, X, X + B, X, X + B, X + B, X, X + B], [X + C, X + C, X + C, X + 3 * C, X + 3 * C, X + 3 * C, X + 3 * C, X + C]] })) });
roadLamps(origin, { place, extent: 1e5 }, { z, x, y }, { extent: 4096, features: [{ props: { class: 'minor' }, rings: [[X + B / 2, X + B / 2, X + B / 2 + 20 * unit, X + B / 2]] }] });
const cx = origin[0] - 15, cy = origin[1] + 0; assert(rooms.length / 5 > 200);
for (let k = 0; k < rooms.length; k += 5) {
  const dx = rooms[k] - cx, dy = rooms[k + 1] - cy, out = dx * Math.sin(rooms[k + 3]) + dy * Math.cos(rooms[k + 3]), wall = Math.max(Math.abs(dx), Math.abs(dy));
  assert(rooms[k + 2] > 0 && rooms[k + 2] < 20.5); assert(wall > 15 ? out > 12 : out < -4, `facing out of the walls (${dx}, ${dy}: ${out})`);
}
// Bedtime: most rooms go dark between 22 and midnight.
assert(windowShare(21.9) > .5 && windowShare(24) < .1 && windowShare(3) < .05); for (let h = 22; h < 24; h += .1) assert(windowShare(h + .1) < windowShare(h));
assert(Math.abs(windowShare(23.999) - windowShare(0)) < .01, 'on through midnight');
assert(Math.abs(hourNear(new Date(Date.UTC(2026, 0, 1, 12)), 139.7 + (Math.abs(-new Date(2026, 0, 1).getTimezoneOffset() / 60 - 9.3) <= 3 ? 180 : 0)) % 12 - 9.31) < .02, 'far from the device’s zone: by the Sun');
// Water between the town and the eye mirrors the front rows, not those behind.
const lake = mesh(1000); lake.grid.heights.fill(9000); lake.water = { osm: { size: 100, coverage: Uint8Array.from({ length: 1e4 }, (_, k) => k < 7000 ? 255 : 0) } }; // water south of north = 400 m, at −100 m
const mirrored = []; each(nightLights({ meshes: [lake], lamps: { extent: 1000, points: Float32Array.from([0, 410, 120, 0, 700, 120]), windows: new Float32Array() } }), (...l) => mirrored.push(l));
assert(mirrored[0][6] === 1 && Math.abs(mirrored[0][7] + 100) < .2 && mirrored[1][6] < .15, 'mirrored from the shore');
// Buildings: known heights as they are, the others as around them.
const box = (cx, cy, w) => { const a = w * unit / 2; return [cx - a, cy - a, cx + a, cy - a, cx + a, cy + a, cx - a, cy + a]; };
const heights = features => buildingHeights({ extent: 4096, features }, width / 4096), of = (h, ...rings) => ({ props: { render_height: h }, rings });
const alone = heights([of(5, box(500, 500, 10)), of(5, box(3000, 3000, 5)), of(22, box(2000, 2000, 10))]);
assert(alone[0][0] >= 6 && alone[0][0] < 7.5 && alone[1][0] === 3 && alone[2][0] === 22, `apart: two floors, a shed one, a known height kept (${alone})`);
const dense = [], rows = known => Array.from({ length: 100 }, (_, k) => of(known && k % 3 ? 20 : 5, box(1000 + k % 10 * 24 * unit, 1000 + Math.floor(k / 10) * 24 * unit, 18)));
dense.push(heights(rows(false))[45][0], heights(rows(true))[45][0]);
assert(dense[0] > 9 && dense[0] <= 13 && dense[1] > 17 && dense[1] < 20, `a centre is higher, and follows its known heights (${dense})`);
const outlines = []; buildingOutlines(outlines, { place, extent: 1e5 }, { z, x, y }, { extent: 4096, features: [of(20, box(X, X, 40))] });
assert.equal(outlines.length, 3 + 8); assert.equal(outlines[1], 20);
const slope = { meshes: [mesh(1e4)], lamps: { extent: 1e4, points: new Float32Array(), windows: new Float32Array(), buildings: Float32Array.from(outlines) } }, houses = nightBuildings(slope);
assert(houses.mapped && houses.walls.length === 4 * WALL_VALUES); const [ax, ay, bx, by, low, top] = houses.walls, mid = [outlines[3] + 20, outlines[4] - 20];
assert(Math.abs(top - 20 - mid[0] * .1) < 1 && low < top - 20, 'standing on the ground');
assert((ay - by) * (ax - mid[0]) + (bx - ax) * (ay - mid[1]) > 0, 'walls face out');
const strewn = nightBuildings({ meshes: surface.meshes }); assert(!strewn.mapped && strewn.walls.length > 4000);
for (let k = 0; k < strewn.walls.length; k += WALL_VALUES) { const [a, b, c, d] = strewn.walls.subarray(k, k + 4); assert(b > -20 && d > -20 && Math.hypot((a + c) / 2, (b + d) / 2) > 10, 'only in the town, and not at the eye'); }
// Roofs: the whole outline but its courtyard.
const covered = t => { let a = 0; for (let k = 0; k < t.length; k += 6) a += Math.abs((t[k + 2] - t[k]) * (t[k + 5] - t[k + 1]) - (t[k + 3] - t[k + 1]) * (t[k + 4] - t[k])) / 2; return a; };
assert(Math.abs(covered(triangulate([0, 0, 0, 10, 10, 10, 10, 6, 4, 6, 4, 0])) - 64) < 1e-9, 'an L');
assert(Math.abs(covered(triangulate([0, 0, 0, 10, 10, 10, 10, 0], [[2, 2, 4, 2, 4, 4, 2, 4], [6, 6, 8, 6, 8, 8, 6, 8]])) - 92) < 1e-9, 'two courtyards');
// What a house 100 m north, 20 m high, hides.
const flat = { walls: Float32Array.from([-10, 100, 10, 100, -5, 20, 0, 0, 1, 0]), reach: 1000, mapped: true }, toward = (az, alt) => [Math.sin(az) * Math.cos(alt), Math.cos(az) * Math.cos(alt), Math.sin(alt)];
{ const back = { ...flat, walls: Float32Array.from([10, 100, -10, 100, -5, 20, 0, 0, 1, 0]) }, hides = townHorizon(back, {});
  assert(hides(toward(0, .15), 5e4) && !hides(toward(0, .25), 5e4) && !hides(toward(.3, .15), 5e4) && !hides(toward(0, .15), 90), 'behind it, not above, beside or before');
  assert(!townHorizon(back, { lift: 60 })(toward(0, .15), 5e4) && !townHorizon(flat, {})(toward(0, .15), 5e4), 'not from above it, nor by a wall seen from inside'); }
// A street 5.5 m wide on the ground.
const lines = []; streetLines(lines, { place, extent: 1000 }, 0, { z, x, y }, { extent: 4096, features: [{ props: { class: 'minor' }, rings: [[0, 2000, 4096, 2000]] }] });
const ground = streetGrids({ meshes: [mesh(1000)], lamps: { extent: 1000, streets: Float32Array.from(lines) } })[0], share = ground.data.reduce((s, v) => s + (v >> 5 === 1 ? (v & 31) / 31 : 0), 0) * (2000 / ground.size) ** 2;
assert(ground.size === 2048 && ground.data.every((v, k) => !v || v >> 5 === 1 || v >> 5 === 5 && k >= 2048 * 1024) && share / 5.5 > 1000 && share / 5.5 < 2001, `a strip of asphalt (${(share / 5.5).toFixed(0)} m)`);
console.log('Night lights: lamps along streets in towns, once each; farther out from the built-up area');

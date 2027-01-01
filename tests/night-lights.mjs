// Town lights (js/nightlights.js): lamps along streets, evenly spaced and
// once each across tile borders, only in built-up ground; beyond the
// streets' reach, from the built-up land cover, as many as its area gives.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodeHeights, heightLookup, heightTiles, loadHeights } from '../js/buildingheights.js';
import { shrinkOutline } from '../js/roofs.js';
import { storeysOf, frontOf, styleOf, packKnown, givenColour, CIVIL, SHED, STYLES } from '../js/facades.js';
import { ROAD_LAMP, roadLamps, buildingWindows, buildingHeights, buildingOutlines, nightBuildings, nightLights, triangulate, ROOF_VALUES, townHorizon, streetLines, streetGrids, WALL_VALUES, windowShare, hourNear, litRoad, LAMP, SODIUM, sodium, LAMP_VALUES, lampsNear } from '../js/nightlights.js';
import { tileXY } from '../js/terrainmodel.js';

const place = [45.88, 10.84], z = 14, [fx, fy] = tileXY(...place, z), x = Math.floor(fx), y = Math.floor(fy);
assert(litRoad({ class: 'minor' }) && litRoad({ class: 'path', subclass: 'pedestrian' }));
assert(!litRoad({ class: 'path', subclass: 'footway' }) && !litRoad({ class: 'rail' }) && !litRoad({ class: 'primary', brunnel: 'tunnel' }), 'no lamps on trails, railways or in tunnels');

// A street right across the tile and into its margins, in one or two pieces.
const street = lines => { const out = []; roadLamps(out, { place, extent: 1e5 }, { z, x, y }, { extent: 4096, features: [{ props: { class: 'minor' }, rings: lines }] }); return out; };
const whole = street([[-64, 2000, 4160, 2000]]), bent = street([[-64, 2000, 1500, 2000, 1511, 2000, 4160, 2000]]);
const width = 40075017 * Math.cos(place[0] * Math.PI / 180) / 2 ** z;
assert(Math.abs(whole.length / ROAD_LAMP - width / 33) <= 1, `a lamp every 33 m inside the tile only (${whole.length / ROAD_LAMP} on ${width.toFixed(0)} m)`);
assert.equal(bent.length, whole.length, 'spacing runs on through the bends');
const step = Math.hypot(whole[2 * ROAD_LAMP] - whole[0], whole[2 * ROAD_LAMP + 1] - whole[1]);
assert(Math.abs(step - 66) < 1, `every other lamp 66 m apart, always on the same side (${step})`);
{ // Most streets have one row; every lamp knows where its street is.
  let rows = 0; for (let k = 0; k < 400; k++) {
    const Y = 50 + k * 10, l = street([[1000, Y, 1600, Y]]), middle = street([[1000, Y, 1600, Y]]).filter((_, i) => i % ROAD_LAMP === 1);
    const aside = Math.cos(l[3]); assert(Math.abs(Math.abs(aside) - 1) < 1e-9); rows += Math.abs(middle[1] - middle[0]) < 1;
    if (Math.abs(middle[1] - middle[0]) > 1) assert(Math.sign(Math.cos(l[3])) === Math.sign(middle[1] - middle[0]), 'the arm points across the street to the other row');
  }
  assert(rows > 260 && rows < 325, `${rows} of 400 with one row`);
}
const inner = []; roadLamps(inner, { place, inner: 300, extent: 600 }, { z, x, y }, { extent: 4096, features: [{ props: { class: 'minor' }, rings: [[0, 2000, 4096, 2000]] }] });
for (let k = 0; k < inner.length; k += ROAD_LAMP) { const far = Math.max(Math.abs(inner[k]), Math.abs(inner[k + 1])); assert(far >= 300 && far < 600); }

// Wide roads mostly have lamps on both sides in turn; each half of a divided one a row on its right.
{
  const sides = more => { let both = 0; for (let k = 0; k < 200; k++) { const Y = 50 + k * 20, l = []; roadLamps(l, { place, extent: 1e5 }, { z, x, y }, { extent: 4096, features: [{ props: { class: 'primary', ...more }, rings: [[1000, Y, 1600, Y]] }] }); both += Math.abs(l[1] - l[ROAD_LAMP + 1]) > 1; if (more) assert(Math.cos(l[3]) > .99, 'south of a line to the east'); } return both; };
  const both = sides(); assert(both > 125 && both < 175, `${both} of 200 on both sides`); assert.equal(sides({ oneway: 1 }), 0);
}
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
each(lights, (...l) => (l[5] === LAMP || l[5] === SODIUM) && (Math.max(Math.abs(l[0]), Math.abs(l[1])) < 1000 ? near : far).push(l));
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
assert(alone[0][0] >= 8.5 && alone[0][0] < 10 && alone[1][0] === 3 && alone[2][0] === 22, `apart: two floors and a roof, a shed one floor, a known height kept (${alone})`);
const dense = [], rows = known => Array.from({ length: 100 }, (_, k) => of(known && k % 3 ? 20 : 5, box(1000 + k % 10 * 24 * unit, 1000 + Math.floor(k / 10) * 24 * unit, 18)));
dense.push(heights(rows(false))[45][0], heights(rows(true))[45][0]);
assert(dense[0] > 11.5 && dense[0] <= 15.5 && dense[1] > 17 && dense[1] < 20, `a centre is higher, and follows its known heights (${dense})`);
// Heights of a survey come before OpenStreetMap's, those before an estimate,
// and a courtyard has its house's (js/buildingheights.js).
{
  const lookup = ring => ({ 10: { height: 17, surveyed: true }, 200: { height: 9, surveyed: false }, 400: null })[ring[0]] ?? null, square = (a, w, back) => { const p = [a, a, a + w, a, a + w, a + w, a, a + w]; return back ? [p[0], p[1], p[6], p[7], p[4], p[5], p[2], p[3]] : p; };
  const tile = { extent: 4096, features: [of(8, square(10, 60), square(20, 20, true)), of(5, square(200, 60)), of(12, square(200, 60)), of(5, square(400, 60))] };
  const h = buildingHeights(tile, .5, lookup);
  assert.deepEqual([h[0], h[1], h[2]], [[17, 17], [9], [12]]); assert(h[3][0] > 8.5 && h[3][0] < 17, 'unknown: from those around');
  // Points of a tile of zoom 11, seen from one of zoom 14: a surveyed house, an
  // estimated one beside it, and one that is part of a larger block.
  const points = [[1000, 1000, 48, 10 | 128, 2 | 3 << 3], [1400, 1000, 30, 10, 0], [3000, 3000, 60, 60 | 128, 1]], n = points.length, bytes = new ArrayBuffer(7 * n);
  points.forEach(([px, py, height, size, what], k) => { new Uint16Array(bytes, 0, n)[k] = px; new Uint16Array(bytes, 2 * n, n)[k] = py; new Uint8Array(bytes, 4 * n)[k] = height; new Uint8Array(bytes, 5 * n)[k] = size; new Uint8Array(bytes, 6 * n)[k] = what; });
  const look = heightLookup(decodeHeights(bytes), 11, { z: 14, x: 8, y: 16 }, 4096, .41), around = (px, py, w) => [px / 2 - w, py / 2 - w, px / 2 + w, py / 2 - w, px / 2 + w, py / 2 + w, px / 2 - w, py / 2 + w], area = w => (2 * w * .41) ** 2;
  assert.deepEqual(look(around(1000, 1000, 12), area(12)), { height: 12, surveyed: true, kind: 2, storeys: 3 });
  assert.deepEqual(look(around(1400, 1000, 12), area(12)), { height: 7.5, surveyed: false, kind: 0, storeys: 0 });
  assert.deepEqual(look(around(3040, 3000, 12), area(12)), { height: 15, surveyed: true, kind: 1, storeys: 0 }, 'beside the point of its block');
  assert.equal(look(around(6000, 6000, 12), area(12)), null);
  // The files: those listed, whole, and the Torre Civica of Trento in them.
  const root = new URL('../data/building-heights/', import.meta.url), index = JSON.parse(readFileSync(new URL('index.json', root)));
  for (const [key, hash] of Object.entries(index.tiles)) assert.equal(createHash('sha256').update(readFileSync(new URL(`${key}.bin`, root))).digest('hex').slice(0, 12), hash);
  const file = async url => { const p = fileURLToPath(String(url).split('?')[0]); return new Response(readFileSync(p)); }, N = 2 ** 14, tx = (11.12195 + 180) / 360 * N, ty = (1 - Math.asinh(Math.tan(46.06745 * Math.PI / 180)) / Math.PI) / 2 * N;
  const at = { z: 14, x: Math.floor(tx), y: Math.floor(ty) }, known = await loadHeights([at], file), u = (tx % 1) * 4096, v = (ty % 1) * 4096, tower = known(at, 4096, .41)([u - 9, v - 9, u + 9, v - 9, u + 9, v + 9, u - 9, v + 9], 54);
  assert.equal(tower.height, 43.5); assert(tower.surveyed);
  assert.deepEqual(heightTiles(index, [{ z: 14, x: 0, y: 0 }]), []);
}
// What houses look like: storeys as high as they are, by kind and place.
{
  assert.deepEqual([12, 15.5, 20.5].map(h => storeysOf(h)), [2, 3, 5]); assert.equal(storeysOf(17.5, .5), 3, 'an old centre: higher storeys');
  const chance = k => .37 * (k + 1) % 1, look = (known, b) => frontOf(known, { height: b.eaves + 2, crowd: .1, ...b }, chance);
  const [style, count, storey, attic] = look(packKnown(CIVIL, 3), { style: 'old', eaves: 15.5 }); assert(style === STYLES.old && count === 3 && storey > 4 && Math.abs(3 * storey + attic - 15.5) < .7, `three storeys given (${storey}, ${attic})`);
  assert(look(packKnown(CIVIL, 9), { style: 'house', eaves: 6.5 })[1] === 2, 'no more than fit');
  assert.equal(styleOf({ kind: CIVIL, area: 150, height: 15, crowd: .5 }, chance), 'old'); assert.equal(styleOf({ kind: CIVIL, area: 150, height: 9, crowd: .1 }, chance), 'house'); assert.equal(styleOf({ kind: SHED, area: 150, height: 9, crowd: .5 }, chance), 'shed');
  assert(givenColour('white') && givenColour('#c04030') && givenColour('white') !== givenColour('#c04030') && !givenColour(undefined) && !givenColour('nonsense'), 'mapped colours');
  const told = []; buildingOutlines(told, { place, extent: 1e5 }, { z, x, y }, { extent: 4096, features: [{ props: { render_height: 20, colour: '#c04030' }, rings: [box(X, X, 40)] }] }); assert.equal(told[0] % 4096, 4); assert.equal(Math.floor(told[0] / 4096), packKnown(0, 0, givenColour('#c04030')));
}
const outlines = []; buildingOutlines(outlines, { place, extent: 1e5 }, { z, x, y }, { extent: 4096, features: [of(20, box(X, X, 40))] });
assert.equal(outlines.length, 3 + 8); assert.equal(outlines[1], 20);
const slope = { meshes: [mesh(1e4)], lamps: { extent: 1e4, points: new Float32Array(), windows: new Float32Array(), buildings: Float32Array.from(outlines) } }, houses = nightBuildings(slope);
assert(houses.mapped && houses.walls.length === 4 * WALL_VALUES); const [ax, ay, bx, by, low, top] = houses.walls, mid = [outlines[3] + 20, outlines[4] - 20];
const ridge = Math.max(...houses.roofs.filter((_, k) => k % ROOF_VALUES === 2));
assert(Math.abs(ridge - 20 - mid[0] * .1) < 1 && top <= ridge && low < ridge - 20, 'standing on the ground, as high as its roof');
assert((ay - by) * (ax - mid[0]) + (bx - ax) * (ay - mid[1]) > 0, 'walls face out');
const strewn = nightBuildings({ meshes: surface.meshes }); assert(!strewn.mapped && strewn.walls.length > 4000);
for (let k = 0; k < strewn.walls.length; k += WALL_VALUES) { const [a, b, c, d] = strewn.walls.subarray(k, k + 4); assert(b > -20 && d > -20 && Math.hypot((a + c) / 2, (b + d) / 2) > 10, 'only in the town, and not at the eye'); }
// Roofs: the whole outline but its courtyard.
const covered = t => { let a = 0; for (let k = 0; k < t.length; k += 6) a += Math.abs((t[k + 2] - t[k]) * (t[k + 5] - t[k + 1]) - (t[k + 3] - t[k + 1]) * (t[k + 4] - t[k])) / 2; return a; };
assert(Math.abs(covered(triangulate([0, 0, 0, 10, 10, 10, 10, 6, 4, 6, 4, 0])) - 64) < 1e-9, 'an L');
assert(Math.abs(covered(triangulate([0, 0, 0, 10, 10, 10, 10, 0], [[2, 2, 4, 2, 4, 4, 2, 4], [6, 6, 8, 6, 8, 8, 6, 8]])) - 92) < 1e-9, 'two courtyards');
// Pitched roofs: whole, with their slopes meeting in the middle.
const slopes = (r, ...g) => { const s = shrinkOutline(r, g); return [s.reach, s.pieces.reduce((a, [, , ax, ay, bx, by, cx, cy, dx, dy]) => a + Math.abs((dx - ax) * (cy - by) - (dy - ay) * (cx - bx)) / 2, 0)].map(v => +v.toFixed(3)); };
assert.deepEqual(slopes([[0, 0, 0, 10, 20, 10, 20, 0]]), [5, 200], 'hips');
assert.deepEqual(slopes([[0, 0, 0, 10, 20, 10, 20, 0]], [1, 0, 1, 0]), [5, 200], 'gables');
assert.deepEqual(slopes([[0, 0, 0, 10, 20, 10, 20, 0]], [1, 1, 1, 0]), [10, 200], 'a lean-to');
assert.deepEqual(slopes([[0, 0, 0, 20, 8, 20, 8, 10, 30, 10, 30, 0]]), [5, 380], 'an L');
assert.deepEqual(slopes([[0, 0, 0, 20, 8, 20, 8, 8, 20, 8, 20, 20, 28, 20, 28, 0]]), [4, 416], 'a U');
assert.deepEqual(slopes([[0, 0, 0, 30, 30, 30, 30, 0], [10, 10, 20, 10, 20, 20, 10, 20]]), [5, 800], 'around a courtyard');
{ // Three houses in a row, 10 m wide and 12 deep: the middle one has gables
  // to both sides, its eaves below its height, and nothing sticks out above.
  const row = [0, 10, 20].flatMap(e => [4, 15, 0, e, 50, e, 62, e + 10, 62, e + 10, 50]), town = nightBuildings({ meshes: [mesh(1000)], lamps: { extent: 1000, points: new Float32Array(), windows: new Float32Array(), buildings: Float32Array.from(row) } }), W = town.walls, R = town.roofs, codes = new Set();
  for (let k = 0; k < R.length; k += ROOF_VALUES) if (R[k] > 9.9 && R[k] < 20.1 && R[k + 3] < 0) codes.add(-1 - R[k + 3]);
  const eaves = W[4 * WALL_VALUES + 5], high = Math.max(...R.filter((_, k) => k % ROOF_VALUES === 2 && R[k + 1] === -5));
  assert(codes.has(4) && codes.has(6) && !codes.has(5) && !codes.has(7), `gables where they touch (${[...codes]})`); assert(Math.abs(high - eaves - 2.4) < .6, `slopes of 6 m (${high - eaves})`);
  // The underside of the eaves, by the wall it is before: none at a gable.
  const count = W.length / WALL_VALUES, under = new Set(R.filter((v, k) => k % ROOF_VALUES === 3 && v < -count).map(v => -1 - v - count)); assert(under.has(5) && under.has(7) && !under.has(4) && !under.has(6) && [...under].every(k => k >= 0 && k < count), `eaves of their walls (${[...under]})`);
  const flatRoofs = nightBuildings({ place: [30, 31], meshes: [mesh(1000)], lamps: { extent: 1000, points: new Float32Array(), buildings: Float32Array.from(row) } }); assert(flatRoofs.roofs.every((v, k) => k % ROOF_VALUES !== 3 || v >= 0 && Math.floor(v / 128) % 8 === 0), 'flat in the south'); }
// What a house 100 m north, 20 m high, hides.
const flat = { walls: Float32Array.from([-10, 100, 10, 100, -5, 20, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]), reach: 1000, mapped: true }, toward = (az, alt) => [Math.sin(az) * Math.cos(alt), Math.cos(az) * Math.cos(alt), Math.sin(alt)];
{ const back = { ...flat, walls: Float32Array.from([10, 100, -10, 100, -5, 20, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]) }, hides = townHorizon(back, {});
  assert(hides(toward(0, .15), 5e4) && !hides(toward(0, .25), 5e4) && !hides(toward(.3, .15), 5e4) && !hides(toward(0, .15), 90), 'behind it, not above, beside or before');
  assert(!townHorizon(back, { lift: 60 })(toward(0, .15), 5e4) && !townHorizon(flat, {})(toward(0, .15), 5e4), 'not from above it, nor by a wall seen from inside'); }
// A street 5.5 m wide on the ground.
const lines = []; streetLines(lines, { place, extent: 1000 }, 0, { z, x, y }, { extent: 4096, features: [{ props: { class: 'minor' }, rings: [[0, 2000, 4096, 2000]] }] });
const ground = streetGrids({ meshes: [mesh(1000)], lamps: { extent: 1000, streets: Float32Array.from(lines) } })[0], share = ground.data.reduce((s, v) => s + (v >> 5 === 1 ? (v & 31) / 31 : 0), 0) * (2000 / ground.size) ** 2;
assert(ground.size === 2048 && ground.data.every((v, k) => !v || v >> 5 === 1 || v >> 5 === 5 && k >= 2048 * 1024) && share / 5.5 > 1000 && share / 5.5 < 2001, `a strip of asphalt (${(share / 5.5).toFixed(0)} m)`);
// The lamps close by that light the snow falling: nearest first, lit, and neither
// behind the ground nor behind a wall.
{
  const lamps = (...l) => Float32Array.from(l.flatMap(([e, n, z = 6, kind = -1]) => [e, n, z, 300, .5, kind, 0, 0])), places = (near, more) => lampsNear(near, more).map(l => l.at.slice(0, 2).map(Math.round).join());
  assert.equal(LAMP_VALUES, 8);
  assert.deepEqual(places(lamps([0, 50], [20, 0], [0, 200], [3, 0, 1], [0, 30, 6, 1])), ['20,0', '0,50'], 'not far ones, those at the eye, nor windows');
  assert.deepEqual(places(lamps([20, 0]), { sunAlt: 5 }), [], 'none by day');
  const wall = new Array(WALL_VALUES).fill(0); wall.splice(0, 6, -10, 20, 10, 20, -2, 9);
  assert.deepEqual(places(lamps([0, 50], [30, 50]), { town: { walls: Float32Array.from(wall) } }), ['30,50'], 'behind a house');
  assert.equal(places(lamps(...Array.from({ length: 30 }, (_, k) => [15 + k, 0]))).length, 10);
}
// What carries the lamps: walls and cables between houses, masts where there is room, never on a roadway.
{
  const { lampFitter, MAST, WALL, HUNG, LANTERN, GLOBE, COLUMN, fixtureShapes, SHAPE_POINTS, SHAPE_KINDS } = await import('../js/lampfixtures.js');
  const house = (x0, y0, x1, y1, high = 9) => [4, high, 0, x0, y0, x0, y1, x1, y1, x1, y0], road = (width, ...points) => [points.length / 2, width, 1, 0, ...points];
  const fit = (buildings, streets, width) => lampFitter({ buildings: Float32Array.from(buildings.flat()), streets: Float32Array.from(streets.flat()) }, 1000, () => 3), north = road(5.5, 0, -200, 0, 200);
  // A street to the north, houses `w` m apart; lamps asked for 3 m west of its middle.
  const between = (w, more = []) => fit([house(-w / 2 - 10, -150, -w / 2, 150), house(w / 2, -150, w / 2 + 10, 150), ...more], [north]), all = (f, candela) => Array.from({ length: 200 }, (_, k) => f(-3, k - 100, candela, Math.PI / 2, (k + .5) / 200));
  const share = (l, kind) => l.filter(f => f?.kind === kind).length / l.length;
  for (const w of [4, 6, 9, 14]) {
    const l = all(between(w), 120); assert.equal(share(l, WALL) + share(l, HUNG), 1, `no mast in a street of ${w} m`); assert(share(l, HUNG) > .25 && share(l, HUNG) < .55);
    for (const f of l) { assert(Math.abs(f.x) < w / 2 && f.high <= 8.3); if (f.kind === HUNG) assert(Math.abs(f.x) < 1e-6 && Math.abs(f.reach - w / 2) < 1e-6, 'over the middle, from wall to wall'); else assert(Math.abs(Math.abs(f.x) + f.reach - w / 2) < 1e-6 && Math.sin(f.toward) * f.x < 0, 'on its wall, toward the street'); }
  }
  assert(share(all(between(8), 80), WALL) > .85, 'pedestrian streets: on the walls'); assert(share(all(between(12), 180), HUNG) > .55, 'busier ones: mostly on cables');
  for (const f of all(between(6, []), 120)) assert.equal(f.y === undefined, false);
  const low = all(fit([house(-13, -150, -3, 150, 3), house(3, -150, 13, 150, 3)], [north]), 120); assert(low.every(f => !f || f.kind !== HUNG), 'no cable between sheds');
  // In the open: masts beside the road, none on the one that crosses.
  const open = all(fit([], [north, road(7, -200, 0, 200, 0)]), 120); assert.equal(share(open, MAST), 1);
  for (const f of open) { const foot = f.x - Math.sin(f.toward) * f.reach; assert(Math.abs(foot) > 3 && Math.abs(f.y) > 3.7, `${foot}, ${f.y}`); }
  assert(all(fit([], [north]), 80).every(f => [LANTERN, GLOBE, COLUMN].includes(f.kind) && f.high < 5), 'pedestrian: low ones');
  assert.equal(fixtureShapes().length, SHAPE_POINTS * SHAPE_KINDS * 4);
}
console.log('Night lights: lamps along streets in towns, once each; farther out from the built-up area');
// Old orange lamps: some of them, in quarters, the same from wherever one looks.
{
  const at = (place, e, n) => sodium(place, e, n, .5), place = [45.9, 10.8]; let old = 0, alike = 0;
  for (let i = 0; i < 2000; i++) { const e = i * 97 % 9000, n = i * 61 % 8000; old += at(place, e, n); alike += at(place, e, n) === at(place, e + 40, n); }
  assert(old > 500 && old < 1100, `${old} of 2000`); assert(alike > 1750, `neighbours alike: ${alike}`);
  const east = .01 * 111320 * Math.cos(46 * Math.PI / 180); for (let i = 0; i < 200; i++) assert.equal(at(place, i * 37, i * 53), at([45.9, 10.81], i * 37 - east, i * 53));
}

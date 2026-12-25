// Lake colours from Sentinel-2 (js/terrainlakes.js), without the network:
// lakes found in OSM coverage grids (one slot per lake across rings, boxes
// inside the water, ponds too small left out), the .npy reader, a scene's
// water colour, and the palette from faked Planetary Computer answers
// (summer scenes only, one per day, the half with least SWIR: no glint).
import assert from 'node:assert/strict';
import { findLakes, readNpy, sceneColour, lakePalette, lakeTable, nearbyPalette, lakeMemory, paletteFromTable, LAKE_PALETTE } from '../js/terrainlakes.js';
import { destination } from '../js/terrainmodel.js';
import { localXY } from '../js/terrainosmwater.js';

// --- Lakes in coverage grids ------------------------------------------------
const place = [46.0, 10.0];
const grid = (size, extent, discs) => {
  const coverage = new Uint8Array(size * size), cell = 2 * extent / size;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + .5) * cell - extent, y = (j + .5) * cell - extent;
    if (discs.some(([cx, cy, r]) => Math.hypot(x - cx, y - cy) < r)) coverage[j * size + i] = 255;
  }
  return { size, extent, coverage };
};
// A big lake (r 3 km, centred 4 km east) in both rings; a 300 m lake 1 km
// north only resolved in the fine ring; a 40 m pond too small to sample.
const big = [4000, 0, 3000], small = [0, 1000, 300], pond = [-1000, -1000, 40];
const fine = grid(1024, 4000, [big, small, pond]), coarse = grid(512, 16000, [big, small, pond]);
const { ids, lakes } = findLakes([fine, coarse], place);
const slotAt = (g, s, x, y) => { const cell = 2 * g.extent / g.size; return s[Math.floor((y + g.extent) / cell) * g.size + Math.floor((x + g.extent) / cell)]; };
const bigFine = slotAt(fine, ids[0], 2000, 0), bigCoarse = slotAt(coarse, ids[1], 4000, 0), smallSlot = slotAt(fine, ids[0], 0, 1000);
assert.ok(bigCoarse > 0 && bigFine === bigCoarse, `The big lake has one slot in both rings: ${bigFine} ${bigCoarse}`);
assert.ok(smallSlot > 0 && smallSlot !== bigFine, `The small lake has its own slot: ${smallSlot}`);
assert.equal(slotAt(fine, ids[0], -1000, -1000), 0, 'A pond too small to sample has no slot');
assert.equal(slotAt(fine, ids[0], -3000, 3000), 0, 'Land has no slot');
assert.equal(lakes.length, 2, `Two lakes sampled: ${JSON.stringify(lakes)}`);
for (const lake of lakes) {
  const [w, s, e, n] = lake.box, disc = lake.slot === bigCoarse ? big : small;
  for (const [lat, lon] of [[s, w], [s, e], [n, w], [n, e]]) {
    const [x, y] = localXY(place, lat, lon);
    assert.ok(Math.hypot(x - disc[0], y - disc[1]) < disc[2] - 30, `Box corner ${lat},${lon} is at least 30 m inside its lake`);
  }
}
assert.ok(lakes.find(l => l.slot === bigCoarse).box[2] - lakes.find(l => l.slot === bigCoarse).box[0] < 0.006, 'Boxes stay small (≤ 400 m)');

// --- .npy reading and a scene's colour --------------------------------------
const npy = (shape, values) => {
  const header = `{'descr': '<u2', 'fortran_order': False, 'shape': (${shape.join(', ')}), }`.padEnd(117) + '\n';
  const out = new Uint8Array(10 + header.length + values.length * 2);
  out.set([0x93, ...new TextEncoder().encode('NUMPY'), 1, 0, header.length & 255, header.length >> 8], 0);
  out.set(new TextEncoder().encode(header), 10);
  new Uint16Array(out.buffer, 10 + header.length).set(values);
  return out.buffer;
};
// 6 bands × 2 × 2: B02, B03, B04, SCL, B11, mask; values with the 1000 offset.
const scene = ({ rgb, swir = 0.003, scl = [6, 6, 6, 6], mask = [1, 1, 1, 1] }) => {
  const dn = v => Math.round(v * 10000) + 1000, px = n => new Array(4).fill(n);
  return npy([6, 2, 2], [...px(dn(rgb[2])), ...px(dn(rgb[1])), ...px(dn(rgb[0])), ...scl, ...px(dn(swir)), ...mask.map(m => m * 255)]);
};
const parsed = readNpy(scene({ rgb: [0.01, 0.03, 0.04] }));
assert.deepEqual(parsed.shape, [6, 2, 2]);
const colour = sceneColour(parsed, 1000);
assert.ok(Math.abs(colour[0] - 0.01) < 1e-4 && Math.abs(colour[1] - 0.03) < 1e-4 && Math.abs(colour[2] - 0.04) < 1e-4 && Math.abs(colour[3] - 0.003) < 1e-4, `Scene colour: ${colour}`);
assert.equal(sceneColour(readNpy(scene({ rgb: [0.01, 0.03, 0.04], scl: [6, 9, 9, 9] })), 1000), null, 'Mostly cloud: no colour');
assert.ok(sceneColour(readNpy(scene({ rgb: [0.03, 0.15, 0.17], scl: [5, 7, 5, 7] })), 1000), 'Turbid glacial water classed bare or unclassified counts, with dark SWIR');
assert.equal(sceneColour(readNpy(scene({ rgb: [0.1, 0.1, 0.1], swir: 0.2, scl: [5, 5, 5, 5] })), 1000), null, 'Bare ground (bright SWIR) is not water');

// --- The palette from faked answers -----------------------------------------
const day = (d, cloud) => ({ id: `S2_${d}`, properties: { datetime: `${d}T10:00:00Z`, 'eo:cloud_cover': cloud, 's2:processing_baseline': '05.11' } });
const items = [day('2024-07-01', 1), day('2024-07-01', 2), day('2024-07-10', 3), day('2024-08-01', 4), day('2024-08-20', 5), day('2024-09-05', 6), day('2024-09-10', 7), day('2024-12-01', 0), day('2024-05-01', 0)];
// Glint (bright grey, bright SWIR) on 07-01 and 07-10; the rest clean.
const answers = { '2024-07-01': { rgb: [0.05, 0.06, 0.07], swir: 0.04 }, '2024-07-10': { rgb: [0.04, 0.05, 0.06], swir: 0.03 } };
const asked = [];
const fetchTile = async url => {
  asked.push(url);
  if (url.includes('/stac/')) return new Response(JSON.stringify({ features: items }));
  const d = /item=S2_([\d-]+)/.exec(url)[1];
  return new Response(scene(answers[d] || { rgb: [0.004, 0.012, 0.028], swir: 0.001 }));
};
const { palette, metrics } = await lakePalette([{ slot: 3, box: [10, 46, 10.001, 46.001] }], { fetchTile });
assert.equal(palette.length, LAKE_PALETTE * 3);
assert.deepEqual([...palette.slice(9, 12)].map(v => +v.toFixed(4)), [0.004, 0.012, 0.028], `The clean (low-SWIR) half of the scenes: ${palette.slice(9, 12)}`);
assert.equal(palette[0], -1, 'Other slots stay empty');
assert.equal(metrics.coloured, 1);
assert.ok(!asked.some(u => /2024-12-01|2024-05-01/.test(u)), 'Only summer scenes are read');
assert.equal(asked.filter(u => u.includes('2024-07-01')).length, 1, 'One scene per day');
assert.ok(asked.every(u => u.startsWith('https://planetarycomputer.microsoft.com/api/')), 'All requests are GETs to the Planetary Computer');
// --- Offline: an area's table, mapped onto a view's lakes -------------------
// The area was sampled around another centre: its points still land in the
// view's lakes (any point inside a lake gives it that colour).
const pointAt = ([x, y]) => { const [lat, lon] = destination(place[0], place[1], Math.atan2(x, y) * 180 / Math.PI, Math.hypot(x, y)); return { lat, lon }; };
const table = { version: 1, lakes: [{ ...pointAt([4500, 500]), rgb: [0.01, 0.05, 0.05] }, { ...pointAt([0, 1000]), rgb: [0.02, 0.03, 0.04] }, { ...pointAt([-3000, 3000]), rgb: [0.5, 0.5, 0.5] }] };
const mapped = paletteFromTable(table, ids, [fine, coarse], place);
assert.deepEqual([...mapped.palette.slice(bigCoarse * 3, bigCoarse * 3 + 3)].map(v => +v.toFixed(3)), [0.01, 0.05, 0.05], 'The big lake takes its table colour');
assert.deepEqual([...mapped.palette.slice(smallSlot * 3, smallSlot * 3 + 3)].map(v => +v.toFixed(3)), [0.02, 0.03, 0.04], 'So does the small one');
assert.equal(mapped.metrics.coloured, 2, 'A point on land colours nothing');
// A new area's table reuses colours already known: no requests for those lakes.
const asked2 = [];
const reusedTable = await lakeTable([fine, coarse], place, { fetchTile: async url => { asked2.push(url); return new Response('{}', { status: 500 }); }, known: table.lakes });
assert.equal(asked2.length, 0, 'Known lakes are not sampled again');
assert.equal(reusedTable.lakes.length, 2);
// Walking: the previous view's colours are reused without requests, also
// "sampled, no colour"; a new lake holds the view back only briefly.
{
  const found = findLakes([fine, coarse], place), none = async () => { throw new Error('No request expected'); };
  const known = found.lakes.map(({ box: [w, s, e, n] }, i) => ({ lat: (s + n) / 2, lon: (w + e) / 2, rgb: i ? [0.01, 0.05, 0.05] : [-1, -1, -1] }));
  const again = await nearbyPalette(found, [fine, coarse], place, { known, fetchTile: none });
  assert.equal(again.metrics.reused, found.lakes.length); assert.equal(again.table.length, found.lakes.length);
  assert.equal(again.metrics.coloured, found.lakes.length - 1);
  // Remembered on the device: saved as sampled, read by a later view, aged out;
  // a failed download is not remembered as "no colour".
  const stores = new Map(), cacheStorage = { open: async name => { if (!stores.has(name)) stores.set(name, new Map()); const s = stores.get(name); return { match: async k => s.get(k)?.clone(), put: async (k, r) => { s.set(k, r); } }; } };
  let clock = 1e12; const memory = lakeMemory({ cacheStorage, now: () => clock });
  assert.deepEqual(await memory.read(), []);
  await nearbyPalette(found, [fine, coarse], place, { onSampled: memory.add, fetchTile: async () => new Response('', { status: 500 }) }); await memory.settled();
  assert.deepEqual(await memory.read(), [], 'Failures are not remembered');
  await nearbyPalette(found, [fine, coarse], place, { onSampled: memory.add, fetchTile: async url => url.includes('/stac/') ? fetchTile(url) : new Response('', { status: 503 }) }); await memory.settled();
  assert.deepEqual(await memory.read(), [], 'Nor are unreadable scenes');
  await nearbyPalette(found, [fine, coarse], place, { onSampled: memory.add, fetchTile }); await memory.settled();
  const later = lakeMemory({ cacheStorage, now: () => clock });
  assert.equal((await later.read()).length, found.lakes.length);
  assert.equal((await nearbyPalette(found, [fine, coarse], place, { known: await later.read(), fetchTile: none })).metrics.coloured, found.lakes.length);
  clock += 366 * 864e5; assert.deepEqual(await later.read(), []);
  assert.deepEqual(await lakeMemory({ cacheStorage: undefined }).read(), [], 'No Cache Storage: nothing remembered');
  // A lake cut by the grid's edge, its point 30 m beyond it after a step.
  const n = 64, water = { size: n, extent: 16000, coverage: new Uint8Array(n * n) };
  for (let j = 0; j < 12; j++) for (let i = 20; i < 40; i++) water.coverage[j * n + i] = 255;
  const cut = findLakes([water], place), [lat, lon] = destination(place[0], place[1], 180, 16030), rgb = [0.01, 0.02, 0.03];
  assert.equal(cut.lakes.length, 1);
  assert.equal((await nearbyPalette(cut, [water], place, { known: [{ lat, lon, rgb, interior: 500 }], fetchTile: none })).metrics.reused, 1, 'A lake cut by the edge is recognised');
  const start = performance.now(), slow = await nearbyPalette(found, [fine, coarse], place, { known: known.slice(1), patience: 30, fetchTile: () => new Promise(() => {}) });
  assert.ok(performance.now() - start < 2000); assert.equal(slow.table.length, found.lakes.length - 1, 'An unfinished lake is left for the next view');
  const first = await nearbyPalette(found, [fine, coarse], place, { fetchTile });
  assert.equal(first.metrics.coloured, found.lakes.length); assert.equal(first.metrics.reused, 0);
}
console.log('Terrain lakes: offline tables mapped onto views and reused across areas');
console.log('Terrain lakes: one slot per lake across rings, interior boxes, ponds skipped; .npy and scene colours; palette from clean summer scenes');

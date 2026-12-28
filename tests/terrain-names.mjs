import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { skyFrame, searchSky } from '../js/coelum.js';
import { destination } from '../js/terrainmodel.js';
import { terrainFeaturePosition, visibleTerrainFeatures, terrainFeatureDetails, snapTerrainSummits, terrainFeatureEnabled, terrainNameGroups } from '../js/terrainfeatures.js';
import { makeRing, meshHorizon, packGrid } from '../js/terrainmesh.js';
import { terrainNameTiles, fetchTerrainNames, refreshTerrainNames } from '../js/terrainnames.js';

const place = [0, 0, 0];
const peak = (distance, az = 0, id = distance) => { const [lat, lon] = destination(0, 0, az, distance); return { key: `terrain:geonames:${id}`, id, name: 'Summit', lat, lon, elevation: null, code: 'PK' }; };
// Two triangles per strip. Foreground and background are independently
// adjustable; bearings straddle north (the wrapped angular interval).
function landscape(heights) {
  const positions = [], indices = [];
  for (const [i, h] of heights.entries()) for (const x of [-1000, 1000]) positions.push(x, 10 + i * 1000, h);
  for (let i = 0; i < heights.length - 1; i++) { const a = i * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  return { place, eye: 2, meshes: [{ positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }] };
}
const frontPeak = peak(2010);
let visible = visibleTerrainFeatures(landscape([-2, 50, 200, 1000, 2000]), [frontPeak]);
assert.equal(visible.length, 1, 'A higher skyline behind a summit must not hide it');
assert.ok(Math.abs(visible[0].alt - Math.atan2(200, 2010) * 180 / Math.PI) < 1e-7);
assert.equal(visibleTerrainFeatures(landscape([-2, 300, 200, 1000, 2000]), [frontPeak]).length, 0, 'Nearer ridge hides the summit');
assert.equal(visibleTerrainFeatures(landscape([-2, 50, 200]), [peak(4000)]).length, 0, 'Missing target geometry is omitted');
assert.equal(visibleTerrainFeatures(landscape([-2, 50, 200, 300]), [peak(2500, 359), peak(2500, 1)]).length, 2, 'Rays on both sides of north are tested');
assert.equal(visibleTerrainFeatures(landscape([-2, 50, 200, 300]), [peak(151000)]).length, 0);
assert.ok(Math.abs(terrainFeaturePosition([0, 179.99], 0, -179.99).distance - 2223.90160467) < 1e-5);

// A detailed elevation grid can rise above the simplified triangles. Use it
// to find summit coordinates, but anchor dots and test visibility on the mesh.
for (const distance of [10000, 50000, 100000, 140000]) {
  const surface = landscape([-2, 50, 200, 300]);
  const mesh = surface.meshes[0], scale = distance / 2010;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    mesh.positions[i] *= scale; mesh.positions[i + 1] *= scale;
  }
  mesh.grid = packGrid(new Float32Array(16 * 16).fill(1000), 200000, 16);
  const snapped = snapTerrainSummits(surface, [peak(distance)]);
  const [shown] = visibleTerrainFeatures(surface, snapped);
  assert.ok(shown, `Summit at ${distance} m remains visible`);
  assert.ok(Math.abs(shown.alt - Math.atan2(200, distance) * 180 / Math.PI) < 1e-6,
    `Summit at ${distance} m sits on the rendered mountain, even with a higher height grid`);
  assert.ok(Math.abs(shown.vector[2] / Math.hypot(...shown.vector.slice(0, 2)) - 200 / distance) < 1e-8,
    'The projected dot uses the mesh height');
  // Raise the intervening ridge: grid detail must not make a hidden peak visible.
  mesh.positions[8] = mesh.positions[11] = 1000;
  assert.equal(visibleTerrainFeatures(surface, snapped).length, 0, 'A higher grid cannot lift a peak above an occluding ridge');
}

// A slightly hidden summit is still named (what a person would do): within
// the mesh tolerance, or hidden only by its own slope in front of it.
visible = visibleTerrainFeatures(landscape([-2, 102, 200, 300, 2000]), [peak(2010)]);
assert.equal(visible.length, 1, 'Hidden by 3 m: still named');
assert.ok(Math.abs(visible[0].alt - Math.atan2(102 * 2010 / 1010, 2010) * 180 / Math.PI) < 1e-6, 'The label sits on the visible crest in front, not inside the hill');
assert.equal(visibleTerrainFeatures(landscape([-2, 131, 200, 300, 2000]), [peak(2010)]).length, 0, 'Hidden by 60 m behind a ridge 1 km nearer');
{
  const own = landscape([-2, 50, 200, 2000]);
  own.meshes[0].positions = Float32Array.from([...own.meshes[0].positions, -1000, 1910, 205, 1000, 1910, 205]);
  // Re-triangulate the last strip through a front crest 100 m before the summit.
  const p = own.meshes[0].positions, n = p.length / 3, idx = [...own.meshes[0].indices];
  idx.splice(6, 6, 2, 3, n - 2, 3, n - 1, n - 2, n - 2, n - 1, 4, n - 1, 5, 4);
  own.meshes[0].indices = Uint32Array.from(idx);
  const [f] = visibleTerrainFeatures(own, [peak(2010)]);
  assert.ok(f, 'Own slope in front of the summit (100 m) does not hide it');
  assert.ok(Math.abs(f.alt - Math.atan2(200, 2010) * 180 / Math.PI) < .02, 'Anchored at the summit');
}
// Gazetteer points on a slope climb to the summit; records reaching the same
// summit merge (peak/mountain over hill, then the nearest record).
{
  const top = [0.03, 0.002], cone = (lat, lon) => Math.max(0, 1500 - Math.hypot((lat - top[0]) * 111195, (lon - top[1]) * 111195) * .5);
  // Resolve the cone in the drawn mesh as well as the snapping grid; a coarse
  // mesh can put the catalog summit behind its own apparent crest.
  const mesh = makeRing({ place: [0, 0, 2], sample: cone, extent: 8000, divisions: 512, zoom: 14, gridSize: 512 });
  const surface = { place: [0, 0, 0], eye: 2, meshes: [mesh], metrics: { nearField: 2 }, profile: meshHorizon([mesh]) };
  const off = { ...peak(0), key: 'terrain:geonames:7', id: 7, name: 'Cone', code: 'HLL', lat: top[0] - .0015, lon: top[1] + .001 };
  const osm = { ...off, key: 'terrain:osm:8', id: 8, code: 'PK', lat: top[0] + .0008, lon: top[1] };
  const far = { ...off, key: 'terrain:geonames:9', id: 9, lat: top[0] - .01, lon: top[1] };
  const fixed = ['PPL', 'LK', 'STM', 'SEA', 'HUT'].map((code, id) => ({ ...off, code, id: 100 + id }));
  const anchored = snapTerrainSummits(surface, fixed);
  assert.equal(anchored.length, fixed.length, 'Non-summit records never merge on a nearby summit');
  for (const f of anchored) {
    const q = terrainFeaturePosition(surface.place, f.lat, f.lon);
    assert.equal(f.x, q.x, `${f.code} keeps its true position`);
    assert.equal(f.y, q.y);
    assert.equal(f.snap, 0);
  }
  const snapped = snapTerrainSummits(surface, [off, osm, far]);
  const summit = terrainFeaturePosition(surface.place, ...top), cone7 = snapped.find(f => f.name === 'Cone' && f.id !== 9);
  assert.equal(snapped.length, 2, 'Two records on one summit merge; a distant one does not');
  assert.equal(cone7.id, 8, 'The peak record wins over the hill record');
  assert.ok(Math.hypot(cone7.x - summit.x, cone7.y - summit.y) < 40, `Snapped to the summit (${Math.hypot(cone7.x - summit.x, cone7.y - summit.y).toFixed(0)} m)`);
  const lone = snapped.find(f => f.id === 9);
  assert.ok(lone.snap <= 250 + 32, 'Climbing stops at the snap radius');
  const [shown] = visibleTerrainFeatures(surface, [cone7]);
  assert.ok(shown?.skyline, `A lone summit is on the skyline ${JSON.stringify(shown && { alt: shown.alt, az: shown.az, snap: cone7.snap, x: cone7.x, y: cone7.y })} ${surface.profile[Math.round(cone7.az * 10)]}`);
}
assert.ok(terrainNameTiles([0, 179.99]).includes('9-0') && terrainNameTiles([0, 179.99]).includes('9-35'), 'Date line wraps tiles');
assert.ok(terrainNameTiles([89.99, 0]).length >= 36, 'Pole cap covers all longitudes');
assert.ok(terrainNameTiles([45.89617, 10.84333]).includes('13-19'));
assert.match(terrainFeatureDetails({ ...visible[0], name: '<script>&', elevation: null }), /&lt;script&gt;&amp;/);
assert.match(terrainFeatureDetails(visible[0]), /Unknown/);
const detailActions = terrainFeatureDetails({ ...visible[0], key: 'terrain:test', lat: -12.345678, lon: 179.012345 });
assert.equal((detailActions.match(/data-copy-coordinates="-12.345678, 179.012345"/g) || []).length, 2, 'Either peak coordinate copies the complete decimal-degree pair');
assert.match(detailActions, /data-terrain-go="terrain:test"/);
assert.match(detailActions, />Go there</);

// Search uses all loaded visible summits, independent of camera projection.
const frame = skyFrame(Date.parse('2026-06-21T12:00Z') / 1000, place);
const summits = [
  { ...peak(2000), key: 'terrain:osm:1', name: 'Königspitze - Gran Zebrù', alt: 5 },
  { ...peak(3000), key: 'terrain:osm:2', name: 'Monte Brione', alt: -1 },
  { ...peak(4000), key: 'terrain:osm:3', name: 'Brione', alt: 2 },
];
for (const query of ['konig', 'GRAN ZEBRU', 'zebrù']) {
  const match = searchSky(frame, query, 8, summits).find(m => m.key === summits[0].key);
  assert.equal(match.key, summits[0].key);
  assert.equal(match.name, summits[0].name);
  assert.equal(match.type, 'terrain feature');
  assert.equal(match.alt, 5);
}
assert.deepEqual(searchSky(frame, 'brione', 8, summits).filter(m => m.key?.startsWith('terrain:')).map(m => m.key), ['terrain:osm:3', 'terrain:osm:2'], 'Exact peak names precede word matches');
assert.equal(searchSky(frame, 'konig').filter(m => m.key?.startsWith('terrain:')).length, 0, 'No terrain from another observer leaks into search');
assert.equal(searchSky(frame, '', 8, summits).length, 0);
assert.equal(searchSky(frame, 'brione', 0, summits).length, 0);
assert.deepEqual(searchSky(frame, 'Sirius', 8, summits), searchSky(frame, 'Sirius'), 'Celestial search is unchanged');
assert.equal(searchSky(frame, 'AZ 10 +20', 8, summits)[0].type, 'coordinates');

const tileRows = [[1, 'Near peak', .01, .01, null, 'PK', 'G'], [2, 'Far peak', 5, 5, 1000, 'MT', 'G'], [3, 'Mapped peak', .02, .01, 812, 'PK', 'O']];
const body = JSON.stringify(tileRows) + '\n', sha256 = createHash('sha256').update(body).digest('hex');
const index = { version: 2, tileDegrees: 10, tiles: { '9-18': { count: 3, sha256 } } };
const storage = new Map(), cache = {
  match: async url => storage.get(url)?.clone(),
  put: async (url, response) => storage.set(url, response.clone()),
  delete: async request => storage.delete(typeof request === 'string' ? request : request.url),
  keys: async () => [...storage.keys()].map(url => ({ url })),
};
let requests = 0;
const fetchImpl = async url => { requests++; return new Response(url.endsWith('index.json') ? JSON.stringify(index) : gzipSync(body)); };
const opts = { fetchImpl, cacheStorage: { open: async () => cache } };
let result = await fetchTerrainNames(place, opts);
assert.equal(result.features.length, 2, 'Only candidates inside the terrain radius are retained');
assert.equal(result.features[0].key, 'terrain:geonames:1');
assert.equal(result.features[1].key, 'terrain:osm:3');
assert.equal(result.features[1].source, 'OpenStreetMap');
assert.match(terrainFeatureDetails({ ...visible[0], ...result.features[1] }), /openstreetmap\.org\/node\/3/);
assert.equal(result.features[0].elevation, null);
assert.equal(result.persisted, true);
assert.equal(requests, 2);
result = await fetchTerrainNames(place, { ...opts, fetchImpl: () => { throw new Error('Offline'); } });
assert.equal(result.features.length, 2, 'Names restore entirely offline');
await fetchTerrainNames(place, opts);
assert.equal(requests, 2, 'Viewpoint reuse makes no network requests');
await fetchTerrainNames(place, { ...opts, refresh: true });
assert.equal(requests, 3, 'Refresh checks the index but reuses immutable matching tiles');
{
  const asked = [];
  await refreshTerrainNames(place, { ...opts, fetchImpl: (url, o) => { asked.push(url); return fetchImpl(url, o); } });
  assert.ok(asked.length === 1 && asked[0].endsWith('index.json'), 'Looking for newer names downloads the index only');
}
await assert.rejects(fetchTerrainNames(place, { ...opts, signal: AbortSignal.abort() }), { name: 'AbortError' });
assert.equal((await fetchTerrainNames(place, { fetchImpl, cacheStorage: null })).persisted, false);
await assert.rejects(fetchTerrainNames(place, { cacheStorage: null, fetchImpl: async url => new Response(url.endsWith('index.json') ? JSON.stringify(index) : body.replace('Near peak', 'Different peak')) }), /catalog changed/);

// A real catalog sanity check: the release includes global summit files and
// correct hashes, not just synthetic development fixtures.
const manifest = JSON.parse(readFileSync(new URL('../data/terrain-names/index.json', import.meta.url)));
assert.ok(manifest.count > 100000);
assert.ok(Object.keys(manifest.tiles).length > 100);
const nearby = [];
for (const key of terrainNameTiles([45.89617, 10.84333])) {
  if (!manifest.tiles[key]) continue;
  const bytes = gunzipSync(readFileSync(new URL(`../data/terrain-names/${key}.json.gz`, import.meta.url)));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.tiles[key].sha256);
  nearby.push(...JSON.parse(bytes));
}
assert.ok(nearby.some(r => /Brione/i.test(r[1])), 'Riva has real named summit coverage');
assert.ok(nearby.every(r => r.length === 7 && ['O', 'G'].includes(r[6])), 'Every record names its source');
console.log(`Peak geometry, occlusion, wrapped bounds, catalog integrity and offline checks passed (${manifest.count.toLocaleString()} global features)`);

// Groups are independently visible, including with all peaks disabled.
for (const [code, setting] of [['PPL', 'settlementNames'], ['LK', 'waterNames'], ['STM', 'waterNames'], ['SEA', 'waterNames'], ['HUT', 'cabinNames']]) {
  assert.equal(terrainFeatureEnabled({ code }, { peakNames: true }), false);
  assert.equal(terrainFeatureEnabled({ code }, { peakNames: false, [setting]: true }), true);
  assert.equal(terrainFeatureEnabled({ code }, { peakNames: true, [setting]: false }), false);
}
assert.deepEqual(terrainNameGroups({ peakNames: false, waterNames: true, cabinNames: true }), ['water', 'cabins']);
assert.ok(terrainNameTiles([0, 179.99], 150000, 5).includes('18-0'));
const fileFetch = async url => new Response(readFileSync(new URL(url.replace(/\?.*$/, ''))));
const groups = ['settlements', 'water', 'cabins'];
const places = await fetchTerrainNames([45.89617, 10.84333], { groups, fetchImpl: fileFetch, cacheStorage: null });
assert.ok(places.features.some(f => f.name === 'Riva del Garda' && f.code === 'PPL' && Math.abs(f.lat - 45.88577) < 1e-7), 'Riva uses the actual town point');
assert.ok(places.features.some(f => f.name === 'Lago di Garda' && f.code === 'LK'));
assert.ok(places.features.some(f => /Rifugio Altissimo/.test(f.name) && f.code === 'HUT'));
assert.ok(places.features.every(f => f.code !== 'PK'), 'Optional categories do not require peaks');
for (const group of [...groups, 'passes', 'localities']) {
  const index = JSON.parse(readFileSync(new URL(`../data/terrain-names/${group}/index.json`, import.meta.url)));
  let count = 0;
  for (const [key, info] of Object.entries(index.tiles)) {
    const bytes = gunzipSync(readFileSync(new URL(`../data/terrain-names/${group}/${key}.json.gz`, import.meta.url)));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), info.sha256);
    const rows = JSON.parse(bytes);
    assert.equal(rows.length, info.count);
    count += rows.length;
  }
  assert.equal(count, index.count);
}
// OpenStreetMap's additions, and passes for the search only.
const added = (await fetchTerrainNames([45.8, 10.89], { groups: [...groups, 'passes', 'localities'], fetchImpl: fileFetch, cacheStorage: null })).features;
assert.ok(added.some(f => f.name === 'Bocca del Creer' && f.code === 'PASS' && f.source === 'OpenStreetMap'));
assert.ok(added.some(f => f.name === 'Malga Ritorto' && Math.abs(f.lat - 46.2138) < 1e-3), 'alpine pastures');
for (const code of ['PPL', 'LK']) assert.ok(added.some(f => f.code === code && f.source === 'OpenStreetMap'), code);
assert.equal(new Set(added.map(f => f.key)).size, added.length);
assert.deepEqual(terrainNameGroups({ peakNames: true, settlementNames: true, waterNames: true, cabinNames: true }), ['peaks', 'settlements', 'water', 'cabins']);
console.log('Independent ground-label categories, fixed coordinates and all supplemental catalog hashes passed');

// Downloads overlap across categories, with a single four-request bound.
let active = 0, maximum = 0;
await fetchTerrainNames([0, 0], { groups: ['peaks', 'cabins', 'water', 'settlements'], cacheStorage: null, fetchImpl: async url => {
  active++; maximum = Math.max(maximum, active);
  await new Promise(resolve => setTimeout(resolve, 5));
  active--;
  const group = url.includes('/cabins/') ? 'HUT' : url.includes('/water/') ? 'LK' : url.includes('/settlements/') ? 'PPL' : 'PK';
  const body = JSON.stringify([[1, group, .01, .01, null, group, 'G']]);
  return new Response(url.endsWith('index.json') ? JSON.stringify({ version: 2, tileDegrees: 10, tiles: { '9-18': { count: 1, sha256: createHash('sha256').update(body).digest('hex') }, '9-17': { count: 1, sha256: createHash('sha256').update(body).digest('hex') } } }) : body);
} });
assert.equal(maximum, 4, 'Independent category/tile requests use all four slots without unbounded parallelism');
console.log('Bounded parallel ground-label download checks passed');

import assert from 'node:assert/strict';
import { terrainTilePlan, expandedBounds, catalogueKeys } from '../terra/terrain-plan.js';
import { tilesFor, squareBounds } from '../js/terrainmodel.js';
import { PANORAMA_RINGS } from '../js/terrainmesh.js';
import { terrainNameTiles } from '../js/terrainnames.js';
import { WalkingView, walkingDistance } from '../terra/walking.js';
import { containsPosition } from '../terra/terrain-source.js';
import { offlineTerrainStore, verifyTerrainPackage, sourceHash } from '../terra/terrain-source.js';
import { loadLandcover } from '../js/terrainlandcover.js';
// Test coverage against the real worker's request planner, not a second copy
// of the regional planning formula. Include boundaries and interior points.
for (const latitude of [0, 45, -45, 75]) {
  const bounds = [10, latitude - .025, 10.08, latitude + .025], jobs = terrainTilePlan(bounds);
  const keys = new Set(jobs.filter(j => j.kind === 'elevation').map(j => j.key));
  const coverURLs = new Set(jobs.filter(j => j.kind === 'landcover').map(j => j.url));
  const names = new Set(catalogueKeys(expandedBounds(bounds, 151000), 10).map(([x, y]) => `${y}-${x}`));
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
    const place = [bounds[1] + (bounds[3] - bounds[1]) * i / 4, bounds[0] + (bounds[2] - bounds[0]) * j / 4];
    for (const tile of tilesFor(place, PANORAMA_RINGS, 150000)) assert.ok(keys.has(tile.join('/')), `Missing worker tile ${tile} at ${place}`);
    for (const key of terrainNameTiles(place)) assert.ok(names.has(key));
    const water = squareBounds(place, 150000), envelope = expandedBounds(bounds, Math.SQRT2 * 150000 + 5000);
    assert.ok(envelope[0] < water.west - .02 && envelope[1] < water.south - .02 && envelope[2] > water.east + .02 && envelope[3] > water.north + .02);
    if (((i === 0 || i === 4) && (j === 0 || j === 4)) || (i === 2 && j === 2)) {
      const missing = [];
      await loadLandcover({ place, rings: PANORAMA_RINGS, sizes: [1, 1, 1, 1, 1], decode: () => { throw new Error('No decoding needed for 404 fixtures'); }, fetchImpl: async url => { if (!coverURLs.has(String(url))) missing.push(url); return new Response(null, { status: 404 }); } });
      assert.deepEqual(missing, [], 'Every WorldCover item the real builder requests is in the regional plan');
    }
  }
  assert.ok(keys.has('0/0/0'));
}
assert.throws(() => terrainTilePlan([179.5, 45, 179.6, 45.1]), /date line/);
assert.ok(walkingDistance([45, 10], [45, 10.01]) > 700);
const a = { id: 'a', terrain: { id: 'package-a', bounds: [10, 44, 11, 46] } }, b = { id: 'b', terrain: { id: 'package-b', bounds: [11, 44, 12, 46] } };
const jobs = [], views = [], statuses = []; let cleared = null, fix, geoError;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const walking = new WalkingView({ interval: 0, resolveArea: place => [a, b].find(area => containsPosition(area.terrain.bounds, place)),
  build: (area, place, { signal }) => new Promise((resolve, reject) => { jobs.push({ area, place, resolve }); signal.addEventListener('abort', () => reject(signal.reason), { once: true }); }),
  onView: (_, place) => views.push(place), onStatus: status => statuses.push(status),
  geolocation: { watchPosition: (f, e) => { fix = f; geoError = e; return 0; }, clearWatch: id => { cleared = id; } },
});
walking.open(a, [45, 10.2]); await tick();
walking.position([45, 10.3]); walking.position([45, 10.4]);
assert.equal(jobs.length, 1, 'GPS updates must not starve or multiply in-flight work');
jobs[0].resolve({}); await tick(); await tick();
assert.equal(jobs.length, 2); assert.deepEqual(jobs[1].place, [45, 10.4], 'Only the most recent pending fix is built');
jobs[1].resolve({}); await tick();
walking.position([45, 10.40001]); await tick(); assert.equal(jobs.length, 2, 'GPS jitter below 20 m must not rebuild');
walking.position([45, 10.5], { accuracy: 500 }); await tick(); assert.equal(jobs.length, 2); assert.equal(statuses.at(-1).kind, 'accuracy');
const poor = statuses.length; walking.position([45, 10.5], { accuracy: 400 }); assert.equal(statuses.at(-1), statuses[poor - 1], 'A lasting issue is one object, shown once');
walking.follow(); fix({ coords: { latitude: 45, longitude: 11.2, accuracy: 10 } }); await tick();
assert.equal(jobs[2].area.id, 'b', 'Following can cross into another downloaded area');
walking.position([48, 15]); await tick(); assert.equal(statuses.at(-1).kind, 'outside'); assert.equal(views.length, 2, 'Out-of-area fixes keep the last completed viewpoint');
walking.retry(); await tick(); assert.equal(jobs.length, 3, 'Update here must not silently return to an old in-area position while GPS is outside');
const before = statuses.length; geoError({ code: 3 }); geoError({ code: 2 }); assert.equal(statuses.length, before, 'Standing still (no new fix) is not told as a problem');
geoError({ code: 1 }); assert.equal(cleared, 0, 'Watch ID zero must still be cleared');
walking.close(); await tick(); assert.equal(walking.active, false);
// An online view that fails (signal lost on a walk) is retried by a later
// fix; one from a saved area is not. Neither repeats its error at every fix.
{
  const now = Date.now; let clock = now();
  Date.now = () => clock;
  try {
    for (const online of [true, false]) {
      let builds = 0, errors = 0;
      const area = { id: 'x', online, terrain: { id: 'x', bounds: [10, 44, 11, 46] } };
      const w = new WalkingView({ interval: 0, resolveArea: () => area, build: async () => { builds++; throw new Error('lost'); }, onView: () => {}, onStatus: s => { if (s.kind === 'error') errors++; } });
      w.open(area, [45, 10.2]); await tick(); await tick();
      w.position([45, 10.21]); await tick(); await tick();
      assert.deepEqual([builds, errors], [1, 1], 'A failed view is not rebuilt, nor told again, at the next fix');
      clock += 31000; w.position([45, 10.22]); await tick(); await tick();
      assert.equal(builds, online ? 2 : 1); w.close();
    }
  } finally { Date.now = now; }
}
console.log('Terra walking: whole-area source coverage, distant horizon, coalesced GPS updates, jitter/accuracy filtering, adjacent areas, out-of-bounds and watch cleanup passed.');
const previousCaches = globalThis.caches, previousFetch = globalThis.fetch;
try {
  const sources = new Map(), payload = new Uint8Array([1, 2, 3]), digest = await sourceHash(payload), url = 'https://source.test/tile';
  sources.set(url, new Response(payload, { headers: { 'x-terra-sha256': digest } }));
  globalThis.caches = { open: async () => ({ match: async input => sources.get(String(input))?.clone() }) };
  globalThis.fetch = () => { throw new Error('Offline terrain reader attempted network access'); };
  const store = await offlineTerrainStore('test-package');
  assert.deepEqual(new Uint8Array(await (await store.fetch(new URL(url))).arrayBuffer()), payload);
  await assert.rejects(store.fetch('https://source.test/missing'), /missing/);
  const pkg = { id: 'test-package', version: 1, resources: [{ url, status: 200, bytes: 3, sha256: digest }] };
  await verifyTerrainPackage(pkg);
  sources.set(url, new Response('bad', { headers: { 'x-terra-sha256': digest } }));
  await assert.rejects((await offlineTerrainStore('test-package')).fetch(url), /integrity/);
  await assert.rejects(verifyTerrainPackage(pkg), /verification/);
  const absentURL = 'https://source.test/known-sparse';
  sources.set(absentURL, new Response(null, { status: 404, headers: { 'x-terra-sha256': await sourceHash(new Uint8Array()) } }));
  assert.equal((await (await offlineTerrainStore('test-package')).fetch(absentURL)).status, 404, 'A saved source 404 is distinct from a missing cached resource');
} finally { globalThis.caches = previousCaches; globalThis.fetch = previousFetch; }
console.log('Terra walking: cache-only source reads, package hashes, corruption/missing rejection and recorded sparse tiles passed.');

// Safari (following the spec) loads a nested worker through the service
// worker only if the worker's own URL is inside Terra's scope; Chromium lets
// it inherit the parent's controller, so the browser tests cannot catch this.
// Every worker the offline panorama starts must be a terra/ file in the shell.
{
  const fs = await import('node:fs');
  const read = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const shell = read('terra/sw.js'), mountains = read('terra/mountains.js'), coordinator = read('js/terrainworker.js');
  const workers = [...mountains.matchAll(/new URL\('\.\/(mountain-[a-z-]+\.js)'/g)].map(m => m[1]);
  for (const name of ['mountain-worker.js', 'mountain-names-worker.js', 'mountain-ring-worker.js', 'mountain-cover-worker.js']) {
    assert.ok(workers.includes(name), `mountains.js must start ${name}`);
    assert.ok(shell.includes(`'${name}'`), `${name} must be in Terra's shell`);
  }
  assert.match(read('terra/mountain-ring-worker.js'), /import '\.\.\/js\/terrainringworker\.js'/);
  assert.match(read('terra/mountain-cover-worker.js'), /import '\.\.\/js\/terrainlandcoverworker\.js'/);
  assert.match(mountains, /helperWorkers: HELPER_WORKERS/);
  assert.deepEqual([...coordinator.matchAll(/new Worker\(([A-Za-z_]+)/g)].map(m => m[1]).sort(), ['RING_WORKER', 'url'], 'The coordinator starts only overridable helpers');
}
console.log('Terra walking: panorama helper workers stay inside the service-worker scope.');

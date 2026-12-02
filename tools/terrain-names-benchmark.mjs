// Reproducible CPU benchmark: real Riva names, deterministic synthetic terrain.
// This measures JavaScript work, not provider latency or an actual phone.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeRing, PANORAMA_RINGS } from '../js/terrainmesh.js';
import { fetchTerrainNames } from '../js/terrainnames.js';
import { snapTerrainSummits, visibleTerrainFeatures } from '../js/terrainfeatures.js';
import { visibleTerrainFeatures as reference } from '../tests/fixtures/terrain-visibility-reference.mjs';
const sample = (lat, lon) => 100 + 1200 * (1 + Math.sin((lat - 45.89) * 170) * Math.cos((lon - 10.84) * 140));
const place = [45.89617, 10.84333, sample(45.89617, 10.84333)], eye = place[2] + 2;
let bytes = 0;
const fetchImpl = async url => { const body = readFileSync(new URL(url.replace(/\?.*$/, ''))); bytes += body.length; return new Response(body); };
let started = performance.now();
const names = await fetchTerrainNames(place, { groups: ['peaks', 'cabins', 'water', 'settlements'], fetchImpl, cacheStorage: null });
const catalogMs = performance.now() - started;
const meshes = PANORAMA_RINGS.map(([zoom, extent], i) => makeRing({ place: [place[0], place[1], eye], sample, extent, inner: i ? PANORAMA_RINGS[i - 1][1] : 0, divisions: 256, gridSize: 256, zoom }));
const surface = { place, eye, meshes, metrics: { nearField: 2 } };
started = performance.now();
const candidates = snapTerrainSummits(surface, names.features), snapMs = performance.now() - started;
const measure = impl => { const started = performance.now(), result = impl(surface, candidates); return { ms: performance.now() - started, result }; };
const baseline = [], optimized = [];
for (let i = 0; i < 3; i++) {
  const before = measure(reference), after = measure(visibleTerrainFeatures);
  assert.deepEqual(after.result, before.result);
  baseline.push(before.ms); optimized.push(after.ms);
}
const median = values => values.sort((a, b) => a - b)[1];
console.log(JSON.stringify({ method: 'Node; real Riva catalog; synthetic five-ring terrain; three runs; exact output equality',
  candidates: candidates.length, catalogBytes: bytes, catalogMs, snapMs, triangles: meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0),
  baselineMedianMs: median(baseline), optimizedMedianMs: median(optimized), speedup: median(baseline) / median(optimized), baseline, optimized }, null, 2));

import assert from 'node:assert/strict';
import { makeRing } from '../js/terrainmesh.js';
import { destination } from '../js/terrainmodel.js';
import { visibleTerrainFeatures } from '../js/terrainfeatures.js';
import { visibleTerrainFeatures as reference } from './fixtures/terrain-visibility-reference.mjs';
let seed = 231;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
for (let run = 0; run < 12; run++) {
  const place = [0, 0, 100], eye = 102, near = run % 2 ? 2 : 100;
  const levels = Array.from({ length: 16 }, () => random() * 300);
  const sample = (lat, lon) => 100 + levels[(Math.floor((lat + 1) * 800) % 16 + 16) % 16] * .1 + 100 * Math.sin(lat * 700) * Math.cos(lon * 600);
  const meshes = [makeRing({ place: [0, 0, eye], sample, extent: 1000, divisions: 32 }),
    makeRing({ place: [0, 0, eye], sample, extent: 16000, inner: 1000, divisions: 64 })];
  // Include gaps, north wrap, triangles touching the eye, and rays at mesh edges.
  if (run % 3 === 0) meshes[1].indices = meshes[1].indices.slice(30);
  const features = Array.from({ length: 500 }, (_, i) => {
    const az = i % 8 ? random() * 360 : 45 * (Math.floor(i / 8) % 8), distance = i === 0 ? near : 10 + random() * 23000;
    const [lat, lon] = destination(0, 0, az, distance);
    return { key: `terrain:test:${i}`, name: `Feature ${i}`, code: ['PK', 'PPL', 'LK', 'HUT'][i % 4], lat, lon, elevation: null };
  });
  const surface = { place, eye, meshes, metrics: { nearField: near }, profile: new Float32Array(3600).fill(0) };
  assert.deepEqual(visibleTerrainFeatures(surface, features), reference(surface, features), `Exact sightlines agree with the reference (case ${run})`);
}
console.log('Optimized sightlines exactly match the reference for 6,000 mixed-category rays');

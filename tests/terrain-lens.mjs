import assert from 'node:assert/strict';
import { pickTerrainPoint, terrainLensLayout, terrainPointCoordinates } from '../js/terrainlens.js';
import { EARTH } from '../js/terrainmodel.js';

const wall = (y, z = 200) => ({ positions: new Float32Array([-100,y,-100, 100,y,-100, 0,y,z]), indices: new Uint32Array([0,1,2]) });
const surface = { place: [0,0,100], eye: 102, meshes: [wall(2000), wall(1000)] };
const hit = pickTerrainPoint(surface, [0,1,.1]);
assert.ok(Math.abs(hit.distance - 1000) < 1e-8, 'The foreground slope wins regardless of mesh order');
assert.equal(terrainPointCoordinates(hit), '0.008993, 0.000000', 'Copy uses latitude, longitude in decimal degrees');
const wrapped = pickTerrainPoint({ ...surface, place: [45,179.99999,100] }, [.01,1,0]);
assert.ok(wrapped.lat > 45 && wrapped.lon < -179.99, 'Coordinates follow the measured bearing and wrap at the date line');
assert.ok(Math.abs(hit.elevation - (202 + 1000 ** 2 * .87 / (2 * EARTH))) < 1e-8, 'Elevation restores eye height and Earth curvature');
assert.equal(pickTerrainPoint(surface, [0,1,1]), null, 'Sky has no terrain measurement');
assert.equal(pickTerrainPoint(surface, [0,-1,0]), null, 'Terrain behind the camera is excluded');
assert.equal(pickTerrainPoint({ ...surface, metrics: { nearField: 1500 } }, [0,1,0]).distance, 2000, 'The omitted near field cannot be picked');
assert.equal(pickTerrainPoint(null, [0,1,0]), null);
assert.equal(pickTerrainPoint(surface, [NaN,1,0]), null);
surface.meshes[1].indices = new Uint32Array([2,1,0]);
assert.equal(pickTerrainPoint(surface, [0,1,0]).distance, 1000, 'Both triangle windings work');
for (const [w,h] of [[390,360],[900,600]]) for (const p of [{x:0,y:0},{x:w,y:h},{x:w/2,y:h/2}]) {
  const { x,y,radius:r } = terrainLensLayout(p,w,h);
  assert.ok(x-r >= 0 && x+r <= w && y-r >= 0 && y+r+42 <= h, 'Lens and readings stay within the viewport');
}
assert.equal(300 - (terrainLensLayout({x:195,y:300},390,360).y + 72), 78, 'The circle clears the finger by 78 pixels');
console.log('Terrain lens geometry and placement passed');

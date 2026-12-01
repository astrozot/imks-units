import assert from 'node:assert/strict';
import {cameraGeometry, CAMERA_DIAGONAL_FOV} from '../js/phonecamera.js';
const rad=Math.PI/180;
for(const [vw,vh,w,h] of [[1920,1080,800,450],[1080,1920,390,844],[1920,1080,390,700],[640,480,800,600]]) {
  const g=cameraGeometry(vw,vh,w,h);
  assert.ok(g.diagonal>0 && g.diagonal<=CAMERA_DIAGONAL_FOV+.00001);
  // Stereographic view diagonal exactly matches the cover-cropped camera.
  assert.ok(Math.abs(4*Math.atan(Math.hypot(w,h)/(2*g.radius))/rad-g.diagonal)<1e-10);
  const cover=Math.max(w/vw,h/vh);
  assert.ok(Math.abs(2*Math.atan(Math.hypot(w,h)/(2*g.focal*cover))/rad-g.diagonal)<1e-10);
  const doubled=cameraGeometry(vw,vh,w*2,h*2);
  assert.equal(doubled.radius,2*g.radius,'Viewport resize preserves angular field');
  assert.equal(doubled.focal,g.focal);
}
const uncropped=cameraGeometry(1920,1080,800,450), cropped=cameraGeometry(1920,1080,390,844);
assert.ok(cropped.diagonal<uncropped.diagonal,'Portrait crops a landscape source rather than stretching it');
console.log('Camera geometry: main-lens estimate, cover crop, stereographic field and resize passed');

import assert from 'node:assert/strict';
import {cameraGeometry, CAMERA_DIAGONAL_FOV, LENS_FOCAL, backLenses} from '../js/phonecamera.js';
const rad=Math.PI/180;
// A main camera's 4:3 frame spans the nominal diagonal; 16:9 crops the short side.
near(cameraGeometry(1440,1080,800,600).focal*2*Math.tan(CAMERA_DIAGONAL_FOV*rad/2),1800,1e-6);
assert.equal(cameraGeometry(1920,1080,800,450).across,cameraGeometry(1440,1080,800,600).across,'16:9 keeps the long side’s field');
assert.ok(cameraGeometry(1920,1080,800,450).down<cameraGeometry(1440,1080,800,600).down);
function near(a,b,eps){assert.ok(Math.abs(a-b)<eps,`${a} vs ${b}`);}
for(const [vw,vh,w,h] of [[1920,1080,800,450],[1080,1920,390,844],[1920,1080,390,700],[640,480,800,600],[1080,1440,390,844]]) {
  // Fill: the stereographic view's diagonal matches the cover-cropped camera.
  const g=cameraGeometry(vw,vh,w,h,{fill:true});
  assert.ok(g.diagonal>0);
  near(4*Math.atan(Math.hypot(w,h)/(2*g.radius))/rad,g.diagonal,1e-10);
  const cover=Math.max(w/vw,h/vh);
  near(2*Math.atan(Math.hypot(w,h)/(2*g.focal*cover))/rad,g.diagonal,1e-10);
  // Fit (default): the whole frame is visible, one pair of edges touching.
  const fit=cameraGeometry(vw,vh,w,h), half=a=>fit.radius*Math.tan(a*rad/4);
  assert.ok(half(fit.across)<=w/2+1e-9 && half(fit.down)<=h/2+1e-9);
  assert.ok(Math.abs(half(fit.across)-w/2)<1e-9 || Math.abs(half(fit.down)-h/2)<1e-9);
  assert.ok(fit.radius<=g.radius+1e-9,'Fitting shows at least as much as filling');
  const doubled=cameraGeometry(vw,vh,w*2,h*2);
  near(doubled.radius,2*fit.radius,1e-9);
  assert.equal(doubled.focal,fit.focal);
  // A measured focal length scales the field.
  assert.ok(cameraGeometry(vw,vh,w,h,{focal:LENS_FOCAL.ultra}).across>fit.across);
}
const uncropped=cameraGeometry(1920,1080,800,450,{fill:true}), cropped=cameraGeometry(1920,1080,390,844,{fill:true});
assert.ok(cropped.diagonal<uncropped.diagonal,'Portrait crops a landscape source rather than stretching it');
// Back cameras: iOS names each lens; virtual and front cameras are left out.
const lenses=backLenses([
  {kind:'videoinput',deviceId:'f',label:'Front Camera'},
  {kind:'videoinput',deviceId:'t3',label:'Back Triple Camera'},
  {kind:'videoinput',deviceId:'d',label:'Back Dual Wide Camera'},
  {kind:'videoinput',deviceId:'u',label:'Back Ultra Wide Camera'},
  {kind:'videoinput',deviceId:'m',label:'Back Camera'},
  {kind:'videoinput',deviceId:'t',label:'Back Telephoto Camera'},
  {kind:'audioinput',deviceId:'a',label:'Microphone'},
]);
assert.deepEqual(lenses.map(l=>[l.deviceId,l.kind,l.name]),[['u','ultra','0.5×'],['m','main','1×'],['t','tele','Tele']]);
// Italian iOS (iPhone 12): the virtual dual camera is "doppia".
assert.deepEqual(backLenses([
  {kind:'videoinput',deviceId:'f',label:'Fotocamera anteriore'},
  {kind:'videoinput',deviceId:'m',label:'Fotocamera posteriore'},
  {kind:'videoinput',deviceId:'u',label:'Fotocamera ultra grandangolare posteriore'},
  {kind:'videoinput',deviceId:'d',label:'Fotocamera doppia grandangolare posteriore'},
]).map(l=>[l.deviceId,l.name]),[['m','1×'],['u','0.5×']]);
// Android lists camera2 devices; unlabelled ones (no permission yet) are skipped.
assert.deepEqual(backLenses([{kind:'videoinput',deviceId:'0',label:'camera2 0, facing back'},{kind:'videoinput',deviceId:'2',label:'camera2 2, facing back'},{kind:'videoinput',deviceId:'1',label:'camera2 1, facing front'},{kind:'videoinput',deviceId:'x',label:''}]).map(l=>l.name),['1× (1)','1× (2)']);
console.log('Camera geometry: lens estimates, fit and fill, stereographic field, resize and back-camera list passed');

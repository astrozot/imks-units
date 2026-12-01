import assert from 'node:assert/strict';
import {buildingModel,mappedColour} from './building-model.mjs';
const points=[[-5,-4],[5,-4],[5,4],[-5,4]];
for(const shape of ['flat','gabled','hipped','mansard','dome']){
 const m=buildingModel(points,{height:'10','roof:height':'2','roof:shape':shape,'building:colour':'lightyellow','roof:colour':'red'},'1');
 const p=m.roof.attributes.position.array;assert.ok(p.every(Number.isFinite));
 let area=0;for(let i=0;i<p.length;i+=9)area+=Math.abs((p[i+3]-p[i])*(p[i+8]-p[i+2])-(p[i+6]-p[i])*(p[i+5]-p[i+2]))/2;
 assert.ok(Math.abs(area-80)<1e-4,`${shape}: roof must cover footprint exactly once (${area})`);
 const ys=Array.from(p).filter((_,i)=>i%3===1);assert.ok(Math.abs(Math.max(...ys)-10)<1e-5,`${shape}: respect total height including roof`);
 assert.ok(Math.min(...ys)>=8-1e-5);assert.equal(m.facade.getHexString(),'ffffe0');assert.equal(m.roofColour.getHexString(),'ff0000');
}
assert.equal(mappedColour('lightgrey').getHexString(),'d3d3d3');assert.equal(mappedColour('#ff9e6b').getHexString(),'ff9e6b');assert.equal(mappedColour('unrecognised'),null);
const storeys=buildingModel(points,{'building:levels':'3','roof:levels':'1','roof:shape':'gabled'},'1');assert.equal(storeys.height,12);assert.equal(storeys.roofHeight,3);
const guessed=buildingModel(points,{'building:levels':'3','roof:levels':'0','roof:shape':'hipped'},'1');assert.ok(guessed.height>9);assert.ok(guessed.roofHeightEstimated);
console.log('Roof coverage, total height, floor-derived height and mapped colours passed.');

// A courtyard must remain open in both roof and walls, including pitched roofs.
const hole=[[-1,-2],[1,-2],[1,2],[-1,2]];
for(const shape of ['flat','gabled','hipped']){
 const m=buildingModel(points,{height:'10','roof:height':'2','roof:shape':shape},'1',[hole]);
 const ps=m.roof.attributes.position.array;let area=0;
 for(let i=0;i<ps.length;i+=9){
  area+=Math.abs((ps[i+3]-ps[i])*(ps[i+8]-ps[i+2])-(ps[i+6]-ps[i])*(ps[i+5]-ps[i+2]))/2;
  const x=(ps[i]+ps[i+3]+ps[i+6])/3,z=(ps[i+2]+ps[i+5]+ps[i+8])/3;
  assert.ok(!(Math.abs(x)<1-1e-6&&Math.abs(z)<2-1e-6),'No roof triangle may fill the courtyard');
 }
 assert.ok(Math.abs(area-72)<1e-4,`${shape}: preserve courtyard area (${area})`);
 assert.ok(m.walls.attributes.position.count>buildingModel(points,{height:'10','roof:shape':shape},'1').walls.attributes.position.count,'Courtyard has inner walls');
}
console.log('Courtyard roof openings and inner walls passed.');

import assert from 'node:assert/strict';
import { makeRing, stitchRings, compactMesh, meshHorizon } from '../js/terrainmesh.js';
import { resampleGrid, decodeTerrainPixels, tilesFor } from '../js/terrainmodel.js';
import { terrainGpuMesh, terrainDrawGroups } from '../js/terrainlighting.js';
import * as reference from './fixtures/terrain-build-reference.mjs';
let seed=8271;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
for(const place of [[0,0],[45.89,10.84],[-46,-70],[75,179.95],[-75,-179.95]]){
 const zoom=5,extent=150000,P=16,tiles=new Map();
 for(const[z,x,y]of tilesFor(place,[[zoom,extent]],extent)){
  const h=Uint16Array.from({length:P*P},()=>random()<.03?65535:Math.floor(random()*60000));
  tiles.set(`${z}/${(x%2**z+2**z)%2**z}/${y}`,{size:P,h,scale:.1,offset:-1000,noData:65535});
 }
 for(const corners of [true,false])for(const size of [33,64,129]){
  const options={tiles,place,zoom,extent,size,eye:100,corners};
  assert.deepEqual(resampleGrid(options),reference.resampleGrid(options),'Fast tile-interior path preserves exact resampling, seams, missing data and longitude wrapping');
 }
}
for(let run=0;run<8;run++){
 const sample=(lat,lon)=>200+100*Math.sin(lat*(70+run))*Math.cos(lon*180),place=[0,0,202];
 const meshes=[makeRing({place,sample,extent:1000,divisions:32}),makeRing({place,sample,extent:4000,inner:1000,divisions:64})];
 const old=structuredClone(meshes);stitchRings(meshes);reference.stitchRings(old);
 assert.deepEqual(meshes,old,'Perimeter-only stitching preserves every vertex');
 for(const step of [.1,1,7.5])for(const nearField of [2,100])assert.deepEqual(meshHorizon(meshes,{step,nearField}),reference.meshHorizon(meshes,{step,nearField}),'Optimized skyline intersects exactly the same triangles');
 const compact=compactMesh(meshes[1]);assert.deepEqual(compact,reference.compactMesh(meshes[1]));
 const gpu=terrainGpuMesh(compact);assert.equal(gpu.vertices,compact.positions);assert.equal(gpu.indices,compact.indices);
 const grouped=terrainDrawGroups(gpu);
 const triangles=indices=>Array.from({length:indices.length/3},(_,i)=>Array.from(indices.subarray(i*3,i*3+3)).join(',')).sort();
 assert.deepEqual(triangles(grouped.indices),triangles(gpu.indices),'Culling buckets retain all triangles');
 for(const group of grouped.groups)for(let i=group.offset/4;i<group.offset/4+group.count;i++){
  const k=grouped.indices[i]*3,p=gpu.vertices,d=Math.hypot(p[k],p[k+1],p[k+2]);
  const cosine=d?(p[k]*group.axis[0]+p[k+1]*group.axis[1]+p[k+2]*group.axis[2])/d:-1;
  assert.ok(cosine>=Math.cos(group.angle)-1e-12,'Every group cone encloses its vertices');
 }
}
// All valid RGB heights are exactly representable in Float32. Compare the
// allocation-free decoder against the old temporary-buffer quantization.
const rgba=new Uint8ClampedArray(128*128*4);
for(let i=0;i<rgba.length;i+=4){const h=Math.floor((-1200+random()*11000+32768)*256);rgba[i]=h>>16;rgba[i+1]=h>>8&255;rgba[i+2]=h&255;rgba[i+3]=random()<.03?0:255;}
const values=new Float32Array(128*128);let lo=Infinity,hi=-Infinity;
for(let i=0;i<values.length;i++){const value=rgba[i*4]*256+rgba[i*4+1]+rgba[i*4+2]/256-32768;values[i]=rgba[i*4+3]&&value>=-1000&&value<=9000?value:NaN;if(values[i]<lo)lo=values[i];if(values[i]>hi)hi=values[i];}
const scale=Math.max(1/256,(hi-lo)/65534),offset=Number.isFinite(lo)?lo:0;
const h=Uint16Array.from(values,v=>Number.isNaN(v)?65535:Math.round((v-offset)/scale));
assert.deepEqual(decodeTerrainPixels(rgba,128),{size:128,h,scale,offset,noData:65535});
assert.ok(decodeTerrainPixels(new Uint8Array(16),2).h.every(v=>v===65535));
console.log('Terrain optimizations preserve decoded heights, resampling, seams, compaction, skylines and culling bounds');

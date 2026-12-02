// CPU benchmark at production grid/mesh resolutions; deterministic synthetic DEM.
// This excludes network and GPU time and checks exact surface equality.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { makeRing, packGrid, compactMesh, meshHorizon, stitchRings, PANORAMA_RINGS, TERRAIN_DIVISIONS, TERRAIN_GRID_SIZES } from '../js/terrainmesh.js';
import { simplifyTerrainRTIN } from '../js/terrainlod.js';
import { terrainDrawGroups, terrainGpuMesh } from '../js/terrainlighting.js';
import { resampleGrid, tilesFor, tileSampler } from '../js/terrainmodel.js';
import * as reference from '../tests/fixtures/terrain-build-reference.mjs';
const place=[45.89617,10.84333,100],tiles=new Map();
for(const[z,x,y]of tilesFor(place,PANORAMA_RINGS,150000)){
 const h=new Uint16Array(512*512);
 for(let j=0;j<512;j++)for(let i=0;i<512;i++)h[j*512+i]=Math.round(1000+400*Math.sin((x*512+i)/50)*Math.cos((y*512+j)/65));
 tiles.set(`${z}/${x}/${y}`,{size:512,h,noData:65535,scale:.1,offset:0});
}
function build(impl){
 const times={},started=performance.now(),sample=tileSampler(tiles,false,true),meshes=[];
 const time=(key,fn)=>{const t=performance.now(),value=fn();times[key]=(times[key]||0)+performance.now()-t;return value;};
 let inner=0;
 for(const[r,[zoom,extent]]of PANORAMA_RINGS.entries()){
  const n=TERRAIN_DIVISIONS[r]+1,size=TERRAIN_GRID_SIZES[r];
  const values=time('resampling',()=>impl.resampleGrid({tiles,place,zoom,extent,size:n,eye:102,fallback:sample,corners:true}));
  const mesh=time('mesh',()=>makeRing({place:[place[0],place[1],102],extent,inner,divisions:TERRAIN_DIVISIONS[r],values}));
  const gridValues=time('resampling',()=>impl.resampleGrid({tiles,place,zoom,extent,size,eye:102,fallback:sample}));
  mesh.grid=time('packing',()=>packGrid(gridValues,extent,size));
  if(impl===optimized&&meshes.length){const last=meshes.length-1;time('seams',()=>impl.stitchRings([meshes[last],mesh]));meshes[last]=time('simplification',()=>impl.compactMesh(simplifyTerrainRTIN(meshes[last],{angularError:.05})));}
  meshes.push(mesh);inner=extent;
 }
 if(impl!==optimized){time('seams',()=>impl.stitchRings(meshes));for(let r=0;r<meshes.length;r++)meshes[r]=time('simplification',()=>impl.compactMesh(simplifyTerrainRTIN(meshes[r],{angularError:.05})));}
 else{const last=meshes.length-1;meshes[last]=time('simplification',()=>impl.compactMesh(simplifyTerrainRTIN(meshes[last],{angularError:.05})));}
 const skyline=time('skyline',()=>impl.meshHorizon(meshes));
 for(const m of meshes){const out=time('drawGroups',()=>impl.terrainDrawGroups({vertices:m.positions,indices:m.indices},32,3));m.indices=out.indices;m.groups=out.groups;time('uploadPacking',()=>impl.terrainGpuMesh(m));}
 times.total=performance.now()-started;
 const hash=createHash('sha256');for(const m of meshes)for(const data of[m.positions,m.indices,m.grid.heights])hash.update(new Uint8Array(data.buffer,data.byteOffset,data.byteLength));hash.update(new Uint8Array(skyline.buffer));
 return {times,hash:hash.digest('hex'),triangles:meshes.reduce((s,m)=>s+m.indices.length/3,0)};
}
const optimized={resampleGrid,compactMesh,meshHorizon,stitchRings,terrainDrawGroups,terrainGpuMesh},before=[],after=[];
for(let run=0;run<3;run++){const old=build(reference),next=build(optimized);assert.equal(next.hash,old.hash);before.push(old);after.push(next);}
const median=values=>values.toSorted((a,b)=>a-b)[1];
const summarize=runs=>Object.fromEntries(Object.keys(runs[0].times).map(key=>[key,median(runs.map(r=>r.times[key]))]));
const baseline=summarize(before),current=summarize(after);
console.log(JSON.stringify({method:'Node, production resolutions, synthetic DEM; median of three runs; exact SHA-256 equality for heights/positions/indices/skyline',triangles:after[0].triangles,baselineMs:baseline,optimizedMs:current,totalSpeedup:baseline.total/current.total},null,2));

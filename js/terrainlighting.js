export const TERRAIN_EXPOSURE_BASE = Object.freeze({day:2**.7,night:4});
export const terrainExposure = (offset,night=false) => TERRAIN_EXPOSURE_BASE[night?'night':'day'] * 2**offset;

// GPU vertices: positions only. Shading normals, shadows and water come
// from per-ring textures, so triangles carry no lighting information.
// Adaptive grids retain their dense samples for CPU geometry queries; only
// referenced vertices are uploaded, so the hollow ring centres cost nothing.
export const TERRAIN_VERTEX_STRIDE=3;
export function terrainGpuMesh(mesh){
 const {positions:p,indices:source}=mesh;
 // Production surfaces are compacted in the worker and saved in that form.
 // Upload their arrays directly: remapping them again only copies geometry.
 if(mesh.compact)return {vertices:p,indices:source};
 const remap=new Int32Array(p.length/3).fill(-1),used=[],indices=new Uint32Array(source.length);
 for(let i=0;i<source.length;i++){const k=source[i];if(remap[k]<0){remap[k]=used.length;used.push(k);}indices[i]=remap[k];}
 const vertices=new Float32Array(used.length*3);
 for(let i=0;i<used.length;i++){const j=used[i];vertices[i*3]=p[j*3];vertices[i*3+1]=p[j*3+1];vertices[i*3+2]=p[j*3+2];}
 return {vertices,indices};
}

// Group draw indices by bearing once at upload time. Each group's cone encloses
// all of its triangle directions, so the scene can skip off-camera geometry.
export function terrainDrawGroups({vertices,indices}, sectors=32,stride=TERRAIN_VERTEX_STRIDE,elevationBands=1){
 // Count into typed buckets instead of growing arrays of boxed indices. The
 // optional elevation split can tighten cones; the default keeps the proven
 // draw-call budget, which is faster on software and mobile drivers.
 const count=sectors*elevationBands,bins=new Uint16Array(indices.length/3),counts=new Uint32Array(count);
 for(let i=0;i<indices.length;i+=3){
  let x=0,y=0,z=0;for(let j=0;j<3;j++){const k=indices[i+j]*stride;x+=vertices[k];y+=vertices[k+1];z+=vertices[k+2];}
  const sector=Math.floor(((Math.atan2(x,y)/(2*Math.PI)+1)%1)*sectors);
  const band=elevationBands===1?0:Math.min(elevationBands-1,Math.floor((Math.atan2(z,Math.hypot(x,y))/Math.PI+.5)*elevationBands));
  const bin=sector*elevationBands+band;bins[i/3]=bin;counts[bin]+=3;
 }
 const ordered=new Uint32Array(indices.length),groups=[],starts=new Uint32Array(count),write=new Uint32Array(count);
 let offset=0;for(let b=0;b<count;b++){starts[b]=write[b]=offset;offset+=counts[b];}
 for(let i=0;i<indices.length;i+=3){const at=write[bins[i/3]];ordered[at]=indices[i];ordered[at+1]=indices[i+1];ordered[at+2]=indices[i+2];write[bins[i/3]]+=3;}
 const lengths=new Float64Array(vertices.length/stride);
 for(let k=0;k<lengths.length;k++)lengths[k]=Math.hypot(vertices[k*stride],vertices[k*stride+1],vertices[k*stride+2]);
 for(let b=0;b<count;b++){
  if(!counts[b])continue;
  const begin=starts[b],end=begin+counts[b],axis=[0,0,0],lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(let i=begin;i<end;i++){const index=ordered[i],k=index*stride,d=lengths[index]||1;for(let a=0;a<3;a++){axis[a]+=vertices[k+a]/d;lo[a]=Math.min(lo[a],vertices[k+a]);hi[a]=Math.max(hi[a],vertices[k+a]);}}
  const length=Math.hypot(...axis)||1;for(let a=0;a<3;a++)axis[a]/=length;
  let cosine=1;
  for(let i=begin;i<end;i++){const index=ordered[i],k=index*stride,d=lengths[index];cosine=Math.min(cosine,d?(vertices[k]*axis[0]+vertices[k+1]*axis[1]+vertices[k+2]*axis[2])/d:-1);}
  const centre=lo.map((v,i)=>(v+hi[i])/2),half=lo.map((v,i)=>(hi[i]-v)/2);
  groups.push({offset:begin*4,count:counts[b],axis,angle:Math.acos(Math.max(-1,Math.min(1,cosine))),centre,half});
 }
 return {indices:ordered,groups};
}

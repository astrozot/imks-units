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
 // Scalar locals and integer triangle counters: Safari ran the array-based
 // version (indices i/3, small axis arrays) about 6× slower than Chrome.
 const count=sectors*elevationBands,triangles=indices.length/3,bins=new Uint16Array(triangles),counts=new Uint32Array(count);
 for(let t=0,i=0;t<triangles;t++,i+=3){
  const a=indices[i]*stride,b=indices[i+1]*stride,c=indices[i+2]*stride;
  const x=vertices[a]+vertices[b]+vertices[c],y=vertices[a+1]+vertices[b+1]+vertices[c+1],z=vertices[a+2]+vertices[b+2]+vertices[c+2];
  const sector=Math.floor(((Math.atan2(x,y)/(2*Math.PI)+1)%1)*sectors);
  const band=elevationBands===1?0:Math.min(elevationBands-1,Math.floor((Math.atan2(z,Math.hypot(x,y))/Math.PI+.5)*elevationBands));
  const bin=sector*elevationBands+band;bins[t]=bin;counts[bin]+=3;
 }
 const ordered=new Uint32Array(indices.length),groups=[],starts=new Uint32Array(count),write=new Uint32Array(count);
 let offset=0;for(let b=0;b<count;b++){starts[b]=write[b]=offset;offset+=counts[b];}
 for(let t=0,i=0;t<triangles;t++,i+=3){const bin=bins[t],at=write[bin];ordered[at]=indices[i];ordered[at+1]=indices[i+1];ordered[at+2]=indices[i+2];write[bin]=at+3;}
 const lengths=new Float64Array(vertices.length/stride);
 for(let k=0;k<lengths.length;k++)lengths[k]=Math.hypot(vertices[k*stride],vertices[k*stride+1],vertices[k*stride+2]);
 for(let b=0;b<count;b++){
  if(!counts[b])continue;
  const begin=starts[b],end=begin+counts[b];
  let ax=0,ay=0,az=0,lx=Infinity,ly=Infinity,lz=Infinity,hx=-Infinity,hy=-Infinity,hz=-Infinity;
  for(let i=begin;i<end;i++){
   const index=ordered[i],k=index*stride,d=lengths[index]||1,vx=vertices[k],vy=vertices[k+1],vz=vertices[k+2];
   ax+=vx/d;ay+=vy/d;az+=vz/d;
   if(vx<lx)lx=vx;if(vy<ly)ly=vy;if(vz<lz)lz=vz;if(vx>hx)hx=vx;if(vy>hy)hy=vy;if(vz>hz)hz=vz;
  }
  const length=Math.hypot(ax,ay,az)||1;ax/=length;ay/=length;az/=length;
  let cosine=1;
  for(let i=begin;i<end;i++){const index=ordered[i],k=index*stride,d=lengths[index],c=d?(vertices[k]*ax+vertices[k+1]*ay+vertices[k+2]*az)/d:-1;if(c<cosine)cosine=c;}
  groups.push({offset:begin*4,count:counts[b],axis:[ax,ay,az],angle:Math.acos(Math.max(-1,Math.min(1,cosine))),centre:[(lx+hx)/2,(ly+hy)/2,(lz+hz)/2],half:[(hx-lx)/2,(hy-ly)/2,(hz-lz)/2]});
 }
 return {indices:ordered,groups};
}

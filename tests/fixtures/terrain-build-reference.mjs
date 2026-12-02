// Pre-optimization terrain math retained as an independent numerical oracle.
import { RAD, EARTH, destination, tileXY } from '../../js/terrainmodel.js';
import { NEAR_FIELD } from '../../js/terrainmesh.js';

export function meshHorizon(meshes,{step=.1,nearField=NEAR_FIELD,radius=150000}={}) {
  const count=Math.round(360/step),slopes=new Float64Array(count).fill(-Infinity);
  const directions=Array.from({length:count},(_,i)=>[Math.sin(i*2*Math.PI/count),Math.cos(i*2*Math.PI/count)]);
  const bearing=(x,y)=>(Math.atan2(x,y)/RAD+360)%360;
  for(const {positions:p,indices} of meshes)for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const ax=p[a],ay=p[a+1],az=p[a+2],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
    if(Math.max(Math.hypot(ax,ay),Math.hypot(bx,by),Math.hypot(cx,cy))<nearField)continue;
    const ux=bx-ax,uy=by-ay,vx=cx-ax,vy=cy-ay,uz=p[b+2]-az,vz=p[c+2]-az,det=ux*vy-uy*vx;
    if(!det)continue;
    const u0=(-ax*vy+ay*vx)/det,v0=(-ux*ay+uy*ax)/det,w0=1-u0-v0,z0=az+u0*uz+v0*vz;
    let first=0,last=count-1;
    if(Math.min(u0,v0,w0)<-1e-9){
      const angles=[bearing(ax,ay),bearing(bx,by),bearing(cx,cy)].sort((a,b)=>a-b);
      let gap=-1,start=0,end=0;
      for(let k=0;k<3;k++){const next=angles[(k+1)%3]+(k===2?360:0),d=next-angles[k];if(d>gap){gap=d;start=next%360;end=angles[k];}}
      if(end<start)end+=360;
      first=Math.ceil(start/step-1e-8);last=Math.floor(end/step+1e-8);
    }
    for(let bin=first;bin<=last;bin++){
      const k=bin%count,[dx,dy]=directions[k],us=(dx*vy-dy*vx)/det,vs=(ux*dy-uy*dx)/det;
      let lo=nearField,hi=radius;
      for(const [base,slope]of [[u0,us],[v0,vs],[w0,-us-vs]]){
        if(Math.abs(slope)<1e-15){if(base< -1e-9){hi=-1;break;}}
        else if(slope>0)lo=Math.max(lo,-base/slope);else hi=Math.min(hi,-base/slope);
      }
      if(hi+1e-7<lo)continue;
      const slope=us*uz+vs*vz+z0/(z0>=0?lo:hi);
      slopes[k]=Math.max(slopes[k],slope);
    }
  }
  return Float32Array.from(slopes,s=>Number.isFinite(s)?Math.atan(s)/RAD:-90);
}

export function compactMesh(mesh) {
  const { positions: p, indices: source } = mesh, remap = new Int32Array(p.length / 3).fill(-1), indices = new Uint32Array(source.length);
  let used = 0;
  for (let i = 0; i < source.length; i++) { const k = source[i]; if (remap[k] < 0) remap[k] = used++; indices[i] = remap[k]; }
  const positions = new Float32Array(used * 3);
  for (let k = 0; k < remap.length; k++) if (remap[k] >= 0) positions.set(p.subarray(k * 3, k * 3 + 3), remap[k] * 3);
  return { ...mesh, positions, indices, compact: true };
}

export function stitchRings(meshes) {
  for (let r = 0; r + 1 < meshes.length; r++) {
    const fine = meshes[r], coarse = meshes[r + 1], fn = Math.sqrt(fine.positions.length / 3), cn = Math.sqrt(coarse.positions.length / 3);
    for (let j = 0; j < fn; j++) for (let i = 0; i < fn; i++) {
      if (i !== 0 && j !== 0 && i !== fn - 1 && j !== fn - 1) continue;
      const k = j * fn + i, x = fine.positions[k * 3], y = fine.positions[k * 3 + 1], cx = (x + coarse.extent) / coarse.step, cy = (y + coarse.extent) / coarse.step;
      const a = Math.floor(cx + 1e-7), b = Math.floor(cy + 1e-7), u = Math.max(0, cx - a), v = Math.max(0, cy - b);
      const points = [b * cn + a, b * cn + Math.min(cn - 1, a + 1), Math.min(cn - 1, b + 1) * cn + a, Math.min(cn - 1, b + 1) * cn + Math.min(cn - 1, a + 1)], weights = [(1-u)*(1-v), u*(1-v), (1-u)*v, u*v];
      fine.positions[k * 3 + 2] = points.reduce((s, p, t) => s + coarse.positions[p * 3 + 2] * weights[t], 0);
    }
  }
}

export function resampleGrid({ tiles, place, zoom, extent, size, eye, fallback = null, block = 32, corners = false }) {
  const out = new Float32Array(size * size), step = extent * 2 / (corners ? size - 1 : size), start = corners ? 0 : 0.5, nb = Math.ceil(size / block), L = nb + 1;
  const tileList = [...tiles].filter(([key]) => key.startsWith(zoom + '/'));
  const P = tileList[0]?.[1].size ?? 512, n = 2 ** zoom, gx = new Float64Array(L * L), gy = new Float64Array(L * L);
  const index = new Map(tileList.map(([key, tile]) => [key.slice(key.indexOf('/') + 1), tile]));
  for (let b = 0; b < L; b++) for (let a = 0; a < L; a++) {
    const x = -extent + (a * block + start) * step, y = -extent + (b * block + start) * step;
    const [fx, fy] = tileXY(...destination(place[0], place[1], Math.atan2(x, y) / RAD, Math.hypot(x, y)), zoom);
    gx[b * L + a] = fx * P; gy[b * L + a] = fy * P;
  }
  let lastX = NaN, lastY = NaN, last = null;
  const pixel = (i, j) => {
    const tx = Math.floor(i / P), ty = Math.floor(j / P);
    if (tx !== lastX || ty !== lastY) { lastX = tx; lastY = ty; last = index.get(`${((tx % n) + n) % n}/${ty}`) ?? null; }
    if (!last) return NaN;
    const raw = last.h[(j - ty * P) * P + (i - tx * P)];
    return raw === last.noData ? NaN : raw * (last.scale ?? 1) + (last.offset ?? 0);
  };
  for (let j = 0; j < size; j++) {
    const b = Math.floor(j / block), v = (j - b * block) / block;
    for (let i = 0; i < size; i++) {
      const a = Math.floor(i / block), u = (i - a * block) / block, k0 = b * L + a, k1 = k0 + L;
      const px = (gx[k0] * (1 - u) + gx[k0 + 1] * u) * (1 - v) + (gx[k1] * (1 - u) + gx[k1 + 1] * u) * v - 0.5;
      const py = (gy[k0] * (1 - u) + gy[k0 + 1] * u) * (1 - v) + (gy[k1] * (1 - u) + gy[k1 + 1] * u) * v - 0.5;
      const pi = Math.floor(px), pj = Math.floor(py), fu = px - pi, fv = py - pj;
      let h = (pixel(pi, pj) * (1 - fu) + pixel(pi + 1, pj) * fu) * (1 - fv) + (pixel(pi, pj + 1) * (1 - fu) + pixel(pi + 1, pj + 1) * fu) * fv;
      if (Number.isNaN(h) && fallback) {
        const x = -extent + (i + start) * step, y = -extent + (j + start) * step;
        h = fallback(...destination(place[0], place[1], Math.atan2(x, y) / RAD, Math.hypot(x, y)), zoom) ?? NaN;
      }
      out[j * size + i] = h - eye;
    }
  }
  return out;
}

const TERRAIN_VERTEX_STRIDE=3;
export function terrainGpuMesh(mesh){
 const {positions:p,indices:source}=mesh,remap=new Int32Array(p.length/3).fill(-1),used=[],indices=new Uint32Array(source.length);
 for(let i=0;i<source.length;i++){const k=source[i];if(remap[k]<0){remap[k]=used.length;used.push(k);}indices[i]=remap[k];}
 const vertices=new Float32Array(used.length*3);
 for(let i=0;i<used.length;i++){const j=used[i];vertices[i*3]=p[j*3];vertices[i*3+1]=p[j*3+1];vertices[i*3+2]=p[j*3+2];}
 return {vertices,indices};
}

// Group draw indices by bearing once at upload time. Each group's cone encloses
// all of its triangle directions, so the scene can skip off-camera geometry.
export function terrainDrawGroups({vertices,indices}, sectors=32,stride=TERRAIN_VERTEX_STRIDE){
 const buckets=Array.from({length:sectors},()=>[]);
 for(let i=0;i<indices.length;i+=3){
  let x=0,y=0;for(let j=0;j<3;j++){const k=indices[i+j]*stride;x+=vertices[k];y+=vertices[k+1];}
  const sector=Math.floor(((Math.atan2(x,y)/(2*Math.PI)+1)%1)*sectors);
  buckets[sector].push(indices[i],indices[i+1],indices[i+2]);
 }
 const ordered=new Uint32Array(indices.length),groups=[];let offset=0;
 for(const bucket of buckets){
  if(!bucket.length)continue;
  const axis=[0,0,0],lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const index of bucket){const k=index*stride,d=Math.hypot(vertices[k],vertices[k+1],vertices[k+2])||1;for(let a=0;a<3;a++){axis[a]+=vertices[k+a]/d;lo[a]=Math.min(lo[a],vertices[k+a]);hi[a]=Math.max(hi[a],vertices[k+a]);}}
  const length=Math.hypot(...axis)||1;for(let a=0;a<3;a++)axis[a]/=length;
  let cosine=1;
  for(const index of bucket){const k=index*stride,d=Math.hypot(vertices[k],vertices[k+1],vertices[k+2]);cosine=Math.min(cosine,d?(vertices[k]*axis[0]+vertices[k+1]*axis[1]+vertices[k+2]*axis[2])/d:-1);}
  const centre=lo.map((v,i)=>(v+hi[i])/2),half=lo.map((v,i)=>(hi[i]-v)/2);
  ordered.set(bucket,offset);groups.push({offset:offset*4,count:bucket.length,axis,angle:Math.acos(Math.max(-1,Math.min(1,cosine))),centre,half});offset+=bucket.length;
 }
 return {indices:ordered,groups};
}

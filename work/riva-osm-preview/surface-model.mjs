import * as THREE from './vendor/three.module.js';
import {groundMaterial,materialMetres} from './appearance.mjs';
export function createSurfaceModel(data,{xy,sample,eye}){
 const group=new THREE.Group(),lake=data.features.filter(f=>f.kind==='lake');
 const prepared=data.features.map(f=>({...f,points:f.geometry.slice(0,-1).map(xy),rings:f.holes.map(r=>r.slice(0,-1).map(xy))}));
 // Two masks keep terrain below the water, with metre-scale local shore detail.
 function mask(extent,size){const c=new OffscreenCanvas(size,size),g=c.getContext('2d');g.fillStyle='white';for(const f of prepared.filter(f=>['water','lake'].includes(f.kind))){g.beginPath();for(const ring of [f.points,...f.rings]){ring.forEach(([x,y],i)=>g[i?'lineTo':'moveTo']((x/extent/2+.5)*size,(y/extent/2+.5)*size));g.closePath();}g.fill('evenodd');}const p=g.getImageData(0,0,size,size).data;return(x,y)=>{const i=Math.floor((x/extent/2+.5)*size),j=Math.floor((y/extent/2+.5)*size);return i>=0&&j>=0&&i<size&&j<size&&p[(j*size+i)*4+3]>128;};}
 const local=mask(1800,2048),global=mask(65000,2048),waterAt=(x,y)=>Math.max(Math.abs(x),Math.abs(y))<1800?local(x,y):global(x,y);
 const waterLevel=Number(lake[0]?.tags.ele)||65;
 const materials=new Map(),stats={};
 for(const f of prepared){
  const kind=['lake','water'].includes(f.kind)?'water':f.kind,isWater=kind==='water';stats[f.kind]=(stats[f.kind]||0)+1;
  const all=[f.points,...f.rings].flat(),tris=THREE.ShapeUtils.triangulateShape(f.points.map(p=>new THREE.Vector2(...p)),f.rings.map(r=>r.map(p=>new THREE.Vector2(...p)))),ps=[],uv=[],period=materialMetres(kind);
  const height=p=>isWater?waterLevel-eye-.87*(p[0]**2+p[1]**2)/(2*6371008.8):sample(...p)-eye+(kind==='grass'?.04:kind==='road'?.06:.10);
  function triangle(a,b,c,depth=0){const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]),edges=[distance(a,b),distance(b,c),distance(c,a)],longest=Math.max(...edges);if(depth<18&&longest>(isWater?400:12)){const k=edges.indexOf(longest),pts=[a,b,c],p=pts[k],q=pts[(k+1)%3],r=pts[(k+2)%3],m=[(p[0]+q[0])/2,(p[1]+q[1])/2];triangle(p,m,r,depth+1);triangle(m,q,r,depth+1);return;}for(const p of [a,b,c]){ps.push(p[0],height(p),-p[1]);uv.push(p[0]/period,p[1]/period);}}
  for(const tri of tris)triangle(...tri.map(i=>all[i]));
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(ps,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.computeVertexNormals();if(!materials.has(kind))materials.set(kind,groundMaterial(kind));const mesh=new THREE.Mesh(geo,materials.get(kind));mesh.receiveShadow=true;mesh.renderOrder=kind==='paving'?2:1;group.add(mesh);
 }
 return {group,waterAt,waterLevel,stats};
}

import * as THREE from './vendor/three.module.js';
const R=Math.PI/180;
export function mappedColour(value){
  if(!value)return null;
  const s=value.trim().toLowerCase().replace(/[ _-]/g,'');
  if(/^#[\da-f]{3}([\da-f]{3})?$/.test(s)||Object.hasOwn(THREE.Color.NAMES,s))return new THREE.Color(s);
  return null;
}
function frame(points,tags){
  let best=null;
  for(let i=0;i<points.length;i++){
    const p=points[i],q=points[(i+1)%points.length],a=Math.atan2(q[1]-p[1],q[0]-p[0]),c=Math.cos(a),s=Math.sin(a);
    const us=points.map(([x,y])=>x*c+y*s),vs=points.map(([x,y])=>-x*s+y*c),u0=Math.min(...us),u1=Math.max(...us),v0=Math.min(...vs),v1=Math.max(...vs),area=(u1-u0)*(v1-v0);
    if(!best||area<best.area)best={a,c,s,u0,u1,v0,v1,area};
  }
  let a=best.a+(best.v1-best.v0>best.u1-best.u0?Math.PI/2:0);
  if(tags['roof:orientation']==='across')a+=Math.PI/2;
  if(Number.isFinite(parseFloat(tags['roof:direction'])))a=-parseFloat(tags['roof:direction'])*R;
  const c=Math.cos(a),s=Math.sin(a),us=points.map(([x,y])=>x*c+y*s),vs=points.map(([x,y])=>-x*s+y*c);
  const u0=Math.min(...us),u1=Math.max(...us),v0=Math.min(...vs),v1=Math.max(...vs);
  return {a,c,s,uc:(u0+u1)/2,vc:(v0+v1)/2,hu:Math.max(.1,(u1-u0)/2),hv:Math.max(.1,(v1-v0)/2),local:([x,y])=>[(x*c+y*s-(u0+u1)/2)/Math.max(.1,(u1-u0)/2),(-x*s+y*c-(v0+v1)/2)/Math.max(.1,(v1-v0)/2)]};
}
function clip(poly,plane){
 const out=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],fa=plane(a),fb=plane(b);if(fa>=-1e-9)out.push(a);if((fa>0)!==(fb>0)){const t=fa/(fa-fb);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}return out;
}
export function buildingModel(points,tags,id,holes=[]){
 const supported=['flat','gabled','hipped','mansard','dome'],tagged=tags['roof:shape'],shape=supported.includes(tagged)?tagged:'flat',f=frame(points,tags);
 const explicit=parseFloat(tags.height),levels=parseFloat(tags['building:levels']),mode=explicit>0?'height':levels>0?'levels':'fallback';
 const roofLevels=parseFloat(tags['roof:levels'])||0,roofTag=parseFloat(tags['roof:height']),angle=parseFloat(tags['roof:angle']);
 let roofHeight=shape==='flat'?0:roofTag>0?roofTag:roofLevels>0?roofLevels*3:angle>0&&angle<85?f.hv*Math.tan(angle*R):Math.min(3.2,Math.max(1.2,f.hv*.55));
 const height=mode==='height'?explicit:mode==='levels'?levels*3+Math.max(roofHeight,roofTag||roofLevels*3):9;
 const minHeight=Math.max(0,parseFloat(tags.min_height)||0);roofHeight=Math.min(roofHeight,Math.max(0,height-minHeight-.5));
 const eave=height-roofHeight;
 const colours=[0xe5d6bc,0xe9d5a7,0xe6c5b2,0xd6c8ac,0xddd9ce];
 const facadeMapped=mappedColour(tags['building:colour']),roofMapped=mappedColour(tags['roof:colour']);
 const facade=facadeMapped||new THREE.Color(({brick:0xb7846b,stone:0xb3ab99,concrete:0xb6b6ad,wood:0x9e7b5b,glass:0x87a8ae,metal:0xa5afb1})[tags['building:material']]||colours[Number(id)%colours.length]);
 const roof=roofMapped||new THREE.Color(({slate:0x666f76,metal:0x899596,copper:0x7e9b8b,roof_tiles:0xa66c51,tiles:0xa66c51})[tags['roof:material']]||(shape==='flat'?0x9e9a8c:shape==='dome'?0x899596:0xad7459));
 const toLocal=p=>f.local(p),planes=[];
 if(shape==='gabled')planes.push(p=>1-toLocal(p)[1],p=>1+toLocal(p)[1]);
 if(shape==='hipped'||shape==='mansard'){
  const ratio=Math.max(1,f.hu/f.hv);
  for(const [axis,sgn,scale] of [[0,1,ratio],[0,-1,ratio],[1,1,1],[1,-1,1]]){
   const d=p=>(1+sgn*toLocal(p)[axis])*scale;
   if(shape==='mansard')planes.push(p=>d(p)*(.75/.45),p=>.75+(d(p)-.45)*(.25/.55));else planes.push(d);
  }
 }
 if(planes.length)planes.push(()=>1);
 const value=p=>shape==='dome'?Math.sqrt(Math.max(0,1-toLocal(p)[0]**2-toLocal(p)[1]**2)):Math.max(0,Math.min(1,...planes.map(fn=>fn(p))));
 const roofPositions=[],wallPositions=[],add=(a,b,c,arr)=>arr.push(...a,...b,...c),roofPoint=p=>[p[0],eave+roofHeight*value(p),-p[1]];
 const rings=[points,...holes],allPoints=rings.flat();
 const triangles=THREE.ShapeUtils.triangulateShape(points.map(p=>new THREE.Vector2(...p)),holes.map(r=>r.map(p=>new THREE.Vector2(...p))));
 function roofTriangle(a,b,c,depth=0){
  if(shape==='dome'&&depth<4){const mid=(p,q)=>p.map((v,i)=>(v+q[i])/2),ab=mid(a,b),bc=mid(b,c),ca=mid(c,a);for(const t of [[a,ab,ca],[ab,b,bc],[ca,bc,c],[ab,bc,ca]])roofTriangle(...t,depth+1);return;}
  if(!planes.length){add(roofPoint(a),roofPoint(b),roofPoint(c),roofPositions);return;}
  // Partition each footprint triangle at roof-plane intersections, retaining
  // sharp ridges even when the OSM outline has no vertex on the ridge.
  for(let i=0;i<planes.length;i++){
   let poly=[a,b,c];for(let j=0;j<planes.length&&poly.length;j++)if(i!==j)poly=clip(poly,p=>planes[j](p)-planes[i](p));
   for(let k=1;k+1<poly.length;k++)add(roofPoint(poly[0]),roofPoint(poly[k]),roofPoint(poly[k+1]),roofPositions);
  }
 }
 for(const tri of triangles)roofTriangle(...tri.map(i=>allPoints[i]));
 for(const ring of rings)for(let i=0;i<ring.length;i++){
  const a=ring[i],b=ring[(i+1)%ring.length];
  // Split gable edges where roof planes change so walls meet the ridge.
  const cuts=shape==='dome'?Array.from({length:17},(_,k)=>k/16):[0,1];for(let j=0;j<planes.length;j++)for(let k=j+1;k<planes.length;k++){const fa=planes[j](a)-planes[k](a),fb=planes[j](b)-planes[k](b);if(fa*fb<0)cuts.push(fa/(fa-fb));}
  cuts.sort((a,b)=>a-b);for(let k=0;k+1<cuts.length;k++){const p=cuts[k],q=cuts[k+1],at=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],ap=at(p),bp=at(q),loA=[ap[0],minHeight,-ap[1]],loB=[bp[0],minHeight,-bp[1]],hiA=roofPoint(ap),hiB=roofPoint(bp);add(loA,loB,hiA,wallPositions);add(loB,hiB,hiA,wallPositions);}
 }
 const geometry=positions=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.computeVertexNormals();return g;};
 return {walls:geometry(wallPositions),roof:geometry(roofPositions),facade,roofColour:roof,shape,height,minHeight,mode,roofHeight,roofHeightEstimated:shape!=='flat'&&!(roofTag>0||roofLevels>0||angle>0),facadeMapped:!!facadeMapped,roofMapped:!!roofMapped,shapeMapped:!!tagged};
}

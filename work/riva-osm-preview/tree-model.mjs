import * as THREE from './vendor/three.module.js';
// OSM positions are observed; untagged dimensions and November leaf state are
// visual estimates. Instance repeated geometry to keep the experiment responsive.
export function createTrees(records,{xy,sample,eye}){
 const group=new THREE.Group(),leafOn=new THREE.Group();group.add(leafOn);
 const trunk=[],twigs=[],leaves=[],evergreen=[],palms=[],coniferClusters=[];
 const stats={count:0,heightTagged:0,crownTagged:0,evergreen:0,palms:0,seasonEstimated:0};
 const matrix=(p,s,q=new THREE.Quaternion())=>new THREE.Matrix4().compose(new THREE.Vector3(...p),q,new THREE.Vector3(...s));
 const segment=(a,b,r,arr)=>{const va=new THREE.Vector3(...a),vb=new THREE.Vector3(...b),d=vb.clone().sub(va),q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.clone().normalize());arr.push(matrix(va.add(vb).multiplyScalar(.5).toArray(),[r,d.length(),r],q));};
 for(const e of records){const tags=e.tags,[x,north]=xy(e),z=-north,ground=sample(x,north)-eye,id=Number(e.id),hash=(k)=>{const v=Math.sin(id*.001+k*71.7)*43758.5453;return v-Math.floor(v);};
  const palm=tags.leaf_type==='palm'||/jubaea|palm|trachycarpus|phoenix/i.test((tags.genus||'')+' '+(tags.species||''));
  const needles=tags.leaf_type==='needleleaved',isEvergreen=tags.leaf_cycle==='evergreen'||needles||palm;
  const recorded=parseFloat(tags.height),height=recorded>0?recorded:palm?9:needles?12:9+hash(1)*4;
  const crown=parseFloat(tags.diameter_crown),width=crown>0?crown:height*(needles?.42:palm?.6:.65),radius=Math.max(.12,height*.022);
  stats.count++;if(recorded>0)stats.heightTagged++;if(crown>0)stats.crownTagged++;if(isEvergreen)stats.evergreen++;if(!tags.leaf_cycle&&!needles&&!palm)stats.seasonEstimated++;
  const stem=height*(palm?.80:needles?.50:.57);
  segment([x,ground,z],[x,ground+stem,z],radius,trunk);
  if(palm){stats.palms++;for(let j=0;j<9;j++){const a=j*Math.PI*2/9+hash(2)*3,dx=Math.sin(a),dz=Math.cos(a),centre=[x+dx*width*.22,ground+stem+.25,z+dz*width*.22];const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(dx,-.15,dz).normalize());palms.push(matrix(centre,[width*.055,width*.43,width*.018],q));}continue;}
  if(needles){for(let j=0;j<10;j++){const y=height*(.22+j*.075),r=width*.48*(1-j/11);for(let k=0;k<5;k++){const a=k*Math.PI*2/5+j*1.7;coniferClusters.push(matrix([x+Math.cos(a)*r*.42,ground+y,z+Math.sin(a)*r*.42],[r*.72,height*.085,r*.64]));}}continue;}
  // Forked, curved branch skeletons with distance-dependent detail.
  const distance=Math.hypot(x,north),depth=distance<100?3:distance<350?2:1;
  function branch(start,angle,length,r,level,key){
   const rise=length*(.70+hash(key)*.25),spread=length*.65;
   const mid=[start[0]+Math.cos(angle)*spread*.42,start[1]+rise*.47,start[2]+Math.sin(angle)*spread*.42];
   const end=[start[0]+Math.cos(angle)*spread,start[1]+rise,start[2]+Math.sin(angle)*spread];
   segment(start,mid,r,level<2?trunk:twigs);segment(mid,end,r*.65,level<2?trunk:twigs);
   if(level<depth){branch(end,angle-.5-hash(key+1)*.3,length*.60,r*.46,level+1,key+3);branch(end,angle+.5+hash(key+2)*.3,length*.56,r*.42,level+1,key+8);}
  }
  for(let j=0;j<5;j++)branch([x,ground+stem*(.64+j*.045),z],j*2.399+hash(3)*6,height*.30,radius*.40,0,j*12+11);
  for(let j=0;j<9;j++){const a=j*2.399,r=width*.20*Math.sqrt(hash(j+50)),canopy=matrix([x+Math.cos(a)*r,ground+height*(.68+hash(j+60)*.17),z+Math.sin(a)*r],[width*(.22+hash(j+70)*.07),height*.16,width*.23]);(isEvergreen?evergreen:leaves).push(canopy);}

 }
 function instances(geometry,colour,matrices,parent){if(!matrices.length)return;const mesh=new THREE.InstancedMesh(geometry,new THREE.MeshStandardMaterial({color:colour,roughness:1}),matrices.length);matrices.forEach((m,i)=>mesh.setMatrixAt(i,m));mesh.computeBoundingSphere();mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);}
 instances(new THREE.CylinderGeometry(.60,1,1,8),0x685c4b,trunk,group);
 instances(new THREE.CylinderGeometry(.40,1,1,5),0x695e50,twigs,group);
 instances(new THREE.IcosahedronGeometry(1,2),0x4e6552,coniferClusters,group);
 instances(new THREE.IcosahedronGeometry(1,2),0x61704e,evergreen,group);
 instances(new THREE.SphereGeometry(1,6,4),0x506b43,palms,group);
 instances(new THREE.IcosahedronGeometry(1,1),0x6d754c,leaves,leafOn);
 leafOn.visible=false;
 return {group,stats,setLeafOn:value=>leafOn.visible=value};
}

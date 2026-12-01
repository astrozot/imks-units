import * as THREE from './vendor/three.module.js';
// Mapped positions; the missing photometry and luminaire distribution are estimates.
export function createNightLights(data,{xy,ground}){
 const group=new THREE.Group(),nearPoints=[],farPoints=[],entries=[];
 const stats={count:0,near:0,distant:0,maxDistance:0,excluded:0,colourTagged:0,heightTagged:0,localIlluminators:0};
 for(const e of data.elements){
  const t=e.tags||{};
  if(t.disused==='yes'||t['disused:highway']||t['light:lit']==='no'||t.lit==='no'){stats.excluded++;continue;}
  const [x,y]=xy(e),distance=Math.hypot(x,y);if(distance>55050)continue;
  const h=Math.max(2,Math.min(35,parseFloat(t.height)||5)),base=ground(x,y),colour=new THREE.Color(0xffd5a0);
  if(parseFloat(t.height)>0)stats.heightTagged++;
  if(t['light:colour']&&/^(#[0-9a-f]{3,6}|white|orange|yellow|warmwhite|warm_white)$/i.test(t['light:colour'])){colour.set(t['light:colour'].includes('warm')?0xffd5a0:t['light:colour']);stats.colourTagged++;}
  else if(/sodium/.test(t.lamp_type||t['light:method']||''))colour.set(0xffb34c);
  else if(/led|fluorescent/.test(t.lamp_type||t['light:method']||''))colour.set(0xe2edff);
  const entry={id:e.id,x,y,h,base,distance,colour,mount:t.lamp_mount};entries.push(entry);
  (distance<=1000?nearPoints:farPoints).push(entry);stats.count++;stats[distance<=1000?'near':'distant']++;stats.maxDistance=Math.max(stats.maxDistance,distance);
 }
 const uniforms={viewportHeight:{value:490}};
 function points(list){
  const geometry=new THREE.BufferGeometry(),positions=[],colours=[];
  for(const e of list){positions.push(e.x,e.base+e.h,-e.y);colours.push(e.colour.r,e.colour.g,e.colour.b);}
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));
  const material=new THREE.ShaderMaterial({uniforms,vertexColors:true,transparent:true,depthTest:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false,
   vertexShader:`
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float viewportHeight;
varying vec3 tint;
varying float flux;
void main(){
 vec4 mvPosition=modelViewMatrix*vec4(position,1.);float distance=length(mvPosition.xyz);
 gl_Position=projectionMatrix*mvPosition;
 // Unresolved lamps retain a small glare footprint, with declining integrated output.
 gl_PointSize=clamp(viewportHeight*(.12/max(distance,1.))*projectionMatrix[1][1]+4.,3.,24.);
 flux=exp(-distance/40000.)/(1.+pow(distance/6500.,1.55));tint=color;
 #include <logdepthbuf_vertex>
}`,
   fragmentShader:`
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 tint;
varying float flux;
void main(){
 vec2 p=gl_PointCoord*2.-1.;float r2=dot(p,p);if(r2>1.)discard;
 #include <logdepthbuf_fragment>
 float glow=exp(-r2*9.)*.45+exp(-r2*60.)*1.4;
 gl_FragColor=vec4(tint,glow*flux);
 #include <colorspace_fragment>
}`});
  const p=new THREE.Points(geometry,material);p.frustumCulled=false;p.renderOrder=10;group.add(p);return p;
 }
 const near=points(nearPoints),far=points(farPoints);
 // Real local light sources are bounded for render cost. All mapped lamp cores remain visible.
 const local=entries.filter(e=>e.distance<180).sort((a,b)=>a.distance-b.distance).slice(0,24),lighting=new THREE.Group();group.add(lighting);
 const poleMaterial=new THREE.MeshStandardMaterial({color:0x41454a,roughness:.8});
 for(const e of entries.filter(e=>e.distance<700)){
  if(e.mount==='wall')continue;
  const pole=new THREE.Mesh(new THREE.CylinderGeometry(.045,.07,e.h,5),poleMaterial);pole.position.set(e.x,e.base+e.h/2,-e.y);pole.castShadow=true;group.add(pole);
 }
 for(const e of local){
  const light=new THREE.SpotLight(e.colour,600,45,1.16,.75,2);light.position.set(e.x,e.base+e.h-.12,-e.y);light.target.position.set(e.x,e.base,-e.y);light.castShadow=stats.localIlluminators<6;light.shadow.mapSize.set(512,512);light.shadow.camera.near=.4;light.shadow.bias=-.0002;light.shadow.normalBias=.08;lighting.add(light,light.target);stats.localIlluminators++;
 }
 return {group,stats,entries,setFar:value=>{far.visible=value;},setViewport:value=>{uniforms.viewportHeight.value=value;}};
}

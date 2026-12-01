import * as THREE from './vendor/three.module.js';
import {buildingModel} from './building-model.mjs';
import {buildingMaterial} from './appearance.mjs';
import {createSurfaceModel} from './surface-model.mjs';
import {createTrees} from './tree-model.mjs';
import {createNightLights} from './night-lights.mjs';
import {horizontal} from '../../js/astro.js';
const night=new URLSearchParams(location.search).get('night')==='1';
const locationKey=new URLSearchParams(location.search).get('location')==='garibaldi'?'garibaldi':'novembre';
const place=locationKey==='garibaldi'?{name:'Piazza Garibaldi',lat:45.88495,lon:10.84195,az:260,alt:12}:{name:'Piazza III Novembre',lat:45.88472,lon:10.83960,az:60,alt:20};
document.querySelector('#place-caption').textContent=`${place.name} · ${place.lat.toFixed(5)}° N, ${place.lon.toFixed(5)}° E`;
document.querySelectorAll('[data-location]').forEach(a=>a.classList.toggle('active',a.dataset.location===locationKey));
if(locationKey==='garibaldi'){document.querySelector('[data-az="60"]').textContent='Northeast · town';document.querySelector('[data-az="260"]').textContent='West · old town';}
document.querySelector('#rocca').dataset.az=String((Math.atan2((10.84210236-place.lon)*111320*Math.cos(place.lat*Math.PI/180),(45.88438019-place.lat)*111195)*180/Math.PI+360)%360);
const {lat,lon}=place,R=Math.PI/180,t=Date.parse(night?'2026-11-25T21:00:00Z':'2026-11-25T15:30:00Z')/1000;
const tiles=new Map(),tileXY=(a,b,z)=>[(b+180)/360*2**z,(1-Math.asinh(Math.tan(a*R))/Math.PI)/2*2**z];
const xy=p=>[(p.lon-lon)*111320*Math.cos(lat*R),(p.lat-lat)*111195];
const jobs=await(await fetch('./tile-index.json')).json();
await Promise.all(jobs.map(async([z,x,y])=>{const bitmap=await createImageBitmap(await(await fetch(`./tiles/${z}-${x}-${y}.webp`)).blob(),{colorSpaceConversion:'none',premultiplyAlpha:'none'});const c=new OffscreenCanvas(512,512),g=c.getContext('2d',{willReadFrequently:true});g.drawImage(bitmap,0,0);bitmap.close();tiles.set(`${z}/${x}/${y}`,g.getImageData(0,0,512,512).data);}));
function rawSample(x,y){const a=lat+y/111195,b=lon+x/(111320*Math.cos(lat*R));for(const z of [14,12,10]){const [tx,ty]=tileXY(a,b,z),px=tx*512-.5,py=ty*512-.5,ix=Math.floor(px),iy=Math.floor(py),u=px-ix,v=py-iy;const hs=[];for(const [dx,dy] of [[0,0],[1,0],[0,1],[1,1]]){const xx=ix+dx,yy=iy+dy,p=tiles.get(`${z}/${Math.floor(xx/512)}/${Math.floor(yy/512)}`),k=((yy%512)*512+xx%512)*4;hs.push(p&&p[k+3]?p[k]*256+p[k+1]+p[k+2]/256-32768:null);}if(hs.every(h=>h!==null))return hs[0]*(1-u)*(1-v)+hs[1]*u*(1-v)+hs[2]*(1-u)*v+hs[3]*u*v;}throw Error(`Missing elevation at ${x}, ${y}`);}
// Suppress short-scale elevation bumps around mapped urban surfaces. This is
// a rendering approximation, not recovered survey-grade bare-earth geometry.
const smoothed=new Map();
function sample(x,y){
 if(Math.hypot(x,y)>900)return rawSample(x,y);
 const ix=Math.round(x/2),iy=Math.round(y/2),key=ix+','+iy;
 if(smoothed.has(key))return smoothed.get(key);
 const values=[];for(const dx of [-10,0,10])for(const dy of [-10,0,10])values.push(rawSample(ix*2+dx,iy*2+dy));
 values.sort((a,b)=>a-b);const value=values.slice(2,7).reduce((s,h)=>s+h,0)/5;smoothed.set(key,value);return value;
}
const ground=sample(0,0),eye=ground+1.7,sun=horizontal('sun',t,[lat,lon,eye]),moon=horizontal('moon',t,[lat,lon,eye]);
const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(night?0x050910:0x9da9b3,night?.000012:.000035);
const skyMaterial=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{sunDir:{value:new THREE.Vector3(Math.sin(sun.az*R)*Math.cos(sun.alt*R),Math.sin(sun.alt*R),-Math.cos(sun.az*R)*Math.cos(sun.alt*R))}},vertexShader:'varying vec3 direction;void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'precision highp float;varying vec3 direction;uniform vec3 sunDir;void main(){vec3 d=normalize(direction);float h=max(0.,d.y);vec3 c=mix(vec3(.65,.69,.72),vec3(.17,.32,.47),pow(h,.5));float glow=pow(max(0.,dot(d,sunDir)),8.);c=mix(c,vec3(.88,.68,.43),glow*.48);gl_FragColor=vec4(c,1.);}'});
if(night){skyMaterial.uniforms.sunDir.value.set(Math.sin(moon.az*R)*Math.cos(moon.alt*R),Math.sin(moon.alt*R),-Math.cos(moon.az*R)*Math.cos(moon.alt*R));skyMaterial.fragmentShader='precision highp float;varying vec3 direction;uniform vec3 sunDir;void main(){vec3 d=normalize(direction);float h=max(0.,d.y);vec3 c=mix(vec3(.016,.023,.037),vec3(.003,.007,.018),pow(h,.4));float separation=acos(clamp(dot(d,sunDir),-1.,1.));c+=vec3(.045,.055,.075)*exp(-separation*7.);c+=vec3(.65,.69,.75)*(1.-smoothstep(.0041,.0046,separation));gl_FragColor=vec4(c,1.);}';}
scene.add(new THREE.Mesh(new THREE.SphereGeometry(180000,40,24),skyMaterial));
scene.add(new THREE.HemisphereLight(0xd5e0eb,0x928372,night?.12:2.0));
// Broad sky illumination proxy: this is not another astronomical light source.
const skyFill=new THREE.DirectionalLight(0xe2e7eb,night?0:.6);skyFill.position.set(-120,260,60);skyFill.target.position.set(0,0,0);skyFill.castShadow=!night;skyFill.shadow.mapSize.set(2048,2048);Object.assign(skyFill.shadow.camera,{left:-450,right:450,top:450,bottom:-450,near:1,far:1200});skyFill.shadow.bias=-.0005;skyFill.shadow.normalBias=.15;skyFill.shadow.radius=5;scene.add(skyFill,skyFill.target);
// A local western ridge hides the low Sun. Derive its elevation from the DEM.
let solarHorizon=-90;for(let d=80;d<60000;d*=1.06){const x=Math.sin(sun.az*R)*d,y=Math.cos(sun.az*R)*d;solarHorizon=Math.max(solarHorizon,Math.atan2(sample(x,y)-eye-.87*d*d/(2*6371008.8),d)/R);}
const direct=new THREE.DirectionalLight(0xffd2a2,sun.alt>solarHorizon?2.2:.0);direct.position.copy(skyMaterial.uniforms.sunDir.value).multiplyScalar(10000);scene.add(direct);
if(night&&moon.alt>0){const moonlight=new THREE.DirectionalLight(0x9ab6e0,.18);moonlight.position.copy(skyMaterial.uniforms.sunDir.value).multiplyScalar(10000);scene.add(moonlight);}
const surfaceData=await(await fetch('./surfaces.json')).json();
const surfaces=createSurfaceModel(surfaceData,{xy,sample,eye});scene.add(surfaces.group);
const terrainMaterial=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
const terrainGrids=[];
let inner=0;for(const [extent,n] of [[1500,512],[12000,256],[60000,256]]){const ps=[],cs=[],ix=[],step=2*extent/n;for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){const x=-extent+i*step,y=-extent+j*step,raw=sample(x,y),h=surfaces.waterAt(x,y)?Math.min(raw,surfaces.waterLevel-.15):raw;ps.push(x,h-eye-.87*(x*x+y*y)/(2*6371008.8),-y);const c=new THREE.Color(h<80?0x7e877b:h<500?0x687762:h<1500?0x788174:0x989b94);cs.push(c.r,c.g,c.b);}for(let j=0;j<n;j++)for(let i=0;i<n;i++){const x=-extent+(i+.5)*step,y=-extent+(j+.5)*step;if(Math.max(Math.abs(x),Math.abs(y))<inner)continue;const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;ix.push(a,c,b,b,c,d);}const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(ps,3));g.setAttribute('color',new THREE.Float32BufferAttribute(cs,3));g.setIndex(ix);g.computeVertexNormals();const mesh=new THREE.Mesh(g,terrainMaterial);mesh.receiveShadow=true;scene.add(mesh);terrainGrids.push({extent,n,step,ps});inner=extent;}
const buildings=new THREE.Group(),estimated=new THREE.Group(),lamps=new THREE.Group();buildings.add(estimated);scene.add(buildings);scene.add(lamps);
const osm=await(await fetch('./osm.json')).json(),stats={height:0,levels:0,fallback:0,lamps:0,skipped:0,roofShapes:{},pitchedRoofs:0,estimatedRoofDimensions:0,facadeColours:0,roofColours:0};const outlines=[];
function inside(x,y,ring){let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[i],[c,d]=ring[j];if((b>y)!=(d>y)&&x<(c-a)*(y-b)/(d-b)+a)hit=!hit;}return hit;}
const parts=osm.elements.filter(e=>e.type==='way'&&e.tags['building:part']&&e.tags['building:part']!=='no');
for(const e of osm.elements){const tags=e.tags;if(!['way','relation'].includes(e.type)||tags.building==='no'||tags.building==='ruins'||tags.building==='roof'||tags.amenity==='shelter')continue;const points=e.geometry.map(xy);if(points.length<4||Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1])>.5){stats.skipped++;continue;}points.pop();if(!tags['building:part']&&parts.some(p=>{const ring=p.geometry.slice(0,-1),lat=ring.reduce((s,q)=>s+q.lat,0)/ring.length,lon=ring.reduce((s,q)=>s+q.lon,0)/ring.length;return inside(lon,lat,e.geometry.map(q=>[q.lon,q.lat]));})){stats.skipped++;continue;}
const holes=(e.holes||[]).map(r=>r.slice(0,-1).map(xy));
const model=buildingModel(points,tags,e.id,holes),{height,minHeight,mode}=model;if(minHeight>=height){stats.skipped++;continue;}stats[mode]++;
if(model.shapeMapped)stats.roofShapes[model.shape]=(stats.roofShapes[model.shape]||0)+1;
if(model.shape!=='flat')stats.pitchedRoofs++;
if(model.roofHeightEstimated)stats.estimatedRoofDimensions++;
if(model.facadeMapped)stats.facadeColours++;
if(model.roofMapped)stats.roofColours++;
const hs=points.map(([x,y])=>sample(x,y)).sort((a,b)=>a-b),base=hs[0]-eye-.3;
const group=mode==='height'?buildings:estimated;
for(const [geom,colour] of [[model.walls,model.facade],[model.roof,model.roofColour]]){
 const material=buildingMaterial(geom,colour,tags,geom===model.roof);geom.translate(0,base,0);const mesh=new THREE.Mesh(geom,material);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
 group.add(new THREE.LineSegments(new THREE.EdgesGeometry(geom,30),new THREE.LineBasicMaterial({color:0x4d5356,transparent:true,opacity:.045})));
}
outlines.push({id:e.id,type:e.type,holes,points,height,base,mode,name:tags.name,roofShape:model.shape,roofHeight:model.roofHeight,facadeMapped:model.facadeMapped,roofMapped:model.roofMapped});
}
if(!night){for(const e of osm.elements.filter(e=>e.tags.highway==='street_lamp')){const[x,y]=xy(e),h=Math.max(2,parseFloat(e.tags.height)||5);const pole=new THREE.Mesh(new THREE.CylinderGeometry(.05,.07,h,5),new THREE.MeshLambertMaterial({color:0x4c5559}));pole.position.set(x,sample(x,y)-eye+h/2,-y);lamps.add(pole);const light=new THREE.Mesh(new THREE.SphereGeometry(.18,6,4),new THREE.MeshBasicMaterial({color:sun.alt<0?0xffdc9a:0xd4d5ce}));light.position.set(x,sample(x,y)-eye+h,-y);lamps.add(light);stats.lamps++;}
}
// Anchor lamp bases on the same piecewise-linear terrain that is displayed.
function renderedGround(x,y){const g=terrainGrids.find(g=>Math.max(Math.abs(x),Math.abs(y))<g.extent);if(!g)throw Error('Lamp outside terrain');const {extent,n,step,ps}=g,fx=(x+extent)/step,fy=(y+extent)/step,i=Math.floor(fx),j=Math.floor(fy),u=fx-i,v=fy-j,k=j*(n+1)+i,A=ps[k*3+1],B=ps[(k+1)*3+1],C=ps[(k+n+1)*3+1],D=ps[(k+n+2)*3+1];return u+v<=1?A+(B-A)*u+(C-A)*v:D+(C-D)*(1-u)+(B-D)*(1-v);}
let nightLighting=null,lightsOn=true,farLights=true;
if(night){const lampData=await(await fetch('./night-lamps.json')).json();nightLighting=createNightLights(lampData,{xy,ground:renderedGround});scene.add(nightLighting.group);stats.lamps=nightLighting.stats.count;stats.nightLights=nightLighting.stats;surfaces.group.traverse(o=>{if(o.material?.emissiveIntensity)o.material.emissiveIntensity=.015;});}
const treeData=await(await fetch('./trees.json')).json();
const treeModel=createTrees(treeData.elements,{xy,sample,eye});scene.add(treeModel.group);stats.trees=treeModel.stats;stats.surfaces=surfaces.stats;let showTrees=true,leafOn=false;
const containsObserver=outlines.filter(e=>inside(0,0,e.points)&&!e.holes.some(r=>inside(0,0,r)));if(containsObserver.length)throw Error('Chosen viewpoint lies inside OSM building '+containsObserver.map(e=>e.id));
const canvases=[document.querySelector('#before'),document.querySelector('#after')],renderers=canvases.map(canvas=>new THREE.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true,logarithmicDepthBuffer:true}));renderers.forEach(r=>{r.shadowMap.enabled=true;r.shadowMap.type=THREE.PCFSoftShadowMap;r.setPixelRatio(window.devicePixelRatio);r.outputColorSpace=THREE.SRGBColorSpace;r.toneMapping=THREE.ACESFilmicToneMapping;r.toneMappingExposure=night?1.6:1.05;});
const camera=new THREE.PerspectiveCamera(65,1,.15,250000);let az=night?180:place.az,alt=night?0:place.alt,showEstimates=true,overview=false,highView=false;
function draw(){document.querySelector('#overview').classList.toggle('active',overview);document.querySelector('#eye-caption').textContent=(overview||highView)?'Inspection camera · '+(eye+140).toFixed(1)+' m model elevation':'Eye 1.7 m above sampled terrain · clear-sky approximation';camera.position.set(0,0,0);camera.lookAt(Math.sin(az*R)*Math.cos(alt*R),Math.sin(alt*R),-Math.cos(az*R)*Math.cos(alt*R));if(highView){camera.position.set(0,140,0);camera.lookAt(Math.sin(az*R)*Math.cos(alt*R)*1000,140+Math.sin(alt*R)*1000,-Math.cos(az*R)*Math.cos(alt*R)*1000);}if(overview){camera.position.set(100,140,-80);camera.lookAt(160,15,-275);}for(let i=0;i<2;i++){const c=canvases[i],w=c.clientWidth,h=c.clientHeight;renderers[i].setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();buildings.visible=!!i;estimated.visible=showEstimates;lamps.visible=!!i;if(nightLighting){nightLighting.group.visible=lightsOn;nightLighting.setFar(farLights);}treeModel.group.visible=!!i&&showTrees;nightLighting?.setViewport(h*renderers[i].getPixelRatio());renderers[i].render(scene,camera);}document.querySelector('#status').textContent=overview?'Elevated inspection · mapped roofs':`Bearing ${((az%360)+360)%360|0}° · elevation ${alt.toFixed(0)}°`;}
document.querySelectorAll('[data-az]').forEach(b=>b.onclick=()=>{overview=false;highView=false;az=Number(b.dataset.az);alt=az===180?5:az===60?20:12;document.querySelectorAll('[data-az]').forEach(x=>x.classList.toggle('active',x===b));draw();});
document.querySelector('#overview').onclick=()=>{overview=true;highView=false;document.querySelectorAll('[data-az]').forEach(b=>b.classList.remove('active'));draw();};
document.querySelector('#trees').onclick=e=>{showTrees=!showTrees;e.target.textContent=`Trees: ${showTrees?'on':'off'}`;draw();};
document.querySelector('#foliage').onclick=e=>{leafOn=!leafOn;treeModel.setLeafOn(leafOn);e.target.textContent=leafOn?'Foliage: leaf-on comparison':'Foliage: November';draw();};
document.querySelector('#estimate').onclick=e=>{showEstimates=!showEstimates;e.target.textContent=`Estimated heights: ${showEstimates?'on':'off'}`;draw();};
for(const c of canvases){let drag=null;c.onpointerdown=e=>{drag=[e.clientX,e.clientY,az,alt];c.setPointerCapture(e.pointerId);};c.onpointermove=e=>{if(drag){overview=false;highView=false;az=drag[2]-(e.clientX-drag[0])*.10;alt=Math.max(-30,Math.min(80,drag[3]+(e.clientY-drag[1])*.10));draw();}};c.onpointerup=()=>drag=null;c.onwheel=e=>{e.preventDefault();camera.fov=Math.max(25,Math.min(100,camera.fov+e.deltaY*.03));draw();};}
document.querySelectorAll('[data-az]').forEach(b=>b.classList.toggle('active',Number(b.dataset.az)===az));
window.onresize=draw;draw();
document.querySelector('#counts').textContent=`${stats.height+stats.levels+stats.fallback} buildings · ${stats.lamps} lamps · ${stats.trees.count} trees`;
document.querySelector('#heights').textContent=`${stats.height} recorded height · ${stats.levels} estimated from floors · ${stats.fallback} fallback heights. Grey poles mark mapped lamps; no assumed operating schedule.`;
document.querySelector('#roof-data').textContent=`${stats.pitchedRoofs} shaped roofs · ${stats.facadeColours} mapped façade colours · ${stats.roofColours} mapped roof colours. ${stats.estimatedRoofDimensions} roof heights estimated; untagged shapes stay flat. Other colours, window layouts and textures are generated approximations.`;
document.querySelector('#sun').textContent=`Sun ${sun.alt.toFixed(1)}° high · bearing ${sun.az.toFixed(1)}°`;
document.querySelector('#surface-data').textContent='Mapped OSM paving, grass and road areas; full Lake Garda outline. Stone, plaster, window and roof textures are generated, not photographs. Road widths without tags are estimated; lighting is approximate.';
document.querySelector('#tree-data').textContent=`Mapped tree positions; ${stats.trees.heightTagged} recorded heights and ${stats.trees.crownTagged} recorded crown widths. Other dimensions are estimates. November branches are assumed for unclassified/broadleaf trees; needle trees, tagged evergreens and palms keep foliage.`;
window.preview={place,night,moon,nightLighting,setLights:v=>{lightsOn=v;draw();},setFarLights:v=>{farLights=v;draw();},setTrees:v=>{showTrees=v;draw();},overview:()=>{overview=true;draw();},outlines,sample,rawSample,ready:true,stats,ground,eye,sun,solarHorizon,containsObserver,look:(bearing,elevation=12)=>{overview=false;highView=false;az=bearing;alt=elevation;document.querySelectorAll("[data-az]").forEach(b=>b.classList.toggle("active",Number(b.dataset.az)===bearing));draw();},setEstimates:v=>{showEstimates=v;draw();},renderers};
console.log(JSON.stringify({stats,ground,eye,sun,solarHorizon}));

if(new URLSearchParams(location.search).get('view')==='rocca')document.querySelector('#rocca').click();

if(night){
 document.title='Riva del Garda · night lights';
 document.querySelector('h1').textContent='Riva del Garda, after dark';
 document.querySelector('header>div>p').textContent='25 November 2026 · 22:00 CET / 21:00 UTC';
 document.querySelector('.eyebrow').textContent='COELUM RESEARCH / NIGHT LIGHTS';
 document.querySelectorAll('[data-location]').forEach(a=>a.href='?location='+a.dataset.location+'&night=1');
 document.querySelectorAll('.caption')[0].textContent='Mapped lamps on terrain and surfaces, with buildings and trees hidden. Same lights, camera and time.';
 document.querySelectorAll('.caption')[1].textContent='Same lamps, with local buildings and trees occluding them. Drag to look around; South looks across the lake.';
 document.querySelectorAll('.label')[0].textContent='01 / LIGHTS WITHOUT LOCAL OBSTRUCTIONS';
 document.querySelectorAll('.label')[1].textContent='02 / LIGHTS WITH BUILDINGS + TREES';
 document.querySelector('#heights').textContent='Mapped street lamps within 55 km; all assumed on except explicit disused/unlit lamps. Heights, output and colours use estimates where absent.';
 document.querySelector('#sun').textContent=`Sun ${sun.alt.toFixed(1)}° · Moon ${moon.alt.toFixed(1)}°`;
 document.querySelector('#sun').nextElementSibling.textContent='Dim sky fill and approximate moonlight. Nearby lamps illuminate surfaces and cast shadows; distant lamps are fading points of light.';
 const info=document.createElement('div');info.innerHTML='<strong>Street lights out to 55 km</strong><p id="night-data"></p>';document.querySelector('.facts').append(info);
 document.querySelector('#night-data').textContent=`${stats.nightLights.near} lamps within 1 km · ${stats.nightLights.distant} beyond 1 km · furthest ${(stats.nightLights.maxDistance/1000).toFixed(1)} km. Only mapped lamp nodes: dark gaps can mean missing data. Far buildings, reflections and atmospheric skyglow are not reconstructed. Brightness is illustrative, not measured.`;
 for(const [id,text,action] of [['lights','Street lights: on',()=>{lightsOn=!lightsOn;return 'Street lights: '+(lightsOn?'on':'off');}],['far-lights','Beyond 1 km: on',()=>{farLights=!farLights;return 'Beyond 1 km: '+(farLights?'on':'off');}]]){const b=document.createElement('button');b.id=id;b.textContent=text;b.onclick=()=>{b.textContent=action();draw();};document.querySelector('nav').insertBefore(b,document.querySelector('#status'));}
 const b=document.createElement('button');b.id='lake-lights';b.textContent='Distant lights · elevated';b.onclick=()=>{overview=false;highView=true;az=90;alt=-2;camera.fov=55;draw();};document.querySelector('nav').insertBefore(b,document.querySelector('#status'));
}

if(night&&new URLSearchParams(location.search).get('view')==='lake')document.querySelector('#lake-lights').click();

import * as THREE from './vendor/three.module.js';
// Procedural visual detail. These textures are generated, not site photographs.
function canvas(size=512){const c=document.createElement('canvas');c.width=c.height=size;return c;}
function texture(c,metres=1){const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;t.userData.metres=metres;return t;}
let seed=37;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function noise(g,size,strength=12){const img=g.getImageData(0,0,size,size);for(let i=0;i<img.data.length;i+=4){const d=(rand()-.5)*strength;for(let k=0;k<3;k++)img.data[i+k]+=d;}g.putImageData(img,0,0);}
function facade(stone=false){const c=canvas(),g=c.getContext('2d');g.fillStyle=stone?'#bbb8af':'#eeeae2';g.fillRect(0,0,512,512);if(stone){for(let j=0;j<16;j++)for(let i=-1;i<8;i++){const x=(i+j%2*.5)*72,y=j*32;g.fillStyle=`rgb(${150+rand()*35},${149+rand()*30},${140+rand()*27})`;g.fillRect(x+1,y+1,70,30);}}noise(g,512,14);const x=stone?212:150,y=stone?148:92,w=stone?88:190,h=stone?180:286;g.fillStyle='#96948b';g.fillRect(x-10,y-9,w+20,h+24);g.fillStyle='#292d2d';g.fillRect(x,y,w,h);g.fillStyle='#637174';g.fillRect(x+7,y+7,w/2-12,h-14);g.fillStyle='#4b5f66';g.fillRect(x+w/2+4,y+7,w/2-12,h-14);g.fillStyle='#b7b6aa';g.fillRect(x+w/2-3,y,6,h);g.fillRect(x,y+h*.5,w,5);g.fillStyle='#d0ccc1';g.fillRect(x-15,y+h+4,w+30,13);if(!stone){g.fillStyle='#727e71';g.fillRect(x-55,y-2,39,h+5);g.fillRect(x+w+17,y-2,39,h+5);g.strokeStyle='#586653';g.lineWidth=3;for(let yy=y+10;yy<y+h;yy+=11){g.beginPath();g.moveTo(x-52,yy);g.lineTo(x-20,yy);g.moveTo(x+w+19,yy);g.lineTo(x+w+52,yy);g.stroke();}}return texture(c,stone?4:3.2);}
function paving(){const c=canvas(),g=c.getContext('2d');g.fillStyle='#79796f';g.fillRect(0,0,512,512);for(let row=0;row<16;row++)for(let col=-1;col<12;col++){const x=col*48+(row%2)*24,y=row*32,v=165+rand()*35;g.fillStyle=`rgb(${v+7},${v+3},${v-4})`;g.fillRect(x+1,y+1,46,30);g.strokeStyle='#c9c5ba';g.lineWidth=1;g.strokeRect(x+2,y+2,44,28);}noise(g,512,15);return texture(c,2.4);}
function roofing(){const c=canvas(),g=c.getContext('2d');g.fillStyle='#a9a49b';g.fillRect(0,0,512,512);for(let row=0;row<16;row++)for(let col=-1;col<10;col++){const x=col*57+(row%2)*28,y=row*32,v=175+rand()*35;g.fillStyle=`rgb(${v},${v-5},${v-12})`;g.fillRect(x,y,55,30);g.fillStyle='#85817b';g.fillRect(x+1,y+27,55,4);g.fillStyle='#d0c8b8';g.fillRect(x+1,y,3,27);}noise(g,512,14);return texture(c,2.5);}
function grain(colour,metres){const c=canvas(),g=c.getContext('2d');g.fillStyle=colour;g.fillRect(0,0,512,512);noise(g,512,26);return texture(c,metres);}
const maps={facade:facade(),stone:facade(true),paving:paving(),roof:roofing(),grass:grain('#8b9672',4),road:grain('#a4a3a0',3),water:grain('#bbd0d5',12)};
export function buildingMaterial(geom,colour,tags,roof=false){
 const stone=tags.historic==='castle'||tags['building:material']==='stone',map=roof?maps.roof:stone?maps.stone:maps.facade;
 const pos=geom.attributes.position,uv=[];
 for(let i=0;i<pos.count;i+=3){const a=new THREE.Vector3().fromBufferAttribute(pos,i),b=new THREE.Vector3().fromBufferAttribute(pos,i+1),c=new THREE.Vector3().fromBufferAttribute(pos,i+2);const normal=b.clone().sub(a).cross(c.clone().sub(a)).normalize(),tangent=new THREE.Vector3(normal.z,0,-normal.x).normalize();for(const p of [a,b,c]){if(roof)uv.push(p.x/map.userData.metres,p.z/map.userData.metres);else uv.push(p.dot(tangent)/map.userData.metres,p.y/map.userData.metres);}}
 geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
 return new THREE.MeshStandardMaterial({color:colour,map,roughness:roof?.86:.96,side:THREE.DoubleSide,bumpMap:roof?map:null,bumpScale:roof?.025:0});
}
export function groundMaterial(kind){
 const map=maps[kind]||maps.paving;
 if(kind==='water'||kind==='lake')return new THREE.MeshPhongMaterial({color:0x66838d,specular:0x9db4bd,shininess:70,emissive:0x1b323b,emissiveIntensity:.25,side:THREE.DoubleSide});
 return new THREE.MeshStandardMaterial({color:kind==='grass'?0x7b8864:kind==='road'?0x8a8b89:0xd6cfc2,map,roughness:1,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
}
export function materialMetres(kind){return (maps[kind]||maps.paving).userData.metres;}

// Moon glitter on water in twilight, while the Sun is still the light: it
// shows on open water, and a ridge between the water and the Moon removes it
// (the shadow maps follow the Sun, so the Moon's terrain shadow is marched
// per pixel). No external imagery or elevation provider is used.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let type;
for(const name of [process.env.PLAYWRIGHT&&path.join(process.env.PLAYWRIGHT,'index.mjs'),'playwright-core','playwright'].filter(Boolean)){try{type=(await import(name))[process.env.TERRAIN_BROWSER||'chromium'];break;}catch{}}
if(!type)throw new Error('Playwright required');
const root=fileURLToPath(new URL('../',import.meta.url)),server=http.createServer((req,res)=>{
 const name=path.join(root,new URL(req.url,'http://localhost').pathname);
 if(!name.startsWith(root)||!fs.existsSync(name)||fs.statSync(name).isDirectory()){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'content-type':name.endsWith('.js')?'text/javascript':'text/html'});fs.createReadStream(name).pipe(res);
});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await type.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
try{
 const page=await browser.newPage({viewport:{width:900,height:600}});await page.goto(`http://127.0.0.1:${server.address().port}/coelum/index.html`);
 const results=await page.evaluate(async()=>{
  const{createTerrainRenderer}=await import('/js/terrainrender.js'),{lookAt}=await import('/js/coelum.js'),{makeRing}=await import('/js/terrainmesh.js');
  const metres=111194.9,c=document.createElement('canvas'),r=createTerrainRenderer(c);
  const pixels=()=>{const g=c.getContext('webgl2'),p=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p);return p;};
  // A lake 2 m below the eye; optionally a 300 m east-west ridge 1 km north,
  // between the water and a Moon 5° up due north.
  const lake=ridge=>{const ring=makeRing({place:[0,0,0],sample:(lat)=>ridge?Math.max(-2,300*Math.exp(-(((lat*metres-1000)/120)**2))-2):-2,extent:4000,divisions:128,gridSize:1024});ring.water={size:64,levels:new Float32Array(64*64).fill(-2)};return ring;};
  const out={};
  for(const ridge of [false,true]){
   r.setMeshes([lake(ridge)]);
   const view={W:600,H:400,radius:500,rotation:lookAt(0,-8),sun:{az:200,alt:-5},flux:0,exposure:8,nearField:2,shadows:true,eyeElevation:0};
   r.draw({...view,moon:{az:0,alt:-30,phase:0}});const dark=pixels();
   r.draw({...view,moon:{az:0,alt:5,phase:0}});const lit=pixels();
   // Water only: the lower half of the frame (rows are bottom-up).
   let max=0,sum=0;
   for(let y=0;y<c.height/2;y++)for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4;if(!lit[i+3])continue;for(let k=0;k<3;k++){const d=lit[i+k]-dark[i+k];max=Math.max(max,d);sum+=Math.max(0,d);}}
   out[ridge?'ridge':'open']={max,sum};
  }
  // The Sun's glitter on a sea 2 m below the eye, the Sun due north: with
  // its centre on the sea horizon (dip 0.042°) the sea nearer than the
  // horizon is below the centre's local horizon, yet the upper half of the
  // disc still lights it: a column of glitter. Fully set (-0.6°) only the
  // sky's own brightening toward the Sun remains.
  const sea=()=>{const ring=makeRing({place:[0,0,0],sample:()=>-2,extent:8000,divisions:128,gridSize:1024});ring.water={size:64,levels:new Float32Array(64*64).fill(-2)};return ring;};
  r.setMeshes([sea()]);
  for(const [name,alt] of [['halfSet',-0.042],['set',-0.6]]){
   r.draw({W:600,H:400,radius:3000,rotation:lookAt(0,-0.6),sun:{az:0,alt},moon:{az:180,alt:-30,phase:0},flux:0,exposure:1,nearField:2,shadows:true,eyeElevation:0,refraction:0.13});
   // Sea just below the horizon (rows 175-240 from the top; readPixels rows
   // are bottom-up): the centre column's excess over the mean of ±100 px.
   const p=pixels(),at=(x,y)=>{const i=((c.height-1-y)*c.width+x)*4;return p[i]+p[i+1]+p[i+2];};
   let column=0,side=0;
   for(let y=175;y<240;y++){column+=at(300,y);side+=(at(200,y)+at(400,y))/2;}
   // The column's width just below the horizon (rows 190-215): each point of
   // the disc lays its own glitter, so it is about as wide as the disc
   // (radius·0.0093/2 ≈ 14 px), not the facets' thread (~5 px). Median
   // over the rows: resolved waves break up a few.
   const widths=[];
   for(let y=190;y<216;y++){const base=(at(150,y)+at(450,y))/2,ex=[];for(let x=200;x<=400;x++)ex.push(at(x,y)-base);const m=Math.max(...ex);widths.push(ex.filter(v=>v>m/2).length);}
   out[name]={excess:(column-side)/65,width:widths.sort((a,b)=>a-b)[13]};
  }
  return out;
 });
 assert.ok(results.halfSet.excess>1.8*Math.max(1,results.set.excess)&&results.halfSet.excess>8,`A half-set Sun still glitters on the sea: ${JSON.stringify(results)}`);
 assert.ok(results.halfSet.width>=10,`A half-set Sun's glitter is as wide as its disc, not a thread: ${JSON.stringify(results)}`);
 assert.ok(results.open.max>=8,`Moon glitter shows on open water in twilight: ${JSON.stringify(results)}`);
 assert.ok(results.ridge.max<=2&&results.ridge.sum<results.open.sum*0.02,`A ridge hiding the Moon removes its glitter: ${JSON.stringify(results)}`);
 console.log('Water glitter browser: twilight Moon glitter on open water, removed by a ridge hiding the Moon; a half-set Sun glitters on the sea, as wide as its disc', JSON.stringify(results));
}finally{await browser.close();server.close();}

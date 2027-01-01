// Buildings hide the town lights behind them (js/nightlights.js, drawn by
// js/terrainrender.js): from the street, not from above them, and not for an
// eye that stands on their outline. No external data is used.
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
 const page=await browser.newPage({viewport:{width:700,height:500}});await page.goto(`http://127.0.0.1:${server.address().port}/coelum/index.html`);
 const out=await page.evaluate(async()=>{
  const{createTerrainRenderer}=await import('/js/terrainrender.js'),{lookAt}=await import('/js/coelum.js'),{makeRing}=await import('/js/terrainmesh.js'),{createSky}=await import('/terra/sky.js');
  const c=document.createElement('canvas'),r=createTerrainRenderer(c),sky=createSky();r.setMeshes([makeRing({place:[0,0,0],sample:()=>-2,extent:4000,divisions:64,gridSize:256})]);
  sky.update(new Date('2026-12-21T22:00:00Z'),[0,0],0,null,null,null);const physical=sky.lighting().physical;
  // A window 6 m up, 1000 m north, facing south: no light on the ground.
  const light=Float32Array.from([0,1000,4,5000,0,Math.PI,0,0]);
  // A box around (x, y), walls facing out.
  const box=(x,y,w,top)=>{const p=[x-w,y-w,x-w,y+w,x+w,y+w,x+w,y-w],o=[];for(let k=0;k<8;k+=2)o.push(p[k],p[k+1],p[(k+2)%8],p[(k+3)%8],-7,top,-2,-2,0,0,0,0,0,0,0,0);return{walls:Float32Array.from(o),reach:4000,mapped:true};};
  const seen=(town,lift=0,az=0)=>{r.setLights(light,town);const i=r.draw({W:600,H:400,radius:500,rotation:lookAt(az,0),sun:{az:0,alt:-40},moon:{az:0,alt:-40,phase:0},flux:0,exposure:1,nearField:0,shadows:false,eyeElevation:lift,lift,sky:{physical,zenith:[.1,.3,.7],horizon:[.6,.7,.9]},windows:.012});
   const g=c.getContext('webgl2'),p=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p);let n=0;for(let k=0;k<p.length;k+=4)if(p[k]>60&&(az||Math.abs(k/4%c.width-c.width/2)<20))n++;return{n,error:i.glError||g.getError()};};
  // Pixels of the sky that buildings cover, all round.
  const covered=town=>{let n=0,error=0;for(const az of [0,90,180,270]){const shot=t=>{r.setLights(light,t);const i=r.draw({W:300,H:200,radius:250,rotation:lookAt(az,20),sun:{az:0,alt:-40},moon:{az:0,alt:-40,phase:0},flux:0,exposure:1,nearField:0,shadows:false,eyeElevation:0,lift:0,sky:{physical,zenith:[.1,.3,.7],horizon:[.6,.7,.9]},windows:.012});error||=i.glError;const g=c.getContext('webgl2'),p=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p);return p;};const a=shot(null),b=shot(town);for(let k=3;k<a.length;k+=4)if(Math.abs(a[k]-b[k])>20)n++;}return{n,error};};
  // The front of a house 30 m away: windows, more lit in the evening.
  const front=(windows,alt=-40)=>{r.setLights(light,box(0,50,20,14));r.draw({W:600,H:400,radius:500,rotation:lookAt(0,5),sun:{az:180,alt},moon:{az:0,alt:-40,phase:0},flux:0,exposure:1,nearField:0,shadows:false,eyeElevation:0,lift:0,sky:{physical,zenith:[.1,.3,.7],horizon:[.6,.7,.9]},windows});
   const g=c.getContext('webgl2'),p=new Uint8Array(4),at=(x,z)=>{const q=[x,30,z],v=lookAt(0,5),d=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],R=v.slice(0,3),U=v.slice(3,6),F=v.slice(6,9),w=Math.hypot(...q)+d(q,F);g.readPixels(Math.round((.5-500*d(q,R)/w/600)*c.width),Math.round((.5+500*d(q,U)/w/400)*c.height),1,1,g.RGBA,g.UNSIGNED_BYTE,p);return p[0]+p[1]+p[2];};
   // The windows' middles, beside the bar: rows from the eaves down.
   const columns=Math.floor(40/2.8),gap=40/columns;let n=0;for(let row=0;row<3;row++)for(let k=0;k<columns;k++)if(at(-20+(k+.5)*gap+.25,14-.4-row*3.3-1.45)>90)n++;return n;};
  // What is shown when: a house to the north under the Sun and at night.
  const shown=(alt,options)=>{r.setLights(light,box(0,50,20,14));const i=r.draw({W:600,H:400,radius:500,rotation:lookAt(0,5),sun:{az:180,alt},moon:{az:0,alt:-40,phase:0},flux:0,exposure:1,nearField:0,shadows:false,eyeElevation:0,lift:0,windows:.9,...options});
   const g=c.getContext('webgl2'),wall=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,wall);
   let sum=0;for(let k=0;k<wall.length;k+=4)sum+=wall[k];return{houses:i.houses,sum,error:i.glError||g.getError()};};
  const when={};for(const [name,alt,options] of [['day',40,{}],['dayAlways',40,{buildings:'always'}],['night',-40,{}],['nightOff',-40,{buildings:'off'}],['dark',-40,{lights:false}],['darkOff',-40,{lights:false,buildings:'off'}]])when[name]=shown(alt,options);
  // The rain's haze takes a house where it is, not where the sky behind is.
  const wallUnder=extra=>{r.setLights(null,box(0,50,45,60));r.draw({W:600,H:400,radius:500,rotation:lookAt(0,20),sun:{az:180,alt:40},moon:{az:0,alt:-40,phase:0},flux:0,exposure:1,nearField:0,shadows:false,eyeElevation:0,lift:0,buildings:'always',...extra});const g=c.getContext('webgl2'),p=new Uint8Array(4);g.readPixels(Math.round(c.width/2)+3,Math.round(c.height/2)+3,1,1,g.RGBA,g.UNSIGNED_BYTE,p);return[...p.slice(0,3)];};
  const veil={clear:wallUnder({}),rain:wallUnder({precipitation:{active:true,visibility:3000}})};
  // The shadow of a house 60 m north, the Sun in the south at 40°: on the
  // ground behind it, on a house there, and nowhere else.
  const shade=(options={},alt=40)=>{const a=box(0,60,10,14),b=box(0,100,8,14),town={...a,walls:Float32Array.from([...a.walls,...b.walls])};r.setLights(null,town);const R=lookAt(0,-40),i=r.draw({W:600,H:400,radius:400,rotation:R,sun:{az:180,alt},moon:{az:180,alt:-40,phase:0},flux:0,exposure:1,nearField:0,shadows:true,eyeElevation:70,lift:70,buildings:'always',...options});
   const g=c.getContext('webgl2'),p=new Uint8Array(4),d=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],at=q=>{const w=Math.hypot(...q)+d(q,R.slice(6,9));g.readPixels(Math.round((.5-400*d(q,R.slice(0,3))/w/300)*c.width/2+c.width/4),Math.round((.5+400*d(q,R.slice(3,6))/w/200)*c.height/2+c.height/4),1,1,g.RGBA,g.UNSIGNED_BYTE,p);return p[0]+p[1]+p[2];};
   return{behind:at([0,80,-72]),beside:at([30,80,-72]),before:at([0,44,-72]),error:i.glError||g.getError()};};
  const shadow={day:shade(),off:shade({shadows:false}),hidden:shade({buildings:'off'}),low:shade({},.3)};
  // Zoomed in, the edge of a house 300 m away is where it belongs, to a pixel
  // or two (the maps around the eye have 12 there).
  const edge=(()=>{r.setLights(null,box(0,310,10,20));const i=r.draw({W:600,H:400,radius:8000,rotation:lookAt(0,1),sun:{az:180,alt:40},moon:{az:0,alt:-40,phase:0},flux:0,exposure:1,nearField:0,shadows:false,eyeElevation:0,lift:0,buildings:'always'});
   const g=c.getContext('webgl2'),k=c.width/600,x=8000*Math.tan(Math.atan(10/300)/2),line=new Uint8Array(4*c.width);g.readPixels(0,Math.round(c.height/2),c.width,1,g.RGBA,g.UNSIGNED_BYTE,line);const at=x=>line[4*Math.round((300+x)*k)];
   return{out:at(x+3)-at(x+8),across:Math.abs(at(x+3)-at(x-3)),error:i.glError||g.getError()};})();
  // A sodium lamp near by, against the open sky, as Aer shows it: brightened 2.6 times.
  const glow=(()=>{r.setLights(Float32Array.from([0,40,8,120,0,-2,0,0]),null);const i=r.draw({W:600,H:400,radius:500,rotation:lookAt(0,10),sun:{az:0,alt:-40},moon:{az:0,alt:-40,phase:0},flux:0,exposure:2,nearField:0,shadows:false,eyeElevation:0,lift:0,brightened:2.6,sky:{physical,zenith:[.1,.3,.7],horizon:[.6,.7,.9]},windows:.5});
   const g=c.getContext('webgl2'),p=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p);let n=0,green=0,bright=0;
   for(let k=0;k<p.length;k+=4)if(p[k]>20&&p[k+3]>30&&p[k+3]<255){n++;const[R,G]=[p[k],p[k+1]].map(v=>Math.min(255,v*2.6));if(G>R*.8)green++;}else if(p[k+3]===255&&p[k]*2.6>240)bright++;return{n,green,bright,error:i.glError};})();
  // The ground a street lamp lights, when a house that is not shown hides the lamp.
  const ground=town=>{r.setLights(Float32Array.from([0,60,6,120,0,-1,0,0]),town);const i=r.draw({W:600,H:400,radius:500,rotation:lookAt(0,-5),sun:{az:0,alt:-40},moon:{az:0,alt:-40,phase:0},flux:0,exposure:2,nearField:0,shadows:false,eyeElevation:0,lift:0,brightened:2.6,buildings:'off',sky:{physical,zenith:[.1,.3,.7],horizon:[.6,.7,.9]},windows:.5});
   const g=c.getContext('webgl2'),p=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p);let n=0;for(let k=0;k<p.length;k+=4)if(p[k]>12)n++;return{n,error:i.glError};};
  const orphan={open:ground(null),hidden:ground(box(0,30,5,14))};
  // A house with eaves, from inside (1 m from its wall: none of it shows) and
  // from under them.
  const{nightBuildings,ROOF_VALUES}=await import('/js/nightlights.js'),mesh=makeRing({place:[0,0,0],sample:()=>-2,extent:4000,divisions:64,gridSize:256}),eaves={};
  for(const [name,x] of [['inside',-1],['under',.25]]){const ring=[x,-9,x,9,x+14,9,x+14,-9],town=nightBuildings({place:[45.9,10.8],meshes:[mesh],lamps:{extent:4000,points:new Float32Array(),windows:new Float32Array(),buildings:Float32Array.from([4,8,0,...ring])}});
   eaves[name]={...covered(town),undersides:town.roofs.filter((v,k)=>k%ROOF_VALUES===3&&v<-town.walls.length/16).length};}
  return{eaves,orphan,glow,edge,shadow,when,veil,open:seen(null),behind:seen(box(0,100,10,10)),aside:seen(box(40,100,10,10)),above:seen(box(0,100,10,10),30),low:seen(box(0,100,10,-1)),inside:seen(box(3,2,10,10)),own:seen(box(0,1010,10,10)),turned:seen(box(0,100,10,10),0,20),torn:covered({walls:Float32Array.from([5,-20,-4000,-20,-7,.0001,-2,-2,0,0,0,0,0,0,0,0]),reach:4000,mapped:true}),rooms:{evening:front(.6),night:front(.05),error:0}};
 });
 console.log(JSON.stringify(out));
 const{eaves,orphan,glow,edge,shadow,when,veil}=out;delete out.eaves;delete out.orphan;delete out.glow;delete out.edge;delete out.shadow;delete out.when;delete out.veil;
 assert(veil.clear.every((v,k)=>Math.abs(v-veil.rain[k])<12),`rain hazes a house by its own distance (${JSON.stringify(veil)})`);
 assert(shadow.day.behind<shadow.day.beside*.8&&Math.abs(shadow.day.before-shadow.day.beside)<25,`a house's shadow falls behind it (${JSON.stringify(shadow)})`);
 assert(eaves.inside.undersides>0&&eaves.inside.n===0&&eaves.under.n>1000&&!eaves.inside.error&&!eaves.under.error,`the eaves of a house go with its walls for an eye inside (${JSON.stringify(eaves)})`);
 for(const k of ['off','hidden'])assert(Math.abs(shadow[k].behind-shadow[k].beside)<25,`no shadow (${k}, ${JSON.stringify(shadow[k])})`);
 assert(Math.abs(edge.out)<6&&edge.across>15&&!edge.error,`sharp when zoomed in (${JSON.stringify(edge)})`);
 assert(orphan.open.n>100&&orphan.hidden.n===0&&!orphan.open.error&&!orphan.hidden.error,`no light on the ground without its lamp (${JSON.stringify(orphan)})`);
 assert(glow.n>50&&glow.green===0&&glow.bright>0&&!glow.error,`a sodium lamp's glow over the sky is orange (${JSON.stringify(glow)})`);
 for(const v of [...Object.values(shadow),...Object.values(out),...Object.values(when)])assert.equal(v.error,0);
 assert.deepEqual(Object.entries(when).filter(([,v])=>v.houses).map(([k])=>k),['dayAlways','night','dark'],'when buildings show');
 assert(Math.abs(when.dayAlways.sum/when.day.sum-1)>.02,'a building by day changes the picture');
 assert(when.dark.sum<when.night.sum*.7,`without lights no windows are lit (${when.dark.sum}, ${when.night.sum})`);
 assert(out.open.n>0,'the light shows');
 for(const k of ['behind','turned'])assert.equal(out[k].n,0,`hidden (${k})`);
 for(const k of ['aside','above','low','inside','own'])assert(out[k].n>0,`seen (${k})`);
 for(const k of ['aside','low'])assert.equal(out[k].n,out.open.n,`nothing dimmed where no building is (${k})`);
 assert(out.torn.n<20,`a wall ending at eye level is not torn over the sky (${out.torn.n})`);
 assert(out.rooms.evening>=6&&out.rooms.evening<30,`some rooms lit in the evening (${out.rooms.evening} of 42)`);
 assert(out.rooms.night<out.rooms.evening/2,`few at night (${out.rooms.night})`);
}finally{await browser.close();server.close();}

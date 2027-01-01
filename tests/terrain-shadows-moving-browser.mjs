// Shadows while the light keeps moving (time that plays): they follow it within
// a few frames however slow the device, look like the full ones where the view
// shows, and give way to those once the light rests. PLAYWRIGHT and CHROME as
// terrain-shadows-browser.mjs.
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
  const m=111194.9,hills=(lat,lon)=>{const d=Math.hypot(lat*m,lon*m);return -60+Math.min(1,d/900)*(380*Math.sin(lat*m/420+.4)*Math.cos(lon*m/510)+110*Math.sin(lon*m/170+lat*m/230));};
  const meshes=()=>[makeRing({place:[0,0,0],sample:hills,extent:1000,divisions:64,gridSize:256}),makeRing({place:[0,0,0],sample:hills,extent:4000,inner:1000,divisions:64,gridSize:512})];
  const make=()=>{const c=document.createElement('canvas'),r=createTerrainRenderer(c);r.setMeshes(meshes());return{c,r};},full=make(),play=make();
  const pixels=({c})=>{const g=c.getContext('webgl2'),p=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p);return p;};
  const apart=(a,b)=>{let sum=0,far=0;for(let i=0;i<a.length;i+=4){const d=Math.abs(a[i+1]-b[i+1]);sum+=d;if(d>25)far++;}return{mean:sum/(a.length/4),far:far/(a.length/4)};};
  // A clock of its own: a slow device, where a frame with shadow work takes twice as long.
  let clock=1000,slow=true;performance.now=()=>clock;
  const draw=o=>{const x=play.r.draw({...o,progressive:true});clock+=slow&&x.shadowTexels?66:33;return x;};
  const view={moon:{az:0,alt:-90},flux:0,exposure:1.6,shadows:true},out=[];
  for(const[W,H,az,alt]of[[300,160,0,-5],[300,160,130,-8],[160,280,250,-5],[160,280,130,-25]]){
   const o={...view,W,H,radius:W/(2*Math.tan(70*Math.PI/720)),rotation:lookAt(az,alt)},sun=i=>({az:az+60+i,alt:9+i*.1});
   // Time plays: after the first frames no set of shadows stays longer than a few.
   let last=-1,stays=0,longest=0,quick=0;const N=30;slow=true;
   for(let i=0;i<N;i++){const x=draw({...o,sun:sun(i)});if(i<2)continue;if(x.quickShadows)quick++;if(x.quickShadows===last)longest=Math.max(longest,++stays);else{last=x.quickShadows;stays=1;}}
   // It stops: the quick shadows of this light, then the full ones.
   let x;for(let i=0;i<9;i++)x=draw({...o,sun:sun(N)});slow=false;
   const shown=pixels(play),stillQuick=!!x.quickShadows;full.r.draw({...o,sun:sun(N)});const right=pixels(full);full.r.draw({...o,sun:sun(N),shadows:false});const none=pixels(full);
   let n=0;for(;x.shadowsPending&&n<1500;n++)x=draw({...o,sun:sun(N)});
   const settled=pixels(play);let worst=0;for(let i=0;i<right.length;i++)worst=Math.max(worst,Math.abs(right[i]-settled[i]));
   out.push({az,alt,longest,quick,stillQuick,apart:apart(shown,right),shadows:apart(none,right),settledAfter:n,pending:x.shadowsPending,worst,endsQuick:!!x.quickShadows});
  }
  // While it plays the shadows are where the light is, not where it was: each
  // picture against the exact one, and against that of four frames before.
  const follow={now:0,before:0};slow=true;
  {const o={...view,W:300,H:160,radius:300/(2*Math.tan(70*Math.PI/720)),rotation:lookAt(0,-6)},sun=i=>({az:60+i*.7,alt:10+i*.05}),exact=i=>{full.r.draw({...o,sun:sun(i)});return pixels(full);};
   for(let i=0;i<30;i++){draw({...o,sun:sun(i)});if(i<16||i%3)continue;const p=pixels(play);follow.now+=apart(p,exact(i)).mean;follow.before+=apart(p,exact(i-4)).mean;}slow=false;}
  // The view turns right after the time has stopped: no ground without its shadows.
  const o={...view,W:300,H:160,radius:300/(2*Math.tan(70*Math.PI/720))};
  for(let i=0;i<6;i++)draw({...o,rotation:lookAt(0,-5),sun:{az:200+i,alt:15}});
  let x;for(let i=0;i<9;i++)x=draw({...o,rotation:lookAt(180,-5),sun:{az:205,alt:15}});
  const turned=pixels(play);full.r.draw({...o,rotation:lookAt(180,-5),sun:{az:205,alt:15}});
  const error=play.c.getContext('webgl2').getError();full.r.destroy();play.r.destroy();
  return{out,follow,turned:{quick:!!x.quickShadows,...apart(turned,pixels(full))},error};
 });
 console.log(JSON.stringify(results));
 assert.equal(results.error,0);
 for(const r of results.out){
  assert.ok(r.longest<=4,`Shadows must follow the light within a few frames: ${JSON.stringify(r)}`);assert.ok(r.quick>=24&&r.stillQuick,JSON.stringify(r));
  assert.ok(r.shadows.mean>1,`The view must have shadows to compare: ${JSON.stringify(r)}`);
  assert.ok(r.apart.mean<r.shadows.mean*.15,`Quick shadows must look like the full ones: ${JSON.stringify(r)}`);
  assert.ok(!r.pending&&!r.endsQuick&&r.worst<=1,`At rest the full shadows come back: ${JSON.stringify(r)}`);
 }
 assert.ok(results.follow.now<results.follow.before*.3,`Shadows must not lag behind the light: ${JSON.stringify(results.follow)}`);
 assert.ok(results.turned.mean<2,`Turning must not uncover ground without shadows: ${JSON.stringify(results.turned)}`);
}finally{await browser.close();await new Promise(r=>server.close(r));}

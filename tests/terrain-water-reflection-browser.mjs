// What water mirrors (the renderer's water pass): a ridge behind a calm lake
// shows upside down below the horizon, as far below it as the ridge rises
// above it; wind blurs and lifts the reflection (the facets that face the eye
// mirror sky above the ridge). No external imagery or elevation provider.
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
 const page=await browser.newPage({viewport:{width:900,height:600}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}/coelum/index.html`);
 const results=await page.evaluate(async()=>{
  const{createTerrainRenderer}=await import('/js/terrainrender.js'),{lookAt}=await import('/js/coelum.js'),{makeRing}=await import('/js/terrainmesh.js');
  const metres=111194.9,c=document.createElement('canvas'),r=createTerrainRenderer(c);
  // A lake 2 m below the eye; optionally an east-west ridge 300 m high,
  // 1 km north (its crest 16.7° up), beyond the water's edge at 700 m.
  const scene=ridge=>{const ring=makeRing({place:[0,0,0],sample:lat=>{const y=lat*metres;return ridge&&y>700?-2+300*Math.min(1,(y-700)/300):-2;},extent:4000,divisions:256,gridSize:1024});
   const levels=new Float32Array(64*64);for(let j=0;j<64;j++)for(let i=0;i<64;i++)levels[j*64+i]=(j+0.5)/64*8000-4000<700?-2:NaN;
   ring.water={size:64,levels};return ring;};
  const W=600,H=400,radius=500,rotation=lookAt(0,0);
  const grab=(wind,ridge,paper=false)=>{r.setMeshes([scene(ridge)]);r.draw({W,H,radius,rotation,sun:{az:180,alt:35},moon:{az:0,alt:-30,phase:0},flux:0,exposure:1,nearField:2,shadows:true,eyeElevation:0,wind,paper});
   const g=c.getContext('webgl2'),p=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p);
   // Mean RGB over the middle third of the row at elevation e (degrees)
   // straight ahead: stereographic, y = H/2 − radius·tan(e/2); readPixels
   // rows count from the bottom.
   return e=>{const k=c.height/H,y=Math.round((H/2-radius*Math.tan(e*Math.PI/360))*k),j=c.height-1-y,out=[0,0,0];let n=0;
    for(let x=Math.round(c.width/3);x<Math.round(2*c.width/3);x++){const i=(j*c.width+x)*4;for(let q=0;q<3;q++)out[q]+=p[i+q];n++;}
    return out.map(v=>v/n);};};
  const diff=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2]);
  const out={};
  for(const [name,wind] of [['calm',0],['windy',8]]){
   const sky=grab(wind,false),ridge=grab(wind,true);
   // Inside the ridge's mirror image (8° below), and well past it (28°).
   out[name]={inside:diff(sky(-8),ridge(-8)),beyond:diff(sky(-28),ridge(-28))};
  }
  const paperSky=grab(0,false,true),paperRidge=grab(0,true,true);
  out.paper=diff(paperSky(-8),paperRidge(-8));
  return out;
 });
 assert.deepEqual(errors,[]);
 assert.ok(results.calm.inside>25,`A calm lake mirrors the ridge below the horizon: ${JSON.stringify(results)}`);
 assert.ok(results.calm.beyond<results.calm.inside*0.25,`Past the ridge's mirror image the calm lake mirrors sky: ${JSON.stringify(results)}`);
 assert.ok(results.windy.inside<results.calm.inside*0.8,`Wind blurs the reflection and lifts it toward the sky: ${JSON.stringify(results)}`);
 assert.ok(results.paper<2,`The paper style has no reflections: ${JSON.stringify(results)}`);
 console.log('Water reflection browser: a calm lake mirrors a ridge, upside down and as far below the horizon as it rises; wind blurs it', JSON.stringify(results));
}finally{await browser.close();server.close();}

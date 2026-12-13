// What water mirrors (the renderer's water pass): a ridge behind a calm lake
// shows upside down below the horizon, as far below it as the ridge rises
// above it; wind blurs and lifts the reflection (the facets that face the eye
// mirror sky above the ridge); clouds show in it too. No external imagery or elevation provider.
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
  const{createTerrainRenderer}=await import('/js/terrainrender.js'),{lakeIceTable}=await import('/js/lakeice.js'),{lookAt}=await import('/js/coelum.js'),{makeRing}=await import('/js/terrainmesh.js');
  const metres=111194.9,c=document.createElement('canvas'),r=createTerrainRenderer(c);
  // A lake 2 m below the eye; optionally an east-west ridge 300 m high,
  // 1 km north (its crest 16.7° up), beyond the water's edge at 700 m.
  // shore: the water's northern edge (m); ice: glacier on the ridge (land
  // cover); n: the water grid's size.
  const scene=(ridge,level=-2,{shore=700,ice=false,n=64}={})=>{const ring=makeRing({place:[0,0,0],sample:lat=>{const y=lat*metres;return ridge&&y>shore?level+300*Math.min(1,(y-shore)/300):level;},extent:4000,divisions:256,gridSize:1024});
   const levels=new Float32Array(n*n);for(let j=0;j<n;j++)for(let i=0;i<n;i++)levels[j*n+i]=(j+0.5)/n*8000-4000<shore?level:NaN;
   ring.water={size:n,levels};
   if(ice){const classes=new Uint8Array(64*64);for(let j=0;j<64;j++){const y=(j+0.5)/64*8000-4000;for(let i=0;i<64;i++)classes[j*64+i]=y<shore?8:y>shore+100?7:3;}ring.cover={size:64,classes};}
   return ring;};
  const W=600,H=400,radius=500,rotation=lookAt(0,0);
  const grab=(wind,ridge,paper=false,clouds=null,columns=false,level=-2,options={})=>{r.setMeshes([scene(ridge,level,options)]);r.draw({W,H,radius,rotation,sun:{az:180,alt:35},moon:{az:0,alt:-30,phase:0},flux:0,exposure:1,nearField:2,shadows:true,eyeElevation:0,wind,paper,clouds,...options.draw});
   const g=c.getContext('webgl2'),p=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p);
   // Mean RGB over the middle third of the row at elevation e (degrees)
   // straight ahead: stereographic, y = H/2 − radius·tan(e/2); readPixels
   // rows count from the bottom.
   // columns: the brightness (R+G+B, over black: the sky is transparent) of each column of that row instead.
   if(columns)return e=>{const k=c.height/H,j=c.height-1-Math.round((H/2-radius*Math.tan(e*Math.PI/360))*k),out=[];
    for(let x=0;x<c.width;x++){const i=(j*c.width+x)*4;out.push((p[i]+p[i+1]+p[i+2])*p[i+3]/255);}return out;};
   return e=>{const k=c.height/H,y=Math.round((H/2-radius*Math.tan(e*Math.PI/360))*k),j=c.height-1-y,out=[0,0,0];let n=0;
    for(let x=Math.round(c.width/3);x<Math.round(2*c.width/3);x++){const i=(j*c.width+x)*4;for(let q=0;q<3;q++)out[q]+=p[i+q];n++;}
    return out.map(v=>v/n);};};
  const diff=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])+Math.abs(a[2]-b[2]);
  const out={};
  // The same 8 m/s from the north, over the ridge: the water below it is in
  // the ridge's lee (no fetch), glassy as on a calm day; from the south it
  // has crossed open water.
  for(const [name,wind] of [['calm',0],['windy',8],['lee',{speed:8,direction:0}],['fetch',{speed:8,direction:180}]]){
   const sky=grab(wind,false),ridge=grab(wind,true);
   // Inside the ridge's mirror image (8° below), and well past it (28°).
   out[name]={inside:diff(sky(-8),ridge(-8)),beyond:diff(sky(-28),ridge(-28))};
  }
  const paperSky=grab(0,false,true),paperRidge=grab(0,true,true);
  out.paper=diff(paperSky(-8),paperRidge(-8));
  // Broken stratocumulus 1.5–2 km up: a calm lake (3 m down: not the sea) mirrors the clouds, so
  // brightness across the row 20° below the horizon follows the row 20° above.
  const clouds={layers:[{kind:'stratocumulus',base:1500,top:2000,cover:0.5,wind:[6,2],level:null}],origin:[45.9,10.8]};
  const corr=(a,b)=>{const n=a.length,ma=a.reduce((s,v)=>s+v)/n,mb=b.reduce((s,v)=>s+v)/n;let ab=0,aa=0,bb=0;for(let i=0;i<n;i++){ab+=(a[i]-ma)*(b[i]-mb);aa+=(a[i]-ma)**2;bb+=(b[i]-mb)**2;}return ab/Math.sqrt(aa*bb+1e-9);};
  const spread=a=>Math.max(...a)-Math.min(...a);
  const cloudy=grab(0,false,false,clouds,true,-3),clear=grab(0,false,false,null,true,-3);
  // The water's own colour, 28° down (4 m out, 3 m deep water; the lake
  // otherwise 700 m across): a glacier on the ridge above makes it milky
  // turquoise; a flat shore 30 m away (about 2.6 m deep here) shows the bottom.
  const plain=grab(0,true,false,null,false,-3)(-28),glacial=grab(0,true,false,null,false,-3,{ice:true})(-28);
  const shallow=grab(0,false,false,null,false,-3,{shore:30,n:512})(-28),deep=grab(0,false,false,null,false,-3,{n:512})(-28);
  out.colour={plain,glacial,shallow,deep};
  // After 100 days at −6 °C the lake is frozen: white under snow (snow line
  // below it), grey bare ice without; 30 days at +3 °C leave it open.
  const season=T=>lakeIceTable({elevation:0,start:0,temps:new Array(100).fill(T)},99*864e5);
  const snowLine={line:-500,width:100,south:0};
  out.ice={snowy:grab(0,false,false,null,false,-3,{draw:{lakeIce:season(-6),snow:snowLine}})(-28),bare:grab(0,false,false,null,false,-3,{draw:{lakeIce:season(-6)}})(-28),
   open:grab(0,false,false,null,false,-3,{draw:{lakeIce:season(3),snow:snowLine}})(-28)};
  out.clouds={corr:corr(cloudy(20),cloudy(-20)),above:spread(cloudy(20)),below:spread(cloudy(-20)),clear:spread(clear(-20))};
  return out;
 });
 assert.deepEqual(errors,[]);
 assert.ok(results.calm.inside>25,`A calm lake mirrors the ridge below the horizon: ${JSON.stringify(results)}`);
 assert.ok(results.calm.beyond<results.calm.inside*0.25,`Past the ridge's mirror image the calm lake mirrors sky: ${JSON.stringify(results)}`);
 assert.ok(results.lee.inside>results.calm.inside*0.8&&results.fetch.inside<results.calm.inside*0.8,`Behind the ridge, upwind, the water is sheltered and mirrors it sharply; downwind of open water it does not: ${JSON.stringify(results)}`);
 assert.ok(results.windy.inside<results.calm.inside*0.8,`Wind blurs the reflection and lifts it toward the sky: ${JSON.stringify(results)}`);
 assert.ok(results.clouds.corr>0.6&&results.clouds.below>results.clouds.clear+30,`A calm lake mirrors the clouds above it: ${JSON.stringify(results)}`);
 const{plain,glacial,shallow,deep}=results.colour;
 assert.ok(glacial[1]>plain[1]+8&&glacial[0]>plain[0],`Glacial meltwater is milky turquoise: ${JSON.stringify(results.colour)}`);
 assert.ok(shallow[1]>deep[1]+8&&shallow[0]>deep[0]+4,`Shallow water near a flat shore shows its bottom: ${JSON.stringify(results.colour)}`);
 const{snowy,bare,open}=results.ice;
 assert.ok(snowy[0]>open[0]+80&&snowy[2]>open[2]+60,`Snow-covered lake ice is white: ${JSON.stringify(results.ice)}`);
 assert.ok(Math.abs(bare[0]-open[0])+Math.abs(bare[1]-open[1])+Math.abs(bare[2]-open[2])>15&&bare[0]<snowy[0]-60,`Bare ice is grey, unlike open water and snow: ${JSON.stringify(results.ice)}`);
 assert.ok(results.paper<2,`The paper style has no reflections: ${JSON.stringify(results)}`);
 console.log('Water reflection browser: a calm lake mirrors a ridge, upside down and as far below the horizon as it rises; wind blurs it, except in a ridge’s lee; it mirrors clouds; glacial and shallow water colours; lake ice', JSON.stringify(results));
}finally{await browser.close();server.close();}

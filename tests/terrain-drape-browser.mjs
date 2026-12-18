// Geological colours over the ground (setDrape, Terra's panorama): where a
// drape gives a colour it replaces the land cover, hue intact, under the
// same light; transparent drape texels and removing it leave the land-cover
// image unchanged, and land cover arriving after the drape keeps it.
// No external imagery or elevation provider is used.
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
 const result=await page.evaluate(async()=>{
  const{createTerrainRenderer}=await import('/js/terrainrender.js'),{lookAt}=await import('/js/coelum.js'),{makeRing}=await import('/js/terrainmesh.js');
  const metres=111194.9,c=document.createElement('canvas'),r=createTerrainRenderer(c);
  // A ridge 3 km north running east-west, seen from the south.
  const ridge=(lat,lon)=>600*Math.exp(-(((lat*metres-3000)/800)**2));
  const ring=makeRing({place:[0,0,0],sample:ridge,extent:8000,divisions:96,gridSize:512});
  r.setMeshes([ring]);
  const view={W:600,H:300,radius:400,rotation:lookAt(0,2),sun:{az:150,alt:35},moon:{az:0,alt:-90},flux:0,exposure:1.6,shadows:false};
  const pixels=()=>{r.draw(view);const g=c.getContext('webgl2'),p=new Uint8Array(c.width*c.height*4);g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p);return p;};
  // Grassland (class index 3) everywhere.
  const N=256,cover={size:N,classes:new Uint8Array(N*N).fill(3)};
  r.setCover([cover]);const grass=pixels();
  // West half limestone blue, east half granite pink; a transparent band in the middle.
  const drape=(fill)=>{const rgba=new Uint8Array(N*N*4);for(let j=0;j<N;j++)for(let i=0;i<N;i++){const k=(j*N+i)*4,col=fill(i);if(col){rgba.set(col,k);}}return{size:N,rgba};};
  const BLUE=[0x8e,0xc1,0xe6,255],PINK=[0xe5,0x7f,0x9c,255];
  r.setDrape([drape(i=>i<N*0.45?BLUE:i>=N*0.55?PINK:null)]);const draped=pixels();
  r.setDrape([drape(()=>null)]);const clear=pixels();
  r.setDrape(null);const removed=pixels();
  r.setDrape([drape(i=>i<N*0.45?BLUE:i>=N*0.55?PINK:null)]);r.setCover([cover]);const late=pixels();
  // Mean colour of terrain pixels in the left, centre and right fifths.
  const W=c.width,H=c.height,mean=(p,x0,x1)=>{let s=[0,0,0],n=0;for(let y=0;y<H;y++)for(let x=Math.floor(x0*W);x<Math.floor(x1*W);x++){const k=(y*W+x)*4;if(!p[k+3])continue;const g=grass;if(g[k]+g[k+1]+g[k+2]===0)continue;s[0]+=p[k];s[1]+=p[k+1];s[2]+=p[k+2];n++;}return s.map(v=>v/Math.max(1,n)).concat(n);};
  const diff=(a,b)=>{let m=0;for(let i=0;i<a.length;i++)m=Math.max(m,Math.abs(a[i]-b[i]));return m;};
  const shot=c.toDataURL('image/png');
  return {grassL:mean(grass,0,.2),drapedL:mean(draped,0,.2),drapedR:mean(draped,.8,1),grassC:mean(grass,.47,.53),drapedC:mean(draped,.48,.52),clearDiff:diff(grass,clear),removedDiff:diff(grass,removed),lateDiff:diff(draped,late),error:r.draw(view).glError,shot};
 });
 if(process.env.DRAPE_SHOT)fs.writeFileSync(process.env.DRAPE_SHOT,Buffer.from(result.shot.split(',')[1],'base64'));
 delete result.shot;
 console.log(JSON.stringify(result));
 assert.equal(result.error,0);
 const [gr,gg]=result.grassL,[br,bg,bb]=result.drapedL,[pr,pg,pb]=result.drapedR;
 assert.ok(gg>gr,'grass is green');
 assert.ok(bb>br&&bb>bg,'limestone is blue');
 assert.ok(pr>pg&&pr>pb,'granite is pink-red');
 assert.ok(Math.max(...[0,1,2].map(i=>Math.abs(result.drapedC[i]-result.grassC[i])))<12,'the transparent band keeps the land cover');
 assert.ok(result.clearDiff<=1,'a transparent drape changes nothing');
 assert.ok(result.removedDiff<=1,'removing the drape restores the land cover');
 assert.ok(result.lateDiff<=1,'land cover arriving after the drape keeps it');
 console.log('Terrain drape: geological colours replace land cover, transparent texels and removal leave it, late cover keeps the drape');
}finally{await browser.close();server.close();}

// Set TERRAIN_BASELINE to an earlier js/ directory for before/after comparison.
import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';
import {fileURLToPath} from 'node:url';
let chromium;for(const name of [process.env.PLAYWRIGHT&&path.join(process.env.PLAYWRIGHT,'index.mjs'),'playwright-core','playwright'].filter(Boolean))try{({chromium}=await import(name));break;}catch{}
if(!chromium)throw new Error('Playwright is required');
const root=fileURLToPath(new URL('../',import.meta.url)),base=process.env.TERRAIN_BASELINE;
const server=http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname==='/'){res.setHeader('content-type','text/html');res.end('<!doctype html><body>');return;}const f=u.pathname.startsWith('/baseline/')?path.join(base,u.pathname.slice(10)):path.join(root,u.pathname);res.setHeader('content-type','text/javascript');res.end(await fs.readFile(f));}catch{res.writeHead(404);res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
try{const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}/`);const out=await page.evaluate(async(hasBaseline)=>{
const {makeRing,PANORAMA_RINGS,compactMesh}=await import('/js/terrainmesh.js'),{simplifyTerrainRTIN}=await import('/js/terrainlod.js'),{lookAt}=await import('/js/coelum.js');
const sample=(lat,lon)=>800+700*Math.sin(lat*220)*Math.cos(lon*180),meshes=PANORAMA_RINGS.map(([zoom,extent],i)=>compactMesh(simplifyTerrainRTIN(makeRing({place:[0,0,802],sample,extent,inner:i?PANORAMA_RINGS[i-1][1]:0,divisions:256,gridSize:512,zoom}),{angularError:.05})));
const results=[],images=[];for(const prefix of hasBaseline?['/baseline/','/js/']:['/js/']){
const {createTerrainRenderer}=await import(prefix+'terrainrender.js'),c=document.createElement('canvas'),r=createTerrainRenderer(c),gl=c.getContext('webgl2'),debug=gl.getExtension('WEBGL_debug_renderer_info');
const sync=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
let t=performance.now();r.setMeshes(meshes);sync();const uploadMs=performance.now()-t;
const options={W:900,H:600,radius:1400,rotation:lookAt(0,5),sun:{az:180,alt:35},moon:{az:0,alt:-90},flux:0,exposure:1.6,shadows:true,atmosphere:false,progressive:true,profile:true};
t=performance.now();let info=r.draw(options);sync();const firstDrawMs=performance.now()-t,firstPending=info.shadowsPending;
let frames=0;t=performance.now();while(info.shadowsPending&&frames++<5000){info=r.draw(options);sync();}const settleMs=performance.now()-t;if(info.shadowsPending)throw new Error('Shadow benchmark did not finish');
const views=[];for(const[az,alt]of[[0,5],[90,30],[180,-35],[270,70]]){
const times=[];let last;for(let i=0;i<4;i++){const t=performance.now();last=r.draw({...options,rotation:lookAt(az+i*.03,alt)});sync();if(i)times.push(performance.now()-t);}const unchanged=[];for(let i=0;i<3;i++){const t=performance.now();r.draw({...options,rotation:lookAt(az+.09,alt)});sync();unchanged.push(performance.now()-t);}
views.push({az,alt,cameraMedianMs:times.sort((a,b)=>a-b)[1],unchangedMedianMs:unchanged.sort((a,b)=>a-b)[1],triangles:last.drawnTriangles});
const pixels=new Uint8Array(c.width*c.height*4);gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);if(prefix==='/baseline/')images.push(pixels);else if(hasBaseline){let max=0,changed=0;for(let i=0;i<pixels.length;i++){const d=Math.abs(pixels[i]-images[views.length-1][i]);max=Math.max(max,d);if(d)changed++;}views[views.length-1].maxChannelDifference=max;views[views.length-1].changedChannels=changed;}
}
results.push({prefix,renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),uploadMs,firstDrawMs,firstPending,error:gl.getError(),settleMs,settleFrames:frames,views});r.destroy();}
return {method:'Synthetic terrain; 900x600; synchronized pixel readback; three camera frames and three unchanged redraws per view',triangles:meshes.reduce((s,m)=>s+m.indices.length/3,0),results};},!!base);console.log(JSON.stringify(out,null,2));}finally{await browser.close();await new Promise(r=>server.close(r));}

import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
let chromium;
for(const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT,'index.mjs'),'playwright-core'].filter(Boolean))try{({chromium}=await import(name));break;}catch{}
const root=new URL('../',import.meta.url).pathname;
const server=http.createServer(async(req,res)=>{try{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root))throw Error();res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');if(req.url==='/')res.end('<!doctype html><link rel="stylesheet" href="/styles.css"><div id="host" style="position:relative;width:800px;height:500px"><canvas id="weather" style="width:800px;height:500px"></canvas></div>');else res.end(await fs.readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
try{
 const page=await browser.newPage({viewport:{width:1000,height:800},serviceWorkers:'block'}),errors=[];
 page.setDefaultTimeout(20000);page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
 await page.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('blob:')?r.continue():r.abort());
 await page.goto(origin+'/');
 await page.evaluate(async()=>{
  const {createPrecipitation}=await import('/js/precipitation.js');const canvas=document.querySelector('#weather');
  window.rain=createPrecipitation(canvas);window.options={W:800,H:500,radius:600,rotation:[1,0,0,0,0,1,0,-1,0],forecast:{rain:2.37,showers:.41,snowfall:0,wind:18,windDirection:270}};rain.update(options);
 });
 console.log('Controller mounted');
 const count=()=>page.locator('#weather').getAttribute('data-frames').then(Number);
 await page.waitForFunction(()=>Number(document.querySelector('#weather').dataset.frames)>2);
 const start=await count();await page.waitForTimeout(500);const delta=await count()-start;assert.ok(delta>0&&delta<=17,`Weather capped at 30 fps: ${delta} frames/500 ms`);
 // Even: every second frame of a 60 Hz screen, and the vivid rain every one.
 const pace=await page.evaluate(async()=>{
  const {createPrecipitation}=await import('/js/precipitation.js'),out={};
  for(const vivid of [false,true]){
   const c=document.createElement('canvas');c.style.cssText='position:absolute;inset:0';document.querySelector('#host').append(c);
   const k=createPrecipitation(c,{vivid});k.update(options);await new Promise(r=>setTimeout(r,200));
   const gaps=[];let was=c.dataset.frames,screen=0,since=0;
   await new Promise(done=>{const from=performance.now(),look=now=>{screen++;since++;if(c.dataset.frames!==was){was=c.dataset.frames;gaps.push(since);since=0;}if(now-from<700)requestAnimationFrame(look);else done();};requestAnimationFrame(look);});
   out[vivid?'vivid':'natural']={screen,drawn:gaps.length};k.destroy();c.remove();
  }
  return out;
 });
 console.log('Pace',JSON.stringify(pace));
 assert.ok(pace.natural.drawn>=pace.natural.screen*.42,JSON.stringify(pace));assert.ok(pace.vivid.drawn>=pace.vivid.screen*.42,JSON.stringify(pace));
 const busyStart=await count();
 await page.evaluate(()=>new Promise(resolve=>{const start=performance.now();function update(now){rain.update({...options,rotation:[...options.rotation]});if(now-start<500)requestAnimationFrame(update);else resolve();}requestAnimationFrame(update);}));
 assert.ok(await count()-busyStart<=17,'Repeated scene updates must not double the animation rate');
 await page.evaluate(()=>rain.update({...options,paused:true}));const paused=await count();await page.waitForTimeout(150);assert.equal(await count(),paused);
 await page.evaluate(()=>rain.update(options));await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(70);const reduced=await count();await page.waitForTimeout(150);assert.equal(await count(),reduced);
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});const hidden=await count();await page.waitForTimeout(150);assert.equal(await count(),hidden);
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});await page.waitForTimeout(150);assert.ok(await count()>hidden);
 await page.evaluate(()=>rain.update({...options,forecast:{precipitation:0,snowfall:0,code:95}}));assert.equal(await page.locator('#weather').isHidden(),true);
 // Aer's vivid rain: well visible before a pale and a dark ground, whatever the light.
 const seen=await page.evaluate(async()=>{
  const {createPrecipitation}=await import('/js/precipitation.js');
  const drawn=(vivid,light)=>{const c=document.createElement('canvas'),k=createPrecipitation(c,{vivid});k.update({...options,paused:true,light});const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let bright=0,dark=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>100){if(d[i]>150)bright++;else if(d[i]<100)dark++;}k.destroy();return {bright,dark};};
  return {day:drawn(true,1),night:drawn(true,.08),natural:drawn(false,.08)};
 });
 assert.deepEqual(seen.night,seen.day,'as clear by night as by day');assert.ok(seen.day.bright>500&&seen.day.dark>500,JSON.stringify(seen));assert.equal(seen.natural.bright,0);
 await page.evaluate(()=>rain.destroy());console.log('Energy checks passed');
 // Actual Coelum integration, with an offline forecast for a controlled hour.
 await page.evaluate(async()=>{
  document.querySelector('#host').remove();localStorage.setItem('imks-coelum-mode','sky');
  const time=Date.parse('2026-12-17T12:00Z')/1000;const f={format:1,place:[45.88,10.84],elevation:90,fetched:Date.now(),time:[time-3600,time,time+3600,time+7200],rain:[0,.37,1.83,0],showers:[0,.11,.24,0],snowfall:[0,.14,0,0],precipitation:[0,.68,2.07,0],wind:[18,18,18,18],windDirection:[350,10,30,30],temperature:[4,4,4,4],humidity:[70,70,70,70],pressure:[1000,1000,1000,1000],code:[0,61,63,0]};
  const cache=await caches.open('imks-data-weather');await cache.put('https://weather.imks.invalid/v1/45.88,10.84,90',new Response(JSON.stringify(f)));
  const el=document.createElement('main');el.id='coelum';el.className='coelum-explorer';document.body.appendChild(el);
  const {mountCoelum}=await import('/js/coelumui.js');window.explorer=mountCoelum(el,{t:time,place:[45.88,10.84,90],label:'Riva'},t=>new Date(t*1000).toISOString(),{standalone:true});window.testTime=time;
 });
 console.log('Coelum mounted',await page.locator('.coelum-precipitation').getAttribute('data-rain'));
 await page.waitForFunction(()=>document.querySelector('.coelum-precipitation')?.dataset.rain==='0.48');
 assert.equal(await page.locator('.coelum-precipitation').getAttribute('data-snow'),'0.14');
 const play=page.locator('[data-action="play"]');
 await play.evaluate(el=>el.click());
 const moving=await page.locator('.coelum-precipitation').getAttribute('data-frames').then(Number);
 await page.waitForFunction(n=>Number(document.querySelector('.coelum-precipitation').dataset.frames)>n,moving);
 await play.evaluate(el=>el.click());
 const stopped=await page.locator('.coelum-precipitation').getAttribute('data-frames');await page.waitForTimeout(150);
 assert.equal(await page.locator('.coelum-precipitation').getAttribute('data-frames'),stopped,'Coelum playback pause freezes weather');

 await page.evaluate(()=>explorer.setTime(testTime+1));await page.waitForFunction(()=>Math.abs(Number(document.querySelector('.coelum-precipitation').dataset.rain)-2.07)<1e-10);
 await page.evaluate(()=>explorer.setTime(testTime+7201));await page.waitForFunction(()=>document.querySelector('.coelum-precipitation').hidden);
 // The new terrain post shader compiles and its precipitation veil changes pixels.
 const fog=await page.evaluate(async()=>{
  const {makeRing}=await import('/js/terrainmesh.js'),{createTerrainRenderer}=await import('/js/terrainrender.js'),{lookAt}=await import('/js/coelum.js');
  const c=document.createElement('canvas'),r=createTerrainRenderer(c);r.setMeshes([makeRing({place:[0,0,90],sample:()=>0,extent:10000,divisions:24,gridSize:32})]);
  const o={W:300,H:200,radius:400,rotation:lookAt(0,-10),sun:{az:180,alt:40},moon:{az:0,alt:-90},flux:0,shadows:false};
  const gl=c.getContext('webgl2');r.draw(o);const before=new Uint8Array(c.width*c.height*4);gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,before);
  r.draw({...o,precipitation:{active:true,visibility:400}});const after=new Uint8Array(before.length);gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,after);const day=after.reduce((s,v,i)=>s+(i%4===3?0:v),0);r.draw({...o,sun:{az:180,alt:-30},precipitation:{active:true,visibility:400}});gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,after);const night=after.reduce((s,v,i)=>s+(i%4===3?0:v),0);const result={changed:before.some((v,i)=>v!==after[i]),nightDarker:night<day,error:gl.getError()};r.destroy();return result;
 });assert.equal(fog.changed,true);assert.equal(fog.nightDarker,true);assert.equal(fog.error,0);assert.deepEqual(errors,[]);
 console.log('precipitation browser: 30 fps, pause, reduced motion, visibility, dry forecast, Coelum amounts/time, terrain veil and shader passed');
}finally{await browser.close();await new Promise(r=>server.close(r));}

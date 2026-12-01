import path from 'node:path';
let chromium;for(const name of [process.env.PLAYWRIGHT&&path.join(process.env.PLAYWRIGHT,'index.mjs'),'playwright-core','playwright'].filter(Boolean)){try{({chromium}=await import(name));break;}catch{}}
if(!chromium)throw Error('Set PLAYWRIGHT to a Playwright package directory');
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const dir=new URL('./',import.meta.url);
const browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
const results=[];
try{
 for(const location of ['novembre','garibaldi']){
  const page=await browser.newPage({viewport:{width:1680,height:1140},deviceScaleFactor:1}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto('http://127.0.0.1:8766/work/riva-osm-preview/?night=1&location='+location);
  await page.waitForFunction(()=>window.preview?.ready,null,{timeout:120000});
  await page.evaluate(()=>preview.look(180,0));
  await page.screenshot({path:new URL(`night-${location}.png`,dir).pathname,fullPage:true});
  const checks=await page.evaluate(()=>{
   const pixels=()=>preview.renderers.map(r=>r.domElement.toDataURL());const on=pixels();preview.setLights(false);const off=pixels();preview.setLights(true);
   return {night:preview.night,astronomicalNight:preview.sun.alt< -18,outsideBuildings:preview.containsObserver.length===0,lightsChangeBothPanels:on.every((v,i)=>v!==off[i]),distantSourceLoaded:preview.stats.nightLights.maxDistance>50000,count:preview.stats.nightLights.count};
  });
  await page.click('#lake-lights');await page.screenshot({path:new URL(`night-${location}-lake.png`,dir).pathname,fullPage:true});
  const farChanged=await page.evaluate(()=>{const pixels=()=>preview.renderers.map(r=>r.domElement.toDataURL());const a=pixels();preview.setFarLights(false);const b=pixels();preview.setFarLights(true);return a.some((x,i)=>x!==b[i]);});
  await page.evaluate(()=>preview.look(180,0));await page.screenshot({path:new URL(`night-${location}-south.png`,dir).pathname,fullPage:true});
  const metrics=await page.evaluate(()=>({place:preview.place,sun:preview.sun,moon:preview.moon,stats:preview.stats.nightLights,ground:preview.ground}));
  results.push({location,checks,farChanged,metrics,errors});console.log(JSON.stringify(results.at(-1)));
  assert.equal(errors.length,0,errors.join('\n'));for(const [k,v] of Object.entries(checks))if(k!=='count')assert.equal(v,true,k);assert.equal(farChanged,true,'Far lamps change lake view');
  await page.close();
 }
 const p=await browser.newPage();await p.goto('http://127.0.0.1:8766/work/riva-osm-preview/');await p.waitForFunction(()=>window.preview?.ready,null,{timeout:90000});assert.equal(await p.evaluate(()=>preview.night),false);await p.close();
}finally{await fs.writeFile(new URL('night-metrics.json',dir),JSON.stringify(results,null,2));await browser.close();}

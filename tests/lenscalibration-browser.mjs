// The camera's lens panel end to end, in Coelum: back cameras, the field of
// view by hand, and calibration by panning against a synthetic camera that
// renders a landscape with a known focal length and delay while simulated
// sensors pan the phone. node tests/lenscalibration-browser.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
let chromium;
for(const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT,'index.mjs'),'playwright-core','playwright'].filter(Boolean)) {
  try { ({chromium}=await import(name)); break; } catch {}
}
if(!chromium) throw new Error('Install Playwright or set PLAYWRIGHT');
const root=fileURLToPath(new URL('../',import.meta.url));
const server=http.createServer((req,res)=>{
  const file=path.join(root,new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!file.startsWith(root)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
  res.setHeader('content-type',({'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json'})[path.extname(file)]||'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
// The synthetic main camera: 240×180 frames, focal 0.70 of the long side
// (wider than the 0.77 estimate); the ultra-wide half that. Frames show
// the scene 90 ms after the sensors.
const TRUE_FOCAL=.70, DELAY=90;
let browser;
try {
  browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await context.route('https://**',route=>route.fulfill({json:[]}));
  await context.addInitScript(({TRUE_FOCAL,DELAY})=>{
    localStorage.setItem('imks.settings',JSON.stringify({location:{lat:45,lon:9,h:0,name:'Milan'}}));
    localStorage.setItem('imks.coelum.language','en');
    localStorage.setItem('imks-coelum-mode','sky');
    DeviceOrientationEvent.requestPermission=()=>Promise.resolve('granted');
    DeviceMotionEvent.requestPermission=()=>Promise.resolve('granted');
    window.cameraRequests=[]; window.panning=false; window.panStart=0;
    // The phone: still, or panning left and right with a little tilt.
    window.alphaAt=t=>panning ? 25*Math.sin((t-panStart)/700)+7*Math.sin((t-panStart)/290) : 0;
    window.betaAt=t=>panning ? 93+2*Math.sin((t-panStart)/600) : 93;
    const devices=[
      {kind:'videoinput',deviceId:'front',label:'Front Camera',groupId:''},
      {kind:'videoinput',deviceId:'triple',label:'Back Triple Camera',groupId:''},
      {kind:'videoinput',deviceId:'ultra',label:'Back Ultra Wide Camera',groupId:''},
      {kind:'videoinput',deviceId:'main',label:'Back Camera',groupId:''},
    ];
    navigator.mediaDevices.enumerateDevices=()=>Promise.resolve(devices);
    const scene=(v)=>{
      const az=Math.atan2(v[0],v[1]),el=Math.asin(v[2]);
      const ridge=.06+.05*Math.sin(5*az)+.03*Math.sin(13*az+1)+.015*Math.sin(31*az+2);
      if(el>ridge) return 200-40*el;
      return 90+40*Math.sin(40*az)*Math.sin(35*el)+25*Math.sin(97*az+3*el)+30*Math.cos(60*el+9*az);
    };
    navigator.mediaDevices.getUserMedia=async constraints=>{
      cameraRequests.push(constraints);
      const id=constraints.video.deviceId?.exact||'triple', focal=(id==='ultra'?TRUE_FOCAL/2:TRUE_FOCAL)*240;
      const {attitude,camera}=await import('/js/phoneorientation.js');
      const c=document.createElement('canvas');c.width=240;c.height=180;const g=c.getContext('2d'),img=g.createImageData(240,180);
      const draw=()=>{
        const t=performance.now()-DELAY,r=camera(attitude(alphaAt(t),betaAt(t),0));
        for(let y=0;y<180;y++)for(let x=0;x<240;x++){
          const cx=-(x-119.5)/focal,cy=-(y-89.5)/focal,v=[0,1,2].map(i=>r[i]*cx+r[3+i]*cy+r[6+i]),n=Math.hypot(...v),k=4*(y*240+x),s=scene(v.map(a=>a/n));
          img.data[k]=img.data[k+1]=img.data[k+2]=s;img.data[k+3]=255;
        }
        g.putImageData(img,0,0);
      };
      draw();const timer=setInterval(draw,33);
      const stream=c.captureStream(30),track=stream.getVideoTracks()[0];
      track.getSettings=()=>({deviceId:id,width:240,height:180});
      track.addEventListener('ended',()=>clearInterval(timer));
      const stop=track.stop.bind(track);track.stop=()=>{clearInterval(timer);stop();};
      return stream;
    };
    setInterval(()=>{const t=performance.now();dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:alphaAt(t),beta:betaAt(t),gamma:0,absolute:false}));},1000/60);
  },{TRUE_FOCAL,DELAY});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://localhost:${server.address().port}/coelum/`);
  await page.waitForSelector('.coelum-full');
  const rootEl=page.locator('.coelum-explorer'),button=page.locator('[data-action="orient"]');
  // Hold the phone button: camera overlay (and following).
  const b=await button.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);
  await page.mouse.down();await page.waitForTimeout(900);await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('.coelum-explorer').dataset.camera==='on');
  // The browser's default was a virtual camera: the plain back camera instead.
  // The fake camera's frame stays landscape on the portrait screen: the
  // main camera is opened afresh once, as for iOS's first frame.
  assert.deepEqual(await page.evaluate(()=>cameraRequests.map(r=>r.video.deviceId?.exact||r.video.facingMode.exact)),['environment','main','main']);
  const lensChip=page.locator('[data-action="camera-lens"]');
  assert.equal(await lensChip.isVisible(),true,'Lens button with the camera');
  await lensChip.click();
  const panel=page.locator('.camera-lens');
  await panel.waitFor();
  assert.equal(await lensChip.getAttribute('aria-pressed'),'true');
  assert.deepEqual(await panel.locator('[data-lens="use"]').allTextContents(),['0.5×','1×'],'Ultra-wide and main; virtual and front cameras left out');
  assert.equal(await panel.locator('[data-lens="use"][aria-pressed="true"]').textContent(),'1×');
  assert.match(await panel.textContent(),/estimated/);
  const field=async()=>Number((await panel.textContent()).match(/Field of view ([\d.]+)°/)[1]);
  const estimated=await field();
  // By hand: narrower, then back.
  await panel.locator('[data-lens="narrower"]').click();
  assert.match(await panel.textContent(),/adjusted by hand/);
  assert.ok(await field()<estimated);
  await panel.locator('[data-lens="reset"]').click();
  assert.equal(await field(),estimated);
  await page.screenshot({path:'/private/tmp/claude-501/s/955463489801/scratchpad/lens-panel.png'});
  // Calibrate by panning.
  await page.evaluate(()=>{panning=true;panStart=performance.now();});
  await panel.locator('[data-lens="calibrate"]').click();
  await page.waitForFunction(()=>/Measured|not consistent|Not enough|hardly/.test(document.querySelector('.camera-lens').textContent),null,{timeout:90000});
  await page.evaluate(()=>{panning=false;});
  const text=await panel.textContent();
  assert.match(text,/Measured/,text);
  const store=await page.evaluate(()=>JSON.parse(localStorage.getItem('imks-camera-lens-v2')));
  const record=store.lenses['Back Camera|240x180'];
  assert.ok(Math.abs(record.focal/TRUE_FOCAL-1)<.03,`Measured focal ${record.focal} vs ${TRUE_FOCAL}`);
  assert.ok(record.delay>DELAY-30 && record.delay<DELAY+120,`Measured delay ${record.delay} (frames ${DELAY} ms behind, plus the page's own)`);
  assert.match(text,/measured by panning/);
  console.log(`  measured focal ${record.focal.toFixed(4)} (true ${TRUE_FOCAL}), delay ${record.delay} ms (${record.clock} clock), ±${(100*record.error).toFixed(2)} %`);
  await page.screenshot({path:'/private/tmp/claude-501/s/955463489801/scratchpad/lens-calibrated.png'});
  // The ultra-wide: a new stream on that device, remembered, estimated anew.
  const calibrated=await field();
  await panel.locator('[data-lens="use"]',{hasText:'0.5×'}).click();
  await page.waitForFunction(()=>document.querySelector('.camera-lens [data-lens="use"][aria-pressed="true"]')?.textContent==='0.5×');
  assert.equal(await page.evaluate(()=>cameraRequests.at(-1).video.deviceId.exact),'ultra');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('imks-camera-lens-v2')).lens),'Back Ultra Wide Camera');
  assert.match(await panel.textContent(),/estimated/);
  assert.ok(await field()>calibrated*1.3,'The ultra-wide sees more');
  assert.equal(await rootEl.getAttribute('data-camera'),'on');
  // Closing the camera closes the panel; the next start opens the saved lens.
  await page.locator('[data-action="camera-close"]').click();
  assert.equal(await panel.isVisible(),false);
  assert.equal(await lensChip.isVisible(),false);
  await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.waitForTimeout(900);await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('.coelum-explorer').dataset.camera==='on');
  assert.equal(await page.evaluate(()=>cameraRequests.at(-1).video.deviceId.exact),'ultra');
  assert.deepEqual(errors,[]);
  console.log('Lens panel: back cameras, hand adjustment, calibration by panning, lens switch and memory passed');
} finally {
  await browser?.close();
  server.close();
}

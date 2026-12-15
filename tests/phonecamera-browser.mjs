// Real video frames from a synthetic canvas; no physical camera or sensor needed.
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
let browser;
try {
  browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
  for (const app of ['coelum/','']) {
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await context.route('https://**',route=>route.fulfill({json:[]}));
  await context.addInitScript(()=>{
    localStorage.setItem('imks.settings',JSON.stringify({location:{lat:45,lon:9,h:0,name:'Milan'}}));
    localStorage.setItem('imks.coelum.language','en');
    localStorage.setItem('imks-coelum-mode','sky');
    window.motionAllowed=true;
    DeviceOrientationEvent.requestPermission=()=>Promise.resolve(motionAllowed?'granted':'denied');
    DeviceMotionEvent.requestPermission=()=>Promise.resolve('granted');
    window.cameraRequests=[]; window.cameraStreams=[]; window.cameraOutcome='ok';
    window.makeCameraStream=()=>{
      const c=document.createElement('canvas');c.width=640;c.height=480;const g=c.getContext('2d');
      const draw=()=>{g.fillStyle='#ff0000';g.fillRect(0,0,640,480);g.fillStyle='#00ff00';g.fillRect(0,0,640,120);g.fillStyle='#0000ff';g.fillRect(0,360,640,120);};
      draw();setInterval(draw,40);const stream=c.captureStream(25);cameraStreams.push(stream);return stream;
    };
    navigator.mediaDevices.getUserMedia=constraints=>{
      cameraRequests.push(constraints);
      if(cameraOutcome==='deny') return Promise.reject(new DOMException('Denied','NotAllowedError'));
      if(cameraOutcome==='pending') return new Promise(resolve=>{window.resolveCamera=()=>resolve(makeCameraStream());});
      return Promise.resolve(makeCameraStream());
    };
    navigator.mediaDevices.enumerateDevices=()=>Promise.resolve([]);
    window.sensorAlpha=0; window.sensorBeta=110; window.sensorGamma=0; window.emitCameraSensors=true;
    setInterval(()=>{if(emitCameraSensors)dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:sensorAlpha,beta:sensorBeta,gamma:sensorGamma,absolute:true}));},50);
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://localhost:${server.address().port}/${app}`);
  if (!app) {
    await page.waitForSelector('#expr');
    await page.keyboard.type('coelum(2026.11.06 21:00 Z, "Rome")');await page.keyboard.press('Enter');
    await page.locator('.coelum-preview').click();
  }
  await page.waitForSelector('.coelum-full');
  const rootEl=page.locator('.coelum-explorer'),button=page.locator('[data-action="orient"]'),sky=page.locator('.coelum-full');
  const hold=async()=>{
    const b=await button.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);
    await page.mouse.down();await page.waitForTimeout(900);await page.mouse.up();
  };
  await button.click();
  assert.equal(await page.evaluate(()=>cameraRequests.length),0,'Tap only follows phone');
  await button.click();
  // A camera permission prompt can pause sensor delivery for several seconds.
  await page.evaluate(()=>{emitCameraSensors=false;cameraOutcome='pending';});
  await hold();
  await page.waitForTimeout(3300);
  await page.evaluate(()=>{emitCameraSensors=true;cameraOutcome='ok';resolveCamera();});
  await page.waitForFunction(()=>document.querySelector('.coelum-explorer').dataset.camera==='on');
  assert.equal(await button.getAttribute('aria-pressed'),'true','Camera permission wait must not disable gyro/compass following');
  assert.equal(await page.locator('.coelum-camera').count(),1);
  assert.equal(await page.locator('[data-action="camera-close"]').isVisible(),true);
  assert.equal(await page.locator('.coelum-canvas').evaluate(el=>getComputedStyle(el).opacity),'0.46');
  assert.deepEqual(await page.evaluate(()=>cameraRequests[0].video.facingMode),{exact:'environment'});
  assert.equal(await page.evaluate(()=>cameraRequests[0].audio),false);
  assert.deepEqual(await page.evaluate(()=>[cameraRequests[0].video.width,cameraRequests[0].video.height,cameraRequests[0].video.aspectRatio]),[{ideal:1440},{ideal:1920},undefined],'Portrait asks for a portrait 4:3 frame by size only (iOS squashes a landscape-shaped request; 16:9 crops the field)');
  const initialScale=Number(await sky.getAttribute("data-scale"));assert.ok(initialScale>.6 && initialScale<10,`Initial scale ${initialScale}`);
  const sensorStart=await sky.getAttribute('data-rotation');
  await page.evaluate(()=>{sensorAlpha=35;sensorBeta=95;sensorGamma=15;});
  await page.waitForFunction(before=>document.querySelector('.coelum-full').dataset.rotation!==before,sensorStart);
  assert.equal(await rootEl.getAttribute('data-camera'),'on','Turning/tilting phone moves the model while camera stays active');
  assert.equal(await button.getAttribute('aria-pressed'),'true');
  assert.equal(Number(await sky.getAttribute('data-scale')),initialScale,'Sensor movement preserves camera field of view');
  const before=await sky.getAttribute('data-rotation'),box=await sky.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+45,box.y+box.height/2+12,{steps:5});await page.mouse.up();
  assert.notEqual(await sky.getAttribute('data-rotation'),before,'Pan calibrates the overlay');
  await sky.dispatchEvent('pointerdown',{pointerId:11,isPrimary:true,pointerType:'touch',clientX:box.x+100,clientY:box.y+200});
  await sky.dispatchEvent('pointerdown',{pointerId:12,isPrimary:false,pointerType:'touch',clientX:box.x+200,clientY:box.y+200});
  await sky.dispatchEvent('pointermove',{pointerId:12,pointerType:'touch',clientX:box.x+250,clientY:box.y+200});
  for(const pointerId of [11,12])await sky.dispatchEvent('pointerup',{pointerId,pointerType:'touch'});
  await page.waitForTimeout(100);
  assert.ok(Number(await sky.getAttribute('data-scale'))>initialScale,'Pinch zooms camera and overlay');
  await page.screenshot({path:'/private/tmp/coelum-camera-overlay.png'});
  await page.locator('[data-action="camera-close"]').click();
  assert.equal(await rootEl.getAttribute('data-camera'),'off');
  assert.equal(await page.evaluate(()=>cameraStreams[0].getTracks()[0].readyState),'ended');
  assert.equal(await button.getAttribute('aria-pressed'),'true','Closing camera keeps following');
  // Long press toggles the feed off; short press exits both feed and following.
  const followedRotation=await sky.getAttribute('data-rotation');
  await hold();await page.waitForFunction(()=>document.querySelector('.coelum-explorer').dataset.camera==='on');
  assert.equal(await sky.getAttribute('data-rotation'),followedRotation,'Adding video to normal gyro mode preserves compass/manual alignment');
  await hold();assert.equal(await rootEl.getAttribute('data-camera'),'off');
  await hold();await page.waitForFunction(()=>document.querySelector('.coelum-explorer').dataset.camera==='on');
  await button.click();assert.equal(await button.getAttribute('aria-pressed'),'false');
  assert.equal(await rootEl.getAttribute('data-camera'),'off');
  // Denial, cancellation during a prompt and a late stream cannot leak a camera.
  await page.evaluate(()=>{cameraOutcome='deny';});await hold();
  await page.waitForFunction(()=>document.querySelector('.coelum-toast').textContent.includes('Camera access was not allowed'));
  assert.equal(await rootEl.getAttribute('data-camera'),'off');
  await page.evaluate(()=>{cameraOutcome='pending';});await hold();
  assert.equal(await rootEl.getAttribute('data-camera'),'starting');
  await page.locator('[data-action="camera-close"]').click();await page.evaluate(()=>resolveCamera());
  await page.waitForFunction(()=>cameraStreams.at(-1).getTracks()[0].readyState==='ended');
  assert.equal(await page.locator('.coelum-camera').count(),0);
  await page.evaluate(()=>{cameraOutcome='ok';});await hold();
  await page.waitForFunction(()=>document.querySelector('.coelum-explorer').dataset.camera==='on');
  await page.locator('[data-view="chart"]').click();
  assert.equal(await rootEl.getAttribute('data-camera'),'off','Changing away from Sky stops camera');
  await button.click(); // Stop normal following before denying motion access.
  await page.evaluate(()=>{motionAllowed=false;});await hold();
  await page.waitForFunction(()=>document.querySelector('.coelum-toast').textContent.includes('Motion and orientation access was not allowed'));
  await page.waitForFunction(()=>document.querySelector('.coelum-explorer').dataset.camera==='off');
  assert.equal(await rootEl.getAttribute('data-camera'),'off','Camera mode requires the normal gyro/compass tracker');
  assert.equal(await page.locator('.coelum-camera').count(),0,'Denied motion cannot leave a static camera overlay');
  await page.evaluate(()=>{motionAllowed=true;});
  // Exercise shader with real video pixels, checking orientation and zoom crop.
  const pixels=await page.evaluate(async()=>{
    const {PhoneCamera}=await import('/js/phonecamera.js');
    const host=document.createElement('div');document.body.append(host);const c=new PhoneCamera(host,()=>{});await c.start();
    await new Promise(resolve=>c.video.requestVideoFrameCallback(resolve));
    const geometry=c.geometry(320,240);c.draw(320,240,geometry.radius);
    const gl=c.canvas.getContext('webgl'),sample=(x,y)=>{const a=new Uint8Array(4);gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,a);return [...a];};
    const dpr=c.canvas.width/320;
    const result={center:sample(160*dpr,120*dpr),top:sample(160*dpr,225*dpr),bottom:sample(160*dpr,15*dpr)};
    c.stop();host.remove();return result;
  });
  assert.ok(pixels.center[0]>200 && pixels.center[1]<40,JSON.stringify(pixels));
  assert.ok(pixels.top[1]>200 && pixels.top[0]<40,'Camera image is upright');
  assert.ok(pixels.bottom[2]>200 && pixels.bottom[0]<40,'Camera bottom stays below center');
  // Page suspension and unmount release every track, including active video.
  await hold();await page.waitForFunction(()=>document.querySelector('.coelum-explorer').dataset.camera==='on');
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  assert.equal(await rootEl.getAttribute('data-camera'),'off');
  await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,value:false}));
  await hold();await page.waitForFunction(()=>document.querySelector('.coelum-explorer').dataset.camera==='on');
  await rootEl.evaluate(el=>el.remove());
  await page.waitForFunction(()=>cameraStreams.every(s=>s.getTracks().every(t=>t.readyState==='ended')));
  assert.deepEqual(errors,[]);
  console.log(`${app || 'iMKS'} camera overlay: long/tap gestures, outward video, FOV, gyro/compass movement, permission-prompt delay, pan/pinch, shader pixels, denial, cancellation, mode changes, suspension and unmount passed`);
  await context.close();
  }
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}

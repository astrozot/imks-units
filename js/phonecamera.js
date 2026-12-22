// A local, video-only camera feed. Nothing is recorded or sent to a service.
// Browsers expose resolution/zoom, but no calibrated lens field of view: the
// field comes from the phone model's specifications (cameradevices.js),
// else is estimated from the kind of lens; it is measured by aligning two
// peaks (twopoint.js, driven by the view) or by panning
// (lenscalibration.js), saved per lens and frame shape on this device.
import { grayBytes, predictShift, calibrateFrames } from './lenscalibration.js';
import { DEVICES, deviceById, deviceHints, deviceModel, candidates, lensFocal } from './cameradevices.js';

// A main camera's full 4:3 frame is about 78° across the diagonal (a 26 mm
// full-frame equivalent). Focal lengths below are in units of the frame's
// long side, which video frames share with the photo when they use the
// sensor's full width (16:9 crops the short side).
export const CAMERA_DIAGONAL_FOV = 78;
const RAD = Math.PI / 180;
export const LENS_FOCAL = { main: 1.25 / (2 * Math.tan(CAMERA_DIAGONAL_FOV * RAD / 2)), ultra: .4, tele: 1.9 };

// The camera's frame mapped onto the view's projection, for a frame focal
// length (units of its long side). fill: the frame covers the screen,
// cropped, and the view's diagonal is the crop's; otherwise the whole frame
// fits the screen. gnomonic: the view is projected as the camera's (screen
// offset radius·tan(θ)/2), so the frame is only scaled: radius is twice the
// focal length on screen. Else stereographic (radius·tan(θ/2)), into which
// the frame is resampled. Fields of view in degrees.
export function cameraGeometry(videoWidth, videoHeight, width, height, { focal = LENS_FOCAL.main, fill = false, gnomonic = false } = {}) {
  const f = focal * Math.max(videoWidth, videoHeight);
  const across = 2 * Math.atan(videoWidth / (2 * f)), down = 2 * Math.atan(videoHeight / (2 * f));
  let radius, diagonal;
  if (gnomonic) {
    const scale = (fill ? Math.max : Math.min)(width / videoWidth, height / videoHeight);
    radius = 2 * f * scale;
    diagonal = 2 * Math.atan(Math.hypot(width, height) / radius);
  } else if (fill) {
    const cover = Math.max(width / videoWidth, height / videoHeight);
    diagonal = 2 * Math.atan(Math.hypot(width, height) / (2 * f * cover));
    // Sky uses stereographic r = radius * tan(angle/2), rather than a
    // rectilinear camera's r = focal * tan(angle).
    radius = Math.hypot(width, height) / (2 * Math.tan(diagonal / 4));
  } else {
    // Frame edges bow outwards in the stereographic view, so fitting the
    // edges' midpoints fits the corners too.
    radius = Math.min(width / (2 * Math.tan(across / 4)), height / (2 * Math.tan(down / 4)));
    diagonal = 4 * Math.atan(Math.hypot(width, height) / (2 * radius));
  }
  return { focal: f, radius, diagonal: diagonal / RAD, across: across / RAD, down: down / RAD };
}

function renderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
  if (!gl) throw new Error('Camera overlay requires WebGL on this device.');
  const shaders = [];
  const compile = (type, source) => {
    const shader = gl.createShader(type); shaders.push(shader);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Camera overlay could not start.');
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 uv; void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `precision mediump float;
    varying vec2 uv; uniform sampler2D image; uniform vec2 viewport, source;
    uniform float radius, focal;
    uniform bool gnomonic;
    void main(){
      vec2 q=(uv-.5)*viewport/radius;
      float z=gnomonic?1.:1.-dot(q,q);
      vec2 sampleUV=.5+2.*focal*q/(source*z);
      if(z<=0.||any(lessThan(sampleUV,vec2(0.)))||any(greaterThan(sampleUV,vec2(1.)))) gl_FragColor=vec4(0.,0.,0.,1.);
      else gl_FragColor=texture2D(image,sampleUV);
    }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Camera overlay could not start.');
  gl.useProgram(program);
  const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const loc = Object.fromEntries(['viewport','source','radius','focal','gnomonic'].map(key => [key,gl.getUniformLocation(program,key)]));
  return {
    draw(video, width, height, radius, focal, gnomonic = false) {
      if (!video.videoWidth || video.readyState < 2) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(width*dpr), h = Math.round(height*dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width=w; canvas.height=h; }
      gl.viewport(0,0,w,h);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,video);
      gl.uniform2f(loc.viewport,width,height); gl.uniform2f(loc.source,video.videoWidth,video.videoHeight);
      gl.uniform1f(loc.radius,radius); gl.uniform1f(loc.focal,focal); gl.uniform1i(loc.gnomonic,gnomonic);
      gl.drawArrays(gl.TRIANGLES,0,6);
    },
    destroy() {
      gl.deleteTexture(texture); gl.deleteBuffer(buffer); gl.deleteProgram(program); shaders.forEach(s=>gl.deleteShader(s));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

// Ask for a 4:3 frame (the sensor's whole field; 16:9 crops it) shaped like
// the screen (or the other way, where the browser takes it so: see learn). Phones rotate the sensor's landscape frames in portrait; a
// landscape request then makes iOS Safari scale the upright portrait image
// into a landscape frame, squashing it vertically. Width and height only:
// with aspectRatio (or resizeMode) iOS Safari delivered such a squashed
// landscape frame in portrait (iPhone 12, 2026-12-15). 1920×1440 is a
// native 4:3 format of iPhones (and many Android phones): a size the camera
// does not have could be scaled to, distorting the image.
// The screen's shape, as the orientation media query that announces turns
// sees it (screen.orientation can change before or after it).
const portrait = () => matchMedia('(orientation: portrait)').matches;
export const frameSize = (upright = portrait()) => upright
  ? { width: { ideal: 1440 }, height: { ideal: 1920 } }
  : { width: { ideal: 1920 }, height: { ideal: 1440 } };
// A frame shaped against the screen (landscape on a portrait phone) is
// a squashed one, or one the browser has not yet turned.
// Which shape to ask for, learnt per screen shape and saved: browsers
// differ on whether the size asked for is the upright frame's or the
// sensor's (iOS Safari in portrait answered a portrait request with a
// landscape frame, iPhone 12, 2026-12-22). A request that brought a frame
// shaped against the screen is swapped for the other, and the one that
// works is kept.
const screenShape = () => portrait() ? 'portrait' : 'landscape';
const askUpright = () => portrait() !== Boolean(loadStore().swapped?.[screenShape()]);
const request = () => frameSize(askUpright());
const learn = (upright) => {
  const store = loadStore(), shape = screenShape(), swap = upright !== portrait();
  if (Boolean(store.swapped?.[shape]) === swap) return;
  store.swapped = { ...store.swapped, [shape]: swap }; saveStore(store);
};
const misshapen = video => video.videoWidth && video.videoHeight && video.videoWidth !== video.videoHeight && portrait() !== video.videoHeight > video.videoWidth;

// The back cameras a browser lists, by label (iOS names each lens; Android
// often lists only the main one). Virtual cameras ("Dual", "Triple") switch
// lens by themselves, changing the field of view unseen: never chosen.
// Labels follow the phone's language (Italian iOS: "Fotocamera posteriore",
// "… doppia grandangolare posteriore", "… ultra grandangolare …").
const FRONT = /front|user|selfie|anterior|frontal|avant|delantera|vorder|voorkant|前|インカメラ/i;
const ULTRA = /ultra|0[.,]5/i, TELE = /tele/i;
const VIRTUAL = /dual|triple|doppi|tripl|double|doble|dupla|dubbel|zwei|zweifach|dreifach|drievoudig|duo|двойн|тройн|双|三|デュアル|トリプル|듀얼|트리플/i;
export function backLenses(devices) {
  const cameras = devices.filter(d => d.kind === 'videoinput' && d.label && !FRONT.test(d.label));
  const out = cameras.filter(d => !VIRTUAL.test(d.label)).map(d => {
    const kind = ULTRA.test(d.label) ? 'ultra' : TELE.test(d.label) ? 'tele' : 'main';
    return { deviceId: d.deviceId, label: d.label, kind };
  });
  // Name them for a picker: 1×, 0.5×, Tele; several of a kind by number.
  const base = { main: '1×', ultra: '0.5×', tele: 'Tele' };
  for (const lens of out) {
    const same = out.filter(l => l.kind === lens.kind);
    lens.name = same.length > 1 ? `${base[lens.kind]} (${same.indexOf(lens) + 1})` : base[lens.kind];
  }
  return out;
}

// Saved per device: the chosen lens and each lens's calibration, keyed by
// lens label and frame size (long × short side).
// v2: calibrations from squashed iOS frames (aspectRatio requests) dropped.
const STORE = 'imks-camera-lens-v2';
const loadStore = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
const saveStore = store => { try { localStorage.setItem(STORE, JSON.stringify(store)); } catch { /* private mode */ } };
// The video's delay behind the orientation sensors when not measured (ms),
// by the clock that stamps frames (capture time, or the frame callback).
const DEFAULT_DELAY = { capture: 40, display: 70 };

export class PhoneCamera {
  constructor(container, changed, { onFrame = () => {} } = {}) {
    this.container=container; this.changed=changed; this.onFrame=onFrame; this.generation=0; this.stream=null; this.pending=false;
    this.lenses=[]; this.lens=null; this.listeners=new Set(); this.frameTime=null; this.clock='display'; this.calibration=null;
    // The phone model: chosen (saved), else the models this screen (or
    // Android's model name) may be. alignment: two-peak alignment state.
    this.hints=null; this.possible=[]; this.alignment=null; this.trial=null;
  }
  get active() { return Boolean(this.stream); }
  // Panels listen for lens, calibration and progress changes.
  listen(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  notify() { for (const fn of this.listeners) fn(this); }
  async open(video, generation) {
    if (video.width?.ideal && video.height?.ideal) this.asked=video.height.ideal>video.width.ideal;
    const stream=await navigator.mediaDevices.getUserMedia({ audio:false, video });
    if (generation!==this.generation) { stream.getTracks().forEach(t=>t.stop()); return null; }
    return stream;
  }
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable. Open the app over HTTPS on a phone.');
    const generation=++this.generation;
    this.pending=true; this.changed();
    let stream;
    try {
      // Require an outward-facing camera; never silently show a mirrored selfie.
      stream=await this.open({ facingMode:{exact:'environment'}, ...request() },generation);
      if (!stream) return false;
      this.stream=stream;
      // Labels are listed after permission. Use the saved lens, else stay
      // on the browser's choice unless it is a virtual or ultra-wide camera.
      const devices=await navigator.mediaDevices.enumerateDevices().catch(()=>[]);
      if (generation!==this.generation) { stream.getTracks().forEach(t=>t.stop()); return false; }
      this.lenses=backLenses(devices);
      this.identify();
      const current=stream.getVideoTracks()[0]?.getSettings().deviceId, saved=loadStore().lens;
      const currentLens=this.lenses.find(l=>l.deviceId===current);
      // Among several "main" cameras (a virtual one with an unknown name),
      // the plain back camera has the shortest label.
      const mains=this.lenses.filter(l=>l.kind==='main').sort((a,b)=>a.label.length-b.label.length);
      const choice=this.lenses.find(l=>l.label===saved) || (mains.length===1 && currentLens===mains[0] ? currentLens : mains[0]);
      if (choice && choice.deviceId!==current) {
        stream.getTracks().forEach(t=>t.stop());
        stream=this.stream=await this.open({deviceId:{exact:choice.deviceId},...request()},generation);
        if (!stream) return false;
      }
      this.lens=choice || currentLens || null;
      const video=this.video=document.createElement('video');
      video.muted=true; video.autoplay=true; video.playsInline=true; video.hidden=true; video.srcObject=stream;
      this.container.append(video);
      const canvas=this.canvas=document.createElement('canvas'); canvas.className='coelum-camera'; canvas.setAttribute('aria-hidden','true');
      this.container.prepend(canvas); this.renderer=renderer(canvas);
      // The frame's size or shape changed (turning the phone, a new
      // request): views fit it again, and the lens panel shows it.
      // A frame still shaped against the screen once things are quiet is
      // asked for again: iOS can deliver the squashed landscape frame only
      // after playback started, when the check at start saw no size yet.
      // Not at once: while the phone turns, the frame and the screen change
      // shape at different moments, and asking then fixed the old shape.
      video.addEventListener('resize',()=>{
        if (generation!==this.generation) return;
        this.checkShape(generation);
        if (!this.pending) { this.changed(); this.notify(); }
      });
      await video.play();
      if (generation!==this.generation) return false;
      await this.reshape(generation);
      if (generation!==this.generation) return false;
      // Still shaped against the screen (iOS in portrait, before the phone
      // is ever turned): open the camera afresh, once.
      if (misshapen(video)) await this.reopen(generation);
      if (generation!==this.generation) return false;
      this.watch(this.stream,generation);
      // Turning the phone flips the frame's shape: ask again (for the shape
      // the media query just announced) so it is never scaled into the old
      // orientation's aspect.
      this.orientation=matchMedia('(orientation: portrait)');
      this.rotated=()=>{
        if (generation!==this.generation) return;
        this.reshapes=null; this.turned=performance.now();
        this.asked=askUpright();
        for (const track of this.stream?.getVideoTracks() || []) track.applyConstraints({...track.getConstraints(),...request()}).catch(()=>{});
        this.checkShape(generation);
      };
      this.orientation.addEventListener('change',this.rotated);
      this.pending=false; this.changed(); this.notify();
      const frame=(now,meta)=>{
        if (generation!==this.generation) return;
        // When the frame was taken, if the browser says (same clock as the
        // sensors' events), else when it was handed to the page.
        const capture=meta?.captureTime;
        if (Number.isFinite(capture) && Math.abs(now-capture)<1000) { this.frameTime=capture; this.clock='capture'; }
        else { this.frameTime=now ?? performance.now(); this.clock='display'; }
        if (this.view) this.draw(...this.view);
        this.calibration?.frame(this.frameTime);
        this.onFrame();
        if (video.requestVideoFrameCallback) this.videoFrame=video.requestVideoFrameCallback(frame);
        else this.animation=requestAnimationFrame(frame);
      };
      frame(performance.now());
      return true;
    } catch (error) {
      stream?.getTracks().forEach(t=>t.stop());
      if (generation!==this.generation) return false;
      this.stop();
      if (error.name==='NotAllowedError') throw new Error('Camera access was not allowed. You can enable it in the browser’s site settings.');
      if (['NotFoundError','OverconstrainedError'].includes(error.name)) throw new Error('No outward-facing camera is available on this device.');
      throw error;
    }
  }
  // A frame shaped against the screen: ask again and wait (at most a
  // second each) for the video to follow.
  async reshape(generation) {
    // At most three tries per start or turn of the phone (a camera that
    // keeps the wrong shape must not make the video flicker for ever).
    if (this.reshaping || this.reshapes?.generation===generation && this.reshapes.count>=3) return;
    if (this.reshapes?.generation!==generation) this.reshapes={generation,count:0};
    this.reshapes.count++; this.reshaping=true;
    try { await this.reshapeOnce(generation); } finally { this.reshaping=false; }
    if (generation===this.generation && !this.pending) { this.changed(); this.notify(); }
  }
  // One try: the learnt request again (it may simply not have been
  // applied yet), then the other shape's; the one that brings a frame
  // shaped as the screen is kept (learn), and the video is left as it is
  // otherwise, never asked back into the wrong shape.
  async reshapeOnce(generation) {
    const video=this.video;
    const ask=async upright=>{
      const resized=new Promise(resolve=>{ video.addEventListener('resize',resolve,{once:true}); setTimeout(resolve,1000); });
      for (const track of this.stream?.getVideoTracks() || []) {
        const { deviceId, facingMode }=track.getConstraints();
        await track.applyConstraints({ ...(deviceId ? { deviceId } : {}), ...(facingMode ? { facingMode } : {}), ...frameSize(upright) }).catch(()=>{});
      }
      this.asked=upright;
      await resized;
    };
    for (const upright of [askUpright(),!askUpright()]) {
      if (!video || !misshapen(video) || generation!==this.generation) break;
      await ask(upright);
      if (generation!==this.generation) return;
      if (!misshapen(video)) { learn(upright); return; }
    }
    if (generation===this.generation && video && misshapen(video)) console.warn('Camera frame shaped against the screen', video.videoWidth, video.videoHeight);
  }
  // Check the frame's shape once the camera and the screen are quiet (a
  // second without resizing or turning).
  checkShape(generation) {
    clearTimeout(this.shapeTimer);
    this.shapeTimer=setTimeout(()=>{
      if (generation!==this.generation || !this.video) return;
      if (this.reshaping || this.pending || this.switching) { this.checkShape(generation); return; }
      if (misshapen(this.video)) this.reshape(generation);
    },1000);
  }
  // The camera opened anew (the same lens), for a frame that kept the
  // wrong shape.
  async reopen(generation) {
    const track=this.stream?.getVideoTracks()[0], deviceId=track?.getSettings().deviceId;
    this.stream?.getTracks().forEach(t=>t.stop());
    await new Promise(resolve=>setTimeout(resolve,300));
    if (generation!==this.generation) return;
    const stream=await this.open(deviceId ? {deviceId:{exact:deviceId},...request()} : {facingMode:{exact:'environment'},...request()},generation);
    if (!stream) return;
    this.stream=stream; this.reopened=true;
    const resized=new Promise(resolve=>{ this.video.addEventListener('resize',resolve,{once:true}); setTimeout(resolve,1000); });
    this.video.srcObject=stream;
    await this.video.play().catch(()=>{});
    await resized;
    if (generation!==this.generation) return;
    this.reshapes=null; await this.reshape(generation);
  }
  watch(stream,generation) {
    for (const track of stream.getVideoTracks()) track.addEventListener('ended',()=>{ if (generation===this.generation && this.stream===stream) this.stop(); },{once:true});
  }
  // Another of the back cameras (the 0.5× ultra-wide, a telephoto).
  async useLens(deviceId) {
    const lens=this.lenses.find(l=>l.deviceId===deviceId);
    if (!lens || !this.active || this.pending || lens===this.lens) return;
    this.cancelCalibration(); this.cancelAlignment(); this.reshapes=null;
    const generation=this.generation, old=this.stream;
    this.switching=true; this.notify();
    try {
      old.getTracks().forEach(t=>t.stop());
      const stream=await this.open({deviceId:{exact:deviceId},...request()},generation);
      if (!stream) return;
      // The views rescale for the new lens at once (the zoom selector
      // keeps the zoom shown), before its first frame.
      this.stream=stream; this.lens=lens; this.notify();
      this.video.srcObject=stream; this.watch(stream,generation);
      const store=loadStore(); store.lens=lens.label; saveStore(store);
      await this.video.play().catch(()=>{});
      await this.reshape(generation);
      this.changed();
    } catch {
      if (generation===this.generation) { this.stop(); throw new Error('That camera could not be opened.'); }
    } finally { this.switching=false; this.notify(); }
  }
  // A lens's magnification relative to the main camera (its focal length
  // over the main's): from the model's specifications, else by kind.
  lensRatio(lens=this.lens) {
    const focal=kind=>lensFocal(kind,this.device(),this.possible)?.focal || LENS_FOCAL[kind];
    return focal(lens?.kind || 'main')/focal('main');
  }
  // Calibration records of the current lens and frame size.
  key() {
    const w=this.video?.videoWidth, h=this.video?.videoHeight;
    return w && h ? `${this.lens?.label || 'default'}|${Math.max(w,h)}x${Math.min(w,h)}` : null;
  }
  record() { const key=this.key(); return key ? loadStore().lenses?.[key] || null : null; }
  saveRecord(record) {
    const key=this.key(); if (!key) return;
    const store=loadStore(); store.lenses ||= {};
    if (record) store.lenses[key]={...record,at:new Date().toISOString().slice(0,10)}; else delete store.lenses[key];
    saveStore(store); this.redraw(); this.notify();
  }
  // The models this device may be; Android's model name comes later.
  identify() {
    if (this.hints) return;
    this.hints=deviceHints(); this.possible=candidates(this.hints);
    deviceModel().then(model=>{ if (!model) return; this.hints={...this.hints,model}; this.possible=candidates(this.hints); this.redraw(); this.notify(); });
  }
  device() { return deviceById(loadStore().device); }
  chooseDevice(id) {
    const store=loadStore();
    if (id && deviceById(id)) store.device=id; else delete store.device;
    saveStore(store); this.redraw(); this.notify();
  }
  // The lens's focal length from the specifications: { focal, device } for
  // the chosen model, { focal, shared } when all candidates agree, or null.
  specified() { return lensFocal(this.lens?.kind || 'main',this.device(),this.possible); }
  // Focal length in units of the frame's long side: while aligning, the
  // trial; then measured or adjusted; else the model's; else by lens.
  focalRatio() { return this.trial || this.record()?.focal || this.specified()?.focal || LENS_FOCAL[this.lens?.kind || 'main']; }
  calibrated() { const r=this.record(); return r ? r.source : null; }
  // Two-peak alignment, driven by the view (its drags): step 1 and 2 are
  // the two peaks. setTrial shows a focal length while dragging.
  beginAlignment() {
    if (!this.active || this.pending) return false;
    this.cancelCalibration(); this.alignment={step:1,key:this.key()}; this.trial=null; this.notify(); return true;
  }
  setTrial(focal) { if (this.alignment) { this.trial=focal; this.redraw(); } }
  alignmentStep(step) { if (this.alignment) { this.alignment.step=step; this.notify(); } }
  finishAlignment(focal) {
    const a=this.alignment; if (!a) return null;
    this.alignment=null; this.trial=null;
    if (this.key()!==a.key) { this.notify(); return null; }
    const r=this.record(), spec=this.specified()?.focal;
    const record={...(r||{}),focal,source:'peaks',...(spec ? {specified:spec} : {})};
    delete record.error;
    this.saveRecord(record);
    return {...record,...this.geometry(1,1)};
  }
  cancelAlignment() { if (!this.alignment) return; this.alignment=null; this.trial=null; this.redraw(); this.notify(); }
  // How long a frame lags behind the sensors (ms), on the current frame clock.
  delay() { const r=this.record(); return Number.isFinite(r?.delay) && r.clock===this.clock ? r.delay : DEFAULT_DELAY[this.clock]; }
  // When the latest frame shows the scene: draw the overlay for the phone's
  // attitude then, so it does not run ahead of the video while turning.
  poseTime() { return (this.frameTime ?? performance.now()) - this.delay(); }
  // Fine-tune the field of view by hand (factor > 1 narrows it).
  adjust(factor) {
    const r=this.record();
    const measured=r?.source?.match(/^(pan|peaks)/)?.[1];
    this.saveRecord({...(r||{}),focal:this.focalRatio()*factor,source:measured ? `${measured}, adjusted` : 'adjusted'});
  }
  resetLens() { this.cancelCalibration(); this.cancelAlignment(); this.saveRecord(null); }
  // gnomonic: the view uses the camera's projection (cameraGeometry).
  draw(width,height,radius,gnomonic=false) {
    this.view=[width,height,radius,gnomonic];
    if (this.active && !this.pending && this.video?.videoWidth) this.renderer?.draw(this.video,width,height,radius,this.focalRatio()*Math.max(this.video.videoWidth,this.video.videoHeight),gnomonic);
  }
  redraw() { if (this.view) this.draw(...this.view); }
  geometry(width,height,options={}) { return cameraGeometry(this.video.videoWidth,this.video.videoHeight,width,height,{focal:this.focalRatio(),...options}); }

  // Measure the lens by panning: rotationAt(time) gives the phone camera
  // (world-to-camera rows) at a time in the frames' clock; hold() keeps the
  // sensor history that long and returns its release. Small grey frames are
  // recorded while the user pans, then matched (lenscalibration.js).
  // Resolves to the saved record, or rejects with a message for the user.
  calibrate({ rotationAt, hold = () => () => {} }) {
    if (!this.active || this.pending) return Promise.reject(new Error('Start the camera first.'));
    if (!this.video.requestVideoFrameCallback) return Promise.reject(new Error('This browser cannot time camera frames; set the field of view by hand.'));
    this.cancelCalibration(); this.cancelAlignment();
    const video=this.video, long=200, release=hold();
    return new Promise((resolve, reject) => {
      const scale=long/Math.max(video.videoWidth,video.videoHeight), w=Math.round(video.videoWidth*scale), h=Math.round(video.videoHeight*scale);
      const canvas=document.createElement('canvas'); canvas.width=w; canvas.height=h;
      const g=canvas.getContext('2d',{willReadFrequently:true});
      const frames=[], started=performance.now(), assumed=this.focalRatio()*long, delay=this.delay(), key=this.key(), clock=this.clock;
      let previous=null, turned=0, reversals=0, lastSign=0, done=false;
      const finish=(error,result)=>{ if (done) return; done=true; this.calibration=null; release(); this.notify(); error ? reject(error) : resolve(result); };
      const compute=async()=>{
        state.phase='computing'; state.progress=0; this.notify();
        const fit=await calibrateFrames(frames,rotationAt,assumed,{delay,onProgress:p=>{ if (!done) { state.progress=p; this.notify(); } }});
        if (done) return;
        if (this.key()!==key) { finish(new Error('The camera changed during calibration; try again.')); return; }
        const ratio=fit && fit.focal/long;
        if (!fit || fit.n<25) { finish(new Error('Not enough detail: point at the landscape (not the sky) and pan slowly left and right.')); return; }
        if (!(ratio>.2 && ratio<5) || !(fit.relativeError<.03)) { finish(new Error('The calibration was not consistent: pan slowly and smoothly, and try again.')); return; }
        const record={focal:ratio,delay:Math.round(fit.delay),clock,source:'pan',error:fit.relativeError};
        this.saveRecord(record); finish(null,{...record,...this.geometry(1,1)});
      };
      const state=this.calibration={
        phase:'panning', progress:0, cancel:()=>finish(new Error('Calibration cancelled.')),
        frame:(t)=>{
          if (done || state.phase!=='panning') return;
          if (this.key()!==key || this.clock!==clock) { finish(new Error('The camera changed during calibration; try again.')); return; }
          g.drawImage(video,0,0,w,h);
          frames.push({t,gray:grayBytes(g.getImageData(0,0,w,h).data,w,h),width:w,height:h});
          // How far the phone has turned, and how often it turned back.
          const r=rotationAt(t-delay);
          if (r && previous) {
            const step=predictShift(previous,r);
            if (step) {
              turned+=Math.hypot(...step)/RAD;
              const sign=Math.abs(step[0])>1.5e-3 ? Math.sign(step[0]) : 0;
              if (sign && lastSign && sign!==lastSign) reversals++;
              if (sign) lastSign=sign;
            }
          }
          if (r) previous=r;
          state.progress=Math.min(1,turned/80,(reversals+1)/4,frames.length/120);
          this.notify();
          const elapsed=performance.now()-started;
          if (state.progress>=1 || frames.length>=700 || elapsed>25000) {
            if (turned<15) finish(new Error('The phone hardly turned: pan slowly left and right across the landscape.'));
            else compute().catch(error=>finish(error));
          }
        },
      };
      this.notify();
    });
  }
  cancelCalibration() { this.calibration?.cancel(); }
  stop() {
    this.cancelCalibration(); this.cancelAlignment();
    this.generation++; this.pending=false; clearTimeout(this.shapeTimer);
    this.orientation?.removeEventListener('change',this.rotated); this.orientation=this.rotated=null;
    this.stream?.getTracks().forEach(t=>t.stop()); this.stream=null;
    if (this.videoFrame) this.video?.cancelVideoFrameCallback(this.videoFrame);
    cancelAnimationFrame(this.animation); this.videoFrame=this.animation=0;
    if (this.video) { this.video.pause(); this.video.srcObject=null; this.video.remove(); this.video=null; }
    this.renderer?.destroy(); this.renderer=null; this.canvas?.remove(); this.canvas=null; this.view=null; this.frameTime=null;
    this.changed(); this.notify();
  }
}

// --- The lens panel, shared by Coelum and Terra: the back cameras, the
// field of view (estimated or measured), calibration by panning, and fine
// adjustment by hand.
const CSS = `.camera-lens{position:absolute;z-index:6;left:12px;right:12px;max-width:380px;margin:0 auto;padding:12px 14px;border-radius:16px;background:rgba(14,22,30,.78);color:#fff;font:14px/1.35 system-ui,-apple-system,sans-serif;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 18px #0006}
.camera-lens[hidden]{display:none}
.camera-lens-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:650;margin-bottom:8px}
.camera-lens-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px}
.camera-lens button{min-height:34px;padding:5px 12px;border:0;border-radius:12px;background:#ffffff24;color:#fff;font:inherit;font-weight:600;cursor:pointer}
.camera-lens button[aria-pressed="true"]{background:#f0b44c;color:#1d2b26}
.camera-lens button:disabled{opacity:.45;cursor:default}
.camera-lens button.camera-lens-wide{flex:1}
.camera-lens-close{min-width:34px;padding:0!important}
.camera-lens p{margin:6px 0 0;opacity:.86;font-size:13px}
.camera-lens select{flex:1;min-width:0;min-height:34px;padding:4px 8px;border:0;border-radius:12px;background:#ffffff24;color:#fff;font:inherit}
.camera-lens select option,.camera-lens select optgroup{color:#000}
.camera-lens p.camera-lens-step{opacity:1;font-size:14px}
.camera-lens-bar{height:5px;border-radius:3px;background:#ffffff2a;overflow:hidden;margin-top:8px}
.camera-lens-bar span{display:block;height:100%;width:0;background:#f0b44c}`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// --- The phone model setting (the apps' Options / Configuration): which
// model the camera's lenses are taken from. Saved with the lens records;
// the cameras read it at each draw.
const deviceOptions = (chosen, possible) => {
  const option = d => `<option value="${esc(d.id)}" ${d.id === chosen ? 'selected' : ''}>${esc(d.name)}</option>`;
  const groups = possible.length ? [`<optgroup label="Matching this device">${possible.map(option).join('')}</optgroup>`] : [];
  for (const family of ['iPhone', 'iPad', 'Android']) {
    const rest = DEVICES.filter(d => d.family === family && !possible.includes(d));
    if (rest.length) groups.push(`<optgroup label="${family}">${rest.map(option).join('')}</optgroup>`);
  }
  return `<option value="" ${chosen ? '' : 'selected'}>${possible.length > 1 ? 'Not chosen' : possible.length ? `Not chosen (${esc(possible[0].name)})` : 'Other / not listed'}</option>${groups.join('')}`;
};
// Fill a <select> with the models (those this device may be first) and
// save the choice; onChange() after a change. Android's model name, when
// the browser gives it, comes later and refines the list.
export function bindPhoneModel(select, { onChange = () => {} } = {}) {
  let hints = deviceHints(), possible = candidates(hints);
  const fill = () => { select.innerHTML = deviceOptions(loadStore().device || '', possible); };
  fill();
  deviceModel().then(model => { if (model) { hints = { ...hints, model }; possible = candidates(hints); fill(); } });
  select.addEventListener('change', () => {
    const store = loadStore();
    if (select.value && deviceById(select.value)) store.device = select.value; else delete store.device;
    saveStore(store); onChange(select.value || null);
  });
  return { refresh: fill };
}
// Where the field of view comes from, in words.
function fieldSource(camera) {
  const source = camera.calibrated(), spec = camera.specified();
  if (source === 'peaks') return 'measured on two peaks';
  if (source === 'peaks, adjusted') return 'measured on two peaks, adjusted by hand';
  if (source === 'pan') return 'measured by panning';
  if (source === 'pan, adjusted') return 'measured, adjusted by hand';
  if (source === 'adjusted') return 'adjusted by hand';
  if (spec?.device) return `from the ${spec.device.name} specifications${spec.device.approx ? ' (approximate)' : ''}`;
  if (spec?.shared) return `from the specifications of ${spec.shared.length > 1 ? 'the models with this screen' : spec.shared[0].name}`;
  return 'estimated';
}
// --- The zoom selector over the camera view, as in phone camera apps: a
// button for each back lens, by its magnification relative to the main
// camera (.5, 1×, 3). The active lens's button (yellow on grey) shows the
// zoom shown (lens × the view's digital zoom, e.g. 0.6×) and resets the
// digital zoom when tapped; another lens's switches to it. While pinching,
// track() takes the lens a phone camera app would for the zoom reached
// (the longest lens not beyond it) as soon as the zoom crosses it, keeping
// the zoom shown; settle() ends the pinch. getZoom/setZoom: the view's
// digital zoom (1: the frame's own field). minZoom(): how far a pinch may
// go below 1 (towards a wider lens).
const ZOOM_CSS = `.camera-zoom{position:absolute;z-index:5;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:2px;padding:3px;border-radius:999px;background:rgba(0,0,0,.22)}
.camera-zoom[hidden]{display:none}
.camera-zoom button{width:38px;height:38px;padding:0;border:0;border-radius:50%;background:transparent;color:#fff;font:600 12px/1 system-ui,-apple-system,sans-serif;text-shadow:0 1px 3px #000a;cursor:pointer}
.camera-zoom button[aria-pressed="true"]{background:rgba(58,58,60,.82);color:#ffd60a;font-size:13px;text-shadow:none}
.camera-zoom button:disabled{cursor:default}`;
const zoomLabel = z => { const r = Math.round(z * 10) / 10; return r < 1 ? `.${Math.round(r * 10)}` : `${Number.isInteger(r) ? r : r.toFixed(1)}`; };
export function zoomSelector(camera, { getZoom, setZoom }) {
  if (!document.getElementById('camera-zoom-css')) {
    const style = document.createElement('style'); style.id = 'camera-zoom-css'; style.textContent = ZOOM_CSS; document.head.append(style);
  }
  const element = document.createElement('div');
  element.className = 'camera-zoom'; element.hidden = true; element.setAttribute('role', 'group'); element.setAttribute('aria-label', 'Camera zoom');
  const lenses = () => (camera.lenses.length ? camera.lenses : camera.lens ? [camera.lens] : [{ deviceId: '', kind: 'main', name: '1×' }])
    .map(lens => ({ lens, ratio: camera.lensRatio(lens) })).sort((a, b) => a.ratio - b.ratio);
  const current = () => camera.lens || camera.lenses.find(l => l.kind === 'main') || null;
  const minZoom = (lens = current()) => Math.min(1, lenses()[0].ratio / camera.lensRatio(lens));
  const update = () => {
    element.hidden = !camera.active || camera.pending;
    if (element.hidden) return;
    const zoom = getZoom(), active = current(), shown = camera.lensRatio(active) * zoom;
    element.innerHTML = lenses().map(({ lens, ratio }) => {
      const on = lens === active || (!active && lens.kind === 'main'), changed = on && Math.abs(zoom - 1) > .01;
      const text = on ? `${changed ? zoomLabel(shown) : zoomLabel(ratio)}×` : zoomLabel(ratio);
      return `<button type="button" data-device="${esc(lens.deviceId)}" aria-pressed="${on}" ${camera.switching ? 'disabled' : ''} aria-label="${esc(lens.name || '')} ${zoomLabel(on ? shown : ratio)}×${changed ? ', tap for ' + zoomLabel(ratio) + '×' : ''}">${text}</button>`;
    }).join('');
  };
  // The lens changed: while pinching, the zoom shown is kept (the digital
  // zoom rescaled); after a tap, the zoom asked for; else the lens's own.
  let shownLens = current(), wanted = null, pinching = false;
  const changed = () => {
    const lens = current();
    if (lens !== shownLens) {
      const before = shownLens; shownLens = lens;
      if (lens && before) {
        const keep = getZoom() * camera.lensRatio(before) / camera.lensRatio(lens);
        setZoom(Math.min(8, Math.max(minZoom(lens), wanted ?? (pinching ? keep : 1))));
      }
      wanted = null;
      if (pinching) track();
    }
    update();
  };
  const use = (lens, zoom) => {
    if (lens === current()) { setZoom(zoom); update(); return; }
    wanted = zoom;
    camera.useLens(lens.deviceId).catch(() => { /* the camera says */ }).finally(() => { wanted = null; update(); });
  };
  element.addEventListener('click', event => {
    const button = event.target.closest('button[data-device]'); if (!button || camera.switching) return;
    const lens = camera.lenses.find(l => l.deviceId === button.dataset.device);
    use(lens || current(), 1);
  });
  // The lens for the zoom shown: the longest not beyond it. Going back to
  // a shorter lens waits until the zoom is 2% below the current one's, so a
  // zoom held at a lens's step does not switch to and fro.
  const target = () => {
    const shown = camera.lensRatio(current()) * getZoom(), list = lenses();
    const at = [...list].reverse().find(l => l.ratio <= shown * 1.001) || list[0];
    const own = camera.lensRatio(current());
    return at.ratio < own && shown > own * .98 ? null : at;
  };
  const track = () => {
    pinching = true; update();
    if (!camera.active || camera.pending || camera.switching) return;
    const t = target();
    if (t && t.lens !== current() && t.lens.deviceId) camera.useLens(t.lens.deviceId).catch(() => {});
  };
  const settle = () => {
    pinching = false;
    if (!camera.active || camera.pending || camera.switching) return;
    const t = target();
    if (t && t.lens !== current() && t.lens.deviceId) { pinching = true; camera.useLens(t.lens.deviceId).catch(() => {}).finally(() => { pinching = false; settle(); }); }
    else if (getZoom() < 1) { setZoom(1); update(); }
  };
  const off = camera.listen(changed);
  return { element, update, track, settle, minZoom: () => minZoom(), destroy() { off(); element.remove(); } };
}

// rotationAt(time): the phone camera's rotation then (null when not
// following); hold(): keeps the tracker's history for a calibration and
// returns its release; onToggle(open) when the panel opens or closes.
// twoPeaks: the view supports alignment on two peaks (its drags drive it).
// settings: where the app's phone model setting is (for the hint).
export function lensPanel(camera, { rotationAt, hold, say = () => {}, onToggle = () => {}, twoPeaks = false, settings = 'the settings' }) {
  if (!document.getElementById('camera-lens-css')) {
    const style = document.createElement('style'); style.id = 'camera-lens-css'; style.textContent = CSS; document.head.append(style);
  }
  const panel = document.createElement('div');
  panel.className = 'camera-lens'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Camera lens');
  let message = '';
  const render = () => {
    if (panel.hidden) return;
    if (!camera.active || camera.pending || !camera.video?.videoWidth) { panel.innerHTML = '<div class="camera-lens-head"><span>Lens</span><button type="button" class="camera-lens-close" data-lens="close" aria-label="Close">✕</button></div><p>Starting the camera…</p>'; return; }
    const g = camera.geometry(1, 1), source = camera.calibrated(), calibrating = camera.calibration, aligning = camera.alignment;
    const status = fieldSource(camera) + (fieldSource(camera) === 'estimated' ? `: choose the phone model in ${settings}` : '');
    if (aligning) {
      panel.innerHTML = `<div class="camera-lens-head"><span>Align two peaks · ${aligning.step} of 2</span><button type="button" class="camera-lens-close" data-lens="close" aria-label="Close">✕</button></div>
        <p class="camera-lens-step" role="status">${aligning.step === 1
          ? 'Drag a peak of the drawing (its dot, or a point of the skyline) onto the same peak in the camera image.'
          : 'Now drag a second peak, far from the first (best near the other side of the screen), onto its place in the image. The first stays put; the field of view follows.'}</p>
        <p>Field of view ${g.across.toFixed(1)}° × ${g.down.toFixed(1)}°</p>
        ${message ? `<p role="status">${esc(message)}</p>` : ''}
        <div class="camera-lens-row"><button type="button" class="camera-lens-wide" data-lens="align-cancel">Cancel</button></div>`;
      return;
    }
    const lenses = camera.lenses.length > 1 ? `<div class="camera-lens-row" role="group" aria-label="Camera">${camera.lenses.map(l => `<button type="button" data-lens="use" data-device="${esc(l.deviceId)}" aria-pressed="${l === camera.lens}" title="${esc(l.label)}" ${camera.switching || calibrating ? 'disabled' : ''}>${esc(l.name)}</button>`).join('')}</div>` : '';
    panel.innerHTML = `<div class="camera-lens-head"><span>Lens${camera.lens ? ` · ${esc(camera.lens.name)}` : ''}</span><button type="button" class="camera-lens-close" data-lens="close" aria-label="Close">✕</button></div>
      ${lenses}
      <p>Field of view ${g.across.toFixed(1)}° × ${g.down.toFixed(1)}° · ${camera.video.videoWidth}×${camera.video.videoHeight} · ${status}${source?.startsWith('pan') ? ` · video delay ${camera.delay()} ms` : ''}</p>
      ${calibrating ? `<p>${calibrating.phase === 'computing' ? 'Measuring the lens…' : 'Pan slowly left and right across the landscape, a few times…'}</p><div class="camera-lens-bar"><span style="width:${Math.round(calibrating.progress * 100)}%"></span></div><div class="camera-lens-row"><button type="button" class="camera-lens-wide" data-lens="cancel">Cancel</button></div>`
        : `<div class="camera-lens-row">${twoPeaks ? '<button type="button" class="camera-lens-wide" data-lens="align">Align two peaks</button>' : ''}<button type="button" class="camera-lens-wide" data-lens="calibrate">Calibrate by panning</button></div>
      <div class="camera-lens-row" role="group" aria-label="Adjust the field of view"><button type="button" data-lens="wider" aria-label="Wider field of view">Wider</button><button type="button" data-lens="narrower" aria-label="Narrower field of view">Narrower</button><button type="button" data-lens="reset" ${source ? '' : 'disabled'}>Reset</button></div>`}
      ${message ? `<p role="status">${esc(message)}</p>` : ''}`;
  };
  let shown = null;
  const off = camera.listen(() => {
    const bar = panel.querySelector('.camera-lens-bar span'), phase = camera.calibration?.phase || (camera.alignment ? `align${camera.alignment.step}` : null);
    // Progress alone: update the bar without rebuilding the buttons.
    if (bar && phase && phase === shown) bar.style.width = `${Math.round(camera.calibration.progress * 100)}%`;
    else { shown = phase; render(); }
  });
  panel.addEventListener('click', async event => {
    const button = event.target.closest('button[data-lens]'); if (!button) return;
    const action = button.dataset.lens;
    if (action === 'close') { camera.cancelAlignment(); show(false); return; }
    message = '';
    if (action === 'use') { try { await camera.useLens(button.dataset.device); } catch (error) { say(error.message); } }
    else if (action === 'wider' || action === 'narrower') camera.adjust(action === 'wider' ? 1 / 1.005 : 1.005);
    else if (action === 'reset') { camera.resetLens(); message = camera.specified() ? 'Back to the model’s field of view.' : 'Back to the estimated field of view.'; }
    else if (action === 'cancel') camera.cancelCalibration();
    else if (action === 'align') { if (!rotationAt(performance.now())) message = 'Alignment needs the phone’s orientation: turn on following first.'; else camera.beginAlignment(); }
    else if (action === 'align-cancel') { camera.cancelAlignment(); message = 'Alignment cancelled.'; }
    else if (action === 'calibrate') {
      if (!rotationAt(performance.now())) { message = 'Calibration needs the phone’s orientation: turn on following first.'; render(); return; }
      const run = camera.calibrate({ rotationAt, hold });
      render();
      try { const r = await run; message = `Measured: ${r.across.toFixed(1)}° × ${r.down.toFixed(1)}°, ±${(100 * r.error).toFixed(1)}%; video delay ${r.delay} ms.`; }
      catch (error) { message = error.message; }
    }
    render();
  });
  const show = (on = panel.hidden) => { panel.hidden = !on; message = ''; render(); onToggle(on); return on; };
  // A message from the view (the alignment's result).
  const report = text => { message = text; render(); };
  return { element: panel, show, report, get open() { return !panel.hidden; }, destroy() { off(); camera.cancelCalibration(); camera.cancelAlignment(); panel.remove(); } };
}

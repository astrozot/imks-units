// A local, video-only camera feed. Nothing is recorded or sent to a service.
// Browsers expose resolution/zoom, but no standard calibrated lens field of
// view. 78° diagonal is a typical main-camera video field (roughly 27 mm
// full-frame equivalent); crop/aspect ratio and user zoom are handled below.
export const CAMERA_DIAGONAL_FOV = 78;
const RAD = Math.PI / 180;
export function cameraGeometry(videoWidth, videoHeight, width, height) {
  const focal = Math.hypot(videoWidth, videoHeight) / (2 * Math.tan(CAMERA_DIAGONAL_FOV * RAD / 2));
  const cover = Math.max(width / videoWidth, height / videoHeight);
  const diagonal = 2 * Math.atan(Math.hypot(width, height) / (2 * focal * cover));
  // Sky uses stereographic r = radius * tan(angle/2), rather than a
  // rectilinear camera's r = focal * tan(angle).
  const radius = Math.hypot(width, height) / (2 * Math.tan(diagonal / 4));
  return { focal, radius, diagonal: diagonal / RAD };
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
    void main(){
      vec2 q=(uv-.5)*viewport/radius;
      float z=1.-dot(q,q);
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
  const loc = Object.fromEntries(['viewport','source','radius','focal'].map(key => [key,gl.getUniformLocation(program,key)]));
  return {
    draw(video, width, height, radius) {
      if (!video.videoWidth || video.readyState < 2) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(width*dpr), h = Math.round(height*dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width=w; canvas.height=h; }
      gl.viewport(0,0,w,h);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,video);
      gl.uniform2f(loc.viewport,width,height); gl.uniform2f(loc.source,video.videoWidth,video.videoHeight);
      gl.uniform1f(loc.radius,radius); gl.uniform1f(loc.focal,cameraGeometry(video.videoWidth,video.videoHeight,width,height).focal);
      gl.drawArrays(gl.TRIANGLES,0,6);
    },
    destroy() {
      gl.deleteTexture(texture); gl.deleteBuffer(buffer); gl.deleteProgram(program); shaders.forEach(s=>gl.deleteShader(s));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
// Ask for a frame shaped like the screen. Phones rotate the sensor's
// landscape frames in portrait; a fixed 1920×1080 request then makes iOS
// Safari scale the upright portrait image into a landscape frame, squashing
// it vertically (the panorama overlay then looks stretched by ~3×).
const portrait = () => {
  const type = screen.orientation?.type;
  return type ? type.startsWith('portrait') : innerHeight > innerWidth;
};
const frameSize = () => portrait() ? { width: { ideal: 1080 }, height: { ideal: 1920 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } };
export class PhoneCamera {
  constructor(container, changed) {
    this.container=container; this.changed=changed; this.generation=0; this.stream=null; this.pending=false;
  }
  get active() { return Boolean(this.stream); }
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable. Open the app over HTTPS on a phone.');
    const generation=++this.generation;
    this.pending=true; this.changed();
    let stream;
    try {
      // Require an outward-facing camera; never silently show a mirrored selfie.
      stream=await navigator.mediaDevices.getUserMedia({ audio:false, video:{ facingMode:{exact:'environment'}, ...frameSize() } });
      if (generation!==this.generation) { stream.getTracks().forEach(t=>t.stop()); return false; }
      this.stream=stream;
      // Some phones default to an ultra-wide/triple camera. Prefer a named
      // standard back camera when the browser exposes one after permission.
      const devices=await navigator.mediaDevices.enumerateDevices().catch(()=>[]);
      if (generation!==this.generation) { stream.getTracks().forEach(t=>t.stop()); return false; }
      const main=devices.find(d=>d.kind==='videoinput' && /back camera|rear camera|back main|rear main/i.test(d.label) && !/ultra|wide|tele|dual|triple/i.test(d.label));
      if (main && main.deviceId!==stream.getVideoTracks()[0]?.getSettings().deviceId) {
        stream.getTracks().forEach(t=>t.stop());
        stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{deviceId:{exact:main.deviceId},...frameSize()}});
      }
      if (generation!==this.generation) { stream.getTracks().forEach(t=>t.stop()); return false; }
      this.stream=stream;
      const video=this.video=document.createElement('video');
      video.muted=true; video.autoplay=true; video.playsInline=true; video.hidden=true; video.srcObject=stream;
      this.container.append(video);
      const canvas=this.canvas=document.createElement('canvas'); canvas.className='coelum-camera'; canvas.setAttribute('aria-hidden','true');
      this.container.prepend(canvas); this.renderer=renderer(canvas);
      await video.play();
      if (generation!==this.generation) return false;
      for (const track of stream.getVideoTracks()) track.addEventListener('ended',()=>{ if (generation===this.generation) this.stop(); },{once:true});
      // Turning the phone flips the frame's shape: ask again so it is never
      // scaled into the old orientation's aspect.
      this.rotated=()=>{ if (generation===this.generation) for (const track of stream.getVideoTracks()) track.applyConstraints({...track.getConstraints(),...frameSize()}).catch(()=>{}); };
      this.orientation=matchMedia('(orientation: portrait)'); this.orientation.addEventListener('change',this.rotated);
      this.pending=false; this.changed();
      const frame=()=>{
        if (generation!==this.generation) return;
        if (this.view) this.draw(...this.view);
        if (video.requestVideoFrameCallback) this.videoFrame=video.requestVideoFrameCallback(frame);
        else this.animation=requestAnimationFrame(frame);
      };
      frame();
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
  draw(width,height,radius) {
    this.view=[width,height,radius];
    if (this.active && !this.pending) this.renderer?.draw(this.video,width,height,radius);
  }
  geometry(width,height) { return cameraGeometry(this.video.videoWidth,this.video.videoHeight,width,height); }
  stop() {
    this.generation++; this.pending=false;
    this.orientation?.removeEventListener('change',this.rotated); this.orientation=this.rotated=null;
    this.stream?.getTracks().forEach(t=>t.stop()); this.stream=null;
    if (this.videoFrame) this.video?.cancelVideoFrameCallback(this.videoFrame);
    cancelAnimationFrame(this.animation); this.videoFrame=this.animation=0;
    if (this.video) { this.video.pause(); this.video.srcObject=null; this.video.remove(); this.video=null; }
    this.renderer?.destroy(); this.renderer=null; this.canvas?.remove(); this.canvas=null; this.view=null;
    this.changed();
  }
}

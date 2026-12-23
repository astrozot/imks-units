// A solved photo pinned on Coelum's sky view (coelumphoto.js puts it there,
// coelumsky.js draws it): every screen pixel traced back through the view's
// stereographic projection, the atmosphere's refraction and the time's
// horizon → J2000 rotation to the photo's camera (platesolve.js: a pinhole
// with radial distortion), on the GPU. The photo then lies on the sky as the
// stars it shows; the view draws its labels over it, and its objects are
// picked as always.
import { refraction } from './coelum.js';

// The longest side kept on the GPU: enough to zoom in on a phone photo, at
// most 3072 × 3072 × 4 bytes.
const MAX_SIDE = 3072;
const STEPS = 64, LOW = -5, HIGH = 90;

const VERTEX = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';
const FRAGMENT = `precision highp float;
uniform sampler2D image;
uniform vec2 size, centre, photo, axis;
uniform float radius, dpr, focal, k1, k2, mirror, refracting, photoScale;
uniform mat3 toHorizon, toCamera, toPhotoHorizon;
uniform float lift[${STEPS}];
void main(){
  // The screen pixel (CSS pixels, from the top left) as a view vector.
  vec2 s = vec2(gl_FragCoord.x, size.y * dpr - gl_FragCoord.y) / dpr;
  vec2 q = (s - centre) / radius;
  float r = length(q), angle = 2. * atan(r);
  vec2 xy = r > 1e-12 ? q * (-sin(angle) / r) : vec2(0.);
  vec3 h = toHorizon * vec3(xy, cos(angle));
  // Apparent → true altitude: the refraction at this apparent altitude.
  if (refracting > .5) {
    float alt = degrees(asin(clamp(h.z, -1., 1.)));
    float u = clamp((alt - ${LOW.toFixed(1)}) / ${((HIGH - LOW) / (STEPS - 1)).toFixed(6)}, 0., ${(STEPS - 1).toFixed(1)});
    float down = 0.;
    for (int i = 0; i < ${STEPS - 1}; i++) if (float(i) <= u && u < float(i + 1)) down = mix(lift[i], lift[i + 1], u - float(i));
    if (u >= ${(STEPS - 1).toFixed(1)}) down = lift[${STEPS - 1}];
    float c = length(h.xy), t = radians(alt - down);
    if (c > 1e-9) h = vec3(h.xy * (cos(t) / c), sin(t));
  }
  // A camera with the photo's atmosphere (platesolve.js's atm): the true
  // direction in the photo's horizon, raised by its refraction.
  if (photoScale > 0.) {
    h = toPhotoHorizon * h;
    float alt = degrees(asin(clamp(h.z, -1., 1.))), a = max(alt, -1.), c = length(h.xy);
    float t = radians(alt + photoScale * 1.02 / tan(radians(a + 10.3 / (a + 5.11))) / 60.);
    if (c > 1e-9) h = vec3(h.xy * (cos(t) / c), sin(t));
  }
  vec3 v = toCamera * h;
  if (v.z <= 1e-6) { gl_FragColor = vec4(0.); return; }
  vec2 X = v.xy / v.z;
  float rr = dot(X, X);
  if (1. + 3. * k1 * rr + 5. * k2 * rr * rr < .3) { gl_FragColor = vec4(0.); return; }
  float d = 1. + k1 * rr + k2 * rr * rr;
  vec2 pix = vec2(axis.x - mirror * focal * X.x * d, axis.y - focal * X.y * d);
  vec2 uv = pix / photo;
  if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) { gl_FragColor = vec4(0.); return; }
  gl_FragColor = vec4(texture2D(image, uv).rgb, 1.);
}`;

const transpose = M => [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]];
const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));

// image: the decoded photo (img, canvas or ImageBitmap); cam: its solved
// camera in its pixels (J2000, or with its atmosphere). Throws without WebGL.
export function createPhotoOverlay(image, cam) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('This device cannot show the photo on the sky (no WebGL).');
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'The photo could not be shown on the sky.');
    return shader;
  };
  const program = gl.createProgram(), shaders = [compile(gl.VERTEX_SHADER, VERTEX), compile(gl.FRAGMENT_SHADER, FRAGMENT)];
  for (const s of shaders) gl.attachShader(program, s);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('The photo could not be shown on the sky.');
  gl.useProgram(program);
  const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  // The photo, at most MAX_SIDE (and the GPU's limit) on its longest side.
  const iw = cam.W, ih = cam.H, side = Math.min(MAX_SIDE, gl.getParameter(gl.MAX_TEXTURE_SIZE)), k = Math.min(1, side / Math.max(iw, ih));
  const small = document.createElement('canvas'); small.width = Math.max(1, Math.round(iw * k)); small.height = Math.max(1, Math.round(ih * k));
  const g = small.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, small.width, small.height);
  const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small);
  small.width = small.height = 0;
  const loc = Object.fromEntries(['size', 'centre', 'photo', 'axis', 'radius', 'dpr', 'focal', 'k1', 'k2', 'mirror', 'refracting', 'toHorizon', 'toCamera', 'toPhotoHorizon', 'photoScale', 'lift'].map(key => [key, gl.getUniformLocation(program, key === 'lift' ? 'lift[0]' : key)]));
  gl.uniform2f(loc.photo, iw, ih); gl.uniform2f(loc.axis, cam.cx, cam.cy);
  gl.uniform1f(loc.focal, cam.f); gl.uniform1f(loc.k1, cam.k1 || 0); gl.uniform1f(loc.k2, cam.k2 || 0); gl.uniform1f(loc.mirror, cam.mirror ? -1 : 1);
  let lost = false, liftKey = '';
  canvas.addEventListener('webglcontextlost', () => { lost = true; });
  return {
    get lost() { return lost; },
    // The photo for the sky view of W × H CSS pixels: rotation (the view's,
    // horizon → view), radius (the stereographic scale), toJ2000 (the
    // frame's horizon → J2000) and, with the atmosphere, the refraction's
    // height and settings. Returns the canvas to draw, or null.
    render({ W, H, dpr = 1, radius, rotation, toJ2000, refract = null }) {
      if (lost) return null;
      const w = Math.round(W * dpr), h = Math.round(H * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(loc.size, W, H); gl.uniform2f(loc.centre, W / 2, H / 2);
      gl.uniform1f(loc.radius, radius); gl.uniform1f(loc.dpr, dpr);
      // GLSL's mat3 is column-major: a row-major M goes in as its transpose
      // (so toHorizon, rotationᵀ, goes in as rotation itself).
      gl.uniformMatrix3fv(loc.toHorizon, false, new Float32Array(rotation));
      if (cam.atm) {
        gl.uniformMatrix3fv(loc.toPhotoHorizon, false, new Float32Array(transpose(mul(cam.atm.M, toJ2000))));
        gl.uniformMatrix3fv(loc.toCamera, false, new Float32Array(transpose(cam.R)));
      } else gl.uniformMatrix3fv(loc.toCamera, false, new Float32Array(transpose(mul(cam.R, toJ2000))));
      gl.uniform1f(loc.photoScale, cam.atm ? cam.atm.scale : 0);
      gl.uniform1f(loc.refracting, refract ? 1 : 0);
      if (refract) {
        // How much lower the true altitude is than the apparent one, on a
        // grid of apparent altitudes (refraction() takes true ones).
        const key = JSON.stringify(refract);
        if (key !== liftKey) {
          liftKey = key;
          const lift = new Float32Array(STEPS);
          for (let i = 0; i < STEPS; i++) {
            const apparent = LOW + (HIGH - LOW) * i / (STEPS - 1);
            let alt = apparent;
            for (let n = 0; n < 4; n++) alt = apparent - refraction(alt, refract.height, refract.settings);
            lift[i] = apparent - alt;
          }
          gl.uniform1fv(loc.lift, lift);
        }
      }
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      return canvas;
    },
    destroy() {
      if (!lost) { gl.deleteTexture(texture); gl.deleteBuffer(buffer); gl.deleteProgram(program); shaders.forEach(s => gl.deleteShader(s)); gl.getExtension('WEBGL_lose_context')?.loseContext(); }
      canvas.width = canvas.height = 0;
      lost = true;
    },
  };
}

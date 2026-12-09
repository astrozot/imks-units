import {createSkyTransport,SKY_LOOKUP_GLSL} from './skytransport.js';
import { physicalSky, skyRadiance, displayRadiance, SCATTERING_GLSL, scatteringUniforms, integrateScattering } from './scattering.js';
import { atmosphericState } from './atmosphere.js';
// Low-resolution backgrounds of the sky charts, filled pixel by pixel and
// scaled up smoothly: the Milky Way (the isophotes of skydata.js, drawn once
// into a J2000 texture) and, for the realistic view, the colour of the sky
// with the Sun's altitude, twilight glow, glare, moonlight and the ground.
import { MILKY_WAY } from './skydata.js';

const R = Math.PI / 180;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// A distant landscape: rolling hills with groves of rounded tree crowns,
// 0.3° to about 3° high, as altitudes (degrees) every quarter degree.
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
export const HILL = (() => {
  const n = 1440, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = i / 4 * R;
    out[i] = Math.max(0.3, 0.95 + 0.7 * Math.sin(2 * a + 1.3) + 0.38 * Math.sin(5 * a + 0.4) + 0.2 * Math.sin(11 * a + 2.1) + 0.08 * Math.sin(29 * a + 0.7));
  }
  // Trees every 0.2°–0.5°, only where the groves are.
  for (let az = 0, k = 0; az < 360; k++) {
    const width = 0.14 + 0.2 * hash(k + 0.3), height = 0.3 + 0.6 * hash(k + 0.7), grove = Math.sin(3 * az * R + 0.8) + 0.4 * Math.sin(7 * az * R);
    if (grove > 0.35) {
      for (let j = Math.floor((az - width) * 4); j <= Math.ceil((az + width) * 4); j++) {
        const u = (j / 4 - az) / width, i = ((j % n) + n) % n;
        if (Math.abs(u) < 1) out[i] = Math.max(out[i], out[i] * 0.95 + height * (1 - u * u) ** 0.6);
      }
    }
    az += width * (0.9 + 0.8 * hash(k + 0.9));
  }
  return out;
})();
export const hillAt = (az) => { const x = ((az % 360) + 360) % 360 * 4, i = Math.floor(x), u = x - i; return HILL[i % 1440] * (1 - u) + HILL[(i + 1) % 1440] * u; };

// The Milky Way in J2000 RA/Dec, 0.5° per texel, with a little mottling.
// Rings that go once around the sky (the edges of the band) are closed
// through the south pole; even-odd filling then leaves the band itself.
const TW = 720, TH = 360;
let texture = null;
function milkyWayTexture() {
  if (texture) return texture;
  const k = 4, w = 360 * k, h = 180 * k, big = document.createElement('canvas');
  big.width = w; big.height = h;
  const g = big.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const alphas = [0.2, 0.2, 0.22, 0.24, 0.26];
  MILKY_WAY.forEach((rings, level) => {
    const path = new Path2D();
    for (const ring of rings) {
      const pts = [];
      let ra = ((ring[0] % 360) + 360) % 360;
      for (let i = 0; i < ring.length; i += 2) {
        if (i) ra += ((ring[i] - ring[i - 2] + 540) % 360) - 180;
        pts.push([ra, ring[i + 1]]);
      }
      const wind = Math.round((pts.at(-1)[0] + (((ring[0] - ring.at(-2) + 540) % 360) - 180) - pts[0][0]) / 360);
      for (const offset of [-360, 0, 360]) {
        pts.forEach(([a, d], i) => path[i ? 'lineTo' : 'moveTo']((a + offset) * k, (90 - d) * k));
        if (wind) { path.lineTo((pts.at(-1)[0] + offset) * k, h); path.lineTo((pts[0][0] + offset) * k, h); }
        path.closePath();
      }
    }
    g.fillStyle = `rgba(255,255,255,${alphas[level]})`;
    g.fill(path, 'evenodd');
  });
  const small = document.createElement('canvas');
  small.width = TW; small.height = TH;
  const s = small.getContext('2d');
  s.imageSmoothingEnabled = true; s.imageSmoothingQuality = 'high';
  s.drawImage(big, 0, 0, TW, TH);
  const sharp = s.getImageData(0, 0, TW, TH).data;
  // A blurred copy (down to 2° and back) softens the isophotes' edges.
  const tiny = document.createElement('canvas');
  tiny.width = TW / 4; tiny.height = TH / 4;
  const ti = tiny.getContext('2d');
  ti.imageSmoothingEnabled = true; ti.imageSmoothingQuality = 'high';
  ti.drawImage(big, 0, 0, tiny.width, tiny.height);
  s.clearRect(0, 0, TW, TH); s.drawImage(tiny, 0, 0, TW, TH);
  const soft = s.getImageData(0, 0, TW, TH).data, out = new Float32Array(TW * TH);
  // Value noise on a 2° lattice, interpolated: star clouds and dark lanes.
  const lattice = (x, y) => hash(x * 157 + y * 311 + 0.5);
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
    const fx = x / 4, fy = y / 4, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
    const n = (lattice(ix % 180, iy) * (1 - u) + lattice((ix + 1) % 180, iy) * u) * (1 - v) + (lattice(ix % 180, iy + 1) * (1 - u) + lattice((ix + 1) % 180, iy + 1) * u) * v;
    out[y * TW + x] = (0.35 * sharp[(y * TW + x) * 4] + 0.65 * soft[(y * TW + x) * 4]) / 255 * (0.65 + 0.7 * n);
  }
  texture = out;
  return out;
}
// Brightness (about 0…1) at a J2000 unit vector, bilinear.
function milkyWayAt(tex, x, y, z) {
  let ra = Math.atan2(y, x) / R; if (ra < 0) ra += 360;
  const u = ra * 2 - 0.5, v = Math.max(0, Math.min(TH - 1.001, (90 - Math.asin(z > 1 ? 1 : z < -1 ? -1 : z) / R) * 2 - 0.5));
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, i0 = (i + TW) % TW, i1 = (i + 1) % TW;
  return (tex[j * TW + i0] * (1 - fu) + tex[j * TW + i1] * fu) * (1 - fv) + (tex[(j + 1) * TW + i0] * (1 - fu) + tex[(j + 1) * TW + i1] * fu) * fv;
}

// The sky's look for the Sun's altitude (degrees) and the Moon.
export function skyLight(sunAlt, moon = null, atmosphere = true, settings = null, height = 0) {
  const day = smooth(-4, 10, sunAlt), twilight = smooth(-18, -3, sunAlt);
  const moonLight = moon && moon.alt > 0 ? moon.illum * smooth(0, 10, moon.alt) : 0;
  // Faintest star: 6.4 in a dark sky, about 2.7 at nautical twilight, 1 at
  // the end of civil twilight; brighter planets only by day; less moonlit.
  const L = smooth(-18, -6, sunAlt) * 0.3 + smooth(-6, 5, sunAlt) * 0.7;
  const air = atmosphericState(settings, height);
  const pollutionPenalty = 3.8 * Math.sqrt(air.pollution);
  const limit = atmosphere ? 6.4 - 9.5 * Math.sqrt(L) - 1.4 * moonLight * (1 - day) - pollutionPenalty * (1 - twilight) : 6.6;
  return { day: atmosphere ? day : 0, twilight: atmosphere ? twilight : 0, moonLight: atmosphere ? moonLight : 0, limit };
}

// Representative physical sky colours for terrain ambient light. The sky
// itself integrates each view ray; no horizon/zenith colour gradient is used.
export function skyColours({ sun, moon, atmosphere, groundColor, atmosphereSettings, eyeElevation = 0 }) {
  const light=skyLight(sun.alt,moon,atmosphere,atmosphereSettings,eyeElevation);
  if(!atmosphere)return {light,physical:null,zenith:[0,0,0],horizon:[0,0,0],mwLight:1,groundRGB:groundColor||[0.008,0.01,0.012]};
  const physical=physicalSky(atmosphereSettings,eyeElevation,sun,moon);
  const zenith=displayRadiance(skyRadiance(physical,[0,0,1]),physical.exposure);
  const horizon=displayRadiance(skyRadiance(physical,[1,0,0]),physical.exposure);
  return {light,physical,zenith,horizon,
    mwLight:(1-smooth(-18,-11,sun.alt)*(atmosphere?1:0))*(1-0.75*light.moonLight)*(atmosphere?1-0.98*Math.sqrt(physical.pollution):1),
    groundRGB:groundColor||mix(mix([0.008,0.01,0.012],[0.05,0.055,0.06],light.twilight),[0.16,0.18,0.12],light.day)};
}

// The same backgrounds as a WebGL2 fragment shader, at up to two samples
// per CSS pixel. Without WebGL2, on a software renderer, or after a lost
// context, skyRaster falls back to the loop below. The sky and the ground
// share one canvas: the sky in the top h rows, the ground below them.
export const rasterOptions = { gl: true };
const VERTEX = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float radius, f, rows, mwLight;
uniform bool sky, stereo, milkyWay, atmosphere, ground;
uniform mat3 rot, toJ2000;
uniform vec3 groundRGB;
${SKY_LOOKUP_GLSL}
uniform sampler2D milky, hill;
out vec4 colour;
const float PI = 3.141592653589793, R = PI / 180.0;
vec3 tone(vec3 x) { return min(vec3(1.0), x / (1.0 + 0.22 * x) * 1.22); }
void main() {
  float h = ground ? rows / 2.0 : rows, y = rows - gl_FragCoord.y;
  bool below = y > h;
  if (below) y -= h;
  float sx = (gl_FragCoord.x * f - size.x / 2.0) / radius, sy = (y * f - size.y / 2.0) / radius;
  float rr = sqrt(sx * sx + sy * sy), angle = stereo ? 2.0 * atan(rr) : min(rr, 1.999999) * PI / 2.0;
  float k = rr > 1e-12 ? -sin(angle) / rr : 0.0;
  vec3 v = rot * vec3(sx * k, sy * k, cos(angle));
  float mw = 0.0;
  if (milkyWay) {
    vec3 e = v * toJ2000;
    mw = texture(milky, vec2(fract(atan(e.y, e.x) / (2.0 * PI)), 0.5 - asin(clamp(e.z, -1.0, 1.0)) / PI)).r;
  }
  if (!sky) { float a = min(1.0, mw * 120.0 / 255.0); colour = vec4(vec3(150.0, 176.0, 232.0) / 255.0 * a, a); return; }
  float alt = asin(clamp(v.z, -1.0, 1.0));
  if (below) {
    // Coverage of the pixel by the ground: soft edges a pixel wide.
    float az = atan(v.x, v.y) / R, step = 2.0 * f / radius / (1.0 + sx * sx + sy * sy);
    float cover = clamp((texture(hill, vec2((az + 0.125) / 360.0, 0.5)).r * R - alt) / step + 0.5, 0.0, 1.0);
    colour = vec4(tone(groundRGB * (0.55 + 0.45 * exp(min(0.0, alt) / 0.12))) * cover, cover);
    return;
  }
  vec3 c = vec3(0.0);
  if (atmosphere) {
    c = physicalSkyAt(v);
  }
  if (mw > 0.0) c += vec3(0.82, 0.86, 1.0) * mw * mwLight * (atmosphere ? clamp(alt / 0.2, 0.0, 1.0) : 1.0) * 0.3;
  // Dither by under half an 8-bit step: dark, slowly varying twilight blues
  // otherwise show as banded contours.
  // In the sky's own pixel coordinates: identical with or without the ground rows.
  float noise = fract(52.9829189 * fract(dot(vec2(gl_FragCoord.x, y), vec2(0.06711056, 0.00583715))));
  colour = vec4(c + (noise - 0.5) / 255.0, 1.0);
}`;
let gpu = null;
function gpuContext() {
  if (gpu) return gpu.lost ? null : gpu;
  gpu = { lost: false, canvas: document.createElement('canvas') };
  const gl = gpu.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true });
  if (!gl) { gpu.lost = true; return null; }
  gpu.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gpu.lost = true; });
  gpu.canvas.addEventListener('webglcontextrestored', () => { try { gpu.lost = !setup(gpu, gl); } catch { gpu.lost = true; } });
  // A context that is lost or dying (createShader returns null; Safari after
  // GPU resets) must leave the CPU sky in charge, not abort the caller.
  let ready = false;
  try { ready = setup(gpu, gl); } catch (e) { console.warn('Sky WebGL unavailable:', e.message); }
  return ready ? gpu : (gpu.lost = true, null);
}
function setup(g, gl) {
  const shader = (type, source) => { const s = gl.createShader(type); if (!s) throw new Error('context lost'); gl.shaderSource(s, source); gl.compileShader(s); return s; };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn('Sky shader:', gl.getProgramInfoLog(program)); return false; }
  gl.useProgram(program);
  const texture = (unit, name, w, h, data) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, data);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);return t;
  };
  const milkyTexture=texture(0, 'milky', TW, TH, milkyWayTexture());
  const hillTexture=texture(1, 'hill', 1440, 1, HILL);
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i < n; i++) { const name = gl.getActiveUniform(program, i).name; u[name] = gl.getUniformLocation(program, name); }
  g.transport?.dispose();
  Object.assign(g, { gl, u, program, milkyTexture, hillTexture, hill: hillAt, transport:createSkyTransport(gl) });
  return true;
}
function gpuRaster(g, { W, H, radius, camera, toJ2000, kind, milkyWay, ground, atmosphere, sun, moon, groundColor, hill, atmosphereSettings, eyeElevation, samples=45000, colours=null, shade=null }) {
  const { gl, u, canvas } = g, sky = kind === 'sky', k = sky && atmosphere ? Math.min(1,Math.sqrt(samples/(W*H))) : Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const w = Math.ceil(W * k), h = Math.ceil(H * k), rows = sky && ground ? 2 * h : h;
  if (canvas.width !== w || canvas.height !== rows) { canvas.width = w; canvas.height = rows; }
  gl.viewport(0, 0, w, rows);
  if (sky && ground && hill !== g.hill) {
    // The horizon's altitudes every quarter degree, as for HILL.
    const profile = hill === hillAt ? HILL : Float32Array.from({ length: 1440 }, (_, i) => hill(i / 4));
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,g.hillTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1440, 1, 0, gl.RED, gl.FLOAT, profile);
    g.hill = hill;
  }
  let colourState=null;
  if(sky){colourState=colours||skyColours({sun,moon,atmosphere,groundColor,atmosphereSettings,eyeElevation});if(atmosphere)g.transport.render(colourState.physical,shade);}
  gl.useProgram(g.program);gl.viewport(0,0,w,rows);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,g.milkyTexture);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,g.hillTexture);
  gl.uniform2f(u.size, W, H); gl.uniform1f(u.radius, radius); gl.uniform1f(u.f, 1 / k); gl.uniform1f(u.rows, rows);
  gl.uniform1i(u.sky, sky); gl.uniform1i(u.stereo, camera.stereographic); gl.uniform1i(u.milkyWay, milkyWay); gl.uniform1i(u.ground, sky && ground); gl.uniform1i(u.atmosphere, atmosphere);
  gl.uniformMatrix3fv(u.rot, false, camera.rotation); gl.uniformMatrix3fv(u.toJ2000, false, toJ2000);
  if (sky) {
    const c = colourState;
    if(groundColor)c.groundRGB=groundColor;
    gl.uniform3fv(u.groundRGB,c.groundRGB);gl.uniform1f(u.mwLight,c.mwLight);
    if(atmosphere)g.transport.bind(g.program);
    rasterOptions.transportBuilds=g.transport.builds;
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return { sky: canvas, ground: sky && ground ? canvas : null, w, h, groundY: h, width: w / k, height: h / k };
}

const canvases = new WeakMap();
// One background: W×H CSS pixels, in about `samples` samples (fewer while
// the view moves).
//  kind 'chart': the Milky Way only, as transparent shading;
//  kind 'sky': opaque sky and, separately, the ground in front of objects.
// camera { rotation, stereographic } gives the horizontal unit vector
// [east, north, up] of each sample (as unprojectSky, inlined: this loop is
// most of a frame's work).
// Draw with drawImage(bg.sky, 0, 0, bg.w, bg.h, 0, 0, bg.width, bg.height)
// and the ground from (0, bg.groundY) of bg.ground; both are only valid
// until the next call.
export function skyRaster(key, opts) {
  const g = rasterOptions.gl && typeof window !== 'undefined' ? gpuContext() : null;
  rasterOptions.lastBackend=g?'gpu':'cpu';
  if (g) return gpuRaster(g, { milkyWay: true, ground: false, atmosphere: true, sun: null, moon: null, groundColor: null, hill: hillAt, ...opts });
  return cpuRaster(key, opts);
}
function cpuRaster(key, { W, H, radius, camera, samples = 45000, toJ2000, kind, milkyWay = true, ground = false, atmosphere = true, sun = null, moon = null, groundColor = null, hill = hillAt, atmosphereSettings = null, eyeElevation = 0, colours: suppliedColours=null }) {
  const f = Math.max(2, Math.sqrt(W * H / samples)), w = Math.ceil(W / f), h = Math.ceil(H / f);
  let c = canvases.get(key);
  if (!c) { c = { sky: document.createElement('canvas'), ground: document.createElement('canvas') }; canvases.set(key, c); }
  for (const cv of [c.sky, c.ground]) if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = c.sky.getContext('2d'), image = g.createImageData(w, h), px = image.data;
  const groundImage = kind === 'sky' && ground ? c.ground.getContext('2d').createImageData(w, h) : null, gp = groundImage?.data;
  const tex = milkyWay ? milkyWayTexture() : null, A = toJ2000;
  const colours = kind === 'sky' ? suppliedColours || skyColours({ sun, moon, atmosphere, groundColor, atmosphereSettings, eyeElevation }) : null, light = colours?.light;
  if(groundColor&&colours)colours.groundRGB=groundColor;
  const { mwLight, groundRGB, physical } = colours || {};
  const cpuSky=physical && atmosphere ? cpuSkyTable(physical) : null;
  const tone = (x) => { const y = x / (1 + 0.22 * x) * 1.22 * 255; return y > 255 ? 255 : y; };
  const rot = camera.rotation, stereo = camera.stereographic, v = [0, 0, 0];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const sx = ((i + 0.5) * f - W / 2) / radius, sy = ((j + 0.5) * f - H / 2) / radius, o = (j * w + i) * 4;
    const rr = Math.sqrt(sx * sx + sy * sy), angle = stereo ? 2 * Math.atan(rr) : (rr < 1.999999 ? rr : 1.999999) * Math.PI / 2;
    const k = rr > 1e-12 ? -Math.sin(angle) / rr : 0, ux = sx * k, uy = sy * k, uz = Math.cos(angle);
    v[0] = rot[0] * ux + rot[3] * uy + rot[6] * uz; v[1] = rot[1] * ux + rot[4] * uy + rot[7] * uz; v[2] = rot[2] * ux + rot[5] * uy + rot[8] * uz;
    const mw = tex ? milkyWayAt(tex, A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]) : 0;
    if (!light) {
      px[o] = 150; px[o + 1] = 176; px[o + 2] = 232; px[o + 3] = Math.min(255, mw * 120);
      continue;
    }
    const up = v[2], alt = Math.asin(up > 1 ? 1 : up < -1 ? -1 : up);
    if (gp) {
      // Coverage of the sample by the ground: soft edges a sample wide.
      const az = Math.atan2(v[0], v[1]) / R, step = 2 * f / radius / (1 + sx * sx + sy * sy), cover = (hill(az) * R - alt) / step + 0.5;
      if (cover > 0) {
        const depth = 0.55 + 0.45 * Math.exp(Math.min(0, alt) / 0.12);
        gp[o] = tone(groundRGB[0] * depth); gp[o + 1] = tone(groundRGB[1] * depth); gp[o + 2] = tone(groundRGB[2] * depth); gp[o + 3] = cover >= 1 ? 255 : cover * 255;
      }
    }
    let r, gr, b;
    if (atmosphere) {
      const rgb=sampleCpuSky(cpuSky,physical,v);r=rgb[0];gr=rgb[1];b=rgb[2];
    } else r = gr = b = 0;
    if (mw) {
      const m = mw * mwLight * (atmosphere ? clamp01(alt / 0.2) : 1) * 0.3;
      r += 0.82 * m; gr += 0.86 * m; b += m;
    }
    px[o] = 255*r; px[o + 1] = 255*gr; px[o + 2] = 255*b; px[o + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  if (groundImage) c.ground.getContext('2d').putImageData(groundImage, 0, 0);
  return { sky: c.sky, ground: groundImage ? c.ground : null, w, h, groundY: 0, width: w * f, height: h * f };
}

// Camera-independent CPU fallback. The physical integrator is evaluated on
// a spherical grid and cached while panning. Refine near the light azimuth
// and horizon, where the radiance changes fastest.
const cpuTables=new Map(),CW=80,CH=65;
function cpuSkyTable(sky){
  const key=[sky.medium.key,sky.height,sky.sun[2],sky.moon[2],sky.moonFlux,sky.solarFlux,sky.pollution].join(':');
  if(cpuTables.has(key))return cpuTables.get(key);
  const tables=[];
  for(const [source,flux] of [[sky.sun,sky.solarFlux],[sky.moon,sky.moonFlux]]){
    const data=new Float32Array(CW*CH*3),S=[0,Math.sqrt(Math.max(0,1-source[2]*source[2])),source[2]];
    if(flux>0)for(let j=0;j<CH;j++)for(let i=0;i<CW;i++){
      const q=2*j/(CH-1)-1,alt=Math.sign(q)*q*q*Math.PI/2,az=(i/(CW-1))**2*Math.PI,c=Math.cos(alt);
      const L=integrateScattering(sky.medium,sky.height,[c*Math.sin(az),c*Math.cos(az),Math.sin(alt)],S).radiance;
      for(let k=0;k<3;k++)data[3*(j*CW+i)+k]=L[k]*flux;
    }
    tables.push(data);
  }
  cpuTables.set(key,tables);if(cpuTables.size>3)cpuTables.delete(cpuTables.keys().next().value);return tables;
}
function sampleCpuSky(tables,sky,v){
  const alt=Math.asin(Math.max(-1,Math.min(1,v[2]))),q=Math.sign(alt)*Math.sqrt(Math.abs(alt)/(Math.PI/2)),y=(q+1)*0.5*(CH-1),j=Math.min(CH-2,Math.floor(y)),b=y-j,rgb=[0,0,0];
  for(let n=0;n<2;n++){
    if(n===1&&!sky.moonFlux)continue;
    const S=n?sky.moon:sky.sun,h=Math.hypot(S[0],S[1])*Math.hypot(v[0],v[1]),az=h>1e-9?Math.acos(Math.max(-1,Math.min(1,(S[0]*v[0]+S[1]*v[1])/h))):0;
    const x=Math.sqrt(az/Math.PI)*(CW-1),i=Math.min(CW-2,Math.floor(x)),a=x-i,data=tables[n];
    for(let k=0;k<3;k++)rgb[k]+=(data[3*(j*CW+i)+k]*(1-a)+data[3*(j*CW+i+1)+k]*a)*(1-b)+(data[3*((j+1)*CW+i)+k]*(1-a)+data[3*((j+1)*CW+i+1)+k]*a)*b;
  }
  const night=[1e-7,1.8e-7,2.4e-7],pollution=[3e-6,2.3e-6,1.6e-6];
  for(let k=0;k<3;k++)rgb[k]+=night[k]+sky.pollution*pollution[k]*(1+3*Math.exp(-Math.max(v[2],0)/0.15));
  return displayRadiance(rgb,sky.exposure);
}

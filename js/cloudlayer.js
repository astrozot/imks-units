// Clouds from the forecast's layers (weather.js cloudLayersAt), drawn by one
// WebGL2 pass into a transparent canvas that the apps lay over their sky
// (after the stars, Sun and Moon, before the ground). Shared by Terra's
// panoramas and Coelum's Sky view.
//
// Each layer is a shell around the Earth at its middle height. Every pixel
// follows its view ray to each layer above the eye and reads a noise field
// there: value-noise fBm, anchored to the ground, stretched along the wind
// (cirrus) and carried by it (cloudDrift). The field is cut at the quantile
// that leaves the forecast's cover cloudy, so the cloudy fraction matches the
// forecast while the shapes are only plausible. Opacity grows with the path
// through the layer (thin veils thicken toward the horizon) and fades with
// the haze along the ray. Light comes from the physical sky (scattering.js):
// the Sun (and Moon) as transmitted to the layer's height, so high clouds
// stay coloured after sunset, and the sky's irradiance; a thick cloud's base
// shows the light it lets through (two-stream), sides seen far away the
// light they reflect, thin edges near the Sun a silver lining. Layers below
// the eye (a sea of clouds) are not drawn here.
import { sourceTransmission } from './scattering.js';
import { CLOUD_KINDS } from './weather.js';

const EARTH = 6371000, PERIOD = 1024, OCTAVES = 5, MAX_LAYERS = 4;
// Shape per kind: noise cell (m), stretch along the wind, fBm gain, edge
// softness (in noise units).
const SHAPES = {
  cumulus: { scale: 2200, stretch: 1, gain: .5, soft: .05 },
  cumulonimbus: { scale: 7000, stretch: 1, gain: .5, soft: .04 },
  stratocumulus: { scale: 1400, stretch: 1.6, gain: .5, soft: .1 },
  stratus: { scale: 6000, stretch: 1.3, gain: .45, soft: .3 },
  nimbostratus: { scale: 9000, stretch: 1.3, gain: .4, soft: .35 },
  altocumulus: { scale: 650, stretch: 1.4, gain: .55, soft: .08 },
  altostratus: { scale: 9000, stretch: 1.5, gain: .45, soft: .4 },
  cirrus: { scale: 3500, stretch: 6, gain: .6, soft: .2 },
  cirrostratus: { scale: 12000, stretch: 3, gain: .5, soft: .45 },
};

// The same hash and value noise as the shader, to find the fBm's quantiles.
const hash = x => { x = (x ^ (x >>> 16)) >>> 0; x = Math.imul(x, 0x7feb352d) >>> 0; x = (x ^ (x >>> 15)) >>> 0; x = Math.imul(x, 0x846ca68b) >>> 0; return (x ^ (x >>> 16)) >>> 0; };
const cell = (x, y, period) => { x = ((x % period) + period) % period; y = ((y % period) + period) % period; return hash((x + hash(y)) >>> 0) / 4294967295; };
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
function valueNoise(x, y, period) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = fade(x - ix), fy = fade(y - iy);
  const a = cell(ix, iy, period), b = cell(ix + 1, iy, period), c = cell(ix, iy + 1, period), d = cell(ix + 1, iy + 1, period);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
function fbm(x, y, gain) {
  let sum = 0, amp = 1, total = 0;
  for (let k = 0; k < OCTAVES; k++) { sum += amp * (valueNoise(x * 2 ** k + 37 * k, y * 2 ** k + 11 * k, PERIOD << k) - .5); total += amp; amp *= gain; }
  return .5 + sum / total;
}
// Sorted fBm samples per gain: the threshold leaving `cover` above it.
const quantiles = new Map();
export function coverThreshold(cover, gain) {
  if (!quantiles.has(gain)) {
    const values = new Float64Array(8192);
    for (let i = 0; i < values.length; i++) values[i] = fbm((hash(i * 2 + 1) / 4294967295) * 600, (hash(i * 2 + 2) / 4294967295) * 600, gain);
    quantiles.set(gain, values.sort());
  }
  const q = quantiles.get(gain), c = Math.max(0, Math.min(1, cover));
  if (c <= 0) return 2; if (c >= 1) return -1;
  const x = (1 - c) * (q.length - 1), i = Math.floor(x);
  return q[i] + (q[Math.min(q.length - 1, i + 1)] - q[i]) * (x - i);
}

const VERTEX = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0.0,1.0);}`;
const FRAGMENT = `#version 300 es
precision highp float;precision highp int;
uniform vec2 size;uniform float radius,scale,eye;
uniform vec3 right,up,forward,sunDir;
uniform int count;
uniform vec4 geo[${MAX_LAYERS}];   // base, top, threshold, tau
uniform vec4 shape[${MAX_LAYERS}]; // 1/(scale·stretch), 1/scale, soft, gain
uniform vec4 place[${MAX_LAYERS}]; // noise offset (folded), wind direction
uniform float beta[${MAX_LAYERS}];
uniform vec3 sunX[${MAX_LAYERS}],skyX[${MAX_LAYERS}],cityX[${MAX_LAYERS}];
out vec4 colour;
uint hash(uint x){x^=x>>16;x*=0x7feb352du;x^=x>>15;x*=0x846ca68bu;x^=x>>16;return x;}
float cellAt(ivec2 c,int period){c=((c%period)+period)%period;return float(hash(uint(c.x)+hash(uint(c.y))))/4294967295.0;}
float valueNoise(vec2 p,int period){
 vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.0-15.0)+10.0);ivec2 c=ivec2(i);
 float a=cellAt(c,period),b=cellAt(c+ivec2(1,0),period),d=cellAt(c+ivec2(0,1),period),e=cellAt(c+ivec2(1,1),period);
 return mix(mix(a,b,f.x),mix(d,e,f.x),f.y);
}
// fBm whose octaves finer than the pixel fade out; the rest are rescaled to
// keep the field's spread, so the cover holds at any distance.
float field(vec2 q,float gain,float footprint){
 float dev=0.0,amp=1.0,total=0.0,full=0.0,kept=0.0;
 for(int k=0;k<${OCTAVES};k++){
  float f=exp2(float(k)),w=1.0-smoothstep(0.25,0.7,footprint*f);
  if(w>0.0)dev+=w*amp*(valueNoise(q*f+vec2(37.0,11.0)*float(k),${PERIOD}<<k)-0.5);
  total+=amp;full+=amp*amp;kept+=w*w*amp*amp;amp*=gain;
 }
 return 0.5+dev/total*sqrt(full/max(kept,1e-6));
}
vec3 srgb(vec3 x){return mix(12.92*x,1.055*pow(max(x,vec3(0)),vec3(1.0/2.4))-0.055,step(vec3(0.0031308),x));}
void main(){
 vec2 px=vec2(gl_FragCoord.x,size.y*scale-gl_FragCoord.y)/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(size.y*0.5-px.y)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(1.0-q)*forward);
 vec3 o=vec3(0,0,${EARTH}.0+eye);
 vec3 acc=vec3(0);float alpha=0.0;
 for(int i=0;i<${MAX_LAYERS};i++){
  if(i>=count||alpha>0.995)break;
  float base=geo[i].x,top=geo[i].y;
  if(eye>=base)continue;
  float h=(base+top)*0.5,r=${EARTH}.0+h,b=dot(o,v),c=dot(o,o)-r*r,s=-b+sqrt(max(b*b-c,0.0));
  vec3 hit=o+s*v;float mu=max(dot(v,normalize(hit)),0.0);
  vec2 w=place[i].zw,xy=s*v.xy,local=vec2(dot(xy,w),dot(xy,vec2(-w.y,w.x)));
  vec2 nq=local*shape[i].xy+place[i].xy;
  float footprint=max(length(dFdx(nq)),length(dFdy(nq)));
  float d=field(nq,shape[i].w,footprint),thr=geo[i].z,soft=shape[i].z;
  float m=smoothstep(thr-0.3*soft,thr+soft,d),dens=clamp((d-thr)/0.2,0.0,1.0);
  float tau=geo[i].w*m*(0.3+0.7*dens);
  float a=(1.0-exp(-tau*min(1.0/max(mu,0.02),12.0)))*exp(-beta[i]*s);
  if(a<0.002)continue;
  // Base (looking up): the light let through; far sides: the light reflected.
  float tc=1.0/(1.0+0.1125*tau),cosSun=dot(v,sunDir),thin=exp(-tau)*(1.0-exp(-tau));
  vec3 baseL=(sunX[i]*max(sunDir.z,0.0)+skyX[i])*tc;
  vec3 sideL=sunX[i]*(0.12+0.5*(0.5-0.5*cosSun))+skyX[i]*0.8;
  vec3 X=mix(baseL,sideL,pow(1.0-mu,2.0))+cityX[i];
  float g=0.75,hg=(1.0-g*g)/pow(1.0+g*g-2.0*g*cosSun,1.5);
  X+=sunX[i]*hg*thin*0.12;
  vec3 display=srgb(1.0-exp(-max(X,vec3(0))));
  acc+=(1.0-alpha)*a*display;alpha+=(1.0-alpha)*a;
 }
 colour=vec4(acc,alpha);
}`;

// Per-layer lighting and shape uniforms. physical: physicalSky() of the
// sky being drawn (its exposure, irradiance, sources and pollution);
// drift: cloudDrift() (metres per wind level); origin: [lat, lon].
function layerUniforms(layers, { physical, eye, origin, drift }) {
  const out = [], T = [0, 0, 0];
  const exposure = physical.exposure / Math.PI, sun = physical.sun;
  const ox = origin[1] * 111320 * Math.cos(origin[0] * Math.PI / 180), oy = origin[0] * 110574;
  for (const l of layers.filter(l => l.top > eye && l.base > eye && l.cover > .02).slice(0, MAX_LAYERS)) {
    const shape = SHAPES[l.kind] || SHAPES.stratocumulus, tau = CLOUD_KINDS[l.kind]?.tau ?? 10, h = (l.base + l.top) / 2;
    // Direct sunlight reaching the layer's height (zero in the Earth's
    // shadow); the sky's irradiance (with the Moon's at night) as ambient.
    sourceTransmission(physical.medium, h, sun[2], true, T);
    const sunX = T.map(v => physical.solarFlux * v * exposure);
    const skyX = physical.irradiance.map(v => v * exposure);
    // City light on the base, mostly for low clouds.
    const cityX = [3e-6, 2.3e-6, 1.6e-6].map(v => (physical.pollution || 0) * v * 4 * Math.exp(-(l.base - eye) / 3000) * physical.exposure);
    // Noise coordinates: the wind frame (x along it), cells of `scale`.
    const wind = l.wind || [0, 0], speed = Math.hypot(...wind), dir = speed > .5 ? [wind[0] / speed, wind[1] / speed] : [1, 0];
    const sx = 1 / (shape.scale * shape.stretch), sy = 1 / shape.scale;
    const [de, dn] = l.level != null && drift?.[l.level] ? drift[l.level] : [0, 0];
    // The ground anchor carried by the wind, in noise units, folded to the noise period.
    const ax = ox - de, ay = oy - dn, fold = v => ((v % PERIOD) + PERIOD) % PERIOD;
    const nx = fold((ax * dir[0] + ay * dir[1]) * sx), ny = fold((-ax * dir[1] + ay * dir[0]) * sy);
    // Haze between the eye and the layer: Rayleigh and aerosol at the mean height.
    const hm = (eye + h) / 2, beta = 1.2e-5 * (physical.medium.molecular ?? 1) * Math.exp(-hm / 8000) + 3e-5 * (physical.medium.aerosol ?? 1) * Math.exp(-hm / 1500);
    out.push({ geo: [l.base, l.top, coverThreshold(l.cover, shape.gain), tau], shape: [sx, sy, shape.soft, shape.gain], place: [nx, ny, dir[0], dir[1]], beta, sunX, skyX, cityX });
  }
  // Nearest first: lower layers are in front when looking up.
  return out.sort((a, b) => a.geo[0] - b.geo[0]);
}

// Expected light on the ground under the layers, relative to the clear sky:
// direct sunlight dimmed by each layer's covered part (Beer–Lambert along the
// Sun's path), diffuse light from the gaps plus the two-stream light through
// the clouds. { direct, diffuse } for terrainrender's `clouds`.
export function cloudLight(layers, physical) {
  if (!layers?.length || !physical) return null;
  const mu = Math.max(physical.sun[2], .02), T = [0, 0, 0];
  sourceTransmission(physical.medium, 0, physical.sun[2], true, T);
  let dir = physical.solarFlux * T[1] * Math.max(physical.sun[2], 0), sky = physical.irradiance[1];
  const dir0 = dir, sky0 = Math.max(sky, 1e-9);
  for (const l of [...layers].sort((a, b) => b.base - a.base)) {
    const tau = CLOUD_KINDS[l.kind]?.tau ?? 10, c = Math.max(0, Math.min(1, l.cover)), tc = 1 / (1 + .1125 * tau);
    const through = Math.exp(-tau / mu);
    const diffuse = sky * (1 - c) + c * ((dir + sky) * tc - dir * through);
    dir = dir * (1 - c * (1 - through));
    sky = Math.max(0, diffuse);
  }
  return { direct: dir0 > 0 ? dir / dir0 : 1, diffuse: sky / sky0 };
}

export function createCloudRenderer() {
  const canvas = document.createElement('canvas');
  let gl = null, prog = null, failed = false;
  const loc = new Map(), u = name => { if (!loc.has(name)) loc.set(name, gl.getUniformLocation(prog, name)); return loc.get(name); };
  function setup() {
    gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 unavailable');
    const shader = (type, code) => { const s = gl.createShader(type); if (!s) throw new Error('WebGL unavailable (context lost)'); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); prog = null; loc.clear(); });
    canvas.addEventListener('webglcontextrestored', () => { try { setup(); } catch { failed = true; } });
  }
  let lastKey = '';
  // Returns the canvas (W×H CSS pixels at `scale` device pixels each) or null
  // when there is nothing to draw or WebGL is unavailable.
  function draw({ W, H, radius, rotation, layers, physical, eye = 0, origin = [0, 0], drift = null, scale = 0.6 }) {
    if (failed || !layers?.length || !physical) return null;
    try { if (!prog) setup(); } catch (error) { failed = true; console.warn('Clouds unavailable:', error.message); return null; }
    if (gl.isContextLost()) return null;
    const list = layerUniforms(layers, { physical, eye, origin, drift });
    if (!list.length) return null;
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    const key = JSON.stringify([w, h, radius, rotation, list, physical.sun, eye]);
    if (key === lastKey) return canvas;
    lastKey = key;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.useProgram(prog);
    gl.uniform2f(u('size'), W, H); gl.uniform1f(u('radius'), radius); gl.uniform1f(u('scale'), w / W); gl.uniform1f(u('eye'), eye);
    gl.uniform3fv(u('right'), rotation.slice(0, 3)); gl.uniform3fv(u('up'), rotation.slice(3, 6)); gl.uniform3fv(u('forward'), rotation.slice(6, 9));
    gl.uniform3fv(u('sunDir'), physical.sun);
    gl.uniform1i(u('count'), list.length);
    const flat = name => list.flatMap(l => l[name]), pad = (a, n) => [...a, ...new Array(n * MAX_LAYERS - a.length).fill(0)];
    gl.uniform4fv(u('geo'), pad(flat('geo'), 4)); gl.uniform4fv(u('shape'), pad(flat('shape'), 4)); gl.uniform4fv(u('place'), pad(flat('place'), 4));
    gl.uniform1fv(u('beta'), pad(list.map(l => l.beta), 1));
    gl.uniform3fv(u('sunX'), pad(flat('sunX'), 3)); gl.uniform3fv(u('skyX'), pad(flat('skyX'), 3)); gl.uniform3fv(u('cityX'), pad(flat('cityX'), 3));
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  }
  return { draw, destroy: () => { gl?.getExtension('WEBGL_lose_context')?.loseContext(); gl = null; prog = null; } };
}

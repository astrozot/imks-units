// Clouds from the forecast's layers (weather.js cloudLayersAt), drawn by one
// WebGL2 pass into a transparent canvas that the apps lay over their sky
// (after the stars, Sun and Moon, before the ground). Shared by Terra's
// panoramas and Coelum's Sky view.
//
// Each layer is a shell around the Earth at its middle height. Every pixel
// follows its view ray to each layer above the eye and reads a noise field
// there: gradient-noise fBm with each octave turned (no lattice grid), mixed
// for heaped kinds (cumulus, stratocumulus, altocumulus) with cellular noise
// that makes separate heaps, anchored to the ground, stretched along the wind
// (cirrus) and carried by it (cloudDrift); heaps are brighter on their
// sunward side. The field is cut at the quantile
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

const EARTH = 6371000, PERIOD = 4096, OCTAVES = 5, MAX_LAYERS = 4;
// Shape per kind: noise cell (m), stretch along the wind, fBm gain, edge
// softness (noise units), weight of the cellular (heaped) part, and whether
// the sunward side of heaps is lit.
const SHAPES = {
  cumulus: { scale: 1400, stretch: 1, gain: .5, soft: .04, cells: .7, lit: true, cluster: .3, tower: .4 },
  cumulonimbus: { scale: 5000, stretch: 1, gain: .5, soft: .03, cells: .65, lit: true, cluster: .3, tower: .45 },
  stratocumulus: { scale: 1200, stretch: 1.5, gain: .5, soft: .06, cells: .55, lit: true, cluster: .25 },
  altocumulus: { scale: 420, stretch: 1.3, gain: .5, soft: .05, cells: .6, lit: true, cluster: .35 },
  stratus: { scale: 6000, stretch: 1.3, gain: .5, soft: .25, cells: 0, lit: false, cluster: .15 },
  nimbostratus: { scale: 9000, stretch: 1.3, gain: .45, soft: .3, cells: 0, lit: false, cluster: .1 },
  altostratus: { scale: 9000, stretch: 1.5, gain: .5, soft: .3, cells: 0, lit: false, cluster: .15 },
  cirrus: { scale: 2600, stretch: 7, gain: .62, soft: .12, cells: 0, lit: false, cluster: .25 },
  cirrostratus: { scale: 12000, stretch: 3, gain: .5, soft: .35, cells: 0, lit: false, cluster: .15 },
};
// Each octave turns by its own angle, so the lattices never line up (no grid).
const ANGLES = [0.3, 1.27, 2.41, 3.53, 4.69, 5.71, 0.83, 2.97, 1.91, 4.13];
// Extra reads beyond the octaves: the heaps (slot OCTAVES), the clustering
// field (slot OCTAVES + 1, at CLUSTER times the cell frequency) and the warp
// of the heaps' outlines (slot OCTAVES + 2, at WARP times).
// Slot OCTAVES + 3: the bubbles on a heap's top (BUBBLES times; height only,
// so the cover is unchanged); the last slot is spare (an even count packs vec4s).
const CLUSTER = 0.18, WARP = 1.7, BUBBLES = 3.1, SLOTS = OCTAVES + 5;
const turn = (k, x, y) => { const c = Math.cos(ANGLES[k]), s = Math.sin(ANGLES[k]); return [c * x - s * y, s * x + c * y]; };

// The shader's hash, gradient noise and cellular noise, to find the field's
// quantiles exactly. All lattices repeat every PERIOD cells.
const hash = x => { x = (x ^ (x >>> 16)) >>> 0; x = Math.imul(x, 0x7feb352d) >>> 0; x = (x ^ (x >>> 15)) >>> 0; x = Math.imul(x, 0x846ca68b) >>> 0; return (x ^ (x >>> 16)) >>> 0; };
const wrap = c => ((c % PERIOD) + PERIOD) % PERIOD;
const cellHash = (x, y) => hash((wrap(x) + hash(wrap(y))) >>> 0);
const quintic = t => t * t * t * (t * (t * 6 - 15) + 10);
function gradient(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const dot = (cx, cy, dx, dy) => { const a = cellHash(cx, cy) / 4294967296 * 2 * Math.PI; return Math.cos(a) * dx + Math.sin(a) * dy; };
  const u = quintic(fx), v = quintic(fy);
  const a = dot(ix, iy, fx, fy), b = dot(ix + 1, iy, fx - 1, fy), c = dot(ix, iy + 1, fx, fy - 1), d = dot(ix + 1, iy + 1, fx - 1, fy - 1);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
function cellular(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let best = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const h = cellHash(ix + i, iy + j), px = ix + i + (h & 0xffff) / 65536, py = iy + j + (h >>> 16) / 65536;
    best = Math.min(best, Math.hypot(x - px, y - py));
  }
  return .35 - best * best;   // heaps: round (quadratic) near each cell's point
}
// The field at noise coordinates (x, y), with per-octave offsets (already
// folded): the same sum as the shader's at full detail.
// Slot k's coordinates: turned and scaled (octaves ×2 each, heaps ×1,
// clustering ×CLUSTER, warp ×WARP).
const slotScale = k => k < OCTAVES ? 2 ** k : k === OCTAVES ? 1 : k === OCTAVES + 1 ? CLUSTER : k === OCTAVES + 2 ? WARP : BUBBLES;
function fieldAt(x, y, shape, offsets) {
  const read = k => { const f = slotScale(k), [u, v] = turn(k, x * f, y * f); return [u + offsets[k][0], v + offsets[k][1]]; };
  let dev = 0, amp = 1, total = 0;
  for (let k = 0; k < OCTAVES; k++) { dev += amp * gradient(...read(k)); total += amp; amp *= shape.gain; }
  const fbm = dev / total * 1.6, cluster = gradient(...read(OCTAVES + 1));
  let heap = 0;
  if (shape.cells > 0) { const [u, v] = read(OCTAVES), w = gradient(...read(OCTAVES + 2)); heap = cellular(u + .45 * fbm, v + .45 * w); }
  return (1 - shape.cells) * fbm + shape.cells * heap + shape.cluster * cluster;
}
// Sorted field samples per kind: the threshold leaving `cover` above it.
const quantiles = new Map();
export function coverThreshold(cover, kind) {
  const shape = SHAPES[kind] || SHAPES.stratocumulus;
  if (!quantiles.has(kind)) {
    const values = new Float64Array(8192), r = i => hash(i) / 4294967296, offsets = Array.from({ length: SLOTS }, (_, k) => [r(k * 2 + 7) * PERIOD, r(k * 2 + 8) * PERIOD]);
    for (let i = 0; i < values.length; i++) values[i] = fieldAt(r(i * 2 + 101) * 2000, r(i * 2 + 102) * 2000, shape, offsets);
    quantiles.set(kind, values.sort());
  }
  const q = quantiles.get(kind), c = Math.max(0, Math.min(1, cover));
  if (c <= 0) return 9; if (c >= 1) return -9;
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
uniform vec4 geo[${MAX_LAYERS}];    // base, top, threshold, tau
uniform vec4 shape[${MAX_LAYERS}];  // 1/(scale·stretch), 1/scale, soft, gain
uniform vec4 look[${MAX_LAYERS}];   // wind direction, cellular weight, lit
uniform float cluster[${MAX_LAYERS}],tower[${MAX_LAYERS}];
uniform float pixelAngle;
uniform vec4 offs[${(SLOTS / 2) * MAX_LAYERS}]; // per-slot noise offsets (folded)
uniform float beta[${MAX_LAYERS}];
uniform vec3 sunX[${MAX_LAYERS}],skyX[${MAX_LAYERS}],cityX[${MAX_LAYERS}];
out vec4 colour;
const float ANGLES[${SLOTS}]=float[${SLOTS}](${ANGLES.slice(0, SLOTS).map(a => a.toFixed(2)).join(',')});
vec2 turn(int k,vec2 p){float c=cos(ANGLES[k]),s=sin(ANGLES[k]);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
uint hash(uint x){x^=x>>16;x*=0x7feb352du;x^=x>>15;x*=0x846ca68bu;x^=x>>16;return x;}
ivec2 wrap(ivec2 c){return ((c%${PERIOD})+${PERIOD})%${PERIOD};}
uint cellHash(ivec2 c){c=wrap(c);return hash(uint(c.x)+hash(uint(c.y)));}
float grad(ivec2 c,vec2 d){float a=float(cellHash(c))/4294967296.0*6.283185307179586;return cos(a)*d.x+sin(a)*d.y;}
float gradient(vec2 p){
 vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.0-15.0)+10.0);ivec2 c=ivec2(i);
 float a=grad(c,f),b=grad(c+ivec2(1,0),f-vec2(1,0)),d=grad(c+ivec2(0,1),f-vec2(0,1)),e=grad(c+ivec2(1,1),f-vec2(1,1));
 return mix(mix(a,b,u.x),mix(d,e,u.x),u.y);
}
float cellular(vec2 p){
 vec2 i=floor(p);ivec2 c=ivec2(i);float best=9.0;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  uint h=cellHash(c+ivec2(x,y));vec2 q=i+vec2(x,y)+vec2(float(h&0xffffu),float(h>>16))/65536.0;
  best=min(best,length(p-q));
 }
 return 0.35-best*best;
}
vec2 offAt(int i,int k){vec4 v=offs[i*${SLOTS / 2}+k/2];return (k&1)==0?v.xy:v.zw;}
// The field: rotated gradient-noise octaves (those finer than the pixel fade
// out, the rest rescaled to keep the spread, so the cover holds at any
// distance) mixed with cellular heaps.
float field(int i,vec2 q,float footprint,int octaves){
 float gain=shape[i].w,cells=look[i].z,dev=0.0,amp=1.0,total=0.0,full=0.0,kept=0.0;
 for(int k=0;k<${OCTAVES};k++){
  float f=exp2(float(k)),w=k<octaves?1.0-smoothstep(0.25,0.7,footprint*f):0.0;
  if(w>0.0)dev+=w*amp*gradient(turn(k,q*f)+offAt(i,k));
  total+=amp;full+=amp*amp;kept+=w*w*amp*amp;amp*=gain;
 }
 float fbm=dev/total*1.6*sqrt(full/max(kept,1e-6));
 float clusterField=gradient(turn(${OCTAVES + 1},q*${CLUSTER})+offAt(i,${OCTAVES + 1}));
 float heap=0.0;
 if(cells>0.0){
  // Heaps with ragged outlines: the cells read through a warp.
  vec2 warp=0.45*vec2(fbm,gradient(turn(${OCTAVES + 2},q*${WARP})+offAt(i,${OCTAVES + 2})));
  heap=cellular(turn(${OCTAVES},q)+offAt(i,${OCTAVES})+warp)*(1.0-smoothstep(0.3,0.8,footprint));
 }
 return (1.0-cells)*fbm+cells*heap+cluster[i]*clusterField;
}
vec3 srgb(vec3 x){return mix(12.92*x,1.055*pow(max(x,vec3(0)),vec3(1.0/2.4))-0.055,step(vec3(0.0031308),x));}
float sphereExit(vec3 o,vec3 v,float h){float r=${EARTH}.0+h,b=dot(o,v),c=dot(o,o)-r*r;return -b+sqrt(max(b*b-c,0.0));}
// Heaped clouds with height (cumulus, cumulonimbus): each column of the field
// above the threshold rises from the flat base as a dome, up to the layer's
// top where the field is strongest. The ray steps through the layer (steps
// growing with distance, jittered per pixel), so heaps far away show flat
// bases and rounded sides, nearer ones their grey bases; each sample is lit by
// its height in the heap and by whether the column toward the Sun is lower.
// Density inside a heap, 0–1: thin near its surface (the top's dome eroded by
// fine noise, the flat base softened), full deep inside, so edges are wispy
// and let the sky through.
float fluff(int i,vec2 nq,float footprint,float z,float hf){
 if(hf<1e-3||z<0.0)return 0.0;
 float detail=gradient(turn(3,nq*8.0)+offAt(i,3))*(1.0-smoothstep(0.3,0.8,footprint*8.0));
 float depth=hf-0.08*(0.6+detail*0.9)-z;
 return smoothstep(0.0,0.3,depth)*smoothstep(0.0,0.08,z)*smoothstep(0.0,0.25,hf);
}
vec4 heaps(int i,vec3 o,vec3 v,float jitter){
 float base=geo[i].x,top=geo[i].y,thick=top-base,thr=geo[i].z,span=tower[i];
 float s=sphereExit(o,v,base),end=sphereExit(o,v,top);
 vec2 w=look[i].xy,sl=vec2(dot(sunDir.xy,w),dot(sunDir.xy,vec2(-w.y,w.x)))*shape[i].xy;
 float sn=length(sl);sl=sn>0.0?sl/sn*0.1:vec2(0);
 float sigma=geo[i].w/thick,cosSun=dot(v,sunDir);
 vec3 acc=vec3(0);float alpha=0.0;bool found=false;
 s+=jitter*0.25*max(80.0,0.03*s);
 for(int k=0;k<56;k++){
  if(s>end||alpha>0.98)break;
  float dt=max(80.0,0.03*s);
  float z,hf;vec2 nq;float footprint;
  // Height of the heap under the sample, as a dome rising from the base.
  #define SAMPLE(S) { vec3 p=o+(S)*v;z=(length(p)-${EARTH}.0-base)/thick;vec2 xy=(S)*v.xy;nq=vec2(dot(xy,w),dot(xy,vec2(-w.y,w.x)))*shape[i].xy;footprint=(S)*pixelAngle*shape[i].y;hf=sqrt(clamp((field(i,nq,footprint,3)-thr)/span,0.0,1.0))*(0.7+0.45*(cellular(turn(${OCTAVES + 3},nq*${BUBBLES})+offAt(i,${OCTAVES + 3}))+0.2)*(1.0-smoothstep(0.3,0.8,footprint*${BUBBLES}))); }
  SAMPLE(s)
  float inside=fluff(i,nq,footprint,z,hf);
  if(inside>0.0&&!found){
   // First contact: find the surface between the last step and this one.
   found=true;float lo=s-dt,hi=s;
   for(int b=0;b<5;b++){float m=(lo+hi)*0.5;SAMPLE(m) if(z<hf&&z>=0.0)hi=m;else lo=m;}
   s=hi;SAMPLE(s)
   inside=fluff(i,nq,footprint,z,hf);
   dt=max(40.0,0.012*s);
  }
  if(inside>0.0){
   float a=(1.0-exp(-sigma*dt*inside))*exp(-beta[i]*s);
   float hs=sqrt(clamp((field(i,nq+sl,footprint,3)-thr)/span,0.0,1.0));
   float lit=clamp(0.5+(z-hs)*3.0,0.0,1.0)*step(0.0,sunDir.z+0.02),e=clamp(z*1.6,0.0,1.0);
   vec3 baseL=(sunX[i]*max(sunDir.z,0.0)+skyX[i])*0.37;
   vec3 sideL=sunX[i]*(0.1+0.9*lit)*(0.45+0.25*(0.5-0.5*cosSun))+skyX[i]*(0.6+0.3*e);
   vec3 X=mix(baseL,sideL,smoothstep(0.0,0.35,e))+cityX[i];
   acc+=(1.0-alpha)*a*srgb(1.0-exp(-max(X,vec3(0))));alpha+=(1.0-alpha)*a;
  }
  if(found)dt=max(40.0,0.012*s);
  s+=dt;
 }
 return vec4(acc,alpha);
}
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
  if(tower[i]>0.0){
   vec4 hp=heaps(i,o,v,fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715)))));
   acc+=(1.0-alpha)*hp.rgb;alpha+=(1.0-alpha)*hp.a;
   continue;
  }
  vec3 hit=o+s*v;float mu=max(dot(v,normalize(hit)),0.0);
  vec2 w=look[i].xy,xy=s*v.xy,local=vec2(dot(xy,w),dot(xy,vec2(-w.y,w.x)));
  vec2 nq=local*shape[i].xy;
  float footprint=max(length(dFdx(nq)),length(dFdy(nq)));
  float d=field(i,nq,footprint,${OCTAVES}),thr=geo[i].z,soft=shape[i].z;
  float m=smoothstep(thr-0.3*soft,thr+soft,d),dens=clamp((d-thr)/0.3,0.0,1.0);
  float tau=geo[i].w*m*(0.25+0.75*dens);
  float a=(1.0-exp(-tau*min(1.0/max(mu,0.02),12.0)))*exp(-beta[i]*s);
  if(a<0.002)continue;
  // Heaps: lit on the side toward the Sun (the field falls that way).
  float lit=1.0;
  if(look[i].w>0.0&&sunDir.z>-0.05){
   vec2 sl=vec2(dot(sunDir.xy,w),dot(sunDir.xy,vec2(-w.y,w.x)))*shape[i].xy;
   float n=length(sl);
   if(n>0.0){float d2=field(i,nq+sl/n*0.12,footprint,${OCTAVES});lit=mix(0.55,1.45,clamp(0.5+(d-d2)*5.0,0.0,1.0));}
  }
  // Base (looking up): the light let through; far sides: the light reflected.
  float tc=1.0/(1.0+0.1125*tau),cosSun=dot(v,sunDir),thin=exp(-tau)*(1.0-exp(-tau));
  vec3 baseL=(sunX[i]*max(sunDir.z,0.0)*lit+skyX[i])*tc;
  vec3 sideL=sunX[i]*(0.12+0.5*(0.5-0.5*cosSun))*lit+skyX[i]*0.8;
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
  const fold = v => ((v % PERIOD) + PERIOD) % PERIOD;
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
    // The ground anchor carried by the wind, in noise units; each octave's
    // share (turned and scaled as in the shader) folded to the period, in
    // double precision here so the shader only handles small numbers.
    const ax = ox - de, ay = oy - dn, nx = (ax * dir[0] + ay * dir[1]) * sx, ny = (-ax * dir[1] + ay * dir[0]) * sy;
    const offsets = [];
    for (let k = 0; k < SLOTS; k++) { const f = slotScale(k), [u, v] = turn(k, nx * f, ny * f); offsets.push(fold(u), fold(v)); }
    offsets.push(...new Array((SLOTS % 2) * 2).fill(0));
    // Haze between the eye and the layer: Rayleigh and aerosol at the mean height.
    const hm = (eye + h) / 2, beta = 1.2e-5 * (physical.medium.molecular ?? 1) * Math.exp(-hm / 8000) + 3e-5 * (physical.medium.aerosol ?? 1) * Math.exp(-hm / 1500);
    out.push({ geo: [l.base, l.top, coverThreshold(l.cover, l.kind), tau], shape: [sx, sy, shape.soft, shape.gain], look: [dir[0], dir[1], shape.cells, shape.lit ? 1 : 0], cluster: shape.cluster, tower: shape.tower || 0, offs: offsets, beta, sunX, skyX, cityX });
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
    gl.uniform4fv(u('geo'), pad(flat('geo'), 4)); gl.uniform4fv(u('shape'), pad(flat('shape'), 4)); gl.uniform4fv(u('look'), pad(flat('look'), 4));
    gl.uniform4fv(u('offs'), pad(flat('offs'), SLOTS * 2));
    gl.uniform1fv(u('cluster'), pad(list.map(l => l.cluster), 1)); gl.uniform1fv(u('tower'), pad(list.map(l => l.tower), 1));
    gl.uniform1f(u('pixelAngle'), 1 / radius);
    gl.uniform1fv(u('beta'), pad(list.map(l => l.beta), 1));
    gl.uniform3fv(u('sunX'), pad(flat('sunX'), 3)); gl.uniform3fv(u('skyX'), pad(flat('skyX'), 3)); gl.uniform3fv(u('cityX'), pad(flat('cityX'), 3));
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  }
  return { draw, destroy: () => { gl?.getExtension('WEBGL_lose_context')?.loseContext(); gl = null; prog = null; } };
}

// Clouds from the forecast's layers (weather.js cloudLayersAt), drawn by one
// WebGL2 pass into a transparent canvas that the apps lay over their sky
// (after the stars, Sun and Moon, before the ground). Shared by Terra's
// panoramas and Coelum's Sky view.
//
// Each layer is a slab between its base and top. Every pixel follows its view
// ray through each slab (up to the terrain, where the terrain renderer draws
// them) and reads a noise field there: gradient-noise fBm with each octave turned (no lattice grid), mixed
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
// light they reflect, thin edges near the Sun a silver lining; from above, a
// sunlit top (a sea of clouds); from inside, fog.
import { sourceTransmission } from './scattering.js';
import { CLOUD_KINDS } from './weather.js';

const EARTH = 6371000, PERIOD = 4096, OCTAVES = 5, MAX_LAYERS = 4, COVER_MAX = 7;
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
// Covers at which the shader gets each layer's threshold (denser near the
// ends, where the quantiles change fastest), and those thresholds: no cloud
// at 0 (above the largest value). At high cover retain the 98.5 % threshold
// for thickness variation; clMask closes the remaining gaps independently.
// Driving the threshold below the entire field flattened overcast texture.
const COVERS = [0, .03, .1, .2, .35, .5, .65, .8, .9, .97, 1];
const tables = new Map();
function thresholdTable(kind) {
  if (!tables.has(kind)) {
    coverThreshold(.5, kind);
    const q = quantiles.get(kind), soft = (SHAPES[kind] || SHAPES.stratocumulus).soft;
    tables.set(kind, COVERS.map(c => c <= 0 ? q[q.length - 1] + .3 * soft : coverThreshold(Math.min(c, .985), kind)));
  }
  return tables.get(kind);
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

// The cloud model as a GLSL library (names prefixed cl), shared by the
// standalone pass below and terrainrender.js (clouds composited with the
// terrain by depth, and cloud shadows on it). Set with setCloudUniforms.
export const CLOUD_GLSL = `
uniform int clCount;
uniform vec4 clGeo[${MAX_LAYERS}];    // base, top, threshold, tau
uniform vec4 clShape[${MAX_LAYERS}];  // 1/(scale·stretch), 1/scale, soft, gain
uniform vec4 clLook[${MAX_LAYERS}];   // wind direction, cellular weight, lit
uniform float clCluster[${MAX_LAYERS}],clTower[${MAX_LAYERS}],clBeta[${MAX_LAYERS}];
uniform vec4 clOffs[${(SLOTS / 2) * MAX_LAYERS}]; // per-slot noise offsets (folded)
uniform vec3 clSunX[${MAX_LAYERS}],clSkyX[${MAX_LAYERS}],clCityX[${MAX_LAYERS}];
uniform vec3 clSun;uniform float clEye,clPixelAngle;
// Cover across the view (weather.js coverAt): low, middle, high cover on a
// coarse grid (box: west, south in m from the eye, 1/width, 1/height; a
// uniform array, not a texture: the terrain shader has no sampler to spare);
// per layer its group, its cover at the eye and how the threshold changes.
uniform vec4 clCoverGrid[${COVER_MAX * COVER_MAX}];uniform bool clHasCover;uniform vec4 clCoverBox;uniform int clCoverN;
uniform vec3 clCoverEye;uniform vec4 clBand,clCoverL;
// Threshold for each layer (components) at the covers CL_COVERS: the field's
// quantiles, so cover changes across the view without a jump anywhere.
uniform vec4 clThrTable[${COVERS.length}];
const float CL_COVERS[${COVERS.length}]=float[${COVERS.length}](${COVERS.map(c => c.toFixed(2)).join(',')});
const float CL_EARTH=${EARTH}.0;
const float CL_ANGLES[${SLOTS}]=float[${SLOTS}](${ANGLES.slice(0, SLOTS).map(a => a.toFixed(2)).join(',')});
vec2 clTurn(int k,vec2 p){float c=cos(CL_ANGLES[k]),s=sin(CL_ANGLES[k]);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
uint clHash(uint x){x^=x>>16;x*=0x7feb352du;x^=x>>15;x*=0x846ca68bu;x^=x>>16;return x;}
uint clCellHash(ivec2 c){c=((c%${PERIOD})+${PERIOD})%${PERIOD};return clHash(uint(c.x)+clHash(uint(c.y)));}
float clGrad(ivec2 c,vec2 d){float a=float(clCellHash(c))/4294967296.0*6.283185307179586;return cos(a)*d.x+sin(a)*d.y;}
float clGradient(vec2 p){
 vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.0-15.0)+10.0);ivec2 c=ivec2(i);
 float a=clGrad(c,f),b=clGrad(c+ivec2(1,0),f-vec2(1,0)),d=clGrad(c+ivec2(0,1),f-vec2(0,1)),e=clGrad(c+ivec2(1,1),f-vec2(1,1));
 return mix(mix(a,b,u.x),mix(d,e,u.x),u.y);
}
float clCellular(vec2 p){
 vec2 i=floor(p);ivec2 c=ivec2(i);float best=9.0;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  uint h=clCellHash(c+ivec2(x,y));vec2 q=i+vec2(x,y)+vec2(float(h&0xffffu),float(h>>16))/65536.0;
  best=min(best,length(p-q));
 }
 return 0.35-best*best;
}
vec2 clOff(int i,int k){vec4 v=clOffs[i*${SLOTS / 2}+k/2];return (k&1)==0?v.xy:v.zw;}
// The field: turned gradient-noise octaves (those finer than the footprint
// fade out, the rest rescaled to keep the spread, so the cover holds at any
// distance), cellular heaps read through a warp, and a large-scale field
// that gathers clouds into patches.
float clField(int i,vec2 q,float footprint,int octaves){
 float gain=clShape[i].w,cells=clLook[i].z,dev=0.0,amp=1.0,total=0.0,full=0.0,kept=0.0;
 for(int k=0;k<${OCTAVES};k++){
  float f=exp2(float(k)),w=k<octaves?1.0-smoothstep(0.25,0.7,footprint*f):0.0;
  if(w>0.0)dev+=w*amp*clGradient(clTurn(k,q*f)+clOff(i,k));
  total+=amp;full+=amp*amp;kept+=w*w*amp*amp;amp*=gain;
 }
 float fbm=dev/total*1.6*sqrt(full/max(kept,1e-6));
 float patches=clGradient(clTurn(${OCTAVES + 1},q*${CLUSTER})+clOff(i,${OCTAVES + 1}));
 float heap=0.0;
 if(cells>0.0){
  vec2 warp=0.45*vec2(fbm,clGradient(clTurn(${OCTAVES + 2},q*${WARP})+clOff(i,${OCTAVES + 2})));
  heap=clCellular(clTurn(${OCTAVES},q)+clOff(i,${OCTAVES})+warp)*(1.0-smoothstep(0.3,0.8,footprint));
 }
 return (1.0-cells)*fbm+cells*heap+clCluster[i]*patches;
}
// The threshold where a layer's cover is that of the grid there (shifted so
// the eye keeps the forecast's cover). At the overcast endpoint neighboring
// cells cannot punch holes in a sky reported as completely covered.
float clThrOf(int i,float c){
 c=clamp(c,0.0,1.0);
 for(int k=0;k<${COVERS.length - 2};k++)if(c<=CL_COVERS[k+1])return mix(clThrTable[k][i],clThrTable[k+1][i],(c-CL_COVERS[k])/(CL_COVERS[k+1]-CL_COVERS[k]));
 int n=${COVERS.length - 2};return mix(clThrTable[n][i],clThrTable[n+1][i],(c-CL_COVERS[n])/(CL_COVERS[n+1]-CL_COVERS[n]));
}
float clCoverage(int i,vec2 xy){
 if(!clHasCover)return clCoverL[i];
 int n=clCoverN;vec2 f=clamp((xy-clCoverBox.xy)*clCoverBox.zw,0.0,1.0)*float(n-1);
 ivec2 cell=min(ivec2(floor(f)),ivec2(n-2));vec2 a=f-vec2(cell);int k=cell.y*n+cell.x;
 vec3 g=mix(mix(clCoverGrid[k].rgb,clCoverGrid[k+1].rgb,a.x),mix(clCoverGrid[k+n].rgb,clCoverGrid[k+n+1].rgb,a.x),a.y)-clCoverEye;int b=int(clBand[i]+0.5);
 float d=b==0?g.r:b==1?g.g:g.b;
 // A cloud amount is sky coverage at the observer. Fade the grid's
 // contrast smoothly near full cover, preserving a continuous 100% deck.
 return clamp(clCoverL[i]+d*smoothstep(0.0,0.05,1.0-clCoverL[i]),0.0,1.0);
}
float clThr(int i,vec2 xy){return clThrOf(i,min(clCoverage(i,xy),0.985));}
float clMask(int i,vec2 xy,float d,float thr,float soft){
 // Keep the density field for textured thickness, but close its last holes
 // smoothly as coverage reaches one. Coverage and thickness are independent.
 return max(smoothstep(thr-0.3*soft,thr+soft,d),smoothstep(0.985,1.0,clCoverage(i,xy)));
}
vec3 clSrgb(vec3 x){return mix(12.92*x,1.055*pow(max(x,vec3(0)),vec3(1.0/2.4))-0.055,step(vec3(0.0031308),x));}
// Noise coordinates of a horizontal offset (m east, north of the eye).
vec2 clLocal(int i,vec2 xy){vec2 w=clLook[i].xy;return vec2(dot(xy,w),dot(xy,vec2(-w.y,w.x)))*clShape[i].xy;}
// Where a ray (from o, |o| = Earth radius + eye height) meets the sphere at
// height h: both roots (near, far), stable for long rays; far < near if none.
vec2 clSphere(float b,float r0,float h){
 float r=CL_EARTH+h,X=(r-r0)*(r+r0),disc=b*b+X;
 if(disc<0.0)return vec2(1.0,0.0);
 float q=b<0.0?-b+sqrt(disc):-b-sqrt(disc);   // the root without cancellation
 float other=q!=0.0?-X/q:0.0;
 return b<0.0?vec2(other,q):vec2(q,other);
}
// The part of a ray inside the slab between heights lo and hi, before
// maxDist and before it meets sea level (empty: y <= x).
vec2 clSlab(vec3 o,vec3 v,float lo,float hi,float maxDist){
 float r0=length(o),b=dot(o,v),h0=r0-CL_EARTH,s0,s1;
 vec2 L=clSphere(b,r0,lo),H=clSphere(b,r0,hi);
 if(h0<lo){s0=L.y;s1=H.y;}
 else if(h0<=hi){s0=0.0;s1=H.y;if(L.y>=L.x&&L.x>0.0)s1=min(s1,L.x);}
 else{if(H.y<H.x||H.x<0.0)return vec2(1.0,0.0);s0=H.x;s1=H.y;if(L.y>=L.x&&L.x>0.0)s1=min(s1,L.x);}
 vec2 S=clSphere(b,r0,0.0);if(S.y>=S.x&&S.x>0.0)s1=min(s1,S.x);
 return vec2(s0,min(s1,maxDist));
}
// A stratiform layer (or the far parts of any) along a ray: opacity from the
// path inside the slab (looking up at a base, down at a top, through fog,
// or up to the terrain), the field read where the ray enters (or a little
// ahead inside it); lit as a base from below, a top from above, a side far off.
// From inside a layer (fog, or a low deck around the eye): the ray is
// marched, each cloudy patch a bank whose top rises with the field above the
// threshold and thins to nothing at its edge, so patches never stand as
// flat-topped walls; denser toward the bank's middle, brighter toward its top.
vec4 clInside(int i,vec3 o,vec3 v,float maxDist,float jitter){
 float base=clGeo[i].x,top=clGeo[i].y,thick=max(top-base,10.0),soft=clShape[i].z;
 vec2 iv=clSlab(o,v,base,top,maxDist);
 float end=min(iv.y,60000.0);
 if(end<=0.0)return vec4(0);
 float sigma=clGeo[i].w/thick,cosSun=dot(v,clSun);
 vec3 baseL=(clSunX[i]*max(clSun.z,0.0)+clSkyX[i])/(1.0+0.1125*clGeo[i].w),topL=clSunX[i]*max(clSun.z,0.0)+clSkyX[i];
 vec3 acc=vec3(0);float alpha=0.0;
 const int N=28;
 for(int k=0;k<N;k++){
  if(alpha>0.98)break;
  float a0=(float(k)+jitter)/float(N),a1=(float(k)+1.0)/float(N),s=end*a0*a0,ds=end*(a1*a1-(float(k)/float(N))*(float(k)/float(N)));
  vec3 p=o+s*v;float z=(length(p)-CL_EARTH-base)/thick;
  if(z<0.0||z>1.0)continue;
  vec2 xy=(o.xy+s*v.xy),nq=clLocal(i,xy);
  // Details finer than the step would only add noise: blur them away.
  float footprint=max(s*clPixelAngle,ds)*clShape[i].y;
  float d=clField(i,nq,footprint,3),thr=clThr(i,xy),e=d-thr,m=clMask(i,xy,d,thr,soft);
  if(m<=0.0)continue;
  // The bank's top, softened by the height the step spans (long grazing
  // steps would otherwise flip in and out from pixel to pixel).
  float dz=abs(dot(v,normalize(p)))*ds/thick;
  float tf=m*(0.35+0.65*smoothstep(0.0,0.4,e)),inside=smoothstep(-0.5*dz,0.25+0.5*dz,tf-z);
  if(inside<=0.0)continue;
  // Wisps where the view is close enough to show them.
  float detail=clGradient(clTurn(3,nq*8.0)+clOff(i,3))*(1.0-smoothstep(0.3,0.8,footprint*8.0));
  float a=1.0-exp(-sigma*(0.4+0.6*m)*inside*(0.8+0.5*detail)*ds),haze=1.0-exp(-clBeta[i]*s);
  vec3 X=mix(baseL,topL,clamp(z/max(tf,0.05),0.0,1.0))*(0.93+0.2*detail)+clCityX[i];
  X=mix(X+clSunX[i]*0.06*(1.0+cosSun),clSkyX[i]*1.1,haze);
  acc+=(1.0-alpha)*a*clSrgb(1.0-exp(-max(X,vec3(0))));alpha+=(1.0-alpha)*a;
 }
 return vec4(acc,alpha);
}
vec4 clLayer(int i,vec3 o,vec3 v,float maxDist,float jitter){
 float base=clGeo[i].x,top=clGeo[i].y,thick=max(top-base,10.0);
 float h0=length(o)-CL_EARTH;bool below=h0<base,above=h0>top;
 if(!below&&!above)return clInside(i,o,v,maxDist,jitter);
 vec2 iv=clSlab(o,v,base,top,maxDist);
 if(iv.y<=iv.x)return vec4(0);
 float L=iv.y-iv.x,s=iv.x;
 vec3 p=o+s*v;float mu=abs(dot(v,normalize(p)));
 vec2 nq=clLocal(i,(o.xy+s*v.xy));
 float footprint=s*clPixelAngle*clShape[i].y/max(mu,0.1);
 float d=clField(i,nq,footprint,${OCTAVES}),thr=clThr(i,(o.xy+s*v.xy)),soft=clShape[i].z;
 float m=clMask(i,(o.xy+s*v.xy),d,thr,soft),dens=clamp((d-thr)/0.3,0.0,1.0);
 float tau=clGeo[i].w*m*(0.25+0.75*dens);
 // Haze between the eye and the cloud: its colour turns toward the sky's
 // light (alpha kept, so a far deck still hides what is behind it).
 float a=1.0-exp(-tau/thick*min(L,thick*12.0)),haze=1.0-exp(-clBeta[i]*s);
 if(a<0.002)return vec4(0);
 float lit=1.0;
 if(clLook[i].w>0.0&&clSun.z>-0.05){
  vec2 sl=clLocal(i,clSun.xy);float n=length(sl);
  if(n>0.0){float d2=clField(i,nq+sl/n*0.12,footprint,${OCTAVES});lit=mix(0.55,1.45,clamp(0.5+(d-d2)*5.0,0.0,1.0));}
 }
 float tc=1.0/(1.0+0.1125*tau),cosSun=dot(v,clSun),thin=exp(-tau)*(1.0-exp(-tau));
 vec3 baseL=(clSunX[i]*max(clSun.z,0.0)*lit+clSkyX[i])*tc;
 vec3 topL=clSunX[i]*max(clSun.z,0.0)*lit+clSkyX[i];
 vec3 sideL=clSunX[i]*(0.12+0.5*(0.5-0.5*cosSun))*lit+clSkyX[i]*0.8;
 // A deck's top undulates: brighter where the field is denser.
 vec3 face=below?baseL:above?topL*(0.88+0.24*dens):0.5*(baseL+topL);
 // Far bases seen from below show their sides; a top seen from above stays a
 // sunlit top even at grazing angles (a sea of clouds).
 vec3 X=mix(face,sideL,below?pow(1.0-mu,2.0):0.0)+clCityX[i];
 float g=0.75,hg=(1.0-g*g)/pow(1.0+g*g-2.0*g*cosSun,1.5);
 X+=clSunX[i]*hg*thin*0.12;
 X=mix(X,clSkyX[i]*1.1,haze);
 return vec4(clSrgb(1.0-exp(-max(X,vec3(0))))*a,a);
}
// Heaped clouds with height (cumulus, cumulonimbus): each column above the
// threshold rises from the flat base as a dome (with bubbles on top); the ray
// steps through the slab (steps growing with distance; the first contact is
// refined by bisection), density thinning toward the surface so edges are
// wispy; lit by height in the heap and by whether the column toward the Sun
// is lower.
float clFluff(int i,vec2 nq,float footprint,float z,float hf){
 if(hf<1e-3||z<0.0)return 0.0;
 float detail=clGradient(clTurn(3,nq*8.0)+clOff(i,3))*(1.0-smoothstep(0.3,0.8,footprint*8.0));
 float depth=hf-0.08*(0.6+detail*0.9)-z;
 return smoothstep(0.0,0.3,depth)*smoothstep(0.0,0.08,z)*smoothstep(0.0,0.25,hf);
}
float clHeight(int i,vec2 nq,float footprint,float thr){
 return sqrt(clamp((clField(i,nq,footprint,3)-thr)/clTower[i],0.0,1.0))*(0.7+0.45*(clCellular(clTurn(${OCTAVES + 3},nq*${BUBBLES})+clOff(i,${OCTAVES + 3}))+0.2)*(1.0-smoothstep(0.3,0.8,footprint*${BUBBLES})));
}
vec4 clHeaps(int i,vec3 o,vec3 v,float maxDist,float jitter){
 float base=clGeo[i].x,top=clGeo[i].y,thick=top-base,span=clTower[i];
 vec2 iv=clSlab(o,v,base,top,maxDist);
 if(iv.y<=iv.x)return vec4(0);
 float s=iv.x,end=iv.y;
 vec2 sl=clLocal(i,clSun.xy);float sn=length(sl);sl=sn>0.0?sl/sn*0.1:vec2(0);
 float sigma=clGeo[i].w/thick,cosSun=dot(v,clSun);
 vec3 acc=vec3(0);float alpha=0.0;bool found=false;
 s+=jitter*0.25*max(80.0,0.03*s);
 for(int k=0;k<56;k++){
  if(s>end||alpha>0.98)break;
  float dt=found?max(40.0,0.012*s):max(80.0,0.03*s);
  vec3 p=o+s*v;float z=(length(p)-CL_EARTH-base)/thick;
  vec2 nq=clLocal(i,(o.xy+s*v.xy));float footprint=s*clPixelAngle*clShape[i].y,thr=clThr(i,(o.xy+s*v.xy)),hf=clHeight(i,nq,footprint,thr);
  float inside=clFluff(i,nq,footprint,z,hf);
  if(inside>0.0&&!found){
   // First contact: find the surface between the last step and this one.
   found=true;float lo=max(iv.x,s-dt),hi=s;
   for(int b=0;b<5;b++){float m=(lo+hi)*0.5;vec3 pm=o+m*v;float zm=(length(pm)-CL_EARTH-base)/thick;vec2 qm=clLocal(i,o.xy+m*v.xy);if(zm>=0.0&&zm<clHeight(i,qm,footprint,thr))hi=m;else lo=m;}
   s=hi;p=o+s*v;z=(length(p)-CL_EARTH-base)/thick;nq=clLocal(i,(o.xy+s*v.xy));hf=clHeight(i,nq,footprint,thr);
   inside=clFluff(i,nq,footprint,z,hf);dt=max(40.0,0.012*s);
  }
  if(inside>0.0){
   float a=1.0-exp(-sigma*dt*inside),haze=1.0-exp(-clBeta[i]*s);
   float hs=sqrt(clamp((clField(i,nq+sl,footprint,3)-thr)/span,0.0,1.0));
   float lit=clamp(0.5+(z-hs)*3.0,0.0,1.0)*step(0.0,clSun.z+0.02),e=clamp(z*1.6,0.0,1.0);
   vec3 baseL=(clSunX[i]*max(clSun.z,0.0)+clSkyX[i])*0.37;
   vec3 sideL=clSunX[i]*(0.1+0.9*lit)*(0.45+0.25*(0.5-0.5*cosSun))+clSkyX[i]*(0.6+0.3*e);
   vec3 X=mix(mix(baseL,sideL,smoothstep(0.0,0.35,e))+clCityX[i],clSkyX[i]*1.1,haze);
   acc+=(1.0-alpha)*a*clSrgb(1.0-exp(-max(X,vec3(0))));alpha+=(1.0-alpha)*a;
  }
  s+=dt;
 }
 return vec4(acc,alpha);
}
// All layers along a ray up to maxDist (m; terrain or infinity), front to
// back (lowest first looking up, highest first looking down). Premultiplied.
vec4 clAlong(vec3 o,vec3 v,float maxDist,float jitter){
 vec3 acc=vec3(0);float alpha=0.0;
 for(int n=0;n<${MAX_LAYERS};n++){
  if(n>=clCount||alpha>0.995)break;
  int i=v.z>=0.0?n:clCount-1-n;
  vec4 c=clTower[i]>0.0?clHeaps(i,o,v,maxDist,jitter):clLayer(i,o,v,maxDist,jitter);
  acc+=(1.0-alpha)*c.rgb;alpha+=(1.0-alpha)*c.a;
 }
 return vec4(acc,alpha);
}
// Direct sunlight reaching a point (xy: m east, north of the eye; h: height
// above sea level) through the layers above it: each layer's opacity where
// the Sun's ray crosses it (heaps block where they stand).
// Transmission of the clouds toward the light direction L (unit, z up).
float clShadowToward(vec2 xy,float h,float footprint,vec3 L){
 if(clCount==0||L.z<=0.0)return 1.0;
 float T=1.0,mu=max(L.z,0.05);
 for(int i=0;i<${MAX_LAYERS};i++){
  if(i>=clCount)break;
  float base=clGeo[i].x,top=clGeo[i].y;
  if(top<=h)continue;
  float hm=max(h,(base+top)*0.5),part=clamp((top-max(h,base))/max(top-base,10.0),0.0,1.0);
  vec2 at=xy+(hm-h)/mu*L.xy,nq=clLocal(i,at);
  float d=clField(i,nq,footprint*clShape[i].y,3),thr=clThr(i,at),soft=clShape[i].z;
  float m=clMask(i,at,d,thr,soft);
  if(clTower[i]>0.0)T*=1.0-0.9*m*part;
  else T*=exp(-clGeo[i].w*m*part/mu);
 }
 return T;
}
float clShadow(vec2 xy,float h,float footprint){return clShadowToward(xy,h,footprint,clSun);}
`;

const VERTEX = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0.0,1.0);}`;
// The standalone pass (Coelum's flat horizon): every ray to infinity.
const FRAGMENT = `#version 300 es
precision highp float;precision highp int;
uniform vec2 size;uniform float radius,scale;
uniform vec3 right,up,forward;
out vec4 colour;
${CLOUD_GLSL}
void main(){
 vec2 px=vec2(gl_FragCoord.x,size.y*scale-gl_FragCoord.y)/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(size.y*0.5-px.y)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(1.0-q)*forward);
 colour=clAlong(vec3(0,0,CL_EARTH+clEye),v,1e12,fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715)))));
}`;

// Per-layer lighting and shape uniforms. physical: physicalSky() of the
// sky being drawn (its exposure, irradiance, sources and pollution);
// drift: cloudDrift() (metres per wind level); origin: [lat, lon].
const GROUP = { cumulus: 0, cumulonimbus: 0, stratocumulus: 0, stratus: 0, nimbostratus: 0, altocumulus: 1, altostratus: 1, cirrus: 2, cirrostratus: 2 };
// cover: weather.js coverAt() (or null): the cover across the view.
export function cloudUniforms(layers, { physical, eye, origin, drift, cover = null }) {
  const out = [], T = [0, 0, 0];
  const exposure = physical.exposure / Math.PI, sun = physical.sun;
  const ox = origin[1] * 111320 * Math.cos(origin[0] * Math.PI / 180), oy = origin[0] * 110574;
  const fold = v => ((v % PERIOD) + PERIOD) % PERIOD;
  // Light left by the layers above each one (its own shading excluded).
  const shade = cloudShade(layers, physical), aboveOf = base => { let f = { direct: 1, diffuse: 1, irradiance: physical.irradiance }; for (const x of shade) { if (x.base <= base) break; f = x; } return f; };
  for (const l of layers.filter(l => l.cover > .02).slice(0, MAX_LAYERS)) {
    const shape = SHAPES[l.kind] || SHAPES.stratocumulus, tau = CLOUD_KINDS[l.kind]?.tau ?? 10, h = (l.base + l.top) / 2;
    // Direct sunlight reaching the layer's height (zero in the Earth's
    // shadow); the sky's irradiance (with the Moon's at night) as ambient.
    sourceTransmission(physical.medium, h, sun[2], true, T);
    const above = aboveOf(l.base);
    const sunX = T.map(v => physical.solarFlux * v * exposure * above.direct);
    const skyX = (above.irradiance || physical.irradiance).map(v => v * exposure);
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
    // How the threshold changes with the cover here (for the cover grid).
    out.push({ band: GROUP[l.kind] ?? 0, cover: l.cover, table: thresholdTable(l.kind), geo: [l.base, l.top, coverThreshold(l.cover, l.kind), tau], shape: [sx, sy, shape.soft, shape.gain], look: [dir[0], dir[1], shape.cells, shape.lit ? 1 : 0], cluster: shape.cluster, tower: shape.tower || 0, offs: offsets, beta, sunX, skyX, cityX });
  }
  // Nearest first: lower layers are in front when looking up.
  const list = out.sort((a, b) => a.geo[0] - b.geo[0]);
  list.cover = cover;
  return list;
}

// Set CLOUD_GLSL's uniforms on a program: the list from cloudUniforms (or
// none), the Sun's direction, the eye's height and the angle of a pixel.
const cloudLocations = new WeakMap();
export function setCloudUniforms(gl, program, list, { sun = [0, 0, 1], eye = 0, pixelAngle = 0.001 } = {}) {
  if (!cloudLocations.has(program)) cloudLocations.set(program, new Map());
  const cache = cloudLocations.get(program), u = name => { if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name)); return cache.get(name); };
  list = list || [];
  const flat = name => list.flatMap(l => l[name]), pad = (a, n) => [...a, ...new Array(n * MAX_LAYERS - a.length).fill(0)];
  gl.uniform1i(u('clCount'), list.length);
  gl.uniform4fv(u('clGeo'), pad(flat('geo'), 4)); gl.uniform4fv(u('clShape'), pad(flat('shape'), 4)); gl.uniform4fv(u('clLook'), pad(flat('look'), 4));
  gl.uniform4fv(u('clOffs'), pad(flat('offs'), SLOTS * 2));
  gl.uniform1fv(u('clCluster'), pad(list.map(l => l.cluster), 1)); gl.uniform1fv(u('clTower'), pad(list.map(l => l.tower), 1)); gl.uniform1fv(u('clBeta'), pad(list.map(l => l.beta), 1));
  gl.uniform3fv(u('clSunX'), pad(flat('sunX'), 3)); gl.uniform3fv(u('clSkyX'), pad(flat('skyX'), 3)); gl.uniform3fv(u('clCityX'), pad(flat('cityX'), 3));
  gl.uniform3fv(u('clSun'), sun); gl.uniform1f(u('clEye'), eye); gl.uniform1f(u('clPixelAngle'), pixelAngle);
  const v4 = name => [0, 1, 2, 3].map(k => list[k]?.[name] ?? 0);
  gl.uniform4fv(u('clBand'), v4('band')); gl.uniform4fv(u('clCoverL'), v4('cover'));
  gl.uniform4fv(u('clThrTable'), COVERS.flatMap((_, k) => [0, 1, 2, 3].map(i => list[i]?.table[k] ?? 9)));
  const cover = list.cover && list.cover.n >= 2 && list.cover.n <= COVER_MAX ? list.cover : null;
  gl.uniform1i(u('clHasCover'), !!cover);
  if (cover) {
    const grid = new Float32Array(COVER_MAX * COVER_MAX * 4);
    for (let k = 0; k < cover.n * cover.n; k++) grid.set(cover.values.slice(k * 3, k * 3 + 3), k * 4);
    gl.uniform4fv(u('clCoverGrid'), grid); gl.uniform1i(u('clCoverN'), cover.n);
  }
  if (cover) {
    const [w, s, e, n] = cover.box;
    gl.uniform4f(u('clCoverBox'), w, s, 1 / (e - w), 1 / (n - s));
    // The grid's cover at the eye (bilinear, as the shader reads it).
    const at = (x, y) => { const fx = Math.max(0, Math.min(1, x)) * (cover.n - 1), fy = Math.max(0, Math.min(1, y)) * (cover.n - 1), i = Math.min(cover.n - 2, Math.floor(fx)), j = Math.min(cover.n - 2, Math.floor(fy)), a = fx - i, b = fy - j;
      return [0, 1, 2].map(c => { const g = (ii, jj) => cover.values[(jj * cover.n + ii) * 3 + c]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; }); };
    gl.uniform3fv(u('clCoverEye'), at(-w / (e - w), -s / (n - s)));
  }
}

// Expected light on the ground under the layers, relative to the clear sky:
// direct sunlight dimmed by each layer's covered part (Beer–Lambert along the
// Sun's path), diffuse light from the gaps plus the two-stream light through
// the clouds. { direct, diffuse } for terrainrender's `clouds`.
export function cloudLight(layers, physical) {
  const shade = cloudShade(layers, physical);
  if (!shade.length) return null;
  const { direct, diffuse } = shade[shade.length - 1];
  return { direct, diffuse };
}
// The same, below each layer: layers highest first, each { base, top,
// direct, diffuse } with the factors under its base (all layers above
// included). Shades the air (scattering.js shadeAt) and the lower layers.
export function cloudShade(layers, physical) {
  if (!layers?.length || !physical) return [];
  const mu = Math.max(physical.sun[2], .02), T = [0, 0, 0];
  sourceTransmission(physical.medium, 0, physical.sun[2], true, T);
  // Cloud droplets redistribute all colour bands. A scalar multiplier on
  // clear-sky irradiance incorrectly keeps low clouds saturated blue under
  // a sunlit deck. Carry the transmitted sunlight and diffuse RGB together.
  let directRGB = T.map(v => physical.solarFlux * v * Math.max(physical.sun[2], 0)), skyRGB = [...physical.irradiance];
  const dir0 = directRGB[1], sky0 = Math.max(skyRGB[1], 1e-30), out = [];
  for (const l of layers.filter(l => l.cover > .02).sort((a, b) => b.base - a.base)) {
    const tau = CLOUD_KINDS[l.kind]?.tau ?? 10, c = Math.max(0, Math.min(1, l.cover)), tc = 1 / (1 + .1125 * tau);
    const through = Math.exp(-tau / mu);
    skyRGB = skyRGB.map((v, k) => Math.max(0, v * (1 - c) + c * ((directRGB[k] + v) * tc - directRGB[k] * through)));
    directRGB = directRGB.map(v => v * (1 - c * (1 - through)));
    out.push({ base: l.base, top: l.top, direct: dir0 > 0 ? directRGB[1] / dir0 : 1, diffuse: skyRGB[1] / sky0, irradiance: skyRGB });
  }
  return out;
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
  function draw({ W, H, radius, rotation, layers, physical, eye = 0, origin = [0, 0], drift = null, cover = null, scale = 0.6 }) {
    if (failed || !layers?.length || !physical) return null;
    try { if (!prog) setup(); } catch (error) { failed = true; console.warn('Clouds unavailable:', error.message); return null; }
    if (gl.isContextLost()) return null;
    const list = cloudUniforms(layers, { physical, eye, origin, drift, cover });
    if (!list.length) return null;
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    const key = JSON.stringify([w, h, radius, rotation, list, physical.sun, eye, cover?.box, cover ? [...cover.values] : null]);
    if (key === lastKey) return canvas;
    lastKey = key;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.useProgram(prog);
    gl.uniform2f(u('size'), W, H); gl.uniform1f(u('radius'), radius); gl.uniform1f(u('scale'), w / W);
    gl.uniform3fv(u('right'), rotation.slice(0, 3)); gl.uniform3fv(u('up'), rotation.slice(3, 6)); gl.uniform3fv(u('forward'), rotation.slice(6, 9));
    setCloudUniforms(gl, prog, list, { sun: physical.sun, eye, pixelAngle: 1 / radius });
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  }
  return { draw, destroy: () => { gl?.getExtension('WEBGL_lose_context')?.loseContext(); gl = null; prog = null; } };
}

import {createAerialPerspective,AERIAL_GLSL} from './aerialperspective.js';
import { physicalSky, skyRadiance, displayRadiance, sourceTransmission, SCATTERING_GLSL, scatteringUniforms, RAYLEIGH } from './scattering.js';
import { terrainGpuMesh, terrainDrawGroups, TERRAIN_VERTEX_STRIDE } from './terrainlighting.js';
import { lightVector } from './terrainmesh.js';
import { WATER_TOLERANCE } from './terrainwater.js';
import { LAKE_PALETTE } from './terrainlakes.js';
import { ICE_ALTITUDES, ICE_DEPTHS } from './lakeice.js';
import { CLOUD_GLSL, cloudUniforms, setCloudUniforms, cloudShade } from './cloudlayer.js';
import { LAMP_VALUES, WALL_VALUES, ROOF_VALUES, ROOF_CODES, SOFFIT, lampsNear } from './nightlights.js';
import { fixtureShapes, SHAPE_POINTS, SHAPE_KINDS, MASTS_HUNG } from './lampfixtures.js';
import { murkOf, fogOf } from './precipitation.js';
import { STYLES } from './facades.js';
// Geometry only carries shape. Shading normals and Sun/Moon shadows are
// per-pixel lookups into per-ring textures derived from the height grids, so
// triangle edges and mesh simplification never show in the lighting.
// The colour and share of the streets at q in a ring's cover texture; 1
// asphalt, 2 paving, 3 gravel, 4 ballast, 5 pavement (streetGrids).
// The water flag of the scene's mask, without the wet streets there: these have
// no waves (B and A 0, where level water has a half).
const WATER_SHARE = `bool wetStreet(vec4 flag){return flag.b+flag.a<0.01;}
float waterShare(vec4 flag){return wetStreet(flag)?0.0:flag.r;}`;
// How much snow lies at P, as in the scene (snow: the line there): without the
// ground's slope and patches. Less on streets (cleared).
const SNOW_GLSL = `uniform vec4 snow;
float snowOn(vec3 P,float eye,float bend){
 return snow.w>0.0?smoothstep(snow.x-snow.y,snow.x+snow.y,eye+P.z+bend*dot(P.xy,P.xy)/(2.0*6371008.8)):0.0;
}`;
const STREET_GLSL = `const vec3 STREET[6]=vec3[6](vec3(0),vec3(0.105,0.105,0.11),vec3(0.165,0.158,0.15),vec3(0.33,0.29,0.22),vec3(0.17,0.15,0.135),vec3(0.15,0.149,0.147));
// How much of the last streetAt was sealed (1, 2, 5): rain stands on that as a film.
float sealed=0.0;
vec4 streetAt(highp usampler2D map,float E,vec2 q,float pixel){
 sealed=0.0;
 ivec2 size=textureSize(map,0);
 vec2 t=(q+E)/(2.0*E)*vec2(size)-0.5,f=fract(t);ivec2 i=ivec2(floor(t));vec4 sum=vec4(0);
 for(int k=0;k<4;k++){
  ivec2 o=ivec2(k&1,k>>1);uint c=texelFetch(map,clamp(i+o,ivec2(0),size-1),0).g;
  float w=(o.x==1?f.x:1.0-f.x)*(o.y==1?f.y:1.0-f.y)*float(c&31u)/31.0;
  sum+=vec4(STREET[min(c>>5,5u)],1)*w;
  if((c>>5)!=3u&&(c>>5)!=4u)sealed+=w;
 }
 float near=1.0-smoothstep(6.0,24.0,pixel*float(size.x)/(2.0*E));sealed*=near;
 return sum*near;
}`;
const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
uniform vec3 right,up,forward;
uniform vec2 size;
uniform float radius;
// Stereographic (screen offset radius·tan(θ/2)), or gnomonic like a camera
// (radius·tan(θ)/2, the same scale at the centre): straight lines straight.
uniform bool gnomonic;
// The drop below the eye's horizontal plane is baked into the mesh with the
// usual refraction coefficient 0.13 (factor 0.87); bend = 1 − k for the
// air's own coefficient (refraction.js): the sea horizon and distant ridges
// where the traced rays put them.
uniform float bend;
// The eye raised this far (m) above the one the mesh was built for: every
// position is relative to the eye, so the terrain moves down instead.
uniform float lift;
// The eye moved this far (m, east and north) from where the mesh was built:
// P stays relative to the eye, with the drop below its own horizontal plane
// (the frames' tilt, under 0.001° for 100 m, is neglected).
uniform vec2 shift;
out vec3 P;
void main(){
 P=position;
 P.xy-=shift;
 P.z-=lift;
 P.z+=(0.87*dot(position.xy+P.xy,shift)+(0.87-bend)*dot(P.xy,P.xy))/(2.0*6371008.8);
 float d=max(length(P),1.0),z=dot(P,forward),w=gnomonic?2.0*z:max(d+z,0.001);
 // The same stereographic projection and handedness as projectVector();
 // gnomonic: a perspective division, points behind the eye clipped.
 gl_Position=vec4(-2.0*radius*dot(P,right)/size.x,2.0*radius*dot(P,up)/size.y,(2.0*log2(1.0+d)/log2(1000001.0)-1.0)*w,w);
}`;
// Shared by the normal and shadow passes. Ring k's grid holds heights above
// the eye at texel centres; curvature (with the usual refraction factor 0.87)
// is added from the horizontal position, exactly as for the mesh vertices.
const RINGS = `
precision highp float;
precision highp int;
precision highp usampler2DArray;
const float EARTH=6371008.8;
uniform highp usampler2DArray heights;
uniform float ringExtent[5],ringScale[5],ringOffset[5],ringTexel[5];
uniform int ringSize[5];
uniform int rings;
// The eye's lift (see the vertex shader): set for the passes that compare
// heights with eye-relative positions (scene, water); 0 for the light and
// water-feature passes, whose results do not depend on the eye.
uniform float lift;
// Likewise its shift: horizontal positions q are relative to the eye, and
// q + shift is the place in the grids and in every map laid over them.
uniform vec2 shift;
float curvature(vec2 q){return 0.87*dot(q,q)/(2.0*EARTH);}
float texelSize(int k){return ringTexel[k];}
vec2 texelPosition(int k,ivec2 i){return (vec2(i)+0.5)*texelSize(k)-ringExtent[k];}
float rawHeight(int k,ivec2 i){
 i=clamp(i,ivec2(0),ivec2(ringSize[k]-1));
 uint h=texelFetch(heights,ivec3(i,k),0).r;
 return h==65535u?-1.0e6:float(h)*ringScale[k]+ringOffset[k]-lift;
}
float gridHeight(int k,vec2 q){
 vec2 t=(q+shift+ringExtent[k])/texelSize(k)-0.5,f=fract(t);ivec2 i=ivec2(floor(t));
 float a=rawHeight(k,i),b=rawHeight(k,i+ivec2(1,0)),c=rawHeight(k,i+ivec2(0,1)),d=rawHeight(k,i+ivec2(1,1));
 return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float heightAt(int k,vec2 q){return gridHeight(k,q)-curvature(q);}
// One texel read: for the sky-visibility pass, which is jittered and filtered.
float nearestHeightAt(int k,vec2 q){return rawHeight(k,ivec2(floor((q+shift+ringExtent[k])/texelSize(k))))-curvature(q);}`;
const screenVertex = `#version 300 es
out vec2 uv;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.0-1.0,0,1);}`;
// Central differences at grid resolution; mipmaps then filter them for
// distant, minified terrain.
const normalFragment = `#version 300 es
${RINGS}
uniform int ring;
out vec4 colour;
float surface(ivec2 i){return rawHeight(ring,i)-curvature(texelPosition(ring,i));}
void main(){
 ivec2 i=ivec2(gl_FragCoord.xy),n=ivec2(ringSize[ring]-1);
 ivec2 l=ivec2(max(i.x-1,0),i.y),r=ivec2(min(i.x+1,n.x),i.y),d=ivec2(i.x,max(i.y-1,0)),u=ivec2(i.x,min(i.y+1,n.y));
 float hl=surface(l),hr=surface(r),hd=surface(d),hu=surface(u),s=texelSize(ring);
 if(min(min(hl,hr),min(hd,hu))<-1.0e5){colour=vec4(0.5,0.5,0,1);return;}
 vec3 normal=normalize(vec3(-(hr-hl)/(float(r.x-l.x)*s),-(hu-hd)/(float(u.y-d.y)*s),1.0));
 colour=vec4(normal.xy*0.5+0.5,0,1);
}`;
// Heightfield horizon toward the light for every texel, marching through the
// finest ring that contains each sample. Each texel stores its margin below the light: the
// light's slope minus the steepest occluder slope toward it (negative in
// shadow). The margin varies continuously across the grid, so interpolating
// it puts the shadow edge where it falls inside each cell; interpolated
// visibility (nearly 0 or 1 per texel) showed every texel as a rounded
// square. Visibility, the uncovered fraction of the light's disc, is then
// computed per pixel (shadowVisibility): a physical penumbra.
const SHADOW_CODEC = `
const float SHADOW_SLOPE=2.0;
vec4 shadowEncode(float margin){float n=floor(clamp(margin/(2.0*SHADOW_SLOPE)+0.5,0.0,1.0)*65535.0+0.5),hi=floor(n/256.0);return vec4(hi,n-hi*256.0,0,255)/255.0;}
// The two bytes recombine linearly, so filtered texels decode exactly. spread
// is half the light disc's extent in slope.
float shadowVisibility(vec4 c,float spread){
 float margin=((c.r*65280.0+c.g*255.0)/65535.0-0.5)*2.0*SHADOW_SLOPE,x=clamp(margin/spread,-1.0,1.0);
 return (3.14159265-acos(x)+x*sqrt(1.0-x*x))/3.14159265;
}`;
const shadowFragment = `#version 300 es
${RINGS}
${SHADOW_CODEC}
uniform int ring,size;
uniform vec3 light;
uniform float sourceRadius,maxHeight,innerSkip,stepGrowth;
out vec4 colour;
void main(){
 float E=ringExtent[ring],horizontal=length(light.xy),alt=atan(light.z,horizontal);
 vec2 q0=gl_FragCoord.xy/float(size)*2.0*E-E;
 vec4 lit=shadowEncode(SHADOW_SLOPE);
 if(max(abs(q0.x),abs(q0.y))<innerSkip||horizontal<1e-5){colour=lit;return;}
 int k0=rings-1;
 for(int k=0;k<5;k++)if(k<rings&&max(abs(q0.x),abs(q0.y))<ringExtent[k]){k0=k;break;}
 float z0=heightAt(k0,q0);
 if(z0<-1.0e5){colour=lit;return;}
 vec2 dir=light.xy/horizontal;
 float tanAlt=light.z/horizontal,tanTop=tan(alt+sourceRadius),tanBottom=tan(alt-sourceRadius);
 // Samples sit on a world-aligned lattice along the light direction, with
 // power-of-two spacing growing with distance. Neighbouring receivers on the
 // same light line then test identical occluder points: a sharp crest is never
 // hit by one texel and missed by the next, which showed as striped shadows.
 float minStep=texelSize(k0),s0=dot(q0,dir),t=0.0,best=-1.0e9,limit=ringExtent[rings-1];
 // The smallest power-of-two multiple of the finest texel covering minStep;
 // it doubles as the distance grows (cheaper than exp2/log2 every step).
 float step=texelSize(0);
 for(int i=0;i<32&&step<minStep*(1.0-1e-4);i++)step*=2.0; // bounded: a GPU must never spin
 for(int s=0;s<640;s++){
  if(t*stepGrowth>step*(1.0+1e-4))step*=2.0;
  t=(floor((s0+t)/step+1e-4)+1.0)*step-s0;
  if(t<minStep*0.5)t+=step;
  vec2 q=q0+dir*t;float m=max(abs(q.x),abs(q.y));
  // Beyond the data, or the ray has climbed above every possible occluder.
  if(m>=limit||z0+t*tanBottom>maxHeight)break;
  // The finest ring holding the sample, read bilinearly, even when the step
  // spans several of its texels. Nearest texels of the coarser rings (15–60 m)
  // made occluders blocks: the horizon slope jumped between neighbouring
  // receivers, a sawtooth edge tens of metres deep at low Sun. Bilinear reads
  // of a coarse ring still bend a smooth crest at its texel period.
  int k=0;
  for(;k<rings-1;k++)if(m<ringExtent[k])break;
  best=max(best,(heightAt(k,q)-z0)/t);
  // Fully hidden, with two texels to spare in height so that interpolation
  // toward a lit neighbour still places the edge well.
  if(best>=tanTop+2.0*minStep/t)break;
 }
 colour=shadowEncode(tanAlt-best);
}`;
// Between the shadows of two directions of the light: the margins mixed, so
// that the edges move (mixed visibility would fade from one to the other).
const shadowMixFragment = `#version 300 es
precision highp float;
precision highp int;
${SHADOW_CODEC}
uniform highp sampler2D from,to;
uniform float part;
out vec4 colour;
float marginOf(sampler2D map){vec2 c=texelFetch(map,ivec2(gl_FragCoord.xy),0).rg;return ((c.r*65280.0+c.g*255.0)/65535.0-0.5)*2.0*SHADOW_SLOPE;}
void main(){colour=shadowEncode(mix(marginOf(from),marginOf(to),part));}`;
const ceilingMixFragment = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2DArray from,to;
uniform float part;
uniform int ring;
out vec4 colour;
void main(){ivec3 i=ivec3(gl_FragCoord.xy,ring);colour=vec4(mix(texelFetch(from,i,0).rg,texelFetch(to,i,0).rg,part),0,1);}`;
// Shadow ceiling for the air, in the same job and from the same heights as
// the surface shadows: above each texel, the height of the light ray that
// grazes the highest occluder toward the light (the ground where lit), and
// that occluder's distance (km) for the penumbra. Air below it is shaded.
// Unlike surface visibility, the march cannot stop at the first full
// occluder; it stops once no farther terrain can raise the ceiling.
const ceilingFragment = `#version 300 es
${RINGS}
uniform int ring,size;
uniform vec3 light;
uniform float maxHeight,innerSkip,stepGrowth;
out vec4 colour;
void main(){
 float E=ringExtent[ring],horizontal=length(light.xy);
 vec2 q0=gl_FragCoord.xy/float(size)*2.0*E-E;
 if(max(abs(q0.x),abs(q0.y))<innerSkip||horizontal<1e-5){colour=vec4(-1.0e4,0,0,1);return;}
 int k0=rings-1;
 for(int k=0;k<5;k++)if(k<rings&&max(abs(q0.x),abs(q0.y))<ringExtent[k]){k0=k;break;}
 float z0=heightAt(k0,q0);
 if(z0<-1.0e5){colour=vec4(-1.0e4,0,0,1);return;}
 vec2 dir=light.xy/horizontal;
 float tanAlt=light.z/horizontal,minStep=texelSize(k0),s0=dot(q0,dir),t=0.0,top=z0,at=0.0,limit=ringExtent[rings-1];
 float step=texelSize(0);
 for(int i=0;i<32&&step<minStep*(1.0-1e-4);i++)step*=2.0; // bounded: a GPU must never spin
 for(int s=0;s<640;s++){
  if(t*stepGrowth>step*(1.0+1e-4))step*=2.0;
  t=(floor((s0+t)/step+1e-4)+1.0)*step-s0;
  if(t<minStep*0.5)t+=step;
  vec2 q=q0+dir*t;float m=max(abs(q.x),abs(q.y));
  if(m>=limit||maxHeight-t*tanAlt<=top)break;
  int k=0;
  for(;k<rings-1;k++)if(m<ringExtent[k]&&texelSize(k)*2.0>=step)break;
  float c=heightAt(k,q)-t*tanAlt;
  if(c>top){top=c;at=t;}
 }
 colour=vec4(top,at/1000.0,0,1);
}`;
// Sky visibility, once per surface: the horizon in 8 directions (jittered per
// texel, then smoothed by filtering) out to 20 km; each sees cos² of its
// horizon elevation, the share of a horizontal surface's sky irradiance.
const skyFragment = `#version 300 es
${RINGS}
uniform int ring,size;
out vec4 colour;
void main(){
 float E=ringExtent[ring];
 vec2 q0=gl_FragCoord.xy/float(size)*2.0*E-E;
 int k0=rings-1;
 for(int k=0;k<5;k++)if(k<rings&&max(abs(q0.x),abs(q0.y))<ringExtent[k]){k0=k;break;}
 float z0=heightAt(k0,q0);
 if(z0<-1.0e5){colour=vec4(1);return;}
 float jitter=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453),limit=ringExtent[rings-1],seen=0.0;
 for(int a=0;a<8;a++){
  float angle=(float(a)+jitter)*0.785398;
  vec2 dir=vec2(sin(angle),cos(angle));
  float t=texelSize(k0),best=0.0;
  for(int s=0;s<80;s++){
   vec2 q=q0+dir*t;float m=max(abs(q.x),abs(q.y));
   if(m>=limit||t>20000.0)break;
   int k=0;
   for(;k<rings-1;k++)if(m<ringExtent[k]&&texelSize(k)*4.0>=t*0.12)break;
   best=max(best,(nearestHeightAt(k,q)-z0)/t);
   t*=1.12;
  }
  seen+=1.0/(1.0+best*best);
 }
 colour=vec4(seen/8.0);
}`;
// How far the wind has blown over open water (fetch) to each water texel of
// a ring: a march upwind to the shore, cut in the shelter of the ground just
// beyond it. The wind comes down again gradually, between about 7 and 30
// times that ground's height from the shore, and its direction wavers: the
// mean over a fan of five directions. Written to the sky map's G
// channel (ring texels): 1 − log2(1 + X/10 m)/12 on water, 1 (no fetch) on
// land, so filtering near a shore errs toward sheltered; a ring without
// water levels gives 0 (open water). Redone when the wind turns.
const WATER_AT = `
uniform float waterTolerance;
uniform highp sampler2D level0,level1,level2,level3,level4;
uniform bool hasLevel[5],osm[5];
vec4 levelAt(int k,vec2 q,bool nearest){
 vec2 uv=(q+ringExtent[k])/(2.0*ringExtent[k]);
 if(!nearest)return k==0?texture(level0,uv):k==1?texture(level1,uv):k==2?texture(level2,uv):k==3?texture(level3,uv):texture(level4,uv);
 ivec2 s=k==0?textureSize(level0,0):k==1?textureSize(level1,0):k==2?textureSize(level2,0):k==3?textureSize(level3,0):textureSize(level4,0);
 ivec2 i=clamp(ivec2(uv*vec2(s)),ivec2(0),s-1);
 return k==0?texelFetch(level0,i,0):k==1?texelFetch(level1,i,0):k==2?texelFetch(level2,i,0):k==3?texelFetch(level3,i,0):texelFetch(level4,i,0);
}
// Water at q in ring k, as the scene draws it (OSM outlines, else the DEM
// at a lake's level).
bool waterAt(int k,vec2 q){
 if(!hasLevel[k])return false;
 if(osm[k])return levelAt(k,q,false).r>0.5;
 vec4 lv=levelAt(k,q,true);
 float code=floor(lv.g*255.0+0.5)*65536.0+floor(lv.b*255.0+0.5)*256.0+floor(lv.a*255.0+0.5);
 return code>0.5&&abs(gridHeight(k,q)-((code-1.0)/16777214.0*20000.0-10000.0-lift))<waterTolerance;
}
int ringOf(vec2 q){float m=max(abs(q.x),abs(q.y));for(int k=0;k<5;k++)if(k<rings&&m<ringExtent[k])return k;return -1;}`;
const fetchFragment = `#version 300 es
${RINGS}
uniform int ring,size;
uniform vec2 windTo;
${WATER_AT}
out vec4 colour;
float openness(vec2 q0,float z0,vec2 windTo){
 float t=0.5*texelSize(ring),X=-1.0;
 for(int n=0;n<80;n++){
  vec2 q=q0-windTo*t;int k=ringOf(q);
  if(k<0||!waterAt(k,q)){X=t;break;}
  t+=max(0.12*t,0.5*texelSize(k));
 }
 if(X<0.0)X=t;
 // The highest ground within 1.5 km upwind of the shore.
 float H=0.0;
 for(int n=1;n<=12;n++){
  vec2 q=q0-windTo*(X+125.0*float(n));int k=ringOf(q);
  if(k<0)break;
  float h=gridHeight(k,q);if(h>-1.0e5)H=max(H,h-z0);
 }
 // The waves grow over some tens of metres (waterWaves): the fetch that
 // gives them the share of the wind felt here (their energy: its square).
 float felt=smoothstep(log(7.0),log(30.0),log(max(X,1.0)/max(H,0.01)));felt*=felt;
 float lee=1.0-felt,most=-60.0*log(max(lee,1e-9));
 X*=most/(most+lee*X+1e-6);
 return clamp(log2(1.0+X/10.0)/12.0,0.0,1.0);
}
void main(){
 if(!hasLevel[ring]){colour=vec4(0);return;}
 float E=ringExtent[ring];
 vec2 q0=gl_FragCoord.xy/float(size)*2.0*E-E;
 if(!waterAt(ring,q0)){colour=vec4(0,1,0,0);return;}
 float z0=gridHeight(ring,q0),open=0.0;
 for(int i=-2;i<=2;i++){
  float a=0.17*float(i),c=cos(a),s=sin(a);
  open+=(3.0-abs(float(i)))/9.0*openness(q0,z0,vec2(c*windTo.x-s*windTo.y,s*windTo.x+c*windTo.y));
 }
 colour=vec4(0,1.0-open,0,0);
}`;
// How open water is to the swell (the sky maps' layer 1 R, ring texels;
// redone when the swell turns): five rays fanned ±40° toward where it comes
// from (refraction and diffraction bring in waves from around it), each
// open in proportion to how far it runs over water, X/(X + 3 km); past the
// rings, or 40 km, fully open. Land and rings without levels: 0.
const swellFragment = `#version 300 es
${RINGS}
uniform int ring,size;
uniform vec2 swellFrom;
${WATER_AT}
out vec4 colour;
void main(){
 if(!hasLevel[ring]){colour=vec4(0);return;}
 float E=ringExtent[ring];
 vec2 q0=gl_FragCoord.xy/float(size)*2.0*E-E;
 if(!waterAt(ring,q0)){colour=vec4(0);return;}
 float open=0.0,total=0.0;
 for(int a=-2;a<=2;a++){
  float turn=0.35*float(a),w=cos(turn)*cos(turn);
  vec2 d=vec2(cos(turn)*swellFrom.x-sin(turn)*swellFrom.y,sin(turn)*swellFrom.x+cos(turn)*swellFrom.y);
  float t=0.5*texelSize(ring),X=-1.0;
  for(int n=0;n<90&&t<40000.0;n++){
   vec2 q=q0+d*t;int k=ringOf(q);
   if(k<0)break;
   if(!waterAt(k,q)){X=t;break;}
   t+=max(0.12*t,0.5*texelSize(k));
  }
  open+=w*(X<0.0?1.0:X/(X+3000.0));total+=w;
 }
 colour=vec4(open/total,0,0,0);
}`;
// What colours water (the sky map's B and A channels, ring texels, made
// once per terrain): B its depth, estimated from the distance to the shore
// and the slope of the land beyond it (a beach shelves gently, a cliff
// plunges; at least 10 %: shelves end in a drop-off), as 1 − log2(1 + 4·depth/m)/10 (0: deep, also where unknown);
// A the lake's Sentinel-2 colour (its palette slot, terrainlakes.js) or,
// without one, how glacial it is: WorldCover snow and ice within 6 km and
// 150 m above the water, whose meltwater carries rock flour (milky
// turquoise), as 255 − 191·glacial (bytes; 255 also where unknown).
// Layer 1 (surf, waterSurf): B the signed distance to the shore (SHORE_CODE:
// negative on land, so filtering finds the shoreline between texels), A
// the nearshore slope (SLOPE_CODE: the land's beyond the nearest shore, 1 %
// to 80 %: a beach shelves gently, a cliff plunges). R: swellFragment.
const SURF_CODES = `
// Shore distance (m) ↔ code: linear over −32…508 m, so filtering is exact.
float shoreCode(float d){return clamp((d+32.0)/540.0,0.0,1.0);}
float shoreDistance(float c){return c*540.0-32.0;}
// Nearshore slope ↔ code: logarithmic over 0.01…1.
float slopeCode(float b){return clamp(log2(b/0.01)/6.643856,0.0,1.0);}
float nearshoreSlope(float c){return 0.01*exp2(c*6.643856);}`;
const featuresFragment = `#version 300 es
${RINGS}
precision highp usampler2D;
uniform int ring,size;
${WATER_AT}
uniform highp usampler2D cover0,cover1,cover2,cover3,cover4,lakes0,lakes1,lakes2,lakes3,lakes4;
uniform bool hasCover[5],hasLakes[5];
// The lake's palette slot at q in ring k (0: none).
uint lakeAt(int k,vec2 q){
 if(!hasLakes[k])return 0u;
 vec2 uv=(q+ringExtent[k])/(2.0*ringExtent[k]);
 ivec2 s=k==0?textureSize(lakes0,0):k==1?textureSize(lakes1,0):k==2?textureSize(lakes2,0):k==3?textureSize(lakes3,0):textureSize(lakes4,0);
 ivec2 i=clamp(ivec2(uv*vec2(s)),ivec2(0),s-1);
 return k==0?texelFetch(lakes0,i,0).r:k==1?texelFetch(lakes1,i,0).r:k==2?texelFetch(lakes2,i,0).r:k==3?texelFetch(lakes3,i,0).r:texelFetch(lakes4,i,0).r;
}
layout(location=0) out vec4 colour;
layout(location=1) out vec4 surf;
${SURF_CODES}
bool iceAt(int k,vec2 q){
 if(!hasCover[k])return false;
 vec2 uv=(q+ringExtent[k])/(2.0*ringExtent[k]);
 ivec2 s=k==0?textureSize(cover0,0):k==1?textureSize(cover1,0):k==2?textureSize(cover2,0):k==3?textureSize(cover3,0):textureSize(cover4,0);
 ivec2 i=clamp(ivec2(uv*vec2(s)),ivec2(0),s-1);
 uint c=k==0?texelFetch(cover0,i,0).r:k==1?texelFetch(cover1,i,0).r:k==2?texelFetch(cover2,i,0).r:k==3?texelFetch(cover3,i,0).r:texelFetch(cover4,i,0).r;
 return (c&127u)==7u;
}
void main(){
 float E=ringExtent[ring];
 vec2 q0=gl_FragCoord.xy/float(size)*2.0*E-E;
 if(!hasLevel[ring]){colour=vec4(0,0,0,1);surf=vec4(0,0,1,0);return;}
 if(!waterAt(ring,q0)){
  // Land: how far the water is (up to 1½ texels), for the shoreline.
  float step=E/float(size),best=-32.0;
  for(int a=0;a<8;a++){
   float ang=0.7853981634*float(a);vec2 d=vec2(cos(ang),sin(ang));
   for(int n=1;n<=3;n++){float t=0.5*step*float(n);if(-t<=best)break;vec2 q=q0+d*t;int k=ringOf(q);if(k>=0&&waterAt(k,q)){best=-t;break;}}
  }
  colour=vec4(0,0,1,1);surf=vec4(0,0,shoreCode(best),0);return;
 }
 float z0=gridHeight(ring,q0),depth=150.0,shore=1.0e9,beach=0.05;
 uint slot=lakeAt(ring,q0);
 // Shore in 16 directions (up to 600 m): the depth it implies, and the
 // nearest (its distance refined between the last steps).
 for(int a=0;a<16;a++){
  float ang=6.283185307*(float(a)+0.5)/16.0;vec2 d=vec2(cos(ang),sin(ang));
  float t=0.5*texelSize(ring),last=0.0;
  for(int n=0;n<40&&t<600.0;n++){
   vec2 q=q0+d*t;int k=ringOf(q);
   if(k<0)break;
   if(!waterAt(k,q)){
    float lo=last,hi=t;
    for(int b=0;b<4;b++){float m=0.5*(lo+hi);int km=ringOf(q0+d*m);if(km>=0&&waterAt(km,q0+d*m))lo=m;else hi=m;}
    float rise=(gridHeight(k,q0+d*(hi+40.0))-z0)/40.0;
    depth=min(depth,hi*clamp(rise,0.1,0.8));
    if(hi<shore){shore=hi;beach=clamp(rise,0.01,0.8);}
    break;
   }
   last=t;t+=max(0.15*t,0.5*texelSize(k));
  }
 }
 // Glacier ice above the water nearby (40 points out to 6 km).
 float ice=0.0;
 for(int n=0;n<40;n++){
  float r=6000.0*sqrt((float(n)+0.5)/40.0),ang=2.39996323*float(n);
  vec2 q=q0+r*vec2(cos(ang),sin(ang));int k=ringOf(q);
  if(k>=0&&iceAt(k,q)&&gridHeight(k,q)>z0+150.0)ice+=1.0;
 }
 // A: the lake's palette slot (byte < LAKE_PALETTE), else 255 − 191·glacial.
 float a=slot>0u?float(slot):255.0-191.0*clamp(ice/4.0,0.0,1.0);
 colour=vec4(0,0,1.0-clamp(log2(1.0+4.0*depth)/10.0,0.0,1.0),a/255.0);
 surf=vec4(0,0,shoreCode(shore),slopeCode(beach));
}`;
// Water's mirror, shared by the scene (its Fresnel weight for the body
// colour) and the water pass (what it mirrors). Waves tilt facets by δ in
// the plane of incidence (Gaussian, s per axis); seen at elevation g a facet
// shows in proportion to sin(g+δ) and mirrors the direction g+2δ above the
// horizontal. Facets whose mirrored ray would go under the surface (g+2δ<0)
// are left out: shadowed and hidden by the waves in front. WATER_RAYS tilts
// span the range left, so the weights change smoothly with g.
// Resolved waves: wind waves and swell components (waveSet).
export const WIND_WAVES = 33, SWELL_WAVES = 3;
// The slopes of the film on a wet street, for asphalt's grain.
const WET_SLOPE = .09;
const WATER_OPTICS = `
#define WATER_RAYS 8
// The water flag's G channel carries the scene's mean square slope to the
// water pass: sqrt(m²/WATER_M2_MAX).
const float WATER_M2_MAX=0.15;
// B, A: the resolved waves' slopes (east, north) over ±WAVE_SLOPE_RANGE.
const float WAVE_SLOPE_RANGE=0.6;
float fresnelWater(float c){return 0.02+0.98*pow(1.0-clamp(c,0.0,1.0),5.0);}
void waterFacet(int i,float g,float s,out float delta,out float weight){
 s=max(s,1e-4);
 float lo=max(-0.5*g,-3.0*s),hi=3.0*s;
 delta=lo+(float(i)+0.5)/float(WATER_RAYS)*(hi-lo);
 weight=exp(-0.5*delta*delta/(s*s))*max(sin(g+delta),0.0);
}
float waterMirrorFresnel(float g,float s){
 float f=0.0,w=0.0,delta,weight;
 for(int i=0;i<WATER_RAYS;i++){waterFacet(i,g,s,delta,weight);f+=weight*fresnelWater(sin(g+delta));w+=weight;}
 return w>0.0?f/w:fresnelWater(sin(g));
}`;
const fragment = `#version 300 es
${RINGS}
in vec3 P;
uniform vec3 light, forward, right, up;
uniform vec2 size;
uniform float radius;
uniform highp sampler2D normalMap,nextNormalMap,shadowMap,nextShadowMap,levelMap;
// Sky maps (layer 0: sky view, fetch, depth, colour; 1: surf, featuresFragment).
uniform highp sampler2DArray skyMap,nextSkyMap;
uniform float extent,nextExtent,waterTolerance;
uniform int ringIndex;
uniform float sunAlt, moonFlux, exposure, nearField, farField, solarFlux;
uniform bool shadows, paper, moonSource, waterColor, atmosphere, volumeShadows;
uniform highp sampler2DArray ceilingMap;
${SHADOW_CODEC}
uniform float shadowSpread;
uniform float ceilingTop, ceilingRadius, ceilingSlope;
// The app's sky model (skyraster.js), for haze that meets the visible sky.
uniform vec3 skyZenith, skyHorizon, skyIrradiance;
uniform float eyeElevation,bend;
#define ATM_STEPS 12
${SCATTERING_GLSL}
${AERIAL_GLSL}
// The shadow ceiling of the finest ring containing p: air below it is in
// terrain shadow, with a penumbra as wide as the light's disc seen from the
// occluder.
float aerialVisibility(vec3 p,float spread){
 if(!volumeShadows||p.z>ceilingTop+spread)return 1.0;
 vec2 g=p.xy+shift;
 for(int k=0;k<5;k++){
  if(k>=rings)break;
  float E=ringExtent[k];if(max(abs(g.x),abs(g.y))>=E)continue;
  vec2 c=texture(ceilingMap,vec3((g+E)/(2.0*E),float(k))).rg;
  // No occluder toward the light: the ceiling is the lit ground itself.
  if(c.g*1000.0<1.0)return 1.0;
  // Penumbra, or the height change between ray and ceiling (which descends
  // along the light) over the sample's stretch, whichever is wider.
  float w=max(max(3.0,c.g*1000.0*ceilingRadius),0.5*spread*(abs(p.z)/max(length(p),1.0)+ceilingSlope));
  return smoothstep(-w,w,p.z+lift+curvature(p.xy)-curvature(g)-c.r);
 }
 return 1.0;
}
// Land cover (compact WorldCover class indices) and the noise anchor.
precision highp usampler2D;
uniform highp usampler2D coverMap,nextCoverMap;
uniform bool hasCover,nextHasCover,osmWater;
uniform vec2 noiseOrigin;
// Seasonal snow (weather.js snowLineFrom): x line (m), y half-width of the
// transition (m), z rise of the line on south faces (m); w > 0 enables it.
uniform vec4 snow;
// Clouds overhead (cloudlayer.js cloudLight): x scales direct light, y the
// sky's diffuse light, relative to the clear sky.
uniform vec2 cloudLight;
// colour: display value, linear (the frame is sRGB-encoded storage, so the
// water pass can blend onto it); waterFlag: R 1 where the water pass adds
// what the water mirrors, G its roughness (WATER_M2_MAX).
layout(location=0) out vec4 colour;
layout(location=1) out vec4 waterFlag;
// Surface albedo per class: unknown, tree cover, shrubland, grassland,
// cropland, built-up, bare/sparse, snow and ice, water, wetland, mangroves,
// moss and lichen. LUSH marks vegetation (cliffs within it are rock, and its
// hue varies).
const vec3 COVER[12]=vec3[12](vec3(0.2),vec3(0.075,0.105,0.06),vec3(0.15,0.16,0.10),vec3(0.17,0.21,0.10),vec3(0.21,0.21,0.13),vec3(0.25,0.23,0.21),vec3(0.42),vec3(0.80,0.82,0.86),vec3(0.06,0.09,0.11),vec3(0.12,0.15,0.10),vec3(0.07,0.10,0.06),vec3(0.20,0.21,0.15));
const float LUSH[12]=float[12](0.0,1.0,1.0,1.0,0.6,0.0,0.0,0.0,0.0,1.0,1.0,0.6);
// Neutral, light limestone grey (photos of the Garda cliffs): the warm cast
// of sunlit rock comes from the light, not the surface.
const vec3 ROCK=vec3(0.46);
vec3 slopeAlbedo(vec3 n){return mix(vec3(0.18,0.21,0.16),ROCK,1.0-smoothstep(0.15,0.65,n.z));}
// Between the houses close by a town's ground is its own dark grey, not the
// colour that its roofs and streets have together from afar (townGround: 1).
float townGround=0.0;
vec4 material(uint c,vec3 n){
 c&=127u;
 if(c==5u)return vec4(mix(COVER[c],vec3(0.13,0.129,0.127),townGround),LUSH[c]*(1.0-townGround));
 if(c==0u)return vec4(slopeAlbedo(n),0.5);
 return vec4(mix(COVER[c],ROCK,LUSH[c]*(1.0-smoothstep(0.3,0.6,n.z))),LUSH[c]);
}
// A geological colour (setDrape) rides in the cover texture: class byte
// | 128, then its sRGB colour in G, B, A. → colour and weight (0 or 1).
vec4 drapeOf(uvec4 t){return (t.r&128u)!=0u?vec4(vec3(t.gba)/255.0,1.0):vec4(0);}
// Blend the four nearest classes' materials (bilinear in colour), so 10 m
// class edges are soft rather than blocky. Returns albedo and vegetation;
// drape: the geological colour, premultiplied by its weight, blended alike.
// block: texels of the map to one of the cover's (with streets, below).
vec4 coverAt(highp usampler2D map,int block,float E,vec2 q,vec3 n,out vec4 drape){
 ivec2 size=textureSize(map,0)/block,m=size-1;
 vec2 t=(q+E)/(2.0*E)*vec2(size)-0.5,f=fract(t);ivec2 i=ivec2(floor(t));
 uvec4 ta=texelFetch(map,clamp(i,ivec2(0),m)*block,0),tb=texelFetch(map,clamp(i+ivec2(1,0),ivec2(0),m)*block,0);
 uvec4 tc=texelFetch(map,clamp(i+ivec2(0,1),ivec2(0),m)*block,0),td=texelFetch(map,clamp(i+ivec2(1,1),ivec2(0),m)*block,0);
 vec4 a=material(ta.r,n),b=material(tb.r,n),c=material(tc.r,n),d=material(td.r,n);
 drape=mix(mix(drapeOf(ta),drapeOf(tb),f.x),mix(drapeOf(tc),drapeOf(td),f.x),f.y);
 return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
// Streets (setStreets) ride there too, in G: material << 5 | share of the
// texel. → albedo, share; they fade where a pixel spans many texels.
uniform ivec2 streetBlock;   // this ring's block and the next's; 0: none
uniform float streetShare;   // 0: not shown now
uniform float streetWet;     // 0 dry to 1 (streetWetness)
${STREET_GLSL}
// Geological map colours as ground albedo: their sRGB made linear and
// scaled, so the palest (~0.9) stays below fresh snow and shading reads.
const float DRAPE_ALBEDO=0.6;
// Ground-anchored variation from a fixed random texture (R: brightness,
// G: hue) at 15, 80 and 400 m. Mipmaps average it out where a scale is
// smaller than a pixel, so distant ground never shimmers.
uniform sampler2D noiseMap;
vec2 groundNoise(vec2 w){
 vec2 total=vec2(0);
 for(int k=0;k<3;k++){
  float scale=k==0?15.0:k==1?80.0:400.0,weight=k==0?0.45:k==1?0.35:0.2;
  vec2 c=w/(scale*256.0)+float(k)*0.37;
  total+=weight*(textureGrad(noiseMap,fract(c),dFdx(c),dFdy(c)).rg*2.0-1.0);
 }
 return total;
}
// Wave roughness: mean square slope of the water at P (height: m above sea
// level; shelter: the fetch map, 0 open). Cox & Munk's clean surface,
// 0.003 + 0.00512 U, for the sea (never glassy: swell); lakes keep only a
// residual 0.0003 below ~2.5 m/s, as capillary waves fade. The wind U varies
// in gusts (ground-anchored noise stretched along the wind; amplitude from
// the forecast's gusts) and its waves grow with the fetch over ~30 + 15 U m
// (glassy lee of an upwind shore or cliff).
uniform float waterWind,waterGust;
uniform vec2 windTo;
uniform bool windKnown;
// Light scattered back out of the water (as an albedo below the surface):
// deep water's own and, where shallow, the bottom's, dimmed by the water
// both ways (attenuation K per m, per channel: red is absorbed first).
// Deep water: the lake's Sentinel-2 colour (lakePalette, slot from the sky
// map's A byte; brighter water is more turbid, hiding its bottom sooner),
// else modelled: sea (clear blue, as measured off Liguria), lakes
// (blue-green, as Garda), glacial (milky turquoise).
uniform vec3 lakePalette[${LAKE_PALETTE}];
void waterDeep(float height,float slotByte,out vec3 deep,out vec3 K){
 int i=int(slotByte*255.0+0.5);
 bool sea=abs(height)<2.0;
 if(i>0&&i<${LAKE_PALETTE}&&lakePalette[i].r>=0.0){
  deep=lakePalette[i];
  K=sea?vec3(0.35,0.06,0.035):mix(vec3(0.5,0.18,0.15),vec3(1.2,0.9,0.9),clamp((deep.g-0.03)/0.1,0.0,1.0));
  return;
 }
 float glacial=i>=64?float(255-i)/191.0:0.0;
 deep=sea?vec3(0.004,0.012,0.028):mix(vec3(0.008,0.028,0.033),vec3(0.028,0.12,0.13),glacial);
 K=sea?vec3(0.35,0.06,0.035):mix(vec3(0.5,0.18,0.15),vec3(1.2,0.9,0.9),glacial);
}
// depthCode: the sky map's B (filtered); slots: its A bytes in this ring
// and the next (nearest), mixed by edge.
vec3 waterBody(float height,float depthCode,vec2 slots,float edge){
 float depth=(exp2((1.0-depthCode)*10.0)-1.0)/4.0;
 vec3 deep,K,deep2,K2;
 waterDeep(height,slots.x,deep,K);
 if(edge>0.0){waterDeep(height,slots.y,deep2,K2);deep=mix(deep,deep2,edge);K=mix(K,K2,edge);}
 return mix(deep,vec3(0.20,0.19,0.15),exp(-2.0*K*depth));
}
// Lake ice thickness (cm) by altitude (ICE_ALTITUDES) and depth
// (ICE_DEPTHS): lakeice.js lakeIceTable, packed in vec4s.
uniform vec4 iceTable[${ICE_ALTITUDES.count * ICE_DEPTHS.length / 4}];
uniform bool hasIce;
const float ICE_DEPTH[${ICE_DEPTHS.length}]=float[${ICE_DEPTHS.length}](${ICE_DEPTHS.map(d => d.toFixed(1)).join(',')});
float iceCell(int a,int d){int i=a*${ICE_DEPTHS.length}+d;vec4 v=iceTable[i/4];int c=i-(i/4)*4;return c==0?v.x:c==1?v.y:c==2?v.z:v.w;}
float iceAt(float height,float depth){
 float fa=clamp((height-${ICE_ALTITUDES.start.toFixed(1)})/${ICE_ALTITUDES.step.toFixed(1)},0.0,${(ICE_ALTITUDES.count - 1).toFixed(1)});
 int a=min(int(fa),${ICE_ALTITUDES.count - 2});float ta=fa-float(a);
 int d=0;for(int k=1;k<${ICE_DEPTHS.length - 1};k++)if(depth>=ICE_DEPTH[k])d=k;
 float td=clamp((depth-ICE_DEPTH[d])/(ICE_DEPTH[d+1]-ICE_DEPTH[d]),0.0,1.0);
 return mix(mix(iceCell(a,d),iceCell(a,d+1),td),mix(iceCell(a+1,d),iceCell(a+1,d+1),td),ta);
}
// Waves at P (xy; Px, Py: the pixel's footprint on the ground, from screen
// derivatives taken in uniform control flow). The wind's slope variance
// (Cox & Munk, grown with fetch) is spread over wavelengths from capillary
// (1 cm) to the peak λp, equally per octave (the Pierson–Moskowitz slope
// spectrum), cut above λp; λp from the fetch (JONSWAP: ωp = 22 g/U ·
// (gX/U²)^−0.33, at least the fully developed 0.877 g/U), or for the sea the
// forecast's wind-wave period. Waves several pixels long are resolved
// (their summed slope tilts the surface); the rest, and the sea's residual,
// stay in the facet distribution (m2: unresolved mean square slope), so the
// total is kept. The sea adds its swell. Whitecaps (Monahan: 3.84e-6 U^3.41
// of the surface, grown with fetch) in patches near, as a fraction far.
uniform vec4 waveSet[${WIND_WAVES}],swellSet[${SWELL_WAVES}];
uniform vec3 swellAmp;
uniform float seaPeak;   // the sea's wind-wave wavelength (m; 0: from fetch)
uniform bool seaKnown;   // the marine forecast gives the sea's swell
vec2 waterWaves(vec2 xy,vec2 Px,vec2 Py,float height,float shelter,out float m2,out float foam,out float speed,out float fetch){
 vec2 w=xy+noiseOrigin;
 vec2 a=windKnown?vec2(dot(w,windTo)/2.5,dot(w,vec2(-windTo.y,windTo.x))):w;
 float g=0.0;
 for(int k=0;k<2;k++){
  float scale=k==0?220.0:700.0;vec2 c=a/(scale*256.0)+0.53*float(k+1);
  g+=(k==0?0.55:0.45)*(textureGrad(noiseMap,fract(c),dFdx(c),dFdy(c)).b*2.0-1.0);
 }
 float U=waterWind*max(0.0,1.0+1.6*waterGust*g);
 float X=windKnown?10.0*(exp2(12.0*(1.0-shelter))-1.0):1e9;
 // Where the wind comes down again behind a shore it does so in gusts: it
 // ruffles patches, long along the wind, and leaves the water between them
 // smooth. Together they cover the share of it felt there; a pixel wider
 // than they are shows that share.
 float share=1.0-exp(-X/60.0),touched=share;
 if(windKnown&&share<0.999){
  vec2 p1=a/(110.0*256.0)+0.17,p2=a/(38.0*256.0)+0.61;
  float n=0.6*textureGrad(noiseMap,fract(p1),dFdx(p1),dFdy(p1)).a+0.4*textureGrad(noiseMap,fract(p2),dFdx(p2),dFdy(p2)).g,q=clamp(share,1e-4,0.9999);
  float t=0.5+0.15*5.5556*(1.0-pow(q/(1.0-q),0.1186));
  touched=mix(smoothstep(t-0.09,t+0.09,n),share,smoothstep(60.0,260.0,length(Px)+length(Py)));
  X=max(X,200.0*touched);
 }
 float grown=touched*(1.0-exp(-X/(30.0+15.0*U)));
 bool sea=abs(height)<2.0;
 // The sea's swell from the forecast (seaKnown) replaces its background
 // roughness (0.003: never glassy), and its wind waves then fade in light
 // wind as a lake's do, though not wholly.
 float base=sea?(seaKnown?0.001:0.003):0.0003,ramp=clamp((U-0.5)/2.0,0.0,1.0);
 float wind=0.00512*U*(sea?(seaKnown?max(ramp,0.2):1.0):ramp)*grown;
 float Us=max(U,0.3),wp=max(0.877*9.81/Us,22.0*9.81/Us*pow(max(9.81*min(X,1e6)/(Us*Us),1.0),-0.33));
 float peak=sea&&seaPeak>0.0?seaPeak:6.2832*9.81/(wp*wp),octaves=max(log2(peak/0.01),1.0);
 vec2 slope=vec2(0);float resolved=0.0;
 for(int i=0;i<${WIND_WAVES};i++){
  vec4 wv=waveSet[i];float lambda=6.2832/wv.z;
  float v=wind/octaves/3.0*exp(-1.25*(lambda/peak)*(lambda/peak));
  float f=max(abs(dot(wv.xy,Px)),abs(dot(wv.xy,Py))),r=1.0-smoothstep(0.12,0.4,f/lambda);
  if(r<=0.0||v<1e-7)continue;
  slope-=r*sqrt(2.0*v)*wv.xy*sin(wv.z*dot(wv.xy,xy)+wv.w);resolved+=r*r*v;
 }
 if(sea)for(int i=0;i<${SWELL_WAVES};i++){
  vec4 wv=swellSet[i];float amp=swellAmp[i];
  if(amp<=0.0)continue;
  float lambda=6.2832/wv.z,f=max(abs(dot(wv.xy,Px)),abs(dot(wv.xy,Py))),r=1.0-smoothstep(0.12,0.4,f/lambda),sa=amp*wv.z;
  // Swell slope beyond what the wind gives: resolved, or else rougher water.
  if(r>0.0)slope-=r*sa*wv.xy*sin(wv.z*dot(wv.xy,xy)+wv.w);
  base+=(1.0-r*r)*0.5*sa*sa;
 }
 m2=max(base+wind-resolved,0.0002);
 // Whitecaps: patches (ground-anchored noise at 6 and 2 m, stretched along
 // the wind) near, soft-edged and of uneven density; their share of the
 // surface where a pixel spans tens of metres.
 float W=min(0.3,3.84e-6*pow(U,3.41)*grown);
 vec2 c1=a/(6.0*256.0)+0.29,c2=a/(2.0*256.0)+0.71;
 float n=0.65*textureGrad(noiseMap,fract(c1),dFdx(c1),dFdy(c1)).a+0.35*textureGrad(noiseMap,fract(c2),dFdx(c2),dFdy(c2)).g,q=max(W,1e-4);
 // The mix is about normal (mean ½, σ ≈ 0.15): the threshold leaving W
 // above it (Shore's inverse normal); density rises past it.
 float t=0.5+0.15*5.5556*(1.0-pow(q/(1.0-q),0.1186));
 float cap=smoothstep(t-0.03,t+0.05,n)*(0.45+0.55*smoothstep(t,t+0.12,n));
 foam=mix(cap*step(0.002,W),W,clamp((length(Px)+length(Py))/40.0,0.0,1.0));
 speed=U;fetch=X;
 return slope;
}
${SURF_CODES}
// Surf (the sky maps' layer 1: s.b shore distance, s.a nearshore slope β,
// s.r swell exposure; gradient: the distance's, toward open water; texel:
// the map's, in metres: the swash spans at least 0.6 of it, as the
// distance's zero is only that sure of the waterline). Waves
// reach the shore from the wind, grown over its fetch X (Hs = 0.0016·U·√(X/g),
// at most fully developed, 0.0245·U²; at sea at most the forecast's wind
// waves) and from the swell, × the exposure; shoaling adds a tenth. They
// break where the depth, β × distance, falls under H/0.78: a surf zone
// H/(0.78·β) wide (off a cliff, a fringe of splash and backwash ~3 H). Shallow
// water slows the crests, so they close in toward the shore (phase
// 2√d/(T√(gβ)) cycles), broken along it by noise; foam trails each crest,
// a swash line edges the water. Where a pixel spans the band, its mean
// share instead. Seen low (grazing: sine of the view's elevation) the
// raised foam of each bore (~H/2) hides water behind it, so foam shows over
// 1 + 0.1·H/tan g times its share (a far surf zone reads as a white line).
// → the foam's share of the water.
uniform vec3 surfSea;   // the sea's swell height (m), period (s), wind-wave height (m; 0: unknown)
// The noise map's A, smooth between its texels (bilinear bends would kink
// the crests), at c (texels / 256).
float smoothNoise(vec2 c){vec2 p=c*256.0-0.5,i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return textureLod(noiseMap,fract((i+f+0.5)/256.0),0.0).a;}
// exp(−fract(x)/L) averaged over [x − w/2, x + w/2] (antialiased crests).
float crestMean(float x,float w,float L){
 float I=L*(1.0-exp(-1.0/L)),a=x-0.5*w,b=x+0.5*w;
 float Ga=floor(a)*I+L*(1.0-exp(-fract(a)/L)),Gb=floor(b)*I+L*(1.0-exp(-fract(b)/L));
 return w>1e-4?(Gb-Ga)/w:exp(-fract(x)/L);
}
float waterSurf(vec2 xy,vec2 Px,vec2 Py,vec4 s,vec2 gradient,float texel,float U,float X,bool sea,float grazing){
 float d=shoreDistance(s.b);
 if(d>500.0)return 0.0;
 float beta=nearshoreSlope(s.a);
 float Hw=min(0.0016*U*sqrt(min(X,1.0e6)/9.81),0.0245*U*U);
 if(sea&&surfSea.z>0.0)Hw=min(Hw,surfSea.z);
 float Hs=sea?surfSea.x*s.r:0.0,H=1.1*sqrt(Hw*Hw+Hs*Hs),strength=smoothstep(0.06,0.5,H);
 if(strength<=0.0)return 0.0;
 float T=Hs>Hw?max(surfSea.y,2.0):max(1.0,4.5*sqrt(Hw));
 float width=max(H/(0.78*beta),3.0*H+1.0),swash=max(1.5+1.2*H,0.6*texel);
 // The pixel's extent across the shore, and how much of it is water.
 float g=length(gradient);vec2 across=g>1e-9?gradient/g:vec2(0);
 float f=max(abs(dot(across,Px))+abs(dot(across,Py)),0.05),water=clamp(d+0.5*f,0.0,f);
 if(water<1e-3)return 0.0;
 // Mean shares: foam over 30 % of the surf zone, most of the swash.
 float lo=d-0.5*f,hi=d+0.5*f;
 float mean=strength*(0.3*max(min(hi,width)-max(lo,0.0),0.0)+0.6*max(min(hi,swash)-max(lo,0.0),0.0))/water;
 // Resolved: crests a few pixels apart (spacing at the break, T·√(gH/0.78)).
 float spacing=T*sqrt(9.81*H/0.78),r=smoothstep(0.25,0.8,f/spacing);
 float A=min(1.0+0.1*H*sqrt(1.0-grazing*grazing)/grazing,6.0);
 if(r>=1.0)return 1.0-pow(1.0-min(mean,1.0),A);
 // Noise in shore coordinates (along, across), stretched along the shore.
 vec2 w=xy+noiseOrigin,along=vec2(-across.y,across.x);
 mat2 frame=mat2(along.x/3.0,across.x,along.y/3.0,across.y);
 vec2 sw=frame*w,sx=frame*Px,sy=frame*Py;
 vec2 c2=sw/(4.0*256.0)+0.61,c3=sw/(1.5*256.0)+0.83;
 float n1=0.65*smoothNoise(w/(90.0*256.0)+0.37)+0.35*smoothNoise(w/(35.0*256.0)+0.71);
 float n2=0.6*textureGrad(noiseMap,fract(c2),sx/(4.0*256.0),sy/(4.0*256.0)).g+0.4*textureGrad(noiseMap,fract(c3),sx/(1.5*256.0),sy/(1.5*256.0)).a;
 float n4=smoothNoise(sw/(25.0*256.0)+0.13);
 float outer=width*(0.8+0.4*n1),zone=1.0-smoothstep(0.75*outer,outer,d);
 // Phase: integer at a crest, rising seaward behind it (crests travel
 // shoreward); du: its change across the pixel.
 float dd=max(d,0.5),phase=2.0*sqrt(dd)/(T*sqrt(9.81*beta))+1.4*(n1-0.5),du=f/(T*sqrt(9.81*beta*dd));
 float grain=smoothstep(0.35,0.65,n2);
 // Broken waves run in as white bores, lace trailing behind; near the
 // outer edge sections of a crest break at different moments.
 float breaking=mix(1.0,0.2+0.8*smoothstep(0.3,0.6,n4),smoothstep(0.4*outer,outer,d));
 // Small breakers leave shorter foam trails, rather than uniformly dim
 // crests. Multiplying their opacity by strength made near, resolved surf
 // disappear in moderate wind while the distant mean still looked white.
 float crest=breaking*(0.9*crestMean(phase,du,0.2*strength)*(0.75+0.25*grain)+0.45*crestMean(phase,du,0.45*strength)*grain);
 float foam=zone*(crest+0.08*grain*strength)+strength*(1.0-smoothstep(0.6*swash,swash*(1.0+0.5*n2),d))*(0.5+0.5*grain);
 return 1.0-pow(1.0-mix(clamp(foam,0.0,1.0),min(mean,1.0),r),A);
}
vec3 linearFromSRGB(vec3 c){return mix(c/12.92,pow((max(c,vec3(0))+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),c));}
vec3 srgb(vec3 c){return mix(12.92*c,1.055*pow(max(c,vec3(0)),vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c));}
// Direct-light attenuation uses the same spherical optical columns as sky
// and aerial perspective, including the planet's shadow and ozone.
vec3 sunlight(float alt,float h){return atmTransmission(h,sin(alt));}
vec3 unpackNormal(vec2 v){v=v*2.0-1.0;return vec3(v,sqrt(max(0.0,1.0-dot(v,v))));}
// Water. What it mirrors (sky and terrain) is added by the water pass
// (waterFragment); this shader gives its glitter and body colour.
// Wind-roughened surface (Cox & Munk): mean square slope (both axes), as a
// Beckmann facet distribution with Smith shadowing; set per pixel
// (waterWaves: wind, gusts, fetch; resolved waves tilt the facets' mean).
float WATER_M2=0.02;
${WATER_OPTICS}
float smithLambda(float c){c=clamp(c,1e-4,1.0);float a=c/(sqrt(WATER_M2)*sqrt(1.0-c*c));return a<1.6?(1.0-1.259*a+0.396*a*a)/(3.535*a+2.181*a*a):0.0;}
// Glitter: light from direction L (irradiance E facing it) reflected by
// the wave facets toward the eye (v: view direction, cv: its cosine to up).
// The Sun (Moon) is a disc, not a point: near the local horizon its centre
// may be below it (always, for sea nearer than the horizon, once the Sun
// touches the sea horizon) while its upper part still lights the water at
// a grazing angle. Glitter comes from the visible segment, as if from its
// centroid; E already holds the visible fraction (atmTransmission's
// smoothstep over the disc radius).
// The disc's own extent is folded into the facets' slope distribution: near
// grazing the facets' lobe is far narrower in azimuth than the disc (its
// width there is ~2σ·(Sun's elevation + view's depression), a fraction of a
// mrad), so a point Sun drew a thread of glitter where each point of the disc
// lays its own column, as wide as the disc's visible chord.
const float DISC_RADIUS=0.00465;
// erfc(x), x≥0 (Abramowitz & Stegun 7.1.26), with a relative tail.
float erfcPos(float x){float t=1.0/(1.0+0.3275911*x);return t*(0.254829592+t*(-0.284496736+t*(1.421413741+t*(-1.453152027+t*1.061405429))))*exp(-x*x);}
// Density of one slope axis: a Gaussian (mean square m: Beckmann's, both
// axes) convolved with a uniform spread of half-width a.
float boxedSlope(float s,float a,float m){
 s=abs(s);
 if(a<0.05*sqrt(m)){float q=m+0.6667*a*a;return exp(-s*s/q)/sqrt(3.141592653589793*q);}
 float k=sqrt(m),x1=(s+a)/k,x2=(s-a)/k;
 float d=x2>=0.0?erfcPos(x2)-erfcPos(x1):2.0-erfcPos(-x2)-erfcPos(x1);
 return max(d,0.0)/(4.0*a);
}
vec3 waterGlint(vec3 v,float cv,vec3 up,vec3 nrm,vec3 L,vec3 E){
 float e=asin(clamp(dot(L,up),-1.0,1.0)),u=e/DISC_RADIUS;
 if(u<=-1.0)return vec3(0);
 // Visible part of the disc, in disc radii: its widest chord's half-width
 // and its height.
 float wid=1.0,hgt=2.0;
 if(u<1.0){
  // Segment above the horizon (at y=c=-u in disc radii): area A, centroid y.
  float c=-u,s=sqrt(1.0-c*c),A=acos(c)-c*s,y=2.0*s*s*s/(3.0*max(A,1e-6));
  vec3 across=L-dot(L,up)*up;float lf=length(across);
  e=max(e+y*DISC_RADIUS,1e-4);
  if(lf>1e-6)L=across/lf*cos(e)+up*sin(e);
  wid=c>0.0?s:1.0;hgt=1.0-c;
 }
 // Facets about the resolved waves' normal (nrm; cv: the view's cosine to it).
 float cs=dot(L,nrm);
 if(cs<=0.0||cv<=1e-4)return vec3(0);
 vec3 w=L-v,h=normalize(w);float wn=dot(w,nrm),ch=max(dot(h,nrm),1e-3);
 // Slope axes: b across the light's direction, a toward it; t: the disc's
 // extent along a (in the plane of nrm and L).
 vec3 b=cross(nrm,L);float lb=length(b);
 b=lb>1e-6?b/lb:normalize(cross(nrm,abs(nrm.x)<0.9?vec3(1,0,0):vec3(0,1,0)));
 vec3 a=cross(b,nrm),t=cross(b,L);
 float sa=dot(w,a)/wn,sb=dot(w,b)/wn;
 // A disc radius in slope: across, r/wn exactly; along, by the derivative
 // of sa. The chord as a uniform spread of the same variance (half-width
 // √3/2 of the chord's); along it, the segment's variance (height²/16).
 float da=DISC_RADIUS*(dot(t,a)*wn-dot(w,a)*dot(t,nrm))/(wn*wn);
 float ma=WATER_M2+0.125*da*da*hgt*hgt;
 float D=exp(-sa*sa/ma)/sqrt(3.141592653589793*ma)*boxedSlope(sb,0.8660254*DISC_RADIUS*wid/wn,WATER_M2)/(ch*ch*ch*ch);
 float G=1.0/(1.0+smithLambda(cv)+smithLambda(cs));
 return E*fresnelWater(dot(h,L))*D*G/(4.0*cv)*scatteringExposure;
}
// While the Sun lights the scene (twilight included) the Moon still
// glitters on water: its direction and flux (0: none).
uniform vec3 glintMoon;
uniform float glintMoonFlux;
// Terrain shadow toward the Moon while the shadow maps follow the Sun: a
// horizon march from P (water, so flat) through the height grids, with the
// Moon's disc as penumbra. Run only where its glitter is bright enough to
// show, a narrow column, so the cost stays small.
float moonTerrainVisibility(vec3 P,vec3 L){
 float horizontal=length(L.xy);if(horizontal<1e-5)return 1.0;
 int k0=rings-1;vec2 G=P.xy+shift;
 for(int k=0;k<5;k++)if(k<rings&&max(abs(G.x),abs(G.y))<ringExtent[k]){k0=k;break;}
 float z0=heightAt(k0,P.xy)+0.5;if(z0<-1.0e5)return 1.0;
 vec2 dir=L.xy/horizontal;float alt=atan(L.z,horizontal),tanTop=tan(alt+0.0045),tanBottom=tan(alt-0.0045);
 float t=2.0*texelSize(k0),best=-1.0e9,limit=ringExtent[rings-1];
 for(int s=0;s<96;s++){
  vec2 q=P.xy+dir*t;float m=max(abs(q.x+shift.x),abs(q.y+shift.y));
  if(m>=limit||z0+t*tanBottom>ceilingTop)break;
  int k=0;
  for(;k<4;k++)if(k>=rings-1||m<ringExtent[k])break;
  best=max(best,(heightAt(k,q)-z0)/t);
  if(best>=tanTop)return 0.0;
  t*=1.1;
 }
 return clamp((tanTop-best)/(tanTop-tanBottom),0.0,1.0);
}
// Radiance (× exposure) leaving water at P toward the eye, except what it
// mirrors (the water pass adds that): the Sun's (Moon's) glitter and the
// light scattered up from below.
// up: local vertical; E: direct irradiance on a surface facing the light;
// Em: the Moon's, for its glitter beside the Sun's.
vec3 waterRadiance(vec3 P,vec3 up,vec3 nrm,vec3 E,vec3 Em,vec3 body,vec3 skyE){
 vec3 v=normalize(P);float cv=-dot(v,nrm),cs=dot(light,up);
 float F=waterMirrorFresnel(asin(clamp(cv,1e-4,1.0)),sqrt(0.5*WATER_M2));
 vec3 c=waterGlint(v,cv,up,nrm,light,E);
 if(glintMoonFlux>0.0){
  vec3 m=waterGlint(v,cv,up,nrm,glintMoon,Em);
  // Under 1/4000 of the display range it cannot show: skip the march.
  if(max(m.r,max(m.g,m.b))>2.5e-4)c+=m*moonTerrainVisibility(P,glintMoon);
 }
 // Water-leaving light, refracted out through the surface.
 return c+(1.0-F)*body*(skyE+E*max(cs,0.0))/3.141592653589793*scatteringExposure;
}
${CLOUD_GLSL}
void main(){
 // The pixel's footprint on the ground (resolved waves), before any branch.
 vec2 Px=dFdx(P.xy),Py=dFdy(P.xy);
 if(length(P.xy)<nearField || length(P.xy)>farField || dot(P,forward)<-0.2*length(P))discard;
 waterFlag=vec4(0);
 // Inverse-distance depth lost hundreds of metres of precision on distant
 // ridges in a 24-bit buffer. Log depth retains sub-metre separation there.
 gl_FragDepth=log2(1.0+length(P))/log2(1000001.0);
 // Near a ring's outer edge, fade into the next ring's textures so the
 // change of resolution never shows as a seam.
 // G: the place on the ground, in the frame of the grids and maps.
 vec2 G=P.xy+shift,uv=(G+extent)/(2.0*extent),nextUV=(G+nextExtent)/(2.0*nextExtent);
 float edge=nextExtent>extent?smoothstep(0.8,1.0,max(abs(G.x),abs(G.y))/extent):0.0;
 vec3 n=normalize(mix(unpackNormal(texture(normalMap,uv).rg),unpackNormal(texture(nextNormalMap,nextUV).rg),edge));
 float visible=shadows?mix(shadowVisibility(texture(shadowMap,uv),shadowSpread),edge>0.0?shadowVisibility(texture(nextShadowMap,nextUV),shadowSpread):0.0,edge):1.0;
 float skyView=mix(texture(skyMap,vec3(uv,0)).r,texture(nextSkyMap,vec3(nextUV,0)).r,edge);
 // Water (wet: its share of the pixel). The level map (waterMap) holds each
 // lake's DEM level (G, B, A: 24 bits, nearest; 0 = none) and, in the inner
 // rings, OpenStreetMap's water coverage (R, bilinear: the 0.5 contour is
 // the shoreline, antialiased over a pixel). There water is what OSM
 // outlines, unless the surface rises well above a known level (cliffs the
 // DEM blurs into the lake). Elsewhere water is where the DEM lies at the
 // level: the DEM contour. Level surfaces shade flat so DEM noise over
 // water cannot look like waves.
 float wet=0.0;
 if(ringIndex>=0){
  ivec2 ls=textureSize(levelMap,0);vec4 lv=texelFetch(levelMap,clamp(ivec2(uv*vec2(ls)),ivec2(0),ls-1),0);
  float code=floor(lv.g*255.0+0.5)*65536.0+floor(lv.b*255.0+0.5)*256.0+floor(lv.a*255.0+0.5);
  float level=(code-1.0)/16777214.0*20000.0-10000.0-lift,ground=gridHeight(ringIndex,P.xy);
  if(osmWater){
   float cov=texture(levelMap,uv).r,fw=max(fwidth(cov),1e-3);
   wet=smoothstep(0.5-fw,0.5+fw,cov);
   // The drawn surface's own height (the simplified mesh may climb a shore
   // cliff faster than the grid): water never runs up it.
   if(code>0.5&&P.z+bend*dot(P.xy,P.xy)/(2.0*EARTH)-level>1.5)wet=0.0;
  }else if(code>0.5&&abs(ground-level)<waterTolerance)wet=1.0;
 }
 // Rivers and small lakes from land cover, where the ground is level.
 if(!osmWater&&wet==0.0&&hasCover&&n.z>0.97){ivec2 size=textureSize(coverMap,0);if((texelFetch(coverMap,clamp(ivec2(uv*vec2(size)),ivec2(0),size-1),0).r&127u)==8u)wet=1.0;}
 bool lake=wet>0.0;
 vec4 waterMaps=lake?mix(textureLod(skyMap,vec3(uv,0),0.0),textureLod(nextSkyMap,vec3(nextUV,0),0.0),edge):vec4(0);
 if(wet>0.5)n=vec3(0,0,1);
 float day=smoothstep(-5.0,6.0,sunAlt),twilight=smoothstep(-18.0,-3.0,sunAlt);
 float direct=max(0.0,dot(n,light))*visible;
 // Sky light: the approved brightness levels, coloured like the sky above
 // (half-saturated) and reduced where terrain hides the sky.
 vec3 skyLight=skyZenith*0.6+skyHorizon*0.4;
 skyLight=paper?vec3(1):mix(vec3(1),skyLight/max(1e-4,dot(skyLight,vec3(0.2126,0.7152,0.0722))),0.5);
 float diffuse=(0.16*day+0.008*twilight*(1.0-day))*(paper?1.0:skyView/0.85);
 diffuse*=0.65+0.35*max(n.z,0.0);
 if(paper)diffuse+=0.34*day*(0.8+0.2*max(n.z,0.0));
 float strength=moonSource?moonFlux:solarFlux;
 // Absolute height of this point (P.z includes the curvature drop).
 float d2=dot(P.xy,P.xy),height=eyeElevation+P.z+bend*d2/(2.0*EARTH);
 // Lake ice (lakeice.js): its thickness h (cm) here; above the snow line
 // thick ice is snow-covered (drawn as snow), else bare (glassy, grey).
 float iceH=0.0,ice=0.0,snowIce=0.0;
 if(lake&&hasIce){
  iceH=iceAt(height,(exp2((1.0-waterMaps.b)*10.0)-1.0)/4.0);ice=smoothstep(0.5,3.0,iceH);
  if(snow.w>0.0)snowIce=ice*smoothstep(snow.x-snow.y,snow.x+snow.y,height)*smoothstep(3.0,8.0,iceH);
 }
 // Waves (resolved slope, unresolved m², whitecaps); none on ice.
 float waveM2=0.0,foam=0.0;vec2 waveSlope=vec2(0);
 if(lake){
  float U,X;
  waveSlope=waterWaves(G,Px,Py,height,waterMaps.g,waveM2,foam,U,X);
  // Surf along shores (layer 1 of the sky maps; the distance's gradient
  // from this ring's map).
  vec4 surfMap=mix(textureLod(skyMap,vec3(uv,1),0.0),textureLod(nextSkyMap,vec3(nextUV,1),0.0),edge);
  float ts=1.0/float(textureSize(skyMap,0).x);
  vec2 shoreGradient=vec2(textureLod(skyMap,vec3(uv+vec2(ts,0),1),0.0).b-textureLod(skyMap,vec3(uv-vec2(ts,0),1),0.0).b,textureLod(skyMap,vec3(uv+vec2(0,ts),1),0.0).b-textureLod(skyMap,vec3(uv-vec2(0,ts),1),0.0).b);
  float grazing=max(-dot(normalize(P),normalize(vec3(bend*P.xy,EARTH+eyeElevation+P.z))),0.005);
  foam=max(foam,waterSurf(G,Px,Py,surfMap,shoreGradient,2.0*extent*ts,U,X,abs(height)<2.0,grazing));
  float open=1.0-ice;waveSlope*=open;foam*=open;
 }
 // The forecast clouds' shadow (sunlight only).
 // The forecast clouds' shadow, toward the Sun or the Moon.
 float cloudShadow=paper?1.0:clShadowToward(P.xy,height,sqrt(d2)/radius,light);
 direct*=cloudShadow;
 // Local vertical in the refraction-flattened frame: rays are straight
 // over an Earth of radius R/bend, so it leans by bend·d/R, not d/R.
 vec3 radial=normalize(vec3(bend*P.xy,ATM_R+eyeElevation+P.z));
 vec3 tint=atmosphere&&!paper?sunlight(asin(clamp(dot(radial,light),-1.0,1.0)),height):vec3(1);
 vec3 albedo=vec3(0.79);float film=0.0;
 vec2 variation=vec2(0);
 if(!paper){
  vec4 drape=vec4(0),nextDrape=vec4(0);
  if(streetBlock.x>0)townGround=streetShare*(1.0-smoothstep(500.0,1800.0,length(P)));
  vec4 surface=hasCover?coverAt(coverMap,max(streetBlock.x,1),extent,G,n,drape):vec4(slopeAlbedo(n),0.5);
  if(edge>0.0&&nextHasCover){surface=mix(surface,coverAt(nextCoverMap,max(streetBlock.y,1),nextExtent,G,n,nextDrape),edge);drape=mix(drape,nextDrape,edge);}
  float pixel=min(length(Px),length(Py))+0.15*max(length(Px),length(Py));
  vec4 street=streetBlock.x>0?streetAt(coverMap,extent,G,pixel):vec4(0);
  float firm=sealed;sealed=0.0;
  if(edge>0.0){street=mix(street,streetBlock.y>0?streetAt(nextCoverMap,nextExtent,G,pixel):vec4(0),edge);firm=mix(firm,sealed,edge);}
  street*=streetShare;film=firm*streetShare;
  surface=vec4(surface.rgb*(1.0-street.a)+street.rgb,surface.a*(1.0-street.a));
  albedo=surface.rgb;
  // Geological colours, where a map gives them, replace the cover (and
  // its vegetation tint and seasonal snow: the rock is what is asked for).
  float geology=drape.a;
  if(geology>0.0){albedo=mix(albedo,DRAPE_ALBEDO*pow(drape.rgb/geology,vec3(2.2)),geology);surface.a*=1.0-geology;}
  // Patches of lighter and darker ground, and yellower or bluer vegetation.
  vec2 w=G+noiseOrigin;
  variation=groundNoise(w);
  albedo*=1.0+0.13*variation.x;
  float hue=0.14*surface.a*variation.y;
  albedo*=vec3(1.0+hue,1.0,1.0-hue);
  // Rain darkens the ground near by, what grows less, and streets most; those
  // dry in patches.
  if(streetWet>0.0){
   film*=clamp(streetWet*1.3+0.8*variation.x*(1.0-streetWet)-0.15,0.0,1.0);
   albedo*=1.0-streetWet*mix(0.25,0.08,surface.a)*(1.0-street.a)*(1.0-smoothstep(1500.0,6000.0,length(P)));
   albedo*=1.0-0.45*film-0.3*streetWet*max(street.a-firm*streetShare,0.0);
  }
  if(snow.w>0.0){
   // Above the snow line, rising on sunny (south) faces and ragged with the
   // ground noise; cliffs steeper than ~50° shed it, and forest canopy (the
   // darkest cover) hides half of it.
   float line=snow.x-snow.z*n.y+0.6*snow.y*variation.x;
   float cover=smoothstep(line-snow.y,line+snow.y,height)*smoothstep(0.6,0.75,n.z);
   cover*=mix(0.5,1.0,max(smoothstep(0.11,0.15,surface.g),street.a))*(1.0-geology)*(1.0-0.7*street.a);
   albedo=mix(albedo,vec3(0.82,0.84,0.88)*(1.0+0.04*variation.x),cover);film*=1.0-cover;
  }
  albedo=mix(albedo,vec3(0.82,0.84,0.88)*(1.0+0.03*variation.x),wet*snowIce);
 }
 // Snow-covered ice is ground; what is left is water or bare ice.
 float bareIce=snowIce<1.0?clamp((ice-snowIce)/(1.0-snowIce),0.0,1.0):0.0;
 wet*=1.0-snowIce;lake=wet>0.0;
 // Whitecaps: that part of the water is white foam, shaded as ground.
 if(foam>0.0&&wet>0.0){float wf=wet*foam;albedo=((1.0-wet)*albedo+wf*vec3(0.62,0.64,0.65))/max(1.0-wet+wf,1e-4);wet-=wf;lake=wet>0.0;}
 // Without the physical sky water is a material; with it, its own radiance.
 if(!(atmosphere&&!paper))albedo=mix(albedo,waterColor?vec3(0.035,0.14,0.34):(paper?vec3(0.83):vec3(0.10,0.19,0.21)),wet);
 // Night adaptation applies to weak moonlight/ambient light, never sunlight
 // or twilight. Amplifying twilight here made mountains turn white at dusk.
 float adaptation=mix(4000.0,1.0,max(day,twilight*0.9));
 vec3 sun=strength*(paper?0.4:0.8)*(moonSource?adaptation:1.0)*tint*cloudLight.x;
 diffuse*=cloudLight.y;
 // Light reflected from sunlit ground onto slopes that see less sky.
 vec3 bounce=paper?vec3(0):sun*max(light.z,0.0)*0.2*0.5*(1.0-skyView)*(1.0-max(n.z,0.0)*0.5);
 vec3 radiance=albedo*(diffuse*skyLight+0.00000008*adaptation+sun*direct+bounce);
 if(atmosphere&&!paper){
  // Lambertian reflection of direct irradiance and the integrated sky.
  // The sky and terrain share exposure before final display conversion.
  float incident=moonSource?scatteringMoonFlux:scatteringSolarFlux;
  radiance=albedo*(skyIrradiance*cloudLight.y*skyView*(0.5+0.5*max(n.z,0.0))+tint*incident*cloudLight.x*direct)/3.141592653589793*scatteringExposure;
  // Water mirrors the sky (most of what a low view sees) and the Sun's
  // glitter; its own colour is the light scattered back from below.
  // The Moon's glitter beside the Sun's, under the clouds' shadow (the
  // terrain's is marched in waterRadiance: the shadow maps follow the Sun).
  vec3 moonE=vec3(0);
  if(lake&&glintMoonFlux>0.0)moonE=sunlight(asin(clamp(dot(radial,glintMoon),-1.0,1.0)),height)*glintMoonFlux*cloudLight.x*clShadowToward(P.xy,height,sqrt(d2)/radius,glintMoon);
  // Bare ice: smooth, without waves.
  if(lake)WATER_M2=mix(waveM2,0.0015,bareIce);
  // The resolved waves tilt the surface (east, north slopes).
  vec3 waveNormal=normalize(radial+vec3(-waveSlope,0));
  if(lake)radiance=mix(radiance,waterRadiance(P,radial,waveNormal,tint*incident*cloudLight.x*visible*cloudShadow,moonE,waterColor?mix(waterBody(height,waterMaps.b,vec2(texelFetch(skyMap,ivec3(clamp(ivec2(uv*vec2(textureSize(skyMap,0).xy)),ivec2(0),textureSize(skyMap,0).xy-1),0),0).a,texelFetch(nextSkyMap,ivec3(clamp(ivec2(nextUV*vec2(textureSize(nextSkyMap,0).xy)),ivec2(0),textureSize(nextSkyMap,0).xy-1),0),0).a),edge),mix(vec3(0.005,0.007,0.009),vec3(0.09,0.10,0.11),smoothstep(5.0,25.0,iceH)),bareIce):vec3(0.025),skyIrradiance*cloudLight.y*skyView),wet);
  waterFlag=vec4(wet,lake?sqrt(WATER_M2/WATER_M2_MAX):0.0,clamp(waveSlope/WAVE_SLOPE_RANGE*0.5+0.5,0.0,1.0));
  // The film on a wet street mirrors as water does, in part, and blurred by its
  // grain; on a slope only darker, as the pass takes what mirrors for level.
  if(!lake&&film>0.0)waterFlag=vec4(0.6*film*smoothstep(0.95,0.985,n.z),0,0,0);
 }
 // Soft shoulder instead of clipping; unchanged below 0.8.
 vec3 x=radiance*exposure;
 if(!atmosphere||paper)x=mix(x,0.8+0.2*(1.0-exp(-(x-0.8)/0.2)),step(vec3(0.8),x));
 vec3 c=srgb(x);
 if(paper){
  float fog=(1.0-exp(-length(P.xy)/45000.0))*max(day,twilight*0.4);
  c=mix(c,mix(vec3(0.004,0.006,0.012),vec3(0.97),max(day,twilight*0.45)),fog*0.7);
 }else if(atmosphere){
  // Finite-path radiative transfer. In-scattering is integrated only up
  // to this mountain, not approximated by mixing toward a distant sky.
  vec3 T,air=aerialShadowedAt(P,fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715)))),T);
  // Under clouds the haze is lit by less sunlight.
  air*=mix(0.6,1.0,cloudLight.x);
  c=atmSRGB(atmLinearDisplay(x*T+air));
 }
 // Dither by under half an 8-bit step, as the sky: haze gradients band too.
 c+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))-0.5)/255.0;
 colour=vec4(linearFromSRGB(c),1);
}`;
// Forecast clouds in front of the terrain or the sky: each ray (at reduced
// resolution) stops at the terrain's depth.
// The pixel of the depth under a cloud texel: 0.21 off its middle, which at 1.5 or
// 2 px a texel falls just between two, and rounds either way.
const CLOUD_TEXEL = 'ivec2 cloudPixel(vec2 at,ivec2 n){return clamp(ivec2(floor(at*vec2(n)-0.21)),ivec2(0),n-1);}';
const cloudFragment = `#version 300 es
precision highp float;precision highp int;
in vec2 uv;
uniform vec2 size;uniform float radius,scale;
uniform bool gnomonic;
uniform vec3 right,up,forward;
uniform highp sampler2D depth;
out vec4 colour;
${CLOUD_GLSL}
${CLOUD_TEXEL}
void main(){
 vec2 px=vec2(gl_FragCoord.x,size.y*scale-gl_FragCoord.y)/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(size.y*0.5-px.y)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward);
 float dd=texelFetch(depth,cloudPixel(uv,textureSize(depth,0)),0).r,dist=dd<1.0?exp2(dd*log2(1000001.0))-1.0:1e12;
 colour=clAlong(vec3(0,0,CL_EARTH+clEye),v,dist,fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715)))));
}`;
// The clouds a flat water surface at each pixel's terrain point P would
// mirror (traced from P along the view mirrored about P's vertical), at the
// reduced copy's resolution, mipmapped: the water pass reads it at each
// ray's mirrored elevation, so a calm lake shows the clouds as the sky does
// (small and crowded toward the horizon) and waves smear them vertically.
// Sky pixels hold the clouds seen there, continuing the image across the
// horizon. Premultiplied display values, as the cloud pass.
const cloudMirrorFragment = `#version 300 es
precision highp float;precision highp int;
uniform vec2 size;uniform float radius,scale,bend;
uniform bool gnomonic;
uniform vec3 right,up,forward;
uniform highp sampler2D depth;
out vec4 colour;
${CLOUD_GLSL}
void main(){
 vec2 px=vec2(gl_FragCoord.x,size.y*scale-gl_FragCoord.y)/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(size.y*0.5-px.y)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward);
 float dd=texture(depth,gl_FragCoord.xy/(size*scale)).r;
 float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
 vec3 o=vec3(0,0,CL_EARTH+clEye),m=v;
 if(dd<1.0){
  vec3 P=v*(exp2(dd*log2(1000001.0))-1.0),radial=normalize(vec3(bend*P.xy,CL_EARTH+clEye+P.z));
  o=vec3(P.xy,CL_EARTH+clEye+P.z);m=v-2.0*dot(v,radial)*radial;
 }
 colour=clAlong(o,m,1e12,jitter);
}`;
// What water mirrors, added onto the shaded frame (glitter and body colour
// are already there). For each water pixel, WATER_RAYS rays leave the
// surface at the elevations its wave facets mirror (WATER_OPTICS); one
// march along the view's azimuth through the height grids finds where each
// meets the terrain. A ray that does takes that terrain's colour from a
// reduced copy of the frame (blurred like the rays' spread); one that
// does not takes the sky. Rays are straight in the refraction-flattened
// frame (bend), as the mesh is drawn.
// Output a = 1 − exp(−Δ) per channel, blended as a + (1 − a)·dst onto the
// display value 1 − exp(−y): exactly y + Δ on the display curve.
const waterFragment = `#version 300 es
${RINGS}
${WATER_SHARE}
uniform vec2 size;
uniform float radius,scale,copyScale,exposure,bend,eyeElevation,ceilingTop;
uniform vec3 right,up,forward;
uniform highp sampler2D depth,waterMask,reflection;
// The sky's radiance × exposure (waterSkyTable): 8 azimuths from the light
// (finer toward it) × 6 elevations (finer near the horizon).
uniform vec3 waterSky[48];
uniform vec2 waterSkyAz;
${AERIAL_GLSL}
float aerialVisibility(vec3 p,float spread){return 1.0;}
${WATER_OPTICS}
uniform sampler2D cloudMirror;
uniform bool hasCloudMirror;
out vec4 colour;
vec3 skyMirrored(vec2 a,float e){
 float la=length(a),delta=la>1e-6?acos(clamp(dot(a/la,waterSkyAz),-1.0,1.0)):0.0;
 float x=sqrt(delta/3.141592653589793)*7.0,y=sqrt(clamp(e,0.0,1.5707963)/1.5707963)*5.0;
 int i=min(int(x),6),j=min(int(y),4);float fx=x-float(i),fy=y-float(j);
 return mix(mix(waterSky[j*8+i],waterSky[j*8+i+1],fx),mix(waterSky[j*8+8+i],waterSky[j*8+9+i],fx),fy);
}
float heightBent(int k,vec2 q){return gridHeight(k,q)-bend*dot(q,q)/(2.0*EARTH);}
vec2 screenUV(vec3 X){float z=dot(X,forward),w=gnomonic?max(2.0*z,1e-3):max(length(X)+z,1e-3);return vec2(0.5-radius*dot(X,right)/(w*size.x),0.5+radius*dot(X,up)/(w*size.y));}
vec3 fromDisplay(vec3 u){return -log(max(1.0-u,vec3(1.0/2048.0)));}
vec3 srgbToLinear(vec3 c){return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),c));}
void main(){
 ivec2 pix=ivec2(gl_FragCoord.xy);
 vec4 flag=texelFetch(waterMask,pix,0);float wet=flag.r;
 if(wet<0.002)discard;
 vec2 frame=vec2(textureSize(depth,0)),px=vec2(gl_FragCoord.x,frame.y-gl_FragCoord.y)/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(size.y*0.5-px.y)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward);
 vec3 P=v*(exp2(texelFetch(depth,pix,0).r*log2(1000001.0))-1.0);
 vec3 radial=normalize(vec3(bend*P.xy,EARTH+eyeElevation+P.z));
 float cv=max(-dot(v,radial),1e-4),g=asin(cv),s=wetStreet(flag)?${WET_SLOPE.toFixed(3)}:sqrt(0.5*WATER_M2_MAX)*flag.g;
 vec2 waveSlope=wetStreet(flag)?vec2(0):(flag.ba*2.0-1.0)*WAVE_SLOPE_RANGE;
 float lh=length(v.xy);vec2 dir=lh>1e-6?v.xy/lh:vec2(0,1);
 // Resolved waves sloping sideways turn the mirrored view's azimuth by φ
 // (≈ 2·slope·tan g: barely at grazing, more looking down): reflected
 // verticals break into sideways zigzags. Mirror the view (along, side,
 // up) in the facets' mean normal; the march, sky and clouds follow φ.
 vec2 side=vec2(-dir.y,dir.x);
 vec3 mirrored=reflect(vec3(cos(g),0,-cv),normalize(vec3(-dot(waveSlope,dir),-dot(waveSlope,side),1)));
 float phi=atan(mirrored.y,max(mirrored.x,1e-4)),cp=cos(phi),sp=sin(phi);
 dir=dir*cp+side*sp;
 // The local horizontal at P dips along dir in the eye's frame.
 float tilt=atan(-dot(radial.xy,dir),radial.z);
 // Each ray stands for the band of elevations up to its neighbours: it
 // meets terrain in proportion to how far the terrain rises into that band
 // (best: the highest terrain above the ray, as a slope), so ridges fade
 // across it instead of repeating once per ray.
 // Resolved waves tilt the facets' mean surface by t0 toward the eye
 // (rising away from it): the view meets it at g + t0 and its mirror lies
 // t0 higher still. A wave's back (g + t0 ≤ 0) mirrors nothing.
 float t0=atan(dot(waveSlope,dir));
 g+=t0;
 float lo=max(-0.5*g,-3.0*max(s,1e-4)),hi=3.0*max(s,1e-4),band=max((hi-lo)/float(WATER_RAYS),0.5/(radius*scale));
 float slope[WATER_RAYS],weight[WATER_RAYS],fresnel[WATER_RAYS],elevation[WATER_RAYS],hit[WATER_RAYS],before[WATER_RAYS],best[WATER_RAYS],bestAt[WATER_RAYS],bestHeight[WATER_RAYS];
 for(int i=0;i<WATER_RAYS;i++){
  float delta,w;waterFacet(i,g,s,delta,w);
  elevation[i]=g+2.0*delta+t0;slope[i]=tan(min(elevation[i]+tilt,1.5));
  weight[i]=w;fresnel[i]=fresnelWater(sin(g+delta));hit[i]=-1.0;before[i]=1.0;best[i]=-1.0e9;bestAt[i]=0.0;bestHeight[i]=0.0;
 }
 if(rings>0){
  int k0=rings-1;vec2 G=P.xy+shift;
  for(int k=0;k<5;k++)if(k<rings&&max(abs(G.x),abs(G.y))<ringExtent[k]){k0=k;break;}
  float t=max(texelSize(k0),0.5),last=0.0,limit=ringExtent[rings-1];
  for(int n=0;n<120;n++){
   vec2 q=P.xy+dir*t;float m=max(abs(q.x+shift.x),abs(q.y+shift.y));
   if(m>=limit)break;
   // The finest ring holding the sample whose texels are not much finer
   // than the step: fewer cache misses, and no detail the step would skip.
   int k=0;
   for(;k<rings-1;k++)if(m<ringExtent[k]&&texelSize(k)*4.0>=t-last)break;
   float h=heightBent(k,q),lowest=1.0e9;
   bool open=false;
   if(h<-1.0e5){last=t;t*=1.12;continue;}
   for(int i=0;i<WATER_RAYS;i++){
    if(best[i]>=band)continue;
    // Half a metre of margin: DEM noise on the water's own level.
    float d=h-(P.z+t*slope[i])-0.5;
    if(d/t>best[i]){best[i]=d/t;bestAt[i]=t;bestHeight[i]=h;}
    if(hit[i]<0.0){if(d>0.0)hit[i]=before[i]<0.0?mix(last,t,-before[i]/(d-before[i])):t;else before[i]=min(d,-1e-6);}
    if(best[i]<band){open=true;lowest=min(lowest,slope[i]);}
   }
   // Every ray has met terrain, or climbed above all of it.
   if(!open||P.z+t*lowest>ceilingTop)break;
   last=t;t*=1.12;
  }
 }
 vec3 T,air=aerialAt(P,T);
 // Blur: the rays' spacing (vertical) and the cross-slope spread
 // (sideways), in pixels of the copy.
 float lod=log2(max(1.0,max(2.0*band,2.0*s*cv)*radius*copyScale));
 // Clouds in the mirrored sky (cloudMirror: each pixel's own mirror image of
 // them, cloudMirrorFragment): ray i reads the pixel straight below the
 // horizon at its mirrored elevation, blurred like the terrain it mirrors.
 vec3 hz=v-dot(v,radial)*radial;hz=length(hz)>1e-6?normalize(hz):vec3(dir,0);
 hz=hz*cp+cross(radial,hz)*sp;
 vec3 sum=vec3(0);float total=0.0;
 for(int i=0;i<WATER_RAYS;i++){
  if(weight[i]<=0.0)continue;
  vec3 R=skyMirrored(dir,elevation[i])*exposure*T;
  if(hasCloudMirror){
   vec4 c=textureLod(cloudMirror,clamp(screenUV(hz*cos(elevation[i])-radial*sin(elevation[i])),0.0,1.0),lod);
   // Display values (premultiplied) back to radiance × exposure.
   if(c.a>0.002)R=mix(R,fromDisplay(srgbToLinear(c.rgb/c.a))*exposure*T,c.a);
  }
  float cover=smoothstep(-band,band,best[i]);
  if(cover>0.0){
   // Where the ray meets the terrain, or the crest it passes closest to.
   vec3 X=hit[i]>=0.0?vec3(P.xy+dir*hit[i],P.z+hit[i]*slope[i]):vec3(P.xy+dir*bestAt[i],bestHeight[i]);
   vec4 c=textureLod(reflection,clamp(screenUV(X),0.0,1.0),lod);
   // Seen from the eye through the haze in front of the water, which the
   // mirrored light crosses only once.
   if(c.a>0.0)R=mix(R,max(fromDisplay(c.rgb/c.a)-air,vec3(0)),c.a*cover);
  }
  sum+=weight[i]*fresnel[i]*R;total+=weight[i];
 }
 colour=vec4((1.0-exp(-(total>0.0?sum/total:vec3(0))))*wet,1);
}`;
// Rain, snow and fog before what is at P, d m away (an optical depth). Rain falls
// at any height (veil.w, 1/m); fog lies on the ground (veil: density, 1/m, depth,
// m, and the eye's height over that ground), so that one looks over it from above.
const VEIL_GLSL = `
uniform vec4 veil;
float fogColumn(float h){return h<0.0?h:veil.y*(1.0-exp(-h/veil.y));}
float veilTo(float up,float d){
 if(veil.w>0.0)return veil.w*d;
 if(veil.x<=0.0)return 0.0;
 return veil.x*d*(abs(up)<1.0?exp(-max(veil.z,0.0)/veil.y):(fogColumn(veil.z+up)-fogColumn(veil.z))/up);
}
// Before the sky, at the sine of its altitude.
float veilAbove(float up){
 if(veil.x<=0.0)return 0.0;
 return up<=-0.02?60.0:veil.x*(veil.y*exp(-max(veil.z,0.0)/veil.y)+max(-veil.z,0.0))/(0.02+up);
}`;
// The clouds' texture is coarser than the frame: take only its texels that see
// what this pixel does, the sky or the land. Smoothed across a ridge, the clouds
// of the sky would darken its edge, and the bare sky show through beside it.
// cloudDepth: the depth those clouds were drawn with, read at the same pixel
// (a texel's middle can fall just between two).
const CLOUD_CUT = `
uniform highp sampler2D cloudDepth;
${CLOUD_TEXEL}
bool openSky(vec2 at){return texelFetch(cloudDepth,cloudPixel(at,textureSize(cloudDepth,0)),0).r>=1.0;}
vec4 cloudsAt(vec2 p,bool sky){
 vec2 n=vec2(textureSize(clouds,0)),q=p*n-0.5,b=floor(q),f=q-b;
 vec4 sum=vec4(0);float total=0.0;
 for(int i=0;i<4;i++){
  vec2 o=vec2(i&1,i>>1),t=clamp(b+o,vec2(0),n-1.0),w=mix(1.0-f,f,o);
  if(openSky((t+0.5)/n)==sky){float k=w.x*w.y+1e-4;sum+=k*texelFetch(clouds,ivec2(t),0);total+=k;}
 }
 if(total==0.0)for(int i=0;i<16;i++){
  vec2 t=clamp(b+vec2(i&3,i>>2)-1.0,vec2(0),n-1.0);
  if(openSky((t+0.5)/n)==sky){sum+=texelFetch(clouds,ivec2(t),0);total+=1.0;}
 }
 return total>0.0?sum/total:texture(clouds,p);
}`;
const postFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform highp sampler2D image,depth;
uniform sampler2D backdrop,clouds;
uniform bool outlines,edgeAA,hasBackdrop,hasClouds,cloudsLaid;
uniform float lampGain,radius;
uniform vec3 veilColour,right,up,forward;
uniform vec2 size;
uniform bool gnomonic,veilLaid;
out vec4 colour;
float distanceAt(vec2 p){return exp2(texture(depth,p).r*log2(1000001.0))-1.0;}
${CLOUD_CUT}
${VEIL_GLSL}
// The frame is stored sRGB-encoded and read back linear: encode it again,
// so coverage filtering and compositing stay in display values as before.
vec4 tap(vec2 p){vec4 c=texture(image,p);return vec4(mix(12.92*c.rgb,1.055*pow(max(c.rgb,vec3(0)),vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c.rgb)),c.a);}
vec3 linear(vec3 c){return mix(c/12.92,pow((max(c,0.0)+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),c));}
vec3 display(vec3 c){return mix(12.92*c,1.055*pow(max(c,0.0),vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c));}
void main(){vec4 sampleColor=tap(uv);
// Filter coverage only at transparent boundaries. Interior terrain keeps its
// full detail, with one shaded sample per pixel rather than multisample cost.
if(edgeAA){
 vec2 px=1.0/vec2(textureSize(image,0));
 vec4 a=tap(uv+vec2(px.x,0)),b=tap(uv-vec2(px.x,0));
 vec4 c=tap(uv+vec2(0,px.y)),d=tap(uv-vec2(0,px.y));
 if(a.a!=sampleColor.a||b.a!=sampleColor.a||c.a!=sampleColor.a||d.a!=sampleColor.a)sampleColor=(sampleColor*4.0+a+b+c+d)/8.0;
}
float whole=sampleColor.a;
// Faint light over the open sky (a lamp's glow), encoded and then brightened by
// the app, is more than its coverage: cut at that, every channel would be the
// same, and orange turn green. lampGain: that brightening, 0 without town lights.
sampleColor.a=max(sampleColor.a,min(1.0,lampGain*max(sampleColor.r,max(sampleColor.g,sampleColor.b))));
// Coverage filtering averages against transparent black. Undo that
// premultiplication for this straight-alpha canvas to avoid a dark fringe.
vec3 c=sampleColor.a>0.0?sampleColor.rgb/sampleColor.a:vec3(0);
if(outlines && texture(depth,uv).r<1.0){vec2 px=1.0/vec2(textureSize(depth,0));float d=distanceAt(uv),edge=0.0;
for(int k=0;k<4;k++){vec2 o=k==0?vec2(1,0):k==1?vec2(-1,0):k==2?vec2(0,1):vec2(0,-1);float nextD=distanceAt(uv+o*px);edge=max(edge,smoothstep(0.06,0.22,(nextD-d)/max(d,1.0)));}
c*=1.0-edge*0.58;}
// The forecast's rain or snow fades the terrain by its distance, before the
// clouds; fog lies under them. No screen-space rain shafts or invented storms.
// veilLaid: that before the terrain is in the frame, behind the town's lights.
vec3 v=vec3(0);
if(veil.x>0.0||veil.w>0.0){vec2 s=vec2(0.5-uv.x,uv.y-0.5)*size/radius;v=normalize(2.0*s.x*right+2.0*s.y*up+(gnomonic?1.0:1.0-dot(s,s))*forward);}
if(veil.w>0.0&&!veilLaid&&sampleColor.a>0.0)c=mix(veilColour,c,exp(-veil.w*distanceAt(uv)));
// An opaque backdrop (a sky drawn by the caller) under the terrain's coverage:
// the canvas then has no partly transparent silhouette pixels to composite.
// Clouds (premultiplied) over both: in front of the terrain where they are
// nearer, and over the sky. cloudsLaid: those before the terrain are in the
// frame already, behind the town's lights (cloudVeilFragment).
float a=sampleColor.a;
vec4 open=vec4(0),land=vec4(c,1);
if(hasClouds){
 if(a<1.0)open=cloudsAt(uv,true);
 if(a>0.0&&!cloudsLaid){vec4 k=cloudsAt(uv,false);land.rgb=k.rgb+(1.0-k.a)*c;}
}
if(hasBackdrop)open=vec4(open.rgb+(1.0-open.a)*texture(backdrop,uv).rgb,1);
if(veil.x>0.0){
 // In the frame it lies there already, with the lamps before it, in linear light.
 if(veilLaid){
  vec3 lit=linear(sampleColor.rgb);
  colour=hasBackdrop?vec4(display(linear(open.rgb)*(1.0-whole)+lit),1):vec4(display(lit/max(whole,1e-4)),whole);
  if(!hasBackdrop){vec4 both=vec4(colour.rgb*whole+(1.0-whole)*open.rgb,whole+(1.0-whole)*open.a);colour=vec4(both.a>0.0?both.rgb/both.a:vec3(0),both.a);}
  return;
 }
 if(a<1.0)open=mix(vec4(veilColour,1),open,exp(-veilAbove(v.z)));
 if(a>0.0&&veil.w<=0.0){bool sky=texture(depth,uv).r>=1.0;float d=distanceAt(uv);land.rgb=mix(veilColour,land.rgb,exp(-(sky?veilAbove(v.z):veilTo(v.z*d,d))));}
}
vec4 all=mix(open,land,a);
colour=vec4(all.a>0.0?all.rgb/all.a:vec3(0),all.a);}`;
// Town lights (nightlights.js), one point each, in physical terms: a lamp's
// illuminance at the eye over the Sun's, through the air, spread over a spot
// about a pixel wide and exposed as the scene is. Bright ones saturate and so
// look larger. pool: instead the ground each one lights: a foreshortened
// spot, where it is too far for poolFragment.
const toLinear = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, toDisplay = v => v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055;
const SHAPES = fixtureShapes();
// What a lamp near by adds to the fog's own light, cd/m² (a guess).
const FOG_LIT = .0006;
// Within about this far, m, lies the fog that they light.
const FOG_NEAR = 30;
const LUX_SUN = 1.28e5, POOLS_NEAR = 700, POOL = 24, POLES = 450, CLOSE = 10;
// place: east, north, height, candela; lamp: random, facing (nightlights.js),
// what the water sees of it, that water's height.
const LAMP_GLSL = `
uniform float bend,lift,sunAlt,windows;
${VEIL_GLSL}
vec3 lampPlace(){vec3 P=place.xyz;P.xy-=shift;P.z-=lift+bend*dot(P.xy,P.xy)/(2.0*6371008.8);return P;}
// Toward an eye at the origin, now: street lamps come on one after another in
// the dusk; windows are lit by the hour, and shine to the side they face.
float lampCandela(vec3 P){
 float other=fract(lamp.x*57.31);
 if(lamp.y<0.0)return sunAlt>-2.0-2.0*other?0.0:place.w;
 if(sunAlt>-1.0-3.0*other)return 0.0;
 if(lamp.y>8.0)return place.w*windows*0.5;
 float lit=1.0-smoothstep(windows-0.005,windows+0.005,lamp.x);
 // Some rooms are bright, more are dim.
 float bright=fract(lamp.x*311.3);
 return place.w*mix(0.25,2.3,bright*bright)*lit*max(0.0,-dot(P.xy,vec2(sin(lamp.y),cos(lamp.y)))/max(length(P.xy),1.0));
}
// Street lamps are old sodium ones (SODIUM; x 0.519, y 0.418: #ff9119 on a
// screen, here in linear light) or warm to neutral white LEDs; rooms are warm, some neutral, a few
// cool or in the blue of a television.
vec3 lampTint(){
 float other=fract(lamp.x*57.31),third=fract(lamp.x*911.7);
 if(lamp.y>=0.0)return other<0.06?vec3(0.55,0.8,1.5):other<0.16?vec3(0.95,1.0,1.1):other<0.35?vec3(1.15,1.0,0.78):mix(vec3(1.6,0.88,0.34),vec3(1.35,0.95,0.55),third);
 return lamp.y<-1.5?vec3(2.4,0.68,0.025):mix(vec3(1.25,0.98,0.66),vec3(1.08,1.0,0.88),third);
}`;
// The buildings (nightBuildings) are kept as a map around the eye, the six
// faces of a cube (north, east, south, west, up, down): the log distance to
// the first of them, and which wall that is (1 …, the nearest TOWN_WALLS;
// wallData has them) or ROOF + a roof's roofCode. It depends on where the eye is, not where it
// looks. Lights a little behind a wall still show: they hang on it, or stand
// by it.
const TOWN_WIDTH = 2048, TOWN_HEIGHT = 1024, ROOF = 65536 - ROOF_CODES, TOWN_WALLS = ROOF - 1, WALL_ROW = 512, VIEW_UNITS = [17, 18];
const TOWN_FACES = [[[0, 1, 0], [1, 0, 0]], [[1, 0, 0], [0, -1, 0]], [[0, -1, 0], [-1, 0, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 0, 1], [1, 0, 0]], [[0, 0, -1], [1, 0, 0]]];
const townVertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 wall;
layout(location=1) in vec2 rise;
layout(location=2) in vec4 corner; // w: the number, or − that of the wall whose eaves these are, from below
uniform highp sampler2D wallData;
uniform float bend,lift;
uniform vec2 shift;
uniform vec3 face,across,over;
uniform vec2 wide;
uniform bool roofs;
out vec3 at;
flat out uint number;
flat out float behind;
// From below its top a building is seen by its near walls alone: an eye
// that stands on its outline (a place is never that exact) sees out.
// (By one height for all its corners, or it would be torn.)
bool away(vec2 a,vec2 b){return dot(vec2(a.y-b.y,b.x-a.x),a)>=0.0;}
bool below(float top,vec2 a){return top>lift+bend*dot(a,a)/(2.0*6371008.8);}
void main(){
 gl_Position=vec4(2,2,2,1);at=vec3(1);behind=0.0;number=0u;
 if(roofs){
  // The eaves go with their wall: seen from inside they would hang in the air.
  if(corner.w<0.0){
   int id=int(-corner.w)-1;ivec2 cell=ivec2(id%${WALL_ROW}*4,id/${WALL_ROW});
   vec4 ab=texelFetch(wallData,cell,0);vec2 a=ab.xy-shift;
   if(away(a,ab.zw-shift)&&below(texelFetch(wallData,cell+ivec2(1,0),0).y,a))return;
  }
  number=corner.w<0.0?${ROOF + SOFFIT}u:uint(corner.w);
  vec2 p=corner.xy-shift;at=vec3(p,corner.z-lift-bend*dot(p,p)/(2.0*6371008.8));
 }else{
  number=gl_InstanceID<${TOWN_WALLS}?uint(gl_InstanceID+1):0u;
  vec2 a=wall.xy-shift,b=wall.zw-shift,p=gl_VertexID%2==0?a:b;
  bool inner=away(a,b);
  if(inner&&below(rise.y,a))return;
  // Of two houses wall to wall the front one shows; of two halves of one, from
  // tiles that overlap, always the same.
  behind=(inner?0.4:0.0)+0.1*fract(float(gl_InstanceID)*0.618034);
  at=vec3(p,(gl_VertexID<2?rise.x:rise.y)-lift-bend*dot(p,p)/(2.0*6371008.8));
 }
 gl_Position=vec4(dot(at,across)/wide.x,dot(at,over)/wide.y,0,dot(at,face));
}`;
const townFragment = `#version 300 es
precision highp float;
in vec3 at;
flat in uint number;
flat in float behind;
out uint wall;
void main(){wall=number;gl_FragDepth=log2(1.0+length(at)+behind)/14.0;}`;
const TOWN_GLSL = `
uniform highp sampler2DArray town;
// The same for what is in view, as finely as the picture: a plane before the
// eye, viewWide from its middle to its sides (0: none).
uniform highp sampler2D townView;
uniform vec3 viewRight,viewUp,viewForward;
uniform vec2 viewWide;
bool inTownView(vec3 P,out vec2 at){
 float z=dot(P,viewForward);at=vec2(0);
 if(z<=0.0||viewWide.x<=0.0)return false;
 at=vec2(dot(P,viewRight),dot(P,viewUp))/(z*viewWide);
 if(max(abs(at.x),abs(at.y))>=0.999)return false;
 at=at*0.5+0.5;return true;
}
uniform float townReach;   // m; 0: no buildings known
// Where the map has the direction of P (z: the face).
vec3 townAt(vec3 P){
 vec3 q=abs(P);
 if(q.z>max(q.x,q.y))return vec3(P.xy/q.z*0.5+0.5,P.z>0.0?4:5);
 int k=q.y>=q.x?(P.y>=0.0?0:2):(P.x>=0.0?1:3);
 vec2 f=k==0?vec2(0,1):k==1?vec2(1,0):k==2?vec2(0,-1):vec2(-1,0);
 return vec3(vec2(dot(P.xy,vec2(f.y,-f.x)),P.z)/max(max(q.x,q.y),1e-6)*0.5+0.5,k);
}
// Metres to the first building toward P.
float townWall(vec3 P){
 if(townReach<=0.0)return 1e9;
 vec2 at;float code=inTownView(P,at)?textureLod(townView,at,0.0).r:textureLod(town,townAt(P),0.0).r;
 return code>=1.0?1e9:exp2(code*14.0)-1.0;
}
bool hiddenByTown(vec3 P){return townWall(P)<length(P)*0.996-2.5;}
// Whether a building so far away shows before the ground there.
bool standsBefore(float wall,float ground){return wall<ground*0.998-0.2;}`;
// The front of a house toward v (a unit vector), from its wall itself: how
// far, which way it faces, its colour, its windows, rows of them by the storey
// from the eaves down, and doors, in the style facades.js gives it (0, not
// mapped: a plain one).
// pane, door: how much of the pixel is one; room: random numbers of the room
// behind the window. → 0 nothing known, 1 a roof (n: how far it leans which
// way; or a far wall seen from its inside, over the near one), 2 a front.
// Windows are drawn, or are points of light, by how many metres a pixel is.
// Needs sunAlt and windows (the share of rooms lit), for the shutters.
const WINDOWS_NEAR = .4, WINDOWS_FAR = .8;
const FRONT_GLSL = `
uniform highp usampler2DArray wallNumbers;
uniform highp usampler2D viewNumbers;
uniform highp sampler2D wallData;
struct Front{float far,pane,door,down,tone;vec2 n;vec3 room,paint;};
float roomHash(ivec4 k){uint h=uint(k.x)*0x9e3779b1u^uint(k.y)*0x85ebca77u^uint(k.z)*0xc2b2ae3du^uint(k.w)*0x27d4eb2fu;h=(h^h>>15)*0x2c1b3c6du;h=(h^h>>12)*0x297a2d39u;return float((h^h>>15)>>8)/16777216.0;}
// Smooth random stains, 0 to 1.
float stain(vec2 p){ivec2 i=ivec2(floor(p));vec2 f=p-floor(p);f*=f*(3.0-2.0*f);return mix(mix(roomHash(ivec4(i,1,7)),roomHash(ivec4(i+ivec2(1,0),1,7)),f.x),mix(roomHash(ivec4(i+ivec2(0,1),1,7)),roomHash(ivec4(i+ivec2(1),1,7)),f.x),f.y);}
// The share of a pixel w wide at x that lies within h of 0.
float over(float x,float h,float w){return clamp((min(h,x+0.5*w)-max(-h,x-0.5*w))/w,0.0,1.0);}
vec3 unpackColour(float c){return vec3(floor(c/65536.0),floor(mod(c,65536.0)/256.0),mod(c,256.0))/170.0;}
const vec3 PAINT[6]=vec3[6](vec3(1.12,0.97,0.70),vec3(1.12,1.04,0.88),vec3(1.10,0.88,0.76),vec3(0.95,0.94,0.92),vec3(1.15,1.12,1.06),vec3(1.05,0.86,0.62));
const vec3 ROOFS[4]=vec3[4](vec3(1.16,1.03,0.95),vec3(0.98,0.98,1.0),vec3(0.74,0.80,0.86),vec3(0.80,1.18,1.52));
int houseFront(vec3 v,float bendBy,float liftBy,vec2 shiftBy,float perPixel,out Front f){
 f=Front(1e9,0.0,0.0,0.0,0.0,vec2(0),vec3(1),vec3(1));
 vec2 near2;int id;
 if(inTownView(v,near2))id=int(texelFetch(viewNumbers,ivec2(near2*vec2(textureSize(viewNumbers,0))),0).r)-1;
 else{vec3 at=townAt(v);ivec3 size=textureSize(wallNumbers,0);id=int(texelFetch(wallNumbers,ivec3(clamp(ivec2(at.xy*vec2(size.xy)),ivec2(0),size.xy-1),int(at.z)),0).r)-1;}
 if(id<0)return 0;
 if(id>=${ROOF - 1}){
  int code=id-${ROOF - 1};float way=float(code%128)*${(2 * Math.PI / 128).toFixed(8)},steep=atan(float(code/128%8)*0.1);
  f.n=vec2(sin(way),cos(way))*sin(steep);
  // Tiles, by the house; gravel or sheet metal where it is flat; the wood
  // under the eaves.
  bool level=code/128%8==0;
  if(level&&code%128==${SOFFIT}){f.tone=-1.0;f.paint=vec3(0.9,1.0,0.95);}else f.paint=level?vec3(0.95,1.4,1.75):ROOFS[code/1024];
  return 1;
 }
 ivec2 cell=ivec2(id%${WALL_ROW}*4,id/${WALL_ROW});
 vec4 ab=texelFetch(wallData,cell,0),rise=texelFetch(wallData,cell+ivec2(1,0),0),more=texelFetch(wallData,cell+ivec2(2,0),0),look=texelFetch(wallData,cell+ivec2(3,0),0);
 vec2 a=ab.xy-shiftBy,t=ab.zw-ab.xy;
 float L=length(t);if(L<0.01)return 0;
 int style=int(more.z+0.5),rows=style==0?99:int(more.w+0.5);
 t/=L;f.n=vec2(-t.y,t.x);f.tone=fract(more.y*61.7);
 f.paint=style==0?PAINT[int(more.y*5.999)]*(0.85+0.3*fract(more.y*37.7)):unpackColour(look.z);
 float facing=dot(v.xy,f.n);if(facing>-1e-4){f.n=vec2(0);f.paint=vec3(1);return 1;}
 f.far=dot(a,f.n)/facing;
 if(f.far*perPixel>${WINDOWS_FAR.toFixed(1)})return 2;
 vec2 p=v.xy*f.far,wide=vec2(f.far*perPixel/max(-facing,0.05),f.far*perPixel*1.1);
 float z=v.z*f.far+liftBy+bendBy*dot(p,p)/(2.0*6371008.8),along=clamp(dot(p-a,t),0.0,L),near=1.0-smoothstep(${WINDOWS_NEAR.toFixed(1)},${WINDOWS_FAR.toFixed(1)},f.far*perPixel);
 float below=rise.y-z,low=z-mix(rise.z,rise.w,along/L),s=style==0?3.3:look.x,attic=style==0?0.4:look.y;
 bool OLD=style==${STYLES.old},HOUSE=style==${STYLES.house},FLATS=style==${STYLES.flats},WORKS=style==${STYLES.works},CHURCH=style==${STYLES.church},SHED=style==${STYLES.shed},GLASS=style==${STYLES.greenhouse},PUBLIC=style==${STYLES.public};
 vec3 second=unpackColour(look.w),plain=f.paint;
 if(style>0){
  // Weather and age: stains, a stone or darker foot, dirt above the ground.
  float fine=1.0-smoothstep(0.4,3.0,max(wide.x,wide.y));vec2 q=vec2(along+97.0*more.y,z);
  f.paint*=1.0+(OLD||SHED||CHURCH?0.34:0.13)*fine*(0.6*stain(q*0.4)+0.4*stain(q*vec2(1.9,1.1))-0.5);
  float foot=OLD||CHURCH||PUBLIC?0.9:0.35;
  if(!SHED&&!GLASS)f.paint=mix(f.paint,vec3(0.70,0.67,0.61),0.7*near*clamp((foot-low)/wide.y+0.5,0.0,1.0));
  f.paint*=1.0-0.22*near*exp(-max(low,0.0)/0.6);
  // Boards, or sheets with ribs.
  if(WORKS||SHED){float w=WORKS?0.6:0.24;f.paint*=1.0-0.35*near*over(fract(along/w)*w-0.5*w,0.03,wide.x);}
  // A band between the ground floor and the others.
  if((OLD||PUBLIC)&&rows>1)f.paint*=1.0+0.14*near*over(below-attic-float(rows-1)*s,0.11,wide.y);
 }
 // The columns of windows; half a window.
 float columns=max(floor(L/(OLD?2.9:HOUSE?3.5:FLATS?3.4:CHURCH?5.0:PUBLIC?2.7:2.8)),1.0),gap=L/columns;
 vec2 half2=style==0?vec2(0.55,0.75):OLD?vec2(0.5,clamp(0.24*s,0.65,1.0)):HOUSE?vec2(0.55,0.68):FLATS?vec2(0.8,0.7):CHURCH?vec2(0.5,min(0.2*s,1.9)):vec2(0.62,clamp(0.26*s,0.7,1.1));
 // The nearest door, standing on the ground there, in the place of a window
 // and as high as the others of the ground floor, if that suits a door.
 float doorAt=-1e3,sill=-1e6;vec2 leaf=WORKS?vec2(1.8,3.4):CHURCH?vec2(1.0,2.9):SHED?vec2(1.1,2.1):vec2(0.65,2.25);
 leaf.y=min(leaf.y,max(rise.y-max(rise.z,rise.w)-0.4,1.5));
 if(more.x>0.5&&!GLASS){
  float apart=L/more.x;doorAt=(min(floor(along/apart),more.x-1.0)+0.5)*apart;
  if(!WORKS&&!CHURCH&&!SHED)doorAt=(min(floor(doorAt/gap),columns-1.0)+0.5)*gap;
  sill=mix(rise.z,rise.w,doorAt/L);
  if(OLD||HOUSE||FLATS||PUBLIC)leaf.y=min(clamp(rise.y-attic-float(rows)*s+0.95+2.0*half2.y-sill,2.1,OLD||PUBLIC?3.2:2.7),max(rise.y-max(rise.z,rise.w)-0.4,1.5));
  float x=abs(along-doorAt),y=z-sill;
  // Two leaves, in a frame of stone.
  vec2 in2=clamp((leaf-vec2(x,y))/wide+0.5,0.0,1.0);
  float slit=clamp((0.02-x)/wide.x+0.5,0.0,1.0)*min(1.0,0.04/wide.x);
  f.door=in2.x*in2.y*(1.0-0.6*slit)*near;
  vec2 frame=clamp((leaf+0.18-vec2(x,y))/wide+0.5,0.0,1.0);
  f.paint*=1.0+0.3*max(frame.x*frame.y-in2.x*in2.y,0.0)*near;
 }
 if(SHED)return 2;
 if(GLASS){f.paint*=1.0-0.45*near*max(over(fract(along)-0.5,0.04,wide.x),over(fract(below/1.2)*1.2-0.6,0.04,wide.y));return 2;}
 ivec2 here=ivec2(floor(ab.xy*4.0));
 if(WORKS){
  // A ribbon of windows high up.
  if(rise.y-max(rise.z,rise.w)<4.5||L<6.0)return 2;
  float in1=over(below-1.5,0.55,wide.y)*over(along-0.5*L,0.5*L-0.8,wide.x);
  f.pane=in1*(1.0-0.8*over(fract(along/1.5)*1.5-0.75,0.05,wide.x))*near;f.down=clamp((below-0.9)/1.2,0.0,1.0);
  ivec4 k=ivec4(here,int(along/6.0),0);f.room=vec3(roomHash(k),roomHash(k.yxzw+7),roomHash(k.zwxy+13));
  return 2;
 }
 if(L<(style==0?2.8:1.9))return 2;
 float column=min(floor(along/gap),columns-1.0),middle=(column+0.5)*gap,top=below-attic,x=abs(along-middle);
 if(style>0&&top<0.0){
  // Small windows of the attic.
  if((OLD||HOUSE)&&attic>1.1&&fract(more.y*23.3)<0.65){f.pane=over(x,0.3,wide.x)*over(below-attic*0.62,0.24,wide.y)*near;f.room=vec3(1,0.5,0.3);}
  return 2;
 }
 float row=max(floor(top/s),0.0);
 if(int(row)>=rows)return 2;
 bool ground=int(row)==rows-1;
 // How far the middle of a window is below the storey's top.
 float centre=style==0?1.45:CHURCH?0.32*s:s-0.95-half2.y,one=roomHash(ivec4(here,int(column),style)),y=top-row*s;
 // Balconies: some columns of a block of flats; along the top floor of a house.
 bool long2=FLATS&&!ground&&L>7.0&&one<0.45,wood=HOUSE&&row==0.0&&rows>1&&L>6.0&&fract(more.y*17.9)<0.5;
 if(long2||wood){half2=vec2(FLATS?0.9:0.6,1.08);centre=s-1.1;}
 else if((HOUSE&&one<0.16)||(OLD&&one<0.07))return 2;
 float foot=rise.y-attic-row*s-centre-half2.y;
 if(OLD&&ground&&more.x>0.5&&one<0.6&&abs(middle-doorAt)>1.9){
  // Shops, under arches in some houses.
  float r=min(1.05,0.5*gap-0.3),spring=min(1.75,s-r-0.5),level=z-mix(rise.z,rise.w,middle/L),in1=fract(more.y*41.3)<0.5?(level<spring?r-x:r-length(vec2(x,level-spring))):min(r-x,spring+0.7-level);
  float w=max(wide.x,wide.y),hole=clamp(in1/w+0.5,0.0,1.0)*step(0.0,level)*near;
  f.paint=mix(f.paint,vec3(0.95,0.91,0.82),0.7*clamp((in1+0.2)/w+0.5,0.0,1.0)*near);
  f.pane=hole*(1.0-0.7*over(level-0.45,0.04,wide.y));f.down=0.3;f.tone=f.tone;
  ivec4 k=ivec4(here,int(column),77);f.room=vec3(roomHash(k),roomHash(k.yxzw+7),roomHash(k.zwxy+13));
  return 2;
 }
 if(foot<mix(rise.z,rise.w,middle/L)+(long2||wood?1.5:0.7)||foot<rise.x+0.5||(abs(middle-doorAt)<leaf.x+half2.x+0.3&&foot<sill+leaf.y+0.35))return 2;
 f.down=clamp((y-centre+half2.y)/(2.0*half2.y),0.0,1.0);
 float up=centre-y,tall=half2.y;
 // Round at the top in a church.
 if(CHURCH&&up>half2.y-half2.x)tall=half2.y-half2.x+sqrt(max(half2.x*half2.x-x*x,0.0));
 float in1=over(x,half2.x,wide.x),in3=over(up,tall,wide.y),bar=over(x,0.04,wide.x);
 // Two windows to a room.
 ivec4 k=ivec4(here,int(column)/2,int(row));
 f.room=vec3(roomHash(k),roomHash(k.yxzw+7),roomHash(k.zwxy+13));
 f.pane=in1*in3*(1.0-0.8*bar)*near;
 if(OLD||PUBLIC||CHURCH)f.paint=mix(f.paint,vec3(1.18,1.13,1.03),0.6*near*max(over(x,half2.x+0.13,wide.x)*over(up,tall+0.13,wide.y)-in1*in3,0.0));
 // Shutters: open beside the window, or closed over it, some not quite: the two
 // leaves ajar, or their lower half tilted outward. At night most are closed,
 // each at its own moment of the dusk, and more as people go to bed.
 if((OLD&&fract(more.y*13.7)<0.85)||(HOUSE&&!wood&&fract(more.y*13.7)<0.65)){
  ivec4 own=ivec4(here,int(column),int(row)+50);
  float when=roomHash(own),how=roomHash(own.yxzw+3),w=0.5*half2.x,glass=in1*in3,slat=mix(over(fract(y/0.12)*0.12-0.06,0.025,wide.y),0.42,smoothstep(0.05,0.11,wide.y));
  bool night=sunAlt<-1.0-5.0*roomHash(own.zwxy+5);
  vec3 leaves=second*(1.0-0.25*slat);
  if(when<(night?mix(0.93,0.5,min(windows/0.55,1.0)):0.16)){
   // open: the share of the pixel that is left open.
   float open=0.0;
   if(how<0.2){float slit=half2.x*mix(0.08,0.3,how*5.0);open=over(x,slit,wide.x);leaves*=along<middle?1.12:0.82;}
   else if(how<0.4){float hem=half2.y*mix(0.14,0.34,how*5.0-1.0);open=over(up+half2.y-0.5*hem,0.5*hem,wide.y);leaves*=up<0.0?1.15:0.95;leaves*=1.0-0.5*over(up,0.03,wide.y);}
   leaves*=1.0-0.45*over(x,0.012,wide.x);
   f.paint=mix(f.paint,leaves,glass*(1.0-open)*near);
   // Between the slats some light comes out.
   f.pane*=max(open,0.25*slat);
  }else if(gap>4.0*half2.x+0.1)f.paint=mix(f.paint,leaves,over(x-half2.x-w-0.03,w,wide.x)*over(up,half2.y,wide.y)*near);
 }
 // Roller shutters of flats, let down at night, some not to the bottom.
 if(FLATS&&fract(more.y*13.7)<0.7){
  ivec4 own=ivec4(here,int(column),int(row)+50);
  float how=roomHash(own.yxzw+3);
  if(sunAlt<-1.0-5.0*roomHash(own.zwxy+5)&&roomHash(own)<mix(0.93,0.5,min(windows/0.55,1.0))){
   float hem=how<0.35?half2.y*mix(0.2,1.0,how/0.35):0.0,open=hem>0.0?over(up+half2.y-0.5*hem,0.5*hem,wide.y):0.0,rib=mix(over(fract(y/0.06)*0.06-0.03,0.006,wide.y),0.2,smoothstep(0.015,0.04,wide.y));
   f.paint=mix(f.paint,vec3(0.95,0.92,0.84)*(1.0-0.35*rib),in1*in3*(1.0-open)*near);
   f.pane*=max(open,0.1*rib);
  }
 }
 if(long2||wood){
  float across=long2?over(x,0.5*gap-0.12,wide.x):1.0,rail=over(y-s+0.5,0.5,wide.y)*across*near;
  // In the shade of the balcony above; the front of this one.
  f.paint*=1.0-0.22*across*near*(1.0-rail)*(1.0-0.6*y/s);
  vec3 front=wood?vec3(0.40,0.26,0.16)*(1.0-0.45*over(fract(along/0.16)*0.16-0.08,0.02,wide.x)):second*(1.0-0.12*over(y-s+0.98,0.05,wide.y));
  f.paint=mix(f.paint,front,rail);f.pane*=1.0-rail;
 }
 return 2;
}
// How much light front f sends back, of what its wall would unpainted.
vec3 frontColour(Front f){return mix(mix(f.paint,mix(vec3(0.13,0.15,0.17),vec3(0.36,0.35,0.32),f.room.z*f.room.z),f.pane),mix(vec3(0.42,0.24,0.13),vec3(0.18,0.26,0.20),step(0.72,f.tone)),f.door);}`;
// The shadows of the buildings: the town as the Sun, or the Moon once it is
// the light, sees it, in three maps around the eye (half their width in m), each
// the depth of the first wall or roof. Places are in the town's own frame
// (heights as nightLights).
const SHADE_REACH = [50, 250, 1100], SHADE_SIZE = 2048, SHADE_UNIT = 10;
const shadeVertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 wall;
layout(location=1) in vec2 rise;
layout(location=2) in vec4 corner;
uniform bool roofs;
uniform vec3 side,over,toward,middle,span;
void main(){
 vec3 p=(roofs?corner.xyz:vec3(gl_VertexID%2==0?wall.xy:wall.zw,gl_VertexID<2?rise.x:rise.y))-middle;
 // What stands before the map's near end still casts its shadow.
 gl_Position=vec4(dot(p,side)/span.x,dot(p,over)/span.y,max(-dot(p,toward)/span.z,-0.999),1);
}`;
const shadeFragment = `#version 300 es
precision highp float;
void main(){}`;
const SHADE_GLSL = `
uniform highp sampler2DArrayShadow townShade;
uniform bool townShades;
uniform vec3 shadeSide,shadeOver,shadeToward,shadeMiddle[${SHADE_REACH.length}],shadeSpan[${SHADE_REACH.length}];
// How much of the light passes the buildings to p, on a surface facing n;
// slack: how far off (m) p may be.
float pastTown(vec3 p,vec3 n,float slack){
 if(!townShades)return 1.0;
 for(int k=0;k<${SHADE_REACH.length};k++){
  float texel=2.0*max(shadeSpan[k].x,shadeSpan[k].y)/float(textureSize(townShade,0).x);
  vec3 d=p+n*(slack+1.6*texel)-shadeMiddle[k],q=vec3(dot(d,shadeSide),dot(d,shadeOver),-dot(d,shadeToward))/shadeSpan[k];
  float far=max(abs(q.x),abs(q.y));
  if(far>0.98||abs(q.z)>=1.0)continue;
  float lit=0.0,t=0.5/float(textureSize(townShade,0).x);q=q*0.5+0.5;
  for(int i=0;i<4;i++)lit+=0.25*texture(townShade,vec4(q.xy+t*vec2(i%2==0?-1.0:1.0,i<2?-1.0:1.0),k,q.z));
  return k==${SHADE_REACH.length - 1}?mix(lit,1.0,smoothstep(0.85,0.98,far)):lit;
 }
 return 1.0;
}`;
const lampVertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 place;
layout(location=1) in vec4 lamp;
uniform vec3 right,up,forward,rayleigh,haze;
uniform vec2 size,shift;
${LAMP_GLSL}
${SNOW_GLSL}
uniform float radius,scale,exposure,eyeElevation,murk;
uniform bool gnomonic,pool,mapped;
uniform highp sampler2D depth;
${TOWN_GLSL}
flat out vec3 light;
flat out vec2 narrow;
flat out float reach,glow,haloed,through;
float far(vec2 p){return exp2(texelFetch(depth,clamp(ivec2(p),ivec2(0),textureSize(depth,0)-1),0).r*log2(1000001.0))-1.0;}
void main(){
 gl_Position=vec4(2,2,2,1);gl_PointSize=1.0;light=vec3(0);narrow=vec2(1);reach=through=1.0;glow=haloed=0.0;
 bool street=lamp.y<0.0;
 if(pool&&!street)return;
 vec3 P=lampPlace();if(pool)P.z-=7.7;
 float candela=lampCandela(P);
 if(candela<=0.0)return;
 float third=fract(lamp.x*911.7);
 float d=max(length(P),5.0),z=dot(P,forward),w=gnomonic?2.0*z:d+z;
 if(w<0.02*d)return;
 vec2 ndc=vec2(-2.0*radius*dot(P,right)/size.x,2.0*radius*dot(P,up)/size.y)/w;
 vec2 frame=vec2(textureSize(depth,0)),at=(ndc*0.5+0.5)*frame;
 if(any(greaterThan(abs(ndc),vec2(1.1))))return;
 // Windows close by are drawn on their walls (houseFragment).
 if(mapped&&!street&&lamp.y<8.0&&max(abs(place.x),abs(place.y))<townReach)candela*=smoothstep(${WINDOWS_NEAR.toFixed(1)},${WINDOWS_FAR.toFixed(1)},d/(radius*scale));
 // Without their houses those close by would hang in the air.
 if(!mapped&&!street&&lamp.y<8.0)candela*=smoothstep(400.0,1200.0,d);
 if(street&&!pool&&d<${CLOSE.toFixed(1)})return;
 if(candela<=0.0||hiddenByTown(P))return;
 // Beyond the known buildings (and the lamps with a mast), others hide most lamps seen from low down.
 float down=max(-P.z/d,0.0);
 if(max(abs(place.x),abs(place.y))>max(townReach,${POLES.toFixed(1)})&&lamp.z<0.5&&third>mix(0.35,1.0,smoothstep(0.0,0.3,down)))return;
 // Hidden by terrain, allowing for the simplified mesh.
 float seen=0.0,limit=d*0.985-10.0;
 for(int i=0;i<5;i++){vec2 o=i==0?vec2(0):i==1?vec2(1,0):i==2?vec2(-1,0):i==3?vec2(0,1):vec2(0,-1);if(far(at+o)>limit)seen+=0.2;}
 if(seen==0.0)return;
 // Device pixels per radian there.
 float k=dot(P,right)*dot(P,right)+dot(P,up)*dot(P,up),perRadian=0.5*radius*scale*(gnomonic?1.0+k/max(z*z,1e-6):1.0+k/(w*w));
 float h=eyeElevation+0.5*P.z;
 vec3 air=exp(-d*(rayleigh*exp(-max(h,0.0)/8000.0)+haze*exp(-max(h,0.0)/1500.0)));
 vec3 tint=lampTint();
 // The bowls of the old lamps shine more sideways than LEDs do. Far away they
 // look golden more than orange.
 if(lamp.y<-1.5)tint=mix(1.5*tint,vec3(3.6,2.3,0.9),pool?0.0:0.5*smoothstep(150.0,900.0,d));
 float spot=max(0.6,0.5*scale);vec2 sigma=vec2(spot);float peak;
 if(pool){
  vec2 real=vec2(7.0,7.0*down)/d*perRadian;sigma=max(real,vec2(spot));
  // From low down unknown houses in front hide the ground first.
  peak=0.35*smoothstep(${(POOLS_NEAR * .8).toFixed(1)},${POOLS_NEAR.toFixed(1)},d)*smoothstep(0.03,0.45,down)/${LUX_SUN.toFixed(1)}*min(candela/120.0,3.0)*real.x*real.y/(sigma.x*sigma.y);
  // A lamp that stands for many lights that many pools.
  peak*=max(1.0,candela/360.0)*mix(1.0,3.5,snowOn(P,eyeElevation,bend));
 }else peak=candela/(d*d*${LUX_SUN.toFixed(1)})*perRadian*perRadian/(6.2832*spot*spot);
 // What lies before it adds up with distance. A lamp is so bright that it would
 // show as white through nearly all of it: dim how it is shown, too.
 float lost=veilTo(P.z,d);through=pool?1.0:exp(-0.5*lost);
 light=peak*exposure*seen*air*tint*exp(-lost);
 float most=max(light.r,max(light.g,light.b));
 if(most<0.0015)return;
 float wide=max(sigma.x,sigma.y)*sqrt(2.0*log(max(most/0.002,1.7)));
 reach=min(wide+0.5,pool?120.0:32.0);
 // A lamp close by dazzles: a glow around it, some degrees wide.
 if(street&&!pool){
  glow=(1.0-smoothstep(80.0,600.0,d))*smoothstep(3.0,60.0,most);
  // In fog, rain and snow a wider one, and around lamps farther away too.
  haloed=murk*min(1.0,candela/(0.12*d*d))*(1.0-smoothstep(300.0,900.0,d));
  reach=max(reach,min(max(glow*0.09,step(0.004,haloed)*(0.05+0.13*murk)*sqrt(min(1.0,50.0/d)))*perRadian,250.0));
 }
 glow*=through;haloed*=through;
 narrow=1.0/(2.0*sigma*sigma);
 gl_Position=vec4(ndc,0,1);gl_PointSize=2.0*reach;
}`;
const lampFragment = `#version 300 es
precision highp float;
flat in vec3 light;
flat in vec2 narrow;
flat in float reach,glow,haloed,through;
uniform float brightened;
out vec4 colour;
void main(){
 vec2 p=(gl_PointCoord*2.0-1.0)*reach;
 // To nothing at the sprite's edge, where it was cut short.
 float edge=1.0-smoothstep(0.8,1.0,length(p)/reach);
 // The colour stays however bright it is, as the eye has it, but for a slightly
 // paler middle: each channel on its own would end in white.
 float most=max(light.r,max(light.g,light.b)),power=most*exp(-dot(p*p,narrow))*edge*pow(brightened,1.2);
 if(glow>0.0){float q=length(p)/reach;power+=glow*edge*3.0*pow(1.0-min(q,1.0),2.0)/(1.0+400.0*q*q);}
 if(haloed>0.0){float q=length(p)/reach;power+=haloed*edge*0.45*pow(1.0-min(q,1.0),2.0)/(1.0+9.0*q);}
 // Laid over what is behind: added up, overlapping lamps would pass the
 // brightest red there is, and orange turn yellow. The picture is brightened
 // in screen values, and this is linear light: hence the power.
 float cover=1.0-exp(-power);
 vec3 hue=light/max(most,1e-9);
 colour=vec4(cover*mix(hue,sqrt(hue),0.06*smoothstep(2.0,40.0,power)+0.6*glow*smoothstep(3.0,60.0,power))/pow(brightened,2.2),cover)*through;
 // The dark has few steps of brightness: a little noise, or the glow shows rings.
 colour.rgb+=min(colour.rgb,vec3(4e-4))*(fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(0.06711056,0.00583715))))-0.5);
}`;
// What carries the street lamps within POLES m (lampfixtures.js), in the light of
// their own lamp, so that it does not hang in the air: a mast bent over the street,
// a bracket on a wall, a cable, a lantern. lamp.zw: toward the street (armsOf). Six
// corners per line of its shape. Right before the eye there is none, nor its lamp
// (CLOSE, m): it would stand in the whole view.
const FIXTURE_GLSL = `
layout(location=2) in vec3 fixture;
// Where the houses are not shown, what hangs on them would hang in the air: masts then.
int fixtureKind(bool houses){int k=int(fixture.x+0.5);return houses?k:k==1?0:k==2?${MASTS_HUNG}:k;}`;
const poleVertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 place;
layout(location=1) in vec4 lamp;
uniform vec3 right,up,forward;
uniform vec2 size,shift;
${LAMP_GLSL}
${FIXTURE_GLSL}
uniform float radius,scale;
uniform bool gnomonic,mapped;
uniform vec4 shapes[${SHAPE_POINTS * SHAPE_KINDS}];
uniform highp sampler2D depth;
${TOWN_GLSL}
out float shine,across;
flat out vec3 tint;
out float cover,half2;
float far(vec2 p){return exp2(texelFetch(depth,clamp(ivec2(p),ivec2(0),textureSize(depth,0)-1),0).r*log2(1000001.0))-1.0;}
// On the picture, in its px from the middle.
vec2 seenAt(vec3 P){float z=dot(P,forward),w=gnomonic?2.0*z:length(P)+z;return vec2(-radius*dot(P,right),radius*dot(P,up))/w;}
vec3 pointAt(vec3 P,vec4 s){return P+vec3(-lamp.zw*fixture.z*s.x,s.y>50.0?s.y-100.0-fixture.y:s.y);}
void main(){
 gl_Position=vec4(2,2,2,1);shine=across=0.0;tint=vec3(0);cover=half2=0.0;
 int line=gl_VertexID/6,corner=gl_VertexID%6,first=fixtureKind(mapped)*${SHAPE_POINTS}+line;
 vec4 a=shapes[first],b=shapes[first+1];
 if(b.z<0.0)return;
 vec3 P=lampPlace();float d=length(P);
 if(d>${POLES.toFixed(1)}||d<${CLOSE.toFixed(1)}||lampCandela(P)<=0.0)return;
 vec3 A=pointAt(P,a),B=pointAt(P,b);
 if(dot(P,forward)<0.1*d||dot(A,forward)<0.1*d||dot(B,forward)<0.1*d||hiddenByTown(P))return;
 vec2 head=2.0*seenAt(P)/size,frame=vec2(textureSize(depth,0));
 if(any(greaterThan(abs(head),vec2(1)))||far((head*0.5+0.5)*frame)<d*0.985-10.0)return;
 // Across the line, and at a bend halfway to the next one's.
 bool end=corner==1||corner==2||corner==4,left=corner==0||corner==1||corner==3;
 vec2 p=seenAt(A),q=seenAt(B),way=normalize(q-p+vec2(0,1e-6)),next=way;
 if(end){if(line+2<${SHAPE_POINTS}){vec4 c=shapes[first+2];if(c.z>0.0)next=normalize(seenAt(pointAt(P,c))-q+way*1e-6);}}
 else if(line>0&&a.z>0.0)next=normalize(p-seenAt(pointAt(P,shapes[first-1]))+way*1e-6);
 if(dot(way,next)>0.3)way=normalize(way+next);
 vec2 aside=vec2(-way.y,way.x);vec4 s=end?b:a;
 // As wide as it is, but a pixel at least, then fainter; half a pixel more to fade at the edges.
 float pixel=1.0/scale,real=radius*abs(s.z)/d,wide=max(real,pixel),least=abs(s.z)<0.02?0.1:0.4;
 shine=s.w;half2=0.5*wide/pixel;across=(left?-1.0:1.0)*(half2+0.5);
 tint=lampTint()/1.75;cover=min(1.0,least+(1.0-least)*real/wide)*exp(-veilTo(P.z,d))*(1.0-smoothstep(${(POLES * .6).toFixed(1)},${POLES.toFixed(1)},d));
 gl_Position=vec4(2.0*((end?q:p)+aside*across*pixel)/size,0,1);
}`;
const poleFragment = `#version 300 es
precision highp float;
in float shine,across;
in float cover,half2;
flat in vec3 tint;
uniform float brightened;
out vec4 colour;
void main(){
 // Rounder toward its edges.
 float round2=1.0-0.45*pow(min(abs(across)/max(half2,0.5),1.0),2.0);
 colour=vec4(tint*shine*round2/brightened,1)*cover*clamp(half2+0.5-abs(across),0.0,1.0);
}`;
// For each of `near` (LAMP_VALUES each), toward its street, in place of what
// water sees: `toward` has the azimuths, or (surfaces kept from before) NaN: then
// across the line to the nearest lamp, on the side where that is.
function armsOf(near, toward) {
  const n = near.length / LAMP_VALUES, out = Float32Array.from(near), cells = new Map(), cell = (x, y) => `${Math.floor(x / 50)},${Math.floor(y / 50)}`;
  for (let i = 0; i < n; i++) { const k = cell(near[i * LAMP_VALUES], near[i * LAMP_VALUES + 1]); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(toward[i])) { out[i * LAMP_VALUES + 6] = Math.sin(toward[i]); out[i * LAMP_VALUES + 7] = Math.cos(toward[i]); continue; }
    const x = near[i * LAMP_VALUES], y = near[i * LAMP_VALUES + 1], close = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of cells.get(cell(x + a * 50, y + b * 50)) ?? []) if (j !== i) close.push([near[j * LAMP_VALUES] - x, near[j * LAMP_VALUES + 1] - y]);
    close.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
    const first = close[0] ?? [1, 0], back = close.find(([u, v]) => u * first[0] + v * first[1] < 0) ?? [-first[0], -first[1]];
    // Along the street from the one behind to the one ahead; the middle of both lies over it.
    let u = first[0] - back[0], v = first[1] - back[1]; const long = Math.hypot(u, v) || 1; u /= long; v /= long;
    const side = (first[0] + back[0]) * -v + (first[1] + back[1]) * u < 0 ? -1 : 1;
    out[i * LAMP_VALUES + 6] = -v * side; out[i * LAMP_VALUES + 7] = u * side;
  }
  return out;
}
// What the street lamps within POOLS_NEAR light: at every pixel the ground it
// shows, or the wall of a building before it (which is seen only so), as a
// lamp eight metres up that shines downward gives it. One quad per lamp.
const poolVertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 place;
layout(location=1) in vec4 lamp;
uniform vec3 right,up,forward,rayleigh,haze;
uniform vec2 size,shift;
${LAMP_GLSL}
${FIXTURE_GLSL}
uniform float radius,exposure,eyeElevation;
uniform bool gnomonic,mapped,housesSeen;
${TOWN_GLSL}
flat out vec3 source,light,mast;
void main(){
 gl_Position=vec4(2,2,2,1);
 vec3 P=lampPlace();source=P;light=vec3(0);
 float d=length(P),candela=lampCandela(P);
 // Its foot from under the lamp, and how much its shadow shows.
 mast=vec3(-fixture.z*lamp.zw,fixtureKind(mapped)!=0||d<${CLOSE.toFixed(1)}?0.0:1.0-smoothstep(${(POLES * .6).toFixed(1)},${POLES.toFixed(1)},d));
 if(candela<=0.0||d>${POOLS_NEAR.toFixed(1)})return;
 // A house that is not shown hides the lamp: then not its light alone, which
 // would lie on the ground from nowhere.
 if(!housesSeen&&d>=${CLOSE.toFixed(1)}&&hiddenByTown(P))return;
 vec3 air=exp(-d*(rayleigh*exp(-max(eyeElevation,0.0)/8000.0)+haze*exp(-max(eyeElevation,0.0)/1500.0)));
 light=0.35/${LUX_SUN.toFixed(1)}*min(candela/120.0,3.0)*exposure*air*lampTint()*(1.0-smoothstep(${(POOLS_NEAR * .8).toFixed(1)},${POOLS_NEAR.toFixed(1)},d));
 // Houses that are not drawn hide the ground first, seen from low down; but
 // not that under the lamps close by, whose poles show.
 if(!mapped)light*=max(smoothstep(0.03,0.45,-P.z/d),1.0-smoothstep(100.0,300.0,d));
 vec2 corner=vec2(gl_VertexID%2,gl_VertexID/2)*2.0-1.0;
 // Close by it may lie anywhere: the whole picture.
 if(d<${(POOL * 2).toFixed(1)}){gl_Position=vec4(corner,0,1);return;}
 float z=dot(P,forward)/d,w=gnomonic?2.0*z:1.0+z,a=${(POOL * 1.1).toFixed(1)}/d;
 if(w<0.1){if(w>-2.0*a)gl_Position=vec4(corner,0,1);return;}
 vec2 at=vec2(-dot(P,right),dot(P,up))/d/w;
 float wide=a*(gnomonic?1.0+4.0*dot(at,at):1.0+dot(at,at))*0.5/max(1.0-a*(1.0+2.0*length(at)),0.3);
 // Seen from low down flat, but for the walls.
 corner.y*=min(1.0,abs(P.z)/d+0.6);
 gl_Position=vec4(2.0*radius*(at+corner*wide*1.2)/size,0,1);
}`;
const poolFragment = `#version 300 es
precision highp float;
${WATER_SHARE}
flat in vec3 source,light,mast;
uniform vec3 right,up,forward;
uniform vec2 size;
uniform float radius,scale;
uniform bool gnomonic,mapped;
uniform float brightened,bend,lift,eyeElevation;
uniform vec2 shift;
uniform highp sampler2D depth,waterMask;
uniform highp usampler2D coverA,coverB;   // of the two inner rings
uniform vec2 coverExtent;
uniform ivec2 coverBlock;                 // 0: without streets; -1: no cover
uniform float streetShare,streetWet,sunAlt,windows;
${TOWN_GLSL}
${FRONT_GLSL}
${STREET_GLSL}
${SNOW_GLSL}
${VEIL_GLSL}
// The ground at q, against the light grey that lamps are set for: streets,
// what grows, or a town's grey.
vec3 groundColour(vec2 q,float pixel,float snowed){
 float far=max(abs(q.x),abs(q.y));bool inner=far<coverExtent.x;int block=inner?coverBlock.x:coverBlock.y;
 if(block<0||far>=max(coverExtent.x,coverExtent.y))return mix(vec3(0.4),vec3(1.7),snowed);
 float E=inner?coverExtent.x:coverExtent.y;vec2 uv=(q+E)/(2.0*E);
 uint c=inner?texelFetch(coverA,ivec2(uv*vec2(textureSize(coverA,0))),0).r:texelFetch(coverB,ivec2(uv*vec2(textureSize(coverB,0))),0).r;
 c&=127u;
 vec4 street=block==0?vec4(0):(inner?streetAt(coverA,E,q,pixel):streetAt(coverB,E,q,pixel))*streetShare;
 vec3 ground=c>=1u&&c<=4u||c>=9u?vec3(0.10,0.13,0.06):vec3(0.13,0.129,0.127);
 return (ground*(1.0-street.a)*(1.0-0.2*streetWet)+street.rgb*(1.0-0.45*streetWet))/0.36*(1.0-snowed*(1.0-0.7*street.a))+vec3(1.7,1.72,1.77)*snowed*(1.0-0.7*street.a);
}
out vec4 colour;
void main(){
 vec2 px=gl_FragCoord.xy/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(px.y-size.y*0.5)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward);
 float ground=exp2(texelFetch(depth,ivec2(gl_FragCoord.xy),0).r*log2(1000001.0))-1.0,wall=mapped?townWall(v):1e9;
 bool built=standsBefore(wall,ground);
 vec3 P=v*(built?wall:ground),L=source-P;
 float d=length(L);
 if(d>${POOL.toFixed(1)})discard;
 vec3 lit;
 if(built){
  Front f;
  if(houseFront(v,bend,lift,shift,1.0/(radius*scale),f)<2)discard;
  lit=1.2*64.0*max(dot(f.n,L.xy),0.0)/(d*max(d*d,30.0))*smoothstep(-4.0,3.0,L.z)*frontColour(f);
 }else lit=groundColour(P.xy+shift,ground/(radius*scale)*2.0,snowOn(P,eyeElevation,bend))*pow(max(d,4.0)/8.0,-3.0)*smoothstep(0.0,6.0,L.z)*(1.0-waterShare(texelFetch(waterMask,ivec2(gl_FragCoord.xy),0)));
 // The mast's shadow, away from the street: where the lamp is hidden behind it,
 // in part, as the lamp is wider than the mast is.
 vec2 to=P.xy-source.xy;float r=max(length(to),0.01),t=dot(mast.xy,to)/r;
 if(mast.z>0.0&&t>0.0&&r>t){
  float off=abs(mast.x*to.y-mast.y*to.x)/r,lampWide=0.14*(1.0-t/r),edge=lampWide+ground/(radius*scale)*t/r;
  lit*=1.0-0.9*mast.z*min(1.0,0.065/max(edge,0.065))*(1.0-smoothstep(max(0.065-edge,0.0),0.065+edge,off));
 }
 // Fog takes some of the light on its way down, and gives half of that back from
 // all around: paler spots with softer edges.
 if(!built&&veil.x>0.0){float kept=exp(-veil.x*d);lit=lit*kept+groundColour(P.xy+shift,ground/(radius*scale)*2.0,0.0)*0.5*(1.0-kept)*pow(max(d,4.0)/8.0,-1.5)*smoothstep(0.0,6.0,L.z);}
 // Eyes adapt to the lamps' colour, a little.
 vec3 seen=mix(light,vec3(dot(light,vec3(0.3,0.6,0.1))),0.12);
 // In linear light, and the picture is brightened in screen values
 // (lampFragment): as bright as it would be, but without losing its colour.
 vec3 power=seen*lit*(1.0-smoothstep(${(POOL / 2).toFixed(1)},${POOL.toFixed(1)},d))*pow(brightened,1.2);
 float most=max(power.r,max(power.g,power.b));
 vec3 shown=(1.0-exp(-most))*power/max(most,1e-9)/pow(brightened,2.2);
 // Laid over the light of the others, as the lamps: added up, orange turns yellow.
 // What fog, rain and snow lie before it, up to the ground seen here, hides both.
 float away=built?wall:ground;
 colour=vec4(shown,1.0-exp(-most))*exp(-veilTo(v.z*away,away));
}`;
// Before them the buildings themselves, solid, in the light of the sky, the
// Sun and the Moon, in the mountains' and the clouds' shadow. On
// those near, the windows: a share of the rooms lit (windowShare), fewer seen
// for the shutters and curtains.
// What is shown only at night comes between these altitudes of the Sun.
const DUSK = -1, NIGHT = -1.6;
export const SHOWN = ['off', 'night', 'always'];
const shareShown = (when, alt) => when === 'always' ? 1 : when === 'night' ? Math.max(0, Math.min(1, (DUSK - alt) / (DUSK - NIGHT))) : 0;
const DAYLIGHT_GLSL = `#version 300 es
precision highp float;
uniform vec3 right,up,forward,skyIrradiance,moonToward,moonLight,sunToward,sunLight;
uniform vec2 size;
uniform float radius,scale,sunAlt,bend,lift,windows,exposure,brightened,solid,eyeElevation;
uniform vec2 shift;
uniform highp sampler2D depth;
// The shadow maps of the two inner rings: of the Moon, once it is the light.
uniform sampler2D shadeA,shadeB;
uniform vec2 shadeExtent;
uniform float shadowSpread;
uniform bool shadeMoon;
${SHADOW_CODEC}
${CLOUD_GLSL}
${AERIAL_GLSL}
float aerialVisibility(vec3 p,float spread){return 1.0;}
float litAt(vec2 q){
 float far=max(abs(q.x),abs(q.y));
 if(far<shadeExtent.x)return shadowVisibility(textureLod(shadeA,q/(2.0*shadeExtent.x)+0.5,0.0),shadowSpread);
 return far<shadeExtent.y?shadowVisibility(textureLod(shadeB,q/(2.0*shadeExtent.y)+0.5,0.0),shadowSpread):1.0;
}
${TOWN_GLSL}
${SHADE_GLSL}`;
const houseFragment = `${DAYLIGHT_GLSL}
${FRONT_GLSL}
out vec4 colour;
void main(){
 vec2 px=gl_FragCoord.xy/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(px.y-size.y*0.5)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward);
 float ground=exp2(texelFetch(depth,ivec2(gl_FragCoord.xy),0).r*log2(1000001.0))-1.0;
 float wall=townWall(v);
 if(!standsBefore(wall,ground))discard;
 Front f;int kind=houseFront(v,bend,lift,shift,1.0/(radius*scale),f);
 vec3 P=v*wall,on=v*(kind==2?f.far:wall);
 vec3 n=vec3(f.n,kind==2?0.0:f.tone<0.0?-1.0:sqrt(max(1.0-dot(f.n,f.n),0.0))),albedo=kind==2?0.42*frontColour(f):vec3(0.24,0.15,0.11)*f.paint;
 float open=litAt(P.xy+shift),high=eyeElevation+P.z;
 // Older and newer tiles, moss.
 if(kind==1&&f.tone>=0.0){vec2 m=vec2(dot(P.xy+shift,vec2(-f.n.y,f.n.x)/max(length(f.n),1e-4)),P.z+lift)*vec2(1,2.2);if(dot(f.n,f.n)<1e-4)m=P.xy+shift;float fine=1.0-smoothstep(0.4,1.5,wall/(radius*scale));albedo*=1.0+0.42*fine*(0.55*stain(m*0.35)+0.45*stain(m*1.4)-0.5);}
 // (The map of the town has its texels: a roof is seen at a stair of them.)
 float lit=open*pastTown(vec3(on.xy+shift,on.z+lift+bend*dot(on.xy,on.xy)/(2.0*6371008.8)),n,kind==2?0.05:0.05+0.002*wall);
 vec3 T,air=aerialAt(P,T);
 vec3 light=skyIrradiance*(0.5+0.5*n.z)+moonLight*max(dot(n,moonToward),0.0)*(shadeMoon?lit:1.0);
 if(sunLight.r>0.0)light+=sunLight*max(dot(n,sunToward),0.0)*(shadeMoon?1.0:lit)*clShadowToward(P.xy,high,wall/radius,sunToward);
 // What the ground and the houses across the street send back, warmer.
 light+=vec3(0.26,0.23,0.19)*max(1.0-n.z,0.7*length(n.xy))*(skyIrradiance+sunLight*max(sunToward.z,0.0)*(shadeMoon?1.0:open));
 vec3 shown=1.0-exp(-(albedo*light/3.141592653589793*exposure*T+air));
 if(f.pane>0.0&&sunAlt<-1.0-3.0*f.room.y&&f.room.x<windows*0.6){
  vec3 tint=f.room.y<0.1?vec3(0.8,1.0,1.25):mix(vec3(1.7,0.8,0.25),vec3(1.4,0.95,0.55),fract(f.room.y*17.3));
  // Candela per m², through curtains; brighter toward the ceiling.
  shown+=(1.0-exp(-tint*mix(0.2,1.1,f.room.z)*mix(1.25,0.7,f.down)*exposure/${LUX_SUN.toFixed(1)}))*f.pane/brightened;
 }
 colour=vec4(min(shown,1.0)*solid,solid);
}`;
// Their shadows on the ground, drawn onto the finished terrain (its shader has
// no texture unit left for the maps): what is left of its light there, for
// ground of a usual colour.
const groundShadeFragment = `${DAYLIGHT_GLSL}
vec3 unpackNormal(vec2 v){v=v*2.0-1.0;return vec3(v,sqrt(max(0.0,1.0-dot(v,v))));}
uniform highp sampler2D normalA,normalB,waterMask;
${WATER_SHARE}
out vec4 colour;
void main(){
 vec2 px=gl_FragCoord.xy/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(px.y-size.y*0.5)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward);
 float ground=exp2(texelFetch(depth,ivec2(gl_FragCoord.xy),0).r*log2(1000001.0))-1.0;
 if(ground>${(SHADE_REACH.at(-1) * 2).toFixed(1)}||standsBefore(townWall(v),ground))discard;
 vec3 P=v*ground;vec2 G=P.xy+shift;float far=max(abs(G.x),abs(G.y));
 if(far>=shadeExtent.y)discard;
 float dark=1.0-pastTown(vec3(G,P.z+lift+bend*dot(P.xy,P.xy)/(2.0*6371008.8)),vec3(0,0,1),0.05+0.0005*ground);
 dark*=solid*(1.0-waterShare(texelFetch(waterMask,ivec2(gl_FragCoord.xy),0)));
 if(dark<0.004)discard;
 vec2 e=(far<shadeExtent.x?textureLod(normalA,G/(2.0*shadeExtent.x)+0.5,0.0):textureLod(normalB,G/(2.0*shadeExtent.y)+0.5,0.0)).rg;
 vec3 n=unpackNormal(e),T,air=aerialAt(P,T);
 vec3 sky=skyIrradiance*0.9*(0.5+0.5*n.z),from=(shadeMoon?moonLight:sunLight*clShadowToward(P.xy,eyeElevation+P.z,ground/radius,sunToward))*litAt(G),toward=shadeMoon?moonToward:sunToward,sun=from*max(dot(n,toward),0.0);
 // The lit fronts and roofs around send some back.
 vec3 back=from*vec3(0.15,0.13,0.105)*min(3.0*max(toward.z,0.0),1.0);
 vec3 k=0.15*exposure*T/3.141592653589793;
 colour=vec4((1.0-exp(-(k*(sky+sun*(1.0-dark)+back*dark)+air)))/max(1.0-exp(-(k*(sky+sun)+air)),vec3(1e-6)),1);
}`;
// The clouds before the land, when the town's lights are on: laid on the frame
// first, as the lights stand in front of them. Not on buildings, nearer still.
const cloudVeilFragment = `#version 300 es
precision highp float;
uniform vec3 right,up,forward;
uniform vec2 size;
uniform float radius,scale;
uniform bool gnomonic,mapped;
uniform highp sampler2D depth;
uniform sampler2D clouds;
${TOWN_GLSL}
${CLOUD_CUT}
out vec4 colour;
void main(){
 if(texelFetch(depth,ivec2(gl_FragCoord.xy),0).r>=1.0)discard;
 if(mapped){
  vec2 px=gl_FragCoord.xy/scale;
  float sx=(size.x*0.5-px.x)/radius,sy=(px.y-size.y*0.5)/radius,q=sx*sx+sy*sy;
  if(townWall(normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward))<1e8)discard;
 }
 vec4 k=cloudsAt(gl_FragCoord.xy/vec2(textureSize(depth,0)),false);
 if(k.a<=0.0)discard;
 vec3 c=min(k.rgb/k.a,1.0);
 colour=vec4(mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),c))*k.a,k.a);
}`;
// The veil of rain, snow and fog (postFragment's), before the town's lights: these
// stand in front of what is behind them, and fade by their own distance.
const veilFragment = `#version 300 es
precision highp float;
uniform vec3 right,up,forward,veilColour,veilGlow;
uniform vec2 size;
uniform float radius,scale;
uniform bool gnomonic,mapped;
${VEIL_GLSL}
uniform highp sampler2D depth;
${TOWN_GLSL}
out vec4 colour;
void main(){
 float at=texelFetch(depth,ivec2(gl_FragCoord.xy),0).r,far=at<1.0?exp2(at*log2(1000001.0))-1.0:1e9;
 vec2 px=gl_FragCoord.xy/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(px.y-size.y*0.5)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward);
 if(mapped)far=min(far,townWall(v));
 // Before the open sky too: postFragment lays that under it.
 float lost=far>1e8?veilAbove(v.z):veilTo(v.z*far,far);
 // The fog that the lamps light is that around the eye, in the street: most of
 // its glow lies before the ground near by already.
 colour=vec4(veilColour,1)*(1.0-exp(-lost))+vec4(veilGlow,0)*(1.0-exp(-lost*(1.0+1.0/(${FOG_NEAR.toFixed(1)}*max(veil.x,1e-6)))));
}`;
// Last, their distance goes into the frame's depth, for the clouds and the
// rain's haze: these stop at a house as at the ground (standsBefore).
const houseDepthFragment = `#version 300 es
precision highp float;
uniform vec3 right,up,forward;
uniform vec2 size;
uniform float radius,scale;
uniform bool gnomonic;
${TOWN_GLSL}
void main(){
 vec2 px=gl_FragCoord.xy/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(px.y-size.y*0.5)/radius,q=sx*sx+sy*sy,wall=townWall(normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward));
 if(wall>1e8)discard;
 gl_FragDepth=log2(1.0+(wall+0.2)/0.998)/log2(1000001.0);
}`;
// The streak each light near a shore draws on the water: at every water pixel
// the share of wave facets tilted to mirror it (Cox & Munk's Gaussian slopes,
// about the resolved waves'), so its length, width and glitter follow the
// wind. A strip from the far shore toward the eye bounds it.
const STREAK_STEPS = 6, STREAK_SECTORS = 180, SECTOR_STREAKS = 8;
const streakVertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 place;
layout(location=1) in vec4 lamp;
uniform vec3 right,up,forward,rayleigh,haze;
uniform vec2 size,shift;
${LAMP_GLSL}
uniform float radius,exposure,eyeElevation,spread;
uniform bool gnomonic;
flat out vec3 source,light;
void main(){
 gl_Position=vec4(2,2,2,1);source=light=vec3(0);
 vec3 P=lampPlace();float D=max(length(P.xy),1.0),candela=lampCandela(P)*lamp.z;
 float eye=max(lift-lamp.w,1.0),high=max(place.z-lamp.w,1.0);
 if(candela<=0.0||D<60.0)return;
 // Where flat water would mirror it, and how bright at most.
 float g=atan((eye+high)/D),away=D*high/(eye+high),s=max(spread,0.02);
 float F=0.02+0.98*pow(1.0-sin(g),5.0),calm=0.02;
 vec3 air=exp(-D*(rayleigh*exp(-max(eyeElevation,0.0)/8000.0)+haze*exp(-max(eyeElevation,0.0)/1500.0)));
 light=candela/${LUX_SUN.toFixed(1)}*exposure*air*exp(-veilTo(P.z,D))*lampTint();source=P;
 float peak=max(light.r,max(light.g,light.b))*F/((away*away+high*high)*25.13*calm*calm*max(sin(g),0.5*calm));
 if(peak<0.002)return;
 float n=min(3.2,sqrt(2.0*log(peak/0.0006))),low=max(atan(eye/D),g-2.0*n*s)-0.002,deep=min(g+2.0*n*s,1.45);
 float t=float(gl_VertexID/2)/${STREAK_STEPS.toFixed(1)},a=mix(low,deep,t*t),wide=2.0*n*s*sin(max(a,0.0))/cos(a)+0.002;
 vec2 to=P.xy/D,side=vec2(-to.y,to.x)*tan(min(wide,1.2))*(gl_VertexID%2==0?1.0:-1.0);
 vec3 v=normalize(vec3((to+side)*cos(a),-sin(a)));
 float z=dot(v,forward),w=gnomonic?2.0*z:1.0+z;
 gl_Position=vec4(-2.0*radius*dot(v,right)/size.x,2.0*radius*dot(v,up)/size.y,0,w);
}`;
const streakFragment = `#version 300 es
precision highp float;
${WATER_SHARE}
flat in vec3 source,light;
uniform vec3 right,up,forward;
uniform vec2 size;
uniform float radius,scale,bend,eyeElevation,brightened;
uniform bool gnomonic;
uniform highp sampler2D depth,waterMask;
${WATER_OPTICS}
${TOWN_GLSL}
out vec4 colour;
void main(){
 ivec2 pix=ivec2(gl_FragCoord.xy);
 vec4 flag=texelFetch(waterMask,pix,0);
 if(flag.r<0.002||wetStreet(flag))discard;
 vec2 px=gl_FragCoord.xy/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(px.y-size.y*0.5)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward);
 vec3 P=v*(exp2(texelFetch(depth,pix,0).r*log2(1000001.0))-1.0),L=source-P;
 if(hiddenByTown(P))discard;
 float d=max(length(L),4.0);
 vec3 facet=normalize(L/d-v),radial=normalize(vec3(bend*P.xy,6371008.8+eyeElevation+P.z));
 if(facet.z<0.2)discard;
 // Slope it needs beyond the resolved waves'; the rest of the slopes are
 // spread s about them.
 vec2 slope=radial.xy/radial.z-facet.xy/facet.z-(flag.ba*2.0-1.0)*WAVE_SLOPE_RANGE;
 float s2=max(0.5*WATER_M2_MAX*flag.g*flag.g,2.25e-4),c=max(-dot(v,radial),0.5*sqrt(s2)),z2=facet.z*facet.z;
 float glint=fresnelWater(-dot(v,facet))*exp(-0.5*dot(slope,slope)/s2)/(25.1327*s2*c*z2*z2);
 // In the lamp's colour, and laid over, as the lamps (lampFragment).
 float most=max(light.r,max(light.g,light.b)),cover=(1.0-exp(-most*pow(brightened,1.2)*glint/(d*d)))*flag.r;
 colour=vec4(cover*light/max(most,1e-9)/pow(brightened,2.2),cover);
}`;
// What a wet street mirrors of the street lamps within POOLS_NEAR: as the
// streaks on water, with the slopes of a film over asphalt, which at a glance
// draws each lamp out into a long streak toward the eye, broken where the
// film is thin. One strip per lamp, from its foot down to before the eye.
const WET_STEPS = 6;
const wetVertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 place;
layout(location=1) in vec4 lamp;
uniform vec3 right,up,forward,rayleigh,haze;
uniform vec2 size,shift;
${LAMP_GLSL}
uniform float radius,exposure,eyeElevation;
uniform bool gnomonic;
uniform highp sampler2D depth;
${TOWN_GLSL}
flat out vec3 source,light;
float far(vec2 p){return exp2(texelFetch(depth,clamp(ivec2(p),ivec2(0),textureSize(depth,0)-1),0).r*log2(1000001.0))-1.0;}
void main(){
 gl_Position=vec4(2,2,2,1);source=light=vec3(0);
 vec3 P=lampPlace();float d=length(P),D=max(length(P.xy),1.0),candela=lampCandela(P);
 if(candela<=0.0||d>${POOLS_NEAR.toFixed(1)}||hiddenByTown(P))return;
 // Nor where a hill hides the lamp, as far as the picture shows it.
 float z=dot(P,forward),w=gnomonic?2.0*z:d+z;
 if(w>0.1*d){vec2 at=vec2(-2.0*radius*dot(P,right)/size.x,2.0*radius*dot(P,up)/size.y)/w;if(max(abs(at.x),abs(at.y))<1.0&&far((at*0.5+0.5)*vec2(textureSize(depth,0)))<d*0.985-10.0)return;}
 vec3 air=exp(-d*(rayleigh*exp(-max(eyeElevation,0.0)/8000.0)+haze*exp(-max(eyeElevation,0.0)/1500.0)));
 source=P;light=0.5*candela/${LUX_SUN.toFixed(1)}*exposure*air*lampTint()*(1.0-smoothstep(${(POOLS_NEAR * .7).toFixed(1)},${POOLS_NEAR.toFixed(1)},d));
 float t=float(gl_VertexID/2)/${WET_STEPS.toFixed(1)},top=atan((P.z-5.0)/D),a=mix(top,min(top,0.0)-1.2,t*t);
 // Wider further down: that near the eye lies at more of an angle.
 vec2 to=P.xy/D,side=vec2(-to.y,to.x)*min(0.03+2.0/D+${(WET_SLOPE * 7).toFixed(3)}*tan(min(top-a,1.1)),1.5)*(gl_VertexID%2==0?1.0:-1.0);
 vec3 v=normalize(vec3((to+side)*cos(a),sin(a)));
 z=dot(v,forward);w=gnomonic?2.0*z:1.0+z;
 gl_Position=vec4(-2.0*radius*dot(v,right)/size.x,2.0*radius*dot(v,up)/size.y,0,w);
}`;
const wetFragment = `#version 300 es
precision highp float;
${WATER_SHARE}
flat in vec3 source,light;
uniform vec3 right,up,forward;
uniform vec2 size,shift;
uniform float radius,scale,brightened,streetShare,streetWet;
uniform bool gnomonic,mapped,housesSeen;
uniform highp sampler2D depth,waterMask;
uniform highp usampler2D coverA,coverB;   // as in poolFragment
uniform vec2 coverExtent;
uniform ivec2 coverBlock;
${WATER_OPTICS}
${TOWN_GLSL}
${STREET_GLSL}
${SNOW_GLSL}
${VEIL_GLSL}
uniform float bend,eyeElevation;
out vec4 colour;
float chance(vec2 c){return fract(sin(dot(mod(c,512.0),vec2(12.9898,78.233)))*43758.5453);}
float grain(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.0-2.0*f);return mix(mix(chance(i),chance(i+vec2(1,0)),f.x),mix(chance(i+vec2(0,1)),chance(i+vec2(1,1)),f.x),f.y);}
void main(){
 ivec2 pix=ivec2(gl_FragCoord.xy);
 vec2 px=gl_FragCoord.xy/scale;
 float sx=(size.x*0.5-px.x)/radius,sy=(px.y-size.y*0.5)/radius,q=sx*sx+sy*sy;
 vec3 v=normalize(2.0*sx*right+2.0*sy*up+(gnomonic?1.0:1.0-q)*forward);
 float ground=exp2(texelFetch(depth,pix,0).r*log2(1000001.0))-1.0;
 if(ground>${POOLS_NEAR.toFixed(1)})discard;
 vec3 P=v*ground,L=source-P;
 if(L.z<1.0)discard;
 float d=max(length(L),4.0);
 vec3 facet=normalize(L/d-v);
 if(facet.z<0.3)discard;
 const float s2=${(WET_SLOPE ** 2).toFixed(5)};
 vec2 slope=facet.xy/facet.z;
 float c=max(-v.z,0.05),z2=facet.z*facet.z,most=max(light.r,max(light.g,light.b));
 float power=most*fresnelWater(-dot(v,facet))*exp(-0.5*dot(slope,slope)/s2)/(25.1327*s2*c*z2*z2*d*d)*pow(brightened,1.2);
 if(power<0.002)discard;
 // Only where the street lies: looked up last, as it costs most.
 vec2 G=P.xy+shift;float off=max(abs(G.x),abs(G.y)),pixel=ground/(radius*scale)*2.0;
 bool inner=off<coverExtent.x;
 if(off>=max(coverExtent.x,coverExtent.y)||(inner?coverBlock.x:coverBlock.y)<=0)discard;
 if(inner)streetAt(coverA,coverExtent.x,G,pixel);else streetAt(coverB,coverExtent.y,G,pixel);
 float film=sealed*streetShare*(1.0-waterShare(texelFetch(waterMask,pix,0)))*(1.0-0.3*snowOn(P,eyeElevation,bend));
 if(film<0.01||mapped&&housesSeen&&standsBefore(townWall(v),ground))discard;
 // Thick and thin places, as far as the picture can show them.
 float deep=pixel/max(c,0.02),broken=mix(0.55,smoothstep(0.25,0.8,grain(G*1.1)),1.0-smoothstep(0.5,2.0,deep))*0.6+mix(0.5,grain(G*6.0),1.0-smoothstep(0.1,0.4,deep))*0.4;
 film*=mix(smoothstep(1.0-streetWet,1.3-streetWet,broken),0.1+1.8*broken*broken,streetWet);
 float cover=1.0-exp(-power*film);
 colour=vec4(cover*light/max(most,1e-9)/pow(brightened,2.2),cover)*exp(-veilTo(v.z*ground,ground));
}`;
function program(gl, vs, fs) {
  const shaders = [vs, fs].map((code, i) => { const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); if (!s) throw new Error('WebGL unavailable (context lost)'); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; });
  const p = gl.createProgram(); shaders.forEach((s) => gl.attachShader(p, s)); gl.linkProgram(p); shaders.forEach((s) => gl.deleteShader(s)); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p;
}
// Angular radii of the light sources' discs, for the penumbra.
const SUN_RADIUS = 0.2666 * Math.PI / 180, MOON_RADIUS = 0.259 * Math.PI / 180;
// Half the light disc's extent in slope (tan), seen along the light's azimuth.
const shadowSpread = (light, r) => { const alt = Math.atan2(light[2], Math.hypot(light[0], light[1])); return (Math.tan(Math.min(alt + r, 1.5)) - Math.tan(Math.max(alt - r, -1.5))) / 2; };
// The sky that water mirrors (the shader's waterSky): radiance × exposure
// over the azimuth from the light (0–180°, squared spacing) and the elevation
// (0–90°, squared spacing), 8 × 6. Recomputed only when the sky changes.
const waterSkyCache = new WeakMap();
function waterSkyTable(physical, light, shade) {
  const key = JSON.stringify([light, shade]), cached = waterSkyCache.get(physical);
  if (cached?.key === key) return cached.table;
  const az = Math.atan2(light[0], light[1]), table = new Float32Array(48 * 3);
  for (let j = 0; j < 6; j++) for (let i = 0; i < 8; i++) {
    const e = Math.PI / 2 * (j / 5) ** 2, a = az + Math.PI * (i / 7) ** 2;
    const L = skyRadiance(physical, [Math.cos(e) * Math.sin(a), Math.cos(e) * Math.cos(a), Math.sin(e)], Infinity, shade);
    for (let k = 0; k < 3; k++) table[(j * 8 + i) * 3 + k] = L[k] * physical.exposure;
  }
  waterSkyCache.set(physical, { key, table });
  return table;
}
// The directions a view shows: { az, half }, radians (azimuth from north, half
// its width), or null for all round (steep views). From the picture's border;
// what lies more than 50° up is sky.
export function viewWedge({ W, H, radius, rotation, gnomonic = false }) {
  const right = rotation.slice(0, 3), up = rotation.slice(3, 6), forward = rotation.slice(6, 9), az = Math.atan2(forward[0], forward[1]);
  const seen = (x, y) => {
    const r = Math.hypot(x, y) || 1e-9, angle = gnomonic ? Math.atan(2 * r / radius) : 2 * Math.atan(r / radius), a = Math.sin(angle) / r, b = Math.cos(angle);
    return [0, 1, 2].map(k => (x * right[k] + y * up[k]) * a + forward[k] * b);
  };
  // The ground under the eye in the picture: all round.
  const down = -forward[2], off = gnomonic ? (down > 0 ? radius / 2 / down : Infinity) : radius / (1 + down);
  if (Math.abs(off * right[2]) <= W / 2 && Math.abs(off * up[2]) <= H / 2) return null;
  let half = 0;
  for (let i = 0; i <= 64; i++) for (const [x, y] of [[i / 64 - .5, -.5], [i / 64 - .5, .5], [-.5, i / 64 - .5], [.5, i / 64 - .5]]) {
    const v = seen(x * W, y * H); if (v[2] > Math.sin(50 * Math.PI / 180)) continue;
    const d = Math.atan2(v[0], v[1]) - az; half = Math.max(half, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))));
  }
  return half ? { az, half } : null;
}
// The part [x0, x1] of the strip y0…y1 (m, x within ±extent) in a wedge that
// starts at `eye`; null if none of it.
export function wedgeSpan(wedge, [ex, ey], extent, y0, y1) {
  if (!wedge || wedge.half > 1.5) return [-extent, extent];
  let shape = [[-extent, y0], [extent, y0], [extent, y1], [-extent, y1]];
  for (const side of [-1, 1]) {
    // Inside: to the right of the left edge, to the left of the right one.
    const a = wedge.az + side * wedge.half, nx = -side * Math.cos(a), ny = side * Math.sin(a), depth = ([x, y]) => (x - ex) * nx + (y - ey) * ny, cut = [];
    shape.forEach((p, i) => {
      const q = shape[(i + 1) % shape.length], a = depth(p), b = depth(q);
      if (a >= 0) cut.push(p);
      if (a >= 0 !== b >= 0) { const t = a / (a - b); cut.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    });
    if (!cut.length) return null;
    shape = cut;
  }
  return [Math.min(...shape.map(p => p[0])), Math.max(...shape.map(p => p[0]))];
}
export const terrainShadowSize = gridSize => Math.min(1024, gridSize);
// The wind that roughens water (waterVariance in the scene shader), from
// draw's wind: m/s, or { speed (m/s), direction (° it blows from), gusts
// (m/s) } from the forecast's 10 m wind; null: unknown, taken as a light
// breeze. speed; gust: relative amplitude of the gusts' patches (from the
// gust factor; 0.3 if unknown); to: unit vector downwind (east, north), or
// null without a direction (no fetch, round patches). Rounded, as it keys
// the scene's cache.
export const DEFAULT_WATER_WIND = 2.5;
// Resolved waves (scene shader, waterWaves): WIND_WAVES wind waves, three
// per octave of wavelength from 0.25 m to 256 m (each jittered within its
// octave; fewer showed as a woven lattice), their directions spread around the wind (or all round without
// one), random phases; and SWELL_WAVES swell components (the sea only).
// Phases are anchored to the ground (noiseOrigin), folded in double
// precision so the shader only sees small numbers. → { waves: Float32Array
// (dir.x, dir.y, k, phase per wave), swell: Float32Array (same), swellAmp }.
export function waveSet({ to = null } = {}, sea = null, origin = [0, 0]) {
  let seed = 0x2545f491;
  const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  const along = to ? Math.atan2(to[1], to[0]) : 0, waves = new Float32Array(WIND_WAVES * 4), swell = new Float32Array(SWELL_WAVES * 4), swellAmp = [0, 0, 0];
  const put = (out, i, angle, wavelength) => {
    const k = 2 * Math.PI / wavelength, dx = Math.cos(angle), dy = Math.sin(angle);
    const phase = rand() * 2 * Math.PI + k * (dx * origin[0] + dy * origin[1]);
    out.set([dx, dy, k, phase - 2 * Math.PI * Math.floor(phase / (2 * Math.PI))], i * 4);
  };
  for (let i = 0; i < WIND_WAVES; i++) {
    // cos²-like spread: most within ±35° of the wind.
    const octave = Math.floor(i / 3), spread = to ? (rand() + rand() + rand() - 1.5) * 1.1 : rand() * 2 * Math.PI;
    put(waves, i, along + spread, 0.25 * 2 ** (octave + rand()));
  }
  // Swell from the marine forecast: { height (m), period (s), direction (° from) }.
  if (sea?.swell && sea.swell.height > 0.02 && sea.swell.period > 1) {
    const from = sea.swell.direction * Math.PI / 180, toward = Math.atan2(-Math.cos(from), -Math.sin(from)), lambda = 9.81 * sea.swell.period ** 2 / (2 * Math.PI);
    // Hs = 4σ; σ² shared by the components: amplitude √2·σ/√n each.
    const amp = sea.swell.height / 4 * Math.SQRT2 / Math.sqrt(SWELL_WAVES);
    [[0, 1], [0.14, 0.86], [-0.12, 1.18]].forEach(([turn, scale], i) => { put(swell, i, toward + turn, lambda * scale); swellAmp[i] = amp; });
  }
  return { waves, swell, swellAmp };
}
export function waterWindParameters(wind) {
  const spec = wind && typeof wind === 'object' ? wind : { speed: wind };
  const speed = Number.isFinite(spec.speed) ? Math.max(0, spec.speed) : DEFAULT_WATER_WIND;
  const gust = Number.isFinite(spec.gusts) && speed > 0.5 ? Math.min(0.6, Math.max(0.15, 0.6 * (spec.gusts / speed - 1))) : 0.3;
  const d = Number.isFinite(spec.direction) ? Math.round(spec.direction / 5) * 5 * Math.PI / 180 : null;
  const to = d == null ? null : [-Math.sin(d), -Math.cos(d)].map(v => Math.round(v * 1e4) / 1e4);
  return { speed: Math.round(speed * 4) / 4, gust: Math.round(gust * 20) / 20, to };
}
export function createTerrainRenderer(canvas, { antialias = true, shadowStep = 0.0125 } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
  if (!gl) throw new Error('Terrain shading requires WebGL2');
  const scene = program(gl, vertex, fragment), post = program(gl, screenVertex, postFragment), cloudPass = program(gl, screenVertex, cloudFragment);
  const transport=scatteringUniforms(gl,scene),aerial=createAerialPerspective(gl);
  const waterPass = program(gl, screenVertex, waterFragment), cloudMirrorPass = program(gl, screenVertex, cloudMirrorFragment);
  // Made with the first lights.
  let veilPass = null, cloudVeilPass = null, litLamps = [], litKey = '', lampPass = null, wetPass = null, polePass = null, streakPass = null, townPass = null, poolPass = null, housePass = null, houseDepthPass = null, shadePass = null, groundShadePass = null, townShade = null, townView = null, pools = null, town = null, townMap = null, lamps = null, streaks = null, lampRevision = 0;
  const normalPass = program(gl, screenVertex, normalFragment), shadowPass = program(gl, screenVertex, shadowFragment), skyPass = program(gl, screenVertex, skyFragment), shadowMix = program(gl, screenVertex, shadowMixFragment), ceilingMix = program(gl, screenVertex, ceilingMixFragment), fetchPass = program(gl, screenVertex, fetchFragment), swellPass = program(gl, screenVertex, swellFragment), featuresPass = program(gl, screenVertex, featuresFragment), ceilingPass = program(gl, screenVertex, ceilingFragment);
  // Shadow ceilings need half-float render targets; without them the air is unshadowed.
  const floatTargets = !!gl.getExtension('EXT_color_buffer_float');
  let ceilings = null, shownRadius = SUN_RADIUS, shownSpread = SUN_RADIUS;
  const empty = gl.createVertexArray(), anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
  const maxAnisotropy = anisotropy ? Math.min(8, gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1;
  let lastSceneKey = null, lastDrawnTriangles = 0, backdropTexture = null, backdropVersion = null;
  // The cloud pass's target (reduced resolution) and what it last showed.
  let cloudTarget = null, cloudTexture = null, cloudW = 0, cloudH = 0, lastCloudKey = null;
  let meshes = [], heights = null, maxHeight = 0, frame = null, framebuffer, image, depth, w = 0, h = 0, destroyed = false;
  const locations=new Map();
  const u = (p, name) => {let names=locations.get(p);if(!names){names=new Map();locations.set(p,names);}if(!names.has(name))names.set(name,gl.getUniformLocation(p,name));return names.get(name);};
  // The sharp frame (draw's detail): its target and what it holds.
  let sharp = null;
  function releaseSharp(){
    if(sharp){freeFrame(sharp);sharp=null;}
  }
  function disposeFrame(){
    if(frame){freeFrame(frame);frame=null;}
  }
  // A frame to shade into: colour (sRGB storage, linear values), the water
  // flag and depth; a half-size mipmapped copy of the colour is what water
  // mirrors. null if the GPU cannot render to it.
  function makeFrame(fw,fh){
    const f={width:fw,height:fh,image:texture(gl.SRGB8_ALPHA8,gl.RGBA,gl.UNSIGNED_BYTE,fw,fh),mask:texture(gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,fw,fh),depth:texture(gl.DEPTH_COMPONENT24,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,fw,fh)};
    f.copyWidth=Math.max(1,Math.ceil(fw/2));f.copyHeight=Math.max(1,Math.ceil(fh/2));
    f.copy=texture(gl.SRGB8_ALPHA8,gl.RGBA,gl.UNSIGNED_BYTE,f.copyWidth,f.copyHeight,{mipmaps:true});
    f.target=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,f.image,0);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,f.mask,0);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,f.depth,0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);
    let ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    f.colourTarget=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f.colourTarget);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,f.image,0);
    ok&&=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    f.copyTarget=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f.copyTarget);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,f.copy,0);
    ok&&=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    if(!ok){freeFrame(f);return null;}
    return f;
  }
  function freeFrame(f){
    for(const t of [f.target,f.colourTarget,f.copyTarget,f.cloudMirrorTarget])if(t)gl.deleteFramebuffer(t);
    for(const t of [f.image,f.mask,f.depth,f.copy,f.cloudMirror])if(t)gl.deleteTexture(t);
  }
  function texture(internal, format, type, width, height, { mipmaps = false, filter = gl.NEAREST, data = null } = {}) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    if (mipmaps) gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, internal, width, height);
    else gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // Terrain is seen at grazing angles: isotropic mipmaps alone blur it.
    if (mipmaps && anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, maxAnisotropy);
    return t;
  }
  // Meshes without height grids (synthetic tests) shade as level, unshadowed.
  const flatNormal = texture(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, 1, 1, { data: new Uint8Array([128, 128]) });
  const fullLight = texture(gl.R8, gl.RED, gl.UNSIGNED_BYTE, 1, 1, { data: new Uint8Array([255]) });
  // Encoded shadow texel for full light (SHADOW_CODEC: the largest margin).
  const litShadow = texture(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, 1, 1, { data: new Uint8Array([255, 255]) });
  const noWater = texture(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, 1, 1, { data: new Uint8Array(4) });
  // Sky map of meshes without height grids: open sky; open water far from
  // any shore (no surf).
  const fullSky = skyArray(1, new Uint8Array([255, 0, 0, 255, 0, 0, 255, 0]));
  // A ring's water map (the scene's levelMap): R = OpenStreetMap coverage
  // (filtered), G B A = the lake level relative to the eye in 24 bits
  // (−10 to +10 km, ~1 mm; 0 = no level), read per texel.
  function waterTexture(w) {
    const osm = w.osm, n = osm ? osm.size : w.size, f = w.size / n, data = new Uint8Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, v = w.levels[Math.min(w.size - 1, Math.floor((j + .5) * f)) * w.size + Math.min(w.size - 1, Math.floor((i + .5) * f))];
      const code = Number.isFinite(v) ? Math.max(1, Math.min(16777215, Math.round((v + 10000) / 20000 * 16777214) + 1)) : 0;
      data[k * 4] = osm ? osm.coverage[k] : 0; data[k * 4 + 1] = code >> 16 & 255; data[k * 4 + 2] = code >> 8 & 255; data[k * 4 + 3] = code & 255;
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    const t = texture(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, n, n, { filter: gl.LINEAR, data });
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
    return t;
  }
  const noCeiling = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, noCeiling); gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const noCover = texture(gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, 1, 1, { data: new Uint8Array([0]) });
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  // Fixed-seed random texture for ground variation (deterministic everywhere).
  const noise = (() => {
    const t = gl.createTexture(), data = new Uint8Array(256 * 256 * 4);
    let seed = 0x9e3779b9;
    for (let i = 0; i < data.length; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; data[i] = (seed >>> 0) & 255; }
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, data); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  })();
  function target(tex) { const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Terrain texture framebuffer unavailable'); return fbo; }
  // A ring's sky map: RGBA8, mipmapped, two layers (SKY_LAYERS).
  // Keeps the array binding: ring setup allocates these between uploads
  // into the heights array.
  function skyArray(size, data = null) {
    const bound = gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY), t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    const levels = data ? 1 : Math.floor(Math.log2(size)) + 1;
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, size, size, 2);
    if (data) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, size, size, 2, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, data ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, data ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (!data && anisotropy) gl.texParameterf(gl.TEXTURE_2D_ARRAY, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, maxAnisotropy);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, bound);
    return t;
  }
  // A framebuffer drawing into layers of an array texture (one attachment each).
  function layerTarget(tex, layers) {
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    layers.forEach((layer, i) => gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, tex, 0, layer));
    gl.drawBuffers(layers.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Terrain texture framebuffer unavailable');
    return fbo;
  }
  const mipmapSky = m => { gl.bindTexture(gl.TEXTURE_2D_ARRAY, m.sky); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); };
  function ringUniforms(p, rings) {
    gl.useProgram(p);
    gl.uniform1fv(u(p, 'ringExtent'), Float32Array.from({ length: 5 }, (_, k) => rings[k]?.extent ?? 1));
    gl.uniform1fv(u(p, 'ringScale'), Float32Array.from({ length: 5 }, (_, k) => rings[k]?.scale ?? 1));
    gl.uniform1fv(u(p, 'ringOffset'), Float32Array.from({ length: 5 }, (_, k) => rings[k]?.offset ?? 0));
    gl.uniform1iv(u(p, 'ringSize'), Int32Array.from({ length: 5 }, (_, k) => rings[k]?.size ?? 1));
    gl.uniform1fv(u(p, 'ringTexel'), Float32Array.from({ length: 5 }, (_, k) => rings[k] ? rings[k].extent * 2 / rings[k].size : 1));
    gl.uniform1i(u(p, 'rings'), rings.length); gl.uniform1i(u(p, 'heights'), 0);
  }
  // Land-cover materials, unless the muted-earth or pale-relief style is drawn.
  let useCover=true;
  // offset: how far (m) the eye is from where the groups' cones start. Beyond
  // the innermost ring that turns directions by a bounded angle only.
  function drawMeshes(forward=null,viewAngle=0,offset=0) {
    let triangles=0;
    meshes.forEach((m,i)=>{
      const next=m.grid&&meshes[i+1]?.grid?meshes[i+1]:m;
      [[m.normal,m.grid?m.normal:flatNormal],[next.normal,next.grid?next.normal:flatNormal],[m.shadow,m.grid?shadowOf(m):litShadow],[next.shadow,next.grid?shadowOf(next):litShadow]].forEach(([,tex],unit)=>{gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex);});
      gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D_ARRAY,m.sky??fullSky);gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D_ARRAY,next.sky??fullSky);
      gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D,m.cover??noCover);gl.activeTexture(gl.TEXTURE9);gl.bindTexture(gl.TEXTURE_2D,next.cover??noCover);
      gl.uniform1i(u(scene,'hasCover'),useCover&&!!m.cover);gl.uniform1i(u(scene,'nextHasCover'),useCover&&!!next.cover);gl.uniform2i(u(scene,'streetBlock'),useCover?m.streetBlock||0:0,useCover?next.streetBlock||0:0);
      gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,m.level??noWater);gl.uniform1i(u(scene,'ringIndex'),m.level?m.ringIndex:-1);gl.uniform1i(u(scene,'osmWater'),!!m.osmWater);
      gl.uniform1f(u(scene,'extent'),m.grid?.extent??1e9);gl.uniform1f(u(scene,'nextExtent'),next.grid?.extent??1e9);
      gl.bindVertexArray(m.vao);
      const reach=offset?offset/(0.95*(meshes[i-1]?.grid?.extent??0)):0,margin=Math.asin(Math.min(1,reach));
      if(!forward||!(reach<1)){gl.drawElements(gl.TRIANGLES,m.count,gl.UNSIGNED_INT,0);triangles+=m.count/3;return;}
      for(const group of m.groups){
        const angle=viewAngle+group.angle+margin;if(group.angle<Math.PI/2&&angle<Math.PI&&group.axis.reduce((s,v,i)=>s+v*forward[i],0)<Math.cos(angle)-1e-6)continue;
        gl.drawElements(gl.TRIANGLES,group.count,gl.UNSIGNED_INT,group.offset);triangles+=group.count/3;
      }
    });
    return triangles;
  }
  function dropLights() {
    lampRevision++;
    for (const l of [lamps, streaks, pools]) if (l) { gl.deleteVertexArray(l.vao); gl.deleteBuffer(l.buffer); if (l.more) gl.deleteBuffer(l.more); }
    if (town) { gl.deleteVertexArray(town.vao); gl.deleteBuffer(town.buffer); gl.deleteTexture(town.data); if (town.roofs) { gl.deleteVertexArray(town.roofs.vao); gl.deleteBuffer(town.roofs.buffer); } }
    lamps = streaks = pools = town = null;
  }
  // The buildings around the eye at `shift`, `lift` (TOWN_GLSL reads it).
  function mapTown(shift, lift, bend) {
    const key = [lampRevision, lift, ...shift, bend].join();
    if (!townMap) {
      // Coarser on phones: 38 MB instead of 75.
      const small = globalThis.matchMedia?.('(pointer: coarse)').matches ? .5 : 1;
      townMap = { width: TOWN_WIDTH * small, texture: gl.createTexture(), numbers: gl.createTexture(), faces: [], key: null };
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, townMap.texture); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, townMap.width, TOWN_HEIGHT, 6);
      const plain = () => { for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, v); };
      plain(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, townMap.numbers); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R16UI, townMap.width, TOWN_HEIGHT, 6); plain();
      for (let k = 0; k < 6; k++) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, townMap.texture, 0, k); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, townMap.numbers, 0, k); townMap.faces.push(f); }
    }
    if (townMap.key === key) return;
    townMap.key = key;
    // Not while it is bound for reading.
    for (const unit of [2, 14]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); }
    gl.useProgram(townPass); gl.bindVertexArray(town.vao); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.viewport(0, 0, townMap.width, TOWN_HEIGHT);
    gl.uniform1f(u(townPass, 'lift'), lift); gl.uniform1f(u(townPass, 'bend'), bend); gl.uniform2fv(u(townPass, 'shift'), shift);
    TOWN_FACES.forEach(([face, across], k) => drawTown(townMap.faces[k], face, across, face[2] ? [0, 1, 0] : [0, 0, 1], [1, 1]));
    gl.disable(gl.DEPTH_TEST);
  }
  // The walls and roofs toward `face`, `wide` from the middle to the sides.
  function drawTown(target, face, across, over, wide) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.clear(gl.DEPTH_BUFFER_BIT); gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]);
      for (const [name, v] of Object.entries({ face, across, over })) gl.uniform3fv(u(townPass, name), v); gl.uniform2fv(u(townPass, 'wide'), wide);
      gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, town.data); gl.uniform1i(u(townPass, 'wallData'), 15);
      gl.bindVertexArray(town.vao); gl.uniform1i(u(townPass, 'roofs'), 0); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, town.count);
      // Roofs show from outside only: an eye under its own sees out. (Some of
      // the maps are mirrored.)
      const mirrored = (across[1] * over[2] - across[2] * over[1]) * face[0] + (across[2] * over[0] - across[0] * over[2]) * face[1] + (across[0] * over[1] - across[1] * over[0]) * face[2] < 0;
      if (town.roofs) { gl.enable(gl.CULL_FACE); gl.cullFace(mirrored ? gl.FRONT : gl.BACK); gl.bindVertexArray(town.roofs.vao); gl.uniform1i(u(townPass, 'roofs'), 1); gl.drawArrays(gl.TRIANGLES, 0, town.roofs.count); gl.disable(gl.CULL_FACE); }
  }
  // What of the town is in view, w × h pixels: the maps around the eye are too
  // coarse to zoom in. (By straight lines, unlike the picture: a little larger.)
  function mapView({ shift, lift, bend, rotation, W, H, radius, gnomonic, w, h }) {
    const x = W / 2 / radius, y = H / 2 / radius, q = gnomonic ? 0 : Math.min(.75, x * x + y * y), wide = [x, y].map(v => Math.min(2.2, 2 * v / (1 - q)) * 1.01);
    const most = gl.getParameter(gl.MAX_TEXTURE_SIZE), size = [w, h].map((v, k) => Math.min(most, 4096, Math.ceil(v * Math.min(1.5, wide[k] / (k ? 2 * y : 2 * x)) / 64) * 64)), key = [lampRevision, lift, ...shift, bend, ...rotation, ...wide, ...size].join();
    if (townView && size.some((v, k) => v > townView.size[k])) dropView();
    if (!townView) {
      townView = { size, target: gl.createFramebuffer(), depth: texture(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, ...size), numbers: texture(gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT, ...size), key: null };
      gl.bindFramebuffer(gl.FRAMEBUFFER, townView.target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, townView.depth, 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, townView.numbers, 0);
    }
    if (townView.key === key) return;
    Object.assign(townView, { key, wide, right: rotation.slice(0, 3), up: rotation.slice(3, 6), forward: rotation.slice(6, 9) });
    for (const unit of VIEW_UNITS) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.useProgram(townPass); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.viewport(0, 0, ...townView.size);
    gl.uniform1f(u(townPass, 'lift'), lift); gl.uniform1f(u(townPass, 'bend'), bend); gl.uniform2fv(u(townPass, 'shift'), shift);
    drawTown(townView.target, townView.forward, townView.right, townView.up, wide);
    gl.disable(gl.DEPTH_TEST);
  }
  function dropView() { if (townView) { gl.deleteFramebuffer(townView.target); gl.deleteTexture(townView.depth); gl.deleteTexture(townView.numbers); } townView = null; }
  // The town as the light sees it (SHADE_GLSL), around the eye at `shift`.
  function shadeTown(light, shift) {
    const near = shift.map(v => Math.round(v / 10) * 10), key = [lampRevision, ...light, ...near].join();
    if (!townShade) {
      const size = SHADE_SIZE * (globalThis.matchMedia?.('(pointer: coarse)').matches ? .5 : 1);
      townShade = { size, texture: gl.createTexture(), layers: [], key: null };
      gl.activeTexture(gl.TEXTURE0 + SHADE_UNIT); gl.bindTexture(gl.TEXTURE_2D_ARRAY, townShade.texture); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, size, size, SHADE_REACH.length);
      for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, v);
      SHADE_REACH.forEach((_, k) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, townShade.texture, 0, k); gl.drawBuffers([gl.NONE]); townShade.layers.push(f); });
    }
    if (townShade.key === key) return;
    townShade.key = key;
    const flat = Math.hypot(light[0], light[1]) || 1e-9, side = [light[1] / flat, -light[0] / flat, 0], over = [-light[0] / flat * light[2], -light[1] / flat * light[2], flat];
    Object.assign(townShade, { side, over, toward: light });
    // As high as the land and houses there are.
    const w = town.walls, low = SHADE_REACH.map(() => Infinity), high = SHADE_REACH.map(() => -Infinity);
    for (let i = 0; i < w.length; i += WALL_VALUES) { const d = Math.max(Math.abs(w[i] - near[0]), Math.abs(w[i + 1] - near[1])); SHADE_REACH.forEach((R, k) => { if (d < 1.1 * R) { low[k] = Math.min(low[k], w[i + 4]); high[k] = Math.max(high[k], w[i + 5] + 5); } }); }
    townShade.middle = SHADE_REACH.map((_, k) => [...near, low[k] < high[k] ? (low[k] + high[k]) / 2 : 0]);
    townShade.span = SHADE_REACH.map((R, k) => { const Z = low[k] < high[k] ? (high[k] - low[k]) / 2 + 5 : 20; return [R, R * light[2] + Z * flat, 1.5 * R * flat + Z * light[2] + 50]; });
    gl.activeTexture(gl.TEXTURE0 + SHADE_UNIT); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.useProgram(shadePass); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE); gl.viewport(0, 0, townShade.size, townShade.size);
    for (const [name, v] of Object.entries({ side, over, toward: light })) gl.uniform3fv(u(shadePass, name), v);
    townShade.layers.forEach((f, k) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniform3fv(u(shadePass, 'middle'), townShade.middle[k]); gl.uniform3fv(u(shadePass, 'span'), townShade.span[k]);
      gl.bindVertexArray(town.vao); gl.uniform1i(u(shadePass, 'roofs'), 0); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, town.count);
      if (town.roofs) { gl.bindVertexArray(town.roofs.vao); gl.uniform1i(u(shadePass, 'roofs'), 1); gl.drawArrays(gl.TRIANGLES, 0, town.roofs.count); }
    });
    gl.disable(gl.DEPTH_TEST);
  }
  // The sky maps' B and A channels (featuresFragment): again when land cover
  // arrives (glaciers).
  function waterFeatures() {
    const rings = meshes.filter(m => m.grid && m.sky).sort((a, b) => a.ringIndex - b.ringIndex);
    if (!rings.length || !heights) return;
    gl.useProgram(featuresPass); gl.bindVertexArray(empty); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.colorMask(false, false, true, true);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, heights);
    for (let k = 0; k < 5; k++) {
      gl.activeTexture(gl.TEXTURE1 + k); gl.bindTexture(gl.TEXTURE_2D, rings[k]?.level ?? noWater); gl.uniform1i(u(featuresPass, 'level' + k), 1 + k);
      gl.activeTexture(gl.TEXTURE6 + k); gl.bindTexture(gl.TEXTURE_2D, rings[k]?.cover ?? noCover); gl.uniform1i(u(featuresPass, 'cover' + k), 6 + k);
      gl.activeTexture(gl.TEXTURE11 + k); gl.bindTexture(gl.TEXTURE_2D, rings[k]?.lakeIds ?? noCover); gl.uniform1i(u(featuresPass, 'lakes' + k), 11 + k);
    }
    const flags = f => Int32Array.from({ length: 5 }, (_, k) => f(rings[k]) ? 1 : 0);
    gl.uniform1iv(u(featuresPass, 'hasLevel'), flags(m => m?.level)); gl.uniform1iv(u(featuresPass, 'osm'), flags(m => m?.osmWater));
    gl.uniform1iv(u(featuresPass, 'hasCover'), flags(m => m?.cover)); gl.uniform1iv(u(featuresPass, 'hasLakes'), flags(m => m?.lakeIds));
    gl.uniform1f(u(featuresPass, 'waterTolerance'), WATER_TOLERANCE);
    rings.forEach((m, k) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.featuresTarget); gl.viewport(0, 0, m.skySize, m.skySize);
      gl.uniform1i(u(featuresPass, 'ring'), k); gl.uniform1i(u(featuresPass, 'size'), m.skySize); gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.colorMask(true, true, true, true);
    gl.activeTexture(gl.TEXTURE0); rings.forEach(mipmapSky);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  // Sentinel-2 lake colours (terrainlakes.js palette, carried by ring 0's
  // land cover): LAKE_PALETTE × rgb, −1 for none.
  let lakeColours = new Float32Array(LAKE_PALETTE * 3).fill(-1), lakeRevision = 0;
  // A ring's cover texture: land-cover classes (R8UI) or, with geological
  // colours, RGBA8UI at the drape's size: class | 128 where the drape has a
  // colour, and that sRGB colour (the scene shader's drapeOf).
  function coverTexture(m) {
    if (m.cover) gl.deleteTexture(m.cover);
    m.cover = null; m.streetBlock = 0;
    const c = m.classes, d = m.drape, s = m.streets;
    if (!c && !d) return;
    const alignment = gl.getParameter(gl.UNPACK_ALIGNMENT);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // With streets, R the classes, each in a block of texels, G the streets.
    if (!d && c && s) {
      const n = s.size, block = n / c.size, data = new Uint8Array(n * n * 2);
      for (let j = 0, k = 0; j < n; j++) { const row = Math.floor(j / block) * c.size; for (let i = 0; i < n; i++, k += 2) { data[k] = c.classes[row + Math.floor(i / block)]; data[k + 1] = s.data[j * n + i]; } }
      m.cover = texture(gl.RG8UI, gl.RG_INTEGER, gl.UNSIGNED_BYTE, n, n, { data }); m.streetBlock = block;
    } else if (!d) m.cover = texture(gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, c.size, c.size, { data: c.classes });
    else {
      const n = d.size, data = new Uint8Array(n * n * 4), f = c ? c.size / n : 0;
      for (let j = 0; j < n; j++) {
        const row = c ? Math.min(c.size - 1, Math.floor((j + .5) * f)) * c.size : 0;
        for (let i = 0; i < n; i++) {
          const k = (j * n + i) * 4, cls = c ? c.classes[row + Math.min(c.size - 1, Math.floor((i + .5) * f))] : 0;
          if (d.rgba[k + 3] < 128) { data[k] = cls; continue; }
          data[k] = cls | 128; data[k + 1] = d.rgba[k]; data[k + 2] = d.rgba[k + 1]; data[k + 3] = d.rgba[k + 2];
        }
      }
      m.cover = texture(gl.RGBA8UI, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, n, n, { data });
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, alignment);
  }
  const takeLakeColours = grids => { const c = grids?.find(g => g?.lakeColours?.length === LAKE_PALETTE * 3)?.lakeColours; if (c) { lakeColours = Float32Array.from(c); lakeRevision++; } };
  function disposeMeshes() {
    for (const m of meshes) { gl.deleteVertexArray(m.vao); m.buffers.forEach((b) => gl.deleteBuffer(b)); if (m.level) gl.deleteTexture(m.level); if (m.lakeIds) gl.deleteTexture(m.lakeIds); if (m.cover) gl.deleteTexture(m.cover); for (const name of ['normal', 'shadow', 'shadowBack', 'sky']) if (m[name]) { gl.deleteTexture(m[name]); gl.deleteFramebuffer(m[name + 'Target']); } if (m.surfTarget) { gl.deleteFramebuffer(m.surfTarget); gl.deleteFramebuffer(m.featuresTarget); } }
    if (heights) gl.deleteTexture(heights);
    if (ceilings) { gl.deleteTexture(ceilings.front); gl.deleteTexture(ceilings.back); [...ceilings.frontTargets, ...ceilings.backTargets].forEach(f => gl.deleteFramebuffer(f)); }
    meshes = []; heights = null; ceilings = null; disposeQuick();
  }
  function ceilingArray(S, layers) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RG16F, S, S, layers);
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, v);
    const targets = Array.from({ length: layers }, (_, k) => { const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, 0, k); return fbo; });
    return [t, targets];
  }
  // Light-dependent pass: one horizon march per shadow texel, then mipmaps.
  // Work is split into horizontal bands rendered into back textures; a
  // finished set replaces the visible one at once. Progressive drawing paces
  // the bands per frame (possibly fewer than one) on the frame interval that
  // the scene takes without shadow work, measured on frames that have none:
  // every 30th frame skips it on purpose. Shadows may lag; the frame rate
  // comes first. A started update finishes with its own light first.
  let shownKey = '', job = null;
  // The back textures also keep what they last held. A picture drawn aside (a
  // small one between frames of the view) only ever overwrites the shadows of
  // another such picture, so those of the view come back at no cost.
  const noShadows = () => ({ key: '', radius: SUN_RADIUS, spread: SUN_RADIUS, ceilings: false, aside: false });
  let shownAside = false, back = noShadows();
  function swapShadows() {
    for (const m of meshes) if (m.grid) { [m.shadow, m.shadowBack] = [m.shadowBack, m.shadow]; [m.shadowTarget, m.shadowBackTarget] = [m.shadowBackTarget, m.shadowTarget]; }
    const front = { key: shownKey, radius: shownRadius, spread: shownSpread, ceilings: !!ceilings?.ready, aside: shownAside };
    if (ceilings) { [ceilings.front, ceilings.back] = [ceilings.back, ceilings.front]; [ceilings.frontTargets, ceilings.backTargets] = [ceilings.backTargets, ceilings.frontTargets]; ceilings.ready = back.ceilings; }
    shownKey = back.key; shownRadius = back.radius; shownSpread = back.spread; shownAside = back.aside; back = front;
  }
  // Before a frame that needs the shadows `key`: brings back those kept, and
  // leaves in the back textures the ones that may be overwritten.
  function chooseShadows(key, aside) {
    if (job && job.aside !== aside) job = null;
    if (back.key && shownKey !== key && (shownAside || aside && back.key === key)) {
      // Older shadows of the view, now used by a picture, are the picture's.
      const older = !shownAside && !back.aside;
      swapShadows();
      if (older) shownAside = true;
    }
    // The view takes over the shadows of a picture with the same light.
    if (!aside && shownAside && shownKey === key) { shownAside = false; back.aside = true; }
  }
  const pace = { rate: 1, credit: 0, base: 0, probeIn: 3, idle: true, last: 0 };
  // Adapts the pace; true for a frame that should go without shadow work.
  function paced(t0) {
    // This frame's interval reflects the previous frame's work (pauses
    // over 250 ms are idle, not slow).
    const gap = pace.last ? t0 - pace.last : 0;
    if (gap > 0 && gap < 250) {
      if (pace.idle) pace.base = pace.base ? 0.7 * pace.base + 0.3 * gap : gap;
      else if (pace.base) {
        if (gap <= pace.base * 1.15) pace.rate = Math.min(64, pace.rate * 1.15 + 0.1);
        else if (gap > pace.base * 1.35) pace.rate = Math.max(0.2, pace.rate * 0.6);
      }
    }
    if (--pace.probeIn <= 0 || !pace.base) { pace.probeIn = 30; return true; }
    return false;
  }
  const sync = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  function shadowJob(light, sourceRadius, key, withCeilings, aside) {
    back = noShadows();
    const rings = meshes.filter(m => m.grid), bands = [];
    rings.forEach((m, k) => { const S = m.shadowSize, rows = Math.max(8, Math.ceil(S / 64)); for (let y = 0; y < S; y += rows) bands.push({ m, k, y, rows: Math.min(rows, S - y) }); });
    if (withCeilings) rings.forEach((m, k) => { const S = ceilings.size; for (let y = 0; y < S; y += 16) bands.push({ ceiling: true, k, y, rows: Math.min(16, S - y) }); });
    return { light, sourceRadius, key, rings, bands, withCeilings, aside };
  }
  function runShadowJob(count) {
    const { rings } = job;
    gl.disable(gl.DEPTH_TEST); gl.useProgram(shadowPass); gl.bindVertexArray(empty);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, heights);
    gl.uniform3fv(u(shadowPass, 'light'), job.light); gl.uniform1f(u(shadowPass, 'sourceRadius'), job.sourceRadius); gl.uniform1f(u(shadowPass, 'maxHeight'), maxHeight); gl.uniform1f(u(shadowPass, 'stepGrowth'), shadowStep);
    gl.enable(gl.SCISSOR_TEST);
    let done = 0;
    for (let n = 0; n < count && job.bands.length; n++) {
      if (job.bands[0].ceiling) {
        const { k, y, rows } = job.bands.shift(), S = ceilings.size;
        gl.useProgram(ceilingPass);
        gl.uniform3fv(u(ceilingPass, 'light'), job.light); gl.uniform1f(u(ceilingPass, 'maxHeight'), maxHeight); gl.uniform1f(u(ceilingPass, 'stepGrowth'), shadowStep);
        gl.bindFramebuffer(gl.FRAMEBUFFER, ceilings.backTargets[k]); gl.viewport(0, 0, S, S); gl.scissor(0, y, S, rows);
        gl.uniform1i(u(ceilingPass, 'ring'), k); gl.uniform1i(u(ceilingPass, 'size'), S);
        gl.uniform1f(u(ceilingPass, 'innerSkip'), k ? rings[k - 1].grid.extent - 4 * rings[k].grid.extent / S : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3); gl.useProgram(shadowPass); done += S * rows; continue;
      }
      const { m, k, y, rows } = job.bands.shift(), S = m.shadowSize;
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.shadowBackTarget); gl.viewport(0, 0, S, S); gl.scissor(0, y, S, rows);
      gl.uniform1i(u(shadowPass, 'ring'), k); gl.uniform1i(u(shadowPass, 'size'), S);
      // Hollow centres are never drawn, except where the finer ring fades in.
      gl.uniform1f(u(shadowPass, 'innerSkip'), k ? rings[k - 1].grid.extent * 0.75 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3); done += S * rows;
    }
    gl.disable(gl.SCISSOR_TEST);
    if (!job.bands.length) {
      for (const m of rings) {
        gl.bindTexture(gl.TEXTURE_2D, m.shadowBack); gl.generateMipmap(gl.TEXTURE_2D);
      }
      back = { key: job.key, radius: job.sourceRadius, spread: shadowSpread(job.light, job.sourceRadius), ceilings: job.withCeilings, aside: job.aside };
      swapShadows(); job = null;
    }
    return done;
  }
  // While the light keeps moving (time that plays, a slider) the shadows above
  // would come too late and in jumps. Then a quick set is drawn instead: half
  // as fine, only the ground in view, and whole within QUICK_FRAMES frames,
  // whatever the pace. Once the light rests, the full set replaces it.
  // Where a set takes more than a frame, it is made for where the light will
  // be once it is shown, and the picture has shadows between the last two sets.
  const QUICK_FRAMES = 4, MOST_AHEAD = 12, QUICK_MARGIN = 8 * Math.PI / 180, RESTING = 400, RESTING_FRAMES = 12;
  const moved = { key: '', at: -Infinity, still: 0, on: false, az: 0, alt: 0, pace: null, last: 0, frame: 33 };
  let quick = null, quickShown = false;
  function disposeQuick() {
    for (const set of quick ? [...quick.sets, quick.between] : []) {
      if (!set) continue; set.maps.forEach(t => gl.deleteTexture(t)); set.targets.forEach(f => gl.deleteFramebuffer(f)); if (set.ceiling) gl.deleteTexture(set.ceiling); set.ceilingTargets.forEach(f => gl.deleteFramebuffer(f)); }
    quick = null; quickShown = false;
  }
  function makeQuick() {
    const rings = meshes.filter(m => m.grid), sizes = rings.map(m => Math.max(64, m.shadowSize >> 1)), ceilingSize = ceilings ? Math.max(32, ceilings.size >> 1) : 0;
    const make = () => {
      const maps = sizes.map(S => texture(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, S, S, { mipmaps: true, filter: gl.LINEAR })), targets = maps.map(t => target(t));
      // What was never in view counts as lit.
      maps.forEach((t, k) => { gl.bindFramebuffer(gl.FRAMEBUFFER, targets[k]); gl.clearColor(1, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); });
      const [ceiling, ceilingTargets] = ceilings ? ceilingArray(ceilingSize, rings.length) : [null, []];
      ceilingTargets.forEach(f => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clearColor(-1e4, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); });
      return { maps, targets, ceiling, ceilingTargets, key: '', wedge: null, radius: SUN_RADIUS, spread: SUN_RADIUS, ceilings: false };
    };
    gl.activeTexture(gl.TEXTURE0);
    quick = { rings, sizes, ceilingSize, sets: [make(), make(), make()], between: null, make, job: null, serial: 0, part: 1 };
  }
  // Whether the light keeps moving, from one frame of the view to the next.
  function lightMoves(key, now, { az, alt }) {
    // Its pace, ° a ms, and the time a frame takes.
    const passed = now - moved.last; moved.last = now;
    if (passed > 0 && passed < RESTING) {
      const turn = ((az - moved.az + 540) % 360 - 180) / passed, rise = (alt - moved.alt) / passed;
      moved.frame += (passed - moved.frame) * .2;
      moved.pace = !moved.pace || turn * moved.pace[0] + rise * moved.pace[1] < 0 ? [turn, rise] : [moved.pace[0] + (turn - moved.pace[0]) * .3, moved.pace[1] + (rise - moved.pace[1]) * .3];
    } else if (passed) moved.pace = null;
    moved.az = az; moved.alt = alt;
    if (key !== moved.key) { moved.on = !!moved.key && now - moved.at < RESTING; moved.key = key; moved.at = now; moved.still = 0; }
    else if (++moved.still >= RESTING_FRAMES || now - moved.at >= RESTING) moved.on = false;
    return moved.on;
  }
  const covers = (wide, wedge, shift) => !wide.wedge || !!wedge && Math.hypot(shift[0] - wide.shift[0], shift[1] - wide.shift[1]) < 20 && Math.abs(Math.atan2(Math.sin(wedge.az - wide.wedge.az), Math.cos(wedge.az - wide.wedge.az))) + wedge.half <= wide.wedge.half + 1e-6;
  // The light when a set that takes so many frames has been shown as long.
  function lightAhead({ az, alt }, frames) {
    const [turn, rise] = (moved.pace ?? [0, 0]).map(v => v * moved.frame * (2 * frames - 1)), less = Math.min(1, MOST_AHEAD / Math.max(1e-9, Math.hypot(turn * Math.cos(alt * Math.PI / 180), rise)));
    return { az: az + turn * less, alt: alt + rise * less };
  }
  function quickJob(light, sourceRadius, key, withCeilings, view, shift, moonSource) {
    if (!quick) makeQuick();
    const wedge = view && view.half + QUICK_MARGIN < 1.5 ? { az: view.az, half: view.half + QUICK_MARGIN } : null, bands = [];
    const add = (k, S, count, ceiling) => {
      const E = quick.rings[k].grid.extent, rows = Math.ceil(S / count), metres = 2 * E / S;
      for (let y = 0; y < S; y += rows) {
        // Two texels more all round, for the filtering.
        const span = wedgeSpan(wedge, shift, E, (y - 2) * metres - E, (y + rows + 2) * metres - E); if (!span) continue;
        const x = Math.max(0, Math.floor((span[0] + E) / metres) - 2), end = Math.min(S, Math.ceil((span[1] + E) / metres) + 2);
        if (end > x) bands.push({ ceiling, k, x, y, columns: end - x, rows: Math.min(rows, S - y) });
      }
    };
    quick.rings.forEach((m, k) => add(k, quick.sizes[k], 8, false));
    if (withCeilings) quick.rings.forEach((m, k) => add(k, quick.ceilingSize, 4, true));
    return { light, sourceRadius, key, withCeilings, moonSource, wedge, shift: [...shift], bands, least: Math.ceil(bands.length / QUICK_FRAMES) };
  }
  function runQuickJob(count) {
    const { job, rings } = quick, set = quick.sets[2];
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(empty); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, heights); gl.enable(gl.SCISSOR_TEST);
    let done = 0;
    for (const { ceiling, k, x, y, columns, rows } of job.bands.splice(0, count)) {
      const p = ceiling ? ceilingPass : shadowPass, S = ceiling ? quick.ceilingSize : quick.sizes[k];
      gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, ceiling ? set.ceilingTargets[k] : set.targets[k]); gl.viewport(0, 0, S, S); gl.scissor(x, y, columns, rows);
      gl.uniform3fv(u(p, 'light'), job.light); gl.uniform1f(u(p, 'maxHeight'), maxHeight); gl.uniform1f(u(p, 'stepGrowth'), shadowStep * 2); if (!ceiling) gl.uniform1f(u(p, 'sourceRadius'), job.sourceRadius);
      gl.uniform1i(u(p, 'ring'), k); gl.uniform1i(u(p, 'size'), S);
      gl.uniform1f(u(p, 'innerSkip'), !k ? 0 : ceiling ? rings[k - 1].grid.extent - 4 * rings[k].grid.extent / S : rings[k - 1].grid.extent * 0.75);
      gl.drawArrays(gl.TRIANGLES, 0, 3); done += columns * rows;
    }
    gl.disable(gl.SCISSOR_TEST);
    if (!job.bands.length) {
      for (const t of set.maps) { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); }
      Object.assign(set, { key: job.key, light: job.light, moonSource: job.moonSource, wedge: job.wedge, shift: job.shift, radius: job.sourceRadius, spread: shadowSpread(job.light, job.sourceRadius), ceilings: job.withCeilings });
      quick.sets.unshift(quick.sets.pop()); quick.serial++; quick.part = 1; quick.job = null; quickShown = true;
    }
    return done;
  }
  // How far the light is from the last set but one to the last; the shadows
  // between them are made when that is between.
  function quickBetween(light) {
    const [to, from] = quick.sets; quick.part = 1;
    if (!from.key || from.moonSource !== to.moonSource || from.ceilings !== to.ceilings) return;
    const way = to.light.map((v, i) => v - from.light[i]), length = way[0] ** 2 + way[1] ** 2 + way[2] ** 2;
    // Far apart they have little to do with each other.
    if (length < 1e-9 || length > .04) return;
    const part = Math.round(Math.max(0, way.reduce((sum, v, i) => sum + v * (light[i] - from.light[i]), 0) / length) * 200) / 200;
    if (part >= 1) return;
    quick.part = part;
    const key = `${quick.serial} ${part}`, set = quick.between ||= quick.make();
    if (set.key === key) return;
    Object.assign(set, { key, radius: to.radius, spread: shadowSpread(light, to.radius), ceilings: to.ceilings });
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST); gl.bindVertexArray(empty);
    const mix = (p, kind, a, b) => { gl.useProgram(p); [a, b].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(kind, t); }); gl.uniform1i(u(p, 'from'), 0); gl.uniform1i(u(p, 'to'), 1); gl.uniform1f(u(p, 'part'), part); };
    set.maps.forEach((t, k) => {
      const S = quick.sizes[k]; mix(shadowMix, gl.TEXTURE_2D, from.maps[k], to.maps[k]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, set.targets[k]); gl.viewport(0, 0, S, S); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D);
    });
    if (to.ceilings) {
      mix(ceilingMix, gl.TEXTURE_2D_ARRAY, from.ceiling, to.ceiling); gl.viewport(0, 0, quick.ceilingSize, quick.ceilingSize);
      set.ceilingTargets.forEach((f, k) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.uniform1i(u(ceilingMix, 'ring'), k); gl.drawArrays(gl.TRIANGLES, 0, 3); });
    }
    gl.activeTexture(gl.TEXTURE0);
  }
  // The shadows this frame is drawn with: { maps (one a ring), ceiling, … }.
  let lit = { maps: null, ceiling: null, ready: false, key: '', radius: SUN_RADIUS, spread: SUN_RADIUS };
  function litBy(key, aside, light) {
    if (quickShown && !aside && shownKey !== key) { quickBetween(light); const s = quick.part < 1 ? quick.between : quick.sets[0]; return { maps: s.maps, ceiling: s.ceiling, ready: s.ceilings, key: `quick ${quick.serial} ${quick.part}`, radius: s.radius, spread: s.spread }; }
    return { maps: null, ceiling: ceilings?.front ?? null, ready: !!ceilings?.ready, key: shownKey, radius: shownRadius, spread: shownSpread };
  }
  const shadowOf = m => lit.maps?.[m.ringIndex] ?? m.shadow;
  return {
    // Land cover that arrives after the meshes (one grid per mesh, or null):
    // only its textures are uploaded; until then the slope colours show.
    setCover(grids) {
      gl.activeTexture(gl.TEXTURE8);
      grids.forEach((g, i) => {
        const m = meshes[i];
        if (!m || !g) return;
        m.classes = g; coverTexture(m);
      });
      lastSceneKey = null; if (sharp) sharp.key = null;
      takeLakeColours(grids); waterFeatures();
    },
    // Town lights (nightLights(surface)), or null, and the buildings that hide
    // them (nightBuildings(surface)), if any; setMeshes removes both.
    setLights(values, buildings = null) {
      dropLights(); lastSceneKey = null; if (sharp) sharp.key = null;
      if (buildings?.walls.length) {
        townPass ||= program(gl, townVertex, townFragment); housePass ||= program(gl, screenVertex, houseFragment); houseDepthPass ||= program(gl, screenVertex, houseDepthFragment); shadePass ||= program(gl, shadeVertex, shadeFragment); groundShadePass ||= program(gl, screenVertex, groundShadeFragment);
        // The nearest first.
        const V = WALL_VALUES, given = buildings.walls, away = Float32Array.from({ length: given.length / V }, (_, k) => Math.hypot(given[k * V] + given[k * V + 2], given[k * V + 1] + given[k * V + 3])), walls = new Float32Array(given.length);
        const place = new Uint32Array(away.length);
        Uint32Array.from(away.keys()).sort((a, b) => away[a] - away[b]).forEach((from, to) => { place[from] = to; for (let i = 0; i < V; i++) walls[to * V + i] = given[from * V + i]; });
        const vao = gl.createVertexArray(), buffer = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, walls, gl.STATIC_DRAW);
        for (const [i, n, at] of [[0, 4, 0], [1, 2, 16]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, V * 4, at); gl.vertexAttribDivisor(i, 1); }
        gl.bindVertexArray(null);
        // The nearest by their number, for houseFront.
        const kept = Math.min(TOWN_WALLS, walls.length / V), rows = Math.ceil(kept / WALL_ROW), table = new Float32Array(rows * WALL_ROW * WALL_VALUES), data = gl.createTexture();
        for (let k = 0; k < kept; k++) table.set(walls.subarray(k * V, k * V + V), k * V);
        gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, data); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, WALL_ROW * 4, rows, 0, gl.RGBA, gl.FLOAT, table);
        for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
        gl.bindTexture(gl.TEXTURE_2D, null);
        // A gable is drawn as part of its wall; eaves are known by theirs.
        const corners = Float32Array.from(buildings.roofs ?? []); for (let k = 3; k < corners.length; k += ROOF_VALUES) { const c = corners[k], under = -1 - c >= place.length, wall = c < 0 ? place[-1 - c - (under ? place.length : 0)] + 1 : 0; corners[k] = c >= 0 ? ROOF + c : wall > TOWN_WALLS ? (under ? ROOF + SOFFIT : 0) : under ? -wall : wall; }
        const roofs = corners.length ? { vao: gl.createVertexArray(), buffer: gl.createBuffer(), count: corners.length / ROOF_VALUES } : null;
        if (roofs) { gl.bindVertexArray(roofs.vao); gl.bindBuffer(gl.ARRAY_BUFFER, roofs.buffer); gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); }
        town = { data, vao, buffer, roofs, walls, count: buildings.walls.length / V, reach: buildings.reach, mapped: buildings.mapped };
      }
      if (!values?.length) return;
      lampPass ||= program(gl, lampVertex, lampFragment);
      const upload = (values, divisor) => {
        const vao = gl.createVertexArray(), buffer = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
        for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, LAMP_VALUES * 4, i * 16); gl.vertexAttribDivisor(i, divisor); }
        gl.bindVertexArray(null);
        return { vao, buffer, count: values.length / LAMP_VALUES };
      };
      lamps = upload(values, 0);
      // The street lamps near enough, wherever the eye goes on this surface.
      const near = [], toward = [], fixtures = [];
      for (let k = 0; k < values.length; k += LAMP_VALUES) if (values[k + 5] < 0 && Math.hypot(values[k], values[k + 1]) < POOLS_NEAR * 1.5) { for (let i = 0; i < LAMP_VALUES; i++) near.push(values[k + i]); const i = k / LAMP_VALUES; toward.push(values.toward?.[i] ?? NaN); fixtures.push(...values.fixtures?.length > 3 * i ? values.fixtures.subarray(3 * i, 3 * i + 3) : [0, 8, 1.5]); }
      if (near.length) { poolPass ||= program(gl, poolVertex, poolFragment); polePass ||= program(gl, poleVertex, poleFragment); pools = upload(armsOf(near, toward), 1); pools.values = near; pools.more = gl.createBuffer(); gl.bindVertexArray(pools.vao); gl.bindBuffer(gl.ARRAY_BUFFER, pools.more); gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(fixtures), gl.STATIC_DRAW); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(2, 1); gl.bindVertexArray(null); }
      // The strongest of those that water mirrors, in each direction: a
      // village close by must not take those of a town across the lake.
      const shore = [];
      for (let k = 0; k < values.length; k += LAMP_VALUES) if (values[k + 6] > .02) shore.push([k, values[k + 3] * values[k + 6] / (values[k] ** 2 + values[k + 1] ** 2 + 1e4)]);
      if (!shore.length) return;
      const taken = new Uint32Array(STREAK_SECTORS), sector = k => Math.floor((Math.atan2(values[k], values[k + 1]) / (2 * Math.PI) + 1) * STREAK_SECTORS) % STREAK_SECTORS;
      const most = shore.sort((a, b) => b[1] - a[1]).filter(([k]) => taken[sector(k)]++ < SECTOR_STREAKS), chosen = new Float32Array(most.length * LAMP_VALUES);
      most.forEach(([k], i) => chosen.set(values.subarray(k, k + LAMP_VALUES), i * LAMP_VALUES));
      streakPass ||= program(gl, streakVertex, streakFragment); streaks = upload(chosen, 1);
    },
    // The streets on the ground (streetGrids(surface)), or null; they show
    // with the land cover, under no geological colours.
    setStreets(grids) {
      gl.activeTexture(gl.TEXTURE8);
      meshes.forEach((m, i) => { const g = grids?.[i] ?? null; if (!m.grid || g === (m.streets ?? null)) return; m.streets = g; coverTexture(m); });
      lastSceneKey = null; if (sharp) sharp.key = null;
    },
    // Geological colours over the ground (Terra): one grid per mesh,
    // { size, rgba } in the cover's layout (alpha ≥ 128 where a map gives
    // a colour), or null; null for all removes them.
    setDrape(grids) {
      gl.activeTexture(gl.TEXTURE8);
      meshes.forEach((m, i) => {
        const g = grids?.[i] ?? null;
        if (!m.grid || (g === (m.drape ?? null))) return;
        m.drape = g; coverTexture(m);
      });
      // Classes are unchanged: the water features (glacier ice) stand.
      lastSceneKey = null; if (sharp) sharp.key = null;
    },
    // keepShadows: the new meshes are the same terrain from a few metres away
    // (walking), so the shadows shown stay until their own are computed.
    setMeshes(data, { keepShadows = false } = {}) {
      const kept = keepShadows && shownKey ? meshes.filter(m => m.grid).map(m => { const { shadow, shadowTarget, shadowSize, grid: { extent } } = m; m.shadow = null; return { shadow, shadowTarget, shadowSize, extent }; }) : [];
      disposeMeshes(); dropLights(); shownKey = ''; shownAside = false; back = noShadows(); job = null; lastSceneKey = null; if (sharp) sharp.key = null;
      lakeColours = new Float32Array(LAKE_PALETTE * 3).fill(-1); lakeRevision++; takeLakeColours(data.map(m => m.cover));
      if (data.filter(m => m.grid).length > 5) throw new Error('At most five terrain rings are supported');
      meshes = data.map((m) => {
        const vao = gl.createVertexArray(), buffers = []; gl.bindVertexArray(vao);
        const packed=terrainGpuMesh(m),vertexBuffer=gl.createBuffer();buffers.push(vertexBuffer);gl.bindBuffer(gl.ARRAY_BUFFER,vertexBuffer);gl.bufferData(gl.ARRAY_BUFFER,packed.vertices,gl.STATIC_DRAW);
        const stride=TERRAIN_VERTEX_STRIDE*4;
        gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,stride,0);
        const grouped=m.groups?{indices:packed.indices,groups:m.groups}:terrainDrawGroups(packed),b=gl.createBuffer();buffers.push(b);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,b);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,grouped.indices,gl.STATIC_DRAW);
        return { vao, buffers, count: m.indices.length, groups:grouped.groups, grid: m.grid ? { size: m.grid.size, extent: m.grid.extent, scale: m.grid.scale, offset: m.grid.offset } : null, source: m.grid, waterSource: m.water, coverSource: m.cover };
      });
      gl.bindVertexArray(null);
      const rings = meshes.filter(m => m.grid), dropKept = () => { for (const s of kept) if (s) { gl.deleteTexture(s.shadow); gl.deleteFramebuffer(s.shadowTarget); } };
      if (!rings.length) { dropKept(); return; }
      // All grids in one 16-bit array texture so the shadow march can switch
      // rings per sample; smaller grids use the corner of their layer.
      const layer = Math.max(...rings.map(m => m.grid.size));
      heights = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, heights);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R16UI, layer, layer, rings.length);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
      maxHeight = -Infinity;
      rings.forEach((m, k) => {
        const { heights: values, size, scale, offset } = m.source;
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, size, size, 1, gl.RED_INTEGER, gl.UNSIGNED_SHORT, values);
        // Packed grids already record their unquantized maximum. Recover the
        // same largest encoded texel without rescanning millions of heights.
        let top = 0;
        if (Number.isFinite(m.source.max)) top = Math.round((m.source.max - offset) / scale);
        else for (const v of values) if (v !== 65535 && v > top) top = v;
        maxHeight = Math.max(maxHeight, top * scale + offset);
        m.normal = texture(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, size, size, { mipmaps: true, filter: gl.LINEAR }); m.normalTarget = target(m.normal);
        m.shadowSize = terrainShadowSize(size);
        // A 16-bit margin in a byte pair (SHADOW_CODEC): linear in each
        // channel, so filtering and mipmaps work on every device.
        const old = kept[k]?.shadowSize === m.shadowSize && kept[k].extent === m.grid.extent ? kept[k] : null;
        if (old) { m.shadow = old.shadow; m.shadowTarget = old.shadowTarget; kept[k] = null; }
        else { m.shadow = texture(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, m.shadowSize, m.shadowSize, { mipmaps: true, filter: gl.LINEAR }); m.shadowTarget = target(m.shadow); }
        m.shadowBack = texture(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, m.shadowSize, m.shadowSize, { mipmaps: true, filter: gl.LINEAR }); m.shadowBackTarget = target(m.shadowBack);
        // The first progressive frame has no completed shadows yet. Show
        // initialized full-light maps until the complete back set is ready.
        if (!old) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, m.shadowTarget); gl.clearColor(1, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
          gl.bindTexture(gl.TEXTURE_2D, m.shadow); gl.generateMipmap(gl.TEXTURE_2D);
        }
        if (m.coverSource) { m.classes = m.coverSource; coverTexture(m); }
        delete m.coverSource;
        m.skySize = Math.max(64, m.shadowSize >> 1);
        m.sky = skyArray(m.skySize); m.skyTarget = layerTarget(m.sky, [0]); m.surfTarget = layerTarget(m.sky, [1]); m.featuresTarget = layerTarget(m.sky, [0, 1]); m.fetchKey = null; m.surfKey = null;
        // Water levels: nearest lookup, so neighbouring lakes never blend.
        if (m.waterSource) { m.level = waterTexture(m.waterSource); m.osmWater = !!m.waterSource.osm; }
        const ids = m.waterSource?.osm?.lakes;
        if (ids) { gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); m.lakeIds = texture(gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, m.waterSource.osm.size, m.waterSource.osm.size, { data: ids }); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2); }
        m.ringIndex = k;
        delete m.source; delete m.waterSource;
      });
      dropKept();
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      if (floatTargets) {
        const S = Math.min(256, Math.max(...rings.map(m => m.shadowSize))), make = () => ceilingArray(S, rings.length);
        const [front, frontTargets] = make(), [back, backTargets] = make();
        ceilings = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE ? { size: S, front, back, frontTargets, backTargets, ready: false } : null;
        if (!ceilings) { [front, back].forEach(t => gl.deleteTexture(t)); [...frontTargets, ...backTargets].forEach(f => gl.deleteFramebuffer(f)); }
      }
      for (const p of [normalPass, shadowPass, skyPass, fetchPass, swellPass, featuresPass, ceilingPass, scene, waterPass]) ringUniforms(p, rings.map(m => m.grid));
      gl.useProgram(normalPass); gl.bindVertexArray(empty); gl.disable(gl.DEPTH_TEST);
      rings.forEach((m, k) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.normalTarget); gl.viewport(0, 0, m.grid.size, m.grid.size);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, heights);
        gl.uniform1i(u(normalPass, 'ring'), k); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindTexture(gl.TEXTURE_2D, m.normal); gl.generateMipmap(gl.TEXTURE_2D);
      });
      gl.useProgram(skyPass);
      rings.forEach((m, k) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.skyTarget); gl.viewport(0, 0, m.skySize, m.skySize);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, heights);
        gl.uniform1i(u(skyPass, 'ring'), k); gl.uniform1i(u(skyPass, 'size'), m.skySize); gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      // What colours the water (B, A); fetch (G) waits for a wind direction.
      waterFeatures();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    // profile: wait for the GPU after each pass (diagnostics only: it stalls).
    // resolution: canvas px per CSS px of this frame, instead of the usual.
    // aside: a picture between frames of the view, which keeps its shadows.
    draw({ W, H, radius, rotation, moving = false, aside = false, sun, moon, flux, lightingSunAlt = sun.alt, solarFlux = 1, shadows = true, paper = false, outlines = false, exposure = 1, nearField = 100, farField = 150000, waterColor = true, landCover = true, cull = true, gnomonic = false, profile = false, progressive = false, atmosphere = true, atmosphereSettings = null, snow = null, precipitation = null, clouds = null, eyeElevation = 0, sky = null, noiseOrigin = [0, 0], backdrop = null, refraction = 0.13, lift = 0, shift = [0, 0], detail = 0, resolution = 0, wind = null, lakeIce = null, sea = null, windows = 0.5, brightened = 1, lights = true, buildings = 'night', streets = 'always', streetWet = 0 }) {
      // globalThis.IMKS_WATER_WIND and IMKS_WATER_SEA override the wind and the
      // sea (renders for comparison).
      const water = waterWindParameters(globalThis.IMKS_WATER_WIND ?? wind);
      if (globalThis.IMKS_WATER_SEA !== undefined) sea = globalThis.IMKS_WATER_SEA;
      if (destroyed || gl.isContextLost()) return;
      const start = performance.now(), scale = resolution || moving && Math.min(1, Math.sqrt(900000 / (W * H))) || Math.min(1.5, devicePixelRatio || 1), width = Math.max(1,Math.round(W * scale)), height = Math.max(1,Math.round(H * scale));
      if (width !== w || height !== h) {
        w = width; h = height;
        disposeFrame();
        frame = makeFrame(w, h);
        if (!frame) { w = h = 0; throw new Error('Scene framebuffer unavailable'); }
        ({ target: framebuffer, image, depth } = frame);
      }
      const moonSource = sun.alt < -6, source = moonSource ? moon : sun, light = lightVector(source.az, source.alt);
      // Shadows follow a light direction quantised to 0.05°, so ordinary
      // playback reuses them; diffuse lighting uses the exact direction.
      const mapLight = lightVector(Math.round(source.az*20)/20, Math.round(source.alt*20)/20), withCeilings = !!(ceilings && atmosphere && !paper), key = JSON.stringify([mapLight, moonSource, withCeilings]);
      let shadowMs = 0, shadowGpuMs = 0, shadowTexels = 0;
      if (shadows && heights) chooseShadows(key, aside);
      const moves = shadows && !!heights && !aside && lightMoves(key, start, source) && progressive;
      const wedge = shadows && heights && !aside && (moves || quickShown) && shownKey !== key ? viewWedge({ W, H, radius, rotation, gnomonic }) : null;
      // Also at rest, if the view turns to what the quick set does not cover.
      const hasty = progressive && !aside && shownKey !== key && (moves || quickShown) && !!heights && shadows;
      if (hasty && moves && job) job = null;
      if (hasty && !quick?.job && (quick?.sets[0].key !== key || !covers(quick.sets[0], wedge, shift))) {
        const make = (light, name) => quickJob(light, moonSource ? MOON_RADIUS : SUN_RADIUS, name, withCeilings, wedge, shift, moonSource);
        let next = make(mapLight, key);
        const frames = Math.ceil(next.bands.length / Math.max(next.least, Math.floor(pace.rate)));
        // At rest, or done within this frame: of the light itself.
        if (moves && frames > 1 && moved.pace && !moved.still) { const to = lightAhead(source, frames); next = make(lightVector(to.az, to.alt), `ahead ${to.az} ${to.alt}`); }
        quick.job = next;
      }
      if (!hasty && quick && !aside) { quick.job = null; if (shownKey === key) quickShown = false; }
      if (hasty && (moves || quick.job)) {
        const t0 = performance.now(), probing = paced(t0);
        if (quick.job) shadowTexels = runQuickJob(probing ? quick.job.least : Math.max(quick.job.least, Math.floor(pace.rate)));
        if (profile) { sync(); shadowGpuMs = performance.now() - t0; }
        shadowMs = performance.now() - t0;
      } else if (shadows && heights && (job || shownKey !== key)) {
        const t0 = performance.now();
        // In sync, an unfinished job for an older light is dropped, not finished.
        if (!progressive && job && job.key !== key) job = null;
        if (!job) job = shadowJob(mapLight, moonSource ? MOON_RADIUS : SUN_RADIUS, key, withCeilings, aside);
        // Initial shadows use the same frame budget as later updates, so
        // opening a surface cannot submit the entire lighting job at once.
        if (!progressive) shadowTexels = runShadowJob(Infinity);
        else {
          if (!paced(t0)) {
            pace.credit = Math.min(pace.credit + pace.rate, 64);
            const n = Math.floor(pace.credit); pace.credit -= n;
            shadowTexels = n ? runShadowJob(n) : 0;
          }
        }
        if (profile) { sync(); shadowGpuMs = performance.now() - t0; }
        shadowMs = performance.now() - t0;
      }
      lit = litBy(key, aside, light);
      // clouds: { layers, origin, drift, light: cloudLight(), scale } from the
      // forecast; their pattern also shades the terrain (shadows).
      const cloudSpec = clouds && !paper && atmosphere && clouds.layers?.length ? clouds : null;
      const physical=atmosphere?(sky?.physical||physicalSky(atmosphereSettings,eyeElevation,{alt:sun.alt,vector:lightVector(sun.az,sun.alt),flux:solarFlux},moon?{alt:moon.alt,vector:lightVector(moon.az,moon.alt),illum:(1+Math.cos((moon.phase??180)*Math.PI/180))/2}:null)):null;
      const cloudList=cloudSpec&&physical?cloudUniforms(cloudSpec.layers,{physical,eye:eyeElevation,origin:cloudSpec.origin||[0,0],drift:cloudSpec.drift,cover:cloudSpec.cover}):null;
      // The haze under the clouds gets the light they let through.
      const airShade=cloudSpec&&physical?cloudShade(cloudSpec.layers,physical):null;
      const hazeOf=()=>{const level=Math.hypot(rotation[6],rotation[7])||1;return displayRadiance(skyRadiance(physical,[rotation[6]/level,rotation[7]/level,0],Infinity,airShade),physical.exposure);};
      // Inside fog the light comes from all around: what falls on it, most of it
      // given back, nearly without a colour; and in a town at night that of the lamps.
      const veilColour=()=>{
        if(!fog||rains)return hazeOf();
        const up=sun=>sun[2]>0?sourceTransmission(physical.medium,Math.max(0,eyeElevation),sun[2]).map(v=>v*sun[2]*(cloudFactors?.direct??1)):[0,0,0],bySun=up(physical.sun),byMoon=up(physical.moon),falling=(physical.irradiance||[0,0,0]).map((v,k)=>(v*(cloudFactors?.diffuse??1)+bySun[k]*physical.solarFlux+byMoon[k]*(physical.moonFlux||0))*.7/Math.PI),grey=(falling[0]+falling[1]+falling[2])/3;
        const shown=displayRadiance(falling.map(v=>.25*v+.75*grey),physical.exposure*exposure).map(toLinear),glow=lampGlow();
        return shown.map((v,k)=>v+glow[k]).map(toDisplay);
      };
      // In linear light, as shown.
      const lampGlow=()=>fog&&!rains&&lightsOn?townGlow().map(v=>(1-Math.exp(-v*physical.exposure*exposure/LUX_SUN*brightened**1.2))/brightened**2.2):[0,0,0];
      // The lamps around the eye, as they light the fog there, cd/m².
      const townGlow=()=>{
        const sum=[0,0,0],near=pools?.values,lit=1-Math.exp(-150*fog.density);if(near)for(let k=0;k<near.length;k+=LAMP_VALUES){const d=Math.hypot(near[k]-shift[0],near[k+1]-shift[1],near[k+2]-lift),w=FOG_LIT*near[k+3]/120*Math.exp(-d/90),tint=near[k+5]<-1.5?[2.4,.68,.025]:[1.17,.99,.77];if(sun.alt<-3)for(let i=0;i<3;i++)sum[i]+=w*lit*tint[i];}
        return sum;
      };
      // Old form: clouds = { direct, diffuse } only (no pattern).
      const cloudFactors=cloudSpec?.light||(clouds&&'diffuse' in clouds?clouds:null);
      // Camera/lighting-independent UI redraws and unfinished shadow bands
      // leave the visible terrain unchanged. Keep its shaded colour/depth
      // textures, and only present them again until something visible changes.
      // windows: the share of rooms lit (nightlights.js windowShare).
      // brightened: how much the app brightens the picture afterwards; what
      // the lamps light is that much darker, not to burn out.
      // lights: whether the towns have any; buildings, streets: when they are
      // shown (SHOWN).
      const lightsOn=lights&&!!lamps&&sun.alt<DUSK&&!!physical&&!paper,windowsLit=lightsOn?Math.round(windows*250)/250:0;
      const snowLine=[snow?.line??0,snow?.width??0,snow?.south??0,snow&&Number.isFinite(snow.line)?1:0],murk=murkOf(precipitation);
      // Rain and snow hide by themselves, without a layer of fog too: that would lie
      // before the sky and not before the clouds that hide the mountains.
      const rains=!!(atmosphere&&precipitation?.active&&precipitation.visibility),fog=atmosphere&&physical&&!rains?fogOf(precipitation):null;
      const veil=[fog?.density??0,fog?.depth??1,lift,rains?3.912/precipitation.visibility:0],veiled=lightsOn&&(rains||!!fog);
      // Only while something falls: this looks at every wall.
      const falls=lightsOn&&pools&&precipitation?.active,nextLit=falls?JSON.stringify([lampRevision,shift,lift,refraction,sun.alt>-5?Math.round(sun.alt*10):-5]):'';
      if(nextLit!==litKey){litKey=nextLit;litLamps=falls?lampsNear(pools.values,{meshes,town,sunAlt:sun.alt,shift,lift,bend:1-refraction}):[];}
      const houseShare=town?.mapped&&physical&&!paper?shareShown(buildings,sun.alt):0,streetShare=shareShown(streets,sun.alt);
      const volumeShadows = !!(shadows && atmosphere && !paper && lit.ready);
      const sceneKey=JSON.stringify([lampRevision,lightsOn?[windowsLit,brightened]:0,houseShare,streetShare,streetWet,lightsOn?[murk,veiled&&precipitation.visibility,rains,!!cloudList?.length&&moving]:0,w,h,W,H,radius,gnomonic,rotation,water,sea,lakeRevision,lakeIce?Array.from(lakeIce,v=>Math.round(v*2)).join():null,light,lightingSunAlt,solarFlux,flux,exposure,nearField,farField,
        shadows,paper,outlines,waterColor,landCover,cull,atmosphere,moonSource,volumeShadows,eyeElevation,lift,shift,refraction,noiseOrigin,snow,cloudFactors,cloudList,cloudSpec?.cover?.box,cloudSpec?.cover?[...cloudSpec.cover.values]:null,lit.key,airShade,
        lit.ready,lit.spread,lit.radius,physical&&[physical.medium.key,physical.height,physical.sun,physical.moon,
          physical.moonFlux,physical.solarFlux,physical.exposure,physical.pollution,physical.irradiance],sky?.zenith,sky?.horizon]);
      const sceneReused=sceneKey===lastSceneKey;
      let aerialMs=0,drawnTriangles=lastDrawnTriangles;
      const sceneStart=performance.now();
      // The terrain into target (fw × fh px); strip: [y, rows] shades only
      // those rows (the sharp frame, a strip per animation frame).
      const shade=(target,fw,fh,strip=null)=>{
      gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0,0,fw,fh);
      if(strip){gl.enable(gl.SCISSOR_TEST);gl.scissor(0,strip[0],fw,strip[1]);}
      gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      const r=rotation.slice(0,3), up=rotation.slice(3,6), forward=rotation.slice(6,9);
      gl.useProgram(scene); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.CULL_FACE);
      for (const [name, v] of Object.entries({ right: r, up, forward, light })) gl.uniform3fv(u(scene, name), v);
      gl.uniform2f(u(scene,'size'),W,H); gl.uniform1f(u(scene,'radius'),radius); gl.uniform1i(u(scene,'gnomonic'),gnomonic);
      gl.uniform1f(u(scene, 'sunAlt'), lightingSunAlt); gl.uniform1f(u(scene, 'solarFlux'), solarFlux); gl.uniform1f(u(scene, 'moonFlux'), flux); gl.uniform1f(u(scene, 'exposure'), exposure); gl.uniform1f(u(scene, 'nearField'), nearField);
      gl.uniform1f(u(scene,'farField'),farField);
      for (const [name, value] of Object.entries({ shadows, paper, moonSource, waterColor, volumeShadows })) gl.uniform1i(u(scene, name), value);
      gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D_ARRAY, lit.ceiling ?? noCeiling); gl.uniform1i(u(scene, 'ceilingMap'), 13);
      gl.uniform1f(u(scene, 'shadowSpread'), lit.spread); gl.uniform1f(u(scene, 'ceilingTop'), maxHeight - lift); gl.uniform1f(u(scene, 'ceilingRadius'), lit.radius); gl.uniform1f(u(scene, 'ceilingSlope'), Math.min(1, Math.abs(Math.tan(source.alt * Math.PI / 180))));
      ['normalMap','nextNormalMap','shadowMap','nextShadowMap','heights','levelMap','skyMap','nextSkyMap','coverMap','nextCoverMap','noiseMap'].forEach((name,i)=>gl.uniform1i(u(scene,name),i));
      gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, noise);
      gl.uniform2fv(u(scene,'noiseOrigin'),noiseOrigin);
      // With the cloud pattern, direct light is shaded per pixel (clShadow).
      gl.uniform2f(u(scene,'cloudLight'),cloudList?.length?1:cloudFactors?.direct??1,cloudFactors?.diffuse??1);
      setCloudUniforms(gl,scene,cloudList,{sun:physical?.sun||light,eye:eyeElevation,pixelAngle:1/radius});
      gl.uniform4fv(u(scene,'snow'),snowLine);

      if(physical){transport.set(physical,11,airShade);if(!paper)aerial.bind(scene);}
      gl.uniform3fv(u(scene,'lakePalette'),lakeColours);
      const iceSize=ICE_ALTITUDES.count*ICE_DEPTHS.length,hasIce=lakeIce?.length===iceSize;
      gl.uniform1i(u(scene,'hasIce'),hasIce);if(hasIce)gl.uniform4fv(u(scene,'iceTable'),lakeIce);
      // Resolved waves: the wind's (around its direction), the sea's swell and
      // wind-wave peak (sea: the marine forecast, { swell: { height, period,
      // direction }, windWavePeriod }).
      const waves=waveSet(water,sea,noiseOrigin);
      gl.uniform4fv(u(scene,'waveSet'),waves.waves);gl.uniform4fv(u(scene,'swellSet'),waves.swell);gl.uniform3fv(u(scene,'swellAmp'),waves.swellAmp);
      gl.uniform1i(u(scene,'seaKnown'),!!sea?.swell);
      gl.uniform3f(u(scene,'surfSea'),sea?.swell?.height>0?sea.swell.height:0,sea?.swell?.period>0?sea.swell.period:0,sea?.windWaveHeight>0?sea.windWaveHeight:0);
      gl.uniform1f(u(scene,'seaPeak'),sea?.windWavePeriod>0.5?9.81*sea.windWavePeriod**2/(2*Math.PI):0);
      gl.uniform1f(u(scene,'waterWind'),water.speed);gl.uniform1f(u(scene,'waterGust'),water.gust);gl.uniform2fv(u(scene,'windTo'),water.to||[0,1]);gl.uniform1i(u(scene,'windKnown'),!!water.to);
      // The Moon's glitter while the Sun is the light (physicalSky gives it
      // flux from twilight on; none in daylight).
      const moonGlint=!moonSource&&moon&&moon.alt>-1&&physical?.moonFlux>0;
      gl.uniform1f(u(scene,'glintMoonFlux'),moonGlint?physical.moonFlux:0);gl.uniform3fv(u(scene,'glintMoon'),moonGlint?lightVector(moon.az,moon.alt):[0,0,1]);
      const skyColour=sky||{zenith:[0.13,0.32,0.72],horizon:[0.6,0.73,0.88]};
      gl.uniform3fv(u(scene,'skyIrradiance'),physical?.irradiance||[0,0,0]);
      gl.uniform3fv(u(scene,'skyZenith'),skyColour.zenith);gl.uniform3fv(u(scene,'skyHorizon'),skyColour.horizon);
      gl.uniform1f(u(scene,'eyeElevation'),eyeElevation);gl.uniform1f(u(scene,'lift'),lift);gl.uniform2fv(u(scene,'shift'),shift);gl.uniform1f(u(scene,'bend'),1-refraction);gl.uniform1i(u(scene,'atmosphere'),atmosphere);gl.uniform1f(u(scene,'waterTolerance'),WATER_TOLERANCE);
      gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D_ARRAY,heights);
      gl.uniform1f(u(scene,'streetShare'),streetShare);gl.uniform1f(u(scene,'streetWet'),streetWet);
      useCover=landCover;
      const triangles=drawMeshes(cull?forward:null,gnomonic?Math.atan(Math.hypot(W,H)/radius):2*Math.atan(Math.hypot(W,H)/(2*radius)),Math.hypot(lift,...shift)); gl.disable(gl.DEPTH_TEST);
      if(strip)gl.disable(gl.SCISSOR_TEST);
      return triangles;
      };
      // What water mirrors, onto frame f (after its terrain is complete:
      // the copy it reads is taken with the first strip).
      const mirror=!!physical&&!paper;
      // Clouds: their own pass at reduced resolution, redone when the view,
      // the terrain or the clouds change.
      const hasClouds=!!cloudList?.length,cloudsLaid=hasClouds&&lightsOn&&mirror;
      const drawClouds=()=>{
        const cs=moving?0.4:1,cw=Math.max(1,Math.round(W*cs)),ch=Math.max(1,Math.round(H*cs));
        if(!cloudTarget||cw!==cloudW||ch!==cloudH){
          if(cloudTarget){gl.deleteFramebuffer(cloudTarget);gl.deleteTexture(cloudTexture);}
          cloudTexture=texture(gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,cw,ch,{filter:gl.LINEAR});cloudW=cw;cloudH=ch;
          cloudTarget=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,cloudTarget);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,cloudTexture,0);
          lastCloudKey=null;
        }
        const cloudKey=JSON.stringify([sceneKey,cw,ch,cloudList]);
        if(cloudKey!==lastCloudKey){
          gl.bindFramebuffer(gl.FRAMEBUFFER,cloudTarget);gl.viewport(0,0,cw,ch);gl.bindVertexArray(empty);gl.useProgram(cloudPass);
          gl.uniform2f(u(cloudPass,'size'),W,H);gl.uniform1f(u(cloudPass,'radius'),radius);gl.uniform1i(u(cloudPass,'gnomonic'),gnomonic);gl.uniform1f(u(cloudPass,'scale'),cw/W);
          gl.uniform3fv(u(cloudPass,'right'),rotation.slice(0,3));gl.uniform3fv(u(cloudPass,'up'),rotation.slice(3,6));gl.uniform3fv(u(cloudPass,'forward'),rotation.slice(6,9));
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,depth);gl.uniform1i(u(cloudPass,'depth'),0);
          setCloudUniforms(gl,cloudPass,cloudList,{sun:physical.sun,eye:eyeElevation,pixelAngle:1/radius});
          gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLES,0,3);
          lastCloudKey=cloudKey;
        }
      };
      // The town lights and their streaks on the water, over the finished
      // frame (the general mirror is too coarse for points of light).
      const shadeLights=(f,strip)=>{
      if(!lightsOn&&!houseShare)return;
      if(town){mapTown(shift,lift,1-refraction);mapView({shift,lift,bend:1-refraction,rotation,W,H,radius,gnomonic,w:f.width,h:f.height});}
      const shades=!!houseShare&&shadows&&mapLight[2]>.01;
      if(shades)shadeTown(mapLight,shift);
      gl.bindFramebuffer(gl.FRAMEBUFFER,f.colourTarget);gl.viewport(0,0,f.width,f.height);gl.disable(gl.DEPTH_TEST);
      if(strip){gl.enable(gl.SCISSOR_TEST);gl.scissor(0,strip[0],f.width,strip[1]);}
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,f.mask);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,f.depth);
      gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_COLOR,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D_ARRAY,town?townMap.texture:null);
      gl.activeTexture(gl.TEXTURE14);gl.bindTexture(gl.TEXTURE_2D_ARRAY,town?townMap.numbers:null);gl.activeTexture(gl.TEXTURE15);gl.bindTexture(gl.TEXTURE_2D,town?.data??null);
      [town&&townView.depth,town&&townView.numbers].forEach((t,k)=>{gl.activeTexture(gl.TEXTURE0+VIEW_UNITS[k]);gl.bindTexture(gl.TEXTURE_2D,t);});
      const use=p=>{
        gl.useProgram(p);gl.uniform1i(u(p,'depth'),0);gl.uniform1i(u(p,'town'),2);gl.uniform1f(u(p,'townReach'),town?.reach??0);gl.uniform1i(u(p,'wallNumbers'),14);gl.uniform1i(u(p,'townView'),VIEW_UNITS[0]);gl.uniform1i(u(p,'viewNumbers'),VIEW_UNITS[1]);gl.uniform2fv(u(p,'viewWide'),town?townView.wide:[0,0]);if(town)for(const [name,v] of [['viewRight',townView.right],['viewUp',townView.up],['viewForward',townView.forward]])gl.uniform3fv(u(p,name),v);gl.uniform1i(u(p,'wallData'),15);gl.uniform1i(u(p,'mapped'),houseShare>0);gl.uniform1f(u(p,'brightened'),brightened);
        for(const [name,v] of Object.entries({right:rotation.slice(0,3),up:rotation.slice(3,6),forward:rotation.slice(6,9),rayleigh:RAYLEIGH.map(v=>v*physical.medium.molecular),haze:physical.medium.haze}))gl.uniform3fv(u(p,name),v);
        gl.uniform2f(u(p,'size'),W,H);gl.uniform2fv(u(p,'shift'),shift);gl.uniform1i(u(p,'gnomonic'),gnomonic);gl.uniform4fv(u(p,'snow'),snowLine);gl.uniform1f(u(p,'murk'),murk);gl.uniform4fv(u(p,'veil'),atmosphere?veil:[0,1,0,0]);
        for(const [name,v] of Object.entries({radius,lift,eyeElevation,bend:1-refraction,scale:f.width/W,exposure:exposure*physical.exposure,sunAlt:sun.alt,windows:windowsLit}))gl.uniform1f(u(p,name),v);
      };
      if(houseShare){
        const daylight=p=>{
        use(p);gl.uniform3fv(u(p,'skyIrradiance'),(physical.irradiance||[0,0,0]).map(v=>v*(cloudFactors?.diffuse??1)));
        gl.uniform1f(u(p,'solid'),houseShare);
        const sunward=physical.sun,through=sunward[2]>-.02?sourceTransmission(physical.medium,Math.max(0,eyeElevation),sunward[2]):[0,0,0];
        gl.uniform3fv(u(p,'sunToward'),sunward);gl.uniform3fv(u(p,'sunLight'),through.map(v=>v*physical.solarFlux*(cloudList?.length?1:cloudFactors?.direct??1)));
        const inner=meshes.filter(m=>m.grid).sort((a,b)=>a.ringIndex-b.ringIndex).slice(0,2);
        [0,1].forEach(k=>{gl.activeTexture(gl.TEXTURE6+k);gl.bindTexture(gl.TEXTURE_2D,shadows&&inner[k]&&shadowOf(inner[k])||litShadow);gl.uniform1i(u(p,k?'shadeB':'shadeA'),6+k);});
        gl.uniform2f(u(p,'shadeExtent'),inner[0]?.grid.extent??0,inner[1]?.grid.extent??0);gl.uniform1f(u(p,'shadowSpread'),lit.spread);gl.uniform1i(u(p,'shadeMoon'),moonSource);
        aerial.bind(p,3);setCloudUniforms(gl,p,cloudList,{sun:physical.sun,eye:eyeElevation,pixelAngle:1/radius});
        gl.uniform3fv(u(p,'moonToward'),lightVector(moon?.az??0,moon?.alt??-90));gl.uniform3fv(u(p,'moonLight'),Array(3).fill(moon?.alt>0&&physical.moonFlux>0?physical.moonFlux:0));
        // The shadows of the buildings.
        gl.activeTexture(gl.TEXTURE0+SHADE_UNIT);gl.bindTexture(gl.TEXTURE_2D_ARRAY,shades?townShade.texture:null);gl.uniform1i(u(p,'townShade'),SHADE_UNIT);gl.uniform1i(u(p,'townShades'),shades);
        if(shades){for(const [name,v] of [['shadeSide',townShade.side],['shadeOver',townShade.over],['shadeToward',townShade.toward],['shadeMiddle',townShade.middle.flat()],['shadeSpan',townShade.span.flat()]])gl.uniform3fv(u(p,name),v);}
        return inner;
        };
        gl.bindVertexArray(empty);
        if(shades){
          const inner=daylight(groundShadePass);gl.uniform1i(u(groundShadePass,'waterMask'),1);
          [0,1].forEach(k=>{gl.activeTexture(gl.TEXTURE8+k);gl.bindTexture(gl.TEXTURE_2D,inner[k]?.normal??flatNormal);gl.uniform1i(u(groundShadePass,k?'normalB':'normalA'),8+k);});
          gl.blendFuncSeparate(gl.ZERO,gl.SRC_COLOR,gl.ZERO,gl.ONE);gl.drawArrays(gl.TRIANGLES,0,3);
        }
        daylight(housePass);
        gl.bindVertexArray(empty);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.drawArrays(gl.TRIANGLES,0,3);
        gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_COLOR,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      }
      if(lightsOn){
      // Rain before the clouds, fog after: it lies under them.
      const layVeil=()=>{
        veilPass||=program(gl,screenVertex,veilFragment);
        const glow=lampGlow();
        use(veilPass);gl.uniform3fv(u(veilPass,'veilColour'),veilColour().map((v,k)=>Math.max(0,toLinear(v)-glow[k])));gl.uniform3fv(u(veilPass,'veilGlow'),glow);
        gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.bindVertexArray(empty);gl.drawArrays(gl.TRIANGLES,0,3);
        gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_COLOR,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      };
      if(rains)layVeil();
      if(cloudsLaid){
        cloudVeilPass||=program(gl,screenVertex,cloudVeilFragment);
        use(cloudVeilPass);gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,cloudTexture);gl.uniform1i(u(cloudVeilPass,'clouds'),3);gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,depth);gl.uniform1i(u(cloudVeilPass,'cloudDepth'),4);
        gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);gl.bindVertexArray(empty);gl.drawArrays(gl.TRIANGLES,0,3);
        gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_COLOR,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      }
      if(fog&&!rains)layVeil();
      if(streaks){
        // All the waves' slope, per axis: how far the streaks can reach.
        use(streakPass);gl.uniform1i(u(streakPass,'waterMask'),1);gl.uniform1f(u(streakPass,'spread'),Math.sqrt(.5*(.0005+.0055*water.speed)));
        gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(streaks.vao);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,2*STREAK_STEPS+2,streaks.count);
        gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_COLOR,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      }
      if(pools){use(poolPass);gl.uniform1i(u(poolPass,'housesSeen'),houseShare>.5);gl.uniform1i(u(poolPass,'waterMask'),1);
        const inner=meshes.filter(m=>m.grid).sort((a,b)=>a.ringIndex-b.ringIndex).slice(0,2);
        const ground=p=>{
        [0,1].forEach(k=>{gl.activeTexture(gl.TEXTURE3+k);gl.bindTexture(gl.TEXTURE_2D,inner[k]?.cover??noCover);gl.uniform1i(u(p,k?'coverB':'coverA'),3+k);});
        gl.uniform2f(u(p,'coverExtent'),inner[0]?.grid.extent??0,inner[1]?.grid.extent??0);gl.uniform2i(u(p,'coverBlock'),...[0,1].map(k=>inner[k]?.cover?inner[k].streetBlock||0:-1));gl.uniform1f(u(p,'streetShare'),streetShare);gl.uniform1f(u(p,'streetWet'),streetWet);
        };
        ground(poolPass);
        gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(pools.vao);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,pools.count);
        if(streetWet>0&&streetShare>0){
          wetPass||=program(gl,wetVertex,wetFragment);
          use(wetPass);ground(wetPass);gl.uniform1i(u(wetPass,'waterMask'),1);gl.uniform1i(u(wetPass,'housesSeen'),houseShare>.5);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,2*WET_STEPS+2,pools.count);
        }
        use(polePass);gl.uniform4fv(u(polePass,'shapes[0]'),SHAPES);gl.drawArraysInstanced(gl.TRIANGLES,0,6*(SHAPE_POINTS-1),pools.count);}
      use(lampPass);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.bindVertexArray(lamps.vao);
      for(const pool of [true,false]){gl.uniform1i(u(lampPass,'pool'),pool);gl.drawArrays(gl.POINTS,0,lamps.count);}
      }
      gl.disable(gl.BLEND);gl.disable(gl.SCISSOR_TEST);
      // (With the last strip: the others still read the ground's depth.)
      if(houseShare>.5&&(!strip||strip[0]+strip[1]>=f.height)){
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,null);
        use(houseDepthPass);gl.bindFramebuffer(gl.FRAMEBUFFER,f.target);gl.colorMask(false,false,false,false);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LESS);gl.bindVertexArray(empty);gl.drawArrays(gl.TRIANGLES,0,3);
        gl.disable(gl.DEPTH_TEST);gl.colorMask(true,true,true,true);
      }
      for(const [unit,target] of [[2,gl.TEXTURE_2D_ARRAY],[14,gl.TEXTURE_2D_ARRAY],[15,gl.TEXTURE_2D],[SHADE_UNIT,gl.TEXTURE_2D_ARRAY],...VIEW_UNITS.map(k=>[k,gl.TEXTURE_2D])]){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(target,null);}
      };
      const shadeWater=(f,strip=null)=>{
      if(!mirror)return;
      if(!strip||strip[0]===0){
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,f.target);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,f.copyTarget);
        gl.blitFramebuffer(0,0,f.width,f.height,0,0,f.copyWidth,f.copyHeight,gl.COLOR_BUFFER_BIT,gl.LINEAR);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
        gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,f.copy);gl.generateMipmap(gl.TEXTURE_2D);
        // The clouds each pixel's water would mirror (made on first use).
        if(cloudList?.length){
          if(!f.cloudMirror){
            f.cloudMirror=texture(gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,f.copyWidth,f.copyHeight,{mipmaps:true,filter:gl.LINEAR});
            f.cloudMirrorTarget=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f.cloudMirrorTarget);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,f.cloudMirror,0);
          }
          gl.bindFramebuffer(gl.FRAMEBUFFER,f.cloudMirrorTarget);gl.viewport(0,0,f.copyWidth,f.copyHeight);gl.bindVertexArray(empty);gl.useProgram(cloudMirrorPass);
          gl.uniform2f(u(cloudMirrorPass,'size'),W,H);gl.uniform1f(u(cloudMirrorPass,'radius'),radius);gl.uniform1i(u(cloudMirrorPass,'gnomonic'),gnomonic);gl.uniform1f(u(cloudMirrorPass,'scale'),f.copyWidth/W);gl.uniform1f(u(cloudMirrorPass,'bend'),1-refraction);
          for(const [name,v] of Object.entries({right:rotation.slice(0,3),up:rotation.slice(3,6),forward:rotation.slice(6,9)}))gl.uniform3fv(u(cloudMirrorPass,name),v);
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,f.depth);gl.uniform1i(u(cloudMirrorPass,'depth'),0);
          setCloudUniforms(gl,cloudMirrorPass,cloudList,{sun:physical.sun,eye:eyeElevation,pixelAngle:W/(radius*f.copyWidth)});
          gl.disable(gl.SCISSOR_TEST);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLES,0,3);
          gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,f.cloudMirror);gl.generateMipmap(gl.TEXTURE_2D);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,f.colourTarget);gl.viewport(0,0,f.width,f.height);
      if(strip){gl.enable(gl.SCISSOR_TEST);gl.scissor(0,strip[0],f.width,strip[1]);}
      gl.useProgram(waterPass);gl.bindVertexArray(empty);
      for(const [name,v] of Object.entries({right:rotation.slice(0,3),up:rotation.slice(3,6),forward:rotation.slice(6,9)}))gl.uniform3fv(u(waterPass,name),v);
      gl.uniform2f(u(waterPass,'size'),W,H);gl.uniform1f(u(waterPass,'radius'),radius);gl.uniform1i(u(waterPass,'gnomonic'),gnomonic);
      gl.uniform1f(u(waterPass,'scale'),f.width/W);gl.uniform1f(u(waterPass,'copyScale'),f.copyWidth/W);
      gl.uniform1f(u(waterPass,'exposure'),exposure);gl.uniform1f(u(waterPass,'bend'),1-refraction);gl.uniform1f(u(waterPass,'eyeElevation'),eyeElevation);
      gl.uniform1f(u(waterPass,'ceilingTop'),maxHeight-lift);gl.uniform1f(u(waterPass,'lift'),lift);gl.uniform2fv(u(waterPass,'shift'),shift);
      gl.uniform3fv(u(waterPass,'waterSky'),waterSkyTable(physical,light,airShade));const la=Math.hypot(light[0],light[1])||1;gl.uniform2f(u(waterPass,'waterSkyAz'),light[0]/la,light[1]/la);
      if(!heights)gl.uniform1i(u(waterPass,'rings'),0);
      [[f.depth,'depth'],[f.mask,'waterMask'],[f.copy,'reflection']].forEach(([t,name],i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t);gl.uniform1i(u(waterPass,name),i);});
      gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D_ARRAY,heights);gl.uniform1i(u(waterPass,'heights'),3);
      aerial.bind(waterPass);
      const cloudMirror=!!cloudList?.length&&!!f.cloudMirror;
      gl.uniform1i(u(waterPass,'hasCloudMirror'),cloudMirror);
      gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,cloudMirror?f.cloudMirror:null);gl.uniform1i(u(waterPass,'cloudMirror'),4);
      gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_COLOR,gl.ZERO,gl.ONE);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.disable(gl.BLEND);
      if(strip)gl.disable(gl.SCISSOR_TEST);
      shadeLights(f,strip);
      };
      // The fetch map (the sky maps' G channel) for this wind direction.
      if(!sceneReused&&water.to&&heights){
        const rings=meshes.filter(m=>m.grid&&m.sky).sort((a,b)=>a.ringIndex-b.ringIndex),key=water.to.join();
        if(rings.some(m=>m.fetchKey!==key)){
          gl.useProgram(fetchPass);gl.bindVertexArray(empty);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D_ARRAY,heights);
          for(let k=0;k<5;k++){gl.activeTexture(gl.TEXTURE1+k);gl.bindTexture(gl.TEXTURE_2D,rings[k]?.level??noWater);gl.uniform1i(u(fetchPass,'level'+k),1+k);}
          gl.uniform1iv(u(fetchPass,'hasLevel'),Int32Array.from({length:5},(_,k)=>rings[k]?.level?1:0));
          gl.uniform1iv(u(fetchPass,'osm'),Int32Array.from({length:5},(_,k)=>rings[k]?.osmWater?1:0));
          gl.uniform2fv(u(fetchPass,'windTo'),water.to);gl.uniform1f(u(fetchPass,'waterTolerance'),WATER_TOLERANCE);
          gl.colorMask(false,true,false,false);
          rings.forEach((m,k)=>{
            gl.bindFramebuffer(gl.FRAMEBUFFER,m.skyTarget);gl.viewport(0,0,m.skySize,m.skySize);
            gl.uniform1i(u(fetchPass,'ring'),k);gl.uniform1i(u(fetchPass,'size'),m.skySize);gl.drawArrays(gl.TRIANGLES,0,3);
            gl.activeTexture(gl.TEXTURE6);mipmapSky(m);
            m.fetchKey=key;
          });
          gl.colorMask(true,true,true,true);
        }
      }
      // The swell exposure (the sky maps' layer 1 R) for this swell direction.
      const swellOn=sea?.swell?.height>0.02&&Number.isFinite(sea.swell.direction);
      if(!sceneReused&&swellOn&&heights){
        const rings=meshes.filter(m=>m.grid&&m.sky).sort((a,b)=>a.ringIndex-b.ringIndex),key=String(Math.round(sea.swell.direction/5)*5);
        if(rings.some(m=>m.surfKey!==key)){
          const a=+key*Math.PI/180;
          gl.useProgram(swellPass);gl.bindVertexArray(empty);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D_ARRAY,heights);
          for(let k=0;k<5;k++){gl.activeTexture(gl.TEXTURE1+k);gl.bindTexture(gl.TEXTURE_2D,rings[k]?.level??noWater);gl.uniform1i(u(swellPass,'level'+k),1+k);}
          gl.uniform1iv(u(swellPass,'hasLevel'),Int32Array.from({length:5},(_,k)=>rings[k]?.level?1:0));
          gl.uniform1iv(u(swellPass,'osm'),Int32Array.from({length:5},(_,k)=>rings[k]?.osmWater?1:0));
          gl.uniform2f(u(swellPass,'swellFrom'),Math.sin(a),Math.cos(a));gl.uniform1f(u(swellPass,'waterTolerance'),WATER_TOLERANCE);
          gl.colorMask(true,false,false,false);
          rings.forEach((m,k)=>{
            gl.bindFramebuffer(gl.FRAMEBUFFER,m.surfTarget);gl.viewport(0,0,m.skySize,m.skySize);
            gl.uniform1i(u(swellPass,'ring'),k);gl.uniform1i(u(swellPass,'size'),m.skySize);gl.drawArrays(gl.TRIANGLES,0,3);
            gl.activeTexture(gl.TEXTURE6);mipmapSky(m);
            m.surfKey=key;
          });
          gl.colorMask(true,true,true,true);
        }
      }
      if(!sceneReused){
      const aerialStart=performance.now();
      if(physical&&!paper)aerial.render(physical,{W,H,radius,rotation,farField,shade:airShade,gnomonic});
      if(profile)sync();aerialMs=performance.now()-aerialStart;
      drawnTriangles=shade(framebuffer,w,h);
      if(cloudsLaid)drawClouds();
      shadeWater(frame);
      lastDrawnTriangles=drawnTriangles;lastSceneKey=sceneKey;
      }
      if(hasClouds)drawClouds();
      const shadowsPending = shadows && (!!job || (!!heights && shownKey !== key));
      // detail (px per CSS px, above this frame's scale): once the view has
      // been shown unchanged and its shadows are done, the same terrain is
      // shaded again at that resolution, a strip per call, out of sight;
      // shown when complete, and again while nothing changes. Moving drops it.
      let shown = { image, depth, width: w, height: h }, detailState = 'off';
      if (moving || !(detail > scale)) { if (moving) releaseSharp(); }
      else {
        const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS)), d = Math.min(detail, limit / W, limit / H);
        const sw = Math.max(1, Math.round(W * d)), sh = Math.max(1, Math.round(H * d));
        if (!sharp || sharp.width !== sw || sharp.height !== sh) {
          releaseSharp();
          sharp = makeFrame(sw, sh);
          if (sharp) sharp.key = null;
        }
        if (sharp) {
          if (sharp.key !== sceneKey) Object.assign(sharp, { key: sceneKey, next: 0, done: false, started: 0, ms: 0, strips: Math.max(1, Math.ceil(sw * sh / (w * h))) });
          if (sharp.done) { shown = sharp; detailState = 'done'; }
          else if (shadowsPending || !sceneReused) detailState = 'waiting';
          else {
            // Each strip costs about as many pixels as this frame.
            sharp.started ||= performance.now();
            // The terrain strip by strip, then what the water mirrors (it
            // reads the whole terrain), strip by strip.
            const rows = Math.ceil(sh / sharp.strips), bands = Math.ceil(sh / rows), total = mirror ? 2 * bands : bands;
            const band = sharp.next % bands, y = band * rows, strip = [y, Math.min(rows, sh - y)];
            if (sharp.next < bands) shade(sharp.target, sw, sh, strip); else shadeWater(sharp, strip);
            if (++sharp.next >= total) { sharp.done = true; sharp.ms = performance.now() - sharp.started; shown = sharp; detailState = 'done'; }
            else return { canvas, submitMs: performance.now() - start, shadowMs, shadowGpuMs, shadowTexels, shadowsPending, detailPending: true, detail: { state: 'rendering', strip: sharp.next, strips: total }, width: canvas.width, height: canvas.height, antialias, drawnTriangles, sceneReused };
          }
        }
      }
      if (canvas.width !== shown.width || canvas.height !== shown.height) { canvas.width = shown.width; canvas.height = shown.height; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0,0,shown.width,shown.height); gl.bindVertexArray(empty); gl.useProgram(post);
      gl.uniform4fv(u(post,'veil'),veil);gl.uniform1i(u(post,'veilLaid'),veiled);
      if(fog||rains)gl.uniform3fv(u(post,'veilColour'),veilColour());
      for(const [name,v] of Object.entries({right:rotation.slice(0,3),up:rotation.slice(3,6),forward:rotation.slice(6,9)}))gl.uniform3fv(u(post,name),v);
      gl.uniform2f(u(post,'size'),W,H);gl.uniform1f(u(post,'radius'),radius);gl.uniform1i(u(post,'gnomonic'),gnomonic);
      gl.uniform1i(u(post,'hasClouds'),hasClouds);gl.uniform1i(u(post,'cloudsLaid'),cloudsLaid);
      // Also without clouds: what the lamps' pass left there, the ground's classes, are
      // integers, and with such a texture in a sampler's place nothing at all is drawn.
      gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,hasClouds?cloudTexture:null);gl.uniform1i(u(post,'clouds'),3);
      gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,hasClouds?depth:null);gl.uniform1i(u(post,'cloudDepth'),4);
      for (const [i, tex] of [shown.image, shown.depth].entries()) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u(post, i ? 'depth' : 'image'), i); }
      gl.uniform1i(u(post, 'outlines'), outlines);gl.uniform1f(u(post,'lampGain'),lightsOn?brightened:0);gl.uniform1i(u(post,'edgeAA'),antialias===true);
      // backdrop: { canvas, version }; uploaded again only when its version changes.
      gl.uniform1i(u(post, 'hasBackdrop'), !!backdrop);
      if (backdrop) {
        gl.activeTexture(gl.TEXTURE2); backdropTexture ||= gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, backdropTexture);
        if (backdrop.version !== backdropVersion) {
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, backdrop.canvas); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
          backdropVersion = backdrop.version;
        }
        gl.uniform1i(u(post, 'backdrop'), 2);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (profile) sync();
      // The next interval measures the bare scene if this frame did no shadows.
      if (progressive) { pace.last = start; pace.idle = !shadowTexels; }
      return { canvas, submitMs: performance.now() - start, shadowMs, shadowGpuMs, shadowTexels, quickShadows: lit.maps ? quick.serial : 0, // which quick set is shown, 0: the full one
       // Also pending when the finished shadows are for an older light (the light
      // moved while they were computed): they must catch up once paused.
      // Whether buildings stand in the picture, hiding what is behind them.
      houses: houseShare === 1, shadowsPending, detailPending: detailState === 'waiting', detail: { state: detailState, ms: sharp?.ms ?? 0, strips: sharp?.strips ?? 0 }, shadowBands: Math.round(pace.rate * 10) / 10, aerialBuilds:aerial.builds, aerialMs, volumeShadows, sceneGpuMs: profile ? performance.now() - sceneStart : 0, width: shown.width, height: shown.height, antialias, drawnTriangles, sceneReused, glError: profile ? gl.getError() : 0 };
    },
    // Diagnostics: the current visibility texture of grid ring k (row-major,
    // texel centres as for the height grid, 0 = fully shadowed, 255 = lit).
    // margin (light slope minus horizon slope) is the stored value.
    readShadow(k) {
      const m = meshes.filter(m => m.grid)[k], n = m.shadowSize, rgba = new Uint8Array(n * n * 4), values = new Uint8Array(n * n), margin = new Float32Array(n * n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.shadowTarget); gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, rgba); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      for (let i = 0; i < values.length; i++) {
        margin[i] = ((rgba[i * 4] * 256 + rgba[i * 4 + 1]) / 65535 - 0.5) * 4;
        const x = Math.max(-1, Math.min(1, margin[i] / shownSpread));
        values[i] = Math.round(255 * (Math.PI - Math.acos(x) + x * Math.sqrt(1 - x * x)) / Math.PI);
      }
      return { size: n, extent: m.grid.extent, values, margin };
    },
    // Diagnostics: the shown shadow ceilings of ring k (metres above the eye,
    // texel centres; null without half-float targets or before the first job).
    readCeiling(k) {
      if (!ceilings?.ready) return null;
      const n = ceilings.size, rgba = new Float32Array(n * n * 4), values = new Float32Array(n * n), distance = new Float32Array(n * n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, ceilings.frontTargets[k]); gl.readPixels(0, 0, n, n, gl.RGBA, gl.FLOAT, rgba); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      for (let i = 0; i < values.length; i++) { values[i] = rgba[i * 4]; distance[i] = rgba[i * 4 + 1] * 1000; }
      return { size: n, extent: meshes.filter(m => m.grid)[k].grid.extent, values, distance };
    },
    // The street lamps near the eye that the last picture showed (lampsNear), for
    // what falls in their light.
    get litLamps() { return litLamps; },
    destroy() { if (backdropTexture) gl.deleteTexture(backdropTexture); aerial.dispose();transport.dispose(); destroyed = true; disposeMeshes(); dropLights(); if (townMap) { gl.deleteTexture(townMap.texture); gl.deleteTexture(townMap.numbers); townMap.faces.forEach(f => gl.deleteFramebuffer(f)); } dropView(); if (townShade) { gl.deleteTexture(townShade.texture); townShade.layers.forEach(f => gl.deleteFramebuffer(f)); } for (const p of [lampPass, wetPass, veilPass, cloudVeilPass, polePass, streakPass, townPass, poolPass, housePass, houseDepthPass, shadePass, groundShadePass]) if (p) gl.deleteProgram(p); [scene, post, cloudPass, waterPass, cloudMirrorPass, normalPass, shadowPass, skyPass, fetchPass, swellPass, featuresPass, ceilingPass].forEach((p) => gl.deleteProgram(p)); if (cloudTarget) { gl.deleteFramebuffer(cloudTarget); gl.deleteTexture(cloudTexture); } gl.deleteTexture(noCeiling); gl.deleteVertexArray(empty); gl.deleteTexture(flatNormal); gl.deleteTexture(fullLight); gl.deleteTexture(litShadow); gl.deleteTexture(noWater); gl.deleteTexture(noCover); gl.deleteTexture(noise); disposeFrame(); releaseSharp(); },
  };
}

// Native apparent positions of Mars to Neptune and their 20 major moons
// against Skyfield, through the app's native path (record excerpts, pack,
// worker calculation). The compact model's difference from the same
// references is measured too. References: tools/outer-native-reference.py.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {nativeEphemerisPack} from '../js/precisionnative.js';
import {readPrecisionPack} from '../js/precisionpack.js';
import {calculatePrecisionEvent} from '../js/precisionworker.js';
import {equatorial,topocentric,planetOf,moons} from '../js/astro.js';

// Native: under 5 mas and 2 m, as for the Sun to Venus. Skyfield (as NOVAS)
// omits the Earth's deflection below about -18° altitude, up to 1.3 mas
// here, which the app keeps; the fixture gives its size. Where both apply
// the same deflections (the Sun, Jupiter, Saturn and, locally, the Earth),
// they must agree within 0.1 mas: Jupiter's deflection of Saturn on
// 2020-12-21 is 0.42 mas, the IAU 2000B nutation differs by about 0.5 mas.
export const OUTER_LIMITS={nativeArcsec:.005,nativeRangeKm:.002,sameDeflectionArcsec:.0001};
// Compact model: regression bounds, not accuracy claims (see the audit).
// A compact moon is its planet's position plus the series' offset.
const COMPACT_ARCSEC={mars:1.5,jupiter:1,saturn:1,uranus:1,neptune:1,moon:1.5};

const offset=(p,q)=>[((p.ra-q.ra+540)%360-180)*Math.cos(q.dec*Math.PI/180)*3600,(p.dec-q.dec)*3600];
const angle=(p,q)=>Math.hypot(...offset(p,q));
const stats=()=>({count:0,max:0,sum2:0});
const add=(s,x)=>{s.count++;s.max=Math.max(s.max,x);s.sum2+=x*x;};
const finish=s=>s.count?{count:s.count,maxArcsec:s.max,rmsArcsec:Math.sqrt(s.sum2/s.count)}:null;
const date=t=>new Date(t*1000).toISOString().slice(0,16);

export async function outerNativeCheck(){
 const dir=new URL('fixtures/outer-native/',import.meta.url),refs=JSON.parse(await fs.readFile(new URL('fixtures/outer-native-positions.json',import.meta.url)));
 const files={};for(const id of ['de440','mar099','jup365','sat441','ura184','nep097'])files[id]=await fs.readFile(new URL(id+'.bsp',dir));
 const descriptors=Object.fromEntries(Object.entries(files).map(([id,b])=>[id,{bytes:b.length}]));
 const read=async(id,offset,length)=>new Uint8Array(files[id].subarray(offset,offset+length));
 const groups=new Map();
 for(const q of refs.positions){const key=q.t+':'+q.body;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(q);}
 const planets=new Map(refs.positions.filter(q=>!planetOf(q.body)).map(q=>[q.t+':'+q.body+':'+q.place,q]));
 const native={},compact={},relative={},range={},failures=[];
 const summary={maxNativeArcsec:0,maxNativeRangeKm:0,maxSameDeflectionArcsec:0,maxSkyfieldPlanetaryDeflectionArcsec:0,maxSkyfieldOmittedEarthDeflectionArcsec:0,largestPackBytes:0};
 for(const rows of groups.values()){
  const {t,body}=rows[0],name=body.toLowerCase(),planet=planetOf(body)||name,results=new Map();
  for(const q of rows.filter(q=>q.place)){
   const job={kind:'position',body:name,t,place:q.place},pack=readPrecisionPack(await nativeEphemerisPack(job,descriptors,read));
   summary.largestPackBytes=Math.max(summary.largestPackBytes,pack.byteLength);
   const r=await calculatePrecisionEvent(job,pack);
   assert.equal(r.centreModel,'native body centre',`${body} ${date(t)}`);assert.equal(r.source,'DE440');
   results.set(q,r.position);if(!results.has(null))results.set(null,r.geocentric);
  }
  for(const q of rows){
   const p=results.get(q.place?q:null),error=angle(p,q),rangeKm=Math.abs(p.dist-q.dist);
   native[name]??=stats();add(native[name],error);range[name]=Math.max(range[name]||0,rangeKm);
   const omitted=q.place&&!q.earthDeflectionApplied?q.earthDeflectionArcsec:0;
   summary.maxNativeArcsec=Math.max(summary.maxNativeArcsec,error);summary.maxNativeRangeKm=Math.max(summary.maxNativeRangeKm,rangeKm);
   summary.maxSkyfieldPlanetaryDeflectionArcsec=Math.max(summary.maxSkyfieldPlanetaryDeflectionArcsec,q.planetaryDeflectionArcsec);
   summary.maxSkyfieldOmittedEarthDeflectionArcsec=Math.max(summary.maxSkyfieldOmittedEarthDeflectionArcsec,omitted);
   if(!omitted)summary.maxSameDeflectionArcsec=Math.max(summary.maxSameDeflectionArcsec,error);
   if(!(error<(omitted?OUTER_LIMITS.nativeArcsec:OUTER_LIMITS.sameDeflectionArcsec)&&rangeKm<OUTER_LIMITS.nativeRangeKm))failures.push(`${body} ${date(t)} place=${q.place}: ${error} arcsec, ${p.dist-q.dist} km vs Skyfield`);
   const host=q.place?topocentric(planet,t,q.place):equatorial(planet,t),m=planet===name?null:moons(planet,t,q.place).moons.find(m=>m.name===body);
   if(planet!==name&&!m)continue;
   const c=m?{ra:host.ra+m.east/Math.cos(host.dec*Math.PI/180),dec:host.dec+m.north}:host,e=angle(c,q),bound=COMPACT_ARCSEC[m?'moon':name];
   compact[name]??=stats();add(compact[name],e);
   // The series alone: the moon's offset from its planet, both compact.
   if(m){const a=offset(c,host),b=offset(q,planets.get(t+':'+planet+':'+q.place));relative[name]??=stats();add(relative[name],Math.hypot(a[0]-b[0],a[1]-b[1]));}
   if(!(e<bound))failures.push(`${body} ${date(t)} place=${q.place}: compact ${e} arcsec (bound ${bound})`);
  }
 }
 assert.deepEqual(failures,[],failures.join('\n'));
 return {reference:refs.source,apparentPositions:refs.positions.length,compactPositions:Object.values(compact).reduce((n,s)=>n+s.count,0),limits:OUTER_LIMITS,...summary,
  bodies:Object.fromEntries(Object.keys(native).map(b=>[b,{native:finish(native[b]),nativeMaxRangeKm:range[b],compact:finish(compact[b]||stats()),...(relative[b]?{compactOffsetFromPlanet:finish(relative[b])}:{})}]))};
}

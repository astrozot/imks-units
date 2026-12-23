// Event jobs finish immediately; detail playback retains one bounded pack.
import { readPrecisionPack } from './precisionpack.js';
import { makePrecisionEphemeris } from './precisionephem.js';
import { solarLocal, lunarEclipse, lunarDiagram, occultationLocal, deltaTError, horizontal, eclipseTrack, occultationTrack, solarContacts, solarEclipse } from './astro.js';
import { PLANET_IDS,DE441_YEARS,NATIVE_MOONS,NATIVE_SYSTEMS } from './precisioncatalog.js';
import { setDeltaTShift } from './deltatshift.js';
import { MOON_SPANS } from './moons.js';
import { contactTable } from './lunarcontacts.js';

export async function calculatePrecisionEvent(job, pack) {
  const { kind, t, place, target, front } = job;
  const native = pack.header.native === true, source=pack.header.source==='DE440s'?'DE440':pack.header.source;
  const [first,last]=source==='DE441'?DE441_YEARS:native?[1550,2650]:[1900,2100],year=new Date(t*1000).getUTCFullYear();
  if (!Number.isFinite(t) || year<first || year>last) throw new RangeError(`${source} refinement covers astronomical years ${first}–${last}`);
  if (!['solar', 'lunar', 'occultation', 'position', 'moon-events'].includes(kind)) throw new Error('Unsupported precision calculation');
  if (!['lunar','moon-events'].includes(kind) && (!Array.isArray(place) || place.length < 2 || !place.slice(0,3).every(Number.isFinite) || (place.length > 3 && !['geocentric','barycentric'].includes(place[3])) || Math.abs(place[0]) > 90 || Math.abs(place[1]) > 180 || Math.abs(place[2] || 0) > 1e7)) throw new Error('Select a valid observing place first');
  const ephemeris = makePrecisionEphemeris(pack,{allowBarycentres:kind==='position'});
  if (kind === 'occultation' && (!ephemeris.supports(target) || !ephemeris.supports(front))) throw new Error('DE440 refinement supports the Moon, major planets and catalog stars');
  const start = performance.now();
  if(kind==='moon-events'){
    const {nativePlanetMoonEvents}=await import('./precisionmoons.js');
    const planet=job.system;if(!pack.header.native)throw new Error('Native satellite data is required');
    const system=NATIVE_SYSTEMS[planet],spec=system?[system.center,system.center*100+99]:null;
    if(!spec||!pack.has(...spec))throw new Error('Native planet centre is required');
    const list=nativePlanetMoonEvents(ephemeris,planet,t,job.days??1),clock=ephemeris.clock(t);
    return {kind,system:planet,t,days:job.days??1,list,source:source+' + '+system.kernel.toUpperCase(),kernels:pack.header.kernels.map(k=>k.id),native:true,earthOrientation:clock.eop?'IERS daily UT1':'Modelled Earth rotation (ΔT)',residentBytes:pack.byteLength,calculationMs:performance.now()-start};
  }
  if(kind==='position'){
    const body=typeof job.body==='string'?job.body.toLowerCase():null;
    if(!body||!ephemeris.supports(body))throw new Error('Native position data is unavailable for this body');
    const position={...ephemeris.topocentric(body,t,place),...horizontal(body,t,place,ephemeris)},geocentric=ephemeris.equatorial(body,t),clock=ephemeris.clock(t),id=PLANET_IDS[body];
    const span=MOON_SPANS[body],jd=t/86400+2440587.5;
    const centreModel=id>=4&&!pack.has(id,id*100+99)?(span&&jd>=span[0]&&jd<=span[1]?'compact correction to system barycentre':'system barycentre'):'native body centre';
    const satellite=Boolean(NATIVE_MOONS[body]);
    return {kind,body,t,place:[...place],position,geocentric,coordinateMatrix:[[1,0,0],[0,1,0],[0,0,1]].map(clock.frame.apply),centreModel,satellite,kernels:pack.header.kernels?.map(k=>k.id)||[],source,year,native,earthOrientation:clock.eop?'IERS daily UT1 and polar motion (observations/predictions)':'Modelled Earth rotation (ΔT)',rotationErrorSeconds:clock.eop?null:deltaTError(2000+(clock.utcJD-2451545)/365.25),residentBytes:pack.byteLength,calculationMs:performance.now()-start};
  }
  let event;
  if (kind === 'solar') event = solarLocal(t, place, ephemeris);
  else if (kind === 'lunar') {
    event = lunarEclipse(t - 86400, ephemeris, t + 86400);
    if (event && Math.abs(event.max - t) > 2 * 86400) throw new Error('The selected lunar eclipse could not be refined');
  } else event = occultationLocal(target, front, t, place, ephemeris);
  let map=null;
  if(job.map&&['solar','occultation'].includes(kind)){
    const {samplePrecisionEphemeris}=await import('./precisioninterpolate.js');
    const global=kind==='solar'?solarEclipse(t-86400,ephemeris,t+86400):null;
    const track=kind==='solar'?eclipseTrack(global?.max??t,null,ephemeris):occultationTrack(target,front,t,ephemeris);
    const contacts=kind==='solar'?solarContacts(global?.max??t,ephemeris):null;
    const from=contacts?(contacts.P1??t-5*3600)-600:t-6*3600,to=contacts?(contacts.P4??t+5*3600)+600:t+6*3600;
    // Stars are immutable catalogue objects and need no sampled playback;
    // occultation maps have no moving-shadow animation.
    map={track,contacts,samples:kind==='solar'?samplePrecisionEphemeris(ephemeris,from,to):null};
  }
  const clock = ephemeris.clock(event?.max ?? t);
  const ids = { mars:4, jupiter:5, saturn:6, uranus:7, neptune:8 };
  const planetModel = kind === 'occultation' && [target, front].some((b) => ids[b] && !pack.has(ids[b], ids[b] * 100 + 99));
  // The places behind the contacts, to correct them for the lunar terrain:
  // near the edge of a path the compact Moon's own would be seconds off.
  const limbTable = kind === 'solar' ? contactTable(event, 'sun', place, ephemeris) : kind === 'occultation' && front === 'moon' ? contactTable(event, target, place, ephemeris) : null;
  return { kind, event, ...(limbTable?{limbTable}:{}), ...(map?{map}:{}), ...(kind==='lunar'&&event?{diagram:lunarDiagram(event,place??null,ephemeris)}:{}), source, year, native, earthOrientation: clock.eop ? 'IERS daily UT1 and polar motion (observations/predictions)' : 'Modelled Earth rotation (ΔT)', rotationErrorSeconds: clock.eop ? null : deltaTError(2000 + (clock.utcJD - 2451545) / 365.25), planetModel, residentBytes: pack.byteLength, calculationMs: performance.now() - start };
}

let positionSession=null;
let nextRange=0;const ranges=new Map();
if (typeof self !== 'undefined' && typeof document === 'undefined') self.onmessage = async ({ data }) => {
  if(data.positionUpdate){
    const {id,t}=data.positionUpdate;
    try{
      if(!positionSession)throw new Error('Position session unavailable');
      const {job,pack,from,to}=positionSession;
      if(!Number.isFinite(t)||t<from||t>to)throw new RangeError('Outside the loaded JPL interval');
      self.postMessage({positionUpdate:{id,result:await calculatePrecisionEvent({...job,t},pack)}});
    }catch(error){self.postMessage({positionUpdate:{id,error:error.message}});}
    return;
  }
  if(data.rangeResult||data.rangeError){
    const value=data.rangeResult||data.rangeError,pending=ranges.get(value.id);if(!pending)return;ranges.delete(value.id);
    if(data.rangeError)pending.reject(new Error(value.message));else pending.resolve(new Uint8Array(value.buffer));return;
  }
  try {
    setDeltaTShift(data.deltaTShift ?? 0);
    let buffer=data.buffer;
    if(data.nativeData||data.r2){
      const {nativeEphemerisPack}=await import('./precisionnative.js');
      const read=(key,offset,length)=>new Promise((resolve,reject)=>{const id=++nextRange;ranges.set(id,{resolve,reject});self.postMessage({range:{id,key,offset,length}});});
      buffer=await nativeEphemerisPack(data,data.nativeData||data.r2,read,(message)=>self.postMessage({progress:message}));
    }
    const pack = readPrecisionPack(buffer);
    if (pack.header.year !== new Date(data.t * 1000).getUTCFullYear() || !(pack.header.source === 'DE440s' || ['DE440','DE441'].includes(pack.header.source) && pack.header.native === true)) throw new Error('Wrong precision data year or source');
    self.postMessage({ progress: `Calculating ${pack.header.source} ${data.kind==='position'?'position':'contacts'}…` });
    const result={...await calculatePrecisionEvent(data,pack),fromCache:data.fromCache};
    if(data.kind==='position'&&data.livePosition){
      // Keep a conservative light-time margin; never extrapolate records.
      const clock=makePrecisionEphemeris(pack).clock(data.t),offset=(clock.tdbJD-clock.utcJD)*86400;
      const from=Math.max(data.t-43200,(pack.header.fromJD+.6-2440587.5)*86400-offset+1);
      const to=Math.min(data.t+43200,(pack.header.toJD-2440587.5)*86400-offset-1);
      positionSession={job:data,pack,from,to};result.interval={from,to};
    }
    self.postMessage({result});
  } catch (error) { self.postMessage({ error: error.message || String(error) }); }
};

// Compare every implemented relative orbit with its retained USNO ORB6
// record and published ephemerides (tests/fixtures/binary-orbits.json).
// Prints data/binary-orbit-audit.json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {BINARY_SYSTEMS} from '../js/binarydata.js';
import {relativeOrbit} from '../js/starmotion.js';
const published=JSON.parse(fs.readFileSync(new URL('../tests/fixtures/binary-orbits.json',import.meta.url)));
const R=180/Math.PI,wrapped=x=>((x+180)%360+360)%360-180;
const systems=BINARY_SYSTEMS.map(s=>{
  const ref=published.find(p=>p.name===s.name),l=ref.elements,n=(first,last)=>Number(l.slice(first-1,last).trim()),epoch=n(163,174);
  // Independently read, including the field-specific unit codes.
  const usno=[n(81,92)*({y:365.25,d:1,c:36525}[l[92]]),n(188,195),n(126,133)/R,n(144,151)/R,n(206,213)/R,
    l[174]==='y'?2415020.31352+(epoch-1900)*365.242198781:epoch+2400000+(l[174]==='m'?.5:0),n(106,114)*({a:1,m:.001,M:60}[l[114]])];
  usno.forEach((v,k)=>assert.ok(Math.abs(s.orbit[k]-v)<1e-8,`${s.name}: element ${k} agrees with the source record`));
  const pairs=ref.ephemerides.slice(43).trim().split(/\s+/).slice(0,10).map(Number);let separation=0,angle=0;
  for(let y=0;y<5;y++){
    const q=relativeOrbit(s,2415020.31352+(125+y)*365.242198781);
    separation=Math.max(separation,Math.abs(Math.hypot(q[0],q[1])-pairs[2*y+1]));angle=Math.max(angle,Math.abs(wrapped(Math.atan2(q[1],q[0])*R-pairs[2*y])));
  }
  return {name:s.name,usnoReference:s.reference,usnoGrade:s.grade,maxSeparationDifferenceArcsec:separation,maxPositionAngleDifferenceDegrees:angle};
});
console.log(JSON.stringify({scope:'Relative orbits against their USNO records and five yearly USNO ephemerides each (position angles include rounding and the equinox of date). This does not validate barycentres or masses.',systems},null,2));

// IAU 2000A nutation (js/precision-nutation.js, js/precisionframes.js)
// against ERFA nut00a and nut06a: node tests/nutation.mjs. References from
// tools/nutation-2000a.py --reference (µas). Within 2000 years of J2000 the
// shared frame's nutation is nut06a's; the series itself, given ERFA's
// polynomial arguments, is nut00a's at all dates, and the sidereal time
// gst06a's near the present. Beyond 4000 years of
// J2000 the frame holds the arguments' cubic and quartic terms, which ERFA
// extrapolates, and the IAU 2006 rate beyond 2000 years: there it stays
// bounded, unlike ERFA.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { precisionFrame, nutation06 } from '../js/precisionframes.js';

const { rows } = JSON.parse(fs.readFileSync(new URL('fixtures/nutation-erfa.json', import.meta.url)));
const MUAS = 180 / Math.PI * 3600e6, AS = Math.PI / 180 / 3600;
// ERFA fal03, falp03, faf03, fad03, faom03 (″), as they are
const ARGUMENTS = [[485868.249036,1717915923.2178,31.8792,.051635,-.00024470],[1287104.793048,129596581.0481,-.5532,.000136,-.00001149],[335779.526232,1739527262.8478,-12.7512,-.001037,.00000417],[1072260.703692,1602961601.2090,-6.3706,.006593,-.00003169],[450160.398036,-6962890.5431,7.4722,.007702,-.00005939]];
const erfaArguments = (T) => ARGUMENTS.map((c) => (c.reduceRight((s, a) => s * T + a, 0) % 1296000) * AS);

let series = 0, frameNear = 0, frameFar = 0, sidereal = 0, bound = [0, 0];
for (const [jd, dpsi00a, deps00a, dpsi06a, deps06a, gst06a] of rows) {
  const T = (jd - 2451545) / 36525;
  // the series: undo the IAU 2006 adjustments at the clamped rate
  const j2 = -2.7774e-6 * Math.min(20, Math.max(-20, T)), [p, e] = nutation06(T, erfaArguments(T));
  const s = Math.max(Math.abs(p / (1 + 0.4697e-6 + j2) * MUAS - dpsi00a), Math.abs(e / (1 + j2) * MUAS - deps00a));
  series = Math.max(series, s);
  assert.ok(s < 0.01, `nut00a at ${jd}: ${s} µas`);
  const f = precisionFrame(jd), d = Math.max(Math.abs(f.dpsi * MUAS - dpsi06a), Math.abs(f.deps * MUAS - deps06a));
  if (Math.abs(T) <= 20) {
    frameNear = Math.max(frameNear, d);
    assert.ok(d < 0.05, `nut06a at ${jd}: ${d} µas`);
  } else frameFar = Math.max(frameFar, d);
  if (gst06a !== null) {
    // Greenwich apparent sidereal time, UT1 taken equal to TT
    let g = Math.abs(f.sidereal(jd) * 3600e6 - gst06a);
    g = Math.min(g, 1296000e6 - g);
    sidereal = Math.max(sidereal, g);
    assert.ok(g < 1, `gst06a at ${jd}: ${g} µas`);
  }
  bound = [Math.max(bound[0], Math.abs(f.dpsi / AS)), Math.max(bound[1], Math.abs(f.deps / AS))];
}
// bounded, every 3.7 years over −13000 … 17000
for (let year = -13000; year <= 17000; year += 3.7) {
  const f = precisionFrame(2451545 + (year - 2000) * 365.25);
  bound = [Math.max(bound[0], Math.abs(f.dpsi / AS)), Math.max(bound[1], Math.abs(f.deps / AS))];
}
assert.ok(bound[0] < 22 && bound[1] < 12, `nutation bounded: ${bound} ″`);
console.log(`Nutation against ERFA: series ${series.toFixed(4)} µas (nut00a, −13000…17000); ` +
  `frame ${frameNear.toFixed(4)} µas within 2000 years of J2000 (nut06a), ` +
  `${(frameFar / 1e6).toFixed(1)}″ beyond (held arguments); sidereal time ${sidereal.toFixed(3)} µas (gst06a, 1990–2060); |Δψ|, |Δε| ≤ ${bound.map((x) => x.toFixed(1)).join(', ')}″`);

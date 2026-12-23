// The WCS Coelum saves, against wcslib: tests/fixtures/avm-wcslib.json holds
// headers written by js/avm.js for synthetic cameras (plain, mirrored, a
// distorted wide lens turned by EXIF orientation 6 and saved smaller, an
// ultrawide, a camera seeing through the air) with the sky astropy.wcs
// (wcslib, SIP) gave at 60 pixels each (work/plate-solving/wcslib.mjs
// --fixture). Here: avm.js's own TAN-SIP on the header gives the same sky,
// and the camera puts those directions back on their pixels, within the
// misfit skyWcs reported.
//   node tests/avm-wcslib.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { project } from '../js/platesolve.js';
import { wcsSky, orientationMap } from '../js/avm.js';

const RAD = Math.PI / 180;
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/avm-wcslib.json', import.meta.url), 'utf8'));
const unit = ([ra, dec]) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
const angle = (a, b) => Math.atan2(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);

// FITS cards (80 characters: key, "= ", value, "/ comment") → WCS object.
function readHeader(text) {
  const h = {};
  for (let i = 0; i < text.length; i += 80) {
    const card = text.slice(i, i + 80), key = card.slice(0, 8).trim();
    if (key === 'END') break;
    if (card.slice(8, 10) !== '= ') continue;
    const v = card.slice(10).trim();
    h[key] = v.startsWith("'") ? v.slice(1, v.indexOf("'", 1)).trim() : Number(v.split('/')[0]);
  }
  const terms = name => Object.keys(h).filter(k => new RegExp(`^${name}_\\d+_\\d+$`).test(k)).map(k => [...k.split('_').slice(1).map(Number), h[k]]);
  return {
    h,
    wcs: { crval: [h.CRVAL1, h.CRVAL2], crpix: [h.CRPIX1, h.CRPIX2], cd: [[h.CD1_1, h.CD1_2], [h.CD2_1, h.CD2_2]], sip: h.CTYPE1.endsWith('-SIP') ? { a: terms('A'), b: terms('B'), ap: terms('AP'), bp: terms('BP') } : null },
  };
}

assert.ok(fixture.length >= 5);
for (const c of fixture) {
  const { h, wcs } = readHeader(c.header);
  assert.deepEqual([h.NAXIS1, h.NAXIS2], c.size, c.name);
  const [width, height] = c.size, o = orientationMap(c.orientation, width / c.scale, height / c.scale);
  const fromPhoto = (x, y) => o.fromPhoto(x, y).map(v => v * c.scale);
  let ours = 0, cam = 0;
  for (const [[X, Y], sky] of c.points) {
    const e = unit(sky);
    // avm.js's evaluation of the header against wcslib's
    ours = Math.max(ours, angle(wcsSky(wcs, X, Y), e) / RAD * 3600);
    // wcslib's direction, through the camera, back to its stored pixel
    const p = project(c.cam, e), [x, y] = fromPhoto(...p);
    cam = Math.max(cam, Math.hypot(x + 0.5 - X, height - y + 0.5 - Y));
  }
  assert.ok(ours < 1e-4, `${c.name}: avm.js and wcslib ${ours}″ apart`);
  // within the misfit skyWcs reported for it (0.05 px or better, except
  // where the polynomials cannot follow)
  assert.ok(cam <= 1.001 * c.error + 0.002, `${c.name}: wcslib's sky ${cam.toFixed(3)} px off the camera, beyond the ${c.error} px reported`);
}
console.log('avm-wcslib: ok');

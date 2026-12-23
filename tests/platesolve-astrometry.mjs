// Coelum's plate solutions of real photos against astrometry.net's
// (work/plate-solving/astrometry.mjs; the photos are not in the repo, the
// solutions and the comparison are, in astrometry-results.json). Here,
// with no Python and no network: the comparison comes out the same from
// the committed solutions, astrometry.net's TAN-SIP evaluated by avm.js
// (wcsSky) where the tool used astropy; Coelum's score on the committed
// detections too; and the findings the README states still hold.
//   node tests/platesolve-astrometry.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { catalogStars, project, unproject } from '../js/platesolve.js';
import { CHART_STARS } from '../js/stardata.js';
import { compare, headerWcs, scored } from '../work/plate-solving/astrometry-compare.mjs';

const { photos } = JSON.parse(fs.readFileSync(new URL('../work/plate-solving/astrometry-results.json', import.meta.url), 'utf8'));
const RAD = Math.PI / 180, catalog = catalogStars({ chart: CHART_STARS });
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} against ${b}`);

assert.ok(photos.length >= 4);
let compared = 0;
for (const p of photos) {
  assert.match(p.sha256, /^[0-9a-f]{64}$/);
  assert.ok(p.coelum.ok, `${p.photo}: Coelum solved it`);
  const { cam, stars } = p.coelum;
  // Coelum's chart stars about the field, through its camera, against the
  // detections (SEP's, committed).
  const axis = unproject(cam, cam.W / 2, cam.H / 2), cone = Math.cos(Math.atan(Math.hypot(cam.W, cam.H) / 2 / cam.f) + 3 * RAD), near = [];
  for (let i = 0; i < catalog.N; i++) { const e = [catalog.xyz[3 * i], catalog.xyz[3 * i + 1], catalog.xyz[3 * i + 2]]; if (e[0] * axis[0] + e[1] * axis[1] + e[2] * axis[2] > cone) near.push(e); }
  const s = scored(near.map(e => project(cam, e)), p.detections, cam.W, cam.H, p.radius);
  close(s.n, p.coelum.scored.n, 1, `${p.photo}: Coelum's stars on the detections`);
  close(s.rms, p.coelum.scored.rms, 0.02, `${p.photo}: Coelum's rms on the detections`);
  const a = p.astrometry;
  if (!a.ok) continue;
  compared++;
  // astropy and avm.js read astrometry.net's header alike
  assert.ok(a.comparison.wcsSkyVsAstropy < 0.01, `${p.photo}: wcsSky ${a.comparison.wcsSkyVsAstropy}″ from astropy`);
  const c = compare(cam, stars, headerWcs(a.header));
  close(c.centre, a.comparison.centre, 0.05, `${p.photo}: centre`);
  close(c.scale[1], a.comparison.scale[1], 1e-3, `${p.photo}: scale`);
  close(c.roll, a.comparison.roll, 1e-4, `${p.photo}: roll`);
  for (const [k, v] of Object.entries(a.comparison.regions)) {
    assert.equal(c.regions[k].n, v.n, `${p.photo} ${k}: points`);
    for (const m of ['medianPx', 'maxPx']) close(c.regions[k][m], v[m], 0.002, `${p.photo} ${k}: ${m}`);
    for (const m of ['medianArcsec', 'maxArcsec']) close(c.regions[k][m], v[m], 0.2, `${p.photo} ${k}: ${m}`);
  }
  // The pixel conventions agree: astrometry.net's stars sit on the
  // detections with no shift beyond the scatter (a convention off by one
  // would show as a whole pixel on the sharp photos).
  assert.ok(Math.hypot(...a.scored.mean) < 0.5 * a.scored.rms, `${p.photo}: astrometry.net shifted by ${a.scored.mean}`);
  // Scored on the same detections and stars, Coelum fits about as many as
  // astrometry.net, about as closely (within 20%).
  assert.ok(p.coelum.scored.n >= 0.95 * a.scored.n && p.coelum.scored.rms <= 1.2 * a.scored.rms, `${p.photo}: Coelum ${JSON.stringify(p.coelum.scored)}, astrometry.net ${JSON.stringify(a.scored)}`);
  // Both put the frame's centre and scale alike (within 3 px and 0.3%).
  assert.ok(a.comparison.centre / a.comparison.scale[0] < 3, `${p.photo}: centres ${a.comparison.centre}″ apart`);
  assert.ok(Math.abs(a.comparison.scale[1] / a.comparison.scale[0] - 1) < 0.003, `${p.photo}: scales ${a.comparison.scale}`);
}
assert.ok(compared >= 4, `${compared} photos solved by both`);
console.log('platesolve-astrometry: ok');

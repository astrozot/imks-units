// Plate solving on a synthetic phone photo of the sky over Milan:
// node tests/platesolve.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { refitCamera, atmosphereScale, catalogStars, horizonSky, j2000Sky, project, unproject, pointing, grayImage, detectStars, hintFor, solveHinted, solveBlind, quadIndex, solveQuads, solveZoom, rotationAngle } from '../js/platesolve.js';
import { skyFrame, horizonToJ2000, readStars } from '../js/coelum.js';
import { CHART_STARS } from '../js/stardata.js';

const RAD = Math.PI / 180;
const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
const T = a => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Rotation by angle (degrees) about a unit axis.
const turn = ([x, y, z], deg) => {
  const s = Math.sin(deg * RAD), C = 1 - Math.cos(deg * RAD);
  return [1 - C * (y * y + z * z), -s * z + C * x * y, s * y + C * x * z, s * z + C * x * y, 1 - C * (x * x + z * z), -s * x + C * y * z, -s * y + C * x * z, s * x + C * y * z, 1 - C * (x * x + y * y)];
};
// A camera looking at azimuth az, altitude alt, turned by roll (degrees):
// rows left, up, forward in [east, north, up].
function attitude(az, alt, roll) {
  const f = [Math.sin(az * RAD) * Math.cos(alt * RAD), Math.cos(az * RAD) * Math.cos(alt * RAD), Math.sin(alt * RAD)];
  const n = Math.hypot(f[0], f[1]), up = [-f[2] * f[0] / n, -f[2] * f[1] / n, n], left = cross(up, f);
  const c = Math.cos(roll * RAD), s = Math.sin(roll * RAD), u2 = up.map((u, i) => u * c + left[i] * s);
  return [...cross(u2, f), ...u2, ...f];
}
let seed = 7;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

// The sky: Milan, 23 December 2026, 22:00 UT; 1200×900 from a 26 mm-equivalent
// lens (67°×53°) looking east-north-east at 22°, turned 6°, a little barrel
// distortion; stars to V 5.5 (a suburban sky), houses with lit windows
// below the horizon, hot pixels, a phone's tone curve.
const W = 1200, H = 900, place = [45.46, 9.19, 120], time = Date.UTC(2026, 11, 23, 22) / 1000;
const toHorizon = T(horizonToJ2000(skyFrame(time, place)));
const stars = catalogStars({ chart: CHART_STARS });
const sky = horizonSky(stars, toHorizon);
const truth = { W, H, cx: W / 2, cy: H / 2, f: 26 / Math.hypot(36, 24) * Math.hypot(W, H), k1: 0.02, k2: 0, R: attitude(70, 22, 6) };
function render(cam, { flip = false } = {}) {
  const lin = new Float32Array(W * H), bg = 400, sb = 20, psf = 1.3;
  const Flim = 5 * sb * Math.sqrt(4 * Math.PI) * psf, flux = m => Flim * 10 ** (-0.4 * (m - 5.5));
  const stamp = (x0, y0, F) => {
    const k = F / (2 * Math.PI * psf * psf);
    for (let y = Math.max(0, Math.floor(y0) - 6); y <= Math.min(H - 1, Math.floor(y0) + 6); y++)
      for (let x = Math.max(0, Math.floor(x0) - 6); x <= Math.min(W - 1, Math.floor(x0) + 6); x++)
        lin[y * W + x] += k * Math.exp(-((x + .5 - x0) ** 2 + (y + .5 - y0) ** 2) / (2 * psf * psf));
  };
  for (const s of sky) {
    if (s.m > 6.5) break;
    const p = project(cam, s.e);
    if (p) stamp(p[0], p[1], flux(s.m));
  }
  const ground = (x, y) => unproject(cam, x, y)[2] < 0;
  for (let n = 0, k = 0; n < 15 && k < 5000; k++) { const x = rand() * W, y = rand() * H; if (ground(x, y)) { stamp(x, y, flux(1 - 3 * rand())); n++; } }
  const gray = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, below = ground(x, y);
    let v = lin[i] + (below ? 0.7 * bg : bg * (1 + 0.8 * Math.exp(-Math.max(0, unproject(cam, x, y)[2]) / 0.25)));
    v += Math.sqrt(v) * gauss();
    gray[flip ? y * W + (W - 1 - x) : i] = Math.max(0, Math.min(255, Math.round(255 * Math.max(0, (v - 0.6 * bg) / (250 * sb)) ** (1 / 2.2))));
  }
  for (let k = 0; k < 30; k++) gray[Math.floor(rand() * H) * W + Math.floor(rand() * W)] = 200;
  return gray;
}
const pixelError = (cam, R) => rotationAngle(cam.R, R) * RAD * truth.f;

// The camera model: unproject inverts project, distorted and mirrored.
for (const mirror of [false, true]) {
  const cam = { ...truth, k1: 0.05, k2: -0.01, mirror };
  for (const [x, y] of [[10, 20], [600, 450], [1190, 880]]) {
    const p = project(cam, unproject(cam, x, y));
    assert.ok(Math.hypot(p[0] - x, p[1] - y) < 1e-6, `round trip at ${x},${y}`);
  }
}
// Binning: a 3000-px-wide RGBA becomes 1500 wide, averaged.
{
  const rgba = new Uint8ClampedArray(3000 * 4 * 4).fill(100);
  for (let i = 0; i < 4; i++) rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = 200;
  const g = grayImage(rgba, 3000, 4);
  assert.deepEqual([g.W, g.H, g.scale], [1500, 2, 2]);
  assert.equal(g.gray[0], 150);
}
// Detection: no stars on an edge (a skyline) or a hot pixel.
{
  const g = new Uint8Array(400 * 300);
  for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) g[y * 400 + x] = y > 150 + 20 * Math.sin(x / 30) ? 10 : 60 + ((x * 7 + y * 13) % 5);
  g[50 * 400 + 50] = 250;
  assert.equal(detectStars(g, 400, 300).length, 0);
}

const image = render(truth);
// The frame's bottom shows the ground (about the lowest tenth).
assert.ok(unproject(truth, W / 2, H - 1)[2] < 0 && unproject(truth, W / 2, 0.85 * H)[2] > 0);
const dets = detectStars(image, W, H);
assert.ok(dets.length > 40, `${dets.length} detections`);
// The brightest detections sit on catalog stars or on the lights below.
{
  const bright = sky.filter(s => s.m < 3).map(s => project(truth, s.e)).filter(p => p && p[0] > 5 && p[1] > 5 && p[0] < W - 5 && p[1] < H - 5);
  const found = bright.filter(p => dets.some(d => Math.hypot(d.x - p[0], d.y - p[1]) < 1));
  assert.ok(found.length >= bright.length - 1, `${found.length} of ${bright.length} bright stars within 1 px`);
  // Positions are continuous (pixel i spans [i, i + 1)), as project()
  // gives them: no half-pixel bias, which a viewer would show as rings
  // off their stars.
  const offsets = bright.map(p => dets.find(d => Math.hypot(d.x - p[0], d.y - p[1]) < 1)).map((d, k) => d && [d.x - bright[k][0], d.y - bright[k][1]]).filter(Boolean);
  const mean = j => offsets.reduce((a, o) => a + o[j], 0) / offsets.length;
  assert.ok(Math.abs(mean(0)) < 0.1 && Math.abs(mean(1)) < 0.1, `detections biased by ${mean(0).toFixed(2)}, ${mean(1).toFixed(2)} px`);
}

// With the metadata a phone writes: time and place exact, the tilt 1.5° off,
// the compass 120° off, the focal length 3% off. hintFor searches every
// heading on a field this wide.
const tilted = (R, tiltDeg, headDeg) => mul(turn([0.6, 0.8, 0], tiltDeg), mul(R, turn([0, 0, 1], headDeg)));
{
  const hint = hintFor({ R: tilted(truth.R, 1.5, 120), f: truth.f * 1.03, W, H });
  assert.equal(hint.headTol, 180);
  const r = solveHinted(dets, sky, hint, { W, H });
  assert.ok(r.ok, r.why);
  assert.ok(pixelError(r.cam, truth.R) < 1, `attitude off by ${pixelError(r.cam, truth.R).toFixed(2)} px`);
  assert.ok(Math.abs(r.cam.f / truth.f - 1) < 0.005, `focal off by ${((r.cam.f / truth.f - 1) * 100).toFixed(2)}%`);
  assert.ok(Math.abs(r.cam.k1 - truth.k1) < 0.01, `k1 ${r.cam.k1}`);
  assert.ok(r.rms < 0.6 && r.n >= 20, `${r.n} matches, rms ${r.rms}`);
  const p = pointing(r.cam);
  assert.ok(Math.abs(p.az - 70) < 0.05 && Math.abs(p.alt - 22) < 0.05 && Math.abs(p.roll + 6) < 0.05, JSON.stringify(p));
  // The matched stars are named ones where the chart names them.
  assert.ok(r.stars.some(s => stars.name[s.i]), 'named stars among the matches');
  // The camera is used in J2000 (the overlay, the WCS): refitted there, it
  // puts the catalog stars where the truth sees them, refraction included,
  // as the quads do. Carried over unchanged, the hint's camera, solved on
  // the refracted sky, put them all a refraction low (1.4 px here).
  const offset = (cam) => {
    let dy = 0, n = 0;
    for (const h of sky) {
      if (stars.v[h.i] > 5.5) continue;
      const q = project(truth, h.e), p = project(cam, [stars.xyz[3 * h.i], stars.xyz[3 * h.i + 1], stars.xyz[3 * h.i + 2]]);
      if (q && p && q[0] >= 0 && q[1] >= 0 && q[0] < W && q[1] < H) { dy += p[1] - q[1]; n++; }
    }
    return dy / n;
  };
  const carried = { ...r.cam, R: mul(r.cam.R, toHorizon) }, seen = sky.map(({ m, i }) => ({ e: [stars.xyz[3 * i], stars.xyz[3 * i + 1], stars.xyz[3 * i + 2]], m, i }));
  const j = refitCamera(dets, seen, { ...r, cam: carried }, { W, H });
  assert.ok(j.refit && j.n >= 0.8 * r.n && j.rms < 0.6, `refit: ${j.n} matches, rms ${j.rms}`);
  assert.ok(offset(carried) > 1.2, `the carried camera ${offset(carried).toFixed(2)} px low`);
  assert.ok(Math.abs(offset(j.cam)) < 0.8, `refitted camera off by ${offset(j.cam).toFixed(2)} px`);
  // With the photo's time and place, the camera sees through the air
  // (cam.atm): the refraction across the frame, 22° at the centre and near
  // the horizon below it, is then followed, where a plain J2000 camera can
  // only take its mean.
  const worst = (cam) => {
    let m = 0;
    for (const h of sky) {
      if (stars.v[h.i] > 5.5) continue;
      const q = project(truth, h.e), p = project(cam, [stars.xyz[3 * h.i], stars.xyz[3 * h.i + 1], stars.xyz[3 * h.i + 2]]);
      if (q && p && q[0] >= 0 && q[1] >= 0 && q[0] < W && q[1] < H) m = Math.max(m, Math.hypot(p[0] - q[0], p[1] - q[1]));
    }
    return m;
  };
  // As the worker does: refitted on the apparent sky, then `atm` added.
  const a = refitCamera(dets, sky, { ...r, cam: { ...j.cam, R: mul(j.cam.R, T(toHorizon)) } }, { W, H });
  assert.ok(a.refit && a.rms < 0.6, `atmospheric refit: rms ${a.rms} (J2000 ${j.rms})`);
  a.cam.atm = { M: toHorizon, scale: 1 };
  assert.ok(worst(j.cam) > 1.5 && worst(a.cam) < 0.6, `worst star: J2000 ${worst(j.cam).toFixed(2)} px, through the air ${worst(a.cam).toFixed(2)} px`);
  // project and unproject still invert each other through the air, below
  // the horizon too; the J2000 pointing is the true line of sight.
  for (const [x, y] of [[10, 20], [600, 450], [1190, 880]]) {
    const back = project(a.cam, unproject(a.cam, x, y));
    assert.ok(Math.hypot(back[0] - x, back[1] - y) < 1e-6, `atmospheric round trip at ${x}, ${y}`);
  }
  const pj = pointing(a.cam, 'j2000'), pt = pointing({ ...truth, R: mul(truth.R, toHorizon) }, 'j2000');
  assert.ok(Math.hypot((pj.ra - pt.ra) * Math.cos(pt.dec * RAD), pj.dec - pt.dec) < 0.05, 'the true line of sight');
  // Standard air is a little thinner at height.
  assert.ok(Math.abs(atmosphereScale(0) - 0.986) < 0.002 && atmosphereScale(2000) < 0.84 * atmosphereScale(0));
}
// Gravity 15° off: no solution rather than a wrong one.
{
  const r = solveHinted(dets, sky, hintFor({ R: tilted(truth.R, 15, 0), f: truth.f, W, H }), { W, H });
  assert.ok(!r.ok || pixelError(r.cam, truth.R) < 1, 'a wrong attitude was accepted');
  assert.equal(r.ok, false);
}
// On a narrow field the compass is used.
assert.equal(hintFor({ R: truth.R, f: 5000, W, H }).headTol, 60);

// No metadata: the J2000 sky, the focal length scanned. The house lights
// outshine the stars, so the brightest detections fail and the next window
// of them solves. The pointing is the truth's in J2000 (to the refraction,
// which the blind solve does not model).
{
  const r = solveBlind(dets, j2000Sky(stars), { W, H }, { focals: [24] });
  assert.ok(r.ok, r.why);
  assert.ok(Math.abs(r.focal35 - 26) < 0.3, `focal ${r.focal35}`);
  assert.ok(rotationAngle(r.cam.R, mul(truth.R, toHorizon)) < 0.1, `J2000 attitude off by ${rotationAngle(r.cam.R, mul(truth.R, toHorizon))}°`);
}
// A mirrored picture (a star diagonal) solves as mirrored, and only so.
{
  const flipped = detectStars(render(truth, { flip: true }), W, H), hint = hintFor({ R: truth.R, f: truth.f, W, H });
  const r = solveHinted(flipped, sky, hint, { W, H }, { mirror: true });
  assert.ok(r.ok && r.cam.mirror, r.why);
  assert.ok(pixelError(r.cam, truth.R) < 1);
  const s = r.stars[0], p = project(r.cam, sky.find(q => q.i === s.i).e);
  assert.ok(Math.hypot(p[0] - s.x, p[1] - s.y) < 3, 'matches in the picture\'s own pixels');
  assert.equal(solveHinted(flipped, sky, hint, { W, H }).ok, false);
}
// The quad index: the same stars in any picture give the same codes, so
// the blind solve is a lookup. On this picture: no metadata, the focal
// length unknown, house lights among the brightest detections.
{
  const index = quadIndex(stars);
  assert.ok(index.sizes.length > 30000 && index.ms < 3000, `${index.sizes.length} quads in ${index.ms} ms`);
  const r = solveQuads(dets, index, j2000Sky(stars), { W, H });
  assert.ok(r.ok, r.why);
  assert.ok(r.ms < 3000, `${r.ms} ms`);
  assert.ok(Math.abs(r.focal35 - 26) < 0.3, `focal ${r.focal35}`);
  assert.ok(rotationAngle(r.cam.R, mul(truth.R, toHorizon)) < 0.1, 'J2000 attitude');
  // Mirrored (a star diagonal): found with mirror 'both', as mirrored.
  const flipped = detectStars(render(truth, { flip: true }), W, H);
  const m = solveQuads(flipped, index, j2000Sky(stars), { W, H }, { mirror: 'both' });
  assert.ok(m.ok && m.cam.mirror && rotationAngle(m.cam.R, mul(truth.R, toHorizon)) < 0.1, m.why);
  // A cropped photo: its optical centre 60 px right of and 40 px above the
  // frame's middle. The fit grown out to the corners finds the centre, so
  // the corners match too (with the centre held at the middle, the radial
  // distortion bends to make up for it and the corners go off).
  {
    const crop = { ...truth, cx: W / 2 + 60, cy: H / 2 - 40 }, c = solveQuads(detectStars(render(crop), W, H), index, j2000Sky(stars), { W, H });
    assert.ok(c.ok, c.why);
    assert.ok(Math.hypot(c.cam.cx - crop.cx, c.cam.cy - crop.cy) < 6, `centre ${c.cam.cx.toFixed(1)}, ${c.cam.cy.toFixed(1)}`);
    const R = mul(truth.R, toHorizon), far = j2000Sky(stars).map(st => [project({ ...crop, R }, st.e), project(c.cam, st.e)]).filter(([a]) => a && Math.hypot(a[0] - crop.cx, a[1] - crop.cy) > 0.7 * Math.hypot(W, H) / 2 && a[0] > 0 && a[1] > 0 && a[0] < W && a[1] < H);
    const worst = Math.max(...far.map(([a, b]) => b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Infinity));
    assert.ok(far.length >= 5 && worst < 1.5, `${far.length} stars near the corners, worst ${worst.toFixed(2)} px off`);
  }
  // Random dots are no sky: nothing is accepted.
  for (let k = 0; k < 10; k++) {
    const fake = Array.from({ length: 150 }, (_, i) => ({ x: 10 + rand() * (W - 20), y: 10 + rand() * (H - 20), flux: 1000 - i }));
    assert.equal(solveQuads(fake, index, j2000Sky(stars), { W, H }, { mirror: 'both' }).ok, false, 'random dots solved');
  }
}
// Zoom levels: a 10× field (260 mm equivalent, 6°×4.5°) of stars to V 7.5,
// as detections. The 5× index alone cannot solve it; up to 10×, with the
// star file to magnitude 8, the second level does, in either handedness.
{
  const buf = fs.readFileSync(new URL('../data/stars-8.bin', import.meta.url));
  const file = readStars(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const deep = j2000Sky(catalogStars({ chart: CHART_STARS, file, limit: 7.5 }));
  const cam = { W, H, cx: W / 2, cy: H / 2, f: 260 / Math.hypot(36, 24) * Math.hypot(W, H), k1: 0, k2: 0, R: attitude(200, 35, 20) };
  const shot = mirror => deep.map(s => ({ p: project(cam, s.e), m: s.m })).filter(({ p }) => p && p[0] >= 0 && p[1] >= 0 && p[0] < W && p[1] < H)
    .map(({ p, m }) => ({ x: mirror ? W - p[0] : p[0], y: p[1], flux: 10 ** (-0.4 * m) }));
  const dets = shot(false);
  assert.ok(dets.length >= 10, `${dets.length} stars in the field`);
  assert.equal(solveZoom(dets, { W, H }, { chart: CHART_STARS, file, zoom: 5 }).ok, false, 'solved at 5×');
  const levels = [], r = solveZoom(dets, { W, H }, { chart: CHART_STARS, file, zoom: 20, progress: z => levels.push(z) });
  assert.ok(r.ok && r.zoom === 10, r.why);
  assert.deepEqual(levels, [5, 10], 'no 20× level: the file only reaches magnitude 8');
  assert.ok(Math.abs(r.focal35 - 260) < 2, `focal ${r.focal35}`);
  assert.ok(rotationAngle(r.cam.R, cam.R) < 0.02, 'attitude');
  assert.equal(r.catalog.v[r.stars[0].i] <= 7.5, true);
  const m = solveZoom(shot(true), { W, H }, { chart: CHART_STARS, file, zoom: 10 });
  assert.ok(m.ok && m.cam.mirror && rotationAngle(m.cam.R, cam.R) < 0.02, m.why);
}
console.log('platesolve: ok');

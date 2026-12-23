// The WCS Coelum saves (js/avm.js: the FITS header, and the AVM XMP in a
// JPEG) read by astropy (wcslib, SIP) and PyAVM, against Coelum's own
// camera model (platesolve.js project/unproject), for synthetic cameras:
// plain, rolled, mirrored, a distorted wide lens with an off-centre axis
// in all eight EXIF orientations and saved smaller, ultrawides, two
// cameras seeing through the air (cam.atm), and the cameras Coelum solved
// on the real photos (astrometry-results.json).
//
//   node wcslib.mjs <python> [--fixture]
//
// <python> has astropy and pyavm (the venv of the README). Writes
// wcslib-results.json; with --fixture, also tests/fixtures/avm-wcslib.json
// (a few cases' headers, cameras and wcslib's pixel → sky at 60 points),
// which tests/avm-wcslib.mjs checks without Python.
//
// Per case and both ways (stored pixel → sky, sky → stored pixel), at a
// 41 × 41 grid from edge to edge and 1000 random pixels: the largest
// difference in pixels (a direction's pixel through the camera) between
// - Coelum's camera and astropy on the header (`header`),
// - Coelum's camera and PyAVM's WCS from the JPEG's XMP, its full FITS
//   header (`avmFull`) and its basic Spatial fields, no SIP (`avmBasic`),
// - Coelum's own TAN-SIP evaluation (wcsSky, wcsPixel) and astropy on the
//   same header (`ours`, arcseconds).
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { project, unproject } from '../../js/platesolve.js';
import { skyWcs, wcsSky, wcsPixel, orientationMap, fitsHeader, avmPacket, withXmp } from '../../js/avm.js';
import { skyFrame, horizonToJ2000 } from '../../js/coelum.js';
import { writeBMP } from './sim.mjs';

const [python, flag] = process.argv.slice(2);
if (!python) { console.log('node wcslib.mjs <python> [--fixture]'); process.exit(1); }
const here = fileURLToPath(new URL('.', import.meta.url)), TMP = `${os.tmpdir()}/plate-solving/wcslib-${process.pid}`;
fs.mkdirSync(TMP, { recursive: true });
const RAD = Math.PI / 180, F35 = Math.hypot(36, 24);
const T = a => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const radec = e => [(Math.atan2(e[1], e[0]) / RAD + 360) % 360, Math.asin(Math.max(-1, Math.min(1, e[2]))) / RAD];
const unit = ([ra, dec]) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
const angle = (a, b) => Math.atan2(Math.hypot(...cross(a, b)), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);

// A J2000 camera looking at (ra, dec), rolled (as tests/avm.mjs).
function camera({ ra, dec, roll = 0, W = 4000, H = 3000, f = 3200, cx = W / 2, cy = H / 2, k1 = 0, k2 = 0, mirror = false }) {
  const a = ra * RAD, d = dec * RAD, z = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const east = [-Math.sin(a), Math.cos(a), 0], north = [-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d)];
  const c = Math.cos(roll * RAD), s = Math.sin(roll * RAD);
  const x = [0, 1, 2].map(k => c * east[k] + s * north[k]), y = [0, 1, 2].map(k => -s * east[k] + c * north[k]);
  return { W, H, cx, cy, f, k1, k2, mirror, R: [...x, ...y, ...z] };
}
// A camera in the horizon frame (rows left, up, forward in east, north,
// up; as tests/platesolve.mjs), seeing through the air of Milan on the
// night of 23 December 2026.
function horizonCamera({ az, alt, roll = 0, W = 4032, H = 3024, mm = 26, k1 = 0 }) {
  const f0 = [Math.sin(az * RAD) * Math.cos(alt * RAD), Math.cos(az * RAD) * Math.cos(alt * RAD), Math.sin(alt * RAD)];
  const n = Math.hypot(f0[0], f0[1]), up = [-f0[2] * f0[0] / n, -f0[2] * f0[1] / n, n], left = cross(up, f0);
  const c = Math.cos(roll * RAD), s = Math.sin(roll * RAD), u2 = up.map((u, i) => u * c + left[i] * s);
  const M = T(horizonToJ2000(skyFrame(Date.UTC(2026, 11, 23, 22) / 1000, [45.46, 9.19, 120])));
  return { W, H, cx: W / 2, cy: H / 2, f: mm / F35 * Math.hypot(W, H), k1, k2: 0, R: [...cross(u2, f0), ...u2, ...f0], atm: { M, scale: 1 } };
}
const phone = camera({ ra: 280, dec: 85, roll: -12, W: 4032, H: 3024, f: 2900, cx: 2200, cy: 1400, k1: -0.08, k2: 0.02 });
const halfV = Math.atan(1512 / (26 / F35 * Math.hypot(4032, 3024))) / RAD;
const cases = [
  ['plain', camera({ ra: 83.8, dec: -5.4 })],
  ['rolled 30°', camera({ ra: 10, dec: 60, roll: 30 })],
  ['mirrored', camera({ ra: 10, dec: 60, roll: 30, mirror: true })],
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(o => [`distorted wide, orientation ${o}`, phone, { orientation: o }]),
  ['distorted wide, orientation 6, saved at 0.37', phone, { orientation: 6, scale: 0.37 }],
  ['distorted wide, mirrored', { ...phone, mirror: true }],
  ['ultrawide 13 mm', camera({ ra: 200, dec: -30, roll: 75, W: 4032, H: 3024, f: 13 / F35 * 5040, k1: -0.03 })],
  ['ultrawide 13 mm, strong barrel', camera({ ra: 200, dec: -30, roll: 75, W: 4032, H: 3024, f: 13 / F35 * 5040, k1: -0.12, k2: 0.03 })],
  [`through the air, lower edge 15° up`, horizonCamera({ az: 70, alt: 15 + halfV, roll: 4, k1: -0.02 })],
  [`through the air, lower edge on the horizon`, horizonCamera({ az: 200, alt: halfV, roll: -3, k1: -0.02 })],
];
try {
  for (const p of JSON.parse(fs.readFileSync(`${here}astrometry-results.json`, 'utf8')).photos) if (p.coelum?.ok) cases.push([`solved ${p.photo}`, p.coelum.cam]);
} catch { /* no real photos solved */ }

let seed = 11;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const out = [], fixture = [];
for (const [k, [name, cam, { orientation = 1, scale = 1 } = {}]] of cases.entries()) {
  const swapped = orientation >= 5;
  const width = Math.round((swapped ? cam.H : cam.W) * scale), height = Math.round((swapped ? cam.W : cam.H) * scale);
  const o = orientationMap(orientation, width / scale, height / scale);
  const toPhoto = (x, y) => o.toPhoto(x / scale, y / scale), fromPhoto = (x, y) => o.fromPhoto(x, y).map(v => v * scale);
  const wcs = skyWcs(cam, { width, height, toPhoto, fromPhoto });
  // Stored pixels (continuous, from the top left), and the camera's
  // direction at each.
  const px = [];
  for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) px.push([width * i / 40, height * j / 40].map((v, a) => Math.min(v, (a ? height : width) - 1e-6)));
  for (let i = 0; i < 1000; i++) px.push([rand() * width, rand() * height]);
  const dirs = px.map(([x, y]) => unproject(cam, ...toPhoto(x, y)));
  const fitsPx = px.map(([x, y]) => [x + 0.5, height - y + 0.5]);
  // A stored pixel of a direction through the camera.
  const stored = e => { const p = project(cam, e); return p && fromPhoto(...p); };
  const header = fitsHeader(wcs);
  // The JPEG: a black picture of the stored size, with the AVM packet.
  const bmp = `${TMP}/c${k}.bmp`, jpg = `${TMP}/c${k}.jpg`;
  writeBMP(bmp, new Uint8Array(width * height), width, height);
  execFileSync('sips', ['-s', 'format', 'jpeg', bmp, '--out', jpg], { stdio: 'ignore' });
  fs.writeFileSync(jpg, withXmp(fs.readFileSync(jpg), avmPacket(wcs)));
  fs.unlinkSync(bmp);
  fs.writeFileSync(`${TMP}/c${k}.json`, JSON.stringify({ header, jpeg: jpg, pixels: fitsPx, directions: dirs.map(radec) }));
  out.push({ name, k, cam, wcs, px, dirs, fitsPx, stored, header, width, height });
}
execFileSync(python, ['-I', `${here}wcslib_check.py`, TMP, String(out.length)], { stdio: 'inherit' });

const results = [];
for (const c of out) {
  const a = JSON.parse(fs.readFileSync(`${TMP}/c${c.k}-astropy.json`, 'utf8'));
  // pixel → sky: the direction's stored pixel through the camera, against
  // the pixel; sky → pixel: the pixel given against the camera's.
  const toSky = sky => Math.max(...sky.map((s, i) => { const p = c.stored(unit(s)); return p ? Math.hypot(p[0] - c.px[i][0], p[1] - c.px[i][1]) : Infinity; }));
  const toPx = pix => Math.max(...pix.map(([X, Y], i) => Math.hypot(X - c.fitsPx[i][0], Y - c.fitsPx[i][1])));
  const ours = Math.max(...a.header.sky.map((s, i) => angle(unit(s), wcsSky(c.wcs, ...c.fitsPx[i])) / RAD * 3600));
  const oursPx = Math.max(...a.header.pixels.map(([X, Y], i) => { const q = wcsPixel(c.wcs, c.dirs[i]); return Math.hypot(q[0] - X, q[1] - Y); }));
  const r = (v, d = 4) => +v.toFixed(d);
  const row = {
    name: c.name, size: [c.width, c.height], sip: c.wcs.sip ? c.wcs.sip.order : 0, claimed: r(c.wcs.error), plain: r(c.wcs.plain, 2),
    header: { toSky: r(toSky(a.header.sky)), toPixel: r(toPx(a.header.pixels)), toPixelAP: a.header.pixelsAP ? r(toPx(a.header.pixelsAP)) : null },
    avmFull: { toSky: r(toSky(a.avmFull.sky)), toPixel: r(toPx(a.avmFull.pixels)), quality: a.quality },
    avmBasic: { toSky: r(toSky(a.avmBasic.sky), 2), toPixel: r(toPx(a.avmBasic.pixels), 2) },
    ours: { arcsec: r(ours, 6), px: r(oursPx, 6) },
    headerClean: a.header_ok,
  };
  results.push(row);
  console.log(`${c.name.padEnd(46)} SIP ${row.sip} · claimed ${row.claimed.toFixed(3)} px · astropy header ${row.header.toSky.toFixed(3)} / ${row.header.toPixel.toFixed(3)} / AP ${row.header.toPixelAP?.toFixed(3) ?? '-'} px${row.headerClean ? '' : ' (warnings)'} · PyAVM full ${row.avmFull.toSky.toFixed(3)} / ${row.avmFull.toPixel.toFixed(3)} px, basic ${row.avmBasic.toSky.toFixed(1)} px (TAN alone ${row.plain}) · wcsSky vs wcslib ${row.ours.arcsec.toExponential(1)}″`);
  if (flag === '--fixture' && /^(plain|mirrored|distorted wide, orientation 6, saved|through the air, lower edge 15|ultrawide)/.test(c.name)) {
    const pick = [0, 40, 1680, 820, ...Array.from({ length: 56 }, (_, i) => 1681 + 17 * i)];
    fixture.push({ name: c.name, error: +c.wcs.error.toPrecision(6), cam: c.cam, orientation: cases[c.k][2]?.orientation ?? 1, scale: cases[c.k][2]?.scale ?? 1, size: [c.width, c.height], header: c.header, points: pick.map(i => [c.fitsPx[i], a.header.sky[i]].map(v => v.map(x => +x.toPrecision(15)))) });
  }
}
fs.rmSync(TMP, { recursive: true });
fs.writeFileSync(`${here}wcslib-results.json`, JSON.stringify({
  generated: new Date().toISOString().slice(0, 10),
  method: 'js/avm.js skyWcs → fitsHeader read by astropy.wcs (wcslib, SIP), and avmPacket in a JPEG read by PyAVM (full FITS header and basic fields), against platesolve.js project/unproject at 2681 stored pixels per case; largest differences in pixels both ways',
  cases: results,
}, null, 1) + '\n');
if (flag === '--fixture') fs.writeFileSync(`${here}../../tests/fixtures/avm-wcslib.json`, JSON.stringify(fixture) + '\n');

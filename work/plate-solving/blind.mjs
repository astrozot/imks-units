// node blind.mjs <image> [maxMs]: solve with no hint at all (no time, place,
// attitude or focal): the whole sky (J2000), focal scanned over 35 mm
// equivalents 12…60 mm. Writes <image>.solved.png with the matches ringed.
import { loadCatalog } from './catalog.mjs';
import { readImage, writeBMP } from './sim.mjs';
import { detect, solve } from './solver.mjs';
import { project, RAD } from './camera.mjs';
import { execFileSync } from 'node:child_process';

const file = process.argv[2];
let { g, W, H } = readImage(file);
// Bin 2×2 down to about 2000 px, as the app would (speed and signal).
while (Math.max(W, H) > 2600) {
  const w = W >> 1, h = H >> 1, b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = (g[2 * y * W + 2 * x] + g[2 * y * W + 2 * x + 1] + g[(2 * y + 1) * W + 2 * x] + g[(2 * y + 1) * W + 2 * x + 1] + 2) >> 2;
  g = b; W = w; H = h;
}
const cat = await loadCatalog(8);
const sky = Array.from({ length: cat.N }, (_, i) => ({ e: [cat.xyz[3 * i], cat.xyz[3 * i + 1], cat.xyz[3 * i + 2]], m: cat.v[i], i }));
const t0 = performance.now();
const dets = detect(g, W, H, { cell: Math.max(24, Math.round(Math.max(W, H) / 40)) });
const t1 = performance.now();
console.log(`${file}: ${W}×${H}, ${dets.length} detections in ${Math.round(t1 - t0)} ms`);
let best = null;
const focals = process.argv[3] ? process.argv[3].split(',').map(Number) : [12, 13.5, 15, 17, 19, 21, 23.5, 26, 29, 32.5, 36, 40, 45, 50, 56];
for (const mm of focals) {
  const f = mm / Math.hypot(36, 24) * Math.hypot(W, H);
  const r = solve(dets, sky, { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], f, fSigma: 0.035, tiltTol: 180, headTol: 180 }, { W, H, cx: W / 2, cy: H / 2 }, { allSky: true, Nh: 14, maxCat: 1200 });
  console.log(`  ${String(mm).padStart(4)} mm: ${r.ok ? 'SOLVED' : 'no'} matches ${r.n ?? '-'} odds ${r.logOdds?.toFixed(1) ?? '-'} rms ${r.rms?.toFixed(2) ?? '-'} hyps ${r.tried} (${Math.round(r.ms)} ms)`);
  if (r.ok && (!best || r.logOdds > best.logOdds)) best = { ...r, mm };
}
console.log(`total ${Math.round(performance.now() - t0)} ms`);
if (!best) process.exit(0);
const c = best.cam, F = [c.R[6], c.R[7], c.R[8]];
const ra = (Math.atan2(F[1], F[0]) / RAD + 360) % 360, dec = Math.asin(F[2]) / RAD;
const fovW = 2 * Math.atan(W / 2 / c.f) / RAD, fovH = 2 * Math.atan(H / 2 / c.f) / RAD;
console.log(`centre RA ${(ra / 15).toFixed(3)} h, Dec ${dec.toFixed(2)}°; field ${fovW.toFixed(1)}°×${fovH.toFixed(1)}°; scale ${(3600 / c.f / RAD).toFixed(0)}″/px; k1 ${c.k1?.toFixed(3)}; ${best.n} matches, rms ${best.rms.toFixed(2)} px`);
// Overlay: rings on matched/predicted bright stars, names of the brightest.
const img = Uint8Array.from(g, v => v >> 1), names = [];
for (let i = 0; i < cat.N && cat.v[i] <= 3.5; i++) {
  const p = project(c, sky[i].e);
  if (!p || p[0] < 0 || p[1] < 0 || p[0] >= W || p[1] >= H) continue;
  const r = 14 - 2 * cat.v[i];
  for (let a = 0; a < 128; a++) { const x = Math.round(p[0] + r * Math.cos(a / 20.4)), y = Math.round(p[1] + r * Math.sin(a / 20.4)); if (x >= 0 && y >= 0 && x < W && y < H) img[y * W + x] = 255; }
  if (cat.name[i] && names.length < 40) names.push(`${cat.name[i]} (V ${cat.v[i].toFixed(1)}) at ${p[0].toFixed(0)},${p[1].toFixed(0)}`);
}
console.log('bright stars in the field:\n  ' + names.join('\n  '));
writeBMP(file + '.solved.bmp', img, W, H);
execFileSync('sips', ['-s', 'format', 'png', file + '.solved.bmp', '--out', file + '.solved.png'], { stdio: 'ignore' });

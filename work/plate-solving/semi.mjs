// Real pixels, simulated metadata. node semi.mjs <photo> <focal35 of the
// truth solve> <hinted focal35> <lat> <lon> <bottom-edge altitude> [trials]
// 1. Solve the photo blind (J2000 sky) at the given focal: the truth.
// 2. Place it at (lat, lon) at the sidereal time that puts the bottom edge of
//    the picture at the given altitude, camera upright: the true alt/az camera.
// 3. Hint as a phone would write it: exact time and place, tilt off by σ 1°,
//    heading off by a swept error, focal from EXIF; solve with the hint for
//    several heading tolerances and score against the truth.
import { loadCatalog, toHorizon } from './catalog.mjs';
import { readImage } from './sim.mjs';
import { detect, solve } from './solver.mjs';
import { RAD, mul, transpose, expRot, rotAngle, unproject, norm, azimuthOf, worldUp } from './camera.mjs';
import { rng } from './sim.mjs';

const [file, truthMm, hintMm, latS, lonS, bottomS, trialsS] = process.argv.slice(2);
const lat = +latS, bottom = +bottomS, trials = +(trialsS || 8);
let { g, W, H } = readImage(file);
while (Math.max(W, H) > 2600) {
  const w = W >> 1, h = H >> 1, b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = (g[2 * y * W + 2 * x] + g[2 * y * W + 2 * x + 1] + g[(2 * y + 1) * W + 2 * x] + g[(2 * y + 1) * W + 2 * x + 1] + 2) >> 2;
  g = b; W = w; H = h;
}
const cam0 = { W, H, cx: W / 2, cy: H / 2 }, F35 = Math.hypot(36, 24), D = Math.hypot(W, H);
const cat = await loadCatalog(8);
const dets = detect(g, W, H, { cell: Math.max(24, Math.round(Math.max(W, H) / 40)) });
const eqSky = Array.from({ length: cat.N }, (_, i) => ({ e: [cat.xyz[3 * i], cat.xyz[3 * i + 1], cat.xyz[3 * i + 2]], m: cat.v[i], i }));
const truth = solve(dets, eqSky, { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], f: +truthMm / F35 * D, fSigma: 0.035, tiltTol: 180, headTol: 180 }, cam0, { allSky: true, Nh: 14, maxCat: 1200 });
if (!truth.ok) { console.log('no truth solve'); process.exit(1); }
const T = truth.cam;
console.log(`${file.split('/').pop()}: truth ${truth.n} matches, rms ${truth.rms.toFixed(2)} px, focal ${(T.f / D * F35).toFixed(1)} mm-equiv, k1 ${T.k1.toFixed(3)} k2 ${(T.k2 || 0).toFixed(3)}`);

// Equatorial (J2000) → horizon [E, N, U] at latitude lat, sidereal time L.
const horizonOf = L => {
  const sl = Math.sin(lat * RAD), cl = Math.cos(lat * RAD), sL = Math.sin(L * RAD), cL = Math.cos(L * RAD);
  return [-sL, cL, 0, -sl * cL, -sl * sL, cl, cl * cL, cl * sL, sl];
};
let best = null;
for (let L = 0; L < 360; L += 0.25) {
  const Hm = horizonOf(L), Rh = mul(T.R, transpose(Hm));
  const camH = { ...T, R: Rh };
  const altB = Math.asin(unproject(camH, W / 2, H - 1)[2]) / RAD, altT = Math.asin(unproject(camH, W / 2, 0)[2]) / RAD;
  const up = worldUp(Rh), roll = Math.atan2(-up[0], up[1]) / RAD;
  if (altT < altB) continue;
  const cost = Math.abs(altB - bottom) + Math.abs(roll) / 5;
  if (!best || cost < best.cost) best = { cost, L, Rh, altB, altT, roll };
}
const { L, Rh } = best, F = [Rh[6], Rh[7], Rh[8]];
console.log(`placed at lat ${lat}, LST ${(L / 15).toFixed(2)} h: line of sight az ${((azimuthOf(Rh) + 360) % 360).toFixed(1)}°, alt ${(Math.asin(F[2]) / RAD).toFixed(1)}°, roll ${best.roll.toFixed(1)}°; bottom edge alt ${best.altB.toFixed(1)}°, top ${best.altT.toFixed(1)}°`);

const sky = toHorizon(cat, lat, L, { maxMag: 99 });
const fHint = +hintMm / F35 * D, tolPx = 3;
console.log(`hint focal ${hintMm} mm (truth ${(T.f / D * F35).toFixed(1)}): ${((fHint / T.f - 1) * 100).toFixed(1)}%`);
const headErrs = process.env.TILT ? [0, 45, 180] : [0, 10, 20, 30, 45, 60, 90, 135, 180], headTols = process.env.TILT ? [180] : [30, 60, 90, 180];
console.log(`\nheading error →   ${headErrs.map(h => String(h).padStart(9)).join('')}`);
for (const headTol of headTols) {
  const cells = [], times = [];
  for (const he of headErrs) {
    let ok = 0, ms = [];
    for (let t = 0; t < trials; t++) {
      const r = rng(1000 * he + t + 7);
      const tilt = norm([r.g(), r.g(), 0]).map(v => v * RAD * (process.env.TILT ? +process.env.TILT : r.g())); // σ 1°, or TILT° exactly
      const sign = r.u() < .5 ? -1 : 1;
      const Rhint = mul(expRot(tilt), mul(Rh, expRot([0, 0, sign * he * RAD])));
      const res = solve(dets, sky, { R: Rhint, f: fHint, fSigma: 0.04, tiltTol: 4, headTol }, cam0);
      const err = res.R ? rotAngle(res.R, Rh) * RAD * T.f : Infinity;
      if (res.ok && err < tolPx) ok++;
      else if (res.ok) console.log(`  !! accepted but off by ${err.toFixed(1)} px (heading error ${he}, tol ${headTol}): n ${res.n}, nv ${res.nv}/${res.Nv}, rms ${res.rms.toFixed(2)}, f ${(res.f / T.f - 1).toFixed(3)}, k1 ${res.k1.toFixed(3)} k2 ${(res.cam.k2||0).toFixed(3)}, odds ${res.logOdds.toFixed(1)}, axis off ${(Math.acos(Math.min(1, res.R[6]*Rh[6]+res.R[7]*Rh[7]+res.R[8]*Rh[8]))/RAD).toFixed(3)}°`);
      ms.push(res.ms);
    }
    ms.sort((a, b) => a - b);
    cells.push(`${ok}/${trials}`.padStart(9));
    times.push(`${Math.round(ms[ms.length >> 1])}ms`.padStart(9));
  }
  console.log(`tol ±${String(headTol).padEnd(3)} solved   ${cells.join('')}`);
  console.log(`          median   ${times.join('')}`);
}

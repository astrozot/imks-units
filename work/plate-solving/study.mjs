// node study.mjs <lens> <sky> <hint> [trials] [seed0] → JSON lines of results.
import { loadCatalog, toHorizon } from './catalog.mjs';
import { attitude, mul, expRot, rotAngle, norm, RAD } from './camera.mjs';
import { render, rng } from './sim.mjs';
import { detect, solve } from './solver.mjs';

const W = 2016, H = 1512, DIAG = Math.hypot(W, H), F35 = Math.hypot(36, 24);
const LENSES = {
  ultra: { mm: 13, k1: 0.02, psf: 1.3, vignette: 0.45, dm: -1.5 },
  main: { mm: 26, k1: 0.01, psf: 1.2, vignette: 0.3, dm: 0 },
  tele: { mm: 77, k1: 0, psf: 1.5, vignette: 0.2, dm: 0.7 },
  scope: { mm: 300, k1: 1.0, psf: 2.0, vignette: 0.1, circle: 0.95, dm: 4.5 },
};
// Limiting magnitude of the main camera (5σ, matched filter), background, gradient.
const SKIES = {
  city: { mlim: 4.0, bg: 900, gradient: 1.5, lights: 25, clouds: false },
  suburb: { mlim: 5.5, bg: 400, gradient: 0.8, lights: 15, clouds: false },
  dark: { mlim: 7.0, bg: 200, gradient: 0.3, lights: 4, clouds: false },
  cloudy: { mlim: 5.5, bg: 400, gradient: 0.8, lights: 15, clouds: true },
};
// Heading σ (deg), headTol, tilt σ, focal σ (true error), fSigma (assumed).
const HINTS = {
  good: { sh: 5, headTol: 15 },
  poor: { sh: 15, headTol: 45 },
  nohead: { sh: 1e9, headTol: 180 },
  wrong: { sh: 0, headTol: 30, offset: 90 },
};

const [lensName, skyName, hintName, trialsArg, seedArg] = process.argv.slice(2);
const lens = LENSES[lensName], sky = SKIES[skyName], hk = HINTS[hintName];
const trials = Number(trialsArg || 10), seed0 = Number(seedArg || 1);
const cat = await loadCatalog(lens.dm + sky.mlim > 6.5 ? Math.min(10, lens.dm + sky.mlim + 1.5) : 6);

for (let t = 0; t < trials; t++) {
  const seed = seed0 * 1000 + t, r = rng(seed);
  const lat = -40 + 100 * r.u(), lst = 360 * r.u();
  const alt = lensName === 'scope' ? 20 + 65 * r.u() : 15 + 70 * r.u();
  const az = 360 * r.u(), roll = (r.u() < .3 ? 90 : 0) + 8 * r.g();
  const fTrue = lens.mm / F35 * DIAG;
  const camT = { W, H, cx: W / 2, cy: H / 2, f: fTrue, k1: lens.k1, k2: 0, R: attitude(az, alt, roll) };
  const mlim = sky.mlim + lens.dm;
  const skyStars = toHorizon(cat, lat, lst, { maxMag: mlim + 1.5 });
  const { img, truth } = render(skyStars, camT, { ...sky, mlim, psf: lens.psf, vignette: lens.vignette, circle: lens.circle, hot: 40, planet: r.u() < .3, jpeg: 80 }, seed);
  // The hint: gravity (±1°), compass (σ sh), EXIF focal (±2%).
  const fSigma = lensName === 'scope' ? 0.1 : 0.03;
  const fHint = fTrue * (1 + (lensName === 'scope' ? 0.07 : 0.02) * r.g());
  const tilt = norm([r.g(), r.g(), 0]).map(v => v * RAD * 1 * r.g());
  const head = hk.offset ?? Math.max(-170, Math.min(170, hk.sh * r.g()));
  // Heading error: rotation about the world's up (post-multiplying R by a world rotation).
  const Rh = expRot([0, 0, head * RAD]);
  const Rhint = mul(expRot(tilt), mul(camT.R, Rh));
  const t1 = performance.now();
  const dets = detect(img, W, H);
  const t2 = performance.now();
  // The solver builds its own sky from the hinted time and place (same here).
  const solverSky = toHorizon(cat, lat, lst, { maxMag: 99 });
  const res = solve(dets, solverSky, { R: Rhint, f: fHint, fSigma, tiltTol: 4, headTol: hk.headTol }, { W, H, cx: W / 2, cy: H / 2 });
  const err = res.R ? rotAngle(res.R, camT.R) : null, errPx = err === null ? null : err * RAD * fTrue;
  const inField = truth.filter(s => s.x >= 0 && s.y >= 0 && s.x < W && s.y < H && s.m <= mlim).length;
  console.log(JSON.stringify({
    lens: lensName, sky: skyName, hint: hintName, seed, alt: +alt.toFixed(1), stars: inField, dets: dets.length,
    hintErr: +rotAngle(Rhint, camT.R).toFixed(2), ok: res.ok, errPx: errPx === null ? null : +errPx.toFixed(2),
    fErr: res.f ? +(res.f / fTrue - 1).toFixed(4) : null, k1: res.k1 ?? null, rms: res.rms ? +res.rms.toFixed(2) : null, n: res.n, nv: res.nv, Nv: res.Nv,
    odds: res.logOdds ? +res.logOdds.toFixed(1) : null, tried: res.tried, Nc: res.Nc, why: res.why,
    detectMs: Math.round(t2 - t1), solveMs: Math.round(res.ms),
  }));
}

// node quadstudy.mjs <lens> <sky> [trials] [seed]: synthetic photos (as
// study.mjs) solved by js/platesolve.js's quad index with no metadata at all.
import { loadCatalog, toHorizon } from './catalog.mjs';
import { attitude, mul, rotAngle, RAD } from './camera.mjs';
import { render, rng } from './sim.mjs';
import fs from 'node:fs';
import { catalogStars, j2000Sky, detectStars, quadIndex, solveQuads, solveZoom } from '../../js/platesolve.js';
import { readStars } from '../../js/coelum.js';
import { CHART_STARS } from '../../js/stardata.js';

const W = 2016, H = 1512, DIAG = Math.hypot(W, H), F35 = Math.hypot(36, 24);
const LENSES = { ultra: { mm: 13, k1: 0.02, psf: 1.3, vignette: 0.45, dm: -1.5 }, main: { mm: 26, k1: 0.01, psf: 1.2, vignette: 0.3, dm: 0 }, tele: { mm: 77, k1: 0, psf: 1.5, vignette: 0.2, dm: 0.7 },
  // Zoom 5×, 6×, 8×, 10× (phone tele with digital crop, or a phone on binoculars).
  z5: { mm: 120, k1: 0, psf: 1.6, vignette: 0.2, dm: 1.2 }, z6: { mm: 150, k1: 0, psf: 1.7, vignette: 0.2, dm: 1.4 }, z8: { mm: 200, k1: 0, psf: 1.8, vignette: 0.2, dm: 1.6 }, z10: { mm: 260, k1: 0, psf: 2.0, vignette: 0.2, dm: 1.8 },
  // 20×: the 5× tele cropped 4× (no deeper, coarser pixels).
  z15: { mm: 390, k1: 0, psf: 2.5, vignette: 0.2, dm: 1.9 }, z20: { mm: 520, k1: 0, psf: 3.0, vignette: 0.2, dm: 2.0 } };
const SKIES = { city: { mlim: 4.0, bg: 900, gradient: 1.5, lights: 25 }, suburb: { mlim: 5.5, bg: 400, gradient: 0.8, lights: 15 }, dark: { mlim: 7.0, bg: 200, gradient: 0.3, lights: 4 }, cloudy: { mlim: 5.5, bg: 400, gradient: 0.8, lights: 15, clouds: true } };
const [lensName, skyName, trialsArg, seedArg] = process.argv.slice(2);
const lens = LENSES[lensName], sky = SKIES[skyName], trials = Number(trialsArg || 20), seed0 = Number(seedArg || 1);
const cat = await loadCatalog(Math.min(10, Math.max(6, lens.dm + sky.mlim + 1.5)));
// ZOOM=10 or 20: the deeper index levels, from data/stars-10.bin.
const zoom = Number(process.env.ZOOM || 5), buf = zoom > 5 ? fs.readFileSync(new URL('../../data/stars-10.bin', import.meta.url)) : null;
const file = buf && readStars(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const stars = catalogStars({ chart: CHART_STARS, file, limit: { 5: 6.5, 10: 8, 20: 9.5 }[zoom] }), j2000 = j2000Sky(stars), index = process.env.STAGED ? null : quadIndex(stars, { zoom });
for (let t = 0; t < trials; t++) {
  const seed = seed0 * 1000 + t, r = rng(seed);
  const lat = -40 + 100 * r.u(), lst = 360 * r.u(), alt = 15 + 70 * r.u(), az = 360 * r.u(), roll = (r.u() < .3 ? 90 : 0) + 8 * r.g();
  const f = lens.mm / F35 * DIAG, cam = { W, H, cx: W / 2, cy: H / 2, f, k1: lens.k1, k2: 0, R: attitude(az, alt, roll) };
  const mlim = sky.mlim + lens.dm, { img, truth } = render(toHorizon(cat, lat, lst, { maxMag: mlim + 1.5 }), cam, { ...sky, mlim, psf: lens.psf, vignette: lens.vignette, hot: 40, planet: r.u() < .3, jpeg: 80 }, seed);
  // J2000 → horizon, as catalog.mjs's toHorizon (without refraction).
  const sl = Math.sin(lat * RAD), cl = Math.cos(lat * RAD), sL = Math.sin(lst * RAD), cL = Math.cos(lst * RAD);
  const M = [-sL, cL, 0, -sl * cL, -sl * sL, cl, cl * cL, cl * sL, sl], Req = mul(cam.R, M);
  // STAGED=1: solveZoom, a level at a time (as Coelum).
  const t0 = performance.now(), dets = detectStars(img, W, H), res = process.env.STAGED ? solveZoom(dets, { W, H }, { chart: CHART_STARS, file, zoom }) : solveQuads(dets, index, j2000, { W, H });
  const errPx = res.cam ? rotAngle(res.cam.R, Req) * RAD * f : null;
  console.log(JSON.stringify({ zoom, lens: lensName, sky: skyName, seed, alt: +alt.toFixed(1), stars: truth.filter(s => s.x >= 0 && s.y >= 0 && s.x < W && s.y < H && s.m <= mlim).length, dets: dets.length, ok: res.ok, errPx: errPx === null ? null : +errPx.toFixed(2), focal: res.ok ? +res.focal35.toFixed(2) : null, n: res.n, odds: res.logOdds ? +res.logOdds.toFixed(1) : null, tried: res.tried, ms: Math.round(process.env.STAGED ? performance.now() - t0 : res.ms), level: res.zoom, why: res.why }));
}

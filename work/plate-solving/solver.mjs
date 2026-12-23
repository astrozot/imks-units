// Hinted plate solver: detect stars in an 8-bit grey picture, then find the
// camera (rotation, focal, radial distortion) that maps catalog stars onto
// them, searching only attitudes allowed by the hint (gravity tilt ± tiltTol,
// compass heading ± headTol, focal ± fSigma). Pure JS, no DOM.
import { RAD, dot, cross, norm, apply, applyT, mul, transpose, expRot, azimuthOf, worldUp, project } from './camera.mjs';

// ---------------------------------------------------------------- detection
const RING = [[4, 0], [3, 3], [0, 4], [-3, 3], [-4, 0], [-3, -3], [0, -4], [3, -3]];
export function detect(g, W, H, { cell = 64, k = 5, sigma = 1.2, max = 400, gamma = 2.2 } = {}) {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = 1000 * (i / 255) ** gamma;
  const lin = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lin[i] = lut[g[i]];
  const bg = meshMap(lin, W, H, cell, 'median');
  const r = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) r[i] = lin[i] - bg[i];
  const s = blur(r, W, H, sigma);
  const noise = meshMap(s, W, H, cell, 'mad');
  // Floor: one 8-bit step at the local background (crushed blacks have no
  // measurable scatter, so the MAD alone would call every ripple a star).
  for (let i = 0; i < W * H; i++) {
    const dn = Math.min(254, Math.max(0, Math.ceil(255 * (Math.max(bg[i], 0) / 1000) ** (1 / gamma))));
    noise[i] = Math.max(noise[i], 0.5 * (lut[dn + 1] - lut[dn]));
  }
  const out = [], R = 4;
  for (let y = R; y < H - R; y++) for (let x = R; x < W - R; x++) {
    const i = y * W + x, v = s[i];
    if (!(v > k * noise[i]) || !(noise[i] > 0)) continue;
    if (!(v > s[i - 1] && v >= s[i + 1] && v > s[i - W] && v >= s[i + W] && v > s[i - W - 1] && v >= s[i + W + 1] && v > s[i - W + 1] && v >= s[i + W - 1])) continue;
    // Hot pixel: the raw peak far above its neighbours.
    const n4 = (r[i - 1] + r[i + 1] + r[i - W] + r[i + W]) / 4;
    if (r[i] > 3.5 * Math.max(n4, 1e-6) && n4 < 0.3 * r[i]) continue;
    // Edges (skyline, roofs, cloud borders): a star is alike all round; a
    // ridge is high along it and low across.
    let rmin = Infinity, rmax = -Infinity;
    for (const [dx, dy] of RING) { const q = s[i + dy * W + dx]; if (q < rmin) rmin = q; if (q > rmax) rmax = q; }
    if (rmax - rmin > 0.35 * (v - rmin)) continue;
    let sw = 0, sx = 0, sy = 0, f = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const w = r[i + dy * W + dx];
      if (dx * dx + dy * dy <= 9) f += w;
      if (w > 0 && dx * dx + dy * dy <= 6) { sw += w; sx += w * dx; sy += w * dy; }
    }
    if (!(sw > 0)) continue;
    out.push({ x: x + .5 + sx / sw, y: y + .5 + sy / sw, flux: f, snr: v / noise[i], sat: g[i] >= 250 });
  }
  // Merge maxima closer than 3 px (keep the brighter), brightest first.
  out.sort((a, b) => b.flux - a.flux);
  const kept = [];
  for (const d of out) {
    if (kept.some(q => (q.x - d.x) ** 2 + (q.y - d.y) ** 2 < 9)) continue;
    kept.push(d);
    if (kept.length >= max) break;
  }
  return kept;
}
function blur(a, W, H, s) {
  const r = Math.ceil(3 * s), k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { k.push(Math.exp(-i * i / (2 * s * s))); sum += k[k.length - 1]; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const t = new Float32Array(W * H), o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let j = -r; j <= r; j++) v += k[j + r] * a[y * W + Math.min(W - 1, Math.max(0, x + j))];
    t[y * W + x] = v;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let j = -r; j <= r; j++) v += k[j + r] * t[Math.min(H - 1, Math.max(0, y + j)) * W + x];
    o[y * W + x] = v;
  }
  return o;
}
// Per-cell median (or MAD σ), 3×3 median-filtered, bilinear to full size.
function meshMap(a, W, H, cell, kind) {
  const nx = Math.ceil(W / cell), ny = Math.ceil(H / cell), m = new Float32Array(nx * ny), buf = [];
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    buf.length = 0;
    for (let y = cy * cell; y < Math.min(H, (cy + 1) * cell); y += 2) for (let x = cx * cell; x < Math.min(W, (cx + 1) * cell); x += 2) buf.push(a[y * W + x]);
    buf.sort((p, q) => p - q);
    const med = buf[buf.length >> 1];
    if (kind === 'median') m[cy * nx + cx] = med;
    else { const d = buf.map(v => Math.abs(v - med)).sort((p, q) => p - q); m[cy * nx + cx] = 1.4826 * d[d.length >> 1]; }
  }
  const f = new Float32Array(nx * ny);
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    const v = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = cx + i, Y = cy + j; if (X >= 0 && Y >= 0 && X < nx && Y < ny) v.push(m[Y * nx + X]); }
    v.sort((p, q) => p - q); f[cy * nx + cx] = v[v.length >> 1];
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const gy = Math.min(ny - 1, Math.max(0, (y + .5) / cell - .5)), y0 = Math.floor(gy), y1 = Math.min(ny - 1, y0 + 1), ty = gy - y0;
    for (let x = 0; x < W; x++) {
      const gx = Math.min(nx - 1, Math.max(0, (x + .5) / cell - .5)), x0 = Math.floor(gx), x1 = Math.min(nx - 1, x0 + 1), tx = gx - x0;
      out[y * W + x] = (f[y0 * nx + x0] * (1 - tx) + f[y0 * nx + x1] * tx) * (1 - ty) + (f[y1 * nx + x0] * (1 - tx) + f[y1 * nx + x1] * tx) * ty;
    }
  }
  return out;
}

// ---------------------------------------------------------------- matching
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
// Rotation (world → camera) taking world a, b onto camera u, v (triad on
// the bisector, so both pairs weigh alike).
function triad(u, v, a, b) {
  const m1 = norm([u[0] + v[0], u[1] + v[1], u[2] + v[2]]), n1 = norm(cross(u, v)), p1 = cross(m1, n1);
  const m2 = norm([a[0] + b[0], a[1] + b[1], a[2] + b[2]]), n2 = norm(cross(a, b)), p2 = cross(m2, n2);
  const R = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R[3 * r + c] = m1[r] * m2[c] + n1[r] * n2[c] + p1[r] * p2[c];
  return R;
}
const wrap = d => ((d + 540) % 360) - 180;

// sky: horizon-frame stars, brightest (apparent) first; hint: { R, f, fSigma,
// tiltTol, headTol }; cam: { W, H, cx, cy }.
export function solve(dets, sky, hint, cam, o = {}) {
  const t0 = performance.now();
  const { W, H, cx, cy } = cam;
  // Below the horizon by the hint (gravity is good to a degree or two):
  // ground lights, windows, cars. Terra's DEM skyline could raise this line.
  const horizon = Math.sin(-(hint.tiltTol + 1) * RAD), above = o.allSky ? -2 : 0.005;
  if (!o.allSky) dets = dets.filter(d => applyT(hint.R, norm([(cx - d.x) / hint.f, (cy - d.y) / hint.f, 1]))[2] > horizon);
  const Nh = Math.min(o.Nh || 12, dets.length);
  if (Nh < 4) return { ok: false, why: 'too few detections', ms: performance.now() - t0 };
  const fMax = hint.f * (1 + 3 * hint.fSigma + .01), fMin = hint.f * (1 - 3 * hint.fSigma - .01);
  const halfDiag = Math.atan(Math.hypot(W, H) / 2 / fMin);
  const F0 = [hint.R[6], hint.R[7], hint.R[8]], alt0 = Math.asin(F0[2]);
  const reach = Math.min(Math.PI, halfDiag + hint.tiltTol * RAD + hint.headTol * RAD * Math.cos(alt0));
  const capArea = 2 * Math.PI * (1 - Math.cos(reach)), imgArea = 4 * Math.atan(W / 2 / hint.f) * Math.atan(H / 2 / hint.f);
  const Nc = Math.round(Math.min(o.maxCat || 1500, Math.max(30, (o.K || 3) * Nh * capArea / imgArea)));
  const cand = [];
  for (const s of sky) { if (s.e[2] > above && angle(s.e, F0) <= reach) { cand.push(s); if (cand.length >= Nc) break; } }
  // Catalog pairs by separation.
  const maxSep = 2 * halfDiag, minSep = o.minSep ?? 0.15 * Math.atan(Math.min(W, H) / 2 / hint.f);
  const pairs = [];
  for (let a = 0; a < cand.length; a++) for (let b = a + 1; b < cand.length; b++) {
    const s = angle(cand[a].e, cand[b].e);
    if (s <= maxSep && s >= minSep * 0.8) pairs.push([s, a, b]);
  }
  pairs.sort((p, q) => p[0] - q[0]);
  const seps = Float64Array.from(pairs, p => p[0]);
  const lower = v => { let lo = 0, hi = seps.length; while (lo < hi) { const m = (lo + hi) >> 1; if (seps[m] < v) lo = m + 1; else hi = m; } return lo; };
  // Spatial hash of the candidates for quick scoring.
  const tolPx = o.tolPx || Math.max(6, 0.006 * Math.max(W, H)), tolAng = tolPx / hint.f, cs = 2 * tolAng, hash = new Map();
  const key = (x, y, z) => `${Math.floor(x / cs)},${Math.floor(y / cs)},${Math.floor(z / cs)}`;
  cand.forEach((s, i) => { const k = key(...s.e); if (!hash.has(k)) hash.set(k, []); hash.get(k).push(i); });
  const nearest = e => {
    const X = Math.floor(e[0] / cs), Y = Math.floor(e[1] / cs), Z = Math.floor(e[2] / cs);
    let best = -1, bd = tolAng;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const l = hash.get(`${X + i},${Y + j},${Z + k}`);
      if (l) for (const n of l) { const d = angle(cand[n].e, e); if (d < bd) { bd = d; best = n; } }
    }
    return best;
  };
  const ray = (d, f) => norm([(cx - d.x) / f, (cy - d.y) / f, 1]);
  const up0 = worldUp(hint.R), az0 = azimuthOf(hint.R);
  let tried = 0, best = null;
  const top = dets.slice(0, Nh);
  const detPairs = [];
  for (let i = 0; i < Nh; i++) for (let j = i + 1; j < Nh; j++) detPairs.push([i, j]);
  for (const [i, j] of detPairs) {
    const u = ray(top[i], hint.f), v = ray(top[j], hint.f), d = angle(u, v);
    if (d < minSep) continue;
    const tol = d * (3 * hint.fSigma + .01) + 2 * tolAng;
    for (let p = lower(d - tol); p < pairs.length && seps[p] <= d + tol; p++) {
      const [s, a, b] = pairs[p], f = hint.f * d / s;
      if (f < fMin || f > fMax) continue;
      const ui = ray(top[i], f), vj = ray(top[j], f);
      for (const [A, B] of [[a, b], [b, a]]) {
        tried++;
        const R = triad(ui, vj, cand[A].e, cand[B].e);
        if (angle(worldUp(R), up0) > hint.tiltTol * RAD) continue;
        if (Math.abs(wrap(azimuthOf(R) - az0)) > hint.headTol && hint.headTol < 180) continue;
        let score = 2, used = new Set([A, B]);
        for (let k = 0; k < Nh; k++) {
          if (k === i || k === j) continue;
          const n = nearest(applyT(R, ray(top[k], f)));
          if (n >= 0 && !used.has(n)) { used.add(n); score++; }
        }
        if (!best || score > best.score) best = { score, R, f };
      }
    }
    if (best && best.score >= Math.max(7, Math.ceil(.7 * Nh))) break;
  }
  if (!best || best.score < 4) return { ok: false, why: 'no hypothesis', tried, ms: performance.now() - t0, Nc: cand.length };
  // Refinement against deeper stars and more detections.
  const ref = refine(dets, sky, { ...cam, R: best.R, f: best.f, k1: 0, k2: 0 }, { ...o, above });
  const ms = performance.now() - t0;
  const logOdds = ref.logP === undefined ? 0 : -ref.logP - Math.log10(Math.max(1, tried));
  // Fewer stars ask for stronger odds.
  const need = (o.minOdds ?? 6) + 2 * Math.max(0, 6 - ref.n);
  // A fit this loose is a bent one, not a solution (stars are 1–2 px blobs).
  return { ok: ref.n >= 4 && logOdds >= need && ref.rms <= (o.maxRms ?? 4), ...ref, logOdds, tried, hyp: best.score, Nc: cand.length, ms };
}

function refine(dets, sky, cam0, o) {
  const { W, H } = cam0, D = dets.slice(0, Math.min(dets.length, o.Nd || 150));
  const inImage = c => { const out = []; for (const s of sky) { if (s.e[2] < (o.above ?? 0.005)) continue; const p = project(c, s.e); if (p && p[0] >= 0 && p[1] >= 0 && p[0] < W && p[1] < H) { out.push({ s, p }); if (out.length >= 2.5 * D.length + 20) break; } } return out; };
  const pass = start => {
    let cam = start, radius = o.tolPx || Math.max(6, 0.006 * Math.max(W, H)), matches = [], rms = 0;
    for (let round = 0; round < 6; round++) {
      const stars = inImage(cam);
      matches = mutual(D, stars, radius);
      if (matches.length < 4) break;
      const wide = Math.atan(Math.max(W, H) / 2 / cam.f) > 15 * RAD;
      // Distortion only once the rotation and focal have settled the matches:
      // freed early, on partly wrong matches, it bends into a false minimum.
      const fitK = round >= 2 && matches.length >= (wide ? 10 : 20);
      cam = fit(cam, matches.map(([d, st]) => [d, st.s.e]), fitK);
      const res = matches.map(([d, st]) => { const p = project(cam, st.s.e); return Math.hypot(p[0] - d.x, p[1] - d.y); });
      rms = Math.sqrt(res.reduce((a, b) => a + b * b, 0) / res.length);
      radius = Math.max(2, Math.min(radius, 3 * rms + 1));
    }
    return { cam, matches, rms };
  };
  // A start that is off (a hypothesis at the edge of the hint's tolerance)
  // can leave the distortion absorbing a pointing error: restart from the
  // improved pose with the distortion reset, and keep the better fit.
  let best = pass(cam0);
  if (best.rms > (o.restartRms ?? 2.5)) {
    const again = pass({ ...best.cam, k1: cam0.k1 || 0, k2: cam0.k2 || 0 });
    if (again.matches.length >= 4 && again.rms < best.rms) best = again;
  }
  const { cam, matches, rms } = best;
  // Verification: of the brightest Nv detections, how many match, against
  // what chance alone would give (binomial tail, catalog density).
  const Nv = Math.min(D.length, 40), stars = inImage(cam), rv = Math.max(2, 3 * rms);
  const m = mutual(D.slice(0, Nv), stars, rv).length, p = Math.min(.5, stars.length * Math.PI * rv * rv / (W * H));
  return { cam, R: cam.R, f: cam.f, k1: cam.k1, rms, n: matches.length, nv: m, Nv, logP: log10BinomTail(Nv, m, p) };
}
function mutual(D, stars, r) {
  const out = [], r2 = r * r;
  const bestStar = D.map(d => { let b = -1, bd = r2; stars.forEach((st, k) => { const q = (st.p[0] - d.x) ** 2 + (st.p[1] - d.y) ** 2; if (q < bd) { bd = q; b = k; } }); return b; });
  stars.forEach((st, k) => {
    let b = -1, bd = r2;
    D.forEach((d, i) => { const q = (st.p[0] - d.x) ** 2 + (st.p[1] - d.y) ** 2; if (q < bd) { bd = q; b = i; } });
    if (b >= 0 && bestStar[b] === k) out.push([D[b], st]);
  });
  return out;
}
// Gauss–Newton on [rotation (3), ln f, k1, k2], numeric Jacobian.
function fit(cam, pairs, fitK) {
  const np = fitK ? 6 : 4;
  const at = q => ({ ...cam, R: mul(expRot([q[0], q[1], q[2]]), cam.R), f: cam.f * Math.exp(q[3]), k1: fitK ? q[4] : cam.k1, k2: fitK ? q[5] : cam.k2 });
  const resid = q => { const c = at(q), r = []; for (const [d, e] of pairs) { const p = project(c, e); r.push(p ? p[0] - d.x : 1e3, p ? p[1] - d.y : 1e3); } return r; };
  let q = [0, 0, 0, 0, cam.k1 || 0, cam.k2 || 0].slice(0, np);
  for (let it = 0; it < 8; it++) {
    const r0 = resid(q), J = [];
    for (let k = 0; k < np; k++) { const h = k < 4 ? 1e-6 : 1e-5, q2 = q.slice(); q2[k] += h; const r1 = resid(q2); J.push(r1.map((v, i) => (v - r0[i]) / h)); }
    const A = Array.from({ length: np }, (_, a) => Array.from({ length: np }, (_, b) => J[a].reduce((s, v, i) => s + v * J[b][i], 0) + (a === b ? 1e-9 : 0)));
    const g = J.map(c => -c.reduce((s, v, i) => s + v * r0[i], 0));
    const dq = solveLin(A, g);
    if (!dq) break;
    q = q.map((v, k) => v + dq[k]);
    if (Math.hypot(...dq.slice(0, 4)) < 1e-9) break;
  }
  return at(q);
}
function solveLin(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-15) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
// log10 P(X ≥ m), X ~ Binomial(n, p).
function log10BinomTail(n, m, p) {
  let lg = [0]; for (let i = 1; i <= n; i++) lg[i] = lg[i - 1] + Math.log(i);
  let s = 0;
  for (let k = m; k <= n; k++) s += Math.exp(lg[n] - lg[k] - lg[n - k] + k * Math.log(p) + (n - k) * Math.log1p(-p));
  return Math.log10(Math.max(s, 1e-300));
}

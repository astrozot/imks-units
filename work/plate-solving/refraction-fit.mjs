// The refraction in a real photo, fitted from its stars' positions
// (refraction-photos.json; tests/platesolve-refraction.mjs): the app's
// camera (platesolve.js, project) with its rotation, focal length, k1, k2
// and centre free, and the strength of the refraction none, predicted
// (atmosphereScale, standard air at the place's height) or free.
import { project, atmosphereScale } from '../../js/platesolve.js';
import { skyFrame, horizonToJ2000 } from '../../js/coelum.js';

const RAD = Math.PI / 180;
const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
const transpose = M => [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]];
const turn = ([x, y, z], R) => {
  const a = Math.hypot(x, y, z);
  if (a < 1e-15) return R;
  x /= a; y /= a; z /= a;
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return mul([t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c], R);
};
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
function solve(A, b) {
  const n = b.length; A = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let m = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[m][i])) m = j;
    [A[i], A[m]] = [A[m], A[i]];
    for (let j = 0; j < n; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let k = i; k <= n; k++) A[j][k] -= f * A[i][k]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}

// photo: { time (s), place, camera, stars: [[x, y, ra, dec]…] }; scale: 0,
// null (predicted) or 'free'. → { scale, sigma, residuals (px), altitude }
export function fitRefraction(photo, scale = null) {
  const M = transpose(horizonToJ2000(skyFrame(photo.time, photo.place))), R0 = mul(photo.camera.R, transpose(M)), free = scale === 'free';
  const stars = photo.stars.map(([x, y, ra, dec]) => ({ x, y, e: [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)] }));
  const p = [0, 0, 0, 0, 0, 0, 0, 0, scale === 0 ? 0 : atmosphereScale(photo.place[2])], free9 = free ? 9 : 8;
  const camera = q => ({ ...photo.camera, R: turn(q.slice(0, 3), R0), f: photo.camera.f * (1 + q[3]), k1: photo.camera.k1 + q[4], k2: photo.camera.k2 + q[5], cx: photo.camera.cx + 100 * q[6], cy: photo.camera.cy + 100 * q[7], atm: { M, scale: q[8] } });
  const off = q => { const c = camera(q); return stars.flatMap(s => { const at = project(c, s.e); return at ? [at[0] - s.x, at[1] - s.y] : [20, 20]; }); };
  let v = off(p), sigma = null;
  for (let step = 0; step < 20; step++) {
    const J = Array.from({ length: free9 }, (_, k) => { const q = [...p]; q[k] += 1e-5; return off(q).map((x, i) => (x - v[i]) / 1e-5); });
    const s = 1.48 * median(v.map(Math.abs)), w = v.map((_, i) => { const r = Math.hypot(v[i & ~1], v[i | 1]) / (2.5 * s); return 1 / (1 + r * r); });
    const A = J.map(a => J.map(b => a.reduce((t, x, i) => t + w[i] * x * b[i], 0))), d = solve(A, J.map(a => -a.reduce((t, x, i) => t + w[i] * x * v[i], 0)));
    d.forEach((x, k) => { p[k] += x; }); v = off(p);
    if (free) sigma = Math.sqrt(solve(A, J.map((_, k) => +(k === 8)))[8]) * s * 1.3;
    if (Math.max(...d.map(Math.abs)) < 1e-9) break;
  }
  const altitude = stars.map(s => Math.asin(M[6] * s.e[0] + M[7] * s.e[1] + M[8] * s.e[2]) / RAD);
  return { scale: p[8], sigma, residuals: stars.map((_, i) => Math.hypot(v[2 * i], v[2 * i + 1])), altitude };
}
export const rms = a => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);

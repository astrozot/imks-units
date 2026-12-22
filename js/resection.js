// Where a photo was taken, and how the camera pointed, from landmarks marked
// on it: the surveyor's resection (Snellius–Pothenot) extended to a camera.
// Each landmark is a point of the picture matched to a known point of the
// terrain (a summit, or where a ray of the drawn panorama meets the
// ground). Least squares (Levenberg–Marquardt) for the camera's rotation,
// its position on the ground (east, north; the eye follows the terrain),
// and optionally the focal length and the eye's height above the ground.
// Pure functions (no DOM), so Node can test them.
//
// Units as js/twopoint.js: a picture point u is its offset from the
// picture's centre (x right, y down) in units of the picture's long side; a
// focal length k is in the same unit; a camera is a world-to-camera
// rotation (rows: left, up, forward in [east, north, up]).
import { EARTH, RAD, destination } from './terrainmodel.js';
import { terrainFeaturePosition } from './terrainfeatures.js';

// Earth's curvature less refraction, as the panorama's profile (terrainmodel.js).
export const CURVATURE = .87;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
const apply = (M, v) => [0, 1, 2].map(r => M[3 * r] * v[0] + M[3 * r + 1] * v[1] + M[3 * r + 2] * v[2]);
const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
// The rotation by the vector ω (axis × angle, radians).
function turn([x, y, z]) {
  const t = Math.hypot(x, y, z);
  if (t < 1e-15) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const a = x / t, b = y / t, c = z / t, s = Math.sin(t), q = Math.cos(t), C = 1 - q;
  return [q + a * a * C, a * b * C - c * s, a * c * C + b * s, a * b * C + c * s, q + b * b * C, b * c * C - a * s, a * c * C - b * s, b * c * C + a * s, q + c * c * C];
}

// The direction (unit, [east, north, up]) from an eye at `place` ([lat,
// lon]), `eye` metres above the sea, to a target [lat, lon, elevation].
export function landmarkDirection(place, eye, target, curvature = CURVATURE) {
  const { az, distance } = terrainFeaturePosition(place, target[0], target[1]);
  const alt = Math.atan2(target[2] - eye - distance * distance * curvature / (2 * EARTH), distance), a = az * RAD;
  return [Math.sin(a) * Math.cos(alt), Math.cos(a) * Math.cos(alt), Math.sin(alt)];
}
// A picture point's ray in the camera's frame (twopoint.js's cameraRay).
export const pictureRay = (u, k) => unit([-u[0] / k, -u[1] / k, 1]);
// Where a world direction falls on the picture, or null behind the camera.
export function picturePoint(rotation, k, w) {
  const v = apply(rotation, w);
  return v[2] > 1e-6 ? [-k * v[0] / v[2], -k * v[1] / v[2]] : null;
}
// [lat, lon] moved `east` and `north` metres.
const moved = (place, east, north) => {
  const d = Math.hypot(east, north);
  return d ? destination(place[0], place[1], Math.atan2(east, north) / RAD, d) : place;
};

// The fewest landmarks for a fit: two for the rotation (and focal length);
// with the position, one more condition than unknowns, so a misplaced
// landmark shows in the residuals.
export function minimumLandmarks({ position = true, focal = false, height = false } = {}) {
  const unknowns = 3 + (position ? 2 : 0) + (focal ? 1 : 0) + (height ? 1 : 0);
  return position ? Math.ceil((unknowns + 1) / 2) : 2;
}

// Small dense linear algebra (n ≤ 7).
function solveLinear(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (!(Math.abs(M[p][c]) > 1e-300)) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}
const normal = J => {
  const p = J[0].length, N = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const row of J) for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) N[i][j] += row[i] * row[j];
  return N;
};

// The fit. landmarks: [{ u: [x, y], target: [lat, lon, elevation] }].
// start: { place: [lat, lon], rotation, focal } (the view the landmarks
// were placed on). Options:
//   position: solve the position (else only the rotation: an exact place);
//   focal: solve the focal length too; height: solve the eye's height above
//   the ground (a tower, a plane);
//   eyeAt(lat, lon): the eye's elevation there (the ground + 2 m), or null
//   where unknown (the last one is kept); default: start.eye throughout;
//   sigma: the assumed precision of a placed landmark (degrees), for the
//   position's uncertainty; maxMove: metres from the start beyond which the
//   fit is refused (another solution, far away).
// Returns { ok: true, place, eye, rotation, focal, rms, residuals (degrees,
// per landmark), worst (its index), uncertainty (metres, 1σ along the
// position's least certain direction; null without the position), moved
// (metres), iterations } or { ok: false, reason }.
export function resect(landmarks, start, { position = true, focal = false, height = false, eyeAt = null, sigma = .05, maxMove = 30000, curvature = CURVATURE, iterations = 80 } = {}) {
  const n = landmarks.length;
  if (n < minimumLandmarks({ position, focal, height })) return { ok: false, reason: 'few' };
  if (!(start.focal > 0) || !Array.isArray(start.rotation)) return { ok: false, reason: 'start' };
  const eyeOf = place => { const e = eyeAt?.(place[0], place[1]); return Number.isFinite(e) ? e : null; };
  const startEye = eyeOf(start.place) ?? start.eye;
  if (!Number.isFinite(startEye)) return { ok: false, reason: 'start' };
  // State: the camera, place, focal length, the eye's height over the
  // terrain's eye, and the last known eye (where eyeAt has no data).
  const initial = { rotation: start.rotation, place: start.place, k: start.focal, dz: 0, eye: startEye };
  const eye = s => (eyeOf(s.place) ?? s.eye) + s.dz;
  const residuals = s => {
    const r = [], e = eye(s);
    for (const { u, target } of landmarks) {
      const v = apply(s.rotation, landmarkDirection(s.place, e, target, curvature)), m = pictureRay(u, s.k);
      // The difference of the unit rays across the line of sight: the angle
      // for small errors, bounded (and smooth) for large ones.
      r.push(v[0] - m[0], v[1] - m[1]);
    }
    return r;
  };
  // A step δ: [rotation ω (3), east, north, log focal, height] as chosen.
  const stage = (layout, state) => {
    const p = layout.length, at = name => layout.indexOf(name);
    const step = (s, d) => {
      const next = { ...s, rotation: mul(turn([d[0], d[1], d[2]]), s.rotation) };
      if (at('east') >= 0) { next.place = moved(s.place, d[at('east')], d[at('north')]); next.eye = eyeOf(next.place) ?? s.eye; }
      if (at('focal') >= 0) next.k = s.k * Math.exp(d[at('focal')]);
      if (at('height') >= 0) next.dz = s.dz + d[at('height')];
      return next;
    };
    const H = layout.map(name => ({ rx: 1e-6, ry: 1e-6, rz: 1e-6, east: .5, north: .5, focal: 1e-6, height: .5 })[name]);
    const jacobian = s => {
      const cols = layout.map((_, j) => {
        const d = new Array(p).fill(0); d[j] = H[j];
        const a = residuals(step(s, d)); d[j] = -H[j];
        const b = residuals(step(s, d));
        return a.map((x, i) => (x - b[i]) / (2 * H[j]));
      });
      return cols[0].map((_, i) => cols.map(c => c[i]));
    };
    let s = state, r = residuals(s), cost = dot2(r), lambda = 1e-3, count = 0;
    for (; count < iterations; count++) {
      const J = jacobian(s), N = normal(J), g = layout.map((_, j) => J.reduce((sum, row, i) => sum + row[j] * r[i], 0));
      let accepted = false, small = false;
      for (let tries = 0; tries < 12 && !accepted; tries++) {
        const A = N.map((row, i) => row.map((x, j) => i === j ? x * (1 + lambda) + 1e-18 : x));
        let d = solveLinear(A, g.map(x => -x));
        if (!d) { lambda *= 10; continue; }
        // At most 3 km per step: the linearisation holds far less.
        const e = at('east'), length = e >= 0 ? Math.hypot(d[e], d[e + 1]) : 0;
        if (length > 3000) d = d.map(x => x * 3000 / length);
        const next = step(s, d), rn = residuals(next), cn = dot2(rn);
        if (cn < cost) {
          small = cost - cn < 1e-14 * Math.max(1, cost) || Math.hypot(...d.slice(0, 3)) < 1e-9 && length < 1e-3;
          s = next; r = rn; cost = cn; lambda = Math.max(lambda / 3, 1e-9); accepted = true;
        } else lambda *= 4;
      }
      if (!accepted || small) break;
    }
    return { state: s, cost, count, J: jacobian(s) };
  };
  const dot2 = r => r.reduce((a, x) => a + x * x, 0);
  const rotation = focal ? ['rx', 'ry', 'rz', 'focal'] : ['rx', 'ry', 'rz'];
  // First the rotation where the landmarks were placed, then everything.
  let fit = stage(rotation, initial), count = fit.count;
  const layout = [...rotation, ...(position ? ['east', 'north'] : []), ...(height ? ['height'] : [])];
  if (layout.length > rotation.length) { fit = stage(layout, fit.state); count += fit.count; }
  const s = fit.state, moveDistance = terrainFeaturePosition(start.place, s.place[0], s.place[1]).distance;
  if (position && moveDistance > maxMove) return { ok: false, reason: 'far' };
  const e = eye(s), angles = landmarks.map(({ u, target }) => {
    const v = apply(s.rotation, landmarkDirection(s.place, e, target, curvature));
    return Math.acos(Math.max(-1, Math.min(1, dot(v, pictureRay(u, s.k))))) / RAD;
  });
  if (angles.some(a => !Number.isFinite(a) || a > 60)) return { ok: false, reason: 'diverged' };
  // The position's uncertainty: covariance σ²(JᵀJ)⁻¹, σ the larger of the
  // scatter left and the assumed precision.
  let uncertainty = null;
  if (position) {
    const dof = 2 * n - layout.length, scatter = dof > 0 ? Math.sqrt(fit.cost / dof) : 0, s2 = Math.max(scatter, sigma * RAD) ** 2;
    const N = normal(fit.J), ie = layout.indexOf('east'), col = j => solveLinear(N, layout.map((_, i) => i === j ? 1 : 0));
    const ce = col(ie), cn = col(ie + 1);
    if (ce && cn) {
      const a = ce[ie] * s2, b = ce[ie + 1] * s2, c = cn[ie + 1] * s2;
      uncertainty = Math.sqrt((a + c) / 2 + Math.hypot((a - c) / 2, b));
    }
  }
  const rms = Math.sqrt(angles.reduce((x, a) => x + a * a, 0) / n);
  return { ok: true, place: s.place, eye: e, rotation: s.rotation, focal: s.k, rms, residuals: angles, worst: angles.indexOf(Math.max(...angles)), uncertainty, moved: moveDistance, iterations: count };
}

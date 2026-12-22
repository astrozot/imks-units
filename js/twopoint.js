// The camera's field of view and heading from two landmarks: the user drags
// two points of the drawn panorama (peaks) onto the same points in the
// camera image. The angle between the landmarks is known from the terrain;
// the angle between the two camera rays depends only on the focal length:
// matching them gives the focal length, whatever the sensors' heading
// error. Then the two pairs of directions fix the rotation from the
// sensors' frame to the true one. Pure functions (no DOM), so Node can test
// them.
//
// Cameras: row-major 3×3 world-to-camera rotations whose rows are the
// camera's axes (x: screen left, y: screen up, z: forward, as in
// js/phoneorientation.js), so a camera-frame vector v is V^T v in the world.
// A point of the image is `u`: its offset from the frame's centre (x right,
// y down) in units of the focal length the image was shown with times that
// focal length, i.e. pixels of the screen divided by (frame long side ×
// screen scale × zoom): independent of the focal length being sought.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
const angle = (a, b) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));
export const apply = (M, v) => [0, 1, 2].map(r => M[3 * r] * v[0] + M[3 * r + 1] * v[1] + M[3 * r + 2] * v[2]);
export const transpose = a => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
export const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
// A unit quaternion [x, y, z, w] as a rotation matrix (v → q v q*).
export function quaternionMatrix([x, y, z, w]) {
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}

// The camera-frame direction of image point u for focal length k (the
// gnomonic projection of pano-phone.js's unproject).
export const cameraRay = (u, k) => unit([-u[0] / k, -u[1] / k, 1]);

// A landmark pair: the image point u, the camera's world-to-camera rotation
// V when it was placed, the sensors' correction (a quaternion, applied on
// the world side: world = correction · raw) at that time, and the
// landmark's true direction w. Kept in the sensors' raw frame, so that
// later corrections (drags, compass) do not move it.
export function landmark(u, V, correction, w) {
  return { u, M: mul(transpose(quaternionMatrix(correction)), transpose(V)), w: unit(w) };
}

// The focal length k (near k0, within a factor `range`) for which the two
// camera rays are as far apart as the landmarks, and the rotation C from
// the sensors' raw frame to the true one (C · raw = world) that puts the
// first landmark exactly on its point and the second as near as can be.
// Null when the landmarks are too close (under `minimum` degrees) or no
// focal length in the range fits.
export function fitTwoPoints(a, b, k0, { range = 3, minimum = 6 } = {}) {
  const target = angle(a.w, b.w);
  if (!(target > minimum * Math.PI / 180)) return null;
  const gap = k => angle(apply(a.M, cameraRay(a.u, k)), apply(b.M, cameraRay(b.u, k))) - target;
  // The rays' angle falls as the focal length grows: scan for the sign
  // change nearest k0, then bisect (on log k).
  const lo = Math.log(k0 / range), hi = Math.log(k0 * range), steps = 96;
  let best = null;
  for (let i = 0; i < steps; i++) {
    const x0 = lo + (hi - lo) * i / steps, x1 = lo + (hi - lo) * (i + 1) / steps, g0 = gap(Math.exp(x0)), g1 = gap(Math.exp(x1));
    if (g0 === 0 || g0 * g1 < 0) {
      const d = Math.min(Math.abs(x0 - Math.log(k0)), Math.abs(x1 - Math.log(k0)));
      if (!best || d < best.d) best = { x0, x1, g0, d };
    }
  }
  if (!best) return null;
  let { x0, x1, g0 } = best;
  for (let i = 0; i < 50; i++) {
    const xm = (x0 + x1) / 2, gm = gap(Math.exp(xm));
    if (gm === 0) { x0 = x1 = xm; break; }
    if (g0 * gm < 0) x1 = xm; else { x0 = xm; g0 = gm; }
  }
  const k = Math.exp((x0 + x1) / 2), ra = apply(a.M, cameraRay(a.u, k)), rb = apply(b.M, cameraRay(b.u, k));
  const C = alignPairs(ra, rb, a.w, b.w);
  return C && { k, C, residual: angle(apply(C, rb), b.w) * 180 / Math.PI, separation: target * 180 / Math.PI };
}

// The rotation taking a1 exactly to b1, and a2 into the plane of b1 and b2
// on b2's side (the TRIAD method).
export function alignPairs(a1, a2, b1, b2) {
  const frame = (p, q) => {
    const e1 = unit(p), n = cross(e1, q), s = Math.hypot(...n);
    if (s < 1e-9) return null;
    const e2 = n.map(x => x / s);
    return [e1, e2, cross(e1, e2)];
  };
  const S = frame(a1, a2), T = frame(b1, b2);
  if (!S || !T) return null;
  // C = Σ t_i s_i^T.
  const C = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[3 * r + c] += T[i][r] * S[i][c];
  return C;
}

// The camera rotation after the world is turned by D (world' = D world):
// its rows are the camera's axes, turned by D.
export const turnedCamera = (V, D) => mul(V, transpose(D));

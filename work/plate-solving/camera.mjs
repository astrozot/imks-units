// Camera model shared by the simulator and the solver. World frame: the
// horizon [east, north, up]. R: world → camera, rows the camera's left, up
// and forward axes (as js/twopoint.js). Pixels: x right, y down.
// Distortion: radial in the normalised plane, r_d = r (1 + k1 r² + k2 r⁴).
export const RAD = Math.PI / 180;
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = v => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
export const apply = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
export const applyT = (R, v) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
export const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
export const transpose = a => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
export function expRot([x, y, z]) {
  const t = Math.hypot(x, y, z);
  if (t < 1e-12) return [1, -z, y, z, 1, -x, -y, x, 1];
  const [a, b, c] = [x / t, y / t, z / t], s = Math.sin(t), C = 1 - Math.cos(t);
  return [1 - C * (b * b + c * c), -s * c + C * a * b, s * b + C * a * c,
    s * c + C * a * b, 1 - C * (a * a + c * c), -s * a + C * b * c,
    -s * b + C * a * c, s * a + C * b * c, 1 - C * (a * a + b * b)];
}
// Angle (degrees) of the rotation between two attitudes.
export const rotAngle = (A, B) => { const M = mul(A, transpose(B)); return Math.acos(Math.max(-1, Math.min(1, (M[0] + M[4] + M[8] - 1) / 2))) / RAD; };
// Attitude from azimuth (from north, through east), altitude and roll (deg).
export function attitude(az, alt, roll = 0) {
  const f = [Math.sin(az * RAD) * Math.cos(alt * RAD), Math.cos(az * RAD) * Math.cos(alt * RAD), Math.sin(alt * RAD)];
  let up = norm([-f[2] * f[0], -f[2] * f[1], 1 - f[2] * f[2]]);
  if (!Number.isFinite(up[0])) up = [0, 1, 0];
  let left = cross(up, f);
  const c = Math.cos(roll * RAD), s = Math.sin(roll * RAD);
  const u2 = up.map((u, i) => u * c + left[i] * s), l2 = cross(u2, f);
  return [...l2, ...u2, ...f];
}
// Azimuth (deg) of the line of sight and the world's up in camera axes.
export const azimuthOf = R => Math.atan2(R[6], R[7]) / RAD;
export const worldUp = R => [R[2], R[5], R[8]];

export function project(cam, e) {
  const v = apply(cam.R, e);
  if (v[2] <= 1e-6) return null;
  const X = v[0] / v[2], Y = v[1] / v[2], rr = X * X + Y * Y, d = 1 + (cam.k1 || 0) * rr + (cam.k2 || 0) * rr * rr;
  // Beyond where the polynomial turns back, far stars would fold into the frame.
  if (1 + 3 * (cam.k1 || 0) * rr + 5 * (cam.k2 || 0) * rr * rr < 0.3) return null;
  return [cam.cx - cam.f * X * d, cam.cy - cam.f * Y * d];
}
// Pixel → world direction (distortion inverted by fixed point).
export function unproject(cam, x, y) {
  const Xd = (cam.cx - x) / cam.f, Yd = (cam.cy - y) / cam.f;
  let X = Xd, Y = Yd;
  for (let i = 0; i < 8; i++) { const rr = X * X + Y * Y, d = 1 + (cam.k1 || 0) * rr + (cam.k2 || 0) * rr * rr; X = Xd / d; Y = Yd / d; }
  return applyT(cam.R, norm([X, Y, 1]));
}

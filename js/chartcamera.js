// Turning the two views of the sky explorer (coelumui.js) by hand.
import { projectVector, lookAt, R } from './coelum.js';

// The sky view's camera that puts the direction d at (x, y) (in units of
// the radius): Newton's method on azimuth and altitude, from the current
// ones, so a dragged point follows the finger, even across the zenith.
export function solveLook(d, x, y, az, alt) {
  const err = (a, h) => { const p = projectVector(d, lookAt(a, h), true); return [p.x - x, p.y - y]; };
  for (let k = 0; k < 8; k++) {
    const e = err(az, alt);
    if (Math.hypot(e[0], e[1]) < 1e-9) break;
    const s = 1e-3, sh = alt + s > 90 ? -s : s, ea = err(az + s, alt), eh = err(az, alt + sh);
    const j = [(ea[0] - e[0]) / s, (eh[0] - e[0]) / sh, (ea[1] - e[1]) / s, (eh[1] - e[1]) / sh], det = j[0] * j[3] - j[1] * j[2];
    if (Math.abs(det) < 1e-12) break;
    let da = -(j[3] * e[0] - j[1] * e[1]) / det, dh = -(-j[2] * e[0] + j[0] * e[1]) / det;
    const m = Math.max(Math.abs(da), Math.abs(dh));
    if (m > 20) { da *= 20 / m; dh *= 20 / m; }
    az = ((az + da) % 360 + 360) % 360; alt = Math.max(-90, Math.min(90, alt + dh));
  }
  return { az, alt };
}

// The chart turns freely near the zenith, where the horizon is a circle
// around the center; further away it keeps the horizon level, with the
// zenith up or, once tilted past it, down (side 1 or −1), so it never flips
// over during a gesture. It turns about the direction under the finger
// (axis, in camera coordinates; the center for keys and flights), so the
// grabbed point stays there; the angle comes from a few secant steps. When
// no such turn levels it (a high star held near the edge), the view then
// rolls about its center: the horizon wins over the finger.
const smooth = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
export const zenithSide = (r) => (Math.hypot(r[2], r[5]) < 0.05 ? 0 : r[5] >= 0 ? 1 : -1);
function turnAbout(r, u, t) {
  const c = Math.cos(t), s = Math.sin(t), k = 1 - c;
  const q = [c + u[0] * u[0] * k, u[0] * u[1] * k - u[2] * s, u[0] * u[2] * k + u[1] * s, u[1] * u[0] * k + u[2] * s, c + u[1] * u[1] * k, u[1] * u[2] * k - u[0] * s, u[2] * u[0] * k - u[1] * s, u[2] * u[1] * k + u[0] * s, c + u[2] * u[2] * k];
  return [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => q[3 * i] * r[j] + q[3 * i + 1] * r[3 + j] + q[3 * i + 2] * r[6 + j]));
}
export function levelChart(r, side, axis = null, t0 = null) {
  if (!side) return r;
  const tilt = (m) => Math.atan2(side * m[2], side * m[5]), free = (m) => smooth(50, 80, Math.abs(Math.asin(Math.max(-1, Math.min(1, m[8])))) / R);
  t0 ??= tilt(r);
  const miss = (m) => tilt(m) - free(m) * t0;
  // About the finger, only small turns: a large one would swing the view
  // away; then the view rolls about its center instead, from where it was.
  const limit = axis ? 0.35 : Infinity;
  let a = 0, fa = miss(r), b = Math.max(-limit, Math.min(limit, -fa)), best = r, bestMiss = Math.abs(fa);
  for (let k = 0; k < 8 && Math.abs(fa) > 1e-7; k++) {
    const m = turnAbout(r, axis || [0, 0, 1], b), fb = miss(m);
    if (Math.abs(fb) < bestMiss) { best = m; bestMiss = Math.abs(fb); }
    if (Math.abs(fb - fa) < 1e-12) break;
    [a, fa, b] = [b, fb, Math.max(-limit, Math.min(limit, b - fb * (b - a) / (fb - fa)))];
  }
  return axis && bestMiss > 1e-4 ? levelChart(r, side, null, t0) : best;
}

// Match the chart and Sky limits, with enough magnification for mapped
// moons; the separate planet view remains available for their systems.
export const SKY_MAX = 4000000;

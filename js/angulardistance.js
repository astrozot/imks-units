// The angle between two points of the sky: its value, the position angle of
// the second seen from the first, and the great circle that joins them.
import { cross3, dot3, refractVector } from './coelum.js';

const R = Math.PI / 180;
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };

// Degrees; exact for the closest double stars and for opposite points too
export const separation = (a, b) => Math.atan2(Math.hypot(...cross3(a, b)), dot3(a, b)) / R;

// The position angle of b from a, degrees from the pole's direction through
// east, all three in one right-handed frame; null where it has no meaning.
export function positionAngle(a, b, pole) {
  const east = cross3(pole, a), north = cross3(a, east), x = dot3(b, north), y = dot3(b, east);
  if (Math.hypot(...east) < 1e-9 || Math.hypot(...cross3(a, b)) < 1e-10) return null;
  return (Math.atan2(y, x) / R + 360) % 360;
}

// Points of the shorter great circle from a to b, at most `step` degrees apart
export function greatCircle(a, b, step = 1) {
  const angle = separation(a, b) * R, side = cross3(cross3(a, b), a);
  if (Math.hypot(...side) < 1e-14) return [a, b];
  const u = unit(side), n = Math.max(2, Math.ceil(angle / R / step));
  return Array.from({ length: n + 1 }, (_, i) => {
    const c = Math.cos(angle * i / n), s = Math.sin(angle * i / n);
    return a.map((x, j) => c * x + s * u[j]);
  });
}

// The true direction of a point seen through the air: refractVector undone
export function unrefractVector(seen, height = 0, settings = null) {
  const target = Math.asin(Math.max(-1, Math.min(1, seen[2]))), azimuth = Math.atan2(seen[0], seen[1]);
  const at = (alt) => [Math.sin(azimuth) * Math.cos(alt), Math.cos(azimuth) * Math.cos(alt), Math.sin(alt)];
  let alt = target;
  for (let i = 0; i < 40; i++) {
    const error = Math.asin(Math.max(-1, Math.min(1, refractVector(at(alt), height, settings)[2]))) - target;
    alt = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, alt - error));
    if (Math.abs(error) < 1e-11) break;
  }
  return at(alt);
}

// 12° 20′, 31′ 20″ or 34.3″
export function separationText(degrees) {
  const seconds = degrees * 3600, two = (x) => String(x).padStart(2, '0');
  if (seconds < 59.95) return `${seconds.toFixed(1)}″`;
  if (Math.round(seconds) < 3600) { const s = Math.round(seconds); return `${Math.floor(s / 60)}′ ${two(s % 60)}″`; }
  const m = Math.round(degrees * 60);
  return `${Math.floor(m / 60)}° ${two(m % 60)}′`;
}
export const positionAngleText = (x) => `${Math.round(x) % 360}°`;

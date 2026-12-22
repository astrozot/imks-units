// Phone attitude for the panorama, with Coelum's shared tracker: the view
// follows where the phone's back camera points (heading, tilt and, with the
// camera overlay, roll). Drags calibrate the tracker, as in Coelum.
import { PhoneOrientation } from '../js/phoneorientation.js';
import { declination } from '../js/geomag.js';

const RAD = Math.PI / 180;
export const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Screen offset from the centre in units of the view's radius (x right,
// y down) → direction in the frame whose rows `rotation` holds (the horizon
// frame [east, north, up] for a view camera). Stereographic (offset
// tan(θ/2)) as Coelum's unprojectSky(…, true); gnomonic (offset tan(θ)/2)
// with the camera overlay, as the camera's own projection.
export function unproject(x, y, rotation = IDENTITY, gnomonic = false) {
  const r = Math.hypot(x, y), angle = gnomonic ? Math.atan(2 * r) : 2 * Math.atan(r), k = r > 1e-12 ? -Math.sin(angle) / r : 0, v = [x * k, y * k, Math.cos(angle)];
  return [0, 1, 2].map(i => rotation[i] * v[0] + rotation[3 + i] * v[1] + rotation[6 + i] * v[2]);
}
// A direction (horizon frame) on screen, or null when (nearly) behind:
// the inverse of unproject.
export function projectView(v, rotation, W, H, radius, gnomonic = false) {
  const d = s => v[0] * rotation[s] + v[1] * rotation[s + 1] + v[2] * rotation[s + 2], forward = d(6);
  if (forward < .05) return null;
  const w = gnomonic ? 2 * forward : 1 + forward;
  return { x: W / 2 - radius * d(0) / w, y: H / 2 - radius * d(3) / w };
}
// Turn a camera so that the camera-frame direction `from` moves to `to`
// (Coelum's rotateSky), re-orthonormalised against drift.
export function rotateView(rotation, from, to) {
  const a = unit(from), b = unit(to), c = Math.max(-1, Math.min(1, dot(a, b)));
  let axis = cross(a, b), s = Math.hypot(...axis);
  if (s < 1e-12) return [...rotation];
  axis = axis.map(x => x / s);
  const turn = v => { const w = cross(axis, v), d = dot(axis, v); return v.map((x, i) => c * x + s * w[i] + (1 - c) * d * axis[i]); };
  const cols = [0, 1, 2].map(i => turn([rotation[i], rotation[3 + i], rotation[6 + i]]));
  const rows = [0, 1, 2].map(i => cols.map(v => v[i]));
  const z = unit(rows[2]), x = unit(rows[0].map((v, i) => v - dot(rows[0], z) * z[i])), y = cross(z, x);
  return [...x, ...y, ...z];
}
// Azimuth and altitude (degrees) of a camera's line of sight.
export const lookOf = rotation => ({ az: (Math.atan2(rotation[6], rotation[7]) / RAD + 360) % 360, alt: Math.asin(Math.max(-1, Math.min(1, rotation[8]))) / RAD });

// Ask for motion/orientation access (iOS: call inside the tap, before any
// await) and start tracking. Resolves to { tracker, stop } or throws.
// place: [lat, lon, elevation] for the magnetic declination.
export async function followPhone({ onUpdate = () => {}, onLost = () => {}, place = null } = {}) {
  const E = window.DeviceOrientationEvent, M = window.DeviceMotionEvent;
  if (!E) throw new Error('Orientation sensors are unavailable.');
  // Both permission requests must start in the same user gesture on iOS.
  const orientation = typeof E.requestPermission === 'function' ? E.requestPermission() : Promise.resolve('granted');
  const motion = typeof M?.requestPermission === 'function' ? M.requestPermission().catch(() => 'denied') : Promise.resolve('granted');
  let allowed;
  try { [allowed] = await Promise.all([orientation, motion]); } catch { throw new Error('Motion and orientation access is not available.'); }
  if (allowed !== 'granted') throw new Error('Motion and orientation access was not allowed.');
  const tracker = new PhoneOrientation({ remember: true }), listeners = [], started = performance.now();
  // The compass gives magnetic north: turned to true north at the place.
  if (place) tracker.setDeclination(declination(place[0], place[1], { height: place[2] || 0 }));
  let stopped = false, paused = 0;
  const on = (target, type, fn) => { listeners.push([target, type, fn]); target.addEventListener(type, fn); };
  for (const type of ['deviceorientation', 'deviceorientationabsolute']) on(window, type, event => {
    if (!document.hidden && tracker.update(event, performance.now(), type === 'deviceorientationabsolute')) onUpdate();
  });
  on(window, 'devicemotion', event => { if (!document.hidden) tracker.motion(event, performance.now()); });
  on(window, 'orientationchange', () => onUpdate());
  if (screen.orientation?.addEventListener) on(screen.orientation, 'change', () => onUpdate());
  const stop = () => { if (stopped) return; stopped = true; clearInterval(timer); for (const [target, type, fn] of listeners) target.removeEventListener(type, fn); };
  const timer = setInterval(() => {
    if (document.hidden) return;
    // Permission prompts (the camera's) pause sensor delivery: wait them out.
    if (state.paused?.()) { paused = performance.now(); return; }
    const age = performance.now() - (tracker.filtered ? tracker.last : Math.max(started, paused));
    if (age > 2500 && !tracker.filtered) { stop(); onLost('No orientation data from this device.'); }
  }, 1000);
  const state = { tracker, stop, paused: null };
  return state;
}

// The panorama's eye while following the GPS: fixes are smoothed, and the eye
// glides after them within the terrain already built (the renderer's shift).
// Standing still, the GPS wanders by a few metres: the eye rests until the
// smoothed position has left a dead band. Times in ms, places [lat, lon].
const M = Math.PI / 180 * 6371008.8;
// Metres (east, north) from a to b, for places a few km apart.
export function offsetBetween(a, b) {
  const dLon = ((b[1] - a[1] + 540) % 360) - 180;
  return [dLon * M * Math.cos((a[0] + b[0]) / 2 * Math.PI / 180), (b[0] - a[0]) * M];
}
export function placeAt(a, [x, y]) {
  const lat = a[0] + y / M;
  return [lat, a[1] + x / (M * Math.cos((a[0] + lat) / 2 * Math.PI / 180))];
}
// Variance a walker's position gains per second (m²/s, per axis), and the
// glide's time constant (s; critically damped).
const DRIFT = 2, TAU = 0.8;

export class EyeGlide {
  constructor() { this.reset(); }
  reset() { this.eye = null; this.stop(); this.clearFix(); }
  clearFix() { this.position = null; this.variance = 0; this.last = null; }
  // The eye stays where it is.
  stop() { this.target = null; this.speed = [0, 0]; this.moving = false; }
  // A GPS fix (accuracy: its 68 % radius, m) → the smoothed position.
  fix(place, accuracy, time) {
    const sigma = Math.max(3, accuracy || 0) / 1.5, noise = sigma * sigma;
    this.band = Math.max(4, Math.min(20, 0.9 * (accuracy || 0)));
    const jump = this.position && offsetBetween(this.position, place);
    if (this.position) this.variance += DRIFT * Math.max(0, Math.min(60, (time - this.last.time) / 1000));
    if (!jump || Math.hypot(...jump) > Math.max(30, 4 * Math.sqrt(this.variance + noise))) { this.position = [...place]; this.variance = noise; }
    else {
      const gain = this.variance / (this.variance + noise);
      this.position = placeAt(this.position, jump.map(v => v * gain)); this.variance *= 1 - gain;
    }
    this.last = { place: [...place], accuracy, time, repeats: 0 };
    return this.position;
  }
  // A phone standing still may report nothing new: its last fix then counts
  // again, a few times, so that the smoothed position arrives.
  settle(time) {
    const last = this.last;
    if (!last || last.repeats >= 8 || time - last.time < 1500) return null;
    const repeats = last.repeats + 1;
    this.fix(last.place, last.accuracy, time); this.last.repeats = repeats;
    return this.position;
  }
  // Send the eye (from `start` if it has no place yet) toward a place.
  go(place, start) {
    this.eye ||= [...start]; this.target = [...place];
    if (!this.moving && Math.hypot(...offsetBetween(this.eye, place)) > (this.band ?? 4)) this.moving = true;
  }
  // Advance by dt seconds → whether the eye is still moving.
  step(dt) {
    if (!this.moving || !this.eye || !this.target) return this.moving = false;
    const w = 1 / TAU, t = Math.max(0, Math.min(0.25, dt)), decay = Math.exp(-w * t);
    const off = offsetBetween(this.target, this.eye), next = [0, 0];
    for (let i = 0; i < 2; i++) {
      const c = this.speed[i] + w * off[i];
      next[i] = (off[i] + c * t) * decay; this.speed[i] = (this.speed[i] - w * c * t) * decay;
    }
    this.eye = placeAt(this.target, next);
    if (Math.hypot(...next) < 0.3 && Math.hypot(...this.speed) < 0.15) { this.moving = false; this.speed = [0, 0]; }
    return this.moving;
  }
}

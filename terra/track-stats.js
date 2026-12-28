// What a track with times says about the way you walk: speeds on the move,
// climbing and descending rates, breaks, and your pace compared with the
// walking-time model. Pure functions (tested in Node).
//
// The track is cut into stretches of at least `minSeconds` between points that
// carry a time (every fix of a rebuilt position log; for a recorded GPX track,
// a point every few minutes). A stretch slower than 0.5 km/h with little
// climbing is a break; one faster than walking (or riding) is transport.
import { climb, haversine } from './route-profile.js';

export const MAX_SPEED = { hike: 12, bike: 45, car: 250 }; // km/h

// Elevation at distance `at` along a leg's samples.
function sampleAt(samples, at) {
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (samples[mid].at <= at) lo = mid; else hi = mid; }
  const a = samples[lo], b = samples[hi], t = b.at > a.at ? Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at))) : 0;
  return { at, ele: Number.isFinite(a.ele) && Number.isFinite(b.ele) ? a.ele + (b.ele - a.ele) * t : a.ele ?? b.ele };
}

// `legs`: [{ coords: [[lon, lat, ele, time]], samples: [{ at, ele }] }], with
// sample distances along the leg's own coordinates. `modelSeconds(samples,
// length, up, down)` gives the model's time at 100 % pace.
export function timedStretches(legs, modelSeconds, { minSeconds = 300 } = {}) {
  const out = [];
  for (const leg of legs) {
    if (!leg?.coords?.length || !leg.samples?.length) continue;
    const timed = []; let d = 0;
    leg.coords.forEach((c, i) => { if (i) d += haversine(leg.coords[i - 1], c); if (Number.isFinite(c[3])) timed.push({ at: d, t: c[3] }); });
    let start = timed[0];
    for (let i = 1; i < timed.length; i++) {
      const end = timed[i];
      if (end.t <= start.t) { start = end; continue; }
      if (end.t - start.t < minSeconds * 1000 && i < timed.length - 1) continue;
      const inside = leg.samples.filter(s => s.at > start.at && s.at < end.at);
      const samples = [sampleAt(leg.samples, start.at), ...inside, sampleAt(leg.samples, end.at)];
      const length = Math.max(0, end.at - start.at), { up, down } = climb(samples.map(s => s.ele));
      const known = samples.map(s => s.ele).filter(Number.isFinite);
      out.push({ ele: known.length ? known.reduce((s, e) => s + e, 0) / known.length : null, length, up, down, seconds: (end.t - start.t) / 1000, model: length > 0 ? modelSeconds(samples, length, up, down) : 0, start: start.t, end: end.t });
      start = end;
    }
  }
  return out;
}

// Weighted median of { value, weight }.
export function median(list) {
  const sorted = list.slice().sort((a, b) => a.value - b.value), half = sorted.reduce((s, x) => s + x.weight, 0) / 2;
  let sum = 0;
  for (const x of sorted) { sum += x.weight; if (sum >= half) return x.value; }
  return sorted.at(-1)?.value ?? null;
}

export function trackStats(stretches, { mode = 'hike' } = {}) {
  if (!stretches.length) return null;
  const max = MAX_SPEED[mode] || MAX_SPEED.hike;
  let moving = 0, breaks = 0, transport = 0, distance = 0, upM = 0, upS = 0, downM = 0, downS = 0, flatM = 0, flatS = 0;
  const ratios = [];
  for (const s of stretches) {
    const kmh = s.length / s.seconds * 3.6, vertical = (s.up + s.down) / s.seconds * 3600;
    if (kmh > max) { transport += s.seconds; continue; }
    if (kmh < .5 && vertical < 40) { breaks += s.seconds; continue; }
    moving += s.seconds; distance += s.length;
    if (s.up >= 30 && s.up >= 3 * s.down) { upM += s.up; upS += s.seconds; }
    else if (s.down >= 30 && s.down >= 3 * s.up) { downM += s.down; downS += s.seconds; }
    else if (s.up + s.down <= s.length * .03) { flatM += s.length; flatS += s.seconds; }
    if (s.model > 0) ratios.push({ value: s.model / s.seconds, weight: s.model });
  }
  // Rates need at least ten minutes of the kind of walking they describe.
  return {
    moving, breaks, transport, distance,
    speed: moving > 0 ? distance / moving * 3.6 : null,
    ascent: upS >= 600 ? upM / upS * 3600 : null,
    descent: downS >= 600 ? downM / downS * 3600 : null,
    flat: flatS >= 600 ? flatM / flatS * 3.6 : null,
    // Model time over the time you took: 1.1 = 10 % faster than the model.
    pace: moving >= 1200 && ratios.length ? median(ratios) : null,
  };
}

// The pace setting closest to a measured pace, within the choices offered.
export function nearestPace(pace, choices) {
  if (!Number.isFinite(pace)) return null;
  return choices.reduce((best, p) => Math.abs(p - pace) < Math.abs(best - pace) ? p : best, choices[0]);
}

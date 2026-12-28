// Distance, climbing, duration and the elevation profile of a route.
// Pure functions (tested in Node).
const RAD = Math.PI / 180;
export function haversine(a, b) {
  const p = a[1] * RAD, q = b[1] * RAD, h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((b[0] - a[0]) * RAD / 2) ** 2;
  return 12742017.6 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function lineLength(coords) { let d = 0; for (let i = 1; i < coords.length; i++) d += haversine(coords[i - 1], coords[i]); return d; }

// Points every `step` metres along a line (plus its ends), each with its
// distance from the start. `flags[i]` (bridge/tunnel between vertices i and
// i+1) are carried to the samples as `skip`.
export function resample(coords, step, flags = null) {
  const out = []; let travelled = 0, next = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i], d = haversine(a, b), skip = !!flags?.[i - 1];
    while (next <= travelled + d) {
      const t = d ? (next - travelled) / d : 0;
      out.push({ at: next, lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, skip });
      next += step;
    }
    travelled += d;
  }
  const last = coords.at(-1);
  if (last && (!out.length || out.at(-1).at < travelled - 1e-6)) out.push({ at: travelled, lon: last[0], lat: last[1], skip: false });
  if (!out.length && last) out.push({ at: 0, lon: last[0], lat: last[1], skip: false });
  return out;
}
// Lines one after another (a route's legs) with each vertex's distance from
// the start, for linePart.
export function measureLines(lines) {
  let d = 0;
  return lines.map(coords => ({ coords, at: coords.map((c, i) => i ? d += haversine(coords[i - 1], c) : d) }));
}
// What lies between two distances from the start, with all its vertices: one
// [[lon, lat], …] for each line it runs on (lines are not joined).
export function linePart(measured, from, to) {
  const out = [];
  for (const { coords, at } of measured) {
    if (!(at.at(-1) > from && at[0] < to)) continue;
    const part = [];
    for (let i = 1; i < coords.length; i++) {
      const lo = Math.max(from, at[i - 1]), hi = Math.min(to, at[i]), d = at[i] - at[i - 1];
      if (hi <= lo) continue;
      const a = coords[i - 1], b = coords[i], point = m => { const k = (m - at[i - 1]) / d; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; };
      if (!part.length) part.push(point(lo));
      part.push(point(hi));
    }
    if (part.length > 1) out.push(part);
  }
  return out;
}
// Bridges and tunnels: the terrain model gives the ground under or over them,
// so their elevations are interpolated between their ends.
export function bridgeGaps(samples) {
  for (let i = 0; i < samples.length;) {
    if (!samples[i].skip) { i++; continue; }
    let j = i; while (j < samples.length && samples[j].skip) j++;
    const a = samples[i - 1], b = samples[j];
    if (a && b && Number.isFinite(a.ele) && Number.isFinite(b.ele)) for (let k = i; k < j; k++) samples[k].ele = a.ele + (b.ele - a.ele) * (samples[k].at - a.at) / (b.at - a.at);
    i = j;
  }
  return samples;
}
// Total climb and descent, counting a change only once it exceeds `threshold`
// metres (hysteresis), which ignores the terrain model's small ripples.
export function climb(elevations, threshold = 4) {
  let up = 0, down = 0, ref = null;
  for (const e of elevations) {
    if (!Number.isFinite(e)) continue;
    if (ref === null) { ref = e; continue; }
    if (e - ref >= threshold) { up += e - ref; ref = e; } else if (ref - e >= threshold) { down += ref - e; ref = e; }
  }
  return { up, down };
}
// DIN 33466 walking time (also used by the Alpine clubs): 4 km/h on the flat,
// 300 m/h up, 500 m/h down; the larger of horizontal and vertical time plus
// half the smaller. No breaks.
export function hikingSeconds(metres, up, down) {
  const horizontal = metres / 4000, vertical = up / 300 + down / 500;
  return 3600 * (Math.max(horizontal, vertical) + Math.min(horizontal, vertical) / 2);
}
// Walking speed (km/h) on a gradient s (rise over run), integrated along the
// profile in stretches of at least 100 m (shorter ones follow the terrain
// model's ripples, not the trail).
// - Tobler (1993): 6 e^(−3.5 |s + 0.05|), fastest (6 km/h) on a gentle descent.
// - Modified Tobler (Márquez-Pérez, Vallejo-Villalta and Álvarez-Francoso
//   2017, fitted to recorded hikes): 4.8 e^(−5.3 |0.7 s + 0.03|).
export const WALKING_MODELS = {
  'tobler-mod': s => 4.8 * Math.exp(-5.3 * Math.abs(.7 * s + .03)),
  tobler: s => 6 * Math.exp(-3.5 * Math.abs(s + .05)),
};
export function walkingSeconds(samples, model = 'tobler-mod') {
  const speed = WALKING_MODELS[model] || WALKING_MODELS['tobler-mod'];
  let seconds = 0, start = samples[0];
  for (let i = 1; i < samples.length; i++) {
    const end = samples[i], d = end.at - start.at;
    if (d < 100 && i < samples.length - 1) continue;
    if (d > 0) {
      const s = Number.isFinite(start.ele) && Number.isFinite(end.ele) ? Math.max(-1, Math.min(1, (end.ele - start.ele) / d)) : 0;
      seconds += d / (speed(s) / 3.6);
    }
    start = end;
  }
  return seconds;
}
// Touring bike: a steady 120 W rider, 95 kg with the bike, Crr 0.01 (mixed surfaces),
// CdA 0.55 m²; at least 4 km/h (pushing), at most 35 km/h downhill.
const BIKE = { power: 120, mass: 95, crr: .01, cda: .55, rho: 1.2, min: 4 / 3.6, max: 35 / 3.6 };
export function bikeSpeed(grade) {
  const theta = Math.atan(grade), force = BIKE.mass * 9.81 * (BIKE.crr * Math.cos(theta) + Math.sin(theta)), air = .5 * BIKE.rho * BIKE.cda;
  // Solve power = v (force + air v²) for v by bisection (monotone in v).
  let lo = 0, hi = 30;
  for (let k = 0; k < 50; k++) { const v = (lo + hi) / 2; if (v * (force + air * v * v) > BIKE.power) hi = v; else lo = v; }
  return Math.min(BIKE.max, Math.max(BIKE.min, lo));
}
export function cyclingSeconds(samples) {
  let seconds = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i], d = b.at - a.at; if (d <= 0) continue;
    const grade = Number.isFinite(a.ele) && Number.isFinite(b.ele) ? Math.max(-.3, Math.min(.3, (b.ele - a.ele) / d)) : 0;
    seconds += d / bikeSpeed(grade);
  }
  return seconds;
}
// The gradient (%) of the path in classes, by its size: from each on, a colour.
// (A bicycle finds hard what a walker hardly notices.)
export const GRADE_COLOURS = ['#4c9a52', '#d3a50a', '#e8730c', '#cf2f2f', '#7d2ea8'];
export const GRADE_LIMITS = { hike: [10, 20, 30, 45], bike: [4, 8, 12, 18] };
export const gradeClass = (grade, mode) => (GRADE_LIMITS[mode] || GRADE_LIMITS.bike).filter(limit => Math.abs(grade) >= limit).length;
// The steepest stretches of `span` metres, up and down: { up, down }, each
// { grade (%), at (m, where it starts) } or null when nothing reaches 5 %.
export function steepest(samples, span = 300) {
  const out = { up: null, down: null };
  let j = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i], end = a.at + span;
    while (j < samples.length && samples[j].at < end) j++;
    if (j >= samples.length) break;
    if (!j) continue;
    const p = samples[j - 1], q = samples[j]; if (![a, p, q].every(s => Number.isFinite(s.ele))) continue;
    const ele = p.ele + (q.ele - p.ele) * (q.at > p.at ? (end - p.at) / (q.at - p.at) : 1), grade = (ele - a.ele) / span * 100, way = grade > 0 ? 'up' : 'down';
    if (Math.abs(grade) >= 5 && Math.abs(grade) > Math.abs(out[way]?.grade ?? 0)) out[way] = { grade, at: a.at };
  }
  return out;
}
// The shape of the time along a line: cumulative seconds at each sample at a
// walking speed for the gradient (modified Tobler), for spreading a leg's
// modelled time along it (steep climbs take longer than flat stretches).
export function timeShape(samples) {
  const out = new Float64Array(samples.length);
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i], d = Math.max(0, b.at - a.at);
    const s = d > 0 && Number.isFinite(a.ele) && Number.isFinite(b.ele) ? Math.max(-1, Math.min(1, (b.ele - a.ele) / d)) : 0;
    out[i] = out[i - 1] + d / (WALKING_MODELS['tobler-mod'](s) / 3.6);
  }
  return out;
}
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '–';
  const minutes = Math.max(1, Math.round(seconds / 300) * 5);
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}
// One track segment per entry of `segments` ({ coords, elevations, times },
// times in ms), or a single one from `coords` and `elevations`.
export function gpx({ name, points = [], coords, elevations, segments }) {
  const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const f = v => v.toFixed(6);
  const wpt = points.map((p, i) => `  <wpt lat="${f(p[1])}" lon="${f(p[0])}"><name>${i + 1}</name></wpt>\n`).join('');
  const trkseg = s => `  <trkseg>\n${s.coords.map((c, i) => `      <trkpt lat="${f(c[1])}" lon="${f(c[0])}">${Number.isFinite(s.elevations?.[i]) ? `<ele>${s.elevations[i].toFixed(1)}</ele>` : ''}${Number.isFinite(s.times?.[i]) ? `<time>${new Date(s.times[i]).toISOString()}</time>` : ''}</trkpt>`).join('\n')}\n  </trkseg>`;
  const trk = (segments || [{ coords, elevations }]).map(trkseg).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Terra" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${esc(name)}</name></metadata>\n${wpt}  <trk><name>${esc(name)}</name>${trk}</trk>\n</gpx>\n`;
}
// Climb and descent so far at each of the distances `marks` (ascending, in
// metres along the route), with the same hysteresis as `climb`, so the last
// mark at the route's end matches the route's totals.
export function climbAt(samples, marks, threshold = 4) {
  const out = []; let up = 0, down = 0, ref = null, j = 0;
  for (let i = 0; i < samples.length && j < marks.length; i++) {
    const e = samples[i].ele;
    if (Number.isFinite(e)) {
      if (ref === null) ref = e;
      else if (e - ref >= threshold) { up += e - ref; ref = e; } else if (ref - e >= threshold) { down += ref - e; ref = e; }
    }
    while (j < marks.length && (i === samples.length - 1 || samples[i + 1].at > marks[j] + 1e-6)) { out.push({ up, down }); j++; }
  }
  while (out.length < marks.length) out.push({ up, down });
  return out;
}

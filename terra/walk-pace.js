// Your walking pace, learned from your recorded hikes: the walking-time model's
// time over the time you took, with and without snow. Pure (tested in Node).
import { trackStats, median } from './track-stats.js';

// Learned from at least this much walking; from the newest trips; each trip
// weighing at most so much, so that one long day does not decide alone.
export const ENOUGH = 3600, NEWEST = 30, MOST = 6 * 3600;
export const GROUNDS = ['auto', 'snow', 'clean'];

// Was the ground at an elevation snowy? true, false, or null near the snow line
// (weather.js's { line, width }), where it cannot be told.
export const snowyAt = (ele, snow) => !snow || !Number.isFinite(ele) || Math.abs(ele - snow.line) < snow.width / 2 ? null : ele > snow.line;

const paceOf = stretches => { const stats = trackStats(stretches); return stats?.pace ? [+stats.pace.toFixed(3), Math.round(stats.moving)] : null; };
// What is kept of a trip for one model: the pace and the walking time (s) in
// all, on snow and without ([pace, seconds] or null each).
export function measure(stretches, snow) {
  return { all: paceOf(stretches), snow: paceOf(stretches.filter(s => snowyAt(s.ele, snow) === true)), clean: paceOf(stretches.filter(s => snowyAt(s.ele, snow) === false)) };
}
// What a trip tells of each surface. `choice`: { skip, ground }, yours.
export function tells(record, model, choice = {}) {
  const paces = record?.paces?.[model];
  if (!paces || choice.skip) return { snow: null, clean: null };
  if (choice.ground === 'snow') return { snow: paces.all, clean: null };
  if (choice.ground === 'clean') return { snow: null, clean: paces.all };
  return record.snow ? { snow: paces.snow, clean: paces.clean } : { snow: null, clean: null };
}
// Your pace on each surface: { pace, trips, seconds, enough }: the median over the trips,
// weighted by the model's time for them (by the time taken, a slow day would count more). `records`: { id: { paces, snow } }, ids being start times.
export function learn(records, choices, model) {
  const out = {};
  const ids = Object.keys(records).sort((a, b) => b - a);
  for (const surface of ['clean', 'snow']) {
    const list = ids.map(id => tells(records[id], model, choices[id])[surface]).filter(Boolean).slice(0, NEWEST), seconds = list.reduce((s, [, t]) => s + t, 0);
    out[surface] = { pace: seconds >= ENOUGH ? Math.round(median(list.map(([value, t]) => ({ value, weight: Math.min(t * value, MOST) }))) * 100) / 100 : null, trips: list.length, seconds };
  }
  return out;
}

// Times along samples with their elevations, `seconds` at 100 % pace spread by
// `shape` (route-profile.js's timeShape), at your pace on what lies there:
// { times (s, from the start), snowy (m on snow) }.
export function pacedTimes(samples, shape, seconds, { pace, snowPace = pace }, snow = null) {
  const full = shape.at(-1) || 1, times = new Float64Array(samples.length);
  let snowy = 0;
  for (let k = 1; k < samples.length; k++) {
    const a = samples[k - 1], b = samples[k], on = !!snow && Number.isFinite(a.ele) && Number.isFinite(b.ele) && (a.ele + b.ele) / 2 > snow.line;
    if (on) snowy += b.at - a.at;
    times[k] = times[k - 1] + seconds * (shape[k] - shape[k - 1]) / full / (on ? snowPace : pace);
  }
  return { times, snowy };
}

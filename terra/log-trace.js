// The likely track between logged positions. Every two consecutive fixes are
// routed along the trails and streets, like a planned route; the routed legs
// are then joined at the trail points nearest to the fixes (not at the fixes
// themselves, which are off by a few metres), and the short spurs where a
// leg runs out to a noisy fix and straight back are cut. Pure functions
// (tested in Node); the routing itself is done by the route planner.
// A fix is [time ms, lon, lat, accuracy m, trip id, gap]; gap = 1 for the
// first fix after a pause (not joined to the one before).
//
// An edited trip (the route sheet's Edit) is a list of waypoints in the same
// form: the fixes, moved or with points added in between, plus a seventh
// field: straight = 1 joins the waypoint to the next one with a straight line
// instead of routing (where the map is wrong, e.g. a trail marked closed).
// Waypoints placed by hand have accuracy 0: the line goes exactly there.
// Stretch i runs from waypoint i - 1 to waypoint i.
import { distance } from './position-log.js';

const point = (lon, lat) => [0, lon, lat];
const metres = (a, b) => distance(point(a[0], a[1]), point(b[0], b[1]));
// Fixes closer than this to the last one count as staying put (GPS jitter).
export const noiseOf = (a, b) => Math.max(20, a[3] ?? 20, b[3] ?? 20);
// A spur shorter than this (out to a fix and back) is noise, not a walk out and back.
export const SPUR = 80;

// The pairs to route: `{ a, b, seconds, straight }`, plus `{ stay }` where the
// fixes are in the same place, `{ ride }` where they are too far apart for
// the time between them (faster than `maxKmh`), and `{ gap }` after a pause.
// Every pair has `i`, the stretch (index of its later fix); `forced` where
// the waypoints are joined straight by choice (never a ride, never routed).
export function planPairs(fixes, maxKmh) {
  const pairs = [];
  let anchor = null;
  fixes.forEach((f, i) => {
    if (!anchor) { anchor = f; return; }
    const forced = fixes[i - 1][6] === 1;
    if (f[5]) { pairs.push({ a: anchor, b: f, i, gap: true }); anchor = f; return; }
    const seconds = Math.max(1, (f[0] - anchor[0]) / 1000), straight = distance(anchor, f);
    if (forced) { pairs.push({ a: anchor, b: f, i, seconds, straight, forced: true }); anchor = f; return; }
    if (straight / seconds * 3.6 > maxKmh) { pairs.push({ a: anchor, b: f, i, ride: true }); anchor = f; return; }
    if (straight < noiseOf(anchor, f)) {
      // Staying put: the same place, a later time (breaks stay breaks).
      pairs.push({ a: anchor, b: f, i, stay: true });
      anchor = [f[0], anchor[1], anchor[2], anchor[3], f[4], 0];
      return;
    }
    pairs.push({ a: anchor, b: f, i, seconds, straight, route: true });
    anchor = f;
  });
  return pairs;
}
// How far a fix may be from the trail before the line goes out to it: none
// for a waypoint placed by hand (accuracy 0).
export const reach = f => f[3] === 0 ? 3 : Math.max(40, 2 * (f[3] ?? 20));

// Is a routed leg believable for this pair? Not if it would take longer than
// the time you took, or if it is a long detour (the other side of a river).
export function believable(pair, leg, maxKmh) {
  if (!leg || leg.error || !leg.coords?.length) return false;
  const length = leg.length ?? lineMetres(leg.coords);
  return length / pair.seconds * 3.6 <= maxKmh && length <= 2.5 * pair.straight + 150;
}
function lineMetres(coords) { let s = 0; for (let i = 1; i < coords.length; i++) s += metres(coords[i - 1], coords[i]); return s; }

// How many points at the start of `line` retrace the end of `current`
// backwards (a spur: out to a fix and back), if that spur is short.
export function spurLength(current, line, limit = SPUR) {
  let k = 0, length = 0;
  while (k + 1 < line.length && current.length - 2 - k >= 0 && metres(line[k + 1], current[current.length - 2 - k]) < 8) {
    length += metres(line[k], line[k + 1]); k++;
  }
  return k && length <= limit ? k : 0;
}

// Joins the pairs (with `leg` set on the routed ones) into track segments of
// [lon, lat, ele, time] points: a new segment every `stopEvery` ms (a route
// point), `joined[i]` = segment i continues segment i - 1. Rides and pauses
// end a segment without joining.
export function assemble(pairs, maxKmh, { stopEvery = 600000, spur = SPUR } = {}) {
  const segments = [], joined = [];
  let current = null, currentStart = 0, guessed = 0, rides = 0, cut = 0, straightened = 0;
  const at = (f, time = f[0]) => [f[1], f[2], null, time];
  for (const pair of pairs) {
    const { a, b } = pair;
    if (pair.ride) { if (current !== null || !segments.length) rides++; current = null; continue; }
    if (pair.gap) { current = null; continue; }
    // Staying put: the last point again, with the later time.
    if (pair.stay && current && a[0] - currentStart < stopEvery) { const end = current.at(-1); current.push([end[0], end[1], null, b[0]]); continue; }
    let line;
    if (pair.stay) { const end = current?.at(-1) ?? at(a); line = [[end[0], end[1], null, a[0]], [end[0], end[1], null, b[0]]]; }
    else if (pair.forced) {
      // Straight by choice: from where the track is (the trail point near the waypoint) to the next waypoint.
      straightened++;
      const end = current?.at(-1);
      line = [end && metres(end, at(a)) <= reach(a) ? [end[0], end[1], null, a[0]] : at(a), at(b)];
    } else if (believable(pair, pair.leg, maxKmh)) {
      line = pair.leg.coords.map(c => [c[0], c[1], null, null]);
      // A fix far from any trail (walking across a meadow): the line goes there.
      if (metres(line[0], at(a)) > reach(a)) line.unshift(at(a));
      if (metres(line.at(-1), at(b)) > reach(b)) line.push(at(b));
      line[0][3] = a[0]; line.at(-1)[3] = b[0];
    } else { guessed++; line = [at(a), at(b)]; }
    // (Not at a waypoint placed by hand: going out to it and back is the point.)
    if (current && a[3] !== 0) {
      const k = spurLength(current, line, spur);
      if (k) {
        cut++;
        current.splice(current.length - k, k);
        line = line.slice(k);
        if (!Number.isFinite(current.at(-1)[3])) current.at(-1)[3] = a[0];
      }
    }
    if (current && a[0] - currentStart < stopEvery) {
      // Usually the leg starts where the last one ended (the same trail point).
      current.push(...(metres(current.at(-1), line[0]) < 3 ? line.slice(1) : line));
    } else {
      // A new segment (a route point) starts where the previous one ended.
      if (current && metres(current.at(-1), line[0]) < 3) line[0] = [...current.at(-1)];
      else if (current) line.unshift([...current.at(-1)]);
      joined.push(current !== null); current = line; currentStart = a[0]; segments.push(current);
    }
  }
  return { segments, joined, guessed, rides, cut, straightened };
}

// --- Editing the waypoints (pure: each returns a new list) -------------------------
const copy = f => [f[0], f[1], f[2], f[3], f[4], f[5] ? 1 : 0, f[6] ? 1 : 0];
// The trip's fixes as waypoints.
export const waypointsOf = fixes => fixes.map(copy);
// Waypoint i moved by hand to (lon, lat): it keeps its time.
export function moveWaypoint(list, i, lon, lat) {
  return list.map((f, k) => k === i ? [f[0], +lon.toFixed(6), +lat.toFixed(6), 0, f[4], f[5] ? 1 : 0, f[6] ? 1 : 0] : copy(f));
}
// A waypoint added on stretch i (between waypoints i - 1 and i), `fraction`
// of the way along it: its time falls in between, and it joins its
// neighbours the way the stretch did (routed or straight).
export function insertWaypoint(list, i, lon, lat, fraction = .5) {
  const a = list[i - 1], b = list[i];
  if (!a || !b || b[5]) return list.map(copy);
  const t = Math.round(a[0] + (b[0] - a[0]) * Math.min(1, Math.max(0, fraction)));
  const time = b[0] - a[0] >= 2 ? Math.min(b[0] - 1, Math.max(a[0] + 1, t)) : t;
  const out = list.map(copy);
  out.splice(i, 0, [time, +lon.toFixed(6), +lat.toFixed(6), 0, a[4], 0, a[6] ? 1 : 0]);
  return out;
}
// Removes waypoint i (not the first or last). A pause it started moves to the
// next one; the stretch that takes its place is routed unless both were straight.
export function removeWaypoint(list, i) {
  if (i <= 0 || i >= list.length - 1) return list.map(copy);
  const out = list.map(copy), [gone] = out.splice(i, 1);
  if (gone[5]) out[i][5] = 1;
  out[i - 1][6] = out[i - 1][6] && gone[6] ? 1 : 0;
  return out;
}
// Stretch i (waypoint i - 1 to waypoint i) joined straight, or routed again.
export function setStraight(list, i, straight) {
  return list.map((f, k) => k === i - 1 ? [...copy(f).slice(0, 6), straight ? 1 : 0] : copy(f));
}
// Can stretch i be edited? Not across a pause.
export const editableStretch = (list, i) => i > 0 && i < list.length && !list[i][5];

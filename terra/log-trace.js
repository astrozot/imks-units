// The likely track between logged positions. Every two consecutive fixes are
// routed along the trails and streets, like a planned route; the routed legs
// are then joined at the trail points nearest to the fixes (not at the fixes
// themselves, which are off by a few metres), and the short spurs where a
// leg runs out to a noisy fix and back are cut. Pure functions
// (tested in Node); the routing itself is done by the route planner.
// A fix is [time ms, lon, lat, accuracy m, trip id, gap]; gap = 1 for the
// first fix after a pause (not joined to the one before).
//
// An edited trip (the route sheet's Edit) is a list of waypoints in the same
// form: the fixes, moved or with points added in between, plus a seventh
// field: straight = 1 joins the waypoint to the next one with a straight line
// instead of routing (where the map is wrong, e.g. a trail marked closed).
// Waypoints placed by hand have accuracy 0: the line joins the trail
// within 20 m of them (dropping one beside the trail means "along here"),
// and goes out to one farther off; next to a straight stretch, exactly there.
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
    // (A waypoint placed by hand is never merged into a stay: it was put there.)
    if (straight < (anchor[3] === 0 || f[3] === 0 ? 3 : noiseOf(anchor, f))) {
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
// How far a fix may be from the trail before the line goes out to it: less
// for a waypoint placed by hand (accuracy 0).
export const reach = f => f[3] === 0 ? 20 : Math.max(40, 2 * (f[3] ?? 20));
const byHand = pair => pair.a[3] === 0 || pair.b[3] === 0;

// Is a routed leg believable for this pair? Not if it would take longer than
// the time you took, or if it is a long detour (the other side of a river).
// (Next to a waypoint placed by hand the time is only interpolated: not checked.)
export function believable(pair, leg, maxKmh) { return !unbelievable(pair, leg, maxKmh); }
// Why not: 'error' (no route), 'slow' (longer than you had time for), 'detour'; or ''.
export function unbelievable(pair, leg, maxKmh) {
  if (!leg || leg.error || !leg.coords?.length) return 'error';
  const length = leg.length ?? lineMetres(leg.coords);
  if (length > 2.5 * pair.straight + 150) return 'detour';
  return !byHand(pair) && length / pair.seconds * 3.6 > maxKmh ? 'slow' : '';
}
function lineMetres(coords) { let s = 0; for (let i = 1; i < coords.length; i++) s += metres(coords[i - 1], coords[i]); return s; }

// A short excursion where a leg ends at a fix and the next starts there:
// the track runs out to the trail point nearest the fix and comes back to
// where it was (along the same way, or along another one). Such a spur is
// noise when it is short (`spur` each way), or, up to `LONG` each way, when
// the fix itself lies near where the track would go on without it (a fix
// that was matched to the wrong trail). Returns { p, q }, current[p] and
// line[q] being the same place (within 10 m) or a little apart along the way
// on (the fix within reach of the line between them): the part between is
// cut; or null.
export const LONG = 300;
const flat = (a, b) => Math.hypot((a[0] - b[0]) * 111320 * Math.cos(b[1] * Math.PI / 180), (a[1] - b[1]) * 110574);
function toSegment(x, a, b) {
  const k = 111320 * Math.cos(x[1] * Math.PI / 180), ax = (a[0] - x[0]) * k, ay = (a[1] - x[1]) * 110574, bx = (b[0] - x[0]) * k, by = (b[1] - x[1]) * 110574;
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy, t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + dx * t, ay + dy * t);
}
export function excursion(current, line, fix, spur = SPUR) {
  const back = [0], forth = [0], r = reach(fix), at = [fix[1], fix[2]];
  for (let j = current.length - 2; j >= 0 && back.at(-1) <= LONG; j--) back.push(back.at(-1) + flat(current[j], current[j + 1]));
  for (let k = 1; k < line.length - 1 && forth.at(-1) <= LONG; k++) forth.push(forth.at(-1) + flat(line[k], line[k - 1]));
  let best = null;
  for (let j = 1; j < back.length; j++) {
    const p = current.length - 1 - j;
    for (let q = 1; q < forth.length; q++) {
      const out = back[j], home = forth[q], most = Math.max(out, home);
      // Out and back about as far (a loop that starts here is not a spur).
      if (Math.min(out, home) < .3 * most || most > LONG || (best && out + home <= best.length)) continue;
      // Back where it was, or (down another way) a little farther along.
      const gap = flat(current[p], line[q]);
      if (gap > r) continue;
      // Long, farther along, or by a waypoint placed by hand: only where the
      // fix is beside the track's way on.
      if ((most > spur || gap >= 10 || fix[3] === 0) && toSegment(at, current[p], line[q]) > r) continue;
      best = { p, q, length: out + home };
    }
  }
  return best && { p: best.p, q: best.q };
}

// A routed line without the out-and-backs a router sometimes makes in the
// middle (into a side lane and straight back, a quirk of the map data): up to
// `limit` each way, coming back over the same ground (within 5 m), so
// hairpins, whose arms run side by side apart, stay. Its ends stay.
export function despike(coords, limit = 100) {
  const out = coords.slice();
  for (let i = 0; i < out.length - 2; i++) {
    let along = 0, best = -1;
    for (let j = i + 1; j < out.length && along <= 2 * limit; j++) {
      along += flat(out[j], out[j - 1]);
      // (Back past point i: between two points of the way back, not at one.)
      if (j > i + 2 && toSegment(out[i], out[j - 1], out[j]) <= 3 && retraced(out, i, j, limit)) best = j;
    }
    if (best < 0) continue;
    // Back by point i before point `best`: what lies between goes (and
    // `best` itself where it is the same point, unless it ends the line).
    out.splice(i + 1, best - i - (best < out.length - 1 && flat(out[i], out[best]) < .5 ? 0 : 1));
  }
  return out;
}
// Do points i..j go out and come back the same way (the tip within `limit`)?
function retraced(c, i, j, limit) {
  let tip = i, far = 0;
  for (let k = i + 1; k < j; k++) { const d = flat(c[i], c[k]); if (d > far) { far = d; tip = k; } }
  if (far < 5 || far > limit) return false;
  for (let k = tip + 1; k < j; k++) {
    let near = Infinity;
    for (let m = i; m < tip; m++) near = Math.min(near, toSegment(c[k], c[m], c[m + 1]));
    if (near > 5) return false;
  }
  return true;
}

// An uncertain fix (worse than ±UNCERTAIN m, not placed by hand) is left
// out when going through it is a clear detour, longer by more than twice its
// accuracy (at least 50 m), and the route that skips it still passes within
// its reach: it is noise, matched to the wrong trail. `inLeg` and `outLeg`
// are the routed legs to and from it, `across` the leg skipping it.
export const UNCERTAIN = 20;
export function skippable(fix, inLeg, outLeg, across) {
  if (!(fix[3] > UNCERTAIN) || ![inLeg, outLeg, across].every(l => l && !l.error && l.coords?.length > 1)) return false;
  const length = l => l.length ?? lineMetres(l.coords), at = [fix[1], fix[2]];
  if (length(inLeg) + length(outLeg) <= length(across) + Math.max(50, 2 * fix[3])) return false;
  let near = Infinity;
  for (let k = 1; k < across.coords.length; k++) near = Math.min(near, toSegment(at, across.coords[k - 1], across.coords[k]));
  return near <= reach(fix);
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
      line = despike(pair.leg.coords).map(c => [c[0], c[1], null, null]);
      // A fix far from any trail (walking across a meadow): the line goes there.
      if (metres(line[0], at(a)) > reach(a)) line.unshift(at(a));
      if (metres(line.at(-1), at(b)) > reach(b)) line.push(at(b));
      line[0][3] = a[0]; line.at(-1)[3] = b[0];
    } else { guessed++; line = [at(a), at(b)]; }
    if (current && current.length > 1 && line.length > 2) {
      const spurAt = excursion(current, line, a, spur);
      if (spurAt) {
        cut++;
        current.splice(spurAt.p + 1);
        line = line.slice(spurAt.q);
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

// The likely track between logged positions. Every two consecutive fixes are
// routed along the trails and streets, like a planned route; fixes that do
// not fit (the line would run out to them and back) are left out and the
// trip routed again without them (fitTrace). The routed legs are joined at
// the trail points nearest to the fixes (not at the fixes themselves, which
// are off by a few metres); nothing is cut from them. Pure functions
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
import { distance, fixesKey } from './position-log.js';

const point = (lon, lat) => [0, lon, lat];
const metres = (a, b) => distance(point(a[0], a[1]), point(b[0], b[1]));
// Fixes closer than this to the last one count as staying put (GPS jitter).
export const noiseOf = (a, b) => Math.max(20, a[3] ?? 20, b[3] ?? 20);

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

// Does the line run out and come back where a leg ends at a fix and the
// next starts there? Out to the trail point nearest the fix and back to where
// it was, along the same way or down another one a little farther along
// (then three times as long as the step it saves: a bend around a corner is
// not a spur), up to LONG each way. A sign that the fix does not fit: the
// trace then tries without it (fitTrace); nothing is cut.
export const LONG = 300;
const flat = (a, b) => Math.hypot((a[0] - b[0]) * 111320 * Math.cos(b[1] * Math.PI / 180), (a[1] - b[1]) * 110574);
function toSegment(x, a, b) {
  const k = 111320 * Math.cos(x[1] * Math.PI / 180), ax = (a[0] - x[0]) * k, ay = (a[1] - x[1]) * 110574, bx = (b[0] - x[0]) * k, by = (b[1] - x[1]) * 110574;
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy, t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + dx * t, ay + dy * t);
}
export function spurAt(into, out) {
  if (into.length < 2 || out.length < 2) return false;
  const back = [0], forth = [0];
  for (let j = into.length - 2; j >= 0 && back.at(-1) <= LONG; j--) back.push(back.at(-1) + flat(into[j], into[j + 1]));
  for (let k = 1; k < out.length && forth.at(-1) <= LONG; k++) forth.push(forth.at(-1) + flat(out[k], out[k - 1]));
  for (let j = 1; j < back.length; j++) {
    const p = into.length - 1 - j;
    for (let q = 1; q < forth.length; q++) {
      const a = back[j], b = forth[q], most = Math.max(a, b);
      // Out and back about as far (a loop that starts here is not a spur).
      if (most < 5 || most > LONG || Math.min(a, b) < .3 * most) continue;
      const gap = flat(into[p], out[q]);
      if (gap < 10 || (gap <= 40 && a + b >= 3 * gap)) return true;
    }
  }
  return false;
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

// Fitting the fixes: a fix that does not fit, routed through, makes the
// line run out and back (a spur), end away from it, or (an uncertain fix,
// worse than ±UNCERTAIN m) take a detour. Such a fix is tried without: it is
// left out when going through it is longer, by more than twice its accuracy
// (at least 20 m), than the route that skips it, and that route still passes
// within its reach (twice its accuracy, at least 40 m). Otherwise you went there: it stays. Waypoints placed
// by hand always stay.
export const UNCERTAIN = 20;
const lineOf = leg => despike(leg.coords);
export function suspicious(fix, inLeg, outLeg) {
  if (fix[3] === 0) return false;
  if (fix[3] > UNCERTAIN) return true;
  const into = lineOf(inLeg), out = lineOf(outLeg), at = [fix[1], fix[2]];
  return flat(into.at(-1), at) > reach(fix) || spurAt(into, out);
}
export function skippable(fix, inLeg, outLeg, across) {
  if (fix[3] === 0 || ![inLeg, outLeg, across].every(l => l && !l.error && l.coords?.length > 1)) return false;
  const length = l => lineMetres(lineOf(l)), at = [fix[1], fix[2]], margin = Math.max(20, 2 * (fix[3] ?? 20));
  if (length(inLeg) + length(outLeg) <= length(across) + margin) return false;
  const line = lineOf(across);
  let near = Infinity;
  for (let k = 1; k < line.length; k++) near = Math.min(near, toSegment(at, line[k - 1], line[k]));
  return near <= reach(fix);
}
// The pairs to join, after leaving out the fixes that do not fit: routed by
// `routeAll(pairs, first)` (sets `leg` on the routed pairs) and
// `routeOne(a, b)` (the leg skipping a fix), a few rounds (a fix left out
// changes its neighbours' legs). `pairs[].i` keep the fixes' own indices.
// Returns { pairs, skipped, routed } (routed: every pair routed, to keep), or
// null once `current()` is false.
export async function fitTrace(fixes, maxKmh, { routeAll, routeOne, current = () => true, rounds = 3 }) {
  const skipped = new Set(), routed = [];
  let pairs;
  for (let round = 0; ; round++) {
    const kept = fixes.map((f, k) => k).filter(k => !skipped.has(k));
    pairs = planPairs(kept.map(k => fixes[k]), maxKmh).map(p => ({ ...p, i: kept[p.i] }));
    await routeAll(pairs, round === 0);
    if (!current()) return null;
    routed.push(...pairs);
    if (round >= rounds) break;
    const drop = [];
    for (let n = 1; n < kept.length - 1; n++) {
      const k = kept[n], f = fixes[k], into = pairs.find(p => p.i === k), out = pairs.find(p => p.i === kept[n + 1]);
      // (Not two neighbours in one round: each was judged with the other in place.)
      if (drop.includes(kept[n - 1]) || !into?.route || !out?.route || out.a !== f) continue;
      if (!believable(into, into.leg, maxKmh) || !believable(out, out.leg, maxKmh) || !suspicious(f, into.leg, out.leg)) continue;
      const across = await routeOne(into.a, out.b);
      if (!current()) return null;
      routed.push({ route: true, a: into.a, b: out.b, leg: across });
      if (skippable(f, into.leg, out.leg, across)) drop.push(k);
    }
    if (!drop.length) break;
    for (const k of drop) skipped.add(k);
  }
  return { pairs, skipped: [...skipped].sort((a, b) => a - b), routed };
}

// --- After an edit: only what is around it ------------------------------------------
// Tracing a whole trip again for one moved point would take long. What an edit
// can change lies between two fixes a little before and after it (`margin`
// more on each side, for they decide together which trail was walked); the
// rest is kept from the last trace ({ list, pairs, skipped }).
const sameFix = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && !a[5] === !b[5] && !a[6] === !b[6];
// The window { lo, hi, shift }: fixes lo … hi of the old list, lo … hi + shift
// of the new one; null when nothing changed.
export function editWindow(before, after, pairs, margin = 3) {
  const most = Math.min(before.length, after.length);
  let head = 0, tail = 0;
  while (head < most && sameFix(before[head], after[head])) head++;
  if (head === before.length && head === after.length) return null;
  while (tail < most - head && sameFix(before[before.length - 1 - tail], after[after.length - 1 - tail])) tail++;
  // Where the line can be taken up: fixes that ended a pair (not left out, not a stay).
  const clean = [0, ...pairs.filter(p => !p.stay).map(p => p.i)];
  const left = clean.filter(i => i < head), right = clean.filter(i => i >= before.length - tail);
  return { lo: left.at(-1 - margin) ?? 0, hi: right[margin] ?? before.length - 1, shift: after.length - before.length };
}
// The last trace's pairs with those of the window in place of its own; null
// when they do not join (the window ends staying put): then all is traced.
export function joinWindow(last, { lo, hi, shift }, part) {
  if (last.pairs.some(p => p.i > hi) && (!part.pairs.length || part.pairs.at(-1).stay || part.pairs.at(-1).i !== hi + shift - lo)) return null;
  const left = last.pairs.filter(p => p.i <= lo), right = last.pairs.filter(p => p.i > hi).map(p => ({ ...p, i: p.i + shift })), middle = part.pairs.map(p => ({ ...p, i: p.i + lo }));
  // The legs meet at a trail point: where the window chose another one than
  // before, its next pair (if it is an old one) is kept as it was.
  const meet = (p, q) => !p?.route || !q?.route || !p.leg?.coords || !q.leg?.coords || metres(p.leg.coords.at(-1), q.leg.coords[0]) < 3;
  const old = (p, by) => { const o = last.pairs.find(o => o.i === p.i - by); return o?.route && p.route && o.leg?.coords && sameFix(o.a, p.a) && sameFix(o.b, p.b) ? { ...o, i: p.i } : null; };
  for (let k = 0, before = left.at(-1); k < middle.length; k++) {
    if (meet(before, middle[k])) { for (let j = 0; j < k; j++) middle[j] = old(middle[j], 0); break; }
    if (!(before = old(middle[k], 0))) break;
  }
  for (let k = middle.length - 1, next = right[0]; k >= 0; k--) {
    if (meet(middle[k], next)) { for (let j = middle.length - 1; j > k; j--) middle[j] = old(middle[j], shift); break; }
    if (!(next = old(middle[k], shift))) break;
  }
  const skipped = [...last.skipped.filter(i => i <= lo), ...part.skipped.map(i => i + lo), ...last.skipped.filter(i => i > hi).map(i => i + shift)];
  return { pairs: [...left, ...middle, ...right], skipped };
}
// The pairs of a trip traced before: from its kept legs ({ from, to, coords }),
// or null when one is missing.
export function pairsFromLegs(fixes, skipped, legs, maxKmh) {
  const out = new Set(skipped), kept = fixes.map((f, k) => k).filter(k => !out.has(k)), ends = (a, b) => `${a[0]},${a[1]},${b[0]},${b[1]}`;
  const known = new Map(legs.map(l => [ends(l.from, l.to), l]));
  const pairs = planPairs(kept.map(k => fixes[k]), maxKmh).map(p => ({ ...p, i: kept[p.i] }));
  for (const p of pairs) if (p.route) { const leg = known.get(ends([p.a[1], p.a[2]], [p.b[1], p.b[2]])); if (!leg) return null; p.leg = { ...leg, length: leg.length ?? lineMetres(leg.coords) }; }
  return pairs;
}
// Where a track ([lon, lat, ele, time] segments, times only at the fixes) was
// at `time`: [lon, lat], or null outside its times.
export function placeOnTrack(segments, time) {
  for (const s of segments) {
    let a = -1;
    for (let b = 0; b < s.length; b++) {
      if (!Number.isFinite(s[b][3])) continue;
      if (a >= 0 && s[a][3] <= time && time <= s[b][3]) {
        const line = s.slice(a, b + 1), total = lineMetres(line);
        let left = total * (time - s[a][3]) / Math.max(1, s[b][3] - s[a][3]);
        for (let i = 1; i < line.length; i++) {
          const d = metres(line[i - 1], line[i]);
          if (left <= d && d > 0) return [0, 1].map(c => line[i - 1][c] + (line[i][c] - line[i - 1][c]) * left / d);
          left -= d;
        }
        return line.at(-1).slice(0, 2);
      }
      a = b;
    }
  }
  return null;
}

// Joins the pairs (with `leg` set on the routed ones) into track segments of
// [lon, lat, ele, time] points: a new segment every `stopEvery` ms (a route
// point), `joined[i]` = segment i continues segment i - 1. Rides and pauses
// end a segment without joining.
export function assemble(pairs, maxKmh, { stopEvery = 600000 } = {}) {
  const segments = [], joined = [];
  let current = null, currentStart = 0, guessed = 0, rides = 0, straightened = 0;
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
  return { segments, joined, guessed, rides, straightened };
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
// An edit made while the trip was still recorded, carried on as it grew:
// `waypoints` were edited from the trip's first n fixes (`key`: fixesKey of
// them, `prior`: of the first n − 1), `fixes` are the trip now. Returns the
// edited waypoints followed by the fixes taken since, or null when the trip
// changed otherwise (split, or points removed). The last fix may since have
// been replaced by a more accurate one (addFix, 'improved'): the last
// waypoint then follows it, unless it was moved by hand.
export function extendWaypoints({ key, prior, waypoints }, fixes) {
  if (!Array.isArray(waypoints) || waypoints.length < 2 || typeof key !== 'string') return null;
  const n = parseInt(key, 10);
  if (!(n >= 2) || fixes.length < n) return null;
  const out = waypoints.map(copy), since = fixes.slice(n).map(copy);
  if (fixesKey(fixes.slice(0, n)) === key) return [...out, ...since];
  if (!prior || fixesKey(fixes.slice(0, n - 1)) !== prior) return null;
  const last = out.at(-1), now = fixes[n - 1];
  if (last[3] !== 0) out[out.length - 1] = [...copy(now).slice(0, 6), last[6]];
  return [...out, ...since];
}

// The track recorder's log: fixes with their times, taken only while Terra is
// open and a trip is being recorded (never in the background). The route
// planner rebuilds the likely track between them along the trails
// (log-trace.js). Pure functions (tested in Node).
// An entry is [time ms, lon, lat, accuracy m, trip id, gap]: the trip id is
// the time the trip was started; gap = 1 on the first fix after a pause.
export const LOG_LIMIT = 20000;
// Fixes less accurate than this are never logged: they are Wi-Fi or cell
// positions, not GPS (uncertain GPS fixes are logged with their accuracy;
// the trace treats them loosely, log-trace.js).
export const WORST_ACCURACY = 50;
// When a point is due, the fixes of the next SETTLE_SECONDS are watched and
// the best is logged: at once if it is this good.
export const GOOD_ACCURACY = 10, SETTLE_SECONDS = 15;
// While Terra is open: a fix every MOVING_EVERY s when you have moved, every STILL_EVERY s when not.
export const MOVING_EVERY = 120, STILL_EVERY = 900;
// While you follow a route the position is taken every half minute anyway, and
// each is kept when you have moved (`dense`), except the ones that tell nothing
// new: on the straight line between their neighbours, those not over
// MOVING_EVERY apart. So bends are kept and straight stretches stay short.
export const DENSE_EVERY = 25;
// How far (m) b is from the straight line between a and c.
function aside(a, b, c) {
  const k = Math.cos(b[2] * RAD), m = RAD * 6371008.8, ax = (a[1] - b[1]) * k * m, ay = (a[2] - b[2]) * m, dx = (c[1] - a[1]) * k * m, dy = (c[2] - a[2]) * m;
  const l2 = dx * dx + dy * dy, f = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return Math.hypot(ax + dx * f, ay + dy * f);
}
const RAD = Math.PI / 180;
export function distance(a, b) {
  const p = a[2] * RAD, q = b[2] * RAD, h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2;
  return 12742017.6 * Math.asin(Math.sqrt(Math.min(1, h)));
}
// Was the last point off? `a`, `b`, `c`: the point before it, the last one, a
// new fix, no less accurate. It was if getting from it to where you are now
// would have been too fast for a walk (beyond what both fixes are uncertain
// by), while the way from `a` straight to `c` is not, and is less than half as long.
const TOO_FAST = 3;
export function wasOff(a, b, c) {
  const seconds = (c[0] - b[0]) / 1000, uncertain = (b[3] ?? 30) + (c[3] ?? 30);
  if (!(seconds <= 120) || !((c[3] ?? 99) <= (b[3] ?? 50))) return false;
  const ab = distance(a, b), bc = distance(b, c), ac = distance(a, c);
  return bc > TOO_FAST * seconds + uncertain && ac <= TOO_FAST * (c[0] - a[0]) / 1000 && ab + bc > 2 * ac && ab + bc - ac > Math.max(40, uncertain);
}
const validEntry = e => Array.isArray(e) && e.length >= 3 && e.slice(0, 3).every(Number.isFinite) && Math.abs(e[1]) <= 180 && Math.abs(e[2]) <= 90;
// Entries from before trips were recorded explicitly get one trip per day,
// split where no fix was taken for `gapHours`.
export function validLog(value, { gapHours = 4, dayOf = t => new Date(t).toDateString() } = {}) {
  if (!Array.isArray(value)) return [];
  const list = value.filter(validEntry).map(e => [Math.round(e[0]), +e[1].toFixed(6), +e[2].toFixed(6), Number.isFinite(e[3]) ? Math.round(e[3]) : null, Number.isFinite(e[4]) ? e[4] : null, e[5] ? 1 : 0]).sort((a, b) => a[0] - b[0]).slice(-LOG_LIMIT);
  let trip = null, last = null;
  for (const e of list) {
    if (e[4] !== null) { last = e; continue; }
    if (!(last && last[4] === trip && dayOf(e[0]) === dayOf(last[0]) && e[0] - last[0] <= gapHours * 3600000)) trip = e[0];
    e[4] = trip; last = e;
  }
  return list;
}

// Adds one fix ({ time, lon, lat, accuracy }) to `trip` and says what
// happened: 'added', 'improved' (a clearly better fix replaced one taken
// moments before), or why it was left out ('inaccurate', 'same', 'recent',
// 'old'), with `moved` (m) and `seconds` since the last fix. ('improved' also
// when the last point turns out to have been off, wasOff: the new fix takes its
// place.) `explicit`: you asked for your position (or reopened Terra): logged once you have moved
// beyond the GPS noise or a minute has passed; otherwise a fix every two
// minutes when you move, every quarter of an hour when you do not. `gap`: the
// first fix after a pause. `dense`: see DENSE_EVERY; `keep`: the time of a fix
// you asked for, never left out.
export function addFix(log, fix, { explicit = false, trip = null, gap = false, dense = false, keep = null } = {}) {
  const entry = [Math.round(fix.time), +fix.lon.toFixed(6), +fix.lat.toFixed(6), Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : null, trip ?? Math.round(fix.time), gap ? 1 : 0];
  if (!validEntry(entry)) return { log, result: 'invalid' };
  if (!(entry[3] <= WORST_ACCURACY)) return { log, result: 'inaccurate', accuracy: entry[3] };
  const last = log.at(-1), sameTrip = last && last[4] === entry[4];
  if (last && entry[0] < last[0]) return { log, result: 'old' };
  if (sameTrip && !gap) {
    const seconds = (entry[0] - last[0]) / 1000, moved = distance(last, entry), noise = Math.max(25, entry[3], last[3] ?? 0), before = log.at(-2);
    if (!last[5] && last[0] !== keep && before?.[4] === entry[4] && wasOff(before, last, entry)) return { log: [...log.slice(0, -1), entry], result: 'improved', moved, seconds, noise };
    if (seconds < 60 && moved < noise) {
      if (Number.isFinite(last[3]) && entry[3] < last[3] * .7) return { log: [...log.slice(0, -1), [...entry.slice(0, 5), last[5]]], result: 'improved', moved, seconds, noise };
      return { log, result: 'same', moved, seconds, noise };
    }
    if (!explicit && seconds < STILL_EVERY && !(seconds >= (dense ? DENSE_EVERY : MOVING_EVERY) && moved > noise)) return { log, result: 'recent', moved, seconds, noise };
    if (dense && !last[5] && last[0] !== keep && before?.[4] === entry[4] && entry[0] - before[0] <= MOVING_EVERY * 1000 && aside(before, last, entry) <= Math.min(15, Math.max(8, last[3] ?? 0))) return { log: [...log.slice(0, -1), entry], result: 'added' };
  }
  return { log: [...log, entry].slice(-LOG_LIMIT), result: 'added' };
}

// Waiting for a well determined position once a point is due: `waiting` is
// { since, best } (null to start), `fix` the new { time, accuracy, ... } (or
// null: time has passed), `now` ms. Returns { take, waiting }: the fix to log
// (the best seen; at once within GOOD_ACCURACY, after SETTLE_SECONDS within
// WORST_ACCURACY), or what to keep waiting with. A best older than a minute
// is forgotten (you have moved on).
export function settle(waiting, fix, now) {
  let best = waiting?.best && now - waiting.best.time <= 60000 ? waiting.best : null;
  if (fix && Number.isFinite(fix.accuracy) && !(best && best.accuracy <= fix.accuracy)) best = fix;
  const since = waiting?.since ?? now;
  if (best && best.accuracy <= GOOD_ACCURACY) return { take: best, waiting: null };
  if (best && best.accuracy <= WORST_ACCURACY && now - since >= SETTLE_SECONDS * 1000) return { take: best, waiting: null };
  return { take: null, waiting: { since, best } };
}

// Trips: the fixes with the same trip id, oldest first. `paused`: the time
// (ms) between the last fix before each pause and the first one after it.
export function trips(log) {
  const out = [], byId = new Map();
  for (const e of log) {
    let trip = byId.get(e[4]);
    if (!trip) { trip = { id: e[4], start: e[0], end: e[0], fixes: [], pauses: 0, paused: 0 }; byId.set(e[4], trip); out.push(trip); }
    if (e[5] && trip.fixes.length) { trip.pauses++; trip.paused += e[0] - trip.end; }
    trip.fixes.push(e); trip.end = e[0];
  }
  for (const trip of out) {
    let span = 0;
    for (let i = 1; i < trip.fixes.length; i++) if (!trip.fixes[i][5]) span += distance(trip.fixes[i - 1], trip.fixes[i]);
    trip.straight = span;
  }
  return out.sort((a, b) => a.start - b.start);
}
// A short key for a trip's fixes (times, places, pauses): changes when the
// trip is joined, split, grows or a fix is improved. FNV-1a, 32 bits.
export function fixesKey(fixes) {
  let h = 0x811c9dc5;
  for (const e of fixes) for (const c of `${e[0]},${e[1]},${e[2]},${e[5] ? 1 : 0};`) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${fixes.length}:${h.toString(36)}`;
}
export function removeTrip(log, trip) { return log.filter(e => e[4] !== trip.id); }
// Joins `later` onto `earlier` (the time between them becomes a pause).
export function joinTrips(log, earlier, later) {
  return log.map(e => e[4] === later.id ? [...e.slice(0, 4), earlier.id, e[0] === later.start ? 1 : e[5]] : e);
}
// Splits a trip before the fix taken at `time`: from there on, a new trip.
export function splitTrip(log, trip, time) {
  return log.map(e => e[4] === trip.id && e[0] >= time ? [...e.slice(0, 4), time, e[0] === time ? 0 : e[5]] : e);
}

// --- Where and when a stretch ended ------------------------------------------------
// The fix that ends a stretch: where you were when you paused or stopped, at
// that time (`at`), though it was found a little later. It takes the place of
// one taken in the same place less than a minute before (unless that one began the stretch).
export function closeTrip(log, trip, fix, at, gap = false) {
  const entry = [Math.round(at), +fix.lon.toFixed(6), +fix.lat.toFixed(6), Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : null, trip, gap ? 1 : 0];
  if (!validEntry(entry) || !(entry[3] <= WORST_ACCURACY)) return log;
  const last = log.at(-1), same = last?.[4] === trip;
  if (last && entry[0] <= last[0]) return log;
  if (same && !gap && distance(last, entry) < Math.max(25, entry[3], last[3] ?? 0)) {
    // (The better of the two positions of the same place.)
    if ((last[3] ?? 99) < entry[3]) entry.splice(1, 3, last[1], last[2], last[3]);
    if (entry[0] - last[0] < 60000 && !last[5] && log.at(-2)?.[4] === trip) return [...log.slice(0, -1), entry];
  }
  return [...log, entry].slice(-LOG_LIMIT);
}
// The first and last fix of the stretch between pauses that fix i is in.
function stretchAt(fixes, i) {
  let from = i, to = i;
  while (from > 0 && !fixes[from][5]) from--;
  while (to + 1 < fixes.length && !fixes[to + 1][5]) to++;
  return [from, to];
}
// When a trip was paused, resumed and stopped: { kind, n, i, time }, `i` the
// fix it is known by (the last before, or the first after), `n` counting the
// events of one kind. `state`: 'on' (still recorded), 'paused' or 'off'.
export function tripEvents(fixes, state = 'off') {
  const out = [];
  let n = 0;
  for (let i = 1; i < fixes.length; i++) if (fixes[i][5]) { out.push({ kind: 'pause', n, i: i - 1, time: fixes[i - 1][0] }, { kind: 'resume', n, i, time: fixes[i][0] }); n++; }
  if (state !== 'on' && fixes.length) out.push({ kind: state === 'paused' ? 'pause' : 'stop', n: state === 'paused' ? n : 0, i: fixes.length - 1, time: fixes.at(-1)[0] });
  return out;
}
// Between which times (ms) an event can be moved: within its own stretch and
// the pause beside it. `until`: the latest for the end of the trip.
export function eventRange(fixes, { kind, i }, until = Infinity) {
  const [from, to] = stretchAt(fixes, i);
  if (kind === 'resume') return [fixes[i - 1][0], Math.max(fixes[i][0], fixes[to][0] - 1000)];
  return [Math.min(fixes[i][0], fixes[from][0] + 1000), i + 1 < fixes.length ? fixes[i + 1][0] - 1000 : Math.max(until, fixes[i][0])];
}
const samePlace = (a, b) => a[1] === b[1] && a[2] === b[2];
// The fixes (or an edited trip's waypoints) with one of their events moved to
// `time`, or null when it cannot be. Paused or stopped earlier: what was
// recorded since goes, and the stretch ends where you were then (`place`,
// [lon, lat], when known; else on the straight line between the fixes
// around). Resumed earlier: you set off from where you had paused.
export function moveEvent(fixes, event, time, place = null, until = Infinity) {
  time = Math.round(time);
  const { kind, i } = event, [low, high] = eventRange(fixes, event, until);
  if (!(time >= low && time <= high)) return null;
  const list = fixes.map(f => f.slice()), [from, to] = stretchAt(fixes, i), width = fixes[i].length;
  if (time === fixes[i][0]) return list;
  // Between fixes a and b, at `time`.
  const between = (a, b) => {
    const f = (time - a[0]) / Math.max(1, b[0] - a[0]), at = place ?? [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    const known = Math.max(20, a[3] ?? 20, b[3] ?? 20), entry = [time, +at[0].toFixed(6), +at[1].toFixed(6), place ? Math.min(WORST_ACCURACY, known) : Math.min(WORST_ACCURACY, Math.max(known, Math.round(distance(a, b) / 4))), a[4], 0];
    return width > 6 ? [...entry, 0] : entry;
  };
  const stay = (f, gap) => { const entry = f.slice(); entry[0] = time; entry[5] = gap; if (width > 6) entry[6] = 0; return entry; };
  if (kind !== 'resume') {
    if (time > fixes[i][0]) {
      if (i > from && samePlace(fixes[i], fixes[i - 1])) list[i][0] = time; else list.splice(i + 1, 0, stay(fixes[i], 0));
      return list;
    }
    let k = i; while (k > from && fixes[k][0] > time) k--;
    list.splice(k + 1, i - k, ...(fixes[k][0] === time ? [] : [between(fixes[k], fixes[k + 1])]));
    return list;
  }
  if (time > fixes[i][0]) {
    let k = i; while (k < to && fixes[k + 1][0] <= time) k++;
    if (fixes[k][0] === time) { list[k][5] = 1; list.splice(i, k - i); } else { const entry = between(fixes[k], fixes[k + 1]); entry[5] = 1; list.splice(i, k - i + 1, entry); }
    return list;
  }
  // (Back to when it was paused: no pause at all.)
  if (time <= fixes[i - 1][0]) { list[i][5] = 0; if (samePlace(fixes[i], fixes[i - 1]) && fixes[i][0] - time < 1000) list.splice(i, 1); return list; }
  if (samePlace(fixes[i], fixes[i - 1])) { list[i][0] = time; return list; }
  list[i][5] = 0; list.splice(i, 0, stay(fixes[i - 1], 1));
  return list;
}
// A trip's fixes replaced in the log.
export const replaceTrip = (log, id, fixes) => [...log.filter(e => e[4] !== id), ...fixes].sort((a, b) => a[0] - b[0]);
// Since when (ms) you had not moved when a stretch ended at fix i; null when
// that is less than `least` before. (Standing still, a fix comes only every
// quarter of an hour, so few tell it.)
export function stillSince(fixes, i = fixes.length - 1, least = 180000) {
  if (!fixes.length) return null;
  const last = fixes[i], [from] = stretchAt(fixes, i);
  let k = i;
  while (k > from && distance(fixes[k - 1], last) <= Math.max(30, fixes[k - 1][3] ?? 0, last[3] ?? 0)) k--;
  return k > from && last[0] - fixes[k][0] >= least ? fixes[k][0] : null;
}

// GPX of the logged fixes themselves (one track segment per trip, with times).
export function logGpx(list, name = 'Terra position log') {
  const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const seg = trip => `  <trkseg>\n${trip.fixes.map(e => `      <trkpt lat="${e[2].toFixed(6)}" lon="${e[1].toFixed(6)}"><time>${new Date(e[0]).toISOString()}</time>${Number.isFinite(e[3]) ? `<hdop>${(e[3] / 5).toFixed(1)}</hdop>` : ''}</trkpt>`).join('\n')}\n  </trkseg>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Terra" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${esc(name)}</name></metadata>\n  <trk><name>${esc(name)}</name>${list.map(seg).join('')}</trk>\n</gpx>\n`;
}

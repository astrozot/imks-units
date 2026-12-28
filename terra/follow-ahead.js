// What lies ahead while you follow a route: how fast you are really going
// (breaks included), whether you arrive before sunset, the weather you will
// meet, and how often the position is needed. Pure (tested in Node);
// follow-ui.js shows and says it.
import { sunPosition } from './sun.js';
import { evaluateRoute } from './route-weather.js';
import { leadOf } from './follow.js';

const MINUTE = 60e3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Real time over planned time since you joined the route (`began`: { time (ms),
// at }). It starts from the plan and trusts your own pace more as you go on.
export function paceFactor(follower, began, now) {
  if (!began || !follower.last) return 1;
  const total = follower.sampleAt(follower.length).t, trust = clamp(total / 3, 900, 3600);
  const real = Math.max(0, now - began.time) / 1000, planned = Math.max(0, follower.sampleAt(follower.last.at).t - follower.sampleAt(began.at).t);
  return clamp((real + trust) / (planned + trust), .6, 3);
}

// The next sunset (ms) at a place, on a flat horizon; null when the Sun is
// down now or does not set within a day. (sunPosition includes refraction:
// the Sun's upper edge goes when its centre is a quarter of a degree below.)
export function nextSunset(now, lat, lon) {
  const up = ms => sunPosition(new Date(ms), lat, lon).alt > -.267;
  if (!up(now)) return null;
  let a = now, b = now;
  while (up(b)) { a = b; b += 10 * MINUTE; if (b > now + 24 * 60 * MINUTE) return null; }
  while (b - a > MINUTE / 4) { const mid = (a + b) / 2; if (up(mid)) a = mid; else b = mid; }
  return a;
}

// The weather worth a warning on the way (route-weather.js: hazardsOf).
const WORTH = new Set(['thunder', 'rain', 'snow', 'ice', 'wind']), LATE = 5 * MINUTE;

// points, forecasts: routePoints() of the whole route and their forecasts (or
// null). → [{ key: 'dark', sunset, arrival, late, turnBack } | { key, time,
// severity, fetched }], the weather in the order you meet it.
export function lookAhead(follower, { began, now, points = [], forecasts = null, mode = 'hike' }) {
  const out = [], at = follower.last?.at ?? 0, factor = paceFactor(follower, began, now), here = follower.sampleAt(at).t;
  const end = follower.samples.at(-1), arrival = now + (end.t - here) * factor * 1000;
  const sunset = Number.isFinite(end.lat) ? nextSunset(now, end.lat, end.lon) : null;
  if (sunset !== null && arrival - sunset >= LATE) {
    // Back the way you came takes about as long as coming: the last moment to
    // turn around and be at the start by sunset (when that is where you began).
    const turn = ((sunset - now) / 1000 / factor + here) / 2, time = now + (turn - here) * factor * 1000;
    out.push({ key: 'dark', sunset, arrival, late: arrival - sunset, turnBack: began && began.at < 300 && time > now + 5 * MINUTE ? time : null });
  }
  if (forecasts && points.length) {
    // Where you are now has the weather of the nearest point.
    let near = 0; points.forEach((p, k) => { if (Math.abs(p.at - at) < Math.abs(points[near].at - at)) near = k; });
    const ahead = points.map((p, k) => k).filter(k => points[k].at > at + 50), list = [near, ...ahead];
    const { rows } = evaluateRoute(list.map((k, i) => ({ ...points[k], t: i ? (points[k].t - here) * factor : 0 })), list.map(k => forecasts[k]), now, { mode });
    const seen = new Map();
    rows.forEach((row, i) => { for (const [key, severity] of row.hazards) {
      if (!WORTH.has(key) || severity < 2) continue;
      const known = seen.get(key);
      if (known) known.severity = Math.max(known.severity, severity);
      else seen.set(key, { key, time: row.time, severity, fetched: forecasts[list[i]]?.fetched ?? null });
    } });
    out.push(...[...seen.values()].sort((a, b) => a.time - b.time));
  }
  return out;
}

// Whether a warning is news after what was told of the same kind: only when
// it got clearly worse (later after sunset; sooner or stronger weather).
export function isNews(warning, told) {
  if (!told) return true;
  return warning.key === 'dark' ? warning.late > told.late + 30 * MINUTE : warning.severity > told.severity || warning.time < told.time - 45 * MINUTE;
}

// Avalanche terrain on the way (`list`: avalanche.js's stretches { from, to,
// cls }), for where you are along the route. `told`: the stretches told so far
// (added to here). → { risk, distance (0: in it), news } or null. Told once
// ahead of each, and again only where it gets worse; one that begins soon after
// one already told (within RISK_JOIN m) is taken as the same.
export const RISK_AHEAD = 150, RISK_MARGIN = 20;
const RISK_JOIN = 200;
export function riskAhead(list, at, told) {
  const risk = (list || []).filter(s => at <= s.to + RISK_MARGIN && s.from - RISK_MARGIN - at <= RISK_AHEAD)
    .sort((a, b) => (a.from > at) - (b.from > at) || b.cls - a.cls || a.from - b.from)[0];
  if (!risk) return null;
  const same = told.find(s => s.cls >= risk.cls && risk.from <= s.to + RISK_JOIN && risk.to >= s.from - RISK_JOIN);
  if (same) { same.from = Math.min(same.from, risk.from); same.to = Math.max(same.to, risk.to); } else told.push({ from: risk.from, to: risk.to, cls: risk.cls });
  return { risk, distance: Math.max(0, risk.from - RISK_MARGIN - at), news: !same };
}

// How long the position can wait (ms; 0: not at all). Half a minute is enough
// on the way; near a turn, near the end, near the route when you are off it,
// and while Terra makes sure that you have left it, each position counts.
export const SELDOM = 30000;
export function positionEvery(follower, guide = null, { speed = null, mode = 'hike' } = {}) {
  const state = follower.state;
  if (!state || follower.offSince && !follower.off) return 0;
  // (A bicycle may go faster than it just did.)
  const v = mode === 'bike' ? clamp(speed || 0, 6, 15) : 1.4, margin = leadOf(mode, v) + v * 45;
  const s = state.phase === 'off' && guide?.state ? guide.state : state;
  const distance = s.phase === 'off' || s.phase === 'approach' ? s.away : Math.min(s.next?.distance ?? Infinity, s.left.distance);
  return distance <= margin ? 0 : SELDOM;
}

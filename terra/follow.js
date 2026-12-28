// Following a route: where you are along it, what is left, the next turn, and
// when to say something. Pure (no page, no clock of its own): follow-ui.js
// feeds it the fixes; tested in Node.
import { climb, haversine } from './route-profile.js';
import { routeLine, bearing } from './follow-turns.js';

const RAD = Math.PI / 180, M = RAD * 6371008.8;
// How far from the line (m, besides the fix's own uncertainty) counts as off
// the route: a planned route, an imported track (drawn less exactly), and a
// leg you joined straight, which no path follows.
const OFF = { route: 35, file: 45, straight: 150 };
// Off the route only after this many fixes over this long, never on a single
// bad one, and never from a fix worse than WEAK.
const OFF_FIXES = 3, OFF_SECONDS = 10, WEAK = 60;
const BACK = 100;
// Turns are told twice: when they come near, and at the turn itself (within
// NOW m), unless the first time was already within SOON m of it.
const NOW = 15, SOON = 40;
// How far before a turn it is told first (m): on foot always the same (the
// speed of a position is unreliable at a walk), by bicycle 20 s ahead.
export const leadOf = (mode, speed) => mode === 'bike' ? Math.max(80, Math.min(200, (speed > 0 ? speed : 4) * 20)) : 80;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Follower {
  // route: { parts: [{ coords, straight, gap }], samples: [{ at, ele, t }], file };
  // `at`: where along it you were (going on after a restart).
  constructor(route, { turns = [], at = null, place = null } = {}) {
    this.line = routeLine(route.parts); this.samples = route.samples; this.length = this.line.length;
    this.mode = route.mode;
    this.base = route.file ? OFF.file : OFF.route;
    this.last = Number.isFinite(at) ? { at: clamp(at, 0, this.length), place } : null;
    this.started = this.last !== null; this.off = false; this.offSince = null; this.arrived = false;
    this.peak = this.last?.at ?? 0; this.warnedBack = false; this.announced = new Map(); this.state = null;
    // On a way back to the route, which may lead away from it first: not told then.
    this.guided = false;
    this.setTurns(turns);
  }
  setTurns(turns) { this.turns = turns; this.announced.clear(); this.refresh(); }
  // The turns or the times changed since the last fix.
  refresh() { if (this.state) this.state = { ...this.state, ...this.#ahead().shown }; }
  // What is left and the next turn, from where you are.
  #ahead() {
    const at = this.started ? this.last.at : 0, index = this.started ? this.turns.findIndex(t => t.at > at - 5) : -1, turn = index < 0 ? null : this.turns[index], then = turn && this.turns[index + 1];
    return { index, shown: { at, left: this.between(at, this.length), next: turn && { ...turn, ...this.between(at, turn.at), then: then && then.at - turn.at < 40 ? then : null } } };
  }

  // Where a place is on the line: of all its nearest passages, the one that
  // fits where you were (a loop, or the same path there and back).
  locate(place, accuracy) {
    const { points, at, gap, straight } = this.line, kx = M * Math.cos(place[1] * RAD), near = [];
    let least = Infinity;
    for (let k = 1; k < points.length; k++) {
      if (gap[k]) { near.push(null); continue; }
      const ax = (points[k - 1][0] - place[0]) * kx, ay = (points[k - 1][1] - place[1]) * M, dx = (points[k][0] - points[k - 1][0]) * kx, dy = (points[k][1] - points[k - 1][1]) * M;
      const l2 = dx * dx + dy * dy, f = l2 ? clamp(-(ax * dx + ay * dy) / l2, 0, 1) : 0, d = Math.hypot(ax + dx * f, ay + dy * f);
      least = Math.min(least, d); near.push({ d, at: at[k - 1] + (at[k] - at[k - 1]) * f, k, f });
    }
    const sigma = Math.max(8, accuracy), reach = least + Math.max(20, 2 * accuracy);
    const moved = this.last?.place ? haversine(this.last.place, place) : Infinity, slack = 15 + accuracy;
    let best = null;
    near.forEach((c, i) => {
      // At an end of its segment, where the next segment gets nearer, it is no
      // passage of its own; within it, it is one (the way back over the way out).
      if (!c || c.d > reach || c.f === 0 && near[i - 1]?.d < c.d || c.f === 1 && near[i + 1]?.d < c.d) return;
      let score = (c.d / sigma) ** 2;
      if (this.last) {
        const jump = c.at - this.last.at, excess = Math.max(0, jump - moved * 1.5 - slack, -jump - moved * 1.5 - slack);
        score += Math.min(9, (excess / 50) ** 2) + (excess ? Math.min(1, excess / this.length) : 0) + (jump < 0 ? .5 : 0);
      } else score += 3 * c.at / this.length;
      if (!best || score < best.score) best = { ...c, score };
    });
    const a = points[best.k - 1], b = points[best.k];
    return { d: best.d, at: best.at, straight: straight[best.k], point: [a[0] + (b[0] - a[0]) * best.f, a[1] + (b[1] - a[1]) * best.f] };
  }

  // Distance, climb and time (s) between two places along the route.
  between(from, to) {
    const s = this.samples, inside = s.filter(p => p.at > from && p.at < to), a = this.sampleAt(from), b = this.sampleAt(to);
    const heights = [a, ...inside, b].map(p => p.ele), known = heights.every(Number.isFinite), { up, down } = known ? climb(heights) : { up: null, down: null };
    return { distance: Math.max(0, to - from), up, down, seconds: Math.max(0, b.t - a.t) };
  }
  sampleAt(at) {
    const s = this.samples; let lo = 0, hi = s.length - 1;
    if (at <= s[0].at) return s[0];
    if (at >= s[hi].at) return s[hi];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid].at <= at) lo = mid; else hi = mid; }
    const a = s[lo], b = s[hi], f = b.at > a.at ? (at - a.at) / (b.at - a.at) : 0;
    const mix = (x, y) => Number.isFinite(x) && Number.isFinite(y) ? x + (y - x) * f : null;
    return { at, ele: mix(a.ele, b.ele), t: mix(a.t, b.t) ?? 0 };
  }

  // A fix: place [lon, lat], accuracy (m), time (ms), speed (m/s or null) →
  // { state, events }. Events: joined, turn, off, further, on, back, arrived.
  fix(place, accuracy, time, speed = null) {
    const events = []; accuracy = Number.isFinite(accuracy) ? accuracy : 30;
    if (this.arrived) return { state: this.state, events };
    const weak = accuracy > WEAK, hit = this.locate(place, Math.min(accuracy, WEAK));
    // Where recording stopped and started again, the way between is not known.
    const inGap = this.last && this.line.gap.some((g, k) => g && Math.abs(this.line.at[k] - this.last.at) < 100);
    const limit = (hit.straight ? OFF.straight : this.base) + Math.min(accuracy, 40), on = hit.d <= limit;
    if (!this.started) {
      if (on && !weak) { this.started = true; this.last = { at: hit.at, place }; this.peak = hit.at; events.push({ type: 'joined' }); }
    } else if (on && !(this.off && hit.d > .7 * limit)) {
      if (this.off) { events.push({ type: 'on' }); this.peak = hit.at; this.warnedBack = false; }
      this.off = false; this.offSince = null;
      this.last = { at: hit.at, place };
      this.#direction(hit.at, accuracy, events);
    } else if (!this.off) {
      if (!weak && !inGap) {
        this.offSince ||= { time, fixes: 0 }; this.offSince.fixes++;
        if (this.offSince.fixes >= OFF_FIXES && time - this.offSince.time >= OFF_SECONDS * 1000) { this.off = true; this.told = { d: hit.d, time }; events.push({ type: 'off', distance: hit.d }); }
      }
    } else if (this.guided) { this.told = { d: hit.d, time }; }
    else if (!weak && hit.d > this.told.d + 50 && time - this.told.time > 60000) { this.told = { d: hit.d, time }; events.push({ type: 'further', distance: hit.d }); }

    const { index, shown } = this.#ahead(), { at, left, next } = shown;
    this.state = { phase: !this.started ? 'approach' : this.off ? 'off' : 'on', ...shown, away: hit.d, point: hit.point, direction: bearing(place, hit.point), weak, place };
    if (this.started && !this.off) {
      // (Again if you come back to it.) announced: turn → told at the turn too?
      const lead = leadOf(this.mode, speed);
      for (const i of this.announced.keys()) if (this.turns[i].at > at + lead + 100) this.announced.delete(i);
      if (on && next && next.distance <= lead && !this.announced.has(index)) {
        this.announced.set(index, next.distance <= SOON); if (next.then) this.announced.set(index + 1, false);
        events.push({ type: 'turn', turn: next });
      } else if (on && !weak && next && next.distance <= NOW && !this.announced.get(index)) {
        this.announced.set(index, true); events.push({ type: 'turn', turn: next, now: true });
      }
      if (on && left.distance <= 20 + Math.min(accuracy, 20)) { this.arrived = true; this.state.phase = 'arrived'; events.push({ type: 'arrived' }); }
    }
    return { state: this.state, events };
  }
  // Walking the route backwards: said once, until you go forwards again.
  #direction(at, accuracy, events) {
    if (this.warnedBack) { this.low = Math.min(this.low, at); if (at > this.low + 50) { this.warnedBack = false; this.peak = at; } return; }
    this.peak = Math.max(this.peak, at);
    if (this.peak - at > BACK + accuracy) { this.warnedBack = true; this.low = at; events.push({ type: 'back' }); }
  }
}

// The Sun and the Moon of a civil day at a place: rise, set, twilights and
// phase, over a level horizon or a skyline. Shared by Coelum's almanac and Aer's.
import { riseSet, horizontal, horizonRefraction, transit, moonPhase, elongation } from './astro.js';
import { refraction } from './refraction.js';
import { skyDayBounds, skyTimeInput, parseSkyInput } from './coelumtime.js';

// Include every crossing in the civil day, including 25-hour days and cases
// where the Moon sets before rising. Never borrow an event from tomorrow.
export function crossings(body, start, end, place, rising, altitude) {
  const list = [];
  for (let from = start - 0.1; from < end;) {
    const event = riseSet(body, from, place, rising, altitude);
    if (!event || event.t >= end) break;
    if (event.t >= start) list.push(event.t);
    from = event.t + 1;
  }
  return list;
}
export function dailyAlmanac(time, place, zone) {
  const [start, end] = skyDayBounds(time, zone);
  const noonTime = parseSkyInput(`${skyTimeInput(time, zone).split(' ')[0]} 12:00`, zone);
  const mid = Number.isFinite(noonTime) ? noonTime : (start + end) / 2;
  const pair = (body, altitude) => ({ rise: crossings(body, start, end, place, true, altitude), set: crossings(body, start, end, place, false, altitude) });
  const sun = pair('sun'), moon = pair('moon');
  const up = horizontal('sun', start, place).alt > -0.2666 - horizonRefraction(place[2]);
  let daylight = 0, last = start, lit = up;
  for (const e of [...sun.rise.map((t) => ({ t, up: true })), ...sun.set.map((t) => ({ t, up: false }))].sort((a, b) => a.t - b.t)) {
    if (lit) daylight += e.t - last;
    last = e.t; lit = e.up;
  }
  if (lit) daylight += end - last;
  const noon = transit('sun', start - 0.1, place[1]);
  const phase = moonPhase(mid), angle = elongation(mid);
  const phaseName = phase.fraction < 0.005 ? 'New Moon' : phase.fraction > 0.995 ? 'Full Moon'
    : Math.abs(phase.fraction - 0.5) < 0.015 ? (angle < 180 ? 'First quarter' : 'Last quarter')
    : `${angle < 180 ? 'Waxing' : 'Waning'} ${phase.fraction < 0.5 ? 'crescent' : 'gibbous'}`;
  return { start, end, mid, sun, moon, daylight, noon: noon !== null && noon < end ? noon : null,
    civil: pair('sun', -6), nautical: pair('sun', -12), astronomical: pair('sun', -18), phase, phaseName };
}

// Sample the entire interval, then refine every detected crossing to <0.1 s.
// Unlike a single rise/set pair this preserves occultations by separate ridges.
// `where(t)`: the body's { alt, az }, and dist of the Moon, as `horizontal` has them.
export function visibilityIntervals(body, start, end, place, terrain = null, where = (t) => horizontal(body, t, place)) {
  const r = horizonRefraction(place[2]);
  const clearance = (t) => {
    const h = where(t);
    const limb = body === 'sun' ? 0.2666 : body === 'moon' ? Math.asin(1737.4 / h.dist) * 180 / Math.PI : 0;
    return h.alt + (terrain ? refraction(h.alt, place[2]) : r) + limb - (terrain ? terrain(h.az) : 0);
  };
  const rise = [], set = [], intervals = [];
  let a = start, fa = clearance(a), from = fa >= 0 ? start : null;
  while (a < end) {
    const b = Math.min(a + 30, end), fb = clearance(b);
    if ((fa >= 0) !== (fb >= 0)) {
      let lo = a, hi = b;
      while (hi - lo > 0.05) {
        const mid = (lo + hi) / 2;
        if ((clearance(mid) >= 0) === (fa >= 0)) lo = mid; else hi = mid;
      }
      const t = (lo + hi) / 2;
      if (fb >= 0) { if (t < end) rise.push(t); from = t; }
      else { if (t < end) set.push(t); if (from !== null) intervals.push([from, t]); from = null; }
    }
    a = b; fa = fb;
  }
  if (from !== null) intervals.push([from, end]);
  return { rise, set, intervals };
}

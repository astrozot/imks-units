// The position log: a few fixes with their times, taken only when Terra is
// open (when you show your location, or when the app comes to the front), so
// the GPS never runs in the background. The route planner rebuilds the likely
// track between them along the trails. Pure functions (tested in Node).
// An entry is [time ms, lon, lat, accuracy m].
export const LOG_LIMIT = 20000;
// Fixes less accurate than this (Wi-Fi or cell positions) are not logged.
export const WORST_ACCURACY = 150;
export const LOG_MODES = ['off', 'locate', 'open'];
const RAD = Math.PI / 180;
export function distance(a, b) {
  const p = a[2] * RAD, q = b[2] * RAD, h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2;
  return 12742017.6 * Math.asin(Math.sqrt(Math.min(1, h)));
}
const validEntry = e => Array.isArray(e) && e.length >= 3 && e.slice(0, 3).every(Number.isFinite) && Math.abs(e[1]) <= 180 && Math.abs(e[2]) <= 90;
export function validLog(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(validEntry).map(e => [Math.round(e[0]), +e[1].toFixed(6), +e[2].toFixed(6), Number.isFinite(e[3]) ? Math.round(e[3]) : null]).sort((a, b) => a[0] - b[0]).slice(-LOG_LIMIT);
}

// Adds one fix ({ time, lon, lat, accuracy }) and says what happened:
// 'added', 'improved' (a clearly better fix replaced one taken moments
// before), or why it was left out. `explicit`: the first good fix after you
// asked for your position (or opened Terra), logged even if you have hardly
// moved; otherwise, while Terra follows you, a fix is logged every couple of
// minutes when you move, and every quarter of an hour when you do not.
export function addFix(log, fix, { explicit = false } = {}) {
  const entry = [Math.round(fix.time), +fix.lon.toFixed(6), +fix.lat.toFixed(6), Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : null];
  if (!validEntry(entry)) return { log, result: 'invalid' };
  if (!(entry[3] <= WORST_ACCURACY)) return { log, result: 'inaccurate' };
  const last = log.at(-1);
  if (last && entry[0] < last[0]) return { log, result: 'old' };
  if (last) {
    const seconds = (entry[0] - last[0]) / 1000, moved = distance(last, entry), noise = Math.max(30, entry[3], last[3] ?? 0);
    if (seconds < 60 && moved < noise + 30) {
      if (Number.isFinite(last[3]) && entry[3] < last[3] * .7) return { log: [...log.slice(0, -1), entry], result: 'improved' };
      return { log, result: 'same' };
    }
    if (!explicit && seconds < 900 && !(seconds >= 120 && moved > noise)) return { log, result: 'recent' };
  }
  return { log: [...log, entry].slice(-LOG_LIMIT), result: 'added' };
}

// Trips: the fixes of one day, split where none were taken for `gapHours`.
// `dayOf` gives the local day of a time (tests pass a fixed one).
export function trips(log, { gapHours = 4, dayOf = t => new Date(t).toDateString() } = {}) {
  const out = [];
  for (const e of log) {
    const trip = out.at(-1);
    if (trip && dayOf(e[0]) === trip.day && e[0] - trip.end <= gapHours * 3600000) { trip.fixes.push(e); trip.end = e[0]; }
    else out.push({ id: e[0], day: dayOf(e[0]), start: e[0], end: e[0], fixes: [e] });
  }
  for (const trip of out) {
    let span = 0;
    for (let i = 1; i < trip.fixes.length; i++) span += distance(trip.fixes[i - 1], trip.fixes[i]);
    trip.straight = span;
  }
  return out;
}
export function removeTrip(log, trip) { return log.filter(e => e[0] < trip.start || e[0] > trip.end); }

// GPX of the logged fixes themselves (one track segment per trip, with times).
export function logGpx(list, name = 'Terra position log') {
  const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const seg = trip => `  <trkseg>\n${trip.fixes.map(e => `      <trkpt lat="${e[2].toFixed(6)}" lon="${e[1].toFixed(6)}"><time>${new Date(e[0]).toISOString()}</time>${Number.isFinite(e[3]) ? `<hdop>${(e[3] / 5).toFixed(1)}</hdop>` : ''}</trkpt>`).join('\n')}\n  </trkseg>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Terra" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${esc(name)}</name></metadata>\n  <trk><name>${esc(name)}</name>${list.map(seg).join('')}</trk>\n</gpx>\n`;
}

// Times at a place: its own clock and days, wherever the reader is.
import tzlookup from '../js/tzlookup.js';
import { getLocale } from '../js/i18n.js';

export const HOUR = 3600e3, DAY = 24 * HOUR;
export function placeTime(lat, lon) {
  let zone;
  try { zone = tzlookup(lat, lon); new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; }
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const formats = new Map();
  // The place's wall clock at a moment, as if it were UTC.
  const wall = t => {
    const p = Object.fromEntries(parts.formatToParts(t).map(x => [x.type, +x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  };
  const format = (t, options) => {
    const key = JSON.stringify([getLocale(), options]);
    if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat(getLocale() ?? 'en-GB', { timeZone: zone, ...options }));
    return formats.get(key).format(t);
  };
  // The moment of an hour of a day (dayOf's number); the clock change is
  // looked up twice, as the first guess may lie on its other side.
  const at = (day, hour = 0) => { const w = day * DAY + hour * HOUR; let t = w; for (let k = 0; k < 2; k++) t = w - (wall(t) - t); return t; };
  return {
    zone, at,
    dayOf: t => Math.floor(wall(t) / DAY),
    hourOf: t => wall(t) % DAY / HOUR,
    clock: t => format(t, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    hour: t => String(Math.floor(wall(t) % DAY / HOUR)).padStart(2, '0'),
    weekday: t => format(t, { weekday: 'short' }),
    date: t => format(t, { day: 'numeric', month: 'short' }),
    fullDay: t => format(t, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    day: t => format(t, { weekday: 'short', day: 'numeric', month: 'short' }),
  };
}

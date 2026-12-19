import { getLocale } from "./i18n.js";
// Astronomical years (0 = 1 BCE) in the proleptic Gregorian calendar or,
// with the historical calendar, in the Julian calendar before the
// Gregorian reform (Thursday 4 October 1582 Julian was followed by Friday
// 15 October 1582 Gregorian), as in historical sources and most
// ephemerides.
// Exploration bounds: those of the long-term ephemeris (longterm.js, fitted
// to DE441 for TT within ±15000 years of J2000), not a uniform accuracy
// guarantee. Keep model-specific limits (e.g. native ephemeris coverage) in
// their own evaluators.
export const MIN_SKY_YEAR = -13000, MAX_SKY_YEAR = 16999;
// "−13000 to 16999", for messages
export const SKY_YEARS = `${String(MIN_SKY_YEAR).replace('-', '−')} to ${MAX_SKY_YEAR}`;
const yearStart = (year) => {
  const d = new Date(0); d.setUTCFullYear(year, 0, 1);
  return d.getTime() / 1000;
};
export const MIN_TIME = yearStart(MIN_SKY_YEAR), MAX_TIME = yearStart(MAX_SKY_YEAR + 1) - 1;
export const limitTime = (time) => Math.min(MAX_TIME, Math.max(MIN_TIME, time));
// The calendar of displayed and entered dates: 'gregorian' (proleptic) or
// 'historical' (Julian before 15 October 1582)
let calendar = 'gregorian';
export const SKY_CALENDARS = { gregorian: 'Gregorian (proleptic)', historical: 'Julian before 15 Oct 1582' };
export const skyCalendar = () => calendar;
export function setSkyCalendar(name) { calendar = name === 'historical' ? 'historical' : 'gregorian'; }
// Days from 1 January 1970 (Gregorian) of a Julian calendar date, and back
const DAY = 86400;
const julianDays = (year, month, day) => {
  const a = Math.floor((14 - month) / 12), y = year + 4800 - a, m = month + 12 * a - 3;
  return day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083 - 2440588;
};
const julianDate = (days) => {
  const c = days + 2440588 + 32082, d = Math.floor((4 * c + 3) / 1461), e = c - Math.floor(1461 * d / 4), m = Math.floor((5 * e + 2) / 153);
  return { year: d - 4800 + Math.floor(m / 10), month: m + 3 - 12 * Math.floor(m / 10), day: e - Math.floor((153 * m + 2) / 5) + 1 };
};
const gregorianDays = (year, month, day) => { const d = new Date(0); d.setUTCFullYear(year, month - 1, day); return Math.round(d.getTime() / 1000 / DAY); };
const gregorianDate = (days) => { const d = new Date(days * DAY * 1000); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }; };
// the first Gregorian day of the reform, in days from 1970
const REFORM = gregorianDays(1582, 10, 15);
// Whether a civil date of the selected calendar is Julian
const julianParts = (p) => calendar === 'historical' && (p.year < 1582 || (p.year === 1582 && (p.month < 10 || (p.month === 10 && p.day < 5))));
export const skyDateIsJulian = (time, zone = false) => calendar === 'historical' && julianParts(skyTimeParts(time, zone));
// The days of a month in the selected calendar (October 1582 keeps its
// numbering; its days 5–14 do not exist in the historical calendar)
export function skyDaysInMonth(year, month) {
  if (month !== 2) return [4, 6, 9, 11].includes(month) ? 30 : 31;
  const julian = calendar === 'historical' && year < 1582;
  return year % 4 === 0 && (julian || year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
}
// A zone is an IANA identifier or a fixed offset such as +02:00.
const pad = (n) => String(n).padStart(2, '0');
export const signedYear = (year) => `${year < 0 ? '−' : ''}${String(Math.abs(year)).padStart(4, '0')}`;
export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const normalize = (zone) => zone === true ? 'UTC' : !zone || zone === 'device' ? deviceTimeZone() : zone;
const fixedOffset = (zone) => {
  const m = /^(?:UTC)?([+−-])(\d{2}):(\d{2})$/.exec(zone);
  return m && Number(m[2]) <= 14 && Number(m[3]) < 60 && (Number(m[2]) < 14 || Number(m[3]) === 0)
    ? (m[1] === '+' ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3])) : null;
};
const formatters = new Map();
const formatter = (zone) => {
  if (!formatters.has(zone)) formatters.set(zone, new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', era: 'short',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }));
  return formatters.get(zone);
};
export function validSkyZone(zone) {
  if (fixedOffset(zone) !== null) return true;
  try { formatter(zone); return true; } catch { return false; }
}
// Civil date and time in the zone, in the selected calendar
export function skyTimeParts(time, zone = false) {
  const p = gregorianParts(time, zone);
  if (calendar !== 'historical') return p;
  const days = gregorianDays(p.year, p.month, p.day);
  return days < REFORM ? { ...p, ...julianDate(days) } : p;
}
function gregorianParts(time, zone) {
  zone = normalize(zone);
  const offset = fixedOffset(zone);
  if (offset !== null) {
    const d = new Date((time + offset * 60) * 1000);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() };
  }
  const p = Object.fromEntries(formatter(zone).formatToParts(new Date(time * 1000)).map((p) => [p.type, p.value]));
  return { year: p.era === 'BC' ? 1 - Number(p.year) : Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second) };
}
// The wall-clock fields as if in UTC (Unix seconds), from a civil date of
// the selected calendar
const wallTime = (p) => {
  if (julianParts(p)) {
    // a Julian day, carrying any excess days and months as Date does
    const m = p.month - 1, days = julianDays(p.year + Math.floor(m / 12), (m % 12 + 12) % 12 + 1, 1) + p.day - 1;
    return days * DAY + (p.hour * 60 + p.minute) * 60 + (p.second || 0);
  }
  const d = new Date(0); d.setUTCFullYear(p.year, p.month - 1, p.day); d.setUTCHours(p.hour, p.minute, p.second || 0, 0);
  return d.getTime() / 1000;
};
// Wall time of the Gregorian fields (time-zone offsets compare these)
const gregorianWall = (p) => {
  const d = new Date(0); d.setUTCFullYear(p.year, p.month - 1, p.day); d.setUTCHours(p.hour, p.minute, p.second || 0, 0);
  return d.getTime() / 1000;
};
export function skyOffset(time, zone = false) {
  return (gregorianWall(gregorianParts(time, zone)) - Math.floor(time)) / 60;
}
const offsetText = (offset) => {
  const s = Math.round(Math.abs(offset) * 60), seconds = s % 60;
  return `UTC${offset < 0 ? '−' : '+'}${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}${seconds ? `:${pad(seconds)}` : ''}`;
};
export function skyTimeZone(time, zone = false) {
  zone = normalize(zone);
  if (zone === 'UTC') return 'UTC';
  if (fixedOffset(zone) !== null) return offsetText(fixedOffset(zone));
  return `${zone} (${offsetText(skyOffset(time, zone))})`;
}
export function formatSkyTime(time, zone = false, showZone = true) {
  zone = normalize(zone);
  const p = skyTimeParts(time, zone);
  if (zone === 'UTC') return `${skyTimeInput(time, zone).replace(/^-/, '−')}${showZone ? ' UTC' : ''}`;
  // Format the civil fields themselves (they may be Julian, with a 29
  // February the Gregorian calendar lacks): month, day and time from a
  // leap year, then the year itself
  const d = new Date(Date.UTC(2000, p.month - 1, p.day, p.hour, p.minute));
  const options = { timeZone: 'UTC', calendar: 'gregory', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
  const year = p.year > 0 ? new Intl.NumberFormat(getLocale(), { useGrouping: false }).format(p.year) : signedYear(p.year);
  const text = new Intl.DateTimeFormat(getLocale(), options).formatToParts(d).map((part) => part.type === 'year' ? year : part.value).join('');
  return showZone ? `${text} ${skyTimeZone(time, zone)}` : text;
}
export function skyClock(time, zone = false, seconds = false) {
  const p = skyTimeParts(time, zone);
  return `${pad(p.hour)}:${pad(p.minute)}${seconds ? `:${pad(p.second)}` : ''}`;
}
export function skyStatusTime(time, zone = false) {
  const p = skyTimeParts(time, zone);
  return `${signedYear(p.year)}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}
export function skyTimeInput(time, zone = false, seconds = false) {
  const p = skyTimeParts(time, zone);
  return `${signedYear(p.year).replace('−', '-')}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}${seconds ? `:${pad(p.second)}` : ''}`;
}
export const localSkyInput = (time) => skyTimeInput(time);
export function parseSkyInput(value, zone = false) {
  zone = normalize(zone);
  const m = /^([+\-−]?\d{1,6})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!m || !validSkyZone(zone)) return NaN;
  const [year, month, day, hour, minute, second] = m.slice(1).map((s) => Number((s || '0').replace('−', '-')));
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return NaN;
  const p = { year, month, day, hour, minute, second }, wall = wallTime(p);
  if (!Number.isFinite(wall)) return NaN;
  // Sample both sides of timezone transitions. Skip nonexistent wall times;
  // repeated clock times choose the earlier occurrence deterministically.
  const offsets = new Set();
  for (let hours = -36; hours <= 36; hours += 6) offsets.add(skyOffset(wall + hours * 3600, zone));
  return [...offsets].map((offset) => wall - offset * 60).sort((a, b) => a - b).find((t) => {
    const q = skyTimeParts(t, zone);
    return Object.keys(p).every((k) => p[k] === q[k]);
  }) ?? NaN;
}
export function skyDayBounds(time, zone = false) {
  const p = skyTimeParts(time, zone), midnight = { ...p, hour: 0, minute: 0, second: 0 };
  // Some date-line changes skip a whole civil day (e.g. Samoa, 2011).
  const dayAt = (wall) => {
    for (let hour = 0; hour < 72; hour++) {
      const text = skyTimeInput(wall + hour * 3600, 'UTC'), t = parseSkyInput(text, zone);
      if (Number.isFinite(t)) return t;
    }
    return NaN;
  };
  const wall = wallTime(midnight);
  return [dayAt(wall), dayAt(wall + 86400)];
}

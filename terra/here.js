// "Where am I": what the panel says and sends about your position. Pure
// functions, tested in Node; here-ui.js draws them.
import { sunPosition } from './sun.js';
import { t } from '../js/i18n.js';

const RAD = Math.PI / 180, MINUTE = 60e3;
// A fix older than this is called your last known position.
export const OLD_FIX = 2 * MINUTE;
// Less accurate than this (m), the panel says so.
export const UNCERTAIN = 100;

const pad = n => String(n).padStart(2, '0');
const clock = date => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
// Plain decimal degrees, as every map and rescue centre takes them.
export const plainCoordinates = ([lat, lon]) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

// The message, in the interface's language. Only letters of the basic SMS
// alphabet and under 160 of them, so that it goes as a single SMS: more
// likely to get through on a weak signal.
export function positionMessage({ lat, lon, time, accuracy }, { elevation = null, now = Date.now() } = {}) {
  const at = new Date(time), today = at.toDateString() === new Date(now).toDateString();
  const when = today ? clock(at) : `${pad(at.getDate())}/${pad(at.getMonth() + 1)} ${clock(at)}`;
  const place = plainCoordinates([lat, lon]), link = `https://maps.google.com/?q=${place.replace(' ', '')}`;
  const said = now - time > OLD_FIX ? `I was here at ${when}: ${place}` : `I am here at ${when}: ${place}`;
  const parts = [t(said)];
  if (Number.isFinite(accuracy)) parts.push(`+/-${Math.max(1, Math.round(accuracy))} m`);
  if (Number.isFinite(elevation)) parts.push(t(`elevation ${Math.round(elevation)} m`));
  return `${parts.join(', ')}. ${link}`;
}

// The digits to dial, or null when it is no phone number.
export function dialNumber(text) {
  const dial = String(text).trim().replace(/^(\+(?!39)\d+\s*)\(0\)/, '$1').replace(/[\s().\/-]/g, '');
  return /^\+?\d{3,15}$/.test(dial) ? dial : null;
}
// Opens the phone's SMS app with the message written; without numbers it asks
// for them there. iPhones want their own form for several numbers.
export function smsLink(numbers, body, { apple = false } = {}) {
  const text = `body=${encodeURIComponent(body)}`;
  if (!numbers.length) return `sms:${apple ? '&' : '?'}${text}`;
  if (apple) return numbers.length > 1 ? `sms:/open?addresses=${numbers.join(',')}&${text}` : `sms:${numbers[0]}&${text}`;
  return `sms:${numbers.join(',')}?${text}`;
}

// The nearest of the named places, with its distance (m) and which of the
// eight directions it lies in; null when none is within reach.
export const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function nearestPlace([lat, lon], places, reach = 5000) {
  let best = null;
  for (const place of places) {
    const dy = (place.lat - lat) * 111195, dx = (((place.lon - lon + 540) % 360) - 180) * 111195 * Math.cos(lat * RAD), away = Math.hypot(dx, dy);
    if (away <= reach && (!best || away < best.away)) best = { place, away, direction: DIRECTIONS[Math.round((Math.atan2(dx, dy) / RAD + 360) / 45) % 8] };
  }
  return best;
}

// The next time the Sun's upper edge crosses a flat horizon: { set, time },
// or null when it does not within a day (polar summer or winter).
export function nextSun(now, lat, lon) {
  const up = ms => sunPosition(new Date(ms), lat, lon).alt > -.27, start = up(now);
  for (let ms = now; ms < now + 1440 * MINUTE; ms += 10 * MINUTE) {
    if (up(ms + 10 * MINUTE) === start) continue;
    let a = ms, b = ms + 10 * MINUTE;
    while (b - a > MINUTE / 4) { const mid = (a + b) / 2; if (up(mid) === start) a = mid; else b = mid; }
    return { set: start, time: b, clock: clock(new Date(b)) };
  }
  return null;
}

// Native calendar/time controls for positive years; signed astronomical years
// remain available explicitly, since HTML date inputs cannot represent year 0/BC.
import { skyTimeInput, parseSkyInput, MAX_SKY_YEAR, skyCalendar } from './coelumtime.js';
// Native controls are Gregorian: dates before the reform in the historical
// calendar are entered as text, like signed years, and so are years after
// 9999, beyond the four digits that every browser's control handles
const NATIVE_MAX = Math.min(MAX_SKY_YEAR, 9999);
const nativeYear = (year) => year > (skyCalendar() === 'historical' ? 1582 : 0) && year <= NATIVE_MAX;
export function calendarSkyTime(time, zone) {
  const text = skyTimeInput(time, zone, true);
  if (nativeYear(Number(text.split(' ')[0].slice(0, -6)))) return time;
  // Calendar browsing starts at the same month/day in 1 CE (in 1583 with
  // the historical calendar). Merely switching input mode never changes the
  // selected sky/almanac day.
  const first = skyCalendar() === 'historical' ? '1583' : '0001';
  const candidate = parseSkyInput(`${first}${text.slice(text.indexOf('-', 1))}`, zone);
  return Number.isFinite(candidate) ? candidate : parseSkyInput(`${first}-01-01 12:00`, zone);
}
export function setSkyDateInput(input, time, zone, { dateOnly = false, extended = false } = {}) {
  const text = skyTimeInput(time, zone), date = text.split(' ')[0];
  const signed = extended || !nativeYear(Number(date.slice(0, -6)));
  input.type = signed ? 'text' : dateOnly ? 'date' : 'datetime-local';
  input.value = dateOnly ? date : signed ? text : text.replace(' ', 'T');
  input.placeholder = dateOnly ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm';
  input.dataset.signed = String(signed);
  if (signed) { input.removeAttribute('min'); input.removeAttribute('max'); }
  else {
    const first = skyCalendar() === 'historical' ? '1582-10-15' : '0001-01-01';
    input.min = dateOnly ? first : `${first}T00:00`; input.max = dateOnly ? `${NATIVE_MAX}-12-31` : `${NATIVE_MAX}-12-31T23:59`; }
  input.setCustomValidity('');
  return signed;
}
export function openSkyDatePicker(input) {
  if (input.type === 'text') return;
  // showPicker needs a direct user gesture; native controls still work when
  // the browser doesn't implement it (or opens its own picker on focus).
  try { input.showPicker?.(); } catch { /* native fallback */ }
}

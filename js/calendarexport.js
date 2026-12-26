// Events as a calendar file (iCalendar, RFC 5545), for the calendar of the
// phone or the computer: from the Events panel, the almanac, the moons of the
// planets and Coelum's sheets. The file is made here; nothing is sent.
// An event: { key, title, start, end, note, place: [lat, lon], placeLabel, alarm }
// (times in UTC seconds; end may be missing, for an instant; alarm in minutes).
const year = (t) => new Date(t * 1000).getUTCFullYear();
// Years of four digits, in the Gregorian calendar everywhere
export const inCalendar = (t) => Number.isFinite(t) && Math.abs(t) < 8e12 && year(t) >= 1800 && year(t) <= 9998;

const stamp = (t) => new Date(Math.round(t) * 1000).toISOString().replace(/[-:]|\.\d+/g, '');
const text = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// Lines of 75 bytes at most, never cutting a character
const encoder = new TextEncoder();
function fold(line) {
  const out = [];
  let part = '', bytes = 0;
  for (const c of line) {
    const n = encoder.encode(c).length;
    if (bytes + n > (out.length ? 74 : 75)) { out.push(part); part = ''; bytes = 0; }
    part += c; bytes += n;
  }
  return [...out, part].join('\r\n ');
}
// The same event exported again replaces the first, where the calendar allows:
// its time to ten minutes, as a later calculation may move it by seconds
const uid = (e) => `${`${e.key}-${Math.round(e.start / 600)}${e.place ? `-${e.place.slice(0, 2).map((x) => x.toFixed(2)).join('_')}` : ''}`.toLowerCase().replace(/[^a-z0-9.-]+/g, '_')}@imks-coelum`;

export function calendarFile(events, now = Date.now() / 1000) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//iMKS Units//Coelum//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of events.filter((x) => inCalendar(x.start))) {
    // (an instant lasts a minute: some calendars drop events of no length)
    const end = Math.max(Math.round(e.start) + 60, Math.round(e.end ?? 0));
    lines.push('BEGIN:VEVENT', `UID:${uid(e)}`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(end)}`, `SUMMARY:${text(e.title)}`);
    if (e.note) lines.push(`DESCRIPTION:${text(e.note)}`);
    if (e.place) {
      if (e.placeLabel) lines.push(`LOCATION:${text(e.placeLabel)}`);
      lines.push(`GEO:${e.place[0].toFixed(5)};${e.place[1].toFixed(5)}`);
    }
    lines.push('TRANSP:TRANSPARENT');
    if (e.alarm) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text(e.title)}`, `TRIGGER:-PT${e.alarm}M`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
export const calendarName = (events) => `${(events.length === 1 ? `${events[0].title} ` : 'Coelum ').normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}-${new Date(events[0].start * 1000).toISOString().slice(0, 10)}.ics`;

// To the share menu of a phone that takes such files, or else saved
export async function saveCalendar(events) {
  const list = events.filter((e) => e && inCalendar(e.start));
  if (!list.length) return;
  const file = new File([calendarFile(list)], calendarName(list), { type: 'text/calendar' });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file] }); return; } catch (error) { if (error?.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file), a = document.createElement('a');
  // (kept out of the page: the explorer takes a click outside an open panel as
  // closing it, and would cancel this one)
  a.href = url; a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// When an event of the Events panel (eventspanel.js) begins and ends, with its
// contacts, and how long before to give notice when it is seen from a place
export function eventTimes(kind, x) {
  const contacts = (o, names) => names.filter((k) => Number.isFinite(o[k])).map((k) => [k, o[k]]);
  if (kind === 'solar' && x.l) {
    const spans = x.view?.spans;
    return { start: spans ? spans[0][0] : x.l.C1 ?? x.l.max, end: spans ? spans.at(-1)[1] : x.l.C4 ?? x.l.max, contacts: contacts(x.l, ['C1', 'C2', 'max', 'C3', 'C4']), alarm: 60 };
  }
  if (kind === 'solar') return { start: x.t };
  if (kind === 'lunar') {
    let start = x.e.U1 ?? x.e.P1, end = x.e.U4 ?? x.e.P4;
    const spans = x.view?.spans;
    // the part in view, if any of it is umbral
    if (spans) { const a = Math.max(start, spans[0][0]), b = Math.min(end, spans.at(-1)[1]); [start, end] = a < b ? [a, b] : [spans[0][0], spans.at(-1)[1]]; }
    return { start, end, contacts: contacts(x.e, ['P1', 'U1', 'U2', 'max', 'U3', 'U4', 'P4']), ...(x.alt !== undefined && { alarm: 60 }) };
  }
  if (kind === 'occultations') return x.e ? { start: x.e.first, end: x.e.last, alarm: 30 } : { start: x.t };
  if (kind === 'passes') return { start: x.from, end: x.to, alarm: 10 };
  if (kind === 'heliacal') return { start: x.best };
  return { start: x.t };
}

const ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h6M8 3v4M16 3v4M4 10h16M18 14.5v7M14.5 18h7"/></svg>';
// A row of a list with its button; the caller hears [data-add-calendar]
export const calendarButton = (value) => `<button type="button" class="coelum-btn coelum-btn-small coelum-add-calendar" data-add-calendar="${value}" aria-label="Add to calendar" title="Add to calendar">${ICON}</button>`;
export const calendarRow = (row, value, t) => (inCalendar(t) ? `<div class="coelum-event-line">${row}${calendarButton(value)}</div>` : row);
export const calendarAll = '<button type="button" class="coelum-chip" data-add-calendar="all">Add all to calendar</button>';
// What a row says, in the language of the page: its name, and the rest
export const rowText = (row) => ({ title: row.querySelector('b').textContent.trim(), note: [...row.querySelectorAll('small')].map((s) => s.textContent.trim()).filter(Boolean).join('\n') });

// A strict reading of a calendar file (RFC 5545), for the tests
import assert from 'node:assert/strict';
export function parseCalendar(file) {
  assert.ok(file.endsWith('\r\n') && !/[^\r]\n/.test(file) && !/\r[^\n]/.test(file), 'lines end with CRLF');
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `at most 75 bytes: ${line}`);
  assert.ok(!file.includes('\uFFFD'), 'no character is cut');
  const events = [], stack = []; let event = null;
  for (const line of file.replace(/\r\n[ \t]/g, '').trimEnd().split('\r\n')) {
    const [, name, value] = /^([A-Z-]+):(.*)$/.exec(line) || assert.fail(line);
    if (name === 'BEGIN') { stack.push(value); if (value === 'VEVENT') events.push(event = { alarms: [] }); if (value === 'VALARM') event.alarms.push({}); }
    else if (name === 'END') assert.equal(stack.pop(), value);
    else if (stack.at(-1) === 'VALARM') event.alarms.at(-1)[name] = value;
    else if (stack.at(-1) === 'VEVENT') { assert.ok(!(name in event), `one ${name}`); event[name] = value.replace(/\\([\\;,nN])/g, (_, c) => (/n/i.test(c) ? '\n' : c)); }
  }
  assert.equal(stack.length, 0);
  const time = (s) => { const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(s) || assert.fail(s); return Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) / 1000; };
  for (const e of events) { for (const k of ['UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'SUMMARY']) assert.ok(e[k], k); e.start = time(e.DTSTART); e.end = time(e.DTEND); assert.ok(e.end > e.start); }
  assert.equal(new Set(events.map((e) => e.UID)).size, events.length, 'each its own UID');
  return events;
}

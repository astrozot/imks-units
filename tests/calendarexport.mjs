// The calendar files (js/calendarexport.js)
import assert from 'node:assert/strict';
import { calendarFile, calendarName, eventTimes, inCalendar, calendarRow } from '../js/calendarexport.js';
import { parseCalendar } from './icsparse.mjs';
import { solarEclipses, lunarEclipses } from '../js/eventspanel.js';
import { lunarOccultations } from '../js/occultations.js';

const start = Date.parse('2027-08-02T08:03:12Z') / 1000, place = [45.5, 9.2, 120];
const event = { key: 'solar-é', title: 'Éclipse, partielle; test \\ fin', start, end: start + 7200, note: 'uno\ndue · ' + '日食☀️é'.repeat(30), place, placeLabel: 'Sesto, MI', alarm: 60 };
const [e, instant] = parseCalendar(calendarFile([event, { key: 'phase', title: 'Full Moon', start: start + 0.6 }, { key: 'old', title: 'Old', start: -6e10 }], start));
assert.equal(e.SUMMARY, event.title); assert.equal(e.DESCRIPTION, event.note); assert.equal(e.LOCATION, 'Sesto, MI'); assert.equal(e.GEO, '45.50000;9.20000');
assert.equal(e.start, start); assert.equal(e.end, start + 7200); assert.equal(e.alarms[0].TRIGGER, '-PT60M');
assert.equal(instant.end - instant.start, 60); assert.equal(instant.alarms.length, 0); assert.ok(!('LOCATION' in instant));
const again = (x) => parseCalendar(calendarFile([x]))[0].UID;
assert.equal(again({ ...event, title: 'Eclissi' }), e.UID, 'the same event in another language'); assert.notEqual(again({ ...event, place: [0, 0] }), e.UID); assert.notEqual(again({ ...event, start: start + 86400 }), e.UID);
assert.ok(!inCalendar(-6e10) && !inCalendar(NaN) && !inCalendar(1e15) && inCalendar(start)); assert.equal(calendarRow('row', 0, -6e10), 'row');
assert.equal(calendarName([event]), 'Éclipse-partielle-test-fin-2027-08-02.ics'); assert.equal(calendarName([event, event]), 'Coelum-2027-08-02.ics');

// Times: the eclipse of August 2027 from here, and anywhere
const from = Date.parse('2027-07-20Z') / 1000, near = (a, b, s = 120) => assert.ok(Math.abs(a - Date.parse(b) / 1000) < s, `${new Date(a * 1000).toISOString()} ${b}`);
const here = eventTimes('solar', solarEclipses(from, place, 1).list[0]);
near(here.start, '2027-08-02T08:02:12Z'); near(here.end, '2027-08-02T10:17:29Z'); assert.deepEqual(here.contacts.map(([k]) => k), ['C1', 'max', 'C4']);
assert.deepEqual(Object.keys(eventTimes('solar', solarEclipses(from, null, 1).list[0])), ['start']);
for (const x of lunarEclipses(from, place, 4).list) {
  const t = eventTimes('lunar', x); assert.ok(t.start < x.e.max && t.end > x.e.max && t.alarm); assert.equal(t.start, x.e.U1 ?? x.e.P1);
  const part = eventTimes('lunar', { ...x, view: { spans: [[x.e.max, x.e.P4]] } }); assert.equal(part.start, x.e.max, 'the part in view'); assert.equal(part.end, x.e.U4 ?? x.e.P4);
}
const [occultation] = await lunarOccultations(from, 30, place, {}, null), t = eventTimes('occultations', occultation);
assert.ok(t.end > t.start && t.end - t.start < 7200);
assert.deepEqual(eventTimes('passes', { from: 5, to: 9 }), { start: 5, end: 9, alarm: 10 }); assert.deepEqual(eventTimes('phases', { t: 7 }), { start: 7 });
console.log('Calendar files: format, folding, escaping, identities, names and event times passed');

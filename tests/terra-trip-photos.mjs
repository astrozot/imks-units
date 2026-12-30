// Photos of recorded trips: which trip each belongs to, and where on the track.
import assert from 'node:assert/strict';
import { tripOf, placeOnTrack, grouped, byMonth, MARGIN, originalName, googlePhotosLink, applePhotosLink } from '../terra/trip-photos.js';
import { trips, joinTrips, removeTrip } from '../terra/position-log.js';

const T = Date.UTC(2026, 7, 14, 6), MIN = 60000, at = m => T + m * MIN;
const log = [[at(0), 10.8, 45.9, 8, 1, 0], [at(60), 10.81, 45.9, 8, 1, 0], [at(120), 10.82, 45.9, 8, 1, 0], [at(150), 10.83, 45.9, 8, 2, 0], [at(200), 10.84, 45.9, 8, 2, 0]];
const list = trips(log), of = (m, options, trip) => tripOf({ time: at(m), trip }, list, options);
assert.equal(of(30), 1); assert.equal(of(0), 1); assert.equal(of(120), 1); assert.equal(of(160), 2);
// Near the ends: the nearest trip.
assert.equal(of(-29), 1); assert.equal(of(-31), null); assert.equal(of(130), 1); assert.equal(of(140), 2); assert.equal(of(200 + MARGIN / MIN), 2); assert.equal(of(231), null);
// A trip going on lasts until now, however old its last point.
assert.equal(of(300), null); assert.equal(of(300, { recording: 2, now: at(310) }), 2); assert.equal(of(300, { recording: 2, now: at(310) }, 1), 2);
// Afterwards the photo stays with the trip it was added to, unless taken during another.
assert.equal(of(300, {}, 2), 2); assert.equal(of(30, {}, 2), 1); assert.equal(of(300, {}, 9), null); assert.equal(tripOf({ time: null }, list), null);
// Joined, and removed.
const joined = trips(joinTrips(log, list[0], list[1]));
for (const m of [30, 140, 160]) assert.equal(tripOf({ time: at(m), trip: 2 }, joined), 1);
assert.equal(tripOf({ time: at(160), trip: 2 }, trips(removeTrip(log, list[1]))), null);

// By month, newest first; without a time, last.
{
  const p = (...d) => ({ time: new Date(...d).getTime() }), a = p(2026, 7, 1), b = p(2026, 7, 31, 23), c = p(2026, 6, 31, 23), d = { time: null }, input = [d, a, c, b];
  assert.deepEqual(byMonth(input), [{ month: a.time, photos: [b, a] }, { month: p(2026, 6, 1).time, photos: [c] }, { month: null, photos: [d] }]);
  assert.deepEqual(input, [d, a, c, b]); assert.deepEqual(byMonth([]), []);
}
// Along the track: an L walked in an hour, half of its length at the corner.
const close = (a, b, e = 2e-5) => { assert.ok(a && Math.abs(a[0] - b[0]) < e && Math.abs(a[1] - b[1]) < e, `${a} is not ${b}`); };
const k = Math.cos(45.9 * Math.PI / 180), L = [[[10.8, 45.9, null, at(0)], [10.8 + .01 / k, 45.9, null, null], [10.8 + .01 / k, 45.91, null, at(60)]], [[10.9, 45.95, null, at(90)], [10.9, 45.96, null, at(120)]]];
close(placeOnTrack(L, log, at(30)), [45.9, 10.8 + .01 / k]); close(placeOnTrack(L, log, at(15)), [45.9, 10.8 + .005 / k]); close(placeOnTrack(L, log, at(45)), [45.905, 10.8 + .01 / k]);
// In a pause, before and after: the nearest end.
close(placeOnTrack(L, log, at(70)), [45.91, 10.8 + .01 / k]); close(placeOnTrack(L, log, at(85)), [45.95, 10.9]); close(placeOnTrack(L, log, at(-20)), [45.9, 10.8]); close(placeOnTrack(L, log, at(400)), [45.96, 10.9]);
// Without times on the line: between the fixes. With nothing: nowhere.
close(placeOnTrack([[[10.8, 45.9], [10.9, 45.9]]], log, at(30)), [45.9, 10.805]); assert.equal(placeOnTrack([], [], at(0)), null);
// Two points of the same moment do not divide by zero.
close(placeOnTrack([[[10.8, 45.9, 0, at(0)], [10.8, 45.9, 0, at(0)], [10.8, 45.92, 0, at(10)]]], log, at(5)), [45.91, 10.8]);

assert.deepEqual(grouped([{ x: 0, y: 0, item: 'a' }, { x: 100, y: 0, item: 'b' }, { x: 20, y: 0, item: 'c' }]).map(g => g.items), [['a', 'c'], ['b']]);
console.log('Terra trip photos: trips by time, joins and removals, places along the track and grouping passed.');

// The original's name, as Google Photos knows it.
{
  const apple = { apple: true };
  assert.equal(originalName('IMG_1234.jpeg', apple), 'IMG_1234.HEIC');
  assert.equal(originalName('IMG_1234.HEIC', apple), 'IMG_1234.HEIC');
  assert.equal(originalName('IMG_0716.JPG', apple), 'IMG_0716.JPG');
  assert.equal(originalName('IMG_1234.mp4', { apple: true, video: true }), 'IMG_1234.MOV');
  assert.equal(originalName('IMG_20260814_081000.jpg'), 'IMG_20260814_081000.jpg');
  for (const name of ['image.jpg', '1000012345.jpg', '0EF5FD5C-5988-4553-A054-B1822CF35B60.jpeg', '', undefined, 'a"b.jpg']) assert.equal(originalName(name), null);
  const sent = (...args) => { const u = new URL(applePhotosLink(...args)); assert.match(u.href, /^shortcuts:\/\/run-shortcut\?name=Terra%20Photo&input=text&text=%7B/); return JSON.parse(u.searchParams.get('text')); };
  assert.deepEqual(sent('IMG_1234.HEIC', { missing: 'Niente: "é" & co' }), { name: 'IMG_1234', missing: 'Niente: "é" & co' });
  assert.deepEqual(sent('IMG_1234.MOV', { missing: 'x', video: true, safari: true }), { name: 'IMG_1234', missing: 'x', video: 1, safari: 1 });
  assert.equal(applePhotosLink('IMG_E1234.HEIC'), applePhotosLink('IMG_1234.MOV')); assert.equal(sent('a&b c.jpg').name, 'a&b c');
  assert.equal(googlePhotosLink('IMG_1234.HEIC'), 'https://photos.google.com/search/%22IMG_1234.HEIC%22');
}
// A video's time and place.
{
  const { videoMetaFromFile } = await import('../terra/video-meta.js');
  const u32 = v => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; }, str = s => Buffer.from(s, 'latin1');
  const box = (type, ...parts) => { const b = Buffer.concat(parts); return Buffer.concat([u32(b.length + 8), str(type), b]); };
  const ms = Date.UTC(2026, 7, 14, 6, 10), mvhd = box('mvhd', u32(0), u32(ms / 1000 + 2082844800), Buffer.alloc(92));
  const film = (...moov) => new Blob([box('ftyp', str('qt  '), u32(0)), box('mdat', Buffer.alloc(5000)), box('moov', ...moov)]);
  const android = await videoMetaFromFile(film(mvhd, box('udta', box('\xa9xyz', Buffer.from([0, 18, 21, 199]), str('+45.8700+010.8600/')))));
  assert.equal(android.taken.ms, ms); assert.deepEqual(android.gps, { lat: 45.87, lon: 10.86 }); assert.equal(android.make, null);
  const values = { make: 'Apple', creationdate: '2026-08-14T08:05:00+0200', 'location.ISO6709': '+45.8800+010.8700+070.5/' };
  const keys = box('keys', u32(0), u32(3), ...Object.keys(values).map(k => box('mdta', str(`com.apple.quicktime.${k}`))));
  const ilst = box('ilst', ...Object.values(values).map((v, i) => { const data = box('data', u32(1), u32(0), str(v)); return Buffer.concat([u32(data.length + 8), u32(i + 1), data]); }));
  for (const skip of [Buffer.alloc(0), u32(0)]) {
    const phone = await videoMetaFromFile(film(mvhd, box('meta', skip, keys, ilst)));
    assert.deepEqual(phone, { make: 'Apple', taken: { ms: ms - 5 * 60e3, local: '2026-08-14T08:05:00', offset: 120 }, gps: { lat: 45.88, lon: 10.87 } });
  }
  assert.equal(await videoMetaFromFile(new Blob(['not a video at all'])), null);
  assert.equal((await videoMetaFromFile(film(box('mvhd', Buffer.alloc(100))))).taken, null);
}

// A photo over the whole screen is turned only when that makes it larger.
{
  const { fitted } = await import('../terra/photo-stage.js');
  assert.deepEqual(fitted(1000, 500, 400, 800, true), { turned: true, width: 800, height: 400 });
  assert.deepEqual(fitted(1000, 500, 400, 800), { turned: false, width: 400, height: 200 });
  assert.equal(fitted(500, 1000, 400, 800, true).turned, false); assert.equal(fitted(500, 1000, 800, 400, true).turned, true);
  assert.equal(fitted(700, 700, 400, 800, true).turned, false);
}
// Names chosen are always shown, without covering each other while there is room.
{
  const { drawNames } = await import('../terra/pano-overlay.js');
  const g = new Proxy({ measureText: s => ({ width: 7 * s.length }) }, { get: (o, k) => o[k] ?? (() => {}), set: () => true });
  const box = [0, 0, 400, 300], peaks = [...Array(12)].map((_, i) => ({ f: { key: `p${i}`, name: `Monte numero ${i}`, elevation: 2000 }, group: 'peaks', x: 195 + i, y: 40 + 3 * i, score: i }));
  const shown = chosen => drawNames(g, peaks, { base: 'name', chosen: new Map(chosen), box, limit: 8 }).hits.filter(h => !h.dot);
  const few = shown([]); assert.ok(few.length < 5, `little room near the top (${few.length})`);
  assert.ok(!few.some(h => h.f.key === 'p11'));
  assert.equal(shown([['p11', 'name']])[0].f.key, 'p11');
  const all = shown(peaks.map(p => [p.f.key, 'name'])); assert.equal(all.length, 12);
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(a.box[0] >= b.box[2] || a.box[2] <= b.box[0] || a.box[1] >= b.box[3] || a.box[3] <= b.box[1], `${a.f.name} and ${b.f.name}`);
  for (const h of all) assert.ok(h.box[0] >= 0 && h.box[2] <= 400 && h.box[1] >= 0 && h.box[3] <= 300, h.f.name);
  assert.equal(drawNames(g, peaks, { base: 'off', chosen: new Map(), box, limit: 8 }).hits.length, 0);
}

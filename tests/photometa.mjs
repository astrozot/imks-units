// node tests/photometa.mjs
// Photo metadata (js/photometa.js): EXIF in synthetic JPEG, HEIF, PNG and
// WebP files, Apple's gravity note, and the camera built from them.
import assert from 'node:assert/strict';
import { readPhotoMeta, photoMetaFromFile, pictureGravity, tiltOf, photoHeading, photoFocal, photoRotation, originalExif, exifBlock, withExif, takenAtPlace } from '../js/photometa.js';
import { cameraRotation } from '../terra/mountains.js';

const RAD = Math.PI / 180;
const near = (a, b, eps, what = '') => assert.ok(Math.abs(a - b) < eps, `${what} ${a} vs ${b}`);

// --- A small TIFF/IFD writer. Entries: [tag, type, value]; value: a string
// (2), numbers (3, 4, 5, 10), a Uint8Array (7), or { ifd: entries } for a
// sub-IFD (written as a LONG offset). Offsets are from the buffer's start.
function writer(le, header) {
  const buffer = new ArrayBuffer(1 << 16), view = new DataView(buffer), bytes = new Uint8Array(buffer);
  bytes.set(header);
  let end = header.length;
  const writeIfd = entries => {
    const at = end;
    end += 2 + 12 * entries.length + 4;
    view.setUint16(at, entries.length, le);
    entries.forEach(([tag, type, value], i) => {
      const e = at + 2 + 12 * i;
      let payload;
      if (value?.ifd) payload = u32(writeIfd(value.ifd));
      else if (type === 2) payload = [...new TextEncoder().encode(value), 0];
      else if (type === 7) payload = [...value];
      else if (type === 1) payload = [...value];
      else if (type === 3) payload = value.flatMap(v => le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
      else if (type === 4) payload = value.flatMap(u32);
      else if (type === 5 || type === 10) payload = value.flatMap(v => { const d = 1e6; return [...u32(Math.round(v * d)), ...u32(d)]; });
      const count = type === 2 || type === 7 ? payload.length : value?.ifd ? 1 : value.length;
      view.setUint16(e, tag, le); view.setUint16(e + 2, type, le); view.setUint32(e + 4, count, le);
      if (payload.length <= 4) bytes.set(payload, e + 8);
      else { view.setUint32(e + 8, end, le); bytes.set(payload, end); end += payload.length + (payload.length & 1); }
    });
    return at;
  };
  // Little or big-endian 32-bit (two's complement for negatives).
  const u32 = v => { const x = v >>> 0; return le ? [x & 255, (x >> 8) & 255, (x >> 16) & 255, x >>> 24] : [x >>> 24, (x >> 16) & 255, (x >> 8) & 255, x & 255]; };
  return { writeIfd, done: () => bytes.slice(0, end), view };
}
function tiff(le, entries) {
  const w = writer(le, [...(le ? [73, 73, 42, 0] : [77, 77, 0, 42]), 0, 0, 0, 0]);
  w.view.setUint32(4, w.writeIfd(entries), le);
  return w.done();
}
// Apple's maker note: "Apple iOS\0", version 1, "MM", the IFD at 14.
function appleNote(acceleration) {
  const w = writer(false, [...new TextEncoder().encode('Apple iOS'), 0, 0, 1, 77, 77]);
  w.writeIfd([[0x0008, 10, acceleration]]);
  return w.done();
}
const jpeg = t => new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, ...new Array(14).fill(0), 0xFF, 0xE1, (t.length + 8) >> 8, (t.length + 8) & 255, ...new TextEncoder().encode('Exif'), 0, 0, ...t, 0xFF, 0xDA, 0, 2, 0xFF, 0xD9]);
const be32 = v => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
const box = (type, ...parts) => { const body = parts.flat(); return [...be32(body.length + 8), ...new TextEncoder().encode(type), ...body]; };
// A HEIF file: ftyp, meta (iinf with an Exif infe, iloc), mdat holding the
// Exif item (offset 6, "Exif\0\0", the TIFF). The item may lie far away.
function heif(t, padding = 0) {
  const item = [0, 0, 0, 6, ...new TextEncoder().encode('Exif'), 0, 0, ...t];
  const infe = box('infe', [2, 0, 0, 0], [0, 7], [0, 0], [...new TextEncoder().encode('Exif')], [0]);
  const build = offset => {
    const iloc = box('iloc', [0, 0, 0, 0], [0x44, 0x00], [0, 1], [0, 7], [0, 0], [0, 1], be32(offset), be32(item.length));
    const meta = box('meta', [0, 0, 0, 0], box('hdlr', new Array(24).fill(0)), box('iinf', [0, 0, 0, 0], [0, 1], infe), iloc);
    return [...box('ftyp', [...new TextEncoder().encode('heic')], [0, 0, 0, 0], [...new TextEncoder().encode('mif1heic')]), ...meta, ...box('free', new Array(padding).fill(0))];
  };
  const head = build(0), offset = head.length + 8;
  return new Uint8Array([...build(offset), ...box('mdat', item)]);
}
const png = t => {
  const chunk = (type, data) => [...be32(data.length), ...new TextEncoder().encode(type), ...data, 0, 0, 0, 0];
  return new Uint8Array([0x89, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', new Array(13).fill(0)), ...chunk('eXIf', [...t]), ...chunk('IEND', [])]);
};
const webp = t => {
  const data = [...new TextEncoder().encode('Exif'), 0, 0, ...t], le32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24];
  const chunk = (type, d) => [...new TextEncoder().encode(type), ...le32(d.length), ...d, ...(d.length & 1 ? [0] : [])];
  const body = [...new TextEncoder().encode('WEBP'), ...chunk('VP8 ', new Array(10).fill(0)), ...chunk('EXIF', data)];
  return new Uint8Array([...new TextEncoder().encode('RIFF'), ...le32(body.length), ...body]);
};

// An iPhone photo: everything present.
const iphone = (le, { orientation = 6, acceleration = [0, -1, 0], gps = true, offset = '+01:00' } = {}) => tiff(le, [
  [0x010F, 2, 'Apple'], [0x0110, 2, 'iPhone 15 Pro'], [0x0112, 3, [orientation]], [0x0132, 2, '2025:08:14 11:30:00'],
  [0x8769, 4, { ifd: [
    [0x9003, 2, '2025:08:14 11:29:58'], ...(offset ? [[0x9011, 2, offset]] : []), [0x9291, 2, '25'],
    [0x920A, 5, [6.765]], [0xA405, 3, [24]], [0xA002, 4, [4032]], [0xA003, 4, [3024]], [0xA404, 5, [1]],
    [0xA434, 2, 'iPhone 15 Pro back triple camera 6.765mm f/1.78'],
    ...(acceleration ? [[0x927C, 7, appleNote(acceleration)]] : []),
  ] }],
  ...(gps ? [[0x8825, 4, { ifd: [
    [1, 2, 'N'], [2, 5, [46, 12, 30.5]], [3, 2, 'E'], [4, 5, [9, 48, 0]], [5, 3, [0]],
    [6, 5, [2132.4]], [7, 5, [10, 29, 58]], [0x1D, 2, '2025:08:14'], [0x10, 2, 'T'], [0x11, 5, [231.25]], [0x1F, 5, [4.7]],
  ] }]] : []),
]);

// JPEG, both byte orders: every field.
for (const le of [false, true]) {
  const m = readPhotoMeta(jpeg(iphone(le)));
  assert.equal(m.format, 'jpeg'); assert.equal(m.exif, true);
  assert.equal(m.make, 'Apple'); assert.equal(m.model, 'iPhone 15 Pro'); assert.match(m.lens, /back triple camera/);
  assert.equal(m.orientation, 6); assert.equal(m.width, 4032); assert.equal(m.height, 3024);
  near(m.focal, 6.765, 1e-6); assert.equal(m.focal35, 24); near(m.digitalZoom, 1, 1e-9);
  assert.equal(m.taken.source, 'zone'); assert.equal(m.taken.local, '2025-08-14T11:29:58');
  assert.equal(m.taken.ms, Date.UTC(2025, 7, 14, 10, 29, 58, 250));
  near(m.gps.lat, 46 + 12 / 60 + 30.5 / 3600, 1e-9); near(m.gps.lon, 9.8, 1e-9); near(m.gps.altitude, 2132.4, 1e-6);
  near(m.gps.heading, 231.25, 1e-9); assert.equal(m.gps.headingRef, 'T'); near(m.gps.accuracy, 4.7, 1e-9);
  assert.deepEqual(m.acceleration.map(x => Math.round(x * 1e6) / 1e6), [0, -1, 0]);
  // Upright portrait, level: down is the picture's down.
  assert.ok(m.gravity.steady);
  m.gravity.down.forEach((x, i) => near(x, [0, -1, 0][i], 1e-9, 'down'));
}
// Southern and western hemispheres, below sea level, magnetic heading.
{
  const t = tiff(true, [[0x8825, 4, { ifd: [[1, 2, 'S'], [2, 5, [33, 51, 0]], [3, 2, 'W'], [4, 5, [70, 30, 0]], [5, 1, [1]], [6, 5, [12]], [0x10, 2, 'M'], [0x11, 5, [100]]] }]]);
  const m = readPhotoMeta(jpeg(t));
  near(m.gps.lat, -33.85, 1e-9); near(m.gps.lon, -70.5, 1e-9); near(m.gps.altitude, -12, 1e-9);
  assert.equal(m.gps.headingRef, 'M');
  near(photoHeading(m, () => -3), 97, 1e-9);
  assert.equal(photoHeading(m), null, 'magnetic without a declination');
  assert.equal(m.taken, null); assert.equal(m.orientation, 1); assert.equal(m.gravity, null);
}
// The picker's copy: no GPS block. The time then comes from the zone;
// without the zone, from the device's clock (a guess, marked).
{
  const m = readPhotoMeta(jpeg(iphone(false, { gps: false })));
  assert.equal(m.gps, null); assert.equal(photoHeading(m), null); assert.equal(m.taken.source, 'zone');
  const local = readPhotoMeta(jpeg(iphone(false, { gps: false, offset: null })));
  assert.equal(local.taken.source, 'device');
  assert.equal(local.taken.ms, new Date(2025, 7, 14, 11, 29, 58, 250).getTime());
  // With GPS but no zone: the GPS clock (UTC).
  const g = readPhotoMeta(jpeg(iphone(false, { offset: null })));
  assert.equal(g.taken.source, 'gps'); assert.equal(g.taken.ms, Date.UTC(2025, 7, 14, 10, 29, 58));
}
// HEIF (the Exif item inside the bytes, and past a short head read from a
// Blob), PNG, WebP.
{
  const t = iphone(true);
  for (const file of [heif(t), png(t), webp(t)]) {
    const m = readPhotoMeta(file);
    assert.equal(m.exif, true, m.format); near(m.gps.heading, 231.25, 1e-9, m.format); assert.equal(m.focal35, 24);
  }
  assert.deepEqual(['heif', 'png', 'webp'], [heif(t), png(t), webp(t)].map(f => readPhotoMeta(f).format));
  const far = heif(t, 5000), head = readPhotoMeta(far.subarray(0, 1000));
  assert.equal(head.exif, false); assert.ok(head.range, 'the item lies past the head');
  const m = await photoMetaFromFile(new Blob([far]), { head: 1000 });
  assert.equal(m.exif, true); near(m.gps.lat, 46.208472, 1e-6); assert.equal(m.range, undefined);
  // A head that cuts the meta box itself (a real iPhone's is ~5 KB).
  const cut = await photoMetaFromFile(new Blob([far]), { head: 100 });
  assert.equal(cut.exif, true); near(cut.gps.heading, 231.25, 1e-9);
}
// No metadata, broken metadata, not an image: empty, never a throw.
{
  for (const bytes of [new Uint8Array([0xFF, 0xD8, 0xFF, 0xDA, 0, 2]), new Uint8Array([1, 2, 3]), new Uint8Array(0), jpeg(new Uint8Array([77, 77, 0, 42, 0, 0, 255, 255]))]) {
    const m = readPhotoMeta(bytes);
    assert.equal(m.exif, false); assert.equal(m.gps, null); assert.equal(m.orientation, 1);
  }
  const truncated = jpeg(iphone(false)).subarray(0, 120);
  assert.doesNotThrow(() => readPhotoMeta(truncated));
}

// --- Gravity → the camera. A camera (true rotation V, any roll and tilt)
// gives Apple's acceleration through the sensor's frame and the picture's
// orientation; reading it back must rebuild V.
// The camera's frame is (left, up, forward); the picture's (right, up, forward).
const rolled = (V, roll) => { const c = Math.cos(roll * RAD), s = Math.sin(roll * RAD); return [...[0, 1, 2].map(i => c * V[i] + s * V[3 + i]), ...[0, 1, 2].map(i => -s * V[i] + c * V[3 + i]), V[6], V[7], V[8]]; };
const STORED = { // upright [right, up] → stored [right, up] (inverse of photometa's UPRIGHT)
  1: ([x, y]) => [x, y], 2: ([x, y]) => [-x, y], 3: ([x, y]) => [-x, -y], 4: ([x, y]) => [x, -y],
  5: ([x, y]) => [-y, -x], 6: ([x, y]) => [-y, x], 7: ([x, y]) => [y, x], 8: ([x, y]) => [y, -x],
};
// Down in the camera's frame is V·(0, 0, −1); in the picture's, x flips.
const accelerationFor = (V, orientation) => {
  const [right, up, forward] = [V[2], -V[5], -V[8]], [sr, su] = STORED[orientation]([right, up]);
  return [su, -sr, -forward]; // stored right = device bottom (−y), stored up = device right (x), forward = −z
};
for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8]) {
  for (const [az, alt, roll] of [[0, 0, 0], [231, 12, 0], [80, -20, 7], [300, 35, -15], [10, 3, 170]]) {
    const V = rolled(cameraRotation(az, alt), roll), g = pictureGravity(accelerationFor(V, orientation), orientation);
    const t = tiltOf(g.down);
    near(t.alt, alt, 1e-9, `altitude o${orientation}`);
    const W = photoRotation(az, g.down);
    for (let i = 0; i < 9; i++) near(W[i], V[i], 1e-9, `rotation o${orientation} ${az}/${alt}/${roll}`);
  }
}
// Roll's sign: a camera turned anticlockwise (as its user sees it) sees the
// horizon rise to the right.
for (const roll of [10, -10]) {
  const V = rolled(cameraRotation(0, 0), roll), t = tiltOf(pictureGravity(accelerationFor(V, 6), 6).down);
  // Picture y (down) of horizon points 20° west and east of the line of sight.
  const y = az => { const w = [Math.sin(az * RAD), Math.cos(az * RAD), 0], v = [0, 1, 2].map(r => V[3 * r] * w[0] + V[3 * r + 1] * w[1] + V[3 * r + 2] * w[2]); return -v[1] / v[2]; };
  assert.equal(y(20) < y(-20), t.roll > 0, `roll ${t.roll}`);
}
// The documented Apple samples: upright portrait shot (Orientation 6) with
// the acceleration about (0, −1, 0) is level; tilted up 10°, z = sin 10°.
{
  near(tiltOf(pictureGravity([0, -1, 0], 6).down).alt, 0, 1e-9);
  near(tiltOf(pictureGravity([0, -Math.cos(10 * RAD), Math.sin(10 * RAD)], 6).down).alt, 10, 1e-9);
  near(tiltOf(pictureGravity([-1, 0, 0], 1).down).roll, 0, 1e-9, 'landscape, top to the left');
  near(tiltOf(pictureGravity([1, 0, 0], 3).down).roll, 0, 1e-9, 'landscape, top to the right');
  assert.equal(pictureGravity([0, -1.4, 0], 6).steady, false, 'moving');
}
// Level when there is no gravity: cameraRotation's camera.
{
  const V = photoRotation(123), C = cameraRotation(123, 0);
  for (let i = 0; i < 9; i++) near(V[i], C[i], 1e-12);
}
// Focal length from the 35 mm equivalent: 4:3 is phonecamera.js's unit
// (mm / 34.6), other shapes keep the diagonal's field of view.
{
  const m = { focal35: 26 };
  near(photoFocal(m, 4032, 3024), 26 / (.8 * Math.hypot(36, 24)), 1e-12);
  near(photoFocal(m, 3024, 4032), photoFocal(m, 4032, 3024), 1e-12, 'portrait');
  near(photoFocal(m, 3024, 3024), 26 / Math.hypot(36, 24) * Math.SQRT2, 1e-12, 'square');
  assert.equal(photoFocal({ focal35: null }, 4032, 3024), null);
}
// --- Writing: a saved picture (a plain JPEG from a canvas) gets the
// original's metadata, with the place and direction found by Terra.
{
  const canvasJpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, ...new TextEncoder().encode('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xFF, 0xDA, 0, 2, 1, 2, 3, 0xFF, 0xD9]);
  const text = bytes => new TextDecoder('latin1').decode(bytes);
  for (const le of [false, true]) {
    const original = await originalExif(new Blob([jpeg(iphone(le))]));
    assert.equal(original.le, le);
    // A place found in Terra: everything about the position is new.
    const out = withExif(canvasJpeg, exifBlock({ lat: 46.21, lon: 9.79, altitude: 2140.5, accuracy: 25, heading: 233.4, width: 1600, height: 1200, focal35: 25, software: 'Terra', comment: 'Terra outline: test.' }, original));
    const m = readPhotoMeta(out);
    assert.equal(m.exif, true); assert.equal(m.orientation, 1, 'upright');
    near(m.gps.lat, 46.21, 1e-7); near(m.gps.lon, 9.79, 1e-7); near(m.gps.altitude, 2140.5, .01); near(m.gps.accuracy, 25, .01);
    near(m.gps.heading, 233.4, .01); assert.equal(m.gps.headingRef, 'T');
    assert.equal(m.width, 1600); assert.equal(m.height, 1200);
    // Kept from the original: camera, lens, time, its lens equivalent, Apple's note.
    assert.equal(m.model, 'iPhone 15 Pro'); assert.match(m.lens, /back triple camera/); assert.equal(m.focal35, 24);
    assert.equal(m.taken.ms, Date.UTC(2025, 7, 14, 10, 29, 58, 250)); assert.deepEqual(m.acceleration.map(Math.round), [0, -1, 0]);
    assert.ok(text(out).includes('ASCII\0\0\0Terra outline: test.'), 'comment');
    assert.ok(text(out).includes('Terra'), 'software');
    // The canvas's own segments stay, once.
    assert.equal(text(out).split('JFIF').length, 2); assert.equal(text(out).split('Exif\0\0').length, 2);
    // Saving again (over an EXIF already there) replaces it.
    const twice = withExif(out, exifBlock({ lat: 1, lon: 2, heading: 10 }, null)), again = readPhotoMeta(twice);
    near(again.gps.heading, 10, .01); near(again.gps.lat, 1, 1e-9); assert.equal(again.model, null, 'the old block is gone');
    assert.equal(text(twice).split('Exif\0\0').length, 2);
  }
  // The photo's own place taken as exact: its position, altitude and
  // accuracy stay as the phone wrote them; only the direction is Terra's.
  {
    const original = await originalExif(new Blob([jpeg(iphone(false))]));
    const m = readPhotoMeta(withExif(canvasJpeg, exifBlock({ heading: 229.9, software: 'Terra' }, original)));
    near(m.gps.lat, 46 + 12 / 60 + 30.5 / 3600, 1e-9); near(m.gps.altitude, 2132.4, 1e-6); near(m.gps.accuracy, 4.7, 1e-9);
    near(m.gps.heading, 229.9, .01); assert.equal(m.gps.headingRef, 'T');
  }
  // No original metadata (a pasted image): all from Terra, time included.
  {
    const m = readPhotoMeta(withExif(canvasJpeg, exifBlock({ lat: -33.5, lon: -70.25, altitude: -3, heading: 5, taken: { ms: Date.UTC(2026, 0, 2, 3, 4, 5), local: '2026-01-02T00:04:05', offset: -180 }, focal35: 26 })));
    near(m.gps.lat, -33.5, 1e-7); near(m.gps.lon, -70.25, 1e-7); near(m.gps.altitude, -3, .01);
    assert.equal(m.taken.source, 'zone'); assert.equal(m.taken.ms, Date.UTC(2026, 0, 2, 3, 4, 5)); assert.equal(m.focal35, 26); assert.equal(m.make, null);
  }
  // HEIC originals too; nothing found: null.
  assert.equal((await originalExif(new Blob([heif(iphone(true), 3000)]), { head: 200 })).le, true);
  assert.equal(await originalExif(new Blob([new Uint8Array([1, 2, 3])])), null);
  assert.throws(() => withExif(new Uint8Array([1, 2]), new Uint8Array(8)));
}
// A clock without its zone, read in the zone of the photo's place: Tokyo
// in summer (+9), New York just after the clocks went forward (−4), with
// the sub-second kept; left alone with a zone, without a place, or when
// the place has no known zone.
{
  const at = (local, sub = 0) => ({ taken: { ms: Date.parse(local) + sub, source: 'device', local }, gps: { lat: 0, lon: 0 } });
  const tokyo = takenAtPlace(at('2026-07-01T22:00:00', 250), () => 'Asia/Tokyo');
  assert.deepEqual([tokyo.taken.ms, tokyo.taken.source, tokyo.taken.zone], [Date.UTC(2026, 6, 1, 13, 0, 0, 250), 'place', 'Asia/Tokyo']);
  assert.equal(takenAtPlace(at('2026-03-08T03:30:00'), () => 'America/New_York').taken.ms, Date.UTC(2026, 2, 8, 7, 30));
  assert.equal(takenAtPlace(at('2026-11-01T12:00:00'), () => 'America/New_York').taken.ms, Date.UTC(2026, 10, 1, 17));
  const zoned = { taken: { ms: 1, source: 'zone', local: '2026-07-01T22:00:00' }, gps: { lat: 0, lon: 0 } };
  assert.equal(takenAtPlace(zoned, () => 'Asia/Tokyo'), zoned);
  const nowhere = { ...at('2026-07-01T22:00:00'), gps: null };
  assert.equal(takenAtPlace(nowhere, () => 'Asia/Tokyo'), nowhere);
  const unknown = at('2026-07-01T22:00:00');
  assert.equal(takenAtPlace(unknown, () => null), unknown);
  assert.equal(takenAtPlace(unknown, () => 'Not/AZone'), unknown);
}
console.log('photometa: ok');

// A photo's metadata, for drawing the panorama over a picture taken earlier:
// where and when it was taken, where the camera pointed, its lens and how
// it was held. EXIF in JPEG, HEIF/HEIC, PNG, WebP and TIFF. Pure functions
// (no DOM, except photoMetaFromFile's Blob), so Node can test them.
//
// What survives depends on the route: iOS Safari's photo picker drops the
// GPS block (position and heading) unless Options → Location is on, but
// keeps the time, the lens and Apple's own notes (gravity); pasted images
// are re-encoded without any metadata.

const RAD = Math.PI / 180;
// The 35 mm frame's diagonal: FocalLengthIn35mmFilm keeps the field of view
// across the diagonal (CIPA DC-008).
export const FULL_FRAME_DIAGONAL = Math.hypot(36, 24);

// --- TIFF structures (EXIF's container). Offsets inside an IFD are from
// `base` (the TIFF header; Apple's maker note: the note's own start).
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
const text = (view, at, length) => {
  let s = '';
  for (let i = 0; i < length; i++) { const c = view.getUint8(at + i); if (!c) break; s += String.fromCharCode(c); }
  return s.trim();
};
function decode(view, le, type, count, at) {
  if (type === 2) return text(view, at, count);
  if (type === 7) return { at, length: count };
  const out = [];
  for (let i = 0; i < count; i++) {
    const p = at + i * SIZES[type];
    switch (type) {
      case 1: out.push(view.getUint8(p)); break;
      case 3: out.push(view.getUint16(p, le)); break;
      case 4: out.push(view.getUint32(p, le)); break;
      case 5: out.push(view.getUint32(p, le) / view.getUint32(p + 4, le)); break;
      case 6: out.push(view.getInt8(p)); break;
      case 8: out.push(view.getInt16(p, le)); break;
      case 9: out.push(view.getInt32(p, le)); break;
      case 10: out.push(view.getInt32(p, le) / view.getInt32(p + 4, le)); break;
      case 11: out.push(view.getFloat32(p, le)); break;
      case 12: out.push(view.getFloat64(p, le)); break;
    }
  }
  return out;
}
// One IFD as a Map tag → value (a string, an array of numbers, or
// { at, length } for undefined bytes). Entries pointing outside are skipped.
function readIfd(view, le, base, at) {
  const tags = new Map();
  if (!(at >= 0 && at + 2 <= view.byteLength)) return tags;
  const n = view.getUint16(at, le);
  for (let i = 0; i < Math.min(n, 512); i++) {
    const e = at + 2 + 12 * i;
    if (e + 12 > view.byteLength) break;
    const tag = view.getUint16(e, le), type = view.getUint16(e + 2, le), count = view.getUint32(e + 4, le), size = SIZES[type];
    if (!size || count > 1 << 20) continue;
    const length = size * count, data = length <= 4 ? e + 8 : base + view.getUint32(e + 8, le);
    if (data + length > view.byteLength) continue;
    tags.set(tag, decode(view, le, type, count, data));
  }
  return tags;
}
const first = (tags, tag) => { const v = tags.get(tag); return Array.isArray(v) && Number.isFinite(v[0]) ? v[0] : null; };
const string = (tags, tag) => { const v = tags.get(tag); return typeof v === 'string' && v ? v : null; };

// "YYYY:MM:DD HH:MM:SS" → its fields, or null.
const wallClock = s => {
  const m = /^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(s || '');
  return m && m.slice(1).map(Number);
};
// "+01:00" → minutes east of UTC, or null.
const zoneOffset = s => {
  const m = /^([+-])(\d\d):?(\d\d)$/.exec((s || '').trim());
  return m ? (m[1] === '-' ? -1 : 1) * (60 * +m[2] + +m[3]) : null;
};
const iso = f => `${f[0]}-${String(f[1]).padStart(2, '0')}-${String(f[2]).padStart(2, '0')}T${f.slice(3).map(x => String(x).padStart(2, '0')).join(':')}`;

// Apple's maker note ("Apple iOS", big-endian IFD at 14, offsets from the
// note's start): tag 8 is the acceleration (gravity) when the photo was
// taken, in g, in the device's frame: x right, y toward the top, z out of
// the screen (Core Motion's axes; at rest it points down).
function appleNote(view, note) {
  if (!note || note.length < 16 || text(view, note.at, 9) !== 'Apple iOS') return null;
  const le = text(view, note.at + 12, 2) === 'II';
  const tags = readIfd(view, le, note.at, note.at + 14), a = tags.get(8);
  return { acceleration: Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? a : null };
}

// The TIFF block at `start`: the fields photoMeta returns (without format).
function parseTiff(bytes, start) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const order = text(view, start, 2), le = order === 'II';
  if ((order !== 'II' && order !== 'MM') || view.getUint16(start + 2, le) !== 42) return null;
  const at0 = start + view.getUint32(start + 4, le);
  if (at0 + 2 > view.byteLength) return null;
  const ifd0 = readIfd(view, le, start, at0);
  const sub = tag => { const at = first(ifd0, tag); return at === null ? new Map() : readIfd(view, le, start, start + at); };
  const exif = sub(0x8769), gps = sub(0x8825);
  const orientation = first(ifd0, 0x0112);
  const meta = {
    make: string(ifd0, 0x010F), model: string(ifd0, 0x0110), lens: string(exif, 0xA434),
    orientation: orientation >= 1 && orientation <= 8 ? orientation : 1,
    width: first(exif, 0xA002), height: first(exif, 0xA003),
    focal: first(exif, 0x920A), focal35: first(exif, 0xA405) || null, digitalZoom: first(exif, 0xA404),
    taken: null, gps: null, acceleration: null,
  };
  // The time: the original's wall clock with its zone, else the GPS clock
  // (UTC), else the wall clock read in this device's zone (a guess).
  const clock = wallClock(string(exif, 0x9003) || string(ifd0, 0x0132));
  const offset = zoneOffset(string(exif, 0x9011) || string(exif, 0x9010));
  const subsec = string(exif, 0x9291), ms = subsec && /^\d+$/.test(subsec) ? Math.round(+`0.${subsec}` * 1000) : 0;
  const gpsDate = wallClock(`${string(gps, 0x1D) || ''} 00:00:00`), gpsTime = gps.get(0x07);
  const gpsMs = gpsDate && Array.isArray(gpsTime) && gpsTime.length === 3 && gpsTime.every(Number.isFinite)
    ? Date.UTC(gpsDate[0], gpsDate[1] - 1, gpsDate[2]) + Math.round((gpsTime[0] * 3600 + gpsTime[1] * 60 + gpsTime[2]) * 1000) : null;
  if (clock && offset !== null) meta.taken = { ms: Date.UTC(clock[0], clock[1] - 1, clock[2], clock[3], clock[4], clock[5]) + ms - offset * 60000, source: 'zone', local: iso(clock) };
  // The GPS clock is UTC; trusted only near the wall clock (any zone).
  else if (gpsMs !== null && (!clock || Math.abs(gpsMs - Date.UTC(clock[0], clock[1] - 1, clock[2], clock[3], clock[4], clock[5])) < 15 * 3600e3)) meta.taken = { ms: gpsMs, source: 'gps', local: clock ? iso(clock) : null };
  else if (clock) meta.taken = { ms: new Date(clock[0], clock[1] - 1, clock[2], clock[3], clock[4], clock[5]).getTime() + ms, source: 'device', local: iso(clock) };
  // Position, height and heading. (0, 0) is a placeholder some apps write.
  const dms = tag => { const v = gps.get(tag); return Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) ? v[0] + v[1] / 60 + v[2] / 3600 : null; };
  let lat = dms(2), lon = dms(4);
  if (lat !== null && lon !== null && (lat || lon) && lat <= 90 && lon <= 180) {
    if (string(gps, 1) === 'S') lat = -lat;
    if (string(gps, 3) === 'W') lon = -lon;
    const altitude = first(gps, 6), heading = first(gps, 0x11);
    meta.gps = {
      lat, lon,
      altitude: altitude === null ? null : first(gps, 5) === 1 ? -altitude : altitude,
      accuracy: first(gps, 0x1F),
      heading: heading !== null && heading >= 0 && heading <= 360 ? heading % 360 : null,
      headingRef: string(gps, 0x10) === 'M' ? 'M' : 'T',
    };
  }
  const note = appleNote(view, exif.get(0x927C));
  if (note?.acceleration) meta.acceleration = note.acceleration;
  return meta;
}

// --- Containers: where the TIFF block starts, or (HEIF) the byte range of
// the Exif item when it lies past the bytes given.
const ascii = (bytes, at, n) => at + n <= bytes.length ? String.fromCharCode(...bytes.subarray(at, at + n)) : '';
const be32 = (bytes, at) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
const be16 = (bytes, at) => (bytes[at] << 8) | bytes[at + 1];
const le32 = (bytes, at) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

function jpegExif(bytes) {
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xFF) return null;
    const marker = bytes[i + 1];
    if (marker === 0xFF) { i++; continue; }
    if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }
    if (marker === 0xDA || marker === 0xD9) return null;
    const length = be16(bytes, i + 2);
    if (marker === 0xE1 && ascii(bytes, i + 4, 6) === 'Exif\0\0') return { tiff: i + 10 };
    i += 2 + length;
  }
  return null;
}
function pngExif(bytes) {
  for (let i = 8; i + 8 <= bytes.length;) {
    const length = be32(bytes, i), type = ascii(bytes, i + 4, 4);
    if (type === 'eXIf') return { tiff: i + 8 };
    if (type === 'IEND') return null;
    i += 12 + length;
  }
  return null;
}
function webpExif(bytes) {
  for (let i = 12; i + 8 <= bytes.length;) {
    const type = ascii(bytes, i, 4), length = le32(bytes, i + 4);
    if (type === 'EXIF') return { tiff: i + 8 + (ascii(bytes, i + 8, 6) === 'Exif\0\0' ? 6 : 0) };
    i += 8 + length + (length & 1);
  }
  return null;
}
// ISO BMFF boxes in [start, end): { type, at (payload), end }.
function* boxes(bytes, start, end) {
  for (let i = start; i + 8 <= end;) {
    let size = be32(bytes, i), header = 8;
    const type = ascii(bytes, i + 4, 4);
    if (size === 1) { size = be32(bytes, i + 8) * 2 ** 32 + be32(bytes, i + 12); header = 16; } else if (size === 0) size = end - i;
    if (size < header) return;
    yield { type, at: i + header, end: Math.min(end, i + size) };
    i += size;
  }
}
// HEIF: the Exif item's extent, from the meta box's iinf and iloc. Its data
// begins with a 4-byte offset to the TIFF header.
function heifExif(bytes) {
  const meta = [...boxes(bytes, 0, bytes.length)].find(b => b.type === 'meta');
  if (!meta) return null;
  const children = [...boxes(bytes, meta.at + 4, meta.end)];
  const iinf = children.find(b => b.type === 'iinf'), iloc = children.find(b => b.type === 'iloc');
  if (!iinf || !iloc) return null;
  let id = null;
  const iinfVersion = bytes[iinf.at];
  for (const infe of boxes(bytes, iinf.at + 4 + (iinfVersion ? 4 : 2), iinf.end)) {
    if (infe.type !== 'infe') continue;
    const version = bytes[infe.at], p = infe.at + 4;
    if (version < 2) continue;
    const item = version === 2 ? be16(bytes, p) : be32(bytes, p), type = ascii(bytes, p + (version === 2 ? 4 : 6), 4);
    if (type === 'Exif') { id = item; break; }
  }
  if (id === null) return null;
  const version = bytes[iloc.at];
  let p = iloc.at + 4;
  const offsetSize = bytes[p] >> 4, lengthSize = bytes[p] & 15, baseSize = bytes[p + 1] >> 4, indexSize = version ? bytes[p + 1] & 15 : 0;
  p += 2;
  const read = size => { const v = size === 4 ? be32(bytes, p) : size === 8 ? be32(bytes, p) * 2 ** 32 + be32(bytes, p + 4) : size === 2 ? be16(bytes, p) : 0; p += size; return v; };
  const count = version < 2 ? read(2) : read(4);
  for (let n = 0; n < count && p < iloc.end; n++) {
    const item = version < 2 ? read(2) : read(4), method = version ? read(2) & 15 : 0;
    read(2); // data reference
    const base = read(baseSize), extents = read(2), list = [];
    for (let e = 0; e < extents; e++) { if (version && indexSize) read(indexSize); list.push([base + read(offsetSize), read(lengthSize)]); }
    // Only data in the file itself (construction method 0), in one piece.
    if (item === id) return method === 0 && list.length === 1 ? { range: list[0] } : null;
  }
  return null;
}
// The format and where its EXIF is: { format, tiff } or { format, range }.
export function locateExif(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const found = (format, place) => ({ format, ...(place || {}) });
  if (b[0] === 0xFF && b[1] === 0xD8) return found('jpeg', jpegExif(b));
  if (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n') return found('png', pngExif(b));
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return found('webp', webpExif(b));
  if (ascii(b, 4, 4) === 'ftyp') {
    const heif = heifExif(b);
    if (heif && heif.range[0] + heif.range[1] <= b.length) return found('heif', { tiff: heif.range[0] + 4 + be32(b, heif.range[0]) });
    return found('heif', heif);
  }
  if (ascii(b, 0, 4) === 'II*\0' || ascii(b, 0, 4) === 'MM\0*') return found('tiff', { tiff: 0 });
  return found(null, null);
}
const EMPTY = { make: null, model: null, lens: null, orientation: 1, width: null, height: null, focal: null, focal35: null, digitalZoom: null, taken: null, gps: null, acceleration: null };
// The metadata of a whole image file (or of its start: JPEG's EXIF is in the
// first 64 KiB, HEIF's may need photoMetaFromFile). Fields are null when
// absent; `exif` says whether any EXIF was found.
export function readPhotoMeta(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), at = locateExif(b);
  let parsed = null;
  try { parsed = at.tiff !== undefined ? parseTiff(b, at.tiff) : null; } catch { parsed = null; }
  return withGravity({ format: at.format, exif: !!parsed, ...EMPTY, ...(parsed || {}), ...(at.range && !parsed ? { range: at.range } : {}) });
}
// A HEIF item's bytes (offset to the TIFF header, then the header).
function exifItem(bytes) {
  const b = new Uint8Array(bytes);
  try { return b.length >= 4 ? parseTiff(b, 4 + be32(b, 0)) : null; } catch { return null; }
}
// A picked or pasted file (Blob): reads its start, and HEIF's Exif item
// where it is.
// A wall clock ("YYYY-MM-DDTHH:MM:SS") in an IANA zone, as UTC (ms): the
// zone's offset (Intl) at a first guess, then at the result, for the days
// the clocks change.
function zonedMs(local, zone) {
  const f = wallClock(local);
  if (!f) return null;
  const wall = Date.UTC(f[0], f[1] - 1, f[2], f[3], f[4], f[5]);
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const offset = ms => {
    const p = Object.fromEntries(format.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
  };
  return wall - offset(wall - offset(wall));
}
// A photo whose clock has no zone (most cameras write none) but which has
// its place: the clock read in the zone of that place, from zoneAt(lat,
// lon) (an IANA name), rather than in this device's zone. Source 'place',
// with the zone; otherwise the meta unchanged.
export function takenAtPlace(meta, zoneAt) {
  const taken = meta?.taken;
  if (!taken || taken.source !== 'device' || !taken.local || !meta.gps) return meta;
  try {
    const zone = zoneAt(meta.gps.lat, meta.gps.lon), ms = zone && zonedMs(taken.local, zone);
    return Number.isFinite(ms) ? { ...meta, taken: { ...taken, ms: ms + ((taken.ms % 1000) + 1000) % 1000, source: 'place', zone } } : meta;
  } catch { return meta; }
}

export async function photoMetaFromFile(file, { head = 512 * 1024 } = {}) {
  let meta = readPhotoMeta(await file.slice(0, head).arrayBuffer());
  // A HEIF whose meta box runs past the head: read on (at most 16 MiB).
  if (meta.format === 'heif' && !meta.exif && !meta.range && file.size > head) meta = readPhotoMeta(await file.slice(0, Math.min(file.size, 1 << 24)).arrayBuffer());
  if (meta.exif || !meta.range) return meta;
  const [offset, length] = meta.range, parsed = length < 1 << 22 ? exifItem(await file.slice(offset, offset + length).arrayBuffer()) : null;
  const { range, ...rest } = meta;
  return parsed ? withGravity({ ...rest, exif: true, ...parsed }) : rest;
}

// --- Gravity in the upright picture. The stored pixels lie as the sensor
// does: their top along the device's right edge, their right along its
// bottom (iPhone: Orientation 1 is landscape with the top to the left), the
// camera looking out of the back. Orientation (1–8) turns them upright.
// Vectors in the picture's frame: [right, up, forward].
const UPRIGHT = {
  1: ([x, y]) => [x, y], 2: ([x, y]) => [-x, y], 3: ([x, y]) => [-x, -y], 4: ([x, y]) => [x, -y],
  5: ([x, y]) => [-y, -x], 6: ([x, y]) => [y, -x], 7: ([x, y]) => [y, x], 8: ([x, y]) => [-y, x],
};
// Apple's acceleration → the downward direction in the upright picture, or
// null. `steady`: about 1 g (not taken while moving or turning).
export function pictureGravity(acceleration, orientation = 1) {
  if (!acceleration) return null;
  const [ax, ay, az] = acceleration, g = Math.hypot(ax, ay, az);
  if (!(g > .2)) return null;
  const stored = [-ay / g, ax / g], [right, up] = (UPRIGHT[orientation] || UPRIGHT[1])(stored);
  return { down: [right, up, -az / g], steady: Math.abs(g - 1) < .15 };
}
function withGravity(meta) { return { ...meta, gravity: pictureGravity(meta.acceleration, meta.orientation) }; }
// The camera's tilt from the gravity (degrees): the altitude of the line of
// sight, and the roll: > 0 when down leans to the picture's right, so the
// horizon rises to the right (the camera was turned anticlockwise).
export function tiltOf(down) {
  const [r, u, f] = down;
  return { alt: Math.asin(Math.max(-1, Math.min(1, -f))) / RAD, roll: Math.atan2(r, -u) / RAD };
}

// The true heading of the line of sight (degrees), or null: a magnetic one
// is turned by the declination at the place (declination(lat, lon) in
// degrees, e.g. js/geomag.js).
export function photoHeading(meta, declination = null) {
  const g = meta.gps;
  if (!g || g.heading === null) return null;
  if (g.headingRef !== 'M') return g.heading;
  return declination ? ((g.heading + declination(g.lat, g.lon)) % 360 + 360) % 360 : null;
}
// The focal length in units of the picture's long side (phonecamera.js and
// twopoint.js's unit), for an upright picture width × height: from the
// 35 mm equivalent, which keeps the diagonal's field of view. Null without.
export function photoFocal(meta, width, height) {
  return meta.focal35 > 0 && width > 0 && height > 0 ? meta.focal35 / FULL_FRAME_DIAGONAL * Math.hypot(width, height) / Math.max(width, height) : null;
}
// The camera of the photo: a world-to-camera rotation (rows: the camera's
// left, up and forward axes in [east, north, up], as js/twopoint.js and
// terra/mountains.js's cameraRotation) from the heading of the line of
// sight (degrees) and the downward direction in the picture ([right, up,
// forward]; level when omitted).
export function photoRotation(heading, down = [0, -1, 0]) {
  const norm = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // In the camera's frame (left, up, forward): the world's up, the
  // horizontal line of sight and the horizontal to its right.
  const up = norm([down[0], -down[1], -down[2]]);
  let h = [-up[2] * up[0], -up[2] * up[1], 1 - up[2] * up[2]];
  // Looking straight up or down: the picture's top gives the heading.
  if (Math.hypot(...h) < 1e-3) h = [-up[1] * up[0], 1 - up[1] * up[1], -up[1] * up[2]];
  h = norm(h);
  const r = cross(h, up), a = heading * RAD;
  const C = [h, r, up], W = [[Math.sin(a), Math.cos(a), 0], [Math.cos(a), -Math.sin(a), 0], [0, 0, 1]];
  return [0, 1, 2].flatMap(i => [0, 1, 2].map(j => C[0][i] * W[0][j] + C[1][i] * W[1][j] + C[2][i] * W[2][j]));
}

// --- Writing: an EXIF block for a picture Terra saves (the photo with its
// outline): the original's metadata where there was any (camera, lens,
// exposure, time, Apple's notes), with where it was taken and where the
// camera looked put in as standard tags (GPSImgDirection: true north).
// Dropped: the thumbnail (it shows no outline), pointers that would no
// longer hold (interoperability IFD, maker notes whose offsets are not
// their own), and the orientation (the saved picture is upright).

// The original's IFDs as raw entries ({ tag, type, count, raw bytes }), in
// its own byte order: { le, ifd0, exif, gps } or null.
function rawTiff(bytes, start) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const order = text(view, start, 2), le = order === 'II';
  if ((order !== 'II' && order !== 'MM') || view.getUint16(start + 2, le) !== 42) return null;
  const read = at => {
    const out = [];
    if (!(at >= 0 && at + 2 <= view.byteLength)) return out;
    const n = view.getUint16(at, le);
    for (let i = 0; i < Math.min(n, 512); i++) {
      const e = at + 2 + 12 * i;
      if (e + 12 > view.byteLength) break;
      const tag = view.getUint16(e, le), type = view.getUint16(e + 2, le), count = view.getUint32(e + 4, le), size = SIZES[type];
      if (!size || count > 1 << 20) continue;
      const length = size * count, data = length <= 4 ? e + 8 : start + view.getUint32(e + 8, le);
      if (data + length > view.byteLength) continue;
      out.push({ tag, type, count, raw: bytes.slice(data, data + length), at: data });
    }
    return out;
  };
  const ifd0 = read(start + view.getUint32(start + 4, le)), pointer = tag => ifd0.find(e => e.tag === tag);
  const sub = tag => { const e = pointer(tag); return e ? read(start + (le ? e.raw[0] | e.raw[1] << 8 | e.raw[2] << 16 | e.raw[3] << 24 : e.raw[0] << 24 | e.raw[1] << 16 | e.raw[2] << 8 | e.raw[3]) >>> 0) : []; };
  return { le, ifd0, exif: sub(0x8769), gps: sub(0x8825) };
}
// The original EXIF of a picture file (as photoMetaFromFile finds it), raw.
export async function originalExif(file, { head = 512 * 1024 } = {}) {
  try {
    let b = new Uint8Array(await file.slice(0, head).arrayBuffer()), at = locateExif(b);
    if (at.format === 'heif' && at.tiff === undefined && !at.range && file.size > head) { b = new Uint8Array(await file.slice(0, Math.min(file.size, 1 << 24)).arrayBuffer()); at = locateExif(b); }
    if (at.tiff !== undefined) return rawTiff(b, at.tiff);
    if (!at.range || at.range[1] > 1 << 22) return null;
    const item = new Uint8Array(await file.slice(at.range[0], at.range[0] + at.range[1]).arrayBuffer());
    return item.length >= 4 ? rawTiff(item, 4 + be32(item, 0)) : null;
  } catch { return null; }
}
// fields: { lat, lon, altitude (m), accuracy (m), heading (degrees, true),
// taken: { ms, local, offset (minutes east of UTC) }, focal35 (mm), width,
// height, software, comment }; absent fields are left out, or kept from
// `original` (originalExif's result), which also wins for the time, the
// lens and any comment. Returns the TIFF bytes.
export function exifBlock(fields, original = null) {
  const le = !!original?.le, bytes = [];
  const u16 = v => le ? [v & 255, (v >> 8) & 255] : [(v >> 8) & 255, v & 255];
  const u32 = v => le ? [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255] : [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  // A new entry: value a string (2), numbers (1, 3, 4), [numerator,
  // denominator] pairs (5) or bytes (7).
  const entry = (tag, type, value) => {
    const ascii = c => c.charCodeAt(0) < 128 ? c.charCodeAt(0) : 63; // '?' for what ASCII lacks
    const raw = type === 2 ? [...value].map(ascii).concat(0) : type === 1 || type === 7 ? [...value] : type === 3 ? value.flatMap(u16) : type === 4 ? value.flatMap(u32) : value.flatMap(([n, d]) => [...u32(n), ...u32(d)]);
    return { tag, type, count: type === 2 || type === 1 || type === 7 ? raw.length : value.length, raw };
  };
  // The original's entries, less `drop`, with `put` (new entries) in place.
  const merge = (kept = [], put, drop = []) => {
    const out = new Map(kept.filter(e => !drop.includes(e.tag)).map(e => [e.tag, e]));
    for (const e of put) if (e) out.set(e.tag, e);
    return [...out.values()].sort((a, b) => a.tag - b.tag);
  };
  const writeIfd = entries => {
    const at = bytes.length;
    bytes.push(...u16(entries.length), ...new Array(12 * entries.length + 4).fill(0));
    entries.forEach(({ tag, type, count, raw, ifd }, i) => {
      const e = at + 2 + 12 * i;
      bytes.splice(e, 8, ...u16(tag), ...u16(ifd ? 4 : type), ...u32(ifd ? 1 : count));
      if (ifd) bytes.splice(e + 8, 4, ...u32(writeIfd(ifd)));
      else if (raw.length <= 4) bytes.splice(e + 8, 4, ...raw, ...new Array(4 - raw.length).fill(0));
      else { bytes.splice(e + 8, 4, ...u32(bytes.length)); bytes.push(...raw, ...(raw.length & 1 ? [0] : [])); }
    });
    return at;
  };
  const rational = (v, d) => [Math.round(Math.abs(v) * d), d];
  const dms = v => { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60); return [[d, 1], [m, 1], rational((a - d) * 3600 - m * 60, 10000)]; };
  const f = fields, has = Number.isFinite, pad = n => String(n).padStart(2, '0');
  const position = has(f.lat) && has(f.lon), had = tag => original?.gps?.some(e => e.tag === tag);
  // A new position replaces the old one's accuracy too.
  const gps = position || has(f.heading) || has(f.altitude) || original?.gps?.length ? merge(original?.gps, [
    !had(0) && entry(0, 1, [2, 3, 0, 0]),
    position && entry(1, 2, f.lat < 0 ? 'S' : 'N'), position && entry(2, 5, dms(f.lat)), position && entry(3, 2, f.lon < 0 ? 'W' : 'E'), position && entry(4, 5, dms(f.lon)),
    has(f.altitude) && entry(5, 1, [f.altitude < 0 ? 1 : 0]), has(f.altitude) && entry(6, 5, [rational(f.altitude, 100)]),
    !had(7) && has(f.taken?.ms) && entry(7, 5, (d => [[d.getUTCHours(), 1], [d.getUTCMinutes(), 1], rational(d.getUTCSeconds() + d.getUTCMilliseconds() / 1000, 1000)])(new Date(f.taken.ms))),
    has(f.heading) && entry(0x10, 2, 'T'), has(f.heading) && entry(0x11, 5, [rational((f.heading % 360 + 360) % 360, 100)]),
    !had(0x1D) && has(f.taken?.ms) && entry(0x1D, 2, (d => `${d.getUTCFullYear()}:${pad(d.getUTCMonth() + 1)}:${pad(d.getUTCDate())}`)(new Date(f.taken.ms))),
    has(f.accuracy) && entry(0x1F, 5, [rational(f.accuracy, 100)]),
  ], position && !has(f.accuracy) ? [0x1F] : []) : null;
  const local = f.taken?.local && f.taken.local.replace(/^(\d{4})-(\d\d)-(\d\d)T/, '$1:$2:$3 ');
  const offset = has(f.taken?.offset) ? `${f.taken.offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(f.taken.offset) / 60))}:${pad(Math.abs(f.taken.offset) % 60)}` : null;
  // Maker notes only when their offsets are their own (Apple's are).
  const note = original?.exif?.find(e => e.tag === 0x927C), selfContained = note && String.fromCharCode(...note.raw.subarray(0, 9)) === 'Apple iOS';
  const has0 = (list, tag) => list?.some(e => e.tag === tag);
  const exif = merge(original?.exif, [
    // Version 2.32: the time zones and lens tags need at least 2.31.
    entry(0x9000, 7, [48, 50, 51, 50]),
    !has0(original?.exif, 0x9003) && local && entry(0x9003, 2, local), !has0(original?.exif, 0x9011) && offset && entry(0x9011, 2, offset),
    has(f.width) && entry(0xA002, 4, [f.width]), has(f.height) && entry(0xA003, 4, [f.height]),
    !has0(original?.exif, 0xA405) && has(f.focal35) && entry(0xA405, 3, [Math.round(f.focal35)]),
    // UserComment: ASCII, after its 8-byte character code.
    !has0(original?.exif, 0x9286) && f.comment && entry(0x9286, 7, [...'ASCII\0\0\0', ...f.comment].map(c => c.charCodeAt(0) < 128 ? c.charCodeAt(0) : 63)),
  ], [0xA005, ...(selfContained ? [] : [0x927C])]);
  bytes.push(...(le ? [73, 73, 42, 0] : [77, 77, 0, 42]), ...u32(8));
  writeIfd(merge(original?.ifd0, [
    entry(0x0112, 3, [1]), f.software && entry(0x0131, 2, f.software),
    { tag: 0x8769, ifd: exif }, gps && { tag: 0x8825, ifd: gps },
  ], [0x8769, 0x8825, 0x0100, 0x0101, 0x0111, 0x0117, 0x0144, 0x0145, 0x0201, 0x0202, 0x014A]));
  return new Uint8Array(bytes);
}
// A JPEG with this EXIF block (TIFF bytes) in place of any it had: an APP1
// segment right after the start of the image.
export function withExif(jpeg, tiff) {
  const b = jpeg instanceof Uint8Array ? jpeg : new Uint8Array(jpeg);
  if (b[0] !== 0xFF || b[1] !== 0xD8) throw new Error('Not a JPEG');
  if (tiff.length + 8 > 0xFFFF) throw new Error('EXIF block too large');
  const parts = [b.subarray(0, 2), new Uint8Array([0xFF, 0xE1, (tiff.length + 8) >> 8, (tiff.length + 8) & 255, 69, 120, 105, 102, 0, 0]), tiff];
  // Keep every other segment; drop old Exif APP1s.
  let i = 2, from = 2;
  while (i + 4 <= b.length && b[i] === 0xFF && b[i + 1] !== 0xDA) {
    const length = (b[i + 2] << 8) | b[i + 3];
    if (b[i + 1] === 0xE1 && ascii(b, i + 4, 6) === 'Exif\0\0') { parts.push(b.subarray(from, i)); from = i + 2 + length; }
    i += 2 + length;
  }
  parts.push(b.subarray(from));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

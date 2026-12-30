// When and where a video was taken, from an MP4 or QuickTime file's `moov` box
// (phones and most cameras write these). Pure (a Blob in), so Node can test it.
const EPOCH_1904 = 2082844800; // seconds from 1904 to 1970
const latin = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const be32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const be64 = (b, at) => be32(b, at) * 2 ** 32 + be32(b, at + 4);

// A box's header at `at`: { type, head, size } (size 0: to the end), or null.
function header(b, at) {
  if (at + 8 > b.length) return null;
  const size = be32(b, at), type = latin(b, at + 4, 4);
  if (size === 1) return at + 16 <= b.length ? { type, head: 16, size: be64(b, at + 8) } : null;
  return { type, head: 8, size };
}
function boxes(b, from = 0, to = b.length) {
  const out = [];
  for (let at = from; at + 8 <= to;) {
    const h = header(b, at), size = h && (h.size || to - at);
    if (!h || size < h.head || at + size > to) break;
    out.push({ type: h.type, at: at + h.head, end: at + size });
    at += size;
  }
  return out;
}
// "+45.8700+010.8600+0070/" (ISO 6709) → { lat, lon } or null.
export function isoPlace(s) {
  const m = /^([+-]\d{1,2}(?:\.\d+)?)([+-]\d{1,3}(?:\.\d+)?)/.exec(s || '');
  return m && (+m[1] || +m[2]) && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? { lat: +m[1], lon: +m[2] } : null;
}
// The phone's own clock with its zone, "2026-08-14T08:10:00+0200", or null.
function zoned(s) {
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?(?:Z|([+-])(\d\d):?(\d\d))$/.exec(s || '');
  if (!m) return null;
  const offset = m[2] ? (m[2] === '-' ? -1 : 1) * (60 * +m[3] + +m[4]) : 0, ms = Date.parse(`${m[1]}Z`) - offset * 60e3;
  return Number.isFinite(ms) ? { ms, local: m[1], offset } : null;
}
// Apple's named values (moov/meta: `keys` the names, `ilst` the values).
function named(b, meta) {
  // (QuickTime's meta has its boxes at once, MP4's after 4 bytes.)
  const inside = [0, 4].map(skip => boxes(b, meta.at + skip, meta.end)).find(list => list.some(x => x.type === 'keys')) || [];
  const keys = inside.find(x => x.type === 'keys'), ilst = inside.find(x => x.type === 'ilst'), out = {};
  if (!keys || !ilst) return out;
  const names = [];
  for (let at = keys.at + 8; at + 8 <= keys.end;) { const size = be32(b, at); if (size < 8 || at + size > keys.end) break; names.push(latin(b, at + 8, size - 8)); at += size; }
  for (let at = ilst.at; at + 8 <= ilst.end;) {
    const size = be32(b, at), name = names[be32(b, at + 4) - 1];
    if (size < 8 || at + size > ilst.end) break;
    const data = boxes(b, at + 8, at + size).find(x => x.type === 'data');
    if (name && data && data.end - data.at > 8 && data.end - data.at < 1024) out[name] = latin(b, data.at + 8, data.end - data.at - 8);
    at += size;
  }
  return out;
}
// The moov box's content → { make, taken: { ms, local, offset } | null, gps }.
export function readMoov(b) {
  const list = boxes(b), find = type => list.find(x => x.type === type), meta = find('meta'), said = meta ? named(b, meta) : {};
  const get = key => said[`com.apple.quicktime.${key}`];
  let taken = zoned(get('creationdate')), gps = isoPlace(get('location.ISO6709'));
  // Otherwise the header's time (UTC; some phones write when it ended).
  const mvhd = find('mvhd');
  if (!taken && mvhd) {
    const seconds = b[mvhd.at] === 1 ? be64(b, mvhd.at + 4) : be32(b, mvhd.at + 4), ms = (seconds - EPOCH_1904) * 1000;
    if (ms > 0 && ms < 8.64e15) taken = { ms, local: new Date(ms).toISOString().slice(0, 19), offset: 0 };
  }
  // Android's place: moov/udta/©xyz, after a length and a language.
  const udta = find('udta'), xyz = udta && boxes(b, udta.at, udta.end).find(x => x.type === '\xa9xyz');
  if (!gps && xyz) gps = isoPlace(latin(b, xyz.at + 4, Math.min(64, Math.max(0, xyz.end - xyz.at - 4))));
  return { make: get('make') || null, taken, gps };
}
// Of a file: only the boxes' headers and moov are read, not the film.
export async function videoMetaFromFile(file) {
  const read = async (from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer());
  for (let at = 0; at + 8 <= file.size;) {
    const h = header(await read(at, at + 16), 0), size = h && (h.size || file.size - at);
    if (!h || size < h.head) break;
    if (h.type === 'moov') return size < 1 << 26 ? readMoov(await read(at + h.head, at + size)) : null;
    at += size;
  }
  return null;
}

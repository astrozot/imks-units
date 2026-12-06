// Tracks from files: GPX (tracks and routes), KML (LineStrings and gx:Tracks)
// and KMZ (zipped KML). Pure functions apart from KMZ inflation, which uses
// DecompressionStream (browsers and Node 18+). Points are [lon, lat, ele, time]
// with ele in metres or null and time in ms since 1970 or null.
import { haversine } from './route-profile.js';

const tag = name => `(?:[\\w-]+:)?${name}`;
const blocks = (text, name) => [...text.matchAll(new RegExp(`<${tag(name)}\\b[^>]*?(?:/>|>([\\s\\S]*?)</${tag(name)}\\s*>)`, 'g'))].map(m => m[1] ?? '');
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITIES[e] ?? all)
    .trim();
}
const firstText = (text, name) => { const m = text.match(new RegExp(`<${tag(name)}\\b[^>]*>([\\s\\S]*?)</${tag(name)}\\s*>`)); return m ? decode(m[1]) : ''; };
const number = s => { const v = parseFloat(s); return Number.isFinite(v) ? v : null; };
const time = s => { const v = Date.parse(s); return Number.isFinite(v) ? v : null; };
const valid = p => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

export function parseGPX(text) {
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  const point = name => body => [...body.matchAll(new RegExp(`<${tag(name)}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag(name)}\\s*>)`, 'g'))].map(m => {
    const attr = key => number(m[1].match(new RegExp(`\\b${key}\\s*=\\s*["']([^"']*)`))?.[1]);
    const inner = m[2] || '';
    return [attr('lon'), attr('lat'), number(firstText(inner, 'ele')), time(firstText(inner, 'time'))];
  }).filter(valid);
  const segments = [...blocks(text, 'trkseg').map(point('trkpt')), ...blocks(text, 'rte').map(point('rtept'))];
  const name = firstText(blocks(text, 'metadata')[0] || '', 'name') || firstText(blocks(text, 'trk')[0] || blocks(text, 'rte')[0] || '', 'name');
  return { name, segments: segments.filter(s => s.length > 1) };
}

export function parseKML(text) {
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  const segments = [];
  for (const body of blocks(text, 'LineString')) {
    const coords = firstText(body, 'coordinates').split(/\s+/).filter(Boolean).map(t => { const [lon, lat, ele] = t.split(',').map(number); return [lon, lat, ele ?? null, null]; }).filter(valid);
    segments.push(coords);
  }
  // gx:Track: parallel lists of <when> and <gx:coord> ("lon lat alt").
  for (const body of blocks(text, 'Track')) {
    const whens = blocks(body, 'when').map(w => time(decode(w)));
    const coords = blocks(body, 'coord').map((c, i) => { const [lon, lat, ele] = decode(c).split(/\s+/).map(number); return [lon, lat, ele ?? null, whens[i] ?? null]; }).filter(valid);
    segments.push(coords);
  }
  // Altitudes that are all zero mean "clamped to the ground", not sea level.
  for (const s of segments) if (s.every(p => !p[2])) for (const p of s) p[2] = null;
  return { name: firstText(blocks(text, 'Document')[0] || text, 'name'), segments: segments.filter(s => s.length > 1) };
}

// The first .kml file in a KMZ (zip) archive.
export async function unzipKML(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a valid KMZ archive');
  const entries = [];
  for (let p = view.getUint32(end + 16, true), n = view.getUint16(end + 10, true); n-- > 0;) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const nameLength = view.getUint16(p + 28, true);
    entries.push({ method: view.getUint16(p + 10, true), size: view.getUint32(p + 20, true), local: view.getUint32(p + 42, true), name: new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength)) });
    p += 46 + nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  const kml = entries.filter(e => /\.kml$/i.test(e.name)).sort((a, b) => (b.name.toLowerCase() === 'doc.kml') - (a.name.toLowerCase() === 'doc.kml'))[0];
  if (!kml) throw new Error('no KML file in this KMZ archive');
  const start = kml.local + 30 + view.getUint16(kml.local + 26, true) + view.getUint16(kml.local + 28, true), data = bytes.subarray(start, start + kml.size);
  if (kml.method === 0) return new TextDecoder().decode(data);
  if (kml.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('this KMZ archive cannot be unpacked here');
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

// A file's text: KMZ archives are unzipped to their KML.
export const fileText = async bytes => bytes[0] === 0x50 && bytes[1] === 0x4b ? unzipKML(bytes) : new TextDecoder().decode(bytes);

// Single points: GPX <wpt> and KML Placemarks with a <Point>. Each is
// { lat, lon, ele, name, comment, type, symbol, favourite } (strings may be '').
export function parseWaypoints(text) {
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  if (/<(?:[\w-]+:)?gpx\b/.test(text)) {
    for (const m of text.matchAll(new RegExp(`<${tag('wpt')}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag('wpt')}\\s*>)`, 'g'))) {
      const attr = key => number(m[1].match(new RegExp(`\\b${key}\\s*=\\s*["']([^"']*)`))?.[1]), inner = m[2] || '';
      const p = { lon: attr('lon'), lat: attr('lat'), ele: number(firstText(inner, 'ele')), name: firstText(inner, 'name'), comment: firstText(inner, 'desc') || firstText(inner, 'cmt'), type: firstText(inner, 'type'), symbol: firstText(inner, 'sym'), favourite: /^(true|1|yes)$/i.test(firstText(inner, 'favourite')) };
      if (valid([p.lon, p.lat])) out.push(p);
    }
  } else if (/<(?:[\w-]+:)?kml\b/.test(text)) {
    for (const body of blocks(text, 'Placemark')) {
      const point = blocks(body, 'Point')[0];
      if (point === undefined) continue;
      const [lon, lat, ele] = firstText(point, 'coordinates').split(',').map(number);
      // Google My Maps puts the text in <description>, sometimes as HTML.
      const comment = firstText(body, 'description').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').trim();
      if (valid([lon, lat])) out.push({ lon, lat, ele: ele || null, name: firstText(body, 'name'), comment, type: '', symbol: '', favourite: false });
    }
  }
  return out;
}

// A file's bytes → { name, segments }, whatever its extension says.
export async function parseTrackFile(bytes, fileName = '') {
  const text = await fileText(bytes);
  const base = fileName.replace(/\.[^.]*$/, '');
  if (/<(?:[\w-]+:)?gpx\b/.test(text)) { const r = parseGPX(text); return { ...r, name: r.name || base }; }
  if (/<(?:[\w-]+:)?kml\b/.test(text)) { const r = parseKML(text); return { ...r, name: r.name || base }; }
  throw new Error('not a GPX or KML file');
}

// Fewer points along a line (Douglas–Peucker, in metres), keeping its shape
// to within `tolerance`.
export function simplify(coords, tolerance) {
  if (coords.length < 3) return coords;
  const lat0 = coords[0][1] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110540;
  const xy = coords.map(c => [c[0] * kx, c[1] * ky]), keep = new Uint8Array(coords.length);
  keep[0] = keep[coords.length - 1] = 1;
  const stack = [[0, coords.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), [ax, ay] = xy[a], dx = xy[b][0] - ax, dy = xy[b][1] - ay, len2 = dx * dx + dy * dy;
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = len2 ? Math.max(0, Math.min(1, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / len2)) : 0;
      const d = Math.hypot(xy[i][0] - ax - t * dx, xy[i][1] - ay - t * dy);
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tolerance) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return coords.filter((_, i) => keep[i]);
}

// Parsed files → one track: segments in time order (file order without
// times), joined where one continues the next (close in space and, with
// times, in time), at most `maxParts` parts and `maxPoints` points.
export function buildTrack(files, { maxParts = 25, maxPoints = 5000 } = {}) {
  let parts = files.flatMap(f => f.segments.map(s => s.map(p => [...p])));
  if (!parts.length) return null;
  if (parts.every(s => Number.isFinite(s[0][3]))) parts = parts.map((s, i) => [s, i]).sort((a, b) => a[0][0][3] - b[0][0][3] || a[1] - b[1]).map(([s]) => s);
  const gap = (a, b) => haversine(a.at(-1), b[0]);
  const continues = (a, b) => gap(a, b) < 200 && !(Number.isFinite(a.at(-1)[3]) && Number.isFinite(b[0][3]) && b[0][3] - a.at(-1)[3] > 3600e3);
  const joined = [parts[0]];
  for (const s of parts.slice(1)) if (continues(joined.at(-1), s)) joined.at(-1).push(...s); else joined.push(s);
  while (joined.length > maxParts) {
    let best = 0; for (let i = 1; i < joined.length - 1; i++) if (gap(joined[i], joined[i + 1]) < gap(joined[best], joined[best + 1])) best = i;
    joined.splice(best, 2, joined[best].concat(joined[best + 1]));
  }
  // Drop repeated points, then thin out until the track fits the budget.
  let segments = joined.map(s => s.filter((p, i) => !i || p[0] !== s[i - 1][0] || p[1] !== s[i - 1][1])).filter(s => s.length > 1);
  for (let tolerance = 1; segments.reduce((n, s) => n + s.length, 0) > maxPoints; tolerance *= 1.6) segments = segments.map(s => simplify(s, tolerance));
  segments = segments.map(s => s.map(([lon, lat, ele, t]) => [+lon.toFixed(6), +lat.toFixed(6), Number.isFinite(ele) ? +ele.toFixed(1) : null, Number.isFinite(t) ? t : null]));
  const names = files.map(f => f.name).filter(Boolean);
  const name = names.length > 1 ? `${names[0]} + ${names.length - 1} more` : names[0] || 'Imported track';
  return segments.length ? { name, segments } : null;
}
// Time from the first to the last point of each part, summed (with breaks).
export function recordedSeconds(track) {
  let total = 0;
  for (const s of track.segments) {
    const times = s.map(p => p[3]).filter(Number.isFinite);
    if (times.length < 2) return null;
    total += Math.max(0, times.at(-1) - times[0]) / 1000;
  }
  return total;
}

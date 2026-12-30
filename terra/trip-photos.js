// Your photos, of recorded trips or on their own: which trip a photo belongs to and where on its
// track it was taken, from its time; and the small copies kept on this device
// (a web page can neither search the photo library nor keep a link to a photo
// in it). The first part is pure (tested in Node).
import { haversine } from './route-profile.js';
import { logPositionAt } from './photo-place.js';

// A photo this long before the first point or after the last still counts: the
// phone is often locked at the car park and on the way back to it.
export const MARGIN = 30 * 60e3;

// The trip (its id) of a photo { time, trip }, or null: the one going on at its
// time; else the one it was added to, while that exists; else the nearest within
// MARGIN. By time, so joining, splitting or restoring trips needs nothing here.
// `list`: position-log.js's trips; `recording`: the id of the one still going on.
export function tripOf({ time, trip = null }, list, { recording = null, now = Date.now() } = {}) {
  if (!Number.isFinite(time)) return null;
  const end = t => t.id === recording ? Math.max(t.end, now) : t.end;
  const during = list.find(t => time >= t.start && time <= end(t));
  if (during) return during.id;
  if (trip !== null && list.some(t => t.id === trip)) return trip;
  let best = null, gap = MARGIN;
  for (const t of list) { const g = time < t.start ? t.start - time : time - end(t); if (g <= gap) { gap = g; best = t.id; } }
  return best;
}

// Where on a rebuilt track ([[lon, lat, ele, time ms or null], …] segments) you
// were at `time`: along the line between the two timed points around it, else at
// the timed point nearest in time (a pause, before the start, after the end).
// Without any times, between the trip's fixes. [lat, lon] or null.
export function placeOnTrack(segments, fixes, time) {
  let nearest = null;
  for (const line of segments || []) {
    let at = 0, before = null;
    for (let i = 0; i < line.length; i++) {
      if (i) at += haversine(line[i - 1], line[i]);
      const t = line[i][3];
      if (!Number.isFinite(t)) continue;
      if (!nearest || Math.abs(t - time) < nearest.gap) nearest = { gap: Math.abs(t - time), place: [line[i][1], line[i][0]] };
      if (before && before.t <= time && t >= time && t > before.t) return along(line, before.i, i, (at - before.at) * (time - before.t) / (t - before.t));
      before = { i, at, t };
    }
  }
  return nearest?.place ?? logPositionAt(fixes, time, { maxGap: Infinity })?.place ?? null;
}
// The point `d` metres along a line from its point i (at most to point j).
function along(line, i, j, d) {
  for (; i < j; i++) {
    const step = haversine(line[i], line[i + 1]);
    if (d <= step) { const f = step ? d / step : 0; return [line[i][1] + (line[i + 1][1] - line[i][1]) * f, line[i][0] + (line[i + 1][0] - line[i][0]) * f]; }
    d -= step;
  }
  return [line[j][1], line[j][0]];
}

// Marks closer than `apart` pixels become one, at the first: [{ x, y, items }].
export function grouped(marks, apart = 36) {
  const out = [];
  for (const { x, y, item } of marks) {
    const near = out.find(g => Math.hypot(g.x - x, g.y - y) < apart);
    if (near) near.items.push(item); else out.push({ x, y, items: [item] });
  }
  return out;
}

// The photos ({ time }) by month of this device's clock, newest first; those without a
// time last, as month null: [{ month: ms of its first day | null, photos }].
export function byMonth(photos) {
  const out = new Map(), timed = p => Number.isFinite(p.time);
  for (const p of [...photos].sort((a, b) => timed(b) - timed(a) || (timed(a) ? b.time - a.time : 0))) {
    const d = timed(p) ? new Date(p.time) : null, month = d && new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    if (out.has(month)) out.get(month).push(p); else out.set(month, [p]);
  }
  return [...out].map(([month, photos]) => ({ month, photos }));
}

// The name by which Google Photos finds the original, or null if the picker gave
// another (a UUID, a number, "image.jpg"). iPhones hand over IMG_1234.HEIC
// converted, as IMG_1234.jpeg; their own JPEGs end in capitals.
export function originalName(name, { apple = false, video = false } = {}) {
  const m = /^(.+)\.([a-z0-9]{2,5})$/i.exec((name || '').trim());
  if (!m || /["/\\]/.test(name) || /^(\d+|image|video|photo|blob|trim[._].*|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(m[1])) return null;
  if (apple && /^IMG_E?\d+$/.test(m[1])) return `${m[1]}.${video ? 'MOV' : /^jpe?g$/.test(m[2]) ? 'HEIC' : m[2]}`;
  return m[0];
}
// Quoted: Google Photos then looks for exactly this name.
export const googlePhotosLink = name => `https://photos.google.com/search/${encodeURIComponent(`"${name}"`)}`;

// Apple's Photos has no links to its pictures: a shortcut, "Terra Photo", finds
// the original by its name (there without extension) and shows it. People add it
// once from SHORTCUT, a copy as it was when shared: changed, it needs a new link.
export const SHORTCUT = 'https://www.icloud.com/shortcuts/d3e91896141549be930c0f5c71a92001';
// (IMG_E1234 is an edited IMG_1234: one picture in Photos, by the latter name.)
export const applePhotosName = name => name.replace(/\.[^.]+$/, '').replace(/^IMG_E(?=\d+$)/, 'IMG_');
// It reads JSON: the name; `missing`, what to say if there is none; and, only when
// true, `video` (repackaged, or its preview stays grey) and `safari` (reopened after).
export function applePhotosLink(name, { missing = '', video = false, safari = false } = {}) {
  const input = { name: applePhotosName(name), missing, ...(video && { video: 1 }), ...(safari && { safari: 1 }) };
  return `shortcuts://run-shortcut?name=${encodeURIComponent('Terra Photo')}&input=text&text=${encodeURIComponent(JSON.stringify(input))}`;
}

// --- Kept on this device: { id, trip, time (null if unknown), gps: [lat, lon] | null, width,
// height, kept (true: added on its own, so it stays when its trip goes), at: [lat, lon]
// (where you put it, before gps), near: [lat, lon] (a guess from the trip log), below
// (true: added to a place, drawn under its pin), gone (true: removed with its trip, deleted
// at the next start), thumb (a JPEG's bytes), name (originalName), video (true: a frame of one),
// outline (pano-photo.js's snapshot, and `shown`) } in `photos`, the larger picture (a JPEG Blob) in `images`.
let connection;
function database() {
  return connection ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('terra-photos', 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('photos', { keyPath: 'id' }); request.result.createObjectStore('images'); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { connection = null; reject(request.error); };
  });
}
async function once(mode, work) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['photos', 'images'], mode), result = work(tx.objectStore('photos'), tx.objectStore('images'));
    // (The reason is the failed request's; the transaction may not have it.)
    let reason = null;
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = event => { reason ||= event.target.error; };
    tx.onabort = () => reject(tx.error || reason || new Error('Storage full or disabled'));
  });
}
// iOS may drop the connection while the app rests: then once more, with a new one.
async function run(mode, work) {
  try { return await once(mode, work); } catch (error) {
    if (error?.name === 'QuotaExceededError') throw error;
    const old = connection; connection = null;
    await old?.then(db => db.close()).catch(() => {});
    return once(mode, work);
  }
}
// The thumb is kept as bytes, not as a Blob: Safari backs a stored Blob by a file,
// which goes when its record is written again, so that it could be saved only once.
// (Blobs of before are read here; one that is gone is replaced by the larger picture.)
export async function loadPhotos() {
  const bytes = async blob => new Uint8Array(await blob.arrayBuffer());
  return Promise.all((await run('readonly', photos => photos.getAll())).map(async p => p.thumb instanceof Blob
    ? { ...p, thumb: await bytes(p.thumb).catch(async () => bytes(await loadImage(p.id))).catch(() => new Uint8Array()) } : p));
}
export const loadImage = id => run('readonly', (photos, images) => images.get(id));
export const savePhoto = (record, image) => run('readwrite', (photos, images) => { photos.put(record); images.put(image, record.id); });
export const saveRecord = record => run('readwrite', photos => { photos.put(record); });
export const saveRecords = records => run('readwrite', photos => { for (const p of records) photos.put(p); });
export const removePhotos = ids => run('readwrite', (photos, images) => { for (const id of ids) { photos.delete(id); images.delete(id); } });

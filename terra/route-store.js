// Saved routes: planned routes and imported tracks kept on this device, to be
// opened again in the route sheet and drawn together on the map. One record
// per route:
// { id, name, mode, created, updated, points, loop } (a planned route: its
// points, routed again when opened) or { ..., track: { segments, joined,
// recorded } } (an imported track: its own line), both with `summary`
// ({ length, up, down, seconds }) and `lines` (the line, simplified, for the
// map of everything saved). The helpers at the end are pure (tested in Node).
import { simplify } from './track-file.js';

let connection;
function database() {
  return connection ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('terra-routes', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('routes', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { connection = null; reject(request.error); };
  });
}
async function run(mode, work) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('routes', mode), result = work(tx.objectStore('routes'));
    tx.oncomplete = () => resolve(result?.result);
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('This browser refused to store the route (storage full or disabled).'));
  });
}
export const loadRoutes = async () => (await run('readonly', store => store.getAll())).map(validRoute).filter(Boolean);
export const loadRoute = async id => validRoute(await run('readonly', store => store.get(id)));
export const saveRoute = record => { navigator.storage?.persist?.(); return run('readwrite', store => { store.put(record); }); };
export const removeRoute = id => run('readwrite', store => { store.delete(id); });

const MODES = ['hike', 'bike', 'car'];
const isPoint = p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const isLine = s => Array.isArray(s) && s.length > 1 && s.every(isPoint);
// A stored record as the planner can use it, or null.
export function validRoute(r) {
  if (!r || !Number.isFinite(r.id)) return null;
  const track = r.track && Array.isArray(r.track.segments) && r.track.segments.length && r.track.segments.every(isLine) ? r.track : null;
  const points = !track && Array.isArray(r.points) ? r.points.filter(isPoint).slice(0, 60) : [];
  if (!track && points.length < 2) return null;
  return {
    ...r, name: typeof r.name === 'string' ? r.name : '', mode: MODES.includes(r.mode) ? r.mode : 'hike',
    points, loop: !track && r.loop === true, track,
    lines: Array.isArray(r.lines) ? r.lines.filter(isLine) : [], summary: r.summary || null,
  };
}

// Lines simplified for the map of everything saved: within `tolerance` metres,
// at most `maxPoints` points in all, coordinates to about a metre.
export function overviewLines(lines, { tolerance = 8, maxPoints = 1500 } = {}) {
  let out = lines.filter(isLine).map(s => s.map(p => [p[0], p[1]]));
  for (let t = tolerance; ; t *= 1.8) {
    out = out.map(s => simplify(s, t));
    if (out.reduce((n, s) => n + s.length, 0) <= maxPoints || t > 5000) break;
  }
  return out.map(s => s.map(p => [+p[0].toFixed(5), +p[1].toFixed(5)])).filter(s => s.length > 1);
}

// A recorded trip's lines: its track along the trails when one was kept for
// exactly these fixes (`kept`: the trip-tracks.js record, `key`: fixesKey of
// the fixes), else straight lines between the fixes, broken at pauses.
export function tripLines(fixes, kept = null, key = null) {
  if (kept && key && kept.key === key && kept.track?.segments?.length) return overviewLines(kept.track.segments);
  const parts = [];
  for (const e of fixes) { if (!parts.length || e[5]) parts.push([]); parts.at(-1).push([e[1], e[2]]); }
  return overviewLines(parts);
}

// What a route's figures say in one line, e.g. "Hike · 12.3 km · ↑ 850 m · 4 h 10".
export function summaryText(record, { km, duration }) {
  const s = record.summary, mode = { hike: 'Hike', bike: 'Bike', car: 'Car' }[record.mode] || 'Hike';
  if (!s) return mode;
  return [mode, Number.isFinite(s.length) ? km(s.length) : null, Number.isFinite(s.up) && s.up > 0 ? `↑ ${Math.round(s.up).toLocaleString()} m` : null, Number.isFinite(s.seconds) && s.seconds > 0 ? duration(s.seconds) : null].filter(Boolean).join(' · ');
}

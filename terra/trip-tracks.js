// The tracks rebuilt from recorded trips (route.js, trace), kept so a trip
// opens at once instead of being routed again, and so a corrected track can
// later be kept as edited. One record per trip id:
// { id, key, mode, built, track: { segments, joined, guessed, rides } }.
// `key` (fixesKey in position-log.js) says which fixes it was built from: a
// trip that was joined, split or grew since is rebuilt. An edited one also
// has { edited: true, waypoints, prior } (`prior`: fixesKey of all fixes but
// the last): an edit made while recording goes on as the trip grows
// (extendWaypoints in log-trace.js).
let connection;
function database() {
  return connection ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('terra-trips', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('tracks', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { connection = null; reject(request.error); };
  });
}
async function run(mode, work) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tracks', mode), result = work(tx.objectStore('tracks'));
    tx.oncomplete = () => resolve(result?.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export const loadTripTrack = id => run('readonly', store => store.get(id));
export const saveTripTrack = record => run('readwrite', store => { store.put(record); });
export const loadTripTracks = () => run('readonly', store => store.getAll());
// A trip's fixes were given other times (moveEvent): its edited waypoints get
// them too (`change`: waypoints → new ones, or null), and its legs stay
// known; the line itself is traced again. Returns the record as it was.
export async function retimeTripTrack(id, { key, prior, before, change }) {
  const kept = await loadTripTrack(id);
  const waypoints = kept?.edited && kept.key === before ? change(kept.waypoints) : null;
  if (waypoints) await saveTripTrack({ ...kept, key, prior, waypoints, version: 0 });
  return kept ?? null;
}
// Drops the tracks of trips that are gone (removed, or joined onto another).
export async function pruneTripTracks(ids) {
  const keep = new Set(ids);
  const stored = await run('readonly', store => store.getAllKeys());
  if (stored.some(id => !keep.has(id))) await run('readwrite', store => { for (const id of stored) if (!keep.has(id)) store.delete(id); });
}

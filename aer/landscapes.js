// Finished landscapes, kept on the device (IndexedDB), so that their panorama needs neither a download nor the terrain's making: 25 to
// 30 MB each, 9 to 13 compressed. Those of the last KEEP favourites
// used stay, and of the last KEEP_OTHERS other places seen: neither takes the
// other's room. `favourite(key)`, below, says which is which at that moment.
// Every failure here means only that the landscape is made anew.
const DATABASE = 'aer-landscapes', STORE = 'landscapes', USED = 'aer:landscapes';
export const KEEP = 4, KEEP_OTHERS = 2;
export const landscapeKey = p => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

// A landscape as its arrays, one after another and compressed, and the rest
// of it with their places in them. (Structured cloning, unlike JSON, keeps NaN.)
const through = (blob, stream) => new Response(stream ? blob.stream().pipeThrough(stream) : blob).arrayBuffer();
export async function pack(surface) {
  const arrays = [], seen = new Map();
  const strip = value => {
    if (!value || typeof value !== 'object') return value;
    if (ArrayBuffer.isView(value)) {
      if (!seen.has(value)) { seen.set(value, arrays.length); arrays.push(value); }
      return { $array: seen.get(value) };
    }
    return Array.isArray(value) ? value.map(strip) : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, strip(v)]));
  };
  const rest = strip(surface), zipped = typeof CompressionStream === 'function';
  return { rest, arrays: arrays.map(a => ({ type: a.constructor.name, bytes: a.byteLength })), zipped, data: await through(new Blob(arrays), zipped && new CompressionStream('gzip')) };
}
const TYPES = Object.fromEntries([Float32Array, Float64Array, Uint8Array, Uint8ClampedArray, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array].map(T => [T.name, T]));
export async function unpack({ rest, arrays, zipped, data }) {
  const all = zipped ? await through(new Blob([data]), new DecompressionStream('gzip')) : data;
  let at = 0;
  const made = arrays.map(({ type, bytes }) => new TYPES[type](all.slice(at, at += bytes)));
  if (at !== all.byteLength) throw new Error('Not the whole landscape');
  const fill = value => !value || typeof value !== 'object' ? value : '$array' in value ? made[value.$array]
    : Array.isArray(value) ? value.map(fill) : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v)]));
  return fill(rest);
}

// iOS can leave a request unanswered: never wait for one forever.
const inTime = (promise, ms) => { let timer; return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error('The storage did not answer')), ms); })]).finally(() => clearTimeout(timer)); };
const open = () => new Promise((yes, no) => {
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  request.onsuccess = () => yes(request.result); request.onerror = () => no(request.error);
});
const transaction = (mode, act, ms) => inTime(open().then(db => new Promise((yes, no) => {
  const tx = db.transaction(STORE, mode), request = act(tx.objectStore(STORE));
  tx.oncomplete = () => yes(request?.result); tx.onerror = tx.onabort = () => no(tx.error || new Error('The storage failed'));
}).finally(() => db.close())), ms);

// The keys of those kept, the last used at the end.
const used = () => { try { const list = JSON.parse(localStorage.getItem(USED)); return Array.isArray(list) ? list : []; } catch { return []; } };
const setUsed = list => { try { localStorage.setItem(USED, JSON.stringify(list)); } catch { /* private mode */ } };
const trimmed = (list, favourite) => {
  let own = KEEP, others = KEEP_OTHERS;
  return [...list].reverse().filter(key => (favourite(key) ? own-- : others--) > 0).reverse();
};
const touch = (key, favourite) => setUsed(trimmed([...used().filter(k => k !== key), key], favourite));
// Deletes all but those listed.
const prune = () => transaction('readwrite', store => {
  const request = store.getAllKeys(), keep = used();
  request.onsuccess = () => { for (const key of request.result) if (!keep.includes(key)) store.delete(key); };
}, 10000);

export async function restoreLandscape(key, favourite) {
  if (!used().includes(key)) return null;
  try {
    const kept = await transaction('readonly', store => store.get(key), 5000), surface = kept && await unpack(kept);
    if (surface) { touch(key, favourite); return surface; }
  } catch (error) { console.warn('Kept landscape:', error); }
  setUsed(used().filter(k => k !== key));
  return null;
}
const saving = new Set();
export async function saveLandscape(key, surface, favourite) {
  if (saving.has(key) || used().includes(key)) return;
  saving.add(key);
  try {
    const packed = await pack(surface);
    // Room for it first: the oldest goes before the new one comes.
    touch(key, favourite); await prune();
    await transaction('readwrite', store => { if (used().includes(key)) store.put(packed, key); }, 20000);
  } catch (error) { console.warn('Landscape not kept:', error); setUsed(used().filter(k => k !== key)); }
  finally { saving.delete(key); }
}
// After a favourite was added or removed: the place counts among the others.
export async function trimLandscapes(favourite) {
  setUsed(trimmed(used(), favourite));
  try { await prune(); } catch { /* at the next change */ }
}
export async function forgetLandscape(key) {
  setUsed(used().filter(k => k !== key));
  try { await prune(); } catch { /* at the next change */ }
}

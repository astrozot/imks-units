// Blobs remain seekable on disk; PMTiles reads only the needed byte ranges.
let connection;
export function database() {
  return connection ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('terra-regions', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('regions', { keyPath: 'id' });
      request.result.createObjectStore('archives');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { connection = null; reject(request.error); };
  });
}
export async function read(store, key) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store)[key === undefined ? 'getAll' : 'get'](key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function saveRegion(region, base, dem) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['regions', 'archives'], 'readwrite');
    tx.objectStore('archives').put(base, `${region.id}:base`);
    tx.objectStore('archives').put(dem, `${region.id}:dem`);
    tx.objectStore('regions').put(region);
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('Could not save this region'));
  });
}
export async function saveTileRegion(region) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('regions', 'readwrite');
    tx.objectStore('regions').put(region);
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function saveMountainView(record, data) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['regions', 'archives'], 'readwrite');
    tx.objectStore('archives').put(data, `${record.id}:view`);
    tx.objectStore('regions').put(record);
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function removeRegion(id) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['regions', 'archives'], 'readwrite');
    tx.objectStore('regions').delete(id);
    for (const kind of ['base', 'dem', 'view']) tx.objectStore('archives').delete(`${id}:${kind}`);
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

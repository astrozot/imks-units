// "Nature here" saved with a route: the species around a few places along it,
// with their small photos, for use without a connection. Each saved route
// (a strip in offline-route.js) has a cache of its own, so removing the route
// removes them whole: one record, and the photos under their own addresses.
import { createNature } from './nature.js';

const PREFIX = 'terra-nature-', RECORD = 'https://terra.invalid/nature-record', VERSION = 1;
const MOST = 8, APART = 5, CLIMB = 300, REACH = 10, MAX_PHOTO = 1e6;
export const natureCacheName = id => `${PREFIX}${id}`;
const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos((a.lat + b.lat) * Math.PI / 360));

// The places to ask about along a route's samples ({ lat, lon, ele }): the
// start, then again and again the one least like those chosen, until every
// point has one within APART km and CLIMB m of height, or there are MOST.
export function naturePlaces(samples) {
  const points = (samples || []).filter(p => Number.isFinite(p.ele)), picked = [];
  const unlike = points.map(() => Infinity);
  while (points.length && picked.length < MOST) {
    let worst = 0;
    if (picked.length) { for (let i = 1; i < points.length; i++) if (unlike[i] > unlike[worst]) worst = i; if (unlike[worst] <= 1) break; }
    const p = points[worst];
    picked.push({ lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4), ele: Math.round(p.ele) });
    points.forEach((q, i) => { unlike[i] = Math.min(unlike[i], Math.max(km(p, q) / APART, Math.abs(p.ele - q.ele) / CLIMB)); });
  }
  return picked;
}
// Species are chosen for a month and its neighbours.
export const inSeason = (month, now = new Date().getMonth()) => [0, 1, 11].includes((now - month + 12) % 12);

async function readRecord(id, store) {
  try {
    // (Not opened when absent: opening makes one.)
    if (!await store.has(natureCacheName(id))) return null;
    const record = await (await (await store.open(natureCacheName(id))).match(RECORD))?.json();
    return record?.v === VERSION ? record : null;
  } catch { return null; }
}
export const savedNature = (id, { store = caches } = {}) => readRecord(id, store);
export const deleteNature = (id, { store = caches } = {}) => store.delete(natureCacheName(id)).catch(() => false);
// Drops those of routes no longer saved (removed while theirs was being asked for).
export async function sweepNature(ids, { store = caches } = {}) {
  const keep = new Set(ids.map(natureCacheName));
  for (const name of await store.keys()) if (name.startsWith(PREFIX) && !keep.has(name)) await store.delete(name);
}
const samePlaces = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Whether a saved record answers for these places, in this month and language.
export const natureCurrent = (record, { places, month, language }) => !!record?.complete && record.month === month && record.language === language && samePlaces(record.asked, places);

const speciesOf = places => places.flatMap(p => [...p.plants.species, ...p.animals.species]);
// Asks for the species around `places` and keeps them for the saved route
// `id`, one place after another and at most a request every `gap` ms (what
// iNaturalist asks of apps). Stops at the first failure, keeping what came: the
// next call goes on from there. `wanted`: whether the route is still saved.
// → the record; `complete` says whether nothing is missing.
export async function saveNature({ id, places, language, month = new Date().getMonth(), heightAt, signal, progress = () => {}, wanted = async () => true, store = caches, fetchImpl = (...args) => fetch(...args), gap = 1000, now = Date.now }) {
  const old = await readRecord(id, store), goOn = old && old.month === month && old.language === language;
  let memory = {}, next = 0, complete = true;
  const limited = ms => signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  const nature = createNature({ load: () => memory, save: value => { memory = value; }, heightAt, now, fetchImpl: async (url, options) => {
    const wait = next - Date.now(); next = Math.max(next, Date.now()) + gap;
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    signal?.throwIfAborted();
    // (Its own time limit, which does not count the wait.)
    return fetchImpl(url, { ...options, signal: limited(15000) });
  } });
  const found = [];
  for (const place of places) {
    progress(found.length, places.length);
    const kept = goOn && old.places.find(p => p.lat === place.lat && p.lon === place.lon && p.ele === place.ele);
    if (kept) { found.push(kept); continue; }
    try { signal?.throwIfAborted(); found.push({ ...place, ...await nature.species({ lat: place.lat, lon: place.lon, elevation: place.ele, language, month }) }); }
    catch { complete = false; break; }
  }
  // Interrupted: an earlier month's species, if whole, stay until all the new ones come.
  if (!complete && old && !goOn && old.complete || !found.length) return old ? { ...old, complete: false } : null;
  if (!await wanted()) return null;
  const cache = await store.open(natureCacheName(id)), photos = [...new Set(speciesOf(found).map(s => s.photo?.small).filter(Boolean))];
  let bytes = 0, index = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (index < photos.length) {
      const url = photos[index++];
      try {
        const kept = await cache.match(url);
        if (kept) { bytes += (await kept.blob()).size; continue; }
        signal?.throwIfAborted();
        const response = await fetchImpl(url, { signal: limited(15000) });
        // (One that is gone is not asked for again and again.)
        if (!response.ok) continue;
        const image = await response.blob();
        if (!image.type.startsWith('image/') || image.size > MAX_PHOTO) continue;
        await cache.put(url, new Response(image, { headers: { 'Content-Type': image.type } })); bytes += image.size;
      } catch { complete = false; }
    }
  }));
  const record = { v: VERSION, at: now(), month, language, asked: places, complete, bytes, places: found }, body = JSON.stringify(record);
  await cache.put(RECORD, new Response(body, { headers: { 'Content-Type': 'application/json' } }));
  const used = new Set([RECORD, ...photos]);
  for (const request of await cache.keys()) if (!used.has(request.url)) await cache.delete(request);
  if (!await wanted()) { await deleteNature(id, { store }); return null; }
  progress(places.length, places.length);
  return record;
}

// The saved place most like this one, no farther than REACH km and CLIMB m of
// height; null when there is none, or the height is not known.
// → { plants, animals, saved: { at, km, inSeason } }
export async function nearestNature({ lat, lon, elevation }, ids, { store = caches, month } = {}) {
  if (!Number.isFinite(elevation)) return null;
  let best = null, least = Infinity;
  for (const id of ids) {
    const record = await readRecord(id, store); if (!record) continue;
    const season = inSeason(record.month, month);
    for (const p of record.places) {
      const away = km(p, { lat, lon }), climb = Math.abs(p.ele - elevation);
      if (away > REACH || climb > CLIMB) continue;
      // This season's first, then the most alike.
      const unlike = away / APART + climb / CLIMB + (season ? 0 : 100);
      if (unlike < least) { least = unlike; best = { plants: p.plants, animals: p.animals, saved: { at: record.at, km: away, inSeason: season } }; }
    }
  }
  return best;
}
// A photo saved with a route, or null.
export async function savedPhoto(url, ids, { store = caches } = {}) {
  for (const id of ids) try {
    const hit = await store.match(url, { cacheName: natureCacheName(id) });
    if (hit) return await hit.blob();
  } catch { /* the next one */ }
  return null;
}

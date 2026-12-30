// The species saved with a route (terra/nature-saved.js), and old avalanche
// bulletins removed. No network. Run with: node tests/terra-nature-saved.mjs
import assert from 'node:assert/strict';
import { naturePlaces, inSeason, saveNature, savedNature, nearestNature, savedPhoto, natureCurrent, deleteNature, sweepNature, natureCacheName } from '../terra/nature-saved.js';
import { dropOldBulletins } from '../terra/avalanche.js';

// --- Places along a route
const climb = Array.from({ length: 101 }, (_, i) => ({ lat: 46 + i * .0004, lon: 11, ele: 1000 + i * 12 })), there = naturePlaces([...climb, ...climb.toReversed()]);
assert.ok(there.length >= 3 && there.length <= 5, `${there.length} places: the way back adds none`);
for (const p of climb) assert.ok(there.some(q => Math.abs(q.ele - p.ele) <= 300));
const flat = naturePlaces(Array.from({ length: 200 }, (_, i) => ({ lat: 46, lon: 11 + i * .001, ele: 500 }))); assert.ok(flat.length >= 2 && flat.length <= 4, String(flat.length));
assert.equal(naturePlaces(Array.from({ length: 900 }, (_, i) => ({ lat: 46, lon: 8 + i * .005, ele: 500 }))).length, 8, 'at most');
assert.deepEqual(naturePlaces([{ lat: 46, lon: 11, ele: null }]), []); assert.deepEqual(naturePlaces(null), []);
assert.deepEqual([11, 0, 1, 2, 6].map(m => inSeason(0, m)), [true, true, true, false, false]);

// --- Saving
const kept = new Map(), urlOf = r => typeof r === 'string' ? r : r.url;
const store = {
  has: async n => kept.has(n), keys: async () => [...kept.keys()], delete: async n => kept.delete(n),
  open: async n => { const m = kept.get(n) || kept.set(n, new Map()).get(n); return { match: async u => m.get(urlOf(u))?.clone(), put: async (u, r) => { m.set(urlOf(u), r); }, keys: async () => [...m.keys()].map(url => ({ url })), delete: async r => m.delete(urlOf(r)) }; },
  match: async (u, { cacheName }) => kept.get(cacheName)?.get(u)?.clone(),
};
let asked = [], allowed = Infinity;
const fetchImpl = async address => {
  const url = new URL(address); if (asked.length >= allowed) throw new Error('offline'); asked.push(url);
  if (url.host.startsWith('inaturalist-open-data')) return new Response(new Uint8Array(500), { headers: { 'Content-Type': 'image/jpeg' } });
  const month = url.searchParams.get('month')?.split(',')[1], base = url.searchParams.get('iconic_taxa') === 'Plantae' ? 0 : 10;
  if (url.pathname.endsWith('/observations')) return Response.json({ total_results: 4, results: [1, 2, 3, 4].map(k => ({ location: `${url.searchParams.get('lat')},11`, user: { id: k }, taxon: { id: base + k + (month === '1' ? 0 : 100), rank: 'species', iconic_taxon_name: base ? 'Aves' : 'Plantae' } })) });
  return Response.json({ results: url.pathname.split('/').pop().split(',').map(id => ({ id: +id, name: `S${id}`, default_photo: { license_code: 'cc-by', url: `https://inaturalist-open-data.s3.amazonaws.com/photos/${id}/square.jpg` } })) });
};
const heightAt = async lat => 1000 + (lat - 46) * 30000, places = [{ lat: 46, lon: 11, ele: 1000 }, { lat: 46.02, lon: 11, ele: 1600 }];
const ask = extra => saveNature({ id: 'a', places, language: 'it', month: 0, heightAt, store, fetchImpl, gap: 0, ...extra });
const files = () => [...kept.get(natureCacheName('a')).keys()].filter(u => /photos/.test(u));
allowed = 0; assert.equal(await ask(), null); assert.equal(kept.size, 0, 'nothing came: nothing kept');
allowed = 3; const part = await ask(); assert.deepEqual([part.complete, part.places.length], [false, 1], 'the first place'); assert.equal(natureCurrent(part, { places, month: 0, language: 'it' }), false);
allowed = Infinity; asked = []; const steps = [], whole = await ask({ progress: (...k) => steps.push(k) });
assert.equal(asked.filter(u => u.pathname.endsWith('/observations')).length, 2, 'only the second place is asked for'); assert.deepEqual(steps, [[0, 2], [1, 2], [2, 2]]);
assert.deepEqual([whole.complete, files().length, whole.bytes], [true, 8, 4000]);
for (const url of asked) assert.doesNotMatch(String(url), /1600/, 'the height is not sent');
assert.equal(natureCurrent(whole, { places, month: 0, language: 'it' }), true); assert.equal(natureCurrent(whole, { places, month: 1, language: 'it' }), false); assert.equal(natureCurrent(whole, { places, month: 0, language: 'de' }), false);
allowed = asked.length + 3; await ask({ month: 6 }); assert.equal((await savedNature('a', { store })).month, 0, 'interrupted: the whole ones of before stay');
allowed = Infinity; assert.equal((await ask({ month: 6 })).complete, true); assert.equal((await savedNature('a', { store })).month, 6);
assert.equal(files().length, 8); assert.ok(files().every(u => /photos\/1[01]\d\//.test(u)), 'the old photos are gone');
const waits = []; await ask({ id: 'slow', gap: 30, fetchImpl: async (...args) => { if (!/amazonaws/.test(args[0])) waits.push(Date.now()); return fetchImpl(...args); } });
assert.ok(waits.slice(1).every((t, i) => t - waits[i] >= 25), 'one request at a time'); await deleteNature('slow', { store });
assert.equal(await ask({ id: 'gone', wanted: async () => false }), null); assert.equal(kept.has(natureCacheName('gone')), false, 'the route was removed meanwhile');

// --- Finding
const near = (lat, elevation, month = 6) => nearestNature({ lat, lon: 11, elevation }, ['none', 'a'], { store, month });
assert.equal((await near(46.012, 1500)).saved.km.toFixed(1), '0.9'); assert.deepEqual((await near(46.02, 1000)).plants.band, [800, 1200], 'height before distance');
assert.equal(await near(46, 2000), null, 'too high'); assert.equal(await near(46.2, 1600), null, 'too far'); assert.equal(await near(46, null), null, 'height unknown');
assert.equal((await near(46, 1000, 0)).saved.inSeason, false); assert.equal(kept.has(natureCacheName('none')), false);
assert.equal((await savedPhoto(files()[0], ['none', 'a'], { store })).size, 500); assert.equal(await savedPhoto('https://x.invalid/', ['a'], { store }), null);
kept.set('terra-saved', new Map()); await sweepNature(['a'], { store }); assert.equal(kept.size, 2); await sweepNature([], { store }); assert.deepEqual([...kept.keys()], ['terra-saved']);

// --- Avalanche bulletins of days before
const bulletins = await store.open('imks-data-avalanche'), day = d => `https://example.org/bulletins/${d}/${d}-AT-07.json`;
for (const d of ['2026-02-27', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']) await bulletins.put(day(d), Response.json({}));
await dropOldBulletins('2026-12-30', store); assert.deepEqual((await bulletins.keys()).map(r => r.url), ['2026-12-30', '2026-12-31', '2027-01-01'].map(day));
console.log('terra-nature-saved: ok');

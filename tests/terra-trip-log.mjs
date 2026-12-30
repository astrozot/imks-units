// Where trips are kept (trip-log.js): moved from the small storage to the large one, with
// every way it can be interrupted or refused. No recorded point may be lost.
import assert from 'node:assert/strict';
import { tripLog, byTrip } from '../terra/trip-log.js';

const trip = (id, n = 3, from = 0) => Array.from({ length: n }, (_, i) => [id + (from + i) * 1000, 10 + i / 1000, 45, 8, id, 0]);
const A = 1e12, B = 2e12, C = 3e12, ids = log => [...byTrip(log).keys()], clone = v => JSON.parse(JSON.stringify(v));
console.warn = () => {};
function device(log = null) {
  const d = { text: new Map(log ? [['log', JSON.stringify(log)]] : []), trips: new Map(), full: false, refuse: false, unreadable: false, lies: false, active: [], events: 0, hold: null };
  d.small = { get: k => d.text.get(k) ?? null, set: (k, v) => { if (d.full && v.length > (d.text.get(k)?.length ?? 0)) throw new Error('QuotaExceededError'); d.text.set(k, v); }, remove: k => { d.text.delete(k); } };
  d.large = {
    load: async () => { if (d.unreadable) throw new Error('No'); return clone([...d.trips].map(([id, fixes]) => ({ id, fixes }))); },
    read: async list => list.map(id => d.trips.has(id) ? { id, fixes: clone(d.trips.get(id)) } : undefined),
    write: async (records, gone) => { await d.hold; if (d.refuse) throw new Error('No'); for (const r of records) d.trips.set(r.id, d.lies ? [] : clone(r.fixes)); for (const id of gone) d.trips.delete(id); },
  };
  d.start = () => { const store = tripLog({ small: d.small, large: d.large, active: () => d.active, changed: () => { d.events++; } }); return { store, log: store.open() }; };
  d.left = () => JSON.parse(d.text.get('log') ?? '[]');
  // What a fresh start finds.
  d.restart = async () => { const s = d.start(), log = await s.store.load(() => s.log); await s.store.flush(); return { ...s, log }; };
  return d;
}
// Nothing recorded yet: nothing may be concluded from it.
{ const d = device(), { store, log } = await d.restart(); assert.deepEqual(log, []); assert.equal(store.complete, false); }
// The old log: finished trips move, the one being recorded stays; all are there after a restart.
{
  const old = [...trip(A), ...trip(B), ...trip(C)], d = device(old); d.active = [C];
  const { store, log } = await d.restart();
  assert.deepEqual(log, old); assert.deepEqual([...d.trips.keys()], [A, B]); assert.deepEqual(ids(d.left()), [C]); assert.ok(store.complete && !store.unsaved);
  // A point is in the small storage at once.
  const grown = [...log, [C + 9000, 11, 45, 8, C, 0]]; store.save(grown); assert.equal(d.left().length, 4);
  // Stopped: moved too.
  d.active = []; await store.save(grown); assert.deepEqual(d.left(), []); assert.deepEqual((await d.restart()).log, grown);
}
// Refused, or stored wrongly: the small storage keeps them, and the next start tries again.
for (const fault of ['refuse', 'lies']) {
  const old = [...trip(A), ...trip(B)], d = device(old); d[fault] = true;
  const { store } = await d.restart(); assert.deepEqual(d.left(), old, fault); assert.equal(store.unsaved, false);
  d[fault] = false; assert.deepEqual((await d.restart()).log, old); assert.deepEqual(d.left(), []); assert.equal(d.trips.size, 2);
}
// Closed between the two writes: each trip once.
{ const d = device(trip(A)); d.trips.set(A, trip(A)); assert.deepEqual((await d.restart()).log, trip(A)); assert.deepEqual(d.left(), []); }
// The large storage cannot be read: recording goes on, nothing there is touched, and later all is there.
{
  const d = device([]); d.trips.set(A, trip(A)); d.unreadable = true; d.active = [B];
  const { store, log } = d.start(); await assert.rejects(store.load(() => log)); assert.equal(store.complete, false);
  d.active = []; await store.save(trip(B)); assert.deepEqual(d.left(), trip(B)); assert.deepEqual([...d.trips.keys()], [A]);
  d.unreadable = false; const all = await store.load(() => trip(B)); assert.deepEqual(ids(all), [A, B]); await store.flush(); assert.deepEqual(d.left(), []); assert.equal(d.trips.size, 2);
}
// Points taken while the large storage is read are kept, also of a trip it has the start of.
{
  const d = device([]); d.trips.set(A, trip(A)); d.trips.set(B, trip(B)); d.active = [B];
  const { store } = d.start(); let now = []; const loading = store.load(() => now); now = trip(B, 2, 5); store.save(now);
  assert.deepEqual(await loading, [...trip(A), ...trip(B), ...trip(B, 2, 5)]);
}
// Removed, also when the app is closed before that is done; undone; joined.
{
  const d = device([...trip(A), ...trip(B)]), { store, log } = await d.restart();
  d.refuse = true; await store.save(trip(B), [A]); assert.equal(d.trips.size, 2); d.refuse = false;
  assert.deepEqual((await d.restart()).log, trip(B)); assert.deepEqual([...d.trips.keys()], [B]); assert.equal(d.text.has('log-gone'), false);
  const next = await d.restart(); let go; d.hold = new Promise(resolve => { go = resolve; });
  next.store.save([], [B]); const undone = next.store.save(next.log); go(); await undone; assert.deepEqual((await d.restart()).log, trip(B));
  await next.store.save(log); const joined = log.map(e => [...e.slice(0, 4), A, e[5]]); await next.store.save(joined, [B]);
  assert.deepEqual([...d.trips.keys()], [A]); assert.deepEqual((await d.restart()).log, joined);
}
// A log in memory that lacks trips never deletes them.
{ const d = device([...trip(A), ...trip(B)]), { store } = await d.restart(); await store.save(trip(B)); assert.equal(d.trips.size, 2); }
// No room for a point: said, once; the trip still reaches the large storage when it stops.
{
  const d = device([]), { store } = await d.restart(); d.active = [A]; store.save(trip(A)); assert.equal(store.unsaved, false); d.full = true;
  store.save(trip(A, 5)); assert.equal(store.unsaved, true); assert.equal(d.events, 1); store.save(trip(A, 6)); assert.equal(d.events, 1); assert.equal(store.outside(), null);
  d.active = []; await store.save(trip(A, 6)); assert.equal(store.unsaved, false); assert.deepEqual((await d.restart()).log, trip(A, 6));
}
// ... or room again before that; or none anywhere.
{
  const d = device([]), { store } = await d.restart(); d.active = [A]; d.full = true; store.save(trip(A)); assert.equal(store.unsaved, true); d.full = false; store.save(trip(A, 4)); assert.equal(store.unsaved, false); assert.equal(d.left().length, 4);
  d.full = d.refuse = true; d.active = []; await store.save(trip(A, 9)); assert.equal(store.unsaved, true);
}
// Another tab recorded meanwhile.
{
  const d = device([]), { store } = await d.restart(); assert.equal(store.outside(), null); d.active = [A];
  d.text.set('log', JSON.stringify(trip(A))); const other = store.outside(); assert.deepEqual(other, trip(A)); assert.deepEqual(await store.load(() => other), trip(A)); await store.flush(); assert.deepEqual(d.left(), trip(A));
}
// Many: 200 000 points.
{
  const many = Array.from({ length: 400 }, (_, i) => trip(A + i * 1e8, 500)).flat(), d = device(), { store } = await d.restart(); await store.save(many); assert.deepEqual(d.left(), []);
  const at = performance.now(), { log } = await d.restart(); assert.equal(log.length, many.length); assert.ok(performance.now() - at < 5000);
}
console.log('Terra trip log: moved, interrupted, refused, unreadable, removed, undone, joined, full and shared storage passed.');

// Terra's shared location watch (terra/location.js): node tests/terra-location.mjs
import assert from 'node:assert/strict';
import { sharedGeolocation } from '../terra/location.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// A fake browser geolocation: counts native watches, sends fixes and errors.
function fakeNative() {
  const watches = new Map();
  let id = 0, started = 0;
  return {
    watchPosition(success, error, options) { started++; watches.set(++id, { success, error, options }); return id; },
    clearWatch(watch) { watches.delete(watch); },
    fix(latitude, timestamp = Date.now()) { for (const w of [...watches.values()]) w.success({ coords: { latitude, longitude: 9, accuracy: 5 }, timestamp }); },
    send(position) { for (const w of [...watches.values()]) w.success(position); },
    fail(code) { for (const w of [...watches.values()]) w.error({ code, message: `code ${code}` }); },
    get open() { return watches.size; },
    get started() { return started; },
    get options() { return [...watches.values()][0]?.options; },
  };
}

// Pulses: the GPS rests between positions while every user can wait.
{
  const native = fakeNative(), geo = sharedGeolocation(native, { linger: 20, settle: 30, warm: 0 }), a = [];
  const rough = (latitude, accuracy) => native.send({ coords: { latitude, longitude: 9, accuracy }, timestamp: Date.now() });
  const id = geo.watchPosition(p => a.push(p.coords.latitude), null, { maximumAge: 5000 });
  native.fix(1); geo.setPulse(60); assert.equal(native.open, 0, 'At rest once a position is known'); assert.ok(geo.resting);
  await wait(90); assert.equal(native.open, 1, 'and back after the pause');
  // Imprecise fixes wait for a better one; the best counts after a while.
  rough(2, 80); rough(3, 40); rough(4, 90); assert.deepEqual(a, [1]); await wait(45); assert.deepEqual(a, [1, 3]); assert.equal(native.open, 0);
  geo.wake(); assert.equal(native.open, 1, 'Awake at once'); native.fix(5); assert.deepEqual(a, [1, 3, 5]); assert.equal(native.open, 0);
  // Someone who cannot wait: continuous until they leave.
  const b = [], ib = geo.watchPosition(p => b.push(p.coords.latitude), null, { timeout: 20000 });
  assert.equal(native.open, 1); rough(6, 80); native.fix(7); assert.deepEqual(b, [6, 7]); assert.equal(native.open, 1);
  geo.clearWatch(ib); assert.equal(native.open, 0, 'At rest again');
  // No pulse: continuous again; nothing is left running after the last user.
  geo.setPulse(0); assert.equal(native.open, 1); native.fix(8); native.fix(9); assert.equal(native.open, 1); assert.deepEqual(a.slice(-2), [8, 9]);
  geo.setPulse(60); geo.clearWatch(id); await wait(100); assert.equal(native.open, 0); assert.ok(!geo.resting);
}

// A phone that first answers with the position it remembers: that one never
// puts the GPS to rest, nor does a precise one before the GPS had its time.
{
  const native = fakeNative(), geo = sharedGeolocation(native, { linger: 20, settle: 60, warm: 30, hold: 40, patience: 150 }), a = [];
  const id = geo.watchPosition(p => a.push([p.coords.latitude, geo.stale]));
  native.fix(1); geo.setPulse(50); assert.equal(native.open, 1, 'Not at rest before its time'); await wait(45); assert.equal(native.open, 0);
  a.length = 0; await wait(50); assert.equal(native.open, 1);
  native.fix(1, Date.now() - 30000); await wait(20); assert.deepEqual(a, [], 'Held back'); assert.equal(native.open, 1);
  native.fix(2); assert.deepEqual(a, [[2, false]], 'Told at once'); await wait(30); assert.deepEqual(a, [[2, false]], 'The new one instead'); assert.equal(native.open, 0);
  // Nothing newer: given as an old one, and the GPS goes on.
  a.length = 0; await wait(50); native.fix(2, Date.now() - 30000); await wait(100); assert.deepEqual(a, [[2, true]]); assert.equal(native.open, 1);
  native.fix(3); assert.deepEqual(a.at(-1), [3, false]); assert.equal(native.open, 0);
  // A clock that is behind: the second fix, newer than the first, is new.
  a.length = 0; await wait(55); native.fix(4, Date.now() - 90000); native.fix(5, Date.now() - 89000); await wait(35); assert.deepEqual(a, [[5, false]]);
  // Only a rough position: given, but the GPS goes on until its patience ends.
  a.length = 0; await wait(55); const rough = () => native.send({ coords: { latitude: 6, longitude: 9, accuracy: 90 }, timestamp: Date.now() });
  rough(); await wait(70); assert.deepEqual(a, [[6, false]]); assert.equal(native.open, 1); await wait(50); rough(); await wait(70); assert.equal(a.length, 2); assert.equal(native.open, 0);
  geo.clearWatch(id); await wait(80); assert.equal(native.open, 0);
}

// A silent watch, and one that was open while the page was hidden, are started again.
{
  const native = fakeNative(), geo = sharedGeolocation(native, { linger: 5, silence: 40 });
  const id = geo.watchPosition(() => {});
  await wait(60); geo.wake(); assert.equal(native.started, 1, 'Not while permission may still be asked');
  native.fix(1); await wait(55); assert.equal(native.started, 2); assert.equal(native.open, 1);
  geo.wake(); assert.equal(native.started, 3); assert.equal(native.open, 1);
  geo.clearWatch(id); await wait(60); assert.equal(native.open, 0); assert.equal(native.started, 3);
}

// Several users, one native watch with high accuracy.
{
  const native = fakeNative(), geo = sharedGeolocation(native, { linger: 50 });
  const a = [], b = [];
  const ia = geo.watchPosition(p => a.push(p.coords.latitude));
  const ib = geo.watchPosition(p => b.push(p.coords.latitude), null, { maximumAge: 5000 });
  assert.equal(native.started, 1, 'One native watch for every user');
  assert.equal(native.options.enableHighAccuracy, true);
  native.fix(45);
  assert.deepEqual(a, [45]); assert.deepEqual(b, [45]);
  // A late user gets the running watch's last fix at once (asynchronously),
  // even an old one: the watch would have reported a move.
  const c = [];
  geo.watchPosition(p => c.push(p.coords.latitude));
  assert.deepEqual(c, [], 'Never synchronously');
  await wait(5);
  assert.deepEqual(c, [45]);
  native.fix(46);
  assert.deepEqual(a, [45, 46], 'Every fix for every user');
  assert.deepEqual(c, [45, 46]);
  assert.equal(native.started, 1);
  // The native watch outlives its last user by the linger, then stops.
  for (const watch of [ia, ib, 3]) geo.clearWatch(watch);
  assert.equal(geo.users, 0);
  assert.equal(native.open, 1, 'Still running during the linger');
  const e = [];
  geo.watchPosition(p => e.push(p.coords.latitude));
  await wait(80);
  assert.equal(native.started, 1, 'Coming back within the linger reuses the watch');
  assert.deepEqual(e, [46], 'and answers at once with its last fix');
  geo.clearWatch(4);
  await wait(80);
  assert.equal(native.open, 0, 'Stopped after the linger');
  // A new native watch: no old fix is handed out; the first new one is.
  const f = [];
  geo.watchPosition(p => f.push(p.coords.latitude));
  await wait(5);
  assert.deepEqual(f, [], 'The stopped watch\'s fix is forgotten');
  assert.equal(native.started, 2);
  native.fix(47);
  assert.deepEqual(f, [47]);
  // Page hidden: the last fix is forgotten too.
  geo.forget();
  const g = [];
  geo.watchPosition(p => g.push(p.coords.latitude));
  await wait(5);
  assert.deepEqual(g, []);
}

// getCurrentPosition: one answer, then gone.
{
  const native = fakeNative(), geo = sharedGeolocation(native, { linger: 10 });
  const got = [];
  geo.getCurrentPosition(p => got.push(p.coords.latitude));
  native.fix(10); native.fix(11);
  assert.deepEqual(got, [10]);
  assert.equal(geo.users, 0);
}

// Timeouts are each user's own; the watch goes on after one, as the browser's does.
{
  const native = fakeNative(), geo = sharedGeolocation(native, { linger: 10 });
  const errors = [], fixes = [];
  const id = geo.watchPosition(p => fixes.push(p.coords.latitude), e => errors.push(e.code), { timeout: 30 });
  const quiet = [];
  geo.watchPosition(() => {}, e => quiet.push(e.code));
  await wait(45);
  assert.deepEqual(errors, [3], 'TIMEOUT for the user that set one');
  assert.deepEqual(quiet, [], 'No timeout for the user that did not');
  assert.equal(errors.length && native.open, 1);
  native.fix(20);
  assert.deepEqual(fixes, [20], 'Fixes still arrive after a timeout');
  geo.clearWatch(id);
  await wait(45);
  assert.deepEqual(errors, [3], 'No timeout after clearWatch');
}

// Denied: every user is told and dropped; the next request asks the browser again.
{
  const native = fakeNative(), geo = sharedGeolocation(native, { linger: 10 });
  const errors = [];
  geo.watchPosition(() => {}, e => errors.push(['a', e.code, e.PERMISSION_DENIED]));
  geo.watchPosition(() => {}, e => errors.push(['b', e.code]));
  native.fail(1);
  assert.deepEqual(errors, [['a', 1, 1], ['b', 1]]);
  assert.equal(geo.users, 0); assert.equal(native.open, 0);
  geo.watchPosition(() => {});
  assert.equal(native.started, 2, 'Asked again after a denial');
  // Unavailable: told, but kept.
  const kept = [];
  geo.watchPosition(p => kept.push(p.coords.latitude), () => kept.push('unavailable'));
  native.fail(2); native.fix(30);
  assert.deepEqual(kept, ['unavailable', 30]);
}

console.log('Terra location: one shared watch, last fix for late users, own timeouts, linger, forgetting, single answers and denial passed.');

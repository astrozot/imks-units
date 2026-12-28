import assert from 'node:assert/strict';
import { mapPixelRatio, contourCacheSize, whenMapSettles, keepCenterOnGround } from '../terra/map-performance.js';
import { ContourActor } from '../terra/contour-actor.js';
assert.equal(mapPixelRatio(3), 1.5); assert.equal(mapPixelRatio(1), 1);
assert.equal((mapPixelRatio(3) / 3) ** 2, .25, 'A 3x display needs one quarter of the previous drawing pixels');
assert.equal(contourCacheSize(390), 16); assert.equal(contourCacheSize(1200), 32);
class MapEvents {
  moving = true; listeners = new Set();
  isMoving() { return this.moving; }
  on(_, fn) { this.listeners.add(fn); }
  off(_, fn) { this.listeners.delete(fn); }
  end() { this.moving = false; for (const listener of this.listeners) listener(); }
}
const map = new MapEvents(), controller = new AbortController(); let ran = false;
const pending = whenMapSettles(map, controller.signal, 0).then(() => { ran = true; });
await Promise.resolve(); assert.equal(ran, false, 'New contour extraction waits while moving');
map.end(); await pending; assert.equal(ran, true); assert.equal(map.listeners.size, 0);
map.moving = true;
const canceled = new AbortController(), canceledJob = whenMapSettles(map, canceled.signal, 0);
canceled.abort(); await assert.rejects(canceledJob, { name: 'AbortError' }); assert.equal(map.listeners.size, 0);
// The height of a 3D map's centre is let go when a move ends, not while another goes on.
const tilted = Object.assign(new MapEvents(), { terrain: {}, _elevationFreeze: true, repaints: 0, triggerRepaint() { this.repaints++; } });
keepCenterOnGround(tilted);
for (const listener of tilted.listeners) listener();
assert.equal(tilted._elevationFreeze, true);
tilted.end(); assert.equal(tilted._elevationFreeze, false); assert.equal(tilted.repaints, 1);
class WorkerFixture {
  messages = []; terminated = false;
  postMessage(message) { this.messages.push(message); }
  terminate() { this.terminated = true; }
  reply(data) { this.onmessage({ data }); }
}
const actor = new ContourActor('fixture', { WorkerClass: WorkerFixture });
const initialized = actor.send('init', [], new AbortController(), undefined, { managerId: 7, actor, cacheSize: 16 });
const init = actor.worker.messages.at(-1); assert.equal('actor' in init.args[0], false);
actor.worker.reply({ type: 'response', id: init.id }); await initialized;
const request = actor.send('fetchContourTile', [], new AbortController(), undefined, 7, 12, 1, 2);
const message = actor.worker.messages.at(-1);
assert.deepEqual(message.args, [7, 12, 1, 2]);
actor.worker.reply({ type: 'response', id: message.id, response: { data: 42 } });
assert.deepEqual(await request, { data: 42 }); assert.equal(actor.pending.size, 0);
const abort = new AbortController(), aborted = actor.send('fetchTile', [], abort);
abort.abort(); await assert.rejects(aborted, { name: 'AbortError' }); assert.equal(actor.worker.messages.at(-1).type, 'cancel');
const inFlight = actor.send('fetchTile', [], new AbortController());
actor.destroy(); await assert.rejects(inFlight, { name: 'AbortError' });
assert.equal(actor.worker.terminated, true); assert.equal(actor.pending.size, 0);
const timed = new ContourActor('fixture', { WorkerClass: WorkerFixture, timeoutMs: 1 });
await assert.rejects(timed.send('fetchTile', [], new AbortController()), /timed out/); assert.equal(timed.pending.size, 0); timed.destroy();
console.log('Terra map performance: density budget, gesture deferral, cancellation, owned worker teardown and timeouts passed.');

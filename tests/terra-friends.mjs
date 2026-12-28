// Sharing your position with friends (terra/friends.js) through the relay
// (workers/terra-share), run here with a storage in memory: who can read and
// write, what the relay can see, how it ends, and when a position is sent.
// Run with: node tests/terra-friends.mjs
import assert from 'node:assert/strict';
import { newShare, shareId, seal, open, isDue, isOver, pause, relay, HOUR, KEEP } from '../terra/friends.js';
import { friendLink, readLink } from '../terra/share.js';
import { shareRelay } from './terra-fixtures.mjs';

const realNow = Date.now; let clock = realNow(); Date.now = () => clock;
const server = shareRelay(), origin = 'https://astrozot.github.io';
const ask = (path, options = {}) => server.fetch(new Request(`https://relay.test${path}`, { ...options, headers: { Origin: origin, ...options.headers } }));
const via = relay('https://relay.test', (url, { cache, signal, headers, ...options }) => server.fetch(new Request(url, { ...options, headers: { Origin: origin, ...headers } })));
try {
  // The link: id and key, never the token.
  const share = await newShare(3), link = friendLink('https://x.test/terra/', { ...share, name: 'Anna & Pia' });
  assert.equal(share.id, await shareId(share.token)); assert.equal(share.until, clock + 3 * HOUR); assert.ok(!link.includes(share.token));
  const friend = readLink(`Follow me: ${link}.`);
  assert.deepEqual(friend, { kind: 'friend', id: share.id, key: share.key, name: 'Anna & Pia' });
  assert.equal(readLink(link.slice(0, 60)).kind, 'broken', 'cut short');

  // Sealed: only with the right key and id, different each time.
  const text = await seal(share, { lat: 1 }), other = await newShare(3);
  assert.notEqual(text, await seal(share, { lat: 1 })); assert.deepEqual(await open(friend, text), { lat: 1 });
  await assert.rejects(open({ ...friend, key: other.key }, text)); await assert.rejects(open({ ...friend, id: other.id }, text));

  // Sent and read; the age holds although the friend's clock is an hour slow.
  assert.equal(await via.read(friend), null, 'nothing yet');
  const fix = { lat: 45.867241, lon: 10.859863, accuracy: 12.4, time: clock - HOUR - 20000 };
  await via.send(share, fix, clock - HOUR);
  clock += 60000;
  assert.deepEqual(await via.read(friend), { lat: 45.86724, lon: 10.85986, accuracy: 12, time: clock - 80000, until: share.until });
  const stored = JSON.stringify([...server.objects.values()].map(o => [...o.data]));
  for (const secret of ['45.86', '10.85', share.key, share.token]) assert.ok(!stored.includes(secret), 'the relay cannot read it');

  // Only the writer can write or delete, only from Terra, only positions.
  const put = (id, token, body, headers) => ask(`/p/${id}`, { method: 'PUT', body: JSON.stringify(body), headers: { Authorization: `Bearer ${token}`, ...headers } });
  const good = { data: text, expires: clock + HOUR };
  assert.equal((await put(share.id, other.token, good)).status, 403); assert.equal((await put(share.id, share.key, good)).status, 403);
  assert.equal((await ask(`/p/${share.id}`, { method: 'DELETE' })).status, 403);
  assert.equal((await put(share.id, share.token, good, { Origin: 'https://evil.test' })).status, 403); assert.equal((await ask(`/p/${share.id}`, { headers: { Origin: 'https://evil.test' } })).status, 403);
  for (const [body, status] of [[{ data: '<b>', expires: 1 }, 400], [{ data: text }, 400], [{ data: text, expires: clock - 1 }, 400], [{ data: 'x'.repeat(3000), expires: 1 }, 413]]) assert.equal((await put(share.id, share.token, body)).status, status);
  assert.equal((await ask('/p/short')).status, 404); assert.equal((await ask(`/p/${share.id}`, { method: 'POST' })).status, 405);
  const preflight = await ask(`/p/${share.id}`, { method: 'OPTIONS' }); assert.equal(preflight.status, 204); assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  assert.equal((await put(share.id, share.token, good)).status, 204); assert.equal((await put(share.id, share.token, good)).status, 429, 'too soon');

  // It ends by itself, and leaves nothing behind.
  clock = share.until - 1000; assert.equal(isOver(share), false); await via.send(share, fix); assert.ok(await via.read(friend));
  clock = share.until; assert.equal(isOver(share), true); assert.equal(await via.read(friend), null);
  await server.alarms(); assert.equal(server.objects.get(share.id).data.size, 0);
  // Until stopped: the last position stays a week, each new one renews it.
  const always = await newShare(0); assert.equal(always.until, null); assert.equal(isOver(always, clock + 1e12), false);
  await via.send(always, fix); clock += KEEP - 1000; await via.send(always, fix); clock += 5000; await server.alarms();
  assert.ok(await via.read(always), 'renewed'); await via.stop(always); assert.equal(await via.read(always), null); assert.equal(server.objects.get(always.id).data.size, 0);
  await via.send(always, fix); clock += KEEP; await server.alarms(); assert.equal(server.objects.get(always.id).data.size, 0, 'forgotten after a week');

  // When to send.
  const sent = { lat: 46, lon: 11, accuracy: 10, time: 0, at: 0 }, at = (dLat, time, accuracy = 10) => ({ lat: 46 + dLat / 111195, lon: 11, accuracy, time });
  assert.ok(isDue(at(0, 0), null, 0)); assert.ok(!isDue(at(500, 9e3), sent, 10e3), 'not twice in 30 s');
  assert.ok(isDue(at(30, 39e3), sent, 40e3)); assert.ok(!isDue(at(20, 39e3), sent, 40e3), 'hardly moved'); assert.ok(!isDue(at(60, 39e3, 80), sent, 40e3), 'within the uncertainty');
  assert.ok(isDue(at(0, 39e3, 4), sent, 40e3), 'more precise'); assert.ok(isDue(at(0, 119e3), sent, 120e3)); assert.ok(!isDue(at(0, 0), sent, 500e3), 'the same position');
  assert.equal(pause({ last: { time: clock } }), 30e3); assert.equal(pause({ last: { time: clock - HOUR } }), 120e3); assert.equal(pause({}), 120e3);
} finally { Date.now = realNow; }
console.log('Terra friends: links, encryption, relay access and limits, expiry and when to send passed.');

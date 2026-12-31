// Friends and groups (terra/groups.js) through the relay (workers/terra-share),
// run here with a storage in memory: codes, joining, one request for the whole
// group, who can do what, what the relay can see, and how things end.
// Run with: node tests/terra-groups.mjs
import assert from 'node:assert/strict';
import { newGroup, groupRelay, others, isSharing, begin, people, readCode, showCode, newCode, codeKeys, INVITE_LASTS } from '../terra/groups.js';
import { HOUR, KEEP } from '../terra/friends.js';
import { joinLink, readLink } from '../terra/share.js';
import { IDLE } from '../workers/terra-share/index.js';
import { shareRelay } from './terra-fixtures.mjs';

const realNow = Date.now; let clock = realNow(); Date.now = () => clock;
const server = shareRelay(), origin = 'https://astrozot.github.io', asked = [];
const rooms = groupRelay('https://relay.test', (url, { cache, signal, headers, ...options }) => { asked.push(`${options.method} ${new URL(url).pathname.slice(0, 3)}`); return server.fetch(new Request(url, { ...options, headers: { Origin: origin, ...headers } })); });
const fails = (promise, status) => assert.rejects(promise, error => error.status === status);
const anna = { name: 'Anna', who: 'anna-1' }, bruno = { name: 'Bruno', who: 'bruno-1' }, carla = { name: 'Carla', who: 'carla-1' };
const fix = (lat, age = 0) => ({ lat, lon: 10.859863, accuracy: 12.4, time: clock - age });
try {
  // Codes: typed carelessly, in a link, or in the message around it.
  for (let i = 0; i < 50; i++) { const code = newCode(); assert.equal(readCode(showCode(code)), code); }
  assert.equal(readCode(' ktrm 4829 '), 'KTRM4829'); assert.equal(readCode('kOrm-4i2L'), 'K0RM4121');
  const link = joinLink('https://x.test/terra/', 'KTRM4829'); assert.equal(link, 'https://x.test/terra/#join=KTRM-4829');
  for (const text of [link, `Look: ${link}.`, 'Code: KTRM-4829\nhttps://x.test']) assert.equal(readCode(text), 'KTRM4829', text);
  assert.deepEqual(readLink(`See ${link}.`), { kind: 'join', code: 'KTRM4829' }); assert.equal(readLink('#join=KTR').kind, 'broken');
  for (const text of ['', 'hello', 'KTRM-482', 'KTRM-48299', 'https://x.test/']) assert.equal(readCode(text), null, text);
  assert.notEqual((await codeKeys('KTRM4829')).id, (await codeKeys('KTRM4828')).id);

  // Two friends.
  const a = await newGroup({ pair: true }); await rooms.create(a, anna); assert.equal(others(a).length, 0);
  Object.assign(a, { sharing: true, hours: 3 }); begin(a); assert.equal(isSharing(a), false, 'nobody there: nothing is shared');
  a.invite = await rooms.invite(a, anna);
  const seen = await rooms.look(a.invite.code); assert.deepEqual([seen.from, seen.pair, seen.group], ['Anna', true, a.id]);
  const b = await rooms.join(seen, bruno); assert.equal(others(b)[0].name, 'Anna'); assert.equal(others(b)[0].last, null);
  await rooms.sync(a); assert.equal(others(a)[0].name, 'Bruno'); assert.equal(a.invite, null, 'spent'); begin(a); assert.ok(isSharing(a)); assert.equal(a.until, clock + 3 * HOUR);
  await fails(rooms.join(seen, carla), 403);
  // The position goes one way and back, its age right.
  await rooms.sync(a, { fix: fix(45.867241, 20000) }); clock += 60000;
  await rooms.sync(b, { fix: fix(46) });
  assert.deepEqual(others(b)[0].last, { lat: 45.86724, lon: 10.85986, accuracy: 12, time: clock - 80000 });
  await fails(rooms.sync(b, { fix: fix(46.1) }), 429);
  // Nothing readable at the relay.
  const stored = JSON.stringify([...server.groups.values(), ...server.invites.values()].map(o => [...o.data]));
  for (const secret of ['45.86', '10.85', 'Anna', 'anna-1', a.key, a.token, b.token, seen.secret, 'KTRM']) assert.ok(!stored.includes(secret), secret);
  // Taken back; ended by itself.
  await rooms.sync(b, { fix: null }); await rooms.sync(a); assert.equal(others(a)[0].last, null);
  clock = a.until; assert.equal(isSharing(a), false); await rooms.sync(b); assert.equal(others(b)[0].last, null);
  await server.alarms(); assert.ok(![...server.groups.get(a.id).data.values()].some(v => v.data), 'deleted');
  // One leaves; the last one takes the group along.
  await rooms.leave(b); await fails(rooms.sync(b), 403); await rooms.sync(a); assert.equal(others(a).length, 0); a.until = null; assert.equal(isSharing(a), false, 'alone again');
  await rooms.leave(a); assert.equal(server.groups.get(a.id).data.size, 0); await fails(rooms.sync(a), 404);

  // A group: one request sends to all and brings all.
  const g = await newGroup({ title: 'Grigna' }); await rooms.create(g, anna); await fails(rooms.create(g, anna), 409);
  g.invite = await rooms.invite(g, anna); const way = await rooms.look(g.invite.code); assert.equal(way.title, 'Grigna');
  const gb = await rooms.join(way, bruno); clock += 1000; const gc = await rooms.join(way, carla); g.until = gb.until = null;
  await rooms.sync(gb, { fix: fix(46) });
  asked.length = 0; await rooms.sync(g, { fix: fix(45) }); assert.deepEqual(asked, ['PUT /g/']); assert.deepEqual(others(g).map(m => [m.name, !!m.last]), [['Bruno', true], ['Carla', false]]);
  await rooms.sync(gc); assert.deepEqual(others(gc).map(m => m.last?.lat), [45, 46]);
  await rooms.sync(gb, { person: { ...bruno, name: 'Bruno B.' } }); await rooms.sync(gc); assert.equal(others(gc)[1].name, 'Bruno B.'); assert.equal(others(gc)[1].last.lat, 46, 'a new name keeps the position');
  // Only the creator removes others, and no invitation then stays good.
  await fails(rooms.leave(gb, gc.me), 403); await rooms.leave(g, gc.me); await fails(rooms.sync(gc), 403); await fails(rooms.join(way, carla), 403);
  await rooms.sync(g); assert.equal(g.invite, null);
  // Codes and groups end.
  const late = await rooms.invite(g, anna); clock += INVITE_LASTS; assert.equal(await rooms.look(late.code), null); await fails(rooms.join(way, carla), 403);
  await server.alarms(); assert.ok([...server.invites.values()].every(o => o.data.size === 0));
  clock += KEEP; await server.alarms(); await rooms.sync(g); assert.equal(others(g)[0].last, null, 'forgotten after a week');
  clock += IDLE + 1; await server.alarms(); assert.equal(server.groups.get(g.id).data.size, 0); await fails(rooms.sync(g), 404);

  // Refused.
  const ask = (method, path, body, headers = {}) => server.fetch(new Request(`https://relay.test${path}`, { method, headers: { Origin: origin, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).then(r => r.status);
  const own = { Authorization: `Bearer ${g.token}` };
  assert.equal(await ask('POST', `/g/${g.id}`, {}), 403); assert.equal(await ask('POST', `/g/${g.id}`, {}, own), 400); assert.equal(await ask('POST', `/g/${b.id}`, {}, own), 403);
  assert.equal(await ask('PUT', `/g/${g.id}`, { data: 'x'.repeat(3000) }, own), 413); assert.equal(await ask('PUT', `/g/${g.id}`, { data: '<b>', expires: 1 }, own), 400); assert.equal(await ask('GET', `/g/${g.id}`, undefined, own), 405);
  assert.equal(await ask('PUT', `/g/${g.id}`, {}, { ...own, Origin: 'https://evil.test' }), 403); assert.equal(await ask('PUT', `/i/${g.id}`, { data: 'no', expires: 1 }), 400);

  // On the map each person once, at the latest position; hidden, or not.
  const m = (who, time) => ({ id: who + time, who, name: who, last: time ? { time } : null }), x = { me: 'me', members: [m('p', 5), m('q', 0)] }, y = { me: 'me', members: [m('p', 9), m('r', 3), { id: 'me', last: { time: 1 } }] };
  const shown = (...args) => people(...args).map(p => p.who + p.last.time);
  assert.deepEqual(shown([x, y]), ['p9', 'r3']); assert.deepEqual(shown([x, { ...y, off: true }]), ['p5']); assert.deepEqual(shown([x, y], ['p']), ['r3']);
} finally { Date.now = realNow; }
console.log('Terra groups: codes, joining, one request for all, access, hiding and expiry passed.');

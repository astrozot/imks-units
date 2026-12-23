// The finer lunar limb for contacts (js/lunarlimbtiles.js): its tiles, the
// eclipses near the edge of the path and the graze that the 1/16° map or
// the compact Moon get wrong, and every way the tiles can fail to come.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { solarLocal, occultationLocal, topocentric } from '../js/astro.js';
import { contactTable, tableEphemeris, solarLimbContacts } from '../js/lunarcontacts.js';
import { LIMB_TILES } from '../js/lunarlimbindex.js';
import { limbContacts, fineContacts, readLimbTile, forgetLimbTiles, LIMB_CACHE } from '../js/lunarlimbtiles.js';
import { readLunarDEM } from '../tools/lunar-dem.mjs';

const T = (s) => Date.parse(s) / 1000, root = new URL('../data/lunar-limb/', import.meta.url);
const fileOf = (id) => `${id}-${LIMB_TILES[id][1].slice(0, 12)}.bin`;

// 1. The files are those of the index.
const ids = Object.keys(LIMB_TILES), files = fs.readdirSync(root).filter((f) => f.endsWith('.bin'));
assert.deepEqual(files.sort(), ids.map(fileOf).sort(), 'the tiles are those listed');
let total = 0;
for (const id of ids) {
  const body = fs.readFileSync(new URL(fileOf(id), root));
  assert.equal(body.length, LIMB_TILES[id][0], id); total += body.length;
  assert.ok(crypto.createHash('sha256').update(body).digest('hex').startsWith(LIMB_TILES[id][1]), id);
}
assert.ok(total < 16e6, `the whole band stays small: ${total}`);

// A network and a cache of our own, that can fail in every way.
let network, requests = 0, stored = new Map(), storage = 'ok';
const serve = (url) => new Response(fs.readFileSync(new URL(url)));
globalThis.fetch = async (url, options = {}) => { requests++; options.signal?.throwIfAborted(); return network(String(url), options); };
globalThis.caches = { async open(name) {
  assert.equal(name, LIMB_CACHE);
  if (storage === 'denied') throw new DOMException('denied', 'SecurityError');
  return {
    async match(url) { const b = stored.get(url); return b && new Response(b); },
    async put(url, response) { if (storage === 'full') throw new DOMException('full', 'QuotaExceededError'); stored.set(url, await response.arrayBuffer()); },
    async delete(url) { return stored.delete(url); },
  };
} };
const reset = (net = serve) => { network = net; requests = 0; stored = new Map(); storage = 'ok'; forgetLimbTiles(); };

// 2. Published contacts near the edge, with the native ephemeris (its
// offsets from the compact one, tests/fixtures).
const { cases } = JSON.parse(fs.readFileSync(new URL('./fixtures/lunar-contacts-native.json', import.meta.url), 'utf8'));
const nativeOf = ({ t0, offsets }) => ({ topocentric(body, t, place) {
  const p = topocentric(body, t, place), x = (t - t0) / 1800, i = Math.floor(x), f = x - i, j = body === 'moon' ? 0 : 1;
  assert.ok(i >= 0 && i + 1 < offsets.length, 'within the fixture');
  const o = offsets[i][j].map((v, k) => v * (1 - f) + offsets[i + 1][j][k] * f);
  return { ra: p.ra + o[0], dec: p.dec + o[1], dist: p.dist + o[2] };
} });
const field = readLunarDEM();
const rows = [];
for (const [name, sunRadius, C2, C3] of [['Vale 2017', 959.63, '2017-08-21T17:25:34.3Z', '2017-08-21T17:26:06.9Z'], ['Stephenville 2024', 959.95, '2024-04-08T18:39:06.1Z', '2024-04-08T18:39:19.0Z']]) {
  reset();
  const { place } = cases[name], ephemeris = nativeOf(cases[name]), e = solarLocal(T(C2), place), table = contactTable(e, 'sun', place, ephemeris);
  const direct = solarLimbContacts(e, place, { field, ephemeris, sunRadius }), viaTable = solarLimbContacts(e, place, { field, ephemeris: tableEphemeris(table), sunRadius });
  for (const k of ['C1', 'C2', 'C3', 'C4']) assert.equal(viaTable.absolute[k], direct.absolute[k], 'the table holds every place asked for');
  const r = await fineContacts({ event: e, place, table, sunRadius });
  const compact = solarLimbContacts(e, place, { field, sunRadius });
  const miss = (x) => Math.max(Math.abs(x.absolute.C2 - T(C2)), Math.abs(x.absolute.C3 - T(C3)));
  rows.push(`${name} ${miss(compact).toFixed(1)} → ${miss(direct).toFixed(1)} → ${miss(r).toFixed(1)} s (${requests} tiles)`);
  assert.ok(miss(r) < 0.6, `${name}: C2 and C3 within 0.6 s of the published ones: ${miss(r)}`);
  assert.ok(miss(r) < miss(direct) && miss(direct) < miss(compact), `${name}: better with each step`);
  assert.ok(requests < 130, `only the tiles needed: ${requests}`);
}
const ain = { ra: 15 * (4 + 42 / 60 + 14.7007 / 3600), dec: 22 + 57 / 60 + 24.943 / 3600, pmdec: -20.33, plx: 8, rv: 15 };
ain.pmra = -0.0206 * 150 * Math.cos(ain.dec * Math.PI / 180);
{
  // Yeysk saw a first blink at 02:15:41.4–44.8 that the 1/16° map lacks.
  reset();
  const { place } = cases['ZC 709 Yeysk'], ephemeris = nativeOf(cases['ZC 709 Yeysk']), e = occultationLocal(ain, 'moon', T('2021-09-27T02:17Z'), place), table = contactTable(e, ain, place, ephemeris);
  const r = await fineContacts({ event: e, target: ain, place, table }), first = r.absolute.C1;
  assert.ok(Math.abs(first - T('2021-09-27T02:15:41.41Z')) < 1, `the first blink of the graze: ${new Date(first * 1000).toISOString()}`);
  rows.push(`graze at Yeysk: first disappearance ${(first - T('2021-09-27T02:15:41.41Z')).toFixed(1)} s off, ${r.events.length / 2} blinks`);
}

// 3. Failures: the stored Moon's contacts come first and stay.
const place = [40, 45, 100], event = occultationLocal(ain, 'moon', T('2021-09-27T01:30Z'), place);
const job = { event, target: ain, place, field }, run = async (j = job, options = {}) => { const seen = []; await limbContacts(j, (x) => seen.push(x), options); return seen; };
const limbs = (seen) => seen.map((x) => x.limb);
reset();
const good = await run();
assert.deepEqual(limbs(good), ['detailed', 'fine']);
await new Promise((r) => setTimeout(r, 20));
const needed = requests, answer = JSON.stringify(good[1].result.shifts);
assert.equal(stored.size, needed, 'every tile fetched is kept');
const saved = new Map(stored);
const again = (x) => JSON.stringify(x.at(-1).result?.shifts) === answer;

// offline afterwards: from the cache alone
forgetLimbTiles(); requests = 0; network = async () => { throw new TypeError('offline'); };
assert.ok(again(await run()) && requests === 0, 'offline, from the tiles kept');
// a damaged and a shortened copy in the cache are fetched again
reset(); stored = new Map(saved);
const [first, second] = [...stored.keys()], broken = new Uint8Array(stored.get(first).slice(0)); broken[200] ^= 1;
stored.set(first, broken.buffer); stored.set(second, stored.get(second).slice(0, 500));
assert.ok(again(await run()) && requests === 2, `damaged copies are replaced: ${requests}`);
await new Promise((r) => setTimeout(r, 20));
assert.equal(stored.get(first).byteLength, saved.get(first).byteLength);

const page = '<!doctype html><title>Not found</title>';
const failures = {
  offline: async () => { throw new TypeError('Failed to fetch'); },
  'missing (404)': async () => new Response(page, { status: 404 }),
  'server error': async () => new Response('', { status: 503 }),
  'a page instead (captive portal)': async () => new Response(page),
  'cut short': async (url) => new Response(fs.readFileSync(new URL(url)).subarray(0, 1000)),
  damaged: async (url) => { const b = new Uint8Array(fs.readFileSync(new URL(url))); b[300] ^= 4; return new Response(b); },
  'one tile only': async (url) => (requests === 3 ? new Response('', { status: 404 }) : serve(url)),
  'no answer': (url, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))),
  'an answer that stalls': async (url, { signal }) => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(10)); signal.addEventListener('abort', () => c.error(signal.reason)); } })),
};
for (const [name, net] of Object.entries(failures)) {
  reset(net);
  const seen = await run(job, { timeout: 60 });
  assert.deepEqual(limbs(seen), ['detailed', 'unavailable'], name);
  assert.equal(JSON.stringify(seen[0].result.shifts), JSON.stringify(good[0].result.shifts), name);
  assert.ok(requests <= 6, `${name}: it gives up at the first failure (${requests})`);
  for (const [url, b] of stored) assert.equal(b.byteLength, saved.get(url)?.byteLength, `${name}: nothing bad is kept`);
  // the next try, with the server back
  network = serve;
  assert.ok(again(await run()), `${name}: recovers`);
}
// without the detailed Moon: the smooth limb stays, or the finer one comes
reset(failures.offline);
assert.deepEqual(limbs(await run({ event, target: ain, place })), ['unavailable']);
network = serve;
const alone = await run({ event, target: ain, place });
assert.ok(alone.length === 1 && again(alone), 'the finer limb needs no detailed Moon');
// no space left, or no storage at all
for (const s of ['full', 'denied']) { reset(); storage = s; assert.ok(again(await run()), s); assert.equal(stored.size, 0); }
// cancelled: nothing more is reported
{
  reset(failures['no answer']);
  const control = new AbortController();
  setTimeout(() => control.abort(), 30);
  assert.deepEqual(limbs(await run(job, { signal: control.signal, timeout: 5000 })), ['detailed']);
  await assert.rejects(readLimbTile(ids[0], { signal: control.signal }));
}
console.log(`Lunar limb tiles checks passed: ${ids.length} tiles, ${(total / 1e6).toFixed(1)} MB; worst of C2/C3 (compact Moon at 1/16° → JPL at 1/16° → JPL at 1/32°): ${rows.join('; ')}; an occultation needs ${needed}`);

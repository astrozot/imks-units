// Rain radar worker (js/radar-worker.js) with made-up sources: tiles of a list
// already replaced by a newer one, a source that fails for a moment, tiles no
// longer wanted. Run: node tests/radar-worker.mjs
import assert from 'node:assert/strict';
import { TILE, DPC, OPERA, PAST, operaFileUrl } from '../js/radar-core.js';

const MIN = 60e3, T = Math.floor(Date.now() / (5 * MIN)) * 5 * MIN - 10 * MIN, answers = new Map();
let latest = T, failures = 0, asked = 0;
// Europe's composite: one file, 40 dBZ everywhere, all its blocks the same
// bytes. `short` and `stalled`: how many of the next blocks are cut, or hang.
const SIDE = 512, N = Math.ceil(OPERA.width / SIDE) * Math.ceil(OPERA.height / SIDE), AT = 4096, COUNT = SIDE * SIDE * 4, file = new ArrayBuffer(AT + COUNT), view = new DataView(file);
{
  const tags = [[256, 3, 1, OPERA.width], [257, 3, 1, OPERA.height], [258, 3, 1, 32], [259, 3, 1, 1], [277, 3, 1, 1], [322, 3, 1, SIDE], [323, 3, 1, SIDE], [324, 4, N, 1024], [325, 4, N, 2048], [339, 3, 1, 3]];
  view.setUint16(0, 0x4949); view.setUint16(2, 42, true); view.setUint32(4, 8, true); view.setUint16(8, tags.length, true);
  tags.forEach(([tag, type, n, value], i) => { const o = 10 + i * 12; view.setUint16(o, tag, true); view.setUint16(o + 2, type, true); view.setUint32(o + 4, n, true); if (type === 3) view.setUint16(o + 8, value, true); else view.setUint32(o + 8, value, true); });
  for (let k = 0; k < N; k++) { view.setUint32(1024 + 4 * k, AT, true); view.setUint32(2048 + 4 * k, COUNT, true); }
  new Float32Array(file, AT).fill(40);
}
let europe = false, short = 0, stalled = 0, blocks = 0;
function opera(url, { headers, signal }) {
  if (!europe) return new Response('', { status: 404 });
  if (!headers) return new Response(`OPERA@${new Date(T).toISOString().slice(0, 16).replace(/[-:]/g, '')}@0@DBZH.tiff`);
  assert.equal(url, operaFileUrl(T));
  const [from, to] = headers.Range.match(/\d+/g).map(Number), bytes = file.slice(from, to + 1);
  if (from < AT) return new Response(bytes, { status: 206 });
  blocks++;
  if (stalled > 0) { stalled--; return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))); }
  return new Response(short-- > 0 ? bytes.slice(0, 2349) : bytes, { status: 206 });
}
// Italy's radars see 30 dBZ everywhere.
globalThis.fetch = async (url, init = {}) => {
  if (url.startsWith(DPC.api)) return Response.json({ lastProducts: [{ time: latest }] });
  if (!url.startsWith(DPC.base)) return opera(url, init);
  asked++;
  if (failures > 0) { failures--; throw new TypeError('Failed to fetch'); }
  return new Response('tile');
};
const grey = new Uint8ClampedArray(TILE * TILE * 4).fill(128).map((v, k) => k % 4 === 3 ? 255 : v);
globalThis.ImageData = class { constructor(data) { this.data = data; } };
globalThis.createImageBitmap = async source => ({ source, close() {} });
globalThis.OffscreenCanvas = class { getContext() { return { clearRect() {}, drawImage() {}, getImageData: () => ({ data: grey }) }; } };
globalThis.self = { postMessage: message => answers.get(message.id)?.(message) };
await import('../js/radar-worker.js');
let id = 0;
const call = message => { const mine = ++id; return Object.assign(new Promise(resolve => { answers.set(mine, resolve); self.onmessage({ data: { ...message, id: mine } }); }), { tile: mine }); };
const wet = ({ data, error }) => { assert.equal(error, undefined); return data.source.data[3 + 4 * TILE * 128 + 4 * 128] > 0; };
const tile = (kind, place = '7/68/47') => call({ type: 'tile', url: `radar://${kind}/${place}` });

const { frames } = await call({ type: 'frames' });
assert.equal(frames[PAST].time, T);
assert.ok(wet(await tile(`o/${T}`)), 'the latest');
assert.ok(wet(await tile(`f/${T}/30`)), 'a forecast');
// Five minutes later no frame of the new list has the time of an old one; the
// page still shows, and asks for, the old ones.
latest = T + 5 * MIN;
const next = (await call({ type: 'frames', force: true })).frames;
assert.ok(!next.some(f => !f.lead && frames.some(g => !g.lead && g.time === f.time)));
assert.ok(wet(await tile(`o/${T - 20 * MIN}`)), 'a frame of the list before');
assert.ok(wet(await tile(`f/${T}/60`)), 'a forecast of the list before');
assert.ok(wet(await tile(`o/${latest}`)), 'the new latest');
console.log('Radar worker: frames of the list before passed');

// One failed request does not leave a hole.
failures = 1;
assert.ok(wet(await tile(`o/${T - 40 * MIN}`, '7/67/46')), 'asked again');
assert.equal(failures, 0);
console.log('Radar worker: a failed request is made again passed');

// A tile given up before its turn costs no request.
{
  const before = asked, given = tile(`o/${T - 60 * MIN}`, '7/66/45');
  self.onmessage({ data: { type: 'cancel', tile: given.tile } });
  assert.ok((await given).error); assert.equal(asked, before);
}
// The frames to come, for the tiles on the map: then nothing is left to ask.
{
  await tile(`o/${T}`);
  self.onmessage({ data: { type: 'warm', base: T, times: [T - 80 * MIN] } });
  await new Promise(resolve => setTimeout(resolve, 200));
  const before = asked;
  assert.ok(wet(await tile(`o/${T - 80 * MIN}`))); assert.equal(asked, before);
}
console.log('Radar worker: tiles given up, frames made ready passed');

// A block cut short, and one that hangs, are asked for again.
europe = true; latest = 0;
await call({ type: 'frames', force: true });
for (const [fault, place] of [['cut', '7/60/40'], ['hanging', '7/72/40']]) {
  const before = blocks, began = Date.now();
  if (fault === 'cut') short = 1; else stalled = 1;
  assert.ok(wet(await tile(`o/${T}`, place)), fault);
  assert.ok(blocks - before >= 2 && Date.now() - began < 3000, `${fault}: ${blocks - before} blocks`);
}
console.log('Radar worker: blocks cut short or hanging passed');
process.exit(0);

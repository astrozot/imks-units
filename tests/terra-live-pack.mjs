// The apps' forecasts straight from the open data (live-pack.js, live-fields.js): runs and times, which model fills a view, views around the
// world, fields that are given up, room, what is fetched ahead, and a worker that does not start.
import assert from 'node:assert/strict';
import { livePack, liveEntries, plainView, entryOf, workerFields, AHEAD } from '../terra/live-pack.js';
import { MODELS, wantedRuns, liveFields, isFine } from '../terra/live-fields.js';
import { omWeather } from '../js/omweather.js';
import { byteSource } from '../js/omfile.js';
import { fakeBucket } from './om-fake.js';

const H = 36e5, now = Date.parse('2027-01-02T09:20Z'), run = Date.parse('2027-01-02T06:00Z'), hourly = (r, n) => Array.from({ length: n + 1 }, (_, i) => r + i * H);
assert.deepEqual(plainView({ centre: [45, 371], bounds: [360, 40, 382, 50], zoom: 6 }), { centre: [45, 11], bounds: [0, 40, 22, 50], zoom: 6, turn: -360 });
{ const { bounds: [w, , e] } = plainView({ centre: [45, 11], bounds: [-80, 20, 100, 70], zoom: 10 }); assert.ok(w > 8 && e < 14, 'a tilted map does not ask for all to the horizon'); }
// The long run of ECMWF's reaches further than the newest one.
assert.ok(wantedRuns(MODELS.ecmwf, run).includes(run) && wantedRuns(MODELS.ecmwf, run).includes(run - 6 * H)); assert.deepEqual(wantedRuns(MODELS['icon-2i'], run), [run]);
{ const e = entryOf('icon-2i', { run, times: hourly(run, 72) }); assert.equal(e.layers.rain.times[0], run / 1000 + 3600, 'rain from the first step on'); assert.equal(e.layers.rain.times.length, 72); assert.ok(e.layers.rain24.times.at(-1) * 1000 <= run + 48 * H, 'the last 24 hours end with the run'); assert.ok(e.layers.snow.times.every(t => t % 10800 === 0)); }

const weather = { asked: 0, latest: async source => { weather.asked++; if (weather.down) throw new Error('down'); return { run, times: hourly(run, source === 'meteoswiss_icon_ch1' ? 33 : 120) }; }, run: async (_, r) => ({ run: r, times: hourly(r, 168) }) };
let store = null; const remembered = { get: () => store, set: v => { store = JSON.parse(JSON.stringify(v)); } }, jobs = [];
const make = job => { jobs.push(job); return new Promise((done, fail) => { job.finish = (v = 7) => done([new (isFine(job.layer) ? Float32Array : Uint8Array)(job.lattice.nx * job.lattice.ny).fill(v)]); job.signal?.addEventListener('abort', () => fail(job.signal.reason)); }); };
const italy = { centre: [44, 11], bounds: [8, 42, 14, 46], zoom: 7 }, alps = { centre: [46.5, 8.5], bounds: [8, 46, 9, 47], zoom: 9 }, chile = { centre: [-33, -70], bounds: [-75, -36, -65, -30], zoom: 6 };
const pack = livePack({ weather, make, remembered, room: 3e6, saveData: () => false }); assert.ok(pack.live);
const entries = await pack.open(now), first = (layer, view) => liveEntries(entries, layer, view)[0]?.model;
assert.deepEqual([first('rain', alps), first('rain', italy), first('rain', chile), first('air', italy), first('air', chile), first('waves', chile), first('chance', alps), first('chance', chile)], ['icon-ch1', 'icon-2i', 'ecmwf', 'cams', 'cams-world', 'waves', 'chance-ch1', 'ecmwf-chance']);
assert.equal(first('temperature', { centre: [20, 0], bounds: [-170, -70, 170, 80], zoom: 1 }), 'ecmwf-aloft', 'from afar the coarser files');
assert.equal(weather.asked, Object.keys(MODELS).length); await pack.open(now + 60e3); assert.equal(weather.asked, Object.keys(MODELS).length, 'not asked for again at once');
// Another view gives up the field of the last one (null); the same one is made once.
const flush = () => new Promise(r => setTimeout(r)), t = run + 5 * H;
{
  const a = pack.field('rain', t, italy), same = pack.field('rain', t, italy); await flush(); const n = jobs.length; assert.equal(n, 1);
  const b = pack.field('rain', t, chile); await flush(); assert.equal(await a, null); assert.equal(await same, null); jobs.at(-1).finish(); assert.ok((await b).planes[0].every(v => v === 7));
  const before = jobs.length; await pack.field('rain', t, chile); assert.equal(jobs.length, before, 'kept');
  // A map turned once around the world is the same place; the field lies where the map is.
  const far = await pack.field('rain', t, { centre: [-33, 290], bounds: [285, -36, 295, -30], zoom: 6 }); assert.equal(jobs.length, before); assert.ok(far.grid.west > 200 && far.grid.west < 290, `${far.grid.west}`);
}
// A field that fails is asked for again; what is kept stays within its room.
{
  const c = pack.field('temperature', t, italy).catch(() => 'failed'); await flush(); jobs.at(-1).signal.dispatchEvent(new Event('none')); const job = jobs.at(-1); job.finish(3); assert.notEqual(await c, 'failed');
  for (let k = 0; k < 8; k++) { const f = pack.field('temperature', t + k * H, { ...italy, centre: [44, 11 + k / 10] }); await flush(); for (const j of jobs) j.finish(); await f; } assert.ok(pack.held <= 3e6 + 2e6, `${pack.held}`);
}
// The next day, two at a time; a new call replaces the last.
{
  const n = jobs.length; pack.ahead(italy, ['rain'], now); await flush(); const mine = jobs.slice(n); assert.ok(mine.length === 2 && mine.every(j => j.ahead && j.time <= now + AHEAD), `${mine.length}`); const m = jobs.length; pack.ahead(chile, ['rain'], now); await flush(); for (const j of mine) j.finish(); await flush(); assert.ok(jobs.slice(m).every(j => j.lattice.south < 0), 'the old view is not gone on with');
  const shy = livePack({ weather, make, remembered: { get: () => null, set() {} }, saveData: () => true }); await shy.open(now); const k = jobs.length; await shy.ahead(italy, ['rain'], now); assert.equal(jobs.length, k, 'nothing ahead where data are to be spared');
}
// Without an answer: the runs known before, and none when there were none.
weather.down = true; assert.equal(store.runs['icon-2i'].length, 1); { const real = Date.now; Date.now = () => now + 30 * 60e3; try { const again = livePack({ weather, make, remembered }); assert.ok((await again.open(now + 30 * 60e3)).length >= entries.length - 1); assert.equal(await livePack({ weather, make, remembered: { get: () => null, set() {} } }).open(now), null); } finally { Date.now = real; } }
// A worker that does not start: made here; one that stops later gives an error and is started again.
{
  const bucket = fakeBucket({}), old = globalThis.fetch; globalThis.fetch = bucket.fetch;
  try {
    const broken = workerFields(() => { throw new Error('no workers'); }); await assert.rejects(broken({ id: 'icon-2i', run, times: hourly(run, 3), layer: 'rain', time: run + H, lattice: { west: 8, south: 42, dLon: .1, dLat: .1, nx: 4, ny: 4 } }), e => e.status === 404);
    let made = 0; const fake = workerFields(() => { made++; const w = { postMessage({ n, job }) { if (job) setTimeout(() => job.layer === 'bad' ? w.onerror({}) : w.onmessage({ data: { n, planes: [1] } })); }, terminate() {} }; setTimeout(() => w.onmessage({ data: { ready: true } })); return w; });
    assert.deepEqual(await fake({ layer: 'x' }), [1]); await assert.rejects(fake({ layer: 'bad' }), /stopped/); assert.deepEqual(await fake({ layer: 'x' }), [1]); assert.equal(made, 2);
  } finally { globalThis.fetch = old; }
}
// Fields from files: rain over two hours is halved, snow is none where there is none.
{
  const ecmwf = { box: [-90, -180, 90, 178], ny: 91, nx: 180, runs: [run], steps: [0, 1, 3], variables: { precipitation: () => 4, temperature_2m: lat => lat } }, bucket = fakeBucket({ ecmwf_ifs: ecmwf }), fields = liveFields(omWeather({ source: byteSource({ fetch: bucket.fetch }), fetch: bucket.fetch })), lattice = { west: 8, south: 42, dLon: 2, dLat: 2, nx: 4, ny: 3 }, job = { id: 'ecmwf', run, times: [0, 1, 3].map(h => run + h * H), lattice };
  const [one] = await fields({ ...job, layer: 'rain', time: run + H }), [two] = await fields({ ...job, layer: 'rain', time: run + 3 * H }); assert.ok(one[0] > two[0] && two[0] > 0); const [warm] = await fields({ ...job, layer: 'temperature', time: run + H }); assert.ok(warm instanceof Float32Array && warm[8] > warm[0]);
}
console.log('Terra live forecasts: ok'); process.exit(0);

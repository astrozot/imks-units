// Makes the forecast fields of live-pack.js, and those of any variable (`from`: omweather.js's planes; `outline`), out of the page's way. What it has made it keeps on the device too, so that the
// map seen last is there at once the next time, without a connection as well.
import { omWeather, latticeKey } from '../js/omweather.js';
import { liveFields, isFine } from './live-fields.js';

const STORE = 'imks-forecast-fields', KEEP = 240;
const weather = omWeather(), layers = liveFields(weather), running = new Map();
const nameOf = ({ id, run, layer, time, lattice }) => `https://forecast.invalid/${id}/${run}/${layer}/${time}?${latticeKey(lattice)}`;
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
let store = null, writes = 0;
const opened = () => store ||= globalThis.caches ? caches.open(STORE).catch(() => null) : Promise.resolve(null);
async function kept(job) {
  const found = await (await opened())?.match(nameOf(job)).catch(() => null); if (!found) return null;
  try {
    const bytes = await through(await found.arrayBuffer(), new DecompressionStream('gzip')), all = isFine(job.layer) ? Float32Array.from(new Uint16Array(bytes.buffer), v => v / 16) : bytes, size = job.lattice.nx * job.lattice.ny;
    return all.length && all.length % size === 0 ? Array.from({ length: all.length / size }, (_, k) => all.slice(k * size, (k + 1) * size)) : null;
  } catch { return null; }
}
async function keep(job, planes) {
  const cache = await opened(); if (!cache) return;
  const many = isFine(job.layer), all = new (many ? Uint16Array : Uint8Array)(planes.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of planes) { all.set(many ? p.map(v => v * 16) : p, at); at += p.length; }
  await cache.put(nameOf(job), new Response(await through(all, new CompressionStream('gzip'))));
  // The oldest go: a cache lists them in the order they came.
  if (writes++ % 20 === 0) { const keys = await cache.keys(); await Promise.all(keys.slice(0, Math.max(0, keys.length - KEEP)).map(k => cache.delete(k))); }
}
onmessage = async ({ data: { n, job, stop } }) => {
  if (stop) { running.get(n)?.abort(); return; }
  const ctl = new AbortController(); running.set(n, ctl);
  try {
    const before = job.layer ? await kept(job) : null; ctl.signal.throwIfAborted();
    const planes = before ?? (job.from ? await weather.planes({ ...job, signal: ctl.signal }) : job.outline ? [await weather.outline(job.outline, job.variable)] : await layers({ ...job, signal: ctl.signal }));
    ctl.signal.throwIfAborted();
    // Written before they are handed over, which empties them here.
    const copy = before || !job.layer ? null : planes.map(p => p.slice());
    postMessage({ n, planes }, [...new Set(planes.map(p => p.buffer).filter(Boolean))]);
    if (copy) await keep(job, copy).catch(() => {});
  } catch (error) { postMessage({ n, error: String(error?.message ?? error), status: error?.status, aborted: ctl.signal.aborted }); }
  finally { running.delete(n); }
};
postMessage({ ready: true });

// The forecast pack, with files fetched before they are asked for, so that
// another time or layer shows at once. Files are kept compressed in memory
// (a day of rain is 1 to 2 MB) and, by the browser, on disk: they never
// change, so nothing is downloaded twice.
import { weatherPack, entriesFor, entryFiles, stepsAround } from '../terra/weather-pack.js';

export const AHEAD = 48 * 3600e3;
// The files that hold a layer for a view from `from` to `until`, in order:
// [path, time first needed].
export function filesFor(manifest, layer, view, from, until) {
  const out = new Map(), layers = entriesFor(manifest?.entries, layer, view).map(e => e.layers[layer]);
  layers.forEach((l, k) => l.times.forEach(s => {
    const t = s * 1000;
    if (t < from || t > until || layers.slice(0, k).some(finer => s >= finer.times[0] && s <= finer.times.at(-1))) return;
    const path = `${l.path}/${Math.floor(stepsAround(l.times, t)[1] / l.perFile)}.bin`;
    if (!out.has(path)) out.set(path, t);
  }));
  return [...out].sort((a, b) => a[1] - b[1]);
}
export function packAhead(base, { fetch: get = (...a) => fetch(...a), saveData = () => !!globalThis.navigator?.connection?.saveData } = {}) {
  const kept = new Map(); // url → promise of its bytes
  let manifest = null, round = 0;
  const pack = weatherPack(base, { fetch: async (url, options) => {
    if (kept.has(url)) try { return new Response(await kept.get(url)); } catch { /* ask again */ }
    const response = await get(url, options);
    if (response.ok && url.endsWith('latest.json')) {
      manifest = await response.clone().json();
      const current = new Set(manifest.entries.flatMap(entryFiles).map(path => base + path));
      for (const old of kept.keys()) if (!current.has(old)) kept.delete(old);
    }
    return response;
  } });
  function keep(url) {
    if (!kept.has(url)) {
      const bytes = get(url).then(r => { if (!r.ok) throw new Error(`Forecast HTTP ${r.status}`); return r.arrayBuffer(); });
      kept.set(url, bytes); bytes.catch(() => kept.delete(url));
    }
    return kept.get(url);
  }
  return {
    pack, kept,
    // The chance of rain whole (15 days: 0.6 MB), then the other layers for
    // two days, nearest first, two files at a time; a new call (the map
    // moved) replaces what the last one had still to do. With the device's
    // data saver on, nothing is fetched ahead.
    async ahead(view, layers, now = Date.now()) {
      const mine = ++round;
      if (saveData()) return;
      const queue = [...filesFor(manifest, 'chance', view, now, Infinity), ...layers.flatMap(l => filesFor(manifest, l, view, now, now + AHEAD)).sort((a, b) => a[1] - b[1])].map(([path]) => base + path);
      await Promise.all([0, 1].map(async () => { while (queue.length && mine === round) await keep(queue.shift()).catch(() => {}); }));
    },
  };
}

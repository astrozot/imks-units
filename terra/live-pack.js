// The forecasts of the apps' maps straight from Open-Meteo's open data on AWS: nothing of ours in between, no request
// limit, anywhere in the world. The same as weather-pack.js to whoever draws them, but each layer is made for the part
// of the world in view, as finely as it is seen (live-fields.js, in a worker).
//
//   const pack = livePack(); await pack.open(); const field = await pack.field('temperature', time, { centre, bounds, zoom });
import { packOf, entriesFor, rainAt } from './weather-pack.js';
import { omWeather, latticeFor, latticeKey } from '../js/omweather.js';
import { MODELS, timesOf, stepsOf, wantedRuns, finenessOf, liveFields } from './live-fields.js';

const HOUR = 3600e3, RECHECK = 20 * 60e3, RETRY = 60e3, OLD = 6 * 864e5, KEPT = 'imks-forecast-runs', FORMAT = 1;
export const AHEAD = 24 * HOUR;
// The entry of a run, as in a manifest: with the times of its layers.
export function entryOf(id, { run, times }) {
  const model = MODELS[id], steps = stepsOf(model, run, times);
  const layers = Object.fromEntries(Object.keys(model.layers).map(name => [name, { times: timesOf(model, name, run, steps).map(t => t / 1000) }]).filter(([, l]) => l.times.length));
  return { model: id, name: model.name, run: new Date(run).toISOString(), bounds: model.bounds, ...(model.members && { members: model.members }), steps, layers };
}
// A view with its longitudes within −180 to 180 at the centre (a map goes round and round), and no wider than what is near: a tilted map reaches the horizon.
export function plainView(view) {
  const [lat, lon] = view.centre, turn = -360 * Math.floor((lon + 180) / 360); let { bounds, zoom = null } = view;
  if (bounds) {
    let [w, s, e, n] = bounds;
    if (zoom !== null) { const far = 3000 * 360 / (512 * 2 ** zoom); w = Math.max(w, lon - far); e = Math.min(e, lon + far); s = Math.max(s, lat - far * .8); n = Math.min(n, lat + far * .8); }
    bounds = [w + turn, s, e + turn, n];
  }
  return { ...view, centre: [lat, lon + turn], bounds, turn };
}
// Which entries serve a view: as in a pack, but for layers only for near views.
export const liveEntries = (entries, layer, view) => {
  const seen = plainView(view), wide = seen.bounds ? seen.bounds[2] - seen.bounds[0] : 0;
  return entriesFor((entries ?? []).filter(e => e.layers[layer] && !(wide > (MODELS[e.model].most?.[layer] ?? Infinity))), layer, seen);
};
// The fields of a worker; without one (or when it does not start) made here.
export function workerFields(make = () => new Worker(new URL('./live-worker.js', import.meta.url), { type: 'module' })) {
  let worker = null, here = null, ready = false, count = 0; const waiting = new Map(), local = () => here ||= (weather => { const layers = liveFields(weather); return job => job.from ? weather.planes(job) : job.outline ? weather.outline(job.outline, job.variable).then(o => [o]) : layers(job); })(omWeather());
  const send = ({ signal, ...job }) => {
    const n = ++count;
    return new Promise((done, fail) => {
      const stop = () => { worker?.postMessage({ n, stop: true }); waiting.delete(n); fail(signal.reason); };
      if (signal?.aborted) { fail(signal.reason); return; }
      signal?.addEventListener('abort', stop, { once: true });
      waiting.set(n, { job: { signal, ...job }, done: v => { signal?.removeEventListener('abort', stop); done(v); }, fail: e => { signal?.removeEventListener('abort', stop); fail(e); } });
      worker.postMessage({ n, job });
    });
  };
  function start() {
    try { worker = make(); } catch { worker = false; return; }
    worker.onmessage = ({ data }) => {
      if (data.ready) { ready = true; return; }
      const one = waiting.get(data.n); if (!one) return; waiting.delete(data.n);
      if (data.planes) one.done(data.planes); else one.fail(Object.assign(new Error(data.error), { status: data.status }));
    };
    worker.onerror = event => {
      event.preventDefault?.(); worker.terminate?.();
      // One that worked before is started again; one that never did is not.
      worker = ready ? null : false; ready = false;
      const all = [...waiting.values()]; waiting.clear();
      for (const one of all) { if (worker === false) local()(one.job).then(one.done, one.fail); else one.fail(new Error('The forecast stopped')); }
    };
  }
  return job => { if (worker === null) start(); return worker ? send(job) : local()(job); };
}
const storage = { get: () => { try { return JSON.parse(localStorage.getItem(KEPT)); } catch { return null; } }, set: value => { try { localStorage.setItem(KEPT, JSON.stringify(value)); } catch { /* full or refused: asked again next time */ } } };

// `weather`: for the runs and for single places; `make`: makes a field (liveFields, workerFields); `room`: bytes of fields kept in memory;
// `remembered`: { get, set } of the runs known last; `saveData`: whether to fetch nothing ahead.
export function livePack({ weather = omWeather(), make = workerFields(), room = 64e6, remembered = storage, saveData = () => !!globalThis.navigator?.connection?.saveData } = {}) {
  let entries = null, checked = 0, opening = null, held = 0, round = 0;
  const known = new Map(); // id → its entries, newest run first
  const fields = new Map(); // key → { promise, size, ctl (while it is made), layer, place }
  const list = () => { const all = Object.keys(MODELS).flatMap(id => known.get(id) ?? []); return all.length ? all : null; };
  const past = (entry, now) => !Object.values(entry.layers).some(l => l.times.at(-1) * 1000 > now);
  {
    const old = remembered.get();
    if (old?.format === FORMAT) for (const [id, runs] of Object.entries(old.runs)) if (MODELS[id]) known.set(id, runs.filter(r => Date.now() - r.run < OLD).map(r => entryOf(id, r)));
    if (old?.format === FORMAT && Date.now() - old.asked < RECHECK) { entries = list(); if (entries) checked = old.asked; }
  }
  async function refresh(now) {
    let answered = 0;
    await Promise.all(Object.entries(MODELS).map(async ([id, model]) => {
      try {
        const newest = await weather.latest(model.source), runs = wantedRuns(model, newest.run), before = known.get(id) ?? [];
        const all = await Promise.all(runs.map(async run => before.find(e => Date.parse(e.run) === run) ?? (run === newest.run ? entryOf(id, newest) : weather.run(model.source, run).then(m => entryOf(id, m), () => null))));
        // Without the older run that reaches further, the one known before does.
        known.set(id, all.every(Boolean) ? all : [all[0], ...before.filter(e => !runs.includes(Date.parse(e.run))).slice(0, 1)]); answered++;
      } catch { /* the runs we have, if any */ }
      if (known.get(id)?.every(e => past(e, now))) known.delete(id);
    }));
    entries = list(); checked = answered ? now : now - RECHECK + RETRY;
    if (answered) remembered.set({ format: FORMAT, asked: now, runs: Object.fromEntries([...known].map(([id, runs]) => [id, runs.map(e => ({ run: Date.parse(e.run), times: e.steps }))])) });
    opening = null;
    return entries;
  }
  const latticeOf = (entry, layer, view) => latticeFor(MODELS[entry.model].grid, plainView(view).bounds ? plainView(view) : { bounds: [view.centre[1] - .4, view.centre[0] - .3, view.centre[1] + .4, view.centre[0] + .3], zoom: 9 }, finenessOf(layer));
  function drop(key) { const old = fields.get(key); if (old) { held -= old.size; fields.delete(key); } }
  // A field, made once. Another view of a layer stops what is still being made for the last one, which then gives null.
  function step(entry, layer, i, view, as = null, ahead = false) {
    const lattice = as ?? latticeOf(entry, layer, view), time = entry.layers[layer].times[i] * 1000, place = latticeKey(lattice), key = [entry.model, entry.run, layer, time, place].join('|');
    if (!ahead && !as) for (const [k, f] of fields) if (f.ctl && f.layer === layer && f.place !== place) { f.ctl.abort(); drop(k); }
    let field = fields.get(key);
    if (!field) {
      const ctl = new AbortController(); field = { ctl, size: 0, layer, place };
      const mine = field;
      field.promise = make({ id: entry.model, run: Date.parse(entry.run), times: entry.steps, layer, time, lattice, ahead, signal: ctl.signal }).then(planes => {
        mine.ctl = null; mine.size = planes.reduce((n, p) => n + p.byteLength, 0);
        if (fields.get(key) === mine) { held += mine.size; for (const [k, f] of fields) { if (held <= room) break; if (k !== key && !f.ctl) drop(k); } }
        return { grid: lattice, planes };
      }, error => { mine.ctl = null; if (fields.get(key) === mine) fields.delete(key); if (ctl.signal.aborted) return null; throw error; });
    } else fields.delete(key);
    fields.set(key, field); // the last used at the end
    return field.promise;
  }
  const turned = (got, view) => { const { turn } = plainView(view); if (!got || !turn) return got; const grid = { ...got.grid, west: got.grid.west - turn }; return { ...got, grid }; };
  const pack = packOf({
    open(now = Date.now()) { return now - checked < RECHECK ? Promise.resolve(entries) : opening ||= refresh(now); },
    entries: () => entries, serving: liveEntries,
    step: (entry, layer, i, view, as) => step(entry, layer, i, view, as && { ...as, west: as.west + plainView(view).turn }).then(got => turned(got, view)),
    ahead: (entry, layer, i, view) => step(entry, layer, i, view, null, true),
  });
  Object.defineProperty(pack, 'held', { get: () => held });
  return Object.assign(pack, {
    live: true,
    // The chance of rain at a place, [{ time, hours (of its step), value }] from `from` on: of each time the finest ensemble's, read by place.
    async chances([lat, lon], from) {
      const view = { centre: [lat, lon], bounds: null }, out = []; let after = from;
      const able = liveEntries(entries, 'chance', view), series = await Promise.all(able.map(e => weather.series({ model: MODELS[e.model].source, variable: 'precipitation_probability', place: [lat, lon], from, until: e.layers.chance.times.at(-1) * 1000, around: MODELS[e.model].around ? Math.round(MODELS[e.model].around / 2) : 0 }).catch(error => { console.warn('Chance of rain', error); return []; })));
      series.forEach((list, k) => { const step = (list[1]?.time - list[0]?.time) / HOUR || 1; for (const p of list) if (p.time > after) out.push({ time: p.time, hours: step, value: Math.min(100, Math.max(0, p.value)) }); after = Math.max(after, list.at(-1)?.time ?? 0); });
      return out;
    },
    // Has the next day of some layers ready, nearest first, two at a time; a new call (the map moved) replaces what the last one had still to do.
    async ahead(view, layers, now = Date.now()) {
      const mine = ++round; if (saveData() || !entries) return;
      const all = [...new Set([...layers, ...(layers.includes('rain') ? ['chance'] : [])])].flatMap(layer => { const times = pack.times(layer, view, now - HOUR).filter(t => t <= now + AHEAD); return (/24$|^pollen/.test(layer) ? times.slice(0, 3) : times).map(t => [layer, t]); }).sort((a, b) => a[1] - b[1]);
      await Promise.all([0, 1].map(async () => {
        while (all.length && mine === round) { const [layer, t] = all.shift(), entry = liveEntries(entries, layer, view).find(e => { const { times } = e.layers[layer]; return t >= times[0] * 1000 && t <= times.at(-1) * 1000; }); if (entry) await step(entry, layer, entry.layers[layer].times.indexOf(t / 1000), view, null, true).catch(() => {}); }
      }));
    },
  });
}

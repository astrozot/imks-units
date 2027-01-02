// What was seen last of any model's maps (more-maps.js), for when there is no connection: the fields in the browser's store, what the
// models have and where they are among its small things.
const STORE = 'imks-more-fields', MOST = 16, MODELS = 8, at = key => `https://aer.invalid/field?${encodeURIComponent(key)}`;
const memory = key => ({ get: () => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } }, set: value => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full or refused */ } } });
// The newest of `most` things by name; the one put last stays longest.
const put = (store, name, value, most) => { const all = store.get(); delete all[name]; store.set(Object.fromEntries([...Object.entries(all).slice(1 - most), [name, value]])); };

// A maker of fields (workerFields in ../terra/live-pack.js) that looks first among those kept.
export function keptFields(make) {
  const outlines = memory('aer:outlines'), known = outlines.get();
  const open = () => globalThis.caches ? caches.open(STORE).catch(() => null) : Promise.resolve(null);
  async function keep(key, planes) {
    const store = await open(); if (!store) return;
    await store.delete(at(key)); await store.put(at(key), new Response(new Blob(planes), { headers: { 'X-Planes': String(planes.length) } }));
    const all = await store.keys(); for (const old of all.slice(0, Math.max(0, all.length - MOST))) await store.delete(old);
  }
  return async job => {
    if (job.outline) { if (known[job.outline]) return [known[job.outline]]; const [o] = await make(job); known[job.outline] = o; put(outlines, job.outline, o, 30); return [o]; }
    const { signal, ...what } = job, key = JSON.stringify(what), hit = await (await open())?.match(at(key)).catch(() => null); signal?.throwIfAborted();
    if (hit) { const all = new Float32Array(await hit.arrayBuffer()), n = +hit.headers.get('X-Planes'), long = all.length / n; return Array.from({ length: n }, (_, k) => all.slice(k * long, (k + 1) * long)); }
    const planes = await make(job); keep(key, planes).catch(() => {});
    return planes;
  };
}
// omWeather that remembers what the models it was asked for had last, and the list of them.
export function keptWeather(weather) {
  const runs = memory('aer:more-runs'), last = new Map(), list = memory('aer:more-models');
  return { ...weather,
    async latest(model) {
      try {
        const meta = await weather.latest(model);
        if (last.get(model) !== meta.run) { last.set(model, meta.run); const { run, times, variables } = meta; put(runs, model, { run, times, variables }, MODELS); }
        return meta;
      } catch (error) { const old = runs.get()[model]; if (old) return old; throw error; }
    },
    async models() { try { const all = await weather.models(); list.set({ all }); return all; } catch (error) { const { all } = list.get(); if (all) return all; throw error; } },
  };
}

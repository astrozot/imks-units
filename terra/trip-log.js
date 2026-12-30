// Where the recorded trips are kept. The trip being recorded, and whatever is not yet
// safely elsewhere, is in the browser's small storage (localStorage `terra:log`): each
// point is written at once, before iOS can suspend the app, but there is room for about
// 5 MB in all. Finished trips go to the large one (IndexedDB `terra-log`), and leave the
// small one only when read back equal. Trips are deleted there only when told to
// (`terra:log-gone` until done), never because the list in memory lacks them.
// tripLog() takes both storages, so it is tested in Node.
import { validLog } from './position-log.js';

const LOG = 'log', GONE = 'log-gone';
// The entries by trip id, in their order.
export function byTrip(log) {
  const out = new Map();
  for (const e of log) { const list = out.get(e[4]); if (list) list.push(e); else out.set(e[4], [e]); }
  return out;
}
const flat = lists => [...lists].flat().sort((a, b) => a[0] - b[0]);
// (Entries are never changed in place: mostly the same ones are the same objects.)
const same = (a, b) => !!a && a.length === b.length && a.every((e, i) => e === b[i] || e.every((v, k) => v === b[i][k]));

// small: { get(key) → text or null, set(key, text), remove(key) }, throwing when it cannot.
// large: { load() → [{ id, fixes }], read(ids) → the same, write(records, ids to delete) }.
// active(): the ids of the trips being recorded. changed(): `unsaved` did.
export function tripLog({ small, large, active = () => [], changed = () => {} }) {
  // stored: what the large storage holds, by id (null: not read yet); latest: the whole log, as last given;
  // written: the text in the small one, as last seen.
  let stored = null, latest = [], written = null, gone = new Set(), unsaved = false, running = null, again = false, found = false, garbled = false;
  const mark = value => { if (unsaved !== value) { unsaved = value; changed(); } };
  function readSmall() {
    try {
      written = small.get(LOG); if (written !== null) found = true;
      const list = written === null ? [] : JSON.parse(written);
      garbled = !Array.isArray(list);
      return validLog(list);
    } catch { garbled = true; return []; }
  }
  function readGone() { try { const ids = JSON.parse(small.get(GONE) ?? '[]'); gone = new Set(Array.isArray(ids) ? ids : []); } catch { gone = new Set(); } }
  // Writes to the small storage what is not in the large one. False: something is in memory only.
  function put() {
    const now = new Set(active()), left = [...byTrip(latest)].filter(([id, list]) => now.has(id) || !same(stored?.get(id), list)).map(([, list]) => list), text = JSON.stringify(flat(left));
    try {
      if (small.get(LOG) !== text) { try { small.set(LOG, text); } catch (error) { if (left.length) throw error; small.remove(LOG); } }
      written = text;
      if (gone.size) small.set(GONE, JSON.stringify([...gone])); else small.remove(GONE);
      return true;
    } catch { return !left.length && !gone.size; }
  }
  // Moves the finished trips to the large storage, one pass at a time.
  function flush() {
    if (!stored) return Promise.resolve(false);
    again = true;
    return running ||= (async () => {
      // (Not before `running` is set: a pass with nothing to do would end first.)
      await null;
      try {
        while (again) {
          again = false;
          const now = new Set(active()), all = byTrip(latest), moved = [...all].filter(([id, list]) => !now.has(id) && !same(stored.get(id), list)), dropped = [...gone].filter(id => !all.has(id));
          if (!moved.length && !dropped.length) continue;
          await large.write(moved.map(([id, fixes]) => ({ id, fixes })), dropped);
          const back = new Map((await large.read(moved.map(([id]) => id))).filter(Boolean).map(r => [r.id, r.fixes]));
          for (const [id, list] of moved) if (JSON.stringify(back.get(id)) !== JSON.stringify(list)) throw new Error('Trip not stored');
          for (const [id, list] of moved) stored.set(id, list);
          for (const id of dropped) { stored.delete(id); gone.delete(id); }
          mark(!put());
        }
        return true;
      } catch (error) { console.warn('Trips not moved', error); return false; }
      finally { running = null; }
    })();
  }
  return {
    // At once: what is in the small storage (the trip being recorded is always there).
    open() { readGone(); return latest = readSmall(); },
    // The whole log changed; `removed`: the ids of trips taken out of it for good.
    save(log, removed = []) {
      latest = log;
      for (const id of removed) gone.add(id);
      if (gone.size) { const all = byTrip(log); for (const id of [...gone]) if (all.has(id)) gone.delete(id); }
      const kept = put(), now = new Set(active());
      // (A finished trip may still go straight to the large storage: told only if it does not.)
      if (kept || log.some(e => now.has(e[4]))) mark(!kept);
      const done = flush();
      if (!kept) done.then(() => { if (!put()) mark(true); });
      return done;
    },
    // The large storage read: the whole log, with `current()` (the log in memory, which may have
    // grown meanwhile) in place of its own trips. Throws if it cannot be read.
    async load(current) {
      const records = await large.load(), list = validLog(records.flatMap(r => r.fixes)), kept = byTrip(list);
      if (records.length) found = true;
      stored = kept;
      const log = current(), mine = byTrip(log), out = [];
      for (const [id, fixes] of kept) if (!gone.has(id) && !mine.has(id)) out.push(fixes);
      // (A trip in both: the small storage's is the later. It can lack only what came before it.)
      for (const [id, fixes] of mine) { const start = fixes[0][0], before = (kept.get(id) ?? []).filter(e => e[0] < start); out.push(before.length ? [...before, ...fixes] : fixes); }
      latest = flat(out);
      if (put()) mark(false);
      flush().then(() => mark(!put()));
      return latest;
    },
    // Did another tab write since? Then what it left.
    outside() {
      if (unsaved || running) return null;
      try { if (small.get(LOG) === written) return null; } catch { return null; }
      readGone(); return readSmall();
    },
    // Resolves when nothing more can be moved now.
    flush,
    get loaded() { return !!stored; },
    // Everything there is was read: what belongs to no trip may go.
    get complete() { return !!stored && !garbled && found; },
    get unsaved() { return unsaved; },
  };
}

// --- The browser's storages -------------------------------------------------------
export const smallStorage = {
  get: key => localStorage.getItem(`terra:${key}`),
  set: (key, text) => localStorage.setItem(`terra:${key}`, text),
  remove: key => localStorage.removeItem(`terra:${key}`),
};
let connection;
function database() {
  return connection ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('terra-log', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('trips', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { connection = null; reject(request.error); };
  });
}
async function once(mode, work) {
  const db = await database();
  return new Promise((resolve, reject) => {
    // (Strict: complete only when on the disk, as the other copy is then given up.)
    const tx = db.transaction('trips', mode, { durability: 'strict' }), result = work(tx.objectStore('trips'));
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('Storage full or disabled'));
  });
}
// iOS may drop the connection while the app rests: then once more, with a new one.
async function run(mode, work) {
  try { return await once(mode, work); } catch (error) {
    if (error?.name === 'QuotaExceededError') throw error;
    const old = connection; connection = null;
    await old?.then(db => db.close()).catch(() => {});
    return once(mode, work);
  }
}
export const largeStorage = {
  load: async () => (await run('readonly', store => store.getAll())).result,
  read: async ids => (await run('readonly', store => ids.map(id => store.get(id)))).map(request => request.result),
  write: (records, ids) => run('readwrite', store => { for (const r of records) store.put(r); for (const id of ids) store.delete(id); }),
};

// The Moon's limb at 1/32° (LOLA), for the contacts of lunarcontacts.js:
// small tiles (tools/lunar-limb-tiles.mjs, data/lunar-limb) fetched only
// for the parts of the outline an event needs, and kept on the device. The
// contacts never wait for them: limbContacts gives those of the detailed
// Moon (1/16°), when stored, first, and the finer ones when the tiles
// come. Offline, or with a tile missing, late or damaged, the first stand.
import { LIMB_TILES } from './lunarlimbindex.js';
import { deltaTShift, setDeltaTShift } from './deltatshift.js';
import { solarLimbContacts, occultationLimbContacts, tableEphemeris } from './lunarcontacts.js';

export const TILE_ROWS = 24, TILE_SIZE = 240, TILE_STEP_M = 5;
export const LIMB_CACHE = 'imks-data-lunar-limb-v1';
const SIDE = TILE_SIZE + 2, WIDTH = 2 * TILE_ROWS * TILE_SIZE;
const BASE = new URL('../data/lunar-limb/', import.meta.url).href;
// Longitudes are coarser towards the poles, where the meridians converge:
// a sample is never wider than one of latitude.
export const tileFactor = (row) => [6, 3, 2, 2][Math.min(row, TILE_ROWS - 1 - row)] ?? 1;

// Decoded tiles, the most recently used last.
const KEPT = 160, kept = new Map();
export function forgetLimbTiles() { kept.clear(); }

async function checked(id, bytes) {
  const [size, hash] = LIMB_TILES[id];
  if (bytes.byteLength !== size) throw new Error('Lunar limb tile: wrong length');
  // Without WebCrypto (plain http, where nothing is cached either) zlib's
  // checksum still finds damage.
  if (globalThis.crypto?.subtle) {
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (!digest.startsWith(hash)) throw new Error('Lunar limb tile: wrong checksum');
  }
  return bytes;
}
async function decodeTile(bytes) {
  const raw = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const n = SIDE * SIDE, q = new Int16Array(n);
  if (raw.length !== 2 * n) throw new Error('Lunar limb tile: wrong size');
  for (let y = 0, i = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++, i++) {
    const z = raw[i] + 256 * raw[n + i], d = z & 1 ? -(z + 1) / 2 : z / 2;
    q[i] = d + (x ? q[i - 1] : 0) + (y ? q[i - SIDE] : 0) - (x && y ? q[i - SIDE - 1] : 0);
  }
  return q;
}

// One tile's verified bytes from the cache or the network. Storage that
// fails (private browsing, no space left) only means a new download next
// time.
export async function readLimbTile(id, { signal, timeout = 10000 } = {}) {
  const url = `${BASE}${id}-${LIMB_TILES[id][1].slice(0, 12)}.bin`;
  let cache = null;
  try { cache = await globalThis.caches?.open(LIMB_CACHE); } catch { /* no storage */ }
  try {
    const saved = await cache?.match(url);
    if (saved) return await checked(id, await saved.arrayBuffer());
  } catch { await cache?.delete(url).catch(() => {}); }
  signal?.throwIfAborted();
  const control = new AbortController(), stop = () => control.abort(signal.reason);
  const timer = setTimeout(() => control.abort(new Error('Lunar limb tile: timeout')), timeout);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const response = await fetch(url, { cache: 'no-store', signal: control.signal });
    if (!response.ok) throw new Error(`Lunar limb tile: HTTP ${response.status}`);
    const bytes = await checked(id, await response.arrayBuffer());
    // not awaited: a slow disk must not delay the contacts
    Promise.resolve(cache?.put(url, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }))).catch(() => {});
    return bytes;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

// Load tiles, six at a time; the first failure stops the others (the
// contacts need them all).
async function loadTiles(ids, options) {
  const queue = [...ids], control = new AbortController(), stop = () => control.abort(options.signal.reason);
  options.signal?.addEventListener('abort', stop, { once: true });
  try {
    await Promise.all(Array.from({ length: Math.min(6, queue.length) }, async () => {
      while (queue.length) {
        const id = queue.shift();
        try { kept.set(id, await decodeTile(await (options.read ?? readLimbTile)(id, { ...options, signal: control.signal }))); } catch (error) { control.abort(error); throw error; }
      }
    }));
  } finally { options.signal?.removeEventListener('abort', stop); }
}

// The elevation field of lunarlimb.js made of tiles: those not there yet
// are listed in missing and read as the mean sphere meanwhile. The far
// side and the middle of the near side have none: never on the outline.
function tileField(missing) {
  let highest = -Infinity;
  for (const [, , top] of Object.values(LIMB_TILES)) highest = Math.max(highest, top * TILE_STEP_M / 1000);
  const factors = Array.from({ length: TILE_ROWS }, (_, r) => tileFactor(r)), rows = factors.map((m) => Array.from({ length: 2 * TILE_ROWS / m }));
  return {
    width: WIDTH, height: WIDTH / 2, highest, lowest: -10,
    elevation(u, v) {
      const y = Math.min(TILE_ROWS - 1e-9, Math.max(0, v * TILE_ROWS)), r = Math.floor(y), cols = rows[r].length, x = ((u % 1 + 1) % 1) * cols, c = Math.min(cols - 1, Math.floor(x));
      let q = rows[r][c];
      if (q === undefined) {
        const id = `${r}-${c}`;
        q = kept.get(id) ?? null;
        if (q) { kept.delete(id); kept.set(id, q); } else if (LIMB_TILES[id]) missing.add(id);
        rows[r][c] = q;
      }
      if (!q) return 0;
      const px = (x - c) * TILE_SIZE + 0.5, py = (y - r) * TILE_SIZE + 0.5, ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy, i = iy * SIDE + ix;
      return ((q[i] * (1 - fx) + q[i + 1] * fx) * (1 - fy) + (q[i + SIDE] * (1 - fx) + q[i + SIDE + 1] * fx) * fy) * TILE_STEP_M / 1000;
    },
  };
}

const contacts = ({ event, target, place, table = null, sunRadius = null }, field) => {
  const ephemeris = table && tableEphemeris(table);
  return target ? occultationLimbContacts(event, target, place, { field, ephemeris }) : solarLimbContacts(event, place, { field, ephemeris, sunRadius });
};

// The contacts with the finer limb: run on the tiles at hand to learn which
// are needed, fetch those, and again until none is missing.
export async function fineContacts(job, options = {}) {
  const { signal } = options;
  for (let round = 0; round < 8; round++) {
    const missing = new Set(), result = contacts(job, tileField(missing));
    signal?.throwIfAborted();
    if (!missing.size) {
      for (const id of [...kept.keys()].slice(0, Math.max(0, kept.size - KEPT))) kept.delete(id);
      return result;
    }
    await loadTiles(missing, options);
    signal?.throwIfAborted();
  }
  throw new Error('Lunar limb: tiles still missing');
}

// The best contacts available, as they come: report({ limb, result }) with
// limb 'detailed' (job.field, the stored detailed Moon) and then 'fine', or
// { limb: 'unavailable' } when the tiles cannot be had now.
export async function limbContacts(job, report, options = {}) {
  setDeltaTShift(job.deltaTShift ?? 0); // a worker starts without the page's
  if (job.field) {
    let result = null;
    try { result = contacts(job, job.field); } catch { /* the smooth limb stays */ }
    if (result) report({ limb: 'detailed', result });
  }
  try { report({ limb: 'fine', result: await fineContacts(job, options) }); }
  catch { if (!options.signal?.aborted) report({ limb: 'unavailable' }); }
}

// limbContacts in a worker, so that the page never stalls (a second or two
// on a phone); the page reads the tiles for it, as some browsers do not
// share Cache Storage with a new worker. Without workers, here.
export function requestLimbContacts(job, report, { signal, timeout = 10000 } = {}) {
  job = { ...job, deltaTShift: deltaTShift() };
  return new Promise((resolve) => {
    let worker = null, closed = false;
    const reading = new AbortController();
    const end = () => { if (closed) return; closed = true; reading.abort(); worker?.terminate(); signal?.removeEventListener('abort', end); resolve(); };
    if (signal?.aborted) return resolve();
    signal?.addEventListener('abort', end, { once: true });
    const tell = (x) => { if (!closed) report(x); };
    const here = () => { worker?.terminate(); worker = null; limbContacts(job, tell, { signal: reading.signal, timeout }).then(end, end); };
    try {
      // Within its app's folder, for the service worker's offline scope.
      const coelum = new URL('../coelum/', import.meta.url);
      worker = new Worker(location.pathname.startsWith(coelum.pathname) ? new URL('lunarlimbworker.js', coelum) : new URL('./lunarlimbworker.js', import.meta.url), { type: 'module' });
      worker.onerror = (ev) => { ev.preventDefault?.(); if (!closed) here(); };
      worker.onmessage = ({ data }) => {
        if (closed) return;
        if (data.report) tell(data.report);
        else if (data.done) end();
        else if (data.read) readLimbTile(data.read, { signal: reading.signal, timeout }).then(
          (bytes) => { if (!closed) worker?.postMessage({ tile: data.read, bytes }, [bytes]); },
          (error) => { if (!closed) worker?.postMessage({ tile: data.read, error: String(error?.message || error) }); });
      };
      worker.postMessage({ job });
    } catch { here(); }
  });
}

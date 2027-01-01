// Rain radar tiles, made off the main thread (module worker of radar.js):
// DPC's tiles over Italy and OPERA's European composite are fetched, merged
// (the stronger echo wins, as in OPERA's own maximum composite), coloured
// and returned as bitmaps for MapLibre; forecast tiles carry the latest
// composite along the measured motion. See radar-core.js for the sources.
import * as R from './radar-core.js';

const LIST_EVERY = 2 * 60e3, RETRY_MS = 400, INCOMPLETE_MS = 30e3;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// The bytes of a file, or of its range. At most LANES at a time from a server,
// which leaves a browser's six connections room for seconds: in WebKit
// (Safari, iPhone) some of the first requests of a session hang, with no
// answer at all, while the same request made again is answered at once. So one
// without an answer after SECOND_MS gets a second beside it, and the first to
// arrive counts; one that fails, comes back short or gives no byte for
// STALL_MS is made again too. Ranges do not go through the browser's cache: of
// a block that overlaps a range it holds (the header's) Chromium may give only
// that part. What is read is kept here anyway.
const LANES = 4, SECOND_MS = 1000, STALL_MS = 6000, TRIES = 3;
const servers = new Map();
async function get(url, start, end) {
  const { host } = new URL(url);
  if (!servers.has(host)) servers.set(host, { running: 0, queue: [] });
  const server = servers.get(host);
  if (server.running >= LANES) await new Promise(resolve => server.queue.push(resolve)); else server.running++;
  try { return await readSurely(url, start, end); } finally { if (server.queue.length) server.queue.shift()(); else server.running--; }
}
function readSurely(url, start, end) {
  return new Promise((resolve, reject) => {
    const stops = [];
    let live = 0, over = false;
    const finish = (settle, value) => { over = true; settle(value); for (const stop of stops) stop.abort(); };
    const attempt = () => {
      if (over || stops.length >= TRIES) return;
      const stop = new AbortController(), second = setTimeout(attempt, SECOND_MS * (stops.length + 1));
      stops.push(stop); live++;
      read(url, start, end, stop, () => clearTimeout(second)).then(bytes => { if (!over) finish(resolve, bytes); }, error => {
        clearTimeout(second); live--;
        if (over) return;
        if (error.status && error.status < 500 && error.status !== 429 || !live && stops.length >= TRIES) finish(reject, error);
        else setTimeout(attempt, RETRY_MS);
      });
    };
    attempt();
  });
}
async function read(url, start, end, stop, answered) {
  let timer = 0;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('Stalled')), STALL_MS); };
  alive();
  try {
    const r = await fetch(url, { signal: stop.signal, ...(end ? { headers: { Range: `bytes=${start}-${end}` }, cache: 'no-store' } : {}) });
    answered();
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    const reader = r.body.getReader(), parts = [];
    let size = 0;
    for (;;) { alive(); const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; }
    // (A server that ignores Range sends the whole file.)
    if (size < (r.status === 206 ? Math.min(end - start + 1, Number(r.headers.get('Content-Length')) || Infinity) : 1)) throw new Error('Short answer');
    const out = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out.buffer;
  } finally { clearTimeout(timer); }
}

// Small LRU caches of promises (a failed promise is dropped, so it is retried;
// `make` is given a function that drops its value later, for incomplete ones).
function cache(limit) {
  const map = new Map();
  return (key, make) => {
    let value = map.get(key);
    if (value) { map.delete(key); map.set(key, value); return value; }
    value = make(() => setTimeout(() => map.get(key) === value && map.delete(key), INCOMPLETE_MS));
    map.set(key, value);
    value.catch(() => map.get(key) === value && map.delete(key));
    if (map.size > limit) map.delete(map.keys().next().value);
    return value;
  };
}
const headers = cache(48), blocks = cache(96), lookups = cache(24), dpcTiles = cache(240), composites = cache(800), motions = cache(2);

// --- Time line ------------------------------------------------------------------
// `known`: every observed frame listed so far, by its time. The latest time
// moves by 5 minutes and the frames are 10 apart, so a new list may share no
// time with the one the page still shows and asks tiles of.
let frames = [], listed = 0, listing = null, status = {};
const known = new Map(), KNOWN_MS = 4 * 36e5;
const text = bytes => new TextDecoder().decode(bytes);
async function dpcLatest() {
  const json = JSON.parse(text(await get(`${R.DPC.api}/findLastProductByType?type=${R.DPC.product}`)));
  return json?.lastProducts?.[0]?.time || null;
}
async function operaRecent(now) {
  const after = now - (R.PAST * R.STEP + 2 * R.MATCH + R.FLOW_GAP), days = [...new Set([after, now].map(t => Math.floor(t / 864e5)))];
  const lists = await Promise.all(days.map(day => get(R.operaListUrl(day * 864e5, after)).then(text)));
  return lists.flatMap(R.operaTimes);
}
function refresh(force) {
  if (!force && listing && Date.now() - listed < LIST_EVERY) return listing;
  listed = Date.now();
  return listing = (async () => {
    const [dpc, opera] = await Promise.allSettled([dpcLatest(), operaRecent(Date.now())]);
    status = { dpc: dpc.status === 'fulfilled' && !!dpc.value, opera: opera.status === 'fulfilled' && opera.value.length > 0 };
    const next = R.timeline(dpc.value || null, opera.value || []);
    if (next.length || !frames.length) frames = next;
    for (const f of next) if (!f.lead) known.set(f.time, f);
    for (const time of known.keys()) if (time < Date.now() - KNOWN_MS) known.delete(time);
    if (!next.length) listed = 0;
    return { frames, status };
  })();
}
const frameAt = time => known.get(time);

// --- OPERA (cloud-optimised GeoTIFF by ranges) -----------------------------------
function operaHeader(time) {
  return headers(time, async () => {
    const url = R.operaFileUrl(time);
    let bytes = 32768;
    for (;;) {
      const buffer = await get(url, 0, bytes - 1);
      try { return R.parseTiff(buffer); } catch (error) {
        // A server that ignores Range sends the whole file: then it is all there.
        if (!(error instanceof R.NeedBytes) || buffer.byteLength < bytes) throw error;
        bytes = error.bytes + 4096;
      }
    }
  });
}
async function inflate(buffer) {
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Response(stream).arrayBuffer();
}
function operaBlock(time, level, index) {
  return blocks(`${time}/${level}/${index}`, async () => {
    const ifd = (await operaHeader(time))[level], start = ifd.offsets[index], count = ifd.counts[index];
    if (!count) return null;
    let data = await get(R.operaFileUrl(time), start, start + count - 1);
    if (data.byteLength > count) data = data.slice(start, start + count);
    if (data.byteLength < count) throw new Error('Short block');
    if (ifd.compression !== 1) data = await inflate(data);
    return R.operaCodes(new Float32Array(data), ifd.samples);
  });
}
async function operaTile(time, z, x, y) {
  const ifds = await operaHeader(time), lat = R.tileLat((y + .5) * R.TILE, z), level = R.operaLevel(z, lat, ifds.length), ifd = ifds[level];
  const look = await lookups(`${z}/${x}/${y}/${level}`, async () => R.operaLookup(z, x, y, level));
  // The blocks under the tile.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < look.length; i += 2) { x0 = Math.min(x0, look[i]); x1 = Math.max(x1, look[i]); y0 = Math.min(y0, look[i + 1]); y1 = Math.max(y1, look[i + 1]); }
  const bx0 = Math.max(0, Math.floor(x0 / ifd.tileWidth)), bx1 = Math.min(ifd.across - 1, Math.floor(x1 / ifd.tileWidth));
  const down = Math.ceil(ifd.height / ifd.tileHeight), by0 = Math.max(0, Math.floor(y0 / ifd.tileHeight)), by1 = Math.min(down - 1, Math.floor(y1 / ifd.tileHeight));
  if (bx0 > bx1 || by0 > by1) return null;
  const loaded = new Map();
  await Promise.all([...Array((bx1 - bx0 + 1) * (by1 - by0 + 1)).keys()].map(async k => {
    const index = (by0 + Math.floor(k / (bx1 - bx0 + 1))) * ifd.across + bx0 + k % (bx1 - bx0 + 1);
    loaded.set(index, await operaBlock(time, level, index));
  }));
  const out = new Uint8Array(R.TILE * R.TILE);
  for (let p = 0; p < out.length; p++) {
    const col = Math.floor(look[p * 2]), row = Math.floor(look[p * 2 + 1]);
    if (col < 0 || row < 0 || col >= ifd.width || row >= ifd.height) continue;
    const block = loaded.get(Math.floor(row / ifd.tileHeight) * ifd.across + Math.floor(col / ifd.tileWidth));
    if (block) out[p] = block[(row % ifd.tileHeight) * ifd.tileWidth + col % ifd.tileWidth];
  }
  return out;
}

// --- DPC (value-coded WebP tiles, z5–z7) -----------------------------------------
let canvas = null;
function dpcTile(time, z, x, y) {
  return dpcTiles(`${time}/${z}/${x}/${y}`, async () => {
    let bytes;
    try { bytes = await get(R.dpcTileUrl(time, z, x, y)); } catch (error) { if (error.status === 403 || error.status === 404) return null; throw error; }
    const bitmap = await createImageBitmap(new Blob([bytes]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    canvas ||= new OffscreenCanvas(R.TILE, R.TILE);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, R.TILE, R.TILE);
    ctx.drawImage(bitmap, 0, 0, R.TILE, R.TILE);
    bitmap.close();
    return R.dpcCodes(ctx.getImageData(0, 0, R.TILE, R.TILE).data);
  });
}
// Any tile up to z7: its own DPC tile, or sampled from the z5 tiles under it.
async function dpcArea(time, z, x, y) {
  if (z >= R.DPC.minZoom) return R.dpcHasTile(z, x, y) ? dpcTile(time, z, x, y) : null;
  const f = 2 ** (R.DPC.minZoom - z), children = [];
  for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) if (R.dpcHasTile(R.DPC.minZoom, x * f + i, y * f + j)) children.push([i, j]);
  if (!children.length) return null;
  const tiles = new Map(await Promise.all(children.map(async ([i, j]) => [j * f + i, await dpcTile(time, R.DPC.minZoom, x * f + i, y * f + j)])));
  const out = new Uint8Array(R.TILE * R.TILE);
  for (let py = 0; py < R.TILE; py++) for (let px = 0; px < R.TILE; px++) {
    const gx = (px + .5) * f, gy = (py + .5) * f, child = tiles.get(Math.floor(gy / R.TILE) * f + Math.floor(gx / R.TILE));
    if (child) out[py * R.TILE + px] = child[Math.floor(gy % R.TILE) * R.TILE + Math.floor(gx % R.TILE)];
  }
  return out;
}

// --- Composites --------------------------------------------------------------------
const wrap = (x, z) => ((x % 2 ** z) + 2 ** z) % 2 ** z;
const NOTHING = { codes: null, whole: true };
// A tile's `codes` (null without any rain), and whether it is `whole`: with a
// source that failed it is shown, but made again half a minute later.
function composite(frame, z, x, y) {
  x = wrap(x, z);
  if (y < 0 || y >= 2 ** z) return Promise.resolve(NOTHING);
  return composites(`${frame.dpc}|${frame.opera}/${z}/${x}/${y}`, async dropLater => {
    let whole = true;
    const failed = () => { whole = false; return null; };
    const [dpc, opera] = await Promise.all([frame.dpc ? dpcArea(frame.dpc, z, x, y).catch(failed) : null, frame.opera ? operaTile(frame.opera, z, x, y).catch(failed) : null]);
    if (!whole) dropLater();
    let codes = dpc || opera;
    if (dpc && opera) {
      // Codes grow with reflectivity (no radar lowest): the maximum keeps any radar's echo.
      codes = new Uint8Array(dpc.length);
      for (let i = 0; i < codes.length; i++) codes[i] = Math.max(dpc[i], opera[i]);
    }
    return { codes: codes?.some(c => c > R.DRY) ? codes : null, whole };
  });
}

// --- Motion and forecast ---------------------------------------------------------
// Measured once per latest composite over Europe, on z4 tiles (≈6 km pixels).
const MZ = 4, MX = [6, 10], MY = [3, 6];
const MW = (MX[1] - MX[0] + 1) * R.TILE, MH = (MY[1] - MY[0] + 1) * R.TILE;
function motion(base) {
  return motions(base, async dropLater => {
    const before = frameAt(base - R.FLOW_GAP), after = frameAt(base);
    if (!before || !after) { dropLater(); return null; }
    let whole = true;
    const field = async frame => {
      const out = new Float32Array(MW * MH);
      await Promise.all([...Array((MX[1] - MX[0] + 1) * (MY[1] - MY[0] + 1)).keys()].map(async k => {
        const tx = k % (MX[1] - MX[0] + 1), ty = Math.floor(k / (MX[1] - MX[0] + 1)), { codes, whole: all } = await composite(frame, MZ, MX[0] + tx, MY[0] + ty);
        whole &&= all;
        if (!codes) return;
        const values = R.trackingField(codes);
        for (let row = 0; row < R.TILE; row++) out.set(values.subarray(row * R.TILE, (row + 1) * R.TILE), (ty * R.TILE + row) * MW + tx * R.TILE);
      }));
      return out;
    };
    const [a, b] = await Promise.all([field(before), field(after)]);
    if (!whole) dropLater();
    const { u, v } = R.measureMotion(a, b, MW, MH);
    const minutes = R.FLOW_GAP / 60e3;
    for (let k = 0; k < u.length; k++) { u[k] /= minutes; v[k] /= minutes; }
    return { u, v };
  });
}
// Velocity (pixels a minute) at global pixel (gx, gy) of zoom z.
function velocity(field, z) {
  const scale = 2 ** (z - MZ);
  return (gx, gy) => {
    const mx = gx / scale - MX[0] * R.TILE, my = gy / scale - MY[0] * R.TILE;
    return [R.bilinear(field.u, MW, MH, mx, my, 0) * scale, R.bilinear(field.v, MW, MH, mx, my, 0) * scale];
  };
}
async function forecast(base, lead, z, x, y) {
  const frame = frameAt(base);
  if (!frame) return null;
  const field = await motion(base);
  if (!field) return null;
  // Only the tiles the rain comes from.
  const lattice = R.traceLattice(x * R.TILE, y * R.TILE, lead, velocity(field, z)), [x0, x1, y0, y1] = R.latticeTiles(lattice), side = x1 - x0 + 1;
  const from = (await Promise.all([...Array(side * (y1 - y0 + 1)).keys()].map(k => composite(frame, z, x + x0 + k % side, y + y0 + Math.floor(k / side))))).map(c => c.codes);
  if (!from.some(Boolean)) return null;
  return R.carry(lattice, (column, row) => from[(row - y0) * side + column - x0]);
}

// --- Tiles ---------------------------------------------------------------------------
// A bitmap goes to the map as it is: a PNG would be packed here only to be
// unpacked there.
const picture = codes => createImageBitmap(new ImageData(codes ? R.colorize(codes) : new Uint8ClampedArray(R.TILE * R.TILE * 4), R.TILE, R.TILE));
// The messages already waiting go first, so that a tile no longer wanted is
// known as such before any work on it.
const turns = [], channel = new MessageChannel();
channel.port1.onmessage = () => turns.shift()();
const turn = () => new Promise(resolve => { turns.push(resolve); channel.port2.postMessage(0); });
const open = new Set(); // the tiles asked for and not yet answered
// The tiles of the frame on the map, for the frames to come (warm).
let view = { frame: '', tiles: new Map() };
// radar://o/<time>/z/x/y (observed) or radar://f/<base>/<lead minutes>/z/x/y.
async function tile(url, id) {
  const parts = url.replace(/^radar:\/\//, '').split('/'), [z, x, y] = parts.slice(-3).map(Number), frame = parts.slice(0, -3).join('/');
  if (frame !== view.frame) view = { frame, tiles: new Map() };
  view.tiles.set(`${z}/${x}/${y}`, [z, x, y]);
  open.add(id);
  try {
    await turn();
    if (!open.has(id)) throw new Error('No longer wanted');
    if (!known.size) await refresh();
    const [time, lead] = parts.slice(1).map(Number), seen = frameAt(time);
    const codes = parts[0] === 'f' ? await forecast(time, lead, z, x, y) : seen ? (await composite(seen, z, x, y)).codes : null;
    if (!open.has(id)) throw new Error('No longer wanted');
    return await picture(codes);
  } finally { open.delete(id); }
}
// Ready before they are asked for: the motion of the forecasts from `base`,
// and the view's tiles of the frames at `times`, one frame after the other. A
// later call takes the place of this one.
let warming = 0;
async function warm(base, times) {
  const mine = ++warming;
  for (const time of times) {
    const frame = frameAt(time);
    if (frame) await Promise.all([...view.tiles.values()].map(([z, x, y]) => composite(frame, z, x, y)));
    if (mine !== warming) return;
  }
  if (frameAt(base)) await motion(base);
}

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === 'cancel') open.delete(data.tile);
    else if (type === 'warm') warm(data.base, data.times).catch(() => {});
    else if (type === 'frames') self.postMessage({ id, ...(await refresh(data.force)) });
    // The measured motion (z4 pixels a minute) over Europe, for checks.
    else if (type === 'motion') { await refresh(); const field = await motion(data.base); self.postMessage({ id, width: MW, height: MH, origin: [MX[0], MY[0], MZ], u: field?.u, v: field?.v }); }
    else if (type === 'tile') { const bitmap = await tile(data.url, id); self.postMessage({ id, data: bitmap }, [bitmap]); }
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  }
};

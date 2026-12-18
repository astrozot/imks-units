// Rain radar tiles, made off the main thread (module worker of radar.js):
// DPC's tiles over Italy and OPERA's European composite are fetched, merged
// (the stronger echo wins, as in OPERA's own maximum composite), coloured
// and returned as PNG for MapLibre; forecast tiles carry the latest
// composite along the measured motion. See radar-core.js for the sources.
import * as R from './radar-core.js';

const TIMEOUT = 20000, LIST_EVERY = 2 * 60e3;
const get = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) }).then(r => { if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); return r; });

// Small LRU caches of promises (a failed promise is dropped, so it is retried).
function cache(limit) {
  const map = new Map();
  return (key, make) => {
    let value = map.get(key);
    if (value) { map.delete(key); map.set(key, value); return value; }
    value = make();
    map.set(key, value);
    value.catch(() => map.get(key) === value && map.delete(key));
    if (map.size > limit) map.delete(map.keys().next().value);
    return value;
  };
}
const headers = cache(48), blocks = cache(48), lookups = cache(24), dpcTiles = cache(240), composites = cache(320), motions = cache(2);

// --- Time line ------------------------------------------------------------------
let frames = [], listed = 0, listing = null, status = {};
async function dpcLatest() {
  const json = await (await get(`${R.DPC.api}/findLastProductByType?type=${R.DPC.product}`)).json();
  return json?.lastProducts?.[0]?.time || null;
}
async function operaRecent(now) {
  const after = now - (R.PAST * R.STEP + 2 * R.MATCH + R.FLOW_GAP), days = [...new Set([after, now].map(t => Math.floor(t / 864e5)))];
  const lists = await Promise.all(days.map(day => get(R.operaListUrl(day * 864e5, after)).then(r => r.text())));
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
    if (!next.length) listed = 0;
    return { frames, status };
  })();
}
const frameAt = time => frames.find(f => f.time === time && !f.lead);

// --- OPERA (cloud-optimised GeoTIFF by ranges) -----------------------------------
const range = (url, start, end) => get(url, { headers: { Range: `bytes=${start}-${end}` } }).then(r => r.arrayBuffer());
function operaHeader(time) {
  return headers(time, async () => {
    const url = R.operaFileUrl(time);
    let bytes = 32768;
    for (;;) {
      const buffer = await range(url, 0, bytes - 1);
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
    let data = await range(R.operaFileUrl(time), start, start + count - 1);
    if (data.byteLength > count) data = data.slice(start, start + count);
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
    let response;
    try { response = await get(R.dpcTileUrl(time, z, x, y)); } catch (error) { if (error.status === 403 || error.status === 404) return null; throw error; }
    const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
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
function composite(frame, z, x, y) {
  x = wrap(x, z);
  if (y < 0 || y >= 2 ** z) return Promise.resolve(null);
  return composites(`${frame.dpc}|${frame.opera}/${z}/${x}/${y}`, async () => {
    const [dpc, opera] = await Promise.all([frame.dpc ? dpcArea(frame.dpc, z, x, y).catch(() => null) : null, frame.opera ? operaTile(frame.opera, z, x, y).catch(() => null) : null]);
    if (!dpc && !opera) return null;
    if (!dpc || !opera) return dpc || opera;
    // Codes grow with reflectivity (no radar lowest): the maximum keeps any radar's echo.
    const out = new Uint8Array(dpc.length);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(dpc[i], opera[i]);
    return out;
  });
}

// --- Motion and forecast ---------------------------------------------------------
// Measured once per latest composite over Europe, on z4 tiles (≈6 km pixels).
const MZ = 4, MX = [6, 10], MY = [3, 6];
const MW = (MX[1] - MX[0] + 1) * R.TILE, MH = (MY[1] - MY[0] + 1) * R.TILE;
function motion(base) {
  return motions(base, async () => {
    const before = frameAt(base - R.FLOW_GAP), after = frameAt(base);
    if (!before || !after) return null;
    const field = async frame => {
      const out = new Float32Array(MW * MH);
      await Promise.all([...Array((MX[1] - MX[0] + 1) * (MY[1] - MY[0] + 1)).keys()].map(async k => {
        const tx = k % (MX[1] - MX[0] + 1), ty = Math.floor(k / (MX[1] - MX[0] + 1)), codes = await composite(frame, MZ, MX[0] + tx, MY[0] + ty);
        if (!codes) return;
        const values = R.trackingField(codes);
        for (let row = 0; row < R.TILE; row++) out.set(values.subarray(row * R.TILE, (row + 1) * R.TILE), (ty * R.TILE + row) * MW + tx * R.TILE);
      }));
      return out;
    };
    const [a, b] = await Promise.all([field(before), field(after)]);
    const { u, v } = R.measureMotion(a, b, MW, MH);
    const minutes = R.FLOW_GAP / 60e3;
    let fastest = 0;
    for (let k = 0; k < u.length; k++) { u[k] /= minutes; v[k] /= minutes; fastest = Math.max(fastest, Math.hypot(u[k], v[k])); }
    return { u, v, fastest };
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
  // The tiles the rain can come from: one ring, more if the fastest motion
  // carries it further than a tile in `lead` minutes.
  const ring = Math.max(1, Math.min(3, Math.ceil(field.fastest * 2 ** (z - MZ) * lead / R.TILE))), side = 2 * ring + 1;
  const around = await Promise.all([...Array(side * side).keys()].map(k => composite(frame, z, x + k % side - ring, y + Math.floor(k / side) - ring)));
  if (!around.some(Boolean)) return null;
  const speed = velocity(field, z), out = new Uint8Array(R.TILE * R.TILE), left = (x - ring) * R.TILE, top = (y - ring) * R.TILE;
  for (let py = 0; py < R.TILE; py++) for (let px = 0; px < R.TILE; px++) {
    const [sx, sy] = R.traceBack(x * R.TILE + px + .5, y * R.TILE + py + .5, lead, speed);
    const cx = Math.floor((sx - left) / R.TILE), cy = Math.floor((sy - top) / R.TILE);
    if (cx < 0 || cy < 0 || cx >= side || cy >= side) continue;
    const tile = around[cy * side + cx];
    if (tile) out[py * R.TILE + px] = tile[Math.floor(sy - top - cy * R.TILE) * R.TILE + Math.floor(sx - left - cx * R.TILE)];
  }
  return out;
}

// --- Tiles ---------------------------------------------------------------------------
let painter = null, empty = null;
async function encode(codes) {
  painter ||= new OffscreenCanvas(R.TILE, R.TILE);
  const ctx = painter.getContext('2d');
  ctx.clearRect(0, 0, R.TILE, R.TILE);
  if (codes) ctx.putImageData(new ImageData(R.colorize(codes), R.TILE, R.TILE), 0, 0);
  return (await painter.convertToBlob({ type: 'image/png' })).arrayBuffer();
}
const blank = async () => (await (empty ||= encode(null))).slice(0);
// radar://o/<time>/z/x/y (observed) or radar://f/<base>/<lead minutes>/z/x/y.
async function tile(url) {
  const parts = url.replace(/^radar:\/\//, '').split('/'), kind = parts[0];
  await refresh();
  let codes = null;
  if (kind === 'o') {
    const [time, z, x, y] = parts.slice(1).map(Number), frame = frameAt(time);
    if (frame) codes = await composite(frame, z, x, y);
  } else if (kind === 'f') {
    const [base, lead, z, x, y] = parts.slice(1).map(Number);
    codes = await forecast(base, lead, z, x, y);
  }
  return codes && codes.some(c => c > R.DRY) ? encode(codes) : blank();
}

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === 'frames') self.postMessage({ id, ...(await refresh(data.force)) });
    // The measured motion (z4 pixels a minute) over Europe, for checks.
    else if (type === 'motion') { await refresh(); const field = await motion(data.base); self.postMessage({ id, width: MW, height: MH, origin: [MX[0], MY[0], MZ], u: field?.u, v: field?.v }); }
    else if (type === 'tile') { const buffer = await tile(data.url); self.postMessage({ id, data: buffer }, [buffer]); }
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  }
};

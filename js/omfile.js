// A reader of .om files, the format of Open-Meteo's open data (arrays cut into small compressed
// chunks), written from a description of the format. Only the bytes needed are downloaded, so that
// a map reads the part of a forecast it shows from files of up to 200 MB.
//
//   const files = byteSource(), file = await openOm(url, files), field = await file.get('temperature_2m');
//   const { data, size } = await field.read([3, 4, 5]);  // these chunks, whole, one after the other
//   field.chunkOf(index) … see OmArray.
//
// Not read: arrays of 64-bit numbers and of text (weather has none).

// ---- Numbers packed in few bits ----
// Bytes past the end read as zero (undefined | 0), so no reading goes wrong, only its result: checked at the end of a chunk.
// `m` numbers of `b` bits (0–32) in one string of bits.
function unpack(bytes, pos, m, b, out, o) {
  if (!b) { out.fill(0, o, o + m); return pos; }
  const end = pos + Math.ceil(m * b / 8);
  if (b <= 24) {
    const mask = (1 << b) - 1;
    for (let k = 0, bit = 0; k < m; k++, bit += b) { const p = pos + (bit >> 3); out[o + k] = ((bytes[p] | bytes[p + 1] << 8 | bytes[p + 2] << 16 | bytes[p + 3] << 24) >>> (bit & 7)) & mask; }
  } else for (let k = 0, bit = 0; k < m; k++, bit += b) {
    const p = pos + (bit >> 3), s = bit & 7, low = (bytes[p] | bytes[p + 1] << 8 | bytes[p + 2] << 16 | bytes[p + 3] << 24) >>> s, high = s ? bytes[p + 4] << 32 - s : 0;
    out[o + k] = b === 32 ? (low | high) >>> 0 : ((low | high) & 2 ** b - 1) >>> 0;
  }
  return end;
}
// 128 numbers dealt out over lanes: 8 of 16-bit words, or 4 of 32-bit ones.
function unpackLanes16(bytes, pos, b, out, o) {
  if (!b) { out.fill(0, o, o + 128); return pos; }
  const mask = (1 << b) - 1;
  for (let row = 0, bit = 0; row < 16; row++, bit += b) {
    const word = bit >> 4, s = bit & 15, p = pos + word * 16, over = s + b > 16;
    for (let l = 0; l < 8; l++) {
      const q = p + 2 * l; let v = bytes[q] | bytes[q + 1] << 8;
      if (over) v |= (bytes[q + 16] | bytes[q + 17] << 8) << 16;
      out[o + row * 8 + l] = v >>> s & mask;
    }
  }
  return pos + 16 * b;
}
function unpackLanes32(bytes, pos, b, out, o) {
  if (!b) { out.fill(0, o, o + 128); return pos; }
  const word = p => bytes[p] | bytes[p + 1] << 8 | bytes[p + 2] << 16 | bytes[p + 3] << 24, mask = b === 32 ? -1 : 2 ** b - 1 | 0;
  for (let row = 0, bit = 0; row < 32; row++, bit += b) {
    const s = bit & 31, p = pos + (bit >> 5) * 16;
    for (let l = 0; l < 4; l++) { let v = word(p + 4 * l) >>> s; if (s + b > 32) v |= word(p + 4 * l + 16) << 32 - s; out[o + row * 4 + l] = (v & mask) >>> 0; }
  }
  return pos + 16 * b;
}

const bad = what => { throw new Error(`Damaged forecast file: ${what}`); };
const little = (bytes, pos, n) => { let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + (bytes[pos + i] ?? bad('cut off')); return v; };
const big = (bytes, pos, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + (bytes[pos + i] ?? bad('cut off')); return v; };
// The first number of a stream: the leading ones of its first byte tell its length. → [value, next position]
function firstOf(bytes, pos, width) {
  const h = bytes[pos] ?? bad('cut off');
  if (width === 8 || h < 0x80) return [h, pos + 1];
  if (h < 0xC0) return [(h & 0x3F) * 256 + bytes[pos + 1], pos + 2];
  if (h < 0xE0) return [(h & 0x1F) * 65536 + little(bytes, pos + 1, 2), pos + 3];
  if (h < 0xF0) return [(h & 0x0F) * 2 ** 24 + big(bytes, pos + 1, 3), pos + 4];
  if (h < 0xF8) return [(h & 7) * 2 ** 32 + little(bytes, pos + 1, 4), pos + 5];
  if (h < 0xFC) return [((h & 3) * 256 + bytes[pos + 1]) * 2 ** 32 + little(bytes, pos + 2, 4), pos + 6];
  if (h < 0xFE) return [(h & 1) * 2 ** 48 + little(bytes, pos + 1, 2) * 2 ** 32 + little(bytes, pos + 3, 4), pos + 7];
  return h === 0xFE ? [big(bytes, pos + 1, 7), pos + 8] : [little(bytes, pos + 1, 8), pos + 9];
}
// The exceptions of a block as numbers of 1 to 9 bytes. → [values, next position]
function exceptionsOf(bytes, pos, n, width) {
  const out = [];
  if (bytes[pos] === 255) { pos++; for (let i = 0; i < n; i++, pos += width / 8) out.push(little(bytes, pos, width / 8)); return [out, pos]; }
  for (let i = 0; i < n; i++) {
    const h = bytes[pos] ?? bad('cut off');
    if (h <= 176) { out.push(h); pos++; }
    else if (h <= 240) { out.push((h - 177) * 256 + bytes[pos + 1] + 177); pos += 2; }
    else if (h <= 248) { out.push((h - 241) * 65536 + little(bytes, pos + 1, 2) + 16561); pos += 3; }
    else { const size = h - 246; out.push(little(bytes, pos + 1, size)); pos += 1 + size; }
  }
  return [out, pos];
}
// One block of `m` numbers, before any differences are undone. `width`: 8, 16 or 32.
function block(bytes, pos, m, width, out, o) {
  const h = bytes[pos++] ?? bad('cut off'), kind = h >> 6, b = h & 63;
  if (b > width) bad('a block');
  const packed = at => m === 128 && width === 16 ? unpackLanes16(bytes, at, b, out, o) : m === 128 && width === 32 ? unpackLanes32(bytes, at, b, out, o) : unpack(bytes, at, m, b, out, o);
  // In 32 bits, as all sums are; the array is of unsigned numbers.
  const raise = (k, v) => { out[o + k] = b === 32 ? out[o + k] : out[o + k] + v * 2 ** b; };
  if (kind === 0) return packed(pos);
  if (kind === 3) { const n = Math.ceil(b / 8), v = little(bytes, pos, n) % 2 ** b; out.fill(v, o, o + m); return pos + n; }
  if (kind === 2) {
    const wide = bytes[pos++], map = pos; let n = 0;
    if (b + wide > width) bad('a block');
    pos += Math.ceil(m / 8);
    for (let k = 0; k < m; k++) if (bytes[map + (k >> 3)] >> (k & 7) & 1) n++;
    const more = new Uint32Array(n); pos = packed(unpack(bytes, pos, n, wide, more, 0));
    for (let k = 0, j = 0; k < m; k++) if (bytes[map + (k >> 3)] >> (k & 7) & 1) raise(k, more[j++]);
    return pos;
  }
  const n = bytes[pos++]; if (!n || n > m) bad('a block');
  const [more, at] = exceptionsOf(bytes, packed(pos), n, width);
  for (let j = 0; j < n; j++) { const k = bytes[at + j]; if (!(k < m)) bad('a block'); raise(k, more[j]); }
  return at + n;
}
// A stream of `count` numbers, each the one before it plus a difference (`signed`: 0, −1, 1, −2, … for 0, 1, 2, 3, …),
// in 32 bits: narrower ones are cut by who takes them. → next position
function stream(bytes, pos, count, width, signed, out) {
  let last; [last, pos] = firstOf(bytes, pos, width); out[0] = last; last |= 0;
  if (width === 32) last = out[0] | 0;
  for (let o = 1; o < count; o += 128) {
    const m = Math.min(128, count - o); pos = block(bytes, pos, m, width, out, o);
    if (signed) for (let k = o, end = o + m; k < end; k++) { const u = out[k]; out[k] = last = last + (u >>> 1 ^ -(u & 1)) | 0; }
    else for (let k = o, end = o + m; k < end; k++) out[k] = last = last + out[k] | 0;
  }
  return pos;
}
// A block of the table of positions: 64-bit numbers that only grow, all below 2^53.
function positions(bytes, count) {
  let [last, pos] = firstOf(bytes, 0, 64); const out = new Float64Array(count); out[0] = last;
  const m = count - 1; if (!m) return out;
  const h = bytes[pos++] ?? bad('cut off'), kind = h >> 6, wide = (h & 63) === 63 ? 64 : h & 63, b = kind === 0 || kind === 3 ? wide : h & 63;
  const bits = (at, bit, n) => { let v = 0, scale = 1; for (let p = at * 8 + bit; n > 0;) { const s = p & 7, take = Math.min(8 - s, n); v += (bytes[p >> 3] >> s & (1 << take) - 1) * scale; scale *= 2 ** take; p += take; n -= take; } return v; };
  const delta = new Float64Array(m), packed = at => { for (let k = 0; k < m; k++) delta[k] = bits(at, k * b, b); return at + Math.ceil(m * b / 8); };
  if (kind === 0) packed(pos);
  else if (kind === 3) delta.fill(bits(pos, 0, b));
  else if (kind === 2) {
    const more = bytes[pos++], map = pos, marked = []; pos += Math.ceil(m / 8);
    for (let k = 0; k < m; k++) if (bytes[map + (k >> 3)] >> (k & 7) & 1) marked.push(k);
    const at = pos; packed(pos + Math.ceil(marked.length * more / 8));
    marked.forEach((k, j) => { delta[k] += bits(at, j * more, more) * 2 ** b; });
  } else {
    const n = bytes[pos++], [more, at] = exceptionsOf(bytes, packed(pos), n, 64);
    more.forEach((v, j) => { delta[bytes[at + j]] += v * 2 ** b; });
  }
  for (let k = 0; k < m; k++) out[k + 1] = last += delta[k];
  return out;
}
const mirrored = v => { v = v >>> 1 & 0x55555555 | (v & 0x55555555) << 1; v = v >>> 2 & 0x33333333 | (v & 0x33333333) << 2; v = v >>> 4 & 0x0F0F0F0F | (v & 0x0F0F0F0F) << 4; v = v >>> 8 & 0xFF00FF | (v & 0xFF00FF) << 8; return v >>> 16 | v << 16; };

// The values of one chunk of `count`, `across` in a row, into `out` from `o`.
// `type`, `compression`, `scale`, `offset`: of its array.
let work = new Uint32Array(4096);
export function decodeChunk(bytes, { type, compression, scale = 1, offset = 0 }, count, across, out, o = 0) {
  // No bytes at all: no value anywhere.
  if (!bytes.length) { out.fill(NaN, o, o + count); return; }
  if (work.length < count) work = new Uint32Array(count);
  const raw = work, width = compression === 0 || compression === 3 ? 16 : WIDTHS[type];
  let end;
  if (compression === 1) {
    if (type !== 20) throw new Error('This kind of numbers is not read');
    let pos = 0, last = 0;
    for (let k = 0; k < count; k += 128) {
      const shift = bytes[pos++], m = Math.min(128, count - k); pos = block(bytes, pos, m, 32, raw, k);
      for (let i = k; i < k + m; i++) raw[i] = last ^= shift > 31 ? 0 : mirrored(raw[i]) >>> shift;
    }
    for (let k = across; k < count; k++) raw[k] ^= raw[k - across];
    end = pos;
    const view = new DataView(new ArrayBuffer(4)); for (let k = 0; k < count; k++) { view.setUint32(0, raw[k]); out[o + k] = view.getFloat32(0); }
  } else {
    if (!width || (compression !== 2 && type !== 20) || compression > 3) throw new Error('This kind of numbers is not read');
    const unsigned = UNSIGNED.has(type);
    end = stream(bytes, 0, count, width, !unsigned, raw);
    for (let k = across; k < count; k++) raw[k] += raw[k - across];
    const cut = 32 - width, none = width === 16 ? 32767 : 2147483647;
    if (type !== 20) for (let k = 0; k < count; k++) out[o + k] = unsigned ? raw[k] << cut >>> cut : raw[k] << cut >> cut;
    else if (compression === 3) for (let k = 0; k < count; k++) { const q = raw[k] << 16 >> 16; out[o + k] = q === none ? NaN : 10 ** Math.fround(q / scale) - 1; }
    else for (let k = 0; k < count; k++) { const q = raw[k] << cut >> cut; out[o + k] = q === none ? NaN : Math.fround(Math.fround(q) / scale) - offset; }
  }
  if (end !== bytes.length) bad(`a chunk of ${bytes.length} bytes ends after ${end}`);
}
const WIDTHS = { 12: 8, 13: 8, 14: 16, 15: 16, 16: 32, 17: 32, 20: 32 }, UNSIGNED = new Set([13, 15, 17]);

// ---- What a file holds ----
const text = new TextDecoder(), TRAILER = 24, TAIL = 8192;
// A record: { type, compression, name, children: [[offset, size]], value } or, of an array, { dims, chunks, table: [offset, size], scale, offset }.
export function recordOf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), u64 = at => view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32;
  const type = bytes[0], long = view.getUint16(2, true), many = view.getUint32(4, true), record = { type, compression: bytes[1] }, array = type >= 12;
  const list = array ? 40 : 8, kids = Array.from({ length: many }, (_, k) => [u64(list + 8 * many + 8 * k), u64(list + 8 * k)]); let at = list + 16 * many;
  if (array) {
    const dims = u64(24); record.table = [u64(16), u64(8)]; record.scale = view.getFloat32(32, true); record.offset = view.getFloat32(36, true);
    record.dims = Array.from({ length: dims }, (_, k) => u64(at + 8 * k)); record.chunks = Array.from({ length: dims }, (_, k) => u64(at + 8 * (dims + k))); at += 16 * dims;
  } else if (type === 11) { const size = u64(at); record.value = text.decode(bytes.subarray(at + 8, at + 8 + size)); at += 8 + size; }
  else if (type) { const [read, size] = { 1: ['getInt8', 1], 2: ['getUint8', 1], 3: ['getInt16', 2], 4: ['getUint16', 2], 5: ['getInt32', 4], 6: ['getUint32', 4], 7: ['getBigInt64', 8], 8: ['getBigUint64', 8], 9: ['getFloat32', 4], 10: ['getFloat64', 8] }[type] ?? bad('a record'); record.value = Number(view[read](at, true)); at += size; }
  return { ...record, children: kids, name: text.decode(bytes.subarray(at, at + long)) };
}

// An array of a file. Its chunks are numbered by rows, the last dimension fastest.
export class OmArray {
  constructor(url, source, record) {
    Object.assign(this, { url, source, type: record.type, compression: record.compression, scale: record.scale, offset: record.offset, name: record.name, dims: record.dims, chunks: record.chunks, table: record.table });
    // Two dimensions: those before the last two are always one long here.
    const [ny, nx] = this.dims.length > 1 ? this.dims.slice(-2) : [1, this.dims[0]], [cy, cx] = this.chunks.length > 1 ? this.chunks.slice(-2) : [1, this.chunks[0]];
    this.many = this.dims.reduce((n, d, k) => n * Math.ceil(d / this.chunks[k]), 1);
    this.size = cy * cx; Object.assign(this, { ny, nx, cy, cx, columns: Math.ceil(nx / cx) });
    if (this.dims.slice(0, -2).some(d => d !== 1)) this.deep = true;
    this.blocks = Math.ceil((this.many + 1) / 64); this.known = new Map();
  }
  // [rows, places] of a chunk: those at the edges are cut.
  shape(chunk) { const c = chunk % (this.columns * Math.ceil(this.ny / this.cy)), y = Math.floor(c / this.columns), x = c % this.columns; return [Math.min(this.cy, this.ny - y * this.cy), Math.min(this.cx, this.nx - x * this.cx)]; }
  // Where chunks are in the file: [[from, to]].
  async where(list, options) {
    const length = this.table[1] / this.blocks, wanted = new Set();
    for (const c of list) { wanted.add(c >> 6); wanted.add(c + 1 >> 6); }
    const missing = [...wanted].filter(b => !this.known.has(b));
    const got = await this.source.read(this.url, missing.map(b => [this.table[0] + b * length, this.table[0] + (b + 1) * length]), options);
    missing.forEach((b, k) => this.known.set(b, positions(got[k], Math.min(64, this.many + 1 - 64 * b))));
    const at = c => this.known.get(c >> 6)[c & 63];
    return list.map(c => [at(c), at(c + 1)]);
  }
  // The place of the table with the positions of some chunks.
  tableOf(list) { const length = this.table[1] / this.blocks; return [...new Set(list.flatMap(c => [c >> 6, c + 1 >> 6]))].map(b => [this.table[0] + b * length, this.table[0] + (b + 1) * length]); }
  // The values of some chunks: `data`, each chunk from `size` × its place in the list on.
  async read(list, options) {
    const data = new Float32Array(list.length * this.size), bytes = await this.source.read(this.url, await this.where(list, options), options);
    list.forEach((chunk, k) => { const [rows, across] = this.shape(chunk); decodeChunk(bytes[k], this, rows * across, across, data, k * this.size); });
    return { data, size: this.size };
  }
  // One chunk of an array of any dimensions, its last cut to fit as the others are.
  async readAt(chunk, options) {
    let left = chunk, count = 1, across = 1;
    for (let q = this.dims.length - 1; q >= 0; q--) { const c = this.chunks[q], many = Math.ceil(this.dims[q] / c), cut = Math.min(c, this.dims[q] - left % many * c); if (q === this.dims.length - 1) across = cut; count *= cut; left = Math.floor(left / many); }
    const [bytes] = await this.source.read(this.url, await this.where([chunk], options), options), out = new Float32Array(count); decodeChunk(bytes, this, count, across, out); return out;
  }
  // All of it, in its own order.
  async whole(options) {
    if (this.deep) throw new Error('An array of more than two dimensions');
    const list = Array.from({ length: this.many }, (_, k) => k), { data, size } = await this.read(list, options), out = new Float32Array(this.ny * this.nx);
    for (const c of list) { const [rows, across] = this.shape(c), y = Math.floor(c / this.columns) * this.cy, x = c % this.columns * this.cx; for (let r = 0; r < rows; r++) out.set(data.subarray(c * size + r * across, c * size + (r + 1) * across), (y + r) * this.nx + x); }
    return out;
  }
}

// The file at a URL: { get(name) → OmArray or value (undefined: not there), names() → all of them, root }, both promises. The
// end of a file has where the record of each array is, the records stand before their arrays' tables or after: only those
// wanted are read. Files of one kind have them in the same order: `order`, a Map to keep from one file to the next, tells
// where to look first. `tail`: how many of the last bytes to ask for first.
export async function openOm(url, source, { tail = TAIL, order = new Map(), ...options } = {}) {
  const { bytes, size } = await source.tail(url, tail, options), from = size - bytes.length, end = bytes.length - TRAILER, view = new DataView(bytes.buffer, bytes.byteOffset);
  if (end < 0 || bytes[end] !== 0x4F || bytes[end + 1] !== 0x4D || bytes[end + 2] !== 3) throw new Error('Not a forecast file of a known kind');
  const u64 = at => view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32, at = u64(end + 8), long = u64(end + 16);
  if (!(at + long <= size)) bad('its end');
  const part = async ([offset, n], before = 0, options) => offset - before >= from ? bytes.subarray(offset - from, offset - from + n) : (await source.read(url, [[Math.max(0, offset - before), offset + n]], options))[0].subarray(Math.min(before, offset));
  const root = recordOf(await part([at, long], 0, options)), found = new Map(), seen = new Set();
  const note = (r, k) => { seen.add(k); found.set(r.name, r.type >= 12 ? new OmArray(url, source, r) : r.value); order.set(r.name, { k, before: r.table && k >= 0 && root.children[k][0] > r.table[0] && root.children[k][0] - r.table[0] < 4 * r.table[1] ? root.children[k][0] - r.table[0] : 0 }); };
  if (root.type >= 12) note(root, -1);
  const names = async options => { const far = root.children.filter(([o], k) => !seen.has(k) && o < from); if (far.length > 1) await source.read(url, far.map(([o, n]) => [o, o + n]), options); await Promise.all(root.children.map(async (child, k) => { if (!seen.has(k)) note(recordOf(await part(child, 0, options)), k); })); return [...found.keys()]; };
  return { url, size, names, root: root.type >= 12 ? found.get(root.name) : null,
    async get(name, options) {
      if (found.has(name)) return found.get(name);
      const { k, before } = order.get(name) ?? {};
      if (k >= 0 && k < root.children.length && !seen.has(k)) { const r = recordOf(await part(root.children[k], before, options)); if (!found.has(r.name)) note(r, k); if (r.name === name) return found.get(name); }
      if (seen.size < root.children.length) await names(options);
      return found.get(name);
    } };
}

// ---- Bytes from a server ----
// Parts of files, in blocks of BLOCK bytes: blocks wanted that are near each other come in one request, at most `most`
// requests run at once (S3 allows a browser six), those with `ahead` only when nothing else waits, and
// what has come stays in memory up to `room` bytes. A request that nobody waits for any more is dropped.
const BLOCK = 8192, GAP = 7, LONGEST = 512;
const aborted = signal => { throw signal.reason ?? new DOMException('Aborted', 'AbortError'); };
export function byteSource({ fetch: get = (...a) => fetch(...a), most = 6, room = 48e6, tries = 3, pause = 400 } = {}) {
  const kept = new Map(), running = new Map(), queue = []; let active = 0, held = 0, down = 0;
  const keep = (key, bytes) => { if (kept.has(key)) held -= kept.get(key).length; kept.delete(key); kept.set(key, bytes); held += bytes.length; while (held > room && kept.size > 1) { const [old, b] = kept.entries().next().value; kept.delete(old); held -= b.length; } };
  function next() {
    while (active < most && queue.length) {
      let k = queue.findIndex(j => !j.ahead); if (k < 0) { if (active >= most - 2) return; k = 0; }
      const job = queue.splice(k, 1)[0]; active++; job.ctl = new AbortController();
      job.run(job.ctl.signal).then(job.done, job.fail).finally(() => { active--; next(); });
    }
  }
  // A shared job, which ends when nobody waits for it.
  function start(run, ahead) {
    const job = { run, ahead, waiting: 0 }; job.promise = new Promise((done, fail) => { job.done = done; job.fail = fail; }); job.promise.catch(() => {});
    queue.push(job); queueMicrotask(next); return job;
  }
  function wait(job, { signal, ahead } = {}) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (!ahead) job.ahead = false;
    job.waiting++;
    return new Promise((done, fail) => {
      const leave = () => { if (!--job.waiting) { const k = queue.indexOf(job); if (k >= 0) { queue.splice(k, 1); job.fail(signal.reason); } else job.ctl?.abort(signal.reason); job.dropped = true; } fail(signal.reason); };
      signal?.addEventListener('abort', leave, { once: true });
      job.promise.then(done, fail).finally(() => signal?.removeEventListener('abort', leave));
    });
  }
  async function request(url, range, signal) {
    for (let n = 1; ; n++) {
      try {
        // Chrome lets requests for parts of one file through its store only one after the other. What never changes may stay there.
        const response = await get(url, { headers: { Range: range }, signal, cache: /\/static\//.test(url) ? 'default' : 'no-store' });
        if (response.status === 206) { const bytes = new Uint8Array(await response.arrayBuffer()); down += bytes.length; return { bytes, response }; }
        // A server without ranges would send hundreds of megabytes.
        response.body?.cancel?.().catch(() => {});
        throw Object.assign(new Error(`Forecast HTTP ${response.status}`), { status: response.status, final: response.status === 200 || response.status >= 400 && response.status < 500 && response.status !== 429 && response.status !== 408 });
      } catch (error) {
        if (signal?.aborted) aborted(signal);
        if (error.final || n >= tries) throw error;
        await new Promise(r => setTimeout(r, pause * 2 ** n * (.7 + .6 * Math.random())));
        if (signal?.aborted) aborted(signal);
      }
    }
  }
  return {
    get downloaded() { return down; },
    // The last `n` bytes of a file, and its size.
    async tail(url, n, options) {
      const key = `${url} tail`; if (kept.has(key)) { const bytes = kept.get(key); keep(key, bytes); return { bytes, size: bytes.fileSize }; }
      let job = running.get(key);
      if (!job || job.dropped) {
        job = start(async signal => {
          const { bytes, response } = await request(url, `bytes=-${n}`, signal), size = +(response.headers.get('content-range')?.split('/')[1] ?? NaN);
          if (!Number.isFinite(size)) throw new Error('The size of the forecast file is not known');
          bytes.fileSize = size; keep(key, bytes); return bytes;
        }, options?.ahead);
        running.set(key, job); const own = job; job.promise.catch(() => {}).finally(() => { if (running.get(key) === own) running.delete(key); });
      }
      const bytes = await wait(job, options); return { bytes, size: bytes.fileSize };
    },
    // The bytes of each of some ranges [[from, to]] of a file. `gap`: how many blocks not wanted may come between two in one request.
    async read(url, ranges, options) {
      const got = new Map(), missing = new Set();
      for (const [from, to] of ranges) for (let b = Math.floor(from / BLOCK); b * BLOCK < to; b++) if (!got.has(b)) { const key = `${url} ${b}`; if (kept.has(key)) { const bytes = kept.get(key); keep(key, bytes); got.set(b, bytes); } else { got.set(b, null); missing.add(b); } }
      const waits = [], alone = [];
      for (const b of missing) { const job = running.get(`${url} ${b}`); if (job && !job.dropped) waits.push(wait(job, options).then(part => got.set(b, part.get(b)))); else alone.push(b); }
      alone.sort((a, b) => a - b);
      for (let k = 0; k < alone.length;) {
        let e = k; while (e + 1 < alone.length && alone[e + 1] - alone[e] <= (options?.gap ?? GAP) + 1 && alone[e + 1] - alone[k] < LONGEST) e++;
        const first = alone[k], last = alone[e], own = alone.slice(k, e + 1); k = e + 1;
        const job = start(async signal => {
          const { bytes } = await request(url, `bytes=${first * BLOCK}-${(last + 1) * BLOCK - 1}`, signal), part = new Map();
          // Own copies, so that a block kept does not hold all of a large answer.
          for (let b = first; b <= last; b++) { const piece = bytes.slice((b - first) * BLOCK, (b - first + 1) * BLOCK); part.set(b, piece); keep(`${url} ${b}`, piece); }
          return part;
        }, options?.ahead);
        for (const b of own) running.set(`${url} ${b}`, job);
        job.promise.catch(() => {}).finally(() => { for (const b of own) if (running.get(`${url} ${b}`) === job) running.delete(`${url} ${b}`); });
        waits.push(wait(job, options).then(part => { for (const b of own) got.set(b, part.get(b)); }));
      }
      await Promise.all(waits);
      return ranges.map(([from, to]) => {
        const first = Math.floor(from / BLOCK), one = got.get(first);
        if (to <= (first + 1) * BLOCK) return to > from ? one.subarray(from - first * BLOCK, to - first * BLOCK) : new Uint8Array(0);
        const out = new Uint8Array(to - from);
        for (let b = first; b * BLOCK < to; b++) { const start = b * BLOCK, piece = got.get(b).subarray(Math.max(0, from - start), Math.min(BLOCK, to - start)); out.set(piece, Math.max(0, start - from)); }
        return out;
      });
    },
  };
}

// Packs the way records written by TrailsProfile into one gzipped "TRW3" cell
// file per z8 tile, plus manifest.json and the _headers file for
// workers/trails-static. Static hosting, no range requests needed.
//
//   node tools/trails/package.mjs [--official=official.json] <trails.ways>... <public dir> <source label>
//
// Several way files (one per extract) are merged; a way in more than one
// (crossing a border between extracts) is kept once, from the extract that
// knows more of its routes. --official lists the official sources (written by
// official.mjs) in the manifest.
//
// Output: <public dir>/v3/<x>-<y>.trw, <public dir>/v3/manifest.json,
// <public dir>/_headers. Other version folders already there are kept
// (installed apps may still read them). The format is read by terra/trails.js
// (parseCell), which describes it.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
await import('../../terra/trails.js');
const { OFFICIAL } = globalThis.TerraTrails;

const args = process.argv.slice(2), officialFile = args.find(a => a.startsWith('--official='))?.slice(11);
const positional = args.filter(a => !a.startsWith('--')), [publicDir, source] = positional.slice(-2), inputs = positional.slice(0, -2);
if (!inputs.length || !publicDir || !source) { console.error('Usage: node tools/trails/package.mjs [--official=official.json] <trails.ways>... <public dir> <source label>'); process.exit(2); }
const VERSION = 'v3', CELL_ZOOM = 8, CELL_SHIFT = 26 - CELL_ZOOM, MAX_CELL_BYTES = 8_000_000;
// A way goes into every cell any of its points lies in or within this many z14
// units of (more than a z12 tile's clipping buffer).
const MARGIN = 512;

// --- Read the records -----------------------------------------------------------------
const byId = new Map();
for (const input of inputs) {
  const buf = fs.readFileSync(input);
  for (let p = 0; p < buf.length;) {
    const id = buf.readBigInt64BE(p); p += 8;
    const rank = buf[p], sac = buf[p + 1], vf = buf[p + 2], own = buf[p + 3], off = buf[p + 4]; p += 5;
    const text = () => { const n = buf.readUInt16BE(p); p += 2; const t = buf.toString('utf8', p, p + n); p += n; return t; };
    const refs = text(), name = text();
    const nodes = buf.readInt32BE(p); p += 4;
    const int = () => { const v = buf.readInt32BE(p); p += 4; return v; };
    const ends = [int(), int(), int(), int()], seconds = nodes > 2 ? [int(), int(), int(), int()] : null;
    const witnesses = []; for (let k = int(); k > 0; k--) witnesses.push([int(), int(), int(), int()]);
    const line = own ? Array.from({ length: nodes }, () => [int(), int()]) : null;
    if (rank > 4 || sac > 6 || vf > 1 || own > 1 || off >= OFFICIAL.length) throw new Error(`Way ${id}: unexpected attributes`);
    const way = { rank, flags: rank | sac << 3 | vf << 6 | (seconds ? 0 : 128), off, refs, name, ends, seconds, witnesses, line };
    // At a border both extracts hold the way, each with the routes it has in full.
    const other = byId.get(id);
    if (!other || rank > other.rank || (rank === other.rank && refs.length > other.refs.length)) byId.set(id, other ? { ...way, off: way.off || other.off } : way);
  }
}
const ways = [...byId.values()];

// --- Cells -------------------------------------------------------------------------------
const cells = new Map();
for (const way of ways) {
  const keys = new Set(), points = [way.ends, way.seconds || [], ...way.witnesses].flatMap(q => [[q[0], q[1]], [q[2], q[3]]]).filter(q => q.length && q[0] !== undefined);
  // Lines of their own go into every cell they pass through (nodes of long segments in between too).
  if (way.line) way.line.forEach(([x, y], i) => { points.push([x, y]); const [px, py] = way.line[i - 1] || [x, y], steps = Math.ceil(Math.hypot(x - px, y - py) / MARGIN); for (let k = 1; k < steps; k++) points.push([Math.round(px + (x - px) * k / steps), Math.round(py + (y - py) * k / steps)]); });
  for (const [x, y] of points)
    for (const cx of new Set([(x - MARGIN) >> CELL_SHIFT, x >> CELL_SHIFT, (x + MARGIN) >> CELL_SHIFT]))
      for (const cy of new Set([(y - MARGIN) >> CELL_SHIFT, y >> CELL_SHIFT, (y + MARGIN) >> CELL_SHIFT])) keys.add(`${cx}-${cy}`);
  for (const key of keys) { if (!cells.has(key)) cells.set(key, []); cells.get(key).push(way); }
}
const varint = (out, v) => { do { let b = v % 128; v = Math.floor(v / 128); if (v) b |= 128; out.push(b); } while (v); };
const zz = v => v < 0 ? -2 * v - 1 : 2 * v;
const dir = path.join(publicDir, VERSION);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const official = officialFile ? JSON.parse(fs.readFileSync(officialFile, 'utf8')).sources.map(({ name, label, attribution, date }) => ({ name, label, attribution, date })) : [];
const manifest = { format: 'TRW3', version: VERSION, source, official, built: new Date().toISOString(), cellZoom: CELL_ZOOM, cells: {} };
for (const [key, list] of [...cells].sort()) {
  list.sort((a, b) => a.ends[1] - b.ends[1] || a.ends[0] - b.ends[0]);
  const refs = [...new Set(list.flatMap(w => [w.refs, w.name]).filter(Boolean))].sort(), refIndex = new Map(refs.map((r, i) => [r, i + 1]));
  const out = [...Buffer.from('TRW3')];
  varint(out, refs.length);
  for (const r of refs) { const b = Buffer.from(r); varint(out, b.length); out.push(...b); }
  varint(out, list.length);
  let px = 0, py = 0;
  const point = (x, y) => { varint(out, zz(x - px)); varint(out, zz(y - py)); px = x; py = y; };
  for (const w of list) {
    varint(out, w.flags); varint(out, refIndex.get(w.refs) || 0); varint(out, w.off);
    point(w.ends[0], w.ends[1]); point(w.ends[2], w.ends[3]);
    if (w.seconds) { point(w.seconds[0], w.seconds[1]); point(w.seconds[2], w.seconds[3]); }
    varint(out, w.witnesses.length);
    for (const q of w.witnesses) { point(q[0], q[1]); point(q[2], q[3]); }
  }
  // Ways missing from the base map (via ferratas): their full lines and names.
  const own = list.map((w, i) => [w, i]).filter(([w]) => w.line);
  varint(out, own.length);
  for (const [w, i] of own) {
    varint(out, i); varint(out, refIndex.get(w.name) || 0); varint(out, w.line.length);
    for (const [x, y] of w.line) point(x, y);
  }
  const file = zlib.gzipSync(Buffer.from(out), { level: 9 });
  if (file.length > MAX_CELL_BYTES) throw new Error(`Cell ${key} is ${file.length} bytes, over the ${MAX_CELL_BYTES} limit Terra accepts`);
  fs.writeFileSync(path.join(dir, `${key}.trw`), file);
  manifest.cells[key] = file.length;
}
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
// Any origin may read the cells (the app, localhost, tests). Rebuilds keep the
// same URLs, so caches expire within a day; the app refreshes weekly anyway.
fs.writeFileSync(path.join(publicDir, '_headers'), `/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=86400\n`);
const sizes = Object.values(manifest.cells).sort((a, b) => a - b), total = sizes.reduce((a, b) => a + b, 0);
console.log(JSON.stringify({ ways: ways.length, graded: ways.filter(w => w.off).length, cells: sizes.length, totalMB: +(total / 1e6).toFixed(1), medianKB: Math.round(sizes[sizes.length >> 1] / 1e3), maxKB: Math.round(sizes.at(-1) / 1e3) }));

// Packs the z12 MBTiles written by TrailsProfile into one "TRL1" file per z8
// cell (16 × 16 z12 tiles), plus manifest.json and the _headers file for
// workers/trails-static. Static hosting, no range requests needed.
//
//   node tools/trails/package.mjs <trails.mbtiles> <public dir> <source label>
//
// Output: <public dir>/v1/<x>-<y>.trl, <public dir>/v1/manifest.json,
// <public dir>/_headers. The format is read by terra/trails.js (parseCell).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const [input, publicDir, source] = process.argv.slice(2);
if (!input || !publicDir || !source) { console.error('Usage: node tools/trails/package.mjs <trails.mbtiles> <public dir> <source label>'); process.exit(2); }
const VERSION = 'v1', ZOOM = 12, CELL_ZOOM = 8, SHIFT = ZOOM - CELL_ZOOM, SIDE = 1 << SHIFT, MAX_CELL_BYTES = 8_000_000;

const db = new DatabaseSync(input, { readOnly: true });
const cells = new Map();
let tiles = 0;
for (const row of db.prepare('SELECT zoom_level z, tile_column x, tile_row tms, tile_data data FROM tiles').iterate()) {
  if (row.z !== ZOOM) throw new Error(`Unexpected zoom ${row.z}: build with --minzoom=12 --maxzoom=12`);
  const data = Buffer.from(row.data);
  if (data[0] !== 0x1f || data[1] !== 0x8b) throw new Error('Expected gzipped tiles');
  const x = row.x, y = (1 << ZOOM) - 1 - row.tms, key = `${x >> SHIFT}-${y >> SHIFT}`;
  if (!cells.has(key)) cells.set(key, []);
  cells.get(key).push({ dx: x & (SIDE - 1), dy: y & (SIDE - 1), data });
  tiles++;
}
const dir = path.join(publicDir, VERSION);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const manifest = { format: 'TRL1', version: VERSION, source, built: new Date().toISOString(), zoom: ZOOM, cellZoom: CELL_ZOOM, cells: {} };
for (const [key, list] of [...cells].sort()) {
  list.sort((a, b) => a.dy - b.dy || a.dx - b.dx);
  const head = Buffer.alloc(6 + list.length * 10);
  head.write('TRL1', 0, 'latin1'); head.writeUInt16LE(list.length, 4);
  let offset = head.length;
  list.forEach((t, i) => {
    const p = 6 + i * 10;
    head.writeUInt8(t.dx, p); head.writeUInt8(t.dy, p + 1); head.writeUInt32LE(offset, p + 2); head.writeUInt32LE(t.data.length, p + 6);
    offset += t.data.length;
  });
  const file = Buffer.concat([head, ...list.map(t => t.data)]);
  if (file.length > MAX_CELL_BYTES) throw new Error(`Cell ${key} is ${file.length} bytes, over the ${MAX_CELL_BYTES} limit Terra accepts`);
  fs.writeFileSync(path.join(dir, `${key}.trl`), file);
  manifest.cells[key] = file.length;
}
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
// Any origin may read the cells (the app, localhost, tests). Rebuilds keep the
// same URLs, so caches expire within a day; the app refreshes weekly anyway.
fs.writeFileSync(path.join(publicDir, '_headers'), `/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=86400\n`);
const sizes = Object.values(manifest.cells).sort((a, b) => a - b), total = sizes.reduce((a, b) => a + b, 0);
console.log(JSON.stringify({ tiles, cells: sizes.length, totalMB: +(total / 1e6).toFixed(1), medianKB: Math.round(sizes[sizes.length >> 1] / 1e3), maxKB: Math.round(sizes.at(-1) / 1e3) }));

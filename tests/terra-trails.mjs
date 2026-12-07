// Terra's optional trail layer (signed routes, difficulty): cell format and
// packaging, cell coverage, style. Run: node tests/terra-trails.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULTS, preferences } from '../terra/model.js';
import { mapStyle } from '../terra/style.js';
import { THEME_IDS } from '../terra/themes.js';
await import('../terra/trails.js');
const T = globalThis.TerraTrails;
const root = path.resolve(new URL('..', import.meta.url).pathname);

// --- Packaging round trip: MBTiles (TMS rows) → cell files → tiles -----------------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terra-trails-'));
try {
  const mbtiles = path.join(dir, 'in.mbtiles'), db = new DatabaseSync(mbtiles);
  db.exec('CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)');
  // Verruchino (z12 2167/1493) and a neighbour in the same z8 cell, plus one in another cell.
  const tiles = [[2167, 1493, 'verruchino'], [2160, 1488, 'corner'], [2200, 1400, 'elsewhere']];
  for (const [x, y, text] of tiles) db.prepare('INSERT INTO tiles VALUES (12, ?, ?, ?)').run(x, 4095 - y, zlib.gzipSync(Buffer.from(text)));
  db.close();
  const out = path.join(dir, 'public');
  const summary = JSON.parse(execFileSync(process.execPath, [path.join(root, 'tools/trails/package.mjs'), mbtiles, out, 'test'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  assert.equal(summary.tiles, 3); assert.equal(summary.cells, 2);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'v1/manifest.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest.cells).sort(), ['135-93', '137-87']);
  assert.match(fs.readFileSync(path.join(out, '_headers'), 'utf8'), /Access-Control-Allow-Origin: \*/);
  const read = file => { const b = fs.readFileSync(file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  for (const [x, y, text] of tiles) {
    const cell = T.cellOf(x, y), parsed = T.parseCell(read(path.join(out, 'v1', `${cell.x}-${cell.y}.trl`)));
    assert.equal(new TextDecoder().decode(await T.gunzip(T.tileIn(parsed, x, y))), text);
  }
  const verruchino = T.parseCell(read(path.join(out, 'v1/135-93.trl')));
  assert.equal(verruchino.size, 2); assert.equal(T.tileIn(verruchino, 2161, 1488), null);
  assert.equal(T.cellUrl(135, 93), `${T.BASE}135-93.trl`);
  // Malformed cells are rejected, never half-read.
  const good = read(path.join(out, 'v1/135-93.trl'));
  for (const bad of [new ArrayBuffer(0), new TextEncoder().encode('TRL2\0\0').buffer, good.slice(0, good.byteLength - 1), good.slice(0, 20)])
    assert.throws(() => T.parseCell(bad), /Invalid trail cell/);
  const huge = good.slice(0); new DataView(huge).setUint32(6 + 2, 1e9, true);
  assert.throws(() => T.parseCell(huge), /Invalid trail cell/);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

// --- Cells for an area --------------------------------------------------------------
assert.deepEqual(T.cellsFor([10.49, 43.74, 10.52, 43.76]).map(c => c.key), ['8/135/93']);
const wide = T.cellsFor([10.2, 43.5, 11.9, 44.3]);
assert.ok(wide.length >= 4 && wide.length <= 9, String(wide.length));
assert.ok(wide.every(c => c.key === `8/${c.x}/${c.y}`));

// --- Style: opt-in, drawn over the usual trails, numbers swapped -------------------
assert.equal(DEFAULTS.trails, false);
assert.equal(preferences({ trails: true }).trails, true);
assert.equal(preferences({ trails: 'yes' }).trails, false);
const base = { vector: { type: 'vector', tiles: ['x'] }, dem: { type: 'raster-dem', tiles: ['d'] }, contour: { type: 'vector', tiles: ['c'] } };
const styleWith = settings => mapStyle({ ...base, trails: { type: 'vector', tiles: ['t'] }, settings: { ...DEFAULTS, ...settings } });
const ROUTES = ['routes-halo', 'routes', 'routes-demanding', 'routes-difficult', 'route-numbers'];
for (const on of [false, true]) {
  const st = styleWith({ trails: on }), find = id => st.layers.find(l => l.id === id), ids = st.layers.map(l => l.id);
  assert.deepEqual(st.sources.trails, { type: 'vector', tiles: ['t'], minzoom: 12, maxzoom: 12, attribution: '© OpenStreetMap contributors' });
  for (const id of ROUTES) assert.equal(find(id).layout.visibility, on ? 'visible' : 'none', id);
  assert.equal(find('trail-numbers').layout.visibility, on ? 'none' : 'visible');
  // Above the usual trails and tracks, below the labels.
  assert.ok(ids.indexOf('routes-halo') > ids.indexOf('hiking') && ids.indexOf('routes-halo') > ids.indexOf('tracks'));
  assert.ok(ids.indexOf('routes-difficult') < ids.indexOf('contour-labels'));
  assert.equal(ids.indexOf('route-numbers'), ids.indexOf('trail-numbers') + 1);
}
// Without the source (no service worker) nothing changes.
const plain = mapStyle({ ...base, settings: { ...DEFAULTS, trails: true } });
assert.ok(!plain.sources.trails && !plain.layers.some(l => ROUTES.includes(l.id)));
assert.equal(plain.layers.find(l => l.id === 'trail-numbers').layout.visibility, 'visible');
// Templates and the cycling map restyle in place: same layers and paint properties.
const paintKeys = st => st.layers.map(l => `${l.id}:${Object.keys(l.paint || {}).sort()}`);
const reference = paintKeys(styleWith({}));
for (const template of THEME_IDS) assert.deepEqual(paintKeys(styleWith({ template })), reference, template);
assert.deepEqual(paintKeys(styleWith({ bike: true })), reference);
assert.ok(!JSON.stringify(styleWith({ trails: true })).match(/null|undefined|NaN/));
console.log('Terra trails: cell format and packaging, area cells and style checks passed.');

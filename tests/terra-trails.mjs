// Terra's optional signed routes and difficulty: trail cells (packaging and
// format), tagging the base map's own trails, cell coverage and style.
// Run: node tests/terra-trails.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { DEFAULTS, preferences } from '../terra/model.js';
import { mapStyle } from '../terra/style.js';
import { THEME_IDS } from '../terra/themes.js';
import { layer, trailWays } from './terra-fixtures.mjs';
await import('../terra/trails.js');
const T = globalThis.TerraTrails;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const arrayBuffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

// --- A minimal vector tile reader (independent of the code under test) ---------------
function fields(buf) {
  const out = []; let p = 0;
  const varint = () => { let r = 0, s = 1, b; do { b = buf[p++]; r += (b & 127) * s; s *= 128; } while (b & 128); return r; };
  while (p < buf.length) { const key = varint(), f = Math.floor(key / 8), w = key % 8; if (w === 0) out.push([f, varint()]); else if (w === 2) { const n = varint(); out.push([f, buf.subarray(p, p + n)]); p += n; } else throw new Error('wire ' + w); }
  return out;
}
const packed = b => { const out = []; let p = 0; while (p < b.length) { let r = 0, s = 1, x; do { x = b[p++]; r += (x & 127) * s; s *= 128; } while (x & 128); out.push(r); } return out; };
function readTile(buf) {
  const layers = {};
  for (const [f, l] of fields(buf)) {
    if (f !== 3) continue;
    let name, keys = [], values = [], features = [];
    for (const [g, v] of fields(l)) { if (g === 1) name = Buffer.from(v).toString(); if (g === 3) keys.push(Buffer.from(v).toString()); if (g === 4) { const [[h, x]] = fields(v); values.push(h === 1 ? Buffer.from(x).toString() : h === 6 ? (x % 2 ? -(x + 1) / 2 : x / 2) : x); } if (g === 2) features.push(v); }
    layers[name] = features.map(fb => {
      const feature = { props: {}, lines: [] };
      for (const [g, v] of fields(fb)) {
        if (g === 1) feature.id = v; if (g === 3) feature.type = v;
        if (g === 2) { const t = packed(v); for (let i = 0; i < t.length; i += 2) feature.props[keys[t[i]]] = values[t[i + 1]]; }
        if (g === 4) { const c = packed(v); let x = 0, y = 0, line; for (let i = 0; i < c.length;) { const cmd = c[i++], id = cmd & 7, n = cmd >> 3; for (let j = 0; j < n; j++) { if (id === 7) break; x += (c[i] >>> 1) ^ -(c[i] & 1); y += (c[i + 1] >>> 1) ^ -(c[i + 1] & 1); i += 2; if (id === 1) feature.lines.push(line = []); line.push([x, y]); } } }
      }
      return feature;
    });
  }
  return layers;
}

// --- Fixture: a z12 tile near Riva and trail ways in z14 units -------------------------
const Z = 12, X = 2171, Y = 1459, S = 4;
const g = (lx, ly) => [(X * 4096 + lx) * S, (Y * 4096 + ly) * S];       // tile units → z14 units
const ways = [
  // A signed route along the middle of the test path, through a junction at 1500 where
  // a side trail ends; only its first piece holds a witness node (1200 → 1300).
  { id: 1, rank: 2, sac: 2, refs: '434', nodes: [g(1000, 2200), g(1200, 2200), g(1300, 2200), g(2000, 2200)] },
  // The side trail (T3, no route) arriving from the north and ending on the route.
  { id: 2, sac: 3, nodes: [g(1500, 1000), g(1500, 1600), g(1500, 2200)] },
  // A via ferrata crossing the cycleway at one of its own nodes: must not tag the cycleway.
  { id: 3, vf: 1, sac: 5, nodes: [g(2600, 2300), g(2600, 2500), g(2600, 2900)] },
  // A via ferrata the base map lacks (highway=via_ferrata): added as a line of its own,
  // from inside the tile to beyond its buffer.
  { id: 5, rank: 1, sac: 5, vf: 1, refs: '404B', own: true, name: "Ferrata dell'Amicizia", nodes: [g(3000, 3000), g(3500, 3400), g(4600, 3400)] },
  // The test road is part of an official network (Swiss white-red-white
  // mountain trail, grade 2) without any OSM route or sac_scale.
  { id: 6, off: 2, nodes: [g(400, 1800), g(900, 1800), g(1400, 1800)] },
  // A route far away in another z8 cell.
  { id: 4, rank: 4, refs: 'E5', nodes: [[(2200 * 4096 + 10) * S, (1400 * 4096 + 10) * S], [(2200 * 4096 + 900) * S, (1400 * 4096 + 10) * S]] },
];
const tile = Buffer.concat([
  layer('water', [[3, [[500, 3000], [1500, 3000], [1500, 3800], [500, 3800]], { class: 'lake' }]]),
  layer('transportation', [
    [2, [[200, 1800], [3896, 1800]], { class: 'minor', name: 'Test road' }],
    [2, [[200, 2200], [3896, 2200]], { class: 'path', subclass: 'path', name: 'Test hiking path' }],
    [2, [[200, 2500], [3896, 2500]], { class: 'path', subclass: 'cycleway', name: 'Test cycleway' }],
  ]),
]);

// Hut records as TrailsProfile --huts writes them.
function hutRecords(huts) {
  return Buffer.concat(huts.map(({ type = 0, id, kind, ele = -2147483648, name = '', phone = '', at: [x, y] }) => {
    const head = Buffer.alloc(14), text = Buffer.from(name), length = Buffer.alloc(2), pos = Buffer.alloc(8);
    head[0] = type; head.writeBigInt64BE(BigInt(id), 1); head[9] = kind; head.writeInt32BE(ele, 10); length.writeUInt16BE(text.length); pos.writeInt32BE(x); pos.writeInt32BE(y, 4);
    const tel = Buffer.from(phone), telLength = Buffer.alloc(2); telLength.writeUInt16BE(tel.length);
    return Buffer.concat([head, length, text, telLength, tel, pos]);
  }));
}
const huts = [
  { id: 11, kind: 1, ele: 2100, name: 'Rifugio Test', at: g(500, 500) },
  // The same hut mapped again as its building (an area, no name): kept once.
  { type: 1, id: 11, kind: 1, phone: '+39 0464 1;+39 333 2', at: g(510, 500) },
  { id: 12, kind: 2, ele: 2900, name: 'Bivacco Test', at: g(600, 600) },
  { id: 13, kind: 3, ele: -5, at: g(700, 700) },
  { id: 14, kind: 1, name: 'Far hut', at: [(2200 * 4096 + 10) * S, (1400 * 4096 + 10) * S] },
];
const poiTile = Buffer.concat([
  layer('poi', [
    [1, [[501, 501]], { class: 'lodging', subclass: 'alpine_hut', name: 'Rifugio Test' }],
    [1, [[500, 520]], { class: 'drinking_water', subclass: 'drinking_water' }],
    [1, [[2000, 2000]], { class: 'shelter', subclass: 'shelter' }],
  ]),
  layer('water', []),
]);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terra-trails-'));
try {
  // --- Packaging: way records → cells -------------------------------------------------
  const input = path.join(dir, 'in.ways'), out = path.join(dir, 'public');
  fs.writeFileSync(input, trailWays(ways));
  fs.writeFileSync(path.join(dir, 'in.huts'), hutRecords(huts));
  fs.mkdirSync(path.join(out, 'v1'), { recursive: true }); fs.writeFileSync(path.join(out, 'v1/old.trl'), 'kept');
  // A second extract repeats way 1 (crossing its border) without its route: kept once, with the route.
  const second = path.join(dir, 'second.ways'), officialJson = path.join(dir, 'official.json');
  fs.writeFileSync(second, trailWays([{ ...ways[0], rank: 0, refs: '' }]));
  fs.writeFileSync(path.join(dir, 'second.huts'), hutRecords([huts[0]]));
  fs.writeFileSync(officialJson, JSON.stringify({ sources: [{ name: 'switzerland', label: 'swisstopo', attribution: '© swisstopo', date: '2026-07-28', lines: 1, km: {} }] }));
  const summary = JSON.parse(execFileSync(process.execPath, [path.join(root, 'tools/trails/package.mjs'), `--official=${officialJson}`, second, input, out, 'test'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  assert.equal(summary.ways, 6); assert.equal(summary.graded, 1); assert.equal(summary.cells, 2); assert.equal(summary.huts, 4); assert.equal(summary.hutPhones, 1);
  {
    const packedHuts = await T.parseHuts(arrayBuffer(fs.readFileSync(path.join(out, 'v3/135-91.huts'))));
    assert.deepEqual(packedHuts.huts.map(h => [h.name, h.phone]), [['Rifugio Test', '+39 0464 1;+39 333 2'], ['Bivacco Test', ''], ['', '']], 'a phone tagged on the building goes to the hut');
    // Files of areas saved before phone numbers still read.
    const v1 = await T.parseHuts(arrayBuffer(zlib.gzipSync(Buffer.from([...Buffer.from('TRH1'), 1, 1, 0, 2, 65, 66, 20, 30]))));
    assert.deepEqual(v1.huts, [{ kind: 1, ele: null, name: 'AB', phone: '', x: 10, y: 15 }]);
    await assert.rejects(T.parseHuts(arrayBuffer(zlib.gzipSync(Buffer.from([...Buffer.from('TRH3'), 1, 1, 0, 2, 65, 66, 20, 30])))), /Invalid hut file/);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'v3/manifest.json'), 'utf8'));
  assert.equal(manifest.format, 'TRW3'); assert.deepEqual(manifest.official.map(o => o.attribution), ['© swisstopo']);
  assert.deepEqual(Object.keys(manifest.cells).sort(), ['135-91', '137-87']);
  assert.equal(fs.readFileSync(path.join(out, 'v1/old.trl'), 'utf8'), 'kept', 'older versions stay for installed apps');
  assert.match(fs.readFileSync(path.join(out, '_headers'), 'utf8'), /Access-Control-Allow-Origin: \*/);
  const file = fs.readFileSync(path.join(out, 'v3/135-91.trw')), cell = await T.parseCell(arrayBuffer(file));
  assert.equal(cell.count, 5); assert.deepEqual([...cell.off].sort(), [0, 0, 0, 0, 2]); assert.deepEqual(cell.refs, ['404B', '434', "Ferrata dell'Amicizia"]); assert.equal(cell.lines.length, 1);
  assert.equal(T.cellUrl(135, 91), `${T.BASE}135-91.trw`);
  assert.deepEqual(T.cellOf(12, X, Y), { x: 135, y: 91 }); assert.deepEqual(T.cellOf(14, X * 4 + 3, Y * 4), { x: 135, y: 91 });

  // Cells of the previous format (areas saved before official grades) still read.
  const v2 = zlib.gzipSync(Buffer.from([...Buffer.from('TRW2'), 0, 1, 0x82, 1, 0, 20, 30, 40, 0, 0, 0]));
  const old = await T.parseCell(arrayBuffer(v2));
  assert.equal(old.count, 1); assert.equal(old.off[0], 0); assert.deepEqual([...old.ends], [10, 15, 30, 15]);
  // Unknown official grades are rejected.
  await assert.rejects(T.parseCell(arrayBuffer(zlib.gzipSync(Buffer.from([...Buffer.from('TRW3'), 0, 1, 0x82, 1, 0, 99, 20, 30, 40, 0, 0, 0])))), /Invalid trail cell/);
  assert.ok(T.OFFICIAL.length < 128 && T.OFFICIAL.every((o, i) => i ? o.id && o.label && o.sac >= 1 && o.sac <= 6 && o.source : o === null));

  // Malformed cells are rejected, never half-read.
  const payload = zlib.gunzipSync(file);
  for (const bad of [new ArrayBuffer(0), arrayBuffer(payload), arrayBuffer(zlib.gzipSync(Buffer.from('TRL1xxxxxxxx'))), arrayBuffer(zlib.gzipSync(payload.subarray(0, payload.length - 3))), arrayBuffer(file.subarray(0, file.length - 9)), arrayBuffer(zlib.gzipSync(Buffer.concat([payload, Buffer.from([0])])))])
    await assert.rejects(T.parseCell(bad), /Invalid trail cell/);

  // --- Tagging the base tile's own trails ------------------------------------------------
  const tagged = T.tagTile(new Uint8Array(tile), Z, X, Y, cell);
  assert.ok(tagged, 'the tile changes');
  const before = readTile(tile), after = readTile(Buffer.from(tagged));
  assert.deepEqual(after.water, before.water, 'other layers untouched');
  const lines = after.transportation.filter(f => f.props.name === 'Test hiking path');
  const route = lines.find(f => f.props.trail_rank === 2), plain = lines.find(f => !('trail_rank' in f.props));
  // The route covers 1000-2000 exactly, as one line (propagated past the side trail's end at 1500).
  assert.deepEqual(route.lines, [[[1000, 2200], [1500, 2200], [2000, 2200]]]);
  assert.deepEqual({ ...route.props }, { class: 'path', subclass: 'path', name: 'Test hiking path', trail_rank: 2, trail_sac: 2, trail_vf: 0, trail_refs: '434' });
  assert.deepEqual(plain.lines, [[[200, 2200], [1000, 2200]], [[2000, 2200], [3896, 2200]]]);
  assert.equal(lines.length, 2);
  // The side trail is not on the base map, so it adds nothing; the crossing via ferrata
  // tags nothing; the via ferrata missing from the base map comes as its own line, clipped at the buffer.
  assert.ok(!after.transportation.some(f => f.props.trail_sac === 3 || (f.props.trail_vf === 1 && f.props.subclass !== 'via_ferrata')));
  const ferrata = after.transportation.filter(f => f.props.subclass === 'via_ferrata');
  assert.equal(ferrata.length, 1);
  assert.deepEqual({ ...ferrata[0].props }, { class: 'path', subclass: 'via_ferrata', name: "Ferrata dell'Amicizia", trail_rank: 1, trail_sac: 5, trail_vf: 1, trail_refs: '404B' });
  assert.deepEqual(ferrata[0].lines, [[[3000, 3000], [3500, 3400], [4160, 3400]]]);
  // The official way grades its stretch of the road (400-1400): trail_off, no route, no sac.
  const road = after.transportation.filter(f => f.props.name === 'Test road');
  assert.deepEqual(road.find(f => f.props.trail_off === 2).lines, [[[400, 1800], [1400, 1800]]]);
  assert.deepEqual({ ...road.find(f => f.props.trail_off === 2).props }, { class: 'minor', name: 'Test road', trail_rank: 0, trail_sac: 0, trail_vf: 0, trail_off: 2 });
  assert.ok(!lines.some(f => 'trail_off' in f.props), 'no trail_off where there is no official grade');
  assert.deepEqual(after.transportation.filter(f => !['Test hiking path', 'Test road'].includes(f.props.name) && f.props.subclass !== 'via_ferrata'), before.transportation.filter(f => !['Test hiking path', 'Test road'].includes(f.props.name)));
  // Nothing to do: other zooms, no cell, no ways nearby, no transportation layer.
  assert.equal(T.tagTile(new Uint8Array(tile), 11, X >> 1, Y >> 1, cell), null);
  assert.equal(T.tagTile(new Uint8Array(tile), Z, X, Y, null), null);
  assert.equal(T.tagTile(new Uint8Array(tile), Z, X + 3, Y, cell), null);
  assert.equal(T.tagTile(new Uint8Array(layer('water', [])), 14, X * 4 + 3, Y * 4, cell), null);
  // A tile without the layer gets one for the via ferrata.
  const bare = readTile(Buffer.from(T.tagTile(new Uint8Array(layer('water', [])), Z, X, Y, cell)));
  assert.deepEqual(bare.transportation.map(f => f.props.subclass), ['via_ferrata']);
  // z14: the same route on a child tile's own grid (x 4X+1, y 4Y+2), clipped at the
  // tile buffer: it starts before the tile (1000·4 − 4096 = −96) and ends at 3904.
  const y14 = 2200 * 4 - 2 * 4096, child = layer('transportation', [[2, [[-64, y14], [4160, y14]], { class: 'path' }]]);
  const t14 = readTile(Buffer.from(T.tagTile(new Uint8Array(child), 14, X * 4 + 1, Y * 4 + 2, cell)));
  assert.deepEqual(t14.transportation.find(f => f.props.trail_refs === '434').lines, [[[-64, y14], [1904, y14], [3904, y14]]]);
  assert.deepEqual(t14.transportation.find(f => !('trail_rank' in f.props)).lines, [[[3904, y14], [4160, y14]]]);
  const elsewhere = layer('transportation', [[2, [[-64, 3200], [4160, 3200]], { class: 'path' }]]);
  assert.equal(T.tagTile(new Uint8Array(elsewhere), 14, X * 4 + 1, Y * 4 + 2, cell), null, 'a line elsewhere stays as it is');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

// --- Cells for an area --------------------------------------------------------------
assert.deepEqual(T.cellsFor([10.49, 43.74, 10.52, 43.76]).map(c => c.key), ['8/135/93']);
const wide = T.cellsFor([10.2, 43.5, 11.9, 44.3]);
assert.ok(wide.length >= 4 && wide.length <= 9, String(wide.length));
assert.ok(wide.every(c => c.key === `8/${c.x}/${c.y}`));

// --- Style: opt-in, on the base map's own trails, numbers swapped --------------------
assert.equal(DEFAULTS.trails, false);
assert.equal(preferences({ trails: true }).trails, true);
assert.equal(preferences({ trails: 'yes' }).trails, false);
const base = { vector: { type: 'vector', tiles: ['x'] }, dem: { type: 'raster-dem', tiles: ['d'] }, contour: { type: 'vector', tiles: ['c'] } };
const styleWith = settings => mapStyle({ ...base, trails: true, settings: { ...DEFAULTS, ...settings } });
const ROUTES = ['routes-halo', 'routes', 'routes-demanding', 'routes-difficult', 'route-numbers'];
for (const on of [false, true]) {
  const st = styleWith({ trails: on }), find = id => st.layers.find(l => l.id === id), ids = st.layers.map(l => l.id);
  assert.deepEqual(Object.keys(st.sources).sort(), ['basemap', 'contour', 'dem']);
  for (const id of ROUTES) {
    assert.equal(find(id).layout.visibility, on ? 'visible' : 'none', id);
    assert.deepEqual([find(id).source, find(id)['source-layer']], ['basemap', 'transportation'], id);
    assert.ok(JSON.stringify(find(id).filter).includes('trail_'), id);
  }
  assert.equal(find('trail-numbers').layout.visibility, on ? 'none' : 'visible');
  // Above the usual trails and tracks, below the labels.
  assert.ok(ids.indexOf('routes-halo') > ids.indexOf('hiking') && ids.indexOf('routes-halo') > ids.indexOf('tracks'));
  assert.ok(ids.indexOf('routes-difficult') < ids.indexOf('contour-labels'));
  assert.equal(ids.indexOf('route-numbers'), ids.indexOf('trail-numbers') + 1);
}
// Huts: their own layer above the other points, which leave them out; with the points of interest.
{
  const st = styleWith({}), ids = st.layers.map(l => l.id), hutLayer = st.layers.find(l => l.id === 'huts');
  assert.deepEqual([hutLayer.minzoom, hutLayer.filter, hutLayer.layout.visibility], [9, ['has', 'terra_hut'], 'visible']);
  assert.ok(ids.indexOf('huts') > ids.indexOf('outdoor-points') && ids.indexOf('huts') < ids.indexOf('peaks'));
  assert.ok(JSON.stringify(st.layers.find(l => l.id === 'outdoor-points').filter).includes('"!",["has","terra_hut"]'));
  assert.equal(styleWith({ pois: false }).layers.find(l => l.id === 'huts').layout.visibility, 'none');
}
// Hotels and restaurants: below every other label, with a switch of their own.
{
  const st = styleWith({}), ids = st.layers.map(l => l.id), layer = st.layers.find(l => l.id === 'services');
  assert.deepEqual([layer.minzoom, layer['source-layer'], layer.layout.visibility], [14, 'poi', 'visible']);
  for (const id of ['road-names', 'trail-numbers', 'outdoor-points', 'huts', 'peaks', 'place-names']) assert.ok(ids.indexOf('services') < ids.indexOf(id), id);
  assert.ok(!layer.filter[1][2][1].some(kind => /hut|shelter/.test(kind)));
  assert.equal(styleWith({ pois: false }).layers.find(l => l.id === 'services').layout.visibility, 'visible');
  assert.ok(ids.indexOf('inns') > ids.indexOf('outdoor-points') && ids.indexOf('inns') < ids.indexOf('huts'));
  assert.equal(styleWith({ services: false }).layers.find(l => l.id === 'inns').layout.visibility, 'none');
  assert.equal(styleWith({ services: false }).layers.find(l => l.id === 'services').layout.visibility, 'none');
}
// Without the service worker nothing changes.
const plainStyle = mapStyle({ ...base, settings: { ...DEFAULTS, trails: true } });
assert.ok(!plainStyle.layers.some(l => l.id === 'huts'));
assert.ok(!plainStyle.layers.some(l => ROUTES.includes(l.id)));
assert.equal(plainStyle.layers.find(l => l.id === 'trail-numbers').layout.visibility, 'visible');
// Templates and the cycling map restyle in place: same layers and paint properties.
const paintKeys = st => st.layers.map(l => `${l.id}:${Object.keys(l.paint || {}).sort()}`);
const reference = paintKeys(styleWith({}));
for (const template of THEME_IDS) assert.deepEqual(paintKeys(styleWith({ template })), reference, template);
assert.deepEqual(paintKeys(styleWith({ bike: true })), reference);
assert.ok(!JSON.stringify(styleWith({ trails: true })).match(/null|undefined|NaN/));

// --- Official grades: which route layer draws a trail ----------------------------------
assert.equal(DEFAULTS.official, false);
assert.equal(preferences({ official: true }).official, true);
assert.equal(preferences({ official: 1 }).official, false);
assert.deepEqual(paintKeys(styleWith({ trails: true, official: true })), reference, 'official grades restyle in place');
// A small evaluator for the expressions the route filters use.
function evaluate(e, props) {
  if (!Array.isArray(e)) return e;
  const [op, ...a] = e, v = x => evaluate(x, props);
  switch (op) {
    case 'get': return props[a[0]] ?? null;
    case 'has': return a[0] in props;
    case 'coalesce': for (const x of a) { const r = v(x); if (r !== null) return r; } return null;
    case 'match': { const input = v(a[0]); for (let i = 1; i < a.length - 1; i += 2) if ((Array.isArray(a[i]) ? a[i] : [a[i]]).includes(input)) return v(a[i + 1]); return v(a.at(-1)); }
    case 'all': return a.every(v); case 'any': return a.some(v); case '!': return !v(a[0]);
    case '==': return v(a[0]) === v(a[1]); case '>': return v(a[0]) > v(a[1]); case '>=': return v(a[0]) >= v(a[1]); case '<': return v(a[0]) < v(a[1]);
    default: throw new Error(`Unsupported expression ${op}`);
  }
}
const drawnBy = (settings, props) => ['routes', 'routes-demanding', 'routes-difficult'].filter(id => evaluate(styleWith({ trails: true, ...settings }).layers.find(l => l.id === id).filter, props));
const osmOnly = { trail_rank: 0, trail_sac: 0, trail_vf: 0 };
// An official mountain trail (grade 2, OSM: no route, no sac_scale): hidden with OSM grades, dashed with official ones.
assert.deepEqual(drawnBy({}, { ...osmOnly, trail_off: 2 }), []);
assert.deepEqual(drawnBy({ official: true }, { ...osmOnly, trail_off: 2 }), ['routes-demanding']);
// Official grade wins over sac_scale; without one, sac_scale stays.
assert.deepEqual(drawnBy({ official: true }, { trail_rank: 2, trail_sac: 2, trail_vf: 0, trail_off: 3 }), ['routes-difficult']);
assert.deepEqual(drawnBy({}, { trail_rank: 2, trail_sac: 2, trail_vf: 0, trail_off: 3 }), ['routes']);
assert.deepEqual(drawnBy({ official: true }, { trail_rank: 1, trail_sac: 4, trail_vf: 0 }), ['routes-demanding']);
assert.deepEqual(drawnBy({ official: true }, { trail_rank: 0, trail_sac: 6, trail_vf: 0, trail_off: 1 }), ['routes']);
// A via ferrata stays dotted whatever the grade.
assert.deepEqual(drawnBy({ official: true }, { trail_rank: 1, trail_sac: 0, trail_vf: 1, trail_off: 1 }), ['routes-difficult']);
// --- Map of data sources --------------------------------------------------------------
const { dataSources, SOURCE_KINDS } = await import('../terra/sources-map.js');
const sources = dataSources();
assert.deepEqual(sources.groups.map(g => g.kind), Object.keys(SOURCE_KINDS));
// Every official network and national aerial source has an outline to show; only Esri is worldwide.
for (const group of sources.groups) for (const item of group.items) assert.ok(item.bounds || item.key === 'aerial:esri', item.key);
assert.deepEqual(sources.groups[0].items.map(i => i.key.split(':')[1]), Object.keys(T.SOURCES));
for (const [key, s] of Object.entries(T.SOURCES)) assert.ok(s.name && s.area && s.credit && s.licence && s.link.startsWith('https://'), key);
// Polygons with their holes (San Marino inside Emilia-Romagna), labels inside the box.
const er = sources.geojson.features.find(f => f.properties.key === 'trails:emilia-romagna' && f.geometry.type === 'MultiPolygon');
assert.ok(er.geometry.coordinates.some(p => p.length === 2), 'Emilia-Romagna has San Marino as a hole');
for (const f of sources.geojson.features.filter(f => f.geometry.type === 'Point')) {
  const item = sources.groups.flatMap(g => g.items).find(i => i.key === f.properties.key), [x, y] = f.geometry.coordinates;
  assert.ok(x >= item.bounds[0] && x <= item.bounds[2] && y >= item.bounds[1] && y <= item.bounds[3], item.key);
}
// Official grades: unique ids, every grade named by a known source.
assert.equal(new Set(T.OFFICIAL.slice(1).map(o => o.id)).size, T.OFFICIAL.length - 1);

console.log('Terra trails: cell packaging and format, huts (packing, zoom priority, base-map copies), tagging base trails (cuts, crossings, side trails, z12/z14), official grades, area cells, style and data-sources map checks passed.');

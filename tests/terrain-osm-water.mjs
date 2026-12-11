// OpenStreetMap water outlines (js/terrainosmwater.js): the vector-tile
// reader keeps the `water` layer's areas (not tunnels or intermittent ones),
// and the rasteriser gives each grid texel its covered share: exact areas,
// holes, overlaps counted once, tiles abutting without double coverage.
import assert from 'node:assert/strict';
import { decodeWater, rasterizeWaterTile, localXY, osmWaterTiles } from '../js/terrainosmwater.js';
import { destination } from '../js/terrainmodel.js';

// --- A tiny Mapbox Vector Tile writer --------------------------------------
const varint = n => { const out = []; while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
const field = (n, wire, bytes) => [...varint(n << 3 | wire), ...(wire === 2 ? varint(bytes.length) : []), ...bytes];
const zig = n => (n << 1) ^ (n >> 31);
const str = s => [...new TextEncoder().encode(s)];
// rings: [[x0, y0, …]] in tile units (y down); one MoveTo, LineTos, ClosePath each.
function geometry(rings) {
  const out = []; let x = 0, y = 0;
  for (const r of rings) {
    out.push(1 << 3 | 1, zig(r[0] - x), zig(r[1] - y)); x = r[0]; y = r[1];
    out.push((r.length / 2 - 1) << 3 | 2);
    for (let i = 2; i < r.length; i += 2) { out.push(zig(r[i] - x), zig(r[i + 1] - y)); x = r[i]; y = r[i + 1]; }
    out.push(1 << 3 | 7);
  }
  return out;
}
function tile(layers) {
  const bytes = [];
  for (const { name, features } of layers) {
    const keys = [], values = [], layer = [...field(15, 0, varint(2)), ...field(1, 2, str(name))];
    for (const f of features) {
      const tags = [];
      for (const [k, v] of Object.entries(f.props || {})) {
        if (!keys.includes(k)) keys.push(k);
        const key = JSON.stringify(v); let i = values.findIndex(x => JSON.stringify(x) === key); if (i < 0) { values.push(v); i = values.length - 1; }
        tags.push(keys.indexOf(k), i);
      }
      const packed = list => list.flatMap(varint);
      layer.push(...field(2, 2, [...field(2, 2, packed(tags)), ...field(3, 0, varint(f.type ?? 3)), ...field(4, 2, packed(geometry(f.rings)))]));
    }
    for (const k of keys) layer.push(...field(3, 2, str(k)));
    for (const v of values) layer.push(...field(4, 2, typeof v === 'string' ? field(1, 2, str(v)) : field(5, 0, varint(v))));
    layer.push(...field(5, 0, varint(4096)));
    bytes.push(...field(3, 2, layer));
  }
  return new Uint8Array(bytes);
}
// Clockwise in tile coordinates (y down): MVT exterior rings.
const square = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1];
const hole = (x0, y0, x1, y1) => [x0, y0, x0, y1, x1, y1, x1, y0];

const decoded = decodeWater(tile([
  { name: 'transportation', features: [{ type: 2, rings: [[0, 0, 100, 100]] }] },
  { name: 'water', features: [
    { props: { class: 'lake' }, rings: [square(0, 0, 2048, 4096), hole(512, 1024, 1024, 2048)] },
    { props: { class: 'river', brunnel: 'tunnel' }, rings: [square(3000, 0, 3500, 4096)] },
    { props: { class: 'river', intermittent: 1 }, rings: [square(3600, 0, 3700, 4096)] },
    // Overlaps the lake and reaches into the tile's buffer beyond 4096.
    { props: { class: 'river' }, rings: [square(1536, 0, 4300, 1024)] },
  ] },
]));
assert.equal(decoded.extent, 4096);
assert.deepEqual(decoded.features.map(f => f.props.class), ['lake', 'river'], 'Tunnels and intermittent water are left out');
assert.equal(decoded.features[0].rings.length, 2, 'A lake keeps its hole');

// localXY inverts destination().
const place = [45.88, 10.86];
for (const [az, d] of [[0, 1000], [90, 2500], [233, 12000]]) {
  const [lat, lon] = destination(place[0], place[1], az, d), [x, y] = localXY(place, lat, lon);
  assert.ok(Math.abs(x - d * Math.sin(az * Math.PI / 180)) < 1e-3 && Math.abs(y - d * Math.cos(az * Math.PI / 180)) < 1e-3, `localXY(${az}°, ${d} m)`);
}

// Rasterise that z14 tile into a grid centred on it, a little wider than it.
const z = 14, n = 2 ** z, tx = Math.floor((place[1] + 180) / 360 * n), ty = Math.floor((1 - Math.asinh(Math.tan(place[0] * Math.PI / 180)) / Math.PI) / 2 * n);
const corner = (u, v) => { const lon = (tx + u) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + v) / n))) * 180 / Math.PI; return [lat, lon]; };
const centre = corner(0.5, 0.5), size = 256, extent = 1200, cell = 2 * extent / size;
const coverage = new Float32Array(size * size);
rasterizeWaterTile(coverage, { place: centre, extent, size }, { z, x: tx, y: ty }, decoded);
const area = coverage.reduce((s, v) => s + v, 0) * cell * cell;
// Expected: the lake's left half minus its hole, plus the river's part
// inside the tile and outside the lake, in metres (tile ≈ square here).
const [a, b] = [corner(0, 0), corner(1, 1)].map(c => localXY(centre, ...c)), w = b[0] - a[0], h = a[1] - b[1];
const expected = w * h * (0.5 - 0.125 * 0.25 + (4096 - 2048) / 4096 * 0.25);
assert.ok(Math.abs(area - expected) / expected < 0.01, `Covered area ${area.toFixed(0)} m² vs ${expected.toFixed(0)} m²`);
assert.ok(coverage.every(v => v <= 1 + 1e-6), 'Overlapping areas count once');
// A texel inside the hole is dry; one inside the lake is wet; one past the
// tile's east edge (the river's buffer part) is dry.
const texel = (u, v) => { const [x, y] = localXY(centre, ...corner(u, v)); return coverage[Math.floor((y + extent) / cell) * size + Math.floor((x + extent) / cell)]; };
assert.equal(texel(0.19, 0.37), 0); assert.ok(Math.abs(texel(0.1, 0.8) - 1) < 1e-6); assert.equal(texel(1.02, 0.1), 0);
// An edge's texel holds its covered share.
const edge = coverage.filter(v => v > 0.05 && v < 0.95).length;
assert.ok(edge > 50, 'Edge texels are partly covered (antialiased)');

// Tiles of a ring's square.
const tiles = osmWaterTiles(place, 4000, 13);
assert.ok(tiles.length >= 9 && tiles.length <= 20, `${tiles.length} z13 tiles for ±4 km`);
console.log('OSM water: tile reader (water layer, holes, no tunnels or intermittent water), exact antialiased coverage, tiles clipped to their own square');

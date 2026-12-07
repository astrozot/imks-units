// Signed hiking routes and trail difficulty: Terra's own trail cells, built from
// OpenStreetMap by tools/trails (route membership, sac_scale, via ferrata, which
// the OpenFreeMap tiles lack). Optional: wherever a cell is missing (outside the
// built area, offline without a saved area, a failed download) the map simply
// shows its usual trails.
// A plain script (no import/export) so the service worker can importScripts it;
// modules import it for its side effect and read globalThis.TerraTrails.
(() => {
  // Hosted by workers/trails-static. The version folder changes only when the
  // cell format or the layer's attributes change, not on monthly rebuilds.
  const BASE = 'https://terra-trails.marco-lombardi.workers.dev/v1/';
  // Tiles exist at z12 only (MapLibre overzooms them); one cell file holds the
  // 16 × 16 z12 tiles of one z8 tile.
  const ZOOM = 12, CELL_ZOOM = 8, SHIFT = ZOOM - CELL_ZOOM, SIDE = 1 << SHIFT;
  const MAX_CELL_BYTES = 8_000_000;

  const cellOf = (x, y) => ({ x: x >> SHIFT, y: y >> SHIFT });
  const cellKey = (x, y) => `${CELL_ZOOM}/${x}/${y}`;
  const cellUrl = (x, y, base = BASE) => `${base}${x}-${y}.trl`;

  // z8 cells covering [west, south, east, north].
  function cellsFor(bounds) {
    const n = 2 ** CELL_ZOOM, clampY = v => Math.min(n - 1, Math.max(0, Math.floor(v)));
    const tx = lon => Math.floor((lon + 180) / 360 * n);
    const ty = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
    const cells = [];
    for (let y = clampY(ty(bounds[3])); y <= clampY(ty(bounds[1])); y++)
      for (let x = tx(bounds[0]); x <= tx(bounds[2]); x++) cells.push({ x: (x % n + n) % n, y, key: cellKey((x % n + n) % n, y) });
    return cells;
  }

  // Cell file "TRL1": magic, uint16 count, count × (uint8 dx, uint8 dy, uint32
  // offset, uint32 length), then gzipped MVT tiles. Little endian. Returns a Map
  // from dx + 16·dy to the gzipped tile; throws on anything malformed.
  function parseCell(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 6 || buffer.byteLength > MAX_CELL_BYTES) throw new Error('Invalid trail cell');
    const view = new DataView(buffer), bytes = new Uint8Array(buffer);
    if (bytes[0] !== 84 || bytes[1] !== 82 || bytes[2] !== 76 || bytes[3] !== 49) throw new Error('Invalid trail cell');
    const count = view.getUint16(4, true), tiles = new Map();
    if (count > SIDE * SIDE || 6 + count * 10 > buffer.byteLength) throw new Error('Invalid trail cell');
    for (let i = 0; i < count; i++) {
      const p = 6 + i * 10, dx = view.getUint8(p), dy = view.getUint8(p + 1), offset = view.getUint32(p + 2, true), length = view.getUint32(p + 6, true);
      if (dx >= SIDE || dy >= SIDE || offset < 6 + count * 10 || offset + length > buffer.byteLength) throw new Error('Invalid trail cell');
      tiles.set(dx + dy * SIDE, new Uint8Array(buffer, offset, length));
    }
    return tiles;
  }
  const tileIn = (tiles, x, y) => tiles.get((x & (SIDE - 1)) + (y & (SIDE - 1)) * SIDE) || null;
  const gunzip = bytes => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

  globalThis.TerraTrails = Object.freeze({ BASE, ZOOM, CELL_ZOOM, MAX_CELL_BYTES, cellOf, cellKey, cellUrl, cellsFor, parseCell, tileIn, gunzip });
})();

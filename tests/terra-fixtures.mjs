// Synthetic geography, never presented as a real map. Minimal PMTiles/MVT
// writers keep this integration fixture independent of production rendering.
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import positionRelay, { Share, Group, Invite } from '../workers/terra-share/index.js';
const context = vm.createContext({ TextDecoder, TextEncoder, console, Blob, Response, DecompressionStream });
vm.runInContext(fs.readFileSync(new URL('../terra/vendor/pmtiles.js', import.meta.url), 'utf8'), context);
const tileId = context.pmtiles.zxyToTileId;
const varint = value => { const out = []; do { const byte = value % 128; value = Math.floor(value / 128); out.push(byte | (value ? 128 : 0)); } while (value); return Buffer.from(out); };
const join = (...parts) => Buffer.concat(parts.flat());
const field = (tag, value) => typeof value === 'number' ? join(varint(tag * 8), varint(value)) : join(varint(tag * 8 + 2), varint(value.length), value);
const zigzag = n => n >= 0 ? n * 2 : -n * 2 - 1;
export function layer(name, items) {
  const keys = [], values = [], features = [];
  for (const [type, points, tags] of items) {
    const indexes = [];
    for (const [key, value] of Object.entries(tags)) { let k = keys.indexOf(key); if (k < 0) k = keys.push(key) - 1; let v = values.indexOf(value); if (v < 0) v = values.push(value) - 1; indexes.push(k, v); }
    let x = 0, y = 0; const geometry = [];
    points.forEach(([px, py], i) => { if (!i) geometry.push(9); else if (i === 1) geometry.push(((points.length - 1) << 3) | 2); geometry.push(zigzag(px - x), zigzag(py - y)); x = px; y = py; });
    if (type === 3) geometry.push(15);
    features.push(field(2, join(field(1, features.length + 1), field(2, join(indexes.map(varint))), field(3, type), field(4, join(geometry.map(varint))))));
  }
  return field(3, join(field(15, 2), field(1, Buffer.from(name)), features, keys.map(k => field(3, Buffer.from(k))), values.map(v => field(4, typeof v === 'number' ? field(5, v) : field(1, Buffer.from(v)))), field(5, 4096)));
}
function archive(tiles, type, bounds, metadata) {
  tiles = tiles.map(([z, x, y, data]) => ({ z, id: tileId(z, x, y), data })).sort((a, b) => a.id - b.id);
  let previous = 0;
  const directory = join(varint(tiles.length), tiles.map(t => { const delta = t.id - previous; previous = t.id; return varint(delta); }), tiles.map(() => varint(1)), tiles.map(t => varint(t.data.length)), tiles.map((_, i) => varint(i ? 0 : 1)));
  const json = Buffer.from(JSON.stringify(metadata)), header = Buffer.alloc(127);
  header.write('PMTiles', 0); header[7] = 3;
  for (const [offset, value] of [[8, 127], [16, directory.length], [24, 127 + directory.length], [32, json.length], [40, 127 + directory.length + json.length], [48, 0], [56, 127 + directory.length + json.length], [64, tiles.reduce((a, t) => a + t.data.length, 0)], [72, tiles.length], [80, tiles.length], [88, tiles.length]]) header.writeBigUInt64LE(BigInt(value), offset);
  header[96] = 1; header[97] = 1; header[98] = 1; header[99] = type;
  header[100] = Math.min(...tiles.map(t => t.z)); header[101] = Math.max(...tiles.map(t => t.z));
  bounds.forEach((v, i) => header.writeInt32LE(Math.round(v * 1e7), 102 + i * 4));
  header[118] = header[101]; header.writeInt32LE(Math.round((bounds[0] + bounds[2]) / 2 * 1e7), 119); header.writeInt32LE(Math.round((bounds[1] + bounds[3]) / 2 * 1e7), 123);
  return join(header, directory, json, tiles.map(t => t.data));
}
function crc32(data) { let crc = -1; for (const byte of data) { crc ^= byte; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); } return (crc ^ -1) >>> 0; }
function png() {
  const chunk = (name, data) => { const type = Buffer.from(name), n = Buffer.alloc(4), crc = Buffer.alloc(4); n.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(join(type, data))); return join(n, type, data, crc); };
  const header = Buffer.alloc(13); header.writeUInt32BE(512); header.writeUInt32BE(512, 4); header[8] = 8; header[9] = 2;
  const pixels = Buffer.alloc(512 * (512 * 3 + 1));
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const value = 32768 + 700 + Math.round(220 * Math.sin(x / 120) * Math.sin(y / 120));
    const offset = y * 1537 + 1 + x * 3; pixels[offset] = value >> 8; pixels[offset + 1] = value & 255;
  }
  return join(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(pixels)), chunk('IEND', Buffer.alloc(0)));
}
export function fixtures(vectorOverride) {
  const z = 12, x = Math.floor((10.84 + 180) / 360 * 2 ** z), y = Math.floor((1 - Math.asinh(Math.tan(45.89 * Math.PI / 180)) / Math.PI) / 2 * 2 ** z);
  const lon = x => x / 2 ** z * 360 - 180, lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
  const bounds = [lon(x) + .002, lat(y + 1) + .002, lon(x + 1) - .002, lat(y) - .002];
  const tile = vectorOverride || join(
    layer('landcover', [[3, [[0, 0], [4096, 0], [4096, 4096], [0, 4096]], { class: 'wood' }]]),
    layer('water', [[3, [[500, 3000], [1500, 3000], [1500, 3800], [500, 3800]], { class: 'lake' }]]),
    layer('transportation', [
      [2, [[200, 1800], [3896, 1800]], { class: 'minor', brunnel: 'bridge', name: 'Test bridge' }],
      [2, [[200, 2200], [3896, 2200]], { class: 'path', subclass: 'path', surface: 'gravel', name: 'Test hiking path' }],
      [2, [[200, 2500], [3896, 2500]], { class: 'path', subclass: 'cycleway', name: 'Test cycleway' }],
    ]),
    layer('poi', [[1, [[2200, 2000]], { class: 'drinking_water', name: '<img src=x onerror=alert(1)>' }]]),
    layer('place', [[1, [[2100, 1000]], { class: 'village', name: 'Synthetic test region' }]]),
    layer('mountain_peak', [[1, [[1000, 800]], { name: 'Test peak', ele: 900 }]]),
  );
  const dem = [], image = png();
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) dem.push([z, x + dx, y + dy, image]);
  return { vectorTile: tile, demTile: image, base: archive([[z, x, y, tile]], 1, bounds, { vector_layers: ['landcover', 'water', 'transportation', 'poi', 'place', 'mountain_peak'].map(id => ({ id, fields: {} })), attribution: 'Synthetic test data' }), dem: archive(dem, 2, [lon(x - 2), lat(y + 3), lon(x + 3), lat(y - 2)], { encoding: 'terrarium' }), bounds };
}

// Trail way records as tools/trails/TrailsProfile.java writes them, for
// ways given as z14-unit node lists ({ id, rank, sac, vf, refs, nodes, own, name };
// own: a highway=via_ferrata way, which carries all its nodes).
export function trailWays(ways) {
  const parts = [], int = v => { const b = Buffer.alloc(4); b.writeInt32BE(v); parts.push(b); };
  for (const { id, rank = 0, sac = 0, vf = 0, refs = '', nodes, own = false, name = '', off = 0 } of ways) {
    const head = Buffer.alloc(13); head.writeBigInt64BE(BigInt(id)); head[8] = rank; head[9] = sac; head[10] = vf; head[11] = own ? 1 : 0; head[12] = off; parts.push(head);
    for (const value of [refs, own ? name : '']) { const text = Buffer.from(value), length = Buffer.alloc(2); length.writeUInt16BE(text.length); parts.push(length, text); }
    const n = nodes.length; int(n);
    for (const i of [0, n - 1]) { int(nodes[i][0]); int(nodes[i][1]); }
    if (n > 2) for (const i of [1, n - 2]) { int(nodes[i][0]); int(nodes[i][1]); }
    const witnesses = new Map();
    for (let i = 1; i < n - 1; i++) { const tile = `${nodes[i][0] >> 12},${nodes[i][1] >> 12}`, best = witnesses.get(tile); if (best === undefined || Math.abs(i - (n - 1) / 2) < Math.abs(best - (n - 1) / 2)) witnesses.set(tile, i); }
    int(witnesses.size);
    for (const i of witnesses.values()) { int(nodes[i][0]); int(nodes[i][1]); int(nodes[i + 1][0]); int(nodes[i + 1][1]); }
    if (own) for (const [x, y] of nodes) { int(x); int(y); }
  }
  return Buffer.concat(parts);
}

// The relay for shared positions (workers/terra-share) with its storage in
// memory: fetch(request), the objects by id (shares; groups; invites), and
// alarms() for those due.
export function shareRelay() {
  const spaces = [Share, Group, Invite].map(space), [objects, groups, invites] = spaces.map(s => s.objects);
  const env = { ALLOWED_ORIGINS: 'https://astrozot.github.io', SHARES: spaces[0], GROUPS: spaces[1], INVITES: spaces[2] };
  return {
    objects, groups, invites, fetch: request => positionRelay.fetch(request, env),
    async alarms() { for (const o of [objects, groups, invites].flatMap(m => [...m.values()])) if (o.alarm !== null && o.alarm <= Date.now()) { o.alarm = null; await o.share.alarm(); } },
  };
}
function space(Kind) {
  const objects = new Map();
  const object = id => {
    if (!objects.has(id)) {
      const data = new Map(), o = { data, alarm: null };
      o.share = new Kind({ storage: { get: async k => structuredClone(data.get(k)), delete: async k => data.delete(k), list: async ({ prefix }) => new Map([...data].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => a < b ? -1 : 1)), put: async (k, v) => { data.set(k, structuredClone(v)); }, deleteAll: async () => data.clear(), getAlarm: async () => o.alarm, setAlarm: async t => { o.alarm = t; }, deleteAlarm: async () => { o.alarm = null; } } });
      objects.set(id, o);
    }
    return objects.get(id);
  };
  return { objects, idFromName: id => id, get: id => ({ fetch: (url, options) => object(id).share.fetch(new Request(url, options)) }) };
}

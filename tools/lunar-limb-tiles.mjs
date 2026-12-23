// The Moon's limb at 1/32° for contacts (js/lunarlimbtiles.js), as tiles of
// the band that can be on the limb, from LOLA's LDEM_128 (public domain):
//
//   curl -O https://imbrium.mit.edu/DATA/LOLA_GDR/CYLINDRICAL/JP2/LDEM_128.JP2
//   opj_decompress -i LDEM_128.JP2 -o ldem128.rawl     (OpenJPEG; 2.1 GB)
//   node tools/lunar-limb-tiles.mjs ldem128.rawl
//
// (The JP2 starts at −180°; the IMG file of the same map starts at 0°: add
// --from-zero for it.) Writes data/lunar-limb/*.bin, named after their
// contents, removes those no longer listed, and js/lunarlimbindex.js.
//
// A tile is 7.5° of latitude by 7.5° × m of longitude (m grows towards the
// poles: TILE_FACTORS), 240 × 240 means of the map with a border of one
// sample, so that bilinear interpolation needs one tile. Heights in 5 m
// steps above 1737.4 km (2.5 m is 0.0014″, a few thousandths of a second),
// the difference from the plane through the left, upper and upper-left
// neighbours, zigzag, low bytes then high bytes, zlib.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { TILE_ROWS, TILE_SIZE, TILE_STEP_M, tileFactor } from '../js/lunarlimbtiles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 46080, H = 23040, K = 4, RAD = Math.PI / 180;
// The points under the observer (the librations, the topocentric one
// included) and how far from 90° of them a ridge can still be the outline.
const LIBRATION = [9, 8], DEPTH = 7;
const subpoints = [[0, 0]];
for (let a = 0; a < 360; a += 10) subpoints.push([LIBRATION[0] * Math.cos(a * RAD), LIBRATION[1] * Math.sin(a * RAD)]);
const vec = (lon, lat) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const views = subpoints.map(([lon, lat]) => vec(lon, lat));
const inBand = (lon0, lon1, lat0, lat1) => {
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const p = vec(lon0 + (lon1 - lon0) * i / 8, lat0 + (lat1 - lat0) * j / 8);
    let low = 1, high = -1;
    for (const v of views) { const d = p[0] * v[0] + p[1] * v[1] + p[2] * v[2]; low = Math.min(low, d); high = Math.max(high, d); }
    // the subpoints between those sampled cover every value from low to high
    if (low <= Math.sin(DEPTH * RAD) && high >= -Math.sin(DEPTH * RAD)) return true;
  }
  return false;
};

export function encodeTile(q, side) {
  const n = side * side, low = Buffer.alloc(2 * n);
  for (let y = 0, i = 0; y < side; y++) for (let x = 0; x < side; x++, i++) {
    const left = x ? q[i - 1] : 0, up = y ? q[i - side] : 0, corner = x && y ? q[i - side - 1] : 0;
    const d = q[i] - (x && y ? left + up - corner : left + up), z = d < 0 ? -2 * d - 1 : 2 * d;
    if (z > 65535) throw new Error('Height step out of range');
    low[i] = z & 255; low[n + i] = z >> 8;
  }
  return zlib.deflateSync(low, { level: 9 });
}

function main() {
  const [file] = process.argv.slice(2).filter((a) => !a.startsWith('--')), shift = process.argv.includes('--from-zero') ? W / 2 : 0;
  if (!file || fs.statSync(file).size !== W * H * 2) throw new Error('Usage: node tools/lunar-limb-tiles.mjs ldem128.rawl [--from-zero]');
  const fd = fs.openSync(file), out = path.join(ROOT, 'data/lunar-limb'), side = TILE_SIZE + 2, index = {}, keep = new Set();
  fs.mkdirSync(out, { recursive: true });
  let bytes = 0;
  for (let r = 0; r < TILE_ROWS; r++) {
    const m = tileFactor(r), cols = 2 * TILE_ROWS / m, lat1 = 90 - r * 180 / TILE_ROWS, lat0 = lat1 - 180 / TILE_ROWS, span = 360 / cols;
    // the rows of this strip and one above and below (repeated at a pole)
    const strip = [];
    for (let y = -1; y <= TILE_SIZE; y++) {
      const line = Math.max(0, Math.min(H / K - 1, r * TILE_SIZE + y)), raw = Buffer.alloc(W * 2 * K), sums = new Float64Array(W / K / m);
      fs.readSync(fd, raw, 0, raw.length, line * K * W * 2);
      const v = new Int16Array(raw.buffer, raw.byteOffset, W * K);
      for (let j = 0; j < K; j++) for (let x = 0; x < W; x++) sums[Math.floor(x / (K * m))] += v[j * W + (x + shift) % W];
      strip.push(sums.map((s) => s * 0.5 / (K * K * m)));
    }
    const width = W / K / m;
    for (let c = 0; c < cols; c++) {
      if (!inBand(-180 + c * span, -180 + (c + 1) * span, lat0, lat1)) continue;
      const q = new Int32Array(side * side);
      let top = -Infinity;
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const h = Math.round(strip[y][(c * TILE_SIZE + x - 1 + width) % width] / TILE_STEP_M);
        q[y * side + x] = h; top = Math.max(top, h);
      }
      const body = encodeTile(q, side), hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 32), id = `${r}-${c}`, name = `${id}-${hash.slice(0, 12)}.bin`;
      if (!fs.existsSync(path.join(out, name))) fs.writeFileSync(path.join(out, name), body);
      keep.add(name); index[id] = [body.length, hash, top]; bytes += body.length;
    }
  }
  for (const name of fs.readdirSync(out)) if (name.endsWith('.bin') && !keep.has(name)) fs.unlinkSync(path.join(out, name));
  const lines = Object.entries(index).map(([id, v]) => `  ${JSON.stringify(id)}: ${JSON.stringify(v)},`).join('\n');
  fs.writeFileSync(path.join(ROOT, 'js/lunarlimbindex.js'), `// Written by tools/lunar-limb-tiles.mjs from LOLA's LDEM_128: the tiles of
// data/lunar-limb, "row-column": [bytes, SHA-256 (its first half), highest
// point in 5 m steps].
export const LIMB_TILES = {
${lines}
};
`);
  console.log(JSON.stringify({ tiles: keep.size, bytes, largest: Math.max(...Object.values(index).map((v) => v[0])) }));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

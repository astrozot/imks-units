// Rain radar core (js/radar-core.js): projection, GeoTIFF layout, values and
// colours, motion and extrapolation, the time line. Run: node tests/radar.mjs
// With OPERA_TIFF=<an OPERA DBZH .tiff>, its layout is checked too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as R from '../js/radar-core.js';

// EPSG Guidance Note 7-2, method 9820: ETRS89 / LAEA Europe (GRS 1980).
{
  const project = R.laea({ lat0: 52, lon0: 10, falseEasting: 4321000, falseNorthing: 3210000, f: 1 / 298.257222101 });
  const [E, N] = project(50, 5);
  assert.ok(Math.abs(E - 3962799.45) < .01 && Math.abs(N - 2999718.85) < .01, `LAEA ${E} ${N}`);
  // OPERA's grid: the projection centre (55° N, 10° E) is pixel (1950, 2100).
  const [x, y] = R.operaPixel(55, 10);
  assert.ok(Math.abs(x - 1950) < 1e-6 && Math.abs(y - 2100) < 1e-6);
  // Rome lies inside the grid, south of the centre.
  const [rx, ry] = R.operaPixel(41.9, 12.5);
  assert.ok(rx > 1950 && ry > 3500 && ry < R.OPERA.height, `Rome ${rx} ${ry}`);
  // The lookup lattice matches exact projection within a hundredth of a pixel.
  const z = 7, tx = 68, ty = 47, look = R.operaLookup(z, tx, ty, 0);
  for (const [px, py] of [[0, 0], [100, 37], [255, 255]]) {
    const [ex, ey] = R.operaPixel(R.tileLat(ty * 256 + py + .5, z), R.tileLon(tx * 256 + px + .5, z)), o = (py * 256 + px) * 2;
    assert.ok(Math.abs(look[o] - ex) < .01 && Math.abs(look[o + 1] - ey) < .01, `lookup ${px},${py}`);
  }
  assert.equal(R.operaLevel(7, 45), 0);
  assert.equal(R.operaLevel(4, 50), 2);
}
console.log('Projection: LAEA (EPSG example), OPERA grid and tile lookup passed');

// Values: codes round-trip, the colour scale, Marshall–Palmer.
{
  assert.equal(R.encodeDbz(NaN), R.NO_DATA);
  assert.equal(R.encodeDbz(2), R.DRY);
  for (const d of [5, 17.25, 40, 68.25]) assert.equal(R.decodeDbz(R.encodeDbz(d)), d);
  assert.equal(R.decodeDbz(R.encodeDbz(99)), 68.25);
  assert.deepEqual(R.dbzColor(8), [0, 0, 0, 0]);
  assert.ok(R.dbzColor(30)[3] > 180 && R.dbzColor(13)[3] < R.dbzColor(16)[3]);
  assert.ok(Math.abs(R.rainRate(R.rateDbz(7)) - 7) < 1e-9);
  assert.ok(Math.abs(R.rainRate(23) - 1) < .1, 'about 1 mm/h at 23 dBZ');
  const rgba = new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255]);
  assert.deepEqual([...R.dpcCodes(rgba)], [R.NO_DATA, R.DRY, R.encodeDbz(60), R.encodeDbz(128 / 255 * 60)]);
  assert.deepEqual([...R.operaCodes(new Float32Array([NaN, 1, -9999000, 1, 33, 1]), 2)], [R.DRY, R.NO_DATA, R.encodeDbz(33)]);
  assert.equal(R.colorize(new Uint8Array([R.NO_DATA, R.DRY]))[3], 0);
}
console.log('Values: codes, colours, rain rates, DPC and OPERA decoding passed');

// GeoTIFF: a synthetic tiled float file, and (optionally) a real OPERA file.
{
  const ifdBytes = (entries, next) => {
    const b = Buffer.alloc(2 + entries.length * 12 + 4);
    b.writeUInt16LE(entries.length, 0);
    entries.forEach(([tag, type, n, value], i) => { const o = 2 + i * 12; b.writeUInt16LE(tag, o); b.writeUInt16LE(type, o + 2); b.writeUInt32LE(n, o + 4); type === 3 && n === 1 ? b.writeUInt16LE(value, o + 8) : b.writeUInt32LE(value, o + 8); });
    b.writeUInt32LE(next, b.length - 4);
    return b;
  };
  const header = Buffer.from([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  const entries = [[256, 3, 1, 600], [257, 3, 1, 300], [258, 3, 1, 32], [259, 3, 1, 8], [277, 3, 1, 1], [322, 3, 1, 512], [323, 3, 1, 512], [324, 4, 1, 4096], [325, 4, 1, 100], [339, 3, 1, 3]];
  const ifd = ifdBytes(entries, 0), file = Buffer.concat([header, ifd]);
  const [parsed] = R.parseTiff(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  assert.deepEqual([parsed.width, parsed.height, parsed.tileWidth, parsed.across, parsed.offsets[0], parsed.counts[0], parsed.compression], [600, 300, 512, 2, 4096, 100, 8]);
  // Arrays past the bytes read ask for more.
  const short = Buffer.concat([header, ifdBytes([...entries.slice(0, 7), [324, 4, 2, 5000], [325, 4, 2, 5008], [339, 3, 1, 3]], 0)]);
  assert.throws(() => R.parseTiff(short.buffer.slice(short.byteOffset, short.byteOffset + short.length)), e => e instanceof R.NeedBytes && e.bytes === 5008);
  if (process.env.OPERA_TIFF) {
    const real = fs.readFileSync(process.env.OPERA_TIFF), ifds = R.parseTiff(real.buffer.slice(real.byteOffset, real.byteOffset + real.length));
    assert.equal(ifds[0].width, R.OPERA.width); assert.equal(ifds[0].height, R.OPERA.height); assert.equal(ifds[0].samples, 2);
    assert.ok(ifds.length >= 4);
    const level = ifds[2], k = level.across + 1, raw = zlib.inflateSync(real.subarray(level.offsets[k], level.offsets[k] + level.counts[k]));
    const codes = R.operaCodes(new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4), 2);
    assert.equal(codes.length, 512 * 512);
    console.log('GeoTIFF: real OPERA file layout passed');
  }
}
console.log('GeoTIFF: tiled float layout and partial headers passed');

// Motion: rain cells moved by a known amount are tracked, the smooth field
// fills dry areas, and extrapolation carries the latest field on.
{
  const w = 160, h = 128, field = (ox, oy) => {
    const f = new Float32Array(w * h);
    const cells = [[40, 40, 9, 35], [70, 60, 6, 25], [55, 90, 12, 30], [100, 45, 7, 40], [120, 95, 10, 20]];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0;
      for (const [cx, cy, r, a] of cells) v += a * Math.exp(-((x - cx - ox) ** 2 + (y - cy - oy) ** 2) / (2 * r * r));
      f[y * w + x] = v > 2 ? Math.min(45, v) : 0;
    }
    return f;
  };
  for (const [du, dv] of [[3, -2], [7.5, 4], [-11, 1]]) {
    const flow = R.opticalFlow(field(0, 0), field(du, dv), w, h), smooth = R.smoothFlow(flow, w, h, 8);
    let su = 0, sv = 0, n = 0;
    for (let y = 30; y < 100; y++) for (let x = 30; x < 130; x++) { su += smooth.u[y * w + x]; sv += smooth.v[y * w + x]; n++; }
    assert.ok(Math.abs(su / n - du) < .35 && Math.abs(sv / n - dv) < .35, `flow ${du},${dv}: ${(su / n).toFixed(2)},${(sv / n).toFixed(2)}`);
    // Corners far from any rain still get the motion.
    assert.ok(Math.abs(smooth.u[0] - du) < 1.5 && Math.abs(smooth.v[w * h - 1] - dv) < 1.5, 'filled corners');
  }
  // The forecast recipe: the same motion through its smoothing, and
  // implausible shifts (here 20 px) are not believed.
  {
    const m = R.measureMotion(field(0, 0), field(5, -3), w, h), k = 64 * w + 80;
    assert.ok(Math.abs(m.u[k] - 5) < .5 && Math.abs(m.v[k] + 3) < .5, `measureMotion ${m.u[k]},${m.v[k]}`);
    const jump = R.measureMotion(field(0, 0), field(20, 0), w, h);
    assert.ok(Math.abs(jump.u[k]) < 14, 'no 20-pixel jumps');
  }
  // Nothing moves: no motion.
  const still = R.smoothFlow(R.opticalFlow(field(0, 0), field(0, 0), w, h), w, h, 8);
  assert.ok(Math.max(...still.u.map(Math.abs), ...still.v.map(Math.abs)) < .05);
  // No rain at all: no motion, and no NaN.
  const none = R.smoothFlow(R.opticalFlow(new Float32Array(w * h), new Float32Array(w * h), w, h), w, h, 8);
  assert.ok(none.u.every(x => x === 0) && none.v.every(x => x === 0));
  // Back-trajectories: uniform motion goes straight back; rotation stays on its circle.
  assert.deepEqual(R.traceBack(10, 10, 30, () => [.2, -.1]).map(x => +x.toFixed(9)), [4, 13]);
  const [rx, ry] = R.traceBack(100, 0, 60, (x, y) => [-y * Math.PI / 600, x * Math.PI / 600], 12);
  assert.ok(Math.abs(Math.hypot(rx, ry) - 100) < .5, 'circular trajectory');
  // Box sums are those of the definition, edges repeated.
  {
    const bw = 23, bh = 17, r = 3, src = Float32Array.from({ length: bw * bh }, (_, k) => (k * 7919) % 101), sums = R.boxSum(src, bw, bh, r);
    for (const [x, y] of [[0, 0], [22, 16], [11, 8], [1, 15]]) {
      let sum = 0;
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) sum += src[Math.min(bh - 1, Math.max(0, y + j)) * bw + Math.min(bw - 1, Math.max(0, x + i))];
      assert.equal(sums[y * bw + x], sum, `box sum ${x},${y}`);
    }
  }
  // A whole tile carried through the lattice is the one traced pixel by pixel.
  {
    const left = 17 * R.TILE, top = 11 * R.TILE, lead = 90, wind = (x, y) => [.9 + .3 * Math.sin((y - top) / 90), -.5 + .3 * Math.cos((x - left) / 110)];
    const lattice = R.traceLattice(left, top, lead, wind), [x0, x1, y0, y1] = R.latticeTiles(lattice), code = (sx, sy) => 2 + Math.floor((sx + 2000) / 8) * 31 % 97 + Math.floor((sy + 2000) / 8) % 89;
    const out = R.carry(lattice, (cx, cy) => { assert.ok(cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1, 'a tile not foreseen'); return Uint8Array.from({ length: R.TILE ** 2 }, (_, k) => code(cx * R.TILE + k % R.TILE, cy * R.TILE + Math.floor(k / R.TILE))); });
    let off = 0;
    for (let y = 0; y < R.TILE; y++) for (let x = 0; x < R.TILE; x++) { const [sx, sy] = R.traceBack(left + x + .5, top + y + .5, lead, wind); if (out[y * R.TILE + x] !== code(Math.floor(sx - left), Math.floor(sy - top))) off++; }
    assert.ok(off < R.TILE ** 2 * .02, `${off} pixels of ${R.TILE ** 2} differ`);
  }
}
console.log('Motion: optical flow, smoothing, back-trajectories passed');

// Time line: 2 hours back in 10-minute steps and 90 minutes ahead; each source
// within 10 minutes, or none.
{
  const T = Date.UTC(2026, 11, 18, 17, 0), min = 60e3;
  const opera = Array.from({ length: 40 }, (_, k) => T - 5 * min - k * 5 * min).filter(t => t !== T - 65 * min);
  const frames = R.timeline(T, opera);
  assert.equal(frames.length, R.PAST + 1 + R.AHEAD);
  const now = frames[R.PAST];
  assert.deepEqual([now.time, now.dpc, now.opera, now.lead], [T, T, T - 5 * min, 0]);
  assert.equal(frames[0].time, T - 120 * min);
  assert.equal(frames.find(f => f.time === T - 60 * min).opera, T - 60 * min);
  assert.equal(frames.at(-1).lead, 90); assert.equal(frames.at(-1).base, T);
  // DPC late by 20 minutes: its frames are left out after its latest + 10.
  const late = R.timeline(T - 20 * min, [T]);
  assert.equal(late[R.PAST].dpc, null); assert.equal(late[R.PAST - 1].dpc, T - 20 * min);
  assert.deepEqual(R.timeline(0, []), []);
  assert.deepEqual(R.operaTimes('<Key>2026/12/18/OPERA/COMP/OPERA@20261218T1700@0@DBZH.tiff</Key><Key>2026/12/18/OPERA/COMP/OPERA@20261218T1700@0@DBZH.h5</Key>'), [T]);
  assert.ok(R.operaListUrl(T, T - 3600e3).includes('start-after=2026%2F12%2F18%2FOPERA%2FCOMP%2FOPERA%4020261218T1600'));
  assert.equal(R.dpcTileUrl(T, 7, 68, 47), `${R.DPC.base}/VMI/2026/12/18/1700/7/68/47/vmi.webp`);
  assert.ok(R.dpcHasTile(7, 68, 47) && R.dpcHasTile(5, 17, 12) && !R.dpcHasTile(7, 60, 40) && !R.dpcHasTile(4, 8, 5));
}
console.log('Time line: frames, source matching, URLs passed');

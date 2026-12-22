// A synthetic phone sky photo, 8-bit grey, as the camera would hand it over
// (tone curve, then optionally a real JPEG round trip through macOS sips).
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { project, unproject, RAD } from './camera.mjs';

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = () => { let x = 0; while (!x) x = u(); return Math.sqrt(-2 * Math.log(x)) * Math.cos(2 * Math.PI * u()); };
  return { u, g };
}

// sky: horizon-frame stars (catalog.toHorizon); cam: true camera;
// o: { mlim (matched-filter 5σ), psf (σ px), bg (e-), gradient, vignette,
//   circle (afocal field stop, fraction of half-height), lights, hot,
//   planet, clouds, jpeg (quality 0…100 or 0) }
export function render(sky, cam, o, seed) {
  const R = rng(seed), W = cam.W, H = cam.H, img = new Float32Array(W * H);
  const s = o.psf, bg = o.bg, sb = Math.sqrt(bg);
  const Flim = 5 * sb * Math.sqrt(4 * Math.PI) * s, flux = m => Flim * 10 ** (-0.4 * (m - o.mlim));
  // Ground: rays below the (apparent) horizon, at a coarse grid.
  const ground = new Uint8Array(W * H), G = 8;
  for (let y = 0; y < H; y += G) for (let x = 0; x < W; x += G) {
    const d = unproject(cam, x + G / 2, y + G / 2);
    if (d[2] < 0) for (let yy = y; yy < Math.min(H, y + G); yy++) ground.fill(1, yy * W + x, yy * W + Math.min(W, x + G));
  }
  // Cloud transmission: a few broad blobs.
  const blobs = o.clouds ? Array.from({ length: 5 }, () => [R.u() * W, R.u() * H, (0.15 + 0.25 * R.u()) * W, 0.5 + 0.5 * R.u()]) : [];
  const trans = (x, y) => { let t = 1; for (const [bx, by, br, depth] of blobs) t *= 1 - depth * Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (2 * br * br)); return t; };
  const stamp = (x0, y0, F, sig) => {
    const r = Math.ceil(4 * sig), k = F / (2 * Math.PI * sig * sig);
    for (let y = Math.max(0, Math.floor(y0) - r); y <= Math.min(H - 1, Math.floor(y0) + r); y++)
      for (let x = Math.max(0, Math.floor(x0) - r); x <= Math.min(W - 1, Math.floor(x0) + r); x++)
        img[y * W + x] += k * Math.exp(-((x + .5 - x0) ** 2 + (y + .5 - y0) ** 2) / (2 * sig * sig));
  };
  const truth = [];
  for (const st of sky) {
    if (st.m > o.mlim + 1) break;
    const p = project(cam, st.e);
    if (!p || p[0] < -5 || p[1] < -5 || p[0] > W + 5 || p[1] > H + 5) continue;
    const t = trans(p[0], p[1]);
    stamp(p[0], p[1], flux(st.m) * t, s);
    truth.push({ x: p[0], y: p[1], m: st.m, i: st.i });
  }
  // Planet: bright, not in the catalog, somewhere in the sky part.
  if (o.planet) for (let k = 0; k < 20; k++) {
    const x = R.u() * W, y = R.u() * H;
    if (!ground[Math.floor(y) * W + Math.floor(x)]) { stamp(x, y, flux(-1.5 + 2 * R.u()), s * 1.3); break; }
  }
  // Lights on the ground: star-like blobs.
  for (let k = 0, n = 0; k < 2000 && n < (o.lights || 0); k++) {
    const x = R.u() * W, y = R.u() * H;
    if (ground[Math.floor(y) * W + Math.floor(x)]) { stamp(x, y, flux(o.mlim - 6 * R.u()), s * (0.8 + R.u())); n++; }
  }
  // Background, gradient towards the horizon (light dome), vignetting, noise.
  const out = new Uint8Array(W * H), black = 0.6 * bg, white = bg + 250 * sb;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const dx = (x - cam.cx) / (W / 2), dy = (y - cam.cy) / (H / 2), r2 = (dx * dx + dy * dy) / 2;
    const vig = 1 - (o.vignette || 0) * r2;
    let b;
    if (ground[i]) b = bg * 0.7;
    else {
      const d = unprojectFast(cam, x, y);
      b = bg * (1 + (o.gradient || 0) * Math.exp(-Math.max(0, d) / 0.25)) * (o.clouds ? 1 + 0.6 * (1 - trans(x, y)) : 1);
    }
    let v = (img[i] + b) * vig;
    if (o.circle) { const rc = Math.hypot(x - cam.cx, y - cam.cy) / (o.circle * H / 2); if (rc > 1) v = bg * 0.05 * Math.exp(-(rc - 1) * 20); }
    v += Math.sqrt(Math.max(v, 1)) * R.g() + 3 * R.g();
    out[i] = Math.max(0, Math.min(255, Math.round(255 * Math.max(0, (v - black) / (white - black)) ** (1 / 2.2))));
  }
  for (let k = 0; k < (o.hot || 0); k++) out[Math.floor(R.u() * H) * W + Math.floor(R.u() * W)] = 120 + Math.floor(135 * R.u());
  return { img: o.jpeg ? jpegRoundTrip(out, W, H, o.jpeg, seed) : out, truth };
}
// sin(altitude) of the pixel's ray, pinhole only (for the sky gradient).
function unprojectFast(cam, x, y) {
  const X = (cam.cx - x) / cam.f, Y = (cam.cy - y) / cam.f, n = Math.hypot(X, Y, 1), R = cam.R;
  return (R[2] * X + R[5] * Y + R[8]) / n;
}

const TMP = `${os.tmpdir()}/plate-solving`;
export function writeBMP(path, g, W, H) {
  const row = (W * 3 + 3) & ~3, size = 54 + row * H, b = Buffer.alloc(size);
  b.write('BM', 0); b.writeUInt32LE(size, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14);
  b.writeInt32LE(W, 18); b.writeInt32LE(-H, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); b.writeUInt32LE(row * H, 34);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = g[y * W + x], o = 54 + y * row + 3 * x; b[o] = b[o + 1] = b[o + 2] = v; }
  fs.writeFileSync(path, b);
}
export function readBMP(path) {
  const b = fs.readFileSync(path), off = b.readUInt32LE(10), W = b.readInt32LE(18), h = b.readInt32LE(22), bpp = b.readUInt16LE(28);
  const H = Math.abs(h), bytes = bpp / 8, row = (W * bytes + 3) & ~3, g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const sy = h < 0 ? y : H - 1 - y;
    for (let x = 0; x < W; x++) { const o = off + sy * row + bytes * x; g[y * W + x] = Math.round((b[o] + b[o + 1] + b[o + 2]) / 3); }
  }
  return { g, W, H };
}
// Any image file macOS can read (JPEG, HEIC, PNG) → grey.
export function readImage(path) {
  fs.mkdirSync(TMP, { recursive: true });
  const out = `${TMP}/read-${process.pid}.bmp`;
  execFileSync('sips', ['-s', 'format', 'bmp', path, '--out', out], { stdio: 'ignore' });
  return readBMP(out);
}
function jpegRoundTrip(g, W, H, q, seed) {
  fs.mkdirSync(TMP, { recursive: true });
  const a = `${TMP}/s${process.pid}-${seed}.bmp`, j = `${TMP}/s${process.pid}-${seed}.jpg`;
  writeBMP(a, g, W, H);
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(q), a, '--out', j], { stdio: 'ignore' });
  const back = readImage(j).g;
  fs.rmSync(a); fs.rmSync(j);
  return back;
}

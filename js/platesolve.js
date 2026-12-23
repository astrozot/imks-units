// Plate solving of sky photos: find the camera (rotation, focal length,
// radial distortion) that maps catalog stars onto the stars of a picture.
// Pure functions (no DOM), for a page or a worker. Design and feasibility
// study: work/plate-solving/README.md.
//
// Three ways in:
// - solveHinted: the photo's metadata (time and place give the sky in the
//   horizon frame; gravity gives the tilt; EXIF the focal length) restrict
//   the search to attitudes the hint allows. Milliseconds on phone photos.
//   The compass is best left out (hintFor): it is often 20° off or worse,
//   and searching every heading costs a few tens of milliseconds.
// - solveQuads: no metadata at all, by a quad index (quadIndex: built
//   from the catalog in about 0.2 s; deeper levels for 10× and 20× zoom,
//   QUAD_LEVELS, from a star file). Milliseconds to a few hundred; the
//   result gives the pointing in RA/Dec (not in altitude and azimuth: that
//   needs a time and a place). solveZoom builds and tries one level at a
//   time (Coelum's Stars in a photo, js/platesolveworker.js).
// - solveBlind: no metadata, by exhaustive search over star pairs and focal
//   lengths. Seconds to a minute: a fallback for fields the index does not
//   cover (narrower than its quads).
//
// Frames and conventions: a sky is a list of { e, m, i } (unit vector in
// the world frame, magnitude to rank by, star index), brightest first. The
// world is the horizon [east, north, up] (horizonSky) or J2000 (j2000Sky).
// A camera is { W, H, cx, cy, f (px), k1, k2, R, mirror }: R (world →
// camera) has rows the camera's left, up and forward axes, as twopoint.js
// and photometa.js's photoRotation. Pixels: x right, y down, continuous:
// pixel i spans [i, i + 1), so its centre is at i + 0.5 (as detectStars
// gives positions) and the picture's centre at (W / 2, H / 2). Distortion is
// radial in the normalised plane: r_d = r (1 + k1 r² + k2 r⁴). `mirror`
// flips the picture left to right (a star diagonal on a telescope).
//
// J2000 → horizon for a time t and place: the transpose of coelum.js's
// horizonToJ2000(skyFrame(t, place)) (precession and nutation of the date;
// aberration, ≤ 20″, is left out).

const RAD = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = v => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
const apply = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const applyT = (R, v) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
const wrap = d => ((d + 540) % 360) - 180;
const now = () => globalThis.performance?.now() ?? Date.now();
function expRot([x, y, z]) {
  const t = Math.hypot(x, y, z);
  if (t < 1e-12) return [1, -z, y, z, 1, -x, -y, x, 1];
  const [a, b, c] = [x / t, y / t, z / t], s = Math.sin(t), C = 1 - Math.cos(t);
  return [1 - C * (b * b + c * c), -s * c + C * a * b, s * b + C * a * c,
    s * c + C * a * b, 1 - C * (a * a + c * c), -s * a + C * b * c,
    -s * b + C * a * c, s * a + C * b * c, 1 - C * (a * a + b * b)];
}
// Angle (degrees) between two attitudes.
export const rotationAngle = (A, B) => {
  const M = mul(A, [B[0], B[3], B[6], B[1], B[4], B[7], B[2], B[5], B[8]]);
  return Math.acos(Math.max(-1, Math.min(1, (M[0] + M[4] + M[8] - 1) / 2))) / RAD;
};
// The world's up in camera axes, and the azimuth (degrees) of the line of
// sight, for a camera in the horizon frame.
const worldUp = R => [R[2], R[5], R[8]];
const azimuthOf = R => Math.atan2(R[6], R[7]) / RAD;

// ------------------------------------------------------------------ stars

// Stars for solving: J2000 unit vectors, V and names, brightest first. From
// js/stardata.js's CHART_STARS (to V 6) and, optionally, a star file as
// coelum.js's readStars returns it (its stars are fainter than the chart's),
// down to `limit`.
export function catalogStars({ chart = [], file = null, limit = 99 } = {}) {
  const rows = [];
  for (const s of chart) if (Number.isFinite(s[3]) && s[3] <= limit) rows.push([s[1], s[2], s[3], s[9] || String(s[10] || '').split('|')[0]]);
  // The file's stars, less those the chart has (within 1′ and 1 mag):
  // twins would make degenerate quads and steal matches.
  const vec = (a, d) => { const cd = Math.cos(d * RAD); return [cd * Math.cos(a * RAD), cd * Math.sin(a * RAD), Math.sin(d * RAD)]; };
  const twin = 1 / 60 * RAD, cxyz = Float64Array.from(rows.flatMap(r => vec(r[0], r[1]))), near = sphereHash(cxyz, rows.length, 2 * twin), C = rows.length;
  if (file) for (let t = 0; t < file.start.length - 1; t++) {
    const b = 4 * t;
    for (let j = file.start[t]; j < file.start[t + 1]; j++) {
      const v = file.mag[j] / 20;
      if (v > limit) break; // a tile is brightest first
      const a = file.box[b] + file.ra[j] / 65535 * file.box[b + 2], d = file.box[b + 1] + file.dec[j] / 65535 * file.box[b + 3], e = vec(a, d);
      let seen = false;
      sphereNear(near, e, k => { if (k < C && Math.abs(rows[k][2] - v) < 1 && angle(e, [cxyz[3 * k], cxyz[3 * k + 1], cxyz[3 * k + 2]]) < twin) seen = true; });
      if (!seen) rows.push([a, d, v, '']);
    }
  }
  rows.sort((p, q) => p[2] - q[2]);
  const N = rows.length, xyz = new Float64Array(3 * N), v = new Float32Array(N), name = rows.map(r => r[3]);
  rows.forEach(([a, d, m], i) => {
    const cd = Math.cos(d * RAD);
    xyz[3 * i] = cd * Math.cos(a * RAD); xyz[3 * i + 1] = cd * Math.sin(a * RAD); xyz[3 * i + 2] = Math.sin(d * RAD); v[i] = m;
  });
  return { N, xyz, v, name };
}
// The sky in the J2000 frame (for solveBlind).
export function j2000Sky(stars, limit = 99) {
  const out = [];
  for (let i = 0; i < stars.N && stars.v[i] <= limit; i++) out.push({ e: [stars.xyz[3 * i], stars.xyz[3 * i + 1], stars.xyz[3 * i + 2]], m: stars.v[i], i });
  return out;
}
// Refraction (degrees) to add to a true altitude: Sæmundsson, standard
// conditions. coelum.js's refraction(alt, height) traces it for the place.
export const standardRefraction = alt => alt < -1.5 ? 0 : 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * RAD) / 60;
// The sky in the horizon frame [east, north, up] as seen: J2000 → horizon by
// the rotation `toHorizon` (row-major), raised by the refraction, and ranked
// by the magnitude dimmed by extinction (k mag per airmass). Stars lower
// than minAlt (degrees) are left out.
export function horizonSky(stars, toHorizon, { refraction = standardRefraction, extinction = 0.25, minAlt = -1, limit = 99 } = {}) {
  const out = [];
  for (let i = 0; i < stars.N && stars.v[i] <= limit; i++) {
    const h = apply(toHorizon, [stars.xyz[3 * i], stars.xyz[3 * i + 1], stars.xyz[3 * i + 2]]);
    const alt = Math.asin(Math.max(-1, Math.min(1, h[2]))) / RAD;
    if (alt < minAlt) continue;
    const a = (alt + refraction(alt)) * RAD, r = Math.hypot(h[0], h[1]) || 1e-12, s = Math.sin(Math.max(alt, .5) * RAD);
    const airmass = 1 / (s + 0.025 * Math.exp(-11 * s));
    out.push({ e: [h[0] / r * Math.cos(a), h[1] / r * Math.cos(a), Math.sin(a)], m: stars.v[i] + extinction * (airmass - 1), i });
  }
  return out.sort((p, q) => p.m - q.m);
}

// ----------------------------------------------------------------- camera

// The atmosphere of a photo whose time and place are known: a camera with
// `atm` { M (J2000 → the horizon of that time and place, row-major), scale }
// looks at the apparent sky, its R turning the horizon frame, raised by the
// refraction, to the camera. The refraction is Sæmundsson's (within 0.5′ of
// the traced standard atmosphere above the horizon) times `scale`, the
// density of standard air at the place's height against his 1010 hPa and
// 10 °C. The real temperature changes it by about 1% for 3 °C: at most a
// few tenths of a pixel where the refraction differs by ten across a phone
// photo, the horizon aside. Without `atm`, R turns J2000 itself.
export const atmosphereScale = (height = 0) => {
  const h = Math.max(-500, Math.min(9000, height || 0)), T = 288.15 - 0.0065 * h, P = 1013.25 * (T / 288.15) ** 5.25588;
  return P / 1010 * 283.15 / T;
};
// The refraction (degrees) to add to a true altitude (degrees); below −1°
// that of −1°, so that the mapping stays monotonic under the horizon.
export const atmosphereRefraction = (alt, scale) => scale * standardRefraction(Math.max(-1, alt));
const raise = (h, scale) => {
  const alt = Math.asin(Math.max(-1, Math.min(1, h[2]))) / RAD, c = Math.hypot(h[0], h[1]);
  if (c < 1e-12) return h;
  const a = (alt + atmosphereRefraction(alt, scale)) * RAD;
  return [h[0] / c * Math.cos(a), h[1] / c * Math.cos(a), Math.sin(a)];
};
const lower = (h, scale) => {
  const apparent = Math.asin(Math.max(-1, Math.min(1, h[2]))) / RAD, c = Math.hypot(h[0], h[1]);
  if (c < 1e-12) return h;
  // Newton on alt + r(alt) = apparent: near the horizon r changes fast,
  // and a plain iteration would take twenty steps.
  let alt = apparent - atmosphereRefraction(apparent, scale);
  for (let i = 0; i < 5; i++) {
    const r = atmosphereRefraction(alt, scale), slope = 1 + (atmosphereRefraction(alt + 1e-4, scale) - r) / 1e-4;
    alt -= (alt + r - apparent) / slope;
  }
  return [h[0] / c * Math.cos(alt * RAD), h[1] / c * Math.cos(alt * RAD), Math.sin(alt * RAD)];
};

export function project(cam, e) {
  const v = apply(cam.R, cam.atm ? raise(apply(cam.atm.M, e), cam.atm.scale) : e);
  if (v[2] <= 1e-6) return null;
  const X = v[0] / v[2], Y = v[1] / v[2], rr = X * X + Y * Y, k1 = cam.k1 || 0, k2 = cam.k2 || 0;
  // Beyond where the polynomial turns back, far stars would fold into the frame.
  if (1 + 3 * k1 * rr + 5 * k2 * rr * rr < 0.3) return null;
  const d = 1 + k1 * rr + k2 * rr * rr, x = cam.cx - cam.f * X * d;
  return [cam.mirror ? 2 * cam.cx - x : x, cam.cy - cam.f * Y * d];
}
// Pixel → world direction (the distortion inverted by fixed point).
export function unproject(cam, x, y) {
  const Xd = (cam.mirror ? x - cam.cx : cam.cx - x) / cam.f, Yd = (cam.cy - y) / cam.f, k1 = cam.k1 || 0, k2 = cam.k2 || 0;
  let X = Xd, Y = Yd;
  for (let i = 0; i < 10; i++) { const rr = X * X + Y * Y, d = 1 + k1 * rr + k2 * rr * rr; X = Xd / d; Y = Yd / d; }
  const v = applyT(cam.R, norm([X, Y, 1]));
  return cam.atm ? applyT(cam.atm.M, lower(v, cam.atm.scale)) : v;
}
// The line of sight of a solved camera: in the horizon frame, its azimuth,
// altitude and roll (degrees; > 0 when the world's up leans to the
// picture's left, as photometa.js's tiltOf); in J2000, its right ascension
// and declination.
export function pointing(cam, frame = 'horizon') {
  // an atmospheric camera's R is in the horizon frame (its apparent line of
  // sight); in J2000, its true one
  if (cam.atm && frame === 'j2000') { const e = unproject(cam, cam.cx, cam.cy); return { ra: (Math.atan2(e[1], e[0]) / RAD + 360) % 360, dec: Math.asin(e[2]) / RAD }; }
  const F = [cam.R[6], cam.R[7], cam.R[8]];
  if (frame === 'j2000') return { ra: (Math.atan2(F[1], F[0]) / RAD + 360) % 360, dec: Math.asin(F[2]) / RAD };
  const up = worldUp(cam.R);
  return { az: (azimuthOf(cam.R) + 360) % 360, alt: Math.asin(F[2]) / RAD, roll: Math.atan2(up[0], up[1]) / RAD };
}

// ----------------------------------------------------------------- images

// Grey (0…255) from RGBA, binned 2×2 until the long side is at most maxSide:
// a 12 MP photo becomes 3 MP, faster and with more signal per pixel.
// `scale` converts back: original position = binned position · scale.
export function grayImage(rgba, W, H, { maxSide = 2600 } = {}) {
  let g = new Uint8Array(W * H), scale = 1;
  for (let i = 0; i < W * H; i++) g[i] = (rgba[4 * i] * 77 + rgba[4 * i + 1] * 150 + rgba[4 * i + 2] * 29 + 128) >> 8;
  while (Math.max(W, H) > maxSide) {
    const w = W >> 1, h = H >> 1, b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = 2 * y * W + 2 * x;
      b[y * w + x] = (g[i] + g[i + 1] + g[i + W] + g[i + W + 1] + 2) >> 2;
    }
    g = b; W = w; H = h; scale *= 2;
  }
  return { gray: g, W, H, scale };
}

const RING = [[4, 0], [3, 3], [0, 4], [-3, 3], [-4, 0], [-3, -3], [0, -4], [3, -3]];
// Stars in a grey picture, brightest first: { x, y (centroid, px), flux,
// snr, sat }. The picture's tone curve is undone (gamma); the background is
// a median mesh; a Gaussian matched filter finds peaks above k σ, σ from the
// MAD per cell with a floor of half an 8-bit step (crushed blacks show no
// scatter). Rejected: hot pixels (far above their neighbours) and edges
// (skylines, roofs, wires: high along, low across).
export function detectStars(g, W, H, { cell = Math.max(24, Math.round(Math.max(W, H) / 32)), k = 5, sigma = 1.2, max = 400, gamma = 2.2 } = {}) {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = 1000 * (i / 255) ** gamma;
  const lin = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lin[i] = lut[g[i]];
  const bg = meshMap(lin, W, H, cell, false), r = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) r[i] = lin[i] - bg[i];
  const s = blur(r, W, H, sigma), noise = meshMap(s, W, H, cell, true);
  for (let i = 0; i < W * H; i++) {
    const dn = Math.min(254, Math.max(0, Math.ceil(255 * (Math.max(bg[i], 0) / 1000) ** (1 / gamma))));
    noise[i] = Math.max(noise[i], 0.5 * (lut[dn + 1] - lut[dn]));
  }
  const found = [];
  for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) {
    const i = y * W + x, v = s[i];
    if (!(v > k * noise[i])) continue;
    if (!(v > s[i - 1] && v >= s[i + 1] && v > s[i - W] && v >= s[i + W] && v > s[i - W - 1] && v >= s[i + W + 1] && v > s[i - W + 1] && v >= s[i + W - 1])) continue;
    const n4 = (r[i - 1] + r[i + 1] + r[i - W] + r[i + W]) / 4;
    if (r[i] > 3.5 * Math.max(n4, 1e-6) && n4 < 0.3 * r[i]) continue;
    let lo = Infinity, hi = -Infinity;
    for (const [dx, dy] of RING) { const q = s[i + dy * W + dx]; if (q < lo) lo = q; if (q > hi) hi = q; }
    if (hi - lo > 0.35 * (v - lo)) continue;
    let sw = 0, sx = 0, sy = 0, flux = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const w = r[i + dy * W + dx], d2 = dx * dx + dy * dy;
      if (d2 <= 9) flux += w;
      if (w > 0 && d2 <= 6) { sw += w; sx += w * dx; sy += w * dy; }
    }
    if (sw > 0) found.push({ x: x + .5 + sx / sw, y: y + .5 + sy / sw, flux, snr: v / noise[i], sat: g[i] >= 250 });
  }
  found.sort((a, b) => b.flux - a.flux);
  const kept = [];
  for (const d of found) {
    if (kept.some(q => (q.x - d.x) ** 2 + (q.y - d.y) ** 2 < 9)) continue;
    kept.push(d);
    if (kept.length >= max) break;
  }
  return kept;
}
function blur(a, W, H, s) {
  const r = Math.ceil(3 * s), k = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp(-i * i / (2 * s * s)));
  const sum = k.reduce((p, q) => p + q, 0), t = new Float32Array(W * H), o = new Float32Array(W * H);
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let j = -r; j <= r; j++) v += k[j + r] * a[y * W + Math.min(W - 1, Math.max(0, x + j))];
    t[y * W + x] = v;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let j = -r; j <= r; j++) v += k[j + r] * t[Math.min(H - 1, Math.max(0, y + j)) * W + x];
    o[y * W + x] = v;
  }
  return o;
}
// Per cell: the median (or the MAD as σ), 3×3 median-filtered, bilinear.
function meshMap(a, W, H, cell, mad) {
  const nx = Math.ceil(W / cell), ny = Math.ceil(H / cell), m = new Float32Array(nx * ny), buf = [];
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    buf.length = 0;
    for (let y = cy * cell; y < Math.min(H, (cy + 1) * cell); y += 2) for (let x = cx * cell; x < Math.min(W, (cx + 1) * cell); x += 2) buf.push(a[y * W + x]);
    buf.sort((p, q) => p - q);
    const med = buf[buf.length >> 1];
    if (!mad) m[cy * nx + cx] = med;
    else { const d = buf.map(v => Math.abs(v - med)).sort((p, q) => p - q); m[cy * nx + cx] = 1.4826 * d[d.length >> 1]; }
  }
  const f = new Float32Array(nx * ny);
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    const v = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = cx + i, Y = cy + j; if (X >= 0 && Y >= 0 && X < nx && Y < ny) v.push(m[Y * nx + X]); }
    v.sort((p, q) => p - q); f[cy * nx + cx] = v[v.length >> 1];
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const gy = Math.min(ny - 1, Math.max(0, (y + .5) / cell - .5)), y0 = Math.floor(gy), y1 = Math.min(ny - 1, y0 + 1), ty = gy - y0;
    for (let x = 0; x < W; x++) {
      const gx = Math.min(nx - 1, Math.max(0, (x + .5) / cell - .5)), x0 = Math.floor(gx), x1 = Math.min(nx - 1, x0 + 1), tx = gx - x0;
      out[y * W + x] = (f[y0 * nx + x0] * (1 - tx) + f[y0 * nx + x1] * tx) * (1 - ty) + (f[y1 * nx + x0] * (1 - tx) + f[y1 * nx + x1] * tx) * ty;
    }
  }
  return out;
}

// ---------------------------------------------------------------- solving

// The hint for solveHinted from a photo's metadata: R from photoRotation
// (any heading when there is none), f in pixels (photoFocal × the long
// side). Tilt tolerance ±4° (gravity is good to a degree or two). The
// compass is used only on fields narrower than 15°; wider, every heading is
// searched.
export function hintFor({ R, f, W, H, heading = true, fSigma = 0.04, tiltTol = 4 }) {
  const field = 2 * Math.atan(Math.max(W, H) / 2 / f) / RAD;
  return { R, f, fSigma, tiltTol, headTol: heading && field < 15 ? 60 : 180 };
}

// Rotation (world → camera) taking world a, b onto camera u, v.
function triad(u, v, a, b) {
  const m1 = norm([u[0] + v[0], u[1] + v[1], u[2] + v[2]]), n1 = norm(cross(u, v)), p1 = cross(m1, n1);
  const m2 = norm([a[0] + b[0], a[1] + b[1], a[2] + b[2]]), n2 = norm(cross(a, b)), p2 = cross(m2, n2);
  const R = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R[3 * r + c] = m1[r] * m2[c] + n1[r] * n2[c] + p1[r] * p2[c];
  return R;
}

// Solve with a hint { R (world → camera), f (px), fSigma (relative),
// tiltTol, headTol (degrees) } in a sky of the same world (horizonSky).
// image: { W, H, cx, cy }. Options: mirror (the picture is flipped),
// allSky (no horizon: J2000, used by solveBlind), Nh and from (the
// detections that make hypotheses: Nh of them from the from-th brightest),
// maxCat, minOdds, maxRms.
// Result: { ok, cam, rms, n (matches), stars ([{ x, y, i }] matched),
// logOdds, tried, ms, why }.
export function solveHinted(dets, sky, hint, image, o = {}) {
  const t0 = now(), { W, H } = image, cx = image.cx ?? W / 2, cy = image.cy ?? H / 2;
  const mirror = !!o.mirror;
  dets = mirror ? dets.map(d => ({ ...d, x: 2 * cx - d.x })) : dets.slice();
  // Below the horizon by the hint: street lights, windows, cars.
  const horizon = Math.sin(-(hint.tiltTol + 1) * RAD), above = o.allSky ? -2 : 0.005;
  if (!o.allSky) {
    const up = d => applyT(hint.R, norm([(cx - d.x) / hint.f, (cy - d.y) / hint.f, 1]))[2];
    dets = dets.filter(d => up(d) > horizon);
    // Hypotheses from what is surely sky first: within the tilt's reach of
    // the horizon, lights on the ground can outshine every star.
    const sure = Math.sin((hint.tiltTol + 1) * RAD);
    dets = [...dets.filter(d => up(d) > sure), ...dets.filter(d => up(d) <= sure)];
  }
  const from = o.from || 0, Nh = Math.min(o.Nh || 12, dets.length - from);
  const fail = (why, extra = {}) => ({ ok: false, why, ms: now() - t0, ...extra });
  if (Nh < 4) return fail('too few stars');
  const fMax = hint.f * (1 + 3 * hint.fSigma + .01), fMin = hint.f * (1 - 3 * hint.fSigma - .01);
  const halfDiag = Math.atan(Math.hypot(W, H) / 2 / fMin);
  const F0 = [hint.R[6], hint.R[7], hint.R[8]], alt0 = Math.asin(Math.max(-1, Math.min(1, F0[2])));
  const reach = Math.min(Math.PI, halfDiag + hint.tiltTol * RAD + hint.headTol * RAD * Math.cos(alt0));
  // Candidate stars: the brightest where the hint allows the field to be,
  // about 3 for each hypothesis detection, scaled by area (the field's
  // smallest: the longest focal length allowed). Generous on purpose: soft
  // or bloated bright stars rank lower than their magnitude.
  const capArea = 2 * Math.PI * (1 - Math.cos(reach)), imgArea = 4 * Math.atan(W / 2 / fMax) * Math.atan(H / 2 / fMax);
  const Nc = Math.round(Math.min(o.maxCat || 1500, Math.max(30, 3 * Nh * capArea / imgArea)));
  const cand = [];
  for (const s of sky) { if (s.e[2] > above && angle(s.e, F0) <= reach) { cand.push(s); if (cand.length >= Nc) break; } }
  // Their pairs, by separation.
  const maxSep = 2 * halfDiag, minSep = 0.15 * Math.atan(Math.min(W, H) / 2 / hint.f), pairs = [];
  for (let a = 0; a < cand.length; a++) for (let b = a + 1; b < cand.length; b++) {
    const s = angle(cand[a].e, cand[b].e);
    if (s <= maxSep && s >= minSep * 0.8) pairs.push([s, a, b]);
  }
  pairs.sort((p, q) => p[0] - q[0]);
  const seps = Float64Array.from(pairs, p => p[0]);
  const lower = v => { let lo = 0, hi = seps.length; while (lo < hi) { const m = (lo + hi) >> 1; if (seps[m] < v) lo = m + 1; else hi = m; } return lo; };
  // A hash of the candidates on the sphere, for scoring.
  const tolPx = Math.max(6, 0.006 * Math.max(W, H)), tolAng = tolPx / hint.f, cs = 2 * tolAng, hash = new Map();
  const key = (X, Y, Z) => `${X},${Y},${Z}`;
  cand.forEach((s, i) => { const k = key(...s.e.map(c => Math.floor(c / cs))); if (!hash.has(k)) hash.set(k, []); hash.get(k).push(i); });
  const nearest = e => {
    const X = Math.floor(e[0] / cs), Y = Math.floor(e[1] / cs), Z = Math.floor(e[2] / cs);
    let best = -1, bd = tolAng;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const l = hash.get(key(X + i, Y + j, Z + k));
      if (l) for (const n of l) { const d = angle(cand[n].e, e); if (d < bd) { bd = d; best = n; } }
    }
    return best;
  };
  const ray = (d, f) => norm([(cx - d.x) / f, (cy - d.y) / f, 1]);
  const up0 = worldUp(hint.R), az0 = azimuthOf(hint.R), top = dets.slice(from, from + Nh);
  const FS = 17, fs = Array.from({ length: FS }, (_, k) => fMin + (fMax - fMin) * k / (FS - 1));
  // The best few distinct hypotheses (a wrong one can outscore the right
  // one by a star or two; refinement tells them apart).
  let tried = 0;
  const kept = [], KEEP = 5;
  const keep = h => {
    const same = kept.findIndex(k => rotationAngle(k.R, h.R) < 1);
    if (same >= 0) { if (h.score > kept[same].score) kept[same] = h; else return; }
    else if (kept.length < KEEP) kept.push(h);
    else if (h.score > kept[KEEP - 1].score) kept[KEEP - 1] = h;
    else return;
    kept.sort((a, b) => b.score - a.score);
  };
  // Each detection pair against the catalog pairs of the same separation:
  // a rotation and a focal length each, kept if the hint allows them, scored
  // by how many other bright detections then fall on candidate stars.
  search: for (let i = 0; i < Nh; i++) for (let j = i + 1; j < Nh; j++) {
    if (angle(ray(top[i], hint.f), ray(top[j], hint.f)) < minSep) continue;
    // Their separation as the focal length runs over its range (falling):
    // inverted for each catalog pair, exactly (f ∝ 1/separation holds only
    // for small angles, and phone fields are wide).
    const sepAt = fs.map(f => angle(ray(top[i], f), ray(top[j], f)));
    for (let p = lower(sepAt[FS - 1] - 2 * tolAng); p < pairs.length && seps[p] <= sepAt[0] + 2 * tolAng; p++) {
      const [s, a, b] = pairs[p];
      let k = 1;
      while (k < FS - 1 && sepAt[k] > s) k++;
      const f = Math.max(fMin, Math.min(fMax, fs[k - 1] + (fs[k] - fs[k - 1]) * (sepAt[k - 1] - s) / (sepAt[k - 1] - sepAt[k])));
      const ui = ray(top[i], f), vj = ray(top[j], f);
      for (const [A, B] of [[a, b], [b, a]]) {
        tried++;
        const R = triad(ui, vj, cand[A].e, cand[B].e);
        if (angle(worldUp(R), up0) > hint.tiltTol * RAD) continue;
        if (hint.headTol < 180 && Math.abs(wrap(azimuthOf(R) - az0)) > hint.headTol) continue;
        let score = 2;
        const used = new Set([A, B]);
        for (let k = 0; k < Nh; k++) {
          if (k === i || k === j) continue;
          const n = nearest(applyT(R, ray(top[k], f)));
          if (n >= 0 && !used.has(n)) { used.add(n); score++; }
        }
        if (score >= 4 && (kept.length < KEEP || score > kept[KEEP - 1].score)) keep({ score, R, f });
      }
    }
    if (kept.length && kept[0].score >= Math.max(7, Math.ceil(.7 * Nh))) break search;
  }
  if (!kept.length) return fail('no match', { tried, candidates: cand.length });
  return { ...confirm(kept, dets, sky, { W, H, cx, cy }, { mirror, above, tried, minOdds: o.minOdds, maxRms: o.maxRms }), candidates: cand.length, ms: now() - t0 };
}

// Refine the kept hypotheses ({ R, f, score }, best first) in turn, until
// one is confirmed: the odds that chance alone matches as many bright
// detections, less log10 of the hypotheses tried. Fewer matches ask for
// stronger odds; a loose fit is a bent one. dets are in the solving frame
// (already mirrored when mirror is set); results are in the picture's own.
function confirm(kept, dets, sky, { W, H, cx, cy }, { mirror = false, above = 0.005, tried = 1, minOdds = 6, maxRms = 4 } = {}) {
  let result = null;
  for (const h of kept) {
    // A deep sky: only the stars about the field (refine scans its sky).
    // (`sky` may also be a function of the hypothesis giving its stars.)
    const cone = Math.cos(Math.min(Math.PI / 2, 1.5 * Math.atan(Math.hypot(W, H) / 2 / h.f) + 2 * RAD));
    const near = typeof sky === 'function' ? sky(h, cone) : sky.length > 20000 ? sky.filter(s => s.e[0] * h.R[6] + s.e[1] * h.R[7] + s.e[2] * h.R[8] >= cone) : sky;
    const ref = refine(dets, near, { W, H, cx, cy, R: h.R, f: h.f, k1: 0, k2: 0 }, above);
    const logOdds = -ref.logP - Math.log10(Math.max(1, tried));
    const ok = ref.core.n >= 4 && logOdds >= minOdds + 2 * Math.max(0, 6 - ref.core.n) && ref.core.rms <= maxRms;
    if (result && !ok && logOdds <= result.logOdds) continue;
    const stars = ref.matches.map(([d, st]) => ({ x: mirror ? 2 * cx - d.x : d.x, y: d.y, i: st.s.i }));
    result = { ok, why: ok ? null : 'not confirmed', cam: { ...ref.cam, mirror }, rms: ref.rms, n: ref.n, stars, logOdds, tried };
    if (ok) break;
  }
  return { ...result, hypotheses: kept.map(h => ({ score: h.score, f: h.f })) };
}

// A solved camera refitted on other directions of the same stars. For the
// hint (refitCamera with the J2000 sky): `solved` (from solveHinted) with
// its rotation already carried to J2000 (cam.R · toHorizon). The hint's
// sky is raised by the refraction, so its camera, carried over unchanged,
// put every star, line and label drawn over the photo about one refraction
// low (1–4 px on a phone photo); refitted, the mean refraction goes into
// the rotation and focal length, as with the quads. `sky`: J2000 stars
// ({ e, m, i }, brightest first), only those above the horizon. The refit
// is kept when it matches about as many stars as the hint's fit, as
// closely; else the hint's camera, unchanged. For the atmosphere: a J2000
// camera with R carried to the horizon, refitted on the apparent sky
// (horizonSky with atmosphereRefraction), to which `atm` is then added.
export function refitCamera(dets, sky, solved, image) {
  const { W, H } = image, cx = image.cx ?? W / 2, mirror = !!solved.cam.mirror;
  const D = mirror ? dets.map(d => ({ ...d, x: 2 * cx - d.x })) : dets;
  const ref = refine(D, sky, { ...solved.cam }, -2);
  if (!(ref.n >= Math.max(4, 0.8 * solved.n) && ref.rms <= Math.max(4, 1.5 * solved.rms))) return { ...solved, refit: false };
  const stars = ref.matches.map(([d, st]) => ({ x: mirror ? 2 * cx - d.x : d.x, y: d.y, i: st.s.i }));
  return { ...solved, cam: { ...ref.cam, mirror }, rms: ref.rms, n: ref.n, stars, refit: true };
}

// Solve with no metadata: the whole J2000 sky, every attitude, the focal
// length scanned over 35 mm equivalents (mm; `focals`), both handednesses
// when mirror is 'both'. Nothing tells the ground from the sky, so when the
// brightest detections fail (street lights outshine the stars), hypotheses
// come from the next ones (`windows`: first detection of each try). The
// first confirmed solution, or the best tried.
export function solveBlind(dets, sky, image, { focals = [12, 13.5, 15, 17, 19, 21, 23.5, 26, 29, 32.5, 36, 40, 45, 50, 56], mirror = false, fSigma = 0.035, windows = [0, 10, 20] } = {}) {
  const diag = Math.hypot(image.W, image.H), t0 = now();
  let best = null;
  for (const from of windows) for (const mm of focals) for (const flip of mirror === 'both' ? [false, true] : [!!mirror]) {
    if (dets.length - from < 6) continue;
    const hint = { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], f: mm / Math.hypot(36, 24) * diag, fSigma, tiltTol: 180, headTol: 180 };
    const r = solveHinted(dets, sky, hint, image, { allSky: true, Nh: 14, maxCat: 1200, mirror: flip, from, minOdds: 9 });
    if (r.ok) return { ...r, focal35: r.cam.f / diag * Math.hypot(36, 24), ms: now() - t0 };
    if (!best || (r.logOdds ?? -Infinity) > (best.logOdds ?? -Infinity)) best = r;
  }
  return { ...best, ok: false, ms: now() - t0 };
}

// ------------------------------------------------------------- quad index
// Blind solving by geometric hashing, after Astrometry.net (Lang, Hogg,
// Mierle, Blanton & Roweis 2010, AJ 139, 1782). Four stars, A and B the
// farthest apart and C, D inside the circle on AB: in the frame that puts A
// at (0, 0) and B at (1, 1), the positions of C and D are a code of four
// numbers that does not change with the picture's scale, rotation or
// position. Codes of catalog quads, at a few sizes, go in a hash; the codes
// of quads of the picture's bright stars find them, and each find gives
// the pointing and the focal length at once. The plane is the tangent
// plane at the middle of AB, on the sky as in the picture (which a guess of
// the focal length turns into directions: a wrong guess distorts the code
// only a little, so a few guesses cover phone lenses).

// Tangent-plane coordinates about the middle of a and b (unit vectors);
// right-handed about the line of sight in any frame, so that codes agree
// between the sky and a camera turned towards it.
function tangentPlane(a, b) {
  const c = norm([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  const e1 = norm(cross(c, Math.abs(c[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), e2 = cross(c, e1);
  return v => { const z = dot(v, c); return z > 0 ? [dot(v, e1) / z, dot(v, e2) / z] : null; };
}
const inCircle = (a, b, p) => { const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; return (p[0] - mx) ** 2 + (p[1] - my) ** 2 <= ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) / 4; };
// The code of A, B, C, D (2D points; A, B the diameter), made unique: B and
// A swapped if C and D lie towards B, then C and D ordered by x. order:
// which input stands as A, B, C, D (indices 0…3).
function quadCode(a, b, c, d) {
  const bx = b[0] - a[0], by = b[1] - a[1], n = bx * bx + by * by;
  const w = p => { const px = p[0] - a[0], py = p[1] - a[1], u = (px * bx + py * by) / n, v = (py * bx - px * by) / n; return [u - v, u + v]; };
  let C = w(c), D = w(d), order = [0, 1, 2, 3];
  if (C[0] + D[0] > 1) { C = [1 - C[0], 1 - C[1]]; D = [1 - D[0], 1 - D[1]]; order = [1, 0, 2, 3]; }
  if (C[0] > D[0]) { [C, D] = [D, C]; order = [order[0], order[1], 3, 2]; }
  return { code: [C[0], C[1], D[0], D[1]], order };
}
// The variants a code near one of the two choices above could also have
// been given, with their orders.
function codeVariants({ code: [cx, cy, dx, dy], order }, tol) {
  const out = [{ code: [cx, cy, dx, dy], order }];
  if (Math.abs(cx + dx - 1) < 2 * tol) {
    const [C, D] = [[1 - cx, 1 - cy], [1 - dx, 1 - dy]], o = [order[1], order[0], order[2], order[3]];
    out.push(C[0] <= D[0] ? { code: [...C, ...D], order: o } : { code: [...D, ...C], order: [o[0], o[1], o[3], o[2]] });
  }
  for (const v of out.slice()) if (Math.abs(v.code[0] - v.code[2]) < 2 * tol) out.push({ code: [v.code[2], v.code[3], v.code[0], v.code[1]], order: [v.order[0], v.order[1], v.order[3], v.order[2]] });
  return out;
}
const CODE_0 = 0.5, CODE_S = 32768, CODE_K = 128, codeCell = (v, tol) => Math.max(0, Math.min(CODE_K - 1, Math.floor((v + 0.5) / tol)));
const codeKey = (q, tol) => ((codeCell(q[0], tol) * CODE_K + codeCell(q[1], tol)) * CODE_K + codeCell(q[2], tol)) * CODE_K + codeCell(q[3], tol);

// Hashes as sorted typed arrays (keys and the items under them), far
// lighter than a Map of arrays for the hundreds of thousands of quads of
// the deeper levels. Items under a key: from lowerBound(keys, key) on.
function sortedHash(keys) {
  const n = keys.length, ids = new Int32Array(n);
  for (let i = 0; i < n; i++) ids[i] = i;
  ids.sort((a, b) => keys[a] - keys[b]);
  const sorted = new Int32Array(n);
  for (let i = 0; i < n; i++) sorted[i] = keys[ids[i]];
  return { keys: sorted, ids };
}
function lowerBound(a, k) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < k) lo = m + 1; else hi = m; }
  return lo;
}
// Unit vectors on a grid of cubes of side `cell` (radians): the stars
// 0…N-1 of a catalog, and those near a direction (within one cell).
function sphereHash(xyz, N, cell) {
  const K = Math.ceil(1 / cell) + 1, S = 2 * K + 1, keys = new Int32Array(N);
  for (let i = 0; i < N; i++) keys[i] = ((Math.floor(xyz[3 * i] / cell) + K) * S + Math.floor(xyz[3 * i + 1] / cell) + K) * S + Math.floor(xyz[3 * i + 2] / cell) + K;
  return { cell, K, S, N, ...sortedHash(keys) };
}
function sphereNear(h, e, visit) {
  const { cell, K, S, keys, ids } = h, X = Math.floor(e[0] / cell) + K, Y = Math.floor(e[1] / cell) + K, Z = Math.floor(e[2] / cell) + K;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const key = ((X + i) * S + Y + j) * S + Z + k;
    for (let p = lowerBound(keys, key); p < keys.length && keys[p] === key; p++) visit(ids[p]);
  }
}

// The index of a catalog (catalogStars), in levels: each with bands of quad
// sizes (degrees, the A–B distance) and the stars to make them from (to
// `limit`). For each band, regions spaced `spacing` of the band's top over
// the whole sky, each giving quads from its brightest stars, as the
// picture's brightest stars will. `zoom` (5, 10 or 20, phone zoom: 35 mm
// equivalents to about 130, 260 and 520 mm) picks the levels:
// - 5×: fields of 12° to 110°, about 50 000 quads from the stars to V 6.5
//   (the chart's, js/stardata.js), 0.2 s and 2 MB;
// - 10×: fields down to 6°, about 160 000 more quads from the stars to V 8
//   (a star file of Coelum's: data/stars-8.bin or deeper);
// - 20×: fields down to 3°, from the stars to V 9.5 (data/stars-10.bin or
//   deeper).
export const QUAD_LEVELS = [
  { zoom: 5, bands: [[5, 10], [10, 20], [20, 40]], limit: 6.5 },
  { zoom: 10, bands: [[2.5, 5]], limit: 8 },
  { zoom: 20, bands: [[1.25, 2.5]], limit: 9.5, spacing: 1 / 3, quadsPerRegion: 4 },
];
export function quadIndex(stars, { zoom = 5, levels = QUAD_LEVELS.filter(l => l.zoom <= zoom), perRegion = 8, quadsPerRegion = 6, spacing = 1 / 4, tol = 0.02 } = {}) {
  const t0 = now(), xyz = stars.xyz;
  const star = i => [xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2]];
  const quads = [], codes = [], sizes = [], level = [], seen = new Set(), out = [];
  levels.forEach((L, lv) => {
    let N = 0;
    while (N < stars.N && stars.v[N] <= L.limit) N++;
    for (const [lo, hi] of L.bands) {
      const reach = 0.6 * hi * RAD, near = sphereHash(xyz, N, reach);
      const step = (L.spacing ?? spacing) * hi * RAD, regions = Math.ceil(4 * Math.PI / (step * step)), per = L.quadsPerRegion ?? quadsPerRegion;
      for (let r = 0; r < regions; r++) {
        // A Fibonacci lattice: even regions over the sphere.
        const z = 1 - (2 * r + 1) / regions, ph = r * Math.PI * (3 - Math.sqrt(5)), s = Math.sqrt(1 - z * z), c = [s * Math.cos(ph), s * Math.sin(ph), z];
        const here = [];
        sphereNear(near, c, n => { if (angle(star(n), c) <= reach) here.push(n); });
        here.sort((a, b) => a - b); // brightest first
        const pick = here.slice(0, perRegion);
        // The brightest combinations first, as a picture's quads come.
        const combos = [];
        for (let a = 0; a < pick.length; a++) for (let b = a + 1; b < pick.length; b++) {
          const sep = angle(star(pick[a]), star(pick[b])) / RAD;
          if (sep < lo || sep > hi) continue;
          const plane = tangentPlane(star(pick[a]), star(pick[b])), A = plane(star(pick[a])), B = plane(star(pick[b]));
          const inside = pick.filter((n, k) => k !== a && k !== b && inCircle(A, B, plane(star(n))));
          for (let x = 0; x < inside.length; x++) for (let y = x + 1; y < inside.length; y++) combos.push([pick[a], pick[b], inside[x], inside[y], sep, Math.max(pick[b], inside[y])]);
        }
        combos.sort((p, q) => p[5] - q[5]);
        let made = 0;
        for (const [a, b, cc, d, sep] of combos) {
          if (made >= per) break;
          const id = String.fromCharCode(...[a, b, cc, d].sort((p, q) => p - q).flatMap(v => [v >> 16, v & 65535]));
          if (seen.has(id)) continue;
          seen.add(id); made++;
          const plane = tangentPlane(star(a), star(b)), q = quadCode(plane(star(a)), plane(star(b)), plane(star(cc)), plane(star(d)));
          const ids = [a, b, cc, d];
          for (const k of q.order) quads.push(ids[k]);
          codes.push(...q.code); sizes.push(sep * RAD); level.push(lv);
        }
      }
    }
    // The level's stars on the sphere, for scoring hypotheses.
    out.push({ zoom: L.zoom, limit: L.limit, lo: Math.min(...L.bands.map(b => b[0])), hi: Math.max(...L.bands.map(b => b[1])), N, stars: sphereHash(xyz, N, Math.min(1.5, Math.max(...L.bands.map(b => b[0])) / 4) * RAD) });
  });
  const Q = sizes.length, keys = new Int32Array(Q);
  for (let q = 0; q < Q; q++) keys[q] = codeKey(codes.slice(4 * q, 4 * q + 4), tol);
  // Codes lie within [-0.21, 1.21]: 16 bits keep them to 3e-5.
  const packed = Uint16Array.from(codes, v => Math.round((v + CODE_0) * CODE_S));
  return { stars, zoom: Math.max(...levels.map(l => l.zoom)), levels: out, quads: Int32Array.from(quads), codes: packed, sizes: Float32Array.from(sizes), level: Uint8Array.from(level), hash: sortedHash(keys), tol, ms: now() - t0 };
}
// The bytes an index holds (typed arrays only).
export const indexBytes = index => [index.quads, index.codes, index.sizes, index.level, index.hash.keys, index.hash.ids, ...index.levels.flatMap(l => [l.stars.keys, l.stars.ids])].reduce((s, a) => s + a.byteLength, 0);
function lookupQuads(index, code) {
  const { tol, hash: { keys, ids }, codes } = index, base = code.map(v => codeCell(v, tol)), out = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (let d = -1; d <= 1; d++) {
    const key = (((base[0] + a) * CODE_K + base[1] + b) * CODE_K + base[2] + c) * CODE_K + base[3] + d;
    for (let p = lowerBound(keys, key); p < keys.length && keys[p] === key; p++) {
      const q = ids[p], at = k => codes[4 * q + k] / CODE_S - CODE_0;
      const e = Math.hypot(at(0) - code[0], at(1) - code[1], at(2) - code[2], at(3) - code[3]);
      if (e <= tol) out.push(q);
    }
  }
  return out;
}

// Solve with no metadata by the quad index: quads of the picture's
// brightest stars (the first N detections), at a few guesses of the focal
// length (35 mm equivalents: phone lenses, the commonest first, since the
// first confirmed solution ends the search; the index's zoom adds its
// own), both handednesses when mirror is 'both'. Each find is checked on
// the quad's other two stars, then scored on the bright detections against
// the stars of the deepest level that suits the field; the best are
// confirmed as by solveHinted, against `sky` (j2000Sky: as deep as the
// index's deepest level, or deeper; null: the index's whole catalog, taken
// about each hypothesis, which spares a deep catalog's list of objects),
// but at odds of 10⁹ (Astrometry.net's):
// with no hint, chance has many more ways to fit (in the study, one wrong
// 7-star fit reached 10^6.8).
export const zoomFocals = zoom => [26, 13, 77, 36, 18, 52, 105, ...(zoom >= 10 ? [260] : []), ...(zoom >= 20 ? [520] : [])];
export function solveQuads(dets, index, sky, image, { focals = zoomFocals(index.zoom), mirror = false, N = 30, minOdds = 9, maxRms } = {}) {
  const t0 = now(), { W, H } = image, cx = image.cx ?? W / 2, cy = image.cy ?? H / 2, diag = Math.hypot(W, H);
  const { stars, quads, sizes, level, levels } = index, star = i => [stars.xyz[3 * i], stars.xyz[3 * i + 1], stars.xyz[3 * i + 2]];
  const bandLo = Math.min(...levels.map(l => l.lo)) * RAD, bandHi = Math.max(...levels.map(l => l.hi)) * RAD;
  const tolPx = Math.max(6, 0.006 * Math.max(W, H));
  sky ??= ({ R }, cone) => {
    const out = [], xyz = stars.xyz;
    for (let i = 0; i < stars.N; i++) if (xyz[3 * i] * R[6] + xyz[3 * i + 1] * R[7] + xyz[3 * i + 2] * R[8] >= cone) out.push({ e: star(i), m: stars.v[i], i });
    return out;
  };
  let tried = 0, best = null;
  for (const flip of mirror === 'both' ? [false, true] : [!!mirror]) {
    const D = flip ? dets.map(d => ({ ...d, x: 2 * cx - d.x })) : dets, top = D.slice(0, N), n = top.length;
    if (n < 5) break;
    for (const mm of focals) {
      const f0 = mm / Math.hypot(36, 24) * diag, ray = (d, f) => norm([(cx - d.x) / f, (cy - d.y) / f, 1]);
      const rays = top.map(d => ray(d, f0)), field = diag / f0;
      // Levels whose quads fit the field (a deep level's many quads, in a
      // wide field, only waste time), and the stars to score on.
      const fits = levels.map((l, k) => k === 0 || field <= 4 * l.hi * RAD);
      const scoring = levels[fits.lastIndexOf(true)].stars;
      // Only the stars as many as five times the detections would be, in
      // a field this size (the index is brightest first): fainter ones
      // let chance hits lift wrong hypotheses in wide fields.
      const K = Math.min(scoring.N, Math.ceil(5 * n * 4 * Math.PI / (W * H / (f0 * f0))));
      const kept = [], keep = h => {
        const same = kept.findIndex(k => rotationAngle(k.R, h.R) < 1);
        if (same >= 0) { if (h.score > kept[same].score) kept[same] = h; return; }
        kept.push(h); kept.sort((a, b) => b.score - a.score); if (kept.length > 5) kept.pop();
      };
      // Score: how many of the bright detections fall on index stars.
      const score = (R, f) => {
        let s = 0;
        const used = new Set(), r = Math.min(tolPx / f, scoring.cell);
        for (const d of top) {
          const e = applyT(R, ray(d, f));
          let hit = -1, bd = r;
          sphereNear(scoring, e, m => { if (m >= K) return; const a = angle(star(m), e); if (a < bd) { bd = a; hit = m; } });
          if (hit >= 0 && !used.has(hit)) { used.add(hit); s++; }
        }
        return s;
      };
      search: for (let j = 1; j < n; j++) for (let i = 0; i < j; i++) {
        const sep = angle(rays[i], rays[j]);
        if (sep < 0.6 * bandLo || sep > 1.6 * bandHi) continue;
        const plane = tangentPlane(rays[i], rays[j]), A = plane(rays[i]), B = plane(rays[j]);
        const inside = [];
        for (let k = 0; k < j; k++) if (k !== i) { const p = plane(rays[k]); if (p && inCircle(A, B, p)) inside.push([k, p]); }
        for (let x = 0; x < inside.length; x++) for (let y = x + 1; y < inside.length; y++) {
          const ids = [i, j, inside[x][0], inside[y][0]], q = quadCode(A, B, inside[x][1], inside[y][1]);
          for (const v of codeVariants(q, index.tol)) for (const m of lookupQuads(index, v.code)) {
            const size = sizes[m];
            if (!fits[level[m]] || size < 0.6 * sep || size > 1.6 * sep) continue;
            const [ia, ib, ic, id] = v.order.map(k => ids[k]), sa = star(quads[4 * m]), sb = star(quads[4 * m + 1]);
            // The focal length that gives A–B its catalog separation.
            let lo = 0.4 * f0, hi = 2.5 * f0;
            for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (angle(ray(top[ia], mid), ray(top[ib], mid)) > size) lo = mid; else hi = mid; }
            const f = (lo + hi) / 2, R = triad(ray(top[ia], f), ray(top[ib], f), sa, sb);
            // The quad's own C and D must land on theirs.
            const tq = Math.max(tolPx / f, 0.03 * size);
            if (angle(applyT(R, ray(top[ic], f)), star(quads[4 * m + 2])) > tq || angle(applyT(R, ray(top[id], f)), star(quads[4 * m + 3])) > tq) continue;
            tried++;
            const s = score(R, f);
            if (s >= 5) keep({ score: s, R, f });
          }
        }
        if (kept.length && kept[0].score >= Math.max(8, 0.4 * n)) break search;
      }
      if (!kept.length) continue;
      const r = confirm(kept, D, sky, { W, H, cx, cy }, { mirror: flip, above: -2, tried, minOdds, maxRms });
      if (r.ok) return { ...r, focal35: r.cam.f / diag * Math.hypot(36, 24), ms: now() - t0 };
      if (!best || r.logOdds > best.logOdds) best = r;
    }
  }
  return { ...(best || { why: 'no match' }), ok: false, tried, ms: now() - t0 };
}

// Solve with no metadata up to a phone zoom (5, 10 or 20; QUAD_LEVELS), a
// level at a time: the wide index first (0.2 s), and only if it fails the
// next level, built from the star file (Coelum's readStars: to magnitude 8
// at least for 10×, 10 for 20×) and dropped before the next, so that most
// pictures cost little and none holds more than one level's index. The
// narrow levels try both handednesses (a telescope's star diagonal
// mirrors). `progress(zoom)` is told each level as it starts. The result
// of solveQuads, with the level's zoom, the index's building time and the
// catalog (catalogStars) its star indices (i) refer to.
export function solveZoom(dets, image, { chart, file = null, zoom = 5, progress = () => {} } = {}) {
  let last = null;
  for (const L of QUAD_LEVELS) {
    if (L.zoom > zoom || (L.zoom > 5 && !(file?.depth >= L.limit))) break;
    progress(L.zoom);
    const stars = catalogStars({ chart, file: L.zoom > 5 ? file : null, limit: L.zoom > 5 ? L.limit : 99 });
    const index = quadIndex(stars, { levels: [L] });
    const r = solveQuads(dets, index, null, image, L.zoom > 5 ? { focals: [26 * L.zoom], mirror: 'both' } : {});
    last = { ...r, zoom: L.zoom, indexMs: index.ms, catalog: stars };
    if (r.ok) break;
  }
  return last ?? { ok: false, why: 'no level', zoom: 0 };
}

// Refinement: mutual nearest matches against deeper stars and more
// detections, Gauss–Newton on rotation and ln f, the distortion only from
// the third round (freed early, on partly wrong matches, it bends into a
// false fit), the match radius shrinking to 3 rms. A poor fit restarts once
// from its own pose. Then the odds that chance alone matches as many of the
// 40 brightest detections (binomial tail at the catalog's density).
function refine(dets, sky, cam0, above) {
  const { W, H } = cam0, D = dets.slice(0, 150);
  const inImage = (c, most = 2.5 * D.length + 20) => {
    const out = [];
    for (const s of sky) {
      if (s.e[2] < above) continue;
      const p = project(c, s.e);
      if (p && p[0] >= 0 && p[1] >= 0 && p[0] < W && p[1] < H) { out.push({ s, p }); if (out.length >= most) break; }
    }
    return out;
  };
  const rmsOf = (c, matches) => Math.sqrt(matches.reduce((a, [d, st]) => { const p = project(c, st.s.e); return a + (p ? (p[0] - d.x) ** 2 + (p[1] - d.y) ** 2 : 1e6); }, 0) / matches.length);
  const pass = start => {
    let cam = start, radius = Math.max(6, 0.006 * Math.max(W, H)), matches = [], rms = 0;
    for (let round = 0; round < 6; round++) {
      matches = mutual(D, inImage(cam), radius);
      if (matches.length < 4) break;
      const wide = Math.atan(Math.max(W, H) / 2 / cam.f) > 15 * RAD;
      cam = fit(cam, matches.map(([d, st]) => [d, st.s.e]), round >= 2 && matches.length >= (wide ? 10 : 20));
      const res = matches.map(([d, st]) => { const p = project(cam, st.s.e); return p ? Math.hypot(p[0] - d.x, p[1] - d.y) : 1e3; });
      rms = Math.sqrt(res.reduce((a, b) => a + b * b, 0) / res.length);
      radius = Math.max(2, Math.min(radius, 3 * rms + 1));
    }
    return { cam, matches, rms };
  };
  let best = pass(cam0);
  if (best.rms > 2.5) {
    const again = pass({ ...best.cam, k1: 0, k2: 0 });
    if (again.matches.length >= 4 && again.rms < best.rms) best = again;
  }
  const { cam, matches, rms } = best, Nv = Math.min(D.length, 40), stars = inImage(cam), rv = Math.max(2, 3 * rms);
  const m = mutual(D.slice(0, Nv), stars, rv).length, p = Math.min(.5, stars.length * Math.PI * rv * rv / (W * H));
  // Verified on the fit above; then grown out to the corners.
  return { ...grow(best), core: { n: matches.length, rms }, logP: log10BinomialTail(Nv, m, p) };

  // Wide lenses bend most at the borders, where the first fit has few
  // matches (its radius shrinks to 3 rms; vignetting dims the stars there,
  // below the 150 brightest), so its distortion is extrapolated and the
  // corners are off by several pixels. Out ring by ring (in units of the
  // half diagonal): match the next one with a wider radius, then fit with
  // the distortion and the optical centre, and match again at 3 rms. The
  // centre matters: a cropped photo's is off the middle of the frame (by
  // 40–60 px in two web photos), and the radial distortion, bent to make
  // up for it, puts the corners off. A ring that worsens the fit clearly,
  // or moves the centre more than a quarter of the frame, is left out, and
  // growth stops there.
  function grow(core) {
    const wide = Math.atan(Math.hypot(W, H) / 2 / core.cam.f) > 15 * RAD;
    if (!wide || core.matches.length < 10) return { ...core, n: core.matches.length };
    const half = Math.hypot(W, H) / 2, all = dets.slice(0, 400), limit = Math.max(2.5, 1.5 * core.rms);
    const ring = (c, zone) => (x, y) => Math.hypot(x - c.cx, y - c.cy) < zone * half;
    let { cam, matches, rms } = core;
    for (const zone of [0.6, 0.75, 0.9, 1.05, 1.3]) {
      let c = cam, m = [], r = rms;
      for (const wider of [1.5, 1, 1]) {
        // As many catalog stars as detections, the brightest: more would
        // let a wide radius find wrong neighbours in a dense field.
        const within = ring(c, zone), D = all.filter(d => within(d.x, d.y));
        const stars = inImage(c, 4 * all.length).filter(st => within(...st.p)).slice(0, Math.round(1.2 * D.length));
        m = mutual(D, stars, wider * Math.max(2, 3 * r + 1));
        if (m.length < 10) break;
        c = fit(c, m.map(([d, st]) => [d, st.s.e]), true, true);
        // Outliers (beyond 2.5 robust sigmas) out, and fit again.
        const res = m.map(([d, st]) => { const p = project(c, st.s.e); return p ? Math.hypot(p[0] - d.x, p[1] - d.y) : Infinity; });
        const cut = Math.max(1.5, 2.5 * 1.48 * [...res].sort((a, b) => a - b)[res.length >> 1]);
        m = m.filter((_, k) => res[k] <= cut);
        if (m.length < 10) break;
        c = fit(c, m.map(([d, st]) => [d, st.s.e]), true, true);
        r = rmsOf(c, m);
      }
      // Fewer matches than the fit so far had in this ring: no gain.
      const before = matches.filter(([d]) => ring(cam, zone)(d.x, d.y)).length;
      if (m.length < before || r > limit || Math.abs(c.cx - W / 2) > W / 4 || Math.abs(c.cy - H / 2) > H / 4) continue;
      cam = c; matches = m; rms = r;
    }
    return { cam, matches, rms, n: matches.length };
  }
}
function mutual(D, stars, r) {
  const out = [], r2 = r * r;
  const bestStar = D.map(d => { let b = -1, bd = r2; stars.forEach((st, k) => { const q = (st.p[0] - d.x) ** 2 + (st.p[1] - d.y) ** 2; if (q < bd) { bd = q; b = k; } }); return b; });
  stars.forEach((st, k) => {
    let b = -1, bd = r2;
    D.forEach((d, i) => { const q = (st.p[0] - d.x) ** 2 + (st.p[1] - d.y) ** 2; if (q < bd) { bd = q; b = i; } });
    if (b >= 0 && bestStar[b] === k) out.push([D[b], st]);
  });
  return out;
}
// Gauss–Newton on [rotation (3), ln f, k1, k2], numeric Jacobian.
// `centre`: the optical centre (cx, cy) too, for the fit out to the
// corners of a wide field.
function fit(cam, pairs, fitK, centre = false) {
  const extra = fitK && centre ? ['cx', 'cy'] : [], np = (fitK ? 6 : 4) + extra.length;
  const at = q => {
    const c = { ...cam, R: mul(expRot([q[0], q[1], q[2]]), cam.R), f: cam.f * Math.exp(q[3]), k1: fitK ? q[4] : cam.k1, k2: fitK ? q[5] : cam.k2 };
    extra.forEach((key, k) => { c[key] = q[6 + k]; });
    return c;
  };
  const resid = q => { const c = at(q), r = []; for (const [d, e] of pairs) { const p = project(c, e); r.push(p ? p[0] - d.x : 1e3, p ? p[1] - d.y : 1e3); } return r; };
  let q = [0, 0, 0, 0, cam.k1 || 0, cam.k2 || 0, ...extra.map(key => cam[key] || 0)].slice(0, np);
  for (let it = 0; it < 8; it++) {
    const r0 = resid(q), J = [];
    for (let k = 0; k < np; k++) { const h = k < 4 ? 1e-6 : k < 6 ? 1e-5 : 1e-3, q2 = q.slice(); q2[k] += h; const r1 = resid(q2); J.push(r1.map((v, i) => (v - r0[i]) / h)); }
    const A = J.map((a, i) => J.map((b, j) => a.reduce((s, v, n) => s + v * b[n], 0) + (i === j ? 1e-9 : 0)));
    const dq = solveLinear(A, J.map(c => -c.reduce((s, v, i) => s + v * r0[i], 0)));
    if (!dq) break;
    q = q.map((v, k) => v + dq[k]);
    if (Math.hypot(...dq.slice(0, 4)) < 1e-9) break;
  }
  return at(q);
}
function solveLinear(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-15) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
// log10 P(X ≥ m), X ~ Binomial(n, p).
function log10BinomialTail(n, m, p) {
  const lg = [0];
  for (let i = 1; i <= n; i++) lg[i] = lg[i - 1] + Math.log(i);
  let s = 0;
  for (let k = m; k <= n; k++) s += Math.exp(lg[n] - lg[k] - lg[n - k] + k * Math.log(p) + (n - k) * Math.log1p(-p));
  return Math.log10(Math.max(s, 1e-300));
}

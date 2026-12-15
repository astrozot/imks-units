// Lens calibration from panning: the gyro says how far the phone turned, the
// video how the scene moved; together they give the focal length in video
// pixels, whatever the lens, crop or stabilisation. The same frame pairs,
// compared at different time offsets, give the video's delay behind the
// orientation sensors. Pure functions (no DOM), so Node can test them.
//
// Distant scenery seen by a turning camera moves as a pure rotation. Frames
// are matched with that model (for an assumed focal length); the fit then
// asks which true focal length would make the sensors' rotation look like
// the measured one under the same assumption and weights.
//
// Image cameras here: x right, y down, z forward; pixel offsets from the
// frame's centre. A pair's rotation R maps directions seen in the first
// frame to the second: c1 = R c0 (row-major 3×3).

// Luminance bytes of an RGBA frame (kept while panning: 30 kB a frame).
export function grayBytes(rgba, width, height) {
  const out = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2]) >> 8;
  return out;
}
// A grey frame, normalised to zero mean and unit variance so that exposure
// changes while panning do not look like motion. From RGBA (4 bytes a
// pixel) or luminance bytes.
export function grayFrame(pixels, width, height) {
  const n = width * height, g = new Float32Array(n), step = pixels.length === n ? 1 : 4;
  let sum = 0;
  for (let i = 0, j = 0; i < n; i++, j += step) { const v = step === 1 ? pixels[i] : .299 * pixels[j] + .587 * pixels[j + 1] + .114 * pixels[j + 2]; g[i] = v; sum += v; }
  const mean = sum / n; let variance = 0;
  for (let i = 0; i < n; i++) { g[i] -= mean; variance += g[i] * g[i]; }
  const scale = 1 / Math.sqrt(variance / n || 1);
  for (let i = 0; i < n; i++) g[i] *= scale;
  return { data: g, width, height, contrast: Math.sqrt(variance / n) };
}

const half = ({ data, width, height }) => {
  const w = width >> 1, h = height >> 1, out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 2 * y * width + 2 * x;
    out[y * w + x] = .25 * (data[i] + data[i + 1] + data[i + width] + data[i + width + 1]);
  }
  return { data: out, width: w, height: h };
};
export const pyramid = (frame, levels = 3) => {
  const out = [frame];
  while (out.length < levels && out.at(-1).width >= 32 && out.at(-1).height >= 32) out.push(half(out.at(-1)));
  return out;
};
const sample = (data, width, height, x, y) => {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) return NaN;
  const fx = x - x0, fy = y - y0, i = y0 * width + x0;
  return (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + width] * (1 - fx) + data[i + width + 1] * fx) * fy;
};
const solve3 = (A, b) => {
  const [a, bb, c, d, e, f] = [A[0], A[1], A[2], A[4], A[5], A[8]];
  // Symmetric 3×3 (a b c / b d e / c e f) by Cramer's rule.
  const det = a * (d * f - e * e) - bb * (bb * f - c * e) + c * (bb * e - c * d);
  if (!(Math.abs(det) > 1e-18)) return null;
  const inv = [d * f - e * e, c * e - bb * f, bb * e - c * d, c * e - bb * f, a * f - c * c, bb * c - a * e, bb * e - c * d, bb * c - a * e, a * d - bb * bb];
  return [0, 1, 2].map(r => (inv[3 * r] * b[0] + inv[3 * r + 1] * b[1] + inv[3 * r + 2] * b[2]) / det);
};

// --- Rotations (row-major 3×3).
export const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
export const transpose = a => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
export function expRotation([x, y, z]) {
  const t = Math.hypot(x, y, z);
  if (t < 1e-12) return [1, -z, y, z, 1, -x, -y, x, 1];
  const k = [x / t, y / t, z / t], c = Math.cos(t), s = Math.sin(t), v = 1 - c;
  return [c + k[0] * k[0] * v, k[0] * k[1] * v - k[2] * s, k[0] * k[2] * v + k[1] * s,
    k[1] * k[0] * v + k[2] * s, c + k[1] * k[1] * v, k[1] * k[2] * v - k[0] * s,
    k[2] * k[0] * v - k[1] * s, k[2] * k[1] * v + k[0] * s, c + k[2] * k[2] * v];
}
export function logRotation(R) {
  const c = Math.max(-1, Math.min(1, (R[0] + R[4] + R[8] - 1) / 2)), t = Math.acos(c), k = t < 1e-9 ? .5 : t / (2 * Math.sin(t));
  return [k * (R[7] - R[5]), k * (R[2] - R[6]), k * (R[3] - R[1])];
}
// The phone cameras of js/phoneorientation.js have rows (negative screen
// x, screen up, forward); as image cameras (x right, y down, z forward):
const image = r => [-r[0], -r[1], -r[2], -r[3], -r[4], -r[5], r[6], r[7], r[8]];
// The rotation between frames taken with world-to-camera rotations r0, r1.
export const relativeRotation = (r0, r1) => mul(image(r1), transpose(image(r0)));

// Where the pixel (X, Y) of the first frame goes under rotation R for focal
// length f, with the derivative of that position for a small extra rotation
// δ applied after R (c → c + δ × c).
function warp(R, f, X, Y, jacobian = false) {
  const a = X / f, b = Y / f;
  const c0 = R[0] * a + R[1] * b + R[2], c1 = R[3] * a + R[4] * b + R[5], c2 = R[6] * a + R[7] * b + R[8];
  if (!(c2 > .05)) return null;
  const x = f * c0 / c2, y = f * c1 / c2;
  if (!jacobian) return [x, y];
  // d(δ × c)/dδ rows: [0, c2, −c1], [−c2, 0, c0], [c1, −c0, 0].
  const k = f / c2, u = c0 / c2, v = c1 / c2;
  return [x, y, [k * (-u * c1), k * (c2 + u * c0), k * (-c1)], [k * (-c2 - v * c1), k * (v * c0), k * c0]];
}

// How the scene turned from `ref` to `cur` (pyramids of grey frames), for
// focal length `focal` (pixels of the finest level), by robust Lucas–Kanade
// with symmetric gradients from a guess (the gyro's rotation). Returns the
// rotation and where the detail was, or null where the view has too little
// detail to tell.
export function measureRotation(ref, cur, focal, guess = [1, 0, 0, 0, 1, 0, 0, 0, 1]) {
  let R = [...guess], texture = 0, residual = Infinity, cells = null;
  const NX = 8, NY = 6, margin = 2;
  for (let level = ref.length - 1; level >= 0; level--) {
    const A = ref[level], B = cur[level], { width: w, height: h } = A, cx = (w - 1) / 2, cy = (h - 1) / 2, f = focal / 2 ** level;
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h), bx = new Float32Array(w * h), by = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      gx[i] = .5 * (A.data[i + 1] - A.data[i - 1]); gy[i] = .5 * (A.data[i + w] - A.data[i - w]);
      bx[i] = .5 * (B.data[i + 1] - B.data[i - 1]); by[i] = .5 * (B.data[i + w] - B.data[i - w]);
    }
    const flat = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) flat[i] = gx[i] * gx[i] + gy[i] * gy[i] + bx[i] * bx[i] + by[i] * by[i] < 1e-4 ? 1 : 0;
    for (let iteration = 0; iteration < 10; iteration++) {
      const H = new Float64Array(9), g = new Float64Array(3), sx = new Float64Array(NX * NY), sy = new Float64Array(NX * NY);
      let sum = 0, count = 0, t0 = 0, t1 = 0, t2 = 0;
      const [r0, r1, r2, r3, r4, r5, r6, r7, r8] = R;
      for (let y = margin; y < h - margin; y++) for (let x = margin; x < w - margin; x++) {
        // warp(R, f, X, Y, true), inlined: this loop is the calibration's cost.
        const i = y * w + x, a = (x - cx) / f, b = (y - cy) / f;
        const c0 = r0 * a + r1 * b + r2, c1 = r3 * a + r4 * b + r5, c2 = r6 * a + r7 * b + r8;
        if (!(c2 > .05)) continue;
        const u = f * c0 / c2 + cx, t = f * c1 / c2 + cy;
        if (u < 0 || t < 0 || u >= w - 1 || t >= h - 1) continue;
        count++;
        // Plain pixels (sky) cannot tell a motion: skip their arithmetic.
        if (flat[i]) continue;
        const value = sample(B.data, w, h, u, t);
        // Symmetric (ESM) gradients remove Lucas–Kanade's bias towards too
        // small motions. A turn of a few degrees barely rotates them.
        const ax = .5 * (gx[i] + sample(bx, w, h, u, t)), ay = .5 * (gy[i] + sample(by, w, h, u, t)), e = value - A.data[i];
        const k = f / c2, pu = c0 / c2, pv = c1 / c2;
        const j0 = ax * k * (-pu * c1) + ay * k * (-c2 - pv * c1), j1 = ax * k * (c2 + pu * c0) + ay * k * (pv * c0), j2 = ax * k * (-c1) + ay * k * c0;
        // Huber weights: moving clouds, people or birds should not pull.
        const weight = Math.abs(e) < 1 ? 1 : 1 / Math.abs(e);
        H[0] += weight * j0 * j0; H[1] += weight * j0 * j1; H[2] += weight * j0 * j2; H[4] += weight * j1 * j1; H[5] += weight * j1 * j2; H[8] += weight * j2 * j2;
        g[0] += weight * j0 * e; g[1] += weight * j1 * e; g[2] += weight * j2 * e;
        sum += weight * e * e;
        t0 += ax * ax; t1 += ax * ay; t2 += ay * ay;
        const cell = Math.min(NY - 1, Math.floor(y * NY / h)) * NX + Math.min(NX - 1, Math.floor(x * NX / w));
        sx[cell] += weight * ax * ax; sy[cell] += weight * ay * ay;
      }
      if (count < w * h * .25) return null;
      H[3] = H[1]; H[6] = H[2]; H[7] = H[5];
      const delta = solve3(H, g);
      if (!delta) return null;
      R = mul(expRotation(delta.map(d => -d)), R);
      residual = sum / count;
      // The weaker direction of the gradients: a view of plain sky or fog
      // cannot fix a motion.
      const tr = t0 + t2, det = t0 * t2 - t1 * t1;
      texture = (tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det))) / count;
      if (level === 0) cells = detailCells(sx, sy, w, h, NX, NY);
      if (Math.hypot(...delta) * f < .005) break;
    }
  }
  if (!(texture > .004) || !(residual < .5)) return null;
  return { rotation: R, residual, texture, cells };
}

// Where the detail is: the measured rotation is a weighted fit to the local
// motions, x weighted by the horizontal gradients, y by the vertical ones,
// over the pixels in both frames. Cells of a grid: centre (pixels from the
// frame's centre, y down) and normalised weights.
function detailCells(sx2, sy2, w, h, nx, ny) {
  const cells = [];
  let sx = 0, sy = 0;
  for (let k = 0; k < nx * ny; k++) { sx += sx2[k]; sy += sy2[k]; }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, wx = sx2[k] / (sx || 1), wy = sy2[k] / (sy || 1);
    if (wx + wy > 1e-4) cells.push([(i + .5) * w / nx - .5 - (w - 1) / 2, (j + .5) * h / ny - .5 - (h - 1) / 2, wx, wy]);
  }
  return cells;
}

// The rotation the measurement (done for focal length `assumed`) should
// report when the camera truly turned by R with focal length f: the same
// weighted fit, to the true motion of the detail cells.
export function expectedRotation(R, f, assumed, cells) {
  if (Math.abs(f / assumed - 1) < 1e-9 || !cells?.length) return R;
  const targets = cells.map(([X, Y]) => warp(R, f, X, Y));
  if (targets.some(t => !t)) return null;
  let Q = [...R];
  for (let iteration = 0; iteration < 3; iteration++) {
    const H = new Float64Array(9), g = new Float64Array(3);
    for (let k = 0; k < cells.length; k++) {
      const [X, Y, wx, wy] = cells[k], p = warp(Q, assumed, X, Y, true);
      if (!p) return null;
      for (const [w, J, e] of [[wx, p[2], p[0] - targets[k][0]], [wy, p[3], p[1] - targets[k][1]]]) {
        for (let r = 0; r < 3; r++) { g[r] += w * J[r] * e; for (let c = 0; c < 3; c++) H[3 * r + c] += w * J[r] * J[c]; }
      }
    }
    const delta = solve3(H, g);
    if (!delta) return null;
    Q = mul(expRotation(delta.map(d => -d)), Q);
    if (Math.hypot(...delta) < 1e-9) break;
  }
  return Q;
}

// Where the centre of a frame taken with phone camera r0 appears in one
// taken with r1, in units of the focal length (x right, y down): for
// progress and reversals while panning.
export function predictShift(r0, r1) {
  const p = warp(relativeRotation(r0, r1), 1, 0, 0);
  return p && [p[0], p[1]];
}

// Squared mismatches (pixels²) of the pairs for true focal length f and
// delay; truncated so that a bad pair cannot dominate.
const CAP = 2.25;
function cost(pairs, rotationAt, f, delay) {
  let total = 0, n = 0;
  for (const pair of pairs) {
    const r0 = rotationAt(pair.t0 - delay), r1 = rotationAt(pair.t1 - delay);
    if (!r0 || !r1) continue;
    const Q = expectedRotation(relativeRotation(r0, r1), f, pair.focal, pair.cells);
    if (!Q) continue;
    const e = logRotation(mul(pair.rotation, transpose(Q))), d2 = (e[0] ** 2 + e[1] ** 2 + e[2] ** 2) * pair.focal ** 2;
    total += Math.min(d2, CAP); n++;
  }
  return n ? { value: total / n, n } : null;
}
// Minimum of a function on [a, b] (golden section).
function golden(fn, a, b, steps = 24) {
  const g = (Math.sqrt(5) - 1) / 2;
  let c = b - g * (b - a), d = a + g * (b - a), fc = fn(c), fd = fn(d);
  for (let i = 0; i < steps; i++) {
    if (fc < fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = fn(c); }
    else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = fn(d); }
  }
  return (a + b) / 2;
}

// The focal length (in the pairs' pixels) and the video delay (ms) that best
// match the measured rotations to the sensors'. rotationAt(t) gives the phone
// camera at a time (ms) in the pairs' clock. Pairs: { t0, t1, rotation,
// cells, focal (assumed) }. Null if the panning did not constrain them.
export function fitLens(pairs, rotationAt, { delays = [-40, 300], step = 10 } = {}) {
  if (pairs.length < 12) return null;
  const assumed = pairs[0].focal;
  let f = assumed, delay = 0;
  const value = (f, d) => cost(pairs, rotationAt, f, d)?.value ?? Infinity;
  for (let round = 0; round < 3; round++) {
    // The delay for this focal length: a scan, then a parabola.
    const scan = [];
    for (let d = delays[0]; d <= delays[1]; d += step) scan.push([d, value(f, d)]);
    const i = scan.reduce((best, x, k) => (x[1] < scan[best][1] ? k : best), 0);
    delay = scan[i][0];
    if (i > 0 && i < scan.length - 1) {
      const [a, b, c] = [scan[i - 1][1], scan[i][1], scan[i + 1][1]], den = a - 2 * b + c;
      if (den > 0) delay += step * (a - c) / (2 * den);
    }
    // The focal length for this delay.
    f = Math.exp(golden(x => value(Math.exp(x), delay), Math.log(f / 2.5), Math.log(f * 2.5), 30));
    step = Math.max(2, step / 2.5); delays = [delay - 4 * step, delay + 4 * step];
  }
  const best = cost(pairs, rotationAt, f, delay);
  if (!best || best.n < 12) return null;
  // Uncertainty from the curvature of the cost (pairs share frames, so not
  // independent: three times the formal error).
  const h = .01, curvature = (value(f * (1 + h), delay) - 2 * best.value + value(f * (1 - h), delay)) / (h * h);
  const relativeError = curvature > 0 ? 3 * Math.sqrt(2 * best.value / (best.n * curvature)) : Infinity;
  return { focal: f, delay, rms: Math.sqrt(best.value), n: best.n, relativeError, assumed };
}

// The whole calibration from recorded frames: { t, gray (bytes), width,
// height } in the frames' clock, rotationAt(t) the phone camera then, and
// the lens's assumed focal length (frame pixels). Pairs of frames up to
// ~6° or 0.35 s apart are matched, the fit made; if the focal length moved,
// the frames are matched again with the new one. Async: it yields to the
// page between frames. onProgress(0…1).
export async function calibrateFrames(frames, rotationAt, assumed, { delay = 50, onProgress = () => {}, passes = 2 } = {}) {
  const yieldNow = () => new Promise(resolve => setTimeout(resolve, 0));
  const levels = new Map(), level = i => {
    if (!levels.has(i)) { const f = frames[i]; levels.set(i, f.gray ? pyramid(grayFrame(f.gray, f.width, f.height)) : null); }
    return levels.get(i);
  };
  // Detail enough in each frame (plain sky, fog or a covered lens: none).
  const usable = frames.map(f => { let s = 0, s2 = 0; for (const v of f.gray) { s += v; s2 += v * v; } const m = s / f.gray.length; return Math.sqrt(s2 / f.gray.length - m * m) >= 4; });
  let fit = null;
  for (let pass = 0; pass < passes; pass++) {
    const pairs = [];
    let ref = -1;
    for (let i = 0; i < frames.length; i++) {
      if (i % 4 === 0) { onProgress((pass + i / frames.length) / passes); await yieldNow(); }
      const r = rotationAt(frames[i].t - delay);
      if (!usable[i] || !r) { ref = -1; continue; }
      if (ref < 0) { ref = i; continue; }
      const r0 = rotationAt(frames[ref].t - delay), turn = relativeRotation(r0, r);
      const m = measureRotation(level(ref), level(i), assumed, turn);
      if (m) pairs.push({ t0: frames[ref].t, t1: frames[i].t, rotation: m.rotation, cells: m.cells, focal: assumed });
      if (!m || Math.hypot(...logRotation(turn)) > .1 || frames[i].t - frames[ref].t > 350) { levels.delete(ref); ref = i; }
    }
    fit = fitLens(pairs, rotationAt);
    if (!fit) return null;
    fit.pairs = pairs.length; fit.passes = pass + 1;
    if (Math.abs(fit.focal / assumed - 1) < .02) break;
    assumed = fit.focal; delay = fit.delay;
  }
  onProgress(1);
  return fit;
}

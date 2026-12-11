// The Sun's and Moon's discs as refraction shows them (refraction.js
// tables): the disc is painted unrefracted in a small canvas, in a frame
// whose y axis points down the local vertical, then copied row by row onto
// the sky, each screen row (an apparent elevation) taken from the row of the
// disc at the true elevation seen there. Squashing, mirage images (inverted
// slices under the horizon) and stacked slices follow, and, drawn per
// colour channel with each channel's table, the dispersion (the green rim
// on top, red below). Light is added ('lighter') to the sky already drawn.
import { trueElevation, imageRange, rayColumns, apparentElevation } from './refraction.js';
import { columnTransmission, displayRadiance } from './scattering.js';

const D2R = Math.PI / 180;
// Unit vector (east, north, up) of an azimuth (degrees) and elevation (rad).
const vectorOf = (az, e) => [Math.cos(e) * Math.sin(az * D2R), Math.cos(e) * Math.cos(az * D2R), Math.sin(e)];

// The screen frame of a disc at true elevation alt (rad), azimuth az (deg),
// angular radius rho (rad): the apparent elevations its images span (all
// channels in `channels`), the anchor (screen point of the middle one), the
// down direction there and the scale (px per rad). project(vector) → {x, y}
// in CSS px, or null. Null when no image is seen.
export function discFrame(table, { project, az, alt, rho, channels = [1] }) {
  let lo = Infinity, hi = -Infinity;
  for (const c of channels) { const r = imageRange(table, alt - rho, alt + rho, c); if (r) { lo = Math.min(lo, r[0]); hi = Math.max(hi, r[1]); } }
  if (!(lo <= hi)) return null;
  const mid = Math.max(lo, Math.min(hi, apparentElevation(table, alt))), d = 2e-4;
  const p0 = project(vectorOf(az, mid)), p1 = project(vectorOf(az, mid - d));
  if (!p0 || !p1) return null;
  const dx = p1.x - p0.x, dy = p1.y - p0.y, len = Math.hypot(dx, dy);
  if (!(len > 0)) return null;
  return { lo, hi, mid, x: p0.x, y: p0.y, ux: dx / len, uy: dy / len, pxPerRad: len / d, angle: Math.atan2(-dx / len, dy / len) };
}

// Copy a disc's rows. frame: discFrame's; sources: [{ c (channel table),
// canvas (the disc unrefracted, centred, radius rho in canvas px at `scale`
// px per CSS px of the frame: size ≈ 2·rho·pxPerRad·scale), scale, gain(e)
// → 0–1 (optional: the row's alpha) }]; bounds: { W, H } to skip rows off
// screen; maxRows: at most this many rows (larger steps when zoomed in).
// The rows are resampled here, in JavaScript, into one image added to the
// sky with a single drawImage: WebKit copies sub-pixel slices of a canvas
// unevenly (the slices of a uniform disc came out in bright and dark
// stripes, varying with the disc's sub-pixel position).
const rowCanvas = typeof document === 'undefined' ? null : document.createElement('canvas');
const sourcePixels = new Map();
export function drawRefractedRows(ctx, table, frame, { alt, rho, sources, bounds = null, maxRows = 600, step: minStep = 0.5 }) {
  const { lo, hi, mid, pxPerRad } = frame, top = -(hi - mid) * pxPerRad, bottom = (mid - lo) * pxPerRad;
  const step = Math.max(minStep, (bottom - top) / maxRows), R = rho * pxPerRad;
  const rows = Math.max(1, Math.ceil((bottom - top) / step)), k0 = sources[0].scale, width = sources[0].canvas.width;
  // One padding row and column of black on each side, so the image's own
  // edges (filtered when drawn) add nothing.
  const ow = width + 2, oh = rows + 2, sum = new Float32Array(ow * oh * 3);
  const reach = R + 2;
  for (const s of sources) {
    const size = s.canvas.width, centre = size / 2, k = s.scale;
    if (size !== width || k !== k0) throw new Error('Disc sources must share one size');
    // Premultiplied colour (what 'lighter' adds), read once per source.
    const raw = s.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, size, size).data;
    let px = sourcePixels.get(s.canvas);
    if (!px || px.length !== size * size * 3) { px = new Float32Array(size * size * 3); sourcePixels.set(s.canvas, px); }
    for (let i = 0, j = 0; i < raw.length; i += 4, j += 3) { const a = raw[i + 3] / 255; px[j] = raw[i] * a; px[j + 1] = raw[i + 1] * a; px[j + 2] = raw[i + 2] * a; }
    for (let r = 0; r < rows; r++) {
      const y = top + (r + 0.5) * step;
      if (bounds) {
        const sx = frame.x + y * frame.ux, sy = frame.y + y * frame.uy;
        if (sx < -reach || sx > bounds.W + reach || sy < -reach || sy > bounds.H + reach) continue;
      }
      const e = mid - y / pxPerRad, de = step / 2 / pxPerRad;
      const a = trueElevation(table, e, s.c);
      if (!(Math.abs(a - alt) <= rho)) continue;
      const gain = Math.min(1, s.gain ? s.gain(e) : 1);
      if (!(gain > 0.002)) continue;
      const a1 = trueElevation(table, e + de, s.c), a2 = trueElevation(table, e - de, s.c);
      const span = Number.isFinite(a1) && Number.isFinite(a2) ? Math.abs(a1 - a2) : 2 * de;
      // The disc's rows this screen row shows, box filtered: [y0, y1) in
      // source px (at least one pixel wide, i.e. linear interpolation when
      // the disc is stretched).
      const sh = Math.max(1, span * pxPerRad * k), c0 = centre - (a - alt) * pxPerRad * k;
      const y0 = c0 - sh / 2, y1 = c0 + sh / 2, w = gain / sh, out = ((r + 1) * ow + 1) * 3;
      for (let sy = Math.max(0, Math.floor(y0)), end = Math.min(size, Math.ceil(y1)); sy < end; sy++) {
        const f = (Math.min(y1, sy + 1) - Math.max(y0, sy)) * w;
        if (!(f > 0)) continue;
        for (let x = 0, i = sy * size * 3, o = out; x < size; x++, i += 3, o += 3) { sum[o] += px[i] * f; sum[o + 1] += px[i + 1] * f; sum[o + 2] += px[i + 2] * f; }
      }
    }
  }
  if (rowCanvas.width !== ow || rowCanvas.height !== oh) { rowCanvas.width = ow; rowCanvas.height = oh; }
  const g = rowCanvas.getContext('2d'), image = g.createImageData(ow, oh), d = image.data;
  for (let i = 0, j = 0; j < sum.length; i += 4, j += 3) { d[i] = sum[j]; d[i + 1] = sum[j + 1]; d[i + 2] = sum[j + 2]; d[i + 3] = 255; }
  g.putImageData(image, 0, 0);
  ctx.save();
  ctx.translate(frame.x, frame.y); ctx.rotate(frame.angle);
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1;
  ctx.drawImage(rowCanvas, 0, 0, ow, oh, -ow / k0 / 2, top - step, ow / k0, oh * step);
  ctx.restore();
}

// The display (0–1, sRGB) increase of sky X0 by disc light X: both exposed
// radiances, the sky's display curve.
export const addedLight = (X0, X) => { const a = displayRadiance(X0, 1), b = displayRadiance(X0.map((x, k) => x + X[k]), 1); return a.map((v, k) => Math.max(0, b[k] - v)); };

// Solar limb darkening, I(μ) = 1 − u(1 − μ), per channel.
const LIMB = [0.5, 0.6, 0.75];
const sunCanvases = [0, 1, 2].map(() => typeof document === 'undefined' ? null : document.createElement('canvas'));
// The Sun: surface brightness (irradiance over solid angle, limb darkened)
// times the transmission along each row's refracted ray, added to the sky
// (X0: exposed sky radiance at the disc) on the sky's display curve; one
// pass per channel with its own table (dispersion). physical: physicalSky's
// (medium, exposure). Returns the frame (null: not seen).
export function drawRefractedSun(ctx, table, { project, az, alt, rho, physical, X0, scale = 1, bounds = null, moving = false, flux = 1 }) {
  const frame = discFrame(table, { project, az, alt, rho, channels: [0, 1, 2] });
  if (!frame) return null;
  const L = flux * physical.exposure / (Math.PI * rho * rho), cols = [0, 0, 0], T = [0, 0, 0];
  const transmission = e => rayColumns(table, e, cols) ? columnTransmission(physical.medium, cols, T) : null;
  const T0 = transmission(Math.max(frame.lo, Math.min(frame.hi, frame.mid))) || [0, 0, 0];
  // Each channel's canvas: the limb profile as a fraction of the centre's
  // added light (the display curve is not linear: a saturated disc shows
  // no limb darkening, a dimmed one does), white in its channel.
  const Rpx = rho * frame.pxPerRad, k = Math.min(scale, 1024 / (2 * Rpx + 4)), size = Math.max(4, Math.ceil((2 * Rpx + 4) * k));
  const centre = addedLight(X0, T0.map(t => t * L));
  const sources = [0, 1, 2].map(c => {
    const canvas = sunCanvases[c];
    if (canvas.width !== size || canvas.height !== size) { canvas.width = size; canvas.height = size; }
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, size, size);
    const fill = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, Rpx * k);
    for (const f of [0, 0.4, 0.6, 0.75, 0.85, 0.93, 1]) {
      const mu = Math.sqrt(1 - f * f), X = [0, 0, 0];
      X[c] = T0[c] * L * (1 - LIMB[c] * (1 - mu));
      const v = centre[c] > 0 ? Math.min(1, addedLight(X0, X)[c] / centre[c]) : 0, rgb = [0, 0, 0]; rgb[c] = Math.round(255 * v);
      fill.addColorStop(f, `rgb(${rgb})`);
    }
    g.fillStyle = fill; g.beginPath(); g.arc(size / 2, size / 2, Rpx * k, 0, 2 * Math.PI); g.fill();
    // A row's alpha: the added light at its own transmission.
    const gain = e => { const t = transmission(e); if (!t) return 0; const X = [0, 0, 0]; X[c] = t[c] * L; return addedLight(X0, X)[c]; };
    return { c, canvas, scale: k, gain };
  });
  drawRefractedRows(ctx, table, frame, { alt, rho, sources, bounds, maxRows: moving ? 200 : 600, step: 1 / Math.max(1, scale) });
  frame.T = T0; frame.centre = centre;
  return frame;
}

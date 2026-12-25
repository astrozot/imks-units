import { EARTH, destination } from './terrainmodel.js';

const eyeAt = ([lat, lon], [x, y]) => x || y ? destination(lat, lon, Math.atan2(x, y) * 180 / Math.PI, Math.hypot(x, y)) : [lat, lon];
// Intersect the displayed (already curvature-corrected) triangles, rather
// than the skyline: a mountain behind the first visible slope must not win.
// lift: the eye raised this far (m) above the surface's own eye.
// shift: and moved this far (m east, north), as the renderer's.
export function pickTerrainPoint(surface, ray, lift = 0, shift = [0, 0]) {
  if (!surface || !ray.every(Number.isFinite)) return null;
  const [dx, dy, dz] = ray, horizontal = Math.hypot(dx, dy);
  const near = surface.metrics?.nearField ?? 2;
  const [sx, sy] = shift, kx = .87 * sx / EARTH, ky = .87 * sy / EARTH;
  let best = Infinity;
  for (const { positions: p, indices } of surface.meshes) {
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const ax = p[a] - sx, ay = p[a + 1] - sy, az = p[a + 2] - lift + kx * p[a] + ky * p[a + 1];
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2] + kx * ux + ky * uy;
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2] + kx * vx + ky * vy;
      const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx;
      const det = ux * hx + uy * hy + uz * hz;
      if (Math.abs(det) < 1e-12) continue;
      const u = -(ax * hx + ay * hy + az * hz) / det;
      if (u < -1e-8 || u > 1 + 1e-8) continue;
      const qx = -ay * uz + az * uy, qy = -az * ux + ax * uz, qz = -ax * uy + ay * ux;
      const v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < -1e-8 || u + v > 1 + 1e-8) continue;
      const t = (vx * qx + vy * qy + vz * qz) / det, distance = t * horizontal;
      if (t > 0 && t < best && distance >= near && distance <= 150000) best = t;
    }
  }
  if (!Number.isFinite(best)) return null;
  const distance = best * horizontal;
  const [lat, lon] = destination(...eyeAt(surface.place, shift), Math.atan2(dx, dy) * 180 / Math.PI, distance);
  return { distance, lat, lon: ((lon + 180) % 360 + 360) % 360 - 180,
    elevation: best * dz + surface.eye + lift + distance ** 2 * .87 / (2 * EARTH) };
}

export const terrainPointCoordinates = hit => `${hit.lat.toFixed(6)}, ${hit.lon.toFixed(6)}`;

export function terrainLensLayout(p, width, height) {
  const radius = Math.max(24, Math.min(72, (width - 16) / 2, (height - 56) / 2));
  return { radius, x: Math.max(radius + 8, Math.min(width - radius - 8, p.x)),
    y: Math.max(radius + 8, Math.min(height - radius - 44, p.y - radius - 78)) };
}

// A separate canvas keeps the magnifier out of its own source image.
export function drawTerrainLens(canvas, source, p, width, height, hit, labels) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d'), { x, y, radius: r } = terrainLensLayout(p, width, height);
  ctx.scale(dpr, dpr);
  ctx.strokeStyle = '#f1f6ff'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(x, y); ctx.stroke();
  ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, 2 * Math.PI); ctx.stroke();
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.clip();
  ctx.fillStyle = '#060b16'; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  const zoom = 3;
  ctx.drawImage(source, x - p.x * zoom, y - p.y * zoom, width * zoom, height * zoom);
  ctx.restore();
  ctx.shadowColor = '#000'; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.beginPath();
  for (const [a, b, c, d] of [[-9, 0, -3, 0], [3, 0, 9, 0], [0, -9, 0, -3], [0, 3, 0, 9]]) {
    ctx.moveTo(x + a, y + b); ctx.lineTo(x + c, y + d);
  }
  ctx.stroke();
  const text = hit ? `${labels.elevation} ${(Math.round(hit.elevation) || 0).toLocaleString()} m · ${labels.distance} ${(hit.distance / 1000).toFixed(2)} km` : '—';
  ctx.font = '12px system-ui, sans-serif'; ctx.textAlign = 'center';
  // labels.actions === false: readings only (the host shows its own card).
  const actions = hit && labels.actions !== false, shareWidth = actions ? 88 : 0;
  const tw = Math.min(width - 8, ctx.measureText(text).width + 16 + shareWidth), tx = Math.max(tw / 2 + 4, Math.min(width - tw / 2 - 4, x));
  ctx.fillStyle = '#0b1222ee'; ctx.fillRect(tx - tw / 2, y + r + 6, tw, 36);
  ctx.fillStyle = '#fff'; ctx.fillText(text, tx - shareWidth / 2, y + r + 29, tw - 12 - shareWidth);
  if (actions) {
    // Keep the glyph in the same canvas as the readings. The transparent
    // HTML button supplies the accessible tap target after release.
    ctx.save();
    ctx.translate(tx + tw / 2 - shareWidth + 22 - 9, y + r + 15);
    ctx.scale(.75, .75);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(12, 16); ctx.lineTo(12, 3);
    ctx.moveTo(8, 7); ctx.lineTo(12, 3); ctx.lineTo(16, 7);
    ctx.moveTo(5, 11); ctx.lineTo(5, 20); ctx.lineTo(19, 20); ctx.lineTo(19, 11);
    ctx.stroke(); ctx.restore();
    ctx.save();
    ctx.translate(tx + tw / 2 - 22 - 9, y + r + 15);
    ctx.scale(.75, .75);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.lineCap = ctx.lineJoin = 'round';
    // A location pin: move the observer to the measured ground point.
    ctx.beginPath(); ctx.moveTo(12, 22);
    ctx.bezierCurveTo(9, 18, 4, 13, 4, 9); ctx.arc(12, 9, 8, Math.PI, 0);
    ctx.bezierCurveTo(20, 13, 15, 18, 12, 22); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.arc(12, 9, 2.5, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  canvas.setAttribute('aria-label', text);
  canvas.dataset.elevation = hit ? String(hit.elevation) : '';
  canvas.dataset.distance = hit ? String(hit.distance) : '';
  return { shareX: tx + tw / 2 - shareWidth, shareY: y + r + 6,
    moveX: tx + tw / 2 - 44, moveY: y + r + 6 };
}

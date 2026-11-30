import { EARTH } from './terrainmodel.js';

// Intersect the displayed (already curvature-corrected) triangles, rather
// than the skyline: a mountain behind the first visible slope must not win.
export function pickTerrainPoint(surface, ray) {
  if (!surface || !ray.every(Number.isFinite)) return null;
  const [dx, dy, dz] = ray, horizontal = Math.hypot(dx, dy);
  const near = surface.metrics?.nearField ?? 2;
  let best = Infinity;
  for (const { positions: p, indices } of surface.meshes) {
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const ax = p[a], ay = p[a + 1], az = p[a + 2];
      const ux = p[b] - ax, uy = p[b + 1] - ay, uz = p[b + 2] - az;
      const vx = p[c] - ax, vy = p[c + 1] - ay, vz = p[c + 2] - az;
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
  return { distance, elevation: best * dz + surface.eye + distance ** 2 * .87 / (2 * EARTH) };
}

export function terrainLensLayout(p, width, height) {
  const radius = Math.max(24, Math.min(72, (width - 16) / 2, (height - 56) / 2));
  return { radius, x: Math.max(radius + 8, Math.min(width - radius - 8, p.x)),
    y: Math.max(radius + 8, Math.min(height - radius - 44, p.y - radius - 38)) };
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
  const tw = Math.min(width - 8, ctx.measureText(text).width + 16), tx = Math.max(tw / 2 + 4, Math.min(width - tw / 2 - 4, x));
  ctx.fillStyle = '#0b1222ee'; ctx.fillRect(tx - tw / 2, y + r + 6, tw, 26);
  ctx.fillStyle = '#fff'; ctx.fillText(text, tx, y + r + 23, tw - 12);
  canvas.setAttribute('aria-label', text);
  canvas.dataset.elevation = hit ? String(hit.elevation) : '';
  canvas.dataset.distance = hit ? String(hit.distance) : '';
}

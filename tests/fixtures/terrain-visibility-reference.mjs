// Independent pre-optimization sightline algorithm retained as a numerical oracle.
import { EARTH, RAD } from '../../js/terrainmodel.js';
import { terrainFeaturePosition, terrainFeatureGroup, TERRAIN_NAME_RADIUS, VISIBILITY_TOLERANCE, MIN_TOLERANCE, SUMMIT_ZONE } from '../../js/terrainfeatures.js';

export function visibleTerrainFeatures(surface, features) {
  const near = surface.metrics?.nearField ?? 2;
  const rays = features.map(f => Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.distance) && Number.isFinite(f.az) ? { ...f } : { ...f, ...terrainFeaturePosition(surface.place, f.lat, f.lon) })
    .filter(f => f.distance > near && f.distance <= TERRAIN_NAME_RADIUS)
    .sort((a, b) => a.az - b.az);
  if (!rays.length) return [];
  for (const f of rays) { f.dx = f.x / f.distance; f.dy = f.y / f.distance; f.z = NaN; f.foreground = -Infinity; f.zone = terrainFeatureGroup(f) === 'peaks' ? Math.max(SUMMIT_ZONE, f.distance * .01) : 0; }
  const lowerBound = a => { let lo = 0, hi = rays.length; while (lo < hi) { const m = (lo + hi) >>> 1; if (rays[m].az < a) lo = m + 1; else hi = m; } return lo; };
  const bearing = (x, y) => (Math.atan2(x, y) / RAD + 360) % 360;
  for (const { positions: p, indices } of surface.meshes) for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ax = p[a], ay = p[a + 1], az = p[a + 2];
    const ux = p[b] - ax, uy = p[b + 1] - ay, uz = p[b + 2] - az;
    const vx = p[c] - ax, vy = p[c + 1] - ay, vz = p[c + 2] - az, det = ux * vy - uy * vx;
    if (!det) continue;
    const u0 = (-ax * vy + ay * vx) / det, v0 = (-ux * ay + uy * ax) / det, w0 = 1 - u0 - v0;
    const z0 = az + u0 * uz + v0 * vz;
    let start = 0, end = 360;
    if (Math.min(u0, v0, w0) < -1e-9) {
      const angles = [bearing(ax, ay), bearing(p[b], p[b + 1]), bearing(p[c], p[c + 1])].sort((a, b) => a - b);
      let gap = -1;
      for (let k = 0; k < 3; k++) { const next = angles[(k + 1) % 3] + (k === 2 ? 360 : 0), d = next - angles[k]; if (d > gap) { gap = d; start = next % 360; end = angles[k]; } }
      if (end < start) end += 360;
    }
    for (let pass = 0; pass < (end >= 360 ? 2 : 1); pass++) {
      const loAz = pass ? 0 : start, hiAz = pass ? end - 360 : Math.min(360, end);
      for (let k = lowerBound(loAz - 1e-9); k < rays.length && rays[k].az <= hiAz + 1e-9; k++) {
        const f = rays[k], us = (f.dx * vy - f.dy * vx) / det, vs = (ux * f.dy - uy * f.dx) / det;
        let lo = near, hi = f.distance;
        for (const [base, slope] of [[u0, us], [v0, vs], [w0, -us - vs]]) {
          if (Math.abs(slope) < 1e-15) { if (base < -1e-9) { hi = -1; break; } }
          else if (slope > 0) lo = Math.max(lo, -base / slope);
          else hi = Math.min(hi, -base / slope);
        }
        if (hi + 1e-7 < lo) continue;
        const slope = us * uz + vs * vz, front = Math.min(hi, f.distance - f.zone);
        if (front + 1e-7 >= lo) f.foreground = Math.max(f.foreground, slope + z0 / (z0 >= 0 ? lo : front));
        if (hi >= f.distance - 1e-6 && lo <= f.distance + 1e-6) {
          const z = z0 + slope * f.distance;
          f.z = Number.isFinite(f.z) ? Math.max(f.z, z) : z;
        }
      }
    }
  }
  const tolerance = Math.tan(VISIBILITY_TOLERANCE * RAD), profile = surface.profile, bins = profile?.length;
  for (const f of rays) if (Number.isFinite(f.z) && Number.isFinite(f.ground)) f.z = Math.max(f.z, f.ground);
  return rays.filter(f => Number.isFinite(f.z) && f.foreground * f.distance - f.z <= Math.max(MIN_TOLERANCE, f.distance * tolerance)).map(f => {
    const { dx, dy, foreground, zone, ground, ...out } = f;
    const z = Math.max(f.z, foreground * f.distance), length = Math.hypot(f.distance, z), alt = Math.atan2(z, f.distance) / RAD;
    // On the skyline: nothing beyond rises above it (the traced horizon,
    // sampled at the two neighbouring bins).
    const k = f.az / 360 * bins, skyline = bins ? alt >= Math.min(profile[Math.floor(k) % bins], profile[Math.ceil(k) % bins]) - VISIBILITY_TOLERANCE : false;
    return { ...out, alt, skyline, vector: [f.x / length, f.y / length, z / length],
      modelElevation: f.z + surface.eye + f.distance ** 2 * .87 / (2 * EARTH) };
  });
}

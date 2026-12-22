// Where a photo was taken, from what Terra already has: the trip log's fixes
// around the photo's time, and the eye's elevation anywhere in a built
// panorama (for resection, js/resection.js). Pure functions (tested in Node).
import { terrainFeaturePosition } from '../js/terrainfeatures.js';
import { gridHeightAt, EYE_HEIGHT } from '../js/terrainmesh.js';
import { EARTH } from '../js/terrainmodel.js';

// The trip log (position-log.js entries [time ms, lon, lat, accuracy, trip,
// gap]) at a time: between the two fixes of the same trip around it,
// interpolated in time (not across a pause), else the nearest fix of any
// trip within `maxGap`. { place: [lat, lon], gap: ms to the nearest fix,
// trip } or null. The log is sparse (minutes between fixes): a guess only.
export function logPositionAt(log, time, { maxGap = 3 * 3600e3 } = {}) {
  if (!Array.isArray(log) || !Number.isFinite(time)) return null;
  let before = null, after = null;
  for (const e of log) {
    if (e[0] <= time && (!before || e[0] > before[0])) before = e;
    if (e[0] >= time && (!after || e[0] < after[0])) after = e;
  }
  const gapOf = e => e ? Math.abs(e[0] - time) : Infinity;
  if (before && after && before !== after && before[4] === after[4] && !after[5] && after[0] - before[0] <= 2 * maxGap) {
    const f = (time - before[0]) / (after[0] - before[0]);
    return { place: [before[2] + (after[2] - before[2]) * f, before[1] + (after[1] - before[1]) * f], gap: Math.min(gapOf(before), gapOf(after)), trip: before[4] };
  }
  const nearest = gapOf(before) <= gapOf(after) ? before : after;
  if (!nearest || gapOf(nearest) > maxGap) return null;
  return { place: [nearest[2], nearest[1]], gap: gapOf(nearest), trip: nearest[4] };
}

// The eye's elevation (the ground + EYE_HEIGHT, metres above the sea) at
// [lat, lon] in a panorama's surface, from its finest ring grid there;
// null outside or where the grid has no data.
export function surfaceEyeAt(surface, lat, lon) {
  const { x, y } = terrainFeaturePosition(surface.place, lat, lon);
  const grids = surface.meshes.map(m => m.grid).filter(Boolean).sort((a, b) => a.extent - b.extent);
  const grid = grids.find(g => Math.max(Math.abs(x), Math.abs(y)) < g.extent * (1 - 4 / g.size));
  if (!grid) return null;
  // Grid heights are the ground's, relative to the eye and lowered by the
  // curvature (at the place itself: −EYE_HEIGHT).
  const h = gridHeightAt(grid, x, y);
  return Number.isFinite(h) ? h + surface.eye + (x * x + y * y) * .87 / (2 * EARTH) + EYE_HEIGHT : null;
}

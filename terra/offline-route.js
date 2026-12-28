// The map saved along a route: which tiles it needs, which are already on
// this device, and the shape of what was saved. Such an area is a record like
// the other saved areas (storage.js), with `strip`: its `bounds` are only the
// box around it, and what it covers are its own tiles. Pure; tested in Node.
import { containsPosition } from './terrain-source.js';
import { tileBounds } from './route-graph.js';

const RAD = Math.PI / 180, FULL_BASE = 14, FULL_DEM = 12, STEP = 150;
const tileOf = (lon, lat, z) => { const n = 2 ** z; return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n)]; };

// Points every STEP metres (or less) along lines of [lon, lat].
export function* alongLines(lines) {
  for (const line of lines) for (let i = 0; i < line.length; i++) {
    const b = line[i], a = line[i - 1] || b, metres = Math.hypot((b[0] - a[0]) * Math.cos(b[1] * RAD), b[1] - a[1]) * 111195, n = Math.max(1, Math.ceil(metres / STEP));
    for (let k = i ? 1 : n; k <= n; k++) yield [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n];
  }
}
// Keys (z/x/y) of the tiles at zoom z within `margin` metres of the lines.
export function tilesAlong(lines, z, margin) {
  const keys = new Set(), dy = margin / 111195;
  for (const [lon, lat] of alongLines(lines)) {
    const dx = dy / Math.cos(lat * RAD), [x0, y0] = tileOf(lon - dx, lat + dy, z), [x1, y1] = tileOf(lon + dx, lat - dy, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) keys.add(`${z}/${x}/${y}`);
  }
  return keys;
}

// The most detailed tiles an area holds, by kind (kept while its record is).
const sets = new WeakMap();
function tilesOf(region, kind) {
  let found = sets.get(region);
  if (!found) {
    sets.set(region, found = { base: new Set(), dem: new Set() });
    for (const t of region.inventory || []) if (t.kind === 'base' && t.key.startsWith(`${FULL_BASE}/`) || t.kind === 'dem' && t.key.startsWith(`${FULL_DEM}/`)) found[t.kind].add(t.key);
  }
  return found[kind];
}
// Whether a saved area holds the map at [lat, lon].
export function areaContains(region, place) {
  if (!containsPosition(region.bounds, place)) return false;
  return !region.strip || tilesOf(region, 'base').has(`${FULL_BASE}/${tileOf(place[1], place[0], FULL_BASE).join('/')}`);
}
// The boxes a saved area covers: its bounds, or its tiles along a route.
export const areaBoxes = region => region.strip ? [...tilesOf(region, 'base')].map(key => { const [z, x, y] = key.split('/').map(Number); return tileBounds({ z, x, y }); }) : [region.bounds];

// How much of the lines' own map and elevations the areas hold together, 0–1.
export function savedAlong(regions, lines) {
  let needed = 0, held = 0;
  for (const [kind, zoom] of [['base', FULL_BASE], ['dem', FULL_DEM]]) for (const key of tilesAlong(lines, zoom, 40)) {
    needed++;
    const [z, x, y] = key.split('/').map(Number), b = tileBounds({ z, x, y }), middle = [(b[1] + b[3]) / 2, (b[0] + b[2]) / 2];
    // (An imported archive lists no tiles: its bounds say what it holds.)
    if (regions.some(r => r.type === 'tiles' ? tilesOf(r, kind).has(key) : containsPosition(kind === 'dem' ? r.demBounds || r.bounds : r.bounds, middle))) held++;
  }
  return needed ? held / needed : 0;
}

// The outline of what an area covers, as a GeoJSON geometry: its box, or the
// outer edges of its tiles.
export function areaOutline(region) {
  if (!region.strip) { const b = region.bounds; return { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] }; }
  const keys = tilesOf(region, 'base'), edges = [];
  for (const key of keys) {
    const [z, x, y] = key.split('/').map(Number), [w, s, e, n] = tileBounds({ z, x, y }), free = (dx, dy) => !keys.has(`${z}/${x + dx}/${y + dy}`);
    if (free(0, -1)) edges.push([[w, n], [e, n]]);
    if (free(0, 1)) edges.push([[w, s], [e, s]]);
    if (free(-1, 0)) edges.push([[w, s], [w, n]]);
    if (free(1, 0)) edges.push([[e, s], [e, n]]);
  }
  return { type: 'MultiLineString', coordinates: edges };
}
// Whether `next` makes `old` unnecessary: the same route saved again.
export const replaces = (next, old) => !!old.strip && old.id !== next.id && old.name === next.name && !old.terrain && [...tilesOf(old, 'base')].every(key => tilesOf(next, 'base').has(key));

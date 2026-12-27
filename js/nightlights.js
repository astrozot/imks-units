// Night lights of towns for the panorama. No open map gives every street
// lamp, so they are placed: along the streets of OpenStreetMap (the vector
// tiles already read for the water outlines, terrainosmwater.js) near the
// eye, and over the built-up land cover farther out. Streets are lit only
// where the land cover is built-up: roads between towns mostly are not.
// Windows alike: on the outlines of OpenStreetMap's buildings near the eye,
// over the built-up land farther out, and lit by the hour (windowShare).
// The buildings themselves are never drawn, but they hide the lights behind
// them (nightBuildings), at a height that is mostly estimated.
import { localXY } from './terrainosmwater.js';
import { RAD } from './terrainmodel.js';
import { WATER_TOLERANCE } from './terrainwater.js';

// The water rings whose tiles have the small streets (z14, z13).
export const LAMP_RINGS = 2;
const BUILT_UP = 5; // terrainlandcover.js class index
// Per road class: metres between lamps, candela toward a distant eye, and
// metres from the middle of the street (little in lanes: not into the houses).
const LAMPS = { trunk: [36, 300, 4], primary: [34, 300, 4], secondary: [32, 240, 4], tertiary: [30, 180, 4], minor: [30, 120, 2.5], service: [45, 70, 1.5], pedestrian: [25, 80, 1] };
const lampOf = p => p.brunnel === 'tunnel' ? null : LAMPS[p.class === 'path' ? p.subclass : p.class] || null;
export const LAMP_LAYER = 'transportation', litRoad = p => !!lampOf(p);
// Built-up ground per lamp (m²) and a lamp there, where streets are not known.
const AREA_PER_LAMP = 2200, AREA_LAMP = 130, BLOCK = 31, MOST = 40000, LAMP_HEIGHT = 8;
export const LAMP_VALUES = 8;
// A façade has a room that may be lit every so many metres on each floor.
const ROOM = 18, FLOOR = 3.3, WINDOW = 30, WINDOWS_PER_LAMP = 2.5, TILE_WINDOWS = 4000, MOST_WINDOWS = 40000;
export const BUILDING_LAYER = 'building', litBuilding = p => !p.hide_3d;
// How a light shines (its `facing`): a street lamp, or many windows together;
// else a window, by the azimuth it faces (radians from north).
export const LAMP = -1, WINDOWS = 9;

// The share of rooms lit at an hour of the day (0–24, the place's clock):
// most people go to bed between 22 and midnight, and a few get up before light.
const SHARES = [[0, .07], [1, .035], [5, .03], [6.5, .25], [7.5, .35], [9, .2], [16, .25], [18, .5], [20, .6], [22, .55], [23, .27], [24, .07]];
export function windowShare(hour) {
  const h = ((hour % 24) + 24) % 24, i = SHARES.findIndex(s => s[0] > h), [a, p] = SHARES[i - 1], [b, q] = SHARES[i];
  return p + (q - p) * (h - a) / (b - a);
}
// The hour at a longitude: the device's clock where that can be the place's
// own, else by the Sun.
export function hourNear(date, longitude) {
  const own = -date.getTimezoneOffset() / 60, sun = longitude / 15, apart = Math.abs(((own - sun) % 24 + 36) % 24 - 12);
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60 + (apart <= 3 ? own : sun);
  return ((hour % 24) + 24) % 24;
}

// A fixed random number in 0…1 for a lamp, the same on every device.
const hash = (a, b, c = 0) => { let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77) ^ Math.imul(c | 0, 0xc2b2ae3d); h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d); h = Math.imul(h ^ h >>> 12, 0x297a2d39); return ((h ^ h >>> 15) >>> 0) / 4294967296; };

// Lamps along one tile's streets, appended to `out` as [east, north, candela]:
// alternately on either side, only inside the square between `inner` and
// `extent` (m) around the place. `tile`: { extent, features } of lines.
export function roadLamps(out, { place, inner = 0, extent }, { z, x, y }, tile) {
  const n = 2 ** z, mpp = 40075017 * Math.cos(place[0] * RAD) / n / tile.extent;
  for (const f of tile.features) {
    const [spacing, candela, aside] = lampOf(f.props), gap = spacing / mpp;
    for (const line of f.rings) {
      let next = gap / 2, side = 1;
      for (let i = 2; i < line.length; i += 2) {
        const ax = line[i - 2], ay = line[i - 1], dx = line[i] - ax, dy = line[i + 1] - ay, length = Math.hypot(dx, dy);
        for (; next < length; next += gap, side = -side) {
          const px = ax + dx * next / length - dy / length * side * aside / mpp, py = ay + dy * next / length + dx / length * side * aside / mpp;
          // Tiles overlap in their margins: each lamp belongs to one.
          if (px < 0 || py < 0 || px >= tile.extent || py >= tile.extent) continue;
          const [e, north] = localXY(place, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + py / tile.extent) / n))) / RAD, (x + px / tile.extent) / n * 360 - 180);
          const far = Math.max(Math.abs(e), Math.abs(north));
          if (far >= inner && far < extent) out.push(e, north, candela);
        }
        next -= length;
      }
    }
  }
}

// Most buildings have no height in OpenStreetMap (OpenMapTiles then says 5 m;
// the z13 tiles have none at all): of 100 on Lake Garda 3 to 8 do, in Milan
// 48. The others get what is usual around them: two floors where the houses
// stand apart, about four where they fill the ground, drawn toward the median
// of the known heights within some 150 m; sheds and garages one floor.
// → metres, per feature and ring of a tile.
const CELL = 100, heightsOf = new WeakMap();
export function buildingHeights(tile, mpp) {
  if (heightsOf.has(tile)) return heightsOf.get(tile);
  const n = Math.max(1, Math.round(tile.extent * mpp / CELL)), cells = Array.from({ length: n * n }, () => ({ area: 0, known: [] })), at = v => Math.max(0, Math.min(n - 1, Math.floor(v / tile.extent * n)));
  const all = tile.features.map(f => f.rings.map(ring => {
    let area = 0, x = 0, y = 0;
    for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length; area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1]; x += ring[i]; y += ring[i + 1]; }
    const h = f.props.render_height, r = { area: area / 2 * mpp * mpp, i: at(x * 2 / ring.length), j: at(y * 2 / ring.length), height: h > 0 && h !== 5 ? h : 0 }, cell = cells[r.j * n + r.i];
    cell.area += r.area; if (r.height && r.area > 40) cell.known.push(r.height);
    return r;
  }));
  const usual = cells.map((_, k) => {
    const i = k % n, j = Math.floor(k / n), known = []; let area = 0, count = 0;
    for (let v = Math.max(0, j - 1); v <= Math.min(n - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(n - 1, i + 1); u++) { const c = cells[v * n + u]; area += c.area; count++; known.push(...c.known); }
    const dense = 6.5 + 6.5 * Math.max(0, Math.min(1, (area / count / (tile.extent * mpp / n) ** 2 - .1) / .25));
    return known.length ? (3 * dense + known.length * known.sort((a, b) => a - b)[known.length >> 1]) / (3 + known.length) : dense;
  });
  const heights = all.map(rings => rings.map(r => r.height || (r.area > 0 && r.area < 40 ? 3 : usual[r.j * n + r.i])));
  heightsOf.set(tile, heights);
  return heights;
}

// One tile's buildings, appended to `out`, each ring as [corners, height,
// height of its underside (passages), then east, north per corner].
export function buildingOutlines(out, { place, inner = 0, extent }, { z, x, y }, tile) {
  const n = 2 ** z, heights = buildingHeights(tile, 40075017 * Math.cos(place[0] * RAD) / n / tile.extent);
  tile.features.forEach((f, k) => f.rings.forEach((ring, r) => {
    const corners = []; let e = 0, m = 0;
    for (let i = 0; i < ring.length; i += 2) { const q = localXY(place, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + ring[i + 1] / tile.extent) / n))) / RAD, (x + ring[i] / tile.extent) / n * 360 - 180); corners.push(q[0], q[1]); e += q[0]; m += q[1]; }
    const far = Math.max(Math.abs(e), Math.abs(m)) * 2 / ring.length;
    if (ring.length >= 6 && far >= inner && far < extent) { out.push(ring.length / 2, heights[k][r], f.props.render_min_height || 0); for (const c of corners) out.push(c); }
  }));
}

// Rooms on one tile's buildings, appended to `out` as [east, north, height
// above the ground, facing, candela]. A dense tile gives some of its rooms,
// each brighter.
export function buildingWindows(out, { place, inner = 0, extent }, { z, x, y }, tile) {
  const n = 2 ** z, mpp = 40075017 * Math.cos(place[0] * RAD) / n / tile.extent, walls = [], heights = buildingHeights(tile, mpp); let rooms = 0;
  tile.features.forEach((f, k) => f.rings.forEach((ring, r) => {
    const floors = Math.max(1, Math.min(25, Math.round(heights[k][r] / FLOOR)));
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, dx = ring[j] - ring[i], dy = ring[j + 1] - ring[i + 1], count = Math.hypot(dx, dy) * mpp / ROOM * floors;
      if (count) { walls.push(ring[i], ring[i + 1], dx, dy, floors, count); rooms += count; }
    }
  }));
  const share = Math.min(1, TILE_WINDOWS / rooms);
  for (let w = 0; w < walls.length; w += 6) {
    const [px, py, dx, dy, floors, count] = walls.slice(w, w + 6), wanted = count * share, many = Math.floor(wanted) + (hash(w, x, y) < wanted % 1);
    for (let k = 0; k < many; k++) {
      const along = hash(w, k, 11), u = px + dx * along, v = py + dy * along;
      if (u < 0 || v < 0 || u >= tile.extent || v >= tile.extent) continue;
      const [e, north] = localXY(place, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + v / tile.extent) / n))) / RAD, (x + u / tile.extent) / n * 360 - 180), far = Math.max(Math.abs(e), Math.abs(north));
      // Outlines run clockwise as seen (y down), courtyards the other way:
      // the wall's outer side is always on the left.
      if (far >= inner && far < extent) out.push(e, north, (Math.floor(hash(w, k, 12) * floors) + .5) * FLOOR, (Math.atan2(dy, dx) + 2 * Math.PI) % (2 * Math.PI), WINDOW / share);
    }
  }
}

const groundAt = (grid, x, y) => {
  const n = grid.size, s = grid.extent * 2 / n, u = Math.max(0, Math.min(n - 1.001, (x + grid.extent) / s - .5)), v = Math.max(0, Math.min(n - 1.001, (y + grid.extent) / s - .5));
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, h = k => grid.heights[k] === 65535 ? NaN : grid.heights[k] * grid.scale + grid.offset, k = j * n + i;
  return (h(k) * (1 - a) + h(k + 1) * a) * (1 - b) + (h(k + n) * (1 - a) + h(k + n + 1) * a) * b;
};
const builtAt = (cover, extent, x, y) => { const n = cover.size, s = extent * 2 / n, i = Math.floor((x + extent) / s), j = Math.floor((y + extent) / s); return i >= 0 && j >= 0 && i < n && j < n && cover.classes[j * n + i] === BUILT_UP; };
// A street is in a town when a fair part of the ground around it is built-up.
const inTown = (cover, extent, x, y) => { let built = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (builtAt(cover, extent, x + i * 20, y + j * 20)) built++; return built >= 5; };

// Open water in a ring, as the scene draws it.
function waterAt(m, x, y) {
  const w = m.water, grid = w?.osm ?? w;
  if (!grid) return false;
  const n = grid.size, s = m.grid.extent * 2 / n, i = Math.floor((x + m.grid.extent) / s), j = Math.floor((y + m.grid.extent) / s);
  if (i < 0 || j < 0 || i >= n || j >= n) return false;
  return w.osm ? w.osm.coverage[j * n + i] > 127 : Math.abs(groundAt(m.grid, x, y) - w.levels[j * n + i]) < WATER_TOLERANCE;
}
// Whether a light z high is mirrored toward the eye, in the first water on
// the way there: [share seen from it, water's height]. The houses in front
// hide lights farther inland, unless they stand well above the water.
const INLAND = 1500, MIRRORED = 15000, dark = [0, 0];
function shoreOf(rings, x, y, z) {
  const d = Math.hypot(x, y);
  if (d > MIRRORED) return dark;
  let top = -Infinity;
  for (let a = 8, step = 12; a < Math.min(d, INLAND); a += step, step = Math.min(60, step * 1.12)) {
    const px = x * (1 - a / d), py = y * (1 - a / d), far = Math.max(Math.abs(px), Math.abs(py)), m = rings.find(r => far < r.grid.extent);
    if (!m) return dark;
    const h = groundAt(m.grid, px, py);
    if (waterAt(m, px, py)) {
      const rise = (z - h) / (a + 150);
      // The ground between must leave the line to the water open.
      if (!(rise > 0) || top > -(z - h) / (a + 400)) return dark;
      const up = Math.max(0, Math.min(1, (rise - .05) / .2));
      return [a < 40 ? 1 : Math.exp((40 - a) / 120) * (1 - up) + up, h];
    }
    if (a > 30) top = Math.max(top, (h - z) / a);
  }
  return dark;
}

// All lights of a surface, LAMP_VALUES numbers each: east, north, height
// above the eye the surface was made for (m, without the Earth's curvature,
// as the grids), candela, a fixed random number, facing (above), and what
// the nearest water toward the eye sees of it (0…1) with that water's height.
// null until the land cover is there. surface.lamps: { extent, points,
// windows } from the streets and buildings out to `extent` m (a surface kept
// from before them has none: its lights all come from the land cover).
export function nightLights(surface) {
  const rings = surface.meshes.filter(m => m.grid);
  if (!rings.length || !rings.every(m => m.cover?.classes)) return null;
  const out = [], put = (m, x, y, up, candela, random, facing) => { const h = groundAt(m.grid, x, y) + up; if (Number.isFinite(h)) out.push(x, y, h, candela, random, facing, ...shoreOf(rings, x, y, h)); };
  const lamps = surface.lamps, known = lamps?.extent ?? 0;
  if (lamps) for (let k = 0, p = lamps.points; k < p.length; k += 3) {
    const x = p[k], y = p[k + 1], far = Math.max(Math.abs(x), Math.abs(y)), m = rings.find(r => far < r.grid.extent);
    if (m && inTown(m.cover, m.grid.extent, x, y)) put(m, x, y, LAMP_HEIGHT, p[k + 2], hash(Math.round(x), Math.round(y)), LAMP);
  }
  if (lamps?.windows) {
    const p = lamps.windows, share = Math.min(1, MOST_WINDOWS / (p.length / 5));
    for (let k = 0; k < p.length; k += 5) {
      const x = p[k], y = p[k + 1], random = hash(Math.round(x), Math.round(y), Math.round(p[k + 2]));
      if (share < 1 && hash(k, 0, 6) >= share) continue;
      const far = Math.max(Math.abs(x), Math.abs(y)), m = rings.find(r => far < r.grid.extent);
      if (m) put(m, x, y, p[k + 2], p[k + 4] / share, random, p[k + 3]);
    }
  }
  rings.forEach((m, ring) => {
    const extent = m.grid.extent, inner = Math.max(known, rings[ring - 1]?.grid.extent ?? 0);
    if (inner >= extent) return;
    const { size, classes } = m.cover, texel = extent * 2 / size, b = Math.max(1, Math.round(BLOCK / texel)), found = [];
    for (let j = 0; j + b <= size; j += b) for (let i = 0; i + b <= size; i += b) {
      let built = 0, at = 0;
      for (let v = 0; v < b; v++) for (let u = 0; u < b; u++) if (classes[(j + v) * size + i + u] === BUILT_UP && hash(i + u, j + v, 7) < 1 / ++built) at = v * b + u;
      if (!built) continue;
      const x = -extent + (i + at % b + hash(i, j, 1)) * texel, y = -extent + (j + Math.floor(at / b) + hash(i, j, 2)) * texel;
      if (Math.max(Math.abs(x), Math.abs(y)) < inner) continue;
      // Whole lamps where a block has less than one; else one for them all.
      const count = built * texel * texel / AREA_PER_LAMP;
      if (count >= 1 || hash(i, j, 3) < count) found.push(x, y, Math.max(1, count) * AREA_LAMP, hash(i, j, 4));
    }
    // Large plains: some of the lights, each brighter.
    const share = Math.min(1, MOST / (found.length / 4));
    for (let k = 0; k < found.length; k += 4) if (share === 1 || hash(k, ring, 5) < share) {
      const candela = found[k + 2] / share, random = found[k + 3], many = candela > AREA_LAMP;
      put(m, found[k], found[k + 1], LAMP_HEIGHT, candela, random, LAMP);
      // The windows around it: one that is lit or not, or a share of many.
      const by = hash(k, ring, 9);
      put(m, found[k] + 12 * by, found[k + 1] - 12 * random, FLOOR * (.5 + 2 * by), candela / AREA_LAMP * WINDOWS_PER_LAMP * WINDOW, hash(k, ring, 10), many ? WINDOWS : by * 2 * Math.PI);
    }
  });
  return Float32Array.from(out);
}

// What hides the lights: the walls of the buildings, six numbers each (from
// east, north to east, north, seen from outside running to the right; bottom
// and top, heights as nightLights), known out to `reach` m. Where no outlines
// came with the surface, houses are strewn over the built-up land around the
// eye: which light is hidden is then a guess, how many are not, and no light
// falls on them (mapped: false).
const HOUSE = 7, HOUSES = 1500, CLEAR = 25;
export function nightBuildings(surface) {
  const rings = surface.meshes.filter(m => m.grid), known = surface.lamps?.buildings, walls = [];
  if (!rings.length) return null;
  const ground = (x, y) => { const far = Math.max(Math.abs(x), Math.abs(y)), m = rings.find(r => far < r.grid.extent); return m ? groundAt(m.grid, x, y) : NaN; };
  if (known) {
    for (let k = 0; k < known.length;) {
      const n = known[k], height = known[k + 1], under = known[k + 2], c = k + 3; let e = 0, m = 0; k = c + 2 * n;
      for (let i = c; i < k; i += 2) { e += known[i]; m += known[i + 1]; }
      const h = ground(e / n, m / n);
      if (Number.isFinite(h)) for (let i = 0; i < n; i++) { const a = c + 2 * i, b = c + 2 * ((i + 1) % n); walls.push(known[a], known[a + 1], known[b], known[b + 1], under > 0 ? h + under : h - 5, h + height); }
    }
    return { walls: Float32Array.from(walls), reach: surface.lamps.extent, mapped: true };
  }
  if (!rings.every(m => m.cover?.classes)) return null;
  const reach = Math.min(HOUSES, rings.at(-1).grid.extent), n = Math.floor(reach / BLOCK);
  for (let j = -n; j < n; j++) for (let i = -n; i < n; i++) {
    const x = (i + .3 + .4 * hash(i, j, 21)) * BLOCK, y = (j + .3 + .4 * hash(i, j, 22)) * BLOCK, m = rings.find(r => Math.max(Math.abs(x), Math.abs(y)) < r.grid.extent);
    if (!m || Math.hypot(x, y) < CLEAR || !builtAt(m.cover, m.grid.extent, x, y)) continue;
    const h = groundAt(m.grid, x, y), top = h + 6.5 + 4 * hash(i, j, 23), box = [x - HOUSE, y - HOUSE, x - HOUSE, y + HOUSE, x + HOUSE, y + HOUSE, x + HOUSE, y - HOUSE];
    if (Number.isFinite(h)) for (let k = 0; k < 8; k += 2) walls.push(box[k], box[k + 1], box[(k + 2) % 8], box[(k + 3) % 8], h - 5, top);
  }
  return { walls: Float32Array.from(walls), reach, mapped: false };
}

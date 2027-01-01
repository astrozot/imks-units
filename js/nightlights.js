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
import { shrinkOutline } from './roofs.js';
import { lampFitter } from './lampfixtures.js';
import { frontOf, givenColour, packKnown, roofingOf, storeysOf, styleOf } from './facades.js';

// The water rings whose tiles have the small streets (z14, z13).
export const LAMP_RINGS = 2;
const BUILT_UP = 5; // terrainlandcover.js class index
// Per road class: metres of street per lamp, candela toward a distant eye,
// metres from the middle of the street, and the share of streets with lamps
// where some have them. All but the candela (a guess) measured on 28,000 lamps
// that OpenStreetMap has in 13 cities (tools/street-lamps.py); no map has
// enough trunk roads for theirs. The distance is the lower quartile: how wide
// this street is is not known, and a lamp must not go into the houses.
const LAMPS = { trunk: [33, 300, 4.5], primary: [33, 300, 4.5], secondary: [35, 240, 4.6], tertiary: [36, 180, 4.3], minor: [33, 120, 3.6], service: [25, 70, 3.2, .16], pedestrian: [22, 80, 2.5] };
// Of neighbouring lamps, 73 % stand on the same side: most streets have one
// row, the others lamps on either side in turn, as wide ones mostly do; each half
// of a divided road has its own row, on the right.
const ONE_ROW = .73, ONE_ROW_WIDE = .25, WIDE = 240;
const ASIDE = Object.fromEntries(Object.values(LAMPS).map(([, candela, aside]) => [candela, aside])), asideOf = candela => ASIDE[candela] ?? 3.6;
const lampOf = p => p.brunnel === 'tunnel' || p.service === 'driveway' || p.service === 'parking_aisle' ? null : LAMPS[p.class === 'path' ? p.subclass : p.class] || null;
export const LAMP_LAYER = 'transportation', litRoad = p => !!lampOf(p);
// The streets as the ground shows them: metres wide, and what they are made
// of (streetGrids): 1 asphalt, 2 paving, 3 gravel, 4 railway ballast; 5, the
// pavement along streets in a town, is added there.
const WIDTHS = { motorway: 11, trunk: 10, primary: 9, secondary: 8, tertiary: 7, minor: 5.5, service: 3.5, busway: 6, raceway: 9, track: 3 };
const surfaceOf = p => {
  if (p.brunnel === 'tunnel') return null;
  if (p.class === 'rail' || p.class === 'transit') return p.subclass === 'subway' || p.subclass === 'tram' ? null : [4, 4];
  if (p.class === 'path') return p.subclass === 'platform' ? null : p.subclass === 'pedestrian' ? [5, 2] : p.subclass === 'cycleway' ? [2.5, p.surface === 'unpaved' ? 3 : 1] : [1.6, p.surface === 'paved' ? 2 : 3];
  const width = WIDTHS[p.class];
  return width ? [width, p.surface === 'unpaved' || p.class === 'track' && p.surface !== 'paved' ? 3 : 1] : null;
};
export const groundStreet = p => !!surfaceOf(p);
// Built-up ground per lamp (m²) and a lamp there, where streets are not known.
const AREA_PER_LAMP = 2200, AREA_LAMP = 130, BLOCK = 31, MOST = 40000, LAMP_HEIGHT = 8, FITTED = 1100;
export const LAMP_VALUES = 8;
// A façade has a room that may be lit every so many metres on each floor.
const ROOM = 18, FLOOR = 3.7, WINDOW = 30, WINDOWS_PER_LAMP = 2.5, TILE_WINDOWS = 4000, MOST_WINDOWS = 40000;
export const BUILDING_LAYER = 'building', litBuilding = p => !p.hide_3d;
// How a light shines (its `facing`): a street lamp, white or an old orange one (SODIUM), or many windows together;
// else a window, by the azimuth it faces (radians from north).
export const LAMP = -1, SODIUM = -2, WINDOWS = 9;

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

// Whether a street lamp is still an old sodium one: towns change them quarter by
// quarter, so it goes by where it stands on the Earth, in patches of some 400 m, with
// few of the other kind among them. A guess: no map has it everywhere.
const QUARTER = 400, OLD = .44;
export function sodium([lat, lon], east, north, random) {
  const x = (lon * 111320 * Math.cos(Math.round(lat * 2) / 2 * RAD) + east) / QUARTER, y = (lat * 110574 + north) / QUARTER, i = Math.floor(x), j = Math.floor(y), ease = t => t * t * (3 - 2 * t), u = ease(x - i), v = ease(y - j);
  const row = j => hash(i, j, 11) * (1 - u) + hash(i + 1, j, 11) * u;
  return row(j) * (1 - v) + row(j + 1) * v + (random - .5) * .12 < OLD;
}

// Lamps along one tile's streets, appended to `out` as ROAD_LAMP numbers [east,
// north, candela, the azimuth toward the street, a random number of the street]: only inside the square between `inner` and
// `extent` (m) around the place. `tile`: { extent, features } of lines.
export const ROAD_LAMP = 5;
export function roadLamps(out, { place, inner = 0, extent }, { z, x, y }, tile) {
  const n = 2 ** z, mpp = 40075017 * Math.cos(place[0] * RAD) / n / tile.extent;
  for (const f of tile.features) {
    const [spacing, candela, aside, share = 1] = lampOf(f.props), gap = spacing / mpp;
    for (const line of f.rings) {
      // The same on every device.
      const own = k => hash(x * 4096 + line[0], y * 4096 + line[1], 20 + k);
      if (own(0) >= share) continue;
      const wide = candela >= WIDE, divided = wide && +f.props.oneway === 1, turns = !divided && own(1) >= (wide ? ONE_ROW_WIDE : ONE_ROW); let next = gap / 2, side = divided || own(2) < .5 ? 1 : -1;
      for (let i = 2; i < line.length; i += 2) {
        const ax = line[i - 2], ay = line[i - 1], dx = line[i] - ax, dy = line[i + 1] - ay, length = Math.hypot(dx, dy);
        for (; next < length; next += gap, side = turns ? -side : side) {
          const px = ax + dx * next / length - dy / length * side * aside / mpp, py = ay + dy * next / length + dx / length * side * aside / mpp;
          // Tiles overlap in their margins: each lamp belongs to one.
          if (px < 0 || py < 0 || px >= tile.extent || py >= tile.extent) continue;
          const [e, north] = localXY(place, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + py / tile.extent) / n))) / RAD, (x + px / tile.extent) / n * 360 - 180);
          const far = Math.max(Math.abs(e), Math.abs(north));
          if (far >= inner && far < extent) out.push(e, north, candela, Math.atan2(dy * side, dx * side), own(3));
        }
        next -= length;
      }
    }
  }
}

// One tile's streets for the ground, appended to `out`, each as [points
// (negative: an area, a square), width, material, ring, then east, north per
// point]; lines or areas, as `tile` has them.
export function streetLines(out, { place, extent }, ring, { z, x, y }, tile, areas = false) {
  const n = 2 ** z, reach = extent * 1.05;
  for (const f of tile.features) {
    const [width, material] = surfaceOf(f.props);
    for (const line of f.rings) {
      const points = []; let near = false, area = 0;
      for (let i = 0; i < line.length; i += 2) {
        const [e, m] = localXY(place, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + line[i + 1] / tile.extent) / n))) / RAD, (x + line[i] / tile.extent) / n * 360 - 180), j = (i + 2) % line.length;
        points.push(e, m); near ||= Math.abs(e) < reach && Math.abs(m) < reach; area += line[i] * line[j + 1] - line[j] * line[i + 1];
      }
      if (!near || areas && area <= 0) continue;
      out.push(areas ? -points.length / 2 : points.length / 2, width, material, ring); for (const p of points) out.push(p);
    }
  }
}
// Each ring's streets as a grid over its land cover, a whole number of texels
// to one of the cover's: material << 5 | share of the texel (0–31); null
// where there are none. { size, data }, rows from the south.
const STREET_GRID = 2048, PAVEMENT = 3.5, gridsOf = new WeakMap();
export function streetGrids(surface) {
  const lines = surface.lamps?.streets, rings = surface.meshes.filter(m => m.grid);
  if (!lines?.length || !rings.every(m => m.cover?.classes)) return null;
  if (gridsOf.has(surface)) return gridsOf.get(surface);
  const grids = surface.meshes.map(m => { const ring = rings.indexOf(m); return ring >= 0 && ring < LAMP_RINGS && m.grid.extent <= surface.lamps.extent ? { size: m.cover.size * Math.max(1, Math.round(STREET_GRID / m.cover.size)), extent: m.grid.extent, ring } : null; });
  grids.forEach((g, index) => {
    if (!g) return;
    const cover = surface.meshes[index].cover, block = g.size / cover.size, town = (u, v) => cover.classes[Math.floor(v / block) * cover.size + Math.floor(u / block)] === BUILT_UP;
    const { size, extent } = g, data = g.data = new Uint8Array(size * size), scale = size / (2 * extent);
    const put = (at, share, material) => { const v = Math.round(Math.min(1, share) * 31), old = data[at] & 31; if (v > old || v === old && v && material < data[at] >> 5) data[at] = material << 5 | v; };
    for (let k = 0; k < lines.length;) {
      const n = Math.abs(lines[k]), area = lines[k] < 0, half = lines[k + 1] / 2 * scale, material = lines[k + 2], ring = lines[k + 3], c = k + 4, k0 = k; k = c + 2 * n;
      if (ring !== g.ring) continue;
      const X = i => (lines[c + 2 * i] + extent) * scale - .5, Y = i => (lines[c + 2 * i + 1] + extent) * scale - .5;
      if (area) {
        let low = Infinity, high = -Infinity; for (let i = 0; i < n; i++) { low = Math.min(low, Y(i)); high = Math.max(high, Y(i)); }
        for (let j = Math.max(0, Math.ceil(low)); j <= Math.min(size - 1, high); j++) {
          const cuts = []; for (let i = 0; i < n; i++) { const a = Y(i), b = Y((i + 1) % n); if (a <= j !== b <= j) cuts.push(X(i) + (X((i + 1) % n) - X(i)) * (j - a) / (b - a)); }
          cuts.sort((a, b) => a - b); for (let i = 0; i + 1 < cuts.length; i += 2) for (let u = Math.max(0, Math.ceil(cuts[i])); u <= Math.min(size - 1, cuts[i + 1]); u++) put(j * size + u, 1, material);
        }
      } else for (let i = 0; i + 1 < n; i++) {
        const ax = X(i), ay = Y(i), dx = X(i + 1) - ax, dy = Y(i + 1) - ay, l2 = dx * dx + dy * dy || 1e-9, side = material === 1 && lines[k0 + 1] >= 5 ? PAVEMENT * scale : 0, w = half + side + 1;
        for (let v = Math.max(0, Math.ceil(Math.min(ay, ay + dy) - w)); v <= Math.min(size - 1, Math.max(ay, ay + dy) + w); v++) {
          // Along the row only what is near the line.
          let from = Math.min(ax, ax + dx) - w, to = Math.max(ax, ax + dx) + w;
          if (Math.abs(dy) > 1e-6) { const at = ax + dx * (v - ay) / dy, wide = w * Math.sqrt(l2) / Math.abs(dy); from = Math.max(from, at - wide); to = Math.min(to, at + wide); }
          for (let u = Math.max(0, Math.ceil(from)); u <= Math.min(size - 1, to); u++) {
            const t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / l2)), d = Math.hypot(ax + t * dx - u, ay + t * dy - v), share = Math.min(1, half + .5 - d, 2 * half);
            if (share > .03) put(v * size + u, share, material);
            if (side && share < .5 && half + side + .5 - d > .03 && town(u, v)) put(v * size + u, Math.min(1, half + side + .5 - d), 5);
          }
        }
      }
    }
  });
  gridsOf.set(surface, grids);
  return grids;
}

// Most buildings have no height in OpenStreetMap (OpenMapTiles then says 5 m;
// the z13 tiles have none at all): of 100 on Lake Garda 3 to 8 do, in Milan
// 48. Where a survey's heights are at hand (buildingheights.js) they come
// first, then OpenStreetMap's, then an estimate made for that very building.
// The others get what is usual around them: two floors where the houses
// stand apart, about four where they fill the ground, and a roof (ROOF_RISE),
// drawn toward the median of the known heights within some 150 m; sheds and
// garages one floor. All heights are to the top of the roof.
// A courtyard has its house's height. → metres, per feature and ring of a tile;
// `lookup`: of buildingheights.js, or null. The array's `known` has what else
// is known of each (facades.js packKnown).
const CELL = 100, ROOF_RISE = 2.5, heightsOf = new WeakMap();
export function buildingHeights(tile, mpp, lookup = null) {
  if (heightsOf.has(tile)) return heightsOf.get(tile);
  const n = Math.max(1, Math.round(tile.extent * mpp / CELL)), cells = Array.from({ length: n * n }, () => ({ area: 0, known: [] })), at = v => Math.max(0, Math.min(n - 1, Math.floor(v / tile.extent * n)));
  const all = tile.features.map(f => f.rings.map(ring => {
    let area = 0, x = 0, y = 0;
    for (let i = 0; i < ring.length; i += 2) { const j = (i + 2) % ring.length; area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1]; x += ring[i]; y += ring[i + 1]; }
    const h = f.props.render_height, size = area / 2 * mpp * mpp, given = size > 0 && lookup?.(ring, size), osm = h > 0 && h !== 5 ? h : 0, r = { area: size, i: at(x * 2 / ring.length), j: at(y * 2 / ring.length), height: given?.surveyed ? given.height : osm, likely: given?.height || 0, known: packKnown(given?.kind, given?.storeys, givenColour(f.props.colour)) }, cell = cells[r.j * n + r.i];
    cell.area += r.area; if (r.height && r.area > 40) cell.known.push(r.height);
    return r;
  }));
  const usual = cells.map((_, k) => {
    const i = k % n, j = Math.floor(k / n), known = []; let area = 0, count = 0;
    for (let v = Math.max(0, j - 1); v <= Math.min(n - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(n - 1, i + 1); u++) { const c = cells[v * n + u]; area += c.area; count++; known.push(...c.known); }
    const dense = ROOF_RISE + 6.5 + 6.5 * Math.max(0, Math.min(1, (area / count / (tile.extent * mpp / n) ** 2 - .1) / .25));
    return known.length ? (3 * dense + known.length * known.sort((a, b) => a - b)[known.length >> 1]) / (3 + known.length) : dense;
  });
  const heights = all.map(rings => { let whole = 0; return rings.map(r => r.area <= 0 && whole ? whole : whole = r.height || r.likely || (r.area > 0 && r.area < 40 ? 3 : usual[r.j * n + r.i])); });
  heights.known = all.map(rings => rings.map(r => r.known));
  heightsOf.set(tile, heights);
  return heights;
}

// One tile's buildings, appended to `out`, each ring as [corners + CORNERS ·
// what is known of it (packKnown), height, height of its underside (passages),
// then east, north per corner].
const CORNERS = 4096;
export function buildingOutlines(out, { place, inner = 0, extent }, { z, x, y }, tile, known = null) {
  const n = 2 ** z, mpp = 40075017 * Math.cos(place[0] * RAD) / n / tile.extent, heights = buildingHeights(tile, mpp, known?.({ z, x, y }, tile.extent, mpp));
  tile.features.forEach((f, k) => f.rings.forEach((ring, r) => {
    const corners = []; let e = 0, m = 0;
    for (let i = 0; i < ring.length; i += 2) { const q = localXY(place, Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + ring[i + 1] / tile.extent) / n))) / RAD, (x + ring[i] / tile.extent) / n * 360 - 180); corners.push(q[0], q[1]); e += q[0]; m += q[1]; }
    const far = Math.max(Math.abs(e), Math.abs(m)) * 2 / ring.length;
    if (ring.length >= 6 && ring.length < 2 * CORNERS && far >= inner && far < extent) { out.push(ring.length / 2 + CORNERS * heights.known[k][r], heights[k][r], f.props.render_min_height || 0); for (const c of corners) out.push(c); }
  }));
}

// Rooms on one tile's buildings, appended to `out` as [east, north, height
// above the ground, facing, candela]. A dense tile gives some of its rooms,
// each brighter.
export function buildingWindows(out, { place, inner = 0, extent }, { z, x, y }, tile, known = null) {
  const n = 2 ** z, mpp = 40075017 * Math.cos(place[0] * RAD) / n / tile.extent, walls = [], heights = buildingHeights(tile, mpp, known?.({ z, x, y }, tile.extent, mpp)); let rooms = 0;
  tile.features.forEach((f, k) => f.rings.forEach((ring, r) => {
    const floors = Math.min(25, heights.known[k][r] >> 3 & 31 || storeysOf(heights[k][r]));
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
// The street lamps come first, with .toward, the azimuth of each one's street, and
// .fixtures, [what carries it, its height, its reach] (lampfixtures.js).
export function nightLights(surface) {
  const rings = surface.meshes.filter(m => m.grid);
  if (!rings.length || !rings.every(m => m.cover?.classes)) return null;
  const out = [], put = (m, x, y, up, candela, random, facing) => { const h = groundAt(m.grid, x, y) + up; if (Number.isFinite(h)) out.push(x, y, h, candela, random, facing === LAMP && sodium(surface.place ?? [0, 0], x, y, random) ? SODIUM : facing, ...shoreOf(rings, x, y, h)); };
  const lamps = surface.lamps, known = lamps?.extent ?? 0, each = lamps?.each ?? 3, toward = [], fixtures = [], fit = lamps?.buildings && each > 3 ? lampFitter(lamps, FITTED + 30, asideOf) : null;
  if (lamps) for (let k = 0, p = lamps.points; k < p.length; k += each) {
    const x = p[k], y = p[k + 1], far = Math.max(Math.abs(x), Math.abs(y)), m = rings.find(r => far < r.grid.extent);
    if (!m || !inTown(m.cover, m.grid.extent, x, y)) continue;
    // Near the eye, by the houses there (kept surfaces may not say which way the street lies).
    const fitted = fit && far < FITTED, f = fitted ? fit(x, y, p[k + 2], p[k + 3], each > 4 ? p[k + 4] : hash(Math.floor(x / 120), Math.floor(y / 120), 41)) : { x, y, high: LAMP_HEIGHT, candela: p[k + 2], toward: p[k + 3], kind: 0, reach: 1.5 };
    if (!f) continue;
    put(m, f.x, f.y, f.high, f.candela, hash(Math.round(x), Math.round(y)), LAMP);
    if (each > 3) while (toward.length < out.length / LAMP_VALUES) { toward.push(f.toward); fixtures.push(f.kind, f.high, f.reach); }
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
  return Object.assign(Float32Array.from(out), { toward: Float32Array.from(toward), fixtures: Float32Array.from(fixtures) });
}

// What hides the lights, and stands there at night: the walls of the
// buildings, WALL_VALUES numbers each (from east, north to east, north, seen
// from outside running to the right; bottom and top, heights as nightLights;
// the ground at either end; how many doors; a random number of the building;
// then what facades.js frontOf has of it, zeros where it is not mapped),
// known out to `reach` m; the roofs of those near, three corners to a triangle,
// clockwise from outside: east, north, height and ROOF_VALUES' last, what it
// is (roofCode, or −1 − the number of the wall that goes up into a gable, or
// that less the number of all walls: the underside of the eaves before it);
// and their ridges for townHorizon. Where no outlines came with the
// surface, houses are strewn over the built-up land around the eye: which
// light is hidden is then a guess, how many are not, and the houses never
// show (mapped: false).
export const WALL_VALUES = 16, ROOF_VALUES = 4, ROOF_CODES = 4096;
const HOUSE = 7, HOUSES = 1500, CLEAR = 25, ROOFS = 1200, DOORS = 400, townsOf = new WeakMap();
const signedArea = p => { let a = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return a / 2; };
// The triangles of an outline (clockwise) with holes (the other way): each
// hole is joined to it by a cut, then ears are clipped off. → x, y, …
export function triangulate(outer, holes = []) {
  let ring = []; for (let i = 0; i < outer.length; i += 2) ring.push([outer[i], outer[i + 1]]);
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), right = h => { let k = 0; for (let i = 2; i < h.length; i += 2) if (h[i] > h[k]) k = i; return k; };
  for (const h of holes.map(h => [h, right(h)]).sort((a, b) => b[0][b[1]] - a[0][a[1]])) {
    const p = [h[0][h[1]], h[0][h[1] + 1]]; let best = -1, near = Infinity;
    // The nearest corner that sees it.
    for (let i = 0; i < ring.length; i++) {
      const q = ring[i], d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
      if (d >= near || q[0] < p[0]) continue;
      let open = true; for (let j = 0; open && j < ring.length; j++) { const a = ring[j], b = ring[(j + 1) % ring.length]; if (a !== q && b !== q && side(p, q, a) * side(p, q, b) < 0 && side(a, b, p) * side(a, b, q) < 0) open = false; }
      if (open) { best = i; near = d; }
    }
    if (best < 0) continue;
    const cut = []; for (let i = 0; i <= h[0].length; i += 2) { const k = (h[1] + i) % h[0].length; cut.push([h[0][k], h[0][k + 1]]); }
    ring.splice(best + 1, 0, ...cut, [...ring[best]]);
  }
  const out = [];
  for (let i = 0, idle = 0; ring.length > 3 && idle <= ring.length;) {
    const n = ring.length, a = ring[(i + n - 1) % n], b = ring[i % n], c = ring[(i + 1) % n], turn = side(a, b, c);
    let ear = turn < 0; if (ear) for (const p of ring) if (p !== a && p !== b && p !== c && !(p[0] === a[0] && p[1] === a[1]) && !(p[0] === b[0] && p[1] === b[1]) && !(p[0] === c[0] && p[1] === c[1]) && side(a, b, p) <= 0 && side(b, c, p) <= 0 && side(c, a, p) <= 0) { ear = false; break; }
    if (ear || turn === 0) { if (ear) out.push(...a, ...b, ...c); ring.splice(i % n, 1); idle = 0; i = i % n; } else { i = (i + 1) % n; idle++; }
  }
  if (ring.length === 3) out.push(...ring[0], ...ring[1], ...ring[2]);
  return out;
}
// Which way a roof falls (128 directions, clockwise from north), how steeply
// (in tenths, 0 to 7) and which of four shades it has, as one number
// (level, but to the south: what the underside of eaves is drawn as, SOFFIT).
export const SOFFIT = 64;
export const roofCode = (east, north, pitch, shade) => (Math.round(Math.atan2(east, north) / (2 * Math.PI) * 128) + 128) % 128 + 128 * Math.min(7, Math.round(pitch * 10)) + 1024 * shade;
// The roofs of `houses` ({ ring, holes, first: the first wall of each ring,
// top, height, seed, style }), appended to `roofs` and `ridges`; their walls end at
// the eaves then. No open data tells most roofs' shapes, so they follow the
// house: gables toward the houses it touches; standing alone, gables or hips
// as often as OpenStreetMap has them between Riva and Trento, some flat. High
// blocks are flat, and so are roofs nearer the equator than SNOWLESS.
const chances = seed => k => seed * (311 + 172 * k) % 1;
const EAVES = .5, EAVES_NEAR = 500, PITCH = .4, STEEPEST = 4.5, SNOWLESS = 35;
function pitchRoofs(houses, walls, roofs, ridges, latitude) {
  // The walls near each place, by the way they run: a house wall to wall has
  // one there that runs the other way.
  const sides = new Set(), key = (x, y, way) => ((Math.floor(x / 1.5) + 4096) * 8192 + Math.floor(y / 1.5) + 4096) * 16 + (way & 15);
  const along = (ring, i, step, f) => { const j = (i + 2) % ring.length, dx = ring[j] - ring[i], dy = ring[j + 1] - ring[i + 1], L = Math.hypot(dx, dy), n = Math.max(1, Math.floor(L / step)), way = Math.round(Math.atan2(dx, dy) / Math.PI * 8) + 16; for (let k = 0; k < n; k++) f(ring[i] + dx * (k + .5) / n, ring[i + 1] + dy * (k + .5) / n, way, n); };
  for (const { ring } of houses) for (let i = 0; i < ring.length; i += 2) along(ring, i, 1.2, (x, y, way) => sides.add(key(x, y, way)));
  const touches = (ring, i) => { let met = 0, all = 0; along(ring, i, 2.5, (x, y, way, n) => { all = n; near: for (let turn = 7; turn < 10; turn++) for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (sides.has(key(x + u * 1.5, y + v * 1.5, way + turn))) { met++; break near; } }); return met > .6 * all; };
  for (const { ring, holes, first, top, height, seed, style } of houses) {
    const n = ring.length / 2, chance = chances(seed), shade = roofingOf(style, chance);
    let roof = null, rise = 0;
    if (height > 2.6 && !(Math.abs(latitude) < SNOWLESS)) {
      const joined = Array.from({ length: n }, (_, i) => touches(ring, 2 * i)), gables = [...joined], alone = !joined.includes(true);
      const u = Array.from({ length: n }, (_, i) => { const a = 2 * i, b = 2 * ((i + 1) % n), x = ring[b] - ring[a], y = ring[b + 1] - ring[a + 1], L = Math.hypot(x, y) || 1; return [x / L, y / L, L]; });
      // The end of a wing: shorter than the two walls beside it.
      const broad = Math.min(...u.filter(v => v[2] > 3).map(v => v[2]));
      if (chance(1) < (broad < 8 ? .9 : broad < 25 ? .55 : .3)) for (let i = 0; i < n; i++) { const p = (i + n - 1) % n, q = (i + 1) % n; if (!joined[p] && !joined[q] && u[p][0] * u[q][0] + u[p][1] * u[q][1] < -.95 && u[p][0] * u[i][1] - u[p][1] * u[i][0] < 0 && u[i][2] < Math.min(u[p][2], u[q][2])) gables[i] = true; }
      if (gables.includes(false)) roof = shrinkOutline([ring, ...holes], [gables]) ?? shrinkOutline([ring, ...holes]);
      if (roof && (style !== 'church' && (height > 25 && roof.reach > 6 || chance(2) < (style === 'works' ? .6 : style === 'old' || !alone ? .05 : roof.reach < 12 ? .13 : .35)))) roof = null;
      if (roof) rise = Math.min(PITCH * roof.reach, STEEPEST, .4 * height);
      if (rise < .3) roof = null;
    }
    if (!roof) { const t = triangulate(ring, holes), code = roofCode(0, 1, 0, shade); for (let i = 0; i < t.length; i += 2) roofs.push(t[i], t[i + 1], top, code); continue; }
    const pitch = rise / roof.reach, eaves = top - rise;
    [ring, ...holes].forEach((r, k) => { for (let i = 0; i < r.length / 2; i++) walls[(first[k] + i) * WALL_VALUES + 5] = eaves; });
    for (const [r, i, ax, ay, bx, by, cx, cy, dx, dy, low, high] of roof.pieces) {
      const w = (first[r] + i) * WALL_VALUES, x = walls[w + 2] - walls[w], y = walls[w + 3] - walls[w + 1], L = Math.hypot(x, y), gable = Math.abs((cx + dx - ax - bx) * y - (cy + dy - ay - by) * x) < .02 * L * (high - low);
      const code = gable ? -1 - first[r] - i : roofCode(-y, x, pitch, shade), hang = !gable && !low && high > .1 && Math.hypot(ax, ay) < EAVES_NEAR && style !== 'greenhouse' ? EAVES : 0, a = eaves + pitch * low, b = eaves + pitch * high;
      if (Math.hypot(bx - ax, by - ay) > .01) roofs.push(ax, ay, a, code, bx, by, a, code, dx, dy, b, code);
      if (hang) {
        // The eaves: the slope goes on beyond the wall, the corners as they run.
        const out = (px, py, qx, qy) => { const k = Math.min(hang / high, 1.5 * hang / (Math.hypot(qx - px, qy - py) || 1)); return [px - (qx - px) * k, py - (qy - py) * k]; };
        const [ex, ey] = out(ax, ay, cx, cy), [fx, fy] = out(bx, by, dx, dy), c = a - pitch * hang, under = -1 - walls.length / WALL_VALUES - first[r] - i;
        roofs.push(ex, ey, c, code, fx, fy, c, code, bx, by, a, code, ex, ey, c, code, bx, by, a, code, ax, ay, a, code, ex, ey, c, under, bx, by, c, under, fx, fy, c, under, ex, ey, c, under, ax, ay, c, under, bx, by, c, under);
      }
      if (Math.hypot(dx - cx, dy - cy) > .01) { roofs.push(ax, ay, a, code, dx, dy, b, code, cx, cy, b, code); if (!gable && high > .7 * roof.reach) ridges.push(cx, cy, dx, dy, b, walls[w], walls[w + 1]); }
    }
  }
}
export function nightBuildings(surface) {
  if (townsOf.has(surface)) return townsOf.get(surface);
  const rings = surface.meshes.filter(m => m.grid), known = surface.lamps?.buildings, walls = [], roofs = [], ridges = [], houses = [], all = [];
  if (!rings.length) return null;
  const ground = (x, y) => { const far = Math.max(Math.abs(x), Math.abs(y)), m = rings.find(r => far < r.grid.extent); return m ? groundAt(m.grid, x, y) : NaN; };
  if (known) {
    // Where streets run, in cells of 8 m: a door opens on them.
    const lines = surface.lamps.streets ?? [], streets = new Set(), cell = (x, y) => Math.floor(x / 8) * 4096 + Math.floor(y / 8);
    for (let k = 0; k < lines.length;) {
      const n = Math.abs(lines[k]), c = k + 4; k = c + 2 * n;
      for (let i = c; i + 3 < k; i += 2) { const dx = lines[i + 2] - lines[i], dy = lines[i + 3] - lines[i + 1], many = Math.ceil(Math.hypot(dx, dy) / 5) || 1; for (let j = 0; j <= many; j++) { const x = lines[i] + dx * j / many, y = lines[i + 1] + dy * j / many; if (Math.abs(x) < DOORS + 30 && Math.abs(y) < DOORS + 30) streets.add(cell(x, y)); } }
    }
    const onStreet = (x, y) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (streets.has(cell(x + i * 8, y + j * 8))) return true; return false; };
    // The share of the ground that is built on, in cells of 40 m.
    const crowds = new Map(), block = (x, y) => Math.round(x / 40) * 65536 + Math.round(y / 40);
    const crowdAt = (x, y) => { let area = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) area += crowds.get(block(x + i * 40, y + j * 40)) || 0; return area / 14400; };
    let outer = null;
    for (let k = 0; k < known.length;) {
      const n = known[k] % CORNERS, told = Math.floor(known[k] / CORNERS), height = known[k + 1], under = known[k + 2], c = k + 3, ring = Array.from(known.subarray(c, c + 2 * n)); let e = 0, m = 0; k = c + 2 * n;
      for (let i = 0; i < ring.length; i += 2) { e += ring[i] / n; m += ring[i + 1] / n; }
      const h = ground(e, m), away = Math.hypot(e, m), whole = signedArea(ring) < 0;
      if (whole) outer = null;
      if (!Number.isFinite(h)) continue;
      // A hole stands on its house's height, not its own ground's.
      const top = !whole && outer ? outer.top : h + height, seed = whole || !outer ? hash(Math.round(e), Math.round(m), 31) : outer.seed, first = walls.length;
      let longest = -1, length = 0, doors = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = ring[2 * i], ay = ring[2 * i + 1], bx = ring[2 * j], by = ring[2 * j + 1], L = Math.hypot(bx - ax, by - ay); let many = 0;
        if (away < DOORS && whole && !(under > 0) && L >= 3) {
          if (L > length) { length = L; longest = walls.length; }
          if (onStreet((ax + bx) / 2 - (by - ay) / L * 7, (ay + by) / 2 + (bx - ax) / L * 7)) doors += many = Math.max(1, Math.round(L / 18));
        }
        const ga = ground(ax, ay), gb = ground(bx, by);
        walls.push(ax, ay, bx, by, under > 0 ? h + under : Math.min(h, ga || h, gb || h) - 5, top, Number.isFinite(ga) ? ga : h, Number.isFinite(gb) ? gb : h, many, seed, 0, 0, 0, 0, 0, 0);
      }
      if (!doors && longest >= first) walls[longest + 8] = 1;
      const area = -signedArea(ring); crowds.set(block(e, m), (crowds.get(block(e, m)) || 0) + area);
      if (whole) { all.push(outer = { ring, holes: [], first: [first / WALL_VALUES], top, height, seed, told, area, e, m, h }); if (away < ROOFS) houses.push(outer); } else if (outer) { outer.holes.push(ring); outer.first.push(first / WALL_VALUES); }
    }
    for (const b of all) { b.crowd = crowdAt(b.e, b.m); b.style = styleOf({ kind: b.told & 7, area: b.area, height: b.height, crowd: b.crowd }, chances(b.seed)); }
    pitchRoofs(houses, walls, roofs, ridges, surface.place?.[0]);
    for (const b of all) {
      const front = frontOf(b.told, { ...b, eaves: walls[b.first[0] * WALL_VALUES + 5] - b.h }, chances(b.seed));
      [b.ring, ...b.holes].forEach((r, i) => { for (let w = 0; w < r.length / 2; w++) front.forEach((v, f) => { walls[(b.first[i] + w) * WALL_VALUES + 10 + f] = v; }); });
    }
    const town = { walls: Float32Array.from(walls), roofs: Float32Array.from(roofs), ridges: Float32Array.from(ridges), reach: surface.lamps.extent, mapped: true };
    townsOf.set(surface, town);
    return town;
  }
  if (!rings.every(m => m.cover?.classes)) return null;
  const reach = Math.min(HOUSES, rings.at(-1).grid.extent), n = Math.floor(reach / BLOCK);
  for (let j = -n; j < n; j++) for (let i = -n; i < n; i++) {
    const x = (i + .3 + .4 * hash(i, j, 21)) * BLOCK, y = (j + .3 + .4 * hash(i, j, 22)) * BLOCK, m = rings.find(r => Math.max(Math.abs(x), Math.abs(y)) < r.grid.extent);
    if (!m || Math.hypot(x, y) < CLEAR || !builtAt(m.cover, m.grid.extent, x, y)) continue;
    const h = groundAt(m.grid, x, y), top = h + 6.5 + 4 * hash(i, j, 23), box = [x - HOUSE, y - HOUSE, x - HOUSE, y + HOUSE, x + HOUSE, y + HOUSE, x + HOUSE, y - HOUSE];
    if (Number.isFinite(h)) for (let k = 0; k < 8; k += 2) walls.push(box[k], box[k + 1], box[(k + 2) % 8], box[(k + 3) % 8], h - 5, top, h, h, 0, 0, 0, 0, 0, 0, 0, 0);
  }
  return { walls: Float32Array.from(walls), roofs: new Float32Array(), ridges: new Float32Array(), reach, mapped: false };
}
// The street lamps close to the eye that it sees, nearest first, for the snow and
// the rain they light (precipitation.js): [{ at: [east, north, up] from the eye,
// candela, colour: its light on the screen }]. `near`: of nightLights, those to look at.
const LIT = 130, LIT_MOST = 10, CLOSEST = 10;
export function lampsNear(near, { meshes = [], town = null, sunAlt = -90, shift = [0, 0], lift = 0, bend = .87 } = {}) {
  const found = [], rings = meshes.filter(m => m.grid?.heights), walls = town?.walls ?? [], drop = d2 => bend * d2 / (2 * 6371008.8);
  for (let k = 0; k < near.length; k += LAMP_VALUES) {
    const x = near[k] - shift[0], y = near[k + 1] - shift[1], d2 = x * x + y * y, z = near[k + 2] - lift - drop(d2), d = Math.hypot(x, y, z), random = near[k + 4];
    if (d > LIT || d < CLOSEST || near[k + 5] >= 0 || sunAlt > -2 - 2 * (random * 57.31 % 1)) continue;
    found.push({ at: [x, y, z], d, candela: near[k + 3], colour: near[k + 5] === SODIUM ? [255, 150, 45] : [255, 240, 214] });
  }
  const seen = [];
  for (const lamp of found.sort((a, b) => a.d - b.d)) {
    if (seen.length >= LIT_MOST) break;
    const [x, y, z] = lamp.at; let hidden = false;
    for (let s = .05; s < .95 && !hidden; s += .05) {
      const e = x * s + shift[0], n = y * s + shift[1], m = rings.find(r => Math.max(Math.abs(e), Math.abs(n)) < r.grid.extent);
      hidden = !!m && groundAt(m.grid, e, n) - lift - drop((x * x + y * y) * s * s) > z * s + 1;
    }
    for (let w = 0; w < walls.length && !hidden; w += WALL_VALUES) {
      const ax = walls[w] - shift[0], ay = walls[w + 1] - shift[1], ux = walls[w + 2] - shift[0] - ax, uy = walls[w + 3] - shift[1] - ay, across = x * uy - y * ux;
      if (Math.abs(across) < 1e-9) continue;
      const s = (ax * uy - ay * ux) / across, t = (ax * y - ay * x) / across;
      if (s > 0 && s < 1 - 2.5 / lamp.d && t >= 0 && t <= 1 && z * s < walls[w + 5] - lift && z * s > walls[w + 4] - lift) hidden = true;
    }
    if (!hidden) seen.push(lamp);
  }
  return seen;
}
// What the buildings hide from an eye at `shift` (m) and `lift`: (direction,
// metres) → whether a house nearer than that stands before it.
const NEARER = [0, 150, 300, 600, 1200, 2500, Infinity], BINS = 1440;
export function townHorizon(town, { shift = [0, 0], lift = 0, bend = .87 } = {}) {
  const tops = NEARER.map(() => new Float32Array(BINS).fill(-9)), w = town.walls, step = 2 * Math.PI / BINS;
  // (px, py): a corner of the wall below.
  const hide = (ax, ay, bx, by, up, px, py) => {
    const cross = (ay - by) * ax + (bx - ax) * ay;
    // As they are drawn: an eye below its roof sees out of its own house.
    if (up > 0 && (ay - by) * px + (bx - ax) * py >= 0) return;
    const from = Math.atan2(ax, ay); let turn = Math.atan2(bx, by) - from; if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
    const low = Math.min(from, from + turn), first = Math.ceil(low / step - .5), last = Math.floor((low + Math.abs(turn)) / step - .5);
    for (let i = first; i <= last; i++) {
      const a = (i + .5) * step, facing = Math.sin(a) * (ay - by) + Math.cos(a) * (bx - ax);
      if (Math.abs(facing) < 1e-9) continue;
      const r = Math.max(.1, cross / facing), t = (up - bend * r * r / (2 * 6371008.8)) / r, bin = ((i % BINS) + BINS) % BINS;
      for (let s = NEARER.length - 1; s > 0 && r < NEARER[s]; s--) if (t > tops[s][bin]) tops[s][bin] = t;
    }
  };
  const [e, n] = shift, g = town.ridges ?? [];
  for (let k = 0; k < w.length; k += WALL_VALUES) hide(w[k] - e, w[k + 1] - n, w[k + 2] - e, w[k + 3] - n, w[k + 5] - lift, w[k] - e, w[k + 1] - n);
  for (let k = 0; k < g.length; k += 7) hide(g[k] - e, g[k + 1] - n, g[k + 2] - e, g[k + 3] - n, g[k + 4] - lift, g[k + 5] - e, g[k + 6] - n);
  return (v, distance) => { let s = 0; while (s + 1 < NEARER.length && NEARER[s + 1] <= distance) s++; if (distance > 2500) s = NEARER.length - 1; const flat = Math.hypot(v[0], v[1]); return flat > 1e-6 && v[2] / flat < tops[s][((Math.floor(Math.atan2(v[0], v[1]) / step) % BINS) + BINS) % BINS]; };
}

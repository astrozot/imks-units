// The steepness of the ground, from the elevation tiles: the map's slope
// layer (slopeTile, one image per tile; app.js gives it to the map as the
// terra-slope:// protocol) and the slope at a place (slopeAt). Over about
// 50 m, as the avalanche check: cliffs, gullies and short steps look gentler
// than they are, or do not show. Pure parts tested in Node.
import { DemGrid } from './avalanche.js';

// From each slope (°) on, its colour.
export const SLOPE_CLASSES = [[25, '#f2e27a'], [30, '#f7c325'], [35, '#ee7d1a'], [40, '#d42d2d'], [45, '#7c2a8a']];
// The map's zoom from which slopes are drawn; tiles of 512 pixels.
export const SLOPE_ZOOM = 10, SLOPE_MAX_ZOOM = 12;
const RGB = SLOPE_CLASSES.map(([, c]) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));
const LIMITS = SLOPE_CLASSES.map(([deg]) => Math.tan(deg * Math.PI / 180) ** 2);
// Metres per pixel in the middle of a tile.
export function tileMetres(y, zoom, size) {
  return 40075016.686 / Math.cosh(Math.PI * (1 - 2 * (y + .5) / 2 ** zoom)) / (2 ** zoom * size);
}
// The pixels (RGBA) of a tile: `heights` (size², row by row), those of its
// neighbours { n, s, w, e } where known, `metres` per pixel, and `r`: the
// slope at a pixel is that between the pixels r away on either side (Horn).
export function slopeTile(heights, size, metres, { r = 2, n, s, w, e } = {}) {
  const wide = size + 2 * r, h = new Float32Array(wide * wide), out = new Uint8ClampedArray(size * size * 4);
  const at = (i, j) => h[(j + r) * wide + i + r], put = (i, j, v) => { h[(j + r) * wide + i + r] = v; };
  for (let j = 0; j < size; j++) h.set(heights.subarray(j * size, (j + 1) * size), (j + r) * wide + r);
  // Around the tile: its neighbours; without one, the ground goes on as it was.
  for (let k = 1; k <= r; k++) for (let j = 0; j < size; j++) {
    put(-k, j, w ? w[j * size + size - k] : 2 * at(0, j) - at(k, j));
    put(size - 1 + k, j, e ? e[j * size + k - 1] : 2 * at(size - 1, j) - at(size - 1 - k, j));
  }
  for (let k = 1; k <= r; k++) for (let i = -r; i < size + r; i++) {
    const inside = i >= 0 && i < size;
    put(i, -k, n && inside ? n[(size - k) * size + i] : 2 * at(i, 0) - at(i, k));
    put(i, size - 1 + k, s && inside ? s[(k - 1) * size + i] : 2 * at(i, size - 1) - at(i, size - 1 - k));
  }
  const run = 8 * metres * r, up = r * wide;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const o = (j + r) * wide + i + r, a = h[o - up - r], c = h[o - up + r], g = h[o + up - r], k = h[o + up + r];
    const dx = (c + 2 * h[o + r] + k - a - 2 * h[o - r] - g) / run, dy = (g + 2 * h[o + up] + k - a - 2 * h[o - up] - c) / run, t2 = dx * dx + dy * dy;
    if (!(t2 >= LIMITS[0])) continue;
    let q = LIMITS.length - 1; while (t2 < LIMITS[q]) q--;
    const p = (j * size + i) * 4; out[p] = RGB[q][0]; out[p + 1] = RGB[q][1]; out[p + 2] = RGB[q][2]; out[p + 3] = 255;
  }
  return out;
}
// The tile's image; demTile(x, y, zoom): an elevation tile's { size, data }.
// (About ±26 m either way: two pixels at zoom 12, one below; at zoom 10 the
// pixels are 50 m, and slopes gentler still.)
export async function slopeImage(demTile, x, y, zoom) {
  const count = 2 ** zoom, load = (i, j) => j < 0 || j >= count ? null : demTile((i + count) % count, j, zoom).then(DemGrid.decode).catch(() => null);
  const own = await demTile(x, y, zoom), [n, s, w, e] = await Promise.all([load(x, y - 1), load(x, y + 1), load(x - 1, y), load(x + 1, y)]);
  const fits = v => v?.length === own.size ** 2 ? v : undefined;
  const pixels = slopeTile(DemGrid.decode(own), own.size, tileMetres(y, zoom, own.size), { r: zoom >= 12 ? 2 : 1, n: fits(n), s: fits(s), w: fits(w), e: fits(e) });
  return createImageBitmap(new ImageData(pixels, own.size, own.size));
}
// The slope (°) at a place and the way it faces (° from north), or null.
export async function slopeAt(demTile, lat, lon) {
  let grid = null;
  for (const [x, y] of DemGrid.tilesFor([{ lat, lon }], 40)) {
    const tile = await demTile(x, y, 12);
    grid ||= new DemGrid(12, tile.size); grid.add(x, y, DemGrid.decode(tile));
  }
  const [gx, gy] = grid.project(lat, lon);
  return grid.coarse(Math.floor(gx), Math.floor(gy));
}

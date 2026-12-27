// The heights of buildings, where most have none in OpenStreetMap: from
// EUBUCCO (eubucco.com, ODbL), a survey's or its estimate, as points that
// tools/building-heights.py prepares (data/building-heights/; Trentino so
// far), with the kind and storeys of some. An outline of OpenStreetMap takes those of the points that lie in it;
// the two do not always divide a block into the same houses.
const ROOT = new URL('../data/building-heights/', import.meta.url), CELLS = 128;
// How near an outline's middle is to a house that it is a part of, in that
// house's radii; and how much of an outline the houses in it must cover.
const HOLDS = 1, COVERS = .25;
// Bytes to a point: version 1, of areas saved before, has no kinds.
const STRIDES = { 1: 6, 2: 7 };
export const HEIGHTS_INDEX_URL = new URL('index.json', ROOT).href;
// Which tiles there are, of those that hold z/x/y tiles: → [{ key, url }].
export function heightTiles(index, tiles) {
  if (!STRIDES[index?.version] || !index.tiles) return [];
  const found = new Map();
  for (const { z, x, y } of tiles) {
    const down = 2 ** (z - index.zoom), key = `${Math.floor(x / down)}_${Math.floor(y / down)}`;
    if (index.tiles[key]) found.set(key, { key, url: new URL(`${key}.bin?v=${index.tiles[key]}`, ROOT).href });
  }
  return [...found.values()];
}
export function decodeHeights(buffer, version = 2) {
  const n = buffer.byteLength / STRIDES[version];
  if (!Number.isInteger(n)) throw new Error('Invalid building heights');
  const points = { n, x: new Uint16Array(buffer, 0, n), y: new Uint16Array(buffer, 2 * n, n), height: new Uint8Array(buffer, 4 * n, n), size: new Uint8Array(buffer, 5 * n, n), what: version > 1 ? new Uint8Array(buffer, 6 * n, n) : new Uint8Array(n), first: new Int32Array(CELLS * CELLS).fill(-1), next: new Int32Array(n) };
  // By their place, in cells of some 100 m.
  for (let k = 0; k < n; k++) { const c = (points.y[k] >> 9) * CELLS + (points.x[k] >> 9); points.next[k] = points.first[c]; points.first[c] = k; }
  return points;
}
const inside = (ring, x, y) => { let odd = false; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) if (ring[i + 1] > y !== ring[j + 1] > y && x < ring[i] + (ring[j] - ring[i]) * (y - ring[i + 1]) / (ring[j + 1] - ring[i + 1])) odd = !odd; return odd; };
// For one map tile (z/x/y, `extent` units wide, mpp metres each) and the
// points of the tile that holds it: (ring, its area in m²) → { height,
// surveyed, kind, storeys } (0: not known; kinds as facades.js has them), or
// null where nothing is known.
export function heightLookup(points, zoom, { z, x, y }, extent, mpp) {
  const down = 2 ** (z - zoom), unit = 65536 / down / extent, left = (x % down) * 65536 / down, top = (y % down) * 65536 / down;
  return (ring, area) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, cx = 0, cy = 0;
    for (let i = 0; i < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); cx += ring[i] * 2 / ring.length; cy += ring[i + 1] * 2 / ring.length; }
    // A house much larger than this outline may hold it, its point outside.
    const margin = 40 / mpp, cell = v => Math.max(0, Math.min(CELLS - 1, Math.floor(v) >> 9)), found = [[], []], near = [null, null], kinds = new Float64Array(8); let storeys = 0, closest = Infinity;
    for (let j = cell(top + (y0 - margin) * unit); j <= cell(top + (y1 + margin) * unit); j++) for (let i = cell(left + (x0 - margin) * unit); i <= cell(left + (x1 + margin) * unit); i++) for (let k = points.first[j * CELLS + i]; k >= 0; k = points.next[k]) {
      const px = (points.x[k] + .5 - left) / unit, py = (points.y[k] + .5 - top) / unit, radius = (points.size[k] & 127) / 2, surveyed = points.size[k] >> 7, height = points.height[k] / 4;
      const what = points.what[k];
      if (inside(ring, px, py)) { kinds[what & 7] += radius * radius; const d = Math.hypot(px - cx, py - cy); if (what >> 3 && d < closest) { closest = d; storeys = what >> 3; } found[surveyed].push([height, Math.min(area, Math.PI * radius * radius)]); continue; }
      const away = Math.hypot(px - cx, py - cy) * mpp / radius;
      if (away < HOLDS && !(near[surveyed]?.away <= away)) near[surveyed] = { away, height, what };
    }
    kinds[0] = 0; const main = Math.max(...kinds), kind = main ? kinds.indexOf(main) : 0;
    for (const surveyed of [1, 0]) {
      const list = found[surveyed], all = list.reduce((s, h) => s + h[1], 0);
      if (all > area * COVERS) { let sum = 0; for (const [h, a] of list.sort((a, b) => a[0] - b[0])) if ((sum += a) >= all / 2) return { height: h, surveyed: !!surveyed, kind, storeys }; }
      if (near[surveyed]) return { height: near[surveyed].height, surveyed: !!surveyed, kind: kind || near[surveyed].what & 7, storeys: storeys || near[surveyed].what >> 3 };
    }
    return null;
  };
}
// All of that for the tiles z/x/y of the map around a place: a function of
// one of them (its number, extent, m per unit) → its lookup, or null.
export async function loadHeights(tiles, fetchImpl = fetch) {
  const get = async url => { const r = await fetchImpl(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r; };
  const index = await (await get(HEIGHTS_INDEX_URL)).json(), points = new Map();
  await Promise.all(heightTiles(index, tiles).map(async ({ key, url }) => points.set(key, decodeHeights(await (await get(url)).arrayBuffer(), index.version))));
  return ({ z, x, y }, extent, mpp) => { const down = 2 ** (z - index.zoom), found = points.get(`${Math.floor(x / down)}_${Math.floor(y / down)}`); return found ? heightLookup(found, index.zoom, { z, x, y }, extent, mpp) : null; };
}

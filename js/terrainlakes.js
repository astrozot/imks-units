// Lake colours from Sentinel-2: each lake's own summer colour (water-leaving
// reflectance in red, green, blue) instead of a guess from its type. Lakes
// are the connected water areas of the OpenStreetMap coverage grids
// (terrainosmwater.js); each is sampled in a small box at its most interior
// point, in the clearest summer scenes of Sentinel-2 Level-2A (Microsoft
// Planetary Computer: STAC search and pixel crops, CORS, no key; all GETs,
// so the terrain tile store caches them).
//
// Per scene: water pixels only (scene class water; turbid glacial water is
// often classed bare or unclassified, so those too where the short-wave
// infrared is dark); the median over the box. Water absorbs SWIR, so B11
// over water is surface reflection: sun glint (grey, strong under a high
// summer sun on the sea) plus, on small lakes, light from bright shores
// (adjacency, strongest in SWIR). Subtracting it over-corrected small lakes
// to black; instead the colour is the median of the half of the scenes
// with the least B11. Measured this way (2026-12): Ligurian Sea (0.003,
// 0.011, 0.027), Braies (0.002, 0.055, 0.056), Misurina (0.004, 0.012,
// 0.006); per-pixel B11 subtraction gave Garda (0.008, 0.028, 0.033), Moiry
// (0.028, 0.15, 0.17).
import { destination, RAD, EARTH } from './terrainmodel.js';
// East/north metres of a point around `place` (azimuthal equidistant, as
// terrainosmwater.js localXY; repeated to keep this module light).
function localPoint(place, lat, lon) {
  const p1 = place[0] * RAD, p2 = lat * RAD, dl = (lon - place[1]) * RAD;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const d = 2 * Math.asin(Math.min(1, Math.sqrt(h))) * EARTH, az = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl));
  return [d * Math.sin(az), d * Math.cos(az)];
}

export const LAKE_ATTRIBUTION = 'Lake colours: contains modified Copernicus Sentinel data (2023–2025), via Microsoft Planetary Computer';
// Palette slots (0: no colour): the renderer's uniform array.
export const LAKE_PALETTE = 32;
const STAC = 'https://planetarycomputer.microsoft.com/api/stac/v1/search';
const CROP = 'https://planetarycomputer.microsoft.com/api/data/v1/item/crop';
// Summers (mid-June to mid-September) searched; fixed, so cached answers stay valid.
const YEARS = [2023, 2024, 2025], SCENES = 6, MAX_CLOUD = 15;
// A lake needs this much water around its sampling box (m): Sentinel-2
// pixels are 10–20 m, and bright shores bleed into the first tens of metres.
const MARGIN = 35, MIN_HALF = 10, MAX_HALF = 200;

// Distance (in texels) from each water texel to the nearest land texel
// (chamfer 1 / √2); the grid's border is not a shore.
function shoreDistance(water, n) {
  const d = new Float32Array(n * n), D = 1.4142135;
  for (let i = 0; i < d.length; i++) d[i] = water[i] ? 1e9 : 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x; if (!d[i]) continue;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) { v = Math.min(v, d[i - n] + 1); if (x > 0) v = Math.min(v, d[i - n - 1] + D); if (x < n - 1) v = Math.min(v, d[i - n + 1] + D); }
    d[i] = v;
  }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) {
    const i = y * n + x; if (!d[i]) continue;
    let v = d[i];
    if (x < n - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < n - 1) { v = Math.min(v, d[i + n] + 1); if (x < n - 1) v = Math.min(v, d[i + n + 1] + D); if (x > 0) v = Math.min(v, d[i + n - 1] + D); }
    d[i] = v;
  }
  return d;
}
// The lakes of the OSM coverage grids ([{ size, extent, coverage }] per
// ring, or null), coarsest ring first so that a large lake is one lake in
// every ring: a finer ring's water area whose most interior point lies in a
// coarser ring's lake takes that lake's slot. → { ids: per ring a
// Uint8Array (palette slot per texel, 0: none) or null, lakes: [{ slot,
// box: [west, south, east, north], interior (m) }] }.
export function findLakes(grids, place, { max = LAKE_PALETTE - 1 } = {}) {
  const ids = grids.map(() => null), lakes = [];
  // Most interior point per water area, in every ring.
  const areas = grids.map(grid => {
    if (!grid) return null;
    const n = grid.size, water = new Uint8Array(n * n), label = new Int32Array(n * n).fill(-1), cell = 2 * grid.extent / n;
    for (let i = 0; i < water.length; i++) water[i] = grid.coverage[i] >= 128 ? 1 : 0;
    const dist = shoreDistance(water, n), out = [], stack = [];
    for (let s = 0; s < water.length; s++) {
      if (!water[s] || label[s] >= 0) continue;
      const k = out.length, area = { texels: [], best: s };
      label[s] = k; stack.push(s);
      while (stack.length) {
        const i = stack.pop(), x = i % n, y = (i - x) / n;
        area.texels.push(i); if (dist[i] > dist[area.best]) area.best = i;
        for (const j of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, y > 0 ? i - n : -1, y < n - 1 ? i + n : -1]) if (j >= 0 && water[j] && label[j] < 0) { label[j] = k; stack.push(j); }
      }
      const bx = area.best % n, by = (area.best - bx) / n;
      area.point = [(bx + 0.5) * cell - grid.extent, (by + 0.5) * cell - grid.extent];
      // Texel centres to the nearest land texel's centre: up to half a texel
      // more than to the shore itself; and the box is snapped (below) by up to 20 m.
      area.interior = Math.max(0, (dist[area.best] - 0.5) * cell - 20);
      out.push(area);
    }
    return { grid, label, list: out };
  });
  for (let r = grids.length - 1; r >= 0; r--) {
    const a = areas[r];
    if (!a) continue;
    const n = a.grid.size, slots = new Uint8Array(n * n);
    // Largest interiors first: the slots go to the lakes that show most.
    for (const area of [...a.list].sort((p, q) => q.interior - p.interior)) {
      let slot = 0;
      for (let c = r + 1; c < grids.length && !slot; c++) {
        const b = areas[c], s = ids[c];
        if (!b || !s) continue;
        const m = b.grid.size, cell = 2 * b.grid.extent / m, x = Math.floor((area.point[0] + b.grid.extent) / cell), y = Math.floor((area.point[1] + b.grid.extent) / cell);
        if (x >= 0 && y >= 0 && x < m && y < m) slot = s[y * m + x];
      }
      if (!slot && area.interior >= MARGIN + MIN_HALF * Math.SQRT2 && lakes.length < max) {
        slot = lakes.length + 1;
        // The box's corners, too, stay MARGIN from the shore.
        const half = Math.min(MAX_HALF, (area.interior - MARGIN) / Math.SQRT2), [ex, ny] = area.point;
        const centre = destination(place[0], place[1], Math.atan2(ex, ny) * 180 / Math.PI, Math.hypot(ex, ny));
        // Snapped to a 0.0002° lattice, so nearby viewpoints ask the same URLs.
        const snap = v => Math.round(v / 0.0002) * 0.0002, dLat = half / 111195, dLon = dLat / Math.cos(centre[0] * Math.PI / 180);
        const lat = snap(centre[0]), lon = snap(centre[1]), fix = v => +v.toFixed(4);
        lakes.push({ slot, box: [fix(lon - dLon), fix(lat - dLat), fix(lon + dLon), fix(lat + dLat)], interior: Math.round(area.interior) });
      }
      if (slot) for (const i of area.texels) slots[i] = slot;
    }
    ids[r] = slots;
  }
  return { ids, lakes };
}
// One lake's colour from Sentinel-2 ([r, g, b] reflectance, or null).
// fetchTile(url) → Response (the terrain tile store).
async function lakeColour(box, fetchTile) {
  const [w, s, e, n] = box;
  const search = `${STAC}?collections=sentinel-2-l2a&bbox=${box.join(',')}&datetime=${YEARS[0]}-06-01T00:00:00Z/${YEARS.at(-1)}-09-30T00:00:00Z&filter=${encodeURIComponent(`eo:cloud_cover<${MAX_CLOUD}`)}&filter-lang=cql2-text&limit=300&fields=id,properties.datetime,properties.eo:cloud_cover,properties.s2:processing_baseline`;
  const response = await fetchTile(search);
  if (!response.ok) throw new Error(`Sentinel-2 search HTTP ${response.status}`);
  const found = (await response.json()).features || [], seen = new Set();
  // Summer scenes, clearest first, one per day (a day's scene may come twice).
  const scenes = found.filter(f => { const d = f.properties?.datetime || '', md = d.slice(5, 10); return md >= '06-15' && md <= '09-15'; })
    .sort((a, b) => a.properties['eo:cloud_cover'] - b.properties['eo:cloud_cover'])
    .filter(f => { const day = f.properties.datetime.slice(0, 10); if (seen.has(day)) return false; seen.add(day); return true; });
  const colours = [];
  let lost = 0;
  for (const f of scenes) {
    if (colours.length >= SCENES) break;
    const url = `${CROP}/${w},${s},${e},${n}.npy?collection=sentinel-2-l2a&item=${f.id}&assets=B02&assets=B03&assets=B04&assets=SCL&assets=B11`;
    let bands;
    try { const r = await fetchTile(url); if (!r.ok) { lost++; continue; } bands = readNpy(await r.arrayBuffer()); } catch { lost++; continue; }
    if (!bands || bands.shape.length !== 3 || bands.shape[0] < 6) continue;
    const c = sceneColour(bands, Number(f.properties['s2:processing_baseline']) >= 4 ? 1000 : 0);
    if (c) colours.push(c);
  }
  // Too few clear scenes is an answer (no colour); scenes that could not be read are not.
  if (colours.length < 2) { if (lost) throw new Error('Sentinel-2 scenes unavailable'); return null; }
  const clean = colours.sort((a, b) => a[3] - b[3]).slice(0, Math.max(2, colours.length >> 1));
  return [0, 1, 2].map(k => Math.max(0, Math.min(0.4, median(clean.map(c => c[k])))));
}
const median = v => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Bands B02, B03, B04, SCL, B11 and the valid mask: the scene's water colour
// [r, g, b, B11] (reflectance), or null if under half the box is clear
// water (clouds, shadow, ice).
export function sceneColour({ shape, data }, offset) {
  const [, h, w] = shape, size = h * w, band = k => data.subarray(k * size, (k + 1) * size);
  const [blue, green, red, scl, swir, mask] = [0, 1, 2, 3, 4, 5].map(band), rows = [[], [], [], []];
  let valid = 0;
  for (let i = 0; i < size; i++) {
    if (!mask[i]) continue;
    valid++;
    const c = scl[i];
    if (!(c === 6 || ((c === 5 || c === 7) && swir[i] - offset < 300))) continue;
    rows[0].push((red[i] - offset) / 10000); rows[1].push((green[i] - offset) / 10000); rows[2].push((blue[i] - offset) / 10000); rows[3].push((swir[i] - offset) / 10000);
  }
  if (rows[0].length < 4 || rows[0].length < valid / 2) return null;
  return rows.map(median);
}
// A NumPy .npy array (little-endian unsigned 16-bit, C order): { shape, data }.
export function readNpy(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] !== 0x93 || String.fromCharCode(...b.subarray(1, 6)) !== 'NUMPY') return null;
  const headerLength = b[6] >= 2 ? new DataView(buffer).getUint32(8, true) : new DataView(buffer).getUint16(8, true), start = b[6] >= 2 ? 12 : 10;
  const header = new TextDecoder().decode(b.subarray(start, start + headerLength));
  if (!/'descr':\s*'<u2'/.test(header) || /'fortran_order':\s*True/.test(header)) return null;
  const shape = (/'shape':\s*\(([^)]*)\)/.exec(header)?.[1] || '').split(',').map(s => s.trim()).filter(Boolean).map(Number);
  const offset = start + headerLength, count = shape.reduce((a, v) => a * v, 1);
  if (offset + count * 2 > buffer.byteLength) return null;
  return { shape, data: new Uint16Array(buffer.slice(offset, offset + count * 2)) };
}
// The palette: LAKE_PALETTE × rgb, −1 where a slot has no colour.
// Lakes are fetched `concurrency` at a time; after `timeout` ms the
// remaining ones are given up (the panorama keeps its modelled colours).
export async function lakePalette(lakes, { fetchTile, concurrency = 4, timeout = 90000, onLake = () => {} } = {}) {
  const slots = Math.max(LAKE_PALETTE, ...lakes.map(l => l.slot + 1));
  const palette = new Float32Array(slots * 3).fill(-1), queue = [...lakes], deadline = Date.now() + timeout;
  let coloured = 0, failed = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length && Date.now() < deadline) {
      const lake = queue.shift();
      try { const c = await lakeColour(lake.box, fetchTile); if (c) { palette.set(c, lake.slot * 3); coloured++; } onLake(lake, c); } catch { failed++; onLake(lake, null, true); }
    }
  }));
  return { palette, metrics: { lakes: lakes.length, coloured, failed } };
}
const lakePoint = ({ interior, box: [w, s, e, n] }, rgb) => ({ lat: (s + n) / 2, lon: (w + e) / 2, interior, rgb: [...rgb] });
// Lake colours kept on the device (Cache Storage, one JSON list of points),
// so that any later panorama near an earlier one finds them. Also lakes
// sampled without finding a colour (rgb −1), but not failed downloads.
// Points older than MEMORY_AGE are sampled again; the newest MEMORY_LIMIT stay.
export const LAKE_MEMORY = 'imks-data-lake-colours';
const MEMORY_KEY = 'https://imks.invalid/lake-colours', MEMORY_AGE = 365 * 864e5, MEMORY_LIMIT = 2000;
export function lakeMemory({ cacheStorage = globalThis.caches, now = () => Date.now() } = {}) {
  const valid = p => Number.isFinite(p?.lat) && Number.isFinite(p.lon) && Array.isArray(p.rgb) && p.rgb.length === 3 && p.rgb.every(Number.isFinite) && now() - p.stored < MEMORY_AGE;
  const read = async () => {
    try { const list = await (await (await cacheStorage.open(LAKE_MEMORY)).match(MEMORY_KEY))?.json(); return Array.isArray(list) ? list.filter(valid) : []; }
    catch { return []; }
  };
  let writing = Promise.resolve();
  return {
    read,
    // Each lake is saved as soon as it is sampled: the worker may be stopped at any time.
    add(point) {
      return writing = writing.then(async () => {
        try {
          const list = [...await read(), { ...point, stored: now() }].slice(-MEMORY_LIMIT);
          await (await cacheStorage.open(LAKE_MEMORY)).put(MEMORY_KEY, new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json' } }));
        } catch { /* storage full or unavailable */ }
      });
    },
    settled: () => writing,
  };
}
// The palette of a view near an earlier one (Terra following the GPS): lakes
// holding a point of `known` ([{ lat, lon, interior, rgb }], the earlier view's table;
// rgb −1: sampled without finding a colour) take it without requests. Their
// sampling boxes shift with the viewpoint, so the tile cache alone would not
// save the searches. New lakes hold the view back at most `patience` ms; those not done keep the modelled colours, and the next view
// asks for them. → { palette, table (for the next view), metrics }.
export async function nearbyPalette({ ids, lakes }, grids, place, { known = null, patience = Infinity, onSampled = () => {}, ...options } = {}) {
  const colours = slotColours(known, ids, grids, place), reused = colours.size, missing = lakes.filter(l => !colours.has(l.slot));
  const palette = new Float32Array(LAKE_PALETTE * 3).fill(-1);
  let open = true, timer;
  const sampling = lakePalette(missing, { ...options, onLake: (lake, rgb, failed) => { if (!failed) onSampled(lakePoint(lake, rgb || [-1, -1, -1])); if (open) colours.set(lake.slot, rgb || [-1, -1, -1]); } });
  await (Number.isFinite(patience) && missing.length ? Promise.race([sampling, new Promise(resolve => { timer = setTimeout(resolve, patience); })]) : sampling);
  open = false; clearTimeout(timer);
  for (const [slot, rgb] of colours) if (slot < LAKE_PALETTE) palette.set(rgb, slot * 3);
  const table = lakes.filter(l => colours.has(l.slot)).map(l => lakePoint(l, colours.get(l.slot)));
  return { palette, table, metrics: { lakes: lakes.length, coloured: table.filter(l => l.rgb[0] >= 0).length, reused } };
}

// --- Offline (Terra's saved areas) -------------------------------------------
// A saved area keeps its lakes' colours as points (each lake's sampling-box
// centre) with their colour, in the package's own cache at this URL; a view
// built offline gives each of its lakes the colour of a point inside it.
export const LAKE_TABLE_URL = 'https://imks.invalid/terra/lake-colours.json';
// The table for an area: lakes of `grids` (nested squares around `place`,
// as findLakes) with their Sentinel-2 colours. { version, lakes: [{ lat,
// lon, rgb }] }.
// known: table points already saved (other areas): lakes holding one take
// its colour without new requests.
export async function lakeTable(grids, place, { fetchTile, max = 150, concurrency = 6, timeout = 240000, known = [] } = {}) {
  const { ids, lakes } = findLakes(grids, place, { max: Math.min(max, 254) });
  const reuse = slotColours(known, ids, grids, place), missing = lakes.filter(l => !reuse.has(l.slot));
  const { palette, metrics } = await lakePalette(missing, { fetchTile, concurrency, timeout });
  const out = [];
  for (const lake of lakes) {
    const rgb = reuse.get(lake.slot) || [...palette.slice(lake.slot * 3, lake.slot * 3 + 3)];
    if (rgb[0] < 0) continue;
    const [w, s, e, n] = lake.box;
    out.push({ lat: +((s + n) / 2).toFixed(5), lon: +((w + e) / 2).toFixed(5), rgb: rgb.map(v => +v.toFixed(4)) });
  }
  return { version: 1, lakes: out, metrics: { ...metrics, reused: reuse.size } };
}
// Slot → colour for the table points that fall in a lake of `ids` (the
// finest ring holding each point decides).
function slotColours(points, ids, grids, place) {
  const out = new Map();
  for (const point of points || []) {
    let [x, y] = localPoint(place, point.lat, point.lon);
    // A lake cut by the outermost grid's edge: a step away its point may lie
    // just outside. Moved to the edge by less than `interior` (its distance
    // to the shore, m; nearbyPalette's tables), it is still in the lake.
    const edge = grids.filter(Boolean).at(-1), limit = edge ? edge.extent * (1 - 1 / edge.size) : 0, cx = Math.max(-limit, Math.min(limit, x)), cy = Math.max(-limit, Math.min(limit, y));
    if (Math.hypot(cx - x, cy - y) < (point.interior || 0)) { x = cx; y = cy; }
    for (let r = 0; r < grids.length; r++) {
      const g = grids[r], slots = ids[r];
      if (!g || !slots) continue;
      const cell = 2 * g.extent / g.size, i = Math.floor((x + g.extent) / cell), j = Math.floor((y + g.extent) / cell);
      if (i < 0 || j < 0 || i >= g.size || j >= g.size) continue;
      const slot = slots[j * g.size + i];
      if (slot && !out.has(slot)) out.set(slot, point.rgb);
      break;
    }
  }
  return out;
}
// A view's palette from an area's table: each lake (slot in `ids`, per ring
// grid as findLakes) takes the colour of the first table point inside it.
export function paletteFromTable(table, ids, grids, place) {
  const palette = new Float32Array(LAKE_PALETTE * 3).fill(-1), colours = slotColours(table?.lakes, ids, grids, place);
  for (const [slot, rgb] of colours) if (slot < LAKE_PALETTE) palette.set(rgb, slot * 3);
  return { palette, metrics: { coloured: colours.size, offline: true } };
}

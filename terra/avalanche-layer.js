// The avalanche layer of Terra's map, from the same EAWS bulletins and
// warning regions as the route's avalanche check (avalanche.js). Two views,
// chosen in its bar:
// - Regions: each warning region filled in its danger level's colour (the
//   EAWS scale; the highest level of the day part), labelled with the level
//   and, where the bulletin splits by elevation, both levels and the limit.
//   The bar describes the region at the map centre: ratings and problems.
// - Slopes: steep slopes coloured care (orange) or avoid (red) by the route
//   check's rules (classify: steepness over ~50 m against the danger at the
//   slope's elevation, more so in the problems' aspects and elevations),
//   computed from the elevation tiles of the view: z12 from zoom 12 in, z11
//   from zoom 10.5 (each pixel there spans two of z12, so the same ~50 m
//   baseline is one pixel instead of two; the z11 heights are averages, so
//   short steep steps read a little gentler).
//   Slopes themselves only: the runouts below them are not traced (the
//   route check does that for a route).
// Times: now, the afternoon when a bulletin rates it apart, and tomorrow
// once its bulletin is out.
import { getLocale } from '../js/i18n.js';
import { tf, aspectWord, dangerName, problemName, DANGER_NAMES, DANGER_COLOURS, CLASS_COLOURS, DemGrid, loadBulletins, loadRegions, byRegion, bulletinAt, dangerAt, classify, regionAt } from './avalanche.js';
import { layerBar, beforeId } from './weather-layers.js';

export const AVALANCHE_CREDIT = 'Avalanches: EAWS services';
const FILL_ID = 'avalanche-regions', LINE_ID = 'avalanche-lines', LABEL_ID = 'avalanche-labels', SLOPE_PREFIX = 'avalanche-slope-';
const REGION_MIN_ZOOM = 6.5, SLOPE_MIN_ZOOM = 10.5, MAX_KEYS = 12, MAX_TILES = 16, BLOCK = 16, HOUR = 3600e3;
// Elevation tiles for the slopes at a map zoom: their zoom, the sampling
// step and the slope window (pixels): the window is ±26 m either way;
// samples ~26 m apart from z12, ~52 m from z11 (about a screen pixel there).
export const slopeDem = mapZoom => mapZoom >= 12 ? { zoom: 12, step: 2, r: 2 } : { zoom: 11, step: 2, r: 1 };
const DEG = Math.PI / 180;

// ---- Regions ----

// Signed area of a flat [lon, lat, …] ring.
const area = r => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += (r[j] - r[i]) * (r[j + 1] + r[i + 1]); return a / 2; };
const inRing = (r, lon, lat) => { let inside = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1]; if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside; } return inside; };
const pairs = r => { const out = []; for (let i = 0; i < r.length; i += 2) out.push([r[i], r[i + 1]]); return out; };
// A region's rings (even-odd: holes are rings too) as GeoJSON polygons:
// a ring inside an even number of others is an outline (counter-clockwise),
// inside an odd number a hole (clockwise) of the smallest ring around it.
export function ringsToPolygons(rings) {
  const depth = rings.map((r, k) => rings.filter((o, m) => m !== k && inRing(o, r[0], r[1])).length);
  const polygons = new Map();
  rings.forEach((r, k) => { if (depth[k] % 2 === 0) polygons.set(k, [pairs(area(r) < 0 ? r : reverse(r))]); });
  rings.forEach((r, k) => {
    if (depth[k] % 2 === 0) return;
    const parent = [...polygons.keys()].filter(m => inRing(rings[m], r[0], r[1])).sort((a, b) => Math.abs(area(rings[a])) - Math.abs(area(rings[b])))[0];
    if (parent != null) polygons.get(parent).push(pairs(area(r) > 0 ? r : reverse(r)));
  });
  return [...polygons.values()];
}
function reverse(r) { const out = []; for (let i = r.length - 2; i >= 0; i -= 2) out.push(r[i], r[i + 1]); return out; }
// A bulletin's danger at a time as { high, low, limit }: the highest level
// and, when it changes with elevation, the level below `limit` (m).
export function dangerSplit(b, time) {
  const limits = [...new Set(b.ratings.flatMap(r => [r.lower, r.upper]).filter(v => v != null))].sort((x, y) => x - y);
  const high = dangerAt(b, 9000, time);
  for (const limit of limits) {
    const low = dangerAt(b, limit - 1, time), above = dangerAt(b, limit, time);
    if (low !== above) return { high: Math.max(low, above), low: Math.min(low, above), limit, upper: above >= low };
  }
  return { high: Math.max(high, dangerAt(b, 0, time)), low: null, limit: null, upper: true };
}
const levelText = L => `${Math.floor(L)}${L % 1 ? '+' : ''}`;
const number = m => Math.round(m).toLocaleString(getLocale() ?? 'en'), metres = m => `${number(m)} m`;
// The regions with a bulletin at a time, as GeoJSON (level, label).
export function regionFeatures(areas, regions, time) {
  const features = [];
  for (const a of areas) for (const r of a.regions) {
    const pick = bulletinAt(regions.get(r.id), time);
    if (!pick) continue;
    const d = dangerSplit(pick.bulletin, time);
    if (!d.high) continue;
    // Drawn by the map: translated here (the map shows it again when the language changes).
    const label = d.low == null ? levelText(d.high) : tf(d.upper ? '{1} above {2}\n{3} below' : '{1} below {2}\n{3} above', levelText(d.high), metres(d.limit), levelText(d.low));
    features.push({ type: 'Feature', id: features.length, geometry: { type: 'MultiPolygon', coordinates: ringsToPolygons(r.rings) }, properties: { id: r.id, level: Math.floor(d.high), label } });
  }
  return { type: 'FeatureCollection', features };
}
// The region's bulletin in words: { title, detail }.
const ASPECT_ORDER = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function regionText(pick, id, time) {
  if (!pick) return { title: tf('No bulletin here'), detail: '' };
  const b = pick.bulletin, d = dangerSplit(b, time), name = b.names?.[id] || id;
  const title = !d.high ? tf('No rating') : d.low == null ? `${levelText(d.high)} ${dangerName(Math.floor(d.high))}` : tf(d.upper ? '{1} {2} above {3}, {4} below' : '{1} {2} below {3}, {4} above', levelText(d.high), dangerName(Math.floor(d.high)), metres(d.limit), levelText(d.low));
  const range = p => p.lower != null && p.upper != null ? ` ${metres(p.lower)}–${metres(p.upper)}` : p.lower != null ? ` ${tf('above {1} m', number(p.lower))}` : p.upper != null ? ` ${tf('below {1} m', number(p.upper))}` : '';
  const problems = b.problems.filter(p => p.period === 'all_day' || (p.period === 'earlier') === (new Date(time).getHours() < 12))
    .map(p => `${problemName(p.type)} (${p.aspects.size === 0 || p.aspects.size >= 8 ? tf('all aspects') : ASPECT_ORDER.filter(a => p.aspects.has(a)).map(aspectWord).join(', ')}${range(p)})`);
  return { title, detail: `${name}${problems.length ? `: ${problems.join('; ')}` : ''}${pick.assumed ? ` ${tf('(latest bulletin, assumed unchanged)')}` : ''}` };
}
// The times to show: now, this afternoon (when some bulletin splits the
// day), tomorrow morning and afternoon, each only where a bulletin holds it.
export function avalancheSteps(bulletins, now = Date.now()) {
  const split = bulletins.some(b => b.ratings.some(r => r.period !== 'all_day'));
  const at = (days, hour) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return +d; };
  const candidates = [now, ...(split ? [at(0, 14)] : []), at(1, 9), ...(split ? [at(1, 14)] : [])].filter(t => t >= now);
  return [...new Set(candidates)].filter(t => bulletins.some(b => b.from <= t && t < b.to)).sort((a, b) => a - b);
}

// ---- Slopes ----

// The care/avoid terrain of one elevation tile: every `step`-th pixel's
// slope over ~50 m (window ±r pixels; rock steeper than 55° left out) and
// the warning region (looked up once per BLOCK samples), kept for reuse at
// other times (slopePixels classifies it).
export function tileTerrain(grid, x, y, areas, { step = 2, r = 2 } = {}) {
  const n = grid.size / step, slope = new Float32Array(n * n).fill(NaN), aspect = new Float32Array(n * n), ele = new Float32Array(n * n), region = new Array(Math.ceil(n / BLOCK) ** 2).fill(null);
  const world = grid.world, STEP = step;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const gx = x * grid.size + i * STEP, gy = y * grid.size + j * STEP, w = grid.coarse(gx, gy, r);
    if (!w || w.slope < 25 || w.slope > 55) continue;
    slope[j * n + i] = w.slope; aspect[j * n + i] = w.aspect; ele[j * n + i] = grid.height(gx, gy);
  }
  const blocks = Math.ceil(n / BLOCK);
  for (let bj = 0; bj < blocks; bj++) for (let bi = 0; bi < blocks; bi++) {
    const gx = x * grid.size + (bi + .5) * BLOCK * STEP, gy = y * grid.size + (bj + .5) * BLOCK * STEP;
    const lon = gx / world * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * gy / world))) / DEG;
    region[bj * blocks + bi] = regionAt(areas, lat, lon)?.id ?? null;
  }
  return { n, slope, aspect, ele, region, blocks };
}
const RGBA = CLASS_COLOURS.map(c => c ? [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)] : null);
export function slopePixels({ n, slope, aspect, ele, region, blocks }, regions, time) {
  const data = new Uint8ClampedArray(n * n * 4), picks = new Map();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    if (!(slope[k] >= 25)) continue;
    const id = region[Math.floor(j / BLOCK) * blocks + Math.floor(i / BLOCK)];
    if (!id) continue;
    if (!picks.has(id)) picks.set(id, bulletinAt(regions.get(id), time)?.bulletin ?? null);
    const b = picks.get(id);
    if (!b) continue;
    const c = classify({ slope: slope[k], aspect: aspect[k], ele: ele[k], alpha: null }, b, time);
    if (!c) continue;
    data.set([...RGBA[c.cls], c.cls === 2 ? 190 : 150], k * 4);
  }
  return data;
}
const tileCorners = (x, y, z) => {
  const n = 2 ** z, lon = i => i / n * 360 - 180, lat = j => Math.atan(Math.sinh(Math.PI * (1 - 2 * j / n))) / DEG;
  return [[lon(x), lat(y)], [lon(x + 1), lat(y)], [lon(x + 1), lat(y + 1)], [lon(x), lat(y + 1)]];
};

// demTile(x, y, zoom): an elevation tile's RGBA pixels ({ size, data }).
export function avalancheOverlay(map, { under = [], mode = 'regions', demTile, onMode = () => {}, onBusy = () => {} } = {}) {
  let enabled = false, areas = null, keys = '', bulletins = [], regions = new Map(), token = 0, slopeJob = 0, grid = null;
  // One height grid for all tiles of a zoom (slopes at a tile's edge need
  // its neighbours); a tile's terrain is worked out again when more of its
  // neighbours have arrived.
  const terrain = new Map(), shown = new Set();
  const neighbours = (x, y) => { let k = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && grid.tiles.has(`${x + dx}/${y + dy}`)) k++; return k; };
  const ui = layerBar({
    name: 'Avalanches', cls: 'avalanche-bar', view: mode, step: HOUR, onBusy,
    views: [{ id: 'regions', text: 'Regions', timed: true }, { id: 'slopes', text: 'Slopes', timed: true }],
    extra: `<p class="layer-note av-detail"></p>
      <div class="av-legend" data-view="regions">${[1, 2, 3, 4, 5].map(L => `<span><i style="background:${DANGER_COLOURS[L]}"></i>${L} ${DANGER_NAMES[L]}</span>`).join('')}</div>
      <div class="av-legend" data-view="slopes"><span><i style="background:${CLASS_COLOURS[1]}"></i>Care</span><span><i style="background:${CLASS_COLOURS[2]}"></i>Avoid</span><em>steep slopes by the bulletin; runouts below them not shown; a planning aid, not a decision</em></div>`,
    onView: view => { removeLayers(); onMode(view); ensureLayers(); showStep(); },
    onStep: () => showStep(),
  });
  const detail = ui.$('.av-detail');
  const centre = () => { const c = map.getCenter(); return [c.lat, c.lng]; };

  function ensureLayers() {
    if (!enabled || !areas || ui.view !== 'regions' || map.getLayer(FILL_ID)) return;
    try {
      if (!map.getSource(FILL_ID)) map.addSource(FILL_ID, { type: 'geojson', data: regionFeatures([], regions, Date.now()) });
      const before = beforeId(map, under);
      const colour = ['match', ['get', 'level'], 1, DANGER_COLOURS[1], 2, DANGER_COLOURS[2], 3, DANGER_COLOURS[3], 4, DANGER_COLOURS[4], 5, DANGER_COLOURS[5], DANGER_COLOURS[0]];
      map.addLayer({ id: FILL_ID, type: 'fill', source: FILL_ID, minzoom: REGION_MIN_ZOOM, paint: { 'fill-color': colour, 'fill-opacity': .38 } }, before);
      map.addLayer({ id: LINE_ID, type: 'line', source: FILL_ID, minzoom: REGION_MIN_ZOOM, paint: { 'line-color': 'rgba(60, 60, 60, .55)', 'line-width': 1 } }, before);
      map.addLayer({ id: LABEL_ID, type: 'symbol', source: FILL_ID, minzoom: 8, layout: { 'text-field': ['get', 'label'], 'text-font': ['Bold'], 'text-size': 12, 'symbol-placement': 'point', 'text-max-width': 12 }, paint: { 'text-color': '#2b2b2b', 'text-halo-color': 'rgba(255, 255, 255, .9)', 'text-halo-width': 1.6 } });
      showStep();
    } catch {
      map.once('idle', ensureLayers);
    }
  }
  function removeSlopes() { for (const id of shown) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); } shown.clear(); }
  function removeLayers() {
    slopeJob++; ui.setLoading(false);
    for (const id of [LABEL_ID, LINE_ID, FILL_ID]) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(FILL_ID)) map.removeSource(FILL_ID);
    removeSlopes();
  }
  // The region at the map centre, in the bar.
  function describe() {
    const t = ui.time, c = centre(), at = areas && regionAt(areas, c[0], c[1]);
    if (!t || !at) { ui.text(areas && bulletins.length ? 'No bulletin here' : ''); detail.textContent = ''; return; }
    const words = regionText(bulletinAt(regions.get(at.id), t), at.id, t);
    ui.text(words.title); detail.textContent = words.detail;
  }
  function showStep() {
    ui.label();
    if (!areas) return;
    describe();
    if (ui.view === 'regions') {
      if (!map.getSource(FILL_ID)) ensureLayers();
      else map.getSource(FILL_ID).setData(regionFeatures(areas.filter(a => keys.split(',').includes(a.key)), regions, ui.time ?? Date.now()));
    } else drawSlopes();
  }
  // The care/avoid slopes of the view's z12 tiles, one tile at a time (the
  // page stays responsive); their terrain is kept for other times.
  async function drawSlopes() {
    const job = ++slopeJob, t = ui.time;
    if (map.getZoom() < SLOPE_MIN_ZOOM) { removeSlopes(); ui.setLoading(false); ui.say('Zoom in to see the slopes.'); return; }
    if (!t) return;
    ui.say('');
    const dem = slopeDem(map.getZoom()), z = dem.zoom;
    const b = map.getBounds(), n = 2 ** z, tx = lon => Math.floor((lon + 180) / 360 * n), ty = lat => Math.floor((1 - Math.asinh(Math.tan(Math.max(-85, Math.min(85, lat)) * DEG)) / Math.PI) / 2 * n);
    const wanted = [];
    for (let y = ty(b.getNorth()); y <= ty(b.getSouth()); y++) for (let x = tx(b.getWest()); x <= tx(b.getEast()); x++) wanted.push([x, y]);
    if (wanted.length > MAX_TILES) { removeSlopes(); ui.setLoading(false); ui.say('Zoom in to see the slopes.'); return; }
    const idOf = (x, y) => `${SLOPE_PREFIX}${z}-${x}-${y}`;
    for (const id of [...shown]) if (!wanted.some(([x, y]) => id === idOf(x, y))) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); shown.delete(id); }
    ui.setLoading(true);
    try { await slopesOf(job, t, dem, wanted, idOf); } finally { if (job === slopeJob) ui.setLoading(false); }
  }
  async function slopesOf(job, t, dem, wanted, idOf) {
    const z = dem.zoom;
    // Heights first (all the view's tiles), then each tile's slopes.
    for (const [x, y] of wanted) {
      if (grid?.zoom === z && grid.tiles.has(`${x}/${y}`)) continue;
      try {
        const tile = await demTile(x, y, z);
        if (job !== slopeJob) return;
        if (!grid || grid.size !== tile.size || grid.zoom !== z) { grid = new DemGrid(z, tile.size); terrain.clear(); }
        grid.add(x, y, DemGrid.decode(tile));
        if (grid.tiles.size > 2 * MAX_TILES) grid.tiles.delete(grid.tiles.keys().next().value);
      } catch { if (job === slopeJob) ui.say('The elevation tiles for the slopes are not available here.'); }
    }
    for (const [x, y] of wanted) {
      const key = `${x}/${y}`;
      if (grid?.zoom !== z || !grid.tiles.has(key)) continue;
      const around = neighbours(x, y);
      if (!terrain.has(key) || terrain.get(key).around < around) {
        terrain.set(key, { ...tileTerrain(grid, x, y, areas, dem), around });
        if (terrain.size > MAX_TILES + 4) terrain.delete(terrain.keys().next().value);
        await new Promise(resolve => setTimeout(resolve, 0));
        if (job !== slopeJob) return;
      }
      const tt = terrain.get(key), canvas = document.createElement('canvas');
      canvas.width = canvas.height = tt.n;
      canvas.getContext('2d').putImageData(new ImageData(slopePixels(tt, regions, t), tt.n, tt.n), 0, 0);
      const id = idOf(x, y), image = { url: canvas.toDataURL('image/png'), coordinates: tileCorners(x, y, z) };
      if (map.getSource(id)) map.getSource(id).updateImage(image);
      else {
        map.addSource(id, { type: 'image', ...image });
        map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-resampling': 'linear', 'raster-fade-duration': 0, 'raster-opacity': .75 } }, beforeId(map, under));
        shown.add(id);
      }
    }
  }
  // Regions, then the bulletins of the areas in view (at most 12 areas).
  async function load() {
    if (!enabled) return;
    const mine = ++token;
    if (map.getZoom() < REGION_MIN_ZOOM) { ui.text(''); detail.textContent = ''; ui.say('Zoom in to see the avalanche bulletins.'); return; }
    try {
      areas ||= await loadRegions();
      const b = map.getBounds(), inView = areas.filter(a => a.bbox[0] <= b.getEast() && a.bbox[2] >= b.getWest() && a.bbox[1] <= b.getNorth() && a.bbox[3] >= b.getSouth());
      const next = inView.slice(0, MAX_KEYS).map(a => a.key).sort().join(',');
      if (next === keys) { showStep(); return; }
      if (!next) { keys = ''; bulletins = []; regions = new Map(); ui.setSteps([]); ui.say('No avalanche warning service covers this area.'); showStep(); return; }
      ui.say(bulletins.length ? '' : 'Loading the avalanche bulletins…'); ui.setLoading(true);
      const got = await loadBulletins(next.split(',')).finally(() => { if (mine === token) ui.setLoading(false); });
      if (mine !== token) return;
      keys = next; bulletins = got; regions = byRegion(got);
      ui.setSteps(avalancheSteps(got));
      ui.say(got.length ? '' : 'No avalanche bulletin for this area now (out of season, or not yet published).');
      ensureLayers(); showStep();
    } catch {
      if (mine === token) ui.say(navigator.onLine === false ? 'The avalanche bulletins need a connection (or one loaded in the last days).' : 'The avalanche bulletins are not available right now.');
    }
  }
  map.on('styledata', ensureLayers);
  map.on('moveend', () => { if (enabled) load(); });

  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      ui.show(on);
      document.body.classList.toggle('avalanche-on', on);
      if (on) { ensureLayers(); load(); }
      else { token++; removeLayers(); }
    },
    get enabled() { return enabled; },
    get mode() { return ui.view; },
    get loading() { return ui.loading; },
  };
}

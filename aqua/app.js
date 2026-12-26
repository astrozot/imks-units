import { formatCoordinates } from '../terra/coordinates.js';
import { mapStyle, MAP_CREDIT, DEPTH_CREDIT, palette, depthColors, contourFilter, contourWidth, safetyLevel, levelDepth } from './style.js';
import { toGeoJSON, cellsFor, cellKey, details, rhythm, lightOn, flareColour, basinAt, BASE as SEAMARK_BASE } from './seamarks.js';
import { installSymbols } from './symbols.js';
import { marinePanel } from './marine.js';
import { declination, formatVariation } from '../js/geomag.js';
import { distance, bearing, destination, formatNm, formatCourse, formatKn, formatPosition, formatDuration, motion, depthAt, legs, shoalCheck } from './nav.js';
import { areaBounds, plan, estimate, saveArea, removeArea, listAreas, areaAt } from './offline.js';
import { APP_SHELL_VERSION } from './config.js';
import { offerUpdates } from '../js/updateoffer.js';
import { showStorageProtection, storageProtection } from '../terra/storage-status.js';
import { ContourActor } from '../terra/contour-actor.js';
import { mapPixelRatio, contourCacheSize, whenMapSettles } from '../terra/map-performance.js';
import { createSearch, tileFeature, searchWorld } from '../terra/search.js';
import { mountainViewer } from '../terra/mountains.js';
import { fetchTerrainNames } from '../js/terrainnames.js';
import { EYE_HEIGHT } from '../js/terrainmesh.js';
import { radarOverlay } from '../js/radar.js';

const $ = id => document.getElementById(id);
const NM = 1852;
const remembered = (key, fallback) => { try { return JSON.parse(localStorage.getItem(`aqua:${key}`)) ?? fallback; } catch { return fallback; } };
const remember = (key, value) => { try { localStorage.setItem(`aqua:${key}`, JSON.stringify(value)); } catch { /* the chart works without saved preferences */ } };
const DEFAULTS = { draft: 1.8, margin: 1, eye: 2.5, speed: 5, depthShading: true, contours: true, seabed: true, seamarks: true, night: false, radar: false, skyline: false, weather: true, center: true, labels: { peaks: true, settlements: true, water: true, cabins: false }, anchorRadius: 40, courses: 'true' };
let settings = { ...DEFAULTS, ...remembered('settings', {}) };
// Magnetic variation (WMM2025) at a place, by 0.1° cells: courses and
// bearings are true (°T), or magnetic (°M) for steering by the compass.
const variations = new Map();
const variation = at => {
  if (!at) return 0;
  const key = `${Math.round(at[0] * 10)},${Math.round(at[1] * 10)}`;
  if (!variations.has(key)) variations.set(key, declination(Math.round(at[0] * 10) / 10, Math.round(at[1] * 10) / 10));
  return variations.get(key);
};
const course = (deg, at) => settings.courses === 'magnetic' ? `${formatCourse((deg - variation(at) + 360) % 360)}M` : `${formatCourse(deg)}T`;
const safety = () => settings.draft + settings.margin;
const styleSettings = () => ({ ...settings, safety: safety() });
let map, radar = null, shellReady = false, openSheetId = null, noticeTimer, pin = null, pointPlace = null;
const EMPTY = { type: 'FeatureCollection', features: [] };
const autoUrl = kind => new URL(`tiles/auto/${kind}/`, location.href).href + '{z}/{x}/{y}';
const depthUrl = () => shellReady ? autoUrl('depth') : null;

function notice(message, action) {
  const el = $('notice'); el.textContent = message;
  if (action && message) { const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label; b.onclick = () => { el.textContent = ''; action.run(); }; el.append(b); }
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.textContent = ''; }, action ? 8000 : 6500);
}
function node(tag, text, className) { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; }

// --- Sheets ------------------------------------------------------------------------
const SHEETS = ['point-sheet', 'route-sheet', 'nav-sheet', 'settings-dialog', 'packs-dialog'];
const DOCK = { 'settings-dialog': 'open-settings', 'route-sheet': 'open-route', 'nav-sheet': 'open-nav', 'packs-dialog': 'open-packs' };
function openSheet(id) {
  openSheetId = id;
  for (const sheet of SHEETS) $(sheet).hidden = sheet !== id;
  for (const [sheet, control] of Object.entries(DOCK)) $(control).classList.toggle('open', sheet === id);
  document.body.classList.toggle('sheet-open', !!id);
  document.body.classList.toggle('routing', id === 'route-sheet');
  if (id !== 'point-sheet') { pin?.remove(); pin = null; stopLight(); weather.hide(); }
  if (id === 'packs-dialog') updateFrame(); else map?.getSource('frame')?.setData(EMPTY);
  if (id === 'route-sheet') route.render();
}
const closeSheet = () => { if (openSheetId) openSheet(null); };
for (const sheet of SHEETS) $(sheet).querySelector('[data-close]').onclick = closeSheet;
document.addEventListener('keydown', event => { if (event.key === 'Escape' && openSheetId && !viewer.isOpen() && !search.isOpen()) closeSheet(); });
for (const sheet of SHEETS) {
  const head = $(sheet).querySelector('.sheet-head'); let start = null;
  head.addEventListener('pointerdown', event => { start = event.clientY; });
  head.addEventListener('pointerup', event => { if (start !== null && event.clientY - start > 50) closeSheet(); start = null; });
}
const toggleSheet = id => () => openSheet(openSheetId === id ? null : id);
$('open-settings').onclick = toggleSheet('settings-dialog');
$('open-nav').onclick = toggleSheet('nav-sheet');
$('open-route').onclick = () => { if (openSheetId === 'route-sheet') closeSheet(); else { openSheet('route-sheet'); if (route.points.length > 1) requestAnimationFrame(() => route.fit()); } };
$('open-packs').onclick = () => { if (openSheetId === 'packs-dialog') { closeSheet(); return; } openSheet('packs-dialog'); renderAreas(); requestAnimationFrame(fitFrame); };
const topBarBottom = () => document.querySelector('.top').getBoundingClientRect().bottom;
function visibleCenter() {
  const box = map.getContainer().getBoundingClientRect(), sheet = openSheetId && $(openSheetId).getBoundingClientRect();
  if (!sheet) return map.getCenter();
  if (sheet.width < box.width * .7) return map.unproject([(sheet.right + box.width) / 2, box.height / 2]);
  return map.unproject([box.width / 2, Math.max(60, (topBarBottom() + sheet.top) / 2)]);
}

// --- Settings ----------------------------------------------------------------------
const options = (id, values, format) => { $(id).innerHTML = values.map(v => `<option value="${v}">${format(v)}</option>`).join(''); };
options('draft', [0.2, 0.3, 0.5, 0.8, 1, 1.2, 1.5, 1.8, 2, 2.2, 2.5, 2.8, 3, 3.5, 4], v => `${v} m`);
options('margin', [0.3, 0.5, 1, 1.5, 2, 3, 5], v => `${v} m`);
options('eye', [1, 1.5, 2, 2.5, 3, 4, 5, 8, 12, 20], v => `${v} m`);
options('speed', [2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25], v => `${v} kn`);
for (const id of ['draft', 'margin', 'eye', 'speed']) $(id).onchange = () => { settings[id] = Number($(id).value); updateSettings(); };
$('courses').onchange = () => { settings.courses = $('courses').value; updateSettings(); updateHud(); route.draw(); route.render(); renderNav(); };
for (const id of ['depthShading', 'contours', 'seabed', 'seamarks', 'night', 'radar', 'skyline', 'weather', 'center']) $(id).onchange = () => { settings[id] = $(id).checked; updateSettings(); };
$('toggle-night').onclick = () => { settings.night = !settings.night; updateSettings(); };
$('anchor-radius').onchange = () => { settings.anchorRadius = Number($('anchor-radius').value); updateSettings(); anchor.redraw(); };
let shownNight = null;
function updateSettings() {
  remember('settings', settings);
  const P = palette(settings), root = document.documentElement;
  root.dataset.theme = P.ui; root.classList.toggle('night', !!settings.night);
  document.querySelector('meta[name="theme-color"]').content = settings.night ? '#14110d' : '#123a5c';
  for (const id of ['draft', 'margin', 'eye', 'speed']) $(id).value = String(settings[id]);
  $('courses').value = settings.courses;
  const here = lastFix || (map && [map.getCenter().lat, map.getCenter().lng]);
  $('courses-hint').textContent = `${settings.courses === 'magnetic' ? 'Courses and bearings are magnetic (°M), for steering by the compass: true minus the variation.' : 'Courses and bearings are true (°T), as on the chart; set Magnetic to steer by the compass.'}${here ? ` Magnetic variation here: ${formatVariation(variation(here))} (${new Date().getFullYear()}, World Magnetic Model).` : ''} Deviation of your own compass is not included.`;
  for (const id of ['depthShading', 'contours', 'seabed', 'seamarks', 'night', 'radar', 'skyline', 'weather', 'center']) $(id).checked = !!settings[id];
  showCenter();
  radar?.setEnabled(!!settings.radar);
  const credit = $('map-credit');
  if (credit) credit.textContent = `© OpenStreetMap · EMODnet${settings.radar ? ' · Radar DPC, OPERA' : ''}`;
  $('anchor-radius').value = String(settings.anchorRadius);
  $('toggle-night').setAttribute('aria-pressed', String(!!settings.night));
  const s = safety(), level = levelDepth(safetyLevel(s));
  $('safety-hint').textContent = `Safety depth ${s.toFixed(1)} m (draft + margin): shallower water is tinted darker on the chart, routes are checked against it, and the bold contour is the ${level} m line. Depths are relative to chart datum where EMODnet knows it (usually low water), so most of the time there is a little more water.`;
  $('route-speed-label').textContent = `${settings.speed} kn`;
  renderLegend();
  if (!map?.isStyleLoaded?.() && !map?.getLayer?.('land')) return;
  if (shownNight !== settings.night) { shownNight = settings.night; map.setStyle(currentStyle(), { diff: true }); afterStyle(); return; }
  const S = styleSettings();
  if (map.getLayer('depth')) { map.setPaintProperty('depth', 'color-relief-color', depthColors(S)); map.setPaintProperty('depth', 'color-relief-opacity', settings.depthShading ? 1 : 0); }
  if (map.getLayer('seabed')) map.setLayoutProperty('seabed', 'visibility', settings.seabed ? 'visible' : 'none');
  for (const id of ['contours', 'contour-labels']) if (map.getLayer(id)) { map.setLayoutProperty(id, 'visibility', settings.contours ? 'visible' : 'none'); map.setFilter(id, contourFilter(S)); }
  if (map.getLayer('contours')) {
    const isSafety = ['==', ['-', 0, ['get', 'ele']], safetyLevel(s)];
    map.setPaintProperty('contours', 'line-color', ['case', isSafety, P.safety, P.contour]);
    map.setPaintProperty('contours', 'line-width', contourWidth(isSafety));
    map.setPaintProperty('contour-labels', 'text-color', ['case', isSafety, P.safety, P.contourText]);
  }
  for (const id of ['harbour-basins', 'harbour-basin-edges']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', settings.depthShading || settings.contours ? 'visible' : 'none');
  for (const id of ['seamark-area-fill', 'seamark-area-boundaries', 'seamark-area-labels', 'seamark-sectors', 'seamark-flares', 'seamark-icons', 'seamark-labels', 'seamark-names']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', settings.seamarks ? 'visible' : 'none');
  route.check();
}
function renderLegend() {
  const P = palette(settings), s = safety(), d3 = Math.max(3 * s, 20), f = v => `${+v.toFixed(1)} m`;
  const rows = [[P.shoal2, `0–${f(s / 2)}, including beaches EMODnet maps at about sea level`], [P.shoal1, `${f(s / 2)}–${f(s)}: under your safety depth`], [P.mid, `${f(s)}–${f(2 * s)}`], [P.mid2, `${f(2 * s)}–${f(d3)}`], [P.deep, `deeper than ${f(d3)}`], [P.unknown, 'harbour basins and marinas: depth unknown, see the harbour plan']];
  $('depth-legend').replaceChildren(...rows.map(([color, text]) => { const li = node('li'), sw = node('span', undefined, 'swatch'); sw.style.background = color; li.append(sw, text); return li; }));
}

// --- Map ---------------------------------------------------------------------------
let demSource = null, contourSpec = null;
function configureContours() {
  const actor = new ContourActor(mlcontour.workerUrl);
  demSource = new mlcontour.DemSource({ url: autoUrl('depthc'), encoding: 'terrarium', maxzoom: 10, worker: true, actor, cacheSize: contourCacheSize(), timeoutMs: 30000 });
  demSource.manager.loaded.catch(() => {});
  const contourId = demSource.contourProtocolId;
  demSource.setupMaplibre({ addProtocol(id, handler) {
    maplibregl.addProtocol(id, id === contourId ? async (request, controller) => { await whenMapSettles(map, controller.signal); return handler(request, controller); } : handler);
  } });
  const every = Object.fromEntries([7, 8, 9, 10, 11, 12, 13, 14].map(z => [z, [1]]));
  contourSpec = { type: 'vector', tiles: [demSource.contourProtocolUrl({ overzoom: 0, thresholds: every, contourLayer: 'contours', elevationKey: 'ele', levelKey: 'level' })], minzoom: 7, maxzoom: 14 };
}
// EMODnet covers Europe's seas.
const DEPTH_BOUNDS = [-36, 15, 43, 85];
function currentStyle() {
  if (!shellReady) {
    // Without the service worker: no land layer and no depths, so the water
    // polygons are drawn over land-coloured ground instead.
    const style = mapStyle({ vector: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }, settings: styleSettings(), baseAttribution: `${MAP_CREDIT} · <a href="https://openfreemap.org/">OpenFreeMap</a>` });
    const P = palette(settings);
    style.layers[0].paint['background-color'] = P.land;
    style.layers.splice(style.layers.findIndex(l => l.id === 'land'), 1, { id: 'sea', type: 'fill', source: 'basemap', 'source-layer': 'water', paint: { 'fill-color': P.mid2 } });
    return style;
  }
  return mapStyle({
    vector: { type: 'vector', tiles: [autoUrl('base')], minzoom: 0, maxzoom: 14 },
    depth: { type: 'raster-dem', tiles: [autoUrl('depth')], encoding: 'terrarium', tileSize: 512, minzoom: 7, maxzoom: 10, bounds: DEPTH_BOUNDS, attribution: DEPTH_CREDIT },
    contour: contourSpec ? { ...contourSpec, bounds: DEPTH_BOUNDS } : null,
    settings: styleSettings(),
    baseAttribution: `${MAP_CREDIT} · <a href="https://openfreemap.org/">OpenFreeMap</a>`,
  });
}
// Our own sources and layers on top of the chart (again after a style change).
function afterStyle() {
  const add = (id, source) => { if (!map.getSource(id)) map.addSource(id, source); };
  const P = palette(settings);
  const whenStyle = run => { if (map.isStyleLoaded()) run(); else map.once('styledata', () => whenStyle(run)); };
  whenStyle(() => {
    add('frame', { type: 'geojson', data: EMPTY });
    add('areas', { type: 'geojson', data: EMPTY });
    add('route', { type: 'geojson', data: EMPTY });
    add('anchor', { type: 'geojson', data: EMPTY });
    add('boat', { type: 'geojson', data: EMPTY });
    const layer = spec => { if (!map.getLayer(spec.id)) map.addLayer(spec); };
    layer({ id: 'areas-line', type: 'line', source: 'areas', paint: { 'line-color': P.safety, 'line-width': 1.2, 'line-dasharray': [2, 2], 'line-opacity': .6 } });
    layer({ id: 'frame-fill', type: 'fill', source: 'frame', paint: { 'fill-color': '#1f6fb5', 'fill-opacity': .08 } });
    layer({ id: 'frame-line', type: 'line', source: 'frame', paint: { 'line-color': '#1f6fb5', 'line-width': 2 } });
    layer({ id: 'anchor-circle', type: 'line', source: 'anchor', filter: ['==', ['get', 'kind'], 'circle'], paint: { 'line-color': ['case', ['get', 'alarm'], '#e0262f', '#b0247e'], 'line-width': 2, 'line-dasharray': [3, 2] } });
    layer({ id: 'route-line', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'leg'], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#c2185b', 'line-width': 2.6 } });
    layer({ id: 'route-goto', type: 'line', source: 'route', filter: ['==', ['get', 'kind'], 'goto'], paint: { 'line-color': '#c2185b', 'line-width': 2, 'line-dasharray': [2, 2] } });
    layer({ id: 'route-shoals', type: 'circle', source: 'route', filter: ['==', ['get', 'kind'], 'shoal'], paint: { 'circle-radius': 7, 'circle-color': 'rgba(224,38,47,.25)', 'circle-stroke-color': '#e0262f', 'circle-stroke-width': 2 } });
    layer({ id: 'route-labels', type: 'symbol', source: 'route', filter: ['==', ['get', 'kind'], 'leg'], layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'label'], 'text-font': ['Medium'], 'text-size': 11.5, 'text-offset': [0, -.9], 'text-allow-overlap': false }, paint: { 'text-color': '#c2185b', 'text-halo-color': P.markHalo, 'text-halo-width': 1.6 } });
    layer({ id: 'boat-vector', type: 'line', source: 'boat', filter: ['==', ['get', 'kind'], 'vector'], paint: { 'line-color': '#1f6fb5', 'line-width': 2 } });
    layer({ id: 'boat-mob', type: 'symbol', source: 'boat', filter: ['==', ['get', 'kind'], 'mob'], layout: { 'icon-image': 'rescue', 'icon-size': 1.4, 'icon-allow-overlap': true, 'text-field': 'MOB', 'text-font': ['Bold'], 'text-size': 12, 'text-offset': [0, 1.6], 'text-allow-overlap': true }, paint: { 'text-color': '#e0262f', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
    layer({ id: 'boat-anchor', type: 'symbol', source: 'anchor', filter: ['==', ['get', 'kind'], 'anchor'], layout: { 'icon-image': 'anchor', 'icon-allow-overlap': true } });
    layer({ id: 'boat-dot', type: 'circle', source: 'boat', filter: ['all', ['==', ['get', 'kind'], 'boat'], ['!', ['get', 'moving']]], paint: { 'circle-radius': 7, 'circle-color': '#1f6fb5', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5, 'circle-opacity': ['case', ['get', 'stale'], .4, 1] } });
    layer({ id: 'boat-arrow', type: 'symbol', source: 'boat', filter: ['all', ['==', ['get', 'kind'], 'boat'], ['get', 'moving']], layout: { 'icon-image': 'boat', 'icon-rotate': ['get', 'cog'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    showAreas(); route.draw(); anchor.redraw(); drawBoat(); refreshSeamarks(true);
  });
}

// --- Seamarks ----------------------------------------------------------------------
const cells = new Map();
let tagsById = new Map(), shownCells = '', seamarkData = EMPTY;
function loadCell(x, y) {
  const key = cellKey(x, y);
  let found = cells.get(key);
  if (!found) {
    const url = shellReady ? new URL(`seamarks/${key}.json`, location.href).href : `${SEAMARK_BASE}${key}.json`;
    found = fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(j => j.features || []).catch(() => { cells.delete(key); return []; });
    cells.set(key, found);
    if (cells.size > 40) cells.delete(cells.keys().next().value);
  }
  return found;
}
let seamarkRun = 0;
async function refreshSeamarks(force = false) {
  if (!map?.getSource('seamarks')) return;
  if (map.getZoom() < 6.5) { if (shownCells) { shownCells = ''; seamarkData = EMPTY; map.getSource('seamarks').setData(EMPTY); } return; }
  const b = map.getBounds(), padX = (b.getEast() - b.getWest()) * .25, padY = (b.getNorth() - b.getSouth()) * .25;
  const wanted = cellsFor([b.getWest() - padX, Math.max(-85, b.getSouth() - padY), b.getEast() + padX, Math.min(85, b.getNorth() + padY)]).slice(0, 16);
  const id = wanted.map(([x, y]) => cellKey(x, y)).join(',');
  if (id === shownCells && !force) return;
  const mine = ++seamarkRun;
  const lists = await Promise.all(wanted.map(([x, y]) => loadCell(x, y)));
  if (mine !== seamarkRun || !map.getSource('seamarks')) return;
  shownCells = id;
  const all = [...new Map(lists.flat().map(f => [f[0], f])).values()];
  tagsById = new Map(all.map(f => [f[0], f[3]]));
  seamarkData = toGeoJSON(all);
  map.getSource('seamarks').setData(seamarkData);
  // Harbour basins arrive with the cells: check the route against them.
  if (route.points.length > 1) route.check();
}

// --- Taps: seamarks and points ---------------------------------------------------------
const weather = marinePanel($('point-weather'));
let lightFrame = 0;
function stopLight() { cancelAnimationFrame(lightFrame); lightFrame = 0; $('light-show').hidden = true; }
function startLight(light) {
  stopLight();
  const pattern = rhythm(light), lamp = $('light-show').querySelector('.lamp'), colour = String(light.colour || 'white').split(';')[0];
  lamp.style.setProperty('--lamp', colour === 'white' ? '#fff6c8' : flareColour(colour));
  const total = pattern.reduce((a, b) => a + b, 0), flashes = pattern.filter((v, i) => i % 2 === 0 && v > 0).length;
  $('light-text').textContent = pattern[1] === 0 ? 'Fixed light' : `${flashes > 1 ? `${flashes} flashes` : pattern[0] > pattern[1] ? 'Light, then dark' : 'One flash'} every ${+total.toFixed(1)} s, as seen at sea`;
  $('light-show').hidden = false;
  const t0 = performance.now();
  const tick = now => { lamp.classList.toggle('on', lightOn(pattern, (now - t0) / 1000)); lightFrame = requestAnimationFrame(tick); };
  lightFrame = requestAnimationFrame(tick);
}
function placePin(lat, lon) {
  pin?.remove();
  const el = node('div', undefined, 'pin');
  el.innerHTML = '<svg viewBox="0 0 30 40" aria-hidden="true"><path class="body" d="M15 1.2C7.4 1.2 1.2 7.2 1.2 14.7c0 9.6 11.3 20.8 12.8 22.2a1.4 1.4 0 0 0 2 0c1.5-1.4 12.8-12.6 12.8-22.2C28.8 7.2 22.6 1.2 15 1.2Z"/><circle class="eye" cx="15" cy="14.6" r="5"/></svg>';
  pin = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 1] }).setLngLat([lon, lat]).addTo(map);
}
// Depth at a point, with what makes it unknown: land, or a harbour basin.
const formatDepth = d => `${d < 10 ? d.toFixed(1) : Math.round(d)} m`;
function depthHere(lat, lon) {
  // The chart's land is the vector map's: EMODnet's shore cells under it read as sea level.
  const onLand = !!map.getLayer('land') && map.queryRenderedFeatures(map.project([lon, lat]), { layers: ['land'] }).length > 0;
  // In a harbour basin the depth model only interpolates: say so instead.
  const basin = !onLand && !!basinAt(seamarkData, [lat, lon]);
  return (onLand || basin ? Promise.resolve(null) : depthAt([lat, lon], depthUrl())).then(d => ({ d, onLand, basin }));
}

// --- Chart centre: cross, depth and position -----------------------------------
let centerFrame = 0, centerQuery = 0;
function centerPoint() {
  const box = map.getContainer().getBoundingClientRect(), p = map.unproject([box.width / 2, box.height / 2]);
  return [p.lat, ((p.lng + 540) % 360) - 180];
}
function showCenter() {
  const on = !!(map && settings.center);
  $('crosshair').hidden = $('center-readout').hidden = !on;
  document.querySelector('.top .bar').classList.toggle('centred', on);
  if (!on || centerFrame) return;
  centerFrame = requestAnimationFrame(() => {
    centerFrame = 0;
    const [lat, lon] = centerPoint(), query = ++centerQuery, height = $('center-height');
    $('center-place').textContent = formatPosition([lat, lon]);
    depthHere(lat, lon).then(({ d, onLand, basin }) => {
      if (query !== centerQuery) return;
      height.textContent = onLand ? 'Land' : basin ? 'Basin' : d === null ? '– m' : formatDepth(d);
      height.classList.toggle('warn', d !== null && d < safety());
    });
  });
}
$('center-readout').onclick = () => { if (!map) return; const [lat, lon] = centerPoint(); showPoint({ lat, lon }); };

function showPoint({ lat, lon, title = '', kind = '', rows = [], tags = null }) {
  pointPlace = [lat, lon, title];
  openSheet('point-sheet');
  if (!tags) placePin(lat, lon); else { pin?.remove(); pin = null; }
  $('point-title').textContent = title || 'Point on the chart';
  $('point-kind').textContent = kind; $('point-kind').hidden = !kind || kind === title;
  const list = $('point-rows'); list.replaceChildren();
  const add = (name, value) => { const dd = node('dd', value); list.append(node('dt', name), dd); return dd; };
  for (const [name, value] of rows) add(name, value);
  const depth = add('Depth', '…');
  depthHere(lat, lon).then(({ d, onLand, basin }) => { if (pointPlace?.[0] !== lat) return; depth.textContent = onLand ? 'Land' : basin ? 'Unknown in harbour basins: see the harbour plan or ask the harbour office' : d === null ? (shellReady ? 'Land, or no depth data here' : 'Unavailable') : `≈ ${formatDepth(d)}${d < safety() ? ' · under your safety depth' : ''}`; depth.classList.toggle('warn', d !== null && d < safety()); });
  add('Position', formatPosition([lat, lon]));
  add('Magnetic variation', formatVariation(variation([lat, lon])));
  if (lastFix) add('From you', `${course(bearing(lastFix, [lat, lon]), lastFix)} · ${formatNm(distance(lastFix, [lat, lon]))}`);
  $('point-note').textContent = tags ? 'Mapped by OpenStreetMap volunteers: check against official charts and the List of Lights.' : '';
  weather.show(lat, lon);
  $('point-panorama').disabled = !navigator.onLine;
  $('point-panorama').title = navigator.onLine ? '' : 'Panoramas need a connection';
  requestAnimationFrame(() => {
    const sheet = $('point-sheet').getBoundingClientRect(), at = map.project([lon, lat]);
    if (sheet.width > innerWidth * .7 && at.y > sheet.top - 50) map.panBy([0, at.y - sheet.top / 2], { duration: 300 });
  });
}
function showSeamark(feature) {
  const tags = tagsById.get(feature.properties.id) || {}, [lon, lat] = feature.geometry.coordinates;
  const d = details(tags, { eyeHeight: settings.eye });
  showPoint({ lat, lon, title: d.name || d.kind, kind: d.name ? d.kind : '', rows: d.rows, tags });
  if (d.lights.length) startLight(d.lights.find(l => (l.range || 0) === d.range) || d.lights[0]);
}
// Tapping a mark's name or light label opens the mark too.
const PICK = ['seamark-icons', 'seamark-flares', 'seamark-labels', 'seamark-names'];
function inspect(event) {
  const r = 14, box = [[event.point.x - r, event.point.y - r], [event.point.x + r, event.point.y + r]];
  const features = map.queryRenderedFeatures(box, { layers: PICK.filter(id => map.getLayer(id)) });
  if (features.length) {
    // The nearest of the most important marks under the finger.
    const away = f => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - event.point.x, q.y - event.point.y); };
    features.sort((a, b) => a.properties.rank - b.properties.rank || away(a) - away(b));
    showSeamark(features[0]); return;
  }
  const areas = map.queryRenderedFeatures(event.point, { layers: ['seamark-area-fill', 'seamark-area-boundaries'].filter(id => map.getLayer(id)) });
  if (areas.length) {
    const f = areas[0], d = details(tagsById.get(f.properties.id) || {});
    showPoint({ lat: event.lngLat.lat, lon: event.lngLat.lng, title: d.name || d.kind, kind: d.name ? d.kind : '', rows: d.rows });
    return;
  }
  const names = map.queryRenderedFeatures(box, { layers: ['place-names', 'water-names'].filter(id => map.getLayer(id)) });
  const p = names[0]?.properties;
  showPoint({ lat: event.lngLat.lat, lon: event.lngLat.lng, title: p ? p['name:latin'] || p.name : '', kind: p ? (p.class === 'sea' || p.class === 'ocean' ? 'Sea' : p.class ? p.class.charAt(0).toUpperCase() + p.class.slice(1) : '') : '' });
}
$('point-copy').onclick = async () => {
  if (!pointPlace) return;
  const text = formatCoordinates(pointPlace);
  try { await navigator.clipboard.writeText(text); notice('Coordinates copied.'); } catch { notice(text); }
};
$('point-goto').onclick = () => { if (!pointPlace) return; route.goTo(pointPlace); closeSheet(); };
$('point-waypoint').onclick = () => { if (!pointPlace) return; route.add([pointPlace[0], pointPlace[1]]); notice(`Waypoint ${route.points.length} added.`, { label: 'Route', run: () => openSheet('route-sheet') }); };
$('point-panorama').onclick = () => { if (pointPlace) openPanorama(pointPlace.slice(0, 2), pointPlace[2] || 'From this point'); };

// --- Search ------------------------------------------------------------------------
const NAME_GROUPS = ['peaks', 'settlements', 'water'];
const search = createSearch({ loadCatalogue: async center => {
  try { return { features: (await fetchTerrainNames(center, { groups: NAME_GROUPS })).features }; }
  catch (error) { if (navigator.onLine) throw error; return { features: [], note: 'Offline: harbours, lights and names on the loaded chart are searched' }; }
}, searchWorld, scope: remembered('searchScope', 'near'), onScope: scope => remember('searchScope', scope) });
function seamarkNames() {
  const out = [];
  for (const f of seamarkData.features) {
    const p = f.properties; if (!p.name || p.area) continue;
    const [lon, lat] = f.geometry.coordinates;
    out.push({ key: `sm:${p.id}`, name: p.name, lat, lon, kindLabel: p.kind, group: 'water', source: 'map', seamark: p.id });
  }
  return out;
}
function mapNames() {
  if (!map?.getSource('basemap')) return [];
  return ['place', 'water_name'].flatMap(sourceLayer => map.querySourceFeatures('basemap', { sourceLayer }).map(f => tileFeature(Object.assign(f, { sourceLayer })))).filter(Boolean);
}
$('open-search').onclick = () => {
  if (!map) return;
  const c = visibleCenter();
  search.open({ center: [c.lat, c.lng], extra: [...seamarkNames(), ...mapNames()], world: true, note: 'Harbours, lights and marks on the chart; towns, islands and summits within 150 km.', onPick: f => {
    if (f.bounds) map.fitBounds(f.bounds, { padding: 40, maxZoom: 13, duration: 0 });
    else map.jumpTo({ center: [f.lon, f.lat], zoom: Math.max(map.getZoom(), 13) });
    const mark = f.seamark && seamarkData.features.find(g => g.properties.id === f.seamark);
    if (mark) showSeamark(mark); else showPoint({ lat: f.lat, lon: f.lon, title: f.name, kind: f.kind });
  } });
};

// --- Panorama (Terra's) ----------------------------------------------------------------
const ONLINE_AREA = Object.freeze({ id: 'online', name: 'Online terrain', online: true, terrain: Object.freeze({ id: 'online', bounds: [-180, -85, 180, 85] }) });
const viewer = mountainViewer({
  resolveArea: () => navigator.onLine ? ONLINE_AREA : null,
  search,
  labels: () => settings.labels,
  skyline: () => settings.skyline,
  weather: () => settings.weather,
  onWeather: on => { settings.weather = on; updateSettings(); },
  onPosition: place => { if (map && !viewer.isOpen()) map.jumpTo({ center: [place[1], place[0]] }); },
  onShowOnMap: feature => { viewer.close(); map.jumpTo({ center: [feature.lon, feature.lat], zoom: Math.max(map.getZoom(), 12) }); showPoint({ lat: feature.lat, lon: feature.lon, title: feature.name, kind: feature.kind }); },
  onVisibility: visible => { document.documentElement.classList.toggle('pano-open', visible); if (map) { map.getContainer().style.visibility = visible ? 'hidden' : ''; if (visible) map.stop(); } },
});
async function openPanorama([lat, lon], title) {
  if (!navigator.onLine) { notice('Panoramas need a connection.'); return; }
  // At sea the eye is your eye height above the water; on land, above the ground.
  const d = await depthAt([lat, lon], depthUrl());
  const place = d !== null ? [lat, lon, Math.max(0, settings.eye - EYE_HEIGHT)] : [lat, lon];
  closeSheet();
  viewer.open(place, { title });
}
$('open-mountains').onclick = () => {
  const fresh = lastFix && Date.now() - lastFix.time < 5 * 60000;
  if (fresh) openPanorama(lastFix, 'From your position');
  else { const c = map.getCenter(); openPanorama([c.lat, c.lng], 'From the chart centre'); }
};
document.addEventListener('keydown', event => {
  if (event.key === '/' && !search.isOpen() && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) { event.preventDefault(); (viewer.isOpen() ? $('pano-search') : $('open-search')).click(); }
});

// --- Position, speed and course ----------------------------------------------------------
let lastFix = null, watchId = null, following = false, track = motion(), sog = null, cog = null, staleTimer = null;
function drawBoat() {
  const source = map?.getSource('boat'); if (!source) return;
  const features = [];
  if (lastFix && watchId !== null) {
    const moving = sog !== null && sog > 0.5 && cog !== null;
    features.push({ type: 'Feature', properties: { kind: 'boat', moving, cog: cog ?? 0, stale: Date.now() - lastFix.time > 30000 }, geometry: { type: 'Point', coordinates: [lastFix[1], lastFix[0]] } });
    // Where the boat will be in six minutes on this course and speed.
    if (moving) features.push({ type: 'Feature', properties: { kind: 'vector' }, geometry: { type: 'LineString', coordinates: [[lastFix[1], lastFix[0]], destination(lastFix, cog, sog * 360).reverse()] } });
  }
  if (mob) features.push({ type: 'Feature', properties: { kind: 'mob' }, geometry: { type: 'Point', coordinates: [mob[1], mob[0]] } });
  source.setData({ type: 'FeatureCollection', features });
}
function updateHud() {
  const on = watchId !== null;
  $('nav-hud').hidden = !on;
  document.body.classList.toggle('hud', on);
  if (!on) return;
  $('hud-sog').textContent = formatKn(sog);
  $('hud-cog').textContent = cog === null || sog === null || sog < 0.3 ? '–' : course(cog, lastFix);
  $('hud-pos').textContent = lastFix ? formatPosition(lastFix) : 'Waiting for GPS…';
  route.hud();
}
function locateState() {
  $('locate').classList.toggle('following', watchId !== null && following);
  $('locate').classList.toggle('tracking', watchId !== null && !following);
  $('locate').setAttribute('aria-label', watchId === null ? 'Show my position' : following ? 'Stop following my position' : 'Follow my position');
}
function startGps() {
  if (watchId !== null || !navigator.geolocation) return;
  watchId = navigator.geolocation.watchPosition(position => {
    const m = track.add(position);
    lastFix = Object.assign([position.coords.latitude, position.coords.longitude], { time: Date.now(), accuracy: position.coords.accuracy });
    sog = m.sog; if (m.cog !== null && m.cog !== undefined) cog = m.cog;
    if (following) map.easeTo({ center: [lastFix[1], lastFix[0]], duration: 600 });
    drawBoat(); updateHud(); anchor.check(); mobUpdate();
    clearTimeout(staleTimer); staleTimer = setTimeout(() => { drawBoat(); updateHud(); }, 31000);
  }, error => {
    notice(error.code === 1 ? 'Location permission was denied.' : 'Your position is unavailable right now.');
    if (error.code === 1) stopGps();
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
  updateHud(); locateState();
}
function stopGps() {
  if (anchor.active() || mob) { notice('The anchor alarm or man overboard needs your position.'); return; }
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null; following = false; track.clear(); sog = cog = null;
  drawBoat(); updateHud(); locateState();
}
$('locate').onclick = () => {
  if (watchId === null) { startGps(); following = true; if (lastFix) map.easeTo({ center: [lastFix[1], lastFix[0]], zoom: Math.max(map.getZoom(), 13) }); }
  else if (following) stopGps();
  else { following = true; if (lastFix) map.easeTo({ center: [lastFix[1], lastFix[0]] }); }
  locateState();
};
const waitForFix = () => new Promise((resolve, reject) => {
  if (lastFix && Date.now() - lastFix.time < 30000) { resolve(lastFix); return; }
  startGps();
  const started = Date.now(), poll = setInterval(() => {
    if (lastFix && lastFix.time >= started - 30000) { clearInterval(poll); resolve(lastFix); }
    else if (Date.now() - started > 30000) { clearInterval(poll); reject(new Error('No GPS position yet. Try again in the open.')); }
  }, 300);
});

// --- Anchor alarm and man overboard ---------------------------------------------------------
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* the screen may still sleep */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && (anchor.active() || mob)) keepAwake(true); });
let audio = null, beeping = 0;
function alarmSound(on) {
  clearInterval(beeping); beeping = 0;
  if (!on) return;
  try {
    audio ||= new AudioContext();
    const beep = () => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; o.type = 'square'; g.gain.value = .25; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + .35); navigator.vibrate?.([300, 150, 300]); };
    beep(); beeping = setInterval(beep, 900);
  } catch { navigator.vibrate?.([500, 200, 500]); }
}
const circle = ([lat, lon], radius) => ({ type: 'Polygon', coordinates: [Array.from({ length: 65 }, (_, i) => destination([lat, lon], i * 360 / 64, radius).reverse())] });
const anchor = (() => {
  let spot = remembered('anchor', null), alarm = false;
  const save = () => remember('anchor', spot);
  const chip = () => {
    const show = !!spot || !!mob;
    $('alarm-chip').hidden = !show;
    $('alarm-chip').classList.toggle('alarm', alarm || !!mob);
    if (mob) $('alarm-chip-text').textContent = lastFix ? `MOB ${course(bearing(lastFix, mob), lastFix)} · ${formatNm(distance(lastFix, mob))}` : 'Man overboard';
    else if (spot) $('alarm-chip-text').textContent = alarm ? `Anchor dragging: ${Math.round(distance(lastFix, spot))} m` : `At anchor${lastFix ? ` · ${Math.round(distance(lastFix, spot))} m` : ''}`;
  };
  return {
    active: () => !!spot,
    async set() {
      try {
        const fix = await waitForFix();
        spot = [fix[0], fix[1]]; alarm = false; save(); keepAwake(true); this.redraw(); chip(); renderNav();
        notice(`Anchor alarm on: ${settings.anchorRadius} m around this position.`);
      } catch (error) { notice(error.message); }
    },
    lift() { spot = null; alarm = false; alarmSound(false); save(); if (!mob) keepAwake(false); this.redraw(); chip(); renderNav(); },
    check() {
      chip();
      if (!spot || !lastFix) return;
      const d = distance(lastFix, spot), out = d > settings.anchorRadius && (lastFix.accuracy || 0) < settings.anchorRadius;
      if (out !== alarm) { alarm = out; alarmSound(out); this.redraw(); chip(); renderNav(); if (out) notice(`Anchor alarm: ${Math.round(d)} m from the anchor.`); }
    },
    redraw() {
      const source = map?.getSource('anchor'); if (!source) return;
      source.setData(spot ? { type: 'FeatureCollection', features: [
        { type: 'Feature', properties: { kind: 'circle', alarm }, geometry: circle(spot, settings.anchorRadius) },
        { type: 'Feature', properties: { kind: 'anchor' }, geometry: { type: 'Point', coordinates: [spot[1], spot[0]] } }] } : EMPTY);
    },
    chip,
    resume() { if (spot) { startGps(); keepAwake(true); chip(); } },
    alarming: () => alarm,
  };
})();
let mob = remembered('mob', null);
function mobUpdate() { anchor.chip(); if (openSheetId === 'nav-sheet') renderNav(); }
$('mob').onclick = async () => {
  if (mob) { mob = null; remember('mob', null); if (!anchor.active()) keepAwake(false); drawBoat(); renderNav(); anchor.chip(); return; }
  // The last fix at once (seconds matter), refined by a fresh one if it is old.
  const fix = lastFix && Date.now() - lastFix.time < 15000 ? lastFix : await waitForFix().catch(() => lastFix);
  if (!fix) { notice('No position yet: GPS is starting.'); return; }
  mob = [fix[0], fix[1]]; remember('mob', mob); keepAwake(true); navigator.vibrate?.(400);
  drawBoat(); anchor.chip(); renderNav();
  map.easeTo({ center: [mob[1], mob[0]], zoom: Math.max(map.getZoom(), 15) });
  notice('Man overboard position kept. Steer back along the bearing shown.');
};
$('anchor-set').onclick = () => anchor.active() ? anchor.lift() : anchor.set();
$('alarm-chip').onclick = () => { if (anchor.alarming()) alarmSound(false); openSheet('nav-sheet'); };
function renderNav() {
  $('mob').querySelector('svg').nextSibling.textContent = mob ? 'Clear MOB' : 'Man overboard';
  $('anchor-set').querySelector('span').textContent = anchor.active() ? 'Lift anchor (alarm off)' : 'Drop anchor here';
  const lines = [];
  if (mob && lastFix) lines.push(`Man overboard: ${course(bearing(lastFix, mob), lastFix)}, ${formatNm(distance(lastFix, mob))}.`);
  else if (mob) lines.push('Man overboard position kept.');
  if (anchor.active()) lines.push(anchor.alarming() ? 'ANCHOR DRAGGING. Tap the red chip to silence the sound.' : `Watching the anchor (${settings.anchorRadius} m).`);
  $('nav-status').textContent = lines.join(' ');
}

// --- Route --------------------------------------------------------------------------------
const route = (() => {
  let points = remembered('route', []), markers = [], checked = null, checking = null, target = null;
  const save = () => remember('route', points);
  const leg = (a, b) => ({ course: bearing(a, b), distance: distance(a, b) });
  function draw() {
    const source = map?.getSource('route'); if (!source) return;
    const features = [];
    for (let i = 1; i < points.length; i++) {
      const { course: c, distance: d } = leg(points[i - 1], points[i]);
      features.push({ type: 'Feature', properties: { kind: 'leg', label: `${course(c, points[i - 1])} ${formatNm(d)}` }, geometry: { type: 'LineString', coordinates: [[points[i - 1][1], points[i - 1][0]], [points[i][1], points[i][0]]] } });
    }
    for (const r of checked || []) if (r.shallow !== null && r.shallow < safety() && r.at) features.push({ type: 'Feature', properties: { kind: 'shoal' }, geometry: { type: 'Point', coordinates: [r.at[1], r.at[0]] } });
    if (target && lastFix) features.push({ type: 'Feature', properties: { kind: 'goto' }, geometry: { type: 'LineString', coordinates: [[lastFix[1], lastFix[0]], [target[1], target[0]]] } });
    source.setData({ type: 'FeatureCollection', features });
    // Waypoint markers: drag to move, tap twice to remove.
    markers.forEach(m => m.remove());
    markers = points.map((p, i) => {
      const el = node('button', String(i + 1), 'waypoint'); el.type = 'button'; el.setAttribute('aria-label', `Waypoint ${i + 1}`);
      let armed = 0;
      el.addEventListener('click', event => {
        event.stopPropagation();
        if (Date.now() - armed < 2500) { points.splice(i, 1); changed(); return; }
        armed = Date.now(); el.classList.add('armed'); notice(`Tap waypoint ${i + 1} again to remove it.`);
        setTimeout(() => el.classList.remove('armed'), 2500);
      });
      const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([p[1], p[0]]).addTo(map);
      marker.on('dragend', () => { const ll = marker.getLngLat(); points[i] = [ll.lat, ll.lng]; changed(); });
      return marker;
    });
  }
  function render() {
    const all = legs(points), total = all.reduce((s, l) => s + l.distance, 0);
    $('route-distance').textContent = points.length > 1 ? formatNm(total) : '–';
    $('route-legs').textContent = all.length || '–';
    $('route-time').textContent = points.length > 1 ? formatDuration(total / NM / settings.speed) : '–';
    const results = checked && checked.length === all.length ? checked : null;
    const shallow = results ? Math.min(...results.map(r => r.shallow ?? Infinity)) : null;
    $('route-shoal').textContent = !points.length || points.length < 2 ? '–' : !depthUrl() ? 'n/a' : !results ? '…' : Number.isFinite(shallow) ? `${shallow < 10 ? shallow.toFixed(1) : Math.round(shallow)} m` : 'no data';
    $('route-shoal').classList.toggle('warn', results && shallow < safety());
    const bad = results ? results.map((r, i) => [r, i]).filter(([r]) => (r.shallow !== null && r.shallow < safety()) || r.land > 0.02) : [];
    $('route-warning').hidden = !bad.length;
    $('route-warning').textContent = bad.length ? `Check ${bad.map(([r, i]) => `leg ${i + 1} (${r.land > 0.02 ? 'crosses land' : `${r.shallow.toFixed(1)} m`})`).join(', ')}: under your safety depth of ${safety().toFixed(1)} m${bad.some(([r]) => r.land > 0.02) ? ' or across land' : ''}.` : '';
    let elapsed = 0;
    $('route-leg-list').replaceChildren(...all.map((l, i) => {
      elapsed += l.distance;
      const li = node('li'), r = results?.[i], warn = r && ((r.shallow !== null && r.shallow < safety()) || r.land > 0.02);
      li.classList.toggle('warn', !!warn);
      li.append(node('b', `${i + 1}→${i + 2}`), node('span', course(l.course, l.from)), node('span', formatNm(l.distance)), node('span', formatDuration(elapsed / NM / settings.speed)), node('small', r ? [r.shallow === null ? (r.unknown > 0 ? '' : 'land / no data') : `min ${r.shallow < 10 ? r.shallow.toFixed(1) : Math.round(r.shallow)} m`, r.unknown > 0 ? 'harbour: depth unknown' : ''].filter(Boolean).join(' · ') : ''));
      li.onclick = () => map.fitBounds([[Math.min(l.from[1], l.to[1]), Math.min(l.from[0], l.to[0])], [Math.max(l.from[1], l.to[1]), Math.max(l.from[0], l.to[0])]], { padding: 60, maxZoom: 14 });
      return li;
    }));
    $('route-note').textContent = points.length ? 'Tap the chart to add waypoints. Drag one to move it; tap it twice to remove it. Legs are great circles (the course shown is the initial true course), checked every 100 m against the depth model; harbour basins and marinas have no depths and are not checked.' : 'Tap the chart to add waypoints. Drag one to move it; tap it twice to remove it.';
  }
  async function check() {
    checking?.abort(); checked = null; render(); draw();
    if (points.length < 2 || !depthUrl()) return;
    const controller = checking = new AbortController();
    try { const r = await shoalCheck(points, depthUrl(), { signal: controller.signal, unknown: p => !!basinAt(seamarkData, p) }); if (controller === checking) { checked = r; render(); draw(); } }
    catch { /* superseded */ }
  }
  function changed() { save(); draw(); render(); check(); }
  return {
    get points() { return points; },
    add(p) { if (points.length >= 80) { notice('Up to 80 waypoints.'); return; } points.push(p); changed(); },
    draw, render, check: () => check(),
    fit() { if (points.length < 2) return; const lats = points.map(p => p[0]), lons = points.map(p => p[1]); map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 60, maxZoom: 14 }); },
    undo() { points.pop(); changed(); }, reverse() { points.reverse(); changed(); }, clear() { points = []; changed(); },
    goTo(p) { target = p; startGps(); draw(); updateHud(); notice(`Going to ${p[2] || formatPosition(p)}. Tap the course readout to stop.`); },
    hud() {
      let cell = $('hud-goto');
      if (target && lastFix) {
        if (!cell) { cell = node('div', undefined, 'goto'); cell.id = 'hud-goto'; cell.innerHTML = '<small>To</small><b></b>'; cell.onclick = () => { target = null; cell.remove(); draw(); }; $('nav-hud').append(cell); }
        const d = distance(lastFix, target);
        cell.querySelector('b').textContent = `${course(bearing(lastFix, target), lastFix)} ${formatNm(d)}${sog > 0.5 ? ` · ${formatDuration(d / sog / 3600)}` : ''}`;
        cell.title = 'Tap to stop';
        draw();
      } else cell?.remove();
    },
    gpx() {
      const esc = s => String(s).replace(/[<&>"]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' })[c]);
      const body = points.map((p, i) => `  <rtept lat="${p[0].toFixed(6)}" lon="${p[1].toFixed(6)}"><name>${esc(`WP${i + 1}`)}</name></rtept>`).join('\n');
      return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Aqua" xmlns="http://www.topografix.com/GPX/1/1">\n <rte><name>Aqua route</name>\n${body}\n </rte>\n</gpx>\n`;
    },
  };
})();
$('route-undo').onclick = () => route.undo();
$('route-reverse').onclick = () => route.reverse();
$('route-fit').onclick = () => route.fit();
let clearArmed = 0;
$('route-clear').onclick = () => { if (Date.now() - clearArmed < 2500) { route.clear(); clearArmed = 0; } else { clearArmed = Date.now(); notice('Tap Clear again to remove the route.'); } };
$('route-gpx').onclick = async () => {
  if (route.points.length < 2) { notice('Add at least two waypoints.'); return; }
  const file = new File([route.gpx()], 'aqua-route.gpx', { type: 'application/gpx+xml' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Aqua route' }); return; } catch (error) { if (error.name === 'AbortError') return; } }
  const a = node('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

// --- Offline areas -----------------------------------------------------------------------
let areaController = null;
const formatBytes = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
const boxFeature = b => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] } });
const frameBounds = () => { const c = visibleCenter(); return areaBounds([c.lng, c.lat], Number($('area-radius').value)); };
function updateFrame() {
  if (!map || openSheetId !== 'packs-dialog') return;
  const b = frameBounds(), p = plan(b), e = estimate(p);
  map.getSource('frame')?.setData(boxFeature(b));
  $('area-summary').textContent = `About ${formatBytes(e.bytes)} (${e.files.toLocaleString()} files): chart to zoom ${p.maxZoom}, depths, seamarks.`;
}
function fitFrame() { if (!map) return; const b = frameBounds(), sheet = $('packs-dialog').getBoundingClientRect(), wide = sheet.width < innerWidth * .7; map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: wide ? { left: sheet.right + 20, right: 20, top: 80, bottom: 20 } : { top: topBarBottom() + 20, bottom: innerHeight - sheet.top + 20, left: 20, right: 20 }, duration: 0 }); updateFrame(); }
$('area-radius').onchange = fitFrame;
function showAreas() { map?.getSource('areas')?.setData({ type: 'FeatureCollection', features: listAreas().map(a => boxFeature(a.bounds)) }); coverageStatus(); }
function renderAreas() {
  const list = $('saved-packs'), areas = listAreas();
  list.replaceChildren(...areas.map(a => {
    const card = node('div', undefined, 'pack');
    const info = node('div'); info.append(node('b', a.name), node('small', `${formatBytes(a.bytes)} · ${new Date(a.created).toLocaleDateString()}`));
    const show = node('button', 'Show'); show.type = 'button'; show.onclick = () => { closeSheet(); map.fitBounds([[a.bounds[0], a.bounds[1]], [a.bounds[2], a.bounds[3]]], { padding: 40 }); };
    let armed = 0;
    const remove = node('button', 'Remove', 'danger'); remove.type = 'button';
    remove.onclick = async () => { if (Date.now() - armed > 2500) { armed = Date.now(); remove.textContent = 'Tap again'; setTimeout(() => { remove.textContent = 'Remove'; }, 2500); return; } await removeArea(a.id); renderAreas(); showAreas(); notice(`${a.name} removed.`); };
    const actions = node('div', undefined, 'actions'); actions.append(show, remove);
    card.append(info, actions); return card;
  }));
  if (!areas.length) list.append(node('p', 'No charts saved yet.', 'hint'));
  $('pack-count').textContent = areas.length; $('pack-count').dataset.n = areas.length;
  navigator.storage?.estimate?.().then(({ usage, quota }) => { $('storage-info').textContent = `Aqua and the other apps here use ${formatBytes(usage || 0)} of ${formatBytes(quota || 0)} available to this browser.`; }).catch(() => {});
  showStorageProtection($('storage-protection'), 'Aqua', { saved: areas.length > 0 });
}
$('area-form').onsubmit = async event => {
  event.preventDefault();
  if (areaController) return;
  if (!shellReady) { notice('Offline saving needs the app to finish installing. Reload and try again.'); return; }
  const bounds = frameBounds(), c = visibleCenter();
  const placeName = map.queryRenderedFeatures({ layers: ['place-names'].filter(id => map.getLayer(id)) }).map(f => f.properties.name).find(Boolean);
  const name = $('area-name').value.trim() || placeName || `${formatPosition([c.lat, c.lng]).split(' ')[0]}`;
  areaController = new AbortController();
  $('cancel-area').hidden = false; $('area-bar').hidden = false; $('download-area').disabled = true;
  keepAwake(true); navigator.storage?.persist?.();
  try {
    const area = await saveArea({ name, bounds, signal: areaController.signal, progress: (done, total, bytes) => {
      $('area-bar').querySelector('i').style.width = `${(100 * done / total).toFixed(1)}%`;
      $('area-progress').textContent = `${done.toLocaleString()} of ${total.toLocaleString()} files · ${formatBytes(bytes)}`;
    } });
    $('area-progress').textContent = `${area.name} is saved and ready offline.`; $('area-name').value = '';
    renderAreas(); showAreas();
  } catch (error) {
    $('area-progress').textContent = error.name === 'AbortError' ? 'Download cancelled. Files already saved are kept for the next try.' : error.name === 'QuotaExceededError' ? 'Device storage is full. Remove an area or choose a smaller one.' : error.message;
  } finally { areaController = null; $('cancel-area').hidden = true; $('area-bar').hidden = true; $('download-area').disabled = false; if (!anchor.active() && !mob) keepAwake(false); }
};
$('cancel-area').onclick = () => areaController?.abort();
function coverageStatus() {
  if (!map) return;
  const p = map.getCenter(), here = areaAt([p.lat, p.lng]);
  let text, state;
  if (here) { text = `${navigator.onLine ? 'Saved' : 'Offline'} · ${here.name}`; state = 'saved'; }
  else if (navigator.onLine) { text = shellReady ? 'Online chart' : 'Online · offline saving unavailable'; state = 'online'; }
  else { text = 'Offline · this area is not saved'; state = 'missing'; }
  $('connection').textContent = text; $('open-packs').dataset.state = state;
  $('open-packs').querySelector('use').setAttribute('href', state === 'saved' ? '#i-saved' : state === 'missing' ? '#i-cloud-off' : '#i-cloud');
  $('pack-count').textContent = listAreas().length; $('pack-count').dataset.n = listAreas().length;
}
for (const event of ['online', 'offline']) addEventListener(event, coverageStatus);

// --- Page behaviour (as Terra) ---------------------------------------------------------------
for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, event => event.preventDefault(), { passive: false });
document.addEventListener('touchmove', event => { if (event.touches.length > 1 && !event.target.closest?.('.maplibregl-canvas-container, #mountain-canvas')) event.preventDefault(); }, { passive: false });
document.addEventListener('wheel', event => { if (event.ctrlKey && !event.target.closest?.('.maplibregl-canvas-container, #mountain-canvas')) event.preventDefault(); }, { passive: false });

// --- Start-up -------------------------------------------------------------------------------------
async function offlineShell() {
  if (!('serviceWorker' in navigator)) return;
  const registration = navigator.serviceWorker.register('./sw.js');
  offerUpdates(registration, { version: APP_SHELL_VERSION, box: $('update') });
  await registration;
  await navigator.serviceWorker.ready;
  await new Promise((resolve, reject) => {
    let finished = false;
    const cleanup = () => { clearTimeout(timer); navigator.serviceWorker.removeEventListener('controllerchange', changed); };
    const timer = setTimeout(() => { finished = true; cleanup(); reject(new Error('Offline installation timed out. Reload to try again.')); }, 25000);
    async function changed() {
      const controller = navigator.serviceWorker.controller;
      if (finished || controller?.scriptURL !== new URL('sw.js', location.href).href) return;
      const version = await new Promise(done => {
        const channel = new MessageChannel(), timeout = setTimeout(() => { channel.port1.close(); done(null); }, 1000);
        channel.port1.onmessage = event => { clearTimeout(timeout); channel.port1.close(); done(event.data); };
        controller.postMessage({ type: 'shell-version' }, [channel.port2]);
      });
      if (finished || version !== APP_SHELL_VERSION) return;
      finished = true; cleanup(); resolve();
    }
    navigator.serviceWorker.addEventListener('controllerchange', changed); changed();
  });
  shellReady = true;
}
function creditControl() {
  return { onAdd() {
    const link = node('button', `© OpenStreetMap · EMODnet${settings.radar ? ' · Radar DPC, OPERA' : ''}`); link.type = 'button'; link.className = 'maplibregl-ctrl map-credit'; link.id = 'map-credit';
    link.onclick = () => { openSheet('settings-dialog'); $('credits').scrollIntoView({ block: 'start' }); };
    return link;
  }, onRemove() {} };
}
function createMap() {
  if (shellReady) configureContours();
  const camera = remembered('camera', null);
  shownNight = settings.night;
  map = new maplibregl.Map({ container: 'map', style: currentStyle(), center: camera?.center || [9.86, 44.03], zoom: Number.isFinite(camera?.zoom) ? camera.zoom : 10.5, bearing: camera?.bearing || 0,
    pixelRatio: mapPixelRatio(), maxTileCacheSize: 64, fadeDuration: 100, maxZoom: 18, minZoom: 2, maxPitch: 0, attributionControl: false, dragRotate: true });
  map.addControl(creditControl(), 'bottom-right');
  // Rain over sea and land, under seamarks, names, routes and the boat.
  radar = radarOverlay(map, maplibregl, { under: ['seamark-area-fill'] });
  radar.setEnabled(!!settings.radar);
  map.addControl(new maplibregl.ScaleControl({ unit: 'nautical', maxWidth: 90 }), 'bottom-left');
  installSymbols(map);
  map.on('moveend', () => {
    const p = map.getCenter(); remember('camera', { center: [p.lng, p.lat], zoom: map.getZoom(), bearing: map.getBearing() });
    coverageStatus(); updateFrame(); refreshSeamarks();
  });
  map.on('move', () => { if (openSheetId === 'packs-dialog') updateFrame(); showCenter(); });
  map.on('idle', showCenter);
  addEventListener('resize', showCenter);
  map.on('dragstart', () => { if (following) { following = false; locateState(); } });
  map.on('rotate', () => { $('north').querySelector('svg').style.transform = `rotate(${-map.getBearing()}deg)`; });
  map.on('click', event => {
    if (openSheetId === 'packs-dialog') return;
    if (openSheetId === 'route-sheet') { route.add([event.lngLat.lat, event.lngLat.lng]); return; }
    inspect(event);
  });
  map.on('error', () => {});
  map.on('load', () => { afterStyle(); $('north').querySelector('svg').style.transform = `rotate(${-map.getBearing()}deg)`; });
}
$('north').onclick = () => map?.easeTo({ bearing: 0, duration: 400 });
$('zoom-in').onclick = () => map?.zoomIn();
$('zoom-out').onclick = () => map?.zoomOut();

async function start() {
  updateSettings();
  try { await offlineShell(); } catch (error) { notice(error.message); }
  createMap();
  coverageStatus();
  for (const id of ['open-packs', 'open-settings', 'open-mountains', 'open-route', 'open-nav']) $(id).disabled = false;
  renderNav(); anchor.resume(); if (mob) { startGps(); keepAwake(true); anchor.chip(); }
  // Saved charts: ask again each start that the browser keep them (it may have said no before).
  if (listAreas().length) void storageProtection({ saved: true });
  if (!listAreas().length && !remembered('offline-tip', false)) { remember('offline-tip', true); notice('Tip: tap the cloud at the top left to save charts for offline use.'); }
}
start().catch(error => notice(`Could not open the chart: ${error.message}`));
export { map };

// Aqua's chart style: OpenFreeMap vector tiles (OpenMapTiles schema) with the
// service worker's land layer (land.js), EMODnet depth shading and chart
// contours (depth.js), and seamarks (seamarks.js, symbols.js).
const LEVELS = [0, 2, 5, 10, 20, 30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 4000, 5000];
export const MAP_CREDIT = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a>';
export const DEPTH_CREDIT = '<a href="https://emodnet.ec.europa.eu/en/bathymetry">EMODnet Bathymetry</a>';

// Day: a paper chart (buff land, white deep water, blue shoals). Night: dark,
// low-glare colours that keep the eyes adapted on deck.
export const PALETTES = {
  day: { ui: 'light', land: '#f4ead0', landLine: '#b9a77a', built: '#e7dcc0', wood: '#e3e6c4', sea: '#e6f2fb', deep: '#f7fbfe', unknown: '#e9eaeb', mid2: '#e1f0fa', mid: '#c5e2f5', shoal1: '#9dcdee', shoal2: '#78b6e3', contour: '#5f8fb4', safety: '#1d4f86', contourText: '#3d6c93', road: '#ffffff', roadCase: '#c9bea0', rail: '#9a9384', building: '#d9cfb3', pier: '#c8bc9c', river: '#a9d3f0', boundary: '#9b7bb0', place: '#2b2a26', placeHalo: 'rgba(255,253,245,.9)', waterText: '#3f6f98', waterHalo: 'rgba(240,248,255,.85)', mark: '#1c2430', markHalo: 'rgba(255,255,255,.9)', light: '#8a1e66' },
  night: { ui: 'dark', land: '#2a2620', landLine: '#4a4236', built: '#332e27', wood: '#2c2b22', sea: '#0d1620', deep: '#0b131c', unknown: '#1b1d20', mid2: '#0f1b27', mid: '#13263a', shoal1: '#1a3550', shoal2: '#224466', contour: '#3b5e7f', safety: '#7fa8d1', contourText: '#7b9cbc', road: '#4a4237', roadCase: '#2f2a23', rail: '#5a5244', building: '#3a342b', pier: '#4d4537', river: '#1d3550', boundary: '#6d5a7d', place: '#c8bda6', placeHalo: 'rgba(20,18,15,.85)', waterText: '#7f9fbe', waterHalo: 'rgba(10,18,26,.8)', mark: '#d5ccb8', markHalo: 'rgba(20,18,15,.85)', light: '#d070b0' },
};
export const palette = settings => PALETTES[settings.night ? 'night' : 'day'];

const REGULAR = ['Regular'], MEDIUM = ['Medium'], BOLD = ['Bold'], ITALIC = ['Italic'];
const NAME = ['coalesce', ['get', 'name:latin'], ['get', 'name'], ['get', 'name_en'], ''];
const zoom = (...stops) => ['interpolate', ['exponential', 1.4], ['zoom'], ...stops];
const E = 0.01;

// The chart level at or below the safety depth: the safety contour.
export const safetyLevel = depth => { const k = LEVELS.findIndex(l => l >= depth); return k < 0 ? LEVELS.length - 1 : Math.max(1, k); };
export const levelDepth = k => LEVELS[k];
// Shoal tints by the safety depth s (draft + margin): darker under s/2, then s, 2s, max(3s, 20 m).
export function depthColors(settings) {
  const P = palette(settings), s = Math.max(0.3, settings.safety), d3 = Math.max(3 * s, 20);
  // Sea level and tiny negative depths quantised to zero are shallow water.
  // Fade on the positive (land) side, so zero never exposes pale background.
  return ['interpolate', ['linear'], ['elevation'],
    -12000, P.deep, -d3 - E, P.deep, -d3, P.mid2, -2 * s - E, P.mid2, -2 * s, P.mid, -s - E, P.mid, -s, P.shoal1, -s / 2 - E, P.shoal1, -s / 2, P.shoal2, 0, P.shoal2, E, 'rgba(0,0,0,0)'];
}
// Contours: chart levels by zoom (deep ones first), the safety contour always.
export function contourFilter(settings) {
  const k = safetyLevel(settings.safety), ele = ['-', 0, ['get', 'ele']];
  const shown = (levels) => ['in', ele, ['literal', levels]];
  return ['all', ['<', ['get', 'ele'], 0], ['any', ['==', ele, k],
    ['step', ['zoom'], shown([8, 11, 12, 13, 14, 15]), 9, shown([6, 7, 8, 10, 11, 12, 13, 14, 15]), 10, shown([3, 4, 6, 7, 8, 10, 11, 12, 13, 14, 15]), 11, true]]];
}
// Zoom must lead an expression: the safety contour's width is a case inside each stop.
export const contourWidth = isSafety => zoom(8, ['case', isSafety, 1.1, .4], 14, ['case', isSafety, 2.2, .9]);
const contourDepth = ['match', ['-', 0, ['get', 'ele']], ...LEVELS.slice(1).flatMap((l, k) => [k + 1, String(l)]), ''];

export function mapStyle({ vector, depth, contour, settings, baseAttribution = MAP_CREDIT }) {
  const P = palette(settings), k = safetyLevel(settings.safety), isSafety = ['==', ['-', 0, ['get', 'ele']], k];
  const sources = { basemap: { ...vector, attribution: baseAttribution } };
  if (depth) sources.depth = depth;
  if (contour) sources.contours = contour;
  sources.seamarks = { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Seamarks © OpenStreetMap contributors' };
  const L = [];
  L.push({ id: 'background', type: 'background', paint: { 'background-color': P.sea } });
  if (depth) {
    L.push({ id: 'depth', type: 'color-relief', source: 'depth', minzoom: 7, paint: { 'color-relief-color': depthColors(settings), 'color-relief-opacity': settings.depthShading ? 1 : 0 } });
    L.push({ id: 'seabed', type: 'hillshade', source: 'depth', minzoom: 7, layout: { visibility: settings.seabed ? 'visible' : 'none' }, paint: { 'hillshade-exaggeration': .35, 'hillshade-shadow-color': settings.night ? 'rgba(0,0,0,.5)' : 'rgba(40,80,120,.35)', 'hillshade-highlight-color': settings.night ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.4)', 'hillshade-accent-color': 'rgba(0,0,0,0)', 'hillshade-illumination-anchor': 'map' } });
  }
  if (contour) {
    L.push({ id: 'contours', type: 'line', source: 'contours', 'source-layer': 'contours', minzoom: 7, filter: contourFilter(settings), layout: { visibility: settings.contours ? 'visible' : 'none', 'line-join': 'round' }, paint: { 'line-color': ['case', isSafety, P.safety, P.contour], 'line-width': contourWidth(isSafety), 'line-opacity': ['case', isSafety, 1, .75] } });
    L.push({ id: 'contour-labels', type: 'symbol', source: 'contours', 'source-layer': 'contours', minzoom: 10, filter: contourFilter(settings), layout: { visibility: settings.contours ? 'visible' : 'none', 'symbol-placement': 'line', 'symbol-spacing': 280, 'text-field': contourDepth, 'text-font': ITALIC, 'text-size': 10.5, 'text-max-angle': 30, 'text-padding': 8 }, paint: { 'text-color': ['case', isSafety, P.safety, P.contourText], 'text-halo-color': P.markHalo, 'text-halo-width': 1.4 } });
  }
  // Harbour basins and marinas: depth unknown (EMODnet cannot resolve them),
  // covering the interpolated shading and any contours drawn from it.
  // Possible future revision: real basin depths where open data exists.
  const basins = settings.depthShading || settings.contours ? 'visible' : 'none';
  L.push({ id: 'harbour-basins', type: 'fill', source: 'seamarks', minzoom: 7, filter: ['==', ['get', 'basin'], true], layout: { visibility: basins }, paint: { 'fill-color': P.unknown } });
  L.push({ id: 'harbour-basin-edges', type: 'line', source: 'seamarks', minzoom: 12, filter: ['==', ['get', 'basin'], true], layout: { visibility: basins }, paint: { 'line-color': P.contour, 'line-width': .8, 'line-dasharray': [1, 2], 'line-opacity': .6 } });
  // Land over the depths, with the vector map's coastline.
  L.push({ id: 'land', type: 'fill', source: 'basemap', 'source-layer': 'aqua_land', paint: { 'fill-color': P.land, 'fill-antialias': true } });
  L.push({ id: 'coastline', type: 'line', source: 'basemap', 'source-layer': 'water', minzoom: 6, paint: { 'line-color': P.landLine, 'line-width': zoom(6, .3, 12, .8, 16, 1.4) } });
  L.push({ id: 'wood', type: 'fill', source: 'basemap', 'source-layer': 'landcover', minzoom: 9, filter: ['in', ['get', 'class'], ['literal', ['wood', 'forest']]], paint: { 'fill-color': P.wood, 'fill-opacity': .6 } });
  L.push({ id: 'built', type: 'fill', source: 'basemap', 'source-layer': 'landuse', minzoom: 9, filter: ['in', ['get', 'class'], ['literal', ['residential', 'commercial', 'industrial', 'retail', 'harbour', 'railway']]], paint: { 'fill-color': P.built, 'fill-opacity': .8 } });
  L.push({ id: 'rivers', type: 'line', source: 'basemap', 'source-layer': 'waterway', minzoom: 9, filter: ['in', ['get', 'class'], ['literal', ['river', 'canal']]], paint: { 'line-color': P.river, 'line-width': zoom(9, .6, 14, 2.5) } });
  L.push({ id: 'buildings', type: 'fill', source: 'basemap', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': P.building, 'fill-opacity': .8 } });
  // Piers and breakwaters matter in harbours.
  L.push({ id: 'pier-areas', type: 'fill', source: 'basemap', 'source-layer': 'transportation', minzoom: 12, filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'class'], 'pier']], paint: { 'fill-color': P.pier } });
  L.push({ id: 'piers', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 12, filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'class'], 'pier']], paint: { 'line-color': P.pier, 'line-width': zoom(12, 1, 16, 5) } });
  const ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'];
  L.push({ id: 'road-casing', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 8, filter: ['all', ['==', ['geometry-type'], 'LineString'], ['in', ['get', 'class'], ['literal', ROADS]]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': P.roadCase, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, ['match', ['get', 'class'], ['motorway', 'trunk'], 1.6, 0.6], 14, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 6, 'minor', 3, 4.5]] } });
  L.push({ id: 'roads', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 10, filter: ['all', ['==', ['geometry-type'], 'LineString'], ['in', ['get', 'class'], ['literal', ROADS]]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': P.road, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 1.2, 0.4], 14, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 4, 'minor', 1.6, 3]] } });
  L.push({ id: 'rail', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 10, filter: ['==', ['get', 'class'], 'rail'], paint: { 'line-color': P.rail, 'line-width': zoom(10, .6, 15, 1.6), 'line-dasharray': [3, 2] } });
  L.push({ id: 'ferries', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 7, filter: ['==', ['get', 'class'], 'ferry'], paint: { 'line-color': P.contour, 'line-width': 1, 'line-dasharray': [4, 3], 'line-opacity': .7 } });
  L.push({ id: 'borders', type: 'line', source: 'basemap', 'source-layer': 'boundary', filter: ['all', ['<=', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': P.boundary, 'line-width': zoom(3, .6, 10, 1.4), 'line-dasharray': [3, 2] } });
  // Light sectors under the names.
  const visible = ['>=', ['zoom'], ['get', 'minzoom']];
  const marksOn = settings.seamarks ? 'visible' : 'none';
  const area = ['all', ['==', ['get', 'area'], true], visible];
  L.push({ id: 'seamark-area-fill', type: 'fill', source: 'seamarks', minzoom: 9, filter: area, layout: { visibility: marksOn }, paint: { 'fill-color': P.light, 'fill-opacity': .07 } });
  L.push({ id: 'seamark-area-boundaries', type: 'line', source: 'seamarks', minzoom: 9, filter: area, layout: { visibility: marksOn }, paint: { 'line-color': P.light, 'line-width': zoom(9, 1.3, 14, 2), 'line-dasharray': [4, 2] } });
  L.push({ id: 'seamark-area-labels', type: 'symbol', source: 'seamarks', minzoom: 10, filter: area, layout: { visibility: marksOn, 'symbol-placement': 'line', 'symbol-spacing': 350, 'text-field': ['get', 'label'], 'text-font': REGULAR, 'text-size': 11, 'text-max-angle': 30 }, paint: { 'text-color': P.light, 'text-halo-color': P.markHalo, 'text-halo-width': 1.5 } });
  L.push({ id: 'seamark-sectors', type: 'symbol', source: 'seamarks', minzoom: 10, filter: ['all', ['has', 'sectors'], visible], layout: { visibility: marksOn, 'icon-image': ['get', 'sectors'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': zoom(10, .6, 14, 1) }, paint: { 'icon-opacity': .85 } });
  // Names.
  const waterName = { 'text-field': NAME, 'text-font': ITALIC, 'text-size': ['match', ['get', 'class'], 'ocean', 15, 'sea', 13.5, 12], 'text-max-width': 7, 'text-letter-spacing': .08 };
  const waterPaint = { 'text-color': P.waterText, 'text-halo-color': P.waterHalo, 'text-halo-width': 1.2 };
  L.push({ id: 'water-names', type: 'symbol', source: 'basemap', 'source-layer': 'water_name', filter: ['==', ['geometry-type'], 'Point'], layout: waterName, paint: waterPaint });
  L.push({ id: 'water-names-line', type: 'symbol', source: 'basemap', 'source-layer': 'water_name', filter: ['==', ['geometry-type'], 'LineString'], layout: { ...waterName, 'symbol-placement': 'line' }, paint: waterPaint });
  L.push({ id: 'place-names', type: 'symbol', source: 'basemap', 'source-layer': 'place', minzoom: 5, filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'hamlet', 'island', 'islet']]], layout: { 'text-field': NAME, 'text-font': ['match', ['get', 'class'], ['city', 'town'], ['literal', MEDIUM], ['island', 'islet'], ['literal', BOLD], ['literal', REGULAR]], 'text-size': ['interpolate', ['linear'], ['zoom'], 6, ['match', ['get', 'class'], 'city', 13, 'town', 11, 10], 14, ['match', ['get', 'class'], 'city', 17, 'town', 15, 13]], 'text-max-width': 8, 'symbol-sort-key': ['match', ['get', 'class'], 'city', 1, 'town', 2, 'island', 3, 'village', 4, 5], 'text-padding': 4 }, paint: { 'text-color': P.place, 'text-halo-color': P.placeHalo, 'text-halo-width': 1.4 } });
  // Seamarks: flares, symbols and labels.
  L.push({ id: 'seamark-flares', type: 'symbol', source: 'seamarks', minzoom: 7, filter: ['all', ['has', 'flare'], visible], layout: { visibility: marksOn, 'icon-image': ['get', 'flare'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'rank'], 'icon-size': zoom(8, .75, 14, 1) } });
  L.push({ id: 'seamark-icons', type: 'symbol', source: 'seamarks', minzoom: 7, filter: ['all', ['==', ['geometry-type'], 'Point'], visible], layout: { visibility: marksOn, 'icon-image': ['get', 'symbol'], 'icon-anchor': ['case', ['in', 'mark|', ['get', 'symbol']], 'bottom', 'center'], 'icon-offset': ['case', ['in', 'mark|', ['get', 'symbol']], ['literal', [0, 4]], ['literal', [0, 0]]], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0, 'symbol-sort-key': ['get', 'rank'], 'icon-size': zoom(8, .75, 13, .9, 16, 1.1) } });
  L.push({ id: 'seamark-labels', type: 'symbol', source: 'seamarks', minzoom: 9, filter: ['all', ['==', ['geometry-type'], 'Point'], visible, ['any', ['all', ['has', 'light'], ['>=', ['zoom'], ['get', 'lightzoom']]], ['all', ['!=', ['get', 'name'], ''], ['in', ['get', 'type'], ['literal', ['harbour', 'marina', 'light_major', 'anchorage']]], ['>=', ['zoom'], ['+', ['get', 'minzoom'], 1]]]]], layout: { visibility: marksOn, 'text-field': ['format', ['case', ['in', ['get', 'type'], ['literal', ['harbour', 'marina', 'light_major', 'anchorage']]], ['get', 'name'], ''], { 'text-font': ['literal', MEDIUM] }, ['case', ['all', ['has', 'light'], ['in', ['get', 'type'], ['literal', ['harbour', 'marina', 'light_major', 'anchorage']]], ['!=', ['get', 'name'], '']], '\n', ''], {}, ['coalesce', ['get', 'light'], ''], { 'text-font': ['literal', ITALIC], 'font-scale': .9, 'text-color': P.light }], 'text-font': REGULAR, 'text-size': 11.5, 'text-anchor': 'left', 'text-offset': [1.1, .2], 'text-max-width': 12, 'text-optional': true, 'symbol-sort-key': ['get', 'rank'], 'text-padding': 2 }, paint: { 'text-color': P.mark, 'text-halo-color': P.markHalo, 'text-halo-width': 1.4 } });
  L.push({ id: 'seamark-names', type: 'symbol', source: 'seamarks', minzoom: 13, filter: ['all', ['==', ['geometry-type'], 'Point'], ['has', 'namezoom'], ['>=', ['zoom'], ['get', 'namezoom']]], layout: { visibility: marksOn, 'text-field': ['get', 'name'], 'text-font': REGULAR, 'text-size': 10.5, 'text-anchor': 'top', 'text-offset': [0, .7], 'text-max-width': 9, 'text-optional': true, 'symbol-sort-key': ['get', 'rank'], 'text-padding': 2 }, paint: { 'text-color': P.mark, 'text-halo-color': P.markHalo, 'text-halo-width': 1.4 } });
  return { version: 8, sources, layers: L };
}

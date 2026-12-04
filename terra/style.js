import { cyclingFilter, hikingFilter, footwayFilter } from './model.js';

export const MAP_CREDIT = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a>';
export const DEM_CREDIT = '<a href="https://mapterhorn.com/attribution/">Mapterhorn & elevation sources</a>';

// Labels are drawn with the device's own fonts (no glyph server, so they
// work offline). MapLibre takes weight/style from the first font name.
const REGULAR = ['Regular'], MEDIUM = ['Medium'], BOLD = ['Bold'], ITALIC = ['Italic'];
const NAME = ['coalesce', ['get', 'name:latin'], ['get', 'name'], ['get', 'name_en'], ''];
const zoom = (...stops) => ['interpolate', ['exponential', 1.4], ['zoom'], ...stops];
const match = (property, values) => ['in', ['get', property], ['literal', values]];
// MapLibre allows ['zoom'] only at the top of an expression. Per-class sizes
// are therefore one zoom interpolation whose stops each hold a class match.
const ZOOMS = [5, 7, 9, 10, 11, 12, 13, 14, 15, 16, 18];
const at = (stops, z) => {
  if (z <= stops[0]) return stops[1];
  for (let i = 0; i + 2 < stops.length; i += 2) if (z <= stops[i + 2]) return stops[i + 1] + (stops[i + 3] - stops[i + 1]) * (z - stops[i]) / (stops[i + 2] - stops[i]);
  return stops.at(-1);
};
const byClass = (cases, fallback, extra = 0, property = 'class') => ['interpolate', ['linear'], ['zoom'], ...ZOOMS.flatMap(z => [z, ['match', ['get', property], ...cases.flatMap(([k, stops]) => [k, +(at(stops, z) + extra).toFixed(2)]), +(at(fallback, z) + extra).toFixed(2)]])];
const ROAD = [[['motorway', 'trunk'], [5, .8, 10, 2.2, 14, 5, 18, 22]], ['primary', [7, .6, 10, 1.8, 14, 4.5, 18, 20]], ['secondary', [8, .5, 11, 1.5, 14, 4, 18, 18]], ['tertiary', [9, .4, 12, 1.4, 14, 3.4, 18, 16]], ['service', [13, .3, 15, 1.2, 18, 8]]];
const ROAD_OTHER = [11, .3, 13, 1.1, 15, 2.8, 18, 13];
const TRAIL = [10, .9, 13, 1.6, 15, 2.6, 18, 4.5], BIKE = [10, 1.2, 13, 2, 15, 3.2, 18, 5.5];
const plain = (stops, extra = 0) => ['interpolate', ['linear'], ['zoom'], ...ZOOMS.flatMap(z => [z, +(at(stops, z) + extra).toFixed(2)])];

export const PALETTE = Object.freeze({
  paper: '#f4f2ea', ink: '#2b3a33', wood: '#bcd7a3', scrub: '#cfe0b0', grass: '#e2edc9', farmland: '#efeed6',
  wetland: '#cde6dc', ice: '#f4fafc', sand: '#efe6c8', rock: '#e6e2da', water: '#a7d2ec', waterLine: '#6faed6',
  waterText: '#2f6f9f', contour: '#a5845d', contourText: '#8a6a45', track: '#8b6a3e', footway: '#857f74',
  settlement: '#ebe5dc', industrial: '#e4dde0', building: '#d6cdc3', buildingLine: '#c3b8ab',
});

export function mapStyle({ vector, dem, contour, settings, baseAttribution = MAP_CREDIT }) {
  const layers = [], sources = { basemap: { ...vector, attribution: baseAttribution }, dem, contour };
  const add = (id, type, sourceLayer, paint, extra = {}) => layers.push({ id, type, source: 'basemap', 'source-layer': sourceLayer, paint, ...extra });
  const visible = on => ({ visibility: on ? 'visible' : 'none' });
  const label = (field, size, font = REGULAR, extra = {}) => ({ 'text-field': field, 'text-font': font, 'text-size': size, 'text-max-width': 8, 'text-padding': 3, ...extra });
  const halo = (color, width = 1.4, haloColor = '#fbfaf5') => ({ 'text-color': color, 'text-halo-color': haloColor, 'text-halo-width': width, 'text-halo-blur': .4 });

  layers.push({ id: 'background', type: 'background', paint: { 'background-color': PALETTE.paper } });
  // A gentle hypsometric tint: green valleys, buff slopes, grey-white summits.
  layers.push({ id: 'relief-tint', type: 'color-relief', source: 'dem', layout: visible(settings.relief), paint: { 'color-relief-opacity': ['interpolate', ['linear'], ['zoom'], 6, .55, 14, .4], 'color-relief-color': ['interpolate', ['linear'], ['elevation'],
    -50, '#dfeee0', 0, '#e9f1df', 300, '#eef2dc', 800, '#f2f0d9', 1400, '#efe8d4', 2000, '#e9e1d4', 2600, '#e6e3e0', 3200, '#f1f1f3', 4500, '#ffffff'] } });
  add('landcover', 'fill', 'landcover', { 'fill-color': ['match', ['get', 'class'], 'wood', PALETTE.wood, 'grass', ['match', ['get', 'subclass'], 'scrub', PALETTE.scrub, PALETTE.grass], 'farmland', PALETTE.farmland, 'wetland', PALETTE.wetland, 'ice', PALETTE.ice, 'sand', PALETTE.sand, 'rock', PALETTE.rock, PALETTE.grass],
    'fill-opacity': ['match', ['get', 'class'], 'wood', .9, 'ice', .95, 'rock', .7, .6], 'fill-antialias': false });
  add('landuse', 'fill', 'landuse', { 'fill-color': ['match', ['get', 'class'], ['residential', 'suburb', 'neighbourhood', 'village'], PALETTE.settlement, ['industrial', 'commercial', 'retail', 'railway'], PALETTE.industrial, 'cemetery', '#d3e0c8', ['quarry', 'landfill'], '#ddd8cf', ['pitch', 'playground', 'stadium'], '#d9ebc4', PALETTE.settlement], 'fill-opacity': zoom(8, .5, 14, .85) },
    { filter: ['!', match('class', ['grass', 'farmland', 'forest', 'wood'])] });
  add('park', 'line', 'park', { 'line-color': '#7aa36a', 'line-opacity': .55, 'line-width': zoom(8, .8, 14, 2.4), 'line-dasharray': [3, 2] }, { minzoom: 8 });
  add('ice-edge', 'line', 'landcover', { 'line-color': '#7fb4d6', 'line-width': zoom(10, .4, 15, 1.2), 'line-dasharray': [2, 1.5] }, { filter: ['==', ['get', 'class'], 'ice'], minzoom: 10 });
  layers.push({ id: 'hillshade', type: 'hillshade', source: 'dem', layout: visible(settings.hillshade), paint: {
    'hillshade-method': 'multidirectional', 'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 6, .45, 12, .34, 16, .24],
    'hillshade-illumination-direction': [270, 315, 0, 330], 'hillshade-illumination-altitude': [40, 40, 40, 60],
    'hillshade-highlight-color': ['rgba(255,253,244,.55)', 'rgba(255,250,240,.5)', 'rgba(255,254,248,.45)', 'rgba(255,255,255,.4)'], 'hillshade-shadow-color': ['rgba(92,84,66,.75)', 'rgba(74,78,66,.7)', 'rgba(96,90,74,.6)', 'rgba(60,66,56,.7)'],
    'hillshade-accent-color': 'rgba(70,70,55,.6)', 'hillshade-illumination-anchor': 'map' } });
  add('water', 'fill', 'water', { 'fill-color': PALETTE.water, 'fill-outline-color': PALETTE.waterLine }, { filter: ['!=', ['get', 'brunnel'], 'tunnel'] });
  add('waterway', 'line', 'waterway', { 'line-color': PALETTE.waterLine, 'line-width': byClass([['river', [8, .7, 12, 1.8, 16, 4.7]], ['canal', [8, .6, 12, 1.4, 16, 3.6]]], [8, .4, 12, 1, 16, 2.6]) }, { filter: ['!=', ['get', 'brunnel'], 'tunnel'], layout: { 'line-cap': 'round' } });
  layers.push({ id: 'contour-lines', type: 'line', source: 'contour', 'source-layer': 'contours', layout: visible(settings.contours), paint: { 'line-color': PALETTE.contour, 'line-opacity': ['match', ['get', 'level'], 1, .75, .45], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'level'], 1, .8, .4], 16, ['match', ['get', 'level'], 1, 1.4, .8]] } });
  add('boundary', 'line', 'boundary', { 'line-color': '#9a7aa6', 'line-opacity': .7, 'line-width': zoom(4, .8, 12, 2.4), 'line-dasharray': [4, 2, 1, 2] }, { filter: ['all', ['<=', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]] });
  add('buildings', 'fill', 'building', { 'fill-color': PALETTE.building, 'fill-outline-color': PALETTE.buildingLine, 'fill-opacity': zoom(13, .5, 16, 1) }, { minzoom: 13 });

  // Roads: casing below fill, one hierarchy for both.
  const major = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'raceway', 'busway'];
  const roads = ['all', match('class', major), ['!=', ['get', 'brunnel'], 'tunnel']];
  const roadWidth = byClass(ROAD, ROAD_OTHER);
  const roadColor = ['match', ['get', 'class'], 'motorway', '#f1a95e', 'trunk', '#f5c26b', 'primary', '#f9d98a', 'secondary', '#fcebab', '#ffffff'];
  add('road-casing', 'line', 'transportation', { 'line-color': ['match', ['get', 'class'], ['motorway', 'trunk'], '#c37a35', 'primary', '#c9a05a', 'secondary', '#c8b27a', '#b9ad9c'], 'line-width': byClass(ROAD.map(([k, stops]) => [k, stops.map((v, i) => i % 2 ? v + at([8, .6, 14, 1.6, 18, 3], stops[i - 1]) : v)]), ROAD_OTHER.map((v, i) => i % 2 ? v + at([8, .6, 14, 1.6, 18, 3], ROAD_OTHER[i - 1]) : v)), 'line-opacity': zoom(9, .6, 12, 1) }, { filter: roads, minzoom: 7, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('roads', 'line', 'transportation', { 'line-color': roadColor, 'line-width': roadWidth }, { filter: roads, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('tunnels', 'line', 'transportation', { 'line-color': '#9f9686', 'line-width': zoom(10, .5, 16, 2), 'line-dasharray': [2, 2], 'line-opacity': .6 }, { minzoom: 11, filter: ['all', match('class', major), ['==', ['get', 'brunnel'], 'tunnel']] });
  // Tracks (farm and forest roads): brown dashes, solid when paved.
  add('tracks', 'line', 'transportation', { 'line-color': settings.track || PALETTE.track, 'line-width': zoom(11, .6, 14, 1.4, 18, 3.5), 'line-dasharray': [4, 2] }, { minzoom: 11, filter: ['all', ['==', ['get', 'class'], 'track'], ['!', cyclingFilter]] });
  add('footways', 'line', 'transportation', { 'line-color': settings.footway || PALETTE.footway, 'line-width': zoom(14, .6, 18, 2), 'line-dasharray': [1.5, 1.5], 'line-opacity': .8 }, { minzoom: 14, filter: footwayFilter });
  // Trails and bike routes: a light halo keeps them readable over relief.
  const trailWidth = plain(TRAIL), bikeWidth = plain(BIKE);
  add('hiking-halo', 'line', 'transportation', { 'line-color': '#ffffff', 'line-opacity': .75, 'line-width': plain(TRAIL, 2.2) }, { minzoom: 12, filter: hikingFilter, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('cycling-halo', 'line', 'transportation', { 'line-color': '#ffffff', 'line-opacity': .8, 'line-width': plain(BIKE, 2.4) }, { minzoom: 11, filter: cyclingFilter, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('hiking', 'line', 'transportation', { 'line-color': settings.hiking, 'line-width': trailWidth, 'line-dasharray': [2.2, 1.2] }, { filter: hikingFilter, layout: { 'line-join': 'round' } });
  add('steps', 'line', 'transportation', { 'line-color': settings.hiking, 'line-width': zoom(14, 1.5, 18, 5), 'line-dasharray': [.4, .4] }, { minzoom: 14, filter: ['==', ['get', 'subclass'], 'steps'] });
  add('cycling', 'line', 'transportation', { 'line-color': settings.cycling, 'line-width': bikeWidth }, { filter: cyclingFilter, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('bridges', 'line', 'transportation', { 'line-color': '#5d6158', 'line-width': zoom(13, 1, 18, 3), 'line-gap-width': byClass([[['path', 'track'], [13, 2, 18, 6]], ...ROAD], ROAD_OTHER) }, { minzoom: 13, filter: ['all', ['==', ['get', 'brunnel'], 'bridge'], ['==', ['geometry-type'], 'LineString']] });
  add('rail', 'line', 'transportation', { 'line-color': '#7c7f78', 'line-width': zoom(8, .6, 14, 1.6, 18, 3), 'line-dasharray': [5, 2] }, { filter: ['all', match('class', ['rail', 'transit']), ['!=', ['get', 'brunnel'], 'tunnel']] });
  add('aerialway', 'line', 'transportation', { 'line-color': '#4f4a5a', 'line-width': zoom(11, .8, 16, 1.6) }, { minzoom: 11, filter: ['==', ['get', 'class'], 'aerialway'] });
  add('ferry', 'line', 'transportation', { 'line-color': '#4f86b6', 'line-width': 1.2, 'line-dasharray': [3, 3] }, { filter: ['==', ['get', 'class'], 'ferry'] });

  // Labels, least important first (MapLibre draws later layers on top).
  layers.push({ id: 'contour-labels', type: 'symbol', source: 'contour', 'source-layer': 'contours', filter: ['>', ['get', 'level'], 0], layout: { ...label(['to-string', ['get', 'ele']], 10, REGULAR), 'symbol-placement': 'line', 'text-padding': 12, 'text-max-angle': 25, ...visible(settings.contours) }, paint: halo(PALETTE.contourText, 1.6, '#f6f3ea') });
  add('waterway-names', 'symbol', 'waterway', halo(PALETTE.waterText), { minzoom: 11, filter: ['has', 'name'], layout: { ...label(NAME, 11, ITALIC), 'symbol-placement': 'line', 'text-letter-spacing': .05 } });
  add('water-names', 'symbol', 'water_name', halo(PALETTE.waterText), { layout: label(NAME, zoom(8, 11, 14, 14), ITALIC, { 'text-letter-spacing': .08 }) });
  add('road-names', 'symbol', 'transportation_name', halo('#5b5547'), { minzoom: 13, filter: match('class', major), layout: { ...label(NAME, 11, REGULAR), 'symbol-placement': 'line' } });
  add('path-names', 'symbol', 'transportation_name', halo('#7a3a2a'), { minzoom: 14, filter: match('class', ['path', 'track']), layout: { ...label(['coalesce', ['get', 'name'], ['get', 'ref'], ''], 10.5, ITALIC), 'symbol-placement': 'line' } });
  const outdoor = ['drinking_water', 'water_point', 'spring', 'alpine_hut', 'wilderness_hut', 'shelter', 'camp_site', 'viewpoint', 'toilets', 'bicycle_repair_station', 'bicycle_rental', 'information', 'picnic_site', 'waterfall', 'cave_entrance', 'guidepost'];
  const poiFilter = ['any', match('class', outdoor), match('subclass', outdoor)];
  add('outdoor-points', 'symbol', 'poi', halo('#2c4f46'), { minzoom: 12, filter: poiFilter, layout: { 'icon-image': ['concat', 'poi-', ['coalesce', ['get', 'subclass'], ['get', 'class']]], 'icon-size': zoom(12, .7, 15, 1), 'icon-padding': 1, 'symbol-sort-key': ['match', ['get', 'subclass'], ['drinking_water', 'alpine_hut', 'wilderness_hut'], 0, ['spring', 'shelter', 'viewpoint'], 1, 2],
    ...label(['step', ['zoom'], '', 14, NAME], 10.5, MEDIUM, { 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true }), ...visible(settings.pois) } });
  add('parking', 'symbol', 'poi', halo('#2f62a8'), { minzoom: 16, filter: ['==', ['get', 'class'], 'parking'], layout: { 'icon-image': 'poi-parking', 'icon-size': .75, ...visible(settings.pois) } });
  add('peaks', 'symbol', 'mountain_peak', halo('#3d3428', 1.6), { minzoom: 9, filter: ['any', ['has', 'name'], ['has', 'ele']], layout: {
    'icon-image': ['match', ['get', 'class'], 'saddle', 'saddle', 'volcano', 'peak', 'peak'], 'icon-size': zoom(9, .6, 14, .9), 'symbol-sort-key': ['-', 0, ['to-number', ['get', 'ele'], 0]],
    ...label(['format', NAME, { 'text-font': ['literal', MEDIUM] }, ['case', ['has', 'ele'], ['concat', '\n', ['to-string', ['get', 'ele']], ' m'], ''], { 'font-scale': .85, 'text-font': ['literal', REGULAR] }], zoom(9, 10.5, 14, 12.5), MEDIUM, { 'text-offset': [0, .7], 'text-anchor': 'top', 'text-optional': true }) } });
  add('place-names', 'symbol', 'place', halo('#2a312d', 1.8), { filter: ['!', match('class', ['continent', 'country', 'state', 'province', 'isolated_dwelling'])], layout: {
    'symbol-sort-key': ['get', 'rank'],
     ...label(NAME, byClass([['city', [5, 12, 12, 19]], ['town', [7, 11, 13, 16]], ['village', [9, 10.5, 15, 14.5]]], [11, 10, 16, 13]), ['match', ['get', 'class'], ['city', 'town'], ['literal', BOLD], ['literal', MEDIUM]], { 'text-transform': ['match', ['get', 'class'], 'city', 'uppercase', 'none'], 'text-letter-spacing': ['match', ['get', 'class'], 'city', .06, 0] }) } });
  add('country-names', 'symbol', 'place', halo('#6b4f73', 1.6), { maxzoom: 8, filter: ['==', ['get', 'class'], 'country'], layout: label(NAME, zoom(3, 11, 7, 15), BOLD, { 'text-transform': 'uppercase', 'text-letter-spacing': .15 }) });
  return { version: 8, sources, layers };
}

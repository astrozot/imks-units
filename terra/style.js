import { cyclingFilter, hikingFilter } from './model.js';

export const MAP_CREDIT = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a>';
export const DEM_CREDIT = '<a href="https://mapterhorn.com/attribution/">Mapterhorn & elevation sources</a>';
export function mapStyle({ vector, dem, contour, settings, baseAttribution = MAP_CREDIT }) {
  const layers = [], sources = { basemap: { ...vector, attribution: baseAttribution }, dem, contour };
  const add = (id, type, sourceLayer, paint, extra = {}) => layers.push({ id, type, source: 'basemap', 'source-layer': sourceLayer, paint, ...extra });
  const match = (property, values) => ['in', ['get', property], ['literal', values]];
  const text = (field = ['coalesce', ['get', 'name:latin'], ['get', 'name'], ['get', 'name_en'], ''], size = 12) => ({ 'text-field': field, 'text-font': ['sans-serif'], 'text-size': size, 'text-max-width': 10 });
  const halo = color => ({ 'text-color': color, 'text-halo-color': '#f8faf2', 'text-halo-width': 1.5 });
  layers.push({ id: 'background', type: 'background', paint: { 'background-color': '#edf0df' } });
  add('landcover', 'fill', 'landcover', { 'fill-color': ['match', ['get', 'class'], 'wood', '#b6d2a4', 'grass', '#d2e1b4', 'farmland', '#e5e3b8', 'wetland', '#b6d9ce', 'ice', '#edf6f5', 'sand', '#ede0b9', 'rock', '#d2d0c3', '#e1e6ce'], 'fill-opacity': .85 });
  add('landuse', 'fill', 'landuse', { 'fill-color': ['match', ['get', 'class'], 'residential', '#dedbd2', 'industrial', '#d3ced1', 'cemetery', '#baceb1', 'commercial', '#dfd4cc', 'retail', '#dfd4cc', 'quarry', '#c9c6bc', '#dce4ca'], 'fill-opacity': .7 });
  add('park', 'fill', 'park', { 'fill-color': '#b3d19e', 'fill-opacity': .18, 'fill-outline-color': '#8aa87e' });
  layers.push({ id: 'hillshade', type: 'hillshade', source: 'dem', layout: { visibility: settings.hillshade ? 'visible' : 'none' }, paint: { 'hillshade-exaggeration': .45, 'hillshade-shadow-color': '#414d3c', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#5c684c' } });
  add('water', 'fill', 'water', { 'fill-color': '#98cbdc' });
  add('waterway', 'line', 'waterway', { 'line-color': '#65adc9', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .5, 16, 2.5] });
  layers.push({ id: 'contour-lines', type: 'line', source: 'contour', 'source-layer': 'contours', layout: { visibility: settings.contours ? 'visible' : 'none' }, paint: { 'line-color': '#87765a', 'line-opacity': .55, 'line-width': ['match', ['get', 'level'], 1, 1, .5] } });
  add('buildings', 'fill', 'building', { 'fill-color': '#c1b6a8', 'fill-outline-color': '#a49a8d' }, { minzoom: 14 });
  const roads = match('class', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'raceway']);
  const width = ['interpolate', ['linear'], ['zoom'], 6, .7, 12, 2.5, 16, 7, 19, 16];
  add('road-casing', 'line', 'transportation', { 'line-color': '#b7afa0', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.5, 12, 4, 16, 9, 19, 18] }, { filter: roads });
  add('roads', 'line', 'transportation', { 'line-color': ['match', ['get', 'class'], 'motorway', '#ecc48c', 'trunk', '#ecd59a', 'primary', '#f0dca9', '#fffdf1'], 'line-width': width }, { filter: roads });
  add('bridges', 'line', 'transportation', { 'line-color': '#555d52', 'line-width': 5, 'line-gap-width': 3 }, { minzoom: 13, filter: ['all', ['==', ['get', 'brunnel'], 'bridge'], ['==', ['geometry-type'], 'LineString']] });
  add('hiking', 'line', 'transportation', { 'line-color': settings.hiking, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 2.8, 18, 4], 'line-dasharray': [2, 1.4] }, { filter: hikingFilter });
  add('cycling', 'line', 'transportation', { 'line-color': settings.cycling, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.3, 15, 3.2, 18, 4.5] }, { filter: cyclingFilter });
  add('rail', 'line', 'transportation', { 'line-color': '#858a80', 'line-width': 1, 'line-dasharray': [4, 3] }, { filter: ['==', ['get', 'class'], 'rail'] });
  layers.push({ id: 'contour-labels', type: 'symbol', source: 'contour', 'source-layer': 'contours', filter: ['>', ['get', 'level'], 0], layout: { ...text(['concat', ['to-string', ['get', 'ele']], ' m'], 10), 'symbol-placement': 'line', visibility: settings.contours ? 'visible' : 'none' }, paint: halo('#776549') });
  add('water-names', 'symbol', 'water_name', halo('#31748e'), { layout: text() });
  add('path-names', 'symbol', 'transportation_name', halo('#54594a'), { minzoom: 13, layout: { ...text(['coalesce', ['get', 'name'], ['get', 'ref'], ''], 11), 'symbol-placement': 'line' } });
  add('peak-names', 'symbol', 'mountain_peak', halo('#554e40'), { minzoom: 10, layout: text(['concat', '▲ ', ['coalesce', ['get', 'name'], 'Peak'], '\n', ['to-string', ['get', 'ele']], ' m']) });
  const outdoor = ['drinking_water', 'water_point', 'spring', 'alpine_hut', 'wilderness_hut', 'shelter', 'camp_site', 'viewpoint', 'toilets', 'bicycle_repair_station', 'bicycle_rental'];
  const water = ['any', match('class', ['drinking_water', 'water_point']), match('subclass', ['drinking_water', 'water_point'])];
  const poiFilter = ['any', match('class', outdoor), match('subclass', outdoor)];
  add('outdoor-points', 'circle', 'poi', { 'circle-color': ['case', water, '#1261a3', '#526d36'], 'circle-radius': 5, 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' }, { minzoom: 11, filter: poiFilter, layout: { visibility: settings.pois ? 'visible' : 'none' } });
  add('outdoor-names', 'symbol', 'poi', halo('#244f55'), { minzoom: 13, filter: poiFilter, layout: { ...text(['coalesce', ['get', 'name'], ['case', water, 'Drinking water', ['coalesce', ['get', 'subclass'], ['get', 'class'], 'Outdoor place']]], 11), 'text-offset': [0, 1], 'text-anchor': 'top', visibility: settings.pois ? 'visible' : 'none' } });
  add('place-names', 'symbol', 'place', halo('#334537'), { layout: text(undefined, ['interpolate', ['linear'], ['zoom'], 5, 11, 12, 15, 16, 18]) });
  return { version: 8, sources, layers };
}

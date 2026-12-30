import { cyclingFilter, hikingFilter, footwayFilter, SERVICE_KINDS } from './model.js';
import { theme, lineColor } from './themes.js';
import './trails.js';
import './geology-tiles.js';
const { OFFICIAL } = globalThis.TerraTrails;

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
const TRAIL = [10, .9, 13, 1.6, 15, 2.6, 18, 4.5], TRACK = [11, .7, 13, 1.3, 15, 2.2, 18, 4], BIKE = [10, 1.2, 13, 2, 15, 3.2, 18, 5.5];
// Trail numbers: the refs of hiking routes (international to local networks)
// the way belongs to, at most two ("705/713"). Tiles list up to 21 routes per
// way, hiking or road; the first four hold nearly all trail numbers (route data only exists at z14).
const HIKING_NETWORKS = ['iwn', 'nwn', 'rwn', 'lwn'], ROUTE_SLOTS = 4;
const hikingRef = i => ['case', ['all', ['in', ['get', `route_${i}_network`], ['literal', HIKING_NETWORKS]], ['has', `route_${i}_ref`]], ['to-string', ['get', `route_${i}_ref`]], ''];
const refs = (i, k) => i > ROUTE_SLOTS || k === 0 ? '' : ['case', ['!=', hikingRef(i), ''],
  k === 1 ? hikingRef(i) : ['case', ['!=', refs(i + 1, 1), ''], ['concat', hikingRef(i), '/', refs(i + 1, 1)], hikingRef(i)], refs(i + 1, k)];
export const TRAIL_NUMBERS = refs(1, 2);
const plain = (stops, extra = 0) => ['interpolate', ['linear'], ['zoom'], ...ZOOMS.flatMap(z => [z, +(at(stops, z) + extra).toFixed(2)])];

// Which trails count as signed routes, and their grade on the T1–T6 scale:
// OpenStreetMap's, or with settings.official the official network's where a
// trail has one (OFFICIAL[trail_off].sac).
export function routeGrades(settings) {
  const osmRoute = ['>', ['get', 'trail_rank'], 0], osmSac = ['get', 'trail_sac'];
  if (!settings.official) return { route: osmRoute, sac: osmSac };
  const off = ['coalesce', ['get', 'trail_off'], 0];
  return { route: ['any', osmRoute, ['>', off, 0]], sac: ['match', off, ...OFFICIAL.flatMap((o, i) => o ? [i, o.sac] : []), osmSac] };
}

// Contour lines. Lines finer than 100 m (20 m, 50 m) fade in from this map
// zoom; below it the map draws whole hundreds, emphasising every 500 m.
// Terra's app.js gives each tile zoom the levels any view can show on it.
// A tilted 3D view shows tiles of several zooms at once, and MapLibre works
// out a style that depends on both zoom and the feature at the tile's own
// zoom, not the map's: one layer fading its 20 m lines in by zoom would show
// them in a z14 tile and hide them in the z13 tile beside it. So each class of
// line is its own layer, styled by zoom alone or by the feature alone.
export const contourFadeZoom = interval => interval < 50 ? 13 : interval < 100 ? 12 : null;
export const CONTOUR_LAYERS = ['contour-lines', 'contour-major', 'contour-major-fine', 'contour-minor-fine', 'contour-labels'];
export function contourLayers(T, interval, layout) {
  const F = contourFadeZoom(interval), [strong, weak] = T.contourOpacity, w = T.contourWidth;
  const major = ['==', ['get', 'level'], 1], hundred = ['==', ['%', ['get', 'ele'], 100], 0];
  // A tile's own major lines on 500 m multiples (every zoom's tiles have some).
  const coarse = ['all', major, ['==', ['%', ['get', 'ele'], 500], 0]];
  const thin = z => .4 + w + .4 / 6 * (z - 10), bold = z => .8 + w + .1 * (z - 10);
  const width = (low, high) => F ? ['interpolate', ['linear'], ['zoom'], 10, low(10), F, low(F), F + .7, high(F + .7), 16, high(16)] : ['interpolate', ['linear'], ['zoom'], 10, high(10), 16, high(16)];
  const opacity = (low, high) => F ? ['interpolate', ['linear'], ['zoom'], F, low, F + .7, high] : high;
  const line = (id, filter, paint) => ({ id, type: 'line', source: 'contour', 'source-layer': 'contours', filter: ['all', ['!=', ['get', 'ele'], 0], ...filter], layout, paint: { 'line-color': T.contour, ...paint } });
  return [
    // Same at every zoom: 500 m lines bold, the coarse tiles' other hundreds thin.
    line('contour-lines', [['any', coarse, ['all', ['!', major], hundred]]], { 'line-opacity': ['case', coarse, strong, weak], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['case', coarse, bold(10), thin(10)], 16, ['case', coarse, bold(16), thin(16)]] }),
    // Major hundreds that are not 500s (with 20 m: 100 m): thin, then bold.
    line('contour-major', [major, ['!', coarse], hundred], { 'line-opacity': opacity(weak, strong), 'line-width': width(thin, bold) }),
    // Major lines between hundreds (with 50 m: 250 m), and the finest lines.
    line('contour-major-fine', [major, ['!', hundred]], { 'line-opacity': opacity(0, strong), 'line-width': width(bold, bold) }),
    line('contour-minor-fine', [['!', major], ['!', hundred]], { 'line-opacity': opacity(0, weak), 'line-width': width(thin, thin) })];
}
export function mapStyle({ vector, dem, contour, aerial, geology, rocks, macrostrat, slope, trails, settings, rockShown = null, baseAttribution = MAP_CREDIT }) {
  const T = theme(settings.template), line = key => lineColor(settings, key), lc = T.landcoverOpacity;
  // Map for cycling: tracks and paths count as unpaved unless mapped as paved
  // (most carry no surface); paths closed to bikes fade, open ones stay.
  const bike = !!settings.bike, paved = ['==', ['get', 'surface'], 'paved'];
  const trailOpacity = bike ? ['match', ['get', 'bicycle'], 'no', .2, ['yes', 'permissive', 'designated'], .95, .5] : 1;
  const layers = [], sources = { basemap: { ...vector, attribution: baseAttribution }, dem, contour };
  // Aerial photos cover the map's areas, relief and buildings; lines and labels stay on top.
  if (aerial) sources.aerial = aerial;
  // The geological map: opaque, under the hillshade, so the relief shades its
  // colours as on a printed geological map.
  if (geology) sources.geology = geology;
  // The steepness of the ground (slope-layer.js), over any base map, under the lines.
  if (slope) sources.slope = slope;
  // Rock types: Macrostrat's units everywhere (vector, coloured here), the
  // national rock-type tiles over them.
  // Macrostrat's tiles keep small-scale maps (Africa, Europe 1:5M…) only to
  // z8: a copy of the source capped there, enlarged, fills in under the detail.
  if (rocks && macrostrat) Object.assign(sources, { rocks, macrostrat, 'macrostrat-coarse': { ...macrostrat, maxzoom: 8 } });
  // Signed routes and difficulty: with `trails` the service worker can write
  // them onto the base map's trails (trail_rank, trail_sac, trail_vf, trail_refs,
  // trail_off, z12+).
  const routesOn = !!(trails && settings.trails);
  const add = (id, type, sourceLayer, paint, extra = {}) => layers.push({ id, type, source: 'basemap', 'source-layer': sourceLayer, paint, ...extra });
  const visible = on => ({ visibility: on ? 'visible' : 'none' });
  const label = (field, size, font = REGULAR, extra = {}) => ({ 'text-field': field, 'text-font': font, 'text-size': size, 'text-max-width': 8, 'text-padding': 3, ...extra });
  const halo = (color, width = 1.4, haloColor = T.halo) => ({ 'text-color': color, 'text-halo-color': haloColor, 'text-halo-width': +(width * T.haloScale).toFixed(2), 'text-halo-blur': .4 });

  layers.push({ id: 'background', type: 'background', paint: { 'background-color': T.paper } });
  layers.push({ id: 'relief-tint', type: 'color-relief', source: 'dem', layout: visible(settings.relief && !settings.aerial), paint: { 'color-relief-opacity': ['interpolate', ['linear'], ['zoom'], 6, T.reliefOpacity[0], 14, T.reliefOpacity[1]], 'color-relief-color': ['interpolate', ['linear'], ['elevation'], ...T.relief] } });
  add('landcover', 'fill', 'landcover', { 'fill-color': ['match', ['get', 'class'], 'wood', T.wood, 'grass', ['match', ['get', 'subclass'], 'scrub', T.scrub, T.grass], 'farmland', T.farmland, 'wetland', T.wetland, 'ice', T.ice, 'sand', T.sand, 'rock', T.rock, T.grass],
    'fill-opacity': ['match', ['get', 'class'], 'wood', lc.wood, 'ice', lc.ice, 'rock', lc.rock, lc.other], 'fill-antialias': false });
  add('landuse', 'fill', 'landuse', { 'fill-color': ['match', ['get', 'class'], ['residential', 'suburb', 'neighbourhood', 'village'], T.settlement, ['industrial', 'commercial', 'retail', 'railway'], T.industrial, 'cemetery', T.cemetery, ['quarry', 'landfill'], T.quarry, ['pitch', 'playground', 'stadium'], T.pitch, T.settlement], 'fill-opacity': zoom(8, T.landuseOpacity[0], 14, T.landuseOpacity[1]) },
    { filter: ['!', match('class', ['grass', 'farmland', 'forest', 'wood'])] });
  add('park', 'line', 'park', { 'line-color': T.park, 'line-opacity': .55, 'line-width': zoom(8, .8, 14, 2.4), 'line-dasharray': [3, 2] }, { minzoom: 8 });
  add('ice-edge', 'line', 'landcover', { 'line-color': T.iceEdge, 'line-width': zoom(10, .4, 15, 1.2), 'line-dasharray': [2, 1.5] }, { filter: ['==', ['get', 'class'], 'ice'], minzoom: 10 });
  const geologyOn = !!settings.geology, rockTypes = settings.geologyStyle === 'rocks';
  if (geology) layers.push({ id: 'geology', type: 'raster', source: 'geology', layout: visible(geologyOn && !rockTypes), paint: { 'raster-fade-duration': 150 } });
  if (rocks && macrostrat) {
    layers.push({ id: 'rocks-world-coarse', type: 'fill', source: 'macrostrat-coarse', 'source-layer': 'units', minzoom: 9, layout: visible(geologyOn && rockTypes), paint: { 'fill-color': globalThis.TerraGeology.macrostratColor(rockShown), 'fill-antialias': false } });
    layers.push({ id: 'rocks-world', type: 'fill', source: 'macrostrat', 'source-layer': 'units', layout: visible(geologyOn && rockTypes), paint: { 'fill-color': globalThis.TerraGeology.macrostratColor(rockShown), 'fill-antialias': false } });
    layers.push({ id: 'rocks', type: 'raster', source: 'rocks', layout: visible(geologyOn && rockTypes), paint: { 'raster-fade-duration': 150 } });
  }
  layers.push({ id: 'hillshade', type: 'hillshade', source: 'dem', layout: visible(settings.hillshade && !settings.aerial), paint: {
    'hillshade-method': 'multidirectional', 'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 6, T.hillshade.exaggeration[0], 12, T.hillshade.exaggeration[1], 16, T.hillshade.exaggeration[2]],
    'hillshade-illumination-direction': [270, 315, 0, 330], 'hillshade-illumination-altitude': [40, 40, 40, 60],
    'hillshade-highlight-color': T.hillshade.highlight, 'hillshade-shadow-color': T.hillshade.shadow,
    'hillshade-accent-color': T.hillshade.accent, 'hillshade-illumination-anchor': 'map' } });
  add('water', 'fill', 'water', { 'fill-color': T.water, 'fill-outline-color': T.waterLine }, { filter: ['!=', ['get', 'brunnel'], 'tunnel'] });
  if (aerial) layers.push({ id: 'aerial', type: 'raster', source: 'aerial', layout: visible(settings.aerial), paint: { 'raster-fade-duration': 150 } });
  if (slope) layers.push({ id: 'slope', type: 'raster', source: 'slope', minzoom: slope.minzoom, layout: visible(settings.slope), paint: { 'raster-opacity': .55, 'raster-fade-duration': 150 } });
  add('waterway', 'line', 'waterway', { 'line-color': T.waterLine, 'line-width': byClass([['river', [8, .7, 12, 1.8, 16, 4.7]], ['canal', [8, .6, 12, 1.4, 16, 3.6]]], [8, .4, 12, 1, 16, 2.6]) }, { filter: ['!=', ['get', 'brunnel'], 'tunnel'], layout: { 'line-cap': 'round' } });
  layers.push(...contourLayers(T, settings.interval, visible(settings.contours)));
  add('boundary', 'line', 'boundary', { 'line-color': T.boundary, 'line-opacity': .7, 'line-width': zoom(4, .8, 12, 2.4), 'line-dasharray': [4, 2, 1, 2] }, { filter: ['all', ['<=', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]] });
  add('buildings', 'fill', 'building', { 'fill-color': T.building, 'fill-outline-color': T.buildingLine, 'fill-opacity': zoom(13, .5, 16, 1) }, { minzoom: 13, layout: visible(!settings.aerial) });

  // Roads: casing below fill, one hierarchy for both.
  const major = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'raceway', 'busway'];
  const roads = ['all', match('class', major), ['!=', ['get', 'brunnel'], 'tunnel']];
  const roadWidth = byClass(ROAD, ROAD_OTHER);
  const roadColor = ['match', ['get', 'class'], 'motorway', T.road.motorway, 'trunk', T.road.trunk, 'primary', T.road.primary, 'secondary', T.road.secondary, T.road.minor];
  add('road-casing', 'line', 'transportation', { 'line-color': ['match', ['get', 'class'], ['motorway', 'trunk'], T.casing.major, 'primary', T.casing.primary, 'secondary', T.casing.secondary, T.casing.minor], 'line-width': byClass(ROAD.map(([k, stops]) => [k, stops.map((v, i) => i % 2 ? v + at([8, .6, 14, 1.6, 18, 3], stops[i - 1]) : v)]), ROAD_OTHER.map((v, i) => i % 2 ? v + at([8, .6, 14, 1.6, 18, 3], ROAD_OTHER[i - 1]) : v)), 'line-opacity': zoom(9, .6, 12, 1) }, { filter: roads, minzoom: 7, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('roads', 'line', 'transportation', { 'line-color': roadColor, 'line-width': roadWidth }, { filter: roads, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('unpaved-roads', 'line', 'transportation', { 'line-color': line('track'), 'line-width': zoom(12, .8, 15, 1.8, 18, 4.5), 'line-dasharray': [2, 1.5] }, { minzoom: 12, filter: ['all', roads, match('class', ['secondary', 'tertiary', 'minor', 'service']), ['==', ['get', 'surface'], 'unpaved']], layout: visible(bike) });
  add('tunnels', 'line', 'transportation', { 'line-color': T.tunnel, 'line-width': zoom(10, .5, 16, 2), 'line-dasharray': [2, 2], 'line-opacity': .6 }, { minzoom: 11, filter: ['all', match('class', major), ['==', ['get', 'brunnel'], 'tunnel']] });
  // Tracks (farm and forest roads): brown dashes; solid when paved on the cycling
  // map. Hiking routes often run on them, so they get a halo like trails and
  // nearly their width, to read as walkable rather than as background.
  const trackWidth = plain(TRACK, T.trailWidth), tracks = ['all', ['==', ['get', 'class'], 'track'], ['!', cyclingFilter]];
  add('tracks-halo', 'line', 'transportation', { 'line-color': T.trailHalo, 'line-opacity': +(T.trailHaloOpacity * .8).toFixed(2), 'line-width': plain(TRACK, 2 + T.trailWidth) }, { minzoom: 12, filter: tracks, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('tracks', 'line', 'transportation', { 'line-color': line('track'), 'line-width': trackWidth, 'line-dasharray': T.dashes.track, 'line-opacity': bike ? ['case', paved, 0, 1] : 1 }, { minzoom: 11, filter: tracks });
  add('tracks-paved', 'line', 'transportation', { 'line-color': line('track'), 'line-width': trackWidth }, { minzoom: 11, filter: ['all', tracks, paved], layout: visible(bike) });
  add('footways', 'line', 'transportation', { 'line-color': line('footway'), 'line-width': zoom(14, .6, 18, 2), 'line-dasharray': T.dashes.footway, 'line-opacity': bike ? .3 : .8 }, { minzoom: 14, filter: footwayFilter });
  // Trails and bike routes: a light halo keeps them readable over relief.
  const bikeExtra = T.trailWidth + (bike ? 1.2 : 0), trailWidth = plain(TRAIL, T.trailWidth), bikeWidth = plain(BIKE, bikeExtra);
  add('hiking-halo', 'line', 'transportation', { 'line-color': T.trailHalo, 'line-opacity': bike ? ['*', T.trailHaloOpacity, trailOpacity] : T.trailHaloOpacity, 'line-width': plain(TRAIL, 2.2 + T.trailWidth) }, { minzoom: 12, filter: hikingFilter, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('cycling-halo', 'line', 'transportation', { 'line-color': T.trailHalo, 'line-opacity': Math.min(1, T.trailHaloOpacity + .05), 'line-width': plain(BIKE, 2.4 + bikeExtra) }, { minzoom: 11, filter: cyclingFilter, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  add('hiking', 'line', 'transportation', { 'line-color': line('hiking'), 'line-width': trailWidth, 'line-dasharray': T.dashes.hiking, 'line-opacity': trailOpacity }, { filter: hikingFilter, layout: { 'line-join': 'round' } });
  add('steps', 'line', 'transportation', { 'line-color': line('hiking'), 'line-width': zoom(14, 1.5, 18, 5), 'line-dasharray': T.dashes.steps, 'line-opacity': bike ? .3 : 1 }, { minzoom: 14, filter: ['==', ['get', 'subclass'], 'steps'] });
  add('cycling', 'line', 'transportation', { 'line-color': line('cycling'), 'line-width': bikeWidth }, { filter: cyclingFilter, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  if (trails) {
    // Signed hiking routes stay continuous whatever the way's type (path or
    // track); the pattern follows difficulty as on printed hiking maps: solid
    // up to T2 (or untagged), dashed T3–T4, dotted T5–T6 and via ferrata.
    // Unsigned paths appear here only from T3, thinner.
    // The same lines as the usual trails, tagged, so nothing is drawn twice out of place.
    // With official grades on, a trail of an official network counts as signed
    // and its official grade replaces OSM's sac_scale.
    const { route, sac } = routeGrades(settings), hard = ['any', ['==', ['get', 'trail_vf'], 1], ['>=', sac, 5]];
    const medium = ['all', ['!', hard], ['>=', sac, 3]], easy = ['all', ['!', hard], ['<', sac, 3]];
    const width = extra => ['interpolate', ['linear'], ['zoom'], ...[[12, 1.8, 1], [15, 3, 1.8], [18, 5.5, 3]].flatMap(([z, signed, unsigned]) => [z, ['case', route, +(signed + T.trailWidth + extra).toFixed(2), +(unsigned + T.trailWidth + extra).toFixed(2)]])];
    const shown = ['any', route, ['!', easy]], round = { 'line-cap': 'round', 'line-join': 'round', ...visible(routesOn) }, opacity = bike ? .5 : 1;
    const addRoutes = (id, filter, paint, layout = round) => layers.push({ id, type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 12, filter: ['all', ['has', 'trail_rank'], shown, ...filter], paint: { 'line-opacity': opacity, ...paint }, layout });
    addRoutes('routes-halo', [], { 'line-color': T.trailHalo, 'line-opacity': +(T.trailHaloOpacity * opacity).toFixed(2), 'line-width': width(2.4) });
    addRoutes('routes', [easy], { 'line-color': line('hiking'), 'line-width': width(0) });
    addRoutes('routes-demanding', [medium], { 'line-color': line('hiking'), 'line-width': width(0), 'line-dasharray': [2.2, 1.2] }, { 'line-join': 'round', ...visible(routesOn) });
    addRoutes('routes-difficult', [hard], { 'line-color': line('hiking'), 'line-width': width(.4), 'line-dasharray': [0, 1.8] });
  }
  add('bridges', 'line', 'transportation', { 'line-color': T.bridge, 'line-width': zoom(13, 1, 18, 3), 'line-gap-width': byClass([[['path', 'track'], [13, 2, 18, 6]], ...ROAD], ROAD_OTHER) }, { minzoom: 13, filter: ['all', ['==', ['get', 'brunnel'], 'bridge'], ['==', ['geometry-type'], 'LineString']] });
  add('rail', 'line', 'transportation', { 'line-color': T.rail, 'line-width': zoom(8, .6, 14, 1.6, 18, 3), 'line-dasharray': [5, 2] }, { filter: ['all', match('class', ['rail', 'transit']), ['!=', ['get', 'brunnel'], 'tunnel']] });
  add('aerialway', 'line', 'transportation', { 'line-color': T.aerialway, 'line-width': zoom(11, .8, 16, 1.6) }, { minzoom: 11, filter: ['==', ['get', 'class'], 'aerialway'] });
  add('ferry', 'line', 'transportation', { 'line-color': T.ferry, 'line-width': 1.2, 'line-dasharray': [3, 3] }, { filter: ['==', ['get', 'class'], 'ferry'] });

  // Labels, least important first (MapLibre draws later layers on top).
  layers.push({ id: 'contour-labels', type: 'symbol', source: 'contour', 'source-layer': 'contours', filter: ['all', ['!=', ['get', 'ele'], 0], ['>', ['get', 'level'], 0], ['==', ['%', ['get', 'ele'], 100], 0]], layout: { ...label(['to-string', ['get', 'ele']], 10, REGULAR), 'symbol-placement': 'line', 'text-padding': 12, 'text-max-angle': 25, ...visible(settings.contours) }, paint: halo(T.text.contour, 1.6, T.contourHalo) });
  // Mountain inns mapped as hotels or restaurants (by name: "Albergo Rifugio
  // Graziani") rank with the huts instead, below.
  const lowerName = ['downcase', ['coalesce', ['get', 'name'], '']], mountainInn = ['any', ...['rifugio', 'malga', 'baita', 'capanna', 'hütte', 'schutzhaus', 'berghaus', 'refuge', 'refugio'].map(word => ['in', word, lowerName])];
  // Hotels and restaurants: the first point layer, so every other label and
  // icon takes its place before them. The base map has them from z14.
  add('services', 'symbol', 'poi', halo(T.text.poi), { minzoom: 14, filter: ['all', match('subclass', SERVICE_KINDS), ['!', mountainInn]], layout: { 'icon-image': ['concat', 'poi-', ['get', 'subclass']], 'icon-size': zoom(14, .65, 17, .95), 'icon-padding': 3, 'symbol-sort-key': ['to-number', ['get', 'rank'], 99],
    ...label(['step', ['zoom'], '', 16, NAME], 10.5, MEDIUM, { 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true }), ...visible(settings.services) } });
  add('waterway-names', 'symbol', 'waterway', halo(T.text.water), { minzoom: 11, filter: ['has', 'name'], layout: { ...label(NAME, 11, ITALIC), 'symbol-placement': 'line', 'text-letter-spacing': .05 } });
  add('water-names', 'symbol', 'water_name', halo(T.text.water), { layout: label(NAME, zoom(8, 11, 14, 14), ITALIC, { 'text-letter-spacing': .08 }) });
  add('road-names', 'symbol', 'transportation_name', halo(T.text.road), { minzoom: 13, filter: match('class', major), layout: { ...label(NAME, 11, REGULAR), 'symbol-placement': 'line' } });
  add('path-names', 'symbol', 'transportation_name', halo(T.text.path), { minzoom: 14, filter: match('class', ['path', 'track']), layout: { ...label(['coalesce', ['get', 'name'], ['get', 'ref'], ''], 10.5, ITALIC), 'symbol-placement': 'line' } });
  // Trail numbers along the trail, in the trail colour, like signposts.
  const numbers = field => ({ ...label(field, zoom(14, 10.5, 17, 12.5), BOLD), 'symbol-placement': 'line', 'symbol-spacing': 280, 'text-letter-spacing': .03, 'text-padding': 6 });
  add('trail-numbers', 'symbol', 'transportation_name', { ...halo(line('hiking'), 1.8), 'text-opacity': settings.bike ? .55 : 1 }, { minzoom: 14, filter: ['!=', TRAIL_NUMBERS, ''], layout: { ...numbers(TRAIL_NUMBERS), ...visible(!routesOn) } });
  // With signed routes on, their own numbers replace these: they also label unnamed ways.
  if (trails) layers.push({ id: 'route-numbers', type: 'symbol', source: 'basemap', 'source-layer': 'transportation', minzoom: 14, filter: ['has', 'trail_refs'], paint: { ...halo(line('hiking'), 1.8), 'text-opacity': settings.bike ? .55 : 1 }, layout: { ...numbers(['get', 'trail_refs']), ...visible(routesOn) } });
  const outdoor = ['drinking_water', 'water_point', 'spring', 'alpine_hut', 'wilderness_hut', 'shelter', 'camp_site', 'viewpoint', 'toilets', 'bicycle_repair_station', 'bicycle_rental', 'information', 'picnic_site', 'waterfall', 'cave_entrance', 'guidepost'];
  // Huts added by the service worker (terra_hut) have a layer of their own, from z9.
  const poiFilter = ['all', ['any', match('class', outdoor), match('subclass', outdoor)], ['!', ['has', 'terra_hut']]];
  add('outdoor-points', 'symbol', 'poi', halo(T.text.poi), { minzoom: 12, filter: poiFilter, layout: { 'icon-image': ['concat', 'poi-', ['coalesce', ['get', 'subclass'], ['get', 'class']]], 'icon-size': zoom(12, .7, 15, 1), 'icon-padding': 1, 'symbol-sort-key': ['match', ['get', 'subclass'], ['drinking_water', 'alpine_hut', 'wilderness_hut'], 0, ['spring', 'shelter', 'viewpoint'], 1, 2],
    ...label(['step', ['zoom'], '', 14, NAME], 10.5, MEDIUM, { 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true }), ...visible(settings.pois) } });
  // Often at a pass, beside its symbol and signposts: drawn even where they touch.
  add('inns', 'symbol', 'poi', halo(T.text.poi), { minzoom: 14, filter: ['all', match('subclass', SERVICE_KINDS), mountainInn], layout: { 'icon-image': ['concat', 'poi-', ['get', 'subclass']], 'icon-size': zoom(14, .8, 16, 1), 'icon-padding': 1, 'icon-allow-overlap': true,
    ...label(NAME, 10.5, MEDIUM, { 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true }), ...visible(settings.services) } });
  // Huts, bivouacs and basic shelters from Terra's hut files (trails.js addHuts),
  // which choose the kinds per zoom: staffed huts from z9, bivouacs from z10,
  // shelters from z12. Above the other points, so they keep their place; names
  // of staffed huts from z11, the others from z12.
  if (trails) add('huts', 'symbol', 'poi', halo(T.text.poi), { minzoom: 9, filter: ['has', 'terra_hut'], layout: { 'icon-image': ['concat', 'poi-', ['get', 'subclass']], 'icon-size': zoom(9, .6, 15, 1), 'icon-padding': 1, 'symbol-sort-key': ['get', 'terra_hut'],
    ...label(['step', ['zoom'], '', 11, ['case', ['==', ['get', 'terra_hut'], 1], NAME, ''], 12, NAME], zoom(11, 10, 15, 10.5), MEDIUM, { 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true }), ...visible(settings.pois) } });
  add('parking', 'symbol', 'poi', halo(T.text.parking), { minzoom: 16, filter: ['==', ['get', 'class'], 'parking'], layout: { 'icon-image': 'poi-parking', 'icon-size': .75, ...visible(settings.pois) } });
  add('peaks', 'symbol', 'mountain_peak', halo(T.text.peak, 1.6), { minzoom: 9, filter: ['any', ['has', 'name'], ['has', 'ele']], layout: {
    'icon-image': ['match', ['get', 'class'], 'saddle', 'saddle', 'volcano', 'peak', 'peak'], 'icon-size': zoom(9, .6, 14, .9), 'symbol-sort-key': ['-', 0, ['to-number', ['get', 'ele'], 0]],
    ...label(['format', NAME, { 'text-font': ['literal', MEDIUM] }, ['case', ['has', 'ele'], ['concat', '\n', ['to-string', ['get', 'ele']], ' m'], ''], { 'font-scale': .85, 'text-font': ['literal', REGULAR] }], zoom(9, 10.5, 14, 12.5), MEDIUM, { 'text-offset': [0, .7], 'text-anchor': 'top', 'text-optional': true }) } });
  add('place-names', 'symbol', 'place', halo(T.text.place, 1.8), { filter: ['!', match('class', ['continent', 'country', 'state', 'province', 'isolated_dwelling'])], layout: {
    'symbol-sort-key': ['get', 'rank'],
     ...label(NAME, byClass([['city', [5, 12, 12, 19]], ['town', [7, 11, 13, 16]], ['village', [9, 10.5, 15, 14.5]]], [11, 10, 16, 13]), ['match', ['get', 'class'], ['city', 'town'], ['literal', BOLD], ['literal', MEDIUM]], { 'text-transform': ['match', ['get', 'class'], 'city', 'uppercase', 'none'], 'text-letter-spacing': ['match', ['get', 'class'], 'city', .06, 0] }) } });
  add('country-names', 'symbol', 'place', halo(T.text.country, 1.6), { maxzoom: 8, filter: ['==', ['get', 'class'], 'country'], layout: label(NAME, zoom(3, 11, 7, 15), BOLD, { 'text-transform': 'uppercase', 'text-letter-spacing': .15 }) });
  return { version: 8, sources, layers, sky: { ...T.sky, 'sky-horizon-blend': .6, 'horizon-fog-blend': .4, 'fog-ground-blend': .85, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 10, .8, 14, .3] } };
}

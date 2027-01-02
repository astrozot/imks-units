import { THEME_IDS, DEFAULT_THEME, theme } from './themes.js';
import { TEXT_SIZES } from '../js/textsize.js';
// Path colours: null follows the map template.
// (snowPace null: as `pace`, until chosen.)
export const DEFAULTS = Object.freeze({ learnPace: false, snowPace: null, template: DEFAULT_THEME, textSize: 'normal', hiking: null, cycling: null, track: null, footway: null, contours: true, hillshade: true, relief: true, slope: false, pois: true, services: true, bike: false, aerial: false, geology: false, geologyStyle: 'rocks', panoGround: 'cover', panoLights: true, panoBuildings: 'night', panoStreets: 'always', trails: false, official: false, radar: false, rainView: 'radar', snow: false, snowView: 'forecast', storms: false, stormView: 'forecast', wind: false, windHeight: 2500, windAnimate: false, temperature: false, cloud: false, avalanche: false, avalancheView: 'regions', terrain3d: false, skyline: false, center: true, weather: true, interval: 20, walking: 'tobler-mod', pace: 1, labels: { peaks: true, settlements: true, water: true, cabins: true } });
// The map's hotels and restaurants (OpenStreetMap types, the base map's poi subclasses).
export const LODGING = ['hotel', 'motel', 'hostel', 'guest_house', 'bed_and_breakfast', 'chalet', 'dormitory'];
export const SERVICE_KINDS = [...LODGING, 'restaurant'];
export const WALKING_TIMES = ['tobler-mod', 'tobler', 'din'];
// Geological map: one rock-type palette everywhere, or each survey's own map.
export const GEOLOGY_STYLES = ['rocks', 'maps'];
// The panorama's ground: land cover, or a geological map's colours.
export const PANO_GROUNDS = ['cover', ...GEOLOGY_STYLES];
// When the panorama shows the buildings and the streets.
export const PANO_SHOWN = ['off', 'night', 'always'];
// Snow layer: the forecast snow line, or recent satellite views.
export const SNOW_VIEWS = ['forecast', 'satellite'];
// Rain layer: the radar, or the forecast or its chance where a pack has them.
export const RAIN_VIEWS = ['radar', 'forecast', 'chance'];
// Thunderstorm layer: the forecast risk, or lightning seen live.
export const STORM_VIEWS = ['forecast', 'live'];
export const WEATHER_LAYERS = ['radar', 'snow', 'storms', 'wind', 'temperature', 'cloud', 'avalanche'];
// Avalanche layer: the regions' danger levels, or steep slopes by the bulletin.
export const AVALANCHE_VIEWS = ['regions', 'slopes'];
// Wind layer heights (m; 0 the ground), as in weather-layers.js.
export const WIND_HEIGHTS = [0, 1500, 2000, 2500, 3000, 3500, 4000];
// Walking paces, ½ to 2 in steps of about 5–10 % (ten steps each side of 1).
export const PACES = [.5, .55, .6, .65, .7, .75, .8, .85, .9, .95, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2];
export const COLOR_KEYS = ['hiking', 'cycling', 'track', 'footway'];
export function preferences(value = {}) {
  const result = { ...DEFAULTS };
  if (THEME_IDS.includes(value.template)) result.template = value.template;
  if (TEXT_SIZES.includes(value.textSize)) result.textSize = value.textSize;
  // A colour equal to the template's is not a choice (older versions stored the defaults).
  const lines = theme(result.template).lines;
  for (const k of COLOR_KEYS) if (/^#[0-9a-f]{6}$/i.test(value[k]) && value[k].toLowerCase() !== lines[k]) result[k] = value[k];
  for (const k of ['contours', 'hillshade', 'relief', 'slope', 'pois', 'services', 'bike', 'aerial', 'geology', 'trails', 'official', 'radar', 'snow', 'storms', 'wind', 'windAnimate', 'temperature', 'cloud', 'avalanche', 'terrain3d', 'skyline', 'center', 'weather', 'panoLights']) if (typeof value[k] === 'boolean') result[k] = value[k];
  result.labels = { ...DEFAULTS.labels };
  for (const k of Object.keys(DEFAULTS.labels)) if (typeof value.labels?.[k] === 'boolean') result.labels[k] = value.labels[k];
  if ([20, 50, 100].includes(value.interval)) result.interval = value.interval;
  if (WALKING_TIMES.includes(value.walking)) result.walking = value.walking;
  if (GEOLOGY_STYLES.includes(value.geologyStyle)) result.geologyStyle = value.geologyStyle;
  // One base map at a time (see baseMap in app.js).
  if (result.aerial && result.geology) result.geology = false;
  // One weather layer at a time.
  const on = WEATHER_LAYERS.find(k => result[k]);
  for (const k of WEATHER_LAYERS) result[k] = k === on;
  if (RAIN_VIEWS.includes(value.rainView)) result.rainView = value.rainView;
  if (SNOW_VIEWS.includes(value.snowView)) result.snowView = value.snowView;
  if (STORM_VIEWS.includes(value.stormView)) result.stormView = value.stormView;
  if (WIND_HEIGHTS.includes(value.windHeight)) result.windHeight = value.windHeight;
  if (AVALANCHE_VIEWS.includes(value.avalancheView)) result.avalancheView = value.avalancheView;
  if (PANO_GROUNDS.includes(value.panoGround)) result.panoGround = value.panoGround;
  for (const k of ['panoBuildings', 'panoStreets']) if (PANO_SHOWN.includes(value[k])) result[k] = value[k];
  if (PACES.includes(value.pace)) result.pace = value.pace;
  if (PACES.includes(value.snowPace)) result.snowPace = value.snowPace;
  if (typeof value.learnPace === 'boolean') result.learnPace = value.learnPace;
  return result;
}
export const cyclingFilter = ['all', ['in', ['get', 'class'], ['literal', ['path', 'track']]], ['any', ['==', ['get', 'subclass'], 'cycleway'], ['in', ['get', 'bicycle'], ['literal', ['designated', 'official']]]]];
// Sidewalks, plazas and steps are drawn separately: in towns they would
// otherwise bury the map in trail colour. Tracks have their own brown style.
export const URBAN_FOOTWAYS = ['footway', 'pedestrian', 'corridor', 'platform', 'steps', 'sidewalk', 'crossing'];
export const hikingFilter = ['all', ['==', ['get', 'class'], 'path'], ['!', ['in', ['get', 'subclass'], ['literal', URBAN_FOOTWAYS]]], ['!', cyclingFilter]];
export const footwayFilter = ['all', ['==', ['get', 'class'], 'path'], ['in', ['get', 'subclass'], ['literal', URBAN_FOOTWAYS.filter(s => s !== 'steps')]], ['!', cyclingFilter]];
export const boundsOf = h => [h.minLon, h.minLat, h.maxLon, h.maxLat];
export function validateHeader(h, kind) {
  if (h.specVersion !== 3) throw new Error('Only PMTiles version 3 archives are supported.');
  if (kind === 'base' && h.tileType !== 1) throw new Error('The vector map must contain MVT vector tiles.');
  if (kind === 'dem' && ![2, 4].includes(h.tileType)) throw new Error('Elevation must contain Terrarium PNG or WebP tiles.');
  if (!boundsOf(h).every(Number.isFinite) || h.minLon >= h.maxLon || h.minLat >= h.maxLat || h.minLat < -85.051129 || h.maxLat > 85.051129 || h.minLon < -180 || h.maxLon > 180) throw new Error('Unsupported or invalid archive bounds.');
  if (!Number.isInteger(h.minZoom) || !Number.isInteger(h.maxZoom) || h.minZoom < 0 || h.maxZoom > 24 || h.minZoom > h.maxZoom) throw new Error('Invalid archive zoom range.');
  return h;
}
export function validateLayers(metadata) {
  const layers = metadata.vector_layers?.map(l => l.id) || [];
  if (!['transportation', 'water', 'landcover'].every(l => layers.includes(l))) throw new Error('Use an OpenMapTiles-compatible archive with transportation, water and landcover layers.');
}
export function covers(outer, inner) { return outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3]; }
export function featureRows(p = {}) {
  const rows = [];
  for (const [key, title] of [['class', 'Type'], ['subclass', 'Detail'], ['ele', 'Elevation (m)'], ['ref', 'Reference'], ['surface', 'Surface'], ['foot', 'Foot access'], ['bicycle', 'Bicycle access'], ['access', 'Access'], ['mtb_scale', 'MTB scale'], ['sac_scale', 'Hiking scale'], ['brunnel', 'Structure'], ['drinking_water', 'Drinking water']]) {
    if (p[key] !== undefined && p[key] !== null && p[key] !== '') rows.push([title, String(p[key])]);
  }
  return rows;
}

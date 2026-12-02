export const DEFAULTS = Object.freeze({ hiking: '#bd3b35', cycling: '#6a40b5', contours: true, hillshade: true, pois: true, interval: 20 });
export function preferences(value = {}) {
  const result = { ...DEFAULTS };
  for (const k of ['hiking', 'cycling']) if (/^#[0-9a-f]{6}$/i.test(value[k])) result[k] = value[k];
  for (const k of ['contours', 'hillshade', 'pois']) if (typeof value[k] === 'boolean') result[k] = value[k];
  if ([20, 50, 100].includes(value.interval)) result.interval = value.interval;
  return result;
}
export const cyclingFilter = ['all', ['==', ['get', 'class'], 'path'], ['any', ['==', ['get', 'subclass'], 'cycleway'], ['in', ['get', 'bicycle'], ['literal', ['designated', 'official']]]]];
export const hikingFilter = ['all', ['in', ['get', 'class'], ['literal', ['path', 'track']]], ['!', cyclingFilter]];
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

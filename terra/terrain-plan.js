import { EARTH, RAD } from '../js/terrainmodel.js';
import { PANORAMA_RINGS } from '../js/terrainmesh.js';
import { LANDCOVER_ZOOMS, itemsForTile, landcoverUrl } from '../js/terrainlandcover.js';

// A spherical cap enclosing a whole ENU square includes its corners, not
// just the nominal horizon radius. Taking the largest |latitude| covers
// every possible viewpoint in the walking rectangle, including its edges.
export function expandedBounds(bounds, distance) {
  const delta = distance / EARTH, lat = Math.max(Math.abs(bounds[1]), Math.abs(bounds[3])) * RAD;
  const longitude = Math.asin(Math.min(1, Math.sin(delta) / Math.cos(lat))) / RAD;
  const result = [bounds[0] - longitude, bounds[1] - delta / RAD, bounds[2] + longitude, bounds[3] + delta / RAD];
  if (result[0] <= -180 || result[2] >= 180 || result[1] < -85 || result[3] > 85) throw new Error('Walking terrain currently needs an area farther from the date line and poles.');
  return result;
}
export function sourceTiles(bounds, z) {
  const xy = (lon, lat) => [(lon + 180) / 360 * 2 ** z, (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z];
  const [west, south] = xy(bounds[0], bounds[1]), [east, north] = xy(bounds[2], bounds[3]), result = [];
  for (let y = Math.max(0, Math.floor(north)); y <= Math.min(2 ** z - 1, Math.floor(south)); y++) for (let x = Math.floor(west); x <= Math.floor(east); x++) {
    result.push({ z, x, y, key: `${z}/${x}/${y}` });
    if (result.length > 10000) throw new Error('Walking terrain for this area is too large. Choose a smaller area.');
  }
  return result;
}
export function terrainTilePlan(bounds) {
  const dem = new Map(), cover = new Map();
  const elevation = (z, extent) => {
    for (const tile of sourceTiles(expandedBounds(bounds, Math.SQRT2 * extent + 1000), z)) dem.set(tile.key, { ...tile, kind: 'elevation', url: `https://tiles.mapterhorn.com/${tile.key}.webp`, allowMissing: z !== 0 });
  };
  for (const [i, [z, extent]] of PANORAMA_RINGS.entries()) {
    elevation(z, extent);
    for (const tile of sourceTiles(expandedBounds(bounds, Math.SQRT2 * extent + 1000), LANDCOVER_ZOOMS[i])) for (const item of itemsForTile(tile.z, tile.x, tile.y)) {
      const url = landcoverUrl(item, tile.z, tile.x, tile.y);
      cover.set(url, { kind: 'landcover', url, allowMissing: true });
    }
  }
  // Sparse regional/offshore DEM tiles need a lower-zoom baseline. Save all
  // possible fallback levels now, rather than discovering a new request on a hike.
  for (let z = PANORAMA_RINGS.at(-1)[0] - 1; z >= 0; z--) elevation(z, 150000);
  return [...dem.values(), ...cover.values()];
}
export function catalogueKeys(bounds, degrees, originLat = -90, originLon = -180) {
  const keys = [];
  for (let y = Math.max(0, Math.floor((bounds[1] - originLat) / degrees)); y <= Math.ceil((90 - originLat) / degrees) - 1 && y <= Math.floor((bounds[3] - originLat) / degrees); y++) {
    for (let x = Math.floor((bounds[0] - originLon) / degrees); x <= Math.floor((bounds[2] - originLon) / degrees); x++) keys.push([x, y]);
  }
  return keys;
}

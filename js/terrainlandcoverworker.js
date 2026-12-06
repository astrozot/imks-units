// Land-cover classes for the terrain rings in a short-lived worker (tile
// decoding garbage is freed when it ends). Reads through the same tile cache
// as the terrain build, or a Terra offline package.
import { loadLandcover, savedLandcoverScheme, LANDCOVER_SCHEMES } from './terrainlandcover.js';
import { terrainTileStore } from './terraintiles.js';

self.onmessage = async ({ data }) => {
  try {
    const { place, rings, sizes, offlineRegion = null, scheme: schemeName = 'current', concurrency = 8 } = data;
    const store = offlineRegion ? await (await import('../terra/terrain-source.js')).offlineTerrainStore(offlineRegion) : terrainTileStore();
    const canvas = new OffscreenCanvas(256, 256), g = canvas.getContext('2d', { willReadFrequently: true });
    g.globalCompositeOperation = 'copy';
    const decode = async blob => {
      const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) { canvas.width = bitmap.width; canvas.height = bitmap.height; g.globalCompositeOperation = 'copy'; }
      g.drawImage(bitmap, 0, 0); bitmap.close(); return g.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    const scheme = offlineRegion ? await savedLandcoverScheme(place, store.fetch) : LANDCOVER_SCHEMES[schemeName] ?? LANDCOVER_SCHEMES.current;
    const result = await loadLandcover({ fetchImpl: store.fetch, place, rings, scheme, sizes, decode, concurrency,
      progress: text => self.postMessage({ progress: text }) });
    // The build's own tile store records these URLs (one build, one commit).
    self.postMessage({ grids: result.grids, metrics: result.metrics, urls: store.used ? [...store.used] : [], fetched: store.stats }, result.grids.map(g => g.classes.buffer));
  } catch (e) { self.postMessage({ error: e.message }); }
};

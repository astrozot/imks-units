// Decodes the geological tiles of a panorama (geology-drape.js) and
// resamples them onto its rings, off the page's thread.
import { resampleTexels } from '../js/terrainlandcover.js';

self.onmessage = async ({ data: { place, rings, sizes, zooms, tileSize, tiles } }) => {
  try {
    const canvas = new OffscreenCanvas(tileSize, tileSize), context = canvas.getContext('2d', { willReadFrequently: true });
    const decoded = new Map();
    for (const [key, blob] of tiles) {
      let image;
      try { image = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch { continue; }
      context.clearRect(0, 0, tileSize, tileSize);
      context.drawImage(image, 0, 0, tileSize, tileSize); image.close();
      decoded.set(key, new Uint8Array(context.getImageData(0, 0, tileSize, tileSize).data.buffer));
    }
    const grids = rings.map(([, extent], r) => ({ size: sizes[r], rgba: resampleTexels({ tiles: decoded, place, zoom: zooms[r], extent, size: sizes[r], tileSize, channels: 4 }) }));
    self.postMessage({ grids }, grids.map(g => g.rgba.buffer));
  } catch (error) {
    self.postMessage({ error: error.message || String(error) });
  }
};

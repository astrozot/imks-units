// One group of terrain rings, outermost first, in a short-lived worker: when
// it ends, Safari frees all it allocated at once (a single long build left
// hundreds of MB of uncollected garbage, enough to crash an iPhone page).
// In: encoded elevation tiles for the rings' zoom (and coarser ones, decoded
// only if some texel lacks data), the band of the next outer ring for the
// outermost seam. Out: compacted rings with packed height grids, and the band
// that the next inner ring (in another worker) stitches to.
import { tileSampler, resampleGrid, decodeTerrainPixels } from './terrainmodel.js';
import { makeRing, packGrid, compactMesh, stitchRing, ringBand, bandLattice } from './terrainmesh.js';
import { simplifyTerrainRTIN } from './terrainlod.js';

async function decodeAll(entries, tiles, stages) {
  const canvas = new OffscreenCanvas(512, 512), g = canvas.getContext('2d', { willReadFrequently: true });
  g.globalCompositeOperation = 'copy';
  for (const [key, bytes] of entries) {
    if (tiles.has(key)) continue;
    const t = performance.now(), bitmap = await createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    if (bitmap.width !== 512 || bitmap.height !== 512) { bitmap.close(); throw new Error('Unexpected tile dimensions'); }
    g.drawImage(bitmap, 0, 0); bitmap.close();
    tiles.set(key, decodeTerrainPixels(g.getImageData(0, 0, 512, 512).data, 512));
    stages.decode += performance.now() - t;
  }
}

// The outer seam's band may come later than the job ({ bandPending: true }):
// rings can then be decoded and resampled while the outer ring is still being
// built in another helper; the band is asked for when it is needed.
let receiveBand = null;
const bandMessage = () => new Promise(resolve => { receiveBand = resolve; self.postMessage({ needBand: true }); });
self.onmessage = ({ data }) => { if (data.rings) build(data); else receiveBand?.(data.band); };
async function build(data) {
  try {
    const { place, eye, angularError, rings, tiles: encoded, fallback = [], band: outerBand = null, bandPending = false, bandFor = null } = data;
    const stages = { decode: 0, resample: 0, mesh: 0, pack: 0, stitch: 0, simplify: 0 };
    const timed = (stage, fn) => { const t = performance.now(), value = fn(); stages[stage] += performance.now() - t; return value; };
    const tiles = new Map();
    await decodeAll(encoded, tiles, stages);
    let sample = null, stats = { queries: 0, fallbackSamples: 0, missingSamples: 0, fallbackZooms: {} };
    // Fallbacks (coarser zooms) only where a texel has no data: sea tiles,
    // gaps. Decoding them up front for every ring would double the work.
    const resample = async (options, out) => {
      let values = timed('resample', () => resampleGrid({ ...options, tiles, place, eye, fallback: sample, out }));
      if (!sample && values.some(Number.isNaN)) {
        await decodeAll(fallback, tiles, stages);
        sample = tileSampler(tiles, false, true); stats = sample.stats;
        values = timed('resample', () => resampleGrid({ ...options, tiles, place, eye, fallback: sample, out }));
      }
      return values;
    };
    const n = Math.max(...rings.map(r => r.divisions)) + 1, size = Math.max(...rings.map(r => r.gridSize));
    const values = new Float32Array(n * n), grid = new Float32Array(size * size), lattices = [new Float32Array(n * n * 3), new Float32Array(n * n * 3)];
    const rtin = { errors: new Float32Array(n * n), out: new Uint32Array((n - 1) * (n - 1) * 6) }, remap = new Int32Array(n * n);
    const results = [], transfer = [];
    let band = outerBand ? bandLattice(outerBand) : null, nextBand = null, waitBand = bandPending;
    for (const [k, ring] of rings.entries()) {
      const { zoom, extent, inner, divisions, gridSize } = ring;
      const heights = await resample({ zoom, extent, size: divisions + 1, corners: true }, values);
      const mesh = timed('mesh', () => makeRing({ place: [place[0], place[1], eye], extent, inner, divisions, values: heights, positions: lattices[k % 2], triangles: false }));
      const gridValues = await resample({ zoom, extent, size: gridSize }, grid);
      const packed = timed('pack', () => packGrid(gridValues, extent, gridSize));
      // The outer seam first, then the band this lattice gives the next ring
      // inward (in this worker or the next), then simplification.
      if (waitBand) { waitBand = false; const received = await bandMessage(); band = received ? bandLattice(received) : null; }
      if (band) timed('stitch', () => stitchRing(mesh, band));
      const innerExtent = k + 1 < rings.length ? rings[k + 1].extent : bandFor?.extent;
      const own = innerExtent ? ringBand(mesh, innerExtent) : null;
      band = own ? bandLattice(own) : null;
      // The innermost ring's band goes out at once: the next helper may be waiting.
      if (k + 1 === rings.length && own) { nextBand = own; self.postMessage({ band: own }); }
      const compact = timed('simplify', () => compactMesh(simplifyTerrainRTIN(mesh, { angularError, scratch: rtin }), { remap }));
      const dense = mesh.indices.length ? mesh.indices.length / 3 : 2 * divisions ** 2 * (1 - (inner / extent) ** 2);
      results.push({ index: ring.index, mesh: { positions: compact.positions, indices: compact.indices, missing: compact.missing, step: compact.step, extent, inner, compact: true }, grid: packed, denseTriangles: dense });
      transfer.push(compact.positions.buffer, compact.indices.buffer, packed.heights.buffer);
    }
    self.postMessage({ results, stages, stats }, transfer);
  } catch (e) { self.postMessage({ error: e.message }); }
}

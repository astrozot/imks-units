// Depth tiles from the EMODnet Bathymetry DTM (1/16 arc minute, ~115 m;
// Europe's seas, land filled with a terrain model), built by the service
// worker from EMODnet's coverage service (WCS 2.0, float GeoTIFF):
//
//   depth  Terrarium elevations (negative below the sea), for the depth
//          shading (MapLibre color-relief) and the seabed relief;
//   depthc the same depths mapped onto chart contour levels (0, 2, 5, 10, 20,
//          30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 4000, 5000 m become
//          -0…-15), so that maplibre-contour, which draws evenly spaced lines,
//          draws exactly the charts' contours (one line per integer).
//
// 512 px web-mercator tiles, z7–10: EMODnet refuses boxes over about 3.5°, and
// z10 is about its own resolution (the map enlarges beyond). Where EMODnet has
// no data, tiles say +100 m (land: nothing is drawn). Near-zero EMODnet land
// next to the sea becomes sea level (fillShore).
// Classic script: loaded by the service worker (importScripts) and by tests.
(function (root) {
  'use strict';
  const WCS = 'https://ows.emodnet-bathymetry.eu/wcs';
  const MIN_ZOOM = 7, MAX_ZOOM = 10, SIZE = 512, NATIVE = 1 / 960;
  const LEVELS = Object.freeze([0, 2, 5, 10, 20, 30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 4000, 5000]);
  const NO_DATA = 100;
  const REVISION = '4';
  const SHORE = 400, METRES_PER_DEGREE = 111195;
  const RAD = Math.PI / 180;

  const tileBounds = (z, x, y) => {
    const n = 2 ** z, lat = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) / RAD;
    return [x / n * 360 - 180, lat(y + 1), (x + 1) / n * 360 - 180, lat(y)];
  };
  // EMODnet's box (west, south, east, north), with a margin wide enough that
  // neighbouring tiles interpolate across their edges alike and see the same
  // sea for the shoreline fill (fillShore).
  function request(z, x, y) {
    const [w, s, e, n] = tileBounds(z, x, y);
    const width = Math.min(SIZE, Math.ceil((e - w) / NATIVE)), height = Math.min(SIZE, Math.ceil((n - s) / NATIVE));
    const mx = (e - w) / width, my = (n - s) / height;
    const cell = Math.min(mx * Math.cos((s + n) / 2 * RAD), my) * METRES_PER_DEGREE;
    const m = 1 + Math.ceil(SHORE / cell);
    const box = [w - m * mx, s - m * my, e + m * mx, n + m * my];
    const url = `${WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=emodnet__mean&format=image/tiff`
      + `&subset=Long(${box[0].toFixed(7)},${box[2].toFixed(7)})&subset=Lat(${box[1].toFixed(7)},${box[3].toFixed(7)})`
      + `&scalesize=i(${width + 2 * m}),j(${height + 2 * m})`;
    return { url, box, width: width + 2 * m, height: height + 2 * m };
  }

  // EMODnet's land is a terrain model; along low shores its first "land"
  // cells are near-zero values interleaved with shallow sea, often for a few
  // hundred metres beyond the vector map's coastline. Drawn as land
  // (transparent), they leave pale gaps that read as deep water between the
  // beach and the shallows. Cells above zero within SHORE metres of EMODnet
  // sea become sea level (0 m): the vector land drawn on top keeps the real
  // coast. No-data cells (outside the survey) are left alone.
  function fillShore(grid, box) {
    const { width, height, data } = grid;
    const dx = (box[2] - box[0]) / width * METRES_PER_DEGREE * Math.cos((box[1] + box[3]) / 2 * RAD);
    const dy = (box[3] - box[1]) / height * METRES_PER_DEGREE, dd = Math.hypot(dx, dy);
    const dist = new Float32Array(width * height).fill(Infinity);
    let land = false;
    for (let k = 0; k < data.length; k++) {
      const v = data[k];
      if (v <= 0 && v > -12000) dist[k] = 0; else if (v > 0 && v < 9000) land = true;
    }
    if (!land) return grid;
    // Two-pass chamfer distance transform (metres, anisotropic cells).
    const relax = (k, q, w) => { if (dist[q] + w < dist[k]) dist[k] = dist[q] + w; };
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const k = j * width + i;
      if (i > 0) relax(k, k - 1, dx);
      if (j > 0) { relax(k, k - width, dy); if (i > 0) relax(k, k - width - 1, dd); if (i < width - 1) relax(k, k - width + 1, dd); }
    }
    for (let j = height - 1; j >= 0; j--) for (let i = width - 1; i >= 0; i--) {
      const k = j * width + i;
      if (i < width - 1) relax(k, k + 1, dx);
      if (j < height - 1) { relax(k, k + width, dy); if (i < width - 1) relax(k, k + width + 1, dd); if (i > 0) relax(k, k + width - 1, dd); }
    }
    for (let k = 0; k < data.length; k++) if (data[k] > 0 && data[k] < 9000 && dist[k] <= SHORE) data[k] = 0;
    return grid;
  }

  // Uncompressed float32 GeoTIFF (strips or tiles, either byte order).
  function parseTiff(buffer) {
    const view = new DataView(buffer), little = view.getUint16(0) === 0x4949;
    if (!little && view.getUint16(0) !== 0x4d4d) throw new Error('Not a TIFF');
    const u16 = p => view.getUint16(p, little), u32 = p => view.getUint32(p, little);
    const ifd = u32(4), count = u16(ifd), tags = {};
    for (let i = 0; i < count; i++) {
      const p = ifd + 2 + i * 12, tag = u16(p), type = u16(p + 2), n = u32(p + 4);
      const size = type === 3 ? 2 : type === 12 ? 8 : 4, at = n * size <= 4 ? p + 8 : u32(p + 8);
      const values = [];
      for (let k = 0; k < Math.min(n, 1e6); k++) values.push(type === 3 ? u16(at + k * 2) : type === 12 ? view.getFloat64(at + k * 8, little) : u32(at + k * 4));
      tags[tag] = values;
    }
    const width = tags[256][0], height = tags[257][0];
    // Where the grid really is: EMODnet snaps the requested box to its own
    // 1/960° cells and rescales, so the response can sit tens of metres
    // (over 100 m at z7) away from the box that was asked for.
    let box = null;
    const t = tags[34264], tie = tags[33922], scale = tags[33550];
    const [west, sx, north, sy] = t ? [t[3], t[0], t[7], -t[5]] : tie && scale ? [tie[3] - tie[0] * scale[0], scale[0], tie[4] + tie[1] * scale[1], scale[1]] : [];
    if (sx > 0 && sy > 0) {
      // GeoKey 1025 (raster type) 2: the transform names pixel centres.
      const keys = tags[34735] ?? [], at = keys.findIndex((k, i) => i >= 4 && i % 4 === 0 && k === 1025);
      const half = at >= 0 && keys[at + 3] === 2 ? .5 : 0;
      box = [west - half * sx, north + half * sy - height * sy, west - half * sx + width * sx, north + half * sy];
    }
    if ((tags[259]?.[0] ?? 1) !== 1) throw new Error('Compressed TIFF');
    if ((tags[258]?.[0] ?? 32) !== 32 || (tags[339]?.[0] ?? 3) !== 3) throw new Error('Not float32');
    const out = new Float32Array(width * height);
    const read = (offset, row, col, w, h, stride) => {
      for (let j = 0; j < h; j++) {
        if (row + j >= height) break;
        for (let i = 0; i < w; i++) {
          if (col + i >= width) continue;
          out[(row + j) * width + col + i] = view.getFloat32(offset + (j * stride + i) * 4, little);
        }
      }
    };
    if (tags[322]) {
      const tw = tags[322][0], th = tags[323][0], offsets = tags[324], across = Math.ceil(width / tw);
      offsets.forEach((offset, k) => read(offset, Math.floor(k / across) * th, (k % across) * tw, tw, th, tw));
    } else {
      const rows = tags[278]?.[0] ?? height, offsets = tags[273];
      offsets.forEach((offset, k) => read(offset, k * rows, 0, width, rows, width));
    }
    return { width, height, data: out, box };
  }

  // The tile's elevations (metres, SIZE × SIZE, rows by mercator latitude),
  // bilinear from EMODnet's grid (pixel centres, north row first).
  function resample(grid, req, z, x, y) {
    const { width, height, data } = grid, [w, s, e, n] = req.box;
    const out = new Float32Array(SIZE * SIZE), nz = 2 ** z;
    // Within a covered tile, zero is a valid sea-level sample, particularly
    // on tidal flats. Rejecting individual zeros cuts rectangular holes in
    // shallow water and makes the result depend on the tile's sampling zoom.
    const value = (i, j) => { const v = data[j * width + i]; return Number.isFinite(v) && v > -12000 && v < 9000 ? v : NaN; };
    for (let r = 0; r < SIZE; r++) {
      const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (r + .5) / SIZE) / nz))) / RAD;
      const fy = Math.min(height - 1.001, Math.max(0, (n - lat) / (n - s) * height - .5)), j = Math.floor(fy), v = fy - j;
      for (let c = 0; c < SIZE; c++) {
        const lon = (x + (c + .5) / SIZE) / nz * 360 - 180;
        const fx = Math.min(width - 1.001, Math.max(0, (lon - w) / (e - w) * width - .5)), i = Math.floor(fx), u = fx - i;
        const a = value(i, j), b = value(i + 1, j), c0 = value(i, j + 1), d = value(i + 1, j + 1);
        let h = (a * (1 - u) + b * u) * (1 - v) + (c0 * (1 - u) + d * u) * v;
        if (Number.isNaN(h)) {
          // At the edge of the data: the nearest valid corner, else nothing.
          const near = [[a, (1 - u) * (1 - v)], [b, u * (1 - v)], [c0, (1 - u) * v], [d, u * v]].filter(([q]) => !Number.isNaN(q)).sort((p, q) => q[1] - p[1]);
          h = near.length ? near[0][0] : NO_DATA;
        }
        out[r * SIZE + c] = h;
      }
    }
    return out;
  }

  // Depth (m below the sea, positive) → contour index; land → +1.
  function contourValue(h) {
    if (h > 0) return 1;
    const d = -h;
    for (let k = 1; k < LEVELS.length; k++) if (d <= LEVELS[k]) return -(k - 1 + (d - LEVELS[k - 1]) / (LEVELS[k] - LEVELS[k - 1]));
    return -(LEVELS.length - 1 + (d - LEVELS.at(-1)) / 1000);
  }

  // --- PNG (RGB, filter 0, zlib via CompressionStream) ---------------------------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (bytes, start, end) => { let c = 0xffffffff; for (let i = start; i < end; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  async function deflate(bytes) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  }
  function chunk(type, data) {
    const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
    view.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8); view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
    return out;
  }
  async function terrariumPng(heights, size = SIZE, transform = h => h) {
    const raw = new Uint8Array(size * (size * 3 + 1));
    for (let r = 0; r < size; r++) {
      raw[r * (size * 3 + 1)] = 0;
      for (let c = 0; c < size; c++) {
        const v = Math.max(0, Math.min(65535.99, transform(heights[r * size + c]) + 32768)), p = r * (size * 3 + 1) + 1 + c * 3;
        const whole = Math.floor(v);
        raw[p] = whole >> 8; raw[p + 1] = whole & 255; raw[p + 2] = Math.floor((v - whole) * 256);
      }
    }
    const header = new Uint8Array(13), hv = new DataView(header.buffer);
    hv.setUint32(0, size); hv.setUint32(4, size); header[8] = 8; header[9] = 2;
    const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', header), chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0))];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }

  // The elevations of tile z/x/y (Float32Array SIZE²), or null outside EMODnet.
  async function heights(z, x, y, fetchImpl = fetch) {
    if (z < MIN_ZOOM || z > MAX_ZOOM) return null;
    const req = request(z, x, y), response = await fetchImpl(req.url);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`EMODnet HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    if (new Uint8Array(buffer, 0, 2)[0] === 60) return null; // an HTML or XML error page
    const grid = parseTiff(buffer);
    // The WCS also uses all-zero responses outside coverage. Test the whole
    // response, rather than deleting sea-level samples inside covered tiles.
    if (!grid.data.some(h => Number.isFinite(h) && h !== 0 && h > -12000 && h < 9000)) return null;
    const box = grid.box ?? req.box;
    return resample(fillShore(grid, box), { box }, z, x, y);
  }
  // Quantised so that the PNGs compress (land is flat: the vector map draws
  // it): 1/8 m down to 50 m, then whole
  // metres (depth); 1/64 of a contour step (depthc).
  // Land is +1 m (not the no-data +100): the shading then fades out at the
  // coast within one cell instead of ending in steps.
  const quantDepth = h => h > 0 ? 1 : h > -50 ? Math.round(h * 8) / 8 : Math.round(h);
  const quantContour = h => Math.round(contourValue(h) * 64) / 64;
  const encode = (h, kind) => terrariumPng(h, SIZE, kind === 'depthc' ? quantContour : quantDepth);

  root.AquaDepth = Object.freeze({ REVISION, MIN_ZOOM, MAX_ZOOM, SIZE, LEVELS, NO_DATA, tileBounds, request, parseTiff, fillShore, resample, contourValue, terrariumPng, heights, encode });
})(typeof self !== 'undefined' ? self : globalThis);

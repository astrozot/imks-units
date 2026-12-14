// Land polygons for OpenMapTiles vector tiles, which only carry water.
// Aqua draws depth shading under the land, so the coast must be the vector
// map's own (EMODnet's ~115 m grid would spill over it). The service worker
// appends a layer "aqua_land" to each base tile: the tile square minus every
// water polygon, with islands (and lakes on islands, and so on) nested.
// It also adds "aqua_coast": shoreline lines without tile clipping edges.
// Classic script: loaded by the service worker (importScripts) and by tests.
(function (root) {
  'use strict';
  const LAYER = 'aqua_land', COAST = 'aqua_coast', WATER = 'water';
  const invalid = () => new Error('Invalid vector tile');

  function reader(bytes, start = 0, end = bytes.length) {
    let p = start;
    const varint = () => {
      let value = 0, scale = 1, byte;
      do { if (p >= end || scale > 2 ** 63) throw invalid(); byte = bytes[p++]; value += (byte & 127) * scale; scale *= 128; } while (byte & 128);
      return value;
    };
    return {
      get done() { return p >= end; }, varint,
      field() {
        const at = p, key = varint(), out = { field: Math.floor(key / 8), wire: key % 8, start: at };
        if (out.wire === 0) out.value = varint();
        else if (out.wire === 2) { const n = varint(); if (p + n > end) throw invalid(); out.from = p; p += n; out.to = p; }
        else if (out.wire === 1) p += 8;
        else if (out.wire === 5) p += 4;
        else throw invalid();
        if (p > end) throw invalid();
        out.end = p;
        return out;
      },
    };
  }
  function writer() {
    const chunks = []; let small = [], length = 0;
    const flush = () => { if (small.length) { chunks.push(Uint8Array.from(small)); small = []; } };
    const w = {
      varint(v) { do { let b = v % 128; v = Math.floor(v / 128); if (v) b |= 128; small.push(b); length++; } while (v); return w; },
      bytes(b) { flush(); chunks.push(b); length += b.length; return w; },
      done() { flush(); const out = new Uint8Array(length); let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; } return out; },
    };
    return w;
  }
  const message = (field, bytes) => writer().varint(field * 8 + 2).varint(bytes.length).bytes(bytes).done();
  const zigzag = v => v % 2 ? -(v + 1) / 2 : v / 2;
  const unzigzag = v => v < 0 ? -2 * v - 1 : 2 * v;
  const decoder = new TextDecoder();

  // The rings of every polygon in the named layer, and the layer's extent.
  function layerRings(bytes, name) {
    const top = reader(bytes);
    let found = false, extent = 4096;
    const rings = [];
    while (!top.done) {
      const f = top.field();
      if (f.field !== 3 || f.wire !== 2) continue;
      const r = reader(bytes, f.from, f.to), features = [];
      let layerName = null, ext = 4096;
      while (!r.done) {
        const g = r.field();
        if (g.field === 1 && g.wire === 2) layerName = decoder.decode(bytes.subarray(g.from, g.to));
        else if (g.field === 5 && g.wire === 0) ext = g.value;
        else if (g.field === 2 && g.wire === 2) features.push(g);
      }
      if (layerName !== name) continue;
      found = true; extent = ext;
      for (const g of features) {
        const fr = reader(bytes, g.from, g.to);
        let type = 0, geometry = null;
        while (!fr.done) {
          const h = fr.field();
          if (h.field === 3 && h.wire === 0) type = h.value;
          else if (h.field === 4 && h.wire === 2) geometry = [h.from, h.to];
        }
        if (type !== 3 || !geometry) continue;
        const gr = reader(bytes, geometry[0], geometry[1]);
        let x = 0, y = 0, ring = null;
        while (!gr.done) {
          const command = gr.varint(), id = command & 7, count = command >> 3;
          if (id === 7) { if (ring && ring.length >= 3) rings.push(ring); ring = null; continue; }
          if (id !== 1 && id !== 2) throw invalid();
          for (let i = 0; i < count; i++) {
            x += zigzag(gr.varint()); y += zigzag(gr.varint());
            if (id === 1) ring = [[x, y]]; else if (ring) ring.push([x, y]); else throw invalid();
          }
        }
      }
    }
    return { found, extent, rings };
  }

  const area = ring => { let s = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return s / 2; };
  function inside(x, y, ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  // Whether ring a lies inside ring b: most of a's probe points (edge
  // midpoints, nudged off shared boundaries) are inside b.
  function within(a, b, boxA, boxB) {
    if (boxA[0] < boxB[0] || boxA[1] < boxB[1] || boxA[2] > boxB[2] || boxA[3] > boxB[3]) return false;
    const step = Math.max(1, Math.floor(a.length / 7));
    let yes = 0, no = 0;
    for (let i = 0; i < a.length; i += step) {
      const p = a[i], q = a[(i + 1) % a.length];
      const x = (p[0] + q[0]) / 2 + 0.013, y = (p[1] + q[1]) / 2 + 0.017;
      if (inside(x, y, b)) yes++; else no++;
    }
    return yes > no;
  }
  const bbox = ring => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of ring) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; } return [a, b, c, d]; };

  // Land = square minus water. Each ring's parent is the smallest ring holding
  // it; depth alternates water (odd) and land (even), the square being depth 0.
  // Returns polygons as [outer, ...holes] with MVT winding (outer area > 0).
  function landPolygons(rings, extent) {
    const items = rings.map(ring => ({ ring, box: bbox(ring), size: Math.abs(area(ring)) })).filter(it => it.size > 0);
    let lo = -extent / 16, hi = extent * 17 / 16;
    for (const it of items) { lo = Math.min(lo, it.box[0] - 16, it.box[1] - 16); hi = Math.max(hi, it.box[2] + 16, it.box[3] + 16); }
    const square = [[lo, lo], [hi, lo], [hi, hi], [lo, hi]];
    // Larger rings first, so a parent is placed before its children.
    items.sort((a, b) => b.size - a.size);
    const placed = [];
    for (const it of items) {
      let parent = null;
      for (let i = placed.length - 1; i >= 0; i--) {
        const p = placed[i];
        if (p.size > it.size && within(it.ring, p.ring, it.box, p.box)) { parent = p; break; }
      }
      it.depth = parent ? parent.depth + 1 : 1;
      it.parent = parent;
      placed.push(it);
    }
    const oriented = (ring, positive) => (area(ring) > 0) === positive ? ring : ring.slice().reverse();
    const polygons = [{ outer: square, holes: [] }], byRing = new Map();
    for (const it of items) if (it.depth % 2 === 0) { const poly = { outer: oriented(it.ring, true), holes: [] }; byRing.set(it, poly); polygons.push(poly); }
    for (const it of items) if (it.depth % 2 === 1) (it.parent ? byRing.get(it.parent) : polygons[0]).holes.push(oriented(it.ring, false));
    return polygons.map(p => [p.outer, ...p.holes]);
  }

  function encodePolygons(polygons) {
    const w = writer(); let x = 0, y = 0;
    for (const rings of polygons) for (const ring of rings) {
      const pts = ring.map(([px, py]) => [Math.round(px), Math.round(py)]);
      w.varint(9).varint(unzigzag(pts[0][0] - x)).varint(unzigzag(pts[0][1] - y)); x = pts[0][0]; y = pts[0][1];
      w.varint(((pts.length - 1) << 3) | 2);
      for (let i = 1; i < pts.length; i++) { w.varint(unzigzag(pts[i][0] - x)).varint(unzigzag(pts[i][1] - y)); x = pts[i][0]; y = pts[i][1]; }
      w.varint(15);
    }
    return w.done();
  }

  // Keep the actual shoreline rings as lines, including island and lagoon
  // shores. MVT water polygons also contain artificial tile clipping edges;
  // these must never become shallow-water bands across open sea or lagoons.
  function coastLines(rings, extent) {
    const lines = [];
    for (const ring of rings) {
      let line = null;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        if ((a[0] <= 0 && b[0] <= 0) || (a[0] >= extent && b[0] >= extent)
          || (a[1] <= 0 && b[1] <= 0) || (a[1] >= extent && b[1] >= extent)) { line = null; continue; }
        if (!line) { line = [a]; lines.push(line); }
        line.push(b);
      }
    }
    return lines;
  }
  function encodeLines(lines) {
    const w = writer(); let x = 0, y = 0;
    for (const line of lines) {
      w.varint(9).varint(unzigzag(line[0][0] - x)).varint(unzigzag(line[0][1] - y));
      x = line[0][0]; y = line[0][1];
      w.varint(((line.length - 1) << 3) | 2);
      for (const [px, py] of line.slice(1)) { w.varint(unzigzag(px - x)).varint(unzigzag(py - y)); x = px; y = py; }
    }
    return w.done();
  }

  // The tile with land and shoreline layers appended (uncompressed MVT).
  function addLand(bytes, z = 14) {
    const { extent, rings } = layerRings(bytes, WATER);
    const polygons = landPolygons(rings, extent);
    const feature = writer().varint(3 * 8).varint(3).bytes(message(4, encodePolygons(polygons))).done();
    const layer = writer().varint(15 * 8).varint(2).bytes(message(1, new TextEncoder().encode(LAYER))).bytes(message(2, feature)).varint(5 * 8).varint(extent).done();
    const coast = writer().varint(15 * 8).varint(2).bytes(message(1, new TextEncoder().encode(COAST)));
    let index = 0;
    const widths = [];
    for (const ring of rings) {
      const lines = coastLines([ring], extent);
      if (!lines.length) continue;
      const box = bbox(ring);
      // Limit every ring's stroke to half its shorter span. Cap outer island
      // shores too: a wide stroke could otherwise reach across a small atoll
      // and cover its lagoon, even with a narrow stroke on the lagoon shore.
      // Width is in screen pixels at z10, independent of the source tile zoom.
      const width = Math.min(box[2] - box[0], box[3] - box[1]) / 2 * 512 / extent * 2 ** (10 - z);
      widths.push(width);
      const tags = writer().varint(0).varint(index++).done();
      const feature = writer().bytes(message(2, tags)).varint(3 * 8).varint(2).bytes(message(4, encodeLines(lines))).done();
      coast.bytes(message(2, feature));
    }
    coast.bytes(message(3, new TextEncoder().encode('coast_width')));
    for (const width of widths) {
      const value = new Uint8Array(9); value[0] = 3 * 8 + 1; // MVT double_value
      new DataView(value.buffer).setFloat64(1, width, true);
      coast.bytes(message(4, value));
    }
    const coastBytes = coast.varint(5 * 8).varint(extent).done();
    const a = message(3, layer), b = message(3, coastBytes), tail = new Uint8Array(a.length + b.length);
    tail.set(a); tail.set(b, a.length);
    const joined = new Uint8Array(bytes.length + tail.length);
    joined.set(bytes); joined.set(tail, bytes.length);
    return joined;
  }

  root.AquaLand = Object.freeze({ LAYER, COAST, addLand, layerRings, landPolygons, coastLines, area });
})(typeof self !== 'undefined' ? self : globalThis);

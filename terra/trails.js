// Signed hiking routes and trail difficulty, written onto the base map's own
// trails. OpenStreetMap route membership, sac_scale and via ferrata tags are
// missing from the OpenFreeMap tiles; Terra's trail cells (built by
// tools/trails) list the tagged ways by a few of their nodes, and tagTile cuts
// the base tile's transportation lines where those ways end and adds
// trail_rank, trail_sac, trail_vf, trail_refs and trail_off (official grade)
// to the pieces they cover.
// No second geometry: the routes are the base map's lines. Only via ferratas
// (highway=via_ferrata), which the base map leaves out, come as lines of their own. Optional: without a
// cell (outside the built area, offline without a saved area, a failed
// download) the map simply shows its usual trails.
// A plain script (no import/export) so the service worker can importScripts it;
// modules import it for its side effect and read globalThis.TerraTrails.
(() => {
  // Hosted by workers/trails-static. The version folder changes only when the
  // cell format or the attributes change, not on monthly rebuilds.
  const BASE = 'https://terra-trails.marco-lombardi.workers.dev/v3/';
  // One cell per z8 tile; base tiles z12-14 are tagged (MapLibre overzooms z14).
  const CELL_ZOOM = 8, MIN_ZOOM = 12, MAX_ZOOM = 14, MAX_CELL_BYTES = 8_000_000, MAX_PAYLOAD = 64_000_000;
  // Node coordinates are z14 tile units: 4096 per z14 tile, 2^26 around the world.
  const UNITS = 4096, TILE_SHIFT = 12;
  // Matching tolerance and the base tiles' clipping buffer, in units of the tile being tagged.
  const TOL = 1.5, BUFFER = 64;
  const LAYER = 'transportation', KEYS = ['trail_rank', 'trail_sac', 'trail_vf', 'trail_refs', 'trail_off'];
  // Official trail grades from regional authorities, matched to OSM ways when
  // the cells are built (tools/trails/official.mjs): trail_off is the index in
  // this list (0: none). Codes are never reused or reordered; new sources append.
  // `sac` places the grade on the T1–T6 scale for styling (solid up to T2,
  // dashed T3–T4, dotted T5–T6), `source` names the authority.
  // CAI scale (Italy): T tourist, E hiking, EE experienced hikers, EEA equipped.
  const cai = (prefix, source) => [
    { id: `${prefix}-t`, label: 'T · tourist path', sac: 1, source },
    { id: `${prefix}-e`, label: 'E · hiking trail', sac: 2, source },
    { id: `${prefix}-ee`, label: 'EE · for experienced hikers', sac: 3, source },
    { id: `${prefix}-eea`, label: 'EEA · equipped trail, via ferrata', sac: 5, source },
  ];
  const OFFICIAL = Object.freeze([null,
    { id: 'ch-wanderweg', label: 'Hiking trail (yellow signs)', sac: 1, source: 'swisstopo' },
    { id: 'ch-bergwanderweg', label: 'Mountain hiking trail (white-red-white)', sac: 3, source: 'swisstopo' },
    { id: 'ch-alpinwanderweg', label: 'Alpine hiking trail (white-blue-white)', sac: 5, source: 'swisstopo' },
    { id: 'vbg-wanderweg', label: 'Walking trail (yellow-white)', sac: 1, source: 'Land Vorarlberg' },
    { id: 'vbg-bergwanderweg', label: 'Mountain hiking trail (white-red-white)', sac: 3, source: 'Land Vorarlberg' },
    { id: 'vbg-alpinsteig', label: 'Alpine route (white-blue-white)', sac: 5, source: 'Land Vorarlberg' },
    ...cai('er', 'Regione Emilia-Romagna'),
    ...cai('sat', 'SAT Trentino'),
    ...cai('rel', 'Regione Lombardia'),
    // Norway: the DNT colour grades on signposts.
    { id: 'no-green', label: 'Green · easy', sac: 1, source: 'Kartverket' },
    { id: 'no-blue', label: 'Blue · moderate', sac: 2, source: 'Kartverket' },
    { id: 'no-red', label: 'Red · demanding', sac: 3, source: 'Kartverket' },
    { id: 'no-black', label: 'Black · expert', sac: 5, source: 'Kartverket' },
    // New Zealand: DOC track categories.
    { id: 'nz-short-walk', label: 'Short walk', sac: 1, source: 'DOC' },
    { id: 'nz-walking-track', label: 'Walking track', sac: 1, source: 'DOC' },
    { id: 'nz-great-walk', label: 'Great Walk', sac: 1, source: 'DOC' },
    { id: 'nz-easy-tramping', label: 'Easy tramping track', sac: 2, source: 'DOC' },
    { id: 'nz-tramping', label: 'Tramping track', sac: 3, source: 'DOC' },
    { id: 'nz-route', label: 'Route (unformed, for experienced trampers)', sac: 5, source: 'DOC' },
  ].map(o => o && Object.freeze(o)));
  // The official networks (built by tools/trails/official.mjs, keyed by its
  // source names): credits, the Layers hint and the map of data sources.
  const SOURCES = Object.freeze({
    switzerland: { name: 'swisstopo swissTLM3D hiking trails', area: 'Switzerland and Liechtenstein', credit: '© swisstopo', licence: 'open use with attribution', link: 'https://www.swisstopo.admin.ch/en/landscape-model-swisstlm3d' },
    vorarlberg: { name: 'Vorarlberg hiking network (VoGIS)', area: 'Vorarlberg', credit: '© Land Vorarlberg', licence: 'CC BY 4.0', link: 'https://vogis.cnv.at/' },
    'emilia-romagna': { name: 'Rete Escursionistica Emilia-Romagna', area: 'Emilia-Romagna', credit: '© Regione Emilia-Romagna', licence: 'CC BY 4.0', link: 'https://dati.emilia-romagna.it/dataset/r_emiro_2014-12-19t155500' },
    trentino: { name: 'SAT trail register', area: 'Trentino', credit: '© SAT – Società degli Alpinisti Tridentini', licence: 'ODbL 1.0', link: 'https://sentieri.sat.tn.it/' },
    lombardia: { name: 'Rete Escursionistica Lombarda (REL)', area: 'Lombardy', credit: '© Regione Lombardia', licence: 'CC BY 4.0', link: 'https://www.geoportale.regione.lombardia.it/' },
    norway: { name: 'Kartverket Tur- og friluftsruter', area: 'Norway (graded routes)', credit: '© Kartverket', licence: 'CC BY 4.0', link: 'https://www.kartverket.no/' },
    'new-zealand': { name: 'DOC Tracks', area: 'New Zealand conservation land', credit: 'DOC, © Crown', licence: 'CC BY 4.0', link: 'https://doc-deptconservation.opendata.arcgis.com/' },
  });

  const cellOf = (z, x, y) => ({ x: x >> (z - CELL_ZOOM), y: y >> (z - CELL_ZOOM) });
  const cellKey = (x, y) => `${CELL_ZOOM}/${x}/${y}`;
  const cellUrl = (x, y, base = BASE) => `${base}${x}-${y}.trw`;
  const hutsUrl = (x, y, base = BASE) => `${base}${x}-${y}.huts`;

  // z8 cells covering [west, south, east, north].
  function cellsFor(bounds) {
    const n = 2 ** CELL_ZOOM, clampY = v => Math.min(n - 1, Math.max(0, Math.floor(v)));
    const tx = lon => Math.floor((lon + 180) / 360 * n);
    const ty = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
    const cells = [];
    for (let y = clampY(ty(bounds[3])); y <= clampY(ty(bounds[1])); y++)
      for (let x = tx(bounds[0]); x <= tx(bounds[2]); x++) cells.push({ x: (x % n + n) % n, y, key: cellKey((x % n + n) % n, y) });
    return cells;
  }

  const gunzip = bytes => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const isGzip = bytes => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  const invalid = () => new Error('Invalid trail cell');

  // --- Protocol buffers ----------------------------------------------------------
  function reader(bytes, start = 0, end = bytes.length) {
    let p = start;
    const varint = () => {
      let value = 0, scale = 1, byte;
      do { if (p >= end || scale > 2 ** 49) throw invalid(); byte = bytes[p++]; value += (byte & 127) * scale; scale *= 128; } while (byte & 128);
      return value;
    };
    return {
      get pos() { return p; }, get done() { return p >= end; }, varint,
      skip(n) { if (n < 0 || p + n > end) throw invalid(); p += n; },
      // One field: { field, wire, start (of the tag), from/to (of a length-delimited value), value (varint) }.
      field() {
        const at = p, key = varint(), field = Math.floor(key / 8), wire = key % 8, out = { field, wire, start: at };
        if (wire === 0) out.value = varint();
        else if (wire === 2) { const n = varint(); out.from = p; this.skip(n); out.to = p; }
        else if (wire === 1) this.skip(8);
        else if (wire === 5) this.skip(4);
        else throw invalid();
        out.end = p;
        return out;
      },
    };
  }
  const zigzag = v => v % 2 ? -(v + 1) / 2 : v / 2;
  const unzigzag = v => v < 0 ? -2 * v - 1 : 2 * v;
  function writer() {
    const chunks = []; let small = [], length = 0;
    const flush = () => { if (small.length) { chunks.push(Uint8Array.from(small)); small = []; } };
    const w = {
      varint(v) { do { let byte = v % 128; v = Math.floor(v / 128); if (v) byte |= 128; small.push(byte); length++; } while (v); return w; },
      bytes(b) { flush(); chunks.push(b); length += b.length; return w; },
      done() { flush(); const out = new Uint8Array(length); let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; } return out; },
    };
    return w;
  }
  const message = (field, bytes) => writer().varint(field * 8 + 2).varint(bytes.length).bytes(bytes).done();

  // --- Trail cells -----------------------------------------------------------------
  // Cell file: gzip of "TRW3", varint strings count, strings (varint length + UTF-8),
  // varint way count, then per way: varint flags (rank | sac << 3 | vf << 6 |
  // two-node << 7), varint ref index + 1 (0: none), varint official grade
  // (OFFICIAL index, 0: none; absent in the older "TRW2"), and its points as zigzag
  // deltas from the previous point (x, y in z14 units): both ends; the node
  // next to each end unless the way has only two nodes; varint witness count
  // and each witness (one inner node per z14 tile the way crosses) with the node
  // after it. Then varint count of lines of their own (ways the base map lacks):
  // varint way index, varint name index + 1, varint node count, the nodes as
  // further deltas. A way is listed in every cell its points lie in or near.
  async function parseCell(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 10 || buffer.byteLength > MAX_CELL_BYTES) throw invalid();
    let bytes = new Uint8Array(buffer);
    if (!isGzip(bytes)) throw invalid();
    try { bytes = new Uint8Array(await gunzip(bytes)); } catch { throw invalid(); }
    // "TRW3", or "TRW2" (no official grades) in areas saved before it.
    if (bytes.length > MAX_PAYLOAD || bytes[0] !== 84 || bytes[1] !== 82 || bytes[2] !== 87 || (bytes[3] !== 50 && bytes[3] !== 51)) throw invalid();
    const graded = bytes[3] === 51;
    const r = reader(bytes, 4), decoder = new TextDecoder();
    const refCount = r.varint(), refs = [];
    if (refCount > bytes.length) throw invalid();
    for (let i = 0; i < refCount; i++) { const n = r.varint(), at = r.pos; r.skip(n); refs.push(decoder.decode(bytes.subarray(at, at + n))); }
    const count = r.varint();
    if (count > bytes.length / 4) throw invalid();
    const flags = new Uint8Array(count), ref = new Uint32Array(count), off = new Uint8Array(count), ends = new Int32Array(count * 4), seconds = new Int32Array(count * 4), witStart = new Uint32Array(count + 1), wit = [];
    let px = 0, py = 0;
    const point = () => { px += zigzag(r.varint()); py += zigzag(r.varint()); if (px < 0 || py < 0 || px >= 2 ** 26 || py >= 2 ** 26) throw invalid(); return [px, py]; };
    for (let i = 0; i < count; i++) {
      const f = r.varint(), k = r.varint();
      if (f > 255 || (f & 7) > 4 || ((f >> 3) & 7) > 6 || k > refs.length) throw invalid();
      flags[i] = f; ref[i] = k;
      if (graded) { const o = r.varint(); if (o >= OFFICIAL.length) throw invalid(); off[i] = o; }
      const a = point(), b = point();
      ends.set([...a, ...b], i * 4);
      if (f & 128) seconds.set([...b, ...a], i * 4);
      else seconds.set([...point(), ...point()], i * 4);
      const n = r.varint();
      if (n > bytes.length) throw invalid();
      witStart[i] = wit.length / 4;
      for (let j = 0; j < n; j++) wit.push(...point(), ...point());
    }
    witStart[count] = wit.length / 4;
    const lines = [];
    for (let k = r.varint(); k > 0; k--) {
      const way = r.varint(), name = r.varint(), n = r.varint();
      if (way >= count || name > refs.length || n < 2 || n > bytes.length) throw invalid();
      const pts = new Int32Array(n * 2); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < n; i++) { const [x, y] = point(); pts[i * 2] = x; pts[i * 2 + 1] = y; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      lines.push({ way, name: name ? refs[name - 1] : '', pts, box: [x0, y0, x1, y1] });
    }
    if (!r.done) throw invalid();
    // Ways by the z14 tiles their points lie in.
    const grid = new Map(), add = (x, y, i) => { const key = (x >> TILE_SHIFT) * 16384 + (y >> TILE_SHIFT), list = grid.get(key); if (!list) grid.set(key, [i]); else if (list.at(-1) !== i) list.push(i); };
    const witness = Int32Array.from(wit);
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < 4; j += 2) { add(ends[i * 4 + j], ends[i * 4 + j + 1], i); add(seconds[i * 4 + j], seconds[i * 4 + j + 1], i); }
      for (let j = witStart[i]; j < witStart[i + 1]; j++) add(witness[j * 4], witness[j * 4 + 1], i);
    }
    return { refs, flags, ref, off, ends, seconds, witStart, witness, grid, count, lines };
  }

  // --- Cutting and identifying ----------------------------------------------------------
  const segDist = (px, py, ax, ay, bx, by) => {
    const vx = bx - ax, vy = by - ay, l = vx * vx + vy * vy, t = l ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l)) : 0;
    return [Math.hypot(px - ax - t * vx, py - ay - t * vy), t];
  };
  const distTo = (x, y, pts) => { let best = Infinity; for (let i = 1; i < pts.length; i++) best = Math.min(best, segDist(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])[0]); return best; };

  // The cell's ways near tile z/x/y, in that tile's units.
  function candidates(cell, z, x, y) {
    const S = 2 ** (MAX_ZOOM - z), ox = x * UNITS * S, oy = y * UNITS * S, margin = (BUFFER + 4 * TOL) * S;
    const t0x = Math.floor((ox - margin) / UNITS), t1x = Math.floor((ox + UNITS * S + margin) / UNITS);
    const t0y = Math.floor((oy - margin) / UNITS), t1y = Math.floor((oy + UNITS * S + margin) / UNITS);
    const seen = new Set();
    for (let tx = t0x; tx <= t1x; tx++) for (let ty = t0y; ty <= t1y; ty++) for (const i of cell.grid.get(tx * 16384 + ty) || []) seen.add(i);
    const local = (gx, gy) => [(gx - ox) / S, (gy - oy) / S];
    const ways = [], ends = grid(), witnesses = grid(), own = [];
    for (const line of cell.lines) {
      const [x0, y0, x1, y1] = line.box;
      if (x1 < ox - margin || y1 < oy - margin || x0 > ox + UNITS * S + margin || y0 > oy + UNITS * S + margin) continue;
      const pts = []; for (let i = 0; i < line.pts.length; i += 2) pts.push(local(line.pts[i], line.pts[i + 1]));
      for (const part of clip(pts)) own.push({ way: { index: line.way }, name: line.name, part });
    }
    for (const i of seen) {
      const e = cell.ends, s = cell.seconds, w = { index: i, two: !!(cell.flags[i] & 128), ends: [local(e[i * 4], e[i * 4 + 1]), local(e[i * 4 + 2], e[i * 4 + 3])], seconds: [local(s[i * 4], s[i * 4 + 1]), local(s[i * 4 + 2], s[i * 4 + 3])] };
      ways.push(w); ends.add([...w.ends[0], w, 0]); ends.add([...w.ends[1], w, 1]);
      for (let j = cell.witStart[i]; j < cell.witStart[i + 1]; j++) { const v = cell.witness; witnesses.add([...local(v[j * 4], v[j * 4 + 1]), ...local(v[j * 4 + 2], v[j * 4 + 3]), w]); }
    }
    return { ways, ends, witnesses, own };
  }
  // A polyline cut to the tile and its buffer: the parts inside.
  function clip(pts) {
    const lo = -BUFFER, hi = UNITS + BUFFER, parts = [];
    let part = null;
    for (let i = 1; i < pts.length; i++) {
      let [ax, ay] = pts[i - 1], [bx, by] = pts[i], t0 = 0, t1 = 1;
      const dx = bx - ax, dy = by - ay;
      let inside = true;
      for (const [p, q] of [[-dx, ax - lo], [dx, hi - ax], [-dy, ay - lo], [dy, hi - ay]]) {
        if (p === 0) { if (q < 0) { inside = false; break; } continue; }
        const t = q / p;
        if (p < 0) { if (t > t1) { inside = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { inside = false; break; } if (t < t1) t1 = t; }
      }
      if (!inside) { part = null; continue; }
      const a = [ax + dx * t0, ay + dy * t0], b = [ax + dx * t1, ay + dy * t1];
      if (!part || t0 > 0) { part = [a]; parts.push(part); }
      part.push(b);
      if (t1 < 1) part = null;
    }
    return parts;
  }
  // Points bucketed by position (tile units), looked up along a segment.
  const BUCKET = 128;
  function grid() {
    const buckets = new Map(), key = (bx, by) => (bx + 64) * 4096 + by + 64;
    return {
      add(item) { const k = key(Math.floor(item[0] / BUCKET), Math.floor(item[1] / BUCKET)); const list = buckets.get(k); if (list) list.push(item); else buckets.set(k, [item]); },
      // Items within TOL of the box around segment a-b.
      *near(a, b) {
        const x0 = Math.floor((Math.min(a[0], b[0]) - TOL) / BUCKET), x1 = Math.floor((Math.max(a[0], b[0]) + TOL) / BUCKET);
        const y0 = Math.floor((Math.min(a[1], b[1]) - TOL) / BUCKET), y1 = Math.floor((Math.max(a[1], b[1]) + TOL) / BUCKET);
        for (let bx = x0; bx <= x1; bx++) for (let by = y0; by <= y1; by++) yield* buckets.get(key(bx, by)) || [];
      },
    };
  }

  // Splits one line at the ways' ends; returns its pieces with the way each
  // belongs to (or null).
  function tagLine(line, near) {
    // Each way end within TOL of the line cuts it once, on the first segment it is near.
    const cuts = [], used = new Set();
    for (let i = 1; i < line.length; i++) for (const end of near.ends.near(line[i - 1], line[i])) {
      if (used.has(end)) continue;
      const [d, t] = segDist(end[0], end[1], line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]);
      if (d <= TOL) { cuts.push(i - 1 + t); used.add(end); }
    }
    const last = line.length - 1, positions = [0, ...cuts.filter(c => c > 1e-6 && c < last - 1e-6).sort((a, b) => a - b), last];
    const at = c => { const i = Math.min(Math.floor(c), last - 1), t = c - i; return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t]; };
    const pieces = [];
    for (let k = 1; k < positions.length; k++) {
      if (positions[k] - positions[k - 1] < 1e-9) continue;
      const pts = [at(positions[k - 1])];
      for (let i = Math.ceil(positions[k - 1] + 1e-9); i < positions[k]; i++) pts.push(line[i]);
      pts.push(at(positions[k]));
      pieces.push({ pts, way: identify(pts, near) });
    }
    // A way continues across cuts that are not its own ends (side trails ending on it).
    const isEnd = (w, [x, y]) => w.ends.some(([ex, ey]) => Math.hypot(ex - x, ey - y) <= TOL);
    for (let pass = 0; pass < 2; pass++) for (let k = 0; k < pieces.length; k++) {
      const piece = pieces[k]; if (!piece.way) continue;
      for (const [j, q] of [[k + 1, piece.pts.at(-1)], [k - 1, piece.pts[0]]]) { const next = pieces[j]; if (next && !next.way && !isEnd(piece.way, q)) next.way = piece.way; }
    }
    return pieces;
  }
  const outside = (x, y) => x < -BUFFER + 2 * TOL || y < -BUFFER + 2 * TOL || x > UNITS + BUFFER - 2 * TOL || y > UNITS + BUFFER - 2 * TOL;
  function identify(pts, near) {
    // An inner node of the way on the piece, with the node after it (so a crossing does not count).
    for (let i = 1; i < pts.length; i++) for (const [wx, wy, nx, ny, way] of near.witnesses.near(pts[i - 1], pts[i])) {
      if (segDist(wx, wy, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])[0] > TOL) continue;
      if (outside(nx, ny) || distTo(nx, ny, pts) <= TOL) return way;
    }
    // Otherwise a way that ends where the piece starts or ends and leaves along it.
    const first = pts[0], last = pts.at(-1);
    for (const [ex, ey, way, end] of [...near.ends.near(first, first), ...near.ends.near(last, last)]) {
      const atFirst = Math.hypot(ex - first[0], ey - first[1]) <= TOL, atLast = Math.hypot(ex - last[0], ey - last[1]) <= TOL;
      if (!atFirst && !atLast) continue;
      const [sx, sy] = way.seconds[end];
      if (way.two) { const other = atFirst ? last : first; if (Math.hypot(sx - other[0], sy - other[1]) <= TOL) return way; }
      else if (Math.hypot(sx - ex, sy - ey) > TOL && distTo(sx, sy, pts) <= TOL) return way;
    }
    return null;
  }

  // --- Vector tiles ----------------------------------------------------------------------
  function decodeGeometry(geometry) {
    const r = reader(geometry), lines = [];
    let x = 0, y = 0, line = null;
    while (!r.done) {
      const command = r.varint(), id = command & 7, count = command >> 3;
      if (id === 7) continue;
      if (id !== 1 && id !== 2) throw invalid();
      for (let i = 0; i < count; i++) {
        x += zigzag(r.varint()); y += zigzag(r.varint());
        if (id === 1) { line = [[x, y]]; lines.push(line); } else if (line) line.push([x, y]); else throw invalid();
      }
    }
    return lines;
  }
  function encodeGeometry(parts) {
    const w = writer(); let x = 0, y = 0;
    for (const part of parts) {
      part.forEach(([px, py], i) => {
        if (i === 0) w.varint(9); else if (i === 1) w.varint(((part.length - 1) << 3) | 2);
        w.varint(unzigzag(px - x)).varint(unzigzag(py - y)); x = px; y = py;
      });
    }
    return w.done();
  }
  // Integer points without repeats; null when fewer than two remain.
  const clean = pts => { const out = []; for (const [x, y] of pts) { const p = [Math.round(x), Math.round(y)]; if (!out.length || out.at(-1)[0] !== p[0] || out.at(-1)[1] !== p[1]) out.push(p); } return out.length > 1 ? out : null; };

  // Returns the tile (uncompressed MVT bytes) with trail attributes on the
  // transportation lines that carry tagged ways, or null when nothing changes.
  function tagTile(bytes, z, x, y, cell) {
    if (z < MIN_ZOOM || z > MAX_ZOOM || !cell?.count) return null;
    const near = candidates(cell, z, x, y);
    if (!near.ways.length && !near.own.length) return null;
    const top = reader(bytes), layers = [];
    let target = null;
    while (!top.done) {
      const f = top.field();
      layers.push(f);
      if (f.field === 3 && f.wire === 2 && !target) {
        const r = reader(bytes, f.from, f.to);
        while (!r.done) { const g = r.field(); if (g.field === 1 && g.wire === 2 && new TextDecoder().decode(bytes.subarray(g.from, g.to)) === LAYER) { target = f; break; } }
      }
    }
    if (!target && !near.own.length) return null;
    // The layer's parts: keys, values and features; anything else is copied
    // (a tile without the layer gets a new one for the via ferratas).
    const r = target ? reader(bytes, target.from, target.to) : reader(new Uint8Array(0)), keys = [], values = [], features = [], other = [];
    if (!target) other.push(writer().varint(15 * 8).varint(2).done(), message(1, new TextEncoder().encode(LAYER)), writer().varint(5 * 8).varint(UNITS).done());
    while (!r.done) {
      const g = r.field();
      if (g.field === 3 && g.wire === 2) keys.push(new TextDecoder().decode(bytes.subarray(g.from, g.to)));
      else if (g.field === 4 && g.wire === 2) values.push(bytes.subarray(g.start, g.end));
      else if (g.field === 2 && g.wire === 2) features.push(g);
      else other.push(bytes.subarray(g.start, g.end));
    }
    const keyIndex = name => { let i = keys.indexOf(name); if (i < 0) i = keys.push(name) - 1; return i; };
    const valueCache = new Map(), newValues = [];
    const valueIndex = value => {
      const id = typeof value === 'number' ? `n${value}` : `s${value}`;
      if (!valueCache.has(id)) {
        const encoded = typeof value === 'number' ? writer().varint(5 * 8).varint(value).done() : message(1, new TextEncoder().encode(value));
        newValues.push(message(4, encoded)); valueCache.set(id, values.length + newValues.length - 1);
      }
      return valueCache.get(id);
    };
    const trailTags = way => {
      const i = way.index, f = cell.flags[i], k = cell.ref[i], tags = [keyIndex(KEYS[0]), valueIndex(f & 7), keyIndex(KEYS[1]), valueIndex((f >> 3) & 7), keyIndex(KEYS[2]), valueIndex((f >> 6) & 1)];
      if (k) tags.push(keyIndex(KEYS[3]), valueIndex(cell.refs[k - 1]));
      if (cell.off[i]) tags.push(keyIndex(KEYS[4]), valueIndex(cell.off[i]));
      return tags;
    };
    let changed = false;
    const out = [];
    for (const g of features) {
      const fr = reader(bytes, g.from, g.to);
      let id = null, type = 0, tags = null, geometry = null;
      while (!fr.done) {
        const h = fr.field();
        if (h.field === 1 && h.wire === 0) id = h.value;
        else if (h.field === 2 && h.wire === 2) { tags = []; const tr = reader(bytes, h.from, h.to); while (!tr.done) tags.push(tr.varint()); }
        else if (h.field === 3 && h.wire === 0) type = h.value;
        else if (h.field === 4 && h.wire === 2) geometry = bytes.subarray(h.from, h.to);
      }
      if (type !== 2 || !geometry) { out.push(bytes.subarray(g.start, g.end)); continue; }
      // Pieces grouped by the way they belong to (same attributes: one feature).
      const groups = new Map();
      let any = false;
      for (const line of decodeGeometry(geometry)) {
        if (line.length < 2) continue;
        let run = null, runKey = null, runWay = null;
        const close = () => { const pts = run && clean(run); if (pts) { if (!groups.has(runKey)) groups.set(runKey, { way: runWay, parts: [] }); groups.get(runKey).parts.push(pts); } };
        for (const piece of tagLine(line, near)) {
          const key = piece.way ? `${cell.flags[piece.way.index]}:${cell.ref[piece.way.index]}:${cell.off[piece.way.index]}` : '';
          if (piece.way) any = true;
          if (run && key === runKey) run.push(...piece.pts.slice(1));
          else { close(); run = piece.pts.slice(); runKey = key; runWay = piece.way; }
        }
        close();
      }
      if (!any) { out.push(bytes.subarray(g.start, g.end)); continue; }
      changed = true;
      for (const { way, parts } of groups.values()) {
        const w = writer();
        if (id !== null) w.varint(8).varint(id);
        const all = [...(tags || []), ...(way ? trailTags(way) : [])], packed = writer();
        for (const v of all) packed.varint(v);
        w.bytes(message(2, packed.done())).varint(3 * 8).varint(2).bytes(message(4, encodeGeometry(parts)));
        out.push(message(2, w.done()));
      }
    }
    // Via ferratas: not on the base map, so drawn from their own nodes.
    for (const { way, name, part } of near.own) {
      const pts = clean(part); if (!pts) continue;
      const tags = [keyIndex('class'), valueIndex('path'), keyIndex('subclass'), valueIndex('via_ferrata'), ...(name ? [keyIndex('name'), valueIndex(name)] : []), ...trailTags(way)];
      const w = writer(), packed = writer();
      for (const v of tags) packed.varint(v);
      w.bytes(message(2, packed.done())).varint(3 * 8).varint(2).bytes(message(4, encodeGeometry([pts])));
      out.push(message(2, w.done())); changed = true;
    }
    if (!changed) return null;
    const layer = writer();
    for (const part of other) layer.bytes(part);
    for (const k of keys) layer.bytes(message(3, new TextEncoder().encode(k)));
    for (const v of values) layer.bytes(v);
    for (const v of newValues) layer.bytes(v);
    for (const f of out) layer.bytes(f);
    const tile = writer();
    for (const f of layers) tile.bytes(f === target ? message(3, layer.done()) : bytes.subarray(f.start, f.end));
    if (!target) tile.bytes(message(3, layer.done()));
    return tile.done();
  }

  // --- Huts and bivouacs ------------------------------------------------------------------
  // The base map shows huts only from z12-14 (by its own POI ranks), too late to
  // see where one could walk to. Terra's hut files (one per z8 cell, built with
  // the trail cells) add every alpine hut, bivouac and basic hut to the base
  // tiles' poi layer from z9, by priority: staffed huts first, bivouacs and
  // unstaffed huts from z10, basic shelters from z12. They carry
  // terra_hut (the kind, 1-3) and replace the base map's own copy of the same hut.
  const HUT_KINDS = Object.freeze([null, 'alpine_hut', 'wilderness_hut', 'basic_hut']);
  const HUT_MIN_ZOOM = Object.freeze([Infinity, 9, 10, 12]);
  const HUT_FIRST_ZOOM = 9, POI = 'poi', MAX_HUT_BYTES = 2_000_000;
  // The base map's hut features this close (z14 units, about 40 m) to one of ours are the same hut.
  const HUT_SAME = 100, HUT_TWINS = new Set(['alpine_hut', 'wilderness_hut', 'shelter']);
  const invalidHuts = () => new Error('Invalid hut file');
  // Hut file: gzip of "TRH2", varint count, then per hut: varint kind (1-3),
  // varint elevation (0 unknown, else zigzag metres + 1), varint name length
  // and UTF-8 name, varint length and UTF-8 phone numbers (separated by ";"),
  // and its position (x, y in z14 units) as zigzag deltas from
  // the previous hut. "TRH1" (areas saved before) has no phone numbers.
  async function parseHuts(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 10 || buffer.byteLength > MAX_HUT_BYTES) throw invalidHuts();
    let bytes = new Uint8Array(buffer);
    if (!isGzip(bytes)) throw invalidHuts();
    try { bytes = new Uint8Array(await gunzip(bytes)); } catch { throw invalidHuts(); }
    if (bytes.length > MAX_PAYLOAD || bytes[0] !== 84 || bytes[1] !== 82 || bytes[2] !== 72 || (bytes[3] !== 49 && bytes[3] !== 50)) throw invalidHuts();
    const decoder = new TextDecoder(), huts = [], phones = bytes[3] === 50;
    try {
      const r = reader(bytes, 4), count = r.varint();
      if (count > bytes.length / 4) throw invalidHuts();
      let x = 0, y = 0;
      for (let i = 0; i < count; i++) {
        const kind = r.varint(), ele = r.varint(), n = r.varint(), at = r.pos;
        if (kind < 1 || kind > 3) throw invalidHuts();
        r.skip(n);
        let phone = '';
        if (phones) { const m = r.varint(), from = r.pos; r.skip(m); phone = decoder.decode(bytes.subarray(from, from + m)); }
        x += zigzag(r.varint()); y += zigzag(r.varint());
        if (x < 0 || y < 0 || x >= 2 ** 26 || y >= 2 ** 26) throw invalidHuts();
        huts.push({ kind, ele: ele ? zigzag(ele - 1) : null, name: decoder.decode(bytes.subarray(at, at + n)), phone, x, y });
      }
      if (!r.done) throw invalidHuts();
    } catch { throw invalidHuts(); }
    return { huts, count: huts.length, phones };
  }

  // Returns the tile (uncompressed MVT bytes) with the huts shown at zoom z
  // added to its poi layer, and the base map's copies of them left out; null
  // when nothing changes.
  function addHuts(bytes, z, x, y, file) {
    if (z < HUT_FIRST_ZOOM || !file?.count) return null;
    const S = 2 ** (MAX_ZOOM - z), ox = x * UNITS * S, oy = y * UNITS * S;
    const shown = [];
    for (const hut of file.huts) {
      if (z < HUT_MIN_ZOOM[hut.kind]) continue;
      const lx = (hut.x - ox) / S, ly = (hut.y - oy) / S;
      if (lx >= -BUFFER && ly >= -BUFFER && lx <= UNITS + BUFFER && ly <= UNITS + BUFFER) shown.push({ ...hut, lx: Math.round(lx), ly: Math.round(ly) });
    }
    if (!shown.length) return null;
    const decoder = new TextDecoder(), top = reader(bytes), layers = [];
    let target = null;
    while (!top.done) {
      const f = top.field();
      layers.push(f);
      if (f.field === 3 && f.wire === 2 && !target) {
        const r = reader(bytes, f.from, f.to);
        while (!r.done) { const g = r.field(); if (g.field === 1 && g.wire === 2 && decoder.decode(bytes.subarray(g.from, g.to)) === POI) { target = f; break; } }
      }
    }
    const r = target ? reader(bytes, target.from, target.to) : reader(new Uint8Array(0)), keys = [], values = [], features = [], other = [];
    if (!target) other.push(writer().varint(15 * 8).varint(2).done(), message(1, new TextEncoder().encode(POI)), writer().varint(5 * 8).varint(UNITS).done());
    while (!r.done) {
      const g = r.field();
      if (g.field === 3 && g.wire === 2) keys.push(decoder.decode(bytes.subarray(g.from, g.to)));
      else if (g.field === 4 && g.wire === 2) values.push(bytes.subarray(g.start, g.end));
      else if (g.field === 2 && g.wire === 2) features.push(g);
      else other.push(bytes.subarray(g.start, g.end));
    }
    // A string value of the layer (null for numbers and the like).
    const text = i => {
      const v = values[i]; if (!v) return null;
      const outer = reader(v).field(), inner = reader(v, outer.from, outer.to).field();
      return inner.field === 1 && inner.wire === 2 ? decoder.decode(v.subarray(inner.from, inner.to)) : null;
    };
    const subclassKey = keys.indexOf('subclass'), near = HUT_SAME / S;
    const out = [];
    for (const g of features) {
      if (subclassKey >= 0) {
        const fr = reader(bytes, g.from, g.to);
        let tags = null, geometry = null;
        while (!fr.done) {
          const h = fr.field();
          if (h.field === 2 && h.wire === 2) { tags = []; const tr = reader(bytes, h.from, h.to); while (!tr.done) tags.push(tr.varint()); }
          else if (h.field === 4 && h.wire === 2) geometry = bytes.subarray(h.from, h.to);
        }
        let subclass = null;
        for (let i = 0; tags && i < tags.length; i += 2) if (tags[i] === subclassKey) subclass = text(tags[i + 1]);
        if (HUT_TWINS.has(subclass) && geometry) {
          const [[point] = []] = decodeGeometry(geometry);
          if (point && shown.some(h => Math.hypot(h.lx - point[0], h.ly - point[1]) <= near)) continue;
        }
      }
      out.push(bytes.subarray(g.start, g.end));
    }
    const keyIndex = name => { let i = keys.indexOf(name); if (i < 0) i = keys.push(name) - 1; return i; };
    const valueCache = new Map(), newValues = [];
    const valueIndex = value => {
      const id = typeof value === 'number' ? `n${value}` : `s${value}`;
      if (!valueCache.has(id)) {
        // Numbers as sint (zigzag): elevations can be below sea level.
        const encoded = typeof value === 'number' ? writer().varint(6 * 8).varint(unzigzag(value)).done() : message(1, new TextEncoder().encode(value));
        newValues.push(message(4, encoded)); valueCache.set(id, values.length + newValues.length - 1);
      }
      return valueCache.get(id);
    };
    for (const hut of shown) {
      const kind = HUT_KINDS[hut.kind], subclass = hut.kind === 3 ? 'shelter' : kind;
      const tags = [keyIndex('class'), valueIndex(subclass), keyIndex('subclass'), valueIndex(subclass), keyIndex('terra_hut'), valueIndex(hut.kind)];
      if (hut.kind === 3) tags.push(keyIndex('shelter_type'), valueIndex('basic_hut'));
      if (hut.name) tags.push(keyIndex('name'), valueIndex(hut.name));
      if (hut.ele !== null) tags.push(keyIndex('ele'), valueIndex(hut.ele));
      const packed = writer(); for (const v of tags) packed.varint(v);
      const geometry = writer().varint(9).varint(unzigzag(hut.lx)).varint(unzigzag(hut.ly)).done();
      out.push(message(2, writer().bytes(message(2, packed.done())).varint(3 * 8).varint(1).bytes(message(4, geometry)).done()));
    }
    const layer = writer();
    for (const part of other) layer.bytes(part);
    for (const k of keys) layer.bytes(message(3, new TextEncoder().encode(k)));
    for (const v of values) layer.bytes(v);
    for (const v of newValues) layer.bytes(v);
    for (const f of out) layer.bytes(f);
    const tile = writer();
    for (const f of layers) tile.bytes(f === target ? message(3, layer.done()) : bytes.subarray(f.start, f.end));
    if (!target) tile.bytes(message(3, layer.done()));
    return tile.done();
  }

  globalThis.TerraTrails = Object.freeze({ BASE, OFFICIAL, SOURCES, CELL_ZOOM, MIN_ZOOM, MAX_ZOOM, MAX_CELL_BYTES, KEYS, cellOf, cellKey, cellUrl, cellsFor, parseCell, tagTile, gunzip, isGzip,
    HUT_KINDS, HUT_MIN_ZOOM, HUT_FIRST_ZOOM, MAX_HUT_BYTES, hutsUrl, parseHuts, addHuts });
})();

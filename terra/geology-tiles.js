// Geological map tiles, put together by the service worker, in two styles:
// 'maps' (each survey's own map and colours) and 'rocks' (one rock-type
// palette everywhere, see ROCKS). Each national map is clipped to its
// country's outline (aerial-coverage.js), Macrostrat underneath
// where a tile reaches beyond them. The national services draw beyond their
// borders (swisstopo's atlas sheets paint "unmapped" white over Italy, ISPRA's
// sheets reach into Ticino, BRGM paints white outside France), so outlines,
// not rectangles, decide. A plain script (no import/export) so the service
// worker can importScripts it; the page imports it for globalThis.TerraGeology.
(() => {
  const SIZE = 512; // pixels per 256-px map tile: sharp on phone screens
  const EXPORT = base => b => `${base}/export?bbox=${b}&bboxSR=3857&imageSR=3857&size=${SIZE},${SIZE}&format=png32&transparent=true&f=image`;

  // --- Rock types: one palette for every map. Each survey's own legend is
  // sorted into these classes; ISPRA and GeoSphere draw them in these colours
  // (ArcGIS dynamicLayers), swisstopo's lithology map is recoloured pixel by
  // pixel, Macrostrat's vector tiles are styled by the map (style.js).
  const ROCKS = [
    { id: 'carbonate', label: 'Limestone & dolomite', color: '#8ec1e6' },
    { id: 'fine', label: 'Marl, shale & flysch', color: '#c2d692' },
    { id: 'clastic', label: 'Sandstone & conglomerate', color: '#e7c983' },
    { id: 'plutonic', label: 'Granite & other plutonic rocks', color: '#e57f9c' },
    { id: 'volcanic', label: 'Volcanic rocks', color: '#f0843f' },
    { id: 'metamorphic', label: 'Gneiss, schist & phyllite', color: '#b8a5e3' },
    { id: 'mafic', label: 'Greenstone, serpentinite & amphibolite', color: '#4fa37e' },
    { id: 'loose', label: 'Moraine, scree & alluvium', color: '#f3eed3' },
    { id: 'ice', label: 'Glacier', color: '#f7fbfd' },
    { id: 'other', label: 'Built-up and other', color: '#d0d0d0' },
  ];
  const ROCK = Object.fromEntries(ROCKS.map(r => [r.id, r]));
  const expand = groups => Object.fromEntries(Object.entries(groups).flatMap(([rock, keys]) => keys.split(' ').map(k => [k.replace(/_/g, ' '), rock])));
  // ISPRA, Carta litologica 1:100,000 (cod_lito).
  const IT_LITHOLOGY = expand({
    carbonate: 'A1 A2 A3 A15', fine: 'A4 A6 A7 A10 A11 A12 C1', clastic: 'A5 A8 A9 A14', loose: 'A13 B1 B3 B4 B5 B6 B7',
    volcanic: 'C2 D1 D2 D3 D4 D5 D6 D7 D8', plutonic: 'E1 E2 E3', metamorphic: 'F1 F2 G1 G2 G3 G4 G5 H1', mafic: 'F3 F4 F5', ice: 'N1', other: 'N2 N3',
  });
  // ISPRA, geological map 1:500,000, zoomed out, by rock code and unit type
  // ("LITHO1,LITHOUNIT"). The code alone misleads: "foidolite" is the Latium
  // volcanoes' lavas and ignimbrites, "anortosite" the Dolomites' Triassic
  // volcanics, "basalto" in metamorphic units the ophiolites; so each entry
  // was checked against the unit descriptions (FORMATION_1).
  const IT_500K = expand({
    carbonate: 'calcare,Sedimentary dolomia,Sedimentary materiale_sedimentario,Sedimentary',
    fine: 'evaporite,Sedimentary argilla,Sedimentary marna,Sedimentary argillite,Sedimentary roccia_modificata_o_trasformata,Sedimentary',
    clastic: 'roccia_detritica,Sedimentary conglomerato,Sedimentary arenaria,Sedimentary',
    loose: 'diamicton,Unconsolidated sabbia,Sedimentary materiale_non_consolidato,Sedimentary materiale_non_consolidato,Unconsolidated',
    volcanic: 'andesite,Igneous anortosite,Igneous basalto,Igneous dacite,Igneous foidolite,Igneous fonolite,Igneous riolite,Igneous trachite,Igneous',
    plutonic: 'diorite,Metamorphic granito,Metamorphic monzonite,Metamorphic sienite,Metamorphic tonalite,Metamorphic',
    mafic: 'basalto,Metamorphic eclogite,Metamorphic gabbro,Metamorphic peridotite,Metamorphic serpentinite,Metamorphic',
    metamorphic: 'fillade,Metamorphic gneiss,Metamorphic granofels,Metamorphic migmatite,Metamorphic migmatite,Sedimentary scisto,Metamorphic scisto,Sedimentary',
    ice: 'non_definito,Lake_and_Ice',
  });
  // GeoSphere Austria 1:500,000, by legend row (L_SORT).
  const AT_500K = Object.fromEntries(Object.entries(expand({
    ice: '010', loose: '020', clastic: '030 040 080 340 360 380 430 610', carbonate: '050 170 350 370 400 410 460 600 620', fine: '180 190 440',
    volcanic: '060 070 390 470 480 640', plutonic: '090 490 570 580 590', mafic: '130 160 200 230 330 520 540',
    metamorphic: '100 110 120 140 150 210 220 240 250 260 270 280 290 300 310 320 420 450 500 510 530 550 560 630',
  })).map(([row, rock]) => [`500.00${row}`, rock]));
  // swisstopo, Lithological map 1:500,000: legend colour → rock.
  const CH_COLORS = {
    '#ffff99': 'loose', '#ccffcc': 'loose', '#e0e0e0': 'loose', '#66ff66': 'fine', '#99cc66': 'clastic', '#996633': 'clastic',
    '#cc9966': 'fine', '#6699cc': 'carbonate', '#00ff99': 'carbonate', '#006633': 'fine', '#66cc66': 'fine', '#ff6600': 'plutonic',
    '#993333': 'volcanic', '#ff6699': 'volcanic', '#669999': 'metamorphic', '#00cccc': 'metamorphic', '#ff9933': 'metamorphic',
    '#ffcc66': 'metamorphic', '#ff66ff': 'metamorphic', '#ff6666': 'metamorphic', '#663366': 'mafic', '#cc99cc': 'mafic',
    '#660000': 'mafic', '#ccffff': null, '#ffffff': 'ice', '#c8c8c8': 'ice',
  };
  const rgba = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(255);
  // An ArcGIS dynamicLayers parameter drawing `layer` in rock colours by
  // `field` ("A,B": two fields, values joined by a comma).
  const dynamic = (layer, field, table) => encodeURIComponent(JSON.stringify([{ id: layer, source: { type: 'mapLayer', mapLayerId: layer }, drawingInfo: { showLabels: false, renderer: {
    type: 'uniqueValue', ...Object.fromEntries(field.split(',').map((f, i) => [`field${i + 1}`, f])), fieldDelimiter: ',',
    uniqueValueInfos: Object.entries(table).filter(([, rock]) => rock).map(([value, rock]) => ({ value, symbol: { type: 'esriSFS', style: 'esriSFSSolid', color: rgba(ROCK[rock].color), outline: null } })) } } }]));
  const IT_LITHOLOGY_LAYERS = dynamic(0, 'cod_lito', IT_LITHOLOGY), IT_500K_LAYERS = dynamic(15, 'LITHO1,LITHOUNIT', IT_500K), AT_LAYERS = dynamic(1, 'L_SORT', AT_500K);
  // Nearest legend colour → rock colour, for swisstopo's (antialiased) tiles.
  const CH_PALETTE = Object.entries(CH_COLORS).map(([hex, rock]) => ({ from: rgba(hex), to: rock ? rgba(ROCK[rock].color) : [0, 0, 0, 0] }));
  function recolour(context) {
    const image = context.getImageData(0, 0, SIZE, SIZE), d = image.data;
    let last = -1, lastTo = null;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) { d[i + 3] = 0; continue; }
      const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      if (key !== last) {
        let best = Infinity;
        for (const p of CH_PALETTE) { const e = (p.from[0] - d[i]) ** 2 + (p.from[1] - d[i + 1]) ** 2 + (p.from[2] - d[i + 2]) ** 2; if (e < best) { best = e; lastTo = p.to; } }
        last = key;
      }
      d[i] = lastTo[0]; d[i + 1] = lastTo[1]; d[i + 2] = lastTo[2]; d[i + 3] = lastTo[3];
    }
    context.putImageData(image, 0, 0);
  }
  const ISPRA = 'https://sinacloud.isprambiente.it/arcgisgeo/rest/services/geo';
  // The rock-type maps, in their countries; Macrostrat (vector) elsewhere.
  // ISPRA's lithological layer shows from ~1:1,000,000 (z9) to 1:10,000 (z14).
  const ROCK_MAPS = [
    { id: 'at', name: 'GeoSphere Austria', bbox: b => `${EXPORT('https://gis.geosphere.at/maps/rest/services/geologie/karte_500/MapServer')(b)}&dynamicLayers=${AT_LAYERS}` },
    { id: 'it', name: 'ISPRA', bbox: (b, z) => z >= 9 ? `${EXPORT(`${ISPRA}/SGI_ISPRA_Litologica100k_1/MapServer`)(b)}&dynamicLayers=${IT_LITHOLOGY_LAYERS}` : `${EXPORT(`${ISPRA}/SGI_ISPRA_geologia100K/MapServer`)(b)}&dynamicLayers=${IT_500K_LAYERS}` },
    // Valid to 1:100,000: deeper tiles are enlarged (sharp edges, then recoloured).
    { id: 'ch', name: 'swisstopo', xyz: (z, x, y) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.geologie-geotechnik-gk500-lithologie_hauptgruppen/default/current/3857/${z}/${x}/${y}.png`, pixels: 256, maxZoom: 12, recolour: true },
  ];
  // Drawn in this order; outlines do not overlap, so only Macrostrat (first) is covered.
  const MAPS = [
    { id: 'macrostrat', name: 'Macrostrat', xyz: (z, x, y) => `https://tiles.macrostrat.org/carto/${z}/${x}/${y}.png`, pixels: 512, maxZoom: 13 },
    // Its small-scale maps (Africa, Europe 1:5M…) stop at z8: drawn first, enlarged.
    { id: 'macrostrat-coarse', name: 'Macrostrat', xyz: (z, x, y) => `https://tiles.macrostrat.org/carto/${z}/${x}/${y}.png`, pixels: 512, maxZoom: 8 },
    { id: 'fr', name: 'BRGM', bbox: b => `https://geoservices.brgm.fr/geologie?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=GEOLOGIE&STYLES=&CRS=EPSG:3857&BBOX=${b}&WIDTH=${SIZE}&HEIGHT=${SIZE}&FORMAT=image/png&TRANSPARENT=true` },
    { id: 'at', name: 'GeoSphere Austria', bbox: EXPORT('https://gis.geosphere.at/maps/rest/services/geologie/karte_500/MapServer') },
    // Faults (13) over the 1:100,000 units (14, from ~z11) over the 1:500,000 units (15).
    { id: 'it', name: 'ISPRA', bbox: b => `${EXPORT('https://sinacloud.isprambiente.it/arcgisgeo/rest/services/geo/SGI_ISPRA_geologia100K/MapServer')(b)}&layers=show:13,14,15` },
    // Zoomed out the 1:500,000 map; from z11 GeoCover (the 1:25,000 atlas),
    // whose pastel colours are strengthened a little to sit with the others.
    { id: 'ch', name: 'swisstopo', xyz: (z, x, y, tileZ) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.geologie-${tileZ <= 10 ? 'geologische_karte' : 'geocover'}/default/current/3857/${z}/${x}/${y}.png`,
      pixels: 256, maxZoom: 16, filter: tileZ => tileZ <= 10 ? 'none' : 'saturate(1.45)' },
  ];
  const MERCATOR = 20037508.342789244;
  const lonX = (lon, n) => (lon + 180) / 360 * n;
  const latY = (lat, n) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
  const tileBox = (z, x, y) => { const n = 2 ** z, lat = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) * 180 / Math.PI; return [x / n * 360 - 180, lat(y + 1), (x + 1) / n * 360 - 180, lat(y)]; };
  const mercatorBox = (z, x, y) => { const s = 2 * MERCATOR / 2 ** z; return [-MERCATOR + x * s, MERCATOR - (y + 1) * s, -MERCATOR + (x + 1) * s, MERCATOR - y * s].map(v => v.toFixed(2)).join(','); };

  const areas = new Map();
  const prepared = (style = 'maps') => areas.get(style) || areas.set(style, (style === 'rocks' ? ROCK_MAPS : MAPS.filter(m => !m.id.startsWith('macrostrat'))).map(map => {
    const rings = globalThis.TERRA_AERIAL_COVERAGE?.[map.id] || [], box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of rings) for (let i = 0; i < r.length; i += 2) { box[0] = Math.min(box[0], r[i]); box[1] = Math.min(box[1], r[i + 1]); box[2] = Math.max(box[2], r[i]); box[3] = Math.max(box[3], r[i + 1]); }
    return { map, rings, box };
  })).get(style);
  function inside(rings, lon, lat) {
    let hit = false;
    for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if ((r[i + 1] > lat) !== (r[j + 1] > lat) && lon < (r[j] - r[i]) * (lat - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit;
    }
    return hit;
  }
  // Does an outline edge pass through the box [w, s, e, n]?
  function edgeIn(rings, [w, s, e, n]) {
    const clip = (ax, ay, bx, by) => { // Liang–Barsky: does the segment meet the box?
      let t0 = 0, t1 = 1;
      const dx = bx - ax, dy = by - ay;
      for (const [p, q] of [[-dx, ax - w], [dx, e - ax], [-dy, ay - s], [dy, n - ay]]) {
        if (p === 0) { if (q < 0) return false; continue; }
        const t = q / p;
        if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
      }
      return true;
    };
    for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (clip(r[j], r[j + 1], r[i], r[i + 1])) return true;
    return false;
  }
  // The maps a tile needs: [{ map, whole }] — `whole` when the tile lies
  // entirely inside that country (then nothing else is drawn). Survey maps
  // put Macrostrat under border tiles; rock types leave that to the vector layer.
  const planCache = new Map();
  function plan(z, x, y, style = 'maps') {
    const key = `${style}/${z}/${x}/${y}`;
    let found = planCache.get(key);
    if (found) return found;
    const b = tileBox(z, x, y), [w, s, e, n] = b;
    found = [];
    for (const { map, rings, box } of prepared(style)) {
      if (e < box[0] || w > box[2] || n < box[1] || s > box[3]) continue;
      const crossed = edgeIn(rings, b);
      if (!crossed && inside(rings, (w + e) / 2, (s + n) / 2)) { found = [{ map, whole: true }]; break; }
      if (crossed) found.push({ map, whole: false });
    }
    if (style === 'maps' && !found.some(p => p.whole)) found.unshift({ map: MAPS[0], whole: false }, ...(z > 8 ? [{ map: MAPS[1], whole: false, under: true }] : []));
    // The coarse copy goes first (underneath).
    found.sort((a, b) => !!b.under - !!a.under);
    if (planCache.size > 20000) planCache.clear();
    planCache.set(key, found);
    return found;
  }
  // The national map at a place (credit line, rock queries), or Macrostrat.
  function mapAt(lat, lon, style = 'maps') {
    for (const { map, rings, box } of prepared(style)) if (lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3] && inside(rings, lon, lat)) return map;
    return MAPS[0];
  }

  // Long requests (dynamicLayers with ISPRA's 48 lithology codes are ~9 KB)
  // go as a POST form: the servers refuse URLs that long; ArcGIS accepts both.
  const request = url => {
    if (url.length < 4000) return url;
    const target = new URL(url), body = new URLSearchParams(target.search);
    target.search = '';
    return new Request(target.href, { method: 'POST', body });
  };
  const bitmap = async (get, url) => {
    const image = await get(url);
    return image && image.data.byteLength ? createImageBitmap(new Blob([image.data], { type: image.type || 'image/png' })) : null;
  };
  // Draw `map` over the whole canvas for tile z/x/y. XYZ sources come from
  // their tiles at z+1 (sharper) or, past their deepest zoom, a part of an
  // ancestor, enlarged.
  async function drawMap(context, map, z, x, y, get) {
    if (map.bbox) {
      const image = await bitmap(get, request(map.bbox(mercatorBox(z, x, y), z)));
      if (!image) return false;
      context.drawImage(image, 0, 0, SIZE, SIZE); image.close?.();
      return true;
    }
    const level = Math.min(map.maxZoom, z + Math.max(0, Math.round(Math.log2(SIZE / map.pixels)))), jobs = [];
    if (level >= z) {
      const k = 2 ** (level - z), step = SIZE / k;
      for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) jobs.push(bitmap(get, map.xyz(level, x * k + i, y * k + j, z)).then(image => image && [image, i * step, j * step, step, step, 0, 0, map.pixels, map.pixels]));
    } else {
      const d = z - level, k = 2 ** d, part = map.pixels / k;
      jobs.push(bitmap(get, map.xyz(level, x >> d, y >> d, z)).then(image => image && [image, 0, 0, SIZE, SIZE, (x % k) * part, (y % k) * part, part, part]));
    }
    const drawn = await Promise.all(jobs.map(job => job.catch(() => null)));
    context.filter = map.filter?.(z) || 'none';
    for (const item of drawn) if (item) { const [image, dx, dy, dw, dh, sx, sy, sw, sh] = item; context.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh); image.close?.(); }
    return drawn.length > 0 && drawn.every(Boolean);
  }
  function clipTo(context, rings, z, x, y) {
    const n = 2 ** z, path = new Path2D();
    for (const r of rings) {
      for (let i = 0; i < r.length; i += 2) {
        const px = (lonX(r[i], n) - x) * SIZE, py = (latY(r[i + 1], n) - y) * SIZE;
        if (i) path.lineTo(px, py); else path.moveTo(px, py);
      }
      path.closePath();
    }
    context.clip(path, 'evenodd');
  }
  // → { data, type, complete } or null when nothing could be drawn.
  // get(url) → { data, type } or null (missing); it may throw (failed).
  async function renderTile(z, x, y, get, style = 'maps') {
    const canvas = new OffscreenCanvas(SIZE, SIZE), context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    let any = false, complete = true;
    for (const { map, whole } of plan(z, x, y, style)) {
      let ok = false, layer = null;
      try {
        if (map.recolour) {
          // Legend colours must stay exact: no smoothing, then recolour.
          layer = new OffscreenCanvas(SIZE, SIZE);
          const c = layer.getContext('2d');
          c.imageSmoothingEnabled = false;
          ok = await drawMap(c, map, z, x, y, get);
          if (ok) recolour(c);
        }
        context.save();
        if (!whole && !map.id.startsWith('macrostrat')) clipTo(context, prepared(style).find(a => a.map === map).rings, z, x, y);
        if (layer) { if (ok) context.drawImage(layer, 0, 0); } else ok = await drawMap(context, map, z, x, y, get);
      } catch { ok = false; }
      context.restore();
      any ||= ok; if (map.id !== 'macrostrat-coarse') complete &&= ok;
    }
    if (!any) return null;
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: .9 });
    return { data: new Uint8Array(await blob.arrayBuffer()), type: blob.type, complete };
  }
  // MapLibre colour for Macrostrat's vector units ('units' layer): Quaternary
  // sediments by age, then the lithology class and type, then rock words.
  const words = list => ['any', ...list.map(w => ['in', w, ['downcase', ['concat', ['coalesce', ['get', 'lith'], ''], ' ', ['coalesce', ['get', 'name'], '']]]])];
  const QUATERNARY = ['Holocene', 'Pleistocene', 'Late Pleistocene', 'Middle Pleistocene', 'Early Pleistocene', 'Quaternary', 'Calabrian', 'Gelasian', 'Tarantian', 'Chibanian', 'Ionian', 'Greenlandian', 'Northgrippian', 'Meghalayan'];
  const kind = ['get', 'lith_class1'], type = ['get', 'lith_type1'];
  const MACROSTRAT_ROCK = ['case',
    words(['ice, snow', 'glacier', 'gletscher', 'firn']), 'ice',
    words(['water', 'gewässer', 'gewasser']), 'none',
    ['all', ['!=', kind, 'igneous'], ['!=', kind, 'metamorphic'], ['in', ['coalesce', ['get', 'b_int'], ''], ['literal', QUATERNARY]]], 'loose',
    ['all', ['!', words(['stone', 'conglomerat', 'shale', 'breccia'])], words(['moraine', 'alluvi', 'scree', 'landslide', 'diamicton', 'unconsolidated', 'regolith', 'peat', 'gravel', 'lockergestein'])], 'loose',
    words(['serpentin', 'ophiolit', 'greenstone', 'greenschist', 'amphibolit', 'gabbro', 'peridotit', 'ultrabas', 'ultramafic', 'metabasalt', 'metagabbro', 'prasinit']), 'mafic',
    ['==', kind, 'igneous'], ['case', ['==', type, 'volcanic'], 'volcanic', words(['volcan', 'rhyolit', 'andesit', 'basalt', 'dacit', 'tuff', 'trachyt', 'ignimbrit', 'phonolit']), 'volcanic', ['in', type, ['literal', ['metamorphic', 'metaigneous']]], 'metamorphic', 'plutonic'],
    ['==', kind, 'metamorphic'], 'metamorphic',
    ['==', type, 'carbonate'], 'carbonate',
    ['in', type, ['literal', ['evaporite', 'chemical']]], 'fine',
    ['in', type, ['literal', ['organic', 'regolith']]], 'loose',
    ['==', kind, 'sedimentary'], ['case', words(['sandstone', 'conglomerat', 'breccia', 'greywacke', 'arkose']), 'clastic', words(['shale', 'clay', 'mud', 'silt', 'marl', 'flysch', 'argill', 'pelit']), 'fine', 'clastic'],
    words(['metagranit', 'metamorph', 'gneis', 'schist']), 'metamorphic',
    words(['hypabyssal', 'granit']), 'plutonic',
    words(['melange']), 'fine',
    'other'];
  const MACROSTRAT_COLOR = ['match', MACROSTRAT_ROCK, ...ROCKS.flatMap(r => [r.id, r.color]), 'rgba(0,0,0,0)'];
  globalThis.TerraGeology = { MAPS, ROCK_MAPS, ROCKS, IT_LITHOLOGY, IT_500K, AT_500K, CH_COLORS, MACROSTRAT_ROCK, MACROSTRAT_COLOR, plan, mapAt, renderTile, inside };
})();

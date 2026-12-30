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
  // The colours were chosen to stay apart, also for colour-blind eyes.
  const ROCKS = [
    { id: 'limestone', label: 'Limestone & mixed carbonates', color: '#c2def5' },
    { id: 'dolomite', label: 'Dolomite', color: '#477ee5' },
    { id: 'evaporite', label: 'Gypsum & other evaporites', color: '#ce4aaf' },
    { id: 'fine', label: 'Marl, shale & flysch', color: '#a7bd70' },
    { id: 'clastic', label: 'Sandstone & conglomerate', color: '#e3cc84' },
    { id: 'plutonic', label: 'Granite & other plutonic rocks', color: '#e9849b' },
    { id: 'volcanic', label: 'Volcanic rocks', color: '#f26a0f' },
    { id: 'gneiss', label: 'Gneiss & migmatite', color: '#9761cd' },
    { id: 'schist', label: 'Schist & phyllite', color: '#c8b0e9' },
    { id: 'marble', label: 'Marble & quartzite', color: '#9e6a65' },
    { id: 'mafic', label: 'Greenstone, serpentinite & amphibolite', color: '#379e6d' },
    { id: 'loose', label: 'Moraine, scree & alluvium', color: '#eee9d3' },
    { id: 'ice', label: 'Glacier', color: '#f6fcfd' },
    { id: 'other', label: 'Built-up and other', color: '#c8c8c8' },
  ];
  // One kind highlighted, the rest greyed: its colour made stronger, as the pale
  // ones (limestone, moraine, ice) would not stand out from the grey.
  const FADED = '#dcdedb';
  function strong(id) {
    if (id === 'other') return '#5f6462';
    const [r, g, b] = [1, 3, 5].map(i => parseInt(ROCK[id].color.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4), a = .75 * .46;
    return `#${[0, 8, 4].map(n => { const k = (n + h / 30) % 12; return Math.round(255 * (.46 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join('')}`;
  }
  // Raised when colours, classes or corrections change: kept and saved tiles carry it.
  const PALETTE = 2;
  const ROCK = Object.fromEntries(ROCKS.map(r => [r.id, r]));
  const expand = groups => Object.fromEntries(Object.entries(groups).flatMap(([rock, keys]) => keys.split(' ').map(k => [k.replace(/_/g, ' '), rock])));
  // ISPRA, Carta litologica 1:100,000 (cod_lito).
  const IT_LITHOLOGY = expand({
    limestone: 'A1 A3 A15', dolomite: 'A2', evaporite: 'A12', fine: 'A4 A6 A7 A10 A11 C1', clastic: 'A5 A8 A9 A14', loose: 'A13 B1 B3 B4 B5 B6 B7',
    volcanic: 'C2 D1 D2 D3 D4 D5 D6 D7 D8', plutonic: 'E1 E2 E3', gneiss: 'F2 G5', schist: 'F1 G1 H1', marble: 'G2 G3 G4', mafic: 'F3 F4 F5', ice: 'N1', other: 'N2 N3',
  });
  // ISPRA, geological map 1:500,000, zoomed out, by rock code and unit type
  // ("LITHO1,LITHOUNIT"). The code alone misleads: "foidolite" is the Latium
  // volcanoes' lavas and ignimbrites, "anortosite" the Dolomites' Triassic
  // volcanics, "basalto" in metamorphic units the ophiolites; so each entry
  // was checked against the unit descriptions (FORMATION_1).
  const IT_500K = expand({
    limestone: 'calcare,Sedimentary materiale_sedimentario,Sedimentary', dolomite: 'dolomia,Sedimentary', evaporite: 'evaporite,Sedimentary',
    fine: 'argilla,Sedimentary marna,Sedimentary argillite,Sedimentary roccia_modificata_o_trasformata,Sedimentary',
    clastic: 'roccia_detritica,Sedimentary conglomerato,Sedimentary arenaria,Sedimentary',
    loose: 'diamicton,Unconsolidated sabbia,Sedimentary materiale_non_consolidato,Sedimentary materiale_non_consolidato,Unconsolidated',
    volcanic: 'andesite,Igneous anortosite,Igneous basalto,Igneous dacite,Igneous foidolite,Igneous fonolite,Igneous riolite,Igneous trachite,Igneous',
    plutonic: 'diorite,Metamorphic granito,Metamorphic monzonite,Metamorphic sienite,Metamorphic tonalite,Metamorphic',
    mafic: 'basalto,Metamorphic eclogite,Metamorphic gabbro,Metamorphic peridotite,Metamorphic serpentinite,Metamorphic',
    gneiss: 'gneiss,Metamorphic granofels,Metamorphic migmatite,Metamorphic migmatite,Sedimentary', schist: 'fillade,Metamorphic scisto,Metamorphic scisto,Sedimentary',
    ice: 'non_definito,Lake_and_Ice',
  });
  // GeoSphere Austria 1:500,000, by legend row (L_SORT). Its carbonates are
  // mostly not told apart, so dolomite shows there as limestone; 280 is the
  // Hochstegen marble.
  const AT_500K = Object.fromEntries(Object.entries(expand({
    ice: '010', loose: '020', clastic: '030 040 080 340 360 380 430 610', limestone: '050 170 350 370 400 410 460 600 620', fine: '180 190 440',
    volcanic: '060 070 390 470 480 640', plutonic: '090 490 570 580 590', mafic: '130 160 200 230 330 520 540',
    gneiss: '100 110 120 150 300 320 500 510 550 560', schist: '210 220 240 250 260 270 290 310 420 450 630', marble: '140 280 530',
  })).map(([row, rock]) => [`500.00${row}`, rock]));
  // swisstopo, Lithological map 1:500,000: legend colour → rock ("mica
  // schists, gneiss", #ff66ff, goes with gneiss; clay with evaporites, #66cc66, with clay).
  const CH_COLORS = {
    '#ffff99': 'loose', '#ccffcc': 'loose', '#e0e0e0': 'loose', '#66ff66': 'fine', '#99cc66': 'clastic', '#996633': 'clastic',
    '#cc9966': 'fine', '#6699cc': 'limestone', '#00ff99': 'dolomite', '#006633': 'fine', '#66cc66': 'fine', '#ff6600': 'plutonic',
    '#993333': 'volcanic', '#ff6699': 'volcanic', '#669999': 'schist', '#00cccc': 'marble', '#ff9933': 'marble',
    '#ffcc66': 'schist', '#ff66ff': 'gneiss', '#ff6666': 'gneiss', '#663366': 'mafic', '#cc99cc': 'mafic',
    '#660000': 'mafic', '#ccffff': null, '#ffffff': 'ice', '#c8c8c8': 'ice',
  };
  const rgba = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(255);
  // An ArcGIS dynamicLayers parameter drawing `layer` in rock colours by
  // `field` ("A,B": two fields, values joined by a comma).
  const dynamic = (layer, field, table) => encodeURIComponent(JSON.stringify([{ id: layer, source: { type: 'mapLayer', mapLayerId: layer }, drawingInfo: { showLabels: false, renderer: {
    type: 'uniqueValue', ...Object.fromEntries(field.split(',').map((f, i) => [`field${i + 1}`, f])), fieldDelimiter: ',',
    uniqueValueInfos: Object.entries(table).filter(([, rock]) => rock).map(([value, rock]) => ({ value, symbol: { type: 'esriSFS', style: 'esriSFSSolid', color: rgba(ROCK[rock].color), outline: null } })) } } }]));
  // Basalts and tuffs between Riva and Monte Baldo that ISPRA's data call by
  // the names of rocks of the Adamello (see MISNAMED in geology.js), which left
  // a north-south seam at the sheet's edge (10.952° E): drawn on top as
  // volcanic. By number and name, so if ISPRA renumbers them nothing changes.
  const MISNAMED = { box: [10.7, 45.66, 10.955, 46.01], ids: '39003,51590,51593,51597,51614,54425,54599,54974,54982,55040,55063,55085,55128,55255,55260,55291,55322,55350,55407,55467,55558,55561,55583,55586,55613,55630,55639,55642,55648,55650,55651,55662,55663,55671,55673,55687,55689,55731,55740,55750,55777,55814,55834,55835,55841,55851,55852,55857,55867,55878,55925,55932,56020,56043,56084' };
  const VOLCANIC_FIX = encodeURIComponent(JSON.stringify([{ id: 100, source: { type: 'mapLayer', mapLayerId: 0 }, definitionExpression: `nome_ulf IN ('granodioriti','dioriti e gabbrodioriti') AND SHAPE.fid IN (${MISNAMED.ids})`,
    drawingInfo: { showLabels: false, renderer: { type: 'simple', symbol: { type: 'esriSFS', style: 'esriSFSSolid', color: rgba(ROCK.volcanic.color), outline: null } } } }]).slice(0, -1) + ',');
  const corrected = (z, x, y) => { const [w, s, e, n] = tileBox(z, x, y), b = MISNAMED.box; return z >= 9 && w < b[2] && e > b[0] && s < b[3] && n > b[1]; };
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
  // A rock-type tile (its image) with one kind highlighted. Each pixel is taken
  // for the nearest colour of the palette (kept tiles are compressed).
  async function highlight(blob, id) {
    const bitmap = await createImageBitmap(blob), canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0); bitmap.close?.();
    const image = context.getImageData(0, 0, canvas.width, canvas.height), d = image.data, palette = ROCKS.map(r => ({ id: r.id, c: rgba(r.color) })), on = rgba(strong(id)), off = rgba(FADED), known = new Map();
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      let to = known.get(key);
      if (!to) {
        let best = Infinity, nearest = null;
        for (const p of palette) { const e = (p.c[0] - d[i]) ** 2 + (p.c[1] - d[i + 1]) ** 2 + (p.c[2] - d[i + 2]) ** 2; if (e < best) { best = e; nearest = p.id; } }
        known.set(key, to = nearest === id ? on : off);
      }
      d[i] = to[0]; d[i + 1] = to[1]; d[i + 2] = to[2];
    }
    context.putImageData(image, 0, 0);
    return canvas.convertToBlob({ type: 'image/png' });
  }
  const ISPRA = 'https://sinacloud.isprambiente.it/arcgisgeo/rest/services/geo';
  // The rock-type maps, in their countries; Macrostrat (vector) elsewhere.
  // ISPRA's lithological layer shows from ~1:1,000,000 (z9) to 1:10,000 (z14).
  const ROCK_MAPS = [
    { id: 'at', name: 'GeoSphere Austria', bbox: b => `${EXPORT('https://gis.geosphere.at/maps/rest/services/geologie/karte_500/MapServer')(b)}&dynamicLayers=${AT_LAYERS}` },
    { id: 'it', name: 'ISPRA', bbox: (b, z, fix) => z >= 9 ? `${EXPORT(`${ISPRA}/SGI_ISPRA_Litologica100k_1/MapServer`)(b)}&dynamicLayers=${fix ? VOLCANIC_FIX + IT_LITHOLOGY_LAYERS.slice(3) : IT_LITHOLOGY_LAYERS}` : `${EXPORT(`${ISPRA}/SGI_ISPRA_geologia100K/MapServer`)(b)}&dynamicLayers=${IT_500K_LAYERS}` },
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
  // Macrostrat's units as vectors, filled in rock colours (MACROSTRAT_ROCK),
  // for the panorama's rock-type colours ('rocks-full' tiles): there no map
  // draws them. Its small-scale maps stop at z8, as above.
  const UNITS = 'https://tiles.macrostrat.org/carto';
  const UNIT_MAPS = [
    { id: 'macrostrat-units-coarse', name: 'Macrostrat', mvt: (z, x, y) => `${UNITS}/${z}/${x}/${y}.mvt`, maxZoom: 8 },
    { id: 'macrostrat-units', name: 'Macrostrat', mvt: (z, x, y) => `${UNITS}/${z}/${x}/${y}.mvt`, maxZoom: 12 },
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
  // The national maps of a style ('rocks-full': the rock-type maps).
  const outlines = style => prepared(style === 'maps' ? 'maps' : 'rocks');
  // The maps a tile needs: [{ map, whole }] — `whole` when the tile lies
  // entirely inside that country (then nothing else is drawn). Survey maps
  // put Macrostrat under border tiles; rock types leave that to the map's
  // vector layer, except in 'rocks-full' tiles (the panorama's), which
  // draw its units themselves.
  const planCache = new Map();
  function plan(z, x, y, style = 'maps') {
    const key = `${style}/${z}/${x}/${y}`;
    let found = planCache.get(key);
    if (found) return found;
    const b = tileBox(z, x, y), [w, s, e, n] = b;
    found = [];
    for (const { map, rings, box } of outlines(style)) {
      if (e < box[0] || w > box[2] || n < box[1] || s > box[3]) continue;
      const crossed = edgeIn(rings, b);
      if (!crossed && inside(rings, (w + e) / 2, (s + n) / 2)) { found = [{ map, whole: true }]; break; }
      if (crossed) found.push({ map, whole: false });
    }
    if (style === 'maps' && !found.some(p => p.whole)) found.unshift({ map: MAPS[0], whole: false }, ...(z > 8 ? [{ map: MAPS[1], whole: false, under: true }] : []));
    if (style === 'rocks-full' && !found.some(p => p.whole)) found.unshift({ map: UNIT_MAPS[1], whole: false }, ...(z > 8 ? [{ map: UNIT_MAPS[0], whole: false, under: true }] : []));
    // The coarse copy goes first (underneath).
    found.sort((a, b) => !!b.under - !!a.under);
    if (planCache.size > 20000) planCache.clear();
    planCache.set(key, found);
    return found;
  }
  // What the map asks for a tile, for offline areas: kinds of file, and the
  // names of the surveys in them. BRGM's scanned sheets (France) carry no clear
  // licence to keep copies, so tiles with them are left out.
  function savedKinds(z, x, y) {
    const rocks = z <= 14 ? plan(z, x, y, 'rocks') : [], maps = plan(z, x, y, 'maps'), kinds = [];
    if (rocks.length) kinds.push('rocks');
    if (z <= 12 && !rocks.some(p => p.whole)) kinds.push('macrostrat');
    if (!maps.some(p => p.map.id === 'fr')) kinds.push('geology');
    return { kinds, sources: [...new Set([...rocks, ...(kinds.includes('geology') ? maps : [])].map(p => p.map.name).concat(kinds.includes('macrostrat') ? ['Macrostrat'] : []))] };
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
    if (map.mvt) return drawUnits(context, map, z, x, y, get);
    if (map.bbox) {
      const image = await bitmap(get, request(map.bbox(mercatorBox(z, x, y), z, corrected(z, x, y))));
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
  // --- Mapbox vector tiles: just enough to read a layer's features, their
  // properties and geometry (rings in tile units). → { name: { extent,
  // features: [{ type, properties, geometry }] } }
  function decodeTile(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), utf8 = new TextDecoder();
    let pos = 0;
    const varint = () => { let v = 0, m = 1, b; do { b = bytes[pos++]; v += (b & 127) * m; m *= 128; } while (b & 128 && pos < bytes.length); return v; };
    const skip = wire => { if (wire === 0) varint(); else if (wire === 1) pos += 8; else if (wire === 2) pos += varint(); else if (wire === 5) pos += 4; else throw new Error('Unsupported vector tile'); };
    // Calls field(tag, wire) for each field up to `end`; it reads or returns false to skip.
    const fields = (end, field) => { while (pos < end) { const key = varint(), tag = Math.floor(key / 8), wire = key & 7; if (field(tag, wire) === false) skip(wire); } pos = end; };
    const string = () => { const end = until(), s = utf8.decode(bytes.subarray(pos, end)); pos = end; return s; };
    // The end of a length-delimited field (its length read first).
    const until = () => { const n = varint(); return pos + n; };
    const packed = () => { const end = until(), out = []; while (pos < end) out.push(varint()); return out; };
    const zigzag = n => n % 2 ? -(n + 1) / 2 : n / 2;
    const value = () => {
      let v = null;
      fields(until(), (tag, wire) => {
        if (tag === 1 && wire === 2) v = string();
        else if (tag === 2 && wire === 5) { v = view.getFloat32(pos, true); pos += 4; }
        else if (tag === 3 && wire === 1) { v = view.getFloat64(pos, true); pos += 8; }
        else if ((tag === 4 || tag === 5) && wire === 0) v = varint();
        else if (tag === 6 && wire === 0) v = zigzag(varint());
        else if (tag === 7 && wire === 0) v = !!varint();
        else return false;
      });
      return v;
    };
    const layers = {};
    fields(bytes.length, (tag, wire) => {
      if (tag !== 3 || wire !== 2) return false;
      const layer = { name: '', extent: 4096, keys: [], values: [], raw: [] };
      fields(until(), (t, w) => {
        if (t === 1 && w === 2) layer.name = string();
        else if (t === 3 && w === 2) layer.keys.push(string());
        else if (t === 4 && w === 2) layer.values.push(value());
        else if (t === 5 && w === 0) layer.extent = varint();
        else if (t === 2 && w === 2) {
          const feature = { type: 0, tags: [], geometry: [] };
          fields(until(), (ft, fw) => {
            if (ft === 2 && fw === 2) feature.tags = packed();
            else if (ft === 3 && fw === 0) feature.type = varint();
            else if (ft === 4 && fw === 2) feature.geometry = packed();
            else return false;
          });
          layer.raw.push(feature);
        } else return false;
      });
      layers[layer.name] = { extent: layer.extent, features: layer.raw.map(f => {
        const properties = {};
        for (let i = 0; i + 1 < f.tags.length; i += 2) properties[layer.keys[f.tags[i]]] = layer.values[f.tags[i + 1]];
        return { type: f.type, properties, geometry: geometryRings(f.geometry) };
      }) };
    });
    return layers;
  }
  // MoveTo / LineTo / ClosePath commands → rings of [x, y, x, y…].
  function geometryRings(commands) {
    const rings = [], zig = n => (n >>> 1) ^ -(n & 1);
    let x = 0, y = 0, ring = null;
    for (let i = 0; i < commands.length;) {
      const command = commands[i++], id = command & 7, count = command >>> 3;
      if (id === 7) { if (ring) rings.push(ring); ring = null; continue; }
      if (id !== 1 && id !== 2) break;
      for (let k = 0; k < count && i + 1 < commands.length; k++) {
        x += zig(commands[i++]); y += zig(commands[i++]);
        if (id === 1 || !ring) { if (ring) rings.push(ring); ring = [x, y]; } else ring.push(x, y);
      }
    }
    if (ring) rings.push(ring);
    return rings;
  }
  // The MapLibre expressions MACROSTRAT_ROCK uses, evaluated on a feature's
  // properties, so the panorama's tiles and the map colour units alike.
  function evaluate(e, p) {
    if (!Array.isArray(e)) return e;
    const [op, ...a] = e, v = i => evaluate(a[i], p);
    switch (op) {
      case 'literal': return a[0];
      case 'get': return p[a[0]] ?? null;
      case 'coalesce': for (let i = 0; i < a.length; i++) { const r = v(i); if (r !== null && r !== undefined) return r; } return null;
      case 'downcase': return String(v(0) ?? '').toLowerCase();
      case 'concat': return a.map((_, i) => v(i) ?? '').join('');
      case 'in': { const needle = v(0), hay = v(1); return Array.isArray(hay) ? hay.includes(needle) : typeof hay === 'string' && hay.includes(needle); }
      case '==': return v(0) === v(1);
      case '!=': return v(0) !== v(1);
      case '!': return !v(0);
      case 'all': return a.every((_, i) => v(i));
      case 'any': return a.some((_, i) => v(i));
      case 'case': for (let i = 0; i + 1 < a.length; i += 2) if (v(i)) return v(i + 1); return v(a.length - 1);
      case 'match': { const input = v(0); for (let i = 1; i + 1 < a.length; i += 2) if (Array.isArray(a[i]) ? a[i].includes(input) : a[i] === input) return v(i + 1); return v(a.length - 1); }
    }
    throw new Error(`Unsupported expression: ${op}`);
  }
  // Macrostrat's units over the whole canvas for tile z/x/y, one path per
  // rock colour (non-zero fill: vector tiles wind holes the other way).
  // Past the source's deepest zoom, part of an ancestor, enlarged.
  async function drawUnits(context, map, z, x, y, get) {
    const level = Math.min(map.maxZoom, z), d = z - level, k = 2 ** d;
    const tile = await get(map.mvt(level, x >> d, y >> d));
    if (!tile) return true; // no tile: nothing mapped there
    const units = decodeTile(tile.data).units;
    if (!units) return true;
    const paths = new Map();
    for (const f of units.features) {
      if (f.type !== 3) continue;
      const color = ROCK[evaluate(MACROSTRAT_ROCK, f.properties)]?.color;
      if (!color) continue;
      let path = paths.get(color);
      if (!path) paths.set(color, path = new Path2D());
      for (const r of f.geometry) { path.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) path.lineTo(r[i], r[i + 1]); path.closePath(); }
    }
    const scale = SIZE * k / units.extent;
    context.save();
    context.filter = 'none';
    context.setTransform(scale, 0, 0, scale, -(x % k) * SIZE, -(y % k) * SIZE);
    for (const [color, path] of paths) { context.fillStyle = color; context.fill(path, 'nonzero'); }
    context.restore();
    return true;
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
        if (!whole && !map.id.startsWith('macrostrat')) clipTo(context, outlines(style).find(a => a.map === map).rings, z, x, y);
        if (layer) { if (ok) context.drawImage(layer, 0, 0); } else ok = await drawMap(context, map, z, x, y, get);
      } catch { ok = false; }
      context.restore();
      any ||= ok; if (!map.id.endsWith('coarse')) complete &&= ok;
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
  // Kinds of metamorphic rock; where the map says no more, gneiss (most of the
  // old basement such words stand for).
  const METAMORPHIC = ['case', words(['gneis', 'migmatit', 'granulit']), 'gneiss', words(['schist', 'phyllit', 'slate', 'mica', 'metasediment', 'metapelit']), 'schist', words(['marble', 'quartzit']), 'marble', 'gneiss'];
  const MACROSTRAT_ROCK = ['case',
    words(['ice, snow', 'glacier', 'gletscher', 'firn']), 'ice',
    words(['water', 'gewässer', 'gewasser']), 'none',
    ['all', ['!=', kind, 'igneous'], ['!=', kind, 'metamorphic'], ['in', ['coalesce', ['get', 'b_int'], ''], ['literal', QUATERNARY]]], 'loose',
    ['all', ['!', words(['stone', 'conglomerat', 'shale', 'breccia'])], words(['moraine', 'alluvi', 'scree', 'landslide', 'diamicton', 'unconsolidated', 'regolith', 'peat', 'gravel', 'lockergestein'])], 'loose',
    words(['serpentin', 'ophiolit', 'greenstone', 'greenschist', 'amphibolit', 'gabbro', 'peridotit', 'ultrabas', 'ultramafic', 'metabasalt', 'metagabbro', 'prasinit']), 'mafic',
    ['==', kind, 'igneous'], ['case', ['==', type, 'volcanic'], 'volcanic', words(['volcan', 'rhyolit', 'andesit', 'basalt', 'dacit', 'tuff', 'trachyt', 'ignimbrit', 'phonolit']), 'volcanic', ['in', type, ['literal', ['metamorphic', 'metaigneous']]], METAMORPHIC, 'plutonic'],
    ['==', kind, 'metamorphic'], METAMORPHIC,
    ['any', ['==', type, 'evaporite'], ['all', ['==', kind, 'sedimentary'], words(['gypsum', 'anhydrit', 'evaporit', 'halite', 'rock salt']), ['!', words(['limestone', 'dolomit', 'dolostone', 'shale', 'sandstone', 'marl', 'clay', 'mud'])]]], 'evaporite',
    ['==', type, 'carbonate'], ['case', ['all', words(['dolomit', 'dolostone']), ['!', words(['limestone', 'marl', 'chalk'])]], 'dolomite', 'limestone'],
    ['==', type, 'chemical'], 'fine',
    ['in', type, ['literal', ['organic', 'regolith']]], 'loose',
    ['==', kind, 'sedimentary'], ['case', words(['sandstone', 'conglomerat', 'breccia', 'greywacke', 'arkose']), 'clastic', words(['shale', 'clay', 'mud', 'silt', 'marl', 'flysch', 'argill', 'pelit']), 'fine', 'clastic'],
    words(['metagranit', 'metamorph', 'gneis', 'schist']), METAMORPHIC,
    words(['hypabyssal', 'granit']), 'plutonic',
    words(['melange']), 'fine',
    'other'];
  const macrostratColor = (only = null) => ['match', MACROSTRAT_ROCK, ...ROCKS.flatMap(r => [r.id, !only ? r.color : r.id === only ? strong(only) : FADED]), 'rgba(0,0,0,0)'];
  const MACROSTRAT_COLOR = macrostratColor();
  globalThis.TerraGeology = { MAPS, ROCK_MAPS, UNIT_MAPS, ROCKS, PALETTE, IT_LITHOLOGY, IT_500K, AT_500K, CH_COLORS, MACROSTRAT_ROCK, MACROSTRAT_COLOR, macrostratColor, strong, highlight, plan, mapAt, savedKinds, corrected, renderTile, inside, decodeTile, evaluate };
})();

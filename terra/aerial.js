// Aerial photos: Esri World Imagery everywhere online, national open
// orthophotos where they exist (sharper, more recent, and their licences allow
// saving them for offline use). A plain script (no import/export) so the
// service worker can importScripts it; modules import it for its side effect
// after aerial-coverage.js and read globalThis.TerraAerial.
(() => {
  const ESRI = { id: 'esri', name: 'Esri World Imagery', credit: 'Esri, Maxar, Earthstar Geographics', link: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9', offline: false,
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}` };
  // The national servers answer outside their country with blurred fill
  // (swisstopo, PNOA), 404 (basemap.at, IGN) or transparent PNG (South Tyrol),
  // so a tile only comes from them when it lies inside the outline.
  const NATIONAL = [
    { id: 'ch', name: 'swisstopo SWISSIMAGE', place: 'Switzerland', credit: '© swisstopo', link: 'https://www.swisstopo.admin.ch/en/orthoimage-swissimage-10',
      url: (z, x, y) => `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/${z}/${x}/${y}.jpeg` },
    { id: 'at', name: 'basemap.at Orthofoto', place: 'Austria', credit: 'basemap.at (CC BY 4.0)', link: 'https://basemap.at/',
      url: (z, x, y) => `https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/${z}/${y}/${x}.jpeg` },
    { id: 'fr', name: 'IGN orthophotos', place: 'France', credit: '© IGN', link: 'https://geoservices.ign.fr/bdortho',
      url: (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/jpeg` },
    { id: 'es', name: 'PNOA', place: 'Spain', credit: 'PNOA © IGN España (CC BY 4.0)', link: 'https://pnoa.ign.es/',
      url: (z, x, y) => `https://www.ign.es/wmts/pnoa-ma?layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix=${z}&TileCol=${x}&TileRow=${y}` },
    // Before Italy: South Tyrol keeps its own orthophoto.
    { id: 'bz', name: 'Orthophoto 2023 South Tyrol', place: 'South Tyrol', credit: 'Provincia autonoma di Bolzano', link: 'https://geokatalog.buergernetz.bz.it/',
      url: (z, x, y) => `https://geoservices.buergernetz.bz.it/mapproxy/root/wmts/p_bz-Orthoimagery:Aerial-2023-RGB/EPSG_3857/${z}/${x}/${y}.png` },
    // AgEA flies about a third of Italy each year, region by region; each year is
    // its own service (JPEG where fully covered, PNG with transparency at the
    // edge, an empty PNG or 404 outside). The year of a tile follows from the
    // region outlines 'it<year>' in aerial-coverage.js; a tile across a region
    // border is put together from both years.
    // From z12 only: zoomed out, its images are hazy, differ in colour from year to
    // year, and its tiles would sit among Esri tiles near the border. Nothing at
    // z19: the z18 tile is enlarged there, so zooming in never switches to Esri.
    { id: 'it', name: 'AgEA orthophotos', place: 'Italy', credit: 'AgEA (CC BY 4.0)', link: 'https://geoportale.agea.gov.it/', years: [2024, 2023, 2022], minZoom: 12, maxZoom: 18,
      yearUrl: (year, z, x, y) => `https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_${year}/ImageServer/tile/${z}/${y}/${x}` },
  ].map(source => ({ ...source, offline: true }));
  const MIN_ZOOM = 8, MAX_ZOOM = 19, MARGIN_KM = 1.5, YEAR_MARGIN_KM = 2;

  const outline = rings => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const ring of rings) for (let i = 0; i < ring.length; i += 2) { box[0] = Math.min(box[0], ring[i]); box[1] = Math.min(box[1], ring[i + 1]); box[2] = Math.max(box[2], ring[i]); box[3] = Math.max(box[3], ring[i + 1]); }
    return { rings, box };
  };
  let areas = null;
  const prepared = () => areas ||= NATIONAL.map(source => ({ source, ...outline(globalThis.TERRA_AERIAL_COVERAGE?.[source.id] || []),
    years: (source.years || []).map(year => ({ year, ...outline(globalThis.TERRA_AERIAL_COVERAGE?.[`${source.id}${year}`] || []) })) }));
  function inside(rings, lon, lat) {
    let hit = false;
    for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if ((r[i + 1] > lat) !== (r[j + 1] > lat) && lon < (r[j] - r[i]) * (lat - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit;
    }
    return hit;
  }
  // Distance to the outline in km (local equirectangular), under `limit`?
  function nearEdge(rings, lon, lat, limit) {
    const kx = 111.32 * Math.cos(lat * Math.PI / 180), ky = 110.57, l2 = limit * limit;
    for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const ax = (r[j] - lon) * kx, ay = (r[j + 1] - lat) * ky, bx = (r[i] - lon) * kx, by = (r[i + 1] - lat) * ky;
      const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0, px = ax + t * dx, py = ay + t * dy;
      if (px * px + py * py < l2) return true;
    }
    return false;
  }
  const tileBox = (z, x, y) => {
    const n = 2 ** z, lat = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) * 180 / Math.PI;
    return [x / n * 360 - 180, lat(y + 1), (x + 1) / n * 360 - 180, lat(y)];
  };
  const cache = new Map();
  // The national source whose outline holds the whole tile with a margin, else Esri.
  function pick(z, x, y) {
    if (z < MIN_ZOOM || z > MAX_ZOOM) return ESRI;
    const key = `${z}/${x}/${y}`;
    let found = cache.get(key);
    if (found) return found;
    const [w, s, e, n] = tileBox(z, x, y), corners = [[w, s], [e, s], [e, n], [w, n]];
    found = ESRI;
    for (const { source, rings, box } of prepared()) {
      if (z < (source.minZoom ?? MIN_ZOOM)) continue;
      if (w < box[0] || e > box[2] || s < box[1] || n > box[3]) continue;
      if (corners.every(([lon, lat]) => inside(rings, lon, lat) && !nearEdge(rings, lon, lat, MARGIN_KM)) && inside(rings, (w + e) / 2, (s + n) / 2)) { found = source; break; }
    }
    if (cache.size > 20000) cache.clear();
    cache.set(key, found);
    return found;
  }
  // The URLs whose images make up a tile of `source`, the likeliest first: one
  // for most tiles; for AgEA, every flight year whose regions reach the tile.
  const urlCache = new Map();
  function tileUrls(source, z, x, y) {
    if (!source.years) return [source.url(z, x, y)];
    const key = `${source.id}/${z}/${x}/${y}`;
    let urls = urlCache.get(key);
    if (urls) return urls;
    const [w, s, e, n] = tileBox(z, x, y), cx = (w + e) / 2, cy = (s + n) / 2;
    const samples = [[w, s], [e, s], [e, n], [w, n], [cx, cy], [cx, s], [cx, n], [w, cy], [e, cy]];
    const reach = Math.hypot((e - w) * 111.32 * Math.cos(cy * Math.PI / 180), (n - s) * 110.57) / 2 + YEAR_MARGIN_KM;
    const candidates = [];
    for (const { year, rings, box } of prepared().find(a => a.source === source).years) {
      if (e < box[0] || w > box[2] || n < box[1] || s > box[3]) continue;
      const hits = samples.filter(([lon, lat]) => inside(rings, lon, lat)).length;
      // Wholly inside one year's regions: that year alone.
      if (hits === samples.length && !samples.some(([lon, lat]) => nearEdge(rings, lon, lat, YEAR_MARGIN_KM))) { candidates.length = 0; candidates.push({ year, hits: 99 }); break; }
      if (hits || nearEdge(rings, cx, cy, reach)) candidates.push({ year, hits });
    }
    urls = candidates.sort((a, b) => b.hits - a.hits || b.year - a.year).map(c => source.yearUrl(c.year, z, x, y));
    if (urlCache.size > 20000) urlCache.clear();
    urlCache.set(key, urls);
    return urls;
  }
  // The image of a national tile: { data: Uint8Array, type }, or null where the
  // source has nothing (the caller then uses Esri, or saves nothing).
  // get(url) → { data, type } or null for a missing tile. A JPEG is a fully
  // covered tile; PNG parts (edges of a flight) are drawn together, newest on
  // top, and stay transparent where no part has imagery.
  async function loadTile(source, z, x, y, get) {
    if (source.maxZoom && z > source.maxZoom) return enlarged(source, z, x, y, get);
    const parts = [];
    for (const url of tileUrls(source, z, x, y)) {
      const part = await get(url);
      if (!part) continue;
      if (isPhoto(part.type, part.data)) return { data: part.data, type: 'image/jpeg' };
      if (/png/i.test(part.type || '') || (part.data[0] === 0x89 && part.data[1] === 0x50)) parts.push(part);
    }
    if (!parts.length) return null;
    if (typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') {
      // No canvas in this browser: the largest part, if it holds anything.
      const best = parts.reduce((a, b) => b.data.byteLength > a.data.byteLength ? b : a);
      return best.data.byteLength > EMPTY_PNG_BYTES ? { data: best.data, type: 'image/png' } : null;
    }
    const canvas = new OffscreenCanvas(256, 256), context = canvas.getContext('2d');
    for (const part of parts.reverse()) {
      const image = await createImageBitmap(new Blob([part.data], { type: 'image/png' }));
      context.drawImage(image, 0, 0, 256, 256); image.close?.();
    }
    const pixels = context.getImageData(0, 0, 256, 256).data;
    let opaque = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 250) opaque++;
    if (opaque < 256 * 256 * .01) return null;
    if (parts.length === 1) return { data: parts[0].data, type: 'image/png' };
    const full = opaque === 256 * 256;
    const blob = await canvas.convertToBlob(full ? { type: 'image/jpeg', quality: .88 } : { type: 'image/png' });
    return { data: new Uint8Array(await blob.arrayBuffer()), type: full ? 'image/jpeg' : 'image/png' };
  }
  // A tile beyond the source's deepest zoom: the matching part of its deepest tile, enlarged.
  async function enlarged(source, z, x, y, get) {
    const d = z - source.maxZoom, parent = await loadTile(source, source.maxZoom, x >> d, y >> d, get);
    if (!parent || typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') return null;
    const image = await createImageBitmap(new Blob([parent.data], { type: parent.type })), size = 256 >> d;
    const canvas = new OffscreenCanvas(256, 256), context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, (x - ((x >> d) << d)) * size, (y - ((y >> d) << d)) * size, size, size, 0, 0, 256, 256); image.close?.();
    const blob = await canvas.convertToBlob(parent.type === 'image/png' ? { type: 'image/png' } : { type: 'image/jpeg', quality: .88 });
    return { data: new Uint8Array(await blob.arrayBuffer()), type: blob.type };
  }
  // The source used around a place (for the credit line).
  function sourceAt(lon, lat, z = 14) {
    const n = 2 ** z, x = Math.floor((lon + 180) / 360 * n), y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n);
    return pick(z, Math.max(0, Math.min(n - 1, x)), Math.max(0, Math.min(n - 1, y)));
  }
  // National sources whose outline box meets the bounds [w, s, e, n].
  const nationalIn = b => prepared().filter(({ box }) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]).map(a => a.source);
  // A real photo: JPEG. South Tyrol answers outside its area with a transparent PNG.
  const isPhoto = (contentType, bytes) => /jpe?g/i.test(contentType || '') || (bytes && bytes[0] === 0xff && bytes[1] === 0xd8);
  const EMPTY_PNG_BYTES = 2000;
  globalThis.TerraAerial = { ESRI, NATIONAL, MIN_ZOOM, MAX_ZOOM, pick, sourceAt, nationalIn, isPhoto, tileBox, tileUrls, loadTile };
})();

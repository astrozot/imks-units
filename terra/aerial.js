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
    { id: 'bz', name: 'Orthophoto 2023 South Tyrol', place: 'South Tyrol', credit: 'Provincia autonoma di Bolzano', link: 'https://geokatalog.buergernetz.bz.it/',
      url: (z, x, y) => `https://geoservices.buergernetz.bz.it/mapproxy/root/wmts/p_bz-Orthoimagery:Aerial-2023-RGB/EPSG_3857/${z}/${x}/${y}.png` },
  ].map(source => ({ ...source, offline: true }));
  const MIN_ZOOM = 8, MAX_ZOOM = 19, MARGIN_KM = 1.5;

  let areas = null;
  const prepared = () => areas ||= NATIONAL.map(source => {
    const rings = globalThis.TERRA_AERIAL_COVERAGE?.[source.id] || [];
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const ring of rings) for (let i = 0; i < ring.length; i += 2) { box[0] = Math.min(box[0], ring[i]); box[1] = Math.min(box[1], ring[i + 1]); box[2] = Math.max(box[2], ring[i]); box[3] = Math.max(box[3], ring[i + 1]); }
    return { source, rings, box };
  });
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
      if (w < box[0] || e > box[2] || s < box[1] || n > box[3]) continue;
      if (corners.every(([lon, lat]) => inside(rings, lon, lat) && !nearEdge(rings, lon, lat, MARGIN_KM)) && inside(rings, (w + e) / 2, (s + n) / 2)) { found = source; break; }
    }
    if (cache.size > 20000) cache.clear();
    cache.set(key, found);
    return found;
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
  globalThis.TerraAerial = { ESRI, NATIONAL, MIN_ZOOM, MAX_ZOOM, pick, sourceAt, nationalIn, isPhoto, tileBox };
})();

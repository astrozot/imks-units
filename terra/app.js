import { DEFAULTS, preferences, boundsOf, covers, validateHeader, validateLayers, featureRows } from './model.js';
import { mapStyle, MAP_CREDIT, DEM_CREDIT } from './style.js';
import { read, saveRegion, removeRegion, saveTileRegion } from './storage.js';
import { areaBounds, downloadPlan, downloadArea, verifyRegion, tileCacheName } from './download.js';
import { buildMountainView, mountainViewer } from './mountains.js';
import { APP_SHELL_VERSION } from './config.js';
import { downloadWalkingTerrain } from './terrain-region.js';
import { containsPosition, TERRAIN_PACKAGE_VERSION, terrainCacheName } from './terrain-source.js';
import { mapPixelRatio, contourCacheSize, whenMapSettles } from './map-performance.js';
import { ContourActor } from './contour-actor.js';

const $ = id => document.getElementById(id);
const remembered = (key, fallback) => { try { return JSON.parse(localStorage.getItem(`terra:${key}`)) ?? fallback; } catch { return fallback; } };
const remember = (key, value) => { try { localStorage.setItem(`terra:${key}`, JSON.stringify(value)); } catch { /* Map remains usable when preferences cannot be saved. */ } };
let settings = preferences(remembered('settings', {}));
let regions = [], active = null, map, demSource, vector, demSpec, contourSpec, baseAttribution;
let saveController, shellReady = false, switching = 0, noticeTimer;
let areaController, viewController, downloadCenter, panoramaRecords = [];
let positionRevision = 0;
let upgradingRegionId = null;
let contourActor, viewerOpen = false, pendingPosition, geolocateControl;
async function applyPosition(place, area) {
  if (viewerOpen) { pendingPosition = { place, area }; return; }
  const revision = ++positionRevision;
  try {
    if (active?.id !== area.id) await useRegion(area.id, false);
    if (revision === positionRevision && !viewerOpen) map?.jumpTo({ center: [place[1], place[0]] });
  } catch (error) { notice(error.message); }
}
function addGeolocateControl() {
  geolocateControl = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true });
  map.addControl(geolocateControl, 'top-right');
}
const walkingArea = place => [active, ...regions].find(region => region?.terrain?.version === TERRAIN_PACKAGE_VERSION && containsPosition(region.terrain.bounds, place));
const viewer = mountainViewer({ resolveArea: walkingArea, onPosition: applyPosition, onVisibility: visible => {
  viewerOpen = visible;
  if (!map) return;
  map.getContainer().style.visibility = visible ? 'hidden' : '';
  if (visible) { map.stop(); if (geolocateControl) { map.removeControl(geolocateControl); geolocateControl = null; } }
  else {
    if (!geolocateControl) addGeolocateControl();
    if (pendingPosition) { const position = pendingPosition; pendingPosition = null; applyPosition(position.place, position.area); }
  }
} });
const protocol = new pmtiles.Protocol();
maplibregl.addProtocol('pmtiles', protocol.tile);
const formatBytes = n => `${(n / 1024 / 1024).toFixed(1)} MB`;
function notice(message) {
  $('notice').textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').textContent = ''; }, 6500);
}
function node(tag, text, className) {
  const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el;
}
function button(text, action) {
  const b = node('button', text); b.type = 'button'; b.onclick = () => Promise.resolve().then(action).catch(error => notice(error.message)); return b;
}
function updateSettings() {
  remember('settings', settings);
  for (const key of ['hiking', 'cycling']) {
    document.documentElement.style.setProperty(`--${key}`, settings[key]);
    $(`${key}-color`).value = settings[key];
    if (map?.getLayer(key)) map.setPaintProperty(key, 'line-color', settings[key]);
  }
  for (const key of ['contours', 'hillshade', 'pois']) $(key).checked = settings[key];
  $('interval').value = settings.interval;
  if (!map?.getLayer('hillshade')) return;
  for (const [ids, visible] of [[['contour-lines', 'contour-labels'], settings.contours], [['hillshade'], settings.hillshade], [['outdoor-points', 'outdoor-names'], settings.pois]]) {
    for (const id of ids) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  }
}
function configureTerrain(url, maxzoom, minzoom = 0) {
  // worker:true keeps DEM decoding and contour generation off the UI thread.
  contourActor = new ContourActor(mlcontour.workerUrl);
  demSource = new mlcontour.DemSource({ url, encoding: 'terrarium', maxzoom, minzoom, worker: true, actor: contourActor, cacheSize: contourCacheSize(), timeoutMs: 20000 });
  // Source teardown can occur before its initialization response arrives.
  demSource.manager.loaded.catch(() => {});
  const contourId = demSource.contourProtocolId;
  demSource.setupMaplibre({ addProtocol(id, handler) {
    maplibregl.addProtocol(id, id === contourId ? async (request, controller) => {
      await whenMapSettles(map, controller.signal);
      return handler(request, controller);
    } : handler);
  } });
  demSpec = { type: 'raster-dem', tiles: [demSource.sharedDemProtocolUrl], encoding: 'terrarium', tileSize: 512, minzoom, maxzoom, attribution: DEM_CREDIT };
  setContourSpec();
}
function setContourSpec() {
  const interval = settings.interval;
  contourSpec = { type: 'vector', tiles: [demSource.contourProtocolUrl({ overzoom: 0, thresholds: { 8: [500, 2500], 10: [200, 1000], 12: [100, 500], 13: [Math.max(50, interval), Math.max(50, interval) * 5], 14: [interval, interval * 5] }, contourLayer: 'contours', elevationKey: 'ele', levelKey: 'level' })], minzoom: Math.max(8, demSpec.minzoom), maxzoom: 15 };
}
function currentStyle() { return mapStyle({ vector, dem: demSpec, contour: contourSpec, settings, baseAttribution }); }
function disposeTerrain() {
  if (!demSource) return;
  for (const key of ['sharedDemProtocolId', 'contourProtocolId']) if (demSource[key]) maplibregl.removeProtocol(demSource[key]);
  contourActor?.destroy(); contourActor = null;
}
async function useRegion(id, fit = true) {
  const revision = ++switching;
  const region = id ? regions.find(r => r.id === id) : null;
  if (id && !region) throw new Error('This saved region is no longer available.');
  if (region && !shellReady) throw new Error('Offline support is not ready. Reload Terra over HTTPS or localhost.');
  let base;
  if (region && region.type !== 'tiles') {
    const blob = await read('archives', `${id}:base`);
    if (!blob) throw new Error('The saved vector map is missing. Import the region again.');
    base = new pmtiles.PMTiles(new pmtiles.FileSource(new File([blob], `${id}:base`)));
    await base.getHeader();
  }
  if (revision !== switching) return;
  disposeTerrain();
  if (active) protocol.tiles.delete(`${active.id}:base`);
  active = region;
  if (region) {
    if (region.type === 'tiles') vector = { type: 'vector', tiles: [new URL(`tiles/${id}/base/`, location.href).href + '{z}/{x}/{y}'], bounds: region.bounds, minzoom: 0, maxzoom: 14 };
    else {
      protocol.add(base);
      vector = { type: 'vector', url: `pmtiles://${id}:base`, bounds: region.bounds, minzoom: region.baseMinZoom, maxzoom: region.baseMaxZoom };
    }
    // Archive-provided attribution is plain text in our UI, never injected HTML.
    baseAttribution = MAP_CREDIT;
    configureTerrain(new URL(region.type === 'tiles' ? `tiles/${id}/dem/` : `dem/${id}/`, location.href).href + (region.type === 'tiles' ? '{z}/{x}/{y}' : '{z}/{x}/{y}.png'), region.demMaxZoom, region.demMinZoom);
    demSpec.bounds = region.demBounds;
    contourSpec.bounds = region.bounds;
  } else {
    vector = { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };
    baseAttribution = MAP_CREDIT + ' · <a href="https://openfreemap.org/">OpenFreeMap</a>';
    configureTerrain('https://tiles.mapterhorn.com/{z}/{x}/{y}.webp', 12);
  }
  remember('active', region?.id || null);
  if (!map) {
    const camera = remembered('camera', null);
    map = new maplibregl.Map({ container: 'map', style: currentStyle(), center: camera?.center || [10.84, 45.89], zoom: Number.isFinite(camera?.zoom) ? camera.zoom : 12, pixelRatio: mapPixelRatio(), maxTileCacheSize: 64, fadeDuration: 100, maxZoom: 19, minZoom: 2, attributionControl: true });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    addGeolocateControl();
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    map.on('moveend', () => { const p = map.getCenter(); remember('camera', { center: [p.lng, p.lat], zoom: map.getZoom() }); coverageStatus(); });
    map.on('click', showFeature);
    map.on('error', event => {
      const message = event.error?.message || '';
      if (/dem|contour|terrain|elevation/i.test(message)) $('terrain-status').textContent = 'Some elevation tiles are unavailable';
      else if (!navigator.onLine && !active) $('connection').textContent = 'Offline · select a saved region';
    });
    map.on('style.load', updateSettings);
    map.on('idle', coverageStatus);
  } else map.setStyle(currentStyle());
  if (region && fit) map.fitBounds([[region.bounds[0], region.bounds[1]], [region.bounds[2], region.bounds[3]]], { padding: { top: 170, bottom: 80, left: 30, right: 60 }, duration: 0 });
  coverageStatus();
  await renderRegions();
}
function coverageStatus() {
  if (!map) return;
  if (active) {
    $('connection').textContent = `Saved region · ${active.name}`;
    const p = map.getCenter(), b = active.bounds;
    const inside = p.lng >= b[0] && p.lng <= b[2] && p.lat >= b[1] && p.lat <= b[3];
    $('terrain-status').textContent = inside ? 'Offline map & elevations · contours in metres' : 'Outside saved coverage · open another region';
  } else {
    $('connection').textContent = navigator.onLine ? 'Online map · not saved' : 'Offline · select a saved region';
    $('terrain-status').textContent = 'Mapterhorn elevations · contours in metres';
  }
}
function showFeature(event) {
  const layerIds = ['outdoor-points', 'outdoor-names', 'peak-names', 'bridges', 'cycling', 'hiking', 'water-names', 'waterway', 'water', 'roads'].filter(id => map.getLayer(id));
  const features = map.queryRenderedFeatures([[event.point.x - 6, event.point.y - 6], [event.point.x + 6, event.point.y + 6]], { layers: layerIds });
  features.sort((a, b) => layerIds.indexOf(a.layer.id) - layerIds.indexOf(b.layer.id));
  const feature = features[0]; if (!feature) return;
  const p = feature.properties, content = node('div');
  content.append(node('h3', p.name || p['name:latin'] || p.subclass || p.class || 'Map feature'));
  for (const [title, value] of featureRows(p)) content.append(node('p', `${title}: ${value}`));
  if (['drinking_water', 'water_point', 'spring'].includes(p.class) || ['drinking_water', 'water_point', 'spring'].includes(p.subclass)) content.append(node('p', 'Mapped water point. Current availability and potability are unverified.'));
  new maplibregl.Popup({ maxWidth: '300px' }).setLngLat(event.lngLat).setDOMContent(content).addTo(map);
}
async function renderRegions() {
  const records = await read('regions');
  regions = records.filter(record => record.type !== 'panorama');
  panoramaRecords = records.filter(record => record.type === 'panorama');
  $('pack-count').textContent = regions.length + panoramaRecords.length;
  const list = $('saved-packs'); list.replaceChildren();
  if (!regions.length) list.append(node('p', 'No regions saved yet.', 'hint'));
  for (const region of regions) {
    const card = node('div', undefined, 'pack');
    card.append(node('strong', region.name), node('p', `${formatBytes(region.bytes)} · saved ${new Date(region.created).toLocaleDateString()}${active?.id === region.id ? ' · in use' : ''}`));
    if (region.terrain) card.append(node('p', 'Walking landscape available throughout this area · 150 km horizon'));
    if (region.attribution) card.append(node('p', region.attribution));
    const actions = node('div', undefined, 'actions');
    actions.append(button('Open map', async () => { await useRegion(region.id); $('packs-dialog').close(); }));
    if (region.type === 'tiles') actions.append(button('Check offline data', async () => { await verifyRegion(region); notice(region.terrain ? 'Map and walking terrain verified.' : 'All saved map and elevation tiles verified.'); }));
    else actions.append(button('Export map', () => exportArchive(region, 'base')), button('Export elevation', () => exportArchive(region, 'dem')));
    if (region.mountainViewId) actions.append(button('Open fixed snapshot', async () => { const record = panoramaRecords.find(p => p.id === region.mountainViewId); if (!record) throw new Error('This mountain view was removed. Download the viewpoint again.'); await viewer.open(record); $('packs-dialog').close(); }));
    if (region.terrain?.version === TERRAIN_PACKAGE_VERSION) actions.append(button('Open walking landscape', () => {
      const p = map.getCenter(), place = containsPosition(region.terrain.bounds, [p.lat, p.lng]) ? [p.lat, p.lng] : [(region.bounds[1] + region.bounds[3]) / 2, (region.bounds[0] + region.bounds[2]) / 2];
      $('packs-dialog').close(); viewer.openArea(region, place);
    }));
    else actions.append(button('Download walking terrain', () => upgradeWalkingTerrain(region)));
    actions.append(button('Remove', async () => {
      if (upgradingRegionId === region.id) { notice("Cancel this area's walking terrain download before removing it."); return; }
      await removeRegion(region.id);
      await caches.delete(tileCacheName(region.id));
      if (region.terrain) await caches.delete(terrainCacheName(region.terrain.id));
      navigator.serviceWorker.controller?.postMessage({ type: 'forget-region', id: region.id });
      if (active?.id === region.id) { regions = regions.filter(r => r.id !== region.id); await useRegion(regions[0]?.id || null); }
      await renderRegions();
      notice('Region removed from this device.');
    }));
    card.append(actions); list.append(card);
  }
  const views = $('saved-views'); views.replaceChildren();
  if (!panoramaRecords.length) views.append(node('p', 'No mountain views saved yet.', 'hint'));
  for (const record of panoramaRecords) {
    const card = node('div', undefined, 'pack'), actions = node('div', undefined, 'actions');
    card.append(node('strong', record.name), node('p', `${formatBytes(record.bytes)} · saved mountain view · ${record.place[0].toFixed(4)}, ${record.place[1].toFixed(4)}`));
    actions.append(button('Open mountain view', async () => { await viewer.open(record); $('packs-dialog').close(); }), button('Remove mountain view', async () => { await removeRegion(record.id); await renderRegions(); }));
    card.append(actions); views.append(card);
  }
  if (regions.length) list.append(button('Use online world map', async () => { await useRegion(null); $('packs-dialog').close(); }));
  const estimate = await navigator.storage?.estimate?.();
  $('storage-info').textContent = estimate?.quota ? `${formatBytes(estimate.usage || 0)} used of approximately ${formatBytes(estimate.quota)} browser storage.` : 'Storage capacity depends on this browser and device.';
}
async function exportArchive(region, kind) {
  const blob = await read('archives', `${region.id}:${kind}`);
  if (!blob) throw new Error('This archive is no longer available.');
  const url = URL.createObjectURL(blob), link = node('a'); link.href = url; link.download = `${region.name.replace(/[^\p{L}\p{N}-]/gu, '_')}-${kind}.pmtiles`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function archiveInput(kind, signal) {
  const file = $(`${kind}-file`).files[0];
  if (file) return file;
  const url = $(`${kind}-url`).value.trim();
  if (!url) throw new Error(`Choose a ${kind === 'base' ? 'vector map' : 'Terrarium elevation'} file or enter its regional archive URL.`);
  const parsed = new URL(url);
  if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('Archive URLs must use HTTP or HTTPS.');
  $('download-status').textContent = `Downloading ${kind === 'base' ? 'vector map' : 'elevation'} archive…`;
  const response = await fetch(parsed, { signal });
  if (!response.ok) throw new Error(`Download failed (${response.status}).`);
  const length = Number(response.headers.get('content-length'));
  const estimate = await navigator.storage?.estimate?.();
  if (length && estimate?.quota && length > estimate.quota - (estimate.usage || 0)) throw new Error('This archive exceeds available browser storage. Use a smaller region.');
  return response.blob();
}
async function inspectArchive(blob, kind) {
  const archive = new pmtiles.PMTiles(new pmtiles.FileSource(new File([blob], `validation-${kind}`)));
  const header = validateHeader(await archive.getHeader(), kind);
  if (header.tileDataOffset + header.tileDataLength > blob.size) throw new Error('The archive is truncated. Download a complete PMTiles file.');
  const metadata = await archive.getMetadata();
  if (kind === 'base') validateLayers(metadata);
  else if (metadata.encoding && metadata.encoding !== 'terrarium') throw new Error('Use Terrarium-encoded elevations, not Mapbox terrain RGB.');
  return { header, metadata };
}
$('pack-form').onsubmit = async event => {
  event.preventDefault();
  if (busyDownload()) { notice('Finish or cancel the current download first.'); return; }
  saveController = new AbortController(); const { signal } = saveController;
  $('save-pack').disabled = true; $('cancel-download').hidden = false;
  try {
    if (!shellReady) throw new Error('Offline support is not ready. Open Terra over HTTPS or localhost and reload.');
    const name = $('pack-name').value.trim(); if (!name) throw new Error('Give this region a name.');
    const base = await archiveInput('base', signal), dem = await archiveInput('dem', signal);
    signal.throwIfAborted();
    $('download-status').textContent = 'Checking archives…';
    const baseInfo = await inspectArchive(base, 'base'), demInfo = await inspectArchive(dem, 'dem');
    const bounds = boundsOf(baseInfo.header), demBounds = boundsOf(demInfo.header);
    if (!covers(demBounds, bounds)) throw new Error('The elevation archive must cover the whole vector map region. Extract elevations with a margin around the map.');
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota && base.size + dem.size > estimate.quota - (estimate.usage || 0)) throw new Error('Not enough browser storage. Prepare a smaller region.');
    await navigator.storage?.persist?.();
    signal.throwIfAborted();
    // All three records commit together; a failed write cannot leave a partial pack.
    $('cancel-download').hidden = true;
    $('download-status').textContent = 'Saving region to this device…';
    const region = { id: crypto.randomUUID(), name, created: Date.now(), bytes: base.size + dem.size, bounds, demBounds, baseMinZoom: baseInfo.header.minZoom, baseMaxZoom: baseInfo.header.maxZoom, demMinZoom: demInfo.header.minZoom, demMaxZoom: demInfo.header.maxZoom, attribution: String(baseInfo.metadata.attribution || '').replace(/<[^>]*>/g, '') };
    await saveRegion(region, base, dem);
    await renderRegions(); await useRegion(region.id);
    $('download-status').textContent = `${name} is saved with elevations and is ready offline.`;
    $('pack-form').reset(); notice('Region saved. You can now use it offline.');
  } catch (error) {
    $('download-status').textContent = error.name === 'AbortError' ? 'Download canceled. No partial region was saved.' : error.name === 'QuotaExceededError' ? 'Device storage is full. Remove a region or prepare a smaller one.' : error.message;
  } finally { saveController = null; $('save-pack').disabled = false; $('cancel-download').hidden = true; }
};
$('cancel-download').onclick = () => saveController?.abort();
for (const dialog of document.querySelectorAll('dialog')) dialog.querySelector('[data-close]').onclick = () => dialog.close();
$('open-packs').onclick = () => {
  const center = map?.getCenter(); if (center) downloadCenter = [center.lng, center.lat];
  updateAreaSummary();
  renderRegions().catch(error => notice(error.message)); $('packs-dialog').showModal();
};
$('open-mountains').onclick = async () => {
  try {
    const p = map.getCenter();
    const area = walkingArea([p.lat, p.lng]);
    if (area) { viewer.openArea(area, [p.lat, p.lng]); return; }
    $('open-packs').click();
    const savedArea = regions.find(region => containsPosition(region.bounds, [p.lat, p.lng]));
    $(savedArea ? 'saved-packs' : 'area-form').scrollIntoView();
    notice(savedArea ? 'Choose Download walking terrain for the saved area to enable moving views.' : 'Download walking terrain for this area to compute views as you move.');
  } catch (error) { notice(error.message); }
};
function updateAreaSummary() {
  if (!downloadCenter) return;
  $('view-place').textContent = `Viewpoint at map center: ${downloadCenter[1].toFixed(5)}, ${downloadCenter[0].toFixed(5)}.`;
  try {
    const plan = downloadPlan(areaBounds(downloadCenter, Number($('area-radius').value)));
    $('area-summary').textContent = `Center ${downloadCenter[1].toFixed(4)}, ${downloadCenter[0].toFixed(4)} · ${plan.base.length.toLocaleString()} map tiles + ${plan.dem.length.toLocaleString()} elevation tiles. Maximum 50 MB of vector map data, plus elevations and optional walking terrain.`;
    $('download-area').disabled = !!areaController;
  } catch (error) { $('area-summary').textContent = error.message; $('download-area').disabled = true; }
}
$('area-radius').onchange = updateAreaSummary;
$('preview-area').onclick = () => {
  try {
    const b = areaBounds(downloadCenter, Number($('area-radius').value));
    const data = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] } };
    if (map.getSource('download-preview')) map.getSource('download-preview').setData(data);
    else { map.addSource('download-preview', { type: 'geojson', data }); map.addLayer({ id: 'download-preview', type: 'line', source: 'download-preview', paint: { 'line-color': '#183e36', 'line-width': 3, 'line-dasharray': [3, 2] } }); }
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80 }); $('packs-dialog').close();
  } catch (error) { notice(error.message); }
};
function busyDownload() { return !!(areaController || viewController || saveController); }
async function upgradeWalkingTerrain(region) {
  if (busyDownload()) { notice('Finish or cancel the current download first.'); return; }
  if (!shellReady) throw new Error('Offline support is not ready. Reload Terra first.');
  areaController = new AbortController(); const { signal } = areaController; let pkg, committed = false;
  upgradingRegionId = region.id;
  $('download-area').disabled = true; $('cancel-area').hidden = false;
  const progress = text => { $('area-progress').textContent = text; };
  try {
    pkg = await downloadWalkingTerrain({ bounds: region.bounds, signal, progress, mapCacheId: region.type === 'tiles' ? region.id : null });
    signal.throwIfAborted();
    const updated = { ...region, terrain: pkg, bytes: region.bytes - (region.terrain?.bytes || 0) + pkg.bytes };
    await saveTileRegion(updated); committed = true;
    if (region.terrain) await caches.delete(terrainCacheName(region.terrain.id));
    if (active?.id === region.id) active = updated;
    await renderRegions(); progress(`${region.name} is ready for moving mountain views offline.`);
  } catch (error) { progress(signal.aborted ? 'Walking terrain download canceled. The previous map is still saved.' : error.message); }
  finally { if (pkg && !committed) await caches.delete(terrainCacheName(pkg.id)); upgradingRegionId = null; areaController = null; $('cancel-area').hidden = true; updateAreaSummary(); }
}
$('area-form').onsubmit = async event => {
  event.preventDefault(); if (busyDownload()) { notice('Finish or cancel the current download first.'); return; }
  areaController = new AbortController(); const { signal } = areaController;
  $('download-area').disabled = true; $('cancel-area').hidden = false;
  const progress = text => { $('area-progress').textContent = text; };
  try {
    if (!shellReady) throw new Error('Offline support is not ready. Reload Terra over HTTPS or localhost.');
    const name = $('area-name').value.trim(); if (!name) throw new Error('Give the area a name.');
    const center = [...downloadCenter], bounds = areaBounds(center, Number($('area-radius').value)), includeMountains = $('area-mountains').checked;
    const region = await downloadArea({ name, bounds, signal, progress, walking: includeMountains });
    await renderRegions(); await useRegion(region.id);
    progress(`${name} is verified and ready offline${includeMountains ? ', including moving mountain views throughout the area' : ''}.`);
  } catch (error) {
    progress(signal.aborted ? 'Download canceled. No partial area was saved.' : error.message);
  } finally {
    areaController = null; $('cancel-area').hidden = true; updateAreaSummary();
  }
};
$('cancel-area').onclick = () => areaController?.abort();
$('view-form').onsubmit = async event => {
  event.preventDefault(); if (busyDownload()) { notice('Finish or cancel the current download first.'); return; }
  viewController = new AbortController(); const { signal } = viewController;
  $('save-view').disabled = true; $('cancel-view').hidden = false;
  const progress = text => { $('view-progress').textContent = text; };
  try {
    if (!shellReady) throw new Error('Offline support is not ready. Reload Terra over HTTPS or localhost.');
    const name = $('view-name').value.trim(); if (!name) throw new Error('Give the mountain view a name.');
    const record = await buildMountainView({ name, place: [downloadCenter[1], downloadCenter[0]], signal, progress });
    await renderRegions(); progress('The mountain view is verified and ready offline.');
    await viewer.open(record); $('packs-dialog').close();
  } catch (error) { progress(signal.aborted ? 'Mountain download canceled. No partial view was saved.' : error.message); }
  finally { viewController = null; $('save-view').disabled = false; $('cancel-view').hidden = true; }
};
$('cancel-view').onclick = () => viewController?.abort();
$('open-settings').onclick = () => $('settings-dialog').showModal();
for (const key of ['hiking', 'cycling']) $(`${key}-color`).oninput = event => { settings[key] = event.target.value; updateSettings(); };
for (const key of ['contours', 'hillshade', 'pois']) $(key).onchange = event => { settings[key] = event.target.checked; updateSettings(); };
$('interval').onchange = event => { settings.interval = Number(event.target.value); setContourSpec(); map.setStyle(currentStyle()); updateSettings(); };
$('reset-colors').onclick = () => { settings.hiking = DEFAULTS.hiking; settings.cycling = DEFAULTS.cycling; updateSettings(); };
for (const event of ['online', 'offline']) window.addEventListener(event, coverageStatus);
async function offlineShell() {
  if (!('serviceWorker' in navigator)) return;
  await navigator.serviceWorker.register('./sw.js');
  await navigator.serviceWorker.ready;
  await new Promise((resolve, reject) => {
    let finished = false;
    const cleanup = () => { clearTimeout(timer); navigator.serviceWorker.removeEventListener('controllerchange', changed); };
    const timer = setTimeout(() => { finished = true; cleanup(); reject(new Error('Offline installation timed out. Reload to try again.')); }, 20000);
    async function changed() {
      const controller = navigator.serviceWorker.controller;
      if (finished || controller?.scriptURL !== new URL('sw.js', location.href).href) return;
      const version = await new Promise(resolveVersion => {
        const channel = new MessageChannel();
        const timeout = setTimeout(() => { channel.port1.close(); resolveVersion(null); }, 1000);
        channel.port1.onmessage = event => { clearTimeout(timeout); channel.port1.close(); resolveVersion(event.data); };
        controller.postMessage({ type: 'shell-version' }, [channel.port2]);
      });
      if (finished || version !== APP_SHELL_VERSION) return;
      finished = true; cleanup(); resolve();
    }
    navigator.serviceWorker.addEventListener('controllerchange', changed); changed();
  });
  shellReady = true;
}
async function start() {
  updateSettings();
  try { await offlineShell(); } catch (error) { notice(error.message); }
  try { await renderRegions(); } catch { notice('Device storage is unavailable. Saved regions cannot be opened.'); }
  const selected = remembered('active', null);
  const id = regions.some(r => r.id === selected) ? selected : (!navigator.onLine ? regions[0]?.id : null);
  await useRegion(id || null, !remembered('camera', null));
  for (const id of ['open-packs', 'open-settings', 'open-mountains']) $(id).disabled = false;
}
start().catch(error => notice(`Could not open the map: ${error.message}`));
export { map };

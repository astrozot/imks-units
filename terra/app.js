import { formatCoordinates } from './coordinates.js';
import { t, addMessages, initLanguage, languageOptions, getLanguage, getLocale, sourceText } from '../js/i18n.js';
import { messages as terraMessages, translatedParts as terraTranslatedParts } from './translations.js';
import { COLOR_KEYS, PACES, preferences, boundsOf, covers, validateHeader, validateLayers, featureRows, WEATHER_LAYERS } from './model.js';
import { mapStyle, contourFadeZoom, CONTOUR_LAYERS, MAP_CREDIT, DEM_CREDIT } from './style.js';
import { THEMES, THEME_IDS, theme, lineColor, overlayPaint, isSolid } from './themes.js';
import { installIcons } from './icons.js';
import { read, saveRegion, removeRegion, saveTileRegion } from './storage.js';
import { showStorageProtection } from './storage-status.js';
import { shareGeolocation } from './location.js';
import { areaBounds, downloadPlan, aerialPlan, downloadArea, verifyRegion, tileCacheName, AERIAL_TILE_BYTES, geologyPlan, GEOLOGY_TILE_BYTES, currentMapVersion, updateAreaMap } from './download.js';
import { mapVersions, areaSnapshots } from './saved-tiles.js';
import './aerial-coverage.js';
import './aerial.js';
import './geology-tiles.js';
import { mountainViewer } from './mountains.js';
import { APP_SHELL_VERSION, WEATHER_PACK, SHARE_RELAY } from './config.js';
import { offerUpdates } from '../js/updateoffer.js';
import { weatherPack } from './weather-pack.js';
import { livePack } from './live-pack.js';
import { downloadWalkingTerrain } from './terrain-region.js';
import { containsPosition, TERRAIN_PACKAGE_VERSION, terrainCacheName } from './terrain-source.js';
import { holdingStore, sweepSavedTiles, migrateSavedAreas } from './saved-tiles.js';
import { mapPixelRatio, contourCacheSize, whenMapSettles, patchTerrain, keepCenterOnGround } from './map-performance.js';
import { ContourActor } from './contour-actor.js';
import { createContacts, featureGroup, formatPhone, hasContacts, hutPhones, isHut, listNumbers, mapLinks, openPlacePhones, overturePhones, phoneEdits } from './contacts.js';
import { createSearch, tileFeature, searchWorld, hutsAround, catalogueLoader } from './search.js';
import { watchHeading } from './orientation.js';
import { offlineTerrainStore } from './terrain-source.js';
import { fetchTerrainNames, refreshTerrainNames } from '../js/terrainnames.js';
import { routePlanner } from './route.js';
import { placesUI } from './places-ui.js';
import { followRoute } from './follow-ui.js';
import { whereAmI } from './here-ui.js';
import { placeLink, readLink, sendLink } from './share.js';
import { friendsUI } from './friends-ui.js';
import { tripPhotos } from './trip-photos-ui.js';
import { paceLearner } from './pace-ui.js';
import { areaContains, areaOutline, savedAlong, replaces } from './offline-route.js';
import { positionLog } from './log-ui.js';
import { keeper } from './keep-ahead.js';
import { logPositionAt } from './photo-place.js';
import { myMap } from './my-map.js';
import { savedRoutes } from './saved-routes.js';
import { dataSources, SOURCE_KINDS } from './sources-map.js';
import { placeTitle, placeLabel } from './places.js';
import { correctionsUI } from './corrections-ui.js';
import { weatherPanel } from './weather-ui.js';
import { rockAt, rockClass, formatAge, geologyAvailable } from './geology.js';
import { createNature, natureAvailable, allSpeciesLink, speciesLink } from './nature.js';
import { saveNature, savedNature, nearestNature, savedPhoto, natureCurrent, inSeason, deleteNature, sweepNature } from './nature-saved.js';
import { loadForecastGrid, deleteForecastGrid, deleteAreaSeasonTemperatures } from '../js/weather.js';
import { radarOverlay } from '../js/radar.js';
import { avalancheOverlay, AVALANCHE_CREDIT } from './avalanche-layer.js';
import { aspectName, aspectWord, tf } from './avalanche.js';
import { slopeImage, slopeAt, SLOPE_CLASSES, SLOPE_ZOOM, SLOPE_MAX_ZOOM } from './slope-layer.js';
import { temperatureOverlay, TEMPERATURE_CREDIT, snowOverlay, stormOverlay, lightningCrosses, windOverlay, WIND_CREDIT, RAIN_FORECAST_CREDIT, RAIN_VIEWS, rainForecastOverlay, cloudOverlay, CLOUD_CREDIT, SNOW_FORECAST_CREDIT, STORM_FORECAST_CREDIT, STORM_LIVE_CREDIT } from './weather-layers.js';

const $ = id => document.getElementById(id);
// Interface language (Options › Language), as in Coelum: Terra's own
// messages added to the shared ones; the page is translated as it is drawn.
addMessages(terraMessages, { translated: terraTranslatedParts });
initLanguage('terra');
$('language').innerHTML = languageOptions();
const RAD = Math.PI / 180;
const remembered = (key, fallback) => { try { return JSON.parse(localStorage.getItem(`terra:${key}`)) ?? fallback; } catch { return fallback; } };
const remember = (key, value) => { try { localStorage.setItem(`terra:${key}`, JSON.stringify(value)); } catch { /* Map remains usable when preferences cannot be saved. */ } };
let settings = preferences(remembered('settings', {}));
// One device location watch for the map, track recording and walking panoramas.
shareGeolocation();
let radar = null, radarLightning = null, rainForecast = null, snow = null, storms = null, wind = null, temperature = null, cloud = null, avalanche = null;
let regions = [], map, demSource, demSpec, contourSpec, contourActor, geolocate, lastFix = null, positionMarker = null;
let shellReady = false, noticeTimer, saveController, areaController, upgradingRegionId = null;
// Moving areas saved before the shared file cache, then removing files no area lists.
let storageReady = Promise.resolve();
let openSheetId = null, pin = null, pointPlace = null, pointElevation = null, pendingCenter = null;
const formatBytes = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
const formatPlace = ([lat, lon]) => `${Math.abs(lat).toFixed(5)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(5)}° ${lon < 0 ? 'W' : 'E'}`;
const humanize = value => { const s = String(value || '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };

// `action`: optional { label, run } shown as a button after the message (e.g. Undo).
function notice(message, action) {
  const el = $('notice'); el.textContent = message;
  if (action && message) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { el.textContent = ''; action.run(); };
    el.append(b);
  }
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.textContent = ''; }, action ? 8000 : 6500);
}
function node(tag, text, className) {
  const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el;
}
function button(text, action, className) {
  const b = node('button', text, className); b.type = 'button'; b.onclick = () => Promise.resolve().then(action).catch(error => notice(error.message)); return b;
}

// --- Offline areas that can compute panoramas -------------------------------
// Saved walking terrain is used when it covers the place; online, any place works.
const ONLINE_AREA = Object.freeze({ id: 'online', name: 'Online terrain', online: true, terrain: Object.freeze({ id: 'online', bounds: [-180, -85, 180, 85] }) });
const walkingArea = place => regions.find(region => region?.terrain?.version === TERRAIN_PACKAGE_VERSION && containsPosition(region.terrain.bounds, place));
const panoramaArea = place => walkingArea(place) || (navigator.onLine ? ONLINE_AREA : null);
// --- Search: the name catalogue around a point (offline from a saved
// area's package when one covers it), Terra's hut files (through the service
// worker, which knows the saved and recently viewed ones), and names in the
// loaded map tiles.
// The first groups are small (about 1 MB with the huts), the others several MB.
const FIRST_NAMES = ['water', 'cabins', 'passes'], LARGE_NAMES = ['peaks', 'settlements', 'localities'], NAME_GROUPS = [...LARGE_NAMES, ...FIRST_NAMES], NAMES_CHECKED = 864e5;
const readHuts = async (x, y) => { const response = await fetch(new URL(`tiles/auto/huts/8/${x}/${y}`, location.href)); return response.ok ? response.json() : []; };
// Online, the published catalogue (a newer one is looked for once a day);
// offline, a saved area's, else what was read before. `onFirst` gets the small groups.
async function loadNames(center, onFirst) {
  if (navigator.onLine && Date.now() - remembered('namesChecked', 0) > NAMES_CHECKED) {
    try { await refreshTerrainNames(center, { groups: NAME_GROUPS, signal: AbortSignal.timeout(6000) }); remember('namesChecked', Date.now()); }
    catch { /* the copies on this device */ }
  }
  const area = walkingArea(center);
  if (!navigator.onLine && area) {
    const store = await offlineTerrainStore(area.terrain.id), read = groups => fetchTerrainNames(center, { groups, fetchImpl: store.fetch, cacheStorage: null });
    // Areas saved before the passes' or the localities' catalogue lack them.
    const later = ['passes', 'localities'], [names, ...more] = await Promise.allSettled([read(NAME_GROUPS.filter(group => !later.includes(group))), ...later.map(group => read([group]))]);
    if (names.status === 'rejected') throw names.reason;
    return { features: [...names.value.features, ...more.flatMap(m => m.value?.features || [])] };
  }
  let first = [];
  try {
    first = (await fetchTerrainNames(center, { groups: FIRST_NAMES })).features;
    onFirst(first);
    return { features: [...(await fetchTerrainNames(center, { groups: LARGE_NAMES })).features, ...first] };
  }
  catch (error) { if (navigator.onLine) throw error; return { features: first, note: first.length ? 'Some names could not be loaded' : 'Offline outside areas saved with panoramas: only names on the loaded map are searched' }; }
}
// What the panorama's labels leave out and its search finds: localities, and
// the huts of Terra's own files.
async function unlabelledNames(center) {
  const localities = async () => {
    const area = walkingArea(center), store = !navigator.onLine && area ? await offlineTerrainStore(area.terrain.id) : null;
    return (await fetchTerrainNames(center, { groups: ['localities'], ...(store ? { fetchImpl: store.fetch, cacheStorage: null } : {}) })).features;
  };
  const [places, huts] = await Promise.allSettled([localities(), hutsAround(center, readHuts)]);
  return { features: [...(huts.value || []), ...(places.value || [])], complete: places.status === 'fulfilled' && huts.status === 'fulfilled' };
}
const search = createSearch({ loadCatalogue: catalogueLoader({ loadNames, loadHuts: center => hutsAround(center, readHuts) }), searchWorld, scope: remembered('searchScope', 'near'), onScope: scope => remember('searchScope', scope),
  // Your saved places as they are now; removed ones are left out.
  recent: { load: () => { const list = remembered('searches', []), mine = places.searchable(); return Array.isArray(list) ? list.flatMap(f => f?.placeId ? mine.filter(p => p.placeId === f.placeId) : [f]) : []; }, save: list => remember('searches', list) } });
function mapNames() {
  if (!map?.getSource('basemap')) return [];
  return ['mountain_peak', 'poi', 'place', 'water_name'].flatMap(sourceLayer => map.querySourceFeatures('basemap', { sourceLayer }).map(f => tileFeature(Object.assign(f, { sourceLayer })))).filter(Boolean);
}
$('open-search').onclick = () => {
  if (!map) return;
  const c = visibleCenter();
  search.open({ center: [c.lat, c.lng], extra: [...places.searchable(), ...mapNames()], world: true, onLink: openLink, onPick: f => {
    // Worldwide lakes, towns and regions come with their extent.
    if (f.bounds) map.fitBounds(f.bounds, { padding: 40, maxZoom: f.group === 'settlements' ? 13 : 14, duration: 0 });
    else map.jumpTo({ center: [f.lon, f.lat], zoom: Math.max(map.getZoom(), f.group === 'settlements' && !['LOC', 'FARM'].includes(f.code) ? 13 : 14) });
    showPoint({ lat: f.lat, lon: f.lon, title: f.name, kind: f.kind, elevation: f.elevation, placeId: f.placeId });
  } });
};
const contactsOf = createContacts({ load: () => remembered('contacts', {}), save: value => remember('contacts', value), language: () => (getLocale() || 'en').slice(0, 2) });
// The numbers you confirmed, deleted or added, by place.
const myNumbers = phoneEdits({ load: () => remembered('phones', []), save: value => remember('phones', value) });
let overtureHuts = null;
const loadOvertureHuts = () => overtureHuts ||= fetch(new URL('hut-phones.json', import.meta.url)).then(r => { if (!r.ok) throw new Error('No hut numbers'); return r.json(); }).then(d => d.huts).catch(() => { overtureHuts = null; return []; });
let overturePlaces = null;
const loadOverturePlaces = () => overturePlaces ||= fetch(new URL('place-phones.bin', import.meta.url)).then(r => { if (!r.ok) throw new Error('No numbers'); return r.arrayBuffer(); }).then(openPlacePhones).catch(() => { overturePlaces = null; return () => []; });
document.addEventListener('keydown', event => {
  if (event.key === '/' && !search.isOpen() && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) { event.preventDefault(); (viewer.isOpen() ? $('pano-search') : $('open-search')).click(); }
});

const viewer = mountainViewer({
  resolveArea: panoramaArea,
  search, unlabelledNames,
  // Where a photo was taken, from the trip log at its time (a guess: fixes are minutes apart).
  positionAt: time => logPositionAt(positions.log, time),
  labels: () => settings.labels,
  skyline: () => settings.skyline,
  weather: () => settings.weather,
  ground: () => settings.panoGround,
  towns: () => ({ lights: settings.panoLights, buildings: settings.panoBuildings, streets: settings.panoStreets }),
  onTowns: (what, value) => { settings[{ lights: 'panoLights', buildings: 'panoBuildings', streets: 'panoStreets' }[what]] = value; updateSettings(); },
  onGround: ground => { settings.panoGround = ground; updateSettings(); },
  onWeather: on => { settings.weather = on; $('weather').checked = on; updateSettings(); },
  onSkyline: on => { settings.skyline = on; $('skyline').checked = on; updateSettings(); },
  onPosition: place => { if (map && !viewer.isOpen()) map.jumpTo({ center: [place[1], place[0]] }); else pendingCenter = place; },
  onNotice: message => notice(message),
  onShowOnMap: feature => { viewer.close(); map.jumpTo({ center: [feature.lon, feature.lat], zoom: Math.max(map.getZoom(), 13) }); showPoint({ lat: feature.lat, lon: feature.lon, title: feature.name, kind: feature.kind, elevation: feature.elevation }); },
  onVisibility: visible => {
    document.documentElement.classList.toggle('pano-open', visible);
    if (!map) return;
    map.getContainer().style.visibility = visible ? 'hidden' : '';
    if (visible) map.stop();
    else if (pendingCenter) { map.jumpTo({ center: [pendingCenter[1], pendingCenter[0]] }); pendingCenter = null; }
  },
});
// A photo pasted or dropped anywhere: outline it (the panorama's photo
// mode), with the map's centre as the rough place when no panorama is open.
function outlinePhoto(file, options = {}) {
  // (Options closed first: an open sheet moves the visible centre.)
  if (!viewer.isOpen()) closeSheet();
  const here = !viewer.isOpen() && map ? (c => ({ place: [c.lat, c.lng], name: 'The map’s centre' }))(visibleCenter()) : null;
  return viewer.openPhoto(file, { here, ...options });
}
// Options › Outline a photo…: the same, from a photo picked.
$('outline-photo').onclick = () => $('outline-photo-file').click();
$('outline-photo-file').onchange = event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) outlinePhoto(file); };
const imageIn = list => [...(list || [])].find(f => f.type?.startsWith('image/'));
document.addEventListener('paste', event => {
  if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
  const file = imageIn(event.clipboardData?.files);
  if (file) { event.preventDefault(); outlinePhoto(file); }
});
document.addEventListener('dragover', event => { if ([...(event.dataTransfer?.items || [])].some(i => i.kind === 'file' && i.type.startsWith('image/'))) event.preventDefault(); });
document.addEventListener('drop', event => {
  const file = imageIn(event.dataTransfer?.files);
  if (file) { event.preventDefault(); outlinePhoto(file); }
});
function openPanorama(place, title) {
  const area = panoramaArea(place);
  if (!area) {
    const saved = regions.find(region => areaContains(region, place));
    notice(saved ? `“${saved.name}” has no panorama terrain. Add it in Offline maps (needs a connection).` : 'No connection, and this place is outside your offline areas.');
    return;
  }
  closeSheet();
  viewer.open(place, { title });
}

// --- Map sources ---------------------------------------------------------------
// The kind of rock highlighted on the rock-type map (an id of TerraGeology.ROCKS), or null for all.
let rockShown = null;
const rocksUrl = () => autoUrl('rocks') + (rockShown ? `?only=${rockShown}` : '');
const autoUrl = kind => new URL(`tiles/auto/${kind}/`, location.href).href + '{z}/{x}/{y}';
// Base tiles with signed routes and difficulty written onto their trails (by the service worker).
// The service worker writes signed routes onto the trails (?trails=1) and adds
// huts and bivouacs from z9 (?huts=1, with the points of interest).
const baseUrl = () => { const params = [settings.trails && 'trails=1', settings.pois && 'huts=1'].filter(Boolean); return autoUrl('base') + (params.length ? `?${params.join('&')}` : ''); };
let shownBase = null;
function configureTerrain(url, maxzoom) {
  // worker:true keeps DEM decoding and contour generation off the UI thread.
  contourActor = new ContourActor(mlcontour.workerUrl);
  demSource = new mlcontour.DemSource({ url, encoding: 'terrarium', maxzoom, worker: true, actor: contourActor, cacheSize: contourCacheSize(), timeoutMs: 20000 });
  demSource.manager.loaded.catch(() => {});
  const contourId = demSource.contourProtocolId;
  demSource.setupMaplibre({ addProtocol(id, handler) {
    maplibregl.addProtocol(id, id === contourId ? async (request, controller) => {
      await whenMapSettles(map, controller.signal);
      return handler(request, controller);
    } : handler);
  } });
  maplibregl.addProtocol('terra-slope', async ({ url }) => { const [z, x, y] = url.split('://')[1].split('/').map(Number); return { data: await slopeImage(demTile, x, y, z) }; });
  demSpec = { type: 'raster-dem', tiles: [demSource.sharedDemProtocolUrl], encoding: 'terrarium', tileSize: 512, maxzoom, attribution: DEM_CREDIT };
  contourSpec = contourSource();
}
function contourUrl() {
  // Each tile zoom carries every level a view can draw on it (the style fades
  // the fine ones in by map zoom: contourLayers in style.js). Flat, one tile zoom is on
  // screen. Tilted 3D shows tiles down to about three zooms below the map, and
  // a line missing from the coarser tiles would stop at their edge: whole
  // hundreds then reach z8 and the fine lines z11 (any farther, they are
  // about a pixel apart; on z10 they cost ~0.5 s and ~1.5 MB a tile).
  const interval = settings.interval, fine = [interval, interval * 5], F = contourFadeZoom(interval);
  const thresholds = settings.terrain3d ? { 8: [100, 500], [F ? F - 2 : 8]: fine } : { 8: [500, 2500], 10: [200, 1000], 11: [100, 500], [F ?? 12]: fine };
  return demSource.contourProtocolUrl({ overzoom: 0, thresholds, contourLayer: 'contours', elevationKey: 'ele', levelKey: 'level' });
}
const contourSource = () => ({ type: 'vector', tiles: [contourUrl()], minzoom: 8, maxzoom: 15 });
function currentStyle() {
  const vector = shellReady ? { type: 'vector', tiles: [baseUrl()], minzoom: 0, maxzoom: 14 } : { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };
  // Aerial photos through the service worker (national sources, saved tiles); Esri directly before it is ready.
  const aerial = { type: 'raster', tiles: [shellReady ? autoUrl('aerial') : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 19 };
  // Without the service worker (first visit), Macrostrat alone.
  const geology = { type: 'raster', tiles: [shellReady ? autoUrl('geology') : 'https://tiles.macrostrat.org/carto/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 16 };
  // Rock types: national tiles only where Italy, Austria or Switzerland are
  // (ISPRA's lithology ends at 1:10,000: deeper tiles are enlarged by the map).
  const rocks = { type: 'raster', tiles: [rocksUrl()], tileSize: 256, maxzoom: 14, bounds: [5.9, 35.4, 18.6, 49.05] };
  const macrostrat = { type: 'vector', tiles: [shellReady ? autoUrl('macrostrat') : 'https://tiles.macrostrat.org/carto/{z}/{x}/{y}.mvt'], maxzoom: 12, attribution: '<a href="https://macrostrat.org/">Macrostrat</a>' };
  const style = mapStyle({ vector, dem: demSpec, contour: contourSpec, aerial, geology, rocks, macrostrat, slope: { type: 'raster', tiles: ['terra-slope://{z}/{x}/{y}'], tileSize: 512, minzoom: SLOPE_ZOOM, maxzoom: SLOPE_MAX_ZOOM }, trails: true, settings, rockShown, baseAttribution: `${MAP_CREDIT} · <a href="https://openfreemap.org/">OpenFreeMap</a>` });
  // 3D terrain gets its own DEM source, as MapLibre recommends.
  style.sources.terrain = { ...demSpec };
  return style;
}

// --- Settings ----------------------------------------------------------------
// Map templates: a small preview of each, drawn from its own colours.
const preview = t => `<svg viewBox="0 0 64 40" aria-hidden="true"><rect width="64" height="40" fill="${t.paper}"/><path d="M0 0h30c-6 10 2 18-8 26S6 30 0 40z" fill="${t.wood}"/><path d="M40 40c2-9 12-12 24-12v12z" fill="${t.water}"/><path d="M36 0c-4 10 6 16 2 26s-8 10-8 14M48 0c-3 8 4 12 2 20" fill="none" stroke="${t.contour}" stroke-width="1"/><path d="M0 22c14-4 26 4 40-6s18-10 24-10" fill="none" stroke="${t.casing.primary}" stroke-width="5"/><path d="M0 22c14-4 26 4 40-6s18-10 24-10" fill="none" stroke="${t.road.primary}" stroke-width="3.4"/><path d="M6 40c4-8 12-10 16-18s10-8 18-6" fill="none" stroke="${t.lines.hiking}" stroke-width="2"${isSolid(t.dashes.hiking) ? '' : ` stroke-dasharray="${t.dashes.hiking.map(v => v * 2).join(' ')}"`}/></svg>`;
$('templates').innerHTML = THEME_IDS.map(id => `<button type="button" role="radio" data-template="${id}">${preview(THEMES[id])}<span>${THEMES[id].name}</span></button>`).join('');
for (const button of $('templates').querySelectorAll('button')) button.onclick = () => { settings.template = button.dataset.template; updateSettings(); };
// Restyle the running map in place (template or cycling map changed): setStyle
// would drop the route, places and overlays.
let shownLook = null, shownRocks = rocksUrl();
const look = () => `${settings.template}/${settings.bike}/${settings.official}/${settings.interval}/${rockShown}`;
function restyle() {
  shownLook = look();
  const next = currentStyle(), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const layer of next.layers) {
    if (!map.getLayer(layer.id)) continue;
    // Official grades change which trails the route layers draw.
    if (layer.filter && !same(map.getFilter(layer.id), layer.filter)) map.setFilter(layer.id, layer.filter);
    for (const [key, value] of Object.entries(layer.paint || {})) if (!same(map.getPaintProperty(layer.id, key), value)) map.setPaintProperty(layer.id, key, value);
  }
  map.setSky(next.sky);
  for (const [id, paint] of Object.entries(overlayPaint(settings.template))) if (map.getLayer(id)) for (const [key, value] of Object.entries(paint)) map.setPaintProperty(id, key, value);
}
function updateSettings() {
  remember('settings', settings);
  if (rockShown && !(settings.geology && settings.geologyStyle === 'rocks')) rockShown = null;
  const t = theme(settings.template), root = document.documentElement;
  root.dataset.theme = t.ui; root.dataset.text = $('text-size').value = settings.textSize;
  document.querySelector('meta[name="theme-color"]').content = t.ui === 'dark' ? '#1b1d1b' : '#1f4a3f';
  for (const button of $('templates').querySelectorAll('button')) button.setAttribute('aria-checked', String(button.dataset.template === settings.template));
  for (const key of ['hiking', 'track']) $(`${key}-key`).classList.toggle('solid', isSolid(t.dashes[key]));
  const COLOR_LAYERS = { hiking: ['hiking', 'steps', 'trail-numbers', ...ROUTE_LAYERS.filter(id => id !== 'routes-halo')], cycling: ['cycling'], track: ['tracks', 'tracks-paved', 'unpaved-roads'], footway: ['footways'] };
  for (const key of COLOR_KEYS) {
    const color = lineColor(settings, key);
    root.style.setProperty(`--${key}`, color);
    $(`${key}-color`).value = color;
    for (const layer of COLOR_LAYERS[key]) if (map?.getLayer(layer)) map.setPaintProperty(layer, map.getLayer(layer).type === 'symbol' ? 'text-color' : 'line-color', color);
  }
  for (const key of ['contours', 'hillshade', 'relief', 'slope', 'pois', 'services', 'bike', 'trails', 'official', 'terrain3d', 'skyline', 'center', 'weather', 'panoLights']) $(key).checked = settings[key];
  for (const input of document.querySelectorAll('[data-label]')) input.checked = settings.labels[input.dataset.label];
  $('official').disabled = !settings.trails;
  $('interval').value = settings.interval;
  for (const key of ['panoBuildings', 'panoStreets']) $(key).value = settings[key];
  $('walking').value = settings.walking; showPaces();
  $('toggle-3d').setAttribute('aria-pressed', String(settings.terrain3d));
  $('geology-options').hidden = !settings.geology;
  for (const b of $('geology-style').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.style === settings.geologyStyle));
  for (const b of $('pano-ground').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.ground === settings.panoGround));
  $('rock-legend').hidden = $('rock-legend-hint').hidden = settings.geologyStyle !== 'rocks';
  showRockShown();
  const base = baseMap(), next = BASE_MAPS[(BASE_MAPS.indexOf(base) + 1) % BASE_MAPS.length];
  for (const b of $('base-map').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.base === base));
  const baseButton = $('toggle-base');
  baseButton.classList.toggle('active', base !== 'map');
  baseButton.querySelector('use').setAttribute('href', BASE_ICONS[base]);
  baseButton.setAttribute('aria-label', `${BASE_NAMES[base]}: tap for ${BASE_NAMES[next].toLowerCase()}`);
  baseButton.title = `Show ${BASE_NAMES[next].toLowerCase()}`;
  const weather = weatherLayer();
  for (const b of $('weather-layer').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.weather === weather));
  for (const b of $('weather-bar').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.weather === weather));
  const weatherButton = $('toggle-weather');
  $('layer-tab').hidden = weather === 'none';
  weatherButton.classList.toggle('active', weather !== 'none');
  weatherButton.querySelector('use').setAttribute('href', WEATHER_ICONS[weather]);
  weatherButton.setAttribute('aria-label', weather === 'none' ? 'Weather layers' : `Weather layers: ${WEATHER_NAMES[weather].toLowerCase()}`);
  $('slope-key').hidden = !settings.slope;
  showCenter(); showCredit();
  if (!map?.getLayer('hillshade')) return;
  queueMicrotask(showWeatherBusy);
  radar.setEnabled(settings.radar && !rainForecastShown()); radarLightning.setEnabled(settings.radar && !rainForecastShown()); rainForecast?.setEnabled(rainForecastShown(), settings.rainView === 'radar' ? undefined : settings.rainView); snow.setEnabled(settings.snow); storms.setEnabled(settings.storms); wind.setEnabled(settings.wind); temperature.setEnabled(settings.temperature); cloud.setEnabled(settings.cloud); avalanche.setEnabled(settings.avalanche);
  if (shownLook !== look()) restyle();
  if (map.getSource('rocks') && shownRocks !== rocksUrl()) replaceRocks();
  // Routes on or off: base tiles with or without the trail attributes.
  if (shellReady && map.getSource('basemap') && shownBase !== baseUrl()) { shownBase = baseUrl(); map.getSource('basemap').setTiles([shownBase]); }
  for (const [ids, visible] of [[CONTOUR_LAYERS, settings.contours], [['hillshade'], settings.hillshade && !settings.aerial], [['relief-tint'], settings.relief && !settings.aerial], [['slope'], settings.slope], [['aerial'], settings.aerial], [['geology'], settings.geology && settings.geologyStyle === 'maps'], [['rocks-world-coarse', 'rocks-world', 'rocks'], settings.geology && settings.geologyStyle === 'rocks'], [['buildings'], !settings.aerial], [['outdoor-points', 'huts', 'parking'], settings.pois], [['services', 'inns'], settings.services], [['tracks-paved', 'unpaved-roads'], settings.bike], [ROUTE_LAYERS, settings.trails], [['trail-numbers'], !settings.trails]]) {
    for (const id of ids) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  }
  const terrainOn = !!map.getTerrain();
  if (settings.terrain3d !== terrainOn) {
    map.setTerrain(settings.terrain3d ? { source: 'terrain', exaggeration: 1 } : null);
    // Tilted views need contour levels on coarser tiles (contourUrl).
    contourSpec = contourSource(); map.getSource('contour')?.setTiles(contourSpec.tiles);
    map.easeTo({ pitch: settings.terrain3d ? 60 : 0, duration: 700 });
    patchTerrain(map);
  }
  updatePositionMarker(null);
}
for (const key of COLOR_KEYS) $(`${key}-color`).oninput = event => { const value = event.target.value.toLowerCase(); settings[key] = value === theme(settings.template).lines[key] ? null : value; updateSettings(); };
for (const key of ['contours', 'hillshade', 'relief', 'slope', 'pois', 'services', 'bike', 'trails', 'official', 'terrain3d', 'skyline', 'center', 'weather', 'panoLights']) $(key).onchange = event => { settings[key] = event.target.checked; updateSettings(); if (key === 'skyline' || key === 'weather' || key === 'panoLights') viewer.redraw(); };
for (const input of document.querySelectorAll('[data-label]')) input.onchange = () => { settings.labels = { ...settings.labels, [input.dataset.label]: input.checked }; updateSettings(); viewer.redraw(); };
for (const key of ['panoBuildings', 'panoStreets']) $(key).onchange = event => { settings[key] = event.target.value; updateSettings(); viewer.redraw(); };
$('interval').onchange = event => {
  settings.interval = Number(event.target.value); updateSettings();
  contourSpec = contourSource(); map?.getSource('contour')?.setTiles(contourSpec.tiles);
};
$('text-size').onchange = event => { settings.textSize = event.target.value; updateSettings(); viewer.redraw(); planner.refresh(); };
$('walking').onchange = event => { settings.walking = event.target.value; updateSettings(); learner.settingsChanged(); planner.refresh(); };
// Pace: a slider over PACES, ½ to 2 in roughly even ratios (a log scale).
// The one on snow follows the other until it is moved; a learned one (pace-ui.js)
// is shown and cannot be moved.
function walkingPace() {
  const learned = learner?.result, pace = learned?.clean.pace ?? settings.pace;
  return { model: settings.walking, pace, snowPace: learned?.snow.pace ?? settings.snowPace ?? pace, learned: !!learned?.clean.pace };
}
function showPace(id, pace) { const near = PACES.reduce((a, b) => Math.abs(b - pace) < Math.abs(a - pace) ? b : a); $(id).value = String(PACES.indexOf(near)); $(`${id}-value`).textContent = `${Math.round(pace * 100)} %`; }
function showPaces() {
  const walk = walkingPace();
  showPace('pace', walk.pace); showPace('snow-pace', walk.snowPace);
  $('pace').disabled = !!learner?.result?.clean.pace; $('snow-pace').disabled = !!learner?.result?.snow.pace;
}
for (const [id, key] of [['pace', 'pace'], ['snow-pace', 'snowPace']]) {
  $(id).oninput = event => showPace(id, PACES[Number(event.target.value)]);
  $(id).onchange = event => { settings[key] = PACES[Number(event.target.value)]; updateSettings(); planner.refresh(); };
}
$('learn-pace').onchange = event => { settings.learnPace = event.target.checked; updateSettings(); learner.settingsChanged(); };
// Back to the template's own colours.
$('reset-colors').onclick = () => { for (const key of COLOR_KEYS) settings[key] = null; updateSettings(); };
$('toggle-3d').onclick = () => { settings.terrain3d = !settings.terrain3d; updateSettings(); };
// Base map: the map, aerial photos or the geological map, one at a time (they
// would cover each other). Kept as the aerial and geology settings, never both on.
const BASE_MAPS = ['map', 'aerial', 'geology'];
const BASE_NAMES = { map: 'Map', aerial: 'Aerial photos', geology: 'Geological map' };
const BASE_ICONS = { map: '#i-map', aerial: '#i-photo', geology: '#i-rock' };
const baseMap = () => settings.aerial ? 'aerial' : settings.geology ? 'geology' : 'map';
function setBaseMap(base) { settings.aerial = base === 'aerial'; settings.geology = base === 'geology'; updateSettings(); }
for (const b of $('base-map').querySelectorAll('button')) b.onclick = () => setBaseMap(b.dataset.base);
// Right column: the base-map button steps through them.
$('toggle-base').onclick = () => setBaseMap(BASE_MAPS[(BASE_MAPS.indexOf(baseMap()) + 1) % BASE_MAPS.length]);
// Weather layers, one at a time (each brings its own time bar): the rain
// radar and snow. Kept as the radar and snow settings, never both on.
const WEATHER_NAMES = { none: 'Off', radar: 'Rain radar', snow: 'Snow', storms: 'Thunderstorms', wind: 'Wind', temperature: 'Temperature', cloud: 'Fog', avalanche: 'Avalanches' };
const WEATHER_ICONS = { none: '#i-weather', radar: '#i-rain', snow: '#i-snow', storms: '#i-storm', wind: '#i-wind', temperature: '#i-temperature', cloud: '#i-fog', avalanche: '#i-avalanche' };
// Whole fields of forecasts (live-pack.js), and whether the rain layer shows theirs.
const pack = WEATHER_PACK ? weatherPack(WEATHER_PACK) : livePack();
const rainForecastShown = () => settings.radar && settings.rainView !== 'radar' && !!(pack?.ready || pack?.live);
function setRainView(view) { settings.rainView = view; updateSettings(); }
const weatherLayer = () => WEATHER_LAYERS.find(key => settings[key]) || 'none';
function setWeatherLayer(kind) { for (const key of WEATHER_LAYERS) settings[key] = key === kind; showLayerBar(true); updateSettings(); }
for (const b of $('weather-layer').querySelectorAll('button')) b.onclick = () => setWeatherLayer(b.dataset.weather);
// While the shown layer loads (its forecast, or its tiles), the weather
// button breathes (aria-busy, as Coelum's terrain buttons).
const WEATHER_OVERLAYS = { radar: () => [radar, radarLightning, rainForecast], snow: () => [snow], storms: () => [storms], wind: () => [wind], temperature: () => [temperature], cloud: () => [cloud], avalanche: () => [avalanche] };
let busyFrame = 0;
function showWeatherBusy() {
  if (busyFrame) return;
  busyFrame = requestAnimationFrame(() => {
    busyFrame = 0;
    const kind = weatherLayer(), busy = kind !== 'none' && !!map && (WEATHER_OVERLAYS[kind]?.() || []).some(o => o?.loading);
    $('toggle-weather').setAttribute('aria-busy', String(busy));
  });
}
// The weather button opens a column of them; tapping one shows it (or, if
// shown, hides it) and closes the column.
function showWeatherBar(open) {
  $('weather-bar').hidden = !open;
  $('toggle-weather').setAttribute('aria-expanded', String(open));
}
$('toggle-weather').onclick = () => showWeatherBar($('weather-bar').hidden);
for (const b of $('weather-bar').querySelectorAll('button')) b.onclick = () => {
  setWeatherLayer(weatherLayer() === b.dataset.weather ? 'none' : b.dataset.weather);
  showWeatherBar(false);
};
document.addEventListener('pointerdown', event => { if (!$('weather-bar').hidden && !event.target.closest('.weather-pick')) showWeatherBar(false); }, true);
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('weather-bar').hidden) { showWeatherBar(false); $('toggle-weather').focus(); } });
// The tab over the shown layer's bar: hide the bar for a clear map (the tab
// stays, with the layer's icon, to bring it back; choosing a layer shows it
// again) or turn the layer off. It follows the bar's height.
function showLayerBar(open) {
  document.body.classList.toggle('layer-bar-hidden', !open);
  const hide = $('layer-hide'), kind = weatherLayer();
  hide.setAttribute('aria-expanded', String(open));
  hide.setAttribute('aria-label', open ? "Hide the layer's bar" : `Show the bar of ${WEATHER_NAMES[kind]?.toLowerCase() ?? 'the layer'}`);
  hide.title = open ? 'Hide the bar' : 'Show the bar';
  hide.innerHTML = `<svg class="tab-layer" aria-hidden="true"><use href="${WEATHER_ICONS[kind] ?? '#i-weather'}"/></svg><svg aria-hidden="true"><use href="${open ? '#i-down' : '#i-up'}"/></svg>`;
}
$('layer-hide').onclick = () => showLayerBar(document.body.classList.contains('layer-bar-hidden'));
$('layer-off').onclick = () => setWeatherLayer('none');
const layerBarSize = new ResizeObserver(() => {
  const bar = [...document.querySelectorAll('.radar-bar')].find(b => b.offsetHeight);
  document.body.style.setProperty('--layer-bar-h', `${bar?.offsetHeight ?? 0}px`);
});
const watchLayerBars = () => { for (const bar of document.querySelectorAll('.radar-bar')) layerBarSize.observe(bar); };
for (const b of $('geology-style').querySelectorAll('button')) b.onclick = () => { settings.geologyStyle = b.dataset.style; updateSettings(); };
for (const b of $('pano-ground').querySelectorAll('button')) b.onclick = () => { settings.panoGround = b.dataset.ground; updateSettings(); viewer.setGround(); };
// The rock-type legend: one palette for every country.
$('rock-legend').replaceChildren(...globalThis.TerraGeology.ROCKS.map(rock => {
  const item = node('li'), button = node('button'), swatch = node('span', undefined, 'swatch');
  button.type = 'button'; button.dataset.rock = rock.id; button.onclick = () => showOnlyRock(rockShown === rock.id ? null : rock.id);
  swatch.style.background = rock.color; button.append(swatch, node('span', rock.label)); item.append(button); return item;
}));
// The rock tiles from another address: a new source, as MapLibre's setTiles on
// images fails to draw the tiles that had none before (where no national map is).
function replaceRocks() {
  shownRocks = rocksUrl();
  const order = map.getStyle().layers.map(layer => layer.id), style = currentStyle();
  map.removeLayer('rocks'); map.removeSource('rocks');
  map.addSource('rocks', style.sources.rocks);
  map.addLayer(style.layers.find(layer => layer.id === 'rocks'), order[order.indexOf('rocks') + 1]);
}
// One kind of rock highlighted on the map, the others greyed; null: all again.
function showOnlyRock(id) {
  rockShown = id;
  if (id) { settings.geologyStyle = 'rocks'; setBaseMap('geology'); } else updateSettings();
}
function showRockShown() {
  for (const b of $('rock-legend').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.rock === rockShown));
  const chip = $('rock-shown'), rock = globalThis.TerraGeology.ROCKS.find(r => r.id === rockShown);
  chip.hidden = !rock;
  if (rock) { chip.querySelector('.swatch').style.background = globalThis.TerraGeology.strong(rock.id); chip.querySelector('span').textContent = rock.label; }
}
$('rock-shown').onclick = () => showOnlyRock(null);

// --- Sheets --------------------------------------------------------------------
const SHEETS = ['point-sheet', 'route-sheet', 'places-sheet', 'log-sheet', 'settings-dialog', 'packs-dialog', 'sources-sheet', 'credits-sheet', 'corrections-sheet', 'here-sheet', 'friends-sheet', 'photo-place-sheet'];
const DOCK = { 'settings-dialog': 'open-settings', 'packs-dialog': 'open-packs', 'route-sheet': 'open-route', 'places-sheet': 'open-places', 'log-sheet': 'open-track' };
function openSheet(id) {
  if (openSheetId === 'point-sheet' && id !== 'point-sheet') corrections.leave();
  if (id !== 'photo-place-sheet') photos?.leavePlacing();
  openSheetId = id;
  // (A sheet opens at its own size, however it was left.)
  for (const sheet of SHEETS) { if (sheet !== id) $(sheet).style.maxHeight = ''; $(sheet).hidden = sheet !== id; }
  for (const [sheet, control] of Object.entries(DOCK)) $(control).classList.toggle('open', sheet === id);
  document.body.classList.toggle('sheet-open', !!id);
  if (id !== 'point-sheet') { pin?.remove(); pin = null; }
  if (id === 'packs-dialog') updateFrame(); else map?.getSource('download-preview')?.setData(EMPTY);
  showSavedAreas();
  showSources(id === 'sources-sheet');
  document.body.classList.toggle('routing', id === 'route-sheet');
  if (id === 'route-sheet') { planner.opened(); saved.opened(); }
  if (id === 'places-sheet') places.opened();
  if (id === 'corrections-sheet') corrections.opened();
  if (id === 'log-sheet') positions.opened();
  if (id === 'here-sheet') here.opened(); else here.closed();
  if (id === 'friends-sheet') friends.opened();
  showCenter();
}
const closeSheet = () => { if (openSheetId) openSheet(null); };
for (const sheet of SHEETS) $(sheet).querySelector('[data-close]').onclick = closeSheet;
document.addEventListener('keydown', event => { if (event.key === 'Escape' && openSheetId && !document.querySelector('dialog[open]') && !viewer.isOpen() && !search.isOpen()) closeSheet(); });
// Phones: drag a sheet by its header to make it lower or taller (the map
// stays usable above it); dragged below its header, it closes. Side panels
// (wide screens): swipe down to close.
const phone = matchMedia('(max-width: 759px)');
for (const sheet of SHEETS) {
  const box = $(sheet), head = box.querySelector('.sheet-head'); let drag = null;
  head.addEventListener('pointerdown', event => {
    if (event.target.closest('button, input, select, a, [role="radio"]')) return;
    drag = { y: event.clientY, height: box.getBoundingClientRect().height, moved: false };
    head.setPointerCapture?.(event.pointerId);
  });
  head.addEventListener('pointermove', event => {
    if (!drag || !phone.matches) return;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) < 6) return;
    drag.moved = true; box.classList.add('dragging');
    // (Never lower than the header and a strip of the sheet: the route's buttons stay.)
    box.style.maxHeight = `${Math.round(Math.max(head.offsetHeight + 72, Math.min(innerHeight * .88, drag.height - dy)))}px`;
  });
  const end = event => {
    if (!drag) return;
    const dy = event.clientY - drag.y, was = drag; drag = null; box.classList.remove('dragging');
    if (!phone.matches) { if (dy > 50) closeSheet(); return; }
    if (was.moved && was.height - dy < head.offsetHeight * .9) closeSheet();
    else if (!was.moved) box.style.maxHeight = box.style.maxHeight ? '' : `${head.offsetHeight + 96}px`;
  };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', () => { drag = null; box.classList.remove('dragging'); });
}
$('open-settings').onclick = () => openSheet(openSheetId === 'settings-dialog' ? null : 'settings-dialog');
$('open-credits').onclick = () => { openSheet('credits-sheet'); $('credits-sheet').querySelector('.sheet-body').scrollTop = 0; };
$('open-packs').onclick = () => {
  if (openSheetId === 'packs-dialog') { closeSheet(); return; }
  openSheet('packs-dialog');
  if (sourceText($('notice')).startsWith('Tip: tap the cloud')) $('notice').textContent = '';
  renderRegions().catch(error => notice(error.message));
  // Show the whole download frame above the sheet.
  requestAnimationFrame(() => { try { const c = visibleCenter(); fitFrame(areaBounds([c.lng, c.lat], Number($('area-radius').value))); } catch { /* frame shows its own error */ } });
};
$('open-places').onclick = () => openSheet(openSheetId === 'places-sheet' ? null : 'places-sheet');
$('open-route').onclick = () => {
  if (openSheetId === 'route-sheet') { closeSheet(); return; }
  openSheet('route-sheet');
  if (planner.hasRoute()) requestAnimationFrame(() => planner.fit());
};
// The visible part of the map, above (or beside) the open sheet: its middle,
// in pixels on the map (the grey cross is there, and a route point shown is
// put there).
const topBarBottom = () => document.querySelector('.top').getBoundingClientRect().bottom;
function visiblePoint() {
  const box = map.getContainer().getBoundingClientRect(), el = openSheetId && $(openSheetId);
  if (!el || el.hidden) return [box.width / 2, box.height / 2];
  const sheet = el.getBoundingClientRect();
  if (sheet.width < box.width * .7) return [(sheet.right + box.width) / 2, box.height / 2];
  // Halfway between the top bar and the sheet. (Its height, not its rectangle:
  // just after opening, its rise animation shifts it down.)
  return [box.width / 2, Math.max(60, (topBarBottom() + box.height - el.offsetHeight) / 2)];
}
const visibleCenter = () => map.unproject(visiblePoint());

// --- Status --------------------------------------------------------------------
let seenHere = {};
function coverageStatus() {
  if (!map) return;
  // The centre of the map left visible by an open sheet (where Show puts an area).
  const p = visibleCenter(), here = regions.find(region => areaContains(region, [p.lat, p.lng]));
  let text, state;
  if (here) { text = `${navigator.onLine ? 'Saved' : 'Offline'} · ${here.name}`; state = 'saved'; }
  else if (navigator.onLine) { text = shellReady ? 'Online map' : 'Online · offline saving unavailable'; state = 'online'; }
  else {
    text = 'Offline · this area is not saved'; state = 'missing';
    // (Seen before, and kept: the map and its routes work here.)
    const n = 2 ** 14, x = Math.floor((p.lng + 180) / 360 * n), y = Math.floor((1 - Math.asinh(Math.tan(p.lat * RAD)) / Math.PI) / 2 * n), key = `${x}/${y}`;
    if (seenHere.key === key && seenHere.kept) { text = 'Offline · recently viewed map'; state = 'saved'; }
    else if (seenHere.key !== key && shellReady) {
      seenHere = { key, kept: false };
      fetch(autoUrl('base').replace('{z}', 14).replace('{x}', x).replace('{y}', y)).then(r => { if (seenHere.key === key && r.ok && r.headers.get('x-terra-missing') !== '1') { seenHere.kept = true; coverageStatus(); } }).catch(() => { seenHere = {}; });
    }
  }
  $('connection').textContent = text; $('open-packs').dataset.state = state; $('open-packs').title = `${text} · Offline maps`;
  $('open-packs').querySelector('use').setAttribute('href', state === 'saved' ? '#i-saved' : state === 'missing' ? '#i-cloud-off' : '#i-cloud');
  $('terrain-status').textContent = here?.terrain ? 'Offline panoramas available here' : navigator.onLine ? 'Panoramas computed online' : 'Panoramas need a saved area here';
  $('pack-count').textContent = regions.length; $('pack-count').dataset.n = regions.length;
}
for (const event of ['online', 'offline']) window.addEventListener(event, () => { coverageStatus(); showSavedAreas(); });

// --- Map centre: grey cross, elevation and coordinates -----------------------------
// The point under the cross (with 3D terrain, the ground point there).
function centerPoint() {
  const p = visibleCenter();
  return [p.lat, ((p.lng + 540) % 360) - 180];
}
let centerFrame = 0, centerQuery = 0;
// The slope layer's colours, over the map; a tap says what they can and cannot show.
$('slope-key').innerHTML = `<b>Slope</b>${SLOPE_CLASSES.map(([deg, colour]) => `<span><i style="background:${colour}"></i>${deg}°</span>`).join('')}`;
$('slope-key').onclick = () => notice('Slope over about 50 m, from the elevation model: cliffs, gullies and short steps look gentler or are missing. It does not tell whether a slope is safe.');
addEventListener('online', () => { if (settings.slope) map?.getSource('slope')?.setTiles(['terra-slope://{z}/{x}/{y}']); });
function showCenter() {
  const on = !!(map && settings.center);
  $('crosshair').hidden = $('center-readout').hidden = !on;
  document.querySelector('.top .bar').classList.toggle('centred', on);
  if (!on || centerFrame) return;
  centerFrame = requestAnimationFrame(() => {
    centerFrame = 0;
    // The cross moves with the open sheet (to the middle of the map left visible).
    const [x, y] = visiblePoint(), cross = $('crosshair');
    cross.style.left = `${x}px`; cross.style.top = `${y}px`;
    const [lat, lon] = centerPoint(), query = ++centerQuery;
    $('center-place').textContent = formatPlace([lat, lon]);
    elevationAt(lat, lon).then(value => {
      if (query !== centerQuery) return;
      $('center-height').textContent = Number.isFinite(value) ? `${Math.round(value).toLocaleString()} m` : '– m';
    });
  });
}
// (With the cross on your position, "Where am I" instead of the place.)
$('center-readout').onclick = () => {
  const [x, y] = visiblePoint();
  if (onMe({ x, y }, 14, { lifted: false })) { here.open(); return; }
  const [lat, lon] = centerPoint(); showPoint({ lat, lon });
};

// --- Inspecting the map ----------------------------------------------------------
const ROUTE_LAYERS = ['routes-halo', 'routes', 'routes-demanding', 'routes-difficult', 'route-numbers'];
// Trail difficulty (OSM sac_scale), as shown when a trail is tapped.
const SAC_SCALE = ['', 'T1 · hiking', 'T2 · mountain hiking', 'T3 · demanding mountain hiking', 'T4 · alpine hiking', 'T5 · demanding alpine hiking', 'T6 · difficult alpine hiking'];
function routeRows(box) {
  if (!settings.trails) return null;
  const layers = ['routes', 'routes-demanding', 'routes-difficult'].filter(id => map.getLayer(id));
  const p = layers.length && map.queryRenderedFeatures(box, { layers })[0]?.properties;
  if (!p) return null;
  const rows = [];
  if (p.trail_refs) rows.push(['Hiking routes', String(p.trail_refs).replace('/', ' · ')]);
  // The grade the map shows first; the other source's, when it has one, after it.
  const official = globalThis.TerraTrails.OFFICIAL[+p.trail_off], osm = +p.trail_vf ? 'Via ferrata' : SAC_SCALE[+p.trail_sac];
  const officialRow = official && [`Official grade (${official.source})`, official.label], osmRow = osm && [settings.official && official ? 'Difficulty (OpenStreetMap)' : 'Difficulty', osm];
  for (const row of settings.official ? [officialRow, osmRow] : [osmRow, officialRow]) if (row) rows.push(row);
  return rows;
}
const PICK = ['saved-places', 'own-corrections', 'peaks', 'huts', 'inns', 'outdoor-points', 'services', 'place-names', 'water-names', 'waterway-names', 'cycling', 'hiking', 'steps', 'tracks', 'footways', 'aerialway', 'rail', 'roads', 'bridges', 'waterway', 'water'];
const KIND = { path: 'Trail', track: 'Track', cycleway: 'Cycle path', footway: 'Footpath', steps: 'Steps', via_ferrata: 'Via ferrata', bridleway: 'Bridleway', pedestrian: 'Pedestrian street', peak: 'Peak', saddle: 'Mountain pass', volcano: 'Volcano', alpine_hut: 'Alpine hut', wilderness_hut: 'Bivouac / unstaffed hut', drinking_water: 'Drinking water', water_point: 'Water point', spring: 'Spring', viewpoint: 'Viewpoint', camp_site: 'Campsite', guidepost: 'Signpost', aerialway: 'Cable car / lift', motorway: 'Motorway', trunk: 'Trunk road', primary: 'Main road', secondary: 'Secondary road', tertiary: 'Local road', minor: 'Minor road', service: 'Service road', city: 'City', town: 'Town', village: 'Village', hamlet: 'Hamlet', suburb: 'District', river: 'River', stream: 'Stream', lake: 'Lake' };
function describe(feature) {
  const p = feature.properties, layer = feature.layer.id;
  const kind = p.shelter_type === 'basic_hut' ? 'Basic hut / shelter' : KIND[p.subclass] || KIND[p.class] || humanize(p.subclass || p.class || layer);
  const bike = layer === 'cycling' ? 'Cycle path' : null;
  return { title: p['name:latin'] || p.name || p.ref || bike || kind, kind: bike && p.name ? `${kind} · cycling` : kind };
}
// The point of a line (as drawn) nearest to [lon, lat].
function onLine({ type, coordinates }, [lon, lat]) {
  const k = Math.cos(lat * Math.PI / 180); let best = [lon, lat], bestD = Infinity;
  for (const line of type === 'LineString' ? [coordinates] : coordinates) for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], dx = (line[i][0] - ax) * k, dy = line[i][1] - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((lon - ax) * k * dx + (lat - ay) * dy) / l2)) : 0;
    const x = ax + (line[i][0] - ax) * t, y = ay + dy * t, d = Math.hypot((x - lon) * k, y - lat);
    if (d < bestD) { best = [x, y]; bestD = d; }
  }
  return best;
}
function inspect(event) {
  const layers = PICK.filter(id => map.getLayer(id)), r = 10;
  const box = [[event.point.x - r, event.point.y - r], [event.point.x + r, event.point.y + r]];
  const features = map.queryRenderedFeatures(box, { layers });
  // By layer, but of the icons under the finger (an inn at a pass) the closest.
  const ICONS = ['peaks', 'huts', 'inns', 'outdoor-points', 'services'], order = f => layers.indexOf(ICONS.includes(f.layer.id) ? 'peaks' : f.layer.id);
  const away = f => { if (!ICONS.includes(f.layer.id) || f.geometry.type !== 'Point') return 0; const p = map.project(f.geometry.coordinates); return Math.hypot(p.x - event.point.x, p.y - event.point.y); };
  features.sort((a, b) => order(a) - order(b) || away(a) - away(b));
  const feature = features[0], route = !feature || feature.geometry.type !== 'Point' ? routeRows(box) : null;
  let lat = event.lngLat.lat, lon = event.lngLat.lng;
  if (feature?.geometry.type === 'Point') [lon, lat] = feature.geometry.coordinates;
  else if (feature?.geometry.type.endsWith('LineString')) [lon, lat] = onLine(feature.geometry, [lon, lat]);
  if (feature?.geometry.type !== 'Point' && mine.identify(event.point, event.lngLat)) return;
  if (!feature) { showPoint(route ? { lat, lon, title: 'Trail', kind: 'Trail', rows: route } : { lat, lon }); return; }
  if (feature.layer.id === 'saved-places') { showPoint({ placeId: feature.properties.id }); return; }
  if (feature.layer.id === 'own-corrections') {
    const c = corrections.point(feature.properties.id);
    if (c) { showPoint({ ...c, rows: route || [] }); return; }
  }
  const { title, kind } = describe(feature), p = feature.properties;
  const rows = [...featureRows(p).filter(([name]) => !['Type', 'Detail', 'Elevation (m)'].includes(name)), ...(route || [])];
  showPoint({ lat, lon, title, kind, subclass: p.subclass || p.class, rows, elevation: Number.isFinite(+p.ele) && p.ele !== null && p.ele !== '' ? +p.ele : null, note: waterNote(p.subclass) || waterNote(p.class) });
}
const waterNote = type => ['drinking_water', 'water_point', 'spring'].includes(type) ? 'Mapped water point: current supply and potability are not verified.' : '';
const pointWeather = weatherPanel($('point-weather'), { tile: (x, y, zoom) => demTile(x, y, zoom) });
let shownPoint = null, sharedPlace = null;
function showPoint(options) {
  shownPoint = options;
  let { lat, lon, title, kind, subclass, rows = [], elevation = null, note = '', placeId, correction } = options;
  // A saved place (by id, or the one at this point) shows its own name and type.
  const saved = placeId ? places.get(placeId) : places.near(lat, lon);
  if (saved) { lat = saved.lat; lon = saved.lon; if (!Number.isFinite(elevation)) elevation = saved.elevation; }
  else if (placeId) return;
  // While a photo is put on the map, a point tapped or found goes under it.
  if (photos?.placing()) { revealPlace([lat, lon]); return; }
  pointPlace = [lat, lon];
  pointElevation = Number.isFinite(elevation) ? elevation : null;
  openSheet('point-sheet');
  pin?.remove(); pin = null;
  // Saved places have their own pin on the map (unless hidden there).
  if (!saved || !places.drawn(saved)) {
    const el = node('div', undefined, 'pin');
    el.innerHTML = '<svg viewBox="0 0 30 40" aria-hidden="true"><path class="body" d="M15 1.2C7.4 1.2 1.2 7.2 1.2 14.7c0 9.6 11.3 20.8 12.8 22.2a1.4 1.4 0 0 0 2 0c1.5-1.4 12.8-12.6 12.8-22.2C28.8 7.2 22.6 1.2 15 1.2Z"/><circle class="eye" cx="15" cy="14.6" r="5"/></svg>';
    pin = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 1] }).setLngLat([lon, lat]).addTo(map);
  }
  $('point-title').textContent = saved ? placeTitle(saved) : title || 'Selected place';
  $('point-kind').textContent = saved ? [placeLabel(saved), saved.kind && saved.kind !== placeTitle(saved) ? saved.kind : null].filter(Boolean).join(' · ') : kind || 'Point on the map';
  $('point-kind').hidden = !saved && !!title && title === kind;
  const list = $('point-rows'); list.replaceChildren();
  const add = (name, value) => { const dt = node('dt', name), dd = node('dd', value); list.append(dt, dd); return dd; };
  const height = add('Elevation', Number.isFinite(elevation) ? `${Math.round(elevation).toLocaleString()} m` : '…');
  const ground = Number.isFinite(elevation) ? Promise.resolve(elevation) : elevationAt(lat, lon).catch(() => null);
  if (!Number.isFinite(elevation)) ground.then(value => { if (pointPlace?.[0] === lat) height.textContent = Number.isFinite(value) ? `≈ ${Math.round(value).toLocaleString()} m (terrain model)` : 'Unavailable offline here'; });
  const slope = add('Slope', '…');
  slopeAt(demTile, lat, lon).then(at => { if (!at) throw new Error('no slope'); slope.textContent = at.slope < 3 ? tf('Almost flat') : tf('{1}° ({2} %), facing {3}', Math.round(at.slope), Math.round(Math.tan(at.slope * RAD) * 100), aspectWord(aspectName(at.aspect))); }).catch(() => { slope.previousElementSibling?.remove(); slope.remove(); });
  pointWeather.show(lat, lon, ground);
  resetNature(lat, lon, ground);
  const position = add('Position', formatPlace([lat, lon]));
  const contactKind = saved ? saved.kind : subclass || kind, hut = isHut(contactKind), staffed = hasContacts(contactKind);
  // A saved place is looked up by the name the map gives it, never by yours.
  const mapped = saved ? mapNameAt(lat, lon) : title && title !== kind ? title : null, group = mapped || staffed || hut ? featureGroup(subclass || saved?.kind, kind) : null;
  showMapLinks({ lat, lon, name: mapped, group });
  // What a link to this place says: its name (yours, for a saved one), the map's type and its height; never your comment.
  const label = saved ? saved.name : title !== kind ? title : '', mapKind = saved ? saved.kind : kind;
  sharedPlace = { lat, lon, name: label, type: Object.hasOwn(KIND, subclass ?? '') ? subclass : Object.keys(KIND).find(type => KIND[type] === mapKind) || '', elevation: pointElevation };
  corrections.show({ lat, lon, name: mapped, kind: contactKind === subclass ? kind : contactKind, subclass, staffed, group, saved: !!saved, id: correction, bare: saved ? !saved.kind || saved.kind === 'Point on the map' : !title && !kind });
  if (hut || staffed || group) showContacts(position.previousElementSibling, lat, lon, mapped, { hut, staffed, group, kind: contactKind === subclass ? kind : contactKind, subclass });
  if (geologyAvailable()) showRock(add('Rock', '…'), lat, lon);
  for (const [name, value] of rows) add(name, humanize(value));
  if (lastFix) add('Distance from you', formatDistance(distance(lastFix, [lat, lon])));
  if (saved) add('Saved', new Date(saved.updated).toLocaleDateString(getLocale()));
  $('point-note').textContent = note;
  places.show({ lat, lon, title: saved ? null : title, kind, subclass, elevation: pointElevation }, saved);
  photos?.at([lat, lon]);
  drawRouteButton();
  const area = panoramaArea([lat, lon]);
  $('point-panorama').disabled = !area;
  $('point-panorama').title = area ? '' : 'Needs a connection or an offline area with panorama terrain';
  // Keep the pin above the sheet.
  requestAnimationFrame(() => {
    const sheet = $('point-sheet').getBoundingClientRect(), at = map.project([lon, lat]);
    if (sheet.width > innerWidth * .7 && at.y > sheet.top - 50) map.panBy([0, at.y - sheet.top / 2], { duration: 300 });
  });
}
// The map's own name for what is at a point, if its tiles are loaded.
function mapNameAt(lat, lon) {
  let best = null, reach = 40;
  for (const f of mapNames()) { const d = distance([lat, lon], [f.lat, f.lon]); if (d < reach) { best = f.name; reach = d; } }
  return best;
}
// Small links to the place in other maps, and to its Wikipedia article once found.
function showMapLinks(place) {
  const { google, apple } = mapLinks(place);
  $('point-google').href = google; $('point-apple').href = apple;
  $('point-wikipedia').hidden = true; $('point-wikipedia').removeAttribute('href');
}
const PHONE_SOURCE = { user: 'Your own', osm: 'OpenStreetMap', overture: 'Overture' };
// Phones (tap to call), website and address of a hut, hotel or restaurant, above
// the position, and any feature's Wikipedia link. OpenStreetMap's numbers and
// Overture's where different, each with its source; you can confirm,
// delete or add one.
async function showContacts(before, lat, lon, name, { hut, staffed, group, kind, subclass }) {
  const current = () => pointPlace?.[0] === lat && pointPlace?.[1] === lon && before.isConnected;
  const add = (label, ...content) => { const dt = node('dt', label), dd = node('dd'); dd.append(...content); before.before(dt, dd); return dd; };
  const place = { lat, lon, name, kind, subclass };
  let osm = [], overture = [], status = staffed ? '…' : '', row = null, adding = false;
  const button = (label, icon, run, className) => { const b = node('button', undefined, className); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.innerHTML = `<svg aria-hidden="true"><use href="#${icon}"/></svg>`; b.onclick = run; return b; };
  const edited = (message, run) => {
    const old = myNumbers.get(place);
    run(); draw();
    if (message) notice(message, { label: 'Undo', run: () => { myNumbers.put(place, old); if (current()) draw(); } });
  };
  const draw = () => {
    const { numbers, hidden } = listNumbers({ osm, overture, edits: myNumbers.get(place) });
    if (!staffed && !numbers.length && !hidden) { row?.previousElementSibling.remove(); row?.remove(); row = null; return; }
    row ||= add('Phone'); row.className = 'phones'; row.replaceChildren();
    for (const { text, dial, source, confirmed } of numbers) {
      const line = node('div', undefined, 'phone'), a = node('a', formatPhone({ text, dial })), from = node('small', PHONE_SOURCE[source]);
      a.href = `tel:${dial}`; a.translate = false;
      const ok = button(confirmed ? 'Confirmed by you: tap to undo' : 'Confirm this number', 'i-check', () => edited('', () => myNumbers.confirm(place, dial, !confirmed)), 'phone-ok');
      ok.setAttribute('aria-pressed', confirmed);
      line.append(a, from, ok, button('Delete this number', 'i-close', () => edited('Number deleted.', () => myNumbers.remove(place, dial))));
      row.append(line);
    }
    if (!numbers.length && status) row.append(node('div', status, 'phone-status'));
    if (adding) { row.append(form()); return; }
    const more = node('div', undefined, 'phone-more'), plus = node('button', 'Add a number');
    plus.type = 'button'; plus.onclick = () => { adding = true; draw(); row.querySelector('input').focus(); };
    more.append(plus);
    if (hidden) { const back = node('button', 'Restore deleted'); back.type = 'button'; back.onclick = () => edited('', () => myNumbers.restore(place)); more.append(back); }
    row.append(more);
  };
  const form = () => {
    const f = node('form', undefined, 'phone-form'), input = node('input');
    input.type = 'tel'; input.maxLength = 40; input.autocomplete = 'off'; input.placeholder = '+39 …'; input.setAttribute('aria-label', 'Phone number');
    const save = button('Save', 'i-check', undefined); save.type = 'submit';
    f.append(input, save, button('Cancel', 'i-close', () => { adding = false; draw(); }));
    f.onsubmit = event => {
      event.preventDefault();
      if (!myNumbers.add(place, input.value)) { notice('This is not a phone number.'); return; }
      adding = false; draw();
    };
    return f;
  };
  // The mapped website, or yours instead ('': you noted that it is wrong).
  let site = null;
  const website = mapped => {
    const own = corrections.website(), url = own ?? mapped;
    site?.previousElementSibling.remove(); site?.remove(); site = null;
    if (!url) return;
    const a = node('a', new URL(url).hostname.replace(/^www\./, ''));
    a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.translate = false; a.className = 'website';
    site = add('Website', a);
    if (own) site.append(' ', node('small', PHONE_SOURCE.user));
  };
  // What arrives while you type a number must not take the field away.
  const update = () => { if (!adding) draw(); };
  // The numbers in Terra's own files first: they need no connection.
  if (hut || staffed) {
    if (hut) [osm, overture] = await Promise.all([hutPhones(lat, lon, readHuts).catch(() => []), staffed ? loadOvertureHuts().then(huts => overturePhones(lat, lon, huts)) : []]);
    else overture = (await loadOverturePlaces())(place);
    if (!current()) return;
    if (osm.length) place.mapped = osm.map(p => p.dial);
    draw();
    if (staffed) website(null);
  }
  if (!group) return;
  let found;
  try { found = await contactsOf({ lat, lon, name, group, current }); }
  catch { if (current() && staffed) { status = navigator.onLine ? 'Unavailable right now' : 'Needs a connection'; update(); } return; }
  if (!current()) return;
  if (found?.wiki) { $('point-wikipedia').href = found.wiki; $('point-wikipedia').hidden = false; }
  if (!staffed) return;
  if (!osm.length) osm = found?.phones || [];
  if (found) { corrections.found(found); place.mapped = osm.map(p => p.dial); place.osm = found.osm; }
  status = 'Not listed'; update();
  website(found?.website);
  if (found?.hours) add('Opening hours', found.hours).translate = false;
  if (found?.address) add('Address', found.address).translate = false;
}
// The rock at the point (online only): type and formation, age, and on tap
// the map's own description and its source. The row goes when no map answers.
function showRock(dd, lat, lon) {
  dd.classList.add('rock');
  rockAt(lat, lon).then(rock => {
    if (pointPlace?.[0] !== lat || pointPlace?.[1] !== lon || !dd.isConnected) return;
    if (!rock) { dd.previousElementSibling?.remove(); dd.remove(); return; }
    const details = node('details'), summary = node('summary');
    // "Granite · Granito" says the same thing twice; keep one.
    const same = rock.rock && rock.name.toLowerCase().startsWith(rock.rock.toLowerCase().slice(0, 5));
    if (rock.rock && !same) summary.append(node('b', rock.rock), ' · ');
    summary.append(node(same || !rock.rock ? 'b' : 'span', rock.name));
    summary.append(node('span', '›', 'chev'));
    const age = formatAge(rock.age);
    if (age) summary.append(node('small', age));
    if (!rock.rock) summary.append(node('small', 'A name from the map, which does not say what rock it is.'));
    details.append(summary);
    // What the rock is, with a picture: loaded when opened.
    const guide = node('div', undefined, 'rock-guide');
    details.append(guide);
    details.addEventListener('toggle', () => { if (details.open) showRockGuide(guide, rock, [lat, lon]).catch(() => {}); }, { once: true });
    details.append(node('p', 'From the geological map', 'rock-title'));
    for (const [label, text] of [[rock.rock ? 'Formation' : 'Name', rock.name], ...rock.details]) { const p = node('p'), said = node('span', text, 'rock-said'); said.translate = false; const head = node('span', `${t(label)}: `); head.translate = false; p.append(head, said); details.append(p); }
    const source = node('p', rock.source, 'rock-source');
    if (rock.link) { const a = node('a', 'More'); a.href = rock.link; a.target = '_blank'; a.rel = 'noopener'; source.append(' · ', a); }
    details.append(source);
    dd.replaceChildren(details);
  });
}
const showGeology = async (rock, options) => (await import('./geology-page.js')).openGeology($('geology-page'), rock, { language: getLanguage(), ...options });
$('open-geology').onclick = () => showGeology(null).catch(() => {});
async function showRockGuide(box, rock, place) {
  const [{ rockText, rockFigure, formationArticle }, { unitOf, RANKS, pick }, { timeText }] = await Promise.all([import('./rock-guide.js'), import('./time-scale.js'), import('./time-texts.js')]);
  const language = getLanguage(), figure = rockFigure(rock.rock, rock.rock, 'A typical example, not this place');
  if (figure) box.append(figure);
  const say = (title, text) => { const h = node('p', title, 'rock-title'), p = node('p', text, 'rock-text'); h.translate = p.translate = false; box.append(h, p); };
  const about = rockText(rock.rock, language), unit = unitOf(rock.age);
  if (about) say(t(rock.rock), about);
  if (unit) say(`${pick(RANKS[unit.rank], language)}: ${pick(unit.names, language)}`, timeText(unit, language).short);
  const links = node('p', undefined, 'rock-more');
  for (const [tab, label] of [about && ['rock', 'Minerals and composition'], ['time', 'Geological time scale']].filter(Boolean)) {
    const b = node('button', label); b.type = 'button'; b.onclick = () => showGeology(rock, { tab, place }); links.append(b);
  }
  const kind = rockClass(rock.rock);
  if (kind) { const b = node('button', 'Highlight on the map'); b.type = 'button'; b.onclick = () => showOnlyRock(kind); links.append(b); }
  box.append(links);
  const article = await formationArticle(rock).catch(() => null);
  if (article) { const p = node('p'), a = node('a', rock.name); a.href = article; a.target = '_blank'; a.rel = 'noopener'; a.translate = false; p.append(node('span', 'Wikipedia'), ' · ', a); box.append(p); }
}

// Nature here: plants and animals often seen around, asked when opened.
const nature = createNature({ load: () => remembered('nature', {}), save: value => remember('nature', value),
  // (Coarser tiles than elsewhere: 50 m on the ground, a few for 20 km around.)
  heightAt: (lat, lon) => elevationAt(lat, lon, 10) });
const natureBox = $('point-nature'), natureBody = natureBox.querySelector('.nature-body');
let naturePlace = null;
// Saved with routes (nature-saved.js): their species, and their photos, shown from the device.
const natureRoutes = () => regions.filter(region => region.strip).map(region => region.id);
let naturePhotos = [];
async function keptPhoto(photo) { const image = await savedPhoto(photo.small, natureRoutes()); if (!image) return null; const url = URL.createObjectURL(image); naturePhotos.push(url); return url; }
function resetNature(lat, lon, ground) { for (const url of naturePhotos) URL.revokeObjectURL(url); naturePhotos = []; naturePlace = { lat, lon, ground }; natureBox.hidden = !natureAvailable(); natureBox.open = false; natureBody.replaceChildren(); }
natureBox.addEventListener('toggle', () => { if (natureBox.open && naturePlace && !natureBody.childElementCount) showNature(naturePlace); });
async function showNature(place) {
  const language = getLanguage(), at = { lat: place.lat, lon: place.lon, language };
  const status = node('p', 'Looking for plants and animals…', 'hint'), areas = node('p', undefined, 'nature-areas');
  areas.hidden = true;
  natureBody.replaceChildren(areas, status);
  nature.areas(at).then(found => {
    if (!found.length) return;
    areas.append(node('span', 'Protected area'));
    for (const area of found) { const name = node(area.link ? 'a' : 'b', area.name); name.translate = false; if (area.link) { name.href = area.link; name.target = '_blank'; name.rel = 'noopener'; } areas.append(' · ', name); }
    areas.hidden = false;
  }).catch(() => { /* only a line less */ });
  let found;
  try {
    const elevation = await place.ground, live = nature.species({ ...at, elevation }), kept = () => nearestNature({ ...at, elevation }, natureRoutes());
    // Without an answer, or while a weak signal keeps it waiting: what a saved route has for a place like this.
    const late = new Promise(resolve => setTimeout(resolve, navigator.onLine ? 6000 : 0)).then(kept).then(saved => saved || live);
    found = await Promise.race([live.catch(async error => { const saved = await kept(); if (saved) return saved; throw error; }), late]);
  }
  // Emptied when closed, so opening again asks again.
  catch { status.textContent = navigator.onLine ? 'Unavailable right now' : 'Needs a connection'; natureBox.addEventListener('toggle', () => { if (naturePlace === place && !natureBox.open) natureBody.replaceChildren(); }, { once: true }); return; }
  if (naturePlace !== place) return;
  status.remove();
  const metres = m => m.toLocaleString(getLocale());
  for (const [title, { species, year, radius, band }] of [['Flowers and trees', found.plants], ['Animals', found.animals]]) {
    if (!species.length) continue;
    const head = node('h3', title), where = [band ? `between ${metres(band[0])} and ${metres(band[1])} m` : 'at any altitude (height unknown here)', year ? 'all year (few in this season)' : found.saved && !found.saved.inSeason ? 'in another season' : 'in this season', `within ${radius} km`];
    head.append(' ', node('small', where.join(' · ')));
    const list = node('div', undefined, 'species'), cards = species.map(s => speciesCard(s, at));
    const add = part => { for (const card of part) list.append(...card); };
    add(cards.slice(0, 6)); natureBody.append(head, list);
    if (cards.length > 6) { const more = node('button', 'Show more', 'species-all'); more.type = 'button'; more.onclick = () => { more.remove(); add(cards.slice(6)); }; natureBody.append(more); }
  }
  const some = found.plants.species.length + found.animals.species.length;
  natureBody.append(node('p', some ? 'Those reported by the most people come first; other species live here too. Never eat a plant or mushroom identified from here.' : 'No confirmed observations around here at this altitude.', 'hint'));
  if (found.saved) natureBody.append(node('p', `Saved with a route on ${new Date(found.saved.at).toLocaleDateString(getLocale())}, for a place ${found.saved.km.toLocaleString(getLocale(), { maximumFractionDigits: 1 })} km away.`, 'hint'));
  const source = node('p', undefined, 'hint'), link = node('a', 'All species seen here (iNaturalist)');
  link.href = allSpeciesLink(at); link.target = '_blank'; link.rel = 'noopener'; source.append(link); natureBody.append(source);
}
// A species' small photo and name; tapped, the whole photo with its author.
function speciesCard(s, place) {
  const { language } = place;
  const card = node('button', undefined, 'species-card'), name = node('span', s.name), more = node('figure', undefined, 'species-more');
  card.type = 'button'; card.setAttribute('aria-expanded', 'false'); card.translate = false; more.hidden = true;
  if (s.photo) {
    const img = node('img'); img.alt = ''; img.loading = 'lazy'; keptPhoto(s.photo).then(kept => { img.src = kept || s.photo.small; });
    // A "no derivatives" photo is shown whole, not cropped.
    if (/ND/.test(s.photo.licence)) img.className = 'whole';
    img.onerror = () => img.replaceWith(node('i'));
    card.append(img);
  } else card.append(node('i'));
  card.append(name);
  card.onclick = () => {
    const open = more.hidden;
    for (const other of natureBody.querySelectorAll('.species-more')) { other.hidden = true; other.previousElementSibling.setAttribute('aria-expanded', 'false'); }
    more.hidden = !open; card.setAttribute('aria-expanded', String(open));
    if (!open || more.childElementCount) return;
    if (s.photo) {
      const img = node('img'); img.alt = s.name; img.translate = false; more.append(img);
      // Offline, the small one saved with a route.
      img.onerror = async () => { img.onerror = () => img.remove(); const kept = await keptPhoto(s.photo); if (kept) img.src = kept; else img.remove(); };
      img.src = s.photo.medium;
    }
    const caption = node('figcaption'), title = node('b', s.name), latin = node('i', s.latin), link = node('a', 'More on iNaturalist');
    title.translate = latin.translate = false; link.href = speciesLink(s.id, language); link.target = '_blank'; link.rel = 'noopener';
    caption.append(title, latin, link);
    if (s.photo) { const credit = node('small', `© ${s.photo.author} · ${s.photo.licence}`); credit.translate = false; caption.append(credit); }
    more.append(caption);
    speciesDetails(more, s, place);
    more.scrollIntoView({ block: 'nearest' });
  };
  return [card, more];
}
// Below its photo: Wikipedia's summary, classification, where and when it is seen.
async function speciesDetails(box, s, { lat, lon, language }) {
  const rows = node('dl', undefined, 'rows'), add = (label, text, own = true) => { const dd = node('dd', text); if (own) dd.translate = false; rows.append(node('dt', label), dd); return dd; };
  box.append(rows);
  if (s.low !== null) add('Mostly seen at', s.high - s.low < 100 ? `≈ ${s.low.toLocaleString(getLocale())} m` : `${s.low.toLocaleString(getLocale())}–${s.high.toLocaleString(getLocale())} m`);
  add('Reported here by', s.people === 1 ? '1 person' : `${s.people} people`, false);
  let more;
  try { more = await nature.details({ id: s.id, kind: s.kind, lat, lon, language }); } catch { return; }
  if (!more) return;
  if (more.summary) { const p = node('p', more.summary, 'species-text'); p.translate = false; rows.before(p); const from = node('p', 'Text: Wikipedia, CC BY-SA', 'hint'); p.after(from); }
  for (const [label, taxon] of [['Class', more.class], ['Order', more.order], ['Family', more.family]]) if (taxon) add(label, taxon.name === taxon.latin ? taxon.latin : `${taxon.name} (${taxon.latin})`);
  if (more.status) add('Conservation (IUCN)', more.status, false);
  const month = (m, style) => new Date(2001, m - 1, 15).toLocaleDateString(getLocale(), { month: style });
  // Consecutive months as a range, also across the new year.
  if (more.bloom.length) {
    const b = new Set(more.bloom), starts = more.bloom.filter(m => !b.has(m === 1 ? 12 : m - 1));
    add('In flower', starts.length ? starts.map(m => { let end = m; while (b.has(end % 12 + 1)) end = end % 12 + 1; return end === m ? month(m, 'short') : `${month(m, 'short')} – ${month(end, 'short')}`; }).join(', ') : '1–12');
  }
  if (more.months) {
    const chart = add('Seen in', ''), most = Math.max(...more.months), today = new Date().getMonth(); chart.className = 'months';
    more.months.forEach((n, i) => { const col = node('span'), bar = node('i'); bar.style.height = `${Math.round(n / most * 100)}%`; col.title = `${month(i + 1, 'long')}: ${n}`; if (i === today) col.className = 'now'; col.append(bar, node('small', month(i + 1, 'narrow'))); chart.append(col); });
  }
}
$('point-panorama').onclick = async () => {
  if (!pointPlace) return;
  // A mapped summit or hut elevation places the eye there, unless the
  // terrain model is higher (the eye must never be inside the ground).
  const [lat, lon] = pointPlace, model = pointElevation === null ? null : await elevationAt(lat, lon);
  openPanorama(pointElevation !== null && (!Number.isFinite(model) || pointElevation >= model - 5) ? [lat, lon, pointElevation] : pointPlace, $('point-title').textContent);
};
// Route here: from your position to the place, or the place added at the end
// of the planned route on the map.
let routeAsk = 0;
function drawRouteButton() {
  routeAsk++;
  const b = $('point-route'), extend = planner.extendable();
  b.disabled = false; b.setAttribute('aria-label', extend ? 'Add to route' : 'Route here');
  b.querySelector('use').setAttribute('href', extend ? '#i-route-add' : '#i-route');
  b.title = extend ? 'Add this place at the end of the route' : 'Plan a route from your position to this place';
}
$('point-route').onclick = async () => {
  if (!pointPlace) return;
  const [lat, lon] = pointPlace, b = $('point-route');
  if (planner.extendable()) { openSheet('route-sheet'); planner.extend([lon, lat]); return; }
  const ask = ++routeAsk;
  b.disabled = true; notice('Finding your position…');
  let from;
  try { from = await currentPosition(); }
  catch (error) {
    if (ask !== routeAsk) return;
    drawRouteButton();
    notice(error.code === 1 ? 'Location permission was denied.' : 'Your position is unavailable right now.');
    return;
  }
  // Another place opened, or the sheet closed, while waiting: not wanted any more.
  if (ask !== routeAsk) return;
  drawRouteButton();
  if (openSheetId !== 'point-sheet') return;
  openSheet('route-sheet');
  const undo = planner.start([from[1], from[0]], [lon, lat]);
  if (undo) notice('New route from your position.', { label: 'Undo', run: undo }); else notice('');
};
// Your position now, [lat, lon]: the map's own fix when recent, else asked of the device.
function currentPosition() {
  if (lastFix && Date.now() - lastFix.time < 30000) return Promise.resolve(lastFix);
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('No location')); return; }
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve([coords.latitude, coords.longitude]), reject, { enableHighAccuracy: true, timeout: 20000 });
  });
}
// The share symbol people know from their device: Apple's (iPads say they are Macs), or the one of Android and the web.
if (/Mac|iPhone|iPad|iPod/.test(navigator.platform)) for (const use of document.querySelectorAll('use[href="#i-share-link"]')) use.setAttribute('href', '#i-share-apple');
$('point-share').onclick = async () => {
  if (!sharedPlace) return;
  const done = await sendLink(placeLink(new URL('./', location.href).href, sharedPlace), sharedPlace.name || 'Terra');
  if (done === 'copied') notice('Link copied.'); else if (done === 'failed') notice('The link could not be copied.');
};
// A place or route from a link (share.js): the page's own address, or one
// pasted in the search.
function openLink(link) {
  if (viewer.isOpen()) viewer.close();
  if (search.isOpen()) search.close();
  if (link.kind === 'broken') { notice('This link is not complete: ask for it again.'); return; }
  if (link.kind === 'friend') { friends.add(link); return; }
  if (link.kind === 'join') { friends.invited(link.code); return; }
  if (link.kind === 'place') {
    const { lat, lon, name, elevation } = link, type = Object.hasOwn(KIND, link.type) ? link.type : undefined;
    map.jumpTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 14) });
    showPoint({ lat, lon, title: name || KIND[type], kind: KIND[type], subclass: type, elevation, note: waterNote(type) });
    return;
  }
  follow.stop(); openSheet('route-sheet');
  // (The planner shows the whole route above the sheet once the map is ready.)
  const all = link.points || link.parts.flat(), lons = all.map(p => p[0]), lats = all.map(p => p[1]);
  map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 50, maxZoom: 15, duration: 0 });
  const undo = planner.openShared(link);
  notice('Route opened from a link.', undo ? { label: 'Undo', run: undo } : undefined);
}
// The address is cleaned once read: a reload shows what you did since.
function openAddress() {
  const link = readLink(location.hash);
  if (!link) return;
  history.replaceState(null, '', location.pathname + location.search);
  openLink(link);
}
$('point-copy').onclick = async () => {
  const text = formatCoordinates(pointPlace);
  try { await navigator.clipboard.writeText(text); notice('Coordinates copied.'); } catch { notice(text); }
};
const distance = (a, b) => {
  const p = a[0] * RAD, q = b[0] * RAD, h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2;
  return 12742017.6 * Math.asin(Math.sqrt(Math.min(1, h)));
};
const formatDistance = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 2 : 1)} km`;

// Ground elevation from the same Terrarium tiles as the map (saved or online).
// demTile(x, y, zoom = 12): the tile's RGBA pixels ({ size, data }), one
// shared request per tile (the centre readout asks on every frame of a pan;
// the avalanche check reads all tiles along a route; the avalanche layer's
// slopes also read z11).
const DEM_ZOOM = 12, demTiles = new Map();
function demTile(x, y, zoom = DEM_ZOOM) {
  const key = `${zoom}/${x}/${y}`;
  let pending = demTiles.get(key);
  if (!pending) {
    const url = (shellReady ? autoUrl('dem') : 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp').replace('{z}', zoom).replace('{x}', x).replace('{y}', y);
    pending = (async () => {
      const response = await fetch(url); if (!response.ok) throw new Error('no tile');
      const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(bitmap, 0, 0); const result = { size: bitmap.width, data: g.getImageData(0, 0, bitmap.width, bitmap.height).data }; bitmap.close();
      return result;
    })();
    if (demTiles.size > 24) demTiles.delete(demTiles.keys().next().value);
    demTiles.set(key, pending);
    // A failed tile (offline, missing) is not remembered: retry next time.
    pending.catch(() => { if (demTiles.get(key) === pending) demTiles.delete(key); });
  }
  return pending;
}
async function elevationAt(lat, lon, zoom = DEM_ZOOM) {
  try {
    const n = 2 ** zoom, fx = (lon + 180) / 360 * n, fy = (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n;
    const x = Math.floor(fx), y = Math.floor(fy);
    const { size, data } = await demTile(x, y, zoom), px = Math.min(size - 1.001, Math.max(0, (fx - x) * size - .5)), py = Math.min(size - 1.001, Math.max(0, (fy - y) * size - .5));
    const h = (i, j) => { const k = (j * size + i) * 4; return data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768; };
    const i = Math.floor(px), j = Math.floor(py), u = px - i, v = py - j;
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
  } catch { return null; }
}

// --- Route planning: online with BRouter, offline from the saved map tiles ---------
// --- Saved places: favourites and your own markers ------------------------------------
const places = placesUI({ notice, elevationAt, formatDistance: m => formatDistance(m), showPoint: options => showPoint(options), openSheet, closeSheet: () => closeSheet(), showPhotos: () => photos?.listed(), remember, remembered,
  center: () => { const c = map ? map.getCenter() : { lat: 0, lng: 0 }; return [c.lat, c.lng]; } });

// Your corrections of the map, kept on this device.
const corrections = correctionsUI({ notice, phones: myNumbers, openSheet, showPoint: options => showPoint(options),
  refreshPoint: () => { if (openSheetId === 'point-sheet' && shownPoint) showPoint(shownPoint); }, onAvoided: () => planner.avoidedChanged(), onChanged: () => planner.refresh() });

// Recorded trips and saved routes, all on the map (each shown from its sheet).
const mine = myMap({ onShow: (kind, id) => {
  if (kind === 'trip') positions.show(id);
  else { openSheet('route-sheet'); saved.open(id); }
} });
let follow = null, photos = null, learner = null;
const planner = routePlanner({
  notice, elevationAt, demTile, remember, remembered,
  renameTrip: (id, name) => positions.rename(id, name),
  onSaved: () => saved.refresh(),
  tripsChanged: id => { positions.tracksChanged(); learner?.trackChanged(id); },
  onRoute: exists => { follow?.routeChanged(exists); drawRouteOffline(); photos?.update(); learner?.drawTrip(); },
  keptLeg: key => keptLegs().get(key) || null,
  walking: () => walkingPace(),
  // The same vector tiles as the map, through the service worker (saved areas
  // first, then recently viewed ones). Without the service worker only online routing is available.
  tileTemplate: () => shellReady ? autoUrl('base') : null,
  paces: PACES,
  avoided: () => corrections.avoided(),
  problems: (list, lines) => corrections.alongRoute(list, lines),
  visiblePoint: () => visiblePoint(),
  setPace: pace => { settings.pace = pace; updateSettings(); planner.refresh(); },
});
// Following the route shown, on the map.
follow = followRoute({ notice, remember, remembered, route: () => planner.followable(), closeSheet: () => closeSheet(),
  showPosition: () => showPosition(), keepAwake: on => keepAwake(on, 'follow'),
  tileTemplate: () => shellReady ? autoUrl('base') : null,
  saveMap: () => offerRouteSave(), record: () => positions.begin(), recording: () => positions.recording, showTrack: () => openSheet('log-sheet'), measure: (coords, brunnel) => planner.measure(coords, brunnel), avoided: () => corrections.avoided(),
  risks: (parts, ms) => planner.risks(parts, ms),
  started: () => { const save = offerRouteSave(); if (save) notice('The map along this route is not all on this device: save it while you have a connection.', save); } });
const offerRouteSave = () => navigator.onLine && shellReady && !busyDownload() && routeSaved() < 1 && planner.forOffline() ? { label: 'Save', run: saveRouteOffline } : undefined;
// Recently viewed places work offline too: their detailed tiles are kept (keep-ahead.js).
const around = keeper({ url: tile => shellReady ? `${new URL(`tiles/auto/${tile}`, location.href).href}?keep=1` : null });
// --- Track recorder: fixes taken only while Terra is open --------------------------
const positions = positionLog({ notice, remember, remembered, onLog: () => photos?.update(), openSheet, mine,
  showTrip: (trip, options) => { openSheet('route-sheet'); planner.rebuild(trip, options); },
  showLive: fixes => planner.live(fixes), prepareTrip: trip => planner.prepareTrip(trip), dense: () => follow.active, photoCount: trip => photos?.count(trip) ?? 0, settlePhotos: (trip, keep) => photos.settle(trip, keep) });
learner = paceLearner({ remember, remembered, trips: () => positions.all(), measured: trip => planner.measured(trip), shown: () => planner.shownTrip(), settings: () => settings,
  changed: () => { showPaces(); planner.refresh(); } });
photos = tripPhotos({ notice, trips: () => positions.all(), shown: () => planner.shownTrip(), changed: () => positions.photosChanged(), outline: outlinePhoto, reveal: place => revealPlace(place, 15), remember, remembered,
  positionAt: (time, maxGap) => logPositionAt(positions.log, time, { maxGap })?.place ?? null,
  openSheet, closeSheet: () => closeSheet(), aim: () => visiblePoint(), centre: () => centerPoint() });
const saved = savedRoutes({ notice, remember, remembered, planner, mine });
// --- Where am I: your position to read out, copy or send ----------------------------
// Whether a point on the map (pixels) is on your position's dot; with 3D
// terrain the dot is lifted, the cross meets the ground point under it.
function onMe(point, reach, { lifted = true } = {}) {
  if (!positionMarker) return false;
  const at = map.project(positionMarker.getLngLat()), up = lifted ? positionMarker.getOffset().y : 0;
  return Math.hypot(point.x - at.x, point.y - at.y - up) <= reach;
}
let hereLocked = false;
const here = whereAmI({ notice, remember, remembered, openSheet: id => { hereLocked = geolocate?._watchState === 'ACTIVE_LOCK'; openSheet(id); }, elevationAt, formatDistance: m => formatDistance(m), showPoint: options => showPoint(options),
  names: () => [...places.searchable(), ...mapNames()],
  // The numbers of the signed routes within about 25 m, where the map shows them.
  trailAt: ([lat, lon]) => {
    if (!map?.isStyleLoaded() || map.getZoom() < 13) return null;
    const { x, y } = map.project([lon, lat]), r = Math.max(4, 25 * 2 ** map.getZoom() / (78271.5 * Math.cos(lat * RAD)));
    return routeRows([[x - r, y - r], [x + r, y + r]])?.find(([name]) => name === 'Hiking routes')?.[1] ?? null;
  },
  // Your position is brought above the sheet, unless the map was following it already.
  reveal: ([lat, lon]) => {
    if (!map || hereLocked) return;
    const at = map.project([lon, lat]), [x, y] = visiblePoint(), size = map.getContainer().getBoundingClientRect(), sheet = $('here-sheet').getBoundingClientRect();
    const wide = sheet.width < size.width * .7, seen = at.y > topBarBottom() + 20 && at.x > (wide ? sheet.right : 0) + 20 && at.x < size.width - 20 && at.y < (wide ? size.height : sheet.top) - 20;
    // (The location button, just turned on, has centred it behind the sheet.)
    if (seen && geolocate._watchState !== 'ACTIVE_LOCK' && map.getZoom() >= 12) return;
    // (A move that zooms would leave the map following you: the next fix would hide the dot again.)
    map.jumpTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 14) });
    map.panBy([size.width / 2 - x, size.height / 2 - y], { duration: 300 });
  } });
$('open-here').onclick = () => {
  // The dot on the map too, as with the location button.
  if (geolocate?._setup && (!geolocate._watchState || geolocate._watchState === 'OFF')) { here.open(); $('locate').onclick(); return; }
  here.open();
};
// --- Friends: your position for them, theirs on the map -----------------------------
const friends = friendsUI({ relayURL: SHARE_RELAY, notice, remember, remembered, openSheet, showPoint: options => showPoint(options),
  distanceTo: (place, from) => lastFix || from ? formatDistance(distance(lastFix || from, place)) : null,
  // In the middle of the map left free by the panel.
  reveal: place => revealPlace(place),
  revealAll: places => {
    if (!map) return;
    openSheet(null);
    if (places.length === 1) { revealPlace(places[0]); return; }
    const lats = places.map(p => p[0]), lons = places.map(p => p[1]);
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: 110, bottom: 130, left: 60, right: 60 }, maxZoom: 15, duration: 0 });
  } });
function revealPlace([lat, lon], zoom = 13) {
  if (!map) return;
  const [x, y] = visiblePoint(), size = map.getContainer().getBoundingClientRect();
  map.jumpTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), zoom) });
  map.panBy([size.width / 2 - x, size.height / 2 - y], { duration: 0 });
}
$('open-track').onclick = () => openSheet(openSheetId === 'log-sheet' ? null : 'log-sheet');

// --- Overlays: saved areas and the download frame ---------------------------------
const EMPTY = { type: 'FeatureCollection', features: [] };
const box = (b, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] } });
function addOverlays() {
  if (map.getSource('saved-areas')) return;
  map.addSource('saved-areas', { type: 'geojson', data: EMPTY });
  map.addSource('download-preview', { type: 'geojson', data: EMPTY });
  map.addSource('area-flash', { type: 'geojson', data: EMPTY });
  // Under the labels, like the route: with 3D terrain, lines and fills above a symbol layer
  // start a second draped stack, i.e. a second 2048 px render target per terrain tile.
  const beforeId = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
  map.addLayer({ id: 'saved-areas', type: 'line', source: 'saved-areas', layout: { visibility: 'none' }, paint: { 'line-color': '#1f6fb5', 'line-width': 2, 'line-opacity': .8 } }, beforeId);
  // A frame too large to save here (over OpenFreeMap's per-download limit) still shows, dashed in the warning colour.
  const tooLarge = ['==', ['get', 'tooLarge'], true];
  map.addLayer({ id: 'download-preview-fill', type: 'fill', source: 'download-preview', paint: { 'fill-color': ['case', tooLarge, '#9d3b1d', '#1f4a3f'], 'fill-opacity': .07 } }, beforeId);
  map.addLayer({ id: 'download-preview', type: 'line', source: 'download-preview', paint: { 'line-color': ['case', tooLarge, '#9d3b1d', '#1f4a3f'], 'line-width': 2.5 } }, beforeId);
  map.addLayer({ id: 'download-preview-over', type: 'line', source: 'download-preview', filter: tooLarge, paint: { 'line-color': '#fff', 'line-width': 2.5, 'line-dasharray': [2, 2] } }, beforeId);
  map.addLayer({ id: 'area-flash', type: 'line', source: 'area-flash', paint: { 'line-color': '#e8a317', 'line-width': 4, 'line-opacity': 0 } }, beforeId);
  showSavedAreas();
}
// A saved area shown from its card: its frame blinks three times in amber
// (held steady for a moment instead, with reduced motion).
let flashTimer = null;
function flashArea(region) {
  if (!map?.getSource('area-flash')) return;
  clearTimeout(flashTimer);
  map.getSource('area-flash').setData({ type: 'Feature', properties: {}, geometry: areaOutline(region) });
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, states = still ? [1, 1, 1, 1, 1, 0] : [1, 0, 1, 0, 1, 0];
  let step = 0;
  const tick = () => {
    if (!map.getLayer('area-flash')) return;
    map.setPaintProperty('area-flash', 'line-opacity', states[step]);
    if (++step < states.length) flashTimer = setTimeout(tick, 320);
    else map.getSource('area-flash').setData(EMPTY);
  };
  // After the frame has moved into view (fitFrame takes 400 ms).
  map.setPaintProperty('area-flash', 'line-opacity', 0);
  flashTimer = setTimeout(tick, 420);
}

// --- Map of data sources ------------------------------------------------------------
// Where Terra uses data beyond OpenStreetMap: official trail grades, national
// aerial photos, and the areas with signed routes; shown while its sheet is open.
const SOURCE_LAYERS = ['sources-fill', 'sources-line', 'sources-routes', 'sources-labels'];
let sources = null;
function showSources(on) {
  if (!map?.getStyle()) return;
  if (on && !map.getSource('data-sources')) {
    sources ||= dataSources();
    map.addSource('data-sources', { type: 'geojson', data: sources.geojson });
    const beforeId = map.getStyle().layers.find(l => l.type === 'symbol')?.id, color = ['match', ['get', 'kind'], ...Object.entries(SOURCE_KINDS).flatMap(([kind, k]) => [kind, k.color]), '#555'];
    const areas = kind => ['all', ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'kind'], kind]];
    map.addLayer({ id: 'sources-fill', type: 'fill', source: 'data-sources', filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['!=', ['get', 'kind'], 'routes']], paint: { 'fill-color': color, 'fill-opacity': .16 } }, beforeId);
    map.addLayer({ id: 'sources-line', type: 'line', source: 'data-sources', filter: ['any', areas('trails'), areas('aerial')], paint: { 'line-color': color, 'line-width': 2, 'line-dasharray': ['match', ['get', 'kind'], 'aerial', ['literal', [2, 1.5]], ['literal', [1, 0]]] } }, beforeId);
    map.addLayer({ id: 'sources-routes', type: 'line', source: 'data-sources', filter: areas('routes'), paint: { 'line-color': color, 'line-width': 1.5, 'line-dasharray': [0.5, 2], 'line-opacity': .9 }, layout: { 'line-cap': 'round' } }, beforeId);
    map.addLayer({ id: 'sources-labels', type: 'symbol', source: 'data-sources', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'name'], 'text-font': ['Bold'], 'text-size': 12.5, 'text-max-width': 9, 'text-allow-overlap': false }, paint: { 'text-color': color, 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
  }
  for (const id of SOURCE_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}
function renderSources() {
  sources ||= dataSources();
  const list = $('sources-list');
  list.replaceChildren();
  for (const group of sources.groups) {
    const head = document.createElement('li');
    head.className = 'sources-group';
    head.innerHTML = `<i class="source-key ${group.kind}"></i>`;
    head.append(group.title);
    list.append(head);
    for (const item of group.items) {
      const li = document.createElement('li'), row = document.createElement('button'), text = document.createElement('span'), name = document.createElement('b'), detail = document.createElement('small');
      row.type = 'button'; row.className = 'place-row'; row.disabled = !item.bounds;
      name.textContent = item.name; detail.textContent = item.detail;
      text.append(name, detail); row.append(text); li.append(row); list.append(li);
      if (item.bounds) row.onclick = () => fitFrame(item.bounds, $('sources-sheet'));
    }
  }
}
$('open-sources').onclick = () => {
  renderSources();
  openSheet('sources-sheet');
  // Europe's sources at a glance, mainland only (no Canary Islands); New Zealand is a tap away.
  fitFrame([-9.5, 36, 31, 71], $('sources-sheet'));
};
// The frames of saved areas only show while Offline maps is open, or when offline (where the map works).
function showSavedAreas() {
  if (!map?.getLayer('saved-areas')) return;
  map.getSource('saved-areas').setData({ type: 'FeatureCollection', features: regions.map(region => ({ type: 'Feature', properties: { name: region.name }, geometry: areaOutline(region) })) });
  map.setLayoutProperty('saved-areas', 'visibility', openSheetId === 'packs-dialog' || !navigator.onLine ? 'visible' : 'none');
}
let frameCenter = null, aerialTimer = null;
function aerialInfo(bounds) {
  const photos = aerialPlan(bounds), aerialBox = $('area-aerial');
  aerialBox.disabled = !photos.jobs.length;
  if (!photos.jobs.length) aerialBox.checked = false;
  $('area-aerial-info').textContent = photos.jobs.length
    ? `${photos.sources.join(', ')} · about ${formatBytes(photos.jobs.length * AERIAL_TILE_BYTES)}, ${photos.maxzoom >= 16 ? 'about 2 m per pixel' : `to zoom ${photos.maxzoom}; choose a smaller area for more detail`}.`
    : 'Not available here: open aerial photos can be saved in Italy, Switzerland, Austria, France and Spain. Elsewhere they need a connection.';
}
function geologyInfo(bounds) {
  const { jobs, sources } = geologyPlan(bounds), noSurvey = !jobs.some(job => job.kind === 'geology');
  $('area-geology-info').textContent = `${sources.join(', ')} · about ${formatBytes(jobs.length * GEOLOGY_TILE_BYTES)}, ${noSurvey ? 'rock types only' : 'rock types and survey maps'}.`;
}
function updateFrame() {
  if (!map || openSheetId !== 'packs-dialog') return;
  const c = visibleCenter(); frameCenter = [c.lng, c.lat];
  let bounds = null; $('area-summary').classList.remove('warn');
  try {
    bounds = areaBounds(frameCenter, Number($('area-radius').value));
    // Drawn before planning: a frame over the tile limit still shows where it is.
    let plan; try { plan = downloadPlan(bounds); } catch (error) { map.getSource('download-preview')?.setData(box(bounds, { tooLarge: true })); throw error; }
    map.getSource('download-preview')?.setData(box(bounds));
    $('area-summary').textContent = `${formatPlace([c.lat, c.lng])} · ${plan.base.length.toLocaleString()} map + ${plan.dem.length.toLocaleString()} elevation tiles`;
    // Aerial photos: only national orthophotos can be saved, so the option depends on the place.
    // Planned after the map stops: it tests a few thousand tiles against the outlines.
    clearTimeout(aerialTimer); aerialTimer = setTimeout(() => { aerialInfo(bounds); geologyInfo(bounds); }, 150);
    $('download-area').disabled = !!areaController || !shellReady;
    const view = map.getBounds(), b = bounds;
    if (b[0] < view.getWest() || b[2] > view.getEast() || b[1] < view.getSouth() || b[3] > view.getNorth()) $('area-summary').textContent += ' · zoom out to see the whole frame';
  } catch (error) { if (!bounds) map.getSource('download-preview')?.setData(EMPTY); $('area-summary').textContent = error.message; $('area-summary').classList.add('warn'); $('download-area').disabled = true; }
  if (!shellReady) $('area-summary').textContent = 'Offline saving needs Terra to be served over HTTPS (or localhost). Reload to retry.';
}
$('area-radius').onchange = () => {
  updateFrame();
  const b = frameCenter && areaBounds(frameCenter, Number($('area-radius').value));
  if (b) fitFrame(b);
};
function fitFrame(b, el = $('packs-dialog')) {
  const sheet = el.getBoundingClientRect(), wide = sheet.width < innerWidth * .7;
  // Symmetric padding keeps the frame centred where visibleCenter() looks. The height, not the
  // rectangle, gives the sheet's resting top: just after opening, its rise animation shifts it down.
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: wide ? { top: 40, bottom: 40, left: sheet.right + 30, right: 30 } : { top: topBarBottom() + 16, bottom: el.offsetHeight + 16, left: 30, right: 30 }, duration: 400 });
}
function placeName() {
  const c = map.getCenter(), at = map.project(c);
  const names = map.queryRenderedFeatures([[at.x - 160, at.y - 160], [at.x + 160, at.y + 160]], { layers: ['place-names'].filter(id => map.getLayer(id)) })
    .map(f => ({ name: f.properties['name:latin'] || f.properties.name, d: Math.hypot(...(p => [p.x - at.x, p.y - at.y])(map.project(f.geometry.coordinates))) })).filter(f => f.name).sort((a, b) => a.d - b.d);
  return names[0]?.name || `Area at ${c.lat.toFixed(3)}, ${c.lng.toFixed(3)}`;
}

// --- Saved areas list --------------------------------------------------------------
async function renderRegions() {
  const records = await read('regions');
  regions = records.filter(record => record.type !== 'panorama');
  coverageStatus(); showSavedAreas();
  const list = $('saved-packs'); list.replaceChildren();
  if (!regions.length) list.append(node('p', 'Nothing saved yet. Saved areas show as blue frames on the map while this sheet is open, and when offline.', 'hint'));
  const center = map?.getCenter();
  for (const region of regions) {
    const card = node('div', undefined, 'pack'), badges = node('div', undefined, 'badges'), actions = node('div', undefined, 'card-actions');
    const snapshots = region.type === 'tiles' ? mapVersions(region) : [], mapDate = snapshotDate(snapshots[0]);
    const outdated = region.type === 'tiles' && !!mapSnapshot.version && areaSnapshots(region).some(v => v !== mapSnapshot.version);
    const title = node('strong', region.name); title.translate = false;
    const about = bytes => `${formatBytes(bytes)} · saved ${new Date(region.created).toLocaleDateString(getLocale())}${mapDate ? ` · map of ${mapDate}${snapshots.length > 1 ? ' (some tiles older)' : ''}` : ''}${outdated ? ' · newer map available' : ''}`;
    const size = node('p', about(region.bytes)); card.append(title, size);
    badges.append(node('span', 'Map & contours', 'badge'));
    if (region.aerialTiles) badges.append(node('span', 'Aerial photos', 'badge'));
    if (region.geologyTiles) badges.append(node('span', 'Geological map', 'badge'));
    if (region.trailCells?.length) badges.append(node('span', 'Trail routes', 'badge'));
    if (region.strip) {
      badges.append(node('span', 'Along a route', 'badge'));
      const natureBadge = node('span', 'Plants and animals', 'badge'); natureBadge.hidden = true; badges.append(natureBadge);
      savedNature(region.id).then(saved => { if (!saved) return; natureBadge.hidden = false; if (!inSeason(saved.month)) natureBadge.className = 'badge off'; size.textContent = about(region.bytes + saved.bytes); });
    }
    if (!region.strip || region.terrain) badges.append(region.terrain?.version === TERRAIN_PACKAGE_VERSION ? node('span', 'Offline panoramas', 'badge') : node('span', 'No panoramas', 'badge off'));
    if (center && areaContains(region, [center.lat, center.lng])) badges.append(node('span', 'In view', 'badge'));
    const forecastBadge = node('span', 'Forecast', 'badge off'); forecastBadge.hidden = true; badges.append(forecastBadge);
    areaForecastBadge(region, forecastBadge);
    if (region.attribution && region.type !== 'tiles') card.append(node('p', region.attribution));
    // The sheet stays open: the area is framed beside it, as a new one, and flashes.
    actions.append(button('Show', () => { fitFrame(region.bounds); flashArea(region); }));
    if (region.strip && !region.terrain) { /* panoramas are saved with an area */ }
    else if (region.terrain?.version !== TERRAIN_PACKAGE_VERSION) actions.append(button('Add panoramas', () => upgradeWalkingTerrain(region)));
    // Saved before panoramas kept water outlines, lake colours and ice temperatures.
    else if (region.terrain && !region.terrain.water) actions.append(button('Update panoramas', () => upgradeWalkingTerrain(region)));
    if (outdated) actions.append(button('Update map', () => updateMap(region)));
    if (region.type === 'tiles') actions.append(button('Check', async () => { notice('Checking saved tiles…'); await verifyRegion(region, { progress: text => { $('area-progress').textContent = text; } }); $('area-progress').textContent = ''; notice(region.terrain ? 'Map and panorama terrain verified.' : 'All saved map and elevation tiles verified.'); }));
    else actions.append(button('Export map', () => exportArchive(region, 'base')), button('Export elevation', () => exportArchive(region, 'dem')));
    const remove = button('Remove', async () => {
      if (upgradingRegionId === region.id) { notice("Cancel this area's panorama download before removing it."); return; }
      // Two taps, without a blocking browser dialog.
      if (!remove.dataset.armed) { remove.dataset.armed = '1'; remove.textContent = 'Tap again to remove'; setTimeout(() => { delete remove.dataset.armed; remove.textContent = 'Remove'; }, 4000); return; }
      await storageReady;
      await removeRegion(region.id);
      await caches.delete(tileCacheName(region.id));
      await deleteForecastGrid(`area-${region.id}`);
      await deleteNature(region.id);
      if (region.terrain) { await caches.delete(terrainCacheName(region.terrain.id)); await deleteAreaSeasonTemperatures(region.terrain.id); }
      regionsChanged(region.id);
      await renderRegions();
      // Files shared with other saved areas stay (skipped while a download runs: it sweeps when done).
      await sweepSavedTiles();
      notice('Area removed from this device.');
    }, 'danger');
    actions.append(remove);
    card.append(badges, actions); list.append(card);
  }
  refreshAreaForecasts(); drawRouteOffline();
  const estimate = await navigator.storage?.estimate?.();
  $('storage-info').textContent = estimate?.quota ? `${formatBytes(estimate.usage || 0)} used of about ${formatBytes(estimate.quota)} available to Terra in this browser.` : '';
  // Not awaited: Firefox's persist() waits for the user's answer to its prompt.
  void showStorageProtection($('storage-protection'), 'Terra', { saved: regions.length > 0 });
  checkMapSnapshot();
}
// OpenFreeMap's current snapshot, asked at most hourly while online: areas
// with map tiles from an earlier one offer "Update map".
const mapSnapshot = { version: null, checked: 0 };
async function checkMapSnapshot() {
  if (!navigator.onLine || !shellReady || Date.now() - mapSnapshot.checked < 3600e3 || !regions.some(r => r.type === 'tiles')) return;
  mapSnapshot.checked = Date.now();
  try {
    const version = await currentMapVersion();
    if (version !== mapSnapshot.version) { mapSnapshot.version = version; await renderRegions(); }
  } catch { mapSnapshot.checked = 0; }
}
// Snapshot versions begin with their date (20250604_231001_pt).
function snapshotDate(version) {
  const m = /^(\d{4})(\d{2})(\d{2})_/.exec(version || '');
  return m ? new Date(Date.UTC(m[1], m[2] - 1, m[3])).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
}
// --- Forecasts for saved areas: a grid of full forecasts over each area (7×7
// places at most, about 8 km apart), refreshed when older than 3 hours while
// online, so the place sheet and panoramas have a forecast offline anywhere
// in the area (the nearest grid place, brought to the point's elevation).
const forecastTried = new Map();
// (Along a route: at places on it.)
const areaForecast = (region, options = {}) => loadForecastGrid(`area-${region.id}`, region.bounds, { ...(region.strip?.forecast?.length ? { points: region.strip.forecast } : {}), ...options });
const ago = ms => ms < 90 * 60e3 ? `${Math.max(1, Math.round(ms / 60e3))} min` : ms < 48 * 3600e3 ? `${Math.round(ms / 3600e3)} h` : `${Math.round(ms / 86400e3)} days`;
async function refreshAreaForecasts() {
  if (!navigator.onLine) return;
  let changed = false;
  for (const region of [...regions]) {
    if (Date.now() - (forecastTried.get(region.id) || 0) < 30 * 60e3) continue;
    forecastTried.set(region.id, Date.now());
    try { const grid = await areaForecast(region); changed ||= !grid.stale && Date.now() - grid.fetched < 60e3; } catch (error) { console.info(`No forecast for ${region.name}:`, error.message); }
  }
  // Show the new forecasts' age (renderRegions calls back here, but every area was just tried).
  if (changed) renderRegions().catch(() => {});
}
addEventListener('online', () => { forecastTried.clear(); natureTried.clear(); refreshAreaForecasts(); drawRouteOffline(); });
addEventListener('offline', () => drawRouteOffline());
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAreaForecasts(); });
async function areaForecastBadge(region, badge) {
  try {
    const grid = await areaForecast(region, { offline: true, maxAge: Infinity });
    badge.textContent = `Forecast · ${ago(Date.now() - grid.fetched)} old`;
    badge.className = Date.now() - grid.fetched < 24 * 3600e3 ? 'badge' : 'badge off';
    badge.hidden = false;
  } catch { /* not fetched yet */ }
}
function regionsChanged(id) {
  navigator.serviceWorker?.controller?.postMessage({ type: 'regions-changed', id });
  // Saved tiles replace whatever the map holds for the same place.
  if (shellReady) { shownBase = baseUrl(); map?.getSource('basemap')?.setTiles([shownBase]); }
}
async function exportArchive(region, kind) {
  const blob = await read('archives', `${region.id}:${kind}`);
  if (!blob) throw new Error('This archive is no longer available.');
  const url = URL.createObjectURL(blob), link = node('a'); link.href = url; link.download = `${region.name.replace(/[^\p{L}\p{N}-]/gu, '_')}-${kind}.pmtiles`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// --- Downloading -----------------------------------------------------------------
function busyDownload() { return !!(areaController || saveController); }
function progressReporter() {
  const bar = $('area-bar'), fill = bar.querySelector('i');
  bar.hidden = false;
  return (text, fraction) => {
    $('area-progress').textContent = text;
    const counts = /(\d[\d,]*)\/(\d[\d,]*)/.exec(text);
    const value = Number.isFinite(fraction) ? fraction : counts ? Number(counts[1].replace(/,/g, '')) / Number(counts[2].replace(/,/g, '')) : null;
    bar.classList.toggle('indeterminate', value === null);
    fill.style.width = value === null ? '' : `${Math.round(Math.min(1, value) * 100)}%`;
  };
}
// While a download runs, the offer of a new version waits (its button reloads
// the page, which would lose the download), and the download is noted on the
// device: if the page goes before the end, the next start says so. The lock
// tells a download still running in another tab from an interrupted one.
const DOWNLOAD_LOCK = 'terra-download';
let releaseDownload = null;
function downloadStarted(name, added = true) {
  document.documentElement.classList.add('downloading');
  remember('download', { name, added });
  navigator.locks?.request(DOWNLOAD_LOCK, { mode: 'shared' }, () => new Promise(resolve => { releaseDownload = resolve; })).catch(() => {});
}
const downloadSaved = () => remember('download', null);
function downloadEnded() {
  downloadSaved(); releaseDownload?.(); releaseDownload = null;
  document.documentElement.classList.toggle('downloading', busyDownload());
}
// → whether there was something to say. It also stays in the offline panel.
async function reportInterrupted() {
  const last = remembered('download', null);
  if (!last || (await navigator.locks?.query().catch(() => null))?.held.some(lock => lock.name === DOWNLOAD_LOCK)) return false;
  downloadSaved();
  const text = last.added ? `The download of “${last.name}” was interrupted and nothing was saved. Download it again.` : `The update of “${last.name}” was interrupted. The area is still saved: update it again.`;
  $('area-progress').textContent = text; notice(text);
  return true;
}
function downloadFinished() { areaController = null; downloadEnded(); keepAwake(busyDownload()); $('cancel-area').hidden = true; $('area-bar').hidden = true; updateFrame(); }
// The screen stays on while a download runs or a route is followed: a phone
// that locks suspends the page, and the download or the positions with it. The lock lapses when the page is hidden and
// is taken again when it is shown.
let wakeLock = null, wakeWanted = false;
const wakeReasons = new Set();
async function keepAwake(on, reason = 'download') {
  if (on) wakeReasons.add(reason); else wakeReasons.delete(reason);
  wakeWanted = wakeReasons.size > 0;
  if (!wakeWanted) { const lock = wakeLock; wakeLock = null; await lock?.release().catch(() => {}); return; }
  if (wakeLock || document.hidden || !navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!wakeWanted) { await lock.release(); return; }
    wakeLock = lock; lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch { /* not allowed (e.g. battery saver): the download simply runs without it */ }
}
document.addEventListener('visibilitychange', () => { if (wakeWanted && !document.hidden) keepAwake(true, [...wakeReasons][0]); });
$('area-form').onsubmit = async event => {
  event.preventDefault(); if (busyDownload()) { notice('Finish or cancel the current download first.'); return; }
  areaController = new AbortController(); const { signal } = areaController; keepAwake(true);
  $('download-area').disabled = true; $('cancel-area').hidden = false;
  const progress = progressReporter();
  try {
    if (!shellReady) throw new Error('Offline support is not ready. Reload Terra over HTTPS or localhost.');
    updateFrame();
    const name = $('area-name').value.trim() || placeName();
    const bounds = areaBounds(frameCenter, Number($('area-radius').value)), walking = $('area-mountains').checked, aerial = $('area-aerial').checked, geology = $('area-geology').checked;
    downloadStarted(name);
    await storageReady;
    const region = await downloadArea({ name, bounds, signal, progress, walking, aerial, geology });
    downloadSaved();
    if (region.sourceVersion) mapSnapshot.version = region.sourceVersion;
    regionsChanged(region.id); await renderRegions(); $('area-name').value = '';
    progress(`“${name}” is saved and verified${walking ? ', with offline panoramas anywhere inside it' : ''}${region.aerialTiles ? ` and ${region.aerialTiles.toLocaleString()} aerial photo tiles` : ''}.`, 1);
    notice(region.geologyMissing ? `“${name}” is ready offline, but part of the geological map did not answer. Save the area again later to complete it.` : `“${name}” is ready offline.`);
  } catch (error) {
    $('area-progress').textContent = signal.aborted ? 'Download cancelled. Nothing was saved.' : error.name === 'QuotaExceededError' ? 'Device storage is full. Remove an area or choose a smaller one.' : error.message;
  } finally { downloadFinished(); }
};
$('cancel-area').onclick = () => areaController?.abort();
// --- The route on the map, saved for offline use: the map and elevations along
// it (offline-route.js), its line as routed, its forecast, and the plants and
// animals along it (nature-saved.js). ----------------------
let routeSaving = null, savedLine = { line: null, regions: null, share: 0, strip: null }, legsKept = { regions: null, legs: new Map() };
function routeSaved() {
  const line = planner?.forOffline();
  if (!line) return 0;
  if (savedLine.line !== line || savedLine.regions !== regions) savedLine = { line, regions, share: savedAlong(regions, line.lines),
    // The newest route saved that holds all of it (null: it is only inside saved areas).
    strip: regions.filter(r => r.strip && savedAlong([r], line.lines) === 1).sort((a, b) => b.created - a.created)[0] || null };
  return savedLine.share;
}
// Saved legs, by the planner's key; `fresh`: used without asking BRouter again
// (an approximate one, routed on the device, is asked for whenever it can be).
function keptLegs() {
  if (legsKept.regions !== regions) legsKept = { regions, legs: new Map([...regions].sort((a, b) => a.created - b.created).flatMap(region => (region.strip?.legs || []).map(leg => [leg.key, { leg, fresh: leg.source === 'brouter' && Date.now() - region.created < 30 * 86400e3 }]))) };
  return legsKept.legs;
}
function drawRouteOffline() {
  const b = $('route-offline'), line = planner?.forOffline(), label = b.querySelector('span');
  b.hidden = !routeSaving && (!line || !shellReady); $('route-nature').hidden = true;
  if (b.hidden || routeSaving) return;
  const share = routeSaved(), ready = share === 1, online = navigator.onLine;
  b.classList.toggle('ready', ready); b.disabled = ready || !online;
  b.querySelector('i').style.width = '';
  b.querySelector('use').setAttribute('href', ready ? '#i-check' : online ? '#i-saved' : '#i-cloud-off');
  label.textContent = ready ? 'Ready offline' : online ? (share ? 'Save the rest for offline use' : 'Save for offline use') : share ? 'Map missing on part of this route' : 'The map of this route is not on this device';
  if (ready) refreshRouteNature(line);
  // Inside a saved area it needs no saving for its map, but only a saved route has plants and
  // animals: saving it reuses the area's files.
  $('route-nature').hidden = !(ready && online && !savedLine.strip && natureAvailable() && line.nature.length);
  // The newest forecast saved for an area the route starts in.
  if (ready) Promise.all(regions.filter(region => areaContains(region, [line.lines[0][0][1], line.lines[0][0][0]])).map(region => areaForecast(region, { offline: true, maxAge: Infinity }).catch(() => null))).then(grids => {
    const fetched = Math.max(0, ...grids.map(grid => grid?.fetched || 0));
    if (fetched && planner.forOffline() === line && b.classList.contains('ready') && !routeSaving) label.textContent = `Ready offline · forecast ${ago(Date.now() - fetched)} old`;
  });
}
// The plants and animals along a saved route → whether they are all there. Asked
// for when it is saved, and when it is opened again online in another month (or
// language, or with some missing): routes no longer opened ask for nothing.
const natureTried = new Map();
let natureJob = null;
async function keepRouteNature(region, line, { signal, progress } = {}) {
  if (!natureAvailable() || !line.nature.length) return true;
  const want = { places: line.nature, month: new Date().getMonth(), language: getLanguage() };
  natureTried.set(region.id, Date.now());
  if (natureCurrent(await savedNature(region.id), want)) return true;
  const saved = await saveNature({ id: region.id, ...want, signal, progress, heightAt: (lat, lon) => elevationAt(lat, lon, 10), wanted: async () => !!await read('regions', region.id) });
  return !!saved?.complete;
}
function refreshRouteNature(line) {
  if (natureJob || busyDownload() || !navigator.onLine || !natureAvailable()) return;
  const region = savedLine.strip;
  if (!region || Date.now() - (natureTried.get(region.id) || 0) < 30 * 60e3) return;
  natureJob = keepRouteNature(region, line).catch(error => console.info(`No plants and animals for ${region.name}:`, error.message)).finally(() => { natureJob = null; });
}
$('route-offline').onclick = () => { if (routeSaving) routeSaving.abort(); else saveRouteOffline(); };
$('route-nature').onclick = () => saveRouteOffline();
async function saveRouteOffline() {
  const line = planner.forOffline();
  if (!line) return;
  if (busyDownload()) { notice('Finish or cancel the current download first.'); return; }
  areaController = routeSaving = new AbortController(); const { signal } = areaController; keepAwake(true);
  $('download-area').disabled = true; $('cancel-area').hidden = false;
  const b = $('route-offline'), panel = progressReporter();
  b.disabled = false; b.hidden = false; $('route-nature').hidden = true; b.classList.remove('ready'); b.querySelector('use').setAttribute('href', '#i-close');
  const progress = (text, fraction) => {
    panel(text, fraction);
    if (Number.isFinite(fraction)) { const percent = Math.round(Math.min(1, fraction) * 100); b.querySelector('i').style.width = `${percent}%`; b.querySelector('span').textContent = `Saving for offline use… ${percent}%`; }
  };
  progress('Reading the map tile catalogue…', 0);
  try {
    downloadStarted(line.name);
    await storageReady;
    const region = await downloadArea({ name: line.name, strip: line, signal, progress });
    downloadSaved();
    if (region.sourceVersion) mapSnapshot.version = region.sourceVersion;
    // The same route saved again takes the place of the first.
    for (const old of regions.filter(old => replaces(region, old))) { await removeRegion(old.id); await deleteForecastGrid(`area-${old.id}`); await deleteNature(old.id); regionsChanged(old.id); }
    await sweepSavedTiles().catch(() => {});
    await areaForecast(region).catch(() => null); forecastTried.set(region.id, Date.now());
    regionsChanged(region.id); await renderRegions();
    follow.mapSaved();
    // From here on the route is saved: a failure or Cancel only leaves these out.
    const living = await keepRouteNature(region, line, { signal, progress: (done, all) => progress(`Saving plants and animals… ${done}/${all}`, .9 + .1 * done / all) }).catch(() => false);
    routeSaving = null;
    await renderRegions();
    const text = living ? `“${line.name}” is ready offline.` : `“${line.name}” is ready offline, but some of its plants and animals are missing. Open this route again with a connection to add them.`;
    panel(text, 1); notice(text);
  } catch (error) {
    const text = signal.aborted ? 'Download cancelled. Nothing was saved.' : error.name === 'QuotaExceededError' ? 'Device storage is full. Remove an area or choose a smaller one.' : error.message;
    $('area-progress').textContent = text; notice(text);
  } finally { routeSaving = null; downloadFinished(); drawRouteOffline(); }
}
async function upgradeWalkingTerrain(region) {
  if (busyDownload()) { notice('Finish or cancel the current download first.'); return; }
  if (!shellReady) throw new Error('Offline support is not ready. Reload Terra first.');
  areaController = new AbortController(); const { signal } = areaController; let pkg, committed = false; keepAwake(true);
  upgradingRegionId = region.id;
  $('download-area').disabled = true; $('cancel-area').hidden = false;
  const progress = progressReporter();
  $('area-form').scrollIntoView({ behavior: 'smooth' });
  try {
    downloadStarted(region.name, false);
    await storageReady;
    // Files the area's map (or a neighbouring area) already saved are reused.
    await holdingStore(async () => {
      pkg = await downloadWalkingTerrain({ bounds: region.bounds, signal, progress });
      signal.throwIfAborted();
      const updated = { ...region, terrain: pkg, bytes: region.bytes - (region.terrain?.bytes || 0) + pkg.bytes };
      await saveTileRegion(updated); committed = true; downloadSaved();
    });
    if (region.terrain) { await caches.delete(terrainCacheName(region.terrain.id)); await deleteAreaSeasonTemperatures(region.terrain.id); }
    regionsChanged(region.id); await renderRegions(); progress(`“${region.name}” now has offline panoramas.`, 1);
  } catch (error) { $('area-progress').textContent = signal.aborted ? 'Panorama download cancelled. The saved map is unchanged.' : error.message; }
  finally {
    if (pkg && !committed) { await caches.delete(terrainCacheName(pkg.id)); await deleteAreaSeasonTemperatures(pkg.id); }
    await sweepSavedTiles().catch(() => {});
    upgradingRegionId = null; downloadFinished();
  }
}

// Map tiles of an area from earlier snapshots are replaced by the current
// one's; overlapping areas move to the new copies too (download.js).
async function updateMap(region) {
  if (busyDownload()) { notice('Finish or cancel the current download first.'); return; }
  if (!shellReady) throw new Error('Offline support is not ready. Reload Terra first.');
  areaController = new AbortController(); const { signal } = areaController; keepAwake(true);
  $('download-area').disabled = true; $('cancel-area').hidden = false;
  const progress = progressReporter();
  $('area-form').scrollIntoView({ behavior: 'smooth' });
  try {
    downloadStarted(region.name, false);
    await storageReady;
    const result = await updateAreaMap(region, { signal, progress });
    downloadSaved();
    mapSnapshot.version = result.version;
    for (const id of result.changed) regionsChanged(id);
    await renderRegions();
    const parts = [result.tiles && `${result.tiles.toLocaleString()} map tiles`, result.water && `${result.water.toLocaleString()} panorama water tiles`].filter(Boolean).join(' and ');
    progress(parts ? `“${region.name}” now has the map of ${snapshotDate(result.version) || 'the current snapshot'} (${parts}, ${formatBytes(result.fetched)} downloaded)${result.skipped ? `; ${result.skipped.toLocaleString()} water tiles did not fit in this download: update again to fetch them` : ''}${result.changed.length > 1 ? '; overlapping areas share the new tiles' : ''}.` : `“${region.name}” already has the current map.`, 1);
  } catch (error) { $('area-progress').textContent = signal.aborted ? 'Map update cancelled. The saved map is unchanged.' : error.message; }
  finally { downloadFinished(); }
}

// --- Importing prepared archives (advanced) -------------------------------------------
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
  saveController = new AbortController(); const { signal } = saveController; keepAwake(true);
  $('save-pack').disabled = true; $('cancel-download').hidden = false;
  try {
    if (!shellReady) throw new Error('Offline support is not ready. Open Terra over HTTPS or localhost and reload.');
    const name = $('pack-name').value.trim(); if (!name) throw new Error('Give this region a name.');
    downloadStarted(name);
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
    downloadSaved();
    regionsChanged(region.id); await renderRegions();
    map.fitBounds([[bounds[0], bounds[1]], [bounds[2], bounds[3]]], { padding: 40, duration: 0 });
    $('download-status').textContent = `${name} is saved with elevations and is ready offline.`;
    $('pack-form').reset(); notice('Region saved. You can now use it offline.');
  } catch (error) {
    $('download-status').textContent = error.name === 'AbortError' ? 'Download canceled. No partial region was saved.' : error.name === 'QuotaExceededError' ? 'Device storage is full. Remove a region or prepare a smaller one.' : error.message;
  } finally { saveController = null; downloadEnded(); keepAwake(busyDownload()); $('save-pack').disabled = false; $('cancel-download').hidden = true; }
};
$('cancel-download').onclick = () => saveController?.abort();

// --- Panorama entry ------------------------------------------------------------------
$('open-mountains').onclick = () => {
  const fresh = lastFix && Date.now() - lastFix.time < 5 * 60000;
  if (fresh) { openPanorama(lastFix.slice(0, 2), 'From your position'); return; }
  const c = map.getCenter();
  openPanorama([c.lat, c.lng], 'From the map centre');
};

// --- Location ------------------------------------------------------------------------
// The direction cone (compass) needs motion access. iOS asks for it within a
// tap and forgets the answer whenever it reloads the app, so there the
// location button asks only on a second tap, while following: first tap your
// position, second tap also your direction, third tap off. Elsewhere the
// direction shows from the first tap: recent Chrome has requestPermission
// too, but grants it without asking.
const COMPASS_ASKS = typeof globalThis.DeviceOrientationEvent?.requestPermission === 'function'
  && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
let stopHeading = null, headingMarker = null, heading = null, compass = false, headingStarting = false;
function locateState() {
  const state = geolocate?._watchState, on = !!state && state !== 'OFF', button = $('locate');
  if (!on) { compass = false; endHeading(); }
  button.classList.toggle('following', state === 'ACTIVE_LOCK');
  button.classList.toggle('tracking', state === 'BACKGROUND' || state === 'WAITING_ACTIVE');
  button.classList.toggle('compass', compass);
  button.querySelector('use')?.setAttribute('href', compass && COMPASS_ASKS ? '#i-compass' : '#i-locate');
  button.setAttribute('aria-label', state !== 'ACTIVE_LOCK' ? 'Show my location' : compass || !COMPASS_ASKS ? 'Stop following my location' : 'Show my direction too');
  updatePositionMarker(null);
  updateHeadingMarker();
}
// Your position: our own dot instead of MapLibre's small one, which in 3D was a tiny
// disc flush with the ground (and faded by the depth bug, see fixTerrainDepthReadback).
// With terrain it stands on a short stem above the ground point.
function updatePositionMarker(stale = false) {
  const on = lastFix && geolocate?._watchState && geolocate._watchState !== 'OFF';
  if (!on) { positionMarker?.remove(); positionMarker = null; return; }
  if (!positionMarker) {
    const el = node('div', undefined, 'me');
    el.append(node('span', undefined, 'me-shadow'), node('span', undefined, 'me-stem'), node('span', undefined, 'me-dot'));
    positionMarker = new maplibregl.Marker({ element: el, opacity: '1', opacityWhenCovered: '0.6' });
  }
  const el = positionMarker.getElement();
  // Raised with an offset (not a CSS shift): MapLibre's occlusion test then probes the
  // lifted dot, which the ground-level point, flush with the terrain, often fails.
  if (el.classList.toggle('raised', !!settings.terrain3d) !== (positionMarker.getOffset().y < 0)) positionMarker.setOffset([0, settings.terrain3d ? -34 : 0]);
  if (stale !== null) el.classList.toggle('stale', stale);
  positionMarker.setLngLat([lastFix[1], lastFix[0]]);
  if (!positionMarker._map) positionMarker.addTo(map);
}
// The phone's direction, drawn as a cone on your position.
function updateHeadingMarker() {
  const on = stopHeading && lastFix && heading !== null && geolocate?._watchState && geolocate._watchState !== 'OFF';
  if (!on) { headingMarker?.remove(); headingMarker = null; return; }
  if (!headingMarker) {
    const el = node('div', undefined, 'heading-cone');
    el.innerHTML = '<svg viewBox="0 0 120 120" aria-hidden="true"><defs><radialGradient id="cone-fill" cx="60" cy="60" r="58" gradientUnits="userSpaceOnUse"><stop offset=".15" stop-color="#1f6fb5" stop-opacity=".75"/><stop offset="1" stop-color="#1f6fb5" stop-opacity="0"/></radialGradient></defs><path d="M60 60 L33 6 A58 58 0 0 1 87 6 Z" fill="url(#cone-fill)"/></svg>';
    headingMarker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map', opacity: '1', opacityWhenCovered: '0.6' });
  }
  headingMarker.setLngLat([lastFix[1], lastFix[0]]).setRotation(heading);
  if (!headingMarker._map) headingMarker.addTo(map);
}
function endHeading() { stopHeading?.(); stopHeading = null; heading = null; }
async function startHeading() {
  // Once at a time: positions arriving while iOS shows its prompt must not ask again.
  if (stopHeading || headingStarting || !compass) return;
  headingStarting = true;
  try {
    const stop = await watchHeading(({ heading: value }) => {
      heading = heading === null ? value : heading + (((value - heading) % 360 + 540) % 360 - 180) * .3;
      heading = (heading + 360) % 360;
      if (!frameQueued) { frameQueued = true; requestAnimationFrame(() => { frameQueued = false; updateHeadingMarker(); }); }
    });
    // Location turned off while the prompt was open.
    if (compass) stopHeading = stop; else stop();
  } catch (error) {
    // No compass (no sensor, or access refused): the location still works.
    // Not asked again on every position; on an iPhone, say why.
    if (compass) { compass = false; locateState(); if (COMPASS_ASKS) notice(`${error.message} Your position is still shown.`); }
  } finally { headingStarting = false; }
}
let frameQueued = false;
$('locate').onclick = () => {
  if (!geolocate) return;
  const state = geolocate._watchState;
  // Second tap while following (iOS): the direction too, asking for motion
  // access now, within the tap.
  if (COMPASS_ASKS && state === 'ACTIVE_LOCK' && !compass) { compass = true; startHeading(); locateState(); return; }
  if (state === 'OFF' || !state) { compass = !COMPASS_ASKS; startHeading(); }
  geolocate.trigger(); setTimeout(locateState, 0);
};
// The map shows your position and follows it (a route is being followed),
// whatever the location button's state. (The control needs a moment to be ready
// when Terra has just started.)
function showPosition(tries = 20) {
  if (!geolocate?._setup) { if (tries) setTimeout(() => showPosition(tries - 1), 500); return; }
  const state = geolocate._watchState;
  if (state === 'OFF' || !state) $('locate').onclick();
  else if (state === 'BACKGROUND') { geolocate.trigger(); setTimeout(locateState, 0); }
}
// North button, three states like the location button: a turned map turns
// north up; north up, the map turns with the phone (the compass, button
// green); a tap then turns it north up again. Rotating the map by hand stops
// it. The camera moves carry geolocateSource so following your position
// (ACTIVE_LOCK) goes on.
const HEADING_POSSIBLE = 'DeviceOrientationEvent' in window;
let mapHeading = null, stopMapHeading = null, mapHeadingStarting = false, turnQueued = false, lastTurn = 0;
const northUp = () => !map || Math.abs(map.getBearing()) < .5;
function northState() {
  const b = $('north'), on = !!stopMapHeading || mapHeadingStarting;
  b.setAttribute('aria-pressed', String(on));
  const label = on ? 'Stop turning the map with the phone' : northUp() && HEADING_POSSIBLE ? 'Turn the map with the phone' : 'Turn the map north up';
  if (b.dataset.shownLabel !== label) { b.dataset.shownLabel = label; b.setAttribute('aria-label', label); b.title = on ? 'North up' : northUp() && HEADING_POSSIBLE ? 'Follow the compass' : 'North up'; }
}
function toNorth() { map?.easeTo({ bearing: 0, pitch: settings.terrain3d ? map.getPitch() : 0, duration: 400 }, { geolocateSource: true }); }
function endMapHeading() { stopMapHeading?.(); stopMapHeading = null; mapHeading = null; mapHeadingStarting = false; northState(); }
// One bearing change per frame at most, and none while a finger or an
// animation moves the map (jumpTo would stop it): the next reading catches up.
function turnMap(now) {
  turnQueued = false;
  if (!stopMapHeading || mapHeading === null || !map || map.isMoving()) return;
  const off = Math.abs(((mapHeading - map.getBearing()) % 360 + 540) % 360 - 180);
  if (off < .4 || now - lastTurn < 33) return;
  lastTurn = now;
  map.jumpTo({ bearing: mapHeading }, { geolocateSource: true });
}
async function startMapHeading() {
  // Asks for motion access (iOS) at once, within the tap.
  mapHeadingStarting = true; northState();
  let seen = false;
  try {
    const stop = await watchHeading(({ heading: value }) => {
      seen = true;
      mapHeading = mapHeading === null ? value : mapHeading + (((value - mapHeading) % 360 + 540) % 360 - 180) * .25;
      mapHeading = (mapHeading + 360) % 360;
      if (!turnQueued) { turnQueued = true; requestAnimationFrame(turnMap); }
    });
    // Tapped off while the prompt was open.
    if (!mapHeadingStarting) { stop(); return; }
    stopMapHeading = stop;
    // A computer has the event but no compass: say so instead of a green button doing nothing.
    setTimeout(() => { if (stopMapHeading === stop && !seen) { endMapHeading(); notice('No compass reading on this device.'); } }, 3000);
  } catch (error) { notice(error.message); }
  finally { mapHeadingStarting = false; northState(); }
}
$('north').onclick = () => {
  if (!map) return;
  if (stopMapHeading || mapHeadingStarting) { endMapHeading(); toNorth(); return; }
  if (!northUp() || !HEADING_POSSIBLE) { toNorth(); return; }
  startMapHeading();
};
$('zoom-in').onclick = () => map?.zoomIn();
$('zoom-out').onclick = () => map?.zoomOut();

// --- iPhone home-screen app: some iOS versions give the page a viewport that
// stops above the home indicator. The strip below shows only the page
// background (content drawn there is clipped), so the CSS turns the dock into
// a full-width bar of the same colour (html.short-view).
function measureUnder() {
  let gap = 0;
  if (navigator.standalone === true && /iPhone|iPod/.test(navigator.userAgent)) {
    const long = Math.max(screen.width, screen.height), short = Math.min(screen.width, screen.height);
    gap = (innerHeight >= innerWidth ? long : short) - innerHeight;
    // In portrait, a page that starts below the status bar (no top inset) is
    // shorter than the screen by that bar, not by a strip at the bottom.
    const below = innerHeight >= innerWidth && !(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) > 0);
    if (below || !(gap > 0 && gap <= 60)) gap = 0;
  }
  document.documentElement.classList.toggle('short-view', gap > 0);
}
measureUnder();
addEventListener('resize', measureUnder);
screen.orientation?.addEventListener?.('change', () => setTimeout(measureUnder, 300));

// --- No page zoom: only the map and the panorama respond to pinches. -------------
for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, event => event.preventDefault(), { passive: false });
document.addEventListener('touchmove', event => {
  if (event.touches.length > 1 && !event.target.closest?.('.maplibregl-canvas-container, #mountain-canvas')) event.preventDefault();
}, { passive: false });
// Double-tap zoom is already off: touch-action excludes it everywhere.
document.addEventListener('wheel', event => { if (event.ctrlKey && !event.target.closest?.('.maplibregl-canvas-container, #mountain-canvas')) event.preventDefault(); }, { passive: false });

// --- Start-up -----------------------------------------------------------------------------
async function offlineShell() {
  if (!('serviceWorker' in navigator)) return;
  const registration = navigator.serviceWorker.register('./sw.js');
  offerUpdates(registration, { version: APP_SHELL_VERSION, box: $('update') });
  await registration;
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
// Credits: one plain line on the map; the full list is in Credits & details (from Options).
function creditControl() {
  return { onAdd() {
    const link = node('button'); link.type = 'button'; link.className = 'maplibregl-ctrl map-credit'; link.id = 'map-credit';
    link.onclick = () => { openSheet('credits-sheet'); $('credits').scrollIntoView({ block: 'start' }); };
    requestAnimationFrame(showCredit);
    return link;
  }, onRemove() {} };
}
// With aerial photos, the credit names the imagery source around the map centre.
function showCredit() {
  const link = $('map-credit'); if (!link) return;
  let text = '© OpenStreetMap';
  if (settings.aerial && map) {
    const c = map.getCenter(), z = Math.max(globalThis.TerraAerial.MIN_ZOOM, Math.min(16, Math.round(map.getZoom())));
    text += ` · ${globalThis.TerraAerial.sourceAt(c.lng, c.lat, z).credit}`;
  } else if (settings.geology && map) {
    const c = map.getCenter(), survey = globalThis.TerraGeology.mapAt(c.lat, c.lng, settings.geologyStyle);
    text += ` · ${settings.geologyStyle === 'rocks' ? 'Rocks' : 'Geology'} ${survey.name}`;
    // Options: why ISPRA's own map has straight seams.
    $('geology-sheets').hidden = settings.geologyStyle !== 'maps' || survey.id !== 'it';
  }
  if (settings.radar) text += rainForecastShown() ? ` · ${RAIN_FORECAST_CREDIT}` : ` · Radar DPC, OPERA · ${STORM_LIVE_CREDIT}`;
  if (settings.snow) text += ` · ${snow?.credit ?? SNOW_FORECAST_CREDIT}`;
  if (settings.wind) text += ` · ${wind?.credit ?? WIND_CREDIT}`;
  if (settings.temperature) text += ` · ${TEMPERATURE_CREDIT}`;
  if (settings.cloud) text += ` · ${cloud?.credit ?? CLOUD_CREDIT}`;
  if (settings.avalanche) text += ` · ${AVALANCHE_CREDIT}`;
  if (settings.storms) text += ` · ${settings.stormView === 'live' ? STORM_LIVE_CREDIT : STORM_FORECAST_CREDIT}`;
  if (sourceText(link) !== text) link.textContent = text;
}
function createMap() {
  // Mapterhorn has every tile through z12 and regional high-resolution data
  // (Alps, much of Europe) deeper; the service worker cuts any missing z13-14
  // tile from its parent, so contours and offline areas stay whole.
  configureTerrain(shellReady ? autoUrl('dem') : 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp', shellReady ? 14 : 12);
  const camera = remembered('camera', null);
  shownBase = shellReady ? baseUrl() : null;
  map = new maplibregl.Map({ container: 'map', style: currentStyle(), center: camera?.center || [10.84, 45.89], zoom: Number.isFinite(camera?.zoom) ? camera.zoom : 12, bearing: camera?.bearing || 0, pitch: settings.terrain3d ? camera?.pitch ?? 60 : 0,
    pixelRatio: mapPixelRatio(), maxTileCacheSize: 64, fadeDuration: 100, maxZoom: 18, minZoom: 2, maxPitch: 75, attributionControl: false });
  keepCenterOnGround(map);
  map.addControl(creditControl(), 'bottom-right');
  // Rain over the map, under saved areas, tracks, routes and names.
  radar = radarOverlay(map, maplibregl, { under: ['saved-areas'], onBusy: showWeatherBusy });
  // With the rain, the last hour's lightning on top of it as crosses, so the
  // rain shows between them (added after the radar's layers, so above them).
  radarLightning = lightningCrosses(map, { prefix: 'radar-lightning', under: ['saved-areas'] });
  document.querySelector('.radar-bar:not(.layer-bar) .radar-status').insertAdjacentHTML('beforebegin', '<p class="layer-note radar-lightning-note"><span class="cross-key hour" aria-hidden="true">×</span> lightning in the last hour, seen by Meteosat; <span class="cross-key recent" aria-hidden="true">×</span> in the last 15 minutes.</p>');
  // The rain forecast and its chance, the radar's other views, once a forecast pack is there.
  if (pack) {
    rainForecast = rainForecastOverlay(map, { pack, under: ['saved-areas'], onBusy: showWeatherBusy, view: settings.rainView === 'chance' ? 'chance' : 'forecast', onView: setRainView });
    // The open data is asked only when a layer is shown.
    (pack.live ? Promise.resolve(true) : pack.open()).then(ready => {
      if (!ready) return;
      const head = node('div', undefined, 'layer-head');
      head.innerHTML = '<div class="modes layer-mode" role="radiogroup" aria-label="Rain view"></div>';
      for (const { id, text } of RAIN_VIEWS) {
        const button = node('button', text);
        button.type = 'button'; button.setAttribute('role', 'radio'); button.setAttribute('aria-checked', String(id === 'radar'));
        button.onclick = () => setRainView(id); head.firstChild.append(button);
      }
      document.querySelector('.radar-bar:not(.layer-bar)').prepend(head);
      updateSettings();
    });
  }
  // Snow on the ground, under rivers, routes and names.
  snow = snowOverlay(map, { under: ['waterway', 'saved-areas'], mode: settings.snowView, pack, onSource: showCredit, onBusy: showWeatherBusy, onMode: view => { settings.snowView = view; remember('settings', settings); showCredit(); } });
  // Thunderstorm risk or live lightning, like the rain.
  // Temperature from the forecast pack, under rivers, routes and names.
  temperature = temperatureOverlay(map, { under: ['waterway', 'saved-areas'], pack, onBusy: showWeatherBusy });
  // Fog and low cloud, under rivers, routes and names.
  cloud = cloudOverlay(map, { under: ['waterway', 'saved-areas'], pack, onSource: showCredit, onBusy: showWeatherBusy });
  // Avalanche danger by region, or steep slopes by the bulletin, under routes and names.
  avalanche = avalancheOverlay(map, { under: ['saved-areas'], mode: settings.avalancheView, demTile, onBusy: showWeatherBusy, onMode: view => { settings.avalancheView = view; remember('settings', settings); } });
  // Wind arrows, on top of everything but never hiding a name.
  wind = windOverlay(map, { height: settings.windHeight, animate: settings.windAnimate, pack, onSource: showCredit, onBusy: showWeatherBusy, onHeight: height => { settings.windHeight = height; remember('settings', settings); }, onAnimate: on => { settings.windAnimate = on; remember('settings', settings); } });
  storms = stormOverlay(map, { under: ['saved-areas'], mode: settings.stormView, onBusy: showWeatherBusy, onMode: view => { settings.stormView = view; remember('settings', settings); showCredit(); } });
  watchLayerBars();
  // Tiles of the shown layer starting or finishing.
  for (const event of ['dataloading', 'sourcedata', 'idle']) map.on(event, showWeatherBusy);
  installIcons(map);
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 90 }), 'bottom-left');
  geolocate = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserHeading: false, fitBoundsOptions: { maxZoom: 15 } });
  map.addControl(geolocate, 'top-right');
  for (const event of ['trackuserlocationstart', 'trackuserlocationend', 'userlocationfocus', 'userlocationlostfocus']) geolocate.on(event, () => setTimeout(locateState, 0));
  geolocate.on('geolocate', position => { lastFix = Object.assign([position.coords.latitude, position.coords.longitude], { time: navigator.geolocation.stale ? position.timestamp : Date.now(), accuracy: position.coords.accuracy }); positions.located(position); here.located(position); if (!navigator.geolocation.stale) around.at(lastFix[0], lastFix[1]); if (compass && !stopHeading) startHeading(); locateState(); updatePositionMarker(!!navigator.geolocation.stale); });
  geolocate.on('error', error => { locateState(); updatePositionMarker(true); notice(error.code === 1 ? 'Location permission was denied.' : 'Your position is unavailable right now.'); });
  map.on('moveend', () => {
    const p = map.getCenter(); remember('camera', { center: [p.lng, p.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() });
    coverageStatus(); updateFrame(); showCredit();
  });
  map.on('idle', () => around.looked(map.getBounds().toArray().flat(), map.getZoom()));
  map.on('move', () => { if (openSheetId === 'packs-dialog') updateFrame(); showCenter(); });
  map.on('rotate', () => { $('north').querySelector('svg').style.transform = `rotate(${-map.getBearing()}deg)`; northState(); });
  map.on('rotatestart', event => { if (event.originalEvent && stopMapHeading) endMapHeading(); });
  map.on('click', event => { if (openSheetId === 'packs-dialog') return; if (openSheetId === 'route-sheet') { planner.add(event.lngLat); return; } if (onMe(event.point, 20)) { here.open(); return; } inspect(event); });
  map.on('error', () => {});
  // (MapLibre says so only as it draws a frame, and none may follow the last tile
  // when that one fails: tracks, places and friends would wait for a touch.)
  const nudge = setInterval(() => map.triggerRepaint(), 500);
  map.once('load', () => clearInterval(nudge));
  map.on('load', () => {
    addOverlays(); mine.attach(map); planner.attach(map); follow.attach(map); corrections.attach(map); places.attach(map); friends.attach(map); photos.attach(map); updateSettings(); $('north').querySelector('svg').style.transform = `rotate(${-map.getBearing()}deg)`; northState(); });
  map.on('idle', () => { coverageStatus(); showCenter(); });
  addEventListener('resize', showCenter);
  // (Sheets change size as they open, fill or are dragged.)
  const sheetSize = new ResizeObserver(() => showCenter());
  for (const sheet of SHEETS) sheetSize.observe($(sheet));
}
// After an update, say so briefly on the first start with the new version.
function announceUpdate() {
  const seen = remembered('shell-version', null);
  remember('shell-version', APP_SHELL_VERSION);
  if (!seen || seen === APP_SHELL_VERSION) return;
  const box = node('div', undefined, 'update-toast'); box.setAttribute('role', 'status');
  box.append(node('b', 'Terra updated'), node('span', `version ${APP_SHELL_VERSION.replace(/\D+/, '')}`));
  const hide = () => { box.classList.add('gone'); setTimeout(() => box.remove(), 400); };
  box.onclick = hide; document.body.append(box); setTimeout(hide, 2200);
}
async function start() {
  updateSettings();
  try { await offlineShell(); } catch (error) { notice(error.message); }
  try { await renderRegions(); } catch { notice('Device storage is unavailable. Saved areas cannot be opened.'); }
  storageReady = migrateSavedAreas({ progress: notice }).then(async moved => {
    if (moved?.length) { regionsChanged(); await renderRegions(); notice('Offline storage updated: overlapping areas now share their files.'); }
    await sweepSavedTiles();
    await sweepNature((await read('regions')).map(region => region.id));
  }).catch(error => console.warn('Offline storage update', error));
  createMap();
  // A link opens at once: the map is only ready when all its tiles have come,
  // which can take long on a weak signal (and they should be the link's).
  openAddress(); addEventListener('hashchange', openAddress);
  coverageStatus();
  for (const id of ['open-packs', 'open-settings', 'open-mountains', 'open-route', 'open-track', 'open-places']) $(id).disabled = false;
  positions.start();
  friends.start();
  // (Nothing of trips that are gone is dropped when some could not be read.)
  positions.ready.then(() => { photos.start({ prune: positions.complete }); learner.start({ prune: positions.complete }); });
  announceUpdate();
  if (await reportInterrupted()) return;
  // Offline maps live behind the status cloud: say so once, until an area is saved.
  if (!regions.length && !remembered('offline-tip', false)) { remember('offline-tip', true); notice('Tip: tap the cloud at the top left to save maps for offline use.'); }
}
start().catch(error => notice(`Could not open the map: ${error.message}`));
export { map };

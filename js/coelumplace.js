// The place in the sky explorer (coelumui.js): its search, elevation and map,
// and the present position.
import { esc } from './coelum.js';
import { searchPlaces, fetchPlace, fetchElevation } from './lookup.js';
import { observerOrigin } from './astro.js';
import { releaseTerrainRaster } from './terrainraster.js';
import { storedTerrainHorizon } from './skyterrain.js';
import { storedHorizon } from './skyhorizon.js';
import { t as translate } from './i18n.js';
import { mountMap } from './eventview.js';

export function createPlaceControls(ui) {
  const {
    $, options, root, cancelTerrain, ctx, clearTrajectoryHistory, model, setTerrain, applyHorizon, syncLayers, showTerrain,
    terrainForPlace, views, showPanel, mountSwitch, pause, draw,
  } = ui;
  // The place: the calculator's cities and places found before, typed
  // coordinates, a search online (OpenStreetMap) or the device's position.
  const placeInput = $('.coelum-place-form input'), placeResults = $('.coelum-place-results'), placeStatus = $('.coelum-place-status');
  let placeMatches = [];
  const coordinates = (text) => {
    const m = /^\s*([+−-]?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*([+−-]?\d+(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i.exec(text);
    if (!m) return null;
    const lat = Number(m[1].replace('−', '-')) * (/s/i.test(m[2] || '') ? -1 : 1), lon = Number(m[3].replace('−', '-')) * (/w/i.test(m[4] || '') ? -1 : 1);
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon, h: null, name: `${lat.toFixed(3)}°, ${lon.toFixed(3)}°` } : null;
  };
  const renderPlaces = () => {
    placeResults.innerHTML = placeMatches.map((p, i) => `<button type="button" class="coelum-place" data-place-index="${i}" role="listitem"><span>${esc(p.name)}</span><small>${p.needsRefresh ? 'Update saved coordinates online' : `${p.lat.toFixed(2)}°, ${p.lon.toFixed(2)}°${Number.isFinite(p.h) ? ` · ${Math.round(p.h)} m` : ''}`}</small></button>`).join('');
  };
  const showPlaces = (query) => {
    const typed = coordinates(query);
    placeMatches = typed ? [typed] : searchPlaces(query, options.places?.() || {});
    renderPlaces();
    placeStatus.textContent = query.trim() && !placeMatches.length ? 'No saved matches: search online.' : '';
  };
  let placeRequest = 0;
  const setPlace = async (p) => {
    const request = ++placeRequest;
    if (p.needsRefresh && p.lookupQuery) {
      placeStatus.textContent = 'Updating saved location…';
      const [key, found] = await fetchPlace(p.lookupQuery);
      if (request !== placeRequest || !root.isConnected) return;
      options.rememberPlace?.(key, found);
      p = { ...found, keepPanel: p.keepPanel, repairOriginal: p.repairOriginal };
    }
    const origin = observerOrigin([0,0,0,p.origin]);
    let h = origin === 'topocentric' ? p.h : 0;
    if (!Number.isFinite(h)) { placeStatus.textContent = 'Getting the elevation…'; try { h = await fetchElevation(p.lat, p.lon); } catch { h = 0; } }
    if (request !== placeRequest || !root.isConnected) return;
    cancelTerrain(); ui.terrainSurface = null; ui.terrainNames = null; releaseTerrainRaster(ctx);
    clearTrajectoryHistory();
    ui.catalogOrigin = null;
    ui.place = [p.lat, p.lon, h, ...(origin === 'topocentric' ? [] : [origin])]; ui.placeLabel = origin === 'barycentric' ? 'Sun' : p.name.split(',').slice(0, 2).join(',');
    if (p.repairOriginal) { model.place = [...ui.place]; model.label = ui.placeLabel; }
    setTerrain(observerOrigin(ui.place) === 'topocentric' ? storedTerrainHorizon(ui.place) || storedHorizon(ui.place) : null);
    applyHorizon(); syncLayers(); showTerrain(); terrainForPlace();
    if (views.sky?.auto) views.sky = null;
    ui.eventsDay = null; placeStatus.textContent = '';
    options.onPlace?.([...ui.place], ui.placeLabel);
    if (p.keepPanel) showElevation(); else showPanel(null);
    ui.animator = null;
    if (origin !== 'topocentric' && ui.mount === 'altaz') { mountSwitch.reset('equatorial'); ui.setMount('equatorial'); }
    ui.showMount();
    if (ui.playing) pause(); else draw(true);
  };
  // The ground elevation of the current place: shown, editable, or automatic.
  const elevationInput = $('[data-place-elevation]');
  const showElevation = () => {
    const ground = observerOrigin(ui.place) === 'topocentric';
    $('[data-place-elevation-row]').hidden = !ground;
    elevationInput.setCustomValidity('');
    if (ground && document.activeElement !== elevationInput) elevationInput.value = Number.isFinite(ui.place[2]) ? String(Math.round(ui.place[2] * 10) / 10) : '';
  };
  elevationInput.addEventListener('input', () => elevationInput.setCustomValidity(''));
  elevationInput.addEventListener('change', async () => {
    const h = Number(elevationInput.value.replace('−', '-'));
    if (elevationInput.value.trim() === '' || !Number.isFinite(h) || h < -500 || h > 9000) { elevationInput.setCustomValidity(translate('Enter the ground elevation in metres, between −500 and 9000.')); elevationInput.reportValidity(); return; }
    if (h === ui.place[2]) return;
    await setPlace({ lat: ui.place[0], lon: ui.place[1], h, name: ui.placeLabel, keepPanel: true });
  });
  $('[data-reset-place-elevation]').addEventListener('click', () => setPlace({ lat: ui.place[0], lon: ui.place[1], h: null, name: ui.placeLabel, keepPanel: true }));
  const showPlaceMap = () => {
    showPanel('map');
    const preferences = new Map();
    ui.placeMap = mountMap($('.coelum-map-body'), { place: ui.place.slice(0, 2), penN: [], penS: [], band: [], center: [] }, {
      store: { get: (key, fallback) => preferences.get(key) ?? fallback, set: (key, value) => preferences.set(key, value) },
      toast: (message) => ui.say(message),
    }, { onSelectPlace: async ([lat, lon]) => {
      try { await setPlace({ lat, lon, h: null, name: `${lat.toFixed(3)}°, ${lon.toFixed(3)}°` }); }
      catch (e) { ui.say(e.message); }
    } });
  };
  placeInput.addEventListener('input', () => showPlaces(placeInput.value));
  $('.coelum-place-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const query = placeInput.value.trim();
    if (!query || coordinates(query)) return;
    placeStatus.textContent = 'Looking it up…';
    try {
      const [key, found] = await fetchPlace(query);
      options.rememberPlace?.(key, found);
      placeMatches = [found, ...placeMatches.filter((p) => p.name !== found.name)];
      renderPlaces();
      placeStatus.textContent = 'Tap a place to use it.';
    } catch (e) { placeStatus.textContent = e.message; }
  });
  const here = () => new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('No location on this device')); return; }
    navigator.geolocation.getCurrentPosition((pos) => resolve(pos.coords), (e) => reject(new Error(e.message || 'Location not available')), { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  });

  const useCurrentLocation = async (notify = false) => {
    placeStatus.textContent = 'Finding your position…';
    if (notify) ui.say('Finding your position…');
    try {
      const c = await here();
      await setPlace({ lat: c.latitude, lon: c.longitude, h: null, name: `${c.latitude.toFixed(3)}°, ${c.longitude.toFixed(3)}°` });
    } catch (e) {
      placeStatus.textContent = e.message;
      if (notify) ui.say(e.message);
    }
  };
  return {
    placeInput, placeStatus, showPlaces, setPlace, showElevation, showPlaceMap, useCurrentLocation,
    get placeMatches() { return placeMatches; },
  };
}

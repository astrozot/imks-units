// The local terrain of the sky explorer (coelumui.js): its download, the
// skyline, the names on it and how they look.
import { terrainAppearance, terrainKey, restoreTerrain, prepareTerrain } from './skyterrain.js';
import { terrainNameGroups, TERRAIN_NAME_GROUPS, terrainFeatureEnabled } from './terrainfeatures.js';
import { observerOrigin } from './astro.js';
import { esc } from './coelum.js';
import { EYE_HEIGHT, TERRAIN_GEOMETRY_REVISION } from './terrainmesh.js';
import { prepareTerrainNames, prefetchTerrainNames } from './terrainnames.js';
import { releaseTerrainRaster } from './terrainraster.js';

export function createTerrain(ui) {
  const {
    $, syncLayers, applyHorizon, draw, root, input, setTerrain, ctx,
  } = ui;
  // Local terrain is generated in a cancellable worker and retained offline.
  const terrainNote = $('.coelum-terrain-note');
  let terrainJob = null, terrainNamesJob = null, terrainRestoreSerial = 0, terrainPhase = '';
  const cancelTerrainNames = () => { terrainNamesJob?.abort(); terrainNamesJob = null; if (ui.terrainNames?.status === 'loading') ui.terrainNames = null; syncLayers(); };
  const cancelTerrain = () => { terrainRestoreSerial++; terrainJob?.abort(); terrainJob = null; cancelTerrainNames(); };
  const choosePeakDisplay = (state) => {
    ui.appearance = terrainAppearance({ ...ui.appearance, peakNames: state !== 'off', peakLabels: state === 'labels' });
    appearanceControls(); applyHorizon(); syncLayers(); draw();
    if (terrainNameGroups(ui.appearance).length) void loadCurrentTerrainNames(); else cancelTerrainNames();
    showTerrain();
  };
  const appearanceControls = () => {
    for (const el of root.querySelectorAll('[data-terrain-setting]')) {
      const key = el.dataset.terrainSetting;
      if (el.type === 'checkbox') el.checked = ui.appearance[key]; else el.value = ui.appearance[key];
    }
    for (const el of root.querySelectorAll('[data-terrain-output]')) el.value = `${Math.round((ui.appearance[el.dataset.terrainOutput] + 2) * 25)}%`;
  };
  appearanceControls();
  root.addEventListener('input', ev => {
    const key = ev.target.dataset.terrainSetting;
    if (!key) return;
    ui.appearance = terrainAppearance({ ...ui.appearance, ...(key === 'peakNames' && ev.target.checked ? { peakLabels: true } : {}), [key]: ev.target.type === 'checkbox' ? ev.target.checked : ev.target.type === 'range' ? Number(ev.target.value) : ev.target.value });
    appearanceControls(); applyHorizon(); syncLayers(); draw();
    if (Object.values(TERRAIN_NAME_GROUPS).includes(key)) { if (terrainNameGroups(ui.appearance).length) void loadCurrentTerrainNames(); else cancelTerrainNames(); showTerrain(); }
  });
  const showTerrain = (text) => {
    terrainNote.hidden = false;
    const buttons = `<span class="coelum-chips"><button type="button" class="coelum-chip" data-terrain="refresh">Download terrain</button><button type="button" class="coelum-chip" data-terrain="forget">Forget</button>${ui.terrain && observerOrigin(ui.place) === 'topocentric' ? '<button type="button" class="coelum-chip" data-terrain="declinations">Skyline declinations</button>' : ''}</span>`;
    // One element per sentence, for the page's translation (i18n.js).
    const sentence = (text) => `<span>${esc(text)}</span>`;
    const note = ui.terrainSurface ? [
      'The terrain around this place, from Mapterhorn elevation models out to 150 km.',
      ui.terrainSurface.persisted ? 'Saved for offline use.' : ui.terrainSurface.persisted === undefined ? 'Saving for offline use…' : 'Available this session; offline storage did not respond (closing and reopening Coelum usually fixes this).',
      ui.terrainSurface.eye < ui.terrainSurface.pointGround && `This place’s elevation (${Math.round(ui.terrainSurface.eye - EYE_HEIGHT)} m) is below the terrain model’s ground here (${Math.round(ui.terrainSurface.pointGround)} m); set it in the Place panel.`,
      ui.terrainSurface.metrics.samplingCoverage?.fallbackSamples && 'Some areas use coarser source coverage.',
      ui.terrainSurface.metrics.geometryRevision !== TERRAIN_GEOMETRY_REVISION && 'Download terrain again for finer mountain detail.',
    ].filter(Boolean).map(sentence).join(' ') : sentence(ui.terrain ? 'A saved skyline is available. Download the mountain surfaces for shading and shadows.' : 'Download local mountains and their horizon (typically 30–50 MB), then use them offline. Source detail varies; buildings and trees are excluded.');
    const names = ui.terrainNames?.surface === ui.terrainSurface ? ui.terrainNames : null;
    const nameNote = !ui.terrainSurface || !terrainNameGroups(ui.appearance).length ? '' : names?.status === 'ready'
      ? `${sentence(`Ground labels: ${names.features.filter(f => terrainFeatureEnabled(f, ui.appearance)).length} visible.`)} ${sentence(names.persisted ? 'Names saved for offline use.' : 'Names available this session.')}`
      : names?.status === 'error' ? `${sentence('Ground labels unavailable:')} ${sentence(names.error)}.` : names?.status === 'loading' ? sentence(names.phase || 'Loading ground labels…') : '';
    terrainNote.innerHTML = text || note + buttons;
    $('[data-ground-label-note]').innerHTML = !ui.terrainSurface ? sentence('Load local terrain in Horizon before downloading ground labels.') : nameNote || sentence('Download selected ground labels from OpenStreetMap and GeoNames for offline use.');
    $('[data-terrain="names"]').disabled = !ui.terrainSurface || !terrainNameGroups(ui.appearance).length || Boolean(terrainNamesJob);
  };
  const loadCurrentTerrainNames = async (refresh = false) => {
    if (ui.horizon !== 'terrain' || !ui.terrainSurface || !terrainNameGroups(ui.appearance).length) return;
    const groups = terrainNameGroups(ui.appearance);
    // Let an active category finish; additional switches queue only the missing
    // categories afterward instead of throwing away a download in progress.
    if (terrainNamesJob) return;
    if (!refresh && ui.terrainNames?.surface === ui.terrainSurface && ui.terrainNames.status === 'ready' && groups.every(group => ui.terrainNames.groups?.includes(group))) return;
    cancelTerrainNames();
    const job = new AbortController(), requestedSurface = ui.terrainSurface;
    const previous = ui.terrainNames?.surface === requestedSurface ? ui.terrainNames.features : [];
    terrainNamesJob = job; ui.terrainNames = { surface: requestedSurface, status: 'loading', features: previous, groups };
    applyHorizon(); syncLayers(); showTerrain(); draw();
    try {
      const result = await prepareTerrainNames(requestedSurface, { signal: job.signal, refresh, groups, onProgress: phase => {
        if (terrainNamesJob === job) { ui.terrainNames.phase = phase; showTerrain(); }
      } });
      if (!root.isConnected || terrainNamesJob !== job || requestedSurface !== ui.terrainSurface) return;
      ui.terrainNames = { ...result, surface: requestedSurface, status: 'ready', groups };
    } catch (e) {
      if (!root.isConnected || terrainNamesJob !== job || requestedSurface !== ui.terrainSurface) return;
      ui.terrainNames = { surface: requestedSurface, status: 'error', features: [], error: e.message };
    }
    if (terrainNamesJob === job) terrainNamesJob = null;
    if (document.activeElement === input && input.value) ui.updateSearch();
    applyHorizon(); syncLayers(); showTerrain(); draw();
    if (ui.terrainNames?.status === 'ready' && terrainNameGroups(ui.appearance).some(group => !groups.includes(group))) void loadCurrentTerrainNames();
  };
  const restoreCurrentTerrain = async () => {
    const serial = ++terrainRestoreSerial;
    if (observerOrigin(ui.place) !== 'topocentric') return;
    const key = terrainKey(ui.place), data = await restoreTerrain([...ui.place]);
    if (!root.isConnected || serial !== terrainRestoreSerial || key !== terrainKey(ui.place) || terrainJob || !data) return;
    ui.terrainSurface = data; setTerrain(data.profile); applyHorizon(); syncLayers(); showTerrain(); draw();
    void loadCurrentTerrainNames();
  };
  const chooseHorizon = async (value, refresh = false) => {
    if (value === 'terrain' && observerOrigin(ui.place) !== 'topocentric') { ui.say('Choose a location on Earth to use terrain.'); return; }
    if (value !== 'terrain') { cancelTerrain(); releaseTerrainRaster(ctx); }
    if (value === 'terrain') {
      if (terrainJob) return;
      const needsSurface = !ui.terrainSurface || refresh;
      if (needsSurface) { cancelTerrainNames(); ui.terrainNames = null; }
      const job = new AbortController(), requestedPlace = [...ui.place], key = terrainKey(ui.place);
      terrainJob = job; terrainPhase = needsSurface ? 'download' : 'render'; syncLayers();
      showTerrain('Preparing terrain… <button type="button" class="coelum-chip" data-terrain="cancel">Cancel</button>');
      // Paint the selected, breathing icon before restoring or uploading a
      // cached surface: its first GPU draw can block a slow phone for seconds.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (terrainJob !== job || !root.isConnected || key !== terrainKey(ui.place)) return;
      try {
        if (needsSurface) {
          if (terrainNameGroups(ui.appearance).length) void prefetchTerrainNames(requestedPlace, { groups: terrainNameGroups(ui.appearance), signal: job.signal });
          const data = await prepareTerrain(requestedPlace, { signal: job.signal, refresh, onCover: surface => { if (root.isConnected && ui.terrainSurface === surface) draw(); }, onSaved: surface => { if (root.isConnected && ui.terrainSurface === surface) showTerrain(); }, progress: text => {
            if (terrainJob === job && root.isConnected && key === terrainKey(ui.place)) showTerrain(`${esc(text)} <button type="button" class="coelum-chip" data-terrain="cancel">Cancel</button>`);
          } });
          if (terrainJob !== job || !root.isConnected || key !== terrainKey(ui.place)) return;
          terrainPhase = 'render'; syncLayers();
          // Let the faster pulse paint before the first terrain draw.
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          if (terrainJob !== job || !root.isConnected || key !== terrainKey(ui.place)) return;
          ui.terrainSurface = data; setTerrain(data.profile);
        }
      } catch (e) {
        if (terrainJob !== job || !root.isConnected || key !== terrainKey(ui.place)) return;
        terrainJob = null; syncLayers(); ui.say(e.message); showTerrain(`<span>${esc(e.message)}.</span>${navigator.onLine === false ? ' <span>Local terrain needs a connection for its first download.</span>' : ''} <button type="button" class="coelum-chip" data-terrain="refresh">Try again</button>`); return;
      }
    }
    ui.horizon = value;
    try { localStorage.setItem('imks-coelum-horizon', value); } catch { /* private mode */ }
    applyHorizon(); syncLayers(); showTerrain(); draw();
    if (value === 'terrain') { terrainJob = null; syncLayers(); }
    if (value === 'terrain') void loadCurrentTerrainNames(refresh);
  };
  // A new place keeps the chosen horizon: local terrain is restored, or built
  // (tiles kept from nearby places are not downloaded again).
  const terrainForPlace = () => {
    if (ui.horizon === 'terrain' && observerOrigin(ui.place) === 'topocentric') void chooseHorizon('terrain');
    else void restoreCurrentTerrain();
  };
  return {
    cancelTerrain, choosePeakDisplay, appearanceControls, showTerrain, loadCurrentTerrainNames, chooseHorizon, terrainForPlace,
    get terrainJob() { return terrainJob; },
    get terrainNamesJob() { return terrainNamesJob; },
    get terrainPhase() { return terrainPhase; },
  };
}

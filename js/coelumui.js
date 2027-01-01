import { createPrecipitation, precipitationState, streetWetness } from './precipitation.js';
import { onLanguageChange, t as translate } from './i18n.js';
import { ATMOSPHERE_DEFAULTS, atmosphereSettings } from './atmosphere.js';
import { loadForecast, forecastAt } from './weather.js';
import { setWeatherRefraction } from './refraction.js';
import { redMode, setRedMode } from './redmode.js';
import { FRAMING_DEFAULTS, framingField, framingExtent } from './framing.js';
import {trajectoryCoordinates,relativeTrajectoryVector} from './skytrajectory.js';
import { loadOpenNGC } from './deepcatalog.js';
// The coelum explorer: two views of the same sky (a map-like chart and a
// realistic sky), search, layers, legend, time controls and a full-screen
// mode whose controls fade away while the sky is left alone.
import { MountSwitcher } from './mountswitch.js';
import { precisePositionControls } from './precisionpositions.js';
import { preventPageZoom } from './pagezoom.js';
import { formatSkyTime, skyStatusTime, setSkyCalendar, skyDateIsJulian } from './coelumtime.js';
import { followGuide } from './followguide.js';
import { ALMANAC_ICON, renderAlmanac } from './almanac.js';
import { SAT_GROUPS, chooseGroups, loadSatellites, satelliteList } from './satellites.js';
import { loadComets, cometList } from './comets.js';
import { stepPlaybackSpeed, formatPlaybackSpeed, setSatellites, setComets, skyObjectAt, skyFrame, createSkyAnimator, skyChart, unprojectSky, rotateSky, chartRadius, objectDetails, catalogDetailCoordinates, chartLegend, searchAngularField, findObject, limitTime, pointVector, unit3, dot3, R, SKY_IDENTITY, DEFAULT_LAYERS, lookAt, projectVector, refractVector, refraction, horizonToJ2000, faintCount, faintDepth, setMinorBodies, hasMoons, horizontalVector, diskRadius, horizonToGalactic } from './coelum.js';
import { observerOrigin, planetOf, siderealTime } from './astro.js';
import { deltaTShift, setDeltaTShift, sigma } from './deltatshift.js';
import { PLACE_LOOKUP_VERSION } from './lookup.js';
import { skyScene, skyPointScale, SKY_LAYERS, defaultSkyView, skyRadius, moonTexture } from './coelumsky.js';
import { storedHorizon, forgetHorizon, horizonAt } from './skyhorizon.js';
import { forgetTerrain, storedTerrainHorizon, terrainAppearance, TERRAIN_DEFAULTS } from './skyterrain.js';
import { terrainFeatureDetails, terrainFeatureEnabled, TERRAIN_NAME_COLORS } from './terrainfeatures.js';
import { releaseTerrainRaster, terrainStats } from './terrainraster.js';
import { planetMap } from './skyview.js';
import { lunarFeatureDetails, LUNAR_MIN_RADIUS, loadLunarFeatures } from './lunarfeatures.js';
import { marsFeatureDetails, MARS_MIN_RADIUS, loadMarsFeatures } from './marsfeatures.js';
import { LAYER_COLORS, ICONS, LAYER_ICONS, CONFIGURABLE_LAYERS } from './coelumicons.js';
import { solveLook, levelChart, zenithSide, SKY_MAX } from './chartcamera.js';
import { updateReceipt, workerVersion, forceAppUpdate } from './appupdate.js';
import { loadFaintStars } from './faintstars.js';
import { explorerMarkup } from './coelummarkup.js';
import { createDetailTimes } from './coelumdetail.js';
import { createTerrainLens } from './coelumlens.js';
import { createAir } from './coelumair.js';
import { createFraming } from './coelumframing.js';
import { createMeasure } from './coelummeasure.js';
import { createAlignment } from './coelumalignment.js';
import { createMoons } from './coelummoons.js';
import { createDownloads } from './coelumdownloads.js';
import { createTerrain } from './coelumterrain.js';
import { createTimeControls } from './coelumtimebar.js';
import { createPlaceControls } from './coelumplace.js';
import { createPhone } from './coelumphone.js';
import { createSearch } from './coelumsearch.js';
import { createGestures } from './coelumgestures.js';

let explorers = 0;

// Kept separate from calculator state: exploring never changes the saved
// calculation. Timers end automatically when the sheet's root is removed.
// options (from the app): places() and rememberPlace(key, place), the
// places found online; minorBodies(), the minor planets and comets looked
// up; standalone, always in full screen (the Coelum app); onPlace(place,
// label), a place chosen; panels, more panels of the app, [{ key, label,
// icon, render(body, explorer), close?() }], each with its button on the
// rail and drawn anew on opening; close cancels work when it is hidden.
export function mountCoelum(root, model, formatTime, options = {}) {
  let stopAlmanac = null;
  const id = `coelum-${++explorers}`, extra = [{ key: 'almanac', label: 'Daily almanac', icon: ALMANAC_ICON,
    render: (body, explorer) => {
      if (observerOrigin(explorer.place) !== 'topocentric') { body.innerHTML = '<p class="coelum-panel-note">The daily almanac requires a location on Earth’s surface.</p>'; return; }
      stopAlmanac = renderAlmanac(body, explorer, timeZone(), (t) => limitTime(t) === t);
    },
  }, ...(options.panels || [])];
  let mode = 'chart', moonSize = 'magnitude';
  try { if (localStorage.getItem('imks-coelum-moon-size') === 'actual') moonSize = 'actual'; } catch { /* private mode */ }
  try { if (localStorage.getItem('imks-coelum-mode') === 'sky') mode = 'sky'; } catch { /* private mode */ }
  root.dataset.mode = mode;
  // The calendar of dates and the ΔT shift apply to every view and worker
  try { setSkyCalendar(localStorage.getItem('imks-coelum-calendar')); setDeltaTShift(localStorage.getItem('imks-coelum-delta-t')); } catch { /* private mode */ }
  const { html, titles: settingsTitles } = explorerMarkup({ id, mode, options, extra });
  root.innerHTML = html;
  const $ = (s) => root.querySelector(s);
  root.appendChild($('.coelum-map-panel'));
  const svg = $('.coelum-full'), statusTime = $('[data-action="time"] b'), statusPlace = $('[data-action="place"]'), statusPlaceLabel = $('.coelum-place-label'), statusCondition = $('.coelum-condition'), detail = $('[data-object-basic]'), viewport = $('.coelum-viewport');
  let catalogOrigin = null;
  // What the parts of the explorer in modules of their own (createAir,
  // createSearch…) share: each takes this and reads the present value.
  const ui = {
    get root() { return root; }, get model() { return model; }, get formatTime() { return formatTime; }, get options() { return options; },
    get id() { return id; }, get mode() { return mode; }, get $() { return $; }, get svg() { return svg; }, get viewport() { return viewport; },
    get catalogOrigin() { return catalogOrigin; }, set catalogOrigin(value) { catalogOrigin = value; }, get canvas() { return canvas; },
    get ctx() { return ctx; }, get input() { return input; }, get results() { return results; }, get searchDropdown() { return searchDropdown; },
    get searchKey() { return searchKey; }, get searchHint() { return searchHint; }, get terrainShare() { return terrainShare; },
    get terrainMove() { return terrainMove; }, get terrainAlign() { return terrainAlign; }, get lensPoint() { return terrainLensUI.lensPoint; },
    get lensRotation() { return terrainLensUI.lensRotation; },
    get lensHit() { return terrainLensUI.lensHit; }, set lensHit(value) { terrainLensUI.lensHit = value; },
    get lensRay() { return terrainLensUI.lensRay; }, set lensRay(value) { terrainLensUI.lensRay = value; },
    get lensSurface() { return terrainLensUI.lensSurface; }, set lensSurface(value) { terrainLensUI.lensSurface = value; },
    get hideTerrainLens() { return hideTerrainLens; }, get updateTerrainLens() { return updateTerrainLens; }, get layers() { return layers; },
    get airPreferences() { return airUI.airPreferences; }, get airForecast() { return airUI.airForecast; }, get views() { return views; },
    get size() { return size; }, get height() { return height; }, get place() { return place; }, set place(value) { place = value; },
    get placeLabel() { return placeLabel; }, set placeLabel(value) { placeLabel = value; }, get t() { return t; }, get frame() { return frame; },
    get drawn() { return drawn; }, get playing() { return playing; }, get selected() { return selected; }, get revealed() { return revealed; },
    get followTarget() { return followTarget; }, set followTarget(value) { followTarget = value; },
    get detailShown() { return detailShown; }, set detailShown(value) { detailShown = value; }, get clearGuide() { return clearGuide; },
    get measure() { return measureUI.measure; }, set measure(value) { measureUI.measure = value; },
    get measureHinted() { return measureUI.measureHinted; }, set measureHinted(value) { measureUI.measureHinted = value; },
    get measurable() { return measurable; }, get clearTrajectoryHistory() { return clearTrajectoryHistory; }, get jumpTime() { return jumpTime; },
    get animator() { return animator; }, set animator(value) { animator = value; },
    get flight() { return flight; }, set flight(value) { flight = value; }, get atmosphereOn() { return atmosphereOn; },
    get horizon() { return horizon; }, set horizon(value) { horizon = value; }, get terrain() { return terrain; },
    get terrainSurface() { return terrainSurface; }, set terrainSurface(value) { terrainSurface = value; },
    get terrainNames() { return terrainNames; }, set terrainNames(value) { terrainNames = value; }, get searchableTerrain() { return searchableTerrain; },
    get findTerrainFeature() { return findTerrainFeature; }, get appearance() { return appearance; }, set appearance(value) { appearance = value; },
    get setTerrain() { return setTerrain; }, get applyHorizon() { return applyHorizon; }, get mount() { return mount; },
    get mountSwitch() { return mountSwitch; }, get mountMatrix() { return mountMatrix; }, get toMount() { return toMount; },
    get mountCamera() { return mountCamera; }, get lookOf() { return lookOf; }, get skyView() { return skyView; }, get updateUI() { return updateUI; },
    get currentView() { return currentView; }, get lock() { return lock; }, get applyLock() { return applyLock; }, get setLock() { return setLock; },
    get moonSizing() { return moonSizing; }, get showRuler() { return showRuler; }, get draw() { return draw; },
    get requestDraw() { return requestDraw; }, get pause() { return pause; }, get interact() { return interact; },
    get stopFlight() { return stopFlight; }, get settle() { return settle; }, get scaleLimits() { return scaleLimits; }, get zoom() { return zoom; },
    get fit() { return fit; }, get goTo() { return goTo; }, get select() { return select; }, get panels() { return panels; },
    get topicSection() { return topicSection; }, set topicSection(value) { topicSection = value; },
    get topicTrigger() { return topicTrigger; }, set topicTrigger(value) { topicTrigger = value; }, get openLayerTopic() { return openLayerTopic; },
    get placeMap() { return placeMap; }, set placeMap(value) { placeMap = value; }, get panelOpen() { return panelOpen; },
    get showPanel() { return showPanel; }, get panelDismissal() { return panelDismissal; }, get moons() { return moonsUI.moons; },
    get closeMoons() { return closeMoons; }, get syncLayers() { return syncLayers; }, get cancelTerrain() { return cancelTerrain; },
    get showTerrain() { return showTerrain; }, get chooseHorizon() { return chooseHorizon; }, get terrainForPlace() { return terrainForPlace; },
    get fallbackTimeMode() { return timeUI.fallbackTimeMode; }, get timeZone() { return timeZone; },
    get eventsDay() { return timeUI.eventsDay; }, set eventsDay(value) { timeUI.eventsDay = value; }, get setTime() { return setTime; },
    get say() { return say; }, get orient() { return phoneUI.orient; }, get stopCamera() { return stopCamera; },
    get phoneCamera() { return phoneCamera; }, get applyPhone() { return applyPhone; }, get showMount() { return showMount; },
    get setMount() { return setMount; }, get setMode() { return setMode; }, get immersive() { return immersive; },
    get fullscreen() { return fullscreen; }, get updateSearch() { return updateSearch; }, get pointers() { return pointers; },
    get explorer() { return explorer; },
  };
  // The card of the selected object: its observing night, and when it rises and sets
  const { hideDetailNight, updateDetailNight, hideDetailEvents, updateDetailEvents } = createDetailTimes(ui);
  const precisePosition=precisePositionControls($('[data-object-precision]'),formatTime,()=>updateUI(true));
  const precipitation = createPrecipitation($('.coelum-precipitation'), { visible: () => root.isConnected && !root.hidden && !moonsUI.moons });
  const canvas = $('.coelum-canvas'), ctx = canvas.getContext('2d'), input = $('.coelum-search input'), results = $('.coelum-results'), searchDropdown = $('.coelum-search-dropdown'), searchKey = $('.coelum-search-key'), searchHint = $('.coelum-search-hint');
  // The magnifier over the terrain
  const terrainLensUI = createTerrainLens(ui);
  const { terrainShare, terrainMove, terrainAlign, hideTerrainLens, updateTerrainLens } = terrainLensUI;
  const layers = { chart: { ...DEFAULT_LAYERS }, sky: { ...SKY_LAYERS } };
  // A solved photo pinned on the sky view (coelumphoto.js): { overlay, opacity }.
  let photoOnSky = null;
  // The air, the clouds, the sea, the snow and the light pollution of the place
  const airUI = createAir(ui);
  const { ensureGlow, withGlow, showClouds, refractionWeather, clearSky, effectiveAir, skyClouds, skySea, skyWind, skyLakeIce, skySnow, airControls, saveAir, choosePollution } = airUI;
  let labelPreferences = {}, layerColors = { ...TERRAIN_NAME_COLORS };
  try {
    const saved = JSON.parse(localStorage.getItem('imks-coelum-layer-settings') || '{}');
    for (const key of ['constellations', 'stars', 'solar', 'satellites']) if (typeof saved.labels?.[key] === 'boolean') labelPreferences[key] = saved.labels[key];
    for (const key of ['ecliptic', 'horizontal', 'equatorial', 'galactic', ...Object.keys(TERRAIN_NAME_COLORS)]) if (LAYER_COLORS.some(([, color]) => color === saved.colors?.[key])) layerColors[key] = saved.colors[key];
    // An explicitly saved peak text colour becomes the unified peak colour.
    if (!saved.colors?.peakNames && LAYER_COLORS.some(([, color]) => color === saved.colors?.peakLabels)) layerColors.peakNames = saved.colors.peakLabels;
    if ([14, 17, 20].includes(saved.labelSize)) layers.chart.labelSize = layers.sky.labelSize = saved.labelSize;
  } catch { /* private mode or older settings */ }
  layers.chart.labelKinds = layers.sky.labelKinds = labelPreferences;
  layers.chart.layerColors = layers.sky.layerColors = layerColors;
  const saveLayerPreferences = () => {
    try { localStorage.setItem('imks-coelum-layer-settings', JSON.stringify({ labels: labelPreferences, colors: layerColors, labelSize: layers.chart.labelSize })); } catch { /* private mode */ }
  };

  const views = { chart: { scale: 1, rotation: [...SKY_IDENTITY] }, sky: null };
  const labelHistory = { chart: new Map(), sky: new Map() }, gridHistory = { chart: new Map(), sky: new Map() };
  // The real shape comes from the ResizeObserver at the end of setup. (If setup
  // throws before it, the 360×360 square is stretched to the screen: a sheared
  // sky is the sign of a setup error, shown by js/errorbox.js.)
  let size = 360, height = 360;
  let place = [...model.place], placeLabel = observerOrigin(place) === 'barycentric' ? 'Sun' : model.label;
  setMinorBodies(options.minorBodies?.() || []);
  setSatellites(satelliteList()); setComets(cometList());
  let t = model.t, frame = skyFrame(t, place), drawn, playing = false, last = 0, selected = null, unlitLunar = null, detailHTML = '';
  // Objects explicitly revealed by selection stay visible after the card closes.
  const revealed = new Set();
  let realTime = false;
  let followTarget = null, detailShown = false, longSelection = false;
  const guide = $('.coelum-follow-guide'), guideMarker = guide.querySelector('g'), guideRing = guide.querySelector('circle'), guideArrow = guide.querySelector('path'), guideText = guide.querySelector('text');
  const clearGuide = () => { followTarget = null; guide.setAttribute('hidden', ''); };
  const drawGuide = (rotation, scale) => {
    const o = phoneUI.orient?.tracker.filtered && followTarget && (findTerrainFeature(followTarget) || findObject(frame, followTarget));
    guide.toggleAttribute('hidden', !o);
    if (!o) return;
    const direction = mode === 'sky' && atmosphereOn() && !o.key?.startsWith('terrain:') ? refractVector(pointVector(o), place[2] || 0, airUI.airPreferences) : pointVector(o);
    const g = followGuide(direction, rotation, size, height, mode === 'sky' ? skyRadius(size, height, scale) : chartRadius(size, height, scale), mode === 'sky');
    guide.setAttribute('viewBox', `0 0 ${size} ${height}`);
    guideMarker.setAttribute('transform', `translate(${g.x} ${g.y})`);
    guideRing.setAttribute('r', g.ring);
    guideArrow.setAttribute('transform', `rotate(${g.bearing}) translate(${g.ring + 7} 0)`);
    guideArrow.style.display = g.acquired ? 'none' : '';
    guide.dataset.angle = g.angle.toFixed(2);
    guide.dataset.radius = g.ring.toFixed(2);
    guide.dataset.acquired = String(g.acquired);
    const label = `${o.key ? o.name : translate(o.name)} · ${translate(g.acquired ? 'In view' : `${Math.round(g.angle)}° away`)}${observerOrigin(place) === 'topocentric' && !o.key?.startsWith('terrain:') && o.alt < 0 ? ` · ${translate('Below horizon')}` : ''}`;
    const bottom = root.classList.contains('coelum-immersive') ? (parseFloat(root.style.getPropertyValue('--coelum-controls-height')) || 130) + 20 : 74;
    guideText.setAttribute('x', size / 2); guideText.setAttribute('y', height - bottom);
    guideText.textContent = label; guide.setAttribute('aria-label', label);
  };
  // The field of an eyepiece or a camera, and the saved equipment
  const framingUI = createFraming(ui);
  const { equipmentClick, drawFraming, chooseFraming, framingScale, zoomToFrame } = framingUI;
  // The angle between two points
  const measureUI = createMeasure(ui);
  const { measurable, drawMeasure, setMeasure } = measureUI;

  // Store playback trails only for long-press selections, in all three
  // coordinate systems at each sample's own time.
  const trajectories = new Map();
  let trajectoryReference = null;
  const clearTrajectoryHistory = () => {
    for (const trail of trajectories.values()) {
      trail.samples.length = 0; trail.time = null;
    }
  };
  const drawTrajectory = (rotation, scale) => {
    svg.querySelectorAll('.coelum-trajectory').forEach(line=>line.remove());
    for (const [name, trail] of trajectories) {
      const trajectory = trail.samples, o = findObject(frame,name);
      const reference = trajectoryReference !== name && trajectoryReference && findObject(frame,trajectoryReference);
      const currentReference = reference && trajectoryCoordinates(reference,frame);
      if (playing && o && t !== trail.time) {
        const coordinates = trajectoryCoordinates(o,frame), prev = trajectory.at(-1);
        if (!prev || Math.hypot(...coordinates.altaz.map((n,i)=>n-prev.altaz[i])) > 0.0001) trajectory.push({
          ...coordinates,time:t,reference:reference && {name:reference.name,coordinates:currentReference}
        });
        trail.time = t;
      }
      if (trajectory.length < 2) continue;
      const radius = (mode === 'sky' ? skyRadius : chartRadius)(size, height, scale);
      let path = '', connected = false, prev = null;
      const trajectoryMount = mountMatrix(reference ? 'galactic' : mount);
      for (const sample of trajectory) {
        let v;
        if (reference) {
          if (sample.reference?.name !== reference.name) {
            const position = skyObjectAt(reference,sample.time,place);
            if (!position) { connected=false; continue; }
            sample.reference = {name:reference.name,coordinates:trajectoryCoordinates(position,{matrix:position.coordinateMatrix})};
          }
          const relative = relativeTrajectoryVector(sample.galactic,sample.reference.coordinates.galactic,currentReference.galactic);
          v = fromMount(relative,trajectoryMount);
        } else v = fromMount(sample[mount],trajectoryMount);
        const direction = mode === 'sky' && atmosphereOn() ? refractVector(v, place[2] || 0, airUI.airPreferences) : v;
        const q = projectVector(direction, rotation, mode === 'sky');
        const x = size / 2 + q.x * radius, y = height / 2 + q.y * radius;
        // Break at the projection seam rather than drawing across the sky.
        if (q.z < -0.95 || !Number.isFinite(x + y)) { connected = false; prev = null; continue; }
        const join = connected && Math.hypot(x - prev.x, y - prev.y) < Math.max(size, height);
        path += `${join ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`;
        connected = true; prev = { x, y };
      }
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      line.setAttribute('class', 'coelum-trajectory');
      line.setAttribute('d', path);
      line.setAttribute('fill', 'none'); line.setAttribute('stroke', '#ff5555');
      line.setAttribute('stroke-width', '1.5'); line.setAttribute('opacity', '0.75');
      line.setAttribute('pointer-events', 'none');
      line.dataset.samples = String(trajectory.length);
      line.dataset.target = name; line.dataset.reference = reference?.name || mount;
      svg.append(line);
    }
  };
  const timeHistory = [];
  const jumpTime = (time, remember = true) => {
    const next = limitTime(time);
    if (remember && next !== t) timeHistory.push(t);
    realTime = false; t = next; animator = null; last = performance.now(); setPlay(playing);
  };
  let animator = null, animation = 0, lastUI = -Infinity, frameNumber = 0, speed = 60, flight = 0, interacting = false, settleTimer = 0;
  // Suppress daylight and refraction once a day passes in a real second,
  // without changing the atmosphere preference saved in the layer controls.
  const atmosphereOn = () => observerOrigin(place) === 'topocentric' && layers.sky.atmosphere && (!playing || Math.abs(speed) < 86400);
  // The horizon (shared by both views): the terrain's profile, if computed.
  // The horizon is flat or the local terrain (an older generic landscape
  // option reads as flat).
  let horizon = 'flat', terrain = null, terrainSurface = null, terrainNames = null;
  const searchableTerrain = () => terrainNames?.surface === terrainSurface && ['ready', 'loading'].includes(terrainNames.status) ? terrainNames.features.filter(f => terrainFeatureEnabled(f, appearance)) : [];
  const findTerrainFeature = key => key?.startsWith('terrain:') ? searchableTerrain().find(f => f.key === key) : null;
  let appearance = terrainAppearance();
  try { if (localStorage.getItem('imks-coelum-horizon') === 'terrain') horizon = 'terrain'; } catch { /* private mode */ }
  const setTerrain = (profile) => { terrain = profile ? horizonAt(profile) : null; };
  setTerrain(observerOrigin(place) === 'topocentric' ? storedTerrainHorizon(place) || storedHorizon(place) : null);
  // The app's panels follow the terrain and the air (set at the end).
  let refreshPanels = null;
  const applyHorizon = () => {
    layers.sky.horizon = horizon; layers.sky.terrain = terrain;
    layers.sky.terrainSurface = horizon === 'terrain' ? terrainSurface : null;
    layers.sky.terrainAppearance = appearance;
    layers.sky.terrainFeatures = terrainNames?.surface === terrainSurface ? terrainNames.features : [];
    layers.chart.terrain = horizon === 'terrain' ? terrain : null;
  };
  applyHorizon();
  // Mounts: alt-az (zenith up), equatorial (celestial pole up) and
  // galactic (galactic pole up, in the fixed J2000 frame). The
  // views keep their cameras in the mount's frame, and gestures, flights
  // and levelling work there; the drawing turns them to the horizon's.
  let mount = 'altaz';
  try { const saved = localStorage.getItem('imks-coelum-mount'); if (saved === 'equatorial' || saved === 'galactic') mount = saved; } catch { /* private mode */ }
  if (observerOrigin(place) !== 'topocentric' && mount === 'altaz') mount = 'equatorial';
  let mountPair = ['altaz', 'equatorial'];
  try { mountPair = JSON.parse(localStorage.getItem('imks-coelum-mount-pair')) || mountPair; } catch { /* private mode */ }
  const mountSwitch = new MountSwitcher(mount, mountPair);
  // From horizontal [east, north, up] to the mount's frame, F[3k + j]
  const mountMatrix = (system = mount) => {
    if (system === 'galactic') return horizonToGalactic(frame);
    if (system === 'altaz') return null;
    const lst = siderealTime(frame.t, place[1]) * R, lat = place[0] * R, sl = Math.sin(lst), cl = Math.cos(lst), sp = Math.sin(lat), cp = Math.cos(lat);
    return [-sl, -sp * cl, cp * cl, cl, -sp * sl, cp * sl, 0, cp, sp];
  };
  const toMount = (h, F = mountMatrix()) => (F ? [0, 1, 2].map((k) => F[3 * k] * h[0] + F[3 * k + 1] * h[1] + F[3 * k + 2] * h[2]) : h);
  const fromMount = (m, F = mountMatrix()) => (F ? [0, 1, 2].map((j) => F[j] * m[0] + F[3 + j] * m[1] + F[6 + j] * m[2]) : m);
  // a camera (rows: its axes) of the mount's frame in the horizon's, and back
  const horizonCamera = (r, F = mountMatrix()) => (F ? [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => r[3 * i] * F[j] + r[3 * i + 1] * F[3 + j] + r[3 * i + 2] * F[6 + j])) : r);
  const mountCamera = (r, F = mountMatrix()) => (F ? [0, 1, 2].flatMap((i) => [0, 1, 2].map((k) => r[3 * i] * F[3 * k] + r[3 * i + 1] * F[3 * k + 1] + r[3 * i + 2] * F[3 * k + 2])) : r);
  const lookOf = (d) => ({ az: (Math.atan2(d[0], d[1]) / R + 360) % 360, alt: Math.asin(Math.max(-1, Math.min(1, d[2]))) / R });
  // the chart's home: the zenith at the center
  const chartHome = () => (mount !== 'altaz' ? (({ az, alt }) => lookAt(az, alt))(lookOf(toMount([0, 0, 1]))) : [...SKY_IDENTITY]);
  if (mount !== 'altaz') views.chart.rotation = chartHome();
  const skyView = () => {
    if (!views.sky) { const v = defaultSkyView(frame, size, height); views.sky = { ...v, ...lookOf(toMount(horizontalVector(v.alt, v.az))) }; }
    return views.sky;
  };

  const setSpeed = (value) => {
    realTime = false; speed = value; last = performance.now(); animator = null;
    const output = $('[data-speed]');
    output.dataset.rate = String(speed);
    output.textContent = formatPlaybackSpeed(speed);
    output.title = `${Number(Math.abs(speed).toFixed(6))} simulated seconds per second, ${speed < 0 ? 'backward' : 'forward'}`;
    $('[data-action="reverse"]').setAttribute('aria-pressed', String(speed < 0));
    setPlay(playing);
  };
  // No selection: the hint, and no heading (it lives outside the body).
  const clearDetail = () => { detail.innerHTML = '<p>Tap an object or its label to see its characteristics.</p>'; detailHTML = ''; $('[data-object-heading]').replaceChildren(); };
  const updateUI = (force = false) => {
    const now = performance.now();
    syncOrientationUI();
    if (!force && now - lastUI < 200) return;
    lastUI = now;
    // Keep a guided summit selected while the phone points away from it.
    // Other surface selections retire when they leave the projected layer.
    const feature = [...(drawn?.lunarFeatures || []), ...(drawn?.marsFeatures || []), ...(drawn?.terrainFeatures || [])].find((f) => f.key === selected) || (selected === followTarget && findTerrainFeature(selected));
    if ((selected?.startsWith('lunar:') || selected?.startsWith('mars:') || selected?.startsWith('terrain:')) && !feature) { selected = null; unlitLunar = null; clearDetail(); }
    root.classList.toggle('coelum-has-selection', Boolean(selected));
    if (!panels.terrain.hidden) showComets();
    root.classList.toggle('coelum-show-detail', Boolean(selected) && detailShown);
    const sun = frame.bodies[0].alt, condition = sun >= 0 ? 'Daylight' : sun >= -6 ? 'Civil twilight' : sun >= -12 ? 'Nautical twilight' : sun >= -18 ? 'Astr. twilight' : 'Night';
    const timeText = skyStatusTime(t, timeZone());
    // Keep the clock's text node stable while an input blur redraws the sky;
    // replacing it during pointerdown can cancel the pending click in WebKit.
    if (statusTime.textContent !== timeText) statusTime.textContent = timeText;
    const displayedTime = `${timeUI.fallbackTimeMode ? formatSkyTime(t, timeZone()) : formatTime(t)}${skyDateIsJulian(t, timeZone()) ? ' (Julian calendar)' : ''}`;
    statusTime.parentElement.title = `Set the date and time · ${displayedTime}`;
    statusTime.parentElement.setAttribute('aria-label', `Date and time: ${displayedTime}`);
    const placeText = observerOrigin(place) === 'topocentric' ? placeLabel : translate(placeLabel);
    if (statusPlaceLabel.textContent !== placeText) statusPlaceLabel.textContent = placeText;
    statusPlace.title = `Choose the place · ${placeLabel}`;
    const conditionText = (observerOrigin(place) === 'topocentric' ? `${condition} · Sun ${sun.toFixed(1)}°` : observerOrigin(place) === 'geocentric' ? 'Geocentric' : 'Barycentric') + (deltaTShift() ? ` · ΔT ${sigma(deltaTShift())}` : '');
    if (statusCondition.textContent !== conditionText) statusCondition.textContent = conditionText;
    if (selected) {
      const o = findObject(frame, selected);
      precisePosition.update({body:o&&!feature?(o.planet?o.name:o.body):null,t,place,visible:detailShown&&!root.classList.contains('coelum-show-options')&&!root.classList.contains('coelum-moons-open')});
      const catalog = Boolean(o?.catalogVector && o.type !== 'constellation' && !feature);
      const originControls = $('[data-object-origin]');
      originControls.hidden = !catalog || !detailShown;
      const origin = catalogOrigin || (observerOrigin(place) === 'barycentric' ? 'heliocentric' : observerOrigin(place));
      for (const button of originControls.querySelectorAll('[data-catalog-origin]')) {
        button.hidden = button.dataset.catalogOrigin === 'topocentric' && observerOrigin(place) !== 'topocentric';
        button.setAttribute('aria-pressed', String(button.dataset.catalogOrigin === origin));
      }
      const coordinates = catalog ? catalogDetailCoordinates(o, frame, origin) : null;
      const displayObject=o&&{...(coordinates?.object || precisePosition.position(o,frame.matrix))};
      if(displayObject&&mode==='sky'&&atmosphereOn()&&Number.isFinite(displayObject.alt))displayObject.apparentAlt=displayObject.alt+refraction(displayObject.alt,place[2]||0,airUI.airPreferences);
      $('[data-object-measure]').hidden = Boolean(feature) || !measurable(selected);
      updateDetailNight(feature ? null : displayObject);
      updateDetailEvents(feature ? null : displayObject);
      const html = feature ? (feature.key.startsWith('terrain:') ? terrainFeatureDetails(feature) : feature.key.startsWith('mars:') ? marsFeatureDetails(feature) : lunarFeatureDetails(feature)) : displayObject && objectDetails(displayObject, coordinates?.frame || frame);
      // unchanged, the card stays (a tap on its button is not lost)
      if (html && html !== detailHTML) {
        detail.innerHTML = detailHTML = html;
        const heading=detail.querySelector(':scope > .coelum-object-head');
        $('[data-object-heading]').replaceChildren(...(heading?[heading]:[]));
      }
    }else { precisePosition.update(null); $('[data-object-origin]').hidden = true; $('[data-object-measure]').hidden = true; hideDetailNight(); hideDetailEvents(); }
  };
  const currentView = () => (mode === 'sky' ? skyView() : views.chart);
  // The view's state, also as attributes (for tests and snapshots).
  const mark = () => {
    const view = currentView();
    svg.dataset.rotation = (phoneUI.orient?.tracker.filtered ? phoneCamera() : view.rotation || []).join(','); svg.dataset.scale = String(view.scale);
    if (mode === 'sky') { svg.dataset.az = view.az.toFixed(10); svg.dataset.alt = view.alt.toFixed(10); }
    return view;
  };
  let pending = 0;
  const surfaceMapsWatched = new Map();
  // The lock: the object stays where it is on the screen as time runs (the
  // view turns with it); drags and flights move it, and it stays where they
  // leave it (its place in the camera's frame, or on the sky view's
  // projection: spot, null to take it again). Pinches move the zoom anchor
  // with the object; buttons and ordinary wheel zooms keep the object in place.
  let lock = null;
  const applyLock = () => {
    const o = lock && findObject(frame, lock.name);
    if (!o) return;
    const v = currentView(), m = toMount(mode === 'sky' && atmosphereOn() ? refractVector(pointVector(o), place[2] || 0, airUI.airPreferences) : pointVector(o));
    const renew = !lock.spot || lock.spot.mode !== mode;
    if (mode === 'sky') {
      if (renew) { const q = projectVector(m, lookAt(v.az, v.alt), true); lock.spot = { mode, x: q.x, y: q.y }; return; }
      const look = solveLook(m, lock.spot.x, lock.spot.y, v.az, v.alt);
      if (Number.isFinite(look.az) && Number.isFinite(look.alt)) Object.assign(v, look, { auto: false });
    } else {
      const now = [0, 1, 2].map((i) => dot3(v.rotation.slice(3 * i, 3 * i + 3), m));
      if (renew) { lock.spot = { mode, c: now }; return; }
      // A paused redraw already has the right camera. Levelling again
      // about the lock would change the roll chosen by the pinch anchor.
      if (now.every((value, i) => Math.abs(value - lock.spot.c[i]) < 1e-14)) return;
      const r = rotateSky(v.rotation, now, lock.spot.c), rotation = levelChart(r, zenithSide(v.rotation) || zenithSide(r), lock.spot.c);
      if (rotation.every(Number.isFinite)) v.rotation = rotation;
    }
  };
  const setLock = (name) => {
    lock = name ? { name, spot: null } : null;
    const b = $('[data-action="lock"]'), label = lock ? `Unlock ${name}` : 'Lock the selected object in place';
    b.innerHTML = lock ? ICONS.lock : ICONS.unlock; b.setAttribute('aria-pressed', String(Boolean(lock)));
    b.setAttribute('aria-label', label); b.title = label;
  };
  // The ruler: a round angle (arcseconds) 90 px long or less, at the center
  // of the view, or of the planet's close-up
  const RULER = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 18000, 36000, 72000, 108000, 162000, 324000];
  const moonSizing = $('.coelum-moon-sizing'), moonSizeSelect = $('[data-moon-size]');
  moonSizeSelect.value = moonSize;
  const ruler = $('.coelum-ruler');
  const showRuler = (perPixel) => {
    const a = [...RULER].reverse().find((x) => x / perPixel <= 90) ?? RULER[0], text = a < 60 ? `${a}″` : a < 3600 ? `${a / 60}′` : `${a / 3600}°`;
    ruler.firstChild.style.width = `${Math.round(a / perPixel)}px`;
    if (ruler.lastChild.textContent !== text) ruler.lastChild.textContent = text;
  };
  let legendKey = '';
  // Diagnostics: ?perf in the address (or localStorage imks-perf = 1) shows
  // GPU-synchronised frame timings, averaged each second. It slows drawing.
  let perf = null;
  // ?perf=lite shows only the frame rate and intervals, with no GPU waits.
  try { if (/[?&]perf\b/.test(location.search) || localStorage.getItem('imks-perf') === '1') perf = { box: document.createElement('div'), since: performance.now(), frames: [], lite: /[?&]perf=lite\b/.test(location.search), last: 0 }; } catch { /* storage unavailable */ }
  if (perf) {
    terrainStats.profile = !perf.lite;
    perf.box.className = 'coelum-perf'; perf.box.setAttribute('aria-hidden', 'true');
    root.append(perf.box);
  }
  // The terrain surface's own build record (surfaces built since stage timings were added).
  const terrainBuildLine = () => {
    const m = terrainSurface?.metrics, st = m?.stages;
    if (!st) return '';
    return `\nterrain ${m.tiles} tiles · ${(m.bytes / 1e6).toFixed(1)} MB (${((m.downloaded || 0) / 1e6).toFixed(1)} fetched)\ndownload ${(st.download / 1000).toFixed(1)} s · decode ${(st.decode / 1000).toFixed(1)} s · wait ${(st.waitSources / 1000).toFixed(1)} s\nbuild ${(m.buildMs / 1000).toFixed(1)} s: resample ${st.resample.toFixed(0)} · RTIN ${st.simplify.toFixed(0)} · skyline ${st.horizon.toFixed(0)} ms`;
  };
  const perfFrame = (total) => {
    const s = terrainStats.last, now0 = performance.now();
    // The app draws only while something changes: a pause (over 300 ms) is
    // idle time, not a slow frame, so it starts a fresh measurement.
    const idle = !perf.last || now0 - perf.last > 300;
    if (idle) { perf.since = now0; perf.frames = []; }
    const gap = idle ? 0 : now0 - perf.last;
    perf.last = now0;
    if (perf.lite) {
      perf.frames.push({ total, gap, shadow: s?.shadowTexels ? 1 : 0 });
      if (now0 - perf.since < 1000) return;
      const gaps = perf.frames.map(f => f.gap).filter(Boolean), n = perf.frames.length;
      perf.box.textContent = `${(n * 1000 / (now0 - perf.since)).toFixed(1)} fps (no GPU waits)\nframe interval ${(gaps.reduce((a, g) => a + g, 0) / Math.max(1, gaps.length)).toFixed(0)} ms · max ${Math.max(0, ...gaps).toFixed(0)} ms\nmain thread ${(perf.frames.reduce((a, f) => a + f.total, 0) / n).toFixed(0)} ms/frame · dpr ${window.devicePixelRatio}\nshadow updates ${perf.frames.filter(f => f.shadow).length}/${n} frames · ${s?.shadowBands ?? 0} bands/frame`;
      perf.since = now0; perf.frames = [];
      return;
    }
    perf.frames.push({ total, shadow: s?.shadowGpuMs || 0, shadowRuns: s?.shadowTexels ? 1 : 0, bands: s?.shadowBands || 0, scene: s?.sceneGpuMs || 0, triangles: s?.drawnTriangles || 0, px: s ? s.width * s.height : 0 });
    const now = performance.now();
    if (now - perf.since < 1000) return;
    const n = perf.frames.length, avg = (k) => perf.frames.reduce((a, f) => a + f[k], 0) / n, sum = (k) => perf.frames.reduce((a, f) => a + f[k], 0);
    const shadowRuns = sum('shadowRuns');
    perf.box.textContent = `${(n * 1000 / (now - perf.since)).toFixed(1)} fps · frame ${avg('total').toFixed(0)} ms\nterrain scene ${avg('scene').toFixed(0)} ms · ${(avg('triangles') / 1000).toFixed(0)}k tri · ${(avg('px') / 1e6).toFixed(2)} Mpx\nshadow work ${shadowRuns}× ${shadowRuns ? (sum('shadow') / shadowRuns).toFixed(0) : 0} ms · ${perf.frames.at(-1).bands} bands/frame\nother ${(avg('total') - avg('scene') - sum('shadow') / n).toFixed(0)} ms · dpr ${window.devicePixelRatio}${terrainBuildLine()}`;
    perf.since = now; perf.frames = [];
  };
  const draw = (recompute = false) => {
    const drawStart = performance.now();
    if (perf) terrainStats.last = null;
    cancelAnimationFrame(pending); pending = 0;
    if (recompute) { animator = null; frame = skyFrame(t, place); }
    svg.setAttribute('viewBox', `0 0 ${size} ${height}`);
    svg.dataset.time = String(t);
    svg.dataset.selected = (longSelection ? trajectoryReference : selected) || '';
    svg.dataset.tracked = trajectories.keys().next().value || '';
    svg.dataset.trackedObjects = JSON.stringify([...trajectories.keys()]);
    svg.dataset.starBoost = String(layers[mode].starBoost || 0);
    const key = `${layers.chart.starBoost || 0},${views.chart.scale},${layers.chart.magnitude}`;
    if (key !== legendKey) {
      legendKey = key;
      $('.coelum-legend-body').innerHTML = chartLegend({ ...layers.chart, scale: views.chart.scale });
    }
    if (playing) {
      if (!animator) animator = createSkyAnimator(t, place, layers[mode], speed);
      frame = animator(t);
    }
    // the planet's close-up covers the view: the sky is not drawn
    if (moonsUI.moons) { drawFraming(); drawMeasure(); precipitation.update(null); hideTerrainLens(); moonSizing.hidden = true; followMoons(); updateUI(!playing); return; }
    applyLock();
    // The air (set or forecast) and snow for this place and hour.
    layers.sky.atmosphereSettings = effectiveAir(); layers.sky.terrainSnow = skySnow(); layers.sky.terrainWind = skyWind(); layers.sky.terrainLakeIce = skyLakeIce(); layers.sky.terrainSea = skySea(); layers.sky.clouds = skyClouds();
    const localWeather = mode === 'sky' && airUI.airForecast && !clearSky() && atmosphereOn() && observerOrigin(place) === 'topocentric' && airUI.skyForecast?.time && !camera.active ? forecastAt(airUI.skyForecast, t * 1000) : null;
    layers.sky.terrainPrecipitation = precipitationState(localWeather); layers.sky.terrainWet = localWeather ? streetWetness(airUI.skyForecast, t * 1000) : 0; airControls();
    setWeatherRefraction(refractionWeather(), t * 1000);
    if (!playing) refreshPanels?.();
    const view = mark(), F = mountMatrix();
    // the camera in the horizon's frame, for drawing
    const shown = { ...view, selected: longSelection ? trajectoryReference : selected, tracked: new Set(trajectories.keys()), revealed, unlitLunar, labelHistory: labelHistory[mode], gridHistory: gridHistory[mode], rotation: phoneUI.orient?.tracker.filtered ? phoneCamera() : mode === 'sky' ? F && horizonCamera(lookAt(view.az, view.alt), F) : horizonCamera(view.rotation, F) };
    if (phoneUI.orient?.tracker.filtered) svg.dataset.rotation = shown.rotation.join(',');
    showRuler(3600 / (mode === 'sky' ? skyRadius(size, height, view.scale) * R / 2 : chartRadius(size, height, view.scale) / 90));
    // One canvas under the SVG. The chart moves on it (playback, drags,
    // flights) and settles as SVG over its sky and Milky Way.
    const onCanvas = playing || mode === 'sky' || interacting;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(size * dpr), h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (onCanvas) {
      drawn = mode === 'sky' ? skyScene(frame, size, height, { ...layers.sky, ground: observerOrigin(place) === 'topocentric' && layers.sky.ground, horizontal: observerOrigin(place) === 'topocentric' && layers.sky.horizontal, atmosphere: atmosphereOn(), moonSize, photo: photoOnSky }, { ...shown, moving: interacting, animating: playing }, ctx) : skyChart(frame, size, height, { ...layers.chart, ground: observerOrigin(place) === 'topocentric' && layers.chart.ground, horizontal: observerOrigin(place) === 'topocentric' && layers.chart.horizontal }, shown, ctx);
      canvas.dataset.frame = String(++frameNumber);
      if (svg.childElementCount) svg.innerHTML = '';
    } else {
      drawn = skyChart(frame, size, height, { ...layers.chart, ground: observerOrigin(place) === 'topocentric' && layers.chart.ground, horizontal: observerOrigin(place) === 'topocentric' && layers.chart.horizontal }, { ...shown, backdrop: ctx });
      svg.innerHTML = drawn.svg;
    }
    precipitation.update({ forecast: localWeather, W: size, H: height, radius: skyRadius(size, height, view.scale), rotation: shown.rotation || lookAt(view.az, view.alt), paused: !playing, labels: drawn.hitLabels, light: Math.max(.08, Math.min(1, (frame.bodies.find(o => o.body === 'sun')?.alt ?? 10) / 18 + .3)), lamps: drawn.lamps });
    if (camera.active && !camera.pending) camera.draw(size, height, skyRadius(size, height, view.scale));
    moonSizing.hidden = mode !== 'sky' || !drawn.moonSizing;
    if (mode === 'sky') for (const body of drawn.surfaceBodies) {
      const ready = planetMap(body)?.ready;
      if (surfaceMapsWatched.get(body) === ready) continue;
      surfaceMapsWatched.set(body, ready);
      ready?.then(() => { if (root.isConnected && mode === 'sky' && !playing) draw(); });
    }
    canvas.dataset.content = onCanvas ? 'scene' : 'backdrop';
    canvas.dataset.atmosphere = String(mode === 'sky' && atmosphereOn());
    canvas.dataset.terrainSurface = String(mode === 'sky' && !!drawn.terrainSurface);
    canvas.dataset.terrainNames = String(drawn.terrainFeatures?.length || 0);
    terrainLensUI.lensRotation = shown.rotation || lookAt(view.az, view.alt);
    updateTerrainLens();
    drawTrajectory(shown.rotation || lookAt(view.az, view.alt), view.scale);
    drawGuide(shown.rotation || lookAt(view.az, view.alt), view.scale);
    drawFraming(shown.rotation || lookAt(view.az, view.alt), view.scale);
    drawMeasure(shown.rotation || lookAt(view.az, view.alt), view.scale);
    updateUI(!playing && !interacting);
    if (perf && onCanvas) { if (!perf.lite) ctx.getImageData(0, 0, 1, 1); perfFrame(performance.now() - drawStart); }
    phoneUI.orient?.tracker.drawn(performance.now() - drawStart);
  };
  // Gestures redraw at most once per display frame (two fingers send twice
  // the events); the state is already up to date.
  const requestDraw = () => {
    mark();
    if (!pending) pending = requestAnimationFrame(() => { pending = 0; if (root.isConnected) draw(); });
  };
  // The names of lunar and Martian features (lunarfeatures.js,
  // marsfeatures.js: about 1 MB) load once the sky is up, not before it;
  // draw again with them.
  const featuresLater = () => Promise.all([loadLunarFeatures(), loadMarsFeatures()])
    .then(() => { if (root.isConnected) requestDraw(); }, (error) => console.warn('Surface features unavailable', error));
  if (typeof requestIdleCallback === 'function') requestIdleCallback(featuresLater, { timeout: 2000 }); else setTimeout(featuresLater, 1000);
  const tick = (now) => {
    animation = 0;
    if (!root.isConnected || !playing) return;
    if (!document.hidden) {
      const next = realTime ? Date.now() / 1000 : t + Math.min(0.1, Math.max(0, (now - last) / 1000)) * speed;
      t = limitTime(next);
      if (t !== next) { pause(); return; }
      draw();
    }
    last = now;
    animation = requestAnimationFrame(tick);
  };
  // the play button points the way time runs
  const setPlay = (on) => {
    const button = $('[data-action="play"]'), label = on ? realTime ? 'Pause real-time playback' : 'Pause' : speed < 0 ? 'Play backward' : 'Play';
    button.innerHTML = on ? realTime ? ICONS.clock : ICONS.pause : ICONS.play;
    button.classList.toggle('coelum-realtime', on && realTime);
    button.classList.toggle('coelum-backward', speed < 0);
    button.setAttribute('aria-label', label); button.title = `${label} · Hold to go to now${on ? ' and play in real time' : ''}`;
    button.setAttribute('aria-pressed', String(on));
  };
  const pause = () => {
    playing = false; realTime = false;
    cancelAnimationFrame(animation); animation = 0;
    setPlay(false);
    draw(true);
  };
  const interact = (settleAfter = 0) => {
    interacting = true; clearTimeout(settleTimer);
    if (settleAfter) settleTimer = setTimeout(settle, settleAfter);
  };
  // A flight cut short (reset, another view) leaves nothing moving.
  const stopFlight = () => { if (flight) { cancelAnimationFrame(flight); flight = 0; interacting = false; clearTimeout(settleTimer); } };
  const settle = () => { clearTimeout(settleTimer); if (!interacting) return; interacting = false; if (root.isConnected) draw(); };
  // The same largest magnification (pixels per degree at the center) in
  // both views.
  const chartMax = () => SKY_MAX * skyRadius(size, height, 1) * Math.PI / 4 / chartRadius(size, height, 1);
  const scaleLimits = () => (mode === 'sky' ? [0.6, SKY_MAX] : [1, chartMax()]);
  // the locked object's offset from the center, in pixels, kept from the
  // scale s0 to s1
  const zoomLock = (s0, s1) => {
    if (!lock?.spot) return;
    if (mode === 'sky') { const k = skyRadius(size, height, s0) / skyRadius(size, height, s1); lock.spot.x *= k; lock.spot.y *= k; return; }
    const k = chartRadius(size, height, s0) / chartRadius(size, height, s1), p = projectVector(lock.spot.c, SKY_IDENTITY);
    lock.spot.c = unprojectSky(p.x * k, p.y * k);
  };
  const zoom = (factor, later = false, pinch = false) => {
    const v = currentView(), [lo, hi] = scaleLimits(), s0 = v.scale;
    v.auto = false; v.scale = Math.min(hi, Math.max(lo, v.scale * factor));
    if (!pinch) zoomLock(s0, v.scale);
    if (later) requestDraw(); else draw();
  };
  const fit = () => {
    stopFlight();
    if (mode === 'sky') { views.sky = null; skyView(); }
    else Object.assign(views.chart, { scale: 1, rotation: chartHome() });
    if (lock) lock.spot = null;
    draw();
  };
  // Fly to an object: the chart turns along a great circle (levelling its
  // horizon), the sky view pans in azimuth and altitude; both zoom in a
  // little.
  const goTo = (o, { fit = false, field = null, exact = false, apparent = false, onArrival = null } = {}) => {
    stopCamera(); stopOrientation();
    cancelAnimationFrame(flight);
    const start = performance.now(), duration = 650, ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
    let step;
    const [lo, hi] = scaleLimits();
    const searchScale = () => {
      if (o.feature) {
        // Resolve the feature while keeping its surface layer active.
        const pixels = Math.min(130, Math.min(size, height) * 0.22);
        const mars = Boolean(o.marsState), state = o.marsState || o.lunarState;
        const radius = Math.max((mars ? MARS_MIN_RADIUS : LUNAR_MIN_RADIUS) * 1.3, pixels * (mars ? 3396.19 : 1737.4) / Math.max(0.01, mars ? o.feature.extent || 3396.19 : o.feature.diameter) / Math.sqrt(Math.max(0.06, state.v[2])));
        return Math.max(lo, Math.min(hi, radius / ((o.marsRadius || o.moonRadius) * skyRadius(size, height, 1) / 2 * R)));
      }
      const angularField = field ?? searchAngularField(o), span = Math.min(size, height);
      const scale = mode === 'sky' ? span / (2 * skyRadius(size, height, 1) * Math.tan(angularField * R / 4)) : span / (chartRadius(size, height, 1) * angularField / 90);
      const pointScale = mode === 'sky' ? skyPointScale(frame, o, { ...layers.sky, atmosphere: atmosphereOn() })
        : o.type === 'star' && !o.body && Number.isFinite(o.mag) ? 2 ** Math.max(0, (o.mag - (layers.chart.starBoost || 0) + 1 - 6) / 1.25) : 1;
      if (mode === 'chart' && o.type === 'star' && !o.body && Number.isFinite(o.mag)) {
        layers.chart.magnitude = Math.max(layers.chart.magnitude, Math.ceil(o.mag - (layers.chart.starBoost || 0)));
        syncLayers();
      }
      return Math.max(lo, Math.min(hi, exact ? scale : Math.max(scale, pointScale)));
    };
    if (mode === 'sky') {
      const v = skyView(), from = { ...v }; v.auto = false;
      const a = toMount(atmosphereOn() && !apparent ? refractVector(pointVector(o), place[2] || 0, airUI.airPreferences) : pointVector(o)), oAz = Math.atan2(a[0], a[1]) / R, oAlt = Math.asin(Math.max(-1, Math.min(1, a[2]))) / R;
      const daz = ((oAz - v.az + 540) % 360) - 180, alt = Math.max(-89.9, Math.min(89.9, oAlt)), scale = fit ? searchScale() : Math.min(SKY_MAX, Math.max(v.scale, o.planet ? 80 / (o.separation * skyRadius(size, height, 1) / 2 * R) : 2.5));
      step = (e) => Object.assign(v, { az: (from.az + daz * e + 360) % 360, alt: from.alt + (alt - from.alt) * e, scale: from.scale + (scale - from.scale) * e });
    } else {
      const v = views.chart, rotation = [...v.rotation], fromScale = v.scale, scale = fit ? searchScale() : Math.min(chartMax(), Math.max(v.scale, o.planet ? 80 / (o.separation * chartRadius(size, height, 1) / 90) : 2.5));
      const w = toMount(pointVector(o)), p = [0, 1, 2].map((i) => dot3(rotation.slice(i * 3, i * 3 + 3), w)), angle = Math.acos(Math.max(-1, Math.min(1, p[2])));
      const axis = unit3(p[0] || p[1] ? [p[0], p[1], 0] : [1, 0, 0]);
      const side = zenithSide(rotation) || zenithSide(rotateSky(rotation, p, [0, 0, 1])) || 1;
      step = (e) => {
        const a = angle * (1 - e), target = [axis[0] * Math.sin(a), axis[1] * Math.sin(a), Math.cos(a)];
        v.rotation = levelChart(e === 0 ? rotation : rotateSky(rotation, p, target), side);
        v.scale = fromScale + (scale - fromScale) * e;
      };
    }
    const frameStep = (now) => {
      const u = Math.min(1, (now - start) / duration);
      if (u < 1) interact();
      step(ease(u));
      if (lock) lock.spot = null;
      if (u < 1) draw(); else { onArrival?.(); interacting = true; settle(); }
      flight = u < 1 && root.isConnected ? requestAnimationFrame(frameStep) : 0;
    };
    flight = requestAnimationFrame(frameStep);
  };
  const select = (name, { allowUnlit, details = false, longPress = false } = {}) => {
    if (name !== followTarget) clearGuide();
    if (name !== selected || allowUnlit !== undefined) unlitLunar = allowUnlit ? name : null;
    if (longPress && name) {
      if (trajectories.has(name)) {
        trajectories.delete(name);
        name=trajectoryReference;
        if (!trajectories.size) { trajectoryReference=null; clearTrajectoryHistory(); }
      } else {
        if (!longSelection && selected && selected !== name) trajectoryReference=selected;
        trajectories.set(name,{samples:[],time:null});
        if (trajectoryReference === name) trajectoryReference=null;
      }
    } else if (!name) {
      trajectories.clear(); trajectoryReference=null; clearTrajectoryHistory();
    } else if (trajectories.size) trajectoryReference=name;
    else if (name!==selected) clearTrajectoryHistory();
    const relativeTargets = [...trajectories.keys()].filter(n=>n!==trajectoryReference);
    if (relativeTargets.length && trajectoryReference && (longPress || name !== selected)) say(`${relativeTargets.map(n => translate(n)).join(', ')} ${relativeTargets.length === 1 ? 'trajectory' : 'trajectories'} relative to ${trajectoryReference}.`);
    selected = name;
    longSelection = longPress && trajectories.size > 0;
    const chosen = name && findObject(frame, name);
    if (chosen && ['minor', 'comet', 'satellite'].includes(chosen.body)) revealed.add(chosen.name);
    detailShown = Boolean(name) && details;
    if (detailShown && !panels.layerbar.hidden) showPanel(null);
    if (!selected) clearDetail();
    // the moons' view, open, turns to the system of the object chosen
    const o = moonsUI.moons && findObject(frame, name), system = o && (hasMoons(o) ? o.body : o.planet && planetOf(o.name));
    if (system && system !== moonsUI.moons.planet) showMoons(system);
    lastUI = -Infinity;
  };

  // Panels: one at a time; they keep the full-screen controls awake.
  const panels = { layerbar: $('.coelum-layerbar'), terrain: $('.coelum-terrain-panel'), layers: $('.coelum-toolbar'), legend: $('.coelum-legend'), time: $('.coelum-timepanel'), place: $('.coelum-placepanel'), map: $('.coelum-map-panel') };
  let topicSection = null, topicTrigger = null;
  const restoreTopic = () => {
    if (!topicSection) { $('[data-topic-content]').replaceChildren(); return; }
    topicSection.append($('[data-topic-content]').firstElementChild);
    topicSection = null;
  };
  const openLayerTopic = (key, trigger) => {
    showPanel(null);
    topicSection = $(`[data-settings-section="${key}"]`);
    topicTrigger = trigger;
    $('[data-topic-content]').append(topicSection.querySelector('.coelum-settings-content'));
    panels.terrain.querySelector('h3').textContent = settingsTitles[key];
    showPanel('terrain');
  };
  // The alignments of a direction or of the skyline
  const { openAlignment, openLensAlignment } = createAlignment(ui);
  const layerButton = $('[data-action="layers"]');
  const layerStrip = $('.coelum-layer-toggles');
  const layerScrollLeft = $('[data-scroll-layers="-1"]'), layerScrollRight = $('[data-scroll-layers="1"]');
  const updateLayerScroll = () => {
    if (panels.layerbar.hidden) return;
    const remaining = Math.max(0, layerStrip.scrollWidth - layerStrip.clientWidth);
    const left = Math.max(0, Math.min(remaining, layerStrip.scrollLeft));
    const fadeDistance = layerStrip.querySelector('button').offsetWidth;
    for (const [arrow, distance] of [[layerScrollLeft, left], [layerScrollRight, remaining - left]]) {
      arrow.hidden = arrow.disabled = distance <= 1;
      arrow.style.opacity = String(Math.min(1, distance / fadeDistance));
    }
  };
  layerStrip.addEventListener('scroll', updateLayerScroll, { passive: true });
  // Overlay arrows remain clickable, while a drag beginning on one scrolls
  // the strip just like a drag beginning on an icon beneath it.
  let layerArrowDragged = false;
  for (const arrow of [layerScrollLeft, layerScrollRight]) {
    let drag = null;
    arrow.addEventListener('pointerdown', ev => {
      if (!ev.isPrimary || ev.button !== 0) return;
      layerArrowDragged = false;
      drag = { id: ev.pointerId, x: ev.clientX, left: layerStrip.scrollLeft };
      arrow.setPointerCapture(ev.pointerId);
      ev.preventDefault();
    });
    arrow.addEventListener('pointermove', ev => {
      if (drag?.id !== ev.pointerId) return;
      const distance = drag.x - ev.clientX;
      if (Math.abs(distance) > 4) layerArrowDragged = true;
      if (layerArrowDragged) layerStrip.scrollLeft = drag.left + distance;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) arrow.addEventListener(type, () => { drag = null; });
  }
  const positionLayerBar = () => {
    if (panels.layerbar.hidden) return;
    const viewport = $('.coelum-viewport').getBoundingClientRect(), anchor = layerButton.getBoundingClientRect();
    panels.layerbar.style.right = `${viewport.right - anchor.left + 8}px`;
    panels.layerbar.style.maxWidth = `${Math.max(0, anchor.left - viewport.left - 16)}px`;
    updateLayerScroll();
    panels.layerbar.style.top = `${anchor.top - viewport.top + (anchor.height - panels.layerbar.offsetHeight) / 2}px`;
  };
  let placeMap = null;
  for (const p of extra) panels[p.key] = $(`[data-panel="${p.key}"]`);
  panels.almanac.setAttribute('role', 'dialog');
  panels.almanac.setAttribute('aria-modal', 'true');
  const panelOpen = () => Object.values(panels).some((panel) => !panel.hidden);
  const showPanel = (name) => {
    const leavingTopic = !panels.terrain.hidden && name !== 'terrain';
    if (leavingTopic) restoreTopic();
    const leavingAlmanac = !panels.almanac.hidden;
    stopAlmanac?.(); stopAlmanac = null;
    if (placeMap) { placeMap.destroy(); placeMap = null; }
    for (const [key, panel] of Object.entries(panels)) {
      const on = key === name && panel.hidden;
      if (!panel.hidden && !on) extra.find(p => p.key === key)?.close?.();
      panel.hidden = !on;
      if (key === 'map' || key === 'terrain') { if (on) panel.showModal(); else panel.close(); }
      $(`[data-action="${key === 'layerbar' ? 'layers' : key === 'layers' ? 'configure-layers' : key}"]`)?.setAttribute('aria-expanded', String(on));
    }
    root.classList.toggle('coelum-show-options', panelOpen() && panels.legend.hidden);
    updateUI(true);
    positionLayerBar();
    if (panels.time.hidden) { closeDateWheels(false); closeTimezoneMap(false); }
    if (name === 'time' && !panels.time.hidden) showTime();
    if (name === 'place' && !panels.place.hidden) { placeInput.value = ''; showPlaces(''); showElevation(); }
    const more = extra.find((p) => p.key === name);
    if (more && !panels[name].hidden) more.render(panels[name].querySelector('.coelum-panel-body'), explorer);
    if (leavingAlmanac && panels.almanac.hidden) $('[data-action="almanac"]').focus({ preventScroll: true });
    if (leavingTopic) { (topicTrigger?.getClientRects().length ? topicTrigger : layerButton).focus({ preventScroll: true }); topicTrigger = null; }
    wake();
  };
  panels.map.addEventListener('cancel', (ev) => { ev.preventDefault(); showPanel(null); });
  const dismissiblePanel = () => [panels.layers, panels.events].find((panel) => panel && !panel.hidden);
  // Consume the whole outside gesture, including its synthesized click,
  // before it reaches sky picking or another control. Listen on document
  // so Layers and Events also dismiss outside an embedded explorer.
  const stopPageZoom = preventPageZoom(options.standalone ? document.body : root);
  const panelDismissal = new AbortController(), dismissalPointers = new Set();
  let dismissalClick = false, topicReleasePointer = null;
  document.addEventListener('pointerdown', (ev) => {
    if (!root.isConnected) return;
    dismissalClick = false; topicReleasePointer = null;
    const panel = dismissiblePanel();
    if (!panel || panel.contains(ev.target)) return;
    showPanel(null); gesturesUI.lastTap = null;
    dismissalPointers.add(ev.pointerId); dismissalClick = true;
    ev.preventDefault(); ev.stopImmediatePropagation();
  }, { capture: true, signal: panelDismissal.signal });
  for (const type of ['pointermove', 'pointerup', 'pointercancel']) document.addEventListener(type, (ev) => {
    if (!dismissalPointers.has(ev.pointerId)) return;
    if (type !== 'pointermove') dismissalPointers.delete(ev.pointerId);
    ev.preventDefault(); ev.stopImmediatePropagation();
  }, { capture: true, signal: panelDismissal.signal });
  document.addEventListener('click', (ev) => {
    if (!root.isConnected) return;
    // A topic dialog may cover the held finger. Consume the release click
    // even when it targets a setting underneath, rather than its original icon.
    if (topicReleasePointer !== null && ev.detail > 0) {
      topicReleasePointer = null; ev.preventDefault(); ev.stopImmediatePropagation(); return;
    }
    // The Layers hold opens this panel during the same gesture. Consume its
    // release click before the outside-click dismissal can close it again.
    const heldButton = ev.target.closest('[data-action], [data-toggle-layer]');
    const hold = controlHolds.get(heldButton);
    if (hold?.held) {
      hold.held = false; ev.preventDefault(); ev.stopImmediatePropagation(); return;
    }
    const panel = dismissiblePanel();
    if (dismissalClick || (panel && !panel.contains(ev.target))) {
      dismissalClick = false; showPanel(null);
      ev.preventDefault(); ev.stopImmediatePropagation();
    }
  }, { capture: true, signal: panelDismissal.signal });
  // The close-up of a planet with its moons
  const moonsUI = createMoons(ui);
  const { moonEventsList, positionMoonEvents, sizeMoons, closeMoons, showMoons, followMoons } = moonsUI;
  const peakDisplay = () => !appearance.peakNames ? 'off' : appearance.peakLabels ? 'labels' : 'positions';
  const chooseRedMode = on => {
    setRedMode(on);
    $('[data-action="red-mode"]').setAttribute('aria-pressed', String(on));
  };
  const syncLayers = () => {
    const surface = observerOrigin(place) === 'topocentric';
    for (const box of root.querySelectorAll('[data-layer]')) {
      box.disabled = !surface && ['ground','atmosphere','horizontal'].includes(box.dataset.layer);
      box.checked = !box.disabled && Boolean(layers[mode][box.dataset.layer]);
    }
    for (const box of root.querySelectorAll('[data-clouds-shown]')) { box.disabled = !surface || !layers.sky.atmosphere; box.checked = !box.disabled && airUI.cloudsShown; }
    for (const button of root.querySelectorAll('[data-toggle-layer]')) {
      const key = button.dataset.toggleLayer;
      button.disabled = !surface && ['ground', 'atmosphere', 'horizontal'].includes(key);
      if (key === 'atmosphere') {
        // Three states: atmosphere and clouds, clear sky, off.
        const state = button.disabled || !layers.sky.atmosphere ? 'off' : airUI.cloudsShown ? 'clouds' : 'air';
        const names = { clouds: 'Atmosphere and clouds', air: 'Clear sky', off: 'Off' }, next = { clouds: 'air', air: 'off', off: 'clouds' }[state];
        button.setAttribute('aria-pressed', String(state !== 'off'));
        if (button.dataset.atmosphereState !== state) { button.innerHTML = LAYER_ICONS[state === 'clouds' ? 'atmosphereClouds' : state === 'air' ? 'atmosphere' : 'atmosphereOff']; button.dataset.atmosphereState = state; }
        button.setAttribute('aria-label', `Atmosphere: ${names[state]}. Next: ${names[next].toLowerCase()}`); button.title = `Atmosphere: ${names[state]} · Hold to configure`;
        continue;
      }
      const on = !button.disabled && Boolean(key === 'peakNames' || key === 'townLights' ? appearance[key] : layers[mode][key]);
      button.setAttribute('aria-pressed', String(on));
      if (key === 'townLights') button.classList.toggle('coelum-peaks-muted', !surface || !layers.sky.ground || !layers.sky.atmosphere || horizon !== 'terrain');
      if (key === 'peakNames') {
        const state = peakDisplay(), next = state === 'labels' ? 'positions only' : state === 'positions' ? 'off' : 'positions and labels';
        const label = `Peaks: ${state === 'labels' ? 'Positions and labels' : state === 'positions' ? 'Positions only' : 'Off'}. Next: ${next}`;
        if (button.dataset.peakDisplay !== state) {
          button.innerHTML = LAYER_ICONS[state === 'labels' ? 'peakNames' : state === 'positions' ? 'peakPositions' : 'peaksOff'];
          button.dataset.peakDisplay = state;
        }
        button.classList.toggle('coelum-peaks-muted', !surface || !layers.sky.ground || horizon !== 'terrain');
        button.title = `${label} · Hold to configure`; button.setAttribute('aria-label', label);
        button.setAttribute('aria-busy', String(Boolean(terrainUI.terrainNamesJob)));
      }
      if (key === 'ground') {
        const shape = terrainUI.terrainJob ? 'terrain' : horizon;
        const state = on ? shape === 'terrain' ? 'Local terrain' : 'Flat' : 'Off';
        const label = `Ground: ${state}. Next: ${!on ? 'local terrain' : shape === 'terrain' ? 'flat' : 'off'}`;
        if (button.dataset.groundShape !== shape) {
          button.innerHTML = LAYER_ICONS[shape === 'terrain' ? 'terrain' : 'ground'];
          button.dataset.groundShape = shape;
        }
        button.title = `${label} · Hold to configure`; button.setAttribute('aria-label', label);
        button.setAttribute('aria-busy', String(Boolean(terrainUI.terrainJob)));
        button.dataset.terrainPhase = terrainUI.terrainJob ? terrainUI.terrainPhase : '';
      }
    }
    for (const box of root.querySelectorAll('[data-label-kind]')) box.checked = labelPreferences[box.dataset.labelKind] !== false;
    for (const radio of root.querySelectorAll('[data-layer-color]')) radio.checked = radio.value === layerColors[radio.dataset.layerColor];
    updateLayerScroll();
    $('[data-horizon]').disabled = !surface;
    $('[data-label-size]').value = String(layers[mode].labelSize);
    $('[data-limit]').value = String(layers.chart.magnitude);
    $('[data-horizon]').value = horizon;
    for (const o of $('[data-limit]').options) o.disabled = Number(o.value) > Math.max(6, Math.round(faintDepth()));
  };
  // The optional data: stars, deep sky, Moon, satellites, comets
  const { showFaint, showOpenNGC, changeOpenNGC, changeFaintCatalog, changeMoonDetail, showSatellites, stopSatellites, showComets, stopComets } = createDownloads(ui);
  // The local terrain: downloading, restoring and its names
  const terrainUI = createTerrain(ui);
  const { cancelTerrain, choosePeakDisplay, appearanceControls, showTerrain, loadCurrentTerrainNames, chooseHorizon, terrainForPlace } = terrainUI;
  // The time, its zone and calendar, and the dates
  const timeUI = createTimeControls(ui);
  const { timeZone, showTime, chooseTimeSettings, setTime, stepEventDay, closeTimezoneMap, closeDateWheels } = timeUI;
  // The place: search, elevation, map and present position
  const placeUI = createPlaceControls(ui);
  const { placeInput, placeStatus, showPlaces, setPlace, showElevation, showPlaceMap, useCurrentLocation } = placeUI;

  // Phone following belongs to the explorer, shared by both apps. Sensor
  // updates only change attitude; rendering stays on requestAnimationFrame.
  const toast = $('.coelum-toast');
  let toastTimer = 0;
  const say = (text, ms = 4000) => { toast.textContent = text; toast.hidden = false; clearTimeout(toastTimer); if (ms) toastTimer = setTimeout(() => { toast.hidden = true; }, ms); };
  try {
    const receipt = JSON.parse(sessionStorage.getItem(updateReceipt) || 'null');
    if (receipt) {
      sessionStorage.removeItem(updateReceipt);
      workerVersion(navigator.serviceWorker?.controller).then((version) => {
        if (version === receipt.latest) say(`Updated from ${receipt.current}. New version: ${version}.`, 10000);
      });
    }
  } catch { /* storage unavailable */ }
  // The phone's orientation and camera
  const phoneUI = createPhone(ui);
  const { fitCamera, camera, lensUI, stopCamera, toggleCamera, cameraPageHide, syncOrientationUI, phoneCamera, applyPhone, stopOrientation, startOrientation, alignPhone } = phoneUI;

  // Another mount keeps the direction at the center; the chart then levels
  // its new up (the zenith or the pole).
  const mountButton = $('[data-action="mount"]');
  const showMount = () => {
    const labels = { altaz: 'AZ', equatorial: 'EQ', galactic: 'GA' };
    const description = { altaz: 'Alt-az: the horizon level', equatorial: 'Equatorial: RA and Dec fixed, the celestial pole up', galactic: 'Galactic: longitude and latitude fixed, the galactic pole up' };
    mountButton.textContent = labels[mount];
    mountButton.setAttribute('aria-pressed', String(mount !== 'altaz'));
    mountButton.setAttribute('aria-label', `${labels[mount]} mount: ${description[mount]}`);
    if (observerOrigin(place) !== 'topocentric') { mountButton.title = `${description[mount]} · Tap to switch EQ / GA. AZ requires a location on Earth’s surface.`; return; }
    mountButton.title = `${description[mount]} · Tap to switch ${labels[mount]} / ${labels[mountSwitch.pair.find((m) => m !== mount)]}; tap again within 1 second for the third mount · Hold to switch with ground and atmosphere only in AZ`;
  };
  const nextMount = () => {
    if (observerOrigin(place) !== 'topocentric') { const m = mount === 'equatorial' ? 'galactic' : 'equatorial'; mountSwitch.reset(m); return m; }
    return mountSwitch.next(performance.now());
  };
  const setMount = (m) => {
    if (observerOrigin(place) !== 'topocentric' && m === 'altaz') m = 'equatorial';
    const F0 = mountMatrix(), chart = horizonCamera(views.chart.rotation, F0), sky = views.sky && fromMount(horizontalVector(views.sky.alt, views.sky.az), F0);
    mount = m;
    try { localStorage.setItem('imks-coelum-mount', m); localStorage.setItem('imks-coelum-mount-pair', JSON.stringify(mountSwitch.pair)); } catch { /* private mode */ }
    const F1 = mountMatrix(), r = mountCamera(chart, F1);
    views.chart.rotation = levelChart(r, zenithSide(r) || 1);
    if (sky) Object.assign(views.sky, lookOf(toMount(sky, F1)));
    if (lock) lock.spot = null;
    stopFlight(); showMount(); draw();
    say(m === 'galactic' ? 'Galactic mount: galactic coordinates stay fixed, the galactic pole up.' : m === 'equatorial' ? 'Equatorial mount: the stars stay fixed, the celestial pole up.' : 'Alt-az mount: the horizon stays level, the zenith up.');
  };
  showMount();
  const setMode = (m) => {
    if (m === mode) return;
    if (m !== 'sky') stopCamera();
    // Keep the two views roughly in step: the same direction at the center
    // and the same scale there (unless the one left is at its default).
    const chart = views.chart, chartMoved = chart.scale !== 1 || chart.rotation.some((x, i) => Math.abs(x - SKY_IDENTITY[i]) > 1e-9);
    if (m === 'sky' && chartMoved) {
      const d = unprojectSky(0, 0, chart.rotation), v = skyView(), alt = Math.asin(Math.max(-1, Math.min(1, d[2]))) / R;
      Object.assign(v, { az: alt > 89.5 ? v.az : (Math.atan2(d[0], d[1]) / R + 360) % 360, alt, scale: Math.max(0.6, Math.min(SKY_MAX, chartRadius(size, height, chart.scale) * 4 / Math.PI / skyRadius(size, height, 1))), auto: false });
    } else if (m === 'chart' && views.sky && !views.sky.auto) {
      const v = views.sky;
      views.chart = { rotation: lookAt(v.az, v.alt), scale: Math.max(1, Math.min(chartMax(), skyRadius(size, height, v.scale) * Math.PI / 4 / chartRadius(size, height, 1))) };
    }
    mode = m; root.dataset.mode = m; animator = null;
    try { localStorage.setItem('imks-coelum-mode', m); } catch { /* private mode */ }
    for (const b of root.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === m));
    if (m === 'sky' && !panels.legend.hidden) showPanel(null);
    stopFlight();
    syncLayers(); draw();
  };
  const immersive = () => root.classList.contains('coelum-immersive');
  const fullscreen = (on, focus = true) => {
    root.classList.toggle('coelum-immersive', on);
    const button = $('[data-action="fullscreen"]');
    if (button) {
      button.innerHTML = on ? ICONS.shrink : ICONS.expand;
      button.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen'); button.title = on ? 'Exit full screen' : 'Full screen';
      button.setAttribute('aria-pressed', String(on));
    }
    if (focus) svg.focus({ preventScroll: true });
    wake();
  };

  // Full-screen controls fade after a few quiet seconds, as in planetarium
  // programs; any movement, touch or key brings them back.
  let idleTimer = 0, hudHover = false;
  const wake = () => {
    root.classList.remove('coelum-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      const busy = hudHover || panelOpen() || document.activeElement === input || !results.hidden;
      if (immersive() && !busy && root.isConnected) root.classList.add('coelum-idle');
    }, 3500);
  };
  // Capture before wake() or the sky's pointer handler clears the idle flag.
  const wakePointers = new Set();
  root.addEventListener('pointerdown', (ev) => {
    if (ev.isPrimary) wakePointers.clear();
    if (root.classList.contains('coelum-idle') || wakePointers.size) {
      wakePointers.add(ev.pointerId); gesturesUI.lastTap = null;
      wake(); ev.preventDefault(); ev.stopPropagation();
    }
  }, { capture: true });
  for (const type of ['pointermove', 'pointerup', 'pointercancel']) root.addEventListener(type, (ev) => {
    if (!wakePointers.has(ev.pointerId)) return;
    if (type !== 'pointermove') wakePointers.delete(ev.pointerId);
    wake(); ev.preventDefault(); ev.stopPropagation();
  }, { capture: true });
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin']) root.addEventListener(ev, (event) => {
    // Touch devices can send a hover-like move immediately before down.
    if (event.type === 'pointermove' && event.pointerType === 'touch' && !event.buttons) return;
    wake();
  }, { passive: true });
  for (const hud of root.querySelectorAll('.coelum-hud')) {
    hud.addEventListener('pointerenter', (ev) => { if (ev.pointerType === 'mouse') hudHover = true; });
    hud.addEventListener('pointerleave', () => { hudHover = false; wake(); });
  }
  // The search box
  const searchUI = createSearch(ui);
  const { updateSearch, shownName } = searchUI;

  root.addEventListener('keydown', (ev) => {
    if (!panels.almanac.hidden && ev.key === 'Tab') {
      const controls = [...panels.almanac.querySelectorAll('button:not(:disabled), input, a[href]')].filter(control => control.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
    if (ev.key !== 'Escape') return;
    if (!panels.almanac.hidden) { ev.preventDefault(); ev.stopPropagation(); showPanel(null); return; }
    if (moonEventsList.isOpen) { ev.preventDefault(); ev.stopPropagation(); moonEventsList.close(); $('[data-action="moon-events"]').focus(); }
    else if (moonsUI.moons) { ev.preventDefault(); ev.stopPropagation(); closeMoons(); }
    else if (panelOpen()) { ev.preventDefault(); ev.stopPropagation(); const layersOpen = !panels.layerbar.hidden || !panels.layers.hidden; showPanel(null); if (layersOpen) layerButton.focus({ preventScroll: true }); }
    else if (measureUI.measure) { ev.preventDefault(); ev.stopPropagation(); setMeasure(null); }
    else if (immersive() && !options.standalone) { ev.preventDefault(); ev.stopPropagation(); fullscreen(false); }
  });
  root.addEventListener('change', (ev) => {
    if (ev.target.matches('[data-catalog-select]')) { if (ev.target.value) void changeFaintCatalog(ev.target.value); return; }
    if (ev.target.matches('input[data-download]')) { void changeFaintCatalog(ev.target.value); return; }
    if (ev.target.matches('[data-label-kind]')) { labelPreferences[ev.target.dataset.labelKind] = ev.target.checked; saveLayerPreferences(); }
    if (ev.target.matches('[data-layer-color]')) { layerColors[ev.target.dataset.layerColor] = ev.target.value; saveLayerPreferences(); }
    const L = layers[mode];
    if (ev.target.matches('[data-moon-size]')) {
      moonSize = ev.target.value === 'actual' ? 'actual' : 'magnitude';
      try { localStorage.setItem('imks-coelum-moon-size', moonSize); } catch { /* private mode */ }
    }
    if (ev.target.matches('[data-clouds-shown]')) showClouds(ev.target.checked);
    if (ev.target.matches('[data-orient-level]')) { phoneUI.phoneLevel = ev.target.checked; try { localStorage.setItem('imks-phone-level', String(phoneUI.phoneLevel)); } catch { /* private mode */ } if (phoneUI.orient) applyPhone(); }
    if (ev.target.dataset.layer) {
      L[ev.target.dataset.layer] = ev.target.checked;
      if (ev.target.dataset.layer === 'framing') {
        layers.chart.framing = layers.sky.framing = ev.target.checked;
        // a frame too small to see, or larger than the view: zoom to it
        const ratio = framingScale() / currentView().scale;
        if (ev.target.checked && !moonsUI.moons && (ratio > 4 || ratio < 0.6)) zoomToFrame();
      }
      if (ev.target.dataset.layer === 'ground') layers.chart.ground = layers.sky.ground = ev.target.checked;
      // An explicit layer change takes precedence over earlier reveals.
      const bodies = ev.target.dataset.layer === 'minor' ? ['minor', 'comet'] : ev.target.dataset.layer === 'comets' ? ['comet'] : ev.target.dataset.layer === 'satellites' ? ['satellite'] : [];
      for (const name of revealed) if (bodies.includes(findObject(frame, name)?.body)) revealed.delete(name);
    }
    if (ev.target.dataset.framing) chooseFraming(ev.target.tagName === 'SELECT' ? { [ev.target.dataset.framing]: ev.target.value } : {}); // (a refused number goes back)
    if (ev.target.matches('[data-limit]')) layers.chart.magnitude = Number(ev.target.value);
    if (ev.target.matches('[data-label-size]')) { layers.chart.labelSize = layers.sky.labelSize = Number(ev.target.value); saveLayerPreferences(); }
    if (ev.target.matches('[data-horizon]')) { chooseHorizon(ev.target.value); return; }
    if (ev.target.matches('[data-calendar], [data-delta-t]')) { chooseTimeSettings(ev.target.matches('[data-calendar]') ? { calendar: ev.target.value } : { shift: ev.target.value }); return; }
    if (ev.target.matches('[data-satellite-group]')) { chooseGroups([...root.querySelectorAll('[data-satellite-group]:checked')].map((b) => b.dataset.satelliteGroup)); return; }
    syncLayers(); draw();
  });
  const resetButton = $('[data-action="reset"]');
  let resetTimer = 0, resetPointer = null, resetStart = null, resetHeld = false, updating = false;
  const cancelResetHold = () => { clearTimeout(resetTimer); resetTimer = 0; resetPointer = null; };
  resetButton.addEventListener('pointerdown', (ev) => {
    if (!ev.isPrimary || ev.button !== 0) return;
    cancelResetHold(); resetHeld = false; resetPointer = ev.pointerId;
    resetStart = { x: ev.clientX, y: ev.clientY };
    resetTimer = setTimeout(async () => {
      resetHeld = true; cancelResetHold();
      if (updating || !root.isConnected) return;
      updating = true; say('Checking for app updates…', 0);
      try { await (options.updateApp || forceAppUpdate)(undefined, (message) => say(message, /Checking|Downloading/.test(message) ? 0 : 10000)); }
      catch (error) { say(error.message || 'Cannot update the app. Try again when online.'); }
      finally { updating = false; }
    }, 800);
  });
  resetButton.addEventListener('pointermove', (ev) => {
    if (ev.pointerId === resetPointer && Math.hypot(ev.clientX - resetStart.x, ev.clientY - resetStart.y) > 10) cancelResetHold();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) resetButton.addEventListener(type, cancelResetHold);
  resetButton.addEventListener('contextmenu', (ev) => { ev.preventDefault(); });
  // A hold performs one action; the release must not also trigger a tap.
  const controlHolds = new Map();
  for (const button of root.querySelectorAll('[data-toggle-layer], ' + ['play', 'back', 'forward', 'reverse', 'in', 'out', 'mount', 'layers', 'time', 'place', 'orient'].map(action => `[data-action="${action}"]`).join(', '))) {
    const action = button.dataset.action, topic = button.dataset.toggleLayer;
    if (topic && !CONFIGURABLE_LAYERS.includes(topic)) continue;
    const state = { timer: 0, pointer: null, held: false, tapped: false, start: null, animation: 0 };
    controlHolds.set(button, state);
    const cancel = () => { clearTimeout(state.timer); cancelAnimationFrame(state.animation); state.animation = 0; state.timer = 0; state.pointer = null; };
    state.cancel = cancel;
    const hint = action === 'in' ? 'brighten stars continuously' : action === 'out' ? 'dim stars continuously' : action === 'play' ? 'go to now' : action === 'reverse' ? 'undo the last time jump' : action === 'back' ? 'go one day earlier' : 'go one day later';
    if (!topic && !['mount', 'layers', 'time', 'place', 'orient'].includes(action)) button.title += ` · Hold to ${hint}`;
    button.addEventListener('pointerdown', (ev) => {
      if (!ev.isPrimary || ev.button !== 0 || button.disabled) return;
      cancel(); state.held = false; state.tapped = false; state.pointer = ev.pointerId;
      state.start = { x: ev.clientX, y: ev.clientY };
      state.timer = setTimeout(() => {
        state.held = true; cancel();
        if (!root.isConnected) return;
        if (action === 'orient') { state.pointer = ev.pointerId; return; }
        if (topic) { topicReleasePointer = ev.pointerId; openLayerTopic(topic, button); return; }
        if (action === 'layers') {
          showPanel('layers');
          panels.layers.querySelector('[data-action="close-panel"]').focus({ preventScroll: true });
          return;
        }
        if (action === 'mount') {
          const next = nextMount(), observer = next === 'altaz';
          layers.chart.ground = layers.sky.ground = layers.sky.atmosphere = observer;
          syncLayers(); animator = null; setMount(next);
          say(observer ? 'Observer mode: AZ with ground and atmosphere.' : `Astronomer mode: ${next === 'galactic' ? 'GA' : 'EQ'} without ground or atmosphere.`);
          return;
        }
        if (action === 'place') { void useCurrentLocation(true); return; }
        if (action === 'in' || action === 'out') {
          let previous = performance.now();
          const adjust = (now) => {
            if (!root.isConnected || document.hidden) { cancel(); return; }
            const boost = Math.max(-4, Math.min(4, (layers.sky.starBoost || 0) + (action === 'in' ? 1 : -1) * Math.min(0.1, (now - previous) / 1000)));
            layers.sky.starBoost = layers.chart.starBoost = boost;
            previous = now; draw();
            state.animation = requestAnimationFrame(adjust);
          };
          state.pointer = ev.pointerId;
          state.animation = requestAnimationFrame(adjust);
          return;
        }
        if (action === 'play' || action === 'time') {
          jumpTime(Date.now() / 1000);
          if (playing) { setSpeed(1); realTime = true; setPlay(true); }
          say(playing ? 'Real-time playback: following the current time at 1×.' : 'Moved to the current time; playback remains paused.');
        } else if (action === 'reverse') {
          if (timeHistory.length) jumpTime(timeHistory.pop(), false);
        } else jumpTime(t + (action === 'back' ? -86400 : 86400));
        draw(true);
        if (!panels.time.hidden) showTime();
      }, action === 'back' || action === 'forward' ? 450 : 800);
    });
    button.addEventListener('pointermove', (ev) => {
      if (ev.pointerId === state.pointer && Math.hypot(ev.clientX - state.start.x, ev.clientY - state.start.y) > 10) cancel();
    });
    if (action === 'orient') button.addEventListener('pointerup', ev => {
      if (ev.pointerId === state.pointer && state.held) { cancel(); void toggleCamera(); }
    });
    if (action === 'play') button.addEventListener('pointerup', (ev) => {
      if (ev.pointerId !== state.pointer || state.held) return;
      // Activate on release: a changing detail card can interfere with the
      // browser's synthesized click. Keep holds and keyboard clicks separate.
      cancel(); button.click(); state.tapped = true;
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) button.addEventListener(type, cancel);
    button.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      if (action === 'orient' && !state.held) { cancel(); state.held = true; void toggleCamera(); }
      if (topic && !button.disabled && !state.held) { cancel(); openLayerTopic(topic, button); }
    });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const hold of controlHolds.values()) hold.cancel(); });
  root.addEventListener('click', async (ev) => {
    const terrainGo = ev.target.closest('[data-terrain-go]');
    if (terrainGo) {
      const peak = findTerrainFeature(terrainGo.dataset.terrainGo);
      if (!peak) return;
      hideTerrainLens(); select(null);
      try { await setPlace({ lat: peak.lat, lon: peak.lon, h: Number.isFinite(peak.elevation) ? peak.elevation : peak.modelElevation, name: peak.name }); }
      catch (e) { say(e.message); }
      return;
    }
    if (ev.target.closest('.coelum-terrain-align')) {
      if (!terrainLensUI.lensHit || terrainAlign.hidden) return;
      openLensAlignment();
      return;
    }
    if (ev.target.closest('.coelum-terrain-move')) {
      if (!terrainLensUI.lensHit || terrainMove.hidden) return;
      const { lat, lon, elevation } = terrainLensUI.lensHit;
      hideTerrainLens();
      try { await setPlace({ lat, lon, h: elevation, name: `${lat.toFixed(5)}°, ${lon.toFixed(5)}°` }); }
      catch (e) { say(e.message); }
      return;
    }
    const coordinateCopy = ev.target.closest('[data-copy-coordinates]');
    if (coordinateCopy) {
      try {
        await navigator.clipboard.writeText(coordinateCopy.dataset.copyCoordinates);
        say('Coordinates copied');
      } catch {
        say('Could not copy coordinates');
      }
      return;
    }
    const scrollLayers = ev.target.closest('[data-scroll-layers]');
    if (scrollLayers && !scrollLayers.disabled) {
      if (layerArrowDragged && ev.detail > 0) { layerArrowDragged = false; return; }
      layerArrowDragged = false;
      const end = Math.max(0, layerStrip.scrollWidth - layerStrip.clientWidth);
      const step = Number(scrollLayers.dataset.scrollLayers) * Math.max(40, layerStrip.clientWidth * 0.8);
      const left = Math.max(0, Math.min(end, layerStrip.scrollLeft + step));
      layerStrip.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      return;
    }
    const toggle = ev.target.closest('[data-toggle-layer]');
    if (toggle && !toggle.disabled) {
      const key = toggle.dataset.toggleLayer;
      if (key === 'ground') {
        if (!layers[mode].ground) {
          layers.chart.ground = layers.sky.ground = true;
          void chooseHorizon('terrain');
          return; // chooseHorizon draws after the loading icon has been painted.
        } else if (terrainUI.terrainJob || horizon === 'terrain') void chooseHorizon('flat');
        else layers.chart.ground = layers.sky.ground = false;
      } else if (key === 'peakNames') {
        choosePeakDisplay(peakDisplay() === 'labels' ? 'positions' : peakDisplay() === 'positions' ? 'off' : 'labels');
        return;
      } else if (key === 'townLights') {
        const box = $('[data-terrain-setting="townLights"]');
        box.checked = !appearance.townLights;
        box.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      } else if (key === 'atmosphere') {
        // Atmosphere and clouds → clear sky → off → atmosphere and clouds.
        if (!layers.sky.atmosphere) { layers.sky.atmosphere = true; showClouds(true); }
        else if (airUI.cloudsShown) showClouds(false);
        else layers.sky.atmosphere = false;
      } else {
        const box = $(`[data-layer="${key}"]`);
        box.checked = !layers[mode][key];
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }
      syncLayers(); draw(); return;
    }
    const moonDetailButton = ev.target.closest('[data-moon-detail]');
    if (moonDetailButton) { await changeMoonDetail(moonDetailButton.dataset.moonDetail); return; }
    const equipmentButton = ev.target.closest('[data-equipment]');
    if (equipmentButton) { equipmentClick(equipmentButton); return; }
    if (ev.target.closest('[data-framing-zoom]')) {
      layers.chart.framing = layers.sky.framing = true;
      showPanel(null); syncLayers(); zoomToFrame(); return;
    }
    const deepAction = ev.target.closest('[data-openngc]');
    if (deepAction) { await changeOpenNGC(deepAction.dataset.openngc); return; }
    if (ev.target.closest('[data-download="refresh"]')) { await changeFaintCatalog('refresh'); return; }
    if (ev.target.closest('[data-download="remove"]')) { await changeFaintCatalog('remove'); return; }
    const timeEvent = ev.target.closest('[data-time-event]')?.dataset.timeEvent;
    if (timeEvent) { setTime(Number(timeEvent)); return; }
    const timeStep = ev.target.closest('[data-time-step]')?.dataset.timeStep;
    if (timeStep) { stepEventDay(Number(timeStep)); return; }
    const timeChoice = ev.target.closest('[data-set-time]')?.dataset.setTime;
    if (timeChoice === 'now') { timeUI.datedEvents = false; setTime(Date.now() / 1000); return; }
    const placeIndex = ev.target.closest('[data-place-index]')?.dataset.placeIndex;
    if (placeIndex !== undefined) { try { await setPlace(placeUI.placeMatches[Number(placeIndex)]); } catch (e) { placeStatus.textContent = e.message; } return; }
    const placeChoice = ev.target.closest('[data-place]')?.dataset.place;
    if (placeChoice === 'map') { showPlaceMap(); return; }
    if (placeChoice === 'geocentric' || placeChoice === 'barycentric') { setPlace({ lat: place[0], lon: place[1], h: 0, origin: placeChoice, name: placeChoice === 'geocentric' ? 'Earth center' : 'Sun' }); return; }
    if (placeChoice === 'original') { setPlace({ lat: model.place[0], lon: model.place[1], h: model.place[2] || 0, name: model.label, origin: model.place[3] }); return; }
    if (placeChoice === 'here') { await useCurrentLocation(); return; }
    if (ev.target.closest('[data-comets="update"]')) { loadComets({ force: true }); showComets(); return; }
    if (ev.target.closest('[data-satellites="update"]')) { loadSatellites({ force: true }); showSatellites(); return; }
    const terrainAction = ev.target.closest('[data-terrain]')?.dataset.terrain;
    if (terrainAction === 'refresh') { chooseHorizon('terrain', true); return; }
    if (terrainAction === 'cancel') { cancelTerrain(); syncLayers(); showTerrain(); return; }
    if (terrainAction === 'names') { void loadCurrentTerrainNames(true); return; }
    if (terrainAction === 'declinations') { openAlignment(null, 'Skyline declinations'); return; }
    if (terrainAction === 'forget') { cancelTerrain(); void forgetTerrain([...place]); forgetHorizon(place); terrainSurface = null; terrainNames = null; setTerrain(null); chooseHorizon('flat'); return; }
    const viewButton = ev.target.closest('[data-view]');
    if (viewButton) { setMode(viewButton.dataset.view); return; }
    const button = ev.target.closest('[data-action]'), action = button?.dataset.action;
    if (!action) return;
    const hold = controlHolds.get(button);
    // The pointer release already toggled playback. Keyboard and programmatic
    // clicks have detail zero and still use the normal activation path.
    if (hold?.tapped && ev.detail > 0) { hold.tapped = false; ev.preventDefault(); return; }
    if (hold?.held) { hold.held = false; ev.preventDefault(); return; }
    if (action === 'reset' && resetHeld) { resetHeld = false; ev.preventDefault(); return; }
    if (action === 'fullscreen') fullscreen(!immersive());
    else if (action === 'layers') {
      showPanel('layerbar');
      if (!panels.layerbar.hidden && ev.detail === 0) panels.layerbar.querySelector('button:not(:disabled)').focus({ preventScroll: true });
    }
    else if (action === 'measure') setMeasure(measureUI.measure ? null : { from: measurable(selected) ? { name: selected } : null, to: null });
    else if (action === 'measure-from') { if (measurable(selected)) setMeasure({ from: { name: selected }, to: null }); }
    else if (action === 'measure-end') setMeasure(null);
    else if (action === 'red-mode') {
      chooseRedMode(!redMode());
      say(redMode() ? 'Red night mode on. Lower the screen’s brightness too; the keyboard and system menus keep their own colours.' : 'Red night mode off.', redMode() ? 6000 : undefined);
    }
    else if (action === 'reset-configuration') {
      if (options.standalone) chooseRedMode(false);
      chooseFraming({}, FRAMING_DEFAULTS);
      for (const key of Object.keys(labelPreferences)) delete labelPreferences[key];
      for (const key of Object.keys(layerColors)) delete layerColors[key];
      Object.assign(layerColors, TERRAIN_NAME_COLORS);
      Object.assign(layers.chart, DEFAULT_LAYERS, { starBoost: 0 });
      Object.assign(layers.sky, SKY_LAYERS, { starBoost: 0 });
      appearance = terrainAppearance(TERRAIN_DEFAULTS); appearanceControls();
      airUI.airPreferences = atmosphereSettings(ATMOSPHERE_DEFAULTS); choosePollution(true); showClouds(true); saveAir();
      phoneUI.phoneLevel = false; $('[data-orient-level]').checked = false;
      try { localStorage.setItem('imks-phone-level', 'false'); } catch { /* private mode */ }
      if (phoneUI.orient) applyPhone();
      chooseGroups(SAT_GROUPS.filter(([, , chosen]) => chosen).map(([key]) => key));
      saveLayerPreferences(); await chooseHorizon('flat');
      chooseTimeSettings({ calendar: 'gregorian', shift: 0 });
      applyHorizon(); syncLayers(); showTerrain(); draw();
      say('Configuration reset. Downloaded data kept.');
    }
    else if (action === 'configure-layers') { showPanel('layers'); panels.layers.querySelector('[data-action="close-panel"]').focus({ preventScroll: true }); }
    else if (action === 'legend' || action === 'time' || action === 'place' || action in panels) showPanel(action);
    else if (action === 'moons') showMoons(button.dataset.planet);
    else if (action === 'moon-events' && moonsUI.moons) {
      if (moonEventsList.isOpen) moonEventsList.close();
      else { if (playing) pause(); moonEventsList.open(moonsUI.moons.planet, t); positionMoonEvents(); button.setAttribute('aria-expanded', 'true'); }
    }
    else if (action === 'close-moons') closeMoons();
    else if (action === 'close-mars-feature') moonsUI.moons?.surface?.clear();
    else if (action === 'lock') {
      if (lock) setLock(null);
      else if (selected && findObject(frame, selected)) { stopOrientation(); setLock(selected); say(`${selected} stays in place on the screen.`); }
      else say('Select an object to lock it in place.');
      draw();
    } else if (action === 'mount') setMount(nextMount());
    else if (action === 'orient-align') alignPhone();
    else if (action === 'camera-close') stopCamera();
    else if (action === 'camera-lens') lensUI.show();
    else if (action === 'orient') { if (camera.active || camera.pending) { stopCamera(); stopOrientation(); } else if (phoneUI.orient) stopOrientation(); else startOrientation(); }
    else if (action === 'close-panel') showPanel(null);
    else if (action === 'deselect') { select(null); draw(); }
    else if (action === 'in' || action === 'out') zoom(action === 'in' ? 1.5 : 1 / 1.5);
    else if (action === 'slower' || action === 'faster') setSpeed(stepPlaybackSpeed(speed, action === 'faster'));
    else if (action === 'reverse') setSpeed(-speed);
    else if (action === 'play') {
      if (playing) pause();
      else { playing = true; last = performance.now(); lastUI = -Infinity; setPlay(true); draw(); animation = requestAnimationFrame(tick); }
    } else {
      if (action === 'reset') {
        stopCamera(); stopOrientation(); setLock(null); closeMoons(); revealed.clear();
        if (place.some((x, i) => x !== (model.place[i] ?? 0))) await setPlace({ lat: model.place[0], lon: model.place[1], h: model.place[2] || 0, name: model.label, origin: model.place[3] });
        layers.sky.starBoost = layers.chart.starBoost = 0;
        jumpTime(model.t); setSpeed(60); pause(); fit();
      }
      else jumpTime(t + (action === 'back' ? -3600 : 3600));
      draw(true);
    }
  });
  // Dragging, pinching, tapping and the keys
  const gesturesUI = createGestures(ui);
  const { pointers, cancelSkyPress } = gesturesUI;
  syncLayers();
  showFaint(); showOpenNGC(); showTerrain(); showSatellites(); showComets();
  layers.sky.onTerrainRedraw = () => { if (root.isConnected) draw(); };
  terrainForPlace();
  loadSatellites(); loadComets();
  if (options.standalone) { root.classList.add('coelum-standalone'); fullscreen(true, false); }
  draw();
  loadOpenNGC().then(() => { if (root.isConnected) { showOpenNGC(); animator = null; draw(true); } });
  loadFaintStars().then(() => { if (root.isConnected) { showFaint(); if (faintCount() && !playing) draw(true); } });
  moonTexture.then(() => { if (root.isConnected && mode === 'sky' && !playing) draw(); });
  const resize = new ResizeObserver(() => {
    root.style.setProperty('--coelum-controls-height', `${Math.ceil($('.coelum-timebar').getBoundingClientRect().height) + 16}px`);
    const box = svg.getBoundingClientRect(), width = Math.round(box.width), high = Math.round(box.height);
    sizeMoons(); positionLayerBar();
    if (moonEventsList.isOpen) positionMoonEvents();
    placeMap?.resize();
    if (width > 0 && high > 0 && (width !== size || high !== height)) {
      // A fresh realistic view keeps its horizon low in the new shape.
      if (views.sky?.auto) views.sky = null;
      size = width; height = high; fitCamera(); draw();
    }
  });
  resize.observe(svg);
  resize.observe($('.coelum-timebar'));
  const stopLanguage = onLanguageChange(() => { if (searchUI.chosenResult && input.value) input.value = shownName(searchUI.chosenResult); animator = null; detailHTML = ''; updateUI(true); draw(); });
  const lifetime = new MutationObserver(() => {
    if (!root.isConnected) { precipitation.destroy(); stopCamera(); window.removeEventListener('pagehide', cameraPageHide); stopLanguage(); closeTimezoneMap(false); closeDateWheels(false); cancelSkyPress(); cancelTerrain(); terrainSurface = null; terrainNames = null; setTerrain(null); applyHorizon(); releaseTerrainRaster(ctx); precisePosition.destroy(); hideDetailEvents(); stopAlmanac?.(); placeMap?.destroy(); stopPageZoom(); panelDismissal.abort(); moonEventsList.close(); stopSatellites(); stopComets(); stopOrientation(); cancelAnimationFrame(animation); cancelAnimationFrame(flight); cancelAnimationFrame(pending); clearTimeout(idleTimer); cancelResetHold(); for (const hold of controlHolds.values()) hold.cancel(); resize.disconnect(); lifetime.disconnect(); }
  });
  lifetime.observe(root.closest('.sheet') || document.body, { childList: true, subtree: true });
  // A selected location is stored separately from the lookup cache. Repair it
  // too when it exactly matches an older geocoded entry; manual coordinates
  // and manually edited ground elevations remain as chosen by the user.
  const previousPlace = Object.entries(options.places?.() || {}).find(([, p]) =>
    p.lookupVersion !== PLACE_LOOKUP_VERSION && p.lat === place[0] && p.lon === place[1] && p.h === place[2] && observerOrigin(place) === 'topocentric');
  if (previousPlace) {
    const [lookupQuery, saved] = previousPlace;
    setPlace({ ...saved, lookupQuery, needsRefresh: true, repairOriginal: true }).catch(e => {
      if (!root.isConnected) return;
      placeStatus.textContent = e.message;
      say(`Saved location could not be updated: ${e.message}`, 10000);
    });
  }
  const explorer = {
    // Center an object on opening (an eclipse's Sun, an occultation's Moon).
    focus(name, { mode: targetMode, ...options } = {}) {
      const o = findObject(frame, name);
      if (o) {
        if (targetMode === 'sky' || targetMode === 'chart') setMode(targetMode);
        select(o.name); goTo(o, options);
      }
      return Boolean(o);
    },
    // Frame a conjunction around the spherical midpoint, with room for
    // both disks and their labels, independently of the previous zoom.
    focusPair(first, second) {
      const objects = [first, second].map((name) => findObject(frame, name));
      if (objects.some((o) => !o)) return false;
      const apparent = mode === 'sky' && atmosphereOn();
      const vectors = objects.map((o) => apparent ? refractVector(pointVector(o), place[2] || 0, airUI.airPreferences) : pointVector(o));
      const vector = unit3(vectors[0].map((x, i) => x + vectors[1][i]));
      const separation = Math.acos(Math.max(-1, Math.min(1, dot3(...vectors)))) / R;
      const field = Math.max(1, separation * 1.6 + Math.max(...objects.map((o) => diskRadius(o) || 0)) * 4);
      setLock(null);
      select(null);
      goTo({ vector }, { fit: true, field, apparent });
      return true;
    },
    // the time and the place shown, and to change them (the app's panels)
    get orientationDiagnostics() { return phoneUI.orient?.tracker.diagnostics(performance.now()) || null; },
    get time() { return t; },
    get place() { return [...place]; },
    get placeLabel() { return placeLabel; },
    get terrainHorizon() { return terrain; },
    // the air the sky is drawn with (set, or of the forecast for its hour)
    get air() { const { temperature, pressure } = layers.sky.atmosphereSettings; return { temperature, pressure }; },
    // the air set by the user: what the object cards and Tonight calculate with
    get airSettings() { return withGlow(airUI.airPreferences); },
    // once the place's light pollution is known, or cannot be
    get lightPollutionReady() { ensureGlow(); return airUI.glowReady; },
    // the place's forecast, if on and if it can reach these times
    nightForecast: async (from, to) => {
      const now = Date.now() / 1000;
      if (!airUI.airForecast || !(to > now - 86400) || from > now + 16 * 86400) return null;
      const f = await loadForecast(place, { elevation: Number.isFinite(place[2]) ? place[2] : null });
      return f?.time ? f : null;
    },
    // the saved pieces and the telescope in use; and other settings for the
    // framing, with an object to show in them
    get equipment() { return { pieces: framingUI.equipment, telescope: framingUI.framing.telescope, aperture: framingUI.framing.aperture }; },
    useEquipment(settings, name = null) {
      chooseFraming(settings);
      if (name) {
        layers.chart.framing = layers.sky.framing = true; saveLayerPreferences(); syncLayers();
        this.focus(name, { fit: true, field: Math.min(170, framingExtent(framingField(framingUI.framing)) * 1.5), exact: true });
      }
      draw();
    },
    loadAlmanacTerrain: () => chooseHorizon('terrain'),
    setTime,
    setPlace: (p) => setPlace(p),
    // Turn to a J2000 direction (a photo's centre, coelumphoto.js) with
    // about `field` degrees across the view.
    look(vector, field) {
      const M = horizonToJ2000(frame.t === t && frame.place === place ? frame : skyFrame(t, place));
      select(null);
      goTo({ vector: [0, 1, 2].map((k) => M[k] * vector[0] + M[3 + k] * vector[1] + M[6 + k] * vector[2]) }, { fit: true, field });
    },
    // Pin a solved photo on the sky view ({ overlay, opacity }; null takes
    // it away): the view turns to the sky mode.
    setPhoto(photo) { photoOnSky = photo; if (photo && mode !== 'sky') setMode('sky'); requestDraw(); },
    get mode() { return mode; },
    setSpeed: (v) => setSpeed(v),
    select: (name, options) => { select(name, options); draw(); },
    closePanel: () => showPanel(null),
    snapshot() {
      // Export the current frame as SVG even while the canvas is moving;
      // the realistic view is a picture of its canvas.
      if (mode === 'sky') {
        const picture = document.createElement('canvas'); picture.width = canvas.width; picture.height = canvas.height;
        const g = picture.getContext('2d'); g.drawImage(canvas, 0, 0);
        const weather = $('.coelum-precipitation'); if (!weather.hidden) g.drawImage(weather, 0, 0, picture.width, picture.height);
        svg.innerHTML = `<image href="${picture.toDataURL('image/png')}" width="${size}" height="${height}"/>`;
      }
      else svg.innerHTML = skyChart(frame, size, height, layers.chart, { ...views.chart, rotation: horizonCamera(views.chart.rotation), selected: longSelection ? trajectoryReference : selected, tracked: new Set(trajectories.keys()), revealed }).svg;
      updateUI(true);
      return svg;
    },
  };
  refreshPanels = () => { for (const p of extra) if (p.refresh && !panels[p.key].hidden) p.refresh(explorer); };
  return explorer;
}

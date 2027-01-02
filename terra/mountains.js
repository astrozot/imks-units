import { atLeast } from '../js/textsize.js';
import { createPrecipitation, precipitationState, shownThrough, streetWetness } from '../js/precipitation.js';
import { createTerrainRenderer } from '../js/terrainrender.js';
import { skyglowAt } from '../js/skyglow.js';
import { nightLights, nightBuildings, streetGrids, townHorizon, windowShare, hourNear } from '../js/nightlights.js';
import { TERRAIN_SURFACE_VERSION, EYE_HEIGHT, NEAR_FIELD, nearFieldFor, shiftedLift } from '../js/terrainmesh.js';
import { terrainFeatureGroup, terrainFeaturePosition } from '../js/terrainfeatures.js';
import { EARTH } from '../js/terrainmodel.js';
import { openTerrainCaches } from '../js/terrainheights.js';
import { prefetchTerrainNames } from '../js/terrainnames.js';
import { PhoneCamera, lensPanel, bindPhoneModel, zoomSelector } from '../js/phonecamera.js';
import { pickTerrainPoint, drawTerrainLens, terrainPointCoordinates } from '../js/terrainlens.js';
import { followPhone, screenAngle, unproject, projectView, rotateView, lookOf, IDENTITY } from './pano-phone.js';
import { landmark, fitTwoPoints, quaternionMatrix, turnedCamera, mul as mulMatrix, transpose as transposeMatrix } from '../js/twopoint.js';
import { containsPosition, TERRAIN_PACKAGE_VERSION } from './terrain-source.js';
import { WalkingView, walkingDistance } from './walking.js';
import { EyeGlide, offsetBetween } from './glide.js';
import { sunPosition } from './sun.js';
import { refractionCoefficient } from '../js/refraction.js';
import { loadForecast, atmosphereFromForecast, snowForecasts, snowLineFrom, loadCloudProfile, cloudLayersSmooth, cloudCoverPercent, cloudDrift, cloudCoverGrid, coverAt, loadSurfaceLayer, refractionSource, forecastAt, loadSeasonTemperatures, loadMarineForecast, marineAt } from '../js/weather.js';
import { lakeIceTable, seasonStart } from '../js/lakeice.js';
import { loadGeologyDrape } from './geology-drape.js';
import { rockAt, formatAge, geologyAvailable } from './geology.js';
import { cloudLight } from '../js/cloudlayer.js';
import { scatteringMedium, prepareScattering } from '../js/scattering.js';
import { createQuality } from '../js/drawquality.js';
import { drawSkyline, labelCandidates, placeLabels, drawTarget, drawGuide } from './pano-overlay.js';
import { guideMarker } from '../js/guidemarker.js';
import { photoMode } from './pano-photo.js';
import { t, getLocale } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const RAD = Math.PI / 180;
// ?perf: the sharp frame's size and time after the bearing.
const SHOW_PERF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('perf');
// ?compass: the compass's raw reading and what the tracker made of it (for
// checking the heading on a phone in the field).
const SHOW_COMPASS = typeof location !== 'undefined' && new URLSearchParams(location.search).has('compass');
const compassReadout = tracker => {
  const c = tracker?.compass, f = x => Number.isFinite(x) ? x.toFixed(1) : '–';
  if (!c) return ` · compass: ${tracker ? tracker.source || 'no data' : 'off'}`;
  return ` · mag ${f(c.heading)}±${f(c.accuracy)} (${c.axis}) α${f(c.alpha)} β${f(c.beta)} γ${f(c.gamma)} · decl ${f(tracker.declination)} · north ${f(c.candidate)}→${f(tracker.yaw)} · fix ${f(tracker.headingOffset())}${tracker.aligned ? ' aligned' : ''}`;
};
// The camera frame against the screen (?compass): its size, the screen's
// shape (P/L), the shape last asked for, and whether the camera had to be opened afresh.
const frameReadout = camera => {
  const v = camera?.video;
  if (!camera?.active || !v?.videoWidth) return '';
  return ` · video ${v.videoWidth}×${v.videoHeight} on ${matchMedia('(orientation: portrait)').matches ? 'P' : 'L'}, asked ${camera.asked ? 'P' : 'L'}${camera.reopened ? ' (reopened)' : ''}`;
};
export const cameraRotation = (azimuth, altitude) => {
  const a = azimuth * RAD, b = altitude * RAD;
  // Same zenith-up ENU camera as Coelum's lookAt(), without the sky catalogue.
  return [-Math.cos(a), Math.sin(a), 0, -Math.sin(b) * Math.sin(a), -Math.sin(b) * Math.cos(a), Math.cos(b), Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a), Math.sin(b)];
};
function workerJob(url, payload, signal, progress) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(url, { type: 'module' });
    const finish = (fn, value) => { signal.removeEventListener('abort', abort); worker.terminate(); fn(value); };
    const abort = () => finish(reject, signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = event => finish(reject, new Error(event.message || 'Panorama preparation failed'));
    worker.onmessage = ({ data }) => {
      if (data.type === 'error' || data.error) finish(reject, new Error(data.text || data.error));
      else if (data.groups) finish(resolve, { features: Object.values(data.groups).flatMap(group => group.features), profile: data.profile ?? null });
      else progress(data.text || data.progress || 'Preparing the panorama…', data.fraction);
    };
    worker.postMessage(payload);
  });
}
// The terrain build. Online, land cover may come after the surface: the
// worker then stays alive for it, and `cover` resolves with its grids (or
// null, also when cancelled).
function terrainJob(payload, signal, progress) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./mountain-worker.js', import.meta.url), { type: 'module' });
    let settleCover = null;
    const stop = () => { signal.removeEventListener('abort', abort); worker.terminate(); };
    const fail = error => { stop(); if (settleCover) settleCover(null); else reject(error); };
    const abort = () => fail(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = event => fail(new Error(event.message || 'Panorama preparation failed'));
    worker.onmessage = ({ data }) => {
      if (data.type === 'error') fail(new Error(data.text));
      else if (data.type === 'ready' && data.coverPending) {
        signal.removeEventListener('abort', abort);
        const cover = new Promise(r => { settleCover = r; });
        resolve({ surface: data.surface, cover, cancelCover: () => { worker.terminate(); settleCover(null); } });
      } else if (data.type === 'ready') { stop(); resolve({ surface: data.surface }); }
      else if (data.type === 'cover') { stop(); settleCover(data); }
      // Land-cover progress after the view is shown is not a build stage.
      else if (!settleCover) progress(data.text || 'Preparing the panorama…', data.fraction);
    };
    worker.postMessage(payload);
  });
}
export function validMountainView(data, { strict = true } = {}) {
  const s = data?.surface;
  const basic = s?.version === TERRAIN_SURFACE_VERSION && s.profile instanceof Float32Array && s.profile.length === 3600 && s.profile.every(Number.isFinite) && s.meshes?.length === 5 && s.metrics?.missingVertices === 0 && s.meshes.every(m => m.positions instanceof Float32Array && m.indices instanceof Uint32Array && m.grid?.heights instanceof Uint16Array) && Array.isArray(data.labels);
  if (!basic || !strict) return basic;
  return !s.metrics?.errors?.length && s.metrics?.water?.available && s.metrics?.landCover?.available && !s.metrics?.landCover?.failed && s.meshes.every(m => !m.grid.heights.some(v => v === 65535) && m.cover?.classes instanceof Uint8Array && m.water?.levels instanceof Float32Array);
}
// Moving-view mesh budget: Coelum's five rings with fewer vertices, so a
// phone rebuilds a view in seconds.
const BUDGET = { divisions: [256, 512, 512, 512, 256], gridSizes: [256, 1024, 1024, 1024, 1024] };
const GROUPS = ['peaks', 'settlements', 'water', 'cabins'];
// The coordinator's own helpers, also inside Terra's service-worker scope, or
// Safari cannot start them offline.
const HELPER_WORKERS = { ring: new URL('./mountain-ring-worker.js', import.meta.url).href, cover: new URL('./mountain-cover-worker.js', import.meta.url).href };
async function buildView(place, { offlineRegion, signal, progress, knownLakes = null }) {
  const strict = !!offlineRegion;
  // Online, the name catalogs download while the terrain builds; the names
  // themselves are added to the view afterwards (computeViewLabels).
  if (!strict) void prefetchTerrainNames(place, { groups: GROUPS, signal });
  await openTerrainCaches();
  const { surface, cover, cancelCover } = await terrainJob({ place, options: { strictOffline: strict, retainTiles: !strict, deferCover: !strict && !knownLakes, ...(knownLakes ? { knownLakes } : {}), sharedDem: new URL('tiles/auto/dem/', location.href).href, ...(strict ? { offlineRegion } : {}), helperWorkers: HELPER_WORKERS, ...BUDGET } }, signal, (text, fraction) => progress(text, fraction ?? 0));
  const data = { surface, labels: [], ...(cover ? { cover, cancelCover } : {}) };
  if (!validMountainView(data, { strict })) throw new Error(strict ? 'This offline landscape could not be completed. Download panorama terrain for the area again.' : 'The panorama could not be completed. Check the connection and try again.');
  return data;
}
// Names, summit snapping and sightlines for a view already on screen, seen
// from `lift` metres above the surface's eye: { features, profile } (profile:
// the skyline traced from the raised eye, null without lift). With `features`,
// those visible among them instead of the catalogue's.
export function computeViewLabels(surface, area, { signal, lift = 0, features = null }) {
  const offlineRegion = area.online ? null : area.terrain?.id;
  const nameSurface = { place: surface.place, eye: surface.eye, profile: surface.profile, metrics: { nearField: surface.metrics?.nearField }, meshes: surface.meshes.map(({ positions, indices, grid }) => ({ positions, indices, ...(features ? {} : { grid }) })) };
  return workerJob(new URL('./mountain-names-worker.js', import.meta.url), { surface: nameSurface, ...(features ? { features } : { groups: GROUPS }), ...(lift ? { lift } : {}), ...(offlineRegion ? { offlineRegion } : {}) }, signal, () => {});
}
// The eye's height above the ground (EYE_HEIGHT to MAX_EYE_HEIGHT m; the
// view's lift is the excess over EYE_HEIGHT): a slider of 0…1000 in
// square-root steps, finer near the ground, rounded to round heights.
export const MAX_EYE_HEIGHT = 1000, MAX_LIFT = MAX_EYE_HEIGHT - EYE_HEIGHT;
export const eyeHeightFromSlider = v => {
  const m = EYE_HEIGHT + MAX_LIFT * (Math.max(0, Math.min(1000, v)) / 1000) ** 2, step = m < 20 ? 1 : m < 100 ? 5 : m < 500 ? 10 : 50;
  return Math.max(EYE_HEIGHT, Math.round(m / step) * step);
};
export const sliderFromEyeHeight = m => Math.round(1000 * Math.sqrt(Math.max(0, Math.min(MAX_LIFT, m - EYE_HEIGHT)) / MAX_LIFT));
// A label's direction (unit vector toward its point, `distance` m away
// horizontally) seen from `dz` metres higher and `dx`, `dy` farther east and north.
export function raisedVector(v, distance, dz, [dx, dy] = [0, 0]) {
  const h = Math.hypot(v[0], v[1]);
  if (!(dz || dx || dy) || !(h > 0)) return v;
  const x = v[0] / h * distance - dx, y = v[1] / h * distance - dy, z = v[2] / h * distance - dz, length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}
// knownLakes (online): the lake colours of the view shown nearby. The view
// then comes complete, with its land cover, to replace that one at once.
export async function computeWalkingView(region, place, { signal, progress = () => {}, knownLakes = null }) {
  if (region.online) return buildView(place, { signal, progress, knownLakes });
  if (region.terrain?.version !== TERRAIN_PACKAGE_VERSION || !containsPosition(region.terrain.bounds, place)) throw new Error('This position is outside downloaded panorama terrain.');
  return buildView(place, { offlineRegion: region.terrain.id, signal, progress });
}

const KINDS = { MT: 'Mountain', PK: 'Peak', HLL: 'Hill', VLC: 'Volcano', PPL: 'Town or village', LK: 'Lake', STM: 'River', SEA: 'Sea', HUT: 'Mountain hut', SHEL: 'Shelter', LOC: 'Locality', FARM: 'Farm or alpine pasture', QTR: 'Quarter' };
const formatKm = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km`;
// In the interface's language ("SW": "SO" in Italian): drawn on the canvas too.
const compassName = az => t('N NE E SE S SW W NW').split(' ')[Math.round(((az % 360) + 360) % 360 / 45) % 8];
// Work in CSS pixels, as the overlay does, so density is independent of DPR.
export function compassScale(width, radius, rotation, measure, gnomonic = false) {
  const steps = [.1, .2, .5, 1, 2, 5, 10, 15, 30, 45, 90];
  const pixelsPerDegree = radius / 2 * RAD * Math.hypot(rotation[0], rotation[1]);
  const stepFor = pixels => steps.find(step => step * pixelsPerDegree >= pixels) ?? 90;
  const labelStep = stepFor(Math.max(52, measure('359°', false) + 20)), tickStep = stepFor(8);
  const candidates = new Map();
  const add = (step, labelled = false) => {
    for (let i = 0; i < Math.round(360 / step); i++) {
      const a = Math.round(i * step * 10) / 10;
      const prior = candidates.get(a);
      candidates.set(a, { a, cardinal: a % 45 === 0, labelled: labelled || prior?.labelled });
    }
  };
  add(tickStep); add(labelStep, true); add(45, true);
  const visible = [];
  for (const tick of candidates.values()) {
    const a = tick.a * RAD, east = Math.sin(a), north = Math.cos(a);
    const forward = east * rotation[6] + north * rotation[7];
    if (forward < .05) continue;
    const x = width / 2 - radius * (east * rotation[0] + north * rotation[1]) / (gnomonic ? 2 * forward : 1 + forward);
    if (x < 0 || x > width) continue;
    visible.push({ ...tick, x });
  }
  // Reserve cardinal labels first, including across north's 360°/0° seam.
  visible.sort((a, b) => Number(b.cardinal) - Number(a.cardinal) || Number(b.labelled) - Number(a.labelled) || a.x - b.x);
  const ticks = [], labels = [];
  for (const tick of visible) {
    if (!ticks.some(other => Math.abs(other.x - tick.x) < 7)) ticks.push(tick);
    if (!tick.labelled) continue;
    const text = tick.cardinal ? compassName(tick.a) : `${tick.a}°`;
    const half = measure(text, tick.cardinal) / 2, left = tick.x - half, right = tick.x + half;
    if (left < 4 || right > width - 4 || labels.some(other => left < other.right + 10 && right > other.left - 10)) continue;
    labels.push({ ...tick, text, left, right });
  }
  return { ticks, labels, tickStep, labelStep };
}
const pad = n => String(n).padStart(2, '0');

// unlabelledNames(place): places the labels leave out, for the search to test
// too ({ features, complete }). With it the search finds what is visible and
// nothing else; without (Aqua), every name around.
export function mountainViewer({ search = null, unlabelledNames = null, positionAt = () => null, resolveArea = () => null, onPosition = () => {}, onVisibility = () => {}, onShowOnMap = () => {}, labels: labelSettings = () => ({}), skyline = () => false, onSkyline = () => {}, weather: weatherOn = () => false, onWeather = () => {}, ground = () => 'cover', onGround = () => {}, towns = () => ({}), onTowns = () => {}, onNotice = () => {} } = {}) {
  const root = $('mountain-dialog'), canvas = $('mountain-canvas'), overlay = $('mountain-labels');
  const precipitation = createPrecipitation($('mountain-precipitation'), { visible: () => !root.hidden });
  if (SHOW_COMPASS) $('mountain-bearing').classList.add('readout');
  let renderer, current = null, frame = 0, az = 0, alt = 4, fov = 70, place = null, title = '';
  // With the camera overlay the view takes the camera's projection and
  // scale: cameraZoom magnifies its whole frame (1: fits the screen), and
  // shownFov is the width shown either way.
  let cameraZoom = 1, shownFov = fov;
  let selected = null, hits = [], labelsOn = true, lightMinutes = null, lightDay = 0, placements = new Map();
  // The eye raised `lift` metres above the view's own (2 m above the ground):
  // the terrain moves down in the renderer at once; names and the skyline
  // are traced again from the new height when the slider rests (until then
  // labels move with the view, and the skyline is hidden).
  let lift = 0, lifting = false, liftTimer = 0, viewArea = null;
  // Following the GPS, the eye glides (glide.js) within the terrain built
  // around the last view: eyeNow gives its offset from there (m), its lift
  // (the slider's and the ground's change), place and elevation.
  const glide = new EyeGlide();
  const OUTLINE_REACH = 2;
  let eyeMemo = null;
  function eyeNow() {
    if (!current) return null;
    const s = current.surface, at = glide.eye;
    if (eyeMemo?.surface === s && eyeMemo.at === at && eyeMemo.lift === lift) return eyeMemo.eye;
    const shift = at ? offsetBetween(s.place, at) : [0, 0], ground = at ? shiftedLift(s, ...shift) : 0, moved = Math.hypot(...shift) > .01 && Number.isFinite(ground);
    const total = lift + (moved ? ground : 0), grid = s.meshes[0].grid;
    // Ground nearer than the usual start is drawn too where none of it rises
    // to the eye: on a steep slope the hole would show below.
    const near = moved ? nearFieldFor(grid, ...shift, ground) : s.metrics.nearField;
    const eye = { shift: moved ? shift : [0, 0], away: moved ? Math.hypot(...shift) : 0, lift: total, place: moved ? at : s.place, elevation: s.eye + total, near: near === NEAR_FIELD ? 0 : near };
    eyeMemo = { surface: s, at, lift, eye };
    return eye;
  }
  // A label's direction from the eye, wherever the labels were computed
  // (`from`: a place searched has its own eye).
  function labelVector(f) {
    const eye = eyeNow(), from = f.from || current.labelEye;
    return from ? raisedVector(f.vector, f.distance, eye.elevation - from.elevation, offsetBetween(from.place, eye.place)) : raisedVector(f.vector, f.distance, lift - (current.labelLift ?? 0));
  }
  // The place searched, highlighted until another one is tapped or its card is
  // closed; while the view follows the phone an arrow leads to it.
  let target = null;
  const setTarget = feature => { target = feature; if (target) canvas.dataset.target = target.key; else { delete canvas.dataset.target; delete canvas.dataset.guide; } };
  const targetFeature = () => target && (current?.labels.find(f => f.key === target.key) || target);
  const pointers = new Map(); let pinch = null, tap = null;
  // Phone following (Coelum's tracker) and the camera overlay under the view.
  let phone = null, phoneRequest = 0;
  const following = () => !!phone?.tracker.filtered;
  const camera = new PhoneCamera(root.querySelector('.mountain-scene'), () => syncCamera());
  const cameraOn = () => camera.active && !camera.pending;
  // The lens panel (back cameras, phone model, field of view, alignment on
  // two peaks, calibration by panning), opened from a button beside the
  // camera's while the overlay is on.
  // The phone model (Options): the camera's lenses from its specifications.
  if ($('phone-model')) bindPhoneModel($('phone-model'), { onChange: () => { camera.redraw(); camera.notify(); requestDraw(); } });
  const lensUI = lensPanel(camera, {
    twoPeaks: true, settings: 'Options',
    rotationAt: time => following() ? phone.tracker.rotationAt(time, screenAngle()) : null,
    hold: () => phone?.tracker.holdHistory() ?? (() => {}),
    say: message => status({ kind: 'note', message }),
    onToggle: open => lensButton.setAttribute('aria-pressed', String(open)),
  });
  root.append(lensUI.element);
  // The lenses as zoom buttons over the camera view (.5, 1×, 3): pinching
  // past a lens's range takes the next one when the fingers lift.
  const zoomUI = zoomSelector(camera, { getZoom: () => cameraZoom, setZoom: z => { cameraZoom = z; requestDraw(); } });
  root.append(zoomUI.element);
  let wheelSettle = 0;
  const lensButton = document.createElement('button');
  Object.assign(lensButton, { id: 'pano-lens-button', type: 'button', className: 'icon glass', hidden: true, title: 'Lens: camera, field of view, calibration' });
  lensButton.setAttribute('aria-label', 'Camera lens and field of view');
  lensButton.setAttribute('aria-pressed', 'false');
  lensButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 3v4.5M19.8 16.5l-3.9-2.2M4.2 16.5l3.9-2.2"/></svg>';
  lensButton.onclick = () => lensUI.show();
  $('pano-camera').after(lensButton);
  // A photo taken earlier, with the outline lined up on it (pano-photo.js).
  // Its gestures, drawing and panels replace the view's while it is open.
  // photoOnly: opened for a photo from the map; closing: close() under way.
  // resume: what a photo of the camera's frame interrupted ({ gps }).
  let photoOnly = false, closing = false, resume = null;
  const photo = photoMode({
    root, canvas, overlay, search, positionAt,
    view: () => current, pending: () => namesPending(),
    at: () => place ? { place, name: title || 'This panorama' } : null,
    openAt: (at, options) => api.open(at, options),
    labelSettings: () => labelSettings(),
    status: s => status(s),
    requestDraw: () => requestDraw(),
    notify: message => { if (isOpen()) status({ kind: 'note', message }); else onNotice(message); },
    onActive: on => {
      if (on) {
        // The view must stay the photo's: no new ones as the GPS moves on.
        if (walking.following && current && viewArea) walking.open(viewArea, current.surface.place, true);
        stopCamera(); if (phone) endCompass(); precipitation.update(null); select(null); showPanel(null); lens.hidden = true;
      }
      // Opened for a photo alone (from the map): closing it closes all,
      // the panorama built for it too.
      else if (isOpen() && !closing && (photoOnly || !place)) { photoOnly = false; close(); }
      else {
        // Back to the camera (in the tap that closed the photo), for the next one.
        const again = isOpen() && !closing ? resume : null; resume = null;
        if (again) { $('pano-camera').click(); if (again.gps) walking.follow(); }
        requestDraw();
      }
    },
  });
  root.photoState = () => photo.state(); // for tests
  // A long press on the terrain: the ray (horizon frame) and its ground point.
  // While held, a magnifier follows the finger; on release, a details card.
  let probe = null, pressTimer = 0, view = null;
  const lens = $('pano-lens');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isOpen = () => !root.hidden;
  // The title: a place's or a photo's own (never translated) or the
  // generic 'Panorama' / 'Photo' (translated with the page).
  const setTitle = (text, own = false) => {
    const element = $('mountain-title');
    if (own) element.setAttribute('translate', 'no'); else element.removeAttribute('translate');
    element.textContent = text;
  };
  // The sky (ephemerides, stars, scattering) loads with the first panorama.
  let sky = null, skyLoading = null;
  const loadSky = () => { skyLoading ||= import('./sky.js').then(m => { sky = m.createSky(); requestDraw(); if (!$('time-panel').hidden) timeLabel(); }).catch(error => { skyLoading = null; console.warn('Sky unavailable', error); }); };

  // --- Time: the real sky now, or at a chosen time and day.
  const lightDate = () => {
    const now = new Date();
    // Another day (lightDay days ahead, for the forecast's weather), at the
    // slider's time, or now.
    const d = new Date(now); d.setDate(d.getDate() + lightDay);
    if (lightMinutes !== null) d.setHours(0, Math.floor(lightMinutes), lightMinutes % 1 * 60, 0);
    return d;
  };
  // --- Air: haze, humidity, temperature and pressure from the forecast
  // for the light's time (weather.js), else the standard clear sky. The
  // nearest forecast hour is used, rounded, so that moving the time
  // rebuilds the scattering tables (~60 ms on a desktop) at most once an hour.
  // Snow: the snow line fitted to the snow depths of places around (a
  // light grid, or a saved area's offline), at the same hour; shown also
  // with a clear sky (weather off): the ground is far surer than clouds.
  // The sea's swell and wind waves (marine forecast), for resolved waves.
  let marine = null, marineKey = '';
  const seaAt = date => weatherOn() ? marineAt(marine, date) : null;
  let forecast = null, forecastKey = '', snowSamples = null, snowKey = '', profile = null, profileKey = '', cloudMemo = null, coverGrid = null;
  // The light pollution of the place (js/skyglow.js), 0 until known: it only
  // brightens the night sky, so a view never waits for it.
  let lightPollution = 0, glowKey = '';
  const loadGlow = (at, near) => {
    const key = `${at[0].toFixed(2)},${at[1].toFixed(2)}`;
    if (key === glowKey) return;
    glowKey = key; if (!near) lightPollution = 0;
    skyglowAt(at).then(g => { if (glowKey === key) { lightPollution = g?.level ?? 0; requestDraw(); } })
      .catch(error => { if (glowKey === key) { glowKey = ''; console.info('No light pollution for the panorama:', error.message); } });
  };
  // Refraction (js/refraction.js): the temperature profile from the sea or
  // ground surface a horizon distance away up through the pressure levels.
  let surfaceLayer = null, surfaceKey = '', refractionMemo = null;
  const refractionWeather = () => {
    if (!weatherOn() || !surfaceLayer) return null;
    if (refractionMemo?.surface !== surfaceLayer || refractionMemo.profile !== profile) refractionMemo = { surface: surfaceLayer, profile, source: refractionSource(surfaceLayer, profile) };
    return refractionMemo.source;
  };
  // near: a step from the previous view, whose forecast stays until the new one comes.
  const loadWeather = (at, eye, near = false) => {
    loadGlow(at, near);
    const key = `${at[0].toFixed(2)},${at[1].toFixed(2)},${Math.round(eye / 10)}`;
    if (key === forecastKey) return;
    forecastKey = key; if (!near) forecast = null;
    loadForecast(at, { elevation: eye }).then(f => { if (forecastKey !== key) return; forecast = f; if (!$('time-panel').hidden) timeLabel(); requestDraw(); })
      .catch(error => { if (forecastKey === key) console.info('No forecast for the panorama:', error.message); });
    const cell = `${at[0].toFixed(2)},${at[1].toFixed(2)}`;
    if (cell !== profileKey) {
      profileKey = cell; if (!near) profile = null;
      loadCloudProfile(at).then(p => { if (profileKey === cell) { profile = p; cloudMemo = null; requestDraw(); } })
        .catch(error => { if (profileKey === cell) console.info('No cloud forecast for the panorama:', error.message); });
    }
    const surfaceCell = `${cell},${Math.round(eye / 50)}`;
    if (surfaceCell !== surfaceKey) {
      surfaceKey = surfaceCell; if (!near) surfaceLayer = null;
      loadSurfaceLayer(at, eye).then(s => { if (surfaceKey === surfaceCell) { surfaceLayer = s; requestDraw(); } })
        .catch(error => { if (surfaceKey === surfaceCell) console.info('No surface forecast for refraction:', error.message); });
    }
    const area = `${at[0].toFixed(1)},${at[1].toFixed(1)}`;
    if (area !== marineKey) {
      marineKey = area; if (!near) marine = null;
      loadMarineForecast(at).then(m => { if (marineKey === area && m) { marine = m; requestDraw(); } }).catch(() => {});
    }
    if (area === snowKey) return;
    snowKey = area; if (!near) { snowSamples = null; coverGrid = null; }
    cloudCoverGrid(at).then(g => { if (snowKey === area && g) { coverGrid = g; cloudMemo = null; requestDraw(); } });
    snowForecasts(at).then(list => { if (snowKey !== area) return; snowSamples = list; requestDraw(); })
      .catch(error => { if (snowKey === area) console.info('No snow forecast for the panorama:', error.message); });
  };
  // Clouds: the layers of the nearest forecast hour (the profile, else the
  // point forecast's low/middle/high cover), carried by the wind minute by
  // minute; with their effect on the light. Abbreviations as in WMO names.
  const CLOUD_ABBR = { cumulus: 'Cu', cumulonimbus: 'Cb', stratocumulus: 'Sc', stratus: 'St', nimbostratus: 'Ns', altocumulus: 'Ac', altostratus: 'As', cirrus: 'Ci', cirrostratus: 'Cs' };
  const cloudsAt = date => {
    if (!weatherOn() || !current || (!profile && !forecast)) return null;
    const minute = Math.round(+date / 60000);
    if (cloudMemo?.minute !== minute || cloudMemo.profile !== profile || cloudMemo.forecast !== forecast || cloudMemo.grid !== coverGrid) {
      const layers = cloudLayersSmooth(profile, forecast, date, current.surface.eye - 2);
      cloudMemo = { minute, profile, forecast, grid: coverGrid, clouds: layers?.length ? { layers, origin: current.surface.place, drift: profile ? cloudDrift(profile, date) : null, cover: coverGrid ? coverAt(coverGrid, date, current.surface.place) : null } : null };
    }
    return cloudMemo.clouds;
  };
  // Lake ice (lakeice.js): the season's temperatures at the panorama (loaded
  // when its season is first drawn), the table once per day. Like snow, it
  // shows with the clear sky too.
  let iceKey = '', iceHistory = null, iceMemo = null;
  const lakeIceAt = date => {
    if (!current) return null;
    const s = current.surface, k = `${s.place[0].toFixed(2)},${s.place[1].toFixed(2)},${Math.round(s.pointGround / 10)},${seasonStart(date)}`;
    if (k !== iceKey) {
      iceKey = k; iceHistory = null; iceMemo = null;
      loadSeasonTemperatures(s.place, { elevation: s.pointGround, date }).then(h => { if (iceKey === k && h) { iceHistory = h; requestDraw(); } })
        .catch(error => { if (iceKey === k) console.info('No temperature history for lake ice:', error.message); });
      return null;
    }
    if (!iceHistory) return null;
    const day = Math.floor(+date / 864e5);
    if (iceMemo?.day !== day || iceMemo.history !== iceHistory) iceMemo = { day, history: iceHistory, table: lakeIceTable(iceHistory, day * 864e5) };
    return iceMemo.table;
  };
  // Fitted once per forecast hour (draw runs every frame while dragging).
  let snowMemo = null;
  const snowAt = date => {
    if (!snowSamples) return null;
    const hour = Math.round(+date / 3600e3);
    if (snowMemo?.hour !== hour || snowMemo.samples !== snowSamples) snowMemo = { hour, samples: snowSamples, snow: snowLineFrom(snowSamples, hour * 3600e3) };
    return snowMemo.snow;
  };
  const airAt = date => {
    const a = weatherOn() && forecast && atmosphereFromForecast(forecast, Math.round(+date / 3600e3) * 3600e3);
    if (!a) return null;
    return { temperature: Math.round(a.temperature), humidity: Math.round(a.humidity / 5) * 5, pressure: a.pressure == null ? null : Math.round(a.pressure), ...(a.aerosol == null ? {} : { aerosol: Math.round(a.aerosol * 20) / 20 }), ...(a.dust ? { dust: Math.round(a.dust * 20) / 20 } : {}) };
  };
  // The forecast's 10 m wind at the eye (m/s, the direction it blows from,
  // gusts): how rough the water is, where it is sheltered and how patchy.
  const windAt = date => {
    const f = weatherOn() && forecast?.time ? forecastAt(forecast, date) : null;
    return f && Number.isFinite(f.wind) ? { speed: Math.round(f.wind / 3.6 * 4) / 4, direction: Number.isFinite(f.windDirection) ? Math.round(f.windDirection / 5) * 5 : null, gusts: Number.isFinite(f.gusts) ? Math.round(f.gusts / 3.6 * 2) / 2 : null } : null;
  };
  // While time plays the last air stays until the next hour's is ready, a few
  // ms of every frame: all at once it would hold the picture up.
  let playing = 0, lastAir = null, playedFrom = null;
  const airFor = (date, eye) => {
    const next = airAt(date);
    if (!playing || !next || !lastAir || prepareScattering(scatteringMedium(next, eye), 5).multiple) lastAir = next;
    return lastAir;
  };
  const sunNow = () => {
    const where = current?.surface.place || place, date = lightDate();
    if (!sky) return { sun: sunPosition(date, where[0], where[1]), moon: { az: 0, alt: -90 }, date, air: airAt(date) };
    const q = !lifting ? 0 : lift < 50 ? 10 : lift < 300 ? 25 : 50, raised = q ? Math.round(lift / q) * q : lift;
    const eye = (current?.surface.eye ?? where[2] ?? 0) + raised, air = airFor(date, eye);
    // A chosen time is shown to the second (played, the stars move evenly).
    sky.update(date, where, eye, air, cloudsAt(date), refractionWeather(), { step: lightMinutes === null ? 60 : 1, lightPollution, ...(playing ? { refracted: playedFrom } : {}) });
    const { sun, moon, illum, physical } = sky.lighting();
    return { sun, moon, illum, physical, date, air };
  };
  // The Time button is outlined while the view is not at the present
  // moment, as Height is while the eye is raised.
  const markTime = () => $('mountain-time').classList.toggle('shifted', lightMinutes !== null || lightDay !== 0);
  const timeLabel = () => {
    markTime();
    const { sun, moon, illum, date, air } = sunNow();
    const moonText = moon.alt > 0 && illum !== undefined ? ` · Moon ${Math.round(illum * 100)}%` : '';
    const snow = snowAt(date), clouds = cloudsAt(date), snowText = (clouds ? ` · ${clouds.layers.map(l => `${CLOUD_ABBR[l.kind]} ${cloudCoverPercent(l.cover)}%`).join(', ')}` : weatherOn() && (profile || forecast) ? ' · clear' : '') + (snow && snow.snowy ? ` · snow above ${Math.round(snow.line / 50) * 50} m` : '');
    const airText = air ? ` · ${air.temperature} °C, RH ${air.humidity}%${snowText}${forecast.stale ? ' (old forecast)' : ''}` : snowText;
    $('time-label').textContent = `${pad(date.getHours())}:${pad(date.getMinutes())}${dayName(lightDay)}${weatherOn() ? '' : ' · clear sky'} · Sun ${Math.round(sun.alt)}°, ${compassName(sun.az)}${moonText}${airText}`;
    // Never move the thumb under the finger.
    if (!sliding) $('time-slider').value = String(date.getHours() * 60 + date.getMinutes());
  };
  // The slider moves the view frame by frame: while it is held the view is
  // drawn as when dragging (lower resolution; shadows half as
  // fine, to keep up), and at full resolution on release.
  let sliding = false;
  const endSlide = () => { if (!sliding) return; sliding = false; timeLabel(); requestDraw(); };

  // What stands behind the buildings drawn (not over the
  // camera, where the real ones are seen).
  let housesShown = false, townMemo = null;
  const behindHouses = () => {
    const town = housesShown && !cameraOn() && current ? nightBuildings(current.surface) : null;
    if (!town?.mapped) return null;
    const { shift, lift } = eyeNow();
    if (townMemo?.town !== town || townMemo.key !== `${shift} ${lift}`) townMemo = { town, key: `${shift} ${lift}`, hides: townHorizon(town, { shift, lift }) };
    return townMemo.hides;
  };
  // --- Labels: stacked above their points with leader lines, as on
  // panorama boards. Skyline summits first, then higher, then nearer.
  const drawLabels = (W, H, radius, rotation, scale, gnomonic, through = null) => {
    overlay.width = Math.round(W * scale); overlay.height = Math.round(H * scale);
    const g = overlay.getContext('2d'); g.scale(scale, scale);
    hits = [];
    const top = $('mountain-dialog').querySelector('.pano-top').getBoundingClientRect().bottom - 18;
    const bottom = $('mountain-dialog').querySelector('.pano-bar').getBoundingClientRect().top - 8;
    const project = v => projectView(v, rotation, W, H, radius, gnomonic);
    if (current && (skyline() || cameraOn()) && current.skyline?.lift === lift && eyeNow().away < OUTLINE_REACH) drawSkyline(g, project, current.skyline.profile, { hidden: behindHouses() });
    drawCompass(g, W, bottom, radius, rotation, gnomonic);
    drawProbe(g, project);
    const goal = current && targetFeature();
    if (!current || (!labelsOn && !goal)) return;
    const labels = labelsOn ? current.labels : [], chosen = selected || goal?.key || null;
    const box = [0, top, W, bottom];
    const candidates = labelCandidates(goal && !labels.includes(goal) ? [...labels, goal] : labels, project, { enabled: labelSettings(), selected: chosen, vectorOf: labelVector, box, hidden: behindHouses(), seen: through && ((v, distance) => through(v[2], distance)) });
    const result = placeLabels(g, candidates, { box, selected: chosen, placements, limit: Math.max(8, Math.round(W / 26)) });
    hits = result.hits; placements = result.placements;
    canvas.dataset.labels = String(result.placed);
    if (goal) drawGoal(g, goal, { W, H, top, bottom, rotation, project });
  };
  // The place searched: ringed, or with the way to it while the view follows the phone.
  function drawGoal(g, goal, { W, H, top, bottom, rotation, project }) {
    const v = labelVector(goal), p = project(v);
    delete canvas.dataset.guide;
    if (!following()) { if (p) drawTarget(g, p); return; }
    const [right, up, forward] = [0, 3, 6].map(s => v[0] * rotation[s] + v[1] * rotation[s + 1] + v[2] * rotation[s + 2]);
    // Beside or behind the camera only the way there counts (straight behind, either).
    const away = Math.hypot(right, up), far = 10 * (W + H);
    const [dx, dy] = p ? [p.x - W / 2, p.y - H / 2] : away > 1e-9 ? [-right / away * far, -up / away * far] : [far, 0];
    const marker = guideMarker(dx, dy, { angle: Math.acos(clamp(forward, -1, 1)) / RAD, ahead: !!p, width: W, height: H, insets: { top: top + 40, bottom: H - bottom + 54 } });
    canvas.dataset.guide = marker.acquired ? 'acquired' : String(Math.round(marker.bearing));
    drawGuide(g, marker, `${goal.name} · ${t(marker.acquired ? 'In view' : `${Math.round(marker.angle)}° away`)}`, [W / 2, top + 22]);
  }
  // A compass scale along the bottom, refined as the view grows or zooms in.
  const drawCompass = (g, W, bottom, radius, rotation, gnomonic) => {
    const y = bottom - 4;
    g.save(); g.textAlign = 'center'; g.font = `600 ${atLeast(11)}px system-ui, sans-serif`;
    const font = cardinal => `${cardinal ? `600 ${atLeast(11)}` : `500 ${atLeast(10, 12)}`}px system-ui, sans-serif`;
    const scale = compassScale(W, radius, rotation, (text, cardinal) => {
      g.font = font(cardinal); return g.measureText(text).width;
    }, gnomonic);
    for (const { x, cardinal: major, labelled: mid } of scale.ticks) {
      g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = major ? 2 : 1; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 3;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - (major ? 10 : mid ? 6 : 3)); g.stroke();
    }
    for (const { a, x, cardinal, text } of scale.labels) {
      g.font = font(cardinal); g.fillStyle = cardinal ? (a === 0 ? '#ffb3a8' : '#fff') : 'rgba(255,255,255,.75)';
      g.fillText(text, x, y - (cardinal ? 14 : 12));
    }
    // The current bearing, centred over the scale.
    const text = `${compassName(az)} ${Math.round((az % 360 + 360) % 360)}°`;
    g.font = `700 ${atLeast(12)}px system-ui, sans-serif`; g.textAlign = 'center'; g.shadowBlur = 0;
    const w = g.measureText(text).width + 16;
    g.fillStyle = 'rgba(15,25,22,.62)'; g.beginPath(); g.roundRect(W / 2 - w / 2, y - 50, w, 20, 10); g.fill();
    g.fillStyle = '#fff'; g.fillText(text, W / 2, y - 35.5);
    g.beginPath(); g.moveTo(W / 2 - 5, y - 30); g.lineTo(W / 2 + 5, y - 30); g.lineTo(W / 2, y - 24); g.closePath(); g.fillStyle = 'rgba(15,25,22,.62)'; g.fill();
    g.restore();
  };

  // The long-pressed ground point: a ring with a cross, kept on its spot.
  const drawProbe = (g, project) => {
    if (!probe?.card) return;
    const p = project(probe.ray); if (!p) return;
    g.save(); g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 3; g.strokeStyle = '#ffd76a'; g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, 7, 0, Math.PI * 2);
    for (const [a, b, c, d] of [[-13, 0, -9, 0], [9, 0, 13, 0], [0, -13, 0, -9], [0, 9, 0, 13]]) { g.moveTo(p.x + a, p.y + b); g.lineTo(p.x + c, p.y + d); }
    g.stroke(); g.restore();
  };
  // The magnifier copies the WebGL canvas right after it is drawn (the
  // drawing buffer is only valid within the same task).
  const drawLens = (W, H, radius, rotation, gnomonic) => {
    if (!probe || probe.card) { lens.hidden = true; return; }
    const p = projectView(probe.ray, rotation, W, H, radius, gnomonic);
    if (!p) { lens.hidden = true; return; }
    drawTerrainLens(lens, canvas, p, W, H, probe.hit, { elevation: t('Elevation'), distance: t('Distance'), actions: false });
    lens.hidden = false;
  };
  // The phone's camera when following (levelled unless the camera overlay
  // needs the real roll), else the dragged azimuth and altitude.
  const viewRotation = () => {
    if (!following()) return cameraRotation(az, alt);
    // With the camera, the attitude when the shown frame was taken: the
    // video lags behind the sensors, and the overlay must not run ahead.
    const r = cameraOn() ? phone.tracker.rotationAt(camera.poseTime(), screenAngle()) : phone.tracker.rotation(screenAngle());
    ({ az, alt } = lookOf(r));
    return cameraOn() ? r : cameraRotation(az, alt);
  };
  const draw = () => {
    frame = 0;
    if (photo.active() && isOpen()) { photo.draw(); return; }
    if (!current || !isOpen() || !renderer) return;
    const { width: W, height: H } = canvas.getBoundingClientRect(), rotation = viewRotation();
    // The camera overlay: the camera's projection (gnomonic), at the scale
    // that fits its whole frame (measured or estimated lens), recomputed as
    // the phone turns and the frame changes shape. Else stereographic.
    const gnomonic = cameraOn() && !!camera.video?.videoWidth;
    const radius = gnomonic ? camera.geometry(W, H, { gnomonic: true }).radius * cameraZoom : W / (2 * Math.tan(fov * Math.PI / 720));
    shownFov = gnomonic ? 2 * Math.atan(W / radius) / RAD : fov;
    view = { W, H, radius, rotation, gnomonic, focal: gnomonic ? camera.focalRatio() : null };
    const s = current.surface, { sun, moon, physical, air, date } = sunNow(), eye = eyeNow(), moving = pointers.size > 0 || sliding || lifting || glide.moving || playing > 0 && playQuality.lowest, snow = snowAt(date), clouds = cameraOn() ? null : cloudsAt(date), light = clouds && physical ? cloudLight(clouds.layers, physical) : null;
    const localWeather = weatherOn() && !cameraOn() && forecast?.time ? forecastAt(forecast, date) : null;
    try {
      // The sky is the terrain's opaque backdrop (until it has loaded, the
      // page's gradient shows through).
      // Still, the view is then drawn again at the screen's full resolution
      // (the renderer, strip by strip); the sky follows once that has begun.
      // Played, every frame is another: no time for the sharp one; its size as Aer's.
      const played = playing && !moving ? Math.min(1.5, devicePixelRatio || 1) * playQuality.share : 0;
      const detail = played ? 0 : Math.min(devicePixelRatio || 1, 3, Math.sqrt(8e6 / (W * H))), sharpSky = !moving && ['rendering', 'done'].includes(lastDetail);
      const backdrop = sky?.draw({ W, H, radius, rotation, gnomonic, moving, planetNames: labelsOn, scale: played || (sharpSky ? detail : undefined) }) || null;
      const result = renderer.draw({ ...towns(), W, H, radius, rotation, gnomonic, moving, resolution: played, sun: { az: sun.az, alt: sun.alt }, moon, flux: 0, backdrop, sky: physical ? { physical, zenith: [0.13, 0.32, 0.72], horizon: [0.6, 0.73, 0.88] } : null, exposure: 2 ** .7, nearField: eye.near, eyeElevation: eye.elevation, lift: eye.lift, shift: eye.shift, refraction: refractionCoefficient(s.eye + lift, air, Math.atan2(rotation[6], rotation[7]) / RAD), landCover: true, waterColor: true, shadows: true, progressive: true, atmosphere: true, atmosphereSettings: air, snow, precipitation: precipitationState(localWeather), streetWet: localWeather ? streetWetness(forecast, date) : 0, clouds: clouds && { ...clouds, origin: eye.place, light }, noiseOrigin: [(s.place[1] * 111320 * Math.cos(s.place[0] * RAD)) % 100000, (s.place[0] * 110574) % 100000], detail, wind: windAt(date), lakeIce: lakeIceAt(date), sea: seaAt(date), windows: windowShare(hourNear(date, s.place[1])) });
      lastDetail = result?.detail?.state ?? 'off'; housesShown = !!result?.houses;
      // Below the nearest terrain (looking steeply down in portrait) show
      // ground rather than the page background.
      const horizon = H / 2 + radius * (gnomonic ? Math.tan(Math.max(-80, Math.min(80, alt)) * RAD) / 2 : Math.tan(alt * RAD / 2));
      root.style.background = `linear-gradient(#93adc4 0, #c4d3da ${horizon.toFixed(0)}px, #75705f ${horizon.toFixed(0)}px, #5d5a4c 100%)`;
      if (cameraOn()) camera.draw(W, H, radius, gnomonic);
      precipitation.update({ forecast: localWeather, W, H, radius, rotation, gnomonic, light: Math.max(.08, Math.min(1, sun.alt / 18 + .3)), lamps: renderer.litLamps });
      drawLens(W, H, radius, rotation, gnomonic);
      drawLabels(W, H, radius, rotation, Math.min(devicePixelRatio || 1, 2), gnomonic, physical && localWeather ? shownThrough(precipitationState(localWeather), eye.lift) : null);
      $('mountain-bearing').textContent = `${compassName(az)} ${Math.round((az % 360 + 360) % 360)}° · ${Math.round(shownFov)}° wide${SHOW_COMPASS ? compassReadout(phone?.tracker) + frameReadout(camera) : ''}${SHOW_PERF && result?.detail?.state === 'done' ? ` · ${result.width}×${result.height} in ${Math.round(result.detail.ms)} ms (${result.detail.strips} strips)` : ''}`;
      canvas.dataset.ready = 'true';
      if (result?.shadowsPending || result?.detailPending || lastDetail === 'rendering') requestDraw();
    } catch (error) { status({ kind: 'error', message: error.message }); }
  };
  const requestDraw = () => { if (!frame) frame = requestAnimationFrame(draw); };
  // The sharp frame's state at the last draw (renderer's detail.state).
  let lastDetail = 'off';
  // The real sky moves: redraw each minute while showing the present.
  setInterval(() => { if (isOpen() && current && lightMinutes === null && !document.hidden) requestDraw(); }, 60000);
  // Zooming the camera overlay magnifies its frame (never below fitting it).
  const zoom = factor => {
    if (view?.gnomonic) {
      cameraZoom = clamp(cameraZoom / factor, zoomUI.minZoom(), 8); zoomUI.track();
      clearTimeout(wheelSettle); wheelSettle = setTimeout(() => zoomUI.settle(), 350);
    } else fov = clamp(fov * factor, 8, 120);
    requestDraw();
  };

  // --- Gestures: drag to look, pinch/scroll to zoom, tap a label, hold on
  // the terrain for the ground point's elevation and distance.
  const screenRay = (x, y) => {
    if (!view) return null;
    const rect = canvas.getBoundingClientRect();
    return unproject((x - rect.left - view.W / 2) / view.radius, (y - rect.top - view.H / 2) / view.radius, view.rotation, view.gnomonic);
  };
  const aim = (x, y) => {
    const ray = screenRay(x, y), hit = ray && current && pickTerrainPoint(current.surface, ray, eyeNow().lift, eyeNow().shift);
    return hit ? { ray, hit } : null;
  };
  const cancelPress = () => { clearTimeout(pressTimer); pressTimer = 0; };
  // --- Two-peak alignment (the lens panel's): the first drag lines up one
  // peak as any drag does; during the second, the field of view and the
  // heading are solved so that the first stays on its place in the image
  // while the second follows the finger (twopoint.js).
  let grab = null, anchor = null, fitted = null;
  const aligning = () => !!camera.alignment && following() && !!view?.gnomonic;
  // What the finger took: a label's dot near it (the peak's exact
  // direction, kept at its offset from the finger), else the drawn view.
  const grabAt = (x, y) => {
    const rect = canvas.getBoundingClientRect(), px = x - rect.left, py = y - rect.top;
    const near = hits.map(h => ({ h, d: Math.hypot(h.x - px, h.y - py) })).filter(e => e.d < 28).sort((a, b) => a.d - b.d)[0]?.h;
    if (near && current) return { w: labelVector(near.f), offset: [near.x - px, near.y - py], name: near.f.name };
    const w = screenRay(x, y);
    return w && { w, offset: [0, 0], name: null };
  };
  // The grabbed landmark placed where the finger is: its image point in
  // units independent of the focal length (twopoint.js), with the camera
  // and the tracker's correction now.
  const placed = (x, y) => {
    const rect = canvas.getBoundingClientRect(), k = 2 * view.focal / view.radius;
    const u = [(x - rect.left + grab.offset[0] - view.W / 2) * k, (y - rect.top + grab.offset[1] - view.H / 2) * k];
    return landmark(u, view.rotation, phone.tracker.correction, grab.w);
  };
  // Turn the tracker so that its raw frame maps by C (C · raw = world).
  const applyCorrection = C => {
    const D = mulMatrix(C, transposeMatrix(quaternionMatrix(phone.tracker.correction)));
    phone.tracker.calibrate(view.rotation, turnedCamera(view.rotation, D));
    view.rotation = viewRotation();
  };
  const endAlignmentDrag = () => {
    const step = camera.alignment?.step;
    if (step === 1) {
      anchor = { mark: placed(...grab.last), focal: camera.focalRatio() };
      camera.alignmentStep(2);
      lensUI.report(grab.name ? `First: ${grab.name}.` : '');
    } else if (step === 2 && fitted) {
      // Finishing notifies listeners, which clear `fitted`: keep it.
      const fit = fitted, r = camera.finishAlignment(fit.k);
      const ratio = r?.specified ? r.focal / r.specified : null;
      lensUI.report(r ? `Measured: ${r.across.toFixed(1)}° × ${r.down.toFixed(1)}° (peaks ${fit.separation.toFixed(0)}° apart)${ratio ? `; the video’s focal length is ${ratio.toFixed(3)}× the specifications’` : ''}.` : 'The camera changed during the alignment; try again.');
      anchor = null;
    } else if (step === 2) lensUI.report('No field of view fits: take a second peak farther from the first, and check that both are the right ones.');
    fitted = null;
  };
  camera.listen(() => { if (!camera.alignment) { anchor = null; fitted = null; } });
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('pointerdown', event => {
    if (photo.active()) return;
    canvas.setPointerCapture(event.pointerId); pointers.set(event.pointerId, [event.clientX, event.clientY]);
    tap = pointers.size === 1 ? { x: event.clientX, y: event.clientY, t: performance.now() } : null;
    grab = pointers.size === 1 && aligning() ? grabAt(event.clientX, event.clientY) : null;
    if (grab) grab.last = [event.clientX, event.clientY];
    cancelPress();
    // While aligning peaks, holding is part of placing one: no magnifier.
    if (pointers.size === 1 && current && !grab) pressTimer = setTimeout(() => {
      pressTimer = 0;
      if (!tap || pointers.size !== 1) return;
      const found = aim(tap.x, tap.y);
      if (!found) return;
      tap = null; select(null); getSelection()?.removeAllRanges(); probe = { ...found, holding: true }; canvas.dataset.probe = 'holding'; requestDraw();
    }, 500);
  });
  canvas.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId); if (!previous) return;
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    if (probe?.holding) {
      // The magnifier follows the finger; the view stays still.
      const found = aim(event.clientX, event.clientY);
      if (found) Object.assign(probe, found);
      requestDraw(); return;
    }
    if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 8) { tap = null; cancelPress(); }
    if (grab && pointers.size === 1) grab.last = [event.clientX, event.clientY];
    if (pointers.size === 1 && grab && anchor && camera.alignment?.step === 2 && aligning()) {
      // The second peak: solve the field of view and heading from both.
      const fit = fitTwoPoints(anchor.mark, placed(event.clientX, event.clientY), anchor.focal);
      fitted = fit;
      if (fit) { applyCorrection(fit.C); camera.setTrial(fit.k); }
      else {
        const rect = canvas.getBoundingClientRect(), at = ([x, y]) => unproject((x - rect.left - view.W / 2) / view.radius, (y - rect.top - view.H / 2) / view.radius, IDENTITY, view.gnomonic);
        phone.tracker.calibrate(view.rotation, rotateView(view.rotation, at(previous), at([event.clientX, event.clientY])));
        view.rotation = viewRotation();
      }
    } else if (pointers.size === 1 && following() && view) {
      // Following the phone: the grabbed point follows the finger by
      // recalibrating the tracker (heading, tilt and roll), as in Coelum.
      const rect = canvas.getBoundingClientRect(), at = ([x, y]) => unproject((x - rect.left - view.W / 2) / view.radius, (y - rect.top - view.H / 2) / view.radius, IDENTITY, view.gnomonic);
      phone.tracker.calibrate(view.rotation, rotateView(view.rotation, at(previous), at([event.clientX, event.clientY])));
      view.rotation = viewRotation();
    } else if (pointers.size === 1) {
      const k = shownFov / canvas.clientWidth;
      az -= (event.clientX - previous[0]) * k;
      alt = clamp(alt + (event.clientY - previous[1]) * k, -45, 70);
    } else {
      cancelPress(); grab = null;
      const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch && d) { if (view?.gnomonic) { cameraZoom = clamp(cameraZoom * d / pinch, zoomUI.minZoom(), 8); zoomUI.track(); } else fov = clamp(fov * pinch / d, 8, 120); }
      pinch = d;
    }
    requestDraw();
  });
  const release = event => {
    if (!pointers.has(event.pointerId)) return;
    // The end of a pinch on the camera: the lens for the zoom reached.
    if (pinch !== null && view?.gnomonic) zoomUI.settle();
    pointers.delete(event.pointerId); pinch = null; cancelPress();
    if (probe?.holding) { probe.holding = false; showProbe(); tap = null; grab = null; requestDraw(); return; }
    // An alignment drag (not a tap) places its peak.
    if (grab && !tap && event.type === 'pointerup' && aligning()) { endAlignmentDrag(); grab = null; requestDraw(); return; }
    grab = null;
    if (tap && event.type === 'pointerup' && performance.now() - tap.t < 500) {
      const rect = canvas.getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top;
      const hit = hits.find(h => x >= h.box[0] - 4 && x <= h.box[2] + 4 && y >= h.box[1] - 4 && y <= h.box[3] + 4) || hits.map(h => ({ h, d: Math.hypot(h.x - x, h.y - y) })).filter(e => e.d < 22).sort((a, b) => a.d - b.d)[0]?.h;
      if (hit?.f.key !== target?.key) setTarget(null);
      select(hit?.f || null);
    }
    tap = null; requestDraw();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, release);
  canvas.addEventListener('wheel', event => { if (photo.active()) return; event.preventDefault(); zoom(Math.exp(event.deltaY * .001)); }, { passive: false });
  canvas.addEventListener('keydown', event => {
    if (photo.active()) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-', '='].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'ArrowLeft') az -= 5; else if (event.key === 'ArrowRight') az += 5;
    else if (event.key === 'ArrowUp') alt = clamp(alt + 5, -45, 70); else if (event.key === 'ArrowDown') alt = clamp(alt - 5, -45, 70);
    else zoom(event.key === '-' ? 1.15 : 1 / 1.15);
    requestDraw();
  });
  $('mountain-zoom-in').onclick = () => zoom(1 / 1.25);
  $('mountain-zoom-out').onclick = () => zoom(1.25);
  $('mountain-north').onclick = () => { az = 0; alt = 4; fov = 70; requestDraw(); };

  // --- Details card for a tapped label.
  const clearProbe = () => { probe = null; lens.hidden = true; delete canvas.dataset.probe; };
  // Card header shared by labels and ground points.
  const cardStart = (title, kicker, values) => {
    const card = $('pano-card');
    showPanel(null);
    card.replaceChildren(); delete card.dataset.rock;
    const close = document.createElement('button'); close.className = 'close'; close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.innerHTML = '<svg><use href="#i-close"/></svg>'; close.onclick = () => { if (target && selected === target.key) setTarget(null); select(null); requestDraw(); };
    const h = document.createElement('h3'); h.textContent = title;
    const kind = document.createElement('p'); kind.className = 'kicker'; kind.textContent = kicker;
    const rows = document.createElement('dl'); rows.className = 'rows';
    for (const [k, v] of values) {
      const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; rows.append(dt, dd);
    }
    card.append(close, h, kind, rows);
    return card;
  };
  // The long-pressed ground point: elevation, distance, bearing, coordinates.
  function showProbe() {
    if (!probe) return;
    selected = null; probe.card = true; canvas.dataset.probe = 'card'; lens.hidden = true;
    const { hit, ray } = probe, bearing = (Math.atan2(ray[0], ray[1]) / RAD + 360) % 360;
    const card = cardStart(`${Math.round(hit.elevation).toLocaleString()} m`, `Point on the terrain · ${terrainPointCoordinates(hit)}`,
      [['Elevation', `${Math.round(hit.elevation).toLocaleString()} m`], ['Distance', formatKm(hit.distance)], ['Bearing', `${Math.round(bearing)}° ${compassName(bearing)}`]]);
    const actions = document.createElement('div'); actions.className = 'actions';
    const map = document.createElement('button'); map.type = 'button'; map.innerHTML = '<svg aria-hidden="true"><use href="#i-map"/></svg>Show on map';
    map.onclick = () => onShowOnMap({ lat: hit.lat, lon: hit.lon, kind: 'Point on the terrain', elevation: hit.elevation });
    const there = document.createElement('button'); there.type = 'button'; there.innerHTML = '<svg aria-hidden="true"><use href="#i-mountain"/></svg>View from there';
    const target = [hit.lat, hit.lon];
    there.disabled = !resolveArea(target);
    there.onclick = () => api.open([...target, hit.elevation], { title: `${hit.lat.toFixed(5)}, ${hit.lon.toFixed(5)}`, facing: (bearing + 180) % 360 });
    actions.append(map, there);
    const source = document.createElement('p'); source.className = 'hint';
    source.textContent = 'From the terrain model (no trees or buildings). Hold and slide to measure another point.';
    card.append(actions, source); card.hidden = false;
    if (geologyShown() && geologyAvailable()) showProbeRock(card.querySelector('.rows'), hit);
    card.dataset.kind = 'terrain'; card.dataset.elevation = String(hit.elevation); card.dataset.distance = String(hit.distance);
  }
  // With geological colours: the rock at the point (the map's own lookup,
  // online), its type and formation, and its age.
  function showProbeRock(rows, hit) {
    const at = probe, line = document.createElement('div'), label = document.createElement('span'), name = document.createElement('b');
    line.className = 'rock-line'; label.textContent = 'Rock'; name.textContent = '…';
    line.append(label, name); rows.after(line);
    rockAt(hit.lat, hit.lon).then(rock => {
      if (probe !== at || !line.isConnected) return;
      if (!rock) { name.textContent = 'No geological map here'; return; }
      // "Granite · Granito" says the same thing twice; keep one.
      const same = rock.rock && rock.name.toLowerCase().startsWith(rock.rock.toLowerCase().slice(0, 5));
      name.textContent = rock.rock && !same ? `${rock.rock} · ${rock.name}` : rock.name;
      line.title = rock.source; $('pano-card').dataset.rock = rock.rock || rock.name;
      const age = formatAge(rock.age);
      if (age) { const small = document.createElement('small'); small.textContent = age; line.append(small); }
    }, () => { if (probe === at) name.textContent = '—'; });
  }
  function select(feature, { hidden = false } = {}) {
    selected = hidden ? null : feature?.key || null;
    clearProbe();
    const card = $('pano-card');
    if (!feature) { card.hidden = true; return; }
    cardStart(feature.name, `${feature.kindLabel || KINDS[feature.code] || 'Peak'}${feature.skyline ? ' · on the skyline' : ''}`,
      [['Elevation', Number.isFinite(feature.elevation) ? `${Math.round(feature.elevation).toLocaleString()} m` : '—'], ['Distance', formatKm(feature.distance)], ['Bearing', `${Math.round(feature.az)}° ${compassName(feature.az)}`]]);
    delete card.dataset.kind;
    const actions = document.createElement('div'); actions.className = 'actions';
    const map = document.createElement('button'); map.type = 'button'; map.innerHTML = '<svg aria-hidden="true"><use href="#i-map"/></svg>Show on map';
    map.onclick = () => onShowOnMap({ ...feature, kind: feature.kindLabel || KINDS[feature.code] || 'Peak' });
    const there = document.createElement('button'); there.type = 'button'; there.innerHTML = '<svg aria-hidden="true"><use href="#i-mountain"/></svg>View from there';
    const target = [feature.lat, feature.lon];
    there.disabled = !resolveArea(target);
    there.onclick = () => api.open(Number.isFinite(feature.elevation) ? [...target, feature.elevation] : target, { title: feature.name, facing: (feature.az + 180) % 360 });
    actions.append(map, there);
    const source = document.createElement('p'); source.className = 'hint';
    source.textContent = `Name: ${feature.source === 'OpenStreetMap' ? '© OpenStreetMap contributors' : 'GeoNames'}. Visibility follows the terrain model (no trees or buildings).`;
    card.append(actions, source); card.hidden = false;
  }

  // --- Time panel.
  // Days: today and the next six (the forecast's range); another day keeps
  // the time of day.
  const dayLabel = offset => { if (!offset) return 'Today'; const d = new Date(); d.setDate(d.getDate() + offset); return `${d.toLocaleDateString(getLocale(), { weekday: 'short' })} ${d.getDate()}`; };
  const dayName = offset => offset ? `, ${dayLabel(offset)}` : '';
  const renderDays = () => {
    $('time-days').replaceChildren(...Array.from({ length: 7 }, (_, k) => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.day = String(k);
      b.textContent = dayLabel(k); b.setAttribute('aria-pressed', String(k === lightDay));
      return b;
    }));
  };
  $('time-days').onclick = event => {
    const b = event.target.closest('button[data-day]'); if (!b) return;
    lightDay = Number(b.dataset.day);
    if (lightDay && lightMinutes === null) { const now = new Date(); lightMinutes = now.getHours() * 60 + now.getMinutes(); }
    renderDays(); if (!playing) timeLabel(); requestDraw();
  };
  // The Time, Height and Layers panels, one at a time (null: none). Aqua
  // has no Layers panel (its sky is in the Time panel).
  const PANELS = { time: ['time-panel', 'mountain-time'], height: ['height-panel', 'mountain-height'], layers: ['layers-panel', 'mountain-layers'] };
  function showPanel(name) {
    for (const [key, [panel, button]] of Object.entries(PANELS)) { if (!$(panel)) continue; $(panel).hidden = key !== name; $(button).setAttribute('aria-pressed', String(key === name)); }
  }
  $('mountain-time').onclick = () => {
    const show = $('time-panel').hidden;
    if (show) { select(null); showPanel('time'); renderDays(); renderSky(); renderGround(); timeLabel(); } else showPanel(null);
  };

  // --- Height: the eye above the ground, as from a tower, a drone or a
  // balloon. The slider and presets set it; Ground returns to 2 m.
  const heightLabel = () => {
    const s = current?.surface, above = Math.round(EYE_HEIGHT + lift);
    $('height-label').textContent = `Eye ${above.toLocaleString()} m above ground${s ? ` (${Math.round(eyeNow().elevation).toLocaleString()} m)` : ''}`;
    for (const b of $('height-presets').querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.height) === EYE_HEIGHT + lift));
    $('height-ground').disabled = !lift;
    $('mountain-height').classList.toggle('raised', !!lift);
    canvas.dataset.lift = String(lift);
    renderNote();
  };
  // Names and the skyline from the new height, once it rests.
  const relabel = () => {
    clearTimeout(liftTimer); liftTimer = 0;
    if (!current || !viewArea || (current.labelLift === lift && current.skyline?.lift === lift)) return;
    queueLabels(current, viewArea);
  };
  function setLift(value, { resting = true } = {}) {
    const next = Math.max(0, Math.min(MAX_LIFT, Math.round(value)));
    if (next !== lift) {
      lift = next;
      // A ground point picked from the old height no longer lies there.
      if (probe) { select(null); }
    }
    if (document.activeElement !== $('height-slider') || resting) $('height-slider').value = String(sliderFromEyeHeight(EYE_HEIGHT + lift));
    heightLabel(); requestDraw();
    clearTimeout(liftTimer);
    liftTimer = setTimeout(relabel, resting ? 0 : 400);
  }
  $('mountain-height').onclick = () => {
    const show = $('height-panel').hidden;
    if (show) { select(null); showPanel('height'); $('height-slider').value = String(sliderFromEyeHeight(EYE_HEIGHT + lift)); heightLabel(); } else showPanel(null);
  };
  const endLift = () => { if (!lifting) return; lifting = false; setLift(lift); };
  $('height-slider').oninput = event => { lifting = true; setLift(eyeHeightFromSlider(Number(event.target.value)) - EYE_HEIGHT, { resting: false }); };
  $('height-slider').onchange = endLift;
  $('height-slider').addEventListener('blur', endLift);
  for (const type of ['pointerup', 'pointercancel']) $('height-slider').addEventListener(type, endLift);
  $('height-presets').onclick = event => { const b = event.target.closest('button[data-height]'); if (b) setLift(Number(b.dataset.height) - EYE_HEIGHT); };
  $('height-ground').onclick = () => setLift(0);
  // Play: an hour lasts this long, from the time shown on, through the days
  // to the end of the forecast's. Dragged, or back to now, it stops.
  const HOUR_MS = 1000, playQuality = createQuality();
  const showPlay = () => { const b = $('time-play'); if (!b) return; b.classList.toggle('on', !!playing); b.title = playing ? 'Pause' : 'Play'; b.setAttribute('aria-label', b.title); };
  function stopPlay() { if (!playing) return; cancelAnimationFrame(playing); playing = 0; showPlay(); if (current) { timeLabel(); requestDraw(); } }
  function startPlay() {
    if (lightMinutes === null) { const now = new Date(); lightMinutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60; }
    playedFrom = lightDate();
    let before = performance.now();
    const step = now => {
      const passed = Math.max(0, now - before); before = now;
      if (!isOpen() || document.hidden || photo.active()) { stopPlay(); return; }
      // First the next step, so that it comes before what drawing asks for.
      playing = requestAnimationFrame(step);
      if (!current) return;
      if (passed < 250) playQuality.add(passed);
      let minutes = lightMinutes + Math.min(100, passed) / HOUR_MS * 60;
      if (minutes >= 1440) {
        if (lightDay >= 6) { lightMinutes = 1439; stopPlay(); return; }
        minutes -= 1440; lightDay++; renderDays();
      }
      lightMinutes = minutes; markTime();
      const whole = Math.floor(minutes); $('time-slider').value = String(whole);
      $('time-label').textContent = `${pad(Math.floor(whole / 60))}:${pad(whole % 60)}${dayName(lightDay)}`;
      cancelAnimationFrame(frame); draw();
    };
    playing = requestAnimationFrame(step); showPlay();
  }
  if ($('time-play')) $('time-play').onclick = () => { if (playing) stopPlay(); else startPlay(); };
  const slideTo = (minutes, note = '') => {
    stopPlay(); sliding = true;
    lightMinutes = minutes; markTime();
    $('time-label').textContent = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}${dayName(lightDay)}${note}`;
    requestDraw();
  };
  // Keyboard (arrows: one minute).
  $('time-slider').oninput = event => slideTo(Number(event.target.value));
  $('time-slider').onchange = endSlide;
  $('time-slider').addEventListener('blur', endSlide);
  // Touch and mouse: scrubbing as in video players. The drag is relative
  // (holding the thumb never jumps it; a tap away from it jumps there), and
  // the further the finger moves up from the slider, the slower the time
  // runs: about 4.5 min per pixel on a phone, then 5× and 25× finer
  // (about 5 px per minute), for exact sunsets.
  const SCRUB = [{ above: 0, rate: 1, note: ' · slide up for finer steps' }, { above: 44, rate: 1 / 5, note: ' · fine' }, { above: 110, rate: 1 / 25, note: ' · finest' }];
  const THUMB = 14; // about half the thumb: the track's ends are inset by it
  let scrub = null;
  const scrubber = $('time-scrub');
  scrubber.addEventListener('pointerdown', event => {
    if (event.button > 0) return;
    const slider = $('time-slider'), box = slider.getBoundingClientRect(), span = Math.max(1, box.width - 2 * THUMB);
    const max = Number(slider.max), at = x => clamp((x - box.left - THUMB) / span, 0, 1) * max;
    let value = Number(slider.value);
    const thumbX = box.left + THUMB + value / max * span;
    if (Math.abs(event.clientX - thumbX) > 24) value = Math.round(at(event.clientX));
    scrub = { id: event.pointerId, x: event.clientX, y: event.clientY, value, perPixel: max / span, stage: 0 };
    scrubber.setPointerCapture(event.pointerId);
    slider.value = String(value); slideTo(value, SCRUB[0].note);
    event.preventDefault();
  });
  scrubber.addEventListener('pointermove', event => {
    if (!scrub || event.pointerId !== scrub.id) return;
    const above = scrub.y - event.clientY;
    // A little hysteresis, so the stage does not flicker at a boundary.
    let stage = 0;
    for (let k = SCRUB.length - 1; k > 0; k--) if (above > SCRUB[k].above - (k <= scrub.stage ? 12 : 0)) { stage = k; break; }
    scrub.stage = stage;
    const slider = $('time-slider'), max = Number(slider.max);
    scrub.value = clamp(scrub.value + (event.clientX - scrub.x) * scrub.perPixel * SCRUB[stage].rate, 0, max);
    scrub.x = event.clientX;
    const minutes = Math.round(scrub.value);
    slider.value = String(minutes);
    slideTo(minutes, SCRUB[stage].note);
  });
  const endScrub = event => { if (!scrub || event.pointerId !== scrub.id) return; scrub = null; endSlide(); };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) scrubber.addEventListener(type, endScrub);
  // Sky: the forecast's clouds and air, or a clear sky with standard air
  // (when the forecast is wrong, or for a clean view). Same setting as
  // Options › Panorama › Weather from the forecast.
  const renderSky = () => { const on = !!weatherOn(); $('sky-forecast').setAttribute('aria-pressed', String(on)); $('sky-clear').setAttribute('aria-pressed', String(!on)); };
  const setSky = on => { if (!!weatherOn() === on) return; onWeather(on); renderSky(); timeLabel(); requestDraw(); };
  // Ground colours (as Options › Panorama › Ground colours).
  const geologyShown = () => ['rocks', 'maps'].includes(ground());
  // (Aqua has no geology layer and so no ground buttons.)
  const groundButtons = () => $('ground-modes')?.querySelectorAll('button') ?? [];
  const renderGround = () => { for (const b of groundButtons()) b.setAttribute('aria-pressed', String(b.dataset.ground === ground())); };
  for (const b of groundButtons()) b.onclick = () => { if (ground() === b.dataset.ground) return; onGround(b.dataset.ground); renderGround(); updateGround(); };
  // Skyline outline (as Options › Panorama › Skyline outline); always
  // drawn over the camera, where it is the guide for lining up.
  const skylineButtons = () => $('skyline-modes')?.querySelectorAll('button') ?? [];
  const renderSkyline = () => {
    for (const b of skylineButtons()) {
      b.setAttribute('aria-pressed', String((b.dataset.skyline === 'on') === (!!skyline() || cameraOn())));
      b.disabled = cameraOn(); b.title = cameraOn() ? 'Always shown over the camera' : b.dataset.skyline === 'on' ? 'The skyline drawn as a thin line' : '';
    }
  };
  for (const b of skylineButtons()) b.onclick = () => { const on = b.dataset.skyline === 'on'; if (!!skyline() === on) return; onSkyline(on); renderSkyline(); requestDraw(); };
  // The towns' lights, on or off, and when their buildings and streets show
  // (as Options › Panorama).
  const townButtons = () => $('layers-panel')?.querySelectorAll('[data-town]') ?? [];
  const townValue = b => b.dataset.town === 'lights' ? b.dataset.value === 'on' : b.dataset.value;
  const renderTowns = () => { for (const b of townButtons()) b.setAttribute('aria-pressed', String(towns()[b.dataset.town] === townValue(b))); };
  for (const b of townButtons()) b.onclick = () => { onTowns(b.dataset.town, townValue(b)); renderTowns(); requestDraw(); };
  if ($('mountain-layers')) $('mountain-layers').onclick = () => {
    const show = $('layers-panel').hidden;
    if (show) { select(null); showPanel('layers'); renderSkyline(); renderSky(); renderGround(); renderTowns(); } else showPanel(null);
  };
  $('sky-forecast').onclick = () => setSky(true);
  $('sky-clear').onclick = () => setSky(false);
  $('time-now').onclick = () => { stopPlay(); lightMinutes = null; lightDay = 0; renderDays(); timeLabel(); requestDraw(); };
  $('mountain-labels-toggle').onclick = () => { labelsOn = !labelsOn; $('mountain-labels-toggle').setAttribute('aria-pressed', String(labelsOn)); if (!labelsOn) select(null); requestDraw(); };

  // --- Compass: the view follows where the phone's back points (Coelum's
  // tracker); drag to correct the heading. Camera: the live camera under a
  // see-through panorama, with the skyline outlined.
  const endCompass = () => {
    phoneRequest++; stopCamera();
    if (phone) {
      phone.stop(); phone = null;
      // Keep looking where the phone pointed, levelled again.
      alt = clamp(alt, -45, 70);
    }
    $('mountain-compass').setAttribute('aria-pressed', 'false'); requestDraw();
  };
  // Starts in the tap (iOS asks for permission only from a user gesture).
  const startCompass = () => {
    const request = ++phoneRequest;
    return followPhone({ place: current?.surface.place || place, onUpdate: requestDraw, onLost: message => { if (phone && request === phoneRequest) { phone = null; endCompass(); status({ kind: 'note', message }); } } })
      .then(state => {
        if (request !== phoneRequest || !isOpen()) { state.stop(); return false; }
        state.paused = () => camera.pending;
        phone = state; $('mountain-compass').setAttribute('aria-pressed', 'true');
        return true;
      });
  };
  // Whether the camera overlay started the Compass (it ends with it).
  let compassByCamera = false;
  $('mountain-compass').onclick = async () => {
    compassByCamera = false;
    if (phone) { endCompass(); return; }
    try {
      if (await startCompass()) status({ kind: 'note', message: 'Point the phone to look around. Drag to correct the heading; keep away from metal.' });
    } catch (error) { status({ kind: 'note', message: error.message || 'The compass is unavailable on this device.' }); }
  };
  function syncCamera() {
    const on = cameraOn(), busy = on || camera.pending;
    root.classList.toggle('camera-on', on);
    root.dataset.camera = camera.pending ? 'starting' : on ? 'on' : 'off';
    $('pano-camera').setAttribute('aria-pressed', String(busy));
    lensButton.hidden = !on; if ($('pano-shutter')) $('pano-shutter').hidden = !on; zoomUI.update(); renderSkyline();
    if (!on && lensUI.open) lensUI.show(false);
    // The view's scale follows the camera's frame at each draw.
    if (!busy) cameraZoom = 1;
    // Closing the camera turns the Compass off again if the camera turned
    // it on.
    if (!busy && compassByCamera) { compassByCamera = false; if (phone) endCompass(); }
    requestDraw();
  }
  function stopCamera() { if (camera.active || camera.pending) camera.stop(); }
  $('pano-camera').hidden = !navigator.mediaDevices?.getUserMedia;
  $('pano-camera').onclick = async () => {
    if (camera.active || camera.pending) { stopCamera(); return; }
    // Both requests start in the tap, before awaiting either.
    compassByCamera = !phone;
    const follows = phone ? Promise.resolve(true) : startCompass().catch(error => { status({ kind: 'note', message: error.message }); return false; });
    try {
      const [ready, ok] = await Promise.all([camera.start(), follows]);
      if (!ready) return;
      if (!ok || !phone || !isOpen()) { stopCamera(); return; }
      select(null); syncCamera();
      status({ kind: 'note', message: camera.calibrated() ? 'Camera overlay: drag to line up the skyline, pinch to zoom.' : `Camera overlay: drag to line up the skyline. The field of view is ${camera.specified() ? 'from the phone’s specifications' : 'estimated'}: for an exact one, align two peaks from the lens button.` });
    } catch (error) { stopCamera(); status({ kind: 'note', message: error.message || 'The camera is unavailable.' }); }
  };
  // --- The shutter (Terra's page): the camera's frame, as far as it is on
  // screen, with the attitude it was taken at, becomes a photo to line up,
  // choose the names of and save (pano-photo.js).
  const shutter = $('pano-shutter');
  if (shutter) shutter.onclick = () => {
    const video = camera.video;
    if (!cameraOn() || !video?.videoWidth || !current || !view?.gnomonic) return;
    const long = Math.max(video.videoWidth, video.videoHeight), focal = camera.focalRatio();
    const image = document.createElement('canvas'), scale = view.radius / (2 * focal * long);
    image.width = Math.round(Math.min(video.videoWidth, view.W / scale)); image.height = Math.round(Math.min(video.videoHeight, view.H / scale));
    image.getContext('2d').drawImage(video, (image.width - video.videoWidth) / 2, (image.height - video.videoHeight) / 2);
    const shot = { image, place: eyeNow().place, rotation: viewRotation(), focal: focal * long / Math.max(image.width, image.height), known: !!(camera.calibrated() || camera.specified()) };
    // Photos are outlined from the ground.
    if (lift) setLift(0);
    resume = { gps: walking.following };
    // (The camera's hints do not concern the photo.)
    $('mountain-busy').hidden = true;
    photo.capture(shot);
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });
  window.addEventListener('pagehide', stopCamera);

  // --- Search (Terra): the summits, places and huts visible from here, and
  // nothing else. The labels' visibility is known; that of the localities
  // and huts they leave out is found when the search opens, once a view.
  const SEARCHED = ['peaks', 'settlements', 'cabins'];
  let placesJob = null;
  const cancelPlaces = () => { placesJob?.controller.abort(); placesJob = null; };
  function unlabelledVisible(data) {
    if (placesJob?.data === data && placesJob.lift === lift) return placesJob.result;
    cancelPlaces();
    const job = placesJob = { data, lift, controller: new AbortController() }, { signal } = job.controller, area = viewArea;
    const from = { place: data.surface.place, elevation: data.surface.eye + lift };
    job.result = unlabelledNames(from.place).then(async ({ features, complete }) => {
      signal.throwIfAborted();
      const seen = features.length ? (await computeViewLabels(data.surface, area, { signal, lift: job.lift, features })).features : [];
      return { features: seen.map(f => ({ ...f, group: terrainFeatureGroup(f), from })), complete };
    }).catch(error => { if (!signal.aborted) console.warn('Places not checked for the search', error); return { features: [], complete: false }; })
      // Tried again next time if something was missing.
      .then(result => { if (!result.complete && placesJob === job) placesJob = null; return result; });
    return job.result;
  }
  async function visiblePlaces(onPartial) {
    await null;
    while (labelJob && (namesPending() || current?.labelLift !== lift)) await labelJob.done;
    const data = current;
    if (!data) return { features: [] };
    const named = data.labels.map(f => ({ ...f, group: terrainFeatureGroup(f), from: data.labelEye })).filter(f => SEARCHED.includes(f.group));
    onPartial(named);
    const rest = await unlabelledVisible(data);
    return { features: [...named, ...rest.features], note: rest.complete && data.labelEye ? '' : 'Some names could not be checked' };
  }
  // The place found: the view turns to it; with the Compass or the camera,
  // when only the phone turns the view, an arrow leads there.
  function goTo(feature) {
    setTarget(feature); autoFacing = null;
    if (phone || cameraOn() || camera.pending) {
      select(null); requestDraw();
      status({ kind: 'note', message: `Point the phone toward ${feature.name}. Follow the red arrow; pinch to zoom if needed.` });
      return;
    }
    const found = targetFeature(), v = labelVector(found);
    az = (Math.atan2(v[0], v[1]) / RAD + 360) % 360; alt = clamp(Math.asin(v[2]) / RAD, -45, 70); fov = Math.min(fov, 50);
    select(found); requestDraw();
  }
  // Aqua's: turn to a named place, visible or not, and show its details.
  function focus(feature) {
    const label = current?.labels.find(f => f.key === feature.key);
    if (label) {
      const v = labelVector(label);
      az = (Math.atan2(v[0], v[1]) / RAD + 360) % 360; alt = clamp(Math.asin(v[2]) / RAD, -20, 40); fov = Math.min(fov, 50); select(label); requestDraw(); return;
    }
    const at = eyeNow()?.place || place, { az: bearing, distance } = terrainFeaturePosition(at, feature.lat, feature.lon);
    const eye = eyeNow()?.elevation ?? lift, drop = distance ** 2 * .87 / (2 * EARTH);
    az = bearing; alt = Number.isFinite(feature.elevation) ? clamp(Math.atan2(feature.elevation - eye - drop, distance) / RAD, -20, 40) : alt;
    select({ ...feature, az: bearing, distance }, { hidden: true }); requestDraw();
  }
  $('pano-search').onclick = () => {
    if (!search) return;
    const at = eyeNow()?.place || place; if (!at) return;
    if (unlabelledNames) {
      if (current) search.open({ center: at, visible: visiblePlaces, onPick: goTo, note: 'Summits, places and huts visible from here.' });
      return;
    }
    const visible = new Set((current?.labels || []).map(f => f.key));
    search.open({ center: at, extra: (current?.labels || []).map(f => ({ ...f, group: terrainFeatureGroup(f) })), decorate: f => ({ ...f, hidden: !visible.has(f.key) && !!current && !f.key?.startsWith('hut:') }), onPick: focus,
      note: 'Find a summit, hut, town or lake: the view turns to it.' });
  };

  // --- Status overlay. While building: a plain stage name and a thin bar,
  // not tile counts (the worker's detailed text stays in the bar's title).
  let statusTimer, shown = 0;
  const stage = text => /label|name/i.test(text) ? 'Adding names…' : /^(Building|Tracing)|horizon/i.test(text) ? 'Building the panorama…' : 'Loading terrain…';
  function status({ kind, message, fraction }) {
    const busy = $('mountain-busy'), bar = busy.querySelector('.bar');
    clearTimeout(statusTimer);
    canvas.dataset.state = kind;
    const building = kind === 'building';
    if (building) shown = Number.isFinite(fraction) ? Math.max(shown, fraction) : 0;
    $('mountain-progress').textContent = building ? stage(message) : message;
    // The English message, as the shown text may be translated.
    $('mountain-progress').dataset.message = building ? stage(message) : message;
    bar.hidden = !building; bar.title = building ? message : '';
    bar.firstElementChild.style.width = `${Math.round(shown * 100)}%`;
    $('mountain-progress').classList.toggle('error', ['outside', 'error', 'accuracy'].includes(kind));
    const working = ['building', 'locating', 'labelling'].includes(kind);
    busy.hidden = false;
    busy.classList.toggle('error', ['outside', 'error'].includes(kind));
    busy.classList.toggle('quiet', !!current || !working);
    busy.querySelector('.spinner').hidden = !['locating', 'labelling'].includes(kind);
    busy.classList.toggle('progressing', building);
    if (kind === 'ready' || kind === 'note' || kind === 'accuracy' || (current && ['outside', 'error'].includes(kind))) statusTimer = setTimeout(() => { busy.hidden = true; }, kind === 'ready' ? 2500 : 6000);
  }

  // While names are pending for a view without labels, the walking view's
  // "ready" waits as "Adding names…" and is shown once they arrive.
  let readyStatus = null, shownIssue = null;
  // Following the GPS, a view replaces the one shown in silence: only
  // problems are told, once each. A first view far away shows its progress.
  const nearShown = at => !!current && !!at && walkingDistance(current.surface.place, at) < NEAR_LABELS;
  const silent = s => (walking.following || !!glide.eye) && !!current && (['ready', 'locating'].includes(s.kind) || (s.kind === 'building' && nearShown(s.place)));
  // Beyond GLIDE_RANGE metres the eye waits for the terrain there; a new view
  // is built every REBUILD_STEP, and where the eye comes to rest: beyond
  // REST_STEP, or OUTLINE_REACH with the outline shown (traced for one eye).
  const GLIDE_RANGE = 250, REBUILD_STEP = 100, REST_STEP = 20, REST = 4000;
  let glideFrame = 0, glideTime = 0, drawnEye = null, restingSince = 0;
  function glideTo(target) {
    if (!current || !target) return;
    if (Math.hypot(...offsetBetween(current.surface.place, target)) > GLIDE_RANGE) return;
    glide.go(target, current.surface.place);
    if (glide.moving && !glideFrame) { glideTime = performance.now(); glideFrame = requestAnimationFrame(glideStep); }
  }
  function glideStep(now) {
    glideFrame = 0;
    if (!isOpen() || !current) return;
    const moving = glide.step((now - glideTime) / 1000); glideTime = now;
    // At a walker's pace a frame every 8 cm is smooth, and spares the battery.
    if (!drawnEye || !moving || Math.hypot(...offsetBetween(drawnEye, glide.eye)) > .08) { drawnEye = glide.eye; canvas.dataset.shift = eyeNow().shift.map(v => v.toFixed(2)).join(); requestDraw(); }
    if (moving) glideFrame = requestAnimationFrame(glideStep); else { restingSince = Date.now(); renderNote(); }
  }
  function endGlide() { cancelAnimationFrame(glideFrame); glideFrame = 0; glide.reset(); drawnEye = null; delete canvas.dataset.shift; }
  setInterval(() => {
    if (!isOpen() || !current || !glide.eye && !walking.following || document.hidden || photo.active()) return;
    const settled = walking.following && glide.settle(Date.now());
    if (settled) glideTo(settled);
    if (!glide.eye) return;
    if (glide.moving) { renderNote(); return; }
    if (Date.now() - restingSince > REST && eyeNow().away > (skyline() || cameraOn() ? OUTLINE_REACH : REST_STEP)) walking.rebuild(glide.eye);
  }, 1000);
  const walking = new WalkingView({
    resolveArea, onPosition, step: REBUILD_STEP,
    onFix: (at, accuracy) => { const smooth = glide.fix(at, accuracy, Date.now()); glideTo(smooth); return smooth; },
    async build(area, at, options) {
      if (!area.online || !(walking.following || glide.eye) || !nearShown(at)) return computeWalkingView(area, at, options);
      // The view shown first gets its land cover and lake colours: starting
      // over at every step, no view would ever have them.
      await current.cover;
      options.signal.throwIfAborted();
      return computeWalkingView(area, at, { ...options, knownLakes: current?.surface.metrics.landCover?.lakeTable ?? [] });
    },
    onFollowing: following => {
      shownIssue = null; glide.clearFix(); if (!following) { glide.stop(); restingSince = Date.now(); } $('mountain-follow').setAttribute('aria-pressed', String(following)); $('mountain-follow').querySelector('span').textContent = following ? 'GPS on' : 'GPS'; },
    onStatus: s => {
      if (['accuracy', 'outside'].includes(s.kind)) { if (s === shownIssue) return; shownIssue = s; }
      else if (s.kind === 'ready') shownIssue = null;
      if (silent(s)) {
        if (['building', 'locating', 'labelling'].includes(canvas.dataset.state)) $('mountain-busy').hidden = true;
        readyStatus = null; canvas.dataset.state = s.kind; return;
      }
      readyStatus = s.kind === 'ready' ? s : null;
      status(readyStatus && namesPending() ? { kind: 'labelling', message: 'Adding names…' } : s);
    },
    onView: (data, at, area) => showView(data, at, area),
  });
  const highestPeak = labels => labels.filter(f => f.skyline && terrainFeatureGroup(f) === 'peaks' && f.distance > 150 && Number.isFinite(f.elevation)).sort((a, b) => b.elevation - a.elevation)[0];
  function showView(data, at, area) {
    if (!isOpen()) return;
    const first = !current, near = nearShown(data.surface.place);
    // Walking on: the previous labels (tens of metres away) stay until this
    // view's own are computed.
    if (current !== data) current?.cancelCover?.();
    if (near && current !== data) {
      if (!data.labels.length) { data.labels = current.labels; data.labelLift = current.labelLift; data.labelEye = current.labelEye; }
      data.earlierDrapes = { ...current.earlierDrapes, ...current.drapes };
      // Land cover that could not be loaded this time: the previous view's,
      // a few metres off.
      const before = current.surface, after = data.surface;
      if (!data.cover && !after.meshes[0].cover && before.meshes[0].cover && walkingDistance(before.coverPlace || before.place, after.place) < 100) {
        after.meshes.forEach((m, i) => { m.cover = before.meshes[i].cover; });
        after.coverPlace = before.coverPlace || before.place; after.metrics.landCover = before.metrics.landCover;
      }
    }
    $('pano-search').disabled = false;
    data.skyline ||= { lift: 0, profile: data.surface.profile };
    renderer ||= createTerrainRenderer(canvas); renderer.setMeshes(data.surface.meshes, { keepShadows: near }); renderer.setLights(nightLights(data.surface), nightBuildings(data.surface)); renderer.setStreets(streetGrids(data.surface)); current = data; place = at;
    // The eye stays where it is over the new terrain, unless that is elsewhere.
    if (glide.eye && Math.hypot(...offsetBetween(at, glide.eye)) > GLIDE_RANGE) { glide.eye = null; glide.stop(); }
    if (walking.following) glideTo(glide.position);
    if (glide.eye) canvas.dataset.shift = eyeNow().shift.map(v => v.toFixed(2)).join();
    canvas.dataset.ready = 'false'; canvas.dataset.place = JSON.stringify(at); canvas.dataset.eye = String(data.surface.eye);
    if (first && facing === null) {
      // Face the skyline's highest point, then the highest named summit on
      // the skyline when names arrive, unless the view was turned meanwhile.
      let best = 0; data.surface.profile.forEach((v, i) => { if (v > data.surface.profile[best]) best = i; }); az = best / 10;
      autoFacing = az;
    }
    loadWeather(data.surface.place, data.surface.eye, near);
    setTitle(title || area.name, true);
    viewArea = area; renderNote();
    if (!$('height-panel').hidden) heightLabel();
    if (!near) setTarget(null);
    if (selected && selected !== target?.key && !data.labels.some(f => f.key === selected)) select(null);
    queueLabels(data, area);
    // Land cover still downloading: slope colours until it arrives.
    data.cover?.then(result => {
      if (current !== data || !renderer || !result?.cover) return;
      data.surface.meshes.forEach((m, i) => { m.cover = result.cover[i]; });
      data.surface.metrics.landCover = result.coverMetrics;
      renderer.setCover(result.cover); renderer.setLights(nightLights(data.surface), nightBuildings(data.surface)); renderer.setStreets(streetGrids(data.surface)); requestDraw();
    });
    updateGround(true);
    photo.viewChanged();
    requestDraw();
  }

  // --- Geological colours on the ground (ground(): 'cover', 'rocks' or
  // 'maps'), online, after the view; kept with the view for both styles.
  const GEOLOGY_NOTE = 'Adding geological colours…';
  let drapeJob = null;
  // fresh: the renderer's meshes were just set (they start without colours).
  function updateGround(fresh = false) {
    if (!current || !renderer) return;
    const style = ['rocks', 'maps'].includes(ground()) ? ground() : null, data = current;
    const same = drapeJob?.data === data && drapeJob.style === style, kept = style && data.drapes?.[style], earlier = style && data.earlierDrapes?.[style];
    // Unchanged, or still loading (applied on arrival).
    if (same && (!fresh || !kept)) return;
    if (!same) { drapeJob?.controller?.abort(); drapeJob = { data, style, controller: null }; }
    // While walking, the previous view's colours stay until this one's come.
    renderer.setDrape(kept || earlier || null); requestDraw();
    if (!style || kept) return;
    if (navigator.onLine === false) { if (!earlier) status({ kind: 'note', message: 'Geological colours need a connection' }); return; }
    const job = drapeJob, controller = job.controller = new AbortController();
    if (!namesPending() && !earlier) status({ kind: 'labelling', message: GEOLOGY_NOTE });
    loadGeologyDrape(data.surface, style, { signal: controller.signal })
      .then(grids => {
        (data.drapes ||= {})[style] = grids;
        if (drapeJob !== job || !renderer) return;
        renderer.setDrape(grids); requestDraw();
        if ($('mountain-progress').dataset.message === GEOLOGY_NOTE) $('mountain-busy').hidden = true;
      })
      .catch(error => {
        if (drapeJob !== job || controller.signal.aborted || earlier) return;
        status({ kind: 'note', message: `Geological colours unavailable: ${error.message}` });
      });
  }
  const cancelGround = () => { drapeJob?.controller?.abort(); drapeJob = null; };

  function renderNote() {
    if (!current || !viewArea || !place) return;
    const eye = eyeNow(), ground = Math.round(eye.elevation - lift - EYE_HEIGHT).toLocaleString();
    $('mountain-note').textContent = `${eye.place[0].toFixed(5)}, ${eye.place[1].toFixed(5)} · ${ground} m${lift ? ` · eye +${Math.round(EYE_HEIGHT + lift).toLocaleString()} m` : ''} · ${viewArea.online ? 'computed online' : `offline · ${viewArea.name}`}`;
  }

  // --- Names after the view. One job at a time: while walking, a running
  // job finishes (its labels suit the next view too) and the newest view
  // is labelled next, rather than restarting with every GPS step.
  const NEAR_LABELS = 1000;
  let labelJob = null, labelTarget = null, autoFacing = null;
  const namesPending = () => !!current && !current.labels.length && (labelJob?.data === current || labelTarget?.data === current);
  function queueLabels(data, area) { labelTarget = { data, area, lift }; if (!labelJob) runLabels(); }
  function runLabels() {
    const target = labelTarget; labelTarget = null;
    if (!target || !isOpen()) return;
    const job = labelJob = { data: target.data, controller: new AbortController() };
    job.done = computeViewLabels(target.data.surface, target.area, { signal: job.controller.signal, lift: target.lift })
      .then(({ features, profile }) => { if (labelJob === job) applyLabels(target.data, features, target.lift, profile); })
      .catch(error => {
        if (labelJob !== job || job.controller.signal.aborted || current !== target.data) return;
        status({ kind: 'note', message: `Names unavailable: ${error.message}` });
      })
      .finally(() => { if (labelJob !== job) return; labelJob = null; runLabels(); photo.viewChanged(); });
  }
  function cancelLabels() { labelJob?.controller.abort(); labelJob = null; labelTarget = null; autoFacing = null; }
  function applyLabels(source, labels, at = 0, profile = null) {
    if (!current || (current !== source && walkingDistance(current.surface.place, source.surface.place) >= NEAR_LABELS)) return;
    current.labels = labels; current.labelLift = at; current.labelEye = { place: source.surface.place, elevation: source.surface.eye + at };
    if (current === source) current.skyline = { lift: at, profile: profile ?? source.surface.profile };
    if (autoFacing !== null && az === autoFacing && !following()) { const peak = highestPeak(labels); if (peak) az = peak.az; }
    autoFacing = null;
    if (canvas.dataset.state === 'labelling' && readyStatus) status(readyStatus);
    photo.viewChanged();
    requestDraw();
  }
  $('mountain-follow').onclick = () => walking.follow();
  $('mountain-refresh').onclick = () => walking.retry();
  new ResizeObserver(requestDraw).observe(canvas);
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); status({ kind: 'error', message: 'Graphics paused by the device. Reopen the panorama.' }); });
  canvas.addEventListener('webglcontextrestored', () => { renderer?.destroy(); renderer = createTerrainRenderer(canvas); if (current) { renderer.setMeshes(current.surface.meshes); renderer.setLights(nightLights(current.surface), nightBuildings(current.surface)); renderer.setStreets(streetGrids(current.surface)); updateGround(true); } requestDraw(); });

  let facing = null, pushed = false;
  function close() {
    if (!isOpen()) return;
    stopPlay(); photoOnly = false; closing = true; resume = null; endGlide();
    try { photo.close({ quiet: true }); } finally { closing = false; }
    root.hidden = true; precipitation.update(null); walking.close(); cancelLabels(); cancelPlaces(); setTarget(null); cancelGround(); current?.cancelCover?.(); endCompass(); search?.close(); onVisibility(false);
    cancelAnimationFrame(frame); frame = 0; renderer?.destroy(); renderer = null; current = null; pointers.clear(); cancelPress(); select(null); view = null;
    showPanel(null); $('mountain-busy').hidden = true; clearTimeout(liftTimer); lifting = false;
    canvas.dataset.ready = 'false';
    if (pushed && history.state?.terraPanorama) { pushed = false; history.back(); }
    pushed = false;
  }
  // (A photo is left first: back to the camera or the panorama, if it came from there.)
  root.querySelector('[data-close]').onclick = () => { if (photo.active()) photo.leave(); else close(); };
  document.addEventListener('keydown', event => { if (event.key !== 'Escape' || !isOpen() || search?.isOpen()) return; if (photo.active()) photo.leave(); else close(); });
  // The phone's back gesture closes the panorama instead of leaving Terra.
  window.addEventListener('popstate', () => {
    if (!isOpen()) return;
    pushed = false;
    if (!photo.active()) { close(); return; }
    // A photo is left first, if it may be.
    photo.leave();
    if (isOpen()) { history.pushState({ terraPanorama: true }, ''); pushed = true; }
  });

  // Show the dialog (the phone's back gesture then closes it).
  function reveal() {
    if (isOpen()) return;
    root.hidden = false; onVisibility(true);
    if (!history.state?.terraPanorama) { history.pushState({ terraPanorama: true }, ''); pushed = true; }
  }

  const api = {
    isOpen,
    close,
    // A photo taken earlier, to line the outline up on (pano-photo.js).
    // With no panorama open, `here` ({ place, name }) is the rough place
    // offered (the map's centre). saved, keep, ended: a trip's photo's outline.
    async openPhoto(file, options = {}) {
      if (!isOpen()) {
        photoOnly = true;
        place = null; title = ''; current = null;
        setTitle('Photo'); $('mountain-note').textContent = '';
        reveal(); loadSky();
      }
      resume = null;
      const ok = await photo.start(file, options);
      if (!ok && (photoOnly || !place)) { photoOnly = false; if (isOpen()) close(); }
      return ok;
    },
    // For tests: the photo's state.
    photoState: () => photo.state(),
    redraw: () => { if (!$('time-panel').hidden) timeLabel(); renderSkyline(); renderSky(); requestDraw(); },
    // The ground's colours changed (land cover or a geological map).
    setGround: () => { renderGround(); updateGround(); },
    open(at, { title: name = '', facing: direction = null } = {}) {
      const area = resolveArea(at);
      stopPlay(); precipitation.update(null); endGlide(); walking.close(); cancelLabels(); cancelPlaces(); setTarget(null); $('pano-search').disabled = !!unlabelledNames; cancelGround(); current?.cancelCover?.(); renderer?.destroy(); renderer = null; current = null; select(null); view = null;
      place = at; title = name; facing = direction;
      az = direction ?? 0; alt = 4; fov = 70; placements = new Map();
      lift = 0; lifting = false; clearTimeout(liftTimer); viewArea = null; showPanel(null); $('mountain-height').classList.remove('raised'); markTime(); delete canvas.dataset.lift;
      canvas.dataset.ready = 'false';
      setTitle(name || 'Panorama', !!name);
      $('mountain-note').textContent = `${at[0].toFixed(5)}, ${at[1].toFixed(5)}`;
      reveal();
      canvas.focus({ preventScroll: true });
      loadSky();
      if (!area) { status({ kind: 'error', message: 'No connection, and this place is outside your offline panorama areas.' }); return; }
      status({ kind: 'building', message: area.online ? 'Downloading terrain…' : 'Reading saved terrain…' });
      walking.open(area, at);
    },
  };
  return api;
}

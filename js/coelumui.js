import { createPrecipitation, precipitationState } from './precipitation.js';
import { languageOptions, onLanguageChange, t as translate } from "./i18n.js";
import { ATMOSPHERE_DEFAULTS, atmosphereSettings } from './atmosphere.js';
import { loadForecast, atmosphereFromForecast, snowForecasts, snowLineFrom, loadCloudProfile, cloudLayersSmooth, cloudCoverPercent, cloudDrift, cloudCoverGrid, coverAt, WEATHER_ATTRIBUTION, loadSurfaceLayer, refractionSource, forecastAt, loadSeasonTemperatures, loadMarineForecast, marineAt } from './weather.js';
import { lakeIceTable, seasonStart } from './lakeice.js';
import { setWeatherRefraction } from './refraction.js';
import {detailRiseSet} from './detailriseset.js';
import { objectNight, nightMarkup, markNight } from './detailnight.js';
import { redMode, setRedMode } from './redmode.js';
import { skyglowAt, SKYGLOW_YEAR } from './skyglow.js';
import { separation, positionAngle, greatCircle, unrefractVector, separationText, positionAngleText } from './angulardistance.js';
import { storedEquipment, storeEquipment, equipmentList, equipmentMarkup, pieceNow, suggestedName, withPiece, switchable, nextPiece, inUse, typesFor } from './equipment.js';
import { FRAMING_DEFAULTS, framingSettings, framingField, framingExtent, framingText, framingOutline, framingControls } from './framing.js';
import {trajectoryCoordinates,relativeTrajectoryVector} from './skytrajectory.js';
import { loadOpenNGC, downloadOpenNGC, removeOpenNGC, openNGCCount } from './deepcatalog.js';
// The coelum explorer: two views of the same sky (a map-like chart and a
// realistic sky), search, layers, legend, time controls and a full-screen
// mode whose controls fade away while the sky is left alone.
import { MountSwitcher } from './mountswitch.js';
import { precisePositionControls } from './precisionpositions.js';
import { preventPageZoom } from './pagezoom.js';
import { mountMap } from './eventview.js';
import { skyTimeInput, parseSkyInput, formatSkyTime, skyTimeZone, validSkyZone, skyDayBounds, skyClock, skyStatusTime, SKY_CALENDARS, skyCalendar, setSkyCalendar, skyDateIsJulian, SKY_YEARS, MIN_SKY_YEAR, MAX_SKY_YEAR } from './coelumtime.js';
import { PhoneCamera, lensPanel, bindPhoneModel } from './phonecamera.js';
import { PhoneOrientation } from './phoneorientation.js';
import { declination } from './geomag.js';
import { followGuide } from './followguide.js';
import { moonEventsPanel } from './mooneventspanel.js';
import { ALMANAC_ICON, renderAlmanac, observingNightChange, almanacNight } from './almanac.js';
import { mountSkyDateWheels } from './skydatewheel.js';
import { mountTimezoneMap } from './timezonemap.js';
import tzlookup from './tzlookup.js';
import { timezoneAt } from './timezoneboundaries.js';
import { SAT_GROUPS, chosenGroups, chooseGroups, loadSatellites, onSatellites, satelliteList, satelliteStatus } from './satellites.js';
import { BRIGHT, loadComets, onComets, cometList, cometStatus } from './comets.js';
import { stepPlaybackSpeed, formatPlaybackSpeed, setSatellites, setComets, skyObjectAt, skyFrame, createSkyAnimator, skyChart, unprojectSky, rotateSky, chartRadius, objectDetails, catalogDetailCoordinates, chartLegend, placeLabels, searchSky, searchAngularField, findObject, limitTime, pointVector, unit3, dot3, esc, R, SKY_IDENTITY, DEFAULT_LAYERS, lookAt, projectVector, refractVector, refraction, horizonToJ2000, setFaintStars, faintCount, faintDepth, faintHasRadialVelocities, setMinorBodies, hasMoons, horizontalVector, diskRadius, horizonToGalactic } from './coelum.js';
import { observerOrigin, riseSet, planetOf, siderealTime, deltaT, deltaTError, season, moonsInRange, moonSpan } from './astro.js';
import { DELTA_T_SHIFTS, deltaTShift, setDeltaTShift } from './deltatshift.js';
import { searchPlaces, fetchPlace, fetchElevation, PLACE_LOOKUP_VERSION } from './lookup.js';
import { skyScene, skyPointScale, nearbySkyObjects, SKY_LAYERS, defaultSkyView, skyRadius, moonTexture } from './coelumsky.js';
import { storedHorizon, forgetHorizon, horizonAt } from './skyhorizon.js';
import { prepareTerrain, restoreTerrain, forgetTerrain, storedTerrainHorizon, terrainAppearance, terrainKey, TERRAIN_DEFAULTS } from './skyterrain.js';
import { prepareTerrainNames, prefetchTerrainNames } from './terrainnames.js';
import { terrainFeatureDetails, terrainFeatureEnabled, terrainFeatureGroup, terrainNameGroups, TERRAIN_NAME_GROUPS, TERRAIN_NAME_COLORS } from './terrainfeatures.js';
import { pickTerrainPoint, drawTerrainLens, terrainPointCoordinates, terrainLensLayout } from './terrainlens.js';
import { alignmentSearch, skylineDeclinations, referenceLines, skylineCrossings } from './alignment.js';
import { skylineChart, skylineChartAzimuth, skylineCSV } from './skylinechart.js';
import { lunarStandstill } from './archaeo.js';
import { releaseTerrainRaster, terrainStats } from './terrainraster.js';
import { TERRAIN_GEOMETRY_REVISION, EYE_HEIGHT } from './terrainmesh.js';
import { skyView as moonSystem } from './sky.js';
import { moonsView, planetMap, moonDetailProfile, moonDetailStored, downloadMoonDetail, removeMoonDetail } from './skyview.js';
import { pickLunarFeature, lunarFeatureDetails, findLunarFeature, lunarFeatureTarget, LUNAR_MIN_RADIUS, loadLunarFeatures } from './lunarfeatures.js';
import { pickMarsFeature, marsFeatureDetails, findMarsFeature, marsFeatureTarget, marsFeatureState, projectMarsFeatures, MARS_MIN_RADIUS, loadMarsFeatures } from './marsfeatures.js';

const MOON_DETAIL_NOTE = moonDetailProfile.colorWidth === 4096
  ? 'NASA LRO colour at 4096 × 2048 and elevation at 2880 × 1440 (16-bit). 9.1 MB download, kept for offline use. Smaller maps limit memory use on this device.'
  : 'NASA LRO colour at 8192 × 4096 and elevation at 5760 × 2880 (16-bit). 34.2 MB download, kept for offline use.';
const MOON_DETAIL_SAVED = moonDetailProfile.colorWidth === 4096
  ? 'High-resolution Moon stored for offline use: 4K colour and 16-bit elevation, about 3.8 km per elevation pixel at the equator. Older downloads need a connection once to load the smaller maps.'
  : 'High-resolution Moon stored for offline use: 8K colour and 16-bit elevation, about 1.9 km per elevation pixel at the equator.';

// Optional fainter stars, from AT-HYG with a Gaia DR3 extension to V12
// (tools/stars.mjs, tools/gaia-stars.mjs): downloaded when asked, kept in a
// cache that app updates leave alone; one set at a time. A set of an
// older version is forgotten. The files and the key of the cache are
// next to iMKS's page, whichever app (iMKS or Coelum) downloads them.
const appFile = (name) => new URL(`../${name}`, import.meta.url).href;
const STAR_FILES = {
  8: { url: appFile('data/stars-8.bin'), label: 'to magnitude 8', bytes: 1502000 },
  10: { url: appFile('data/stars-10.bin'), label: 'to magnitude 10', bytes: 9717044 },
  11: { url: appFile('data/stars-11.bin'), label: 'to magnitude 11', bytes: 22188744 },
  12: { url: appFile('data/stars-12.bin'), label: 'to magnitude 12', bytes: 68120296 },
};
const STAR_CACHE = 'imks-data-stars', STAR_KEY = appFile('coelum-faint-stars.bin');
let faintVariant = null, faintLoading = null, faintBytes = 0;
function loadFaintStars() {
  if (!faintLoading) faintLoading = (async () => {
    try {
      const res = await (await caches.open(STAR_CACHE)).match(STAR_KEY);
      if (!res) return;
      try {
        const data = await res.arrayBuffer();
        setFaintStars(data); faintBytes = data.byteLength;
        faintVariant = res.headers.get('x-variant');
      } catch { await removeFaintStars(); }
    } catch { /* no Cache Storage (private mode): nothing stored */ }
  })();
  return faintLoading;
}
async function downloadFaintStars(variant, progress) {
  // no-store: past the service worker, which would keep a second copy
  const res = await fetch(STAR_FILES[variant].url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  // Fetch decodes compressed responses; Content-Length can be the smaller
  // compressed transfer size. Compare decoded bytes with the catalog's size.
  const total = STAR_FILES[variant].bytes, reader = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    progress(Math.min(0.99, got / total));
  }
  if (got !== total) throw new Error('catalog download has an unexpected size');
  const data = await new Blob(parts).arrayBuffer();
  parts.length = 0;
  setFaintStars(data);
  faintVariant = variant; faintBytes = data.byteLength;
  progress(1);
  try { await (await caches.open(STAR_CACHE)).put(STAR_KEY, new Response(data, { headers: { 'x-variant': variant } })); } catch { /* kept for this session */ }
}
async function removeFaintStars() {
  try { await caches.delete(STAR_CACHE); } catch { /* nothing stored */ }
  faintVariant = null; faintBytes = 0;
  setFaintStars(null);
}

// The sky view's camera that puts the direction d at (x, y) (in units of
// the radius): Newton's method on azimuth and altitude, from the current
// ones, so a dragged point follows the finger, even across the zenith.
function solveLook(d, x, y, az, alt) {
  const err = (a, h) => { const p = projectVector(d, lookAt(a, h), true); return [p.x - x, p.y - y]; };
  for (let k = 0; k < 8; k++) {
    const e = err(az, alt);
    if (Math.hypot(e[0], e[1]) < 1e-9) break;
    const s = 1e-3, sh = alt + s > 90 ? -s : s, ea = err(az + s, alt), eh = err(az, alt + sh);
    const j = [(ea[0] - e[0]) / s, (eh[0] - e[0]) / sh, (ea[1] - e[1]) / s, (eh[1] - e[1]) / sh], det = j[0] * j[3] - j[1] * j[2];
    if (Math.abs(det) < 1e-12) break;
    let da = -(j[3] * e[0] - j[1] * e[1]) / det, dh = -(-j[2] * e[0] + j[0] * e[1]) / det;
    const m = Math.max(Math.abs(da), Math.abs(dh));
    if (m > 20) { da *= 20 / m; dh *= 20 / m; }
    az = ((az + da) % 360 + 360) % 360; alt = Math.max(-90, Math.min(90, alt + dh));
  }
  return { az, alt };
}

// The chart turns freely near the zenith, where the horizon is a circle
// around the center; further away it keeps the horizon level, with the
// zenith up or, once tilted past it, down (side 1 or −1), so it never flips
// over during a gesture. It turns about the direction under the finger
// (axis, in camera coordinates; the center for keys and flights), so the
// grabbed point stays there; the angle comes from a few secant steps. When
// no such turn levels it (a high star held near the edge), the view then
// rolls about its center: the horizon wins over the finger.
const smooth = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const zenithSide = (r) => (Math.hypot(r[2], r[5]) < 0.05 ? 0 : r[5] >= 0 ? 1 : -1);
function turnAbout(r, u, t) {
  const c = Math.cos(t), s = Math.sin(t), k = 1 - c;
  const q = [c + u[0] * u[0] * k, u[0] * u[1] * k - u[2] * s, u[0] * u[2] * k + u[1] * s, u[1] * u[0] * k + u[2] * s, c + u[1] * u[1] * k, u[1] * u[2] * k - u[0] * s, u[2] * u[0] * k - u[1] * s, u[2] * u[1] * k + u[0] * s, c + u[2] * u[2] * k];
  return [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => q[3 * i] * r[j] + q[3 * i + 1] * r[3 + j] + q[3 * i + 2] * r[6 + j]));
}
function levelChart(r, side, axis = null, t0 = null) {
  if (!side) return r;
  const tilt = (m) => Math.atan2(side * m[2], side * m[5]), free = (m) => smooth(50, 80, Math.abs(Math.asin(Math.max(-1, Math.min(1, m[8])))) / R);
  t0 ??= tilt(r);
  const miss = (m) => tilt(m) - free(m) * t0;
  // About the finger, only small turns: a large one would swing the view
  // away; then the view rolls about its center instead, from where it was.
  const limit = axis ? 0.35 : Infinity;
  let a = 0, fa = miss(r), b = Math.max(-limit, Math.min(limit, -fa)), best = r, bestMiss = Math.abs(fa);
  for (let k = 0; k < 8 && Math.abs(fa) > 1e-7; k++) {
    const m = turnAbout(r, axis || [0, 0, 1], b), fb = miss(m);
    if (Math.abs(fb) < bestMiss) { best = m; bestMiss = Math.abs(fb); }
    if (Math.abs(fb - fa) < 1e-12) break;
    [a, fa, b] = [b, fb, Math.max(-limit, Math.min(limit, b - fb * (b - a) / (fb - fa)))];
  }
  return axis && bestMiss > 1e-4 ? levelChart(r, side, null, t0) : best;
}

const orientationSupported = () => typeof window !== 'undefined' && 'DeviceOrientationEvent' in window && matchMedia('(any-pointer: coarse)').matches;

export const icon = (d, extra = '') => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}${extra}</svg>`;
const ICONS = {
  search: icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>'),
  chart: icon('<circle cx="12" cy="12" r="9"/><path d="M7 15l4-6 3 4 3-5"/><circle cx="7" cy="15" r=".6" fill="currentColor"/><circle cx="11" cy="9" r=".6" fill="currentColor"/><circle cx="14" cy="13" r=".6" fill="currentColor"/><circle cx="17" cy="8" r=".6" fill="currentColor"/>'),
  sky: icon('<path d="M2 19l5.5-6.5 3.5 4 3-3 8 5.5"/><path d="M2 19h20"/><path d="M16.5 4.5a3.2 3.2 0 1 0 3 4.6 2.6 2.6 0 0 1-3-4.6z"/><path d="M7 5.5v2M6 6.5h2"/>'),
  expand: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  shrink: icon('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  plus: icon('<path d="M12 5v14M5 12h14"/>'),
  minus: icon('<path d="M5 12h14"/>'),
  layers: icon('<path d="M12 3 2.5 8 12 13l9.5-5z"/><path d="m2.5 12.5 9.5 5 9.5-5"/><path d="m2.5 16.5 9.5 5 9.5-5"/>'),
  legend: icon('<circle cx="5" cy="6" r="1.6"/><path d="M10 6h10"/><path d="M3.4 12h3.2"/><path d="M10 12h10"/><rect x="3.4" y="16.4" width="3.2" height="3.2"/><path d="M10 18h10"/>'),
  play: icon('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
  globe: icon('<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>'),
  keyboard: icon('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M8 15h8"/>'),
  clock: icon('<circle cx="12" cy="12" r="8.5"/><path d="M12 6.5V12l3.5 2"/>'),
  pause: icon('<path d="M8 5v14M16 5v14" stroke-width="3.2"/>'),
  back: icon('<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3 3.5V8h4.5"/><path d="M12 8v4l2.5 2"/>'),
  forward: icon('<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M21 3.5V8h-4.5"/><path d="M12 8v4l2.5 2"/>'),
  reverse: icon('<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>'),
  reset: icon('<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>'),
  close: icon('<path d="M6 6l12 12M18 6 6 18"/>'),
  orient: icon('<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M10.5 18.5h3"/><path d="M12 6.5l2 4.5h-4z" fill="currentColor"/>'),
  lock: icon('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.3" fill="currentColor"/>'),
  unlock: icon('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.8"/><circle cx="12" cy="15.5" r="1.3" fill="currentColor"/>'),
};
const LAYERS = [
  ['ground', 'Ground', 'chart sky'], ['atmosphere', 'Atmosphere', 'sky'], ['milkyway', 'Milky Way', 'chart sky'],
  ['constellations', 'Constellations', 'chart sky'], ['boundaries', 'Boundaries', 'chart sky'], ['ecliptic', 'Ecliptic', 'chart sky'],
  ['horizontal', 'Alt / Az grid', 'chart sky'], ['equatorial', 'RA / Dec grid', 'chart sky'], ['galactic', 'Galactic l / b grid', 'chart sky'], ['deep', 'Deep sky', 'chart sky'], ['minor', 'Minor planets', 'chart sky'], ['comets', 'Bright comets', 'chart sky'], ['satellites', 'Satellites', 'chart sky'], ['framing', 'Framing', 'chart sky'], ['labels', 'Labels', 'chart sky'], ['peakNames', 'Peaks', 'sky'],
];
// Layer controls use the approved 24-unit drawings at the rail’s 22 px size.
const gridIcon = (label, tilt) => icon(`<g transform="translate(-0.5 4.5) scale(0.76)" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><g transform="rotate(${tilt} 12 12)"><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 6.5q7 4 14 0M5 17.5q7-4 14 0"/></g></g><text x="25" y="5.5" text-anchor="end" fill="currentColor" stroke="none" font-family="system-ui, sans-serif" font-size="8.5" font-weight="700">${label}</text>`);
export const LAYER_ICONS = {
  ground: icon('<path d="M3 14h18M5 18h14"/>'),
  terrain: icon('<path d="m2 18 6-10 4 6 3-4 7 8H2Z"/>'),
  atmosphere: icon('<path d="M3 19h18M4 15a8 8 0 0 1 16 0M7 15a5 5 0 0 1 10 0"/>'),
  atmosphereClouds: icon('<path d="M3 21h18M4 17a8 8 0 0 1 5.5-7.6M7 17a5 5 0 0 1 2.6-4.4"/><path d="M12.5 13h7a2.5 2.5 0 0 0 .2-5 3.6 3.6 0 0 0-6.9-.6 2.8 2.8 0 0 0-.3 5.6Z"/>'),
  atmosphereOff: icon('<path d="M3 19h18M4 15a8 8 0 0 1 16 0M7 15a5 5 0 0 1 10 0" stroke-dasharray="2 2.5"/><path d="m4 4 16 16"/>'),
  milkyway: icon('<g fill="currentColor" stroke="none"><circle cx="4" cy="20" r="0.8"/><circle cx="7" cy="20" r="0.65"/><circle cx="5" cy="16" r="1"/><circle cx="8" cy="17" r="0.85"/><circle cx="8" cy="13" r="1.1"/><circle cx="11" cy="15" r="0.7"/><circle cx="11" cy="11" r="1.1"/><circle cx="14" cy="12" r="0.85"/><circle cx="14" cy="8" r="1.1"/><circle cx="17" cy="9" r="0.9"/><circle cx="16" cy="5" r="0.8"/><circle cx="19" cy="6" r="0.75"/><circle cx="20" cy="3" r="0.65"/></g><path d="M4 5v4M2 7h4M20 16v4M18 18h4" stroke-width="1.4"/>'),
  constellations: icon('<path d="M13.755 8.450 L13.897 3.500 L17.491 5.471 L13.755 8.450 L8.982 10.172 L6.509 20.500 L11.119 18.905 L13.755 8.450" stroke-width="1.15"/><circle cx="13.755241445928794" cy="8.450244173188208" r="1.05" fill="currentColor" stroke="none"/><circle cx="13.89700424885961" cy="3.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="17.49112298124157" cy="5.470524749194598" r="1.55" fill="currentColor" stroke="none"/><circle cx="8.981994998729107" cy="10.172223208699972" r="1.05" fill="currentColor" stroke="none"/><circle cx="6.50887701875843" cy="20.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="11.118642905905341" cy="18.90516538031108" r="1.05" fill="currentColor" stroke="none"/>'),
  boundaries: icon('<path d="M4 4h9v4h7v12H8v-5H4Z" stroke-dasharray="3 3"/>'),
  ecliptic: icon('<ellipse cx="12" cy="12" rx="10" ry="5" transform="rotate(-28 12 12)"/><circle cx="12" cy="12" r="2"/>'),
  deep: icon('<g transform="rotate(-17 12 12)"><path d="M13.153 11.566 L13.731 11.518 L14.055 11.607 L14.303 11.746 L14.642 12.145 L14.726 12.376 L14.761 12.733 L14.618 13.356 L14.294 13.925 L13.773 14.507 L13.058 15.064 L12.356 15.467 L11.553 15.809 L10.668 16.073 L9.964 16.209 L8.994 16.294 L8.258 16.279 L7.531 16.193 L6.599 15.96 L5.54 15.475 L4.986 15.083 L4.66 14.78 L4.243 14.266 L4.019 13.887 L3.716 13.046 L3.625 12.354 L3.634 11.868 L3.827 10.849 L4.258 9.79 L4.906 8.712 L4.142 9.776 L3.624 10.85 L3.35 11.902 L3.304 12.412 L3.344 13.145 L3.594 14.051 L3.798 14.467 L4.196 15.038 L4.693 15.54 L5.075 15.833 L6.176 16.414 L7.437 16.771 L8.791 16.901 L10.172 16.815 L11.516 16.533 L12.279 16.28 L13.224 15.859 L13.865 15.492 L14.614 14.948 L15.227 14.362 L15.591 13.907 L15.945 13.296 L16.146 12.7 L16.197 12.137 L16.106 11.623 L15.884 11.174 L15.446 10.721 L14.99 10.457 L14.322 10.26 L13.739 10.213 L12.989 10.293Z" fill="currentColor" stroke="none"/><path d="M10.847 12.434 L10.269 12.482 L9.945 12.393 L9.697 12.254 L9.358 11.855 L9.274 11.624 L9.239 11.267 L9.382 10.644 L9.706 10.075 L10.227 9.493 L10.942 8.936 L11.644 8.533 L12.447 8.191 L13.332 7.927 L14.036 7.791 L15.006 7.706 L15.742 7.721 L16.469 7.807 L17.401 8.04 L18.46 8.525 L19.014 8.917 L19.34 9.22 L19.757 9.734 L19.981 10.113 L20.284 10.954 L20.375 11.646 L20.366 12.132 L20.173 13.151 L19.742 14.21 L19.094 15.288 L19.858 14.224 L20.376 13.15 L20.65 12.098 L20.696 11.588 L20.656 10.855 L20.406 9.949 L20.202 9.533 L19.804 8.962 L19.307 8.46 L18.925 8.167 L17.824 7.586 L16.563 7.229 L15.209 7.099 L13.828 7.185 L12.484 7.467 L11.721 7.72 L10.776 8.141 L10.135 8.508 L9.386 9.052 L8.773 9.638 L8.409 10.093 L8.055 10.704 L7.854 11.3 L7.803 11.863 L7.894 12.377 L8.116 12.826 L8.554 13.279 L9.01 13.543 L9.678 13.74 L10.261 13.787 L11.011 13.707Z" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="2.7" ry="1.9" transform="rotate(-18.3 12 12)" fill="currentColor" stroke="none"/></g>'),
  minor: icon('<path d="M2.6 7.7C1.7 6.4 2.4 5.1 3.5 4.6L4.7 4.2C5.4 4.1 6.1 4.9 7.1 4.8L9.4 4.1C10.1 3.9 10.9 5 11.7 5.5L14.4 7.7C16.2 8.7 17.7 9 19.6 10.3 20.5 10.9 20.8 11.9 21.2 12.7L21.4 15.6 21.8 16.8C21 17.9 20.3 18.9 18.9 19.4L17.6 19.6 16.5 18.8C14.7 19.1 13.7 17.7 12.4 18.1L10 17.8C9 17.5 8.5 16.9 8.4 15.8L6.9 15C5.3 14.8 5.3 13.9 5 12.8L4.2 11.1C3.6 9.9 3.1 9.2 2.6 7.7Z" fill="currentColor" fill-opacity=".1" stroke-width="1.5"/><path d="M4.3 8.2 7 9.3 9 8.7M17.7 11.9 18.6 14.3 18 16.9" stroke-width="1.05"/>'),
  satellites: icon('<g transform="rotate(-35 12 12)"><rect x="9" y="8" width="6" height="8" rx="1"/><path d="M3 9h6v6H3ZM15 9h6v6h-6M12 8V4m-2 0h4M12 16v4"/></g>'),
  // Lucide CaseSensitive and Settings (ISC); see data/lucide-LICENSE.txt.
  labels: icon('<path d="m2 16 4.039-9.69a.5.5 0 0 1 .923 0L11 16"/><path d="M22 9v7"/><path d="M3.304 13h6.392"/><circle cx="18.5" cy="12.5" r="3.5"/>'),
  peakNames: icon('<path d="m2 21 7-10 5 7 3-5 5 8H2Z"/><circle cx="9" cy="11" r="2.7" fill="currentColor" stroke="none"/><text x="12" y="6" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui, sans-serif" font-size="7.5" font-weight="600">Mont</text>'),
  peakPositions: icon('<path d="m2 21 7-10 5 7 3-5 5 8H2Z"/><circle cx="9" cy="11" r="2.7" fill="currentColor" stroke="none"/>'),
  peaksOff: icon('<path d="m2 21 7-10 5 7 3-5 5 8H2Z"/>'),
  horizontal: gridIcon('AZ', 0),
  equatorial: gridIcon('EQ', -25),
  galactic: gridIcon('GA', -60),
  comets: icon('<circle cx="7.5" cy="16.5" r="3.5" fill="currentColor" stroke="none"/><path d="M7.5 10.5 18 3M11 13 21 4M13.5 16.5 21 10"/>'),
  framing: icon('<path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4"/><circle cx="12" cy="12" r="4.5"/>'),
  measure: icon('<circle cx="4.5" cy="17.5" r="2.5"/><circle cx="19.5" cy="8.5" r="2.5"/><path d="M5.8 15.2C8.2 11 12 8.6 17 8.3"/>'),
  red: icon('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><path d="M14.8 13.6A3.3 3.3 0 1 1 11 9a2.7 2.7 0 0 0 3.8 4.6Z" fill="currentColor"/>'),
  configure: icon('<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>'),
};
const LAYER_COLORS = [['White', '#e6edf7'], ['Gold', '#e3b45c'], ['Red', '#ed8585'], ['Green', '#7fbf8f'], ['Blue', '#6f95e6'], ['Violet', '#c2a0d7'], ['Cyan', '#7ccbd1']];
const CONFIGURABLE_LAYERS = ['ground', 'atmosphere', 'milkyway', 'ecliptic', 'horizontal', 'equatorial', 'galactic', 'deep', 'comets', 'satellites', 'framing', 'labels', 'peakNames'];
const MODES = { chart: 'Chart', sky: 'Sky' };
// Match the chart and Sky limits, with enough magnification for mapped
// moons; the separate planet view remains available for their systems.
const SKY_MAX = 4000000;
const TYPE_ORDER = { 'terrain feature': 'Terrain feature', 'lunar feature': 'Moon feature', 'Mars feature': 'Mars feature', star: 'Star', planet: 'Planet', moon: 'Moon', constellation: 'Constellation' };
// Search status symbols share their shapes with the key and tap/hover hints.
const searchIcon = (body) => `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const SEARCH_ICONS = {
  moon: searchIcon('<path fill="currentColor" stroke="none" d="M10 2A8 8 0 0 1 10 18A4.5 8 0 0 0 10 2Z"/>'),
  mars: searchIcon('<circle cx="8" cy="12" r="5"/><path d="m11.5 8.5 6-6M12 2h6v6"/>'),
  unlit: searchIcon('<circle cx="10" cy="10" r="4"/><path d="M10 1v2m0 14v2M1 10h2m14 0h2M3 3l2 2m10 10 2 2M3 17 17 3"/>'),
  far: searchIcon('<circle cx="10" cy="10" r="8"/><path fill="currentColor" stroke="none" d="M10 2a8 8 0 0 0 0 16Z"/>'),
  hidden: searchIcon('<path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6Z"/><circle cx="10" cy="10" r="2.5"/><path d="M2 18 18 2"/>'),
  below: searchIcon('<path d="M2 14h16M10 2v9m-4-4 4 4 4-4m-7 11h6"/>'),
};
const searchStatus = (m) => [
  ...(m.key?.startsWith('lunar:') ? [['moon', 'Moon feature']] : m.key?.startsWith('mars:') ? [['mars', 'Mars feature']] : []),
  ...(m.availability ? [[m.availability === 'not sunlit' ? 'unlit' : 'far', m.availability === 'not sunlit' ? 'Not sunlit' : m.availability === 'beyond limb' ? 'Beyond limb' : 'Far side']] : []),
  ...(m.alt < 0 ? [['below', 'Below horizon']] : []),
];
let explorers = 0;

// Ask the controlling worker, rather than guessing from old cache names.
const workerVersion = (worker) => new Promise((resolve) => {
  if (!worker) return resolve(null);
  const channel = new MessageChannel();
  const finish = (version) => { clearTimeout(timer); channel.port1.close(); resolve(version); };
  const timer = setTimeout(() => finish(null), 1500);
  channel.port1.onmessage = (event) => finish(event.data);
  worker.postMessage('version', [channel.port2]);
});
const updateReceipt = 'imks-coelum-app-update';

// The worker installs the complete new shell atomically, preserving user data
// and downloaded catalogs. An unchanged version needs no cache writes/reload.
export async function forceAppUpdate(reload = () => location.reload(), report = () => {}) {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration) throw new Error('App updates are unavailable in this browser.');
  const current = await workerVersion(navigator.serviceWorker.controller || registration.active);
  report(`Current version: ${current || 'unknown'}. Checking for updates…`);
  const response = await fetch(registration.active?.scriptURL || registration.installing?.scriptURL, { cache: 'no-store' });
  if (!response.ok) throw new Error('Cannot check for updates. Try again when online.');
  const source = await response.text();
  // The shared worker derives its cache name from its registration scope
  // and its VERSION (stamped by tools/stamp-apps.mjs; older workers wrote
  // the number into CACHE itself).
  const build = (/^const VERSION = 'v(\d+)'/m.exec(source) || /const CACHE = `\$\{APP\}-v(\d+)`/.exec(source))?.[1];
  if (!build || !current) throw new Error('Cannot determine the app version. Try again when online.');
  const prefix = new URL(registration.scope).pathname.endsWith('/coelum/') ? 'coelum-v' : 'imks-v';
  const latest = prefix + build;
  if (latest === current) {
    report(`Current version: ${current}. Up to date; no update required.`);
    return;
  }
  report(`Current version: ${current}. Update required: ${latest}. Downloading…`);
  // Keep the result across a reload, including hosts that reload on activation.
  try { sessionStorage.setItem(updateReceipt, JSON.stringify({ current, latest })); } catch { /* private mode */ }
  try {
    await registration.update();
    const worker = registration.installing || registration.waiting;
    if (worker && worker.state !== 'activated') await new Promise((resolve, reject) => {
      const finish = (error) => {
        clearTimeout(timer); worker.removeEventListener('statechange', check);
        if (error) reject(error); else resolve();
      };
      const check = () => {
        if (worker.state === 'activated') finish();
        else if (worker.state === 'redundant') finish(new Error('App update failed.'));
      };
      const timer = setTimeout(() => finish(new Error('App update timed out.')), 60000);
      worker.addEventListener('statechange', check); check();
    });
    const installed = await workerVersion(registration.active);
    if (installed !== latest) throw new Error('App update did not install. Try again when online.');
    report(`Updated from ${current}. New version: ${installed}. Restarting…`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    reload();
  } catch (error) {
    try { sessionStorage.removeItem(updateReceipt); } catch { /* private mode */ }
    throw error;
  }
}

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
  const sigma = (k) => (k ? `${k > 0 ? '+' : '−'}${Math.abs(k) === 1 ? '' : Math.abs(k)}σ` : '');
  const layerSwitch = key => `<div class="coelum-switches coelum-layer-visibility"><label><input type="checkbox" role="switch" data-layer="${key}"><span>Show ${LAYERS.find(layer => layer[0] === key)[1].toLowerCase()}</span></label></div>`;
  const colorChoices = (key, label = 'Colour') => `<fieldset class="coelum-colors"><legend>${label}</legend>${LAYER_COLORS.map(([name, color]) => `<label title="${name}" style="--swatch:${color}"><input type="radio" name="${id}-${key}-color" data-layer-color="${key}" value="${color}" aria-label="${name}"><span></span></label>`).join('')}</fieldset>`;
  const settingsSections = [
    ['calendar', 'Date and time', 'chart sky', `<div class="coelum-selects"><label>Calendar <select data-calendar>${Object.entries(SKY_CALENDARS).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select></label>
        <label>ΔT (TT − UT) <select data-delta-t>${DELTA_T_SHIFTS.map((k) => `<option value="${k}">${k ? `Model ${sigma(k)}` : 'Model'}</option>`).join('')}</select></label></div>
        <p class="coelum-panel-note">Historical sources and most ephemerides date events before 15 October 1582 in the Julian calendar; years are astronomical (0 = 1 BCE).</p>
        <p class="coelum-panel-note" data-delta-t-note></p>
        <p class="coelum-panel-note">ΔT, the difference between uniform time and the Earth’s rotation, comes from historical eclipses back to 720 BCE (Morrison, Stephenson, Hohenkerk and Zawilski 2021) and, before them, from the mean slowing of the Earth by the tides: its uncertainty grows to hours over the millennia. Times are universal time, the Earth’s rotation, so at a given time the stars stay put while the Moon moves along its orbit by about its own width for each hour of ΔT; every event comes earlier or later by the change, and an ancient eclipse is seen elsewhere on Earth. Rising and setting azimuths barely depend on it. Shifting it by its uncertainty shows how much a result does.</p>`],
    ['ground', 'Horizon', 'chart sky', `${layerSwitch('ground')}<div class="coelum-selects"><label>Horizon <select data-horizon aria-label="Horizon"><option value="flat">Flat</option><option value="terrain">Local terrain</option></select></label></div><p class="coelum-panel-note coelum-terrain-note"></p>        <div class="coelum-selects"><label>Appearance <select data-terrain-setting="style"><option value="landcover">Land cover colours</option><option value="natural">Muted earth</option><option value="paper">Pale relief</option></select></label></div>
        <div class="coelum-switches"><label><input type="checkbox" role="switch" data-terrain-setting="waterColor"><span>Blue water</span></label><label><input type="checkbox" role="switch" data-terrain-setting="shadows"><span>Terrain shadows</span></label><label><input type="checkbox" role="switch" data-terrain-setting="shadowSync"><span>Shadows in sync</span></label><label><input type="checkbox" role="switch" data-terrain-setting="outlines"><span>Ridge outlines</span></label></div>
        <div class="coelum-terrain-exposure"><label>Daylight exposure <output data-terrain-output="exposure"></output><input type="range" min="-2" max="2" step="0.1" data-terrain-setting="exposure"></label><label>Night exposure <output data-terrain-output="nightExposure"></output><input type="range" min="-2" max="2" step="0.1" data-terrain-setting="nightExposure"></label></div>
        <p class="coelum-panel-note">Peak names identify visible summits from OpenStreetMap and GeoNames, placed on the terrain model’s summit nearest to each catalogued point; tap a summit or its name for elevation and distance. Coverage varies. Land cover colours come from ESA WorldCover; muted earth colours by slope only. While time runs, shadows normally catch up a moment later to keep the motion smooth; in sync, they are redrawn with every frame, at a lower frame rate on phones.</p>
        <p class="coelum-panel-note">The centre keeps the recommended brightness, including visible moonlight. Night exposure is used automatically after twilight. These options affect local terrain and are saved on this device.</p>
`],
    ['atmosphere', 'Atmosphere', 'sky', `${layerSwitch('atmosphere')}<div class="coelum-switches"><label><input type="checkbox" role="switch" data-clouds-shown><span>Show clouds (from the forecast)</span></label></div><p class="coelum-panel-note">Stars fade with twilight, moonlight and toward the horizon. Positions include refraction. Pressure and temperature set refraction. Humidity swells aerosols, softening distant mountains and broadening the Moon’s glow. Sky and mountain haze use physical Rayleigh and aerosol scattering, with ozone absorption and an approximate second scattering order. Clouds come only from the weather forecast. Without them the sky is clear: standard clear air, with pressure from the elevation and no fog, rain or snow.</p>
        <div class="coelum-switches"><label><input type="checkbox" role="switch" data-atmosphere-forecast><span>From the weather forecast</span></label></div>
        <p class="coelum-panel-note" data-atmosphere-forecast-note></p><div class="coelum-selects">
        <label>Pressure (hPa) <input type="number" min="0" max="1100" step="1" placeholder="Auto from elevation" data-atmosphere-setting="pressure"></label>
        <label>Temperature (°C) <input type="number" min="-80" max="60" step="1" data-atmosphere-setting="temperature"></label></div>
        <div class="coelum-terrain-exposure">${[['humidity', 'Relative humidity', 0, 100, 1], ['aerosol', 'Aerosol haze', 0, 5, 0.1]].map(([key, label, min, max, step]) => `<label>${label} <input type="range" min="${min}" max="${max}" step="${step}" data-atmosphere-setting="${key}"><output data-atmosphere-output="${key}"></output></label>`).join('')}</div>
        <div class="coelum-switches"><label><input type="checkbox" role="switch" data-pollution-auto><span>Light pollution of the place</span></label></div><p class="coelum-panel-note" data-pollution-note hidden></p>
        <div class="coelum-terrain-exposure"><label>Light pollution <input type="range" min="0" max="9" step="0.1" data-atmosphere-setting="lightPollution"><output data-atmosphere-output="lightPollution"></output></label></div>
        <p class="coelum-panel-note">From the weather forecast, pressure, temperature, humidity and haze follow the forecast for the place and the chart’s hour (Open-Meteo; haze from the Copernicus CAMS aerosol optical depth), from yesterday to 7 days ahead; at other times, and offline without a saved forecast, the values set here apply. The forecast’s cloud layers are drawn too (their heights, cover and kinds are forecast, the shapes only plausible), hiding the stars behind them and dimming the terrain’s light; with local terrain, snow lies above the snow line of the places around. Leave pressure empty to follow elevation. Aerosol haze: 0 pristine, 1 clear, 5 hazy. Light pollution: 0 dark sky, 9 inner city. Applies to Sky; rise and set calculations use standard refraction.</p>`],
    ['milkyway', 'Milky Way', 'chart sky', `${layerSwitch('milkyway')}<div class="coelum-selects"><label data-modes="chart">Stars to magnitude <select data-limit>${[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option value="${n}" ${n === 6 ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div><div class="coelum-downloads coelum-star-downloads"><h3>Fainter stars</h3><p class="coelum-panel-note coelum-faint-note"></p>
          <div class="coelum-catalog-choices" role="radiogroup" aria-label="Downloaded star catalog">${Object.keys(STAR_FILES).map((k) => `<label><span><input type="radio" name="${id}-catalog" value="${k}" data-download="${k}"> ${k}</span><small data-catalog-space="${k}"></small></label>`).join('')}</div><label class="coelum-catalog-select">Magnitude limit <select data-catalog-select><option value="" disabled>Choose a catalog</option>${Object.keys(STAR_FILES).map((k) => `<option value="${k}">${k}</option>`).join('')}</select></label><button type="button" class="coelum-chip" data-download="refresh" hidden>Update star motions</button> <button type="button" class="coelum-chip" data-download="remove">Remove</button></div><div class="coelum-downloads"><h3>Moon detail</h3><p class="coelum-panel-note" data-moon-detail-note>${MOON_DETAIL_NOTE}</p><button type="button" class="coelum-chip" data-moon-detail="download">Download high resolution</button> <button type="button" class="coelum-chip" data-moon-detail="remove" hidden>Remove download</button></div>`],
    ['constellations', 'Constellations', 'chart sky', `${layerSwitch('constellations')}`],
    ['boundaries', 'Constellation boundaries', 'chart sky', `${layerSwitch('boundaries')}`],
    ['ecliptic', 'Ecliptic', 'chart sky', `${layerSwitch('ecliptic')}${colorChoices('ecliptic')}`],
    ['horizontal', 'Alt / Az grid', 'chart sky', `${layerSwitch('horizontal')}${colorChoices('horizontal')}`],
    ['equatorial', 'RA / Dec grid', 'chart sky', `${layerSwitch('equatorial')}${colorChoices('equatorial')}`],
    ['galactic', 'Galactic l / b grid', 'chart sky', `${layerSwitch('galactic')}${colorChoices('galactic')}`],
    ['deep', 'Deep sky', 'chart sky', `${layerSwitch('deep')}<div class="coelum-downloads"><h3>Deep-sky catalog</h3><p class="coelum-panel-note" data-openngc-note></p><button type="button" class="coelum-chip" data-openngc="download">Download OpenNGC</button> <button type="button" class="coelum-chip" data-openngc="remove" hidden>Remove download</button></div>`],
    ['minor', 'Minor planets', 'chart sky', `${layerSwitch('minor')}`],
    ['comets', 'Bright comets', 'chart sky', `${layerSwitch('comets')}<div class="coelum-downloads"><p data-comets-now></p><p class="coelum-panel-note">Comets to about magnitude ${BRIGHT}, within reach of binoculars in a dark sky. Their brightness is a forecast, often a magnitude or two off.</p><p class="coelum-panel-note" data-comets-note></p><button type="button" class="coelum-chip" data-comets="update">Update now</button></div>`],
    ['satellites', 'Satellites', 'chart sky', `${layerSwitch('satellites')}<div class="coelum-downloads coelum-satellites"><h3>Satellites</h3>
          <div class="coelum-switches">${SAT_GROUPS.map(([g, label]) => `<label><input type="checkbox" role="switch" data-satellite-group="${g}"><span>${label}</span></label>`).join('')}</div>
          <p class="coelum-panel-note coelum-satellite-note"></p><button type="button" class="coelum-chip" data-satellites="update">Update now</button></div>`],
    ['framing', 'Framing', 'chart sky', `${layerSwitch('framing')}${framingControls()}`],
    ['labels', 'Labels', 'chart sky', `${layerSwitch('labels')}<div class="coelum-selects"><label>Text size <select data-label-size><option value="14">Normal</option><option value="17">Large</option><option value="20">Larger</option></select></label></div><div class="coelum-switches">${[['constellations', 'Constellation names'], ['stars', 'Star names'], ['solar', 'Solar system bodies'], ['satellites', 'Satellites']].map(([key, label]) => `<label><input type="checkbox" role="switch" data-label-kind="${key}"><span>${label}</span></label>`).join('')}</div>`],
    ['peakNames', 'Ground labels', 'sky', `${[['peakNames', 'Peak names'], ['cabinNames', 'Mountain cabins'], ['waterNames', 'Lakes and seas'], ['settlementNames', 'Villages and cities']].map(([key, label]) => `<div class="coelum-ground-label-option" role="group" aria-label="${label}"><div class="coelum-switches"><label><input type="checkbox" role="switch" data-terrain-setting="${key}"><span>${label}</span></label></div>${colorChoices(key)}</div>`).join('')}<p class="coelum-panel-note">Villages and cities use populated-place coordinates, not administrative areas. Water features and cabins keep their catalog positions. Coverage varies.</p><p class="coelum-panel-note" data-ground-label-note></p><button type="button" class="coelum-chip" data-terrain="names">Download ground labels</button>`],
    ['orientation', 'Phone orientation', 'chart sky', `        <div class="coelum-downloads" data-phone-options${orientationSupported() ? '' : ' hidden'}><h3>Phone orientation</h3>
          <p class="coelum-panel-note" data-orient-quality>Turn on following with the phone button. Pan to align the sky; pinch to zoom.</p>
          <div class="coelum-switches"><label><input type="checkbox" role="switch" data-orient-level><span>Keep the horizon level</span></label></div>
          <div class="coelum-selects"><label>Phone model <select data-phone-model aria-label="Phone model, for the camera's field of view"></select></label></div>
          <p class="coelum-panel-note">For accurate pointing, select a known star or planet, point the back of the phone at it, then align. This also corrects magnetic north to the sky’s geographic north. Avoid objects near the zenith.</p>
          <button type="button" class="coelum-chip" data-action="orient-align" disabled>Align with selected object</button>
        </div>
`],
  ];
  root.innerHTML = `<div class="coelum-topbar coelum-hud">
      <div class="coelum-search">${ICONS.search}<input type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="Search" aria-label="Search stars, planets, deep-sky objects and surface features" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-results"><button type="button" class="coelum-search-clear" aria-label="Clear search" title="Clear search" hidden>${ICONS.close}</button><div class="coelum-search-dropdown" hidden><ul class="coelum-results" id="${id}-results" role="listbox" aria-label="Matches" hidden></ul><div class="coelum-search-key"></div><div class="coelum-search-hint" role="status" hidden></div></div></div>
      <div class="coelum-seg" role="group" aria-label="View">${Object.entries(MODES).map(([m, label]) => `<button type="button" data-view="${m}" aria-pressed="${m === mode}" title="${m === 'chart' ? 'Map-like star chart' : 'Realistic sky'}">${ICONS[m]}<span>${label}</span></button>`).join('')}</div>
      ${options.standalone ? '' : `<button type="button" class="coelum-btn" data-action="fullscreen" aria-pressed="false" aria-label="Full screen" title="Full screen">${ICONS.expand}</button>`}
    </div>
    <div class="coelum-viewport">
      <div class="coelum-camera-actions coelum-hud"><button type="button" class="coelum-chip coelum-camera-close" data-action="camera-close" hidden>Close camera</button><button type="button" class="coelum-chip coelum-camera-lens" data-action="camera-lens" aria-pressed="false" title="Camera, field of view and calibration" hidden>Lens</button></div><canvas class="coelum-canvas" aria-hidden="true"></canvas><canvas class="coelum-precipitation" aria-hidden="true" hidden></canvas><svg class="coelum-full" viewBox="0 0 600 600" role="img" tabindex="0" aria-label="Interactive sky; drag to look around, pinch or scroll to zoom"></svg>
      <svg class="coelum-framing" hidden aria-hidden="true"><path class="coelum-framing-shade"/><path class="coelum-framing-line"/><path class="coelum-framing-line"/><text text-anchor="middle"/></svg>
      <svg class="coelum-measure" hidden aria-hidden="true"><path/><circle r="8"/><circle r="8"/><text text-anchor="middle"/></svg>
      <div class="coelum-measure-bar" role="group" aria-label="Angular distance" hidden><p translate="no" role="status"></p><button type="button" class="coelum-btn coelum-btn-small" data-action="measure-end" aria-label="Stop measuring" title="Stop measuring">${ICONS.close}</button></div>
      <div class="coelum-framing-bar" role="group" aria-label="Equipment" hidden><button type="button" class="coelum-btn coelum-btn-small" data-equipment="previous" aria-label="Previous equipment" title="Previous equipment">${icon('<path d="m15 18-6-6 6-6"/>')}</button><button type="button" class="coelum-framing-name" data-equipment="open" title="Framing"><span translate="no"></span></button><button type="button" class="coelum-btn coelum-btn-small" data-equipment="next" aria-label="Next equipment" title="Next equipment">${icon('<path d="m9 18 6-6-6-6"/>')}</button></div>
      <svg class="coelum-follow-guide" hidden role="img" aria-label="Find selected object">
        <g class="coelum-follow-marker"><circle/><path d="M0 0H18M10 -8L18 0 10 8"/></g>
        <text text-anchor="middle"></text>
      </svg>
      <div class="coelum-rail coelum-hud" role="toolbar" aria-label="View" aria-orientation="vertical">
        <button type="button" class="coelum-btn" data-action="in" aria-label="Zoom in" title="Zoom in">${ICONS.plus}</button>
        <button type="button" class="coelum-btn" data-action="out" aria-label="Zoom out" title="Zoom out">${ICONS.minus}</button>
        <button type="button" class="coelum-btn" data-action="lock" aria-pressed="false" aria-label="Lock the selected object in place" title="Lock the selected object in place">${ICONS.unlock}</button>
        <button type="button" class="coelum-btn coelum-btn-text coelum-mount" data-action="mount" aria-pressed="false" aria-label="Equatorial mount" title="Alt-az: the horizon level (tap for equatorial)">AZ</button>
        <span class="coelum-rail-gap" aria-hidden="true"></span>
        ${extra.map((p) => `<button type="button" class="coelum-btn" data-action="${p.key}" aria-expanded="false" aria-controls="${id}-${p.key}" aria-label="${esc(p.label)}" title="${esc(p.label)}">${p.icon}</button>`).join('')}
        <button type="button" class="coelum-btn" data-action="layers" aria-expanded="false" aria-controls="${id}-layerbar" aria-label="Layers" title="Layers · Hold to configure">${ICONS.layers}</button>
        <button type="button" class="coelum-btn" data-action="legend" data-modes="chart" aria-expanded="false" aria-controls="${id}-legend" aria-label="Legend" title="Legend">${ICONS.legend}</button>
      </div>
      <div class="coelum-layerbar coelum-hud" id="${id}-layerbar" role="group" aria-label="Sky layers" hidden>
        <button type="button" class="coelum-btn coelum-layer-scroll" data-scroll-layers="-1" aria-label="Scroll layers left" title="Scroll layers left" hidden>${icon('<path d="m15 18-6-6 6-6"/>')}</button>
        <div class="coelum-layer-toggles">${options.standalone ? `<button type="button" class="coelum-btn" data-action="red-mode" aria-label="Red night mode" title="Red night mode" aria-pressed="${redMode()}">${LAYER_ICONS.red}</button>` : ''}<button type="button" class="coelum-btn" data-action="measure" aria-label="Angular distance" title="Angular distance" aria-pressed="false">${LAYER_ICONS.measure}</button>${LAYERS.map(([key, label, modes]) => `<button type="button" class="coelum-btn" data-toggle-layer="${key}" data-modes="${modes}" aria-label="${label}" title="${label}${CONFIGURABLE_LAYERS.includes(key) ? ' · Hold to configure' : ''}" aria-pressed="false">${LAYER_ICONS[key]}</button>`).join('')}
        <button type="button" class="coelum-btn" data-action="configure-layers" aria-label="Configuration" title="Configuration" aria-expanded="false" aria-controls="${id}-layers">${LAYER_ICONS.configure}</button>
        </div>
        <button type="button" class="coelum-btn coelum-layer-scroll" data-scroll-layers="1" aria-label="Scroll layers right" title="Scroll layers right" hidden>${icon('<path d="m9 6 6 6-6 6"/>')}</button>
      </div>
      <div class="coelum-panel coelum-toolbar" id="${id}-layers" role="group" aria-label="Configuration" hidden>
        <div class="coelum-panel-head"><h3>Configuration</h3><button type="button" class="coelum-btn coelum-btn-small" data-action="close-panel" aria-label="Close configuration">${ICONS.close}</button></div>
        <div class="coelum-selects"><label>Language <select data-language aria-label="Language">${languageOptions()}</select></label></div>
        ${settingsSections.map(([key, label, modes, content]) => `<details class="coelum-settings-section" data-settings-section="${key}" data-modes="${modes}"${key === 'orientation' && !orientationSupported() ? ' hidden' : ''}><summary>${label}</summary><div class="coelum-settings-content">${content}</div></details>`).join('')}
        <div class="coelum-settings-reset"><button type="button" class="coelum-chip" data-action="reset-configuration">Reset all</button><p class="coelum-panel-note">Restore default settings. Downloaded data is kept.</p></div>
      </div>
      <dialog class="coelum-panel coelum-terrain-panel coelum-topic-dialog" id="${id}-terrain" aria-labelledby="${id}-topic-title" hidden>
        <div class="coelum-panel-head"><h3 id="${id}-topic-title"></h3><button type="button" class="coelum-btn coelum-btn-small" data-action="close-panel" aria-label="Close configuration">${ICONS.close}</button></div>
        <div data-topic-content></div>
      </dialog>
      ${extra.map((p) => `<div class="coelum-panel coelum-extra" id="${id}-${p.key}" data-panel="${p.key}" role="group" aria-label="${esc(p.label)}" hidden>
        <div class="coelum-panel-head"><h3>${esc(p.label)}</h3><button type="button" class="coelum-btn coelum-btn-small" data-action="close-panel" aria-label="Close ${esc(p.label.toLowerCase())}">${ICONS.close}</button></div>
        <div class="coelum-panel-body"></div></div>`).join('')}
      <div class="coelum-panel coelum-timepanel" id="${id}-time" role="group" aria-label="Date and time" hidden>
        <div class="coelum-panel-head"><h3>Date and time</h3><button type="button" class="coelum-btn coelum-btn-small" data-action="close-panel" aria-label="Close date and time">${ICONS.close}</button></div>
        <div class="coelum-time-row"><div class="coelum-date-field"><input type="text" spellcheck="false" autocomplete="off" data-time-input aria-label="Date and time in the selected timezone" aria-controls="${id}-date-wheels" aria-expanded="false" aria-haspopup="dialog" placeholder="YYYY-MM-DD hh:mm:ss"><button type="button" class="coelum-btn coelum-date-toggle" data-time-date-mode aria-label="Use keyboard" title="Use keyboard">${ICONS.keyboard}</button></div><button type="button" class="coelum-chip" data-set-time="now">Now</button></div>
        <div class="coelum-time-options" role="group" aria-label="Time"><span>Time:</span><div class="coelum-time-choices">${[['utc', 'UTC'], ['device', 'Device'], ['location', 'Local']].map(([value, label]) => `<button type="button" data-time-zone="${value}" aria-pressed="false"${value === 'location' ? ` aria-haspopup="dialog" aria-controls="${id}-timezone"` : ''}>${value === 'location' ? '<span class="coelum-local-label">Local:</span> <span data-local-timezone></span>' : label}</button>`).join('')}</div></div>
        <div class="coelum-event-days"><div class="coelum-events-nav"><button type="button" class="coelum-btn coelum-event-day" data-time-step="-86400" aria-label="Previous day" title="Previous day">${icon('<path d="m14 6-6 6 6 6"/>')}</button><h3 class="coelum-events-head" aria-live="polite">Events of the day</h3><button type="button" class="coelum-btn coelum-event-day" data-time-step="86400" aria-label="Next day" title="Next day">${icon('<path d="m10 6 6 6-6 6"/>')}</button></div>
        <div class="coelum-events"></div></div>
      </div>
      <dialog class="coelum-date-wheels" id="${id}-date-wheels" data-time-wheels aria-label="Choose date and time" hidden></dialog>
      <dialog class="coelum-timezone-dialog" id="${id}-timezone" data-timezone-dialog aria-label="Choose local timezone" hidden></dialog>
      <div class="coelum-panel coelum-placepanel" id="${id}-place" role="group" aria-label="Place" hidden>
        <div class="coelum-panel-head"><h3>Place</h3><button type="button" class="coelum-btn coelum-btn-small" data-action="close-panel" aria-label="Close place">${ICONS.close}</button></div>
        <form class="coelum-place-form"><div class="coelum-place-field"><input type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="City, or latitude, longitude" aria-label="Search places"><button type="button" class="coelum-btn coelum-place-map" data-place="map" aria-label="Choose on map" title="Choose on map" aria-haspopup="dialog" aria-controls="${id}-map">${ICONS.globe}</button></div></form>
        <div class="coelum-place-results" role="list"></div>
        <p class="coelum-panel-note coelum-place-status" role="status" aria-live="polite"></p>
        <label class="coelum-time-zone" data-place-elevation-row><span>Ground elevation (m)</span><span class="coelum-location-zone-controls"><input type="number" inputmode="decimal" step="any" min="-500" max="9000" data-place-elevation aria-label="Ground elevation in metres"><button type="button" class="coelum-chip" data-reset-place-elevation>Automatic</button></span></label>
        <div class="coelum-chips"><button type="button" class="coelum-chip" data-place="here">Current location</button>${options.standalone ? '' : '<button type="button" class="coelum-chip" data-place="original">Original place</button>'}<button type="button" class="coelum-chip" data-place="geocentric">Earth center</button><button type="button" class="coelum-chip" data-place="barycentric">Sun</button></div><p class="coelum-panel-note">Earth center gives geocentric coordinates. Sun uses the solar system barycenter, giving barycentric coordinates, close to heliocentric. These views have no ground or atmosphere.</p>
      </div>
      <dialog class="coelum-panel coelum-map-panel" id="${id}-map" aria-label="Choose a place on the map" hidden>
        <div class="coelum-panel-head"><h3>Choose on map</h3><button type="button" class="coelum-btn coelum-btn-small" data-action="close-panel" aria-label="Close map">${ICONS.close}</button></div>
        <div class="coelum-map-body"></div>
      </dialog>
      <div class="coelum-moonsview" role="group" aria-label="Moons" hidden>
        <div class="sky-stage coelum-moons-stage"></div>
        <div class="coelum-moons-head"><div><h3 class="coelum-moons-title">Moons</h3><p class="coelum-moons-data"></p></div><button type="button" class="coelum-chip" data-action="moon-events" aria-expanded="false" aria-controls="${id}-moon-events" hidden>Events</button><button type="button" class="coelum-btn coelum-btn-small" data-action="close-moons" aria-label="Close the moons">${ICONS.close}</button></div>
        <div class="coelum-moon-events" id="${id}-moon-events" role="group" aria-label="Events of planetary moons" hidden></div>
        <div class="coelum-mars-detail" hidden></div>
        <p class="coelum-moons-note">As in a telescope (north up, east left), at the chart's time. Drag, pinch or double-tap to fit<span class="coelum-mars-tap" hidden>; zoom in and tap a surface feature for details</span><span class="coelum-moons-tap" hidden>; tap a moon to find it in the sky</span>.</p>
      </div>
      <p class="coelum-toast" role="status" aria-live="polite" hidden></p>
      <div class="coelum-panel coelum-legend" id="${id}-legend" role="group" aria-label="Legend" hidden>
        <button type="button" class="coelum-btn coelum-btn-small coelum-panel-close" data-action="close-panel" aria-label="Close legend">${ICONS.close}</button><div class="coelum-legend-body">${chartLegend()}</div>
      </div>
    </div>
    <div class="coelum-timebar coelum-hud">
      <label class="coelum-moon-sizing" hidden>Moon sizes <select data-moon-size aria-label="Moon sizes"><option value="magnitude">By magnitude</option><option value="actual">Actual size</option></select></label>
      <div class="coelum-clock"><p class="coelum-status" aria-live="polite"><span class="coelum-status-main"><button type="button" class="coelum-link" data-action="time" aria-expanded="false" aria-controls="${id}-time" title="Set the date and time"><b></b></button><span aria-hidden="true"> · </span><button type="button" class="coelum-link" data-action="place" aria-expanded="false" aria-controls="${id}-place" title="Choose the place"><span class="coelum-place-label"></span></button></span><span class="coelum-condition"></span></p><span class="coelum-clock-side"><output class="coelum-speed" data-speed data-rate="60" aria-live="polite" title="Simulated seconds per real second">60×</output><span class="coelum-ruler" title="Angular scale at the center of the view"><i></i><b></b></span></span></div>
      <div class="coelum-controls" role="toolbar" aria-label="Time">
        <button type="button" class="coelum-btn coelum-btn-text" data-action="back" aria-label="One hour earlier" title="One hour earlier">−1 h</button>
        <button type="button" class="coelum-btn coelum-btn-text" data-action="slower" aria-label="Decrease playback speed (about half)" title="Decrease playback speed (about half)">÷2</button>
        <button type="button" class="coelum-btn coelum-play" data-action="play" aria-pressed="false" aria-label="Play" title="Play">${ICONS.play}</button>
        <button type="button" class="coelum-btn coelum-btn-text" data-action="faster" aria-label="Increase playback speed (about double)" title="Increase playback speed (about double)">×2</button>
        <button type="button" class="coelum-btn coelum-btn-text" data-action="forward" aria-label="One hour later" title="One hour later">+1 h</button>
        <button type="button" class="coelum-btn" data-action="reverse" aria-pressed="false" aria-label="Reverse playback direction" title="Reverse playback direction">${ICONS.reverse}</button>
        <button type="button" class="coelum-btn" data-action="reset" aria-label="Back to the original time, place, view and star brightness" title="Back to the original time, place, view and star brightness · Hold to check for app updates">${ICONS.reset}</button>
        <button type="button" class="coelum-btn" data-action="orient" aria-pressed="false" aria-label="Follow the phone's orientation" title="Follow the phone's orientation · Hold for camera overlay"${orientationSupported() ? '' : ' hidden'}>${ICONS.orient}</button>
      </div>
    </div>
    <section class="coelum-detail" aria-label="Selected object" aria-live="polite"><button type="button" class="coelum-btn coelum-btn-small coelum-panel-close" data-action="deselect" aria-label="Clear selection">${ICONS.close}</button><div class="coelum-detail-body"><div data-object-heading></div><div data-object-precision hidden></div><div data-object-origin class="ephemeris-toolbar" hidden><div class="coelum-seg ephemeris-frame" role="group" aria-label="Coordinate origin"><button type="button" data-catalog-origin="topocentric" aria-pressed="true">Local</button><button type="button" data-catalog-origin="geocentric" aria-pressed="false">Geocentric</button><button type="button" data-catalog-origin="heliocentric" aria-pressed="false">Heliocentric</button></div></div><div data-object-basic><p>Tap an object or its label to see its characteristics.</p></div><div data-object-measure hidden><button type="button" class="coelum-chip" data-action="measure-from">Measure distance from here</button></div><div data-object-night hidden></div><div data-object-events hidden></div></div></section>
    <p class="sky-hint">Drag to look around · pinch or scroll to zoom · double-tap to reset the view. <span data-modes="chart">Symbol sizes are exaggerated; deep-sky symbols mark catalog positions, not naked-eye visibility.</span><span data-modes="sky">Stars, planets and the Milky Way appear as the sky darkens; with the atmosphere, positions include refraction.</span> <span data-modes="chart">Geometric positions, without refraction.</span></p>
    <details class="coelum-credit"><summary>Chart data</summary><p>Stars: <a href="https://codeberg.org/astronexus/athyg" target="_blank" rel="noopener">AT-HYG</a> v4.0 (David Nash, CC BY-SA 4.0), from Tycho-2, Hipparcos, the Yale Bright Star and Gliese catalogs, Gaia DR3 distances and proper motions, and the IAU star names; V, B−V, double and variable stars from the Hipparcos catalogue (ESA, 1997). The magnitude-12 download adds stars from <a href="https://www.cosmos.esa.int/web/gaia/dr3" target="_blank" rel="noopener">ESA Gaia DR3</a> (ESA/Gaia/DPAC), with visual magnitudes and colours estimated from Gaia photometry. Constellation figures, boundaries and Milky Way outlines: Olaf Frohn (BSD-3-Clause). Named stars: IAU / HYG. Deep-sky objects: <a href="https://github.com/mattiaverga/OpenNGC" target="_blank" rel="noopener">OpenNGC</a>, Mattia Verga (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>), converted and merged with the built-in selection. The Moon: NASA LRO. Planets: Solar System Scope (CC BY 4.0, from NASA’s missions); Saturn, its rings and the Galilean moons created by <a href="https://bjj.mmedia.is/data/planetary_maps.html" target="_blank" rel="noopener">Björn Jónsson</a> (NASA Voyager, Galileo and Cassini images). Ground labels: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL) and <a href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>). Local terrain: <a href="https://mapterhorn.com/attribution/" target="_blank" rel="noopener">Mapterhorn and its underlying elevation sources</a>. Ocean and major-lake outlines: Natural Earth, public domain (generalised 1:10 million scale); shorelines within 16 km: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL), OpenMapTiles schema, served by <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>. Terrain colours from land cover: ESA WorldCover 2021 (© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>), served by Microsoft Planetary Computer. Lake colours: contains modified Copernicus Sentinel data (2023–2025), Sentinel-2 via Microsoft Planetary Computer. The landscape models exclude buildings and trees; source detail and height datums vary. Star positions include precession, nutation and proper motion. Atmospheric settings control refraction, humid haze and light pollution. Weather forecast: Open-Meteo (CC BY 4.0), from MeteoSwiss, DWD, ECMWF and other national services; aerosols: Copernicus CAMS; clouds drawn from its layers have plausible, not forecast, shapes.</p></details>`;
  const $ = (s) => root.querySelector(s);
  root.appendChild($('.coelum-map-panel'));
  const svg = $('.coelum-full'), statusTime = $('[data-action="time"] b'), statusPlace = $('[data-action="place"]'), statusPlaceLabel = $('.coelum-place-label'), statusCondition = $('.coelum-condition'), detail = $('[data-object-basic]'), viewport = $('.coelum-viewport');
  let catalogOrigin = null;
  $('[data-object-origin]').addEventListener('click', event => {
    const button = event.target.closest('[data-catalog-origin]');
    if (!button) return;
    catalogOrigin = button.dataset.catalogOrigin;
    updateUI(true);
  });
  // The selected object through the almanac's observing night. The night
  // drawn stays until the next one is ready; only its time mark moves.
  let detailNight = null, nightChange = null;
  const nightRoot = $('[data-object-night]');
  const hideDetailNight = () => {
    nightRoot.hidden = true;
    detailNight?.controller?.abort(); detailNight = null;
  };
  const updateDetailNight = object => {
    // (a satellite passes many times a night: the Events panel lists them)
    if (!object || object.satellite || !detailShown || observerOrigin(place) !== 'topocentric' || (object.coordinateOrigin && object.coordinateOrigin !== 'topocentric')) { hideDetailNight(); return; }
    const zone = timeZone(), day = skyDayBounds(t, zone)[0], dayKey = JSON.stringify([day, zone, place]);
    if (nightChange?.key !== dayKey || nightChange.terrain !== terrain) nightChange = { key: dayKey, terrain, t: observingNightChange(t, place, zone, terrain) };
    const [start, end] = almanacNight(t < nightChange.t ? day - 1 : t, zone);
    const key = JSON.stringify([object.name, start, end, place, zone, airPreferences.temperature, airPreferences.pressure]);
    if (detailNight?.key === key && detailNight.terrain === terrain) { if (detailNight.night) markNight(nightRoot, detailNight.night, t); return; }
    detailNight?.controller?.abort();
    if (detailNight?.name !== object.name) { nightRoot.hidden = true; nightRoot.replaceChildren(); }
    const state = { key, terrain, name: object.name, night: null, controller: new AbortController() };
    detailNight = state;
    objectNight({ ...object }, start, end, [...place], terrain, { signal: state.controller.signal, settings: airPreferences }).then(night => {
      if (detailNight !== state || !root.isConnected) return;
      state.night = night;
      nightRoot.innerHTML = nightMarkup(night, zone, Boolean(terrain));
      nightRoot.hidden = false;
      markNight(nightRoot, night, t);
    }).catch(() => {
      // no position to follow: the rise and set times below say so
      if (detailNight === state && !state.controller.signal.aborted) { nightRoot.hidden = true; nightRoot.replaceChildren(); }
    });
  };
  let detailEvents = null;
  const eventRoot = $('[data-object-events]');
  const hideDetailEvents = () => {
    eventRoot.hidden = true;
    if (detailEvents?.controller) { detailEvents.controller.abort(); detailEvents = null; }
  };
  const updateDetailEvents = object => {
    if (!object || !detailShown || observerOrigin(place) !== 'topocentric' || (object.coordinateOrigin && object.coordinateOrigin !== 'topocentric')) { hideDetailEvents(); return; }
    eventRoot.hidden = false;
    const zone = timeZone(), [start, end] = skyDayBounds(t, zone);
    const key = JSON.stringify([object.name, object.satellite?.epoch, start, end, place, zone, airPreferences.temperature, airPreferences.pressure]);
    if (detailEvents?.key === key && detailEvents.terrain === terrain) return;
    detailEvents?.controller?.abort();
    const state = {key, terrain, controller: new AbortController()};
    detailEvents = state;
    eventRoot.innerHTML = '<p class="coelum-panel-note" role="status">Calculating rise and set times…</p>';
    detailRiseSet({...object}, start, end, [...place], terrain, {signal: state.controller.signal, settings: airPreferences}).then(result => {
      if (detailEvents !== state || !root.isConnected) return;
      state.controller = null;
      const times = (events, event) => events[event].length ? events[event].map((time, i) => esc(`${skyClock(time, zone)} ${skyTimeZone(time, zone)} · ${events[event + 'Az'][i].toFixed(1)}°`)).join('<br>')
        : !events.rise.length && !events.set.length ? (events.above ? 'Above horizon all day' : 'Below horizon all day') : 'None this day';
      eventRoot.innerHTML = `<p class="coelum-panel-note">Rise and set · ${esc(skyTimeInput(start, zone).split(' ')[0])}</p><table class="almanac-times coelum-detail-times"><thead><tr><th scope="col">Event</th><th scope="col">Theoretical</th><th scope="col">Local terrain</th></tr></thead><tbody>${['rise', 'set'].map(event => `<tr><th scope="row">${event === 'rise' ? 'Rise' : 'Set'}</th><td>${times(result.theoretical, event)}</td><td>${result.terrain ? times(result.terrain, event) : 'Unavailable'}</td></tr>`).join('')}</tbody></table><p class="coelum-panel-note">Times and azimuths. Standard atmospheric refraction; Sun and Moon times use the upper limb.${result.terrain ? ' Terrain times use the local skyline; buildings and trees are excluded.' : ' Download local terrain for skyline-adjusted times.'}</p>${result.terrain ? '' : '<button type="button" class="coelum-chip" data-detail-terrain>Download local terrain</button>'}`;
    }).catch(error => {
      if (detailEvents !== state || state.controller?.signal.aborted) return;
      state.controller = null;
      eventRoot.innerHTML = `<p class="coelum-panel-note">Rise and set times unavailable: ${esc(error.message)}</p>`;
    });
  };
  eventRoot.addEventListener('click', async event => {
    const button = event.target.closest('[data-detail-terrain]');
    if (!button) return;
    button.disabled = true; button.textContent = 'Preparing local terrain…';
    await chooseHorizon('terrain');
    if (button.isConnected) { button.disabled = false; button.textContent = 'Download local terrain'; }
  });
  const precisePosition=precisePositionControls($('[data-object-precision]'),formatTime,()=>updateUI(true));
  const precipitation = createPrecipitation($('.coelum-precipitation'), { visible: () => root.isConnected && !root.hidden && !moons });
  const canvas = $('.coelum-canvas'), ctx = canvas.getContext('2d'), input = $('.coelum-search input'), results = $('.coelum-results'), searchDropdown = $('.coelum-search-dropdown'), searchKey = $('.coelum-search-key'), searchHint = $('.coelum-search-hint');
  const terrainLens = document.createElement('canvas');
  terrainLens.className = 'coelum-terrain-lens'; terrainLens.hidden = true;
  terrainLens.setAttribute('role', 'img'); viewport.append(terrainLens);
  const terrainShare = document.createElement('button');
  terrainShare.type = 'button'; terrainShare.className = 'coelum-terrain-action coelum-terrain-share'; terrainShare.hidden = true;
  viewport.append(terrainShare);
  const terrainMove = document.createElement('button');
  terrainMove.type = 'button'; terrainMove.className = 'coelum-terrain-action coelum-terrain-move'; terrainMove.hidden = true;
  viewport.append(terrainMove);
  // What aligned with the lens' point of the horizon (alignment.js)
  const terrainAlign = document.createElement('button');
  terrainAlign.type = 'button'; terrainAlign.className = 'coelum-chip coelum-terrain-align'; terrainAlign.hidden = true;
  viewport.append(terrainAlign);
  let lensPoint = null, lensRotation = null, lensHit = null, lensRay = null, lensSurface = null;
  const hideTerrainLens = () => { lensPoint = lensHit = lensRay = lensSurface = null; terrainLens.hidden = terrainShare.hidden = terrainMove.hidden = terrainAlign.hidden = true; delete terrainShare.dataset.copyCoordinates; };
  const updateTerrainLens = () => {
    if (!lensRay) return;
    if (mode !== 'sky' || moons || !drawn.terrainSurface || lensSurface !== terrainSurface) { hideTerrainLens(); return; }
    const radius = skyRadius(size, height, currentView().scale);
    // The chosen terrain ray is fixed in the observer's horizon frame.
    // Reproject it after camera changes; never pick a new geographic point.
    const q = projectVector(lensRay, lensRotation, true);
    lensPoint = { x: size / 2 + q.x * radius, y: height / 2 + q.y * radius };
    if (q.z < -.95 || !Number.isFinite(lensPoint.x + lensPoint.y) || lensPoint.x < 0 || lensPoint.x > size || lensPoint.y < 0 || lensPoint.y > height) {
      // Keep the anchor so it reappears when the camera returns.
      terrainLens.hidden = terrainShare.hidden = terrainMove.hidden = terrainAlign.hidden = true; return;
    }
    const hit = lensHit;
    const { shareX, shareY, moveX, moveY } = drawTerrainLens(terrainLens, canvas, lensPoint, size, height, hit, { elevation: translate('Elevation'), distance: translate('Distance') });
    terrainShare.style.left = `${shareX / size * 100}%`; terrainShare.style.top = `${shareY / height * 100}%`;
    terrainShare.title = translate('Copy coordinates'); terrainShare.setAttribute('aria-label', translate('Copy coordinates'));
    terrainMove.style.left = `${moveX / size * 100}%`; terrainMove.style.top = `${moveY / height * 100}%`;
    terrainMove.title = translate('Move here'); terrainMove.setAttribute('aria-label', translate('Move here'));
    terrainShare.hidden = terrainMove.hidden = terrainAlign.hidden = !hit || pointers.size > 0;
    // above the lens (away from the point measured), or below the readings
    // where there is no room
    const lens = terrainLensLayout(lensPoint, size, height), above = lens.y - lens.radius - 40;
    terrainAlign.textContent = translate('What aligned here?');
    terrainAlign.style.left = `${Math.max(80, Math.min(size - 80, lens.x)) / size * 100}%`;
    terrainAlign.style.top = `${(above >= 4 ? above : shareY + 42) / height * 100}%`;
    if (hit) terrainShare.dataset.copyCoordinates = terrainPointCoordinates(hit);
    else delete terrainShare.dataset.copyCoordinates;
    terrainLens.hidden = false;
  };
  const layers = { chart: { ...DEFAULT_LAYERS }, sky: { ...SKY_LAYERS } };
  // A solved photo pinned on the sky view (coelumphoto.js): { overlay, opacity }.
  let photoOnSky = null;
  let airPreferences = atmosphereSettings();
  try { airPreferences = atmosphereSettings(JSON.parse(localStorage.getItem('imks-coelum-atmosphere') || '{}')); } catch { /* private mode */ }
  layers.sky.atmosphereSettings = airPreferences;
  // The place's light pollution (skyglow.js), unless the user sets it: a
  // value set before this choice existed stays.
  let autoPollution = !airPreferences.lightPollution, glow = null, glowKey = '', glowReady = Promise.resolve();
  try { const saved = localStorage.getItem('imks-coelum-light-pollution'); if (saved) autoPollution = saved === 'auto'; } catch { /* private mode */ }
  const ensureGlow = () => {
    const p = autoPollution && observerOrigin(place) === 'topocentric' ? place : null, key = p ? `${p[0].toFixed(3)},${p[1].toFixed(3)}` : '';
    if (key === glowKey) return;
    glowKey = key; glow = null;
    if (p) glowReady = skyglowAt(p).then((g) => g || { outside: true }, (error) => ({ error: error.message })).then((g) => { if (glowKey === key && root.isConnected) { glow = g; draw(); } });
  };
  // the settings with it, where it is known
  const withGlow = (air) => { ensureGlow(); return autoPollution && Number.isFinite(glow?.level) ? { ...air, lightPollution: glow.level } : air; };
  // Air from the forecast (weather.js): the forecast's values replace the
  // set ones (not light pollution) for the chart's hour, at the place, when
  // the forecast covers it. Snow on local terrain from the snow line of the
  // places around.
  let airForecast = true, cloudsShown = true;
  try { airForecast = localStorage.getItem('imks-coelum-air-forecast') !== 'false'; cloudsShown = localStorage.getItem('imks-coelum-clouds') !== 'false'; } catch { /* private mode */ }
  const showClouds = on => { cloudsShown = on; try { localStorage.setItem('imks-coelum-clouds', String(on)); } catch { /* private mode */ } };
  let marine = null, marineKey = '';
  let skyForecast = null, skyForecastKey = '', snowSamples = null, snowKey = '', snowMemo = null, forecastAir = null;
  let cloudProfile = null, cloudKey = '', cloudMemo = null, cloudGrid = null, cloudGridKey = '';
  // Refraction (refraction.js) from the forecast: the surface layer a
  // horizon distance around the place, over the pressure levels.
  let surfaceLayer = null, surfaceKey = '', refractionMemo = null;
  const refractionWeather = () => {
    if (!airForecast || clearSky() || observerOrigin(place) !== 'topocentric' || !surfaceLayer) return null;
    if (refractionMemo?.surface !== surfaceLayer || refractionMemo.profile !== cloudProfile) refractionMemo = { surface: surfaceLayer, profile: cloudProfile, source: refractionSource(surfaceLayer, cloudProfile) };
    return refractionMemo.source;
  };
  const ensureForecast = () => {
    const p = observerOrigin(place) === 'topocentric' ? place : null;
    const key = p ? `${p[0].toFixed(2)},${p[1].toFixed(2)},${Number.isFinite(p[2]) ? Math.round(p[2] / 10) : ''}` : '';
    if (key !== skyForecastKey) {
      skyForecastKey = key; skyForecast = null;
      if (p) loadForecast(p, { elevation: Number.isFinite(p[2]) ? p[2] : null }).then(f => { if (skyForecastKey === key) { skyForecast = f; draw(); } })
        .catch(error => { if (skyForecastKey === key) { skyForecast = { error: error.message }; airControls(); } });
    }
    const cell = p ? `${p[0].toFixed(2)},${p[1].toFixed(2)}` : '';
    if (cell !== cloudKey) {
      cloudKey = cell; cloudProfile = null; cloudMemo = null;
      if (p) loadCloudProfile(p).then(f => { if (cloudKey === cell) { cloudProfile = f; draw(); } }).catch(() => {});
    }
    const surface = p ? `${cell},${Number.isFinite(p[2]) ? Math.round(p[2] / 50) : 0}` : '';
    if (surface !== surfaceKey) {
      surfaceKey = surface; surfaceLayer = null;
      if (p) loadSurfaceLayer(p, Number.isFinite(p[2]) ? p[2] : 0).then(f => { if (surfaceKey === surface) { surfaceLayer = f; draw(); } }).catch(() => {});
    }
    const coarse = p ? `${p[0].toFixed(1)},${p[1].toFixed(1)}` : '';
    if (coarse !== marineKey) {
      marineKey = coarse; marine = null;
      if (p) loadMarineForecast(p).then(m => { if (marineKey === coarse && m) { marine = m; draw(); } }).catch(() => {});
    }
    if (coarse !== cloudGridKey) {
      cloudGridKey = coarse; cloudGrid = null;
      if (p) cloudCoverGrid(p).then(g => { if (cloudGridKey === coarse && g) { cloudGrid = g; cloudMemo = null; draw(); } });
    }
    const area = p && horizon === 'terrain' ? `${p[0].toFixed(1)},${p[1].toFixed(1)}` : '';
    if (area !== snowKey) {
      snowKey = area; snowSamples = null;
      if (area) snowForecasts(p).then(list => { if (snowKey === area) { snowSamples = list; draw(); } }).catch(() => {});
    }
  };
  // Clear sky (atmosphere without clouds, with the forecast on): standard
  // clear air, its pressure following the elevation, with no fog, rain or
  // snow. Light pollution stays.
  const clearSky = () => !cloudsShown;
  const effectiveAir = () => withGlow(forecastOrSetAir());
  const forecastOrSetAir = () => {
    forecastAir = null;
    if (!airForecast || observerOrigin(place) !== 'topocentric') return airPreferences;
    if (clearSky()) return forecastAir = atmosphereSettings({ ...ATMOSPHERE_DEFAULTS, lightPollution: airPreferences.lightPollution });
    ensureForecast();
    const a = skyForecast?.time && atmosphereFromForecast(skyForecast, Math.round(t / 3600) * 3600e3);
    if (!a) return airPreferences;
    forecastAir = atmosphereSettings({ ...airPreferences, temperature: Math.round(a.temperature), humidity: Math.round(a.humidity / 5) * 5, pressure: a.pressure == null ? airPreferences.pressure : Math.round(a.pressure), aerosol: a.aerosol == null ? airPreferences.aerosol : Math.round(a.aerosol * 20) / 20, dust: Math.round((a.dust ?? 0) * 20) / 20 });
    return forecastAir;
  };
  // The forecast's cloud layers for the chart's hour, carried by the wind
  // minute by minute (cloudlayer.js draws them in Sky).
  const skyClouds = () => {
    if (!airForecast || !cloudsShown || observerOrigin(place) !== 'topocentric' || (!cloudProfile && !skyForecast?.time)) return null;
    const minute = Math.round(t / 60);
    if (cloudMemo?.minute !== minute || cloudMemo.profile !== cloudProfile || cloudMemo.forecast !== skyForecast || cloudMemo.grid !== cloudGrid) {
      const layersNow = cloudLayersSmooth(cloudProfile, skyForecast?.time ? skyForecast : null, t * 1000, Number.isFinite(place[2]) ? place[2] : 0);
      cloudMemo = { minute, profile: cloudProfile, forecast: skyForecast, grid: cloudGrid, clouds: layersNow?.length ? { layers: layersNow, origin: place, drift: cloudProfile ? cloudDrift(cloudProfile, t * 1000) : null, cover: cloudGrid ? coverAt(cloudGrid, t * 1000, place) : null } : layersNow ? { layers: [] } : null };
    }
    return cloudMemo.clouds;
  };
  // The forecast's 10 m wind for the chart's hour (m/s, the direction it
  // blows from, gusts): how rough water is, where sheltered and how patchy.
  // The sea's swell and wind waves for the chart's hour (resolved waves).
  const skySea = () => airForecast && observerOrigin(place) === 'topocentric' ? marineAt(marine, t * 1000) : null;
  const skyWind = () => {
    if (!airForecast || observerOrigin(place) !== 'topocentric' || !skyForecast?.time) return null;
    const f = forecastAt(skyForecast, t * 1000);
    return f && Number.isFinite(f.wind) ? { speed: Math.round(f.wind / 3.6 * 4) / 4, direction: Number.isFinite(f.windDirection) ? Math.round(f.windDirection / 5) * 5 : null, gusts: Number.isFinite(f.gusts) ? Math.round(f.gusts / 3.6 * 2) / 2 : null } : null;
  };
  const CLOUD_NAMES = { cumulus: 'cumulus', cumulonimbus: 'cumulonimbus', stratocumulus: 'stratocumulus', stratus: 'stratus', nimbostratus: 'nimbostratus', altocumulus: 'altocumulus', altostratus: 'altostratus', cirrus: 'cirrus', cirrostratus: 'cirrostratus' };
  // Lake ice (lakeice.js) on the terrain: the season's temperatures at the
  // terrain's place (loaded when its season is first drawn), the table once
  // per day of the chart.
  let iceKey = '', iceHistory = null, iceMemo = null;
  const skyLakeIce = () => {
    const s = horizon === 'terrain' ? terrainSurface : null;
    if (!airForecast || !s || observerOrigin(place) !== 'topocentric') return null;
    const date = t * 1000, k = `${s.place[0].toFixed(2)},${s.place[1].toFixed(2)},${Math.round(s.pointGround / 10)},${seasonStart(date)}`;
    if (k !== iceKey) {
      iceKey = k; iceHistory = null; iceMemo = null;
      loadSeasonTemperatures(s.place, { elevation: s.pointGround, date }).then(h => { if (iceKey === k && h) { iceHistory = h; draw(); } }).catch(() => {});
      return null;
    }
    if (!iceHistory) return null;
    const day = Math.floor(date / 864e5);
    if (iceMemo?.day !== day || iceMemo.history !== iceHistory) iceMemo = { day, history: iceHistory, table: lakeIceTable(iceHistory, day * 864e5) };
    return iceMemo.table;
  };
  const skySnow = () => {
    if (!airForecast || !snowSamples || horizon !== 'terrain') return null;
    const hour = Math.round(t / 3600);
    if (snowMemo?.hour !== hour || snowMemo.samples !== snowSamples) snowMemo = { hour, samples: snowSamples, snow: snowLineFrom(snowSamples, hour * 3600e3) };
    return snowMemo.snow;
  };
  let airControlsKey = '';
  const airControls = () => {
    const shown = withGlow(forecastAir || airPreferences), snow = skySnow(), clouds = skyClouds();
    // Each sentence (and each cloud layer) is its own element, so that the
    // page's translation (i18n.js) finds whole messages.
    const sentence = (text) => `<span>${esc(text)}</span>`;
    const cloudText = clouds ? (clouds.layers.length ? ` ${sentence('Clouds:')} ${clouds.layers.map(l => sentence(`${CLOUD_NAMES[l.kind]} ${cloudCoverPercent(l.cover)} % at ${(Math.round(l.base / 100) / 10).toLocaleString()}–${(Math.round(l.top / 100) / 10).toLocaleString()} km`)).join(', ')}.` : ` ${sentence('No clouds.')}`) : '';
    const k = JSON.stringify([shown, autoPollution, glow, !!forecastAir, airForecast, clearSky(), skyForecast?.fetched, skyForecast?.error, snow?.line, snow?.snowy, cloudText]);
    if (k === airControlsKey) return;
    airControlsKey = k;
    for (const el of root.querySelectorAll('[data-atmosphere-setting]')) {
      el.value = shown[el.dataset.atmosphereSetting] ?? '';
      el.disabled = el.dataset.atmosphereSetting === 'lightPollution' ? autoPollution && Number.isFinite(glow?.level) : !!forecastAir;
    }
    for (const el of root.querySelectorAll('[data-atmosphere-output]')) {
      const key = el.dataset.atmosphereOutput;
      el.value = `${shown[key]}${key === 'humidity' ? '%' : key === 'aerosol' ? '×' : ''}`;
    }
    for (const el of root.querySelectorAll('[data-atmosphere-forecast]')) el.checked = airForecast;
    for (const el of root.querySelectorAll('[data-pollution-auto]')) el.checked = autoPollution;
    const atlas = `<a href="https://djlorenz.github.io/astronomy/lp/" target="_blank" rel="noopener">Light Pollution Atlas ${SKYGLOW_YEAR}</a>`;
    const glowNote = !autoPollution || observerOrigin(place) !== 'topocentric' ? '' : !glow ? sentence('Loading the light pollution of the place…')
      : glow.error ? `${sentence(glow.error)}. ${sentence('The value below applies.')}` : glow.outside ? `${sentence('The place is outside the atlas (65° S to 75° N).')} ${sentence('The value below applies.')}`
        : `${sentence(`Night sky at the zenith here: about ${glow.brightness.toFixed(1)} mag/arcsec² (22.0 without artificial light).`)} ${atlas}, D. Lorenz (VIIRS, EOG).`;
    for (const el of root.querySelectorAll('[data-pollution-note]')) { el.innerHTML = glowNote; el.hidden = !glowNote; }
    const age = skyForecast?.fetched ? Math.round((Date.now() - skyForecast.fetched) / 60000) : null;
    const snowText = snow ? ` ${sentence(snow.snowy ? `Snow on the terrain above about ${Math.round(snow.line / 50) * 50} m.` : 'No snow on the terrain.')}` : '';
    const note = !airForecast ? '' : clearSky() && forecastAir ? sentence('Clear sky: standard clear air, with pressure from the elevation; no clouds, fog, rain or snow.') : forecastAir ? `${sentence(`Forecast for this place and hour, updated ${age < 90 ? `${age} min` : `${Math.round(age / 60)} h`} ago${skyForecast.stale ? ' (saved; may be outdated)' : ''}${skyForecast.nearby ? `, from a saved forecast ${skyForecast.nearby.km.toFixed(0)} km away` : ''}.`)}${cloudText}${snowText} ${sentence(`${WEATHER_ATTRIBUTION}.`)}`
      : skyForecast?.error ? `${sentence('No forecast:')} ${sentence(skyForecast.error)}. ${sentence('The values below apply.')}` : skyForecast?.time ? sentence('The chart’s time is outside the forecast (yesterday to 7 days ahead): the values below apply.') : observerOrigin(place) === 'topocentric' ? sentence('Loading the forecast…') : '';
    for (const el of root.querySelectorAll('[data-atmosphere-forecast-note]')) el.innerHTML = note;
  };
  const saveAir = () => {
    layers.sky.atmosphereSettings = effectiveAir();
    try { localStorage.setItem('imks-coelum-atmosphere', JSON.stringify(airPreferences)); } catch { /* private mode */ }
    airControls();
  };
  // (The controls are first filled by draw(), once the place and time exist.)
  root.addEventListener('input', ev => {
    const key = ev.target.dataset.atmosphereSetting;
    if (!key || !ev.target.validity.valid) return;
    if (ev.target.value === '' && key !== 'pressure') return;
    airPreferences = atmosphereSettings({ ...airPreferences, [key]: ev.target.value === '' ? null : Number(ev.target.value) });
    saveAir(); updateUI(true); draw();
  });
  const choosePollution = (auto) => {
    autoPollution = auto;
    try { localStorage.setItem('imks-coelum-light-pollution', auto ? 'auto' : 'set'); } catch { /* private mode */ }
  };
  root.addEventListener('change', ev => {
    if (ev.target.matches('[data-pollution-auto]')) {
      // set by hand, it starts from the place's
      if (!ev.target.checked && Number.isFinite(glow?.level)) airPreferences = atmosphereSettings({ ...airPreferences, lightPollution: glow.level });
      choosePollution(ev.target.checked); saveAir(); updateUI(true); draw(); return;
    }
    if (!ev.target.matches('[data-atmosphere-forecast]')) return;
    airForecast = ev.target.checked;
    try { localStorage.setItem('imks-coelum-air-forecast', String(airForecast)); } catch { /* private mode */ }
    layers.sky.atmosphereSettings = effectiveAir(); airControls(); updateUI(true); draw();
  });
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
    const o = orient?.tracker.filtered && followTarget && (findTerrainFeature(followTarget) || findObject(frame, followTarget));
    guide.toggleAttribute('hidden', !o);
    if (!o) return;
    const direction = mode === 'sky' && atmosphereOn() && !o.key?.startsWith('terrain:') ? refractVector(pointVector(o), place[2] || 0, airPreferences) : pointVector(o);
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
  // The field of an eyepiece or a camera (framing.js), over the centre
  let framing = framingSettings();
  try { framing = framingSettings(JSON.parse(localStorage.getItem('imks-coelum-framing') || '{}')); } catch { /* private mode */ }
  const frameSvg = $('.coelum-framing'), [frameShade, frameLine, frameTop] = frameSvg.querySelectorAll('path'), frameText = frameSvg.querySelector('text');
  // The user's telescopes, eyepieces and cameras (equipment.js), to switch
  // in the panel or, over the sky, with the bar's arrows
  let equipment = storedEquipment(), savingPiece = null, removingPieces = false, equipmentHTML = '';
  const equipmentBox = $('[data-equipment-list]'), framingBar = $('.coelum-framing-bar'), framingName = framingBar.querySelector('[data-equipment="open"] span');
  const showEquipment = () => {
    const html = equipmentMarkup(equipment, framing, { saving: savingPiece, removing: removingPieces });
    if (html === equipmentHTML) return;
    const old = equipmentBox.contains(document.activeElement) ? { ...document.activeElement.dataset } : null;
    equipmentBox.innerHTML = equipmentHTML = html;
    if (!old) return;
    const buttons = [...equipmentBox.querySelectorAll('button, input')];
    (buttons.find((b) => b.dataset.equipment === old.equipment && b.dataset.type === old.type && b.dataset.name === old.name) || buttons.find((b) => old.type && b.dataset.type === old.type) || buttons[0])?.focus({ preventScroll: true });
  };
  const usePiece = (p) => {
    chooseFraming(withPiece(p, framing)); draw();
    // fields are compared at one scale, unless this one is lost in it
    const ratio = framingScale() / currentView().scale;
    if (layers[mode].framing && !moons && (ratio > 4 || ratio < 0.6)) zoomToFrame();
  };
  const savePiece = () => {
    const p = savingPiece && pieceNow(framing, savingPiece.type, savingPiece.name);
    if (!p) { equipmentBox.querySelector('[data-equipment-name]')?.focus(); return; }
    equipment = equipmentList([...equipment, p]);
    if (!storeEquipment(equipment)) say('The list could not be saved on this device.');
    savingPiece = null; showEquipment(); draw();
  };
  const equipmentClick = (button) => {
    const action = button.dataset.equipment, chosen = equipment.find((p) => p.type === button.dataset.type && p.name === button.dataset.name);
    if (action === 'previous' || action === 'next') { const p = nextPiece(switchable(equipment, framing), framing, action === 'next' ? 1 : -1); if (p) usePiece(p); }
    else if (action === 'open') openLayerTopic('framing', button);
    else if (action === 'use') { if (chosen) usePiece(chosen); }
    else if (action === 'add') {
      savingPiece = { type: button.dataset.type, name: suggestedName(framing, button.dataset.type) }; showEquipment();
      const input = equipmentBox.querySelector('[data-equipment-name]'); input.focus(); input.select();
    } else if (action === 'save') savePiece();
    else if (action === 'cancel') { savingPiece = null; showEquipment(); }
    else if (action === 'edit') { removingPieces = !removingPieces; savingPiece = null; showEquipment(); }
    else if (action === 'remove') {
      equipment = equipment.filter((p) => p !== chosen); storeEquipment(equipment);
      if (!equipment.length) removingPieces = false;
      showEquipment(); draw();
    }
  };
  root.addEventListener('input', (ev) => { if (savingPiece && ev.target.matches('[data-equipment-name]')) savingPiece.name = ev.target.value; });
  root.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('[data-equipment-name]')) { ev.preventDefault(); savePiece(); } });
  const drawFraming = (rotation, scale) => {
    const on = layers[mode].framing && !moons, pieces = on ? switchable(equipment, framing) : [];
    frameSvg.toggleAttribute('hidden', !on);
    framingBar.hidden = !pieces.length;
    if (pieces.length) { const name = pieces.find((p) => inUse(p, framing))?.name || framingText(framing); if (framingName.textContent !== name) framingName.textContent = name; }
    if (!on) return;
    const pole = framing.up === 'zenith' ? [0, 0, 1] : horizonToJ2000(frame).slice(6);
    const o = framingOutline(framing, rotation, pole, mode === 'sky' ? skyRadius(size, height, scale) : chartRadius(size, height, scale), mode === 'sky');
    const x = size / 2, y = height / 2, at = ([a, b]) => `${(x + a).toFixed(2)} ${(y + b).toFixed(2)}`;
    const line = o.round ? `M${x - o.r} ${y}a${o.r} ${o.r} 0 1 0 ${2 * o.r} 0a${o.r} ${o.r} 0 1 0 ${-2 * o.r} 0Z` : `M${o.points.map(at).join('L')}Z`;
    frameSvg.setAttribute('viewBox', `0 0 ${size} ${height}`);
    frameLine.setAttribute('d', line);
    // a tick at the middle of the top side
    frameTop.setAttribute('d', o.round ? '' : `M${at(o.top)}L${at(o.mark)}`);
    frameShade.setAttribute('d', `M0 0H${size}V${height}H0Z${line}`);
    const reach = o.round ? o.r : Math.max(...o.points.map((p) => p[1]));
    const text = framingText(framing), top = root.classList.contains('coelum-immersive') ? 150 : 24;
    const bottom = height - (root.classList.contains('coelum-immersive') ? (parseFloat(root.style.getPropertyValue('--coelum-controls-height')) || 130) + 20 : 14);
    frameText.setAttribute('x', x); frameText.setAttribute('y', Math.max(top, Math.min(bottom, y + reach + 18)));
    if (frameText.textContent !== text) frameText.textContent = text;
    frameSvg.dataset.reach = reach.toFixed(2);
  };
  const framingControlsNow = () => {
    for (const el of root.querySelectorAll('[data-framing]')) if (el !== document.activeElement || el.tagName === 'SELECT') el.value = String(framing[el.dataset.framing]);
    for (const el of root.querySelectorAll('[data-framing-kind]')) el.hidden = el.dataset.framingKind !== framing.kind;
    $('[data-framing-custom]').hidden = framing.sensor !== 'custom';
    $('[data-framing-result]').textContent = framingText(framing);
    if (savingPiece && !typesFor(framing.kind).includes(savingPiece.type)) savingPiece = null;
    showEquipment();
  };
  const chooseFraming = (changes, base = framing) => {
    framing = framingSettings(changes, base);
    try { localStorage.setItem('imks-coelum-framing', JSON.stringify(framing)); } catch { /* private mode */ }
    framingControlsNow();
  };
  framingControlsNow();
  // The frame, with some sky around it, fills the view
  const framingScale = () => {
    const wide = Math.min(170, framingExtent(framingField(framing)) * 1.5), [lo, hi] = scaleLimits(), span = Math.min(size, height);
    const scale = mode === 'sky' ? span / (2 * skyRadius(size, height, 1) * Math.tan(wide * R / 4)) : span / (chartRadius(size, height, 1) * wide / 90);
    return Math.max(lo, Math.min(hi, scale));
  };
  const zoomToFrame = () => { stopFlight(); zoom(framingScale() / currentView().scale); };
  root.addEventListener('input', (ev) => {
    const key = ev.target.dataset.framing;
    if (!key || ev.target.tagName !== 'INPUT' || ev.target.value === '' || !ev.target.validity.valid) return;
    chooseFraming({ [key]: Number(ev.target.value) }); draw();
  });
  // The angle between two points of the sky (angulardistance.js). An object
  // is kept by name and followed as time runs; a free point is fixed among
  // the stars. Values are for true directions, without refraction.
  const measureSvg = $('.coelum-measure'), measureLine = measureSvg.querySelector('path'), measureEnds = [...measureSvg.querySelectorAll('circle')], measureLabel = measureSvg.querySelector('text');
  const measureBar = $('.coelum-measure-bar'), measureText = measureBar.querySelector('p');
  let measure = null, measureHinted = false;
  const measurable = (name) => { const o = name && findObject(frame, name); return Boolean(o) && o.type !== 'constellation' && !o.lines; };
  const measureVector = (point) => {
    if (!point) return null;
    if (point.name) { const o = findObject(frame, point.name), v = o && pointVector(o); return v?.every(Number.isFinite) ? v : null; }
    const M = horizonToJ2000(frame), v = point.j2000;
    return [0, 1, 2].map((j) => M[j] * v[0] + M[3 + j] * v[1] + M[6 + j] * v[2]);
  };
  const measureName = (point) => translate(point.name || 'Point');
  const drawMeasure = (rotation, scale) => {
    const on = Boolean(measure) && !moons;
    measureBar.hidden = !on; measureSvg.toggleAttribute('hidden', !on);
    if (!on) return;
    const a = measureVector(measure.from), b = measureVector(measure.to), degrees = a && b ? separation(a, b) : null;
    const value = degrees === null ? '' : separationText(degrees), angle = degrees === null ? null : positionAngle(a, b, horizonToJ2000(frame).slice(6));
    const text = !measure.from ? translate('Tap the first object or point of the sky')
      : !measure.to ? `${measureName(measure.from)}: ${translate('tap the second object or point')}`
        : `${measureName(measure.from)} – ${measureName(measure.to)}: ${value || '—'}${angle === null ? '' : ` · ${translate('PA')}\u00a0${positionAngleText(angle)}`}`;
    // running, the value would be read out at every step
    measureText.setAttribute('aria-live', playing ? 'off' : 'polite');
    if (measureText.textContent !== text) measureText.textContent = text;
    const sky = mode === 'sky', radius = sky ? skyRadius(size, height, scale) : chartRadius(size, height, scale), air = sky && atmosphereOn();
    const project = (v) => { const q = projectVector(air ? refractVector(v, place[2] || 0, layers.sky.atmosphereSettings) : v, rotation, sky); return { x: size / 2 + q.x * radius, y: height / 2 + q.y * radius, shown: q.z > -0.98 }; };
    measureSvg.setAttribute('viewBox', `0 0 ${size} ${height}`);
    const ends = [a, b].map((v) => v && project(v));
    measureEnds.forEach((circle, i) => {
      const p = ends[i], visible = Boolean(p?.shown);
      circle.toggleAttribute('hidden', !visible);
      if (visible) { circle.setAttribute('cx', p.x.toFixed(2)); circle.setAttribute('cy', p.y.toFixed(2)); }
    });
    // the arc stops at the rings, so what they hold stays visible
    const points = degrees === null ? [] : greatCircle(a, b, Math.max(1e-6, Math.min(1, degrees / 32))).map(project);
    const trim = (end) => {
      while (points.length && Math.hypot(points[0].x - end.x, points[0].y - end.y) <= 8) points.shift();
      if (!points.length) return;
      const [p] = points, k = 8 / Math.hypot(p.x - end.x, p.y - end.y);
      points.unshift({ x: end.x + (p.x - end.x) * k, y: end.y + (p.y - end.y) * k, shown: p.shown && end.shown });
    };
    if (points.length) { trim(ends[0]); points.reverse(); trim(ends[1]); points.reverse(); }
    measureLine.setAttribute('d', points.map((p, i) => (p.shown ? `${points[i - 1]?.shown ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}` : '')).join(''));
    // the value at the visible point nearest the middle of the arc
    const middle = (points.length - 1) / 2;
    const at = points.map((p, i) => ({ p, d: Math.abs(i - middle) })).filter(({ p }) => p.shown && p.x > 30 && p.x < size - 30 && p.y > 30 && p.y < height - 10).sort((p, q) => p.d - q.d)[0]?.p;
    measureLabel.toggleAttribute('hidden', !at);
    if (at) { measureLabel.setAttribute('x', at.x.toFixed(2)); measureLabel.setAttribute('y', (at.y - 12).toFixed(2)); measureLabel.textContent = value; }
  };
  const setMeasure = (next) => {
    measure = next;
    $('[data-action="measure"]').setAttribute('aria-pressed', String(Boolean(next)));
    if (next) { detailShown = false; if (panelOpen()) showPanel(null); }
    updateUI(true); draw();
  };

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
        const direction = mode === 'sky' && atmosphereOn() ? refractVector(v, place[2] || 0, airPreferences) : v;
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
    const displayedTime = `${fallbackTimeMode ? formatSkyTime(t, timeZone()) : formatTime(t)}${skyDateIsJulian(t, timeZone()) ? ' (Julian calendar)' : ''}`;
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
      if(displayObject&&mode==='sky'&&atmosphereOn()&&Number.isFinite(displayObject.alt))displayObject.apparentAlt=displayObject.alt+refraction(displayObject.alt,place[2]||0,airPreferences);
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
    svg.dataset.rotation = (orient?.tracker.filtered ? phoneCamera() : view.rotation || []).join(','); svg.dataset.scale = String(view.scale);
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
    const v = currentView(), m = toMount(mode === 'sky' && atmosphereOn() ? refractVector(pointVector(o), place[2] || 0, airPreferences) : pointVector(o));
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
    if (moons) { drawFraming(); drawMeasure(); precipitation.update(null); hideTerrainLens(); moonSizing.hidden = true; followMoons(); updateUI(!playing); return; }
    applyLock();
    // The air (set or forecast) and snow for this place and hour.
    layers.sky.atmosphereSettings = effectiveAir(); layers.sky.terrainSnow = skySnow(); layers.sky.terrainWind = skyWind(); layers.sky.terrainLakeIce = skyLakeIce(); layers.sky.terrainSea = skySea(); layers.sky.clouds = skyClouds();
    const localWeather = mode === 'sky' && airForecast && !clearSky() && atmosphereOn() && observerOrigin(place) === 'topocentric' && skyForecast?.time && !camera.active ? forecastAt(skyForecast, t * 1000) : null;
    layers.sky.terrainPrecipitation = precipitationState(localWeather); airControls();
    setWeatherRefraction(refractionWeather(), t * 1000);
    if (!playing) refreshPanels?.();
    const view = mark(), F = mountMatrix();
    // the camera in the horizon's frame, for drawing
    const shown = { ...view, selected: longSelection ? trajectoryReference : selected, tracked: new Set(trajectories.keys()), revealed, unlitLunar, labelHistory: labelHistory[mode], gridHistory: gridHistory[mode], rotation: orient?.tracker.filtered ? phoneCamera() : mode === 'sky' ? F && horizonCamera(lookAt(view.az, view.alt), F) : horizonCamera(view.rotation, F) };
    if (orient?.tracker.filtered) svg.dataset.rotation = shown.rotation.join(',');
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
    precipitation.update({ forecast: localWeather, W: size, H: height, radius: skyRadius(size, height, view.scale), rotation: shown.rotation || lookAt(view.az, view.alt), paused: !playing, labels: drawn.hitLabels, light: Math.max(.08, Math.min(1, (frame.bodies.find(o => o.body === 'sun')?.alt ?? 10) / 18 + .3)) });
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
    lensRotation = shown.rotation || lookAt(view.az, view.alt);
    updateTerrainLens();
    drawTrajectory(shown.rotation || lookAt(view.az, view.alt), view.scale);
    drawGuide(shown.rotation || lookAt(view.az, view.alt), view.scale);
    drawFraming(shown.rotation || lookAt(view.az, view.alt), view.scale);
    drawMeasure(shown.rotation || lookAt(view.az, view.alt), view.scale);
    updateUI(!playing && !interacting);
    if (perf && onCanvas) { if (!perf.lite) ctx.getImageData(0, 0, 1, 1); perfFrame(performance.now() - drawStart); }
    orient?.tracker.drawn(performance.now() - drawStart);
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
      const a = toMount(atmosphereOn() && !apparent ? refractVector(pointVector(o), place[2] || 0, airPreferences) : pointVector(o)), oAz = Math.atan2(a[0], a[1]) / R, oAlt = Math.asin(Math.max(-1, Math.min(1, a[2]))) / R;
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
    const o = moons && findObject(frame, name), system = o && (hasMoons(o) ? o.body : o.planet && planetOf(o.name));
    if (system && system !== moons.planet) showMoons(system);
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
    panels.terrain.querySelector('h3').textContent = settingsSections.find(section => section[0] === key)[1];
    showPanel('terrain');
  };
  // The alignment search from the lens: the direction (apparent, as drawn)
  // over the chart's year ± 1000; a match jumps to its best year
  let alignment = null;
  const yearAt = (time) => new Date(time * 1000).getUTCFullYear();
  const inYear = (y) => { const d = new Date(t * 1000); d.setUTCFullYear(y); return d.getTime() / 1000; };
  const signed = (x, digits) => { const v = Number(x.toFixed(digits)); return `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(digits)}`; };
  const yearText = (y) => String(y).replace('-', '−');
  // The skyline's declinations (alignment.js), for the terrain's profile
  // at this place; memoized
  let skylineMemo = null;
  const skylineNow = () => {
    if (!terrain || observerOrigin(place) !== 'topocentric') return null;
    const key = `${place[0]}|${place[1]}|${place[2] || 0}`;
    if (skylineMemo?.terrain !== terrain || skylineMemo.key !== key) skylineMemo = { terrain, key, data: skylineDeclinations(terrain, place[0], place[2] || 0, 0.2) };
    return skylineMemo.data;
  };
  // The dialog: the skyline's charts and crossings (with local terrain),
  // and what aligned at an azimuth (az, alt: apparent, degrees), if chosen
  let alignmentChoice = null;
  const alignmentHTML = () => {
    const year = yearAt(t), from = Math.max(MIN_SKY_YEAR, year - 1000), to = Math.min(MAX_SKY_YEAR, year + 1000);
    const sky = skylineNow(), lines = referenceLines(year), choice = alignmentChoice;
    let html = '';
    if (choice) {
      const r = alignmentSearch(choice.az, choice.alt, [place[0], place[1], place[2] || 0], { from, to });
      alignment = { ...r, from, to };
      const rows = r.matches.map((m, i) => `<button type="button" class="coelum-align-row" data-align="${i}"><b>${esc(m.what)}</b><span>${m.from === from && m.to === to ? translate('all the years') : `${yearText(m.from)} ${translate('to')} ${yearText(m.to)}`}${m.body === 'Sun' && !m.what.includes('solstice') ? '' : ` · ${translate('best')} ${yearText(Math.round(m.best))}`}</span></button>`).join('');
      html += `<p class="coelum-panel-note">${translate('Azimuth')} ${choice.az.toFixed(2)}°, ${translate('horizon')} ${signed(choice.alt, 2)}°: ${translate('declination')} ${signed(r.dec, 2)}° ± ${(2 * r.sigma).toFixed(2)}°, ${translate(r.rising ? 'where bodies rise' : 'where bodies set')}. ${translate('Years')} ${yearText(from)} ${translate('to')} ${yearText(to)}.</p>`
        + `<div class="coelum-align-list">${rows || `<p class="coelum-panel-note">${translate('Nothing within the window.')}</p>`}</div>`
        + `<p class="coelum-panel-note">${translate('The Sun, the Moon (its standstills) and the named stars to magnitude 2 whose declination was within two sigmas of the direction’s (the azimuth and the horizon to 0.1°, the refraction to 0.15°). Stars count where first seen rising or last seen setting, a few degrees up on a clear, dark night. A match is a coincidence of directions, not evidence of intent: over centuries some bright star rises or sets almost anywhere.')}</p>`;
    } else alignment = null;
    if (sky) {
      const crossings = lines.map((l) => {
        const cs = skylineCrossings(sky, l).sort((a, b) => a.az - b.az);
        const cells = cs.map((c) => `<button type="button" class="coelum-skyline-az" data-skyline-az="${c.az.toFixed(3)}" data-skyline-alt="${c.alt.toFixed(3)}" title="${esc(translate(c.rising ? 'Rises' : 'Sets'))}, ${translate('skyline')} ${signed(c.alt, 1)}°">${c.rising ? '↑' : '↓'} ${c.az.toFixed(1)}°</button>`).join('');
        return `<tr class="${l.moon ? 'moon' : 'sun'}"><th scope="row">${esc(translate(l.name))} <small>${signed(l.dec, 2)}°</small></th><td>${cells || '—'}</td></tr>`;
      }).join('');
      html += `<div class="coelum-skyline">`
        + `<p class="coelum-panel-note">${translate('The declination each point of the local skyline marks, against the Sun’s and the Moon’s in')} ${yearText(year)}. ${translate('Tap a chart or an azimuth for what aligned there.')}</p>`
        + `<h4>${translate('East: risings')}</h4>${skylineChart(sky, lines, { marker: choice?.az ?? null, title: translate('Skyline declinations, east') })}`
        + `<h4>${translate('West: settings')}</h4>${skylineChart(sky, lines, { west: true, marker: choice?.az ?? null, title: translate('Skyline declinations, west') })}`
        + `<table class="coelum-skyline-crossings"><tbody>${crossings}</tbody></table>`
        + `<p class="coelum-panel-note">${translate('Solid: the Sun’s center at the solstices, cross-quarter days and equinoxes. Dashed: the Moon’s center at its standstill limits, with its parallax. Its upper limb shows about a quarter of a degree earlier. Buildings and trees are not in the terrain.')}</p>`
        + `<button type="button" class="coelum-chip" data-skyline-csv>${translate('Copy as CSV')}</button></div>`;
    } else if (!choice) {
      html += `<p class="coelum-panel-note">${translate('Download local terrain in Horizon for the skyline’s declinations.')}</p>`;
    }
    return html;
  };
  const renderAlignment = () => {
    const content = document.createElement('div');
    content.className = 'coelum-align';
    content.innerHTML = alignmentHTML();
    $('[data-topic-content]').replaceChildren(content);
  };
  const openAlignment = (choice, title) => {
    alignmentChoice = choice;
    showPanel(null);
    topicSection = null; topicTrigger = null;
    renderAlignment();
    panels.terrain.querySelector('h3').textContent = translate(title);
    showPanel('terrain');
  };
  const openLensAlignment = () => {
    if (!lensRay) return;
    const [dx, dy, dz] = lensRay;
    openAlignment({ az: ((Math.atan2(dx, dy) / R) % 360 + 360) % 360, alt: Math.atan2(dz, Math.hypot(dx, dy)) / R }, 'What aligned here');
  };
  // a new azimuth from the charts or the crossings, the dialog kept open
  const chooseSkylineAzimuth = (az, alt) => {
    alignmentChoice = { az, alt: alt ?? terrain(az) };
    renderAlignment();
    $('[data-topic-content] .coelum-align-list')?.scrollIntoView?.({ block: 'nearest' });
  };
  const showAlignment = (m) => {
    const best = Math.round(m.best);
    let time = inYear(best);
    if (m.body === 'Sun' && m.what.includes('solstice')) time = season(best, m.what.startsWith('June') ? 1 : 3) ?? time;
    if (m.body === 'Moon' && m.what.includes('standstill')) {
      const kind = m.what.includes('major') ? 'major' : 'minor';
      let s = lunarStandstill(time - 9.3 * 365.25 * 86400);
      if (s && s.kind !== kind) s = lunarStandstill(s.t + 86400);
      if (s) time = s[m.what.includes('northern') ? 'north' : 'south'].t;
    }
    showPanel(null); hideTerrainLens();
    setTime(limitTime(time));
    explorer.focus(m.body);
  };
  panels.terrain.addEventListener('click', async event => {
    const row = event.target.closest('[data-align]');
    if (row && alignment) { showAlignment(alignment.matches[Number(row.dataset.align)]); return; }
    const crossing = event.target.closest('[data-skyline-az]');
    if (crossing) { chooseSkylineAzimuth(Number(crossing.dataset.skylineAz), Number(crossing.dataset.skylineAlt)); return; }
    const chart = event.target.closest('.coelum-skyline-chart');
    if (chart && terrain) {
      const pt = chart.createSVGPoint(); pt.x = event.clientX; pt.y = event.clientY;
      const v = pt.matrixTransform(chart.getScreenCTM().inverse()), az = skylineChartAzimuth(Number(chart.dataset.az0), v.x);
      if (az !== null) chooseSkylineAzimuth(Math.round(az * 10) / 10 % 360);
      return;
    }
    if (event.target.closest('[data-skyline-csv]')) {
      const sky = skylineNow();
      if (!sky) return;
      try { await navigator.clipboard.writeText(skylineCSV(sky)); say(translate('Skyline copied')); } catch { say(translate('Could not copy the skyline')); }
    }
  });
  panels.terrain.addEventListener('cancel', event => { event.preventDefault(); showPanel(null); });
  panels.terrain.addEventListener('click', event => { if (event.target === panels.terrain) {
    const rect = panels.terrain.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) showPanel(null);
  } });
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
    showPanel(null); lastTap = null;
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
  // A planet and its moons as in the moons() view (Mercury and Venus
  // alone), at the chart's time, over the whole view (in full screen, left
  // as it was on closing), with the planet's phase, size, magnitude and
  // distance; the ruler gives its scale. A fresh stage for each planet. A
  // moon tapped is found in the sky.
  let moons = null;
  const moonsLayer = $('.coelum-moonsview');
  const moonEventsList = moonEventsPanel($('.coelum-moon-events'), {
    formatTime: time => fallbackTimeMode ? formatSkyTime(time, timeZone()) : formatTime(time), timeZone: () => timeZone(),
    onClose: () => $('[data-action="moon-events"]').setAttribute('aria-expanded', 'false'),
    onSelect: (event) => { setTime(event.t); moons?.view.fit(); },
  });
  const positionMoonEvents = () => {
    const head = $('.coelum-moons-head');
    $('.coelum-moon-events').style.top = `${head.offsetTop + head.offsetHeight + 8}px`;
  };
  const sizeMoons = () => { if (moons) moons.view.size(Math.max(200, viewport.clientWidth), Math.max(200, viewport.clientHeight)); };
  const closeMoons = () => {
    if (!moons) return;
    moonEventsList.close();
    const restore = !moons.wasImmersive;
    moons = null; moonsLayer.hidden = true; root.classList.remove('coelum-moons-open');
    if (restore) fullscreen(false);
    draw(true);
  };
  const moonsData = () => {
    const o = frame.bodies.find((b) => b.body === moons.planet);
    if (!o) return;
    const lit = (1 + Math.cos(o.phase * R)) * 50, diameter = 2 * diskRadius(o) * 3600;
    const note = moons.planet !== 'mercury' && moons.planet !== 'venus' && !moonsInRange(moons.planet, frame.t) ? ` · moons only for ${moonSpan(moons.planet).join('–')}` : '';
    $('.coelum-moons-data').textContent = `${lit.toFixed(0)} % lit · ${diameter.toFixed(1)}″ · mag ${o.mag.toFixed(1).replace('-', '−')} · ${(o.dist / 149597870.7).toFixed(2)} au${note}`;
  };
  // The telescope view also offers Mars surface interaction.
  const marsSurface = () => {
    let features = [], labels = [], chosen = null, html = '';
    const card = $('.coelum-mars-detail');
    const clear = () => { chosen = null; card.hidden = true; moons?.view.redraw(); };
    return {
      clear,
      overlay({ sky, W, H, cx, cy, s, gpu }) {
        features = gpu && planetMap('mars')?.img ? projectMarsFeatures(sky, { x: W / 2 - cx * s, y: H / 2 + cy * s }, s, 0, W, H, chosen) : [];
        const selected = features.find((f) => f.key === chosen);
        if (!selected) { chosen = null; card.hidden = true; }
        else {
          const next = `<button type="button" class="coelum-btn coelum-btn-small coelum-panel-close" data-action="close-mars-feature" aria-label="Close feature details">${ICONS.close}</button>${marsFeatureDetails(selected)}`;
          if (next !== html) card.innerHTML = html = next;
          card.hidden = false;
        }
        let svg = '';
        if (selected?.outline) {
          let path = '', previous = null;
          for (const p of selected.outline) {
            if (p.visible) path += `${previous?.visible ? 'L' : 'M'}${p.x.toFixed(2)},${p.y.toFixed(2)}`;
            previous = p;
          }
          svg += `<path class="coelum-mars-outline" d="${path}"/>`;
        } else if (selected) svg += `<circle class="coelum-mars-outline" cx="${selected.x}" cy="${selected.y}" r="7"/>`;
        labels = placeLabels(features.filter((f) => f.label || f.key === chosen).sort((a, b) => Number(b.key === chosen)-Number(a.key === chosen) || Number(b.major)-Number(a.major) || b.size-a.size).slice(0, 28).map((f) => ({ ...f, size: 14, r: 2, priority: f.key === chosen ? -1 : f.major ? 1 : 2 })), {
          W, H, size: 14, symbols: [],
          draw: (f, x, y) => { svg += `<text class="coelum-mars-label" data-mars-feature="${f.key}" x="${x}" y="${y}">${esc(f.name)}</text>`; },
        });
        return svg;
      },
      pick(p) {
        const label = labels.find(({ box }) => p.x >= box[0] && p.x <= box[2] && p.y >= box[1] && p.y <= box[3]);
        const feature = label ? features.find((f) => f.key === label.name) : pickMarsFeature(features, p.x, p.y);
        if (!feature) return false;
        chosen = feature.key; moons.view.redraw(); return true;
      },
      focus(feature) {
        const state = marsFeatureState(moons.view.sky, feature), span = Math.min(viewport.clientWidth, viewport.clientHeight);
        const radius = Math.max(MARS_MIN_RADIUS * 1.3, Math.min(span*0.15, 90)*3396.19/Math.max(1, feature.extent || 3396.19));
        if (state.visible && state.sunlit) {
          chosen = feature.key; moons.view.focus(state.v[0], state.v[1], radius);
        } else {
          moons.view.focus(0, 0, radius);
          say(!state.visible ? `${feature.name} is on the far side of Mars.` : `${feature.name} is not currently illuminated.`);
        }
      },
    };
  };
  const showMoons = (planet, feature = null) => {
    stopCamera();
    moonSizing.hidden = true;
    moonEventsList.close();
    const stage = $('.coelum-moons-stage');
    stage.innerHTML = '<canvas class="sky-canvas"></canvas><svg class="sky-svg sky-full" role="img"></svg>';
    const sky = moonSystem(planet, t, null, observerOrigin(place) === 'topocentric' ? null : place), name = planet[0].toUpperCase() + planet.slice(1);
    $('.coelum-moons-tap').hidden = !sky.moons.length;
    $('[data-action="moon-events"]').hidden = !sky.moons.length;
    $('.coelum-mars-tap').hidden = planet !== 'mars';
    const surface = planet === 'mars' ? marsSurface() : null;
    $('.coelum-mars-detail').hidden = true;
    stage.querySelector('svg').setAttribute('aria-label', `${name} and its moons`);
    $('.coelum-moons-title').textContent = hasMoons({ body: planet }) ? `Moons of ${name}` : name;
    showPanel(null);
    const wasImmersive = moons ? moons.wasImmersive : immersive();
    if (!immersive()) fullscreen(true);
    moonsLayer.hidden = false; root.classList.add('coelum-moons-open');
    updateUI(true);
    moons = { planet, t, wasImmersive, view: moonsView(stage, sky, { onTap: (m) => { closeMoons(); select(m.name, { details: true }); const o = findObject(frame, m.name); if (o) goTo(o); draw(); }, bar: false, onScale: showRuler, top: 64, onOverlay: surface?.overlay, onPoint: surface?.pick }), surface };
    sizeMoons(); moonsData();
    if (feature) surface?.focus(feature);
  };
  const followMoons = () => {
    if (!moons || moons.t === t) return;
    moonEventsList.close();
    moons.t = t;
    moons.view.set(moonSystem(moons.planet, t, null, observerOrigin(place) === 'topocentric' ? null : place), playing);
    moonsData();
  };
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
    for (const box of root.querySelectorAll('[data-clouds-shown]')) { box.disabled = !surface || !layers.sky.atmosphere; box.checked = !box.disabled && cloudsShown; }
    for (const button of root.querySelectorAll('[data-toggle-layer]')) {
      const key = button.dataset.toggleLayer;
      button.disabled = !surface && ['ground', 'atmosphere', 'horizontal'].includes(key);
      if (key === 'atmosphere') {
        // Three states: atmosphere and clouds, clear sky, off.
        const state = button.disabled || !layers.sky.atmosphere ? 'off' : cloudsShown ? 'clouds' : 'air';
        const names = { clouds: 'Atmosphere and clouds', air: 'Clear sky', off: 'Off' }, next = { clouds: 'air', air: 'off', off: 'clouds' }[state];
        button.setAttribute('aria-pressed', String(state !== 'off'));
        if (button.dataset.atmosphereState !== state) { button.innerHTML = LAYER_ICONS[state === 'clouds' ? 'atmosphereClouds' : state === 'air' ? 'atmosphere' : 'atmosphereOff']; button.dataset.atmosphereState = state; }
        button.setAttribute('aria-label', `Atmosphere: ${names[state]}. Next: ${names[next].toLowerCase()}`); button.title = `Atmosphere: ${names[state]} · Hold to configure`;
        continue;
      }
      const on = !button.disabled && Boolean(key === 'peakNames' ? appearance.peakNames : layers[mode][key]);
      button.setAttribute('aria-pressed', String(on));
      if (key === 'peakNames') {
        const state = peakDisplay(), next = state === 'labels' ? 'positions only' : state === 'positions' ? 'off' : 'positions and labels';
        const label = `Peaks: ${state === 'labels' ? 'Positions and labels' : state === 'positions' ? 'Positions only' : 'Off'}. Next: ${next}`;
        if (button.dataset.peakDisplay !== state) {
          button.innerHTML = LAYER_ICONS[state === 'labels' ? 'peakNames' : state === 'positions' ? 'peakPositions' : 'peaksOff'];
          button.dataset.peakDisplay = state;
        }
        button.classList.toggle('coelum-peaks-muted', !surface || !layers.sky.ground || horizon !== 'terrain');
        button.title = `${label} · Hold to configure`; button.setAttribute('aria-label', label);
        button.setAttribute('aria-busy', String(Boolean(terrainNamesJob)));
      }
      if (key === 'ground') {
        const shape = terrainJob ? 'terrain' : horizon;
        const state = on ? shape === 'terrain' ? 'Local terrain' : 'Flat' : 'Off';
        const label = `Ground: ${state}. Next: ${!on ? 'local terrain' : shape === 'terrain' ? 'flat' : 'off'}`;
        if (button.dataset.groundShape !== shape) {
          button.innerHTML = LAYER_ICONS[shape === 'terrain' ? 'terrain' : 'ground'];
          button.dataset.groundShape = shape;
        }
        button.title = `${label} · Hold to configure`; button.setAttribute('aria-label', label);
        button.setAttribute('aria-busy', String(Boolean(terrainJob)));
        button.dataset.terrainPhase = terrainJob ? terrainPhase : '';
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
  // Fainter stars: the stored selection and relative space for each limit.
  const faintNote = $('.coelum-faint-note');
  const showFaint = (text) => {
    const n = faintCount();
    faintNote.textContent = text || (n ? `${n.toLocaleString('en')} more stars stored on this device (${STAR_FILES[faintVariant]?.label || 'downloaded'}); they appear as you zoom in.` : 'Only stars to magnitude 6 are built in. Download more to see fainter ones when zoomed in; they stay on this device for offline use.');
    for (const radio of root.querySelectorAll('input[data-download]')) {
      radio.checked = radio.value === faintVariant;
      const delta = STAR_FILES[radio.value].bytes - faintBytes;
      const space = root.querySelector(`[data-catalog-space="${radio.value}"]`);
      space.textContent = `${delta > 0 ? '+ ' : delta < 0 ? '− ' : ''}${(Math.abs(delta) / 1e6).toFixed(1)} MB`;
      $('[data-catalog-select]').querySelector(`option[value="${radio.value}"]`).textContent = `${radio.value} · ${space.textContent}`;
    }
    $('[data-catalog-select]').value = faintVariant || '';
    $('[data-download="remove"]').hidden = !n;
    $('[data-download="refresh"]').hidden = !n || faintHasRadialVelocities();
    if (n && !faintHasRadialVelocities() && !text) faintNote.textContent += ' Update this download to include measured radial velocities.';
    syncLayers();
  };
  const showOpenNGC = (text) => {
    const count = openNGCCount();
    $('[data-openngc-note]').textContent = text || (count ? `${count.toLocaleString('en')} deep-sky objects available. Fainter symbols appear as you zoom in; search finds every object. Kept for offline use when device storage is available.` : '232 Messier and named objects are built in. Download OpenNGC (0.85 MB) for over 13,000 objects, kept for offline use.');
    $('[data-openngc="download"]').hidden = !!count;
    $('[data-openngc="remove"]').hidden = !count;
  };
  let deepBusy = false;
  const changeOpenNGC = async (action) => {
    if (deepBusy) return;
    deepBusy = true;
    for (const button of root.querySelectorAll('[data-openngc]')) button.disabled = true;
    showOpenNGC(action === 'remove' ? 'Removing OpenNGC…' : 'Downloading OpenNGC…');
    try {
      if (action === 'remove') await removeOpenNGC(); else await downloadOpenNGC();
      showOpenNGC();
      animator = null; draw(true);
    } catch (e) { showOpenNGC(`${e.message}. Try again when online.`); }
    deepBusy = false;
    for (const button of root.querySelectorAll('[data-openngc]')) button.disabled = false;
  };
  let catalogBusy = false;
  const changeFaintCatalog = async (variant) => {
    const refresh = variant === 'refresh';
    if (refresh) variant = faintVariant;
    if (catalogBusy || variant === faintVariant && !refresh) return;
    catalogBusy = true;
    for (const control of root.querySelectorAll('[data-download], [data-catalog-select]')) control.disabled = true;
    try {
      await loadFaintStars();
      if (variant === 'remove') await removeFaintStars();
      else if (refresh || variant !== faintVariant) await downloadFaintStars(variant, (f) => showFaint(`Downloading ${STAR_FILES[variant].label}… ${Math.floor(f * 100)}%`));
      showFaint();
    } catch (e) { showFaint(`${e.message}. Try again when online.`); }
    catalogBusy = false;
    for (const control of root.querySelectorAll('[data-download], [data-catalog-select]')) control.disabled = false;
    animator = null; draw(true);
  };
  let moonDetailBusy = false, moonDetailHigh = false;
  const showMoonDetail = (message) => {
    const high = moonDetailHigh;
    $('[data-moon-detail-note]').textContent = message || (high ? MOON_DETAIL_SAVED : MOON_DETAIL_NOTE);
    $('[data-moon-detail="download"]').hidden = Boolean(high);
    $('[data-moon-detail="remove"]').hidden = !high;
    for (const button of root.querySelectorAll('[data-moon-detail]')) button.disabled = moonDetailBusy;
  };
  const changeMoonDetail = async (action) => {
    if (moonDetailBusy) return;
    moonDetailBusy = true; showMoonDetail();
    let error;
    try {
      if (action === 'remove') await removeMoonDetail();
      else await downloadMoonDetail(showMoonDetail);
    } catch (e) { error = `${e.message}. The current Moon maps are still available; try again when online or free some device storage.`; }
    moonDetailHigh = await moonDetailStored();
    moonDetailBusy = false; showMoonDetail(error);
    animator = null; draw(true);
  };
  moonDetailStored().then((high) => { if (root.isConnected && !moonDetailBusy) { moonDetailHigh = high; showMoonDetail(); } });
  // Satellites: the groups chosen, how many, how old their elements are;
  // a new catalog redraws the sky.
  const satelliteNote = $('.coelum-satellite-note');
  const showSatellites = () => {
    const st = satelliteStatus(), groups = chosenGroups();
    for (const box of root.querySelectorAll('[data-satellite-group]')) box.checked = groups.includes(box.dataset.satelliteGroup);
    const age = st.fetched && (Date.now() - st.fetched) / 3600e3;
    satelliteNote.textContent = st.busy ? 'Getting the elements from CelesTrak…'
      : !groups.length ? 'No satellites chosen.'
      : `${st.count} satellites${age !== null && age !== undefined ? `, from CelesTrak ${age < 1 ? 'under an hour' : age < 48 ? `${Math.round(age)} hours` : `${Math.round(age / 24)} days`} ago` : ''}; updated once a day when online, kept for offline use.${st.error ? ` ${st.error}.` : ''}`;
    $('[data-satellites="update"]').disabled = st.busy;
  };
  const stopSatellites = onSatellites((list) => {
    setSatellites(list); animator = null;
    if (root.isConnected) { showSatellites(); if (!playing) draw(true); }
  });

  // The bright comets at the date shown, and the state of their orbits.
  const cometsNow = $('[data-comets-now]'), cometsNote = $('[data-comets-note]'), cometsUpdate = $('[data-comets="update"]');
  const showComets = () => {
    const st = cometStatus(), shown = frame.bodies.filter((o) => o.bright && !o.outOfRange).sort((a, b) => a.mag - b.mag);
    const set = (el, text) => { if (el.dataset.text !== text) { el.dataset.text = text; el.textContent = text; } };
    set(cometsNow, !st.count ? 'The list of comets is not on this device yet.' : shown.length ? `At this date: ${shown.map((o) => `${o.name} (${o.mag.toFixed(1)})`).join(', ')}.` : 'None is that bright at this date.');
    set(cometsNote, st.busy ? 'Getting the comets from the Minor Planet Center…'
      : `${st.fetched ? `Orbits from the Minor Planet Center, ${new Date(st.fetched).toISOString().slice(0, 10)}. ` : ''}Updated once a day when online, kept for offline use.${st.error ? ` ${st.error}.` : ''}`);
    cometsUpdate.disabled = st.busy;
  };
  const stopComets = onComets((list) => {
    if (!root.isConnected) return;
    if (!cometStatus().busy) { setComets(list); animator = null; if (!playing) draw(true); }
    showComets();
  });

  // Local terrain is generated in a cancellable worker and retained offline.
  const terrainNote = $('.coelum-terrain-note');
  let terrainJob = null, terrainNamesJob = null, terrainRestoreSerial = 0, terrainPhase = '';
  const cancelTerrainNames = () => { terrainNamesJob?.abort(); terrainNamesJob = null; if (terrainNames?.status === 'loading') terrainNames = null; syncLayers(); };
  const cancelTerrain = () => { terrainRestoreSerial++; terrainJob?.abort(); terrainJob = null; cancelTerrainNames(); };
  const choosePeakDisplay = (state) => {
    appearance = terrainAppearance({ ...appearance, peakNames: state !== 'off', peakLabels: state === 'labels' });
    appearanceControls(); applyHorizon(); syncLayers(); draw();
    if (terrainNameGroups(appearance).length) void loadCurrentTerrainNames(); else cancelTerrainNames();
    showTerrain();
  };
  const appearanceControls = () => {
    for (const el of root.querySelectorAll('[data-terrain-setting]')) {
      const key = el.dataset.terrainSetting;
      if (el.type === 'checkbox') el.checked = appearance[key]; else el.value = appearance[key];
    }
    for (const el of root.querySelectorAll('[data-terrain-output]')) el.value = `${Math.round((appearance[el.dataset.terrainOutput] + 2) * 25)}%`;
  };
  appearanceControls();
  root.addEventListener('input', ev => {
    const key = ev.target.dataset.terrainSetting;
    if (!key) return;
    appearance = terrainAppearance({ ...appearance, ...(key === 'peakNames' && ev.target.checked ? { peakLabels: true } : {}), [key]: ev.target.type === 'checkbox' ? ev.target.checked : ev.target.type === 'range' ? Number(ev.target.value) : ev.target.value });
    appearanceControls(); applyHorizon(); syncLayers(); draw();
    if (Object.values(TERRAIN_NAME_GROUPS).includes(key)) { if (terrainNameGroups(appearance).length) void loadCurrentTerrainNames(); else cancelTerrainNames(); showTerrain(); }
  });
  const showTerrain = (text) => {
    terrainNote.hidden = false;
    const buttons = `<span class="coelum-chips"><button type="button" class="coelum-chip" data-terrain="refresh">Download terrain</button><button type="button" class="coelum-chip" data-terrain="forget">Forget</button>${terrain && observerOrigin(place) === 'topocentric' ? '<button type="button" class="coelum-chip" data-terrain="declinations">Skyline declinations</button>' : ''}</span>`;
    // One element per sentence, for the page's translation (i18n.js).
    const sentence = (text) => `<span>${esc(text)}</span>`;
    const note = terrainSurface ? [
      'The terrain around this place, from Mapterhorn elevation models out to 150 km.',
      terrainSurface.persisted ? 'Saved for offline use.' : terrainSurface.persisted === undefined ? 'Saving for offline use…' : 'Available this session; offline storage did not respond (closing and reopening Coelum usually fixes this).',
      terrainSurface.eye < terrainSurface.pointGround && `This place’s elevation (${Math.round(terrainSurface.eye - EYE_HEIGHT)} m) is below the terrain model’s ground here (${Math.round(terrainSurface.pointGround)} m); set it in the Place panel.`,
      terrainSurface.metrics.samplingCoverage?.fallbackSamples && 'Some areas use coarser source coverage.',
      terrainSurface.metrics.geometryRevision !== TERRAIN_GEOMETRY_REVISION && 'Download terrain again for finer mountain detail.',
    ].filter(Boolean).map(sentence).join(' ') : sentence(terrain ? 'A saved skyline is available. Download the mountain surfaces for shading and shadows.' : 'Download local mountains and their horizon (typically 30–50 MB), then use them offline. Source detail varies; buildings and trees are excluded.');
    const names = terrainNames?.surface === terrainSurface ? terrainNames : null;
    const nameNote = !terrainSurface || !terrainNameGroups(appearance).length ? '' : names?.status === 'ready'
      ? `${sentence(`Ground labels: ${names.features.filter(f => terrainFeatureEnabled(f, appearance)).length} visible.`)} ${sentence(names.persisted ? 'Names saved for offline use.' : 'Names available this session.')}`
      : names?.status === 'error' ? `${sentence('Ground labels unavailable:')} ${sentence(names.error)}.` : names?.status === 'loading' ? sentence(names.phase || 'Loading ground labels…') : '';
    terrainNote.innerHTML = text || note + buttons;
    $('[data-ground-label-note]').innerHTML = !terrainSurface ? sentence('Load local terrain in Horizon before downloading ground labels.') : nameNote || sentence('Download selected ground labels from OpenStreetMap and GeoNames for offline use.');
    $('[data-terrain="names"]').disabled = !terrainSurface || !terrainNameGroups(appearance).length || Boolean(terrainNamesJob);
  };
  const loadCurrentTerrainNames = async (refresh = false) => {
    if (horizon !== 'terrain' || !terrainSurface || !terrainNameGroups(appearance).length) return;
    const groups = terrainNameGroups(appearance);
    // Let an active category finish; additional switches queue only the missing
    // categories afterward instead of throwing away a download in progress.
    if (terrainNamesJob) return;
    if (!refresh && terrainNames?.surface === terrainSurface && terrainNames.status === 'ready' && groups.every(group => terrainNames.groups?.includes(group))) return;
    cancelTerrainNames();
    const job = new AbortController(), requestedSurface = terrainSurface;
    const previous = terrainNames?.surface === requestedSurface ? terrainNames.features : [];
    terrainNamesJob = job; terrainNames = { surface: requestedSurface, status: 'loading', features: previous, groups };
    applyHorizon(); syncLayers(); showTerrain(); draw();
    try {
      const result = await prepareTerrainNames(requestedSurface, { signal: job.signal, refresh, groups, onProgress: phase => {
        if (terrainNamesJob === job) { terrainNames.phase = phase; showTerrain(); }
      } });
      if (!root.isConnected || terrainNamesJob !== job || requestedSurface !== terrainSurface) return;
      terrainNames = { ...result, surface: requestedSurface, status: 'ready', groups };
    } catch (e) {
      if (!root.isConnected || terrainNamesJob !== job || requestedSurface !== terrainSurface) return;
      terrainNames = { surface: requestedSurface, status: 'error', features: [], error: e.message };
    }
    if (terrainNamesJob === job) terrainNamesJob = null;
    if (document.activeElement === input && input.value) updateSearch();
    applyHorizon(); syncLayers(); showTerrain(); draw();
    if (terrainNames?.status === 'ready' && terrainNameGroups(appearance).some(group => !groups.includes(group))) void loadCurrentTerrainNames();
  };
  const restoreCurrentTerrain = async () => {
    const serial = ++terrainRestoreSerial;
    if (observerOrigin(place) !== 'topocentric') return;
    const key = terrainKey(place), data = await restoreTerrain([...place]);
    if (!root.isConnected || serial !== terrainRestoreSerial || key !== terrainKey(place) || terrainJob || !data) return;
    terrainSurface = data; setTerrain(data.profile); applyHorizon(); syncLayers(); showTerrain(); draw();
    void loadCurrentTerrainNames();
  };
  const chooseHorizon = async (value, refresh = false) => {
    if (value === 'terrain' && observerOrigin(place) !== 'topocentric') { say('Choose a location on Earth to use terrain.'); return; }
    if (value !== 'terrain') { cancelTerrain(); releaseTerrainRaster(ctx); }
    if (value === 'terrain') {
      if (terrainJob) return;
      const needsSurface = !terrainSurface || refresh;
      if (needsSurface) { cancelTerrainNames(); terrainNames = null; }
      const job = new AbortController(), requestedPlace = [...place], key = terrainKey(place);
      terrainJob = job; terrainPhase = needsSurface ? 'download' : 'render'; syncLayers();
      showTerrain('Preparing terrain… <button type="button" class="coelum-chip" data-terrain="cancel">Cancel</button>');
      // Paint the selected, breathing icon before restoring or uploading a
      // cached surface: its first GPU draw can block a slow phone for seconds.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (terrainJob !== job || !root.isConnected || key !== terrainKey(place)) return;
      try {
        if (needsSurface) {
          if (terrainNameGroups(appearance).length) void prefetchTerrainNames(requestedPlace, { groups: terrainNameGroups(appearance), signal: job.signal });
          const data = await prepareTerrain(requestedPlace, { signal: job.signal, refresh, onCover: surface => { if (root.isConnected && terrainSurface === surface) draw(); }, onSaved: surface => { if (root.isConnected && terrainSurface === surface) showTerrain(); }, progress: text => {
            if (terrainJob === job && root.isConnected && key === terrainKey(place)) showTerrain(`${esc(text)} <button type="button" class="coelum-chip" data-terrain="cancel">Cancel</button>`);
          } });
          if (terrainJob !== job || !root.isConnected || key !== terrainKey(place)) return;
          terrainPhase = 'render'; syncLayers();
          // Let the faster pulse paint before the first terrain draw.
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          if (terrainJob !== job || !root.isConnected || key !== terrainKey(place)) return;
          terrainSurface = data; setTerrain(data.profile);
        }
      } catch (e) {
        if (terrainJob !== job || !root.isConnected || key !== terrainKey(place)) return;
        terrainJob = null; syncLayers(); say(e.message); showTerrain(`<span>${esc(e.message)}.</span>${navigator.onLine === false ? ' <span>Local terrain needs a connection for its first download.</span>' : ''} <button type="button" class="coelum-chip" data-terrain="refresh">Try again</button>`); return;
      }
    }
    horizon = value;
    try { localStorage.setItem('imks-coelum-horizon', value); } catch { /* private mode */ }
    applyHorizon(); syncLayers(); showTerrain(); draw();
    if (value === 'terrain') { terrainJob = null; syncLayers(); }
    if (value === 'terrain') void loadCurrentTerrainNames(refresh);
  };
  // A new place keeps the chosen horizon: local terrain is restored, or built
  // (tiles kept from nearby places are not downloaded again).
  const terrainForPlace = () => {
    if (horizon === 'terrain' && observerOrigin(place) === 'topocentric') void chooseHorizon('terrain');
    else void restoreCurrentTerrain();
  };
  // Date and time: a field on the device's clock, and the day's events of
  // the Sun (with twilights) and the Moon at the place.
  const timeInput = $('[data-time-input]'), wheelRoot = $('[data-time-wheels]'), dateMode = $('[data-time-date-mode]'), events = $('.coelum-events');
  const pad = (n) => String(n).padStart(2, '0');
  let fallbackTimeMode = null, fallbackZone = null;
  const detectedZone = () => {
    const zone = observerOrigin(place) === 'topocentric' ? timezoneAt(place[0], place[1]) || tzlookup(place[0], place[1]) : 'UTC';
    return validSkyZone(zone) ? zone : 'UTC';
  };
  const timeZone = () => {
    const zone = fallbackTimeMode === 'utc' ? 'UTC' : fallbackTimeMode === 'device' ? 'device' : fallbackTimeMode === 'location' ? fallbackZone || detectedZone() : options.timeZone?.() || 'device';
    return zone === 'utc' ? 'UTC' : zone;
  };
  const locationTimeZone = () => options.placeTimeZone?.() || { detected: detectedZone(), override: fallbackZone };
  const timeUTC = () => timeZone() === 'UTC';
  const clock = (time) => skyClock(time, timeZone(), true);
  const EVENTS = [
    ['Astr. dawn', 'sun', true, -18], ['Naut. dawn', 'sun', true, -12], ['Civil dawn', 'sun', true, -6], ['Sunrise', 'sun', true, null],
    ['Sunset', 'sun', false, null], ['Civil dusk', 'sun', false, -6], ['Naut. dusk', 'sun', false, -12], ['Astr. dusk', 'sun', false, -18],
    ['Moonrise', 'moon', true, null], ['Moonset', 'moon', false, null],
  ];
  let eventsDay = null;
  let datedEvents = false;
  let keyboardDate = false;
  let pendingDateTime = null;
  const syncDateInput = () => {
    timeInput.value = skyTimeInput(t, timeZone(), true);
    timeInput.readOnly = !keyboardDate;
  };
  const showTime = () => {
    if (document.activeElement !== timeInput) syncDateInput();
    const mode = fallbackTimeMode || options.timeMode?.() || (timeUTC() ? 'utc' : 'device');
    const locationZone = locationTimeZone();
    const zoneLabel = skyTimeZone(t, locationZone.override || locationZone.detected);
    $('[data-local-timezone]').textContent = zoneLabel;
    localButton.title = `Local: ${zoneLabel}`;
    for (const button of root.querySelectorAll('[data-time-zone]')) button.setAttribute('aria-pressed', String(button.dataset.timeZone === mode));
    $('.coelum-events-head').textContent = datedEvents ? `Events of ${skyTimeInput(t, timeZone()).split(' ')[0]}` : 'Events of the day';
    const [start, end] = skyDayBounds(t, timeZone()), key = `${start},${end},${place.join(',')},${airPreferences.temperature},${airPreferences.pressure},${Boolean(airForecast)}`;
    if (key === eventsDay) return;
    eventsDay = key;
    if (observerOrigin(place) !== 'topocentric') { events.innerHTML = '<p class="coelum-panel-note">Rise, set and twilight times require a location on Earth’s surface.</p>'; return; }
    const found = EVENTS.map(([label, body, rising, h0]) => {
      // through the air the sky is drawn with, over a level horizon
      const e = riseSet(body, start, place, rising, h0, { settings: airPreferences, forecast: true });
      return e && e.t < end ? { label, t: e.t } : { label, t: null };
    });
    events.innerHTML = found.filter((e) => e.t !== null).sort((a, b) => a.t - b.t).map((e) => {
      const time = clock(e.t);
      return `<button type="button" class="coelum-chip" data-time-event="${e.t}"><span>${esc(e.label)}</span> <time>${esc(time.slice(0, 5))}<span class="coelum-event-seconds">${esc(time.slice(5))}</span></time></button>`;
    }).join('');
  };
  // Calendar and ΔT shift: the selects, and ΔT at the chart's date
  const duration = (x) => (x < 120 ? `${x.toFixed(1)} s` : x < 7200 ? `${(x / 60).toFixed(1)} min` : `${(x / 3600).toFixed(2)} h`);
  const syncTimeSettings = () => {
    $('[data-calendar]').value = skyCalendar();
    $('[data-delta-t]').value = String(deltaTShift());
    const year = 2000 + (t / 86400 + 2440587.5 - 2451545) / 365.25, k = deltaTShift(), error = deltaTError(year), model = deltaT(year) - k * error;
    const sign = model < 0 ? '−' : '';
    $('[data-delta-t-note]').textContent = `At the chart’s date ΔT is ${sign}${duration(Math.abs(model))} ± ${duration(error)}${k ? `; in use, ${sigma(k)}: ${deltaT(year) < 0 ? '−' : ''}${duration(Math.abs(deltaT(year)))}` : ''}.`;
  };
  const chooseTimeSettings = ({ calendar, shift } = {}) => {
    if (calendar !== undefined) {
      setSkyCalendar(calendar);
      try { localStorage.setItem('imks-coelum-calendar', skyCalendar()); } catch { /* private mode */ }
    }
    if (shift !== undefined) {
      setDeltaTShift(shift);
      try { localStorage.setItem('imks-coelum-delta-t', String(deltaTShift())); } catch { /* private mode */ }
    }
    syncTimeSettings();
    closeDateWheels(false);
    eventsDay = null;
    if (playing) pause(); else draw(true);
    if (!panels.time.hidden) showTime();
  };
  syncTimeSettings();
  $('[data-settings-section="calendar"]').addEventListener('toggle', (ev) => { if (ev.target.open) syncTimeSettings(); });
  const setTime = (time, keepDateWheels = false) => {
    timeInput.setCustomValidity('');
    if (!keepDateWheels) closeDateWheels(false);
    jumpTime(time);
    if (playing) pause(); else draw(true);
    if (!panels.time.hidden) showTime();
  };
  const stepEventDay = seconds => { datedEvents = true; setTime(t + seconds); };
  const eventDays = $('.coelum-event-days');
  let eventSwipe = null, suppressEventClick = false;
  eventDays.addEventListener('pointerdown', ev => {
    eventSwipe = ev.isPrimary && ev.button === 0 ? { id: ev.pointerId, x: ev.clientX, y: ev.clientY } : null;
    suppressEventClick = false;
  });
  eventDays.addEventListener('pointermove', ev => {
    if (ev.pointerId !== eventSwipe?.id) return;
    const dx = Math.abs(ev.clientX - eventSwipe.x), dy = Math.abs(ev.clientY - eventSwipe.y);
    if (dx > 12 && dx > dy * 1.3) {
      eventDays.setPointerCapture(ev.pointerId);
      suppressEventClick = true;
      ev.preventDefault();
    }
  });
  eventDays.addEventListener('pointerup', ev => {
    if (ev.pointerId !== eventSwipe?.id) return;
    const dx = ev.clientX - eventSwipe.x, dy = ev.clientY - eventSwipe.y;
    eventSwipe = null;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      suppressEventClick = true;
      stepEventDay(dx < 0 ? 86400 : -86400);
    }
  });
  eventDays.addEventListener('pointercancel', () => { eventSwipe = null; });
  eventDays.addEventListener('lostpointercapture', ev => {
    if (ev.target === eventDays) eventSwipe = null;
  });
  // Swiping across an event must not also jump to that event's time.
  eventDays.addEventListener('click', ev => {
    if (suppressEventClick) { ev.preventDefault(); ev.stopPropagation(); suppressEventClick = false; }
  }, { capture: true });
  const zoneDialog = $('[data-timezone-dialog]');
  const localButton = $('[data-time-zone="location"]');
  const closeTimezoneMap = (focus = true) => {
    timezoneMap.destroy();
    if (zoneDialog.open) zoneDialog.close();
    zoneDialog.hidden = true;
    if (focus) localButton.focus({ preventScroll: true });
  };
  const changeTimeMode = mode => {
    closeDateWheels(false);
    if (options.onTimeZone) options.onTimeZone(mode); else fallbackTimeMode = mode;
    eventsDay = null; timeInput.setCustomValidity(''); syncDateInput(); showTime(); updateUI(true);
  };
  const timezoneMap = mountTimezoneMap(zoneDialog, {
    apply: value => {
      if (options.onPlaceTimeZone) options.onPlaceTimeZone(value); else fallbackZone = value;
      changeTimeMode('location');
    },
    close: () => closeTimezoneMap(),
  });
  for (const button of root.querySelectorAll('[data-time-zone]')) button.addEventListener('click', () => {
    const mode = button.dataset.timeZone;
    changeTimeMode(mode);
    if (mode !== 'location') return;
    zoneDialog.hidden = false; zoneDialog.showModal();
    timezoneMap.open({ time: t, ...locationTimeZone(), place });
  });
  const closeDateWheels = (focus = true) => {
    const time = pendingDateTime;
    pendingDateTime = null;
    if (wheelRoot.open) wheelRoot.close();
    wheelRoot.hidden = true;
    timeInput.setAttribute('aria-expanded', 'false');
    if (time !== null && time !== t) { setTime(time, true); syncDateInput(); }
    if (focus) timeInput.focus({ preventScroll: true });
  };
  const dateWheels = mountSkyDateWheels(wheelRoot, {
    apply: value => {
      const time = parseSkyInput(value, timeZone());
      if (!Number.isFinite(time) || limitTime(time) !== time) return `Choose a valid date in this timezone, within UTC years ${SKY_YEARS}. Daylight-saving gaps are unavailable.`;
      // Validate while scrolling; redraw the sky and daily events only on close.
      pendingDateTime = time;
      return '';
    },
    close: () => closeDateWheels(),
  });
  const openDateWheels = () => {
    if (keyboardDate || wheelRoot.open) return;
    wheelRoot.hidden = false;
    wheelRoot.showModal();
    dateWheels.open(skyTimeInput(t, timeZone(), true));
    timeInput.setAttribute('aria-expanded', 'true');
  };
  timeInput.addEventListener('click', openDateWheels);
  timeInput.addEventListener('keydown', event => {
    if (!keyboardDate && ['Enter', ' ', 'ArrowDown'].includes(event.key)) { event.preventDefault(); openDateWheels(); }
  });
  wheelRoot.addEventListener('cancel', event => { event.preventDefault(); closeDateWheels(); });
  dateMode.addEventListener('click', () => {
    closeDateWheels(false);
    keyboardDate = true; syncDateInput();
    timeInput.focus();
  });
  timeInput.addEventListener('blur', () => {
    keyboardDate = false;
    timeInput.readOnly = true;
  });
  timeInput.addEventListener('keydown', event => {
    if (!keyboardDate) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      timeInput.setCustomValidity(''); syncDateInput(); timeInput.blur();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      timeInput.dispatchEvent(new Event('change'));
      if (timeInput.checkValidity()) timeInput.blur();
    }
  });
  timeInput.addEventListener('input', () => timeInput.setCustomValidity(''));
  timeInput.addEventListener('change', () => {
    const time = parseSkyInput(timeInput.value, timeZone());
    const valid = Number.isFinite(time) && limitTime(time) === time;
    timeInput.setCustomValidity(valid ? '' : translate(`Enter a valid date in the selected timezone as YYYY-MM-DD hh:mm:ss, within UTC years ${SKY_YEARS}.`));
    if (valid) { setTime(time); syncDateInput(); } else timeInput.reportValidity();
  });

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
    cancelTerrain(); terrainSurface = null; terrainNames = null; releaseTerrainRaster(ctx);
    clearTrajectoryHistory();
    catalogOrigin = null;
    place = [p.lat, p.lon, h, ...(origin === 'topocentric' ? [] : [origin])]; placeLabel = origin === 'barycentric' ? 'Sun' : p.name.split(',').slice(0, 2).join(',');
    if (p.repairOriginal) { model.place = [...place]; model.label = placeLabel; }
    setTerrain(observerOrigin(place) === 'topocentric' ? storedTerrainHorizon(place) || storedHorizon(place) : null);
    applyHorizon(); syncLayers(); showTerrain(); terrainForPlace();
    if (views.sky?.auto) views.sky = null;
    eventsDay = null; placeStatus.textContent = '';
    options.onPlace?.([...place], placeLabel);
    if (p.keepPanel) showElevation(); else showPanel(null);
    animator = null;
    if (origin !== 'topocentric' && mount === 'altaz') { mountSwitch.reset('equatorial'); setMount('equatorial'); }
    showMount();
    if (playing) pause(); else draw(true);
  };
  // The ground elevation of the current place: shown, editable, or automatic.
  const elevationInput = $('[data-place-elevation]');
  const showElevation = () => {
    const ground = observerOrigin(place) === 'topocentric';
    $('[data-place-elevation-row]').hidden = !ground;
    elevationInput.setCustomValidity('');
    if (ground && document.activeElement !== elevationInput) elevationInput.value = Number.isFinite(place[2]) ? String(Math.round(place[2] * 10) / 10) : '';
  };
  elevationInput.addEventListener('input', () => elevationInput.setCustomValidity(''));
  elevationInput.addEventListener('change', async () => {
    const h = Number(elevationInput.value.replace('−', '-'));
    if (elevationInput.value.trim() === '' || !Number.isFinite(h) || h < -500 || h > 9000) { elevationInput.setCustomValidity(translate('Enter the ground elevation in metres, between −500 and 9000.')); elevationInput.reportValidity(); return; }
    if (h === place[2]) return;
    await setPlace({ lat: place[0], lon: place[1], h, name: placeLabel, keepPanel: true });
  });
  $('[data-reset-place-elevation]').addEventListener('click', () => setPlace({ lat: place[0], lon: place[1], h: null, name: placeLabel, keepPanel: true }));
  const showPlaceMap = () => {
    showPanel('map');
    const preferences = new Map();
    placeMap = mountMap($('.coelum-map-body'), { place: place.slice(0, 2), penN: [], penS: [], band: [], center: [] }, {
      store: { get: (key, fallback) => preferences.get(key) ?? fallback, set: (key, value) => preferences.set(key, value) },
      toast: (message) => say(message),
    }, { onSelectPlace: async ([lat, lon]) => {
      try { await setPlace({ lat, lon, h: null, name: `${lat.toFixed(3)}°, ${lon.toFixed(3)}°` }); }
      catch (e) { say(e.message); }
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
    if (notify) say('Finding your position…');
    try {
      const c = await here();
      await setPlace({ lat: c.latitude, lon: c.longitude, h: null, name: `${c.latitude.toFixed(3)}°, ${c.longitude.toFixed(3)}°` });
    } catch (e) {
      placeStatus.textContent = e.message;
      if (notify) say(e.message);
    }
  };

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
  let orient = null, orientationRequest = 0, phoneLevel = false;
  // The sky's scale fitting the camera's whole frame: set when the overlay
  // starts, and again (keeping any zoom) when the frame or the screen
  // changes shape, as when the phone turns.
  let cameraFit = null;
  const fitCamera = (first = false) => {
    const video = camera.video;
    if (!camera.active || camera.pending || !video?.videoWidth) { cameraFit = null; return; }
    if (!first && !cameraFit) return;
    const key = `${video.videoWidth}x${video.videoHeight}|${size}x${height}`;
    if (!first && cameraFit.key === key) return;
    const fit = camera.geometry(size, height).radius / skyRadius(size, height, 1), v = skyView();
    v.scale = Math.max(.6, Math.min(SKY_MAX, first ? fit : v.scale * fit / cameraFit.fit));
    v.auto = false;
    cameraFit = { key, fit };
  };
  const syncCameraUI = () => {
    const starting = camera.pending || (camera.active && !orient);
    const active = camera.active && !starting;
    root.classList.toggle('coelum-camera-on', active);
    root.dataset.camera = starting ? 'starting' : active ? 'on' : 'off';
    $('[data-action="camera-close"]').hidden = !active && !starting;
    $('[data-action="camera-lens"]').hidden = !active;
    if (!active && lensUI?.open) lensUI.show(false);
    if (active) { const before = cameraFit?.key; fitCamera(); if (cameraFit?.key !== before) requestDraw(); } else cameraFit = null;
    const button = $('[data-action="orient"]');
    button.dataset.camera = String(active || starting);
    button.title = active || starting ? 'Stop camera overlay · Hold to return to phone following' : "Follow the phone's orientation · Hold for camera overlay";
    if (!active && !starting && root.isConnected) { if (orient) applyPhone(); requestDraw(); }
  };
  const camera = new PhoneCamera(viewport, syncCameraUI);
  // The lens panel: back cameras, field of view, calibration by panning.
  // The phone model (Configuration › Phone orientation): the camera's
  // lenses from its specifications; the overlay fits the new field.
  if ($('[data-phone-model]')) bindPhoneModel($('[data-phone-model]'), { onChange: () => { camera.notify(); syncCameraUI(); } });
  const lensUI = lensPanel(camera, {
    settings: 'Configuration › Phone orientation',
    rotationAt: time => orient?.tracker.filtered ? orient.tracker.rotationAt(time, screenAngle()) : null,
    hold: () => orient?.tracker.holdHistory() ?? (() => {}),
    say,
    onToggle: open => $('[data-action="camera-lens"]').setAttribute('aria-pressed', String(open)),
  });
  viewport.append(lensUI.element);
  const stopCamera = () => { if (camera.active || camera.pending) camera.stop(); };
  const toggleCamera = async () => {
    if (camera.active || camera.pending) { stopCamera(); return; }
    if (observerOrigin(place) !== 'topocentric') { say('Choose a location on Earth’s surface to use the camera overlay.'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { say('Camera access is unavailable. Open the app over HTTPS on a phone.'); return; }
    // Start both requests in the release gesture, before awaiting either one.
    // On iOS sensor permission cannot originate from the long-press timer.
    const following = orient ? Promise.resolve(true) : startOrientation({ announce: false });
    try {
      const [ready, follows] = await Promise.all([camera.start(), following]);
      if (!ready || !root.isConnected) return;
      // Camera mode is the normal sensor-driven view with video added. Do
      // not leave a static/manual-only overlay if motion permission failed.
      if (!follows || !orient) { stopCamera(); return; }
      if (!orient.tracker.filtered) orient.started = performance.now();
      if (moons) closeMoons();
      showPanel(null); setMode('sky'); stopFlight(); setLock(null);
      fitCamera(true);
      applyPhone(); syncCameraUI();
      draw();
      say(camera.calibrated() ? 'Camera overlay: pan to align; pinch to zoom.' : 'Camera overlay: pan to align. The field of view is estimated: calibrate it under Lens.');
    } catch (error) { say(error.message || 'Camera access is unavailable.'); }
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); }, { signal: panelDismissal.signal });
  const cameraPageHide = () => stopCamera();
  window.addEventListener('pagehide', cameraPageHide);
  try { phoneLevel = localStorage.getItem('imks-phone-level') === 'true'; } catch { /* private mode */ }
  $('[data-orient-level]').checked = phoneLevel;
  const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;
  const syncOrientationUI = () => {
    const b = $('[data-action="orient-align"]');
    const disabled = !orient?.tracker.filtered || !selected, label = selected ? `Align with ${findTerrainFeature(selected)?.name || selected}` : 'Align with selected object';
    if (b.disabled !== disabled) b.disabled = disabled;
    if (b.textContent !== label) b.textContent = label;
    const status = orient?.tracker.filtered && performance.now()-orient.tracker.last > 2500 ? 'Waiting for sensor updates · holding the view' : orient?.tracker.quality;
    const note = $('[data-orient-quality]'), text = orient ? `${status}. Pan to align; pinch to zoom.` : 'Turn on following with the phone button. Pan to align the sky; pinch to zoom.';
    if (note.textContent !== text) note.textContent = text;
  };
  const phoneCamera = () => {
    // With the camera, the attitude when the shown frame was taken: the
    // video lags behind the sensors, and the overlay must not run ahead.
    let r = camera.active && !camera.pending ? orient.tracker.rotationAt(camera.poseTime(), screenAngle()) : orient.tracker.rotation(screenAngle());
    if (phoneLevel && !camera.active) {
      // Fade levelling out near the zenith/nadir rather than choosing an
      // arbitrary azimuth there; the full attitude remains continuous.
      const side = zenithSide(r);
      r = levelChart(r, side);
    }
    return r;
  };
  const applyPhone = () => {
    if (!orient?.tracker.filtered) return;
    const r = phoneCamera(), m = mountCamera(r, mountMatrix()), d = r.slice(6);
    if (mode === 'sky') Object.assign(skyView(), lookOf(toMount(d)), { auto: false });
    else views.chart.rotation = m;
    interact(500); requestDraw();
  };
  const stopOrientation = (message) => {
    orientationRequest++;
    stopCamera();
    clearGuide();
    if (!orient) return;
    // Keep the last complete camera when following stops. Manual sky gestures
    // use az/alt again, so the sky view returns to its level mount.
    for (const [target,event,on] of orient.listeners) target.removeEventListener(event,on);
    clearInterval(orient.timer); orient = null;
    $('[data-action="orient"]').setAttribute('aria-pressed', 'false');
    syncOrientationUI();
    if (message) say(message);
    settle();
  };
  const startOrientation = async ({ announce = true } = {}) => {
    const request = ++orientationRequest, E = window.DeviceOrientationEvent, M = window.DeviceMotionEvent;
    // Both permission requests must originate in the same user gesture on iOS.
    try {
      const orientationPermission = typeof E?.requestPermission === 'function' ? E.requestPermission() : Promise.resolve('granted');
      const motionPermission = typeof M?.requestPermission === 'function' ? M.requestPermission().catch(() => 'denied') : Promise.resolve('granted');
      const [allowed] = await Promise.all([orientationPermission, motionPermission]);
      if (request !== orientationRequest || !root.isConnected) return false;
      if (allowed !== 'granted') { say('Motion and orientation access was not allowed.'); return false; }
    } catch { say('Motion and orientation access is not available.'); return false; }
    stopFlight(); setLock(null);
    const state = { tracker: new PhoneOrientation({ remember: true }), listeners: [], started: performance.now() };
    // The compass gives magnetic north: turned to true north here.
    state.tracker.setDeclination(declination(place[0], place[1], { height: place[2] || 0 }));
    const on = (event, fn, target = window) => { state.listeners.push([target,event,fn]); target.addEventListener(event,fn); };
    for (const event of ['deviceorientation', 'deviceorientationabsolute']) on(event, (ev) => {
      if (document.hidden || orient !== state) return;
      if (state.tracker.update(ev,performance.now(),event === 'deviceorientationabsolute')) applyPhone();
    });
    on('devicemotion', (ev) => { if (!document.hidden) state.tracker.motion(ev,performance.now()); });
    const screenChanged = () => { if (orient === state) applyPhone(); };
    on('orientationchange', screenChanged);
    if (screen.orientation?.addEventListener) on('change',screenChanged,screen.orientation);
    state.timer = setInterval(() => {
      if (orient !== state || document.hidden) return;
      // Permission UI and camera setup can pause sensor delivery. Give the
      // shared tracker its normal startup grace period after that finishes.
      if (camera.pending) { state.started = performance.now(); return; }
      const age = performance.now() - (state.tracker.filtered ? state.tracker.last : state.started);
      if (age > 2500 && !state.tracker.filtered) stopOrientation('No orientation data from this device.');
      else if (age > 2500) syncOrientationUI();
    }, 1000);
    orient = state;
    $('[data-action="orient"]').setAttribute('aria-pressed', 'true'); syncOrientationUI();
    if (announce) say('The sky follows the phone. Pan to align; pinch to zoom.');
    return true;
  };
  const alignPhone = () => {
    const o = selected && (findTerrainFeature(selected) || findObject(frame,selected));
    if (!orient || !o) return;
    const direction = mode === 'sky' && atmosphereOn() && !o.key?.startsWith('terrain:') ? refractVector(pointVector(o),place[2] || 0,airPreferences) : pointVector(o);
    if (!orient.tracker.align(direction)) { say('Choose an object farther from the zenith, and point the phone at it.'); return; }
    applyPhone(); syncOrientationUI(); say(`Heading aligned with ${o.name}.`);
  };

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
      wakePointers.add(ev.pointerId); lastTap = null;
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

  // Search: matches as you type; Enter or a tap flies to the object.
  let matches = [], active = -1;
  const updateSearch = () => { matches = searchSky(frame, input.value, 8, searchableTerrain()); active = matches.length ? 0 : -1; showResults(); };
  const resultStatus = (m) => {
    const L = layers[mode], o = !m.key && findObject(frame, m.name);
    let hidden = null;
    if (o) {
      // (first: turning a layer on would not show it)
      if (o.outOfRange) hidden = `Not displayed: orbital elements for ${o.orbitYears}`;
      else if (frame.deep.includes(o) && !L.deep) hidden = 'Not displayed: Deep sky layer is off';
      else if (o.type === 'constellation' && !L.constellations) hidden = 'Not displayed: Constellations layer is off';
      else if (o.bright && !L.comets && !L.minor && o.name !== selected && !revealed.has(o.name)) hidden = 'Not displayed: Bright comets layer is off';
      else if (!o.bright && (o.body === 'minor' || o.body === 'comet') && !L.minor && o.name !== selected && !revealed.has(o.name)) hidden = 'Not displayed: Minor planets layer is off';
      else if (o.body === 'satellite' && !L.satellites && o.name !== selected && !revealed.has(o.name)) hidden = 'Not displayed: Satellites layer is off';
      else if (o.hidden) hidden = 'Not displayed in the current view';
      else if (mode === 'chart' && o.type === 'star' && !o.body && o.mag - (L.starBoost || 0) > L.magnitude) hidden = 'Not displayed: fainter than the magnitude limit';
    }
    return [...searchStatus(observerOrigin(place) === 'topocentric' ? m : { ...m, alt: undefined }), ...(hidden ? [['hidden', hidden]] : [])];
  };
  // Bodies are searched by their name in every language of the interface and
  // shown by the one in use; stars and constellations keep catalogue names.
  const shownName = (m) => m.coordinates || m.key ? m.name : translate(m.name);
  let chosenResult = null;
  const showResults = () => {
    $('.coelum-search-clear').hidden = !input.value;
    results.hidden = searchDropdown.hidden = !matches.length;
    searchHint.hidden = true;
    input.setAttribute('aria-expanded', String(!results.hidden));
    results.innerHTML = matches.map((m, i) => {
      const type = TYPE_ORDER[m.type] || m.type, statuses = resultStatus(m);
      // (a feature's badge repeats its type: said once)
      const name = shownName(m), alias = m.alias && m.alias !== name ? m.alias : null;
      const label = [name, alias, type, ...statuses.map(([, text]) => text).filter((text) => text !== type)].filter(Boolean).join(' · ');
      const symbols = statuses.map(([key, text]) => `<span class="coelum-search-symbol" title="${esc(text)}" data-search-hint="${esc(text)}">${SEARCH_ICONS[key]}</span>`).join('');
      return `<li role="option" id="${id}-r${i}" data-index="${i}" aria-label="${esc(label)}" aria-selected="${i === active}"><span class="coelum-result-dot coelum-type-${m.key?.startsWith('mars:') ? 'mars-feature' : m.key?.startsWith('terrain:') ? 'terrain-feature' : esc(m.type.split(' ').at(-1))}" aria-hidden="true"></span><span class="coelum-result-name">${esc(name)}${alias ? ` <small>${esc(alias)}</small>` : ''}</span><span class="coelum-result-meta" aria-hidden="true">${m.key && !m.key.startsWith('terrain:') ? '' : `<span class="coelum-result-type" title="${esc(type)}">${esc(type)}</span>`}${symbols}</span></li>`;
    }).join('');
    const used = new Set(matches.flatMap((m) => resultStatus(m).map(([symbol]) => symbol)));
    const farSide = matches.some((m) => m.availability === 'far side'), limb = matches.some((m) => m.availability === 'beyond limb');
    const key = [['moon', 'Moon'], ['mars', 'Mars'], ['unlit', 'Unlit'],
      ['far', farSide && limb ? 'Far side / beyond limb' : limb ? 'Beyond limb' : 'Far side'], ['below', 'Below horizon'], ['hidden', 'Not displayed']]
      .filter(([symbol]) => used.has(symbol));
    searchKey.hidden = !key.length;
    searchKey.innerHTML = key.map(([symbol, text]) => `<span>${SEARCH_ICONS[symbol]}${text}</span>`).join('');
    if (active >= 0) input.setAttribute('aria-activedescendant', `${id}-r${active}`); else input.removeAttribute('aria-activedescendant');
  };
  let searchChoice = 0;
  const choose = async (i) => {
    const m = matches[i];
    if (!m) return;
    const ticket = ++searchChoice, feature = m.key && (findLunarFeature(m.key) || findMarsFeature(m.key));
    chosenResult = m; input.value = shownName(m); matches = []; active = -1; showResults();
    input.blur(); pause(); setLock(null);
    if (moons) closeMoons();
    if (m.coordinates) {
      select(null);
      goTo(m, { fit: true, apparent: m.coordinates.system === 'AZ' });
      return;
    }
    const summit = m.key?.startsWith('terrain:') && findTerrainFeature(m.key);
    if (summit) {
      stopFlight(); select(null);
      layers.sky.ground = true; horizon = 'terrain';
      appearance = terrainAppearance({ ...appearance, [TERRAIN_NAME_GROUPS[terrainFeatureGroup(summit)]]: true });
      applyHorizon();
      if (!orient && mode !== 'sky') setMode('sky');
      syncLayers();
      if (orient) {
        select(summit.key); followTarget = summit.key; draw();
        say(`Point the phone toward ${summit.name}. Follow the red arrow; pinch to zoom if needed.`);
        return;
      }
      // The terrain vector already includes terrestrial refraction.
      goTo(summit, { apparent: true, onArrival: () => select(summit.key, { details: true }) });
      return;
    }
    if (orient) {
      // Surface details are much too small for hand-held pointing: guide to
      // their parent disk, without changing the view, zoom or phone calibration.
      const name = feature ? feature.key.startsWith('mars:') ? 'Mars' : 'Moon' : m.name;
      const o = findObject(frame, name);
      if (o) {
        stopFlight(); select(o.name); followTarget = o.name; draw();
        say(`Point the phone toward ${o.name}. Follow the red arrow; pinch to zoom if needed.${feature ? ` Find ${feature.name} on ${o.name}.` : ''}`);
      }
      return;
    }
    if (feature?.key.startsWith('mars:')) {
      if (mode !== 'sky') setMode('sky');
      select(null);
      await planetMap('mars')?.ready;
      if (ticket !== searchChoice || !root.isConnected) return;
      const target = marsFeatureTarget(frame, feature), state = target.marsState, available = state.visible && state.sunlit;
      goTo(available ? target : findObject(frame, 'Mars'), { fit: true, onArrival: () => {
        select(available ? feature.key : 'Mars');
        if (!state.visible) say(`${feature.name} is on the far side of Mars.`);
        else if (!state.sunlit) say(`${feature.name} is not currently illuminated.`);
      } });
    } else if (feature) {
      if (mode !== 'sky') setMode('sky');
      select(null);
      await planetMap('moon')?.ready;
      if (ticket !== searchChoice || !root.isConnected) return;
      const target = lunarFeatureTarget(frame, feature), state = target.lunarState, available = state.visible && state.sunlit;
      goTo(available ? target : findObject(frame, 'Moon'), { fit: true, onArrival: () => {
        select(state.visible ? feature.key : 'Moon', { allowUnlit: state.visible && !state.sunlit });
        if (!state.visible) say(`${feature.name} is currently beyond the Moon's visible limb.`);
        else if (!state.sunlit) say(`${feature.name} is not currently illuminated.`);
      } });
    } else {
      const o = findObject(frame, m.name);
      if (o) { select(o.name); goTo(o, { fit: true }); }
    }
  };
  $('.coelum-search-clear').addEventListener('click', () => {
    clearGuide(); draw();
    ++searchChoice; chosenResult = null; input.value = ''; matches = []; active = -1; showResults(); input.focus();
  });
  input.addEventListener('input', () => { chosenResult = null; updateSearch(); });
  input.addEventListener('focus', () => { if (input.value) updateSearch(); });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) { matches = []; showResults(); } }, 150));
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (matches.length) { active = (active + (ev.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length; showResults(); }
    } else if (ev.key === 'Enter') { ev.preventDefault(); choose(Math.max(0, active)); }
    else if (ev.key === 'Escape' && (input.value || matches.length)) { ev.preventDefault(); ev.stopPropagation(); input.value = ''; matches = []; showResults(); }
  });
  results.addEventListener('pointerdown', (ev) => ev.preventDefault());
  const searchSymbolHint = (symbol) => {
    searchHint.textContent = symbol.dataset.searchHint; searchHint.hidden = false;
  };
  results.addEventListener('pointerover', (ev) => {
    const symbol = ev.target.closest('[data-search-hint]');
    if (symbol) searchSymbolHint(symbol);
  });
  results.addEventListener('click', (ev) => {
    const symbol = ev.target.closest('[data-search-hint]');
    if (symbol) { searchSymbolHint(symbol); return; }
    const li = ev.target.closest('[data-index]'); if (li) choose(Number(li.dataset.index));
  });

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
    else if (moons) { ev.preventDefault(); ev.stopPropagation(); closeMoons(); }
    else if (panelOpen()) { ev.preventDefault(); ev.stopPropagation(); const layersOpen = !panels.layerbar.hidden || !panels.layers.hidden; showPanel(null); if (layersOpen) layerButton.focus({ preventScroll: true }); }
    else if (measure) { ev.preventDefault(); ev.stopPropagation(); setMeasure(null); }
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
    if (ev.target.matches('[data-orient-level]')) { phoneLevel = ev.target.checked; try { localStorage.setItem('imks-phone-level', String(phoneLevel)); } catch { /* private mode */ } if (orient) applyPhone(); }
    if (ev.target.dataset.layer) {
      L[ev.target.dataset.layer] = ev.target.checked;
      if (ev.target.dataset.layer === 'framing') {
        layers.chart.framing = layers.sky.framing = ev.target.checked;
        // a frame too small to see, or larger than the view: zoom to it
        const ratio = framingScale() / currentView().scale;
        if (ev.target.checked && !moons && (ratio > 4 || ratio < 0.6)) zoomToFrame();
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
      if (!lensHit || terrainAlign.hidden) return;
      openLensAlignment();
      return;
    }
    if (ev.target.closest('.coelum-terrain-move')) {
      if (!lensHit || terrainMove.hidden) return;
      const { lat, lon, elevation } = lensHit;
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
        } else if (terrainJob || horizon === 'terrain') void chooseHorizon('flat');
        else layers.chart.ground = layers.sky.ground = false;
      } else if (key === 'peakNames') {
        choosePeakDisplay(peakDisplay() === 'labels' ? 'positions' : peakDisplay() === 'positions' ? 'off' : 'labels');
        return;
      } else if (key === 'atmosphere') {
        // Atmosphere and clouds → clear sky → off → atmosphere and clouds.
        if (!layers.sky.atmosphere) { layers.sky.atmosphere = true; showClouds(true); }
        else if (cloudsShown) showClouds(false);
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
    if (timeChoice === 'now') { datedEvents = false; setTime(Date.now() / 1000); return; }
    const placeIndex = ev.target.closest('[data-place-index]')?.dataset.placeIndex;
    if (placeIndex !== undefined) { try { await setPlace(placeMatches[Number(placeIndex)]); } catch (e) { placeStatus.textContent = e.message; } return; }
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
    else if (action === 'measure') setMeasure(measure ? null : { from: measurable(selected) ? { name: selected } : null, to: null });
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
      airPreferences = atmosphereSettings(ATMOSPHERE_DEFAULTS); choosePollution(true); showClouds(true); saveAir();
      phoneLevel = false; $('[data-orient-level]').checked = false;
      try { localStorage.setItem('imks-phone-level', 'false'); } catch { /* private mode */ }
      if (orient) applyPhone();
      chooseGroups(SAT_GROUPS.filter(([, , chosen]) => chosen).map(([key]) => key));
      saveLayerPreferences(); await chooseHorizon('flat');
      chooseTimeSettings({ calendar: 'gregorian', shift: 0 });
      applyHorizon(); syncLayers(); showTerrain(); draw();
      say('Configuration reset. Downloaded data kept.');
    }
    else if (action === 'configure-layers') { showPanel('layers'); panels.layers.querySelector('[data-action="close-panel"]').focus({ preventScroll: true }); }
    else if (action === 'legend' || action === 'time' || action === 'place' || action in panels) showPanel(action);
    else if (action === 'moons') showMoons(button.dataset.planet);
    else if (action === 'moon-events' && moons) {
      if (moonEventsList.isOpen) moonEventsList.close();
      else { if (playing) pause(); moonEventsList.open(moons.planet, t); positionMoonEvents(); button.setAttribute('aria-expanded', 'true'); }
    }
    else if (action === 'close-moons') closeMoons();
    else if (action === 'close-mars-feature') moons?.surface?.clear();
    else if (action === 'lock') {
      if (lock) setLock(null);
      else if (selected && findObject(frame, selected)) { stopOrientation(); setLock(selected); say(`${selected} stays in place on the screen.`); }
      else say('Select an object to lock it in place.');
      draw();
    } else if (action === 'mount') setMount(nextMount());
    else if (action === 'orient-align') alignPhone();
    else if (action === 'camera-close') stopCamera();
    else if (action === 'camera-lens') lensUI.show();
    else if (action === 'orient') { if (camera.active || camera.pending) { stopCamera(); stopOrientation(); } else if (orient) stopOrientation(); else startOrientation(); }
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
  // Wheels and trackpads: a pinch arrives as a wheel with Ctrl (smaller
  // steps), or in Safari as gesture events. A pinch over the controls
  // zooms the sky too, not the page; over a panel, nothing.
  svg.addEventListener('wheel', (ev) => { ev.preventDefault(); interact(200); zoom(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.002)), true, ev.ctrlKey); }, { passive: false });
  const overPanel = (ev) => ev.target.closest('.coelum-panel');
  for (const el of [viewport, $('.coelum-topbar'), $('.coelum-timebar')]) {
    el.addEventListener('gesturestart', (ev) => { ev.preventDefault(); pinchScale = pointers.size || overPanel(ev) ? 0 : currentView().scale; });
    el.addEventListener('gesturechange', (ev) => { ev.preventDefault(); if (!pinchScale || pointers.size) return; interact(200); zoom(pinchScale * ev.scale / currentView().scale, true, true); });
    el.addEventListener('gestureend', (ev) => { ev.preventDefault(); pinchScale = 0; });
    el.addEventListener('touchmove', (ev) => { if (ev.touches.length > 1) ev.preventDefault(); }, { passive: false });
  }
  svg.addEventListener('dblclick', fit);

  // Gestures: the grabbed point of the sky follows the finger, with the
  // horizon level (the chart may tilt over the zenith); two fingers zoom
  // about their middle.
  const pointers = new Map();
  let gesture = null, lastTap = null, pinchScale = 0;
  const point = (ev) => { const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  const centroid = () => {
    const p = [...pointers.values()];
    return { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length, distance: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
  };
  const picksAt = (p) => {
    // Choose the nearest rendered symbol, using the same projection.
    const nearby = mode === 'sky' ? nearbySkyObjects(drawn.objects, p)
      : drawn.objects.map((o) => ({ o, d: Math.hypot(o.x - p.x, o.y - p.y) })).filter(({ o, d }) => d < Math.max(14, o.radius + 4)).sort((a, b) => a.d - b.d);
    const label = drawn.hitLabels.find(({ box }) => p.x >= box[0] && p.x <= box[2] && p.y >= box[1] && p.y <= box[3]);
    // A symbol right under the finger wins over a label lying on it.
    const direct = nearby[0] && nearby[0].d <= (nearby[0].o.pickRadius ?? nearby[0].o.radius) + 2 ? nearby[0].o.name : null;
    return { nearby, label, direct };
  };
  // While measuring, a tap sets an end: an object under it, or the point of
  // the sky itself. The first two set both ends, the next move the second.
  const measureAt = (p) => {
    const { nearby, label, direct } = picksAt(p), previous = measure, near = nearby[0]?.o;
    // well inside a large disc (the Moon zoomed in) the point itself is meant
    const inside = drawn.objects.some((o) => o.radius > 60 && Math.hypot(o.x - p.x, o.y - p.y) > 24 && Math.hypot(o.x - p.x, o.y - p.y) < o.radius - 14);
    const name = inside ? null : [direct, label?.name, near?.name].find(measurable);
    let point = name && { name };
    if (!point) {
      const sky = mode === 'sky', radius = sky ? skyRadius(size, height, currentView().scale) : chartRadius(size, height, currentView().scale);
      const seen = unprojectSky((p.x - size / 2) / radius, (p.y - height / 2) / radius, lensRotation, sky);
      const v = sky && atmosphereOn() ? unrefractVector(seen, place[2] || 0, layers.sky.atmosphereSettings) : seen, M = horizonToJ2000(frame);
      point = { j2000: [0, 1, 2].map((i) => M[3 * i] * v[0] + M[3 * i + 1] * v[1] + M[3 * i + 2] * v[2]) };
    }
    if (!measure.from) measure = { from: point, to: null };
    else if (!name || name !== measure.from.name) {
      measure = { from: measure.from, to: point };
      if (!measureHinted) { measureHinted = true; say('Tap elsewhere to move the second end.'); }
    }
    // (a double tap resets the view and leaves the ends as they were)
    lastTap = { time: performance.now(), x: p.x, y: p.y, measure: previous };
    draw();
  };
  const selectAt = (p,held) => {
    if (held && mode === 'sky' && !moons && drawn.terrainSurface && lensRotation) {
      const radius = skyRadius(size, height, currentView().scale);
      const ray = unprojectSky((p.x - size / 2) / radius, (p.y - height / 2) / radius, lensRotation, true);
      const hit = pickTerrainPoint(terrainSurface, ray);
      if (hit) {
        lensRay = ray; lensHit = hit; lensSurface = terrainSurface;
        lastTap = null; updateTerrainLens(); return;
      }
    }
    const { nearby, label, direct } = picksAt(p);
    const lunarDisk = drawn.objects.find((o) => o.body === 'moon');
    const onMoon = lunarDisk && Math.hypot(p.x - lunarDisk.x, p.y - lunarDisk.y) <= lunarDisk.radius;
    const marsDisk = drawn.objects.find((o) => o.body === 'mars');
    const onMars = marsDisk && Math.hypot(p.x - marsDisk.x, p.y - marsDisk.y) <= marsDisk.radius;
    // Summit dots on the terrain: the nearest within a finger's reach.
    const summit = !direct && !onMoon && !onMars && (drawn.terrainFeatures || []).map((f) => ({ f, d: Math.hypot(f.x - p.x, f.y - p.y) })).filter(({ d }) => d < 14).sort((a, b) => a.d - b.d)[0]?.f.key;
    const feature = label?.name.startsWith('lunar:') || label?.name.startsWith('mars:') ? label.name
      : onMoon ? pickLunarFeature(drawn.lunarFeatures, p.x, p.y)?.key : onMars ? pickMarsFeature(drawn.marsFeatures, p.x, p.y)?.key : summit && !label ? summit : null;
    select(feature || direct || label?.name || nearby[0]?.o.name || null, { details: !held, longPress: held });
    lastTap = held ? null : { time: performance.now(), x: p.x, y: p.y };
    draw();
  };
  let skyPressTimer = 0;
  const cancelSkyPress = () => { clearTimeout(skyPressTimer); skyPressTimer=0; };
  const baseline = () => {
    if (!pointers.size) return null;
    const v = currentView();
    return { ...centroid(), scale: v.scale, rotation: v.rotation && [...v.rotation], side: v.rotation ? zenithSide(v.rotation) : 0, started: performance.now(), az: v.az, alt: v.alt, moved: pointers.size > 1 };
  };
  // A new first touch means any finger still listed has left without a
  // pointerup (a system gesture, the app sent to the background): forget
  // it, or one-finger drags would zoom and taps would never select.
  const forgetPointers = () => { cancelSkyPress(); pointers.clear(); gesture = null; pinchScale = 0; settle(); };
  svg.addEventListener('pointerdown', (ev) => {
    if (ev.isPrimary && pointers.size) pointers.clear();
    cancelAnimationFrame(flight); flight = 0; pointers.set(ev.pointerId, point(ev));
    terrainShare.hidden = terrainMove.hidden = terrainAlign.hidden = true;
    try { svg.setPointerCapture(ev.pointerId); } catch { /* already gone */ }
    gesture = baseline(); cancelSkyPress();
    if (pointers.size === 1) skyPressTimer=setTimeout(()=>{
      skyPressTimer=0;
      if (!root.isConnected || !gesture || gesture.moved || pointers.size!==1) return;
      gesture.longPressed=true; lastTap=null; selectAt([...pointers.values()][0],true);
    },500);
  });
  svg.addEventListener('contextmenu',ev=>ev.preventDefault());
  document.addEventListener('visibilitychange', () => { if (!root.isConnected) return; if (document.hidden) forgetPointers(); else if (!playing) draw(); });
  // Pages would scroll under a finger on an empty part of the SVG (WebKit).
  svg.addEventListener('touchmove', (ev) => ev.preventDefault(), { passive: false });
  svg.addEventListener('pointermove', (ev) => {
    if (!pointers.has(ev.pointerId) || !gesture) return;
    pointers.set(ev.pointerId, point(ev));
    if (lensRay && gesture.longPressed && pointers.size === 1) {
      const p = pointers.get(ev.pointerId), radius = skyRadius(size, height, currentView().scale);
      lensRay = unprojectSky((p.x - size / 2) / radius, (p.y - height / 2) / radius, lensRotation, true);
      lensHit = pickTerrainPoint(terrainSurface, lensRay);
      updateTerrainLens(); return;
    }
    const { x, y, distance } = centroid();
    if (Math.hypot(x - gesture.x, y - gesture.y) > 4 || distance) gesture.moved = true;
    if (!gesture.moved) return;
    cancelSkyPress(); lastTap = null;
    const [lo, hi] = scaleLimits(), scale = Math.max(lo, Math.min(hi, gesture.scale * (gesture.distance ? distance / gesture.distance : 1)));
    // The sky point grabbed at the start stays under the finger(s); while
    // following, drags calibrate the attitude and two fingers zoom.
    interact();
    if (orient?.tracker.filtered) {
      currentView().scale = scale;
      if (pointers.size < 2) {
        const radius = mode === 'sky' ? skyRadius(size,height,gesture.scale) : chartRadius(size,height,gesture.scale);
        const from = unprojectSky((gesture.x-size/2)/radius,(gesture.y-height/2)/radius,SKY_IDENTITY,mode === 'sky');
        const to = unprojectSky((x-size/2)/radius,(y-height/2)/radius,SKY_IDENTITY,mode === 'sky');
        const current = phoneCamera(), target = rotateSky(current,from,to);
        orient.tracker.calibrate(current,target);
        // Rebase after each move so sensor motion between pointer events is
        // preserved and repeated drags do not compound an old calibration.
        applyPhone();
        gesture = { ...baseline(), moved: true };
      } else requestDraw();
      return;
    }
    // Locked, the view follows the object: one finger moves the object's
    // place on the screen (and the sky with it), which it keeps as time
    // runs. Two fingers use the usual zoom anchor below, then capture the
    // object's new place so playback follows from there.
    if (lock && !distance) {
      const v = currentView(), prev = gesture.lockPrev || gesture;
      if (lock.spot?.mode === mode) {
        const dx = x - prev.x, dy = y - prev.y;
        if (mode === 'sky') { const r = skyRadius(size, height, v.scale); lock.spot.x += dx / r; lock.spot.y += dy / r; }
        else {
          const r = chartRadius(size, height, v.scale), p = projectVector(lock.spot.c, SKY_IDENTITY), u = p.x + dx / r, w = p.y + dy / r, k = Math.min(1, 1.6 / Math.hypot(u, w));
          lock.spot.c = unprojectSky(u * k, w * k);
        }
      }
      gesture.lockPrev = { x, y };
      requestDraw();
      return;
    }
    if (mode === 'sky') {
      const v = skyView();
      // During playback, take each step in the current tracked camera:
      // a fixed world-space grab would undo the object's motion since touch-down.
      const prev = lock && playing ? gesture.prev || gesture : gesture;
      const r0 = skyRadius(size, height, prev.scale), r1 = skyRadius(size, height, scale);
      const grab = lock && playing
        ? unprojectSky((prev.x - size / 2) / r0, (prev.y - height / 2) / r0, lookAt(v.az, v.alt), true)
        : (gesture.grab ||= unprojectSky((gesture.x - size / 2) / r0, (gesture.y - height / 2) / r0, lookAt(gesture.az, gesture.alt), true));
      const look = solveLook(grab, (x - size / 2) / r1, (y - height / 2) / r1, v.az, v.alt);
      v.scale = scale; v.auto = false;
      if (Number.isFinite(look.az) && Number.isFinite(look.alt)) Object.assign(v, look);
      gesture.prev = { x, y, scale };
    } else {
      // In small steps from the last position, each within 144° of the
      // center: a point dragged toward the projection's edge (its antipode)
      // would otherwise ask for a half turn about an undefined axis.
      const prev = gesture.prev || gesture, r0 = chartRadius(size, height, prev.scale), r1 = chartRadius(size, height, scale);
      const within = (u, v) => { const k = Math.min(1, 1.6 / Math.hypot(u, v)); return unprojectSky(u * k, v * k); };
      const from = within((prev.x - size / 2) / r0, (prev.y - height / 2) / r0), to = within((x - size / 2) / r1, (y - height / 2) / r1);
      const r = rotateSky(views.chart.rotation, from, to);
      gesture.side ||= zenithSide(r);
      const rotation = levelChart(r, gesture.side, to);
      views.chart.scale = scale;
      if (rotation.every(Number.isFinite)) views.chart.rotation = rotation;
      gesture.prev = { x, y, scale };
    }
    if (lock) { lock.spot = null; applyLock(); }
    requestDraw();
  });
  const up = (ev) => {
    if (!pointers.has(ev.pointerId)) return;
    cancelSkyPress();
    const moved = gesture?.moved, longPressed=gesture?.longPressed, held = performance.now() - gesture?.started >= 500, p = point(ev);
    pointers.delete(ev.pointerId);
    if (ev.type === 'pointerup' && !moved && !longPressed && !pointers.size) {
      if (!held && lensPoint) { hideTerrainLens(); lastTap = null; }
      else if (!held && lastTap && performance.now() - lastTap.time < 300 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 18) { if (measure && lastTap.measure) measure = lastTap.measure; fit(); lastTap = null; }
      else if (measure && !held && !moons) measureAt(p);
      else {
        selectAt(p,held);
      }
    }
    gesture = baseline();
    updateTerrainLens();
    if (gesture) gesture.moved = true;
    else settle();
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up); svg.addEventListener('lostpointercapture', up);
  svg.addEventListener('keydown', (ev) => {
    if (ev.key === '+' || ev.key === '=') zoom(1.5);
    else if (ev.key === '-') zoom(1 / 1.5);
    else if (ev.key === 'Home') fit();
    else if (ev.key.startsWith('Arrow')) {
      ev.preventDefault();
      const dx = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0, dy = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
      if (orient?.tracker.filtered) {
        const r = phoneCamera(), amount = .08 / currentView().scale;
        orient.tracker.calibrate(r,rotateSky(r,[0,0,1],unprojectSky(-dx*amount,-dy*amount)));
        applyPhone(); return;
      }
      if (mode === 'sky') {
        const v = skyView(), step = 5 / v.scale;
        v.auto = false;
        v.az = ((v.az + dx * step / Math.max(0.25, Math.cos(v.alt * R))) % 360 + 360) % 360;
        v.alt = Math.max(-90, Math.min(90, v.alt - dy * step));
      } else {
        const v = views.chart, amount = 0.12 / v.scale, r = rotateSky(v.rotation, [0, 0, 1], unprojectSky(-dx * amount, -dy * amount));
        v.rotation = levelChart(r, zenithSide(v.rotation) || zenithSide(r));
      }
      if (lock) lock.spot = null;
      draw();
    }
  });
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
  const stopLanguage = onLanguageChange(() => { if (chosenResult && input.value) input.value = shownName(chosenResult); animator = null; detailHTML = ''; updateUI(true); draw(); });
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
      const vectors = objects.map((o) => apparent ? refractVector(pointVector(o), place[2] || 0, airPreferences) : pointVector(o));
      const vector = unit3(vectors[0].map((x, i) => x + vectors[1][i]));
      const separation = Math.acos(Math.max(-1, Math.min(1, dot3(...vectors)))) / R;
      const field = Math.max(1, separation * 1.6 + Math.max(...objects.map((o) => diskRadius(o) || 0)) * 4);
      setLock(null);
      select(null);
      goTo({ vector }, { fit: true, field, apparent });
      return true;
    },
    // the time and the place shown, and to change them (the app's panels)
    get orientationDiagnostics() { return orient?.tracker.diagnostics(performance.now()) || null; },
    get time() { return t; },
    get place() { return [...place]; },
    get placeLabel() { return placeLabel; },
    get terrainHorizon() { return terrain; },
    // the air the sky is drawn with (set, or of the forecast for its hour)
    get air() { const { temperature, pressure } = layers.sky.atmosphereSettings; return { temperature, pressure }; },
    // the air set by the user: what the object cards and Tonight calculate with
    get airSettings() { return withGlow(airPreferences); },
    // once the place's light pollution is known, or cannot be
    get lightPollutionReady() { ensureGlow(); return glowReady; },
    // the place's forecast, if on and if it can reach these times
    nightForecast: async (from, to) => {
      const now = Date.now() / 1000;
      if (!airForecast || !(to > now - 86400) || from > now + 16 * 86400) return null;
      const f = await loadForecast(place, { elevation: Number.isFinite(place[2]) ? place[2] : null });
      return f?.time ? f : null;
    },
    // the saved pieces and the telescope in use; and other settings for the
    // framing, with an object to show in them
    get equipment() { return { pieces: equipment, telescope: framing.telescope }; },
    useEquipment(settings, name = null) {
      chooseFraming(settings);
      if (name) {
        layers.chart.framing = layers.sky.framing = true; saveLayerPreferences(); syncLayers();
        this.focus(name, { fit: true, field: Math.min(170, framingExtent(framingField(framing)) * 1.5), exact: true });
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

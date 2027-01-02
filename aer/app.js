// Aer: a place's own skyline under the sky to come, and the weather on a
// quiet map. One time for everything: the panorama, the numbers and the map
// all show the hour under the needle of the strip.
import { addMessages, initLanguage, getLanguage, getLocale, onLanguageChange, languageOptions, t, setLanguage } from '../js/i18n.js';
import { messages as terraMessages, translatedParts } from '../terra/translations.js';
import { messages } from './translations.js';
import { loadForecast, loadModels, loadModelForecast, loadEnsemble, loadEnsembleDays, withMedian, withModel, totalOf, ensembleTotal, DAY_WET, forecastHours, PLACE_MODELS, weatherKind, airLevel, pollutants, POLLUTANTS } from '../js/weather.js';
import { loadPastForecast, loadTypical, typicalOn, PAST_SINCE } from '../js/weatherpast.js';
import { terrainAdjuster } from '../js/terraintemperature.js';
import { createPrecipitation } from '../js/precipitation.js';
import { dayChart, columns } from './daychart.js';
import { intervals, rainInterval, holding, daysAhead } from './confidence.js';
import { outlookOf, outlookChart, dayColumns, against } from './outlook.js';
import { arrowSwatches } from './arrows.js';
import { sortRow } from './sort-row.js';
import { larger } from '../js/textsize.js';
import { uvCell, airCell } from '../terra/weather-ui.js';
import { TEMPERATURES, WINDS, HEIGHTS as LENGTHS, setUnits, warmth, windy, windUnit, leastWind, heightUnit, roughly, inUnits, chartHours, marksOf } from './units.js';
import { rainAt } from '../terra/weather-pack.js';
import { searchWorld, KINDS } from '../terra/search.js';
import { parseCoordinates, formatCoordinates } from '../terra/coordinates.js';
import { APP_SHELL_VERSION, WEATHER_PACK } from './config.js';
import { placeTime, HOUR, DAY } from './place-time.js';
import { packAhead } from './pack-ahead.js';
import { livePack, workerFields } from '../terra/live-pack.js';
import { createMoreMaps } from './more-maps.js';
import { weatherMap, placePicker, viewOf, FINE } from './map.js';
import { RATES, ratePlace, rainGradient, chanceAlone, cover, ranks, inkOf, SIDE } from './rain.js';
import { SCALES, CLASSES, SKY, gradientOf, cloudColor, riskColor, fogColor, pollenColor } from './fields.js';
import { symbol } from './symbols.js';
import { createObserved } from './observed.js';
import { satelliteFrames, PAST as SATELLITE_NOW } from './satellite.js';
import { createLightning, crossSign } from './lightning.js';
import { createStationsLayer, SHOWN as STATION_SHOWS } from './stations-map.js';
import { createStationsPage } from './stations-page.js';
import { createClimatePage } from './climate-page.js';
import { radarFrames } from '../js/radar.js';
import { legendGradient, LEGEND_RATES, legendPosition, PAST as RADAR_NOW } from '../js/radar-core.js';
import { compassMarks, createPanorama, openView } from './panorama.js';
import { almanacCards } from './almanac.js';
import { createSunYear } from './sun-year.js';
import { landscapeKey, restoreLandscape, saveLandscape, trimLandscapes, forgetLandscape } from './landscapes.js';
import { offerUpdates } from '../js/updateoffer.js';

const $ = id => document.getElementById(id);
const remembered = (key, fallback) => { try { return JSON.parse(localStorage.getItem(`aer:${key}`)) ?? fallback; } catch { return fallback; } };
const remember = (key, value) => { try { localStorage.setItem(`aer:${key}`, JSON.stringify(value)); } catch { /* private mode */ } };
const node = (tag, text = '', name = '') => { const e = document.createElement(tag); e.textContent = text; if (name) e.className = name; return e; };

addMessages(terraMessages, { translated: translatedParts });
addMessages(messages);
$('language').innerHTML = languageOptions();
initLanguage('aer');
$('language').onchange = event => setLanguage(event.target.value);
// A message with its values filled in, in the interface's language.
const say = (key, ...values) => t(key).replace(/\{(\d+)\}/g, (_, n) => values[n - 1]);
const compassPoints = () => t('N NE E SE S SW W NW').split(' ');
const compass = degrees => compassPoints()[Math.round(((degrees % 360) + 360) % 360 / 45) % 8];
// "Clear" is elsewhere a command (to erase), with another translation.
const skyWords = code => { const { label } = weatherKind(code); return t(label === 'Clear' ? 'Clear sky' : label); };

// The maps, in the order of their list: each one's name, its layer in the pack
// and its sign. rain24, fresh24 and sun24 are totals of the 24 hours from the time shown.
const MAPS = {
  rain: ['Rain', 'rain', '<path d="M12 3c4 5 6 7.500 6 11a6 6 0 0 1-12 0c0-3.500 2-6 6-11Z"/>'],
  radar: ['Rain radar', null, '<path d="M12 12 18.500 5.500M12 12h.01"/><path d="M19.800 8.500A8.500 8.500 0 1 1 15.500 4.200M15.800 10.500A4 4 0 1 1 13.500 8.300"/>'],
  rain24: ['Rain in 24 hours', 'rain24', '<path d="M6 4v13a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V4M6 12h12M10 8h4"/>'],
  storm: ['Thunderstorms', 'storm', '<path d="m13 3-7 11h5l-1 7 8-12h-6Z"/>'],
  satellite: ['Satellite', null, '<path d="m9.500 9.500 5 5M8 14l-2.500-2.500 6-6L14 8M10 16l2.500 2.500 6-6L16 10M4 16a4 4 0 0 0 4 4"/>'],
  cloud: ['Clouds', 'cloud', '<path d="M7 19a4.500 4.500 0 0 1 0-9 6 6 0 0 1 11.500 1A4 4 0 0 1 18 19Z"/>'],
  fog: ['Fog', 'fog', '<path d="M4 8h12M8 12h12M4 16h10M17 16h3M19 8h1M4 12h1"/>'],
  sun24: ['Sunshine in 24 hours', 'sun24', '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M5.600 18.400 7 17M17 7l1.400-1.400"/>'],
  temperature: ['Temperature', 'temperature', '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0ZM12 9v8"/>'],
  zero: ['Freezing level', 'zero', '<path d="M3 13h18M12 3v7M9 4.500l3 2 3-2M9 17.500a2 2 0 1 0 0 .01M14 21l1.500-4"/>'],
  wind: ['Wind', 'wind0', '<path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7"/>'],
  motion: ['Wind in motion', 'wind0', '<path d="M3 7c4-3 7 3 11 0s5-1 7-1M3 12.500c4-3 7 3 11 0s5-1 7-1M3 18c4-3 7 3 11 0s5-1 7-1"/>'],
  gusts: ['Gusts', 'wind0', '<path d="M6 21V4l13 2.500v5L6 14M12.500 5.500v7"/>'],
  pressure: ['Pressure', 'pressure', '<path d="M8 12a4 3 0 1 0 8 0 4 3 0 1 0-8 0ZM4.500 12a7.500 6 0 1 0 15 0 7.500 6 0 1 0-15 0ZM2 20c6 2 14 2 20 0"/>'],
  fresh24: ['Fresh snow in 24 hours', 'fresh24', '<path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9"/>'],
  snow: ['Snow depth', 'snow', '<path d="M3 20h18M4 16c3-4 5-4 8-1s5 1 8-2M12 3v6M9.500 6.500 12 9l2.500-2.500"/>'],
  air: ['Air quality', 'air', '<path d="M12 20v-5M8.500 9.500a3.500 3.500 0 0 1 7 0M7 15a3.500 3.500 0 0 1 0-7 5 5 0 0 1 10 0 3.500 3.500 0 0 1 0 7ZM8 20h8"/>'],
  dust: ['Saharan dust', 'dust', '<path d="M2 19c4-6 7-6 10-2s6 3 10-1M5 8h.01M9 5h.01M13 8h.01M17 5h.01M9 11h.01M17 11h.01M20 8h.01"/>'],
  pollen: ['Pollen', 'pollen', '<circle cx="12" cy="12" r="4.500"/><path d="M12 7.500V4M12 20v-3.500M7.500 12H4M20 12h-3.500M8.800 8.800 6.300 6.300M17.700 17.700l-2.500-2.500M8.800 15.200l-2.500 2.500M17.700 6.300l-2.500 2.500"/>'],
  waves: ['Waves', 'waves', '<path d="M2 17c4 0 4-9 10-9 4 0 5 3 3.500 5M12 8c-1 5 2 9 10 9M2 21h20"/>'],
  sea: ['Sea temperature', 'sea', '<path d="M10 11V5a2 2 0 0 1 4 0v6a3.500 3.500 0 1 1-4 0ZM2 20c2-1.500 3-1.500 5 0s3 1.500 5 0 3-1.500 5 0 3 1.500 5 0"/>'],
  stations: ['Weather stations', null, '<path d="M12 21V9M8 21h8M5 9h14M5 6.500v5M19 9l-2.500-2.500M19 9l-2.500 2.500"/><circle cx="12" cy="5" r="2"/>'],
  more: ['More maps…', null, '<path d="m12 3 9 5-9 5-9-5ZM3 12.500l9 5 9-5M3 17l9 5 9-5"/>'],
};
// Their list's groups: the title and the first of each.
const GROUPS = { rain: 'Rain and storms', satellite: 'Sky', temperature: 'Temperature', wind: 'Wind and pressure', fresh24: 'Snow', air: 'Air', waves: 'Sea', stations: 'Other' };
// The wind has heights, metres above the sea (0: 10 m above the ground).
const WINDY = ['wind', 'motion'], HEIGHTS = [0, 1500, 2000, 2500, 3000, 3500, 4000];
let height = HEIGHTS.includes(remembered('height', 0)) ? remembered('height', 0) : 0;
// Of the pollen, all kinds together (the worst) or one.
const POLLENS = { '': 'All kinds', alder: 'Alder', birch: 'Birch', grass: 'Grasses', olive: 'Olive', mugwort: 'Mugwort', ragweed: 'Ragweed' };
let kind = Object.hasOwn(POLLENS, remembered('pollen', '')) ? remembered('pollen', '') : '';
// Of the stations, one quantity.
let measured = Object.hasOwn(STATION_SHOWS, remembered('measured', '')) ? remembered('measured', '') : 'temperature';
// What can be chosen of a map, if anything.
const choiceOf = name => WINDY.includes(name) ? 'height' : name === 'pollen' ? 'kind' : name === 'stations' ? 'measured' : name === 'more' ? 'level' : null;
// A map's layers in the pack, the one whose times it has first.
const packed = name => WINDY.includes(name) ? [`wind${height}`] : name === 'fog' ? ['fog', 'cloud'] : name === 'pollen' && kind ? [`pollen-${kind}`] : [MAPS[name]?.[1]].filter(Boolean);
const signOf = name => `<svg viewBox="0 0 24 24" stroke-linejoin="round" aria-hidden="true">${MAPS[name][2]}</svg>`;
const START = { name: 'Riva del Garda', lat: 45.8835, lon: 10.8415 };
// The colours: those of the device ('auto'), 'light' or 'dark'.
const darkScheme = matchMedia('(prefers-color-scheme: dark)');
let scheme = remembered('scheme', 'auto');
const theme = () => (scheme === 'auto' ? darkScheme.matches : scheme === 'dark') ? 'dark' : 'light';
const units = { temperature: 'C', wind: 'kmh', height: 'm', ...remembered('units', {}) };
setUnits(units);
// Where Aer opens: 'last', the place shown last; 'here', where one is; or a place.
let startAt = remembered('start', 'last');
if (Number.isFinite(startAt?.lat) && Number.isFinite(startAt?.lon)) { remember('place', startAt); remember('camera', { center: [startAt.lon, startAt.lat], zoom: Math.max(remembered('camera', null)?.zoom ?? 6.2, 6) }); }
// Whether the hours begin with yesterday's.
let yesterday = remembered('yesterday', false);
let place = remembered('place', START), clock = placeTime(place.lat, place.lon), layer = Object.hasOwn(MAPS, remembered('layer', 'rain')) ? remembered('layer', 'rain') : 'rain';
// The map shown together with it, or ''.
let second = Object.hasOwn(MAPS, remembered('second', '')) && remembered('second', '') !== layer && ![layer, remembered('second', '')].includes('more') ? remembered('second', '') : '';
const mapsShown = () => second ? [layer, second] : [layer];
// The model chosen for the place, or '' for the median of all; and those of
// the map's pack that are the same.
const IN_PACK = { meteoswiss_icon_ch1: ['icon-ch1'], italia_meteo_arpae_icon_2i: ['icon-2i'], ecmwf_ifs: ['ecmwf', 'ecmwf-aloft', 'ecmwf-chance'] };
const modelOf = id => PLACE_MODELS.find(m => m.id === id);
let model = modelOf(remembered('model', '')) ? remembered('model', '') : '';
// `moment` is the time of the sky, to the minute; `time` the forecast hour
// nearest to it, of the numbers and the map. `live`: the moment is the present.
// `past`: the moment of the past gone back to (ms), whose newest forecast is shown, from that hour on; or null.
let hours = [], time = Date.now(), moment = time, live = true, loaded = 0, visit = 0, shown = null, past = null;
// The time of the stations' measurements, to ten minutes, or null for the latest.
const measuredAt = () => past === null || moment > Date.now() - 20 * 60e3 ? null : Math.floor(moment / 6e5) * 6e5;
const fields = workerFields();
const { pack, ahead } = WEATHER_PACK ? packAhead(WEATHER_PACK) : (pack => ({ pack, ahead: pack.ahead }))(livePack({ make: fields }));
const samePlace = (a, b) => Math.abs(a.lat - b.lat) < .001 && Math.abs(a.lon - b.lon) < .001;
const keyOf = p => `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
const nameOf = p => p.name || formatCoordinates([p.lat, p.lon]);

// ---- The map ----
// Shown on request, full screen; made the first time it is.
let weather = null, map = null;
const resting = on => { $('map-note').textContent = on ? t('Paused to save battery: touch the map to resume.') : ''; };
const mapShown = () => document.body.dataset.view === 'map';
function openMap() {
  if (weather) { map.resize(); settled(); return; }
  const camera = remembered('camera', null);
  weather = weatherMap({ maplibregl: globalThis.maplibregl, container: 'map', theme: theme(), pack, center: camera?.center ?? [place.lon, place.lat], zoom: camera?.zoom ?? 6.2,
    tapped: point => { const s = stationsLayer?.at(point); if (s) stationsPage.show(s); return !!s; },
    onPick: p => choose(p, { move: false }),
    onRest: resting });
  map = weather.map;
  weather.place(place, false);
  map.on('load', settled);
  map.on('moveend', () => { const c = map.getCenter(); remember('camera', { center: [c.lng, c.lat], zoom: map.getZoom() }); settled(); });
  map.on('error', event => console.info('Map:', event.error?.message));
  new ResizeObserver(() => { if (mapShown()) map.resize(); }).observe($('map'));
}
// OpenStreetMap's credit, which its rules want on the map: for five seconds, or until the map is
// touched. Then it is on the credits' page alone, as the others are.
function creditFor(credit, over) {
  if (credit.hidden || credit.dataset.shown) return;
  credit.dataset.shown = 'yes';
  const gone = () => { clearTimeout(timer); credit.hidden = true; for (const name of ['pointerdown', 'wheel']) over.removeEventListener(name, gone); }, timer = setTimeout(gone, 5000);
  for (const name of ['pointerdown', 'wheel']) over.addEventListener(name, gone, { passive: true });
}
// The bar at the bottom: one button for each view.
function showView(name) {
  // What still runs comes to rest first.
  if (dragging) { held = false; land(); }
  if (name !== document.body.dataset.view) document.querySelector('main').scrollTop = 0;
  document.body.dataset.view = name;
  // The credits are a page of the options.
  for (const b of $('views').children) b.setAttribute('aria-current', String(b.dataset.view === (name === 'credits' ? 'options' : name)));
  if (mapShown()) { openMap(); creditFor($('map-credit'), $('map')); } else { weather?.rest(); more.rest(); }
  showObserved();
  if (hours.length) { if (stepShown() !== stepDrawn) fillStrip(); placeStrip(); }
  showWhen();
  if (almanacShown()) { almanacDay = live ? null : clock.dayOf(moment); showAlmanac(); }
  showPast(); stationsPage.update(); climatePage.update(); if (name === 'options') showStart();
}
$('views').onclick = event => { const b = event.target.closest('[data-view]'); if (b) showView(b.dataset.view); };
$('open-credits').onclick = () => { showView('credits'); $('close-credits').focus(); };
$('close-credits').onclick = () => { showView('options'); $('open-credits').focus(); };
// ---- The almanac ----
// It opens on the day shown elsewhere, then goes from day to day on its own.
// `almanacDay`: that day (clock.dayOf), or null for today, whichever it is.
// Rise and set need the skyline: the panorama's, or the one kept from an
// earlier visit until (or in case) that is not there.
let almanacDay = null, almanacKey = '', keptSkyline = null, skylineFailed = false;
const KEEP_SKYLINES = 12;
const skylineNow = () => panorama.surface ? { profile: panorama.surface.profile, ground: panorama.surface.eye - 2 } : keptSkyline;
function keepSkyline() {
  const { profile, ground } = skylineNow(), all = { ...remembered('skylines', {}) }; delete all[keyOf(place)];
  // Hundredths of a degree: two seconds of the Sun's way.
  keptSkyline = { profile: Array.from(profile, v => Math.round(v * 100) / 100), ground: Math.round(ground) };
  remember('skylines', Object.fromEntries([...Object.entries(all).slice(1 - KEEP_SKYLINES), [keyOf(place), keptSkyline]]));
}
const sunYear = createSunYear({ section: $('sun-year'), say, months: () => Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2000, i, 1)).toLocaleDateString(getLocale() ?? 'en-GB', { timeZone: 'UTC', month: 'short' }).replace('.', '')) });
const almanacShown = () => document.body.dataset.view === 'almanac';
function showAlmanac() {
  if (!almanacShown()) return;
  const skyline = skylineNow(), from = !skyline ? skylineFailed ? 'failed' : 'building' : panorama.surface ? 'panorama' : 'kept';
  const day = almanacDay ?? clock.dayOf(Date.now()), key = JSON.stringify([day, place, from, getLanguage()]), field = $('almanac-day'), value = new Date(day * DAY).toISOString().slice(0, 10);
  if (key === almanacKey) return;
  almanacKey = key;
  $('almanac-date').textContent = clock.fullDay(clock.at(day, 12));
  if (field.value !== value) field.value = value;
  $('almanac-cards').replaceChildren(...almanacCards({ day, clock, place: [place.lat, place.lon, skyline?.ground ?? 0], profile: skyline?.profile ?? null, say }));
  sunYear.show({ day, clock, place: [place.lat, place.lon, skyline?.ground ?? 0], profile: skyline?.profile ?? null, from });
  $('almanac-note').textContent = t(skyline ? 'Rise and set are over the place’s own skyline, without trees and buildings.' : skylineFailed ? 'The skyline of this place could not be prepared: no rise and set times.' : 'Preparing the skyline, for the rise and set times…');
}
const showDay = day => { almanacDay = day; showAlmanac(); };
const stepDay = by => { const day = (almanacDay ?? clock.dayOf(Date.now())) + by, text = new Date(day * DAY).toISOString().slice(0, 10), { min, max } = $('almanac-day'); if (text >= min && text <= max) showDay(day); };
$('day-before').onclick = () => stepDay(-1);
$('day-after').onclick = () => stepDay(1);
$('to-today').onclick = () => showDay(null);
$('almanac-day').onclick = event => { try { event.target.showPicker(); } catch { /* the field itself is enough */ } };
$('almanac-day').onchange = ({ target }) => { if (target.value && target.validity.valid) showDay(Date.parse(target.value) / DAY); };

// ---- The rain radar and the satellite ----
// Observations have times of their own: another strip takes the place of the
// hours, and the time of everything else stays what it was.
// Of both, the radar leads, as it reaches further; the satellite follows its time.
const radarUnder = ['relief'];
const OBSERVED = {
  radar: { label: 'Radar time', now: RADAR_NOW, make: to => radarFrames(map, globalThis.maplibregl, { under: radarUnder, ...to }) },
  satellite: { label: 'Time of the picture', now: SATELLITE_NOW, make: to => satelliteFrames(map, { before: 'over-sky', ...to }) },
};
// The lightning of the same moment is over both, but there is none ahead.
let lightning = null;
let stationsLayer = null;
// Whose time is shown: that of an observation, or else of the stations, or else the strip's.
const observations = () => Object.keys(OBSERVED).filter(name => mapsShown().includes(name)), fromPack = name => !Object.hasOwn(OBSERVED, name) && !['stations', 'more'].includes(name), onStrip = name => fromPack(name) || name === 'more';
// ECMWF's weeks, which have buttons of their own instead of the strip.
const weekly = () => mapShown() && layer === 'more' && more.weekly && past === null;
const observed = {}, observing = () => mapShown() && observations().length > 0, watched = () => observing() ? observed[observations()[0]] : null;
const withStations = () => mapShown() && mapsShown().includes('stations'), stationed = () => withStations() && !observing();
function showObserved() {
  const on = observing(), names = on ? observations() : [], [lead, other] = names;
  document.body.toggleAttribute('data-observed', on);
  document.body.toggleAttribute('data-stations', stationed());
  document.body.toggleAttribute('data-weeks', weekly());
  if ((on || stationed() || weekly()) && playing) stop();
  if (withStations()) { stationsLayer ||= createStationsLayer({ map, when: measuredAt, before: 'villages', theme, onChange: () => { if (withStations()) legend(); } }); stationsLayer.show(measured); }
  stationsLayer?.setEnabled(withStations());
  for (const [name, it] of Object.entries(observed)) if (!names.includes(name)) it.setEnabled(false);
  if (lead !== leader) { lightning?.off(); frameTime = null; leader = lead; }
  if (!on) return;
  // The radar's rain is over what is in the sky, if that is there.
  radarUnder[0] = mapsShown().some(name => SKY.includes(name)) ? 'shores' : 'relief';
  for (const id of ['radar-a', 'radar-b']) if (map.getLayer(id) && map.getLayer(radarUnder[0])) map.moveLayer(id, radarUnder[0]);
  lightning ||= createLightning({ map, before: 'villages', onChange: () => { if (observing()) legend(); } });
  for (const name of names) observed[name] ||= createObserved({ strip: $('observed-times'), ...OBSERVED[name], onPlaying: on => { playButton(on); if (!on) withFrame(); },
    cell: ({ time, lead }) => `<div class="h${lead ? ' ahead' : ''}"><small class="hour"><s class="stop" style="left:22px"></s>${clock.clock(time)}</small></div>`,
    onChange: () => { if (observing() && observations().includes(name)) frameShown(name); } });
  if (other) observed[other].setEnabled(true, false);
  observed[lead].setEnabled(true); frameShown(lead);
}
// Another picture of an observation: the lightning and the other map go to its time.
let frameTime = null, leader;
function frameShown(name) {
  const [lead, other] = observations(), frame = observed[lead]?.frame;
  if (frame && other) observed[other]?.follow(frame.time);
  if (name === lead && frame) { lightning.show(frame.lead ? null : frame.time); if (frame.time !== frameTime) { frameTime = frame.time; withFrame(); } }
  showWhen(); legend();
}
function withFrame() {
  if (!observing() || !mapsShown().some(onStrip)) return;
  if (watched()?.playing) follow(); else { clearTimeout(drawing); drawing = setTimeout(drawMap, 60); }
}
function lightningLegend(box) {
  if (lightning.state === 'failed') box.append(node('small', t('The lightning is not available right now.'), 'none'));
  if (lightning.state !== 'shown') return;
  const line = node('div', '', 'levels');
  for (const [kind, words] of [['recent', say('Lightning, {1} min', 10)], ['hour', say('{1} min', 30)]]) { const item = node('span'); item.innerHTML = crossSign(kind); item.append(words); line.append(item); }
  box.append(line);
}
function satelliteLegend(box) {
  const { status } = observed.satellite, line = node('div', '', 'levels'), item = node('span'), dot = node('i');
  dot.style.background = '#7fa6d4'; item.append(dot, t('Fog and low cloud at night')); line.append(item); box.append(line);
  if (observations()[0] === 'satellite') lightningLegend(box);
  if (status) box.append(node('small', t(status), 'none'));
  box.append(node('small', ['EUMETSAT · Meteosat', otherTime(observed.satellite.frame?.time)].filter(Boolean).join(' · ')));
}
function stationsLegend(box) {
  const { state, failed, count, any } = stationsLayer;
  box.append(node('b', `${second ? `${t('Weather stations')}: ` : ''}${inUnits(t(STATION_SHOWS[measured][0]))}`, 'none'));
  if (state === 'far') { box.append(node('small', t('Zoom in to see the stations'))); return; }
  box.append(node('small', state === 'loading' && !count ? t('Looking for weather stations…') : count ? say('{1} stations: tap one for more', count) : t(failed.length && !any ? 'The weather stations are not available right now.' : 'No station here measures this')));
  const out = failed.join(', '); if (out && count) box.append(node('small', say('Not available right now: {1}', out)));
}
function radarLegend(box) {
  const ramp = node('i'), marks = node('div', '', 'rates inner'), { frame, status } = observed.radar;
  ramp.style.background = legendGradient();
  for (const rate of LEGEND_RATES) { const mark = node('span', String(rate)); mark.style.left = `${legendPosition(rate) * 100}%`; marks.append(mark); }
  box.append(node('b', t('Rain, mm/h')), ramp, marks);
  if (frame) box.append(node('small', frame.lead ? say('Forecast, +{1} min', frame.lead) : t('Measured by radars'), 'span'));
  lightningLegend(box);
  if (status) box.append(node('small', t(status), 'none'));
  box.append(node('small', 'Radar-DPC · EUMETNET OPERA · EUMETSAT'));
}

// The time of the forecasts: of the picture observed, of the stations' latest, or of the strip.
const baseTime = () => observing() ? watched()?.frame?.time ?? Date.now() : stationed() ? measuredAt() ?? Date.now() : mapTime;
// The time that a map can show nearest to another: any between two steps of those that
// change smoothly, otherwise a step; its first or last when that is not far.
const REACH = 3 * HOUR;
function timeFor(name, when) {
  const all = timesOf(name), i = all.findLastIndex(t => t <= when);
  if (!all.length || all[i] === when) return when;
  if (i < 0 || i === all.length - 1) { const end = all.at(i < 0 ? 0 : -1); return Math.abs(end - when) <= REACH ? end : when; }
  return all[i + 1] - all[i] <= (BLENDED[name] ?? 0) * HOUR ? when : when - all[i] <= all[i + 1] - when ? all[i] : all[i + 1];
}
// What is said of a time that is not the one shown.
const otherTime = when => when && Math.abs(when - baseTime()) >= 60e3 ? `${clock.weekday(when)} ${clock.clock(when)}` : '';
// What is shown of the second map, as `shown` of the first.
let also = null, retry = 0;
async function drawMap(quick = false) {
  clearTimeout(retry);
  if (!map || !mapShown()) return;
  const names = mapsShown(), packedOnes = names.filter(fromPack), strip = !observing() && !stationed(), fail = () => { [shown, also = null] = names.map(name => fromPack(name) ? 'failed' : { layer: name }); legend(); };
  try {
    if (packedOnes.length) await pack.open();
    if (names.includes('more')) { await more.load(); document.body.toggleAttribute('data-weeks', weekly()); }
    if (names.some(onStrip)) findStops();
    const base = baseTime(), got = await weather.draw({ maps: names.map(name => ({ layer: name, time: !onStrip(name) || strip && name === timer() ? base : timeFor(name, base) })), height, kind, letters: t('HL'), words: t, prefer: IN_PACK[model], quick });
    if (got) {
      const ours = got.find(m => m.layer === 'more'); if (ours) { more.show(map, weekly() ? more.week ?? base : ours.time); if (playing && !weekly()) more.ahead(stops.filter(t => t > mapTime).slice(0, 4)); } else more.hide();
      if (packedOnes.length && !pack.ready) fail();
      else {
        const like = (a, b) => a === b || ['layer', 'as', 'empty', 'step'].every(k => a?.[k] === b?.[k]) && a?.field?.name === b?.field?.name && !otherTime(a?.time) && !otherTime(b?.time);
        const same = quick && like(got[0], shown) && like(got[1] ?? null, also); [shown, also = null] = got; if (!same) legend();
      }
    }
  } catch (error) { console.warn('Forecast', error); fail(); }
  // The pack asks again a minute after a failure.
  clearTimeout(retry); if (shown === 'failed' || also === 'failed' || names.includes('more') && more.failed) retry = setTimeout(settled, 61e3);
}
// The map while the time moves: one drawing after the other, each of the
// latest time, never two at once.
let following = false, again = false;
async function follow() {
  again = true;
  if (following) return;
  following = true;
  try {
    while (again) {
      again = false; const from = performance.now(); await drawMap(true);
      // As long for the rest of the page, so that the strip glides on.
      const until = performance.now() * 2 - from;
      do await new Promise(requestAnimationFrame); while (performance.now() < until);
    }
  } finally { following = false; }
}
const LEVELS = { storm: { color: riskColor }, fog: { color: fogColor }, pollen: { color: pollenColor, middle: .5 } };
const NOTHING = { fog: 'No fog here', storm: 'No thunderstorms expected', rain24: 'No rain here', fresh24: 'No fresh snow here', sun24: 'No sunshine here', dust: 'No dust here', pollen: 'No pollen here', waves: 'No sea here', sea: 'No sea here' };
// The legend folds into its arrow, and stays so.
function foldLegend(on) { $('legend-box').classList.toggle('folded', on); $('fold-legend').setAttribute('aria-expanded', String(!on)); $('fold-legend').title = on ? 'Show the legend' : 'Hide the legend'; $('fold-legend').setAttribute('aria-label', $('fold-legend').title); }
$('fold-legend').onclick = () => { const on = !$('legend-box').classList.contains('folded'); remember('folded', on); foldLegend(on); };
foldLegend(remembered('folded', false));
function legend() {
  const box = $('legend'), notes = new Set();
  box.replaceChildren();
  for (const got of [shown, also]) if (got) { if (box.childElementCount) box.append(node('hr')); legendOf(box, got, notes); }
  for (const note of notes) box.append(node('small', note));
}
// That of one map; what may be said of both alike goes to `notes`, which are at the end.
function legendOf(box, shown, notes) {
  if (shown === 'failed') { box.append(node('small', t(past !== null && !observing() ? 'The maps do not go back in time' : navigator.onLine === false ? 'The map needs a connection' : 'The forecast did not load'))); return; }
  if (shown.layer === 'radar') { if (observed.radar) radarLegend(box); return; }
  if (shown.layer === 'satellite') { if (observed.satellite) satelliteLegend(box); return; }
  if (shown.layer === 'stations') { if (stationsLayer) stationsLegend(box); return; }
  if (shown.layer === 'more') { more.legend(box, past !== null && !observing()); return; }
  const { amount, chance, wind, as } = shown, field = amount || wind || chance || shown.field, scale = shown.field && SCALES[shown.layer];
  if (as !== 'alone') {
    // By lines, or the moving wind without its colours.
    if (shown.field) {
      const line = node('div', '', 'line'), title = shown.layer === 'rain' ? 'Rain, mm/h' : scale && as === 'lines' ? scale.title : MAPS[shown.layer][0], every = shown.layer === 'pressure' ? `${map.getZoom() >= FINE ? 2 : 4} hPa` : shown.step ? `${shown.step}${{ temperature: '°', sea: '°', sun24: ' h', gusts: ` ${windUnit()}`, zero: ` ${heightUnit()}`, waves: ` ${heightUnit()}` }[shown.layer] ?? ''}` : '';
      line.append(node('span', inUnits(t(title))));
      if (every && as === 'lines') line.append(node('small', say('A line every {1}', every)));
      line.classList.toggle('bare', as === 'bare'); box.append(line);
    }
  } else if (scale) {
    const ramp = node('i'), marks = node('div', '', 'rates inner');
    ramp.style.background = gradientOf(shown.layer, theme());
    for (const [text, v] of marksOf(shown.layer, scale.marks)) { const mark = node('span', String(text).replace('-', '−')); mark.style.left = `${scale.place(v) * 100}%`; marks.append(mark); }
    box.append(node('b', inUnits(t(scale.title))), ramp, marks);
  } else if (shown.field && LEVELS[shown.layer]) {
    const levels = node('div', '', 'levels'), { color, middle = 0 } = LEVELS[shown.layer];
    CLASSES[shown.layer].forEach((words, i) => { const level = node('span'), dot = node('i'); dot.style.background = `rgb(${color(i + 1 + middle, theme()).slice(0, 3)})`; level.append(dot, t(words)); levels.append(level); });
    box.append(levels);
  } else if (shown.field) for (const [words, low] of [['Low cloud', 100], ['Middle and high cloud', 0]]) {
    const veil = node('i', '', 'veil'), color = (cover, [r, g, b, a] = cloudColor(cover, low && cover, theme())) => `rgba(${r},${g},${b},${a / 255})`;
    veil.style.background = `linear-gradient(90deg,${color(0)},${color(100)})`;
    box.append(node('b', t(words)), veil);
  }
  if (amount) {
    const ramp = node('i'), scale = node('div', '', 'rates');
    ramp.style.background = rainGradient(theme());
    for (const mm of RATES) { const mark = node('span', String(mm)); mark.style.left = `${ratePlace(mm) * 100}%`; scale.append(mark); }
    box.append(node('b', t('Rain, mm/h')), ramp, scale);
  }
  const swatches = node('div', '', 'swatches');
  // Cut from the same texture as the map's.
  if (chance) for (const percent of [20, 50, 80, 100]) {
    const c = Object.assign(document.createElement('canvas'), { width: 60, height: 32 }), g = c.getContext('2d'), image = g.createImageData(60, 32), grain = ranks(), [r, green, b] = chanceAlone(theme());
    for (let y = 0; y < 32; y++) for (let x = 0; x < 60; x++) image.data.set([r, green, b, 255 * inkOf(cover(percent / 100), grain[(y >> 1) * SIDE + (x >> 1)])], (y * 60 + x) * 4);
    g.putImageData(image, 0, 0);
    const swatch = node('span'); swatch.append(c, `${percent}%`); swatches.append(swatch);
  }
  if (wind) swatches.append(...arrowSwatches(weather.inks(), height > 0, v => String(Math.round(windy(v)))));
  if (swatches.childElementCount) box.append(node('b', inUnits(t(chance ? 'Chance' : 'Wind, km/h'))), swatches);
  if (shown.empty && NOTHING[shown.layer]) box.append(node('small', t(NOTHING[shown.layer]), 'none'));
  // The 24 hours of a total.
  const stamp = when => `${clock.weekday(when)} ${clock.clock(when)}`;
  if (shown.field && (/24$/.test(shown.layer) || shown.layer === 'pollen')) box.append(node('small', `${stamp(shown.time)} – ${stamp(shown.time + DAY)}`, 'span'));
  else if (field && otherTime(shown.time)) box.append(node('small', otherTime(shown.time), 'span'));
  if (past !== null && !observing()) { notes.add(t('The maps do not go back in time')); return; }
  notes.add(field ? say('{1}, run of {2}', field.name, `${clock.weekday(field.run)} ${clock.clock(field.run)}`) : t(tooFar(shown) ? 'Only the chance of rain reaches this far' : 'No forecast here at this time'));
}
const mapView = () => ({ ...viewOf(map), prefer: IN_PACK[model] });
// Whether the time is past the end of the layer, and of the rain (some end sooner).
const tooFar = ({ layer, time }) => [packed(layer)[0], 'rain'].every(name => time > pack.times(name, mapView()).at(-1));
// Rain comes ahead for everyone; of the other layers the one shown, then
// the one looked at before it.
const wanted = () => [...new Set([...mapsShown(), 'rain', remembered('before', 'rain')].flatMap(packed))];
const settled = () => drawMap().then(() => { if (!map || !mapShown() || observing() || stationed()) return; if (layer === 'more') { if (!navigator.connection?.saveData) more.ahead(stops.filter(t => t > mapTime).slice(0, 3)); } else ahead(mapView(), wanted()); });
function showScheme() {
  const now = theme(), root = document.documentElement;
  if (root.dataset.theme === now) return;
  root.dataset.theme = now; document.querySelector('meta[name=theme-color]').content = now === 'dark' ? '#141a20' : '#fbfaf7';
  if (map) { weather.setTheme(now); map.once('idle', () => drawMap()); }
}
darkScheme.addEventListener('change', showScheme);
// The maps of any model, and their page of the list.
const more = createMoreMaps({ box: $('more'), remembered, remember, theme, signOf, say, make: fields, inks: () => weather.inks(), centre: () => { const c = map?.getCenter(); return c ? [c.lat, c.wrap().lng] : [place.lat, place.lon]; },
  stamp: when => `${clock.weekday(when)} ${clock.clock(when)}`, day: when => `${clock.day(when)}, ${clock.clock(when)}`, onState: () => { if (mapShown() && mapsShown().includes('more')) legend(); }, onRest: resting, onLoad: () => { if (mapsShown().includes('more')) { showLayer(); showWhen(); } }, weeks: $('weeks'),
  onChoose: () => { if (layer === 'more') { showLayer(); showObserved(); showWhen(); settled(); } else showMaps('more'); },
  onBack: () => { moreList(false); focusList(); }, onClose: () => $('maps').close() });
// One button names the map shown and opens the list of all.
$('layers').innerHTML = Object.entries(MAPS).map(([name, [words]]) => `${GROUPS[name] ? `<h3>${GROUPS[name]}</h3>` : ''}<button type="button" role="radio" data-layer="${name}">${signOf(name)}<span>${words}</span></button>`).join('');
const layerButtons = [...$('layers').querySelectorAll('button')];
const nameOfMap = name => name === 'more' ? more.title() : t(MAPS[name][0]);
function showLayer() {
  for (const b of layerButtons) { const added = b.dataset.layer === second; b.setAttribute('aria-checked', String(b.dataset.layer === layer)); b.toggleAttribute('data-second', added); if (added) b.setAttribute('aria-description', t('Shown together')); else b.removeAttribute('aria-description'); }
  $('map-sign').innerHTML = signOf(layer); $('map-name').textContent = nameOfMap(layer);
  $('second').hidden = !second;
  if (second) { $('second-sign').innerHTML = signOf(second); $('second-name').textContent = nameOfMap(second); $('second').setAttribute('aria-label', say('Remove {1}', nameOfMap(second))); $('second').title = $('second').getAttribute('aria-label'); }
  showVariants();
}
// The height of the wind, the kind of pollen or what the stations show: a list for each of the maps that has one.
const CHOICES = {
  height: ['Wind height', () => HEIGHTS.map(h => [h, h ? `${(heightUnit() === 'm' ? h : roughly(h)).toLocaleString(getLanguage())} ${heightUnit()}` : t('Ground')]), () => height],
  measured: ['What the stations show', () => Object.entries(STATION_SHOWS).map(([name, [words]]) => [name, inUnits(t(words))]), () => measured],
  level: ['Level', () => more.levels(), () => more.level],
  kind: ['Kind of pollen', () => Object.entries(POLLENS).map(([name, words]) => [name, t(words)]), () => kind],
};
const variants = [$('variant'), $('variant-2')];
function showVariants() {
  const choices = [...new Set(mapsShown().map(choiceOf).filter(Boolean))].filter(name => name !== 'level' || more.levels().length);
  variants.forEach((box, i) => {
    box.hidden = !choices[i]; box.dataset.choice = choices[i] ?? '';
    if (box.hidden) return;
    const [words, list, now] = CHOICES[choices[i]];
    box.setAttribute('aria-label', t(words));
    box.innerHTML = list().map(([value, words]) => `<option value="${value}">${words}</option>`).join('');
    box.value = String(now());
  });
  $('extras').hidden = !second && !choices.length;
}
for (const box of variants) box.onchange = () => {
  const { value, dataset: { choice } } = box;
  if (choice === 'measured') { measured = value; remember('measured', measured); stationsLayer?.show(measured); return; }
  if (choice === 'level') { more.setLevel(value); return; }
  if (choice === 'kind') { kind = value; remember('pollen', kind); } else { height = +value; remember('height', height); }
  settled();
};
// A click from the keyboard has no detail; the focus ring is for the keyboard only.
$('open-maps').onclick = event => { $('maps').classList.toggle('tapped', event.detail > 0); moreList(layer === 'more'); $('maps').showModal(); focusList(); };
// The other page of the list: any map of any model. Those chosen there last are shown again at once.
function moreList(on) { $('maps').classList.toggle('more', on); $('list').hidden = on; $('more').hidden = !on; $('maps').setAttribute('aria-label', t(on ? 'More maps' : 'Map layer')); more.list(on); }
const focusList = () => ($('more').hidden ? $('layers').querySelector('[aria-checked=true]') : $('more').querySelector('[data-key=back]')).focus({ preventScroll: true });
$('maps').addEventListener('close', () => more.list(false));
$('maps').addEventListener('keydown', () => $('maps').classList.remove('tapped'));
$('layers').onkeydown = event => { const s = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key], all = layerButtons; if (s) { event.preventDefault(); all[(all.indexOf(document.activeElement) + s + all.length) % all.length].focus(); } };
// The maps to show from now on: one, or two together.
function showMaps(first, other = '') {
  if (first !== layer) remember('before', layer);
  // The maps of any model go with no other: they have their own way of being several.
  if (first === 'more' || other === 'more') other = '';
  layer = first; second = other === first ? '' : other; remember('layer', layer); remember('second', second);
  showLayer(); showObserved(); if (hours.length) placeStrip(); showWhen(); settled();
}
// Held down, a map is added to the one shown; one of two that is held goes away.
const together = name => name === 'more' || layer === 'more' ? showMaps(name) : name === second ? showMaps(layer) : name === layer ? showMaps(second || layer) : showMaps(layer, name);
$('second').onclick = () => { showMaps(layer); $('open-maps').focus({ preventScroll: true }); };
const HOLD_MS = 450;
let holdTimer = 0, holdAt = null, wasHeld = false;
const holdDone = () => { clearTimeout(holdTimer); wasHeld = true; const { name } = holdAt; holdAt = null; together(name); };
const letGo = () => { clearTimeout(holdTimer); holdAt = null; };
$('layers').onpointerdown = event => {
  const b = event.target.closest('[data-layer]'); letGo(); wasHeld = false;
  if (!b || event.button) return;
  holdAt = { x: event.clientX, y: event.clientY, when: event.timeStamp, name: b.dataset.layer }; holdTimer = setTimeout(holdDone, HOLD_MS);
};
$('layers').onpointermove = event => { if (holdAt && Math.hypot(event.clientX - holdAt.x, event.clientY - holdAt.y) > 10) letGo(); };
// The list stays until the finger leaves it, and a little more, so that no tap falls through to the map.
// On a busy page the finger may be gone before the timer is heard.
$('layers').onpointerup = $('layers').onpointercancel = event => { if (holdAt && event.type === 'pointerup' && event.timeStamp - holdAt.when >= HOLD_MS) holdDone(); letGo(); if (wasHeld) setTimeout(() => $('maps').close(), 50); };
$('layers').onpointerleave = letGo;
$('layers').oncontextmenu = event => event.preventDefault();
$('layers').onclick = event => {
  const b = event.target.closest('[data-layer]'); if (!b) return;
  if (wasHeld) { wasHeld = false; return; }
  if (b.dataset.layer === 'more' && !event.shiftKey && !event.metaKey && !event.ctrlKey) { moreList(true); focusList(); $('maps').scrollTop = 0; if (layer !== 'more') showMaps('more'); return; }
  $('maps').close();
  // With a key held down instead: the same from a mouse or the keyboard.
  if (event.shiftKey || event.metaKey || event.ctrlKey) together(b.dataset.layer); else showMaps(b.dataset.layer);
};
showLayer();

// ---- The panorama ----
const falling = createPrecipitation($('falling'), { vivid: true }), pano = $('pano'), heroScale = () => Math.min(2.5, devicePixelRatio || 1);
let azimuth = null, noonPictures = new Map(), settle = 0, note = '';
const PICTURES = 'aer-pictures', KEEP_PICTURES = 80;
// Finished pictures are kept on the device, so that a place seen before
// shows at once, before its terrain is ready again.
const pictureKey = (kind, t) => `https://aer.invalid/${keyOf(place)}${model && `/${model}`}${past === null ? '' : `/past-${past / HOUR}`}/${kind}/${Math.round(t / HOUR)}`;
async function keepPicture(key, source, gain) {
  if (!globalThis.caches) return;
  const blob = await new Promise(done => source.toBlob(done, 'image/jpeg', .82));
  if (!blob) return;
  try {
    const cache = await caches.open(PICTURES);
    await cache.delete(key);
    await cache.put(key, new Response(blob, { headers: { 'Content-Type': 'image/jpeg', 'X-Gain': String(gain) } }));
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - KEEP_PICTURES)).map(k => cache.delete(k)));
  } catch { /* no room: drawn again next time */ }
}
const keptPicture = async key => { try { const hit = await caches.match(key, { cacheName: PICTURES }); return hit && { blob: await hit.blob(), gain: Number(hit.headers.get('X-Gain')) || 1 }; } catch { return null; } };
function viewNote() {
  const far = nearest(time)?.maybe;
  $('view').classList.toggle('far', !!far);
  $('view-note').textContent = far ? t('Too far ahead to draw the sky') : note ? t(note) : '';
}
// Said over the panorama or over the map, whichever is shown.
function brieflyNote(text) {
  note = text; viewNote(); $('map-note').textContent = t(text);
  setTimeout(() => { $('map-note').textContent = ''; if (note === text) { note = ''; viewNote(); } }, 4000);
}
// The landscapes of the last favourites and of the last other places are kept,
// for exactly their points.
const isFavourite = key => favourites().some(p => landscapeKey(p) === key);
async function keptLandscape([lat, lon]) {
  const key = landscapeKey({ lat, lon }), surface = await restoreLandscape(key, isFavourite);
  return surface && { surface, forget: () => forgetLandscape(key) };
}
function keepLandscape() {
  if (panorama.whole) saveLandscape(landscapeKey(place), panorama.whole, isFavourite);
}
// What it shows of the towns: lights, or not (at first not: where lamps stand is a guess); streets: 'off', 'night'
// or 'always'. Never the buildings (also where an older version kept a choice).
const towns = { lights: false, streets: 'always', ...remembered('towns', {}), buildings: 'off' };
for (const what of ['lights', 'streets']) {
  const box = $(`town-${what}`), field = what === 'lights' ? 'checked' : 'value';
  box[field] = towns[what];
  box.onchange = () => { towns[what] = box[field]; remember('towns', towns); drawView(); drawDays(); };
}
const panorama = createPanorama({ kept: keptLandscape, towns: () => towns, onState: ({ kind, message }) => {
  if (kind === 'whole') return keepLandscape();
  if (kind === 'building') note = 'Drawing the panorama…';
  if (kind === 'error') { note = navigator.onLine === false ? 'The panorama needs a connection' : 'No panorama here right now'; console.warn('Panorama:', message); }
  if (kind === 'ready') { azimuth = remembered('azimuths', {})[keyOf(place)] ?? openView(panorama.surface.profile); }
  if (kind === 'ready' || kind === 'weather') { drawView(); drawDays(); }
  // Light pollution: the days' pictures are of noon.
  if (kind === 'glow') drawView();
  if (kind === 'ready') { keepSkyline(); if (!hours.length) note = ''; }
  skylineFailed = kind === 'error';
  if (skylineFailed || kind === 'ready' && !hours.length) giveBack();
  showAlmanac(); viewNote(); if (kind === 'ready') stationsPage.render();
} });
// `moving`: 'pan' while it is turned, 'time' while time runs.
function drawView(moving = false) {
  const h = nearest(time), box = $('view').getBoundingClientRect(), mine = place, at = moment;
  if (!panorama.surface || !h || h.maybe || !box.width) { if (h?.maybe || !box.width) falling.update(null); return; }
  panorama.draw({ date: new Date(at), W: box.width, H: box.height, az: azimuth, scale: heroScale(), moving, show: (source, { gain, view, done }) => {
    if (mine !== place) return;
    if (pano.width !== source.width || pano.height !== source.height) { pano.width = source.width; pano.height = source.height; }
    pano.getContext('2d').drawImage(source, 0, 0);
    pano.style.setProperty('--gain', gain.toFixed(2));
    pano.classList.add('drawn'); borrowed = false; placePoints(view);
    falling.update(nearest(time)?.maybe ? null : { forecast: view.local, W: view.W, H: view.H, radius: view.radius, rotation: view.rotation, light: view.light, lamps: view.lamps });
    if (note) { note = ''; viewNote(); }
    if (done) keepPicture(pictureKey('view', at), pano, gain);
  } });
}
// The days' small pictures: the sky at noon, or now when noon is past.
const pictureTime = d => Math.max(past === null && d >= clock.dayOf(Date.now()) ? thisHour() : 0, hours[0]?.t ?? 0, clock.at(d, 12));
const forecastDays = () => [...new Set(hours.filter(h => !h.maybe).map(h => clock.dayOf(h.t)))];
function setPicture(d, blob, gain) {
  const old = noonPictures.get(d); if (old) URL.revokeObjectURL(old.url);
  noonPictures.set(d, { url: URL.createObjectURL(blob), gain }); showPictures();
}
function showPictures() {
  for (const row of $('days').querySelectorAll('.d')) { const p = noonPictures.get(+row.dataset.day), thumb = row.querySelector('.thumb'); if (p && thumb) { thumb.style.backgroundImage = `url(${p.url})`; thumb.style.filter = `brightness(${p.gain.toFixed(2)})`; } }
}
function drawDays() {
  if (!panorama.surface || !hours.length) return;
  const mine = place;
  panorama.pictures(forecastDays().map(d => ({ date: new Date(pictureTime(d)), W: 192, H: 92, az: azimuth, scale: 1.5, show: (source, { gain }) => {
    if (mine !== place) return;
    const copy = Object.assign(document.createElement('canvas'), { width: source.width, height: source.height });
    copy.getContext('2d').drawImage(source, 0, 0);
    copy.toBlob(blob => { if (blob && mine === place) setPicture(d, blob, gain); }, 'image/jpeg', .82);
    keepPicture(pictureKey('day', pictureTime(d)), copy, gain);
  } })));
}
// The last pictures of the place are there at once, before its forecast and its
// terrain: the view of the hour nearest the one shown, until the new one is
// drawn. `borrowed`: it is of another hour, and goes if none can be drawn.
let borrowed = false;
async function showLast(mine) {
  if (!globalThis.caches) return;
  const start = pictureKey('view', 0).slice(0, -1), hour = Math.round(moment / HOUR);
  let nearest = null;
  try {
    for (const { url } of await (await caches.open(PICTURES)).keys()) if (url.startsWith(start)) { const h = +url.slice(start.length); if (nearest === null || Math.abs(h - hour) < Math.abs(nearest - hour)) nearest = h; }
  } catch { return; }
  if (nearest === null || mine !== visit) return;
  const view = await keptPicture(start + nearest), image = view && await createImageBitmap(view.blob).catch(() => null);
  if (!image || mine !== visit || panorama.surface || skylineFailed) return;
  pano.width = image.width; pano.height = image.height; pano.getContext('2d').drawImage(image, 0, 0);
  pano.style.setProperty('--gain', view.gain); pano.classList.add('drawn'); borrowed = nearest !== hour;
}
// After what is awaited has been drawn on the screen; soon in any case (a hidden page draws nothing).
const painted = work => Promise.race([work.then(() => new Promise(done => requestAnimationFrame(() => setTimeout(done)))), new Promise(done => setTimeout(done, document.hidden ? 0 : 1000))]);
const giveBack = () => { if (borrowed) pano.classList.remove('drawn'); borrowed = false; };
async function showKept(mine) {
  showLast(mine);
  for (const d of forecastDays()) { const kept = await keptPicture(pictureKey('day', pictureTime(d))); if (mine !== visit) return; if (kept && !noonPictures.has(d)) setPicture(d, kept.blob, kept.gain); }
}
// The compass points over the picture, only while it is turned.
const points = $('points'); let pointsGo = 0;
points.append(...Array.from({ length: 8 }, () => document.createElement('span')));
function showPoints(done) {
  clearTimeout(pointsGo);
  if (!points.classList.contains('on')) { compassPoints().forEach((name, k) => { points.children[k].textContent = name; points.children[k].hidden = true; }); points.classList.add('on'); }
  if (done) pointsGo = setTimeout(() => points.classList.remove('on'), 600);
}
function placePoints(view) {
  if (!points.classList.contains('on')) return;
  const seen = new Map(compassMarks(view, points.offsetTop + points.offsetHeight));
  [...points.children].forEach((mark, k) => { mark.hidden = !seen.has(k); if (seen.has(k)) mark.style.transform = `translateX(${seen.get(k).toFixed(1)}px) translateX(-50%)`; });
}
// Turning the view sideways; the direction is kept for the place. The days'
// small pictures follow once it has been still for some seconds.
function turn(degrees, done) {
  if (azimuth === null) return;
  azimuth = (azimuth + degrees + 360) % 360;
  showPoints(done); drawView(done ? false : 'pan');
  if (!done) return;
  panorama.hold();
  const all = { ...remembered('azimuths', {}) }; delete all[keyOf(place)];
  remember('azimuths', Object.fromEntries([...Object.entries(all).slice(-60), [keyOf(place), Math.round(azimuth * 10) / 10]]));
  drawDays();
}
let grip = null, turned = false;
pano.onpointerdown = event => { grip = event.clientX; turned = false; panorama.hold(Infinity); pano.setPointerCapture(event.pointerId); };
pano.onpointermove = event => { if (grip === null) return; const dx = event.clientX - grip; grip = event.clientX; if (dx) { turned = true; turn(-dx * 70 / pano.clientWidth, false); } };
pano.onpointerup = pano.onpointercancel = () => { if (grip === null) return; grip = null; if (turned) turn(0, true); else panorama.hold(); };
pano.onkeydown = event => { const s = { ArrowLeft: -5, ArrowRight: 5 }[event.key]; if (s) { event.preventDefault(); turn(s, true); } };
new ResizeObserver(() => drawView()).observe($('view'));

// ---- Time: one for everything ----
const WIDTH = 44, strip = $('hours');
const nearest = when => hours.length ? hours.reduce((a, b) => Math.abs(b.t - when) < Math.abs(a.t - when) ? b : a) : null;
let quiet = 0, drawing = 0;
// The cells of the strip: the hours, or every third one of the place's clock, with the
// first and the last, so that the strip still reaches all times. The map's always has every hour, as its maps have times of their own.
let cells = [], step = remembered('step', 1) === 3 ? 3 : 1, stepDrawn = 1;
const stepShown = () => mapShown() ? 1 : step;
// One in three tells of the hours nearest to it: their rain together, the highest chance
// and gusts, and the sky of a thunderstorm or of the wettest; the rest is its own.
function everyThird(list) {
  const kept = list.filter((h, i) => h.maybe || !i || i === list.length - 1 || Math.floor(clock.hourOf(h.t)) % 3 === 0), sure = kept.filter(h => !h.maybe), around = new Map(sure.map(h => [h, []]));
  let k = 0;
  for (const h of list) if (!h.maybe) { while (k + 1 < sure.length && Math.abs(sure[k + 1].t - h.t) < Math.abs(sure[k].t - h.t)) k++; around.get(sure[k]).push(h); }
  return kept.map(h => {
    if (h.maybe) return h;
    const own = around.get(h), rain = own.reduce((sum, o) => sum + o.precipitation, 0), wettest = own.reduce((a, b) => b.precipitation > a.precipitation ? b : a), gusts = own.map(o => o.gusts).filter(v => v != null);
    return { ...h, precipitation: rain, chance: Math.max(...own.map(o => o.chance ?? 0)), gusts: gusts.length ? Math.max(...gusts) : null, code: (own.find(o => o.code >= 95) ?? (wettest.precipitation >= .1 ? wettest : h)).code };
  });
}
// The middle of a cell of the strip is its hour; between two, the time runs
// evenly. Cells are counted from 0, with fractions.
const cellOf = when => { const i = Math.max(0, cells.findLastIndex(h => h.t <= when)), next = cells[i + 1]; return next ? i + Math.max(0, when - cells[i].t) / (next.t - cells[i].t) : i; };
const timeOf = cell => { const c = Math.max(0, Math.min(cells.length - 1, cell)), i = Math.floor(c), next = cells[i + 1]; return next ? cells[i].t + (c - i) * (next.t - cells[i].t) : cells[i].t; };
// With the map the strip comes to rest only at the times the map shown has:
// every hour, or 3 or 6 further ahead, or for totals; it depends on the view
// too. Maps that change smoothly (BLENDED: over gaps of so many hours) have
// the hours in between as well, and while the time moves, all times. The
// others show the nearest of theirs: between two, a shower would fade away
// in one place and appear in another. Past the last one, every hour (there is
// no map, and the legend says so).
// `own`: the map's times; `stops`: where the strip rests; `mapTime`: the time shown.
const BLENDED = { temperature: 3, zero: 3, wind: 3, motion: 3, pressure: 3, snow: 3, air: 3, waves: 3, sea: 12 };
// The map that the strip rests at the times of: of two, one that has only its own steps, as the other can go there too.
const timer = () => mapsShown().find(name => onStrip(name) && !BLENDED[name]) ?? mapsShown().find(onStrip) ?? layer;
let own = [], stops = [], stopsKey = '', mapTime = time;
const between = when => { const i = own.findLastIndex(t => t <= when), gap = own[i + 1] - own[i]; return own[i] !== when && gap <= (BLENDED[timer()] ?? 0) * HOUR; };
const timeShown = when => between(when) ? when : nearestStop(when);
// The strip under a finger or still running on, and the time that plays.
let dragging = false, held = false, landing = 0, playing = 0, halt = null;
const moving = () => dragging || playing > 0;
const nearestStop = when => stops.length ? stops.reduce((a, b) => Math.abs(b - when) < Math.abs(a - when) ? b : a) : nearest(when)?.t ?? when;
function timesOf(name) {
  if (name === 'more') return more.weekly ? [] : more.times;
  const at = pack.times(packed(name)[0], mapView()), last = at.at(-1) ?? -Infinity;
  return name === 'rain' ? [...at, ...pack.times('chance', mapView()).filter(t => t > last)] : at;
}
function findStops() {
  if (!hours.length || !map || !mapsShown().every(onStrip)) return;
  const at = timesOf(timer()).filter(t => t >= hours[0].t && t <= hours.at(-1).t);
  own = at;
  const last = at.at(-1) ?? -Infinity, next = [...at, ...hours.map(h => h.t).filter(t => t > last || between(t))].sort((a, b) => a - b), key = [at, next].join('|');
  if (key === stopsKey) return;
  stopsKey = key; stops = next; mapTime = moving() ? timeShown(moment) : nearestStop(moment);
  markStops(); if (mapShown()) { if (!moving()) placeStrip(); showWhen(); }
}
// What the strip snaps to, inside its cells; hours without a map are faint, those in between a little.
function markStops() {
  for (const old of strip.querySelectorAll('.stop')) old.remove();
  const real = new Set(own);
  for (const cell of strip.children) { cell.classList.toggle('off', stops.length > 0); cell.classList.remove('between'); }
  for (const t of stops) {
    const at = cellOf(t), i = Math.floor(at), mark = node('s', '', 'stop');
    mark.style.left = `${(at - i + .5) * WIDTH}px`; strip.children[i]?.querySelector('.hour').append(mark);
    if (at === i) { strip.children[i]?.classList.remove('off'); strip.children[i]?.classList.toggle('between', !real.has(t) && t < own.at(-1)); }
  }
}
function placeStrip() { quiet = performance.now() + 150; strip.scrollLeft = cellOf(mapShown() && !moving() ? mapTime : moment) * WIDTH + WIDTH / 2; }
// `scroll`: move the strip too; `now`: from here on follow the present;
// `running`: one of many small steps; `free`: between the map's times too; `still`: no movement to be seen.
function setTime(when, { scroll = true, now = false, running = false, still = false, free = false } = {}) {
  if (!hours.length) return;
  if (!free) { dragging = false; again = false; }
  if (mapShown() && !now && !free) when = nearestStop(when);
  const h = nearest(when), stop = free ? timeShown(when) : nearestStop(when), hour = h.t !== time, other = stop !== mapTime;
  live = now; time = h.t; mapTime = stop; moment = Math.max(hours[0].t, Math.min(hours.at(-1).t, when));
  if (running && !hour) showWhen(); else { numbers(); viewNote(); }
  markChart();
  if (free && between(when)) { clearTimeout(drawing); follow(); }
  else if (!running || hour || other) { clearTimeout(drawing); drawing = setTimeout(drawMap, 60); }
  if (scroll) placeStrip();
  clearTimeout(settle);
  if (still) drawView(); else { drawView('time'); settle = setTimeout(() => drawView(), 220); }
}
const toNow = options => setTime(Date.now(), { ...options, now: true });
// The same time again, after the hours have changed.
const sameTime = () => live ? toNow() : setTime(moment);
function showWhen() { if (weekly() && more.week !== null) { $('when').textContent = more.weekText(); return; } if (stationed()) { $('when').textContent = measuredAt() === null ? t('Latest measurements') : momentText(measuredAt()); return; } const at = observing() ? watched()?.frame?.time : mapShown() ? mapTime : moment; $('when').textContent = at && (observing() || nearest(time)) ? `${clock.day(at)}, ${clock.clock(at)}` : ''; strip.setAttribute('aria-valuetext', $('when').textContent); }
function numbers() {
  const h = nearest(time);
  showWhen();
  strip.setAttribute('aria-label', t('Time')); strip.setAttribute('aria-valuemax', String(Math.max(0, hours.length - 1))); strip.setAttribute('aria-valuenow', String(Math.max(0, hours.indexOf(h))));
  const sure = h?.intervals ?? {}, range = $('now-range');
  range.textContent = sure.temperature ? rangeText(...ends(sure.temperature).map(v => Math.round(warmth(v)))) : '';
  range.title = t('68% confidence interval'); range.setAttribute('aria-label', `${range.title}: ${range.textContent}`);
  showModels(h); showAir(h);
  if (!h) return;
  const chance = Math.round(h.chance ?? 0);
  $('now-number').textContent = h.maybe ? `${chance}%` : `${Math.round(warmth(h.temperature))}°`;
  $('now-sky').textContent = h.maybe ? t('Chance of rain') : skyWords(h.code);
  $('now-more').textContent = h.maybe ? say('{1} of 51 forecasts have rain', Math.round(h.chance * .51))
    : [(h.precipitation >= .1 || sure.precipitation?.[3] >= POSSIBLE) && `${tenths(h.precipitation)} mm${among(sure.precipitation, tenths) || perhaps(sure.precipitation, text => ` (${text})`)}`, chance >= 10 && say('{1}% chance of rain', chance), h.wind != null && inUnits(say('Wind {1} km/h {2}, gusts {3}', `${Math.round(windy(h.wind))}${among(sure.wind, windText)}`, compass(h.windDirection), `${Math.round(windy(h.gusts))}${among(sure.gusts, windText)}`))].filter(Boolean).join(' · ');
  for (const d of $('days').querySelectorAll('.d')) d.setAttribute('aria-current', String(+d.dataset.day === clock.dayOf(time)));
}
// Rain of a dry hour is mentioned where this much (mm) is within the interval of 95 %: that
// of 68 % has so little of it that it would warn of one wet hour in ten.
const POSSIBLE = .5;
// The ends of the interval of 68 % (confidence.js), after a value; nothing where they are alike.
const ends = interval => [interval[1], interval[2]];
const tenths = mm => mm < .05 ? '0' : mm < 10 ? mm.toFixed(1) : String(Math.round(mm));
const windText = v => String(Math.round(windy(v)));
const among = (interval, text) => { const [low, high] = ends(interval ?? [0, 0, 0, 0]).map(text); return low === high ? '' : ` (${low}–${high})`; };
// Instead, where only the interval of 95 % has rain.
const perhaps = (interval, put) => interval?.[3] >= POSSIBLE && interval[2] < .05 ? put(say('perhaps up to {1}', tenths(interval[3]))) : '';
const rangeText = (low, high) => low === high ? '' : low < 0 ? `${low} – ${high}°`.replaceAll('-', '−') : `${low}–${high}°`;
// The models that have the hour shown, each with its temperature. The one
// chosen stays chosen where it has none; the median is shown there.
function showModels(h) {
  if (!h) return;
  const select = $('model'), has = h.models ?? {}, count = Object.keys(has).length, degrees = v => ` · ${Math.round(warmth(v))}°`;
  $('model-row').hidden = !hours.some(x => x.models && Object.keys(x.models).length);
  const list = h.maybe ? [[model, t('Only the chance of rain, from 51 forecasts')]] : [
    ['', count === 1 && past !== null ? say('Only {1}', modelOf(Object.keys(has)[0]).name) + degrees(h.median) : count > 1 ? say(h.adjusted ? 'Median of {1} models, adjusted' : 'Median of {1} models', count) + degrees(h.median) : t('Best model for the place')],
    ...PLACE_MODELS.filter(m => m.id in has || m.id === model).map(m => [m.id, m.id in has ? `${m.name} (${m.by})${degrees(has[m.id])}` : say('{1}: not at this time', m.name)])];
  const key = JSON.stringify(list);
  if (select.dataset.list !== key) { select.dataset.list = key; select.replaceChildren(...list.map(([value, text]) => Object.assign(node('option', text), { value }))); }
  select.value = model; select.disabled = !!h.maybe;
}
// While its list is open, the hours stand still.
$('model').onpointerdown = $('model').onfocus = () => { if (playing) stop(); };
$('model').onchange = async event => {
  const before = model;
  model = event.target.value; remember('model', model);
  if (!loaded) { load({ keepTime: true }); settled(); return; }
  const mine = ++visit, at = [place.lat, place.lon];
  try {
    const forecast = await forecastFor(at, { strict: true }), next = hoursOf(forecast);
    if (mine !== visit) return;
    if (!next.length) throw new Error('no hours');
    try { await addChance(next, mine); } catch (error) { console.warn('Chance of rain:', error); }
    if (mine !== visit) return;
    swap(next); panorama.refresh(at, forecast, past !== null); settled();
  } catch (error) {
    if (mine !== visit) return;
    console.warn('Model:', error);
    model = before; remember('model', model); numbers(); brieflyNote('The forecast did not load');
  }
};
strip.onscroll = () => {
  if (performance.now() < quiet || !hours.length) return;
  swiped = performance.now();
  const cell = strip.scrollLeft / WIDTH - .5;
  // Over the map it moves freely, and comes to rest on one of the map's times.
  if (mapShown()) {
    if (!dragging && Math.abs(Math.max(0, cell) - cellOf(mapTime)) * WIDTH <= 1) return;
    dragging = true; setTime(timeOf(cell), { scroll: false, running: true, free: true }); landSoon();
    return;
  }
  // Less than a pixel is rounding, not a movement.
  if (Math.abs(Math.max(0, cell) - cellOf(moment)) * WIDTH > 1) setTime(timeOf(cell), { scroll: false, running: true });
};
function land() { clearTimeout(landing); if (dragging && !held) setTime(moment); }
function landSoon() { clearTimeout(landing); landing = setTimeout(land, 180); }
strip.addEventListener('touchstart', () => { held = true; }, { passive: true });
for (const end of ['touchend', 'touchcancel']) strip.addEventListener(end, () => { held = false; landSoon(); });
strip.addEventListener('scrollend', () => { if (dragging) landSoon(); });
strip.onpointerdown = () => { if (!playing) return; const at = moment; stop(); if (mapShown()) { moment = at; dragging = true; landSoon(); } };
// A tap on an hour goes to it; on its coloured number of the air it also opens the air quality, and
// another on that of the same hour closes it. Not a swipe, nor a touch that stops the strip while it runs on.
let touched = null, swiped = -Infinity;
strip.addEventListener('pointerdown', event => { touched = { x: event.clientX, y: event.clientY, left: strip.scrollLeft, ran: performance.now() - swiped < 120 }; });
const tapped = event => !!touched && !touched.ran && Math.hypot(event.clientX - touched.x, event.clientY - touched.y) < 8 && Math.abs(strip.scrollLeft - touched.left) < 2;
strip.onclick = event => {
  const cell = event.target.closest('.h'); if (!cell) return;
  const { t: when } = cells[[...strip.children].indexOf(cell)];
  if (mapShown() || !event.target.closest('.wx-aq') || !tapped(event)) return setTime(when);
  const same = Math.round(cellOf(moment)) === Math.round(cellOf(when));
  openAir(!(airOpen && same)); if (!same || airOpen && !live) setTime(when);
};
strip.onkeydown = event => { const s = { ArrowLeft: -1, ArrowRight: 1 }[event.key], next = s && (mapShown() && stops.length ? stops[stops.indexOf(mapTime) + s] : (s > 0 ? cells.find(c => c.t > time) : cells.findLast(c => c.t < time))?.t); if (!s && !mapShown() && ['Enter', ' '].includes(event.key)) { event.preventDefault(); openAir(!airOpen); } if (next) { event.preventDefault(); setTime(next); } };
// The air of an hour: its index, what sets it, and the amount of each pollutant in µg/m³
// over the colour of its own class. Dust is part of the particles and has no class.
let airOpen = remembered('air', false);
function airOf(h) {
  const band = airLevel(h?.aqi);
  if (!band) return `<p>${t('No air quality forecast for this hour')}</p>`;
  const { main } = pollutants(h), amount = v => v < 10 ? v.toFixed(1) : Math.round(v), index = Math.round(h.aqi);
  return `<p><b>${t(`Air ${band.label.toLowerCase()}`)}</b> <span>${main ? say('European index {1}, set by {2}.', index, t(main)) : say('European index {1}.', index)}</span><small>µg/m³</small></p><div>${[...POLLUTANTS, ['dust', null, 'Dust']].filter(([value]) => h[value] != null)
    .map(([value, sub, label]) => { const own = airLevel(h[sub]); return `<span${own ? ` style="--c:${own.colour}" title="${t(own.label)}"` : ''}><small>${t(label)}</small><b>${amount(h[value])}</b></span>`; }).join('')}</div>`;
}
const put = (box, html) => { if (box.dataset.html !== html) { box.dataset.html = html; box.innerHTML = html; } };
function showAir(h = nearest(time)) { const box = $('air'); box.hidden = !airOpen || h?.aqi == null; box.setAttribute('aria-label', t('Air quality')); if (!box.hidden) put(box, airOf(h)); }
function openAir(on) { airOpen = on; remember('air', on); showAir(); }
// One column for each hour or for three; what plays goes on.
$('step').onclick = () => { step = step === 3 ? 1 : 3; remember('step', step); fillStrip(); placeStrip(); };
// A tap on a day goes to its noon and opens its chart under it; another closes
// the chart. A tap on the chart, or a finger moved along it, goes to that hour;
// the numbers over the panorama say its values.
$('days').onclick = event => {
  const chart = event.target.closest('.chart'), row = event.target.closest('.d');
  if (chart) return chartTime(chart, event.clientX);
  if (!row) return;
  const d = +row.dataset.day;
  if (openDay === d) { openDay = null; showChart(); return; }
  openDay = d;
  if (playing) stop();
  setTime(pictureTime(d)); showChart();
  row.scrollIntoView({ block: 'nearest' }); $('days').querySelector('.chart')?.scrollIntoView({ block: 'nearest' });
};
let drawn = null;
$('days').onpointerdown = event => { const chart = event.target.closest('.chart'); drawn = chart && { chart, x: event.clientX, on: false }; };
$('days').onpointermove = event => {
  if (!drawn || !event.buttons) return;
  if (!drawn.on && Math.abs(event.clientX - drawn.x) < 6) return;
  if (!drawn.on) { drawn.on = true; drawn.chart.setPointerCapture(event.pointerId); }
  chartTime(drawn.chart, event.clientX);
};
$('days').onpointerup = $('days').onpointercancel = () => { drawn = null; };
function chartTime(chart, clientX) {
  const box = chart.firstElementChild.getBoundingClientRect(), own = hours.filter(h => !h.maybe && clock.dayOf(h.t) === openDay);
  if (!own.length || !box.width) return;
  const [start, end] = dayEnds(openDay), wide = chart.firstElementChild.viewBox.baseVal.width;
  const when = columns(start, end, wide).timeAt((clientX - box.left) * wide / box.width), h = own.reduce((a, b) => Math.abs(b.t - when) < Math.abs(a.t - when) ? b : a);
  if (playing) stop();
  if (h.t !== moment) setTime(h.t);
}
$('to-now').onclick = () => { if (observing()) return watched().latest(); if (past !== null) return goBack(null); if (stationed()) return stationsLayer.refresh(); if (weekly()) { more.firstWeek(); showWhen(); settled(); return; } stop(); toNow(); };
// Played, a cell of the strip lasts this long.
const CELL_MS = 700;
function playButton(on) { $('play').classList.toggle('on', on); $('play').title = on ? 'Pause' : 'Play'; $('play').setAttribute('aria-label', $('play').title); }
function stop() {
  if (playing && mapShown()) moment = mapTime = nearestStop(moment);
  cancelAnimationFrame(playing); playing = 0; halt = null; strip.classList.remove('gliding'); playButton(false);
}
$('play').onclick = () => {
  if (observing()) return watched().toggle();
  // Over the map a pause runs on to the next of its times; pressed again before that, it goes on.
  if (playing && !mapShown()) return stop();
  if (playing) { halt = halt === null ? stops.find(t => t >= moment) ?? moment : null; playButton(halt === null); return; }
  if (mapShown()) { dragging = false; moment = mapTime; strip.classList.add('gliding'); }
  let before = performance.now();
  const step = now => {
    const passed = Math.max(0, Math.min(100, now - before)) / CELL_MS; before = now;
    // A map of any model is waited for, as it may take longer to come than to be seen.
    if (mapShown() && layer === 'more' && more.loading && !document.hidden) { playing = requestAnimationFrame(step); return; }
    // Over the map an hour lasts as long, or for those with times of their own only, the way from one to the next.
    if (mapShown()) {
      const i = stops.findLastIndex(t => t <= moment), next = stops[i + 1], end = halt ?? stops.at(-1);
      const cell = next === undefined ? Infinity : cellOf(moment) + passed * (BLENDED[timer()] ? 1 : cellOf(next) - cellOf(stops[i] ?? moment));
      if (!(cell < cellOf(end)) || document.hidden) { const last = document.hidden ? moment : end; stop(); return setTime(last ?? moment); }
      strip.classList.add('gliding'); setTime(timeOf(cell), { running: true, free: true }); playing = requestAnimationFrame(step); return;
    }
    if (halt !== null) return stop();
    strip.classList.remove('gliding');
    const cell = cellOf(moment) + passed;
    if (cell >= cells.length - 1 || document.hidden) { if (hours.length) setTime(timeOf(cell)); return stop(); }
    setTime(timeOf(cell), { running: true }); playing = requestAnimationFrame(step);
  };
  playing = requestAnimationFrame(step);
  playButton(true);
};

// ---- Hours and days ----
// The rows one can add under the hours: what they are called, and their value.
const ROWS = {
  freezing: [() => `${Math.round(warmth(0))} ${TEMPERATURES[units.temperature] ?? '°C'}, ${heightUnit()}`, h => h.freezingLevel == null ? '' : roughly(h.freezingLevel)],
  humidity: [() => t('humid. %'), h => h.humidity == null ? '' : Math.round(h.humidity)],
  visibility: [() => t('visib. km'), h => h.visibility == null ? '' : h.visibility < 9950 ? (h.visibility / 1000).toFixed(1) : Math.round(h.visibility / 1000)],
};
let rows = remembered('rows', []).filter(name => name in ROWS);
for (const box of document.querySelectorAll('[data-row]')) {
  box.checked = rows.includes(box.dataset.row);
  box.onchange = () => { rows = Object.keys(ROWS).filter(name => document.querySelector(`[data-row="${name}"]`).checked); remember('rows', rows); render(); sameTime(); };
}
const extra = value => rows.map(name => `<small>${value(ROWS[name])}</small>`).join('');
const amountText = mm => mm < .1 ? t('Dry') : `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`;
// A day's amount, `total`: the median of the models' totals; where few models have
// the whole day that of the ensemble, `many`; null with a model chosen (the sum of
// its hours). `few`: how many models there are, where the ensemble stands in.
// `interval`: of the amount, from the models' totals; without two of them, the ensemble's own.
const ENOUGH = 4;
function totalsOf(own) {
  const many = ensembleTotal(own.map(h => h.members)), all = totalOf(own.map(h => h.amounts));
  const middle = own.length && (own[0].t + own.at(-1).t) / 2, interval = all && own[0].modelled ? rainInterval('day', all.totals, daysAhead(middle, own[0].modelled), middle) : many?.interval ?? null;
  if (model && own.some(h => model in (h.amounts ?? {}))) return { total: null, many, interval };
  const few = many && !(all?.count >= ENOUGH), total = few ? many : all;
  return { total, many, interval: total && holding(interval, total.median), ...(few ? { few: all?.count } : {}) };
}
// The day whose chart is open, or null.
let openDay = null;
const dayEnds = d => [clock.at(d, 0), clock.at(d + 1, 0)];
function showChart() {
  const list = $('days'); list.querySelector('.chart')?.remove();
  for (const row of list.querySelectorAll('.d')) row.setAttribute('aria-expanded', String(+row.dataset.day === openDay));
  const row = openDay !== null && list.querySelector(`.d[data-day="${openDay}"]`);
  if (!row) { openDay = null; return; }
  const [start, end] = dayEnds(openDay), chart = node('div', '', 'chart');
  const own = hours.filter(h => !h.maybe && clock.dayOf(h.t) === openDay), { few } = totalsOf(own);
  chart.innerHTML = dayChart({ hours: chartHours(own), least: leastWind(), start, end, width: Math.max(280, Math.min(720, list.clientWidth - 32)),
    text: { title: `${clock.day(clock.at(openDay, 12))}: ${t('Temperature')}, ${t('Rain')}, ${t('Wind')}`, temperature: inUnits(t('Temperature, °C')), rain: t('Rain, mm'), wind: inUnits(t('Wind, km/h')), gusts: t('gusts'), air: t('Air quality index'), hour: clock.hour } });
  if (own.some(h => h.aqi != null)) chart.append(node('div', '', 'air'));
  chart.append(node('p', t('Shading and strokes: what will be measured is within the darker or thicker 68 times in 100, within the lighter or thinner 95.')));
  if (few) chart.append(node('p', say('Only {1} models have this whole day, so its hours are uncertain and may not add up to its amount, which is from 51 forecasts.', few), 'few'));
  row.after(chart); markChart();
}
// The time shown, on the chart.
function markChart() {
  const svg = $('days').querySelector('.chart svg'); if (!svg) return;
  const [start, end] = dayEnds(openDay), line = svg.querySelector('.cursor'), on = moment >= start && moment < end;
  line.setAttribute('visibility', on ? 'visible' : 'hidden');
  // The pollutants of the hour it stands on.
  const air = $('days').querySelector('.chart .air'); if (air) { air.hidden = !on; if (on) put(air, airOf(nearest(time))); }
  if (on) line.setAttribute('transform', `translate(${columns(start, end, svg.viewBox.baseVal.width).x(moment).toFixed(1)} 0)`);
}
function fillStrip() {
  stepDrawn = stepShown(); cells = stepDrawn === 3 ? everyThird(hours) : hours;
  const button = $('step'); button.setAttribute('aria-pressed', String(step === 3)); button.title = t('One column for three hours'); button.setAttribute('aria-label', button.title);
  strip.innerHTML = cells.map((h, i) => {
    const first = !i || clock.dayOf(h.t) !== clock.dayOf(cells[i - 1].t), chance = Math.round(h.chance ?? 0), top = `${first ? `<em>${clock.day(h.t)}</em>` : ''}<small class="hour">${clock.hour(h.t)}</small>`;
    return h.maybe ? `<div class="h maybe">${top}<u style="--mm:${chance * .6}px"></u><b>${chance}%</b></div>`
      : `<div class="h${past === null && h.t < thisHour() ? ' gone' : ''}">${top}${symbol(h.code, h.day)}<span>${Math.round(warmth(h.temperature))}°</span><small>${h.apparent == null ? '' : `${Math.round(warmth(h.apparent))}°`}</small><u style="--mm:${h.precipitation < .1 ? 0 : Math.min(14, 3 + h.precipitation * 3)}px"></u><b>${chance >= 10 ? `${chance}%` : ''}</b><span class="wind">${h.wind == null ? '' : windText(h.wind)}<i>${h.gusts == null ? '' : `/${windText(h.gusts)}`}</i></span><span class="badges">${uvCell(h.uv)}${airCell(h)}</span>${extra(([, of]) => of(h))}</div>`;
  }).join('');
  // Other hours: the map's times among them.
  stops = own = []; stopsKey = ''; findStops();
  // What each row is, in front of the hours.
  $('rows').innerHTML = `<small class="hour"></small><svg></svg><span>${inUnits('°C')}</span><small>${t('feels')}</small><u>${stepDrawn === 3 ? 'mm/3h' : 'mm'}</u><b>${t('chance')}</b><span class="wind">${windUnit()}</span><span class="badges">UV · ${t('air')}</span>${extra(([label]) => label())}`;
}
function render() {
  $('place-name').textContent = $('almanac-place').textContent = nameOf(place);
  fillStrip();
  const days = new Map(), today = clock.dayOf(Date.now());
  for (const h of hours) { const d = clock.dayOf(h.t); if (!days.has(d)) days.set(d, []); days.get(d).push(h); }
  // A day with only a few hours of full forecast left is for the outlook, as those after it.
  const near = [...days].filter(([, list]) => { const own = list.filter(h => !h.maybe).length; return own >= 6 || own === list.length; });
  $('days').innerHTML = near.map(([d, list]) => {
    const noon = clock.at(d, 12), own = list.filter(h => !h.maybe), most = Math.round(Math.max(0, ...list.map(h => h.chance ?? 0)));
    const name = `<span><b${past === null && d === today - 1 ? ' class="yesterday"' : ''}>${d === today ? t('Today') : past === null && d === today - 1 ? t('Yesterday') : clock.weekday(noon)}</b><small>${clock.date(noon)}</small></span>`;
    // A wet day shows its wettest hour, a dry one the hour of its picture.
    // Its chance is of the whole day, by the ensemble: the highest of the hours says less. Where
    // they agree on rain but not on the hour, no hour may be wet: showers, then.
    const { total, many, interval } = totalsOf(own), mm = total?.median ?? own.reduce((sum, h) => sum + h.precipitation, 0), at = pictureTime(d), T = own.map(h => warmth(h.temperature)), over = past === null && d < today;
    const hour = mm >= .5 ? own.reduce((a, b) => b.precipitation > a.precipitation ? b : a) : own.reduce((a, b) => Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a);
    const code = mm >= .5 && hour.precipitation < .1 ? (hour.temperature <= 1 ? 85 : 80) : hour.code, range = (mm >= .1 || interval?.[3] >= POSSIBLE) && among(interval, tenths).trim().slice(1, -1) || perhaps(interval, text => text);
    return `<button type="button" class="d" data-day="${d}">${name}<span class="thumb"></span>${symbol(code, mm >= .5 || hour.day)}<small>${amountText(mm)}${range && `<i>${range} mm</i>`}${over ? '' : many ? many.chance >= 10 ? `<i>≥ ${DAY_WET} mm: ${Math.round(many.chance)}%</i>` : '' : most >= 10 ? `<i>${say('{1}% chance', most)}</i>` : ''}</small><span class="t"><b>${Math.round(Math.max(...T))}°</b><small>${Math.round(Math.min(...T))}°</small></span></button>`;
  }).join('');
  showPictures(); showChart(); showOutlook();
}
// The next two weeks, under the days, from tomorrow: outlook.js. Always of the
// median, also where a single model is shown. A tap, or a finger along it, tells a day's numbers.
let ensembleDays = null, outlook = [], outlookDay = null;
// The typical temperatures of these days, as two lines and bands, where they are wanted: they cost up to 26 requests a place, once in seven weeks.
let wantTypical = remembered('typical', false), typical = null, typicalOff = null;
async function addTypical(at) {
  if (!wantTypical || past !== null || !Number.isFinite(elevation)) return;
  typicalOff?.abort(); const { signal } = typicalOff = new AbortController();
  try { const got = await loadTypical(at, { elevation, today: clock.dayOf(Date.now()), signal }); if (wantTypical && !signal.aborted) { typical = got; showOutlook(); } } catch (error) { if (!signal.aborted) console.info('Typical temperatures:', error.message); }
}
async function loadOutlook(mine, at) {
  let got = null;
  try { got = await loadEnsembleDays(at, { zone: clock.zone, timeout: 12000 }); } catch (error) { console.warn('Outlook:', error); }
  if (mine !== visit || !got || got.fetched < Date.now() - DAY) return;
  ensembleDays = got; showOutlook(); addTypical(at);
}
function showOutlook() {
  const box = $('outlook'), today = clock.dayOf(Date.now()), whole = new Map(), by = new Map();
  for (const h of hours) if (!h.maybe) { const d = clock.dayOf(h.t); if (!by.has(d)) by.set(d, []); by.get(d).push(h); }
  for (const [d, own] of by) {
    const [start, end] = dayEnds(d); if (own.length < (end - start) / HOUR) continue;
    const { total, many, interval } = totalsOf(own), T = own.map(h => h.median ?? h.temperature), rain = total ?? totalOf(own.map(h => h.amounts)) ?? many;
    whole.set(d, { highest: Math.max(...T), lowest: Math.min(...T), rain: rain && interval && { median: rain.median, interval: holding(interval, rain.median) }, chance: many?.chance });
  }
  outlook = ensembleDays && past === null && hours.length ? outlookOf(ensembleDays, whole, today + 1) : [];
  box.hidden = outlook.length < 7;
  if (box.hidden) { box.replaceChildren(); return; }
  if (!outlook.some(d => d.day === outlookDay)) outlookDay = null;
  const usual = typicalDays(), since = usual && `${typical.years[0]}–${typical.years[1]}`, wide = Math.max(300, Math.min(720, ($('days').clientWidth || 390) - 32)), noon = d => clock.at(d, 12), weekend = d => [0, 6].includes(new Date(d * DAY).getUTCDay());
  box.innerHTML = `<h2>${t('The next two weeks')}</h2><div class="chart">${outlookChart({ days: outlook, width: wide, warmth, holiday: weekend, typical: usual,
    text: { title: `${t('The next two weeks')}: ${t('Temperature')}, ${t('Rain')}`, temperature: inUnits('°C'), highest: t('highest'), lowest: t('lowest'), rain: t('Rain, mm'), chance: `${t('Chance of rain')}, % (≥ ${DAY_WET} mm)`, weekday: d => { const name = clock.weekday(noon(d)).replace('.', ''); return larger() && dayColumns(outlook.length, wide).w < 34 ? [...name][0].toUpperCase() : name.slice(0, 3); }, date: d => String(new Date(d * DAY).getUTCDate()) } })}<p class="told" aria-live="polite"></p>${usual ? '<p class="told than" aria-live="polite"></p>' : ''}<p class="sure">${t('Confidence intervals')}: <i></i>68% <i class="whole"></i>95%</p>${usual ? `<p class="sure"><i class="line"></i>${say('typical for these days, {1}; the band holds 68% of them', since)}</p>` : ''}</div>`;
  tellOutlook();
}
// Of each of the days shown, or null.
const typicalDays = () => { const all = wantTypical && typical ? outlook.map(d => typicalOn(typical, d.day)) : [null]; return all.every(Boolean) ? all : null; };
function tellOutlook() {
  const i = outlook.findIndex(d => d.day === outlookDay), d = outlook[i], usual = typicalDays()?.[i], svg = $('outlook').querySelector('svg'), pick = svg.querySelector('.pick');
  pick.setAttribute('visibility', d ? 'visible' : 'hidden'); if (d) pick.setAttribute('transform', `translate(${(i * dayColumns(outlook.length, svg.viewBox.baseVal.width).w).toFixed(1)} 0)`);
  const degrees = ({ value, interval }) => { const [low, high] = ends(interval).map(v => Math.round(warmth(v))); return `${Math.round(warmth(value))}° (${rangeText(low, high) || `${low}°`})`.replaceAll('-', '−'); };
  $('outlook').querySelector('.told').textContent = !d ? '' : `${clock.day(clock.at(d.day, 12))}: ${t('highest')} ${degrees(d.highest)}, ${t('lowest')} ${degrees(d.lowest)} · ${t('Rain')} ${tenths(d.rain.value)} mm${among(d.rain.interval, tenths) || perhaps(d.rain.interval, text => ` (${text})`)} · ≥ ${DAY_WET} mm: ${Math.round(d.chance)}%`;
  const box = $('outlook').querySelector('.than'); if (!box) return;
  // Against the season: in words, and only while the forecast knows more than it.
  const words = ['highest', 'lowest'].map(what => [what, d && usual && against(d[what], usual[what])]).filter(([, how]) => how).map(([what, how]) => `${t(what)} ${t(THAN[how])}`);
  box.textContent = !d || !usual ? '' : `${say('Typical: highest {1}, lowest {2}', degrees(usual.highest), degrees(usual.lowest))}. ${words.length ? `${t('Forecast')}: ${words.join(', ')}.` : t('The forecast is too uncertain to compare.')}`;
}
const THAN = { usual: 'usual for these days', warmer: 'warmer than usual', colder: 'colder than usual', 'much warmer': 'much warmer than usual', 'much colder': 'much colder than usual' };
function outlookAt(clientX) {
  const svg = $('outlook').querySelector('svg'), box = svg?.getBoundingClientRect(); if (!box?.width) return;
  const wide = svg.viewBox.baseVal.width, d = outlook[dayColumns(outlook.length, wide).at((clientX - box.left) * wide / box.width)].day;
  if (d !== outlookDay) { outlookDay = d; tellOutlook(); }
}
$('outlook').onclick = event => { if (event.target.closest('svg')) outlookAt(event.clientX); };
$('outlook').onpointermove = event => { if (event.buttons && event.target.closest('svg')) outlookAt(event.clientX); };
// The chance of rain at the place, for the hours each step covers, and as
// steps of its own past the last hour.
async function addChance(list, mine) {
  if (past !== null) return;
  const here = { centre: [place.lat, place.lon], bounds: null }, last = list.at(-1).t, from = Math.max(list[0].t, thisHour()), later = [];
  await pack.open();
  let before = 0;
  if (pack.chances) {
    const all = await pack.chances(here.centre, from - 1); if (mine !== visit) return;
    for (const { time: when, hours, value: chance } of all) { for (const h of list) if (h.t >= from && h.t > when - hours * HOUR && h.t <= when) h.chance = chance; if (when > last) later.push({ t: when, chance, maybe: true }); }
  } else for (const when of pack.times('chance', here)) {
    if (when >= from) {
      const got = await pack.rain(when, here, 'chance'), chance = got && rainAt(got, place.lon, place.lat);
      if (mine !== visit) return;
      if (chance != null) { for (const h of list) if (h.t >= from && h.t > before && h.t <= when) h.chance = chance; if (when > last) later.push({ t: when, chance, maybe: true }); }
    }
    before = when;
  }
  list.push(...later);
}
// The hours of a forecast from the current one on, or from that of the past.
const thisHour = () => Math.floor(Date.now() / HOUR) * HOUR;
// The first hour shown in the present: this one, or yesterday's first.
const firstHour = () => yesterday ? clock.at(clock.dayOf(Date.now()) - 1, 0) : thisHour();
function hoursOf(forecast) {
  const at = new Map(forecast.time.map((s, i) => [s, i]));
  return forecastHours(forecast, past ?? firstHour(), { hours: Infinity }).filter(h => h.temperature != null && h.code != null)
    .map(h => ({ ...h, t: h.time * 1000, day: !!h.day, precipitation: h.precipitation ?? 0, models: forecast.models?.[at.get(h.time)], median: forecast.median?.[at.get(h.time)], adjusted: forecast.adjusted?.[at.get(h.time)] ?? 0, amounts: forecast.amounts?.[at.get(h.time)], intervals: forecast.intervals?.[at.get(h.time)], modelled: forecast.modelled, members: forecast.members?.[at.get(h.time)] }));
}
// The forecast of a place: the medians of the models, or the values of the one
// chosen where it has them; what neither has is of Open-Meteo's best model. `strict`: fail without the chosen one, instead of doing without.
const OLDER = 6 * HOUR;
async function forecastFor(at, { strict = false } = {}) {
  if (past !== null) return forecastThen(at, past);
  const id = model, quietly = what => error => { console.warn(what, error); return null; };
  const [best, all, many, adjust] = await Promise.all([loadForecast(at).catch(() => loadForecast(at)), loadModels(at, { timeout: 8000 }).catch(quietly('Models:')), loadEnsemble(at, { timeout: 8000 }).catch(quietly('Ensemble:')), terrainAdjuster(at).catch(quietly('Terrain:'))]);
  // Old models only beside a forecast as old.
  const both = all && all.fetched > best.fetched - OLDER;
  let forecast = both ? withMedian(best, all, adjust?.(best.elevation, all.fetched)) : best;
  // Around the median, also where a single model is shown: they say what will be measured.
  if (both) forecast = { ...forecast, intervals: intervals(forecast, at, all.fetched), modelled: all.fetched };
  forecast = { ...forecast, median: forecast.temperature };
  if (id && (!all || id in all.models)) {
    const own = loadModelForecast(at, id), one = await (strict ? own : own.catch(quietly('Model:')));
    if (one && one.fetched > best.fetched - OLDER) forecast = withModel(forecast, one);
  }
  if (many && many.fetched > best.fetched - OLDER) { const when = new Map(many.time.map((s, i) => [s, i])); forecast.members = forecast.time.map(s => many.members.map(list => list[when.get(s)])); }
  return forecast;
}
// The same as it was at a moment of the past: the medians of the runs there were then. With
// runs of all models the terrain and the intervals are as for the present; where each
// hour is of another run, or of one model alone, there are none to be told.
async function forecastThen(at, then) {
  const [{ kind, runs, base, all }, adjust] = await Promise.all([loadPastForecast(at, then), then >= PAST_SINCE.runs ? terrainAdjuster(at).catch(error => { console.warn('Terrain:', error); return null; }) : null]);
  let forecast = withMedian(base, all, adjust?.(base.elevation, then));
  if (kind === 'runs') forecast = { ...forecast, intervals: intervals(forecast, at, then), modelled: then };
  forecast = { ...forecast, median: forecast.temperature, then: { kind, runs } };
  return all.models[model] ? withModel(forecast, { time: all.time, ...all.models[model] }) : forecast;
}

// ---- Back in time ----
// A day and hour of the past: its forecast, and what the stations measured. The
// time shown then moves on from there; the bar over it says from when it is.
const momentText = when => `${clock.fullDay(when)}, ${clock.clock(when)}`;
let then = null;
const EARLIEST = Date.UTC(1950, 0, 1);
// In the field of a day and hour, which knows no time zones: the place's wall clock.
const wallText = when => new Date(clock.dayOf(when) * DAY + Math.round(clock.hourOf(when) * 60) * 60e3).toISOString().slice(0, 16);
const fromWall = text => { const w = Date.parse(`${text}:00Z`), day = Math.floor(w / DAY); return clock.at(day, (w - day * DAY) / HOUR); };
function showPast() {
  const at = measuredAt(), stations = document.body.dataset.view === 'stations', shownTime = past === null ? null : stations ? at : past, late = wallText(Date.now());
  document.body.toggleAttribute('data-past', past !== null);
  $('past-date').textContent = shownTime === null ? t('Latest measurements') : momentText(shownTime);
  for (const field of [$('past-time'), $('back-time')]) { field.max = late; const value = wallText(shownTime ?? Date.now() - DAY).slice(0, 13) + ':00'; if (document.activeElement !== field && field.value !== value) field.value = value; }
  $('past-after').disabled = shownTime === null;
  const alone = then?.kind === 'ecmwf', run = when => `${clock.date(when)} ${clock.clock(when)}`;
  $('past-note').textContent = stations || past === null ? '' : past < PAST_SINCE.stitched ? t('Forecasts go back to 2017; the stations further.') : !then ? ''
    : then.kind === 'stitched' ? t('Each hour as it was forecast shortly before: whole forecasts are archived only since March 2024.')
    : say(alone ? 'The forecast as it was then, of ECMWF alone: run of {1}' : 'The forecast as it was then: runs of {1}', then.runs[0] === then.runs[1] ? run(then.runs[0]) : `${run(then.runs[0])} – ${run(then.runs[1])}`);
}
// To a moment, or back to the present (null).
function goBack(when) {
  if (playing) stop();
  const now = when === null || when > Date.now() - HOUR;
  past = now ? null : Math.floor(Math.max(EARLIEST, when) / HOUR) * HOUR; then = null; live = now;
  if (!now) time = moment = past;
  load({ keepTime: !now }); stationsPage.update(); if (withStations()) stationsLayer.refresh(); settled();
}
const stepPast = by => { const from = past === null ? Date.now() : document.body.dataset.view === 'stations' ? measuredAt() ?? Date.now() : past, day = clock.dayOf(from); goBack(clock.at(day + by, Math.floor(clock.hourOf(from)))); };
$('past-before').onclick = () => stepPast(-1);
$('past-after').onclick = () => stepPast(1);
$('past-now').onclick = () => goBack(null);
// A wheel of hours and days sends each value it passes.
let choosing = 0;
for (const field of [$('past-time'), $('back-time')]) {
  field.onclick = () => { try { field.showPicker(); } catch { /* the field itself is enough */ } };
  field.onchange = () => { clearTimeout(choosing); choosing = setTimeout(() => { if (field.value && field.validity.valid) goBack(fromWall(field.value)); }, 500); };
}
async function load({ keepTime = false } = {}) {
  const mine = ++visit, at = [place.lat, place.lon];
  hours = []; ensembleDays = null; typical = null; typicalOff?.abort(); outlookDay = null; azimuth = null; note = ''; if (!keepTime) openDay = null;
  for (const { url } of noonPictures.values()) URL.revokeObjectURL(url);
  noonPictures = new Map(); panorama.close(); pano.classList.remove('drawn'); falling.update(null);
  elevation = null; then = null; clock = placeTime(...at); keptSkyline = remembered('skylines', {})[keyOf(place)] ?? null; skylineFailed = false; stationsPage.update(); climatePage.update(); showPast(); watched()?.render(); showAlmanac(); render(); showFavourites(); numbers(); viewNote(); borrowed = false; panorama.prepare(at, painted(showLast(mine)));
  $('now-number').textContent = ''; $('now-sky').textContent = t('Loading the forecast…'); $('now-more').textContent = '';
  let forecast;
  try { forecast = await forecastFor(at); } catch (error) {
    if (mine !== visit) return;
    console.warn('Forecast:', error);
    $('model-row').hidden = true;
    $('now-sky').textContent = t('The forecast did not load'); $('now-more').textContent = t(navigator.onLine === false ? 'No connection' : past !== null ? past < PAST_SINCE.stitched ? 'Forecasts go back to 2017; the stations further.' : 'It may not be archived' : 'Tap Now to try again');
    if (mapShown()) brieflyNote('The forecast did not load');
    // The almanac needs the terrain alone.
    loaded = 0; panorama.open(at, null, past !== null); return;
  }
  if (mine !== visit) return;
  hours = hoursOf(forecast); then = forecast.then ?? null; showPast(); elevation = forecast.elevation ?? null; stationsPage.render(); climatePage.update();
  loaded = thisHour();
  if (!hours.length) { $('now-sky').textContent = t('No forecast here'); panorama.open(at, null, past !== null); return; }
  if (!keepTime) live = true;
  render(); sameTime();
  showKept(mine); if (past === null) loadOutlook(mine, at);
  panorama.open(at, forecast, past !== null);
  try { await addChance(hours, mine); } catch (error) { console.warn('Chance of rain:', error); }
  if (mine === visit) { render(); sameTime(); }
}
$('to-now').addEventListener('click', () => { if (!loaded) load(); });
// A new hour, while Aer is on screen or when it comes back to it: the hours
// gone by go at once, then the new forecast takes the place of the old one
// without clearing the page. What shows the present moves on with it; a later
// time that was chosen stays. Without a new forecast, again after a while.
const TRY_AGAIN = 5 * 60e3;
let tried = 0;
function swap(next) {
  hours = next;
  for (const [d, p] of noonPictures) if (d < clock.dayOf(hours[0].t)) { URL.revokeObjectURL(p.url); noonPictures.delete(d); }
  render(); sameTime();
}
async function refresh() {
  const start = thisHour();
  if (past !== null || document.hidden || !loaded || start <= loaded || moving() || grip !== null || Date.now() - tried < TRY_AGAIN) return;
  tried = Date.now();
  const first = firstHour(), left = hours.filter(h => h.t >= first);
  if (!left.some(h => !h.maybe && h.t >= start)) { load({ keepTime: !live }); settled(); return; }
  if (yesterday || left.length < hours.length) { swap(left); settled(); }
  const mine = ++visit, at = [place.lat, place.lon], forecast = await forecastFor(at).catch(() => null);
  if (mine !== visit || !forecast || forecast.stale) return;
  const next = hoursOf(forecast);
  if (!next.length) return;
  try { await addChance(next, mine); } catch (error) { console.warn('Chance of rain:', error); }
  if (mine !== visit) return;
  loaded = start; tried = 0;
  swap(next); panorama.refresh(at, forecast); settled(); loadOutlook(mine, at);
}
// The present goes on: the sky, and the strip under its needle, every minute.
function tick() {
  if (live && hours.length && !document.hidden && !moving() && grip === null) toNow({ still: true });
  showAlmanac();
  stationsPage.update(); if (withStations() && !document.hidden) { stationsLayer.update(); if (stationed() && second) settled(); }
  refresh();
}
setInterval(tick, 60e3);
document.addEventListener('visibilitychange', tick);
addEventListener('online', () => { tried = 0; if (!loaded) load(); else refresh(); settled(); });

// ---- The weather stations ----
// `elevation`: of the forecast, where the panorama has not the ground yet.
let elevation = null;
const climatePage = createClimatePage({ section: $('climate'), say, place: () => ({ ...place, name: nameOf(place), ground: skylineNow()?.ground ?? elevation }), remembered, remember });
const stationsPage = createStationsPage({ when: measuredAt, section: $('stations'), sheet: $('station'), say, compass, clock: () => clock, place: () => ({ ...place, name: nameOf(place), ground: skylineNow()?.ground ?? elevation }),
  onMap: () => { if (layer !== 'stations') remember('before', layer); layer = 'stations'; second = ''; remember('layer', layer); remember('second', ''); remember('camera', { center: [place.lon, place.lat], zoom: Math.max(9, remembered('camera', null)?.zoom ?? 9) }); map?.jumpTo({ center: [place.lon, place.lat], zoom: Math.max(9, map.getZoom()) }); showLayer(); showView('map'); },
  onPlace: s => { choose({ name: s.name, lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5) }); showView('forecast'); } });

// ---- Choosing a place ----
function choose(next, { move = true } = {}) {
  if (!samePlace(next, place) || next.name !== place.name) {
    place = { name: next.name || null, lat: next.lat, lon: next.lon };
    remember('place', place);
    load({ keepTime: true });
  }
  if (weather) weather.place(place, move);
  else if (move) remember('camera', { center: [place.lon, place.lat], zoom: Math.max(remembered('camera', null)?.zoom ?? 6.2, 6) });
}
// The favourites, a row over the hours: a new one comes last, and they can be dragged
// into another order. They are Aer's own, not Terra's.
const favourites = () => remembered('favourites', []);
let favouriteShown = '';
const sorting = sortRow($('favourites'), {
  moved(from, to) { const all = favourites(); all.splice(to, 0, ...all.splice(from, 1)); remember('favourites', all); },
  ended: () => showFavourites(),
});
function showFavourites() {
  const all = favourites(), on = all.some(p => samePlace(p, place)), label = t(on ? 'Remove from favourites' : 'Add to favourites'), row = $('favourites');
  for (const b of document.querySelectorAll('.star')) { b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', label); b.title = label; }
  // One is being dragged: the row is made again when it is let go of.
  if (sorting.busy) return;
  row.hidden = !all.length;
  row.replaceChildren(...all.map(p => {
    const b = node('button', nameOf(p)); b.type = 'button'; b.translate = false;
    b.setAttribute('aria-current', String(samePlace(p, place)));
    b.onclick = () => { choose(p); $('favourites').querySelector('[aria-current=true]')?.focus({ preventScroll: true }); };
    return b;
  }));
  // The current one in view, once: then the row is where the finger left it.
  const current = row.querySelector('[aria-current=true]'), key = `${keyOf(place)} ${on}`;
  if (current && key !== favouriteShown) {
    const a = current.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (a.left < r.left + 16) row.scrollLeft += a.left - r.left - 16; else if (a.right > r.right - 16) row.scrollLeft += a.right - r.right + 16;
  }
  favouriteShown = key;
}
function toggleFavourite() {
  const all = favourites(), rest = all.filter(p => !samePlace(p, place));
  if (rest.length === all.length) {
    // A point of the map, or where one is now, has no name of its own to be found by.
    if (!place.name || place.name === t('My location')) {
      const name = prompt(t('Name of the place'), '');
      if (name === null) return;
      place = { ...place, name: name.trim().slice(0, 80) || null }; remember('place', place);
      $('place-name').textContent = $('almanac-place').textContent = nameOf(place); showAlmanac();
    }
    rest.push({ name: place.name, lat: place.lat, lon: place.lon });
  }
  remember('favourites', rest); showFavourites();
  trimLandscapes(isFavourite);
}
for (const b of document.querySelectorAll('.star')) b.onclick = toggleFavourite;
// The places found by searching, the last first; not those tapped on the map.
const searches = () => remembered('searches', []);
try { localStorage.removeItem('aer:recent'); } catch { /* private mode */ }
const search = $('search'), input = $('search-input'), found = $('search-results');
const fitSearch = () => search.style.setProperty('--seen', `${visualViewport?.height ?? innerHeight}px`);
function openSearch() {
  if (!search.classList.contains('open')) { input.value = ''; fitSearch(); find(); }
  search.classList.add('open'); $('search-shade').hidden = false; $('open-search').setAttribute('aria-expanded', 'true');
  input.focus({ preventScroll: true });
}
function closeSearch() {
  if (!search.classList.contains('open')) return;
  clearTimeout(typing); asking?.abort(); asking = null;
  const inside = search.contains(document.activeElement);
  search.classList.remove('open'); $('search-shade').hidden = true; $('open-search').setAttribute('aria-expanded', 'false');
  if (inside) $('open-search').focus({ preventScroll: true });
}
let typing = 0, asking = null, wasFound = false;
function results(list, hint = '') {
  wasFound = false;
  $('search-hint').textContent = hint ? t(hint) : '';
  found.replaceChildren(...list.map(f => {
    if (f.heading) return node('li', t(f.heading), 'heading');
    const li = node('li'), b = node('button'); b.type = 'button';
    b.append(node('b', nameOf(f)), node('small', [f.kindLabel || (f.name ? t(KINDS[f.code] || '') : t('Coordinates')), f.region].filter(Boolean).join(' · ')));
    b.onclick = () => {
      const { name, lat, lon, code, region } = f;
      if (!f.favourite) remember('searches', [{ name, lat, lon, code, region }, ...searches().filter(p => !samePlace(p, f))].slice(0, 8));
      closeSearch(); choose(f);
    };
    li.append(b); return li;
  }));
}
function find() {
  clearTimeout(typing); asking?.abort(); asking = null;
  const text = input.value.trim(), point = parseCoordinates(text);
  // The weather map takes taps itself.
  $('open-picker').hidden = !!text || mapShown();
  if (point) return results([{ name: null, lat: point[0], lon: point[1] }]);
  if (!text) {
    const mine = favourites().map(p => ({ ...p, favourite: true })), past = searches().filter(p => !mine.some(f => samePlace(f, p)));
    // The forecast has the favourites in a row of its own.
    if (!mine.length || document.body.dataset.view === 'forecast') return results(past, past.length ? 'Recent searches' : '');
    return results([...mine, ...(past.length ? [{ heading: 'Recent searches' }, ...past] : [])], 'Favourites');
  }
  if (text.length < 3) return results([], 'Type at least 3 letters');
  // What was found for fewer letters stays meanwhile, the recent searches do not.
  if (!wasFound) found.replaceChildren();
  $('search-hint').textContent = t('Searching…');
  typing = setTimeout(async () => {
    const job = asking = new AbortController();
    try {
      const c = map?.getCenter(), list = await searchWorld(text, c ? [c.lat, c.lng] : [place.lat, place.lon], { signal: job.signal, limit: 12 });
      if (asking === job) { results(list, list.length ? '' : 'Nothing found'); wasFound = true; }
    } catch (error) { if (!job.signal.aborted) results([], navigator.onLine === false ? 'Search needs a connection' : 'Search is not available right now'); }
  }, 350);
}
input.oninput = find;
input.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); if (input.value.trim() && $('search-hint').textContent === '') found.querySelector('button')?.click(); } };
$('open-search').onclick = $('place-name').onclick = $('almanac-place').onclick = openSearch;
$('close-search').onclick = $('search-shade').onclick = closeSearch;
search.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeSearch(); } });
search.addEventListener('focusout', event => { if (event.relatedTarget && !search.contains(event.relatedTarget)) closeSearch(); });
globalThis.visualViewport?.addEventListener('resize', fitSearch);
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', event => { if (event.target === d) d.close(); });
// OpenStreetMap's map to choose a place on, made when opened and gone when closed.
let picker = null;
$('open-picker').onclick = () => {
  closeSearch(); $('picker').showModal(); const credit = $('picker').querySelector('.map-credit'); credit.hidden = false; delete credit.dataset.shown; creditFor(credit, $('picker-map'));
  $('picker-note').textContent = navigator.onLine === false ? t('The map needs a connection') : '';
  picker = placePicker({ maplibregl: globalThis.maplibregl, container: 'picker-map', place, onPick: p => { $('picker').close(); choose(p); } });
};
$('picker').querySelector('.close').onclick = () => $('picker').close();
$('picker').addEventListener('close', () => { picker?.remove(); picker = null; });
// The same from the bar at the top and from the search.
$('here').onclick = $('locate').onclick = () => {
  if (!navigator.geolocation) return brieflyNote('Your position is not available');
  const busy = on => { $('here').disabled = $('locate').disabled = on; };
  closeSearch(); busy(true);
  navigator.geolocation.getCurrentPosition(({ coords }) => { busy(false); choose({ name: t('My location'), lat: +coords.latitude.toFixed(4), lon: +coords.longitude.toFixed(4) }); },
    () => { busy(false); brieflyNote('Your position is not available'); }, { timeout: 15000, maximumAge: 300000 });
};

// ---- The options ----
// Everything that says a temperature, a wind or a height, again.
function showUnits() {
  setUnits(units); showVariants(); if (hours.length) { render(); sameTime(); }
  legend(); stationsPage.render(); climatePage.render(); if (withStations()) stationsLayer.show(measured);
  // The numbers on the lines.
  if (second || layer === 'more') settled();
}
for (const [what, list] of [['temperature', TEMPERATURES], ['wind', WINDS], ['height', LENGTHS]]) {
  const box = $(`unit-${what}`);
  box.append(...Object.entries(list).map(([value, sign]) => Object.assign(node('option', [sign].flat()[0]), { value })));
  box.value = units[what]; if (!box.value) box.value = units[what] = Object.keys(list)[0];
  box.onchange = () => { units[what] = box.value; remember('units', units); showUnits(); };
}
// The size of the small text: js/textsize.js.
$('text-size').value = document.documentElement.dataset.text;
$('text-size').onchange = ({ target }) => { remember('text', target.value); document.documentElement.dataset.text = target.value; showAll(); };
$('scheme').value = scheme;
$('scheme').onchange = ({ target }) => { scheme = target.value; remember('scheme', scheme); showScheme(); legend(); };
$('typical').checked = wantTypical;
$('typical').onchange = ({ target }) => { wantTypical = target.checked; remember('typical', wantTypical); if (!wantTypical) typicalOff?.abort(); showOutlook(); if (!typical && ensembleDays) addTypical([place.lat, place.lon]); };
$('yesterday').checked = yesterday;
$('yesterday').onchange = ({ target }) => { yesterday = target.checked; remember('yesterday', yesterday); if (past === null) load({ keepTime: true }); };
// The screen kept upright: browsers on Android can, installed or full screen; Safari cannot.
const canLock = !!screen.orientation?.lock && matchMedia('(pointer: coarse)').matches;
const keepUpright = on => { try { if (on) screen.orientation.lock('portrait').catch(error => console.info('Upright:', error.message)); else screen.orientation.unlock(); } catch (error) { console.info('Upright:', error.message); } };
$('upright-row').hidden = !canLock; $('upright').checked = remembered('upright', false);
$('upright').onchange = ({ target }) => { remember('upright', target.checked); keepUpright(target.checked); };
if (canLock && $('upright').checked) keepUpright(true);
// The places to start from: the last, where one is, the favourites, the one shown and the one chosen.
function showStart() {
  const box = $('start'), chosen = startAt?.lat === undefined ? null : startAt, all = [];
  for (const p of [...favourites(), { name: place.name, lat: place.lat, lon: place.lon }, ...(chosen ? [chosen] : [])]) if (p.name !== t('My location') && !all.some(q => samePlace(p, q))) all.push(p);
  box.replaceChildren(...[['last', t('The last one shown')], ['here', t('My location')], ...all.map(p => [keyOf(p), nameOf(p)])].map(([value, text]) => Object.assign(node('option', text), { value })));
  box.value = chosen ? keyOf(all.find(p => samePlace(p, chosen)) ?? chosen) : startAt === 'here' ? 'here' : 'last';
  box.onchange = () => { startAt = all.find(p => keyOf(p) === box.value) ?? box.value; remember('start', startAt); };
}
// The last place shows until the position is known; not if another was chosen meanwhile, or it is the same.
function startHere() {
  const before = place;
  navigator.geolocation?.getCurrentPosition(({ coords: { latitude, longitude } }) => {
    if (place !== before || Math.hypot(latitude - before.lat, (longitude - before.lon) * Math.cos(latitude * Math.PI / 180)) * 111 < .5) return;
    choose({ name: t('My location'), lat: +latitude.toFixed(4), lon: +longitude.toFixed(4) });
  }, () => brieflyNote('Your position is not available'), { timeout: 15000, maximumAge: 300000 });
}


function showAll() { more.render(); showLayer(); if (second || layer === 'pressure') settled(); watched()?.render(); render(); showFavourites(); numbers(); viewNote(); legend(); showAlmanac(); stationsPage.render(); showPast(); climatePage.render(); showStart(); }
onLanguageChange(showAll);
load();
if (startAt === 'here') startHere();

// ---- New versions ----
if ('serviceWorker' in navigator) offerUpdates(navigator.serviceWorker.register('./sw.js'), { version: APP_SHELL_VERSION, box: $('update') });
// For tests.
export { map, picker, panorama, observed, stationsPage, stationsLayer, climatePage, setTime, drawMap, goBack, choose };
export const state = () => ({ place, time, moment, mapTime, stops, live, layer, hours, azimuth, shown, model, pictures: noonPictures.size, loaded, past, then, second, also, more: more.state });
export { more };

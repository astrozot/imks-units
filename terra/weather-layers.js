// Weather layers on Terra's map besides the rain radar (../js/radar.js):
// snow and thunderstorms, one at a time. Each has a bar above the dock
// (layerBar) with its views, a line of text and, for forecasts, a time
// slider.
//
// Snow, two views:
// - Forecast: the terrain above the forecast snow line is tinted, from the
//   snow depths of a 7×7 grid of places 42 km wide around the map centre
//   (snowForecasts and snowLineFrom in ../js/weather.js, as for the
//   panorama's snow), every three hours through the forecast. One line for
//   the view, drawn on the elevation model (a color-relief layer), so it
//   works on saved areas offline; zoomed far out a single line would mislead:
//   there the depth of the snow is drawn instead, from a forecast pack.
//   Where a pack covers the map the line comes from it too, without requests:
//   the depths and the model's own elevations around the map centre.
//   The grid is fetched again only when the map centre has moved well away
//   from it (zooming in on a corner of the view keeps the line).
// - Satellite: NASA's daily VIIRS snow maps (NOAA-21) of the last days,
//   newest on top: each place shows its latest clear view (clouds and night
//   are transparent in each day's map), recoloured in the page to one blue
//   ramp, paler for patchy snow (NASA's own palette jumps from salmon to
//   red at full cover).
//
// Thunderstorms, two views:
// - Forecast: the risk, hour by hour for three days, on an 11×11 grid 100 km
//   wide around the map centre (stormGrid in ../js/weather.js), drawn as a
//   soft image: possible, likely or expected, from the weather code, DWD's
//   lightning potential index (central Europe, two days) and instability
//   (CAPE) with rain; hail in ice blue. A level holds an hour either side: models place
//   storms well in the day but not to the hour.
// - Live: lightning seen from space by Meteosat Third Generation's
//   Lightning Imager (EUMETSAT's EUMETView map service), the last hour in
//   orange and the last 15 minutes in red (recoloured in the page: the
//   service draws single flashes near white), widened by a pixel so they
//   stay visible zoomed out; refreshed every five minutes.
//
// Rain forecast: the other views of the rain radar, from a forecast pack
// (weather-pack.js), at any zoom: the forecast for a week in the radar's
// colours, from the finest model that fills the screen, and the chance of
// rain for two weeks, from an ensemble.
//
// Wind: arrows a constant distance apart on screen, or particles instead of
// them, at a height chosen in the bar (the ground, or 1,500 to 4,000 m),
// hour by hour, coloured by speed for walking on exposed ridges. From a
// forecast pack where one covers the map centre, at any zoom; elsewhere
// from a 9×9 grid 96 km wide around it (windGrid in ../js/weather.js).
//
// Temperature: 2 m above the model's ground, from a forecast pack only, at any
// zoom and for a week: colours, numbers on the map and, in the bar, the value
// at the map centre with the elevation of the model's ground there.
//
// Fog and low cloud: hour by hour for three days on a 9×9 grid 80 km wide
// (fogGrid in ../js/weather.js), drawn as a soft image like the storm risk:
// fog (visibility under 1 km), mist (under 5 km) and low overcast (low
// cloud over 80 %, where hills and summits may be in cloud). The bar adds
// the heights of the cloud layers at the map centre, from the panorama's
// profile (loadCloudProfile and cloudLayersAt). Where a forecast pack covers
// the map, the field comes from it, at any zoom and for a week: low cloud
// from the finest model, visibility from ECMWF.
//
// The forecast grids lie on fixed lattices (latticeGrid in ../js/weather.js)
// and are fetched again only when the map centre has moved well away from
// the grid's centre, so zooming or a short pan keeps the picture; a fetch
// still running when the map moves on is cancelled. While a layer loads
// (forecast or tiles), `loading` is true and onBusy is called (the weather
// button breathes).
import { t as tr, getLocale, onLanguageChange } from '../js/i18n.js';
import { snowForecasts, snowLineFrom, snowLineOf, stormGrid, windGrid, fogGrid, latticeGrid, RIDGE_WIND_LEVELS, loadCloudProfile, cloudLayersAt } from '../js/weather.js';
import { dbzColor, rateDbz, legendGradient, LEGEND_RATES, legendPosition } from '../js/radar-core.js';
import { mercatorRows, rainAt, rainOf, chanceOf, snowOf, groundOf, temperatureOf, visibilityCode, NONE } from './weather-pack.js';

export const SNOW_FORECAST_CREDIT = 'Snow forecast: Open-Meteo';
export const SNOW_PACK_CREDIT = 'Snow forecast: MeteoSwiss, ItaliaMeteo–ARPAE, ECMWF, Open-Meteo';
export const SNOW_SATELLITE_CREDIT = 'Snow: NASA GIBS, NOAA-21 VIIRS';
export const STORM_FORECAST_CREDIT = 'Storm forecast: Open-Meteo, DWD';
export const STORM_LIVE_CREDIT = 'Lightning © EUMETSAT';
export const WIND_CREDIT = 'Wind: Open-Meteo';
export const WIND_PACK_CREDIT = 'Wind: MeteoSwiss, ItaliaMeteo–ARPAE, ECMWF, Open-Meteo';
export const RAIN_FORECAST_CREDIT = 'Rain: MeteoSwiss, ItaliaMeteo–ARPAE, ECMWF, Open-Meteo';
export const TEMPERATURE_CREDIT = 'Temperature: MeteoSwiss, ItaliaMeteo–ARPAE, ECMWF, Open-Meteo';
export const CLOUD_CREDIT = 'Fog: Open-Meteo';
export const CLOUD_PACK_CREDIT = 'Fog: MeteoSwiss, ItaliaMeteo–ARPAE, ECMWF, Open-Meteo';
const HOUR = 3600e3, DAY = 864e5, FRAME_MS = 700;
const ICON = { play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>', pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>' };
// The date too from six days on, when the weekday alone could be today's.
export const when = (t, now = Date.now()) => new Date(t).toLocaleString(getLocale() ?? [], { weekday: 'short', ...(Math.abs(t - now) >= 6 * DAY ? { day: 'numeric', month: 'short' } : {}), hour: '2-digit', minute: '2-digit' });
const soon = t => new Date(t).toLocaleString(getLocale() ?? [], { weekday: 'short', hour: 'numeric' });
const clock = t => new Date(t).toLocaleTimeString(getLocale() ?? [], { hour: '2-digit', minute: '2-digit' });
// Heights in the interface language's digits (English: 2,500).
const number = v => v.toLocaleString(getLocale() ?? 'en');
// A translated message with its {1}, {2}… filled in, for texts put together
// from translated parts (other texts are translated as they are shown).
const tf = (key, ...values) => tr(key).replace(/\{(\d+)\}/g, (_, n) => values[n - 1]);
// How far ahead a step is, from the first (now); steps closer than `step` are now.
export function ahead(t, now, step = 3 * HOUR) {
  const h = Math.round((t - now) / HOUR);
  return t - now < step ? 'now' : h < 48 ? `in ${h} h` : `in ${Math.round(h / 24)} days`;
}
// The layer under which overlays go: the first of `under` present, else the first labels.
export const beforeId = (map, under) => under.find(id => map.getLayer(id)) || map.getStyle().layers.find(l => l.type === 'symbol')?.id;
// Why a forecast could not be had, in words (`what`: "the wind forecast").
export function failText(what, error, online = typeof navigator === 'undefined' || navigator.onLine !== false) {
  const What = what[0].toUpperCase() + what.slice(1);
  if (!online) return `${What} needs a connection, or a saved area here.`;
  if (error?.status === 429) return `Open-Meteo's free request limit is reached for now: ${what} will be back later.`;
  if (error?.status === 'timeout') return `${What} took too long to arrive (slow connection?); moving the map tries again.`;
  return `${What} is not available right now.`;
}
// Whether a grid still serves the map centre: within `km` of its centre
// (saved grids without one: of their bounds' middle).
export function gridServes(grid, place, km) {
  const c = grid?.centre || (grid?.bounds && [(grid.bounds[1] + grid.bounds[3]) / 2, (grid.bounds[0] + grid.bounds[2]) / 2]);
  return !!c && kmBetween(place, c) <= km;
}
// Map tiles recoloured in the page: `${name}://host/path…` fetches
// https://host/path…, passes its pixels to recolor(data, width, height) and
// returns a PNG. Registered once per name, on the page's MapLibre.
const protocols = new Set();
export function recolorProtocol(name, recolor) {
  const gl = globalThis.maplibregl;
  if (!gl || protocols.has(name)) return;
  protocols.add(name);
  gl.addProtocol(name, async (params, controller) => {
    const response = await fetch(`https://${params.url.slice(name.length + 3)}`, { signal: controller?.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0); bitmap.close();
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    recolor(image.data, canvas.width, canvas.height);
    ctx.putImageData(image, 0, 0);
    return { data: await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer() };
  });
}
// The sources of a list present on the map that are still loading tiles.
export const sourcesLoading = (map, ids) => ids.some(id => map.getSource(id) && !map.isSourceLoaded(id));

// The bar of a weather layer: views ({ id, text, timed }), a line of
// text, a time slider with play for timed views, `extra` HTML (elements
// with data-view show only in that view) and a status line. `onView(id)`
// when the view is changed in the bar; `onStep()` when the slider moves.
export function layerBar({ name, cls, views, view, step, extra = '', onView = () => {}, onStep = () => {}, onBusy = () => {} }) {
  const bar = document.createElement('section');
  bar.className = `radar-bar layer-bar ${cls}`; bar.hidden = true; bar.setAttribute('aria-label', name);
  bar.innerHTML = `<div class="layer-head"><div class="modes layer-mode" role="radiogroup" aria-label="${name} view">${views.map(v => `<button type="button" role="radio" data-mode="${v.id}">${v.text}</button>`).join('')}</div><span class="layer-text"></span></div>
    <div class="radar-controls layer-time"><button type="button" class="radar-play" aria-label="Play">${ICON.play}</button>
    <input type="range" class="radar-slider layer-slider" min="0" max="0" step="1" value="0" aria-label="Forecast time">
    <output class="radar-time"><b>–</b><span></span></output></div>
    ${extra}
    <p class="radar-status" role="status"></p>`;
  document.body.append(bar);
  const $ = sel => bar.querySelector(sel), slider = $('.layer-slider'), play = $('.radar-play');
  let playing = false;
  const ui = {
    bar, $, view, steps: [], index: 0, loading: false,
    // A forecast is being fetched (for the weather button's breathing).
    setLoading(on) { if (ui.loading !== on) { ui.loading = on; onBusy(on); } },
    get time() { return ui.steps[ui.index]; },
    get timed() { return !!views.find(v => v.id === ui.view)?.timed; },
    say(text) { $('.radar-status').textContent = text || ''; },
    text(text) { $('.layer-text').textContent = text || ''; },
    // The views, the slider and its time as they are.
    label() {
      for (const b of bar.querySelectorAll('[data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === ui.view));
      for (const el of bar.querySelectorAll('[data-view]')) el.hidden = el.dataset.view !== ui.view;
      $('.layer-mode').hidden = views.length < 2;
      $('.layer-time').hidden = !ui.timed;
      bar.classList.toggle('forecast', ui.timed && ui.index > 0);
      const t = ui.time;
      $('.radar-time b').textContent = t ? when(t) : '–';
      $('.radar-time span').textContent = t ? ahead(t, ui.steps[0], step) : '';
      slider.value = String(ui.index);
    },
    // New steps, keeping the time shown when it is still among them.
    setSteps(steps) {
      const time = ui.time;
      ui.steps = steps; ui.index = Math.max(0, steps.indexOf(time));
      slider.max = String(Math.max(0, steps.length - 1));
    },
    // Returns what onStep does: a promise while the step still loads.
    setIndex(i) { ui.index = i; ui.label(); return onStep(); },
    setPlaying(on) {
      playing = on && ui.steps.length > 1;
      play.innerHTML = playing ? ICON.pause : ICON.play;
      play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
      if (playing) animate();
    },
    show(on) { bar.hidden = !on; if (!on) { ui.setPlaying(false); ui.say(''); ui.setLoading(false); } },
  };
  async function animate() {
    while (playing) {
      // Playing waits for a step that still loads.
      await Promise.all([ui.setIndex(ui.index >= ui.steps.length - 1 ? 0 : ui.index + 1), new Promise(resolve => setTimeout(resolve, FRAME_MS))]);
    }
  }
  play.onclick = () => ui.setPlaying(!playing);
  slider.oninput = () => { ui.setPlaying(false); ui.setIndex(Number(slider.value)); };
  for (const b of bar.querySelectorAll('[data-mode]')) b.onclick = () => {
    if (b.dataset.mode === ui.view) return;
    ui.setPlaying(false); ui.say('');
    ui.view = b.dataset.mode; onView(ui.view); ui.label();
  };
  ui.label();
  // Times and texts put together in the interface language: again in the new one.
  onLanguageChange(() => { if (!bar.hidden) { ui.label(); onStep(); } });
  return ui;
}

// ---- Pictures of forecast packs ----

// Whole fields of a pack on the map, one pixel a place, drawn smoothly.
// draw({ grid, codes }, palette): the codes' colours (RGBA, 4 bytes a code).
function packPicture(map, id, { under = [] } = {}) {
  const canvas = document.createElement('canvas');
  let grid = null, mapping = null, wanted = false;
  function ensure() {
    if (!wanted || !mapping || map.getLayer(id)) return;
    try {
      if (!map.getSource(id)) map.addSource(id, { type: 'canvas', canvas, animate: false, coordinates: mapping.coordinates });
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, beforeId(map, under));
    } catch { map.once('idle', ensure); }
  }
  map.on('styledata', ensure);
  return {
    draw({ grid: next, codes }, palette) {
      if (next !== grid) { mapping = mercatorRows(next); grid = next; }
      const { nx } = grid, { rows } = mapping, h = rows.length;
      if (canvas.width !== nx || canvas.height !== h) { canvas.width = nx; canvas.height = h; }
      const ctx = canvas.getContext('2d'), image = ctx.createImageData(nx, h), out = image.data;
      for (let y = 0, o = 0; y < h; y++) {
        const row = rows[y] * nx, edgeY = Math.min(y, h - 1 - y);
        for (let x = 0; x < nx; x++, o += 4) {
          const c = codes[row + x] * 4;
          if (!palette[c + 3]) continue;
          // The model's edge fades instead of cutting the field off.
          const rim = Math.min(1, Math.min(x, nx - 1 - x, edgeY) / RAIN_RIM);
          out[o] = palette[c]; out[o + 1] = palette[c + 1]; out[o + 2] = palette[c + 2]; out[o + 3] = palette[c + 3] * rim;
        }
      }
      ctx.putImageData(image, 0, 0);
      wanted = true;
      // A canvas source takes its canvas again when played.
      const source = map.getSource(id);
      if (source) { source.setCoordinates(mapping.coordinates); source.play(); source.pause(); }
      ensure();
    },
    remove() {
      wanted = false;
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    },
  };
}

// ---- Snow ----

const DEPTH_ID = 'snow-depth', LINE_ID = 'snow-line', SAT_DAYS = 6, SAT_IDS = Array.from({ length: SAT_DAYS }, (_, i) => `snow-sat-${i}`);
const SNOW_MIN_ZOOM = 8, SNOW_STEP = 3 * HOUR, TINT = '185, 214, 242';
const SNOW_KEEP_KM = 8, SAT_PROTOCOL = 'snowsat';
const satelliteTiles = date => `${SAT_PROTOCOL}://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA21_NDSI_Snow_Cover/default/${date}/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`;
// NASA's snow palette (MODIS_NDSI_Snow_Cover): NDSI snow cover 1–99 runs
// from (240, 240, 128) to (240, 133, 133), 100 is (255, 0, 0); other classes
// (cloud, night, water) are transparent. The snow cover of a pixel, 1–100,
// or 0 for none.
export function snowCoverOf(r, g, b, a) {
  if (a < 128) return 0;
  if (r === 255 && g === 0 && b === 0) return 100;
  if (r < 235 || r > 245 || g < 128) return 0;
  return Math.max(1, Math.min(99, Math.round(1 + (240 - g) * 98 / 107)));
}
// Our ramp: pale blue for patchy snow to deep blue for full cover.
export const SNOW_RAMP = [[1, [175, 215, 250, 120]], [50, [90, 150, 230, 175]], [100, [30, 80, 200, 215]]];
export function snowColor(cover) {
  if (!cover) return [0, 0, 0, 0];
  let i = 1;
  while (i < SNOW_RAMP.length - 1 && cover > SNOW_RAMP[i][0]) i++;
  const [c0, a] = SNOW_RAMP[i - 1], [c1, b] = SNOW_RAMP[i], t = Math.max(0, Math.min(1, (cover - c0) / (c1 - c0)));
  return a.map((v, k) => Math.round(v + (b[k] - v) * t));
}
function recolorSnow(data) {
  for (let i = 0; i < data.length; i += 4) data.set(snowColor(snowCoverOf(data[i], data[i + 1], data[i + 2], data[i + 3])), i);
}
// Oldest first: drawn in that order, the newest ends on top.
export const satelliteDates = (now = Date.now()) => Array.from({ length: SAT_DAYS }, (_, i) => new Date(now - (SAT_DAYS - 1 - i) * DAY).toISOString().slice(0, 10));
// The tint: transparent below the transition, full above it.
export function snowRamp({ line, width }) {
  const lo = Math.round(line - width / 2), hi = Math.max(lo + 1, Math.round(line + width / 2));
  return ['interpolate', ['linear'], ['elevation'], lo, `rgba(${TINT}, 0)`, hi, `rgba(${TINT}, 1)`];
}
// Steps of the forecast from the current `step` (three hours) to its end,
// or to `span` from now.
export function forecastSteps(forecasts, now = Date.now(), { step = SNOW_STEP, span = Infinity } = {}) {
  const last = Math.min(now + span, Math.max(...(forecasts || []).map(f => (f.time?.at(-1) ?? 0) * 1000)));
  const out = [];
  for (let t = Math.floor(now / step) * step; t <= last; t += step) out.push(t);
  return out;
}
// What the line means, in words.
export function lineText(snow, samples) {
  if (!snow) return 'No snow forecast here';
  if (!snow.snowy) return 'No snow on the ground';
  if (snow.snowy === samples) return 'Snow down to the valleys';
  return `Snow above about ${number(Math.round(snow.line / 50) * 50)} m`;
}

// The places of a pack's snow field around a map centre, for snowLineOf:
// within 21 km, as the grid of forecasts, or two places each way in a coarse
// model.
export function packSamples({ grid, planes: [depth] }, ground, [lat, lon]) {
  const dy = Math.max(21 / 111.32, 2 * grid.dLat), dx = Math.max(21 / 111.32 / Math.cos(lat * Math.PI / 180), 2 * grid.dLon), out = [];
  const range = (centre, d, first, step, n) => [Math.max(0, Math.ceil((centre - d - first) / step)), Math.min(n - 1, Math.floor((centre + d - first) / step))];
  const [j0, j1] = range(lat, dy, grid.south, grid.dLat, grid.ny), [i0, i1] = range(lon, dx, grid.west, grid.dLon, grid.nx);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = j * grid.nx + i;
    if (depth[k] !== NONE && ground[k] !== NONE) out.push({ h: groundOf(ground[k]), snowy: snowOf(depth[k]) >= 3 });
  }
  return out;
}
// Snow depth in colours (cm): pale blue to violet, from 1 cm.
export const DEPTH_STOPS = [[1, 185, 214, 242, 90], [10, 150, 195, 240, 170], [50, 85, 140, 225, 195], [150, 90, 80, 195, 205], [500, 90, 30, 130, 215]];
export function depthColor(cm) {
  if (!(cm >= 1)) return [0, 0, 0, 0];
  const k = Math.max(1, DEPTH_STOPS.findIndex(s => s[0] >= Math.min(cm, 500))), a = DEPTH_STOPS[k - 1], b = DEPTH_STOPS[k], q = Math.log(Math.min(cm, 500) / a[0]) / Math.log(b[0] / a[0]);
  return [1, 2, 3, 4].map(c => Math.round(a[c] + (b[c] - a[c]) * q));
}
export const depthText = cm => cm == null ? 'No snow forecast here' : cm < 1 ? 'No snow on the ground here' : `Snow on the ground here: ${cm < 10 ? Math.round(cm) : Math.round(cm / 5) * 5} cm`;

// `under`: layers the snow goes below, the first present. `onMode(mode)`:
// the view was changed in the bar (to remember it).
export function snowOverlay(map, { under = [], mode = 'forecast', pack = null, onMode = () => {}, onSource = () => {}, onBusy = () => {} } = {}) {
  let enabled = false, forecasts = null, gridAt = null, token = 0, ctl = null, packed = false, stepToken = 0, depths = null;
  const picture = packPicture(map, DEPTH_ID, { under });
  const ui = layerBar({
    name: 'Snow', cls: 'snow-bar', view: mode, step: SNOW_STEP, onBusy,
    views: [{ id: 'forecast', text: 'Forecast', timed: true }, { id: 'satellite', text: 'Satellite' }],
    extra: `<div class="snow-legend" data-view="satellite" aria-hidden="true"><span>Patchy</span><i style="background:linear-gradient(to right, ${SNOW_RAMP.map(([, c]) => `rgba(${c.slice(0, 3).join(',')},${(c[3] / 255).toFixed(2)})`).join(', ')})"></i><span>Full snow cover</span></div>
      <p class="layer-note" data-view="satellite">Each place as last seen clear from space in the past ${SAT_DAYS} days (NOAA-21 VIIRS): deeper blue, more of the ground white; blank where clouds hid it all along.</p>
      <p class="layer-note model-note" data-view="forecast" translate="no"></p>`,
    onView: view => { removeLayers(); onMode(view); ensureLayers(); showStep(); load(); },
    onStep: () => showStep(),
  });
  recolorProtocol(SAT_PROTOCOL, recolorSnow);

  function ensureLayers() {
    if (!enabled) return;
    try {
      if (ui.view === 'forecast' && !map.getLayer(LINE_ID) && map.getSource('dem')) {
        map.addLayer({ id: LINE_ID, type: 'color-relief', source: 'dem', layout: { visibility: 'none' }, minzoom: SNOW_MIN_ZOOM - .5, paint: { 'color-relief-opacity': .75, 'color-relief-color': snowRamp({ line: 9000, width: 200 }) } }, beforeId(map, under));
        showStep();
      }
      if (ui.view === 'satellite' && !map.getLayer(SAT_IDS[0])) {
        satelliteDates().forEach((date, i) => {
          if (!map.getSource(SAT_IDS[i])) map.addSource(SAT_IDS[i], { type: 'raster', tiles: [satelliteTiles(date)], tileSize: 256, maxzoom: 8, attribution: SNOW_SATELLITE_CREDIT });
          // Recoloured by the snowsat:// protocol (recolorSnow).
          map.addLayer({ id: SAT_IDS[i], type: 'raster', source: SAT_IDS[i], paint: { 'raster-opacity': 1, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, beforeId(map, under));
        });
      }
    } catch {
      map.once('idle', ensureLayers);
    }
  }
  function removeLayers() {
    picture.remove();
    if (map.getLayer(LINE_ID)) map.removeLayer(LINE_ID);
    for (const id of SAT_IDS) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }
  }
  // The line at the slider's time, on the map and in words.
  async function showStep() {
    ui.label();
    const mine = ++stepToken;
    if (ui.view !== 'forecast') { ui.text(''); if (enabled) ui.say(navigator.onLine === false ? 'The satellite view needs a connection.' : ''); return; }
    const t = ui.time, zoomedOut = map.getZoom() < SNOW_MIN_ZOOM;
    if (packed) { if (enabled && t) await showPacked(t, zoomedOut, mine); return; }
    ui.$('.model-note').textContent = '';
    const snow = forecasts && t ? snowLineFrom(forecasts, t) : null;
    showLine(snow, zoomedOut);
    ui.text(!forecasts ? '' : zoomedOut ? 'Zoom in to see the snow line' : lineText(snow, snow?.samples));
  }
  // From the pack: the line close by, the depths from further away.
  async function showPacked(t, zoomedOut, mine) {
    ui.setLoading(true);
    try {
      const seen = packView(map), field = await pack.field('snow', t, seen), ground = field && await pack.ground(field), c = map.getCenter();
      if (mine !== stepToken || !enabled) return;
      const snow = field && ground && !zoomedOut ? snowLineOf(packSamples(field, ground, [c.lat, c.lng])) : null;
      if (field && zoomedOut) picture.draw({ grid: field.grid, codes: field.planes[0] }, depths ||= paletteOf(code => depthColor(snowOf(code)))); else picture.remove();
      showLine(snow, zoomedOut);
      ui.text(zoomedOut ? depthText(field && rainAt({ grid: field.grid, codes: field.planes[0], of: snowOf }, c.lng, c.lat)) : lineText(snow, snow?.samples));
      ui.$('.model-note').textContent = field ? modelText(field) : '';
      ui.say(pack.late() ? 'Saved forecast: it may be out of date.' : '');
      if (ui.steps[ui.index + 1]) pack.prefetch('snow', ui.steps[ui.index + 1], seen);
    } catch (error) { if (mine === stepToken) ui.say(failText('the snow forecast', error)); }
    finally { if (mine === stepToken) ui.setLoading(false); }
  }
  function showLine(snow, zoomedOut) {
    if (!map.getLayer(LINE_ID)) return;
    const on = !!snow && snow.snowy > 0 && !zoomedOut;
    if (on) map.setPaintProperty(LINE_ID, 'color-relief-color', snowRamp(snow));
    map.setLayoutProperty(LINE_ID, 'visibility', on ? 'visible' : 'none');
  }
  // The forecast grid around the map centre, again when the map centre has
  // moved more than SNOW_KEEP_KM from it.
  async function load() {
    if (!enabled || ui.view !== 'forecast') return;
    if (pack) {
      await pack.open();
      if (!enabled || ui.view !== 'forecast') return;
      const steps = pack.times('snow', packView(map), Math.floor(Date.now() / SNOW_STEP) * SNOW_STEP), was = packed;
      packed = steps.length > 0;
      if (packed !== was) onSource();
      if (packed) { token++; ctl?.abort(); ctl = null; ui.setSteps(steps); await showStep(); return; }
      if (was) { picture.remove(); ui.setSteps(forecasts ? forecastSteps(forecasts) : []); showStep(); }
    }
    const c = map.getCenter(), place = [c.lat, c.lng];
    if (forecasts && gridServes({ centre: gridAt }, place, SNOW_KEEP_KM)) return;
    const at = latticeGrid(place, { spacing: 7, half: 3 }).centre;
    if (ctl && gridAt && kmBetween(at, gridAt) < 1) return;
    ctl?.abort(); ctl = new AbortController();
    gridAt = at;
    const mine = ++token, signal = ctl.signal;
    ui.say(forecasts ? '' : 'Loading the snow forecast…'); ui.setLoading(true);
    try {
      const next = await snowForecasts(place, { signal });
      if (mine !== token) return;
      if (!next) { forecasts = null; ui.setSteps([]); ui.say(failText('the snow forecast')); showStep(); return; }
      forecasts = next; ui.setSteps(forecastSteps(next));
      ui.say(''); showStep();
    } catch (error) {
      if (mine === token) { gridAt = null; ui.say(failText('the snow forecast', error)); }
    } finally { if (mine === token) { ctl = null; ui.setLoading(false); } }
  }
  map.on('styledata', ensureLayers);
  map.on('moveend', () => { if (enabled && ui.view === 'forecast') { load(); if (!packed) showStep(); } });

  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      ui.show(on);
      document.body.classList.toggle('snow-on', on);
      if (on) { ensureLayers(); showStep(); load(); }
      else { token++; stepToken++; ctl?.abort(); ctl = null; removeLayers(); }
    },
    get enabled() { return enabled; },
    get mode() { return ui.view; },
    get credit() { return ui.view === 'satellite' ? SNOW_SATELLITE_CREDIT : packed ? SNOW_PACK_CREDIT : SNOW_FORECAST_CREDIT; },
    get loading() { return ui.loading || sourcesLoading(map, ui.view === 'satellite' ? SAT_IDS : ['dem']); },
  };
}

// ---- Thunderstorms ----

const RISK_ID = 'storm-risk';
const STORM_MIN_ZOOM = 7, STORM_SPAN = 72 * HOUR, NEARBY_KM = 25, LIVE_EVERY = 5 * 60e3;
export const STORM_WORDS = ['none', 'possible', 'likely', 'expected'];
// Colours (RGBA) in the risk image: the levels yellow, orange, magenta; hail ice blue.
const RISK_COLORS = [[0, 0, 0, 0], [250, 204, 21, 110], [245, 124, 0, 150], [200, 30, 120, 170]], HAIL_COLOR = [40, 170, 230, 200];
// The risk of one place at one hour: 0 none, 1 possible, 2 likely, 3
// expected. The weather code (95 thunderstorm, 96/99 with hail) is the
// model's own storm, expected when its lightning potential index (DWD
// ICON-D2, J/kg) or instability (CAPE, J/kg) backs it, else likely: in
// heavy winter rain and snow models flag storms place by place and hour by
// hour without either. A high index alone is expected too. Instability with
// rain likely is the route warnings' rule (route-weather.js); stronger
// instability counts more.
export function stormLevel({ cape = null, lightning = null, code = null, precipitation = null, precipitationProbability = null } = {}) {
  const storm = code === 95 || code === 96 || code === 99;
  if (lightning >= 10 || (storm && (lightning >= 2 || cape >= 500))) return 3;
  const wet = precipitationProbability >= 30 || precipitation >= .1;
  if (storm || lightning >= 3 || (cape >= 1500 && wet)) return 2;
  if (lightning >= 1.5 || (cape >= 800 && wet)) return 1;
  return 0;
}
// The level of each place of a grid at a time (ms, on the hour): the
// highest of that hour and the one either side.
export function stormLevels(forecasts, t) {
  return forecasts.map(f => {
    const i = f.time?.indexOf(Math.round(t / 1000)) ?? -1;
    if (i < 0) return 0;
    let level = 0;
    for (let k = Math.max(0, i - 1); k <= Math.min(f.time.length - 1, i + 1); k++) {
      level = Math.max(level, stormLevel({ cape: f.cape?.[k], lightning: f.lightning?.[k], code: f.code?.[k], precipitation: f.precipitation?.[k], precipitationProbability: f.precipitationProbability?.[k] }));
    }
    return level;
  });
}
// Hail with the storms of a grid at a time (ms, on the hour), the hour
// either side included: where the model forecasts a thunderstorm with hail
// (weather codes 96 and 99, central Europe only), or, anywhere, a likely
// storm in very unstable air (CAPE from 2,000 J/kg), which grows hail.
export function hailFlags(forecasts, t) {
  return forecasts.map(f => {
    const i = f.time?.indexOf(Math.round(t / 1000)) ?? -1;
    if (i < 0) return false;
    for (let k = Math.max(0, i - 1); k <= Math.min(f.time.length - 1, i + 1); k++) {
      const code = f.code?.[k], at = { cape: f.cape?.[k], lightning: f.lightning?.[k], code, precipitation: f.precipitation?.[k], precipitationProbability: f.precipitationProbability?.[k] };
      if (code === 96 || code === 99 || (at.cape >= 2000 && stormLevel(at) >= 2)) return true;
    }
    return false;
  });
}
// The grid's shape: its places run west to east, then south to north.
export function gridShape(forecasts) {
  const lats = [...new Set(forecasts.map(f => f.place[0]))].sort((a, b) => a - b);
  const lons = [...new Set(forecasts.map(f => f.place[1]))].sort((a, b) => a - b);
  const nx = lons.length, ny = lats.length;
  const dLon = nx > 1 ? (lons.at(-1) - lons[0]) / (nx - 1) : .1, dLat = ny > 1 ? (lats.at(-1) - lats[0]) / (ny - 1) : .1;
  return { nx, ny, west: lons[0], east: lons.at(-1), south: lats[0], north: lats.at(-1), dLon, dLat };
}
const kmBetween = (a, b) => Math.hypot((a[0] - b[0]) * 111.32, (a[1] - b[1]) * 111.32 * Math.cos((a[0] + b[0]) * Math.PI / 360));
// The risk at a place in words: at its nearest grid place ("here"), else the
// highest within 25 km ("nearby"); `level` and `near` for callers.
export function riskAt(forecasts, levels, place, hail = []) {
  let here = 0, best = Infinity, near = 0, hailHere = false, hailNear = false;
  forecasts.forEach((f, i) => {
    const d = kmBetween(place, f.place);
    if (d < best) { best = d; here = levels[i]; hailHere = !!hail[i]; }
    if (d <= NEARBY_KM) { near = Math.max(near, levels[i]); hailNear ||= !!hail[i]; }
  });
  const text = here ? `Thunderstorms ${STORM_WORDS[here]} here` : near ? `Thunderstorms ${STORM_WORDS[near]} nearby` : 'No thunderstorms expected';
  const withHail = here ? hailHere : near ? hailNear : false;
  return { here, near: Math.max(here, near), hail: withHail, text: withHail ? `${text}, with hail` : text };
}
// The window of the live view at a moment: lightning arrives 10–15 minutes
// late, in five-minute steps. Never sooner: for a time EUMETView has not yet,
// it gives the latest it has, to be kept for a week.
export function liveWindow(now = Date.now()) {
  const to = Math.floor((now - 15 * 60e3) / LIVE_EVERY) * LIVE_EVERY;
  return { from: to - HOUR, recent: to - 15 * 60e3, to };
}
const iso = t => new Date(t).toISOString().replace('.000Z', 'Z');
// EUMETView's Lightning Imager accumulated flash area, the flashes after
// `from` up to `to`, merged: a list of every five minutes, as of an interval
// from/to it gives only the first five. At most nine worked (twelve fail), so
// the hour is asked in two parts, up to `recent` and after it. `scheme`: a recolouring protocol (lightningColors) or https.
export const lightningTiles = (from, to, scheme = 'https') => `${scheme}://view.eumetsat.int/geoserver/wms?service=WMS&version=1.3.0&request=GetMap&layers=mtg_fd%3Ali_afa&styles=&format=image%2Fpng&transparent=true&crs=EPSG%3A3857&width=256&height=256&bbox={bbox-epsg-3857}&time=${Array.from({ length: Math.round((to - from) / LIVE_EVERY) }, (_, i) => iso(from + (i + 1) * LIVE_EVERY)).join()}`;

// EUMETView's palette runs from near white (one flash in five minutes)
// through orange to dark red (20 and more), unreadable on a light map. Each
// flash pixel is redrawn in one of our colours (the last hour orange, the
// last 15 minutes red), deeper with more flashes (EUMETView's green falls
// from 255 to 0), and widened by a pixel so it does not vanish zoomed out.
export const LIGHTNING_COLORS = { hour: [[255, 150, 0], [205, 70, 0]], recent: [[230, 20, 40], [140, 0, 60]] };
export function lightningPixels(data, w, h, [light, deep]) {
  const strength = new Float32Array(w * h).fill(-1);
  for (let k = 0; k < w * h; k++) if (data[k * 4 + 3] >= 64) strength[k] = 1 - data[k * 4 + 1] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = -1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h) s = Math.max(s, strength[Y * w + X]);
    }
    const o = (y * w + x) * 4;
    if (s < 0) { data[o + 3] = 0; continue; }
    for (let c = 0; c < 3; c++) data[o + c] = Math.round(light[c] + (deep[c] - light[c]) * s);
    data[o + 3] = strength[y * w + x] >= 0 ? 255 : 200;
  }
}
const LIGHTNING_SCHEMES = { hour: 'lightning-hour', recent: 'lightning-recent' };

// Live lightning on the map: the last hour in orange and the last 15
// minutes in red on top, the window moving on every five minutes. Layers
// `${prefix}-hour` and `${prefix}-recent`, under the first of `under`
// present; for the storm layer's Live view and with the rain radar.
// `onWindow(window)` each time the window moves.
export function lightningOverlay(map, { prefix, under = [], onWindow = () => {} } = {}) {
  const ids = [`${prefix}-hour`, `${prefix}-recent`];
  let enabled = false, to = 0, timer = null;
  for (const [kind, scheme] of Object.entries(LIGHTNING_SCHEMES)) recolorProtocol(scheme, (data, w, h) => lightningPixels(data, w, h, LIGHTNING_COLORS[kind]));
  const scheme = i => globalThis.maplibregl ? Object.values(LIGHTNING_SCHEMES)[i] : 'https';
  const spans = w => [[w.from, w.recent, .85], [w.recent, w.to, 1]];
  function ensureLayers() {
    if (!enabled || map.getLayer(ids[0])) return;
    try {
      const w = liveWindow();
      spans(w).forEach(([from, until, opacity], i) => {
        if (!map.getSource(ids[i])) map.addSource(ids[i], { type: 'raster', tiles: [lightningTiles(from, until, scheme(i))], tileSize: 256, maxzoom: 9, attribution: STORM_LIVE_CREDIT });
        if (!map.getLayer(ids[i])) map.addLayer({ id: ids[i], type: 'raster', source: ids[i], paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0 } }, beforeId(map, under));
      });
      to = w.to; onWindow(w);
    } catch {
      map.once('idle', ensureLayers);
    }
  }
  function refresh() {
    const w = liveWindow();
    if (!enabled || w.to === to || !map.getSource(ids[0])) return;
    to = w.to;
    spans(w).forEach(([from, until], i) => map.getSource(ids[i])?.setTiles([lightningTiles(from, until, scheme(i))]));
    onWindow(w);
  }
  map.on('styledata', ensureLayers);
  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      clearInterval(timer); timer = null;
      if (on) { timer = setInterval(refresh, 60e3); ensureLayers(); }
      else for (const id of ids) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }
    },
    get enabled() { return enabled; },
    get window() { return liveWindow(); },
    get loading() { return enabled && sourcesLoading(map, ids); },
  };
}

// ---- Lightning as crosses, over the rain ----
//
// Over the rain radar, filled flash areas would hide the rain beneath. There
// the lightning is drawn instead as small crosses (× marks) on a lattice
// fixed to the map (one cell `CROSS_CELL` screen pixels wide at the whole
// zoom below), one wherever a flash fell in the cell: the rain shows between
// them, and they keep their size at any zoom. The lattice is read from one
// EUMETView image of the view a few pixels a cell (so a single small flash
// area is not skipped), at most every five minutes or when the view moves.
const MERC = 6378137, CROSS_CELL = 11, CROSS_SUB = 3, CROSS_MAX = 150;
const mercX = lon => MERC * lon * RAD, mercY = lat => MERC * Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * RAD / 2));
const lonOf = x => x / MERC / RAD, latOf = y => (2 * Math.atan(Math.exp(y / MERC)) - Math.PI / 2) / RAD;
// The lattice for a view ([west, south, east, north] in degrees) at a map
// zoom: its cell (Web Mercator metres), snapped to the cells so a pan keeps
// the crosses in place, and its columns and rows (cells grow when a tilted
// view would need more than `max` either way).
export function crossLattice([west, south, east, north], zoom, { cell = CROSS_CELL, max = CROSS_MAX } = {}) {
  let size = 2 * Math.PI * MERC / (512 * 2 ** Math.floor(zoom)) * cell;
  const x0 = mercX(west), x1 = mercX(east), y0 = mercY(south), y1 = mercY(north);
  while ((x1 - x0) / size > max || (y1 - y0) / size > max) size *= 2;
  const minx = Math.floor(x0 / size) * size, miny = Math.floor(y0 / size) * size;
  const cols = Math.max(1, Math.ceil((x1 - minx) / size)), rows = Math.max(1, Math.ceil((y1 - miny) / size));
  return { size, minx, miny, maxx: minx + cols * size, maxy: miny + rows * size, cols, rows, key: `${size.toFixed(2)}:${Math.round(minx / size)},${Math.round(miny / size)},${cols}x${rows}` };
}
export const lightningImage = (from, to, l, sub = CROSS_SUB) => lightningTiles(from, to).replace('width=256&height=256', `width=${l.cols * sub}&height=${l.rows * sub}`).replace('{bbox-epsg-3857}', [l.minx, l.miny, l.maxx, l.maxy].map(v => v.toFixed(1)).join(','));
// The crosses of a lattice from the last hour's and the last 15 minutes'
// images (RGBA, `sub` pixels a cell, rows from the north): one a cell with
// a flash pixel, 'recent' when the last 15 minutes has one there. GeoJSON.
export function crossFeatures(l, hour, recent, sub = CROSS_SUB) {
  const w = l.cols * sub, features = [];
  const hit = (data, i, j) => {
    if (!data) return false;
    for (let y = j * sub; y < (j + 1) * sub; y++) for (let x = i * sub; x < (i + 1) * sub; x++) if (data[(y * w + x) * 4 + 3] >= 64) return true;
    return false;
  };
  for (let j = 0; j < l.rows; j++) for (let i = 0; i < l.cols; i++) {
    const kind = hit(recent, i, j) ? 'recent' : hit(hour, i, j) ? 'hour' : null;
    if (!kind) continue;
    const x = l.minx + (i + .5) * l.size, y = l.maxy - (j + .5) * l.size;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [+lonOf(x).toFixed(5), +latOf(y).toFixed(5)] }, properties: { kind, rank: kind === 'recent' ? 1 : 0 } });
  }
  return { type: 'FeatureCollection', features };
}
// A × in a colour with a dark rim, to read over any rain colour.
export function crossImage([r, g, b], ratio = 2) {
  const s = 11 * ratio, canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d'), a = 2.5 * ratio, z = s - a;
  ctx.lineCap = 'round';
  for (const [width, colour] of [[4.2 * ratio, 'rgba(40, 14, 0, .85)'], [2 * ratio, `rgb(${r}, ${g}, ${b})`]]) {
    ctx.lineWidth = width; ctx.strokeStyle = colour;
    ctx.beginPath(); ctx.moveTo(a, a); ctx.lineTo(z, z); ctx.moveTo(z, a); ctx.lineTo(a, z); ctx.stroke();
  }
  return { image: ctx.getImageData(0, 0, s, s), ratio };
}
export async function imagePixels(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0); bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}
// Live lightning as crosses (with the rain radar): layer `${prefix}`, under
// the first of `under` present. The same interface as lightningOverlay.
export function lightningCrosses(map, { prefix, under = [] } = {}) {
  const id = prefix, images = { hour: `${prefix}-hour`, recent: `${prefix}-recent` };
  let enabled = false, timer = null, shownKey = '', ctl = null, busy = false, wait = null;
  const empty = { type: 'FeatureCollection', features: [] };
  function ensureLayers() {
    if (!enabled || map.getLayer(id)) return;
    try {
      for (const [kind, name] of Object.entries(images)) if (!map.hasImage(name)) { const { image, ratio } = crossImage(LIGHTNING_COLORS[kind][0]); map.addImage(name, image, { pixelRatio: ratio }); }
      if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: empty, attribution: STORM_LIVE_CREDIT });
      map.addLayer({ id, type: 'symbol', source: id, layout: { 'icon-image': ['match', ['get', 'kind'], 'recent', images.recent, images.hour], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'rank'] } }, beforeId(map, under));
      shownKey = ''; update();
    } catch {
      map.once('idle', ensureLayers);
    }
  }
  async function update() {
    if (!enabled || !map.getSource(id)) return;
    const b = map.getBounds(), l = crossLattice([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getZoom()), w = liveWindow(), key = `${l.key}@${w.to}`;
    if (key === shownKey) return;
    shownKey = key; ctl?.abort(); ctl = new AbortController();
    const signal = ctl.signal;
    busy = true;
    try {
      const [hour, recent] = await Promise.all([lightningImage(w.from, w.recent, l), lightningImage(w.recent, w.to, l)].map(url => imagePixels(url, signal)));
      if (!signal.aborted && enabled) map.getSource(id)?.setData(crossFeatures(l, hour, recent));
    } catch {
      if (!signal.aborted) shownKey = '';
    } finally { if (!signal.aborted) busy = false; }
  }
  const moved = () => { clearTimeout(wait); wait = setTimeout(update, 250); };
  // Said while the map draws, when a layer of symbols added at once would be
  // placed before it is ready: just after, then.
  map.on('styledata', () => queueMicrotask(ensureLayers));
  map.on('moveend', () => { if (enabled) moved(); });
  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      clearInterval(timer); timer = null; clearTimeout(wait);
      if (on) { timer = setInterval(update, 60e3); ensureLayers(); }
      else { ctl?.abort(); busy = false; shownKey = ''; if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }
    },
    get enabled() { return enabled; },
    get window() { return liveWindow(); },
    get loading() { return enabled && busy; },
  };
}

// The image of a field on a grid: one pixel a place (`colors`: RGBA per
// place, in the grid's order), with a transparent rim so the edge fades;
// drawn smoothly, the pixels blend into a soft field.
function fieldImage(shape, colors) {
  const w = shape.nx + 2, h = shape.ny + 2, canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(w, h);
  colors.forEach((color, i) => {
    const x = (i % shape.nx) + 1, y = shape.ny - Math.floor(i / shape.nx), o = (y * w + x) * 4;
    img.data.set(color, o);
  });
  ctx.putImageData(img, 0, 0);
  const west = shape.west - 1.5 * shape.dLon, east = shape.east + 1.5 * shape.dLon, south = shape.south - 1.5 * shape.dLat, north = shape.north + 1.5 * shape.dLat;
  return { url: canvas.toDataURL('image/png'), coordinates: [[west, north], [east, north], [east, south], [west, south]] };
}
const riskImage = (shape, levels, hail = []) => fieldImage(shape, levels.map((level, i) => hail[i] ? HAIL_COLOR : RISK_COLORS[level]));

const GRID_KEEP_KM = 20;
export function stormOverlay(map, { under = [], mode = 'forecast', onMode = () => {}, onBusy = () => {} } = {}) {
  let enabled = false, grid = null, shape = null, token = 0, ctl = null, levelCache = new Map();
  const lightning = lightningOverlay(map, { prefix: 'storm-live', under, onWindow: w => { if (ui.view === 'live') ui.text(`Lightning to ${clock(w.to)}`); } });
  const ui = layerBar({
    name: 'Thunderstorms', cls: 'storm-bar', view: mode, step: HOUR, onBusy,
    views: [{ id: 'forecast', text: 'Forecast', timed: true }, { id: 'live', text: 'Live' }],
    extra: `<div class="storm-legend" data-view="forecast">${STORM_WORDS.slice(1).map((w, i) => `<span><i class="risk-${i + 1}"></i>${w[0].toUpperCase()}${w.slice(1)}</span>`).join('')}<span><i class="risk-hail"></i>Hail</span><button type="button" class="storm-next" hidden></button></div>
      <div class="storm-legend" data-view="live"><span><i class="flash-hour"></i>Last hour</span><span><i class="flash-recent"></i>Last 15 minutes</span></div>
      <p class="layer-note" data-view="live">Lightning seen from space by Meteosat (MTG), deeper where it struck more; about 15 minutes late.</p>`,
    onView: view => { removeLayers(); onMode(view); ensureLayers(); showStep(); load(); },
    onStep: () => showStep(),
  });
  const next = ui.$('.storm-next');
  const levelsAt = t => { if (!levelCache.has(t)) levelCache.set(t, { levels: stormLevels(grid.forecasts, t), hail: hailFlags(grid.forecasts, t) }); return levelCache.get(t); };
  const centre = () => { const c = map.getCenter(); return [c.lat, c.lng]; };

  function ensureLayers() {
    if (!enabled) return;
    try {
      if (ui.view === 'forecast' && grid && !map.getLayer(RISK_ID)) {
        const { levels, hail } = levelsAt(ui.time), image = riskImage(shape, levels, hail);
        if (!map.getSource(RISK_ID)) map.addSource(RISK_ID, { type: 'image', ...image });
        map.addLayer({ id: RISK_ID, type: 'raster', source: RISK_ID, minzoom: STORM_MIN_ZOOM, paint: { 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, beforeId(map, under));
      }
      lightning.setEnabled(ui.view === 'live');
    } catch {
      map.once('idle', ensureLayers);
    }
  }
  function removeLayers() {
    lightning.setEnabled(false);
    if (map.getLayer(RISK_ID)) map.removeLayer(RISK_ID);
    if (map.getSource(RISK_ID)) map.removeSource(RISK_ID);
  }
  // The risk at the slider's time, on the map and in words, and the next
  // time it rises near the map centre.
  function showStep() {
    ui.label();
    if (ui.view === 'live') { ui.text(`Lightning to ${clock(lightning.window.to)}`); if (enabled) ui.say(navigator.onLine === false ? 'Live lightning needs a connection.' : ''); return; }
    next.hidden = true;
    if (!grid || !ui.time) { ui.text(''); return; }
    if (map.getZoom() < STORM_MIN_ZOOM) { ui.text('Zoom in to see the storm risk'); if (map.getLayer(RISK_ID)) map.setLayoutProperty(RISK_ID, 'visibility', 'none'); return; }
    const { levels, hail } = levelsAt(ui.time), risk = riskAt(grid.forecasts, levels, centre(), hail);
    ui.text(risk.text);
    if (!map.getLayer(RISK_ID)) ensureLayers();
    else { map.getSource(RISK_ID).updateImage(riskImage(shape, levels, hail)); map.setLayoutProperty(RISK_ID, 'visibility', 'visible'); }
    if (!risk.near) {
      const k = ui.steps.findIndex((t, i) => i > ui.index && riskAt(grid.forecasts, levelsAt(t).levels, centre()).near);
      next.hidden = false;
      next.textContent = k < 0 ? `None in the next ${Math.round((ui.steps.at(-1) - ui.steps[0]) / DAY) || 1} days` : `Next: ${soon(ui.steps[k])} ›`;
      next.disabled = k < 0;
      next.onclick = () => { ui.setPlaying(false); ui.setIndex(k); };
    }
  }
  // The grid around the map centre, again when the centre has moved more
  // than GRID_KEEP_KM from the grid's.
  async function load() {
    if (!enabled || ui.view !== 'forecast') return;
    const c = centre();
    if (grid && gridServes(grid, c, GRID_KEEP_KM)) return;
    ctl?.abort(); ctl = new AbortController();
    const mine = ++token, signal = ctl.signal;
    ui.say(grid ? '' : 'Loading the storm forecast…'); ui.setLoading(true);
    try {
      const got = await stormGrid(c, { signal });
      if (mine !== token) return;
      grid = got; shape = gridShape(got.forecasts); levelCache = new Map();
      if (map.getLayer(RISK_ID)) { map.removeLayer(RISK_ID); map.removeSource(RISK_ID); }
      ui.setSteps(forecastSteps(got.forecasts, Date.now(), { step: HOUR, span: STORM_SPAN }));
      ui.say(got.stale ? 'Saved forecast: it may be out of date.' : ''); showStep();
    } catch (error) {
      if (mine !== token || signal.aborted) return;
      if (!grid) { ui.setSteps([]); removeLayers(); showStep(); }
      ui.say(failText('the storm forecast', error));
    } finally { if (mine === token) { ctl = null; ui.setLoading(false); } }
  }
  map.on('styledata', ensureLayers);
  map.on('moveend', () => { if (enabled && ui.view === 'forecast') { load(); showStep(); } });

  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      ui.show(on);
      document.body.classList.toggle('storm-on', on);
      if (on) { ensureLayers(); showStep(); load(); }
      else { token++; ctl?.abort(); ctl = null; removeLayers(); }
    },
    get enabled() { return enabled; },
    get mode() { return ui.view; },
    get loading() { return ui.loading || lightning.loading; },
  };
}

// ---- Rain forecast ----

const RAIN_ID = 'rain-forecast', RAIN_RIM = 10, RAIN_SPAN = 7 * DAY;
// The rain layer's views besides the radar's (`text` as on the radar's bar).
export const RAIN_VIEWS = [{ id: 'radar', text: 'Radar' }, { id: 'forecast', text: 'Forecast', timed: true }, { id: 'chance', text: 'Chance', timed: true }];
// Chance of rain (%) → RGBA: nothing under 5 %, then paler to deeper violet.
const CHANCE_STOPS = [[5, 150, 170, 235, 0], [20, 140, 160, 235, 90], [50, 105, 105, 220, 150], [80, 90, 50, 185, 190], [100, 70, 15, 140, 210]];
export function chanceColor(percent) {
  if (!(percent > CHANCE_STOPS[0][0] && percent <= 100)) return [0, 0, 0, 0];
  const i = CHANCE_STOPS.findIndex(s => s[0] >= percent), a = CHANCE_STOPS[i - 1], b = CHANCE_STOPS[i], q = (percent - a[0]) / (b[0] - a[0]);
  return [1, 2, 3, 4].map(c => Math.round(a[c] + (b[c] - a[c]) * q));
}
const paletteOf = color => Uint8ClampedArray.from(Array.from({ length: 256 }, (_, code) => color(code)).flat());
const PALETTES = {
  forecast: () => paletteOf(code => code && !Number.isNaN(rainOf(code)) ? dbzColor(rateDbz(rainOf(code))) : [0, 0, 0, 0]),
  chance: () => paletteOf(code => chanceColor(chanceOf(code))),
};
// The rain at a place in words (mm/h; null: outside the forecast), and its chance (%).
export function rainText(rate) {
  return rate == null ? 'No rain forecast here' : rate < .1 ? 'No rain here' : `Rain or snow here: ${rate < 10 ? rate.toFixed(1) : Math.round(rate)} mm/h`;
}
export const chanceText = percent => percent == null ? 'No rain forecast here' : `Chance of rain here: ${Math.round(percent)} %`;
// The view of the map, for weatherPack: which model fills it.
export function packView(map) {
  const c = map.getCenter(), b = map.getBounds();
  return { centre: [c.lat, c.lng], bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] };
}
// Which model's run is shown, in words.
const modelText = shown => tf('{1}, run of {2}', shown.name, when(shown.run));
const sameSteps = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);
// `pack`: a weatherPack; `onView(id)`: a view was chosen in the bar (also
// the radar's, which this overlay does not show).
export function rainForecastOverlay(map, { pack, view = 'forecast', under = [], onView = () => {}, onBusy = () => {} }) {
  let enabled = false, token = 0, field = null;
  const picture = packPicture(map, RAIN_ID, { under }), palettes = {};
  const ui = layerBar({
    name: 'Rain', cls: 'rain-bar', view, step: HOUR, onBusy, views: RAIN_VIEWS,
    extra: `<div class="radar-legend" data-view="forecast" aria-hidden="true"><i></i>${LEGEND_RATES.map(r => `<span style="left:${(legendPosition(r) * 100).toFixed(1)}%">${r}</span>`).join('')}<em>mm/h</em></div>
      <div class="radar-legend" data-view="chance" aria-hidden="true"><i></i>${[20, 50, 80].map(p => `<span style="left:${p}%">${p}</span>`).join('')}<em>%</em></div>
      <p class="layer-note rain-note"></p><p class="layer-note model-note" translate="no"></p>`,
    onView: id => { if (id === 'radar') ui.view = view; else { view = id; load(); } onView(id); },
    onStep: () => showStep(),
  });
  ui.$('.radar-legend[data-view="forecast"] i').style.background = legendGradient();
  ui.$('.radar-legend[data-view="chance"] i').style.background = `linear-gradient(to right, ${CHANCE_STOPS.map(([p, r, g, b, a]) => `rgba(${r},${g},${b},${(a / 255).toFixed(2)}) ${p}%`).join(', ')})`;
  const layer = () => view === 'chance' ? 'chance' : 'rain';

  function words() {
    const c = map.getCenter(), value = field && rainAt(field, c.lng, c.lat), hours = field && Math.round(field.hours);
    ui.text(!field ? '' : view === 'chance' ? chanceText(value) : rainText(value));
    ui.$('.rain-note').textContent = !field ? '' : view === 'chance' ? hours > 1 ? `Out of ${field.members} forecasts, how many have at least 0.1 mm/h of rain or melted snow over the ${hours} hours before the time shown.`
      : `Out of ${field.members} forecasts, how many have at least 0.1 mm of rain or melted snow in the hour before the time shown, averaged over about 10 km.`
      : hours > 1 ? `Rain, or melted snow: the mean over the ${hours} hours before the time shown.` : 'Rain, or melted snow, in the hour before the time shown.';
    ui.$('.model-note').textContent = field ? modelText(field) : '';
  }
  async function showStep() {
    ui.label();
    if (!enabled || !ui.time) return;
    const mine = ++token, seen = packView(map), time = ui.time;
    ui.setLoading(true);
    try {
      const got = await pack.rain(time, seen, layer());
      if (mine !== token || !enabled || !got) return;
      field = got; picture.draw(field, palettes[view] ||= PALETTES[view]()); words();
      ui.say(pack.late() ? 'Saved forecast: it may be out of date.' : '');
      for (const next of [ui.index + 1, ui.index + 6]) if (ui.steps[next]) pack.prefetch(layer(), ui.steps[next], seen);
    } catch { if (mine === token) ui.say(navigator.onLine === false ? 'The rain forecast needs a connection.' : 'The rain forecast is not available right now.'); }
    finally { if (mine === token) ui.setLoading(false); }
  }
  // The steps for the view as it is (another model may fill it now), keeping
  // the time shown, or the one nearest to it.
  async function load() {
    await pack.open();
    if (!enabled) return;
    const now = Date.now(), steps = pack.times(layer(), packView(map), Math.floor(now / HOUR) * HOUR).filter(t => view === 'chance' || t <= now + RAIN_SPAN);
    if (!sameSteps(steps, ui.steps)) {
      const time = ui.time;
      ui.setSteps(steps);
      if (time && steps.length && ui.time !== time) ui.index = steps.reduce((best, t, i) => Math.abs(t - time) < Math.abs(steps[best] - time) ? i : best, 0);
    }
    if (steps.length) return showStep();
    token++; field = null; picture.remove(); words(); ui.label();
    ui.say(pack.ready ? 'No rain forecast here' : 'The rain forecast is not available right now.');
  }
  map.on('moveend', () => { if (enabled) load(); });
  return {
    setEnabled(on, next = view) {
      if (on === enabled && next === view) return;
      const was = enabled;
      enabled = on; view = next; ui.view = next;
      if (on !== was) { ui.show(on); document.body.classList.toggle('rain-on', on); }
      if (on) { ui.label(); load(); } else { token++; picture.remove(); }
    },
    get enabled() { return enabled; },
    get loading() { return ui.loading; },
  };
}

// ---- Wind ----

const WIND_ID = 'wind-arrows', WIND_ICON = 'wind-arrow-', WIND_MIN_ZOOM = 7, WIND_SPAN = 96 * HOUR;
// Heights to choose from: 0 is the ground (10 m above it).
export const WIND_HEIGHTS = [0, 1500, 2000, 2500, 3000, 3500, 4000];
// Speed classes (km/h) and their colours: calm, breezy, tiring on ridges,
// hard to stand on exposed crests, dangerous, storm.
export const WIND_CLASSES = [[0, '#6c8ebf'], [20, '#2a9d8f'], [40, '#e0a100'], [60, '#e76f00'], [80, '#c62828'], [100, '#7b1fa2']];
const RAD = Math.PI / 180;
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compassName = direction => COMPASS[Math.round(((direction % 360) + 360) % 360 / 45) % 8];
// Wind (km/h, direction it comes from) as the vector it blows along
// (east, north), and back.
const toVector = (speed, direction) => [-speed * Math.sin(direction * RAD), -speed * Math.cos(direction * RAD)];
const fromVector = ([u, v]) => ({ speed: Math.hypot(u, v), direction: (Math.atan2(-u, -v) / RAD + 360) % 360 });
// The wind of one place at an hour (ms) and height (m; 0: the ground):
// { speed, direction, gusts (at the ground only), ground: true when the
// height is the place's ground }, or null outside the forecast or deep
// in the mountain (more than 300 m below the place's ground). Between the
// ground wind (10 m up) and the pressure levels above the ground the wind
// is interpolated as a vector; levels below the ground are left out (models
// fill them with made-up air).
export function windAt(f, t, height) {
  const i = f.time?.indexOf(Math.round(t / 1000)) ?? -1;
  if (i < 0 || f.wind?.[i] == null) return null;
  const ground = Number.isFinite(f.elevation) ? f.elevation : 0;
  const surface = { speed: f.wind[i], direction: f.windDirection?.[i] ?? 0, gusts: f.gusts?.[i] ?? null, ground: true };
  if (!height || height <= ground + 10) return height && height < ground - 300 ? null : surface;
  const profile = [[ground + 10, toVector(surface.speed, surface.direction)]];
  for (const p of RIDGE_WIND_LEVELS) {
    const z = f[`height${p}`]?.[i], speed = f[`wind${p}`]?.[i], direction = f[`windDirection${p}`]?.[i];
    if (z != null && speed != null && direction != null && z > ground + 10) profile.push([z, toVector(speed, direction)]);
  }
  profile.sort((a, b) => a[0] - b[0]);
  if (profile.length < 2) return null;
  let k = profile.findIndex(([z]) => z >= height);
  if (k < 0) return null;
  const [z0, a] = profile[k - 1], [z1, b] = profile[k], q = (height - z0) / (z1 - z0);
  return { ...fromVector([a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q]), gusts: null, ground: false };
}
// The wind at the map centre in words: its nearest grid place.
export function windText(forecasts, t, place, height) {
  let best = null, d = Infinity;
  for (const f of forecasts) { const k = kmBetween(place, f.place); if (k < d) { d = k; best = f; } }
  return windWords(best && windAt(best, t, height), height, height > 0 && best && height < best.elevation);
}
// A wind ({ speed, direction, gusts } or null) at a height in words.
export function windWords(w, height, underground = false) {
  const at = height ? `${number(height)} m` : 'Ground';
  if (!w) return underground ? `${at}: below the ground here` : `${at}: no wind forecast`;
  const speed = Math.round(w.speed);
  return `${at}: ${speed < 3 ? 'calm' : `${speed} km/h from the ${compassName(w.direction)}`}${w.gusts != null && w.gusts > w.speed + 10 ? `, gusts ${Math.round(w.gusts)}` : ''}`;
}
// Arrows of a field over bounds [west, south, east, north] (GeoJSON
// points): one in each cell of a lattice about `cell` screen pixels wide,
// fixed to the map at each half zoom level, so panning keeps them in place;
// wider for a tilted view that reaches far, at most `max` cells.
export function windFeatures(field, [west, south, east, north], zoom, { cell = 76, max = 900 } = {}) {
  const { shape } = field, features = [], w = Math.max(west, shape.west), e = Math.min(east, shape.east), s = Math.max(south, shape.south), n = Math.min(north, shape.north);
  if (w >= e || s >= n) return { type: 'FeatureCollection', features };
  const my = lat => .5 - Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)) / (2 * Math.PI), lat = y => (Math.atan(Math.exp((.5 - y) * 2 * Math.PI)) - Math.PI / 4) * 2 / RAD;
  let size = cell / (512 * 2 ** (Math.round(zoom * 2) / 2));
  while ((e - w) / 360 / size * (my(s) - my(n)) / size > max) size *= 2;
  for (let j = Math.floor(my(n) / size); (j + .5) * size < my(s); j++) for (let i = Math.floor((w / 360 + .5) / size); (i + .5) * size < e / 360 + .5; i++) {
    const at = [((i + .5) * size - .5) * 360, lat((j + .5) * size)], wind = fieldAt(field, ...at);
    if (!wind) continue;
    const { speed, direction } = fromVector(wind);
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: at.map(v => +v.toFixed(5)) }, properties: { speed: Math.round(speed), direction: Math.round(direction) } });
  }
  return { type: 'FeatureCollection', features };
}
// An arrow pointing up in a class's colour, with a white rim and a dark
// edge so it shows on any map.
function arrowImage(color) {
  const size = 56, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.beginPath();
  ctx.moveTo(28, 6); ctx.lineTo(44, 26); ctx.lineTo(33, 26); ctx.lineTo(33, 50); ctx.lineTo(23, 50); ctx.lineTo(23, 26); ctx.lineTo(12, 26);
  ctx.closePath(); ctx.lineJoin = 'round';
  for (const [style, width] of [['rgba(20, 25, 35, .55)', 10], ['#fff', 7]]) { ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke(); }
  ctx.fillStyle = color; ctx.fill();
  return ctx.getImageData(0, 0, size, size);
}
const speedColor = ['step', ['get', 'speed'], WIND_CLASSES[0][1], ...WIND_CLASSES.slice(1).flat()];
const speedIcon = ['step', ['get', 'speed'], `${WIND_ICON}0`, ...WIND_CLASSES.slice(1).flatMap(([v]) => [v, `${WIND_ICON}${v}`])];

// The wind of a grid at an hour and height as a field: east and north
// components (km/h, where the wind blows to) per place, NaN where none.
export function windField(forecasts, t, height) {
  const shape = gridShape(forecasts), u = new Float32Array(shape.nx * shape.ny).fill(NaN), v = new Float32Array(u.length).fill(NaN);
  for (const f of forecasts) {
    const w = windAt(f, t, height);
    if (!w) continue;
    const i = Math.round((f.place[1] - shape.west) / shape.dLon), j = Math.round((f.place[0] - shape.south) / shape.dLat), k = j * shape.nx + i;
    [u[k], v[k]] = toVector(w.speed, w.direction);
  }
  return { shape, u, v };
}
// The field at a place, bilinear between the grid's places: [east, north]
// km/h, or null outside the grid or next to a place without wind.
export function fieldAt({ shape, u, v }, lon, lat) {
  const x = (lon - shape.west) / shape.dLon, y = (lat - shape.south) / shape.dLat;
  if (!(x >= 0 && y >= 0 && x <= shape.nx - 1 && y <= shape.ny - 1)) return null;
  const i = Math.min(shape.nx - 2, Math.floor(x)), j = Math.min(shape.ny - 2, Math.floor(y)), fx = x - i, fy = y - j;
  const at = (a, di, dj) => a[(j + dj) * shape.nx + i + di];
  const mix = a => (at(a, 0, 0) * (1 - fx) + at(a, 1, 0) * fx) * (1 - fy) + (at(a, 0, 1) * (1 - fx) + at(a, 1, 1) * fx) * fy;
  const e = shape.nx > 1 && shape.ny > 1 ? mix(u) : u[0], n = shape.nx > 1 && shape.ny > 1 ? mix(v) : v[0];
  return Number.isFinite(e) && Number.isFinite(n) ? [e, n] : null;
}

// Particles drifting with the wind, on a canvas of their own over the map
// (the map itself is not redrawn): their speed on screen grows with the
// wind's (PX_PER_KMH, whatever the zoom), their colour is its class. The
// motion is sampled on a screen grid when the map stops and is blended between
// its points, so that the trails bend smoothly around a low; while the map
// moves, and when the page is hidden, nothing is drawn; after IDLE_MS
// without a touch, move or new time it stops too, to spare the battery.
const PX_PER_KMH = .9, CELL = 12, FPS = 30, IDLE_MS = 60e3, FADE = .92;
// The flow ([x, y, speed] at each point of a grid) at a place in cells,
// blended between the four points around it; those without wind are left
// out, and where the nearest has none there is none (null).
export function flowAt(flow, cols, rows, x, y) {
  if (!(x >= 0 && y >= 0 && x <= cols - 1 && y <= rows - 1)) return null;
  if (!Number.isFinite(flow[(Math.round(y) * cols + Math.round(x)) * 3])) return null;
  const c = Math.min(cols - 2, Math.floor(x)), r = Math.min(rows - 2, Math.floor(y)), fx = x - c, fy = y - r, out = [0, 0, 0];
  let sum = 0;
  for (let q = 0; q < 4; q++) {
    const k = ((r + (q >> 1)) * cols + c + (q & 1)) * 3, w = (q & 1 ? fx : 1 - fx) * (q >> 1 ? fy : 1 - fy);
    if (!w || !Number.isFinite(flow[k])) continue;
    out[0] += flow[k] * w; out[1] += flow[k + 1] * w; out[2] += flow[k + 2] * w; sum += w;
  }
  return [out[0] / sum, out[1] / sum, out[2] / sum];
}
// `color()`: one colour for all, instead of the classes' (Aer's).
export function windParticles(map, { onState = () => {}, color: ink = null, idle = IDLE_MS } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'wind-particles'; canvas.setAttribute('aria-hidden', 'true');
  map.getCanvas().after(canvas);
  const ctx = canvas.getContext('2d');
  let field = null, flow = null, cols = 0, rows = 0, particles = [], running = false, wanted = false, frame = 0, last = 0, touched = 0, ratio = 1;
  const colorOf = speed => { if (ink) return ink(); let c = WIND_CLASSES[0][1]; for (const [v, col] of WIND_CLASSES) if (speed >= v) c = col; return c; };
  // Screen velocity (px/s) of each cell of a coarse grid, from the field.
  function sample() {
    const { clientWidth: w, clientHeight: h } = map.getCanvas(), next = Math.min(2, devicePixelRatio || 1);
    const resized = canvas.width !== Math.round(w * next) || canvas.height !== Math.round(h * next);
    ratio = next;
    if (resized) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; }
    cols = Math.ceil(w / CELL) + 1; rows = Math.ceil(h / CELL) + 1;
    flow = new Float32Array(cols * rows * 3).fill(NaN);
    if (!field) return;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = c * CELL, y = r * CELL, ll = map.unproject([x, y]), wind = ll && fieldAt(field, ll.lng, ll.lat);
      if (!wind) continue;
      const speed = Math.hypot(wind[0], wind[1]);
      if (speed < .5) { flow.set([0, 0, speed], (r * cols + c) * 3); continue; }
      // The wind's direction on screen: a short step along it, projected.
      const k = 1e-3 / speed, p = map.project([ll.lng + wind[0] * k / Math.cos(ll.lat * RAD), ll.lat + wind[1] * k]);
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy) || 1;
      flow.set([dx / d * speed * PX_PER_KMH, dy / d * speed * PX_PER_KMH, speed], (r * cols + c) * 3);
    }
    // New particles only for a new size: a new hour keeps the trails.
    const count = Math.round(Math.min(1500, Math.max(300, w * h / 600)));
    if (resized || particles.length !== count) { particles = Array.from({ length: count }, () => spawn({})); ctx.clearRect(0, 0, canvas.width, canvas.height); }
  }
  function spawn(p) { p.x = Math.random() * canvas.width / ratio; p.y = Math.random() * canvas.height / ratio; p.age = Math.floor(Math.random() * 80); p.life = 40 + Math.random() * 60; return p; }
  const velocity = (x, y) => flowAt(flow, cols, rows, x / CELL, y / CELL);
  function draw(now) {
    if (!running) return;
    frame = requestAnimationFrame(draw);
    if (now - last < 1000 / FPS) return;
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    if (now - touched > idle) { stop(); onState('idle'); return; }
    // Older trails fade.
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = `rgba(0, 0, 0, ${FADE})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = 1.6 * ratio; ctx.lineCap = 'round';
    const paths = new Map();
    for (const p of particles) {
      const vel = velocity(p.x, p.y);
      if (!vel || ++p.age > p.life) { spawn(p); p.age = 0; continue; }
      // With the wind half way: steps along the first one would spiral out of a vortex.
      const mid = velocity(p.x + vel[0] * dt / 2, p.y + vel[1] * dt / 2) ?? vel, x = p.x + mid[0] * dt, y = p.y + mid[1] * dt, color = colorOf(vel[2]);
      if (!paths.has(color)) paths.set(color, new Path2D());
      const path = paths.get(color);
      path.moveTo(p.x * ratio, p.y * ratio); path.lineTo(x * ratio, y * ratio);
      p.x = x; p.y = y;
    }
    for (const [color, path] of paths) { ctx.strokeStyle = color; ctx.stroke(path); }
  }
  function start() {
    if (running || !wanted || !field || document.hidden || map.isMoving()) return;
    running = true; canvas.hidden = false; last = performance.now(); touched = last;
    onState('running');
    frame = requestAnimationFrame(draw);
  }
  function stop() { running = false; cancelAnimationFrame(frame); }
  function clear() { stop(); ctx.clearRect(0, 0, canvas.width, canvas.height); }
  // The overlay sets the field again when the map stops (set), so here
  // only the clearing while it moves.
  map.on('movestart', () => { if (wanted) clear(); });
  map.on('resize', () => { if (wanted) sample(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
  map.getCanvasContainer().addEventListener('pointerdown', () => { touched = performance.now(); start(); });
  return {
    // The field to show (null: none), and whether to animate at all.
    set(next, on) {
      field = next; wanted = on && !!next;
      canvas.hidden = !wanted;
      if (!wanted) { clear(); return; }
      sample(); touched = performance.now(); start();
    },
    get running() { return running; },
  };
}

// `pack`: a weatherPack, or null; `onSource()`: `credit` may have changed.
export function windOverlay(map, { height = 2500, animate = false, pack = null, onHeight = () => {}, onAnimate = () => {}, onSource = () => {}, onBusy = () => {} } = {}) {
  let enabled = false, grid = null, packed = false, field = null, token = 0, stepToken = 0, ctl = null;
  const ui = layerBar({
    name: 'Wind', cls: 'wind-bar', view: 'forecast', step: HOUR, onBusy,
    views: [{ id: 'forecast', text: 'Forecast', timed: true }],
    extra: `<div class="wind-row"><label>At <select class="wind-height" aria-label="Wind height">${WIND_HEIGHTS.map(h => `<option value="${h}">${h ? `${number(h)} m` : 'Ground'}</option>`).join('')}</select></label><div class="wind-legend" aria-hidden="true">${WIND_CLASSES.map(([v, c]) => `<span><i style="background:${c}"></i>${v || '<20'}</span>`).join('')}<em>km/h</em></div></div>
      <div class="wind-row wind-motion"><button type="button" class="wind-animate" aria-pressed="false">Animate</button><span class="wind-paused"></span></div><p class="layer-note model-note" translate="no"></p>`,
    onStep: () => showStep(),
  });
  const button = ui.$('.wind-animate'), paused = ui.$('.wind-paused');
  const particles = windParticles(map, { onState: state => { paused.textContent = state === 'idle' ? 'Paused to save battery: touch the map to resume.' : ''; } });
  button.onclick = () => { animate = !animate; onAnimate(animate); showStep(); };
  const select = ui.$('.wind-height');
  select.value = String(height);
  select.onchange = () => { height = Number(select.value); onHeight(height); showStep(); };
  // The layer's head has no views: the text takes the whole line.
  const centre = () => { const c = map.getCenter(); return [c.lat, c.lng]; };

  const zoomedOut = () => !packed && map.getZoom() < WIND_MIN_ZOOM;
  // Arrows or particles, never both.
  const arrows = () => {
    if (!field || animate || zoomedOut()) return { type: 'FeatureCollection', features: [] };
    const b = map.getBounds();
    return windFeatures(field, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getZoom());
  };
  function ensureLayers() {
    if (!enabled || !field || map.getLayer(WIND_ID)) return;
    try {
      for (const [v, color] of WIND_CLASSES) if (!map.hasImage(WIND_ICON + v)) map.addImage(WIND_ICON + v, arrowImage(color), { pixelRatio: 2 });
      if (!map.getSource(WIND_ID)) map.addSource(WIND_ID, { type: 'geojson', data: arrows() });
      // On top: names never hide an arrow, nor arrows a name.
      map.addLayer({ id: WIND_ID, type: 'symbol', source: WIND_ID, layout: {
        'icon-image': speedIcon, 'icon-rotate': ['+', ['get', 'direction'], 180], 'icon-rotation-alignment': 'map',
        'icon-size': ['interpolate', ['linear'], ['get', 'speed'], 0, .6, 60, .9, 100, 1.05],
        'icon-allow-overlap': true, 'icon-ignore-placement': true, 'text-ignore-placement': true, 'text-optional': true,
        'text-field': ['to-string', ['get', 'speed']], 'text-font': ['Bold'], 'text-size': 11, 'text-offset': [0, 1.7],
      }, paint: { 'text-color': speedColor, 'text-halo-color': 'rgba(255, 255, 255, .95)', 'text-halo-width': 1.8 } });
    } catch {
      map.once('idle', ensureLayers);
    }
  }
  function removeLayers() {
    particles.set(null, false);
    if (map.getLayer(WIND_ID)) map.removeLayer(WIND_ID);
    if (map.getSource(WIND_ID)) map.removeSource(WIND_ID);
  }
  // The field as it is, in the view as it is.
  function draw() {
    const c = centre();
    ui.$('.model-note').textContent = packed && field ? modelText(field) : '';
    if (zoomedOut()) ui.text('Zoom in to see the wind');
    else if (!packed) ui.text(windText(grid.forecasts, ui.time, c, height));
    else {
      const wind = field && fieldAt(field, c[1], c[0]), gusts = wind && field.gusts && fieldAt({ shape: field.shape, u: field.gusts, v: field.gusts }, c[1], c[0]);
      // In a pack only the mountains above a height have no wind.
      ui.text(windWords(wind && { ...fromVector(wind), gusts: gusts?.[0] ?? null }, height, height > 0 && !!field));
    }
    if (!map.getSource(WIND_ID)) ensureLayers();
    else map.getSource(WIND_ID).setData(arrows());
    // While the forecast plays the particles follow each hour.
    particles.set(enabled && !zoomedOut() ? field : null, animate);
  }
  async function showStep() {
    ui.label();
    button.setAttribute('aria-pressed', String(animate));
    const mine = ++stepToken, time = ui.time;
    if (!(packed || grid) || !time) { field = null; ui.text(''); particles.set(null, false); return; }
    if (!packed) { field = windField(grid.forecasts, time, height); draw(); return; }
    ui.setLoading(true);
    try {
      const seen = packView(map), got = await pack.wind(time, height, seen);
      if (mine !== stepToken || !enabled) return;
      field = got; draw();
      ui.say(pack.late() ? 'Saved forecast: it may be out of date.' : '');
      for (const next of [ui.index + 1, ui.index + 6]) if (ui.steps[next]) pack.prefetch(`wind${height}`, ui.steps[next], seen);
    } catch (error) { if (mine === stepToken) ui.say(failText('the wind forecast', error)); }
    finally { if (mine === stepToken) ui.setLoading(false); }
  }
  // Where the wind comes from here: the pack, or else the grid around the
  // map centre, again when the centre has moved more than GRID_KEEP_KM from
  // the grid's.
  async function load() {
    if (!enabled) return;
    const c = centre(), mine = ++token;
    ctl?.abort(); ctl = null;
    if (pack) {
      await pack.open();
      if (mine !== token || !enabled) return;
      const steps = pack.times('wind0', packView(map), Math.floor(Date.now() / HOUR) * HOUR);
      const was = packed;
      packed = steps.length > 0;
      if (packed !== was) onSource();
      if (packed) {
        // Another model may fill the view now: the step is read again (from
        // memory when it is the same).
        ui.setSteps(steps); await showStep(); return;
      }
      if (was) { field = null; ui.setSteps(grid ? forecastSteps(grid.forecasts, Date.now(), { step: HOUR, span: WIND_SPAN }) : []); showStep(); }
    }
    if (grid && gridServes(grid, c, GRID_KEEP_KM)) { ui.setLoading(false); showStep(); return; }
    ctl = new AbortController();
    const signal = ctl.signal;
    ui.say(grid ? '' : 'Loading the wind forecast…'); ui.setLoading(true);
    try {
      const got = await windGrid(c, { signal });
      if (mine !== token) return;
      grid = got;
      ui.setSteps(forecastSteps(got.forecasts, Date.now(), { step: HOUR, span: WIND_SPAN }));
      ui.say(got.stale ? 'Saved forecast: it may be out of date, and has only the wind near the ground.' : ''); showStep();
    } catch (error) {
      if (mine !== token || signal.aborted) return;
      if (!grid) { ui.setSteps([]); removeLayers(); showStep(); }
      ui.say(failText('the wind forecast', error));
    } finally { if (mine === token) { ctl = null; ui.setLoading(false); } }
  }
  map.on('styledata', ensureLayers);
  map.on('moveend', () => { if (enabled) { if (field) draw(); load(); } });

  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      ui.show(on);
      document.body.classList.toggle('wind-on', on);
      if (on) { ensureLayers(); showStep(); load(); }
      else { token++; stepToken++; ctl?.abort(); ctl = null; removeLayers(); }
    },
    get enabled() { return enabled; },
    get loading() { return ui.loading; },
    get credit() { return packed ? WIND_PACK_CREDIT : WIND_CREDIT; },
  };
}

// ---- Temperature ----

const HEAT_ID = 'temperature', HEAT_TEXT_ID = 'temperature-numbers', HEAT_OPACITY = .8;
export const mixStops = (stops, x, place = v => v) => {
  const v = Math.max(stops[0][0], Math.min(stops.at(-1)[0], x)), k = Math.max(1, stops.findIndex(s => s[0] >= v)), a = stops[k - 1], b = stops[k], q = (place(v) - place(a[0])) / (place(b[0]) - place(a[0]));
  return a.slice(1).map((c, i) => Math.round(c + (b[i + 1] - c) * q));
};
// °C → colour: violet and blue for frost, a pale turn at zero, then green to red.
const HEAT = [[-25, 110, 70, 170], [-15, 88, 98, 200], [-5, 96, 160, 226], [0, 178, 218, 236], [5, 150, 208, 180], [12, 140, 196, 110], [20, 240, 208, 90], [28, 238, 140, 60], [36, 204, 50, 60], [44, 130, 20, 60]];
export const heatColor = (c, theme = 'light') => Number.isNaN(c) ? [0, 0, 0, 0] : [...mixStops(HEAT, c), theme === 'dark' ? 165 : 185];
const mercatorY = lat => .5 - Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * RAD / 2)) / (2 * Math.PI), latitudeOf = y => (Math.atan(Math.exp((.5 - y) * 2 * Math.PI)) - Math.PI / 4) * 2 / RAD;
// Numbers on the map, `cell` pixels apart and fixed to the ground: whole
// degrees, or centimetres where there is snow; wider apart for a tilted view
// that reaches far, at most about `max`. Also Aer's, which gives other layers
// with `of` (byte → value) and `text` (value → text, or null for none).
export function numbersOf(field, layer, [west, south, east, north], zoom, { cell = 84, max = 900, of = layer === 'temperature' ? temperatureOf : snowOf,
  text = v => layer === 'temperature' ? `${Math.round(v) || 0}°` : v < 1 ? null : String(v < 10 ? Math.round(v) : Math.round(v / 5) * 5) } = {}) {
  const features = [], read = { grid: field.grid, codes: field.planes[0], of };
  let step = cell / (512 * 2 ** (Math.round(zoom * 2) / 2));
  while ((east - west) / 360 / step * (mercatorY(south) - mercatorY(north)) / step > max) step *= 2;
  for (let j = Math.ceil(mercatorY(north) / step); j * step < mercatorY(south); j++) for (let i = Math.ceil((west / 360 + .5) / step); i * step < east / 360 + .5; i++) {
    const lon = ((i + (j % 2 ? .5 : 0)) * step - .5) * 360, lat = latitudeOf(j * step), v = rainAt(read, lon, lat), words = v === null ? null : text(v);
    if (words === null) continue;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { text: words } });
  }
  return { type: 'FeatureCollection', features };
}
const HEAT_MARKS = [-20, -10, 0, 10, 20, 30], heatPlace = c => (c + 25) / 65 * 100;
// The temperature at a place in words (°C; null: outside the forecast), with
// the height it is for: the model's own ground (m; null: not known).
export function temperatureText(c, ground = null) {
  if (c == null) return 'No temperature forecast here';
  const degrees = String(Math.round(c) || 0).replace('-', '−');
  return ground == null ? tf('Temperature here: {1} °C', degrees) : tf('Temperature here: {1} °C at {2} m', degrees, number(Math.round(ground / 50) * 50));
}
// Only from a forecast pack: `pack` a weatherPack, or null.
export function temperatureOverlay(map, { pack = null, under = [], onBusy = () => {} } = {}) {
  let enabled = false, token = 0, field = null, ground = null, palette = null;
  const picture = packPicture(map, HEAT_ID, { under });
  const unavailable = () => navigator.onLine === false ? 'The temperature forecast needs a connection.' : 'The temperature forecast is not available right now.';
  const ui = layerBar({
    name: 'Temperature', cls: 'temperature-bar', view: 'forecast', step: HOUR, onBusy,
    views: [{ id: 'forecast', text: 'Forecast', timed: true }],
    extra: `<div class="radar-legend" aria-hidden="true"><i style="background:linear-gradient(to right, ${Array.from({ length: 27 }, (_, i) => i * 2.5 - 25).map(c => `rgb(${heatColor(c).slice(0, 3).join(',')}) ${heatPlace(c).toFixed(1)}%`).join(', ')})"></i>${HEAT_MARKS.map(c => `<span style="left:${heatPlace(c).toFixed(1)}%">${String(c).replace('-', '−')}</span>`).join('')}<em>°C</em></div>
      <p class="layer-note model-note" translate="no"></p>`,
    onStep: () => showStep(),
  });
  // The numbers, above the colours; the map's names come first where they meet.
  function ensureNumbers() {
    if (!enabled || !field || map.getLayer(HEAT_TEXT_ID)) return;
    try {
      if (!map.getSource(HEAT_TEXT_ID)) map.addSource(HEAT_TEXT_ID, { type: 'geojson', data: figures() });
      map.addLayer({ id: HEAT_TEXT_ID, type: 'symbol', source: HEAT_TEXT_ID, layout: { 'text-field': ['get', 'text'], 'text-font': ['Bold'], 'text-size': 13, 'text-padding': 4 }, paint: { 'text-color': '#1d2733', 'text-halo-color': 'rgba(255, 255, 255, .95)', 'text-halo-width': 1.8 } }, beforeId(map, []));
    } catch { map.once('idle', ensureNumbers); }
  }
  const figures = () => numbersOf(field, 'temperature', packView(map).bounds, map.getZoom());
  function draw() {
    const c = map.getCenter(), at = (codes, of) => rainAt({ grid: field.grid, codes, of }, c.lng, c.lat);
    picture.draw({ grid: field.grid, codes: field.planes[0] }, palette ||= paletteOf(code => { const [r, g, b, a] = heatColor(temperatureOf(code)); return [r, g, b, Math.round(a * HEAT_OPACITY)]; }));
    if (map.getSource(HEAT_TEXT_ID)) map.getSource(HEAT_TEXT_ID).setData(figures());
    ensureNumbers();
    ui.text(temperatureText(at(field.planes[0], temperatureOf), ground && at(ground, groundOf)));
    ui.$('.model-note').textContent = modelText(field);
  }
  function clear() {
    field = null; picture.remove();
    if (map.getLayer(HEAT_TEXT_ID)) map.removeLayer(HEAT_TEXT_ID);
    if (map.getSource(HEAT_TEXT_ID)) map.removeSource(HEAT_TEXT_ID);
    ui.text(''); ui.$('.model-note').textContent = '';
  }
  async function showStep() {
    ui.label();
    if (!enabled || !ui.time) return;
    const mine = ++token, seen = packView(map), time = ui.time;
    ui.setLoading(true);
    try {
      const got = await pack.field('temperature', time, seen), low = got && await pack.ground(got).catch(() => null);
      if (mine !== token || !enabled || !got) return;
      // (The elevations are on the snow's grid, usually this one too.)
      field = got; ground = low?.length === got.planes[0].length ? low : null; draw();
      ui.say(pack.late() ? 'Saved forecast: it may be out of date.' : '');
      for (const next of [ui.index + 1, ui.index + 6]) if (ui.steps[next]) pack.prefetch('temperature', ui.steps[next], seen);
    } catch { if (mine === token) ui.say(unavailable()); }
    finally { if (mine === token) ui.setLoading(false); }
  }
  // The steps for the view as it is, keeping the time shown or the nearest.
  async function load() {
    await pack?.open();
    if (!enabled) return;
    const steps = pack?.ready ? pack.times('temperature', packView(map), Math.floor(Date.now() / HOUR) * HOUR) : [];
    if (!sameSteps(steps, ui.steps)) {
      const time = ui.time;
      ui.setSteps(steps);
      if (time && steps.length && ui.time !== time) ui.index = steps.reduce((best, t, i) => Math.abs(t - time) < Math.abs(steps[best] - time) ? i : best, 0);
    }
    if (steps.length) return showStep();
    token++; clear(); ui.label(); ui.setLoading(false);
    ui.say(pack?.ready ? 'No temperature forecast here' : unavailable());
  }
  map.on('styledata', ensureNumbers);
  map.on('moveend', () => { if (enabled) load(); });
  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      ui.show(on);
      document.body.classList.toggle('temperature-on', on);
      if (on) { ui.label(); load(); } else { token++; clear(); }
    },
    get enabled() { return enabled; },
    get loading() { return ui.loading; },
  };
}

// ---- Fog and low cloud ----

const FOG_ID = 'fog-field', FOG_PACK_ID = 'fog-pack', FOG_MIN_ZOOM = 7, FOG_SPAN = 72 * HOUR, FOG_KEEP_KM = 16;
export const FOG_WORDS = ['clear', 'low overcast', 'poor visibility', 'fog'];
// Colours (RGBA) in the fog image: greys, darker for thicker.
const FOG_COLORS = [[0, 0, 0, 0], [140, 150, 165, 80], [105, 115, 130, 135], [70, 78, 92, 185]];
// The fog of one place at one hour: 3 fog (visibility under 1 km), 2 poor
// visibility (under 5 km: mist, or heavy rain or snow), 1 low overcast (low
// cloud over 80 %: hills and summits may be in cloud), 0 none.
export function fogLevel({ visibility = null, cloudLow = null } = {}) {
  if (visibility != null && visibility < 1000) return 3;
  if (visibility != null && visibility < 5000) return 2;
  if (cloudLow != null && cloudLow > 80) return 1;
  return 0;
}
export function fogLevels(forecasts, t) {
  return forecasts.map(f => {
    const i = f.time?.indexOf(Math.round(t / 1000)) ?? -1;
    return i < 0 ? 0 : fogLevel({ visibility: f.visibility?.[i], cloudLow: f.cloudLow?.[i] });
  });
}
// The fog at a place in words: its nearest grid place.
export function fogText(forecasts, levels, place) {
  let level = 0, best = Infinity;
  forecasts.forEach((f, i) => { const d = kmBetween(place, f.place); if (d < best) { best = d; level = levels[i]; } });
  return FOG_TEXTS[level];
}
const FOG_TEXTS = ['No fog here', 'Low overcast here: summits may be in cloud', 'Poor visibility here (under 5 km)', 'Fog here (visibility under 1 km)'];
// The levels of a pack's fields, one a place of the cloud's grid (NONE
// outside it): low cloud, and the visibility between the places of its own,
// coarser grid (null: none).
export function packFog(cloud, seen) {
  const { grid, planes: [, low] } = cloud, fogCode = visibilityCode(1000), mistCode = visibilityCode(5000), codes = new Uint8Array(low.length), of = code => code === NONE ? NaN : code;
  const visibility = seen && { grid: seen.grid, codes: seen.planes[0], of };
  for (let j = 0, k = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++, k++) {
    const v = (visibility && rainAt(visibility, grid.west + i * grid.dLon, grid.south + j * grid.dLat)) ?? NONE;
    codes[k] = v < fogCode ? 3 : v < mistCode ? 2 : low[k] === NONE ? NONE : low[k] > 80 ? 1 : 0;
  }
  return codes;
}
// Layers that can touch the mountains (base below 5,000 m) and cover at
// least 30 % of the sky, merged where they nearly meet (gaps under 300 m:
// the levels are 500–1,000 m apart, and the profile splits one deep deck
// where low cloud turns middle): [{ base, top, cover }].
const MOUNTAINS = 5000, MERGE_GAP = 300;
export function cloudBands(layers, { maxBase = MOUNTAINS, minCover = .3 } = {}) {
  const out = [];
  for (const l of [...(layers || [])].filter(l => l.base < maxBase && l.cover >= minCover).sort((a, b) => a.base - b.base)) {
    const last = out.at(-1);
    if (last && l.base <= last.top + MERGE_GAP) { last.top = Math.max(last.top, l.top); last.cover = Math.max(last.cover, l.cover); }
    else out.push({ base: Math.max(0, l.base), top: l.top, cover: Math.min(1, l.cover) });
  }
  return out;
}
const metres = z => number(Math.round(z / 50) * 50);
// The bands in words.
export function cloudText(bands) {
  if (!bands) return 'No cloud forecast here';
  if (!bands.length) return 'No cloud on the mountains';
  // Put together from translated parts (a list of any length).
  const parts = bands.map(({ base, top }) => base < 100 && top >= MOUNTAINS ? tr('at every height') : base < 100 ? tf('up to {1} m', metres(top)) : top >= MOUNTAINS ? tf('above {1} m', metres(base)) : `${metres(base)}–${metres(top)} m`);
  const patchy = bands.every(b => b.cover < .7) ? 'Patchy cloud' : 'Cloud';
  return tf(`${patchy} {1}${bands.at(-1).top < MOUNTAINS ? ', clear above' : ''}`, parts.join(` ${tr('and')} `));
}

export function cloudOverlay(map, { under = [], pack = null, onSource = () => {}, onBusy = () => {} } = {}) {
  const picture = packPicture(map, FOG_PACK_ID, { under }), fogPalette = paletteOf(code => FOG_COLORS[code] ?? FOG_COLORS[0]);
  let packed = false, stepToken = 0, enabled = false, grid = null, shape = null, token = 0, ctl = null, profile = null, profileKey = null, levelCache = new Map();
  const ui = layerBar({
    name: 'Fog and low cloud', cls: 'cloud-bar', view: 'forecast', step: HOUR, onBusy,
    views: [{ id: 'forecast', text: 'Forecast', timed: true }],
    extra: `<div class="storm-legend fog-legend">${FOG_WORDS.slice(1).reverse().map((w, i) => `<span><i class="fog-${3 - i}"></i>${w[0].toUpperCase()}${w.slice(1)}</span>`).join('')}</div>
      <p class="layer-note fog-cloud"></p><p class="layer-note model-note" translate="no"></p>`,
    onStep: () => showStep(),
  });
  const cloudLine = ui.$('.fog-cloud');
  const centre = () => { const c = map.getCenter(); return [c.lat, c.lng]; };
  const levelsAt = t => { if (!levelCache.has(t)) levelCache.set(t, fogLevels(grid.forecasts, t)); return levelCache.get(t); };
  const image = t => fieldImage(shape, levelsAt(t).map(level => FOG_COLORS[level]));

  function ensureLayers() {
    if (!enabled || packed || !grid || !ui.time || map.getLayer(FOG_ID)) return;
    try {
      if (!map.getSource(FOG_ID)) map.addSource(FOG_ID, { type: 'image', ...image(ui.time) });
      map.addLayer({ id: FOG_ID, type: 'raster', source: FOG_ID, minzoom: FOG_MIN_ZOOM, paint: { 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, beforeId(map, under));
    } catch {
      map.once('idle', ensureLayers);
    }
  }
  function removeLayers() {
    picture.remove();
    if (map.getLayer(FOG_ID)) map.removeLayer(FOG_ID);
    if (map.getSource(FOG_ID)) map.removeSource(FOG_ID);
  }
  // The field at the slider's time, the fog at the centre in words and the
  // heights of the cloud layers there.
  async function showStep() {
    ui.label();
    const mine = ++stepToken, t = ui.time, layers = profile && t ? cloudLayersAt(profile, null, t, 0) : null;
    cloudLine.textContent = layers ? tf('At the centre: {1}.', cloudText(cloudBands(layers)).replace(/^./, c => c.toLowerCase())) : '';
    if (packed) { if (enabled && t) await showPacked(t, mine); return; }
    ui.$('.model-note').textContent = '';
    if (!grid || !t) { ui.text(''); return; }
    if (map.getZoom() < FOG_MIN_ZOOM) { ui.text('Zoom in to see the fog'); if (map.getLayer(FOG_ID)) map.setLayoutProperty(FOG_ID, 'visibility', 'none'); return; }
    ui.text(fogText(grid.forecasts, levelsAt(t), centre()));
    if (!map.getLayer(FOG_ID)) ensureLayers();
    else { map.getSource(FOG_ID).updateImage(image(t)); map.setLayoutProperty(FOG_ID, 'visibility', 'visible'); }
  }
  async function showPacked(t, mine) {
    ui.setLoading(true);
    try {
      const view = packView(map), [low, seen] = await Promise.all([pack.field('cloud', t, view), pack.field('fog', t, view)]);
      if (mine !== stepToken || !enabled) return;
      const [lat, lon] = centre(), codes = low && packFog(low, seen), { grid: g } = low ?? {};
      const i = low && Math.round((lon - g.west) / g.dLon), j = low && Math.round((lat - g.south) / g.dLat), level = low && codes[j * g.nx + i];
      if (low) picture.draw({ grid: g, codes }, fogPalette); else picture.remove();
      ui.text(FOG_TEXTS[level] ?? 'No cloud forecast here');
      ui.$('.model-note').textContent = low ? modelText(low) : '';
      ui.say(pack.late() ? 'Saved forecast: it may be out of date.' : '');
      for (const next of [ui.index + 1, ui.index + 6]) if (ui.steps[next]) for (const name of ['cloud', 'fog']) pack.prefetch(name, ui.steps[next], view);
    } catch (error) { if (mine === stepToken) ui.say(failText('the fog forecast', error)); }
    finally { if (mine === stepToken) ui.setLoading(false); }
  }
  // Where there is no pack: the grid around the map centre, again when the
  // centre has moved more than FOG_KEEP_KM from the grid's; the cloud profile at the centre
  // rounded to 0.2° (cloud fields are coarse).
  async function load() {
    if (!enabled) return;
    const c = centre();
    loadProfile(c);
    if (pack) {
      await pack.open();
      if (!enabled) return;
      const steps = pack.times('cloud', packView(map), Math.floor(Date.now() / HOUR) * HOUR), was = packed;
      packed = steps.length > 0;
      if (packed !== was) { removeLayers(); onSource(); }
      if (packed) { token++; ctl?.abort(); ctl = null; ui.setSteps(steps); await showStep(); return; }
      if (was) { ui.setSteps(grid ? forecastSteps(grid.forecasts, Date.now(), { step: HOUR, span: FOG_SPAN }) : []); showStep(); }
    }
    if (grid && gridServes(grid, c, FOG_KEEP_KM)) return;
    ctl?.abort(); ctl = new AbortController();
    const mine = ++token, signal = ctl.signal;
    ui.say(grid ? '' : 'Loading the fog forecast…'); ui.setLoading(true);
    try {
      const got = await fogGrid(c, { signal });
      if (mine !== token) return;
      grid = got; shape = gridShape(got.forecasts); levelCache = new Map();
      removeLayers();
      ui.setSteps(forecastSteps(got.forecasts, Date.now(), { step: HOUR, span: FOG_SPAN }));
      ui.say(got.stale ? 'Saved forecast: it may be out of date.' : ''); showStep();
    } catch (error) {
      if (mine !== token || signal.aborted) return;
      if (!grid) { ui.setSteps([]); removeLayers(); showStep(); }
      ui.say(failText('the fog forecast', error));
    } finally { if (mine === token) { ctl = null; ui.setLoading(false); } }
  }
  async function loadProfile(c) {
    const place = [Math.round(c[0] / .2) * .2, Math.round(c[1] / .2) * .2], key = place.map(v => v.toFixed(1)).join(',');
    if (key === profileKey) return;
    profileKey = key;
    try {
      const got = await loadCloudProfile(place);
      if (profileKey === key && enabled) { profile = got; showStep(); }
    } catch { if (profileKey === key) { profileKey = null; profile = null; showStep(); } }
  }
  map.on('styledata', ensureLayers);
  map.on('moveend', () => { if (enabled) { load(); if (!packed) showStep(); } });

  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      ui.show(on);
      document.body.classList.toggle('cloud-on', on);
      if (on) { ensureLayers(); showStep(); load(); }
      else { token++; stepToken++; ctl?.abort(); ctl = null; removeLayers(); }
    },
    get enabled() { return enabled; },
    get credit() { return packed ? CLOUD_PACK_CREDIT : CLOUD_CREDIT; },
    get loading() { return ui.loading; },
  };
}

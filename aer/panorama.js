// A place's skyline under the forecast sky, drawn by Terra's panorama
// renderer off screen and copied to the page: the large view, and the small
// noon pictures of the days. One renderer draws everything, in turn.
import { createTerrainRenderer } from '../js/terrainrender.js';
import { precipitationState } from '../js/precipitation.js';
import { cloudLight } from '../js/cloudlayer.js';
import { scatteringMedium, prepareScattering } from '../js/scattering.js';
import { refractionCoefficient } from '../js/refraction.js';
import { loadCloudProfile, cloudLayersSmooth, cloudDrift, snowForecasts, snowLineFrom, atmosphereFromForecast, forecastAt } from '../js/weather.js';
import { computeWalkingView, validMountainView, cameraRotation } from '../terra/mountains.js';
import { createSky } from '../terra/sky.js';

const RAD = Math.PI / 180, HOUR = 3600e3, FOV = 70, MOST_PIXELS = 1.6e6;
// Which way to look: the most open view towards the south, where the Sun
// is by day. `profile`: the skyline's altitude every tenth of a degree from
// north. Also how high to look, higher where mountains stand close.
export function openView(profile) {
  const n = profile.length, step = n / 360, mean = az => { let sum = 0; for (let d = -30; d <= 30; d++) sum += Math.max(0, profile[((Math.round((az + d) * step) % n) + n) % n]); return sum / 61; };
  let best = 180, least = Infinity;
  for (let az = 110; az <= 250; az += 2) { const v = mean(az) + Math.abs(az - 180) * .03; if (v < least) { least = v; best = az; } }
  return best;
}
export const lookUp = (profile, az) => { const n = profile.length; let top = 0; for (let d = -25; d <= 25; d++) top = Math.max(top, profile[((Math.round((az + d) * n / 360) % n) + n) % n]); return Math.max(4, Math.min(22, top - 8)); };
// The night drawn as an eye used to the dark would have it: brighter, by a
// factor on the finished picture that comes in through dusk.
export const nightGain = sunAltitude => 1 + 1.6 * Math.max(0, Math.min(1, (-3 - sunAltitude) / 7));

// Nothing of it is missing, so that it can be kept for good: also the ground's
// colours, the lakes and their outlines.
export const wholeLandscape = surface => !!validMountainView({ surface, labels: [] }) && !surface.metrics.water.osm?.error && !surface.metrics.water.osm?.failed && !surface.metrics.landCover.lakes?.error;

// `onState({ kind: 'building' | 'ready' | 'weather' | 'whole' | 'error', message })`;
// whole: the landscape just made can be kept. `kept(place)`: the one kept, or null.
export function createPanorama({ onState = () => {}, kept = async () => null } = {}) {
  const canvas = document.createElement('canvas');
  let renderer = null, sky = null, surface = null, forecast = null, profile = null, snow = null, abort = null, ground = 0, height = 4, latitudeLongitude = null, failed = false, whole = false, early = null;
  let main = null, queue = [], frame = 0, job = null, tries = 0, held = 0;
  // While it turns ('pan') or time runs ('time') the picture keeps its full
  // quality, unless the device proves too slow for that: the mean time
  // between frames, ms, and whether it was too long.
  let pace = { pan: 16, time: 16 }, slow = {};
  const timed = (kind, gap) => { if (document.hidden) return; pace[kind] = .8 * pace[kind] + .2 * Math.min(gap, 150); if (pace[kind] > 55) slow[kind] = true; };

  // The snow line, between those of the hours before and after.
  const snowAt = date => {
    const h = Math.floor(+date / HOUR) * HOUR, f = (+date - h) / HOUR, a = snowLineFrom(snow, h), b = f ? snowLineFrom(snow, h + HOUR) : a;
    return a && b ? { ...a, line: Math.round(a.line + (b.line - a.line) * f), width: Math.round(a.width + (b.width - a.width) * f) } : a || b;
  };
  const airAt = date => {
    const a = forecast && atmosphereFromForecast(forecast, date);
    return a && { temperature: Math.round(a.temperature), humidity: Math.round(a.humidity / 5) * 5, pressure: a.pressure == null ? null : Math.round(a.pressure), ...(a.aerosol == null ? {} : { aerosol: Math.round(a.aerosol * 20) / 20 }), ...(a.dust ? { dust: Math.round(a.dust * 20) / 20 } : {}) };
  };
  // New air takes a tenth of a second to prepare. While time runs that is
  // spread over the frames, hour by hour; until it is ready the last air stays.
  let lastAir = null;
  const airFor = (date, running) => {
    if (!running || !lastAir) return lastAir = airAt(date);
    const next = airAt(Math.round(+date / HOUR) * HOUR);
    if (next && prepareScattering(scatteringMedium(next, surface.eye), 5).multiple) lastAir = next;
    return lastAir;
  };
  const weather = (date, running) => {
    const air = airFor(date, running);
    const layers = profile || forecast ? cloudLayersSmooth(profile, forecast, date, ground) : null;
    const local = forecast ? forecastAt(forecast, date) : null;
    return { air, local, clouds: layers?.length ? { layers, origin: surface.place, drift: profile ? cloudDrift(profile, date) : null, cover: null } : null, snow: snow && snowAt(date),
      wind: local && Number.isFinite(local.wind) ? { speed: Math.round(local.wind / 3.6 * 4) / 4, direction: Number.isFinite(local.windDirection) ? Math.round(local.windDirection / 5) * 5 : null, gusts: Number.isFinite(local.gusts) ? Math.round(local.gusts / 3.6 * 2) / 2 : null } : null };
  };
  // One frame of a picture; true when nothing is left to refine.
  function paint({ date, W, H, az, scale, moving, light = !!slow[moving] }) {
    const rough = moving && light, resolution = rough ? 0 : Math.min(scale, Math.sqrt(MOST_PIXELS / (W * H)));
    const { air, local, clouds, snow: snowLine, wind } = weather(date, moving === 'time'), rotation = cameraRotation(az, height), radius = W / (2 * Math.tan(FOV * RAD / 4)), eye = surface.eye;
    sky.update(date, surface.place, eye, air, clouds, null);
    const { sun, moon, physical } = sky.lighting(), backdrop = sky.draw({ W, H, radius, rotation, moving: rough, planetNames: false, scale: rough ? undefined : scale });
    const result = renderer.draw({ W, H, radius, rotation, moving: rough, resolution, sun: { az: sun.az, alt: sun.alt }, moon, flux: 0, backdrop, sky: physical ? { physical, zenith: [.13, .32, .72], horizon: [.6, .73, .88] } : null, exposure: 2 ** .7,
      nearField: surface.metrics.nearField, eyeElevation: eye, lift: 0, refraction: refractionCoefficient(eye, air, az), landCover: true, waterColor: true, shadows: true, progressive: true, atmosphere: true, atmosphereSettings: air, snow: snowLine,
      precipitation: precipitationState(local), clouds: clouds && { ...clouds, light: physical ? cloudLight(clouds.layers, physical) : null },
      noiseOrigin: [(surface.place[1] * 111320 * Math.cos(surface.place[0] * RAD)) % 100000, (surface.place[0] * 110574) % 100000], detail: scale, wind, lakeIce: null, sea: null });
    // While the sharp frame is made strip by strip, the canvas is not drawn.
    return { drawn: result?.detail?.state !== 'rendering', done: !!result && !result.shadowsPending && !result.detailPending && result.detail?.state !== 'rendering', gain: nightGain(sun.alt), view: { W, H, radius, rotation, local, light: Math.max(.08, Math.min(1, sun.alt / 18 + .3)) } };
  }
  const ready = () => renderer && surface && sky;
  const wake = () => { if (!frame && ready() && (main || queue.length)) frame = requestAnimationFrame(pump); };
  function pump(now) {
    frame = 0;
    if (!ready()) return;
    // The small pictures wait until the large view is still.
    if (!main && now < held) { wake(); return; }
    // The large view first; then the small pictures, one after another.
    const next = main || queue[0];
    if (!next) return;
    if (next !== job) { job = next; tries = 0; }
    if (next.moving) { held = now + 400; if (!slow[next.moving]) requestAnimationFrame(later => timed(next.moving, later - now)); }
    try {
      const { drawn, done, gain, view } = paint(next), settled = done || next.moving || ++tries > 400;
      if (drawn && (next === main || settled)) next.show(canvas, { gain, view, done: settled && !next.moving });
      if (settled) { if (next === main) main = null; else queue.shift(); }
    } catch (error) {
      console.warn('Panorama', error);
      if (next === main) main = null; else queue.shift();
      onState({ kind: 'error', message: error.message });
    }
    wake();
  }
  // The clouds' heights and the snow line come when they come.
  function above(place, key) {
    loadCloudProfile(place).then(p => { if (latitudeLongitude === key) { profile = p; onState({ kind: 'weather' }); } }).catch(() => {});
    snowForecasts(place).then(s => { if (latitudeLongitude === key) { snow = s; onState({ kind: 'weather' }); } }).catch(() => {});
  }
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { renderer = createTerrainRenderer(canvas); if (surface) renderer.setMeshes(surface.meshes); wake(); });

  return {
    // Before the forecast is there: reads the landscape kept for the place, if
    // any, and compiles what draws it. That holds the page up, so it waits for
    // `shown`: the last picture on screen.
    prepare(place, shown) {
      const reading = kept(place);
      early = { key: place.join(), landscape: shown.then(() => reading) };
      early.landscape.then(old => { if (old) renderer ||= createTerrainRenderer(canvas); }).catch(() => { /* said by open */ });
    },
    get surface() { return surface; },
    // The landscape, once nothing of it is missing.
    get whole() { return whole ? surface : null; },
    // Builds the skyline from a place; `weatherForecast` is its forecast.
    async open(place, weatherForecast) {
      const ahead = early;
      this.close(); early = ahead;
      const mine = abort = new AbortController(), key = place.join();
      latitudeLongitude = key; forecast = weatherForecast;
      onState({ kind: 'building' });
      above(place, key);
      try {
        let old = await (early?.key === key ? early.landscape : kept(place));
        early = null;
        if (abort !== mine) return;
        if (old && !validMountainView({ surface: old.surface, labels: [] })) { old.forget(); old = null; }
        const data = old || await computeWalkingView({ online: true }, place, { signal: mine.signal });
        if (abort !== mine) { data.cancelCover?.(); return; }
        surface = data.surface; ground = surface.eye - 2;
        // One height for all directions, so that turning is only sideways.
        height = lookUp(surface.profile, openView(surface.profile));
        sky ||= createSky();
        renderer ||= createTerrainRenderer(canvas);
        renderer.setMeshes(surface.meshes);
        mine.signal.addEventListener('abort', () => data.cancelCover?.());
        onState({ kind: 'ready' });
        // The colours of the ground come after its shape.
        const cover = await data.cover;
        if (abort !== mine) return;
        if (cover) surface.metrics.landCover = cover.coverMetrics;
        if (cover?.cover) {
          surface.meshes.forEach((m, i) => { m.cover = cover.cover[i]; });
          renderer.setCover(cover.cover);
          onState({ kind: 'weather' });
        }
        if (!old && wholeLandscape(surface)) { whole = true; onState({ kind: 'whole' }); }
      } catch (error) {
        if (abort === mine) { failed = true; onState({ kind: 'error', message: error.message }); }
      }
    },
    // A newer forecast for the same place: the terrain stays (or, if it
    // failed, is tried again).
    refresh(place, next) {
      if (failed) return this.open(place, next);
      forecast = next; onState({ kind: 'weather' }); above(place, place.join());
    },
    // The large view: { date, W, H, az, scale, moving, show(canvas, info) };
    // moving: 'pan', 'time' or false.
    draw(request) { main = request; wake(); },
    // The small pictures, replacing those not yet drawn.
    pictures(list) { queue = list; wake(); },
    close() {
      abort?.abort(); abort = null; failed = whole = false; early = null; surface = forecast = profile = snow = lastAir = null; main = null; queue = []; job = null;
      cancelAnimationFrame(frame); frame = 0;
    },
  };
}

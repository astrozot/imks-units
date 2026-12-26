// The air the sky explorer (coelumui.js) draws with: what the user set, or the
// forecast of the place (weather.js) with its clouds, wind, sea, snow and ice,
// and the light pollution (skyglow.js).
import { atmosphereSettings, ATMOSPHERE_DEFAULTS } from './atmosphere.js';
import { observerOrigin } from './astro.js';
import { skyglowAt, SKYGLOW_YEAR } from './skyglow.js';
import { refractionSource, loadForecast, loadCloudProfile, loadSurfaceLayer, loadMarineForecast, cloudCoverGrid, snowForecasts, atmosphereFromForecast, cloudLayersSmooth, cloudDrift, coverAt, marineAt, forecastAt, loadSeasonTemperatures, snowLineFrom, cloudCoverPercent, WEATHER_ATTRIBUTION } from './weather.js';
import { seasonStart, lakeIceTable } from './lakeice.js';
import { esc } from './coelum.js';

export function createAir(ui) {
  const {
    layers, root,
  } = ui;
  let airPreferences = atmosphereSettings();
  try { airPreferences = atmosphereSettings(JSON.parse(localStorage.getItem('imks-coelum-atmosphere') || '{}')); } catch { /* private mode */ }
  layers.sky.atmosphereSettings = airPreferences;
  // The place's light pollution (skyglow.js), unless the user sets it: a
  // value set before this choice existed stays.
  let autoPollution = !airPreferences.lightPollution, glow = null, glowKey = '', glowReady = Promise.resolve();
  try { const saved = localStorage.getItem('imks-coelum-light-pollution'); if (saved) autoPollution = saved === 'auto'; } catch { /* private mode */ }
  const ensureGlow = () => {
    const p = autoPollution && observerOrigin(ui.place) === 'topocentric' ? ui.place : null, key = p ? `${p[0].toFixed(3)},${p[1].toFixed(3)}` : '';
    if (key === glowKey) return;
    glowKey = key; glow = null;
    if (p) glowReady = skyglowAt(p).then((g) => g || { outside: true }, (error) => ({ error: error.message })).then((g) => { if (glowKey === key && root.isConnected) { glow = g; ui.draw(); } });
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
    if (!airForecast || clearSky() || observerOrigin(ui.place) !== 'topocentric' || !surfaceLayer) return null;
    if (refractionMemo?.surface !== surfaceLayer || refractionMemo.profile !== cloudProfile) refractionMemo = { surface: surfaceLayer, profile: cloudProfile, source: refractionSource(surfaceLayer, cloudProfile) };
    return refractionMemo.source;
  };
  const ensureForecast = () => {
    const p = observerOrigin(ui.place) === 'topocentric' ? ui.place : null;
    const key = p ? `${p[0].toFixed(2)},${p[1].toFixed(2)},${Number.isFinite(p[2]) ? Math.round(p[2] / 10) : ''}` : '';
    if (key !== skyForecastKey) {
      skyForecastKey = key; skyForecast = null;
      if (p) loadForecast(p, { elevation: Number.isFinite(p[2]) ? p[2] : null }).then(f => { if (skyForecastKey === key) { skyForecast = f; ui.draw(); } })
        .catch(error => { if (skyForecastKey === key) { skyForecast = { error: error.message }; airControls(); } });
    }
    const cell = p ? `${p[0].toFixed(2)},${p[1].toFixed(2)}` : '';
    if (cell !== cloudKey) {
      cloudKey = cell; cloudProfile = null; cloudMemo = null;
      if (p) loadCloudProfile(p).then(f => { if (cloudKey === cell) { cloudProfile = f; ui.draw(); } }).catch(() => {});
    }
    const surface = p ? `${cell},${Number.isFinite(p[2]) ? Math.round(p[2] / 50) : 0}` : '';
    if (surface !== surfaceKey) {
      surfaceKey = surface; surfaceLayer = null;
      if (p) loadSurfaceLayer(p, Number.isFinite(p[2]) ? p[2] : 0).then(f => { if (surfaceKey === surface) { surfaceLayer = f; ui.draw(); } }).catch(() => {});
    }
    const coarse = p ? `${p[0].toFixed(1)},${p[1].toFixed(1)}` : '';
    if (coarse !== marineKey) {
      marineKey = coarse; marine = null;
      if (p) loadMarineForecast(p).then(m => { if (marineKey === coarse && m) { marine = m; ui.draw(); } }).catch(() => {});
    }
    if (coarse !== cloudGridKey) {
      cloudGridKey = coarse; cloudGrid = null;
      if (p) cloudCoverGrid(p).then(g => { if (cloudGridKey === coarse && g) { cloudGrid = g; cloudMemo = null; ui.draw(); } });
    }
    const area = p && ui.horizon === 'terrain' ? `${p[0].toFixed(1)},${p[1].toFixed(1)}` : '';
    if (area !== snowKey) {
      snowKey = area; snowSamples = null;
      if (area) snowForecasts(p).then(list => { if (snowKey === area) { snowSamples = list; ui.draw(); } }).catch(() => {});
    }
  };
  // Clear sky (atmosphere without clouds, with the forecast on): standard
  // clear air, its pressure following the elevation, with no fog, rain or
  // snow. Light pollution stays.
  const clearSky = () => !cloudsShown;
  const effectiveAir = () => withGlow(forecastOrSetAir());
  const forecastOrSetAir = () => {
    forecastAir = null;
    if (!airForecast || observerOrigin(ui.place) !== 'topocentric') return airPreferences;
    if (clearSky()) return forecastAir = atmosphereSettings({ ...ATMOSPHERE_DEFAULTS, lightPollution: airPreferences.lightPollution });
    ensureForecast();
    const a = skyForecast?.time && atmosphereFromForecast(skyForecast, Math.round(ui.t / 3600) * 3600e3);
    if (!a) return airPreferences;
    forecastAir = atmosphereSettings({ ...airPreferences, temperature: Math.round(a.temperature), humidity: Math.round(a.humidity / 5) * 5, pressure: a.pressure == null ? airPreferences.pressure : Math.round(a.pressure), aerosol: a.aerosol == null ? airPreferences.aerosol : Math.round(a.aerosol * 20) / 20, dust: Math.round((a.dust ?? 0) * 20) / 20 });
    return forecastAir;
  };
  // The forecast's cloud layers for the chart's hour, carried by the wind
  // minute by minute (cloudlayer.js draws them in Sky).
  const skyClouds = () => {
    if (!airForecast || !cloudsShown || observerOrigin(ui.place) !== 'topocentric' || (!cloudProfile && !skyForecast?.time)) return null;
    const minute = Math.round(ui.t / 60);
    if (cloudMemo?.minute !== minute || cloudMemo.profile !== cloudProfile || cloudMemo.forecast !== skyForecast || cloudMemo.grid !== cloudGrid) {
      const layersNow = cloudLayersSmooth(cloudProfile, skyForecast?.time ? skyForecast : null, ui.t * 1000, Number.isFinite(ui.place[2]) ? ui.place[2] : 0);
      cloudMemo = { minute, profile: cloudProfile, forecast: skyForecast, grid: cloudGrid, clouds: layersNow?.length ? { layers: layersNow, origin: ui.place, drift: cloudProfile ? cloudDrift(cloudProfile, ui.t * 1000) : null, cover: cloudGrid ? coverAt(cloudGrid, ui.t * 1000, ui.place) : null } : layersNow ? { layers: [] } : null };
    }
    return cloudMemo.clouds;
  };
  // The forecast's 10 m wind for the chart's hour (m/s, the direction it
  // blows from, gusts): how rough water is, where sheltered and how patchy.
  // The sea's swell and wind waves for the chart's hour (resolved waves).
  const skySea = () => airForecast && observerOrigin(ui.place) === 'topocentric' ? marineAt(marine, ui.t * 1000) : null;
  const skyWind = () => {
    if (!airForecast || observerOrigin(ui.place) !== 'topocentric' || !skyForecast?.time) return null;
    const f = forecastAt(skyForecast, ui.t * 1000);
    return f && Number.isFinite(f.wind) ? { speed: Math.round(f.wind / 3.6 * 4) / 4, direction: Number.isFinite(f.windDirection) ? Math.round(f.windDirection / 5) * 5 : null, gusts: Number.isFinite(f.gusts) ? Math.round(f.gusts / 3.6 * 2) / 2 : null } : null;
  };
  const CLOUD_NAMES = { cumulus: 'cumulus', cumulonimbus: 'cumulonimbus', stratocumulus: 'stratocumulus', stratus: 'stratus', nimbostratus: 'nimbostratus', altocumulus: 'altocumulus', altostratus: 'altostratus', cirrus: 'cirrus', cirrostratus: 'cirrostratus' };
  // Lake ice (lakeice.js) on the terrain: the season's temperatures at the
  // terrain's place (loaded when its season is first drawn), the table once
  // per day of the chart.
  let iceKey = '', iceHistory = null, iceMemo = null;
  const skyLakeIce = () => {
    const s = ui.horizon === 'terrain' ? ui.terrainSurface : null;
    if (!airForecast || !s || observerOrigin(ui.place) !== 'topocentric') return null;
    const date = ui.t * 1000, k = `${s.place[0].toFixed(2)},${s.place[1].toFixed(2)},${Math.round(s.pointGround / 10)},${seasonStart(date)}`;
    if (k !== iceKey) {
      iceKey = k; iceHistory = null; iceMemo = null;
      loadSeasonTemperatures(s.place, { elevation: s.pointGround, date }).then(h => { if (iceKey === k && h) { iceHistory = h; ui.draw(); } }).catch(() => {});
      return null;
    }
    if (!iceHistory) return null;
    const day = Math.floor(date / 864e5);
    if (iceMemo?.day !== day || iceMemo.history !== iceHistory) iceMemo = { day, history: iceHistory, table: lakeIceTable(iceHistory, day * 864e5) };
    return iceMemo.table;
  };
  const skySnow = () => {
    if (!airForecast || !snowSamples || ui.horizon !== 'terrain') return null;
    const hour = Math.round(ui.t / 3600);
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
    const glowNote = !autoPollution || observerOrigin(ui.place) !== 'topocentric' ? '' : !glow ? sentence('Loading the light pollution of the place…')
      : glow.error ? `${sentence(glow.error)}. ${sentence('The value below applies.')}` : glow.outside ? `${sentence('The place is outside the atlas (65° S to 75° N).')} ${sentence('The value below applies.')}`
        : `${sentence(`Night sky at the zenith here: about ${glow.brightness.toFixed(1)} mag/arcsec² (22.0 without artificial light).`)} ${atlas}, D. Lorenz (VIIRS, EOG).`;
    for (const el of root.querySelectorAll('[data-pollution-note]')) { el.innerHTML = glowNote; el.hidden = !glowNote; }
    const age = skyForecast?.fetched ? Math.round((Date.now() - skyForecast.fetched) / 60000) : null;
    const snowText = snow ? ` ${sentence(snow.snowy ? `Snow on the terrain above about ${Math.round(snow.line / 50) * 50} m.` : 'No snow on the terrain.')}` : '';
    const note = !airForecast ? '' : clearSky() && forecastAir ? sentence('Clear sky: standard clear air, with pressure from the elevation; no clouds, fog, rain or snow.') : forecastAir ? `${sentence(`Forecast for this place and hour, updated ${age < 90 ? `${age} min` : `${Math.round(age / 60)} h`} ago${skyForecast.stale ? ' (saved; may be outdated)' : ''}${skyForecast.nearby ? `, from a saved forecast ${skyForecast.nearby.km.toFixed(0)} km away` : ''}.`)}${cloudText}${snowText} ${sentence(`${WEATHER_ATTRIBUTION}.`)}`
      : skyForecast?.error ? `${sentence('No forecast:')} ${sentence(skyForecast.error)}. ${sentence('The values below apply.')}` : skyForecast?.time ? sentence('The chart’s time is outside the forecast (yesterday to 7 days ahead): the values below apply.') : observerOrigin(ui.place) === 'topocentric' ? sentence('Loading the forecast…') : '';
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
    saveAir(); ui.updateUI(true); ui.draw();
  });
  const choosePollution = (auto) => {
    autoPollution = auto;
    try { localStorage.setItem('imks-coelum-light-pollution', auto ? 'auto' : 'set'); } catch { /* private mode */ }
  };
  root.addEventListener('change', ev => {
    if (ev.target.matches('[data-pollution-auto]')) {
      // set by hand, it starts from the place's
      if (!ev.target.checked && Number.isFinite(glow?.level)) airPreferences = atmosphereSettings({ ...airPreferences, lightPollution: glow.level });
      choosePollution(ev.target.checked); saveAir(); ui.updateUI(true); ui.draw(); return;
    }
    if (!ev.target.matches('[data-atmosphere-forecast]')) return;
    airForecast = ev.target.checked;
    try { localStorage.setItem('imks-coelum-air-forecast', String(airForecast)); } catch { /* private mode */ }
    layers.sky.atmosphereSettings = effectiveAir(); airControls(); ui.updateUI(true); ui.draw();
  });
  return {
    ensureGlow, withGlow, showClouds, refractionWeather, clearSky, effectiveAir, skyClouds, skySea, skyWind, skyLakeIce, skySnow,
    airControls, saveAir, choosePollution,
    get airPreferences() { return airPreferences; }, set airPreferences(value) { airPreferences = value; },
    get glowReady() { return glowReady; },
    get airForecast() { return airForecast; },
    get cloudsShown() { return cloudsShown; },
    get skyForecast() { return skyForecast; },
  };
}

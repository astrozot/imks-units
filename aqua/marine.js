// Marine weather for a point: wind, gusts and weather (Open-Meteo forecast,
// best model for the place) with waves, swell, sea temperature and currents
// (Open-Meteo marine: Météo-France, DWD, ECMWF WAM, Copernicus Marine).
// Kept on the device per 0.05° for an hour; offline the last one is shown
// with its age.
const CACHE = 'aqua-weather', HOUR = 36e5, KEEP = 40;
const FORECAST = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'weather_code', 'precipitation', 'visibility', 'pressure_msl', 'temperature_2m'];
const SEA = ['wave_height', 'wave_direction', 'wave_period', 'wind_wave_height', 'swell_wave_height', 'swell_wave_direction', 'swell_wave_period', 'sea_surface_temperature', 'ocean_current_velocity', 'ocean_current_direction'];
export const SOURCE = 'Forecast: Open-Meteo (CC BY 4.0): wind from the best weather model for the place, waves and currents from Météo-France, DWD, ECMWF and Copernicus Marine. Wave and wind forecasts are averages over model cells; gusts and seas near the coast can be stronger.';

const round = v => Math.round(v * 20) / 20;
const key = (lat, lon) => new URL(`aqua-weather/${round(lat).toFixed(2)},${round(lon).toFixed(2)}`, location.href).href;

async function readCached(k) { try { const r = await (await caches.open(CACHE)).match(k); return r ? r.json() : null; } catch { return null; } }
async function store(k, value) {
  try {
    const cache = await caches.open(CACHE);
    await cache.put(k, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }));
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) await cache.delete(old);
  } catch { /* forecasts still show */ }
}

export async function loadMarine(lat, lon, { signal } = {}) {
  const k = key(lat, lon), cached = await readCached(k);
  if (cached && (Date.now() - cached.fetched < HOUR || !navigator.onLine)) return cached;
  if (!navigator.onLine) return null;
  const place = { latitude: round(lat).toFixed(2), longitude: round(lon).toFixed(2), timezone: 'GMT', timeformat: 'unixtime', forecast_days: '7' };
  const get = async url => { const r = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`Forecast HTTP ${r.status}`); return r.json(); };
  try {
    const [air, sea] = await Promise.all([
      get(`https://api.open-meteo.com/v1/forecast?${new URLSearchParams({ ...place, hourly: FORECAST.join(','), wind_speed_unit: 'kn' })}`),
      get(`https://marine-api.open-meteo.com/v1/marine?${new URLSearchParams({ ...place, hourly: SEA.join(','), cell_selection: 'sea' })}`).catch(() => null)]);
    const hours = air.hourly.time.map((t, i) => {
      const h = { time: t * 1000 };
      for (const f of FORECAST) h[f] = air.hourly[f]?.[i] ?? null;
      const j = sea?.hourly?.time?.indexOf(t) ?? -1;
      for (const f of SEA) h[f] = j >= 0 ? sea.hourly[f]?.[j] ?? null : null;
      return h;
    });
    const value = { fetched: Date.now(), lat, lon, sea: !!sea?.hourly?.wave_height?.some(v => v != null), hours };
    await store(k, value);
    return value;
  } catch (error) { if (signal?.aborted) throw error; return cached; }
}

// Beaufort force from knots; Douglas sea state from the significant wave height (m).
const BEAUFORT = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
export const beaufort = kn => kn == null ? null : BEAUFORT.findIndex(v => kn < v) < 0 ? 12 : BEAUFORT.findIndex(v => kn < v);
// [upper limit of the wave height (m), name] for Douglas codes 0–9.
const DOUGLAS = [[0, 'calm, glassy'], [0.1, 'calm, rippled'], [0.5, 'smooth'], [1.25, 'slight'], [2.5, 'moderate'], [4, 'rough'], [6, 'very rough'], [9, 'high'], [14, 'very high'], [Infinity, 'phenomenal']];
export const seaState = h => { if (h == null) return null; const code = DOUGLAS.findIndex(([upper]) => h <= upper); return { code, text: DOUGLAS[code][1] }; };
export const compass = deg => deg == null ? '' : ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
const WEATHER = { 0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'fog', 51: 'drizzle', 53: 'drizzle', 55: 'drizzle', 61: 'rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'snow', 73: 'snow', 75: 'snow', 80: 'showers', 81: 'showers', 82: 'heavy showers', 95: 'thunderstorm', 96: 'thunderstorm, hail', 99: 'thunderstorm, hail' };
export const weatherText = code => WEATHER[code] || '';
// Wind arrow pointing where the wind blows to.
const arrow = from => `<i class="arrow" style="transform:rotate(${(from + 180) % 360}deg)" aria-hidden="true">↑</i>`;

export function nearestHour(data, at = Date.now()) {
  if (!data?.hours?.length) return null;
  let best = data.hours[0];
  for (const h of data.hours) if (Math.abs(h.time - at) < Math.abs(best.time - at)) best = h;
  return Math.abs(best.time - at) <= 3 * HOUR ? best : null;
}
export function summary(h) {
  if (!h) return '';
  const parts = [];
  if (h.wind_speed_10m != null) parts.push(`Wind ${compass(h.wind_direction_10m)} ${Math.round(h.wind_speed_10m)} kn (F${beaufort(h.wind_speed_10m)})${h.wind_gusts_10m != null ? `, gusts ${Math.round(h.wind_gusts_10m)}` : ''}`);
  if (h.wave_height != null) parts.push(`sea ${h.wave_height.toFixed(1)} m ${seaState(h.wave_height).text}`);
  return parts.join(' · ');
}

// Fills a <details class="weather marine"> panel: now in the summary, and
// 3-hour steps for two days, then 6-hour steps.
export function marinePanel(root) {
  let token = 0;
  const now = root.querySelector('.wx-now'), list = root.querySelector('.wx-hours'), source = root.querySelector('.wx-source');
  const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const fmtDay = t => new Date(t).toLocaleDateString([], { weekday: 'short' });
  return {
    async show(lat, lon) {
      const mine = ++token;
      root.hidden = false; now.textContent = 'Marine forecast…'; list.replaceChildren(); source.textContent = '';
      let data = null;
      try { data = await loadMarine(lat, lon); } catch { data = null; }
      if (mine !== token) return;
      if (!data) { now.textContent = navigator.onLine ? 'Marine forecast unavailable' : 'No marine forecast saved for this place'; return; }
      const h = nearestHour(data);
      const age = Date.now() - data.fetched;
      now.innerHTML = '';
      const strong = document.createElement('b'); strong.textContent = summary(h) || 'No forecast for now';
      now.append(strong);
      if (h) {
        const extra = [];
        if (h.swell_wave_height != null && h.swell_wave_height >= 0.2) extra.push(`swell ${compass(h.swell_wave_direction)} ${h.swell_wave_height.toFixed(1)} m ${Math.round(h.swell_wave_period)} s`);
        if (h.sea_surface_temperature != null) extra.push(`water ${Math.round(h.sea_surface_temperature)} °C`);
        if (h.ocean_current_velocity != null && h.ocean_current_velocity >= 0.2) extra.push(`current ${(h.ocean_current_velocity / 1.852).toFixed(1)} kn to ${compass(h.ocean_current_direction)}`);
        if (h.visibility != null && h.visibility < 5000) extra.push(`visibility ${(h.visibility / 1852).toFixed(1)} M`);
        const w = weatherText(h.weather_code); if (w) extra.unshift(w);
        if (extra.length) { const small = document.createElement('small'); small.textContent = extra.join(' · '); now.append(small); }
      }
      if (!data.sea) { const small = document.createElement('small'); small.textContent = 'No wave model for this place (inland or a sheltered basin)'; now.append(small); }
      const start = Date.now() - HOUR;
      let lastDay = '';
      for (const hour of data.hours) {
        if (hour.time < start) continue;
        const ahead = hour.time - Date.now(), step = ahead < 48 * HOUR ? 3 : 6;
        if (new Date(hour.time).getUTCHours() % step) continue;
        const li = document.createElement('li'), day = fmtDay(hour.time);
        const wind = hour.wind_speed_10m != null ? `${arrow(hour.wind_direction_10m)}<b>${Math.round(hour.wind_speed_10m)}</b><small>${Math.round(hour.wind_gusts_10m ?? hour.wind_speed_10m)}</small>` : '–';
        const sea = hour.wave_height != null ? `${hour.wave_height.toFixed(1)} m` : '';
        li.innerHTML = `<span class="t">${day !== lastDay ? `<em>${day}</em>` : ''}${fmtTime(hour.time)}</span><span class="w">${wind}</span><span class="s">${sea}</span>`;
        li.title = summary(hour);
        lastDay = day;
        list.append(li);
      }
      source.textContent = `${SOURCE}${age > HOUR ? ` Updated ${Math.round(age / HOUR)} h ago.` : ''} Wind in knots (gusts small), significant wave height.`;
    },
    hide() { token++; root.hidden = true; },
  };
}

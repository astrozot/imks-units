// The forecast in a place's sheet: a one-line summary for now, and when
// opened, the days; tapping a day shows its hours (today: the next 24
// hours), one day at a time, every hour or every 3 hours (the switch in the
// strip's corner, remembered). Temperatures are the air's, with how warm it
// feels (apparent temperature) under them. Data from js/weather.js (shared
// with Coelum).
import { loadForecast, forecastAt, forecastHours, weatherKind, uvLevel, airLevel, pollutants, WEATHER_ATTRIBUTION, WEATHER_SOURCE_URL } from '../js/weather.js';

const HOUR = 3600e3;
const pad = n => String(n).padStart(2, '0');
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = deg => COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
const temp = v => v == null ? '–' : `${Math.round(v)}°`;
// Air temperature with the feels-like one under it, muted.
const temps = (t, f) => `<b>${t}<small class="wx-feels" title="Feels like">${f}</small></b>`;
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

// Small weather symbols (24×24), drawn in their own colours so they read
// on light and dark themes alike.
const SUN = '<circle cx="12" cy="12" r="4.2" fill="#f2b632" stroke="#f2b632"/><path stroke="#f2b632" d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>';
const MOON = '<path fill="#c9c27a" stroke="#c9c27a" d="M15.5 3.5a8.5 8.5 0 1 0 5 13.6A7 7 0 0 1 15.5 3.5Z"/>';
const SMALL_SUN = '<circle cx="8" cy="8" r="3.2" fill="#f2b632" stroke="#f2b632"/><path stroke="#f2b632" d="M8 1.6v1.3M1.6 8h1.3M3.5 3.5l.9.9M12.5 3.5l-.9.9"/>';
const SMALL_MOON = '<path fill="#c9c27a" stroke="#c9c27a" d="M9.5 2.5a5.5 5.5 0 1 0 3.2 8.8A4.5 4.5 0 0 1 9.5 2.5Z"/>';
// One cloud shape (top near y 5, bottom at 18), moved up by -y.
const CLOUD = (y = 0) => `<path fill="var(--wx-cloud)" stroke="var(--wx-cloud-edge)" stroke-width="1.2" d="M7 18h10.5a3.5 3.5 0 0 0 .3-7A5.2 5.2 0 0 0 7.8 10 4 4 0 0 0 7 18Z" transform="translate(0 ${y})"/>`;
const DROPS = '<path stroke="#3d8bd9" stroke-width="1.8" d="M9 19.5l-1 2.5M13 19.5l-1 2.5M17 19.5l-1 2.5"/>';
const DOTS = '<path stroke="#3d8bd9" stroke-width="2.2" d="M9 20.5v.1M13 21v.1M17 20.5v.1"/>';
const FLAKES = '<path stroke="#7fb2e5" stroke-width="1.6" d="M9 19.5v3M7.7 21h2.6M15 19.5v3M13.7 21h2.6"/>';
const SLEET = '<path stroke="#3d8bd9" stroke-width="1.8" d="M9 19.5l-1 2.5"/><path stroke="#7fb2e5" stroke-width="1.6" d="M15 19.5v3M13.7 21h2.6"/>';
const BOLT = '<path fill="#f2b632" stroke="#f2b632" stroke-width="1" d="M12.5 17.5l-2.5 3.2h2.2l-1 2.8 3.4-4h-2.2l1-2Z"/>';
const FOG = '<path stroke="var(--wx-cloud-edge)" stroke-width="1.8" d="M4 9h16M6 13h12M4 17h16"/>';
const SHAPES = {
  clear: day => day ? SUN : MOON,
  'mostly-clear': day => (day ? SUN : MOON) + '<g transform="translate(6 7) scale(.6)">' + CLOUD() + '</g>',
  'partly-cloudy': day => (day ? SMALL_SUN : SMALL_MOON) + CLOUD(-1),
  overcast: () => CLOUD(-2),
  fog: () => FOG,
  drizzle: () => CLOUD(-3.5) + DOTS,
  rain: () => CLOUD(-3.5) + DROPS,
  showers: day => (day ? SMALL_SUN : SMALL_MOON) + CLOUD(-3.5) + DROPS,
  sleet: () => CLOUD(-3.5) + SLEET,
  snow: () => CLOUD(-3.5) + FLAKES,
  thunder: () => CLOUD(-3.5) + BOLT,
  unknown: () => '',
};
export function weatherIcon(code, day = true) {
  const { kind, label } = weatherKind(code);
  return `<svg class="wx-icon" viewBox="0 0 24 24" role="img" aria-label="${label}">${SHAPES[kind](day)}</svg>`;
}

// UV index and air quality cells for the hour strips: a number on its band's
// colour (empty at night / without air data).
export function uvCell(uv) {
  const band = uvLevel(uv);
  return band && uv >= .5 ? `<span class="wx-uv" style="--c:${band.colour}" title="UV index ${Math.round(uv)}: ${band.label.toLowerCase()}">${Math.round(uv)}</span>` : '<span class="wx-uv"></span>';
}
export function airCell(w) {
  const band = airLevel(w?.aqi);
  if (!band) return '<span class="wx-aq"></span>';
  const main = pollutants(w).main;
  return `<span class="wx-aq" style="--c:${band.colour}" data-level="${band.level}" title="Air: ${band.label.toLowerCase()} (European index ${Math.round(w.aqi)}${main ? `, mostly ${main}` : ''})">${Math.round(w.aqi)}</span>`;
}
export const UV_AIR_LEGEND = '<span class="wx-uv" aria-hidden="true">UV</span><span class="wx-aq" aria-hidden="true">air</span>';
// One line on the air: the index band, the pollutant that sets it, and the
// main pollutants in µg/m³.
export function airLine(w) {
  const band = airLevel(w?.aqi);
  if (!band) return '';
  const { list, main } = pollutants(w);
  return `<b>Air ${band.label.toLowerCase()}</b> <span class="wx-dot" style="--c:${band.colour}"></span> European index ${Math.round(w.aqi)}${main ? `, set by ${main}` : ''}. ${list.map(p => `${p.label} ${p.value < 10 ? p.value.toFixed(1) : Math.round(p.value)}`).join(' · ')} µg/m³`;
}

// Days from the forecast: the most significant weather of the daytime hours,
// lowest and highest temperature, total precipitation and the strongest gust.
const SEVERITY = { unknown: 0, clear: 1, 'mostly-clear': 2, 'partly-cloudy': 3, overcast: 4, fog: 5, drizzle: 6, rain: 7, showers: 7, sleet: 8, snow: 8, thunder: 9 };
function days(forecast, from) {
  const out = new Map(), start = new Date(from); start.setHours(0, 0, 0, 0);
  forecast.time.forEach((t, i) => {
    const date = new Date(t * 1000); if (date < start) return;
    const k = date.toDateString();
    if (!out.has(k)) out.set(k, { date, min: Infinity, max: -Infinity, feelsMin: Infinity, feelsMax: -Infinity, precipitation: 0, gusts: 0, code: null, hours: 0, uv: null });
    const d = out.get(k), code = forecast.code[i], hour = date.getHours();
    d.hours++;
    if (forecast.temperature[i] != null) { d.min = Math.min(d.min, forecast.temperature[i]); d.max = Math.max(d.max, forecast.temperature[i]); }
    const a = forecast.apparent?.[i];
    if (a != null) { d.feelsMin = Math.min(d.feelsMin, a); d.feelsMax = Math.max(d.feelsMax, a); }
    d.precipitation += forecast.precipitation[i] || 0; d.gusts = Math.max(d.gusts, forecast.gusts[i] || 0);
    if (forecast.uv?.[i] != null) d.uv = Math.max(d.uv ?? 0, forecast.uv[i]);
    if (hour >= 8 && hour <= 18 && code != null && (d.code == null || SEVERITY[weatherKind(code).kind] > SEVERITY[weatherKind(d.code).kind])) d.code = code;
  });
  return [...out.values()].filter(d => d.hours >= 20);
}

// Three-hour steps from hourly rows: the first hour's temperatures, the most
// significant weather and the strongest wind of its three hours, and the
// precipitation of the three hours that follow (each hour's precipitation is
// that of the hour before it), with its highest chance.
function threeHourly(rows) {
  const out = [];
  for (let i = 0; i + 2 < rows.length; i += 3) {
    const hours = rows.slice(i, i + 3), after = rows.slice(i + 1, i + 4), most = (list, key) => list.reduce((m, r) => r[key] != null && (m == null || r[key] > m) ? r[key] : m, null);
    const code = hours.reduce((c, r) => r.code != null && (c == null || SEVERITY[weatherKind(r.code).kind] > SEVERITY[weatherKind(c).kind]) ? r.code : c, null);
    const air = hours.reduce((m, r) => r.aqi != null && (!m || r.aqi > m.aqi) ? r : m, null);
    out.push({ ...rows[i], ...(air && Object.fromEntries(Object.keys(air).filter(k => k.startsWith('aqi') || ['pm25', 'pm10', 'no2', 'o3', 'so2'].includes(k)).map(k => [k, air[k]]))),
      code, day: hours[1].day, wind: most(hours, 'wind'), gusts: most(hours, 'gusts'), uv: most(hours, 'uv'),
      precipitation: after.reduce((sum, r) => sum + (r.precipitation || 0), 0), precipitationProbability: most(after, 'precipitationProbability'),
      windDirection: hours[1].windDirection });
  }
  return out;
}

const STEP_KEY = 'terra:wx-step';
const savedStep = () => { try { return localStorage.getItem(STEP_KEY) === '3' ? 3 : 1; } catch { return 1; } };

const age = ms => ms < 90e3 ? 'just now' : ms < 90 * 60e3 ? `${Math.round(ms / 60e3)} min ago` : ms < 36 * HOUR ? `${Math.round(ms / HOUR)} h ago` : `${Math.round(ms / 86400e3)} days ago`;

// root: the <details> element. show(lat, lon, elevation promise) fills it.
export function weatherPanel(root) {
  const summary = root.querySelector('summary .wx-now'), list = root.querySelector('.wx-days'), source = root.querySelector('.wx-source'), air = root.querySelector('.wx-air');
  let job = 0, forecast = null, step = savedStep();
  const legend = () => `<li class="wx-legend"><button type="button" class="wx-step" aria-pressed="${step === 3}" title="Every hour or every 3 hours">${step}h</button><span class="wx-icon" aria-hidden="true"></span><b aria-hidden="true">°C<small>feels</small></b><span class="wx-rain" aria-hidden="true">mm<small>chance</small></span><span class="wx-wind" aria-hidden="true">km/h<small>gusts</small></span>${UV_AIR_LEGEND}</li>`;
  // A day's strip from `from` (today: from now, back to the start of its
  // 3-hour step).
  const rows = (f, from, hours) => {
    if (step === 1) return forecastHours(f, from, { hours });
    const start = new Date(from); start.setHours(start.getHours() - start.getHours() % 3, 0, 0, 0);
    return threeHourly(forecastHours(f, start, { hours: hours + 1 }));
  };
  const hourCells = (f, from, hours) => legend() + rows(f, from, hours).map((h, i) => {
    // Midnight inside a strip (today's next 24 hours) starts the next day.
    const d = new Date(h.time * 1000), first = i > 0 && d.getHours() === 0 ? ` data-day="${DAY.format(d)}"` : '';
    const rain = h.precipitation >= 0.1 ? `${h.precipitation < 10 ? h.precipitation.toFixed(1) : Math.round(h.precipitation)}` : '';
    const chance = h.precipitationProbability >= 20 ? `${h.precipitationProbability}%` : '';
    return `<li${first}><time>${pad(d.getHours())}</time>${weatherIcon(h.code, h.day !== 0)}${temps(temp(h.temperature), temp(h.apparent))}<span class="wx-rain">${rain}<small>${chance}</small></span><span class="wx-wind" title="Wind ${Math.round(h.wind)} km/h, gusts ${Math.round(h.gusts)} km/h, from ${compass(h.windDirection)}">${Math.round(h.wind)}<small>${Math.round(h.gusts)}</small></span>${uvCell(h.uv)}${airCell(h)}</li>`;
  }).join('');
  // Open one day's hours (closing the others); a second tap closes it.
  function toggleDay(item, open = item.querySelector('.wx-day').getAttribute('aria-expanded') !== 'true') {
    for (const other of list.querySelectorAll('.wx-day[aria-expanded="true"]')) {
      other.setAttribute('aria-expanded', 'false'); other.nextElementSibling.hidden = true;
    }
    if (!open || !forecast) return;
    const button = item.querySelector('.wx-day'), strip = button.nextElementSibling, today = item.dataset.today === 'true';
    if (!strip.childElementCount) strip.innerHTML = today ? hourCells(forecast, Date.now(), 24) : hourCells(forecast, Number(item.dataset.start), 24);
    button.setAttribute('aria-expanded', 'true'); strip.hidden = false; strip.scrollLeft = 0;
  }
  list.addEventListener('click', event => {
    if (event.target.closest('.wx-step')) {
      step = step === 1 ? 3 : 1;
      try { localStorage.setItem(STEP_KEY, String(step)); } catch { /* not remembered */ }
      const open = list.querySelector('.wx-day[aria-expanded="true"]')?.parentElement;
      for (const strip of list.querySelectorAll('.wx-hours')) strip.replaceChildren();
      if (open) toggleDay(open, true);
      return;
    }
    const item = event.target.closest('.wx-day')?.parentElement; if (item) toggleDay(item); });
  function render(f) {
    forecast = f;
    const now = Date.now(), w = forecastAt(f, now);
    if (!w) throw new Error('The saved forecast has expired');
    const { label } = weatherKind(w.code);
    const freezing = w.freezingLevel != null ? ` · 0 °C at ${Math.round(w.freezingLevel / 50) * 50} m` : '';
    const feels = w.apparent != null && Math.abs(w.apparent - w.temperature) >= 2 ? ` (feels ${temp(w.apparent)})` : '';
    const uv = uvLevel(w.uv), uvText = uv && w.uv >= .5 ? ` · UV ${Math.round(w.uv)}` : '', aq = airLevel(w.aqi), airText = aq ? ` · air ${aq.label.toLowerCase()}` : '';
    summary.innerHTML = `${weatherIcon(w.code, w.day !== 0)}<span><b>${label}, ${temp(w.temperature)}</b>${feels} · wind ${Math.round(w.wind ?? 0)} km/h${freezing}${uvText}${airText}</span>`;
    if (air) { air.innerHTML = airLine(w); air.hidden = !aq; }
    const todayKey = new Date(now).toDateString();
    list.innerHTML = days(f, now).map(d => {
      const today = d.date.toDateString() === todayKey, start = new Date(d.date); start.setHours(0, 0, 0, 0);
      return `<li data-start="${+start}" data-today="${today}"><button type="button" class="wx-day" aria-expanded="false"><span>${today ? 'Today' : `${DAY.format(d.date)} ${d.date.getDate()}`}</span>${weatherIcon(d.code, true)}${temps(`${temp(d.min)} / ${temp(d.max)}`, d.feelsMin <= d.feelsMax ? `${temp(d.feelsMin)} / ${temp(d.feelsMax)}` : '')}<span class="wx-rain">${d.precipitation >= 0.1 ? `${d.precipitation.toFixed(d.precipitation < 10 ? 1 : 0)} mm` : ''}</span><span class="wx-wind">${d.gusts >= 40 ? `gusts ${Math.round(d.gusts)}` : ''}</span>${d.uv >= 5.5 ? uvCell(d.uv) : '<span class="wx-uv"></span>'}</button><ol class="wx-hours" hidden aria-label="${today ? 'Next 24 hours' : `Hours of ${DAY.format(d.date)} ${d.date.getDate()}`}"></ol></li>`;
    }).join('');
    if (list.firstElementChild) toggleDay(list.firstElementChild, true);
    const near = f.nearby ? ` (from the saved area's forecast ${f.nearby.km < 1 ? 'here' : `${f.nearby.km.toFixed(0)} km away`}, adjusted for elevation)` : '';
    source.innerHTML = `Forecast for ${Math.round(f.elevation).toLocaleString()} m${near}, updated ${age(now - f.fetched)}${f.stale ? ' (may be outdated)' : ''}. Tap a day for its hours (today: the next 24), every hour or every 3 hours (the switch in the corner). Temperatures in the air, with how warm it feels (humidity, wind, sunshine) under them. Hours: precipitation in mm and its chance, wind and gusts in km/h, UV index (at this elevation), European air quality index (CAMS, 5 days, for the air near the valley floor: usually cleaner higher up, except ozone). <a href="${WEATHER_SOURCE_URL}" target="_blank" rel="noopener">${WEATHER_ATTRIBUTION}</a>.`;
    root.dataset.state = f.stale ? 'stale' : 'ready';
  }
  async function show(lat, lon, elevation) {
    const mine = ++job;
    root.hidden = false; root.dataset.state = 'loading'; forecast = null;
    summary.textContent = 'Loading the forecast…'; list.replaceChildren(); source.textContent = ''; if (air) air.hidden = true;
    try {
      const h = await elevation;
      const f = await loadForecast([lat, lon], { elevation: Number.isFinite(h) ? h : null });
      if (mine === job) render(f);
    } catch (error) {
      if (mine !== job) return;
      root.dataset.state = 'error'; summary.textContent = `No forecast: ${error.message}`;
    }
  }
  return { show, hide: () => { job++; root.hidden = true; } };
}

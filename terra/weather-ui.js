// The forecast in a place's sheet: a one-line summary for now, and when
// opened, the days; tapping a day shows its hours (today: the next 24
// hours), one day at a time. Data from js/weather.js (shared with Coelum).
import { loadForecast, forecastAt, forecastHours, weatherKind, WEATHER_ATTRIBUTION, WEATHER_SOURCE_URL } from '../js/weather.js';

const HOUR = 3600e3;
const pad = n => String(n).padStart(2, '0');
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = deg => COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
const temp = v => v == null ? '–' : `${Math.round(v)}°`;
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

// Small weather symbols (24×24), drawn in their own colours so they read
// on light and dark themes alike.
const SUN = '<circle cx="12" cy="12" r="4.2" fill="#f2b632" stroke="#f2b632"/><path stroke="#f2b632" d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>';
const MOON = '<path fill="#c9c27a" stroke="#c9c27a" d="M15.5 3.5a8.5 8.5 0 1 0 5 13.6A7 7 0 0 1 15.5 3.5Z"/>';
const SMALL_SUN = '<circle cx="8" cy="8" r="3.2" fill="#f2b632" stroke="#f2b632"/><path stroke="#f2b632" d="M8 1.6v1.3M1.6 8h1.3M3.5 3.5l.9.9M12.5 3.5l-.9.9"/>';
const SMALL_MOON = '<path fill="#c9c27a" stroke="#c9c27a" d="M9.5 2.5a5.5 5.5 0 1 0 3.2 8.8A4.5 4.5 0 0 1 9.5 2.5Z"/>';
const CLOUD = (y = 0) => `<path fill="var(--wx-cloud)" stroke="var(--wx-cloud-edge)" stroke-width="1.2" d="M7 ${18 + y}h10.5a3.5 3.5 0 0 0 .3-7A5.2 5.2 0 0 0 7.8 10 4 4 0 0 0 7 ${18 + y}Z" transform="translate(0 ${y})"/>`;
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
  drizzle: () => CLOUD(-4) + DOTS,
  rain: () => CLOUD(-4) + DROPS,
  showers: day => (day ? SMALL_SUN : SMALL_MOON) + CLOUD(-4) + DROPS,
  sleet: () => CLOUD(-4) + SLEET,
  snow: () => CLOUD(-4) + FLAKES,
  thunder: () => CLOUD(-4) + BOLT,
  unknown: () => '',
};
export function weatherIcon(code, day = true) {
  const { kind, label } = weatherKind(code);
  return `<svg class="wx-icon" viewBox="0 0 24 24" role="img" aria-label="${label}">${SHAPES[kind](day)}</svg>`;
}

// Days from the forecast: the most significant weather of the daytime hours,
// lowest and highest temperature, total precipitation and the strongest gust.
const SEVERITY = { unknown: 0, clear: 1, 'mostly-clear': 2, 'partly-cloudy': 3, overcast: 4, fog: 5, drizzle: 6, rain: 7, showers: 7, sleet: 8, snow: 8, thunder: 9 };
function days(forecast, from) {
  const out = new Map(), start = new Date(from); start.setHours(0, 0, 0, 0);
  forecast.time.forEach((t, i) => {
    const date = new Date(t * 1000); if (date < start) return;
    const k = date.toDateString();
    if (!out.has(k)) out.set(k, { date, min: Infinity, max: -Infinity, precipitation: 0, gusts: 0, code: null, hours: 0 });
    const d = out.get(k), code = forecast.code[i], hour = date.getHours();
    d.hours++;
    if (forecast.temperature[i] != null) { d.min = Math.min(d.min, forecast.temperature[i]); d.max = Math.max(d.max, forecast.temperature[i]); }
    d.precipitation += forecast.precipitation[i] || 0; d.gusts = Math.max(d.gusts, forecast.gusts[i] || 0);
    if (hour >= 8 && hour <= 18 && code != null && (d.code == null || SEVERITY[weatherKind(code).kind] > SEVERITY[weatherKind(d.code).kind])) d.code = code;
  });
  return [...out.values()].filter(d => d.hours >= 20);
}

const age = ms => ms < 90e3 ? 'just now' : ms < 90 * 60e3 ? `${Math.round(ms / 60e3)} min ago` : ms < 36 * HOUR ? `${Math.round(ms / HOUR)} h ago` : `${Math.round(ms / 86400e3)} days ago`;

// root: the <details> element. show(lat, lon, elevation promise) fills it.
export function weatherPanel(root) {
  const summary = root.querySelector('summary .wx-now'), list = root.querySelector('.wx-days'), source = root.querySelector('.wx-source');
  let job = 0, forecast = null;
  const LEGEND = '<li class="wx-legend" aria-hidden="true"><time>h</time><span class="wx-icon"></span><b>°C</b><span class="wx-rain">mm<small>chance</small></span><span class="wx-wind">km/h<small>gusts</small></span></li>';
  const hourCells = (f, from, hours) => LEGEND + forecastHours(f, from, { hours }).map((h, i) => {
    // Midnight inside a strip (today's next 24 hours) starts the next day.
    const d = new Date(h.time * 1000), first = i > 0 && d.getHours() === 0 ? ` data-day="${DAY.format(d)}"` : '';
    const rain = h.precipitation >= 0.1 ? `${h.precipitation < 10 ? h.precipitation.toFixed(1) : Math.round(h.precipitation)}` : '';
    const chance = h.precipitationProbability >= 20 ? `${h.precipitationProbability}%` : '';
    return `<li${first}><time>${pad(d.getHours())}</time>${weatherIcon(h.code, h.day !== 0)}<b>${temp(h.temperature)}</b><span class="wx-rain">${rain}<small>${chance}</small></span><span class="wx-wind" title="Wind ${Math.round(h.wind)} km/h, gusts ${Math.round(h.gusts)} km/h, from ${compass(h.windDirection)}">${Math.round(h.wind)}<small>${Math.round(h.gusts)}</small></span></li>`;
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
  list.addEventListener('click', event => { const item = event.target.closest('.wx-day')?.parentElement; if (item) toggleDay(item); });
  function render(f) {
    forecast = f;
    const now = Date.now(), w = forecastAt(f, now);
    if (!w) throw new Error('The saved forecast has expired');
    const { label } = weatherKind(w.code);
    const freezing = w.freezingLevel != null ? ` · 0 °C at ${Math.round(w.freezingLevel / 50) * 50} m` : '';
    summary.innerHTML = `${weatherIcon(w.code, w.day !== 0)}<span><b>${label}, ${temp(w.temperature)}</b> · wind ${Math.round(w.wind ?? 0)} km/h${freezing}</span>`;
    const todayKey = new Date(now).toDateString();
    list.innerHTML = days(f, now).map(d => {
      const today = d.date.toDateString() === todayKey, start = new Date(d.date); start.setHours(0, 0, 0, 0);
      return `<li data-start="${+start}" data-today="${today}"><button type="button" class="wx-day" aria-expanded="false"><span>${today ? 'Today' : `${DAY.format(d.date)} ${d.date.getDate()}`}</span>${weatherIcon(d.code, true)}<b>${temp(d.min)} / ${temp(d.max)}</b><span class="wx-rain">${d.precipitation >= 0.1 ? `${d.precipitation.toFixed(d.precipitation < 10 ? 1 : 0)} mm` : ''}</span><span class="wx-wind">${d.gusts >= 40 ? `gusts ${Math.round(d.gusts)}` : ''}</span></button><ol class="wx-hours" hidden aria-label="${today ? 'Next 24 hours' : `Hours of ${DAY.format(d.date)} ${d.date.getDate()}`}"></ol></li>`;
    }).join('');
    if (list.firstElementChild) toggleDay(list.firstElementChild, true);
    const near = f.nearby ? ` (from the saved area's forecast ${f.nearby.km < 1 ? 'here' : `${f.nearby.km.toFixed(0)} km away`}, adjusted for elevation)` : '';
    source.innerHTML = `Forecast for ${Math.round(f.elevation).toLocaleString()} m${near}, updated ${age(now - f.fetched)}${f.stale ? ' (may be outdated)' : ''}. Tap a day for its hours (today: the next 24). Hours: precipitation in mm and its chance, wind and gusts in km/h. <a href="${WEATHER_SOURCE_URL}" target="_blank" rel="noopener">${WEATHER_ATTRIBUTION}</a>.`;
    root.dataset.state = f.stale ? 'stale' : 'ready';
  }
  async function show(lat, lon, elevation) {
    const mine = ++job;
    root.hidden = false; root.dataset.state = 'loading'; forecast = null;
    summary.textContent = 'Loading the forecast…'; list.replaceChildren(); source.textContent = '';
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

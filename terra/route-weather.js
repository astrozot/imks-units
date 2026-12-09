// The weather along a planned route: for a start time, where you are when
// (the route's modelled times), the forecast there and then (each point at
// its own elevation), what to watch out for, and the best start in the next
// days. The evaluation is pure (tested in Node); weatherPanel-like UI below.
import { loadPointsForecast, forecastAt, weatherKind, WEATHER_ATTRIBUTION, WEATHER_SOURCE_URL } from '../js/weather.js';
import { sunPosition } from './sun.js';
import { weatherIcon } from './weather-ui.js';

const HOUR = 3600e3, MAX_POINTS = 25;
const pad = n => String(n).padStart(2, '0');
const clock = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const km = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km`;
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

// Points to forecast: about every 1/20 of the route (at least 1.5 km apart),
// the ends and the highest point, at most MAX_POINTS. Each: { at, t, lat,
// lon, ele }.
export function routePoints(samples) {
  if (!samples?.length) return [];
  const length = samples.at(-1).at, step = Math.max(1500, length / 20), picked = new Set([0, samples.length - 1]);
  let next = step, top = 0;
  samples.forEach((s, i) => {
    if (s.at >= next) { picked.add(i); next += step; }
    if (Number.isFinite(s.ele) && (!Number.isFinite(samples[top].ele) || s.ele > samples[top].ele)) top = i;
  });
  picked.add(top);
  let list = [...picked].sort((a, b) => a - b);
  while (list.length > MAX_POINTS) list = list.filter((_, k) => k % 2 === 0 || k === list.length - 1 || list[k] === top);
  return list.map(i => ({ at: samples[i].at, t: samples[i].t ?? 0, lat: samples[i].lat, lon: samples[i].lon, ele: Number.isFinite(samples[i].ele) ? samples[i].ele : null }));
}

// Hazards at one point's weather (w: forecastAt) for a mode, with the Sun's
// altitude there and then. Each: [key, severity 1–3].
export function hazardsOf(w, { mode = 'hike', ele = null, sunAlt = 30 } = {}) {
  const out = [];
  if (!w) return out;
  const kind = weatherKind(w.code).kind, rain = w.precipitation ?? 0, temp = w.temperature ?? 10;
  if (kind === 'thunder' || ((w.cape ?? 0) >= 800 && (w.precipitationProbability ?? 0) >= 30)) out.push(['thunder', 3]);
  if (rain >= .3) {
    const snow = kind === 'snow' || temp <= 1;
    out.push([snow ? 'snow' : 'rain', rain >= 2.5 ? 3 : 2]);
    if (temp <= 0 && !snow) out.push(['ice', 3]);
  }
  const gust = w.gusts ?? 0, strong = mode === 'bike' ? 45 : 60, notable = mode === 'bike' ? 30 : 45;
  if (gust >= strong) out.push(['wind', 3]); else if (gust >= notable) out.push(['wind', 1]);
  if (kind === 'fog' || (w.visibility != null && w.visibility < 1000)) out.push(['fog', 1]);
  if (temp <= -5) out.push(['cold', temp <= -12 ? 2 : 1]);
  if (temp >= 30 && mode !== 'car') out.push(['heat', temp >= 34 ? 2 : 1]);
  if (Number.isFinite(ele) && w.freezingLevel != null && w.freezingLevel < ele && rain >= .3) out.push(['freezing', 2]);
  if (sunAlt < -6) out.push(['dark', 2]);
  return out;
}
const HAZARD_TEXT = {
  thunder: 'Thunderstorms possible', rain: 'Rain', snow: 'Snow', ice: 'Freezing rain', wind: 'Strong gusts',
  fog: 'Fog', cold: 'Very cold', heat: 'Very hot', freezing: 'Below the freezing level, with precipitation', dark: 'After dark',
};

// The route's weather for a start (ms): per point, arrival time, weather and
// hazards; warnings grouped by hazard (from where to where); null points are
// beyond the forecast.
export function evaluateRoute(points, forecasts, start, { mode = 'hike' } = {}) {
  const rows = points.map((p, k) => {
    const time = start + p.t * 1000, f = forecasts[k], w = f ? forecastAt(f, time) : null;
    const sunAlt = sunPosition(new Date(time), p.lat, p.lon).alt;
    return { ...p, time, w, sunAlt, hazards: hazardsOf(w, { mode, ele: p.ele, sunAlt }) };
  });
  const warnings = [];
  for (const key of Object.keys(HAZARD_TEXT)) {
    const hit = rows.filter(r => r.hazards.some(([k]) => k === key));
    if (!hit.length) continue;
    const severity = Math.max(...hit.map(r => r.hazards.find(([k]) => k === key)[1]));
    const first = hit[0], last = hit.at(-1);
    const where = hit.length === rows.length ? 'all along the route' : first === last ? `at ${clock(first.time)} (${km(first.at)}${Number.isFinite(first.ele) ? `, ${Math.round(first.ele)} m` : ''})` : `from ${clock(first.time)} to ${clock(last.time)} (${km(first.at)}–${km(last.at)})`;
    const detail = key === 'wind' ? `, up to ${Math.round(Math.max(...hit.map(r => r.w.gusts)))} km/h` : key === 'rain' || key === 'snow' ? `, up to ${Math.max(...hit.map(r => r.w.precipitation)).toFixed(1)} mm/h` : key === 'cold' || key === 'heat' ? `, ${Math.round(key === 'cold' ? Math.min(...hit.map(r => r.w.temperature)) : Math.max(...hit.map(r => r.w.temperature)))} °C` : '';
    warnings.push({ key, severity, text: `${HAZARD_TEXT[key]} ${where}${detail}` });
  }
  warnings.sort((a, b) => b.severity - a.severity);
  const known = rows.filter(r => r.w);
  const score = rows.reduce((s, r) => s + (r.w ? r.hazards.reduce((t, [, v]) => t + v * v, 0) : 1), 0) / Math.max(1, rows.length);
  return { rows, warnings, known: known.length, score };
}

// A one-line summary: the worst warning, else dry with the temperature range
// and the strongest gust.
export function routeSummary(result) {
  if (!result.known) return 'No forecast for this time';
  if (result.warnings.length) return result.warnings[0].text;
  const ws = result.rows.filter(r => r.w).map(r => r.w);
  const lo = Math.round(Math.min(...ws.map(w => w.temperature))), hi = Math.round(Math.max(...ws.map(w => w.temperature))), gust = Math.round(Math.max(...ws.map(w => w.gusts ?? 0)));
  return `Dry · ${lo === hi ? `${lo}` : `${lo} to ${hi}`} °C · gusts up to ${gust} km/h`;
}

// The best start in the next `days` days: whole hours from 5:00 to 20:00 in
// the future, finishing before dark if possible; the lowest score (hazards
// weighted by severity), then the nearest to 8:00, then the earliest.
export function bestStart(points, forecasts, { mode = 'hike', days = 7, now = Date.now() } = {}) {
  let best = null;
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  for (let d = 0; d < days; d++) for (let h = 5; h <= 20; h++) {
    const date = new Date(day0); date.setDate(date.getDate() + d); date.setHours(h, 0, 0, 0);
    const start = +date;
    if (start < now) continue;
    const result = evaluateRoute(points, forecasts, start, { mode });
    if (result.known < points.length) continue;
    const rank = result.score + Math.abs(h - 8) * 0.01 + d * 0.001;
    if (!best || rank < best.rank) best = { start, rank, result };
  }
  return best;
}

// --- UI ---------------------------------------------------------------------------
// The Weather section of the route sheet. update(profile, mode) when the route
// changes; band(at) / readout(at) for the elevation chart; onChange redraws it.
export function routeWeather(root, { onChange = () => {} } = {}) {
  const summary = root.querySelector('summary .wx-now'), days = root.querySelector('.rw-days'), timeInput = root.querySelector('.rw-time');
  const strip = root.querySelector('.rw-strip'), list = root.querySelector('.rw-warnings'), bestLine = root.querySelector('.rw-best'), source = root.querySelector('.wx-source');
  let profile = null, mode = 'hike', points = [], forecasts = null, result = null, job = 0, day = 0;
  const now = new Date();
  timeInput.value = `${pad(Math.min(20, now.getHours() + 1))}:00`;
  const startMs = () => { const [h, m] = timeInput.value.split(':').map(Number), d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + day); d.setHours(h || 0, m || 0, 0, 0); return +d; };
  const renderDays = () => {
    days.replaceChildren(...Array.from({ length: 7 }, (_, k) => {
      const d = new Date(); d.setDate(d.getDate() + k);
      const b = document.createElement('button'); b.type = 'button'; b.dataset.day = String(k);
      b.textContent = k ? `${DAY.format(d)} ${d.getDate()}` : 'Today'; b.setAttribute('aria-pressed', String(k === day));
      return b;
    }));
  };
  days.onclick = e => { const b = e.target.closest('button[data-day]'); if (!b) return; day = Number(b.dataset.day); renderDays(); evaluate(); };
  timeInput.onchange = () => evaluate();
  function evaluate() {
    if (!forecasts || !points.length) return;
    result = evaluateRoute(points, forecasts, startMs(), { mode });
    const worst = result.warnings[0]?.severity ?? 0;
    root.dataset.level = String(worst);
    summary.innerHTML = `${weatherIcon(result.rows.find(r => r.w)?.w.code ?? 0, true)}<span>${worst >= 2 ? '<b>⚠ </b>' : ''}${routeSummary(result)}</span>`;
    const legend = '<li class="wx-legend" aria-hidden="true"><time>at</time><span class="wx-icon"></span><b>°C</b><span class="wx-rain">mm<small>chance</small></span><span class="wx-wind">km/h<small>gusts</small></span><small>km</small></li>';
    strip.innerHTML = legend + result.rows.map(r => {
      if (!r.w) return `<li class="rw-none"><time>${clock(r.time)}</time><span class="wx-icon"></span><b>–</b><span class="wx-rain"></span><span class="wx-wind"></span><small>${(r.at / 1000).toFixed(1)}</small></li>`;
      const rain = r.w.precipitation >= .1 ? r.w.precipitation.toFixed(1) : '', chance = r.w.precipitationProbability >= 20 ? `${r.w.precipitationProbability}%` : '';
      const level = Math.max(0, ...r.hazards.map(([, v]) => v));
      return `<li data-level="${level}" title="${r.hazards.map(([k]) => HAZARD_TEXT[k]).join(', ')}"><time>${clock(r.time)}</time>${weatherIcon(r.w.code, r.sunAlt > -1)}<b>${Math.round(r.w.temperature)}°</b><span class="wx-rain">${rain}<small>${chance}</small></span><span class="wx-wind">${Math.round(r.w.wind)}<small>${Math.round(r.w.gusts)}</small></span><small>${(r.at / 1000).toFixed(1)}</small></li>`;
    }).join('');
    list.innerHTML = result.warnings.map(w => `<li data-level="${w.severity}">${w.text}.</li>`).join('');
    list.hidden = !result.warnings.length;
    const best = bestStart(points, forecasts, { mode });
    if (best && Math.abs(best.start - startMs()) >= HOUR / 2 && best.result.score < result.score - .05) {
      const d = new Date(best.start), offset = Math.round((new Date(best.start).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
      bestLine.innerHTML = `Better: start ${offset ? `${DAY.format(d)} ${d.getDate()}` : 'today'} at ${clock(best.start)} — ${routeSummary(best.result).replace(/^./, c => c.toLowerCase())}. <button type="button" class="rw-use">Use</button>`;
      bestLine.querySelector('.rw-use').onclick = () => { day = offset; timeInput.value = clock(best.start); renderDays(); evaluate(); };
    } else bestLine.textContent = best ? 'This start is as good as any in the next 7 days.' : '';
    const fetched = forecasts.find(Boolean)?.fetched, nearby = forecasts.some(f => f?.nearby);
    source.innerHTML = `Forecast at ${result.rows.length} points along the route, each at its own elevation and time of arrival${nearby ? ' (offline: from saved areas, adjusted for elevation)' : ''}${fetched ? `, updated ${Math.max(1, Math.round((Date.now() - fetched) / 60000))} min ago` : ''}. The best start avoids storms, rain, strong gusts and the dark, and prefers mornings. <a href="${WEATHER_SOURCE_URL}" target="_blank" rel="noopener">${WEATHER_ATTRIBUTION}</a>.`;
    onChange();
  }
  async function update(next, nextMode) {
    profile = next; mode = nextMode;
    const mine = ++job;
    const fresh = profile?.samples?.length ? routePoints(profile.samples) : [];
    if (!fresh.length) { root.hidden = true; points = []; forecasts = null; result = null; onChange(); return; }
    root.hidden = false; renderDays();
    const same = fresh.length === points.length && fresh.every((p, k) => p.lat === points[k].lat && p.lon === points[k].lon && p.ele === points[k].ele);
    points = fresh;
    if (same && forecasts) { evaluate(); return; }
    forecasts = null; result = null; summary.textContent = 'Loading the forecast along the route…'; strip.replaceChildren(); list.replaceChildren(); bestLine.textContent = '';
    onChange();
    try {
      const got = await loadPointsForecast(points);
      if (mine !== job) return;
      if (!got.some(Boolean)) throw new Error('No forecast saved for this route (offline)');
      forecasts = got; evaluate();
    } catch (error) {
      if (mine === job) summary.textContent = `No forecast: ${error.message}`;
    }
  }
  // The chart's weather band: a colour for the conditions at a distance.
  const COLORS = { thunder: '#8e44ad', rain: '#3d8bd9', snow: '#9cc4ef', ice: '#3d8bd9', fog: '#9aa3a9', dark: '#34495e' };
  const rowAt = at => { if (!result) return null; let best = null; for (const r of result.rows) if (!best || Math.abs(r.at - at) < Math.abs(best.at - at)) best = r; return best; };
  function band(at) {
    const r = rowAt(at);
    if (!r?.w) return null;
    const top = r.hazards.slice().sort((a, b) => b[1] - a[1])[0];
    if (top && COLORS[top[0]]) return COLORS[top[0]];
    const kind = weatherKind(r.w.code).kind;
    return kind === 'clear' || kind === 'mostly-clear' ? '#f2c94c' : kind === 'partly-cloudy' ? '#d9d2a6' : '#b8bfc4';
  }
  function readout(at) {
    if (!result || !profile) return '';
    // Interpolated arrival time here; the nearest point's weather.
    const r = rowAt(at); if (!r?.w) return '';
    return ` · ${clock(r.time)} · ${Math.round(r.w.temperature)} °C, ${weatherKind(r.w.code).label.toLowerCase()}`;
  }
  return { update, band, readout, hide: () => { job++; root.hidden = true; } };
}

// The weather along a planned route: for a start time, where you are when
// (the route's modelled times), the forecast there and then (each point at
// its own elevation), what to watch out for, and the best start in the next
// days. The evaluation is pure (tested in Node); weatherPanel-like UI below.
import { loadPointsForecast, forecastAt, weatherKind, feelsLike, uvLevel, airLevel, pollutants, WEATHER_ATTRIBUTION, WEATHER_SOURCE_URL } from '../js/weather.js';
import { sunPosition } from './sun.js';
import { weatherIcon, uvCell, airCell, UV_AIR_LEGEND } from './weather-ui.js';
import { t, getLanguage, getLocale } from '../js/i18n.js';

const HOUR = 3600e3, MAX_POINTS = 25;
const pad = n => String(n).padStart(2, '0');
const clock = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const km = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km`;
const weekday = d => d.toLocaleDateString(getLocale(), { weekday: 'short' });
// A weather word inside a sentence: lower case, except German nouns.
const inSentence = word => getLanguage() === 'de' ? word : word.charAt(0).toLowerCase() + word.slice(1);
// A sky's name translated ('Clear' alone is the Clear button's word).
const skyName = label => getLanguage() === 'en' ? label : t(label === 'Clear' ? 'Clear sky' : label);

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

// Riding speed (km/h) added to the wind for a cyclist's wind chill: a
// typical mountain-ride average (descents are faster and colder still).
export const BIKE_AIRFLOW = 20;
// How hot or cold it feels at a point (°C), for a mode: the forecast's
// apparent temperature; on a bike, the wind chill with the riding airflow.
export const feels = (w, mode = 'hike') => feelsLike(w, { airflow: mode === 'bike' ? BIKE_AIRFLOW : 0 });

// Hazards at one point's weather (w: forecastAt) for a mode, with the Sun's
// altitude there and then. Each: [key, severity 1–3].
// Heat and cold go by the feels-like temperature (not for cars): heat from
// 31 °C (exertion in the sun: drink, shade, start early), 36 °C (heat
// exhaustion likely) and 41 °C (heat stroke risk); cold from −10 °C,
// −20 °C and −28 °C (Environment Canada: frostbite on bare skin within
// 30 minutes, then minutes). UV from index 8 (very high), or 6 on snow,
// which reflects most of it back; air from the EEA's 'poor' (60) and 'very
// poor' (80), when strenuous exercise outdoors should be reduced.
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
  if (mode !== 'car') {
    const f = feels(w, mode) ?? temp;
    if (f <= -10) out.push(['cold', f <= -28 ? 3 : f <= -20 ? 2 : 1]);
    if (f >= 31) out.push(['heat', f >= 41 ? 3 : f >= 36 ? 2 : 1]);
    const uv = w.uv ?? 0, snow = (w.snowDepth ?? 0) >= .05;
    if (uv >= 7.5 || (snow && uv >= 5.5)) out.push(['uv', uv >= 10.5 ? 2 : 1]);
    if (w.aqi != null && w.aqi >= 60) out.push(['air', w.aqi >= 80 ? 2 : 1]);
  }
  if (Number.isFinite(ele) && w.freezingLevel != null && w.freezingLevel < ele && rain >= .3) out.push(['freezing', 2]);
  if (sunAlt < -6) out.push(['dark', 2]);
  return out;
}
export const HAZARD_TEXT = {
  thunder: 'Thunderstorms possible', rain: 'Rain', snow: 'Snow', ice: 'Freezing rain', wind: 'Strong gusts',
  fog: 'Fog', cold: 'Very cold', heat: 'Very hot', uv: 'Very high UV', air: 'Poor air quality', freezing: 'Below the freezing level, with precipitation', dark: 'After dark',
};

// The route's weather for a start (ms): per point, arrival time, weather and
// hazards; warnings grouped by hazard (from where to where); null points are
// beyond the forecast. `extra(start)`: a score to add for other hazards
// along the route (the avalanche assessment), 0 when there are none.
export function evaluateRoute(points, forecasts, start, { mode = 'hike', extra = null } = {}) {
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
    const where = t(hit.length === rows.length ? 'all along the route' : first === last ? `at ${clock(first.time)} (${km(first.at)}${Number.isFinite(first.ele) ? `, ${Math.round(first.ele)} m` : ''})` : `from ${clock(first.time)} to ${clock(last.time)} (${km(first.at)}–${km(last.at)})`);
    const detail = hazardDetail(key, hit, mode);
    warnings.push({ key, severity, text: `${t(HAZARD_TEXT[key])} ${where}${detail ? `, ${detail}` : ''}` });
  }
  warnings.sort((a, b) => b.severity - a.severity);
  const known = rows.filter(r => r.w);
  const score = rows.reduce((s, r) => s + (r.w ? r.hazards.reduce((t, [, v]) => t + v * v, 0) : 1), 0) / Math.max(1, rows.length) + (extra?.(start) ?? 0);
  return { rows, warnings, known: known.length, score };
}

function hazardDetail(key, hit, mode) {
  const most = (f, pick = Math.max) => pick(...hit.map(r => f(r.w)));
  if (key === 'wind') return t(`up to ${Math.round(most(w => w.gusts))} km/h`);
  if (key === 'rain' || key === 'snow') return t(`up to ${most(w => w.precipitation).toFixed(1)} mm/h`);
  if (key === 'cold' || key === 'heat') {
    const pick = key === 'cold' ? Math.min : Math.max, f = Math.round(most(w => feels(w, mode) ?? w.temperature, pick)), air = Math.round(most(w => w.temperature, pick));
    return f === air ? `${air} °C` : t(`feels like ${f} °C (air ${air} °C${mode === 'bike' && key === 'cold' ? ', with the riding wind' : ''})`);
  }
  if (key === 'uv') return t(`index ${Math.round(most(w => w.uv))}${hit.some(r => (r.w.snowDepth ?? 0) >= .05) ? ', more on snow' : ''}`);
  if (key === 'air') {
    const worst = hit.reduce((a, r) => (r.w.aqi ?? 0) > (a.w.aqi ?? 0) ? r : a), main = pollutants(worst.w).main;
    return `${inSentence(t(airLevel(worst.w.aqi).label))} (${t(`index ${Math.round(worst.w.aqi)}`)}${main ? `, ${main}` : ''})`;
  }
  return '';
}

// A one-line summary: the worst warning, else dry with the temperature range
// and the strongest gust.
export function routeSummary(result) {
  if (!result.known) return t('No forecast for this time');
  if (result.warnings.length) return result.warnings[0].text;
  const ws = result.rows.filter(r => r.w).map(r => r.w);
  const lo = Math.round(Math.min(...ws.map(w => w.temperature))), hi = Math.round(Math.max(...ws.map(w => w.temperature))), gust = Math.round(Math.max(...ws.map(w => w.gusts ?? 0)));
  return [t('Dry'), lo === hi ? `${lo} °C` : t(`${lo} to ${hi} °C`), t(`gusts up to ${gust} km/h`)].join(' · ');
}

// The best start in the next `days` days: whole hours from 5:00 to 20:00 in
// the future, finishing before dark if possible; the lowest score (hazards
// weighted by severity), then the nearest to 8:00, then the earliest.
export function bestStart(points, forecasts, { mode = 'hike', days = 7, now = Date.now(), extra = null } = {}) {
  let best = null;
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  for (let d = 0; d < days; d++) for (let h = 5; h <= 20; h++) {
    const date = new Date(day0); date.setDate(date.getDate() + d); date.setHours(h, 0, 0, 0);
    const start = +date;
    if (start < now) continue;
    const result = evaluateRoute(points, forecasts, start, { mode, extra });
    if (result.known < points.length) continue;
    const rank = result.score + Math.abs(h - 8) * 0.01 + d * 0.001;
    if (!best || rank < best.rank) best = { start, rank, result };
  }
  return best;
}

// The route's score for a start (as evaluateRoute's, without the warnings);
// null when some point is beyond the forecast.
export function startScore(points, forecasts, start, { mode = 'hike', extra = null } = {}) {
  let sum = 0;
  for (let k = 0; k < points.length; k++) {
    const p = points[k], time = start + p.t * 1000, w = forecasts[k] ? forecastAt(forecasts[k], time) : null;
    if (!w) return null;
    sum += hazardsOf(w, { mode, ele: p.ele, sunAlt: sunPosition(new Date(time), p.lat, p.lon).alt }).reduce((t, [, v]) => t + v * v, 0);
  }
  return sum / Math.max(1, points.length) + (extra?.(start) ?? 0);
}
export const goodness = score => score == null ? 'none' : score < .3 ? 'good' : score < 1.5 ? 'fair' : score < 4 ? 'poor' : 'bad';
export const lightOf = alt => alt >= -.833 ? 'day' : alt >= -6 ? 'civil' : alt >= -12 ? 'nautical' : alt >= -18 ? 'astro' : 'night';

// One day of the timeline (dayStart: local midnight, ms): the daylight at the
// start of the route every 15 minutes, the goodness of starting every 30
// minutes, and the weather at the route's highest point every 3 hours. Each
// entry has its fraction of the day `from`–`to` (days of 23 or 25 hours too).
export function dayOverview(points, forecasts, dayStart, { mode = 'hike', extra = null } = {}) {
  const end = new Date(dayStart); end.setDate(end.getDate() + 1);
  const length = +end - dayStart, frac = t => (t - dayStart) / length, p0 = points[0];
  const slots = step => Array.from({ length: Math.ceil(length / step) }, (_, i) => dayStart + i * step);
  const light = p0 ? slots(HOUR / 4).map(t => ({ from: frac(t), to: frac(Math.min(+end, t + HOUR / 4)), light: lightOf(sunPosition(new Date(t + HOUR / 8), p0.lat, p0.lon).alt) })) : [];
  const good = forecasts ? slots(HOUR / 2).map(t => ({ from: frac(t), to: frac(Math.min(+end, t + HOUR / 2)), start: t, score: startScore(points, forecasts, t, { mode, extra }) })) : [];
  let top = -1;
  points.forEach((p, k) => { if (forecasts?.[k] && (top < 0 || (p.ele ?? -1e9) > (points[top].ele ?? -1e9))) top = k; });
  const icons = top < 0 ? [] : slots(3 * HOUR).map(t => {
    const mid = t + 1.5 * HOUR, w = forecastAt(forecasts[top], mid);
    return w ? { at: frac(mid), code: w.code, day: sunPosition(new Date(mid), points[top].lat, points[top].lon).alt > -1 } : null;
  }).filter(Boolean);
  return { light, good, icons, length };
}

// --- UI ---------------------------------------------------------------------------
// The Weather section of the route sheet. update(profile, mode) when the route
// changes; band(at) / readout(at) for the elevation chart; onChange redraws it.
// extra(start): a score for other hazards (avalanches) added to each start's;
// onStart(ms) when the start changes; refresh() when extra's answers change;
// conditionsAt(at, time): the forecast at the route point nearest to `at`.
export function routeWeather(root, { onChange = () => {}, extra = null, onStart = () => {}, onForecast = () => {} } = {}) {
  const summary = root.querySelector('summary .wx-now'), timeline = root.querySelector('.rw-timeline'), timeOut = root.querySelector('.rw-time'), endOut = root.querySelector('.rw-end');
  const strip = root.querySelector('.rw-strip'), list = root.querySelector('.rw-warnings'), bestLine = root.querySelector('.rw-best'), source = root.querySelector('.wx-source');
  let profile = null, mode = 'hike', points = [], forecasts = null, result = null, job = 0;
  // The start: a day (0 = today … 6) and minutes after its midnight (elapsed,
  // so that days of 23 or 25 hours map linearly onto the timeline).
  let day = 0, minutes = Math.min(20, new Date().getHours() + 1) * 60;
  let overviews = null, best = undefined, trek = null, mark = null;
  const midnight = k => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + k); return +d; };
  const dayMinutes = k => (midnight(k + 1) - midnight(k)) / 60e3;
  const startMs = () => midnight(day) + minutes * 60e3;
  const duration = () => (points.at(-1)?.t ?? 0) * 1000;
  const dayLabel = k => { const d = new Date(midnight(k)); return k ? `${weekday(d)} ${d.getDate()}` : t('Today'); };
  const stops = (segments, colour) => {
    const out = [];
    for (const s of segments) {
      const c = colour(s), last = out.at(-1);
      if (last?.c === c) last.to = s.to; else out.push({ c, from: s.from, to: s.to });
    }
    return out.length ? `linear-gradient(90deg, ${out.map(o => `${o.c} ${(o.from * 100).toFixed(2)}% ${(o.to * 100).toFixed(2)}%`).join(', ')})` : 'none';
  };
  // Seven days, one row each: daylight behind, the goodness of starting at
  // each time along the bottom, the weather at the highest point on top.
  function renderTimeline() {
    if (!points.length) { timeline.replaceChildren(); return; }
    if (!overviews) overviews = Array.from({ length: 7 }, (_, k) => dayOverview(points, forecasts, midnight(k), { mode, extra }));
    const axis = `<div class="rw-axis" aria-hidden="true">${[6, 12, 18].map(h => `<span style="left:${h / 24 * 100}%">${h}</span>`).join('')}</div>`;
    timeline.innerHTML = axis + overviews.map((o, k) => `<div class="rw-row" data-day="${k}"><span class="rw-label">${dayLabel(k)}</span><div class="rw-bar" style="background:${stops(o.light, s => `var(--rw-${s.light})`)}">${forecasts ? `<i class="rw-good" style="background:${stops(o.good, s => `var(--rw-${goodness(s.score)})`)}"></i>` : ''}${k === 0 ? `<i class="rw-past" style="width:${Math.min(100, (Date.now() - midnight(0)) / o.length * 100).toFixed(2)}%"></i>` : ''}${o.icons.map(i => `<span class="rw-icon" style="left:${(i.at * 100).toFixed(2)}%">${weatherIcon(i.code, i.day)}</span>`).join('')}</div></div>`).join('');
    trek = document.createElement('span'); trek.className = 'rw-trek';
    mark = document.createElement('span'); mark.className = 'rw-mark'; mark.title = 'Best start';
    placeTrek();
  }
  function placeTrek() {
    const len = dayMinutes(day), end = startMs() + duration();
    timeOut.textContent = clock(startMs());
    const endDay = Math.round((new Date(end).setHours(0, 0, 0, 0) - midnight(day)) / 864e5);
    endOut.textContent = points.length ? `→ ${clock(end)}${endDay ? ` ${t(endDay === 1 ? '+1 day' : `+${endDay} days`)}` : ''}` : '';
    timeline.setAttribute('aria-valuetext', `${dayLabel(day)} ${clock(startMs())}`);
    for (const row of timeline.querySelectorAll('.rw-row')) row.toggleAttribute('data-selected', Number(row.dataset.day) === day);
    const bar = timeline.querySelector(`.rw-row[data-day="${day}"] .rw-bar`);
    if (bar && trek) {
      bar.append(trek);
      trek.style.left = `${minutes / len * 100}%`;
      trek.style.width = `max(6px, ${Math.min(duration() / 60e3, len - minutes) / len * 100}%)`;
    }
    if (mark) {
      const k = best ? Math.round((new Date(best.start).setHours(0, 0, 0, 0) - midnight(0)) / 864e5) : -1, row = timeline.querySelector(`.rw-row[data-day="${k}"] .rw-bar`);
      if (row) { row.append(mark); mark.style.left = `${(best.start - midnight(k)) / 60e3 / dayMinutes(k) * 100}%`; } else mark.remove();
    }
  }
  // Move the start: to minutes m of day k (snapped to 15 minutes, rolling
  // over midnight between the seven days).
  function setStart(k, m, snap = true) {
    if (snap) m = Math.round(m / 15) * 15;
    while (m < 0 && k > 0) { k--; m += dayMinutes(k); }
    while (m >= dayMinutes(k) && k < 6) { m -= dayMinutes(k); k++; }
    m = Math.max(0, Math.min(dayMinutes(k) - 15, m));
    if (k === day && m === minutes) return;
    day = k; minutes = m; placeTrek(); onStart(startMs()); evaluate();
  }
  for (const b of root.querySelectorAll('.rw-step')) b.onclick = () => setStart(day, minutes + Number(b.dataset.step));
  timeline.onkeydown = e => {
    const step = { ArrowLeft: -15, ArrowRight: 15, PageDown: -60, PageUp: 60 }[e.key], days = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (step) setStart(day, minutes + step); else if (days) setStart(Math.max(0, Math.min(6, day + days)), minutes); else return;
    e.preventDefault();
  };
  // Tap a day's bar to start there; drag sideways to slide the route along
  // the day (grabbing the route keeps the point under the finger). Vertical
  // drags scroll the sheet, so nothing changes until the gesture is a tap or
  // a sideways drag.
  let drag = null;
  const fractionAt = (bar, x) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)); };
  const dragTo = x => { const len = dayMinutes(drag.day); setStart(drag.day, fractionAt(drag.bar, x) * len - drag.offset); };
  timeline.addEventListener('pointerdown', e => {
    const bar = e.target.closest('.rw-bar'); if (!bar || e.button > 0) return;
    const k = Number(bar.parentElement.dataset.day), len = dayMinutes(k), at = fractionAt(bar, e.clientX) * len;
    const onTrek = k === day && at >= minutes && at <= minutes + Math.max(duration() / 60e3, 20);
    drag = { bar, day: k, offset: onTrek ? at - minutes : 0, x: e.clientX, y: e.clientY, moving: false, id: e.pointerId };
  });
  timeline.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moving) {
      if (Math.abs(e.clientX - drag.x) < 6 || Math.abs(e.clientX - drag.x) < Math.abs(e.clientY - drag.y)) return;
      drag.moving = true; drag.bar.setPointerCapture(e.pointerId); timeline.classList.add('dragging');
    }
    e.preventDefault(); dragTo(e.clientX);
  });
  const endDrag = (e, apply) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (apply) dragTo(e.clientX);
    drag = null; timeline.classList.remove('dragging');
  };
  timeline.addEventListener('pointerup', e => endDrag(e, true));
  timeline.addEventListener('pointercancel', e => endDrag(e, false));
  function evaluate() {
    if (!forecasts || !points.length) return;
    result = evaluateRoute(points, forecasts, startMs(), { mode, extra });
    const worst = result.warnings[0]?.severity ?? 0;
    root.dataset.level = String(worst);
    const first = result.rows.find(r => r.w);
    summary.innerHTML = `${weatherIcon(first?.w.code ?? 0, (first?.sunAlt ?? 0) > -1)}<span>${worst >= 2 ? '<b>⚠ </b>' : ''}${routeSummary(result)}</span>`;
    const legend = `<li class="wx-legend" aria-hidden="true"><time>at</time><span class="wx-icon"></span><b>°C<small>feels</small></b><span class="wx-rain">mm<small>chance</small></span><span class="wx-wind">km/h<small>gusts</small></span>${UV_AIR_LEGEND}<small>km</small></li>`;
    strip.innerHTML = legend + result.rows.map(r => {
      if (!r.w) return `<li class="rw-none"><time>${clock(r.time)}</time><span class="wx-icon"></span><b>–<small>&nbsp;</small></b><span class="wx-rain"></span><span class="wx-wind"></span><span class="wx-uv"></span><span class="wx-aq"></span><small>${(r.at / 1000).toFixed(1)}</small></li>`;
      const rain = r.w.precipitation >= .1 ? r.w.precipitation.toFixed(1) : '', chance = r.w.precipitationProbability >= 20 ? `${r.w.precipitationProbability}%` : '';
      const level = Math.max(0, ...r.hazards.map(([, v]) => v));
      const f = feels(r.w, mode), feel = f != null && Math.abs(f - r.w.temperature) >= 3 ? `, ${t(`feels like ${Math.round(f)} °C`)}` : '';
      return `<li data-level="${level}" title="${[`${Math.round(r.w.temperature)} °C${feel}`, ...r.hazards.map(([k]) => t(HAZARD_TEXT[k]))].join(', ')}"><time>${clock(r.time)}</time>${weatherIcon(r.w.code, r.sunAlt > -1)}<b>${Math.round(r.w.temperature)}°<small class="wx-feels" title="Feels like${mode === 'bike' ? ', with the riding wind' : ''}">${f != null ? `${Math.round(f)}°` : '–'}</small></b><span class="wx-rain">${rain}<small>${chance}</small></span><span class="wx-wind">${Math.round(r.w.wind)}<small>${Math.round(r.w.gusts)}</small></span>${r.sunAlt > 0 ? uvCell(r.w.uv) : '<span class="wx-uv"></span>'}${airCell(r.w)}<small>${(r.at / 1000).toFixed(1)}</small></li>`;
    }).join('');
    list.innerHTML = result.warnings.map(w => `<li data-level="${w.severity}">${w.text}.</li>`).join('');
    list.hidden = !result.warnings.length;
    if (best === undefined) { best = bestStart(points, forecasts, { mode, extra }); placeTrek(); }
    if (best && Math.abs(best.start - startMs()) >= HOUR / 2 && best.result.score < result.score - .05) {
      const d = new Date(best.start), offset = Math.round((new Date(best.start).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
      bestLine.innerHTML = `${t(offset ? `Better: start ${weekday(d)} ${d.getDate()} at ${clock(best.start)}` : `Better: start today at ${clock(best.start)}`)} — ${inSentence(routeSummary(best.result))}. <button type="button" class="rw-use">${t('Use')}</button>`;
      bestLine.querySelector('.rw-use').onclick = () => setStart(offset, (best.start - midnight(offset)) / 60e3, false);
    } else bestLine.textContent = best ? 'This start is as good as any in the next 7 days.' : '';
    const fetched = forecasts.find(Boolean)?.fetched, nearby = forecasts.some(f => f?.nearby);
    // (Sentences and clauses translated one by one; the planner redraws on a language change.)
    const sentences = [
      `${t(`Forecast at ${result.rows.length} points along the route, each at its own elevation and time of arrival`)}${nearby ? ` ${t('(offline: from saved areas, adjusted for elevation)')}` : ''}${fetched ? `, ${t(`updated ${Math.max(1, Math.round((Date.now() - fetched) / 60000))} min ago`)}` : ''}.`,
      `${[t(mode === 'bike' ? 'The best start avoids storms, rain, strong gusts, heat and cold (as they feel, with wind, humidity and sun, and the riding wind), very high UV, poor air and the dark' : 'The best start avoids storms, rain, strong gusts, heat and cold (as they feel, with wind, humidity and sun), very high UV, poor air and the dark'),
        extra ? t('and times when the avalanche check below finds the route worse (afternoon ratings, wet snow in the sun)') : '', t('and prefers mornings')].filter(Boolean).join(', ')}.`,
      t("UV: index at each point's elevation; air: European air quality index (CAMS, 5 days)."),
      t('Timeline: daylight at the start of the route, how good it is to start at each time (bottom stripe), the weather at the highest point every 3 hours; tap a day or drag the route along it.'),
    ];
    source.innerHTML = `${sentences.join(' ')} <a href="${WEATHER_SOURCE_URL}" target="_blank" rel="noopener">${WEATHER_ATTRIBUTION}</a>.`;
    onChange();
  }
  async function update(next, nextMode) {
    profile = next; mode = nextMode;
    const mine = ++job;
    const fresh = profile?.samples?.length ? routePoints(profile.samples) : [];
    if (!fresh.length) { root.hidden = true; points = []; forecasts = null; result = null; overviews = null; onChange(); return; }
    root.hidden = false;
    onStart(startMs());
    const same = fresh.length === points.length && fresh.every((p, k) => p.lat === points[k].lat && p.lon === points[k].lon && p.ele === points[k].ele);
    points = fresh;
    // The mode or the pace may have changed the times: redo the timeline.
    overviews = null; best = undefined;
    if (same && forecasts) { renderTimeline(); evaluate(); return; }
    forecasts = null; renderTimeline();
    result = null; summary.textContent = 'Loading the forecast along the route…'; strip.replaceChildren(); list.replaceChildren(); bestLine.textContent = '';
    onChange();
    try {
      const got = await loadPointsForecast(points);
      if (mine !== job) return;
      if (!got.some(Boolean)) throw new Error('No forecast saved for this route (offline)');
      forecasts = got; overviews = null; best = undefined; onForecast(); renderTimeline(); evaluate();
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
    return ` · ${clock(r.time)} · ${Math.round(r.w.temperature)} °C, ${inSentence(skyName(weatherKind(r.w.code).label))}`;
  }
  // The forecast at the route point nearest to distance `at`, at a time.
  function conditionsAt(at, time) {
    if (!forecasts || !points.length) return null;
    let k = 0; points.forEach((p, i) => { if (Math.abs(p.at - at) < Math.abs(points[k].at - at)) k = i; });
    const w = forecasts[k] ? forecastAt(forecasts[k], time) : null;
    return w && { ...w, ele: points[k].ele };
  }
  function refresh() { if (!points.length) return; overviews = null; best = undefined; renderTimeline(); evaluate(); }
  return { update, band, readout, conditionsAt, refresh, start: startMs, hide: () => { job++; root.hidden = true; } };
}

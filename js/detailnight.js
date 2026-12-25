// One object through an observing night, for the detail card: its transits,
// its altitude against the skyline and the darkness, and the best time to
// look. The night is the almanac's, local noon to noon. All altitudes are
// apparent (refracted), except the Sun's, which defines the twilights.
import { skyObjectAt, refraction, horizontalVector, dot3 } from './coelum.js';
import { horizontal, siderealTime, moonPhase } from './astro.js';
import { skyClock, skyTimeInput, skyTimeZone } from './coelumtime.js';

const STEP = 120, DEG = Math.PI / 180;
const TWILIGHTS = [-6, -12, -18];
// The Sun's altitude below which an object is worth looking for: the
// brightest from the end of civil twilight, naked-eye ones from the end of
// nautical twilight. An extended object's magnitude is that of all its light,
// so deep-sky objects, like faint ones, need full darkness.
export function darknessFor(o) {
  const point = o.body || o.planet || o.type === 'star';
  if (!point || !Number.isFinite(o.mag)) return -18;
  return o.mag <= 1 ? -6 : o.mag <= 4 ? -12 : -18;
}

// samples: [{t, alt, floor, sun}], floor being the skyline's altitude at the
// object's azimuth (0 without terrain). transits: [{t, alt}]. limit: the Sun's
// altitude used, relaxed by a twilight or two where the night never gets
// darker. best: {start, end, t, alt, above}, the stretch around the highest
// dark moment kept above `above`: 30°, or 5° short of a peak below 35°.
// none: why there is no best time ('light', 'horizon', 'terrain', 'day').
export async function objectNight(object, start, end, place, terrain = null, { signal, step = STEP, settings = null, position = skyObjectAt, sunAltitude = t => horizontal('sun', t, place).alt, yieldTask = () => new Promise(resolve => setTimeout(resolve, 0)) } = {}) {
  const at = t => {
    const h = position(object, t, place);
    if (!h || !Number.isFinite(h.alt) || !Number.isFinite(h.az)) throw new Error('Position unavailable for this object');
    const alt = h.alt + refraction(h.alt, place[2], settings, h.az);
    return { t, alt, az: h.az, floor: terrain ? terrain(h.az) : 0, sun: sunAltitude(t), ra: h.ra };
  };
  const hourAngle = p => ((siderealTime(p.t, place[1]) - p.ra + 540) % 360 + 360) % 360 - 180;
  const samples = [], transits = [];
  signal?.throwIfAborted();
  for (let i = 0, n = Math.ceil((end - start) / step); i <= n; i++) {
    samples.push(at(Math.min(start + i * step, end)));
    if (i % 32 === 31) { await yieldTask(); signal?.throwIfAborted(); }
  }
  for (let i = 1; i < samples.length; i++) {
    let a = samples[i - 1], b = samples[i];
    const ha = hourAngle(a), hb = hourAngle(b);
    if (!(ha < 0 && hb >= 0 && hb - ha < 90)) continue;
    while (b.t - a.t > 0.5) { const m = at((a.t + b.t) / 2); if (hourAngle(m) < 0) a = m; else b = m; }
    transits.push({ t: b.t, alt: b.alt });
  }
  const result = { start, end, samples, transits, limit: null, best: null, none: null };
  if (object.body === 'sun') return result;
  const darkest = Math.min(...samples.map(p => p.sun));
  const limit = [...TWILIGHTS].reverse().find(l => l >= darknessFor(object) && darkest < l);
  if (limit === undefined) { result.none = 'light'; return result; }
  result.limit = limit;
  const seen = p => p.sun < limit && p.alt > Math.max(0, p.floor);
  let top = -1;
  samples.forEach((p, i) => { if (seen(p) && (top < 0 || p.alt > samples[top].alt)) top = i; });
  if (top < 0) {
    const dark = samples.filter(p => p.sun < limit);
    result.none = samples.every(p => p.alt <= 0) ? 'horizon' : dark.some(p => p.alt > 0) ? 'terrain' : 'day';
    return result;
  }
  const peak = samples[top], above = Math.min(30, Math.max(0, peak.alt - 5));
  const good = p => seen(p) && p.alt >= above;
  // The edge between a good sample and the next one out, to a second
  const edge = (i, way) => {
    while (samples[i + way] && good(samples[i + way])) i += way;
    if (!samples[i + way]) return samples[i].t;
    let inside = samples[i].t, outside = samples[i + way].t;
    while (Math.abs(outside - inside) > 1) { const m = (inside + outside) / 2; if (good(at(m))) inside = m; else outside = m; }
    return inside;
  };
  result.best = { start: edge(top, -1), end: edge(top, 1), t: peak.t, alt: peak.alt, above, moon: null };
  if (object.body !== 'moon') {
    const moon = horizontal('moon', peak.t, place), alt = moon.alt + refraction(moon.alt, place[2], settings, moon.az), o = position(object, peak.t, place);
    result.best.moon = { up: alt > Math.max(0, terrain ? terrain(moon.az) : 0), fraction: moonPhase(peak.t).fraction,
      separation: Math.acos(Math.max(-1, Math.min(1, dot3(horizontalVector(moon.alt, moon.az), horizontalVector(o.alt, o.az))))) / DEG };
  }
  return result;
}

const NONE = {
  light: 'It does not get dark enough this night',
  horizon: 'Below the horizon all night',
  terrain: 'Behind the local skyline while it is dark',
  day: 'Not above the horizon while it is dark',
};
const W = 300, H = 104, TOP = 4, BASE = 90, X = 18;
const lightOf = alt => (alt >= -0.833 ? 'day' : alt >= -6 ? 'civil' : alt >= -12 ? 'nautical' : alt >= -18 ? 'astro' : 'night');
const degrees = x => `${x.toFixed(1).replace('-', '−')}°`;

export const nightX = (night, t) => X + (W - X) * (t - night.start) / (night.end - night.start);

// The sky's light, the skyline under the object's path and its altitude; the
// best time is drawn heavier. Only numbers: i18n.js leaves the SVG alone.
function nightChart(night, zone) {
  const { samples, best } = night, x = t => nightX(night, t).toFixed(1), y = alt => (BASE - (BASE - TOP) * Math.max(0, Math.min(90, alt)) / 90).toFixed(1);
  const bands = [];
  for (const p of samples) {
    const light = lightOf(p.sun), last = bands.at(-1);
    if (last?.light === light) last.end = p.t; else { if (last) last.end = p.t; bands.push({ light, start: p.t, end: p.t }); }
  }
  const path = points => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)} ${y(p.alt)}`).join('');
  const runs = [];
  let run = null;
  for (const p of samples) { if (p.alt > 0) { if (!run) runs.push(run = []); run.push(p); } else run = null; }
  const thin = samples.filter((p, i) => i % 3 === 0 || i === samples.length - 1);
  const ground = samples.some(p => p.floor > 0) ? `<path class="coelum-night-ground" d="M${x(night.start)} ${BASE}${thin.map(p => `L${x(p.t)} ${y(p.floor)}`).join('')}L${x(night.end)} ${BASE}Z"/>` : '';
  const ticks = [];
  for (let t = night.start; t <= night.end; t += 14400) ticks.push(`<text x="${x(t)}" y="${H - 2}" text-anchor="${t === night.start ? 'start' : t + 14400 > night.end ? 'end' : 'middle'}">${skyClock(t, zone)}</text>`);
  return `<svg class="coelum-night-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Altitude through the night">${
    bands.map(b => `<rect data-light="${b.light}" x="${x(b.start)}" y="${TOP}" width="${(x(b.end) - x(b.start)).toFixed(1)}" height="${BASE - TOP}"/>`).join('')}${
    [30, 60].map(a => `<path class="coelum-night-grid" d="M${X} ${y(a)}H${W}"/><text x="${X - 3}" y="${Number(y(a)) + 3}" text-anchor="end">${a}°</text>`).join('')}${ground}${
    runs.map(r => `<path class="coelum-night-path" d="${path(r)}"/>`).join('')}${
    best ? `<path class="coelum-night-best" d="${path(samples.filter(p => p.t >= best.start && p.t <= best.end))}"/>` : ''}<path class="coelum-night-now" data-night-now d=""/>${ticks.join('')}</svg>`;
}

// The line at the chart's time, moved without drawing the night again
export function markNight(root, night, t) {
  const inside = t >= night.start && t <= night.end;
  root.querySelector('[data-night-now]')?.setAttribute('d', inside ? `M${nightX(night, t).toFixed(1)} ${TOP}V${BASE}` : '');
}

export function nightMarkup(night, zone, terrain = false) {
  const { best, transits, limit } = night, clock = t => skyClock(Math.round(t / 60) * 60, zone), date = t => skyTimeInput(t, zone).split(' ')[0];
  const row = (label, ...values) => `<div><dt>${label}</dt><dd>${values.map(v => `<span>${v}</span>`).join('<br>')}</dd></div>`;
  const rows = [row('Transit', ...(transits.length ? transits.map(p => `${clock(p.t)} · ${degrees(p.alt)}`) : ['None this night']))];
  if (best) {
    rows.push(row('Best time', `${clock(best.start)}–${clock(best.end)}`), row('Highest in the dark', `${clock(best.t)} · ${degrees(best.alt)}`));
    if (best.moon) rows.push(row('Moon at that time', best.moon.up ? `${Math.round(best.moon.fraction * 100)}% illuminated · ${Math.round(best.moon.separation)}° away` : 'Below the horizon'));
  } else if (night.none) rows.push(row('Best time', NONE[night.none]));
  const note = best ? `<p class="coelum-panel-note">${`Best time: Sun more than ${-limit}° below the horizon, object above ${Math.round(best.above)}°${terrain ? ' and clear of the local skyline' : ''}. Weather is not considered.`}</p>` : '';
  return `<p class="coelum-panel-note"><span>Observing night</span> · <span>${date(night.start)} → ${date(night.end)}</span> · <span>${skyTimeZone((night.start + night.end) / 2, zone)}</span></p>${nightChart(night, zone)}<dl>${rows.join('')}</dl>${note}`;
}

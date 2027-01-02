// The climate's view: two periods of many years side by side for the place, its
// extremes, and a chart by years and by months of the quantity chosen.
import { t, getLocale } from '../js/i18n.js';
import { loadReanalysis, withHumidity, CLOSE, LEVEL } from '../js/weatherpast.js';
import { seriesNear } from './station-records.js';
import { distance } from './stations.js';
import { QUANTITIES, SEASONS, prepare, yearly, baseOf, limitsOf, periodOf, change, trendOf, smooth, periodsOf, usualPeriods } from './climate.js';
import { warmth, warmthBy, heightText } from './units.js';
import { yearsChart, monthsChart, yearsAt, monthAt, monthX } from './climate-charts.js';

const node = (tag, text = '', name = '') => { const e = document.createElement(tag); e.textContent = text; if (name) e.className = name; return e; };
const minus = text => String(text).replace(/^-(?=[\d.]*[1-9])/, '−').replace(/^-/, '');
const NAMES = { temperature: 'Mean temperature', rain: 'Precipitation', humidity: 'Mean humidity', hot: 'Hot days, over 30°', warmest: 'Exceptionally warm days', tropical: 'Nights that stay at 20° or more', frost: 'Days with frost', coldest: 'Exceptionally cold nights', heavy: 'Days of exceptional rain', wettest: 'Wettest day', dry: 'Longest dry spell' };
// A limit in a name, as the unit has it: 30° is 86° F.
const named = name => t(NAMES[name]).replace(/(\d+)°/, (_, v) => `${Math.round(warmth(+v))}°`);
const SEASON_NAMES = { year: 'Whole year', winter: 'Winter', spring: 'Springtime', summer: 'Summer', autumn: 'Autumn' };
// A value with its unit; `whole`: without decimals where they would say nothing.
const valued = (name, v, of = warmth) => { const { unit, make } = QUANTITIES[name]; return unit === '°' ? `${minus(of(v).toFixed(1))}°` : unit === 'mm' ? `${Math.round(v)} mm` : unit === '%' ? `${Math.round(v)} %` : v > 0 && v < 10 && make !== 'longest' ? v.toFixed(1) : String(Math.round(v)); };
const signed = (name, v) => { const text = valued(name, Math.abs(v), warmthBy); return /[1-9]/.test(text) ? `${v > 0 ? '+' : '−'}${text}` : `±${text.replace('.0', '')}`; };
const AGAIN = 65e3;

// `say`: as app.js; place(): with its `name` and `ground`; remembered, remember: of app.js.
export function createClimatePage({ section, say, place, remembered, remember }) {
  const $ = name => section.querySelector(`[data-climate="${name}"]`), sources = $('source'), season = $('season'), [early, late] = [$('early'), $('late')], body = $('body');
  // `from`: the place the days were read for, with its height.
  let key = '', from = null, round = 0, stations = null, source = '', days = null, about = null, state = '', shown = QUANTITIES[remembered('climate', '')] ? remembered('climate', '') : 'temperature', periods = remembered('periods', null), retry = 0, drawn = null, asking = null, progress = '', humid = '';
  const visible = () => document.body.dataset.view === 'climate';
  const span = ([a, b]) => `${a}–${b}`;
  const away = km => `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;

  // ---- Where the days come from ----
  function listSources() {
    const all = [['', say('ERA5, for {1}', place().name)], ...(stations ?? []).map((s, i) => [String(i), `${s.name} · ${away(s.distance)}${s.elevation === null ? '' : ` · ${heightText(s.elevation)}`} · ${say('since {1}', s.from)}`])];
    sources.replaceChildren(...all.map(([value, text]) => Object.assign(node('option', text), { value }))); sources.value = source;
  }
  async function read() {
    const mine = ++round, p = place(), station = source === '' ? null : stations[+source];
    clearTimeout(retry); retry = 0; asking?.abort(); asking = new AbortController(); days = null; state = 'loading'; progress = humid = ''; render();
    try {
      const got = station ? await station.days() : await loadReanalysis([p.lat, p.lon], { ground: () => { const g = place().ground; return Number.isFinite(g) ? g : null; }, signal: asking.signal, progress: (done, all) => { if (mine === round && all > 1) { progress = ` ${done}/${all}`; render(); } } });
      if (mine !== round) return;
      if (from && !station) from.ground ??= got.elevation;
      days = prepare(got); about = { station, climate: station ? null : got, even: got.even, base: baseOf(days), name: place().name };
      const years = yearly(days, 'temperature').map(y => y.year); about.first = years[0]; about.last = years.at(-1);
      state = years.length >= 20 ? 'shown' : 'short';
    } catch (error) {
      if (mine !== round) return;
      console.warn('Climate:', error.message); state = error.status === 429 ? 'busy' : 'failed';
      // So many requests are allowed in a minute; what has come already is not asked again.
      if (state === 'busy') retry = setTimeout(() => { retry = 0; if (mine === round && visible()) read(); }, AGAIN);
    }
    render();
  }
  // ERA5's humidity costs as many requests as a third of all the rest: only when its row is tapped.
  async function addHumidity() {
    if (humid === 'loading') return;
    const mine = round; humid = 'loading'; render();
    try {
      const got = await withHumidity(about.climate, { signal: asking.signal });
      if (mine !== round) return;
      about.climate = got; days = prepare(got); humid = ''; shown = 'humidity'; remember('climate', shown);
    } catch (error) { if (mine !== round) return; console.warn('Humidity:', error.message); humid = error.status === 429 ? 'busy' : 'failed'; }
    render();
  }
  // Asked only when the view is open.
  function update() {
    if (!visible()) return;
    const p = place(), next = `${p.lat},${p.lon}`;
    if (next === key) { if (state === 'failed' || state === 'busy' && !retry) read(); else if (!drawn) render(); return; }
    // A short way off the climate is the same, and the source chosen stays: unless it is much higher
    // or lower, which is known only when the forecast or the terrain is there (update is then called again).
    if (from && distance(from, p) <= CLOSE && ['shown', 'loading', 'short'].includes(state)) {
      if (!Number.isFinite(p.ground)) return;
      if (!Number.isFinite(from.ground) || Math.abs(p.ground - from.ground) <= LEVEL) {
        key = next; for (const s of stations ?? []) s.distance = distance(p, s);
        listSources(); if (about && state !== 'loading') { about.name = p.name; render(); } return;
      }
    }
    key = next; from = { lat: p.lat, lon: p.lon, ground: p.ground }; source = ''; stations = null; listSources(); read();
    const asked = from;
    seriesNear({ lat: p.lat, lon: p.lon, elevation: p.ground }).then(all => { if (from === asked) { stations = all; listSources(); } }, error => console.info('Climate stations:', error.message));
  }
  sources.onchange = () => { source = sources.value; read(); };
  season.onchange = render;
  for (const box of [early, late]) box.onchange = () => { periods = [early, late].map(b => b.value.split('-').map(Number)); remember('periods', periods); render(); };

  // ---- What is shown ----
  function render() {
    drawn = null;
    const ready = state === 'shown'; for (const box of [early, late, season]) box.disabled = !ready;
    if (!ready) { body.replaceChildren(node('p', t({ loading: 'Loading the climate of many years…', busy: 'Too many requests for now: trying again in a minute…', short: 'This series has too few whole years.', failed: navigator.onLine === false ? 'No connection' : 'The climate is not available right now.' }[state] ?? '') + (state === 'loading' ? progress : ''), 'climate-state')); return; }
    if (!visible()) return;
    const { first, last, base, station } = about, all = periodsOf(first, last), usual = usualPeriods(first, last), has = p => p && all.some(q => span(q) === span(p)), [a, b] = [0, 1].map(i => has(periods?.[i]) ? periods[i] : usual[i]);
    [[early, a], [late, b]].forEach(([box, p]) => { box.replaceChildren(...all.map(q => Object.assign(node('option', span(q)), { value: q.join('-') }))); box.value = p.join('-'); });
    const months = SEASONS[season.value], limits = limitsOf(days, base, months), from = Math.min(a[0], b[0]), to = Math.max(a[1], b[1]), rows = {}, lines = [];
    for (const name of Object.keys(QUANTITIES)) {
      const own = yearly(days, name, { months, limits }); if (own.length < 10 || !own.some(r => r.value)) continue;
      const before = periodOf(own, a), after = periodOf(own, b); if (!before && !after) continue;
      rows[name] = own; lines.push({ name, before, after, by: change(before, after) });
    }
    if (!lines.length) { body.replaceChildren(node('p', t('This series has too few whole years.'), 'climate-state')); return; }
    const chosen = rows[shown] ? shown : lines[0].name;
    // What was exceptional, in numbers.
    const notes = { warmest: () => say('above {1}', valued('temperature', limits.high)), coldest: () => say('below {1}', valued('temperature', limits.low)), heavy: () => say('over {1}', valued('rain', limits.rain)), dry: () => t('days with less than 1 mm'), wettest: () => t('the most in one day, mean of the years') };
    const table = node('table', '', 'compared'), head = node('tr'); head.append(node('th'), ...[[a, 'early'], [b, 'late']].map(([p, name]) => { const th = node('th'); th.append(node('i', '', `key ${name}`), span(p)); return th; }), node('th', t('Change'))); table.append(head);
    for (const { name, before, after, by } of lines) {
      const tr = node('tr'), th = node('th'), pick = node('button', named(name)); th.scope = 'row'; pick.type = 'button'; pick.dataset.quantity = name; pick.setAttribute('aria-pressed', String(name === chosen)); if (notes[name]) pick.append(node('small', notes[name]()));
      pick.onclick = () => { shown = name; remember('climate', name); render(); section.querySelector(`[data-quantity="${name}"]`)?.focus({ preventScroll: true }); section.querySelector('.climate-chart')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
      th.append(pick); tr.append(th, node('td', before ? valued(name, before.mean) : '–'), node('td', after ? valued(name, after.mean) : '–'));
      const td = node('td', by ? name === 'rain' && by.share !== null ? signed('humidity', 100 * by.share) : signed(name, by.by) : '–', by?.clear ? 'clear' : 'unclear'); tr.append(td); tr.classList.toggle('chosen', name === chosen); table.append(tr);
    }
    if (about.climate && !about.climate.humidity) {
      const tr = node('tr'), th = node('th'), pick = node('button', named('humidity')); th.scope = 'row'; pick.type = 'button'; pick.dataset.quantity = 'humidity'; pick.setAttribute('aria-pressed', 'false'); pick.onclick = addHumidity;
      pick.append(node('small', t({ loading: 'Loading…', busy: 'Too many requests for now: try again in a minute', failed: 'Not available right now: tap to try again' }[humid] ?? 'Tap to load it')));
      th.append(pick); tr.append(th, ...['–', '–', '–'].map(text => node('td', text))); table.append(tr);
    }
    const parts = [table, node('p', t('In bold, changes larger than years differ by chance; the others, in grey, may be no change at all. Tap a row for its charts.'), 'table-note')];

    // ---- The charts ----
    const width = Math.max(280, Math.min(728, (section.clientWidth || 360) - 32)), own = rows[chosen].filter(r => r.year >= first && r.year <= last), { bar } = QUANTITIES[chosen], line = lines.find(l => l.name === chosen), title = named(chosen), drawnAs = v => v != null && chosen === 'temperature' ? warmth(v) : v, drawnRows = list => list.map(r => ({ ...r, value: drawnAs(r.value) })), part = season.value === 'year' ? '' : ` · ${t(SEASON_NAMES[season.value])}`;
    parts.push(node('h3', `${title}${part}`));
    const trend = trendOf(own.filter(r => r.year >= from && r.year <= to)), by = trend && signed(chosen, trend.slope), steady = !trend?.clear || by.startsWith('±');
    if (trend) parts.push(node('p', steady ? say('No clear trend in {1}', span([from, to])) : say('Trend {1}: {2} every 10 years', span([from, to]), QUANTITIES[chosen].unit === 'd' ? say('{1} days', by) : by), 'trend'));
    const chart = node('div', '', 'climate-chart'), at = node('p', '', 'reading'), usually = t('Each year, and as a line the mean of ten.');
    chart.innerHTML = yearsChart({ rows: drawnRows(own), line: drawnRows(smooth(own)), periods: [{ from: a[0], to: a[1], mean: drawnAs(line.before?.mean) }, { from: b[0], to: b[1], mean: drawnAs(line.after?.mean) }], first: own[0].year, last: own.at(-1).year, bar, width, title: `${title}, ${span([own[0].year, own.at(-1).year])}` });
    at.textContent = usually; parts.push(at, chart);
    const unit = name => QUANTITIES[name].unit === 'd' ? v => say('{1} days', valued(name, v)) : v => valued(name, v), text = unit(chosen), byYear = new Map(own.map(r => [r.year, r.value]));
    reading(chart, width, x => { const { yearAt, x: place } = yearsAt(own[0].year, own.at(-1).year, width), y = yearAt(x); return [place(y), `${y}: ${byYear.has(y) ? text(byYear.get(y)) : '–'}`]; }, at, usually);
    // By months: not for what is counted over a year.
    if (season.value === 'year' && !['dry'].includes(chosen)) {
      const names = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2000, i, 1)).toLocaleDateString(getLocale() ?? 'en-GB', { timeZone: 'UTC', month: 'short' }).replace('.', '')), monthly = names.map((_, i) => yearly(days, chosen, { months: [i + 1], limits })), values = [a, b].map(p => monthly.map(m => periodOf(m, p)?.mean ?? null));
      const box = node('div', '', 'climate-chart'), say2 = node('p', '', 'reading'), legend = () => { say2.replaceChildren(...[[a, 'early'], [b, 'late']].map(([p, name]) => { const s = node('span'); s.append(node('i', '', `key ${name}`), span(p)); return s; })); };
      box.innerHTML = monthsChart({ early: values[0].map(drawnAs), late: values[1].map(drawnAs), names: names.map(n => width < 420 ? [...n][0].toUpperCase() : n), bar, width, title: `${title}: ${t('Month by month')}` }); legend();
      if (box.innerHTML) { parts.push(node('h3', t('Month by month')), say2, box); reading(box, width, x => { const i = monthAt(x, width); return [monthX(i, width), `${names[i]}: ${values.map(v => v[i] === null ? '–' : text(v[i])).join(' → ')}`]; }, say2, legend); }
    }

    // ---- All the years in numbers, and where they are from ----
    const more = node('details'), list = node('table'), top = node('tr'); more.append(node('summary', t('All the years in numbers'))); top.append(node('th', t('Year')), node('th', title)); list.append(top);
    for (const { year, value } of own.toReversed()) { const tr = node('tr'); tr.append(node('th', year), node('td', text(value))); list.append(tr); }
    more.append(list); parts.push(more);
    parts.push(node('p', station ? [say('Measured at {1}, {2} away{3}.', station.name, away(station.distance), station.elevation === null ? '' : ` ${say('at an elevation of {1}', heightText(station.elevation))}`), t(about.even ? 'The temperatures are homogenised: changes of place and of instruments are taken out.' : 'A station may have been moved, or a town have grown around it: that changes a series too.')].join(' ') : t('ERA5 is ECMWF’s reconstruction of the past weather from all measurements, on a grid of 9 km for the temperature and 25 km for the rain: it has no gaps, but it smooths the mountains and the heaviest rain. Its rain is less certain before 1980. Compare it with a station.'), 'note'));
    parts.push(node('p', say('Exceptional: what one day in a hundred went beyond in {1}, in the same part of the year. Of years with missing days only those nearly whole are used.', span(base)), 'note'));
    const from2 = node('p', '', 'sources'), link = node('a', station ? station.source : 'ERA5, ERA5-Land · Copernicus Climate Change Service, ECMWF · Open-Meteo'); link.href = station ? station.url : 'https://open-meteo.com/en/docs/historical-weather-api'; link.target = '_blank'; link.rel = 'noopener'; from2.append(link); parts.push(from2);
    body.replaceChildren(...parts); drawn = width;
  }
  // What is under a finger or the pointer, in words over the chart.
  function reading(chart, width, find, out, usually) {
    const picture = chart.firstElementChild, cursor = picture?.querySelector('.cursor'); if (!cursor) return;
    const show = event => { const box = picture.getBoundingClientRect(), [x, text] = find((event.clientX - box.left) * width / box.width); cursor.setAttribute('visibility', 'visible'); cursor.setAttribute('transform', `translate(${x.toFixed(1)} 0)`); out.textContent = text; };
    chart.onpointerdown = chart.onpointermove = show;
    chart.onpointerleave = event => { if (event.pointerType !== 'mouse') return; cursor.setAttribute('visibility', 'hidden'); if (typeof usually === 'function') usually(); else out.textContent = usually; };
  }
  new ResizeObserver(() => { if (visible() && drawn && Math.abs(drawn - Math.max(280, Math.min(728, section.clientWidth - 32))) > 8) render(); }).observe(section);
  return { update, render() { if (key) { listSources(); render(); } }, get state() { return state; } };
}

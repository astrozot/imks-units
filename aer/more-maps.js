// Any map of any model of Open-Meteo's open data, beside Aer's own: up to three together, chosen in a page of the list of maps.
// They are not shown with Aer's other maps, nor with what is measured. Drawn by stack.js. `state`: { model, maps: [{ variable, as, scale }], chart }, from the lowest map.
import { t, getLanguage } from '../js/i18n.js';
import { omWeather, derivable } from '../js/omweather.js';
import { describe, choices, modelTitle, makerOf, modelsOf, ofMembers, COMPOSITES } from '../js/omcatalog.js';
import { arrowSwatches } from './arrows.js';
import { weatherStack } from './stack.js';
import { keptFields, keptWeather } from './kept-maps.js';
import { CHARTS, mapsOfChart, chartFits } from './charts.js';
import { SCALES, cloudColor } from './fields.js';
import { rainColor } from './rain.js';
import { shownIn, marksOf, warmth, warmthBy } from './units.js';

const MOST = 3, HOLD_MS = 450, WAYS = { colors: 'Colours', motion: 'In motion', arrows: 'Arrows', lines: 'Lines' };
// What the list has, under the titles of Aer's own: [title of the variable (omcatalog.js), whose sign]. The others are under "All the others".
const KINDS = {
  'Rain and storms': [['Precipitation', 'rain'], ['Precipitation probability', 'rain'], ['Rain', 'rain'], ['Showers', 'rain'], ['CAPE', 'storm'], ['Lightning potential', 'storm'], ['Radar reflectivity', 'radar'], ['Hail', 'storm']],
  Sky: [['Cloud cover', 'cloud'], ['Cloud cover low', 'cloud'], ['Cloud cover mid', 'cloud'], ['Cloud cover high', 'cloud'], ['Visibility', 'fog'], ['Sunshine', 'sun24'], ['Shortwave radiation', 'sun24'], ['UV index', 'sun24']],
  Temperature: [['Temperature', 'temperature'], ['Dew point', 'temperature'], ['Surface temperature', 'temperature'], ['Freezing level height', 'zero']],
  'Wind and pressure': [['Wind', 'motion'], ['Wind gusts', 'gusts'], ['Pressure at sea level', 'pressure']],
  Snow: [['Snowfall', 'fresh24'], ['Snowfall (as water)', 'fresh24'], ['Snow on the ground', 'snow'], ['Snowfall height', 'zero']],
  'Upper air': [['Geopotential height', 'pressure'], ['Relative humidity', 'rain'], ['Vertical velocity', 'wind'], ['Total column integrated water vapour', 'cloud']],
  Air: [['PM2.5', 'air'], ['PM10', 'air'], ['Ozone', 'air'], ['Nitrogen dioxide', 'air'], ['Dust', 'dust'], ['Alder pollen', 'pollen'], ['Birch pollen', 'pollen'], ['Grass pollen', 'pollen'], ['Mugwort pollen', 'pollen'], ['Olive pollen', 'pollen'], ['Ragweed pollen', 'pollen']],
  Sea: [['Wave height', 'waves'], ['Wave period', 'waves'], ['Swell wave height', 'waves'], ['Wind wave height', 'waves'], ['Sea surface temperature', 'sea'], ['Sea level height msl', 'waves']],
};
// Those of ECMWF's weeks, which has nothing else, and what the forecasts of an ensemble say together.
const WEEKLY = 'ecmwf_ec46_weekly', WEEK = 7 * 864e5, WEEKS = {
  'Compared with the usual': [['Warmer or colder than usual', 'temperature'], ['Wetter or drier than usual', 'rain'], ['More or less sunshine than usual', 'sun24'], ['Higher or lower pressure than usual', 'pressure'], ['More or less snow on the ground than usual (as water)', 'snow'], ['Sea warmer or colder than usual', 'sea']],
  'How likely': [['Chance of warmer than usual', 'temperature'], ['Chance of colder than usual', 'temperature'], ['Chance of wetter than usual', 'rain']],
  'How unusual': [['How unusual the temperature is', 'temperature'], ['How unusual the precipitation is', 'rain']],
  'The week': [['Mean temperature', 'temperature'], ['Precipitation of the week', 'rain'], ['Snowfall of the week (as water)', 'fresh24'], ['Sunshine of the week', 'sun24'], ['Mean pressure', 'pressure'], ['Prevailing wind', 'motion'], ['Mean sea temperature', 'sea']],
}, MEMBERS = { 'All 51 forecasts together': [['Temperature of all forecasts', 'temperature'], ['Uncertainty of the temperature', 'temperature'], ['Chance of frost', 'zero'], ['Chance of heat', 'temperature'], ['Chance of precipitation in 24 hours', 'rain'], ['Gusts of all forecasts', 'gusts'], ['Chance of strong gusts', 'gusts'], ['Pressure of all forecasts', 'pressure'], ['Uncertainty of the pressure', 'pressure']] };
const USUAL = new Set([KINDS, WEEKS, MEMBERS].flatMap(Object.values).flat().map(([title]) => title));
// Those proposed first where the map is, [model, where: west, south, east, north, or everywhere].
const FIRST = [['aer'], ['italia_meteo_arpae_icon_2i', [3, 33.7, 22, 48.9]], ['meteoswiss_icon_seamless', [0, 42.5, 17.5, 50]], ['dwd_icon_seamless'], ['ecmwf_ifs'], ['ecmwf_ifs025'], ['ecmwf_aifs025_single'], ['ncep_gfs_seamless'], ['meteofrance_seamless'], ['ukmo_seamless'], ['knmi_harmonie_arome_europe', [-11, 40, 27, 63]], ['metno_nordic_pp', [0, 54, 32, 72]], ['cmc_gem_seamless', [-170, 15, -40, 85]], ['jma_seamless', [110, 15, 155, 55]], ['cams_europe', [-25, 30, 45, 72]], ['cams_global'], ['meteofrance_wave'], ['ecmwf_ifs_europe_ensemble', [-11, 33, 37, 71]], ['ecmwf_aifs_europe_ensemble', [-11, 33, 37, 71]], [WEEKLY]];
// For specialists (levels of the model itself, quarters of an hour), or of places that are not published.
const LEFT_OUT = /_model_level$|_15min$|^dwd_icon_eu_eps_native$/;

// ---- Colours: Aer's where it has some for the same thing ----
const near = d => d.level === null || /^\d+m$/.test(d.level), LOG = ['snow', 'dust'], sampled = (layer, factor = 1) => theme => { const { value, color } = SCALES[layer]; return { by: LOG.includes(layer) ? 'log' : 'linear', stops: Array.from({ length: 41 }, (_, i) => [value(i / 40) * factor, ...color(value(i / 40), theme)]) }; };
const veil = low => theme => ({ stops: Array.from({ length: 21 }, (_, i) => [i * 5, ...cloudColor(i * 5, i * 5 * low, theme)]) });
const OURS = [
  [/^(temperature|dew_point|surface_temperature)(_|$)/, sampled('temperature'), 'temperature', near], [/^sea_surface_temperature$/, sampled('sea'), 'sea'],
  [/^wind_gusts/, sampled('gusts', 1 / 3.6), 'gusts'], [/^wind_/, sampled('motion', 1 / 3.6), 'motion', near], [/^pressure_msl$/, sampled('pressure'), 'pressure'],
  [/^(precipitation|rain|showers)$/, theme => ({ by: 'log', stops: Array.from({ length: 41 }, (_, i) => { const mm = .1 * 500 ** (i / 40); return [mm, ...rainColor(mm, theme)]; }) })],
  [/^snow_depth$/, sampled('snow'), 'snow'], [/^(freezing_level_height|snowfall_height)$/, sampled('zero'), 'zero'], [/^wave_height$/, sampled('waves'), 'waves'], [/^dust$/, sampled('dust'), 'dust'],
  [/^cloud_cover_low$/, veil(1)], [/^cloud_cover_(mid|high)$/, veil(0)], [/^cloud_cover$/, veil(.5)],
];
const oursFor = info => info.special ? info.like ? oursFor(describe(info.like)) : undefined : OURS.find(([pattern, , , fits = () => true]) => pattern.test(info.name) && fits(info));
const made = new Map();
export function scaleFor(info, theme) { const ours = oursFor(info); if (!ours) return null; const key = theme + ours[0]; if (!made.has(key)) made.set(key, { unit: info.unit, ...ours[1](theme) }); return made.get(key); }
// The numbers under a legend, [[as written, 0 to 1]]: round ones in the unit shown, few and apart.
export function marksFor(info, scale, { to, from } = unitOf(info)) {
  const log = scale.by === 'log', of = v => log ? Math.log(v) : v, low = of(scale.stops[0][0]), high = of(scale.stops.at(-1)[0]), place = v => (of(v) - low) / (high - low), layer = oursFor(info)?.[2], wind = windy(info);
  let list;
  if (layer) list = marksOf(layer, SCALES[layer].marks).map(([text, v]) => [text, wind ? v / 3.6 : v]);
  else {
    const a = to(scale.stops[0][0]), b = to(scale.stops.at(-1)[0]); let wanted;
    if (log) { const from10 = Math.floor(Math.log10(a)), all = Array.from({ length: Math.ceil(Math.log10(b)) - from10 + 1 }, (_, i) => 10 ** (from10 + i)); wanted = all.length > 4 ? all : all.flatMap(v => [v, 3 * v]); }
    else { const raw = (b - a) / 6, power = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(k => k * power).find(s => s >= raw) ?? raw; wanted = Array.from({ length: 12 }, (_, i) => (Math.ceil(a / step - 1e-9) + i) * step); }
    list = wanted.map(v => [+v.toPrecision(4), from(v)]);
  }
  let last = -1;
  return list.map(([text, v]) => [String(text).replace('-', '−'), place(v)]).filter(([, q]) => { if (!(q >= .03 && q <= .97) || q - last < .15) return false; last = q; return true; });
}
const windy = info => info.unit === 'm/s' && (info.kind === 'wind' || /^wind_gusts/.test(info.name)), unitOf = info => shownIn(info.unit, windy(info), info.difference);

// ---- Names ----
// A limit is in the units chosen too.
function levelText(d) {
  const limit = d.level?.match(/^([<>]) (\d+) (.+)$/);
  if (limit) { const [, sign, n, unit] = limit, { to, unit: shown } = unit === '°C' ? { to: d.difference ? warmthBy : warmth, unit: shownIn('°C').unit } : unit === 'km/h' ? { ...shownIn('m/s', true), to: v => shownIn('m/s', true).to(v / 3.6) } : { to: v => v, unit }; return `${sign} ${+to(+n).toFixed(unit === '°C' ? 1 : 0)} ${shown}`; }
  return d.special === 'members' && d.level ? t(d.level) : d.level?.replace(/(\d)([a-z])/i, '$1 $2') ?? '';
}
// The level where people are goes without saying.
const nameOf = (variable, d = describe(variable)) => [t(d.title), /^(2|10)m$/.test(d.level) ? '' : levelText(d)].filter(Boolean).join(', ');
const waysOf = d => Object.keys(WAYS).filter(w => d.kind === 'wind' || w === 'colors' || w === 'lines');
// How a map is shown alone; and over the colours of another.
const alone = d => d.kind === 'wind' ? ['colors', 'motion'] : d.lines ? ['colors', 'lines'] : ['colors'], over = d => d.kind === 'wind' ? ['motion'] : ['lines'];

// `box`: the page of the list; `theme()`; `inks()` (stack.js); signOf(name): the sign of one of Aer's maps; `stamp(ms)`, `day(ms)`: a day of the week and hour, a date and hour, in words;
// `onChoose()`: another choice, to be shown; `onState()`: something new to say of it; `onRest(on)`: the moving wind rests; `make`: makes the fields.
export function createMoreMaps({ box, remembered, remember, theme, inks, signOf, say, stamp, day, centre, weeks, onChoose, onState, onRest, onLoad, onBack, onClose, make, weather = keptWeather(omWeather()) }) {
  let state = remembered('more', null), names = new Set(), times = [], opened = null, trouble = null, stack = null, count = 0, all = [], from = [], listed = false, stillAt = null, loading = null, adding = false, fresh = false, week = null;
  if (!state?.model || !Array.isArray(state.maps) || !state.maps.every(m => typeof m?.variable === 'string' && Array.isArray(m.as))) state = { model: 'ecmwf_ifs025', chart: 'z500_t850', maps: mapsOfChart('z500_t850') };
  const give = m => ({ ...m, id: m.id ?? `m${++count}` }), status = new Map();
  state.maps = state.maps.slice(0, MOST).map(({ id, ...m }) => give(m));
  const save = () => remember('more', { ...state, maps: state.maps.map(({ id, ...m }) => m) });
  const weekly = () => state.model === WEEKLY, options = () => choices([...names].filter(n => { const d = describe(n); return d.member === null && (!weekly() || d.special === 'weeks'); }));
  const groups = () => weekly() ? WEEKS : { ...MEMBERS, ...KINDS };
  // The level of a variable to begin with: that of the map shown, where people are, in the middle of the air, or the first.
  const levelOf = ({ options }, wanted) => (options.find(o => o.level && o.level === wanted) ?? options.find(o => o.level === '2m' || o.level === '10m' || o.level === null) ?? options.find(o => o.level === '500hPa') ?? options[0]).name;
  const main = () => state.maps.find(m => m.as.includes('colors')) ?? state.maps[0];

  // The variables and times of the model. What was chosen and is not there gives way to its like, or goes.
  const load = () => { const { model } = state; if (loading?.model !== model) { const mine = loading = { model, done: read(model).finally(() => { if (loading === mine) loading = null; }) }; } return loading.done; };
  async function read(model) {
    const got = await Promise.allSettled(modelsOf(model).map(m => weather.latest(m))); if (state.model !== model) return load();
    from = got.flatMap((r, k) => r.status === 'fulfilled' ? [{ model: modelsOf(model)[k], ...r.value }] : []);
    if (!from.length) { trouble = got[0].reason; names = new Set(); times = []; opened = null; render(); return; }
    trouble = null; const every = [...new Set(from.flatMap(m => m.variables))], runs = from.map(m => m.run).join(); times = [...new Set(from.flatMap(m => m.times))].sort((a, b) => a - b);
    if (opened === `${model}|${runs}`) return;
    opened = `${model}|${runs}`; names = new Set([...every, ...derivable(every), ...from.flatMap(m => ofMembers(m.variables, m.times[1] - m.times[0]))]);
    for (const n of [...names]) { const w = n.match(/^wind_(?:speed|direction|u_component|v_component)_(.+)$/); if (w && describe(n).kind === 'wind') names.add(`wind_speed_${w[1]}`); }
    const list = options(), before = state.maps.map(m => m.variable).join();
    // An ensemble chosen anew begins with what its forecasts say together.
    if (fresh && [...names].some(n => describe(n).special === 'members')) state.maps = [];
    fresh = false;
    state.maps = state.maps.flatMap(m => { if (names.has(m.variable)) return [m]; const d = describe(m.variable), like = list.find(c => c.title === d.title); return like ? [{ ...m, variable: levelOf(like, d.level) }] : []; }); tellWeeks();
    if (!state.maps.length) { const title = Object.values(groups()).flat().map(([k]) => k).find(k => list.some(c => c.title === k)), one = list.find(c => c.title === title) ?? list[0]; if (one) state.maps = [give({ variable: levelOf(one), as: alone(describe(one.options[0].name)) })]; }
    if (state.maps.map(m => m.variable).join() !== before) delete state.chart;
    save(); render(); onLoad();
  }
  const put = () => stack?.show(state.maps.map(m => ({ id: m.id, model: state.model, variable: m.variable, as: m.as, scale: m.scale })), stillAt);
  function chosen() { adding = false; save(); render(); onChoose(); }
  // ---- The weeks: each from Monday to Sunday, in UTC; the first that is not over, if none was chosen ----
  const weekNow = () => { const all = times.filter(w => w + WEEK > Date.now()); return all.includes(week) ? week : all[0] ?? times.at(-1) ?? null; };
  const weekText = w => new Intl.DateTimeFormat(getLanguage(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).formatRange(w, w + WEEK - 864e5);
  function tellWeeks() {
    const all = weekly() ? times.filter(w => w + WEEK > Date.now()) : [], now = weekNow(); weeks.setAttribute('aria-label', t('Week'));
    weeks.replaceChildren(...all.map(w => { const b = make1('button', { type: 'button', textContent: weekText(w), onclick: () => { week = w; tellWeeks(); [...weeks.children].find(e => e.getAttribute('aria-pressed') === 'true')?.focus({ preventScroll: true }); onChoose(); } }); b.setAttribute('aria-pressed', String(w === now)); return b; }));
    weeks.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // ---- The page of the list ----
  const make1 = (tag, more = {}, ...inside) => { const e = Object.assign(document.createElement(tag), more); e.append(...inside); return e; };
  const keyed = (e, key, label = null) => { e.dataset.key = key; if (label) { e.setAttribute('aria-label', label); e.title = label; } return e; };
  const svg = path => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`, CROSS = svg('<path d="M6 6l12 12M18 6 6 18"/>');
  const fill = (select, groups, value) => { select.replaceChildren(...groups.flatMap(([label, list]) => { const made = list.map(([v, text]) => make1('option', { value: v, textContent: text })); return label ? [made.length ? Object.assign(make1('optgroup', {}, ...made), { label }) : ''] : made; })); select.value = value; return select; };
  const head = make1('div', { className: 'more-head' }), model = keyed(make1('select'), 'model'), about = make1('p', { className: 'more-about' }), list = make1('ul', { className: 'more-shown' }), rest = make1('div'), foot = make1('div', { className: 'more-add' });
  box.append(head, model, about, list, rest, foot);
  model.onchange = () => { state.model = model.value; opened = null; adding = false; fresh = true; week = null; status.clear(); save(); onChoose(); };
  const inBox = (b, [lat, lon]) => !b || lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];
  function models() {
    const here = centre(), known = m => COMPOSITES[m] || !all.length || all.includes(m), first = FIRST.filter(([m, b]) => known(m) && inBox(b, here) || m === state.model).map(([m]) => m), makers = new Map();
    for (const m of [...new Set([...all, ...(first.includes(state.model) ? [] : [state.model])])]) { if (LEFT_OUT.test(m) || COMPOSITES[m]) continue; const by = makerOf(m); if (!makers.has(by)) makers.set(by, []); makers.get(by).push([m, t(modelTitle(m))]); }
    const titled = m => [m, t(modelTitle(m))], others = Object.keys(COMPOSITES).filter(m => !first.includes(m)).map(titled);
    fill(model, [[t('Best here'), first.map(titled)], ...[...makers].sort((a, b) => a[0].localeCompare(b[0])).map(([by, list]) => [by, list.filter(([m]) => !first.includes(m)).sort((a, b) => a[1].localeCompare(b[1]))]), [t('Several together'), others]], state.model);
    model.setAttribute('aria-label', t('Model'));
  }
  let abouts = '';
  async function tellAbout() {
    const key = abouts = [state.model, times.at(-1), getLanguage()].join(), until = times.length ? say('until {1}', weekly() ? weekText(times.at(-1)).split(/\s*–\s*/).at(-1) : day(times.at(-1))) : ''; about.textContent = until;
    try {
      const all = await Promise.all(from.map(f => stackOf().outline(f.model, describe(f.variables[0]).kind === 'wind' ? null : f.variables[0]))); if (key !== abouts || !all.length) return;
      const km = all.map(o => o.cell * 111), text = v => v < 5 ? String(+v.toFixed(1)) : String(Math.round(v)), a = text(Math.min(...km)), b = text(Math.max(...km));
      about.textContent = [all.some(o => o.global) && t('The whole world'), `${a === b ? a : `${a}–${b}`} km`, until].filter(Boolean).join(' · ');
    } catch { /* only how far it goes */ }
  }
  function row(m) {
    const d = describe(m.variable), of = options().find(c => c.options.some(o => o.name === m.variable)), name = nameOf(m.variable, d), id = m.variable;
    const levels = of?.options.length > 1 ? keyed(fill(make1('select'), [[null, of.options.map(o => [o.name, levelText(describe(o.name)) || t('Ground')])]], m.variable), `level ${id}`, `${t('Level')}: ${t(d.title)}`) : ''; if (levels) levels.onchange = () => level(levels.value, m);
    const ways = make1('div', { className: 'ways' }, ...waysOf(d).map(w => { const b = keyed(make1('button', { type: 'button', textContent: t(WAYS[w]), onclick: () => way(m, w) }), `${w} ${id}`); b.setAttribute('aria-pressed', String(m.as.includes(w))); b.setAttribute('aria-label', `${name}: ${t(WAYS[w])}`); return b; }));
    const away = keyed(make1('button', { type: 'button', className: 'away', innerHTML: CROSS, onclick: () => { state.maps = state.maps.filter(o => o !== m); delete state.chart; chosen(); } }), `away ${id}`, say('Remove {1}', name)); away.hidden = state.maps.length < 2;
    return make1('li', {}, make1('b', { textContent: t(d.title) }), levels || make1('span'), away, ways);
  }
  function kinds(entries) {
    const shown = new Map(state.maps.map(m => [describe(m.variable).title, m])), lead = main();
    return entries.map(([title, sign]) => { const b = keyed(make1('button', { type: 'button', innerHTML: sign ? signOf(sign) : '' }, make1('span', { textContent: t(title) })), `kind ${title}`), m = shown.get(title); b.dataset.kind = title; b.setAttribute('aria-pressed', String(!!m)); b.disabled = adding && !!m; if (m) b.toggleAttribute(m === lead ? 'data-first' : 'data-second', true); return b; });
  }
  function render() {
    if (!listed) return;
    const { activeElement: on } = document, key = box.contains(on) ? on.dataset.key : null, opened = rest.querySelector('details')?.open, slid = rest.querySelector('.charts')?.scrollLeft;
    const button = (key, label, path, onclick) => keyed(make1('button', { type: 'button', className: 'icon', innerHTML: svg(path), onclick }), key, label);
    head.replaceChildren(button('back', t('All maps'), '<path d="m15 5-7 7 7 7" stroke-linejoin="round"/>', onBack), make1('h2', { textContent: t('More maps') }), button('close', t('Close'), '<path d="M6 6l12 12M18 6 6 18"/>', onClose));
    models(); tellAbout();
    list.replaceChildren(...[...state.maps].reverse().map(row)); list.setAttribute('aria-label', t('On the map'));
    const found = new Set(options().map(c => c.title)), own = id => /^(weeks|members)_/.test(id), charts = Object.keys(CHARTS).filter(id => chartFits(id, names)).sort((a, b) => own(b) - own(a)), others = [...found].filter(x => !USUAL.has(x)).sort((a, b) => t(a).localeCompare(t(b)));
    const grid = make1('div', { className: 'kinds' });
    let first = true;
    for (const [title, entries] of Object.entries(groups())) { const there = entries.filter(([k]) => found.has(k)); if (!there.length) continue; grid.append(make1('h3', { textContent: t(title) }), ...kinds(there)); if (first && title in MEMBERS) grid.append(make1('p', { className: 'more-note', textContent: t('The maps below are of one of the forecasts') })); first = false; }
    rest.replaceChildren(...(trouble ? [make1('p', { className: 'more-note', textContent: t(navigator.onLine === false ? 'The map needs a connection' : 'The forecast did not load') })] : []),
      ...(charts.length ? [make1('h3', { textContent: t('Together') }), make1('div', { className: 'charts' }, ...charts.map(id => { const b = keyed(make1('button', { type: 'button', textContent: t(CHARTS[id][0]), onclick: () => { state.maps = mapsOfChart(id).map(give); state.chart = id; chosen(); } }), `chart ${id}`); b.setAttribute('aria-pressed', String(state.chart === id)); return b; }))] : []),
      ...(found.size ? [grid] : []),
      ...(others.length ? [Object.assign(make1('details', {}, make1('summary', { textContent: t('All the others') }), make1('div', { className: 'kinds' }, ...kinds(others.map(x => [x])))), { open: !!opened })] : []));
    // One more map: the next one chosen goes over those there are.
    const PLUS = svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>'), plus = keyed(make1('button', { type: 'button', innerHTML: adding ? CROSS : PLUS, onclick: () => { adding = !adding; render(); } }, make1('span', { textContent: t(adding ? 'Cancel' : 'Add a map') })), 'add'); plus.setAttribute('aria-pressed', String(adding));
    foot.replaceChildren(...(adding ? [make1('b', { textContent: t('Choose the map to add') })] : []), plus); foot.hidden = !found.size || state.maps.length >= MOST; box.classList.toggle('adding', adding);
    if (slid) rest.querySelector('.charts').scrollLeft = slid;
    if (key) [...box.querySelectorAll('[data-key]')].find(e => e.dataset.key === key)?.focus({ preventScroll: true });
  }
  function level(variable, m = main()) { if (!m) return; m.variable = variable; delete state.chart; chosen(); }
  // One map at most has colours, but for the sets that are made of them.
  const colourless = but => { for (const m of state.maps) if (m !== but && m.as.includes('colors')) { m.as = m.as.filter(w => w !== 'colors'); if (!m.as.length) m.as = over(describe(m.variable)); delete m.scale; } };
  function way(m, w) { const as = m.as.includes(w) ? m.as.filter(x => x !== w) : [...m.as, w]; if (!as.length) return; if (w === 'colors' && as.includes(w)) colourless(m); m.as = as; delete state.chart; chosen(); }
  function pick(title, add) {
    const of = options().find(c => c.title === title), has = state.maps.find(m => describe(m.variable).title === title); if (!of) return; delete state.chart;
    if (add && has) { if (state.maps.length > 1) state.maps = state.maps.filter(m => m !== has); }
    else if (add && state.maps.length) { const d = describe(of.options[0].name), variable = levelOf(of, describe(main().variable).level); state.maps = [...state.maps.slice(state.maps.length >= MOST ? 1 : 0), give({ variable, as: state.maps.some(m => m.as.includes('colors')) ? over(d) : alone(d) })]; if (!state.maps.some(m => m.as.includes('colors'))) state.maps[0].as = ['colors', ...state.maps[0].as.filter(w => w !== 'lines')]; }
    else { const variable = has?.variable ?? levelOf(of, main() && describe(main().variable).level); state.maps = [give({ variable, as: alone(describe(variable)) })]; }
    chosen();
  }
  // Held down, or chosen with a key held: added to those there are.
  let timer = 0, down = null, held = false; const letGo = () => { clearTimeout(timer); down = null; };
  rest.onpointerdown = e => { const b = e.target.closest('[data-kind]'); letGo(); held = false; if (!b || e.button) return; down = { x: e.clientX, y: e.clientY, when: e.timeStamp, kind: b.dataset.kind }; timer = setTimeout(hold, HOLD_MS); };
  function hold() { const { kind } = down; letGo(); held = true; pick(kind, true); }
  rest.onpointermove = e => { if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) letGo(); };
  rest.onpointerup = rest.onpointercancel = e => { if (down && e.type === 'pointerup' && e.timeStamp - down.when >= HOLD_MS) hold(); letGo(); };
  rest.oncontextmenu = e => { if (e.target.closest('[data-kind]')) e.preventDefault(); };
  rest.onclick = e => { const b = e.target.closest('[data-kind]'); if (!b) return; if (held) { held = false; return; } pick(b.dataset.kind, adding || e.shiftKey || e.metaKey || e.ctrlKey); };

  // ---- On the map ----
  let map = null; const fields = keptFields(make);
  const stackOf = () => stack ?? { outline: (model, variable) => fields({ outline: model, variable }).then(([o]) => o) };
  return {
    // The page of the list is there, or not.
    async list(on) {
      listed = on; adding = false; if (!on) return; render();
      if (!all.length) { try { all = await weather.models(); } catch (error) { console.info('Models:', error?.message); } if (listed) models(); }
      await load();
    },
    render() { render(); tellWeeks(); }, load,
    // ECMWF's weeks have a row of their own instead of the hours: the time of the one shown, in words too.
    get weekly() { return weekly(); }, get week() { return weekNow(); }, weekText: () => weekNow() === null ? '' : weekText(weekNow()), firstWeek() { week = null; tellWeeks(); },
    get failed() { return !!trouble || state.maps.some(m => status.get(m.id)?.state === 'failed'); }, get times() { return times; }, get state() { return state; }, get loading() { return !!stack?.loading; }, get stack() { return stack; },
    title: () => state.chart ? t(CHARTS[state.chart][0]) : main() ? nameOf(main().variable) + (state.maps.length > 1 ? ` +${state.maps.length - 1}` : '') : t('More maps'),
    // The levels of the first map, for the list beside the map's name; few others are as useful there.
    levels() { const m = main(), of = m && !state.chart && options().find(c => c.options.some(o => o.name === m.variable)); return of && of.options.length > 1 ? of.options.map(o => [o.name, levelText(describe(o.name)) || t('Ground')]) : []; },
    get level() { return main()?.variable ?? ''; }, setLevel: v => level(v),
    // On `map`, at a time (ms); 
    show(on, time) {
      if (!stack) { map = on; stack = weatherStack(map, { weather, make: fields, under: 'relief', over: 'villages', inks, scaleOf: info => scaleFor(info, theme()), unitOf, onRest, onState: (id, s) => { status.set(id, s); onState(); } }); }
      stillAt = time; put();
    },
    hide() { if (stack) { stack.show([], stillAt); status.clear(); } },
    rest: () => stack?.rest(),
    // Not for what takes all forecasts of an ensemble: that is too much to fetch unasked.
    ahead: at => { if (!state.maps.some(m => describe(m.variable).special === 'members')) return stack?.ahead(weekly() ? times.filter(w => w > stillAt).slice(0, 2) : at); },
    // What is said of the maps shown, in the box of the legend.
    legend(into, past) {
      const add = (tag, text, name = '') => { const e = make1(tag, { textContent: text, className: name }); into.append(e); return e; };
      if (trouble) { add('small', t(navigator.onLine === false ? 'The map needs a connection' : 'The forecast did not load')); return; }
      const runs = new Map(), notes = new Set();
      for (const m of [...state.maps].reverse()) {
        const s = status.get(m.id), d = describe(m.variable), { unit } = unitOf(d), name = [nameOf(m.variable, d), unit].filter(Boolean).join(', '), { as } = m, scale = m.scale ?? scaleFor(d, theme()) ?? d.scale ?? s?.scale;
        if (as.includes('colors') && scale) {
          const ramp = make1('i'), marks = make1('div', { className: 'rates inner' }), { stops, by } = scale, of = v => by === 'log' ? Math.log(v) : v, low = of(stops[0][0]), high = of(stops.at(-1)[0]);
          ramp.style.background = `linear-gradient(90deg,${stops.map(([v, r, g, b, a = 255]) => `rgba(${r},${g},${b},${(a / 255).toFixed(2)}) ${((of(v) - low) / (high - low) * 100).toFixed(1)}%`).join(',')})`;
          for (const [text, q] of marksFor(d, scale)) { const mark = make1('span', { textContent: text }); mark.style.left = `${q * 100}%`; marks.append(mark); }
          into.append(make1('div', { className: 'whole' }, make1('b', { textContent: name }), ramp, marks));
        } else { const line = add('div', '', `line${as.includes('lines') ? '' : ' bare'}`); line.append(make1('span', { textContent: name })); if (as.includes('lines') && s?.step) line.append(make1('small', { textContent: say('A line every {1}', `${+s.step.toFixed(4)} ${unit}`.trim()) })); }
        if (as.includes('arrows')) into.append(make1('div', { className: 'swatches whole' }, ...arrowSwatches(inks(), /hPa$/.test(d.level ?? ''), v => String(Math.round(unitOf(d).to(v / 3.6))))));
        if (!s || s.state === 'loading') notes.add(t(d.special === 'members' ? 'Reading all forecasts…' : 'Loading…')); else if (s.state === 'failed') notes.add(t(navigator.onLine === false ? 'The map needs a connection' : /no |not known|nothing/i.test(s.error?.message ?? '') ? 'No forecast here at this time' : 'The forecast did not load'));
        else if (s.state === 'empty') notes.add(t(past ? 'The maps do not go back in time' : s.bounds ? 'This model does not reach here' : 'No forecast here at this time'));
        for (const f of s?.from ?? []) if (s.state === 'shown') { runs.set(f.model, f); if (d.day) add('small', `${stamp(f.time)} – ${stamp(f.time + 864e5)}`, 'span'); if (/_efi$/.test(d.name)) notes.add(t('From −1 to 1: how far from the usual forecasts of the season')); }
      }
      for (const text of notes) add('small', text, 'none');
      const at = [...new Set([...runs.values()].map(f => f.time))]; if (at.length === 1 && Math.abs(at[0] - stillAt) >= 60e3) add('small', stamp(at[0]), 'span');
      if (runs.size) { const each = [...runs.values()]; add('small', each.length > 1 ? t(modelTitle(state.model)) : say('{1}, run of {2}', t(modelTitle(each[0].model)), stamp(each[0].run))); }
    },
  };
}

// A page of weather maps: any variable of any model, as many at once as wanted. Its links are those of maps.open-meteo.com
// (link.js). What is on the map is weatherStack's (stack.js); here are only the choices.
import { mapStyle } from '../aer/map.js';
import { derivable, Missing } from '../js/omweather.js';
import { describe, choices, shades, modelTitle, makerOf, modelsOf, COMPOSITES } from '../js/omcatalog.js';
import { weatherStack, nearestTime } from './stack.js';
import { readLink, writeLink, CHARTS, chartFits, chartOf, mapsOfChart, waysFor } from './link.js';
await import('../terra/vendor/maplibre-gl.js').catch(() => {});

const $ = id => document.getElementById(id), make = (tag, more = {}, ...inside) => { const e = Object.assign(document.createElement(tag), more); e.append(...inside); return e; };
const WAYS = { colors: 'Colours', lines: 'Lines', motion: 'Motion', arrows: 'Arrows' }, HOUR = 3600e3;
const state = readLink(location.search, location.hash); let times = [], names = new Set(), count = 0, playing = 0, turn = 0;
for (const m of state.maps) m.id = `m${++count}`;
const map = new globalThis.maplibregl.Map({ container: 'map', style: mapStyle('light'), center: [state.view[2], state.view[1]], zoom: state.view[0], minZoom: 0, maxZoom: 14, attributionControl: false });
map.addControl(new globalThis.maplibregl.NavigationControl({ showCompass: true }), 'top-right');
const status = new Map(), stack = weatherStack(map, { before: 'shores', onState: (id, s) => { status.set(id, s); if (s.state === 'failed') console.info('Map:', s.error?.message); told(); } }), { weather } = stack;
globalThis.weatherMaps = { map, stack, state };

const level = d => [d.level?.replace(/(\d)([a-z])/i, '$1 $2'), d.member !== null && `member ${d.member}`].filter(Boolean).join(' · '), nameOf = variable => { const d = describe(variable); return [d.title, level(d)].filter(Boolean).join(', '); };
const when = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const number = v => Math.abs(v) >= 100 ? v.toFixed(0) : String(+v.toFixed(Math.abs(v) < 1 ? 2 : 1));
function save() { const c = map.getCenter(); history.replaceState(null, '', writeLink({ ...state, view: [map.getZoom(), c.lat, c.wrap().lng] })); }
// What the maps say of themselves, and their colours.
function told() {
  const states = state.maps.map(m => status.get(m.id)?.state), loading = states.includes('loading');
  for (const m of state.maps) { const s = status.get(m.id), at = s?.from?.[0], line = document.querySelector(`[data-map="${m.id}"] small`); if (line) line.textContent = s?.state === 'failed' ? (/no |not known|nothing/i.test(s.error?.message ?? '') ? 'Not in this model at this time' : 'Could not be loaded') : s?.state === 'empty' ? 'Nothing here at this time' : s?.state === 'loading' ? 'Loading…' : at ? `Run of ${when.format(at.run)}` : ''; }
  document.body.toggleAttribute('data-loading', loading);
  $('legend').replaceChildren(...[...state.maps].reverse().filter(m => m.as.includes('colors') && status.get(m.id)?.scale).map(m => {
    const { scale, info } = status.get(m.id), { colors, low, high, log } = shades(scale), canvas = make('canvas', { width: colors.length / 4, height: 1 }); canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(colors), colors.length / 4, 1), 0, 0);
    let last = -1; const marks = scale.stops.map(([v]) => [v, ((log ? Math.log(v) : v) - low) / (high - low)]).filter(([, q]) => { if (q - last < .11 || q < .03 || q > .97) return false; last = q; return true; });
    return make('div', {}, make('p', {}, make('span', { textContent: nameOf(m.variable) }), make('span', { textContent: info.unit })), canvas, make('div', { className: 'marks' }, ...marks.map(([v, q]) => { const i = make('i', { textContent: number(v) }); i.style.left = `${q * 100}%`; return i; })));
  }));
}
function show() { stack.show(state.maps.map(m => ({ ...m, model: m.model ?? state.model, run: m.model ? null : state.run })), state.time); save(); told(); }
const fill = (select, groups, value) => { select.replaceChildren(...groups.map(([label, options]) => { const all = options.map(([v, text, disabled = false]) => make('option', { value: v, textContent: text, disabled })); return label ? make('optgroup', { label }, ...all) : all; }).flat()); select.value = value; };
function list() {
  const all = choices(names);
  $('maps').replaceChildren(...[...state.maps].reverse().map(m => {
    const d = describe(m.variable), i = state.maps.indexOf(m), of = all.find(c => c.options.some(o => o.name === m.variable));
    const button = (textContent, label, onclick, disabled = false) => { const b = make('button', { type: 'button', textContent, title: label, onclick, disabled }); b.setAttribute('aria-label', label); return b; };
    const move = by => () => { state.maps.splice(i, 1); state.maps.splice(i + by, 0, m); list(); show(); };
    const ways = Object.entries(WAYS).filter(([w]) => d.kind === 'wind' || w === 'colors' || w === 'lines').map(([w, text]) => { const b = button(text, `${nameOf(m.variable)}: ${text.toLowerCase()}`, () => { m.as = m.as.includes(w) ? m.as.filter(x => x !== w) : [...m.as, w]; list(); show(); }); b.setAttribute('aria-pressed', m.as.includes(w)); return b; });
    const strength = make('input', { type: 'range', min: 10, max: 100, value: (m.opacity ?? .8) * 100, title: 'Strength of the colours', oninput: e => { m.opacity = e.target.value / 100; stack.fade(m.id, m.opacity); } }); strength.setAttribute('aria-label', 'Strength of the colours');
    const levels = make('select', { onchange: e => { m.variable = e.target.value; list(); show(); } }); levels.setAttribute('aria-label', 'Level'); if (of) fill(levels, [[null, of.options.map(o => [o.name, level(describe(o.name)) || 'Ground'])]], m.variable);
    const own = make('select', { onchange: e => { if (e.target.value) m.model = e.target.value; else delete m.model; list(); show(); } }); own.setAttribute('aria-label', 'Model of this map'); own.append(make('option', { value: '', textContent: 'Model as above' }), ...[...$('model').children].map(c => c.cloneNode(true))); own.value = m.model ?? '';
    const item = make('li', {}, make('div', { className: 'head' }, make('b', { textContent: nameOf(m.variable) }), button('↑', 'Over the next one', move(1), i === state.maps.length - 1), button('↓', 'Under the next one', move(-1), i === 0), button('×', 'Remove', () => { state.maps.splice(i, 1); status.delete(m.id); list(); show(); })), make('small'), make('div', { className: 'ways' }, ...ways, strength), make('div', { className: 'more' }, ...(of?.options.length > 1 ? [levels] : []), own));
    item.dataset.map = m.id; return item;
  }));
  fill($('add'), [[null, [['', 'A map…']]], [null, all.map(c => [(c.options.find(o => ['2m', '10m', null].includes(describe(o.name).level)) ?? c.options[0]).name, c.title])]], '');
  const chart = chartOf(state.maps); fill($('chart'), [[null, [['', 'Own choice']]], [null, Object.entries(CHARTS).map(([id, [title]]) => [id, title, !chartFits(id, names)])]], chart ?? '');
}
// The times and variables of the chosen model and run.
async function open() {
  const mine = ++turn; $('note').textContent = '';
  try {
    const metas = (await Promise.allSettled(modelsOf(state.model).map(m => state.run ? weather.run(m, state.run) : weather.latest(m)))).filter(r => r.status === 'fulfilled').map(r => r.value); if (mine !== turn) return;
    if (!metas.length) { if (state.run) { state.run = null; $('note').textContent = 'This run is no longer there: the newest one is shown.'; await open(); $('note').textContent ||= 'This run is no longer there: the newest one is shown.'; return; } throw new Missing(state.model); }
    times = [...new Set(metas.flatMap(m => m.times))].sort((a, b) => a - b); const every = metas.flatMap(m => m.variables); names = new Set([...every, ...derivable(every)]);
    for (const n of [...names]) { const w = n.match(/^wind_(?:speed|direction|u_component|v_component)_(.+)$/); if (w && describe(n).kind === 'wind') names.add(`wind_speed_${w[1]}`); }
    state.time = nearestTime(times, state.time ?? Date.now()) ?? (state.time === null || state.time > times.at(-1) ? times.at(-1) : times[0]);
    $('hour').max = times.length - 1; hour(); list(); show();
    const runs = await weather.runs(modelsOf(state.model)[0]).catch(() => []); if (mine !== turn) return; if (state.run && !runs.includes(state.run)) runs.push(state.run);
    fill($('run'), [[null, [['', 'Newest'], ...runs.map(r => [String(r), when.format(r)])]]], String(state.run ?? ''));
  } catch (error) { if (mine !== turn) return; console.info('Maps:', error?.message); $('note').textContent = error instanceof Missing || error.status === 404 ? 'This model is not there.' : 'The forecasts could not be loaded. Is there a connection?'; times = []; list(); }
}
function hour() { const i = times.indexOf(state.time); $('hour').value = i; $('when').textContent = state.time === null ? '' : when.format(state.time); $('hour').setAttribute('aria-valuetext', $('when').textContent); $('before').disabled = i <= 0; $('after').disabled = i >= times.length - 1; }
let soon = 0; const go = i => { if (!times[i]) return; state.time = times[i]; hour(); clearTimeout(soon); soon = setTimeout(show, 60); };
$('hour').oninput = e => go(+e.target.value); $('before').onclick = () => go(times.indexOf(state.time) - 1); $('after').onclick = () => go(times.indexOf(state.time) + 1); $('time').onsubmit = e => e.preventDefault();
// The next time comes when this one is drawn; those after it are fetched meanwhile.
function play(on) {
  clearInterval(playing); playing = 0; $('play').setAttribute('aria-pressed', on); $('play').textContent = on ? '❚❚' : '▶'; $('play').setAttribute('aria-label', on ? 'Pause' : 'Play'); if (!on) return;
  let since = 0; const tick = () => { if (document.hidden || document.body.hasAttribute('data-loading') || performance.now() - since < 450) return; since = performance.now(); const i = times.indexOf(state.time); go(i >= times.length - 1 ? 0 : i + 1); stack.ahead(times.slice(i + 2, i + 5)); }; playing = setInterval(tick, 90);
}
$('play').onclick = () => play(!playing);
$('model').onchange = e => { state.model = e.target.value; state.run = null; status.clear(); open(); };
$('run').onchange = e => { state.run = +e.target.value || null; open(); };
$('chart').onchange = e => { const maps = mapsOfChart(e.target.value); if (!maps) return; state.maps = maps.map(m => ({ ...m, id: `m${++count}` })); list(); show(); };
$('add').onchange = e => { if (!e.target.value) return; const variable = e.target.value, colours = state.maps.some(m => m.as.includes('colors')), ways = waysFor(variable); state.maps.push({ id: `m${++count}`, variable, as: colours ? (ways.includes('motion') ? ['motion'] : ['lines']) : ways }); list(); show(); };
map.on('moveend', save); map.on('error', e => console.info('Map:', e.error?.message));
const say = ({ point, lngLat }) => {
  const lines = [...state.maps].reverse().map(m => { const got = stack.valueAt(m.id, lngLat.lng, lngLat.lat); if (!got) return null; const d = describe(m.variable), from = got.wind && (Math.atan2(-got.wind[0], -got.wind[1]) * 180 / Math.PI + 360) % 360; return `${nameOf(m.variable)}: ${number(got.value)} ${d.unit}${got.wind ? ` from ${Math.round(from)}°` : ''}`; }).filter(Boolean);
  $('value').hidden = !lines.length; $('value').textContent = lines.join('\n'); $('value').style.left = `${Math.min(point.x, innerWidth - 220)}px`; $('value').style.top = `${point.y}px`;
};
map.on('mousemove', say); map.on('click', say); map.on('mouseout', () => { $('value').hidden = true; }); map.on('movestart', () => { $('value').hidden = true; });
addEventListener('hashchange', () => { const [z, lat, lon] = readLink('', location.hash).view; map.jumpTo({ center: [lon, lat], zoom: z }); });

function models(all) {
  const groups = new Map([['Together', Object.keys(COMPOSITES).map(id => [id, modelTitle(id)])]]); for (const m of all) { const by = makerOf(m); if (!groups.has(by)) groups.set(by, []); groups.get(by).push([m, modelTitle(m)]); }
  for (const g of groups.values()) g.sort((a, b) => a[1].localeCompare(b[1])); fill($('model'), [...groups].sort((a, b) => (b[0] === 'Together') - (a[0] === 'Together') || a[0].localeCompare(b[0])), state.model);
}
if (innerWidth < 600) $('panel').open = false;
models([...new Set([state.model, ...state.maps.map(m => m.model).filter(Boolean)])].filter(m => !COMPOSITES[m]));
weather.models().then(all => { models([...new Set([...all, state.model])].filter(m => !COMPOSITES[m])); list(); }).catch(error => console.info('Maps:', error.message));
open();

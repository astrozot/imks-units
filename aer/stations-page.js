// The stations' view: those nearest to the place, in a
// list, and the sheet of one of them: what it measures now, its last 24 hours,
// and its historical records.
import { t, getLocale } from '../js/i18n.js';
import { NETWORKS, stationsNear, seriesOf, heightOf, summary, hourly, distance, bearing } from './stations.js';
import { recordsOf } from './station-records.js';
import { warmth, windy, windUnit, leastWind, inUnits, chartHours, high, heightUnit, heightText } from './units.js';
import { dayChart, columns } from './daychart.js';

const MINUTE = 60e3, AGAIN = 5 * MINUTE, MOST = 25, LATE = 90;
const node = (tag, text = '', name = '') => { const e = document.createElement(tag); e.textContent = text; if (name) e.className = name; return e; };
const minus = text => String(text).replace(/^-(?=[\d.]*[1-9])/, '−').replace(/^-/, '');
const degrees = v => `${minus(warmth(v).toFixed(1))}°`, whole = v => minus(Math.round(v)), blowing = v => `${whole(windy(v))} ${windUnit()}`, amount = mm => `${mm < .05 ? '0' : mm < 100 ? mm.toFixed(1) : Math.round(mm)} mm`;
const link = (text, href) => { const a = node('a', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };

// `say`, `compass`: as app.js; clock(): the place's; place(): with its `name` and `ground`
// (m, or null while unknown); when(): the moment of the past to show (ms), or null for the latest; onMap(), onPlace(station).
export function createStationsPage({ section, sheet, say, compass, clock, place, when = () => null, onMap, onPlace }) {
  const list = section.querySelector('.station-list'), note = section.querySelector('.station-note');
  let stations = [], failed = [], key = '', asked = 0, state = '', seen = false, round = 0, open = null;
  const away = km => `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
  const where = s => `${away(s.distance)} ${compass(s.bearing)}`;
  const height = s => s.elevation === null ? '' : `${s.terrain ? '≈ ' : ''}${heightText(s.elevation)}`;
  const apart = s => { const { ground } = place(); return s.elevation === null || ground === null ? null : Math.round(s.elevation - ground); };
  const signed = m => `${m > 0 ? '+' : m < 0 ? '−' : '±'}${Math.abs(Math.round(high(m)))} ${heightUnit()}`;
  const age = at => { const m = Math.max(0, Math.round((Date.now() - at) / MINUTE)); return m < LATE ? say('{1} min ago', m) : say('{1} h ago', Math.round(m / 60)); };
  // The moment of what is shown; the last measurement as said for it.
  const nowOf = () => when() ?? Date.now(), ageOf = at => when() === null ? age(at) : clock().clock(at);
  const windText = now => `${blowing(now.wind)}${now.direction !== undefined && now.wind >= 2 ? ` ${compass(now.direction)}` : ''}`;

  // ---- The list ----
  function render() {
    const useful = stations.filter(s => s.now.temperature !== undefined || s.now.wind !== undefined), shown = useful.slice(0, MOST);
    list.replaceChildren(...shown.map(s => {
      const b = node('button', '', 'station'), about = node('span'), up = apart(s), values = node('span', '', 't'), { now } = s;
      b.type = 'button'; b.dataset.station = s.id;
      about.append(node('b', s.name), node('small', [where(s), height(s) && `${height(s)}${up === null ? '' : ` (${signed(up)})`}`, nowOf() - now.t > LATE * MINUTE && ageOf(now.t)].filter(Boolean).join(' · ')));
      values.append(node('b', now.temperature === undefined ? '–' : degrees(now.temperature)), node('small', [now.wind !== undefined && windText(now), now.rain >= .05 && amount(now.rain)].filter(Boolean).join(' · ')));
      b.append(about, values); b.onclick = () => show(s);
      return b;
    }));
    section.querySelector('h2 small').textContent = t(when() === null ? 'What they measure now, and how much higher or lower they are' : 'What they measured then, and how much higher or lower they are');
    note.textContent = state === 'loading' && !shown.length ? t('Looking for weather stations…') : state === 'shown' && !shown.length ? t(failed.length ? 'The weather stations are not available right now.' : when() === null ? 'No weather stations nearby.' : 'No measurements of that time nearby.') : failed.length ? say('Not available right now: {1}', failed.join(', ')) : '';
  }
  section.querySelector('.stations-on-map').onclick = () => onMap();
  // Asked only when the list is about to be seen.
  async function update() {
    const p = place(), then = when(), next = `${p.lat},${p.lon},${then}`;
    if (next !== key) { key = next; asked = 0; stations = []; failed = []; state = ''; round++; render(); }
    if (!seen || document.hidden || Date.now() - asked < AGAIN || then !== null && state === 'shown' && !failed.length) return;
    const mine = ++round; asked = Date.now(); state = 'loading'; render();
    const got = await stationsNear(p, { most: 12, ...(then === null ? {} : { now: then, past: true }), onUpdate: some => { if (mine === round && some.length >= stations.length) { stations = some; render(); } } }).catch(error => { console.warn('Stations:', error); return { stations: [], failed: [] }; });
    if (mine !== round) return;
    ({ stations, failed } = got); state = 'shown';
    if (failed.length) asked = Date.now() - AGAIN + MINUTE;
    render();
  }
  new IntersectionObserver(entries => { seen = entries.at(-1).isIntersecting; if (seen) update(); }, { rootMargin: '300px' }).observe(section);

  // ---- One station ----
  const facts = rows => { const dl = node('dl'); for (const [name, value, extra] of rows) { const row = node('div'), dd = node('dd', value); if (extra) dd.append(node('small', extra)); row.append(node('dt', name), dd); dl.append(row); } return dl; };
  function tiles(now, day) {
    const box = node('div', '', 'tiles'), has = q => now[q] !== undefined, between = day?.high && day.low ? `${degrees(day.low.value)} – ${degrees(day.high.value)}` : '';
    const add = (name, value, extra = '') => { const tile = node('div'); tile.append(node('small', t(name)), node('b', value)); if (extra) tile.append(node('span', extra)); box.append(tile); };
    if (has('temperature')) add('Temperature', degrees(now.temperature), between && say('{1} in 24 h', between));
    if (has('wind')) add('Wind', windText(now));
    if (has('gust') || day?.gust) add('Gusts', has('gust') ? blowing(now.gust) : '–', day?.gust ? say('up to {1} at {2}', blowing(day.gust.value), clock().clock(day.gust.t)) : '');
    if (has('rain') || day && day.rain !== null) add('Rain', day && day.rain !== null ? amount(day.rain) : amount(now.rain), day && day.rain !== null ? [t('in 24 h'), has('rain') && say('{1} in the last hour', amount(now.rain))].filter(Boolean).join(', ') : t('in the last hour'));
    if (has('humidity')) add('Humidity', `${whole(now.humidity)} %`, has('dew') ? say('dew point {1}', degrees(now.dew)) : '');
    const q = has('msl') ? 'msl' : 'pressure';
    if (has(q)) add(has('msl') ? 'Pressure at sea level' : 'Pressure at the station', `${now[q].toFixed(1)} hPa`, [Number.isFinite(day?.tendency) && say('{1} in 3 h', `${day.tendency >= .05 ? '+' : ''}${minus(day.tendency.toFixed(1))} hPa`), has('msl') && has('pressure') && say('{1} at the station', `${now.pressure.toFixed(1)} hPa`)].filter(Boolean).join(', '));
    if (has('snow')) add('Snow depth', `${whole(now.snow)} cm`);
    if (has('radiation')) add('Solar radiation', `${whole(now.radiation)} W/m²`);
    if (has('visibility')) add('Visibility', now.visibility >= 9.95 ? `${whole(now.visibility)} km` : `${now.visibility.toFixed(1)} km`);
    if (has('cloud')) add('Cloud cover', `${whole(now.cloud)} %`);
    return box;
  }
  const dated = ({ y, m, d }, options = {}) => new Date(Date.UTC(y ?? 2000, m - 1, d ?? 1)).toLocaleDateString(getLocale() ?? 'en-GB', { timeZone: 'UTC', month: 'short', ...(d ? { day: 'numeric' } : {}), ...(y ? { year: 'numeric' } : {}), ...options });
  function records(r) {
    const out = [node('h3', say('Historical records, {1}–{2}', r.from, r.to))];
    if (!r.same) out.push(node('p', say('This station has no long series. These are the records of {1}, {2} away{3}.', r.site.name, away(r.distance), r.site.elevation === null ? '' : ` ${say('at an elevation of {1}', heightText(r.site.elevation))}`), 'other'));
    const row = (name, record, text) => record ? [[t(name), text(record.value), dated(record.when)]] : [];
    out.push(facts([...row('Highest temperature', r.high, degrees), ...row('Lowest temperature', r.low, degrees), ...row('Wettest day', r.wet, amount), ...row('Strongest gust', r.gust, blowing), ...row('Deepest snow', r.snow, v => `${whole(v)} cm`)]));
    if (r.today) {
      const { high, low, warm, cold } = r.today, year = x => x.when.y ? ` (${x.when.y})` : '', today = node('p');
      today.append(node('b', `${dated({ m: high.when.m, d: high.when.d }, { month: 'long' })}: `), [warm !== null && cold !== null && say('mean lowest {1}, mean highest {2}', degrees(cold), degrees(warm)), say('at most {1}, at least {2}', `${degrees(high.value)}${year(high)}`, `${degrees(low.value)}${year(low)}`)].filter(Boolean).join('; '));
      out.push(today);
    }
    const means = r.months.some(m => m.warm !== null && m.cold !== null), rainy = r.months.some(m => m.rain !== null), grid = node('table'), head = node('tr'), line = (tr, tag, cells) => { for (const c of cells) tr.append(node(tag, c)); return tr; };
    grid.append(line(head, 'th', ['', t(means ? 'Mean min / max' : 'Mean'), t('Record max'), t('Record min'), ...(rainy ? [t('Rain, mm')] : [])]));
    r.months.forEach((m, i) => { const tr = node('tr'), name = node('th', dated({ m: i + 1 })); name.scope = 'row'; tr.append(name); grid.append(line(tr, 'td', [means ? m.warm === null || m.cold === null ? '–' : `${whole(warmth(m.cold))} / ${whole(warmth(m.warm))}°` : m.mean == null ? '–' : degrees(m.mean), '', '', ...(rainy ? [m.rain === null ? '–' : whole(m.rain)] : [])])); [m.high, m.low].forEach((x, k) => tr.children[k + 2].append(x ? degrees(x.value) : '–', x ? node('small', ` ${x.when.y}`) : '')); });
    const source = node('p', `${t('Records:')} `, 'sources'); source.append(link(r.source, r.url));
    const [first, last] = r.means, notes = [say(means ? 'Mean min / max: the average of the lowest and of the highest temperatures of each day, over the years {1}–{2}. Single days are often colder or warmer.' : 'Mean: the average temperature of the month, over the years {1}–{2}.', first, last), rainy && t('Rain: the average total of the month, over the same years.'), t('The records are of the whole series, each with its year.')];
    out.push(grid, node('p', notes.filter(Boolean).join(' '), 'table-note'), source);
    return out;
  }
  const body = sheet.querySelector('.sheet-body'), title = sheet.querySelector('h2');
  sheet.querySelector('.close').onclick = () => sheet.close();
  sheet.addEventListener('close', () => { open = null; });
  function draw() {
    if (!open) return;
    const { s, rows, history, at, end } = open, p = place(), up = apart(s), here = { ...s, distance: distance(p, s), bearing: bearing(p, s) }, day = Array.isArray(rows) ? summary(rows, end) : null, parts = [], scroll = sheet.scrollTop;
    title.textContent = s.name;
    parts.push(facts([[t('Distance'), away(here.distance), say('{1} of {2}', compass(here.bearing), p.name)],
      [t('Elevation'), height(s) || '–', [s.terrain && s.elevation !== null && t('from a terrain model'), up !== null && (up === 0 ? t('as high as the place') : say(up > 0 ? '{1} higher than the place' : '{1} lower than the place', heightText(Math.abs(up))))].filter(Boolean).join(', ')],
      [t('Measured'), clock().clock(s.now.t), at === null ? age(s.now.t) : clock().fullDay(s.now.t)]]), tiles(s.now, day));
    if (rows === null) parts.push(node('p', t(at === null ? 'Loading the last 24 hours…' : 'Loading the hours around it…')));
    else if (rows === 'failed' || !day?.hours && !rows.length) parts.push(node('p', t(at === null ? 'The last 24 hours are not available.' : 'The hours around it are not available.')));
    else {
      const h = hourly(rows, end), chart = node('div', '', 'chart'), wide = Math.max(280, Math.min(720, (sheet.clientWidth || 360) - 32)), title = t(at === null ? 'The last 24 hours' : 'The 24 hours around it');
      chart.innerHTML = dayChart({ ...h, hours: chartHours(h.hours), least: leastWind(), width: wide, text: { title: `${title}: ${t('Temperature')}, ${t('Rain')}, ${t('Wind')}`, temperature: inUnits(t('Temperature, °C')), rain: t('Rain, mm'), wind: inUnits(t('Wind, km/h')), gusts: t('gusts'), hour: clock().hour } });
      // The moment gone back to.
      if (at !== null) { const line = chart.querySelector('.cursor'); line.setAttribute('visibility', 'visible'); line.setAttribute('transform', `translate(${columns(h.start, h.end, wide).x(at).toFixed(1)} 0)`); }
      parts.push(node('h3', title), chart);
    }
    if (history === null) parts.push(node('h3', t('Historical records')), node('p', t('Looking for historical records…')));
    else if (history === 'failed') parts.push(node('h3', t('Historical records')), node('p', t('The historical records are not available right now.')));
    else if (!history) parts.push(node('h3', t('Historical records')), node('p', t('No long series within 60 km.')));
    else parts.push(...records(history));
    if (s.raw) parts.push(node('p', s.raw, 'raw'));
    const sources = node('p', `${t('Measurements:')} `, 'sources');
    [...new Set([s.source, ...s.also.map(a => a.source)])].forEach((id, i) => { const n = NETWORKS[id]; if (i) sources.append(' · '); sources.append(link(n.name, n.url)); if (n.licence) sources.append(` (${n.licence})`); });
    const choose = node('button', t('Forecast for this station'), 'wide'); choose.type = 'button'; choose.onclick = () => { sheet.close(); onPlace(s); };
    parts.push(sources, choose);
    body.replaceChildren(...parts); sheet.scrollTop = scroll;
  }
  function show(s) {
    // Of the past, twelve hours before and after.
    const at = when(), end = at === null ? Date.now() : Math.min(at + 12 * 60 * MINUTE, Date.now()), mine = open = { s, at, end, rows: null, history: null };
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0; draw();
    seriesOf(s, at === null ? {} : { now: end, past: true }).then(rows => { mine.rows = rows; }, error => { console.info('Station:', error.message); mine.rows = 'failed'; }).then(() => { if (open === mine) draw(); });
    (at === null ? heightOf(s) : Promise.resolve(null)).then(m => { if (m === null) return; s.elevation = m; s.terrain = false; if (open === mine) draw(); render(); }).catch(() => { /* that of the terrain stays */ });
    recordsOf(s).then(r => { mine.history = r ?? undefined; }, error => { console.info('Records:', error.message); mine.history = 'failed'; }).then(() => { if (open === mine) draw(); });
  }
  return { update, show, render() { render(); draw(); }, get stations() { return stations; } };
}

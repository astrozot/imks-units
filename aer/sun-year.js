// The Sun through a year at a place: for every day, when it is in view over the
// place's own skyline, and when it would be over a level horizon. The chart has the
// days across and the hours of the place's clock upwards; a tap marks a day with a
// bar and tells its times, the same as the almanac's.
import { sized } from '../js/textsize.js';
import { t } from '../js/i18n.js';
import { topocentric, siderealTime } from '../js/astro.js';
import { visibilityIntervals } from '../js/dayalmanac.js';
import { viewOver, inDay, skylineAt, toMinute, duration } from './almanac.js';
import { DAY } from './place-time.js';

const RAD = Math.PI / 180, STEP = 3 * 3600, HALF_DAY = 43200;
// Where the Sun is at any moment from `start` to `end` (s), as `horizontal` of
// js/astro.js has it, but a hundred times sooner: worked out every three hours, and
// in between on the cubic through the four nearest. Within 0.0002°, a twentieth of a second.
export function sunPath(start, end, place) {
  const from = start - STEP, n = Math.ceil((end - from) / STEP) + 3, turn = new Float64Array(n), dec = new Float64Array(n), sinLat = Math.sin(place[0] * RAD), cosLat = Math.cos(place[0] * RAD);
  for (let i = 0; i < n; i++) {
    const at = from + i * STEP, sun = topocentric('sun', at, place);
    // The hour angle without its even turn of once a day, and without jumps of 360°.
    const own = siderealTime(at, place[1]) - sun.ra - 360 * ((i * STEP) % 86400) / 86400, last = i ? turn[i - 1] : own;
    turn[i] = own - 360 * Math.round((own - last) / 360); dec[i] = sun.dec;
  }
  return t => {
    const x = (t - from) / STEP, i = Math.max(1, Math.min(n - 3, Math.floor(x))), f = x - i;
    const a = -f * (f - 1) * (f - 2) / 6, b = (f + 1) * (f - 1) * (f - 2) / 2, c = -(f + 1) * f * (f - 2) / 2, d = (f + 1) * f * (f - 1) / 6, over = list => a * list[i - 1] + b * list[i] + c * list[i + 1] + d * list[i + 2];
    const H = (over(turn) + 360 * ((t - from) % 86400) / 86400) * RAD, δ = over(dec) * RAD, sinDec = Math.sin(δ), cosDec = Math.cos(δ), cosH = Math.cos(H);
    return { alt: Math.asin(sinLat * sinDec + cosLat * cosDec * cosH) / RAD, az: (Math.atan2(-cosDec * Math.sin(H), sinDec * cosLat - cosDec * sinLat * cosH) / RAD + 360) % 360 };
  };
}
// The days of a year: [{ day, start, end, rise, set, hidden, seen (as skylineTimes),
// view, level: [[from, to]] of the Sun over the skyline and over a level horizon }]. Times in s.
export function sunYear({ year, clock, place, profile }) {
  const first = Date.UTC(year, 0, 1) / DAY, count = Date.UTC(year + 1, 0, 1) / DAY - first, starts = Array.from({ length: count + 1 }, (_, i) => clock.at(first + i) / 1000);
  const from = starts[0] - HALF_DAY, to = starts[count] + HALF_DAY, path = sunPath(from, to, place), over = viewOver('sun', from, to, place, skylineAt(profile), path), level = visibilityIntervals('sun', from, to, place, null, path).intervals;
  const within = (list, a, b) => list.filter(([x, y]) => y > a && x < b).map(([x, y]) => [Math.max(a, x), Math.min(b, y)]);
  return Array.from({ length: count }, (_, i) => { const a = starts[i], b = starts[i + 1]; return { day: first + i, start: a, end: b, ...inDay(over, a, b), view: within(over.intervals, a, b), level: within(level, a, b) }; });
}

const left = () => sized(38, 43), RIGHT = 8, TOP = 10, TALL = 230, FOOT = 20;
const n1 = v => Math.round(v * 10) / 10, n2 = v => Math.round(v * 100) / 100, safe = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
// Where the days lie, `width` px wide.
export const yearColumns = (count, width) => { const w = (width - left() - RIGHT) / count; return { w, x: i => left() + (i + .5) * w, at: x => Math.max(0, Math.min(count - 1, Math.floor((x - left()) / w))) }; };
// The hour on the place's clock: on the two days it is changed, not the hours gone by.
const hourIn = (d, clock) => s => s >= d.end ? 24 : d.end - d.start === 86400 ? (s - d.start) / 3600 : clock.hourOf(s * 1000);
// The hours the chart has: whole threes around all there is of the Sun.
export function hoursOf(days, clock) {
  let low = 24, high = 0;
  for (const d of days) { const hour = hourIn(d, clock); for (const [a, b] of [...d.level, ...d.view]) { low = Math.min(low, hour(a)); high = Math.max(high, hour(b)); } }
  return low < high ? [Math.floor(low / 3) * 3, Math.ceil(high / 3) * 3] : [0, 24];
}
const scale = ([low, high]) => hour => TOP + TALL - (hour - low) / (high - low) * TALL;
// `months`: their twelve names, short.
export function yearChart({ days, clock, width, months }) {
  const { w } = yearColumns(days.length, width), hours = hoursOf(days, clock), y = scale(hours), base = TOP + TALL;
  // One path for all days: neighbours join without a seam.
  const area = (name, what) => `<path class="${name}" d="${days.map((d, i) => { const hour = hourIn(d, clock), x = n2(left() + i * w), to = n2(left() + (i + 1) * w); return d[what].map(([a, b]) => `M${x} ${n1(y(hour(a)))}H${to}V${n1(y(hour(b)))}H${x}Z`).join(''); }).join('')}"/>`;
  const marks = []; for (let h = hours[0]; h <= hours[1]; h += 3) marks.push(h);
  const firsts = days.map((d, i) => [new Date(d.day * DAY).getUTCDate(), i]).filter(([date]) => date === 1).map(([, i]) => i);
  return `<svg viewBox="0 0 ${width} ${base + FOOT}" aria-hidden="true">${area('level', 'level')}${area('view', 'view')}`
    + marks.map(h => `<path class="grid" d="M${left()} ${n1(y(h))}H${width - RIGHT}"/><text x="${left() - 6}" y="${n1(y(h) + 3.5)}" text-anchor="end">${String(h).padStart(2, '0')}:00</text>`).join('')
    + firsts.map((i, m) => `${m ? `<path class="grid" d="M${n1(left() + i * w)} ${TOP}V${base}"/>` : ''}<text x="${n1(left() + (i + ((firsts[m + 1] ?? days.length) - i) / 2) * w)}" y="${base + 15}" text-anchor="middle">${safe(months[m])}</text>`).join('')
    + `<g class="chosen" visibility="hidden"></g></svg>`;
}

const node = (tag, text = '', name = '') => { const e = document.createElement(tag); e.textContent = text; if (name) e.className = name; return e; };
// The card in the almanac. `months()`: their names in the interface's language.
export function createSunYear({ section, say, months }) {
  const title = node('h2'), legend = node('p', '', 'keys'), told = node('div', '', 'told'), chart = node('div', '', 'year-chart');
  chart.tabIndex = 0; chart.setAttribute('role', 'slider'); section.append(title, legend, told, chart);
  // `chosen`: the day with the bar (clock.dayOf), or null; `about`: what is shown.
  let about = null, days = null, key = '', chosen = null, drawn = 0, waiting = 0, grip = null, names = null;
  const widthNow = () => Math.max(260, section.clientWidth - 32);
  const indexAt = clientX => { const box = chart.firstElementChild.getBoundingClientRect(); return yearColumns(days.length, drawn).at((clientX - box.left) * drawn / box.width); };

  function tell() {
    const d = days?.find(d => d.day === chosen), bar = chart.querySelector('.chosen');
    if (!d) { bar?.setAttribute('visibility', 'hidden'); told.replaceChildren(node('p', t('Tap a day for its times.'))); chart.setAttribute('aria-valuetext', t('Tap a day for its times.')); return; }
    const { clock } = about, at = s => clock.clock(toMinute(s, d.end)), times = list => list.length ? list.map(at).join(' / ') : '–', date = clock.fullDay(clock.at(d.day, 12));
    // As on the day's own card.
    const allDay = !d.seen ? t(d.level.length ? 'Sun behind the mountains all day.' : 'Sun below the horizon all day.') : d.seen > d.end - d.start - 1 ? t('Sun above the horizon all day.') : '';
    const rows = [[t('Sunrise'), times(d.rise)], [t('Sunset'), times(d.set)], [t('Sun in view'), duration(d.seen)]], dl = node('dl'), behind = d.hidden.length ? `${t('Behind the mountains')} ${d.hidden.map(([a, b]) => `${at(a)}–${at(b)}`).join(' / ')}` : '';
    for (const [name, value] of rows) { const row = node('div'); row.append(node('dt', name), node('dd', value)); dl.append(row); }
    told.replaceChildren(node('b', date), allDay ? node('p', allDay) : dl, ...behind ? [node('p', behind)] : []);
    chart.setAttribute('aria-valuenow', String(d.day - days[0].day + 1)); chart.setAttribute('aria-valuetext', [date, ...allDay ? [allDay] : rows.map(r => r.join(' ')), behind].filter(Boolean).join(', '));
    const x = n1(yearColumns(days.length, drawn).x(d.day - days[0].day)), y = scale(hoursOf(days, clock)), hour = hourIn(d, clock);
    bar.innerHTML = `<path class="cursor" d="M${x} ${TOP - 4}V${TOP + TALL}"/>${[...d.rise, ...d.set].map(s => `<circle cx="${x}" cy="${n1(y(hour(s)))}" r="4"/>`).join('')}`;
    bar.setAttribute('visibility', 'visible');
  }
  function draw() {
    if (!days) return;
    drawn = widthNow(); names = months();
    chart.innerHTML = yearChart({ days, clock: about.clock, width: drawn, months: drawn < 420 ? names.map(m => [...m][0].toUpperCase()) : names });
    chart.setAttribute('aria-valuemin', '1'); chart.setAttribute('aria-valuemax', String(days.length)); tell();
  }
  function choose(i) { const day = days[Math.max(0, Math.min(days.length - 1, i))].day; if (day !== chosen) { chosen = day; tell(); } }

  chart.onclick = event => { if (days) choose(indexAt(event.clientX)); };
  // Dragged sideways the bar follows; a finger that scrolls the page leaves it where it is.
  chart.onpointerdown = event => { if (event.button === 0) grip = { x: event.clientX, on: false }; };
  chart.onpointermove = event => {
    if (!grip || !days) return;
    if (!grip.on && Math.abs(event.clientX - grip.x) > 6) { grip.on = true; chart.setPointerCapture(event.pointerId); }
    if (grip.on) choose(indexAt(event.clientX));
  };
  chart.onpointerup = chart.onpointercancel = () => { grip = null; };
  chart.onkeydown = event => {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -30, PageUp: 30 }[event.key], to = { Home: 0, End: Infinity }[event.key];
    if (!days || by === undefined && to === undefined || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const now = chosen === null ? about.day - days[0].day : chosen - days[0].day;
    choose(to ?? (chosen === null ? now : now + by));
  };
  new ResizeObserver(() => { if (days && section.clientWidth && Math.abs(widthNow() - drawn) > 4) draw(); }).observe(section);

  return {
    // `day`: the almanac's, for its year; `profile`: the skyline, or null while there is none; `from`: which one it is.
    show({ day, clock, place, profile, from }) {
      const year = new Date(day * DAY).getUTCFullYear(), next = JSON.stringify([year, place, from]), fresh = next !== key, moved = about && String(about.place.slice(0, 2)) !== String(place.slice(0, 2));
      about = { day, clock, place };
      if (moved || chosen !== null && new Date(chosen * DAY).getUTCFullYear() !== year) chosen = null;
      section.hidden = !profile; if (!profile) { key = ''; days = null; clearTimeout(waiting); return; }
      title.textContent = say('The Sun through {1}', year); chart.setAttribute('aria-label', title.textContent);
      legend.replaceChildren(...[['view', 'Sun in view'], ['level', 'Behind the mountains']].map(([name, words]) => { const s = node('span'); s.append(node('i', '', name), t(words)); return s; }));
      if (!fresh) { if (days) draw(); return; }
      key = next; clearTimeout(waiting);
      // After the day's own cards are on the screen.
      waiting = setTimeout(() => { days = sunYear({ year, clock, place, profile }); draw(); }, 30);
    },
  };
}

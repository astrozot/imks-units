// Civil-day almanac, computed locally with the same ephemerides as the sky.
import { moonDisk, topocentric, riseSet, horizontal, horizonRefraction, transit, moonPhase, elongation, nextPhase, season, solarEclipse, lunarEclipse, opposition, greatestElongation } from './astro.js';
import { skyDayBounds, skyTimeInput, skyTimeZone, skyClock, parseSkyInput, SKY_YEARS } from './coelumtime.js';
import { planetConjunctions } from './eventspanel.js';
import { mountSkyDateWheels } from './skydatewheel.js';
import { refraction } from './coelum.js';
import { drawPlanet, planetMap } from './skyview.js';
import { t as translate } from './i18n.js';
import { meteorShowers } from './meteors.js';
import { AIDS, tonight, rankTonight, firstRows, drowning, nightClouds, wantedView } from './tonight.js';
import { calendarRow, calendarAll, calendarButton, inCalendar, rowText, saveCalendar } from './calendarexport.js';
import { piecesFor, pieceSettings, bestSetup } from './equipment.js';
import { framingFieldText } from './framing.js';
export { meteorShowers } from './meteors.js';

const YEAR = 31557600;
let datePickerId = 0;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const title = (s) => s[0].toUpperCase() + s.slice(1);
const PHASES = ['New Moon', 'First quarter Moon', 'Full Moon', 'Last quarter Moon'];
const SEASONS = ['March equinox', 'June solstice', 'September equinox', 'December solstice'];
// Include every crossing in the civil day, including 25-hour days and cases
// where the Moon sets before rising. Never borrow an event from tomorrow.
function crossings(body, start, end, place, rising, altitude) {
  const list = [];
  for (let from = start - 0.1; from < end;) {
    const event = riseSet(body, from, place, rising, altitude);
    if (!event || event.t >= end) break;
    if (event.t >= start) list.push(event.t);
    from = event.t + 1;
  }
  return list;
}
export function dailyAlmanac(time, place, zone) {
  const [start, end] = skyDayBounds(time, zone);
  const noonTime = parseSkyInput(`${skyTimeInput(time, zone).split(' ')[0]} 12:00`, zone);
  const mid = Number.isFinite(noonTime) ? noonTime : (start + end) / 2;
  const pair = (body, altitude) => ({ rise: crossings(body, start, end, place, true, altitude), set: crossings(body, start, end, place, false, altitude) });
  const sun = pair('sun'), moon = pair('moon');
  const up = horizontal('sun', start, place).alt > -0.2666 - horizonRefraction(place[2]);
  let daylight = 0, last = start, lit = up;
  for (const e of [...sun.rise.map((t) => ({ t, up: true })), ...sun.set.map((t) => ({ t, up: false }))].sort((a, b) => a.t - b.t)) {
    if (lit) daylight += e.t - last;
    last = e.t; lit = e.up;
  }
  if (lit) daylight += end - last;
  const noon = transit('sun', start - 0.1, place[1]);
  const phase = moonPhase(mid), angle = elongation(mid);
  const phaseName = phase.fraction < 0.005 ? 'New Moon' : phase.fraction > 0.995 ? 'Full Moon'
    : Math.abs(phase.fraction - 0.5) < 0.015 ? (angle < 180 ? 'First quarter' : 'Last quarter')
    : `${angle < 180 ? 'Waxing' : 'Waning'} ${phase.fraction < 0.5 ? 'crescent' : 'gibbous'}`;
  return { start, end, mid, sun, moon, daylight, noon: noon !== null && noon < end ? noon : null,
    civil: pair('sun', -6), nautical: pair('sun', -12), astronomical: pair('sun', -18), phase, phaseName };
}

// Sample the entire interval, then refine every detected crossing to <0.1 s.
// Unlike a single rise/set pair this preserves occultations by separate ridges.
export function visibilityIntervals(body, start, end, place, terrain = null) {
  const r = horizonRefraction(place[2]);
  const clearance = (t) => {
    const h = horizontal(body, t, place);
    const limb = body === 'sun' ? 0.2666 : body === 'moon' ? Math.asin(1737.4 / h.dist) * 180 / Math.PI : 0;
    return h.alt + (terrain ? refraction(h.alt, place[2]) : r) + limb - (terrain ? terrain(h.az) : 0);
  };
  const rise = [], set = [], intervals = [];
  let a = start, fa = clearance(a), from = fa >= 0 ? start : null;
  while (a < end) {
    const b = Math.min(a + 30, end), fb = clearance(b);
    if ((fa >= 0) !== (fb >= 0)) {
      let lo = a, hi = b;
      while (hi - lo > 0.05) {
        const mid = (lo + hi) / 2;
        if ((clearance(mid) >= 0) === (fa >= 0)) lo = mid; else hi = mid;
      }
      const t = (lo + hi) / 2;
      if (fb >= 0) { if (t < end) rise.push(t); from = t; }
      else { if (t < end) set.push(t); if (from !== null) intervals.push([from, t]); from = null; }
    }
    a = b; fa = fb;
  }
  if (from !== null) intervals.push([from, end]);
  return { rise, set, intervals };
}

// Before sunrise, keep the date of the night already in progress. Use the
// first terrain emergence so later ridge occultations cannot change it back.
// Polar dates without a sunrise use local noon as a stable night boundary.
const localNoon = (t, zone) => {
  const [a, b] = skyDayBounds(t, zone);
  const parsed = parseSkyInput(`${skyTimeInput(t, zone).split(' ')[0]} 12:00`, zone);
  return Number.isFinite(parsed) ? parsed : (a + b) / 2;
};
// When, in the civil day of a time, the observing night changes to the next
export function observingNightChange(time, place, zone, terrain = null) {
  const [start, end] = skyDayBounds(time, zone);
  const sunrise = terrain ? visibilityIntervals('sun', start, end, place, terrain).rise[0]
    : crossings('sun', start, end, place, true)[0];
  return sunrise ?? localNoon(time, zone);
}
export function observingAlmanacDate(time, place, zone, terrain = null) {
  return localNoon(time < observingNightChange(time, place, zone, terrain) ? skyDayBounds(time, zone)[0] - 1 : time, zone);
}

const BODIES = ['moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const COLORS = ['#e4eaf4', '#adb6c5', '#f6dfb3', '#e79d87', '#d2b4ac', '#dfc99a', '#78c5d3', '#809fdf'];
// A night belongs to the selected civil date: local noon to next local noon.
export function almanacNight(time, zone) {
  const [, end] = skyDayBounds(time, zone);
  return [time, end + 1].map(t => parseSkyInput(`${skyTimeInput(t, zone).split(' ')[0]} 12:00`, zone));
}

function visibilityChart(start, end, rows, sun, zone, terrain) {
  const pct = t => (100 * (t - start) / (end - start)).toFixed(5);
  const band = (a, b, cls, extra = '') => `<i class="${cls}" style="left:${pct(a)}%;width:${pct(b) - pct(a)}%" ${extra}></i>`;
  const shades = [];
  // Solar altitude defines the background; terrain does not change twilight.
  for (let t = start; t < end; t += 600) {
    const alt = sun(t + 300);
    shades.push(band(t, Math.min(t + 600, end), 'almanac-shade', `data-light="${alt >= -0.833 ? 'day' : alt >= -6 ? 'civil' : alt >= -12 ? 'nautical' : alt >= -18 ? 'astro' : 'night'}"`));
  }
  const ticks = [];
  for (let t = start; t <= end; t += 7200) {
    const label = skyClock(t, zone).replace(/:00$/, '');
    ticks.push(`<span style="left:${pct(t)}%" title="${esc(`${skyTimeInput(t, zone)} ${skyTimeZone(t, zone)}`)}">${label}</span>`);
  }
  const times = a => a.length ? a.map(t => skyClock(Math.round(t), zone, true)).join(' / ') : 'None in this interval';
  const date = t => skyTimeInput(t, zone).split(' ')[0];
  const crossingRow = (label, events, kind) => `<tr class="almanac-time-${kind}"><th scope="row">${label}</th><td>${events ? times(events.rise) : 'Unavailable'}</td><td>${events ? times(events.set) : 'Unavailable'}</td></tr>`;
  const planetRows = rows.map((row, i) => {
    const name = title(row.body);
    const bars = (events, kind) => events.intervals.map(([a, b]) => band(a, b, `almanac-bar almanac-bar-${kind}`)).join('');
    const terrainLabels = row.terrain ? ['rise', 'set'].flatMap(kind => row.terrain[kind].map(t => {
      const rounded = skyClock(Math.round(t / 60) * 60, zone);
      const position = kind === 'rise' ? `left:clamp(0%, ${pct(t)}%, calc(100% - 5ch))` : `right:clamp(0%, ${100 - pct(t)}%, calc(100% - 5ch))`;
      return `<span class="almanac-crossing-time" data-crossing="${kind}" data-crossing-time="${t}" style="${position}" title="${kind === 'rise' ? 'Rise / reappear' : 'Set / disappear'} above local terrain · ${esc(skyTimeInput(Math.round(t / 60) * 60, zone))}">${rounded}</span>`;
    })).join('') : '';
    const interval = (row.terrain || row.flat).intervals[0] || [start, end];
    const viewTime = (interval[0] + interval[1]) / 2;
    return `<button type="button" class="almanac-planet" data-almanac-planet="${row.body}" style="--planet-color:${COLORS[i]}" aria-haspopup="dialog" aria-label="${name} visibility details"><span class="almanac-planet-name">${name}</span>
        <span class="almanac-track">${shades.join('')}${bars(row.flat, 'flat')}${row.terrain ? bars(row.terrain, 'terrain') : ''}${terrainLabels}</span>
      </button>
      <template data-almanac-detail="${row.body}"><div class="almanac-planet-details"><table>
        <caption>${name} crossings · ${date(start)} noon to ${date(end)} noon</caption>
        <thead><tr><th scope="col">Horizon</th><th scope="col">Rise / reappear</th><th scope="col">Set / disappear</th></tr></thead>
        <tbody>${crossingRow('Local terrain', row.terrain, 'terrain')}${crossingRow('Theoretical', row.flat, 'theoretical')}</tbody>
      </table>
      <p class="coelum-panel-note">${row.flat.intervals.length ? '' : 'Below the theoretical horizon throughout this interval. '}Crossing times before noon fall on ${date(end)}.</p>
      <button type="button" class="coelum-chip" data-body="${row.body}" data-almanac-sky-time="${viewTime}">Show ${name} in sky</button></div>
    </template>`;
  }).join('');
  return `<div class="almanac-chart-heading"><h4>Solar system visibility</h4><span>${date(start)} → ${date(end)} · noon to noon</span></div>
    <p class="almanac-legend"><span class="almanac-key-flat">Theoretical horizon</span><span class="almanac-key-terrain">Local terrain${terrain ? '' : ' · unavailable'}</span></p>
    <div class="almanac-timeline"><div class="almanac-axis"><span>Local time</span><div>${ticks.join('')}</div></div>${planetRows}</div>
    `;
}

// Keep nearby ridge crossings readable, including on narrow screens.
function layoutCrossingTimes(root) {
  for (const track of root.querySelectorAll('.almanac-track')) {
    const labels = [...track.querySelectorAll('.almanac-crossing-time')].sort((a, b) => a.offsetLeft - b.offsetLeft);
    const ends = [], lineHeight = Math.max(0, ...labels.map(label => label.offsetHeight)) + 2;
    for (const label of labels) {
      const left = label.offsetLeft;
      let lane = ends.findIndex(end => end + 4 <= left);
      if (lane < 0) lane = ends.length;
      ends[lane] = left + label.offsetWidth;
      label.style.top = `${26 + lane * lineHeight}px`;
    }
    track.style.height = `${Math.max(44, 28 + ends.length * lineHeight)}px`;
  }
}

export async function dailyHighlights(start, end, job = {}) {
  const list = [], add = (name, t, body, note = '', other = null) => { if (t !== null && t >= start && t < end) list.push({ name, t, body, note, ...(other && { other }) }); };
  PHASES.forEach((name, k) => add(name, nextPhase(start - 1, k * 90), 'moon'));
  const year = new Date(((start + end) / 2) * 1000).getUTCFullYear();
  for (let y = year - 1; y <= year + 1; y++) SEASONS.forEach((name, k) => add(name, season(y, k), 'sun'));
  for (const [kind, search, body] of [['solar', solarEclipse, 'sun'], ['lunar', lunarEclipse, 'moon']]) {
    const e = search(start - 1);
    if (e) add(`${title(e.kind)} ${kind} eclipse`, e.max, body, 'Worldwide maximum; visibility depends on location. See Events for the map or diagram.');
  }
  const span = (end - start) / YEAR;
  for (const body of ['mars', 'jupiter', 'saturn', 'uranus', 'neptune']) {
    const e = opposition(body, 'sun', start - 1, null, span);
    if (e) add(`${title(body)} at opposition`, e.t, body);
  }
  for (const body of ['mercury', 'venus']) {
    const e = greatestElongation(body, start - 1, span);
    if (e) add(`${title(body)} greatest ${e.elong > 0 ? 'eastern' : 'western'} elongation`, e.t, body);
  }
  const pairs = await planetConjunctions(start - 1, end - start + 1, null, job);
  if (!pairs || job.stop) return null;
  for (const e of pairs) add(e.name, e.t, e.body, `${e.sep.toFixed(2)}° apart (geocentric); local visibility varies.`, e.other);
  return list.sort((a, b) => a.t - b.t);
}

const AID_NAMES = { eye: 'Naked eye', binoculars: 'Binoculars', telescope: 'Telescope' };
const AID_KEY = 'imks-coelum-tonight-aid', TONIGHT_ROWS = 8;
const storedAid = () => { try { const aid = localStorage.getItem(AID_KEY); return AIDS.includes(aid) ? aid : 'eye'; } catch { return 'eye'; } };

// One object of the Tonight list; its time is that of its highest dark moment
// setup: the user's equipment for it (bestSetup), a button of its own
export function tonightRow(c, zone, lightPollution = 0, setup = null) {
  const { o, night: { best } } = c, clock = t => skyClock(Math.round(t / 60) * 60, zone);
  const common = c.kind === 'double' ? '' : (o.description || '').split(' · ').find(s => /[a-z]{3}/.test(s) && !/\d/.test(s));
  const apart = c.separation >= 120 ? `${Math.round(c.separation / 60)}′ apart` : `${Math.round(c.separation)}″ apart`;
  const facts = c.kind === 'moon' ? [] : c.kind === 'double' ? ['double star', apart] : [o.type, `${c.kind === 'comet' ? 'magnitude about' : 'magnitude'} ${o.mag.toFixed(1).replace(/^-0\.0$/, '0.0').replace('-', '−')}`];
  if (c.kind !== 'moon' && c.kind !== 'planet' && best.moon?.up) facts.push(drowning(c, lightPollution).moonlight >= 1 ? 'dimmed by moonlight' : `Moon ${Math.round(best.moon.separation)}° away`);
  const row = `<button type="button" class="coelum-event" data-tonight-name="${esc(o.name)}" data-tonight-time="${best.t}"><b><span>${esc(o.name)}</span>${common ? ` · <span>${esc(common)}</span>` : ''}</b><span>${clock(best.start)}–${clock(best.end)} · ${`highest at ${clock(best.t)}, ${Math.round(best.alt)}°`}</span>${facts.length ? `<small>${esc(facts.join(' · '))}</small>` : ''}</button>`;
  if (!setup) return row;
  const field = [setup.power && `${setup.power < 10 ? setup.power.toFixed(1) : Math.round(setup.power)}×`, framingFieldText(setup.field)].filter(Boolean).join(' · ');
  return `<div class="almanac-tonight-item">${row}<button type="button" class="coelum-chip almanac-tonight-setup" data-tonight-setup="${esc(JSON.stringify(setup.settings))}"><span translate="no">${esc(setup.name)}</span> <small translate="no">${field}</small>${setup.beyond ? ' <small translate="no">·</small> <small>object larger than the field</small>' : ''}</button></div>`;
}

export const ALMANAC_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M7 18h10m-8 0a3 3 0 0 1 6 0M12 12v1m-5 1 1 1m9-1-1 1"/></svg>';

export function renderAlmanac(root, explorer, zone, validTime = () => true) {
  const initialDate = observingAlmanacDate(explorer.time, explorer.place, zone, explorer.terrainHorizon);
  let date = validTime(initialDate) ? initialDate : explorer.time, job, keyboardDate = false, pendingDate = null, terrainLoading = false, terrainError = '';
  const wheelRoot = document.createElement('dialog');
  wheelRoot.id = `coelum-almanac-date-${++datePickerId}`;
  wheelRoot.className = 'coelum-date-wheels';
  wheelRoot.dataset.almanacWheels = '';
  wheelRoot.setAttribute('aria-label', 'Choose almanac date');
  wheelRoot.hidden = true;
  const closeDateWheels = () => {
    const selected = pendingDate;
    pendingDate = null;
    if (wheelRoot.open) wheelRoot.close();
    wheelRoot.hidden = true;
    root.querySelector('[data-almanac-date]')?.setAttribute('aria-expanded', 'false');
    if (selected !== null && selected !== date) { date = selected; render(); }
    root.querySelector('[data-almanac-date]')?.focus({ preventScroll: true });
  };
  const dateWheels = mountSkyDateWheels(wheelRoot, {
    dateOnly: true,
    apply: value => {
      const selected = parseSkyInput(`${value} 12:00`, zone);
      if (!Number.isFinite(selected) || !validTime(selected)) return `Choose a valid date from ${SKY_YEARS} in the selected timezone.`;
      pendingDate = selected;
      return '';
    },
    close: closeDateWheels,
  });
  wheelRoot.addEventListener('cancel', event => { event.preventDefault(); closeDateWheels(); });
  wheelRoot.addEventListener('keydown', event => event.stopPropagation());
  const labelResize = new ResizeObserver(() => layoutCrossingTimes(root));
  labelResize.observe(root);
  const moonCanvas = document.createElement('canvas');
  moonCanvas.className = 'almanac-moon-image';
  moonCanvas.setAttribute('role', 'img');
  const closeDetails = () => root.querySelector('[data-almanac-dialog]')?.close();
  let aid = storedAid(), moreTonight = false, tonightList = null, tonightDraw = 0;
  // Ranked again for each instrument; the night itself is followed only once
  const drawTonight = async () => {
    const list = tonightList, turn = ++tonightDraw, box = root.querySelector('[data-almanac-tonight]');
    if (!list || !box) return;
    const lightPollution = explorer.airSettings?.lightPollution || 0;
    const { pieces = [], telescope: focal, aperture = 0 } = explorer.equipment || {}, saved = aid === 'telescope' ? piecesFor(pieces, 'telescope', 'eyepiece') : [], eyepieces = piecesFor(pieces, 'eyepiece', 'eyepiece').length > 0;
    // (without eyepieces, an aperture still says what is within reach)
    const telescopes = eyepieces || saved.some(p => p.aperture) ? saved : [];
    const telescope = telescopes.find(p => p.focal === focal && (p.aperture || 0) === aperture) || telescopes.find(p => p.focal === focal) || telescopes[0], setup = c => (aid === 'eye' ? null : bestSetup(pieces, aid, wantedView(c), telescope));
    // a larger telescope has more of each kind to show, after the first page
    const reach = telescope?.aperture || 0, each = !moreTonight || reach < 150 ? 4 : reach < 250 ? 6 : 8;
    const ranked = rankTonight(list.candidates, aid, { lightPollution, aperture: reach, each }), shown = [];
    const suited = Boolean(telescope && eyepieces) || (aid === 'binoculars' && piecesFor(pieces, 'binoculars', 'binoculars').length > 0);
    for (const c of moreTonight ? ranked : firstRows(ranked, TONIGHT_ROWS)) {
      const refined = await list.refine(c);
      if (turn !== tonightDraw || list !== tonightList || !root.isConnected) return;
      if (refined?.night.best) shown.push(refined);
    }
    const choice = telescopes.length > 1 ? `<div class="almanac-tonight-telescopes" role="group" aria-label="Telescope">${telescopes.map(p => `<button type="button" class="coelum-chip" data-tonight-telescope="${esc(p.name)}" aria-pressed="${p === telescope}"><span translate="no">${esc(p.name)}</span></button>`).join('')}</div>` : '';
    const note = aid === 'eye' || !explorer.equipment ? '' : `<p class="coelum-panel-note">${suited ? `Under each object, what suits it best among your equipment: tap it to see the view.${telescope ? telescope.aperture ? ' The list is for the aperture of the telescope.' : ' Save the aperture of the telescope too, in Framing, for a list of what it can show.' : ''}` : aid === 'telescope' ? 'Save your telescope and eyepieces in Framing, in the Layers bar, to see here what suits each object best.' : 'Save your binoculars in Framing, in the Layers bar, to see here how each object fits them.'}</p>`;
    box.innerHTML = shown.length ? `${choice}<div class="almanac-tonight-list">${shown.map(c => tonightRow(c, zone, lightPollution, setup(c))).join('')}</div>${!moreTonight && ranked.length > TONIGHT_ROWS ? '<button type="button" class="coelum-chip" data-tonight-more>More</button>' : ''}${list.dark.length && inCalendar(list.dark[0]) ? '<button type="button" class="coelum-chip" data-add-calendar="tonight">Add to calendar</button>' : ''}${note}`
      : `<p class="coelum-panel-note">${list.dark.length ? 'Nothing in this guide is well placed this night.' : 'It does not get dark enough this night'}</p>`;
  };
  const render = () => {
    if (wheelRoot.open) wheelRoot.close();
    wheelRoot.hidden = true;
    closeDetails();
    // Date fields may commit a pending change when detached. Stop
    // that blur from recursively replacing the same page during rendering.
    const previousInput = root.querySelector('[data-almanac-date]');
    if (previousInput) previousInput.onchange = null;
    if (job) job.stop = true;
    job = {}; tonightList = null; moreTonight = false;
    const currentJob = job, d = dailyAlmanac(date, explorer.place, zone);
    const terrain = explorer.terrainHorizon;
    const now = Date.now() / 1000, tonightTitle = skyDayBounds(observingAlmanacDate(now, explorer.place, zone, terrain), zone)[0] === d.start ? 'Tonight' : 'On this night';
    const clock = (t) => skyClock(Math.round(t), zone, true), times = (a) => a.length ? a.map(clock).join(' / ') : 'None this day';
    const duration = seconds => {
      const rounded = Math.round(seconds);
      return `${Math.floor(rounded / 3600)}h ${String(Math.floor(rounded / 60) % 60).padStart(2, '0')}m ${String(rounded % 60).padStart(2, '0')}s`;
    };
    const terrainTimes = {};
    if (terrain) for (const body of ['sun', 'moon']) terrainTimes[body] = visibilityIntervals(body, d.start, d.end, explorer.place, terrain);
    const localDaylight = terrain ? duration(terrainTimes.sun.intervals.reduce((total, [start, end]) => total + end - start, 0)) : 'Unavailable';
    const riseRows = (body, label) => `<table class="almanac-times"><thead><tr><th scope="col">Event</th><th scope="col" class="almanac-time-terrain">Local terrain</th><th scope="col" class="almanac-time-theoretical">Theoretical</th></tr></thead><tbody>${['rise', 'set'].map(event => `<tr><th scope="row">${label}${event}</th><td class="almanac-time-terrain">${terrain ? times(terrainTimes[body][event]) : '<span title="Download local terrain for these times">Unavailable</span>'}</td><td class="almanac-time-theoretical">${times(d[body][event])}</td></tr>`).join('')}${body === 'sun' ? `<tr><th scope="row">Solar noon</th><td colspan="2" class="almanac-solar-noon">${d.noon === null ? 'None this day' : clock(d.noon)}</td></tr>` : ''}</tbody></table>`;
    root.innerHTML = `<div class="almanac-wrap"><nav class="almanac-nav" aria-label="Almanac date"><button type="button" class="coelum-chip" data-almanac-step="-1" aria-label="Previous day">‹</button><div class="coelum-date-field"><input type="text" readonly data-almanac-date aria-label="Almanac date" aria-controls="${wheelRoot.id}" aria-expanded="false" aria-haspopup="dialog" placeholder="YYYY-MM-DD" value="${esc(skyTimeInput(date, zone).split(' ')[0])}" spellcheck="false" autocomplete="off"><button type="button" class="coelum-btn coelum-date-toggle" data-almanac-date-mode aria-label="Use keyboard" title="Use keyboard"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M8 15h8"/></svg></button></div><button type="button" class="coelum-chip" data-almanac-step="1" aria-label="Next day">›</button><button type="button" class="coelum-chip" data-almanac-today>Today</button></nav>
      <p class="almanac-place">${esc(explorer.placeLabel)}<span>${esc(skyTimeZone(d.mid, zone))}</span></p>
      <section class="almanac-card almanac-tonight"><div class="almanac-chart-heading"><h4>${tonightTitle}</h4><span>${almanacNight(d.mid, zone).map(t => skyTimeInput(t, zone).split(' ')[0]).join(' → ')}</span></div>
        <div class="coelum-seg" role="group" aria-label="Observing with">${AIDS.map(a => `<button type="button" data-tonight-aid="${a}" aria-pressed="${a === aid}">${AID_NAMES[a]}</button>`).join('')}</div>
        <p class="coelum-panel-note" data-tonight-clouds hidden></p><div data-almanac-tonight role="status"><p class="coelum-panel-note">Finding what is well placed…</p></div>
        <p class="coelum-panel-note">Ranked by height, hours in view, brightness and moonlight${terrain ? ', over the local skyline' : ''}. Clouds do not change the order.</p></section>
      <div class="almanac-cards"><section class="almanac-card almanac-sun"><h4>Sun</h4><p class="almanac-big almanac-daylight"><span class="almanac-time-terrain">${localDaylight}</span> ⋅ <span class="almanac-time-theoretical">${duration(d.daylight)}</span><small><span class="almanac-time-terrain">of daylight, local</span> ⋅ <span class="almanac-time-theoretical">theoretical horizon</span></small></p>${riseRows('sun', 'Sun')}<table class="almanac-times almanac-twilight"><thead><tr><th scope="col">Twilight</th><th scope="col" class="almanac-dawn">Dawn</th><th scope="col" class="almanac-dusk">Dusk</th></tr></thead><tbody>${[['Civil (−6°)', d.civil], ['Nautical (−12°)', d.nautical], ['Astronomical (−18°)', d.astronomical]].map(([label, p]) => `<tr><th scope="row">${label}</th><td class="almanac-dawn">${times(p.rise)}</td><td class="almanac-dusk">${times(p.set)}</td></tr>`).join('')}</tbody></table>${!d.sun.rise.length && !d.sun.set.length ? `<p class="coelum-panel-note">${d.daylight > 0 ? 'Sun above the horizon all day.' : 'Sun below the horizon all day.'}</p>` : ''}</section>
      <section class="almanac-card almanac-moon"><div class="almanac-moon-summary"><div><h4>Moon</h4><p class="almanac-big">${(d.phase.fraction * 100).toFixed(1)}% <small>illuminated</small></p><p class="almanac-phase" title="At midday in the selected timezone"><span>${esc(d.phaseName)}</span> · <span class="almanac-moon-age">${d.phase.age.toFixed(1)} days old</span></p></div><div data-almanac-moon></div></div>${riseRows('moon', 'Moon')}</section></div>
      <section class="almanac-card almanac-visibility"><div data-almanac-visibility role="status"><p class="coelum-panel-note">Calculating solar system visibility…</p></div>${!terrain ? `<p class="coelum-panel-note">${terrainLoading ? 'Preparing local terrain…' : 'Local terrain is not downloaded for this location.'} ${!terrainLoading ? '<button type="button" class="coelum-chip" data-almanac-terrain>Download local terrain</button>' : ''}<span data-almanac-terrain-error>${esc(terrainError)}</span></p>` : ''}</section>
      <div class="almanac-cards almanac-secondary">
      <section class="almanac-card"><h4>On this day</h4><div data-almanac-highlights role="status"><p class="coelum-panel-note">Finding today’s highlights…</p></div></section>
      <section class="almanac-card"><h4>Meteor showers</h4>${meteorShowers(d.mid, zone).map((s) => {
        const peakDay = skyDayBounds(s.peak, zone)[0] === d.start;
        const when = skyTimeInput(Math.round(s.peak / 3600) * 3600, zone).replace(' ', ' · about ');
        return `<p class="almanac-shower" data-shower-name="${esc(s.name)}" data-shower-peak="${s.peak}"><b>${esc(s.name)}${peakDay ? ' · Peaks today' : ''}${calendarButton('shower')}</b><span>${s.broad ? 'Broad maximum near' : 'Expected peak'} ${esc(when)}</span><span>Moon ${(moonPhase(s.peak).fraction * 100).toFixed(0)}% illuminated at maximum</span></p>`;
      }).join('') || `<p class="coelum-panel-note">${new Date(d.mid * 1000).getUTCFullYear() < 2000 || new Date(d.mid * 1000).getUTCFullYear() > 2100 ? 'Meteor peak estimates are available for 2000–2100.' : 'No major shower active in this guide.'}</p>`}</section>
      </div><dialog class="almanac-dialog" data-almanac-dialog aria-label="Planet visibility details"><div class="almanac-dialog-head"><h4 data-almanac-dialog-title tabindex="-1"></h4><button type="button" class="coelum-btn coelum-wheel-action" data-almanac-dialog-close aria-label="Close planet details" title="Close"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><div data-almanac-dialog-body></div></dialog></div>`;
    root.append(wheelRoot);
    root.querySelector('[data-almanac-moon]').append(moonCanvas);
    moonCanvas.setAttribute('aria-label', `${d.phaseName}, ${(d.phase.fraction * 100).toFixed(1)}% illuminated; lunar surface at local midday`);
    moonCanvas.dataset.ready = 'false';
    const moonModel = moonDisk(d.mid, topocentric('moon', d.mid, explorer.place), explorer.place);
    // Reuse the sky's textured surface renderer, including phase and libration.
    Promise.resolve(planetMap('moon')?.ready).then(map => {
      if (currentJob.stop || !root.isConnected || !map?.img) return;
      drawPlanet(moonCanvas, { ...moonModel, terrainOutline: false }, 112, 112, 0, 0, 53, Math.min(window.devicePixelRatio || 1, 2));
      moonCanvas.dataset.ready = 'true';
    }).catch(() => {});
    const dialog = root.querySelector('[data-almanac-dialog]');
    // Native modal focus trapping and Escape must not reach the sky panel.
    dialog.onkeydown = ev => ev.stopPropagation();
    dialog.onclick = ev => {
      if (ev.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) dialog.close();
    };
    const input = root.querySelector('[data-almanac-date]');
    keyboardDate = false;
    const openDateWheels = () => {
      if (keyboardDate || wheelRoot.open) return;
      pendingDate = null;
      wheelRoot.hidden = false; wheelRoot.showModal();
      dateWheels.open(skyTimeInput(date, zone, true));
      input.setAttribute('aria-expanded', 'true');
    };
    input.onclick = openDateWheels;
    input.onblur = () => { keyboardDate = false; input.readOnly = true; };
    input.oninput = () => input.setCustomValidity('');
    input.onkeydown = event => {
      if (!keyboardDate && ['Enter', ' ', 'ArrowDown'].includes(event.key)) { event.preventDefault(); openDateWheels(); }
      else if (keyboardDate && event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation();
        input.setCustomValidity(''); input.value = skyTimeInput(date, zone).split(' ')[0]; input.blur();
      } else if (keyboardDate && event.key === 'Enter') {
        event.preventDefault(); input.dispatchEvent(new Event('change'));
        if (input.checkValidity()) input.blur();
      }
    };
    const addToCalendar = (button) => {
      const place = { place: explorer.place, placeLabel: explorer.placeLabel }, line = (el) => el.textContent.replace(/\s+/g, ' ').trim(), what = button.dataset.addCalendar;
      if (what === 'tonight') {
        // one entry for the dark hours, with the list in it
        if (!tonightList) return;
        const rows = [...root.querySelectorAll('[data-tonight-name]')].map((row) => [...[...row.children].map(line), ...[...row.parentElement.querySelectorAll('[data-tonight-setup]')].map(line)].join('\n'));
        saveCalendar([{ key: `night-${aid}`, title: `${translate('Observing plan')} · ${translate(AID_NAMES[aid])}`, start: tonightList.dark[0], end: tonightList.dark.at(-1), note: rows.join('\n\n'), ...place }]);
      } else if (what === 'shower') {
        const box = button.closest('[data-shower-name]'), name = box.dataset.showerName;
        saveCalendar([{ key: `meteors-${name}`, title: `${translate('Meteor showers')}: ${translate(name)}`, start: Number(box.dataset.showerPeak), note: [...box.children].slice(1).map(line).join('\n') }]);
      } else {
        const rows = [...(what === 'all' ? root.querySelector('[data-almanac-highlights]') : button.parentElement).querySelectorAll('[data-almanac-time]')];
        saveCalendar(rows.map((row) => ({ key: `day-${row.dataset.body}${row.dataset.other || ''}`, ...rowText(row), start: Number(row.dataset.almanacTime) })));
      }
    };
    root.onclick = (ev) => {
      const add = ev.target.closest('[data-add-calendar]');
      if (add) { addToCalendar(add); return; }
      const chosenAid = ev.target.closest('[data-tonight-aid]');
      if (chosenAid) {
        aid = chosenAid.dataset.tonightAid; moreTonight = false;
        try { localStorage.setItem(AID_KEY, aid); } catch { /* private mode */ }
        for (const b of root.querySelectorAll('[data-tonight-aid]')) b.setAttribute('aria-pressed', String(b === chosenAid));
        drawTonight();
        return;
      }
      if (ev.target.closest('[data-tonight-more]')) { moreTonight = true; drawTonight(); return; }
      const telescope = ev.target.closest('[data-tonight-telescope]');
      if (telescope) {
        const name = telescope.dataset.tonightTelescope, piece = explorer.equipment.pieces.find(p => p.type === 'telescope' && p.name === name);
        if (!piece) return;
        explorer.useEquipment(pieceSettings(piece, 'eyepiece'));
        drawTonight().then(() => [...root.querySelectorAll('[data-tonight-telescope]')].find(b => b.dataset.tonightTelescope === name)?.focus({ preventScroll: true }));
        return;
      }
      const chosenSetup = ev.target.closest('[data-tonight-setup]');
      if (chosenSetup) {
        const { tonightName, tonightTime } = chosenSetup.parentElement.querySelector('[data-tonight-name]').dataset;
        explorer.closePanel(); explorer.setTime(Number(tonightTime));
        explorer.useEquipment(JSON.parse(chosenSetup.dataset.tonightSetup), tonightName);
        return;
      }
      const sight = ev.target.closest('[data-tonight-name]');
      if (sight) {
        explorer.closePanel(); explorer.setTime(Number(sight.dataset.tonightTime));
        explorer.focus(sight.dataset.tonightName, { fit: true });
        return;
      }
      const planet = ev.target.closest('[data-almanac-planet]');
      if (planet) {
        const body = planet.dataset.almanacPlanet;
        dialog.querySelector('[data-almanac-dialog-title]').textContent = `${title(body)} · visibility`;
        dialog.querySelector('[data-almanac-dialog-body]').replaceChildren(root.querySelector(`[data-almanac-detail="${body}"]`).content.cloneNode(true));
        dialog.showModal();
        dialog.querySelector('[data-almanac-dialog-title]').focus({ preventScroll: true });
        return;
      }
      if (ev.target.closest('[data-almanac-dialog-close]')) { dialog.close(); return; }
      const step = ev.target.closest('[data-almanac-step]')?.dataset.almanacStep;
      if (step) {
        const next = Number(step) > 0 ? d.end + 1 : d.start - 1;
        if (validTime(next)) { date = next; render(); root.querySelector(`[data-almanac-step="${step}"]`).focus(); }
      } else if (ev.target.closest('[data-almanac-today]')) { date = observingAlmanacDate(Date.now() / 1000, explorer.place, zone, explorer.terrainHorizon); render(); root.querySelector('[data-almanac-today]').focus(); }
      if (ev.target.closest('[data-almanac-date-mode]')) {
        keyboardDate = true; input.readOnly = false; input.focus();
      }
      if (ev.target.closest('[data-almanac-terrain]') && !terrainLoading) {
        terrainLoading = true; terrainError = ''; render();
        Promise.resolve().then(() => explorer.loadAlmanacTerrain()).then(() => {
          if (!explorer.terrainHorizon) terrainError = 'Terrain could not be prepared. Try again from the ground controls.';
        }).catch(e => { terrainError = e.message; }).finally(() => {
          terrainLoading = false;
          if (!job.stop && root.isConnected) render();
        });
      }
      const event = ev.target.closest('[data-almanac-time], [data-almanac-sky-time]');
      if (event) {
        closeDetails(); explorer.closePanel();
        explorer.setTime(Number(event.dataset.almanacTime ?? event.dataset.almanacSkyTime));
        if (event.dataset.other) explorer.focusPair(title(event.dataset.body), title(event.dataset.other));
        else explorer.focus(title(event.dataset.body), { fit: true });
      }
    };
    input.onchange = () => {
      const parsed = parseSkyInput(`${input.value.trim()} 12:00`, zone);
      const valid = Number.isFinite(parsed) && validTime(parsed);
      input.setCustomValidity(valid ? '' : translate(`Enter a valid date from ${SKY_YEARS}.`));
      if (valid) { date = parsed; render(); root.querySelector('[data-almanac-today]').focus({ preventScroll: true }); } else input.reportValidity();
    };
    // Independent of the chart and highlights below; both hand the page back
    setTimeout(async () => {
      if (currentJob.stop || !root.isConnected) return;
      const failed = () => { if (!currentJob.stop && root.isConnected) root.querySelector('[data-almanac-tonight]').textContent = 'The list could not be calculated for this date.'; };
      let list;
      try {
        list = await tonight(...almanacNight(d.mid, zone), explorer.place, terrain, { settings: explorer.airSettings, stopped: () => currentJob.stop || !root.isConnected });
        if (!list || currentJob.stop) return;
        // (a slow connection does not hold the list)
        await Promise.race([explorer.lightPollutionReady, new Promise(resolve => setTimeout(resolve, 3000))]);
        if (currentJob.stop || !root.isConnected) return;
        tonightList = list;
        await drawTonight();
      } catch { failed(); return; }
      // (null with the forecast off, offline, or outside its days)
      const forecast = await Promise.resolve(explorer.nightForecast?.(list.dark[0], list.dark.at(-1))).catch(() => null);
      const clouds = forecast && nightClouds(forecast, list.dark), line = root.querySelector('[data-tonight-clouds]');
      if (!clouds || currentJob.stop || !line) return;
      line.innerHTML = `<span>${`Forecast clouds while it is dark: ${Math.round(clouds.mean)}% on average, least near ${clock(clouds.t).slice(0, 5)} (${Math.round(clouds.least)}%)`}</span> · <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>`;
      line.hidden = false;
    }, 0);
    // Let the summary paint before the wider event search, which yields
    // between pairs. A replaced page cannot receive stale results.
    setTimeout(async () => {
      if (currentJob.stop || !root.isConnected) return;
      try {
        const [start, end] = almanacNight(d.mid, zone), rows = [];
        for (const body of BODIES) {
          if (currentJob.stop || !root.isConnected) return;
          rows.push({ body, flat: visibilityIntervals(body, start, end, explorer.place), terrain: terrain ? visibilityIntervals(body, start, end, explorer.place, terrain) : null });
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        if (currentJob.stop || !root.isConnected) return;
        root.querySelector('[data-almanac-visibility]').innerHTML = visibilityChart(start, end, rows, t => horizontal('sun', t, explorer.place).alt, zone, terrain);
        layoutCrossingTimes(root);
      } catch {
        if (!currentJob.stop && root.isConnected) root.querySelector('[data-almanac-visibility]').textContent = 'Visibility could not be calculated for this date.';
      }
      if (currentJob.stop || !root.isConnected) return;
      try {
        const events = await dailyHighlights(d.start, d.end, currentJob);
        if (!events || currentJob.stop || !root.isConnected) return;
        root.querySelector('[data-almanac-highlights]').innerHTML = events.map((e, i) => calendarRow(`<button type="button" class="coelum-event" data-almanac-time="${e.t}" data-body="${e.body}"${e.other ? ` data-other="${esc(e.other)}"` : ''}><b>${esc(e.name)}</b><span>${clock(e.t)} · Show in sky</span>${e.note ? `<small>${esc(e.note)}</small>` : ''}</button>`, i, e.t)).join('') + (events.length > 1 && inCalendar(d.start) ? calendarAll : '') || '<p class="coelum-panel-note">No events in the categories covered today.</p>';
      } catch { if (!currentJob.stop && root.isConnected) root.querySelector('[data-almanac-highlights]').textContent = 'Highlights could not be calculated for this date.'; }
    }, 0);
  };
  render();
  root.closest('[data-panel]')?.querySelector('[data-action="close-panel"]')?.focus({ preventScroll: true });
  return () => { if (job) job.stop = true; labelResize.disconnect(); pendingDate = null; if (wheelRoot.open) wheelRoot.close(); wheelRoot.hidden = true; closeDetails(); moonCanvas.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext(); };
}

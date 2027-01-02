// The Sun and the Moon of a day at a place, to the minute, rising and setting
// over the place's own skyline, as in Coelum's almanac (js/dayalmanac.js).
import { t } from '../js/i18n.js';
import { dailyAlmanac, visibilityIntervals } from '../js/dayalmanac.js';
import { moonDisk, topocentric, horizontal, nextPhase } from '../js/astro.js';

const element = (tag, text = '', name = '') => { const e = document.createElement(tag); e.textContent = text; if (name) e.className = name; return e; };
// To the nearest minute, but never into the next day. Seconds in, ms out.
export const toMinute = (s, end) => { const m = Math.round(s / 60); return (m * 60 < end ? m : m - 1) * 60e3; };
export const duration = seconds => { const m = Math.round(seconds / 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };

// The terrain's altitude at an azimuth, from the skyline all around.
export const skylineAt = profile => az => { const n = profile.length, x = ((az % 360) + 360) % 360 * n / 360, i = Math.floor(x), f = x - i; return profile[i % n] * (1 - f) + profile[(i + 1) % n] * f; };
// When a body comes out and goes for good over a skyline, in a day, and when
// it is only behind the mountains in between: a ridge makes no second
// sunrise. `seen`: how long it is in view, s. The search goes past the
// midnights, as the Moon may be up, and behind a ridge, at either.
const BRIEF = 120, HALF_DAY = 43200;
export function skylineTimes(body, start, end, place, terrain) { return inDay(viewOver(body, start - HALF_DAY, end + HALF_DAY, place, terrain), start, end); }
// The same in two steps, for many days at once (sun-year.js): all from `start` to
// `end`, { intervals in view, passes from coming out to going for good, gaps
// behind ridges between them }, then what of it is in a day.
export function viewOver(body, start, end, place, terrain, where = t => horizontal(body, t, place)) {
  const passes = [], gaps = [], { intervals } = visibilityIntervals(body, start, end, place, terrain, where);
  const stillUp = (a, b) => { for (let t = a; t < b; t += 300) if (where(t).alt < -.8) return false; return where(b).alt >= -.8; };
  for (const [a, b] of intervals) {
    const last = passes.at(-1);
    if (last && stillUp(last[1], a)) { if (a - last[1] >= BRIEF) gaps.push([last[1], a]); last[1] = b; }
    else passes.push([a, b]);
  }
  return { intervals, passes, gaps };
}
export function inDay({ intervals, passes, gaps }, start, end) {
  const inside = t => t >= start && t < end;
  return { rise: passes.map(p => p[0]).filter(inside), set: passes.map(p => p[1]).filter(inside), hidden: gaps.filter(([a, b]) => b > start && a < end).map(([a, b]) => [Math.max(start, a), Math.min(end, b)]),
    seen: intervals.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, end) - Math.max(a, start)), 0) };
}

let picture = null;
const moonPicture = () => picture ??= new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => { picture = null; done(null); }; i.src = new URL('../img/moon.webp', import.meta.url).href; });
// The Moon as moonDisk has it (x to the west, y to the north, z towards us),
// north up, or south up from the southern hemisphere.
async function drawMoon(canvas, { sun, pole }, south) {
  const image = await moonPicture(), size = canvas.width = canvas.height = 252, g = canvas.getContext('2d');
  g.translate(size / 2, size / 2); g.scale(size / 2 - 1, size / 2 - 1);
  if (south) g.rotate(Math.PI);
  g.fillStyle = '#c9c7c0'; g.beginPath(); g.arc(0, 0, 1, 0, 2 * Math.PI); g.fill();
  if (image) { g.save(); g.clip(); g.rotate(Math.atan2(pole[0], pole[1])); g.drawImage(image, -1, -1, 2, 2); g.restore(); }
  // The dark part: the half away from the Sun, up to the terminator.
  g.rotate(Math.atan2(-sun[1], sun[0])); g.beginPath();
  g.arc(0, 0, 1, Math.PI / 2, Math.PI * 1.5);
  for (let i = 0; i <= 48; i++) { const a = -Math.PI / 2 + Math.PI * i / 48; g.lineTo(-sun[2] * Math.cos(a), Math.sin(a)); }
  g.closePath(); g.fillStyle = '#10151be0'; g.fill();
}

const PHASES = ['New Moon', 'First quarter', 'Full Moon', 'Last quarter'];
// The two cards of a day (placeTime's number); place: [lat, lon, metres];
// profile: its skyline, or null while there is none.
export function almanacCards({ day, clock, place, profile, say }) {
  const d = dailyAlmanac(clock.at(day, 12) / 1000, place, clock.zone);
  const at = s => clock.clock(toMinute(s, d.end)), times = list => list.length ? list.map(at).join(' / ') : t('None this day');
  const over = body => profile && skylineTimes(body, d.start, d.end, place, skylineAt(profile)), risesAndSets = list => profile ? times(list) : '–';
  const behind = body => body?.hidden.length ? [[t('Behind the mountains'), body.hidden.map(([a, b]) => `${at(a)}–${at(b)}`).join(' / ')]] : [];
  const table = rows => { const dl = element('dl'); for (const [name, value] of rows) { const row = element('div'); row.append(element('dt', name), element('dd', value)); dl.append(row); } return dl; };
  const card = (name, ...parts) => { const section = element('section', '', 'card'); section.append(element('h2', name), ...parts); return section; };

  const sunOver = over('sun'), moonOver = over('moon');
  const allDay = !sunOver ? '' : !sunOver.seen ? t(d.daylight > 0 ? 'Sun behind the mountains all day.' : 'Sun below the horizon all day.') : sunOver.seen > d.end - d.start - 1 ? t('Sun above the horizon all day.') : '';
  const sun = card(t('Sun'), ...allDay ? [element('p', allDay)] : [], table([
    [t('Civil dawn'), times(d.civil.rise)], [t('Sunrise'), risesAndSets(sunOver?.rise)], ...behind(sunOver), [t('Solar noon'), times(d.noon === null ? [] : [d.noon])],
    [t('Sunset'), risesAndSets(sunOver?.set)], [t('Civil dusk'), times(d.civil.set)], [t('Sun in view'), sunOver ? duration(sunOver.seen) : '–']]));

  const phase = element('div', '', 'phase'), canvas = element('canvas'), words = element('div');
  canvas.setAttribute('aria-hidden', 'true');
  drawMoon(canvas, moonDisk(d.mid, topocentric('moon', d.mid, place), place), place[0] < 0);
  words.append(element('b', t(d.phaseName)), element('span', say('{1}% illuminated', Math.round(d.phase.fraction * 100))), element('span', say('{1} days old', d.phase.age.toFixed(1))));
  phase.append(canvas, words);
  // In the order of the day.
  const moon = [[t('Moonrise'), moonOver?.rise], [t('Moonset'), moonOver?.set]].sort((a, b) => (a[1]?.[0] ?? Infinity) - (b[1]?.[0] ?? Infinity) || 0);
  // From this day on, itself included.
  const phases = PHASES.map((name, k) => [t(name), nextPhase(d.start, k * 90)]).sort((a, b) => a[1] - b[1]);
  return [sun, card(t('Moon'), phase, table([...moon.map(([name, list]) => [name, risesAndSets(list)]), ...behind(moonOver)]),
    element('h3', t('Next phases')), table(phases.map(([name, s]) => [name, clock.day(s * 1000)])))];
}

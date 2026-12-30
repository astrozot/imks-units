// The maps of the Earth in the past over the whole screen, flat (Mollweide's
// projection: all of it, areas true) or on a globe to turn (orthographic:
// paleo-globe.js), with a grid if wanted: zoom, pan, and play
// them one after the other, from the oldest to today, with the time, its era,
// period and epoch. Opened from the geology page. The maps come in two sizes:
// the larger ones (paleo/large/) only when their detail can be seen.
import { UNITS, RANKS, pick } from './time-scale.js';
import { WIDTH, HEIGHT, COASTS, PALEO_TIMES, placeAt, namesAt, project, unprojectFlat, pictureURL, creditOf } from './paleo.js';
import { createGlobe } from './paleo-globe.js';
import { projector, unproject, linesPath } from '../js/orthographic.js';

const LABELS = {
  view: ['The Earth in the past', 'La Terra nel passato', 'La Terre dans le passé', 'Die Erde in der Vergangenheit', 'La Tierra en el pasado'],
  ago: ['{n} million years ago', '{n} milioni di anni fa', 'Il y a {n} millions d’années', 'Vor {n} Millionen Jahren', 'Hace {n} millones de años'], today: ['Today', 'Oggi', 'Aujourd’hui', 'Heute', 'Hoy'],
  play: ['Play', 'Avvia', 'Lire', 'Abspielen', 'Reproducir'], pause: ['Pause', 'Pausa', 'Pause', 'Pause', 'Pausa'],
  older: ['Older map', 'Mappa precedente', 'Carte plus ancienne', 'Ältere Karte', 'Mapa más antiguo'], newer: ['Newer map', 'Mappa successiva', 'Carte plus récente', 'Jüngere Karte', 'Mapa más reciente'],
  time: ['Time', 'Tempo', 'Temps', 'Zeit', 'Tiempo'], close: ['Close', 'Chiudi', 'Fermer', 'Schließen', 'Cerrar'],
  closer: ['Zoom in', 'Ingrandisci', 'Zoom avant', 'Vergrößern', 'Acercar'], farther: ['Zoom out', 'Riduci', 'Zoom arrière', 'Verkleinern', 'Alejar'],
  globe: ['Globe', 'Globo', 'Globe', 'Globus', 'Globo'], flat: ['Flat map', 'Mappa piana', 'Carte plane', 'Flache Karte', 'Mapa plano'], grid: ['Grid', 'Reticolo', 'Quadrillage', 'Gradnetz', 'Cuadrícula'],
  equator: ['Equator', 'Equatore', 'Équateur', 'Äquator', 'Ecuador'],
  failed: ['This map could not be loaded. Check the connection.', 'Impossibile caricare questa mappa. Controlla la connessione.', 'Impossible de charger cette carte. Vérifiez la connexion.', 'Diese Karte konnte nicht geladen werden. Verbindung prüfen.', 'No se pudo cargar este mapa. Comprueba la conexión.'],
};
// From the oldest to today, as the bars of the time scale.
export const ORDER = [...PALEO_TIMES].reverse();
// The era, period and epoch of a time.
export const unitsThen = time => ['era', 'period', 'epoch'].map(rank => UNITS.find(u => u.rank === rank && u.from >= time && u.to <= time)).filter(Boolean);
// The part of the view a map w × h takes, w0 wide when all of it is seen:
// never smaller, and never leaving empty space it could fill.
export const MOST = 8;
export function settle({ k, x, y }, width, height) {
  const zoom = Math.max(1, Math.min(MOST, k)), w = Math.min(width, height * 2) * zoom, h = w / 2;
  const inside = (at, size, room) => size <= room ? (room - size) / 2 : Math.max(room - size, Math.min(0, at));
  return { k: zoom, x: inside(x, w, width), y: inside(y, h, height), w, h };
}
// Zoomed by `factor` around a point of the view.
export function zoomed(view, factor, px, py, width, height) {
  const k = Math.max(1, Math.min(MOST, view.k * factor)), f = k / view.k;
  return settle({ k, x: px - (px - view.x) * f, y: py - (py - view.y) * f }, width, height);
}
// The globe: its middle, and its zoom `k` (1: all of it in the view).
export const radiusOf = (k, width, height) => Math.min(width, height) * .47 * k;
const around = lon => ((lon + 180) % 360 + 360) % 360 - 180;
// Turned by a drag of dx, dy points. (North stays up.)
export const turned = ({ k, lat, lon }, dx, dy, radius) => { const degree = 180 / Math.PI / radius; return { k, lat: Math.max(-90, Math.min(90, lat + dy * degree)), lon: around(lon - dx * degree / Math.max(.25, Math.cos(lat * Math.PI / 180))) }; };
// Zoomed around a point of the view, whose place stays there.
export function closerTo(ball, factor, x, y, width, height) {
  const at = b => ({ lat0: b.lat, lon0: b.lon, s: radiusOf(b.k, width, height) }), place = unproject(at(ball), width, height, x, y);
  let next = { ...ball, k: Math.max(1, Math.min(MOST, ball.k * factor)) };
  if (place && next.k > 1) for (let i = 0; i < 4; i++) { const [px, py, front] = projector(at(next), width, height)(place); if (!front) break; next = turned(next, x - px, y - py, at(next).s); }
  return next;
}
// The grid: parallels and meridians every 30°, the Equator apart.
const range = (from, to, step) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
const PARALLELS = [-60, -30, 0, 30, 60], MERIDIANS = range(-180, 150, 30).map(lon => range(-90, 90, 3).map(lat => [lat, lon]));
const parallel = lat => range(-180, 180, 3).map(lon => [lat, lon]), GRID = [...PARALLELS.filter(Boolean).map(parallel), ...MERIDIANS], EQUATOR = [parallel(0)];
// How it was left the last time.
const KEPT = 'terra:paleo-view';
const kept = () => { try { return JSON.parse(localStorage.getItem(KEPT)) || {}; } catch { return {}; } };
const keep = value => { try { localStorage.setItem(KEPT, JSON.stringify(value)); } catch { /* not remembered */ } };
// Between two places, by the part of the way done; and how far apart they are.
const vector = ([lat, lon]) => { const r = Math.PI / 180, c = Math.cos(lat * r); return [c * Math.cos(lon * r), c * Math.sin(lon * r), Math.sin(lat * r)]; };
const apart = (a, b) => { const p = vector(a), q = vector(b); return Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))) * 180 / Math.PI; };
const between = (a, b, part) => { if (part >= 1 || a === b) return b; const p = vector(a), q = vector(b), [x, y, z] = p.map((v, i) => v + (q[i] - v) * part); return [Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI, Math.atan2(y, x) * 180 / Math.PI]; };
const STEP = 750, FADE = 350, SHARP = 1300;

const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };
const icon = name => { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); svg.setAttribute('aria-hidden', 'true'); use.setAttribute('href', `#i-${name}`); svg.append(use); return svg; };
const draw_ = (tag, className) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); if (className) el.setAttribute('class', className); return el; };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// `texts`: the geology page's own (you, lay, north, south, nowhere, crust) in
// the language; `onUnit`: called with a unit of time tapped, the view closed.
export function openWorld({ time = ORDER[0], play = false, language = 'en', place = null, texts, onUnit }) {
  const L = key => pick(LABELS[key], language), at = Math.max(0, ['en', 'it', 'fr', 'de', 'es'].indexOf(language));
  const button = (name, label, onclick) => { const b = make('button', 'icon'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.append(typeof name === 'string' && name.length > 1 ? icon(name) : name); b.onclick = onclick; return b; };
  const dialog = make('dialog', 'world-view'); dialog.setAttribute('aria-label', L('view')); dialog.translate = false;
  const head = make('div', 'world-head'), when = make('div', 'world-when'), title = make('b'), units = make('div', 'world-units'); when.append(title, units);
  head.append(when, button('close', L('close'), () => dialog.close()));
  const stage = make('div', 'world-stage'), earth = make('div', 'world-map'), pictures = make('div'), names = make('div'), net = draw_('svg', 'world-net'), lines = draw_('path'), equator = draw_('path', 'equator'), degrees = make('div', 'world-degrees'), kinds = make('div', 'world-zoom world-kinds'), zooms = make('div', 'world-zoom');
  net.setAttribute('aria-hidden', 'true'); net.setAttribute('preserveAspectRatio', 'none'); net.append(lines, equator); earth.append(pictures, net, names); stage.append(earth, degrees, kinds, zooms);
  const note = make('div', 'world-note'), said = make('p'), credit = make('a'); credit.target = '_blank'; credit.rel = 'noopener'; note.append(said, credit);
  const controls = make('div', 'world-controls'), older = button('back', L('older'), () => { stop(); go(index - 1); }), newer = button('back', L('newer'), () => { stop(); go(index + 1); }), playing = button('play', L('play'), () => run ? stop() : start());
  newer.classList.add('newer'); playing.classList.add('world-play');
  const scale = make('div', 'world-scale'), strip = make('div', 'world-strip'), eras = make('div', 'world-eras'), slider = make('input');
  Object.assign(slider, { type: 'range', min: 0, max: ORDER.length - 1, step: 1 }); slider.setAttribute('aria-label', L('time')); slider.oninput = () => { stop(); go(+slider.value); };
  // One part for each map, in the colour of its period; the names of the longer eras.
  for (const t of ORDER) { const part = make('i'); part.style.background = (unitsThen(t)[1] || unitsThen(t)[0]).color; strip.append(part); }
  for (const era of new Set(ORDER.map(t => unitsThen(t)[0]))) { const maps = ORDER.filter(t => unitsThen(t)[0] === era).length, name = make('span', '', maps > 9 ? pick(era.names, language) : ''); name.style.flexGrow = maps; eras.append(name); }
  scale.append(strip, slider, eras); const steps = make('div', 'world-steps'); steps.append(older, playing, newer); controls.append(steps, scale);
  dialog.append(head, stage, note, controls);

  // --- The view
  let view = { k: 1, x: 0, y: 0 }, size = [0, 0];
  let globe = null, ball = { k: 1, lat: 15, lon: 10 }, grid = false, moving = null, frame = 0, free = false, following = null;
  const flatLines = list => list.map(line => `M${line.map(p => project(...p).map(v => v.toFixed(1)).join(' ')).join('L')}`).join('');
  // The latitudes, each where its parallel comes into view on the left.
  const latitudes = PARALLELS.map(lat => { const el = make('span', lat ? '' : 'equator', lat ? `${Math.abs(lat)}° ${lat > 0 ? 'N' : 'S'}` : L('equator')); degrees.append(el); return { lat, el }; });
  const number = () => {
    const [w, h] = size;
    for (const { lat, el } of latitudes) {
      let at = null;
      if (globe) { const P = projector({ lat0: ball.lat, lon0: ball.lon, s: radiusOf(ball.k, w, h) }, w, h); for (let d = -80; d <= 0 && !at; d += 1) { const p = P([lat, ball.lon + d]); if (p[2] && p[0] >= 4) at = p; } }
      else { const [x, y] = project(lat, -180); at = [Math.max(4, view.x + x / WIDTH * view.w + 4), view.y + y / HEIGHT * view.h]; }
      el.hidden = !at || at[0] > w - 40 || at[1] < 12 || at[1] > h - 4; if (at) Object.assign(el.style, { left: `${at[0]}px`, top: `${at[1]}px` });
    }
  };
  const flatGrid = () => { net.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`); lines.setAttribute('d', flatLines(GRID)); equator.setAttribute('d', flatLines(EQUATOR)); };
  // The globe, once for each frame of the screen: the map, the grid, the names.
  const paint = () => { if (!frame) frame = requestAnimationFrame(now => { frame = 0; if (globe) drawGlobe(now); }); };
  function drawGlobe(now) {
    const [w, h] = size, radius = radiusOf(ball.k, w, h);
    if (moving && now - moving >= FADE) moving = null;
    const part = moving ? Math.max(0, (now - moving) / FADE) : 1;
    if (following) { const [lat, lon] = between(following.from, following.to, part); ball = { ...ball, lat, lon }; if (part === 1) following = null; }
    const P = projector({ lat0: ball.lat, lon0: ball.lon, s: radius }, w, h);
    globe.draw({ width: w, height: h, radius, lat0: ball.lat, lon0: ball.lon, blend: part });
    for (const [key, el] of marks) {
      const at = between(el.from, el.place, part), [x, y, front] = P(at); if (part === 1) el.from = el.place;
      // (Names at the very edge would hang over it.)
      el.node.hidden = !front || (key !== 'you' && Math.hypot(x - w / 2, y - h / 2) > radius * .93);
      el.node.style.left = `${x}px`; el.node.style.top = `${y}px`; if (key === 'you') el.node.classList.toggle('left', x > w - 60);
    }
    if (grid) { net.setAttribute('viewBox', `0 0 ${w} ${h}`); lines.setAttribute('d', linesPath(GRID, P, false, [w, h])); equator.setAttribute('d', linesPath(EQUATOR, P, false, [w, h])); number(); }
    if (moving) paint();
  }
  // What to look at: the place, or the middle of the continents. Unless turned
  // by hand, the globe follows it, just enough to keep it well in view.
  const subject = () => {
    const you = marks.get('you'); if (you) return you.place;
    const lands = [...marks.values()].filter(el => !el.node.classList.contains('sea')).map(el => vector(el.place)); if (!lands.length) return null;
    const [x, y, z] = [0, 1, 2].map(i => lands.reduce((sum, v) => sum + v[i], 0)); return [Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI, Math.atan2(y, x) * 180 / Math.PI];
  };
  const follow = () => {
    const to = !free && subject(); following = null; if (!to) return;
    const from = [ball.lat, ball.lon], far = apart(from, to), most = 40 / ball.k;
    if (far > most) following = { from, to: between(from, to, 1 - most / far) };
  };
  const turn = next => { ball = next; layout(); };
  // To the globe with what is in the middle of the flat map, and back.
  function setGlobe(on) {
    if (on === !!globe) return;
    const [w, h] = size;
    if (on) {
      globe = createGlobe(() => setGlobe(false)); if (!globe) { round.hidden = true; return; }
      if (view.k > 1) { const [lat, lon] = unprojectFlat((w / 2 - view.x) / view.w * WIDTH, (h / 2 - view.y) / view.h * HEIGHT); ball = { lat, lon, k: Math.max(1, Math.min(MOST, view.w / radiusOf(5.6, w, h))) }; }
      else { const at = subject(); ball = { ...(at ? { lat: at[0], lon: at[1] } : ball), k: 1 }; }
      free = false; following = null;
      stage.prepend(globe.canvas); pictures.replaceChildren(); if (shown) globe.show(shown.img); moving = null;
    } else {
      const k = ball.k > 1 ? radiusOf(5.6 * ball.k, w, h) / Math.min(w, h * 2) : 1, all = settle({ k, x: 0, y: 0 }, w, h), [x, y] = project(ball.lat, ball.lon);
      view = settle({ k, x: w / 2 - x / WIDTH * all.w, y: h / 2 - y / HEIGHT * all.h }, w, h);
      globe.close(); globe = null; if (shown) pictures.replaceChildren(shown.img); flatGrid();
      for (const [key, el] of marks) { el.node.hidden = false; el.node.style.left = `${el.x / WIDTH * 100}%`; el.node.style.top = `${el.y / HEIGHT * 100}%`; if (key === 'you') el.node.classList.toggle('left', el.x > WIDTH - 90); }
    }
    stage.classList.toggle('round', on); round.replaceChildren(icon(on ? 'map' : 'globe')); round.title = L(on ? 'flat' : 'globe'); round.setAttribute('aria-label', round.title); layout();
  }
  const setGrid = on => { grid = on; net.style.display = degrees.style.display = on ? '' : 'none'; net_.setAttribute('aria-pressed', String(on)); layout(); };
  const save = () => keep({ globe: !!globe, grid });
  const round = button('globe', L('globe'), () => { setGlobe(!globe); save(); }), net_ = button('grid', L('grid'), () => { setGrid(!grid); save(); }); kinds.append(round, net_);
  const place_ = next => { view = next; layout(); };
  function layout() {
    if (!size[0]) return;
    const { k } = globe ? ball : view; closer.disabled = k >= MOST; farther.disabled = k <= 1; stage.classList.toggle('zoomed', !!globe || k > 1);
    if (index >= 0 && !run) sharpen();
    if (globe) { Object.assign(earth.style, { left: 0, top: 0, width: `${size[0]}px`, height: `${size[1]}px`, fontSize: `${Math.max(11, Math.min(17, radiusOf(k, ...size) * .07))}px` }); paint(); return; }
    Object.assign(earth.style, { left: `${view.x}px`, top: `${view.y}px`, width: `${view.w}px`, height: `${view.h}px` });
    earth.style.fontSize = `${Math.max(11, Math.min(17, 21 * view.w / WIDTH))}px`;
    if (grid) number();
  }
  const zoom = (factor, x = size[0] / 2, y = size[1] / 2) => globe ? turn(closerTo(ball, factor, x, y, ...size)) : place_(zoomed(view, factor, x, y, ...size));
  const closer = button('+', L('closer'), () => zoom(1.6)), farther = button('−', L('farther'), () => zoom(1 / 1.6)); zooms.append(closer, farther);
  // (Turning the phone keeps the middle of the view.)
  const fit = () => {
    const [w, h] = [stage.clientWidth, stage.clientHeight]; if (!w || !h || (w === size[0] && h === size[1])) return;
    const next = settle({ k: view.k, x: 0, y: 0 }, w, h);
    if (view.w) { next.x = w / 2 - (size[0] / 2 - view.x) / view.w * next.w; next.y = h / 2 - (size[1] / 2 - view.y) / view.h * next.h; }
    size = [w, h]; place_(settle(next, w, h));
  };
  const fingers = new Map(); let moved = 0, tap = null;
  const spot = event => { const box = stage.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; };
  const middle = () => { const all = [...fingers.values()].slice(0, 2), [a, b = a] = all; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, apart: Math.hypot(a[0] - b[0], a[1] - b[1]) }; };
  stage.addEventListener('pointerdown', event => {
    if (event.target.closest('button') || event.button) return;
    if (!fingers.size) moved = 0; else moved = Infinity;
    fingers.set(event.pointerId, spot(event)); stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', event => {
    if (!fingers.has(event.pointerId)) return;
    const before = middle(); fingers.set(event.pointerId, spot(event)); const after = middle();
    moved += Math.hypot(after.x - before.x, after.y - before.y);
    if (globe) {
      free = true; following = null; turn(turned(ball, after.x - before.x, after.y - before.y, radiusOf(ball.k, ...size)));
      if (before.apart > 5 && after.apart > 5) zoom(after.apart / before.apart, after.x, after.y); return;
    }
    const next = { ...view, x: view.x + after.x - before.x, y: view.y + after.y - before.y };
    place_(before.apart > 5 && after.apart > 5 ? zoomed(next, after.apart / before.apart, after.x, after.y, ...size) : settle(next, ...size));
  });
  stage.addEventListener('pointerup', event => {
    if (!fingers.delete(event.pointerId) || moved > 8) { tap = null; return; }
    // Two taps: closer there, or all of it again.
    const [x, y] = spot(event), now = event.timeStamp;
    if (tap && now - tap.now < 350 && Math.hypot(x - tap.x, y - tap.y) < 30) { tap = null; zoom((globe ? ball : view).k > 1.05 ? 1 / MOST : 2.5, x, y); } else tap = { x, y, now };
  });
  stage.addEventListener('pointercancel', event => { fingers.delete(event.pointerId); tap = null; });
  stage.addEventListener('wheel', event => { event.preventDefault(); zoom(Math.exp(-event.deltaY * (event.ctrlKey ? .01 : .002)), ...spot(event)); }, { passive: false });

  // --- The maps
  let index = -1, shown = null, run = 0, runs = 0, wanted = 0;
  const ready = new Map(), large = () => (globe ? radiusOf(5.6 * ball.k, ...size) : view.w) * devicePixelRatio > SHARP;
  const load = (time, big) => {
    const key = pictureURL(time, big);
    if (!ready.has(key)) {
      const img = new Image(); img.alt = ''; img.draggable = false; img.src = key;
      ready.set(key, img.decode().then(() => ({ img, time, big }))); ready.get(key).catch(() => ready.delete(key));
      if (ready.size > 6) ready.delete(ready.keys().next().value);
    }
    return ready.get(key);
  };
  // The map to show, in the size needed now; the small one if the large one fails.
  const best = time => large() ? load(time, true).catch(() => load(time, false)) : load(time, false);
  const put = picture => {
    if (shown === picture) return;
    const fade = shown && shown.time !== picture.time; shown = picture;
    if (globe) { globe.canvas.classList.remove('failed'); globe.show(picture.img); moving = fade && !matchMedia('(prefers-reduced-motion: reduce)').matches ? performance.now() : null; paint(); return; }
    pictures.append(picture.img); picture.img.getAnimations().forEach(a => a.cancel());
    const clear = () => { if (shown === picture) pictures.replaceChildren(picture.img); };
    if (fade && !matchMedia('(prefers-reduced-motion: reduce)').matches) picture.img.animate({ opacity: [0, 1] }, { duration: FADE }).finished.then(clear, () => {}); else clear();
  };
  async function sharpen() {
    const time = ORDER[index]; if (!large() || !shown || shown.time !== time || shown.big) return;
    try { const picture = await load(time, true); if (ORDER[index] === time && shown.time === time) put(picture); } catch { /* the small one stays */ }
  }
  // Names and the place's mark move with their continents; from one side of
  // the map to the other they do not cross it.
  const marks = new Map();
  const mark = (key, x, y, fill, place = unprojectFlat(x, y)) => {
    let el = marks.get(key);
    if (el && (globe ? apart(el.place, place) > 40 : Math.hypot(el.x - x, el.y - y) > 110)) { el.node.remove(); el = null; }
    if (!el) { el = { node: make('span') }; fill(el.node); names.append(el.node); marks.set(key, el); }
    Object.assign(el, { x, y, place, from: moving && el.from || place }); if (globe) { paint(); return; } el.node.style.left = `${x / WIDTH * 100}%`; el.node.style.top = `${y / HEIGHT * 100}%`;
  };
  const drop = key => { marks.get(key)?.node.remove(); marks.delete(key); };
  function write(time, position) {
    const list = namesAt(time, at);
    for (const key of [...marks.keys()]) if (key !== 'you' && !list.some(n => n.name === key)) drop(key);
    for (const { name, x, y, sea } of list) mark(name, x, y, el => { el.textContent = name; if (sea) el.className = 'sea'; });
    if (position) mark('you', ...project(...position), el => { el.className = 'you'; el.append(make('i'), make('b', '', texts.you)); }, position); else drop('you');
    if (position && !globe) marks.get('you').node.classList.toggle('left', marks.get('you').x > WIDTH - 90);
    if (globe) { follow(); paint(); }
    const lay = position && time ? texts.lay.replace('{n}', texts[position[0] < 0 ? 'south' : 'north'].replace('{n}', Math.round(Math.abs(position[0])))) : '';
    said.textContent = time > COASTS ? [lay, texts.crust].filter(Boolean).join(' ') : place && position === null ? texts.nowhere : lay;
  }
  const said_ = time => time ? L('ago').replace('{n}', time.toLocaleString(language)) : L('today');
  // Shows map `next`; false if it could not be loaded.
  async function go(next) {
    index = Math.max(0, Math.min(ORDER.length - 1, next)); const time = ORDER[index], turn = ++wanted, chain = unitsThen(time);
    title.textContent = said_(time); slider.value = index; slider.setAttribute('aria-valuetext', `${said_(time)}, ${chain.map(u => pick(u.names, language)).join(', ')}`);
    units.replaceChildren(...chain.flatMap((u, i) => { const b = make('button', '', pick(u.names, language)); b.type = 'button'; b.title = pick(RANKS[u.rank], language); b.onclick = () => { dialog.close(); onUnit?.(u); }; return i ? [' › ', b] : [b]; }));
    head.style.borderColor = (chain[1] || chain[0]).color; older.disabled = !index; newer.disabled = index === ORDER.length - 1;
    const made = creditOf(time); credit.textContent = made.text; credit.href = made.href;
    // (undefined: the plates could not be loaded.)
    const position = place ? placeAt(...place, time).catch(() => undefined) : undefined;
    try {
      const [picture, where] = await Promise.all([best(time), position]);
      if (turn !== wanted) return true;
      put(picture); write(time, where); sharpen(); return true;
    } catch {
      if (turn === wanted) { stop(); shown = null; pictures.replaceChildren(); globe?.canvas.classList.add('failed'); for (const key of [...marks.keys()]) drop(key); said.textContent = L('failed'); }
      return false;
    }
  }
  const label = () => { const name = run ? 'pause' : 'play'; playing.replaceChildren(icon(name)); playing.title = L(name); playing.setAttribute('aria-label', L(name)); };
  function stop() { if (!run) return; run = 0; label(); sharpen(); }
  // On to today; from today, again from the oldest.
  async function start() {
    const mine = run = ++runs; free = false; label();
    if (index === ORDER.length - 1 && !await go(0)) return;
    while (run === mine && index < ORDER.length - 1) {
      // The next map is ready before the wait ends; a slow one holds the film.
      await Promise.all([pause(STEP), best(ORDER[index + 1]).catch(() => {})]);
      if (run !== mine || !await go(index + 1)) return;
    }
    if (run === mine) stop();
  }
  const hidden = () => { if (document.hidden) stop(); }, watch = new ResizeObserver(fit);
  document.addEventListener('visibilitychange', hidden);
  dialog.addEventListener('close', () => { stop(); wanted++; watch.disconnect(); cancelAnimationFrame(frame); globe?.close(); document.removeEventListener('visibilitychange', hidden); dialog.remove(); });
  document.body.append(dialog); dialog.showModal(); flatGrid(); setGrid(!!kept().grid); fit(); const ball_ = !!kept().globe; stage.classList.toggle('waiting', ball_); watch.observe(stage); playing.focus({ preventScroll: true });
  go(ORDER.indexOf(time)).then(ok => { if (ball_ && dialog.open) setGlobe(true); stage.classList.remove('waiting'); if (ok && play && dialog.open) start(); });
}

// Following the route on the map while walking or riding: the card under the
// top bar (next turn with its distance, climb and time; what is left), the
// spoken turns, and the warning when you leave the route. The logic is in
// follow.js, the junctions in follow-turns.js (computed in route-worker.js).
// Only while Terra is open: web apps get no positions in the background, so
// the screen is kept on. What lies ahead (sunset, weather), your own pace and
// how often the position is taken: follow-ahead.js.
import { Follower } from './follow.js';
import { routeLine, pointAt, bearing } from './follow-turns.js';
import { paceFactor, lookAhead, isNews, positionEvery, riskAhead } from './follow-ahead.js';
import { routePoints, HAZARD_TEXT } from './route-weather.js';
import { loadPointsForecast } from '../js/weather.js';
import { dangerName } from './avalanche.js';
import { formatDuration, haversine } from './route-profile.js';
import { t, getLocale, getLanguage, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const EMPTY = { type: 'FeatureCollection', features: [] };
const TURN = { left: 'Turn left', right: 'Turn right', 'slight-left': 'Bear left', 'slight-right': 'Bear right', 'sharp-left': 'Sharp left', 'sharp-right': 'Sharp right', 'keep-left': 'Keep left', 'keep-right': 'Keep right', straight: 'Go straight on', back: 'Turn back' };
// A followed route is taken up again when Terra restarts, within this time.
const RESUME = 12 * 3600e3;
const MAX_TILES = 400;
// Another way back is looked for after this long (ms) and this far (m).
const BACK_AGAIN = 30000, BACK_MOVED = 50, BACK_TILES = 150;
// What lies ahead is looked at this often, and its forecast asked for (it is
// kept for an hour: weather.js).
const LOOK_EVERY = 60000, FORECAST_EVERY = 600000;
const clock = ms => new Date(ms).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
const near = m => m < 100 ? Math.max(5, Math.round(m / 5) * 5) : Math.round(m / 10) * 10;
const far = m => near(m) < 1000 ? `${near(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 2 : 1)} km`;
const metres = m => `${Math.round(m).toLocaleString(getLocale())} m`;
const climbs = ({ up, down }) => !Number.isFinite(up) ? '' : [up >= 1 && `↑ ${metres(up)}`, down >= 1 && `↓ ${metres(down)}`].filter(Boolean).join(' ') || t('level');
const duration = seconds => seconds < 60 ? '< 1 min' : formatDuration(seconds);
// An arrow that comes from below and leaves by `angle` (degrees, right positive).
function turnArrow(angle) {
  const a = Math.max(-150, Math.min(150, angle)) * Math.PI / 180, x = 12 + 8 * Math.sin(a), y = 13 - 8 * Math.cos(a);
  const barb = s => `${(x - 5 * Math.sin(a + s)).toFixed(1)} ${(y + 5 * Math.cos(a + s)).toFixed(1)}`;
  return `M12 22V13L${x.toFixed(1)} ${y.toFixed(1)}M${barb(.6)}L${x.toFixed(1)} ${y.toFixed(1)}L${barb(-.6)}`;
}

// route(): what the planner shows, ready to follow, or null; showPosition():
// turns the map's location on and centres it; keepAwake(on); saveMap(): the
// notice's button that saves the route's map, when it can be saved now;
// measure(coords, brunnel): elevations and times along a way; avoided();
// record() starts the track recorder, recording(): whether it runs, showTrack().
export function followRoute({ notice, remember, remembered, route, showPosition, keepAwake, closeSheet, tileTemplate, offlineBounds, started = () => {}, saveMap = () => undefined, record = () => {}, recording = () => false, showTrack = () => {}, measure = null, avoided = () => [], risks = () => null }) {
  let map = null, active = null, follower = null, watchId = null, savedAt = 0, worker = null, run = 0, audio = null;
  // The way back, off the route: { line, rejoin, follower }; the search for it.
  let back = null, backWorker = null, backRun = 0, sought = null;
  // When and where the route was joined; the warnings shown and those told.
  let began = null, ahead = [], told = new Map(), looked = 0, sky = null, before = null;
  // Avalanche terrain on the route, the stretches told, the one near you.
  let terrain = null, warned = [], risk = null;
  let sound = remembered('follow-sound', true) !== false;
  const sameRoute = (a, b) => a && b && a.mode === b.mode && a.parts.length === b.parts.length && a.parts.every((p, i) => p.coords === b.parts[i].coords);

  // Tells the route again after a restart: its mode, ends and length.
  const keyOf = what => [what.mode, ...[what.parts[0].coords[0], what.parts.at(-1).coords.at(-1)].flatMap(c => [c[0].toFixed(4), c[1].toFixed(4)])].join(',') + `,${Math.round(what.samples.at(-1).at / 20)}`;

  // --- Sound -----------------------------------------------------------------------
  // Browsers let a page make sound only once you have tapped it: start() and
  // the sound button prepare both kinds within their tap.
  function unlock() {
    try { audio ||= new (globalThis.AudioContext || globalThis.webkitAudioContext)(); audio.resume?.()?.catch?.(() => {}); } catch { /* no sound here */ }
  }
  function tones(...notes) {
    if (!sound || !audio) return;
    notes.forEach(([hz, start, length]) => {
      const osc = audio.createOscillator(), gain = audio.createGain(), at = audio.currentTime + start;
      osc.frequency.value = hz; osc.connect(gain).connect(audio.destination);
      gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(.35, at + .02); gain.gain.setValueAtTime(.35, at + length - .05); gain.gain.linearRampToValueAtTime(0, at + length);
      osc.start(at); osc.stop(at + length);
    });
  }
  // (`next`: after what is being said, not instead of it.)
  function say(text, { next = false } = {}) {
    const speech = globalThis.speechSynthesis;
    speech?.resume?.();
    if (!sound || !speech || !globalThis.SpeechSynthesisUtterance) return;
    const language = getLanguage(), words = new SpeechSynthesisUtterance(text), voices = speech.getVoices?.() || [];
    // (A voice of another language would read it wrongly: the tones remain.)
    const voice = voices.find(v => v.lang?.toLowerCase().startsWith(language) && v.default) || voices.find(v => v.lang?.toLowerCase().startsWith(language));
    if (voices.length && !voice) return;
    if (voice) words.voice = voice;
    words.lang = voice?.lang || language; if (!next) speech.cancel(); speech.speak(words);
  }
  // (Android only: iPhones do not let web pages vibrate.)
  const buzz = pattern => { try { navigator.vibrate?.(pattern); } catch { /* none */ } };

  // --- Following -------------------------------------------------------------------
  function begin(what, { at = null, place = null, since = null } = {}) {
    dropBack(); began = since; ahead = []; told = new Map(); looked = 0; sky = null; before = null; terrain = null; warned = []; risk = null; active = what; follower = new Follower(what, { at, place });
    findTurns(); draw(); showButton();
  }
  function start() {
    const what = route();
    if (!what) return;
    if (!navigator.geolocation) { notice('Your position is unavailable right now.'); return; }
    unlock(); begin(what); say(t('Following the route'));
    closeSheet(); listen(); showPosition(); save(true);
    if ($('follow-record').checked) record();
    started();
  }
  function listen() {
    keepAwake(true);
    if (watchId === null) watchId = navigator.geolocation.watchPosition(located, error => { if (error.code === 1) { stop(); notice('Following a route needs location access: allow it for Terra in your browser settings.'); } }, { enableHighAccuracy: true, maximumAge: 5000 });
  }
  function stop() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    rhythm(0); ahead = []; began = null;
    dropBack(); watchId = null; active = follower = null; run++; worker?.terminate(); worker = null;
    remember('follow', null); keepAwake(false); globalThis.speechSynthesis?.cancel();
    draw(); showButton();
  }
  // The end, at the end of the route or by hand: a recording is not stopped
  // with it (the walk home may follow), but you are reminded of it.
  function finish(words = '') {
    stop();
    if (recording()) notice([words, t('The track is still being recorded.')].filter(Boolean).join(' '), { label: 'Track', run: showTrack });
    else if (words) notice(words);
  }
  function save(now = false) {
    if (!active || (!now && Date.now() - savedAt < 20000)) return;
    savedAt = Date.now(); remember('follow', { time: savedAt, key: keyOf(active), at: follower.last?.at ?? null, place: follower.last?.place ?? null, began });
  }
  // The junctions come a moment later; until then the card shows what is left.
  function findTurns() {
    const what = active, id = ++run, template = tileTemplate();
    worker?.terminate(); worker = null;
    const unknown = () => notice('The turns of this route are not known.');
    if (!template) { unknown(); return; }
    worker = new Worker(new URL('./route-worker.js', import.meta.url), { type: 'module' });
    const done = () => { worker?.terminate(); worker = null; };
    worker.onerror = event => { event.preventDefault?.(); if (id === run) { done(); unknown(); } };
    worker.onmessage = ({ data }) => {
      if (id !== run) return;
      done();
      if (!data.result) { unknown(); return; }
      follower.setTurns(data.result.turns);
      if (data.result.missing) notice(data.result.missing < data.result.tiles ? 'The turns are not known on part of this route: its map is not on this device.' : 'The turns of this route are not known: its map is not on this device.', saveMap());
      draw();
    };
    worker.postMessage({ id, parts: what.parts, mode: what.mode, template, allowed: navigator.onLine ? null : offlineBounds(), maxTiles: MAX_TILES, tolerance: what.file ? 12 : 4 });
  }
  // --- What lies ahead ------------------------------------------------------------------
  const rhythm = ms => navigator.geolocation?.setPulse?.(ms);
  function forecast(now) {
    if (sky && now - sky.asked < FORECAST_EVERY) return;
    const mine = sky = { asked: now, points: routePoints(active.samples), forecasts: sky?.forecasts ?? null };
    loadPointsForecast(mine.points).then(got => {
      if (sky !== mine || !got.some(Boolean)) return;
      mine.forecasts = got; look(Date.now()); draw();
    }).catch(() => { /* no forecast: the sunset is still known */ });
  }
  function look(now) {
    if (!follower?.started || follower.arrived) return;
    looked = now;
    // (As when you pass there now, at the route's own pace; the last known when the planner shows something else.)
    terrain = risks(active.parts, now - follower.sampleAt(follower.last.at).t * 1000) ?? terrain;
    // (The forecast is for the points of the route, their times for its pace.)
    ahead = lookAhead(follower, { began, now, points: sky?.forecasts ? routePoints(active.samples) : [], forecasts: sky?.forecasts, mode: active.mode });
    const news = ahead.filter(w => isNews(w, told.get(w.key)));
    if (!news.length) return;
    for (const w of news) told.set(w.key, w);
    const words = news.map(w => describe(w, true)).join(' ');
    tones([660, 0, .15], [660, .25, .15]); buzz([200, 100, 200]); notice(words); say(words, { next: true });
  }
  function describe(w, whole = false) {
    if (w.key === 'dark') {
      const late = t(`You arrive about ${formatDuration(Math.round(w.late / 300e3) * 300)} after sunset (${clock(w.sunset)})`);
      if (!w.turnBack) return whole ? `${late}.` : late;
      const by = clock(Math.floor(w.turnBack / 300e3) * 300e3);
      return whole ? `${late}. ${t(`To be back at the start before sunset, turn around by ${by}.`)}` : `${late} · ${t(`turn around by ${by}`)}`;
    }
    const soon = w.time < Date.now() + 15 * 60e3, old = w.fetched ? Math.floor((Date.now() - w.fetched) / 3600e3) : 0;
    const text = `${t(HAZARD_TEXT[w.key])}: ${t(soon ? 'on your way, soon' : `on your way from about ${clock(Math.round(w.time / 900e3) * 900e3)}`)}${old >= 3 ? ` (${t(`forecast from ${old} hours ago`)})` : ''}`;
    return whole ? `${text}.` : text;
  }
  // Avalanche terrain near you: told before you enter it, shown while you are in it.
  function lookOut() {
    risk = follower?.started && !follower.off && !follower.arrived ? riskAhead(terrain, follower.last.at, warned) : null;
    if (!risk?.news) return;
    const { distance, risk: { cls, why } } = risk, danger = `${Math.floor(why.D)}${why.D % 1 ? '+' : ''}, ${dangerName(Math.floor(why.D))}`;
    const where = distance >= 15 ? t(`Avalanche terrain in ${near(distance)} metres`) : t('You are entering avalanche terrain');
    const words = `${where}. ${t(`Danger level ${danger}`)}. ${t(cls === 2 ? 'Better avoid it.' : 'Take care, one at a time.')}`;
    tones([660, 0, .15], [660, .25, .15], [660, .5, .15]); buzz([300, 100, 300, 100, 300]); notice(words); say(words, { next: true });
  }
  // --- The way back --------------------------------------------------------------------
  function dropBack() { back = null; sought = null; backRun++; backWorker?.terminate(); backWorker = null; if (follower) follower.guided = false; }
  // Off the route: looked for at once, then again when you do not follow it.
  function seekBack(place, accuracy) {
    const template = tileTemplate(), what = active, id = ++backRun;
    if (!template || !measure) return;
    // (Both said once each time you leave the route.)
    sought = { time: Date.now(), place, none: sought?.none, said: sought?.said };
    backWorker?.terminate();
    const worker = backWorker = new Worker(new URL('./route-worker.js', import.meta.url), { type: 'module' });
    const done = (found, events = []) => {
      if (id !== backRun) return;
      worker.terminate(); backWorker = null; back = found; follower.guided = !!found;
      if (found && !sought.said) { sought.said = true; say(t(`Path back to the route: ${near(found.follower.length)} metres`), { next: true }); }
      for (const event of events) if (event.type === 'turn') tell(event, { next: true });
      if (found === null && !sought.none) { sought.none = true; notice('No path back is known from here: the arrow points to the route.'); }
      draw();
    };
    worker.onerror = event => { event.preventDefault?.(); done(null); };
    worker.onmessage = async ({ data }) => {
      if (id !== backRun) return;
      const { coords, brunnel, turns, rejoin, direct } = data.result || {};
      // (The route is the nearest way: the arrow to it says all there is.)
      if (direct) { done(undefined); return; }
      if (!coords || coords.length < 2) { done(null); return; }
      const samples = await measure(coords, brunnel).catch(() => null);
      if (id !== backRun) return;
      if (!samples?.length) { done(null); return; }
      const parts = [{ coords }], guide = new Follower({ parts, samples }, { turns });
      const { events } = guide.fix(follower.state?.place || place, accuracy, Date.now());
      done({ line: routeLine(parts), rejoin, follower: guide }, events);
    };
    worker.postMessage({ id, back: { at: follower.last.at, place }, parts: what.parts, mode: what.mode, template, allowed: navigator.onLine ? null : offlineBounds(), maxTiles: BACK_TILES, tolerance: what.file ? 14 : 8, avoid: avoided() });
  }
  function onBack(place, accuracy, speed) {
    const state = follower?.state;
    if (state?.phase !== 'off') { if (back || sought) dropBack(); return; }
    let lost = !back;
    if (back) {
      for (const event of back.follower.fix(place, accuracy, Date.now(), speed).events) if (event.type === 'turn') tell(event);
      // (Left, never joined, or at its end without meeting the route.)
      const { phase, away } = back.follower.state;
      lost = phase === 'off' || phase === 'approach' && away > 150 || phase === 'arrived' && state.away > 80;
    }
    follower.guided = !!back && !lost;
    if (state.weak || backWorker || !lost) return;
    if (!sought || Date.now() - sought.time > BACK_AGAIN && haversine(sought.place, place) > BACK_MOVED) seekBack(place, accuracy);
  }
  function located(position) {
    if (!follower) return;
    const { longitude, latitude, speed } = position.coords;
    // (An old position, the phone having no new one: shown as uncertain.)
    const accuracy = navigator.geolocation.stale ? Math.max(100, position.coords.accuracy) : position.coords.accuracy;
    const now = Date.now(), moved = before && now - before.time > 5000 ? haversine(before.place, [longitude, latitude]) / (now - before.time) * 1000 : 0;
    before = !before || now - before.time > 5000 ? { time: now, place: [longitude, latitude] } : before;
    const result = follower.fix([longitude, latitude], accuracy, now, speed);
    if (follower.started && !began) began = { time: now, at: follower.last.at };
    for (const event of result.events) tell(event);
    onBack([longitude, latitude], accuracy, speed);
    if (follower) {
      forecast(now); if (now - looked >= LOOK_EVERY) look(now); lookOut();
      rhythm(positionEvery(follower, back?.follower, { speed: Math.max(speed || 0, moved), mode: active.mode }));
      save();
    }
    draw();
  }
  function tell({ type, turn, distance, now }, options) {
    if (type === 'turn') {
      const then = turn.then ? `, ${t('then:')} ${t(TURN[turn.then.kind])}` : '';
      tones([880, 0, .15]); buzz(200);
      say(`${now || turn.distance < 15 ? '' : `${t(`In ${near(turn.distance)} metres`)}: `}${t(TURN[turn.kind])}${then}`, options);
    } else if (type === 'off' || type === 'further') {
      tones([660, 0, .2], [440, .25, .35]); buzz([300, 150, 300]); say(t(`You are off the route, ${near(distance)} metres away`));
    } else if (type === 'on' || type === 'joined') { tones([440, 0, .15], [660, .18, .2]); say(t(type === 'on' ? 'Back on the route' : 'You are on the route')); }
    else if (type === 'back') { tones([660, 0, .2], [440, .25, .35]); buzz([300, 150, 300]); notice('You are going back along the route.'); say(t('You are going back along the route.')); }
    else if (type === 'arrived') {
      tones([523, 0, .15], [659, .18, .15], [784, .36, .3]); buzz(400);
      const words = t('You have reached the end of the route.'); finish(words); say(words);
    }
  }

  // --- The card and the map ----------------------------------------------------------
  function draw() {
    const card = $('follow-card'); card.hidden = !active;
    map?.getSource('follow')?.setData(EMPTY);
    if (!active) return;
    let left = follower.state?.left ?? follower.between(follower.last?.at ?? 0, follower.length);
    const { phase = 'waiting', next = null, away, point, place, direction, weak } = follower.state || {};
    card.dataset.phase = phase;
    const factor = paceFactor(follower, began, Date.now()); left = { ...left, seconds: left.seconds * factor };
    const away2 = phase === 'off' || phase === 'approach', guide = phase === 'off' && back && back.follower.state?.phase !== 'off' ? back : null;
    // (Off the route the arrow points at it, on the map as it is turned.)
    $('follow-arrow').setAttribute('d', turnArrow(away2 ? 0 : next ? next.angle : 0));
    $('follow-arrow').ownerSVGElement.style.transform = away2 ? `rotate(${Math.round(direction - (map?.getBearing() ?? 0))}deg)` : '';
    const shown = away2 ? away : next ? next.distance : left.distance;
    $('follow-distance').textContent = phase === 'waiting' ? '–' : far(shown);
    $('follow-what').textContent = phase === 'waiting' ? 'Waiting for your position…' : phase === 'off' ? 'Off the route' : phase === 'approach' ? 'To the route' : next ? TURN[next.kind] : 'To the end of the route';
    $('follow-next').textContent = away2 || !next ? '' : [climbs(next), duration(next.seconds)].filter(Boolean).join(' · ');
    $('follow-then').textContent = !away2 && next?.then ? TURN[next.then.kind] : '';
    $('follow-then-label').textContent = 'then:'; $('follow-then').parentElement.parentElement.hidden = away2 || !next?.then;
    $('follow-left').textContent = [far(left.distance), climbs(left), duration(left.seconds)].filter(Boolean).join(' · ');
    $('follow-arrival').textContent = clock(Date.now() + left.seconds * 1000);
    $('follow-weak').hidden = !weak;
    const warnings = [...(risk ? [`${t(risk.risk.cls === 2 ? 'avalanche terrain: avoid' : 'avalanche terrain: care')}${risk.distance >= 15 ? ` · ${near(risk.distance)} m` : ''}`] : []), ...ahead.map(w => describe(w))];
    $('follow-ahead').hidden = !warnings.length; $('follow-ahead').textContent = warnings.map(w => `⚠ ${w}`).join('\n');
    const button = $('follow-sound'); button.setAttribute('aria-pressed', String(sound)); button.querySelector('use').setAttribute('href', sound ? '#i-sound' : '#i-sound-off');
    const features = [];
    if (guide) drawBack(guide, place, features, factor);
    else if (away2 && place) features.push({ type: 'Feature', properties: { kind: 'way' }, geometry: { type: 'LineString', coordinates: [place, point] } });
    if (!away2 && next) features.push({ type: 'Feature', properties: { kind: 'turn' }, geometry: { type: 'Point', coordinates: [next.lon, next.lat] } });
    map?.getSource('follow')?.setData({ type: 'FeatureCollection', features });
  }
  // Off the route with a way back: its distance, climb and time, its next turn,
  // and what is left with it.
  function drawBack({ line, rejoin, follower: guide }, place, features, factor) {
    const s = guide.state, reached = s?.phase === 'on' || s?.phase === 'arrived', at = reached ? s.at : 0, gap = reached ? 0 : s?.away ?? 0, way = guide.between(at, guide.length);
    way.distance += gap; way.seconds += gap;
    // (The arrow shows which way to go: along it, or to where it starts.)
    const direction = reached ? bearing(pointAt(line, at), pointAt(line, Math.min(line.length, at + 30))) : s?.direction ?? 0;
    $('follow-arrow').ownerSVGElement.style.transform = `rotate(${Math.round(direction - (map?.getBearing() ?? 0))}deg)`;
    $('follow-distance').textContent = far(way.distance);
    $('follow-what').textContent = rejoin - (follower.last?.at ?? 0) > 100 ? 'Back to the route, further on' : 'Back to the route';
    $('follow-next').textContent = [climbs(way), duration(way.seconds)].filter(Boolean).join(' · ');
    const next = reached ? s.next : null;
    $('follow-then-label').textContent = ''; $('follow-then').textContent = next ? `${far(next.distance)}: ${t(TURN[next.kind])}` : '';
    $('follow-then').parentElement.parentElement.hidden = !next;
    const rest = follower.between(rejoin, follower.length), sum = (a, b) => Number.isFinite(a) && Number.isFinite(b) ? a + b : null;
    const left = { distance: rest.distance + way.distance, up: sum(rest.up, way.up), down: sum(rest.down, way.down), seconds: (rest.seconds + way.seconds) * factor };
    $('follow-left').textContent = [far(left.distance), climbs(left), duration(left.seconds)].filter(Boolean).join(' · ');
    $('follow-arrival').textContent = clock(Date.now() + left.seconds * 1000);
    features.push({ type: 'Feature', properties: { kind: 'back' }, geometry: { type: 'LineString', coordinates: line.points } });
    if (place && gap > 15) features.push({ type: 'Feature', properties: { kind: 'way' }, geometry: { type: 'LineString', coordinates: [place, s.point] } });
    if (next) features.push({ type: 'Feature', properties: { kind: 'turn' }, geometry: { type: 'Point', coordinates: [next.lon, next.lat] } });
  }
  function showButton() {
    const button = $('route-follow');
    button.hidden = !active && !route();
    $('follow-record-row').hidden = button.hidden || !!active;
    button.classList.toggle('on', !!active);
    button.querySelector('span').textContent = active ? 'Stop following' : 'Follow this route';
  }
  // A locked phone, or a call, silences the page: sound is taken up again when
  // you come back, or at the latest with your next tap.
  addEventListener('pointerdown', () => { if (active && audio?.state !== 'running') unlock(); });
  document.addEventListener('visibilitychange', () => { if (active && !document.hidden && audio) unlock(); });
  $('route-follow').onclick = () => active ? finish() : start();
  $('follow-stop').onclick = () => finish();
  $('follow-record').checked = remembered('follow-record', false) === true;
  $('follow-record').onchange = event => remember('follow-record', event.target.checked);
  $('follow-sound').onclick = () => { sound = !sound; remember('follow-sound', sound); if (sound) { unlock(); tones([880, 0, .15]); } else globalThis.speechSynthesis?.cancel(); draw(); };
  onLanguageChange(() => draw());

  return {
    attach(m) {
      map = m;
      map.addSource('follow', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'follow-back-casing', type: 'line', source: 'follow', filter: ['==', ['get', 'kind'], 'back'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#fff', 'line-width': 8, 'line-opacity': .9 } });
      map.addLayer({ id: 'follow-back', type: 'line', source: 'follow', filter: ['==', ['get', 'kind'], 'back'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0b7285', 'line-width': 4.5 } });
      map.addLayer({ id: 'follow-way', type: 'line', source: 'follow', filter: ['==', ['get', 'kind'], 'way'], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#c3362d', 'line-width': 3, 'line-dasharray': [.2, 2] } });
      map.addLayer({ id: 'follow-turn', type: 'circle', source: 'follow', filter: ['==', ['get', 'kind'], 'turn'], paint: { 'circle-radius': 7, 'circle-color': '#fff', 'circle-stroke-color': '#1f4a3f', 'circle-stroke-width': 3.5 } });
      map.on('rotate', () => { if (['off', 'approach'].includes(follower?.state?.phase)) draw(); });
      draw();
    },
    // The planner drew its route again: gone, changed, or the same.
    routeChanged(exists) {
      if (active) {
        const what = route();
        if (!exists) stop();
        else if (what && !sameRoute(what, active)) { begin(what); save(true); notice('Now following the changed route.'); }
        // (The same line, with times for another pace.)
        else if (what) { active = what; follower.samples = what.samples; follower.refresh(); draw(); }
      } else resume();
      showButton();
    },
    get active() { return !!active; },
    stop() { if (active) stop(); },
    // The route's map was saved: turns not known before may be now.
    mapSaved() { if (active) { findTurns(); if (!back) dropBack(); } },
  };
  // Terra was closed or reloaded on the way: go on from where you were, once
  // the route is there again. (Sound needs a tap first.)
  function resume() {
    const saved = remembered('follow', null);
    if (!saved) return;
    if (!(Date.now() - saved.time < RESUME)) { remember('follow', null); return; }
    const what = route();
    if (!what || !navigator.geolocation) return;
    // (Another route in its place is not followed unasked.)
    if (saved.key !== keyOf(what)) { remember('follow', null); return; }
    begin(what, { at: saved.at, place: saved.place, since: saved.began ?? null }); listen(); showPosition(); save(true);
  }
}

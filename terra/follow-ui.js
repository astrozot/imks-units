// Following the route on the map while walking or riding: the card under the
// top bar (next turn with its distance, climb and time; what is left), the
// spoken turns, and the warning when you leave the route. The logic is in
// follow.js, the junctions in follow-turns.js (computed in route-worker.js).
// Only while Terra is open: web apps get no positions in the background, so
// the screen is kept on.
import { Follower } from './follow.js';
import { formatDuration } from './route-profile.js';
import { t, getLocale, getLanguage, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const EMPTY = { type: 'FeatureCollection', features: [] };
const TURN = { left: 'Turn left', right: 'Turn right', 'slight-left': 'Bear left', 'slight-right': 'Bear right', 'sharp-left': 'Sharp left', 'sharp-right': 'Sharp right', 'keep-left': 'Keep left', 'keep-right': 'Keep right', straight: 'Go straight on', back: 'Turn back' };
// A followed route is taken up again when Terra restarts, within this time.
const RESUME = 12 * 3600e3;
const MAX_TILES = 400;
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
// notice's button that saves the route's map, when it can be saved now.
export function followRoute({ notice, remember, remembered, route, showPosition, keepAwake, closeSheet, tileTemplate, offlineBounds, started = () => {}, saveMap = () => undefined }) {
  let map = null, active = null, follower = null, watchId = null, savedAt = 0, worker = null, run = 0, audio = null;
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
  function say(text) {
    const speech = globalThis.speechSynthesis;
    if (!sound || !speech || !globalThis.SpeechSynthesisUtterance) return;
    const language = getLanguage(), words = new SpeechSynthesisUtterance(text), voices = speech.getVoices?.() || [];
    // (A voice of another language would read it wrongly: the tones remain.)
    const voice = voices.find(v => v.lang?.toLowerCase().startsWith(language) && v.default) || voices.find(v => v.lang?.toLowerCase().startsWith(language));
    if (voices.length && !voice) return;
    if (voice) words.voice = voice;
    words.lang = voice?.lang || language; speech.cancel(); speech.speak(words);
  }
  // (Android only: iPhones do not let web pages vibrate.)
  const buzz = pattern => { try { navigator.vibrate?.(pattern); } catch { /* none */ } };

  // --- Following -------------------------------------------------------------------
  function begin(what, { at = null, place = null } = {}) {
    active = what; follower = new Follower(what, { at, place });
    findTurns(); draw(); showButton();
  }
  function start() {
    const what = route();
    if (!what) return;
    if (!navigator.geolocation) { notice('Your position is unavailable right now.'); return; }
    unlock(); begin(what); say(t('Following the route'));
    closeSheet(); listen(); showPosition(); save(true); started();
  }
  function listen() {
    keepAwake(true);
    if (watchId === null) watchId = navigator.geolocation.watchPosition(located, error => { if (error.code === 1) { stop(); notice('Following a route needs location access: allow it for Terra in your browser settings.'); } }, { enableHighAccuracy: true, maximumAge: 5000 });
  }
  function stop() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null; active = follower = null; run++; worker?.terminate(); worker = null;
    remember('follow', null); keepAwake(false); globalThis.speechSynthesis?.cancel();
    draw(); showButton();
  }
  function save(now = false) {
    if (!active || (!now && Date.now() - savedAt < 20000)) return;
    savedAt = Date.now(); remember('follow', { time: savedAt, key: keyOf(active), at: follower.last?.at ?? null, place: follower.last?.place ?? null });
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
  function located(position) {
    if (!follower) return;
    const { longitude, latitude, accuracy, speed } = position.coords;
    const result = follower.fix([longitude, latitude], accuracy, Date.now(), speed);
    for (const event of result.events) tell(event);
    if (follower) save();
    draw();
  }
  function tell({ type, turn, distance }) {
    if (type === 'turn') {
      const then = turn.then ? `, ${t('then:')} ${t(TURN[turn.then.kind])}` : '';
      tones([880, 0, .15]); buzz(200);
      say(`${turn.distance < 15 ? '' : `${t(`In ${near(turn.distance)} metres`)}: `}${t(TURN[turn.kind])}${then}`);
    } else if (type === 'off' || type === 'further') {
      tones([660, 0, .2], [440, .25, .35]); buzz([300, 150, 300]); say(t(`You are off the route, ${near(distance)} metres away`));
    } else if (type === 'on' || type === 'joined') { tones([440, 0, .15], [660, .18, .2]); say(t(type === 'on' ? 'Back on the route' : 'You are on the route')); }
    else if (type === 'back') { tones([660, 0, .2], [440, .25, .35]); buzz([300, 150, 300]); notice('You are going back along the route.'); say(t('You are going back along the route.')); }
    else if (type === 'arrived') {
      tones([523, 0, .15], [659, .18, .15], [784, .36, .3]); buzz(400);
      const words = t('You have reached the end of the route.'); stop(); say(words); notice('You have reached the end of the route.');
    }
  }

  // --- The card and the map ----------------------------------------------------------
  function draw() {
    const card = $('follow-card'); card.hidden = !active;
    map?.getSource('follow')?.setData(EMPTY);
    if (!active) return;
    const { phase = 'waiting', next = null, left = follower.between(follower.last?.at ?? 0, follower.length), away, point, place, direction, weak } = follower.state || {};
    card.dataset.phase = phase;
    const away2 = phase === 'off' || phase === 'approach';
    // (Off the route the arrow points at it, on the map as it is turned.)
    $('follow-arrow').setAttribute('d', turnArrow(away2 ? 0 : next ? next.angle : 0));
    $('follow-arrow').ownerSVGElement.style.transform = away2 ? `rotate(${Math.round(direction - (map?.getBearing() ?? 0))}deg)` : '';
    const shown = away2 ? away : next ? next.distance : left.distance;
    $('follow-distance').textContent = phase === 'waiting' ? '–' : far(shown);
    $('follow-what').textContent = phase === 'waiting' ? 'Waiting for your position…' : phase === 'off' ? 'Off the route' : phase === 'approach' ? 'To the route' : next ? TURN[next.kind] : 'To the end of the route';
    $('follow-next').textContent = away2 || !next ? '' : [climbs(next), duration(next.seconds)].filter(Boolean).join(' · ');
    $('follow-then').textContent = !away2 && next?.then ? TURN[next.then.kind] : '';
    $('follow-then').parentElement.hidden = away2 || !next?.then;
    $('follow-left').textContent = [far(left.distance), climbs(left), duration(left.seconds)].filter(Boolean).join(' · ');
    $('follow-arrival').textContent = new Date(Date.now() + left.seconds * 1000).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
    $('follow-weak').hidden = !weak;
    const button = $('follow-sound'); button.setAttribute('aria-pressed', String(sound)); button.querySelector('use').setAttribute('href', sound ? '#i-sound' : '#i-sound-off');
    const features = [];
    if (away2 && place) features.push({ type: 'Feature', properties: { kind: 'way' }, geometry: { type: 'LineString', coordinates: [place, point] } });
    if (!away2 && next) features.push({ type: 'Feature', properties: { kind: 'turn' }, geometry: { type: 'Point', coordinates: [next.lon, next.lat] } });
    map?.getSource('follow')?.setData({ type: 'FeatureCollection', features });
  }
  function showButton() {
    const button = $('route-follow');
    button.hidden = !active && !route();
    button.classList.toggle('on', !!active);
    button.querySelector('span').textContent = active ? 'Stop following' : 'Follow this route';
  }
  $('route-follow').onclick = () => active ? stop() : start();
  $('follow-stop').onclick = stop;
  $('follow-sound').onclick = () => { sound = !sound; remember('follow-sound', sound); if (sound) { unlock(); tones([880, 0, .15]); } else globalThis.speechSynthesis?.cancel(); draw(); };
  onLanguageChange(() => draw());

  return {
    attach(m) {
      map = m;
      map.addSource('follow', { type: 'geojson', data: EMPTY });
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
    mapSaved() { if (active) findTurns(); },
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
    begin(what, { at: saved.at, place: saved.place }); listen(); showPosition(); save(true);
    addEventListener('pointerdown', unlock, { once: true });
  }
}

// One device location watch for all of Terra. The map's location button
// (MapLibre's GeolocateControl), track recording (log-ui.js) and walking
// panoramas (walking.js) each asked the browser for their own watch; now they
// share a single one, so the GPS runs once and the browser has only one
// request to grant. The native watch outlives its last user by LINGER, so
// turning the location off and on again does not restart it.
//
// shareGeolocation() puts the shared object in navigator.geolocation (where
// MapLibre looks for it), with the same API: watchPosition, clearWatch,
// getCurrentPosition. Each user keeps its own timeout (a TIMEOUT error when
// no fix comes within it; the watch goes on, as the browser's own does). The
// native watch always asks for high accuracy: every user of Terra does.
//
// A user joining a running watch gets its last fix at once: a watch reports
// when the position changes, so its last fix is the current position (a
// phone standing still may report nothing new for a long time, and a fresh
// request then may not be answered). That fix is forgotten when the native
// watch stops, and when the page is hidden (the browser pauses the watch).
//
// setPulse(ms): between positions the GPS may rest that long (0: never).
// While every user can wait (a watch without a timeout), the native watch
// runs only until a precise fix comes (not in its first WARM ms, while the GPS
// is still finding itself), or the best within SETTLE of the first, and starts
// again after the pause. With nothing better than ROUGH it goes on, up to
// PATIENCE. wake() (back to the page) ends the pause and starts a new watch.
//
// A watch just started may first answer with the position the phone remembers
// (iPhones do), precise but from before: taken for the current one, the GPS
// would rest again before it had found where you are, and the position would
// stay stuck. So a fix older than its watch is held back, and given only if
// nothing newer comes within HOLD; `stale` is then true, until a new one comes.
// Once positions have come, a watch silent for `silence` ms is started again
// (0: never).
const SETTLE = 12000, WARM = 4000, HOLD = 5000, PATIENCE = 40000, SILENCE = 60000;
const PRECISE = 20, ROUGH = 50, OLDER = 3000;
const LINGER = 60000;
const ERROR_CODES = { PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 };

export function sharedGeolocation(native, { linger = LINGER, settle = SETTLE, warm = WARM, hold = HOLD, patience = PATIENCE, silence = 0 } = {}) {
  const users = new Map();
  let watchId = null, last = null, lingering = null, nextId = 1;
  let pulse = 0, resting = null, settling = null, best = null;
  // This native watch: when it started, its newest fix's time, an old fix held back.
  let since = 0, newest = null, held = null, holding = null, watchdog = null, stale = false, granted = false, sent = null;

  const error = (code, message) => ({ code, message, ...ERROR_CODES });
  const arm = user => {
    clearTimeout(user.timer);
    const timeout = user.options.timeout;
    if (!(timeout >= 0 && timeout < Infinity)) return;
    user.timer = setTimeout(() => {
      if (!users.has(user.id)) return;
      user.onError?.(error(3, 'Timeout expired'));
      if (users.has(user.id) && !user.once) arm(user);
    }, timeout);
  };
  const remove = id => {
    const user = users.get(id);
    if (!user) return;
    clearTimeout(user.timer); users.delete(id);
    // (Whoever could not wait is gone: the GPS may rest again.)
    if (pulsed() && watchId !== null && last) relax();
    if (!users.size && (watchId !== null || resting !== null)) {
      clearTimeout(lingering);
      lingering = setTimeout(() => { lingering = null; if (!users.size) stop(); }, linger);
    }
  };
  const deliver = (user, position) => {
    if (user.once) remove(user.id); else arm(user);
    user.onSuccess(position);
  };
  const awake = () => { clearTimeout(resting); clearTimeout(settling); resting = settling = best = null; };
  const letGo = () => { clearTimeout(holding); holding = held = null; };
  const halt = () => { letGo(); clearTimeout(watchdog); if (watchId !== null) native.clearWatch(watchId); watchId = null; };
  const stop = () => { awake(); halt(); last = null; };
  const pulsed = () => pulse > 0 && users.size > 0 && [...users.values()].every(u => !u.once && !(u.options.timeout >= 0 && u.options.timeout < Infinity));
  const rest = () => { stop(); resting = setTimeout(() => { resting = null; if (users.size) start(); }, pulse); };
  const settled = () => {
    const position = best;
    if (position?.coords.accuracy > ROUGH && Date.now() - since < patience) { clearTimeout(settling); settling = best = null; send(position); return; }
    rest(); if (position && position !== sent) send(position);
  };
  // Settles on `best`: now if it is precise and the GPS has had its time, else in a while.
  const consider = () => {
    const left = best.coords.accuracy <= PRECISE ? since + warm - Date.now() : null;
    if (left !== null && left <= 0) { settled(); return; }
    if (left !== null) { clearTimeout(settling); settling = setTimeout(settled, left); } else settling ??= setTimeout(settled, settle);
  };
  // The GPS may rest from now on: at once if where you are is known well.
  const relax = () => {
    const position = stale ? null : last;
    if (position?.coords.accuracy <= PRECISE && Date.now() - since >= warm) { rest(); return; }
    last = null;
    if (position) { best = position; consider(); }
  };
  const watchSilence = () => {
    clearTimeout(watchdog);
    if (silence > 0 && granted) watchdog = setTimeout(() => { if (watchId !== null && users.size) { halt(); start(); } }, silence);
  };
  const onFix = position => {
    granted = true;
    const time = position.timestamp, timed = Number.isFinite(time);
    // (Newer than another of the same watch: new, whatever the phone's clock says.)
    const old = timed && time < since - OLDER && !(newest !== null && time > newest);
    if (!timed || newest === null || time > newest) { if (timed) newest = time; if (!old) watchSilence(); }
    if (old) {
      held = position;
      holding ??= setTimeout(() => { const kept = held; letGo(); stale = true; if (!pulsed()) last = kept; send(kept); }, hold);
      return;
    }
    letGo(); stale = false;
    if (!pulsed()) { awake(); last = position; send(position); return; }
    if (!best || position.coords.accuracy <= best.coords.accuracy) best = position;
    // (A precise one is told at once, even if the GPS may not rest yet.)
    if (position.coords.accuracy <= PRECISE && Date.now() - since < warm) { send(position); if (!pulsed() || !best) return; }
    consider();
  };
  const send = position => {
    sent = position;
    for (const user of [...users.values()]) if (users.has(user.id)) deliver(user, position);
  };
  const onError = failure => {
    const shared = error(failure.code, failure.message);
    // Denied: the browser's watch has ended. Its users are told and dropped;
    // the next request asks the browser again.
    if (failure.code === 1) stop();
    for (const user of [...users.values()]) {
      if (failure.code === 1 || user.once) remove(user.id);
      user.onError?.(shared);
    }
  };
  const start = () => {
    clearTimeout(lingering); lingering = null; clearTimeout(resting); resting = null;
    if (watchId !== null) return;
    since = Date.now(); newest = null; watchSilence();
    watchId = native.watchPosition(onFix, onError, { enableHighAccuracy: true, maximumAge: 0 });
  };
  const add = (onSuccess, onError, options = {}, once = false) => {
    const user = { id: nextId++, onSuccess, onError, options: options || {}, once, timer: 0 };
    users.set(user.id, user);
    start();
    // The running watch's last fix answers at once (later, as the browser does).
    if (last) { const fix = last; setTimeout(() => { if (users.has(user.id)) deliver(user, fix); }, 0); }
    else arm(user);
    return user.id;
  };

  return {
    watchPosition: (onSuccess, onError, options) => add(onSuccess, onError, options),
    getCurrentPosition: (onSuccess, onError, options) => { add(onSuccess, onError, options, true); },
    clearWatch: id => remove(id),
    // The page is hidden: the browser pauses the watch, so its last fix may go stale.
    forget: () => { last = null; },
    setPulse(ms) {
      pulse = ms || 0;
      if (!pulsed()) { if (resting !== null) start(); else if (best) { const position = best; awake(); last = position; if (position !== sent) send(position); } }
      else if (watchId !== null && last) relax();
    },
    // (A watch may not survive the page being hidden: always a new one, except
    // while the browser may still be asking for permission.)
    wake() { if (!granted || !users.size || (watchId === null && resting === null)) return; awake(); halt(); start(); },
    // The last position given is an old one: the phone has found no new one yet.
    get stale() { return stale; },
    // For tests and diagnostics.
    get resting() { return resting !== null; },
    get active() { return watchId !== null; },
    get users() { return users.size; },
  };
}

// Terra's pages: navigator.geolocation becomes the shared watch. Returns it,
// or null when this browser has no location or will not take the override.
export function shareGeolocation() {
  const native = globalThis.navigator?.geolocation;
  if (!native || native.shared) return native || null;
  const shared = Object.assign(sharedGeolocation(native, { silence: SILENCE }), { shared: true });
  try {
    Object.defineProperty(navigator, 'geolocation', { value: shared, configurable: true });
    if (navigator.geolocation !== shared) return null;
    document.addEventListener('visibilitychange', () => { if (document.hidden) shared.forget(); else shared.wake(); });
    return shared;
  } catch { return null; }
}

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
const LINGER = 60000;
const ERROR_CODES = { PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 };

export function sharedGeolocation(native, { linger = LINGER } = {}) {
  const users = new Map();
  let watchId = null, last = null, lingering = null, nextId = 1;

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
    if (!users.size && watchId !== null) {
      clearTimeout(lingering);
      lingering = setTimeout(() => { lingering = null; if (!users.size) stop(); }, linger);
    }
  };
  const deliver = (user, position) => {
    if (user.once) remove(user.id); else arm(user);
    user.onSuccess(position);
  };
  const stop = () => { if (watchId !== null) native.clearWatch(watchId); watchId = null; last = null; };
  const onFix = position => {
    last = position;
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
    clearTimeout(lingering); lingering = null;
    if (watchId === null) watchId = native.watchPosition(onFix, onError, { enableHighAccuracy: true, maximumAge: 0 });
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
    // For tests and diagnostics.
    get active() { return watchId !== null; },
    get users() { return users.size; },
  };
}

// Terra's pages: navigator.geolocation becomes the shared watch. Returns it,
// or null when this browser has no location or will not take the override.
export function shareGeolocation() {
  const native = globalThis.navigator?.geolocation;
  if (!native || native.shared) return native || null;
  const shared = Object.assign(sharedGeolocation(native), { shared: true });
  try {
    Object.defineProperty(navigator, 'geolocation', { value: shared, configurable: true });
    if (navigator.geolocation !== shared) return null;
    document.addEventListener('visibilitychange', () => { if (document.hidden) shared.forget(); });
    return shared;
  } catch { return null; }
}

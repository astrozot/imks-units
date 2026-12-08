// The position log's sheet and when fixes are taken: when you show your
// location (and every few minutes while Terra shows it), when you tap
// "Log here now", and, if you choose, whenever Terra comes to the front with
// location access already allowed. Never in the background.
import { addFix, validLog, trips, removeTrip, logGpx, LOG_MODES } from './position-log.js';

const $ = id => document.getElementById(id);
const km = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km`;
const clock = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dayName = t => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
// After you ask for your position, the first good fix in this time is logged even if you have not moved.
const ASKED_FOR = 90000;
// "Also when Terra opens": at most one fix in this time.
const OPEN_EVERY = 180000;

export function positionLog({ notice, remember, remembered, openSheet, showTrip, locationShown }) {
  let mode = LOG_MODES.includes(remembered('log-mode', 'off')) ? remembered('log-mode', 'off') : 'off';
  let log = validLog(remembered('log', []));
  let askedAt = 0, lastOpenFix = 0, fixing = false;

  function save() { remember('log', log); }
  function record(position, { explicit = false, quiet = false } = {}) {
    const { log: next, result } = addFix(log, { time: position.timestamp || Date.now(), lon: position.coords.longitude, lat: position.coords.latitude, accuracy: position.coords.accuracy }, { explicit });
    if (next === log) return result;
    log = next; save();
    if (result === 'added' && explicit && !quiet) {
      const today = trips(log).at(-1);
      notice(`Position logged at ${clock(log.at(-1)[0])} (${today.fixes.length} today).`, { label: 'Log', run: () => openSheet('log-sheet') });
    }
    if (!$('log-sheet').hidden) draw();
    return result;
  }
  // The best fix within `seconds` (stops early once it is good enough).
  function bestFix(seconds = 25, good = 20) {
    return new Promise(resolve => {
      if (!navigator.geolocation) { resolve(null); return; }
      let best = null, over = false, id = null;
      const done = () => { if (over) return; over = true; clearTimeout(timer); if (id !== null) navigator.geolocation.clearWatch(id); resolve(best); };
      const timer = setTimeout(done, seconds * 1000);
      id = navigator.geolocation.watchPosition(p => { if (!best || p.coords.accuracy < best.coords.accuracy) best = p; if (p.coords.accuracy <= good) done(); }, done, { enableHighAccuracy: true, maximumAge: 0, timeout: seconds * 1000 });
    });
  }
  async function allowed() {
    try { return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted'; } catch { return false; }
  }
  // Terra came to the front: one fix, without asking for permission.
  async function openedFix() {
    if (mode !== 'open' || document.hidden || fixing || locationShown() || Date.now() - lastOpenFix < OPEN_EVERY) return;
    if (!await allowed()) return;
    fixing = true; lastOpenFix = Date.now();
    try { const p = await bestFix(); if (p) record(p, { explicit: true, quiet: true }); } finally { fixing = false; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) openedFix(); });
  addEventListener('pageshow', () => openedFix());

  function setMode(next) {
    mode = next; remember('log-mode', mode); $('log-mode').value = mode;
    $('locate').classList.toggle('logging', mode !== 'off');
    $('log-hint').textContent = {
      off: 'The log is off. Turn it on to keep a position, with its time, each time you show your location.',
      locate: 'Terra logs a position each time you tap the location button, and every few minutes while it shows your location.',
      open: 'Terra logs a position each time you tap the location button, every few minutes while it shows your location, and each time you open Terra (only once location access is allowed for good: if your phone asks every time, use the location button).',
    }[mode];
    if (mode === 'open') openedFix();
  }
  $('log-mode').onchange = event => setMode(event.target.value);

  function draw() {
    const list = trips(log).reverse();
    $('log-empty').textContent = list.length ? '' : 'No positions logged yet.';
    $('log-export').disabled = !list.length;
    $('log-list').replaceChildren(...list.map(trip => {
      const li = document.createElement('li'), row = document.createElement('button'), remove = document.createElement('button');
      row.type = 'button'; row.className = 'log-trip'; row.disabled = trip.fixes.length < 2;
      row.innerHTML = '<b></b><small></small>';
      row.firstChild.textContent = `${dayName(trip.start)}, ${clock(trip.start)}${trip.end > trip.start ? `–${clock(trip.end)}` : ''}`;
      row.lastChild.textContent = `${trip.fixes.length} position${trip.fixes.length === 1 ? '' : 's'}${trip.fixes.length > 1 ? ` · ${km(trip.straight)} in straight lines` : ''}`;
      row.title = 'Rebuild the track of this trip';
      row.onclick = () => showTrip({ name: `${dayName(trip.start)}, ${clock(trip.start)}–${clock(trip.end)}`, fixes: trip.fixes });
      remove.type = 'button'; remove.className = 'log-remove'; remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove the positions of ${row.firstChild.textContent}`);
      remove.onclick = () => {
        if (!remove.dataset.armed) { remove.dataset.armed = '1'; remove.textContent = 'Again'; setTimeout(() => { if (remove.isConnected) { delete remove.dataset.armed; remove.textContent = 'Remove'; } }, 3000); return; }
        const before = log; log = removeTrip(log, trip); save(); draw();
        notice('Positions removed.', { label: 'Undo', run: () => { log = before; save(); draw(); } });
      };
      li.append(row, remove);
      return li;
    }));
  }
  $('log-now').onclick = async () => {
    const button = $('log-now'); button.disabled = true;
    notice('Finding your position…');
    try {
      const p = await bestFix();
      if (!p) { notice('Your position is unavailable right now.'); return; }
      const result = record(p, { explicit: true });
      if (result === 'inaccurate') notice(`Your position is too uncertain to log (± ${Math.round(p.coords.accuracy)} m). Try again in the open.`);
      else if (result === 'same' || result === 'improved') notice('Position already logged a moment ago.');
    } finally { button.disabled = false; }
  };
  $('log-export').onclick = async () => {
    const file = new File([logGpx(trips(log))], `terra-log-${new Date().toISOString().slice(0, 10)}.gpx`, { type: 'application/gpx+xml' });
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ files: [file], title: 'Terra position log' }); return; } catch (error) { if (error.name === 'AbortError') return; } }
    const url = URL.createObjectURL(file), a = document.createElement('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  setMode(mode);
  return {
    // Re-read: another tab may have logged positions meanwhile.
    opened() { log = validLog(remembered('log', log)); draw(); },
    // The location button was tapped to show your position.
    asked() { askedAt = Date.now(); },
    // A fix from the map's location control (while Terra shows your position).
    located(position) {
      if (mode === 'off') return;
      const explicit = Date.now() - askedAt < ASKED_FOR;
      const result = record(position, { explicit });
      if (result === 'added' && explicit) askedAt = 0;
    },
    start() { setTimeout(openedFix, 1500); },
  };
}

// The track recorder: Start, Pause, Resume and Stop a trip from the Track
// sheet (dock). While a trip is recorded and Terra is open, it follows your
// position and keeps a fix every couple of minutes when you move (every
// quarter of an hour when you do not), plus one when you come back to Terra or
// ask for it ("Add a point", beside the chip and in the sheet). The location
// button only shows where you are. Never in the background: web apps cannot. A
// chip under the top bar shows that a trip is being recorded; the trip can be
// drawn live on the map. Pause and Stop end the track where you are: when the
// position is not known yet, Terra waits for it (`closing`). Their times, and
// Resume's, can be corrected afterwards (Times, in the trip list).
import { addFix, settle, trips, removeTrip, joinTrips, logGpx, fixesKey, closeTrip, tripEvents, eventRange, moveEvent, replaceTrip, stillSince, MOVING_EVERY, STILL_EVERY, GOOD_ACCURACY, WORST_ACCURACY, SETTLE_SECONDS } from './position-log.js';
import { tripLog, smallStorage, largeStorage } from './trip-log.js';
import { pruneTripTracks, loadTripTracks, loadTripTrack, saveTripTrack, retimeTripTrack } from './trip-tracks.js';
import { placeOnTrack } from './log-trace.js';
import { tripLines } from './route-store.js';
import { t, getLocale, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const km = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km`;
const clock = t => new Date(t).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
const dayName = t => new Date(t).toLocaleDateString(getLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const span = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
// Parts shown joined by ' · ', each translated (as a whole, a message such as
// "Paused · 3 points" would be taken for "{1} points").
const parts = (...list) => list.filter(Boolean).map(part => t(part)).join(' · ');
// When a trip was: its day and clock times, its total duration and, with
// pauses, the time without them. `day: false` leaves the day out, `times:
// false` the day and the clock times.
export function tripWhen(trip, { day = true, times: withTimes = true } = {}) {
  const times = trip.end <= trip.start || (sameDay(trip.start, trip.end) && clock(trip.start) === clock(trip.end)) ? clock(trip.start) : sameDay(trip.start, trip.end) ? `${clock(trip.start)}–${clock(trip.end)}` : `${clock(trip.start)} – ${dayName(trip.end)}, ${clock(trip.end)}`;
  const total = trip.end - trip.start, paused = trip.paused || 0;
  const duration = total > 0 ? ` · ${paused >= 60000 && total - paused > 0 ? t(`${span(total)} (${span(total - paused)} without pauses)`) : span(total)}` : '';
  if (!withTimes) return duration.slice(3) || times;
  return `${day ? `${dayName(trip.start)}, ` : ''}${times}${duration}`;
}
// After you ask for your position, the first good fix in this time is logged even if you have hardly moved.
const ASKED_FOR = 90000;
const STATES = ['off', 'on', 'paused', 'stopping'];
// Where you paused or stopped is looked for this long (ms): later you may be elsewhere.
const CLOSE_WITHIN = 180000, CLOSE_ENOUGH = 20;
const UNSAVED = 'The track is not being saved: this device’s storage for Terra is full or disabled. Keep Terra open, and export the trip before closing it.';

export function positionLog({ notice, remember, remembered, openSheet, showTrip, showLive, prepareTrip = () => {}, mine = null, dense = () => false, photoCount = () => 0, settlePhotos = async () => async () => {}, onLog = () => {} }) {
  const saved = remembered('rec', {});
  // state: off | on | paused | stopping; trip: id of the trip being recorded; gap: the next fix follows a pause;
  // closing: when you paused or stopped (ms), while the position there is still looked for.
  let rec = { state: STATES.includes(saved.state) ? saved.state : 'off', trip: Number.isFinite(saved.trip) ? saved.trip : null, gap: !!saved.gap, closing: Number.isFinite(saved.closing) ? saved.closing : null };
  let live = remembered('rec-live', true) === true;
  // (The recorded trip of another tab counts too.)
  const store = tripLog({ small: smallStorage, large: largeStorage, active: () => { const other = remembered('rec', {}); return [rec.trip, other?.state !== 'off' ? other?.trip : null].filter(Number.isFinite); }, changed: () => { if (store.unsaved) notice(UNSAVED); update(); } });
  // Until the finished trips are read (`ready`), only what the small storage has.
  let log = store.open(), unread = false;
  // Your names for trips, by trip id (a trip without one is called by its day).
  let names = remembered('trip-names', {});
  if (!names || typeof names !== 'object' || Array.isArray(names)) names = {};
  const saveNames = () => remember('trip-names', names);
  // (dense(): a route is being followed, so positions come every half minute.)
  let asked = null, askedAt = 0, announceNext = false, watchId = null, ticker = null, seen = null, waiting = null, waitTimer = null, closeWait = null, closeTimer = null, timesOf = null, removing = null;
  if (rec.state !== 'off' && !rec.trip) rec.state = 'off';

  // `removed`: the ids of trips taken out for good.
  const save = (...removed) => { store.save(log, removed); onLog(); };
  const saveRec = () => remember('rec', rec);
  const current = () => rec.trip ? trips(log).find(t => t.id === rec.trip) ?? null : null;
  const count = () => current()?.fixes.length ?? 0;

  // --- Taking fixes ---------------------------------------------------------------
  // `explicit`: you asked (Start, Resume, "Add a point", back to Terra).
  // (Resumed at once, a phone lying still gives the position it had before the
  // pause was tapped: it is still where you are, so it counts from now.)
  const timeOf = position => { const time = position.timestamp || Date.now(); return rec.gap && time <= (log.at(-1)?.[0] ?? 0) ? Date.now() : time; };
  const fixOf = position => ({ time: timeOf(position), lon: position.coords.longitude, lat: position.coords.latitude, accuracy: position.coords.accuracy });
  function record(position, { explicit = false, announce = explicit } = {}) {
    if (rec.state !== 'on') return null;
    seen = { position, at: Date.now() };
    return log1(fixOf(position), { explicit, announce });
  }
  function log1(fix, { explicit = false, announce = explicit } = {}) {
    const outcome = addFix(log, fix, { explicit, trip: rec.trip, gap: rec.gap, dense: dense(), keep: asked });
    if (outcome.log !== log) {
      if (explicit) asked = outcome.log.at(-1)[0];
      log = outcome.log; save();
      if (outcome.result === 'added' && rec.gap) { rec.gap = false; saveRec(); }
    }
    if (announce) { if (store.unsaved) notice(UNSAVED); else tell(outcome); }
    update();
    return outcome;
  }
  // Says what happened to a fix you asked for, including why it was not added.
  function tell({ result, moved, seconds, noise, accuracy }) {
    const n = count();
    if (result === 'added') notice(`Point ${n} added to the track (${clock(Date.now())}).`, { label: 'Track', run: () => openSheet('log-sheet') });
    else if (result === 'improved') notice(`Point ${n} updated with a more accurate position.`);
    else if (result === 'same') notice(`No new point: you are ${Math.round(moved)} m from the last one, taken ${Math.round(seconds)} s ago. A point is added once you are ${Math.round(noise)} m away or a minute has passed.`);
    else if (result === 'inaccurate') notice(`No new point: your position is too uncertain (± ${accuracy} m). Try again in the open.`);
  }
  // Following your position while recording and Terra is in front. When a
  // point is due, Terra waits for the position to settle (settle(): up to
  // SETTLE_SECONDS for the best fix, never one worse than WORST_ACCURACY).
  function follow() {
    const wanted = (rec.state === 'on' || rec.closing !== null) && !document.hidden && !!navigator.geolocation;
    if (wanted && watchId === null) {
      watchId = navigator.geolocation.watchPosition(taken, error => {
        if (error.code === 1 && rec.closing !== null) { stopWatch(); closed(null); } else if (error.code === 1) { notice('Recording needs location access: allow it for Terra in your browser settings.'); stopWatch(); }
      }, { enableHighAccuracy: true, maximumAge: 5000 });
    } else if (!wanted) stopWatch();
  }
  // A position, from this watch or from the map's (the same ones: each counts
  // once, unless you have just asked for a point).
  function taken(p) {
    // (An old position is where you were, not a point of the track.)
    if (rec.closing !== null) { if (!navigator.geolocation.stale) close({ ...fixOf(p), time: Date.now() }); return; }
    if (rec.state !== 'on' || navigator.geolocation.stale) return;
    const explicit = Date.now() - askedAt < ASKED_FOR, fix = fixOf(p);
    if (p === seen?.position && !explicit) return;
    seen = { position: p, at: Date.now() };
    if (!waiting) {
      // Due (by time and distance, whatever the accuracy)? Otherwise only a better fix of the last point.
      const due = addFix(log, { ...fix, accuracy: Math.min(fix.accuracy, GOOD_ACCURACY) }, { explicit, trip: rec.trip, gap: rec.gap, dense: dense(), keep: asked }).result === 'added';
      if (!due) { decided(log1(fix, { explicit, announce: false }), explicit); return; }
      waiting = { since: Date.now(), best: null, explicit };
      clearTimeout(waitTimer); waitTimer = setTimeout(() => wait(null), SETTLE_SECONDS * 1000 + 50);
    }
    wait(fix, explicit);
  }
  // One more fix (or none: time has passed) while waiting for a settled position.
  function wait(fix, explicit = false) {
    if (!waiting || rec.state !== 'on') { waiting = null; return; }
    const was = waiting, { take, waiting: next } = settle(waiting, fix, Date.now());
    if (take) { waiting = null; clearTimeout(waitTimer); decided(log1(take, { explicit: was.explicit, announce: false }), was.explicit); return; }
    waiting = { ...next, explicit: was.explicit || explicit };
    // (Past the settling time with nothing good enough yet: look again now and then.)
    if (!fix) waitTimer = setTimeout(() => wait(null), 5000);
  }
  // The first decision after you asked is the one to report.
  function decided(outcome, explicit) {
    if (explicit && outcome && ['added', 'same', 'improved'].includes(outcome.result)) { if (askedAt && announceNext) { if (store.unsaved) notice(UNSAVED); else tell(outcome); } askedAt = 0; announceNext = false; }
  }
  function stopWatch() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    // Leaving: the best fix seen while waiting is logged if it is good enough.
    if (waiting?.best && waiting.best.accuracy <= WORST_ACCURACY && rec.state === 'on') log1(waiting.best, { explicit: waiting.explicit, announce: false });
    waiting = null; clearTimeout(waitTimer);
  }
  // --- Where you paused or stopped ---------------------------------------------------
  // The trip ends there, at the time of the tap. A position just found is
  // taken at once; otherwise Terra asks you to keep it open until there is one.
  function beginClosing(state) {
    const at = Date.now(), fresh = seen && at - seen.at < 15000 && seen.position.coords.accuracy <= GOOD_ACCURACY && !navigator.geolocation?.stale ? fixOf(seen.position) : null;
    // (The best of what was waiting to settle counts too.)
    closeWait = waiting?.best ? { since: at, best: waiting.best } : null;
    waiting = null; clearTimeout(waitTimer);
    // (A new user of the shared watch gets its last position: a phone lying still tells nothing new.)
    if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    rec = { ...rec, state, closing: navigator.geolocation ? at : null }; saveRec();
    if (fresh || rec.closing === null) { closed(fresh); return; }
    notice(state === 'paused' ? 'Paused. Keep Terra open a moment: it is finding where you are, to end this stretch there.' : 'Stopped. Keep Terra open a moment: it is finding where you are, to end the track there.');
    follow(); close(null); update();
  }
  function close(fix) {
    if (rec.closing === null) return;
    clearTimeout(closeTimer);
    if (Date.now() - rec.closing > CLOSE_WITHIN) { closed(null); return; }
    const { take, waiting: next } = settle(closeWait, fix, Date.now());
    // (Under trees ± 20 m is as good as it gets: no need to stand and wait.)
    if (take || fix?.accuracy <= CLOSE_ENOUGH) { closed(take ?? fix); return; }
    closeWait = next; closeTimer = setTimeout(() => close(null), 3000);
  }
  // `fix`: where you were (null: not found).
  function closed(fix) {
    const at = rec.closing ?? Date.now(), state = rec.state;
    clearTimeout(closeTimer); closeWait = null;
    if (fix && rec.trip) { log = closeTrip(log, rec.trip, fix, at, rec.gap); save(); }
    rec.closing = null;
    if (state === 'paused') rec.gap = true;
    if (state === 'stopping') { finish(!fix); return; }
    saveRec(); follow(); update();
    if (state !== 'paused') return;
    if (!fix) { notice(unfound()); return; }
    if (!offerEarlier(current(), 'Recording paused.')) notice('Recording paused: no points until you resume.');
  }
  const unfound = () => { const last = current()?.fixes.at(-1); return last ? `Your position could not be found: the track ends at its last point (${clock(last[0])}).` : 'Your position could not be found.'; };
  // You had been there for a while when you tapped: the earlier time is offered.
  function offerEarlier(trip, said) {
    const since = trip ? stillSince(trip.fixes) : null;
    if (since === null) return false;
    const event = tripEvents(trip.fixes, rec.state === 'paused' ? 'paused' : 'off').at(-1);
    notice(`${t(said)} ${t(`You have been here since ${clock(since)}.`)}`, { label: t(event.kind === 'pause' ? `Paused at ${clock(since)}` : `Stopped at ${clock(since)}`), run: () => retime(trip.id, event, since) });
    return true;
  }

  function ask(announce) { askedAt = Date.now(); announceNext = announce; }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && rec.state === 'on') ask(false);
    // (Leaving before the position has settled: the best one so far, if it will do.)
    if (rec.closing !== null) { if (document.hidden && closeWait?.best?.accuracy <= WORST_ACCURACY) closed(closeWait.best); else if (!document.hidden) close(null); }
    follow(); update();
  });

  // The best fix within `seconds` (stops early once it is good enough).
  function bestFix(seconds = 25, good = 20) {
    return new Promise(resolve => {
      if (!navigator.geolocation) { resolve(null); return; }
      let best = null, over = false, id = null;
      const done = () => { if (over) return; over = true; clearTimeout(timer); if (id !== null) navigator.geolocation.clearWatch(id); resolve(best); };
      const timer = setTimeout(done, seconds * 1000);
      id = navigator.geolocation.watchPosition(p => { if (navigator.geolocation.stale) return; if (!best || p.coords.accuracy < best.coords.accuracy) best = p; if (p.coords.accuracy <= good) done(); }, done, { enableHighAccuracy: true, maximumAge: 0, timeout: seconds * 1000 });
    });
  }

  // --- Start, pause, resume, stop ---------------------------------------------------
  function setState(state, { trip = rec.trip, gap = rec.gap } = {}) {
    rec = { state, trip: state === 'off' ? null : trip, gap: state === 'off' ? false : gap, closing: null };
    clearTimeout(closeTimer); closeWait = null;
    // (A trip that ended goes to the large storage; one taken up again comes back.)
    saveRec(); save(); follow(); update();
  }
  $('rec-start').onclick = () => {
    if (!navigator.geolocation) { notice('This browser cannot give your position.'); return; }
    setState('on', { trip: Date.now(), gap: false }); ask(true); navigator.storage?.persist?.();
    notice(store.unsaved ? UNSAVED : 'Recording started. Terra adds a point every couple of minutes while it is open.');
  };
  $('rec-pause').onclick = () => beginClosing('paused');
  // (Resumed before the place of the pause was found: the last point is where you paused.)
  $('rec-resume').onclick = () => { setState('on', { gap: true }); ask(true); };
  $('rec-stop').onclick = () => {
    // Stopped while the place of a pause is looked for: that is where the trip ends.
    if (rec.state === 'paused' && rec.closing !== null) { rec.state = 'stopping'; saveRec(); update(); }
    else if (rec.state === 'on') beginClosing('stopping'); else finish();
  };
  // "Finish without it": the track ends at its last point.
  $('rec-finish').onclick = () => { if (rec.state === 'stopping') finish(); };
  function finish(missed = false) {
    const trip = current(), said = missed ? unfound() : '';
    setState('off');
    // The track along the trails is built now and kept, so Show opens it at once.
    if (trip?.fixes.length > 1) prepareTrip(described(trip));
    changed();
    const say = () => {
      if (store.unsaved) { notice(UNSAVED, trip?.fixes.length > 1 ? { label: 'Export', run: () => exportTrip(trip) } : undefined); return; }
      const saved = trip && trip.fixes.length > 1 ? `Trip saved: ${plural(trip.fixes.length, 'point')}.` : 'Recording stopped.';
      if (!missed && trip?.fixes.length > 1 && offerEarlier(trip, saved)) return;
      notice([saved, said].filter(Boolean).map(text => t(text)).join(' '), trip?.fixes.length > 1 ? { label: 'Show', run: () => showTrip(described(trip)) } : undefined);
    };
    // (No room beside the settings: it may still fit in the large storage.)
    if (store.unsaved) store.flush().then(say); else say();
  }

  // --- Correcting the times --------------------------------------------------------
  // Moves an event (tripEvents) of a trip to another time (ms).
  async function retime(id, event, time) {
    const trip = trips(log).find(t => t.id === id); if (!trip) return;
    const { fixes } = trip, key = fixesKey(fixes), until = latest(trip), kept = await loadTripTrack(id).catch(() => null);
    // Where you were then: along the trails, if the track was built.
    const place = kept?.key === key && kept.track?.segments ? placeOnTrack(kept.track.segments, time) : null, next = moveEvent(fixes, event, time, place, until);
    if (!next || next.length < 1) { notice('That time does not fit this trip.'); return; }
    if (fixesKey(trips(log).find(t => t.id === id)?.fixes ?? []) !== key) return;
    const before = { log, rec: { ...rec } };
    log = replaceTrip(log, id, next); save();
    // (The place of a pause still looked for would end it later again.)
    if (rec.trip === id && rec.closing !== null) { rec.closing = null; clearTimeout(closeTimer); saveRec(); follow(); }
    const matching = points => tripEvents(points, event.i === fixes.length - 1 && event.kind === 'pause' ? 'paused' : 'off').find(e => e.kind === event.kind && e.n === event.n);
    const change = points => { const same = matching(points); return same ? moveEvent(points, same, time, place, until) : null; };
    await retimeTripTrack(id, { before: key, key: fixesKey(next), prior: fixesKey(next.slice(0, -1)), change }).catch(() => {});
    retimed(id);
    notice(`${{ pause: 'Paused', resume: 'Resumed', stop: 'Stopped' }[event.kind]} at ${clock(time)}: corrected.`, { label: 'Undo', run: async () => {
      // (Points taken since the correction stay.)
      const since = trips(log).find(t => t.id === id)?.fixes.slice(next.length) ?? [];
      log = replaceTrip(log, id, [...fixes, ...since]); save();
      if (kept) await saveTripTrack(kept).catch(() => {});
      if (rec.trip === id && rec.state === before.rec.state) { rec.gap = before.rec.gap && !since.length; saveRec(); }
      retimed(id);
    } });
  }
  function retimed(id) {
    update(); changed(); if (!$('log-sheet').hidden) draw(true);
    const trip = trips(log).find(t => t.id === id);
    if (trip?.fixes.length > 1 && trip.id !== rec.trip) prepareTrip(described(trip));
  }
  // The latest time a trip can end: now, or before the next one starts.
  const latest = trip => Math.min(Date.now(), ...log.filter(e => e[4] !== trip.id && e[0] > trip.end).map(e => e[0] - 1000));
  const stateOf = trip => trip.id === rec.trip ? rec.state === 'stopping' ? 'on' : rec.state : 'off';
  // The pauses, resumptions and end of a trip, each with its time to set.
  function timesEditor(trip) {
    const li = document.createElement('li'); li.className = 'log-times';
    const events = tripEvents(trip.fixes, rec.closing !== null && trip.id === rec.trip ? 'on' : stateOf(trip));
    const hint = document.createElement('p'); hint.className = 'hint';
    hint.textContent = events.length ? 'Tapped too late? Set when you really paused, resumed or stopped: the track follows.' : 'Nothing to correct yet: pauses and the end of the trip appear here.';
    li.append(hint);
    for (const event of events) {
      const row = document.createElement('div'), label = document.createElement('label'), name = document.createElement('span'), input = document.createElement('input'), set = document.createElement('button');
      const [low, high] = eventRange(trip.fixes, event, latest(trip)), two = n => String(n).padStart(2, '0'), at = new Date(event.time);
      name.textContent = { pause: 'Paused', resume: 'Resumed', stop: 'Stopped' }[event.kind];
      input.type = 'time'; input.value = `${two(at.getHours())}:${two(at.getMinutes())}`; input.dataset.event = event.kind;
      const shown = input.value;
      set.type = 'button'; set.className = 'log-join'; set.textContent = 'Save'; set.hidden = true;
      input.oninput = () => { const changed = !!input.value && input.value !== shown; set.hidden = !changed; if (changed) input.dataset.changed = '1'; else delete input.dataset.changed; };
      set.onclick = () => {
        const [h, m] = input.value.split(':').map(Number), near = [-1, 0, 1].map(days => new Date(at.getFullYear(), at.getMonth(), at.getDate() + days, h, m).getTime());
        // (On the day that brings it nearest to the time it had: a trip can pass midnight.)
        const time = near.sort((a, b) => Math.abs(a - event.time) - Math.abs(b - event.time))[0];
        // (The minutes of the limits themselves count as within them.)
        if (!(time + 59999 >= low && time <= high)) { notice(high > low ? `Choose a time between ${clock(low)} and ${clock(high)}.` : 'There is no other point in this stretch: its time cannot be changed.'); return; }
        retime(trip.id, event, Math.max(low, Math.min(high, time)));
      };
      label.append(name, input); row.append(label, set);
      const since = event.kind === 'resume' ? null : stillSince(trip.fixes, event.i);
      if (since !== null) {
        const there = document.createElement('button'); there.type = 'button'; there.className = 'log-join'; there.textContent = `There since ${clock(since)}`;
        there.title = 'Use the time you got there'; there.onclick = () => retime(trip.id, event, since);
        row.append(there);
      }
      li.append(row);
    }
    return li;
  }
  const toggleTimes = id => { timesOf = timesOf === id ? null : id; draw(true); $('log-list').querySelector('.log-times')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  $('rec-times').onclick = () => { const trip = current() ?? trips(log).at(-1); if (trip) toggleTimes(trip.id); };

  $('rec-now').onclick = () => addPoint($('rec-now'));
  $('rec-add').onclick = () => addPoint($('rec-add'));
  async function addPoint(button) {
    button.disabled = true;
    notice('Finding your position…');
    try {
      // The position Terra is following, if fresh and good; otherwise a new fix.
      const p = seen && Date.now() - seen.at < 15000 && seen.position.coords.accuracy <= GOOD_ACCURACY ? seen.position : await bestFix(SETTLE_SECONDS, GOOD_ACCURACY);
      if (!p) { notice('Your position is unavailable right now.'); return; }
      record(p, { explicit: true });
    } finally { button.disabled = false; }
  }
  $('rec-show').onclick = () => { const trip = current() ?? trips(log).at(-1); if (trip?.fixes.length > 1) showTrip(described(trip)); };
  $('rec-edit').onclick = () => { const trip = current() ?? trips(log).at(-1); if (trip?.fixes.length > 1) showTrip(described(trip), { edit: true }); };
  $('rec-live').checked = live;
  $('rec-live').onchange = event => { live = event.target.checked; remember('rec-live', live); update(); };
  $('rec-chip').onclick = () => openSheet('log-sheet');

  // A trip for the route sheet: its name (yours, or its day and times), `custom` (your name or ''), `when` and its fixes.
  const titleOf = trip => names[trip.id] || `${dayName(trip.start)}, ${clock(trip.start)}${trip.end > trip.start ? `–${clock(trip.end)}` : ''}`;
  const described = trip => ({ id: trip.id, name: titleOf(trip), custom: names[trip.id] || '', when: tripWhen(trip), fixes: trip.fixes });

  // --- What you see -------------------------------------------------------------
  function update() {
    const trip = current(), n = trip?.fixes.length ?? 0, { state } = rec, finding = rec.closing !== null;
    const chip = $('rec-chip');
    chip.hidden = state === 'off';
    chip.dataset.state = state; chip.classList.toggle('unsaved', store.unsaved);
    $('rec-add').hidden = state !== 'on';
    $('rec-chip-text').textContent = store.unsaved ? t('Not saved: storage full') : finding ? t('Keep Terra open: finding your position…') : state === 'on' ? parts('Recording', plural(n, 'point'), span(Date.now() - (trip?.start ?? rec.trip))) : parts('Paused', plural(n, 'point'));
    $('locate').classList.toggle('logging', state === 'on');
    const tab = $('open-track'); tab.classList.toggle('recording', state === 'on'); tab.classList.toggle('paused', state === 'paused');
    const panel = $('rec-panel'); panel.dataset.state = state;
    $('rec-title').textContent = { off: 'Not recording', on: 'Recording', paused: 'Paused', stopping: 'Stopped' }[state];
    const last = trip?.fixes.at(-1);
    $('rec-detail').textContent = store.unsaved ? UNSAVED : state === 'off' ? 'Start when you set off; Terra must stay open (the screen may lock in between).'
      : finding ? 'Finding where you are, to end the track there: keep Terra open.'
      : parts(`Since ${clock(trip?.start ?? rec.trip)}`, plural(n, 'point'), last ? `last at ${clock(last[0])}` : '');
    for (const [id, shown] of [['rec-start', state === 'off'], ['rec-pause', state === 'on'], ['rec-resume', state === 'paused'], ['rec-stop', state === 'on' || state === 'paused'], ['rec-finish', state === 'stopping'], ['rec-times', trip ? tripEvents(trip.fixes, stateOf(trip)).length > 0 && !finding : state === 'off' && trips(log).length > 0], ['rec-now', state === 'on'], ...['rec-show', 'rec-edit'].map(id => [id, state === 'off' ? trips(log).at(-1)?.fixes.length > 1 : n > 1])]) $(id).hidden = !shown;
    $('rec-show').lastChild.textContent = state === 'off' ? 'Last trip' : 'Statistics';
    $('log-hint').textContent = state === 'on'
      ? `A point every ${MOVING_EVERY / 60} min while you move (every ${STILL_EVERY / 60} min when you stay put), and whenever you tap “Add a point now” or come back to Terra; each waits up to ${SETTLE_SECONDS} s for a precise position (within ± ${WORST_ACCURACY} m, at once within ± ${GOOD_ACCURACY} m). Nothing is recorded while the phone is locked or Terra is in the background: the track then follows the trails between the points.`
      : state === 'paused' ? 'Paused: no points are added. Resume to go on with the same trip; the time in between is left out of the track.' : '';
    if (state === 'on' && dense()) $('log-hint').textContent = `${t('While you follow a route: a point about every half minute, fewer where you go straight.')} ${t($('log-hint').textContent)}`;
    $('log-hint').hidden = state === 'off';
    showLive(live && state !== 'off' && trip ? trip.fixes : null);
    if (!$('log-sheet').hidden) draw();
    clearInterval(ticker); ticker = state === 'on' ? setInterval(() => { if (!document.hidden && !store.unsaved) $('rec-chip-text').textContent = parts('Recording', plural(count(), 'point'), span(Date.now() - (current()?.start ?? rec.trip))); }, 30000) : null;
  }

  // (Not under your fingers while you set a time, unless `now`.)
  function draw(now = false) {
    if (!now && $('log-list').querySelector('.log-times input:focus, .log-times [data-changed]')) return;
    const all = trips(log), list = all.slice().reverse();
    $('log-empty').textContent = unread ? 'Your finished trips could not be read. Open this panel again, or reopen Terra, to try once more.' : !store.loaded ? 'Reading your trips…' : list.length ? '' : 'No trips yet. Start recording when you set off.';
    $('log-list').replaceChildren(...list.flatMap(trip => {
      const li = document.createElement('li'), row = document.createElement('button'), earlier = all[all.indexOf(trip) - 1];
      const recording = trip.id === rec.trip && rec.state !== 'off';
      li.className = 'log-item'; row.type = 'button'; row.className = 'log-trip'; row.disabled = trip.fixes.length < 2;
      row.innerHTML = '<b></b><small></small><small></small>';
      const [title, when, detail] = row.children, named = !!names[trip.id];
      // (Your name is kept as it is: translate="no", with the state translated here.)
      const tripTitle = named ? names[trip.id] : dayName(trip.start);
      title.translate = false;
      title.textContent = `${tripTitle}${recording ? ` · ${t({ on: 'recording', paused: 'paused', stopping: 'stopped' }[rec.state])}` : ''}`;
      when.textContent = tripWhen(trip, { day: named });
      detail.textContent = parts(plural(trip.fixes.length, 'point'), trip.fixes.length > 1 ? `${km(trip.straight)} in straight lines` : '', trip.pauses ? plural(trip.pauses, 'pause') : '', photoCount(trip) ? plural(photoCount(trip), 'photo') : '');
      row.title = 'Show this trip on the map, along the trails (name it there)';
      row.onclick = () => showTrip(described(trip));
      li.append(row);
      if (trip.fixes.length > 1) {
        const times = document.createElement('button');
        times.type = 'button'; times.className = 'log-join log-icon log-clock'; times.title = 'Correct when you paused, resumed or stopped';
        times.setAttribute('aria-label', t('Times')); times.setAttribute('aria-expanded', String(trip.id === timesOf));
        times.innerHTML = icon('clock'); times.onclick = () => toggleTimes(trip.id);
        li.append(times);
        const change = document.createElement('button');
        change.type = 'button'; change.className = 'log-join log-icon log-edit'; change.innerHTML = icon('edit');
        change.title = 'Correct the track: move or remove points, add new ones';
        change.setAttribute('aria-label', t('Edit track'));
        change.onclick = () => showTrip(described(trip), { edit: true });
        li.append(change);
      }
      if (earlier) {
        const join = document.createElement('button');
        join.type = 'button'; join.className = 'log-join log-icon log-merge'; join.innerHTML = icon('join'); join.setAttribute('aria-label', t('Join'));
        join.title = `Join with the trip before (${dayName(earlier.start)}, ${clock(earlier.start)})`;
        join.onclick = () => {
          const before = log, beforeRec = { ...rec }, beforeNames = { ...names };
          log = joinTrips(log, earlier, trip); save(trip.id);
          // The joined trip keeps the earlier one's name, else the later one's.
          if (!names[earlier.id] && names[trip.id]) { names = { ...names, [earlier.id]: names[trip.id] }; saveNames(); }
          if (rec.trip === trip.id) { rec.trip = earlier.id; saveRec(); }
          update(); draw(true); changed();
          notice('Trips joined.', { label: 'Undo', run: () => { log = before; rec = beforeRec; names = beforeNames; save(); saveRec(); saveNames(); update(); draw(true); changed(); } });
        };
        li.append(join);
      }
      const share = document.createElement('button');
      share.type = 'button'; share.className = 'log-join log-icon log-export'; share.innerHTML = icon('share');
      share.title = 'Export the recorded points of this trip as GPX'; share.setAttribute('aria-label', t('Export GPX'));
      share.onclick = () => exportTrip(trip);
      li.append(share);
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'log-remove log-icon'; remove.innerHTML = icon('trash'); remove.title = 'Remove';
      remove.setAttribute('aria-label', `Remove the trip of ${tripTitle}`);
      remove.onclick = () => {
        // (With photos, the question about them takes the place of the second tap.)
        if (photoCount(trip)) { removing = removing === trip.id ? null : trip.id; draw(true); $('log-list').querySelector('.log-ask')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
        if (!remove.dataset.armed) { remove.dataset.armed = '1'; remove.textContent = 'Again'; setTimeout(() => { if (remove.isConnected) { delete remove.dataset.armed; remove.innerHTML = icon('trash'); } }, 3000); return; }
        takeAway(trip);
      };
      li.append(remove);
      return [li, ...(trip.id === timesOf ? [timesEditor(trip)] : []), ...(trip.id === removing && photoCount(trip) ? [photoQuestion(trip)] : [])];
    }));
  }
  // Removes a trip; its photos, if any, go with it or stay on their own (`photos`: 'keep', 'remove').
  async function takeAway(trip, photos = null) {
    let back = null;
    removing = null;
    if (photos) try { back = await settlePhotos(trip, photos === 'keep'); } catch { notice('The photos could not be changed: the trip was not removed.'); draw(true); return; }
    const before = log, beforeRec = { ...rec }, recording = trip.id === rec.trip && rec.state !== 'off';
    log = removeTrip(log, trip); save(trip.id);
    if (recording) setState('off'); else { update(); draw(true); }
    changed();
    notice(photos === 'keep' ? 'Trip removed, photos kept.' : photos ? 'Trip and photos removed.' : 'Trip removed.', { label: 'Undo', run: async () => {
      log = before; save(); if (recording) setState(beforeRec.state, beforeRec);
      await back?.(); update(); draw(true); changed();
    } });
  }
  function photoQuestion(trip) {
    const li = document.createElement('li'), text = document.createElement('p'), row = document.createElement('div'), n = photoCount(trip);
    li.className = 'log-ask'; li.setAttribute('role', 'group'); text.textContent = n === 1 ? 'Remove only the trip, or its photo too?' : `Remove only the trip, or its ${n} photos too?`;
    for (const [label, run, className] of [['Cancel', () => { removing = null; draw(true); }], ['Only the trip', () => takeAway(trip, 'keep')], ['Trip and photos', () => takeAway(trip, 'remove'), 'danger']]) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (className) b.className = className;
      b.onclick = () => { for (const other of row.children) other.disabled = true; run(); };
      row.append(b);
    }
    li.append(text, row);
    return li;
  }
  // One trip's recorded points (the route sheet exports its track along the trails).
  async function exportTrip(trip) {
    const day = new Date(trip.start), pad = n => String(n).padStart(2, '0'), title = titleOf(trip);
    const stem = (names[trip.id] || '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || `terra-trip-${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    const file = new File([logGpx([trip], title)], `${stem}.gpx`, { type: 'application/gpx+xml' });
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ files: [file], title }); return; } catch (error) { if (error.name === 'AbortError') return; } }
    const url = URL.createObjectURL(file), a = document.createElement('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // Tracks kept for trips that are gone (removed, joined onto another). Only
  // at start, so a removal can still be undone without rebuilding.
  function prune() {
    pruneTripTracks(trips(log).map(t => t.id)).catch(() => {});
    const ids = new Set(trips(log).map(t => String(t.id)));
    if (Object.keys(names).some(id => !ids.has(id))) { names = Object.fromEntries(Object.entries(names).filter(([id]) => ids.has(id))); saveNames(); }
  }

  // The finished trips read, and put together with what is in memory.
  async function read(current = () => log) {
    try { log = await store.load(current); unread = false; } catch (error) { console.warn('Trips not read', error); unread = true; }
    onLog(); update(); changed();
  }
  const ready = read().then(() => { if (store.complete) prune(); });

  // --- All trips on the map (my-map.js) ---------------------------------------------
  // Each along the trails where its track was built (shown, or when recording
  // stopped), otherwise in straight lines between its points. The trip being
  // recorded is left out (it has its own live layer).
  let onMap = remembered('trips-on-map', false) === true, mapRun = 0;
  $('log-on-map').checked = onMap;
  $('log-on-map').onchange = event => { onMap = event.target.checked; remember('trips-on-map', onMap); mine?.show('trip', onMap); changed(); };
  async function changed() {
    if (!mine || !onMap) return;
    const run = ++mapRun, kept = new Map((await loadTripTracks().catch(() => [])).map(k => [k.id, k]));
    if (run !== mapRun) return;
    const shown = trips(log).filter(t => t.fixes.length > 1 && !(t.id === rec.trip && rec.state !== 'off'));
    mine.set('trip', shown.map(t => ({ id: t.id, name: titleOf(t), detail: names[t.id] ? tripWhen(t) : tripWhen(t, { times: false }), lines: tripLines(t.fixes, kept.get(t.id), fixesKey(t.fixes)) })));
  }
  mine?.show('trip', onMap);
  // Trips stopped without a connection were traced on the device, or not at
  // all: those of the last days are built again once there is one (a track that is
  // complete is only looked up).
  let rebuilding = false;
  async function rebuildRecent() {
    if (rebuilding || !navigator.onLine) return;
    rebuilding = true;
    try { for (const trip of trips(log).filter(t => t.id !== rec.trip && t.fixes.length > 1 && Date.now() - t.end < 3 * 864e5)) await prepareTrip(described(trip)); } finally { rebuilding = false; }
  }
  addEventListener('online', () => setTimeout(rebuildRecent, 3000));
  // Days and clock times follow the language (the recording state in the list too).
  onLanguageChange(() => { update(); changed(); });

  return {
    // Re-read, if another tab has recorded meanwhile, or if it could not be read before.
    opened() {
      removing = null; update(); draw(true);
      const other = store.loaded ? store.outside() : null, was = log;
      if (other || unread) read(() => other && log === was ? other : log).then(() => draw(true));
    },
    // All points, once `ready`; `complete`: nothing is missing, so what belongs to no trip may go.
    ready, get complete() { return store.complete; }, get log() { return log; },
    // Your name for a trip ('' for none): returns what the trip is now called.
    rename(id, name) {
      name = String(name || '').trim().slice(0, 80);
      names = { ...names }; if (name) names[id] = name; else delete names[id];
      saveNames(); if (!$('log-sheet').hidden) draw(); changed();
      const trip = trips(log).find(t => t.id === id);
      return trip ? titleOf(trip) : name;
    },
    // Opens a trip (by id) in the route sheet.
    show(id) { const trip = trips(log).find(t => t.id === id); if (trip?.fixes.length > 1) showTrip(described(trip)); },
    // A trip's track was built or edited: the map of all trips follows.
    tracksChanged: () => changed(),
    // A fix from the map's location control: waits to settle like the others.
    located: taken,
    get recording() { return rec.state === 'on'; },
    // For their photos: all trips, and the id of the one still going on.
    all: () => ({ list: trips(log), recording: rec.state === 'off' ? null : rec.trip }),
    photosChanged() { if (!$('log-sheet').hidden) draw(); },
    // Recording begins, or goes on after a pause, as a route is followed.
    begin() { if (rec.state === 'on') return; if (rec.state === 'stopping') finish(); setState('on', rec.state === 'off' ? { trip: Date.now(), gap: false } : { gap: true }); ask(false); },
    start() {
      if (rec.state === 'stopping' && rec.closing === null) rec.closing = 0;
      if (rec.state === 'on') ask(false);
      follow(); close(null); update(); setTimeout(rebuildRecent, 8000);
    },
  };
}

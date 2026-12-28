// Learning your pace (walk-pace.js): measures each recorded hike once its track
// has been built, with the snow of its day, and keeps the result; the switches in
// Options and in a trip's panel.
import { learn, measure, tells, GROUNDS } from './walk-pace.js';
import { WALKING_TIMES } from './model.js';
import { fixesKey } from './position-log.js';
import { pastSnow } from '../js/weather.js';
import { t, getLocale, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const object = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const percent = v => Math.round(v * 100);

// trips(): { list, recording }; measured(trip): its stretches for each model
// ({ model: stretches }), false for a ride, null when not known (no track built);
// shown(): the trip in the route sheet; changed(): the learned pace did.
export function paceLearner({ remember, remembered, trips, measured, shown, settings, changed }) {
  let records = object(remembered('trip-paces', {})), choices = object(remembered('trip-pace-choices', {}));
  let result = null, running = false, again = false, waiting = 0;
  const dirty = new Set(), failed = new Set();
  const on = () => settings().learnPace;
  const keep = () => { remember('trip-paces', records); remember('trip-pace-choices', choices); };
  function work() {
    const before = JSON.stringify([result?.clean.pace, result?.snow.pace]);
    result = on() ? learn(records, choices, settings().walking) : null;
    draw();
    if (JSON.stringify([result?.clean.pace, result?.snow.pace]) !== before) changed();
  }
  const isCurrent = trip => records[trip.id]?.key === fixesKey(trip.fixes) && !dirty.has(trip.id);
  // One trip after another: those whose track is there and not measured yet.
  async function run() {
    if (running) { again = true; return; }
    if (!on()) return;
    running = true;
    try {
      do {
        again = false; waiting = 0;
        const { list, recording } = trips();
        for (const trip of list.slice().reverse()) {
          if (!on()) break;
          if (trip.id === recording || trip.fixes.length < 2) continue;
          let record = isCurrent(trip) ? records[trip.id] : null;
          if (!record && !failed.has(trip.id)) {
            dirty.delete(trip.id);
            const stretches = await measured(trip).catch(() => null);
            if (stretches === false) { record = { key: fixesKey(trip.fixes), ride: true }; records = { ...records, [trip.id]: record }; keep(); }
            else if (!stretches) failed.add(trip.id);
            else {
              // (The snow of the day stays, when only the track was edited.)
              const snow = records[trip.id]?.snow ?? await snowOf(trip);
              record = { key: fixesKey(trip.fixes), snow, paces: Object.fromEntries(WALKING_TIMES.map(m => [m, measure(stretches[m], snow)])) };
              records = { ...records, [trip.id]: record }; keep(); work();
            }
          } else if (record && !record.ride && !record.snow && navigator.onLine && !failed.has(trip.id)) {
            // Measured without a connection: the snow now.
            const snow = await snowOf(trip), stretches = snow && await measured(trip).catch(() => null);
            if (!stretches) failed.add(trip.id);
            else { records = { ...records, [trip.id]: { ...record, snow, paces: Object.fromEntries(WALKING_TIMES.map(m => [m, measure(stretches[m], snow)])) } }; keep(); work(); }
          }
          if (!record) waiting++;
        }
      } while (again);
    } finally { running = false; }
    work();
  }
  async function snowOf(trip) {
    if (!navigator.onLine) return null;
    const middle = trip.fixes[trip.fixes.length >> 1], snow = await pastSnow([middle[2], middle[1]], (trip.start + trip.end) / 2).catch(() => null);
    return snow && { line: snow.line, width: snow.width };
  }

  // --- What you see -----------------------------------------------------------
  const metres = v => (Math.round(v / 50) * 50).toLocaleString(getLocale());
  function draw() {
    $('learn-pace').checked = !!on();
    const texts = !on() ? ['Pace scales the model’s speed. Times exclude breaks.'] : [
      ...[['clean', 'Without snow'], ['snow', 'On snow']].map(([k, name]) => result?.[k].pace ? `${name}: ${percent(result[k].pace)} %, from ${Math.max(1, Math.round(result[k].seconds / 3600))} h of walking.` : `${name}: not enough walking recorded yet, so the value above is used.`),
      waiting && navigator.onLine ? `Trips that count once you open them: ${waiting}.` : '',
      'Learned from your recorded hikes, with the snow estimated for their day. In a trip you can leave it out or correct the snow.'];
    $('pace-hint').textContent = texts.filter(Boolean).map(s => t(s)).join(' ');
    drawTrip();
  }
  function drawTrip() {
    const trip = shown(), box = $('record-learn');
    box.hidden = !on() || !trip || trip.mode !== 'hike';
    if (box.hidden) return;
    const record = records[trip.id], choice = object(choices[trip.id]), ground = GROUNDS.includes(choice.ground) ? choice.ground : 'auto';
    $('record-count').checked = !choice.skip; $('record-ground').value = ground; $('record-ground').disabled = !!choice.skip;
    const told = tells(record, settings().walking, { ground });
    const texts = [
      ground !== 'auto' ? '' : !record ? '' : record.snow ? `Snow that day above about ${metres(record.snow.line)} m (estimated).` : 'The snow of that day is not known: choose the ground to count this trip.',
      told.clean ? `Without snow: ${percent(told.clean[0])} %.` : '', told.snow ? `On snow: ${percent(told.snow[0])} %.` : '',
      record && record.snow && !told.clean && !told.snow ? 'Too little walking to tell your pace.' : ''];
    $('record-learn-text').textContent = texts.filter(Boolean).map(s => t(s)).join(' ');
  }
  function choose(change) {
    const trip = shown();
    if (!trip) return;
    const next = { ...object(choices[trip.id]), ...change };
    choices = { ...choices };
    if (!next.skip && (!next.ground || next.ground === 'auto')) delete choices[trip.id]; else choices[trip.id] = next;
    keep(); work();
  }
  $('record-count').onchange = event => choose({ skip: !event.target.checked });
  $('record-ground').onchange = event => choose({ ground: event.target.value });
  addEventListener('online', () => { failed.clear(); run(); });
  onLanguageChange(draw);
  return {
    get result() { return result; },
    // The switch, the model or a trip's track (its id) changed.
    settingsChanged() { work(); run(); },
    trackChanged(id) { dirty.add(id); failed.delete(id); run(); },
    drawTrip,
    // `prune`: what is kept of trips that are gone (only at start, for Undo).
    start({ prune = false } = {}) {
      if (prune) {
        const ids = new Set(trips().list.map(trip => String(trip.id))), left = o => Object.fromEntries(Object.entries(o).filter(([id]) => ids.has(id))), size = o => Object.keys(o).length;
        const r = left(records), c = left(choices);
        if (size(r) < size(records) || size(c) < size(choices)) { records = r; choices = c; keep(); }
      }
      work(); run();
    },
  };
}

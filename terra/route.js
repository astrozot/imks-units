// Route planning: ordered points on the map, routed leg by leg for walking,
// cycling or driving, with distance, climb, duration and an elevation profile.
// Online legs come from BRouter (brouter.de); offline, or when BRouter cannot
// be reached, Terra routes on the device from the saved map tiles.
// An imported track (GPX, KML, KMZ) takes the planned route's place: the same
// figures and profile, but its line comes from the file.
import { atLeast, sized } from '../js/textsize.js';
import { routeWeather, routePoints } from './route-weather.js';
import { naturePlaces } from './nature-saved.js';
import { routeAvalanche, CLASS_COLOURS } from './avalanche.js';
import { resample, bridgeGaps, climb, hikingSeconds, walkingSeconds, cyclingSeconds, climbAt, lineLength, formatDuration, gpx, haversine, timeShape, GRADE_COLOURS, GRADE_LIMITS, gradeClass, steepest } from './route-profile.js';
import { parseTrackFile, buildTrack, recordedSeconds } from './track-file.js';
import { AVOID_METRES, tileBytes } from './route-graph.js';
import { timedStretches, trackStats, nearestPace, MAX_SPEED } from './track-stats.js';
import { assemble, believable, unbelievable, despike, fitTrace, editWindow, joinWindow, pairsFromLegs, planPairs, UNCERTAIN, reach, waypointsOf, moveWaypoint, insertWaypoint, removeWaypoint, setStraight, editableStretch, extendWaypoints } from './log-trace.js';
import { fixesKey } from './position-log.js';
import { loadTripTrack, saveTripTrack } from './trip-tracks.js';
import { pacedTimes } from './walk-pace.js';
import { WALKING_TIMES } from './model.js';
import { snowForecasts, snowLineFrom } from '../js/weather.js';
import { routeLink, sendLink } from './share.js';
import { saveRoute, loadRoute, overviewLines } from './route-store.js';
import { t, getLocale, onLanguageChange } from '../js/i18n.js';

const BROUTER = 'https://brouter.de/brouter';
const PROFILE = { hike: 'hiking-mountain', bike: 'trekking', car: 'car-fast' };
const MODE_NAME = { hike: 'Hiking', bike: 'Cycling', car: 'Driving' };
const COLOR = '#ff6a00';
const LIVE_COLOR = '#d0213f', LIVE_CORE = '#6b0f22';
const EMPTY = { type: 'FeatureCollection', features: [] };
const $ = id => document.getElementById(id);
const km = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 2 : 1)} km`;
const metres = m => `${Math.round(m).toLocaleString(getLocale())} m`;
const clockTime = t => new Date(t).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
const dayName = t => new Date(t).toLocaleDateString(getLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
// A rebuilt position log gets a new route point once ten minutes have passed;
// fixes in between only carry their times along the line.
const STOP_EVERY = 600000;
// Recorded trips are traced on foot (unless shown in another mode).
const TRIP_MODE = 'hike';
// Kept tracks built by older rules (log-trace.js) are traced again from their
// kept legs, without routing: raise this when the rules change.
const TRACE_VERSION = 4;
// (Not more: BRouter's public server turns busy clients away.)
const ROUTE_CONCURRENCY = 2;
const PACE_MODELS = { 'tobler-mod': 'modified Tobler', tobler: 'Tobler', din: 'DIN 33466' };

export function routePlanner({ notice, elevationAt, demTile, tileTemplate, remember, remembered, walking, paces = [], setPace = () => {}, visiblePoint = null, avoided = () => [], problems = () => {},
  renameTrip = null, onSaved = () => {}, tripsChanged = () => {}, onRoute = () => {},
  keptLeg = () => null }) {
  let map = null, worker = null, nextId = 1, generation = 0, hoverMarker = null, lastTap = 0;
  const saved = remembered('route', {});
  let mode = PROFILE[saved.mode] ? saved.mode : 'hike';
  let loop = saved.loop === true;
  // A planned route's points: [lon, lat] or [lon, lat, 1], where 1 means the
  // leg from this point to the next is a straight line (set in Edit).
  const point = (lon, lat, straight = false) => straight ? [lon, lat, 1] : [lon, lat];
  let points = Array.isArray(saved.points) ? saved.points.filter(p => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite)).slice(0, 60).map(p => point(p[0], p[1], p[2] === 1)) : [];
  let markers = [], legs = [], profile = null;
  // The imported track ({ name, segments, recorded }) and its legs with profiles.
  // A track rebuilt from the position log also has `joined` (joined[i]: part i
  // continues part i - 1, no gap between them) and `log: true`.
  const validTrack = t => t && Array.isArray(t.segments) && t.segments.length && t.segments.every(s => Array.isArray(s) && s.length > 1 && s.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) ? t : null;
  let track = validTrack(saved.track), trackLegs = null;
  const routed = () => !!track || points.length > 1;
  // A planned route's name ('' until you give one; a track's is track.name),
  // and the saved route (route-store.js) it was opened from or saved as:
  // its id, when it was saved, and what it was then (signature()), to tell
  // whether it has been changed since.
  let name = typeof saved.name === 'string' ? saved.name : '';
  let savedId = Number.isFinite(saved.saved) ? saved.saved : null, savedAt = Number.isFinite(saved.savedAt) ? saved.savedAt : null, savedSig = typeof saved.savedSig === 'string' ? saved.savedSig : null;
  const signature = () => track ? `${mode}|${track.segments.length}|${track.segments[0][0].slice(0, 2)}|${track.segments.at(-1).at(-1).slice(0, 2)}` : JSON.stringify([mode, loop, points]);
  const keep = () => remember('route', { mode, points, loop, track, name, saved: savedId, savedAt, savedSig });
  const cache = new Map(), pending = new Map();

  // --- Legs ---------------------------------------------------------------------
  function askWorker(message) {
    if (!worker) {
      worker = new Worker(new URL('./route-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { pending.get(data.id)?.(data); pending.delete(data.id); };
      worker.onerror = event => { event.preventDefault?.(); for (const [, done] of pending) done({ error: 'The on-device router stopped', code: 'error' }); pending.clear(); worker = null; };
    }
    const online = navigator.onLine, id = nextId++, template = tileTemplate();
    if (!template) return Promise.reject(Object.assign(new Error('On-device routing needs Terra to be served over HTTPS (or localhost)'), { code: 'no-shell' }));
    return new Promise(resolve => {
      pending.set(id, resolve);
      worker.postMessage({ ...message, id, template, maxTiles: online ? 250 : 600 });
    }).then(data => {
      if (data.error) throw Object.assign(new Error(data.error), { code: data.code });
      return data.result;
    });
  }
  const deviceRoute = (from, to, legMode = mode, avoid = []) => askWorker({ mode: legMode, from, to, avoid })
    .then(({ coords, brunnel, seconds }) => ({ coords, brunnel, seconds, source: 'device' }));
  // The legs of a recorded trip that the trails on the map tell by themselves
  // (trail-match.js), set on its pairs; the others are left to be routed.
  async function matchTrails(pairs, travel) {
    if (travel === 'car') return;
    const rows = [];
    for (const p of pairs) {
      const row = rows.at(-1), before = row?.at(-1);
      if (before && before.b[1] === p.a[1] && before.b[2] === p.a[2]) row.push(p); else rows.push([p]);
    }
    await Promise.all(rows.map(async row => {
      const at = f => [f[1], f[2], f[3], f[0] / 1000];
      try {
        const { legs } = await askWorker({ match: [at(row[0].a), ...row.map(p => at(p.b))], mode: travel, maxKmh: MAX_SPEED[travel] });
        legs.forEach((leg, i) => { if (leg) row[i].leg = { ...leg, length: lineLength(leg.coords), brunnel: null, seconds: null, source: 'match' }; });
      } catch { /* routed instead */ }
    }));
  }
  // BRouter's public server turns requests away when it is busy ("operation
  // killed by thread-priority-watchdog"): those are asked again, twice, before
  // the on-device router (approximate) takes over.
  async function brouter(from, to, legMode = mode, avoid = []) {
    for (let attempt = 0; ; attempt++) {
      try { return await brouterOnce(from, to, legMode, avoid); }
      catch (error) {
        if (!error.busy || attempt >= 2) throw error;
        await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1) + Math.random() * 1000));
      }
    }
  }
  async function brouterOnce(from, to, legMode, avoid) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 25000);
    const fail = (message, busy = false) => Object.assign(new Error(message), { code: 'brouter', busy });
    try {
      const lonlats = [from, to].map(p => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join('|');
      const nogos = avoid.length ? `&nogos=${avoid.map(p => `${p[0].toFixed(6)},${p[1].toFixed(6)},${AVOID_METRES}`).join('|')}` : '';
      const response = await fetch(`${BROUTER}?lonlats=${lonlats}&profile=${PROFILE[legMode]}&alternativeidx=0&format=geojson${nogos}`, { signal: controller.signal });
      const text = await response.text();
      let json = null; try { json = JSON.parse(text); } catch { /* not a route: an error message */ }
      if (!response.ok || !json) {
        const message = text.trim().slice(0, 160) || `BRouter error ${response.status}`;
        throw fail(message, [429, 502, 503, 504].includes(response.status) || /watchdog|busy|too many|overload/i.test(message));
      }
      const feature = json.features?.[0];
      const coords = feature?.geometry?.coordinates;
      if (!coords?.length) throw fail('BRouter returned no route');
      return { coords, brunnel: null, seconds: Number(feature.properties?.['total-time']) || null, source: 'brouter' };
    } finally { clearTimeout(timer); }
  }
  // A phone in the mountains often says it is online when nothing gets through.
  // Once BRouter could not be reached at all, this device routes at once for a
  // while (those legs are asked of BRouter again later, as ever).
  const OUT_FOR = 60000;
  let outUntil = 0;
  const reachable = () => navigator.onLine && Date.now() >= outUntil;
  addEventListener('online', () => { outUntil = 0; });
  const legKey = (a, b, legMode = mode) => `${legMode}|${a[0].toFixed(6)},${a[1].toFixed(6)}|${b[0].toFixed(6)},${b[1].toFixed(6)}`;
  // A planned leg: its line and its elevation profile (a straight one: the
  // line between its points, where the map is wrong or has no path).
  async function computeLeg(from, to, straight = false) {
    const leg = straight ? straightLeg(from, to) : await routeLeg(from, to, mode, avoidedNear(from, to));
    if (leg.error) return leg;
    leg.samples ||= await (leg.profiled ||= legProfile(leg));
    return leg;
  }
  function straightLeg(from, to) {
    const key = `straight|${legKey(from, to)}`;
    if (!cache.has(key)) cache.set(key, { coords: [from, to], brunnel: null, seconds: null, source: 'straight', length: haversine(from, to) });
    return cache.get(key);
  }
  // The places you avoid (corrections.js) that a leg could pass; not one where
  // the leg starts or ends: you chose that point. Only planned legs ask: a
  // recorded trip did go where it went.
  function avoidedNear(from, to) {
    const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], reach = Math.max(5000, haversine(from, to));
    return avoided().filter(p => haversine(p, middle) < reach && haversine(p, from) > AVOID_METRES && haversine(p, to) > AVOID_METRES)
      .sort((a, b) => haversine(a, middle) - haversine(b, middle)).slice(0, 30);
  }
  // The line alone (a rebuilt trip needs no profile per leg: the joined track gets one).
  async function routeLeg(from, to, legMode = mode, avoid = [], close = false) {
    const key = [legKey(from, to, legMode), ...avoid].join('|');
    const cutOff = 'No route without the trails you avoid';
    if (cache.has(key)) return cache.get(key);
    const job = (async () => {
      let leg;
      // A leg saved for offline use comes back as it was: at once while it is
      // recent (a weak signal can take long), later when BRouter does not answer.
      const kept = keptLeg(key);
      if (kept && (!navigator.onLine || kept.fresh)) leg = { ...kept.leg };
      // Two fixes of a trip close together (taken while a route was followed:
      // hundreds): this device finds the short way between them, BRouter
      // is asked only when it cannot.
      if (!leg && close && reachable()) try { leg = { ...await deviceRoute(from, to, legMode, avoid), source: 'near' }; } catch { /* BRouter */ }
      if (leg) { /* known */ }
      else if (reachable()) {
        try { leg = await brouter(from, to, legMode, avoid); }
        catch (online) {
          if (online.code !== 'brouter') outUntil = Date.now() + OUT_FOR;
          try { leg = kept ? { ...kept.leg } : await deviceRoute(from, to, legMode, avoid); }
          catch (device) { if (avoid.length && (device.code === 'no-route' || /restricted area|island/i.test(online.message))) return { error: cutOff };
            return { error: online.code === 'brouter' ? `BRouter: ${online.message}` : device.message }; }
        }
      } else {
        try { leg = kept ? { ...kept.leg } : await deviceRoute(from, to, legMode, avoid); } catch (error) { return { error: avoid.length && error.code === 'no-route' ? cutOff : error.message }; }
      }
      leg.length = lineLength(leg.coords); leg.key = key;
      return leg;
    })();
    cache.set(key, job);
    const result = await job;
    if (result.error) cache.delete(key);
    if (cache.size > 1000) cache.delete(cache.keys().next().value);
    return result;
  }
  // Elevations from the same terrain model as the map (saved or online);
  // BRouter's own elevations fill in where it is unavailable.
  // (A trip's parts are profiled again after every edit: most are the same.)
  const profiles = new Map();
  const profileKey = leg => (leg.brunnel ? 'b' : '') + leg.coords.map(c => `${c[0]},${c[1]}`).join(';');
  async function legProfile(leg) {
    const key = profileKey(leg);
    let samples = profiles.get(key);
    if (samples) return samples;
    samples = await workOutProfile(leg);
    if (samples.every(s => Number.isFinite(s.ele))) { profiles.set(key, samples); if (profiles.size > 200) profiles.delete(profiles.keys().next().value); }
    return samples;
  }
  async function workOutProfile(leg) {
    const step = Math.max(25, leg.length / 2000), samples = resample(leg.coords, step, leg.brunnel);
    const hasZ = Number.isFinite(leg.coords[0][2]);
    for (let i = 0; i < samples.length; i++) {
      const value = await elevationAt(samples[i].lat, samples[i].lon);
      samples[i].ele = Number.isFinite(value) ? value : null;
    }
    if (hasZ && samples.filter(s => s.ele === null).length > samples.length / 4) {
      // Interpolate BRouter's vertex elevations along the line.
      let i = 1, travelled = 0;
      for (const s of samples) {
        while (i < leg.coords.length - 1 && travelled + haversine(leg.coords[i - 1], leg.coords[i]) < s.at) { travelled += haversine(leg.coords[i - 1], leg.coords[i]); i++; }
        const a = leg.coords[i - 1], b = leg.coords[i], d = haversine(a, b), t = d ? Math.min(1, (s.at - travelled) / d) : 0;
        s.ele = a[2] + (b[2] - a[2]) * t;
      }
    }
    return bridgeGaps(samples);
  }

  // --- Computing the whole route ---------------------------------------------------
  async function compute() {
    const run = ++generation;
    keep();
    if (track) {
      // The track's line is fixed: only its profile is worked out, once.
      if (trackLegs) { legs = trackLegs; render(); return; }
      legs = track.segments.map(coords => {
        const leg = { from: coords[0], to: coords.at(-1), coords, source: 'file', length: lineLength(coords) }, samples = profiles.get(profileKey(leg));
        return samples ? { ...leg, samples, pending: false } : { ...leg, pending: true };
      });
      render();
      let drawn = Date.now();
      for (let i = 0; i < legs.length; i++) {
        if (!legs[i].pending) continue;
        const samples = await legProfile(legs[i]);
        if (run !== generation) return;
        legs[i] = { ...legs[i], samples, pending: false };
        // (Drawing everything after each part would take longer than the parts.)
        if (Date.now() - drawn > 400 || !legs.some(l => l.pending)) { render(); drawn = Date.now(); }
      }
      trackLegs = legs;
      return;
    }
    // A loop adds a last leg back to the first point.
    const stops = loop && points.length > 1 ? [...points, points[0]] : points;
    legs = stops.slice(1).map((p, i) => ({ from: [stops[i][0], stops[i][1]], to: [p[0], p[1]], straight: stops[i][2] === 1, pending: true }));
    render();
    for (let i = 0; i < legs.length; i++) {
      const result = await computeLeg(legs[i].from, legs[i].to, legs[i].straight);
      if (run !== generation) return;
      legs[i] = { ...legs[i], ...result, pending: false };
      render();
    }
  }
  // The model's time for a stretch at 100 % pace (cars: BRouter's own time when known).
  function modelSeconds(samples, length, up, down, given = null, model = walking().model) {
    if (mode === 'bike') return cyclingSeconds(samples);
    if (mode === 'car') return given ?? length / (50 / 3.6);
    return model === 'din' ? hikingSeconds(length, up, down) : walkingSeconds(samples, model);
  }
  // Times (s) along a leg's samples at your pace, slower or faster above the snow line.
  function pacedLeg(samples, seconds) {
    const shape = timeShape(samples);
    return mode === 'hike' ? pacedTimes(samples, shape, seconds, walking(), track ? null : snowLine) : pacedTimes(samples, shape, seconds, { pace: 1 });
  }
  // The snow line on a planned hike at its start (snowForecasts, as for the
  // avalanche check), asked for only when you walk differently on snow.
  let snowLine = null, snowFor = '', snowAt = 0, snowGrid = null;
  function checkSnow() {
    const walk = walking(), middle = profile?.samples[profile.samples.length >> 1];
    if (track || mode !== 'hike' || !middle || walk.snowPace === walk.pace) { setSnow(null); return; }
    const key = `${middle.lat.toFixed(1)},${middle.lon.toFixed(1)}`;
    if (key !== snowFor || Date.now() - snowAt > 3 * 3600e3) {
      if (key !== snowFor) snowGrid = null;
      snowFor = key; snowAt = Date.now();
      snowForecasts([middle.lat, middle.lon]).then(grid => { if (snowFor !== key) return; snowGrid = grid ?? snowGrid; if (!grid) snowAt = 0; if (snowGrid) checkSnow(); }, () => {});
    }
    // (Half the way in; past the forecast there is no line.)
    setSnow(snowGrid ? snowLineFrom(snowGrid, weather.start() + profile.seconds * 500) : null);
  }
  function setSnow(next) {
    if (next?.line === snowLine?.line) return;
    snowLine = next; render();
  }
  function totals() {
    const done = legs.filter(l => !l.pending && !l.error);
    if (!legs.length || done.length !== legs.length) return null;
    let offset = 0, seconds = 0, snowy = 0; const samples = [], bounds = [0], times = [0];
    for (const leg of done) {
      const { up, down } = climb(leg.samples.map(s => s.ele));
      const paced = pacedLeg(leg.samples, modelSeconds(leg.samples, leg.length, up, down, leg.seconds)), legSeconds = paced.times.at(-1) || 0;
      snowy += paced.snowy;
      // Each sample's time from the start (t, s): the leg's time spread along
      // it by the gradient.
      leg.samples.forEach((s, k) => samples.push({ ...s, at: s.at + offset, t: seconds + paced.times[k] }));
      seconds += legSeconds;
      offset += leg.length; bounds.push(offset); times.push(seconds);
    }
    const { up, down } = climb(samples.map(s => s.ele));
    // Each route point (a loop ends at point 1 again): where it is, its
    // elevation, and the climb and time so far.
    const climbs = climbAt(samples, bounds), n = bounds.length;
    const stops = bounds.map((at, i) => {
      const s = samples.length ? sampleAt(at, samples) : null, label = i === n - 1 && loop ? 1 : i + 1;
      const end = legs[Math.max(0, i - 1)][i ? 'to' : 'from'];
      // Tracks with times: the clock time at the point.
      const clock = track && Number.isFinite(end[3]) ? end[3] : null;
      return { label, end: i === 0 ? (loop ? 'loop' : 'start') : i === n - 1 ? (loop ? 'loop' : 'end') : '', at, lon: end[0], lat: end[1], ele: s?.ele, seconds: times[i], clock, ...climbs[i] };
    });
    return { length: offset, up, down, seconds, snowy, samples, bounds, stops, lines: done.map(l => l.coords), sources: new Set(done.map(l => l.source)) };
  }

  // --- Drawing ----------------------------------------------------------------------
  function render() {
    drawMarkers();
    // (A planned route's legs carry their number, `stretch`: Edit grabs and taps them.)
    if (!track) stretchLines.clear();
    const features = legs.map((leg, i) => {
      const state = leg.error ? 'error' : leg.pending && !leg.coords ? 'pending' : leg.source === 'straight' ? 'straight' : 'ok';
      const coordinates = state === 'error' || state === 'pending' ? [leg.from, leg.to] : leg.coords.map(c => [c[0], c[1]]);
      if (!track) stretchLines.set(i + 1, { coords: coordinates, state, source: leg.source });
      return { type: 'Feature', properties: track ? { state } : { state, stretch: i + 1, edit: editing ? 1 : 0 }, geometry: { type: 'LineString', coordinates } };
    });
    // Points off the network: a dashed line to where the route starts or ends.
    for (const leg of legs) if (leg.coords && !leg.error) for (const [point, end] of [[leg.from, leg.coords[0]], [leg.to, leg.coords.at(-1)]]) {
      if (haversine(point, end) > 3) features.push({ type: 'Feature', properties: { state: 'gap' }, geometry: { type: 'LineString', coordinates: [point, [end[0], end[1]]] } });
    }
    // Between the parts of a track: where recording stopped and started again.
    if (track) for (let i = 1; i < legs.length; i++) if (!track.joined?.[i]) features.push({ type: 'Feature', properties: { state: 'gap' }, geometry: { type: 'LineString', coordinates: [legs[i - 1].to.slice(0, 2), legs[i].from.slice(0, 2)] } });
    // A rebuilt log: every logged position as a small dot (there are often hundreds).
    if (track?.fixes) features.push({ type: 'Feature', properties: { state: 'fix' }, geometry: { type: 'MultiPoint', coordinates: track.fixes } });
    map?.getSource('route')?.setData({ type: 'FeatureCollection', features: editing && track ? editFeatures() : features });
    // While legs are being routed again, the previous figures stay (dimmed).
    const busy = legs.some(l => l.pending), fresh = totals();
    showBusy(editBusy === 'checking' ? 'Checking the way with BRouter…' : editBusy || (editing && !track && busy) ? 'Updating the track…' : '');
    if (fresh || !busy || !routed()) profile = fresh;
    const failed = legs.map((l, i) => l.error ? `${i + 1}→${i + 2}: ${t(l.error)}.` : '').filter(Boolean);
    $('route-distance').textContent = profile ? km(profile.length) : '–';
    $('route-up').textContent = profile && profile.samples.some(s => Number.isFinite(s.ele)) ? metres(profile.up) : '–';
    $('route-down').textContent = profile && profile.samples.some(s => Number.isFinite(s.ele)) ? metres(profile.down) : '–';
    $('route-time').textContent = profile ? formatDuration(profile.seconds) : '–';
    $('route-sheet').classList.toggle('routing', busy);
    // (The note is put together from separately translated sentences and
    // clauses; render() runs again when the language changes.)
    const walk = walking(), percent = Math.round(walk.pace * 100);
    const model = { 'tobler-mod': 'modified Tobler', tobler: 'Tobler', din: 'DIN 33466' }[walk.model];
    const estimate = t({ hike: profile?.snowy > 0 ? `Walking time: ${model}, pace ${percent} %, ${Math.round(walk.snowPace * 100)} % on snow (above about ${(Math.round(snowLine.line / 50) * 50).toLocaleString(getLocale())} m), without breaks (change in Options).` : walk.pace === 1 ? `Walking time: ${model}, without breaks (change in Options).` : `Walking time: ${model}, pace ${percent} %, without breaks (change in Options).`, bike: 'Riding time for a relaxed touring pace, without breaks.', car: 'Driving time without traffic.' }[mode]);
    let note;
    if (editing && track) note = editNote();
    else if (track) {
      const recorded = Number.isFinite(track.recorded) && track.recorded > 0 ? ` ${t(`Recorded: ${formatDuration(track.recorded)} with breaks.`)}` : '';
      const gaps = track.rides ?? legs.filter((l, i) => i && !track.joined?.[i]).length;
      if (busy) note = t(`Reading the elevations of “${track.name}”…`);
      else if (track.log) {
        const skipped = track.skipped?.length || 0;
        const clauses = [t(`“${track.name}”: the likely ${{ hike: 'walk', bike: 'ride', car: 'drive' }[mode]} between your logged positions`),
          track.guessed ? t(track.guessed === 1 ? 'one stretch drawn straight' : `${track.guessed} stretches drawn straight`) : '',
          gaps ? t(gaps === 1 ? 'one ride left out' : `${gaps} rides left out`) : '',
          skipped ? t(skipped === 1 ? 'one position that does not fit left out (see Edit)' : `${skipped} positions that do not fit left out (see Edit)`) : ''];
        note = `${clauses.filter(Boolean).join(', ')}. ${estimate}${recorded}`;
      } else note = `${t(legs.length > 1 ? `Imported “${track.name}” (${legs.length} parts).` : `Imported “${track.name}”.`)} ${estimate}${recorded}`;
    } else if (points.length < 2) note = t(points.length ? 'Tap the map for the next point.' : 'Tap the map to add points in order. Drag a point to move it; tap it twice to remove it.');
    else if (busy) note = t(`Routing ${legs.filter(l => !l.pending).length + 1} of ${legs.length}…`);
    else if (failed.length) note = `${t('No route for leg')} ${failed.join(' ')}${editing ? ` ${t('Tap a leg to join it with a straight line.')}` : ''}`;
    else {
      const { sources } = profile, straight = legs.filter(l => l.source === 'straight').length;
      const source = t(sources.has('device') ? (sources.has('brouter') ? 'Routed online by BRouter and on this device' : navigator.onLine ? 'Routed on this device from map tiles (approximate)' : 'Routed on this device from saved maps (approximate)') : sources.has('brouter') ? 'Routed online by BRouter' : 'Straight lines between the points');
      const straights = straight && straight < legs.length ? `, ${t(straight === 1 ? 'one leg straight by your choice' : `${straight} legs straight by your choice`)}` : '';
      note = editing ? `${t(planEditNote)} ${source}${straights}.` : `${source}${straights}. ${estimate}`;
    }
    $('route-note').textContent = note;
    $('route-undo').disabled = editing ? !undoStack.length : !!track || !points.length;
    $('route-redo').hidden = !editing; $('route-redo').disabled = !redoStack.length;
    // (Only what applies now, six at most, so that their names fit on a phone
    // in every language: a track has no points to undo and no loop to make,
    // Import is for an empty sheet, Export for an edit that is done.)
    $('route-edit').hidden = !editable(); $('route-loop').hidden = !!track || !routed();
    $('route-undo').hidden = !!track && !editing; $('route-reverse').hidden = !routed() || !!track && editing;
    $('route-edit').setAttribute('aria-pressed', String(editing));
    $('route-edit').title = track ? 'Correct the track: move it, add points, join stretches straight' : 'Change the route: add points along it, join legs straight';
    $('route-edit-tools').hidden = !(editing && track?.trip && !sameWaypoints(track.waypoints, waypointsOf(track.trip.fixes)));
    $('route-import').hidden = !!track || points.length > 0; $('route-gpx').hidden = editing || !routed();
    $('route-clear').disabled = !track && !points.length;
    for (const id of ['route-reverse', 'route-fit']) $(id).disabled = !routed();
    $('route-reverse').disabled ||= editing && !!track;
    $('route-loop').disabled = !!track || points.length < 2;
    $('route-loop').setAttribute('aria-pressed', String(loop));
    $('route-gpx').disabled = !profile;
    $('route-share').hidden = !shareable();
    drawNaming(busy);
    drawStops();
    drawRecord(busy);
    drawProfile();
    // The forecast along the route (reused while the route is unchanged).
    if (!busy) {
      const planned = profile && !track?.log ? profile : null;
      weather.update(planned, mode);
      // The trail problems you noted that it passes (not for a recorded trip: you were there).
      problems($('route-problems'), planned && legs.map(l => l.coords));
      if (demTile && planned && mode !== 'car') avalanche.update(planned); else avalanche.hide();
      checkSnow();
    }
    onRoute(routed() && mode !== 'car');
  }
  // While an edit is worked out: a chip over the map, for the note is often out
  // of sight, and the stretches it changes pulse.
  let pulse = null;
  function showBusy(text) {
    $('route-busy').hidden = !text; $('route-busy-text').textContent = text;
    if (!text) { clearInterval(pulse); pulse = null; return; }
    pulse ??= setInterval(() => { if (map?.getLayer('route-tracing')) map.setPaintProperty('route-tracing', 'line-opacity', map.getPaintProperty('route-tracing', 'line-opacity') === 1 ? .35 : 1); }, 500);
  }
  // What follow-ui.js follows: the whole line, with elevations and times. Not
  // while it is being routed or edited, and not for cars (no traffic rules).
  function followable() {
    if (mode === 'car' || editing || !profile || !legs.length || legs.some(l => l.pending || l.error || !l.coords)) return null;
    return { mode, file: !!track, samples: profile.samples, parts: legs.map((l, i) => ({ coords: l.coords, straight: l.source === 'straight', gap: !!track && i > 0 && !track.joined?.[i] })) };
  }
  // Avalanche terrain on a route being followed (its `parts`), its start passed
  // at `ms`; null when not known, or when the planner shows another route now.
  function risks(parts, ms) {
    if (track?.log || parts.length !== legs.length || !parts.every((p, i) => p.coords === legs[i].coords)) return null;
    return avalanche.risksAt(ms);
  }
  // Elevations and times (s, from its start) along a way, as the route's own.
  async function measure(coords, brunnel = null) {
    const length = lineLength(coords), samples = await legProfile({ coords, length, brunnel }), { up, down } = climb(samples.map(s => s.ele));
    const { times } = pacedLeg(samples, modelSeconds(samples, length, up, down));
    return samples.map((s, k) => ({ ...s, t: times[k] }));
  }
  // What a link to this route holds (share.js): a planned route's points, or a
  // track's line. Never its times, nor the day a trip without a name goes by.
  function shareable() {
    if (!track) return points.length > 1 ? { mode, name, points, loop } : null;
    if (!profile || !legs.length || legs.some(l => l.pending || l.error || !l.coords)) return null;
    const parts = [];
    legs.forEach((l, i) => { if (i && track.joined?.[i]) parts.at(-1).push(...l.coords); else parts.push([...l.coords]); });
    return { mode, name: track.log ? track.custom || '' : track.name, parts };
  }
  $('route-share').onclick = async () => {
    const what = shareable();
    if (!what) return;
    const { url, tolerance } = routeLink(new URL('./', location.href).href, what), metres = Math.round(tolerance);
    const done = await sendLink(url, what.name || 'Terra');
    if (done === 'failed') notice('The link could not be copied.');
    else if (done !== 'cancelled' && metres > 10) notice(done === 'copied' ? `Link copied. Its track is simplified to within ${metres} m: Export sends all of it.` : `The track in the link is simplified to within ${metres} m: Export sends all of it.`);
    else if (done === 'copied') notice('Link copied.');
  };
  // A route from a link, in place of what is shown; returns what open() does.
  function openShared(what) {
    return open({ id: null, mode: what.mode, name: what.name || (what.parts ? 'Imported track' : ''), ...(what.parts ? { track: { segments: what.parts.map(part => part.map(([lon, lat]) => [lon, lat, null, null])) } } : { points: what.points, loop: what.loop }) });
  }
  // What to save for using the route offline: its lines, its routed legs (to
  // find them again as they are), and the places its forecast and its plants
  // and animals are for. Null
  // while it is being routed, and for a recorded trip.
  let offlineOf = null, offlineLine = null;
  function forOffline() {
    if (!profile || track?.log || editing || !legs.length || legs.some(l => l.pending || l.error || !l.coords)) return null;
    // (The same answer while the route is the same.)
    if (offlineOf !== null && offlineOf.length === legs.length && legs.every((l, i) => l.coords === offlineOf[i]) && offlineLine.name === ((track ? track.name : name) || defaultName())) {
      // (Heights can come later than the line.)
      if (!offlineLine.nature.length) offlineLine.nature = naturePlaces(profile.samples);
      return offlineLine;
    }
    offlineOf = legs.map(l => l.coords);
    return offlineLine = {
      name: (track ? track.name : name) || defaultName(), lines: legs.map(l => l.coords.map(c => [c[0], c[1]])),
      legs: legs.filter(l => l.key).map(l => ({ key: l.key, coords: l.coords, brunnel: l.brunnel ?? null, seconds: l.seconds ?? null, source: l.source })),
      forecast: routePoints(profile.samples).map(p => [+p.lat.toFixed(4), +p.lon.toFixed(4)]),
      nature: naturePlaces(profile.samples),
    };
  }
  // --- Name, times, and saving ------------------------------------------------------
  // The name field renames what is shown: a planned route, an imported track or
  // a recorded trip (Track keeps trips' names). Save keeps a planned route or
  // an imported track among the saved routes (a trip is kept already); once
  // saved, a new name is kept at once, other changes when you Save again.
  const nameInput = $('route-name'), saveButton = $('route-save');
  // (In the language of the moment: once saved, it is a name like any other.)
  const defaultName = () => `${t(`${MODE_NAME[mode]} route`)}${profile ? `, ${km(profile.length)}` : ''}`;
  const isSaved = () => savedId != null && savedSig === signature();
  function drawNaming(busy) {
    $('route-naming').hidden = !routed();
    if (document.activeElement !== nameInput) nameInput.value = track ? (track.log ? track.custom || '' : track.name) : name;
    nameInput.placeholder = track?.log ? 'Name this trip' : 'Name this route';
    saveButton.hidden = !!track?.log;
    saveButton.disabled = !profile || busy || isSaved();
    saveButton.textContent = isSaved() ? 'Saved' : 'Save';
    saveButton.title = savedId != null && !isSaved() ? 'Save the changes to this route' : 'Keep this route on this device (Saved routes)';
    const when = whenText();
    $('route-when').hidden = !when || !routed();
    $('route-when').textContent = when;
  }
  // A trip's day, times and duration (Track works them out); an imported
  // track's from its times; when a saved route was saved.
  function whenText() {
    const parts = [];
    if (track?.log) parts.push(track.when || '');
    else if (track) {
      const times = track.segments.flatMap(s => s.map(p => p[3])).filter(Number.isFinite);
      if (times.length > 1 && times.at(-1) > times[0]) {
        const first = times[0], last = times.at(-1), total = (last - first) / 1000, moving = track.recorded;
        parts.push(`${dayName(first)}, ${clockTime(first)}–${new Date(first).toDateString() === new Date(last).toDateString() ? '' : `${dayName(last)}, `}${clockTime(last)} · ${Number.isFinite(moving) && moving > 0 && total - moving >= 60 ? t(`${formatDuration(total)} (${formatDuration(moving)} without pauses)`) : formatDuration(total)}`);
      }
    }
    if (savedId != null && savedAt) parts.push(t(`Saved ${dayName(savedAt)}${isSaved() ? '' : ', changed since'}`));
    // (Each part translated: a trip's `when` was put together when it was opened.)
    return parts.filter(Boolean).join(' · ').split(' · ').map(part => t(part)).join(' · ');
  }
  function rename(value) {
    value = value.trim().slice(0, 80);
    if (track?.log && track.trip) { track.custom = value; track.name = renameTrip ? renameTrip(track.trip.id, value) : value || track.name; }
    else if (track) { if (value) track.name = value; }
    else name = value;
    keep(); render();
    // A saved route takes its new name at once.
    if (savedId != null && !track?.log) {
      const id = savedId, title = (track ? track.name : name) || defaultName();
      loadRoute(id).then(r => r ? saveRoute({ ...r, name: title }) : null).then(onSaved).catch(error => notice(error.message));
    }
  }
  nameInput.addEventListener('change', () => rename(nameInput.value));
  nameInput.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); nameInput.blur(); } });
  saveButton.onclick = () => saveShown();
  async function saveShown() {
    if (!profile || track?.log) return;
    const before = savedId != null ? await loadRoute(savedId).catch(() => null) : null;
    const title = (track ? track.name : name) || defaultName(), now = Date.now();
    const record = {
      id: before ? before.id : now, name: title, mode, created: before?.created ?? now, updated: now,
      ...(track ? { track: { segments: track.segments, joined: track.joined ?? null, recorded: track.recorded ?? null } } : { points, loop }),
      summary: { length: profile.length, up: profile.up, down: profile.down, seconds: profile.seconds },
      lines: overviewLines(legs.filter(l => l.coords && !l.error).map(l => l.coords)),
    };
    try { await saveRoute(record); } catch (error) { notice(error.message); return; }
    if (!track) name = title;
    savedId = record.id; savedAt = now; savedSig = signature(); keep(); render(); onSaved();
    if (!before) { notice(`Saved “${title}” on this device (Saved routes).`); return; }
    // Changing a saved route replaces it, unless you would rather keep both.
    notice(`Saved the changes to “${title}”.`, { label: 'Keep both', run: async () => {
      const copy = { ...record, id: Date.now(), name: `${title} (changed)`, created: Date.now() };
      try { await saveRoute(before); await saveRoute(copy); } catch (error) { notice(error.message); return; }
      if (savedId === record.id) { savedId = copy.id; if (track) track.name = copy.name; else name = copy.name; keep(); render(); }
      onSaved(); notice(`Kept “${before.name}” as it was and saved this one as “${copy.name}”.`);
    } });
  }
  // A saved route (route-store.js record) in place of what is shown. Returns
  // a function that brings back what was shown, when that was not saved.
  function open(record) {
    const undo = restorer();
    dropTrack();
    showMode(record.mode);
    if (record.track) { track = validTrack({ name: record.name, segments: record.track.segments, joined: record.track.joined || undefined, recorded: record.track.recorded ?? undefined }); points = []; loop = false; }
    else { points = record.points.map(p => point(p[0], p[1], p[2] === 1)); loop = record.loop; name = record.name; }
    savedId = record.id; savedAt = record.updated ?? record.created ?? null; savedSig = signature();
    compute(); fit();
    return undo;
  }
  // Brings back what is shown now, once something else has taken its place
  // (null when nothing would be lost: a recorded trip, or a saved route).
  function restorer() {
    if (!routed() || track?.log || isSaved()) return null;
    const before = { mode, points, loop, track, name, savedId, savedAt, savedSig };
    return () => {
      dropTrack(); showMode(before.mode);
      ({ points, loop, track, name, savedId, savedAt, savedSig } = before);
      compute(); fit();
    };
  }
  // "Route here" in the place sheet: a new route between two [lon, lat], in
  // place of any track shown. Returns what open() does.
  function start(from, to) {
    const undo = restorer();
    dropTrack(); points = [point(...from), point(...to)]; loop = false;
    compute(); fit();
    return undo;
  }
  // "Add to route": the place as the planned route's last point (an edit,
  // while it is being edited). False when it is full.
  function extend(to) {
    if (points.length >= 60) { notice('A route can have up to 60 points.'); return false; }
    const next = [...points, point(...to)];
    if (editing) edit({ points: next, loop }); else { points = next; compute(); }
    fit();
    return true;
  }

  // --- What a track with times says about your walking ---------------------------
  const record = $('route-record');
  function drawRecord(busy) {
    const stats = track && profile && !busy ? trackStats(timedStretches(legs.filter(l => !l.error && l.samples), (samples, length, up, down) => modelSeconds(samples, length, up, down)), { mode }) : null;
    record.hidden = !(stats?.moving > 0);
    if (record.hidden) return;
    const rows = [['On the move', formatDuration(stats.moving)], ['Breaks', stats.breaks >= 60 ? formatDuration(stats.breaks) : '–'], ['Speed', `${stats.speed.toFixed(1)} km/h`]];
    if (stats.ascent) rows.push(['Uphill', `${Math.round(stats.ascent / 10) * 10} m/h`]);
    if (stats.descent) rows.push(['Downhill', `${Math.round(stats.descent / 10) * 10} m/h`]);
    if (stats.flat) rows.push(['On the flat', `${stats.flat.toFixed(1)} km/h`]);
    $('record-stats').replaceChildren(...rows.map(([label, value]) => { const div = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; dd.textContent = value; div.append(dt, dd); return div; }));
    const walk = walking(), suggested = mode === 'hike' ? nearestPace(stats.pace, paces) : null, use = $('record-use');
    $('record-pace').hidden = !suggested;
    if (suggested) {
      const outside = stats.pace < paces[0] - .05 || stats.pace > paces.at(-1) + .05;
      $('record-pace-text').textContent = `${t(`Your pace on this track: ${Math.round(stats.pace * 100)} % of ${PACE_MODELS[walk.model]}${outside ? ' (beyond the settings)' : ''}.`)}${track.log ? ` ${t('Breaks between logged positions count as walking.')}` : ''}`;
      // (While your pace is learned there is nothing to set.)
      use.hidden = suggested === walk.pace || walk.learned;
      use.textContent = `Use ${Math.round(suggested * 100)} %`;
      use.onclick = () => { setPace(suggested); notice(`Walking pace set to ${Math.round(suggested * 100)} %.`); };
    }
  }
  // The route points, numbered as in “Points along the route”: those you
  // placed, or where the parts of a track start and end (a rebuilt log: a
  // point every ten minutes). A track's markers cannot be moved.
  function drawMarkers() {
    // (Until the map has loaded there is nothing to put them on: attach() draws again.)
    if (!map) return;
    let all = track ? [track.segments[0][0], ...track.segments.map(s => s.at(-1))].map(p => [p[0], p[1]]) : points;
    // A loop's last point is its first.
    if (track && loop && all.length > 1) all = all.slice(0, -1);
    // While a trip is edited its waypoints are the handles: only its ends keep markers.
    const shown = editing && track && all.length > 2 ? [0, all.length - 1] : all.map((_, i) => i), list = shown.map(i => all[i]);
    while (markers.length > list.length) markers.pop().remove();
    list.forEach((p, i) => {
      let m = markers[i];
      if (!m) {
        const el = document.createElement('button'); el.type = 'button'; el.className = 'route-point';
        m = new maplibregl.Marker({ element: el }).setLngLat(p).addTo(map);
        el.addEventListener('pointerdown', () => { lastTap = Date.now(); });
        el.addEventListener('click', event => {
          event.stopPropagation(); lastTap = Date.now();
          if (!m._dragged && !track) { if (editing) editMenu({ point: markers.indexOf(m) }); else tapPoint(markers.indexOf(m)); }
          m._dragged = false;
        });
        m.on('dragstart', () => { m._dragged = true; closeEditMenu(); });
        m.on('dragend', () => {
          const at = markers.indexOf(m), ll = m.getLngLat(), next = points.slice();
          next[at] = point(ll.lng, ll.lat, points[at][2] === 1); lastTap = Date.now();
          if (editing) edit({ points: next, loop }); else { points = next; compute(); }
          setTimeout(() => { m._dragged = false; }, 0);
        });
        markers[i] = m;
      }
      m.setLngLat([p[0], p[1]]).setDraggable(!track);
      const el = m.getElement(), n = shown[i] + 1, end = i === 0 ? (loop && all.length > 1 ? 'loop' : 'start') : n === all.length && !loop ? 'end' : '';
      el.classList.toggle('fixed', !!track); el.tabIndex = track ? -1 : 0;
      el.textContent = n; el.dataset.end = end;
      // Start and end above the others where they meet.
      el.style.zIndex = end ? 1 : '';
      el.setAttribute('aria-label', track ? `Track point ${n}` : editing ? `Route point ${n}. Tap for options.` : `Route point ${n}. Tap twice to remove.`);
    });
  }
  function tapPoint(i) {
    const el = markers[i]?.getElement(); if (!el) return;
    if (el.dataset.armed) { points.splice(i, 1); markers.splice(i, 1)[0].remove(); compute(); return; }
    el.dataset.armed = '1'; el.textContent = '×';
    notice(`Tap point ${i + 1} again to remove it.`);
    setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; drawMarkers(); } }, 3000);
  }

  // --- Partial figures at each route point (a drop-down under the profile) ---------
  const stopsBox = $('route-stops'), stopList = $('route-stop-list');
  stopsBox.open = remembered('route-stops', false) === true;
  stopsBox.addEventListener('toggle', () => { remember('route-stops', stopsBox.open); if (stopsBox.open) requestAnimationFrame(() => stopsBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); });
  function drawStops() {
    stopsBox.hidden = !profile || !routed();
    if (stopsBox.hidden) { stopList.replaceChildren(); return; }
    const climbed = profile.samples.some(s => Number.isFinite(s.ele)), updown = (up, down) => climbed ? ` ↑${Math.round(up)} ↓${Math.round(down)} m` : '';
    stopList.replaceChildren(...profile.stops.map((p, i) => {
      const prev = profile.stops[i - 1], li = document.createElement('li'), row = document.createElement('button');
      row.type = 'button';
      row.title = `Show point ${p.label} on the map`;
      row.onclick = () => { centerOn([p.lon, p.lat]); drawProfile(p.at); setTimeout(() => drawProfile(), 1500); };
      const badge = document.createElement('span'); badge.className = 'stop-badge'; badge.dataset.end = p.end; badge.textContent = p.label;
      const here = document.createElement('span'); here.className = 'stop-here';
      here.innerHTML = '<b></b><small></small>';
      here.firstChild.textContent = Number.isFinite(p.ele) ? metres(p.ele) : '–';
      // With times (a recorded or rebuilt track): the time you took and the clock.
      const timed = Number.isFinite(p.clock) && Number.isFinite(prev?.clock);
      here.lastChild.textContent = prev ? `+${km(p.at - prev.at)}${updown(p.up - prev.up, p.down - prev.down)} · ${formatDuration(timed ? (p.clock - prev.clock) / 1000 : p.seconds - prev.seconds)}` : 'Start';
      const total = document.createElement('span'); total.className = 'stop-total';
      total.innerHTML = '<b></b><small></small>';
      total.firstChild.textContent = Number.isFinite(p.clock) ? clockTime(p.clock) : prev ? formatDuration(p.seconds) : '';
      total.lastChild.textContent = prev ? `${km(p.at)}${climbed ? ` ↑${Math.round(p.up)} m` : ''}` : '';
      row.append(badge, here, total); li.append(row);
      return li;
    }));
  }

  // --- Profile chart ------------------------------------------------------------------
  const canvas = $('route-profile'), readout = $('route-readout');
  // Avalanche terrain at the time you pass (its score joins the weather's).
  const avalanche = routeAvalanche($('route-avalanche'), {
    demTile, conditions: (at, time) => weather.conditionsAt(at, time),
    // The map's own vector tiles (saved areas first): where the forests are.
    mapTile: async (z, x, y, signal) => {
      const template = tileTemplate(); if (!template) return null;
      const response = await fetch(template.replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal });
      return response.ok && response.headers.get('x-terra-missing') !== '1' ? tileBytes(response) : null;
    },
    onChange: () => { drawProfile(); map?.getSource('route-avalanche')?.setData({ type: 'FeatureCollection', features: avalanche.features() }); },
    onScores: () => weather.refresh(),
    onFocus: s => {
      const lons = s.points.map(p => p.lon), lats = s.points.map(p => p.lat);
      map?.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: padding(), maxZoom: 15.5, duration: 500 });
      drawProfile((s.from + s.to) / 2); setTimeout(() => drawProfile(), 1500);
    },
  });
  const weather = routeWeather($('route-weather'), { onChange: () => drawProfile(), extra: start => avalanche.score(start), onStart: ms => { avalanche.setStart(ms); if (snowGrid) checkSnow(); }, onForecast: () => avalanche.weatherChanged() });
  function chartGeometry() {
    const w = canvas.clientWidth, h = canvas.clientHeight, left = sized(40, 44), right = 8, top = 10, bottom = sized(24, 27);
    const values = profile.samples.map(s => s.ele).filter(Number.isFinite);
    if (!values.length) return null;
    let lo = Math.min(...values), hi = Math.max(...values);
    const span = Math.max(50, hi - lo), stepE = [10, 20, 50, 100, 200, 250, 500, 1000].find(s => span / s <= 3) || 2000;
    lo = Math.floor(lo / stepE) * stepE; hi = Math.max(lo + stepE, Math.ceil(hi / stepE) * stepE);
    const x = d => left + d / profile.length * (w - left - right), y = e => top + (hi - e) / (hi - lo) * (h - top - bottom);
    return { w, h, left, right, top, bottom, lo, hi, stepE, x, y };
  }
  function drawProfile(hoverAt = null) {
    $('route-chart').classList.toggle('empty', !routed()); if (!routed()) $('route-steepest').hidden = true;
    const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const chart = profile && chartGeometry();
    if (hoverAt === null) showSteepest(!!chart);
    if (!chart) { readout.textContent = ''; return; }
    const { x, y, lo, hi, stepE, left, top, bottom } = chart, s = profile.samples;
    // Panel colours from the stylesheet, so the chart follows the map template.
    const css = getComputedStyle(canvas), ink = css.getPropertyValue('--ink').trim() || '#1d2b26', badge = css.getPropertyValue('--field').trim() || '#fff';
    g.font = `600 ${atLeast(10)}px system-ui, sans-serif`; g.fillStyle = css.getPropertyValue('--muted').trim() || '#5d6a63'; g.strokeStyle = css.getPropertyValue('--line').trim() || '#e1e5dc'; g.lineWidth = 1;
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let e = lo; e <= hi + 1e-6; e += stepE) { g.beginPath(); g.moveTo(left, Math.round(y(e)) + .5); g.lineTo(w - chart.right, Math.round(y(e)) + .5); g.stroke(); g.fillText(`${e}`, left - 5, y(e)); }
    const total = profile.length / 1000, stepD = [.5, 1, 2, 5, 10, 20, 50, 100, 200].find(v => total / v <= 5) || 500;
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    for (let d = 0; d <= total + 1e-6; d += stepD) g.fillText(d === 0 ? '0' : `${d} km`.replace('.0 ', ' '), Math.min(w - sized(16, 21), Math.max(left + 6, x(d * 1000))), h - 4);
    // Elevation area.
    const grad = g.createLinearGradient(0, top, 0, h - bottom); grad.addColorStop(0, '#ff6a0055'); grad.addColorStop(1, '#ff6a0010');
    g.beginPath(); let started = false, firstX = 0, lastX = 0;
    for (const p of s) { if (!Number.isFinite(p.ele)) continue; const px = x(p.at), py = y(p.ele); if (!started) { g.moveTo(px, py); firstX = px; started = true; } else g.lineTo(px, py); lastX = px; }
    g.lineTo(lastX, h - bottom); g.lineTo(firstX, h - bottom); g.closePath(); g.fillStyle = grad; g.fill();
    // The line, coloured by how steep the path is there.
    profile.grades ||= s.map((p, i) => i ? gradeClass(gradeAt((s[i - 1].at + p.at) / 2), mode) : 0);
    g.lineWidth = 2.4; g.lineJoin = g.lineCap = 'round';
    for (let i = 1; i < s.length;) {
      const k = profile.grades[i];
      g.beginPath(); started = false; g.strokeStyle = GRADE_COLOURS[k];
      for (i--; ; i++) {
        const p = s[i];
        if (!Number.isFinite(p.ele)) started = false; else if (!started) { g.moveTo(x(p.at), y(p.ele)); started = true; } else g.lineTo(x(p.at), y(p.ele));
        if (i + 1 >= s.length || profile.grades[i + 1] !== k) { i++; break; }
      }
      g.stroke();
    }
    g.lineCap = 'butt';
    // Route points.
    g.setLineDash([2, 3]); g.strokeStyle = ink; g.globalAlpha = .5; g.lineWidth = 1;
    profile.bounds.forEach((d, i) => {
      const px = Math.round(x(d)) + .5;
      if (i > 0 && i < profile.bounds.length - 1 && !track?.log) { g.beginPath(); g.moveTo(px, top); g.lineTo(px, h - bottom); g.stroke(); }
    });
    g.setLineDash([]); g.globalAlpha = 1;
    // Avalanche terrain: a tint behind the profile where it is flagged.
    g.globalAlpha = .2;
    for (let px = left; px < w - chart.right; px += 2) {
      const colour = avalanche.band((px - left) / (w - left - chart.right) * profile.length);
      if (colour) { g.fillStyle = colour; g.fillRect(px, top, 2, h - bottom - top); }
    }
    g.globalAlpha = 1;
    // The weather on the way: a band under the profile, coloured by the
    // conditions when you get there (sun, cloud, rain, storm, dark…).
    for (let px = left; px < w - chart.right; px += 2) {
      const colour = weather.band((px - left) / (w - left - chart.right) * profile.length);
      if (colour) { g.fillStyle = colour; g.fillRect(px, h - bottom + 2, 2, 5); }
    }
    // Numbered badges where the route passes each point (crowded ones unlabelled).
    let lastLabel = -Infinity;
    g.font = `750 ${atLeast(9, 12)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const p of profile.stops) {
      const px = x(p.at), py = Number.isFinite(p.ele) ? y(p.ele) : h - bottom, labelled = px - lastLabel >= sized(15, 19) && (!track?.log || !!p.end);
      if (track?.log && !p.end) { g.beginPath(); g.arc(px, py, 2, 0, 7); g.fillStyle = COLOR; g.fill(); continue; }
      const fill = { start: '#2f8a4f', end: '#c3362d', loop: '#2f8a4f' }[p.end] || badge;
      g.beginPath(); g.arc(px, py, labelled ? sized(7, 9) : 3.5, 0, 7); g.fillStyle = fill; g.fill();
      g.lineWidth = 1.5; g.strokeStyle = p.end ? '#fff' : COLOR; g.stroke();
      if (labelled) { g.fillStyle = p.end ? '#fff' : ink; g.fillText(String(p.label), px, py + .5); lastLabel = px; }
    }
    if (hoverAt !== null) {
      const p = sampleAt(hoverAt), px = x(p.at);
      g.strokeStyle = ink; g.lineWidth = 1; g.beginPath(); g.moveTo(Math.round(px) + .5, top); g.lineTo(Math.round(px) + .5, h - bottom); g.stroke();
      if (Number.isFinite(p.ele)) { g.fillStyle = badge; g.strokeStyle = '#c94f00'; g.lineWidth = 2; g.beginPath(); g.arc(px, y(p.ele), 4, 0, 7); g.fill(); g.stroke(); }
      const grade = gradeAt(p.at);
      readout.textContent = `${km(p.at)}${Number.isFinite(p.ele) ? ` · ${metres(p.ele)}` : ''}${Number.isFinite(grade) ? ` · ${grade > 0 ? '+' : ''}${Math.round(grade)}%` : ''}${weather.readout(p.at)}${avalanche.readout(p.at)}`;
      readout.style.left = `${Math.min(Math.max(px, 60), w - 60)}px`;
    } else readout.textContent = '';
  }
  // Under the chart: the steepest stretches, and what its colours mean.
  function showSteepest(on) {
    const el = $('route-steepest'), span = mode === 'hike' ? 300 : 500;
    el.hidden = !on; if (!on) return;
    const { up, down } = steepest(profile.samples, span), limits = GRADE_LIMITS[mode] || GRADE_LIMITS.bike;
    const one = (arrow, s) => s && `${arrow} ${Math.round(Math.abs(s.grade))} % (km ${(s.at / 1000).toFixed(1)})`, both = [one('↑', up), one('↓', down)].filter(Boolean).join(' · ');
    el.innerHTML = `${both ? `<b>${t(`Steepest over ${span} m:`)} ${both}</b>` : ''}${GRADE_COLOURS.map((c, k) => `<span><i style="background:${c}"></i>${k ? `${limits[k - 1]} %` : `< ${limits[0]} %`}</span>`).join('')}`;
  }
  function sampleAt(at, s = profile.samples) {
    let lo = 0, hi = s.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid].at <= at) lo = mid; else hi = mid; }
    const a = s[lo], b = s[hi], t = b.at > a.at ? Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at))) : 0;
    return { at, lon: a.lon + (b.lon - a.lon) * t, lat: a.lat + (b.lat - a.lat) * t, ele: Number.isFinite(a.ele) && Number.isFinite(b.ele) ? a.ele + (b.ele - a.ele) * t : a.ele ?? b.ele };
  }
  function gradeAt(at) {
    const span = Math.max(100, profile.length / 100), a = sampleAt(Math.max(0, at - span / 2)), b = sampleAt(Math.min(profile.length, at + span / 2));
    return b.at > a.at && Number.isFinite(a.ele) && Number.isFinite(b.ele) ? (b.ele - a.ele) / (b.at - a.at) * 100 : NaN;
  }
  function hover(event) {
    const chart = profile && chartGeometry(); if (!chart) return;
    const r = canvas.getBoundingClientRect(), d = Math.max(0, Math.min(profile.length, (event.clientX - r.left - chart.left) / (r.width - chart.left - chart.right) * profile.length));
    drawProfile(d);
    const p = sampleAt(d);
    if (!hoverMarker) { const el = document.createElement('div'); el.className = 'route-hover'; hoverMarker = new maplibregl.Marker({ element: el }); }
    hoverMarker.setLngLat([p.lon, p.lat]); if (!hoverMarker._map && map) hoverMarker.addTo(map);
  }
  function endHover() { hoverMarker?.remove(); drawProfile(); }
  canvas.addEventListener('pointerdown', hover);
  canvas.addEventListener('pointermove', event => { if (event.pointerType === 'mouse' || event.buttons) hover(event); });
  canvas.addEventListener('pointerleave', endHover);
  canvas.addEventListener('pointerup', event => { if (event.pointerType !== 'mouse') setTimeout(endHover, 1500); });
  canvas.addEventListener('pointercancel', endHover);
  new ResizeObserver(() => drawProfile()).observe(canvas);

  // --- Controls --------------------------------------------------------------------
  function setMode(next) {
    // (A trip's edited stretches were traced for the other mode; a planned
    // route is simply routed again, still in Edit.)
    if (next !== mode && track) stopEditing({ redraw: false });
    // A recorded trip is traced again for the new mode (its edits kept).
    if (next !== mode && track?.log && track.trip) { rebuild({ id: track.trip.id, name: track.name, custom: track.custom, when: track.when, fixes: track.trip.fixes }, { travel: next }); return; }
    // A trip still being rebuilt: traced for the new mode instead.
    if (next !== mode && pendingTrip?.run === generation) { rebuild(pendingTrip.trip, { travel: next }); return; }
    showMode(next);
    compute();
  }
  for (const b of document.querySelectorAll('#route-modes [data-mode]')) b.onclick = () => { if (b.dataset.mode !== mode) setMode(b.dataset.mode); };
  $('route-undo').onclick = () => { if (editing) { undoEdit(); return; } points.pop(); compute(); };
  $('route-redo').onclick = () => { if (editing) redoEdit(); };
  // A loop keeps its start and runs the other way round.
  $('route-reverse').onclick = () => {
    // A reversed track keeps its recorded time but loses its timestamps.
    if (track) {
      const n = track.segments.length, joined = track.joined && track.segments.map((s, i) => i > 0 && !!track.joined[n - i]);
      editBusy = ''; editRun++;
      // (No longer the trip as recorded: it cannot be edited or saved with it.)
      track = { ...track, segments: track.segments.slice().reverse().map(s => s.map(p => [p[0], p[1], p[2], null]).reverse()), joined, trip: null, waypoints: null }; trackLegs = null; compute(); return;
    }
    if (editing) edit({ points: reversed(), loop }); else { points = reversed(); compute(); }
  };
  // The points the other way round, each straight leg still straight.
  // (points[i][2]: the leg from point i to the next, the last one's back to
  // the first in a loop.)
  function reversed() {
    const n = points.length, straight = i => points[i][2] === 1, at = (i, flag) => point(points[i][0], points[i][1], flag);
    if (!loop) return points.map((_, j) => at(n - 1 - j, j < n - 1 && straight(n - 2 - j)));
    return points.map((_, j) => at(j ? n - j : 0, straight(n - j - 1)));
  }
  $('route-loop').onclick = () => { if (editing && !track) edit({ points, loop: !loop }); else { loop = !loop; compute(); } };
  $('route-fit').onclick = () => fit();
  $('route-gpx').onclick = async () => {
    if (!profile) return;
    // Elevation for every track point: the file's own, else the nearest profile sample.
    const elevate = (coords, start) => { let travelled = start; return coords.map((c, i) => { if (i) travelled += haversine(coords[i - 1], c); return Number.isFinite(c[2]) && track ? c[2] : sampleAt(Math.min(profile.length, travelled)).ele; }); };
    let text, fileName;
    if (track) {
      text = gpx({ name: track.name, segments: legs.map((l, i) => ({ coords: l.coords, elevations: elevate(l.coords, profile.bounds[i]), times: l.coords.map(c => c[3]) })) });
      fileName = `${track.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'terra-track'}.gpx`;
    } else {
      const coords = legs.flatMap((l, i) => (i ? l.coords.slice(1) : l.coords).map(c => [c[0], c[1]]));
      text = gpx({ name: name || defaultName(), points, coords, elevations: elevate(coords, 0) });
      fileName = name ? `${name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'terra-route'}.gpx` : `terra-route-${new Date().toISOString().slice(0, 10)}.gpx`;
    }
    const title = track ? track.name : name || defaultName();
    const file = new File([text], fileName, { type: 'application/gpx+xml' });
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ files: [file], title }); return; } catch (error) { if (error.name === 'AbortError') return; } }
    const url = URL.createObjectURL(file), a = document.createElement('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const clear = $('route-clear');
  clear.onclick = () => {
    if (!clear.dataset.armed) { clear.dataset.armed = '1'; clear.lastChild.textContent = 'Again'; setTimeout(() => { delete clear.dataset.armed; clear.lastChild.textContent = 'Clear'; }, 3000); return; }
    delete clear.dataset.armed; clear.lastChild.textContent = 'Clear';
    points = []; loop = false; dropTrack(); compute();
  };
  // (What is shown next is neither named nor saved yet.)
  function dropTrack() { stopEditing({ redraw: false }); editBusy = ''; editRun++; track = null; trackLegs = null; name = ''; savedId = savedAt = savedSig = null; while (markers.length) markers.pop().remove(); }
  // Import: GPX, KML or KMZ files, several at once (parts of one tour, or
  // routes exported from Apple Health). The picker accepts any file, since
  // iOS greys out .gpx files it does not recognise.
  const fileInput = $('route-file');
  $('route-import').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const files = [...fileInput.files]; fileInput.value = '';
    if (!files.length) return;
    const parsed = [], problems = [];
    for (const file of files) {
      try {
        const result = await parseTrackFile(new Uint8Array(await file.arrayBuffer()), file.name);
        if (result.segments.length) parsed.push(result); else problems.push(`${file.name}: ${t('no track in this file')}`);
      } catch (error) { problems.push(`${file.name}: ${t(error.message)}`); }
    }
    const next = buildTrack(parsed);
    if (!next) { notice(t(problems.length ? `Could not import ${problems.join('; ')}.` : 'Could not import these files.')); return; }
    next.recorded = recordedSeconds(next);
    dropTrack(); track = next; points = []; loop = false;
    compute(); fit();
    if (problems.length) notice(t(`Skipped ${problems.join('; ')}.`));
  };
  // The likely track between logged fixes ([time, lon, lat, accuracy, trip, gap]):
  // every pair follows the trails on the map where they tell the way by
  // themselves (matchTrails); the others are routed (two at a time; legs are
  // cached, so a growing live track only routes its newest pair), then joined
  // at the trail points nearest the fixes with short noisy spurs cut
  // (log-trace.js). Pairs too far apart to have walked are left out as rides.
  // `travel`: the mode traced for (a recorded trip is on foot unless shown in another).
  // Fixes that do not fit are left out and the trip routed again without
  // them (fitTrace: the leg skipping such a fix is routed to judge it);
  // `skipped` lists them, `pairs` keep the fixes' own indices (`i`).
  // After an edit, `last` (the trace before it: { list, pairs, skipped, routed })
  // lets only what is around the edit be traced (editWindow). `quick`: with
  // what this device finds by itself, to show something at once; `rough` then
  // says that BRouter may know better.
  async function trace(fixes, { progress = () => {}, current = () => true, travel = mode, last = null, quick = false } = {}) {
    const max = MAX_SPEED[travel], lonLat = e => [e[1], e[2]];
    let rough = false;
    const legOf = async (a, b, close) => {
      if (!quick) return routeLeg(a, b, travel, [], close);
      const known = await Promise.race([cache.get(legKey(a, b, travel)), new Promise(resolve => setTimeout(resolve, 20))]);
      if (known) return known;
      rough = true;
      try { const leg = await deviceRoute(a, b, travel); return { ...leg, length: lineLength(leg.coords) }; } catch (error) { return { error: error.message }; }
    };
    const routeAll = async (pairs, count) => {
      await matchTrails(pairs.filter(p => p.route && !p.leg), travel);
      const todo = pairs.filter(p => p.route && !p.leg);
      let next = 0, done = 0;
      if (count) progress(0, todo.length);
      await Promise.all(Array.from({ length: Math.min(ROUTE_CONCURRENCY, todo.length) }, async () => {
        while (next < todo.length && current()) {
          const pair = todo[next++];
          pair.leg = await legOf(lonLat(pair.a), lonLat(pair.b), pair.seconds < 110 && pair.straight < 250);
          done++; if (count && current()) progress(done, todo.length);
        }
      }));
    };
    const routeOne = async (a, b) => { const pair = { a, b }; await matchTrails([pair], travel); return pair.leg || legOf(lonLat(a), lonLat(b)); };
    const tools = { routeAll, routeOne, current }, around = last && editWindow(last.list, fixes, last.pairs);
    let fitted = null;
    if (last && !around) fitted = { pairs: last.pairs, skipped: last.skipped, routed: last.routed };
    else if (around) {
      const part = await fitTrace(fixes.slice(around.lo, around.hi + around.shift + 1), max, tools);
      if (!part || !current()) return null;
      const joined = joinWindow(last, around, part);
      fitted = joined && { ...joined, routed: [...last.routed, ...part.routed, ...joined.pairs] };
    }
    fitted ||= await fitTrace(fixes, max, tools);
    if (!fitted || !current()) return null;
    const { pairs, skipped, routed } = fitted;
    // failed: legs that could not be routed at all (drawn straight, like guesses).
    // routed: every leg routed, kept with the trip (so a retrace routes none again).
    return { ...assemble(pairs, max, { stopEvery: STOP_EVERY }), failed: pairs.filter(p => p.route && p.leg?.error).length, pairs, skipped, routed, rough };
  }
  // What a kept track holds: its line, and the routed legs (so editing it
  // later routes only the stretches that change).
  const trackParts = result => ({ segments: result.segments, joined: result.joined, guessed: result.guessed + (result.straightened || 0), rides: result.rides, skipped: result.skipped || [] });
  // (Each once: the last one, which is the one the line is made of.)
  const keptLegs = pairs => [...new Map(pairs.filter(p => p.route && p.leg && !p.leg.error).map(p => [`${p.a[1]},${p.a[2]},${p.b[1]},${p.b[2]}`, { from: [p.a[1], p.a[2]], to: [p.b[1], p.b[2]], coords: p.leg.coords, seconds: p.leg.seconds ?? null, source: p.leg.source }])).values()];
  // (Legs the on-device router made, when BRouter did not answer, are asked
  // of BRouter again while online.)
  const approximate = list => navigator.onLine && !!list?.some(l => l.source === 'device');
  function seedLegs(list, legMode) {
    for (const l of list || []) {
      if (l.source === 'device' && navigator.onLine) continue;
      const key = legKey(l.from, l.to, legMode);
      if (!cache.has(key)) cache.set(key, Promise.resolve({ coords: l.coords, brunnel: null, seconds: l.seconds, source: l.source, length: lineLength(l.coords) }));
    }
  }
  // A recorded trip's track ({ id, fixes } → { segments, joined, guessed, rides, waypoints }):
  // the one kept for exactly these fixes (trip-tracks.js; with `waypoints`
  // when it was edited; an edit made while recording goes on with the fixes
  // taken since, extendWaypoints), the one being built (Stop starts building at once;
  // Show then waits for it), or a new build. A build is kept only when every
  // leg was routed: one that failed (no connection, no map tiles) is tried
  // again next time. `dropped`: an edited track was set aside because the
  // trip changed (joined or split) since.
  const building = new Map();
  function tripTrack({ id, fixes }, progress, travel = TRIP_MODE) {
    const key = fixesKey(fixes), name = `${id}|${key}|${travel}`;
    let build = building.get(name);
    if (!build) {
      const listeners = new Set();
      build = { listeners, last: null };
      const tell = (done, all) => { build.last = [done, all]; for (const listener of listeners) listener(done, all); };
      build.job = (async () => {
        const kept = id != null ? await loadTripTrack(id).catch(() => null) : null, same = kept?.key === key;
        // Edited while recording, and the trip has grown since: the edit goes on.
        const grown = !same && kept?.edited ? extendWaypoints(kept, fixes) : null;
        // (A leg is known by its ends: those of a trip whose times were corrected still hold.)
        if (kept && keptMode(kept) === travel) {
          seedLegs(kept.legs, travel);
          if (same && kept.track && kept.version === TRACE_VERSION && !approximate(kept.legs)) return { ...kept.track, waypoints: kept.edited ? kept.waypoints : null };
        }
        // Edited, but for another mode, by older rules, partly routed on the device or grown: the waypoints, traced again.
        const waypoints = same && kept.edited && kept.waypoints?.length > 1 ? kept.waypoints : grown;
        const result = await trace(waypoints ?? fixes, { progress: tell, travel });
        const parts = trackParts(result);
        if (id != null && !result.failed) await saveTripTrack({ id, key, mode: travel, version: TRACE_VERSION, built: Date.now(), ...(waypoints ? { edited: true, waypoints, prior: fixesKey(fixes.slice(0, -1)) } : {}), track: parts, legs: keptLegs(result.routed) }).then(() => tripsChanged(id), () => {});
        return { ...parts, waypoints, dropped: !!kept?.edited && !same && !grown };
      })();
      building.set(name, build);
      const done = () => building.delete(name);
      build.job.then(done, done);
    }
    if (progress) { build.listeners.add(progress); if (build.last) progress(...build.last); }
    return build.job;
  }
  // The mode a kept track was traced for (older ones: whatever the planner was set to).
  const keptMode = kept => PROFILE[kept?.mode] ? kept.mode : TRIP_MODE;
  function showMode(next) {
    mode = next;
    for (const b of document.querySelectorAll('#route-modes [data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === mode));
  }
  // A trip from the position log ({ id, name, fixes }), shown as a track.
  // It is traced on foot, or in the mode it was last shown in (picking
  // another mode while it is shown traces it again for that one).
  // (The trip being rebuilt, until it is shown, with its run.)
  let pendingTrip = null;
  async function rebuild(trip, { travel, edit: change = false } = {}) {
    const { name, fixes } = trip;
    if (fixes.length < 2) { notice('A trip needs at least two logged positions.'); return; }
    const run = ++generation;
    pendingTrip = { trip, run };
    try { await rebuildRun(trip, run, travel); if (change && run + 1 === generation && track?.trip?.id === trip.id) await startEditing(); } finally { if (pendingTrip?.run === run) pendingTrip = null; }
  }
  async function rebuildRun(trip, run, travel) {
    const { name, fixes } = trip;
    dropTrack(); points = []; loop = false; legs = []; profile = null;
    // Busy at once: the note still shows what was there before.
    $('route-sheet').classList.add('routing');
    travel ||= trip.id != null ? keptMode(await loadTripTrack(trip.id).catch(() => null)) : TRIP_MODE;
    if (run !== generation) return;
    showMode(travel); render();
    $('route-sheet').classList.add('routing');
    let result;
    try {
      result = await tripTrack(trip, (done, all) => { if (run === generation) $('route-note').textContent = `Rebuilding the track along the trails and streets: ${done} of ${all}…`; }, travel);
    } catch (error) {
      if (run === generation) { $('route-sheet').classList.remove('routing'); render(); notice(`Could not rebuild this trip: ${error.message}`); }
      return;
    }
    if (run !== generation) return;
    $('route-sheet').classList.remove('routing');
    const { segments, joined, guessed, rides, skipped, waypoints, dropped } = result;
    if (dropped) notice('This trip changed since its track was edited (joined or split): it was rebuilt from the recorded points.');
    // (Rides, and standing still in between: nothing walked either.)
    const walked = segments.some(line => line.some(p => p[0] !== line[0][0] || p[1] !== line[0][1]));
    if (!segments.length || rides && !walked) { notice('These positions are too far apart to have been walked.'); render(); return; }
    const list = waypoints ?? waypointsOf(fixes);
    // trip: what the track is saved under; waypoints: what Edit changes.
    track = { name, custom: trip.custom || '', when: trip.when || '', segments, joined, recorded: (fixes.at(-1)[0] - fixes[0][0]) / 1000, log: true, guessed, rides, skipped: skipped || [], fixes: list.map(e => [e[1], e[2]]),
      trip: trip.id != null ? { id: trip.id, key: fixesKey(fixes), fixes } : null, waypoints: list };
    compute(); fit();
  }

  // --- Editing a rebuilt trip --------------------------------------------------------
  // The waypoints (the recorded fixes, moved or with points added) are what is
  // edited; the line is always traced again from them, routing only the
  // stretches that changed. Dragging the line adds a waypoint there; dragging
  // a waypoint moves it; tapping a stretch can join it straight; tapping a
  // waypoint can remove it. Every edit is saved with the trip at once.
  // A planned route is edited the same way: its points are the waypoints
  // (its numbered markers the handles), each edit routes it again, and
  // Undo / Redo step through the edits ({ points, loop }).
  // `editBase`: the last trace that was finished ({ list, pairs, skipped, routed }).
  let editing = false, editBusy = '', editPairs = [], editBase = null, editLegs = [], editRun = 0, undoStack = [], redoStack = [], editMenuPopup = null, drag = null;
  const stretchLines = new Map();
  // While editing, the line runs this far (px) to the right of the way walked,
  // so that a way walked there and back shows as two, with their arrows.
  const EDIT_SIDE = [[12, 2.5], [15, 7]];
  const editSide = zoom => { const [[z0, a], [z1, b]] = EDIT_SIDE; return a + (b - a) * Math.max(0, Math.min(1, (zoom - z0) / (z1 - z0))); };
  const editable = () => track ? !!(track.log && track.trip && track.waypoints?.length > 1) : points.length > 1;
  const planEditNote = 'Editing: drag the route to add a point there, or drag a point. Tap a leg to join it with a straight line (where the map is wrong) or add a point; tap a point to remove it.';
  const lonLatOf = f => [f[1], f[2]];
  // The eight sides, clockwise from the right of the screen (north up), and the
  // one waypoint i is drawn on: to the right of the way through it.
  const OCTANTS = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)].map(v => +v.toFixed(3)));
  function sideOf(list, i) {
    const k = Math.cos(list[i][2] * Math.PI / 180), unit = (a, b) => { const x = (b[1] - a[1]) * k, y = b[2] - a[2], l = Math.hypot(x, y); return l ? [x / l, y / l] : [0, 0]; };
    const into = i > 0 && !list[i][5] ? unit(list[i - 1], list[i]) : [0, 0], out = i + 1 < list.length && !list[i + 1][5] ? unit(list[i], list[i + 1]) : [0, 0];
    let way = [into[0] + out[0], into[1] + out[1]];
    // (Where you turned back: the side you came on.)
    if (Math.hypot(...way) < .2) way = into[0] || into[1] ? into : out;
    return (Math.round(Math.atan2(way[0], way[1]) / (Math.PI / 4)) + 8) % 8;
  }
  async function startEditing() {
    if (!editable() || editing) return;
    if (!track) { editing = true; undoStack = []; redoStack = []; lowerSheet(); render(); return; }
    const shown = track, kept = await loadTripTrack(track.trip.id).catch(() => null);
    if (track !== shown) return;
    if (kept) seedLegs(kept.legs, keptMode(kept));
    editLegs = kept && keptMode(kept) === mode ? kept.legs || [] : [];
    editing = true; undoStack = []; redoStack = [];
    lowerSheet();
    // The track as it was kept: its legs say how it was traced.
    const skipped = track.skipped || [], pairs = kept?.key === track.trip.key && kept.version === TRACE_VERSION && keptMode(kept) === mode ? pairsFromLegs(track.waypoints, skipped, kept.legs || [], MAX_SPEED[mode]) : null;
    if (pairs) { editRun++; editBusy = ''; editPairs = pairs; editBase = { list: track.waypoints, pairs, skipped, routed: pairs }; render(); return; }
    await retrace(track.waypoints, { save: false });
  }
  // Phones: the sheet goes low, so the route can be worked on (drag its header to change that).
  function lowerSheet() {
    const sheet = $('route-sheet');
    if (matchMedia('(max-width: 759px)').matches && sheet.getBoundingClientRect().height > innerHeight * .36) sheet.style.maxHeight = `${Math.round(innerHeight * .34)}px`;
  }
  function stopEditing({ redraw = true } = {}) {
    if (!editing) return;
    // (A trace still running goes on: it draws and saves the last edit.)
    editing = false; editPairs = []; editBase = null; undoStack = []; redoStack = []; drag = null;
    closeEditMenu(); setPreview(null);
    if (map) map.getCanvas().style.cursor = '';
    if (redraw) render();
  }
  // What an edit changes: a trip's waypoints, or a planned route's points and loop.
  const editState = () => track ? track.waypoints : { points, loop };
  function applyEdit(next) {
    if (track) { retrace(next); return; }
    points = next.points; loop = next.loop; closeEditMenu();
    compute();
  }
  function edit(next) {
    undoStack.push(editState()); redoStack = [];
    if (undoStack.length > 100) undoStack.shift();
    applyEdit(next);
  }
  // Undo and redo step through the edits.
  function undoEdit() { if (undoStack.length) { redoStack.push(editState()); applyEdit(undoStack.pop()); } }
  function redoEdit() { if (redoStack.length) { undoStack.push(editState()); applyEdit(redoStack.pop()); } }
  // A planned route: a point added on leg `i` (from point i to point i + 1,
  // the last one back to point 1 in a loop); on a straight leg both halves stay straight.
  const insertPoint = (i, lon, lat) => { const next = points.slice(); next.splice(i, 0, point(lon, lat, points[i - 1][2] === 1)); return next; };
  const setLegStraight = (i, on) => points.map((p, k) => k === i - 1 ? point(p[0], p[1], on) : p);
  async function retrace(list, { save = true } = {}) {
    const run = ++editRun, shown = track, id = track.trip.id, last = editBase, travel = mode, current = () => run === editRun && track === shown;
    const record = (track, legs, version) => ({ id, key: shown.trip.key, prior: fixesKey(shown.trip.fixes.slice(0, -1)), mode: travel, version, built: Date.now(), edited: true, waypoints: list, track, legs });
    const failed = () => notice('Could not save the edited track on this device.');
    track.waypoints = list; editBusy = 'tracing';
    // At once: what changes is dashed, from point to point, until its way is known.
    const around = last && editWindow(last.list, list, last.pairs, 0);
    if (around) {
      const between = planPairs(list.slice(around.lo, around.hi + around.shift + 1), MAX_SPEED[mode]);
      editPairs = [...last.pairs.filter(p => p.i <= around.lo), ...between.map(p => ({ ...p, i: p.i + around.lo })), ...last.pairs.filter(p => p.i > around.hi).map(p => ({ ...p, i: p.i + around.shift }))];
      track.skipped = [...last.skipped.filter(i => i <= around.lo), ...last.skipped.filter(i => i > around.hi).map(i => i + around.shift)];
    }
    // (The waypoints are saved before anything else: an edit is never lost.)
    const written = save ? saveTripTrack(record(trackParts({ straightened: 0, ...shown }), last ? keptLegs(last.routed) : editLegs, 0)).catch(failed) : null;
    setPreview(null); render();
    const show = result => {
      editPairs = editing ? result.pairs : [];
      const parts = trackParts(result);
      if (parts.segments.length) { Object.assign(track, parts, { fixes: list.map(lonLatOf) }); trackLegs = null; }
      compute();
    };
    let result = last && reachable() ? await trace(list, { current, last, travel, quick: true }) : null;
    if (!current()) return;
    if (result?.rough) { editBusy = 'checking'; show(result); result = null; }
    result ||= await trace(list, { current, last, travel });
    if (!result || !current()) return;
    editBusy = '';
    if (editing) editBase = { list, pairs: result.pairs, skipped: result.skipped, routed: result.routed };
    show(result);
    if (!save) return;
    await written;
    if (run !== editRun) return;
    saveTripTrack(record(trackParts(result), keptLegs(result.routed), TRACE_VERSION))
      .then(() => { tripsChanged(id); if (liveFixes?.[0]?.[4] === track?.trip?.id) live(liveFixes); }, failed);
  }
  // The map's features while editing: every stretch on its own (to be
  // grabbed or tapped) and every waypoint as a handle.
  function editFeatures() {
    const features = [], max = MAX_SPEED[mode];
    stretchLines.clear();
    for (const p of editPairs) {
      if (p.gap || p.stay) continue;
      const a = lonLatOf(p.a), b = lonLatOf(p.b);
      let state = 'ok', coords, why = '';
      if (p.route && (!p.leg || (p.leg.error && editBusy))) { stretchLines.set(p.i, { coords: [a, b], state: 'tracing', why }); features.push({ type: 'Feature', properties: { state: 'tracing', stretch: p.i, edit: 1 }, geometry: { type: 'LineString', coordinates: [a, b] } }); continue; }
      if (p.forced) { state = 'straight'; coords = [a, b]; }
      else if (p.ride) { state = 'ride'; coords = [a, b]; }
      else if (p.leg?.error) { state = 'error'; coords = [a, b]; }
      else if ((why = unbelievable(p, p.leg, max))) { state = 'guess'; coords = [a, b]; }
      else {
        coords = despike(p.leg.coords).map(c => [c[0], c[1]]);
        if (haversine(coords[0], a) > reach(p.a)) coords.unshift(a);
        if (haversine(coords.at(-1), b) > reach(p.b)) coords.push(b);
      }
      stretchLines.set(p.i, { coords, state, why });
      features.push({ type: 'Feature', properties: { state, stretch: p.i, edit: 1 }, geometry: { type: 'LineString', coordinates: coords } });
    }
    const skipped = new Set(track.skipped || []);
    track.waypoints.forEach((f, i) => features.push({ type: 'Feature', properties: { state: 'anchor', point: i, time: timeOf(f), side: sideOf(track.waypoints, i), hand: f[3] === 0 ? 1 : 0, skipped: skipped.has(i) ? 1 : 0 }, geometry: { type: 'Point', coordinates: lonLatOf(f) } }));
    return features;
  }
  function editNote() {
    if (editBusy === 'tracing') return t(`Tracing “${track.name}” again along the trails…`);
    const failed = editPairs.filter(p => p.leg?.error).length;
    const guessed = editPairs.filter(p => !p.forced && !p.ride && !p.leg?.error && p.leg && !believable(p, p.leg, MAX_SPEED[mode])).length;
    const legend = ['Solid: along the trails', 'orange dashes: straight by your choice', guessed ? 'grey dashes: straight because the route found was a long detour or too long for the time taken (tap one to see which)' : '', failed ? 'red: no route found' : '', track.skipped?.length ? 'grey points: positions left out because they do not fit' : ''];
    return `${t(`Editing “${track.name}”: drag the track to add a point there and move it, or drag a point. Tap a stretch to join it with a straight line (where the map is wrong), or a point to remove it.`)} ${legend.filter(Boolean).map(part => t(part)).join('; ')}.`;
  }
  // The dashed lines from the dragged point to its neighbours.
  function setPreview(view) {
    const features = view ? [
      { type: 'Feature', properties: { kind: 'line' }, geometry: { type: 'LineString', coordinates: [view.from, view.at, view.to].filter(Boolean) } },
      { type: 'Feature', properties: { kind: 'point', time: view.time || '' }, geometry: { type: 'Point', coordinates: view.at } },
    ] : [];
    map?.getSource('route-edit')?.setData({ type: 'FeatureCollection', features });
  }
  // What is under the pointer: a waypoint ({ point }) before a stretch
  // ({ stretch, lngLat, fraction }: the nearest place on its line).
  function pick(point) {
    const r = 14, box = [[point.x - r, point.y - r], [point.x + r, point.y + r]], d2 = q => (q.x - point.x) ** 2 + (q.y - point.y) ** 2;
    const side = editSide(map.getZoom()), turned = -map.getBearing() * Math.PI / 180;
    if (track) {
      let best = null;
      track.waypoints.forEach((f, i) => {
        const p = map.project(lonLatOf(f)); if (Math.abs(p.x - point.x) > 40 || Math.abs(p.y - point.y) > 40) return;
        const [x, y] = OCTANTS[sideOf(track.waypoints, i)], d = d2({ x: p.x + side * (x * Math.cos(turned) - y * Math.sin(turned)), y: p.y + side * (x * Math.sin(turned) + y * Math.cos(turned)) });
        if (d <= r * r && (!best || d < best.d)) best = { i, d };
      });
      if (best) return { point: best.i };
    }
    let found = null;
    const stretches = new Set(map.queryRenderedFeatures(box, { layers: ['route-line', 'route-straight', 'route-pending', 'route-tracing'] }).map(f => f.properties.stretch).filter(Number.isInteger));
    for (const i of stretches) {
      const coords = stretchLines.get(i)?.coords; if (!coords || (track && !editableStretch(track.waypoints, i))) continue;
      const screen = coords.map(c => map.project(c));
      let total = 0; const along = [0];
      for (let k = 1; k < screen.length; k++) { total += Math.hypot(screen[k].x - screen[k - 1].x, screen[k].y - screen[k - 1].y); along.push(total); }
      for (let k = 1; k < screen.length; k++) {
        const a = screen[k - 1], b = screen[k], dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
        const t = len ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len)) : 0;
        // (Drawn a little to the right of its way: there and back are told apart by it.)
        const q = { x: a.x + dx * t, y: a.y + dy * t }, l = Math.sqrt(len) || 1, d = d2({ x: q.x - dy / l * side, y: q.y + dx / l * side });
        if (!found || d < found.d) found = { d, stretch: i, at: q, fraction: total ? (along[k - 1] + Math.sqrt(len) * t) / total : .5 };
      }
    }
    if (!found) return null;
    const ll = map.unproject([found.at.x, found.at.y]);
    return { stretch: found.stretch, lngLat: [ll.lng, ll.lat], fraction: found.fraction };
  }
  function neighbours(hit) {
    if (!track) return { from: points[hit.stretch - 1], to: points[hit.stretch % points.length] };
    const list = track.waypoints;
    if (hit.point !== undefined) return { from: editableStretch(list, hit.point) ? lonLatOf(list[hit.point - 1]) : null, to: editableStretch(list, hit.point + 1) ? lonLatOf(list[hit.point + 1]) : null };
    return { from: lonLatOf(list[hit.stretch - 1]), to: lonLatOf(list[hit.stretch]) };
  }
  function onDown(e) {
    const original = e.originalEvent;
    // Only presses on the map itself (not on the menu or a marker).
    if (!editing || $('route-sheet').hidden || original.target !== map.getCanvas()) return;
    if (original.touches?.length > 1 || original.button > 0) { drag = null; return; }
    // (The menu stays through the click that opened it; a press elsewhere
    // closes it, and adds no route point.)
    if (editMenuPopup) { closeEditMenu(); lastTap = Date.now(); }
    const hit = pick(e.point); if (!hit) return;
    e.preventDefault();
    drag = { hit, start: e.point, at: [e.lngLat.lng, e.lngLat.lat], moved: false };
  }
  function onMove(e) {
    if (!editing || !map) return;
    if (!drag) { if (e.type === 'mousemove' && !e.originalEvent.buttons) map.getCanvas().style.cursor = pick(e.point) ? 'grab' : ''; return; }
    if (e.originalEvent.touches?.length > 1) { drag = null; setPreview(null); return; }
    if (!drag.moved && Math.hypot(e.point.x - drag.start.x, e.point.y - drag.start.y) < 6) return;
    if (!drag.moved) { drag.moved = true; closeEditMenu(); map.getCanvas().style.cursor = 'grabbing'; }
    drag.at = [e.lngLat.lng, e.lngLat.lat];
    setPreview({ ...neighbours(drag.hit), at: drag.at, time: track ? timeOf(drag.hit.point !== undefined ? track.waypoints[drag.hit.point] : insertWaypoint(track.waypoints, drag.hit.stretch, ...drag.at, drag.hit.fraction)[drag.hit.stretch]) : '' });
  }
  function onUp() {
    if (!drag) return;
    const { hit, moved, at } = drag; drag = null; lastTap = Date.now();
    if (map) map.getCanvas().style.cursor = '';
    if (!moved) { editMenu(hit); return; }
    if (!track) { if (points.length < 60) edit({ points: insertPoint(hit.stretch, at[0], at[1]), loop }); else notice('A route can have up to 60 points.'); return; }
    const list = track.waypoints;
    if (hit.point !== undefined) edit(moveWaypoint(list, hit.point, at[0], at[1]));
    else edit(insertWaypoint(list, hit.stretch, at[0], at[1], hit.fraction));
  }
  const timeOf = f => clockTime(f[0]);
  function editMenu(hit) {
    if (!track) { planMenu(hit); return; }
    const list = track.waypoints;
    if (hit.point !== undefined) {
      const i = hit.point, f = list[i], end = i === 0 || i === list.length - 1;
      const left = (track.skipped || []).includes(i) ? `Left out (± ${f[3]} m): going through it would mean out and back or a detour, and the route without it passes near it. Drag it where you were to use it.` : '';
      showMenu(lonLatOf(f), `${f[3] === 0 ? 'Point placed by hand' : `Recorded point${f[3] > UNCERTAIN && !left ? ` (± ${f[3]} m)` : ''}`}, ${timeOf(f)}`, left, [
        [end ? 'The start and end stay' : 'Remove this point', () => edit(removeWaypoint(list, i)), end],
      ]);
    } else {
      const i = hit.stretch, straight = list[i - 1][6] === 1, shown = stretchLines.get(i) || {};
      const leg = editPairs.find(p => p.i === i)?.leg;
      const why = { ok: leg?.source === 'device' ? 'Routed on this device (approximate: BRouter did not answer).' : '', straight: 'Straight by your choice.', error: 'No route found: drawn straight.', ride: 'Too fast to have been walked: left out as a ride.',
        guess: shown.why === 'detour' ? 'Drawn straight: the route along the trails is a long detour.' : 'Drawn straight: the route along the trails is longer than you had time to walk.' }[shown.state] || '';
      showMenu(hit.lngLat, `Stretch ${timeOf(list[i - 1])}–${timeOf(list[i])}`, why, [
        ['Add a point here', () => edit(insertWaypoint(list, i, hit.lngLat[0], hit.lngLat[1], hit.fraction))],
        straight ? ['Follow the trails again', () => edit(setStraight(list, i, false))] : ['Join with a straight line', () => edit(setStraight(list, i, true))],
      ]);
    }
  }
  function planMenu(hit) {
    const n = points.length;
    if (hit.point !== undefined) {
      const i = hit.point, p = points[i];
      showMenu([p[0], p[1]], `Point ${i + 1}`, '', [[n > 2 ? 'Remove this point' : 'A route needs two points', () => edit({ points: points.filter((_, k) => k !== i), loop }), n <= 2]]);
      return;
    }
    const i = hit.stretch, straight = points[i - 1][2] === 1, shown = stretchLines.get(i) || {};
    const why = straight ? 'Straight by your choice.' : shown.state === 'error' ? 'No route found.' : shown.source === 'device' ? 'Routed on this device (approximate: BRouter did not answer).' : '';
    showMenu(hit.lngLat, `Leg ${i} → ${i % n + 1}`, why, [
      ['Add a point here', () => edit({ points: insertPoint(i, hit.lngLat[0], hit.lngLat[1]), loop }), n >= 60],
      straight ? ['Follow the trails again', () => edit({ points: setLegStraight(i, false), loop })] : ['Join with a straight line', () => edit({ points: setLegStraight(i, true), loop })],
    ]);
  }
  function showMenu(lngLat, title, detail, items) {
    closeEditMenu();
    const box = document.createElement('div'); box.className = 'edit-menu';
    const head = document.createElement('b'); head.textContent = title; box.append(head);
    if (detail) { const small = document.createElement('small'); small.textContent = detail; box.append(small); }
    for (const [label, run, disabled] of items) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.disabled = !!disabled;
      b.onclick = () => { closeEditMenu(); run(); };
      box.append(b);
    }
    // Taps on the menu are not taps on the map (no route point added).
    for (const type of ['pointerdown', 'mousedown', 'touchstart', 'click']) box.addEventListener(type, event => { event.stopPropagation(); lastTap = Date.now(); });
    editMenuPopup = new maplibregl.Popup({ maxWidth: '260px', className: 'edit-popup', focusAfterOpen: false, closeOnClick: false }).setLngLat(lngLat).setDOMContent(box).addTo(map);
  }
  function closeEditMenu() { editMenuPopup?.remove(); editMenuPopup = null; }
  const sameWaypoints = (a, b) => a.length === b.length && a.every((f, i) => f.every((v, k) => v === b[i][k]));
  $('route-edit').onclick = () => { if (editing) stopEditing(); else startEditing(); };
  $('route-restore').onclick = () => { if (editing && track?.trip) edit(waypointsOf(track.trip.fixes)); };
  // Closing the sheet ends editing (the handles would otherwise stay on the map).
  new MutationObserver(() => { if ($('route-sheet').hidden) stopEditing(); }).observe($('route-sheet'), { attributes: true, attributeFilter: ['hidden'] });
  // The notes, times and weather texts are put together in the language shown.
  onLanguageChange(() => { if (map) render(); });
  // The trip being recorded, drawn live on the map (its own layer, so a
  // planned route stays). Each new fix routes one more pair. Edited while
  // recording (a detour added): the edited waypoints, then the fixes since.
  let liveFixes = null, liveBusy = false;
  async function liveWaypoints(fixes) {
    const kept = await loadTripTrack(fixes[0][4]).catch(() => null);
    if (!kept?.edited) return fixes;
    return (kept.key === fixesKey(fixes) ? kept.waypoints : extendWaypoints(kept, fixes)) ?? fixes;
  }
  async function live(fixes) {
    // (A new list each time, so the same fixes are drawn again after an edit.)
    liveFixes = fixes && fixes.length ? fixes.slice() : null;
    if (liveBusy) return;
    liveBusy = true;
    try {
      while (true) {
        const list = liveFixes;
        let data = EMPTY;
        if (list) {
          const result = list.length > 1 ? await trace(await liveWaypoints(list), { travel: TRIP_MODE }) : { segments: [] };
          if (liveFixes !== list) continue;
          const lines = result?.segments.map(s => s.map(c => [c[0], c[1]])) ?? [];
          data = { type: 'FeatureCollection', features: [
            ...(lines.length ? [{ type: 'Feature', properties: { kind: 'line' }, geometry: { type: 'MultiLineString', coordinates: lines } }] : []),
            { type: 'Feature', properties: { kind: 'fix' }, geometry: { type: 'MultiPoint', coordinates: list.map(e => [e[1], e[2]]) } },
            { type: 'Feature', properties: { kind: 'last' }, geometry: { type: 'Point', coordinates: [list.at(-1)[1], list.at(-1)[2]] } },
          ] };
        }
        map?.getSource('live-track')?.setData(data);
        if (liveFixes === list) break;
      }
    } finally { liveBusy = false; }
  }
  function fit(pad) {
    const all = legs.flatMap(l => l.coords && !l.error ? l.coords : [l.from, l.to]).concat(points);
    if (!all.length || !map) return;
    const lons = all.map(c => c[0]), lats = all.map(c => c[1]);
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: pad || padding(), maxZoom: 15, duration: 500 });
  }
  // A point in the middle of the map the route sheet leaves free, under the
  // grey cross. With 3D terrain MapLibre puts the point as if it were at the
  // elevation of the old centre, so a point higher or lower than that lands
  // off the middle: once there, the map is moved by what is left (unless you
  // have taken over).
  let centering = 0;
  function centerOn(lonLat) {
    if (!map) return;
    const box = map.getContainer(), pad = padding();
    const [x, y] = visiblePoint ? visiblePoint() : [(pad.left + box.clientWidth - pad.right) / 2, (pad.top + box.clientHeight - pad.bottom) / 2], run = ++centering;
    map.easeTo({ center: lonLat, padding: { top: 0, bottom: 0, left: 0, right: 0 }, offset: [x - box.clientWidth / 2, y - box.clientHeight / 2], duration: 500 });
    map.once('moveend', () => {
      if (run !== centering || map.isMoving()) return;
      const p = map.project(lonLat), dx = p.x - x, dy = p.y - y;
      if (Math.hypot(dx, dy) > 3) map.panBy([dx, dy], { duration: 250 });
    });
  }
  // The part of the map not covered by the route sheet.
  function padding() {
    const sheet = $('route-sheet').getBoundingClientRect(), side = !$('route-sheet').hidden && sheet.width < innerWidth * .7;
    // At least 200 px of map stay above a tall sheet (it may still be growing).
    return side ? { top: 50, bottom: 50, left: sheet.right + 40, right: 70 } : { top: 70, bottom: $('route-sheet').hidden ? 90 : Math.max(90, Math.min(innerHeight - sheet.top + 30, innerHeight - 270)), left: 40, right: 70 };
  }

  return {
    attach(m) {
      map = m;
      const beforeId = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
      // The trip being recorded: under the planned route, with a thin dark core
      // over it (below), so that what you have walked shows along the route too.
      map.addSource('live-track', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'live-casing', type: 'line', source: 'live-track', filter: ['==', ['get', 'kind'], 'line'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4, 15, 8], 'line-opacity': .85 } }, beforeId);
      map.addLayer({ id: 'live-line', type: 'line', source: 'live-track', filter: ['==', ['get', 'kind'], 'line'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': LIVE_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 15, 4.5] } }, beforeId);
      const ends = EDIT_SIDE.flatMap(([zoom, px]) => [zoom, ['case', ['==', ['get', 'edit'], 1], px, 0]]), side = { 'line-offset': ['interpolate', ['linear'], ['zoom'], ...ends] };
      if (liveFixes) { const list = liveFixes; liveFixes = null; live(list); }
      map.addSource('route', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', filter: ['==', ['get', 'state'], 'ok'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { ...side, 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 5, 15, ['case', ['==', ['get', 'edit'], 1], 7, 10]], 'line-opacity': .9 } }, beforeId);
      // Avalanche terrain along the route: a wide orange/red halo under the line.
      map.addSource('route-avalanche', { type: 'geojson', data: { type: 'FeatureCollection', features: avalanche.features() } });
      map.addLayer({ id: 'route-avalanche', type: 'line', source: 'route-avalanche', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['match', ['get', 'cls'], 2, CLASS_COLOURS[2], CLASS_COLOURS[1]], 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 9, 15, 18], 'line-opacity': .75 } }, beforeId);
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', filter: ['==', ['get', 'state'], 'ok'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { ...side, 'line-color': COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 15, ['case', ['==', ['get', 'edit'], 1], 4, 6]] } }, beforeId);
      map.addLayer({ id: 'route-fixes', type: 'circle', source: 'route', filter: ['==', ['get', 'state'], 'fix'], minzoom: 13, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, .8, 17, 2.2], 'circle-color': '#7a3000', 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 13, .25, 16, .55] } }, beforeId);
      map.addLayer({ id: 'route-pending', type: 'line', source: 'route', filter: ['match', ['get', 'state'], ['ok', 'fix', 'straight', 'anchor', 'tracing'], false, true], paint: { ...side, 'line-color': ['match', ['get', 'state'], 'error', '#c3362d', 'gap', COLOR, '#5d6a63'], 'line-width': ['match', ['get', 'state'], 'gap', 2, 2.5], 'line-dasharray': [1.5, 1.5] } }, beforeId);
      // Editing a trip: stretches joined straight, the waypoints, and the point being dragged.
      map.addLayer({ id: 'route-straight', type: 'line', source: 'route', filter: ['==', ['get', 'state'], 'straight'], layout: { 'line-cap': 'round' }, paint: { ...side, 'line-color': COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 15, 5], 'line-dasharray': [2, 1.2] } }, beforeId);
      // Stretches an edit has changed, until they are traced; and which way each stretch was walked.
      map.addLayer({ id: 'route-tracing', type: 'line', source: 'route', filter: ['==', ['get', 'state'], 'tracing'], paint: { ...side, 'line-color': COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 15, 5], 'line-dasharray': [1, 1], 'line-opacity': 1, 'line-opacity-transition': { duration: 450 } } }, beforeId);
      map.addLayer({ id: 'route-arrows', type: 'symbol', source: 'route', minzoom: 11, filter: ['all', ['==', ['get', 'edit'], 1], ['match', ['get', 'state'], ['ok', 'straight', 'guess', 'tracing'], true, false]],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 70, 'icon-image': 'route-arrow', 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0,
          'icon-offset': ['interpolate', ['linear'], ['zoom'], ...EDIT_SIDE.flatMap(([zoom, px]) => [zoom, ['literal', [0, px]]])] } });
      // The recorded trip, over the route.
      map.addLayer({ id: 'live-core', type: 'line', source: 'live-track', filter: ['==', ['get', 'kind'], 'line'], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': LIVE_CORE, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.3, 15, 2.8] } }, beforeId);
      map.addLayer({ id: 'live-fixes', type: 'circle', source: 'live-track', filter: ['==', ['get', 'kind'], 'fix'], minzoom: 13, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 1, 17, 2.5], 'circle-color': '#fff', 'circle-stroke-color': LIVE_CORE, 'circle-stroke-width': 1 } }, beforeId);
      map.addLayer({ id: 'live-last', type: 'circle', source: 'live-track', filter: ['==', ['get', 'kind'], 'last'], paint: { 'circle-radius': 5, 'circle-color': LIVE_COLOR, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } }, beforeId);
// (A waypoint sits on the side of its way, like the line: `side`, one of eight on the screen.)
      const sides = (list, last) => ['match', ['get', 'side'], ...list.flatMap((v, k) => [k, v]), last];
      map.addLayer({ id: 'route-handles', type: 'symbol', source: 'route', filter: ['==', ['get', 'state'], 'anchor'], layout: {
        'icon-image': ['case', ['==', ['get', 'hand'], 1], 'handle-hand', ['==', ['get', 'skipped'], 1], 'handle-skipped', 'handle-recorded'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, .6, 16, 1],
        'icon-offset': ['interpolate', ['linear'], ['zoom'], ...EDIT_SIDE.flatMap(([zoom, px]) => [zoom, sides(OCTANTS.map(([x, y]) => ['literal', [x * px, y * px]]), ['literal', [0, 0]])])],
        'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
      // When you were at each point (and so which of two beside each other is which).
      const time = { 'text-field': ['get', 'time'], 'text-font': ['Bold'], 'text-size': 11.5, 'text-anchor': 'left', 'text-offset': [.9, 0] }, halo = { 'text-color': '#7a3000', 'text-halo-color': '#fff', 'text-halo-width': 1.6 };
      map.addLayer({ id: 'route-times', type: 'symbol', source: 'route', minzoom: 13, filter: ['==', ['get', 'state'], 'anchor'], layout: { ...time, 'text-anchor': sides(['left', 'top-left', 'top', 'top-right', 'right', 'bottom-right', 'bottom', 'bottom-left'], 'left'), 'text-radial-offset': 1.55, 'text-padding': 1 }, paint: halo });
      map.addSource('route-edit', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'route-edit-line', type: 'line', source: 'route-edit', filter: ['==', ['get', 'kind'], 'line'], paint: { 'line-color': '#1d2b26', 'line-width': 2, 'line-dasharray': [1.5, 1.5] } });
      map.addLayer({ id: 'route-edit-point', type: 'circle', source: 'route-edit', filter: ['==', ['get', 'kind'], 'point'], paint: { 'circle-radius': 7, 'circle-color': COLOR, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
      map.addLayer({ id: 'route-edit-arrows', type: 'symbol', source: 'route-edit', filter: ['==', ['get', 'kind'], 'line'], layout: { 'symbol-placement': 'line', 'symbol-spacing': 60, 'icon-image': 'route-arrow', 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
      map.addLayer({ id: 'route-edit-time', type: 'symbol', source: 'route-edit', filter: ['==', ['get', 'kind'], 'point'], layout: { ...time, 'text-size': 14, 'text-offset': [0, -1.8], 'text-anchor': 'center', 'text-allow-overlap': true }, paint: halo });
      for (const type of ['mousedown', 'touchstart']) map.on(type, onDown);
      for (const type of ['mousemove', 'touchmove']) map.on(type, onMove);
      for (const type of ['mouseup', 'touchend']) map.on(type, onUp);
      addEventListener('mouseup', onUp);
      map.on('touchcancel', () => { drag = null; setPreview(null); });
      // (A trip being rebuilt meanwhile goes on.)
      if (pendingTrip?.run === generation) showMode(mode); else setMode(mode);
      // A route or trip opened before the map had loaded: show it now.
      if (routed() && !$('route-sheet').hidden) fit();
    },
    add(lngLat) {
      if (Date.now() - lastTap < 400 || (editing && track)) return;
      if (track) { notice('Clear the imported track to plan a route.'); return; }
      if (points.length >= 60) { notice('A route can have up to 60 points.'); return; }
      // (While a planned route is edited, a tap on the map extends it, as an edit.)
      if (editing) { edit({ points: [...points, point(lngLat.lng, lngLat.lat)], loop }); return; }
      points.push(point(lngLat.lng, lngLat.lat)); compute();
    },
    // (The route kept from last time, when the map is still waiting for its tiles.)
    opened() { if (!map && routed() && !legs.length) compute(); else drawProfile(); },
    // (A route kept from last time is worked out when the sheet opens: nothing to show yet.)
    refresh() { if (legs.length || !routed()) render(); },
    followable, risks, openShared, forOffline, measure,
    // Legs the change does not touch come from the cache.
    avoidedChanged() { if (!track && points.length > 1) compute(); else render(); },
    fit,
    hasRoute: () => points.length > 0 || !!track,
    // A planned route is shown, which can take more points (a track cannot).
    extendable: () => !track && points.length > 0,
    start, extend,
    rebuild,
    open,
    // A saved route was removed: what is shown is no longer saved.
    forget(id) { if (savedId === id) { savedId = savedAt = savedSig = null; keep(); render(); } },
    savedId: () => savedId,
    // Builds and keeps a trip's track in the background (when recording stops).
    prepareTrip: trip => trip?.fixes.length > 1 ? tripTrack(trip).then(() => {}, () => {}) : Promise.resolve(),
    live,
    // A recorded hike's stretches for each walking-time model (pace-ui.js), from
    // the track kept for it; false for a ride, null without a track or elevations.
    async measured({ id, fixes }) {
      const kept = await loadTripTrack(id);
      if (kept?.key !== fixesKey(fixes) || !kept.track?.segments?.length) return null;
      if (keptMode(kept) !== 'hike') return false;
      const list = [];
      for (const coords of kept.track.segments) { const leg = { coords, length: lineLength(coords) }; list.push({ ...leg, samples: await legProfile(leg) }); }
      const all = list.flatMap(l => l.samples);
      if (all.filter(s => !Number.isFinite(s.ele)).length > all.length * .05) return null;
      return Object.fromEntries(WALKING_TIMES.map(model => [model, timedStretches(list, (samples, length, up, down) => model === 'din' ? hikingSeconds(length, up, down) : walkingSeconds(samples, model))]));
    },
    // The recorded trip shown, for its photos (trip-photos-ui.js).
    shownTrip: () => track?.log && track.trip ? { id: track.trip.id, fixes: track.trip.fixes, segments: track.segments, editing, mode } : null,
  };
}

// Rain radar for Terra, Aqua and Aer: the last two hours of radar every
// 10 minutes and an extrapolated 90 minutes ahead, as a MapLibre raster layer
// (radarFrames), and with a time bar (radarOverlay). Tiles come from radar-worker.js
// through the radar:// protocol; sources and method are in radar-core.js.
import { PAST, AHEAD, legendGradient, LEGEND_RATES, legendPosition } from './radar-core.js';

export const RADAR_ATTRIBUTION = 'Radar: <a href="https://radar.protezionecivile.it/">Radar-DPC</a> (CC BY-SA 4.0), <a href="https://www.eumetnet.eu/observations/opera-radar-animation/">EUMETNET OPERA</a> (CC BY 4.0)';
const IDS = ['radar-a', 'radar-b'], REFRESH = 5 * 60e3, FRAME_MS = 550, HOLD_MS = 1600, LOAD_MS = 12000;

let worker = null, seq = 0;
const pending = new Map();
function start() {
  return worker ||= Object.assign(new Worker(new URL('./radar-worker.js', import.meta.url), { type: 'module' }), {
    onmessage: ({ data }) => { const p = pending.get(data.id); if (!p) return; pending.delete(data.id); data.error ? p.reject(new Error(data.error)) : p.resolve(data); },
  });
}
// `signal`: the answer is no longer wanted once it aborts.
function call(message, signal) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    start().postMessage({ ...message, id });
    signal?.addEventListener('abort', () => { if (!pending.delete(id)) return; worker.postMessage({ type: 'cancel', tile: id }); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
  });
}
let protocol = false;
function addProtocol(maplibregl) {
  if (protocol) return;
  protocol = true;
  maplibregl.addProtocol('radar', async (params, controller) => ({ data: (await call({ type: 'tile', url: params.url }, controller?.signal)).data }));
}
const frameUrl = f => f.lead ? `radar://f/${f.base}/${f.lead}/{z}/{x}/{y}` : `radar://o/${f.time}/{z}/{x}/{y}`;
const clock = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ICON = { play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>', pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>' };

// The frames on the map, without any controls (Aer has its own).
// `map`: the MapLibre map; `maplibregl`: its module (for the protocol);
// `under`: layers the rain goes below, the first present (else the first
// label layer). `onBusy(on)`: the frames or the shown frame's tiles started or
// stopped loading; `onFrame(frame, index, frames)`: the one shown (frames[PAST]
// is the latest measured); `onStatus(text)`: what is missing, or nothing;
// `onPlaying(on)`.
export function radarFrames(map, maplibregl, { under = [], onBusy = () => {}, onFrame = () => {}, onStatus: say = () => {}, onPlaying = () => {} } = {}) {
  let enabled = false, frames = [], index = PAST, front = 0, shown = [null, null], arriving = null, playing = false, run = 0, token = 0, timer = null, refreshed = 0, fetching = 0, waiting = 0, busy = false;
  const busyNow = () => { const on = enabled && (fetching > 0 || waiting > 0); if (on !== busy) { busy = on; onBusy(on); } };
  const beforeId = () => under.find(id => map.getLayer(id)) || map.getStyle().layers.find(l => l.type === 'symbol')?.id;
  // Added once the style can take them (isStyleLoaded() is also false while
  // any change is pending, so it is simply tried), and again after a new style.
  function ensureLayers() {
    if (!enabled || map.getSource(IDS[0])) return;
    try {
      for (const id of IDS) {
        if (!map.getSource(id)) map.addSource(id, { type: 'raster', tiles: ['radar://o/0/{z}/{x}/{y}'], tileSize: 256, minzoom: 3, maxzoom: 7, bounds: [-45, 25, 70, 80], attribution: RADAR_ATTRIBUTION });
        if (!map.getLayer(id)) map.addLayer({ id, type: 'raster', source: id, layout: { visibility: 'none' }, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, beforeId());
      }
    } catch {
      map.once('idle', ensureLayers);
      return;
    }
    shown = [null, null];
    if (frames.length) show(index);
  }
  function removeLayers() {
    for (const id of IDS) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }
    shown = [null, null];
  }
  // Wait until a source's tiles for the view have loaded (or give up).
  const loaded = id => new Promise(resolve => {
    let done = false;
    const finish = () => { if (done) return; done = true; map.off('sourcedata', check); map.off('idle', finish); clearTimeout(limit); resolve(); };
    const check = e => { if (e.sourceId === id && e.tile && map.isSourceLoaded(id)) finish(); };
    const limit = setTimeout(finish, LOAD_MS);
    map.on('sourcedata', check); map.on('idle', finish);
  });
  // Show a frame: load it in the hidden layer, then swap, so frames never blink.
  async function show(i) {
    index = Math.max(0, Math.min(frames.length - 1, i));
    const f = frames[index], mine = ++token;
    onFrame(f, index, frames);
    if (!f || !map.getSource(IDS[0])) return;
    const url = frameUrl(f);
    if (shown[front] === url) return;
    const back = 1 - front;
    if (shown[back] !== url) {
      shown[back] = url;
      map.getSource(IDS[back]).setTiles([url]);
      map.setLayoutProperty(IDS[back], 'visibility', 'visible');
      arriving = loaded(IDS[back]);
      // Waiting for a frame while playing is the animation's rhythm, not loading.
      const watched = !playing;
      if (watched) { waiting++; busyNow(); }
      try { await arriving; } finally { if (watched) { waiting--; busyNow(); } }
    } else await arriving; // asked for again while on its way
    if (mine !== token || !map.getLayer(IDS[back])) return;
    map.setPaintProperty(IDS[back], 'raster-opacity', 1);
    map.setPaintProperty(IDS[front], 'raster-opacity', 0);
    front = back;
  }
  async function load(force) {
    say(frames.length ? '' : 'Loading the radar…');
    fetching++; busyNow();
    try {
      const { frames: next, status } = await call({ type: 'frames', force });
      refreshed = Date.now();
      if (!next.length) { say(navigator.onLine === false ? 'The radar needs a connection.' : 'The radar is not available right now.'); return; }
      // Keep "latest" on the latest; otherwise the same time if it is still there.
      const keep = frames[index], atLatest = index === PAST;
      frames = next;
      const same = keep && !atLatest ? frames.findIndex(f => f.time === keep.time && !!f.lead === !!keep.lead) : -1;
      say(!status.dpc ? 'Italian radars (DPC) are not available right now.' : !status.opera ? 'European radars (OPERA) are not available right now.' : '');
      await show(same >= 0 ? same : PAST);
      warm();
    } catch {
      say(navigator.onLine === false ? 'The radar needs a connection.' : 'The radar is not available right now.');
    } finally { fetching--; busyNow(); }
  }
  // What comes next is made ready while this is looked at: the rain's motion,
  // which the first forecast would wait for, and when playing the measured
  // frames, in the order they will be shown.
  function warm() {
    if (!enabled || !frames.length) return;
    const order = playing ? [...frames.slice(index + 1), ...frames.slice(0, index + 1)] : [];
    start().postMessage({ type: 'warm', base: frames[PAST].time, times: order.filter(f => !f.lead).map(f => f.time) });
  }
  async function animate() {
    const mine = ++run; // a pause and a new start within one frame leave one loop, not two
    while (playing && mine === run) {
      const next = index >= frames.length - 1 ? 0 : index + 1, started = Date.now();
      await show(next);
      await sleep(Math.max(0, (next === frames.length - 1 || next === PAST ? HOLD_MS : FRAME_MS) - (Date.now() - started)));
    }
  }
  function setPlaying(on) {
    playing = on && frames.length > 0;
    onPlaying(playing);
    if (playing) { warm(); animate(); }
  }
  map.on('styledata', ensureLayers);
  const tick = () => { if (enabled && document.visibilityState === 'visible' && Date.now() - refreshed > REFRESH) load(true); };
  document.addEventListener('visibilitychange', tick);

  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      if (on) {
        addProtocol(maplibregl);
        ensureLayers();
        load(Date.now() - refreshed > REFRESH);
        timer = setInterval(tick, 60e3);
      } else {
        setPlaying(false); clearInterval(timer); token++;
        removeLayers(); busyNow();
      }
    },
    show, setPlaying,
    get enabled() { return enabled; },
    get loading() { return busy; },
    get playing() { return playing; },
    get frames() { return frames; },
  };
}

// The same with a bar (play, slider, time, legend) appended to document.body;
// its styles are in terra.css. Options as above.
export function radarOverlay(map, maplibregl, { under = [], onBusy = () => {} } = {}) {
  const bar = document.createElement('section');
  bar.className = 'radar-bar'; bar.hidden = true; bar.setAttribute('aria-label', 'Rain radar');
  bar.innerHTML = `<div class="radar-controls"><button type="button" class="radar-play" aria-label="Play">${ICON.play}</button>
    <input type="range" class="radar-slider" min="0" max="${PAST + AHEAD}" step="1" value="${PAST}" aria-label="Radar time">
    <output class="radar-time"><b>–</b><span></span></output></div>
    <div class="radar-legend" aria-hidden="true"><i></i>${LEGEND_RATES.map(r => `<span style="left:${(legendPosition(r) * 100).toFixed(1)}%">${r}</span>`).join('')}<em>mm/h</em></div>
    <p class="radar-status" role="status"></p>`;
  document.body.append(bar);
  const $ = sel => bar.querySelector(sel), slider = $('.radar-slider'), play = $('.radar-play');
  $('.radar-legend i').style.background = legendGradient();
  slider.style.setProperty('--now', `${PAST / (PAST + AHEAD) * 100}%`);
  const layer = radarFrames(map, maplibregl, { under, onBusy,
    onStatus: text => { $('.radar-status').textContent = text || ''; },
    onFrame(f, index, frames) {
      $('.radar-time b').textContent = f ? clock(f.time) : '–';
      const ago = f ? Math.round((f.time - frames[PAST].time) / 60e3) : 0;
      $('.radar-time span').textContent = !f ? '' : f.lead ? `forecast +${f.lead} min` : ago ? `${ago} min` : 'latest';
      bar.classList.toggle('forecast', !!f?.lead);
      slider.value = String(index);
    },
    onPlaying(on) { play.innerHTML = on ? ICON.pause : ICON.play; play.setAttribute('aria-label', on ? 'Pause' : 'Play'); },
  });
  play.onclick = () => layer.setPlaying(!layer.playing);
  slider.oninput = () => { layer.setPlaying(false); layer.show(Number(slider.value)); };
  return {
    setEnabled(on) {
      if (on === layer.enabled) return;
      bar.hidden = !on;
      document.body.classList.toggle('radar-on', on);
      layer.setEnabled(on);
    },
    get enabled() { return layer.enabled; },
    get loading() { return layer.loading; },
  };
}

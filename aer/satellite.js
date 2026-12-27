// What Meteosat saw in the last two hours, every 10 minutes: EUMETSAT's
// GeoColour, in natural colours by day; by night high cloud in white and low
// cloud and fog in blue, over a fixed picture of the towns' lights. EUMETView
// slows a client down after some twenty requests, so each moment is one
// picture, somewhat larger than the view, instead of many tiles.
const SERVER = 'https://view.eumetsat.int/geoserver', LAYER = 'rgb_geocolour';
export const STEP = 10 * 60e3, PAST = 12;
const REFRESH = 4 * 60e3, FRAME_MS = 550, HOLD_MS = 1600, LIMIT = 25e3, ID = 'satellite';
// The part of the globe it sees well enough; a pixel of its pictures, in Mercator metres.
const SEEN = [-65, -70, 65, 72], DETAIL = 700, MARGIN = .2, MOST = 2400, R = 6378137;
const mercator = ([lon, lat]) => [R * lon * Math.PI / 180, R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))];
const degrees = ([x, y]) => [x / R * 180 / Math.PI, (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI];
const iso = t => new Date(t).toISOString().replace('.000Z', 'Z');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// The latest picture's time in the layer's capabilities.
export const latestTime = xml => Date.parse(xml.match(/<Dimension name="time" default="([^"]+)"/)?.[1] ?? '');
// The picture for a view [west, south, east, north] `width` pixels wide:
// { box (Mercator metres), W, H }, or null outside what the satellite sees.
export function pictureFor([west, south, east, north], width, ratio = 1) {
  const [a, b] = mercator([west, south]), [c, d] = mercator([east, north]), dx = (c - a) * MARGIN, dy = (d - b) * MARGIN;
  const [l, m] = mercator(SEEN), [n, o] = mercator(SEEN.slice(2)), box = [Math.max(l, a - dx), Math.max(m, b - dy), Math.min(n, c + dx), Math.min(o, d + dy)].map(Math.round);
  const wide = box[2] - box[0], tall = box[3] - box[1];
  if (!(wide > 0 && tall > 0)) return null;
  const pixel = Math.max(DETAIL, (c - a) / width / Math.min(ratio, 2), wide / MOST, tall / MOST);
  return { box, W: Math.max(16, Math.round(wide / pixel)), H: Math.max(16, Math.round(tall / pixel)) };
}
// Whether a picture still does for a view: it covers it, about as finely as a new one would.
export function stillGood(old, view, width, ratio) {
  const next = pictureFor(view, width, ratio);
  if (!old || !next) return !old && !next;
  const [a, b] = mercator(view), [c, d] = mercator(view.slice(2)), [l, m] = mercator(SEEN), [n, o] = mercator(SEEN.slice(2)), B = old.box;
  const covers = B[0] <= Math.max(a, l) + 1 && B[1] <= Math.max(b, m) + 1 && B[2] >= Math.min(c, n) - 1 && B[3] >= Math.min(d, o) - 1;
  const fineness = ((B[2] - B[0]) / old.W) / ((next.box[2] - next.box[0]) / next.W);
  return covers && fineness < 1.5 && fineness > .4;
}
export const pictureUrl = ({ box, W, H }, time) => `${SERVER}/wms?service=WMS&version=1.3.0&request=GetMap&layers=mtg_fd%3A${LAYER}&styles=&format=image%2Fjpeg&crs=EPSG%3A3857&width=${W}&height=${H}&bbox=${box.join()}&time=${iso(time)}`;

// The frames on the map: the interface of ../js/radar.js's radarFrames.
// `before`: the layer they go under.
export function satelliteFrames(map, { before, onFrame, onStatus: say, onPlaying }) {
  let enabled = false, frames = [], index = PAST, playing = false, token = 0, timer = null, refreshed = 0, area = null, stop = new AbortController(), drawn = null, failed = false;
  const kept = new Map(), canvas = document.createElement('canvas'); // time → its picture (a promise of a blob) of `area`
  const view = () => { const b = map.getBounds(); return [[b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getContainer().clientWidth || 1, devicePixelRatio || 1]; };
  async function get(url, signal) {
    const own = new AbortController(), end = () => own.abort(), limit = setTimeout(end, LIMIT);
    signal?.addEventListener('abort', end);
    if (signal?.aborted) end();
    try {
      const response = await fetch(url, { signal: own.signal });
      if (!response.ok) throw new Error(`EUMETView ${response.status}`);
      return await response.blob();
    } finally { clearTimeout(limit); signal?.removeEventListener('abort', end); }
  }
  // Another view may need another picture: the old ones are of no more use.
  function look() {
    const now = view();
    if (stillGood(area, ...now)) return;
    area = pictureFor(...now); kept.clear(); stop.abort(); stop = new AbortController();
  }
  function picture(time) {
    if (!kept.has(time)) {
      const wanted = get(pictureUrl(area, time), stop.signal).then(blob => { if (!/^image/.test(blob.type)) throw new Error('No picture'); return blob; });
      wanted.catch(() => { if (kept.get(time) === wanted) kept.delete(time); });
      kept.set(time, wanted);
    }
    return kept.get(time);
  }
  function put() {
    if (!enabled || !drawn) return;
    const [w, s] = degrees(drawn.box), [e, n] = degrees(drawn.box.slice(2)), coordinates = [[w, n], [e, n], [e, s], [w, s]], source = map.getSource(ID);
    // A canvas source takes its canvas again when played.
    if (source) { source.setCoordinates(coordinates); source.play(); source.pause(); return; }
    // Tried until the style can take it (as the radar's layers).
    try {
      map.addSource(ID, { type: 'canvas', canvas, animate: false, coordinates });
      map.addLayer({ id: ID, type: 'raster', source: ID, paint: { 'raster-fade-duration': 0 } }, before);
    } catch { map.once('idle', put); }
  }
  const restore = () => { if (!map.getSource(ID)) put(); };
  const remove = () => { drawn = null; if (map.getLayer(ID)) map.removeLayer(ID); if (map.getSource(ID)) map.removeSource(ID); };
  const trouble = () => { failed = true; say(navigator.onLine === false ? 'The map needs a connection' : 'The satellite pictures are not available right now.'); };
  async function show(i) {
    index = Math.max(0, Math.min(frames.length - 1, i));
    const mine = ++token, frame = frames[index];
    if (!frame) return;
    onFrame(frame, index, frames);
    look();
    if (!area) { remove(); say('The satellite does not see this place.'); return; }
    if (drawn?.time === frame.time && drawn.area === area) return;
    const of = area;
    try {
      const image = await createImageBitmap(await picture(frame.time));
      if (mine !== token || !enabled) { image.close(); return; }
      canvas.width = image.width; canvas.height = image.height;
      canvas.getContext('2d').drawImage(image, 0, 0); image.close();
      drawn = { time: frame.time, area: of, box: of.box };
      put(); failed = false; say('');
    } catch { if (mine === token && enabled) trouble(); }
  }
  async function load() {
    if (!frames.length) say('Loading the satellite pictures…');
    refreshed = Date.now();
    try {
      const latest = latestTime(await (await get(`${SERVER}/mtg_fd/${LAYER}/ows?service=WMS&version=1.3.0&request=GetCapabilities`)).text());
      if (!latest) throw new Error('No times');
      if (!enabled) return;
      // The latest stays the latest; otherwise the same time, if it is still there.
      const keep = index === PAST ? null : frames[index]?.time;
      frames = Array.from({ length: PAST + 1 }, (_, i) => ({ time: latest + (i - PAST) * STEP }));
      for (const time of kept.keys()) if (time < frames[0].time) kept.delete(time);
      const same = frames.findIndex(f => f.time === keep);
      await show(same >= 0 ? same : PAST);
    } catch { if (enabled) trouble(); }
  }
  async function animate() {
    while (playing) {
      const next = index >= frames.length - 1 ? 0 : index + 1, started = Date.now();
      // The two after it come meanwhile.
      const shown = show(next);
      if (area) for (const f of frames.slice(next + 1, next + 3)) picture(f.time).catch(() => {});
      await shown;
      if (failed) { setPlaying(false); return; }
      await sleep(Math.max(0, (next === frames.length - 1 ? HOLD_MS : FRAME_MS) - (Date.now() - started)));
    }
  }
  function setPlaying(on) {
    const was = playing;
    playing = on && frames.length > 0;
    onPlaying(playing);
    if (playing && !was) animate();
  }
  const moved = () => { if (frames.length) show(index); };
  const tick = () => { if (enabled && document.visibilityState === 'visible' && Date.now() - refreshed > (failed ? 45e3 : REFRESH)) load(); };
  document.addEventListener('visibilitychange', tick);
  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      if (on) {
        map.on('moveend', moved); map.on('styledata', restore);
        if (frames.length) show(index);
        if (!frames.length || Date.now() - refreshed > REFRESH) load();
        timer = setInterval(tick, 60e3);
      } else {
        setPlaying(false); clearInterval(timer); token++;
        map.off('moveend', moved); map.off('styledata', restore);
        stop.abort(); stop = new AbortController(); kept.clear(); area = null; remove();
      }
    },
    show, setPlaying,
    get playing() { return playing; },
    get frames() { return frames; },
  };
}

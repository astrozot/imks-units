// Lightning over the radar and the satellite: crosses where Meteosat saw a
// flash, red in the ten minutes before the time shown and orange in the twenty
// before those, so that a storm leaves a trail when played. Terra's lattice
// and crosses (../terra/weather-layers.js), with a picture for every ten
// minutes. EUMETView merges a list of times, but of an interval gives only
// the first; and for a time it has not yet it gives the latest it has.
import { crossLattice, crossFeatures, crossImage, imagePixels, LIGHTNING_COLORS } from '../terra/weather-layers.js';

const MINUTE = 60e3, SLOT = 10 * MINUTE, EVERY = 5 * MINUTE, LATE = 15 * MINUTE, SUB = 3, MARGIN = .2, ID = 'lightning';
const iso = t => new Date(t).toISOString().replace('.000Z', 'Z');
// The ends of the three ten minutes for a time, the latest first.
export function slotsFor(time, now = Date.now()) {
  const to = Math.floor(Math.min(time, now - LATE) / EVERY) * EVERY;
  return [to, to - SLOT, to - 2 * SLOT];
}
export const slotUrl = (l, to) => `https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.3.0&request=GetMap&layers=mtg_fd%3Ali_afa&styles=&format=image%2Fpng&transparent=true&crs=EPSG%3A3857&width=${l.cols * SUB}&height=${l.rows * SUB}&bbox=${[l.minx, l.miny, l.maxx, l.maxy].map(v => v.toFixed(1)).join()}&time=${iso(to - EVERY)},${iso(to)}`;
const either = (a, b) => { const out = a.slice(); for (let i = 3; i < out.length; i += 4) out[i] = Math.max(a[i], b[i]); return out; };
export const crossSign = kind => `<svg viewBox="0 0 11 11" aria-hidden="true"><path d="m2.500 2.500 6 6m0-6-6 6" style="stroke:#280e00;stroke-width:4.200"/><path d="m2.500 2.500 6 6m0-6-6 6" style="stroke:rgb(${LIGHTNING_COLORS[kind][0]});stroke-width:2"/></svg>`;

// `before`: the layer they go under; onChange(): shown, or failed.
export function createLightning({ map, before, onChange }) {
  const kept = new Map(), empty = { type: 'FeatureCollection', features: [] };
  let time = null, area = null, stop = new AbortController(), token = 0, data = empty, state = '';
  const say = next => { if (next !== state) { state = next; onChange(); } };
  function put() {
    if (time === null) return;
    if (map.getSource(ID)) { map.getSource(ID).setData(data); return; }
    // Tried until the style can take it (as the radar's layers).
    try {
      for (const kind of ['hour', 'recent']) if (!map.hasImage(`cross-${kind}`)) { const { image, ratio } = crossImage(LIGHTNING_COLORS[kind][0]); map.addImage(`cross-${kind}`, image, { pixelRatio: ratio }); }
      map.addSource(ID, { type: 'geojson', data });
      map.addLayer({ id: ID, type: 'symbol', source: ID, layout: { 'icon-image': ['concat', 'cross-', ['get', 'kind']], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'rank'] } }, before);
    } catch { map.once('idle', put); }
  }
  // The lattice reaches past the view, so that small moves need no new pictures.
  function look() {
    const b = map.getBounds(), [w, s, e, n] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom = Math.floor(map.getZoom());
    if (area && area.zoom === zoom && area.west <= w && area.south <= s && area.east >= e && area.north >= n) return;
    const dx = (e - w) * MARGIN, dy = (n - s) * MARGIN, box = [w - dx, Math.max(-85, s - dy), e + dx, Math.min(85, n + dy)];
    area = { zoom, west: box[0], south: box[1], east: box[2], north: box[3], lattice: crossLattice(box, zoom, { max: 260 }) };
    kept.clear(); stop.abort(); stop = new AbortController();
  }
  function flashes(to) {
    if (!kept.has(to)) {
      const wanted = imagePixels(slotUrl(area.lattice, to), stop.signal);
      wanted.catch(() => { if (kept.get(to) === wanted) kept.delete(to); });
      kept.set(to, wanted);
    }
    return kept.get(to);
  }
  async function update() {
    const mine = ++token, { lng, lat } = map.getCenter();
    if (time === null) return;
    if (Math.abs(lng) > 70 || Math.abs(lat) > 70) { data = empty; put(); say('unseen'); return; }
    look();
    const { lattice } = area;
    try {
      const [recent, one, two] = await Promise.all(slotsFor(time).map(flashes));
      if (mine !== token) return;
      for (const to of kept.keys()) if (to < time - 3 * 36e5) kept.delete(to);
      data = crossFeatures(lattice, either(one, two), recent, SUB); put(); say('shown');
    } catch { if (mine === token) { data = empty; put(); say('failed'); } }
  }
  map.on('moveend', () => { if (time !== null) update(); });
  // Said while the map draws, when a layer of symbols added at once would be
  // placed before it is ready: just after, then.
  const restore = () => { if (time !== null && !map.getSource(ID)) put(); };
  map.on('styledata', () => queueMicrotask(restore));
  return {
    // The lightning of a time, or none (null) while the layer stays.
    show(next) {
      if (next === null) { time = null; token++; data = empty; state = ''; map.getSource(ID)?.setData(empty); return; }
      if (next === time && state !== 'failed' && slotsFor(next).every(to => kept.has(to))) return;
      time = next; update();
    },
    off() {
      this.show(null); stop.abort(); stop = new AbortController(); kept.clear(); area = null;
      if (map.getLayer(ID)) map.removeLayer(ID);
      if (map.getSource(ID)) map.removeSource(ID);
    },
    get state() { return state; },
  };
}

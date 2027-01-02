// Any number of weather maps on a MapLibre map, one over the other: of any variable of any model of Open-Meteo's open
// data, at one time, as colours, lines, arrows or wind in motion, or several of these.
//
//   const stack = weatherStack(map, { under: 'relief', over: 'villages' });
//   stack.show([{ id: 'a', model: 'ecmwf_ifs', variable: 'temperature_2m', as: ['colors'] }, { id: 'b', model: 'ecmwf_ifs', variable: 'pressure_msl', as: ['lines'] }], time);
//
// The colours of each lie in the order given, lines and arrows over all of them: the map's layers they go under are `under` and `over`.
// `inks()`: { text, halo, drift } of the lines, their edge and the moving wind; `scaleOf(info)`: the colours of a variable
// (describe in omcatalog.js), or null for its own there; `unitOf(info)`: { to(value) } for the numbers on the lines.
import { omWeather, latticeFor, latticeKey } from '../js/omweather.js';
import { describe, autoScale, modelsOf } from '../js/omcatalog.js';
import { workerFields, plainView } from '../terra/live-pack.js';
import { windFlow, fieldAt } from '../terra/wind-flow.js';
import { contourFeatures } from './pressure.js';
import { rasterLayer } from './raster.js';

const HOUR = 3600e3, ROOM = 96e6, INKS = { text: '#1c2430', halo: '#ffffff', drift: 'rgba(28,36,48,.62)' };
export const viewOf = map => { const c = map.getCenter(), b = map.getBounds(); return { centre: [c.lat, c.lng], bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom: map.getZoom() }; };
// The time of a run that stands for `time`: the nearest, when it is not further than the steps there are (or an hour).
export function nearestTime(times, time) {
  let i = times.findIndex(t => t >= time); if (i < 0) i = times.length - 1; if (i > 0 && time - times[i - 1] < times[i] - time) i--;
  const gap = Math.max(HOUR, (times[i + 1] ?? times[i]) - times[i], times[i] - (times[i - 1] ?? times[i])); return Math.abs(times[i] - time) <= gap / 2 + 1 ? times[i] : null;
}
// Arrows `cell` pixels apart, as points with their direction (from, degrees) and speed.
function arrowsOf(map, field, cell = 44) {
  const { clientWidth: w, clientHeight: h } = map.getCanvas(), step = 512 * 2 ** (Math.round(map.getZoom() * 2) / 2), d = cell / step, o = map.unproject([0, 0]), e = map.unproject([w, h]), features = [];
  const y = lat => .5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / 2 / Math.PI, lat = v => (Math.atan(Math.exp((.5 - v) * 2 * Math.PI)) - Math.PI / 4) * 360 / Math.PI;
  for (let j = Math.ceil(y(o.lat) / d); j * d < y(e.lat); j++) for (let i = Math.ceil((o.lng / 360 + .5) / d); i * d < e.lng / 360 + .5; i++) {
    const lon = ((i + (j & 1) / 2) * d - .5) * 360, wind = fieldAt(field, lon, lat(j * d)) ?? fieldAt(field, lon + 360, lat(j * d)) ?? fieldAt(field, lon - 360, lat(j * d));
    if (wind && Math.hypot(...wind) > .5) features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat(j * d)] }, properties: { turn: Math.atan2(wind[0], wind[1]) * 180 / Math.PI, speed: Math.hypot(...wind) } });
  }
  return { type: 'FeatureCollection', features };
}
// `onState(id, { state: 'loading' | 'shown' | 'empty' | 'failed', … })`: what there is of each map.
export function weatherStack(map, { weather = omWeather(), make = workerFields(), under = null, over = null, inks = () => INKS, scaleOf = () => null, unitOf = () => ({ to: v => v }), onState = () => {}, onRest = () => {} } = {}) {
  const maps = new Map(); let wanted = [], time = Date.now(), moving = null, order = '';
  const place = name => name && map.getLayer(name) ? name : undefined, below = () => place(under), above = () => place(over), outlines = new Map();
  const outline = (model, variable) => { if (!outlines.has(model)) { const made = make({ outline: model, variable }).then(([o]) => o); outlines.set(model, made); made.catch(() => outlines.delete(model)); } return outlines.get(model); };
  // The fields of the last times, so that going back or round and round asks for nothing again.
  const kept = new Map();
  function planesOf(key, from, { info, variable, lattice }) {
    let field = kept.get(key); if (field && !field.ctl.signal.aborted) { kept.delete(key); kept.set(key, field); return field; }
    const ctl = new AbortController(); field = { ctl, promise: make({ from, lattice, ...(info.kind === 'wind' ? { wind: variable.replace(/^wind_(speed|direction|u_component|v_component)_/, '') } : { variable }), signal: ctl.signal }) };
    field.promise.then(() => { field.done = true; }, () => { if (kept.get(key) === field) kept.delete(key); }); kept.set(key, field);
    let size = 0; for (const [k, f] of [...kept].reverse()) { size += f.size ??= f === field ? lattice.nx * lattice.ny * (info.kind === 'wind' ? 8 : 4) : 0; if (size > ROOM && f.done) kept.delete(k); }
    return field;
  }
  const runsAt = (spec, at) => Promise.all(modelsOf(spec.model).map(async model => { try { const meta = spec.run ? await weather.run(model, spec.run) : await weather.latest(model), time = nearestTime(meta.times, at); return time === null ? null : { model, run: meta.run, time }; } catch (error) { return { error }; } }));
  const ids = id => ({ raster: `weather-${id}`, lines: `weather-${id}-lines`, edge: `weather-${id}-edge`, names: `weather-${id}-names`, arrows: `weather-${id}-arrows` });
  const drop = (...all) => { for (const id of all) if (map.getLayer(id)) map.removeLayer(id); for (const id of all) if (map.getSource(id)) map.removeSource(id); };
  function forget(one) { const n = ids(one.id); one.round++; one.key = null; one.gone = true; one.ctl?.abort(); drop(n.names, n.lines, n.edge, n.arrows, n.raster); if (map.getSource(n.lines)) map.removeSource(n.lines); maps.delete(one.id); }
  function ready() { return map.isStyleLoaded() || map.getStyle()?.layers?.length; }
  function draw(one) {
    const { got, spec } = one, n = ids(one.id); if (!got || one.gone || !ready()) return;
    const as = spec.as ?? ['colors'], { lattice, values, scale } = got, ink = inks();
    if (as.includes('colors')) {
      if (!map.getLayer(n.raster)) { one.raster = rasterLayer(n.raster); map.addLayer(one.raster, below()); order = ''; }
      const ours = spec.scale ? null : scaleOf(got.info); one.raster.set({ lattice, values, scale: ours ?? scale }); one.raster.fade(spec.opacity ?? (ours ? 1 : .8));
    } else drop(n.raster);
    if (as.includes('lines')) {
      const { to } = unitOf(got.info), same = to(1) === 1 && to(2) === 2, shownAs = same ? values : values.map(to), fixed = same ? got.info.lines : null, steps = fixed ? [fixed, fixed * 2, fixed * 5] : niceSteps(to(got.low), to(got.high)), field = { grid: lattice, planes: [shownAs] };
      const { data, step } = contourFeatures(field, { steps, text: v => String(+v.toFixed(6)).replace('-', '−') }, viewOf(map)), there = map.getSource(n.lines);
      got.step = data.features.length ? step : null;
      if (there) there.setData(data); else {
        map.addSource(n.lines, { type: 'geojson', data });
        map.addLayer({ id: n.edge, type: 'line', source: n.lines, paint: { 'line-color': ink.halo, 'line-width': ['case', ['get', 'main'], 3.2, 2.4], 'line-opacity': .6 } }, above());
        map.addLayer({ id: n.lines, type: 'line', source: n.lines, paint: { 'line-color': ink.text, 'line-width': ['case', ['get', 'main'], 1.4, .8], 'line-opacity': .85 } }, above());
        map.addLayer({ id: n.names, type: 'symbol', source: n.lines, layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'text'], 'text-font': ['Regular'], 'text-size': 11, 'text-padding': 6 }, paint: { 'text-color': ink.text, 'text-halo-color': ink.halo, 'text-halo-width': 1.8 } });
      }
    } else { drop(n.names, n.edge, n.lines); if (map.getSource(n.lines)) map.removeSource(n.lines); }
    if (as.includes('arrows') && got.wind) {
      const data = arrowsOf(map, got.wind), there = map.getSource(n.arrows); if (there) there.setData(data); else {
        if (!map.hasImage('weather-arrow')) { const c = Object.assign(document.createElement('canvas'), { width: 48, height: 48 }), g = c.getContext('2d'); g.lineCap = g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = ink.text; g.beginPath(); g.moveTo(24, 43); g.lineTo(24, 6); g.moveTo(14, 17); g.lineTo(24, 6); g.lineTo(34, 17); g.stroke(); map.addImage('weather-arrow', g.getImageData(0, 0, 48, 48), { pixelRatio: 2 }); }
        map.addSource(n.arrows, { type: 'geojson', data });
        map.addLayer({ id: n.arrows, type: 'symbol', source: n.arrows, layout: { 'icon-image': 'weather-arrow', 'icon-rotate': ['get', 'turn'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': ['interpolate', ['linear'], ['get', 'speed'], 0, .45, 20, .8, 60, 1.35] }, paint: { 'icon-opacity': ['interpolate', ['linear'], ['get', 'speed'], 2, .3, 25, 1] } }, above());
      }
    } else drop(n.arrows);
    arrange();
  }
  const niceSteps = (low, high) => { const raw = (high - low) / 40 || 1, power = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10, 20, 50, 100].map(k => k * power); };
  // One wind moves, of the last map that asks for it.
  function move() {
    const one = [...maps.values()].filter(m => m.spec.as?.includes('motion') && m.got?.wind).at(-1); if (!moving && !one) return;
    moving ||= windFlow(map, { color: () => inks().drift, idle: 180e3, onState: state => onRest(state === 'idle') }); moving.set(one?.got.wind ?? null, !!one);
  }
  // Colours in their order, under the lines and arrows.
  function arrange() {
    const rasters = wanted.map(s => ids(s.id).raster).filter(id => map.getLayer(id)), now = rasters.join(); if (now === order) return; order = now;
    for (const id of rasters) map.moveLayer(id, below());
    for (const s of wanted) for (const k of ['edge', 'lines', 'arrows']) if (map.getLayer(ids(s.id)[k])) map.moveLayer(ids(s.id)[k], above());
  }
  async function load(one) {
    const { spec } = one, info = describe(spec.variable), view = plainView(viewOf(map)), mine = one.round = (one.round ?? 0) + 1; let ctl = null;
    const tell = (state, more = {}) => onState(one.id, { state, info, ...more });
    try {
      const metas = await runsAt(spec, time);
      if (mine !== one.round) return;
      const from = metas.filter(m => m && !m.error); if (!from.length && metas.find(m => m?.error)) throw metas.find(m => m?.error).error; if (!from.length) { one.got = null; clear(one); tell('empty'); return; }
      const bounds = await Promise.all(from.map(f => outline(f.model, info.kind === 'wind' ? null : spec.variable))), [w, s, e, n] = view.bounds;
      if (mine !== one.round) return;
      const meets = ({ bounds: b, global }) => global || b[1] < n && b[3] > s && [-360, 0, 360].some(t => b[0] + t < e && b[2] + t > w);
      const here = from.filter((_, k) => meets(bounds[k])); if (!here.length) { one.got = null; clear(one); tell('empty', { from, bounds: bounds[0].bounds }); return; }
      const grids = bounds.filter(meets), widest = grids.at(-1), lattice = latticeFor(here.length > 1 ? { ...widest, kind: 'cells', cell: grids[0].cell, x0: 0, y0: 0 } : grids[0], view, { px: 1.2, cap: 9e5, margin: .2, least: spec.as?.includes('lines') ? .5 : 0 });
      const key = [JSON.stringify(here), spec.variable, latticeKey(lattice)].join('|');
      if (one.got?.key === key) { one.ctl?.abort(); one.key = null; draw(one); move(); tell('shown', one.got); return; }
      if (one.key === key) return;
      one.ctl?.abort(); one.key = key; one.job = { info, variable: spec.variable, lattice }; tell('loading');
      const field = planesOf(key, here, one.job); ctl = one.ctl = field.ctl;
      const planes = await field.promise;
      if (one.gone || mine !== one.round && one.key !== key) return;
      const total = lattice.nx * lattice.ny, wind = info.kind === 'wind' ? { shape: { ...lattice, east: lattice.west + (lattice.nx - 1) * lattice.dLon, north: lattice.south + (lattice.ny - 1) * lattice.dLat }, u: planes[0].map(v => v * 3.6), v: planes[1].map(v => v * 3.6) } : null, values = new Float32Array(total); let low = Infinity, high = -Infinity;
      for (let k = 0; k < total; k++) { const v = values[k] = wind ? Math.hypot(planes[0][k], planes[1][k]) : planes[0][k] * info.factor; if (v < low) low = v; if (v > high) high = v; }
      one.key = null; one.got = { key, lattice, values, wind, info, low, high, from: here, scale: spec.scale ?? info.scale ?? autoScale(low, high, info.unit) };
      draw(one); move(); tell(low > high ? 'empty' : 'shown', one.got);
    } catch (error) { if (ctl?.signal.aborted) return; if (one.key) one.key = null; if (mine === one.round) tell('failed', { error }); }
  }
  function clear(one) { one.ctl?.abort(); one.key = null; const n = ids(one.id); one.raster?.set(null); map.getSource(n.lines)?.setData({ type: 'FeatureCollection', features: [] }); map.getSource(n.arrows)?.setData({ type: 'FeatureCollection', features: [] }); move(); }
  const again = () => { for (const one of maps.values()) load(one); };
  map.on('moveend', again); map.on('style.load', () => { order = ''; for (const one of maps.values()) draw(one); });
  return {
    weather, outline,
    // Whether anything is still on its way.
    get loading() { return [...maps.values()].some(one => one.key); },
    // The maps to show from now on, from the lowest, and their time (ms).
    show(specs, when = time) {
      wanted = specs; time = when;
      for (const one of [...maps.values()]) if (!specs.some(s => s.id === one.id)) forget(one);
      for (const spec of specs) { const one = maps.get(spec.id) ?? { id: spec.id }; if (one.spec && (one.spec.variable !== spec.variable || one.spec.model !== spec.model)) one.raster?.set(null); one.spec = spec; maps.set(spec.id, one); load(one); }
      order = ''; if (ready()) arrange(); move();
    },
    // Fetches the maps of other times (ms) for the same view.
    async ahead(times) { for (const at of times) await Promise.all([...maps.values()].map(async ({ spec, job, got }) => { if (!job || !got) return; const models = new Set(got.from.map(f => f.model)), from = (await runsAt(spec, at)).filter(f => models.has(f?.model)); if (from.length) await planesOf([JSON.stringify(from), spec.variable, latticeKey(job.lattice)].join('|'), from, job).promise.catch(() => {}); })); },
    // The value of a map at a place, in its unit; null where there is none. Of a wind, [east, north] km/h too.
    valueAt(id, lon, lat) {
      const got = maps.get(id)?.got; if (!got) return null;
      const { west, south, dLon, dLat, nx, ny } = got.lattice, x = (((lon - west) % 360 + 360) % 360) / dLon, y = (lat - south) / dLat, i = Math.round(x), j = Math.round(y);
      if (!(i >= 0 && j >= 0 && i < nx && j < ny)) return null; const value = got.values[j * nx + i]; return Number.isNaN(value) ? null : { value, wind: got.wind && [got.wind.u[j * nx + i], got.wind.v[j * nx + i]] };
    },
    get shown() { return [...maps.values()].map(m => ({ id: m.id, ...m.got })); },
    // The moving wind stops, as when the map is not seen; show() starts it again.
    rest() { moving?.set(null, false); },
  };
}

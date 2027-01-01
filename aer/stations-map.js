// The weather stations on Aer's map: a dot and a number for each, of one
// quantity at a time; the wind has an arrow. They are asked for the view and a
// little around it, again when it moves out of that or after five minutes.
import { stationsIn } from './stations.js';
import { mixStops } from '../terra/weather-layers.js';
import { warmth, windy } from './units.js';
import { heatColor, gustColor, breezeColor, soakColor, depthColor, pressureColor } from './fields.js';

// Further out there are too many of them.
export const NEAREST_ZOOM = 5.5;
const AGAIN = 5 * 60e3, MARGIN = .15, ID = 'stations', LAYERS = ['stations-dots', 'stations-arrows', 'stations-values'];
const DAMP = [[20, 214, 170, 96, 255], [50, 196, 206, 170, 255], [75, 92, 176, 206, 255], [100, 44, 88, 184, 255]];
// What can be shown: its name with the unit, its text on the map and its colour.
export const SHOWN = {
  temperature: ['Temperature, °C', v => `${Math.round(warmth(v))}°`.replace('-0°', '0°').replace('-', '−'), heatColor],
  wind: ['Wind, km/h', v => String(Math.round(windy(v))), breezeColor], gust: ['Gusts, km/h', v => String(Math.round(windy(v))), gustColor],
  rain: ['Rain in the last hour, mm', v => v < .05 ? '0' : v < 10 ? v.toFixed(1) : String(Math.round(v)), v => soakColor(v * 4)],
  humidity: ['Humidity, %', v => String(Math.round(v)), v => mixStops(DAMP, v)], msl: ['Pressure at sea level, hPa', v => String(Math.round(v)), pressureColor], snow: ['Snow depth, cm', v => String(Math.round(v)), depthColor],
};
// The colour of a dot: grey where the scale has (nearly) none, as for a calm.
export const dotColor = (q, v, theme) => { const [r, g, b, a = 255] = SHOWN[q][2](v, theme); return a < 70 ? theme === 'dark' ? '#7c8993' : '#a9b3ba' : `rgb(${[r, g, b].map(Math.round)})`; };
export const featuresOf = (stations, q, theme, now = Date.now()) => ({ type: 'FeatureCollection', features: stations.filter(s => s.now[q] !== undefined).map(s => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
  properties: { id: s.id, text: SHOWN[q][1](s.now[q]), color: dotColor(q, s.now[q], theme), old: now - s.now.t > 2 * 36e5, ...(q === 'wind' && s.now.direction !== undefined && s.now.wind >= 2 ? { direction: s.now.direction + 180 } : {}) } })) });

// `when`(): the moment of the past to show (ms), or null for the latest. `before`: the layer they go under; theme(): 'light' or 'dark'; onChange(): another state.
export function createStationsLayer({ map, before, theme, onChange, when = () => null }) {
  let on = false, quantity = 'temperature', stations = [], failed = [], box = null, asked = 0, state = '', round = 0, timer = 0;
  const say = next => { state = next; onChange(); };
  function put() {
    if (!on) return;
    const data = featuresOf(stations, quantity, theme(), when() ?? undefined);
    if (map.getSource(ID)) { map.getSource(ID).setData(data); return; }
    // Tried until the style can take it, as the lightning.
    try {
      const dark = theme() === 'dark', text = dark ? '#eef2f4' : '#1c2730', halo = dark ? '#171d23' : '#ffffff';
      if (!map.hasImage('station-arrow')) {
        const c = Object.assign(document.createElement('canvas'), { width: 56, height: 56 }), g = c.getContext('2d');
        g.lineCap = g.lineJoin = 'round'; for (const [colour, width] of [[halo, 10], [text, 5]]) { g.strokeStyle = colour; g.lineWidth = width; g.beginPath(); g.moveTo(28, 50); g.lineTo(28, 7); g.moveTo(17, 19); g.lineTo(28, 7); g.lineTo(39, 19); g.stroke(); }
        map.addImage('station-arrow', g.getImageData(0, 0, 56, 56), { pixelRatio: 2 });
      }
      const arrow = ['has', 'direction'], faint = ['case', ['get', 'old'], .5, 1];
      map.addSource(ID, { type: 'geojson', data });
      map.addLayer({ id: LAYERS[0], type: 'circle', source: ID, filter: ['!', arrow], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3.5, 10, 6], 'circle-color': ['get', 'color'], 'circle-stroke-color': halo, 'circle-stroke-width': 1.5, 'circle-opacity': faint } }, before);
      map.addLayer({ id: LAYERS[1], type: 'symbol', source: ID, filter: arrow, layout: { 'icon-image': 'station-arrow', 'icon-rotate': ['get', 'direction'], 'icon-rotation-alignment': 'map', 'icon-size': .75, 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': faint } }, before);
      map.addLayer({ id: LAYERS[2], type: 'symbol', source: ID, layout: { 'text-field': ['get', 'text'], 'text-font': ['Bold'], 'text-size': 13, 'text-variable-anchor': ['bottom', 'right', 'left', 'top'], 'text-radial-offset': ['case', arrow, 1.05, .6], 'text-padding': 3 }, paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.8, 'text-opacity': faint } });
    } catch { map.once('idle', put); }
  }
  async function update() {
    clearTimeout(timer);
    if (!on) return;
    if (map.getZoom() < NEAREST_ZOOM) { round++; box = null; stations = []; put(); say('far'); return; }
    const past = when(), b = map.getBounds(), view = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const held = box && box.past === past && box[0] <= view[0] && box[1] <= view[1] && box[2] >= view[2] && box[3] >= view[3] && map.getZoom() < box.zoom + 1.5;
    if (held && (past !== null && !failed.length || Date.now() - asked < AGAIN)) { put(); return; }
    const mine = ++round, dx = (view[2] - view[0]) * MARGIN, dy = (view[3] - view[1]) * MARGIN, next = Object.assign([view[0] - dx, view[1] - dy, view[2] + dx, view[3] + dy], { zoom: map.getZoom(), past }), c = map.getCenter();
    if (box && box.past !== past) { stations = []; put(); }
    box = next; asked = Date.now(); say('loading');
    // Those there are stay until the new ones come.
    const got = await stationsIn(next, { centre: { lat: c.lat, lon: c.lng }, most: 30, ...(past === null ? {} : { now: past, past: true }), onUpdate: list => { if (mine === round && list.length >= stations.length) { stations = list; put(); onChange(); } } });
    if (mine !== round) return;
    ({ stations, failed } = got); if (failed.length) asked = Date.now() - AGAIN + 60e3;
    put(); say('shown');
  }
  map.on('moveend', () => { if (on) { clearTimeout(timer); timer = setTimeout(update, 350); } });
  map.on('styledata', () => queueMicrotask(() => { if (on && !map.getSource(ID)) put(); }));
  return {
    setEnabled(next) {
      if (next === on) return;
      on = next; round++;
      if (on) { box = null; update(); return; }
      clearTimeout(timer); stations = []; state = '';
      for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(ID)) map.removeSource(ID);
    },
    show(q) { quantity = q; put(); onChange(); },
    // Again, whether the view has moved or not.
    refresh() { asked = 0; box = null; return update(); },
    update,
    // The station under a finger, or null.
    at({ x, y }) {
      if (!on || !map.getSource(ID)) return null;
      const near = 16, found = map.queryRenderedFeatures([[x - near, y - near], [x + near, y + near]], { layers: LAYERS.filter(id => map.getLayer(id)) })
        .map(f => { const p = map.project(f.geometry.coordinates); return { id: f.properties.id, d: Math.hypot(p.x - x, p.y - y) }; }).sort((a, b) => a.d - b.d)[0];
      return stations.find(s => s.id === found?.id) ?? null;
    },
    get state() { return state; }, get failed() { return failed; },
    // Whether there are stations at all; how many measure what is shown.
    get any() { return stations.length > 0; },
    get count() { return stations.filter(s => s.now[quantity] !== undefined).length; },
  };
}

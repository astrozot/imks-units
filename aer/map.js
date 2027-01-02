// The map: plain land, water, faint mountains, borders and names, so that the
// weather is what one sees. Its colours lie under the relief, which shades
// them (clouds hide it), the shores, borders and names; wind over them.
import { windFeatures, windParticles } from '../terra/weather-layers.js';
import { paintRain } from './rain.js';
import { paintField, gustField, breezeField, fogField, waveFields, arrange, linesOf, SKY } from './fields.js';
import { pressureFeatures, smoothField, contourFeatures } from './pressure.js';

const COLORS = {
  light: { land: '#f4f2ec', water: '#dbe2e6', shore: '#9fb0bc', border: '#8c8f93', river: '#c8d4dc', text: '#2b3740', halo: '#ffffff', drift: 'rgba(30,44,62,.62)', high: '#a4570f', low: '#35529f', shadow: 'rgba(38,48,66,.36)', light: 'rgba(255,255,255,.35)' },
  dark: { land: '#20282f', water: '#12181e', shore: '#53626d', border: '#7d8b95', river: '#2b3944', text: '#dfe6ea', halo: '#171d23', drift: 'rgba(240,247,252,.68)', high: '#f2b266', low: '#9db8ff', shadow: 'rgba(0,4,10,.75)', light: 'rgba(214,228,240,.2)' },
};
const NAME = ['coalesce', ['get', 'name:latin'], ['get', 'name'], ['get', 'name_en'], ''];
export function mapStyle(theme) {
  const C = COLORS[theme];
  const names = (id, filter, size, minzoom, maxzoom, font) => ({ id, type: 'symbol', source: 'base', 'source-layer': 'place', filter, minzoom, maxzoom,
    layout: { 'text-field': NAME, 'text-font': [font], 'text-size': size, 'text-padding': 14, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': C.text, 'text-halo-color': C.halo, 'text-halo-width': 1.4 } });
  const border = (level, extra = []) => ['all', ['==', ['get', 'admin_level'], level], ['!=', ['get', 'maritime'], 1], ...extra];
  return { version: 8, sources: { base: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }, dem: { type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, maxzoom: 12 } }, layers: [
    { id: 'land', type: 'background', paint: { 'background-color': C.land } },
    { id: 'water', type: 'fill', source: 'base', 'source-layer': 'water', paint: { 'fill-color': C.water } },
    { id: 'rivers', type: 'line', source: 'base', 'source-layer': 'waterway', minzoom: 7, filter: ['==', ['get', 'class'], 'river'], paint: { 'line-color': C.river, 'line-width': 1 } },
    { id: 'relief', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 4, .3, 7, .4, 12, .3], 'hillshade-shadow-color': C.shadow, 'hillshade-highlight-color': C.light, 'hillshade-accent-color': 'rgba(0,0,0,0)', 'hillshade-illumination-anchor': 'map' } },
    // Nothing to see: what is in the sky goes under it, rain shown with it over it.
    { id: 'over-sky', type: 'background', layout: { visibility: 'none' } },
    { id: 'shores', type: 'line', source: 'base', 'source-layer': 'water', paint: { 'line-color': C.shore, 'line-width': .8 } },
    { id: 'regions', type: 'line', source: 'base', 'source-layer': 'boundary', minzoom: 6, filter: border(4), paint: { 'line-color': C.border, 'line-width': .6, 'line-dasharray': [3, 3], 'line-opacity': .6 } },
    { id: 'borders', type: 'line', source: 'base', 'source-layer': 'boundary', filter: border(2), paint: { 'line-color': C.border, 'line-width': 1.2 } },
    names('villages', ['==', ['get', 'class'], 'village'], 11, 10, 24, 'Regular'),
    names('towns', ['==', ['get', 'class'], 'town'], 12, 8, 24, 'Regular'),
    names('cities', ['all', ['==', ['get', 'class'], 'city'], ['<=', ['get', 'rank'], ['step', ['zoom'], 3, 5, 5, 6, 7, 7, 12]]], 13, 4, 24, 'Medium'),
    names('countries', ['==', ['get', 'class'], 'country'], 13, 0, 5, 'Bold'),
  ] };
}
export const viewOf = map => { const c = map.getCenter(), b = map.getBounds(); return { centre: [c.lat, c.lng], bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom: map.getZoom() }; };

// What a tap chooses: the place whose name is on the map under the finger, or
// the point itself.
const PLACES = ['cities', 'towns', 'villages'], NEAR = 24;
function placeAt(map, { point: { x, y }, lngLat }) {
  const away = f => { const p = map.project(f.geometry.coordinates); return Math.hypot(p.x - x, p.y - y); };
  const named = map.queryRenderedFeatures([[x - NEAR, y - NEAR], [x + NEAR, y + NEAR]], { layers: PLACES.filter(id => map.getLayer(id)) }).map(f => ({ f, d: away(f) })).sort((a, b) => a.d - b.d)[0]?.f;
  const [lon, lat] = named?.geometry.coordinates ?? lngLat.wrap().toArray();
  return { name: named ? named.properties['name:latin'] || named.properties.name : null, lat: +lat.toFixed(5), lon: +lon.toFixed(5) };
}
// OpenStreetMap's own map, as in Coelum (js/osmmap.js). Its tiles are pictures:
// the names a tap finds lie over them unseen, all of them, from the zoom at
// which the pictures have them too.
function pickerStyle() {
  const { version, glyphs, sources, layers } = mapStyle('light');
  return { version, ...(glyphs && { glyphs }), sources: { base: sources.base, osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19 } }, layers: [
    { id: 'osm', type: 'raster', source: 'osm' },
    ...layers.filter(l => PLACES.includes(l.id)).map(l => ({ ...l, minzoom: l.id === 'villages' ? 11 : l.minzoom, layout: { ...l.layout, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-opacity': 0 } })),
  ] };
}
// A map only to choose a place: one tap does, two zoom in, so the first waits
// for a second.
export function placePicker({ maplibregl, container, place, onPick }) {
  const map = new maplibregl.Map({ container, style: pickerStyle(), center: [place.lon, place.lat], zoom: 8, minZoom: 1, maxZoom: 18, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false });
  map.touchZoomRotate.disableRotation();
  const dot = document.createElement('div'); dot.className = 'dot';
  const marker = new maplibregl.Marker({ element: dot }).setLngLat([place.lon, place.lat]).addTo(map);
  let tap = 0;
  const forget = () => { clearTimeout(tap); marker.setLngLat([place.lon, place.lat]); };
  map.on('click', event => {
    clearTimeout(tap);
    if (map.isZooming()) return;
    const chosen = placeAt(map, event);
    marker.setLngLat([chosen.lon, chosen.lat]);
    tap = setTimeout(() => onPick(chosen), 300);
  });
  map.on('dblclick', forget); map.on('zoomstart', forget);
  map.on('error', event => console.info('Map:', event.error?.message));
  return { map, remove() { clearTimeout(tap); map.remove(); } };
}
// The lines of pressure and those of any other map; the first ones are their outline, over other colours.
const ISOBARS = ['isobars-fine-edge', 'isobars-edge', 'isobars-fine', 'isobars', 'isobar-fine-names', 'isobar-names', 'centres'], CONTOURS = ['contours-edge', 'contours', 'contour-names'];
export const FINE = 5.5;
// These have layers of their own, made elsewhere.
const OTHERS = ['radar', 'satellite', 'stations', 'more'];
// `pack`: a weatherPack; tapped(point): whether something else there takes the tap; onRest(on): the moving wind rests. draw({ maps, height, kind, letters, words, quick }) shows one map or two, each { layer, time } (the wind at a height, m; 0 the ground; one `kind`
// of pollen; `letters` for highs and lows; words(text): in the user's language; `quick`: the time is moving, so coarser colours and no numbers on the lines) and
// resolves with what it shows of each: { layer, as, time, amount, chance, wind, field, empty, step }, `as` of arrange (fields.js), then each
// a field or null, `empty` when a field has nothing to show in the view, `step` between its lines; or null when a later draw replaced it.
export function weatherMap({ maplibregl, container, theme, center, zoom, pack, onPick, tapped = () => false, onRest = () => {} }) {
  const map = new maplibregl.Map({ container, style: mapStyle(theme), center, zoom, minZoom: 3, maxZoom: 12, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false, maxTileCacheSize: 64 });
  map.touchZoomRotate.disableRotation();
  const dot = document.createElement('div'); dot.className = 'dot';
  const marker = new maplibregl.Marker({ element: dot }), canvases = {};
  let round = 0;

  // `id`: 'picture', or 'picture-under' for that of the sky under another; `before`: the layer it goes under.
  function picture(id, before, paint, most) {
    const canvas = canvases[id] ||= document.createElement('canvas');
    const box = map.getContainer(), ratio = Math.min(most, devicePixelRatio || 1), W = Math.max(1, Math.round(box.clientWidth * ratio)), H = Math.max(1, Math.round(box.clientHeight * ratio));
    const { bounds } = viewOf(map), [w, s, e, n] = bounds;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'), image = ctx.createImageData(W, H);
    paint(image.data, { W, H, bounds, zoom: map.getZoom(), theme });
    let empty = true;
    for (let i = 3; empty && i < image.data.length; i += 4) empty = image.data[i] < 40;
    ctx.putImageData(image, 0, 0);
    const coordinates = [[w, n], [e, n], [e, s], [w, s]], source = map.getSource(id);
    // A canvas source takes its canvas again when played.
    if (source) { source.setCoordinates(coordinates); source.play(); source.pause(); }
    else { map.addSource(id, { type: 'canvas', canvas, animate: false, coordinates }); map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0 } }, before); }
    map.moveLayer(id, before); show(id, true);
    return empty;
  }
  function arrows(field) {
    const data = windFeatures(field, viewOf(map).bounds, map.getZoom(), { cell: 46 });
    if (map.getSource('wind')) { map.getSource('wind').setData(data); return; }
    const c = Object.assign(document.createElement('canvas'), { width: 48, height: 48 }), g = c.getContext('2d');
    g.lineCap = g.lineJoin = 'round'; g.strokeStyle = COLORS[theme].text; g.lineWidth = 4;
    g.beginPath(); g.moveTo(24, 43); g.lineTo(24, 6); g.moveTo(14, 17); g.lineTo(24, 6); g.lineTo(34, 17); g.stroke();
    if (!map.hasImage('arrow')) map.addImage('arrow', g.getImageData(0, 0, 48, 48), { pixelRatio: 2 });
    map.addSource('wind', { type: 'geojson', data });
    // One colour: longer and darker arrows for stronger wind.
    map.addLayer({ id: 'wind', type: 'symbol', source: 'wind', layout: { 'icon-image': 'arrow', 'icon-rotate': ['+', ['get', 'direction'], 180], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'icon-size': ['interpolate', ['linear'], ['get', 'speed'], 0, .45, 20, .8, 60, 1.35] }, paint: { 'icon-opacity': ['interpolate', ['linear'], ['get', 'speed'], 2, .3, 25, 1] } }, 'villages');
  }
  // The numbers along lines.
  const named = source => ({ type: 'symbol', source, layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'text'], 'text-font': ['Regular'], 'text-size': 11, 'text-padding': 6 }, paint: { 'text-color': COLORS[theme].text, 'text-halo-color': COLORS[theme].halo, 'text-halo-width': 1.8 } });
  // Lines of equal pressure, twice as many from near, and the centres.
  let lines = '';
  function isobars(field, time, letters, bounds) {
    const key = [time, field.name, field.run, letters, bounds, field.grid.west, field.grid.south, field.grid.dLon, field.grid.nx, field.grid.ny].join(), there = map.getSource('isobars');
    if (there && key === lines) return;
    lines = key;
    const data = pressureFeatures(field, letters, bounds), C = COLORS[theme];
    if (there) { there.setData(data); return; }
    map.addSource('isobars', { type: 'geojson', data });
    const line = ['==', ['geometry-type'], 'LineString'], main = ['get', 'main'], round = { 'line-join': 'round', 'line-cap': 'round' };
    const names = named('isobars');
    map.addLayer({ id: 'isobars-fine-edge', type: 'line', source: 'isobars', minzoom: FINE, filter: ['all', line, ['!', main]], layout: round, paint: { 'line-color': C.halo, 'line-width': 2.2, 'line-opacity': .5 } }, 'villages');
    map.addLayer({ id: 'isobars-edge', type: 'line', source: 'isobars', filter: ['all', line, main], layout: round, paint: { 'line-color': C.halo, 'line-width': 3.2, 'line-opacity': .6 } }, 'villages');
    map.addLayer({ id: 'isobars-fine', type: 'line', source: 'isobars', minzoom: FINE, filter: ['all', line, ['!', main]], layout: round, paint: { 'line-color': C.text, 'line-width': .8, 'line-opacity': .55 } }, 'villages');
    map.addLayer({ id: 'isobars', type: 'line', source: 'isobars', filter: ['all', line, main], layout: round, paint: { 'line-color': C.text, 'line-width': 1.3, 'line-opacity': .8 } }, 'villages');
    map.addLayer({ ...names, id: 'isobar-fine-names', minzoom: FINE, filter: ['all', line, ['!', main]] });
    map.addLayer({ ...names, id: 'isobar-names', filter: ['all', line, main] });
    map.addLayer({ id: 'centres', type: 'symbol', source: 'isobars', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'letter'], 'text-font': ['Bold'], 'text-size': 26, 'text-allow-overlap': true }, paint: { 'text-color': ['case', ['get', 'high'], C.high, C.low], 'text-halo-color': C.halo, 'text-halo-width': 2 } });
  }
  // Lines of equal value of another map; gives the `step` between them and whether there are none (`empty`). While the time moves the step stays.
  let last = { key: '', step: null };
  function contours(layer, field, words, quick) {
    const view = { ...viewOf(map), zoom: map.getZoom() }, key = [layer, view.zoom].join(), there = map.getSource('contours'), C = COLORS[theme], round = { 'line-join': 'round', 'line-cap': 'round' }, main = ['get', 'main'];
    const { data, step } = contourFeatures(field, linesOf(layer, words), view, quick ? { margin: 0, step: last.key === key ? last.step : null } : {});
    last = { key, step };
    const drawn = { step, empty: !data.features.length };
    if (there) { there.setData(data); return drawn; }
    map.addSource('contours', { type: 'geojson', data });
    map.addLayer({ id: 'contours-edge', type: 'line', source: 'contours', layout: round, paint: { 'line-color': C.halo, 'line-width': ['case', main, 3.2, 2.4], 'line-opacity': .6 } }, 'villages');
    map.addLayer({ id: 'contours', type: 'line', source: 'contours', layout: round, paint: { 'line-color': C.text, 'line-width': ['case', main, 1.4, .8], 'line-opacity': .85 } }, 'villages');
    map.addLayer({ ...named('contours'), id: 'contour-names' });
    return drawn;
  }
  // The moving wind; still after three minutes without a touch, and the touch
  // that starts it again chooses no place.
  let moving = null, idle = false, waking = false;
  const drift = wind => { if (!moving && !wind) return; moving ||= windParticles(map, { idle: 180e3, color: () => COLORS[theme].drift, onState: state => { idle = state === 'idle'; onRest(idle); } }); idle = false; moving.set(wind, !!wind); if (!wind) onRest(false); };
  map.getContainer().addEventListener('pointerdown', () => { waking = idle; }, true);
  const show = (id, on) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };

  map.on('click', event => {
    if (waking || tapped(event.point)) return;
    onPick(placeAt(map, event));
  });
  return {
    map,
    async draw({ maps, prefer, height = 0, kind = '', letters = 'HL', words = text => text, quick = false }) {
      const mine = ++round, names = maps.map(m => m.layer), how = arrange(names), none = { amount: null, chance: null, wind: null, field: null, empty: false };
      if (!names.includes('motion')) drift(null);
      const ours = maps.filter(m => !OTHERS.includes(m.layer));
      if (ours.length) { await pack.open(); if (mine !== round || !map.getLayer('shores')) return null; }
      const view = { ...viewOf(map), prefer };
      const got = await Promise.all(maps.map(async ({ layer, time }) => {
        const out = { layer, as: how[layer], time, ...none };
        if (OTHERS.includes(layer)) return out;
        if (layer === 'rain') { const [amount, chance] = await Promise.all([pack.rain(time, view), how.rain === 'lines' ? null : pack.rain(time, view, 'chance')]); return how.rain === 'lines' ? { ...out, field: amount && { ...amount, planes: [amount.codes] } } : { ...out, amount, chance }; }
        if (layer === 'wind') return { ...out, wind: await pack.wind(time, height, view) };
        if (layer === 'motion') { const air = await pack.wind(time, height, view); return { ...out, air, field: air && breezeField(air) }; }
        if (layer === 'gusts') { const air = await pack.wind(time, 0, view); return { ...out, field: air?.gusts ? gustField(air) : null }; }
        if (layer === 'fog') { const [cloud, seen] = await Promise.all([pack.field('cloud', time, view), pack.field('fog', time, view)]); return { ...out, field: cloud && fogField(cloud, seen) }; }
        const plain = await pack.field(layer === 'pollen' && kind ? `pollen-${kind}` : layer, time, view);
        if (!plain) return out;
        if (layer === 'waves') { const { field, way } = waveFields(plain); return { ...out, field, way }; }
        return layer === 'pressure' ? { ...out, plain, field: smoothField(plain) } : { ...out, field: plain };
      }));
      if (mine !== round || !map.getLayer('shores')) return null;
      // Rain over what is in the sky: of two pictures the sky's is the lower one.
      const coloured = got.filter(m => m.as === 'alone' && (m.field || m.amount || m.chance)), over = names.some(name => SKY.includes(name) && how[name] === 'alone'), used = new Set();
      for (const m of coloured) {
        const { layer, field, amount, chance } = m, sky = SKY.includes(layer), id = sky && coloured.some(o => o !== m && !SKY.includes(o.layer)) ? 'picture-under' : 'picture';
        // The mountains shade the colours, but clouds and fog are above them.
        const before = sky ? 'over-sky' : over ? 'shores' : 'relief'; used.add(id);
        // Two pixels a point are enough for the rain's texture, on any screen; the other fields are smooth.
        if (field) m.empty = picture(id, before, (out, view) => paintField(out, { ...view, layer, field }), quick ? .5 : 1);
        else picture(id, before, (out, view) => paintRain(out, { ...view, amount, chance }), 2);
      }
      for (const id of ['picture', 'picture-under']) if (!used.has(id)) show(id, false);
      // The wind's arrows, or else the waves'.
      const blown = got.find(m => m.wind)?.wind ?? got.find(m => m.way)?.way, air = got.find(m => m.air)?.air, pressed = got.find(m => m.plain), lined = got.find(m => m.as === 'lines' && m.field && !m.plain);
      if (blown) arrows(blown);
      if (pressed) isobars(pressed.plain, pressed.time, letters, quick ? view.bounds : null);
      if (lined) Object.assign(lined, contours(lined.layer, lined.field, words, quick));
      if (names.includes('motion')) drift(air ?? null);
      show('wind', !!blown);
      const edged = pressed?.as === 'lines';
      for (const id of ISOBARS) show(id, !!pressed && !(quick && id.endsWith('names')) && (edged || !id.endsWith('edge')));
      for (const id of CONTOURS) show(id, !!lined && !(quick && id.endsWith('names')));
      return got.map(({ layer, as, time, amount, chance, wind, field, empty, step }) => ({ layer, as, time, amount, chance, wind, field, empty, step }));
    },
    // The colours of lines, their edge and the moving wind.
    inks: () => { const { text, halo, drift } = COLORS[theme]; return { text, halo, drift }; },
    // Out of sight.
    rest: () => drift(null),
    place({ lat, lon }, move) {
      marker.setLngLat([lon, lat]).addTo(map);
      if (move) map.jumpTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 6) });
    },
    setTheme(next) { theme = next; map.removeImage?.('arrow'); map.setStyle(mapStyle(next), { diff: false }); },
  };
}

// The map: plain land, water, faint mountains, borders and names, so that the
// weather is what one sees. Its colours lie under the relief, which shades
// them (clouds hide it), the shores, borders and names; wind over them.
import { windFeatures, windParticles } from '../terra/weather-layers.js';
import { paintRain } from './rain.js';
import { paintField, gustField, breezeField, fogField, waveFields } from './fields.js';
import { pressureFeatures, smoothField } from './pressure.js';

const COLORS = {
  light: { land: '#f4f2ec', water: '#dbe2e6', shore: '#9fb0bc', border: '#8c8f93', river: '#c8d4dc', text: '#2b3740', halo: '#ffffff', drift: 'rgba(30,44,62,.75)', high: '#a4570f', low: '#35529f', shadow: 'rgba(38,48,66,.36)', light: 'rgba(255,255,255,.35)' },
  dark: { land: '#20282f', water: '#12181e', shore: '#53626d', border: '#7d8b95', river: '#2b3944', text: '#dfe6ea', halo: '#171d23', drift: 'rgba(240,247,252,.8)', high: '#f2b266', low: '#9db8ff', shadow: 'rgba(0,4,10,.75)', light: 'rgba(214,228,240,.2)' },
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
    { id: 'shores', type: 'line', source: 'base', 'source-layer': 'water', paint: { 'line-color': C.shore, 'line-width': .8 } },
    { id: 'regions', type: 'line', source: 'base', 'source-layer': 'boundary', minzoom: 6, filter: border(4), paint: { 'line-color': C.border, 'line-width': .6, 'line-dasharray': [3, 3], 'line-opacity': .6 } },
    { id: 'borders', type: 'line', source: 'base', 'source-layer': 'boundary', filter: border(2), paint: { 'line-color': C.border, 'line-width': 1.2 } },
    names('villages', ['==', ['get', 'class'], 'village'], 11, 10, 24, 'Regular'),
    names('towns', ['==', ['get', 'class'], 'town'], 12, 8, 24, 'Regular'),
    names('cities', ['all', ['==', ['get', 'class'], 'city'], ['<=', ['get', 'rank'], ['step', ['zoom'], 3, 5, 5, 6, 7, 7, 12]]], 13, 4, 24, 'Medium'),
    names('countries', ['==', ['get', 'class'], 'country'], 13, 0, 5, 'Bold'),
  ] };
}
export const viewOf = map => { const c = map.getCenter(), b = map.getBounds(); return { centre: [c.lat, c.lng], bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] }; };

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
const ISOBARS = ['isobars-fine', 'isobars', 'isobar-fine-names', 'isobar-names', 'centres'], FINE = 5.5;
// `pack`: a weatherPack; tapped(point): whether something else there takes the tap; onRest(on): the moving wind rests. draw({ layer, time, height, kind, letters, quick }) shows a layer at a time (the wind at a height, m; 0 the ground; one `kind`
// of pollen; `letters` for highs and lows; `quick`: the time is moving, so coarser colours and no numbers on the lines) and
// resolves with what it shows: { layer, amount, chance, wind, field, empty }, each
// a field or null, `empty` when a field has nothing to show in the view; or null when a later draw replaced it.
export function weatherMap({ maplibregl, container, theme, center, zoom, pack, onPick, tapped = () => false, onRest = () => {} }) {
  const map = new maplibregl.Map({ container, style: mapStyle(theme), center, zoom, minZoom: 3, maxZoom: 12, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false, maxTileCacheSize: 64 });
  map.touchZoomRotate.disableRotation();
  const dot = document.createElement('div'); dot.className = 'dot';
  const marker = new maplibregl.Marker({ element: dot }), canvas = document.createElement('canvas');
  let round = 0;

  function picture(paint, most) {
    const box = map.getContainer(), ratio = Math.min(most, devicePixelRatio || 1), W = Math.max(1, Math.round(box.clientWidth * ratio)), H = Math.max(1, Math.round(box.clientHeight * ratio));
    const { bounds } = viewOf(map), [w, s, e, n] = bounds;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d'), image = ctx.createImageData(W, H);
    paint(image.data, { W, H, bounds, zoom: map.getZoom(), theme });
    let empty = true;
    for (let i = 3; empty && i < image.data.length; i += 4) empty = image.data[i] < 40;
    ctx.putImageData(image, 0, 0);
    const coordinates = [[w, n], [e, n], [e, s], [w, s]], source = map.getSource('picture');
    // A canvas source takes its canvas again when played.
    if (source) { source.setCoordinates(coordinates); source.play(); source.pause(); }
    else { map.addSource('picture', { type: 'canvas', canvas, animate: false, coordinates }); map.addLayer({ id: 'picture', type: 'raster', source: 'picture', paint: { 'raster-fade-duration': 0 } }, 'relief'); }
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
  // Lines of equal pressure, twice as many from near, and the centres.
  let lines = '';
  function isobars(field, time, letters, bounds) {
    const key = [time, field.name, field.run, letters, bounds].join(), there = map.getSource('isobars');
    if (there && key === lines) return;
    lines = key;
    const data = pressureFeatures(field, letters, bounds), C = COLORS[theme];
    if (there) { there.setData(data); return; }
    map.addSource('isobars', { type: 'geojson', data });
    const line = ['==', ['geometry-type'], 'LineString'], main = ['get', 'main'], round = { 'line-join': 'round', 'line-cap': 'round' };
    const names = { type: 'symbol', source: 'isobars', layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'text'], 'text-font': ['Regular'], 'text-size': 11, 'text-padding': 6 }, paint: { 'text-color': C.text, 'text-halo-color': C.halo, 'text-halo-width': 1.8 } };
    map.addLayer({ id: 'isobars-fine', type: 'line', source: 'isobars', minzoom: FINE, filter: ['all', line, ['!', main]], layout: round, paint: { 'line-color': C.text, 'line-width': .8, 'line-opacity': .55 } }, 'villages');
    map.addLayer({ id: 'isobars', type: 'line', source: 'isobars', filter: ['all', line, main], layout: round, paint: { 'line-color': C.text, 'line-width': 1.3, 'line-opacity': .8 } }, 'villages');
    map.addLayer({ ...names, id: 'isobar-fine-names', minzoom: FINE, filter: ['all', line, ['!', main]] });
    map.addLayer({ ...names, id: 'isobar-names', filter: ['all', line, main] });
    map.addLayer({ id: 'centres', type: 'symbol', source: 'isobars', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'letter'], 'text-font': ['Bold'], 'text-size': 26, 'text-allow-overlap': true }, paint: { 'text-color': ['case', ['get', 'high'], C.high, C.low], 'text-halo-color': C.halo, 'text-halo-width': 2 } });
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
    async draw({ layer, time, prefer, height = 0, kind = '', letters = 'HL', quick = false }) {
      const mine = ++round;
      if (layer !== 'motion') drift(null);
      // The radar, the satellite and the stations have layers of their own.
      if (layer === 'radar' || layer === 'satellite' || layer === 'stations') { show('picture', false); show('wind', false); ISOBARS.forEach(id => show(id, false)); return { layer }; }
      await pack.open();
      if (mine !== round || !map.getLayer('shores')) return null;
      const view = { ...viewOf(map), prefer }, wet = layer === 'rain', windy = layer === 'wind', blowing = layer === 'gusts' || layer === 'motion';
      const [amount, chance, air, plain] = await Promise.all([wet ? pack.rain(time, view) : null, wet ? pack.rain(time, view, 'chance') : null, windy || blowing ? pack.wind(time, height, view) : null, wet || windy || blowing ? null : layer === 'fog' ? Promise.all([pack.field('cloud', time, view), pack.field('fog', time, view)]).then(([cloud, seen]) => cloud && fogField(cloud, seen)) : pack.field(kind ? `${layer}-${kind}` : layer, time, view)]);
      if (mine !== round) return null;
      const sea = layer === 'waves' && plain ? waveFields(plain) : null, lined = layer === 'pressure' && plain;
      const wind = windy ? air : null, field = sea ? sea.field : lined ? smoothField(plain) : !blowing ? plain : !air ? null : layer === 'motion' ? breezeField(air) : air.gusts && gustField(air);
      // Two pixels a point are enough for the rain's texture, on any screen;
      // the other fields are smooth.
      if (amount || chance) picture((out, view) => paintRain(out, { ...view, amount, chance }), 2);
      const empty = !!field && picture((out, view) => paintField(out, { ...view, layer, field }), quick ? .5 : 1);
      // The mountains shade the colours, but clouds and fog are above them.
      if (map.getLayer('picture')) map.moveLayer('picture', layer === 'cloud' || layer === 'fog' ? 'shores' : 'relief');
      if (wind || sea) arrows(wind ?? sea.way);
      if (lined) isobars(plain, time, letters, quick ? view.bounds : null);
      if (layer === 'motion') drift(air);
      show('picture', !!(amount || chance || field)); show('wind', !!(wind || sea)); ISOBARS.forEach(id => show(id, !!lined && !(quick && id.endsWith('names'))));
      return { layer, amount, chance, wind, field, empty };
    },
    // Out of sight.
    rest: () => drift(null),
    place({ lat, lon }, move) {
      marker.setLngLat([lon, lat]).addTo(map);
      if (move) map.jumpTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 6) });
    },
    setTheme(next) { theme = next; map.removeImage?.('arrow'); map.setStyle(mapStyle(next), { diff: false }); },
  };
}

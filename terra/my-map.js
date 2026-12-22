// Everything you keep, on the map: recorded trips (teal) and saved routes
// (blue) as thin lines with their names along them. Each kind is shown or
// hidden from its own sheet (Track, Route). A tap on the lines lists what
// passes there (the first one highlighted; the others light up as you point
// at them), each with a button that opens it in the route sheet.
const EMPTY = { type: 'FeatureCollection', features: [] };
export const MINE_COLORS = { trip: '#0f8b8d', route: '#1b66c9' };
const KIND_NAME = { trip: 'Recorded trip', route: 'Saved route' };
const NONE = ['==', ['get', 'key'], ''];

export function myMap({ onShow }) {
  let map = null, popup = null;
  // Items: { id, name, detail, lines: [[[lon, lat], …], …] }.
  const items = { trip: [], route: [] }, visible = { trip: false, route: false };
  const keyOf = (kind, id) => `${kind}:${id}`;

  function data() {
    const features = [];
    for (const kind of ['trip', 'route']) if (visible[kind]) for (const item of items[kind]) if (item.lines?.length) {
      features.push({ type: 'Feature', properties: { kind, id: item.id, key: keyOf(kind, item.id), name: item.name }, geometry: { type: 'MultiLineString', coordinates: item.lines } });
    }
    return { type: 'FeatureCollection', features };
  }
  function draw() {
    map?.getSource('mine')?.setData(data());
    if (popup && !popup.hits.every(h => visible[h.kind] && items[h.kind].some(i => i.id === h.id))) close();
  }
  function select(key) { if (map?.getLayer('mine-selected')) map.setFilter('mine-selected', key ? ['==', ['get', 'key'], key] : NONE); }
  function close() { const p = popup; popup = null; p?.remove(); select(null); }

  function attach(m) {
    map = m;
    const beforeId = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
    const width = (a, b) => ['interpolate', ['linear'], ['zoom'], 8, a, 15, b];
    const colour = ['match', ['get', 'kind'], 'trip', MINE_COLORS.trip, MINE_COLORS.route];
    map.addSource('mine', { type: 'geojson', data: data() });
    map.addLayer({ id: 'mine-casing', type: 'line', source: 'mine', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#fff', 'line-width': width(3.5, 6), 'line-opacity': .7 } }, beforeId);
    map.addLayer({ id: 'mine-selected', type: 'line', source: 'mine', filter: NONE, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': colour, 'line-width': width(7, 11), 'line-opacity': .35 } }, beforeId);
    map.addLayer({ id: 'mine-lines', type: 'line', source: 'mine', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': colour, 'line-width': width(1.8, 3.2), 'line-opacity': .9 } }, beforeId);
    map.addLayer({ id: 'mine-labels', type: 'symbol', source: 'mine', minzoom: 11, layout: {
      'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'name'], 'text-font': ['Medium'], 'text-size': 11.5, 'text-max-angle': 35, 'text-optional': true,
    }, paint: { 'text-color': colour, 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
    map.on('mouseenter', 'mine-lines', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'mine-lines', () => { map.getCanvas().style.cursor = ''; });
  }

  // A tap at `point` (screen) / `lngLat`: lists the trips and routes there. False when there are none.
  function identify(point, lngLat) {
    if (!map?.getLayer('mine-lines')) return false;
    const r = 12, found = map.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]], { layers: ['mine-lines'] });
    const hits = [], seen = new Set();
    for (const f of found) {
      const { kind, id, key } = f.properties, item = items[kind]?.find(i => String(i.id) === String(id));
      if (!item || seen.has(key)) continue;
      seen.add(key); hits.push({ kind, id: item.id, key, item });
    }
    if (!hits.length) return false;
    close();
    const box = document.createElement('div'); box.className = 'edit-menu mine-menu';
    const head = document.createElement('b');
    head.textContent = hits.length === 1 ? KIND_NAME[hits[0].kind] : `${hits.length} tracks and routes here`;
    box.append(head);
    for (const hit of hits.slice(0, 6)) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'mine-item'; b.style.setProperty('--c', MINE_COLORS[hit.kind]);
      b.innerHTML = '<i aria-hidden="true"></i><span><b></b><small></small></span>';
      // (Names are yours: kept as they are.)
      b.querySelector('b').textContent = hit.item.name; b.querySelector('b').translate = false; b.querySelector('small').textContent = hit.item.detail || '';
      b.title = `Open this ${hit.kind === 'trip' ? 'trip' : 'route'}`;
      for (const type of ['pointerenter', 'focus']) b.addEventListener(type, () => select(hit.key));
      b.onclick = () => { close(); onShow(hit.kind, hit.id); };
      box.append(b);
    }
    if (hits.length > 6) { const more = document.createElement('small'); more.textContent = `and ${hits.length - 6} more: zoom in to tell them apart.`; box.append(more); }
    popup = new maplibregl.Popup({ maxWidth: '290px', className: 'edit-popup', closeButton: false, focusAfterOpen: false }).setLngLat(lngLat).setDOMContent(box).addTo(map);
    popup.hits = hits;
    popup.on('close', () => { if (popup?.hits === hits) { popup = null; select(null); } });
    select(hits[0].key);
    return true;
  }

  return {
    attach, identify,
    set(kind, list) { items[kind] = list; draw(); },
    show(kind, on) { visible[kind] = !!on; draw(); },
    shown: kind => visible[kind],
  };
}

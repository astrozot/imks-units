// Your saved places: favourites (places you like, often mapped ones such as a
// hut) and markers (your own points). Both have a type and a comment. They
// live in this browser's localStorage; GPX export/import moves them between
// devices. Pure functions apart from the storage passed to placeStore().
import { parseWaypoints } from './track-file.js';
import { haversine } from './route-profile.js';

// [key, label, colour, pictogram (see icons.js)]
export const PLACE_TYPES = [
  ['place', 'Place', '#4f6f62', 'dot'],
  ['summit', 'Summit', '#8a5a2b', 'mountain'],
  ['hut', 'Hut', '#c3362d', 'hut'],
  ['water', 'Water', '#1d6fc4', 'drop'],
  ['viewpoint', 'Viewpoint', '#7448b0', 'view'],
  ['camp', 'Campsite', '#3f7d3a', 'tent'],
  ['parking', 'Parking', '#2f62a8', 'parking'],
  ['food', 'Food & drink', '#c8701e', 'fork'],
  ['photo', 'Photo spot', '#2a8a86', 'camera'],
  ['danger', 'Danger', '#d08a00', 'bang'],
].map(([key, label, color, shape]) => Object.freeze({ key, label, color, shape }));
export const placeType = key => PLACE_TYPES.find(t => t.key === key) || PLACE_TYPES[0];
export const FAVOURITE_COLOR = '#e0245e';

// A type for a mapped feature (OpenMapTiles class/subclass, or Terra's kind text).
const GUESS = [
  [/hut|shelter|bivouac|lodge|refuge|rifugio/i, 'hut'],
  [/water|spring|fountain/i, 'water'],
  [/viewpoint|scenic/i, 'viewpoint'],
  [/camp/i, 'camp'],
  [/parking/i, 'parking'],
  [/restaurant|\bcafe\b|\bbar\b|\bpub\b|food|drink/i, 'food'],
  [/danger/i, 'danger'],
  [/peak|volcano|saddle|summit|mountain|\bhill\b|\bpass\b/i, 'summit'],
];
export function guessType(...hints) {
  for (const hint of hints.filter(Boolean)) for (const [re, key] of GUESS) if (re.test(hint)) return key;
  return 'place';
}

const text = (value, max) => String(value ?? '').replace(/\s+$/, '').slice(0, max);
// A clean record, whatever was stored or imported.
export function normalizePlace(p = {}) {
  const lat = +p.lat, lon = +p.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const now = Date.now();
  return {
    id: typeof p.id === 'string' && p.id ? p.id : `p${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    lat: +lat.toFixed(6), lon: +lon.toFixed(6),
    name: text(p.name, 80).trim(),
    type: placeType(p.type).key,
    favourite: p.favourite === true,
    comment: text(p.comment, 2000).trim(),
    elevation: Number.isFinite(p.elevation) && p.elevation !== null ? Math.round(p.elevation) : null,
    kind: text(p.kind, 60),
    created: Number.isFinite(p.created) ? p.created : now,
    updated: Number.isFinite(p.updated) ? p.updated : now,
  };
}
export const placeTitle = p => p.name || (p.favourite ? 'Favourite place' : `${placeType(p.type).label} marker`);
export const placeLabel = p => `${p.favourite ? 'Favourite' : 'Marker'} · ${placeType(p.type).label}`;

// Distance in metres between a place and [lat, lon].
export const placeDistance = (p, [lat, lon]) => haversine([p.lon, p.lat], [lon, lat]);

// The store: a list kept in order of creation, saved after every change.
// load() → stored value, save(list) throws when the browser refuses.
export function placeStore({ load, save }) {
  let places = (Array.isArray(load()) ? load() : []).map(normalizePlace).filter(Boolean);
  const commit = next => { save(next); places = next; };
  return {
    all: () => places,
    get: id => places.find(p => p.id === id) || null,
    // The saved place at a point (within `radius` metres), nearest first.
    near(lat, lon, radius = 12) {
      let best = null, bestD = radius;
      for (const p of places) { const d = placeDistance(p, [lat, lon]); if (d <= bestD) { best = p; bestD = d; } }
      return best;
    },
    put(record) {
      const old = places.find(p => p.id === record.id);
      const place = normalizePlace({ ...old, ...record, created: old?.created, updated: Date.now() });
      if (!place) throw new Error('This place has no valid position.');
      commit(old ? places.map(p => p.id === place.id ? place : p) : [...places, place]);
      return place;
    },
    // Returns what restore() needs to undo the removal.
    remove(id) {
      const index = places.findIndex(p => p.id === id), place = places[index];
      commit(places.filter(p => p.id !== id));
      return place ? { place, index } : null;
    },
    restore({ place, index }) {
      if (places.some(p => p.id === place.id)) return;
      commit([...places.slice(0, index), place, ...places.slice(index)]);
    },
    // Adds imported places, skipping those already saved (same name, ≤ 25 m).
    merge(list) {
      const added = [];
      for (const record of list) {
        const place = normalizePlace(record);
        if (!place) continue;
        if ([...places, ...added].some(p => p.name === place.name && placeDistance(p, [place.lat, place.lon]) <= 25)) continue;
        added.push(place);
      }
      if (added.length) commit([...places, ...added]);
      return added.length;
    },
  };
}

export const placesGeoJSON = places => ({ type: 'FeatureCollection', features: places.map(p => ({
  type: 'Feature',
  properties: { id: p.id, name: p.name, icon: `place-${p.type}${p.favourite ? '-fav' : ''}`, favourite: p.favourite },
  geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
})) });

// GPX 1.1 waypoints. Type and comment use the standard <type> and <desc>;
// "favourite" is a Terra extension (ignored by other apps).
const SYMBOLS = { place: 'Flag, Blue', summit: 'Summit', hut: 'Lodge', water: 'Drinking Water', viewpoint: 'Scenic Area', camp: 'Campground', parking: 'Parking Area', food: 'Restaurant', photo: 'Scenic Area', danger: 'Danger Area' };
export function placesGPX(places, name = 'Terra places') {
  const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const wpt = p => [
    `  <wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">`,
    Number.isFinite(p.elevation) ? `    <ele>${p.elevation}</ele>` : '',
    `    <time>${new Date(p.created).toISOString()}</time>`,
    `    <name>${esc(placeTitle(p))}</name>`,
    p.comment ? `    <desc>${esc(p.comment)}</desc>` : '',
    `    <sym>${SYMBOLS[p.type]}</sym>`,
    `    <type>${esc(placeType(p.type).label)}</type>`,
    `    <extensions><terra:favourite>${p.favourite}</terra:favourite></extensions>`,
    '  </wpt>',
  ].filter(Boolean).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Terra" xmlns="http://www.topografix.com/GPX/1/1" xmlns:terra="https://terra.app/gpx/1">\n  <metadata><name>${esc(name)}</name></metadata>\n${places.map(wpt).join('\n')}\n</gpx>\n`;
}
// Waypoints from a GPX or KML text → place records (not yet saved).
export function waypointPlaces(text) {
  return parseWaypoints(text).map(w => {
    const type = PLACE_TYPES.find(t => [t.key, t.label.toLowerCase()].includes(w.type.trim().toLowerCase()))?.key
      || guessType(w.type, w.symbol, w.name);
    return { lat: w.lat, lon: w.lon, elevation: w.ele, name: w.name, comment: w.comment, type, favourite: w.favourite };
  });
}

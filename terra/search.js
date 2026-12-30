// Search for named summits, huts, places and water within 150 km of a point
// (map centre or panorama viewpoint). Sources: the terrain-name catalogue
// (from a saved area's offline package, Coelum's cache or the network) plus
// names in the map tiles already loaded. Shared by the map and the panorama.
// Huts and bivouacs also come from Terra's hut files (see trails.js).
// On the map, a globe switch adds worldwide names from Photon (online only).
import { readLink } from './share.js';
import { parseCoordinates, parseShortPlusCode, formatCoordinates } from './coordinates.js';
import './trails.js';
import { SERVICE_KINDS } from './model.js';
import { t, getLocale } from '../js/i18n.js';
import { terrainFeaturePosition, terrainFeatureGroup } from '../js/terrainfeatures.js';

export const KINDS = { MT: 'Mountain', PK: 'Peak', HLL: 'Hill', VLC: 'Volcano', PPL: 'Town or village', LK: 'Lake', STM: 'River', SEA: 'Sea', HUT: 'Mountain hut', PASS: 'Pass', SPR: 'Spring', H2O: 'Drinking water', VIEW: 'Viewpoint', SHEL: 'Shelter', GLC: 'Glacier', LOC: 'Locality', FARM: 'Farm or alpine pasture', QTR: 'Quarter' };
const GROUP_COLORS = { peaks: '#8a5a2b', settlements: '#7a4fb0', water: '#1f6fc4', cabins: '#c3362d', services: '#c8701e' };
// Hotels and restaurants: found by name, but listed after the landscape and
// settlements, whose names many of them borrow.
const SERVICES = new Set(SERVICE_KINDS);
const SERVICE_PENALTY = 60000;
// Localities, farms and quarters: many, and often named after a town or summit
// nearby: those go first unless this much farther away, and a locality's
// distance counts twice.
const LOCALITIES = new Set(['LOC', 'FARM', 'QTR']);
const LOCALITY_PENALTY = 15000;
const HUT_LABELS = { wilderness_hut: 'Bivouac / unstaffed hut', basic_hut: 'Basic hut / shelter' };
export const fold = text => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// In the interface's language ("SW": "SO" in Italian), as in the panorama.
const compass = az => t('N NE E SE S SW W NW').split(' ')[Math.round(((az % 360) + 360) % 360 / 45) % 8];
const formatKm = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km`;

// Score a name for a query: whole-name prefix, then word prefixes, then
// substring. Every query word must match. Lower is better; null = no match.
export function matchScore(name, query) {
  const n = fold(name), words = fold(query).split(/[\s,'’-]+/).filter(Boolean);
  if (!words.length) return null;
  const parts = n.split(/[\s,'’/()-]+/).filter(Boolean);
  let score = 0;
  for (const w of words) {
    if (parts.some(p => p === w)) score += 0;
    else if (parts.some(p => p.startsWith(w))) score += 1;
    else if (n.includes(w)) score += 3;
    else return null;
  }
  if (n.startsWith(fold(query).trim())) score -= 2;
  return score;
}
export function rankResults(features, query, center, limit = 40) {
  const seen = new Map(), out = [], localities = [], services = [];
  // Localities, then hotels and restaurants last: of a hut that is also mapped as a pasture or a restaurant, the hut stays.
  const add = f => {
    const score = matchScore(f.name, query);
    if (score === null) return;
    const { distance, az } = terrainFeaturePosition(center, f.lat, f.lon);
    // Prefer near results, and summits with known elevation a little.
    const group = f.group || terrainFeatureGroup(f);
    const rank = score * 40000 + distance - (group === 'peaks' && Number.isFinite(f.elevation) ? 2000 : 0) + (group === 'services' ? SERVICE_PENALTY : LOCALITIES.has(f.code) ? LOCALITY_PENALTY + distance : 0);
    const key = fold(f.name), same = seen.get(key);
    // Catalogue and map tiles often hold the same place: keep one.
    if (same?.some(o => terrainFeaturePosition([o.lat, o.lon], f.lat, f.lon).distance < 400)) return;
    seen.set(key, [...(same || []), f]);
    out.push({ ...f, group, distance, az, rank });
  };
  for (const f of features) if (f?.name) { if (f.group === 'services') services.push(f); else if (LOCALITIES.has(f.code)) localities.push(f); else add(f); }
  localities.forEach(add);
  services.forEach(add);
  return out.sort((a, b) => a.rank - b.rank).slice(0, limit);
}
// Map-tile features (OpenMapTiles) in the catalogue's shape.
export function tileFeature(f) {
  const p = f.properties, [lon, lat] = f.geometry.type === 'Point' ? f.geometry.coordinates : [];
  const name = p['name:latin'] || p.name;
  if (!name || !Number.isFinite(lat)) return null;
  const layer = f.sourceLayer || f.layer?.['source-layer'];
  let code = null;
  if (layer === 'mountain_peak') code = p.class === 'saddle' ? 'PASS' : 'PK';
  else if (layer === 'place') code = 'PPL';
  else if (layer === 'water_name') code = 'LK';
  else if (layer === 'poi') code = { alpine_hut: 'HUT', wilderness_hut: 'HUT', shelter: 'SHEL', spring: 'SPR', drinking_water: 'H2O', viewpoint: 'VIEW' }[p.subclass] || { alpine_hut: 'HUT', wilderness_hut: 'HUT', shelter: 'SHEL', drinking_water: 'H2O' }[p.class] || null;
  const service = !code && layer === 'poi' && SERVICES.has(p.subclass);
  if (!code && !service) return null;
  const elevation = Number.isFinite(+p.ele) && p.ele !== null && p.ele !== '' ? +p.ele : null;
  const group = service ? 'services' : codeGroup(code), kindLabel = service ? humanize(p.subclass) : HUT_LABELS[p.shelter_type] || HUT_LABELS[p.subclass];
  return { ...(kindLabel ? { kindLabel } : {}), key: `map:${code || p.subclass}:${lat.toFixed(5)},${lon.toFixed(5)}`, name, lat, lon, elevation, code, group, source: 'map' };
}

const codeGroup = code => code === 'PPL' || LOCALITIES.has(code) ? 'settlements' : ['LK', 'STM', 'SEA', 'SPR', 'H2O', 'GLC'].includes(code) ? 'water' : ['HUT', 'SHEL'].includes(code) ? 'cabins' : 'peaks';

// --- Huts and bivouacs from Terra's hut files, one per z8 cell. `readCell(x, y)`
// gives a cell's huts ([] where there is none); a hut near a cell edge is in both.
const HUT_RADIUS = 150000, Z14_UNITS = 2 ** 26, GEONAMES_SAME = 300;
export async function hutsAround(center, readCell) {
  const { cellsFor, HUT_KINDS } = globalThis.TerraTrails;
  const dLat = HUT_RADIUS / 111195, north = Math.min(85, center[0] + dLat), south = Math.max(-85, center[0] - dLat);
  const dLon = Math.min(179, dLat / Math.cos(Math.max(Math.abs(north), Math.abs(south)) * Math.PI / 180));
  const cells = new Map(cellsFor([center[1] - dLon, south, center[1] + dLon, north]).map(c => [c.key, c]));
  const lists = await Promise.all([...cells.values()].map(c => readCell(c.x, c.y).catch(() => [])));
  const huts = new Map();
  for (const { kind, ele, name, x, y } of lists.flat()) {
    if (!name) continue;
    const lon = x / Z14_UNITS * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / Z14_UNITS))) * 180 / Math.PI;
    if (terrainFeaturePosition(center, lat, lon).distance > HUT_RADIUS) continue;
    const kindLabel = HUT_LABELS[HUT_KINDS[kind]], key = `hut:${x},${y}`;
    huts.set(key, { key, name, lat, lon, elevation: ele, code: kind === 3 ? 'SHEL' : 'HUT', group: 'cabins', source: 'OpenStreetMap', ...(kindLabel ? { kindLabel } : {}) });
  }
  return [...huts.values()];
}
// The catalogue with these huts; GeoNames' own copy of one (often spelled
// differently) is left out.
export function withHuts(features, huts) {
  const grid = new Map(), cell = (lat, lon) => `${Math.floor(lat * 100)},${Math.floor(lon * 100)}`;
  for (const h of huts) { const k = cell(h.lat, h.lon); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(h); }
  const known = f => {
    for (const a of [-.01, 0, .01]) for (const b of [-.01, 0, .01]) if (grid.get(cell(f.lat + a, f.lon + b))?.some(h => terrainFeaturePosition([h.lat, h.lon], f.lat, f.lon).distance < GEONAMES_SAME)) return true;
    return false;
  };
  return [...features.filter(f => f.code !== 'HUT' || !known(f)), ...huts];
}

// Loads the names around a point, telling `onPartial` what is there so far: on
// a first search the towns and summits take much longer than all the rest.
// `loadNames(center, onFirst)` gives { features, note }, `loadHuts(center)` a list.
export const catalogueLoader = ({ loadNames, loadHuts }) => async (center, onPartial = () => {}) => {
  let features = [], huts = [];
  const show = () => onPartial(withHuts(features, huts));
  const [names] = await Promise.allSettled([
    loadNames(center, first => { features = first; show(); }).then(all => { features = all.features; show(); return all; }),
    loadHuts(center).then(found => { huts = found; show(); }),
  ]);
  if (names.status === 'rejected') throw names.reason;
  return { ...names.value, features: withHuts(features, huts) };
};

// --- Worldwide names: Photon, komoot's OpenStreetMap geocoder (CORS, word
// prefixes, results biased towards the map centre). Public fair-use server:
// queries wait for a typing pause and repeat queries come from memory.
export const PHOTON_URL = 'https://photon.komoot.io/api/';
// OSM tags Photon may return (alternatives); everything else is left out.
const PHOTON_TAGS = ['natural', 'place', 'water', 'waterway', 'mountain_pass', 'tourism:alpine_hut', 'tourism:wilderness_hut', 'amenity:shelter', 'tourism:viewpoint', 'amenity:drinking_water', 'tourism:hotel', 'tourism:motel', 'tourism:hostel', 'tourism:guest_house', 'tourism:chalet', 'amenity:restaurant'];
const PHOTON_CODES = {
  'natural:peak': 'PK', 'natural:volcano': 'VLC', 'natural:hill': 'HLL', 'natural:saddle': 'PASS', 'natural:water': 'LK', 'natural:spring': 'SPR', 'natural:glacier': 'GLC', 'natural:bay': 'SEA', 'natural:strait': 'SEA',
  'waterway:river': 'STM', 'waterway:stream': 'STM', 'waterway:canal': 'STM', 'place:sea': 'SEA', 'place:ocean': 'SEA',
  'tourism:alpine_hut': 'HUT', 'tourism:wilderness_hut': 'HUT', 'amenity:shelter': 'SHEL', 'tourism:viewpoint': 'VIEW', 'amenity:drinking_water': 'H2O',
};
const SETTLEMENTS = new Set(['city', 'town', 'village', 'hamlet', 'municipality', 'locality', 'suburb', 'quarter', 'neighbourhood', 'borough', 'isolated_dwelling']);
const humanize = value => { const s = String(value || '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
// Country names in the interface's language (English by default).
const countryNames = new Map();
const countryName = code => {
  const language = getLocale() || 'en';
  try {
    if (!countryNames.has(language)) countryNames.set(language, new Intl.DisplayNames([language], { type: 'region' }));
    return countryNames.get(language).of(code.toUpperCase());
  } catch { return null; }
};
// Photon names in English, German or French when the browser prefers one
// of them (the only languages it accepts), otherwise English.
export function photonLanguage(languages = globalThis.navigator?.languages || []) {
  for (const l of languages) { const c = String(l).slice(0, 2).toLowerCase(); if (['en', 'de', 'fr'].includes(c)) return c; }
  return 'en';
}
// A Photon GeoJSON feature in the catalogue's shape, or null.
export function photonFeature(f) {
  const p = f?.properties || {}, [lon, lat] = f?.geometry?.coordinates || [];
  if (!p.name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const key = p.osm_key, value = p.osm_value;
  const code = PHOTON_CODES[`${key}:${value}`] || (key === 'water' ? 'LK' : key === 'mountain_pass' ? 'PASS' : key === 'place' && SETTLEMENTS.has(value) ? 'PPL' : null);
  const service = ['tourism', 'amenity'].includes(key) && SERVICES.has(value);
  if (!code && !service && !['natural', 'place', 'water', 'waterway'].includes(key)) return null;
  const group = service ? 'services' : code ? codeGroup(code) : key === 'place' ? 'settlements' : key === 'natural' ? 'peaks' : 'water';
  const country = (p.countrycode && countryName(p.countrycode)) || p.country;
  const region = [p.state || p.county, country].filter((v, i, all) => v && all.indexOf(v) === i).join(', ');
  // Photon's extent is [west, north, east, south].
  const e = p.extent, bounds = Array.isArray(e) && e.length === 4 && e.every(Number.isFinite) ? [[e[0], e[3]], [e[2], e[1]]] : null;
  return { key: `world:${p.osm_type}${p.osm_id}`, name: p.name, lat, lon, elevation: null, code, group, kindLabel: code ? null : humanize(value), region, bounds, source: 'world' };
}
// Worldwide names for a query, near `center` first. Merges Photon's
// duplicates (a village and its municipality, a river's segments).
export async function searchWorld(query, center, { signal, fetchImpl = fetch, limit = 40 } = {}) {
  const url = new URL(PHOTON_URL);
  url.searchParams.set('q', query); url.searchParams.set('limit', limit); url.searchParams.set('lang', photonLanguage());
  if (center) { url.searchParams.set('lat', center[0].toFixed(3)); url.searchParams.set('lon', center[1].toFixed(3)); }
  for (const tag of PHOTON_TAGS) url.searchParams.append('osm_tag', tag);
  const response = await fetchImpl(url, { signal });
  if (!response.ok) throw new Error(`Photon: HTTP ${response.status}`);
  // Hotels and restaurants go after the places that carry the name, before
  // Photon's looser matches, nearest first. Its first answer stays: "Firenze" finds Florence.
  const tier = (f, i) => f.group === 'services' ? 1 : i === 0 || matchScore(f.name, query) !== null ? 0 : 2;
  const found = ((await response.json()).features || []).map(photonFeature).filter(Boolean).map((f, i) => [tier(f, i), f, center && f.group === 'services' ? terrainFeaturePosition(center, f.lat, f.lon).distance : 0]).sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const out = [];
  for (const [, feature] of found) {
    if (feature.group === 'services' && out.some(o => fold(o.name) === fold(feature.name) && terrainFeaturePosition([o.lat, o.lon], feature.lat, feature.lon).distance < 400)) continue;
    if (!out.some(o => fold(o.name) === fold(feature.name) && o.group === feature.group && terrainFeaturePosition([o.lat, o.lon], feature.lat, feature.lon).distance < (feature.group === 'services' ? 400 : 3000))) out.push(feature);
  }
  return out;
}

// --- The place of a short Plus Code ("Milan, Metropolitan City of Milan,
// Italy"). Photon finds the town only without what follows it, which then
// tells apart towns of the same name.
const townOf = place => place.split(',')[0].trim();
export function plusCodeTowns(features, place, limit = 3) {
  const town = fold(townOf(place)), rest = fold(place).split(/[^\p{L}\p{N}]+/u);
  const named = f => fold(f.name).split(/\s+[-–]\s+|\s*\/\s*/).includes(town);
  const agrees = f => fold(f.region || '').split(/[^\p{L}\p{N}]+/u).filter(w => w && rest.includes(w)).length;
  // Photon's first answer stays under another name: "Milano" finds Milan.
  return features.filter(f => f.code === 'PPL').filter((f, i) => (i === 0 && f.source === 'world') || named(f))
    .sort((a, b) => agrees(b) - agrees(a)).slice(0, limit);
}

// --- Recent searches: the results chosen last, newest first.
const RECENT_LIMIT = 8, SEARCH_RADIUS = 150000;
const RECENT_FIELDS = ['key', 'name', 'lat', 'lon', 'elevation', 'code', 'group', 'kindLabel', 'region', 'bounds', 'color', 'placeId', 'source'];
const samePlace = (a, b) => a.placeId || b.placeId ? a.placeId === b.placeId : fold(a.name) === fold(b.name) && terrainFeaturePosition([a.lat, a.lon], b.lat, b.lon).distance < 400;
const validRecent = list => (Array.isArray(list) ? list : []).filter(f => f && typeof f.name === 'string' && f.name && Number.isFinite(f.lat) && Number.isFinite(f.lon));
export function addRecent(list, feature) {
  const kept = Object.fromEntries(RECENT_FIELDS.filter(k => feature[k] !== undefined && feature[k] !== null).map(k => [k, feature[k]]));
  return [kept, ...validRecent(list).filter(f => !samePlace(f, kept))].slice(0, RECENT_LIMIT);
}
export const removeRecent = (list, feature) => validRecent(list).filter(f => !(feature.key && f.key === feature.key) && !samePlace(f, feature));
// Those to show from `center`: all on the map, in the panorama (`world` false)
// only what the search there could find.
export function recentAround(list, center, { world = false } = {}) {
  return validRecent(list)
    .map(f => ({ ...f, elevation: f.elevation ?? null, ...terrainFeaturePosition(center, f.lat, f.lon) }))
    .filter(f => world || f.distance <= SEARCH_RADIUS);
}

export function createSearch({ loadCatalogue, searchWorld: findWorld = null, scope: initialScope = 'near', onScope = () => {}, recent = null }) {
  const root = document.getElementById('search'), input = document.getElementById('search-input'), list = document.getElementById('search-results'), hint = document.getElementById('search-hint');
  const scopeButton = document.getElementById('search-scope');
  let context = null, catalogue = [], extra = [], loading = null, cacheKey = null, cached = [];
  // Worldwide: the last answer (kept while the next query is typed), its
  // key, a session cache, and the pending request.
  let scope = initialScope === 'world' ? 'world' : 'near', world = { key: null, results: [], error: '' }, worldPending = false, worldTimer = null, worldJob = null;
  const worldCache = new Map();
  const worldwide = () => !!(context?.world && findWorld && scope === 'world');
  const worldKey = query => `${Math.round(context.center[0] * 2)}/${Math.round(context.center[1] * 2)}|${fold(query)}`;
  // A short Plus Code looks its town up online in either scope.
  const shortCode = query => context && !context.visible ? parseShortPlusCode(query) : null;
  const codeKey = code => `code:${worldKey(townOf(code.place))}`;
  const showScope = () => {
    scopeButton.hidden = !(context?.world && findWorld);
    scopeButton.setAttribute('aria-pressed', String(scope === 'world'));
    scopeButton.title = scope === 'world' ? 'Searching worldwide (online). Tap to search within 150 km' : 'Searching within 150 km. Tap to search worldwide (online)';
    input.placeholder = context?.visible ? 'Visible summits, places, huts…' : worldwide() ? 'Names or coordinates worldwide…' : 'Names or coordinates…';
  };
  function requestWorld() {
    clearTimeout(worldTimer); worldJob?.abort(); worldJob = null; worldPending = false;
    const code = shortCode(input.value), query = code ? townOf(code.place) : input.value.trim();
    if (parseCoordinates(query) || !(code ? context.world && findWorld : worldwide()) || fold(query).length < 3) return;
    const key = code ? codeKey(code) : worldKey(query);
    if (worldCache.has(key)) { world = { key, results: worldCache.get(key), error: '' }; return; }
    if (!navigator.onLine) { world = { key, results: [], error: 'Worldwide search needs a connection' }; return; }
    worldPending = true;
    worldTimer = setTimeout(async () => {
      const job = worldJob = new AbortController();
      try {
        const results = await findWorld(query, context.center, { signal: job.signal });
        worldCache.set(key, results);
        if (worldJob === job) world = { key, results, error: '' };
      } catch {
        if (job.signal.aborted) return;
        world = { key, results: [], error: navigator.onLine ? 'Worldwide search is unavailable right now' : 'Worldwide search needs a connection' };
      }
      if (worldJob !== job) return;
      worldJob = null; worldPending = false; render();
    }, 350);
  }
  // Up to three of your places and names on the loaded map, then worldwide
  // ones not already listed (Photon itself favours places near the centre).
  function worldResults(query) {
    const near = rankResults(extra, query, context.center, 3);
    const key = worldKey(query), current = world.key === key;
    // While a longer query is pending, the previous answer filtered to it.
    const far = (current ? world.results : world.results.filter(f => matchScore(f.name, query) !== null))
      .filter(f => !near.some(o => fold(o.name) === fold(f.name) && terrainFeaturePosition([o.lat, o.lon], f.lat, f.lon).distance < 2000))
      .map(f => ({ ...f, ...terrainFeaturePosition(context.center, f.lat, f.lon) }));
    const results = [...near, ...far];
    const short = fold(query).length < 3;
    const empty = short ? 'Type at least 3 letters to search worldwide' : worldPending ? 'Searching worldwide…' : current && world.error ? world.error : `Nothing called “${query}” found worldwide`;
    return { results, hint: results.length ? (current && world.error ? `${world.error}; only your places and names on the map are listed.` : '') : `${empty}.` };
  }
  // A short Plus Code near each town its place may be; without an answer from
  // Photon, near those of that name in the catalogue and on the map.
  function codeResults(code) {
    const current = world.key === codeKey(code), online = current ? plusCodeTowns(world.results, code.place) : [];
    const towns = online.length || worldPending ? online : plusCodeTowns(rankResults([...extra, ...catalogue], townOf(code.place), context.center), code.place);
    const results = new Map();
    for (const f of towns) {
      const point = code.near(f.lat, f.lon), key = `coordinates:${point}`;
      if (!results.has(key)) results.set(key, pointResult(point, [f.name, f.region].filter(Boolean).join(', ')));
    }
    const empty = fold(townOf(code.place)).length < 3 ? 'Type at least 3 letters to search worldwide' : worldPending ? 'Searching worldwide…' : current && world.error ? world.error : `Nothing called “${townOf(code.place)}” found worldwide`;
    return { results: [...results.values()], hint: results.size ? '' : `${empty}.` };
  }
  const pointResult = ([lat, lon], region) => ({ key: `coordinates:${lat},${lon}`, lat, lon, name: formatCoordinates([lat, lon]), kindLabel: 'Coordinates', ...(region ? { region } : {}), elevation: null, source: 'coordinates', ...terrainFeaturePosition(context.center, lat, lon) });
  // Those of the recent searches that are visible, as the panorama knows them.
  const visibleRecent = list => list.flatMap(f => catalogue.find(o => o.key === f.key) || catalogue.find(o => samePlace(o, f)) || []).map(f => ({ ...f, ...terrainFeaturePosition(context.center, f.lat, f.lon) }));
  const CHECKING = 'Checking what is visible from here…';
  const render = () => {
    if (!context) return;
    const query = input.value.trim();
    list.replaceChildren();
    if (!query) {
      hint.textContent = worldwide() ? (navigator.onLine ? 'Summits, huts, towns, lakes and rivers anywhere in the world.' : 'Worldwide search needs a connection; your places and names on the map are still searched.') : loading ? context.visible ? CHECKING : 'Loading names within 150 km…' : context.note;
      const past = !recent ? [] : context.visible ? visibleRecent(recentAround(recent.load(), context.center)) : recentAround(recent.load(), context.center, { world: context.world });
      if (!past.length) return;
      const head = document.createElement('li'), title = document.createElement('span'), clear = document.createElement('button');
      head.className = 'heading'; title.textContent = 'Recent searches';
      clear.type = 'button'; clear.textContent = 'Clear'; clear.setAttribute('aria-label', 'Clear recent searches');
      clear.onclick = () => { recent.save([]); render(); input.focus(); };
      head.append(title, clear); list.append(head);
      // Only the catalogue's keys tell whether the panorama shows a place.
      showResults(past.map(f => f.key?.startsWith('terrain:') ? context.decorate(f) : f), { removable: true });
      return;
    }
    let results;
    const coordinates = !context.visible && parseCoordinates(query), code = shortCode(query);
    if (context.visible) {
      results = rankResults(catalogue, query, context.center);
      hint.textContent = loading ? CHECKING : results.length ? '' : `Not visible: no summit, place or hut called “${query}” can be seen from here.${context.offlineNote ? ` ${context.offlineNote}.` : ''}`;
    }
    else if (coordinates) {
      results = [pointResult(coordinates)];
      hint.textContent = '';
    }
    else if (code) ({ results, hint: hint.textContent } = codeResults(code));
    else if (worldwide()) ({ results, hint: hint.textContent } = worldResults(query));
    else {
      results = rankResults([...extra, ...catalogue], query, context.center);
      hint.textContent = results.length && !loading ? '' : loading ? 'Loading names within 150 km…' : `Nothing called “${query}” within 150 km${context.offlineNote ? `. ${context.offlineNote}` : ''}.`;
    }
    showResults(results.map(context.decorate));
  };
  function showResults(results, { removable = false } = {}) {
    for (const f of results) {
      const li = document.createElement('li'), b = document.createElement('button'), dot = document.createElement('i'), text = document.createElement('span'), name = document.createElement('b'), meta = document.createElement('small');
      b.type = 'button';
      const group = f.group || terrainFeatureGroup(f);
      dot.style.background = f.color || GROUP_COLORS[group] || '#5a6b55';
      name.textContent = f.name;
      meta.textContent = [f.kindLabel || KINDS[f.code] || 'Place', Number.isFinite(f.elevation) ? `${Math.round(f.elevation).toLocaleString()} m` : null, f.region || null, `${formatKm(f.distance)} ${compass(f.az)}`, f.hidden ? 'hidden from here' : null].filter(Boolean).join(' · ');
      text.append(name, meta); b.append(dot, text);
      b.onclick = () => { const pick = context.onPick; recent?.save(addRecent(recent.load(), f)); close(); pick({ ...f, group, kind: f.kindLabel || KINDS[f.code] || 'Place' }); };
      li.append(b);
      if (removable) {
        const remove = document.createElement('button');
        remove.type = 'button'; remove.className = 'remove'; remove.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>';
        remove.setAttribute('aria-label', `Remove “${f.name}” from recent searches`);
        remove.onclick = () => { recent.save(removeRecent(recent.load(), f)); render(); input.focus(); };
        li.className = 'recent'; li.append(remove);
      }
      list.append(li);
    }
  }
  input.addEventListener('input', () => {
    // A pasted Terra link opens what it shares (and is not looked up online).
    const link = context?.onLink && readLink(input.value);
    if (link) { const { onLink } = context; close(); onLink(link); return; }
    requestWorld(); render();
  });
  scopeButton.onclick = () => {
    scope = scope === 'world' ? 'near' : 'world'; onScope(scope);
    showScope(); requestWorld(); render(); input.focus();
  };
  input.addEventListener('keydown', event => { if (event.key === 'Enter' && input.value.trim()) list.querySelector('button')?.click(); if (event.key === 'Escape') { event.stopPropagation(); close(); } });
  document.getElementById('search-close').onclick = () => close();
  function close() { if (!context) return; clearTimeout(worldTimer); worldJob?.abort(); worldJob = null; worldPending = false; root.hidden = true; context = null; input.blur(); document.body.classList.remove('searching'); }
  // `world`: offer the worldwide switch (the map; not the panorama).
  // `onLink`: takes a pasted Terra link (share.js).
  // `visible`: searches nothing but the places it gives, those seen from the
  // panorama: visible(onPartial) resolves to { features, note }.
  async function open({ center, extra: more = [], onPick, onLink = null, decorate = f => f, note = 'Summits, huts, towns, lakes and rivers within 150 km.', world: worldOffered = false, visible = null }) {
    context = { center, visible, onPick, onLink, decorate, note, offlineNote: '', world: worldOffered };
    extra = more; root.hidden = false; document.body.classList.add('searching');
    input.value = ''; showScope(); render(); input.focus();
    // Catalogue around this point, reused while the centre moves < ~15 km.
    const key = `${Math.round(center[0] * 8)}/${Math.round(center[1] * 8)}`;
    if (key === cacheKey && !visible) { loading = null; catalogue = cached; render(); return; }
    catalogue = [];
    // What has arrived so far is searched while the rest loads.
    const job = loading = (visible || (partial => loadCatalogue(center, partial)))(features => { if (loading === job) { catalogue = features; render(); } }).then(({ features, note: offlineNote }) => {
      if (loading !== job) return;
      catalogue = features;
      // An incomplete list is loaded again next time.
      if (!offlineNote) { if (visible) return; cacheKey = key; cached = features; } else if (context) context.offlineNote = offlineNote;
    }).catch(() => { if (loading === job && context) context.offlineNote = catalogue.length ? 'Some names could not be loaded' : 'Name catalogue unavailable offline here; only names on the loaded map are searched'; })
      .finally(() => { if (loading === job) loading = null; render(); });
    render();
  }
  return { open, close, isOpen: () => !!context };
}

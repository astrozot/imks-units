// Search for named summits, huts, places and water within 150 km of a point
// (map centre or panorama viewpoint). Sources: the terrain-name catalogue
// (from a saved area's offline package, Coelum's cache or the network) plus
// names in the map tiles already loaded. Shared by the map and the panorama.
// On the map, a globe switch adds worldwide names from Photon (online only).
import { parseCoordinates, formatCoordinates } from './coordinates.js';
import { t, getLocale } from '../js/i18n.js';
import { terrainFeaturePosition, terrainFeatureGroup } from '../js/terrainfeatures.js';

export const KINDS = { MT: 'Mountain', PK: 'Peak', HLL: 'Hill', VLC: 'Volcano', PPL: 'Town or village', LK: 'Lake', STM: 'River', SEA: 'Sea', HUT: 'Mountain hut', PASS: 'Pass', SPR: 'Spring', H2O: 'Drinking water', VIEW: 'Viewpoint', SHEL: 'Shelter', GLC: 'Glacier' };
const GROUP_COLORS = { peaks: '#8a5a2b', settlements: '#7a4fb0', water: '#1f6fc4', cabins: '#c3362d' };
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
  const seen = new Map(), out = [];
  for (const f of features) {
    if (!f?.name) continue;
    const score = matchScore(f.name, query);
    if (score === null) continue;
    const { distance, az } = terrainFeaturePosition(center, f.lat, f.lon);
    // Prefer near results, and summits with known elevation a little.
    const group = f.group || terrainFeatureGroup(f);
    const rank = score * 40000 + distance - (group === 'peaks' && Number.isFinite(f.elevation) ? 2000 : 0);
    const key = fold(f.name), same = seen.get(key);
    // Catalogue and map tiles often hold the same place: keep one.
    if (same?.some(o => terrainFeaturePosition([o.lat, o.lon], f.lat, f.lon).distance < 400)) continue;
    seen.set(key, [...(same || []), f]);
    out.push({ ...f, group, distance, az, rank });
  }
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
  else if (layer === 'poi') code = { alpine_hut: 'HUT', wilderness_hut: 'HUT', shelter: 'SHEL', spring: 'SPR', drinking_water: 'H2O', viewpoint: 'VIEW' }[p.subclass] || { alpine_hut: 'HUT', wilderness_hut: 'HUT', shelter: 'SHEL', drinking_water: 'H2O' }[p.class];
  if (!code) return null;
  const elevation = Number.isFinite(+p.ele) && p.ele !== null && p.ele !== '' ? +p.ele : null;
  const group = codeGroup(code);
  return { key: `map:${code}:${lat.toFixed(5)},${lon.toFixed(5)}`, name, lat, lon, elevation, code, group, source: 'map' };
}

const codeGroup = code => code === 'PPL' ? 'settlements' : ['LK', 'STM', 'SEA', 'SPR', 'H2O', 'GLC'].includes(code) ? 'water' : ['HUT', 'SHEL'].includes(code) ? 'cabins' : 'peaks';

// --- Worldwide names: Photon, komoot's OpenStreetMap geocoder (CORS, word
// prefixes, results biased towards the map centre). Public fair-use server:
// queries wait for a typing pause and repeat queries come from memory.
export const PHOTON_URL = 'https://photon.komoot.io/api/';
// OSM tags Photon may return (alternatives); everything else is left out.
const PHOTON_TAGS = ['natural', 'place', 'water', 'waterway', 'mountain_pass', 'tourism:alpine_hut', 'tourism:wilderness_hut', 'amenity:shelter', 'tourism:viewpoint', 'amenity:drinking_water'];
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
  if (!code && !['natural', 'place', 'water', 'waterway'].includes(key)) return null;
  const group = code ? codeGroup(code) : key === 'place' ? 'settlements' : key === 'natural' ? 'peaks' : 'water';
  const country = (p.countrycode && countryName(p.countrycode)) || p.country;
  const region = [p.state || p.county, country].filter((v, i, all) => v && all.indexOf(v) === i).join(', ');
  // Photon's extent is [west, north, east, south].
  const e = p.extent, bounds = Array.isArray(e) && e.length === 4 && e.every(Number.isFinite) ? [[e[0], e[3]], [e[2], e[1]]] : null;
  return { key: `world:${p.osm_type}${p.osm_id}`, name: p.name, lat, lon, elevation: null, code, group, kindLabel: code ? null : humanize(value), region, bounds, source: 'world' };
}
// Worldwide names for a query, near `center` first. Merges Photon's
// duplicates (a village and its municipality, a river's segments).
export async function searchWorld(query, center, { signal, fetchImpl = fetch, limit = 20 } = {}) {
  const url = new URL(PHOTON_URL);
  url.searchParams.set('q', query); url.searchParams.set('limit', limit); url.searchParams.set('lang', photonLanguage());
  if (center) { url.searchParams.set('lat', center[0].toFixed(3)); url.searchParams.set('lon', center[1].toFixed(3)); }
  for (const tag of PHOTON_TAGS) url.searchParams.append('osm_tag', tag);
  const response = await fetchImpl(url, { signal });
  if (!response.ok) throw new Error(`Photon: HTTP ${response.status}`);
  const out = [];
  for (const f of (await response.json()).features || []) {
    const feature = photonFeature(f);
    if (feature && !out.some(o => fold(o.name) === fold(feature.name) && o.group === feature.group && terrainFeaturePosition([o.lat, o.lon], feature.lat, feature.lon).distance < 3000)) out.push(feature);
  }
  return out;
}

export function createSearch({ loadCatalogue, searchWorld: findWorld = null, scope: initialScope = 'near', onScope = () => {} }) {
  const root = document.getElementById('search'), input = document.getElementById('search-input'), list = document.getElementById('search-results'), hint = document.getElementById('search-hint');
  const scopeButton = document.getElementById('search-scope');
  let context = null, catalogue = [], extra = [], loading = null, cacheKey = null, cached = [];
  // Worldwide: the last answer (kept while the next query is typed), its
  // key, a session cache, and the pending request.
  let scope = initialScope === 'world' ? 'world' : 'near', world = { key: null, results: [], error: '' }, worldPending = false, worldTimer = null, worldJob = null;
  const worldCache = new Map();
  const worldwide = () => !!(context?.world && findWorld && scope === 'world');
  const worldKey = query => `${Math.round(context.center[0] * 2)}/${Math.round(context.center[1] * 2)}|${fold(query)}`;
  const showScope = () => {
    scopeButton.hidden = !(context?.world && findWorld);
    scopeButton.setAttribute('aria-pressed', String(scope === 'world'));
    scopeButton.title = scope === 'world' ? 'Searching worldwide (online). Tap to search within 150 km' : 'Searching within 150 km. Tap to search worldwide (online)';
    input.placeholder = worldwide() ? 'Names or coordinates worldwide…' : 'Names or coordinates…';
  };
  function requestWorld() {
    clearTimeout(worldTimer); worldJob?.abort(); worldJob = null; worldPending = false;
    const query = input.value.trim();
    if (parseCoordinates(query) || !worldwide() || fold(query).length < 3) return;
    const key = worldKey(query);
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
  const render = () => {
    if (!context) return;
    const query = input.value.trim();
    list.replaceChildren();
    if (!query) {
      hint.textContent = worldwide() ? (navigator.onLine ? 'Summits, huts, towns, lakes and rivers anywhere (OpenStreetMap, via Photon).' : 'Worldwide search needs a connection; your places and names on the map are still searched.') : loading ? 'Loading names within 150 km…' : context.note;
      return;
    }
    let results;
    const coordinates = parseCoordinates(query);
    if (coordinates) {
      const [lat, lon] = coordinates;
      results = [{ key: `coordinates:${lat},${lon}`, lat, lon, name: formatCoordinates(coordinates), kindLabel: 'Coordinates', elevation: null, source: 'coordinates', ...terrainFeaturePosition(context.center, lat, lon) }];
      hint.textContent = '';
    }
    else if (worldwide()) ({ results, hint: hint.textContent } = worldResults(query));
    else {
      results = rankResults([...extra, ...catalogue], query, context.center);
      hint.textContent = results.length ? '' : loading ? 'Loading names within 150 km…' : `Nothing called “${query}” within 150 km${context.offlineNote ? `. ${context.offlineNote}` : ''}.`;
    }
    results = results.map(context.decorate);
    for (const f of results) {
      const li = document.createElement('li'), b = document.createElement('button'), dot = document.createElement('i'), text = document.createElement('span'), name = document.createElement('b'), meta = document.createElement('small');
      b.type = 'button';
      const group = f.group || terrainFeatureGroup(f);
      dot.style.background = f.color || GROUP_COLORS[group] || '#5a6b55';
      name.textContent = f.name;
      meta.textContent = [f.kindLabel || KINDS[f.code] || 'Place', Number.isFinite(f.elevation) ? `${Math.round(f.elevation).toLocaleString()} m` : null, f.region || null, `${formatKm(f.distance)} ${compass(f.az)}`, f.hidden ? 'hidden from here' : null].filter(Boolean).join(' · ');
      text.append(name, meta); b.append(dot, text);
      b.onclick = () => { const pick = context.onPick; close(); pick({ ...f, group, kind: f.kindLabel || KINDS[f.code] || 'Place' }); };
      li.append(b); list.append(li);
    }
  };
  input.addEventListener('input', () => { requestWorld(); render(); });
  scopeButton.onclick = () => {
    scope = scope === 'world' ? 'near' : 'world'; onScope(scope);
    showScope(); requestWorld(); render(); input.focus();
  };
  input.addEventListener('keydown', event => { if (event.key === 'Enter') list.querySelector('button')?.click(); if (event.key === 'Escape') { event.stopPropagation(); close(); } });
  document.getElementById('search-close').onclick = () => close();
  function close() { if (!context) return; clearTimeout(worldTimer); worldJob?.abort(); worldJob = null; worldPending = false; root.hidden = true; context = null; input.blur(); document.body.classList.remove('searching'); }
  // `world`: offer the worldwide switch (the map; not the panorama).
  async function open({ center, extra: more = [], onPick, decorate = f => f, note = 'Summits, huts, towns, lakes and rivers within 150 km.', world: worldOffered = false }) {
    context = { center, onPick, decorate, note, offlineNote: '', world: worldOffered };
    extra = more; root.hidden = false; document.body.classList.add('searching');
    input.value = ''; showScope(); render(); input.focus();
    // Catalogue around this point, reused while the centre moves < ~15 km.
    const key = `${Math.round(center[0] * 8)}/${Math.round(center[1] * 8)}`;
    if (key === cacheKey) { catalogue = cached; render(); return; }
    catalogue = [];
    const job = loading = loadCatalogue(center).then(({ features, note: offlineNote }) => {
      if (loading !== job) return;
      cacheKey = key; cached = catalogue = features; if (context && offlineNote) context.offlineNote = offlineNote;
    }).catch(() => { if (context) context.offlineNote = 'Name catalogue unavailable offline here; only names on the loaded map are searched'; })
      .finally(() => { if (loading === job) loading = null; render(); });
    render();
  }
  return { open, close, isOpen: () => !!context };
}

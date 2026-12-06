// Search for named summits, huts, places and water within 150 km of a point
// (map centre or panorama viewpoint). Sources: the terrain-name catalogue
// (from a saved area's offline package, Coelum's cache or the network) plus
// names in the map tiles already loaded. Shared by the map and the panorama.
import { terrainFeaturePosition, terrainFeatureGroup } from '../js/terrainfeatures.js';

export const KINDS = { MT: 'Mountain', PK: 'Peak', HLL: 'Hill', VLC: 'Volcano', PPL: 'Town or village', LK: 'Lake', STM: 'River', SEA: 'Sea', HUT: 'Mountain hut', PASS: 'Pass', SPR: 'Spring', H2O: 'Drinking water', VIEW: 'Viewpoint', SHEL: 'Shelter' };
const GROUP_COLORS = { peaks: '#8a5a2b', settlements: '#7a4fb0', water: '#1f6fc4', cabins: '#c3362d' };
export const fold = text => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const compass = az => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((az % 360) + 360) % 360 / 45) % 8];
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
  const group = code === 'PPL' ? 'settlements' : ['LK', 'SPR', 'H2O'].includes(code) ? 'water' : ['HUT', 'SHEL'].includes(code) ? 'cabins' : 'peaks';
  return { key: `map:${code}:${lat.toFixed(5)},${lon.toFixed(5)}`, name, lat, lon, elevation, code, group, source: 'map' };
}

export function createSearch({ loadCatalogue }) {
  const root = document.getElementById('search'), input = document.getElementById('search-input'), list = document.getElementById('search-results'), hint = document.getElementById('search-hint');
  let context = null, catalogue = [], extra = [], loading = null, cacheKey = null, cached = [];
  const render = () => {
    if (!context) return;
    const query = input.value.trim();
    list.replaceChildren();
    if (!query) { hint.textContent = loading ? 'Loading names within 150 km…' : context.note; return; }
    const results = rankResults([...extra, ...catalogue], query, context.center).map(context.decorate);
    hint.textContent = results.length ? '' : loading ? 'Loading names within 150 km…' : `Nothing called “${query}” within 150 km${context.offlineNote ? `. ${context.offlineNote}` : ''}.`;
    for (const f of results) {
      const li = document.createElement('li'), b = document.createElement('button'), dot = document.createElement('i'), text = document.createElement('span'), name = document.createElement('b'), meta = document.createElement('small');
      b.type = 'button';
      const group = f.group || terrainFeatureGroup(f);
      dot.style.background = f.color || GROUP_COLORS[group] || '#5a6b55';
      name.textContent = f.name;
      meta.textContent = [f.kindLabel || KINDS[f.code] || 'Place', Number.isFinite(f.elevation) ? `${Math.round(f.elevation).toLocaleString()} m` : null, `${formatKm(f.distance)} ${compass(f.az)}`, f.hidden ? 'hidden from here' : null].filter(Boolean).join(' · ');
      text.append(name, meta); b.append(dot, text);
      b.onclick = () => { const pick = context.onPick; close(); pick({ ...f, group, kind: f.kindLabel || KINDS[f.code] || 'Place' }); };
      li.append(b); list.append(li);
    }
  };
  input.addEventListener('input', render);
  input.addEventListener('keydown', event => { if (event.key === 'Enter') list.querySelector('button')?.click(); if (event.key === 'Escape') { event.stopPropagation(); close(); } });
  document.getElementById('search-close').onclick = () => close();
  function close() { if (!context) return; root.hidden = true; context = null; input.blur(); document.body.classList.remove('searching'); }
  async function open({ center, extra: more = [], onPick, decorate = f => f, note = 'Summits, huts, towns, lakes and rivers within 150 km.' }) {
    context = { center, onPick, decorate, note, offlineNote: '' };
    extra = more; root.hidden = false; document.body.classList.add('searching');
    input.value = ''; render(); input.focus();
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

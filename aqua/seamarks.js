// Seamarks from Aqua's cells (OpenStreetMap seamark:* tags, prefix removed;
// see tools/aqua/seamarks.mjs): what each object is, which chart symbol it
// gets, from which zoom it shows, and what its light does.

export const CELL = 2;
export const AREA_TYPES = new Set(['restricted_area', 'military_area', 'production_area', 'marine_farm', 'dumping_ground', 'precautionary_area', 'cable_area', 'pipeline_area']);
export const BASE = 'https://aqua-seamarks.marco-lombardi.workers.dev/v1/';
// Harbour basins and marinas (seamark:type=harbour_basin, leisure=marina):
// enclosed water that EMODnet's ~115 m grid cannot resolve. The chart marks
// them "depth unknown" rather than guessing. Accepts raw OSM tags or cell tags
// (seamark: prefix removed).
// Possible future revision: real basin depths (dredged-area tags, port
// authority surveys or national open data) where they exist.
export const isBasin = t => !!t && (t['seamark:type'] === 'harbour_basin' || t.type === 'harbour_basin' || t.leisure === 'marina');
export const cellKey = (x, y) => `${x}-${y}`;
export const cellsFor = ([w, s, e, n]) => {
  const out = [];
  for (let y = Math.floor(s / CELL); y <= Math.floor(n / CELL); y++) for (let x = Math.floor(w / CELL); x <= Math.floor(e / CELL); x++) out.push([x, y]);
  return out;
};

const humanize = value => { const s = String(value || '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
const list = value => String(value || '').split(';').map(s => s.trim()).filter(Boolean);

// --- Kinds --------------------------------------------------------------------------
// [label, minimum zoom, priority (lower draws on top and wins collisions)]
const KINDS = {
  light_major: ['Lighthouse', 7, 1], light_minor: ['Light', 11, 3], light_vessel: ['Light vessel', 8, 1], light_float: ['Light float', 10, 2], landmark: ['Landmark', 12, 5],
  buoy_lateral: ['Lateral buoy', 10, 4], beacon_lateral: ['Lateral beacon', 10, 4], buoy_cardinal: ['Cardinal buoy', 10, 3], beacon_cardinal: ['Cardinal beacon', 10, 3],
  buoy_isolated_danger: ['Isolated danger buoy', 10, 3], beacon_isolated_danger: ['Isolated danger beacon', 10, 3], buoy_safe_water: ['Safe water buoy', 10, 4], beacon_safe_water: ['Safe water beacon', 10, 4],
  buoy_special_purpose: ['Special mark (buoy)', 10, 6], beacon_special_purpose: ['Special mark (beacon)', 10, 6], buoy_installation: ['Installation buoy', 10, 6], mooring: ['Mooring', 15, 8],
  harbour: ['Harbour', 9, 2], small_craft_facility: ['Small craft facility', 13, 6], marina: ['Marina', 10, 2], anchorage: ['Anchorage', 11, 5], anchor_berth: ['Anchor berth', 13, 6], berth: ['Berth', 15, 8],
  wreck: ['Wreck', 10, 5], rock: ['Rock', 10, 5], obstruction: ['Obstruction', 10, 5], platform: ['Platform', 10, 4], pile: ['Pile', 15, 8], fog_signal: ['Fog signal', 13, 6],
  restricted_area: ['Restricted area', 9, 7], military_area: ['Military area', 9, 7], production_area: ['Production area', 9, 7], marine_farm: ['Marine farm', 10, 7], dumping_ground: ['Dumping ground', 10, 7], precautionary_area: ['Precautionary area', 9, 7], cable_area: ['Cable area', 10, 7], pipeline_area: ['Pipeline area', 10, 7], pilot_boarding: ['Pilot boarding place', 12, 6], rescue_station: ['Rescue station', 12, 5], signal_station_traffic: ['Traffic signal station', 13, 6], signal_station_warning: ['Signal station', 13, 6],
  radio_station: ['Radio station', 13, 6], radar_transponder: ['Radar transponder', 13, 6], separation_boundary: ['Traffic separation', 11, 9], separation_line: ['Traffic separation', 11, 9], separation_lane: ['Traffic lane', 11, 9],
  bridge: ['Bridge', 14, 7], cable_submarine: ['Submarine cable', 13, 9], pipeline_submarine: ['Submarine pipeline', 13, 9], shoreline_construction: ['Shoreline construction', 15, 8], gate: ['Gate', 14, 7], dam: ['Dam', 14, 7], lock_basin: ['Lock', 13, 6],
  notice: ['Notice mark', 15, 8], distance_mark: ['Distance mark', 15, 9], recommended_track: ['Recommended track', 13, 9], navigation_line: ['Leading line', 13, 9], sea_area: ['Sea area', 12, 9], fairway: ['Fairway', 12, 9],
};
const LIGHT_TYPES = new Set(['light_major', 'light_minor', 'light_vessel', 'light_float']);
// Lines and areas: not drawn as points. Areas may carry geometry; lights on
// them are kept.
const NOT_POINTS = new Set(['separation_boundary', 'separation_line', 'separation_lane', 'separation_zone', 'separation_roundabout', 'separation_crossing', 'cable_submarine', 'cable_overhead', 'pipeline_submarine', 'pipeline_overhead', 'recommended_track', 'navigation_line', 'fairway', 'sea_area', 'restricted_area', 'dredged_area', 'production_area', 'military_area', 'precautionary_area', 'inshore_traffic_zone', 'marine_farm', 'dumping_ground', 'territorial_sea_baseline', 'shoreline_construction', 'coastguard_station', 'anchorage_area', 'seaplane_landing_area', 'cable_area', 'pipeline_area', 'harbour_basin']);

// --- Lights ----------------------------------------------------------------------------
const COLOUR_CODE = { white: 'W', red: 'R', green: 'G', yellow: 'Y', blue: 'Bu', violet: 'Vi', orange: 'Or', amber: 'Am', black: 'B' };
export const COLOUR_HEX = { white: '#f7f3e3', red: '#e0262f', green: '#16a34a', yellow: '#f2c200', blue: '#1d4ed8', violet: '#7c3aed', orange: '#f28c28', amber: '#f2a900', black: '#16181c', grey: '#8a8f98', brown: '#8b5a2b', magenta: '#c026d3', pink: '#f472b6' };
// Flare colour on the map (as electronic charts: white lights drawn yellow).
export const flareColour = colour => ({ white: '#f2c200', yellow: '#f2c200', red: '#e0262f', green: '#16a34a', blue: '#1d4ed8', violet: '#7c3aed', orange: '#f28c28', amber: '#f2a900' }[colour] || '#c026d3');
const CHARACTER_NAMES = { F: 'Fixed', Fl: 'Flashing', LFl: 'Long-flashing', Q: 'Quick', VQ: 'Very quick', UQ: 'Ultra quick', Iso: 'Isophase', Oc: 'Occulting', IQ: 'Interrupted quick', IVQ: 'Interrupted very quick', IUQ: 'Interrupted ultra quick', Mo: 'Morse', FFl: 'Fixed and flashing', FLFl: 'Fixed and long-flashing', OcFl: 'Occulting and flashing', Al: 'Alternating', 'Q+LFl': 'Quick + long flash', 'VQ+LFl': 'Very quick + long flash', 'UQ+LFl': 'Ultra quick + long flash' };
// Alternating lights (Al.Fl, Al.Oc, …) change colour with the base rhythm.
const baseCharacter = c => String(c || 'F').replace(/^Al\./, '');

// The light's sectors (light:N:… tags) or its single light (light:…).
export function lightsOf(t) {
  const out = [];
  for (let i = 1; i <= 40; i++) {
    const g = k => t[`light:${i}:${k}`];
    if (!g('colour') && !g('character') && !g('sector_start') && !g('orientation')) { if (i > 3) break; continue; }
    out.push({ index: i, character: g('character') || t['light:character'], colour: g('colour') || t['light:colour'], group: g('group') ?? t['light:group'], period: +(g('period') ?? t['light:period']) || null, range: +(g('range') ?? t['light:range']) || null, height: +(g('height') ?? t['light:height']) || null, start: g('sector_start') !== undefined ? +g('sector_start') : null, end: g('sector_end') !== undefined ? +g('sector_end') : null, orientation: g('orientation') !== undefined ? +g('orientation') : null, visibility: g('visibility'), category: g('category') || t['light:category'], sequence: g('sequence') || t['light:sequence'] });
  }
  if (!out.length && (t['light:character'] || t['light:colour'])) out.push({ index: 0, character: t['light:character'], colour: t['light:colour'], group: t['light:group'], period: +t['light:period'] || null, range: +t['light:range'] || null, height: +t['light:height'] || null, start: null, end: null, orientation: t['light:orientation'] !== undefined ? +t['light:orientation'] : null, visibility: t['light:visibility'], category: t['light:category'], sequence: t['light:sequence'], multiple: +t['light:multiple'] || null });
  return out;
}
// Chart abbreviation: "Fl(3) W 15s 117m 25M", sectored lights by their colours ("Fl WRG 4s 12M").
export function lightLabel(lights, { height = true } = {}) {
  if (!lights.length) return '';
  const first = lights[0], character = first.character || 'F';
  const group = first.group ? `(${first.group})` : '';
  const colours = [...new Set(lights.flatMap(l => list(l.colour)).map(c => COLOUR_CODE[c] || c))].join('');
  const period = first.period ? `${first.period}s` : '';
  const h = height && first.height ? `${first.height}m` : '';
  const ranges = lights.map(l => l.range).filter(Boolean), range = ranges.length ? `${Math.max(...ranges)}M` : '';
  return [`${character}${group}`, colours, period, h, range].filter(Boolean).join(' ');
}
export const characterName = c => /^Al\./.test(c || '') ? `Alternating ${(CHARACTER_NAMES[baseCharacter(c)] || baseCharacter(c)).toLowerCase()}` : CHARACTER_NAMES[c] || c || 'Fixed';

// The light's rhythm as [on, off, on, off, …] seconds over one period:
// the tagged sequence ("0.2+(2.8)+…": light, (eclipse)), else the usual
// timing for its character and group.
const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', U2: '..-' };
export function rhythm(light) {
  const seq = String(light.sequence || '').trim();
  if (seq) {
    const out = [];
    for (const part of seq.split(/[+,]/)) {
      const m = /^\s*(\()?\s*([\d.]+)\s*\)?\s*$/.exec(part); if (!m) continue;
      const v = +m[2], dark = !!m[1];
      if (out.length % 2 === (dark ? 0 : 1)) out.push(0);
      out.push(v);
    }
    if (out.length % 2) out.push(0);
    if (out.length >= 2 && out.some(v => v > 0)) return out;
  }
  const c = baseCharacter(light.character), period = light.period || null;
  const groups = String(light.group ?? '').split('+').map(g => parseInt(g, 10)).filter(n => n > 0);
  const n = groups[0] || 1;
  const fill = (pattern, total) => { const sum = pattern.reduce((a, b) => a + b, 0); if (total && total > sum) pattern[pattern.length - 1] += total - sum; return pattern; };
  const flashes = (count, on, off) => { const p = []; for (let i = 0; i < count; i++) p.push(on, off); return p; };
  if (c === 'F') return [1, 0];
  if (c === 'Iso') { const p = period || 2; return [p / 2, p / 2]; }
  if (c === 'Oc') {
    // Light longer than dark: n eclipses of ¾ s, ¾ s apart, the rest lit.
    const p = period || 4, eclipses = [];
    for (let i = 0; i < n; i++) { if (i) eclipses.push(0.75); eclipses.push(0.75); }
    return [Math.max(0.5, p - eclipses.reduce((a, b) => a + b, 0)), ...eclipses];
  }
  const quick = { Q: [0.3, 0.7], VQ: [0.2, 0.3], UQ: [0.1, 0.15], IQ: [0.3, 0.7], IVQ: [0.2, 0.3], IUQ: [0.1, 0.15] };
  if (c in quick) {
    const [on, off] = quick[c];
    if (!groups.length && !c.startsWith('I')) return [on, off];
    const count = groups.length ? n : Math.max(1, Math.round(((period || 10) * 0.6) / (on + off)));
    return fill(flashes(count, on, off), period || count * (on + off) + 2);
  }
  if (c.endsWith('+LFl')) {
    const [on, off] = quick[c.split('+')[0]] || quick.Q;
    return fill([...flashes(n, on, off), 2, 1], period || 15);
  }
  if (c === 'LFl') return fill(flashes(n, 2, 2), period || 10);
  if (c === 'Mo') {
    const letter = String(light.group || 'U').toUpperCase(), code = MORSE[letter] || '..-', p = [];
    for (const s of code) p.push(s === '.' ? 0.5 : 1.5, 0.5);
    return fill(p, period || 8);
  }
  // Fl and the rest: half-second flashes a second apart.
  return fill(flashes(n, 0.5, 1), period || Math.max(3, n * 1.5 + 2));
}
// Whether the light is on at time t (seconds).
export function lightOn(pattern, t) {
  const period = pattern.reduce((a, b) => a + b, 0) || 1;
  let s = ((t % period) + period) % period;
  for (let i = 0; i < pattern.length; i++) { if (s < pattern[i]) return i % 2 === 0; s -= pattern[i]; }
  return false;
}

// Geographic range (nautical miles): the light's and the eye's horizons with
// standard refraction, 2.075 (√H + √h) with heights in metres.
export const geographicRange = (lightHeight, eyeHeight) => 2.075 * (Math.sqrt(Math.max(0, lightHeight || 0)) + Math.sqrt(Math.max(0, eyeHeight || 0)));

// --- Chart symbols ------------------------------------------------------------------------
// Each feature gets the id of its symbol image; symbols.js draws ids on demand.
const SHAPES = { conical: 'cone', can: 'can', spherical: 'sphere', pillar: 'pillar', spar: 'spar', barrel: 'barrel', 'super-buoy': 'super', super_buoy: 'super', ice_buoy: 'pillar' };
const BEACON_SHAPES = { stake: 'stake', pole: 'stake', perch: 'stake', post: 'stake', withy: 'withy', tower: 'tower', lattice: 'lattice', pile: 'stake', cairn: 'cairn', buoyant: 'pillar' };
function markSymbol(t, type) {
  const beacon = type.startsWith('beacon');
  const shape = beacon ? BEACON_SHAPES[t[`${type}:shape`]] || 'stake' : SHAPES[t[`${type}:shape`]] || null;
  const category = t[`${type}:category`];
  let colours = list(t[`${type}:colour`]);
  // Usual colours where the mapper left them out (IALA A, as in Europe).
  if (!colours.length) colours = type.endsWith('lateral') ? ({ starboard: ['green'], port: ['red'], preferred_channel_port: ['green', 'red', 'green'], preferred_channel_starboard: ['red', 'green', 'red'] }[category] || ['red']) : type.endsWith('cardinal') ? ({ north: ['black', 'yellow'], south: ['yellow', 'black'], east: ['black', 'yellow', 'black'], west: ['yellow', 'black', 'yellow'] }[category] || ['yellow', 'black']) : type.endsWith('isolated_danger') ? ['black', 'red', 'black'] : type.endsWith('safe_water') ? ['red', 'white'] : type.endsWith('special_purpose') ? ['yellow'] : ['grey'];
  const pattern = t[`${type}:colour_pattern`] || (colours.length > 1 ? (type.endsWith('safe_water') ? 'vertical' : 'horizontal') : '');
  const fallback = type.endsWith('lateral') ? (category === 'starboard' || category === 'preferred_channel_port' ? 'cone' : 'can') : type.endsWith('cardinal') || type.endsWith('isolated_danger') ? 'pillar' : type.endsWith('safe_water') ? 'sphere' : 'can';
  const topShape = t['topmark:shape'] || (type.endsWith('cardinal') ? { north: '2 cones up', south: '2 cones down', east: '2 cones base together', west: '2 cones point together' }[category] : type.endsWith('isolated_danger') ? '2 spheres' : type.endsWith('safe_water') ? 'sphere' : '') || '';
  const topColours = list(t['topmark:colour']).join('+') || (topShape ? (type.endsWith('cardinal') ? 'black' : type.endsWith('isolated_danger') ? 'black' : type.endsWith('safe_water') ? 'red' : type.endsWith('special_purpose') ? 'yellow' : colours[0]) : '');
  return ['mark', beacon ? 'b' : 'u', shape || fallback, colours.join('+'), pattern, topShape.replace(/ /g, '_'), topColours].join('|');
}

// What a cell feature is: { kind, label, symbol, minzoom, rank, lights, … }.
export function classify(tags) {
  const t = tags || {};
  let type = t.type || (t.leisure === 'marina' ? 'marina' : '');
  if (type === 'harbour' && (t['harbour:category'] === 'marina' || t['harbour:category'] === 'marina_no_facilities' || t.leisure === 'marina')) type = 'marina';
  const [label, minzoom, rank] = KINDS[type] || [humanize(type || 'Seamark'), 14, 9];
  const lights = lightsOf(t);
  let symbol = 'dot';
  if (/^(buoy|beacon)_/.test(type)) symbol = markSymbol(t, type);
  else if (type === 'light_vessel' || type === 'light_float') symbol = 'lightvessel';
  else if (LIGHT_TYPES.has(type)) symbol = lights.length ? (type === 'light_major' ? 'lighthouse' : 'lightdot') : 'lightdot';
  else if (type === 'harbour') symbol = 'harbour';
  else if (type === 'marina' || type === 'small_craft_facility') symbol = 'marina';
  else if (type === 'anchorage' || type === 'anchor_berth') symbol = 'anchor';
  else if (type === 'mooring') symbol = t['mooring:category'] === 'buoy' ? 'mooringbuoy' : 'mooring';
  else if (type === 'wreck') symbol = ['dangerous', 'mast_showing'].includes(t['wreck:category']) ? 'wreckdanger' : 'wreck';
  else if (type === 'rock') symbol = { awash: 'rockawash', covers: 'rockcovers', dry: 'rockdry', always_dry: 'rockdry' }[t['rock:water_level']] || 'rock';
  else if (type === 'obstruction') symbol = 'obstruction';
  else if (type === 'platform') symbol = 'platform';
  else if (type === 'landmark') symbol = 'landmark';
  else if (type === 'rescue_station') symbol = 'rescue';
  else if (type === 'pilot_boarding') symbol = 'pilot';
  else if (type === 'fog_signal') symbol = 'fog';
  // Lights on marks, harbours and landmarks show from the mark's zoom; a
  // light's own range brings it in earlier.
  const range = Math.max(0, ...lights.map(l => l.range || 0));
  let z = minzoom;
  if (lights.length && !LIGHT_TYPES.has(type)) z = Math.min(z, range >= 10 ? 10 : range >= 5 ? 11 : z);
  if (type === 'light_minor' && range >= 12) z = 10;
  const name = t.name || t['name:en'] || '';
  return { type, kind: label, name, symbol, minzoom: z, rank, lights, range };
}

// Named with their symbol's main label (seamark-labels in style.js).
const NAMED_EARLY = new Set(['harbour', 'marina', 'light_major', 'anchorage']);
// GeoJSON from cell features [id, lon, lat, tags, optional area geometry].
export function toGeoJSON(features) {
  const out = [];
  for (const [id, lon, lat, tags, geometry] of features) {
    const c = classify(tags);
    if (AREA_TYPES.has(c.type) && geometry) {
      const restriction = list(tags[`${c.type}:restriction`] || tags['restricted_area:restriction']).map(humanize).join('; ');
      const category = humanize(tags[`${c.type}:category`]);
      out.push({ type: 'Feature', properties: { id, kind: c.kind, name: c.name, type: c.type, minzoom: c.minzoom, rank: c.rank, area: true, lon, lat, restriction, label: [c.name || category || c.kind, restriction].filter(Boolean).join(' · ') }, geometry });
    }
    if (geometry && isBasin(tags)) out.push({ type: 'Feature', properties: { id, basin: true, name: c.name }, geometry });
    if (NOT_POINTS.has(c.type) && !c.lights.length) continue;
    const props = { id, kind: c.kind, name: c.name, symbol: c.symbol, minzoom: c.minzoom, rank: c.rank, type: c.type };
    // Names of marks, minor lights, rocks and wrecks (buoy numbers identify them
    // against charts and pilot books) once the chart is close enough to place them.
    if (c.name && !NAMED_EARLY.has(c.type)) props.namezoom = Math.max(c.minzoom + 3, 13);
    if (c.lights.length) {
      const colours = [...new Set(c.lights.flatMap(l => list(l.colour)))];
      props.flare = `flare|${colours.length > 1 && c.lights.some(l => l.start !== null) ? 'sector' : colours[0] || 'white'}`;
      props.light = lightLabel(c.lights, { height: false });
      props.lightzoom = c.type === 'light_major' ? 10 : Math.max(c.minzoom + 2, 13);
      const sectors = c.lights.filter(l => l.start !== null && l.end !== null);
      if (sectors.length) props.sectors = `sectors|${sectors.map(l => `${l.start}:${l.end}:${list(l.colour)[0] || 'white'}`).join(',')}`;
    }
    out.push({ type: 'Feature', id: out.length, properties: props, geometry: { type: 'Point', coordinates: [lon, lat] } });
  }
  return { type: 'FeatureCollection', features: out };
}

// Whether a point [lat, lon] lies in one of the basins of a toGeoJSON collection.
const inRing = (x, y, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const inPolygon = (x, y, rings) => inRing(x, y, rings[0]) && !rings.slice(1).some(r => inRing(x, y, r));
export function basinAt(collection, [lat, lon]) {
  for (const f of collection?.features || []) {
    if (!f.properties.basin) continue;
    const g = f.geometry, polygons = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
    if (polygons.some(p => inPolygon(lon, lat, p))) return f;
  }
  return null;
}

// Rows for a seamark's details sheet: [name, value] pairs.
const FACILITIES = [['vhf', 'VHF'], ['phone', 'Phone'], ['website', 'Website'], ['email', 'Email'], ['capacity', 'Berths'], ['opening_hours', 'Opening hours'], ['operator', 'Operator']];
export function details(tags, { eyeHeight = 2 } = {}) {
  const t = tags || {}, c = classify(t), rows = [];
  const type = c.type;
  const category = t[`${type}:category`]; if (category) rows.push(['Category', humanize(list(category).join(', '))]);
  const restriction = t[`${type}:restriction`] || t['restricted_area:restriction'];
  if (restriction) rows.push(['Restrictions', list(restriction).map(humanize).join('; ')]);
  const colour = t[`${type}:colour`]; if (colour) rows.push(['Colour', list(colour).map(humanize).join(', ') + (t[`${type}:colour_pattern`] ? ` (${t[`${type}:colour_pattern`]})` : '')]);
  const shape = t[`${type}:shape`]; if (shape) rows.push(['Shape', humanize(shape)]);
  if (t['topmark:shape']) rows.push(['Topmark', humanize(t['topmark:shape']) + (t['topmark:colour'] ? `, ${list(t['topmark:colour']).join(', ')}` : '')]);
  if (c.lights.length) {
    rows.push(['Light', lightLabel(c.lights)]);
    const first = c.lights[0];
    rows.push(['Character', `${characterName(first.character)}${first.group ? `, group ${first.group}` : ''}${first.period ? `, every ${first.period} s` : ''}`]);
    const sectors = c.lights.filter(l => l.start !== null);
    if (sectors.length) rows.push(['Sectors', sectors.map(l => `${humanize(list(l.colour)[0] || 'white')} ${l.start}°–${l.end}°${l.range ? ` ${l.range} M` : ''}`).join('; ')]);
    else if (first.orientation !== null) rows.push(['Direction', `${first.orientation}°`]);
    const height = Math.max(0, ...c.lights.map(l => l.height || 0));
    if (height) rows.push(['Height', `${height} m above high water`]);
    if (c.range) rows.push(['Nominal range', `${c.range} M`]);
    if (height) {
      const geo = geographicRange(height, eyeHeight);
      rows.push(['Over the horizon', `${geo.toFixed(1)} M from an eye ${eyeHeight} m above the sea`]);
    }
    if (first.multiple) rows.push(['Lights', `${first.multiple} (${first.category || 'stacked'})`]);
    if (t['light:reference']) rows.push(['List of lights', t['light:reference']]);
  }
  if (t['fog_signal:category']) rows.push(['Fog signal', humanize(t['fog_signal:category']) + (t['fog_signal:group'] ? ` (${t['fog_signal:group']})` : '') + (t['fog_signal:period'] ? ` every ${t['fog_signal:period']} s` : '')]);
  if (t['radar_transponder:category']) rows.push(['Radar', `${humanize(t['radar_transponder:category'])}${t['radar_transponder:group'] ? ` (${t['radar_transponder:group']})` : ''}`]);
  if (t['radio_station:category'] === 'ais' || t['radio_station:mmsi']) rows.push(['AIS', t['radio_station:mmsi'] ? `MMSI ${t['radio_station:mmsi']}` : 'Yes']);
  if (type === 'wreck') { if (t['wreck:category']) rows.push(['Wreck', humanize(t['wreck:category'])]); if (t['wreck:sounding'] || t.depth) rows.push(['Depth over it', `${t['wreck:sounding'] || t.depth} m`]); }
  if (type === 'rock' && t['rock:water_level']) rows.push(['At low water', humanize(t['rock:water_level'])]);
  if (t['harbour:category']) rows.push(['Harbour', list(t['harbour:category']).map(humanize).join(', ')]);
  const facilities = list(t['small_craft_facility:category']);
  if (facilities.length) rows.push(['Facilities', facilities.map(humanize).join(', ')]);
  for (const [key, name] of FACILITIES) if (t[key]) rows.push([name, t[key]]);
  const fuel = Object.keys(t).filter(k => k.startsWith('fuel:') && t[k] === 'yes').map(k => k.slice(5));
  if (fuel.length) rows.push(['Fuel', fuel.join(', ')]); else if (t.fuel === 'yes') rows.push(['Fuel', 'Yes']);
  for (const key of ['drinking_water', 'electricity', 'toilets', 'shower']) if (t[key] === 'yes') rows.push([humanize(key), 'Yes']);
  if (t.information) rows.push(['Note', t.information]);
  if (t.description) rows.push(['Description', t.description]);
  return { ...c, rows };
}

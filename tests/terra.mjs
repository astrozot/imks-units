import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { APP_SHELL_VERSION } from '../terra/config.js';
import { DEFAULTS, preferences, validateHeader, validateLayers, covers, featureRows, cyclingFilter, hikingFilter, footwayFilter } from '../terra/model.js';
import { mapStyle } from '../terra/style.js';
// Startup waits for this exact version; a mismatch times out on every reload.
const workerSource = await readFile(new URL('../terra/sw.js', import.meta.url), 'utf8');
const workerVersion = workerSource.match(/^const VERSION = '([^']+)';/m)?.[1];
assert.ok(workerVersion, 'The offline shell must declare a version');
assert.equal(APP_SHELL_VERSION, workerVersion, 'The app must accept the installed offline shell version');
assert.deepEqual(preferences({ hiking: 'red', cycling: '<svg>', interval: 0, pois: 'true' }), DEFAULTS);
assert.deepEqual(preferences({ hiking: '#123ABC', cycling: '#987654', interval: 50, pois: false }), { ...DEFAULTS, hiking: '#123ABC', cycling: '#987654', interval: 50, pois: false });
const header = { specVersion: 3, tileType: 1, minLon: 10, maxLon: 11, minLat: 45, maxLat: 46, minZoom: 0, maxZoom: 14 };
assert.equal(validateHeader(header, 'base'), header);
for (const changes of [{ specVersion: 2 }, { tileType: 2 }, { minLon: 20 }, { minLat: NaN }, { maxZoom: 40 }]) assert.throws(() => validateHeader({ ...header, ...changes }, 'base'));
validateHeader({ ...header, tileType: 4 }, 'dem');
assert.throws(() => validateHeader(header, 'dem'));
validateLayers({ vector_layers: ['transportation', 'water', 'landcover'].map(id => ({ id })) });
assert.throws(() => validateLayers({ vector_layers: [{ id: 'roads' }] }));
assert.ok(covers([9, 44, 12, 47], [10, 45, 11, 46]));
assert.ok(!covers([9, 44, 10.5, 47], [10, 45, 11, 46]));
assert.deepEqual(featureRows({ ele: 0, surface: 'gravel', brunnel: 'bridge' }), [['Elevation (m)', '0'], ['Surface', 'gravel'], ['Structure', 'bridge']]);
// Small evaluator tests classification semantics, not an expression snapshot.
function evaluate(expr, p) {
  if (!Array.isArray(expr)) return expr;
  const [op, ...args] = expr;
  if (op === 'get') return p[args[0]];
  if (op === 'literal') return args[0];
  if (op === 'has') return p[args[0]] !== undefined;
  if (op === 'case') { for (let i = 0; i + 1 < args.length; i += 2) if (evaluate(args[i], p)) return evaluate(args[i + 1], p); return evaluate(args.at(-1), p); }
  const v = args.map(a => evaluate(a, p));
  return ({ all: () => v.every(Boolean), any: () => v.some(Boolean), '!': () => !v[0], '==': () => v[0] === v[1], '!=': () => v[0] !== v[1], concat: () => v.join(''), 'to-string': () => String(v[0]), in: () => v[1].includes(v[0]) })[op]();
}
// Trails are mountain/country paths; urban footways and tracks are drawn separately.
for (const [properties, hike, cycle, footway] of [
  [{ class: 'path', subclass: 'path' }, true, false, false],
  [{ class: 'path', subclass: 'footway' }, false, false, true],
  [{ class: 'path', subclass: 'steps' }, false, false, false],
  [{ class: 'path', subclass: 'cycleway' }, false, true, false],
  [{ class: 'path', subclass: 'path', bicycle: 'designated' }, false, true, false],
  [{ class: 'path', subclass: 'bridleway', bicycle: 'yes' }, true, false, false],
  [{ class: 'track', surface: 'gravel' }, false, false, false],
  [{ class: 'track', bicycle: 'designated' }, false, true, false],
  [{ class: 'primary', bicycle: 'designated' }, false, false, false],
]) {
  const p = { subclass: undefined, bicycle: undefined, ...properties };
  assert.equal(evaluate(hikingFilter, p), hike, JSON.stringify(p));
  assert.equal(evaluate(cyclingFilter, p), cycle, JSON.stringify(p));
  assert.equal(evaluate(footwayFilter, p), footway, JSON.stringify(p));
}
assert.deepEqual(preferences({ panoLights: false, panoBuildings: 'always', panoStreets: 'day' }), { ...DEFAULTS, panoLights: false, panoBuildings: 'always' });
assert.deepEqual(preferences({ labels: { peaks: false, water: 'no' } }).labels, { ...DEFAULTS.labels, peaks: false });
const style = mapStyle({ vector: { type: 'vector', tiles: ['https://example.test/{z}/{x}/{y}'] }, dem: { type: 'raster-dem', tiles: ['https://example.test/dem/{z}/{x}/{y}'] }, contour: { type: 'vector', tiles: ['https://example.test/contour/{z}/{x}/{y}'] }, settings: preferences({ hiking: '#123456', cycling: '#654321', pois: false }) });
assert.equal(new Set(style.layers.map(l => l.id)).size, style.layers.length);
assert.equal(style.layers.find(l => l.id === 'hiking').paint['line-color'], '#123456');
assert.equal(style.layers.find(l => l.id === 'cycling').paint['line-color'], '#654321');
assert.equal(style.layers.find(l => l.id === 'outdoor-points').layout.visibility, 'none');
assert.equal(style.layers.find(l => l.id === 'parking').layout.visibility, 'none');
// Zoom may only appear at the top of an expression (MapLibre rejects nesting).
for (const layer of style.layers) for (const [key, value] of Object.entries({ ...layer.paint, ...layer.layout })) {
  const nested = (e, top) => Array.isArray(e) && (e[0] === 'zoom' && !top || e.slice(1).some(x => nested(x, false)));
  const input = value?.[0] === 'interpolate' ? 2 : value?.[0] === 'step' ? 1 : -1, top = input > 0 && value[input]?.[0] === 'zoom';
  assert.ok(!(top ? value.slice(input + 1) : [value]).some(x => nested(x, false)), `${layer.id} ${key}`);
}
assert.ok(style.layers.findIndex(l => l.id === 'contour-lines') < style.layers.findIndex(l => l.id === 'hiking'));
assert.equal(style.layers.findIndex(l => l.id === 'tracks-halo') + 1, style.layers.findIndex(l => l.id === 'tracks'));
// Map templates: path colours left unset follow the template; colours saved
// by older versions (the Classic defaults) count as unset.
const { THEMES, THEME_IDS, lineColor } = await import('../terra/themes.js');
assert.deepEqual(preferences({ template: 'night', hiking: '#d0312d' }), { ...DEFAULTS, template: 'night', hiking: '#d0312d' });
assert.deepEqual(preferences({ hiking: '#D0312D', track: '#8b6a3e', template: 'bogus' }), DEFAULTS);
assert.equal(lineColor(preferences({ template: 'night' }), 'hiking'), THEMES.night.lines.hiking);
assert.equal(lineColor(preferences({ template: 'night', hiking: '#123456' }), 'hiking'), '#123456');
const paintKeys = st => st.layers.map(l => `${l.id}:${Object.keys(l.paint || {}).sort()}`);
const styleFor = template => mapStyle({ vector: { type: 'vector', tiles: ['https://example.test/{z}/{x}/{y}'] }, dem: { type: 'raster-dem', tiles: ['x'] }, contour: { type: 'vector', tiles: ['y'] }, settings: preferences({ template }) });
for (const id of THEME_IDS) {
  const st = styleFor(id), text = JSON.stringify(st);
  assert.ok(!text.includes('null') && !/undefined|NaN/.test(text), id);
  // Same layers and paint properties: switching template only sets paint values.
  assert.deepEqual(paintKeys(st), paintKeys(style), id);
  assert.equal(st.layers.find(l => l.id === 'tracks').paint['line-color'], THEMES[id].lines.track);
  // Line patterns come from the template (solid = a dash with no gap).
  for (const [layer, key] of [['hiking', 'hiking'], ['tracks', 'track'], ['footways', 'footway'], ['steps', 'steps']]) {
    const dashes = st.layers.find(l => l.id === layer).paint['line-dasharray'];
    assert.deepEqual(dashes, THEMES[id].dashes[key], `${id} ${layer}`);
    assert.ok(dashes.length === 2 && dashes[0] > 0 && dashes[1] >= 0, `${id} ${layer}`);
  }
  for (const color of Object.values(THEMES[id].lines)) assert.match(color, /^#[0-9a-f]{6}$/);
}
// Cycling map: same layers and paint properties (it restyles in place), extra layers shown.
const bikeStyle = mapStyle({ vector: { type: 'vector', tiles: ['x'] }, dem: { type: 'raster-dem', tiles: ['x'] }, contour: { type: 'vector', tiles: ['y'] }, settings: preferences({ bike: true }) });
assert.deepEqual(paintKeys(bikeStyle), paintKeys(style));
for (const id of ['tracks-paved', 'unpaved-roads']) {
  assert.equal(style.layers.find(l => l.id === id).layout.visibility, 'none');
  assert.equal(bikeStyle.layers.find(l => l.id === id).layout.visibility, 'visible');
}
assert.equal(preferences({ bike: true }).bike, true);
// Trail numbers: hiking route refs only, at most two.
const { TRAIL_NUMBERS } = await import('../terra/style.js');
for (const [p, text] of [
  [{ route_1_network: 'lwn', route_1_ref: '705' }, '705'],
  [{ route_1_network: 'e-road', route_1_ref: 'E 45', route_2_network: 'lwn', route_2_ref: '670', route_3_network: 'rwn', route_3_ref: 'SdP', route_4_network: 'lwn', route_4_ref: '9' }, '670/SdP'],
  [{ route_1_network: 'lwn', route_1_name: 'Cammino Mariano' }, ''],
  [{ route_1_network: 'IT:A-road', route_1_ref: 'A22' }, ''],
  [{ route_2_network: 'iwn', route_2_ref: 7 }, '7'],
]) assert.equal(evaluate(TRAIL_NUMBERS, p), text, JSON.stringify(p));
console.log('Terra: archive validation, settings, path classification, coverage, style, template, cycling map and trail number checks passed.');
const { areaBounds, tileJobs, downloadPlan, validateVectorTile } = await import('../terra/download.js');
const { cameraRotation, compassScale } = await import('../terra/mountains.js');
const scaleAt = (width, fov, bearing = 0, altitude = 4) => compassScale(width,
  width / (2 * Math.tan(fov * Math.PI / 720)), cameraRotation(bearing, altitude),
  (text, cardinal) => text.length * (cardinal ? 7 : 6));
// Both zoom and viewport size refine the compass; north stays a single label.
assert.ok(scaleAt(390, 8).labelStep < scaleAt(390, 70).labelStep);
assert.ok(scaleAt(390, 8).tickStep < scaleAt(390, 70).tickStep);
assert.ok(scaleAt(1440, 70).labelStep < scaleAt(240, 70).labelStep);
assert.ok(scaleAt(1440, 70).tickStep < scaleAt(240, 70).tickStep);
for (const width of [240, 390, 768, 1440]) for (const fov of [8, 30, 70, 120]) {
  for (const bearing of [0, 1, 44, 90, 179, 270, 359]) for (const altitude of [-20, 4, 40]) {
    const { ticks, labels } = scaleAt(width, fov, bearing, altitude);
    const ordered = labels.toSorted((a, b) => a.x - b.x);
    assert.ok(ordered.every((label, i) => label.left >= 4 && label.right <= width - 4 && (!i || label.left >= ordered[i - 1].right + 10)), 'compass labels fit without overlapping');
    const orderedTicks = ticks.toSorted((a, b) => a.x - b.x);
    assert.ok(orderedTicks.every((tick, i) => !i || tick.x - orderedTicks[i - 1].x >= 7), 'ticks remain distinguishable');
    assert.ok(labels.every(label => label.a >= 0 && label.a < 360));
  }
  assert.equal(scaleAt(width, fov).labels.filter(label => label.text === 'N').length, 1);
}
assert.ok(scaleAt(390, 8).labels.some(label => !label.cardinal), 'a narrow view still has numeric bearings beside north');
const b = areaBounds([10.84, 45.89], 5), plan = downloadPlan(b);
assert.ok(plan.base.length < 3000 && plan.dem.length > 0);
assert.equal(new Set(plan.base.map(t => t.key)).size, plan.base.length);
for (const tile of plan.base.filter(t => t.z <= 12)) assert.ok(plan.dem.some(d => d.key === tile.key));
assert.deepEqual(tileJobs(b, 0, 0, 1).map(t => t.key), ['0/0/0']);
assert.throws(() => areaBounds([179.99, 45], 10), /date line/);
assert.throws(() => areaBounds([0, 85], 10), /80°/);
assert.throws(() => downloadPlan([-20, -20, 20, 20]), /too many|limit/);
// Aerial photos: national orthophotos inside their outlines (with a margin), Esri elsewhere.
await import('../terra/aerial-coverage.js'); await import('../terra/aerial.js');
const { sourceAt, pick, isPhoto, tileUrls, loadTile, NATIONAL } = globalThis.TerraAerial;
for (const [lon, lat, id] of [[7.447, 46.948, 'ch'], [16.37, 48.21, 'at'], [2.29, 48.86, 'fr'], [-3.7, 40.42, 'es'], [11.35, 46.5, 'bz'], [11.12, 46.07, 'it'], [9.19, 45.46, 'it'], [13.14, 46.33, 'it'], [8.97, 45.97, 'esri'], [14.5, 46.05, 'esri'], [12.45, 43.94, 'esri']]) assert.equal(sourceAt(lon, lat).id, id, `${lon}, ${lat}`);
// AgEA: the flight year follows from the region; across a region border, every year that reaches the tile.
const agea = NATIONAL.find(s => s.id === 'it'), tileAt = (lon, lat, z) => { const n = 2 ** z; return [z, Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n)]; };
const years = (lon, lat, z = 15) => tileUrls(agea, ...tileAt(lon, lat, z)).map(url => +/AgEA_(\d{4})/.exec(url)[1]);
assert.deepEqual(years(11.12, 46.07), [2023]); assert.deepEqual(years(13.14, 46.33), [2023]); assert.deepEqual(years(12.14, 46.54), [2024]);
assert.deepEqual(years(9.19, 45.46), [2024]); assert.deepEqual(years(12.5, 41.9), [2023]); assert.deepEqual(years(13.36, 38.12), [2022]);
assert.deepEqual(years(11.9, 46.36, 9).sort(), [2023, 2024], 'Trentino/Veneto border');
// AgEA from z12 (zoomed out, Esri everywhere: no patchwork); z19 still AgEA (its z18 tile, enlarged).
assert.equal(pick(...tileAt(11.12, 46.07, 11)).id, 'esri'); assert.equal(pick(...tileAt(11.12, 46.07, 12)).id, 'it'); assert.equal(pick(...tileAt(11.12, 46.07, 19)).id, 'it');
// Parts: a JPEG is used as it is; empty PNGs and missing tiles give nothing.
const jpegPart = { data: new Uint8Array([0xff, 0xd8, 0xff, 1]), type: 'image/jpeg' }, emptyPng = { data: new Uint8Array(876).fill(1).map((v, i) => i === 0 ? 0x89 : i === 1 ? 0x50 : v), type: 'image/png' };
assert.equal((await loadTile(agea, ...tileAt(11.12, 46.07, 15), async () => jpegPart)).type, 'image/jpeg');
assert.equal(await loadTile(agea, ...tileAt(11.12, 46.07, 15), async () => null), null);
assert.equal(await loadTile(agea, ...tileAt(11.12, 46.07, 15), async () => emptyPng), null);
assert.equal(pick(5, 16, 11).id, 'esri');
assert.ok(isPhoto('image/jpeg') && isPhoto('', new Uint8Array([0xff, 0xd8, 0xff])) && !isPhoto('image/png', new Uint8Array([0x89, 0x50])));
const { aerialPlan, MAX_AERIAL_TILES } = await import('../terra/download.js');
const bz = aerialPlan(areaBounds([11.35, 46.5], 10));
assert.ok(bz.jobs.length > 1000 && bz.jobs.length <= MAX_AERIAL_TILES && bz.maxzoom === 16 && bz.jobs.every(t => ['bz', 'it'].includes(pick(t.z, t.x, t.y).id)) && bz.jobs.filter(t => t.z === 16 && pick(t.z, t.x, t.y).id === 'bz').length > 2000);
assert.ok(aerialPlan(areaBounds([11.35, 46.6], 40)).maxzoom < 16);
const riva = aerialPlan(b);
assert.ok(riva.jobs.length > 500 && riva.maxzoom === 16 && riva.jobs.every(t => pick(t.z, t.x, t.y).id === 'it') && riva.sources.join() === 'AgEA orthophotos');
assert.equal(aerialPlan(areaBounds([14.5, 46.05], 5)).jobs.length, 0, 'Slovenia: nothing to save');
const aerialStyle = on => mapStyle({ vector: { type: 'vector', tiles: ['x'] }, dem: { type: 'raster-dem', tiles: ['d'] }, contour: { type: 'vector', tiles: ['c'] }, aerial: { type: 'raster', tiles: ['a'], tileSize: 256 }, settings: { ...DEFAULTS, aerial: on } });
const ids = aerialStyle(true).layers.map(l => l.id), layer = id => aerialStyle(true).layers.find(l => l.id === id);
assert.ok(ids.indexOf('aerial') > ids.indexOf('water') && ids.indexOf('aerial') < ids.indexOf('roads'));
assert.equal(layer('aerial').layout.visibility, 'visible'); assert.equal(layer('buildings').layout.visibility, 'none'); assert.equal(layer('hillshade').layout.visibility, 'none');
assert.equal(aerialStyle(false).layers.find(l => l.id === 'aerial').layout.visibility, 'none');
const geologyStyle = (on, geologyStyle = 'rocks') => mapStyle({ vector: { type: 'vector', tiles: ['x'] }, dem: { type: 'raster-dem', tiles: ['d'] }, contour: { type: 'vector', tiles: ['c'] }, geology: { type: 'raster', tiles: ['g'], tileSize: 256 },
  rocks: { type: 'raster', tiles: ['r'], tileSize: 256 }, macrostrat: { type: 'vector', tiles: ['m'] }, settings: { ...DEFAULTS, geology: on, geologyStyle } });
const gids = geologyStyle(true).layers.map(l => l.id), shown = (style, id) => style.layers.find(l => l.id === id).layout.visibility;
for (const id of ['geology', 'rocks-world-coarse', 'rocks-world', 'rocks']) assert.ok(gids.indexOf(id) > gids.indexOf('landcover') && gids.indexOf(id) < gids.indexOf('hillshade'), `${id} under the hillshade`);
assert.ok(gids.indexOf('rocks') > gids.indexOf('rocks-world') && gids.indexOf('rocks-world') > gids.indexOf('rocks-world-coarse'), 'national rock tiles over Macrostrat over its z8 maps');
assert.equal(geologyStyle(true).sources['macrostrat-coarse'].maxzoom, 8);
assert.deepEqual(['geology', 'rocks-world', 'rocks'].map(id => shown(geologyStyle(true), id)), ['none', 'visible', 'visible']);
assert.deepEqual(['geology', 'rocks-world', 'rocks'].map(id => shown(geologyStyle(true, 'maps'), id)), ['visible', 'none', 'none']);
assert.deepEqual(['geology', 'rocks-world', 'rocks'].map(id => shown(geologyStyle(false), id)), ['none', 'none', 'none']);
assert.equal(DEFAULTS.geology, false); assert.equal(DEFAULTS.geologyStyle, 'rocks');
assert.equal(preferences({ geologyStyle: 'maps' }).geologyStyle, 'maps'); assert.equal(preferences({ geologyStyle: 'bogus' }).geologyStyle, 'rocks');
console.log('Terra: aerial photo sources, offline aerial plans and style passed.');
validateVectorTile(new Uint8Array());
validateVectorTile(new Uint8Array([26, 2, 8, 2]));
assert.throws(() => validateVectorTile(new Uint8Array([60, 104, 116, 109, 108])), /invalid/);
assert.throws(() => validateVectorTile(new Uint8Array([26, 128])), /Incomplete/);
for (const [az, alt] of [[0, 0], [90, 15], [225, -20]]) {
  const rotation = cameraRotation(az, alt);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(rotation.slice(i * 3, i * 3 + 3).reduce((sum, v, k) => sum + v * rotation[j * 3 + k], 0) - (i === j ? 1 : 0)) < 1e-12);
}
console.log('Terra: download planning, bounds, vector validation and Coelum-compatible camera checks passed.');
const { fetchTile } = await import('../terra/download.js');
const originalFetch = globalThis.fetch;
try {
  let attempts = 0;
  globalThis.fetch = async () => ++attempts < 3 ? new Response('busy', { status: 503 }) : new Response(new Uint8Array([26, 2, 8, 2]), { headers: { 'Content-Encoding': 'gzip' } });
  const response = await fetchTile('https://example.test/tile', new AbortController().signal);
  assert.equal(attempts, 3); assert.equal(response.headers.get('Content-Encoding'), null);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([26, 2, 8, 2]));
  globalThis.fetch = async () => new Response(new Uint8Array(2_000_001));
  await assert.rejects(fetchTile('https://example.test/tile', new AbortController().signal), /size limit/);
  const canceled = new AbortController(); canceled.abort();
  await assert.rejects(fetchTile('https://example.test/tile', canceled.signal), { name: 'AbortError' });
} finally { globalThis.fetch = originalFetch; }
console.log('Terra: transient retries, bounded response bodies and cancellation passed.');
// Device heading: flat (screen top) or upright (back camera), any screen rotation.
const { headingFrom } = await import('../terra/orientation.js');
const near = (value, expected) => Math.abs(((value - expected) % 360 + 540) % 360 - 180) < 1e-6;
for (const [args, expected] of [[[0, 0, 0], 0], [[90, 0, 0], 270], [[0, 90, 0], 0], [[90, 90, 0], 270], [[30, 45, 0], 330], [[0, 0, 0, 90], 90], [[0, 0, -90, 90], 90], [[200, 70, 10], undefined]]) {
  const { heading, pitch } = headingFrom(...args);
  assert.ok(Number.isFinite(heading) && Number.isFinite(pitch));
  if (expected !== undefined) assert.ok(near(heading, expected), `${args} → ${heading}`);
}
assert.ok(Math.abs(headingFrom(0, 90, 0).pitch) < 1e-6 && Math.abs(headingFrom(0, 0, 0).pitch + 90) < 1e-6);
// Search: accent-insensitive word prefixes, nearest first, duplicates merged.
const { matchScore, rankResults } = await import('../terra/search.js');
assert.equal(matchScore('Monte Stivo', 'stiv'), 1);
assert.equal(matchScore('Rifugio Città di Trento', 'citta trento'), 0);
assert.equal(matchScore('Monte Stivo', 'baldo'), null);
const ranked = rankResults([
  { name: 'Rifugio Marchetti', lat: 45.9218, lon: 10.9614, code: 'HUT' },
  { name: 'Rifugio Marchetti', lat: 45.9219, lon: 10.9612, code: 'HUT', group: 'cabins' },
  { name: 'Rifugio Altissimo', lat: 45.80, lon: 10.88, code: 'HUT' },
  { name: 'Monte Stivo', lat: 45.92, lon: 10.963, code: 'PK', elevation: 2054 },
], 'rifugio', [45.92, 10.96]);
assert.deepEqual(ranked.map(f => f.name), ['Rifugio Marchetti', 'Rifugio Altissimo']);
// Hotels and restaurants: after the landscape; a hut also mapped as a restaurant stays a hut.
const { tileFeature, photonFeature, searchWorld, hutsAround, withHuts, catalogueLoader } = await import('../terra/search.js');
const poi = (name, subclass, lat, lon) => tileFeature({ sourceLayer: 'poi', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name, class: 'x', subclass } });
const inn = poi('Albergo Rifugio Graziani', 'hotel', 45.7991, 10.8932);
assert.deepEqual([inn.group, inn.kindLabel, inn.code], ['services', 'Hotel', null]);
assert.equal(poi('Sport', 'sports', 45, 10), null);
assert.deepEqual(rankResults([inn], 'graziani', [45.8, 10.9]).map(f => f.name), ['Albergo Rifugio Graziani']);
assert.deepEqual(rankResults([poi('Fos-Ce', 'restaurant', 45.786, 10.8864), poi('Fos-Ce', 'alpine_hut', 45.7861, 10.8864)], 'fos', [45.8, 10.9]).map(f => f.code), ['HUT']);
assert.deepEqual(rankResults([poi('Garda', 'hotel', 45.8, 10.9), { name: 'Garda', lat: 45.575, lon: 10.71, code: 'PPL' }], 'garda', [45.8, 10.9]).map(f => f.code), ['PPL', null]);
// Localities: found, but after a town of the name; the hut of the same name stays.
const malga = { name: 'Malga Ritorto', lat: 46.213838, lon: 10.806359, code: 'LOC' };
assert.deepEqual(rankResults([malga], 'malga ritort', [46.2, 10.8]).map(f => [f.name, f.group]), [['Malga Ritorto', 'settlements']]);
assert.deepEqual(rankResults([malga, { ...malga, code: 'HUT' }], 'ritorto', [46.2, 10.8]).map(f => f.code), ['HUT']);
assert.deepEqual(rankResults([{ name: 'Riva', lat: 45.81, lon: 10.9, code: 'QTR' }, { name: 'Riva', lat: 45.88, lon: 10.9, code: 'PPL' }], 'riva', [45.8, 10.9]).map(f => f.code), ['PPL', 'QTR']);
assert.deepEqual(rankResults([{ name: 'Campiglio di Mezzo', lat: 46.77, lon: 10.82, code: 'LOC' }, { name: 'Madonna di Campiglio', lat: 46.23, lon: 10.827, code: 'PPL' }], 'campiglio', [46.22, 10.82]).map(f => f.code), ['PPL', 'LOC']);
// Recent searches: newest first, a repeated one once, eight at most; damaged records skipped.
const { addRecent, recentAround, removeRecent } = await import('../terra/search.js');
let recents = addRecent([null, { name: 'x' }], { ...malga, distance: 5, az: 3, hidden: true, rank: 1, region: null });
assert.deepEqual(recents, [malga]);
recents = addRecent(addRecent(recents, { name: 'Trento', lat: 46.07, lon: 11.12, code: 'PPL' }), { ...malga, lat: 46.2139 });
assert.deepEqual(recents.map(f => f.name), ['Malga Ritorto', 'Trento']);
for (let i = 0; i < 10; i++) recents = addRecent(recents, { name: `P${i}`, lat: i, lon: 10 });
assert.deepEqual([recents.length, recents[0].name], [8, 'P9']);
assert.deepEqual(recentAround([malga, { name: 'Oslo', lat: 59.9, lon: 10.7 }], [46.2, 10.8]).map(f => f.name), ['Malga Ritorto']);
assert.equal(recentAround([malga, { name: 'Oslo', lat: 59.9, lon: 10.7 }], [46.2, 10.8], { world: true }).length, 2);
assert.deepEqual(recentAround('damaged', [46.2, 10.8]), []);
// One is forgotten, by place, not by name alone.
const twins = [malga, { name: 'Trento', lat: 46.07, lon: 11.12 }, { name: 'Trento', lat: 40, lon: 10 }, { name: 'Home', lat: 46, lon: 11, placeId: 'a' }];
assert.deepEqual(removeRecent(twins, { name: 'Trento', lat: 46.0701, lon: 11.12 }), [twins[0], twins[2], twins[3]]);
assert.deepEqual(removeRecent(twins, { name: 'Moved', lat: 1, lon: 1, placeId: 'a' }), twins.slice(0, 3));
assert.deepEqual(removeRecent('damaged', malga), []);
const answer = (name, key, value, i) => ({ properties: { osm_type: 'N', osm_id: i, osm_key: key, osm_value: value, name }, geometry: { coordinates: [10 + i / 10, 45] } });
assert.equal(photonFeature(answer('X', 'amenity', 'bank', 1)), null);
let asked;
const worldwide = await searchWorld('firenze', null, { fetchImpl: async url => { asked = url; return { ok: true, json: async () => ({ features: [answer('Florence', 'place', 'city', 1), answer('Firenze', 'tourism', 'hotel', 2), answer('Fidenza', 'place', 'town', 3), answer('Torre Firenze', 'natural', 'peak', 4)] }) }; } });
assert.deepEqual(worldwide.map(f => f.name), ['Florence', 'Torre Firenze', 'Firenze', 'Fidenza']);
const inns = await searchWorld('graziani', [45, 10], { fetchImpl: async () => ({ ok: true, json: async () => ({ features: [answer('Graziani', 'amenity', 'restaurant', 9), answer('Albergo Graziani', 'tourism', 'hotel', 1)] }) }) });
assert.deepEqual(inns.map(f => f.name), ['Albergo Graziani', 'Graziani']);
assert.ok(asked.searchParams.getAll('osm_tag').includes('tourism:hotel'));
// The town of a short Plus Code: Photon's first and its namesakes, those in the region written after it first.
const { plusCodeTowns } = await import('../terra/search.js');
const towns = [{ name: 'Milan', region: 'Lombardy, Italy' }, { name: 'Milano', region: 'Texas, United States' }, { name: 'Milano Due', region: 'Lombardy, Italy' }].map(f => ({ ...f, code: 'PPL', source: 'world' }));
const hotel = { name: 'Milano', region: 'Veneto, Italy', code: null, source: 'world' };
assert.deepEqual(plusCodeTowns([hotel, ...towns], 'Milano').map(f => f.name), ['Milan', 'Milano']);
assert.deepEqual(plusCodeTowns(towns, 'Milano, Texas, USA').map(f => f.name), ['Milano', 'Milan']);
assert.deepEqual(plusCodeTowns([{ name: 'Riva Alta', code: 'PPL' }, { name: 'Bolzano - Bozen', code: 'PPL' }], 'Bozen').map(f => f.name), ['Bolzano - Bozen']);
// Terra's hut files: one hut per place although two cells hold it, unnamed and far ones left out.
const units = (lat, lon) => { const s = Math.sin(lat * Math.PI / 180); return { x: Math.round((lon + 180) / 360 * 2 ** 26), y: Math.round((.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** 26) }; };
const cellHuts = [{ kind: 1, ele: 2060, name: 'Rifugio Altissimo "Damiano Chiesa"', ...units(45.81038, 10.89038) }, { kind: 3, ele: null, name: 'Bivacco', ...units(45.9, 10.9) }, { kind: 2, ele: null, name: '', ...units(45.91, 10.9) }, { kind: 1, ele: null, name: 'Lontano', ...units(48.5, 10.9) }];
let cellsRead = 0;
const huts = await hutsAround([45.8, 10.9], async () => { if (++cellsRead === 1) throw new Error('offline'); return cellHuts; });
assert.ok(cellsRead >= 9 && cellsRead <= 25, `${cellsRead} cells`);
assert.deepEqual(huts.map(h => [h.code, h.elevation, h.kindLabel]), [['HUT', 2060, undefined], ['SHEL', null, 'Basic hut / shelter']]);
assert.ok(Math.abs(huts[0].lat - 45.81038) < 1e-5 && Math.abs(huts[0].lon - 10.89038) < 1e-5);
const merged = withHuts([{ name: 'Rifugio Altissimo "D. Chiesa"', lat: 45.81033, lon: 10.89031, code: 'HUT' }, { name: 'Rifugio Altrove', lat: 45.7, lon: 10.8, code: 'HUT' }, { name: 'Monte Altissimo', lat: 45.8104, lon: 10.8904, code: 'PK' }], huts);
assert.deepEqual(merged.map(f => f.name), ['Rifugio Altrove', 'Monte Altissimo', 'Rifugio Altissimo "Damiano Chiesa"', 'Bivacco']);
// What arrives first is searched at once; the final list has everything, and a
// failure of the large lists keeps what was shown.
const bocca = { name: 'Bocca', lat: 45.8, lon: 10.9, code: 'PASS' }, town = { name: 'Riva', lat: 45.88, lon: 10.84, code: 'PPL' };
const partial = [], names = list => list.map(f => f.name);
let finishNames; const largeNames = new Promise(resolve => { finishNames = resolve; });
const loadingAll = catalogueLoader({ loadNames: async (c, onFirst) => { onFirst([bocca]); await largeNames; return { features: [town, bocca], note: 'n' }; }, loadHuts: async () => huts.slice(1) })([45.8, 10.9], list => partial.push(names(list)));
await new Promise(resolve => setTimeout(resolve));
assert.deepEqual(partial, [['Bocca'], ['Bocca', 'Bivacco']]);
finishNames(); const whole = await loadingAll;
assert.deepEqual([names(whole.features), whole.note], [['Riva', 'Bocca', 'Bivacco'], 'n']);
partial.length = 0;
await assert.rejects(catalogueLoader({ loadNames: async (c, onFirst) => { onFirst([bocca]); throw new Error('network'); }, loadHuts: async () => huts.slice(1) })([45.8, 10.9], list => partial.push(names(list))), /network/);
assert.deepEqual(partial.at(-1), ['Bocca', 'Bivacco']);
assert.deepEqual(names((await catalogueLoader({ loadNames: async () => ({ features: [town] }), loadHuts: async () => { throw new Error('huts'); } })([45.8, 10.9])).features), ['Riva']);
console.log('Terra: device heading and name search checks passed.');

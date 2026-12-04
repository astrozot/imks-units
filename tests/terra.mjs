import assert from 'node:assert/strict';
import { DEFAULTS, preferences, validateHeader, validateLayers, covers, featureRows, cyclingFilter, hikingFilter, footwayFilter } from '../terra/model.js';
import { mapStyle } from '../terra/style.js';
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
  const v = args.map(a => evaluate(a, p));
  return ({ all: () => v.every(Boolean), any: () => v.some(Boolean), '!': () => !v[0], '==': () => v[0] === v[1], in: () => v[1].includes(v[0]) })[op]();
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
console.log('Terra: archive validation, settings, path classification, coverage and style checks passed.');
const { areaBounds, tileJobs, downloadPlan, validateVectorTile } = await import('../terra/download.js');
const { cameraRotation } = await import('../terra/mountains.js');
const b = areaBounds([10.84, 45.89], 5), plan = downloadPlan(b);
assert.ok(plan.base.length < 3000 && plan.dem.length > 0);
assert.equal(new Set(plan.base.map(t => t.key)).size, plan.base.length);
for (const tile of plan.base.filter(t => t.z <= 12)) assert.ok(plan.dem.some(d => d.key === tile.key));
assert.deepEqual(tileJobs(b, 0, 0, 1).map(t => t.key), ['0/0/0']);
assert.throws(() => areaBounds([179.99, 45], 10), /date line/);
assert.throws(() => areaBounds([0, 85], 10), /80°/);
assert.throws(() => downloadPlan([-20, -20, 20, 20]), /too many|limit/);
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

import assert from 'node:assert/strict';
import relay, { APP_AGENT, allowedOrigin } from '../workers/terra-tiles/index.js';
const env = { ALLOWED_ORIGINS: 'https://astrozot.github.io' };
assert.ok(allowedOrigin('https://astrozot.github.io', env));
assert.ok(allowedOrigin('http://127.0.0.1:8000', env));
assert.ok(!allowedOrigin('https://astrozot.github.io.evil.test', env));
assert.ok(!allowedOrigin('http://localhost.evil.test:8000', env));
const realFetch = globalThis.fetch, requests = [];
try {
  globalThis.fetch = async (url, options) => { requests.push([url, options]); return new Response(new Uint8Array([26, 2, 8, 2]), { headers: { 'Content-Type': 'application/x-protobuf', 'Content-Encoding': 'gzip' } }); };
  const request = (path, method = 'GET', origin = 'https://astrozot.github.io') => new Request('https://relay.test' + path, { method, headers: { Origin: origin } });
  const tile = await relay.fetch(request('/tiles/20261122_124456_pt/12/2171/1459.pbf'), env);
  assert.equal(tile.status, 200);
  assert.equal(tile.headers.get('Access-Control-Allow-Origin'), 'https://astrozot.github.io');
  assert.equal(tile.headers.get('Content-Encoding'), null);
  assert.equal(requests[0][1].headers['User-Agent'], APP_AGENT);
  assert.equal(requests[0][0], 'https://tiles.openfreemap.org/planet/20261122_124456_pt/12/2171/1459.pbf');
  for (const [path, status] of [['/tiles/x/15/0/0.pbf', 400], ['/tiles/x/1/10/0.pbf', 400], ['/tiles/../../evil/1/0/0.pbf', 404], ['/?url=https://evil.test', 404]]) assert.equal((await relay.fetch(request(path), env)).status, status);
  assert.equal((await relay.fetch(request('/tilejson', 'POST'), env)).status, 405);
  assert.equal((await relay.fetch(request('/tilejson', 'GET', 'https://evil.test'), env)).status, 403);
  globalThis.fetch = async () => new Response(new Uint8Array(2_000_001));
  assert.equal((await relay.fetch(request('/tiles/x/1/0/0.pbf'), env)).status, 413);
  assert.equal(requests.length, 1);
} finally { globalThis.fetch = realFetch; }
console.log('Terra relay: app identification, CORS, fixed upstream, coordinate/method validation and size bounds passed.');

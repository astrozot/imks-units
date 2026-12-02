// Narrow OpenFreeMap relay, not an arbitrary URL proxy. No user data is kept.
export const APP_AGENT = 'Terra-imks-units/1.0 (+https://astrozot.github.io/imks-units/terra/)';
const MAX_TILE = 2_000_000;
export function allowedOrigin(origin, env) {
  return (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
}
export default {
  async fetch(request, env, context) {
    const url = new URL(request.url), origin = request.headers.get('Origin');
    const cors = origin && allowedOrigin(origin, env) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const error = (text, status) => new Response(text, { status, headers: { ...cors, 'Content-Type': 'text/plain' } });
    if (url.pathname === '/health' && request.method === 'GET') return new Response('Terra tile relay', { headers: cors });
    if (!origin || !allowedOrigin(origin, env)) return error('Origin not allowed', 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, OPTIONS' } });
    if (request.method !== 'GET') return error('Method not allowed', 405);
    let upstream;
    if (url.pathname === '/tilejson') upstream = 'https://tiles.openfreemap.org/planet';
    else {
      const match = /^\/tiles\/([a-zA-Z0-9_]+)\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(url.pathname);
      if (!match) return error('Unknown tile route', 404);
      const [, version, z, x, y] = match;
      if (+z > 14 || +x >= 2 ** +z || +y >= 2 ** +z) return error('Invalid tile coordinate', 400);
      upstream = `https://tiles.openfreemap.org/planet/${version}/${+z}/${+x}/${+y}.pbf`;
    }
    try {
      const response = await fetch(upstream, { headers: { 'User-Agent': APP_AGENT }, redirect: 'manual' });
      if (response.status >= 300 && response.status < 400) return error('Unexpected map source redirect', 502);
      if (response.status === 204) return new Response(null, { status: 204, headers: cors });
      if (!response.ok) return error(`Map source HTTP ${response.status}`, response.status);
      // Bound the response while reading, including sources without a length.
      const reader = response.body.getReader(), chunks = []; let size = 0;
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength;
        if (size > MAX_TILE) { await reader.cancel(); return error('Tile exceeds offline download limit', 413); }
        chunks.push(value);
      }
      return new Response(new Blob(chunks), { headers: { ...cors, 'Content-Type': url.pathname === '/tilejson' ? 'application/json' : 'application/x-protobuf', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
    } catch (failure) { console.error('Terra map source request failed:', failure.message); return error('Map source is unavailable', 502); }
  }
};

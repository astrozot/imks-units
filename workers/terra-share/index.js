// Holds the last position of each share, encrypted by the phone that sends it:
// the key is in the link given to friends, never here. A share's id is the hash
// of its writer's token, so whoever has the link can read it but not write it,
// and there is nothing to register. See README.md.
export const KEEP = 7 * 864e5; // The longest a position is kept without a new one.
const MAX_BODY = 2048, MIN_GAP = 4000;
export function allowedOrigin(origin, env) {
  return (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
}
// The first 128 bits of the token's SHA-256, in base64url (as shareId in terra/friends.js).
export async function idOf(token) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return btoa(String.fromCharCode(...hash.subarray(0, 16))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url), origin = request.headers.get('Origin');
    if (url.pathname === '/health' && request.method === 'GET') return new Response('Terra position relay');
    if (!origin || !allowedOrigin(origin, env)) return new Response('Origin not allowed', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    const answer = (text, status) => new Response(text, { status, headers: { ...headers, 'Content-Type': 'text/plain' } });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' } });
    const id = /^\/p\/([A-Za-z0-9_-]{22})$/.exec(url.pathname)?.[1];
    if (!id) return answer('Unknown route', 404);
    if (!['GET', 'PUT', 'DELETE'].includes(request.method)) return answer('Method not allowed', 405);
    const share = env.SHARES.get(env.SHARES.idFromName(id));
    if (request.method !== 'GET') {
      const token = /^Bearer ([A-Za-z0-9_-]{22,64})$/.exec(request.headers.get('Authorization') || '')?.[1];
      if (!token || await idOf(token) !== id) return answer('Not yours to change', 403);
    }
    let body;
    if (request.method === 'PUT') {
      if (Number(request.headers.get('Content-Length')) > MAX_BODY) return answer('Too large', 413);
      const text = await request.text();
      if (text.length > MAX_BODY) return answer('Too large', 413);
      let sent; try { sent = JSON.parse(text); } catch { return answer('Not JSON', 400); }
      if (typeof sent?.data !== 'string' || !/^[A-Za-z0-9_-]{40,1500}$/.test(sent.data) || !Number.isFinite(sent.expires)) return answer('Not a position', 400);
      body = JSON.stringify({ data: sent.data, expires: sent.expires });
    }
    const response = await share.fetch('https://share/', { method: request.method, body });
    return new Response(response.body, { status: response.status, headers: { ...headers, 'Content-Type': response.headers.get('Content-Type') || 'text/plain' } });
  }
};
// One share: { data, at, expires }, gone at `expires`.
export class Share {
  constructor(state) { this.storage = state.storage; }
  async fetch(request) {
    const now = Date.now(), kept = await this.storage.get('position'), live = kept && kept.expires > now ? kept : null;
    if (request.method === 'GET') return live ? Response.json({ data: live.data, at: live.at, now }) : new Response('No position', { status: 404 });
    if (request.method === 'DELETE') { await this.storage.deleteAlarm(); await this.storage.deleteAll(); return new Response(null, { status: 204 }); }
    if (live && now - live.at < MIN_GAP) return new Response('Too soon', { status: 429 });
    const sent = await request.json(), expires = Math.min(sent.expires, now + KEEP);
    if (expires <= now) return new Response('Already over', { status: 400 });
    await this.storage.put('position', { data: sent.data, at: now, expires });
    // (Set anew only when it must come sooner: alarm() looks at the time itself.)
    const alarm = await this.storage.getAlarm();
    if (alarm === null || alarm > expires) await this.storage.setAlarm(expires);
    return new Response(null, { status: 204 });
  }
  async alarm() {
    const kept = await this.storage.get('position');
    if (kept && kept.expires > Date.now()) await this.storage.setAlarm(kept.expires); else await this.storage.deleteAll();
  }
}

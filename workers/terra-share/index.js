// Holds the last position of each share, encrypted by the phone that sends it:
// the key is in the link given to friends, never here. A share's id is the hash
// of its writer's token, so whoever has the link can read it but not write it,
// and there is nothing to register. See README.md.
// Groups work alike: each member writes one encrypted position, whatever the
// number of members, and the answer holds everybody's.
export const KEEP = 7 * 864e5; // The longest a position is kept without a new one.
const MAX_BODY = 2048, MIN_GAP = 4000, DAY = 864e5;
export const IDLE = 60 * DAY; // A group nobody opens for this long is forgotten.
const MAX_MEMBERS = 30, MAX_INVITES = 10;
const ID = '[A-Za-z0-9_-]{22}', isSealed = (text, most = 1000) => typeof text === 'string' && text.length <= most && /^[A-Za-z0-9_-]{40,}$/.test(text);
const isId = text => typeof text === 'string' && new RegExp(`^${ID}$`).test(text);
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
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' } });
    const pass = async (space, name, options) => {
      const response = await space.get(space.idFromName(name)).fetch('https://share/', options);
      return new Response(response.body, { status: response.status, headers: { ...headers, 'Content-Type': response.headers.get('Content-Type') || 'text/plain' } });
    };
    const tokenOf = () => /^Bearer ([A-Za-z0-9_-]{22,64})$/.exec(request.headers.get('Authorization') || '')?.[1];
    // The body as an object, or the answer that refuses it.
    const read = async () => {
      if (Number(request.headers.get('Content-Length')) > MAX_BODY) return answer('Too large', 413);
      const text = await request.text();
      if (text.length > MAX_BODY) return answer('Too large', 413);
      try { const value = JSON.parse(text); if (value && typeof value === 'object' && !Array.isArray(value)) return value; } catch { /* refused below */ }
      return answer('Not JSON', 400);
    };
    const group = new RegExp(`^/g/(${ID})(?:/(invite|${ID}))?$`).exec(url.pathname);
    if (group) {
      const [, id, more] = group, token = tokenOf();
      const what = { POST: more === 'invite' ? 'invite' : more ? null : 'create', PUT: more ? null : 'sync', DELETE: more === 'invite' ? null : 'leave' }[request.method];
      if (!what) return answer('Method not allowed', 405);
      if (!token) return answer('Not a member', 403);
      const me = await idOf(token);
      // The group's id is its creator's: nobody else can make it, or remove others.
      if ((what === 'create' || (what === 'leave' && more && more !== me)) && me !== id) return answer('Not yours to change', 403);
      let body = {};
      if (what !== 'leave') { body = await read(); if (body instanceof Response) return body; }
      const { info, data, expires, invite, max, hash } = body;
      const valid = what === 'leave'
        || (what === 'create' && isSealed(info) && Number.isInteger(max) && max >= 2 && max <= MAX_MEMBERS)
        || (what === 'invite' && isId(hash) && Number.isFinite(expires))
        || (what === 'sync' && (info === undefined || isSealed(info)) && (invite === undefined || isId(invite)) && (data === undefined || data === null || (isSealed(data) && Number.isFinite(expires))));
      if (!valid) return answer('Not understood', 400);
      return pass(env.GROUPS, id, { method: 'POST', body: JSON.stringify({ what, me, whom: more || me, info, data, expires, max, hash, invite: invite && await idOf(invite) }) });
    }
    const code = new RegExp(`^/i/(${ID})$`).exec(url.pathname)?.[1];
    if (code) {
      if (request.method === 'GET') return pass(env.INVITES, code, { method: 'GET' });
      if (request.method !== 'PUT') return answer('Method not allowed', 405);
      const body = await read(); if (body instanceof Response) return body;
      if (!isSealed(body.data) || !Number.isFinite(body.expires)) return answer('Not an invitation', 400);
      return pass(env.INVITES, code, { method: 'PUT', body: JSON.stringify({ data: body.data, expires: body.expires }) });
    }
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

// One group: { max, used }, the hashes of the invitations still good, and for
// each member { info, joined, data, at, expires }: a sealed name, and the last
// sealed position while they share it.
export class Group {
  constructor(state) { this.storage = state.storage; }
  async wake(at) { const alarm = await this.storage.getAlarm(); if (alarm === null || alarm > at) await this.storage.setAlarm(at); }
  async fetch(request) {
    const { what, me, whom, info, data, expires, max, hash, invite } = await request.json(), now = Date.now(), { storage } = this;
    const no = (text, status) => new Response(text, { status });
    let group = await storage.get('group');
    if (group && group.used + IDLE <= now) { await storage.deleteAlarm(); await storage.deleteAll(); group = undefined; }
    if (what === 'create') {
      if (group) return no('Already there', 409);
      await storage.put('group', { max, used: now }); await storage.put(`m:${me}`, { info, joined: now });
      await this.wake(now + IDLE);
      return this.answer(now);
    }
    if (!group) return no('No such group', 404);
    const mine = await storage.get(`m:${me}`), invites = ((await storage.get('invites')) || []).filter(i => i.expires > now);
    if (what === 'leave') {
      if (!mine) return no('Not a member', 403);
      await storage.delete(`m:${whom}`);
      // (Who is removed may still hold an invitation: none stays good.)
      if (whom !== me) await storage.put('invites', []);
      if (!(await storage.list({ prefix: 'm:' })).size) { await storage.deleteAlarm(); await storage.deleteAll(); }
      return new Response(null, { status: 204 });
    }
    if (what === 'invite') {
      if (!mine) return no('Not a member', 403);
      if (expires <= now) return no('Already over', 400);
      await storage.put('invites', [...invites, { hash, expires: Math.min(expires, now + DAY) }].slice(-MAX_INVITES));
      return new Response(null, { status: 204 });
    }
    const next = mine ? { ...mine } : { joined: now };
    if (!mine) {
      if (!invite || !info || !invites.some(i => i.hash === invite)) return no('Not a member', 403);
      const count = (await storage.list({ prefix: 'm:' })).size;
      if (count >= group.max) return no('Full', 409);
      // An invitation for one friend is spent.
      if (count + 1 >= group.max) await storage.put('invites', []);
    }
    if (info) next.info = info;
    if (data === null) { delete next.data; delete next.at; delete next.expires; }
    else if (data) {
      const end = Math.min(expires, now + KEEP);
      if (end <= now) return no('Already over', 400);
      if (next.data && now - next.at < MIN_GAP) return no('Too soon', 429);
      Object.assign(next, { data, at: now, expires: end }); await this.wake(end);
    }
    if (!mine || info || data !== undefined) await storage.put(`m:${me}`, next);
    if (now - group.used > DAY) await storage.put('group', { ...group, used: now });
    return this.answer(now);
  }
  async answer(now) {
    const members = [...await this.storage.list({ prefix: 'm:' })].map(([key, m]) => ({ id: key.slice(2), info: m.info, joined: m.joined, ...(m.data && m.expires > now ? { data: m.data, at: m.at } : {}) }));
    const invites = ((await this.storage.get('invites')) || []).filter(i => i.expires > now).map(i => i.hash);
    return Response.json({ now, members: members.sort((a, b) => a.joined - b.joined), invites });
  }
  // Positions past their end are deleted; so is a group long unused.
  async alarm() {
    const now = Date.now(), group = await this.storage.get('group');
    if (!group || group.used + IDLE <= now) { await this.storage.deleteAll(); return; }
    let next = group.used + IDLE;
    for (const [key, m] of await this.storage.list({ prefix: 'm:' })) {
      if (!m.data) continue;
      if (m.expires <= now) await this.storage.put(key, { info: m.info, joined: m.joined }); else next = Math.min(next, m.expires);
    }
    await this.storage.setAlarm(next);
  }
}
// What a short code opens: a sealed invitation, for a day at most.
export class Invite {
  constructor(state) { this.storage = state.storage; }
  async fetch(request) {
    const now = Date.now(), kept = await this.storage.get('invite'), live = kept && kept.expires > now ? kept : null;
    if (request.method === 'GET') return live ? Response.json({ data: live.data }) : new Response('No invitation', { status: 404 });
    if (live) return new Response('Already used', { status: 409 });
    const { data, expires } = await request.json(), end = Math.min(expires, now + DAY);
    if (end <= now) return new Response('Already over', { status: 400 });
    await this.storage.put('invite', { data, expires: end }); await this.storage.setAlarm(end);
    return new Response(null, { status: 204 });
  }
  async alarm() { await this.storage.deleteAll(); }
}

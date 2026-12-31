// Friends who see each other's positions: the groups (two friends are a group
// of two), their invitations and what goes through the relay
// (workers/terra-share). Each member sends one position for the whole group,
// sealed with the group's key, and the answer holds everybody's. The relay
// never has the key. Tested in Node.
import { shareId, seal, open, HOUR, KEEP } from './friends.js';

const B64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = n => B64(crypto.getRandomValues(new Uint8Array(n)));
export const INVITE_LASTS = 24 * HOUR, PAIR = 2, MANY_MEMBERS = 30;

// --- Codes ------------------------------------------------------------------
// Eight letters and digits, none that looks like another (Crockford's), to be
// read out or typed: what a code opens at the relay, and the key to read it,
// both come from it through a slow derivation, so that trying codes is slow too.
const SIGNS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', ROUNDS = 600000;
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => SIGNS[b % 32]).join('');
export const showCode = code => `${code.slice(0, 4)}-${code.slice(4)}`;
const plain = text => text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
const isCode = text => /^[0-9A-HJKMNP-TV-Z]{8}$/.test(text);
// The code in what was typed or pasted: itself, a link, or the message around
// them. Null when there is none.
export function readCode(text) {
  const whole = plain(String(text));
  if (isCode(whole)) return whole;
  const found = /#join=([0-9A-Za-z]{4}-?[0-9A-Za-z]{4})(?![0-9A-Za-z])/.exec(text) || /(?<![0-9A-Za-z-])([0-9A-Z]{4}-[0-9A-Z]{4})(?![0-9A-Za-z-])/.exec(text);
  const code = found && plain(found[1]);
  return code && isCode(code) ? code : null;
}
export async function codeKeys(code) {
  const from = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('terra-invitation'), iterations: ROUNDS }, from, 256));
  return { id: B64(bits.subarray(0, 16)), key: B64(bits.subarray(16)) };
}

// --- Groups -----------------------------------------------------------------
// What this device keeps of a group: { id, key, token, me, pair, title,
// members: [{ id, who, name, last }] }. `who` is the same person's in every
// group, so they are drawn once. The creator's member id is the group's.
export async function newGroup({ pair = false, title = '' } = {}) {
  const token = random(24), id = await shareId(token);
  return { id, key: random(16), token, me: id, pair, title: pair ? '' : title, members: [] };
}
export const newPerson = () => random(12);
export const isOwner = group => group.id === group.me;
export const others = group => group.members.filter(m => m.id !== group.me);
// Sealed for its writer and its use: the relay cannot pass one off as another.
const place = (group, member, use) => ({ id: `${group.id}/${member}/${use}`, key: group.key });

// Sharing with a group: `until` is when it ends, null: when stopped; missing:
// it begins (for `hours`) once somebody else is there. Alone, nothing is sent.
export const isSharing = (group, now = Date.now()) => !!group.sharing && !group.gone && others(group).length > 0 && group.until !== undefined && (group.until === null || group.until > now);
export const begin = (group, now = Date.now()) => { if (group.sharing && group.until === undefined && others(group).length) group.until = group.hours ? now + group.hours * HOUR : null; };

// Everybody on the map once: the latest position of each person among the
// groups shown, less the people hidden. [{ who, name, last }]
export function people(groups, hidden = []) {
  const found = new Map();
  for (const group of groups) {
    if (group.off) continue;
    for (const { who, name, last } of others(group)) {
      if (!last || hidden.includes(who)) continue;
      if (!(found.get(who)?.last.time >= last.time)) found.set(who, { who, name, last });
    }
  }
  return [...found.values()];
}

export function groupRelay(base, fetcher = (...args) => fetch(...args)) {
  async function call(method, path, token, body) {
    const response = await fetcher(`${base}${path}`, { method, cache: 'no-store', signal: AbortSignal.timeout(15000), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    return response.status === 204 ? null : response.json();
  }
  const info = (group, person) => seal(place(group, group.me, 'info'), { name: person.name, who: person.who });
  // The members in an answer. One that cannot be read is left out.
  async function membersOf(group, { now, members }) {
    const read = await Promise.all(members.map(async m => {
      try {
        const { name, who } = await open(place(group, m.id, 'info'), m.info), member = { id: m.id, who: String(who).slice(0, 40), name: String(name).slice(0, 40), last: null };
        if (m.data) {
          const p = await open(place(group, m.id, 'position'), m.data);
          // (On this device's clock, however the friend's is set: as in friends.js.)
          if (Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180) member.last = { lat: p.lat, lon: p.lon, accuracy: Number.isFinite(p.accuracy) ? p.accuracy : null, time: Date.now() - Math.max(0, now - m.at) - Math.max(0, p.sent - p.time) };
        }
        return member;
      } catch { return null; }
    }));
    return read.filter(Boolean);
  }
  const api = {
    async create(group, person) {
      const answer = await call('POST', `/g/${group.id}`, group.token, { info: await info(group, person), max: group.pair ? PAIR : MANY_MEMBERS });
      group.members = await membersOf(group, answer);
    },
    // Sends what is new (a position, null to take it back, a name) and brings
    // the group up to date, all in one request.
    async sync(group, { fix, person, invite } = {}, now = Date.now()) {
      const body = {};
      if (person) body.info = await info(group, person);
      if (invite) body.invite = invite;
      if (fix === null) body.data = null;
      else if (fix) {
        body.data = await seal(place(group, group.me, 'position'), { lat: +fix.lat.toFixed(5), lon: +fix.lon.toFixed(5), accuracy: Math.round(fix.accuracy) || null, time: Math.round(fix.time), sent: now });
        body.expires = group.until ?? now + KEEP;
      }
      const answer = await call('PUT', `/g/${group.id}`, group.token, body);
      group.members = await membersOf(group, answer);
      if (group.invite && !answer.invites.includes(group.invite.hash)) group.invite = null;
    },
    // Leaves, or (its creator only) removes another member.
    leave: (group, member) => call('DELETE', `/g/${group.id}${member ? `/${member}` : ''}`, group.token),
    // { code, until, hash }: good for a day, and only once between two friends.
    async invite(group, person, now = Date.now()) {
      const secret = random(16), hash = await shareId(secret), until = now + INVITE_LASTS;
      await call('POST', `/g/${group.id}/invite`, group.token, { hash, expires: until });
      for (let tries = 0; ; tries++) {
        const code = newCode(), at = await codeKeys(code);
        try {
          await call('PUT', `/i/${at.id}`, null, { data: await seal(at, { group: group.id, key: group.key, secret, pair: group.pair, title: group.title, from: person.name }), expires: until });
          return { code, until, hash };
        } catch (error) { if (error.status !== 409 || tries > 2) throw error; }
      }
    },
    // What a code invites to, or null when it is not (or no longer) good.
    async look(code) {
      const at = await codeKeys(code);
      try {
        const { group, key, secret, pair, title, from } = await open(at, (await call('GET', `/i/${at.id}`)).data);
        return { group, key, secret, pair: !!pair, title: String(title || '').slice(0, 40), from: String(from || '').slice(0, 40) };
      } catch (error) { if (error.status === 404) return null; throw error; }
    },
    async join(invitation, person) {
      const token = random(24), group = { id: invitation.group, key: invitation.key, token, me: await shareId(token), pair: invitation.pair, title: invitation.title, members: [] };
      await api.sync(group, { person, invite: invitation.secret });
      return group;
    },
  };
  return api;
}

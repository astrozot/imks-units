// Sharing your position with friends: the secrets, the encryption and what goes
// through the relay (workers/terra-share). A link carries the share's id and its
// key; the token that lets you write stays on this device. The relay sees only
// the id, an encrypted text and when it ends. Tested in Node.
const B64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytesOf = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const random = n => B64(crypto.getRandomValues(new Uint8Array(n)));

export const HOUR = 3600e3, DURATIONS = [3, 6, 12, 24, 48]; // Hours; 0: until you stop.
export const KEEP = 7 * 24 * HOUR; // The relay's: how long the last position stays without a new one.
export const OLD = 15 * 60e3; // A position this old is drawn faded.
const SOONEST = 30e3, LATEST = 120e3, MOVED = 25;

export const isId = text => /^[A-Za-z0-9_-]{22}$/.test(text || '');
export async function shareId(token) {
  return B64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).subarray(0, 16));
}
// A new share: for `hours`, or until stopped.
export async function newShare(hours, label = '', now = Date.now()) {
  const token = random(24);
  return { id: await shareId(token), key: random(16), token, label, created: now, until: hours ? now + hours * HOUR : null };
}
export const isOver = (share, now = Date.now()) => share.until !== null && share.until <= now;

const keyOf = key => crypto.subtle.importKey('raw', bytesOf(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
const named = id => new TextEncoder().encode(id);
export async function seal({ id, key }, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: named(id) }, await keyOf(key), new TextEncoder().encode(JSON.stringify(value))));
  const all = new Uint8Array(12 + data.length); all.set(iv); all.set(data, 12);
  return B64(all);
}
// Throws when the text was not sealed with this id and key.
export async function open({ id, key }, text) {
  const all = bytesOf(text);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12), additionalData: named(id) }, await keyOf(key), all.subarray(12))));
}

const metres = (a, b) => { const k = Math.PI / 180; return 6371000 * Math.hypot((a.lat - b.lat) * k, (a.lon - b.lon) * k * Math.cos(a.lat * k)); };
// Whether a fix is worth sending after the last one sent ({ …fix, at }).
export function isDue(fix, sent, now = Date.now()) {
  if (!sent) return true;
  const since = now - sent.at;
  if (since < SOONEST || fix.time <= sent.time) return false;
  return since >= LATEST || metres(fix, sent) > Math.max(MOVED, fix.accuracy || 0) || fix.accuracy < sent.accuracy / 2;
}
// How long to wait before asking for a friend's position again.
export const pause = (friend, now = Date.now()) => friend.last && now - friend.last.time < 10 * 60e3 ? 30e3 : 120e3;

// The relay. `fix`: { lat, lon, accuracy, time }. Each rejects without a connection.
export function relay(base, fetcher = (...args) => fetch(...args)) {
  const call = (id, options) => fetcher(`${base}/p/${id}`, { cache: 'no-store', signal: AbortSignal.timeout(15000), ...options });
  return {
    async send(share, fix, now = Date.now()) {
      const data = await seal(share, { lat: +fix.lat.toFixed(5), lon: +fix.lon.toFixed(5), accuracy: Math.round(fix.accuracy) || null, time: Math.round(fix.time), sent: now, until: share.until });
      const response = await call(share.id, { method: 'PUT', headers: { Authorization: `Bearer ${share.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ data, expires: share.until ?? now + KEEP }) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    },
    async stop(share) {
      const response = await call(share.id, { method: 'DELETE', headers: { Authorization: `Bearer ${share.token}` } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    },
    // { lat, lon, accuracy, time, until }, or null when there is none (ended, or
    // not yet begun). `time` is on this device's clock, however the friend's is
    // set: its age when sent, plus the time since then on the relay's clock.
    async read(friend) {
      const response = await call(friend.id);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { data, at, now } = await response.json(), value = await open(friend, data);
      if (!(Math.abs(value.lat) <= 90) || !(Math.abs(value.lon) <= 180)) throw new Error('Not a position');
      const age = Math.max(0, now - at) + Math.max(0, value.sent - value.time);
      return { lat: value.lat, lon: value.lon, accuracy: Number.isFinite(value.accuracy) ? value.accuracy : null, time: Date.now() - age, until: Number.isFinite(value.until) ? value.until : null };
    },
  };
}

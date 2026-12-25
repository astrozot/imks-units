// Phone number and address of a hut, hotel or restaurant, looked up when its
// panel opens: the map tiles carry neither. Source: Nominatim, OpenStreetMap's
// public geocoder (CORS; at most one request a second, only for a place the
// user opens: https://operations.osmfoundation.org/policies/nominatim/).
// Answers stay on the device, so a place opened before shows them offline.
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/';
const MAX_AGE = 30 * 864e5, KEEP = 300, NEAR = .002; // about 200 m
const TYPES = /^(alpine_hut|wilderness_hut|hotel|motel|hostel|guest_house|chalet|restaurant|shelter)$/;
const UNSTAFFED = /bivouac|shelter|basic hut|wilderness_hut/i;
const CONTACT = /\bhut\b|alpine_hut|hotel|motel|hostel|guest.house|bed.and.breakfast|chalet|dormitory|restaurant/i;
// Whether a mapped type (or Terra's text for it) is a place one would phone.
export const hasContacts = kind => CONTACT.test(kind || '') && !UNSTAFFED.test(kind);
export const isHut = kind => /\bhut\b|_hut|shelter|bivouac/i.test(kind || '');
const NUMBER_FIRST = new Set(['fr', 'gb', 'ie', 'us', 'ca', 'au', 'nz', 'lu']);

export function phoneNumbers(tags = {}) {
  const found = new Map();
  for (const key of ['phone', 'contact:phone', 'mobile', 'contact:mobile']) for (const part of String(tags[key] || '').split(/[;,]/)) {
    const text = part.trim(), dial = text.replace(/\(0\)/, '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
    if (dial.replace('+', '').length >= 5 && dial.length <= 17 && !found.has(dial)) found.set(dial, text);
  }
  return [...found].map(([dial, text]) => ({ text, dial }));
}
// "Via Roma 12, 38066 Riva del Garda". Nominatim fills in the nearest road
// where none is mapped: for a hut that is often a trail, so it is left out
// there unless the address has a house number.
export function formatAddress(a = {}, { hut = false } = {}) {
  const road = a.road || a.pedestrian || a.square || '', number = a.house_number || '';
  const street = number && road ? (NUMBER_FIRST.has(a.country_code) ? `${number} ${road}` : `${road} ${number}`) : hut ? '' : road;
  const town = a.city || a.town || a.village || a.municipality || '';
  return [street, [a.postcode, town].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
// Of Nominatim's answers, the hut, hotel or restaurant nearest the point.
// The same place can be there twice (hotel and restaurant): phones are merged.
export function pickContacts(results, lat, lon) {
  const scale = Math.cos(lat * Math.PI / 180);
  const near = (Array.isArray(results) ? results : []).filter(r => TYPES.test(r?.type) || TYPES.test(r?.extratags?.tourism))
    .map(r => [Math.hypot(r.lat - lat, (r.lon - lon) * scale), r]).filter(([d]) => d < NEAR).sort((a, b) => a[0] - b[0]).map(([, r]) => r);
  if (!near.length) return null;
  const phones = new Map(near.flatMap(r => phoneNumbers(r.extratags || {})).map(p => [p.dial, p]));
  const hut = near.some(r => /_hut$/.test(r.type) || /_hut$/.test(r.extratags?.tourism));
  return { phones: [...phones.values()], address: formatAddress(near[0].address, { hut }) };
}

// The hut at a point in Terra's hut files (see trails.js), within about 100 m:
// its phone numbers, known offline too. `readCell(x, y)` gives a z8 cell's huts.
export async function hutPhones(lat, lon, readCell) {
  const s = Math.sin(lat * Math.PI / 180), x = (lon + 180) / 360 * 2 ** 26, y = (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** 26;
  let best = null, reach = 160 / Math.cos(lat * Math.PI / 180);
  for (const hut of await readCell(Math.floor(x / 2 ** 18), Math.floor(y / 2 ** 18))) { const d = Math.hypot(hut.x - x, hut.y - y); if (d < reach) { best = hut; reach = d; } }
  return best ? phoneNumbers({ phone: best.phone }) : [];
}

export function createContacts({ load, save, fetchImpl = (...args) => fetch(...args), now = Date.now, language = () => 'en', wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  let queue = Promise.resolve(), last = -Infinity;
  // `name` null: ask by position alone (your own name for a saved place stays
  // on the device). `current()`: false once the panel shows something else.
  // → { phones, address }, null when the place is not found; throws when unreachable.
  return async function contacts({ lat, lon, name = null, current = () => true }) {
    const key = `${lat.toFixed(4)},${lon.toFixed(4)}`, kept = load()?.[key];
    if (kept && now() - kept.at < MAX_AGE) return kept.data;
    const ask = async () => {
      const pause = last + 1100 - now();
      if (pause > 0) await wait(pause);
      if (!current()) return null;
      last = now();
      const url = new URL(name ? 'search' : 'reverse', NOMINATIM_URL), set = (k, v) => url.searchParams.set(k, v);
      if (name) { set('q', name); set('viewbox', [lon - .005, lat + .004, lon + .005, lat - .004].map(v => v.toFixed(5)).join(',')); set('bounded', 1); set('limit', 5); }
      else { set('lat', lat.toFixed(6)); set('lon', lon.toFixed(6)); set('zoom', 18); set('layer', 'poi'); }
      set('format', 'jsonv2'); set('extratags', 1); set('addressdetails', 1); set('accept-language', language());
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`Nominatim: HTTP ${response.status}`);
      const answer = await response.json(), data = pickContacts(Array.isArray(answer) ? answer : [answer], lat, lon);
      const entries = Object.entries({ ...load(), [key]: { at: now(), data } }).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP);
      save(Object.fromEntries(entries));
      return data;
    };
    const job = queue.then(ask); queue = job.catch(() => {});
    try { return await job; } catch (error) { if (kept) return kept.data; throw error; }
  };
}

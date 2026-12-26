// Phone, website and address of a hut, hotel or restaurant, and the Wikipedia
// article of any named feature, looked up when its panel opens: the map tiles
// carry none. Source: Nominatim, OpenStreetMap's public geocoder (CORS; at most
// one request a second, only for a place the user opens:
// https://operations.osmfoundation.org/policies/nominatim/), then Wikidata for
// the article in the user's language. Answers stay on the device, so a place
// opened before shows them offline. Huts' numbers also come from Overture Maps
// (hut-phones.json, made by tools/trails/hut-phones.py), and the user can
// confirm, delete and add numbers.
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/';
export const WIKIDATA_URL = 'https://www.wikidata.org/w/api.php';
const MAX_AGE = 30 * 864e5, KEEP = 500, NEAR = .002; // about 200 m
// Kept answers of another version are asked again (and used when that fails).
const VERSION = 2;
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
// The same number, however written ("0461 1234567", "+39 0461 1234567").
const tail = dial => dial.replace(/\D/g, '').slice(-7);
export const sameNumber = (a, b) => tail(a) === tail(b);
export function websiteOf(tags = {}) {
  for (const key of ['website', 'contact:website', 'url']) {
    const text = String(tags[key] || '').split(';')[0].trim();
    if (!text) continue;
    try {
      const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
      if (/^https?:$/.test(url.protocol) && url.hostname.includes('.')) return url.href;
    } catch { /* not an address */ }
  }
  return null;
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
  const tagged = near.map(r => r.extratags || {});
  return { phones: [...phones.values()], address: formatAddress(near[0].address, { hut }), website: tagged.map(websiteOf).find(Boolean) || null, article: articleOf(tagged) };
}

// --- Wikipedia ---------------------------------------------------------------------
// What kind of named feature a panel shows, to find the same one in Nominatim:
// its `match`, how far around to look (`box`, degrees) and whether the feature
// may lie farther (`wide`: a river's or lake's centre can be far from the tap).
const GROUPS = {
  lodging: { box: .005 },
  peak: { box: .02, match: r => r.category === 'natural' && /^(peak|volcano|ridge|hill|mountain_range|massif)$/.test(r.type) },
  pass: { box: .02, match: r => r.category === 'mountain_pass' || (r.category === 'natural' && /^(saddle|mountain_pass)$/.test(r.type)) },
  river: { box: .25, wide: true, match: r => r.category === 'waterway' },
  lake: { box: .1, wide: true, match: r => r.category === 'water' || r.category === 'landuse' || (r.category === 'natural' && /^(water|bay|strait|glacier)$/.test(r.type)) },
  settlement: { box: .1, match: r => r.category === 'place' || r.category === 'boundary' },
  other: { box: .02, match: r => !/^(highway|railway|shop|office|building)$/.test(r.category) },
};
const PLAIN = /\b(path|track|tracks|trail|cycle|cycling|cycleway|foot|footpath|footway|footways|steps|bridleway|pedestrian|road|roads|street|motorway|trunk|primary|secondary|tertiary|minor|service|rail|railway|guidepost|signpost|parking|toilets|bicycle|drinking|information|aerialway|cable car|bus|house|address|coordinates)\b|water.point|point on the map/i;
export function featureGroup(...kinds) {
  const kind = kinds.filter(Boolean).join(' ').replace(/_/g, ' ');
  if (!kind) return null;
  if (kinds.some(hasContacts) || kinds.some(isHut)) return 'lodging';
  if (/\b(pass|saddle)\b/i.test(kind)) return 'pass';
  if (/\b(peak|volcano|summit|mountain|hill|ridge)\b/i.test(kind)) return 'peak';
  if (/\b(river|stream|canal|waterway|torrent)\b/i.test(kind) && !/\blake\b/i.test(kind)) return 'river';
  if (/\b(lake|water|reservoir|glacier|sea|bay|pond)\b/i.test(kind) && !PLAIN.test(kind)) return 'lake';
  if (/\b(city|town|village|hamlet|suburb|district|settlement|municipality|locality|neighbourhood)\b/i.test(kind)) return 'settlement';
  return PLAIN.test(kind) ? null : 'other';
}
// "Torrente Avisio" on the map is a piece of the river "Avisio", which has the article.
const riverName = name => name.replace(/^(torrente|fiume|torrent|fleuve|rivière|river)\s+|\s+river$/i, '') || name;
const plainName = text => String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
const nameParts = text => [plainName(text), ...plainName(text).split(/\s+[-–/|]\s+|\s*[/;()]\s*/)].filter(Boolean);
export function articleOf(tagged) {
  // A town is there twice (point and municipality): the one with an article mapped.
  const tags = tagged.find(t => /^[a-z-]+:./.test(t.wikipedia || '')) || tagged.find(t => /^Q\d+$/.test(t.wikidata || ''));
  return tags ? { wikidata: /^Q\d+$/.test(tags.wikidata || '') ? tags.wikidata : null, wikipedia: /^[a-z-]+:./.test(tags.wikipedia || '') ? tags.wikipedia : null } : null;
}
// Of Nominatim's answers, the feature at the point: its outline holds the point
// or it is close by, best with the same name, then the smallest (a town before
// its province).
export function pickArticle(results, { lat, lon, name, group }) {
  const { match, wide } = GROUPS[group], scale = Math.cos(lat * Math.PI / 180), wanted = new Set(nameParts(group === 'river' ? riverName(name) : name));
  const found = (Array.isArray(results) ? results : []).filter(r => r?.extratags && match?.(r)).map(r => {
    const [south, north, west, east] = (r.boundingbox || [r.lat, r.lat, r.lon, r.lon]).map(Number), pad = .003;
    const inside = lat >= south - pad && lat <= north + pad && lon >= west - pad && lon <= east + pad;
    const away = Math.hypot(r.lat - lat, (r.lon - lon) * scale);
    return { r, ok: inside || (!wide && away < (group === 'settlement' ? .05 : .01)), same: nameParts(r.name).some(p => wanted.has(p)), size: (north - south) * (east - west), away };
  }).filter(f => f.ok && (f.same || group !== 'other'));
  found.sort((a, b) => b.same - a.same || a.size - b.size || a.away - b.away);
  const best = found[0];
  return best ? articleOf(found.filter(f => f.same === best.same).map(f => f.r.extratags)) : null;
}
const wikiPage = tag => { const at = tag.indexOf(':'); return `https://${tag.slice(0, at)}.wikipedia.org/wiki/${encodeURIComponent(tag.slice(at + 1).replace(/ /g, '_'))}`; };
// The article's address: in the user's language, else the language mapped,
// else English or another of the app's.
export async function articleUrl(article, language, fetchImpl = (...args) => fetch(...args)) {
  if (!article) return null;
  const mapped = article.wikipedia?.split(':')[0], languages = [...new Set([language, mapped, 'en', 'it', 'de', 'fr', 'es'])].filter(l => /^[a-z]{2,3}$/.test(l || ''));
  if (article.wikipedia && mapped === language) return wikiPage(article.wikipedia);
  if (article.wikidata) try {
    const url = new URL(WIKIDATA_URL);
    for (const [k, v] of Object.entries({ action: 'wbgetentities', ids: article.wikidata, props: 'sitelinks/urls', sitefilter: languages.map(l => `${l}wiki`).join('|'), format: 'json', origin: '*' })) url.searchParams.set(k, v);
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`Wikidata: HTTP ${response.status}`);
    const links = (await response.json()).entities?.[article.wikidata]?.sitelinks || {};
    for (const l of languages) { const link = links[`${l}wiki`]?.url; if (/^https:\/\/[a-z]+\.wikipedia\.org\/wiki\//.test(link || '')) return link; }
  } catch (error) { if (!article.wikipedia) throw error; }
  return article.wikipedia ? wikiPage(article.wikipedia) : null;
}

// --- Links to other maps -------------------------------------------------------------
// A hut or hotel is searched by name there (its own page has more), anything
// else is a pin at the coordinates.
export function mapLinks({ lat, lon, name, group }) {
  const at = `${lat.toFixed(6)},${lon.toFixed(6)}`, q = name && encodeURIComponent(name);
  return group === 'lodging' && q
    ? { google: `https://www.google.com/maps/search/${q}/@${at},17z`, apple: `https://maps.apple.com/?q=${q}&sll=${at}&z=17` }
    : { google: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(at)}`, apple: `https://maps.apple.com/?ll=${at}&q=${q || encodeURIComponent(at)}` };
}

// Position in z14 units (2^26 around the world), as in the hut files.
function units(lat, lon) {
  const s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * 2 ** 26, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** 26, 160 / Math.cos(lat * Math.PI / 180)];
}
// The hut at a point in Terra's hut files (see trails.js), within about 100 m:
// its phone numbers, known offline too. `readCell(x, y)` gives a z8 cell's huts.
export async function hutPhones(lat, lon, readCell) {
  let best = null, [x, y, reach] = units(lat, lon);
  for (const hut of await readCell(Math.floor(x / 2 ** 18), Math.floor(y / 2 ** 18))) { const d = Math.hypot(hut.x - x, hut.y - y); if (d < reach) { best = hut; reach = d; } }
  return best ? phoneNumbers({ phone: best.phone }) : [];
}
// Overture's numbers for the hut at a point, from hut-phones.json's list.
export function overturePhones(lat, lon, huts) {
  let best = null, [x, y, reach] = units(lat, lon);
  for (const hut of huts) { const d = Math.hypot(hut[0] - x, hut[1] - y); if (d < reach) { best = hut; reach = d; } }
  return best ? phoneNumbers({ phone: best[2] }).map(p => ({ ...p, text: p.text.replace(/^(\+(?:39|41|43|47|64|423))(?=\d)/, '$1 ') })) : [];
}

// --- The user's own numbers ------------------------------------------------------------
// Per place: numbers confirmed, deleted (by their digits) and added. A place is
// known by its position and, where the map gives one, its name: a hotel and a
// restaurant can share a building.
export function phoneEdits({ load, save }) {
  const all = () => { const list = load(); return Array.isArray(list) ? list.filter(e => Number.isFinite(e?.lat) && Number.isFinite(e?.lon)) : []; };
  const nearest = (list, { lat, lon, name }) => {
    let best = null, bestD = Infinity;
    for (const e of list) {
      const d = Math.hypot(e.lat - lat, (e.lon - lon) * Math.cos(lat * Math.PI / 180)) * 111195, named = name && e.name;
      if (d < bestD && (named ? e.name === name && d < 100 : d < 30)) { best = e; bestD = d; }
    }
    return best;
  };
  const clean = e => ({ confirmed: e?.confirmed || [], deleted: e?.deleted || [], added: e?.added || [] });
  const change = (place, edit) => {
    const list = all(), old = nearest(list, place), next = { lat: place.lat, lon: place.lon, name: place.name || null, ...old, ...edit(clean(old)) };
    const rest = list.filter(e => e !== old);
    save(next.confirmed.length || next.deleted.length || next.added.length ? [...rest, next] : rest);
  };
  const without = (dials, dial) => dials.filter(d => !sameNumber(d, dial));
  return {
    get: place => clean(nearest(all(), place)),
    confirm: (place, dial, on = true) => change(place, e => ({ ...e, confirmed: on ? [...without(e.confirmed, dial), dial] : without(e.confirmed, dial) })),
    // A number you added goes; one from the data is remembered as wrong.
    remove: (place, dial) => change(place, e => e.added.some(p => sameNumber(p.dial, dial))
      ? { ...e, added: e.added.filter(p => !sameNumber(p.dial, dial)), confirmed: without(e.confirmed, dial) }
      : { ...e, confirmed: without(e.confirmed, dial), deleted: [...without(e.deleted, dial), dial] }),
    restore: place => change(place, e => ({ ...e, deleted: [] })),
    // Puts back what get() gave before a change (Undo).
    put: (place, before) => change(place, () => before),
    // Returns false when the text is not a phone number.
    add(place, text) {
      const [number] = phoneNumbers({ phone: String(text).replace(/[;,]/g, ' ').trim().slice(0, 40) });
      if (!number) return false;
      change(place, e => ({ ...e, deleted: without(e.deleted, number.dial), added: [...e.added.filter(p => !sameNumber(p.dial, number.dial)), number] }));
      return true;
    },
  };
}
// The numbers to show: yours, then OpenStreetMap's, then Overture's where it has
// another; confirmed ones first. `hidden`: how many you deleted.
export function listNumbers({ osm = [], overture = [], edits }) {
  const numbers = [], hidden = [];
  for (const [source, list] of [['user', edits.added], ['osm', osm], ['overture', overture]]) for (const p of list) {
    if (numbers.some(n => sameNumber(n.dial, p.dial))) continue;
    if (edits.deleted.some(d => sameNumber(d, p.dial))) { if (!hidden.some(d => sameNumber(d, p.dial))) hidden.push(p.dial); continue; }
    numbers.push({ ...p, source, confirmed: edits.confirmed.some(d => sameNumber(d, p.dial)) });
  }
  return { numbers: numbers.sort((a, b) => b.confirmed - a.confirmed), hidden: hidden.length };
}

export function createContacts({ load, save, fetchImpl = (...args) => fetch(...args), now = Date.now, language = () => 'en', wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  let queue = Promise.resolve(), last = -Infinity;
  // `name` null: ask by position alone (your own name for a saved place stays
  // on the device); only a hut, hotel or restaurant can be found that way.
  // `current()`: false once the panel shows something else.
  // → { phones, address, website, wiki }, null when the place is not found; throws when unreachable.
  return async function contacts({ lat, lon, name = null, group = 'lodging', current = () => true }) {
    if (!name && group !== 'lodging') return null;
    // A lodging keeps the key it always had; other features there have their own.
    const lang = language(), key = `${lat.toFixed(4)},${lon.toFixed(4)}${group === 'lodging' ? '' : `,${group},${name}`}`, kept = load()?.[key];
    if (kept && kept.v === VERSION && kept.lang === lang && now() - kept.at < MAX_AGE) return kept.data;
    const ask = async () => {
      const pause = last + 1100 - now();
      if (pause > 0) await wait(pause);
      if (!current()) return null;
      last = now();
      const url = new URL(name ? 'search' : 'reverse', NOMINATIM_URL), set = (k, v) => url.searchParams.set(k, v), { box, wide } = GROUPS[group];
      if (name) {
        set('q', group === 'river' ? riverName(name) : name); set('viewbox', [lon - box, lat + box * .8, lon + box, lat - box * .8].map(v => v.toFixed(5)).join(','));
        if (!wide) set('bounded', 1);
        set('limit', group === 'lodging' ? 5 : 10);
      } else { set('lat', lat.toFixed(6)); set('lon', lon.toFixed(6)); set('zoom', 18); set('layer', 'poi'); }
      set('format', 'jsonv2'); set('extratags', 1); set('addressdetails', 1); set('accept-language', lang);
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`Nominatim: HTTP ${response.status}`);
      const answer = await response.json(), results = Array.isArray(answer) ? answer : [answer];
      let data = group === 'lodging' ? pickContacts(results, lat, lon) : { article: pickArticle(results, { lat, lon, name, group }) }, complete = true;
      if (data) {
        const { article, ...rest } = data;
        data = { ...rest, wiki: await articleUrl(article, lang, fetchImpl).catch(() => { complete = false; return null; }) };
      }
      // Without Wikidata's answer the rest is shown, but asked again next time.
      if (complete) save(Object.fromEntries(Object.entries({ ...load(), [key]: { at: now(), v: VERSION, lang, data } }).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP)));
      return data;
    };
    const job = queue.then(ask); queue = job.catch(() => {});
    try { return await job; } catch (error) { if (kept) return kept.data; throw error; }
  };
}

// Your own corrections of the map: a website, a hut that closed, a dry
// spring, a landslide on a trail. They stay on this device; Terra never sends
// them. For each, suggestion() gives the page of openstreetmap.org where you
// can pass it on yourself, and the text to paste there. (Phone numbers are
// kept apart, by phoneEdits in contacts.js.) Pure functions apart from the
// storage passed to correctionStore().
import { hasContacts, isHut, sameNumber, websiteOf } from './contacts.js';

// What can be wrong, by subject: [state, label].
export const STATES = {
  place: [['closed', 'Closed for good'], ['gone', 'No longer there']],
  water: [['dry', 'No water'], ['seasonal', 'Only in some seasons'], ['undrinkable', 'Not drinkable'], ['gone', 'No longer there']],
  trail: [['blocked', 'Blocked'], ['landslide', 'Landslide'], ['bridge', 'Bridge missing'], ['overgrown', 'Overgrown or hard to find']],
};
export const stateLabel = ({ subject, state }) => STATES[subject]?.find(([key]) => key === state)?.[1] || '';
const WATER = /^(drinking[_ ]water|water[_ ]point|spring)$/i;
const TRAIL = /^(trail|path|track|footway|footpath|steps|bridleway|cycleway|cycle path|via[_ ]ferrata)\b/i;
// The subject of a mapped type, or of Terra's text for it; null: nothing to correct.
export function subjectOf(...kinds) {
  for (const kind of kinds.filter(Boolean)) {
    if (hasContacts(kind) || isHut(kind)) return 'place';
    if (WATER.test(kind)) return 'water';
    if (TRAIL.test(kind)) return 'trail';
  }
  return null;
}
// An address as typed → complete, or null when it is not one.
export const cleanWebsite = text => /\s/.test(String(text).trim()) ? null : websiteOf({ website: String(text).slice(0, 300) });

const ASK_AGAIN = 90 * 864e5;
// What passes with time (not a website) is asked about again after three months.
export const isStale = (c, now = Date.now()) => !!c.state && now - c.at > ASK_AGAIN;

const line = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const osmRef = ref => /^(node|way|relation)$/.test(ref?.type) && Number.isSafeInteger(+ref.id) && +ref.id > 0 ? { type: ref.type, id: +ref.id } : null;
// A clean record, whatever was stored or imported; null when it says nothing.
// `website`: null when not corrected, '' when the mapped one is wrong.
export function normalizeCorrection(c, now = Date.now()) {
  if (!c || !STATES[c.subject] || !Number.isFinite(c.lat) || !Number.isFinite(c.lon) || Math.abs(c.lat) > 90 || Math.abs(c.lon) > 180) return null;
  const record = {
    id: line(c.id, 40) || `c${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    lat: +c.lat.toFixed(6), lon: +c.lon.toFixed(6), subject: c.subject,
    name: line(c.name, 120) || null, kind: line(c.kind, 60), subclass: line(c.subclass, 40) || null,
    state: STATES[c.subject].some(([key]) => key === c.state) ? c.state : null,
    website: c.subject !== 'place' || typeof c.website !== 'string' ? null : c.website && (cleanWebsite(c.website) || null),
    mappedWebsite: cleanWebsite(c.mappedWebsite || ''),
    comment: line(c.comment, 1000), osm: osmRef(c.osm), at: Number.isFinite(c.at) ? Math.min(c.at, now) : now,
  };
  return record.state || record.website !== null || record.comment ? record : null;
}

const metres = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180)) * 111195;
// load() → stored value, save(list) throws when the browser refuses.
export function correctionStore({ load, save, now = Date.now }) {
  const stored = load();
  let list = (Array.isArray(stored) ? stored : []).map(c => normalizeCorrection(c, now())).filter(Boolean);
  const commit = next => { save(next); list = next; };
  // A place is known by its name and position, a trail's problem by where it is.
  const near = ({ lat, lon, subject, name }) => {
    let best = null, bestD = Infinity;
    for (const c of list) {
      if (c.subject !== subject) continue;
      const d = metres({ lat, lon }, c), named = subject !== 'trail' && name && c.name;
      if (d < bestD && (named ? c.name === name && d < 100 : d < 30)) { best = c; bestD = d; }
    }
    return best;
  };
  return {
    all: () => list, near,
    // Saves a record in place of the one with its id; one that says nothing any more goes. Returns it, or null.
    put(record) {
      const next = normalizeCorrection({ ...record, at: record.at ?? now() }, now());
      commit([...list.filter(c => c.id !== record.id), ...(next ? [next] : [])]);
      return next;
    },
    confirm(id) { commit(list.map(c => c.id === id ? { ...c, at: now() } : c)); },
    remove(id) { commit(list.filter(c => c.id !== id)); },
    // Adds imported records; of the same one twice, the newer stays.
    merge(records) {
      let next = list, added = 0;
      for (const record of records) {
        const c = normalizeCorrection(record, now()), old = c && next.find(o => o.id === c.id);
        if (!c || old?.at >= c.at) continue;
        next = [...next.filter(o => o !== old), c]; added++;
      }
      if (added) commit(next);
      return added;
    },
  };
}

// The list to show: corrections, each with the phone numbers edited at the
// same place, and places where only a number was; newest first.
export function correctionItems(corrections, phones) {
  const left = [...phones], items = corrections.map(record => {
    const i = record.subject !== 'place' ? -1 : left.findIndex(p => record.name && p.name ? record.name === p.name && metres(record, p) < 100 : metres(record, p) < 30);
    return { record, phones: i < 0 ? null : left.splice(i, 1)[0] };
  });
  return [...items, ...left.map(p => ({ record: null, phones: p }))].map(({ record, phones: p }) => {
    const main = record || p;
    return { record, phones: p, lat: main.lat, lon: main.lon, name: record?.name || p?.name || null, kind: record?.kind || p?.kind || '', subclass: record?.subclass || p?.subclass || null, osm: record?.osm || osmRef(p?.osm), at: Math.max(record?.at || 0, p?.at || 0) };
  }).sort((a, b) => b.at - a.at);
}
// What the numbers edited at a place change in OpenStreetMap, whose own are in
// `mapped` (unknown for those edited before Terra kept them).
export function phoneChanges(p) {
  if (!p) return { add: [], wrong: [] };
  const mapped = Array.isArray(p.mapped) ? p.mapped : null, has = (dials, dial) => dials.some(d => sameNumber(d, dial));
  const mine = [...(p.added || []).map(n => n.dial), ...(p.confirmed || [])].filter((d, i, all) => all.findIndex(o => sameNumber(o, d)) === i);
  return { add: mine.filter(d => !mapped || !has(mapped, d)), wrong: (p.deleted || []).filter(d => !mapped || has(mapped, d)) };
}

// Where to pass an item on: { type: 'note' | 'edit', url, text }, or null when
// it is not for others (a spring dry today) or changes nothing there. A note
// asks the mappers of the area to look; an edit is live at once.
// `t` translates (a note is best in a language its readers know: yours).
export function suggestion(item, { t = text => text, formatPhone = dial => dial } = {}) {
  const { record, lat, lon, osm } = item, state = record?.state, at = `${lat.toFixed(6)}/${lon.toFixed(6)}`;
  if (state === 'dry') return null;
  const { add, wrong } = phoneChanges(item.phones), site = record?.website ?? null, tags = { seasonal: 'seasonal=yes', undrinkable: 'drinking_water=no' };
  const values = [...add.map(formatPhone), ...(site ? [site] : []), ...(tags[state] ? [tags[state]] : [])];
  if (!tags[state] && (state || (record?.comment && !values.length && !wrong.length && site === null))) {
    const text = [item.name, state ? t(stateLabel(record)) : '', record.comment].filter(Boolean).join(': ');
    return { type: 'note', url: `https://www.openstreetmap.org/note/new#map=18/${at}`, text: `${text} (${new Date(record.at).toISOString().slice(0, 10)})` };
  }
  // (The position is given twice: OpenStreetMap's login page drops the part after #.)
  if (!values.length && !wrong.length && site === null) return null;
  return { type: 'edit', url: `https://www.openstreetmap.org/edit?${osm ? `${osm.type}=${osm.id}` : `lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&zoom=19`}#map=19/${at}`, text: values.join('\n') };
}

// Export: GeoJSON, which map editors open too; Terra reads its own part back.
export function correctionsFile(corrections, phones, options) {
  return JSON.stringify({ type: 'FeatureCollection', generator: 'Terra corrections', features: correctionItems(corrections, phones).map(item => {
    const { add, wrong } = phoneChanges(item.phones), link = suggestion(item, options);
    const said = {
      name: item.name, kind: item.kind, problem: item.record ? stateLabel(item.record) : '', website: item.record?.website, website_before: item.record?.website != null ? item.record.mappedWebsite : null,
      phone: add.join('; '), phone_wrong: wrong.join('; '), comment: item.record?.comment, date: item.at ? new Date(item.at).toISOString().slice(0, 10) : null,
      openstreetmap: item.osm ? `https://www.openstreetmap.org/${item.osm.type}/${item.osm.id}` : null, pass_on: link?.url,
    };
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [item.lon, item.lat] }, properties: { ...Object.fromEntries(Object.entries(said).filter(([key, value]) => value || (key === 'website' && value === ''))), terra: { correction: item.record, phones: item.phones } } };
  }) }, null, 1);
}
export function readCorrections(text) {
  let file; try { file = JSON.parse(text); } catch { file = null; }
  const parts = Array.isArray(file?.features) ? file.features.map(f => f?.properties?.terra).filter(Boolean) : [];
  if (!parts.length) throw new Error('not a file of Terra corrections');
  return { corrections: parts.map(p => p.correction).filter(Boolean), phones: parts.map(p => p.phones).filter(Boolean) };
}

const BADGES = { trail: 'trail', dry: 'dry', seasonal: 'dry', undrinkable: 'dry', closed: 'closed', gone: 'closed' };
export const correctionsGeoJSON = list => ({ type: 'FeatureCollection', features: list.filter(c => c.subject === 'trail' || c.state).map(c => ({
  type: 'Feature', properties: { id: c.id, icon: `fix-${BADGES[c.subject === 'trail' ? 'trail' : c.state]}`, trail: c.subject === 'trail' }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
})) });

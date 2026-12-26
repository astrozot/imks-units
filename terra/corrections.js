// Your own corrections of the map: a name, a website, a hut that closed or its
// season, a dry spring, a landslide on a trail, something the map lacks. They stay on this device; Terra never sends
// them. For each, suggestion() gives the page of openstreetmap.org where you
// can pass it on yourself, and the text to paste there. (Phone numbers are
// kept apart, by phoneEdits in contacts.js.) Pure functions apart from the
// storage passed to correctionStore().
import { haversine } from './route-profile.js';
import { hasContacts, isHut, sameNumber, websiteOf } from './contacts.js';

// What can be wrong, by subject: [state, label].
export const STATES = {
  place: [['closed', 'Closed for good'], ['gone', 'No longer there']],
  water: [['dry', 'No water'], ['seasonal', 'Only in some seasons'], ['undrinkable', 'Not drinkable'], ['gone', 'No longer there']],
  trail: [['blocked', 'Blocked'], ['landslide', 'Landslide'], ['bridge', 'Bridge missing'], ['overgrown', 'Overgrown'], ['other', 'Other…']],
  missing: [['spring', 'Spring'], ['water', 'Drinking water'], ['hut', 'Bivouac / unstaffed hut'], ['shelter', 'Shelter'], ['signpost', 'Signpost'], ['trail', 'Trail']],
  name: [], // a peak, a lake, a village…: only its name
};
export const MISSING = 'Missing from the map';
export const GRADES = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'Via ferrata'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = m => Number.isInteger(m) && m >= 1 && m <= 12 ? m : null;
// ('other' is a problem in your own words, `problem`: never translated.)
export const stateLabel = ({ subject, state, problem }) => state === 'other' ? problem : STATES[subject]?.find(([key]) => key === state)?.[1] || '';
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
    // Your name for it on the map; a hut's season (months), staff and winter room; a trail's number and difficulty, and whether routes keep off it here.
    newName: c.subject !== 'trail' && line(c.newName, 120) !== line(c.name, 120) && line(c.newName, 120) || null,
    season: c.subject === 'place' && month(c.season?.[0]) && month(c.season?.[1]) ? [c.season[0], c.season[1]] : null,
    staff: c.subject === 'place' && ['staffed', 'unstaffed'].includes(c.staff) ? c.staff : null,
    winter: c.subject === 'place' && ['yes', 'no'].includes(c.winter) ? c.winter : null,
    number: c.subject === 'trail' && line(c.number, 20) || null,
    avoid: c.subject === 'trail' && c.avoid === true,
    grade: c.subject === 'trail' && GRADES.includes(c.grade) ? c.grade : null,
    comment: line(c.comment, 1000), osm: osmRef(c.osm), at: Number.isFinite(c.at) ? Math.min(c.at, now) : now,
  };
  record.problem = record.state === 'other' ? line(c.problem, 80) : '';
  if (!record.problem && record.state === 'other') record.state = null;
  return record.website !== null || ['state', 'newName', 'season', 'staff', 'winter', 'number', 'grade', 'avoid', 'comment'].some(key => record[key]) ? record : null;
}

const metres = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180)) * 111195;
// load() → stored value, save(list) throws when the browser refuses.
export function correctionStore({ load, save, now = Date.now }) {
  const stored = load();
  let list = (Array.isArray(stored) ? stored : []).map(c => normalizeCorrection(c, now())).filter(Boolean);
  const commit = next => { save(next); list = next; };
  // A place is known by its name and position (a river's or lake's name can be
  // tapped far apart), a trail's problem and what is missing by where it is.
  const near = ({ lat, lon, subject, name }) => {
    let best = null, bestD = Infinity;
    for (const c of list) {
      if (c.subject !== subject) continue;
      const d = metres({ lat, lon }, c), named = !['trail', 'missing'].includes(subject) && name && c.name;
      if (d < bestD && (named ? c.name === name && d < (subject === 'name' ? 5000 : 100) : d < 30)) { best = c; bestD = d; }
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

// Whether two records (or null) say the same, whenever and wherever noted.
const SAID = ['state', 'problem', 'website', 'newName', 'season', 'staff', 'winter', 'number', 'grade', 'avoid', 'comment'];
export const sameCorrection = (a, b) => SAID.every(key => JSON.stringify(a?.[key] || (key === 'website' ? a?.[key] ?? null : null)) === JSON.stringify(b?.[key] || (key === 'website' ? b?.[key] ?? null : null)));

// The problems a route passes, trails' and also closed places and water
// (these a little off it, where one would have stopped), in its order: [{ record, at: [metres from
// the start, …] }], one figure for each time it passes. `lines`: the route's
// parts, [[lon, lat], …] each. A trail's number or grade alone is no problem.
const PASSES = { trail: 30, place: 100, water: 100 };
export function problemsAlong(lines, corrections) {
  const found = [];
  for (const record of corrections) {
    const reach = PASSES[record.subject];
    if (!reach || !(record.state || (record.subject === 'trail' && (record.comment || record.avoid)))) continue;
    const kx = 111195 * Math.cos(record.lat * Math.PI / 180), ky = 111195, at = [];
    let travelled = 0, pass = null;
    const end = () => { if (pass) at.push(pass.at); pass = null; };
    for (const coords of lines) {
      for (let i = 1; i < coords.length; i++) {
        const ax = (coords[i - 1][0] - record.lon) * kx, ay = (coords[i - 1][1] - record.lat) * ky;
        const dx = (coords[i][0] - coords[i - 1][0]) * kx, dy = (coords[i][1] - coords[i - 1][1]) * ky, l2 = dx * dx + dy * dy;
        const s = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, d = Math.hypot(ax + dx * s, ay + dy * s), length = haversine(coords[i - 1], coords[i]);
        if (d > reach) end();
        else if (!pass || d < pass.d) pass = { d, at: travelled + length * s };
        // (Leaving within a long segment ends the pass too.)
        if (Math.hypot(ax + dx, ay + dy) > reach) end();
        travelled += length;
      }
    }
    end();
    if (at.length) found.push({ record, at });
  }
  return found.sort((a, b) => a.at[0] - b.at[0]);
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
  if (record?.subject === 'trail' && !state && !record.number && !record.grade && !record.comment) return null; // only avoided
  const { add, wrong } = phoneChanges(item.phones), site = record?.website ?? null, tags = { seasonal: 'seasonal=yes', undrinkable: 'drinking_water=no' };
  const hut = [record?.season && `opening_hours=${[...new Set(record.season.map(m => MONTHS[m - 1]))].join('-')}`, record?.staff && `tourism=${record.staff === 'staffed' ? 'alpine_hut' : 'wilderness_hut'}`, record?.winter && `winter_room=${record.winter}`].filter(Boolean);
  const asNote = record?.subject === 'trail' || record?.subject === 'missing';
  const values = asNote ? [] : [...(record?.newName ? [record.newName] : []), ...add.map(formatPhone), ...(site ? [site] : []), ...hut, ...(tags[state] ? [tags[state]] : [])];
  if (!tags[state] && (state || asNote || (record?.comment && !values.length && !wrong.length && site === null))) {
    const said = [state && (state === 'other' ? record.problem : t(stateLabel(record))), record.number && `${t('Trail number')} ${record.number}`, record.grade && `${t('Difficulty')} ${record.grade}`].filter(Boolean).join(', ');
    const text = [record.subject === 'missing' ? t(MISSING) : '', said, record.newName || item.name, record.comment].filter(Boolean).join(': ');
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
      new_name: item.record?.newName, season: item.record?.season?.map(m => MONTHS[m - 1]).join('-'), staff: item.record?.staff, winter_room: item.record?.winter, trail_number: item.record?.number, difficulty: item.record?.grade, avoid: item.record?.avoid || null,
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

// Trails and missing things have a sign of their own, to tap (`own`); a place
// with a problem has a badge beside its icon; a changed name or website none.
const BADGES = { dry: 'dry', seasonal: 'dry', undrinkable: 'dry', closed: 'closed', gone: 'closed' };
const badge = c => c.subject === 'missing' ? 'missing' : c.avoid ? 'avoid' : c.subject === 'trail' ? (c.state || c.comment ? 'trail' : 'note') : BADGES[c.state];
export const correctionsGeoJSON = list => ({ type: 'FeatureCollection', features: list.filter(badge).map(c => ({
  type: 'Feature', properties: { id: c.id, icon: `fix-${badge(c)}`, own: ['trail', 'missing'].includes(c.subject) }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
})) });

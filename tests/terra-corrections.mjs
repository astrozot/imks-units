// Your corrections (terra/corrections.js): what can be corrected, storing,
// merging with phone edits, what is passed on to OpenStreetMap, export and import.
import assert from 'node:assert/strict';
import { subjectOf, cleanWebsite, isStale, normalizeCorrection, correctionStore, correctionItems, phoneChanges, suggestion, correctionsFile, readCorrections, correctionsGeoJSON } from '../terra/corrections.js';
import { phoneEdits } from '../terra/contacts.js';
for (const [kinds, subject] of [[['alpine_hut', 'Alpine hut'], 'place'], [[null, 'Bivouac / unstaffed hut'], 'place'], [['restaurant'], 'place'], [['spring', 'Spring'], 'water'], [['drinking_water'], 'water'], [['path', 'Trail'], 'trail'], [[undefined, 'Trail'], 'trail'], [[undefined, 'Via ferrata'], 'trail'], [['peak', 'Peak'], null], [[undefined, 'Point on the map'], null], [['primary', 'Main road'], null]]) assert.equal(subjectOf(...kinds), subject, String(kinds));
assert.equal(cleanWebsite('www.rifugio.it'), 'https://www.rifugio.it/');
for (const bad of ['', 'abc', 'a b.it', 'javascript:alert(1)']) assert.equal(cleanWebsite(bad), null, bad);
let clock = Date.UTC(2026, 11, 26), saved = [], numbers = [];
const copy = v => JSON.parse(JSON.stringify(v)), store = correctionStore({ load: () => [], save: v => { saved = copy(v); }, now: () => clock });
const HUT = { lat: 45.786, lon: 10.8864, name: 'Rifugio Prova', subject: 'place', kind: 'Alpine hut', subclass: 'alpine_hut' }, SPOT = { lat: 45.8, lon: 10.9, subject: 'trail', kind: 'Trail' };
assert.equal(normalizeCorrection(HUT), null, 'nothing said');
assert.equal(normalizeCorrection({ ...HUT, state: 'landslide' }), null, 'not a state of a place');
const hut = store.put({ ...HUT, website: 'new.it', mappedWebsite: 'old.it', osm: { type: 'way', id: 7 } }), slide = store.put({ ...SPOT, state: 'landslide', comment: 'After the bridge' });
assert.equal(saved.length, 2);
assert.equal(store.near({ ...HUT, lat: 45.7865 })?.id, hut.id); assert.equal(store.near({ ...HUT, name: 'Another' }), null);
assert.equal(store.near({ ...SPOT, lat: 45.80009 })?.id, slide.id); assert.equal(store.near({ ...SPOT, lat: 45.801 }), null);
assert.equal(store.put({ ...hut, website: null }), null, 'nothing left: gone'); assert.equal(store.all().length, 1); store.put(hut);
// Only what passes with time is asked about again.
clock += 100 * 864e5;
assert.ok(isStale(slide, clock) && !isStale(hut, clock)); store.confirm(slide.id); assert.ok(!isStale(store.all().find(c => c.id === slide.id), clock));
// Phone edits at the same place join its entry; only what OpenStreetMap lacks is passed on.
const phones = phoneEdits({ load: () => numbers, save: v => { numbers = copy(v); }, now: () => clock }), place = { ...HUT, mapped: ['+390464391450'], osm: { type: 'way', id: 7 } };
phones.confirm(place, '+390464391450'); assert.equal(suggestion(correctionItems([], phones.entries())[0]), null, 'mapped already');
phones.remove(place, '+390464391450'); phones.add(place, '+39 06 7654321');
const items = correctionItems(store.all(), phones.entries());
assert.equal(items.length, 2); assert.deepEqual(phoneChanges(phones.entries()[0]), { add: ['+39067654321'], wrong: ['+390464391450'] });
const edit = suggestion(items.find(i => i.name)), note = suggestion(items.find(i => !i.name));
assert.deepEqual([edit.type, edit.url, edit.text], ['edit', 'https://www.openstreetmap.org/edit?way=7#map=19/45.786000/10.886400', '+39067654321\nhttps://new.it/']);
assert.equal(note.type, 'note'); assert.match(note.url, /note\/new#map=18\/45\.800000\/10\.900000$/); assert.match(note.text, /^Landslide: After the bridge \(\d{4}-\d\d-\d\d\)$/);
const water = state => suggestion({ record: normalizeCorrection({ lat: 45, lon: 10, subject: 'water', state }), phones: null, lat: 45, lon: 10 });
assert.equal(water('dry'), null); assert.equal(water('seasonal').text, 'seasonal=yes'); assert.match(water('undrinkable').url, /edit\?lat=45\.000000&lon=10\.000000&zoom=19#/); assert.equal(water('gone').type, 'note');
// Export, and import on another device; twice changes nothing.
const text = correctionsFile(store.all(), phones.entries()), read = readCorrections(text);
assert.deepEqual(JSON.parse(text).features.find(f => f.properties.name).properties.phone_wrong, '+390464391450');
let other = [], otherNumbers = [];
const store2 = correctionStore({ load: () => [], save: v => { other = v; }, now: () => clock }), phones2 = phoneEdits({ load: () => otherNumbers, save: v => { otherNumbers = v; }, now: () => clock });
assert.equal(store2.merge(read.corrections), 2); assert.equal(phones2.merge(read.phones), 1);
assert.deepEqual(phones2.get(place), phones.get(place)); assert.deepEqual([...other].sort((a, b) => a.id < b.id ? -1 : 1), [...store.all()].sort((a, b) => a.id < b.id ? -1 : 1));
assert.equal(store2.merge(read.corrections) + phones2.merge(read.phones), 0);
assert.throws(() => readCorrections('{}'), /not a file/); assert.throws(() => readCorrections('x'), /not a file/);
assert.equal(phones2.merge([{ lat: 'x' }, null, { lat: 1, lon: 1, added: [{ text: '<b>' }], confirmed: [{}] }]), 0);
const [entry] = phones.entries(); phones.drop(entry); assert.equal(phones.entries().length, 0); phones.merge([entry]); assert.deepEqual(phones.get(place), { confirmed: [], deleted: entry.deleted, added: entry.added });
assert.deepEqual(correctionsGeoJSON(store.all()).features.map(f => f.properties.icon), ['fix-trail'], 'a website has no badge');
console.log('Terra corrections: subjects, storing, stale problems, phone edits, notes and edits for OpenStreetMap, export and import passed.');

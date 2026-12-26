import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasContacts, phoneNumbers, formatAddress, pickContacts, createContacts, hutPhones, isHut, sameNumber, websiteOf, featureGroup, pickArticle, articleUrl, mapLinks, overturePhones, phoneEdits, listNumbers } from '../terra/contacts.js';
for (const kind of ['alpine_hut', 'Alpine hut', 'Mountain hut', 'hotel', 'Guest house', 'restaurant']) assert.ok(hasContacts(kind), kind);
for (const kind of ['wilderness_hut', 'Bivouac / unstaffed hut', 'Basic hut / shelter', 'shelter', 'Peak', '', undefined]) assert.ok(!hasContacts(kind), String(kind));
assert.deepEqual(phoneNumbers({ phone: '+39 0464 867130; +39 0464 867130', 'contact:mobile': '+43 (0)664 123456', mobile: 'n/a' }), [{ text: '+39 0464 867130', dial: '+390464867130' }, { text: '+43 (0)664 123456', dial: '+43664123456' }]);
assert.equal(formatAddress({ road: 'Via Roma', house_number: '12', postcode: '38066', town: 'Riva del Garda', country_code: 'it' }), 'Via Roma 12, 38066 Riva del Garda');
assert.equal(formatAddress({ road: 'Rue Haute', house_number: '3', village: 'Vars', country_code: 'fr' }), '3 Rue Haute, Vars');
assert.equal(formatAddress({ road: 'Alta Via', postcode: '38060', city: 'Brentonico' }, { hut: true }), '38060 Brentonico');
const hut = { lat: '45.7860', lon: '10.8864', type: 'restaurant', extratags: { tourism: 'alpine_hut', phone: '+39 0464 391450' }, address: { road: 'SP3', postcode: '38060', city: 'Brentonico' } };
assert.deepEqual(pickContacts([{ ...hut, type: 'information', extratags: { phone: '1234567' } }, hut], 45.786, 10.8864), { phones: [{ text: '+39 0464 391450', dial: '+390464391450' }], address: '38060 Brentonico', website: null, article: null });
assert.equal(pickContacts([hut], 45.79, 10.8864), null, 'too far');
assert.equal(pickContacts([{ error: 'Unable to geocode' }], 45, 10), null);
// Phones from Terra's hut files: the nearest hut, within about 100 m.
const n = 2 ** 26, merc = (lat, lon) => ({ x: Math.round((lon + 180) / 360 * n), y: Math.round((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n) });
const read = async (x, y) => { assert.deepEqual([x, y], [135, 91]); return [{ ...merc(45.7865, 10.8864), phone: '+39 111111' }, { ...merc(45.78601, 10.8864), phone: '+39 0464 391450;+39 333 123456' }]; };
assert.deepEqual((await hutPhones(45.786, 10.8864, read)).map(p => p.dial), ['+390464391450', '+39333123456']);
assert.deepEqual(await hutPhones(45.79, 10.8864, read), []);
assert.ok(isHut('Bivouac / unstaffed hut') && isHut('wilderness_hut') && isHut('Mountain hut') && !isHut('hotel') && !isHut('Peak'));
// One request per place, spaced; answers kept, also past their age when offline; a saved place's name is never sent.
let store = {}, clock = 1e12, online = true; const urls = [], waits = [];
const contacts = createContacts({ load: () => store, save: v => { store = v; }, now: () => clock, wait: async ms => { waits.push(ms); clock += ms; }, language: () => 'it', fetchImpl: async url => { if (!online) throw new Error('offline'); urls.push(url); return { ok: true, json: async () => url.pathname === '/reverse' ? hut : [hut] }; } });
const at = { lat: 45.786, lon: 10.8864 };
assert.equal((await contacts({ ...at, name: 'Rifugio Fos-Ce' })).phones.length, 1);
await contacts({ ...at, name: 'Rifugio Fos-Ce' });
assert.equal(urls.length, 1); assert.equal(urls[0].searchParams.get('q'), 'Rifugio Fos-Ce');
await contacts({ lat: 45.7861, lon: 10.8864 });
assert.equal(urls.length, 2); assert.ok(waits[0] > 1000 && !urls[1].searchParams.has('q') && urls[1].pathname === '/reverse');
assert.equal(await contacts({ lat: 46, lon: 10, name: 'x', current: () => false }), null); assert.equal(urls.length, 2, 'a closed panel asks nothing');
clock += 40 * 864e5; online = false;
assert.equal((await contacts(at)).phones.length, 1);
await assert.rejects(contacts({ lat: 46, lon: 10, name: 'x' }));
// Websites: http(s) only, a missing scheme added.
assert.equal(websiteOf({ website: 'www.rifugio.it' }), 'https://www.rifugio.it/'); assert.equal(websiteOf({ 'contact:website': 'http://a.it/x; http://b.it' }), 'http://a.it/x');
for (const website of ['javascript:alert(1)', 'n/a', '', undefined]) assert.equal(websiteOf({ website }), null, String(website));
// The same number written differently; Overture's shown only where it differs; edits apply to both.
assert.ok(sameNumber('0464391450', '+390464391450') && !sameNumber('+390464391450', '+390464391451'));
const osm = phoneNumbers({ phone: '+39 0464 391450' }), hutList = [[...Object.values(merc(45.786, 10.8864)), '+390464391450;+39333123456']];
const overture = overturePhones(45.786, 10.8864, hutList);
assert.deepEqual(overture.map(p => p.text), ['+39 0464391450', '+39 333123456']); assert.deepEqual(overturePhones(45.79, 10.8864, hutList), []);
let edits = []; const mine = phoneEdits({ load: () => edits, save: v => { edits = JSON.parse(JSON.stringify(v)); } }), fos = { lat: 45.786, lon: 10.8864, name: 'Rifugio Fos-Ce' };
const shown = (place = fos) => { const { numbers, hidden } = listNumbers({ osm, overture, edits: mine.get(place) }); return [...numbers.map(n => `${n.source}:${n.dial}${n.confirmed ? '!' : ''}`), hidden]; };
assert.deepEqual(shown(), ['osm:+390464391450', 'overture:+39333123456', 0]);
mine.confirm(fos, '+39333123456'); assert.deepEqual(shown(), ['overture:+39333123456!', 'osm:+390464391450', 0]);
const before = mine.get(fos); mine.remove(fos, '+390464391450'); assert.deepEqual(shown(), ['overture:+39333123456!', 1]);
mine.put(fos, before); assert.deepEqual(shown(), ['overture:+39333123456!', 'osm:+390464391450', 0]);
assert.equal(mine.add(fos, 'ciao'), false); assert.equal(mine.add(fos, '0461 555 777'), true);
assert.deepEqual(shown({ lat: 45.7861, lon: 10.8864, name: null }), ['overture:+39333123456!', 'user:0461555777', 'osm:+390464391450', 0], 'the same place without its name');
assert.equal(shown({ ...fos, name: 'Ristorante' }).length, 3, 'another business there is not edited');
mine.remove(fos, '0461555777'); mine.confirm(fos, '+39333123456', false); assert.deepEqual(edits, [], 'nothing left, nothing kept');
mine.remove(fos, '+390464391450'); mine.add(fos, '0464 391450'); assert.deepEqual(shown(), ['user:0464391450', 'overture:+39333123456', 0], 'adding a deleted number brings it back');
// The hut file made from Overture.
const file = JSON.parse(readFileSync(new URL('../terra/hut-phones.json', import.meta.url)));
assert.ok(file.huts.length > 1500 && file.release && file.huts.every(([x, y, p]) => x >= 0 && x < n && y >= 0 && y < n && phoneNumbers({ phone: p }).length));
// Which features may have an article, and which of Nominatim's answers is the one tapped.
for (const [kinds, group] of [[['peak', 'Peak'], 'peak'], [['saddle', 'Mountain pass'], 'pass'], [[undefined, 'Pass'], 'pass'], [['lake', 'Lake'], 'lake'], [['river', 'River'], 'river'], [['stream', 'Stream'], 'river'], [['town', 'Town'], 'settlement'], [[undefined, 'Town or village'], 'settlement'], [['alpine_hut', 'Alpine hut'], 'lodging'], [[undefined, 'Mountain hut'], 'lodging'], [['waterfall', 'Waterfall'], 'other'], [['path', 'Trail'], null], [['secondary', 'Secondary road'], null], [['drinking_water', 'Drinking water'], null], [[], null]]) assert.equal(featureGroup(...kinds), group, String(kinds));
const river = { category: 'waterway', type: 'river', lat: '45.94', lon: '11.10', name: 'Adige', boundingbox: ['45.10', '46.84', '10.51', '12.33'], extratags: { wikidata: 'Q13696', wikipedia: 'de:Etsch' } };
const cycleway = { category: 'highway', type: 'cycleway', lat: '46.07', lon: '11.11', name: 'Adige', boundingbox: ['46', '46.1', '11.1', '11.2'], extratags: { wikidata: 'Q1' } };
assert.deepEqual(pickArticle([cycleway, river], { lat: 46.07, lon: 11.11, name: 'Adige', group: 'river' }), { wikidata: 'Q13696', wikipedia: 'de:Etsch' });
assert.equal(pickArticle([river], { lat: 44, lon: 11.11, name: 'Adige', group: 'river' }), null, 'a river elsewhere');
const province = { category: 'boundary', type: 'administrative', lat: '46.10', lon: '11.13', name: 'Provincia di Trento', boundingbox: ['45.67', '46.53', '10.45', '11.96'], extratags: { wikidata: 'Q16289' } };
assert.equal(pickArticle([province, { ...province, name: 'Trento', boundingbox: ['45.97', '46.15', '11.02', '11.19'], extratags: { wikidata: 'Q3376' } }], { lat: 46.07, lon: 11.12, name: 'Trento', group: 'settlement' }).wikidata, 'Q3376');
assert.equal(pickArticle([{ ...province, category: 'place', name: 'Riva', boundingbox: ['46.05', '46.09', '11.1', '11.14'], extratags: { wikidata: 'Q2' } }, { ...province, name: 'Riva', extratags: { wikidata: 'Q3', wikipedia: 'it:Riva' } }], { lat: 46.07, lon: 11.12, name: 'Riva', group: 'settlement' }).wikidata, 'Q3', 'the record with an article');
const wikidata = async () => ({ ok: true, json: async () => ({ entities: { Q13696: { sitelinks: { enwiki: { url: 'https://en.wikipedia.org/wiki/Adige' } } } } }) });
assert.equal(await articleUrl({ wikidata: 'Q13696', wikipedia: 'de:Etsch' }, 'en', wikidata), 'https://en.wikipedia.org/wiki/Adige');
assert.equal(await articleUrl({ wikidata: 'Q13696', wikipedia: 'de:Etsch' }, 'de', () => assert.fail('not needed')), 'https://de.wikipedia.org/wiki/Etsch');
assert.equal(await articleUrl({ wikidata: null, wikipedia: 'it:Punta Penia' }, 'en'), 'https://it.wikipedia.org/wiki/Punta_Penia');
assert.equal(await articleUrl({ wikidata: 'Q13696', wikipedia: 'de:Etsch' }, 'en', async () => { throw new Error('offline'); }), 'https://de.wikipedia.org/wiki/Etsch');
// A peak: found by name, its article kept with it.
store = {}; online = true;
const peaks = createContacts({ load: () => store, save: v => { store = v; }, now: () => clock, wait: async ms => { clock += ms; }, language: () => 'en', fetchImpl: async url => ({ ok: true, json: async () => url.hostname.includes('wikidata') ? { entities: { Q3925700: { sitelinks: { enwiki: { url: 'https://en.wikipedia.org/wiki/Punta_Penia' } } } } } : [{ category: 'natural', type: 'peak', lat: '46.4345', lon: '11.8513', name: 'Punta Penia', extratags: { wikidata: 'Q3925700' } }] }) });
assert.deepEqual(await peaks({ lat: 46.4345, lon: 11.8513, name: 'Punta Penia', group: 'peak' }), { wiki: 'https://en.wikipedia.org/wiki/Punta_Penia' });
assert.equal(await peaks({ lat: 46.4345, lon: 11.8513, group: 'peak' }), null, 'nothing asked without a name');
// Links: a hut searched by name, a peak pinned at its coordinates.
assert.match(mapLinks({ ...fos, group: 'lodging' }).google, /search\/Rifugio%20Fos-Ce\/@45\.786000,10\.886400/);
assert.match(mapLinks({ ...fos, group: 'peak' }).google, /api=1&query=45\.786000%2C10\.886400$/);
console.log('Terra contacts: phone numbers, addresses, matching, request spacing, offline answers, Overture numbers, own edits, Wikipedia articles and map links passed.');

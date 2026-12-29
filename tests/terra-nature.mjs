// Plants and animals around a point (terra/nature.js). No network.
// Run with: node tests/terra-nature.mjs
import assert from 'node:assert/strict';
import { createNature, parseSpecies, parseAreas, seasonMonths, varied, allSpeciesLink } from '../terra/nature.js';

assert.deepEqual(seasonMonths(0), [12, 1, 2]); assert.deepEqual(seasonMonths(6), [6, 7, 8]); assert.deepEqual(seasonMonths(11), [11, 12, 1]);

const photo = (id, license_code = 'cc-by-nc', host = 'https://inaturalist-open-data.s3.amazonaws.com') => ({ license_code, attribution_name: 'A. Person', url: `${host}/photos/${id}/square.jpeg` });
const row = (id, count, kind = 'Plantae', extra = {}) => ({ count, taxon: { id, name: `Genus species${id}`, preferred_common_name: `Name ${id}`, iconic_taxon_name: kind, default_photo: photo(id), ...extra } });
const [one, unfree, elsewhere, nameless] = parseSpecies({ results: [row(1, 9), row(2, 8, 'Plantae', { default_photo: photo(2, null) }), row(3, 7, 'Plantae', { default_photo: photo(3, 'cc-by', 'https://evil.example') }), row(4, 6, 'Plantae', { preferred_common_name: undefined }), { count: 1 }] });
assert.deepEqual(one.photo, { small: 'https://inaturalist-open-data.s3.amazonaws.com/photos/1/small.jpeg', medium: 'https://inaturalist-open-data.s3.amazonaws.com/photos/1/medium.jpeg', author: 'A. Person', licence: 'CC BY-NC' });
assert.equal(unfree.photo, null, 'all rights reserved: no photo'); assert.equal(elsewhere.photo, null); assert.equal(nameless.name, 'Genus species4');
assert.equal(parseSpecies({ results: [row(5, 1, 'Plantae', { preferred_common_name: 'vulneraria comune' })] })[0].name, 'Vulneraria comune');
assert.deepEqual(parseSpecies({}), []);

const mixed = parseSpecies({ results: [row(1, 90, 'Aves'), row(2, 80, 'Aves'), row(3, 70, 'Aves'), row(4, 9, 'Mammalia'), row(5, 8, 'Insecta'), row(6, 7, 'Insecta'), row(7, 6, 'Insecta'), row(8, 5, 'Amphibia')] });
assert.deepEqual(varied(mixed).map(s => s.id), [1, 2, 4, 5, 6, 8], 'not only birds');
assert.deepEqual(varied(mixed.slice(0, 4)).map(s => s.id), [1, 2, 3, 4], 'the others when there is room');

const areas = parseAreas({ elements: [{ tags: { name: 'Riserva', protect_class: '4', website: 'javascript:alert(1)' } }, { tags: { name: 'Parco Nazionale dello Stelvio - Nationalpark', 'name:it': 'Parco Nazionale dello Stelvio', boundary: 'national_park', wikipedia: 'it:Parco nazionale dello Stelvio' } }, { tags: { protect_class: '1' } }] }, 'it');
assert.deepEqual(areas, [{ name: 'Parco Nazionale dello Stelvio', link: 'https://it.wikipedia.org/wiki/Parco_nazionale_dello_Stelvio' }, { name: 'Riserva', link: null }]);

// --- Asking: rounded position, the whole year when a season gives little, a free photo when the usual is not, kept answers.
let store = {}, clock = 1e12, down = false; const asked = [];
const reply = body => ({ ok: true, json: async () => body });
const nature = createNature({ load: () => store, save: value => { store = value; }, now: () => clock, fetchImpl: async (url, options) => {
  if (down) throw new Error('offline');
  url = new URL(url); asked.push(url);
  if (url.host === 'overpass-api.de') { assert.equal(options.method, 'POST'); assert.match(options.body.get('data'), /is_in\(46\.619,12\.303\)/); return reply({ elements: [] }); }
  if (url.pathname.includes('/taxa/')) { assert.match(url.pathname, /\/taxa\/5$/); return reply({ results: [{ id: 5, taxon_photos: [{ photo: photo(50, null) }, { photo: photo(51, 'cc-by') }] }] }); }
  const plants = url.searchParams.get('iconic_taxa') === 'Plantae', season = url.searchParams.has('month');
  return reply({ results: plants ? season ? [row(1, 2)] : [1, 2, 3, 4, 5, 6, 7].map(id => row(id, 20 - id, 'Plantae', id === 5 ? { default_photo: photo(5, null) } : {})) : [11, 12, 13, 14].map(id => row(id, 5, 'Aves')) });
} });
const place = { lat: 46.61871, lon: 12.30274, language: 'it', month: 0 }, found = await nature.species(place);
assert.equal(found.plants.year, true); assert.equal(found.plants.species.length, 6); assert.equal(found.animals.year, false);
assert.match(found.plants.species[4].photo.small, /\/51\/small/);
for (const url of asked.filter(u => u.searchParams.has('lat'))) { assert.equal(url.searchParams.get('lat'), '46.62'); assert.equal(url.searchParams.get('lng'), '12.30'); assert.equal(url.searchParams.get('locale'), 'it'); }
assert.equal(asked.length, 4); assert.equal(asked.find(u => u.searchParams.has('month')).searchParams.get('month'), '12,1,2');
await nature.species({ ...place, lat: 46.6192 }); assert.equal(asked.length, 4, 'kept, also for a point close by');
assert.deepEqual(await nature.areas(place), []); assert.equal(asked.length, 5);
clock += 15 * 864e5; down = true;
assert.equal((await nature.species(place)).plants.species.length, 6, 'an old answer when offline');
await assert.rejects(nature.species({ ...place, lat: 45 }));
assert.match(allSpeciesLink(place), /lat=46\.62&lng=12\.30&radius=5/);
console.log('terra-nature: ok');

// Plants and animals around a point (terra/nature.js). No network.
// Run with: node tests/terra-nature.mjs
import assert from 'node:assert/strict';
import { createNature, parseSpecies, parseObservations, parseDetails, rankSpecies, monthsOf, parseAreas, seasonMonths, varied, allSpeciesLink } from '../terra/nature.js';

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

// --- Observations: a subspecies counts as its species; ranked by people, within the band of heights.
const seen = (id, lat, who, kind = 'Plantae') => ({ location: `${lat},12.3`, user: { id: who }, taxon: { id, rank: 'species', ancestor_ids: [1, id], iconic_taxon_name: kind } });
assert.deepEqual(parseObservations({ results: [seen(7, 46.6, 1), { ...seen(9, 46.6, 1), taxon: { id: 9, rank: 'subspecies', ancestor_ids: [1, 7, 9] } }, { ...seen(8, 46.6, 1), taxon: { id: 8, rank: 'genus' } }, { ...seen(8, 46.6, 1), location: null }] }).map(o => o.id), [7, 7]);
const at = (id, height, who) => ({ id, kind: 'Plantae', height, who });
const ranked = rankSpecies([...Array(30).fill(at(1, 2300, 1)), at(2, 2250, 1), at(2, 2350, 2), at(3, 900, 1), at(3, 950, 2), at(3, 1000, 3), at(4, null, 5)], [2100, 2500]);
assert.deepEqual(ranked.map(s => [s.id, s.people, s.count]), [[2, 2, 2], [1, 1, 30]], 'by people; the valley’s and the unknown left out');
assert.deepEqual([ranked[1].low, ranked[0].low], [2300, null], 'a usual height only from several sightings');
assert.deepEqual(monthsOf({ 6: 20, 7: 40, 8: 10, 9: 2 }), [6, 7, 8]); assert.deepEqual(monthsOf({ 6: 3 }), []);
const details = parseDetails({ results: [{ ancestors: [{ rank: 'family', name: 'Rosaceae', preferred_common_name: 'rosacee' }], conservation_statuses: [{ iucn: 50, authority: 'IUCN', place: { id: 1 } }, { iucn: 20, authority: 'IUCN Red List' }], wikipedia_summary: '<b>Dryas</b> &amp; co.' }] }, null, null);
assert.deepEqual([details.family, details.status, details.summary, details.months], [{ name: 'Rosacee', latin: 'Rosaceae' }, 'Near threatened', 'Dryas & co.', null]);

// --- Asking: only the place's altitude, farther and then the whole year when few, a rounded position, no height sent, kept answers.
let store = {}, clock = 1e12, down = false, terrain = lat => (lat - 46) * 1e4; const asked = [];
const reply = body => ({ ok: true, json: async () => body });
const nature = createNature({ load: () => store, save: value => { store = value; }, now: () => clock, heightAt: async lat => terrain(lat), fetchImpl: async (url, options) => {
  if (down) throw new Error('offline');
  url = new URL(url); asked.push(url);
  if (url.host === 'overpass-api.de') { assert.equal(options.method, 'POST'); assert.match(options.body.get('data'), /is_in\(46\.619,12\.303\)/); return reply({ elements: [] }); }
  if (url.pathname.includes('/taxa/')) {
    const ids = url.pathname.split('/').pop().split(',').map(Number);
    if (url.searchParams.get('fields').includes('taxon_photos')) { assert.deepEqual(ids, [5]); return reply({ results: [{ id: 5, taxon_photos: [{ photo: photo(50, null) }, { photo: photo(51, 'cc-by') }] }] }); }
    assert.equal(url.searchParams.get('locale'), 'it'); return reply({ results: ids.map(id => row(id, 0, id > 10 ? 'Aves' : 'Plantae', id === 5 ? { default_photo: photo(5, null) } : {}).taxon) });
  }
  const plants = url.searchParams.get('iconic_taxa') === 'Plantae', season = url.searchParams.has('month');
  // Plants: many in the valley (1000 m), few up here (2300 m) but in the whole year.
  const list = plants ? [...[21, 22, 23, 24, 25].map(id => seen(id, 46.1, 1)), ...(season ? [seen(1, 46.23, 1)] : [1, 2, 3, 4, 5, 6, 7].map(id => seen(id, 46.23, id)))] : [11, 12, 13, 14].map(id => seen(id, 46.23, 1, 'Aves'));
  return reply({ total_results: list.length, results: list });
} });
const place = { lat: 46.61871, lon: 12.30274, elevation: 2312, language: 'it', month: 0 }, found = await nature.species(place);
assert.deepEqual(found.plants.species.map(s => s.id).sort(), [1, 2, 3, 4, 5, 6, 7], 'nothing from the valley');
assert.deepEqual([found.plants.year, found.plants.radius, found.plants.band], [true, 20, [2100, 2500]]);
assert.deepEqual([found.animals.year, found.animals.radius, found.animals.species.length], [false, 5, 4]);
assert.match(found.plants.species.find(s => s.id === 5).photo.small, /\/51\/small/);
const searches = asked.filter(u => u.pathname.endsWith('/observations'));
assert.deepEqual(searches.filter(u => u.searchParams.get('iconic_taxa') === 'Plantae').map(u => [u.searchParams.get('radius'), u.searchParams.get('month')]), [['5', '12,1,2'], ['20', '12,1,2'], ['20', null]]);
for (const url of searches) { assert.equal(url.searchParams.get('lat'), '46.62'); assert.equal(url.searchParams.get('lng'), '12.30'); assert.equal(url.searchParams.get('taxon_geoprivacy'), 'open'); }
for (const url of asked) assert.doesNotMatch(String(url), /23[01][0-9]/, 'the height is not sent');
const count = asked.length;
await nature.species({ ...place, lat: 46.6192, elevation: 2290 }); assert.equal(asked.length, count, 'kept, also for a point close by');
await nature.species({ ...place, elevation: 1000 }).then(low => assert.deepEqual(low.plants.species.map(s => s.id).sort(), [21, 22, 23, 24, 25]), 'the valley has its own');
assert.equal((await nature.species({ ...place, elevation: null })).plants.band, null, 'height unknown: said, not guessed');
terrain = () => null; await assert.rejects(nature.species({ ...place, elevation: 1500 }), /heights/, 'no terrain model: no answer, and none kept');
assert.deepEqual(await nature.areas(place), []);
clock += 15 * 864e5; down = true;
assert.equal((await nature.species(place)).plants.species.length, 7, 'an old answer when offline');
await assert.rejects(nature.species({ ...place, lat: 45 }));
assert.match(allSpeciesLink(place), /lat=46\.62&lng=12\.30&radius=5/);
console.log('terra-nature: ok');

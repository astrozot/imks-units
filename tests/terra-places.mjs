// Terra saved places: records, the store, type guesses, GPX round trip and
// waypoint import from GPX and KML. Plain Node, no packages.
import assert from 'node:assert/strict';
import { placeStore, normalizePlace, guessType, placesGPX, waypointPlaces, placesGeoJSON, placeTitle, placeLabel } from '../terra/places.js';

// Records are cleaned: bad positions dropped, unknown types become "place".
assert.equal(normalizePlace({ lat: 95, lon: 0 }), null);
assert.equal(normalizePlace({ lat: 'x', lon: 0 }), null);
const clean = normalizePlace({ lat: 46.1234567891, lon: 11.5, type: 'castle', favourite: 'yes', name: '  Hut  ', comment: 'a'.repeat(3000) });
assert.equal(clean.lat, 46.123457); assert.equal(clean.type, 'place'); assert.equal(clean.favourite, false);
assert.equal(clean.name, 'Hut'); assert.equal(clean.comment.length, 2000); assert.match(clean.id, /^p/);
assert.equal(placeTitle({ name: '', favourite: false, type: 'water' }), 'Water marker');
assert.equal(placeLabel({ favourite: true, type: 'hut' }), 'Favourite · Hut');

// Type guesses from map classes and Terra's kind names.
assert.equal(guessType('alpine_hut'), 'hut');
assert.equal(guessType(undefined, 'Mountain hut'), 'hut');
assert.equal(guessType('peak', 'Peak'), 'summit');
assert.equal(guessType(undefined, 'Mountain pass'), 'summit');
assert.equal(guessType('drinking_water'), 'water');
assert.equal(guessType('spring'), 'water');
assert.equal(guessType('viewpoint'), 'viewpoint');
assert.equal(guessType('camp_site'), 'camp');
assert.equal(guessType(undefined, 'Barbara'), 'place');
assert.equal(guessType(undefined, undefined), 'place');

// The store saves after each change and survives a failing save unchanged.
let stored = [{ lat: 46, lon: 11, name: 'Old' }, { lat: 'bad' }], fail = false;
const store = placeStore({ load: () => stored, save: list => { if (fail) throw new Error('full'); stored = JSON.parse(JSON.stringify(list)); } });
assert.equal(store.all().length, 1);
const hut = store.put({ lat: 46.5, lon: 11.2, name: 'Rifugio', type: 'hut', favourite: true, comment: 'Open June–Sept' });
assert.equal(stored.length, 2);
assert.equal(store.near(46.50005, 11.20005)?.id, hut.id, 'about 7 m away');
assert.equal(store.near(46.501, 11.2), null, 'about 110 m away');
const edited = store.put({ ...hut, comment: 'Closed' });
assert.equal(edited.id, hut.id); assert.equal(edited.created, hut.created); assert.equal(store.all().length, 2); assert.equal(store.get(hut.id).comment, 'Closed');
fail = true;
assert.throws(() => store.remove(hut.id));
assert.ok(store.get(hut.id), 'a failed save keeps the place');
fail = false;
store.remove(hut.id); assert.equal(store.get(hut.id), null); assert.equal(stored.length, 1);

// GPX: export, then import back (types, comments, favourites, escaping).
const places = [
  normalizePlace({ lat: 46.5, lon: 11.2, name: 'Fonte <fresca> & "buona"', type: 'water', favourite: true, comment: 'Line 1\nLine 2', elevation: 1803.6 }),
  normalizePlace({ lat: -33.9, lon: -70.1, name: '', type: 'danger', comment: '' }),
];
const gpx = placesGPX(places);
assert.match(gpx, /&lt;fresca&gt; &amp; &quot;buona&quot;/);
assert.match(gpx, /<ele>1804<\/ele>/);
const back = waypointPlaces(gpx);
assert.equal(back.length, 2);
assert.deepEqual(back.map(p => [p.lat, p.lon, p.type, p.favourite, p.name]), [[46.5, 11.2, 'water', true, 'Fonte <fresca> & "buona"'], [-33.9, -70.1, 'danger', false, 'Danger marker']]);
assert.equal(back[0].comment, 'Line 1\nLine 2'); assert.equal(back[0].elevation, 1804);
// Merging skips places already saved (same name within 25 m).
const merged = placeStore({ load: () => [], save: () => {} });
assert.equal(merged.merge(back), 2); assert.equal(merged.merge(back), 0); assert.equal(merged.all().length, 2);

// Other apps' GPX: Garmin symbols and <cmt>; tracks in the same file are ignored.
const garmin = `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="45.1" lon="7.2"><name>P1</name><cmt>Big car park</cmt><sym>Parking Area</sym></wpt>
<wpt lat="45.2" lon="7.3"/><trk><trkseg><trkpt lat="45" lon="7"/><trkpt lat="45.1" lon="7.1"/></trkseg></trk></gpx>`;
assert.deepEqual(waypointPlaces(garmin).map(p => [p.type, p.comment, p.name]), [['parking', 'Big car park', 'P1'], ['place', '', '']]);

// KML (Google My Maps): Point placemarks only, HTML descriptions as text.
const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Trip</name>
<Placemark><name>Camp</name><description><![CDATA[Nice spot<br>by the lake]]></description><Point><coordinates>10.5,46.2,0</coordinates></Point></Placemark>
<Placemark><name>Path</name><LineString><coordinates>10,46 10.1,46.1</coordinates></LineString></Placemark></Document></kml>`;
const fromKml = waypointPlaces(kml);
assert.equal(fromKml.length, 1);
assert.deepEqual([fromKml[0].lat, fromKml[0].lon, fromKml[0].type, fromKml[0].comment, fromKml[0].elevation], [46.2, 10.5, 'camp', 'Nice spot\nby the lake', null]);

// Map data: one pin per place, the heart variant for favourites.
assert.deepEqual(placesGeoJSON(places).features.map(f => f.properties.icon), ['place-water-fav', 'place-danger']);
console.log('Terra places: ok');

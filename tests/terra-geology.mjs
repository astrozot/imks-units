// The rock at a point (terra/geology.js): rock types from Italian, German,
// French and English map text, ages from stage names in those languages,
// the parsers of each source (excerpts of real answers, 2026-12-11), and the
// choice between sources. No network.
// Run with: node tests/terra-geology.mjs
import assert from 'node:assert/strict';
import { rockType, parseAge, formatAge, formationName, SOURCES, rockAt } from '../terra/geology.js';

// --- Rock types
assert.equal(rockType('calcare della marmolada'), 'Limestone');
assert.equal(rockType('Calcari massicci, grigi, subordinatamente dolomie'), 'Limestone', 'earliest word wins');
assert.equal(rockType('Kalkstein: mikritisch - Mergelstein'), 'Limestone');
assert.equal(rockType('Bündnerschiefer'), 'Calcschist', 'not plain schist');
assert.equal(rockType('calcescisti con pietre verdi'), 'Calcschist');
assert.equal(rockType('Granulit: Biotit-Granat - Gneis'), 'Granulite');
assert.equal(rockType('Detriti di falda'), 'Scree');
assert.equal(rockType('calcare della marmolada', 'marmo'), 'Limestone', '"marmolada" is not marble');
assert.equal(rockType('Glaciers, permanent snow cover'), 'Glacier');
assert.equal(rockType('granodiorite'), 'Granodiorite');
assert.equal(rockType('Undifferenzierte lithologische Einheit'), null);
assert.equal(rockType('', null, 'siliciclastic', 'Clastic sediment, Pleistocene'), 'Loose sediments', 'later texts when earlier ones say nothing');

// --- Ages
const age = (...t) => { const a = parseAge(...t); return a && [a.label, +a.from.toPrecision(4), +a.to.toPrecision(4)]; };
assert.deepEqual(age('carnico inferiore e ladinico superiore'), ['Upper Ladinian – Lower Carnian', 239.5, 232]);
assert.deepEqual(age('Middle Triassic - Jurassic'), ['Middle Triassic – Jurassic', 247.2, 145]);
assert.deepEqual(age('Mitteltrias - Unterkreide'), ['Middle Triassic – Lower Cretaceous', 247.2, 100.5]);
assert.deepEqual(age('Santonien - Cénomanien'), ['Cenomanian – Santonian', 100.5, 83.6]);
assert.deepEqual(age('Paläogen - Proterozoikum'), ['Proterozoic – Paleogene', 2500, 23.03]);
assert.deepEqual(age('lias'), ['Lias', 201.4, 174.7]);
assert.deepEqual(age('Lower Carnian'), ['Lower Carnian', 237, 232]);
assert.deepEqual(age('Olocene'), ['Holocene', .0117, 0]);
assert.deepEqual(age('permo-carbonifero'), ['Carboniferous – Permian', 358.9, 251.9]);
assert.equal(parseAge('N.D.'), null);
assert.equal(parseAge(null), null);
assert.equal(formatAge(parseAge('carnico inferiore e ladinico superiore')), 'Upper Ladinian – Lower Carnian · 240–232 million years ago');
assert.equal(formatAge(parseAge('Olocene')), 'Holocene · last 11,700 years');
assert.equal(formatAge(parseAge('Quaternario')), 'Quaternary · last 2.6 million years');
assert.equal(formatAge(parseAge('Pleistocene superiore')), 'Upper Pleistocene · 129,000–11,700 years ago');
assert.equal(formatAge(null), '');

// --- Names
assert.equal(formationName('calcare della marmolada'), 'Calcare della Marmolada');
assert.equal(formationName('calcari e dolomie di esino'), 'Calcari e dolomie di Esino');
assert.equal(formationName("granito di cima d'asta"), "Granito di Cima d'Asta");
assert.equal(formationName('detriti di falda'), 'Detriti di falda');

// --- Parsers
const source = id => SOURCES.find(s => s.id === id);
const ch = source('ch').parse({ results: [{ attributes: { label: 'Seewen Fm.', description_de: 'Seewen Fm.', litho_de: 'Kalkstein: mikritisch - Mergelstein', litho_fr: 'calcaire: micritique - marne', tecto_de: 'Säntis-Decke', chrono_fr: 'Santonien - Cénomanien', chrono_de: 'Santonien - Cénomanien', orig_description_de: 'Seewer Kalk (Säntis-Decke) : Säntis-Decke, Kreide', litstrat_link_de: 'https://www.strati.ch/de/stratigraphic/seewen-formation', erl_num: 'javascript:alert(1)' } }] });
assert.equal(ch.name, 'Seewen Fm.'); assert.equal(ch.rock, 'Limestone'); assert.equal(ch.age.label, 'Cenomanian – Santonian');
assert.equal(ch.link, 'https://www.strati.ch/de/stratigraphic/seewen-formation');
assert.equal(source('ch').parse({ results: [{ attributes: { label: 'javascript:x', litstrat_link_de: 'javascript:alert(1)' } }] }).link, null, 'only http(s) links');
assert.equal(source('ch').parse({ results: [] }), null);

const it = source('it').parse({ results: [
  { layerId: 14, attributes: { NOME_FORMAZIONE: 'calcare della marmolada', ETA_FORMAZIONE: 'carnico inferiore e ladinico superiore', LEGENDA: 'CALCARE DELLA MARMOLADA - Calcari massicci, grigi, detritici ed organogeni. Potenza da 0 a 800 m. CARNICO INFERIORE e LADINICO SUPERIORE.' } },
  { layerId: 15, attributes: { FORMATION_1: 'Limestones of neritic and carbonate platform facies (Middle Triassic)', LITHO1: 'calcare', LITHOUNIT: 'Sedimentary', ETAINF: 'Middle Triassic', ETASUP: 'Middle Triassic' } },
] });
assert.equal(it.name, 'Calcare della Marmolada'); assert.equal(it.rock, 'Limestone'); assert.equal(it.age.label, 'Upper Ladinian – Lower Carnian');
assert.equal(it.details[0][1], 'Calcari massicci, grigi, detritici ed organogeni. Potenza da 0 a 800 m.', 'name and age dropped from the legend');
const blanc = source('it').parse({ results: [{ layerId: 14, attributes: { NOME_FORMAZIONE: 'granito', ETA_FORMAZIONE: 'N.D.', ETA_INFERIORE: 'cenozoico', ETA_SUPERIORE: 'cenozoico', LEGENDA: 'Granito con quarzo' } }] });
assert.equal(blanc.age, null, 'derived age fields are not trusted');
const etna = source('it').parse({ results: [
  { layerId: 14, attributes: { NOME_FORMAZIONE: 'Null', ETA_FORMAZIONE: 'Null', LEGENDA: 'Null' } },
  { layerId: 15, attributes: { FORMATION_1: 'Alkaline basalts, trachybasalts (lavas, pyroclatites) (Quaternary cycle)', FORMAZIONE: 'Basalti alcalini', LITHO1: 'basalto', LITHOUNIT: 'Igneous', ETAINF: 'Quaternary', ETASUP: 'Quaternary' } },
] });
assert.equal(etna.rock, 'Basalt'); assert.match(etna.source, /500,000/); assert.equal(etna.age.label, 'Quaternary');
const ice = source('it').parse({ results: [{ layerId: 15, attributes: { FORMATION_1: 'Lakes and Glacial body', LITHOUNIT: 'Lake and Ice', ETAINF: 'n.d', ETASUP: 'n.d' } }] });
assert.equal(ice.rock, 'Glacier or lake'); assert.equal(ice.age, null);
assert.equal(source('it').parse({ results: [{ layerId: 0, attributes: { REGIONE: 'Veneto' } }] }), null);

const at = source('at').parse({ results: [{ attributes: { LEGTEXT_EN: 'mainly carbonate rock; Middle Triassic - Jurassic', ADDTEXT_EN: 'Austroalpine Units', LITHOL_EN: 'carbonatic rock', ALTER_EN: 'Middle Triassic - Jurassic', ALTER_DE: 'Mitteltrias - Unterkreide' } }] });
assert.equal(at.name, 'Mainly carbonate rock'); assert.equal(at.rock, 'Carbonate rock'); assert.equal(at.age.label, 'Middle Triassic – Jurassic');
const lienz = source('at').parse({ results: [{ attributes: { LEGTEXT_EN: '"Altkristallin" i.g. (mainly paragneiss, micaschist; locally garnetiferous phyllite)', LITHOL_EN: 'paragneiss', ALTER_EN: '#' } }] });
assert.equal(lienz.name, '"Altkristallin" i.g. (mainly paragneiss, micaschist; locally garnetiferous phyllite)', 'a ; inside brackets is not an age');
assert.equal(lienz.rock, 'Gneiss'); assert.equal(lienz.age, null);

const mac = source('macrostrat').parse({ success: { data: { burwell: [
  { name: 'Granitic rocks', scale: 'small', lith: 'granite', b_int_age: 100, t_int_age: 66, b_int_name: 'Late Cretaceous', t_int_name: 'Late Cretaceous' },
  { name: 'Half Dome Granodiorite', scale: 'large', lith: 'granodiorite', b_int_age: 100.5, t_int_age: 66, b_int_name: 'Late Cretaceous', t_int_name: 'Late Cretaceous', descrip: '', ref: { name: 'Yosemite', url: 'https://example.org/yosemite' } },
] } } });
assert.equal(mac.name, 'Half Dome Granodiorite', 'the most detailed map'); assert.equal(mac.rock, 'Granodiorite');
assert.equal(formatAge(mac.age), 'Late Cretaceous · 101–66 million years ago');

// --- Choice between sources: national maps together, the most detailed answer wins; Macrostrat last.
const answers = { 'api3.geo.admin.ch': { results: [] }, 'sinacloud.isprambiente.it': { results: [{ layerId: 14, attributes: { NOME_FORMAZIONE: 'granito', ETA_FORMAZIONE: 'permiano', LEGENDA: 'Granito' } }] }, 'macrostrat.org': { success: { data: { burwell: [{ name: 'Mica schist', lith: 'mica schist' }] } } } };
const asked = [];
const fake = async url => { const host = new URL(url).host; asked.push(host); return { ok: true, json: async () => answers[host] }; };
const near = await rockAt(46.3, 8.9, { fetch: fake });
assert.equal(near.sourceId, 'it', 'Swiss map empty → Italian');
assert.deepEqual(asked.sort(), ['api3.geo.admin.ch', 'sinacloud.isprambiente.it']);
asked.length = 0;
const far = await rockAt(45.0, 3.0, { fetch: fake });
assert.equal(far.sourceId, 'macrostrat'); assert.deepEqual(asked, ['macrostrat.org']);
const failing = async () => { throw new Error('offline'); };
assert.equal(await rockAt(44.0, 3.0, { fetch: failing }), null);
assert.equal((await rockAt(44.0, 3.0, { fetch: fake })).sourceId, 'macrostrat', 'failures are not cached');

console.log('terra-geology: ok');

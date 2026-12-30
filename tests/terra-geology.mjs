// The rock at a point (terra/geology.js): rock types from Italian, German,
// French and English map text, ages from stage names in those languages,
// the parsers of each source (excerpts of real answers, 2026-12-11), and the
// choice between sources. No network.
// Run with: node tests/terra-geology.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { restoreLetters } from '../terra/geology-letters.js';
// Letters ISPRA's server has lost.
for (const [lost, right] of [
  ['Morene stadiali post-w�rmiani (mo).', 'Morene stadiali post-würmiani (mo).'], ['MORENE W�RM', 'MORENE WÜRM'], ['calcari pi� o meno marnosi, d� et� incerta', 'calcari più o meno marnosi, di età incerta'],
  ['calcari pi� cementati', 'calcari più cementati'], ['La formazione � ricca di f�lladi. � presente', 'La formazione è ricca di filladi. È presente'], ['Falde detritiche � cementate', 'Falde detritiche ± cementate'], ['LINN� (F.� 225 I SE)', 'LINNÉ (F.° 225 I SE)'],
  ['Lave basaltiche (�2).', 'Lave basaltiche.'], ['Rio Brux�', 'Rio Brux?'], ['Unit? intrusiva dell?Annunziata', 'Unità intrusiva dell’Annunziata'], ['CARBONIFERO SUPERIORE?', 'CARBONIFERO SUPERIORE?'],
]) assert.equal(restoreLetters(lost), right);
import { rockType, rockClass, parseAge, formatAge, formationName, SOURCES, CARG, refine, rockAt } from '../terra/geology.js';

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
assert.equal(rockType('sedimentary and volcaniclastic'), 'Sedimentary rock', 'earliest word, not volcanic');
assert.equal(rockType('Clastic sediment, Pleistocene'), 'Loose sediments');
assert.equal(rockType('', null, 'siliciclastic', 'Clastic sediment, Pleistocene'), 'Loose sediments', 'later texts when earlier ones say nothing');

// --- Ages
const age = (...t) => { const a = parseAge(...t); return a && [a.label, +a.from.toPrecision(4), +a.to.toPrecision(4)]; };
assert.deepEqual(age('carnico inferiore e ladinico superiore'), ['Upper Ladinian – Lower Carnian', 239.2, 232.2]);
assert.deepEqual(age('Middle Triassic - Jurassic'), ['Middle Triassic – Jurassic', 247, 143.1]);
assert.deepEqual(age('Mitteltrias - Unterkreide'), ['Middle Triassic – Lower Cretaceous', 247, 100.5]);
assert.deepEqual(age('Santonien - Cénomanien'), ['Cenomanian – Santonian', 100.5, 83.6]);
assert.deepEqual(age('Paläogen - Proterozoikum'), ['Proterozoic – Paleogene', 2500, 23.04]);
assert.deepEqual(age('lias'), ['Lias', 201.4, 174.7]);
assert.deepEqual(age('Lower Carnian'), ['Lower Carnian', 237, 232.2]);
assert.deepEqual(age('Olocene'), ['Holocene', .0117, 0]);
assert.deepEqual(age('permo-carbonifero'), ['Carboniferous – Permian', 358.9, 251.9]);
assert.equal(parseAge('N.D.'), null);
assert.equal(parseAge(null), null);
assert.equal(formatAge(parseAge('carnico inferiore e ladinico superiore')), 'Upper Ladinian – Lower Carnian · 239–232 million years ago');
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

// ISPRA's 1:25,000 survey (real answers, 2026-12-29): its name and age, with
// the rock and the description of the older map only where the ages agree.
const carg = attributes => CARG.parse({ features: [{ attributes }] });
const esino = carg({ foglio: 'LECCO', nome: 'Formazione di Esino', siglatipo: 'formazione', eta_inferiore: 'ANISICO', eta_superiore: 'LADINICO' });
assert.equal(esino.name, 'Formazione di Esino'); assert.equal(esino.rock, null); assert.equal(esino.age.label, 'Anisian – Ladinian');
assert.equal(carg({ nome: 'CORNIOLA', eta_inferiore: 'SINEMURIANO', eta_superiore: 'TOARCIANO' }).name, 'Corniola');
assert.equal(carg({ nome: null, eta_inferiore: null }), null, 'blank records'); assert.equal(CARG.parse({ features: [] }), null); assert.equal(CARG.parse({ error: {} }), null);
assert.equal(carg({ nome: 'Deposito indistinto', siglatipo: 'unità quaternaria', eta_inferiore: 'OLOCENE', eta_superiore: 'OLOCENE' }).rock, 'Loose sediments');
const older = source('it').parse({ results: [{ layerId: 14, attributes: { NOME_FORMAZIONE: 'calcari e dolomie di esino', ETA_FORMAZIONE: 'triassico medio e carnico inferiore', LEGENDA: 'Margine orientale del foglio a levante del Lario:' } }] });
assert.equal(older.details.find(([label]) => label === 'Description')[1], null, 'a heading alone is no description');
const both = refine(older, esino);
assert.equal(both.name, 'Formazione di Esino'); assert.equal(both.rock, 'Limestone'); assert.deepEqual(both.details[0], ['1:100,000 map', 'Calcari e dolomie di Esino']);
const slide = carg({ nome: 'Deposito di frana', siglatipo: 'unità quaternaria', eta_inferiore: 'OLOCENE', eta_superiore: 'OLOCENE' });
assert.equal(refine(older, slide).rock, 'Landslide deposit', 'ages disagree: not the older rock');
assert.deepEqual(refine({ ...older, details: [['Description', 'Calcari']] }, slide).details, [['1:100,000 map', 'Calcari e dolomie di Esino'], ['Description', 'Calcari']], 'the technical text always stays');
assert.equal(carg({ nome: 'Sintema postglaciale alpino', eta_inferiore: 'PLEISTOCENE SUPERIORE', eta_superiore: 'OLOCENE' }).rock, 'Loose sediments'); assert.equal(carg({ nome: 'Fiumi, laghi, ghiacciai' }), null); assert.equal(carg({ nome: 'Area non rilevabile/non classificabile' }), null);
 assert.equal(slide.rock, 'Landslide deposit');
assert.equal(refine(older, null), older); assert.equal(refine(null, esino), esino);

// --- Choice between sources: national maps together, the most detailed answer wins; Macrostrat last.
const answers = { 'api3.geo.admin.ch': { results: [] }, 'sinacloud.isprambiente.it': { results: [{ layerId: 14, attributes: { NOME_FORMAZIONE: 'granito', ETA_FORMAZIONE: 'permiano', LEGENDA: 'Granito' } }] }, 'macrostrat.org': { success: { data: { burwell: [{ name: 'Mica schist', lith: 'mica schist' }] } } } };
const asked = [];
const fake = async url => { const host = new URL(url).host; asked.push(host); return { ok: true, json: async () => answers[host] }; };
const near = await rockAt(46.3, 8.9, { fetch: fake });
assert.equal(near.sourceId, 'it', 'Swiss map empty → Italian');
assert.deepEqual(asked.sort(), ['api3.geo.admin.ch', 'sinacloud.isprambiente.it', 'sinacloud.isprambiente.it'], 'both Italian maps');
asked.length = 0;
const far = await rockAt(45.0, 3.0, { fetch: fake });
assert.equal(far.sourceId, 'macrostrat'); assert.deepEqual(asked, ['macrostrat.org']);
// Morocco: nothing from Macrostrat's detailed maps at z12, the Africa map at z7 (no unit names).
const morocco = async url => ({ ok: true, json: async () => ({ success: { data: { burwell: /z=12/.test(url) ? [{}] : [{ name: '', lith: 'sedimentary and volcaniclastic', scale: 'small', b_int_age: 720, t_int_age: 538.8, b_int_name: 'Cryogenian', t_int_name: 'Ediacaran' }] } } }) });
const ma = await rockAt(31.06, -7.92, { fetch: morocco });
assert.equal(ma.sourceId, 'macrostrat'); assert.equal(ma.name, 'Sedimentary and volcaniclastic'); assert.equal(ma.age.label, 'Cryogenian – Ediacaran');
const failing = async () => { throw new Error('offline'); };
assert.equal(await rockAt(44.0, 3.0, { fetch: failing }), null);
assert.equal((await rockAt(44.0, 3.0, { fetch: fake })).sourceId, 'macrostrat', 'failures are not cached');

// --- Overlay tiles: which maps a tile needs, from the country outlines.
await import('../terra/aerial-coverage.js'); await import('../terra/geology-tiles.js');
const { plan, mapAt } = globalThis.TerraGeology;
const tileOf = (lat, lon, z) => { const n = 2 ** z; return [z, Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n)]; };
const ids = (lat, lon, z) => plan(...tileOf(lat, lon, z)).map(p => p.map.id + (p.whole ? '!' : ''));
assert.deepEqual(ids(46.45, 11.85, 12), ['it!'], 'Dolomites: ISPRA alone');
assert.deepEqual(ids(46.55, 7.95, 12), ['ch!'], 'Jungfrau: swisstopo alone');
assert.deepEqual(ids(48.5, 9.0, 10), ['macrostrat-coarse', 'macrostrat'], 'Germany: Macrostrat, over its z8 maps (Africa-like gaps)');
assert.deepEqual(ids(48.5, 9.0, 8), ['macrostrat'], 'no coarse copy up to z8');
assert.deepEqual(ids(46.33, 9.6, 9), ['macrostrat-coarse', 'macrostrat', 'it', 'ch'], 'Valtellina–Bregaglia border: both, clipped, over Macrostrat');
assert.deepEqual(ids(45.9, 6.87, 12), ['fr!'], 'Chamonix: BRGM');
assert.deepEqual(plan(...tileOf(48.5, 9.0, 10), 'rocks-full').map(p => p.map.id), ['macrostrat-units-coarse', 'macrostrat-units'], 'panorama rock colours: Macrostrat units drawn in the tile');
assert.deepEqual(plan(...tileOf(46.45, 11.85, 12), 'rocks-full').map(p => p.map.id + (p.whole ? '!' : '')), ['it!'], 'inside Italy, ISPRA alone');
assert.deepEqual(plan(...tileOf(46.33, 9.6, 9), 'rocks-full').map(p => p.map.id), ['macrostrat-units-coarse', 'macrostrat-units', 'it', 'ch'], 'borders: national rock maps over the units');
assert.equal(mapAt(46.17, 9.87).id, 'it'); assert.equal(mapAt(46.0, 8.95).id, 'ch'); assert.equal(mapAt(47.27, 11.39).id, 'at'); assert.equal(mapAt(48.5, 9.0).id, 'macrostrat');

// --- Rock types: every table entry names a class; ISPRA's 48 lithology codes are all there.
const G = globalThis.TerraGeology, CLASSES = new Set(G.ROCKS.map(r => r.id));
for (const [name, table] of Object.entries({ IT_LITHOLOGY: G.IT_LITHOLOGY, IT_500K: G.IT_500K, AT_500K: G.AT_500K, CH_COLORS: G.CH_COLORS })) {
  for (const [key, rock] of Object.entries(table)) assert.ok(rock === null || CLASSES.has(rock), `${name} ${key}: ${rock}`);
}
assert.equal(Object.keys(G.IT_LITHOLOGY).length, 48);
assert.equal(G.ROCKS.length, 14); assert.equal(new Set(G.ROCKS.map(r => r.color)).size, 14);
assert.equal(G.IT_LITHOLOGY.A1, 'limestone'); assert.equal(G.IT_LITHOLOGY.A2, 'dolomite'); assert.equal(G.IT_LITHOLOGY.A12, 'evaporite'); assert.equal(G.IT_LITHOLOGY.F1, 'schist'); assert.equal(G.IT_LITHOLOGY.F2, 'gneiss'); assert.equal(G.IT_LITHOLOGY.G2, 'marble'); assert.equal(G.IT_LITHOLOGY.E1, 'plutonic'); assert.equal(G.IT_LITHOLOGY.F5, 'mafic'); assert.equal(G.IT_LITHOLOGY.B4, 'loose');
assert.equal(G.IT_500K['materiale non consolidato,Unconsolidated'], 'loose', 'underscores stand for spaces');
assert.equal(G.IT_500K['foidolite,Igneous'], 'volcanic', 'Latium volcanoes (Bolsena), not plutonic');
assert.equal(G.IT_500K['anortosite,Igneous'], 'volcanic', 'Triassic volcanics of the Dolomites');
assert.equal(G.IT_500K['basalto,Metamorphic'], 'mafic'); assert.equal(G.IT_500K['basalto,Igneous'], 'volcanic');
assert.equal(G.IT_500K['materiale sedimentario,Sedimentary'], 'limestone', 'travertines');
assert.equal(Object.keys(G.IT_500K).length, 41, 'every LITHO1/LITHOUNIT pair on the map');
assert.equal(G.AT_500K['500.00350'], 'limestone'); assert.equal(G.AT_500K['500.00010'], 'ice'); assert.equal(Object.keys(G.AT_500K).length, 64, 'all legend rows but water');
assert.equal(G.CH_COLORS['#6699cc'], 'limestone'); assert.equal(G.CH_COLORS['#00ff99'], 'dolomite'); assert.equal(G.CH_COLORS['#ccffff'], null, 'lakes stay transparent');
assert.deepEqual(ids(46.45, 11.85, 12).length, 1);
assert.deepEqual(plan(...tileOf(45.9, 6.87, 12), 'rocks').map(p => p.map.id), [], 'France: no national rock map (Macrostrat vector)');
assert.deepEqual(plan(...tileOf(46.33, 9.6, 9), 'rocks').map(p => p.map.id), ['it', 'ch'], 'border: no Macrostrat raster under rock tiles');
assert.equal(G.mapAt(45.9, 6.87, 'rocks').id, 'macrostrat');

// Macrostrat's units, classified by the colour expression.
const { evaluate } = G; // the module's own (the panorama's tiles use it)
const macro = props => evaluate(G.MACROSTRAT_ROCK, props);
assert.equal(macro({ lith_class1: 'sedimentary', lith_type1: 'carbonate', lith: 'limestone', name: 'Limestone, Jurassic', b_int: 'Jurassic' }), 'limestone');
assert.equal(macro({ lith_class1: 'sedimentary', lith_type1: 'carbonate', lith: 'dolomite', name: 'Main dolomite' }), 'dolomite');
assert.equal(macro({ lith_class1: 'sedimentary', lith_type1: 'carbonate', lith: 'limestone, dolomite' }), 'limestone', 'mixed');
assert.equal(macro({ lith_class1: 'sedimentary', lith_type1: 'evaporite', lith: 'gypsum' }), 'evaporite');
assert.equal(macro({ lith_class1: 'metamorphic', lith_type1: 'metasedimentary', lith: 'phyllite' }), 'schist'); assert.equal(macro({ lith_class1: 'metamorphic', lith_type1: 'metasedimentary', lith: 'quartzite' }), 'marble');
assert.equal(macro({ lith_class1: 'sedimentary', lith_type1: 'siliciclastic', lith: 'Loamy gravel, sand, silt, blocks (moraine)', b_int: 'Pleistocene' }), 'loose');
assert.equal(macro({ lith_class1: 'sedimentary', lith_type1: 'siliciclastic', lith: 'siliciclastic', name: 'Clastic sediment, Pleistocene', b_int: 'Pleistocene' }), 'loose', 'Quaternary by age');
assert.equal(macro({ lith_class1: 'sedimentary', lith_type1: 'siliciclastic', lith: 'gravel, sandstone, shale', b_int: 'Pliocene' }), 'clastic', 'older gravels with sandstone stay rock');
assert.equal(macro({ lith_class1: 'sedimentary', lith_type1: 'siliciclastic', lith: 'claystone', b_int: 'Late Triassic' }), 'fine');
assert.equal(macro({ lith_class1: 'igneous', lith_type1: 'plutonic', lith: 'granite' }), 'plutonic');
assert.equal(macro({ lith_class1: 'igneous', lith_type1: 'plutonic', lith: 'gabbro, peridotite' }), 'mafic');
assert.equal(macro({ lith_class1: 'igneous', lith_type1: 'igneous', lith: 'rhyolite, rhyolitic rock' }), 'volcanic');
assert.equal(macro({ lith_class1: 'metamorphic', lith_type1: 'metamorphic', lith: 'gneiss and mica schist' }), 'gneiss');
assert.equal(macro({ lith_class1: 'metamorphic', lith_type1: 'metamorphic', lith: 'Serpentinite, talc schist' }), 'mafic');
assert.equal(macro({ lith: 'Ice, snow', name: 'Gletscher, Firn', b_int: 'Holocene' }), 'ice');
assert.equal(macro({ lith: 'Water', name: 'Gewässer, Seen' }), 'none');
assert.equal(macro({ name: 'Metamorphe Gesteine, meist Metamagmatite' }), 'gneiss');
// What an offline area keeps of a tile.
{
  const kinds = (lat, lon, z) => G.savedKinds(...tileOf(lat, lon, z));
  assert.deepEqual(kinds(46.45, 11.85, 12), { kinds: ['rocks', 'geology'], sources: ['ISPRA'] });
  assert.deepEqual(kinds(45.9, 6.87, 12), { kinds: ['macrostrat'], sources: ['Macrostrat'] }, 'France: no survey sheets');
  assert.deepEqual(kinds(48.5, 9.0, 10).kinds, ['macrostrat', 'geology']); assert.deepEqual(kinds(48.5, 9.0, 14).kinds, ['geology'], 'its units end at z12');
}
// Names on the Italian sheets that say their rock in other words, and formations.
for (const [text, rock] of Object.entries({ 'coni di deiezione': 'River deposits', 'coni di detrito': 'Scree', 'detrito incoerente': 'Scree', 'calcari detritici': 'Limestone', 'rosso ammonitico veronese': 'Limestone', 'filoni aplitici e pegmatitici': 'Pegmatite', 'peridotiti e lherzoliti': 'Peridotite', cornubianiti: 'Hornfels', 'tufi e agglomerati': 'Tuff', macigno: 'Sandstone', 'verrucano lombardo': 'Conglomerate', quarzodiorite: 'Tonalite', 'diaspri manganesiferi': 'Chert and radiolarite', 'formazione a bellerophon': 'Dolomite' })) assert.equal(rockType(text), rock, text);
assert.equal(rockType('formazione di werfen', 'arenarie micacee e calcari'), 'Sandstone', 'the map’s own words before what the name usually means'); assert.equal(rockType('formazione di werfen', ''), 'Marl');
for (const [text, rock] of Object.entries({ 'Formazione di Monte Brione': 'Sandstone', 'Formazione di Rotzo': 'Limestone', "Membro del Groste'": 'Limestone', 'CORNA-membro del Doss De La Torta': 'Dolomite', Corna: 'Carbonate rock', 'Formazione di Ora': 'Rhyolite (porphyry)', 'Litofacies arenacea': 'Sandstone', 'tufi calcarei': 'Travertine', 'tufi basaltici': 'Tuff', 'scisti calcarei': 'Schist', Calcareniti: 'Limestone' })) assert.equal(rockType(text), rock, text);
{ // A name alone: the older maps' rock, from the first whose age agrees.
  const age = (from, to) => ({ from, to }), newer = { name: 'Formazione X', rock: null, age: age(28, 16), details: [] }, older = { name: 'Quaternario', rock: 'Moraine (glacial deposit)', age: age(2.58, 0), details: [], wide: { rock: 'Sandstone', age: age(23, 16) } };
  assert.equal(refine(older, newer).rock, 'Sandstone'); assert.equal(refine({ ...older, wide: null }, newer).rock, null); assert.equal(refine({ ...older, age: age(20, 15) }, newer).rock, 'Moraine (glacial deposit)');
}
// Every rock has a class on the map, but those no map colour stands for.
{ const source = readFileSync(new URL('../terra/geology.js', import.meta.url), 'utf8'), names = [...source.slice(source.indexOf('const ROCKS = ['), source.indexOf('const FORMATIONS')).matchAll(/^ {2}\['([^']+)', \//gm)].map(m => m[1]);
  assert.deepEqual(names.filter(name => !CLASSES.has(rockClass(name))), ['Hornfels', 'Metamorphic rock']); }
assert.equal(new Set(G.ROCKS.map(r => G.strong(r.id))).size, 14); for (const r of G.ROCKS) assert.match(G.strong(r.id), /^#[0-9a-f]{6}$/);
assert.equal(evaluate(G.macrostratColor('volcanic'), { lith_class1: 'igneous', lith_type1: 'volcanic', lith: 'basalt' }), G.strong('volcanic')); assert.notEqual(evaluate(G.macrostratColor('ice'), { lith_class1: 'igneous', lith_type1: 'volcanic', lith: 'basalt' }), G.strong('ice')); assert.equal(evaluate(G.macrostratColor('ice'), { lith: 'Water' }), 'rgba(0,0,0,0)');
assert.equal(evaluate(G.MACROSTRAT_COLOR, { lith: 'Water' }), 'rgba(0,0,0,0)');
assert.equal(evaluate(G.MACROSTRAT_COLOR, { lith_class1: 'igneous', lith_type1: 'volcanic', lith: 'basalt' }), G.ROCKS.find(r => r.id === 'volcanic').color);

// --- Vector tiles: a hand-made tile, one 'units' layer with a square
// (hole inside) and a line; properties of every value type.
{
  const varint = n => { const out = []; while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
  const field = (tag, wire, body) => [...varint(tag * 8 + wire), ...(wire === 2 ? [...varint(body.length), ...body] : body)];
  const text = t => [...new TextEncoder().encode(t)];
  const zig = n => n >= 0 ? 2 * n : -2 * n - 1;
  const command = (id, count) => id | (count << 3);
  const ring = points => { const out = [command(1, 1), zig(points[0][0]), zig(points[0][1]), command(2, points.length - 1)]; for (let i = 1; i < points.length; i++) out.push(zig(points[i][0] - points[i - 1][0]), zig(points[i][1] - points[i - 1][1])); out.push(command(7, 1)); return out; };
  const packed = values => values.flatMap(varint);
  // Rings are relative to the previous point: the hole starts from the outer ring's end.
  const square = ring([[0, 0], [4096, 0], [4096, 4096], [0, 4096]]), hole = [command(1, 1), zig(1000), zig(1000 - 4096), command(2, 3), zig(0), zig(1000), zig(1000), zig(0), zig(0), zig(-1000), command(7, 1)];
  const doubleBytes = [...new Uint8Array(new Float64Array([2.5]).buffer)];
  const values = [field(1, 2, text('granite')), field(3, 1, doubleBytes), field(6, 0, varint(zig(-3))), field(7, 0, [1])];
  const layer = [
    ...field(1, 2, text('units')), ...field(5, 0, varint(4096)),
    ...['lith', 'size', 'delta', 'flag'].flatMap(k => field(3, 2, text(k))),
    ...values.flatMap(v => field(4, 2, v)),
    ...field(2, 2, [...field(2, 2, packed([0, 0, 1, 1, 2, 2, 3, 3])), ...field(3, 0, [3]), ...field(4, 2, packed([...square, ...hole]))]),
    ...field(2, 2, [...field(3, 0, [2]), ...field(4, 2, packed([command(1, 1), zig(5), zig(5), command(2, 1), zig(10), zig(0)]))]),
  ];
  const decoded = G.decodeTile(new Uint8Array(field(3, 2, layer))).units;
  assert.equal(decoded.extent, 4096);
  assert.deepEqual(decoded.features[0].properties, { lith: 'granite', size: 2.5, delta: -3, flag: true });
  assert.equal(decoded.features[0].type, 3);
  assert.deepEqual(decoded.features[0].geometry, [[0, 0, 4096, 0, 4096, 4096, 0, 4096], [1000, 1000, 1000, 2000, 2000, 2000, 2000, 1000]]);
  assert.deepEqual(decoded.features[1], { type: 2, properties: {}, geometry: [[5, 5, 15, 5]] });
  assert.equal(evaluate(G.MACROSTRAT_ROCK, { lith_class1: 'igneous', lith_type1: 'plutonic', ...decoded.features[0].properties }), 'plutonic');
}

// Sheet 35 (Riva): basalts under the names of Adamello rocks; the real ones, west, stay.
{
  const answer = { results: [{ layerId: 14, attributes: { NOME_FORMAZIONE: 'granodioriti', ETA_FORMAZIONE: 'N.D.', LEGENDA: 'Granodioriti del M. Bruffione.' } }] }, it = source('it');
  const wrong = it.parse(answer, 45.8357, 10.9491), real = it.parse(answer, 45.95, 10.48);
  assert.equal(wrong.rock, 'Basalt'); assert.equal(wrong.age.label, 'Paleogene'); assert.match(wrong.details[0][1], /granodioriti/); assert.equal(real.name, 'Granodioriti');
  const { ROCK_MAPS, corrected } = globalThis.TerraGeology, map = ROCK_MAPS.find(m => m.id === 'it');
  assert.equal(corrected(12, 2172, 1459), true); assert.equal(corrected(12, 2160, 1459), false); assert.equal(corrected(8, 135, 91), false);
  const layers = fix => JSON.parse(new URL(map.bbox('0,0,1,1', 12, fix)).searchParams.get('dynamicLayers'));
  assert.equal(layers(false).length, 1); assert.equal(layers(true).length, 2); assert.match(layers(true)[0].definitionExpression, /granodioriti.*SHAPE\.fid IN \(39003,/);
}
console.log('terra-geology: ok');

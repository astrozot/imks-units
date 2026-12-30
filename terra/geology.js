// The rock at a point, for the place sheet: the most detailed geological map
// that answers there (swisstopo GeoCover, ISPRA 1:100,000, GeoSphere Austria
// 1:500,000), else Macrostrat worldwide. In Italy the newer 1:25,000 survey
// (CARG) gives the name and age where it is published. Every answer is normalised to an
// English rock type (from Italian, German, French or English text) and an age
// (stage names in any of those languages → English names and millions of
// years). Online only; nothing is stored.

import { t, getLocale } from '../js/i18n.js';
import { restoreLetters } from './geology-letters.js';

// --- Text helpers
const plain = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const value = text => { const s = String(text ?? '').trim(); return s && !/^(null|n\.?d\.?|#|-)$/i.test(s) ? s : null; };
const capital = text => text && text[0].toUpperCase() + text.slice(1);
// ISPRA names are lower case: "calcare della marmolada" → "Calcare della
// Marmolada" (words after di/della/… are usually places).
const PARTICLES = /^(di|del|della|dello|dei|degli|delle|da|e|ed|a|ad|in|con|tra|fra|d)$/;
const COMMON = /^(falda|versante|versanti|frana|frane|conoide|conoidi|deiezione|piattaforma|origine|ghiacciaio|ghiacciai|morena|tipo|fondovalle|detrito|copertura|alterazione|rocce|scogliera|bacino|mare|lago|fiume|torrente|pendio|crollo|cava|riporto|transizione|facies|base|tetto)$/;
export function formationName(text) {
  let place = false;
  return capital(text.replace(/[\p{L}]+/gu, word => {
    if (PARTICLES.test(word)) { if (/^d/.test(word)) place = true; return word; }
    return place && !COMMON.test(word) ? capital(word) : word;
  }).replace(/\b([dl])'(\p{L})/gu, (m, a, b) => `${a}'${b.toUpperCase()}`));
}
const safeLink = url => { try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; } };

// --- Rock types. The earliest match in the first text that has one wins
// (ties: the longer match, so "calcescisti" is calcschist, not schist).
const ROCKS = [
  ['Limestone', /\bcalcar[ei]\b|\bcalci(lutit|rudit|torbidit)|\bencrinit|\bcalcarenit|\boolit[ei]|\bcalcaires?\b|kalk(stein|e|en)?\b|limestone/],
  ['Dolomite', /dolomi[aet]|dolostone/],
  ['Marl', /\bmarn[ae]|mergel|\bmarls?\b/],
  ['Sandstone', /arenari[ae]|\b(met)?arcos[ei]\b|\barenit|sandstein|\bgres\b|sandstone/],
  ['Conglomerate', /conglomerat|konglomerat|\bpudding|\banagenit|\bcepp[oi]\b/],
  ['Breccia', /\bbrecc|brekzie|\bbreche/],
  ['Shale and claystone', /\bargill|tonstein|tonschiefer|\bshale|claystone|mudstone|siltstone|siltit|\bpelit/],
  ['Chert and radiolarite', /\blidit[ei]|\bselc[ei]|radiolarit|\bchert|hornstein|\bdiaspr|\bftanit/],
  ['Gypsum', /\bgess[oi]|\bgips|\bgypse|gypsum|anhydrit|evaporit/],
  ['Flysch', /flysch|\bflysh\b/],
  ['Granite', /granit/],
  ['Pegmatite', /pegmatit|\baplit/],
  ['Granodiorite', /granodiorit/],
  ['Tonalite', /tonalit|\b(leuco)?quar[zt]+o?diorit|trondh?jemit/],
  ['Diorite', /\b(monzo)?diorit|monzonit/],
  ['Gabbro', /gabbr|\beufotid/],
  ['Syenite', /sienit|syenit/],
  ['Rhyolite (porphyry)', /porfid|porfiroid|porphyr|riolit|rhyolit|ignimbrit/],
  ['Andesite', /andesit|\bporfirit[ei]\b/],
  ['Basalt', /basalt|\bdiabas[ei]?\b|filon[ei] melanocratic/],
  ['Tuff', /\btuf[fio]|pyroclast|piroclast|ialoclastit|hyaloclastit|agglomerat[io] vulcanic/],
  ['Gneiss', /gneis/],
  ['Mica schist', /micascist|glimmerschiefer|micaschist|mica schist/],
  ['Calcschist', /calcescist|kalkschiefer|calcschist|bundnerschiefer|schistes lustres/],
  ['Phyllite', /fillad|phyllit|phyllade/],
  ['Schist', /\bscist|\b(clorito|quarzo)scist|\bparascist|schiefer|schist/],
  ['Greenstone', /prasinit|grunschiefer|greenschist|greenstone|ophiolit|\bofiolit|metabasalt|metabasit/],
  ['Amphibolite', /anfibolit|amphibolit/],
  ['Serpentinite', /serpentin|\boficalc/],
  ['Peridotite', /peridotit|lherzolit|harzburgit|\bdunit|\bultramafit|\bultrafemic/],
  ['Hornfels', /hornfels|cornubianit|\bcornean/],
  ['Marble', /\bmarm[oi]\b|\bmetacalcar|marmor|\bmarbre|marble/],
  ['Quartzite', /quarzit|quartzit/],
  ['Granulite', /granulit|stronalit/],
  ['Eclogite', /eclogit|eklogit/],
  ['Migmatite', /migmatit|agmatit/],
  ['Slate', /ardesi|\bslate/],
  ['Moraine (glacial deposit)', /\bmoren[ei]|morenic|morane|moraine|\btill\b|glacial deposit|depositi glaciali|glazial/],
  ['Scree', /detrit[oi] di falda|fald[ae] (di )?detrit|\bdetrit[oi]\b|con[oi] (di )?detrit|\bvalang|lawinen|hangschutt|eboulis|\bscree|\btalus/],
  ['Landslide deposit', /\bfran[ae]\b|bergsturz|rutschung|eboulement|glissement|landslide/],
  ['River deposits', /alluvi|fluvial|torrentizi|fluvio ?-?glacial|\bdeiezion|\bconoid[ei]\b|\bdiluvi|\bschotter/],
  ['Lake deposits', /lacustr|palustr|seeablagerung/],
  ['Glacier', /ghiacciai|gletscher|\bglaciers?\b|glacial body|\bfirn\b/],
  ['Peat', /\btorb[ae]|\btorf|\btourbe|\bpeat/],
  ['Travertine', /travertin|\btuf[io] calcare|kalktuff|calcareous tufa/],
  ['Loose sediments', /\bloess|sabbie di asti|\bghiai[ae]\b|\bdepositi (ghiaios|sabbios)|clastic sediment|lockersediment|unconsolidated|sediments? sciolt/],
  ['Carbonate rock', /carbonat|karbonat/],
  ['Volcanic rock', /vulcanit|volcanic|vulkanit|vulcanic|\blav[ae]\b|subvulcan|\b(rio)?dacit|\blatit|\bcomendit/],
  ['Metamorphic rock', /metamorph|metamorf|\bmilonit|mylonit|\bfillonit/],
  ['Sedimentary rock', /sediment/],
];
// Formations whose names say no rock, by what they are mostly made of: used
// only when neither the name nor the map's description names a rock. The first
// that fits wins. Those of Trentino and nearby are from the notes to ISPRA's
// sheets 026, 059, 060, 079 and 080 (read 2026-12-31): the 1:25,000 map itself
// gives names only.
const FORMATIONS = [
  ['Dolomite', /doss de la torta|carniol[ae]|formazione d(el|i) contrin|formazione dello sciliar|val di bondo/],
  ['Sandstone', /monte brione|m\. ?brione|membr[oi] di campil|pietra simona/],
  ['Marl', /bregn da l.ors|sarca di campiglio|san giovanni bianco|s\. ?giovanni bianco|formazione di gorno|membr[oi] di (andraz|tesero|mazzin|siusi|val badia|cencenighe|san lucano)|orizzonte di (andraz|tesero)|\btrubi\b/],
  ['Limestone', /monte zugna|\brotzo\b|membro di tovel|bocchetta slavazi|malga tenera|val degli inferni|torrente duina|membro di tremalzo|\bgroste\b|formazione di chiusole|coste di grual|formazione di ponte pia|formazione di breno/],
  ['Carbonate rock', /^corna\b/], ['Breccia', /supersintema del monte spinale/], ['Flysch', /marnoso.arenace/],
  ['Rhyolite (porphyry)', /formazione d(i|el) (ora|gargazzone|andriano|gries|nalles|bosco|castelliere)\b|membro di predonico/],
  ['Andesite', /formazione di cembra/], ['Volcanic rock', /formazione d(i|el) (monte luco|monte macaone|regnana|lona)\b|membro di val dorizzo/],
  ['Tuff', /cosma e damiano|membro di lenzima|m(onte|\.) ?biaena/], ['Shale and claystone', /pian delle baste/],
  ['Limestone', /rosso ammonitico|biancone|maiolica|scaglia (rossa|bianca|variegata)|\bscaglia\b(?! (cinerea|grigia))|alberese|livinallongo|buchenstein|corniola|calpionell/],
  ['Dolomite', /bellerophon/], ['Marl', /scaglia (cinerea|grigia)|werfen|s(an|\.) cassiano|sankt cassian|st\.? cassian/],
  ['Sandstone', /macigno|\bservino|wengen|la valle\b|formazione di molare|val gardena|groden/], ['Conglomerate', /verrucano/],
  ['Shale and claystone', /(terreni|complesso|complessi) (caotic|eterogene)|\bcaotic[oi]\b|argilloscist/],
  // Adjectives alone ("litofacies arenacea").
  ['Sandstone', /\barenace[aoie]/], ['Limestone', /\bcalcare[ao]\b/], ['Marl', /\bmarnos[aoie]\b/],
];
// The class of each rock on the rock-type map (TerraGeology.ROCKS), to highlight it there.
const CLASS_OF = Object.fromEntries(Object.entries({
  limestone: ['Limestone', 'Carbonate rock', 'Travertine'], dolomite: ['Dolomite'], evaporite: ['Gypsum'], fine: ['Marl', 'Shale and claystone', 'Flysch', 'Chert and radiolarite'],
  clastic: ['Sandstone', 'Conglomerate', 'Breccia', 'Sedimentary rock'], plutonic: ['Granite', 'Pegmatite', 'Granodiorite', 'Tonalite', 'Diorite', 'Gabbro', 'Syenite'],
  volcanic: ['Rhyolite (porphyry)', 'Andesite', 'Basalt', 'Tuff', 'Volcanic rock'], gneiss: ['Gneiss', 'Migmatite', 'Granulite'], schist: ['Mica schist', 'Calcschist', 'Phyllite', 'Schist', 'Slate'],
  marble: ['Marble', 'Quartzite'], mafic: ['Greenstone', 'Amphibolite', 'Serpentinite', 'Peridotite', 'Eclogite'],
  loose: ['Moraine (glacial deposit)', 'Scree', 'Landslide deposit', 'River deposits', 'Lake deposits', 'Peat', 'Loose sediments'], ice: ['Glacier'],
}).flatMap(([id, rocks]) => rocks.map(rock => [rock, id])));
export const rockClass = rock => CLASS_OF[rock] ?? null;
export function rockType(...texts) {
  for (const text of texts) {
    const s = plain(text);
    if (!s) continue;
    let best = null;
    for (const [name, re] of ROCKS) {
      const m = re.exec(s);
      if (m && (!best || m.index < best.index || (m.index === best.index && m[0].length > best.length))) best = { name, index: m.index, length: m[0].length };
    }
    if (best) return best.name;
  }
  for (const text of texts) { const s = plain(text), known = s && FORMATIONS.find(([, re]) => re.test(s)); if (known) return known[0]; }
  return null;
}

// --- Ages (International Chronostratigraphic Chart 2026-06, as in
// time-scale.js; Ma: older, younger).
// Each unit: English name, base, top, optional lower/middle/upper parts, and
// the word starts that name it in English, Italian, German and French.
const AGES = [
  ['Holocene', .0117, 0, null, 'holoc oloc holoz attual actuel recent rezent'],
  ['Pleistocene', 2.58, .0117, [[2.58, .774], [.774, .129], [.129, .0117]], 'pleist'],
  ['Quaternary', 2.58, 0, null, 'quatern quartar'],
  ['Pliocene', 5.333, 2.58, [[5.333, 3.6], null, [3.6, 2.58]], 'plioc plioz plio'],
  ['Miocene', 23.04, 5.333, [[23.04, 15.98], [15.98, 11.63], [11.63, 5.333]], 'mioc mioz'],
  ['Oligocene', 33.9, 23.04, [[33.9, 27.3], null, [27.3, 23.04]], 'oligoc oligoz'],
  ['Eocene', 56, 33.9, [[56, 48.07], [48.07, 37.71], [37.71, 33.9]], 'eocen eozan eoce'],
  ['Paleocene', 66, 56, [[66, 61.66], [61.66, 59.24], [59.24, 56]], 'paleocen palaozan paleozan'],
  ['Neogene', 23.04, 2.58, null, 'neog'],
  ['Paleogene', 66, 23.04, null, 'paleog palaog'],
  ['Tertiary', 66, 2.58, null, 'tertia terzia'],
  ['Cretaceous', 143.1, 66, [[143.1, 100.5], null, [100.5, 66]], 'cret kreide'],
  ['Jurassic', 201.4, 143.1, [[201.4, 174.7], [174.7, 161.5], [161.5, 143.1]], 'giur jura'],
  ['Triassic', 251.902, 201.4, [[251.902, 247], [247, 237], [237, 201.4]], 'trias'],
  ['Permian', 298.9, 251.902, [[298.9, 274.4], [274.4, 259.857], [259.857, 251.902]], 'perm'],
  ['Carboniferous', 358.86, 298.9, null, 'carbon karbon'],
  ['Devonian', 419.62, 358.86, null, 'devon'],
  ['Silurian', 443.1, 419.62, null, 'silur'],
  ['Ordovician', 486.85, 443.1, null, 'ordov'],
  ['Cambrian', 538.8, 486.85, null, 'cambr kambr'],
  ['Neoproterozoic', 1000, 538.8, null, 'neoproteroz'],
  ['Mesoproterozoic', 1600, 1000, null, 'mesoproteroz'],
  ['Paleoproterozoic', 2500, 1600, null, 'paleoproteroz palaoproteroz'],
  ['Proterozoic', 2500, 538.8, null, 'proteroz'],
  ['Archean', 4031, 2500, null, 'archae archea archai archaik archaz'],
  ['Precambrian', 4567, 538.8, null, 'precamb prakamb'],
  ['Cenozoic', 66, 0, null, 'cenoz kanoz kaenoz caenoz'],
  ['Mesozoic', 251.902, 66, null, 'mesoz'],
  ['Paleozoic', 538.8, 251.902, null, 'paleozo palaozo'],
  // Stages, and the older names still on many maps.
  ['Gelasian', 2.58, 1.8, null, 'gelas'], ['Calabrian', 1.8, .774, null, 'calabr'],
  ['Zanclean', 5.333, 3.6, null, 'zancl tabian'], ['Piacenzian', 3.6, 2.58, null, 'piacenz plaisanc astian'],
  ['Villafranchian', 3.6, 1, null, 'villafranch'],
  ['Aquitanian', 23.04, 20.45, null, 'aquitan'], ['Burdigalian', 20.45, 15.98, null, 'burdigal'], ['Langhian', 15.98, 13.82, null, 'langh'],
  ['Serravallian', 13.82, 11.63, null, 'serraval'], ['Helvetian', 15.98, 11.63, null, 'elvez helvet'], ['Tortonian', 11.63, 7.246, null, 'torton'], ['Messinian', 7.246, 5.333, null, 'messin'],
  ['Rupelian', 33.9, 27.3, null, 'rupel'], ['Chattian', 27.3, 23.04, null, 'chatt cattian'],
  ['Ypresian', 56, 48.07, null, 'ypres ipres ypern'], ['Lutetian', 48.07, 41.03, null, 'lutez lutet'], ['Bartonian', 41.03, 37.71, null, 'barton'], ['Priabonian', 37.71, 33.9, null, 'priabon'],
  ['Danian', 66, 61.66, null, 'danian danien danium'], ['Selandian', 61.66, 59.24, null, 'seland'], ['Thanetian', 59.24, 56, null, 'thanet tanez'],
  ['Berriasian', 143.1, 137.05, null, 'berrias'], ['Valanginian', 137.05, 132.6, null, 'valangin'], ['Hauterivian', 132.6, 125.77, null, 'hauteriv'], ['Barremian', 125.77, 121.4, null, 'barrem'],
  ['Aptian', 121.4, 113.2, null, 'apt'], ['Albian', 113.2, 100.5, null, 'albian albien alb'], ['Neocomian', 143.1, 125.77, null, 'neocom'],
  ['Cenomanian', 100.5, 93.9, null, 'cenoman'], ['Turonian', 93.9, 89.8, null, 'turon'], ['Coniacian', 89.8, 85.7, null, 'coniac'], ['Santonian', 85.7, 83.6, null, 'santon'],
  ['Campanian', 83.6, 72.2, null, 'campan'], ['Maastrichtian', 72.2, 66, null, 'maastr mastricht'], ['Senonian', 89.8, 66, null, 'senon'],
  ['Hettangian', 201.4, 199.5, null, 'hettang'], ['Sinemurian', 199.5, 192.9, null, 'sinemur'], ['Pliensbachian', 192.9, 184.2, null, 'pliensbach'], ['Toarcian', 184.2, 174.7, null, 'toarc'],
  ['Aalenian', 174.7, 170.9, null, 'aalen'], ['Bajocian', 170.9, 168.2, null, 'bajoc'], ['Bathonian', 168.2, 165.3, null, 'bathon'], ['Callovian', 165.3, 161.5, null, 'callov'],
  ['Oxfordian', 161.5, 154.8, null, 'oxford'], ['Kimmeridgian', 154.8, 149.2, null, 'kimmer'], ['Tithonian', 149.2, 143.1, null, 'titon tithon'],
  ['Lias', 201.4, 174.7, null, 'lias'], ['Dogger', 174.7, 161.5, null, 'dogger'], ['Malm', 161.5, 143.1, null, 'malm'],
  ['Induan', 251.902, 250.8, null, 'induan indian'], ['Olenekian', 250.8, 247, null, 'olenek'], ['Scythian', 251.902, 247, null, 'scit skyth scyth werfen'],
  ['Anisian', 247, 241.464, null, 'anisi anisic anis'], ['Ladinian', 241.464, 237, null, 'ladin'], ['Carnian', 237, 227.3, null, 'carn karn'],
  ['Norian', 227.3, 205.7, null, 'nori'], ['Rhaetian', 205.7, 201.4, null, 'retic rhaet rhat retien'],
].map(([name, from, to, parts, stems]) => ({ name, from, to, parts, stems: stems.split(' ') }));
const MODIFIERS = { lower: /^(inferior[ei]|inf|lower|early|unter(e[nrs]?)?|fruh|inferieure?|basale?)$/, middle: /^(medio|media|middle|mittel(e[nrs]?)?|moyenne?)$/, upper: /^(superior[ei]|sup|upper|late|ober(e[nrs]?)?|spat|superieure?|terminale?)$/ };
const PART = { lower: 0, middle: 1, upper: 2 };
const modifierOf = word => Object.keys(MODIFIERS).find(key => MODIFIERS[key].test(word)) || null;
function unitOf(word) {
  let best = null;
  for (const unit of AGES) for (const stem of unit.stems) if (word.startsWith(stem) && (!best || stem.length > best.stem.length)) best = { unit, stem };
  return best?.unit || null;
}
const COMPOUNDS = { permotrias: ['perm', 'trias'], permocarbon: ['carbon', 'perm'] };
// German compounds (Mitteltrias, Oberkreide) carry their own modifier.
function wordUnits(word) {
  for (const [start, stems] of Object.entries(COMPOUNDS)) if (word.startsWith(start)) return stems.map(stem => ({ unit: unitOf(stem), modifier: null }));
  const unit = unitOf(word);
  if (unit) return [{ unit, modifier: null }];
  const m = /^(unter|mittel|ober|fruh|spat|alt|jung)(.{3,})$/.exec(word), rest = m && unitOf(m[2]);
  if (rest) return [{ unit: rest, modifier: { unter: 'lower', fruh: 'lower', alt: 'lower', mittel: 'middle', ober: 'upper', spat: 'upper', jung: 'upper' }[m[1]] }];
  return [];
}
function span({ unit, modifier }) {
  if (!modifier) return [unit.from, unit.to];
  const given = unit.parts?.[PART[modifier]];
  if (given) return given;
  const d = unit.from - unit.to;
  return modifier === 'lower' ? [unit.from, unit.from - d / 2] : modifier === 'upper' ? [unit.to + d / 2, unit.to] : [unit.from - d / 3, unit.to + d / 3];
}
const MOD_NAME = { lower: 'Lower', middle: 'Middle', upper: 'Upper' };
// → { label, from, to } (Ma) or null when no unit is recognised.
export function parseAge(...texts) {
  const found = [];
  for (const text of texts) {
    const words = plain(text).split(/[^a-z]+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      const units = wordUnits(words[i]);
      if (!units.length) continue;
      // "carnico inferiore" (after) or "Lower Carnian" (before).
      if (units.length === 1 && !units[0].modifier) units[0].modifier = modifierOf(words[i + 1] || '') || (i && !wordUnits(words[i - 1]).length ? modifierOf(words[i - 1]) : null);
      found.push(...units);
    }
    if (found.length) break;
  }
  if (!found.length) return null;
  const spans = found.map(item => ({ ...item, span: span(item) })).sort((a, b) => b.span[0] - a.span[0] || b.span[1] - a.span[1]);
  const name = item => (item.modifier && (item.unit.parts?.[PART[item.modifier]] !== null) ? `${MOD_NAME[item.modifier]} ${item.unit.name}` : item.unit.name);
  const names = [...new Set(spans.map(name))];
  const youngest = spans.reduce((a, b) => (b.span[1] < a.span[1] ? b : a));
  const label = names.length === 1 ? names[0] : `${names[0]} – ${name(youngest) === names[0] ? names[names.length - 1] : name(youngest)}`;
  return { label, from: Math.max(...spans.map(s => s.span[0])), to: Math.min(...spans.map(s => s.span[1])) };
}
// In the interface language (English: "Upper Ladinian · 240–232 million
// years ago"): unit names by "Lower {1}"-like messages, numbers in its digits.
const tf = (key, ...values) => t(key).replace(/\{(\d+)\}/g, (_, n) => values[n - 1]);
const amount = ma => ma >= 1 ? (ma >= 10 ? Math.round(ma) : +ma.toFixed(1)).toLocaleString(getLocale() ?? 'en') : (Math.round(ma * 1e6 / (ma < .1 ? 100 : 1000)) * (ma < .1 ? 100 : 1000)).toLocaleString(getLocale() ?? 'en');
export function formatAge(age) {
  if (!age) return '';
  const { from, to } = age, a = amount(from), b = amount(to), m = from >= 1 ? ' million' : '';
  const when = to <= 0 ? tf(`last {1}${m} years`, a) : Math.abs(from - to) < from * .02 ? tf(`{1}${m} years ago`, a) : from >= 1 && to >= 1 ? tf('{1}–{2} million years ago', a, b) : from < 1 ? tf('{1}–{2} years ago', a, b) : tf('{1} million – {2} years ago', a, b);
  return `${age.label.split(' – ').map(name => t(name)).join(' – ')} · ${when}`;
}

export const inBox = ([w, s, e, n], lat, lon) => lon >= w && lon <= e && lat >= s && lat <= n;
// East of 10.7° sheet 35 (Riva) of the 1:100,000 map calls its basalts and tuffs
// by the names of two rocks of the Adamello, far to the west: a slip in the
// digital data. ISPRA's 1:500,000 and 1:25,000 maps and sheet 36 beside it have
// Paleogene basalt, tuff and explosion breccia (checked 2026-12-29; the map's
// colours: MISNAMED in geology-tiles.js).
const MISNAMED = [10.7, 45.66, 10.955, 46.01];
// --- Sources, most detailed first. Each one: box [W, S, E, N], query URL,
// and a parser to { name, rock, age, details: [[label, text]], source, link }
// (null when the map has nothing at the point, so the next source is asked).
const ARCGIS = (base, layers, lat, lon) => `${base}/identify?geometry=${lon},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all:${layers}&tolerance=0&mapExtent=${lon - .01},${lat - .01},${lon + .01},${lat + .01}&imageDisplay=200,200,96&returnGeometry=false&f=json`;
export const SOURCES = [
  {
    id: 'ch', box: [5.9, 45.8, 10.5, 47.9],
    url: (lat, lon) => `https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometryType=esriGeometryPoint&geometry=${lon},${lat}&sr=4326&layers=all:ch.swisstopo.geologie-geocover&tolerance=0&returnGeometry=false&imageDisplay=200,200,96&mapExtent=${lon - .01},${lat - .01},${lon + .01},${lat + .01}&lang=en`,
    parse(json) {
      const a = json?.results?.[0]?.attributes;
      const name = value(a?.label) || value(a?.description_de);
      if (!name) return null;
      return {
        name, rock: rockType(a.litho_de, a.litho_fr, name, a.orig_description_de), age: parseAge(a.chrono_fr, a.chrono_de),
        details: [['Lithology', value(a.litho_de)], ['Tectonic unit', value(a.tecto_de)], ['Description', value(a.orig_description_de)], ['Age (map)', value(a.chrono_de)]],
        source: 'swisstopo GeoCover (Geological Atlas 1:25,000)', link: safeLink(a.litstrat_link_de) || safeLink(a.erl_num),
      };
    },
  },
  {
    id: 'it', box: [6.6, 35.4, 18.6, 47.1],
    url: (lat, lon) => ARCGIS('https://sinacloud.isprambiente.it/arcgisgeo/rest/services/geo/SGI_ISPRA_geologia100K/MapServer', '14,15', lat, lon),
    parse(json, lat, lon) {
      const results = json?.results || [], fine = results.find(r => r.layerId === 14)?.attributes, coarse = results.find(r => r.layerId === 15)?.attributes;
      const regional = value(coarse?.FORMATION_1);
      // The 1:500,000 map's rock and age, for refine() where the finer map has other ground.
      const wide = coarse && coarse.LITHOUNIT !== 'Lake and Ice' ? { rock: rockType(regional, coarse.LITHO1), age: parseAge(`${coarse.ETAINF} ${coarse.ETASUP}`) } : null;
      if (inBox(MISNAMED, lat, lon) && /^(granodioriti|dioriti e gabbrodioriti)$/i.test(value(fine?.NOME_FORMAZIONE) || '')) return {
        name: 'Basalti e tufi basaltici', rock: 'Basalt', age: parseAge('Paleogene'),
        details: [['Corrected', `ISPRA 1:100,000: “${value(fine.NOME_FORMAZIONE)}”`], ['Regional unit', regional]],
        source: 'ISPRA, Carta Geologica d’Italia 1:100,000', link: null,
      };
      if (value(fine?.NOME_FORMAZIONE)) {
        const name = formationName(value(fine.NOME_FORMAZIONE)), legend = restoreLetters(value(fine.LEGENDA));
        // "CALCARE DELLA MARMOLADA - Calcari … 800 m. CARNICO INFERIORE e
        // LADINICO SUPERIORE.": the name and the age are shown on their own.
        const text = legend?.replace(/^[^a-z]*?\s[-–]\s/, '').replace(/(?<=[.;]|^)\s*([^.;]*)\.?\s*$/, (all, last) => {
          const letters = last.replace(/[^\p{L}]/gu, ''), upper = last.replace(/[^\p{Lu}]/gu, '');
          return upper.length > letters.length * .6 && parseAge(last) ? '' : all;
        }).trim().replace(/^[^.;]*:$/, '') || null; // a heading of the legend alone says nothing
        return {
          name, rock: rockType(name, text, coarse?.LITHO1, regional), // Only the age printed on the sheet: the derived ETA_INFERIORE/SUPERIORE
          // fields are sometimes wrong (Mont Blanc granite "Cenozoic").
          age: parseAge(value(fine.ETA_FORMAZIONE)),
          details: [['Description', text], ['Age (map)', value(fine.ETA_FORMAZIONE)], ['Regional unit', regional]],
          source: 'ISPRA, Carta Geologica d’Italia 1:100,000', link: null, wide,
        };
      }
      if (!regional) return null;
      const ice = coarse.LITHOUNIT === 'Lake and Ice';
      return {
        name: regional, rock: ice ? 'Glacier or lake' : rockType(regional, coarse.LITHO1), age: ice ? null : parseAge(regional, `${coarse.ETAINF} ${coarse.ETASUP}`),
        details: [['Description', value(coarse.FORMAZIONE)]], source: 'ISPRA, Geological map of Italy 1:500,000', link: null,
      };
    },
  },
  {
    id: 'at', box: [9.5, 46.35, 17.2, 49.05],
    url: (lat, lon) => ARCGIS('https://gis.geosphere.at/maps/rest/services/geologie/karte_500/MapServer', '1', lat, lon),
    parse(json) {
      const a = json?.results?.[0]?.attributes, legend = value(a?.LEGTEXT_EN);
      if (!legend) return null;
      // "mainly carbonate rock; Middle Triassic - Jurassic": drop the age part.
      const cut = legend.lastIndexOf(';'), name = capital(cut > 0 && parseAge(legend.slice(cut + 1)) && !/\(/.test(legend.slice(cut)) ? legend.slice(0, cut).trim() : legend);
      return {
        name, rock: rockType(a.LITHOL_EN, legend), age: parseAge(a.ALTER_EN, a.ALTER_DE),
        details: [['Unit', value(a.ADDTEXT_EN)], ['Age (map)', value(a.ALTER_EN)]],
        source: 'GeoSphere Austria, geological map 1:500,000', link: safeLink(a.BIBLIOTHEK),
      };
    },
  },
  {
    id: 'macrostrat', box: [-180, -90, 180, 90],
    // At z12 Macrostrat answers from its detailed maps only; where it has
    // small-scale maps alone (e.g. Africa, Europe 1:5M) the answer is empty and
    // rockAt asks again at z7, as its map tiles show those only to z8.
    url: (lat, lon, z = 12) => `https://macrostrat.org/api/v2/mobile/map_query?lat=${lat}&lng=${lon}&z=${z}`,
    parse(json) {
      const SCALE = { large: 0, medium: 1, small: 2, tiny: 3 };
      const b = [...(json?.success?.data?.burwell || [])].sort((p, q) => (SCALE[p.scale] ?? 4) - (SCALE[q.scale] ?? 4))[0];
      // Some maps name no units ("" in the Africa map): their lithology then.
      const name = value(b?.name) || capital(value(b?.lith));
      if (!name) return null;
      const from = +b.b_int_age, to = +b.t_int_age, label = [value(b.b_int_name), value(b.t_int_name)].filter((x, i, all) => x && all.indexOf(x) === i).join(' – ');
      return {
        name, rock: rockType(b.lith, name) || capital(value(b.lith)), age: Number.isFinite(from) && Number.isFinite(to) && label ? { label, from, to } : parseAge(name),
        details: [['Formation', value(b.strat_name)], ['Description', value(b.descrip)], ['Notes', value(b.comments)]],
        source: `Macrostrat: ${value(b.ref?.name) || 'compiled maps'}`, link: safeLink(b.ref?.url),
      };
    },
  },
];
// ISPRA, geology 1:25,000 of the CARG project: about a third of Italy's sheets.
// Finer and newer than the 1:100,000 map, but it gives only names and ages, so
// the rock and its description come from the older map where the ages agree.
// Sometimes slow: the older map alone answers then.
export const CARG = {
  id: 'it', timeout: 3500,
  url: (lat, lon) => `https://sinacloud.isprambiente.it/arcgisgeo/rest/services/geo/SGI_ISPRA_Geologia25k/MapServer/9/query?geometry=${lon},${lat}&geometryType=esriGeometryPoint&inSR=4326&outFields=foglio,nome,siglatipo,eta_inferiore,eta_superiore&returnGeometry=false&f=json`,
  parse(json) {
    const a = json?.features?.[0]?.attributes, text = restoreLetters(value(a?.nome));
    // ("Fiumi, laghi, ghiacciai": one class for all water, it says nothing.)
    if (!text || /^area non rilevabile|non classificabil|fiumi, laghi/i.test(text)) return null;
    const name = formationName(text === text.toUpperCase() ? text.toLowerCase() : text), age = parseAge([value(a.eta_inferiore), value(a.eta_superiore)].filter(Boolean).join(' '));
    // Ground of the ice ages and later is loose, unless its name says otherwise.
    return {
      name, rock: rockType(name) || (/quaternari/i.test(a.siglatipo || '') || (age && age.from <= 2.58) ? 'Loose sediments' : null), age,
      details: [], source: 'ISPRA, Carta Geologica d’Italia 1:25,000 (CARG)', link: null,
    };
  },
};
export function refine(older, newer) {
  if (!newer) return older;
  if (!older) return newer;
  const agrees = map => map?.age && newer.age && Math.min(map.age.from, newer.age.from) > Math.max(map.age.to, newer.age.to);
  // The older map's technical text always stays. Where its name differs it may
  // be of a neighbouring or underlying formation: said to be that map's.
  return { ...newer, rock: newer.rock || (agrees(older) && older.rock) || (agrees(older.wide) && older.wide.rock) || null,
    details: older.name === newer.name ? older.details : [['1:100,000 map', older.name], ...older.details] };
}

// Automated browsers (tests) stay offline unless they ask, like the weather.
export const geologyAvailable = () => typeof navigator === 'undefined' || (navigator.onLine !== false && (navigator.webdriver !== true || !!globalThis.IMKS_GEOLOGY_ONLINE));

const cache = new Map();
const ask = async (source, lat, lon, get, timeout) => {
  if (source.id === 'it') {
    const [older, newer] = await Promise.all([askOne(source, lat, lon, get, timeout), askOne(CARG, lat, lon, get, Math.min(timeout, CARG.timeout))]);
    return refine(older, newer);
  }
  return askOne(source, lat, lon, get, timeout);
};
const askOne = async (source, lat, lon, get, timeout) => {
  try {
    const response = await get(source.url(lat, lon), { signal: AbortSignal.timeout(timeout) });
    const result = response.ok ? source.parse(await response.json(), lat, lon) : null;
    return result && { ...result, details: result.details.filter(([, text]) => text), sourceId: source.id };
  } catch { return null; }
};
// The national maps around the point are asked together (one slow service
// does not hold up the others), and the most detailed answer wins; Macrostrat
// only when none of them has the point.
export function rockAt(lat, lon, { fetch: get = globalThis.fetch, timeout = 8000 } = {}) {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (!cache.has(key)) {
    const job = (async () => {
      const [world, ...national] = [SOURCES.at(-1), ...SOURCES.slice(0, -1).filter(s => inBox(s.box, lat, lon))];
      // With the country outlines (geology-tiles.js), the country's own map
      // first: swisstopo's atlas sheets also cover parts of Italy, unmapped.
      const own = globalThis.TerraGeology?.mapAt(lat, lon).id, first = national.find(s => s.id === own);
      if (first) {
        const answer = await ask(first, lat, lon, get, timeout);
        if (answer) return answer;
        national.splice(national.indexOf(first), 1);
      }
      const answers = await Promise.all(national.map(source => ask(source, lat, lon, get, timeout)));
      return answers.find(Boolean) || await ask(world, lat, lon, get, timeout) || await ask({ ...world, url: (a, b) => world.url(a, b, 7) }, lat, lon, get, timeout);
    })();
    cache.set(key, job);
    // A failure (offline, timeouts) is not remembered.
    job.then(result => { if (!result) cache.delete(key); });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

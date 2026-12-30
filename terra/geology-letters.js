// ISPRA's 1:100,000 legends come with their accented letters and signs already
// lost: "Morene post-w�rmiani", "più" as "pi�" (1 in 5 of the 7,983 legends;
// its 1:25,000 names have "?" instead: "Unit? intrusiva"). They are put back
// here by rules and a list of words, checked against all legends of the map
// (2026-12-30). Letters of the map's own symbols, "(�2)", are left out, as they
// say nothing without the sheet; what nobody can guess becomes "?".
const LOST = '\ufffd';
// The letter lost is the one in braces. Also inside longer words, any case.
const WORDS = `w{ü}rm b{ä}nderkalk b{ü}ndner b{ö}se b{ö}hm b{ü}hl br{ö}nnimann d{ü}rrenstein d{ö}derlein g{ü}mb g{ü}nz g{ü}nteri h{ö}rnes h{ä}lleflinta m{ü}hlberg m{ü}ll m{ü}nst r{ö}meri
schafh{ä}ut schfh{ä}ult tr{ü}mpyi w{ö}hrman linn{é} boub{é} bou{é} brugui{è}re barth{é}l{é}my ch{é}tif ch{é}couri ch{â}lets br{è}che gr{è}s lustr{é}s vermicul{é}s poup{é}es fr{è}res p{é}l{é}e fr{é}ty
var{a}dega bern{i}na boub{é}e m{à}sino s{ò}ndalo g{à}ssino b{ò}vegno f{ù}cino olib{a}no vi{è}ste p{è}schici m{è}rcure latr{ò}nico verr{è}s dolc{è} ronc{à} sal{ò} verv{ò} cagn{ò} ruffr{é} cuorgn{è} mol{i}se
{à}ngolo {à}mbria {è}dolo {è}sino {À}vio {i}mprecisabil {è}nea
anf{i}b f{i}llad f{i}llit f{i}llosilic graf{i}t porf{i}r lamprof{i}r vitrof{i}r sublitograf{i}c stratigraf{i}c decalcif{i}c superf{i}c edif{i}z melaf{i}r tuf{i}t metamorf{i}t cromof{i}l delf{i}nid spongiomorf{i}d castelf{i}orentino
perm{i}co cer{i}thium dinar{i}tes dadocr{i}nus lil{i}iformis off{i}cinalis tr{i}angular{i}s tr{i}adicus reticular{i}s cerroazulens{i}s asterocycl{i}na protopener{o}plis giordanel{l}a laevigatospor{it}es w{o}rthenia rhynconell{e} northampton{i} grimsdale{i}
caff{è} altres{ì} liv{} bianch{i} per{ò} perci{ò} pu{ò} gi{à} l{à} pressocch{é} pressoch{é} perch{é} nonch{é} ch{é} perlopi{ù} perloppi{ù} pi{ù} sottost{à} s{é} d{i} p{o’}`.split(/\s+/);
const letters = '\\p{L}', escape = text => text.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
// (Words of up to six letters that end with the lost one stand alone, as "pi�".)
const RULES = WORDS.map(word => {
  const found = [...word.matchAll(/\{([^}]*)\}/g)].map(m => m[1]), form = escape(word.replace(/\{[^}]*\}/g, LOST)), alone = /^[^{]{1,8}\{[^}]*\}$/.test(word);
  return [new RegExp(alone ? `(?<![${letters}${LOST}])${form}(?![${letters}${LOST}])` : form, 'giu'), found];
});
const upper = text => /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);
export function restoreLetters(text) {
  if (!text) return text;
  // The 1:25,000 names.
  let s = text.replace(/\b(unit|serialit)\?/gi, (all, word) => word + (upper(word) ? 'À' : 'à')).replace(/\b(d|dell)\?(?=\p{L})/giu, '$1’').replace(/\bGrost\?/, 'Grostè').replace(/\bCorpol\?/, 'Corpolò');
  if (!s.includes(LOST)) return s;
  s = s.replace(/(?<=\p{L})''(?=\p{L})/gu, '’')
    // Signs: degrees and ordinals, sheets ("F.° 225"), ranges, plus or minus.
    .replace(/\b(F|Sc)(\.?) ?�(?=[\s\d])/g, '$1$2°').replace(/(?<=\d)�(?=\d)/g, '–').replace(/\bcr1�(?=[gl])/g, 'cr1–').replace(/(?<=\d|\b[IVX]+)�(?!\p{L})/gu, '°')
    .replace(/�(?= ?\d+,\d)/g, '±').replace(/(?<!\p{L})�(?= (?:cementat[ei]|ciottolose|friabili|stratificati|compatti|commiste|femiche|magnesiaco|grossolan[ei]|scure|rossastre)(?!\p{L}))/gu, '±')
    // Symbols of the map.
    .replace(/ ?[([] ?[\p{L}\d?]{0,2}�["'\p{L}\d]{0,3} ?[)\]]/gu, '').replace(/, �(?=[,)])/g, '').replace(/ �, \?(?= )/g, '').replace(/\(�, \?, /g, '(').replace(/\(�-/g, '(')
    .replace(/più � meno|pi� � meno/g, 'più o meno').replace(/� (?=NORICO)/, '– ').replace(/� (?=conglomerati|foglie|da Halobia)/, 'e ').replace(/� (?=contatto)/, 'a ').replace(/Pi�(?= di )/, 'Piè');
  for (const [rule, found] of RULES) if (s.includes(LOST)) s = s.replace(rule, all => { let i = 0; const big = upper(all) && all.length > 2; return all.replace(/�/g, () => { const letter = found[i++]; return big || (all[0] === LOST && /^�\p{Lu}/u.test(all)) ? letter.toUpperCase() : letter; }); });
  return s.replace(/(?<=\p{L}t)�(?!\p{L})/gu, 'à').replace(/(?<=\p{Lu}T)�(?!\p{L})/gu, 'À')
    .replace(/(?<=^|[\s)";,(])�(?=\s)/g, (all, at, whole) => /(^|[.:]|\.\s)\s*$/.test(whole.slice(0, at)) ? 'È' : 'è').replaceAll(LOST, '?');
}

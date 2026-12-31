// The rock guide (terra/rock-guide.js, rock-pictures.js): a text in every
// language and a credited picture for every rock type geology.js can answer.
// Run with: node tests/terra-guide.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ROCK_TEXTS, rockText, pictureName, formationArticle } from '../terra/rock-guide.js';
import { ROCK_PICTURES } from '../terra/rock-pictures.js';
import { parseAge } from '../terra/geology.js';
import { TIME, UNITS, RANKS, articleLink, unitOf, closestUnit, unitsAt } from '../terra/time-scale.js';
import { timeText } from '../terra/time-texts.js';
import { GROUPS, TEXTURES, MINERALS, CELLS, LATTICES, SYSTEMS, OXIDES, ROCKS, SILICA, SCHEMES, latticeName, schemeOf, rhombohedral } from '../terra/rock-book.js';

const source = readFileSync(new URL('../terra/geology.js', import.meta.url), 'utf8');
const rocks = [...source.slice(source.indexOf('const ROCKS = ['), source.indexOf('export function rockType')).matchAll(/^ {2}\['([^']+)', \//gm)].map(m => m[1]);
assert.ok(rocks.length > 40);
for (const rock of rocks) {
  assert.equal(ROCK_TEXTS[rock]?.length, 5, `text: ${rock}`);
  assert.equal(new Set(ROCK_TEXTS[rock]).size, 5, `five different texts: ${rock}`);
  const p = ROCK_PICTURES[pictureName(rock)];
  assert.ok(p, `picture: ${rock}`);
  assert.ok(p.author && p.licence && p.width > 0 && p.height > 0, rock);
  assert.match(p.page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
  assert.match(p.licence, /^(CC0|CC BY|CC BY-SA|Public domain)( \d\.\d)?( \w+)?$/, `${rock}: ${p.licence}`);
}
for (const rock of Object.keys(ROCK_TEXTS)) assert.ok(rocks.includes(rock), `unknown rock: ${rock}`);
const files = readdirSync(new URL('../terra/rocks/', import.meta.url)).sort();
assert.deepEqual(Object.values(ROCK_PICTURES).map(p => p.file).sort(), files, 'every picture is there and used');
{ // Kept offline with the app: the names listed in the service worker.
  const worker = readFileSync(new URL('../terra/sw.js', import.meta.url), 'utf8'), kept = folder => new RegExp(`\\.\\.\\.'([^']+)'\\.split\\(' '\\)\\.map\\(name => \`${folder}/\\$\\{name\\}(\\.\\w+)`).exec(worker);
  for (const folder of ['rocks', 'crystals']) { const [, names, type] = kept(folder); assert.deepEqual(names.split(' ').map(name => name + type).sort(), readdirSync(new URL(`../terra/${folder}/`, import.meta.url)).sort(), folder); }
}

assert.match(rockText('Dolomite', 'it'), /magnesio/); assert.match(rockText('Dolomite', 'xx'), /magnesium/); assert.equal(rockText(null), null); assert.equal(rockText('Glacier or lake'), null);
const time = (name, language) => { const unit = unitOf(parseAge(name)); return unit && [unit.id, Object.values(timeText(unit, language)).join(' ')]; };
assert.equal(time('norico')[0], 'Triassic'); assert.match(time('norico')[1], /Pangaea/); assert.match(time('Olocene')[1], /ice ages/); assert.equal(time('carnico inferiore e ladinico superiore')[0], 'Triassic');
assert.equal(closestUnit(parseAge('norico')).id, 'Upper Triassic'); assert.equal(closestUnit(parseAge('mesozoico')).id, 'Mesozoic');
assert.equal(time('mesozoico')[0], 'Mesozoic', 'a long time: its era'); assert.equal(unitOf(null), null);

// --- The time scale: every part inside its whole, one after the other, named in five languages.
const nested = (units, from, to) => { assert.equal(units[0].to, to); assert.equal(units.at(-1).from, from); units.forEach((u, i) => { assert.ok(u.from > u.to, u.id); if (i) assert.equal(u.to, units[i - 1].from, u.id); if (u.parts.length) nested(u.parts, u.from, u.to); }); };
nested(TIME, TIME.at(-1).from, 0);
for (const u of UNITS) {
  assert.equal(u.names.length, 5, u.id); assert.ok(RANKS[u.rank]); assert.match(u.color, /^#[0-9a-f]{6}$/i);
  for (const language of ['en', 'it', 'fr', 'de', 'es']) { const said = timeText(u, language); assert.ok(said.short && said.more, `${u.id} ${language}`); assert.match(articleLink(u, language), /^https:\/\/(en|it|fr|de|es)\.wikipedia\.org\/wiki\/\S+$/); }
}
assert.deepEqual(unitsAt(parseAge('norico')).map(u => u.id).sort(), ['Mesozoic', 'Norian', 'Phanerozoic', 'Triassic', 'Upper Triassic']);
// A long age takes in every unit within it, however short, and none beside it.
for (const [name, id] of [['paleozoico', 'Paleozoic'], ['mesozoico', 'Mesozoic'], ['cenozoico', 'Cenozoic']]) {
  const era = UNITS.find(u => u.id === id), within = u => u && (u === era || within(u.parent));
  assert.deepEqual(unitsAt(parseAge(name)).map(u => u.id), UNITS.filter(u => u.id === 'Phanerozoic' || within(u)).map(u => u.id), name);
}
// No sentence is said of two units (an age has its epoch's text).
for (const language of ['en', 'it', 'fr', 'de', 'es']) {
  const seen = new Map();
  for (const u of UNITS.filter(u => u.rank !== 'age')) for (const sentence of Object.values(timeText(u, language)).join(' ').split(/(?<=\.) /)) if (sentence.length > 25) { assert.ok(!seen.has(sentence), `${language}: ${u.id} and ${seen.get(sentence)}: ${sentence}`); seen.set(sentence, u.id); }
}
// The chart's own colours and dates (version 2026-06), a few of each rank, and
// the same dates as the rock lookup's.
const unit = id => UNITS.find(u => u.id === id);
for (const [id, color, from, to] of [['Phanerozoic', '#9ad9dd', 538.8, 0], ['Mesozoic', '#67c5ca', 251.902, 66], ['Triassic', '#812b92', 251.902, 201.4], ['Cretaceous', '#7fc64e', 143.1, 66], ['Holocene', '#feebd2', .0117, 0], ['Pennsylvanian', '#7ebcc6', 323.4, 298.9], ['Oligocene', '#fec07a', 33.9, 23.04], ['Norian', '#d6aad3', 227.3, 205.7]]) assert.deepEqual([unit(id).color, unit(id).from, unit(id).to], [color, from, to], id);
for (const u of UNITS.filter(u => ['age', 'period', 'era'].includes(u.rank) && !/Stage|Pleistocene/.test(u.id))) { const age = parseAge(u.id); if (age?.label === u.id) assert.deepEqual([age.from, age.to], [u.from, u.to], `geology.js: ${u.id}`); }

// --- The rock book: every rock described, every name used in it known.
for (const rock of rocks.filter(r => ROCK_TEXTS[r])) assert.ok(ROCKS[rock], `book: ${rock}`);
for (const [rock, r] of Object.entries(ROCKS)) {
  assert.ok(GROUPS[r.g], rock); if (r.t) assert.ok(TEXTURES[r.t], rock);
  for (const id of [...r.m || [], ...r.x || []]) assert.ok(MINERALS[id], `${rock}: ${id}`);
  if (r.ox) { assert.equal(r.ox.length, OXIDES.length, rock); const sum = r.ox.reduce((a, b) => a + b); assert.ok(sum > 85 && sum <= 102, `${rock}: ${sum} %`); assert.ok(SILICA.some(([least]) => r.ox[0] >= least)); }
}
for (const [id, m] of Object.entries(MINERALS)) { assert.ok(SYSTEMS[m.system], id); assert.equal(m.names.length, 5); assert.equal(m.look.length, 5); }
// Every crystal has a cell that obeys its system.
const right = { cubic: (a, b, c, al, be, ga) => a === b && b === c && [al, be, ga].every(v => v === 90), hexagonal: (a, b, c, al, be, ga) => a === b && al === 90 && be === 90 && ga === 120, orthorhombic: (a, b, c, al, be, ga) => [al, be, ga].every(v => v === 90), monoclinic: (a, b, c, al, be, ga) => al === 90 && be !== 90 && ga === 90, triclinic: (a, b, c, al, be, ga) => be !== 90 && ga !== 90 };
right.trigonal = right.hexagonal; right.tetragonal = (a, b, c, ...angles) => a === b && b !== c && angles.every(v => v === 90);
for (const [id, m] of Object.entries(MINERALS)) {
  if (m.system === 'amorphous') { assert.equal(CELLS[id], undefined); continue; }
  const [lattice, ...cell] = CELLS[id]; assert.ok(right[m.system](...cell), `${id}: ${m.system}`); assert.ok(lattice !== 'R' || m.system === 'trigonal');
assert.ok(LATTICES[lattice] && SCHEMES[schemeOf(id)], `${id}: drawing`);
}
assert.equal(latticeName('magnetite'), 'Face-centred cubic'); assert.equal(latticeName('garnet', 1), 'Cubico a corpo centrato'); assert.equal(latticeName('calcite', 3), 'Trigonal rhomboedrisch');

for (const [scheme, d] of Object.entries(SCHEMES)) { assert.ok(Object.keys(CELLS).some(id => schemeOf(id) === scheme), scheme); assert.match(readFileSync(new URL(`../terra/crystals/${d.file}`, import.meta.url), 'utf8'), /<svg[\s\S]*<\/svg>/); assert.match(d.page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/); assert.ok(d.author); }
assert.deepEqual(readdirSync(new URL('../terra/crystals/', import.meta.url)).sort(), Object.values(SCHEMES).map(d => d.file).sort());
// The 14 Bravais lattices, and the larger cell of the triclinic one.
assert.deepEqual(Object.keys(SCHEMES).sort(), ['cubic P', 'cubic I', 'cubic F', 'tetragonal P', 'tetragonal I', 'orthorhombic P', 'orthorhombic C', 'orthorhombic I', 'orthorhombic F', 'hexagonal P', 'trigonal R', 'monoclinic P', 'monoclinic C', 'triclinic P', 'triclinic C'].sort());
{ const [a, alpha] = rhombohedral(CELLS.calcite); assert.ok(Math.abs(a - 6.375) < .01 && Math.abs(alpha - 46.1) < .1, 'calcite as in the handbooks'); }

// --- The Earth in the past: a map for every unit that has one, names in five
// languages inside it, and known positions (the GPlates service's own answers).
const { PALEO_TIMES, PLACES, WIDTH, HEIGHT, paleoTime, project, unprojectFlat, readPlates, positionAt, namesAt } = await import('../terra/paleo.js');
const { PALEO_NAMES } = await import('../terra/paleo-maps.js');
assert.deepEqual(readdirSync(new URL('../terra/paleo/', import.meta.url)).filter(f => f.endsWith('.webp')).map(f => parseInt(f)).sort((a, b) => a - b), PALEO_TIMES);
// (The larger ones, for zooming, too.)
assert.deepEqual(readdirSync(new URL('../terra/paleo/large/', import.meta.url)).filter(f => f.endsWith('.webp')).map(f => parseInt(f)).sort((a, b) => a - b), PALEO_TIMES);
{
  const { ORDER, MOST, unitsThen, settle, zoomed, turned, closerTo, radiusOf } = await import('../terra/paleo-view.js');
  assert.equal(ORDER[0], 1700); assert.equal(ORDER.at(-1), 0);
  for (const time of ORDER) assert.deepEqual(unitsThen(time).slice(0, 2).map(u => u.rank), ['era', 'period'], `${time}`);
  assert.deepEqual(unitsThen(215).map(u => u.id), ['Mesozoic', 'Triassic', 'Upper Triassic']); assert.equal(unitsThen(0)[1].id, 'Quaternary');
  // On a phone the whole map is in the middle; zoomed, a point stays under the finger and no edge comes inside.
  const all = settle({ k: 1, x: 50, y: 50 }, 390, 600); assert.deepEqual(all, { k: 1, x: 0, y: 202.5, w: 390, h: 195 });
  const near = zoomed(all, 4, 200, 300, 390, 600); assert.ok(Math.abs((200 - near.x) / near.w - 200 / 390) < 1e-9 && Math.abs((300 - near.y) / near.h - .5) < 1e-9);
  const far = settle({ ...near, x: 1e4, y: -1e4 }, 390, 600); assert.equal(far.x, 0); assert.equal(far.y, 600 - far.h);
  // The globe: a drag to the right turns it west, over the poles it stops; zoomed around a point, its place stays there.
  const { projector, unproject } = await import('../js/orthographic.js');
  const ball = { k: 1, lat: 20, lon: 170 }, R = radiusOf(1, 390, 600); assert.ok(turned(ball, 50, 0, R).lon < 170); assert.ok(turned(ball, -50, 0, R).lon < -160, 'past 180°'); assert.equal(turned(ball, 0, 1e4, R).lat, 90);
  const bigger = closerTo(ball, 3, 250, 220, 390, 600), was = unproject({ lat0: 20, lon0: 170, s: R }, 390, 600, 250, 220), now = projector({ lat0: bigger.lat, lon0: bigger.lon, s: 3 * R }, 390, 600)(was); assert.ok(bigger.k === 3 && Math.hypot(now[0] - 250, now[1] - 220) < 1, `${now}`);
  assert.equal(zoomed(near, 100, 0, 0, 390, 600).k, MOST); assert.deepEqual(zoomed(near, .01, 10, 10, 390, 600), all);
}
for (const u of UNITS) { const time = paleoTime(u); if (time === null) assert.ok(u.rank === 'eon' || u.from > 1801, u.id); else assert.ok(Math.abs(time - (u.from + u.to) / 2) <= 12, `${u.id}: ${time}`); }
for (const time of PALEO_TIMES) for (const { name, x, y } of namesAt(time, 1)) assert.ok(name && x > 0 && x < WIDTH && y > 0 && y < HEIGHT, `${time}: ${name}`);
for (const list of Object.values(PLACES)) assert.equal(list.length, 5);
assert.ok(namesAt(250, 1).some(n => n.name === 'Pangea')); assert.ok(namesAt(150, 0).some(n => n.name === 'Gondwana'));
assert.ok(new Set(Object.values(PALEO_NAMES).flat().map(n => n[0])).size > 20);
{
  const file = readFileSync(new URL('../terra/paleo/plates.bin', import.meta.url)), plates = readPlates(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const near = (at, lat, lon, what) => assert.ok(at && Math.abs(at[0] - lat) < .05 && Math.abs(at[1] - lon) < .05, `${what}: ${at}`);
  near(positionAt(plates, 46.62, 12.3, 220), 24.398, 15.846, 'Tre Cime, Triassic'); near(positionAt(plates, 45, -100, 450), -13.304, -63.96, 'Dakota, Ordovician'); near(positionAt(plates, 45, -100, 680), -6.426, 132.122, 'Dakota, Cryogenian');
  assert.deepEqual(positionAt(plates, 46, 12, 0), [46, 12]); assert.equal(positionAt(plates, 64, -19.7, 60), null, 'Iceland was not there'); assert.equal(positionAt(plates, 46.62, 12.3, 580), null);
  for (const [lat, lon] of [[0, 0], [46.6, 12.3], [-33, 151], [-88, 170], [72, -179]]) { const back = unprojectFlat(...project(lat, lon)); assert.ok(Math.abs(back[0] - lat) < 1e-4 && Math.abs(back[1] - lon) < 1e-3, `${lat}, ${lon}: ${back}`); }
  assert.deepEqual(project(0, 0), [360, 180]); assert.deepEqual(project(90, 0).map(Math.round), [360, 0]);
}

const pages = list => async () => ({ ok: true, json: async () => ({ query: { pages: Object.fromEntries(list.map((p, i) => [i, p])) } }) });
const rock = { name: 'Dolomia principale', sourceId: 'it' };
assert.equal(await formationArticle(rock, pages([{ title: 'Dolomia Principale', extract: 'successione di sedimenti' }])), 'https://it.wikipedia.org/wiki/Dolomia_Principale');
assert.equal(await formationArticle(rock, pages([{ title: 'Storia della Dolomia Principale', extract: 'rocce' }])), null, 'only the same name');
assert.equal(await formationArticle(rock, pages([{ title: 'Dolomia Principale', extract: 'un film' }])), null, 'only about rocks');
const never = async () => { throw new Error('asked'); };
assert.equal(await formationArticle({ name: 'Corniola', sourceId: 'it' }, never), null); assert.equal(await formationArticle({ name: 'Mainly carbonate rock', sourceId: 'at' }, never), null);
assert.match(await formationArticle({ name: 'Seewen Fm.', sourceId: 'ch' }, pages([{ title: 'Seewen-Formation', extract: 'Gesteinsformation' }])), /Seewen-Formation$/);
console.log('terra-guide: ok');

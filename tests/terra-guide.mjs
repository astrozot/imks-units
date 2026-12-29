// The rock guide (terra/rock-guide.js, rock-pictures.js): a text in every
// language and a credited picture for every rock type geology.js can answer.
// Run with: node tests/terra-guide.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ROCK_TEXTS, AGE_TEXTS, rockText, timeText, pictureName, formationArticle } from '../terra/rock-guide.js';
import { ROCK_PICTURES } from '../terra/rock-pictures.js';
import { parseAge } from '../terra/geology.js';
import { TIME, UNITS, RANKS, articleLink, unitOf, unitsAt } from '../terra/time-scale.js';
import { GROUPS, TEXTURES, MINERALS, SYSTEMS, OXIDES, ROCKS, SILICA, cellLines } from '../terra/rock-book.js';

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
for (const [, , texts] of AGE_TEXTS) assert.equal(texts.length, 5);
for (let i = 1; i < AGE_TEXTS.length; i++) assert.equal(AGE_TEXTS[i][1], AGE_TEXTS[i - 1][0], 'periods follow each other');

assert.match(rockText('Dolomite', 'it'), /magnesio/); assert.match(rockText('Dolomite', 'xx'), /magnesium/); assert.equal(rockText(null), null); assert.equal(rockText('Glacier or lake'), null);
const time = (name, language) => { const unit = unitOf(parseAge(name)); return unit && [unit.id, timeText(unit, language)]; };
assert.equal(time('norico')[0], 'Triassic'); assert.match(time('norico')[1], /Pangaea/); assert.match(time('Olocene')[1], /ice ages/); assert.match(time('carnico inferiore e ladinico superiore', 'it')[1], /Pangea/);
assert.equal(time('mesozoico')[0], 'Mesozoic', 'a long time: its era'); assert.equal(unitOf(null), null);

// --- The time scale: every part inside its whole, one after the other, named in five languages.
const nested = (units, from, to) => { assert.equal(units[0].to, to); assert.equal(units.at(-1).from, from); units.forEach((u, i) => { assert.ok(u.from > u.to, u.id); if (i) assert.equal(u.to, units[i - 1].from, u.id); if (u.parts.length) nested(u.parts, u.from, u.to); }); };
nested(TIME, TIME.at(-1).from, 0);
for (const u of UNITS) {
  assert.equal(u.names.length, 5, u.id); assert.ok(RANKS[u.rank]); assert.match(u.color, /^#[0-9a-f]{6}$/i);
  for (const language of ['en', 'it', 'fr', 'de', 'es']) { assert.ok(timeText(u, language), `${u.id} ${language}`); assert.match(articleLink(u, language), /^https:\/\/(en|it|fr|de|es)\.wikipedia\.org\/wiki\/\S+$/); }
}
assert.deepEqual(unitsAt(parseAge('norico')).map(u => u.id).sort(), ['Upper Triassic', 'Mesozoic', 'Phanerozoic', 'Triassic'].sort());

// --- The rock book: every rock described, every name used in it known.
for (const rock of rocks.filter(r => ROCK_TEXTS[r])) assert.ok(ROCKS[rock], `book: ${rock}`);
for (const [rock, r] of Object.entries(ROCKS)) {
  assert.ok(GROUPS[r.g], rock); if (r.t) assert.ok(TEXTURES[r.t], rock);
  for (const id of [...r.m || [], ...r.x || []]) assert.ok(MINERALS[id], `${rock}: ${id}`);
  if (r.ox) { assert.equal(r.ox.length, OXIDES.length, rock); const sum = r.ox.reduce((a, b) => a + b); assert.ok(sum > 85 && sum <= 102, `${rock}: ${sum} %`); assert.ok(SILICA.some(([least]) => r.ox[0] >= least)); }
}
for (const [id, m] of Object.entries(MINERALS)) { assert.ok(SYSTEMS[m.system], id); assert.equal(m.names.length, 5); assert.equal(m.look.length, 5); }
for (const [id, s] of Object.entries(SYSTEMS)) if (id !== 'amorphous') assert.ok(cellLines(s).flat().slice(0, 4).every(Number.isFinite), id);

const pages = list => async () => ({ ok: true, json: async () => ({ query: { pages: Object.fromEntries(list.map((p, i) => [i, p])) } }) });
const rock = { name: 'Dolomia principale', sourceId: 'it' };
assert.equal(await formationArticle(rock, pages([{ title: 'Dolomia Principale', extract: 'successione di sedimenti' }])), 'https://it.wikipedia.org/wiki/Dolomia_Principale');
assert.equal(await formationArticle(rock, pages([{ title: 'Storia della Dolomia Principale', extract: 'rocce' }])), null, 'only the same name');
assert.equal(await formationArticle(rock, pages([{ title: 'Dolomia Principale', extract: 'un film' }])), null, 'only about rocks');
const never = async () => { throw new Error('asked'); };
assert.equal(await formationArticle({ name: 'Corniola', sourceId: 'it' }, never), null); assert.equal(await formationArticle({ name: 'Mainly carbonate rock', sourceId: 'at' }, never), null);
assert.match(await formationArticle({ name: 'Seewen Fm.', sourceId: 'ch' }, pages([{ title: 'Seewen-Formation', extract: 'Gesteinsformation' }])), /Seewen-Formation$/);
console.log('terra-guide: ok');

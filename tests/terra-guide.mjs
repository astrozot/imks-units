// The rock guide (terra/rock-guide.js, rock-pictures.js): a text in every
// language and a credited picture for every rock type geology.js can answer.
// Run with: node tests/terra-guide.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ROCK_TEXTS, AGE_TEXTS, rockText, ageText, pictureName, formationArticle } from '../terra/rock-guide.js';
import { ROCK_PICTURES } from '../terra/rock-pictures.js';
import { parseAge } from '../terra/geology.js';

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
assert.match(ageText(parseAge('norico')), /Pangaea/); assert.match(ageText(parseAge('Olocene')), /ice ages/); assert.match(ageText(parseAge('carnico inferiore e ladinico superiore'), 'it'), /Pangea/);
assert.equal(ageText(parseAge('mesozoico')), null, 'too long a time for one sentence'); assert.equal(ageText(null), null);

const pages = list => async () => ({ ok: true, json: async () => ({ query: { pages: Object.fromEntries(list.map((p, i) => [i, p])) } }) });
const rock = { name: 'Dolomia principale', sourceId: 'it' };
assert.equal(await formationArticle(rock, pages([{ title: 'Dolomia Principale', extract: 'successione di sedimenti' }])), 'https://it.wikipedia.org/wiki/Dolomia_Principale');
assert.equal(await formationArticle(rock, pages([{ title: 'Storia della Dolomia Principale', extract: 'rocce' }])), null, 'only the same name');
assert.equal(await formationArticle(rock, pages([{ title: 'Dolomia Principale', extract: 'un film' }])), null, 'only about rocks');
const never = async () => { throw new Error('asked'); };
assert.equal(await formationArticle({ name: 'Corniola', sourceId: 'it' }, never), null); assert.equal(await formationArticle({ name: 'Mainly carbonate rock', sourceId: 'at' }, never), null);
assert.match(await formationArticle({ name: 'Seewen Fm.', sourceId: 'ch' }, pages([{ title: 'Seewen-Formation', extract: 'Gesteinsformation' }])), /Seewen-Formation$/);
console.log('terra-guide: ok');

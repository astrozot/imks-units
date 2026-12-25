// The bright comets (js/comets.js), with lines of the Minor Planet Center's
// file of 25 December 2026: reading, the choice, magnitudes, the sky.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseComets, followed, cometFinder, isBright } from '../js/comets.js';
import { setComets, setMinorBodies, skyFrame, createSkyAnimator, findObject, skyObjectAt, objectDetails, DEFAULT_LAYERS } from '../js/coelum.js';
import { magnitude } from '../js/astro.js';
import { tonight, tonightCandidates, rankTonight, firstRows } from '../js/tonight.js';
import { almanacNight, tonightRow } from '../js/almanac.js';
import { fetchObject } from '../js/lookup.js';

const text = fs.readFileSync(new URL('fixtures/comets.txt', import.meta.url), 'utf8'), list = parseComets(text);
const at = (date) => Date.parse(`${date}T18:00Z`) / 1000, named = (start) => list.find((c) => c.name.startsWith(start)), place = [45.5, 9.2, 120];
assert.ok(list.length >= 12 && list.every((c) => c.name && c.orbits[0].every(Number.isFinite)), 'the line without a name is left out');
assert.deepEqual(named('C/2023 A3').designations, ['C/2023 A3 (Tsuchinshan-ATLAS)', 'C/2023 A3', 'Tsuchinshan-ATLAS']);
assert.ok(named('2P/').designations.includes('Encke') && named('2P/').designations.includes('2P'));
assert.deepEqual(parseComets('<html>an error page</html>'), []);
// Lost comets and pieces of a listed one are not followed
const kept = followed(list).map((c) => c.name);
assert.ok(!kept.some((n) => /^3D|^96P-B/.test(n)) && kept.includes('96P/Machholz') && kept.includes('C/1947 X1-B (Southern comet)'), kept.join(', '));
// Magnitudes: seen at 4 to 5 (12P, April 2024); BAA's 5 for Encke in late January
assert.ok(Math.abs(magnitude(named('12P/'), at('2024-04-15')) - 4.5) < 0.7);
assert.ok(Math.abs(magnitude(named('2P/'), at('2027-01-31')) - 5) < 0.7, 'Encke as the BAA expects it');
// The finder against all the comets at every date
const find = cometFinder(list);
for (let t = at('2024-01-01'); t < at('2031-01-01'); t += 11 * 86400) {
  const near = new Set(find(t).map((c) => c.name));
  for (const c of followed(list)) if (magnitude(c, t) <= 10.5) assert.ok(near.has(c.name) || c.name.startsWith('C/1947'), `${c.name} at ${new Date(t * 1000).toISOString()}`);
}
assert.equal(find(at('1950-01-01')).length, 0, 'nothing far from the dates of the orbits');
assert.ok(isBright(5, 40) && !isBright(5, 4) && isBright(-1, 4) && !isBright(9, 90));
// The sky: Encke joins by itself, and goes when faint
setComets(list);
const frame = skyFrame(at('2027-01-28'), place), encke = findObject(frame, '2P/Encke');
assert.ok(encke.bright && encke.body === 'comet' && !findObject(frame, '67P/Churyumov-Gerasimenko'));
assert.ok(Number.isFinite(skyObjectAt(encke, frame.t + 3600, place).alt), 'followed in time');
assert.match(objectDetails(encke, frame), /about \d\.\d \(forecast/);
assert.ok(!findObject(skyFrame(at('2028-01-28'), place), '2P/Encke'));
const conjunction = findObject(skyFrame(at('2027-02-10'), place), '2P/Encke');
assert.ok(conjunction && !conjunction.bright, 'in the glare of the Sun');
const moving = createSkyAnimator(frame.t, place, DEFAULT_LAYERS, 60)(frame.t + 600);
assert.ok(moving.bodies.some((o) => o.name === '2P/Encke' && o.bright), 'in playback');
// One looked up before takes the present orbit and magnitude, once
setMinorBodies([{ ...named('2P/'), M1: 14.7, K: 10 }]);
const again = skyFrame(frame.t, place).bodies.filter((o) => o.name === '2P/Encke');
assert.equal(again.length, 1); assert.ok(Math.abs(again[0].mag - encke.mag) < 1e-9);
setMinorBodies([]);
// Tonight: in binoculars' list in late January, with a rounded magnitude
assert.ok(tonightCandidates(frame).some((c) => c.kind === 'comet'));
const night = await tonight(...almanacNight(at('2027-01-25'), 'Europe/Rome'), place, null, { pause: async () => {} });
const ranked = rankTonight(night.candidates, 'binoculars'), row = ranked.find((c) => c.kind === 'comet');
assert.equal(row?.o.name, '2P/Encke'); assert.match(tonightRow(row, 'Europe/Rome'), /comet · magnitude about \d\.\d/);
const first = firstRows(ranked, 8);
assert.ok(ranked.indexOf(row) >= 8 && first.length === 8 && first[7] === row && first[0] === ranked[0], 'a bright comet is on the first page');
assert.deepEqual(firstRows(ranked.filter((c) => c !== row), 8), ranked.slice(0, 8));
const moonlit = await tonight(...almanacNight(at('2027-01-20'), 'Europe/Rome'), place, null, { pause: async () => {} });
assert.ok(rankTonight(moonlit.candidates, 'telescope').some((c) => c.kind === 'comet') && !rankTonight(moonlit.candidates, 'binoculars').some((c) => c.kind === 'comet'), 'the Moon drowns it in binoculars');
assert.ok(!rankTonight(night.candidates, 'eye').some((c) => c.kind === 'comet'));
// The calculator's search reads the same list
globalThis.fetch = async () => new Response(text);
const [[, found]] = await fetchObject('2P');
assert.equal(found.name, '2P/Encke'); assert.equal(found.M1, 11.5); assert.equal(found.designations, undefined);
await assert.rejects(fetchObject('C/2030 Z9'), /No comet/);
console.log('Comets: file, choice, magnitudes, sky, playback, Tonight and search passed');

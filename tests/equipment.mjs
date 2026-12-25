// The saved equipment (js/equipment.js)
import assert from 'node:assert/strict';
import { equipmentList, pieceSettings, inUse, piecesFor, pieceNow, suggestedName, withPiece, switchable, nextPiece, equipmentMarkup, typesFor } from '../js/equipment.js';
import { framingSettings, framingText } from '../js/framing.js';

const list = equipmentList([
  { type: 'telescope', name: ' C8  ', focal: 2032 }, { type: 'telescope', name: 'ED80', focal: 600 }, { type: 'telescope', name: 'Wide lens', focal: 24 },
  { type: 'eyepiece', name: 'Plössl 10', focal: 10, apparent: 50 }, { type: 'eyepiece', name: 'Nagler 31', focal: 31, apparent: 82 }, { type: 'eyepiece', name: 'Zoom <8>', focal: 8, apparent: 60 },
  { type: 'barlow', name: 'Barlow 2×', factor: 2 }, { type: 'barlow', name: 'Reducer', factor: 0.63 }, { type: 'binoculars', name: '10×50', field: 6.5 },
  { type: 'camera', name: 'ASI533', sensor: 'IMX533', width: 11.31, height: 11.31 }, { type: 'camera', name: 'Odd', sensor: 'APS-C', width: 20, height: 10 },
  { type: 'eyepiece', name: 'nagler 31', focal: 31, apparent: 80 }, // the same name: the last counts
  { type: 'eyepiece', name: 'No field', focal: 20 }, { type: 'telescope', name: '', focal: 500 }, { type: 'telescope', name: 'Text', focal: '500' }, { type: 'toString', name: 'x' }, null, 7,
]);
assert.equal(list.length, 11);
const named = (name) => list.find((p) => p.name === name), names = (pieces) => pieces.map((p) => p.name);
assert.equal(named('nagler 31').apparent, 80); assert.ok(named('C8')); assert.equal(named('Odd').sensor, 'custom');
assert.deepEqual(names(piecesFor(list, 'eyepiece', 'eyepiece')), ['nagler 31', 'Plössl 10', 'Zoom <8>'], 'low powers first');
assert.deepEqual(names(piecesFor(list, 'telescope', 'eyepiece')), ['ED80', 'C8'], 'a wide lens is no telescope');
assert.deepEqual(names(piecesFor(list, 'telescope', 'camera')), ['Wide lens', 'ED80', 'C8']);
assert.equal(equipmentList(list).length, 11); assert.deepEqual(equipmentList(JSON.parse(JSON.stringify(list))), list); assert.deepEqual(equipmentList('no'), []);
assert.equal(equipmentList(Array.from({ length: 200 }, (_, i) => ({ type: 'telescope', name: `T${i}`, focal: 100 + i }))).length, 80);
// Combined: each piece changes only its own settings
let s = framingSettings();
for (const name of ['C8', 'nagler 31']) s = withPiece(named(name), s);
assert.equal(framingText(s), '31 mm · 66× · 1.22°'); assert.ok(inUse(named('C8'), s) && inUse(named('nagler 31'), s) && !inUse(named('ED80'), s));
s = withPiece(named('Barlow 2×'), s); assert.equal(s.barlow, 2); assert.equal(s.reducer, 1);
s = withPiece(named('Reducer'), s); assert.equal(s.barlow, 0.63);
s = withPiece(named('Reducer'), s); assert.equal(s.barlow, 1, 'a second tap takes it off');
let c = withPiece(named('ASI533'), withPiece(named('ED80'), framingSettings({ kind: 'camera', barlow: 2 })));
assert.equal(framingText(c), '600 mm · 1.08° × 1.08°');
c = withPiece(named('Reducer'), c); assert.equal(c.reducer, 0.63); c = withPiece(named('Reducer'), c); assert.equal(c.reducer, 1); assert.equal(c.barlow, 2, 'the eyepiece’s Barlow stays');
assert.equal(withPiece(named('Odd'), c).width, 20);
assert.equal(pieceSettings(named('10×50'), 'camera'), null);
assert.ok(inUse(named('10×50'), framingSettings({ kind: 'binoculars' })));
// Saving what is set, with a name offered
for (const kind of ['eyepiece', 'binoculars', 'camera']) for (const type of typesFor(kind)) {
  const now = framingSettings({ kind }), p = pieceNow(now, type, suggestedName(now, type));
  assert.ok(p.name && inUse(p, now), `${kind}: ${type}`); assert.deepEqual(equipmentList([p]), [p]);
}
assert.equal(suggestedName(framingSettings(), 'eyepiece'), '25 mm 50°'); assert.equal(pieceNow(s, 'camera', 'x'), null); assert.equal(pieceNow(s, 'eyepiece', '  '), null);
// The switch over the sky
assert.deepEqual(names(switchable(list, s)), ['nagler 31', 'Plössl 10', 'Zoom <8>']);
assert.equal(nextPiece(switchable(list, s), s, 1).name, 'Plössl 10'); assert.equal(nextPiece(switchable(list, s), s, -1).name, 'Zoom <8>');
assert.equal(nextPiece(switchable(list, s), framingSettings({ eyepiece: 17 }), 1).name, 'nagler 31');
assert.deepEqual(names(switchable([named('ED80'), named('ASI533'), named('Odd')], c)).sort(), ['ASI533', 'Odd']);
assert.deepEqual(switchable([named('10×50')], framingSettings({ kind: 'binoculars' })), []);
// Names are text, not markup
const html = equipmentMarkup(list, s);
assert.ok(html.includes('Zoom &lt;8&gt;') && !html.includes('<8>')); assert.equal((html.match(/aria-pressed="true"/g) || []).length, 2);
assert.ok(!/data-equipment="add"/.test(html)); assert.match(equipmentMarkup([], framingSettings()), /data-equipment="add" data-type="telescope"/);
assert.match(equipmentMarkup(list, s, { removing: true }), /aria-label="Remove C8"/);
console.log('Equipment: list, combinations, Barlows, saving, switching and markup passed');

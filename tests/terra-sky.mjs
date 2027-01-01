// The panorama's sky while time plays: the stars move evenly, by as much in
// every frame, and a clock that runs by itself moves them once a minute.
// node tests/terra-sky.mjs
import assert from 'node:assert/strict';
globalThis.document ??= { createElement: () => ({}) };
const { createSky } = await import('../terra/sky.js');
const sky = createSky(), start = Date.UTC(2027, 0, 2, 20), place = [46, 7.7];
const turns = (every, options) => {
  const seen = [];
  for (let i = 0; i < 20; i++) seen.push(Math.atan2(...[0, 1].map(k => sky.update(new Date(start + i * every), place, 1600, null, null, null, options).M[k])));
  return seen.slice(1).map((v, i) => Math.abs(Math.atan2(Math.sin(v - seen[i]), Math.cos(v - seen[i]))) * 180 / Math.PI);
};
// A frame of Aer's play is 86 s, a third of a degree.
const played = turns(86000, { step: 1 }); assert.ok(Math.max(...played) - Math.min(...played) < .01, played.join());
const clock = turns(10000); assert.equal(clock.filter(v => v > 0).length, 3);
// Light pollution: a brighter sky with fewer stars, and none of it without a level.
const night = new Date(Date.UTC(2027, 0, 8, 1)), seen = options => { const { physical, table } = sky.update(night, [45.9, 10.84], 90, null, null, null, options); table.fill(0); return { pollution: physical.pollution, light: [...table.X.slice(0, 3)], stars: table.Y[0], medium: physical.medium }; };
const dark = seen(), town = seen({ lightPollution: 4.2 }); assert.deepEqual(seen({ lightPollution: 0 }), dark);
assert.equal(dark.pollution, 0); assert.ok(town.pollution > .1 && town.light.every((v, k) => v > dark.light[k] * 1.5) && town.stars > dark.stars * 5);
assert.equal(town.medium, dark.medium, 'the air is not computed again');
console.log('Terra sky: stars move evenly while time plays; light pollution brightens it.');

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
console.log('Terra sky: stars move evenly while time plays.');

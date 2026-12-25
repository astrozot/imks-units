// The light pollution of a place (js/skyglow.js), with a made-up tile
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { skyglowCell, skyglowRatio, skyglowAt, skyBrightness, pollutionLevel } from '../js/skyglow.js';
import { skyLight } from '../js/skyraster.js';

const near = (a, b, tolerance, note) => assert.ok(Math.abs(a - b) <= tolerance, `${note}: ${a} instead of ${b}`);
// Cells: from 180° W and 65° S, 5° a tile, 120 cells a degree
assert.deepEqual(skyglowCell(-65, -180), { tile: [1, 1], column: 0, row: 0 });
assert.deepEqual(skyglowCell(45.4642, 9.19), { tile: [38, 23], column: Math.floor(4.19 * 120), row: Math.floor(0.4642 * 120) });
assert.deepEqual(skyglowCell(10.001, 540), skyglowCell(10.001, -180));
assert.equal(skyglowCell(75, 0), null); assert.equal(skyglowCell(-65.1, 0), null); assert.equal(skyglowCell(NaN, 0), null);
// A tile written as the atlas does, read back at its corners and middle
const value = (column, row) => 150 + Math.round(60 * Math.sin(column / 90) + 40 * Math.cos(row / 70)), tile = new Int8Array(360001);
tile[0] = Math.floor(value(0, 0) / 128); tile[1] = value(0, 0) % 128;
for (let row = 0; row < 600; row++) for (let column = 0; column < 600; column++) if (row || column) tile[600 * row + 1 + column] = column ? value(column, row) - value(column - 1, row) : value(0, row) - value(0, row - 1);
for (const [column, row] of [[0, 0], [599, 0], [0, 599], [599, 599], [312, 205]]) near(skyglowRatio(tile, { column, row }), 5 / 195 * (Math.exp(0.0195 * value(column, row)) - 1), 1e-9, `${column}, ${row}`);
assert.throws(() => skyglowRatio(new Int8Array(10), { column: 0, row: 0 }));
// Brightness, and the setting: the same loss of the faintest star as Schaefer's
near(skyBrightness(0), 22, 1e-12, 'natural'); near(skyBrightness(1), 21.247, 0.001, 'twice as bright');
assert.equal(pollutionLevel(0), 0); assert.equal(pollutionLevel(1e6), 9);
const faintest = (ratio) => 7.93 - 5 * Math.log10(1 + 10 ** (4.316 - skyBrightness(ratio) / 5));
let last = -1;
for (const ratio of [0.5, 1, 3, 9, 27, 60, 100]) {
  const level = pollutionLevel(ratio), loss = skyLight(-25).limit - skyLight(-25, null, true, { lightPollution: level }).limit;
  near(loss, faintest(0) - faintest(ratio), 0.08, `loss at ${ratio}`); assert.ok(level > last); last = level;
}
// Fetched once, also for a neighbour; packed or not; errors are told and retried
let asked = [], reply = () => new Response(gzipSync(Buffer.from(tile.buffer)));
globalThis.fetch = async (url) => { asked.push(url); return reply(); };
const here = await skyglowAt([45.4642, 9.19]);
near(here.ratio, skyglowRatio(tile, skyglowCell(45.4642, 9.19)), 1e-12, 'fetched'); assert.equal(here.level, pollutionLevel(here.ratio));
await skyglowAt([45.9, 9.9]);
assert.equal(asked.length, 1); assert.match(asked[0], /\/binary_tile_38_23\.dat\.gz$/);
assert.equal(await skyglowAt([80, 0]), null); assert.equal(asked.length, 1);
reply = () => new Response('[]'); await assert.rejects(skyglowAt([0, 0]), /Could not reach the Light Pollution Atlas/);
reply = () => new Response(Buffer.from(tile.buffer)); assert.ok((await skyglowAt([0, 0])).ratio > 0);
console.log('Skyglow: cells, tile, brightness, setting, fetching and errors passed');

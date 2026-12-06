// Terra route planning: the on-device router (vector tiles → graph → A*) and
// the route figures (climb, walking and riding times, GPX).
import assert from 'node:assert/strict';
import { fixtures, layer } from './terra-fixtures.mjs';
import { decodeTransportation, buildGraph, route, legTiles, wayCost, toLonLat, RouteError } from '../terra/route-graph.js';
import { resample, climb, bridgeGaps, hikingSeconds, walkingSeconds, WALKING_MODELS, bikeSpeed, cyclingSeconds, climbAt, formatDuration, gpx, lineLength } from '../terra/route-profile.js';

const X = 8686, Y = 5834; // z14 tiles near Riva del Garda
const tile = (x, y, ...ways) => ({ z: 14, x, y, data: decodeTransportation(Buffer.concat([layer('water', [[3, [[0, 0], [10, 0], [10, 10], [0, 10]], { class: 'lake' }]]), layer('transportation', ways.map(([points, tags]) => [2, points, tags]))])) });
// A point given in the local coordinates of tile (X + dx, Y).
const at = (dx, x, y) => toLonLat((X + dx) * 4096 + x, Y * 4096 + y);
const near = (a, b, tolerance) => assert.ok(Math.abs(a - b) <= tolerance, `${a} ≉ ${b} ± ${tolerance}`);

// Decoding: only the transportation layer, with its properties and lines.
{
  const decoded = decodeTransportation(fixtures().vectorTile);
  assert.equal(decoded.extent, 4096);
  assert.deepEqual(decoded.ways.map(w => w.props.class), ['minor', 'path', 'path']);
  assert.equal(decoded.ways[2].props.subclass, 'cycleway');
  assert.deepEqual(decoded.ways[1].lines, [[200, 2200, 3896, 2200]]);
  assert.deepEqual(decodeTransportation(new Uint8Array(0)).ways, []);
}

// A trail crossing a tile edge joins the same trail in the next tile, even
// though each tile clips it in its buffer at slightly different points.
{
  const tags = { class: 'path', subclass: 'path' };
  const a = tile(X, Y, [[[1000, 2000], [4160, 2156]], tags]), b = tile(X + 1, Y, [[[-64, 2149], [3000, 2300]], tags]);
  const r = route(buildGraph([a, b], 'hike'), at(0, 1000, 2000), at(1, 3000, 2300));
  const expected = lineLength([at(0, 1000, 2000), at(1, 3000, 2300)]);
  near(r.length, expected, expected * .01);
  assert.ok(r.coords.length >= 3, 'The route passes the edge crossing');
  // Without the neighbouring tile there is no way to the far point.
  assert.throws(() => route(buildGraph([a], 'hike'), at(0, 1000, 2000), at(1, 3000, 2300), { snapMetres: 100 }), RouteError);
}

// A side path whose junction vertex was simplified away still connects; one-way
// roads are followed by cars and bicycles, not by walkers.
{
  const t = tile(X, Y,
    [[[500, 1000], [3500, 1000]], { class: 'minor', oneway: 1 }],
    [[[2000, 1002], [2000, 3000]], { class: 'path', subclass: 'path' }]);
  const hike = route(buildGraph([t], 'hike'), at(0, 2000, 3000), at(0, 600, 1000));
  assert.ok(hike.length > 0);
  assert.throws(() => route(buildGraph([t], 'car'), at(0, 3400, 1000), at(0, 600, 1000)), /No connected route/);
  const car = route(buildGraph([t], 'car'), at(0, 600, 1000), at(0, 3400, 1000));
  assert.ok(car.seconds > 0 && Math.abs(car.seconds - car.length / (35 / 3.6)) < 1, 'Driving time follows the road class speed');
  assert.deepEqual(wayCost({ class: 'path', subclass: 'path' }, 'car'), [Infinity, Infinity]);
  assert.deepEqual(wayCost({ class: 'motorway' }, 'hike'), [Infinity, Infinity]);
  assert.deepEqual(wayCost({ class: 'rail' }, 'hike'), [Infinity, Infinity]);
  assert.deepEqual(wayCost({ class: 'path', subclass: 'steps' }, 'bike'), [15, 15]);
}

// Private ways are avoided when there is a public alternative, but a point
// on one still routes; isolated stubs do not capture a waypoint.
{
  const pub = { class: 'track' }, priv = { class: 'track', access: 'no' };
  const t = tile(X, Y,
    [[[500, 2000], [3500, 2000]], priv],
    [[[500, 2000], [500, 3000], [3500, 3000], [3500, 2000]], pub],
    [[[2000, 1800], [2100, 1800]], { class: 'service' }]);
  const r = route(buildGraph([t], 'hike'), at(0, 500, 2000), at(0, 3500, 2000));
  assert.ok(r.coords.length >= 4, 'The public detour is taken');
  assert.ok(route(buildGraph([t], 'hike'), at(0, 2000, 2000), at(0, 3500, 3000)).length > 0);
  // The stub is nearer to this point than the tracks, but routing still works.
  assert.ok(route(buildGraph([t], 'hike'), at(0, 2050, 1810), at(0, 500, 3000)).length > 0);
}

// Bridges and tunnels are reported per segment.
{
  const t = tile(X, Y, [[[500, 2000], [1500, 2000], [2500, 2000], [3500, 2000]], { class: 'path', subclass: 'path' }], [[[1500, 2000], [2500, 2000]], { class: 'path', subclass: 'path', brunnel: 'bridge' }]);
  const r = route(buildGraph([t], 'hike'), at(0, 500, 2000), at(0, 3500, 2000));
  assert.equal(r.brunnel.length, r.coords.length - 1);
}

// Tile planning around a leg.
{
  const tiles = legTiles([10.84, 45.88], [10.87, 45.90]);
  assert.ok(tiles.length >= 4 && tiles.length <= 30 && tiles.every(t => t.z === 14));
  assert.ok(legTiles([10.84, 45.88], [10.87, 45.90], 1, 5000).length > tiles.length);
}

// Route figures.
{
  const samples = resample([[10.8, 45.9], [10.81, 45.9]], 100);
  near(samples.at(-1).at, lineLength([[10.8, 45.9], [10.81, 45.9]]), 1e-6);
  assert.ok(samples.every((s, i) => !i || s.at > samples[i - 1].at));
  assert.deepEqual(climb([100, 102, 101, 103, 100, 150, 140, 145, 120]), { up: 55, down: 35 });
  // DIN 33466: 10 km, 800 m up and down → 4.27 h vertical + 2.5 h / 2.
  near(hikingSeconds(10000, 800, 800) / 3600, 4.2667 + 1.25, 1e-3);
  near(hikingSeconds(8000, 0, 0) / 3600, 2, 1e-9);
  // Walking models: flat speeds, the fastest gradient, and the ordering on a
  // mountain day (10 km, 800 m up then down).
  near(WALKING_MODELS.tobler(0), 6 * Math.exp(-.175), 1e-9);
  near(WALKING_MODELS.tobler(-.05), 6, 1e-9);
  near(WALKING_MODELS['tobler-mod'](-.03 / .7), 4.8, 1e-9);
  const day = []; for (let x = 0; x <= 10000; x += 25) day.push({ at: x, ele: 100 + 800 * (1 - Math.abs(x - 5000) / 5000) });
  const mod = walkingSeconds(day, 'tobler-mod') / 3600, tob = walkingSeconds(day, 'tobler') / 3600, din = hikingSeconds(10000, 800, 800) / 3600;
  assert.ok(tob < mod && mod < din, `${tob} < ${mod} < ${din}`);
  near(mod, 3.82, .05); near(tob, 2.96, .05);
  near(walkingSeconds([{ at: 0, ele: 0 }, { at: 4080, ele: 0 }], 'tobler-mod'), 4080 / (4.8 * Math.exp(-5.3 * .03) / 3.6), 1e-6);
  assert.ok(bikeSpeed(0) * 3.6 > 18 && bikeSpeed(0) * 3.6 < 25);
  assert.ok(bikeSpeed(.08) < bikeSpeed(0) && bikeSpeed(-.08) <= 35 / 3.6 + 1e-9 && bikeSpeed(.3) >= 4 / 3.6 - 1e-9);
  const flat = [{ at: 0, ele: 100 }, { at: 1000, ele: 100 }], steep = [{ at: 0, ele: 100 }, { at: 1000, ele: 200 }];
  assert.ok(cyclingSeconds(steep) > 2 * cyclingSeconds(flat));
  const gapped = bridgeGaps([{ at: 0, ele: 10 }, { at: 1, ele: 50, skip: true }, { at: 2, ele: 60, skip: true }, { at: 3, ele: 13 }]);
  assert.deepEqual(gapped.map(s => s.ele), [10, 11, 12, 13]);
  assert.equal(formatDuration(45 * 60), '45 min');
  assert.equal(formatDuration(3 * 3600 + 17 * 60), '3 h 15');
  const text = gpx({ name: 'A & B', points: [[10.8, 45.9], [10.81, 45.9]], coords: [[10.8, 45.9], [10.805, 45.9], [10.81, 45.9]], elevations: [100, 101, null] });
  assert.equal(text.match(/<trkpt /g).length, 3);
  assert.equal(text.match(/<ele>/g).length, 2);
  assert.match(text, /A &amp; B/);
}
console.log('Terra route planning: tile decoding, cross-tile joins, one-way and private ways, snapping, figures and GPX passed.');

// Climb so far at each route point, ending at the route's totals.
{
  const samples = [0, 100, 200, 300, 300, 400, 500].map((at, i) => ({ at, ele: [1000, 1050, 1100, 1080, 1080, 1030, 1200][i] }));
  const marks = climbAt(samples, [0, 300, 500]);
  assert.deepEqual(marks[0], { up: 0, down: 0 });
  assert.deepEqual(marks[1], { up: 100, down: 20 });
  assert.deepEqual(marks[2], climb(samples.map(s => s.ele)));
  console.log('Route point climbs passed.');
}

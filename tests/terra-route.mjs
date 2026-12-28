// Terra route planning: the on-device router (vector tiles → graph → A*) and
// the route figures (climb, walking and riding times, GPX).
import assert from 'node:assert/strict';
import { fixtures, layer } from './terra-fixtures.mjs';
import { decodeTransportation, buildGraph, route, legTiles, wayCost, toLonLat, RouteError } from '../terra/route-graph.js';
import { resample, climb, bridgeGaps, hikingSeconds, walkingSeconds, WALKING_MODELS, bikeSpeed, cyclingSeconds, climbAt, formatDuration, gpx, lineLength, measureLines, linePart } from '../terra/route-profile.js';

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

// A place to avoid cuts the ways there: the detour is taken, a point on the
// trail before it still routes, and without a detour there is no route.
{
  const path = { class: 'path', subclass: 'path' }, direct = [[[500, 2000], [3500, 2000]], path], detour = [[[500, 2000], [500, 3000], [3500, 3000], [3500, 2000]], path];
  const spot = at(0, 2000, 2000), from = at(0, 500, 2000), to = at(0, 3500, 2000), avoiding = (...ways) => buildGraph([tile(X, Y, ...ways)], 'hike', [spot]);
  const free = route(buildGraph([tile(X, Y, direct, detour)], 'hike'), from, to), round = route(avoiding(direct, detour), from, to);
  assert.ok(round.length > free.length * 1.5);
  near(route(avoiding(direct, detour), from, at(0, 1800, 2000)).length, lineLength([from, at(0, 1800, 2000)]), 2);
  assert.throws(() => route(avoiding(direct), from, to, { snapMetres: 50 }), error => error.code === 'no-route');
  near(route(buildGraph([tile(X, Y, direct)], 'hike', [at(0, 2000, 2200)]), from, to).length, free.length, 1);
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

// Imported tracks: GPX tracks and routes, KML LineStrings and gx:Tracks, KMZ,
// joining parts, simplification and the GPX written back.
{
  const { parseGPX, parseKML, parseTrackFile, buildTrack, recordedSeconds, simplify } = await import('../terra/track-file.js');
  const { deflateRawSync } = await import('node:zlib');
  const gpxText = `<?xml version="1.0"?><!-- <trkpt lat="1" lon="1"/> -->
<gpx xmlns="http://www.topografix.com/GPX/1/1"><metadata><name><![CDATA[Monte & lake]]></name></metadata>
<trk><name>ignored</name><trkseg>
  <trkpt lat="45.900" lon="10.800"><ele>100</ele><time>2026-07-01T08:00:00Z</time></trkpt>
  <trkpt lat='45.901' lon='10.801'><ele>110.5</ele><time>2026-07-01T08:10:00Z</time></trkpt>
  <trkpt lon="10.802" lat="45.902"/>
</trkseg><trkseg><trkpt lat="45.95" lon="10.85"><time>2026-07-02T08:00:00Z</time></trkpt><trkpt lat="45.951" lon="10.851"><time>2026-07-02T09:30:00Z</time></trkpt></trkseg></trk>
<rte><rtept lat="46" lon="11"/><rtept lat="46.01" lon="11.01"/></rte></gpx>`;
  const g = parseGPX(gpxText);
  assert.equal(g.name, 'Monte & lake');
  assert.equal(g.segments.length, 3);
  assert.deepEqual(g.segments[0][1], [10.801, 45.901, 110.5, Date.parse('2026-07-01T08:10:00Z')]);
  assert.deepEqual(g.segments[0][2], [10.802, 45.902, null, null]);
  assert.deepEqual(g.segments[2].map(p => p[1]), [46, 46.01]);
  // Two days, 5.6 km apart: two parts; recorded time with breaks.
  const t = buildTrack([{ name: g.name, segments: g.segments.slice(0, 2) }]);
  assert.equal(t.segments.length, 2);
  assert.equal(recordedSeconds(t), 600 + 5400);
  // Prefixed GPX and the time order of separate files.
  const later = parseGPX('<g:gpx xmlns:g="x"><g:trk><g:trkseg><g:trkpt lat="1" lon="2"><g:time>2026-08-01T00:00:00Z</g:time></g:trkpt><g:trkpt lat="1.001" lon="2"><g:time>2026-08-01T00:01:00Z</g:time></g:trkpt></g:trkseg></g:trk></g:gpx>');
  assert.equal(later.segments[0].length, 2);
  const both = buildTrack([{ name: 'B', segments: later.segments }, { name: 'A', segments: g.segments.slice(0, 1) }]);
  assert.equal(both.segments[0][0][0], 10.8);
  assert.equal(both.name, 'B + 1 more');
  // Parts that continue each other within an hour are joined.
  const joined = buildTrack([{ segments: [[[10, 45, null, 0], [10.001, 45, null, 60e3]], [[10.0011, 45, null, 120e3], [10.002, 45, null, 180e3]]] }]);
  assert.equal(joined.segments.length, 1);
  assert.equal(joined.name, 'Imported track');

  const kml = `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>Ride &amp; hike</name>
<Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 1,0 1,1 0,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
<Placemark><MultiGeometry><LineString><coordinates>
  10.8,45.9,0 10.81,45.9,0
  10.82,45.91,0</coordinates></LineString></MultiGeometry></Placemark>
<Placemark><gx:Track><when>2026-07-01T08:00:00Z</when><when>2026-07-01T08:05:00Z</when><gx:coord>10.9 45.9 500</gx:coord><gx:coord>10.91 45.9 520</gx:coord></gx:Track></Placemark>
</Document></kml>`;
  const k = parseKML(kml);
  assert.equal(k.name, 'Ride & hike');
  assert.equal(k.segments.length, 2);
  assert.deepEqual(k.segments[0].map(p => p[2]), [null, null, null], 'Zero altitudes mean clamped to the ground');
  assert.deepEqual(k.segments[1][1], [10.91, 45.9, 520, Date.parse('2026-07-01T08:05:00Z')]);

  // KMZ: a zip with doc.kml, deflated.
  const zip = (name, text) => {
    const data = deflateRawSync(Buffer.from(text)), n = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(text.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(text.length, 24); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(0, 42);
    const offset = 30 + n.length + data.length, end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([local, n, data, central, n, end]));
  };
  const kmz = await parseTrackFile(zip('doc.kml', kml), 'trip.kmz');
  assert.equal(kmz.segments.length, 2);
  const unnamed = await parseTrackFile(new TextEncoder().encode('<gpx><trk><trkseg><trkpt lat="1" lon="1"/><trkpt lat="1.1" lon="1"/></trkseg></trk></gpx>'), 'Morning walk.gpx');
  assert.equal(unnamed.name, 'Morning walk');
  await assert.rejects(parseTrackFile(new TextEncoder().encode('{"type":"FeatureCollection"}'), 'x.json'), /not a GPX or KML/);

  // Simplification keeps corners and drops points on straight stretches; a
  // long track is thinned out to the point budget.
  const line = []; for (let i = 0; i <= 100; i++) line.push([10 + i * 1e-4, 45 + (i > 50 ? (i - 50) * 1e-4 : 0)]);
  assert.deepEqual(simplify(line, 1).map(p => p[0]), [10, 10.005, 10.01]);
  const wiggle = []; for (let i = 0; i < 20000; i++) wiggle.push([10 + i * 1e-5, 45 + Math.sin(i / 30) * 1e-4, 100, null]);
  const thin = buildTrack([{ segments: [wiggle] }], { maxPoints: 3000 });
  assert.ok(thin.segments[0].length <= 3000 && thin.segments[0].length > 300, `${thin.segments[0].length} points`);

  // Written back with one segment per part, elevations and times.
  const out = gpx({ name: 'Trip', segments: t.segments.map(s => ({ coords: s, elevations: s.map(p => p[2]), times: s.map(p => p[3]) })) });
  const again = parseGPX(out);
  assert.equal(again.segments.length, 2);
  assert.deepEqual(again.segments[0], t.segments[0]);
  console.log('Imported tracks (GPX, KML, KMZ, joining, simplification, export) passed.');
}

// Part of a route by distance: it keeps the bends, and legs stay apart.
{
  const lines = measureLines([[[11, 46], [11.001, 46], [11.001, 46.001]], [[11.001, 46.001], [11.002, 46.001]]]);
  const [, corner, end] = lines[0].at, close = (a, b) => assert.ok(lineLength([a, b]) < .1, `${a} ${b}`);
  const [bend, ...none] = linePart(lines, corner - 20, corner + 20);
  assert.equal(none.length, 0); assert.equal(bend.length, 3); close(bend[1], [11.001, 46]);
  assert.ok(Math.abs(lineLength(bend) - 40) < .1);
  const across = linePart(lines, end - 20, end + 20);
  assert.equal(across.length, 2); close(across[0].at(-1), across[1][0]);
  assert.deepEqual(linePart(lines, -20, 1e6).map(p => p.length), [3, 2], 'clipped to the ends');
  console.log('Part of a route between two distances passed.');
}

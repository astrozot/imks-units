// Links to places and routes: they read back as written, and damaged or
// hostile ones are refused.
import assert from 'node:assert/strict';
import { packLine, unpackLine, placeLink, routeLink, readLink } from '../terra/share.js';
const BASE = 'https://example.org/terra/', close = (a, b, e = .6e-5) => assert.ok(Math.abs(a - b) <= e, `${a} ≉ ${b}`);
const same = (a, b) => { assert.equal(a.length, b.length); a.forEach((p, i) => { close(p[0], b[i][0]); close(p[1], b[i][1]); }); };

for (const line of [[[10.84, 45.89]], [[-179.99999, -89.99999], [179.99999, 89.99999], [0, 0], [0, 0]], [[10.859857, 45.867242], [10.8599, 45.8671], [10.5, 46.2]]]) { assert.match(packLine(line), /^[\w-]+$/); same(unpackLine(packLine(line)), line); }
for (const bad of ['', 'g', 'A', 'AAA', '!!', '________________', packLine([[10, 91]]), packLine([[181, 10]])]) assert.equal(unpackLine(bad), null, bad);

// A place, inside a message too.
const place = placeLink(BASE, { lat: 45.867242, lon: -10.859857, name: 'Rifugio “Città” (1° & 2°) +?', type: 'alpine_hut', elevation: 2034.4 });
assert.match(place, /^https:\/\/example\.org\/terra\/#[\x21-\x7e]+$/); assert.ok(!/[()'"<>]/.test(place));
for (const text of [place, `Here: ${place}\nsee you`, `(${place.replace(/&ele.*/, '')}).`]) { const p = readLink(text); assert.equal(p.kind, 'place'); assert.equal(p.name, 'Rifugio “Città” (1° & 2°) +?'); assert.equal(p.type, 'alpine_hut'); close(p.lat, 45.867242); close(p.lon, -10.859857); }
assert.equal(readLink(place).elevation, 2034);
assert.deepEqual(readLink(placeLink(BASE, { lat: 45, lon: 10, name: '', type: '', elevation: null })), { kind: 'place', lat: 45, lon: 10, name: '', type: '', elevation: null });
// A planned route: its points, straight legs, loop, name and mode.
const points = [[10.86, 45.87], [10.87, 45.88, 1], [10.88, 45.87], [10.861, 45.869, 1]];
const route = readLink(routeLink(BASE, { mode: 'bike', name: 'Giro 😀', points, loop: true }).url);
assert.equal(route.kind, 'route'); assert.equal(route.mode, 'bike'); assert.equal(route.name, 'Giro 😀'); assert.equal(route.loop, true); same(route.points, points); assert.deepEqual(route.points.map(p => p[2] === 1), [false, true, false, true]);
const full = routeLink(BASE, { mode: 'hike', name: '', points: Array.from({ length: 60 }, (_, i) => [10 + i / 100, 46 + Math.sin(i) / 50]), loop: false }).url; assert.ok(full.length < 600, String(full.length)); assert.equal(readLink(full).points.length, 60);
// A long recorded track in two parts fits, near the original line.
const wavy = (n, from) => Array.from({ length: n }, (_, i) => [from + i * 1e-4, 46 + .01 * Math.sin(i / 40) + 3e-5 * Math.sin(i * 1.7), 1000, 1e12 + i]);
const long = routeLink(BASE, { mode: 'hike', name: 'Tour', parts: [wavy(3000, 10), wavy(2000, 11)] }), back = readLink(long.url);
assert.ok(long.url.length < 3000 && long.tolerance < 15, `${long.url.length} characters, ${long.tolerance} m`); assert.equal(back.parts.length, 2); close(back.parts[1].at(-1)[0], 11.1999); assert.ok(!long.url.includes('1000000'), 'No times');
// Cut short, or made up.
for (let n = full.indexOf('#') + 8; n < full.length; n++) { const cut = readLink(full.slice(0, n)); assert.equal(cut.kind, 'broken', full.slice(0, n)); }
for (const bad of ['#place=95,10', '#place=x', '#place=45', '#route=AAAA&mode=fly', '#route=AA&mode=hike', `#route=${packLine(Array.from({ length: 61 }, () => [1, 1]))}&mode=hike`, '#track=..&mode=hike', '#track=&mode=hike', '#route=__proto__&mode=constructor']) assert.equal(readLink(bad).kind, 'broken', bad);
for (const none of ['', '#', '#credits', '45.9, 10.8', 'https://example.org/place=1,2']) assert.equal(readLink(none), null);
assert.equal(readLink('#place=45,10&type=<script>&name=a%00%E2%80%AEb&ele=1e9').type, ''); assert.equal(readLink('#place=45,10&name=a%00%E2%80%AEb').name, 'a b');
assert.doesNotThrow(() => placeLink(BASE, { lat: 1, lon: 1, name: 'x\ud83d' }));
console.log('Shared links: places, routes, tracks, messages, damaged links passed.');

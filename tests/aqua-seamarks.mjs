import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { areaGeometry, packageFeatures, query } from '../tools/aqua/seamarks.mjs';
import { classify, details, toGeoJSON, characterName, rhythm, basinAt, isBasin } from '../aqua/seamarks.js';
const { elements } = JSON.parse(await fs.readFile(new URL('./fixtures/aqua-seamarks.json', import.meta.url)));
const rows = packageFeatures(elements, [5, 27]);
const data = toGeoJSON(rows);
assert.equal(data.features.find(f => f.properties.id === 'n1424070341').properties.minzoom, 10);
assert.equal(data.features.filter(f => f.properties.area).length, 2);
assert.equal(toGeoJSON(rows.map(r => r.slice(0, 4))).features.length, 1, 'Old centre-only cells remain compatible');
for (const type of ['buoy_lateral', 'buoy_cardinal', 'buoy_safe_water', 'buoy_special_purpose', 'beacon_lateral', 'wreck', 'rock']) assert.equal(classify({ type }).minzoom, 10);
assert.ok(details(rows.find(r => r[0] === 'w1272698036')[3]).rows.some(([k, v]) => k === 'Restrictions' && v === 'No entry'));
assert.match(query([10, 54, 12, 56]), /out center geom/);
const pts = coords => coords.map(([lon, lat]) => ({ lon, lat }));
const member = (role, coords) => ({ type: 'way', role, geometry: pts(coords) });
const relation = { type: 'relation', id: 1, center: { lon: 12.1, lat: 55 }, tags: { 'seamark:type': 'restricted_area' }, members: [
  member('outer', [[11, 54], [13, 54], [13, 56]]),
  member('outer', [[11, 54], [11, 56], [13, 56]]),
  member('inner', [[11.2, 54.2], [11.4, 54.2], [11.4, 54.4], [11.2, 54.4], [11.2, 54.2]]),
] };
assert.equal(areaGeometry(relation).coordinates.length, 2, 'Reversed member ways join and preserve holes');
assert.equal(packageFeatures([relation], [5, 27]).length, 1, 'An area is retained when its centre is in another cell');
assert.equal(packageFeatures([relation], [6, 27]).length, 1);
assert.equal(packageFeatures([relation], [7, 27]).length, 0);
assert.equal(areaGeometry({ ...relation, members: relation.members.slice(1) }), null, 'Incomplete boundaries are never invented');
const multi = { ...relation, members: [...relation.members, member('outer', [[14, 54], [15, 54], [15, 55], [14, 54]])] };
assert.equal(areaGeometry(multi).type, 'MultiPolygon');
const duplicate = packageFeatures([{ ...elements[1], geometry: undefined }, elements[1]], [5, 27]);
assert.equal(duplicate.length, 1); assert.ok(duplicate[0][4]);
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'aqua-seamarks-test-'));
try {
  await fs.mkdir(path.join(work, 'raw'));
  const large = { ...relation, center: { lon: 12.5, lat: 55 }, members: [member('outer', [[11, 54], [15, 54], [15, 55], [11, 55], [11, 54]])] };
  await fs.writeFile(path.join(work, 'raw/5-27.json'), JSON.stringify({ cell: [5, 27], date: '2026-12-14', elements: [large] }));
  // A stale centre-only neighbour must not overwrite geometry already copied there.
  await fs.writeFile(path.join(work, 'raw/6-27.json'), JSON.stringify({ cell: [6, 27], date: '2026-12-13', elements: [{ ...large, members: undefined }] }));
  execFileSync(process.execPath, [new URL('../tools/aqua/seamarks.mjs', import.meta.url).pathname, 'package', '--work', work]);
  for (const cell of ['5-27', '6-27', '7-27']) {
    const packed = JSON.parse(await fs.readFile(path.join(work, 'public/v1', cell + '.json')));
    assert.equal(packed.features.length, 1);
    assert.equal(packed.features[0][4].type, 'Polygon', 'Geometry reaches cells with no boundary nodes and survives mixed snapshots');
  }
} finally { await fs.rm(work, { recursive: true, force: true }); }
// Symbol and label details that charts depend on.
assert.equal(classify({ type: 'wreck', 'wreck:category': 'non-dangerous' }).symbol, 'wreck', 'A non-dangerous wreck is not a dangerous one');
assert.equal(classify({ type: 'wreck', 'wreck:category': 'dangerous' }).symbol, 'wreckdanger');
assert.equal(classify({ type: 'buoy_lateral', 'buoy_lateral:category': 'preferred_channel_port' }).symbol, 'mark|u|cone|green+red+green|horizontal||', 'IALA A modified starboard mark');
assert.equal(classify({ type: 'buoy_lateral', 'buoy_lateral:category': 'preferred_channel_starboard' }).symbol, 'mark|u|can|red+green+red|horizontal||', 'IALA A modified port mark');
assert.match(classify({ type: 'buoy_safe_water', 'buoy_safe_water:shape': 'super-buoy' }).symbol, /^mark\|u\|super\|/);
assert.equal(classify({ type: 'rock', 'rock:water_level': 'always_dry' }).symbol, 'rockdry', 'A dry rock is not an underwater rock');
assert.equal(characterName('Al.Oc'), 'Alternating occulting');
assert.ok(rhythm({ character: 'Al.Oc', period: 6 })[0] > 3, 'Alternating occulting lights are mostly lit');
const named = toGeoJSON([[1, 10, 43, { type: 'buoy_cardinal', 'buoy_cardinal:category': 'north', name: 'KO 8' }], [2, 10, 43, { type: 'marina', name: 'Marina' }]]).features;
assert.equal(named[0].properties.namezoom, 13, 'Buoy names show at close zoom');
assert.equal(named[1].properties.namezoom, undefined, 'Marinas keep their main label');
// Harbour basins and marinas: outlines harvested, drawn as depth unknown.
assert.match(query([10, 42, 12, 44]), /way\.marks\["leisure"="marina"\]/);
assert.match(query([10, 42, 12, 44]), /harbour_basin/);
const square = [[10, 43], [10.01, 43], [10.01, 43.01], [10, 43.01], [10, 43]];
const marinaWay = { type: 'way', id: 7, tags: { leisure: 'marina', name: 'Porto' }, geometry: square.map(([lon, lat]) => ({ lon, lat })) };
assert.equal(areaGeometry(marinaWay).type, 'Polygon', 'Marina outlines are kept');
assert.equal(areaGeometry({ ...marinaWay, tags: { leisure: 'park' } }), null);
assert.ok(isBasin({ type: 'harbour_basin' }) && isBasin({ leisure: 'marina' }) && !isBasin({ type: 'harbour' }));
const basinData = toGeoJSON([['w7', 10.005, 43.005, { leisure: 'marina', name: 'Porto' }, { type: 'Polygon', coordinates: [square] }]]);
assert.ok(basinData.features.some(f => f.properties.basin && !f.properties.area), 'A marina outline is a basin, not a regulated area');
assert.ok(basinData.features.some(f => f.properties.symbol === 'marina'), 'The marina keeps its symbol');
assert.ok(basinAt(basinData, [43.005, 10.005]));
assert.equal(basinAt(basinData, [43.02, 10.005]), null);
console.log('Aqua seamarks: reference buoy, symbols, alternating lights, mark names, harbour basins, wind farm, restrictions, legacy cells, multipolygons, holes and cell boundaries passed.');

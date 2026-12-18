#!/usr/bin/env node
// Aqua's seamark cells: every OpenStreetMap object with a seamark:type (lights,
// buoys, beacons, harbours, wrecks, rocks, anchorages…) and every marina in a
// box, fetched from Overpass in 2° × 2° cells and written for static hosting.
//
//   node tools/aqua/seamarks.mjs harvest [--box W,S,E,N] [--work DIR] [--refresh]
//   node tools/aqua/seamarks.mjs package [--work DIR]
//
// harvest keeps one raw Overpass answer per cell in DIR/raw (a cell already
// there is skipped unless --refresh is given, so an interrupted run resumes); a cell that times out is
// split into four 1° cells. package turns them into DIR/public/v1/<x>-<y>.json
// (x = floor(lon / 2), y = floor(lat / 2)), a manifest and the _headers file.
// Deploy DIR/public with workers/aqua-static/wrangler.jsonc.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { AREA_TYPES, isBasin } from '../../aqua/seamarks.js';

export const CELL = 2, FORMAT = 'AQS1';
// Europe from the Azores and the Canaries to the North Cape, east to the Black Sea.
const EUROPE = [-32, 26, 44, 72];
const ENDPOINT = process.env.AQUA_OVERPASS || 'https://ovp.dresel.systems/api/interpreter';
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const work = option('work', process.env.AQUA_WORK || path.join(os.tmpdir(), 'aqua-seamarks'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Tags kept: all seamark:* (without the prefix, "" for seamark itself), names
// and the marina details a sailor asks for.
const KEEP = new Set(['name', 'name:en', 'leisure', 'harbour', 'website', 'phone', 'email', 'vhf', 'capacity', 'mooring', 'fuel', 'drinking_water', 'toilets', 'shower', 'electricity', 'opening_hours', 'access', 'operator', 'ref', 'description']);
export function compactTags(tags) {
  const out = {};
  for (const [k, v] of Object.entries(tags || {})) {
    if (k.startsWith('seamark:')) out[k.slice(8)] = v;
    else if (KEEP.has(k) || k.startsWith('fuel:') || k.startsWith('seamark')) out[k] = v;
  }
  return out;
}

export const query = ([w, s, e, n]) => {
  const box = `${s},${w},${n},${e}`, areas = [...AREA_TYPES, 'harbour_basin'].join('|');
  // Outlines of the regulated areas, and of harbour basins and marinas (drawn as "depth unknown").
  return `[out:json][timeout:180];(nwr["seamark:type"](${box});nwr["leisure"="marina"](${box});)->.marks;.marks out center tags;(way.marks["seamark:type"~"^(${areas})$"];rel.marks["seamark:type"~"^(${areas})$"];way.marks["leisure"="marina"];rel.marks["leisure"="marina"];);out center geom;`;
};
async function overpass(box) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(ENDPOINT, { method: 'POST', body: new URLSearchParams({ data: query(box) }), headers: { 'User-Agent': 'aqua-seamarks/1 (static data build)' }, signal: AbortSignal.timeout(240000) });
      const text = await response.text();
      if (response.status === 429 || response.status === 504) { await sleep(30000 * (attempt + 1)); continue; }
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`);
      const data = JSON.parse(text);
      // Overpass reports a timeout or memory limit in `remark`, with partial data.
      if (data.remark && /timed out|out of memory|runtime error/i.test(data.remark)) return { split: true, remark: data.remark };
      return { elements: data.elements, osm3s: data.osm3s };
    } catch (error) {
      if (attempt === 3) throw error;
      await sleep(15000 * (attempt + 1));
    }
  }
  return { split: true, remark: 'rate limited' };
}

async function harvest() {
  const box = option('box', EUROPE.join(',')).split(',').map(Number);
  const raw = path.join(work, 'raw'); fs.mkdirSync(raw, { recursive: true });
  const cells = [];
  for (let y = Math.floor(box[1] / CELL); y < Math.ceil(box[3] / CELL); y++) for (let x = Math.floor(box[0] / CELL); x < Math.ceil(box[2] / CELL); x++) cells.push([x, y]);
  let done = 0, objects = 0;
  for (const [x, y] of cells) {
    const file = path.join(raw, `${x}-${y}.json`);
    done++;
    if (fs.existsSync(file) && !args.includes('--refresh')) continue;
    const w = x * CELL, s = y * CELL, parts = [];
    let result = await overpass([w, s, w + CELL, s + CELL]);
    if (result.split) {
      // Four 1° quarters; an error there is fatal (rerun resumes).
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const quarter = await overpass([w + dx, s + dy, w + dx + 1, s + dy + 1]);
        if (quarter.split) throw new Error(`cell ${x}-${y} quarter ${dx},${dy}: ${quarter.remark}`);
        parts.push(...quarter.elements); result.osm3s = quarter.osm3s;
      }
    } else parts.push(...result.elements);
    fs.writeFileSync(file, JSON.stringify({ cell: [x, y], date: result.osm3s?.timestamp_osm_base, elements: parts }));
    objects += parts.length;
    console.log(`${done}/${cells.length} ${x}-${y}: ${parts.length}${result.split ? ' (split)' : ''} · ${objects} so far`);
    await sleep(1000);
  }
  console.log(`done: ${cells.length} cells in ${raw}`);
}

const point = p => [Math.round(p.lon * 1e6) / 1e6, Math.round(p.lat * 1e6) / 1e6];
const equal = (a, b) => a[0] === b[0] && a[1] === b[1];
// Join member ways in either direction; never close an incomplete boundary.
function rings(parts) {
  const pending = parts.map(p => p.slice()), result = [];
  while (pending.length) {
    let ring = pending.pop();
    while (!equal(ring[0], ring.at(-1))) {
      const i = pending.findIndex(p => equal(ring.at(-1), p[0]) || equal(ring.at(-1), p.at(-1)) || equal(ring[0], p[0]) || equal(ring[0], p.at(-1)));
      if (i < 0) break;
      let p = pending.splice(i, 1)[0];
      if (equal(ring.at(-1), p.at(-1))) p.reverse();
      if (equal(ring.at(-1), p[0])) ring.push(...p.slice(1));
      else {
        if (equal(ring[0], p[0])) p.reverse();
        ring = [...p.slice(0, -1), ...ring];
      }
    }
    if (ring.length < 4 || !equal(ring[0], ring.at(-1))) return null;
    result.push(ring);
  }
  return result;
}
const inside = ([x, y], ring) => {
  let found = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) found = !found;
  }
  return found;
};
export function areaGeometry(e) {
  if (!AREA_TYPES.has(e.tags?.['seamark:type']) && !isBasin(e.tags)) return null;
  const valid = g => g?.length >= 2 && g.every(p => Number.isFinite(p?.lon) && Number.isFinite(p?.lat));
  if (e.type === 'way') {
    if (!valid(e.geometry)) return null;
    const ring = e.geometry.map(point);
    return ring.length >= 4 && equal(ring[0], ring.at(-1)) ? { type: 'Polygon', coordinates: [ring] } : null;
  }
  if (e.type !== 'relation') return null;
  const members = (e.members || []).filter(m => m.type === 'way' && (!m.role || m.role === 'outer' || m.role === 'inner'));
  if (members.some(m => !valid(m.geometry))) return null;
  const outer = rings(members.filter(m => !m.role || m.role === 'outer').map(m => m.geometry.map(point)));
  const inner = rings(members.filter(m => m.role === 'inner').map(m => m.geometry.map(point)));
  if (!outer?.length || !inner) return null;
  const polygons = outer.map(r => [r]);
  for (const hole of inner) {
    const owners = polygons.filter(p => inside(hole[0], p[0]));
    if (owners.length !== 1) return null;
    owners[0].push(hole);
  }
  return polygons.length === 1 ? { type: 'Polygon', coordinates: polygons[0] } : { type: 'MultiPolygon', coordinates: polygons };
}
const geometryBounds = coordinates => coordinates.reduce(([w, s, e, n], [x, y]) => [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)], [Infinity, Infinity, -Infinity, -Infinity]);

export function packageFeatures(elements, cell) {
  const objects = new Map(), features = [];
  // The second output statement enriches the centre-only area records.
  for (const e of elements) {
    const key = `${e.type[0]}${e.id}`, previous = objects.get(key);
    objects.set(key, previous ? { ...previous, ...e } : e);
  }
  for (const [key, e] of objects) {
    const lat = e.lat ?? e.center?.lat ?? (e.bounds && (e.bounds.minlat + e.bounds.maxlat) / 2);
    const lon = e.lon ?? e.center?.lon ?? (e.bounds && (e.bounds.minlon + e.bounds.maxlon) / 2);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const geometry = areaGeometry(e);
    // Replicate areas into every intersecting cell: their centre may be offscreen.
    if (geometry) {
      const coordinates = geometry.coordinates.flat(geometry.type === 'MultiPolygon' ? 2 : 1);
      const [w, s, east, n] = geometryBounds(coordinates);
      if (east < cell[0] * CELL || w >= (cell[0] + 1) * CELL || n < cell[1] * CELL || s >= (cell[1] + 1) * CELL) continue;
    } else if (Math.floor(lon / CELL) !== cell[0] || Math.floor(lat / CELL) !== cell[1]) continue;
    const row = [key, ...point({ lon, lat }), compactTags(e.tags)];
    if (geometry) row.push(geometry);
    features.push(row);
  }
  return features;
}

function packageCells() {
  const raw = path.join(work, 'raw'), publicDir = path.join(work, 'public'), out = path.join(publicDir, 'v1');
  fs.mkdirSync(out, { recursive: true });
  const manifest = { format: FORMAT, cell: CELL, built: new Date().toISOString(), cells: {} };
  let total = 0, bytes = 0, largest = 0, date = '';
  const buckets = new Map();
  for (const name of fs.readdirSync(raw).filter(f => f.endsWith('.json')).sort()) {
    const { cell, date: d, elements } = JSON.parse(fs.readFileSync(path.join(raw, name), 'utf8'));
    if (d && d > date) date = d;
    for (const row of packageFeatures(elements, cell)) {
      let targets = [cell];
      if (row[4]) {
        const g = row[4], coordinates = g.coordinates.flat(g.type === 'MultiPolygon' ? 2 : 1);
        const [w, s, e, n] = geometryBounds(coordinates);
        targets = [];
        for (let y = Math.floor(s / CELL); y <= Math.floor(n / CELL); y++) for (let x = Math.floor(w / CELL); x <= Math.floor(e / CELL); x++) targets.push([x, y]);
      }
      for (const target of targets) {
        const key = target.join('-');
        if (!buckets.has(key)) buckets.set(key, { cell: target, rows: new Map(), date: d });
        const bucket = buckets.get(key);
        if (row[4] || !bucket.rows.get(row[0])?.[4]) bucket.rows.set(row[0], row);
        if (d > bucket.date) bucket.date = d;
      }
    }
  }
  for (const { cell, rows, date: d } of buckets.values()) {
    const features = [...rows.values()];
    if (!features.length) continue;
    const text = JSON.stringify({ format: FORMAT, cell, date: d, features });
    fs.writeFileSync(path.join(out, `${cell[0]}-${cell[1]}.json`), text);
    manifest.cells[`${cell[0]}-${cell[1]}`] = features.length;
    total += features.length; bytes += text.length; largest = Math.max(largest, text.length);
  }
  manifest.date = date;
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(publicDir, '_headers'), `/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=86400\n`);
  console.log(`${Object.keys(manifest.cells).length} cells, ${total} objects, ${(bytes / 1e6).toFixed(1)} MB (largest ${(largest / 1e6).toFixed(2)} MB), OSM data of ${date} → ${out}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const command = args[0];
  if (command === 'harvest') await harvest();
  else if (command === 'package') packageCells();
  else { console.error('usage: seamarks.mjs harvest|package [--box W,S,E,N] [--work DIR]'); process.exit(2); }
}

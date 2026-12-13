#!/usr/bin/env node
// Aqua's seamark cells: every OpenStreetMap object with a seamark:type (lights,
// buoys, beacons, harbours, wrecks, rocks, anchorages…) and every marina in a
// box, fetched from Overpass in 2° × 2° cells and written for static hosting.
//
//   node tools/aqua/seamarks.mjs harvest [--box W,S,E,N] [--work DIR]
//   node tools/aqua/seamarks.mjs package [--work DIR]
//
// harvest keeps one raw Overpass answer per cell in DIR/raw (a cell already
// there is skipped, so an interrupted run resumes); a cell that times out is
// split into four 1° cells. package turns them into DIR/public/v1/<x>-<y>.json
// (x = floor(lon / 2), y = floor(lat / 2)), a manifest and the _headers file.
// Deploy DIR/public with workers/aqua-static/wrangler.jsonc.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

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

const query = ([w, s, e, n]) => `[out:json][timeout:180];(nwr["seamark:type"](${s},${w},${n},${e});nwr["leisure"="marina"](${s},${w},${n},${e}););out center tags;`;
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
    if (fs.existsSync(file)) continue;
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

function packageCells() {
  const raw = path.join(work, 'raw'), publicDir = path.join(work, 'public'), out = path.join(publicDir, 'v1');
  fs.mkdirSync(out, { recursive: true });
  const manifest = { format: FORMAT, cell: CELL, built: new Date().toISOString(), cells: {} };
  let total = 0, bytes = 0, largest = 0, date = '';
  for (const name of fs.readdirSync(raw).filter(f => f.endsWith('.json')).sort()) {
    const { cell, date: d, elements } = JSON.parse(fs.readFileSync(path.join(raw, name), 'utf8'));
    if (d && d > date) date = d;
    const seen = new Set(), features = [];
    for (const e of elements) {
      const key = `${e.type[0]}${e.id}`;
      if (seen.has(key)) continue; seen.add(key);
      const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      // Objects are kept in the cell that holds their point (ways by their centre).
      if (Math.floor(lon / CELL) !== cell[0] || Math.floor(lat / CELL) !== cell[1]) continue;
      features.push([key, Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6, compactTags(e.tags)]);
    }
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

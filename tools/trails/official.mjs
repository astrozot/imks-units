// Official trail networks from regional authorities, converted into one file
// of graded lines that TrailsProfile matches to OSM ways (--official). Each
// source maps its own categories onto the grades in TerraTrails.OFFICIAL
// (terra/trails.js), the list the app reads them from.
//
//   node tools/trails/official.mjs <work dir> [source ...]     # default: all sources
//
// Downloads go to <work dir>/official/<source>/ (refreshed when the source
// publishes a newer file); the result is <work dir>/official.lines and
// <work dir>/official.json (sources, dates, length per grade). Needs Node 22+
// (node:sqlite reads GeoPackages) and unzip.
//
// official.lines (big endian), per line: byte grade, int node count, then per
// node int x, int y in z14 tile units (2^26 around the world, as TrailsProfile).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
await import('../../terra/trails.js');
const { OFFICIAL } = globalThis.TerraTrails;
const grade = id => { const i = OFFICIAL.findIndex(o => o?.id === id); if (i < 1) throw new Error(`Unknown official grade ${id}`); return i; };

const UNITS = 2 ** 26;
const toUnits = (lon, lat) => [Math.round((lon + 180) / 360 * UNITS), Math.round((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * UNITS)];
const metres = (lat, units) => units * 40075016.686 / UNITS * Math.cos(lat * Math.PI / 180);

// --- GeoPackage geometry: header, then WKB (line strings, with or without Z) --------------
function* wkbLines(blob) {
  const b = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
  if (b[0] !== 0x47 || b[1] !== 0x50) throw new Error('Not a GeoPackage geometry');
  const envelope = [0, 32, 48, 48, 64][(b[3] >> 1) & 7];
  let p = 8 + envelope;
  function* read() {
    const le = b[p] === 1; p++;
    const u32 = () => { const v = le ? b.readUInt32LE(p) : b.readUInt32BE(p); p += 4; return v; };
    const f64 = () => { const v = le ? b.readDoubleLE(p) : b.readDoubleBE(p); p += 8; return v; };
    const raw = u32(), type = raw & 0xffff, iso = Math.floor(type / 1000), base = type % 1000;
    const dims = 2 + ((raw & 0x80000000) || iso === 1 || iso === 2 ? 1 : 0) + ((raw & 0x40000000) || iso === 2 || iso === 3 ? 1 : 0);
    if (base === 2) { const n = u32(), pts = []; for (let i = 0; i < n; i++) { const x = f64(), y = f64(); p += 8 * (dims - 2); pts.push([x, y]); } yield pts; }
    else if (base === 5) { for (let k = u32(); k > 0; k--) yield* read(); }
    else throw new Error(`Unexpected WKB geometry type ${raw}`);
  }
  yield* read();
}

// Swiss LV95 (EPSG:2056) to WGS84: swisstopo's approximate formulas (about 1 m),
// well inside the matching tolerance.
function lv95(e, n) {
  const y = (e - 2600000) / 1e6, x = (n - 1200000) / 1e6;
  const lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y;
  const lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x * x * x;
  return [lon * 100 / 36, lat * 100 / 36];
}

// Downloads url into file unless the copy there is as new (If-Modified-Since).
function download(url, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  execFileSync('curl', ['-fL', '--retry', '3', ...(fs.existsSync(file) ? ['-z', file] : []), '-o', file, url], { stdio: 'inherit' });
}

const SOURCES = {
  // swissTLM3D hiking trails (swisstopo, with the cantons and Swiss Hiking
  // Trails): every segment of the signed network in Switzerland and
  // Liechtenstein with its official category. Open use with attribution.
  switzerland: {
    label: 'swisstopo swissTLM3D Wanderwege',
    attribution: '© swisstopo',
    async *lines(dir) {
      const items = await (await fetch('https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swisstlm3d-wanderwege/items')).json();
      const item = items.features.sort((a, b) => b.properties.datetime.localeCompare(a.properties.datetime))[0];
      const asset = Object.values(item.assets).find(a => a.href.endsWith('.gpkg.zip'));
      const zip = path.join(dir, path.basename(asset.href));
      download(asset.href, zip);
      execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
      const gpkg = fs.readdirSync(dir).find(f => f.toLowerCase().endsWith('.gpkg'));
      this.date = item.properties.datetime.slice(0, 10);
      const CATEGORY = { Wanderweg: grade('ch-wanderweg'), Bergwanderweg: grade('ch-bergwanderweg'), Alpinwanderweg: grade('ch-alpinwanderweg') };
      const db = new DatabaseSync(path.join(dir, gpkg), { readOnly: true });
      // Ferries carry hiking trails across lakes: not a trail.
      for (const row of db.prepare("SELECT wanderwege, geom FROM tlm_strassen_strasse WHERE objektart <> 'Faehre'").iterate()) {
        const code = CATEGORY[row.wanderwege];
        if (!code) continue;
        for (const pts of wkbLines(row.geom)) yield { code, pts: pts.map(([e, n]) => lv95(e, n)) };
      }
      db.close();
    },
  },
};

// --- Main ---------------------------------------------------------------------------
const [work, ...names] = process.argv.slice(2);
if (!work) { console.error(`Usage: node tools/trails/official.mjs <work dir> [${Object.keys(SOURCES).join('|')} ...]`); process.exit(2); }
const chosen = names.length ? names : Object.keys(SOURCES);
for (const name of chosen) if (!SOURCES[name]) { console.error(`Unknown source ${name}`); process.exit(2); }
const outFile = path.join(work, 'official.lines'), fd = fs.openSync(`${outFile}.part`, 'w');
const summary = { built: new Date().toISOString(), sources: [] };
let chunk = [], size = 0;
const flush = () => { if (chunk.length) fs.writeSync(fd, Buffer.concat(chunk)); chunk = []; size = 0; };
for (const name of chosen) {
  const source = SOURCES[name], km = {};
  let lines = 0;
  for await (const { code, pts } of source.lines(path.join(work, 'official', name))) {
    const units = pts.map(([lon, lat]) => toUnits(lon, lat)).filter((q, i, all) => !i || q[0] !== all[i - 1][0] || q[1] !== all[i - 1][1]);
    if (units.length < 2) continue;
    const b = Buffer.alloc(5 + 8 * units.length);
    b[0] = code; b.writeInt32BE(units.length, 1);
    units.forEach(([x, y], i) => { b.writeInt32BE(x, 5 + 8 * i); b.writeInt32BE(y, 9 + 8 * i); });
    chunk.push(b); size += b.length; if (size > 1 << 24) flush();
    let length = 0; for (let i = 1; i < units.length; i++) length += Math.hypot(units[i][0] - units[i - 1][0], units[i][1] - units[i - 1][1]);
    km[OFFICIAL[code].id] = (km[OFFICIAL[code].id] || 0) + metres(pts[0][1], length) / 1000;
    lines++;
  }
  summary.sources.push({ name, label: source.label, attribution: source.attribution, date: source.date, lines, km: Object.fromEntries(Object.entries(km).map(([k, v]) => [k, Math.round(v)])) });
}
flush(); fs.closeSync(fd);
fs.renameSync(`${outFile}.part`, outFile);
fs.writeFileSync(path.join(work, 'official.json'), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary.sources));

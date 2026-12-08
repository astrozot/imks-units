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
// official.lines (big endian), per line: byte grade, byte matching radius in
// metres, int node count, then per node int x, int y in z14 tile units (2^26
// around the world, as TrailsProfile).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
await import('../../terra/trails.js');
const { OFFICIAL, SOURCES: ABOUT } = globalThis.TerraTrails;
const grade = id => { const i = OFFICIAL.findIndex(o => o?.id === id); if (i < 1) throw new Error(`Unknown official grade ${id}`); return i; };

const UNITS = 2 ** 26;
const toUnits = (lon, lat) => [Math.round((lon + 180) / 360 * UNITS), Math.round((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * UNITS)];
const metres = (lat, units) => units * 40075016.686 / UNITS * Math.cos(lat * Math.PI / 180);
// Matching radius (metres) unless a source gives one per line.
const RADIUS = 10;

// --- Coordinates ----------------------------------------------------------------------
// Swiss LV95 (EPSG:2056) to WGS84: swisstopo's approximate formulas (about 1 m).
function lv95(e, n) {
  const y = (e - 2600000) / 1e6, x = (n - 1200000) / 1e6;
  const lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y;
  const lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x * x * x;
  return [lon * 100 / 36, lat * 100 / 36];
}
// UTM (northern hemisphere, ETRS89/WGS84: GRS80 and WGS84 differ by < 0.1 mm here)
// to longitude/latitude, by Krüger's series (sub-millimetre).
function utm(zone) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, n = f / (2 - f), A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
  const beta = [n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96, n * n / 48 + n ** 3 / 15, 17 * n ** 3 / 480];
  const delta = [2 * n - 2 * n * n / 3 - 2 * n ** 3, 7 * n * n / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15];
  const lon0 = (zone * 6 - 183) * Math.PI / 180;
  return (e, northing) => {
    const xi = northing / (k0 * A), eta = (e - 500000) / (k0 * A);
    let xi1 = xi, eta1 = eta;
    for (let j = 1; j <= 3; j++) { xi1 -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); eta1 -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
    const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
    let lat = chi; for (let j = 1; j <= 3; j++) lat += delta[j - 1] * Math.sin(2 * j * chi);
    return [(lon0 + Math.atan2(Math.sinh(eta1), Math.cos(xi1))) * 180 / Math.PI, lat * 180 / Math.PI];
  };
}

// --- Files ------------------------------------------------------------------------------
// Downloads url into file unless the copy there is as new (If-Modified-Since).
function download(url, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  execFileSync('curl', ['-fL', '--retry', '3', '-sS', ...(fs.existsSync(file) ? ['-z', file] : []), '-o', file, url], { stdio: 'inherit' });
  return file;
}
const unzip = (zip, dir) => { execFileSync('unzip', ['-o', '-q', zip, '-d', dir]); return dir; };
const find = (dir, test) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { const hit = find(full, test); if (hit) return hit; } else if (test(entry.name)) return full;
  }
  return null;
};

// GeoPackage geometry: header, then WKB (line strings, with or without Z).
function* wkbLines(blob) {
  const b = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
  if (b[0] !== 0x47 || b[1] !== 0x50) throw new Error('Not a GeoPackage geometry');
  let p = 8 + [0, 32, 48, 48, 64][(b[3] >> 1) & 7];
  function* read() {
    const le = b[p] === 1; p++;
    const u32 = () => { const v = le ? b.readUInt32LE(p) : b.readUInt32BE(p); p += 4; return v; };
    const f64 = () => { const v = le ? b.readDoubleLE(p) : b.readDoubleBE(p); p += 8; return v; };
    const raw = u32(), type = raw & 0xffff, iso = Math.floor(type / 1000), base = type % 1000;
    const dims = 2 + ((raw & 0x80000000) || iso === 1 || iso === 3 ? 1 : 0) + ((raw & 0x40000000) || iso === 2 || iso === 3 ? 1 : 0);
    if (base === 2) { const n = u32(), pts = []; for (let i = 0; i < n; i++) { const x = f64(), y = f64(); p += 8 * (dims - 2); pts.push([x, y]); } yield pts; }
    else if (base === 5) { for (let k = u32(); k > 0; k--) yield* read(); }
    else throw new Error(`Unexpected WKB geometry type ${raw}`);
  }
  yield* read();
}

// Shapefile polylines (types 3, 13, 23) with their DBF records.
function* shapefile(shp, encoding = 'utf-8') {
  const s = fs.readFileSync(shp), d = fs.readFileSync(shp.replace(/\.shp$/i, '.dbf'));
  const count = d.readUInt32LE(4), headerLen = d.readUInt16LE(8), recLen = d.readUInt16LE(10), fields = [], text = new TextDecoder(encoding);
  for (let p = 32; d[p] !== 0x0d; p += 32) fields.push({ name: d.toString('latin1', p, p + 11).replace(/\0.*$/, ''), len: d[p + 16] });
  let p = 100;
  for (let i = 0; i < count && p < s.length; i++) {
    const length = s.readUInt32BE(p + 4) * 2, at = p + 8, type = s.readUInt32LE(at);
    p = at + length;
    let q = headerLen + i * recLen + 1; const record = {};
    for (const f of fields) { record[f.name] = text.decode(d.subarray(q, q + f.len)).trim(); q += f.len; }
    if (![3, 13, 23].includes(type)) continue;
    const parts = s.readUInt32LE(at + 36), points = s.readUInt32LE(at + 40), starts = [], lines = [];
    for (let k = 0; k < parts; k++) starts.push(s.readUInt32LE(at + 44 + 4 * k));
    const xy = at + 44 + 4 * parts;
    for (let k = 0; k < parts; k++) {
      const line = [];
      for (let j = starts[k]; j < (starts[k + 1] ?? points); j++) line.push([s.readDoubleLE(xy + 16 * j), s.readDoubleLE(xy + 16 * j + 8)]);
      lines.push(line);
    }
    yield { record, lines };
  }
}

// XML features, one at a time (files too large for one string): the text of
// each element closed by `end`.
async function* xmlChunks(file, end) {
  let buffer = '';
  for await (const chunk of fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 22 })) {
    buffer += chunk;
    let at;
    while ((at = buffer.indexOf(end)) >= 0) { yield buffer.slice(0, at + end.length); buffer = buffer.slice(at + end.length); }
  }
}
const tag = (xml, name) => { const m = new RegExp(`<(?:\\w+:)?${name}>([^<]*)<`).exec(xml); return m ? m[1].trim() : null; };
// gml:posList contents as [easting, northing] pairs: the larger value of a pair
// is the northing (UTM in these latitudes), whatever the server's axis order.
function* posLists(xml, dims = 2) {
  for (const m of xml.matchAll(/<gml:posList([^>]*)>([^<]*)</g)) {
    const v = m[2].trim().split(/\s+/).map(Number), k = +(/srsDimension="(\d)"/.exec(m[1])?.[1] || dims), pts = [];
    for (let i = 0; i + 1 < v.length; i += k) pts.push(v[i] > v[i + 1] ? [v[i + 1], v[i]] : [v[i], v[i + 1]]);
    yield pts;
  }
}

// ArcGIS feature service as GeoJSON in WGS84, page by page.
async function* arcgis(url, where = '1=1') {
  for (let offset = 0; ; ) {
    const query = new URLSearchParams({ where, outFields: '*', outSR: '4326', f: 'geojson', resultOffset: String(offset), resultRecordCount: '1000', orderByFields: 'OBJECTID' });
    const page = await (await fetch(`${url}/query?${query}`)).json();
    if (!page.features) throw new Error(`ArcGIS query failed: ${JSON.stringify(page).slice(0, 200)}`);
    yield* page.features;
    if (!page.features.length || !(page.exceededTransferLimit || page.properties?.exceededTransferLimit)) break;
    offset += page.features.length;
  }
}
const geojsonLines = g => !g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
const latest = dates => dates.filter(d => /^\d{4}-\d\d-\d\d/.test(d || '') && !d.startsWith('9999')).sort().at(-1)?.slice(0, 10);
const CAI = prefix => ({ T: grade(`${prefix}-t`), E: grade(`${prefix}-e`), EE: grade(`${prefix}-ee`), EEA: grade(`${prefix}-eea`) });

// --- Sources -----------------------------------------------------------------------------
// Each: lines(dir) yielding { code, pts: [[lon, lat]...], radius? } and setting
// this.date. Names, credits and licences are in TerraTrails.SOURCES (the app
// shows them), under the same keys.
const SOURCES = {
  // swissTLM3D hiking trails (swisstopo, with the cantons and Swiss Hiking
  // Trails): every segment of the signed network in Switzerland and
  // Liechtenstein with its official category.
  switzerland: {
    async *lines(dir) {
      const items = await (await fetch('https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swisstlm3d-wanderwege/items')).json();
      const item = items.features.sort((a, b) => b.properties.datetime.localeCompare(a.properties.datetime))[0];
      const asset = Object.values(item.assets).find(a => a.href.endsWith('.gpkg.zip'));
      unzip(download(asset.href, path.join(dir, path.basename(asset.href))), dir);
      this.date = item.properties.datetime.slice(0, 10);
      const CATEGORY = { Wanderweg: grade('ch-wanderweg'), Bergwanderweg: grade('ch-bergwanderweg'), Alpinwanderweg: grade('ch-alpinwanderweg') };
      const db = new DatabaseSync(find(dir, f => f.toLowerCase().endsWith('.gpkg')), { readOnly: true });
      // Ferries carry hiking trails across lakes: not a trail.
      for (const row of db.prepare("SELECT wanderwege, geom FROM tlm_strassen_strasse WHERE objektart <> 'Faehre'").iterate()) {
        const code = CATEGORY[row.wanderwege];
        if (code) for (const pts of wkbLines(row.geom)) yield { code, pts: pts.map(([e, n]) => lv95(e, n)) };
      }
      db.close();
    },
  },
  // Vorarlberg's hiking network (Land Vorarlberg, VoGIS): segments between
  // signposts with the category on the signs.
  vorarlberg: {
    async *lines(dir) {
      const file = download('https://vogis.cnv.at/geoserver/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=vogis:wander_wege&outputFormat=application/json&srsName=EPSG:4326', path.join(dir, 'wander_wege.json'));
      const { features } = JSON.parse(fs.readFileSync(file, 'utf8'));
      const CATEGORY = { 1: grade('vbg-wanderweg'), 2: grade('vbg-bergwanderweg'), 3: grade('vbg-alpinsteig') };
      this.date = latest(features.map(f => f.properties.datum));
      for (const f of features) { const code = CATEGORY[f.properties.weg_art]; if (code) for (const pts of geojsonLines(f.geometry)) yield { code, pts }; }
    },
  },
  // Rete Escursionistica Emilia-Romagna (with CAI): routes with CAI grades.
  'emilia-romagna': {
    async *lines(dir) {
      const file = download('https://servizigis.regione.emilia-romagna.it/wfs/rete_escursionistica?service=WFS&version=2.0.0&request=GetFeature&typeNames=Percorso_escursionistico', path.join(dir, 'percorsi.gml'));
      const CATEGORY = CAI('er'), toLonLat = utm(32), dates = [];
      for await (const xml of xmlChunks(file, '</wfs:member>')) {
        const code = CATEGORY[tag(xml, 'SIGLA_DIFFICOLTA')];
        dates.push(tag(xml, 'DATA_AGG'));
        if (code) for (const pts of posLists(xml, 3)) yield { code, pts: pts.map(([e, n]) => toLonLat(e, n)) };
      }
      this.date = latest(dates);
    },
  },
  // SAT's trail register (Trentino): routes with CAI grades; EEA-F/PD/D/MD are
  // via ferrata grades.
  trentino: {
    async *lines(dir) {
      const zip = download('https://sentieri.sat.tn.it/download/sentierisat.shp.zip', path.join(dir, 'sentierisat.shp.zip'));
      unzip(zip, dir);
      this.date = new Date(fs.statSync(zip).mtime).toISOString().slice(0, 10);
      const CATEGORY = CAI('sat'), toLonLat = utm(32);
      for (const { record, lines } of shapefile(find(dir, f => /\.shp$/i.test(f)), 'latin1')) {
        const code = CATEGORY[record.difficolta.replace(/^EEA-.*/, 'EEA')];
        if (code) for (const pts of lines) yield { code, pts: pts.map(([e, n]) => toLonLat(e, n)) };
      }
    },
  },
  // Rete Escursionistica Lombarda: routes with CAI grades, and vie ferrate.
  // Its geometry is known to be dated in places: a wider radius.
  lombardia: {
    async *lines(dir) {
      const zip = download('https://www.cartografia.servizirl.it/download/sentieri_rel.zip', path.join(dir, 'sentieri_rel.zip'));
      unzip(zip, dir);
      this.date = new Date(fs.statSync(zip).mtime).toISOString().slice(0, 10);
      const CATEGORY = { ...CAI('rel'), EA: grade('rel-eea') }, toLonLat = utm(32);
      for (const { record, lines } of shapefile(find(dir, f => f === 'Sentieri_percorsi.shp'))) {
        const code = CATEGORY[record.PERDIF];
        if (code) for (const pts of lines) yield { code, pts: pts.map(([e, n]) => toLonLat(e, n)), radius: 15 };
      }
      for (const { lines } of shapefile(find(dir, f => f === 'Vie_Ferrate.shp')))
        for (const pts of lines) yield { code: CATEGORY.EEA, pts: pts.map(([e, n]) => toLonLat(e, n)), radius: 15 };
    },
  },
  // Kartverket's national register of hiking routes (Turrutebasen): foot routes
  // with the DNT colour grade where one is set. Each line states its accuracy;
  // the radius follows it.
  norway: {
    async *lines(dir) {
      const zip = download('https://nedlasting.geonorge.no/geonorge/Friluftsliv/TurOgFriluftsruter/GML/Friluftsliv_0000_Norge_25833_TurOgFriluftsruter_GML.zip', path.join(dir, 'turruter.zip'));
      unzip(zip, dir);
      const CATEGORY = { G: grade('no-green'), B: grade('no-blue'), R: grade('no-red'), S: grade('no-black') }, toLonLat = utm(33), dates = [];
      for await (const xml of xmlChunks(find(dir, f => /\.gml$/i.test(f)), '</gml:featureMember>')) {
        if (!xml.includes('<app:Fotrute ')) continue;
        const code = CATEGORY[tag(xml, 'gradering')];
        dates.push(tag(xml, 'oppdateringsdato'));
        if (!code) continue;
        const accuracy = Number(tag(xml, 'nøyaktighet')) / 100;
        const radius = Math.round(Math.min(20, Math.max(RADIUS, 1.5 * (Number.isFinite(accuracy) ? accuracy : RADIUS))));
        for (const pts of posLists(xml)) yield { code, pts: pts.map(([e, n]) => toLonLat(e, n)), radius };
      }
      this.date = latest(dates);
    },
  },
  // Department of Conservation tracks (New Zealand) with their visitor
  // category. Much geometry is script-generated: a wider radius.
  'new-zealand': {
    async *lines() {
      // The asset subtype tells Great Walks from easy tramping tracks (one web category).
      const CATEGORY = { 'Short Walk': grade('nz-short-walk'), 'Short Walk (disabled)': grade('nz-short-walk'), 'Walking Track': grade('nz-walking-track'), 'Great Walk': grade('nz-great-walk'),
        'Easy Tramping Track': grade('nz-easy-tramping'), 'Tramping Track': grade('nz-tramping'), Route: grade('nz-route') };
      this.date = new Date().toISOString().slice(0, 10);
      for await (const f of arcgis('https://services1.arcgis.com/3JjYDyG3oajxU6HO/arcgis/rest/services/DOC_Tracks_Open_Data/FeatureServer/0')) {
        const code = CATEGORY[f.properties.SubObjectType];
        if (code) for (const pts of geojsonLines(f.geometry)) yield { code, pts, radius: 15 };
      }
    },
  },
};

// --- Main ---------------------------------------------------------------------------
const [work, ...names] = process.argv.slice(2);
if (!work) { console.error(`Usage: node tools/trails/official.mjs <work dir> [${Object.keys(SOURCES).join('|')} ...]`); process.exit(2); }
const chosen = names.length ? names : Object.keys(SOURCES);
for (const name of chosen) if (!SOURCES[name] || !ABOUT[name]) { console.error(`Unknown source ${name}`); process.exit(2); }
const outFile = path.join(work, 'official.lines'), fd = fs.openSync(`${outFile}.part`, 'w');
const summary = { built: new Date().toISOString(), sources: [] };
let chunk = [], size = 0;
const flush = () => { if (chunk.length) fs.writeSync(fd, Buffer.concat(chunk)); chunk = []; size = 0; };
for (const name of chosen) {
  const source = SOURCES[name], km = {};
  let lines = 0;
  for await (const { code, pts, radius = RADIUS } of source.lines(path.join(work, 'official', name))) {
    const units = pts.map(([lon, lat]) => toUnits(lon, lat)).filter((q, i, all) => !i || q[0] !== all[i - 1][0] || q[1] !== all[i - 1][1]);
    if (units.length < 2) continue;
    const b = Buffer.alloc(6 + 8 * units.length);
    b[0] = code; b[1] = radius; b.writeInt32BE(units.length, 2);
    units.forEach(([x, y], i) => { b.writeInt32BE(x, 6 + 8 * i); b.writeInt32BE(y, 10 + 8 * i); });
    chunk.push(b); size += b.length; if (size > 1 << 24) flush();
    let length = 0; for (let i = 1; i < units.length; i++) length += Math.hypot(units[i][0] - units[i - 1][0], units[i][1] - units[i - 1][1]);
    km[OFFICIAL[code].id] = (km[OFFICIAL[code].id] || 0) + metres(pts[0][1], length) / 1000;
    lines++;
  }
  const { name: label, credit: attribution, licence, area } = ABOUT[name];
  summary.sources.push({ name, label, attribution, licence, area, date: source.date, lines, km: Object.fromEntries(Object.entries(km).map(([k, v]) => [k, Math.round(v)])) });
  console.log(JSON.stringify(summary.sources.at(-1)));
}
flush(); fs.closeSync(fd);
fs.renameSync(`${outFile}.part`, outFile);
fs.writeFileSync(path.join(work, 'official.json'), JSON.stringify(summary, null, 1));

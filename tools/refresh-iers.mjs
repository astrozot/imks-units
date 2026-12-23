// Refresh the IERS Earth-orientation data the app uses: the measured ΔT
// table in js/astro.js and, for native refinement, the hosted
// finals2000A.all snapshot. Nothing is uploaded or deployed.
//
//   node tools/refresh-iers.mjs                    download, print the table
//   node tools/refresh-iers.mjs --write            also rewrite the ΔT table
//                                                  and data/iers-snapshot.json
//   node tools/refresh-iers.mjs --file finals2000A.all   use a local copy
//   node tools/refresh-iers.mjs --save path        keep the downloaded copy
//   node tools/refresh-iers.mjs --static release-root
//       add the new snapshot as hash-named chunks to release-root/v3 and
//       point release-root/v3/manifest.json at it, keeping the old one
//   node tools/refresh-iers.mjs --status           ages of the local table
//                                                  and the hosted snapshot
//
// Cadence: monthly, and at the latest when tests/iers-snapshot.mjs warns
// (observations older than 60 days; it fails after 120). After --static,
// stage and deploy the release as in workers/ephemeris-static/README.md.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {CHUNK_BYTES} from './prepare-static-data.mjs';
import {STATIC_DATA_URL} from '../js/precisionconfig.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SOURCES = ['https://maia.usno.navy.mil/ser7/finals2000A.all', 'https://datacenter.iers.org/data/9/finals2000A.all'];
const ROW = 188, FIRST_YEAR = 2011, LAST_LEAP = 37;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const isoOfMJD = (mjd) => new Date((mjd - 40587) * 864e5).toISOString().slice(0, 10);
// the year as astro.js reads it: Julian years from J2000
const yearOfMJD = (mjd) => 2000 + (mjd + 2400000.5 - 2451545) / 365.25;

// Rows of finals2000A.all: [MJD, observed, ΔT]. TAI − UTC is counted from
// 12 s at the start of the file (2 January 1973), one more at each jump of
// UT1 − UTC by about a second.
export function parseFinals(text) {
  if (text.length % ROW || text[ROW - 1] !== '\n') throw new Error('Not a fixed-width finals2000A.all file');
  const rows = [];
  let leap = 12, previous = null;
  for (let i = 0; i < text.length; i += ROW) {
    const line = text.slice(i, i + ROW), mjd = Number(line.slice(7, 15)), field = line.slice(58, 68);
    if (!Number.isInteger(mjd)) throw new Error(`Bad MJD at row ${i / ROW}`);
    if (!field.trim()) continue;
    const dut1 = Number(field), flag = line[57];
    if (!Number.isFinite(dut1) || Math.abs(dut1) > 1 || !'IP'.includes(flag)) throw new Error(`Bad UT1 − UTC at MJD ${mjd}`);
    if (previous) {
      if (mjd !== previous.mjd + 1) throw new Error(`Gap before MJD ${mjd}`);
      if (dut1 - previous.dut1 > 0.5) leap++;
      else if (Math.abs(dut1 - previous.dut1) > 0.1) throw new Error(`Jump of UT1 − UTC at MJD ${mjd}`);
    }
    rows.push([mjd, flag === 'I', 32.184 + leap - dut1]);
    previous = {mjd, dut1};
  }
  if (rows[0][0] !== 41684) throw new Error('Expected the file to begin on 2 January 1973');
  return {rows, leap};
}

// The ΔT table: on each Julian-epoch year from 2011, the last observed day,
// then the predictions to their end (linear between daily values).
export function deltaTTable({rows}) {
  const observed = rows.findLast((r) => r[1]), last = rows.at(-1), first = rows[0][0];
  const at = (mjd) => {
    const i = Math.floor(mjd) - first, f = mjd - Math.floor(mjd);
    return rows[i][2] + f * (rows[Math.min(i + 1, rows.length - 1)][2] - rows[i][2]);
  };
  const round = (x, n) => Number(x.toFixed(n));
  const nodes = [[round(yearOfMJD(observed[0]), 4), round(observed[2], 3)], [round(yearOfMJD(last[0]), 4), round(last[2], 3)]];
  for (let y = FIRST_YEAR; 2451545 - 2400000.5 + (y - 2000) * 365.25 < last[0]; y++) nodes.push([y, round(at(2451545 - 2400000.5 + (y - 2000) * 365.25), 3)]);
  nodes.sort((a, b) => a[0] - b[0]);
  return {nodes, observed: round(yearOfMJD(observed[0]), 4), lastObserved: isoOfMJD(observed[0]), lastPredicted: isoOfMJD(last[0])};
}

export function tableSource(table, fetched) {
  const pairs = table.nodes.map(([y, d]) => `[${y}, ${d}]`);
  const lines = [];
  for (let i = 0; i < pairs.length; i += 6) lines.push('  ' + pairs.slice(i, i + 6).join(', ') + ',');
  return `// ΔT from IERS Bulletin A (finals2000A.all of ${fetched}, written by
// tools/refresh-iers.mjs): on 1 January (Julian epochs) from ${FIRST_YEAR}, the last
// observed day (${table.lastObserved}), then the predictions to their end.
const DELTA_T_IERS = [
${lines.join('\n')}
];
const DELTA_T_OBSERVED = ${table.observed};`;
}
const TABLE = /\/\/ ΔT from IERS Bulletin A[\s\S]*?const DELTA_T_OBSERVED = [0-9.]+;/;

async function download() {
  for (const url of SOURCES) {
    try {
      const response = await fetch(url, {headers: {'User-Agent': 'coelum-data-tool'}});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return {text: await response.text(), url};
    } catch (error) { console.error(`${url}: ${error.message}`); }
  }
  throw new Error('No IERS source answered');
}

// The last observed day of a hosted snapshot, from its last two chunks.
export async function hostedStatus() {
  const manifest = await (await fetch(new URL('manifest.json', STATIC_DATA_URL))).json(), d = manifest.earthOrientation;
  const chunks = Math.ceil(d.bytes / manifest.chunkBytes), parts = [];
  for (const i of [chunks - 2, chunks - 1].filter((i) => i >= 0)) {
    const response = await fetch(new URL(`${d.path}/${String(i).padStart(6, '0')}.bin`, STATIC_DATA_URL));
    if (!response.ok) throw new Error(`Hosted chunk ${i}: HTTP ${response.status}`);
    parts.push(Buffer.from(await response.arrayBuffer()));
  }
  const tail = Buffer.concat(parts).toString('latin1'), start = (d.bytes - tail.length) % ROW ? ROW - (d.bytes - tail.length) % ROW : 0;
  const lines = tail.slice(start).split('\n').filter((l) => l.length === ROW - 1 && l.slice(58, 68).trim());
  const observed = lines.findLast((l) => l[57] === 'I'), predicted = lines.at(-1);
  return {manifestCreated: manifest.created, path: d.path, lastObserved: observed && isoOfMJD(Number(observed.slice(7, 15))), lastPredicted: predicted && isoOfMJD(Number(predicted.slice(7, 15)))};
}

// Add the snapshot to a static release's v3 catalogue as immutable chunks.
// The previous snapshot stays listed under retainedEarthOrientation, so
// stage-ephemeris-release.mjs keeps it for clients with an older manifest.
async function addToRelease(root, bytes, source) {
  const file = path.join(root, 'v3', 'manifest.json'), manifest = JSON.parse(await fs.readFile(file, 'utf8'));
  if (manifest.version !== 3 || manifest.chunkBytes !== CHUNK_BYTES) throw new Error('Expected a v3 static catalogue');
  const sha256 = sha(bytes), prefix = `iers/iers-${sha256}`, dir = path.join(root, 'v3', prefix);
  if (manifest.earthOrientation?.sha256 === sha256) return {unchanged: true, path: prefix};
  await fs.mkdir(dir, {recursive: true});
  const hashes = [];
  for (let offset = 0, i = 0; offset < bytes.length; offset += CHUNK_BYTES, i++) {
    const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
    hashes.push(Buffer.from(sha(chunk), 'hex'));
    await fs.writeFile(path.join(dir, `${String(i).padStart(6, '0')}.bin`), chunk);
  }
  const index = Buffer.concat(hashes);
  await fs.writeFile(path.join(dir, 'index.bin'), index);
  const descriptor = {path: prefix, bytes: bytes.length, sha256, md5: crypto.createHash('md5').update(bytes).digest('hex'), rowBytes: ROW, firstMJD: Number(bytes.subarray(7, 15).toString()), source, indexBytes: index.length, indexSha256: sha(index)};
  const retained = [...(manifest.retainedEarthOrientation ?? []), ...(manifest.earthOrientation ? [manifest.earthOrientation] : [])];
  const next = {...manifest, created: new Date().toISOString(), earthOrientation: descriptor, retainedEarthOrientation: retained};
  await fs.writeFile(file, JSON.stringify(next, null, 2) + '\n');
  return {path: prefix, chunks: hashes.length, retained: retained.map((d) => d.path)};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), option = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
  if (args.includes('--status')) {
    const astro = await fs.readFile(path.join(ROOT, 'js/astro.js'), 'utf8'), local = JSON.parse(await fs.readFile(path.join(ROOT, 'data/iers-snapshot.json'), 'utf8'));
    console.log(JSON.stringify({local: {lastObserved: local.lastObserved, lastPredicted: local.lastPredicted, tableMatches: astro.includes(`const DELTA_T_OBSERVED = ${local.observedYear};`)}, hosted: await hostedStatus()}, null, 2));
    process.exit(0);
  }
  const local = option('--file');
  const {text, url} = local ? {text: await fs.readFile(local, 'latin1'), url: SOURCES[0]} : await download();
  if (option('--save')) await fs.writeFile(option('--save'), text, 'latin1');
  const parsed = parseFinals(text), table = deltaTTable(parsed);
  if (parsed.leap !== LAST_LEAP) console.error(`TAI − UTC is now ${parsed.leap} s: add the leap second to LEAPS in js/precisionephem.js and to the TAI − UTC notes.`);
  const fetched = new Date().toISOString().slice(0, 10), source = tableSource(table, fetched);
  console.log(source);
  console.log(JSON.stringify({source: url, bytes: text.length, lastObserved: table.lastObserved, lastPredicted: table.lastPredicted, taiMinusUTC: parsed.leap}, null, 2));
  if (args.includes('--write')) {
    const file = path.join(ROOT, 'js/astro.js'), astro = await fs.readFile(file, 'utf8');
    if (!TABLE.test(astro)) throw new Error('ΔT table not found in js/astro.js');
    await fs.writeFile(file, astro.replace(TABLE, source));
    const snapshot = {about: 'Written by tools/refresh-iers.mjs: the IERS snapshot behind the ΔT table in js/astro.js.', source: url, fetched, sha256: sha(Buffer.from(text, 'latin1')), bytes: text.length, lastObserved: table.lastObserved, lastPredicted: table.lastPredicted, observedYear: table.observed, taiMinusUTC: parsed.leap};
    await fs.writeFile(path.join(ROOT, 'data/iers-snapshot.json'), JSON.stringify(snapshot, null, 1) + '\n');
    console.log('Wrote js/astro.js and data/iers-snapshot.json');
  }
  if (option('--static')) {
    const result = await addToRelease(option('--static'), Buffer.from(text, 'latin1'), url);
    console.log(JSON.stringify({release: option('--static'), ...result, next: 'node tools/stage-ephemeris-release.mjs, then deploy (workers/ephemeris-static/README.md)'}, null, 2));
  }
}

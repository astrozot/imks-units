// node zsummary.mjs <dir>: table of quadstudy.mjs runs (ZOOM levels):
// solved, wrong (focal off by >3 % or pointing off by >60 px, which
// refraction alone cannot explain), median and longest time.
import fs from 'node:fs';
const dir = process.argv[2] || 'z2out', MM = { ultra: 13, main: 26, tele: 77, z5: 120, z6: 150, z8: 200, z10: 260, z15: 390, z20: 520 };
const rows = [];
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort()) {
  const L = fs.readFileSync(`${dir}/${f}`, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  if (!L.length) continue;
  const { zoom, lens, sky } = L[0], ok = L.filter(r => r.ok), wrong = ok.filter(r => Math.abs(r.focal / MM[lens] - 1) > 0.03 || r.errPx > 60);
  const ms = L.map(r => r.ms).sort((a, b) => a - b), dets = L.map(r => r.dets).sort((a, b) => a - b);
  rows.push([zoom, lens, sky, `${ok.length}/${L.length}`, wrong.length, dets[L.length >> 1], ms[L.length >> 1], ms.at(-1)]);
}
rows.sort((a, b) => a[0] - b[0] || MM[a[1]] - MM[b[1]]);
console.log('zoom  lens   sky      solved  wrong  med.dets  med.ms  max.ms');
for (const r of rows) console.log(`${String(r[0]).padEnd(5)} ${r[1].padEnd(6)} ${r[2].padEnd(8)} ${r[3].padStart(6)} ${String(r[4]).padStart(6)} ${String(r[5]).padStart(9)} ${String(r[6]).padStart(7)} ${String(r[7]).padStart(7)}`);

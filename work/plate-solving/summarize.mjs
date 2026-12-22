import fs from 'node:fs';
process.chdir(new URL('.', import.meta.url).pathname);
const rows = fs.readdirSync('out').flatMap(f => fs.readFileSync('out/' + f, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)));
const groups = {};
for (const r of rows) (groups[`${r.lens} ${r.sky} ${r.hint}`] ||= []).push(r);
const med = a => { const s = a.filter(x => x !== null && Number.isFinite(x)).sort((p, q) => p - q); return s.length ? s[s.length >> 1] : null; };
const order = ['ultra', 'main', 'tele', 'scope'], so = ['city', 'suburb', 'cloudy', 'dark'], ho = ['good', 'poor', 'nohead', 'wrong'];
console.log('lens   sky     hint    n  solved wrong  starsMed detsMed errPxMed rmsMed solveMsMed/max detectMs');
for (const k of Object.keys(groups).sort((a, b) => { const A = a.split(' '), B = b.split(' '); return order.indexOf(A[0]) - order.indexOf(B[0]) || so.indexOf(A[1]) - so.indexOf(B[1]) || ho.indexOf(A[2]) - ho.indexOf(B[2]); })) {
  const g = groups[k], good = g.filter(r => r.ok && r.errPx < 3), bad = g.filter(r => r.ok && !(r.errPx < 3));
  const [l, s, h] = k.split(' ');
  console.log(`${l.padEnd(6)} ${s.padEnd(7)} ${h.padEnd(7)} ${String(g.length).padStart(2)} ${String(good.length).padStart(6)} ${String(bad.length).padStart(5)} ${String(med(g.map(r => r.stars))).padStart(9)} ${String(med(g.map(r => r.dets))).padStart(7)} ${String(med(good.map(r => r.errPx))).padStart(8)} ${String(med(good.map(r => r.rms))).padStart(6)} ${String(med(g.map(r => r.solveMs))).padStart(8)}/${Math.max(...g.map(r => r.solveMs))} ${med(g.map(r => r.detectMs))}`);
}

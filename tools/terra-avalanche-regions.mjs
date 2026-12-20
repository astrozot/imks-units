// Builds terra/avalanche-regions.js: simplified outlines of the EAWS avalanche
// warning micro-regions (regions.avalanches.org, the EAWS region geodata,
// CC BY 4.0), so Terra can tell which bulletin covers a point without
// downloading the 16 MB outline file. Only regions valid today are kept
// (the files also hold retired outlines, with an end_date). Each region's
// bulletins come from static.avalanche.report under the same key (AT-07,
// CH, IT-32-TN, …). Re-run when EAWS redraws regions (usually before a
// season).
// Borders are simplified once for both sides: each ring is cut into arcs
// where the set of rings sharing its vertices changes, and an arc met again
// (in either direction) gets the same simplified points, so neighbouring
// regions keep meeting without gaps or overlaps. (Where two services' own
// outlines do not meet exactly, their gap is in the source; regionAt falls
// back to the nearest region within ~2 km.)
// Usage: node tools/terra-avalanche-regions.mjs
import { writeFileSync } from 'node:fs';

const LIST = 'https://regions.avalanches.org/';
const TOLERANCE = 0.005; // degrees, about 400–550 m
const today = new Date().toISOString().slice(0, 10);
const index = await (await fetch(LIST)).text();
const keys = [...new Set([...index.matchAll(/micro-regions\/([A-Za-z0-9-]+)_micro-regions\.geojson\.json/g)].map(m => m[1]))].sort();

// Douglas–Peucker on [lon, lat] pairs (degrees, longitude scaled by the
// latitude's cosine so the tolerance is about the same in both directions).
function simplify(ring, tolerance) {
  if (ring.length < 5) return ring;
  const k = Math.cos(ring[0][1] * Math.PI / 180), keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = ring[a], [bx, by] = ring[b], dx = (bx - ax) * k, dy = by - ay, len = Math.hypot(dx, dy);
    let worst = -1, far = 0;
    for (let i = a + 1; i < b; i++) {
      const px = (ring[i][0] - ax) * k, py = ring[i][1] - ay;
      const d = len ? Math.abs(dx * py - dy * px) / len : Math.hypot(px, py);
      if (d > far) { far = d; worst = i; }
    }
    if (far > tolerance) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
  }
  return ring.filter((_, i) => keep[i]);
}
const vkey = ([lon, lat]) => `${lon.toFixed(7)},${lat.toFixed(7)}`;
const same = (a, b) => vkey(a) === vkey(b);
// Every valid region of every service, rings without their closing point.
const sources = [];
for (const key of keys) {
  const response = await fetch(`${LIST}micro-regions/${key}_micro-regions.geojson.json`);
  if (!response.ok) { console.warn(key, `HTTP ${response.status}`); continue; }
  const features = (await response.json()).features.filter(({ properties: p }) => (!p.start_date || p.start_date <= today) && (!p.end_date || p.end_date > today));
  const regions = [];
  for (const { properties, geometry } of features) {
    if (!geometry) continue;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    regions.push({ id: properties.id, rings: polygons.flat().map(r => { const open = r.slice(); while (open.length > 1 && same(open[0], open.at(-1))) open.pop(); return open; }).filter(r => r.length >= 3) });
  }
  sources.push({ key, regions });
}
// The rings using each vertex.
const users = new Map();
let ringId = 0;
for (const { regions } of sources) for (const region of regions) for (const ring of region.rings) {
  ring.id = ringId++;
  for (const v of ring) { const k = vkey(v); const list = users.get(k); if (!list) users.set(k, [ring.id]); else if (list.at(-1) !== ring.id) list.push(ring.id); }
}
const membership = v => [...new Set(users.get(vkey(v)))].sort((a, b) => a - b).join(' ');
// An arc's simplified points, the same whichever ring and direction meets it.
const arcs = new Map();
function simplifyArc(arc) {
  const keys = arc.map(vkey), n = keys.length;
  const flip = keys[0] > keys[n - 1] || (keys[0] === keys[n - 1] && n > 2 && keys[1] > keys[n - 2]);
  const canonical = flip ? arc.slice().reverse() : arc, id = (flip ? keys.slice().reverse() : keys).join(';');
  if (!arcs.has(id)) arcs.set(id, simplify(canonical, TOLERANCE));
  const done = arcs.get(id);
  return flip ? done.slice().reverse() : done;
}
function simplifyRing(ring) {
  const n = ring.length, m = ring.map(membership);
  let cuts = [];
  for (let i = 0; i < n; i++) if (m[i] !== m[(i + n - 1) % n] || m[i] !== m[(i + 1) % n]) cuts.push(i);
  // No border change along it: cut at its lowest vertex (the same for any ring sharing all of it).
  if (!cuts.length) { let low = 0; for (let i = 1; i < n; i++) if (vkey(ring[i]) < vkey(ring[low])) low = i; cuts = [low]; }
  const out = [];
  for (let c = 0; c < cuts.length; c++) {
    const from = cuts[c], to = cuts[(c + 1) % cuts.length], arc = [];
    for (let i = from; ; i = (i + 1) % n) { arc.push(ring[i]); if (arc.length > 1 && i === to) break; }
    out.push(...simplifyArc(arc).slice(0, -1));
  }
  return out.length >= 3 ? [...out, out[0]] : [];
}
const out = [];
let points = 0;
for (const { key, regions: list } of sources) {
  const regions = [];
  for (const { id, rings: source } of list) {
    const rings = source.map(simplifyRing).filter(r => r.length >= 4)
      .map(r => r.flatMap(([lon, lat]) => [+lon.toFixed(3), +lat.toFixed(3)]));
    if (!rings.length) continue;
    const xs = rings.flatMap(r => r.filter((_, i) => i % 2 === 0)), ys = rings.flatMap(r => r.filter((_, i) => i % 2 === 1));
    regions.push({ id, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], rings });
    points += rings.reduce((n, r) => n + r.length / 2, 0);
  }
  if (!regions.length) continue;
  const bbox = [0, 1, 2, 3].map(i => (i < 2 ? Math.min : Math.max)(...regions.map(r => r.bbox[i])));
  out.push({ key, bbox, regions });
  console.log(key, regions.length, 'regions');
}
const text = `// Generated by tools/terra-avalanche-regions.mjs on ${today} from the EAWS
// avalanche warning regions (regions.avalanches.org, CC BY 4.0), simplified
// to about 500 m, shared borders alike. key: the bulletin file at
// static.avalanche.report; rings are flat [lon, lat, …] lists, holes listed
// as rings too (even-odd rule).
globalThis.TERRA_AVALANCHE_REGIONS = ${JSON.stringify(out)};
`;
writeFileSync(new URL('../terra/avalanche-regions.js', import.meta.url), text);
console.log(out.length, 'bulletin areas,', points, 'points,', (text.length / 1024).toFixed(0), 'KB');

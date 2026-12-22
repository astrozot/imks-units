// Stars for the study: the built-in chart stars (to V 6, js/stardata.js)
// plus data/stars-10.bin (V 6…10). J2000 unit vectors and V, brightest first.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const REPO = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
const RAD = Math.PI / 180;

export async function loadCatalog(limit = 10) {
  const { CHART_STARS } = await import(`${REPO}/js/stardata.js`);
  const rows = [];
  for (const s of CHART_STARS) if (Number.isFinite(s[3])) rows.push([s[1], s[2], s[3], s[9] || (s[10] || '').split('|')[0]]);
  if (limit > 6) {
    const buf = fs.readFileSync(`${REPO}/data/stars-10.bin`);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const [, , T, n] = new Uint32Array(ab, 0, 5);
    const box = new Float32Array(ab, 20, 4 * T);
    let o = 20 + 16 * T;
    const start = new Uint32Array(ab, o, T + 1); o += 4 * (T + 1);
    o += 4 * n; // TYC
    const ra = new Uint16Array(ab, o, n); o += 2 * n;
    const dec = new Uint16Array(ab, o, n); o += 2 * n;
    o += 6 * n; // pm, plx
    const mag = new Uint8Array(ab, o, n);
    for (let t = 0; t < T; t++) {
      const [a, d, sa, sd] = box.subarray(4 * t, 4 * t + 4);
      for (let j = start[t]; j < start[t + 1]; j++) {
        const v = mag[j] / 20;
        if (v > limit) break; // tiles are brightest first
        rows.push([a + ra[j] / 65535 * sa, d + dec[j] / 65535 * 3, v]);
      }
    }
  }
  rows.sort((p, q) => p[2] - q[2]);
  const N = rows.length, xyz = new Float64Array(3 * N), v = new Float32Array(N), name = rows.map(r => r[3] || '');
  rows.forEach(([a, d, m], i) => {
    const ca = Math.cos(a * RAD), sa = Math.sin(a * RAD), cd = Math.cos(d * RAD), sd = Math.sin(d * RAD);
    xyz[3 * i] = cd * ca; xyz[3 * i + 1] = cd * sa; xyz[3 * i + 2] = sd; v[i] = m;
  });
  return { N, xyz, v, name };
}

// J2000 → apparent horizon frame [east, north, up] for latitude lat and
// local sidereal time lst (degrees), with refraction and extinction
// (k mag/airmass). Precession, aberration, nutation are left out: the
// simulator and the solver share the same frame (the app has them).
export function toHorizon(cat, lat, lst, { minAlt = -1, k = 0.25, maxMag = 99 } = {}) {
  const sl = Math.sin(lat * RAD), cl = Math.cos(lat * RAD), cL = Math.cos(lst * RAD), sL = Math.sin(lst * RAD);
  const out = [], { xyz, v } = cat;
  for (let i = 0; i < cat.N; i++) {
    if (v[i] > maxMag) break;
    const x = xyz[3 * i], y = xyz[3 * i + 1], z = xyz[3 * i + 2];
    // hour-angle frame: H = LST − RA
    const xh = x * cL + y * sL, yh = -(y * cL - x * sL); // cos dec cos H, cos dec sin H
    const up = sl * z + cl * xh, north = cl * z - sl * xh, east = -yh;
    const alt = Math.asin(Math.max(-1, Math.min(1, up))) / RAD;
    if (alt < minAlt) continue;
    const r = refraction(alt), a2 = (alt + r) * RAD, h = Math.hypot(east, north) || 1e-12;
    const ca = Math.cos(a2);
    const airmass = 1 / (Math.sin(Math.max(alt, 0.5) * RAD) + 0.025 * Math.exp(-11 * Math.sin(Math.max(alt, 0.5) * RAD)));
    out.push({ e: [east / h * ca, north / h * ca, Math.sin(a2)], m: v[i] + k * (airmass - 1), v: v[i], alt, i });
  }
  out.sort((p, q) => p.m - q.m);
  return out;
}
// Bennett (degrees, for the true altitude), standard conditions.
export const refraction = alt => alt < -1.5 ? 0 : 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * RAD) / 60;

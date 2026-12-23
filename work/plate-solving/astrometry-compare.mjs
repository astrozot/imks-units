// Two plate solutions of one photo compared at the same pixels (for
// astrometry.mjs and tests/platesolve-astrometry.mjs): Coelum's camera
// (platesolve.js) against another solution's sky, given as directions at
// the points (astropy's) or as a TAN-SIP WCS (evaluated by avm.js).
//
// Pixels are Coelum's: continuous, pixel i spanning [i, i + 1) from the
// top left. The other solution's WCS takes FITS pixels X = x + 0.5,
// Y = y + 0.5 (rows from the top, as the detections were given to it).
import { project, unproject } from '../../js/platesolve.js';
import { wcsSky } from '../../js/avm.js';

const RAD = Math.PI / 180, ARCSEC = 3600 / RAD, PROBE = 8;
const angle = (a, b) => Math.atan2(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);

// The grid: 33 points along the long side (fewer along the short one) from
// the first pixel's centre to the last, the frame's centre among them; then
// four probes PROBE px left, right, above and below the centre.
export function grid(W, H) {
  const nx = W >= H ? 33 : 2 * Math.round(16 * W / H) + 1, ny = H > W ? 33 : 2 * Math.round(16 * H / W) + 1, out = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push([0.5 + i * (W - 1) / (nx - 1), 0.5 + j * (H - 1) / (ny - 1)]);
  out.push([W / 2 - PROBE, H / 2], [W / 2 + PROBE, H / 2], [W / 2, H / 2 - PROBE], [W / 2, H / 2 + PROBE]);
  return out;
}

// A FITS header (card → value, as astrometry.net writes it) → avm.js's
// WCS object.
export function headerWcs(h) {
  const terms = (name) => {
    const out = [];
    for (const [k, v] of Object.entries(h)) { const m = k.match(new RegExp(`^${name}_(\\d+)_(\\d+)$`)); if (m) out.push([+m[1], +m[2], +v]); }
    return out;
  };
  const sip = /SIP/.test(h.CTYPE1) ? { order: h.A_ORDER, a: terms('A'), b: terms('B'), ap: terms('AP'), bp: terms('BP') } : null;
  return { crval: [h.CRVAL1, h.CRVAL2], crpix: [h.CRPIX1, h.CRPIX2], cd: [[h.CD1_1, h.CD1_2], [h.CD2_1, h.CD2_2]], sip };
}

// Position angle (degrees, east of north) of b seen from a.
function positionAngle(a, b) {
  const ra = Math.atan2(a[1], a[0]), dec = Math.asin(a[2]);
  const north = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)], east = [-Math.sin(ra), Math.cos(ra), 0];
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  return Math.atan2(v[0] * east[0] + v[1] * east[1], v[0] * north[0] + v[1] * north[1] + v[2] * north[2]) / RAD;
}

const REGIONS = ['all', 'centre', 'top', 'bottom', 'left', 'right', 'corners', 'stars'];
const regionsOf = (x, y, W, H) => {
  const u = x / W, v = y / H, band = 0.1, out = ['all'];
  const edges = [v < band && 'top', v > 1 - band && 'bottom', u < band && 'left', u > 1 - band && 'right'].filter(Boolean);
  if (edges.length === 2) out.push('corners'); else out.push(...edges);
  if (Math.abs(u - 0.5) < 0.25 && Math.abs(v - 0.5) < 0.25) out.push('centre');
  return out;
};
const median = a => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const round = (v, d) => +v.toFixed(d);

// cam: Coelum's camera (in the photo's full-size pixels); stars: its
// matched stars [[x, y]]; other: the other solution's directions at
// grid(W, H) then the stars, or a WCS object. Per region: the number of
// points, the median and largest difference in pixels and arcseconds;
// the centre's separation (″), the scales (″/px, Coelum then the other)
// and the roll difference (degrees, the other minus Coelum's).
export function compare(cam, stars, other) {
  const { W, H } = cam, g = grid(W, H), points = [...g, ...stars];
  const theirs = Array.isArray(other) ? other : points.map(([x, y]) => wcsSky(other, x + 0.5, y + 0.5));
  const acc = Object.fromEntries(REGIONS.map(k => [k, { px: [], arcsec: [] }]));
  points.forEach(([x, y], k) => {
    if (k >= g.length - 4 && k < g.length) return;
    const e = theirs[k], mine = unproject(cam, x, y), p = project(cam, e);
    const px = p ? Math.hypot(p[0] - x, p[1] - y) : Infinity, as = angle(mine, e) * ARCSEC;
    for (const r of k < g.length ? regionsOf(x, y, W, H) : ['stars']) { acc[r].px.push(px); acc[r].arcsec.push(as); }
  });
  const regions = {};
  for (const k of REGIONS) {
    const { px, arcsec } = acc[k];
    if (px.length) regions[k] = { n: px.length, medianPx: round(median(px), 3), maxPx: round(Math.max(...px), 3), medianArcsec: round(median(arcsec), 1), maxArcsec: round(Math.max(...arcsec), 1) };
  }
  // The centre (the grid's middle point), scale and roll from the probes.
  const c = (g.length - 4) >> 1, probes = g.length - 4;
  const mineAt = k => unproject(cam, ...g[k]);
  const scale = at => (angle(at(probes), at(probes + 1)) + angle(at(probes + 2), at(probes + 3))) / (4 * PROBE) * ARCSEC;
  const roll = at => positionAngle(at(c), at(probes + 2));
  let dRoll = roll(k => theirs[k]) - roll(mineAt);
  dRoll = ((dRoll + 540) % 360) - 180;
  return {
    centre: round(angle(theirs[c], mineAt(c)) * ARCSEC, 2),
    scale: [round(scale(mineAt), 4), round(scale(k => theirs[k]), 4)],
    roll: round(dRoll, 5),
    regions,
  };
}

// Predicted star positions ([x, y] or null) against detections [[x, y]]:
// mutual nearest pairs within `radius` px, inside the frame. { n, rms,
// median, max (px), mean [dx, dy] (a shift: 0 when the pixel conventions
// agree), regions { centre, edges (the outer tenth, corners included):
// { n, rms } } }.
export function scored(predicted, dets, W, H, radius) {
  const P = predicted.filter(p => p && p[0] >= 0 && p[1] >= 0 && p[0] < W && p[1] < H);
  const nearest = (p, list) => { let best = -1, bd = radius; list.forEach((q, k) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; best = k; } }); return best; };
  const pairs = [];
  const by = { centre: [], edges: [] };
  P.forEach((p, i) => {
    const k = nearest(p, dets);
    if (k < 0 || nearest(dets[k], P) !== i) return;
    pairs.push([dets[k][0] - p[0], dets[k][1] - p[1]]);
    const r = regionsOf(p[0], p[1], W, H), d = Math.hypot(...pairs.at(-1));
    if (r.includes('centre')) by.centre.push(d);
    if (r.length > 1 && !r.includes('centre')) by.edges.push(d);
  });
  const d = pairs.map(([x, y]) => Math.hypot(x, y)), n = pairs.length;
  const rms = a => a.length ? round(Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length), 3) : null;
  return {
    regions: { centre: { n: by.centre.length, rms: rms(by.centre) }, edges: { n: by.edges.length, rms: rms(by.edges) } },
    n, rms: n ? round(Math.sqrt(d.reduce((a, v) => a + v * v, 0) / n), 3) : NaN, median: round(median(d), 3), max: n ? round(Math.max(...d), 3) : NaN,
    mean: [0, 1].map(j => n ? round(pairs.reduce((a, p) => a + p[j], 0) / n, 3) : NaN),
  };
}

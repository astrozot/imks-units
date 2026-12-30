// The Earth as a globe seen from far away (orthographic projection): places to
// points of a view and back, and lines as SVG paths. Used by Coelum's eclipse
// maps (eclipsemap.js) and Terra's maps of the past (terra/paleo-view.js).

const RAD = Math.PI / 180;

// The projection on a view: centered on (lat0, lon0), s pixels per Earth
// radius, W × H; a point is [x, y, visible]
function projector({ lat0, lon0, s }, W, H) {
  const c0 = Math.cos(lat0 * RAD), s0 = Math.sin(lat0 * RAD);
  return ([lat, lon]) => {
    const c = Math.cos(lat * RAD), dl = (lon - lon0) * RAD;
    const x = c * Math.sin(dl), y = c0 * Math.sin(lat * RAD) - s0 * c * Math.cos(dl), z = s0 * Math.sin(lat * RAD) + c0 * c * Math.cos(dl);
    return [W / 2 + s * x, H / 2 - s * y, z >= 0];
  };
}

// The point [lat, lon] at (x, y) of a view (as in projector), or null off
// the Earth
function unproject({ lat0, lon0, s }, W, H, x, y) {
  const X = (x - W / 2) / s, Y = (H / 2 - y) / s, q = X * X + Y * Y;
  if (q > 1) return null;
  const Z = Math.sqrt(1 - q), c0 = Math.cos(lat0 * RAD), s0 = Math.sin(lat0 * RAD);
  const lon = lon0 + Math.atan2(X, c0 * Z - s0 * Y) / RAD;
  return [Math.asin(c0 * Y + s0 * Z) / RAD, ((lon % 360) + 540) % 360 - 180];
}

// The control points of the Bézier from b to c of a centripetal
// Catmull–Rom curve through a, b, c, e: no loops nor overshoots where the
// points are unevenly spaced, and the same at any zoom
function bezier(a, b, c, e) {
  const d1 = Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])), d2 = Math.sqrt(Math.hypot(c[0] - b[0], c[1] - b[1]));
  const d3 = Math.sqrt(Math.hypot(e[0] - c[0], e[1] - c[1]));
  const c1 = d1 < 1e-9 ? b : [0, 1].map((k) => (d1 * d1 * c[k] - d2 * d2 * a[k] + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * b[k]) / (3 * d1 * (d1 + d2)));
  const c2 = d3 < 1e-9 ? c : [0, 1].map((k) => (d3 * d3 * b[k] - d2 * d2 * e[k] + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * c[k]) / (3 * d3 * (d3 + d2)));
  return [c1, c2];
}
const fx = (x) => x.toFixed(1);
const curve = (a, b, c, e) => { const [c1, c2] = bezier(a, b, c, e); return `C${fx(c1[0])} ${fx(c1[1])} ${fx(c2[0])} ${fx(c2[1])} ${fx(c[0])} ${fx(c[1])}`; };
// the points without repeats
const distinct = (pts) => pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);

// an SVG path of lines, broken where they go behind the Earth; smooth:
// curves through the points
function linesPath(lines, P, smooth = false, viewport = null) {
  let d = "";
  const run = (all) => {
    const pts = distinct(all);
    if (pts.length < 2) return;
    d += `M${fx(pts[0][0])} ${fx(pts[0][1])}`;
    for (let i = 0; i + 1 < pts.length; i++) {
      d += smooth ? curve(pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]) : `L${fx(pts[i + 1][0])} ${fx(pts[i + 1][1])}`;
    }
  };
  for (const line of lines) {
    let pts = [], previous = null;
    for (const p of line) {
      const q = P(p);
      // Detailed world coasts contain many off-screen points at high zoom.
      // Drop segments wholly beyond one viewport edge, preserving crossings.
      const outside = viewport && previous?.[2] && ((previous[0] < 0 && q[0] < 0) || (previous[1] < 0 && q[1] < 0) || (previous[0] > viewport[0] && q[0] > viewport[0]) || (previous[1] > viewport[1] && q[1] > viewport[1]));
      if (q[2] && !outside) {
        if (viewport && !pts.length && previous?.[2]) pts.push(previous);
        pts.push(q);
      } else { run(pts); pts = []; }
      previous = q;
    }
    run(pts);
  }
  return d;
}

export { RAD, projector, unproject, linesPath, curve, distinct, fx };

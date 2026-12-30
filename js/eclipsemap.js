// The map of a solar eclipse: the Earth as a globe (orthographic), the
// night at the greatest phase, the coastlines, the path of totality (or of
// the annular phase) with its central line, the limits of the partial
// eclipse, the point of greatest eclipse and a place; from the track of
// eclipseTrack() in astro.js.

import { geoLines } from "./geolines.js";
import { RAD, projector, unproject, linesPath, curve, distinct, fx } from "./orthographic.js";

const coastLines = new Map();
// Use the detailed geographic coast at high zoom, with generalized views
// of the same source when their displacement is smaller than a screen pixel.
function geographicLines(levels, scale, radius) {
  const tolerance = 6371000 / Math.max(1, radius) * .65;
  const level = levels.find(level => level.tolerance <= tolerance) || levels.at(-1);
  if (!coastLines.has(level)) {
    coastLines.set(level, level.lines.map(line => {
      const points = []; let lon = 0, lat = 0;
      for (let i = 0; i < line.length; i += 2) {
        lon += line[i]; lat += line[i + 1]; points.push([lat / scale, lon / scale]);
      }
      return points;
    }));
  }
  return coastLines.get(level);
}

const unit = ([lat, lon]) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];

// a smooth closed SVG path through points already projected (x, y)
function closedPath(all) {
  const pts = distinct(all), n = pts.length;
  if (n < 3) return "";
  let d = `M${fx(pts[0][0])} ${fx(pts[0][1])}`;
  for (let i = 0; i < n; i++) d += curve(pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]);
  return d + "z";
}

// The night side: the visible part of the hemisphere away from the Sun,
// bounded by the terminator and the limb
function nightPath(sun, view, W, H, P) {
  const s = unit(sun), cx = W / 2, cy = H / 2, R = view.s;
  const center = unit([view.lat0, view.lon0]), dc = center[0] * s[0] + center[1] * s[1] + center[2] * s[2];
  // two axes across the Sun's direction: the terminator
  const a0 = Math.abs(s[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let a = [s[1] * a0[2] - s[2] * a0[1], s[2] * a0[0] - s[0] * a0[2], s[0] * a0[1] - s[1] * a0[0]];
  const an = Math.hypot(...a);
  a = a.map((x) => x / an);
  const b = [s[1] * a[2] - s[2] * a[1], s[2] * a[0] - s[0] * a[2], s[0] * a[1] - s[1] * a[0]];
  const pts = [];
  for (let i = 0; i < 360; i += 2) {
    const q = [0, 1, 2].map((k) => Math.cos(i * RAD) * a[k] + Math.sin(i * RAD) * b[k]);
    pts.push(P([Math.asin(q[2]) / RAD, Math.atan2(q[1], q[0]) / RAD]));
  }
  const vis = pts.map((p) => p[2]);
  if (!vis.some(Boolean)) return dc < 0 ? `M${cx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0z` : "";
  // the visible arc of the terminator, from where it leaves the limb
  const start = vis.findIndex((v, i) => v && !vis[(i + vis.length - 1) % vis.length]);
  const arc = [];
  for (let i = 0; i < pts.length && start >= 0; i++) {
    const p = pts[(start + i) % pts.length];
    if (!p[2]) break;
    arc.push(p);
  }
  if (arc.length < 2) return "";
  const A = arc[0], B = arc[arc.length - 1];
  // back along the limb from B to A, on the side of the night
  const angA = Math.atan2(A[1] - cy, A[0] - cx), angB = Math.atan2(B[1] - cy, B[0] - cx);
  const anti = P([-sun[0], sun[1] + 180]);
  const dir = (from, to, sign) => {
    let d = to - from;
    while (sign > 0 && d < 0) d += 2 * Math.PI;
    while (sign < 0 && d > 0) d -= 2 * Math.PI;
    return d;
  };
  // the limb goes the way of the antisolar direction
  const toward = Math.atan2(anti[1] - cy, anti[0] - cx);
  const d1 = dir(angB, angA, 1), mid1 = angB + d1 / 2;
  const sign = Math.cos(mid1 - toward) > Math.cos(mid1 + Math.PI - toward) ? 1 : -1;
  const d = dir(angB, angA, sign);
  let path = `M${arc.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("L")}`;
  for (let i = 1; i <= 48; i++) {
    const t = angB + (d * i) / 48;
    path += `L${(cx + R * Math.cos(t)).toFixed(1)} ${(cy + R * Math.sin(t)).toFixed(1)}`;
  }
  return path + "z";
}

// A time in hours (UTC, from 0h of the day) as HH:MM; as HHh for the lines
// of whole hours
const p2 = (n) => String(n).padStart(2, "0");
function hm(h) {
  const m = ((Math.round(h * 60) % 1440) + 1440) % 1440;
  return `${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
}
const hourText = (m, h) => (m.step && m.step < 1 ? hm(h) : `${p2(((Math.round(h) % 24) + 24) % 24)}h`);

// The map in an SVG of W × H for the view (centered on lat0, lon0, s pixels
// per Earth radius); place: [latitude, longitude] or null; at: the shadow
// at a moment (shadowMap() in astro.js), drawn with the night then instead
// of the hours
function mapSVG(m, W, H, view, place = null, at = null, overlay = null, annotationsOnly = false) {
  const P = projector(view, W, H), R = view.s, cx = W / 2, cy = H / 2;
  const f1 = (x) => x.toFixed(1);
  let svg = annotationsOnly ? `<rect width="${W}" height="${H}" fill="transparent" pointer-events="all"/><circle class="map-sea" style="fill:none" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(R)}"/>` : `<rect class="map-bg" width="${W}" height="${H}" rx="10"/><circle class="map-sea" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(R)}"/>`;
  const grid = [];
  for (let lat = -60; lat <= 60; lat += 30) grid.push(Array.from({ length: 73 }, (_, i) => [lat, -180 + 5 * i]));
  for (let lon = -180; lon < 180; lon += 30) grid.push(Array.from({ length: 37 }, (_, i) => [-90 + 5 * i, lon]));
  if (!annotationsOnly) svg += `<path class="map-grid" d="${linesPath(grid, P)}"/>`;
  if (!annotationsOnly && (at || m.sun)) svg += `<path class="map-night" d="${nightPath(at ? at.sun : m.sun, view, W, H, P)}"/>`;
  // the points behind the Earth brought to its edge
  const edgeP = (p) => {
    const [x, y, v] = P(p);
    if (v) return [x, y];
    const r = Math.hypot(x - cx, y - cy) || 1;
    return [cx + ((x - cx) * R) / r, cy + ((y - cy) * R) / r];
  };
  const ring = (l) => (l.some((p) => P(p)[2]) ? `M${distinct(l.map(edgeP)).map(([x, y]) => `${fx(x)} ${fx(y)}`).join("L")}z` : "");
  // the penumbra darker where more of the Sun is covered, one shade over
  // the other
  if (!annotationsOnly && at) for (const p of at.partial) svg += `<path class="map-shade${p.m ? "" : " edge"}" d="${ring(p.line)}"/>`;
  if (!annotationsOnly && overlay) svg += overlay(P, view, W, H);
  // Coasts and borders once loaded (geolines.js): callers redraw then.
  const geo = geoLines();
  if (!annotationsOnly && geo) svg += `<path class="map-countries" d="${linesPath(geographicLines(geo.countries, geo.countryScale, R), P, false, [W, H])}"/><path class="map-coast" d="${linesPath(geographicLines(geo.coast, geo.coastScale, R), P, false, [W, H])}"/>`;
  // the limits of the partial eclipse (older results: the outline of where
  // it is seen)
  if (!annotationsOnly) svg += `<path class="map-partial${at ? " faint" : ""}" d="${linesPath(m.outline || [...m.penN, ...m.penS], P, true)}"/>`;
  // the band of the central phase: smooth closed outlines
  const bands = (m.band || []).filter((b) => Array.isArray(b?.[0]) && b.some((p) => P(p)[2]));
  if (!annotationsOnly && bands.length) svg += `<path class="map-path${at ? " faint" : ""}" d="${bands.map((b) => closedPath(b.map(edgeP))).join("")}"/>`;
  if (!annotationsOnly) svg += `<path class="map-center" d="${linesPath(m.center, P, true)}"/>`;
  const mark = (p, cls, r = 4) => {
    const [x, y, v] = P(p);
    return v ? `<circle class="${cls}" cx="${fx(x)}" cy="${fx(y)}" r="${r}"/>` : "";
  };
  if (at) {
    // the umbra (or antumbra), and a ring around it to see it when small
    if (at.umbra) {
      if (!annotationsOnly) svg += `<path class="map-umbra ${at.umbra.kind}" d="${ring(at.umbra.line)}"/>`;
      if (at.umbra.center) svg += mark(at.umbra.center, `map-umbra-ring ${at.umbra.kind}`, 7);
    }
    if (place) svg += mark(place, "map-place");
    return svg;
  }
  // the hours (UTC) when the partial eclipse begins and ends, labeled at
  // the visible middle of each line; the maximum at sunrise or sunset
  const label = (line, text, cls) => {
    const vis = line.map(P).filter((p) => p[2] && p[0] > 12 && p[0] < W - 12 && p[1] > 10 && p[1] < H - 6);
    if (!vis.length) return "";
    const [x, y] = vis[Math.floor(vis.length / 2)];
    return `<text class="map-label ${cls}" x="${f1(x)}" y="${f1(y)}" text-anchor="middle">${text}</text>`;
  };
  for (const [kind, cls] of [["begin", "map-begin"], ["end", "map-end"]]) {
    for (const [h, lines] of m[kind] || []) {
      if (!annotationsOnly) svg += `<path class="${cls}" d="${linesPath(lines, P, true)}"/>`;
      for (const line of lines) if (line.length > 8) svg += label(line, hourText(m, h), cls);
    }
  }
  // where it begins, is greatest and ends at sunrise or sunset
  if (m.rise) {
    if (!annotationsOnly) svg += `<path class="map-horizon faint" d="${linesPath([...m.rise.begin, ...m.rise.end], P, true)}"/>`;
    if (!annotationsOnly) svg += `<path class="map-horizon" d="${linesPath(m.rise.max, P, true)}"/>`;
  } else if (m.horizon && !annotationsOnly) svg += `<path class="map-horizon" d="${linesPath(m.horizon, P)}"/>`;
  // the times on the central line, every half hour (or tick)
  const tick = m.tick || 0.5;
  for (const seg of m.center) {
    for (let i = 1; i < seg.length; i++) {
      const [a, b] = [seg[i - 1], seg[i]];
      if (a.length < 3 || Math.floor(a[2] / tick) === Math.floor(b[2] / tick)) continue;
      const [x, y, v] = P(b);
      if (!v) continue;
      const text = hm(Math.floor(b[2] / tick) * tick);
      svg += `<circle class="map-tick" cx="${f1(x)}" cy="${f1(y)}" r="1.8"/><text class="map-label map-time" x="${f1(x + 5)}" y="${f1(y - 4)}">${text}</text>`;
    }
  }
  if (m.greatest) svg += mark(m.greatest, "map-greatest");
  if (place) svg += mark(place, "map-place");
  return svg;
}

// the view of the whole Earth, centered on the greatest eclipse
function mapView(m, W, H) {
  const [lat0, lon0] = m.greatest || m.place || [0, 0];
  return { lat0, lon0, s: Math.min(W, H) / 2 - 8 };
}

export { mapSVG, mapView, unproject, linesPath, hm, hourText };

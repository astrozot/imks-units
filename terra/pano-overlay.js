// The panorama's outline and names, drawn over the view, the camera or a
// photo (on screen, or into the photo itself at its own resolution): the
// skyline as a thin line, and names stacked above their points with leader
// lines, as on panorama boards. `unit` scales every size (1: CSS pixels);
// `blur` the shadows alone, which ignore the canvas's transform (a preview
// drawn scaled down passes its scale).
import { atLeast } from '../js/textsize.js';
import { terrainFeatureGroup } from '../js/terrainfeatures.js';

const RAD = Math.PI / 180;
// Label colours over sky and terrain (white halo-less text on a dark shadow).
export const LABEL_COLORS = { peaks: '#ffffff', settlements: '#f1e3ff', water: '#cfe6ff', cabins: '#ffd9d4' };
export const DOT_COLORS = { peaks: '#f6d58e', settlements: '#c9a6f2', water: '#7fbcff', cabins: '#ff8b7e' };

// The skyline (the terrain's profile, every 0.1°). project: a direction
// ([east, north, up]) → { x, y } or null.
export function drawSkyline(g, project, profile, { unit = 1, blur = 1, hidden = null } = {}) {
  strokeSkyline(g, skylineOf(project, profile, { hidden }), { unit, blur });
}
// Its lines, each a list of points.
export function skylineOf(project, profile, { hidden = null } = {}) {
  const lines = []; let line = null;
  for (let i = 0; i <= profile.length; i++) {
    const e = profile[i % profile.length], a = i * 360 / profile.length * RAD;
    const v = [Math.sin(a) * Math.cos(e * RAD), Math.cos(a) * Math.cos(e * RAD), Math.sin(e * RAD)], p = e > -89 && !hidden?.(v, Infinity) ? project(v) : null;
    if (!p) { line = null; continue; }
    if (line) line.push(p); else lines.push(line = [p]);
  }
  return lines;
}
export function strokeSkyline(g, lines, { unit = 1, blur = 1 } = {}) {
  g.save(); g.lineWidth = 1.4 * unit; g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,255,255,.85)'; g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 2 * unit * blur;
  g.beginPath();
  for (const line of lines) line.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y));
  g.stroke(); g.restore();
}

// How strongly the name of what fog hides is still drawn.
const HIDDEN_NAME = .6;
// The labels worth placing, best first: the selected one, skyline summits,
// then higher, then nearer; then villages, huts and water. vectorOf(f):
// the label's direction (raised with the eye); the box [left, top, right,
// bottom] where points may lie. seen(v, distance): 0 to 1, how well fog and rain
// let its point be seen; names of what they hide come last, and are drawn dimmed.
export function labelCandidates(labels, project, { enabled = {}, selected = null, vectorOf = f => f.vector, box, groups = null, hidden = null, seen = null }) {
  const [left, top, right, bottom] = box, out = [];
  for (const f of labels) {
    const group = terrainFeatureGroup(f);
    if ((enabled[group] === false || (groups && !groups.includes(group))) && f.key !== selected) continue;
    if (f.distance < 150 && f.key !== selected) continue; // the summit or village you stand on
    const v = vectorOf(f), p = project(v);
    if (!p || hidden?.(v, f.distance) || p.x < left + 4 || p.x > right - 4 || p.y < top || p.y > bottom) continue;
    const score = f.key === selected ? -1e9 : group === 'peaks' ? -(f.skyline ? 1e6 : 0) - (f.elevation || 0) + f.distance / 400 : group === 'settlements' ? 2e5 + f.distance : group === 'cabins' ? 3e5 + f.distance : 4e5 + f.distance;
    const clear = f.key === selected ? 1 : seen?.(v, f.distance) ?? 1;
    out.push({ f, group, ...p, score: score + (clear < .05 ? 1e7 : 0), ...(clear < 1 ? { alpha: HIDDEN_NAME + (1 - HIDDEN_NAME) * clear } : {}) });
  }
  return out.sort((a, b) => a.score - b.score);
}

// A label's point.
export function drawDot(g, { x, y, group }, { unit: u = 1, chosen = false } = {}) {
  g.fillStyle = DOT_COLORS[group]; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1.5 * u;
  g.beginPath(); g.arc(x, y, (chosen ? 4.5 : 3) * u, 0, Math.PI * 2); g.stroke(); g.fill();
}

// Around the place searched: a golden ring.
export function drawTarget(g, { x, y }) {
  g.save();
  for (const [style, width] of [['rgba(0,0,0,.5)', 5], ['#ffd76a', 2.5]]) { g.strokeStyle = style; g.lineWidth = width; g.beginPath(); g.arc(x, y, 14, 0, Math.PI * 2); g.stroke(); }
  g.restore();
}
// The way to the place searched, while the view follows the phone: a red ring with an arrow
// (guidemarker.js), as Coelum's, and `text` centred at [x, y].
export function drawGuide(g, marker, text, [x, y]) {
  g.save(); g.lineCap = g.lineJoin = 'round'; g.shadowColor = '#000'; g.shadowBlur = 3; g.strokeStyle = '#ff5555'; g.lineWidth = 3;
  g.translate(marker.x, marker.y);
  g.beginPath(); g.arc(0, 0, marker.ring, 0, Math.PI * 2); g.stroke();
  if (!marker.acquired) {
    g.rotate(marker.bearing * RAD); g.translate(marker.ring + 7, 0);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(18, 0); g.moveTo(10, -8); g.lineTo(18, 0); g.lineTo(10, 8); g.stroke();
  }
  g.restore();
  g.save(); g.font = '600 13px system-ui, -apple-system, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(2 * x - 16, g.measureText(text).width + 22);
  g.fillStyle = 'rgba(15,25,22,.72)'; g.beginPath(); g.roundRect(x - w / 2, y - 13, w, 26, 13); g.fill();
  g.fillStyle = '#fff'; g.fillText(text, x, y + .5, w - 16);
  g.restore();
}

// Names in a photo: `base` ('name': as many as there is room for, or 'off') for
// all but those in `chosen` (key → 'name' or 'off'), which are placed first, and
// always. others: the points without their name too, to be tapped or taken, where
// they are not too close together. Returns placeLabels's result, those points
// among its hits with { dot: true }.
export function drawNames(g, candidates, { base, chosen, box, unit = 1, blur = 1, limit, others = false, placements = new Map() }) {
  const named = candidates.filter(c => (chosen.get(c.f.key) ?? base) === 'name').map(c => ({ ...c, must: chosen.get(c.f.key) === 'name' })).sort((a, b) => b.must - a.must || a.score - b.score);
  const result = placeLabels(g, named, { box, unit, blur, placements, limit: Math.max(limit, named.filter(c => c.must).length) });
  if (!others) return result;
  const shown = new Set(result.hits.map(h => h.f.key));
  g.save(); g.lineWidth = 1.5 * unit; g.strokeStyle = 'rgba(0,0,0,.6)'; g.fillStyle = 'rgba(255,255,255,.8)';
  for (const c of candidates) {
    if (shown.has(c.f.key) || result.hits.some(h => Math.hypot(h.x - c.x, h.y - c.y) < 16 * unit)) continue;
    g.beginPath(); g.arc(c.x, c.y, 2.5 * unit, 0, Math.PI * 2); g.stroke(); g.fill();
    result.hits.push({ f: c.f, group: c.group, box: null, x: c.x, y: c.y, dot: true });
  }
  g.restore();
  return result;
}
// A picture's `unit`, `long` pixels on its long side, for lines and names as
// large as they were on the screen, where that side was `shown` pixels.
export const imageUnit = (long, shown) => long / Math.max(480, shown);

// Places and draws up to `limit` labels without overlaps, each at the level
// (a row above its point) it had before where possible. One that `must` be
// shown and has no such room is moved to the side, then below its point, then
// put where it covers the others least. Returns { hits:
// [{ f, group, box, x, y }], placements: key → level, placed }.
export function placeLabels(g, candidates, { box, unit = 1, blur = 1, selected = null, placements = new Map(), limit = 20 }) {
  const [left, top, right, bottom] = box, u = unit;
  const boxes = [], leaders = [], next = new Map(), hits = [], drawn = [];
  const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const font = (weight, size) => `${weight} ${size * u}px system-ui, -apple-system, sans-serif`;
  g.save(); g.textBaseline = 'alphabetic';
  for (const c of candidates) {
    if (drawn.length >= limit) break;
    const name = c.f.name.split(/ - | \/ /)[0] || c.f.name, chosen = c.f.key === selected;
    const sub = c.group === 'peaks' && Number.isFinite(c.f.elevation) ? ` ${Math.round(c.f.elevation)}` : '';
    g.font = font(chosen ? 700 : 600, 13); const w1 = g.measureText(name).width;
    g.font = font(500, atLeast(11)); const w2 = sub ? g.measureText(sub).width : 0;
    const width = w1 + w2 + 4 * u, prior = placements.get(c.f.key);
    // Its text at a baseline, beginning at x; the leader goes up or down to it.
    const put = (baseline, from, level = null) => {
      const x = Math.max(left + 4 * u, Math.min(right - width - 4 * u, from)), below = baseline > c.y;
      return { x, baseline, level, below, box: [x - 3 * u, baseline - 14 * u, x + width + 3 * u, baseline + 4 * u], leader: below ? [c.x - u, c.y + 3 * u, c.x + u, baseline - 13 * u] : [c.x - u, baseline + 4 * u, c.x + u, c.y - 3 * u] };
    };
    const up = level => c.y - (16 + level * 17) * u, down = level => c.y + (26 + level * 17) * u, start = c.x - 3 * u;
    const free = s => !boxes.some(o => overlaps(s.box, o)) && !leaders.some(l => overlaps(s.box, l)) && !boxes.some(o => overlaps(s.leader, o));
    let spot = null;
    const levels = [...Array(14).keys()];
    if (prior !== undefined) { levels.splice(levels.indexOf(prior), 1); levels.unshift(prior); }
    for (const level of levels) {
      if (up(level) - 13 * u < top) continue;
      const s = put(up(level), start, level); if (free(s)) { spot = s; break; }
    }
    if (!spot && c.must) {
      const sides = [start, c.x - width / 2, c.x - width + 3 * u], tries = [];
      for (let level = 0; level < 24; level++) if (up(level) - 13 * u >= top) for (const x of sides) tries.push(put(up(level), x));
      for (let level = 0; level < 24; level++) if (down(level) + 4 * u <= bottom) for (const x of sides) tries.push(put(down(level), x));
      if (!tries.length) tries.push(put(Math.max(top + 14 * u, Math.min(bottom - 4 * u, c.y)), start));
      const covered = s => boxes.reduce((sum, o) => sum + overlap(s.box, o), 0);
      spot = tries.find(free) || tries.find(s => !covered(s)) || tries.reduce((a, b) => covered(b) < covered(a) ? b : a);
    }
    if (!spot) continue;
    boxes.push(spot.box); leaders.push(spot.leader); if (spot.level !== null) next.set(c.f.key, spot.level);
    drawn.push({ c, spot, name, sub, w1, chosen });
    hits.push({ f: c.f, group: c.group, box: spot.box, x: c.x, y: c.y });
  }
  // Leaders and points, then the text over them.
  for (const { c, spot, chosen } of drawn) {
    g.globalAlpha = c.alpha ?? 1;
    const [from, to] = spot.below ? [spot.baseline - 13 * u, c.y + 2 * u] : [spot.baseline + 4 * u, c.y - 2 * u];
    for (const [style, line] of [['rgba(0,0,0,.45)', 3 * u], [chosen ? '#ffd76a' : 'rgba(255,255,255,.85)', u]]) { g.strokeStyle = style; g.lineWidth = line; g.beginPath(); g.moveTo(c.x, from); g.lineTo(c.x, to); g.stroke(); }
    drawDot(g, c, { unit: u, chosen });
  }
  // A soft shadow, readable on bright sky and dark slopes.
  g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = 4 * u * blur;
  for (const { c, spot, name, sub, w1, chosen } of drawn) {
    g.globalAlpha = c.alpha ?? 1;
    g.font = font(chosen ? 700 : 600, 13); g.fillStyle = chosen ? '#ffd76a' : LABEL_COLORS[c.group];
    g.fillText(name, spot.x, spot.baseline);
    if (sub) { g.font = font(500, atLeast(11)); g.fillStyle = 'rgba(255,255,255,.8)'; g.fillText(sub, spot.x + w1 + 2 * u, spot.baseline); }
  }
  g.restore();
  return { hits, placements: next, placed: drawn.length };
}

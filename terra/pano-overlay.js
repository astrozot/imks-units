// The panorama's outline and names, drawn over the view, the camera or a
// photo (on screen, or into the photo itself at its own resolution): the
// skyline as a thin line, and names stacked above their points with leader
// lines, as on panorama boards. `unit` scales every size (1: CSS pixels);
// `blur` the shadows alone, which ignore the canvas's transform (a preview
// drawn scaled down passes its scale).
import { terrainFeatureGroup } from '../js/terrainfeatures.js';

const RAD = Math.PI / 180;
// Label colours over sky and terrain (white halo-less text on a dark shadow).
export const LABEL_COLORS = { peaks: '#ffffff', settlements: '#f1e3ff', water: '#cfe6ff', cabins: '#ffd9d4' };
export const DOT_COLORS = { peaks: '#f6d58e', settlements: '#c9a6f2', water: '#7fbcff', cabins: '#ff8b7e' };

// The skyline (the terrain's profile, every 0.1°). project: a direction
// ([east, north, up]) → { x, y } or null.
export function drawSkyline(g, project, profile, { unit = 1, blur = 1, hidden = null } = {}) {
  g.save(); g.lineWidth = 1.4 * unit; g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,255,255,.85)'; g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 2 * unit * blur;
  g.beginPath(); let pen = false;
  for (let i = 0; i <= profile.length; i++) {
    const e = profile[i % profile.length], a = i * 360 / profile.length * RAD;
    const v = [Math.sin(a) * Math.cos(e * RAD), Math.cos(a) * Math.cos(e * RAD), Math.sin(e * RAD)], p = e > -89 && !hidden?.(v, Infinity) ? project(v) : null;
    if (!p) { pen = false; continue; }
    if (pen) g.lineTo(p.x, p.y); else { g.moveTo(p.x, p.y); pen = true; }
  }
  g.stroke(); g.restore();
}

// The labels worth placing, best first: the selected one, skyline summits,
// then higher, then nearer; then villages, huts and water. vectorOf(f):
// the label's direction (raised with the eye); the box [left, top, right,
// bottom] where points may lie.
export function labelCandidates(labels, project, { enabled = {}, selected = null, vectorOf = f => f.vector, box, groups = null, hidden = null }) {
  const [left, top, right, bottom] = box, out = [];
  for (const f of labels) {
    const group = terrainFeatureGroup(f);
    if ((enabled[group] === false || (groups && !groups.includes(group))) && f.key !== selected) continue;
    if (f.distance < 150) continue; // the summit or village you stand on
    const v = vectorOf(f), p = project(v);
    if (!p || hidden?.(v, f.distance) || p.x < left + 4 || p.x > right - 4 || p.y < top || p.y > bottom) continue;
    const score = f.key === selected ? -1e9 : group === 'peaks' ? -(f.skyline ? 1e6 : 0) - (f.elevation || 0) + f.distance / 400 : group === 'settlements' ? 2e5 + f.distance : group === 'cabins' ? 3e5 + f.distance : 4e5 + f.distance;
    out.push({ f, group, ...p, score });
  }
  return out.sort((a, b) => a.score - b.score);
}

// A label's point.
export function drawDot(g, { x, y, group }, { unit: u = 1, chosen = false } = {}) {
  g.fillStyle = DOT_COLORS[group]; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1.5 * u;
  g.beginPath(); g.arc(x, y, (chosen ? 4.5 : 3) * u, 0, Math.PI * 2); g.stroke(); g.fill();
}

// Places and draws up to `limit` labels without overlaps, each at the level
// (a row above its point) it had before where possible. Returns { hits:
// [{ f, group, box, x, y }], placements: key → level, placed }.
export function placeLabels(g, candidates, { box, unit = 1, blur = 1, selected = null, placements = new Map(), limit = 20 }) {
  const [left, top, right] = box, u = unit;
  const boxes = [], leaders = [], next = new Map(), hits = [];
  const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const font = (weight, size) => `${weight} ${size * u}px system-ui, -apple-system, sans-serif`;
  g.save(); g.textBaseline = 'alphabetic';
  let placed = 0;
  for (const c of candidates) {
    if (placed >= limit) break;
    const name = c.f.name.split(/ - | \/ /)[0] || c.f.name, chosen = c.f.key === selected;
    const sub = c.group === 'peaks' && Number.isFinite(c.f.elevation) ? ` ${Math.round(c.f.elevation)}` : '';
    g.font = font(chosen ? 700 : 600, 13); const w1 = g.measureText(name).width;
    g.font = font(500, 11); const w2 = sub ? g.measureText(sub).width : 0;
    const width = w1 + w2 + 4 * u, prior = placements.get(c.f.key);
    let spot = null;
    const levels = [...Array(14).keys()];
    if (prior !== undefined) { levels.splice(levels.indexOf(prior), 1); levels.unshift(prior); }
    for (const level of levels) {
      const baseline = c.y - (16 + level * 17) * u; if (baseline - 13 * u < top) continue;
      const x = Math.max(left + 4 * u, Math.min(right - width - 4 * u, c.x - 3 * u)), b = [x - 3 * u, baseline - 14 * u, x + width + 3 * u, baseline + 4 * u];
      const leader = [c.x - u, baseline + 4 * u, c.x + u, c.y - 3 * u];
      if (boxes.some(o => overlaps(b, o)) || leaders.some(l => overlaps(b, l)) || boxes.some(o => overlaps(leader, o))) continue;
      spot = { x, baseline, box: b, leader, level }; break;
    }
    if (!spot) continue;
    placed++; boxes.push(spot.box); leaders.push(spot.leader); next.set(c.f.key, spot.level);
    // Leader and point.
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 3 * u; g.beginPath(); g.moveTo(c.x, spot.baseline + 4 * u); g.lineTo(c.x, c.y - 2 * u); g.stroke();
    g.strokeStyle = chosen ? '#ffd76a' : 'rgba(255,255,255,.85)'; g.lineWidth = u; g.beginPath(); g.moveTo(c.x, spot.baseline + 4 * u); g.lineTo(c.x, c.y - 2 * u); g.stroke();
    drawDot(g, c, { unit: u, chosen });
    // Text with a soft shadow, readable on bright sky and dark slopes.
    g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = 4 * u * blur;
    g.font = font(chosen ? 700 : 600, 13); g.fillStyle = chosen ? '#ffd76a' : LABEL_COLORS[c.group];
    g.fillText(name, spot.x, spot.baseline);
    if (sub) { g.font = font(500, 11); g.fillStyle = 'rgba(255,255,255,.8)'; g.fillText(sub, spot.x + w1 + 2 * u, spot.baseline); }
    g.shadowBlur = 0;
    hits.push({ f: c.f, group: c.group, box: spot.box, x: c.x, y: c.y });
  }
  g.restore();
  return { hits, placements: next, placed };
}

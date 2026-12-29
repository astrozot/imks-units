// Map pictograms drawn on demand with Canvas 2D, so the map needs no sprite
// server (and works offline). Names: 'peak', 'saddle', 'poi-<subclass>',
// 'place-<type>[-fav]' (your saved places, see places.js), 'fix-<badge>' (your
// corrections, see corrections.js).
import { LODGING } from './model.js';
import { placeType, FAVOURITE_COLOR } from './places.js';
const SCALE = 2;
const KINDS = {
  drinking_water: ['#1d6fc4', 'drop'], water_point: ['#1d6fc4', 'drop'], spring: ['#3b9bd8', 'spring'],
  alpine_hut: ['#c3362d', 'hut'], wilderness_hut: ['#b0533a', 'hut'], shelter: ['#8a5a2b', 'shelter'],
  camp_site: ['#3f7d3a', 'tent'], picnic_site: ['#3f7d3a', 'table'], viewpoint: ['#7448b0', 'view'],
  toilets: ['#6b6f73', 'wc'], bicycle_repair_station: ['#6a3fc1', 'bike'], bicycle_rental: ['#6a3fc1', 'bike'],
  information: ['#9a6b1f', 'info'], guidepost: ['#9a6b1f', 'post'], parking: ['#2f62a8', 'parking'],
  waterfall: ['#2b84c6', 'wave'], cave_entrance: ['#5b4b3d', 'cave'], restaurant: ['#c8701e', 'fork'],
  ...Object.fromEntries(LODGING.map(kind => [kind, ['#a3475f', 'bed']])),
};
export const poiColor = kind => KINDS[kind]?.[0] || '#5a6b55';

function glyph(g, shape, s) {
  g.fillStyle = g.strokeStyle = '#fff'; g.lineWidth = 1.6 * SCALE; g.lineCap = g.lineJoin = 'round';
  const c = s / 2, u = s / 22;
  const path = (...points) => { g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(c + x * u, c + y * u) : g.moveTo(c + x * u, c + y * u))); };
  switch (shape) {
    case 'drop': case 'spring':
      g.beginPath(); g.moveTo(c, c - 6 * u); g.bezierCurveTo(c + 5 * u, c, c + 4.5 * u, c + 5.5 * u, c, c + 5.5 * u); g.bezierCurveTo(c - 4.5 * u, c + 5.5 * u, c - 5 * u, c, c, c - 6 * u); g.fill();
      if (shape === 'spring') { g.strokeStyle = '#3b9bd8'; g.lineWidth = SCALE; g.beginPath(); g.arc(c, c + 2 * u, 1.6 * u, 0, Math.PI * 2); g.stroke(); }
      break;
    case 'hut': path([-5.5, 0], [0, -5.5], [5.5, 0]); g.stroke(); g.fillRect(c - 3.5 * u, c, 7 * u, 5 * u); break;
    case 'shelter': path([-6, 1], [0, -5], [6, 1]); g.stroke(); path([-4, 1], [-4, 5]); g.stroke(); path([4, 1], [4, 5]); g.stroke(); break;
    case 'tent': path([-6, 5], [0, -5], [6, 5], [-6, 5]); g.fill(); g.fillStyle = '#3f7d3a'; path([-1.5, 5], [0, 1], [1.5, 5]); g.fill(); break;
    case 'table': path([-6, -1], [6, -1]); g.stroke(); path([-4, 5], [-2, -1], [2, -1], [4, 5]); g.stroke(); break;
    case 'view': {
      g.beginPath();
      for (let i = 0; i < 10; i++) { const r = (i % 2 ? 2.6 : 6) * u, a = -Math.PI / 2 + i * Math.PI / 5; g[i ? 'lineTo' : 'moveTo'](c + r * Math.cos(a), c + r * Math.sin(a)); }
      g.closePath(); g.fill(); break;
    }
    case 'wc': case 'info': case 'parking': {
      g.font = `700 ${(shape === 'wc' ? 8 : 12) * u}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(shape === 'wc' ? 'WC' : shape === 'info' ? 'i' : 'P', c, c + .6 * u); break;
    }
    case 'bike': g.lineWidth = 1.3 * SCALE; for (const x of [-3.6, 3.6]) { g.beginPath(); g.arc(c + x * u, c + 2 * u, 2.8 * u, 0, Math.PI * 2); g.stroke(); } path([-3.6, 2], [-1, -3], [3, -3], [3.6, 2]); g.stroke(); break;
    case 'post': path([0, 6], [0, -6]); g.stroke(); path([0, -5], [5, -5], [6.5, -3.5], [5, -2], [0, -2]); g.fill(); break;
    case 'wave': for (const y of [-3, 1, 5]) { g.beginPath(); g.moveTo(c - 5 * u, c + y * u); g.quadraticCurveTo(c - 2.5 * u, c + (y - 2.5) * u, c, c + y * u); g.quadraticCurveTo(c + 2.5 * u, c + (y + 2.5) * u, c + 5 * u, c + y * u); g.stroke(); } break;
    case 'cave': g.beginPath(); g.arc(c, c + 3 * u, 5 * u, Math.PI, 0); g.closePath(); g.fill(); break;
    case 'mountain': path([-6.5, 5], [-1.5, -5], [1.5, -1], [3, -3], [6.5, 5], [-6.5, 5]); g.fill(); break;
    case 'fork':
      path([-3, -6], [-3, 6]); g.stroke(); path([-5, -6], [-5, -2.5], [-1, -2.5], [-1, -6]); g.stroke();
      g.beginPath(); g.moveTo(c + 3.5 * u, c + 6 * u); g.lineTo(c + 3.5 * u, c - 6 * u); g.quadraticCurveTo(c + 6 * u, c - 3 * u, c + 3.5 * u, c); g.stroke(); break;
    case 'bed':
      path([-6, -4.5], [-6, 5]); g.stroke(); path([-6, 2.5], [6, 2.5], [6, 5]); g.stroke(); g.fillRect(c - 1 * u, c - 1.5 * u, 7 * u, 4 * u);
      g.beginPath(); g.arc(c - 3.2 * u, c - .2 * u, 1.5 * u, 0, Math.PI * 2); g.fill(); break;
    case 'camera':
      g.fillRect(c - 6 * u, c - 3 * u, 12 * u, 8.5 * u); g.fillRect(c - 2.5 * u, c - 5 * u, 5 * u, 2.5 * u);
      g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(c, c + 1.2 * u, 2.4 * u, 0, Math.PI * 2); g.fill(); g.globalCompositeOperation = 'source-over'; break;
    case 'bang': g.lineWidth = 2.4 * SCALE; path([0, -5.5], [0, 1.5]); g.stroke(); g.beginPath(); g.arc(c, c + 5 * u, 1.4 * u, 0, Math.PI * 2); g.fill(); break;
    case 'heart': heart(g, c, c, 6 * u); g.fill(); break;
    default: g.beginPath(); g.arc(c, c, 3 * u, 0, Math.PI * 2); g.fill();
  }
}

function heart(g, x, y, r) {
  g.beginPath(); g.moveTo(x, y + r * .9);
  g.bezierCurveTo(x - r * 1.5, y - r * .1, x - r * .7, y - r * 1.2, x, y - r * .45);
  g.bezierCurveTo(x + r * .7, y - r * 1.2, x + r * 1.5, y - r * .1, x, y + r * .9); g.closePath();
}

// A saved place: a pin in its type's colour, with a heart for favourites.
export function drawPlaceIcon(typeKey, favourite) {
  const S = SCALE, w = 34 * S, h = 38 * S, canvas = new OffscreenCanvas(w, h), g = canvas.getContext('2d');
  const { color, shape } = placeType(typeKey), cx = 17 * S, cy = 15 * S, r = 12 * S;
  g.save(); g.shadowColor = 'rgba(20, 40, 30, .4)'; g.shadowBlur = 3 * S; g.shadowOffsetY = 1 * S;
  g.beginPath(); g.arc(cx, cy, r, Math.PI * .78, Math.PI * .22); g.lineTo(cx, h - 2 * S); g.closePath();
  g.fillStyle = color; g.fill(); g.restore();
  g.lineWidth = 2 * S; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.stroke();
  g.save(); g.translate(cx - 11 * S, cy - 11 * S); glyph(g, shape, 22 * S); g.restore();
  if (favourite) {
    heart(g, 28 * S, 7 * S, 5.6 * S);
    g.fillStyle = FAVOURITE_COLOR; g.lineWidth = 1.6 * S; g.strokeStyle = '#fff'; g.stroke(); g.fill();
  }
  return { image: g.getImageData(0, 0, w, h), pixelRatio: S };
}
// The same pictogram as a small <canvas> for lists and forms.
export function placeIconCanvas(typeKey, favourite, size = 24) {
  const { image, pixelRatio } = drawPlaceIcon(typeKey, favourite), canvas = document.createElement('canvas');
  canvas.width = image.width; canvas.height = image.height; canvas.getContext('2d').putImageData(image, 0, 0);
  canvas.style.height = `${size}px`; canvas.style.width = `${size * image.width / image.height}px`;
  canvas.className = 'place-icon'; canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

// Your corrections: a warning triangle on a trail, a small badge at the corner
// of a place's own icon (a cross: closed; a struck drop: water),
// a plus where the map lacks something, a pencil dot for a trail's number or grade,
// no entry where routes keep off it.
function drawFixIcon(badge) {
  const S = SCALE, s = 24 * S, canvas = new OffscreenCanvas(s, s), g = canvas.getContext('2d'), c = s / 2;
  g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#fff';
  if (badge === 'trail') {
    g.beginPath(); g.moveTo(c, 3 * S); g.lineTo(s - 2.5 * S, s - 4 * S); g.lineTo(2.5 * S, s - 4 * S); g.closePath();
    g.lineWidth = 4 * S; g.stroke(); g.fillStyle = g.strokeStyle = '#d08a00'; g.lineWidth = 1.5 * S; g.stroke(); g.fill();
    g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2.2 * S; g.beginPath(); g.moveTo(c, 9 * S); g.lineTo(c, 13.5 * S); g.stroke();
    g.beginPath(); g.arc(c, 17 * S, 1.3 * S, 0, Math.PI * 2); g.fill();
  } else if (badge === 'avoid') {
    g.beginPath(); g.arc(c, c, 9 * S, 0, Math.PI * 2); g.fillStyle = '#c62f2f'; g.fill(); g.lineWidth = 1.5 * S; g.stroke();
    g.lineWidth = 3 * S; g.beginPath(); g.moveTo(c - 4.5 * S, c); g.lineTo(c + 4.5 * S, c); g.stroke();
  } else if (badge === 'missing' || badge === 'note') {
    g.beginPath(); g.arc(c, c, 8 * S, 0, Math.PI * 2); g.fillStyle = badge === 'missing' ? '#2f62a8' : '#1f4a3f'; g.fill(); g.lineWidth = 1.5 * S; g.stroke();
    g.lineWidth = 2 * S; const d = 4 * S; g.beginPath();
    if (badge === 'missing') { g.moveTo(c - d, c); g.lineTo(c + d, c); g.moveTo(c, c - d); g.lineTo(c, c + d); } else { g.moveTo(c - 3 * S, c + 3 * S); g.lineTo(c + 3 * S, c - 3 * S); }
    g.stroke();
  } else {
    g.beginPath(); g.arc(c, c, 7 * S, 0, Math.PI * 2); g.fillStyle = badge === 'dry' ? '#d08a00' : '#4a4f4c'; g.fill(); g.lineWidth = 1.5 * S; g.stroke();
    if (badge === 'dry') { g.save(); g.translate(c - 7 * S, c - 7 * S); glyph(g, 'drop', 14 * S); g.restore(); g.strokeStyle = '#7a3b00'; }
    g.lineWidth = 1.8 * S; const d = 3.2 * S;
    g.beginPath(); g.moveTo(c - d, c - d); g.lineTo(c + d, c + d); if (badge !== 'dry') { g.moveTo(c + d, c - d); g.lineTo(c - d, c + d); } g.stroke();
  }
  return { image: g.getImageData(0, 0, s, s), pixelRatio: S };
}

export function drawIcon(name) {
  if (name === 'route-arrow') return drawArrow();
  if (name.startsWith('handle-')) return drawHandle(name.slice(7));
  if (name.startsWith('fix-')) return drawFixIcon(name.slice(4));
  if (name.startsWith('place-')) { const [, type, fav] = name.match(/^place-(\w+?)(-fav)?$/) || []; return drawPlaceIcon(type, !!fav); }
  if (name === 'peak' || name === 'saddle') {
    const s = 16 * SCALE, canvas = new OffscreenCanvas(s, s), g = canvas.getContext('2d');
    g.lineJoin = 'round';
    if (name === 'peak') {
      g.beginPath(); g.moveTo(s / 2, 2 * SCALE); g.lineTo(s - 2 * SCALE, s - 3 * SCALE); g.lineTo(2 * SCALE, s - 3 * SCALE); g.closePath();
      g.fillStyle = '#5b4126'; g.strokeStyle = '#fffaf0'; g.lineWidth = 2 * SCALE; g.stroke(); g.fill();
    } else {
      g.strokeStyle = '#5b4126'; g.lineWidth = 2 * SCALE; g.lineCap = 'round';
      // ")(": the bulges of two arcs facing each other, as on printed maps.
      for (const [dx, a] of [[-8, 0], [8, Math.PI]]) { g.beginPath(); g.arc(s / 2 + dx * SCALE, s / 2, 6 * SCALE, a - Math.PI / 4, a + Math.PI / 4); g.stroke(); }
    }
    return { image: g.getImageData(0, 0, s, s), pixelRatio: SCALE };
  }
  const kind = name.replace(/^poi-/, ''), [color, shape] = KINDS[kind] || ['#5a6b55', 'dot'];
  const s = 22 * SCALE, canvas = new OffscreenCanvas(s, s), g = canvas.getContext('2d');
  g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 1.5 * SCALE, 0, Math.PI * 2);
  g.fillStyle = color; g.fill(); g.lineWidth = 1.5 * SCALE; g.strokeStyle = '#ffffff'; g.stroke();
  glyph(g, shape, s);
  return { image: g.getImageData(0, 0, s, s), pixelRatio: SCALE };
}

export function installIcons(map) {
  map.on('styleimagemissing', ({ id }) => {
    if (map.hasImage(id) || !(id === 'peak' || id === 'saddle' || id === 'route-arrow' || id.startsWith('handle-') || id.startsWith('poi-') || id.startsWith('place-') || id.startsWith('fix-'))) return;
    const { image, pixelRatio } = drawIcon(id);
    map.addImage(id, { width: image.width, height: image.height, data: new Uint8Array(image.data.buffer) }, { pixelRatio });
  });
}

// A waypoint of a track being edited: recorded, placed by hand, or left out.
function drawHandle(kind) {
  const s = 18 * SCALE, canvas = new OffscreenCanvas(s, s), g = canvas.getContext('2d');
  g.beginPath(); g.arc(s / 2, s / 2, 6 * SCALE, 0, 7); g.globalAlpha = kind === 'skipped' ? .6 : 1;
  g.fillStyle = kind === 'hand' ? '#ff6a00' : '#ffffff'; g.fill(); g.globalAlpha = 1;
  g.lineWidth = 2 * SCALE; g.strokeStyle = { hand: '#ffffff', skipped: '#8a948e' }[kind] || '#ff6a00'; g.stroke();
  return { image: g.getImageData(0, 0, s, s), pixelRatio: SCALE };
}
// The arrow along a track being edited, pointing the way it was walked (to the
// right: the map turns it along the line).
function drawArrow() {
  const s = 13 * SCALE, canvas = new OffscreenCanvas(s, s), g = canvas.getContext('2d'), u = SCALE;
  g.lineJoin = 'round'; g.beginPath(); g.moveTo(3 * u, 2 * u); g.lineTo(11 * u, 6.5 * u); g.lineTo(3 * u, 11 * u); g.lineTo(5 * u, 6.5 * u); g.closePath();
  g.strokeStyle = '#ffffff'; g.lineWidth = 2.4 * u; g.stroke(); g.fillStyle = '#7a3000'; g.fill();
  return { image: g.getImageData(0, 0, s, s), pixelRatio: SCALE };
}

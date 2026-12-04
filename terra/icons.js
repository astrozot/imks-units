// Map pictograms drawn on demand with Canvas 2D, so the map needs no sprite
// server (and works offline). Names: 'peak', 'saddle', 'poi-<subclass>'.
const SCALE = 2;
const KINDS = {
  drinking_water: ['#1d6fc4', 'drop'], water_point: ['#1d6fc4', 'drop'], spring: ['#3b9bd8', 'spring'],
  alpine_hut: ['#c3362d', 'hut'], wilderness_hut: ['#b0533a', 'hut'], shelter: ['#8a5a2b', 'shelter'],
  camp_site: ['#3f7d3a', 'tent'], picnic_site: ['#3f7d3a', 'table'], viewpoint: ['#7448b0', 'view'],
  toilets: ['#6b6f73', 'wc'], bicycle_repair_station: ['#6a3fc1', 'bike'], bicycle_rental: ['#6a3fc1', 'bike'],
  information: ['#9a6b1f', 'info'], guidepost: ['#9a6b1f', 'post'], parking: ['#2f62a8', 'parking'],
  waterfall: ['#2b84c6', 'wave'], cave_entrance: ['#5b4b3d', 'cave'],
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
    default: g.beginPath(); g.arc(c, c, 3 * u, 0, Math.PI * 2); g.fill();
  }
}

export function drawIcon(name) {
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
    if (map.hasImage(id) || !(id === 'peak' || id === 'saddle' || id.startsWith('poi-'))) return;
    const { image, pixelRatio } = drawIcon(id);
    map.addImage(id, { width: image.width, height: image.height, data: new Uint8Array(image.data.buffer) }, { pixelRatio });
  });
}

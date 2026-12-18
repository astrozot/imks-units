// Chart symbols drawn on demand with Canvas 2D (no sprite server; works
// offline). Ids come from seamarks.js:
//   mark|u|<shape>|<colours+…>|<pattern>|<topmark>|<topmark colours>  buoys (u) and beacons (b)
//   flare|<colour|sector>      light flares     sectors|<start:end:colour,…>  light sectors
//   lighthouse, lightdot, lightvessel, harbour, marina, anchor, mooring, mooringbuoy, wreck,
//   wreckdanger, rock, rockawash, rockcovers, rockdry, obstruction, platform, landmark, rescue, pilot, fog, dot
//   boat (your position with a course)
import { COLOUR_HEX, flareColour } from './seamarks.js';

const SCALE = 2, INK = '#1c2430', MAGENTA = '#b0247e';
const hex = name => COLOUR_HEX[name] || name || '#8a8f98';

function canvas(w, h) {
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w * SCALE, h * SCALE) : Object.assign(document.createElement('canvas'), { width: w * SCALE, height: h * SCALE });
  const g = c.getContext('2d'); g.scale(SCALE, SCALE); g.lineJoin = g.lineCap = 'round';
  return [c, g];
}
const finish = c => { const g = c.getContext('2d'); return { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data }; };

// Fills the current path with colour bands (horizontal bands stack top to
// bottom; vertical ones side by side), inside box [x, y, w, h].
function bands(g, path, colours, pattern, [x, y, w, h]) {
  const list = colours.length ? colours : ['grey'];
  g.save(); path(); g.clip();
  const n = list.length;
  if (pattern === 'vertical' && n > 1) list.forEach((c, i) => { g.fillStyle = hex(c); g.fillRect(x + w * i / n, y, w / n + .3, h); });
  else if (pattern === 'diagonal' && n > 1) { for (let i = -8; i < 16; i++) { g.fillStyle = hex(list[((i % n) + n) % n]); g.beginPath(); g.moveTo(x + i * 4, y + h); g.lineTo(x + i * 4 + 4, y + h); g.lineTo(x + i * 4 + 4 + h, y); g.lineTo(x + i * 4 + h, y); g.fill(); } }
  else if (pattern === 'squared' && n > 1) { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = hex(list[(i + j) % n]); g.fillRect(x + i * w / 4, y + j * h / 4, w / 4 + .3, h / 4 + .3); } }
  else list.forEach((c, i) => { g.fillStyle = hex(c); g.fillRect(x, y + h * i / n, w, h / n + .3); });
  g.restore();
  path(); g.strokeStyle = INK; g.lineWidth = 1; g.stroke();
}

function topmark(g, shape, colour, cx, top) {
  const fill = hex(colour.split('+')[0] || 'black');
  g.fillStyle = fill; g.strokeStyle = INK; g.lineWidth = .8;
  const cone = (y, up) => { g.beginPath(); if (up) { g.moveTo(cx, y); g.lineTo(cx + 3.2, y + 4); g.lineTo(cx - 3.2, y + 4); } else { g.moveTo(cx - 3.2, y); g.lineTo(cx + 3.2, y); g.lineTo(cx, y + 4); } g.closePath(); g.fill(); g.stroke(); };
  const ball = y => { g.beginPath(); g.arc(cx, y + 2.2, 2.2, 0, Math.PI * 2); g.fill(); g.stroke(); };
  switch (shape) {
    case '2_cones_up': cone(top, true); cone(top + 4.6, true); break;
    case '2_cones_down': cone(top, false); cone(top + 4.6, false); break;
    case '2_cones_base_together': cone(top, true); cone(top + 4.4, false); break;
    case '2_cones_point_together': cone(top, false); cone(top + 4.4, true); break;
    case 'cone,_point_up': case 'cone_point_up': cone(top + 3, true); break;
    case 'cone,_point_down': case 'cone_point_down': cone(top + 3, false); break;
    case '2_spheres': ball(top); ball(top + 4.6); break;
    case 'sphere': ball(top + 3); break;
    case 'x-shape': case 'cross': g.strokeStyle = fill; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx - 3, top + 2); g.lineTo(cx + 3, top + 8); g.moveTo(cx + 3, top + 2); g.lineTo(cx - 3, top + 8); g.stroke(); break;
    case 'cylinder': case 'square': g.fillRect(cx - 2.6, top + 3, 5.2, 5); g.strokeRect(cx - 2.6, top + 3, 5.2, 5); break;
    case 'board': case 'rhombus': g.beginPath(); g.moveTo(cx, top + 2); g.lineTo(cx + 3, top + 5.5); g.lineTo(cx, top + 9); g.lineTo(cx - 3, top + 5.5); g.closePath(); g.fill(); g.stroke(); break;
    default: if (shape) ball(top + 3);
  }
}

function mark(id) {
  const [, kind, shape, colourText, pattern, top, topColour] = id.split('|');
  const colours = colourText ? colourText.split('+') : [];
  const W = 20, H = 32, [c, g] = canvas(W, H), cx = W / 2, base = 26;
  // The object's position: a small circle at the foot, as on charts.
  if (kind === 'b') {
    const path = {
      tower: () => { g.beginPath(); g.rect(cx - 3.5, 11, 7, base - 11); },
      lattice: () => { g.beginPath(); g.moveTo(cx - 4, base); g.lineTo(cx, 11); g.lineTo(cx + 4, base); g.closePath(); },
      cairn: () => { g.beginPath(); g.moveTo(cx - 5, base); g.lineTo(cx, 15); g.lineTo(cx + 5, base); g.closePath(); },
      pillar: () => { g.beginPath(); g.moveTo(cx - 2, 12); g.lineTo(cx + 2, 12); g.lineTo(cx + 4.5, base); g.lineTo(cx - 4.5, base); g.closePath(); },
    }[shape];
    if (path) bands(g, path, colours, pattern, [cx - 6, 10, 12, base - 10]);
    else {
      // Stake, pole, withy: a thick line in its colours.
      const n = Math.max(1, colours.length);
      for (let i = 0; i < n; i++) { g.strokeStyle = hex(colours[i]); g.lineWidth = 3; g.lineCap = 'butt'; g.beginPath(); g.moveTo(cx, 11 + (base - 11) * i / n); g.lineTo(cx, 11 + (base - 11) * (i + 1) / n); g.stroke(); }
      g.lineCap = 'round';
      if (shape === 'withy') { g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.moveTo(cx, 13); g.lineTo(cx - 3, 10); g.moveTo(cx, 13); g.lineTo(cx + 3, 10); g.stroke(); }
    }
    if (top) topmark(g, top, topColour, cx, 1);
  } else {
    const shapes = {
      cone: [() => { g.beginPath(); g.moveTo(cx, 12); g.lineTo(cx + 5.5, base - 1); g.lineTo(cx - 5.5, base - 1); g.closePath(); }, [cx - 6, 12, 12, base - 13]],
      can: [() => { g.beginPath(); g.moveTo(cx - 4.5, 15); g.lineTo(cx + 4.5, 15); g.lineTo(cx + 5.5, base - 1); g.lineTo(cx - 5.5, base - 1); g.closePath(); }, [cx - 6, 15, 12, base - 16]],
      sphere: [() => { g.beginPath(); g.arc(cx, base - 6.5, 5.5, 0, Math.PI * 2); }, [cx - 6, base - 12, 12, 11]],
      pillar: [() => { g.beginPath(); g.moveTo(cx - 2, 11); g.lineTo(cx + 2, 11); g.lineTo(cx + 5.5, base - 1); g.lineTo(cx - 5.5, base - 1); g.closePath(); }, [cx - 6, 11, 12, base - 12]],
      spar: [() => { g.beginPath(); g.rect(cx - 1.6, 10, 3.2, base - 11); }, [cx - 2, 10, 4, base - 11]],
      barrel: [() => { g.beginPath(); g.ellipse(cx, base - 5, 6.5, 4, 0, 0, Math.PI * 2); }, [cx - 7, base - 9, 14, 8]],
      super: [() => { g.beginPath(); g.moveTo(cx - 5, 13); g.lineTo(cx + 5, 13); g.lineTo(cx + 7, base - 1); g.lineTo(cx - 7, base - 1); g.closePath(); }, [cx - 8, 13, 16, base - 14]],
    };
    const [path, box] = shapes[shape] || shapes.can;
    bands(g, path, colours, pattern, box);
    if (top) topmark(g, top, topColour, cx, shape === 'spar' ? 0 : shape === 'sphere' || shape === 'barrel' || shape === 'can' ? 4 : 1);
  }
  g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.arc(cx, base + 2, 1.6, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(cx - 5, base + 2); g.lineTo(cx - 2.2, base + 2); g.moveTo(cx + 2.2, base + 2); g.lineTo(cx + 5, base + 2); g.stroke();
  return finish(c);
}

// Light flare: a drop from the light's position towards the north-east (the
// image is centred on the position).
function flare(colour) {
  const S = 34, [c, g] = canvas(S, S), o = S / 2;
  g.translate(o, o); g.rotate(-Math.PI / 4);
  g.beginPath(); g.moveTo(0, -1); g.bezierCurveTo(4.5, -6, 4, -14, 0, -16); g.bezierCurveTo(-4, -14, -4.5, -6, 0, -1); g.closePath();
  g.fillStyle = colour === 'sector' ? MAGENTA : flareColour(colour); g.fill();
  g.strokeStyle = 'rgba(28,36,48,.85)'; g.lineWidth = .8; g.stroke();
  return finish(c);
}

// Light sectors around the light (rotates with the map). Sector bearings are
// tagged as seen from the sea towards the light; drawn from the light outward.
function sectors(id) {
  const parts = id.split('|')[1].split(',').map(s => { const [a, b, colour] = s.split(':'); return { a: +a, b: +b, colour }; });
  const S = 150, [c, g] = canvas(S, S), o = S / 2, R = 52;
  const angle = bearing => ((bearing + 180) % 360 - 90) * Math.PI / 180;
  g.setLineDash([3, 3]); g.strokeStyle = 'rgba(28,36,48,.7)'; g.lineWidth = .8;
  for (const p of parts) for (const b of [p.a, p.b]) { g.beginPath(); g.moveTo(o, o); g.lineTo(o + (R + 18) * Math.cos(angle(b)), o + (R + 18) * Math.sin(angle(b))); g.stroke(); }
  g.setLineDash([]);
  for (const p of parts) {
    let a0 = angle(p.a), a1 = angle(p.b); if (a1 <= a0) a1 += Math.PI * 2;
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 4.5; g.beginPath(); g.arc(o, o, R, a0, a1); g.stroke();
    g.strokeStyle = p.colour === 'white' ? '#e8b800' : hex(p.colour); g.lineWidth = 2.8; g.beginPath(); g.arc(o, o, R, a0, a1); g.stroke();
  }
  return finish(c);
}

function simple(id) {
  const S = 22, [c, g] = canvas(S, S), o = S / 2;
  g.strokeStyle = g.fillStyle = INK; g.lineWidth = 1.3;
  const circle = (r, fill) => { g.beginPath(); g.arc(o, o, r, 0, Math.PI * 2); fill ? g.fill() : g.stroke(); };
  const halo = r => { g.save(); g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(o, o, r, 0, Math.PI * 2); g.fill(); g.restore(); };
  const anchor = (colour, scale = 1) => {
    g.save(); g.translate(o, o); g.scale(scale, scale); g.strokeStyle = colour; g.lineWidth = 1.6;
    g.beginPath(); g.arc(0, -5.5, 1.6, 0, Math.PI * 2); g.moveTo(0, -4); g.lineTo(0, 6); g.moveTo(-3.5, -2); g.lineTo(3.5, -2);
    g.moveTo(-5.5, 2); g.quadraticCurveTo(-5, 6.5, 0, 6.5); g.quadraticCurveTo(5, 6.5, 5.5, 2); g.stroke(); g.restore();
  };
  switch (id) {
    case 'lighthouse':
      halo(7); g.fillStyle = INK; g.beginPath(); g.moveTo(o - 2, o - 6); g.lineTo(o + 2, o - 6); g.lineTo(o + 3.5, o + 5); g.lineTo(o - 3.5, o + 5); g.closePath(); g.fill();
      g.fillStyle = '#fff'; g.fillRect(o - 1.2, o - 4.5, 2.4, 1.6); circle(1.3, true); break;
    case 'lightdot': halo(3.4); circle(1.9, true); break;
    case 'lightvessel':
      halo(8); g.beginPath(); g.moveTo(o - 7, o + 2); g.lineTo(o + 7, o + 2); g.lineTo(o + 5, o + 5); g.lineTo(o - 5, o + 5); g.closePath(); g.fill(); g.beginPath(); g.moveTo(o, o + 2); g.lineTo(o, o - 6); g.stroke(); break;
    case 'harbour': halo(9); g.strokeStyle = MAGENTA; circle(8.5); anchor(MAGENTA, .9); break;
    case 'marina':
      halo(9); g.fillStyle = MAGENTA; circle(8.5, true); g.fillStyle = '#fff';
      g.beginPath(); g.moveTo(o, o - 6); g.lineTo(o, o + 2.5); g.lineTo(o + 5, o + 2.5); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(o - 1, o - 4); g.lineTo(o - 1, o + 2.5); g.lineTo(o - 4.5, o + 2.5); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(o - 6, o + 3.8); g.lineTo(o + 6, o + 3.8); g.lineTo(o + 4, o + 6); g.lineTo(o - 4, o + 6); g.closePath(); g.fill(); break;
    case 'anchor': halo(8); anchor(MAGENTA); break;
    case 'mooring': halo(4); g.fillStyle = INK; g.beginPath(); g.moveTo(o, o - 3.5); g.lineTo(o + 3.5, o + 3); g.lineTo(o - 3.5, o + 3); g.closePath(); g.fill(); break;
    case 'mooringbuoy': halo(5); g.fillStyle = INK; g.beginPath(); g.ellipse(o, o + 1, 4.5, 2.8, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; g.fillRect(o - 1, o - 1, 2, 2); break;
    case 'wreck': case 'wreckdanger':
      if (id === 'wreckdanger') { g.setLineDash([1.5, 1.8]); g.beginPath(); g.ellipse(o, o, 9.5, 6, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
      g.beginPath(); g.moveTo(o - 7, o); g.lineTo(o + 7, o); for (const x of [-3.5, 0, 3.5]) { g.moveTo(o + x, o - 3); g.lineTo(o + x, o + 3); } g.stroke(); break;
    case 'rock': g.beginPath(); g.moveTo(o - 4, o); g.lineTo(o + 4, o); g.moveTo(o, o - 4); g.lineTo(o, o + 4); g.stroke(); break;
    case 'rockawash': g.beginPath(); g.moveTo(o - 4.5, o); g.lineTo(o + 4.5, o); g.moveTo(o, o - 4.5); g.lineTo(o, o + 4.5); g.stroke(); for (const [x, y] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) { g.beginPath(); g.arc(o + x, o + y, .9, 0, Math.PI * 2); g.fill(); } break;
    case 'rockcovers': g.beginPath(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; g.moveTo(o - 4.5 * Math.cos(a), o - 4.5 * Math.sin(a)); g.lineTo(o + 4.5 * Math.cos(a), o + 4.5 * Math.sin(a)); } g.stroke(); break;
    // A rock always above water: a small islet, not the underwater-rock cross.
    case 'rockdry': halo(4.5); g.fillStyle = '#c9b98f'; g.beginPath(); g.ellipse(o, o, 4, 3, 0, 0, Math.PI * 2); g.fill(); g.stroke(); break;
    case 'obstruction': g.setLineDash([1.5, 1.8]); circle(6.5); g.setLineDash([]); circle(1.4, true); break;
    case 'platform': halo(6); g.strokeRect(o - 4.5, o - 4.5, 9, 9); circle(1.4, true); break;
    case 'landmark': halo(6); circle(4.5); circle(1.4, true); break;
    case 'rescue': halo(8); g.strokeStyle = '#e8590c'; g.lineWidth = 3; circle(5.5); g.strokeStyle = '#fff'; g.lineWidth = 3; g.setLineDash([2.5, 6.1]); circle(5.5); g.setLineDash([]); break;
    case 'pilot': halo(8); g.strokeStyle = MAGENTA; circle(7.5); g.fillStyle = MAGENTA; g.font = '700 9px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', o, o + .5); break;
    case 'fog': g.strokeStyle = MAGENTA; for (const r of [3, 6, 9]) { g.beginPath(); g.arc(o - 5, o + 5, r, -Math.PI / 2 + .3, -.3); g.stroke(); } break;
    default: halo(3.5); g.fillStyle = '#6b7280'; circle(2.2, true);
  }
  return finish(c);
}

// Your boat: an arrow pointing along the course over ground.
function boat() {
  const S = 34, [c, g] = canvas(S, S), o = S / 2;
  g.beginPath(); g.moveTo(o, o - 13); g.lineTo(o + 7, o + 9); g.lineTo(o, o + 5); g.lineTo(o - 7, o + 9); g.closePath();
  g.fillStyle = '#1f6fb5'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
  return finish(c);
}

export function drawSymbol(id) {
  if (id.startsWith('mark|')) return mark(id);
  if (id.startsWith('flare|')) return flare(id.slice(6));
  if (id.startsWith('sectors|')) return sectors(id);
  if (id === 'boat') return boat();
  return simple(id);
}

export function installSymbols(map) {
  map.on('styleimagemissing', ({ id }) => {
    if (map.hasImage(id)) return;
    try { const image = drawSymbol(id); map.addImage(id, { width: image.width, height: image.height, data: new Uint8Array(image.data.buffer) }, { pixelRatio: SCALE }); }
    catch (error) { console.warn('symbol', id, error); }
  });
}

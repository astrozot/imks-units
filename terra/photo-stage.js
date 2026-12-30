// A trip's photo on the screen (trip-photos-ui.js): fitted, zoomed and moved,
// over the whole screen turned to fill it, and its kept outline drawn over it
// (pano-photo.js's snapshot: never drawn into the picture).
import { strokeSkyline, drawNames, imageUnit } from './pano-overlay.js';
import { originalExif, exifBlock, withExif } from '../js/photometa.js';

const MAX_ZOOM = 16, TAP = 8, DOUBLE = 320;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// How a picture of iw × ih lies in W × H: its size, and whether it is turned
// (a quarter clockwise), which only happens over the whole screen.
export function fitted(iw, ih, W, H, full = false) {
  const turned = full && iw !== ih && W !== H && iw > ih !== W > H, s = Math.min((turned ? H : W) / iw, (turned ? W : H) / ih);
  return { turned, width: iw * s, height: ih * s };
}

// The kept outline on a picture whose long side is L, centred at the origin; seen:
// the part of it names may use.
function paint(g, outline, { L, seen, unit = 1, blur = 1, placements }) {
  const at = ([x, y]) => ({ x: x * L, y: y * L });
  if (outline.outline) strokeSkyline(g, outline.lines.map(line => line.map(at)), { unit, blur });
  const candidates = outline.labels.map(({ u, group, score, ...f }) => ({ f, group, score, ...at(u) })).filter(c => c.x > seen[0] + 4 * unit && c.x < seen[2] - 4 * unit && c.y > seen[1] && c.y < seen[3]);
  return drawNames(g, candidates, { base: outline.base, chosen: new Map(Object.entries(outline.chosen)), box: seen, unit, blur, limit: Math.max(8, Math.round((seen[2] - seen[0]) / (26 * unit))), placements });
}
// The picture (a JPEG Blob) with its outline drawn in, as large as on the screen,
// where its long side is `shown` pixels; its photo data is kept.
export async function pictureWith(blob, outline, shown) {
  const url = URL.createObjectURL(blob), img = new Image(), c = document.createElement('canvas');
  try {
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
    const w = c.width = img.naturalWidth, h = c.height = img.naturalHeight, L = Math.max(w, h), g = c.getContext('2d');
    g.drawImage(img, 0, 0); g.translate(w / 2, h / 2);
    paint(g, outline, { L, seen: [-w / 2, -h / 2, w / 2, h / 2], unit: imageUnit(L, shown) });
    const made = await new Promise((resolve, reject) => c.toBlob(b => b ? resolve(b) : reject(new Error('No picture')), 'image/jpeg', .92));
    try { return new Blob([withExif(new Uint8Array(await made.arrayBuffer()), exifBlock({ width: w, height: h }, await originalExif(blob)))], { type: 'image/jpeg' }); } catch { return made; }
  } finally { c.width = c.height = 0; img.src = ''; URL.revokeObjectURL(url); }
}

// main: the box, holding the picture and the overlay canvas; swiped(±1): to the
// next or previous one.
export function photoStage({ main, picture, overlay, swiped }) {
  // slack: how far it may lie beyond that, where it was placed so (place), until it is moved back.
  let slack = [0, 0];
  let zoom = 1, pan = [0, 0], full = false, outline = null, placements = new Map(), frame = 0, gesture = null, last = null;
  const pointers = new Map();
  const soon = () => { frame ||= requestAnimationFrame(() => { frame = 0; layout(); }); };
  const box = () => fitted(picture.naturalWidth || 4, picture.naturalHeight || 3, main.clientWidth, main.clientHeight, full);
  function layout() {
    const W = main.clientWidth, H = main.clientHeight;
    if (!W || !H) return;
    const { turned, width, height } = box(), across = (turned ? height : width) * zoom, down = (turned ? width : height) * zoom;
    // It may not leave the screen: no further than its edge at the screen's.
    pan = [[across, W], [down, H]].map(([size, room], i) => { const most = Math.max(0, size - room, 2 * slack[i]) / 2; return clamp(pan[i], -most, most); });
    slack = slack.map((v, i) => Math.min(v, Math.abs(pan[i])));
    Object.assign(picture.style, { width: `${width}px`, height: `${height}px`, transform: `translate(-50%, -50%) translate(${pan[0]}px, ${pan[1]}px) rotate(${turned ? 90 : 0}deg) scale(${zoom})` });
    main.dataset.turned = String(turned); main.dataset.zoom = zoom.toFixed(2);
    draw(W, H, turned, width * zoom, height * zoom);
  }
  // Lines and names keep their size on the screen: closer, more names fit.
  function draw(W, H, turned, w, h) {
    const dpr = Math.min(devicePixelRatio || 1, 2), g = overlay.getContext('2d');
    overlay.width = outline ? Math.round(W * dpr) : 0; overlay.height = outline ? Math.round(H * dpr) : 0;
    if (!outline) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.translate(W / 2 + pan[0], H / 2 + pan[1]);
    if (turned) g.rotate(Math.PI / 2);
    g.beginPath(); g.rect(-w / 2, -h / 2, w, h); g.clip();
    // What of the picture is on the screen, along its own sides.
    const across = [-W / 2 - pan[0], W / 2 - pan[0]], down = [-H / 2 - pan[1], H / 2 - pan[1]];
    const [x, y] = turned ? [down, [-across[1], -across[0]]] : [across, down];
    const seen = [Math.max(x[0], -w / 2), Math.max(y[0], -h / 2), Math.min(x[1], w / 2), Math.min(y[1], h / 2)];
    placements = paint(g, outline, { L: Math.max(w, h), seen, blur: dpr, placements }).placements;
  }
  function reset() { zoom = 1; pan = slack = [0, 0]; placements = new Map(); layout(); }

  // --- Gestures: pinch and drag, a swipe while it is fitted, a double tap to fit.
  const local = e => { const r = main.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
  const zoomTo = (next, from, to = from) => { next = clamp(next, 1, MAX_ZOOM); pan = pan.map((p, i) => to[i] - (from[i] - p) * next / zoom); zoom = next; soon(); };
  const two = () => { const [a, b] = pointers.values(); return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; };
  main.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    main.setPointerCapture(e.pointerId); pointers.set(e.pointerId, local(e));
    gesture = pointers.size === 1 ? { start: local(e), last: local(e), tap: true } : { ...two(), pinch: true };
  });
  main.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    const p = local(e); pointers.set(e.pointerId, p);
    if (gesture.pinch) { if (pointers.size === 2) { const now = two(); if (gesture.d) zoomTo(zoom * now.d / gesture.d, gesture.mid, now.mid); Object.assign(gesture, now); } return; }
    if (Math.hypot(p[0] - gesture.start[0], p[1] - gesture.start[1]) > TAP) gesture.tap = false;
    if (zoom > 1 && !gesture.tap) { pan = pan.map((v, i) => v + p[i] - gesture.last[i]); soon(); }
    gesture.last = p;
  });
  const release = e => {
    if (!pointers.delete(e.pointerId) || pointers.size) return;
    const g = gesture, p = local(e); gesture = null;
    if (!g || g.pinch || e.type !== 'pointerup') { last = null; return; }
    if (g.tap) {
      const again = last && e.timeStamp - last.time < DOUBLE && Math.hypot(p[0] - last.at[0], p[1] - last.at[1]) < 30;
      last = again ? null : { time: e.timeStamp, at: p };
      if (again) reset();
      return;
    }
    last = null;
    if (zoom > 1) return;
    const d = [p[0] - g.start[0], p[1] - g.start[1]], [dx, dy] = box().turned ? [d[1], -d[0]] : d;
    if (Math.abs(dx) > 45 && Math.abs(dx) > 2 * Math.abs(dy)) swiped(dx < 0 ? 1 : -1);
  };
  for (const type of ['pointerup', 'pointercancel']) main.addEventListener(type, release);
  main.addEventListener('wheel', e => { e.preventDefault(); zoomTo(zoom * Math.exp(-e.deltaY * .001), local(e)); }, { passive: false });
  picture.addEventListener('load', soon);
  new ResizeObserver(soon).observe(main);
  return {
    reset,
    // As it lay elsewhere on the page: its centre and its long side there, and
    // the levels of its names. Drawn at once.
    place: ({ x, y, size, levels }) => {
      const r = main.getBoundingClientRect(), b = box();
      zoom = clamp(size / Math.max(b.width, b.height), 1, MAX_ZOOM); if (zoom < 1.01) zoom = 1;
      pan = [x - r.left - r.width / 2, y - r.top - r.height / 2];
      slack = zoom > 1 ? pan.map(Math.abs) : [0, 0]; placements = new Map(levels); layout();
    },
    // The picture's long side on the screen, fitted.
    shown: () => { const b = box(); return Math.max(b.width, b.height); },
    full: on => { full = on; reset(); },
    outline: data => { outline = data; placements = new Map(); soon(); },
  };
}

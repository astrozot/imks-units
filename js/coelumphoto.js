// Stars in a photo (Coelum): a photo of the night sky, its stars found and
// matched to the catalog (platesolve.js, in platesolveworker.js), then
// drawn over with the constellations, star names, deep-sky objects and,
// when the photo gives its time, the planets. No photo data is needed: the
// stars themselves give where the photo points, its field and its lens.
// Phone lenses to 5× zoom with the built-in stars; 10× and 20× (digital
// zoom, binoculars, a small telescope) need the star catalog downloaded
// to magnitude 8 or 10 (Configuration › Milky Way).
import { photoMetaFromFile, photoRotation, originalExif, exifBlock, withExif } from './photometa.js';
import { skyWcs, avmPacket, withXmp, orientationMap, storedSize } from './avm.js';
import { project, unproject } from './platesolve.js';
import { skyFrame, horizonToJ2000, horizontalVector, faintDepth } from './coelum.js';
import { t as translate, getLocale } from './i18n.js';

const RAD = Math.PI / 180, F35 = Math.hypot(36, 24);
// The largest side the solver gets (the photo is halved down to it; the
// worker bins it no further), and the zoom levels with the catalog depth
// each needs (platesolve.js's QUAD_LEVELS).
const SOLVE_SIDE = 2600;
// The largest saved picture: iOS's canvas limit.
const MAX_PIXELS = 16.7e6;
const ZOOMS = [[5, 0], [10, 8], [20, 9.5]];
const ZOOM_KEY = 'imks-coelum-photo-zoom';
const ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M8 5l1.5-2h5L16 5"/><path d="m8.5 15.5 3-4.5 3 2.5 1.5-1.5"/><path d="M8 10h.01M16.5 9h.01M12.5 8.5h.01"/></svg>';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const apply = (M, v) => [0, 1, 2].map(r => M[3 * r] * v[0] + M[3 * r + 1] * v[1] + M[3 * r + 2] * v[2]);
// The depth of the fainter stars Coelum keeps (coelumui.js: the same cache
// and key; the variant, 8 to 12, is their magnitude limit). The worker reads
// them from there too. faintDepth() alone can lag: a large file is still
// being read for the explorer when the panel opens.
const STAR_CACHE = 'imks-data-stars', STAR_KEY = new URL('../coelum-faint-stars.bin', import.meta.url).href;
async function storedDepth() {
  try {
    const res = await (await caches.open(STAR_CACHE)).match(STAR_KEY);
    return Number(res?.headers.get('x-variant')) || 0;
  } catch { return 0; }
}
const savedZoom = () => { try { return Number(localStorage.getItem(ZOOM_KEY)) || 5; } catch { return 5; } };

function decode(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(/heic|heif/i.test(file.type || file.name) ? 'This browser cannot open HEIC photos: choose the photo as a JPEG.' : 'This image could not be opened.')); };
    img.src = url;
  });
}
// The photo's pixels, halved (each step averages 2 × 2: no star falls
// between samples) until the long side is at most SOLVE_SIDE.
function pixels(img) {
  let src = img, w = img.naturalWidth, h = img.naturalHeight;
  for (;;) {
    const half = Math.max(w, h) > SOLVE_SIDE, nw = half ? Math.max(1, w >> 1) : w, nh = half ? Math.max(1, h >> 1) : h;
    if (src !== img && !half) break;
    const c = document.createElement('canvas'); c.width = nw; c.height = nh;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, nw, nh);
    src = c; w = nw; h = nh;
    if (!half) break;
  }
  return { data: src.getContext('2d').getImageData(0, 0, w, h).data, W: w, H: h };
}
function solveInWorker(message, progress) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./platesolveworker.js', import.meta.url), { type: 'module' });
    const end = () => worker.terminate();
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') progress(data);
      else { end(); if (data.type === 'done') resolve(data); else reject(new Error(data.message)); }
    };
    worker.onerror = event => { end(); reject(new Error(event.message || 'The solver stopped.')); };
    worker.postMessage(message, [message.rgba]);
  });
}

// The toolbar panel: the zoom to solve up to, and the photo to open.
export function photoPanel({ root, toast = () => {} }) {
  let busy = false, viewer = null;
  const render = (body, explorer) => {
    let depth = faintDepth(), usable = ZOOMS.filter(([, need]) => depth >= need).map(([z]) => z);
    const zoom = savedZoom(), chosen = usable.includes(zoom) ? zoom : 5;
    body.innerHTML = `<p class="coelum-panel-note">Choose a photo of the night sky: Coelum finds its stars and draws the constellations, names and planets on it. Phone photos need no photo data; with the photo’s time and place, Coelum also says where it was pointing.</p>
      <div class="coelum-photo-zoom"><span>Solve up to</span><div class="coelum-seg" role="group" aria-label="Solve up to">${ZOOMS.map(([z]) => `<button type="button" data-photo-zoom="${z}" aria-pressed="${z === chosen}" ${usable.includes(z) ? '' : 'disabled'}>${z}×</button>`).join('')}</div></div>
      <p class="coelum-panel-note"><span data-photo-zoom-note></span> <span data-photo-catalog-note></span></p>
      <div class="coelum-chips"><button type="button" class="coelum-chip" data-photo-open ${busy ? 'disabled' : ''}>Choose a photo…</button></div>
      <input type="file" accept="image/*" data-photo-file hidden>
      <p class="coelum-panel-note" data-photo-status role="status" aria-live="polite"></p>`;
    const note = body.querySelector('[data-photo-zoom-note]'), status = body.querySelector('[data-photo-status]');
    const showZoom = z => {
      note.textContent = z === 5 ? 'Phone lenses to 5× zoom: fields of view wider than about 12°.'
        : z === 10 ? 'Also 10× zoom and binoculars: fields down to about 6°. Photos that need it take a second or two longer.' : 'Also 20× zoom and small telescopes: fields down to about 3°. Photos that need it take several seconds longer.';
      body.querySelector('[data-photo-catalog-note]').textContent = usable.length === ZOOMS.length ? ''
        : depth < 8 ? 'For 10× and 20×, download the star catalog to magnitude 8 or 10 under Configuration › Milky Way.' : 'For 20×, download the star catalog to magnitude 10 under Configuration › Milky Way.';
    };
    showZoom(chosen);
    // The stored catalog, once known: more zooms, and the one saved.
    storedDepth().then(stored => {
      if (stored <= depth || !body.isConnected) return;
      depth = stored; usable = ZOOMS.filter(([, need]) => depth >= need).map(([z]) => z);
      const pick = usable.includes(zoom) ? zoom : Number(body.querySelector('[data-photo-zoom][aria-pressed="true"]')?.dataset.photoZoom) || 5;
      for (const b of body.querySelectorAll('[data-photo-zoom]')) {
        b.disabled = !usable.includes(Number(b.dataset.photoZoom));
        b.setAttribute('aria-pressed', String(Number(b.dataset.photoZoom) === pick));
      }
      showZoom(pick);
    });
    body.querySelector('.coelum-seg').onclick = event => {
      const b = event.target.closest('[data-photo-zoom]');
      if (!b || b.disabled) return;
      try { localStorage.setItem(ZOOM_KEY, b.dataset.photoZoom); } catch { /* private mode */ }
      for (const x of body.querySelectorAll('[data-photo-zoom]')) x.setAttribute('aria-pressed', String(x === b));
      showZoom(Number(b.dataset.photoZoom));
    };
    const input = body.querySelector('[data-photo-file]');
    body.querySelector('[data-photo-open]').onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file || busy) return;
      const level = Number(body.querySelector('[data-photo-zoom][aria-pressed="true"]')?.dataset.photoZoom) || 5;
      busy = true; body.querySelector('[data-photo-open]').disabled = true;
      const say = text => { if (status.isConnected) status.textContent = text; };
      let photo = null;
      try {
        say('Opening the photo…');
        const [meta, decoded] = await Promise.all([photoMetaFromFile(file).catch(() => null), decode(file)]);
        photo = decoded;
        const { img } = photo, { data, W, H } = pixels(img), iw = img.naturalWidth, ih = img.naturalHeight;
        // The hint: only with time, place, tilt and lens all from the photo.
        const hint = meta?.taken && meta.gps && meta.gravity && meta.focal35 > 0
          ? { t: meta.taken.ms / 1000, place: [meta.gps.lat, meta.gps.lon, meta.gps.altitude || 0], R: photoRotation(0, meta.gravity.down), focal35: meta.focal35 } : null;
        const result = await solveInWorker({ rgba: data.buffer, W, H, zoom: level, hint }, p => say(p.step === 'detect' ? 'Finding the stars…' : p.zoom === 5 ? 'Matching the stars…' : `Trying up to ${p.zoom}×…`));
        if (!result.ok) {
          say(result.detections < 8 ? `Only ${result.detections} stars found: Coelum needs about eight or more, sharp and clear of clouds and glare.`
            : level < usable.at(-1) ? `No match for the ${result.detections} stars found. If the photo was taken at a longer zoom, solve up to ${usable.at(-1)}×.`
              : `No match for the ${result.detections} stars found. Very long zooms, heavy editing or many lights on the ground can prevent a match.`);
          URL.revokeObjectURL(photo.url);
          return;
        }
        // From the solver's pixels to the photo's (continuous positions:
        // pixel i spans [i, i + 1), platesolve.js).
        const k = iw / W, cam = { ...result.cam, W: iw, H: ih, cx: result.cam.cx * k, cy: result.cam.cy * k, f: result.cam.f * k };
        const matched = result.matched.map(m => ({ ...m, x: m.x * k, y: m.y * k }));
        say('');
        explorer.closePanel();
        viewer?.close();
        viewer = openViewer(root, explorer, toast, { ...photo, file, name: file.name, meta, result: { ...result, cam, matched, rms: result.rms * k } }, () => { viewer = null; });
        photo = null;
      } catch (error) {
        say(error.message);
        if (photo) URL.revokeObjectURL(photo.url);
      } finally {
        busy = false;
        const open = body.querySelector('[data-photo-open]');
        if (open) open.disabled = false;
      }
    };
  };
  return { key: 'photo', label: 'Stars in a photo', icon: ICON, render };
}

// ------------------------------------------------------------- the viewer
// The photo over the whole explorer, fitted, with pan and zoom, and the sky
// drawn over it through the solved camera.
function openViewer(root, explorer, toast, { img, url, file, name, meta, result }, onClose) {
  const { cam, matched } = result, iw = cam.W, ih = cam.H;
  // The sky of the photo's time (else now: then no planets), from its
  // place, else from the Earth's centre, else from the chosen place.
  const taken = meta?.taken ? meta.taken.ms / 1000 : null, gps = meta?.gps ? [meta.gps.lat, meta.gps.lon, meta.gps.altitude || 0] : null;
  const t = taken ?? explorer.time, place = gps ?? (taken ? [0, 0, 0, 'geocentric'] : explorer.place);
  const frame = skyFrame(t, place), toJ2000 = horizonToJ2000(frame);
  const shown = { lines: true, names: true, deep: false, grid: false, matches: false };
  const el = document.createElement('div');
  el.className = 'coelum-photo'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Stars in a photo');
  el.innerHTML = `<canvas aria-hidden="true"></canvas>
    <div class="coelum-photo-head"><h3 translate="no">${esc(name.replace(/\.[^.]+$/, ''))}</h3><button type="button" class="coelum-chip" data-photo-act="close">Close</button></div>
    <div class="coelum-photo-info"><p data-photo-summary></p><div class="coelum-chips">${[['lines', 'Lines'], ['names', 'Names'], ['deep', 'Deep sky'], ['grid', 'Grid'], ['matches', 'Matched stars']].map(([key, label]) => `<button type="button" class="coelum-chip" data-photo-layer="${key}" aria-pressed="${shown[key]}">${label}</button>`).join('')}<button type="button" class="coelum-chip" data-photo-act="sky">Show in the sky</button><button type="button" class="coelum-chip" data-photo-act="save-shown" title="The photo with the drawings shown, at full size, and its sky coordinates (AVM)">Save as shown</button><button type="button" class="coelum-chip" data-photo-act="save-avm" title="The photo itself, unchanged, with its sky coordinates (AVM) for astronomy software">Save photo with AVM</button></div></div>`;
  root.append(el);
  const canvas = el.querySelector('canvas');

  // --- What the photo shows.
  const diagonalField = 2 * Math.atan(Math.hypot(iw, ih) / 2 / cam.f) / RAD;
  const across = 2 * Math.atan(iw / 2 / cam.f) / RAD, down = 2 * Math.atan(ih / 2 / cam.f) / RAD;
  const centre = unproject(cam, iw / 2, ih / 2), ra = (Math.atan2(centre[1], centre[0]) / RAD + 360) % 360, dec = Math.asin(centre[2]) / RAD;
  const hms = h => { const m = Math.round(h * 60) % 1440; return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
  const dms = d => { const m = Math.round(Math.abs(d) * 60); return `${d < 0 ? '−' : '+'}${Math.floor(m / 60)}° ${String(m % 60).padStart(2, '0')}′`; };
  const deg = x => x.toFixed(x < 10 ? 1 : 0), when = s => new Date(s * 1000).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  const lines = [[`Centre RA ${hms(ra / 15)}, Dec ${dms(dec)}`, `field ${deg(across)}° × ${deg(down)}°`, `lens ${Math.round(result.focal35)} mm (35 mm equivalent)`, `${result.n} stars matched`].join(' · ')];
  if (taken && gps) {
    // The centre in the horizon frame (toJ2000 is horizon → J2000).
    const h = [0, 1, 2].map(k => toJ2000[k] * centre[0] + toJ2000[3 + k] * centre[1] + toJ2000[6 + k] * centre[2]);
    lines.push(`Pointing at altitude ${Math.round(Math.asin(h[2]) / RAD)}°, azimuth ${Math.round((Math.atan2(h[0], h[1]) / RAD + 360) % 360)}° · ${when(taken)}`);
  } else if (taken) lines.push(`Taken on ${when(taken)} · No place in the photo: planets as seen from the Earth’s centre.`);
  else lines.push('No time in the photo: planets are not shown.');
  if (result.method === 'hint') lines.push('Found with the photo’s time, place and tilt.');
  el.querySelector('[data-photo-summary]').innerHTML = lines.map(esc).join('<br>');

  // Objects as J2000 directions. Bodies only with the photo's time.
  const unit = v => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
  const bodies = taken ? frame.bodies.filter(b => b.body && !b.hidden).map(b => ({ name: translate(b.name), e: unit(apply(toJ2000, horizontalVector(b.alt, b.az))), mag: b.mag, color: b.color })) : [];
  const starLimit = Math.min(5, 2.5 + Math.log10(Math.max(1, 3000 / (across * down))) * 1.2);
  const named = frame.stars.filter(s => s.named && s.mag <= starLimit && s.catalogVector);
  // Deep-sky objects: the brighter ones in wide fields.
  const deepLimit = across * down > 1500 ? 6.5 : across * down > 300 ? 8 : 99;
  const deep = frame.deep.filter(o => o.catalogVector && (Number.isFinite(o.mag) ? o.mag <= deepLimit : deepLimit > 8));
  const inside = e => { const p = project(cam, e); return p && p[0] >= -iw * 0.02 && p[1] >= -ih * 0.02 && p[0] <= iw * 1.02 && p[1] <= ih * 1.02 ? p : null; };

  // --- Layout: the photo fitted to the screen, zoomed and panned.
  let zoom = 1, pan = [0, 0], width = 0, height = 0, dpr = 1;
  const layout = () => {
    const s = Math.min(width / iw, height / ih) * zoom;
    return { s, x0: width / 2 + pan[0] - iw * s / 2, y0: height / 2 + pan[1] - ih * s / 2 };
  };
  let frameRequest = 0;
  const requestDraw = () => { if (!frameRequest) frameRequest = requestAnimationFrame(() => { frameRequest = 0; draw(); }); };
  function draw() {
    const box = canvas.getBoundingClientRect();
    width = box.width; height = box.height; dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint(g, layout(), width, height);
  }
  // The photo and what is shown over it, the photo at L (scale s, corner
  // x0, y0) on a w × h canvas; u: the size of lines and letters (1 on the
  // screen; a saved picture's long side / 1000, as a phone showing it whole).
  function paint(g, L, w, h, u = 1) {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, L.x0, L.y0, iw * L.s, ih * L.s);
    const P = p => [L.x0 + p[0] * L.s, L.y0 + p[1] * L.s];
    g.save(); g.beginPath(); g.rect(L.x0, L.y0, iw * L.s, ih * L.s); g.clip();
    g.lineCap = 'round'; g.lineJoin = 'round';
    // A great-circle arc a–b as a polyline (the lens bends it a little),
    // broken where it leaves the photo by far: points near 90° from the
    // axis project to enormous coordinates, and WebKit then drops the
    // whole path (every line, or the whole grid).
    const far = 10 * Math.max(iw, ih);
    const arc = (a, b, steps) => {
      let open = false;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps, e = unit([0, 1, 2].map(k => a[k] * (1 - u) + b[k] * u)), p = project(cam, e);
        if (!p || !(Math.abs(p[0] - iw / 2) < far && Math.abs(p[1] - ih / 2) < far)) { open = false; continue; }
        const [x, y] = P(p);
        if (open) g.lineTo(x, y); else { g.moveTo(x, y); open = true; }
      }
    };
    if (shown.grid) {
      g.strokeStyle = 'rgba(140, 184, 255, 0.35)'; g.lineWidth = u; g.beginPath();
      const step = diagonalField > 60 ? 15 : diagonalField > 25 ? 10 : diagonalField > 10 ? 5 : diagonalField > 4 ? 2 : 1;
      const v = (a, d) => [Math.cos(d * RAD) * Math.cos(a * RAD), Math.cos(d * RAD) * Math.sin(a * RAD), Math.sin(d * RAD)];
      // Only about the field: the whole sphere at 1° steps would be 65 000 arcs.
      const reach = diagonalField / 2 + 2 * step, d0 = Math.max(-90, Math.floor((dec - reach) / step) * step), d1 = Math.min(90, Math.ceil((dec + reach) / step) * step);
      const wide = Math.max(Math.abs(d0), Math.abs(d1)) >= 89 ? 180 : reach / Math.cos(Math.max(Math.abs(d0), Math.abs(d1)) * RAD);
      const a0 = wide >= 180 ? 0 : Math.floor((ra - wide) / step) * step, a1 = wide >= 180 ? 360 : Math.ceil((ra + wide) / step) * step;
      for (let d = Math.max(d0, -90 + step); d <= Math.min(d1, 90 - step); d += step) for (let a = a0; a < a1; a += step) arc(v(a, d), v(a + step, d), 8);
      for (let a = a0; a < a1; a += step) for (let d = d0; d < d1; d += step) arc(v(a, d), v(a, d + step), 8);
      g.stroke();
    }
    if (shown.lines) {
      g.strokeStyle = 'rgba(120, 200, 255, 0.75)'; g.lineWidth = 1.4 * u; g.beginPath();
      for (const c of frame.constellations) for (const line of c.lines || []) for (let i = 1; i < line.length; i++) {
        const a = line[i - 1].catalogVector, b = line[i].catalogVector;
        if (a && b && (inside(a) || inside(b) || diagonalField > 30)) arc(a, b, 12);
      }
      g.stroke();
    }
    // The matched stars: small rings, how the photo was solved.
    if (shown.matches) {
      g.strokeStyle = 'rgba(255, 214, 120, 0.8)'; g.lineWidth = 1.2 * u;
      for (const m of matched) { const [x, y] = P([m.x, m.y]); g.beginPath(); g.arc(x, y, 5 * u, 0, 2 * Math.PI); g.stroke(); }
    }
    // Labels, the most important first, none over another.
    const placed = [], font = 13 * u;
    g.font = `600 ${font}px system-ui, -apple-system, sans-serif`; g.textBaseline = 'middle';
    const label = (text, x, y, color, dx = 8 * u) => {
      const tw = g.measureText(text).width, box = [x + dx - 2 * u, y - font / 2 - 2 * u, x + dx + tw + 2 * u, y + font / 2 + 2 * u];
      if (box[2] < 0 || box[0] > w || box[3] < 0 || box[1] > h) return false;
      if (placed.some(b => b[0] < box[2] && box[0] < b[2] && b[1] < box[3] && box[1] < b[3])) return false;
      placed.push(box);
      g.lineWidth = 3 * u; g.strokeStyle = 'rgba(0, 0, 0, 0.75)'; g.strokeText(text, x + dx, y);
      g.fillStyle = color; g.fillText(text, x + dx, y);
      return true;
    };
    for (const b of bodies) {
      const p = inside(b.e);
      if (!p) continue;
      const [x, y] = P(p);
      g.fillStyle = b.color || '#ffd36c'; g.beginPath(); g.arc(x, y, 4 * u, 0, 2 * Math.PI); g.fill();
      label(b.name, x, y, '#ffe6a8');
    }
    if (shown.names) for (const s of named) {
      const p = inside(s.catalogVector);
      if (p) { const [x, y] = P(p); label(s.name, x, y, '#ffffff'); }
    }
    if (shown.deep) {
      g.strokeStyle = 'rgba(255, 140, 200, 0.85)'; g.lineWidth = 1.2 * u;
      for (const o of deep) {
        const p = inside(o.catalogVector);
        if (!p) continue;
        const [x, y] = P(p), r = Math.max(5 * u, (o.size?.[0] || 5) / 60 / 2 * RAD * cam.f * L.s);
        g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.stroke();
        label(o.name, x, y, '#ffb3dc', r + 3 * u);
      }
    }
    if (shown.names) {
      g.font = `500 ${font}px system-ui, -apple-system, sans-serif`;
      for (const c of frame.constellations) {
        const p = c.catalogVector && inside(c.catalogVector);
        if (!p) continue;
        const [x, y] = P(p), text = c.name.toUpperCase();
        label(text, x - g.measureText(text).width / 2, y, 'rgba(150, 210, 255, 0.9)', 0);
      }
    }
    g.restore();
  }

  // --- Gestures: drag to pan, pinch, wheel or double-tap to zoom.
  const pointers = new Map();
  let gesture = null;
  const zoomAt = (factor, x, y) => {
    const next = Math.max(1, Math.min(40, zoom * factor)), k = next / zoom;
    pan = [(pan[0] - (x - width / 2)) * k + (x - width / 2), (pan[1] - (y - height / 2)) * k + (y - height / 2)];
    zoom = next;
    if (zoom === 1) pan = [0, 0];
    requestDraw();
  };
  const at = event => { const b = canvas.getBoundingClientRect(); return [event.clientX - b.left, event.clientY - b.top]; };
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId); pointers.set(event.pointerId, at(event));
    const p = [...pointers.values()];
    gesture = p.length === 1 ? { pan: [...pan], from: p[0] } : { zoom, d: Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]), mid: [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2], pan: [...pan] };
  });
  canvas.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId) || !gesture) return;
    pointers.set(event.pointerId, at(event));
    const p = [...pointers.values()];
    if (p.length === 1 && gesture.from) pan = [gesture.pan[0] + p[0][0] - gesture.from[0], gesture.pan[1] + p[0][1] - gesture.from[1]];
    else if (p.length >= 2 && gesture.d) {
      const d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
      zoom = gesture.zoom; pan = [...gesture.pan];
      zoomAt(d / gesture.d, ...gesture.mid);
    }
    requestDraw();
  });
  const release = event => { pointers.delete(event.pointerId); gesture = pointers.size === 1 ? { pan: [...pan], from: [...pointers.values()][0] } : null; };
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('dblclick', event => zoomAt(zoom > 1 ? 1 / zoom : 3, ...at(event)));
  canvas.addEventListener('wheel', event => { event.preventDefault(); zoomAt(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)), ...at(event)); }, { passive: false });

  // --- Saving: the picture as shown, or the photo itself, both with their
  // sky coordinates (avm.js) and the photo's own EXIF.
  const base = name.replace(/\.[^.]+$/, '');
  const avm = (width, height, toPhoto, fromPhoto) => {
    const wcs = skyWcs(cam, { width, height, toPhoto, fromPhoto });
    const fit = wcs.sip ? `TAN-SIP order ${wcs.sip.order}, within ${wcs.error.toFixed(2)} px of the solved lens` : 'TAN';
    return avmPacket(wcs, { taken: taken != null ? taken * 1000 : null, notes: `Plate solved by Coelum from ${result.n} stars, rms ${result.rms.toFixed(2)} px; lens ${Math.round(result.focal35)} mm (35 mm equivalent); ${fit}.` });
  };
  const comment = `Coelum: centre RA ${(ra / 15).toFixed(4)} h, Dec ${dec.toFixed(4)} deg, field ${across.toFixed(2)} x ${down.toFixed(2)} deg.`;
  // The photo, at most MAX_PIXELS, with or without the drawings, as a JPEG.
  async function rendered(drawings) {
    const k = Math.min(1, Math.sqrt(MAX_PIXELS * 0.98 / (iw * ih))), w = Math.round(iw * k), h = Math.round(ih * k);
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const g = out.getContext('2d');
    if (drawings) paint(g, { s: w / iw, x0: 0, y0: 0 }, w, h, Math.max(w, h) / 1000);
    else { g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h); }
    const blob = await new Promise(resolve => out.toBlob(resolve, 'image/jpeg', 0.92));
    out.width = out.height = 0;
    if (!blob) throw new Error('no picture');
    let bytes = new Uint8Array(await blob.arrayBuffer());
    try { bytes = withExif(bytes, exifBlock({ width: w, height: h, software: 'Coelum', comment }, await originalExif(file))); } catch { /* saved without the photo's EXIF */ }
    return withXmp(bytes, avm(w, h, (x, y) => [x * iw / w, y * ih / h], (x, y) => [x * w / iw, y * h / ih]));
  }
  // The photo's own bytes when JPEG or PNG (the stored pixels: those the
  // browser showed, turned by the EXIF orientation), else re-encoded.
  async function original() {
    const bytes = new Uint8Array(await file.arrayBuffer()), size = storedSize(bytes);
    if (size) {
      let o = bytes[0] === 0xFF ? meta?.orientation || 1 : 1;
      // A square photo shows no turn: its orientation is trusted.
      const turned = size[0] === ih && size[1] === iw && iw !== ih;
      if (iw !== ih && turned !== (o >= 5 && o <= 8)) o = turned ? null : 1;
      if (o && (o >= 5 ? size[0] === ih && size[1] === iw : size[0] === iw && size[1] === ih)) {
        const map = orientationMap(o, size[0], size[1]);
        return { bytes: withXmp(bytes, avm(size[0], size[1], map.toPhoto, map.fromPhoto)), type: bytes[0] === 0xFF ? 'jpeg' : 'png' };
      }
    }
    return { bytes: await rendered(false), type: 'jpeg' };
  }
  let saving = false;
  async function save(kind) {
    if (saving) return;
    saving = true;
    for (const b of el.querySelectorAll('[data-photo-act^="save"]')) b.disabled = true;
    let picture;
    try {
      picture = kind === 'shown' ? { bytes: await rendered(true), type: 'jpeg' } : await original();
    } catch (error) {
      console.warn('Stars in a photo: not saved', error);
      toast(translate('The photo could not be saved.'));
    } finally {
      saving = false;
      for (const b of el.querySelectorAll('[data-photo-act^="save"]')) b.disabled = false;
    }
    if (!picture) return;
    const ext = picture.type === 'png' ? 'png' : 'jpg', out = new File([picture.bytes], `${base}-${kind === 'shown' ? 'coelum' : 'avm'}.${ext}`, { type: `image/${picture.type}` });
    if (navigator.canShare?.({ files: [out] })) {
      try { await navigator.share({ files: [out] }); return; } catch (error) { if (error?.name === 'AbortError') return; }
    }
    const a = document.createElement('a'), href = URL.createObjectURL(out);
    a.href = href; a.download = out.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  }

  // --- Actions.
  const close = () => {
    if (!el.isConnected) return;
    el.remove(); URL.revokeObjectURL(url);
    removeEventListener('resize', requestDraw); document.removeEventListener('keydown', key, true);
    onClose();
  };
  const key = event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } };
  document.addEventListener('keydown', key, true);
  addEventListener('resize', requestDraw);
  el.addEventListener('click', async event => {
    const layer = event.target.closest('[data-photo-layer]'), act = event.target.closest('[data-photo-act]')?.dataset.photoAct;
    if (layer) { shown[layer.dataset.photoLayer] = !shown[layer.dataset.photoLayer]; layer.setAttribute('aria-pressed', String(shown[layer.dataset.photoLayer])); requestDraw(); }
    else if (act === 'close') close();
    else if (act === 'save-shown') save('shown');
    else if (act === 'save-avm') save('avm');
    else if (act === 'sky') {
      close();
      if (gps) await explorer.setPlace({ lat: gps[0], lon: gps[1], h: gps[2], name: `${gps[0].toFixed(3)}°, ${gps[1].toFixed(3)}°` });
      if (taken) explorer.setTime(Math.round(taken));
      explorer.look(centre, diagonalField);
      const M = horizonToJ2000(skyFrame(explorer.time, explorer.place));
      if (M[2] * centre[0] + M[5] * centre[1] + M[8] * centre[2] < 0) toast(translate('The photo’s centre is below the horizon at this time and place.'));
    }
  });
  el.querySelector('[data-photo-act="close"]').focus({ preventScroll: true });
  requestDraw();
  return { close };
}

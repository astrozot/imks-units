// A photo taken earlier, or just now over the live camera (capture), with
// the panorama's outline (and names) drawn on it. Steps: where it was taken (from the photo's GPS, the trip log at its
// time, or a rough place; exact or approximate), then lining the outline up
// with the photo, then saving the photo with the outline.
//
// While lining up, one finger moves the outline and two fingers only look
// closer (photo and outline together), so that it can be matched in detail.
// Without a fixed point a drag turns it whole; a tap on the outline fixes that
// point (a pin: the ground there, on its place in the photo), and a drag
// elsewhere then sizes (the lens) and tilts it about the point. Two pins or more
// decide the camera; each can be moved, and summits' dots dragged onto the
// summits are pins too. With an approximate place and enough pins (resection,
// js/resection.js), the place is solved as well, and the view is built again
// there until it settles.
//
// Each summit or place is named or not: as many as there is room for (base
// 'name'), until one is tapped, in the photo or in the list; from then on
// those shown are the ones chosen. The picture saved looks as on the screen.
//
// A trip's photo is kept with its outline as data (snapshot) instead: opened
// again with it, it starts where it was left.
//
// Photo geometry (js/photometa.js, js/resection.js): a picture point u is
// its offset from the photo's centre (x right, y down) in units of the
// photo's long side; k the focal length in the same unit; V the camera's
// world-to-camera rotation (rows left, up, forward).
import { photoMetaFromFile, readPhotoMeta, photoHeading, photoFocal, photoRotation, originalExif, exifBlock, withExif, FULL_FRAME_DIAGONAL } from '../js/photometa.js';
import { EYE_HEIGHT } from '../js/terrainmesh.js';
import { resect, minimumLandmarks, landmarkDirection, picturePoint, pictureRay } from '../js/resection.js';
import { terrainFeaturePosition } from '../js/terrainfeatures.js';
import { declination } from '../js/geomag.js';
import { lookOf } from './pano-phone.js';
import { drawSkyline, skylineOf, labelCandidates, drawNames, imageUnit } from './pano-overlay.js';
import { surfaceEyeAt } from './photo-place.js';
import { pickTerrainPoint } from '../js/terrainlens.js';
import { fitTwoPoints, alignPairs } from '../js/twopoint.js';
import { sendImage } from './send-image.js';
import { t, getLocale } from '../js/i18n.js';

// A main phone lens (26 mm equivalent, 4:3) when the photo does not say.
const DEFAULT_FOCAL = 26 / (.8 * FULL_FRAME_DIAGONAL);
// The place counts as reached when the solved one is this close to where
// the view was built (m); at most this many rebuilds after a fit.
const SETTLED = 15, MAX_ROUNDS = 4;
// The largest canvas iOS allows (pixels), for the saved photo.
const MAX_PIXELS = 16.7e6;
const RAD = Math.PI / 180;
// A touch that moves less than this (px) is a tap.
const TAP = 6;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const apply = (M, v) => [0, 1, 2].map(r => M[3 * r] * v[0] + M[3 * r + 1] * v[1] + M[3 * r + 2] * v[2]);
const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
// The rotation by `angle` about the unit `axis` (camera frame).
const about = (axis, angle) => {
  const [a, b, c] = axis, s = Math.sin(angle), q = Math.cos(angle), C = 1 - q;
  return [q + a * a * C, a * b * C - c * s, a * c * C + b * s, a * b * C + c * s, q + b * b * C, b * c * C - a * s, a * c * C - b * s, b * c * C + a * s, q + c * c * C];
};
const transpose = M => [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// The horizon's tilt in the picture, and the same view tilted so.
const rollOf = V => Math.atan2(V[2], V[5]);
const rolled = (V, roll) => mul(about([0, 0, 1], rollOf(V) - roll), V);
const dotOf = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// The camera V turned about the world axis n (unit) so that the world
// direction seen along the camera ray `to` swings, about n, onto w.
const swing = (V, n, to, w) => {
  const t = apply(transpose(V), to), along = v => v.map((x, i) => x - dotOf(v, n) * n[i]);
  const a = along(t), b = along(w);
  if (Math.hypot(...a) < 1e-9 || Math.hypot(...b) < 1e-9) return V;
  return mul(V, transpose(about(n, Math.atan2(dotOf(n, cross(a, b)), dotOf(a, b)))));
};
// Drag the outline: what was under the camera ray `from` comes under `to`,
// turning only about the vertical and the level axis across the view, so
// its horizon keeps its roll (a single rotation from one ray to the other
// tilts it on long drags).
function turnLevel(V, from, to) {
  const w = apply(transpose(V), from);
  for (let i = 0; i < 12; i++) {
    V = swing(V, [0, 0, 1], to, w);
    const h = cross([0, 0, 1], [V[6], V[7], V[8]]), s = Math.hypot(...h);
    if (s < 1e-6) break;
    V = swing(V, h.map(x => x / s), to, w);
  }
  return V;
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const formatPlace = p => `${p[0].toFixed(5)}, ${p[1].toFixed(5)}`;
const formatMetres = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km`;

// view(): the panorama shown ({ surface, labels, skyline }) or null while
// building; at(): where it is (or is being built) and its title;
// openAt(place, options): build the panorama there; positionAt(ms): the
// trip log's place then ({ place, gap }) or null; labelSettings(): the
// name groups on; pending(): its names are still being found; notify(message): said when it is over; onActive(on): photo mode started or ended.
export function photoMode({ root, canvas, overlay, view, at, openAt, search = null, positionAt = () => null, pending = () => false, labelSettings = () => ({}), status = () => {}, requestDraw, notify = () => {}, onActive = () => {} }) {
  const scene = root.querySelector('.mountain-scene');
  const photoCanvas = document.createElement('canvas');
  // Hidden and never a pointer target (Aqua shares the viewer, not the CSS).
  photoCanvas.className = 'pano-photo'; photoCanvas.setAttribute('aria-hidden', 'true'); photoCanvas.hidden = true; photoCanvas.style.pointerEvents = 'none';
  scene.insertBefore(photoCanvas, overlay);
  const tool = (act, icon, label, title = '') => `<button type="button" data-act="${act}"${title ? ` title="${title}"` : ''}><svg aria-hidden="true"><use href="#${icon}"/></svg><span>${label}</span></button>`;
  const panel = document.createElement('div');
  panel.className = 'photo-panel'; panel.hidden = true;
  panel.innerHTML = '<p class="photo-status" role="status"></p><div class="photo-names" hidden></div>'
    + '<div class="photo-tools" data-tools="align">' + tool('exact', 'i-locate', 'Exact place', 'The photo’s place is exact (else it is found from the pins)') + tool('undo', 'i-undo', 'Undo') + tool('reset', 'i-loop', 'Reset', 'No fixed points; size and tilt as at first') + '</div>'
    + '<div class="photo-tools" data-tools="view" hidden>' + tool('outline', 'i-mountain', 'Outline') + tool('choose', 'i-tag', 'Choose names') + '</div>'
    + '<div class="photo-tabs" role="group"><button type="button" data-stage="align">Line up</button><button type="button" data-stage="view"><span>Names</span></button></div>';
  // The one way to finish, at the top right; the arrow at the left leaves.
  const saveButton = document.createElement('button');
  saveButton.type = 'button'; saveButton.className = 'photo-save'; saveButton.textContent = 'Save'; saveButton.hidden = true;
  root.querySelector('.pano-top').append(saveButton);
  const statusLine = panel.querySelector('.photo-status'), namesList = panel.querySelector('.photo-names');
  const sheet = document.createElement('div');
  sheet.className = 'photo-sheet'; sheet.hidden = true; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Where the photo was taken');
  const confirm = document.createElement('div');
  confirm.className = 'photo-confirm'; confirm.hidden = true; confirm.setAttribute('role', 'alertdialog'); confirm.setAttribute('aria-label', 'Leave without saving?');
  confirm.innerHTML = '<div><b>Leave without saving?</b><p>Your changes to this photo will be lost.</p><div class="actions"><button type="button" data-confirm="leave">Leave</button><button type="button" class="primary" data-confirm="stay">Keep editing</button></div></div>';
  // The image is ready, but the phone wants a new tap to share it.
  const ready = document.createElement('div');
  ready.className = 'photo-confirm'; ready.hidden = true; ready.setAttribute('role', 'alertdialog'); ready.setAttribute('aria-label', 'The image is ready');
  ready.innerHTML = '<div><b>The image is ready</b><p>Share it, or save it to your photos.</p><div class="actions"><button type="button" data-ready="no">Cancel</button><button type="button" class="primary" data-ready="yes">Share</button></div></div>';
  root.append(panel, sheet, confirm, ready);
  let answerReady = null;
  const tapAgain = () => new Promise(resolve => { answerReady = yes => { answerReady = null; ready.hidden = true; resolve(yes); }; ready.hidden = false; });
  ready.onclick = event => { const answer = event.target.closest('[data-ready]')?.dataset.ready; if (answer) answerReady?.(answer === 'yes'); };

  let active = false, stage = null, image = null, preview = null, url = null, meta = null, name = '', source = null;
  let iw = 0, ih = 0, L = 1;
  // The photo's camera, lens and place; focalKnown: the lens from the photo.
  let V = null, k = DEFAULT_FOCAL, focalKnown = false, photoPlace = null, exact = true;
  let pins = [], fitInfo = null, rounds = 0, rebuilding = false;
  // What is drawn: the outline, and for each label 'name' or 'off' (base, else
  // as chosen by its key).
  let outlineOn = true, base = 'name', rows = [];
  const chosenFor = new Map();
  // shot: taken over the live camera, not a file.
  let shot = false;
  // Changed since it was opened or kept; the states before each change (undo).
  let dirty = false, past = [];
  // For a trip's photo: keep(snapshot) stores its outline; ended(): closed.
  // home: the lens and tilt before any change; lastTap: for a double tap.
  let keep = null, ended = null, home = null, lastTap = null, restored = false;
  // How the photo lies on screen: zoom over fitting it, and the centre's shift.
  let zoom = 1, pan = [0, 0], geometry = null, hits = [], placements = new Map();
  const pointers = new Map();
  let gesture = null;

  // --- Opening a photo.
  async function start(file, { here = null, saved = null, keep: keepWith = null, ended: endWith = null } = {}) {
    ended = null;
    close({ quiet: true });
    let img;
    try {
      [meta, img] = await Promise.all([photoMetaFromFile(file), decode(file)]);
    } catch (error) { status({ kind: 'note', message: error.message }); return false; }
    source = file; name = (file.name || 'photo').replace(/\.[^.]+$/, '');
    show(img, img.naturalWidth, img.naturalHeight, 'where');
    keep = keepWith; ended = endWith;
    if (saved) restore(saved); else askWhere(here);
    requestDraw();
    return true;
  }
  // The live camera's frame (a canvas, the lens's axis at its centre), with
  // the camera's rotation and focal length then (in long sides): straight to
  // lining up. known: the focal length is measured or the phone model's.
  function capture({ image: frame, place, rotation, focal, known = false }) {
    ended = null; close({ quiet: true });
    const ms = Date.now(), local = new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 19);
    meta = { gps: null, taken: { ms, local, source: 'zone' } };
    source = null; name = `terra-${local.replace('T', '-').replace(/:/g, '')}`;
    show(frame, frame.width, frame.height, 'align');
    shot = true; photoPlace = place.slice(0, 2); exact = true;
    dirty = true; V = [...rotation]; k = focal; focalKnown = known; home = { k, roll: rollOf(V) };
    build();
    renderPanel(); requestDraw();
  }
  function show(img, width, height, first) {
    image = img; iw = width; ih = height; L = Math.max(iw, ih);
    const s = Math.min(1, 2560 / L);
    preview = document.createElement('canvas'); preview.width = Math.round(iw * s); preview.height = Math.round(ih * s);
    preview.getContext('2d').drawImage(img, 0, 0, preview.width, preview.height);
    active = true; stage = first; shot = false; zoom = 1; pan = [0, 0]; pins = []; fitInfo = null; rounds = 0; rebuilding = false; keep = null; lastTap = null; restored = false;
    outlineOn = true; base = 'name'; rows = []; dirty = false; past = []; confirm.hidden = true; chosenFor.clear(); placements = new Map(); namesList.hidden = true;
    root.classList.add('photo-on'); photoCanvas.hidden = false; onActive(true);
  }
  function decode(file) {
    return new Promise((resolve, reject) => {
      url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(/heic|heif/i.test(file.type || file.name) ? 'This browser cannot open HEIC photos: choose the photo again from the Photos picker, or as a JPEG.' : 'This image could not be opened.'));
      img.src = url;
    });
  }
  function close({ quiet = false } = {}) {
    if (!active) return;
    active = false; stage = null; image = null; preview = null; meta = null; source = null; pins = []; gesture = null; pointers.clear();
    if (url) URL.revokeObjectURL(url); url = null;
    panel.hidden = true; sheet.hidden = true; saveButton.hidden = true; confirm.hidden = true; answerReady?.(false); root.classList.remove('photo-on'); photoCanvas.hidden = true;
    const g = photoCanvas.getContext('2d'); g.clearRect(0, 0, photoCanvas.width, photoCanvas.height);
    const done = ended; ended = keep = null;
    onActive(false);
    if (!quiet) requestDraw();
    if (done) setTimeout(done);
  }

  // Leaves, unless there are changes: then asks first. True: left.
  function leave() {
    if (!active) return true;
    if (!dirty) { close(); return true; }
    confirm.hidden = false; confirm.querySelector('[data-confirm="stay"]').focus();
    return false;
  }
  confirm.onclick = event => {
    const answer = event.target.closest('[data-confirm]')?.dataset.confirm;
    if (answer === 'leave') close(); else if (answer || event.target === confirm) confirm.hidden = true;
  };
  // --- Undo: the camera, pins and place before each change.
  const stateNow = () => ({ V: [...V], k, pins: pins.map(p => ({ ...p, u: [...p.u] })), place: photoPlace, exact });
  function remember(before) { past.push(before); if (past.length > 100) past.shift(); dirty = true; }
  function goBack(to) {
    V = [...to.V]; k = to.k; pins = to.pins.map(p => ({ ...p, u: [...p.u] })); photoPlace = to.place; exact = to.exact; rounds = 0; fitInfo = null;
    const before = rebuilding; build(); if (rebuilding && !before) restored = true;
  }

  // --- Step 1: where it was taken.
  const takenText = () => {
    if (!meta?.taken) return '';
    const d = new Date(meta.taken.ms);
    return d.toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  };
  function askWhere(here) {
    const choices = [];
    const g = meta.gps;
    if (g) choices.push({ id: 'gps', place: [g.lat, g.lon], exact: true, title: 'Where the photo says', detail: `${formatPlace([g.lat, g.lon])}${Number.isFinite(g.accuracy) ? ` · ±${Math.round(g.accuracy)} m` : ''}` });
    const logged = meta.taken ? positionAt(meta.taken.ms) : null;
    if (logged) choices.push({ id: 'trip', place: logged.place, exact: false, title: 'On your recorded trip', detail: `${formatPlace(logged.place)} · nearest point ${Math.max(1, Math.round(logged.gap / 60000))} min from the photo` });
    const there = here || at();
    if (there?.place) choices.push({ id: 'here', place: there.place.slice(0, 2), exact: false, title: there.name || 'Here', detail: formatPlace(there.place) });
    choices.push({ id: 'search', place: null, exact: false, title: 'Find a place…', detail: 'A summit, hut, village or lake near where you stood' });
    // What the photo lacks, and how to keep it next time.
    const missing = [!g && 'location', !meta.taken && 'time', !meta.focal35 && 'lens'].filter(Boolean);
    const hint = !meta.exif ? 'This copy carries no photo data (time, place, lens). On an iPhone, choose the photo in Terra’s picker, or share it with Options › All Photos Data.'
      : missing.length ? `No ${missing.join(', ')} in this copy.${!g ? ' On an iPhone, tap Options › Location when choosing the photo.' : ''}` : '';
    let chosen = choices[0];
    const render = () => {
      sheet.innerHTML = `<h3>Where was this photo taken?</h3>${takenText() ? `<p class="kicker">${esc(takenText())}${meta.model ? ` · ${esc(meta.model)}` : ''}</p>` : ''}
        <div class="photo-choices" role="radiogroup">${choices.map(c => `<button type="button" role="radio" data-choice="${c.id}" aria-checked="${c === chosen}"><b>${esc(c.title)}</b><span>${esc(c.detail)}</span></button>`).join('')}</div>
        <label class="photo-exact"><input type="checkbox" ${chosen?.exact ? 'checked' : ''}> I know this is the exact spot</label>
        <p class="hint"><span>${esc(chosen?.exact ? 'The outline is lined up by turning and sizing it.' : 'Approximate: pin three summits on the photo (four if the lens is unknown) and Terra finds the spot.')}</span>${hint ? ` <span>${esc(hint)}</span>` : ''}</p>
        <div class="actions"><button type="button" class="primary" data-act="go" ${chosen?.place ? '' : 'disabled'}>Continue</button><button type="button" data-act="cancel">Cancel</button></div>`;
      sheet.querySelector('.photo-exact input').onchange = event => { if (chosen) chosen.exact = event.target.checked; render(); };
    };
    sheet.onclick = event => {
      const choice = event.target.closest('[data-choice]'), act = event.target.closest('[data-act]')?.dataset.act;
      if (choice) {
        const c = choices.find(x => x.id === choice.dataset.choice);
        if (c.id === 'search' && search) {
          const center = (chosen?.place || there?.place || [0, 0]).slice(0, 2);
          search.open({ center, world: true, note: 'Where you stood, roughly: a summit, hut, village or lake nearby.', onPick: f => { c.place = [f.lat, f.lon]; c.detail = `${f.name} · ${formatPlace(c.place)}`; c.exact = false; chosen = c; render(); } });
          return;
        }
        chosen = c; render(); return;
      }
      if (act === 'cancel') close();
      else if (act === 'go' && chosen?.place) begin(chosen.place, chosen.exact);
    };
    render(); sheet.hidden = false; panel.hidden = true;
  }

  // --- Step 2: lining up.
  function begin(place, isExact) {
    sheet.hidden = true;
    photoPlace = place; exact = isExact;
    const heading = firstView();
    stage = 'align'; pins = []; fitInfo = null; rounds = 0;
    if (heading === null) status({ kind: 'note', message: 'No compass heading in the photo: drag the outline round until it matches.' });
    build();
    renderPanel(); requestDraw();
  }
  // The camera as the photo's data gives it; returns the heading, or null.
  function firstView() {
    const heading = photoHeading(meta, (lat, lon) => declination(lat, lon, { height: meta.gps?.altitude || 0 }));
    const fromPhoto = photoFocal(meta, iw, ih);
    focalKnown = !!fromPhoto; k = fromPhoto || DEFAULT_FOCAL;
    V = photoRotation(heading ?? 0, meta.gravity?.down);
    home = { k, roll: rollOf(V) };
    return heading;
  }
  // As it was kept (snapshot), to be changed.
  function restore(saved) {
    sheet.hidden = true;
    firstView();
    photoPlace = [...saved.place]; exact = saved.exact; V = [...saved.rotation]; k = saved.focal;
    pins = saved.pins.map(p => ({ ...p, u: [...p.u] }));
    outlineOn = saved.outline; base = saved.base; for (const [key, mode] of Object.entries(saved.chosen)) chosenFor.set(key, mode);
    stage = 'align';
    // (Built for it: the view stays as kept, even where a new fit would differ.)
    build(); restored = rebuilding;
    renderPanel(); requestDraw();
  }
  // What a trip's photo keeps: the camera, pins and choices, to go on from; and
  // the lines and names themselves (points as u), to be drawn without a panorama.
  function snapshot(current) {
    const [w, h] = savedSize(), long = Math.max(w, h), round = v => Math.round(v * 1e5) / 1e5, inside = p => Math.abs(p.x) < .6 && Math.abs(p.y) < .6;
    const lines = [];
    for (const line of skylineOf(projector({ cx: 0, cy: 0, s: 1 / L }), profileOf(current))) {
      let part = null;
      for (const p of line) { if (!inside(p)) { part = null; continue; } if (!part) lines.push(part = []); part.push([round(p.x), round(p.y)]); }
    }
    const labels = inPhoto(current, w, h).map(c => ({ key: c.f.key, name: c.f.name, elevation: Number.isFinite(c.f.elevation) ? c.f.elevation : null, group: c.group, score: c.score, u: [round((c.x - w / 2) / long), round((c.y - h / 2) / long)] }));
    return { place: [...photoPlace], exact, rotation: [...V], focal: k, pins: pins.map(p => ({ key: p.key, name: p.name, target: [...p.target], u: [...p.u] })), outline: outlineOn, base, chosen: Object.fromEntries(chosenFor), lines, labels };
  }
  // Shown as the panorama's title (not translated there): in the interface's language.
  const titleText = () => `${t('Photo')}${takenText() ? ` · ${takenText()}` : ''}`;
  // Build the view at the photo's place, unless it is already there.
  function build() {
    const shown = view()?.surface.place;
    if (shown && terrainFeaturePosition(shown, ...photoPlace).distance < SETTLED) return;
    rebuilding = true;
    openAt([...photoPlace], { title: titleText(), facing: lookOf(V).az });
  }
  // The panorama changed (built, or its names arrived).
  function viewChanged() {
    if (!active || stage === 'where') return;
    const shown = view()?.surface.place;
    if (rebuilding && shown && terrainFeaturePosition(shown, ...photoPlace).distance < SETTLED * 2) {
      rebuilding = false;
      // Fit again from here (the eye now known exactly), and go on if the
      // place still moves.
      if (!exact && pins.length && !restored) fit({ final: true });
      restored = false;
    }
    renderPanel(); requestDraw();
  }

  // The pins as landmarks for resection.
  const marks = () => pins.map(p => ({ u: p.u, target: p.target }));
  const eyeAt = () => { const s = view()?.surface; return s ? (lat, lon) => surfaceEyeAt(s, lat, lon) : null; };
  // Solve the camera (and lens) from the pins; `final` (a pin was let go):
  // with an approximate place and enough pins, the place too.
  function fit({ final = false } = {}) {
    const surface = view()?.surface;
    if (!pins.length || !surface) return;
    const eyeFn = eyeAt(), eye = eyeFn(...photoPlace) ?? surface.eye;
    if (pins.length === 1) {
      const p = pins[0], w = landmarkDirection(photoPlace, eye, p.target);
      V = turnLevel(V, apply(V, w), pictureRay(p.u, k));
      fitInfo = null; return;
    }
    const position = final && !exact && pins.length >= minimumLandmarks({ position: true, focal: !focalKnown });
    // The lens: solved when the photo does not give it; a given one is only
    // refined at an exact place (elsewhere it would absorb the place's error).
    const apart = Math.max(...pins.map(p => Math.hypot(p.u[0] - pins[0].u[0], p.u[1] - pins[0].u[1])));
    const focal = !focalKnown || (exact && (pins.length >= 3 || apart > .12));
    const result = resect(marks(), { place: photoPlace, rotation: V, focal: k, eye }, { position, focal, eyeAt: eyeFn });
    if (!result.ok) { fitInfo = { failed: result.reason }; return; }
    V = result.rotation; k = result.focal; fitInfo = result;
    if (!position) return;
    photoPlace = result.place;
    const shown = surface.place, off = terrainFeaturePosition(shown, ...photoPlace).distance;
    if (off > SETTLED && rounds < MAX_ROUNDS) { rounds++; build(); }
  }

  const needed = () => minimumLandmarks({ position: true, focal: !focalKnown });
  const lensText = () => `${Math.round(k * FULL_FRAME_DIAGONAL * L / Math.hypot(iw, ih))} mm`;
  function renderPanel() {
    if (!active || stage === 'where') { panel.hidden = saveButton.hidden = true; return; }
    let text;
    if (stage === 'view' && !rebuilding && pending()) text = 'Finding the names…';
    else if (stage === 'view') text = 'Tap a summit or place to add or remove its name.';
    else if (rebuilding) text = `Building the view at the new place (${formatPlace(photoPlace)})…`;
    else if (!pins.length) text = exact ? 'Drag the outline onto the photo. Zoom in to see where it matches, and tap it there to fix that point.' : 'Drag the outline onto the photo, then zoom in and drag summits’ dots onto them in the photo.';
    else if (exact && pins.length === 1) text = 'Point fixed. Drag elsewhere to size and tilt the outline about it; tap the point to free it.';
    else {
      const parts = [`${pins.length} point${pins.length > 1 ? 's' : ''} fixed`, `lens ${lensText()}`];
      if (fitInfo?.ok) parts.push(`off by ${fitInfo.rms < .05 ? '<0.05' : fitInfo.rms.toFixed(2)}°${fitInfo.rms > .5 && pins[fitInfo.worst]?.name ? ` (most: ${pins[fitInfo.worst].name})` : ''}`);
      if (fitInfo?.failed) parts.push(fitInfo.failed === 'far' ? 'no position nearby fits: check the pins' : 'no fit: check the pins');
      if (!exact) parts.push(pins.length < needed() ? `${needed() - pins.length} more to find the place` : fitInfo?.uncertainty ? `place ±${formatMetres(fitInfo.uncertainty)}${fitInfo.moved > SETTLED ? `, moved ${formatMetres(fitInfo.moved)}` : ''}` : 'place found');
      text = parts.join(' · ');
    }
    statusLine.textContent = text;
    // (Updated in place: nothing moves, and a tap or the breathing is not cut.)
    const waiting = rebuilding || !view() || pending(), set = (act, { on = null, off = false }) => { const b = panel.querySelector(`[data-act="${act}"]`); b.disabled = off; if (on !== null) b.setAttribute('aria-pressed', String(on)); };
    for (const b of panel.querySelectorAll('[data-stage]')) b.setAttribute('aria-pressed', String(b.dataset.stage === stage));
    panel.querySelector('[data-stage="view"]').setAttribute('aria-busy', String(waiting));
    for (const group of panel.querySelectorAll('[data-tools]')) group.hidden = group.dataset.tools !== stage;
    set('exact', { on: exact }); set('undo', { off: !past.length }); set('reset', {});
    set('outline', { on: outlineOn }); set('choose', { on: !namesList.hidden, off: !view()?.labels.length });
    // Not before the names have come: they are saved too.
    saveButton.hidden = false; saveButton.disabled = waiting || saving;
    renderNames();
    panel.hidden = false;
  }
  // Named or not (or, in the list, for all).
  const modes = (attribute, now) => `<span class="photo-modes" role="group">${[['name', 'Show'], ['off', 'Hide']].map(([mode, label]) => `<button type="button" ${attribute} data-mode="${mode}" aria-pressed="${mode === now}">${label}</button>`).join('')}</span>`;
  const detail = f => `<span class="photo-label"><b translate="no">${esc(f.name)}</b><small translate="no">${[Number.isFinite(f.elevation) && `${Math.round(f.elevation)} m`, formatMetres(f.distance)].filter(Boolean).join(' · ')}</small></span>`;
  // The names the picture shows (their keys).
  function namesShown(current) {
    const [w, h] = savedSize();
    return new Set(compose(scratch(), current, w, h).map(hit => hit.f.key));
  }
  // One is added or taken away: the others stay as they are from now on.
  function setName(key, on) {
    const current = view(); if (!current) return;
    if (base === 'name') {
      // (On the screen those seen; beyond its edges, when zoomed in, those of the whole picture.)
      const { W, H } = geometry, inside = new Map(inPhoto(current, ...savedSize()).map(c => { const p = projector(geometry)(c.f.vector); return [c.f.key, !!p && p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H]; }));
      const now = [...[...namesShown(current)].filter(k => !inside.get(k)), ...hits.filter(h => !h.dot).map(h => h.f.key)].filter(k => chosenFor.get(k) !== 'off');
      base = 'off'; chosenFor.clear(); for (const k of now) chosenFor.set(k, 'name');
    }
    if (on) chosenFor.set(key, 'name'); else chosenFor.delete(key);
    dirty = true;
  }
  // The list: all that lies in the photo, from left to right.
  function renderNames() {
    const current = view();
    if (namesList.hidden) return;
    if (!current || !V) { namesList.innerHTML = ''; rows = []; return; }
    const [w, h] = savedSize(), shown = namesShown(current);
    rows = inPhoto(current, w, h).sort((a, b) => a.x - b.x).map(c => c.f);
    namesList.innerHTML = `<div class="photo-row all"><span class="photo-label"><b>All</b></span>${modes('data-for="all"', chosenFor.size ? null : base)}</div>${rows.map((f, i) => `<div class="photo-row">${detail(f)}${modes(`data-for="${i}"`, shown.has(f.key) ? 'name' : 'off')}</div>`).join('')}`;
  }
  let scratchContext = null;
  const scratch = () => scratchContext ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
  panel.onclick = event => {
    const set = event.target.closest('[data-mode]');
    if (set) {
      const { mode, for: which } = set.dataset;
      if (which === 'all') { base = mode; chosenFor.clear(); dirty = true; }
      else if (rows[which]) setName(rows[which].key, mode === 'name');
      renderPanel(); requestDraw(); return;
    }
    const act = event.target.closest('[data-act]')?.dataset.act, tab = event.target.closest('[data-stage]')?.dataset.stage;
    if (tab) { if (tab === stage) return; stage = tab; namesList.hidden = true; }
    else if (act === 'exact') { remember(stateNow()); exact = !exact; rounds = 0; fit({ final: true }); }
    else if (act === 'undo') { if (past.length) goBack(past.pop()); }
    else if (act === 'reset') { remember(stateNow()); pins = []; fitInfo = null; resetSize(); }
    else if (act === 'outline') { outlineOn = !outlineOn; dirty = true; }
    else if (act === 'choose') namesList.hidden = !namesList.hidden;
    else return;
    renderPanel(); requestDraw();
  };
  let saving = false;
  saveButton.onclick = async () => {
    if (saving) return;
    saving = true; saveButton.disabled = true;
    try { await (keep ? keepIt() : save()); }
    catch (error) { console.error(error); if (active) status({ kind: 'note', message: `${t(keep ? 'The outline could not be saved.' : 'The photo could not be saved.')} (${error?.message || error?.name || error})` }); }
    finally { saving = false; renderPanel(); }
  };

  // --- Drawing. The photo fits the screen (contain), zoomed and shifted.
  // (Any point of it can be brought to the middle of the screen, no farther.)
  function layout(W, H) {
    const s = Math.min(W / iw, H / ih) * zoom;
    pan = zoom === 1 ? [0, 0] : [clamp(pan[0], -iw * s / 2, iw * s / 2), clamp(pan[1], -ih * s / 2, ih * s / 2)];
    const cx = W / 2 + pan[0], cy = H / 2 + pan[1];
    return { W, H, s, cx, cy, rect: [cx - iw * s / 2, cy - ih * s / 2, cx + iw * s / 2, cy + ih * s / 2] };
  }
  const toScreen = (u, G = geometry) => ({ x: G.cx + u[0] * L * G.s, y: G.cy + u[1] * L * G.s });
  const fromScreen = (x, y, G = geometry) => [(x - G.cx) / (L * G.s), (y - G.cy) / (L * G.s)];
  // A direction on screen, or null (behind, or nearly side-on).
  const projector = G => w => {
    const v = apply(V, w);
    if (v[2] < .05) return null;
    return toScreen([-k * v[0] / v[2], -k * v[1] / v[2]], G);
  };
  // --- The outline and names in the photo.
  const profileOf = current => current.skyline?.lift === 0 ? current.skyline.profile : current.surface.profile;
  const candidatesIn = (current, project, box) => labelCandidates(current.labels, project, { enabled: labelSettings(), box, vectorOf: f => f.vector });
  // The saved photo's size: its own, within iOS's canvas limit.
  const savedSize = () => { const s = Math.min(1, Math.sqrt(MAX_PIXELS * .98 / (iw * ih))); return [Math.round(iw * s), Math.round(ih * s)]; };
  const savedGeometry = (w, h) => ({ cx: w / 2, cy: h / 2, s: Math.max(w, h) / L });
  const inPhoto = (current, w, h) => candidatesIn(current, projector(savedGeometry(w, h)), [0, 0, w, h]);
  // Outline and names as saved, on a picture of w × h: as large as on the
  // screen showing the whole photo.
  function compose(g, current, w, h) {
    const unit = imageUnit(Math.max(w, h), geometry ? L * geometry.s / zoom : 0);
    if (outlineOn) drawSkyline(g, projector(savedGeometry(w, h)), profileOf(current), { unit });
    return drawNames(g, inPhoto(current, w, h), { base, chosen: chosenFor, box: [0, 0, w, h], unit, limit: Math.max(8, Math.round(w / (26 * unit))) }).hits;
  }

  function draw() {
    if (!active || !image) return;
    const { width: W, height: H } = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    // With the list open, the photo fits above it.
    const G = geometry = layout(W, namesList.hidden || panel.hidden ? H : Math.max(120, panel.getBoundingClientRect().top - canvas.getBoundingClientRect().top - 8));
    root.style.background = '#0d1414';
    photoCanvas.width = Math.round(W * dpr); photoCanvas.height = Math.round(H * dpr);
    const p = photoCanvas.getContext('2d');
    p.setTransform(dpr, 0, 0, dpr, 0, 0); p.imageSmoothingQuality = 'high';
    const [x0, y0, x1, y1] = G.rect;
    p.drawImage(G.s * dpr > preview.width / iw * 1.2 ? image : preview, x0, y0, x1 - x0, y1 - y0);
    overlay.width = Math.round(W * dpr); overlay.height = Math.round(H * dpr);
    const g = overlay.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    hits = [];
    const current = view();
    if (stage === 'where' || !current || !V) return;
    g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
    // Names at the screen's own size, and the points without one: in Names to be
    // tapped, while lining up to be taken as pins.
    const project = projector(G);
    if (outlineOn || stage === 'align') drawSkyline(g, project, profileOf(current));
    const top = Math.max(y0, root.querySelector('.pano-top').getBoundingClientRect().bottom - 18);
    const bottom = Math.min(y1, (panel.hidden ? H : panel.getBoundingClientRect().top) - 8);
    const box = [Math.max(0, x0), top, Math.min(W, x1), bottom];
    const result = drawNames(g, candidatesIn(current, project, box), { base, chosen: chosenFor, box, limit: Math.max(8, Math.round((box[2] - box[0]) / 26)), others: true, placements });
    hits = result.hits; placements = result.placements;
    if (stage === 'align') drawPins(g, project, current);
    g.restore();
  }
  // A pin: a ring where it was put, and a line from where the outline puts
  // its summit now (the fit's error).
  function drawPins(g, project, current) {
    const eye = surfaceEyeAt(current.surface, ...photoPlace) ?? current.surface.eye;
    for (const pin of pins) {
      const put = toScreen(pin.u), now = project(landmarkDirection(photoPlace, eye, pin.target));
      g.save(); g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 3;
      if (now && Math.hypot(now.x - put.x, now.y - put.y) > 2) { g.strokeStyle = '#ff8b7e'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(now.x, now.y); g.lineTo(put.x, put.y); g.stroke(); }
      g.strokeStyle = '#ffd76a'; g.lineWidth = 2; g.beginPath(); g.arc(put.x, put.y, 9, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(put.x - 4, put.y); g.lineTo(put.x + 4, put.y); g.moveTo(put.x, put.y - 4); g.lineTo(put.x, put.y + 4); g.stroke();
      g.restore();
    }
  }

  // --- Gestures (on the panorama's canvas, which takes the pointers).
  const local = event => { const r = canvas.getBoundingClientRect(); return [event.clientX - r.left, event.clientY - r.top]; };
  const rayAt = ([x, y], focal = k) => pictureRay(fromScreen(x, y), focal);
  const nearest = (list, [x, y], within) => list.map(h => ({ h, d: Math.hypot(h.x - x, h.y - y) })).filter(e => e.d < within).sort((a, b) => a.d - b.d)[0]?.h;
  const pinAt = p => nearest(pins.map(pin => ({ pin, ...toScreen(pin.u) })), p, 24)?.pin;
  function pointerdown(event) {
    if (!active || stage === 'where' || !geometry) return;
    canvas.setPointerCapture(event.pointerId);
    const p = local(event);
    pointers.set(event.pointerId, p);
    if (pointers.size === 2) {
      // Two fingers only look closer. What the first one moved just before the
      // second came was not meant.
      if (gesture?.changed) { if (event.timeStamp - gesture.time < 400) goBack(gesture.before); else remember(gesture.before); }
      gesture = { kind: 'two', ...twoState() }; lastTap = null;
      requestDraw(); return;
    }
    if (pointers.size > 2) return;
    gesture = { kind: 'pan', start: p, last: p, time: event.timeStamp, trail: [], moved: false, changed: false };
    if (stage !== 'align') return;
    gesture.before = stateNow();
    // (It can be turned already while the view is being built.)
    if (!view()) { if (!pins.length) gesture.kind = 'turn'; return; }
    const pin = pinAt(p), dot = !pin && (!exact || pins.length > 1) && nearest(hits.filter(h => h.group === 'peaks'), p, 24);
    if (pin) { const s = toScreen(pin.u); Object.assign(gesture, { kind: 'pin', pin, offset: [s.x - p[0], s.y - p[1]] }); }
    else if (dot) Object.assign(gesture, { kind: 'summit', f: dot.f, offset: [dot.x - p[0], dot.y - p[1]] });
    else if (pins.length < 2) gesture.kind = pins.length ? 'pivot' : 'turn';
  }
  // The outline as the finger, now at p, wants it: always from where the drag
  // began, so nothing adds up on the way.
  function moveTo(p) {
    const { kind, before, start } = gesture;
    if (kind === 'turn') V = turnLevel(before.V, rayAt(start), rayAt(p));
    else if (kind === 'pivot') {
      // The fixed point stays; what was under the finger follows it.
      const pin = pins[0], fixed = apply(transpose(before.V), pictureRay(pin.u, before.k)), taken = apply(transpose(before.V), rayAt(start, before.k)), same = [1, 0, 0, 0, 1, 0, 0, 0, 1], u = fromScreen(...p);
      const fit = exact || !focalKnown ? fitTwoPoints({ u: pin.u, M: same, w: fixed }, { u, M: same, w: taken }, before.k, { minimum: .5 }) : null;
      const focal = clamp(fit?.k ?? before.k, .15, 8), turned = alignPairs(pictureRay(pin.u, focal), pictureRay(u, focal), fixed, taken);
      if (turned) { k = focal; V = transpose(turned); }
    } else if (kind === 'pin') { gesture.pin.u = fromScreen(p[0] + gesture.offset[0], p[1] + gesture.offset[1]); fit(); }
    gesture.changed = true;
  }
  const targetOf = f => [f.lat, f.lon, Number.isFinite(f.modelElevation) ? f.modelElevation : f.elevation ?? 0];
  // The outline's point nearest to p (screen), as a pin: the ground there, seen
  // just below the skyline.
  function outlinePin(p) {
    const current = view(); let best = null;
    for (const line of skylineOf(projector(geometry), profileOf(current))) for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], dx = b.x - a.x, dy = b.y - a.y, f = clamp(((p[0] - a.x) * dx + (p[1] - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1), x = a.x + f * dx, y = a.y + f * dy, d = Math.hypot(x - p[0], y - p[1]);
      if (d < 26 && (!best || d < best.d)) best = { x, y, d };
    }
    if (!best) return null;
    const w = apply(transpose(V), rayAt([best.x, best.y])), az = Math.atan2(w[0], w[1]), alt = Math.asin(w[2]);
    for (const below of [.01, .03, .08, .2]) {
      const e = alt - below * RAD, hit = pickTerrainPoint(current.surface, [Math.sin(az) * Math.cos(e), Math.cos(az) * Math.cos(e), Math.sin(e)]);
      if (hit && Number.isFinite(hit.lat)) return pinOn([hit.lat, hit.lon, hit.elevation], `ground:${hit.lat.toFixed(5)},${hit.lon.toFixed(5)}`);
    }
    return null;
  }
  // A pin where the outline has its target now: fixing it moves nothing.
  function pinOn(target, key, pinName = null) {
    const surface = view().surface, eye = surfaceEyeAt(surface, ...photoPlace) ?? surface.eye, u = picturePoint(V, k, landmarkDirection(photoPlace, eye, target));
    return u && { key, name: pinName, target, u };
  }
  // A tap. While lining up: on a fixed point frees it, on the outline (or a
  // summit) fixes it. In Names: the name there, or of the nearest point, is
  // taken away or added.
  function tapped(p) {
    if (stage === 'align') {
      if (!view() || rebuilding) return;
      const before = stateNow(), pin = pinAt(p), dot = !pin && nearest(hits.filter(h => h.group === 'peaks'), p, 20)?.f;
      const put = !pin && (dot ? pinOn(targetOf(dot), dot.key, dot.name) : outlinePin(p));
      if (pin) pins = pins.filter(q => q !== pin); else if (put) pins = [...pins.filter(q => q.key !== put.key), put]; else return;
      remember(before); fitInfo = null; rounds = 0;
      if (pins.length > 1) fit({ final: true });
      return;
    }
    // (A point just under the finger comes before a name written over it.)
    const [x, y] = p, hit = nearest(hits, p, 9) || hits.find(({ box: b }) => b && x >= b[0] - 4 && x <= b[2] + 4 && y >= b[1] - 4 && y <= b[3] + 4) || nearest(hits, p, 36);
    if (hit) setName(hit.f.key, !!hit.dot);
  }
  // Two taps: the photo fits the screen again; if it does, while lining up, the
  // outline's size and tilt are as at first. What the first tap did is undone.
  function tap(p, time) {
    const first = lastTap && time - lastTap.time < 320 && Math.hypot(p[0] - lastTap.p[0], p[1] - lastTap.p[1]) < 30 ? lastTap : null;
    if (!first) {
      lastTap = { p, time, depth: past.length, state: V && stateNow(), base, chosen: [...chosenFor], dirty };
      tapped(p); return;
    }
    lastTap = null;
    if (past.length > first.depth) { goBack(first.state); past.length = first.depth; }
    base = first.base; chosenFor.clear(); for (const [key, mode] of first.chosen) chosenFor.set(key, mode);
    dirty = first.dirty;
    if (zoom > 1.01 || stage === 'view') { zoom = 1; pan = [0, 0]; }
    else if (!pins.length) { remember(stateNow()); resetSize(); }
  }
  function resetSize() { if (home) { k = home.k; V = rolled(V, home.roll); } }
  const twoState = () => {
    const [a, b] = [...pointers.values()];
    return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.hypot(a[0] - b[0], a[1] - b[1]) };
  };
  // Photo and outline together: what is at `from` comes to `to`.
  function zoomBy(factor, from, to = from) {
    const G = geometry, q = [(from[0] - G.cx) / G.s, (from[1] - G.cy) / G.s];
    zoom = clamp(zoom * factor, 1, 16);
    const s = Math.min(G.W / iw, G.H / ih) * zoom;
    pan = [to[0] - q[0] * s - G.W / 2, to[1] - q[1] * s - G.H / 2];
    geometry = layout(G.W, G.H);
  }
  function pointermove(event) {
    if (!pointers.has(event.pointerId) || !gesture) return;
    const p = local(event);
    pointers.set(event.pointerId, p);
    if (gesture.kind === 'two') {
      if (pointers.size !== 2) return;
      const now = twoState(); zoomBy(gesture.d > 0 ? now.d / gesture.d : 1, gesture.mid, now.mid); Object.assign(gesture, now);
    } else if (pointers.size === 1 && gesture.kind !== 'rest') {
      // Not yet moved enough to be more than a tap; then from here, without a jump.
      if (!gesture.moved) {
        if (Math.hypot(p[0] - gesture.start[0], p[1] - gesture.start[1]) <= TAP) return;
        gesture.moved = true; gesture.last = p;
        if (gesture.offset) gesture.offset = gesture.offset.map((v, i) => v + gesture.start[i] - p[i]);
        gesture.start = p;
        if (gesture.kind === 'summit') {
          // A summit's dot taken: it becomes a pin (once only per summit).
          const f = gesture.f, old = pins.find(q => q.key === f.key), pin = old || { key: f.key, name: f.name, target: targetOf(f), u: [0, 0] };
          if (!old) pins.push(pin);
          Object.assign(gesture, { kind: 'pin', pin });
        }
      }
      if (gesture.kind === 'pan') { pan = [pan[0] + p[0] - gesture.last[0], pan[1] + p[1] - gesture.last[1]]; geometry = layout(geometry.W, geometry.H); }
      else { gesture.trail.push({ time: event.timeStamp, p }); if (gesture.trail.length > 60) gesture.trail.shift(); moveTo(p); }
      gesture.last = p;
    }
    renderPanelSoon(); requestDraw();
  }
  function release(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    // The finger left after two does nothing until it is lifted too.
    if (pointers.size) { gesture = { kind: 'rest' }; return; }
    const g = gesture;
    if (g?.changed) {
      // A finger rolls as it is lifted: a small last slip is not meant.
      const rest = g.trail.filter(s => s.time <= event.timeStamp - 80).pop();
      if (rest && Math.hypot(rest.p[0] - g.last[0], rest.p[1] - g.last[1]) < 12) moveTo(rest.p);
      remember(g.before);
      if (g.kind === 'pin') { rounds = 0; fit({ final: true }); }
    }
    gesture = null;
    if (g?.start && !g.moved && event.type === 'pointerup') tap(g.start, event.timeStamp); else lastTap = null;
    renderPanel(); requestDraw();
  }
  function wheel(event) {
    if (!active || !geometry || stage === 'where') return;
    event.preventDefault();
    zoomBy(Math.exp(-event.deltaY * (event.ctrlKey ? .01 : .001)), local(event));
    requestDraw();
  }
  let panelTimer = 0;
  const renderPanelSoon = () => { if (!panelTimer) panelTimer = setTimeout(() => { panelTimer = 0; renderPanel(); }, 120); };
  canvas.addEventListener('pointerdown', pointerdown);
  canvas.addEventListener('pointermove', pointermove);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, release);
  canvas.addEventListener('wheel', wheel, { passive: false });

  // A trip's photo: its outline is stored, and the photo closed.
  async function keepIt() {
    const current = view();
    if (!current) return;
    // Where the photo lies on the page now, to be shown there again: its centre and long side.
    const r = canvas.getBoundingClientRect();
    await keep(snapshot(current), { x: r.left + geometry.cx, y: r.top + geometry.cy, size: L * geometry.s, levels: placements });
    close();
  }

  // --- Step 3: the photo, at its own resolution (within iOS's canvas
  // limit), with the outline and (optionally) the names, shared or saved.
  async function save() {
    const current = view();
    if (!current || !image) return;
    const picture = image, [w, h] = savedSize();
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const g = out.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(image, 0, 0, w, h);
    const plain = !compose(g, current, w, h).length && !outlineOn;
    const blob = await new Promise(resolve => out.toBlob(resolve, 'image/jpeg', .92));
    if (!blob) { status({ kind: 'note', message: 'The photo could not be saved.' }); return; }
    let bytes = new Uint8Array(await blob.arrayBuffer());
    // The photo data, checked on the bytes that leave: a failure is said,
    // not swallowed (the picture is still worth saving without it).
    let problem = null;
    try {
      bytes = withExif(bytes, exifBlock(savedFields(current, w, h), source && await originalExif(source)));
      const back = readPhotoMeta(bytes);
      if (!back.exif || !Number.isFinite(back.gps?.lat) || !Number.isFinite(back.gps?.heading)) problem = 'the written data did not read back';
    } catch (error) { problem = error?.message || String(error); }
    if (problem) {
      console.warn('Saved without photo data:', problem);
      status({ kind: 'note', message: `Saved without the place and direction (${problem}).` });
    }
    if (!active || image !== picture) return;
    // (Save works again while the share sheet is open: its end may never be told.)
    saving = false; renderPanel();
    const sent = await sendImage(new File([bytes], `${name}${plain ? '' : '-outline'}.jpg`, { type: 'image/jpeg' }), { again: tapAgain });
    // Saved: it is over (unless the share sheet was closed).
    if (sent === 'cancelled' || !active || image !== picture) return;
    close();
    if (sent === 'downloaded') notify('Image saved in your downloads');
  }

  // What the saved photo records (photometa.js's exifBlock): the original's
  // position when it was taken as exact, else the place found here, with
  // the terrain model's elevation; always the direction the outline gives.
  function savedFields(current, w, h) {
    const surface = current.surface, eye = surfaceEyeAt(surface, ...photoPlace) ?? surface.eye, look = lookOf(V);
    const g = meta.gps, fromPhoto = exact && g && terrainFeaturePosition(photoPlace, g.lat, g.lon).distance < 1;
    const taken = meta.taken && {
      ms: meta.taken.ms, local: meta.taken.local,
      offset: meta.taken.source === 'zone' && meta.taken.local ? Math.round((Date.parse(`${meta.taken.local}Z`) - Math.floor(meta.taken.ms / 1000) * 1000) / 60000) : null,
    };
    // Roll as photometa.js's tiltOf: > 0 when the horizon rises to the right.
    const roll = Math.atan2(V[2], V[5]) / RAD;
    const notes = [
      // (ASCII: EXIF's comment has no degree sign.)
      `view ${look.az.toFixed(1)} deg from true north, ${look.alt.toFixed(1)} deg up, roll ${roll.toFixed(1)} deg`,
      `ground ${Math.round(eye - EYE_HEIGHT)} m (terrain model)`,
      fromPhoto ? 'place from the photo' : shot && exact ? 'place of the panorama in Terra' : `place ${exact ? 'chosen' : 'found from summits'} in Terra${!exact && fitInfo?.uncertainty ? ` (±${Math.round(fitInfo.uncertainty)} m)` : ''}`,
      g?.heading != null && `phone compass ${g.heading.toFixed(1)} deg ${g.headingRef === 'M' ? 'magnetic' : 'true'}`,
    ].filter(Boolean);
    return {
      ...(fromPhoto ? {} : { lat: photoPlace[0], lon: photoPlace[1], accuracy: !exact && fitInfo?.uncertainty ? fitInfo.uncertainty : undefined }),
      // The phone's own altitude stays (it may be from a tower or a
      // building); otherwise the model's eye.
      altitude: fromPhoto && Number.isFinite(g.altitude) ? undefined : eye,
      heading: look.az, taken, width: w, height: h,
      focal35: k * FULL_FRAME_DIAGONAL * L / Math.hypot(iw, ih),
      software: 'Terra', comment: `Terra outline: ${notes.join('; ')}.`,
    };
  }

  return {
    active: () => active,
    leave,
    start,
    capture,
    close,
    draw,
    viewChanged,
    // For tests: the photo's camera state, the summit dots drawn (canvas
    // pixels) and where a picture point lies on the canvas.
    state: () => active ? {
      stage, shot, dirty, zoom, undo: past.length, outline: outlineOn, base, chosen: Object.fromEntries(chosenFor), place: photoPlace, exact, focal: k, focalKnown, rotation: V, pins: pins.map(p => ({ ...p })), fit: fitInfo, rebuilding, rounds, size: [iw, ih], meta,
      line: view() && geometry ? skylineOf(projector(geometry), profileOf(view())).flat().map(p => [p.x, p.y]) : [],
      built: view()?.surface.place ?? null, labels: view()?.labels.length ?? 0,
      dots: hits.map(h => ({ key: h.f.key, name: h.f.name, group: h.group, x: h.x, y: h.y, named: !h.dot })),
      screen: geometry ? { cx: geometry.cx, cy: geometry.cy, scale: L * geometry.s } : null,
    } : null,
  };
}

// A photo taken earlier, or just now over the live camera (capture), with
// the panorama's outline (and names) drawn on it. Steps: where it was taken (from the photo's GPS, the trip log at its
// time, or a rough place; exact or approximate), then lining the outline up
// with the photo, then saving the photo with the outline.
//
// While lining up, the photo stays still and gestures move the outline
// only: drag to turn it, pinch to size it (the lens), twist to level it.
// Dragging a summit's dot onto the summit in the photo pins it: with pins,
// the camera (and lens) are solved from them; with an approximate place
// and enough pins (resection, js/resection.js), the place too, and the view
// is built again there until it settles. After lining up, gestures pan and
// zoom photo and outline together, and the picture is shown as it is saved.
//
// Each summit or place has its name, only its dot, or nothing: as `base`
// says for all, unless chosen for it (tapped in the photo, or in the list).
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
import { drawSkyline, skylineOf, labelCandidates, drawNames } from './pano-overlay.js';
import { surfaceEyeAt } from './photo-place.js';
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
  for (let i = 0; i < 6; i++) {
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
// name groups on; pending(): its names are still being found; onActive(on): photo mode started or ended.
export function photoMode({ root, canvas, overlay, view, at, openAt, search = null, positionAt = () => null, pending = () => false, labelSettings = () => ({}), status = () => {}, requestDraw, onActive = () => {} }) {
  const scene = root.querySelector('.mountain-scene');
  const photoCanvas = document.createElement('canvas');
  // Hidden and never a pointer target (Aqua shares the viewer, not the CSS).
  photoCanvas.className = 'pano-photo'; photoCanvas.setAttribute('aria-hidden', 'true'); photoCanvas.hidden = true; photoCanvas.style.pointerEvents = 'none';
  scene.insertBefore(photoCanvas, overlay);
  const tool = (act, icon, label, title = '') => `<button type="button" data-act="${act}"${title ? ` title="${title}"` : ''}><svg aria-hidden="true"><use href="#${icon}"/></svg><span>${label}</span></button>`;
  const panel = document.createElement('div');
  panel.className = 'photo-panel'; panel.hidden = true;
  panel.innerHTML = '<p class="photo-status" role="status"></p><div class="photo-names" hidden></div><div class="photo-pick" hidden></div>'
    + '<div class="photo-tools" data-tools="align">' + tool('exact', 'i-locate', 'Exact place', 'The photo’s place is exact (else it is found from the pins)') + tool('undo', 'i-undo', 'Undo pin') + tool('reset', 'i-loop', 'Reset', 'Size and tilt as at first') + '</div>'
    + '<div class="photo-tools" data-tools="view" hidden>' + tool('outline', 'i-mountain', 'Outline') + tool('choose', 'i-tag', 'Choose names') + tool('image', 'i-photo', 'Image', 'Save as image') + '</div>'
    + '<div class="photo-tabs" role="group"><button type="button" data-stage="align">Line up</button><button type="button" data-stage="view"><span>Names</span></button></div>';
  // The one way to finish, at the top right; the arrow at the left leaves.
  const saveButton = document.createElement('button');
  saveButton.type = 'button'; saveButton.className = 'photo-save'; saveButton.textContent = 'Save'; saveButton.hidden = true;
  root.querySelector('.pano-top').append(saveButton);
  const statusLine = panel.querySelector('.photo-status'), namesList = panel.querySelector('.photo-names'), pickRow = panel.querySelector('.photo-pick');
  const sheet = document.createElement('div');
  sheet.className = 'photo-sheet'; sheet.hidden = true; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Where the photo was taken');
  root.append(panel, sheet);

  let active = false, stage = null, image = null, preview = null, url = null, meta = null, name = '', source = null;
  let iw = 0, ih = 0, L = 1;
  // The photo's camera, lens and place; focalKnown: the lens from the photo.
  let V = null, k = DEFAULT_FOCAL, focalKnown = false, photoPlace = null, exact = true;
  let pins = [], fitInfo = null, rounds = 0, rebuilding = false;
  // What is drawn: the outline, and for each label 'name', 'dot' or 'off'
  // (base, else as chosen by its key). picked: the label tapped, or null.
  let outlineOn = true, base = 'name', picked = null, rows = [];
  const chosenFor = new Map();
  // shot: taken over the live camera, not a file.
  let shot = false;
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
    V = [...rotation]; k = focal; focalKnown = known; home = { k, roll: rollOf(V) };
    build();
    renderPanel(); requestDraw();
  }
  function show(img, width, height, first) {
    image = img; iw = width; ih = height; L = Math.max(iw, ih);
    const s = Math.min(1, 2560 / L);
    preview = document.createElement('canvas'); preview.width = Math.round(iw * s); preview.height = Math.round(ih * s);
    preview.getContext('2d').drawImage(img, 0, 0, preview.width, preview.height);
    active = true; stage = first; shot = false; zoom = 1; pan = [0, 0]; pins = []; fitInfo = null; rounds = 0; rebuilding = false; keep = null; lastTap = null; restored = false;
    outlineOn = true; base = 'name'; picked = null; rows = []; chosenFor.clear(); placements = new Map(); namesList.hidden = true;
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
    panel.hidden = true; sheet.hidden = true; saveButton.hidden = true; root.classList.remove('photo-on'); photoCanvas.hidden = true;
    const g = photoCanvas.getContext('2d'); g.clearRect(0, 0, photoCanvas.width, photoCanvas.height);
    const done = ended; ended = keep = null;
    onActive(false);
    if (!quiet) requestDraw();
    if (done) setTimeout(done);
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
    const focal = !focalKnown || (exact && pins.length >= 3);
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
    else if (stage === 'view') text = keep ? 'Drag and pinch to look closer; tap a name to change or hide it.' : 'This is how the photo is saved. Drag and pinch to look closer; tap a name to change or hide it.';
    else if (rebuilding) text = `Building the view at the new place (${formatPlace(photoPlace)})…`;
    else if (!pins.length) text = `Drag the outline onto the photo. ${matchMedia('(pointer: fine)').matches ? 'Scroll to size it, Shift+scroll to tilt its horizon' : 'Two fingers: pinch to size it, turn them to tilt its horizon'}. Then drag summits’ dots onto them in the photo.`;
    else {
      const parts = [`${pins.length} summit${pins.length > 1 ? 's' : ''} pinned`, `lens ${lensText()}`];
      if (fitInfo?.ok) parts.push(`off by ${fitInfo.rms < .05 ? '<0.05' : fitInfo.rms.toFixed(2)}°${fitInfo.rms > .5 && pins[fitInfo.worst] ? ` (most: ${pins[fitInfo.worst].name})` : ''}`);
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
    set('exact', { on: exact }); set('undo', { off: !pins.length }); set('reset', { off: !!pins.length });
    set('outline', { on: outlineOn }); set('choose', { on: !namesList.hidden, off: !view()?.labels.length }); set('image', { off: waiting });
    panel.querySelector('[data-act="image"]').hidden = !keep;
    // Not before the names have come: they are saved too.
    saveButton.hidden = false; saveButton.disabled = waiting;
    renderPick(); renderNames();
    panel.hidden = false;
  }
  // The three choices for a label (or, in the list, for all).
  const modeOf = f => chosenFor.get(f.key) ?? base;
  const modes = (attribute, now) => `<span class="photo-modes" role="group">${[['name', 'Name'], ['dot', 'Dot'], ['off', 'Hide']].map(([mode, label]) => `<button type="button" ${attribute} data-mode="${mode}" aria-pressed="${mode === now}">${label}</button>`).join('')}</span>`;
  const detail = f => `<span class="photo-label"><b translate="no">${esc(f.name)}</b><small translate="no">${[Number.isFinite(f.elevation) && `${Math.round(f.elevation)} m`, formatMetres(f.distance)].filter(Boolean).join(' · ')}</small></span>`;
  // The label tapped in the photo.
  function renderPick() {
    pickRow.hidden = !picked || !namesList.hidden;
    if (!pickRow.hidden) pickRow.innerHTML = `${detail(picked)}${modes('data-for="picked"', modeOf(picked))}`;
  }
  // The list: all that lies in the photo, from left to right, with what the
  // saved photo shows of it (a name without room there is not shown, unless
  // chosen: those are placed first, and always).
  function renderNames() {
    const current = view();
    if (namesList.hidden) return;
    if (!current || !V) { namesList.innerHTML = ''; rows = []; return; }
    const [w, h] = savedSize(), shown = new Map(compose(scratch(), current, w, h, 1, keep && geometry ? Math.max(w, h) / (L * geometry.s / zoom) : undefined).map(hit => [hit.f.key, hit.dot ? 'dot' : 'name']));
    rows = inPhoto(current, w, h).sort((a, b) => a.x - b.x).map(c => c.f);
    namesList.innerHTML = `<div class="photo-row all"><span class="photo-label"><b>All</b></span>${modes('data-for="all"', chosenFor.size ? null : base)}</div>${rows.map((f, i) => {
      const chosen = chosenFor.get(f.key), now = chosen ?? shown.get(f.key) ?? 'off';
      return `<div class="photo-row">${detail(f)}${modes(`data-for="${i}"`, now)}</div>`;
    }).join('')}`;
  }
  let scratchContext = null;
  const scratch = () => scratchContext ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
  panel.onclick = event => {
    const set = event.target.closest('[data-mode]');
    if (set) {
      const { mode, for: which } = set.dataset;
      if (which === 'all') { base = mode; chosenFor.clear(); }
      else { const f = which === 'picked' ? picked : rows[which]; if (f) chosenFor.set(f.key, mode); }
      renderPanel(); requestDraw(); return;
    }
    const act = event.target.closest('[data-act]')?.dataset.act, tab = event.target.closest('[data-stage]')?.dataset.stage;
    if (tab) { if (tab === stage) return; stage = tab; namesList.hidden = true; picked = null; }
    else if (act === 'exact') { exact = !exact; rounds = 0; fit({ final: true }); }
    else if (act === 'undo') { pins.pop(); rounds = 0; fit({ final: true }); }
    else if (act === 'reset') resetSize();
    else if (act === 'outline') outlineOn = !outlineOn;
    else if (act === 'choose') { namesList.hidden = !namesList.hidden; picked = null; }
    else if (act === 'image') { save(); return; }
    else return;
    renderPanel(); requestDraw();
  };
  saveButton.onclick = () => { if (keep) keepIt(); else save(); };

  // --- Drawing. The photo fits the screen (contain), zoomed and shifted.
  function layout(W, H) {
    const s = Math.min(W / iw, H / ih) * zoom, cx = W / 2 + pan[0], cy = H / 2 + pan[1];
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
  // Outline and names as saved, on a picture of w × h. Sizes as on a phone
  // screen showing the whole photo (≈ 1000 px across its long side). blur:
  // the scale of the canvas's transform.
  function compose(g, current, w, h, blur = 1, unit = Math.max(w, h) / 1000) {
    if (outlineOn) drawSkyline(g, projector(savedGeometry(w, h)), profileOf(current), { unit, blur });
    return drawNames(g, inPhoto(current, w, h), { base, chosen: chosenFor, box: [0, 0, w, h], unit, blur, limit: Math.max(8, Math.round(w / (26 * unit))) }).hits;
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
    if (stage === 'view' && !keep) {
      // The very picture that is saved, scaled.
      const [w, h] = savedSize(), scale = (x1 - x0) / w;
      g.save(); g.translate(x0, y0); g.scale(scale, scale);
      hits = compose(g, current, w, h, scale * dpr).map(hit => ({ ...hit, x: x0 + hit.x * scale, y: y0 + hit.y * scale, box: hit.box?.map((v, i) => (i % 2 ? y0 : x0) + v * scale) ?? null }));
      g.restore();
    } else {
      // Lining up: names at the screen's own size, their dots the pins' handles.
      // A trip's photo has them so in its Names too, as it is shown afterwards.
      const project = projector(G);
      drawSkyline(g, project, profileOf(current));
      const top = Math.max(y0, root.querySelector('.pano-top').getBoundingClientRect().bottom - 18);
      const bottom = Math.min(y1, (panel.hidden ? H : panel.getBoundingClientRect().top) - 8);
      const box = [Math.max(0, x0), top, Math.min(W, x1), bottom];
      const result = drawNames(g, candidatesIn(current, project, box), { base, chosen: chosenFor, box, limit: Math.max(8, Math.round((box[2] - box[0]) / 26)), handles: stage === 'align', placements });
      hits = result.hits; placements = result.placements;
      if (stage === 'align') drawPins(g, project, current);
    }
    drawPicked(g);
    g.restore();
  }
  // The tapped label, framed (on screen only).
  function drawPicked(g) {
    const hit = picked && hits.find(h => h.f.key === picked.key);
    if (!hit) return;
    g.save(); g.strokeStyle = '#ffd76a'; g.lineWidth = 1.5; g.beginPath();
    if (hit.box) g.roundRect(hit.box[0] - 2, hit.box[1] - 2, hit.box[2] - hit.box[0] + 4, hit.box[3] - hit.box[1] + 4, 5); else g.arc(hit.x, hit.y, 9, 0, Math.PI * 2);
    g.stroke(); g.restore();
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
  function pointerdown(event) {
    if (!active || stage === 'where' || !geometry) return;
    canvas.setPointerCapture(event.pointerId);
    const p = local(event);
    pointers.set(event.pointerId, p);
    if (pointers.size === 2) { gesture = { kind: 'two', ...twoState() }; return; }
    if (pointers.size > 2) return;
    if (stage === 'align' && view()) {
      const pin = pins.find(q => { const s = toScreen(q.u); return Math.hypot(s.x - p[0], s.y - p[1]) < 24; });
      if (pin) { const s = toScreen(pin.u); gesture = { kind: 'pin', pin, offset: [s.x - p[0], s.y - p[1]], start: p, moved: false }; return; }
      const dot = hits.filter(h => h.group === 'peaks').map(h => ({ h, d: Math.hypot(h.x - p[0], h.y - p[1]) })).filter(e => e.d < 28).sort((a, b) => a.d - b.d)[0]?.h;
      if (dot) { gesture = { kind: 'summit', f: dot.f, offset: [dot.x - p[0], dot.y - p[1]], start: p }; return; }
    }
    gesture = { kind: stage === 'align' ? 'turn' : 'pan', start: p, last: p, moved: false };
  }
  // A tap: the label there (its text, or the nearest point) is picked.
  function tapped([x, y]) {
    if (stage !== 'view') return;
    const within = ({ box: b }) => b && x >= b[0] - 4 && x <= b[2] + 4 && y >= b[1] - 4 && y <= b[3] + 4;
    const hit = hits.find(within) || hits.map(h => ({ h, d: Math.hypot(h.x - x, h.y - y) })).filter(e => e.d < 22).sort((a, b) => a.d - b.d)[0]?.h;
    picked = hit?.f ?? null;
    if (picked) namesList.hidden = true;
  }
  // Two taps: the photo fits the screen again; while lining up, the outline's
  // size and tilt are as at first (pins, if any, decide them).
  function doubleTapped([x, y], time) {
    const again = lastTap && time - lastTap.time < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30;
    lastTap = again ? null : { x, y, time };
    if (!again) return false;
    picked = null;
    if (stage === 'view') { zoom = 1; pan = [0, 0]; }
    else resetSize();
    return true;
  }
  function resetSize() { if (!pins.length && home) { k = home.k; V = rolled(V, home.roll); } }
  const twoState = () => {
    const [a, b] = [...pointers.values()];
    return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.hypot(a[0] - b[0], a[1] - b[1]), angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  };
  function pointermove(event) {
    if (!pointers.has(event.pointerId) || !gesture) return;
    const p = local(event);
    pointers.set(event.pointerId, p);
    if (gesture.kind === 'two' && pointers.size === 2) {
      const now = twoState(), was = gesture;
      if (stage === 'align') {
        // The outline: sized by the lens, kept under the fingers, turned
        // with them about their midpoint.
        const k0 = k;
        if (was.d > 0 && now.d > 0) k = clamp(k * now.d / was.d, .15, 8);
        V = turnLevel(V, rayAt(was.mid, k0), rayAt(now.mid, k));
        let turn = now.angle - was.angle;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        V = mul(about(rayAt(now.mid), turn), V);
      } else {
        // Photo and outline together: zoom about the fingers.
        const G = geometry, q = [(was.mid[0] - G.cx) / G.s, (was.mid[1] - G.cy) / G.s];
        zoom = clamp(zoom * (was.d > 0 ? now.d / was.d : 1), 1, 12);
        const s = Math.min(G.W / iw, G.H / ih) * zoom;
        pan = [now.mid[0] - q[0] * s - G.W / 2, now.mid[1] - q[1] * s - G.H / 2];
        geometry = layout(G.W, G.H);
      }
      Object.assign(gesture, now);
    } else if (pointers.size === 1) {
      // Not yet moved enough to be more than a tap.
      if (gesture.start && !gesture.moved) {
        if (Math.hypot(p[0] - gesture.start[0], p[1] - gesture.start[1]) <= TAP) return;
        gesture.moved = true;
      }
      if (gesture.kind === 'turn') { V = turnLevel(V, rayAt(gesture.last), rayAt(p)); gesture.last = p; }
      else if (gesture.kind === 'pan') { pan = [pan[0] + p[0] - gesture.last[0], pan[1] + p[1] - gesture.last[1]]; gesture.last = p; geometry = layout(geometry.W, geometry.H); }
      else if (gesture.kind === 'summit') {
        // A summit's dot taken: it becomes a pin (once only per summit).
        const f = gesture.f, old = pins.find(q => q.key === f.key);
        const pin = old || { key: f.key, name: f.name, target: [f.lat, f.lon, Number.isFinite(f.modelElevation) ? f.modelElevation : f.elevation ?? 0], u: [0, 0] };
        if (!old) pins.push(pin);
        gesture = { kind: 'pin', pin, offset: gesture.offset, moved: true };
      }
      if (gesture.kind === 'pin') {
        gesture.pin.u = fromScreen(p[0] + gesture.offset[0], p[1] + gesture.offset[1]);
        fit();
      }
    }
    renderPanelSoon(); requestDraw();
  }
  function release(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (gesture?.kind === 'pin' && gesture.moved && pointers.size === 0) { rounds = 0; fit({ final: true }); }
    else if (gesture?.start && !gesture.moved && pointers.size === 0 && event.type === 'pointerup') { if (!doubleTapped(gesture.start, event.timeStamp)) tapped(gesture.start); }
    else lastTap = null;
    if (pointers.size === 0) gesture = null;
    else if (pointers.size === 1) { const [q] = pointers.values(); gesture = { kind: stage === 'align' ? 'turn' : 'pan', last: q }; }
    renderPanel(); requestDraw();
  }
  function wheel(event) {
    if (!active || !geometry || stage === 'where') return;
    event.preventDefault();
    const p = local(event), factor = Math.exp(-event.deltaY * .001);
    // Shift: turn the outline's horizon about the pointer (a mouse cannot twist).
    if (stage === 'align' && event.shiftKey) V = mul(about(rayAt(p), (event.deltaY || event.deltaX) * .0015), V);
    else if (stage === 'align') { const k0 = k; k = clamp(k * factor, .15, 8); V = turnLevel(V, rayAt(p, k0), rayAt(p, k)); }
    else {
      const G = geometry, q = [(p[0] - G.cx) / G.s, (p[1] - G.cy) / G.s];
      zoom = clamp(zoom * factor, 1, 12);
      const s = Math.min(G.W / iw, G.H / ih) * zoom;
      pan = [p[0] - q[0] * s - G.W / 2, p[1] - q[1] * s - G.H / 2];
    }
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
    if (!current || rebuilding || pending()) return;
    try { await keep(snapshot(current)); } catch { status({ kind: 'note', message: 'The outline could not be saved.' }); return; }
    close();
  }

  // --- Step 3: the photo, at its own resolution (within iOS's canvas
  // limit), with the outline and (optionally) the names, shared or saved.
  async function save() {
    const current = view();
    if (!current || !image) return;
    const [w, h] = savedSize();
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
    const file = new File([bytes], `${name}${plain ? '' : '-outline'}.jpg`, { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (error) { if (error?.name === 'AbortError') return; }
    }
    const a = document.createElement('a'), href = URL.createObjectURL(file);
    a.href = href; a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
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
    start,
    capture,
    close,
    draw,
    viewChanged,
    // For tests: the photo's camera state, the summit dots drawn (canvas
    // pixels) and where a picture point lies on the canvas.
    state: () => active ? {
      stage, shot, outline: outlineOn, base, chosen: Object.fromEntries(chosenFor), picked: picked?.key ?? null, place: photoPlace, exact, focal: k, focalKnown, rotation: V, pins: pins.map(p => ({ ...p })), fit: fitInfo, rebuilding, rounds, size: [iw, ih], meta,
      built: view()?.surface.place ?? null, labels: view()?.labels.length ?? 0,
      dots: hits.map(h => ({ key: h.f.key, name: h.f.name, group: h.group, x: h.x, y: h.y, named: !h.dot })),
      screen: geometry ? { cx: geometry.cx, cy: geometry.cy, scale: L * geometry.s } : null,
    } : null,
  };
}

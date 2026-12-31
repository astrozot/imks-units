// Your photos: those of the recorded trip shown in the route sheet (added there from
// the phone's picker: the ones taken during the trip are kept), and any others, added
// in My places or in a place's panel. As strips, by month, on the map and one at a
// time over the whole screen. See trip-photos.js.
import { tripOf, placeOnTrack, grouped, byMonth, MARGIN, loadPhotos, loadImage, savePhoto, saveRecord, saveRecords, removePhotos, originalName, googlePhotosLink, applePhotosLink, applePhotosName, SHORTCUT } from './trip-photos.js';
import { photoMetaFromFile, originalExif, exifBlock, withExif } from '../js/photometa.js';
import { videoMetaFromFile } from './video-meta.js';
import { photoStage, pictureWith } from './photo-stage.js';
import { sendImage } from './send-image.js';
import { haversine } from './route-profile.js';
import { t, getLocale, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const node = (tag, className) => { const el = document.createElement(tag); if (className) el.className = className; return el; };
// The copies: their long side (pixels).
const LARGE = 1000, SMALL = 240;
// Where Apple's Photos and Shortcuts are.
const APPLE = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
// In iOS's Safari itself (not from the home screen, nor another browser) the
// shortcut can come back here: it reopens Safari.
const IN_SAFARI = (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))
  && /Version\/[\d.]+.* Safari\//.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPT\/|OPiOS|DuckDuckGo|GSA\//.test(navigator.userAgent) && navigator.standalone !== true;
// A place's panel shows the photos this near to it (metres).
const NEAR = 30;
// Set once the shortcut was used: no page can tell whether it is there.
const SHORTCUT_KEY = 'terra:photo-shortcut';

// trips(): { list, recording }; shown(): the trip in the route sheet
// { id, fixes, segments, editing } or null; changed(): the photos of some trip did.
// positionAt(time, maxGap): a guess from the trip log, or null. openSheet, closeSheet,
// aim() (the middle of the visible map, in pixels) and centre() ([lat, lon] there): to
// put photos on the map.
export function tripPhotos({ notice, trips, shown, changed = () => {}, outline, reveal, remember, remembered, positionAt, openSheet, closeSheet, aim, centre }) {
  // live: all but those of a trip just removed (gone at the next start); here: the photos of the trip shown; seen: those the viewer goes through, `at` the one open.
  let map = null, photos = [], live = [], known = { list: [], recording: null }, here = [], seen = [], markers = [], drawn = '', adding = false, at = -1, large = null, turn = 0;
  // (Before there were two switches, one said it for all.)
  let onMap = remembered('photos-map', true) !== false, tripsOnMap = remembered('trip-photos-map', onMap) !== false, ofTrips = new Set(), revealed = null, point = null, drawnPoint = '', drawnGrid = '', placing = null;
  const thumbs = new Map();
  const thumb = p => { let url = thumbs.get(p.id); if (!url) thumbs.set(p.id, url = URL.createObjectURL(new Blob([p.thumb], { type: 'image/jpeg' }))); return url; };
  const owner = (p, { list, recording } = trips()) => { return tripOf(p, list, { recording }); };
  const timed = p => Number.isFinite(p.time);
  const when = p => !timed(p) ? '' : new Date(p.time).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
  const label = p => timed(p) ? `${p.video ? 'Video' : 'Photo'} at ${when(p)}` : p.video ? 'Video' : 'Photo';
  // Where it was taken. Without a position: along its trip's track, if shown, else between that trip's points.
  const spots = new Map();
  function placeOf(p) {
    if (p.at || p.gps) return p.at || p.gps;
    if (here.includes(p)) return placeOnTrack(shown()?.segments, shown()?.fixes, p.time);
    if (p.near) return p.near;
    if (!spots.has(p.id)) { const id = owner(p, known); spots.set(p.id, id === null ? null : placeOnTrack(null, known.list.find(trip => trip.id === id)?.fixes, p.time)); }
    return spots.get(p.id);
  }
  const sorted = list => list.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  const ready = loadPhotos().then(list => { photos = sorted(list); }, () => {});

  // --- Adding -----------------------------------------------------------------
  $('trip-photo-add').onclick = () => $('trip-photo-file').click();
  $('trip-photo-file').onchange = event => { const files = [...event.target.files]; event.target.value = ''; if (files.length && shown()) add(files, { trip: shown() }); };
  $('photos-add').onclick = () => $('photos-file').click();
  $('photos-file').onchange = event => { const files = [...event.target.files]; event.target.value = ''; if (files.length) add(files); };
  // (The place is the one of the tap: the panel may show another when the picker closes.)
  let target = null;
  $('point-photo-add').onclick = () => { target = point; $('point-photo-file').click(); };
  $('point-photo-file').onchange = event => { const files = [...event.target.files]; event.target.value = ''; if (files.length && target) add(files, { place: target }); };
  const busy = on => { adding = on; for (const id of ['trip-photo-add', 'photos-add', 'point-photo-add']) $(id).disabled = on; };
  // To a trip (only those taken during it), at a place, or where each says it was
  // taken; those that do not say are put on the map by hand, all together.
  async function add(files, { trip = null, place = null } = {}) {
    if (adding) return;
    busy(true);
    const n = { added: 0, same: 0, other: 0, timeless: 0, broken: 0, lost: 0 };
    let full = false;
    const lost = [];
    const keep = async (record, image) => {
      if (!n.added) navigator.storage?.persist?.();
      try { await savePhoto(record, image); } catch { full = true; return false; }
      photos = sorted([...photos, record]); n.added++; update(); return true;
    };
    try {
      await ready;
      for (const [i, file] of files.entries()) {
        notice(`Reading photo ${i + 1} of ${files.length}…`);
        const video = isVideo(file), meta = await (video ? videoMetaFromFile(file) : photoMetaFromFile(file)).catch(() => null), time = Number.isFinite(meta?.taken?.ms) ? meta.taken.ms : null;
        if (trip && time === null) { n.timeless++; continue; }
        if (trip && owner({ time }) !== trip.id) { n.other++; continue; }
        const id = time === null ? `${file.name}-${file.size}` : `${Math.round(time)}-${file.size}`;
        if (lost.some(l => l.record.id === id)) { n.same++; continue; }
        const name = originalName(file.name, { apple: meta?.make === 'Apple', video }), same = photos.find(p => p.id === id);
        if (same) {
          // (Those added before names were kept get theirs.)
          const was = JSON.stringify([same.name, same.kept, same.at, same.gone]), again = !!same.gone;
          if (again) Object.assign(same, { gone: false, kept: false });
          if (name && !same.name) same.name = name;
          if (!trip) same.kept = true;
          const moves = place && !(placeOf(same) && metres(placeOf(same), place) <= NEAR);
          if (moves) Object.assign(same, { at: place, below: true });
          if (JSON.stringify([same.name, same.kept, same.at, same.gone]) !== was) { await saveRecord(same).catch(() => {}); update(); }
          if (moves || again) n.added++; else n.same++;
          continue;
        }
        let made;
        try { made = await copies(file, meta || {}, video); } catch { n.broken++; continue; }
        const record = { id, trip: trip?.id ?? null, time, gps: meta?.gps ? [meta.gps.lat, meta.gps.lon] : null, width: made.width, height: made.height, thumb: new Uint8Array(await made.small.arrayBuffer()), name, video };
        if (!trip) record.kept = true;
        if (place) Object.assign(record, { at: place, below: true });
        else if (!trip && !record.gps) {
          record.near = time === null ? null : positionAt(time, MARGIN);
          if (!record.near) { lost.push({ record, image: made.large }); continue; }
        }
        if (!await keep(record, made.large)) break;
      }
      if (lost.length && !full) {
        notice('');
        const spot = await placeByHand(lost.map(l => l.record));
        if (spot) for (const { record, image } of lost) { record.at = spot; if (!await keep(record, image)) break; }
        else n.lost = lost.length;
      }
    } finally { busy(false); }
    changed();
    const said = [
      n.added === 1 ? '1 photo added' : n.added || !(n.same || n.other || n.timeless || n.broken || n.lost || full) ? `${n.added} photos added` : 'No photo added',
      n.same && `${n.same} already here`, n.other && `${n.other} not taken during this trip`, n.timeless && `${n.timeless} without the time`, n.lost && `${n.lost} without a position`, n.broken && `${n.broken} could not be opened`, full && 'no space left on this device'];
    notice(said.filter(Boolean).map(s => t(s)).join(' · '));
  }
  const isVideo = file => file.type.startsWith('video/') || /\.(mov|mp4|m4v|3gp)$/i.test(file.name);
  // A video's central frame, ready to draw.
  const frameOf = (video, url) => new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error('No frame')), 20000), done = work => { clearTimeout(late); work(); };
    video.muted = video.playsInline = true; video.preload = 'auto';
    video.onerror = () => done(() => reject(new Error('No video')));
    video.onloadeddata = () => {
      if (!video.videoWidth) { done(() => reject(new Error('No picture'))); return; }
      video.onseeked = () => done(resolve);
      video.currentTime = Number.isFinite(video.duration) ? video.duration / 2 : 0;
    };
    video.src = url; video.load();
  });
  // A large and a small JPEG of a picture (or a video's frame), upright. The large one keeps when,
  // where and with which lens it was taken, so the skyline can be drawn on it.
  async function copies(file, meta, video) {
    const url = URL.createObjectURL(file), img = video ? document.createElement('video') : new Image(), jpeg = (canvas, q) => new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('No picture')), 'image/jpeg', q));
    const scaled = (source, w, h, side) => { const s = Math.min(1, side / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(source, 0, 0, c.width, c.height); return c; };
    try {
      if (video) await frameOf(img, url); else await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
      const big = scaled(img, video ? img.videoWidth : img.naturalWidth, video ? img.videoHeight : img.naturalHeight, LARGE), tiny = scaled(big, big.width, big.height, SMALL), { width, height } = big;
      let bytes = new Uint8Array(await (await jpeg(big, .82)).arrayBuffer());
      const small = await jpeg(tiny, .8);
      try {
        const original = video ? null : await originalExif(file);
        // (Apple's note says how the phone was held for the picture as stored, not upright.)
        if (original && meta.orientation !== 1) original.exif = original.exif.filter(e => e.tag !== 0x927C);
        bytes = withExif(bytes, exifBlock({ ...(meta.taken && { taken: { ms: meta.taken.ms, local: meta.taken.local, offset: video ? meta.taken.offset : null } }), ...(video && meta.gps), width, height }, original));
      } catch { /* the picture alone */ }
      // (Canvases are freed at once: iPhones allow little memory for them.)
      for (const c of [big, tiny]) c.width = c.height = 0;
      return { large: new Blob([bytes], { type: 'image/jpeg' }), small, width, height };
    } finally { img.onerror = null; if (video) { img.removeAttribute('src'); img.load(); } else img.src = ''; URL.revokeObjectURL(url); }
  }

  // --- Put on the map by hand ---------------------------------------------------
  // The first of them hangs over the middle of the map, which is moved under it.
  // Gives the [lat, lon] chosen, or null (Cancel, or another panel opened).
  function placeByHand(list, from = null) {
    leavePlacing();
    return new Promise(resolve => {
      placing = resolve;
      const url = list[0].thumb.length ? URL.createObjectURL(new Blob([list[0].thumb], { type: 'image/jpeg' })) : '';
      const img = $('photo-aim').querySelector('img'), count = $('photo-aim').querySelector('span');
      img.onload = img.onerror = () => URL.revokeObjectURL(url); img.src = url;
      count.hidden = list.length < 2; count.textContent = list.length;
      $('photo-place-title').textContent = from ? 'Move the photo' : list.length === 1 ? '1 photo without a position' : `${list.length} photos without a position`;
      openSheet('photo-place-sheet'); document.body.classList.add('placing-photo');
      if (from) reveal(from);
      hang(); requestAnimationFrame(hang);
    });
  }
  function hang() { if (placing && map) { const [x, y] = aim(); $('photo-aim').style.left = `${x}px`; $('photo-aim').style.top = `${y}px`; } }
  function leavePlacing(spot = null) {
    if (!placing) return;
    const done = placing; placing = null;
    document.body.classList.remove('placing-photo');
    done(spot);
  }
  addEventListener('resize', hang);
  new ResizeObserver(hang).observe($('photo-place-sheet'));
  $('photo-place-cancel').onclick = () => closeSheet();
  $('photo-place-here').onclick = () => { const spot = centre(); leavePlacing(spot); closeSheet(); };

  // --- A place's panel, and all by month (in My places) --------------------------
  const metres = (a, b) => haversine([a[1], a[0]], [b[1], b[0]]);
  // Buttons with the small pictures of a list; one tapped opens it among them.
  const tiles = (list, text) => list.map(p => {
    const b = node('button'), img = node('img'), small = node('small');
    b.type = 'button'; b.classList.toggle('video', !!p.video); img.src = thumb(p); img.alt = ''; small.textContent = text(p); small.translate = false; b.setAttribute('aria-label', label(p));
    b.append(img); if (small.textContent) b.append(small);
    b.onclick = () => open(list, p);
    return b;
  });
  const day = p => timed(p) ? new Date(p.time).toLocaleDateString(getLocale(), { day: 'numeric', month: 'numeric', year: '2-digit' }) : '';
  function drawPoint() {
    if (!point) return;
    const list = live.filter(p => { const place = placeOf(p); return place && metres(place, point) <= NEAR; }), now = JSON.stringify([getLocale(), list.map(p => p.id)]);
    if (now === drawnPoint) return;
    drawnPoint = now;
    $('point-photo-strip').hidden = !list.length; $('point-photo-strip').replaceChildren(...tiles(list, day));
  }
  function drawGrid() {
    if ($('places-sheet').hidden || $('places-photos').hidden) return;
    const now = JSON.stringify([getLocale(), live.map(p => p.id)]);
    if (now === drawnGrid) return;
    drawnGrid = now;
    const months = byMonth(live), all = months.flatMap(m => m.photos);
    $('photos-grid').replaceChildren(...months.flatMap(({ month, photos: list }) => {
      const title = node('h3'), grid = node('div', 'photo-grid');
      title.textContent = month === null ? 'Without a date' : new Date(month).toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' }); title.translate = month === null;
      grid.append(...tiles(list, p => timed(p) ? new Date(p.time).toLocaleDateString(getLocale(), { weekday: 'short', day: 'numeric' }) : ''));
      for (const [i, b] of [...grid.children].entries()) b.onclick = () => open(all, list[i]);
      return [title, grid];
    }));
    $('photos-empty').hidden = live.length > 0;
  }
  $('photos-map').checked = onMap;
  $('photos-map').onchange = event => { remember('trip-photos-map', tripsOnMap); onMap = event.target.checked; revealed = null; remember('photos-map', onMap); drawMarkers(); };
  $('trip-photos-map').checked = tripsOnMap;
  $('trip-photos-map').onchange = event => { tripsOnMap = event.target.checked; revealed = null; remember('trip-photos-map', tripsOnMap); drawMarkers(); };

  // --- The trip's strip and the map -----------------------------------------------
  function update() {
    spots.clear(); known = trips();
    live = photos.filter(p => !p.gone && (p.kept || owner(p, known) !== null));
    ofTrips = new Set(live.filter(p => owner(p, known) !== null));
    const trip = shown();
    here = trip ? live.filter(p => owner(p, known) === trip.id) : [];
    $('trip-photos').hidden = !trip;
    $('trip-photo-hint').hidden = here.length > 0;
    const now = JSON.stringify([getLocale(), here.map(p => p.id)]);
    if (now !== drawn) {
      drawn = now;
      $('trip-photo-strip').hidden = !here.length;
      $('trip-photo-strip').replaceChildren(...tiles(here, when));
    }
    drawMarkers(); drawPoint(); drawGrid();
  }
  function drawMarkers() {
    for (const m of markers) m.remove();
    markers = [];
    if (!map || shown()?.editing) return;
    // Those of the trip shown always, of other trips and on their own as chosen; only those in view (or just outside).
    const { clientWidth: width, clientHeight: height } = map.getContainer(), list = [...here, ...live.filter(p => !here.includes(p) && (p === revealed || (ofTrips.has(p) ? tripsOnMap : onMap)))];
    const marks = list.map(item => {
      const place = placeOf(item); if (!place) return null;
      const { x, y } = map.project([place[1], place[0]]);
      return x < -60 || y < -60 || x > width + 60 || y > height + 60 ? null : { x, y, item: { place, photo: item } };
    }).filter(Boolean);
    for (const { items } of grouped(marks)) {
      const [first] = items, el = node('button', 'trip-photo-mark'), img = node('img');
      el.type = 'button'; img.src = thumb(first.photo); img.alt = ''; el.setAttribute('aria-label', items.length > 1 ? `${items.length} photos` : label(first.photo));
      el.append(img);
      if (items.length > 1) { const count = node('span'); count.textContent = items.length; el.append(count); }
      el.onclick = event => { event.stopPropagation(); const group = items.map(item => item.photo); open(group.every(p => here.includes(p)) ? here : sorted(group), first.photo); };
      // (Under a place's pin, not over it.)
      markers.push(new maplibregl.Marker({ element: el, opacityWhenCovered: '0.6', ...(first.photo.below && { anchor: 'top', offset: [0, 4] }) }).setLngLat([first.place[1], first.place[0]]).addTo(map));
    }
  }

  // --- One at a time ----------------------------------------------------------
  const dialog = $('photo-view'), picture = $('photo-view-image');
  const stage = photoStage({ main: $('photo-view-main'), picture, overlay: $('photo-view-overlay'), swiped: d => step(d) });
  // Over the whole screen: only the picture, turned if it fills it better so.
  function setFull(on) {
    dialog.classList.toggle('full', on);
    const b = $('photo-view-full'); b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen'); b.title = b.getAttribute('aria-label');
    stage.full(on);
  }
  $('photo-view-full').onclick = () => setFull(!dialog.classList.contains('full'));
  dialog.addEventListener('cancel', event => { if (dialog.classList.contains('full')) { event.preventDefault(); setFull(false); } });
  // Its outline, if it has one (its button is then framed): shown or not, as it was left.
  function showOutline() {
    const p = seen[at], on = !!p?.outline?.shown;
    $('photo-view-outline').setAttribute('aria-pressed', String(on)); $('photo-view-outline').classList.toggle('lined-up', !!p?.outline); $('photo-view-adjust').hidden = !on;
    stage.outline(on ? p.outline : null);
  }
  // Opened from a list: the arrows go through it.
  const open = (list, p) => { seen = [...list]; view(seen.indexOf(p)); };
  // ready: where the picture, loaded already, lies on the page (stage.place).
  async function view(i, ready = null) {
    at = i;
    const p = seen[at], run = ++turn;
    if (!p) { dialog.close(); return; }
    // (The browser would select its first button, Close.)
    if (!dialog.open) { dialog.showModal(); dialog.focus(); }
    disarm(); stage.reset(); showOutline();
    $('photo-view-time').textContent = !timed(p) ? 'Without a date' : `${new Date(p.time).toLocaleDateString(getLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}, ${when(p)}`;
    $('photo-view-count').textContent = `${at + 1} / ${seen.length}`;
    $('photo-view-prev').disabled = at === 0; $('photo-view-next').disabled = at === seen.length - 1;
    // (A button switched off would lose the keys to the page beneath.)
    if (document.activeElement?.disabled || !dialog.contains(document.activeElement)) dialog.focus();
    // The small one at once, the large one when read.
    if (ready) stage.place(ready); else picture.src = thumb(p);
    picture.alt = t(label(p));
    // (Without its name they stay in their places, switched off.)
    const link = $('photo-view-google'); link.ariaDisabled = String(!p.name); if (p.name) link.href = googlePhotosLink(p.name); else link.removeAttribute('href');
    const apple = $('photo-view-apple'); apple.hidden = !APPLE; apple.ariaDisabled = String(!p.name); if (apple.hidden || !p.name) apple.removeAttribute('href'); else apple.href = $('photo-view-original').href = applePhotosLink(p.name, { missing: t(`Not found in Photos: ${applePhotosName(p.name)}`), video: !!p.video, safari: IN_SAFARI });
    $('photo-view-shortcut').hidden = true;
    if (ready) return;
    const blob = await loadImage(p.id).catch(() => null);
    if (run !== turn || !blob) return;
    if (large) URL.revokeObjectURL(large);
    picture.src = large = URL.createObjectURL(blob);
  }
  const step = d => { if (seen[at + d]) view(at + d); };
  // The first time, the shortcut is offered before; later, after, in case it is gone.
  const offerShortcut = first => {
    $('photo-view-shortcut-text').textContent = first ? 'To find the original in Photos, add a shortcut to this device: once, without renaming it.' : 'Did nothing open? Add the shortcut again, without renaming it.';
    $('photo-view-original').hidden = !first; $('photo-view-shortcut').hidden = false;
  };
  $('photo-view-get').href = SHORTCUT;
  $('photo-view-apple').onclick = event => {
    if (!event.currentTarget.hasAttribute('href')) return;
    let used = null;
    try { used = localStorage.getItem(SHORTCUT_KEY); } catch { /* asked each time */ }
    if (!used) event.preventDefault();
    offerShortcut(!used);
  };
  $('photo-view-original').onclick = () => { try { localStorage.setItem(SHORTCUT_KEY, '1'); } catch { /* asked each time */ } offerShortcut(false); };
  $('photo-view-main').addEventListener('pointerdown', () => { $('photo-view-shortcut').hidden = true; });
  const remove = $('photo-view-remove'), removeText = remove.querySelector('span');
  let armed = null;
  function disarm() { clearTimeout(armed); armed = null; delete remove.dataset.armed; removeText.textContent = 'Remove'; }
  $('photo-view-prev').onclick = () => step(-1);
  $('photo-view-next').onclick = () => step(1);
  $('photo-view-close').onclick = () => dialog.close();
  $('photo-view-map').onclick = () => { const p = seen[at], place = placeOf(p); dialog.close(); if (place) { revealed = p; reveal(place); drawMarkers(); } };
  // Put elsewhere on the map, by hand.
  $('photo-view-move').onclick = async () => {
    const p = seen[at], { at: was = null, below = false } = p;
    dialog.close();
    const spot = await placeByHand([p], placeOf(p) || centre());
    if (!spot) return;
    const put = async change => {
      if (!photos.includes(p)) return false;
      const old = { at: p.at ?? null, below: !!p.below };
      Object.assign(p, change);
      try { await saveRecord(p); } catch { Object.assign(p, old); notice('The photo could not be saved.'); return false; }
      revealed = p; update(); return true;
    };
    if (await put({ at: spot, below: false })) notice('Photo moved.', { label: 'Undo', run: () => put({ at: was, below }) });
  };
  $('photo-view-outline').onclick = () => {
    const p = seen[at];
    if (!p.outline) { lineUp(); return; }
    p.outline.shown = !p.outline.shown; showOutline(); saveRecord(p).catch(() => {});
  };
  // The picture as shown: with its outline drawn in, or without.
  const fileName = p => !timed(p) ? 'terra-photo' : `terra-${new Date(p.time).toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
  // (Said here: the map's notices are behind the photo.)
  let saidTimer = 0;
  const say = message => { clearTimeout(saidTimer); $('photo-view-said').textContent = message; if (message) saidTimer = setTimeout(() => say(''), 4000); };
  $('photo-view-share').onclick = async () => {
    const p = seen[at], button = $('photo-view-share'), on = !!p.outline?.shown;
    button.disabled = true;
    try {
      const blob = await loadImage(p.id), made = on ? await pictureWith(blob, p.outline, stage.shown()) : blob;
      if (await sendImage(new File([made], `${fileName(p)}${on ? '-outline' : ''}.jpg`, { type: 'image/jpeg' })) === 'downloaded') say('Image saved in your downloads');
    } catch { say('The photo could not be saved.'); } finally { button.disabled = false; }
  };
  $('photo-view-adjust').onclick = () => lineUp();
  // Lined up in the panorama; then back here.
  async function lineUp() {
    const p = seen[at], blob = await loadImage(p.id).catch(() => null);
    if (!blob) return;
    const back = () => { const i = seen.indexOf(p); if (i >= 0 && !dialog.open) view(i); };
    dialog.close();
    // (A place you gave it is offered too.)
    const put = p.at || p.near;
    const opened = await outline(new File([blob], `${fileName(p)}.jpg`, { type: 'image/jpeg' }), {
      ...(put && { here: { place: put, name: 'Where it is on the map' } }), saved: p.outline || null, ended: back,
      // Kept, the photo is shown over the panorama before that goes, where it was.
      keep: async (data, place) => {
        const kept = { ...data, shown: true };
        await saveRecord({ ...p, outline: kept }); p.outline = kept;
        const i = seen.indexOf(p);
        if (i < 0) return;
        if (large) URL.revokeObjectURL(large);
        picture.src = large = URL.createObjectURL(blob);
        await picture.decode().catch(() => {});
        view(i, place);
      },
    });
    if (opened === false) back();
  }
  remove.onclick = async () => {
    if (!armed) { remove.dataset.armed = '1'; removeText.textContent = 'Again'; armed = setTimeout(disarm, 3000); return; }
    disarm();
    const { id } = seen[at];
    try { await removePhotos([id]); } catch { return; }
    photos = photos.filter(p => p.id !== id); seen = seen.filter(p => p.id !== id); if (revealed?.id === id) revealed = null; update(); forget(id); changed();
    view(Math.min(at, seen.length - 1));
  };
  const forget = id => { const url = thumbs.get(id); if (url) URL.revokeObjectURL(url); thumbs.delete(id); };
  dialog.addEventListener('close', () => { turn++; disarm(); setFull(false); stage.outline(null); picture.removeAttribute('src'); if (large) URL.revokeObjectURL(large); large = null; });
  // (Its keys are its own: Escape would close the sheet beneath too.)
  dialog.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'ArrowLeft') step(-1); if (event.key === 'ArrowRight') step(1); });
  onLanguageChange(update);
  return {
    // The trip shown, or its track, changed.
    update,
    attach(m) { map = m; map.on('moveend', drawMarkers); update(); },
    // A place's panel opened at [lat, lon].
    at(place) { point = place; drawPoint(); },
    // The photos in My places, as they are shown.
    listed: () => drawGrid(),
    placing: () => !!placing, leavePlacing: () => leavePlacing(),
    count: trip => { const all = trips(); return photos.filter(p => !p.gone && owner(p, all) === trip.id).length; },
    // Before a trip is removed: its photos kept on their own (where they were on its
    // track), or to go with it. Gives what undoes it. Throws if it cannot be stored.
    async settle(trip, keep) {
      const all = trips(), list = photos.filter(p => !p.gone && owner(p, all) === trip.id), old = list.map(p => ({ kept: !!p.kept, near: p.near ?? null, gone: false }));
      const change = changes => saveRecords(list.map((p, i) => ({ ...p, ...changes[i] }))).then(() => { list.forEach((p, i) => Object.assign(p, changes[i])); update(); });
      await change(list.map(p => keep ? { kept: true, near: p.at || p.gps ? p.near ?? null : placeOf(p) } : { gone: true }));
      return () => change(old).catch(() => {});
    },
    // Photos of trips that are gone (only at start, so a removal can be undone).
    async start({ prune = false } = {}) {
      await ready;
      const gone = prune ? photos.filter(p => p.gone || !p.kept && owner(p) === null).map(p => p.id) : [];
      if (gone.length) await removePhotos(gone).then(() => { photos = photos.filter(p => !gone.includes(p.id)); }, () => {});
      update(); changed();
    },
  };
}

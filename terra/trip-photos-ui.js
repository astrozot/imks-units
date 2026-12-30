// The photos of the recorded trip shown in the route sheet: added from the
// phone's picker (those taken during the trip are kept), as a strip, on the map
// and one at a time over the whole screen. See trip-photos.js.
import { tripOf, placeOnTrack, grouped, loadPhotos, loadImage, savePhoto, saveRecord, removePhotos, originalName, googlePhotosLink, applePhotosLink, applePhotosName, SHORTCUT } from './trip-photos.js';
import { photoMetaFromFile, originalExif, exifBlock, withExif } from '../js/photometa.js';
import { videoMetaFromFile } from './video-meta.js';
import { photoStage, pictureWith } from './photo-stage.js';
import { sendImage } from './send-image.js';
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
// Set once the shortcut was used: no page can tell whether it is there.
const SHORTCUT_KEY = 'terra:photo-shortcut';

// trips(): { list, recording }; shown(): the trip in the route sheet
// { id, fixes, segments, editing } or null; changed(): the photos of some trip did.
export function tripPhotos({ notice, trips, shown, changed = () => {}, outline, reveal }) {
  let map = null, photos = [], here = [], markers = [], drawn = '', adding = false, at = -1, large = null, turn = 0;
  const thumbs = new Map();
  const thumb = p => { let url = thumbs.get(p.id); if (!url) thumbs.set(p.id, url = URL.createObjectURL(new Blob([p.thumb], { type: 'image/jpeg' }))); return url; };
  const owner = p => { const { list, recording } = trips(); return tripOf(p, list, { recording }); };
  const when = p => new Date(p.time).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
  const label = p => `${p.video ? 'Video' : 'Photo'} at ${when(p)}`;
  const placeOf = p => p.gps || placeOnTrack(shown()?.segments, shown()?.fixes, p.time);
  const ready = loadPhotos().then(list => { photos = list.sort((a, b) => a.time - b.time); }, () => {});

  // --- Adding -----------------------------------------------------------------
  $('trip-photo-add').onclick = () => $('trip-photo-file').click();
  $('trip-photo-file').onchange = event => { const files = [...event.target.files]; event.target.value = ''; if (files.length) add(files); };
  async function add(files) {
    const trip = shown();
    if (!trip || adding) return;
    adding = true; $('trip-photo-add').disabled = true;
    const n = { added: 0, same: 0, other: 0, timeless: 0, broken: 0 };
    let full = false;
    try {
      await ready;
      for (const [i, file] of files.entries()) {
        notice(`Reading photo ${i + 1} of ${files.length}…`);
        const video = isVideo(file), meta = await (video ? videoMetaFromFile(file) : photoMetaFromFile(file)).catch(() => null), time = meta?.taken?.ms;
        if (!Number.isFinite(time)) { n.timeless++; continue; }
        if (owner({ time }) !== trip.id) { n.other++; continue; }
        const id = `${Math.round(time)}-${file.size}`;
        const name = originalName(file.name, { apple: meta.make === 'Apple', video }), same = photos.find(p => p.id === id);
        if (same) {
          // (Those added before names were kept get theirs.)
          if (name && !same.name) { same.name = name; await saveRecord(same).catch(() => {}); }
          n.same++; continue;
        }
        let made;
        try { made = await copies(file, meta, video); } catch { n.broken++; continue; }
        const record = { id, trip: trip.id, time, gps: meta.gps ? [meta.gps.lat, meta.gps.lon] : null, width: made.width, height: made.height, thumb: new Uint8Array(await made.small.arrayBuffer()), name, video };
        if (!n.added) navigator.storage?.persist?.();
        try { await savePhoto(record, made.large); } catch { full = true; break; }
        photos = [...photos, record].sort((a, b) => a.time - b.time); n.added++;
        update();
      }
    } finally { adding = false; $('trip-photo-add').disabled = false; }
    changed();
    const said = [
      n.added === 1 ? '1 photo added' : n.added || !(n.same || n.other || n.timeless || n.broken || full) ? `${n.added} photos added` : 'No photo added',
      n.same && `${n.same} already here`, n.other && `${n.other} not taken during this trip`, n.timeless && `${n.timeless} without the time`, n.broken && `${n.broken} could not be opened`, full && 'no space left on this device'];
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
        bytes = withExif(bytes, exifBlock({ taken: { ms: meta.taken.ms, local: meta.taken.local, offset: video ? meta.taken.offset : null }, ...(video && meta.gps), width, height }, original));
      } catch { /* the picture alone */ }
      // (Canvases are freed at once: iPhones allow little memory for them.)
      for (const c of [big, tiny]) c.width = c.height = 0;
      return { large: new Blob([bytes], { type: 'image/jpeg' }), small, width, height };
    } finally { img.onerror = null; if (video) { img.removeAttribute('src'); img.load(); } else img.src = ''; URL.revokeObjectURL(url); }
  }

  // --- The strip and the map --------------------------------------------------
  function update() {
    const trip = shown();
    here = trip ? photos.filter(p => owner(p) === trip.id) : [];
    $('trip-photos').hidden = !trip;
    $('trip-photo-hint').hidden = here.length > 0;
    const now = JSON.stringify([getLocale(), here.map(p => p.id)]);
    if (now !== drawn) {
      drawn = now;
      $('trip-photo-strip').hidden = !here.length;
      $('trip-photo-strip').replaceChildren(...here.map((p, i) => {
        const b = node('button'), img = node('img'), time = node('small');
        b.type = 'button'; b.classList.toggle('video', !!p.video); img.src = thumb(p); img.alt = ''; time.textContent = when(p); b.setAttribute('aria-label', label(p));
        b.append(img, time); b.onclick = () => view(i);
        return b;
      }));
    }
    drawMarkers();
  }
  function drawMarkers() {
    for (const m of markers) m.remove();
    markers = [];
    if (!map || !here.length || shown()?.editing) return;
    const marks = here.map((item, i) => { const place = placeOf(item); if (!place) return null; const { x, y } = map.project([place[1], place[0]]); return { x, y, item: { i, place, photo: item } }; }).filter(Boolean);
    for (const { items } of grouped(marks)) {
      const [first] = items, el = node('button', 'trip-photo-mark'), img = node('img');
      el.type = 'button'; img.src = thumb(first.photo); img.alt = ''; el.setAttribute('aria-label', items.length > 1 ? `${items.length} photos` : label(first.photo));
      el.append(img);
      if (items.length > 1) { const count = node('span'); count.textContent = items.length; el.append(count); }
      el.onclick = event => { event.stopPropagation(); view(first.i); };
      markers.push(new maplibregl.Marker({ element: el, opacityWhenCovered: '0.6' }).setLngLat([first.place[1], first.place[0]]).addTo(map));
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
  // Its outline, if it has one: shown or not, as it was left.
  function showOutline() {
    const p = here[at], on = !!p?.outline?.shown;
    $('photo-view-outline').setAttribute('aria-pressed', String(on)); $('photo-view-adjust').hidden = !on;
    stage.outline(on ? p.outline : null);
  }
  // ready: where the picture, loaded already, lies on the page (stage.place).
  async function view(i, ready = null) {
    at = i;
    const p = here[at], run = ++turn;
    if (!p) { dialog.close(); return; }
    // (The browser would select its first button, Close.)
    if (!dialog.open) { dialog.showModal(); dialog.focus(); }
    disarm(); stage.reset(); showOutline();
    $('photo-view-time').textContent = `${new Date(p.time).toLocaleDateString(getLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}, ${when(p)}`;
    $('photo-view-count').textContent = `${at + 1} / ${here.length}`;
    $('photo-view-prev').disabled = at === 0; $('photo-view-next').disabled = at === here.length - 1;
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
  const step = d => { if (here[at + d]) view(at + d); };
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
  $('photo-view-map').onclick = () => { const place = placeOf(here[at]); dialog.close(); if (place) reveal(place); };
  $('photo-view-outline').onclick = () => {
    const p = here[at];
    if (!p.outline) { lineUp(); return; }
    p.outline.shown = !p.outline.shown; showOutline(); saveRecord(p).catch(() => {});
  };
  // The picture as shown: with its outline drawn in, or without.
  const fileName = p => `terra-${new Date(p.time).toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
  // (Said here: the map's notices are behind the photo.)
  let saidTimer = 0;
  const say = message => { clearTimeout(saidTimer); $('photo-view-said').textContent = message; if (message) saidTimer = setTimeout(() => say(''), 4000); };
  $('photo-view-share').onclick = async () => {
    const p = here[at], button = $('photo-view-share'), on = !!p.outline?.shown;
    button.disabled = true;
    try {
      const blob = await loadImage(p.id), made = on ? await pictureWith(blob, p.outline, stage.shown()) : blob;
      if (await sendImage(new File([made], `${fileName(p)}${on ? '-outline' : ''}.jpg`, { type: 'image/jpeg' })) === 'downloaded') say('Image saved in your downloads');
    } catch { say('The photo could not be saved.'); } finally { button.disabled = false; }
  };
  $('photo-view-adjust').onclick = () => lineUp();
  // Lined up in the panorama; then back here.
  async function lineUp() {
    const p = here[at], blob = await loadImage(p.id).catch(() => null);
    if (!blob) return;
    const back = () => { const i = here.indexOf(p); if (i >= 0 && !dialog.open) view(i); };
    dialog.close();
    const opened = await outline(new File([blob], `${fileName(p)}.jpg`, { type: 'image/jpeg' }), {
      saved: p.outline || null, ended: back,
      // Kept, the photo is shown over the panorama before that goes, where it was.
      keep: async (data, place) => {
        const kept = { ...data, shown: true };
        await saveRecord({ ...p, outline: kept }); p.outline = kept;
        const i = here.indexOf(p);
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
    const { id } = here[at];
    try { await removePhotos([id]); } catch { return; }
    photos = photos.filter(p => p.id !== id); forget(id); update(); changed();
    view(Math.min(at, here.length - 1));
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
    count: trip => photos.filter(p => owner(p) === trip.id).length,
    // Photos of trips that are gone (only at start, so a removal can be undone).
    async start({ prune = false } = {}) {
      await ready;
      const gone = prune ? photos.filter(p => owner(p) === null).map(p => p.id) : [];
      if (gone.length) await removePhotos(gone).then(() => { photos = photos.filter(p => !gone.includes(p.id)); }, () => {});
      update(); changed();
    },
  };
}

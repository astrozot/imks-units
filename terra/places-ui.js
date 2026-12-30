// Saved places on the map, in the place sheet (save, edit, remove) and in
// the "My places" sheet (list, filters, GPX export and import).
import { PLACE_TYPES, placeType, guessType, placeStore, placeTitle, placeLabel, placeDistance, placesGeoJSON, placesGPX, waypointPlaces } from './places.js';
import { placeIconCanvas } from './icons.js';
import { fileText } from './track-file.js';
import { t, getLocale, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const KEY = 'terra:places';
const EMPTY = { type: 'FeatureCollection', features: [] };

export function placesUI({ notice, elevationAt, formatDistance, showPoint, openSheet, closeSheet, center, showPhotos = () => {}, remember = () => {}, remembered = (key, fallback) => fallback }) {
  const store = placeStore({
    load: () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return []; } },
    // Unlike preferences, a place that cannot be stored must say so.
    save: list => {
      try { localStorage.setItem(KEY, JSON.stringify(list)); }
      catch { throw new Error('This browser refused to store the place (storage full or disabled).'); }
      navigator.storage?.persist?.();
    },
  });
  let map = null, point = null, draft = null, filter = 'all';
  // Which are drawn on the map: a choice for favourites, one for markers.
  const onMap = { favourites: remembered('favourites-map', true) !== false, markers: remembered('markers-map', true) !== false };
  const groupOf = p => p.favourite ? 'favourites' : 'markers', drawn = p => onMap[groupOf(p)];
  function setOnMap(group, on) { onMap[group] = on; $(`${group}-map`).checked = on; remember(`${group}-map`, on); refresh(); }

  // --- Map layer ------------------------------------------------------------------
  const refresh = () => {
    map?.getSource('saved-places')?.setData(placesGeoJSON(store.all().filter(drawn)));
    if (!$('places-sheet').hidden) renderList();
  };
  function attach(m) {
    map = m;
    map.addSource('saved-places', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'saved-places', type: 'symbol', source: 'saved-places', layout: {
      'icon-image': ['get', 'icon'], 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
      'symbol-sort-key': ['case', ['get', 'favourite'], 1, 0],
      'text-field': ['step', ['zoom'], '', 12, ['get', 'name']], 'text-font': ['Medium'], 'text-size': 12, 'text-anchor': 'left', 'text-offset': [1.1, -1.6], 'text-max-width': 9, 'text-optional': true,
    }, paint: { 'text-color': '#1d2b26', 'text-halo-color': '#fbfaf5', 'text-halo-width': 1.6 } });
    refresh();
  }

  // --- Place sheet ----------------------------------------------------------------
  // `context`: { lat, lon, title, kind, subclass, elevation } of the shown
  // point; `place` is the saved place there, if any.
  function show(context, place) {
    point = { ...context, place };
    closeForm();
    $('point-save').hidden = !!place; $('point-saved').hidden = !place;
    $('point-comment').hidden = !place?.comment; $('point-comment').textContent = place?.comment || '';
    const remove = $('point-remove'); delete remove.dataset.armed; remove.lastChild.textContent = 'Remove';
    if (place) $('point-kind').prepend(placeIconCanvas(place.type, place.favourite, 20));
  }
  function openForm(favourite) {
    const place = point.place;
    draft = place ? { ...place } : {
      lat: point.lat, lon: point.lon, favourite, kind: point.kind || '',
      name: point.title || '', type: guessType(point.subclass, point.kind), comment: '', elevation: point.elevation,
    };
    $('point-sheet').classList.add('editing'); $('place-form').hidden = false;
    $('place-name').value = draft.name; $('place-comment').value = draft.comment;
    $('place-name').placeholder = placeTitle({ ...draft, name: '' });
    drawDraft();
    // A new marker on a bare point: straight to its name.
    if (!place && !point.title) $('place-name').focus({ preventScroll: true });
  }
  function drawDraft() {
    for (const b of document.querySelectorAll('#place-form [data-favourite]')) b.setAttribute('aria-checked', String(b.dataset.favourite === String(draft.favourite)));
    for (const b of $('place-types').children) {
      b.setAttribute('aria-checked', String(b.dataset.type === draft.type));
      b.querySelector('canvas').replaceWith(placeIconCanvas(b.dataset.type, draft.favourite, 22));
    }
    $('place-name').placeholder = placeTitle({ ...draft, name: '' });
  }
  function closeForm() { draft = null; $('place-form').hidden = true; $('point-sheet').classList.remove('editing'); }
  for (const t of PLACE_TYPES) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.type = t.key; b.setAttribute('role', 'radio');
    b.append(placeIconCanvas(t.key, false, 22), Object.assign(document.createElement('span'), { textContent: t.label }));
    b.onclick = () => { draft.type = t.key; drawDraft(); };
    $('place-types').append(b);
    $('places-type').append(new Option(t.label, t.key));
  }
  for (const b of document.querySelectorAll('#place-form [data-favourite]')) b.onclick = () => { draft.favourite = b.dataset.favourite === 'true'; drawDraft(); };
  $('point-favourite').onclick = () => openForm(true);
  $('point-marker').onclick = () => openForm(false);
  $('point-edit').onclick = () => openForm(point.place.favourite);
  $('place-cancel').onclick = closeForm;
  $('place-form').onsubmit = async event => {
    event.preventDefault();
    const record = { ...draft, name: $('place-name').value.trim(), comment: $('place-comment').value };
    if (!Number.isFinite(record.elevation)) record.elevation = await elevationAt(record.lat, record.lon);
    let place;
    try { place = store.put(record); } catch (error) { notice(error.message); return; }
    refresh();
    const group = groupOf(place);
    if (drawn(place)) notice(point.place ? 'Place updated.' : place.favourite ? 'Added to your favourites.' : 'Marker saved.');
    else notice(place.favourite ? 'Saved. Your favourites are hidden on the map.' : 'Saved. Your markers are hidden on the map.', { label: 'Show', run: () => setOnMap(group, true) });
    showPoint({ placeId: place.id });
  };
  const remove = $('point-remove');
  remove.onclick = () => {
    // Two taps, without a blocking browser dialog.
    if (!remove.dataset.armed) {
      remove.dataset.armed = '1'; remove.lastChild.textContent = 'Tap again';
      setTimeout(() => { delete remove.dataset.armed; remove.lastChild.textContent = 'Remove'; }, 4000);
      return;
    }
    try { store.remove(point.place.id); } catch (error) { notice(error.message); return; }
    refresh(); closeSheet(); notice('Place removed.');
  };

  // --- My places sheet ------------------------------------------------------------
  for (const b of document.querySelectorAll('#places-filter [data-filter]')) b.onclick = () => {
    filter = b.dataset.filter;
    for (const o of document.querySelectorAll('#places-filter [data-filter]')) o.setAttribute('aria-checked', String(o === b));
    renderList();
  };
  $('places-type').onchange = renderList;
  for (const group of ['favourites', 'markers']) { $(`${group}-map`).checked = onMap[group]; $(`${group}-map`).onchange = event => setOnMap(group, event.target.checked); }
  function renderList() {
    // (Photos are not places: trip-photos-ui.js lists them.)
    const pictures = filter === 'photos';
    $('places-saved').hidden = pictures; $('places-photos').hidden = !pictures;
    if (pictures) { showPhotos(); return; }
    for (const row of document.querySelectorAll('#places-saved [data-shows]')) row.hidden = filter !== 'all' && filter !== row.dataset.shows;
    const here = center(), type = $('places-type').value, all = store.all();
    const shown = all.filter(p => (filter === 'all' || (filter === 'favourites') === p.favourite) && (!type || p.type === type))
      .map(p => ({ p, d: placeDistance(p, here) })).sort((a, b) => a.d - b.d);
    const list = $('places-list'); list.replaceChildren();
    for (const { p, d } of shown) {
      const li = document.createElement('li'), b = document.createElement('button'), text = document.createElement('span');
      const name = document.createElement('b'), meta = document.createElement('small');
      // (Your names and comments are kept as they are; a default title is translated.)
      b.type = 'button'; name.textContent = placeTitle(p); name.translate = !p.name;
      // (Each part translated: as a whole, the line would be taken for "{1} away".)
      meta.textContent = [...placeLabel(p).split(' · '), Number.isFinite(p.elevation) ? `${p.elevation.toLocaleString(getLocale())} m` : null, d < 30 ? 'here' : `${formatDistance(d)} away`].filter(Boolean).map(part => t(part)).join(' · ');
      text.append(name, meta);
      if (p.comment) text.append(Object.assign(document.createElement('i'), { textContent: p.comment, translate: false }));
      b.append(placeIconCanvas(p.type, p.favourite, 26), text);
      b.className = 'place-row';
      b.onclick = () => {
        if (Date.now() < swipedUntil) return;
        if (li.classList.contains('open')) { closeRow(li); return; }
        map.jumpTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14) }); showPoint({ placeId: p.id });
      };
      li.append(b); list.append(li);
      swipeToRemove(li, b, () => removeFromList(p));
    }
    $('places-empty').textContent = !all.length ? 'Nothing saved yet. Tap a place on the map (or the centre readout at the top), then “Favourite” or “Add marker”.'
      : shown.length ? 'Swipe a place to the left to remove it.' : 'No saved places match.';
    $('places-export').disabled = !all.length;
  }
  function removeFromList(p) {
    let removed;
    try { removed = store.remove(p.id); } catch (error) { notice(error.message); renderList(); return; }
    refresh();
    if (removed) notice(`“${placeTitle(p)}” removed.`, { label: 'Undo', run: () => { try { store.restore(removed); } catch (error) { notice(error.message); } refresh(); } });
  }
  // Swipe left: a short swipe uncovers a Remove button, a long one removes at once.
  // The row only follows horizontal drags, so the list still scrolls.
  let swipedUntil = 0;
  const OPEN = 92;
  const slide = (li, x, animate) => {
    const row = li.querySelector('.place-row');
    row.style.transition = animate ? 'transform .18s ease-out' : 'none';
    row.style.transform = x ? `translateX(${x}px)` : '';
  };
  function closeRow(li) { li.classList.remove('open'); slide(li, 0, true); }
  function swipeToRemove(li, row, removeIt) {
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'swipe-remove'; remove.textContent = 'Remove'; remove.tabIndex = -1;
    remove.onclick = removeIt;
    li.classList.add('swipe'); li.prepend(remove);
    let start = null, base = 0, x = 0, swiping = false;
    row.addEventListener('pointerdown', event => {
      if (event.button) return;
      start = [event.clientX, event.clientY]; base = li.classList.contains('open') ? -OPEN : 0; x = base; swiping = false;
    });
    row.addEventListener('pointermove', event => {
      if (!start) return;
      const dx = event.clientX - start[0], dy = event.clientY - start[1];
      if (!swiping) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
        if (Math.abs(dx) < 10) return;
        swiping = true; row.setPointerCapture?.(event.pointerId);
        for (const other of li.parentNode.querySelectorAll('li.open')) if (other !== li) closeRow(other);
      }
      x = Math.min(0, base + dx); slide(li, x);
    });
    const end = () => {
      if (!start) return;
      start = null;
      if (!swiping) return;
      swipedUntil = Date.now() + 350;
      const width = li.offsetWidth;
      if (x < -width * .5) { slide(li, -width, true); setTimeout(removeIt, 180); }
      else if (x < -OPEN / 2) { li.classList.add('open'); slide(li, -OPEN, true); }
      else closeRow(li);
    };
    row.addEventListener('pointerup', end);
    row.addEventListener('pointercancel', () => { if (start && swiping) { start = null; closeRow(li); } start = null; });
  }
  $('places-export').onclick = async () => {
    const file = new File([placesGPX(store.all())], `terra-places-${new Date().toISOString().slice(0, 10)}.gpx`, { type: 'application/gpx+xml' });
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ files: [file], title: 'Terra places' }); return; } catch (error) { if (error.name === 'AbortError') return; } }
    const url = URL.createObjectURL(file), a = document.createElement('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  // The picker accepts any file: iOS greys out .gpx files it does not recognise.
  $('places-import').onclick = () => $('places-file').click();
  $('places-file').onchange = async () => {
    const files = [...$('places-file').files]; $('places-file').value = '';
    let found = 0, added = 0; const problems = [];
    for (const file of files) {
      try {
        const list = waypointPlaces(await fileText(new Uint8Array(await file.arrayBuffer())));
        if (!list.length) { problems.push(`${file.name}: ${t('no waypoints')}`); continue; }
        found += list.length; added += store.merge(list);
      } catch (error) { problems.push(`${file.name}: ${t(error.message)}`); }
    }
    refresh();
    // (Two sentences, each translated.)
    notice([found ? t(`Imported ${added} of ${found} places${found > added ? ' (the others were already saved)' : ''}.`) : '', problems.length ? t(`Skipped ${problems.join('; ')}.`) : ''].filter(Boolean).join(' '));
  };

  refresh();
  onLanguageChange(() => { if (!$('places-sheet').hidden) renderList(); });
  return {
    attach, show,
    get: id => store.get(id),
    // Whether its own pin is on the map.
    drawn,
    near: (lat, lon) => store.near(lat, lon),
    opened: renderList,
    // For the name search: saved places first, coloured by type.
    searchable: () => store.all().map(p => ({ key: `place:${p.id}`, name: placeTitle(p), lat: p.lat, lon: p.lon, elevation: p.elevation, group: 'mine', color: placeType(p.type).color, kindLabel: placeLabel(p), placeId: p.id })),
  };
}

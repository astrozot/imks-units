// Saved places on the map, in the place sheet (save, edit, remove) and in
// the "My places" sheet (list, filters, GPX export and import).
import { PLACE_TYPES, placeType, guessType, placeStore, placeTitle, placeLabel, placeDistance, placesGeoJSON, placesGPX, waypointPlaces } from './places.js';
import { placeIconCanvas } from './icons.js';
import { fileText } from './track-file.js';

const $ = id => document.getElementById(id);
const KEY = 'terra:places';
const EMPTY = { type: 'FeatureCollection', features: [] };

export function placesUI({ notice, elevationAt, formatDistance, showPoint, openSheet, closeSheet, center }) {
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

  // --- Map layer ------------------------------------------------------------------
  const refresh = () => {
    map?.getSource('saved-places')?.setData(placesGeoJSON(store.all()));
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
    notice(point.place ? 'Place updated.' : place.favourite ? 'Added to your favourites.' : 'Marker saved.');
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
  function renderList() {
    const here = center(), type = $('places-type').value, all = store.all();
    const shown = all.filter(p => (filter === 'all' || (filter === 'favourites') === p.favourite) && (!type || p.type === type))
      .map(p => ({ p, d: placeDistance(p, here) })).sort((a, b) => a.d - b.d);
    const list = $('places-list'); list.replaceChildren();
    for (const { p, d } of shown) {
      const li = document.createElement('li'), b = document.createElement('button'), text = document.createElement('span');
      const name = document.createElement('b'), meta = document.createElement('small');
      b.type = 'button'; name.textContent = placeTitle(p);
      meta.textContent = [placeLabel(p), Number.isFinite(p.elevation) ? `${p.elevation.toLocaleString()} m` : null, d < 30 ? 'here' : `${formatDistance(d)} away`].filter(Boolean).join(' · ');
      text.append(name, meta);
      if (p.comment) text.append(Object.assign(document.createElement('i'), { textContent: p.comment }));
      b.append(placeIconCanvas(p.type, p.favourite, 26), text);
      b.onclick = () => { map.jumpTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14) }); showPoint({ placeId: p.id }); };
      li.append(b); list.append(li);
    }
    $('places-empty').textContent = !all.length ? 'Nothing saved yet. Tap a place on the map (or the centre readout at the top), then “Favourite” or “Add marker”.'
      : shown.length ? '' : 'No saved places match.';
    $('places-export').disabled = !all.length;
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
        if (!list.length) { problems.push(`${file.name}: no waypoints`); continue; }
        found += list.length; added += store.merge(list);
      } catch (error) { problems.push(`${file.name}: ${error.message}`); }
    }
    refresh();
    notice([found ? `Imported ${added} of ${found} places${found > added ? ' (the others were already saved)' : ''}.` : '', problems.length ? `Skipped ${problems.join('; ')}.` : ''].filter(Boolean).join(' '));
  };

  refresh();
  return {
    attach, show,
    get: id => store.get(id),
    near: (lat, lon) => store.near(lat, lon),
    opened: renderList,
    // For the name search: saved places first, coloured by type.
    searchable: () => store.all().map(p => ({ key: `place:${p.id}`, name: placeTitle(p), lat: p.lat, lon: p.lon, elevation: p.elevation, group: 'mine', color: placeType(p.type).color, kindLabel: placeLabel(p), placeId: p.id })),
  };
}

// The data the sky explorer (coelumui.js) downloads or keeps up to date: the
// fainter stars, OpenNGC, the detailed Moon, the satellites and the comets.
import { faintCount, faintHasRadialVelocities, setSatellites, setComets } from './coelum.js';
import { STAR_FILES, faintVariant, faintBytes, loadFaintStars, removeFaintStars, downloadFaintStars } from './faintstars.js';
import { openNGCCount, removeOpenNGC, downloadOpenNGC } from './deepcatalog.js';
import { removeMoonDetail, downloadMoonDetail, moonDetailStored, moonDetailProfile } from './skyview.js';
import { satelliteStatus, chosenGroups, onSatellites } from './satellites.js';
import { cometStatus, onComets } from './comets.js';

export const MOON_DETAIL_NOTE = moonDetailProfile.colorWidth === 4096
  ? 'NASA LRO colour at 4096 × 2048 and elevation at 2880 × 1440 (16-bit). 9.1 MB download, kept for offline use. Smaller maps limit memory use on this device.'
  : 'NASA LRO colour at 8192 × 4096 and elevation at 5760 × 2880 (16-bit). 34.2 MB download, kept for offline use.';
export const MOON_DETAIL_SAVED = moonDetailProfile.colorWidth === 4096
  ? 'High-resolution Moon stored for offline use: 4K colour and 16-bit elevation, about 3.8 km per elevation pixel at the equator. Older downloads need a connection once to load the smaller maps.'
  : 'High-resolution Moon stored for offline use: 8K colour and 16-bit elevation, about 1.9 km per elevation pixel at the equator.';

export function createDownloads(ui) {
  const {
    $, root, syncLayers, draw,
  } = ui;
  // Fainter stars: the stored selection and relative space for each limit.
  const faintNote = $('.coelum-faint-note');
  const showFaint = (text) => {
    const n = faintCount();
    faintNote.textContent = text || (n ? `${n.toLocaleString('en')} more stars stored on this device (${STAR_FILES[faintVariant]?.label || 'downloaded'}); they appear as you zoom in.` : 'Only stars to magnitude 6 are built in. Download more to see fainter ones when zoomed in; they stay on this device for offline use.');
    for (const radio of root.querySelectorAll('input[data-download]')) {
      radio.checked = radio.value === faintVariant;
      const delta = STAR_FILES[radio.value].bytes - faintBytes;
      const space = root.querySelector(`[data-catalog-space="${radio.value}"]`);
      space.textContent = `${delta > 0 ? '+ ' : delta < 0 ? '− ' : ''}${(Math.abs(delta) / 1e6).toFixed(1)} MB`;
      $('[data-catalog-select]').querySelector(`option[value="${radio.value}"]`).textContent = `${radio.value} · ${space.textContent}`;
    }
    $('[data-catalog-select]').value = faintVariant || '';
    $('[data-download="remove"]').hidden = !n;
    $('[data-download="refresh"]').hidden = !n || faintHasRadialVelocities();
    if (n && !faintHasRadialVelocities() && !text) faintNote.textContent += ' Update this download to include measured radial velocities.';
    syncLayers();
  };
  const showOpenNGC = (text) => {
    const count = openNGCCount();
    $('[data-openngc-note]').textContent = text || (count ? `${count.toLocaleString('en')} deep-sky objects available. Fainter symbols appear as you zoom in; search finds every object. Kept for offline use when device storage is available.` : '232 Messier and named objects are built in. Download OpenNGC (0.85 MB) for over 13,000 objects, kept for offline use.');
    $('[data-openngc="download"]').hidden = !!count;
    $('[data-openngc="remove"]').hidden = !count;
  };
  let deepBusy = false;
  const changeOpenNGC = async (action) => {
    if (deepBusy) return;
    deepBusy = true;
    for (const button of root.querySelectorAll('[data-openngc]')) button.disabled = true;
    showOpenNGC(action === 'remove' ? 'Removing OpenNGC…' : 'Downloading OpenNGC…');
    try {
      if (action === 'remove') await removeOpenNGC(); else await downloadOpenNGC();
      showOpenNGC();
      ui.animator = null; draw(true);
    } catch (e) { showOpenNGC(`${e.message}. Try again when online.`); }
    deepBusy = false;
    for (const button of root.querySelectorAll('[data-openngc]')) button.disabled = false;
  };
  let catalogBusy = false;
  const changeFaintCatalog = async (variant) => {
    const refresh = variant === 'refresh';
    if (refresh) variant = faintVariant;
    if (catalogBusy || variant === faintVariant && !refresh) return;
    catalogBusy = true;
    for (const control of root.querySelectorAll('[data-download], [data-catalog-select]')) control.disabled = true;
    try {
      await loadFaintStars();
      if (variant === 'remove') await removeFaintStars();
      else if (refresh || variant !== faintVariant) await downloadFaintStars(variant, (f) => showFaint(`Downloading ${STAR_FILES[variant].label}… ${Math.floor(f * 100)}%`));
      showFaint();
    } catch (e) { showFaint(`${e.message}. Try again when online.`); }
    catalogBusy = false;
    for (const control of root.querySelectorAll('[data-download], [data-catalog-select]')) control.disabled = false;
    ui.animator = null; draw(true);
  };
  let moonDetailBusy = false, moonDetailHigh = false;
  const showMoonDetail = (message) => {
    const high = moonDetailHigh;
    $('[data-moon-detail-note]').textContent = message || (high ? MOON_DETAIL_SAVED : MOON_DETAIL_NOTE);
    $('[data-moon-detail="download"]').hidden = Boolean(high);
    $('[data-moon-detail="remove"]').hidden = !high;
    for (const button of root.querySelectorAll('[data-moon-detail]')) button.disabled = moonDetailBusy;
  };
  const changeMoonDetail = async (action) => {
    if (moonDetailBusy) return;
    moonDetailBusy = true; showMoonDetail();
    let error;
    try {
      if (action === 'remove') await removeMoonDetail();
      else await downloadMoonDetail(showMoonDetail);
    } catch (e) { error = `${e.message}. The current Moon maps are still available; try again when online or free some device storage.`; }
    moonDetailHigh = await moonDetailStored();
    moonDetailBusy = false; showMoonDetail(error);
    ui.animator = null; draw(true);
  };
  moonDetailStored().then((high) => { if (root.isConnected && !moonDetailBusy) { moonDetailHigh = high; showMoonDetail(); } });
  // Satellites: the groups chosen, how many, how old their elements are;
  // a new catalog redraws the sky.
  const satelliteNote = $('.coelum-satellite-note');
  const showSatellites = () => {
    const st = satelliteStatus(), groups = chosenGroups();
    for (const box of root.querySelectorAll('[data-satellite-group]')) box.checked = groups.includes(box.dataset.satelliteGroup);
    const age = st.fetched && (Date.now() - st.fetched) / 3600e3;
    satelliteNote.textContent = st.busy ? 'Getting the elements from CelesTrak…'
      : !groups.length ? 'No satellites chosen.'
      : `${st.count} satellites${age !== null && age !== undefined ? `, from CelesTrak ${age < 1 ? 'under an hour' : age < 48 ? `${Math.round(age)} hours` : `${Math.round(age / 24)} days`} ago` : ''}; updated once a day when online, kept for offline use.${st.error ? ` ${st.error}.` : ''}`;
    $('[data-satellites="update"]').disabled = st.busy;
  };
  const stopSatellites = onSatellites((list) => {
    setSatellites(list); ui.animator = null;
    if (root.isConnected) { showSatellites(); if (!ui.playing) draw(true); }
  });

  // The bright comets at the date shown, and the state of their orbits.
  const cometsNow = $('[data-comets-now]'), cometsNote = $('[data-comets-note]'), cometsUpdate = $('[data-comets="update"]');
  const showComets = () => {
    const st = cometStatus(), shown = ui.frame.bodies.filter((o) => o.bright && !o.outOfRange).sort((a, b) => a.mag - b.mag);
    const set = (el, text) => { if (el.dataset.text !== text) { el.dataset.text = text; el.textContent = text; } };
    set(cometsNow, !st.count ? 'The list of comets is not on this device yet.' : shown.length ? `At this date: ${shown.map((o) => `${o.name} (${o.mag.toFixed(1)})`).join(', ')}.` : 'None is that bright at this date.');
    set(cometsNote, st.busy ? 'Getting the comets from the Minor Planet Center…'
      : `${st.fetched ? `Orbits from the Minor Planet Center, ${new Date(st.fetched).toISOString().slice(0, 10)}. ` : ''}Updated once a day when online, kept for offline use.${st.error ? ` ${st.error}.` : ''}`);
    cometsUpdate.disabled = st.busy;
  };
  const stopComets = onComets((list) => {
    if (!root.isConnected) return;
    if (!cometStatus().busy) { setComets(list); ui.animator = null; if (!ui.playing) draw(true); }
    showComets();
  });
  return {
    showFaint, showOpenNGC, changeOpenNGC, changeFaintCatalog, changeMoonDetail, showSatellites, stopSatellites, showComets,
    stopComets,
  };
}

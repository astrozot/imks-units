// The "Where am I" panel: your coordinates to read out, copy, share or send by
// SMS, the emergency number, and what is around. Opened from your position on
// the map, from the top bar when the cross is on it, and from Options. While
// open it keeps asking for the position, also with the location button off.
import { formatCoordinates } from './coordinates.js';
import { positionMessage, plainCoordinates, dialNumber, smsLink, nearestPlace, nextSun, OLD_FIX, UNCERTAIN } from './here.js';
import { onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const APPLE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const node = (tag, text, className) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; };
const setText = (el, text) => { if (el.dataset.said !== text) { el.dataset.said = text; el.textContent = text; } };

export function whereAmI({ notice, remember, remembered, openSheet, showPoint, elevationAt, formatDistance, names, trailAt, reveal }) {
  let fix = remembered('last-position', null), kept = 0, watch = null, ticking = null, failure = null;
  if (!Number.isFinite(fix?.lat) || !Number.isFinite(fix?.lon) || !Number.isFinite(fix?.time)) fix = null;
  let ground = { key: '', value: null }, revealing = false, near = null;
  let people = remembered('sms-contacts', []);
  if (!Array.isArray(people)) people = [];
  people = people.filter(p => dialNumber(p?.number || ''));
  const isOpen = () => !$('here-sheet').hidden;

  // Every fix Terra gets comes here; the last one stays on the device, once a
  // minute, for when there is none.
  function located({ coords, timestamp }) {
    const now = Date.now();
    fix = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, altitude: coords.altitude, time: Math.min(timestamp || now, now) };
    failure = null;
    if (now - kept > 60000) { kept = now; remember('last-position', fix); }
    if (!isOpen()) return;
    if (revealing) { revealing = false; setTimeout(() => { if (isOpen()) reveal([fix.lat, fix.lon]); }, 60); }
    draw();
  }
  function findGround() {
    const { lat, lon } = fix, key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    if (ground.key === key) return;
    // (Asked again every ten metres or so.)
    ground = { key, value: null };
    elevationAt(lat, lon).then(value => { if (ground.key === key && Number.isFinite(value)) { ground.value = value; if (isOpen()) draw(); } }).catch(() => {});
  }
  const chosen = () => people.filter(p => p.on !== false).map(p => dialNumber(p.number));
  const message = () => positionMessage(fix, { elevation: ground.value });

  function draw() {
    const now = Date.now(), old = fix && now - fix.time > OLD_FIX;
    for (const id of ['here-copy', 'here-share']) $(id).disabled = !fix;
    const sms = $('here-sms');
    sms.setAttribute('aria-disabled', String(!fix));
    if (!fix) {
      sms.removeAttribute('href');
      setText($('here-place'), '–'); setText($('here-dms'), '');
      setText($('here-state'), failure || 'Finding your position…'); $('here-state').classList.toggle('warn', !!failure);
      $('here-rows').replaceChildren(); delete $('here-rows').dataset.said;
      return;
    }
    findGround();
    const place = [fix.lat, fix.lon], minutes = Math.floor((now - fix.time) / 60000);
    setText($('here-place'), plainCoordinates(place)); setText($('here-dms'), formatCoordinates(place));
    const age = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : minutes < 2880 ? `${Math.floor(minutes / 60)} h ago` : `${Math.floor(minutes / 1440)} days ago`;
    const uncertain = fix.accuracy > UNCERTAIN;
    const state = [old ? 'Last known position' : null, Number.isFinite(fix.accuracy) ? `± ${formatDistance(Math.max(1, fix.accuracy))}` : null, age, old && failure ? failure : uncertain ? 'uncertain: wait under open sky' : null];
    setText($('here-state'), state.filter(Boolean).join(' · ')); $('here-state').classList.toggle('warn', !!(old || uncertain));
    sms.href = smsLink(chosen(), message(), { apple: APPLE });

    const rows = [];
    if (ground.value !== null) rows.push(['Elevation', `≈ ${Math.round(ground.value).toLocaleString()} m (terrain model)`]);
    else if (Number.isFinite(fix.altitude)) rows.push(['Elevation', `≈ ${Math.round(fix.altitude).toLocaleString()} m (GPS, rough)`]);
    near = nearestPlace(place, names());
    if (near) rows.push(['Nearest place', `${formatDistance(near.away)} to the ${near.direction}`, near.place.name]);
    const trail = trailAt(place);
    if (trail) rows.push(['Hiking routes', trail]);
    const sun = nextSun(now, ...place);
    if (sun) rows.push([sun.set ? 'Sunset' : 'Sunrise', `${sun.clock} · on a flat horizon`]);
    // (Redrawn only when changed: a button under a finger stays.)
    const list = $('here-rows'), said = JSON.stringify(rows);
    if (list.dataset.said === said) return;
    list.dataset.said = said; list.replaceChildren();
    for (const [name, value, link] of rows) {
      const dd = node('dd');
      if (link) {
        const b = node('button', link, 'here-near'); b.type = 'button'; b.translate = false;
        b.onclick = () => { if (near) { const p = near.place; showPoint({ lat: p.lat, lon: p.lon, title: p.name, kind: p.kindLabel, elevation: p.elevation, placeId: p.placeId }); } };
        dd.append(b, node('span', value));
      } else dd.textContent = value;
      list.append(node('dt', name), dd);
    }
  }

  // Who gets the SMS: kept on this device, each ticked or not. The same list is
  // in this panel ("here") and in Options ("sos"), to fill it in beforehand.
  const LISTS = ['here', 'sos'];
  function drawPeople() {
    for (const list of LISTS) drawList($(`${list}-people`));
    $('here-nobody').hidden = people.length > 0;
    $('sos-count').textContent = people.length || '';
  }
  function drawList(list) {
    list.replaceChildren(...people.map(person => {
      const li = node('li'), label = node('label'), tick = node('input'), remove = node('button', '×');
      tick.type = 'checkbox'; tick.checked = person.on !== false;
      tick.onchange = () => { person.on = tick.checked; keepPeople(); for (const other of LISTS) if ($(`${other}-people`) !== list) drawList($(`${other}-people`)); };
      const text = node('span', person.name || person.number); text.translate = false;
      if (person.name) text.append(node('small', person.number));
      remove.type = 'button'; remove.setAttribute('aria-label', 'Remove this contact'); remove.title = 'Remove this contact';
      remove.onclick = () => {
        const before = people; people = people.filter(p => p !== person); keepPeople(); drawPeople();
        notice('Contact removed.', { label: 'Undo', run: () => { people = before; keepPeople(); drawPeople(); notice(''); } });
      };
      label.append(tick, text); li.append(label, remove); return li;
    }));
  }
  function keepPeople() { remember('sms-contacts', people); if (isOpen()) draw(); }
  function addPerson(name, number) {
    const dial = dialNumber(number);
    if (!dial) return false;
    if (!people.some(p => dialNumber(p.number) === dial)) people = [...people, { name: name.trim(), number: number.trim() }];
    keepPeople(); drawPeople(); return true;
  }
  const showForm = (list, on) => { $(`${list}-form`).hidden = !on; $(`${list}-add`).hidden = on; };
  for (const list of LISTS) {
    $(`${list}-add`).onclick = async () => {
      // Chrome on Android can pick from the phone's own contacts.
      if (navigator.contacts?.select) {
        try {
          const picked = await navigator.contacts.select(['name', 'tel'], { multiple: true });
          for (const { name, tel } of picked) if (tel?.[0]) addPerson(name?.[0] || '', tel[0]);
          return;
        } catch { /* typed instead */ }
      }
      showForm(list, true); $(`${list}-name`).focus();
    };
    $(`${list}-cancel`).onclick = () => { $(`${list}-form`).reset(); showForm(list, false); };
    $(`${list}-form`).onsubmit = event => {
      event.preventDefault();
      if (!addPerson($(`${list}-name`).value, $(`${list}-number`).value)) { notice('This is not a phone number.'); $(`${list}-number`).focus(); return; }
      $(`${list}-form`).reset(); showForm(list, false);
    };
  }
  drawPeople();

  $('here-copy').onclick = async () => {
    const text = plainCoordinates([fix.lat, fix.lon]);
    try { await navigator.clipboard.writeText(text); notice('Coordinates copied.'); } catch { notice(text); }
  };
  $('here-share').hidden = !navigator.share;
  $('here-share').onclick = () => navigator.share({ text: message() }).catch(() => {});
  onLanguageChange(() => { if (isOpen()) draw(); });

  return {
    located,
    open: () => openSheet('here-sheet'),
    // Called by openSheet, for this sheet and for any other (or none).
    opened() {
      if (watch !== null || ticking) return;
      revealing = true; failure = null; showForm('here', false); drawPeople(); draw();
      $('here-sheet').querySelector('.sheet-body').scrollTop = 0;
      ticking = setInterval(draw, 10000);
      if (!navigator.geolocation) { failure = 'Your position is unavailable right now.'; draw(); return; }
      watch = navigator.geolocation.watchPosition(located, error => {
        failure = error.code === 1 ? 'Location permission was denied.' : 'Your position is unavailable right now.';
        draw();
      }, { enableHighAccuracy: true, timeout: 20000 });
    },
    closed() {
      if (watch !== null) navigator.geolocation.clearWatch(watch);
      clearInterval(ticking); watch = ticking = null;
    },
  };
}

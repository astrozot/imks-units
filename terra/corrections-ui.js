// Your corrections: the form in the place sheet, what you noted shown there,
// their badges on the map, and the "My corrections" sheet (list, passing one
// on to OpenStreetMap by hand, export and import). See corrections.js.
import { STATES, MISSING, GRADES, stateLabel, subjectOf, cleanWebsite, isStale, normalizeCorrection, sameCorrection, correctionStore, correctionItems, correctionsFile, readCorrections, correctionsGeoJSON, problemsAlong, suggestion } from './corrections.js';
import { formatPhone, isHut } from './contacts.js';
import { t, getLocale, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const KEY = 'terra:corrections';
const el = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };
const btn = (text, run, className) => { const b = el('button', text, className); b.type = 'button'; b.onclick = run; return b; };
const day = at => new Date(at).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const written = dial => formatPhone({ text: dial, dial });
const host = url => { const u = new URL(url); return u.hostname.replace(/^www\./, '') + (u.pathname === '/' ? '' : u.pathname); };

const monthName = m => new Date(2000, m - 1, 15).toLocaleDateString(getLocale(), { month: 'long' });
const HUT = { staffed: ['staff', 'staffed', 'Staffed'], unstaffed: ['staff', 'unstaffed', 'Unstaffed'], winter: ['winter', 'yes', 'Winter room'], nowinter: ['winter', 'no', 'No winter room'] };
// `phones`: phoneEdits (contacts.js). `refreshPoint()` draws the open place again.
export function correctionsUI({ notice, phones, openSheet, showPoint, refreshPoint, onAvoided = () => {}, onChanged = () => {} }) {
  const store = correctionStore({
    load: () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return []; } },
    save: list => {
      try { localStorage.setItem(KEY, JSON.stringify(list)); }
      catch { throw new Error('This browser refused to store the correction (storage full or disabled).'); }
      navigator.storage?.persist?.();
    },
  });
  let map = null, point = null, state = null, hut = {}, prefilled = '', before = null;
  const attempt = run => { try { run(); return true; } catch (error) { notice(error.message); return false; } };
  const avoided = () => store.all().filter(c => c.avoid).map(c => [c.lon, c.lat]);
  let lastAvoided = JSON.stringify(avoided());
  const refresh = () => {
    const now = JSON.stringify(avoided()); if (now !== lastAvoided) { lastAvoided = now; onAvoided(); } else onChanged();
    map?.getSource('corrections')?.setData(correctionsGeoJSON(store.all()));
    if (!$('corrections-sheet').hidden) renderList();
  };
  function attach(m) {
    map = m;
    map.addSource('corrections', { type: 'geojson', data: correctionsGeoJSON(store.all()) });
    const layout = { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true };
    map.addLayer({ id: 'place-corrections', type: 'symbol', source: 'corrections', minzoom: 12, filter: ['!', ['get', 'own']], layout: { ...layout, 'icon-offset': [9, -9] } });
    map.addLayer({ id: 'own-corrections', type: 'symbol', source: 'corrections', minzoom: 10, filter: ['get', 'own'], layout });
  }

  // --- Place sheet ----------------------------------------------------------------
  // `context`: { lat, lon, name (the map's), kind, subclass, staffed } of the
  // shown point; `group`: what named feature it is (contacts.js); `bare`: there
  // is nothing mapped; `id`: a correction to show, whatever is there.
  function show(context) {
    leave();
    const known = context.id && store.all().find(c => c.id === context.id);
    const subject = known?.subject || subjectOf(context.subclass, context.kind) || (context.group && context.name ? 'name' : context.bare ? 'missing' : null);
    const record = known || (subject && store.near({ ...context, subject }));
    point = { ...context, subject, record, website: undefined, osm: null };
    $('point-correct').hidden = !subject;
    $('point-correct').querySelector('span').textContent = record ? 'Edit your correction' : { trail: 'Note a problem here', missing: 'Missing on the map?', name: 'Correct this name' }[subject] || 'Correct this place';
    if (record?.newName && !context.saved) { $('point-title').textContent = record.newName; $('point-title').translate = false; }
    const box = $('point-correction'); box.replaceChildren(); const rows = record ? changes(record).filter(([label]) => label !== 'Website') : [];
    box.hidden = !record || !(record.state || record.comment || rows.length);
    if (box.hidden) return;
    if (record.state) { const b = el('b', stateLabel(record)); b.translate = record.state !== 'other'; box.append(b); }
    box.append(el('small', `Noted by you on ${day(record.at)}`));
    box.append(...rows.map(row => change(...row)));
    if (record.comment) { const p = el('p', record.comment); p.translate = false; box.append(p); }
    if (isStale(record)) {
      const ask = el('div', undefined, 'still'); 
      ask.append(el('span', 'Still true?'), btn('Yes', () => { if (attempt(() => store.confirm(record.id))) { refresh(); refreshPoint(); } }), btn('No, remove it', () => removeItem({ record, phones: null })));
      box.append(ask);
    }
  }
  // What the panel has found since: the mapped website (null: none) and OpenStreetMap's object.
  function found({ website, osm }) { if (point) { point.website = website || null; point.osm = osm || null; } }

  function openForm() {
    const { subject, record } = point;
    before = record || null;
    state = record?.state || null;
    prefilled = record && record.website !== null ? record.website : point.website || '';
    $('correct-website').value = prefilled; $('correct-website').closest('label').hidden = !(subject === 'place' && point.staffed);
    $('correct-phones').hidden = !point.staffed;
    $('correct-comment').value = record?.comment || '';
    $('correct-comment').placeholder = subject === 'trail' ? 'What is wrong, and where exactly…' : 'Anything to add…';
    $('correct-legend').textContent = { place: 'Is it closed?', water: 'The water', trail: 'The problem', missing: 'What is missing?' }[subject] || '';
    $('correct-states').replaceChildren(...STATES[subject].map(([key, label]) => {
      const b = btn(label, () => { state = state === key ? null : key; drawStates(); if (state === 'other') $('correct-problem').focus(); }); b.dataset.state = key; return b;
    }));
    $('correct-states').closest('fieldset').hidden = !STATES[subject].length;
    const type = `${point.subclass || ''} ${point.kind || ''}`, isAHut = subject === 'place' && isHut(type) && /hut|bivouac/i.test(type), field = (id, on) => { $(id).closest('label, fieldset').hidden = !on; };
    field('correct-name', subject !== 'trail'); $('correct-name').value = record?.newName || point.name || '';
    field('correct-hut', isAHut); hut = { staff: record?.staff || null, winter: record?.winter || null };
    $('correct-hut').replaceChildren(...Object.entries(HUT).map(([key, [what, value, label]]) => {
      const b = btn(label, () => { hut[what] = hut[what] === value ? null : value; drawStates(); }); b.dataset.hut = key; return b;
    }));
    field('correct-from', isAHut);
    for (const [i, id] of ['correct-from', 'correct-to'].entries()) {
      $(id).replaceChildren(new Option('–', ''), ...Array.from({ length: 12 }, (_, m) => new Option(monthName(m + 1), m + 1)));
      $(id).translate = false; $(id).value = record?.season?.[i] || '';
    }
    field('correct-avoid', subject === 'trail'); $('correct-avoid').checked = !!record?.avoid;
    field('correct-number', subject === 'trail'); $('correct-number').value = record?.number || '';
    field('correct-grade', subject === 'trail'); $('correct-grade').replaceChildren(new Option('–', ''), ...GRADES.map(g => new Option(g, g))); $('correct-grade').value = record?.grade || '';
    $('correct-problem').value = record?.problem || '';
    drawStates();
    $('point-sheet').classList.add('editing', 'correcting'); $('correct-form').hidden = false;
  }
  const drawStates = () => {
    $('correct-problem').closest('label').hidden = state !== 'other';
    for (const b of $('correct-hut').children) { const [what, value] = HUT[b.dataset.hut]; b.setAttribute('aria-pressed', String(hut[what] === value)); }
    for (const b of $('correct-states').children) b.setAttribute('aria-pressed', String(b.dataset.state === state));
  };
  function closeForm() { $('correct-form').hidden = true; $('point-sheet').classList.remove('editing', 'correcting'); }
  $('point-correct').onclick = openForm;
  // The form as a record; `wrong`: what cannot be saved as typed (then as before).
  function readForm() {
    const old = point.record, typed = $('correct-website').value.trim(), mapped = point.website ?? old?.mappedWebsite ?? null, wrong = [];
    let website = old?.website ?? null;
    if (typed !== prefilled) {
      const clean = typed && cleanWebsite(typed);
      if (clean === null) wrong.push(['correct-website', 'This is not a web address.', 'The web address was not valid and was left out.']);
      else website = clean === (mapped || '') ? null : clean;
    }
    let season = ['correct-from', 'correct-to'].map(id => +$(id).value);
    if (!season[0] !== !season[1]) { wrong.push([season[0] ? 'correct-to' : 'correct-from', 'Choose both months.', 'The opening months were left out: both are needed.']); season = old?.season; }
    let says = { state, problem: $('correct-problem').value.trim() };
    if (state === 'other' && !says.problem) { wrong.push(['correct-problem', 'Describe the problem first.', '']); says = { state: old?.state, problem: old?.problem }; }
    const newName = $('correct-name').value.trim();
    // (A spot newly avoided is where you tapped the trail now, not where an older note was.)
    const avoid = $('correct-avoid').checked, spot = old && !(avoid && !old.avoid && !point.id) ? old : point;
    return { wrong, record: { ...old, ...says, avoid, newName: newName === (point.name || '') ? null : newName, season, ...hut, number: $('correct-number').value, grade: $('correct-grade').value,
      lat: spot.lat, lon: spot.lon, name: point.name || old?.name, kind: point.subject === 'missing' ? MISSING : point.kind, subclass: point.subclass, subject: point.subject,
      website, mappedWebsite: mapped, comment: $('correct-comment').value, osm: point.osm || old?.osm, at: undefined } };
  }
  // Saves what the form says, if it says something new. False: it could not be stored.
  function keepForm() {
    const old = point.record, { record, wrong } = readForm(), next = normalizeCorrection(record);
    if (!sameCorrection(old, next)) {
      if (!attempt(() => { point.record = store.put(record); })) return { stored: false, wrong };
      refresh();
    }
    return { stored: true, wrong };
  }
  // The form is saved however it is left: Done, the sheet closed, another place
  // tapped. One Undo takes back all that was changed in it.
  function leave() {
    if ($('correct-form').hidden || !point) return;
    const { stored, wrong } = keepForm(), old = before, saved = point.record;
    closeForm();
    if (!stored) return;
    const changed = !sameCorrection(old, saved), said = [changed ? (saved ? 'Correction saved on this device.' : 'Correction removed.') : '', ...wrong.map(w => w[2])].filter(Boolean).map(text => t(text)).join(' ');
    if (!said) return;
    notice(said, changed ? { label: 'Undo', run: () => { if (attempt(() => { if (saved) store.remove(saved.id); if (old) store.put(old); })) { refresh(); refreshPoint(); } } } : undefined);
  }
  $('correct-form').onsubmit = event => {
    event.preventDefault();
    const [wrong] = readForm().wrong;
    if (wrong) { notice(wrong[1]); $(wrong[0]).focus(); return; }
    leave(); refreshPoint();
  };
  // The phone may end the app once it is in the background.
  document.addEventListener('visibilitychange', () => { if (document.hidden && point && !$('correct-form').hidden) keepForm(); });

  // The problems the planned route passes (route.js): fills `list`; `lines` null: none.
  function alongRoute(list, lines) {
    const found = lines ? problemsAlong(lines, store.all()) : [];
    list.hidden = !found.length;
    list.replaceChildren(...found.map(({ record, at }) => {
      const li = el('li'), text = el('span'), title = el('b'), what = el('span', record.state ? stateLabel(record) : record.comment || 'A spot you avoid');
      what.translate = record.state ? record.state !== 'other' : !record.comment;
      if (record.subject !== 'trail') { const name = el('span', record.newName || record.name || record.kind); name.translate = !(record.newName || record.name); title.append(name, ' · '); }
      title.append(what);
      const where = at.map(m => (m / 1000).toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })).join(', ');
      text.append(title, el('small', `At ${where} km, noted ${day(record.at)}`));
      const open = btn(undefined, () => { map?.jumpTo({ center: [record.lon, record.lat], zoom: Math.max(map.getZoom(), 15) }); showPoint(pointOf(record)); });
      open.append(text); li.append(open); return li;
    }));
  }

  // --- My corrections sheet ---------------------------------------------------------
  function removeItem({ record, phones: numbers }) {
    if (!attempt(() => { if (record) store.remove(record.id); if (numbers) phones.drop(numbers); })) return;
    refresh(); refreshPoint();
    notice('Correction removed.', { label: 'Undo', run: () => { if (attempt(() => { if (record) store.put(record); if (numbers) phones.merge([numbers]); })) { refresh(); refreshPoint(); } } });
  }
  // What a record changes, besides its state, website and comment: [label, value, before].
  function changes(r) {
    return [
      r.newName && ['Name', r.newName, r.name],
      r.season && ['Open', r.season.map(monthName).join(' – ')],
      ...Object.values(HUT).filter(([what, value]) => r[what] === value).map(([, , label]) => [label, '']),
      r.avoid && ['Routes keep off here', ''],
      r.number && ['Trail number', r.number], r.grade && ['Difficulty', r.grade],
      r.website !== null && ['Website', r.website && host(r.website), r.mappedWebsite && host(r.mappedWebsite)],
    ].filter(Boolean);
  }
  // One line of what was changed: a label, and what was typed or mapped (never translated).
  const change = (label, value, before) => {
    const row = el('div', undefined, 'fix-change'); row.append(el('span', label));
    const said = el('span'); said.translate = false;
    if (before) said.append(el('del', before), value ? ' → ' : '');
    if (value) said.append(value);
    row.append(said); return row;
  };
  // What showPoint() needs for a record.
  const pointOf = c => c.subject === 'missing' ? { lat: c.lat, lon: c.lon, title: MISSING, kind: MISSING, correction: c.id }
    : { lat: c.lat, lon: c.lon, title: c.name || c.kind || 'Selected place', kind: c.kind, subclass: c.subclass, correction: c.id };
  function renderList() {
    const items = correctionItems(store.all(), phones.entries()), list = $('corrections-list'); list.replaceChildren();
    for (const item of items) {
      const { record } = item, li = el('li'), open = btn(undefined, () => {
        map?.jumpTo({ center: [item.lon, item.lat], zoom: Math.max(map.getZoom(), 15) });
        showPoint(record ? pointOf(record) : { lat: item.lat, lon: item.lon, title: item.name || item.kind || 'Selected place', kind: item.kind, subclass: item.subclass });
      }, 'fix-open');
      const name = el('b', record?.subject === 'missing' ? record.newName || MISSING : item.name || item.kind || 'Selected place'); name.translate = !(item.name || record?.newName);
      open.append(name, el('small', [item.name ? item.kind : '', item.at ? day(item.at) : ''].filter(Boolean).join(' · ')));
      li.append(open);
      if (record?.state) { const row = change(stateLabel(record), ''); row.translate = record.state !== 'other'; li.append(row); }
      if (record) li.append(...changes(record).map(row => change(...row)));
      if (item.phones) {
        for (const n of item.phones.added) li.append(change('Phone added', written(n.dial)));
        for (const d of item.phones.confirmed) if (!item.phones.added.some(n => n.dial === d)) li.append(change('Phone confirmed', written(d)));
        for (const d of item.phones.deleted) li.append(change('Phone deleted', '', written(d)));
      }
      if (record?.comment) { const p = el('p', record.comment); p.translate = false; li.append(p); }
      const link = suggestion(item, { t, formatPhone: written }), actions = el('div', undefined, 'fix-actions');
      if (link) {
        const a = el('a', link.type === 'note' ? 'Add a note on OpenStreetMap' : 'Edit on OpenStreetMap');
        a.href = link.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        // (Started before the new page takes the focus, which the clipboard needs.)
        a.onclick = () => { if (link.text) navigator.clipboard?.writeText(link.text).then(() => notice('Copied: paste it on the OpenStreetMap page.'), () => notice('Could not copy: write it there by hand.')); };
        actions.append(a);
      } else actions.append(el('small', record?.state === 'dry' ? 'For you only: water may be back tomorrow.' : record?.avoid ? 'For your routes only.' : 'OpenStreetMap already has this.'));
      actions.append(btn('Remove', () => removeItem(item)));
      li.append(actions); list.append(li);
    }
    $('corrections-empty').hidden = !!items.length; $('corrections-send').hidden = !items.length;
    $('corrections-export').disabled = !items.length;
  }
  $('open-corrections').onclick = () => { openSheet('corrections-sheet'); $('corrections-sheet').querySelector('.sheet-body').scrollTop = 0; };
  $('corrections-export').onclick = async () => {
    const file = new File([correctionsFile(store.all(), phones.entries(), { t, formatPhone: written })], `terra-corrections-${new Date().toISOString().slice(0, 10)}.geojson`, { type: 'application/geo+json' });
    if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ files: [file], title: 'Terra corrections' }); return; } catch (error) { if (error.name === 'AbortError') return; } }
    const url = URL.createObjectURL(file), a = el('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  $('corrections-import').onclick = () => $('corrections-file').click();
  $('corrections-file').onchange = async () => {
    const [file] = $('corrections-file').files; $('corrections-file').value = '';
    if (!file) return;
    try {
      const read = readCorrections(await file.text()), added = store.merge(read.corrections) + phones.merge(read.phones);
      refresh(); notice(added ? `Corrections imported: ${added}.` : 'Nothing new in this file.');
    } catch (error) { notice(t(`${file.name}: ${t(error.message)}`)); }
  };
  onLanguageChange(() => { if (!$('corrections-sheet').hidden) renderList(); });

  return {
    attach, show, leave, found, opened: renderList,
    // Where planned routes must not pass: [[lon, lat], …].
    avoided, alongRoute,
    // Your website for the shown place: null when not corrected, '' when the mapped one is wrong.
    website: () => point?.record?.website ?? null,
    // The options for showPoint() of the correction tapped on the map.
    point: id => { const c = store.all().find(r => r.id === id); return c ? pointOf(c) : null; },
  };
}

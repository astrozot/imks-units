// Your corrections: the form in the place sheet, what you noted shown there,
// their badges on the map, and the "My corrections" sheet (list, passing one
// on to OpenStreetMap by hand, export and import). See corrections.js.
import { STATES, stateLabel, subjectOf, cleanWebsite, isStale, correctionStore, correctionItems, correctionsFile, readCorrections, correctionsGeoJSON, phoneChanges, suggestion } from './corrections.js';
import { formatPhone } from './contacts.js';
import { t, getLocale, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const KEY = 'terra:corrections';
const el = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };
const btn = (text, run, className) => { const b = el('button', text, className); b.type = 'button'; b.onclick = run; return b; };
const day = at => new Date(at).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const written = dial => formatPhone({ text: dial, dial });
const host = url => { const u = new URL(url); return u.hostname.replace(/^www\./, '') + (u.pathname === '/' ? '' : u.pathname); };

// `phones`: phoneEdits (contacts.js). `refreshPoint()` draws the open place again.
export function correctionsUI({ notice, phones, openSheet, showPoint, refreshPoint }) {
  const store = correctionStore({
    load: () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return []; } },
    save: list => {
      try { localStorage.setItem(KEY, JSON.stringify(list)); }
      catch { throw new Error('This browser refused to store the correction (storage full or disabled).'); }
      navigator.storage?.persist?.();
    },
  });
  let map = null, point = null, state = null, prefilled = '';
  const attempt = run => { try { run(); return true; } catch (error) { notice(error.message); return false; } };
  const refresh = () => {
    map?.getSource('corrections')?.setData(correctionsGeoJSON(store.all()));
    if (!$('corrections-sheet').hidden) renderList();
  };
  function attach(m) {
    map = m;
    map.addSource('corrections', { type: 'geojson', data: correctionsGeoJSON(store.all()) });
    const layout = { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true };
    map.addLayer({ id: 'place-corrections', type: 'symbol', source: 'corrections', minzoom: 12, filter: ['!', ['get', 'trail']], layout: { ...layout, 'icon-offset': [9, -9] } });
    map.addLayer({ id: 'trail-corrections', type: 'symbol', source: 'corrections', minzoom: 10, filter: ['get', 'trail'], layout });
  }

  // --- Place sheet ----------------------------------------------------------------
  // `context`: { lat, lon, name (the map's), kind, subclass } of the shown point.
  function show(context) {
    closeForm();
    const subject = subjectOf(context.subclass, context.kind), record = subject && store.near({ ...context, subject });
    point = { ...context, subject, record, website: undefined, osm: null };
    $('point-correct').hidden = !subject;
    $('point-correct').querySelector('span').textContent = record ? 'Edit your correction' : subject === 'trail' ? 'Note a problem here' : 'Correct this place';
    const box = $('point-correction'); box.replaceChildren(); box.hidden = !record || !(record.state || record.comment);
    if (box.hidden) return;
    if (record.state) box.append(el('b', stateLabel(record)));
    box.append(el('small', `Noted by you on ${day(record.at)}`));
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
    state = record?.state || null;
    prefilled = record && record.website !== null ? record.website : point.website || '';
    $('correct-website').value = prefilled; $('correct-website').closest('label').hidden = !(subject === 'place' && point.staffed);
    $('correct-phones').hidden = !point.staffed;
    $('correct-comment').value = record?.comment || '';
    $('correct-comment').placeholder = subject === 'trail' ? 'What is wrong, and where exactly…' : 'Anything to add…';
    $('correct-legend').textContent = { place: 'Is it closed?', water: 'The water', trail: 'The problem' }[subject];
    $('correct-states').replaceChildren(...STATES[subject].map(([key, label]) => {
      const b = btn(label, () => { state = state === key ? null : key; drawStates(); }); b.dataset.state = key; return b;
    }));
    drawStates();
    $('point-sheet').classList.add('editing'); $('correct-form').hidden = false;
  }
  const drawStates = () => { for (const b of $('correct-states').children) b.setAttribute('aria-pressed', String(b.dataset.state === state)); };
  function closeForm() { $('correct-form').hidden = true; $('point-sheet').classList.remove('editing'); }
  $('point-correct').onclick = openForm;
  $('correct-cancel').onclick = closeForm;
  $('correct-form').onsubmit = event => {
    event.preventDefault();
    const old = point.record, typed = $('correct-website').value.trim(), mapped = point.website ?? old?.mappedWebsite ?? null;
    let website = old?.website ?? null;
    if (typed !== prefilled) {
      website = typed && cleanWebsite(typed);
      if (website === null) { notice('This is not a web address.'); return; }
      if (website === (mapped || '')) website = null;
    }
    const record = { ...old, lat: old?.lat ?? point.lat, lon: old?.lon ?? point.lon, name: point.name || old?.name, kind: point.kind, subclass: point.subclass, subject: point.subject,
      state, website, mappedWebsite: mapped, comment: $('correct-comment').value, osm: point.osm || old?.osm, at: undefined };
    let saved;
    if (!attempt(() => { saved = store.put(record); })) return;
    refresh(); refreshPoint();
    if (!saved && !old) return;
    notice(saved ? 'Correction saved on this device.' : 'Correction removed.', { label: 'Undo', run: () => { if (attempt(() => { if (saved) store.remove(saved.id); if (old) store.put(old); })) { refresh(); refreshPoint(); } } });
  };

  // --- My corrections sheet ---------------------------------------------------------
  function removeItem({ record, phones: numbers }) {
    if (!attempt(() => { if (record) store.remove(record.id); if (numbers) phones.drop(numbers); })) return;
    refresh(); refreshPoint();
    notice('Correction removed.', { label: 'Undo', run: () => { if (attempt(() => { if (record) store.put(record); if (numbers) phones.merge([numbers]); })) { refresh(); refreshPoint(); } } });
  }
  // One line of what was changed: a label, and what was typed or mapped (never translated).
  const change = (label, value, before) => {
    const row = el('div', undefined, 'fix-change'); row.append(el('span', label));
    const said = el('span'); said.translate = false;
    if (before) said.append(el('del', before), value ? ' → ' : '');
    if (value) said.append(value);
    row.append(said); return row;
  };
  function renderList() {
    const items = correctionItems(store.all(), phones.entries()), list = $('corrections-list'); list.replaceChildren();
    for (const item of items) {
      const { record } = item, li = el('li'), open = btn(undefined, () => {
        map?.jumpTo({ center: [item.lon, item.lat], zoom: Math.max(map.getZoom(), 15) });
        showPoint({ lat: item.lat, lon: item.lon, title: item.name || item.kind || 'Selected place', kind: item.kind, subclass: item.subclass });
      }, 'fix-open');
      const name = el('b', item.name || item.kind || 'Selected place'); name.translate = !item.name;
      open.append(name, el('small', [item.name ? item.kind : '', item.at ? day(item.at) : ''].filter(Boolean).join(' · ')));
      li.append(open);
      if (record?.state) li.append(change(stateLabel(record), ''));
      if (record && record.website !== null) li.append(change('Website', record.website && host(record.website), record.mappedWebsite && host(record.mappedWebsite)));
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
      } else actions.append(el('small', record?.state === 'dry' ? 'For you only: water may be back tomorrow.' : 'OpenStreetMap already has this.'));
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
    attach, show, found, opened: renderList,
    // Your website for the shown place: null when not corrected, '' when the mapped one is wrong.
    website: () => point?.record?.website ?? null,
    get: id => store.all().find(c => c.id === id) || null,
  };
}

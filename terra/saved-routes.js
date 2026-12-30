// "Saved routes" in the route sheet: the routes and tracks kept with Save
// (route-store.js), newest first. Tap one to open it in place of what is
// shown (Undo brings that back when it was not saved); Remove takes two taps.
// "Show saved routes on the map" draws them all (my-map.js).
import { loadRoutes, loadRoute, removeRoute, saveRoute, summaryText } from './route-store.js';
import { formatDuration } from './route-profile.js';
import { t, getLocale, onLanguageChange } from '../js/i18n.js';

const $ = id => document.getElementById(id);
const TRASH = '<svg aria-hidden="true"><use href="#i-trash"/></svg>';
const km = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e4 ? 2 : 1)} km`;
const dayName = t => new Date(t).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
// (Each part translated: a mode, figures.)
const summary = r => summaryText(r, { km, duration: formatDuration }).split(' · ').map(part => t(part)).join(' · ');

export function savedRoutes({ notice, remember, remembered, planner, mine }) {
  let list = [], run = 0;
  const box = $('route-saved');
  box.open = remembered('route-saved-open', false) === true;
  box.addEventListener('toggle', () => { remember('route-saved-open', box.open); if (box.open) requestAnimationFrame(() => box.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); });
  let onMap = remembered('routes-on-map', false) === true;
  $('route-saved-map').checked = onMap;
  $('route-saved-map').onchange = event => { onMap = event.target.checked; remember('routes-on-map', onMap); mine?.show('route', onMap); };
  mine?.show('route', onMap);

  async function refresh() {
    const current = ++run, all = await loadRoutes().catch(() => null);
    if (current !== run) return;
    if (!all) { $('route-saved-empty').textContent = 'Saved routes cannot be read in this browser.'; return; }
    list = all.sort((a, b) => (b.updated ?? b.created ?? 0) - (a.updated ?? a.created ?? 0));
    draw();
    // (Drawn on the map's canvas: translated here.)
    mine?.set('route', list.map(r => ({ id: r.id, name: r.name || t('Unnamed route'), detail: summary(r), lines: r.lines })));
  }
  function draw() {
    const shown = planner.savedId();
    $('route-saved-count').textContent = list.length ? `(${list.length})` : '';
    $('route-saved-empty').textContent = list.length ? '' : 'No saved routes yet. Plan a route or import a track, then Save it.';
    $('route-saved-list').replaceChildren(...list.map(r => {
      const li = document.createElement('li'), row = document.createElement('button');
      row.type = 'button'; row.className = 'log-trip';
      row.innerHTML = '<b></b><small></small>';
      // (A route's name is yours, kept as it is; the rest is translated here.)
      row.firstChild.translate = false;
      row.firstChild.textContent = `${r.name || t('Unnamed route')}${r.id === shown ? ` · ${t('shown')}` : ''}`;
      row.lastChild.textContent = `${summary(r)}${r.track ? ` · ${t('track')}` : ''} · ${dayName(r.updated ?? r.created)}`;
      row.title = 'Open this route';
      if (r.id === shown) row.setAttribute('aria-current', 'true');
      row.onclick = () => open(r);
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'log-remove log-icon'; remove.innerHTML = TRASH; remove.title = 'Remove';
      remove.setAttribute('aria-label', `Remove the saved route ${r.name}`);
      remove.onclick = async () => {
        if (!remove.dataset.armed) { remove.dataset.armed = '1'; remove.textContent = 'Again'; setTimeout(() => { if (remove.isConnected) { delete remove.dataset.armed; remove.innerHTML = TRASH; } }, 3000); return; }
        try { await removeRoute(r.id); } catch (error) { notice(error.message); return; }
        planner.forget(r.id); refresh();
        notice(`“${r.name}” removed.`, { label: 'Undo', run: async () => { try { await saveRoute(r); } catch (error) { notice(error.message); } refresh(); } });
      };
      li.append(row, remove);
      return li;
    }));
  }
  function open(r) {
    const undo = planner.open(r);
    draw();
    notice(`Opened “${r.name}”.`, undo ? { label: 'Undo', run: () => { undo(); draw(); } } : undefined);
  }

  refresh();
  onLanguageChange(() => refresh());
  return {
    refresh,
    // Opens a saved route by id (from the map).
    async open(id) { const r = list.find(x => x.id === id) ?? await loadRoute(id).catch(() => null); if (r) open(r); else notice('This route is no longer saved.'); },
    opened: draw,
  };
}

// The search box of the sky explorer (coelumui.js).
import { searchSky, findObject, esc } from './coelum.js';
import { searchStatus, TYPE_ORDER, SEARCH_ICONS } from './coelumicons.js';
import { observerOrigin } from './astro.js';
import { t as translate } from './i18n.js';
import { findLunarFeature, lunarFeatureTarget } from './lunarfeatures.js';
import { findMarsFeature, marsFeatureTarget } from './marsfeatures.js';
import { terrainAppearance } from './skyterrain.js';
import { TERRAIN_NAME_GROUPS, terrainFeatureGroup } from './terrainfeatures.js';
import { planetMap } from './skyview.js';

export function createSearch(ui) {
  const {
    input, searchableTerrain, layers, revealed, $, results, searchDropdown, searchHint, id, searchKey, pause, setLock, closeMoons,
    select, goTo, findTerrainFeature, stopFlight, applyHorizon, setMode, syncLayers, draw, say, root, clearGuide,
  } = ui;
  // Search: matches as you type; Enter or a tap flies to the object.
  let matches = [], active = -1;
  const updateSearch = () => { matches = searchSky(ui.frame, input.value, 8, searchableTerrain()); active = matches.length ? 0 : -1; showResults(); };
  const resultStatus = (m) => {
    const L = layers[ui.mode], o = !m.key && findObject(ui.frame, m.name);
    let hidden = null;
    if (o) {
      // (first: turning a layer on would not show it)
      if (o.outOfRange) hidden = `Not displayed: orbital elements for ${o.orbitYears}`;
      else if (ui.frame.deep.includes(o) && !L.deep) hidden = 'Not displayed: Deep sky layer is off';
      else if (o.type === 'constellation' && !L.constellations) hidden = 'Not displayed: Constellations layer is off';
      else if (o.bright && !L.comets && !L.minor && o.name !== ui.selected && !revealed.has(o.name)) hidden = 'Not displayed: Bright comets layer is off';
      else if (!o.bright && (o.body === 'minor' || o.body === 'comet') && !L.minor && o.name !== ui.selected && !revealed.has(o.name)) hidden = 'Not displayed: Minor planets layer is off';
      else if (o.body === 'satellite' && !L.satellites && o.name !== ui.selected && !revealed.has(o.name)) hidden = 'Not displayed: Satellites layer is off';
      else if (o.hidden) hidden = 'Not displayed in the current view';
      else if (ui.mode === 'chart' && o.type === 'star' && !o.body && o.mag - (L.starBoost || 0) > L.magnitude) hidden = 'Not displayed: fainter than the magnitude limit';
    }
    return [...searchStatus(observerOrigin(ui.place) === 'topocentric' ? m : { ...m, alt: undefined }), ...(hidden ? [['hidden', hidden]] : [])];
  };
  // Bodies are searched by their name in every language of the interface and
  // shown by the one in use; stars and constellations keep catalogue names.
  const shownName = (m) => m.coordinates || m.key ? m.name : translate(m.name);
  let chosenResult = null;
  const showResults = () => {
    $('.coelum-search-clear').hidden = !input.value;
    results.hidden = searchDropdown.hidden = !matches.length;
    searchHint.hidden = true;
    input.setAttribute('aria-expanded', String(!results.hidden));
    results.innerHTML = matches.map((m, i) => {
      const type = TYPE_ORDER[m.type] || m.type, statuses = resultStatus(m);
      // (a feature's badge repeats its type: said once)
      const name = shownName(m), alias = m.alias && m.alias !== name ? m.alias : null;
      const label = [name, alias, type, ...statuses.map(([, text]) => text).filter((text) => text !== type)].filter(Boolean).join(' · ');
      const symbols = statuses.map(([key, text]) => `<span class="coelum-search-symbol" title="${esc(text)}" data-search-hint="${esc(text)}">${SEARCH_ICONS[key]}</span>`).join('');
      return `<li role="option" id="${id}-r${i}" data-index="${i}" aria-label="${esc(label)}" aria-selected="${i === active}"><span class="coelum-result-dot coelum-type-${m.key?.startsWith('mars:') ? 'mars-feature' : m.key?.startsWith('terrain:') ? 'terrain-feature' : esc(m.type.split(' ').at(-1))}" aria-hidden="true"></span><span class="coelum-result-name">${esc(name)}${alias ? ` <small>${esc(alias)}</small>` : ''}</span><span class="coelum-result-meta" aria-hidden="true">${m.key && !m.key.startsWith('terrain:') ? '' : `<span class="coelum-result-type" title="${esc(type)}">${esc(type)}</span>`}${symbols}</span></li>`;
    }).join('');
    const used = new Set(matches.flatMap((m) => resultStatus(m).map(([symbol]) => symbol)));
    const farSide = matches.some((m) => m.availability === 'far side'), limb = matches.some((m) => m.availability === 'beyond limb');
    const key = [['moon', 'Moon'], ['mars', 'Mars'], ['unlit', 'Unlit'],
      ['far', farSide && limb ? 'Far side / beyond limb' : limb ? 'Beyond limb' : 'Far side'], ['below', 'Below horizon'], ['hidden', 'Not displayed']]
      .filter(([symbol]) => used.has(symbol));
    searchKey.hidden = !key.length;
    searchKey.innerHTML = key.map(([symbol, text]) => `<span>${SEARCH_ICONS[symbol]}${text}</span>`).join('');
    if (active >= 0) input.setAttribute('aria-activedescendant', `${id}-r${active}`); else input.removeAttribute('aria-activedescendant');
  };
  let searchChoice = 0;
  const choose = async (i) => {
    const m = matches[i];
    if (!m) return;
    const ticket = ++searchChoice, feature = m.key && (findLunarFeature(m.key) || findMarsFeature(m.key));
    chosenResult = m; input.value = shownName(m); matches = []; active = -1; showResults();
    input.blur(); pause(); setLock(null);
    if (ui.moons) closeMoons();
    if (m.coordinates) {
      select(null);
      goTo(m, { fit: true, apparent: m.coordinates.system === 'AZ' });
      return;
    }
    const summit = m.key?.startsWith('terrain:') && findTerrainFeature(m.key);
    if (summit) {
      stopFlight(); select(null);
      layers.sky.ground = true; ui.horizon = 'terrain';
      ui.appearance = terrainAppearance({ ...ui.appearance, [TERRAIN_NAME_GROUPS[terrainFeatureGroup(summit)]]: true });
      applyHorizon();
      if (!ui.orient && ui.mode !== 'sky') setMode('sky');
      syncLayers();
      if (ui.orient) {
        select(summit.key); ui.followTarget = summit.key; draw();
        say(`Point the phone toward ${summit.name}. Follow the red arrow; pinch to zoom if needed.`);
        return;
      }
      // The terrain vector already includes terrestrial refraction.
      goTo(summit, { apparent: true, onArrival: () => select(summit.key, { details: true }) });
      return;
    }
    if (ui.orient) {
      // Surface details are much too small for hand-held pointing: guide to
      // their parent disk, without changing the view, zoom or phone calibration.
      const name = feature ? feature.key.startsWith('mars:') ? 'Mars' : 'Moon' : m.name;
      const o = findObject(ui.frame, name);
      if (o) {
        stopFlight(); select(o.name); ui.followTarget = o.name; draw();
        say(`Point the phone toward ${o.name}. Follow the red arrow; pinch to zoom if needed.${feature ? ` Find ${feature.name} on ${o.name}.` : ''}`);
      }
      return;
    }
    if (feature?.key.startsWith('mars:')) {
      if (ui.mode !== 'sky') setMode('sky');
      select(null);
      await planetMap('mars')?.ready;
      if (ticket !== searchChoice || !root.isConnected) return;
      const target = marsFeatureTarget(ui.frame, feature), state = target.marsState, available = state.visible && state.sunlit;
      goTo(available ? target : findObject(ui.frame, 'Mars'), { fit: true, onArrival: () => {
        select(available ? feature.key : 'Mars');
        if (!state.visible) say(`${feature.name} is on the far side of Mars.`);
        else if (!state.sunlit) say(`${feature.name} is not currently illuminated.`);
      } });
    } else if (feature) {
      if (ui.mode !== 'sky') setMode('sky');
      select(null);
      await planetMap('moon')?.ready;
      if (ticket !== searchChoice || !root.isConnected) return;
      const target = lunarFeatureTarget(ui.frame, feature), state = target.lunarState, available = state.visible && state.sunlit;
      goTo(available ? target : findObject(ui.frame, 'Moon'), { fit: true, onArrival: () => {
        select(state.visible ? feature.key : 'Moon', { allowUnlit: state.visible && !state.sunlit });
        if (!state.visible) say(`${feature.name} is currently beyond the Moon's visible limb.`);
        else if (!state.sunlit) say(`${feature.name} is not currently illuminated.`);
      } });
    } else {
      const o = findObject(ui.frame, m.name);
      if (o) { select(o.name); goTo(o, { fit: true }); }
    }
  };
  $('.coelum-search-clear').addEventListener('click', () => {
    clearGuide(); draw();
    ++searchChoice; chosenResult = null; input.value = ''; matches = []; active = -1; showResults(); input.focus();
  });
  input.addEventListener('input', () => { chosenResult = null; updateSearch(); });
  input.addEventListener('focus', () => { if (input.value) updateSearch(); });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) { matches = []; showResults(); } }, 150));
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (matches.length) { active = (active + (ev.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length; showResults(); }
    } else if (ev.key === 'Enter') { ev.preventDefault(); choose(Math.max(0, active)); }
    else if (ev.key === 'Escape' && (input.value || matches.length)) { ev.preventDefault(); ev.stopPropagation(); input.value = ''; matches = []; showResults(); }
  });
  results.addEventListener('pointerdown', (ev) => ev.preventDefault());
  const searchSymbolHint = (symbol) => {
    searchHint.textContent = symbol.dataset.searchHint; searchHint.hidden = false;
  };
  results.addEventListener('pointerover', (ev) => {
    const symbol = ev.target.closest('[data-search-hint]');
    if (symbol) searchSymbolHint(symbol);
  });
  results.addEventListener('click', (ev) => {
    const symbol = ev.target.closest('[data-search-hint]');
    if (symbol) { searchSymbolHint(symbol); return; }
    const li = ev.target.closest('[data-index]'); if (li) choose(Number(li.dataset.index));
  });
  return {
    updateSearch, shownName,
    get chosenResult() { return chosenResult; },
  };
}

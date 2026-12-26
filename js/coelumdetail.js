// The times on the card of the selected object (coelumui.js): the origin of its
// catalogue position, its observing night, and when it rises, culminates and sets.
import { observerOrigin } from './astro.js';
import { skyDayBounds, skyClock, skyTimeZone, skyTimeInput } from './coelumtime.js';
import { observingNightChange, almanacNight } from './almanac.js';
import { markNight, objectNight, nightMarkup } from './detailnight.js';
import { detailRiseSet } from './detailriseset.js';
import { esc } from './coelum.js';

export function createDetailTimes(ui) {
  const {
    $, root,
  } = ui;
  $('[data-object-origin]').addEventListener('click', event => {
    const button = event.target.closest('[data-catalog-origin]');
    if (!button) return;
    ui.catalogOrigin = button.dataset.catalogOrigin;
    ui.updateUI(true);
  });
  // The selected object through the almanac's observing night. The night
  // drawn stays until the next one is ready; only its time mark moves.
  let detailNight = null, nightChange = null;
  const nightRoot = $('[data-object-night]');
  const hideDetailNight = () => {
    nightRoot.hidden = true;
    detailNight?.controller?.abort(); detailNight = null;
  };
  const updateDetailNight = object => {
    // (a satellite passes many times a night: the Events panel lists them)
    if (!object || object.satellite || !ui.detailShown || observerOrigin(ui.place) !== 'topocentric' || (object.coordinateOrigin && object.coordinateOrigin !== 'topocentric')) { hideDetailNight(); return; }
    const zone = ui.timeZone(), day = skyDayBounds(ui.t, zone)[0], dayKey = JSON.stringify([day, zone, ui.place]);
    if (nightChange?.key !== dayKey || nightChange.terrain !== ui.terrain) nightChange = { key: dayKey, terrain: ui.terrain, t: observingNightChange(ui.t, ui.place, zone, ui.terrain) };
    const [start, end] = almanacNight(ui.t < nightChange.t ? day - 1 : ui.t, zone);
    const key = JSON.stringify([object.name, start, end, ui.place, zone, ui.airPreferences.temperature, ui.airPreferences.pressure]);
    if (detailNight?.key === key && detailNight.terrain === ui.terrain) { if (detailNight.night) markNight(nightRoot, detailNight.night, ui.t); return; }
    detailNight?.controller?.abort();
    if (detailNight?.name !== object.name) { nightRoot.hidden = true; nightRoot.replaceChildren(); }
    const state = { key, terrain: ui.terrain, name: object.name, night: null, controller: new AbortController() };
    detailNight = state;
    objectNight({ ...object }, start, end, [...ui.place], ui.terrain, { signal: state.controller.signal, settings: ui.airPreferences }).then(night => {
      if (detailNight !== state || !root.isConnected) return;
      state.night = night;
      nightRoot.innerHTML = nightMarkup(night, zone, Boolean(ui.terrain));
      nightRoot.hidden = false;
      markNight(nightRoot, night, ui.t);
    }).catch(() => {
      // no position to follow: the rise and set times below say so
      if (detailNight === state && !state.controller.signal.aborted) { nightRoot.hidden = true; nightRoot.replaceChildren(); }
    });
  };
  let detailEvents = null;
  const eventRoot = $('[data-object-events]');
  const hideDetailEvents = () => {
    eventRoot.hidden = true;
    if (detailEvents?.controller) { detailEvents.controller.abort(); detailEvents = null; }
  };
  const updateDetailEvents = object => {
    if (!object || !ui.detailShown || observerOrigin(ui.place) !== 'topocentric' || (object.coordinateOrigin && object.coordinateOrigin !== 'topocentric')) { hideDetailEvents(); return; }
    eventRoot.hidden = false;
    const zone = ui.timeZone(), [start, end] = skyDayBounds(ui.t, zone);
    const key = JSON.stringify([object.name, object.satellite?.epoch, start, end, ui.place, zone, ui.airPreferences.temperature, ui.airPreferences.pressure]);
    if (detailEvents?.key === key && detailEvents.terrain === ui.terrain) return;
    detailEvents?.controller?.abort();
    const state = {key, terrain: ui.terrain, controller: new AbortController()};
    detailEvents = state;
    eventRoot.innerHTML = '<p class="coelum-panel-note" role="status">Calculating rise and set times…</p>';
    detailRiseSet({...object}, start, end, [...ui.place], ui.terrain, {signal: state.controller.signal, settings: ui.airPreferences}).then(result => {
      if (detailEvents !== state || !root.isConnected) return;
      state.controller = null;
      const times = (events, event) => events[event].length ? events[event].map((time, i) => esc(`${skyClock(time, zone)} ${skyTimeZone(time, zone)} · ${events[event + 'Az'][i].toFixed(1)}°`)).join('<br>')
        : !events.rise.length && !events.set.length ? (events.above ? 'Above horizon all day' : 'Below horizon all day') : 'None this day';
      eventRoot.innerHTML = `<p class="coelum-panel-note">Rise and set · ${esc(skyTimeInput(start, zone).split(' ')[0])}</p><table class="almanac-times coelum-detail-times"><thead><tr><th scope="col">Event</th><th scope="col">Theoretical</th><th scope="col">Local terrain</th></tr></thead><tbody>${['rise', 'set'].map(event => `<tr><th scope="row">${event === 'rise' ? 'Rise' : 'Set'}</th><td>${times(result.theoretical, event)}</td><td>${result.terrain ? times(result.terrain, event) : 'Unavailable'}</td></tr>`).join('')}</tbody></table><p class="coelum-panel-note">Times and azimuths. Standard atmospheric refraction; Sun and Moon times use the upper limb.${result.terrain ? ' Terrain times use the local skyline; buildings and trees are excluded.' : ' Download local terrain for skyline-adjusted times.'}</p>${result.terrain ? '' : '<button type="button" class="coelum-chip" data-detail-terrain>Download local terrain</button>'}`;
    }).catch(error => {
      if (detailEvents !== state || state.controller?.signal.aborted) return;
      state.controller = null;
      eventRoot.innerHTML = `<p class="coelum-panel-note">Rise and set times unavailable: ${esc(error.message)}</p>`;
    });
  };
  eventRoot.addEventListener('click', async event => {
    const button = event.target.closest('[data-detail-terrain]');
    if (!button) return;
    button.disabled = true; button.textContent = 'Preparing local terrain…';
    await ui.chooseHorizon('terrain');
    if (button.isConnected) { button.disabled = false; button.textContent = 'Download local terrain'; }
  });
  return {
    hideDetailNight, updateDetailNight, hideDetailEvents, updateDetailEvents,
  };
}

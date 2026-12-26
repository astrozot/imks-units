// The time in the sky explorer (coelumui.js): the panel with the date, the
// calendar and the zone, and the day's rises and sets.
import { observerOrigin, riseSet, deltaTError, deltaT } from './astro.js';
import { timezoneAt } from './timezoneboundaries.js';
import tzlookup from './tzlookup.js';
import { validSkyZone, skyClock, skyTimeInput, skyTimeZone, skyDayBounds, skyCalendar, setSkyCalendar, parseSkyInput, SKY_YEARS } from './coelumtime.js';
import { esc, limitTime } from './coelum.js';
import { deltaTShift, sigma, setDeltaTShift } from './deltatshift.js';
import { mountTimezoneMap } from './timezonemap.js';
import { mountSkyDateWheels } from './skydatewheel.js';
import { t as translate } from './i18n.js';

export function createTimeControls(ui) {
  const {
    $, options, root, pause, draw, panels, jumpTime, updateUI,
  } = ui;
  // Date and time: a field on the device's clock, and the day's events of
  // the Sun (with twilights) and the Moon at the place.
  const timeInput = $('[data-time-input]'), wheelRoot = $('[data-time-wheels]'), dateMode = $('[data-time-date-mode]'), events = $('.coelum-events');
  const pad = (n) => String(n).padStart(2, '0');
  let fallbackTimeMode = null, fallbackZone = null;
  const detectedZone = () => {
    const zone = observerOrigin(ui.place) === 'topocentric' ? timezoneAt(ui.place[0], ui.place[1]) || tzlookup(ui.place[0], ui.place[1]) : 'UTC';
    return validSkyZone(zone) ? zone : 'UTC';
  };
  const timeZone = () => {
    const zone = fallbackTimeMode === 'utc' ? 'UTC' : fallbackTimeMode === 'device' ? 'device' : fallbackTimeMode === 'location' ? fallbackZone || detectedZone() : options.timeZone?.() || 'device';
    return zone === 'utc' ? 'UTC' : zone;
  };
  const locationTimeZone = () => options.placeTimeZone?.() || { detected: detectedZone(), override: fallbackZone };
  const timeUTC = () => timeZone() === 'UTC';
  const clock = (time) => skyClock(time, timeZone(), true);
  const EVENTS = [
    ['Astr. dawn', 'sun', true, -18], ['Naut. dawn', 'sun', true, -12], ['Civil dawn', 'sun', true, -6], ['Sunrise', 'sun', true, null],
    ['Sunset', 'sun', false, null], ['Civil dusk', 'sun', false, -6], ['Naut. dusk', 'sun', false, -12], ['Astr. dusk', 'sun', false, -18],
    ['Moonrise', 'moon', true, null], ['Moonset', 'moon', false, null],
  ];
  let eventsDay = null;
  let datedEvents = false;
  let keyboardDate = false;
  let pendingDateTime = null;
  const syncDateInput = () => {
    timeInput.value = skyTimeInput(ui.t, timeZone(), true);
    timeInput.readOnly = !keyboardDate;
  };
  const showTime = () => {
    if (document.activeElement !== timeInput) syncDateInput();
    const mode = fallbackTimeMode || options.timeMode?.() || (timeUTC() ? 'utc' : 'device');
    const locationZone = locationTimeZone();
    const zoneLabel = skyTimeZone(ui.t, locationZone.override || locationZone.detected);
    $('[data-local-timezone]').textContent = zoneLabel;
    localButton.title = `Local: ${zoneLabel}`;
    for (const button of root.querySelectorAll('[data-time-zone]')) button.setAttribute('aria-pressed', String(button.dataset.timeZone === mode));
    $('.coelum-events-head').textContent = datedEvents ? `Events of ${skyTimeInput(ui.t, timeZone()).split(' ')[0]}` : 'Events of the day';
    const [start, end] = skyDayBounds(ui.t, timeZone()), key = `${start},${end},${ui.place.join(',')},${ui.airPreferences.temperature},${ui.airPreferences.pressure},${Boolean(ui.airForecast)}`;
    if (key === eventsDay) return;
    eventsDay = key;
    if (observerOrigin(ui.place) !== 'topocentric') { events.innerHTML = '<p class="coelum-panel-note">Rise, set and twilight times require a location on Earth’s surface.</p>'; return; }
    const found = EVENTS.map(([label, body, rising, h0]) => {
      // through the air the sky is drawn with, over a level horizon
      const e = riseSet(body, start, ui.place, rising, h0, { settings: ui.airPreferences, forecast: true });
      return e && e.t < end ? { label, t: e.t } : { label, t: null };
    });
    events.innerHTML = found.filter((e) => e.t !== null).sort((a, b) => a.t - b.t).map((e) => {
      const time = clock(e.t);
      return `<button type="button" class="coelum-chip" data-time-event="${e.t}"><span>${esc(e.label)}</span> <time>${esc(time.slice(0, 5))}<span class="coelum-event-seconds">${esc(time.slice(5))}</span></time></button>`;
    }).join('');
  };
  // Calendar and ΔT shift: the selects, and ΔT at the chart's date
  const duration = (x) => (x < 120 ? `${x.toFixed(1)} s` : x < 7200 ? `${(x / 60).toFixed(1)} min` : `${(x / 3600).toFixed(2)} h`);
  const syncTimeSettings = () => {
    $('[data-calendar]').value = skyCalendar();
    $('[data-delta-t]').value = String(deltaTShift());
    const year = 2000 + (ui.t / 86400 + 2440587.5 - 2451545) / 365.25, k = deltaTShift(), error = deltaTError(year), model = deltaT(year) - k * error;
    const sign = model < 0 ? '−' : '';
    $('[data-delta-t-note]').textContent = `At the chart’s date ΔT is ${sign}${duration(Math.abs(model))} ± ${duration(error)}${k ? `; in use, ${sigma(k)}: ${deltaT(year) < 0 ? '−' : ''}${duration(Math.abs(deltaT(year)))}` : ''}.`;
  };
  const chooseTimeSettings = ({ calendar, shift } = {}) => {
    if (calendar !== undefined) {
      setSkyCalendar(calendar);
      try { localStorage.setItem('imks-coelum-calendar', skyCalendar()); } catch { /* private mode */ }
    }
    if (shift !== undefined) {
      setDeltaTShift(shift);
      try { localStorage.setItem('imks-coelum-delta-t', String(deltaTShift())); } catch { /* private mode */ }
    }
    syncTimeSettings();
    closeDateWheels(false);
    eventsDay = null;
    if (ui.playing) pause(); else draw(true);
    if (!panels.time.hidden) showTime();
  };
  syncTimeSettings();
  $('[data-settings-section="calendar"]').addEventListener('toggle', (ev) => { if (ev.target.open) syncTimeSettings(); });
  const setTime = (time, keepDateWheels = false) => {
    timeInput.setCustomValidity('');
    if (!keepDateWheels) closeDateWheels(false);
    jumpTime(time);
    if (ui.playing) pause(); else draw(true);
    if (!panels.time.hidden) showTime();
  };
  const stepEventDay = seconds => { datedEvents = true; setTime(ui.t + seconds); };
  const eventDays = $('.coelum-event-days');
  let eventSwipe = null, suppressEventClick = false;
  eventDays.addEventListener('pointerdown', ev => {
    eventSwipe = ev.isPrimary && ev.button === 0 ? { id: ev.pointerId, x: ev.clientX, y: ev.clientY } : null;
    suppressEventClick = false;
  });
  eventDays.addEventListener('pointermove', ev => {
    if (ev.pointerId !== eventSwipe?.id) return;
    const dx = Math.abs(ev.clientX - eventSwipe.x), dy = Math.abs(ev.clientY - eventSwipe.y);
    if (dx > 12 && dx > dy * 1.3) {
      eventDays.setPointerCapture(ev.pointerId);
      suppressEventClick = true;
      ev.preventDefault();
    }
  });
  eventDays.addEventListener('pointerup', ev => {
    if (ev.pointerId !== eventSwipe?.id) return;
    const dx = ev.clientX - eventSwipe.x, dy = ev.clientY - eventSwipe.y;
    eventSwipe = null;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      suppressEventClick = true;
      stepEventDay(dx < 0 ? 86400 : -86400);
    }
  });
  eventDays.addEventListener('pointercancel', () => { eventSwipe = null; });
  eventDays.addEventListener('lostpointercapture', ev => {
    if (ev.target === eventDays) eventSwipe = null;
  });
  // Swiping across an event must not also jump to that event's time.
  eventDays.addEventListener('click', ev => {
    if (suppressEventClick) { ev.preventDefault(); ev.stopPropagation(); suppressEventClick = false; }
  }, { capture: true });
  const zoneDialog = $('[data-timezone-dialog]');
  const localButton = $('[data-time-zone="location"]');
  const closeTimezoneMap = (focus = true) => {
    timezoneMap.destroy();
    if (zoneDialog.open) zoneDialog.close();
    zoneDialog.hidden = true;
    if (focus) localButton.focus({ preventScroll: true });
  };
  const changeTimeMode = mode => {
    closeDateWheels(false);
    if (options.onTimeZone) options.onTimeZone(mode); else fallbackTimeMode = mode;
    eventsDay = null; timeInput.setCustomValidity(''); syncDateInput(); showTime(); updateUI(true);
  };
  const timezoneMap = mountTimezoneMap(zoneDialog, {
    apply: value => {
      if (options.onPlaceTimeZone) options.onPlaceTimeZone(value); else fallbackZone = value;
      changeTimeMode('location');
    },
    close: () => closeTimezoneMap(),
  });
  for (const button of root.querySelectorAll('[data-time-zone]')) button.addEventListener('click', () => {
    const mode = button.dataset.timeZone;
    changeTimeMode(mode);
    if (mode !== 'location') return;
    zoneDialog.hidden = false; zoneDialog.showModal();
    timezoneMap.open({ time: ui.t, ...locationTimeZone(), place: ui.place });
  });
  const closeDateWheels = (focus = true) => {
    const time = pendingDateTime;
    pendingDateTime = null;
    if (wheelRoot.open) wheelRoot.close();
    wheelRoot.hidden = true;
    timeInput.setAttribute('aria-expanded', 'false');
    if (time !== null && time !== ui.t) { setTime(time, true); syncDateInput(); }
    if (focus) timeInput.focus({ preventScroll: true });
  };
  const dateWheels = mountSkyDateWheels(wheelRoot, {
    apply: value => {
      const time = parseSkyInput(value, timeZone());
      if (!Number.isFinite(time) || limitTime(time) !== time) return `Choose a valid date in this timezone, within UTC years ${SKY_YEARS}. Daylight-saving gaps are unavailable.`;
      // Validate while scrolling; redraw the sky and daily events only on close.
      pendingDateTime = time;
      return '';
    },
    close: () => closeDateWheels(),
  });
  const openDateWheels = () => {
    if (keyboardDate || wheelRoot.open) return;
    wheelRoot.hidden = false;
    wheelRoot.showModal();
    dateWheels.open(skyTimeInput(ui.t, timeZone(), true));
    timeInput.setAttribute('aria-expanded', 'true');
  };
  timeInput.addEventListener('click', openDateWheels);
  timeInput.addEventListener('keydown', event => {
    if (!keyboardDate && ['Enter', ' ', 'ArrowDown'].includes(event.key)) { event.preventDefault(); openDateWheels(); }
  });
  wheelRoot.addEventListener('cancel', event => { event.preventDefault(); closeDateWheels(); });
  dateMode.addEventListener('click', () => {
    closeDateWheels(false);
    keyboardDate = true; syncDateInput();
    timeInput.focus();
  });
  timeInput.addEventListener('blur', () => {
    keyboardDate = false;
    timeInput.readOnly = true;
  });
  timeInput.addEventListener('keydown', event => {
    if (!keyboardDate) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      timeInput.setCustomValidity(''); syncDateInput(); timeInput.blur();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      timeInput.dispatchEvent(new Event('change'));
      if (timeInput.checkValidity()) timeInput.blur();
    }
  });
  timeInput.addEventListener('input', () => timeInput.setCustomValidity(''));
  timeInput.addEventListener('change', () => {
    const time = parseSkyInput(timeInput.value, timeZone());
    const valid = Number.isFinite(time) && limitTime(time) === time;
    timeInput.setCustomValidity(valid ? '' : translate(`Enter a valid date in the selected timezone as YYYY-MM-DD hh:mm:ss, within UTC years ${SKY_YEARS}.`));
    if (valid) { setTime(time); syncDateInput(); } else timeInput.reportValidity();
  });
  return {
    timeZone, showTime, chooseTimeSettings, setTime, stepEventDay, closeTimezoneMap, closeDateWheels,
    get fallbackTimeMode() { return fallbackTimeMode; },
    get eventsDay() { return eventsDay; }, set eventsDay(value) { eventsDay = value; },
    get datedEvents() { return datedEvents; }, set datedEvents(value) { datedEvents = value; },
  };
}

// Events of a planet's moons, using the same limb-contact calculation
// as iMKS's moonevents(). Search a day at a time, yielding between moons.
import {moonEventTimes} from './mooneventstime.js';
import { moonEvents } from "./astro.js";
import {mountEphemerisSwitch} from './precisionui.js';
import {NATIVE_SYSTEMS} from './precisioncatalog.js';
import { MOONS } from "./moons.js";
import { calendarRow, calendarAll, rowText, saveCalendar } from './calendarexport.js';
import { t as translate } from './i18n.js';

const DAY = 86400;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const LABEL = { transit: "transit", shadow: "shadow transit", eclipsed: "eclipse", occulted: "occultation" };
const FULL = { transit: "Fully on disk", occulted: "Fully hidden", eclipsed: "Total eclipse", shadow: "Umbra fully on disk" };

async function planetMoonEvents(planet, from, days = 1, job = {}) {
  const names = Object.keys(MOONS[planet]?.moons || {}), list = [];
  for (let i = 0; i < names.length; i++) {
    if (job.stop) return null;
    const moon = names[i];
    for (const event of moonEvents(moon, from, days)) {
      const [kind, begin, end] = event;
      list.push({ moon, kind, begin, end, contacts: event.contacts, errors: event.errors, t: (begin + end) / 2 });
    }
    job.done = (i + 1) / names.length;
    job.progress?.();
    await new Promise((r) => setTimeout(r, 0));
  }
  return job.stop ? null : list.sort((a, b) => a.begin - b.begin || a.moon.localeCompare(b.moon) || a.kind.localeCompare(b.kind));
}

function moonEventsPanel(body, { formatTime, timeZone=()=> 'device', onSelect, onClose }) {
  let state = null, job = null;
  const close = () => {
    if (job) job.stop = true;
    state?.precision?.destroy();
    state = job = null;
    body.hidden = true;
    onClose();
  };
  const render = () => {
    if (!state) return;
    const s = state,events=s.preciseList??s.list,error=s.preciseList?null:s.error,days=s.preciseList?1:s.days;
    const times=moonEventTimes(timeZone(),Boolean(s.preciseList)),zone=times.zone(s.from,Math.max(s.from,...events.map(e=>e.end)));
    const full = (e) => e.contacts.C2 === null ? '' : `<small>${FULL[e.kind]}: ${esc(times.clock(e.contacts.C2,e.t))} – ${esc(times.clock(e.contacts.C3,e.t))}</small>`;
    body.innerHTML = `<button type="button" class="coelum-btn coelum-btn-small coelum-panel-close" data-moon-events-close aria-label="Close moon events">×</button>
      <h3>Events of ${esc(s.planet[0].toUpperCase() + s.planet.slice(1))}'s moons</h3>
      <div data-moon-precision-slot></div>
      <p class="coelum-panel-note">Times in ${esc(zone)}. After ${esc(times.date(s.from))} ${esc(times.clock(s.from))}. Dates refer to event midpoints. First to last contact, as seen from Earth's center. Eclipses and shadows include the penumbra. Tap an event to show the system at its midpoint.${s.preciseList?` <span>Native orbits; adopted radii and poles, smooth limbs and finite Sun.</span>${s.preciseClock?.startsWith('Modelled')?' <span>Times use modelled ΔT.</span>':''} <span>Atmospheres and mutual moon events are not included. Displayed seconds are resolution, not an accuracy guarantee.</span>`:''}</p>
      <div class="coelum-event-list">${events.slice(0, s.shown).map((e, i) => calendarRow(`<button type="button" class="coelum-event" data-moon-event="${i}"><b>${esc(e.moon)} ${LABEL[e.kind]}</b><span class="coelum-event-date">${esc(times.date(e.t))}</span><span>${esc(times.clock(e.begin,e.t))} – ${esc(times.clock(e.end,e.t))}</span>${e.begin < s.from ? '<small>Already in progress</small>' : ''}${full(e)}</button>`, i, e.begin)).join("")}
      ${s.busy ? `<p class="coelum-panel-note" role="status">Searching… ${Math.round(100 * (job?.done || 0))}%</p>` : error ? `<p class="coelum-panel-note" role="status">${esc(error)}</p>` : `${events.length ? '' : `<p class="coelum-panel-note">None within ${days === 1 ? 'a day' : `${days} days`}.</p>`}<button type="button" class="coelum-chip" data-moon-events-more>${s.preciseList&&s.shown>=events.length?'Next day':'More'}</button>${events.length > 1 ? calendarAll : ''}`}</div>`;
    if(s.controls){body.querySelector('[data-moon-precision-slot]').replaceWith(s.controls);s.controls.hidden=s.busy||s.days>1;}
  };
  const search = async () => {
    const s = state, current = job = { done: 0, progress: render };
    s.busy = true;
    render();
    let list;
    try { list = await planetMoonEvents(s.planet, s.from + s.days * DAY, 1, current); }
    catch (error) {
      if (state === s && job === current) { s.error = error.message; s.busy = false; job = null; render(); }
      return;
    }
    if (!list || state !== s || job !== current) return;
    // A long event can appear in consecutive daily searches.
    for (const e of list) if (!s.list.some((p) => p.moon === e.moon && p.kind === e.kind && Math.abs(p.begin - e.begin) < 1)) s.list.push(e);
    s.list.sort((a, b) => a.begin - b.begin || a.moon.localeCompare(b.moon) || a.kind.localeCompare(b.kind));
    s.days++;
    s.busy = false;
    job = null;
    render();
  };
  body.onclick = (ev) => {
    ev.stopPropagation();
    if (ev.target.closest('[data-moon-events-close]')) { close(); return; }
    if (ev.target.closest('[data-moon-events-more]')) {
      if (!state || state.busy) return;
      if(state.preciseList&&state.shown>=state.preciseList.length){open(state.planet,state.from+DAY);return;}
      const loaded = state.shown < (state.preciseList??state.list).length;
      state.shown += 10;
      if (loaded) render(); else search();
      return;
    }
    const add = ev.target.closest('[data-add-calendar]');
    if (add && state) {
      const rows = add.dataset.addCalendar === 'all' ? [...body.querySelectorAll('[data-moon-event]')] : [add.parentElement.querySelector('[data-moon-event]')], list = state.preciseList ?? state.list, name = state.planet[0].toUpperCase() + state.planet.slice(1);
      saveCalendar(rows.map((row) => { const e = list[Number(row.dataset.moonEvent)], { title, note } = rowText(row); return { key: `moons-${e.moon}-${e.kind}`, title: `${translate(name)}: ${title}`, note, start: e.begin, end: e.end }; }));
      return;
    }
    const row = ev.target.closest('[data-moon-event]'), event = row && (state?.preciseList??state?.list)?.[Number(row.dataset.moonEvent)];
    if (event) { close(); onSelect(event); }
  };
  const open=(planet,from)=>{
    close();
    const s=state={planet,from,days:0,list:[],shown:10,busy:false,preciseList:null};
    if(Object.hasOwn(NATIVE_SYSTEMS,planet)){
      s.controls=document.createElement('div');
      s.precision=mountEphemerisSwitch(s.controls,()=>({kind:'moon-events',system:planet,t:from,days:1}),result=>{
        if(state!==s)return;s.preciseList=result?.list??null;s.preciseClock=result?.earthOrientation;s.shown=10;render();
      });
    }
    body.hidden=false;search();
  };
  return {close,get isOpen(){return !body.hidden;},open};
}

export { planetMoonEvents, moonEventsPanel };

// The archaeoastronomy panel of the sky explorer (coelumui.js): what rises or
// sets at a direction or along the local skyline (alignment.js).
import { observerOrigin, season } from './astro.js';
import { skylineDeclinations, referenceLines, alignmentSearch, skylineCrossings } from './alignment.js';
import { MIN_SKY_YEAR, MAX_SKY_YEAR } from './coelumtime.js';
import { esc, R, limitTime } from './coelum.js';
import { t as translate } from './i18n.js';
import { skylineChart, skylineChartAzimuth, skylineCSV } from './skylinechart.js';
import { lunarStandstill } from './archaeo.js';

export function createAlignment(ui) {
  const {
    $, panels, hideTerrainLens,
  } = ui;
  // The alignment search from the lens: the direction (apparent, as drawn)
  // over the chart's year ± 1000; a match jumps to its best year
  let alignment = null;
  const yearAt = (time) => new Date(time * 1000).getUTCFullYear();
  const inYear = (y) => { const d = new Date(ui.t * 1000); d.setUTCFullYear(y); return d.getTime() / 1000; };
  const signed = (x, digits) => { const v = Number(x.toFixed(digits)); return `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(digits)}`; };
  const yearText = (y) => String(y).replace('-', '−');
  // The skyline's declinations (alignment.js), for the terrain's profile
  // at this place; memoized
  let skylineMemo = null;
  const skylineNow = () => {
    if (!ui.terrain || observerOrigin(ui.place) !== 'topocentric') return null;
    const key = `${ui.place[0]}|${ui.place[1]}|${ui.place[2] || 0}`;
    if (skylineMemo?.terrain !== ui.terrain || skylineMemo.key !== key) skylineMemo = { terrain: ui.terrain, key, data: skylineDeclinations(ui.terrain, ui.place[0], ui.place[2] || 0, 0.2) };
    return skylineMemo.data;
  };
  // The dialog: the skyline's charts and crossings (with local terrain),
  // and what aligned at an azimuth (az, alt: apparent, degrees), if chosen
  let alignmentChoice = null;
  const alignmentHTML = () => {
    const year = yearAt(ui.t), from = Math.max(MIN_SKY_YEAR, year - 1000), to = Math.min(MAX_SKY_YEAR, year + 1000);
    const sky = skylineNow(), lines = referenceLines(year), choice = alignmentChoice;
    let html = '';
    if (choice) {
      const r = alignmentSearch(choice.az, choice.alt, [ui.place[0], ui.place[1], ui.place[2] || 0], { from, to });
      alignment = { ...r, from, to };
      const rows = r.matches.map((m, i) => `<button type="button" class="coelum-align-row" data-align="${i}"><b>${esc(m.what)}</b><span>${m.from === from && m.to === to ? translate('all the years') : `${yearText(m.from)} ${translate('to')} ${yearText(m.to)}`}${m.body === 'Sun' && !m.what.includes('solstice') ? '' : ` · ${translate('best')} ${yearText(Math.round(m.best))}`}</span></button>`).join('');
      html += `<p class="coelum-panel-note">${translate('Azimuth')} ${choice.az.toFixed(2)}°, ${translate('horizon')} ${signed(choice.alt, 2)}°: ${translate('declination')} ${signed(r.dec, 2)}° ± ${(2 * r.sigma).toFixed(2)}°, ${translate(r.rising ? 'where bodies rise' : 'where bodies set')}. ${translate('Years')} ${yearText(from)} ${translate('to')} ${yearText(to)}.</p>`
        + `<div class="coelum-align-list">${rows || `<p class="coelum-panel-note">${translate('Nothing within the window.')}</p>`}</div>`
        + `<p class="coelum-panel-note">${translate('The Sun, the Moon (its standstills) and the named stars to magnitude 2 whose declination was within two sigmas of the direction’s (the azimuth and the horizon to 0.1°, the refraction to 0.15°). Stars count where first seen rising or last seen setting, a few degrees up on a clear, dark night. A match is a coincidence of directions, not evidence of intent: over centuries some bright star rises or sets almost anywhere.')}</p>`;
    } else alignment = null;
    if (sky) {
      const crossings = lines.map((l) => {
        const cs = skylineCrossings(sky, l).sort((a, b) => a.az - b.az);
        const cells = cs.map((c) => `<button type="button" class="coelum-skyline-az" data-skyline-az="${c.az.toFixed(3)}" data-skyline-alt="${c.alt.toFixed(3)}" title="${esc(translate(c.rising ? 'Rises' : 'Sets'))}, ${translate('skyline')} ${signed(c.alt, 1)}°">${c.rising ? '↑' : '↓'} ${c.az.toFixed(1)}°</button>`).join('');
        return `<tr class="${l.moon ? 'moon' : 'sun'}"><th scope="row">${esc(translate(l.name))} <small>${signed(l.dec, 2)}°</small></th><td>${cells || '—'}</td></tr>`;
      }).join('');
      html += `<div class="coelum-skyline">`
        + `<p class="coelum-panel-note">${translate('The declination each point of the local skyline marks, against the Sun’s and the Moon’s in')} ${yearText(year)}. ${translate('Tap a chart or an azimuth for what aligned there.')}</p>`
        + `<h4>${translate('East: risings')}</h4>${skylineChart(sky, lines, { marker: choice?.az ?? null, title: translate('Skyline declinations, east') })}`
        + `<h4>${translate('West: settings')}</h4>${skylineChart(sky, lines, { west: true, marker: choice?.az ?? null, title: translate('Skyline declinations, west') })}`
        + `<table class="coelum-skyline-crossings"><tbody>${crossings}</tbody></table>`
        + `<p class="coelum-panel-note">${translate('Solid: the Sun’s center at the solstices, cross-quarter days and equinoxes. Dashed: the Moon’s center at its standstill limits, with its parallax. Its upper limb shows about a quarter of a degree earlier. Buildings and trees are not in the terrain.')}</p>`
        + `<button type="button" class="coelum-chip" data-skyline-csv>${translate('Copy as CSV')}</button></div>`;
    } else if (!choice) {
      html += `<p class="coelum-panel-note">${translate('Download local terrain in Horizon for the skyline’s declinations.')}</p>`;
    }
    return html;
  };
  const renderAlignment = () => {
    const content = document.createElement('div');
    content.className = 'coelum-align';
    content.innerHTML = alignmentHTML();
    $('[data-topic-content]').replaceChildren(content);
  };
  const openAlignment = (choice, title) => {
    alignmentChoice = choice;
    ui.showPanel(null);
    ui.topicSection = null; ui.topicTrigger = null;
    renderAlignment();
    panels.terrain.querySelector('h3').textContent = translate(title);
    ui.showPanel('terrain');
  };
  const openLensAlignment = () => {
    if (!ui.lensRay) return;
    const [dx, dy, dz] = ui.lensRay;
    openAlignment({ az: ((Math.atan2(dx, dy) / R) % 360 + 360) % 360, alt: Math.atan2(dz, Math.hypot(dx, dy)) / R }, 'What aligned here');
  };
  // a new azimuth from the charts or the crossings, the dialog kept open
  const chooseSkylineAzimuth = (az, alt) => {
    alignmentChoice = { az, alt: alt ?? ui.terrain(az) };
    renderAlignment();
    $('[data-topic-content] .coelum-align-list')?.scrollIntoView?.({ block: 'nearest' });
  };
  const showAlignment = (m) => {
    const best = Math.round(m.best);
    let time = inYear(best);
    if (m.body === 'Sun' && m.what.includes('solstice')) time = season(best, m.what.startsWith('June') ? 1 : 3) ?? time;
    if (m.body === 'Moon' && m.what.includes('standstill')) {
      const kind = m.what.includes('major') ? 'major' : 'minor';
      let s = lunarStandstill(time - 9.3 * 365.25 * 86400);
      if (s && s.kind !== kind) s = lunarStandstill(s.t + 86400);
      if (s) time = s[m.what.includes('northern') ? 'north' : 'south'].t;
    }
    ui.showPanel(null); hideTerrainLens();
    ui.setTime(limitTime(time));
    ui.explorer.focus(m.body);
  };
  panels.terrain.addEventListener('click', async event => {
    const row = event.target.closest('[data-align]');
    if (row && alignment) { showAlignment(alignment.matches[Number(row.dataset.align)]); return; }
    const crossing = event.target.closest('[data-skyline-az]');
    if (crossing) { chooseSkylineAzimuth(Number(crossing.dataset.skylineAz), Number(crossing.dataset.skylineAlt)); return; }
    const chart = event.target.closest('.coelum-skyline-chart');
    if (chart && ui.terrain) {
      const pt = chart.createSVGPoint(); pt.x = event.clientX; pt.y = event.clientY;
      const v = pt.matrixTransform(chart.getScreenCTM().inverse()), az = skylineChartAzimuth(Number(chart.dataset.az0), v.x);
      if (az !== null) chooseSkylineAzimuth(Math.round(az * 10) / 10 % 360);
      return;
    }
    if (event.target.closest('[data-skyline-csv]')) {
      const sky = skylineNow();
      if (!sky) return;
      try { await navigator.clipboard.writeText(skylineCSV(sky)); ui.say(translate('Skyline copied')); } catch { ui.say(translate('Could not copy the skyline')); }
    }
  });
  panels.terrain.addEventListener('cancel', event => { event.preventDefault(); ui.showPanel(null); });
  panels.terrain.addEventListener('click', event => { if (event.target === panels.terrain) {
    const rect = panels.terrain.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) ui.showPanel(null);
  } });
  return {
    openAlignment, openLensAlignment,
  };
}

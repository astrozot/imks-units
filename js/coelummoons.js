// The close-up of a planet with its moons and surface in the sky explorer
// (coelumui.js).
import { moonEventsPanel } from './mooneventspanel.js';
import { formatSkyTime } from './coelumtime.js';
import { R, diskRadius, placeLabels, esc, hasMoons, findObject } from './coelum.js';
import { moonsInRange, moonSpan, observerOrigin } from './astro.js';
import { planetMap, moonsView } from './skyview.js';
import { projectMarsFeatures, marsFeatureDetails, pickMarsFeature, marsFeatureState, MARS_MIN_RADIUS } from './marsfeatures.js';
import { ICONS } from './coelumicons.js';
import { skyView as moonSystem } from './sky.js';

export function createMoons(ui) {
  const {
    $, formatTime, viewport, root, draw, moonSizing, showPanel, updateUI, select, goTo, showRuler,
  } = ui;
  // A planet and its moons as in the moons() view (Mercury and Venus
  // alone), at the chart's time, over the whole view (in full screen, left
  // as it was on closing), with the planet's phase, size, magnitude and
  // distance; the ruler gives its scale. A fresh stage for each planet. A
  // moon tapped is found in the sky.
  let moons = null;
  const moonsLayer = $('.coelum-moonsview');
  const moonEventsList = moonEventsPanel($('.coelum-moon-events'), {
    formatTime: time => ui.fallbackTimeMode ? formatSkyTime(time, ui.timeZone()) : formatTime(time), timeZone: () => ui.timeZone(),
    onClose: () => $('[data-action="moon-events"]').setAttribute('aria-expanded', 'false'),
    onSelect: (event) => { ui.setTime(event.t); moons?.view.fit(); },
  });
  const positionMoonEvents = () => {
    const head = $('.coelum-moons-head');
    $('.coelum-moon-events').style.top = `${head.offsetTop + head.offsetHeight + 8}px`;
  };
  const sizeMoons = () => { if (moons) moons.view.size(Math.max(200, viewport.clientWidth), Math.max(200, viewport.clientHeight)); };
  const closeMoons = () => {
    if (!moons) return;
    moonEventsList.close();
    const restore = !moons.wasImmersive;
    moons = null; moonsLayer.hidden = true; root.classList.remove('coelum-moons-open');
    if (restore) ui.fullscreen(false);
    draw(true);
  };
  const moonsData = () => {
    const o = ui.frame.bodies.find((b) => b.body === moons.planet);
    if (!o) return;
    const lit = (1 + Math.cos(o.phase * R)) * 50, diameter = 2 * diskRadius(o) * 3600;
    const note = moons.planet !== 'mercury' && moons.planet !== 'venus' && !moonsInRange(moons.planet, ui.frame.t) ? ` · moons only for ${moonSpan(moons.planet).join('–')}` : '';
    $('.coelum-moons-data').textContent = `${lit.toFixed(0)} % lit · ${diameter.toFixed(1)}″ · mag ${o.mag.toFixed(1).replace('-', '−')} · ${(o.dist / 149597870.7).toFixed(2)} au${note}`;
  };
  // The telescope view also offers Mars surface interaction.
  const marsSurface = () => {
    let features = [], labels = [], chosen = null, html = '';
    const card = $('.coelum-mars-detail');
    const clear = () => { chosen = null; card.hidden = true; moons?.view.redraw(); };
    return {
      clear,
      overlay({ sky, W, H, cx, cy, s, gpu }) {
        features = gpu && planetMap('mars')?.img ? projectMarsFeatures(sky, { x: W / 2 - cx * s, y: H / 2 + cy * s }, s, 0, W, H, chosen) : [];
        const selected = features.find((f) => f.key === chosen);
        if (!selected) { chosen = null; card.hidden = true; }
        else {
          const next = `<button type="button" class="coelum-btn coelum-btn-small coelum-panel-close" data-action="close-mars-feature" aria-label="Close feature details">${ICONS.close}</button>${marsFeatureDetails(selected)}`;
          if (next !== html) card.innerHTML = html = next;
          card.hidden = false;
        }
        let svg = '';
        if (selected?.outline) {
          let path = '', previous = null;
          for (const p of selected.outline) {
            if (p.visible) path += `${previous?.visible ? 'L' : 'M'}${p.x.toFixed(2)},${p.y.toFixed(2)}`;
            previous = p;
          }
          svg += `<path class="coelum-mars-outline" d="${path}"/>`;
        } else if (selected) svg += `<circle class="coelum-mars-outline" cx="${selected.x}" cy="${selected.y}" r="7"/>`;
        labels = placeLabels(features.filter((f) => f.label || f.key === chosen).sort((a, b) => Number(b.key === chosen)-Number(a.key === chosen) || Number(b.major)-Number(a.major) || b.size-a.size).slice(0, 28).map((f) => ({ ...f, size: 14, r: 2, priority: f.key === chosen ? -1 : f.major ? 1 : 2 })), {
          W, H, size: 14, symbols: [],
          draw: (f, x, y) => { svg += `<text class="coelum-mars-label" data-mars-feature="${f.key}" x="${x}" y="${y}">${esc(f.name)}</text>`; },
        });
        return svg;
      },
      pick(p) {
        const label = labels.find(({ box }) => p.x >= box[0] && p.x <= box[2] && p.y >= box[1] && p.y <= box[3]);
        const feature = label ? features.find((f) => f.key === label.name) : pickMarsFeature(features, p.x, p.y);
        if (!feature) return false;
        chosen = feature.key; moons.view.redraw(); return true;
      },
      focus(feature) {
        const state = marsFeatureState(moons.view.sky, feature), span = Math.min(viewport.clientWidth, viewport.clientHeight);
        const radius = Math.max(MARS_MIN_RADIUS * 1.3, Math.min(span*0.15, 90)*3396.19/Math.max(1, feature.extent || 3396.19));
        if (state.visible && state.sunlit) {
          chosen = feature.key; moons.view.focus(state.v[0], state.v[1], radius);
        } else {
          moons.view.focus(0, 0, radius);
          ui.say(!state.visible ? `${feature.name} is on the far side of Mars.` : `${feature.name} is not currently illuminated.`);
        }
      },
    };
  };
  const showMoons = (planet, feature = null) => {
    ui.stopCamera();
    moonSizing.hidden = true;
    moonEventsList.close();
    const stage = $('.coelum-moons-stage');
    stage.innerHTML = '<canvas class="sky-canvas"></canvas><svg class="sky-svg sky-full" role="img"></svg>';
    const sky = moonSystem(planet, ui.t, null, observerOrigin(ui.place) === 'topocentric' ? null : ui.place), name = planet[0].toUpperCase() + planet.slice(1);
    $('.coelum-moons-tap').hidden = !sky.moons.length;
    $('[data-action="moon-events"]').hidden = !sky.moons.length;
    $('.coelum-mars-tap').hidden = planet !== 'mars';
    const surface = planet === 'mars' ? marsSurface() : null;
    $('.coelum-mars-detail').hidden = true;
    stage.querySelector('svg').setAttribute('aria-label', `${name} and its moons`);
    $('.coelum-moons-title').textContent = hasMoons({ body: planet }) ? `Moons of ${name}` : name;
    showPanel(null);
    const wasImmersive = moons ? moons.wasImmersive : ui.immersive();
    if (!ui.immersive()) ui.fullscreen(true);
    moonsLayer.hidden = false; root.classList.add('coelum-moons-open');
    updateUI(true);
    moons = { planet, t: ui.t, wasImmersive, view: moonsView(stage, sky, { onTap: (m) => { closeMoons(); select(m.name, { details: true }); const o = findObject(ui.frame, m.name); if (o) goTo(o); draw(); }, bar: false, onScale: showRuler, top: 64, onOverlay: surface?.overlay, onPoint: surface?.pick }), surface };
    sizeMoons(); moonsData();
    if (feature) surface?.focus(feature);
  };
  const followMoons = () => {
    if (!moons || moons.t === ui.t) return;
    moonEventsList.close();
    moons.t = ui.t;
    moons.view.set(moonSystem(moons.planet, ui.t, null, observerOrigin(ui.place) === 'topocentric' ? null : ui.place), ui.playing);
    moonsData();
  };
  return {
    moonEventsList, positionMoonEvents, sizeMoons, closeMoons, showMoons, followMoons,
    get moons() { return moons; },
  };
}

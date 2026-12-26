// The angular distance tool of the sky explorer (coelumui.js), over
// angulardistance.js.
import { findObject, pointVector, horizonToJ2000, chartRadius, projectVector, refractVector } from './coelum.js';
import { t as translate } from './i18n.js';
import { separation, separationText, positionAngle, positionAngleText, greatCircle } from './angulardistance.js';
import { skyRadius } from './coelumsky.js';

export function createMeasure(ui) {
  const {
    $, layers,
  } = ui;
  // The angle between two points of the sky (angulardistance.js). An object
  // is kept by name and followed as time runs; a free point is fixed among
  // the stars. Values are for true directions, without refraction.
  const measureSvg = $('.coelum-measure'), measureLine = measureSvg.querySelector('path'), measureEnds = [...measureSvg.querySelectorAll('circle')], measureLabel = measureSvg.querySelector('text');
  const measureBar = $('.coelum-measure-bar'), measureText = measureBar.querySelector('p');
  let measure = null, measureHinted = false;
  const measurable = (name) => { const o = name && findObject(ui.frame, name); return Boolean(o) && o.type !== 'constellation' && !o.lines; };
  const measureVector = (point) => {
    if (!point) return null;
    if (point.name) { const o = findObject(ui.frame, point.name), v = o && pointVector(o); return v?.every(Number.isFinite) ? v : null; }
    const M = horizonToJ2000(ui.frame), v = point.j2000;
    return [0, 1, 2].map((j) => M[j] * v[0] + M[3 + j] * v[1] + M[6 + j] * v[2]);
  };
  const measureName = (point) => translate(point.name || 'Point');
  const drawMeasure = (rotation, scale) => {
    const on = Boolean(measure) && !ui.moons;
    measureBar.hidden = !on; measureSvg.toggleAttribute('hidden', !on);
    if (!on) return;
    const a = measureVector(measure.from), b = measureVector(measure.to), degrees = a && b ? separation(a, b) : null;
    const value = degrees === null ? '' : separationText(degrees), angle = degrees === null ? null : positionAngle(a, b, horizonToJ2000(ui.frame).slice(6));
    const text = !measure.from ? translate('Tap the first object or point of the sky')
      : !measure.to ? `${measureName(measure.from)}: ${translate('tap the second object or point')}`
        : `${measureName(measure.from)} – ${measureName(measure.to)}: ${value || '—'}${angle === null ? '' : ` · ${translate('PA')}\u00a0${positionAngleText(angle)}`}`;
    // running, the value would be read out at every step
    measureText.setAttribute('aria-live', ui.playing ? 'off' : 'polite');
    if (measureText.textContent !== text) measureText.textContent = text;
    const sky = ui.mode === 'sky', radius = sky ? skyRadius(ui.size, ui.height, scale) : chartRadius(ui.size, ui.height, scale), air = sky && ui.atmosphereOn();
    const project = (v) => { const q = projectVector(air ? refractVector(v, ui.place[2] || 0, layers.sky.atmosphereSettings) : v, rotation, sky); return { x: ui.size / 2 + q.x * radius, y: ui.height / 2 + q.y * radius, shown: q.z > -0.98 }; };
    measureSvg.setAttribute('viewBox', `0 0 ${ui.size} ${ui.height}`);
    const ends = [a, b].map((v) => v && project(v));
    measureEnds.forEach((circle, i) => {
      const p = ends[i], visible = Boolean(p?.shown);
      circle.toggleAttribute('hidden', !visible);
      if (visible) { circle.setAttribute('cx', p.x.toFixed(2)); circle.setAttribute('cy', p.y.toFixed(2)); }
    });
    // the arc stops at the rings, so what they hold stays visible
    const points = degrees === null ? [] : greatCircle(a, b, Math.max(1e-6, Math.min(1, degrees / 32))).map(project);
    const trim = (end) => {
      while (points.length && Math.hypot(points[0].x - end.x, points[0].y - end.y) <= 8) points.shift();
      if (!points.length) return;
      const [p] = points, k = 8 / Math.hypot(p.x - end.x, p.y - end.y);
      points.unshift({ x: end.x + (p.x - end.x) * k, y: end.y + (p.y - end.y) * k, shown: p.shown && end.shown });
    };
    if (points.length) { trim(ends[0]); points.reverse(); trim(ends[1]); points.reverse(); }
    measureLine.setAttribute('d', points.map((p, i) => (p.shown ? `${points[i - 1]?.shown ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}` : '')).join(''));
    // the value at the visible point nearest the middle of the arc
    const middle = (points.length - 1) / 2;
    const at = points.map((p, i) => ({ p, d: Math.abs(i - middle) })).filter(({ p }) => p.shown && p.x > 30 && p.x < ui.size - 30 && p.y > 30 && p.y < ui.height - 10).sort((p, q) => p.d - q.d)[0]?.p;
    measureLabel.toggleAttribute('hidden', !at);
    if (at) { measureLabel.setAttribute('x', at.x.toFixed(2)); measureLabel.setAttribute('y', (at.y - 12).toFixed(2)); measureLabel.textContent = value; }
  };
  const setMeasure = (next) => {
    measure = next;
    $('[data-action="measure"]').setAttribute('aria-pressed', String(Boolean(next)));
    if (next) { ui.detailShown = false; if (ui.panelOpen()) ui.showPanel(null); }
    ui.updateUI(true); ui.draw();
  };
  return {
    measurable, drawMeasure, setMeasure,
    get measure() { return measure; }, set measure(value) { measure = value; },
    get measureHinted() { return measureHinted; }, set measureHinted(value) { measureHinted = value; },
  };
}

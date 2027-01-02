// The wind's arrows on the maps, and the same in their legends: slender, one colour, longer and a little wider the stronger the
// wind, up to some 150 km/h, on one scale for the ground and for all heights.
import { windFeatures } from '../terra/weather-layers.js';

// From these speeds (km/h) on an arrow of its own; the first is a dot.
const SPEEDS = [0, 2, 7, 12, 17, 23, 31, 41, 52, 68, 88, 110, 130, 150], BOX = 36, RATIO = 3;
// How long an arrow is, in pixels.
export const arrowLength = speed => Math.min(33, 5 + 1.25 * speed ** .62);
const classOf = speed => SPEEDS.findLastIndex(v => speed >= v), middle = k => SPEEDS[k] + ((SPEEDS[k + 1] ?? SPEEDS[k]) - SPEEDS[k]) / 2;
// The arrow of a class, pointing up, in the middle of a square of BOX pixels.
function paint(k, { text, halo }) {
  const c = Object.assign(document.createElement('canvas'), { width: BOX * RATIO, height: BOX * RATIO }), g = c.getContext('2d'); g.scale(RATIO, RATIO); g.translate(BOX / 2, BOX / 2); g.lineJoin = 'round';
  g.beginPath();
  if (!k) g.arc(0, 0, 1.1, 0, 7);
  else {
    const speed = middle(k), half = arrowLength(speed) / 2, big = Math.min(1, speed / 120), head = 4.6 + 4.4 * big, wide = 2.3 + 2.1 * big, neck = .55 + .55 * big, notch = -half + head * .74;
    g.moveTo(0, -half); g.lineTo(wide, -half + head); g.lineTo(neck, notch); g.lineTo(.3, half); g.lineTo(-.3, half); g.lineTo(-neck, notch); g.lineTo(-wide, -half + head); g.closePath();
  }
  g.globalAlpha = .7; g.strokeStyle = halo; g.lineWidth = 2; g.stroke(); g.globalAlpha = 1; g.fillStyle = text; g.fill();
  return c;
}
const ICON = 'wind-arrow-', names = ['step', ['get', 'speed'], `${ICON}0`, ...SPEEDS.slice(1).flatMap((v, k) => [v, `${ICON}${k + 1}`])];
// Puts the arrows of a field ({ shape, u, v }, km/h) on the map as the layer `id`, under the layer `before`, or changes them. `inks`: { text, halo }.
export function drawArrows(map, id, field, { bounds, zoom, inks, before }) {
  const data = windFeatures(field, bounds, zoom, { cell: 31, max: 6000, stagger: true }), there = map.getSource(id); if (there) { there.setData(data); return; }
  SPEEDS.forEach((_, k) => { if (!map.hasImage(ICON + k)) map.addImage(ICON + k, paint(k, inks).getContext('2d').getImageData(0, 0, BOX * RATIO, BOX * RATIO), { pixelRatio: RATIO }); });
  map.addSource(id, { type: 'geojson', data });
  map.addLayer({ id, type: 'symbol', source: id, layout: { 'icon-image': names, 'icon-rotate': ['+', ['get', 'direction'], 180], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
    paint: { 'icon-opacity': ['interpolate', ['linear'], ['get', 'speed'], 2, .5, 20, .9, 40, 1] } }, before);
}
// For a legend: an arrow of each size, as on the map, over its speed. `high`: of a wind above the ground; `text(km/h)`.
export const arrowSwatches = (inks, high, text) => (high ? [20, 60, 120] : [5, 20, 60]).map(speed => {
  const span = document.createElement('span'), c = paint(classOf(speed), inks); c.className = 'arrow'; span.append(c, text(speed)); return span;
});

// The wind's arrows on Aer's maps, and the same in their legends, in one colour; their shape is Terra's too (wind-arrows.js).
import { windFeatures } from '../terra/weather-layers.js';
import { SPEEDS, RATIO, arrowImage, classOf, paint } from '../terra/wind-arrows.js';

const ICON = 'wind-arrow-', names = ['step', ['get', 'speed'], `${ICON}0`, ...SPEEDS.slice(1).flatMap((v, k) => [v, `${ICON}${k + 1}`])];
// Puts the arrows of a field ({ shape, u, v }, km/h) on the map as the layer `id`, under the layer `before`, or changes them. `inks`: { text, halo }.
export function drawArrows(map, id, field, { bounds, zoom, inks, before }) {
  const data = windFeatures(field, bounds, zoom, { cell: 31, max: 6000, stagger: true }), there = map.getSource(id); if (there) { there.setData(data); return; }
  SPEEDS.forEach((_, k) => { if (!map.hasImage(ICON + k)) map.addImage(ICON + k, arrowImage(k, inks), { pixelRatio: RATIO }); });
  map.addSource(id, { type: 'geojson', data });
  map.addLayer({ id, type: 'symbol', source: id, layout: { 'icon-image': names, 'icon-rotate': ['+', ['get', 'direction'], 180], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
    paint: { 'icon-opacity': ['interpolate', ['linear'], ['get', 'speed'], 2, .5, 20, .9, 40, 1] } }, before);
}
// For a legend: an arrow of each size, as on the map, over its speed. `high`: of a wind above the ground; `text(km/h)`.
export const arrowSwatches = (inks, high, text) => (high ? [20, 60, 120] : [5, 20, 60]).map(speed => {
  const span = document.createElement('span'), c = paint(classOf(speed), inks); c.className = 'arrow'; span.append(c, text(speed)); return span;
});

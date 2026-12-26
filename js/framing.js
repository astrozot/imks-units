// What an eyepiece, binoculars or a camera would show: the field of the
// equipment, and its outline at the centre of the view, in the projection of
// the chart (equidistant) or of the sky view (stereographic).
import { dot3, cross3 } from './coelum.js';

const R = Math.PI / 180;
// name, width, height (mm), the width along the top of the frame
export const SENSORS = [
  ['Full frame', 36, 24], ['APS-C', 23.5, 15.6], ['APS-C (Canon)', 22.3, 14.9], ['Micro Four Thirds', 17.3, 13], ['1-inch', 13.2, 8.8],
  ['IMX455', 36, 24], ['IMX571', 23.5, 15.7], ['IMX294', 19.1, 13], ['IMX533', 11.31, 11.31], ['IMX585', 11.2, 6.3], ['IMX678', 7.7, 4.3], ['IMX662', 5.6, 3.2],
];
export const FRAMING_DEFAULTS = Object.freeze({
  kind: 'eyepiece', telescope: 1000, aperture: 0, eyepiece: 25, apparent: 50, barlow: 1, binoculars: 6.5,
  lens: 200, reducer: 1, sensor: 'Full frame', width: 36, height: 24, up: 'north', angle: 0,
});
// (an aperture of 0 is not known)
export const FRAMING_RANGES = { telescope: [50, 20000], aperture: [20, 2000], eyepiece: [1, 100], apparent: [20, 120], barlow: [0.2, 10], binoculars: [0.5, 20],
  lens: [8, 20000], reducer: [0.2, 10], width: [1, 100], height: [1, 100], angle: [-360, 360] };
const RANGES = FRAMING_RANGES;
// Saved or typed values, each kept only if it makes sense
export function framingSettings(value = {}, previous = FRAMING_DEFAULTS) {
  const out = { ...FRAMING_DEFAULTS, ...previous };
  if (['eyepiece', 'binoculars', 'camera'].includes(value?.kind)) out.kind = value.kind;
  if (['north', 'zenith'].includes(value?.up)) out.up = value.up;
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    const x = value?.[key];
    if (typeof x === 'number' && x >= min && x <= max) out[key] = x;
  }
  if (value?.aperture === 0) out.aperture = 0;
  out.angle = ((out.angle % 360) + 360) % 360;
  if (value?.sensor === 'custom' || SENSORS.some(([name]) => name === value?.sensor)) out.sensor = value.sensor;
  const chip = SENSORS.find(([name]) => name === out.sensor);
  if (chip) [, out.width, out.height] = chip;
  return out;
}

// { round, width, height (degrees), power }: the eyepiece's field from its
// apparent field and the magnification, the camera's along the middle lines
export function framingField(s) {
  if (s.kind === 'binoculars') return { round: true, width: s.binoculars, height: s.binoculars };
  if (s.kind === 'eyepiece') {
    const power = s.telescope * s.barlow / s.eyepiece, field = Math.min(120, s.apparent / power);
    return { round: true, width: field, height: field, power };
  }
  const side = (mm) => 2 * Math.atan(mm / 2 / (s.lens * s.reducer)) / R;
  return { round: false, width: side(s.width), height: side(s.height) };
}
export const framingExtent = (f) => (f.round ? f.width : 2 * Math.atan(Math.hypot(Math.tan(f.width / 2 * R), Math.tan(f.height / 2 * R))) / R);

export const framingFieldText = (x) => (x >= 10 ? `${x.toFixed(1)}°` : x >= 1 ? `${x.toFixed(2)}°` : `${(x * 60).toFixed(x * 60 >= 10 ? 0 : 1)}′`);
const plain = (x) => String(Math.round(x * 100) / 100);
export function framingText(s) {
  const f = framingField(s);
  if (f.power) return `${plain(s.eyepiece)} mm · ${f.power < 10 ? f.power.toFixed(1) : Math.round(f.power)}× · ${framingFieldText(f.width)}`;
  return f.round ? framingFieldText(f.width) : `${plain(s.lens * s.reducer)} mm · ${framingFieldText(f.width)} × ${framingFieldText(f.height)}`;
}

// The exit pupil (mm) of a telescope of known aperture, with what is wrong with
// it: wider than a dark-adapted eye, or too narrow to show anything more
export function exitPupilText(s) {
  const { power } = framingField(s);
  if (s.kind !== 'eyepiece' || !s.aperture) return '';
  const pupil = s.aperture / power, text = `Exit pupil ${pupil.toFixed(1)} mm`;
  return pupil > 7 ? `${text}: wider than the eye’s, some light is lost` : pupil < 0.5 ? `${text}: more magnification than the telescope can use` : text;
}

// The outline, in pixels from the centre of the view (y down). rotation: the
// camera in the horizon's frame, as the scenes take it; pole: the direction
// the top of the frame is measured from (the celestial pole or the zenith),
// in the same frame; the angle turns it toward the east, or for the zenith
// the left, as position angles do. radius: skyRadius or chartRadius.
export function framingOutline(s, rotation, pole, radius, stereographic) {
  const f = framingField(s), px = (theta) => radius * (stereographic ? Math.tan(theta / 2) : theta / (Math.PI / 2));
  if (f.round) return { round: true, r: px(f.width / 2 * R) };
  const axis = rotation.slice(6), side = cross3(pole, axis), length = Math.hypot(...side);
  // on screen, toward the pole and a quarter turn from it (east is left)
  let up = [0, -1], left = [-1, 0];
  if (length > 1e-9) {
    const onScreen = (v) => [-dot3(rotation.slice(0, 3), v) / length, -dot3(rotation.slice(3, 6), v) / length];
    left = onScreen(side); up = onScreen(cross3(axis, side));
  }
  const c = Math.cos(s.angle * R), n = Math.sin(s.angle * R);
  const top = [0, 1].map((i) => c * up[i] + n * left[i]), right = [0, 1].map((i) => n * up[i] - c * left[i]);
  const X = Math.tan(f.width / 2 * R), Y = Math.tan(f.height / 2 * R);
  // straight on the sensor, so points along each side
  const point = (x, y) => {
    const h = Math.hypot(x, y), k = h ? px(Math.atan(h)) / h : 0;
    return [0, 1].map((i) => k * (x * right[i] + y * top[i]));
  };
  const points = [], STEPS = 16, corners = [[-X, Y], [X, Y], [X, -Y], [-X, -Y]];
  corners.forEach(([x0, y0], i) => {
    const [x1, y1] = corners[(i + 1) % 4];
    for (let j = 0; j < STEPS; j++) points.push(point(x0 + (x1 - x0) * j / STEPS, y0 + (y1 - y0) * j / STEPS));
  });
  return { round: false, points, top: point(0, Y), mark: point(0, Y * 0.93) };
}

const field = (key, label, step) => `<label>${label} <input type="number" inputmode="decimal" data-framing="${key}" min="${RANGES[key][0]}" max="${RANGES[key][1]}" step="${step}"></label>`;
export const framingControls = () => `<div class="coelum-selects coelum-framing-fields"><label>Equipment <select data-framing="kind"><option value="eyepiece">Telescope and eyepiece</option><option value="binoculars">Binoculars</option><option value="camera">Camera with lens or telescope</option></select></label></div>
  <div class="coelum-equipment" data-equipment-list></div>
  <div class="coelum-selects coelum-framing-fields" data-framing-kind="eyepiece">${field('telescope', 'Telescope focal length (mm)', 'any')}${field('aperture', 'Telescope aperture (mm, optional)', 'any')}${field('eyepiece', 'Eyepiece focal length (mm)', 'any')}${field('apparent', 'Apparent field of the eyepiece (°)', 'any')}${field('barlow', 'Barlow or reducer (×)', 'any')}</div>
  <div class="coelum-selects coelum-framing-fields" data-framing-kind="binoculars">${field('binoculars', 'True field (°)', 'any')}</div>
  <div class="coelum-selects coelum-framing-fields" data-framing-kind="camera">${field('lens', 'Lens or telescope focal length (mm)', 'any')}${field('reducer', 'Barlow or reducer (×)', 'any')}<label>Sensor <select data-framing="sensor">${SENSORS.map(([name, w, h]) => `<option value="${name}">${name} · ${w} × ${h} mm</option>`).join('')}<option value="custom">Custom</option></select></label><span class="coelum-framing-size" data-framing-custom>${field('width', 'Sensor width (mm)', 'any')}${field('height', 'Sensor height (mm)', 'any')}</span><label>Top of the frame <select data-framing="up"><option value="north">Celestial north</option><option value="zenith">Zenith (level camera)</option></select></label>${field('angle', 'Rotation (°, counterclockwise)', 'any')}</div>
  <p class="coelum-framing-result" data-framing-result translate="no" role="status"></p><p class="coelum-panel-note" data-framing-pupil hidden></p><button type="button" class="coelum-chip" data-framing-zoom>Zoom to the frame</button>
  <p class="coelum-panel-note">The frame stays at the centre of the view: drag the sky under it, or lock an object there. An eyepiece’s true field is its apparent field divided by the magnification, right to about 10%.</p>`;

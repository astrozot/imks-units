// How a building looks: its kind and age, colours, storeys. Open data gives
// the kind and the storeys of some (buildingheights.js) and the colour of a
// few; the rest is invented, as such houses usually are in the Alps and
// northern Italy. js/terrainrender.js draws the fronts (FRONT_GLSL).

// Kinds of the data files, and styles the fronts are drawn in. A CIVIL
// building is any that people live or work in.
export const CIVIL = 1, FLATS = 2, WORKS = 3, CHURCH = 4, SHED = 5, GREENHOUSE = 6, PUBLIC = 7;
export const STYLES = { old: 1, house: 2, flats: 3, works: 4, church: 5, shed: 6, greenhouse: 7, public: 8 };
// What is known of an outline, as 12 bits: its kind, storeys (0: not known)
// and colour (0, or 1 + its number in GIVEN).
export const packKnown = (kind = 0, storeys = 0, colour = 0) => kind | Math.min(31, storeys) << 3 | colour << 8;
const unpackKnown = v => ({ kind: v & 7, storeys: v >> 3 & 31, colour: v >> 8 });

// Colours against a wall that sends back 42 % of the light, 1 = that much.
const GIVEN = [[1.4, 1.4, 1.38], [1.3, 1.22, 1], [1.32, 1.12, .7], [1.2, .92, .55], [1.2, .78, .5], [1.18, .85, .72], [.95, .5, .38], [.6, .4, .28], [1, .98, .94], [.7, .7, .7], [.75, .9, 1.1], [.85, 1, .72], [1.05, .95, .78], [.35, .35, .36], [1.12, 1.05, .92]];
const NAMES = { white: '#fff', ivory: '#fffff0', beige: '#f5f5dc', cream: '#fffdd0', yellow: '#ffe060', lightyellow: '#ffffe0', orange: '#ffa500', red: '#c04030', maroon: '#800000', brown: '#8b5a3b', pink: '#ffc0cb', salmon: '#fa8072', gray: '#808080', grey: '#808080', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', silver: '#c0c0c0', darkgray: '#606060', darkgrey: '#606060', black: '#303030', blue: '#6080c0', lightblue: '#add8e6', green: '#70a060', lightgreen: '#a8d8a0', tan: '#d2b48c' };
// The nearest of them to a colour of OpenStreetMap: its number + 1, or 0.
export function givenColour(text) {
  const hex = NAMES[String(text ?? '').toLowerCase()] ?? text, m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return 0;
  const digits = m[1].length === 3 ? [...m[1]].map(c => c + c) : m[1].match(/../g), c = digits.map(d => parseInt(d, 16) / 255), screen = v => Math.min(1, (v * .42 / .59) ** (1 / 2.2));
  let best = 0, near = Infinity;
  GIVEN.forEach((g, k) => { const d = g.reduce((s, v, i) => s + (screen(v) - c[i]) ** 2, 0); if (d < near) { near = d; best = k + 1; } });
  return best;
}
const PAINTS = {
  old: [[1.2, .93, .57], [1.28, 1.1, .72], [1.18, .86, .7], [1.12, .74, .56], [1.27, 1.16, .93], [.95, .58, .44], [1, .93, .82], [.98, 1, .8], [1.3, 1.26, 1.17], [1.22, 1.02, .8], [.86, .8, .7]],
  house: [[1.38, 1.36, 1.3], [1.36, 1.32, 1.22], [1.34, 1.24, 1.02], [1.3, 1.16, .8], [1.28, 1.02, .8], [1.12, 1.1, 1.06], [1.24, 1.02, .66], [1.18, .88, .72], [1.1, 1.14, .96]],
  flats: [[1.34, 1.33, 1.3], [1.08, 1.06, 1.02], [1.2, 1.12, .96], [1.28, 1.2, 1], [1.12, .8, .6], [1.22, 1, .68], [.86, .82, .76], [1.24, 1.16, 1.1]],
  works: [[1.05, 1.05, 1.04], [1.28, 1.28, 1.26], [.82, .81, .77], [.68, .77, .86], [1.12, 1.04, .88], [.92, .9, .86]],
  church: [[1.1, 1.03, .9], [1.3, 1.27, 1.18], [1.24, 1.13, .9], [.94, .9, .82]],
  shed: [[.52, .37, .25], [.4, .31, .24], [.62, .57, .5], [.95, .9, .82], [.7, .5, .34]],
  greenhouse: [[1, 1.12, 1.12]],
  public: [[1.24, 1, .64], [1.28, 1.2, .98], [1.34, 1.32, 1.28], [1.04, 1.02, .98], [1, .62, .46], [1.16, .9, .72]]
};
const SHUTTERS = [[.13, .27, .19], [.2, .32, .24], [.36, .22, .13], [.45, .3, .18], [.5, .5, .46], [.3, .33, .36], [.42, .14, .1]];
// Roof shades of nightlights.js roofCode: tiles bright, faded and brown, grey sheet.
const ROOFINGS = { old: [0, 1, 1, 2], house: [0, 0, 1, 2, 2], flats: [0, 1, 2, 2, 3], works: [3], church: [1, 2, 3], shed: [1, 2, 2, 3], greenhouse: [3], public: [0, 1, 2, 3] };

// As 0xRRGGBB, 255 = 1.5.
const packColour = (c, light = 1) => c.reduce((s, v) => s * 256 + Math.round(Math.max(0, Math.min(1, v * light / 1.5)) * 255), 0);
// crowd: the share of the ground around that is built on; chance(k): random
// numbers of the building. → its style, by name.
export function styleOf({ kind, area, height, crowd }, chance) {
  if (kind === WORKS || kind === CHURCH || kind === SHED || kind === GREENHOUSE || kind === PUBLIC) return { [WORKS]: 'works', [CHURCH]: 'church', [SHED]: 'shed', [GREENHOUSE]: 'greenhouse', [PUBLIC]: 'public' }[kind];
  if (area < 45 && height < 5.5) return 'shed';
  if (crowd > .3 + .08 * chance(3) && height < 26) return 'old';
  if (kind === FLATS) return 'flats';
  if (!kind && area > 1200 && height < 14) return 'works';
  return height > 14.5 || area > 420 ? 'flats' : 'house';
}
export const roofingOf = (style, chance) => { const all = ROOFINGS[style]; return all[Math.floor(chance(5) * all.length)]; };
// Storeys, from the height to the top of the roof: as 3,400 buildings of
// Trentino have them in OpenStreetMap: 3.7 m each, and 3 m for the roof and
// the foot; more where the town is old.
export const storeysOf = (height, crowd = 0) => Math.max(1, Math.round((height - 3) / (3.7 + .8 * Math.max(0, Math.min(1, (crowd - .25) / .2)))));
// What FRONT_GLSL needs of a building whose eaves are `eaves` m above the
// ground: [style, storeys, m a storey, m from the eaves down to the storeys
// below, wall colour, second colour (shutters, balconies)].
export function frontOf(known, { style, height, eaves, crowd }, chance) {
  const { storeys, colour } = unpackKnown(known), paints = PAINTS[style], paint = colour ? GIVEN[colour - 1] : paints[Math.floor(chance(4) * paints.length)];
  let count = storeys || storeysOf(height, crowd);
  // The strip under the eaves, where the attic is, in storeys.
  const attic = style === 'flats' || style === 'public' ? .15 : .35; let storey = eaves / (count + attic);
  while (count > 1 && storey < 2.6) storey = eaves / (--count + attic);
  storey = Math.min(storey, style === 'old' || style === 'public' ? 5 : 4);
  if (style === 'works' || style === 'church' || style === 'shed' || style === 'greenhouse') { count = 1; storey = Math.max(1, eaves - .5); }
  const light = .88 + .22 * chance(6);
  return [STYLES[style], count, storey, Math.max(.3, Math.min(eaves - count * storey, 2.4)), packColour(paint, light), packColour(style === 'flats' ? paint.map(v => v * .8 + .28) : SHUTTERS[Math.floor(chance(7) * SHUTTERS.length)])];
}

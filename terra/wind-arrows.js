// The shape of the wind's arrows, for Terra's map and Aer's: slender, longer and a little wider the stronger the wind, up to some
// 150 km/h, on one scale for the ground and for all heights.

// From these speeds (km/h) on an arrow of its own; the first is a dot.
export const SPEEDS = [0, 2, 7, 12, 17, 23, 31, 41, 52, 68, 88, 110, 130, 150];
export const RATIO = 3;
const BOX = 38;
// How long an arrow is, in pixels.
export const arrowLength = speed => Math.min(33, 5 + 1.25 * speed ** .62);
export const classOf = speed => SPEEDS.findLastIndex(v => speed >= v);
const middle = k => SPEEDS[k] + ((SPEEDS[k + 1] ?? SPEEDS[k]) - SPEEDS[k]) / 2;
// The arrow of a class, pointing up, in the middle of a square of BOX pixels, in the colour `text` with a rim `halo` and, for a map of any
// colours, a thin line `edge` around that.
export function paint(k, { text, halo, edge = null }) {
  const c = Object.assign(document.createElement('canvas'), { width: BOX * RATIO, height: BOX * RATIO }), g = c.getContext('2d'); g.scale(RATIO, RATIO); g.translate(BOX / 2, BOX / 2); g.lineJoin = 'round';
  g.beginPath();
  if (!k) g.arc(0, 0, 1.1, 0, 7);
  else {
    const speed = middle(k), half = arrowLength(speed) / 2, big = Math.min(1, speed / 120), head = 4.6 + 4.4 * big, wide = 2.3 + 2.1 * big, neck = .55 + .55 * big, notch = -half + head * .74;
    g.moveTo(0, -half); g.lineTo(wide, -half + head); g.lineTo(neck, notch); g.lineTo(.3, half); g.lineTo(-.3, half); g.lineTo(-neck, notch); g.lineTo(-wide, -half + head); g.closePath();
  }
  if (edge) { g.strokeStyle = edge; g.lineWidth = 3.6; g.stroke(); }
  g.globalAlpha = edge ? 1 : .7; g.strokeStyle = halo; g.lineWidth = 2; g.stroke(); g.globalAlpha = 1; g.fillStyle = text; g.fill();
  return c;
}
// The same as an image for the map, to be added with `pixelRatio: RATIO`.
export const arrowImage = (k, inks) => paint(k, inks).getContext('2d').getImageData(0, 0, BOX * RATIO, BOX * RATIO);

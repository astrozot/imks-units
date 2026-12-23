// The horizon and the air an event is seen through, for the Events panel's
// "Use my horizon and conditions": the local skyline (terrain: its apparent
// altitude, degrees, at an azimuth; null, a level horizon) and the air at the
// eye (temperature, °C; pressure, hPa, null from the elevation), ray-traced
// as a standard atmosphere from those values. The forecast's surface layer
// is left out: it belongs to its hour, not to an event months away.
import { horizontal } from './astro.js';
import { refraction } from './archaeo.js';

const RAD = Math.PI / 180;
const RADII = { sun: 695700, moon: 1737.4 };
// each skyline has a number, so results computed with another are not reused
const skylines = new WeakMap();
let skylineCount = 0;
const skylineKey = (terrain) => {
  if (!terrain) return 'level';
  if (!skylines.has(terrain)) skylines.set(terrain, ++skylineCount);
  return `skyline ${skylines.get(terrain)}`;
};
export const eventSkyKey = ({ place, terrain = null, temperature = 10, pressure = null }) => `${place.join(',')}|${skylineKey(terrain)}|${temperature}|${pressure}`;

export function eventSky({ place, terrain = null, temperature = 10, pressure = null }) {
  const height = place[2] || 0, settings = { temperature, pressure };
  const seen = (alt) => alt + refraction(alt, height, settings);
  // At the time t: the true altitude and the azimuth, the altitude of the
  // skyline there, how far the upper limb (Sun, Moon) or the point stands
  // above it (above, degrees), and what hides it: null, "horizon" or "skyline"
  const look = (body, t) => {
    const h = horizontal(body, t, place), top = seen(h.alt + (RADII[body] ? Math.asin(RADII[body] / h.dist) / RAD : 0));
    const skyline = terrain ? terrain(h.az) : 0, above = top - skyline;
    return { alt: h.alt, az: h.az, skyline, above, hidden: above > 0 ? null : top <= 0 ? 'horizon' : 'skyline' };
  };
  return {
    key: eventSkyKey({ place, terrain, temperature, pressure }), place, terrain, settings, look,
    clear: (body, t) => look(body, t).above > 0,
    // When a body is in view between two times: [[from, to], …]. A minute a
    // step (a quarter of a degree of the sky's turn), the edges to 0.5 s.
    spans(body, from, to, step = 60) {
      const up = (t) => look(body, t).above > 0, out = [];
      const edge = (a, b, first) => {
        while (b - a > 0.5) { const m = (a + b) / 2; if (up(m) === first) a = m; else b = m; }
        return (a + b) / 2;
      };
      let a = from, was = up(from), start = was ? from : null;
      while (a < to) {
        const b = Math.min(to, a + step), now = up(b);
        if (now !== was) { const x = edge(a, b, was); if (now) start = x; else { out.push([start, x]); start = null; } }
        a = b; was = now;
      }
      if (start !== null) out.push([start, to]);
      return out;
    },
  };
}
// What hides a body, in words
export const HIDDEN = { horizon: 'below the horizon', skyline: 'behind the skyline' };

// The usual weather symbols (SVG), for a WMO code by day or night.
import { weatherKind } from '../js/weather.js';

const SUN = '<circle cx="16" cy="16" r="6.5" fill="#f3a712"/><path d="M16 3v4M16 25v4M3 16h4M25 16h4M7 7l2.6 2.6M22.4 22.4 25 25M25 7l-2.6 2.6M9.6 22.4 7 25" stroke="#f3a712" stroke-width="2.4" stroke-linecap="round"/>';
const MOON = '<path d="M21 20A9 9 0 0 1 12.500 7 9.500 9.500 0 1 0 25 19a9 9 0 0 1-4 1Z" fill="#8fa2c4"/>';
const cloud = (fill = '#93a1ad', dy = 0) => `<path transform="translate(0 ${dy})" d="M9 24a5.500 5.500 0 0 1 0-11 8 8 0 0 1 15-1 6 6 0 0 1-1 12Z" fill="${fill}"/>`;
const marks = body => [10, 16, 22].map(body).join('');
const DROPS = marks(x => `<path d="m${x + 1} 23-2 6" stroke="#3c8fe0" stroke-width="2.400" stroke-linecap="round"/>`);
const FLAKES = marks(x => `<circle cx="${x}" cy="26" r="1.900" fill="#74b6e8"/>`);
const BOTH = `<path d="m11 23-2 6M23 23l-2 6" stroke="#3c8fe0" stroke-width="2.400" stroke-linecap="round"/><circle cx="16" cy="26" r="1.900" fill="#74b6e8"/>`;
const small = body => `<g transform="translate(9 -3) scale(.75)">${body}</g>`;
export function symbol(code, day = true) {
  const star = day ? SUN : MOON, wet = cloud('#7f8e9b', -5), { kind } = weatherKind(code);
  const body = {
    clear: star,
    'mostly-clear': `${star}<g transform="translate(0 9) scale(.6)">${cloud()}</g>`,
    'partly-cloudy': small(star) + cloud('#a9b5bf', 3),
    overcast: cloud(),
    fog: '<path d="M5 11h22M7 16h18M5 21h22" stroke="#93a1ad" stroke-width="2.600" stroke-linecap="round"/>',
    drizzle: wet + DROPS, rain: wet + DROPS, showers: small(star) + wet + DROPS, snow: wet + FLAKES, sleet: wet + BOTH,
    thunder: `${wet}<path d="m17 18-4 7h4l-2 6 6-8h-4l2-5Z" fill="#f3a712"/>`,
  }[kind];
  return `<svg viewBox="0 0 32 32" aria-hidden="true">${body ?? ''}</svg>`;
}

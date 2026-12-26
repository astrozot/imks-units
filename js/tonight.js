// What is worth looking at in one observing night, for the almanac: the Moon,
// the planets, the deep-sky objects of the built-in list, some double stars
// and the comets within reach (comets.js). Each is followed through the night as on its card
// (detailnight.js), then ranked for the eye, binoculars or a small telescope.
import { skyFrame, findObject } from './coelum.js';
import { horizontal } from './astro.js';
import { builtinDeepNames } from './deepcatalog.js';
import { objectNight } from './detailnight.js';
import { forecastAt } from './weather.js';

export const AIDS = ['eye', 'binoculars', 'telescope'];
// The faintest magnitude worth trying, in a dark sky
const LIMITS = { eye: 4.8, binoculars: 7.5, telescope: 10.5 }, FAINTEST = 14;
// The telescope's is for an aperture of 80 mm; another (mm, 0 if not known)
// gathers light with its area
const reach = (aid, aperture) => LIMITS[aid] + (aid === 'telescope' && aperture ? 5 * Math.log10(aperture / 80) : 0);

// [name, separation (arcseconds), magnitudes]: easy or colourful pairs, their
// last measures in the Washington Double Star Catalog (WDS, December 2026).
export const DOUBLES = [
  ['Mizar', 709, 2.2, 4.0], ['Algedi', 381, 3.7, 4.3], ['Mizar', 14.4, 2.2, 3.9], ['Albireo', 34.3, 3.2, 4.7],
  ['ν² Dra', 62.2, 4.9, 4.9], ['Mintaka', 51.8, 2.4, 6.8], ['ζ¹ Lyr', 43.7, 4.3, 5.6], ['γ² Vel', 41.2, 1.8, 4.1],
  ['δ Cep', 41, 4.2, 6.1], ['61 Cygni A', 32, 5.4, 6.1], ['Alya', 22.4, 4.6, 4.9], ['Cor Caroli', 19.2, 2.9, 5.5],
  ['Acrab', 13.7, 2.6, 4.5], ['Achird', 13.5, 3.5, 7.4], ['Rigel', 9.4, 0.3, 6.8], ['γ² Del', 8.5, 4.4, 5.0],
  ['Almach', 8.3, 2.3, 5.0], ['Acamar', 8.2, 3.2, 4.1], ['Mesarthim', 7.2, 4.5, 4.6], ['β Mon', 7.1, 4.6, 5.0],
  ['Castor', 5.7, 1.9, 3.0], ['Rasalgethi', 4.9, 3.5, 5.4], ['Algieba', 4.8, 2.4, 3.6], ['Acrux', 3.5, 1.3, 1.6], ['Izar', 2.9, 2.6, 4.8],
];
const SPLIT = { eye: [240, Infinity], binoculars: [30, Infinity], telescope: [2, 60] };

const PLANETS = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
// How much there is to see of each, beyond its light
const SIGHT = {
  eye: { moon: 1.2, venus: 1.2, jupiter: 1.2, saturn: 0.9, mars: 0.9, mercury: 0.7 },
  binoculars: { moon: 1.5, venus: 0.8, jupiter: 1.2, saturn: 0.7, mars: 0.7, mercury: 0.6, uranus: 0.2 },
  telescope: { moon: 1.6, venus: 0.9, jupiter: 1.8, saturn: 1.8, mars: 0.9, mercury: 0.4, uranus: 0.3, neptune: 0.2 },
};
// The finest of their kind
const SHOWPIECES = new Set(['M8', 'M11', 'M13', 'M22', 'M27', 'M31', 'M42', 'M45', 'M51', 'M57', 'NGC 104', 'NGC 869', 'NGC 3372', 'NGC 5139', 'Albireo']);
const kindOf = (o) => (o.body === 'moon' ? 'moon' : PLANETS.includes(o.body) ? 'planet' : o.body === 'comet' ? 'comet'
  : /galax/.test(o.type) ? 'galaxy' : /cluster|star cloud/.test(o.type) ? 'cluster' : 'nebula');
// How much moonlight, light pollution and twilight drown it: clusters are
// seen by their stars, galaxies and nebulae by a faint glow
const GLOW = { galaxy: 1, nebula: 1, comet: 1, cluster: 0.4 };

// Catalogue magnitudes flatter the large nebulae and supernova remnants: but
// for Messier's and these two they want a filter or a camera. NGC 884 is the
// other half of the Double Cluster.
const BRIGHT_NEBULAE = new Set(['NGC 3372', 'NGC 2070']);
const skipped = (o) => ['NGC 884', 'IC 5146'].includes(o.name) || /^(star|object|double star)$/.test(o.type)
  || (/^(nebula|H II region|reflection nebula|supernova remnant)$/.test(o.type) && !/^M\d/.test(o.name) && !BRIGHT_NEBULAE.has(o.name));

export function tonightCandidates(frame) {
  const list = frame.bodies.filter((o) => (o.body === 'moon' || PLANETS.includes(o.body) || o.body === 'comet') && !o.outOfRange && Number.isFinite(o.mag))
    .map((o) => ({ o, kind: kindOf(o) }));
  for (const o of frame.deep) {
    if (!builtinDeepNames.has(o.name) || !Number.isFinite(o.mag) || o.mag > FAINTEST || skipped(o)) continue;
    list.push({ o, kind: kindOf(o) });
  }
  for (const [name, separation, first, second] of DOUBLES) {
    const o = findObject(frame, name);
    if (o) list.push({ o, kind: 'double', separation, magnitudes: [first, second] });
  }
  return list;
}

// Extra magnitudes the object must overcome: the Moon (its light and nearness,
// at the highest moment), light pollution, a twilight that never ends
export function drowning({ kind, night }, lightPollution = 0) {
  const { best, limit } = night, moon = best.moon;
  const moonlight = moon?.up ? 2.5 * moon.fraction ** 2 * (1 - 0.5 * Math.min(1, moon.separation / 90)) : 0;
  return { moonlight: moonlight * (GLOW[kind] || 0), total: (GLOW[kind] || 0) * (moonlight + 0.35 * lightPollution + (18 + limit) / 6) };
}

// How good a sight it is, or null where it cannot be seen that way. Height
// and hours count for all; light is measured against what the instrument shows.
export function tonightScore(candidate, aid, lightPollution = 0, aperture = 0) {
  const { o, kind, separation, magnitudes, night } = candidate, { best } = night;
  const wanderer = kind === 'moon' || kind === 'planet' || kind === 'comet';
  if (!best || best.alt < (wanderer ? 5 : 10)) return null;
  if (kind === 'double' && (separation < SPLIT[aid][0] || separation > SPLIT[aid][1])) return null;
  // (a little more than the Dawes limit, 116″ over the aperture)
  if (kind === 'double' && aid === 'telescope' && aperture && separation < 150 / aperture) return null;
  const sine = Math.max(0.05, Math.sin(best.alt * Math.PI / 180));
  const drowned = drowning(candidate, lightPollution).total;
  let margin = reach(aid, aperture) - (magnitudes ? magnitudes[1] : o.mag) - 0.2 * (1 / sine - 1) - drowned;
  // light spread thin: magnitudes per square arcminute above 13
  if ((kind === 'galaxy' || kind === 'nebula') && o.size?.[0]) margin -= 0.7 * Math.max(0, o.mag + 2.5 * Math.log10(Math.PI / 4 * o.size[0] * (o.size[1] || o.size[0])) - 13);
  if (margin < 0) return null;
  const famous = (SHOWPIECES.has(o.name) ? 0.5 : 0) + (/^M\d/.test(o.name) ? 0.2 : 0) + (kind !== 'planet' && (o.description || '').split(' · ').some((s) => /[a-z]{3}/.test(s) && !/\d/.test(s)) ? 0.4 : 0);
  // (a bright comet is rare: worth the place even low in the sky)
  const sight = SIGHT[aid][o.body] ?? (kind === 'comet' ? (o.bright ? 1.7 : 0.8) : kind === 'double' ? 0.3 + (SHOWPIECES.has(o.name) ? 0.5 : 0) : famous);
  return 2 * sine + Math.min(1, (best.end - best.start) / 4 / 3600) + Math.min(1.2, margin / 3) + sight - 0.4 * drowned;
}

// The view an object asks of an eyepiece or binoculars (bestSetup in
// equipment.js): the field (degrees) that holds it with some sky around, and
// the magnifications worth using. A pair of stars wants to be seen 8′ apart;
// faint glows fade when magnified; the air rarely lets more than 200× through.
// pupil: the narrowest exit pupil (mm) that still shows it well.
export function wantedView({ o, kind, separation }) {
  if (kind === 'double') return { field: 0, least: Math.min(200, Math.max(30, 480 / separation)), most: 200 };
  if (kind === 'planet') return { field: 0, most: 200 };
  if (kind === 'moon') return { field: 0.65, most: 200 };
  if (kind === 'comet') return { field: 1, most: 60, pupil: 2 };
  return { field: 1.5 * (o.size?.[0] || 0) / 60, size: (o.size?.[0] || 0) / 60, ...(kind === 'cluster' ? { most: 150, pupil: 1 } : { most: 120, pupil: 1.5 }) };
}

// The best of a kind, not all of them: at most `each` clusters, galaxies…
export function rankTonight(candidates, aid, { lightPollution = 0, aperture = 0, each = 4 } = {}) {
  const count = {}, seen = new Set();
  return candidates.map((c) => ({ ...c, score: tonightScore(c, aid, lightPollution, aperture) })).filter((c) => c.score !== null && c.score >= 2)
    .sort((a, b) => b.score - a.score || a.o.name.localeCompare(b.o.name))
    .filter((c) => {
      if (seen.has(c.o.name)) return false;
      seen.add(c.o.name);
      return c.kind === 'planet' || c.kind === 'moon' || (count[c.kind] = (count[c.kind] || 0) + 1) <= each;
    });
}

// The first rows of the list; a bright comet is always among them, last if
// its score alone would leave it out.
export function firstRows(ranked, count) {
  const rows = ranked.slice(0, count), comets = ranked.slice(count).filter((c) => c.kind === 'comet' && c.o.bright);
  return [...rows.slice(0, count - comets.length), ...comets];
}

// Follows every candidate through the night. Fixed objects are sampled every
// 20 minutes, enough to rank them; refine() then gives those shown the card's
// own calculation. options.stopped() ends the work (null is returned).
export async function tonight(start, end, place, terrain = null, { settings = null, stopped = () => false, pause = () => new Promise((resolve) => setTimeout(resolve, 0)) } = {}) {
  const suns = new Map(), STOP = {};
  const sunAltitude = (t) => { let alt = suns.get(t); if (alt === undefined) suns.set(t, alt = horizontal('sun', t, place).alt); return alt; };
  // hand the page back every few milliseconds, not at every object
  let last = performance.now();
  const yieldTask = async () => {
    if (performance.now() - last > 12) { await pause(); last = performance.now(); }
    if (stopped()) throw STOP;
  };
  const follow = (o, step) => objectNight(o, start, end, place, terrain, { settings, sunAltitude, yieldTask, step });
  const candidates = [], fine = (c) => c.kind === 'moon' || c.kind === 'planet' || c.kind === 'comet';
  try {
    for (const c of tonightCandidates(skyFrame((start + end) / 2, place))) {
      await yieldTask();
      try { candidates.push({ ...c, night: await follow(c.o, fine(c) ? 120 : 1200) }); }
      catch (e) { if (e === STOP) throw e; /* no position at this date */ }
    }
  } catch (e) { if (e === STOP) return null; throw e; }
  const refined = new Map();
  return { start, end, candidates,
    async refine(c) {
      if (fine(c)) return c;
      try {
        if (!refined.has(c.o.name)) refined.set(c.o.name, await follow(c.o, 120));
      } catch (e) { if (e === STOP) return null; throw e; }
      return { ...c, night: refined.get(c.o.name) };
    },
    dark: darkHours(start, end, sunAltitude) };
}

// Every quarter of an hour of darkness (to −12°, or −6° where there is no more)
export function darkHours(start, end, sunAltitude) {
  const times = [];
  for (let t = start; t <= end; t += 900) times.push([t, sunAltitude(t)]);
  for (const limit of [-12, -6]) { const dark = times.filter(([, alt]) => alt < limit); if (dark.length) return dark.map(([t]) => t); }
  return [];
}

// The forecast's cloud cover in the dark hours: { mean, least, t } in percent,
// or null unless it covers them nearly all
export function nightClouds(forecast, dark) {
  const known = dark.map((t) => ({ t, cloud: forecastAt(forecast, t * 1000)?.cloud })).filter((x) => Number.isFinite(x.cloud));
  if (!known.length || known.length < 0.9 * dark.length) return null;
  const least = known.reduce((a, b) => (b.cloud < a.cloud ? b : a));
  return { mean: known.reduce((sum, x) => sum + x.cloud, 0) / known.length, least: least.cloud, t: least.t };
}

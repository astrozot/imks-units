// The panorama's sky: Coelum's physical scattering model (the same one the
// terrain's haze uses, so distant ridges meet a matching horizon), the Sun
// and the Moon with its phase, the bright planets and the stars to V 6 from
// Coelum's ephemerides. Drawn on a canvas that the terrain renderer uses as
// its opaque backdrop, so everything here stays behind the mountains.
import { atLeast } from '../js/textsize.js';
import { physicalSky, skyRadiance, sourceTransmission, columnTransmission, EARTH_RADIUS } from '../js/scattering.js';
import { createCloudRenderer, cloudShade } from '../js/cloudlayer.js';
import { lightVector } from '../js/terrainmesh.js';
import { horizontal, magnitude, aspect, siderealTime, precessVector, centuries } from '../js/astro.js';
import { STARS } from './stars.js';
import { t } from '../js/i18n.js';
import { setWeatherRefraction, refractionAt, currentTable, tableToward, rayColumns } from '../js/refraction.js';
import { drawRefractedSun, drawRefractedRows, discFrame, addedLight } from '../js/refracteddisc.js';

const RAD = Math.PI / 180;
const BODIES = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus'];
const NAMES = { mercury: 'Mercury', venus: 'Venus', mars: 'Mars', jupiter: 'Jupiter', saturn: 'Saturn', uranus: 'Uranus' };
const PLANET_RGB = { mercury: [230, 218, 205], venus: [255, 250, 232], mars: [255, 190, 150], jupiter: [255, 240, 218], saturn: [252, 236, 196], uranus: [200, 238, 236] };
// Sky table: radiance every 5° of azimuth, denser in altitude near the horizon.
const ALTS = [-8, -4, -2, -1, -0.5, 0, 0.5, 1, 2, 3, 4.5, 6, 8, 10.5, 13.5, 17, 21, 26, 32, 39, 47, 56, 66, 77, 90];
const AZ_STEP = 5, COLS = 360 / AZ_STEP + 1, ROWS = ALTS.length;
const ROW_OF = new Float32Array(721); // altitude (−90…90 in 0.25° steps) to fractional row
for (let i = 0; i <= 720; i++) {
  const a = i / 4 - 90;
  if (a <= ALTS[0]) ROW_OF[i] = 0;
  else if (a >= 90) ROW_OF[i] = ROWS - 1;
  else { let j = 0; while (ALTS[j + 1] < a) j++; ROW_OF[i] = j + (a - ALTS[j]) / (ALTS[j + 1] - ALTS[j]); }
}
const rowOf = alt => { const x = Math.max(0, Math.min(720, (alt + 90) * 4)), i = Math.min(719, Math.floor(x)); return ROW_OF[i] + (ROW_OF[i + 1] - ROW_OF[i]) * (x - i); };
// The table's altitudes are measured from the true horizon, which an
// elevated eye sees `dip` degrees below eye level (1.4° from 2000 m), so the
// rows stay dense where the sky meets the ground. The offset fades out by
// 10° up. tableAlt: view altitude → table altitude; viewAlt: the inverse.
const FADE = 10;
const tableAlt = (alt, dip) => alt >= FADE ? alt : alt >= 0 ? dip + alt * (1 - dip / FADE) : alt + dip;
const viewAlt = (t, dip) => t >= FADE ? t : t >= dip ? (t - dip) / (1 - dip / FADE) : t - dip;
const dipOf = h => Math.acos(EARTH_RADIUS / (EARTH_RADIUS + Math.max(0, h))) / RAD;
// Night-sky floor and display curve of the terrain shader (atmBackground).
// The floor is a display choice (a moonless night is not drawn black) and
// lies ~130 times above the real natural night sky (~2e-4 cd/m², ~1.3e-9 of
// the Sun's illuminance per steradian). For the stars the twilight is compared
// with the real night sky, the floor and skyglow scaled down to match it.
const FLOOR = [1e-7, 1.8e-7, 2.4e-7], DARK_SKY = 1.3e-9, FLOOR_TO_DARK = DARK_SKY / 1.7e-7;
const SRGB = new Uint8ClampedArray(1025);
for (let i = 0; i <= 1024; i++) { const x = i / 1024; SRGB[i] = Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)); }
const display = X => SRGB[Math.round(1024 * (1 - Math.exp(-Math.max(0, X))))];
const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// Kasten & Young air mass, for the dimming of stars near the horizon.
const airmass = alt => 1 / (Math.sin(Math.max(alt, 0) * RAD) + 0.50572 * (Math.max(alt, 0) + 6.07995) ** -1.6364);
// B−V to colour (as Coelum's chart, a little less saturated).
const BV = [[-0.4, [155, 178, 255]], [-0.1, [175, 196, 255]], [0.15, [212, 222, 255]], [0.4, [245, 245, 255]], [0.65, [255, 244, 228]], [0.9, [255, 228, 196]], [1.3, [255, 206, 156]], [2, [255, 180, 110]]];
const bvRGB = bv => {
  let i = 1; while (i < BV.length - 1 && bv > BV[i][0]) i++;
  const [a, ca] = BV[i - 1], [b, cb] = BV[i], u = Math.max(0, Math.min(1, (bv - a) / (b - a)));
  return ca.map((x, k) => Math.round(x + (cb[k] - x) * u));
};
const STAR_COUNT = STARS.length / 4, STAR_COLOR = Array.from({ length: STAR_COUNT }, (_, i) => `${bvRGB(STARS[i * 4 + 3]).join(',')}`);
// Their directions (J2000, equatorial).
const STAR_J2000 = new Float64Array(STAR_COUNT * 3);
for (let i = 0; i < STAR_COUNT; i++) { const ra = STARS[i * 4] * RAD, dec = STARS[i * 4 + 1] * RAD; STAR_J2000.set([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)], i * 3); }

let moonImage = null;
// Weather sources, numbered for the sky's cache key.
const sourceIds = new WeakMap();
let nextSource = 1;
const sourceId = w => { if (!sourceIds.has(w)) sourceIds.set(w, nextSource++); return sourceIds.get(w); };
if (typeof Image !== 'undefined') { const img = new Image(); img.onload = () => { moonImage = img; }; img.src = new URL('../img/moon.webp', import.meta.url).href; }

// J2000 equatorial unit vectors to east/north/up at time t (Unix seconds):
// precession to the equator of date, the hour angle, then the horizon.
// Nutation and aberration (under 40") are left out.
export function starMatrix(t, place, { precess = true } = {}) {
  const T = centuries(t), P = precess ? [precessVector([1, 0, 0], T), precessVector([0, 1, 0], T), precessVector([0, 0, 1], T)] : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const lst = siderealTime(t, place[1]) * RAD, sl = Math.sin(lst), cl = Math.cos(lst), sp = Math.sin(place[0] * RAD), cp = Math.cos(place[0] * RAD);
  const M = new Float64Array(9);
  for (let c = 0; c < 3; c++) {
    const [x, y, z] = P[c], hx = x * cl + y * sl, hy = -x * sl + y * cl; // hour-angle frame, x toward the meridian
    M[c] = hy; M[3 + c] = -sp * hx + cp * z; M[6 + c] = cp * hx + sp * z;
  }
  return M;
}

export function createSky() {
  const canvas = document.createElement('canvas'), low = document.createElement('canvas');
  const starVectors = new Float32Array(STAR_COUNT * 3), starMargin = new Float32Array(STAR_COUNT), starPlaced = new Uint8Array(STAR_COUNT);
  let state = null, version = 0, buffer = null, cloudRenderer = null;

  // Sky radiance (exposed, linear) and luminance (physical) in each table cell,
  // computed when first looked up: a view shows a small part of the sky, and
  // while time runs every frame has a new one.
  // shade: cloudShade() of the forecast clouds (the air under them is lit
  // by what they let through), or null.
  function skyTable(sky, sunVector, moonVector, sun, moon, shade = null, air = null) {
    const X = new Float32Array(COLS * ROWS * 3), Y = new Float32Array(COLS * ROWS);
    // Lambertian ground under the sky's diffuse light and the direct Sun/Moon.
    const albedo = [0.1, 0.11, 0.07], T = [0, 0, 0], ground = [0, 0, 0], under = shade?.length ? shade[shade.length - 1] : { direct: 1, diffuse: 1 };
    for (const [o, v, flux] of [[sun, sunVector, sky.solarFlux], [moon, moonVector, sky.moonFlux]]) {
      if (!flux || o.trueAlt <= 0) continue;
      sourceTransmission(sky.medium, sky.height, v[2], true, T);
      for (let k = 0; k < 3; k++) ground[k] += flux * T[k] * v[2] * under.direct;
    }
    for (let k = 0; k < 3; k++) ground[k] = albedo[k] / Math.PI * (ground[k] + sky.irradiance[k] * under.diffuse);
    // ALTS are altitudes above the apparent horizon (see tableAlt), where
    // the refracted rays meet the sea (refraction.js); the sky's own rays
    // are straight, so they stay above the geometric horizon.
    const dip = -currentTable(sky.height, air).horizon / RAD, geometric = dipOf(sky.height);
    const known = new Uint8Array(COLS * ROWS), lost = 10 ** (3.8 * Math.sqrt(sky.pollution) / 1.25) - 1;
    const fill = o => {
      known[o] = 1;
      const j = Math.floor(o / COLS), i = o - j * COLS;
      // The row at the true horizon looks just above it: a ray exactly at
      // the dip grazes the ground and returns almost no light, which spread
      // as a dark band between the sea and the sky.
      const alt = ALTS[j], view = alt >= 0 ? Math.max(viewAlt(alt, dip), -geometric + 0.002) : Math.max(viewAlt(Math.max(alt, -0.3), dip), -geometric - 0.3);
      const L = skyRadiance(sky, lightVector(i * AZ_STEP, view), Infinity, shade);
      // Below the true horizon (only seen under the nearest terrain): ground,
      // lightly hazed. Between eye level and the horizon the view still
      // crosses hundreds of kilometres of air: sky, not ground.
      const g = Math.max(0, Math.min(1, -alt / 2)), light = [0, 0, 0], night = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        light[k] = L[k] * (1 - 0.97 * g) + ground[k] * g;
        night[k] = FLOOR[k] + sky.pollution * [3e-6, 2.3e-6, 1.6e-6][k] * (1 + 3 * Math.exp(-Math.max(alt, 0) / 8.6));
        // Never darker than the moonless night sky, so silhouettes stay visible.
        X[o * 3 + k] = Math.max((light[k] + night[k]) * sky.exposure, FLOOR[k] * 40000);
      }
      // Physical luminance for the stars (see FLOOR); light pollution takes as
      // much from the faintest one overhead as in Coelum (skyLight, skyglow.js).
      Y[o] = luminance(...light) + luminance(...FLOOR) * FLOOR_TO_DARK * (1 + lost * (1 + 3 * Math.exp(-Math.max(alt, 0) / 8.6)));
    };
    return { X, Y, dip, known, fill };
  }
  const sample = (table, az, alt, out) => {
    const c = (((az % 360) + 360) % 360) / AZ_STEP, r = rowOf(tableAlt(alt, table.dip)), i = Math.min(COLS - 2, Math.floor(c)), j = Math.min(ROWS - 2, Math.floor(r)), u = c - i, w = r - j;
    const a = j * COLS + i, b = a + 1, d = a + COLS, e = d + 1, { known, fill } = table;
    if (!known[a]) fill(a); if (!known[b]) fill(b); if (!known[d]) fill(d); if (!known[e]) fill(e);
    const f00 = (1 - u) * (1 - w), f10 = u * (1 - w), f01 = (1 - u) * w, f11 = u * w;
    if (out) { for (let k = 0; k < 3; k++) out[k] = table.X[a * 3 + k] * f00 + table.X[b * 3 + k] * f10 + table.X[d * 3 + k] * f01 + table.X[e * 3 + k] * f11; return out; }
    return table.Y[a] * f00 + table.Y[b] * f10 + table.Y[d] * f01 + table.Y[e] * f11;
  };

  // Positions for this time, to `step` seconds, and place; the table follows
  // the Sun and Moon. A minute is enough for a clock that runs by itself; time
  // that plays needs a finer step, or the stars move by 1, 2, 1… of them.
  // `air`: atmosphere settings (atmosphere.js), e.g. from the forecast;
  // null for the standard clear sky.
  // clouds: { layers } from the forecast, or null (clear sky).
  // weather: the forecast's refraction profiles (weather.js
  // refractionSource), or null for a standard atmosphere from `air`.
  // refracted: the time whose profiles are used; held while time plays, as
  // another hour's tables hold the picture up.
  // lightPollution: the level of the place (skyglow.js), 0 to 9.
  function update(date, place, eye, air = null, clouds = null, weather = null, { step = 60, refracted = date, lightPollution = 0 } = {}) {
    const layers = clouds?.layers?.length ? clouds.layers : null;
    setWeatherRefraction(weather, +refracted);
    const t = Math.floor(date.getTime() / 1000 / step) * step, key = `${t}:${place[0].toFixed(4)}:${place[1].toFixed(4)}:${Math.round(eye)}:${air ? JSON.stringify(air) : ''}:${layers ? JSON.stringify(layers.map(l => [Math.round(l.base / 20), Math.round(l.top / 20), Math.round(l.cover * 50), l.kind])) : ''}:${weather ? `${sourceId(weather)}:${refracted === date ? '' : +refracted}` : ''}:${lightPollution}`;
    if (state?.key === key) return state;
    // Refraction (degrees) by ray tracing (refraction.js), with the eye's air.
    const refraction = (alt, az) => refractionAt(alt, eye, air, az);
    const where = [place[0], place[1], eye], bodies = {};
    for (const body of BODIES) {
      const h = horizontal(body, t, where), alt = h.alt + refraction(h.alt, h.az);
      bodies[body] = { body, az: h.az, alt, trueAlt: h.alt, dist: h.dist, mag: body === 'sun' || body === 'moon' ? null : magnitude(body, t, where), vector: lightVector(h.az, alt) };
    }
    const { sun, moon } = bodies;
    moon.phase = aspect('moon', t, where).phase; moon.illum = (1 + Math.cos(moon.phase * RAD)) / 2;
    sun.radius = 0.2666 * RAD * 149597870.7 / sun.dist; moon.radius = Math.asin(1737.4 / moon.dist);
    // The renderer computes the same physical sky from these arguments (cached).
    const physical = physicalSky(lightPollution ? { ...air, lightPollution } : air, eye, { alt: sun.alt, vector: lightVector(sun.az, sun.alt), flux: 1 }, { alt: moon.alt, vector: lightVector(moon.az, moon.alt), illum: moon.illum });
    const table = skyTable(physical, lightVector(sun.az, sun.alt), lightVector(moon.az, moon.alt), sun, moon, layers ? cloudShade(layers, physical) : null, air);
    const M = starMatrix(t, place), extinction = 0.2 * Math.exp(-eye / 8000);
    // The scattering model's moonlit sky is faint: moonlight still hides faint
    // stars, up to ~1.5 magnitudes at full Moon and more close to it.
    const moonUp = Math.max(0, Math.sin(moon.trueAlt * RAD)) ** 0.5 * moon.illum, mv = lightVector(moon.az, moon.alt);
    const moonPenalty = (e, n, u) => moonUp ? moonUp * (1 + 2 / (1 + ((1 - (e * mv[0] + n * mv[1] + u * mv[2])) / 0.015) ** 1)) * 0.75 : 0;
    // Where a star is seen, and by how much; worked out once it is in view.
    const placeStar = i => {
      starPlaced[i] = 1;
      const x0 = STAR_J2000[i * 3], y0 = STAR_J2000[i * 3 + 1], z0 = STAR_J2000[i * 3 + 2];
      let east = M[0] * x0 + M[1] * y0 + M[2] * z0, north = M[3] * x0 + M[4] * y0 + M[5] * z0, up = M[6] * x0 + M[7] * y0 + M[8] * z0;
      const trueAlt = Math.asin(Math.max(-1, Math.min(1, up))) / RAD;
      if (trueAlt < -3) { starMargin[i] = -1; return; }
      const az = Math.atan2(east, north), alt = trueAlt + refraction(trueAlt, az / RAD), c = Math.cos(alt * RAD);
      east = Math.sin(az) * c; north = Math.cos(az) * c; up = Math.sin(alt * RAD);
      starVectors[i * 3] = east; starVectors[i * 3 + 1] = north; starVectors[i * 3 + 2] = up;
      starMargin[i] = limitAt(table, az / RAD, alt) - moonPenalty(east, north, up) - (STARS[i * 4 + 2] + extinction * (airmass(alt) - 1));
    };
    starPlaced.fill(0);
    for (const body of BODIES.slice(2)) { const b = bodies[body]; b.margin = b.alt < -3 ? -1 : limitAt(table, b.az, b.alt) - moonPenalty(...b.vector) - (b.mag + extinction * (airmass(b.alt) - 1)); }
    state = { key, t, place, eye, air, bodies, physical, table, weather, M, placeStar };
    return state;
  }
  // Naked-eye limiting magnitude against the local sky: 6.5 on a dark sky,
  // losing 1.25 magnitudes per tenfold brighter background.
  const limitAt = (table, az, alt) => 6.5 - 1.25 * Math.log10(Math.max(1, sample(table, az, alt) / DARK_SKY));

  // clouds: { layers, origin, drift } from the forecast (cloudlayer.js), over
  // the stars, Sun and Moon. scale: canvas px per CSS px (default: 1 moving, else up to 1.5).
  // gnomonic: a camera's projection (screen offset radius·tan(θ)/2) rather
  // than the stereographic radius·tan(θ/2), as the terrain renderer.
  function draw({ W, H, radius, rotation, moving = false, planetNames = true, clouds = null, scale, gnomonic = false }) {
    if (!state) return null;
    const k = scale ?? (moving ? 1 : Math.min(devicePixelRatio || 1, 1.5)), cw = Math.max(1, Math.round(W * k)), ch = Math.max(1, Math.round(H * k));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    const r = rotation.slice(0, 3), u = rotation.slice(3, 6), f = rotation.slice(6, 9);
    // Sky colour on a coarse grid, smoothed up to full size.
    const step = 5, bw = Math.ceil(W / step) + 1, bh = Math.ceil(H / step) + 1;
    if (low.width !== bw || low.height !== bh) { low.width = bw; low.height = bh; buffer = null; }
    const lg = low.getContext('2d'); buffer ||= lg.createImageData(bw, bh);
    const data = buffer.data, rgb = [0, 0, 0], dip = state.table.dip, stepAngle = 2 * step / radius / RAD;
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const sx = (W / 2 - x * step) / radius, sy = (H / 2 - y * step) / radius, q = sx * sx + sy * sy, n = gnomonic ? Math.sqrt(1 + 4 * q) : 1 + q, c = gnomonic ? 1 : 1 - q;
      const vx = (2 * sx * r[0] + 2 * sy * u[0] + c * f[0]) / n, vy = (2 * sx * r[1] + 2 * sy * u[1] + c * f[1]) / n, vz = (2 * sx * r[2] + 2 * sy * u[2] + c * f[2]) / n;
      // Grid points just under the true horizon hold the horizon's sky: the
      // smoothing would otherwise bleed the ground below into a dark line
      // over the sea (only nearby terrain ever shows the ground below).
      let alt = Math.asin(Math.max(-1, Math.min(1, vz))) / RAD;
      if (alt < -dip && alt > -dip - 1.5 * stepAngle) alt = -dip;
      sample(state.table, Math.atan2(vx, vy) / RAD, alt, rgb);
      const o = (y * bw + x) * 4; data[o] = display(rgb[0]); data[o + 1] = display(rgb[1]); data[o + 2] = display(rgb[2]); data[o + 3] = 255;
    }
    lg.putImageData(buffer, 0, 0);
    const g = canvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(low, 0, 0, bw, bh, 0, 0, (bw - 1) * step * k + k, (bh - 1) * step * k + k);
    g.setTransform(k, 0, 0, k, 0, 0);
    const project = (vx, vy, vz) => {
      const forward = vx * f[0] + vy * f[1] + vz * f[2];
      if (forward < 0.05) return null;
      const w = gnomonic ? 2 * forward : 1 + forward;
      const x = W / 2 - radius * (vx * r[0] + vy * r[1] + vz * r[2]) / w, y = H / 2 - radius * (vx * u[0] + vy * u[1] + vz * u[2]) / w;
      return x < -40 || x > W + 40 || y < -40 || y > H + 40 ? null : { x, y };
    };
    const skyY = (x, y) => { const i = Math.max(0, Math.min(bw - 1, Math.round(x / step))), j = Math.max(0, Math.min(bh - 1, Math.round(y / step))), o = (j * bw + i) * 4; return luminance(data[o], data[o + 1], data[o + 2]) / 255; };

    // Stars, then planets: brighter and larger the further above the limit.
    // Only those within the picture's corners, 40 px and the refraction (2°).
    const { M, placeStar } = state, corner = (Math.hypot(W, H) / 2 + 57) / radius, reach = Math.cos(Math.min(Math.PI, (gnomonic ? Math.atan(2 * corner) : 2 * Math.atan(corner)) + 2 * RAD));
    const ahead = [0, 1, 2].map(c => f[0] * M[c] + f[1] * M[3 + c] + f[2] * M[6 + c]);
    for (let i = 0; i < STAR_COUNT; i++) {
      if (ahead[0] * STAR_J2000[i * 3] + ahead[1] * STAR_J2000[i * 3 + 1] + ahead[2] * STAR_J2000[i * 3 + 2] < reach) continue;
      if (!starPlaced[i]) placeStar(i);
      const s = starMargin[i]; if (s <= 0) continue;
      const p = project(starVectors[i * 3], starVectors[i * 3 + 1], starVectors[i * 3 + 2]); if (!p) continue;
      point(g, p, s, STAR_COLOR[i]);
    }
    const { bodies } = state;
    for (const body of BODIES.slice(2)) {
      const b = bodies[body]; if (b.margin <= 0) continue;
      const p = project(...b.vector); if (!p) continue;
      point(g, p, b.margin + 0.6, PLANET_RGB[body].join(','));
      if (planetNames && b.margin > 1) {
        g.font = `600 ${atLeast(11)}px system-ui, -apple-system, sans-serif`; g.fillStyle = `rgba(255,228,190,${Math.min(0.9, 0.3 + b.margin * 0.15)})`;
        g.fillText(t(NAMES[body]), p.x + 6, p.y + 4);
      }
    }
    drawSun(g, project, bodies.sun, radius);
    drawMoon(g, project, bodies.moon, bodies.sun, radius, skyY, state.place);
    if (clouds?.layers?.length) {
      cloudRenderer ||= createCloudRenderer();
      const layer = cloudRenderer.draw({ W, H, radius, rotation, layers: clouds.layers, physical: state.physical, eye: state.eye, origin: clouds.origin, drift: clouds.drift, scale: moving ? 0.4 : 0.6 });
      if (layer) { g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(layer, 0, 0, layer.width, layer.height, 0, 0, cw, ch); }
    }
    version++;
    return { canvas, version };
  }

  function point(g, p, s, color) {
    const alpha = Math.min(1, 0.22 + 0.2 * s), size = 0.5 + 0.27 * Math.min(s, 7);
    if (s > 4.5) { g.fillStyle = `rgba(${color},${Math.min(0.25, (s - 4.5) * 0.08)})`; g.beginPath(); g.arc(p.x, p.y, size * 2.6, 0, 2 * Math.PI); g.fill(); }
    g.fillStyle = `rgba(${color},${alpha})`;
    if (size < 0.9) g.fillRect(p.x - size, p.y - size, 2 * size, 2 * size);
    else { g.beginPath(); g.arc(p.x, p.y, size, 0, 2 * Math.PI); g.fill(); }
  }

  // Sky radiance (exposed) at a disc's apparent position.
  const skyAt = body => sample(state.table, body.az, body.alt, [0, 0, 0]);
  const colourOf = X => X.map(display);
  // The refraction table toward a body (its azimuth's sector).
  const tableFor = body => tableToward(state.eye, state.air, body.az);
  // The Sun (js/refracteddisc.js): surface brightness times the
  // transmission along each row's refracted ray, added to the sky, row by
  // row through the refraction table per colour channel: squashed near the
  // horizon, with mirage images, the green rim. Never darker than the sky
  // nor than its glitter on water. Glare (in the eye or lens) around it.
  function drawSun(g, project, sun, radius) {
    if (sun.alt < -1.5) return;
    const W = canvas.width / (g.getTransform().a || 1), H = canvas.height / (g.getTransform().a || 1);
    const frame = drawRefractedSun(g, tableFor(sun), { project: v => project(...v), az: sun.az, alt: sun.trueAlt * RAD, rho: sun.radius, physical: state.physical, X0: skyAt(sun), scale: g.getTransform().a || 1, bounds: { W, H }, flux: state.physical.solarFlux });
    if (!frame) return;
    const T = frame.T, m = Math.max(...T, 1e-6), c = T.map(v => Math.round(255 * Math.sqrt(v / m))), rs = sun.radius * frame.pxPerRad, strength = Math.min(1, Math.max(0.15, m * 4));
    const glare = g.createRadialGradient(frame.x, frame.y, rs, frame.x, frame.y, rs * 6 + 70);
    glare.addColorStop(0, `rgba(${c},${0.55 * strength})`); glare.addColorStop(0.25, `rgba(${c},${0.18 * strength})`); glare.addColorStop(1, `rgba(${c},0)`);
    g.save(); g.globalCompositeOperation = 'screen'; g.fillStyle = glare; g.beginPath(); g.arc(frame.x, frame.y, rs * 6 + 70, 0, 2 * Math.PI); g.fill(); g.restore();
  }

  // The Moon: lit side toward the Sun, terminator by phase, north toward the
  // celestial pole; textured once it is large enough to show. Its light is
  // added to the sky in front of it (by day a faint pale disc, never a grey
  // patch on a coloured sky); the dark side shows earthshine. Painted
  // unrefracted, then copied row by row through the refraction table.
  const ALBEDO = [1, 0.96, 0.9];
  function drawMoon(g, project, moon, sun, radius, skyY, place) {
    if (moon.alt < -1.5) return;
    const table = tableFor(moon), proj = v => project(...v);
    let frame = discFrame(table, { project: proj, az: moon.az, alt: moon.trueAlt * RAD, rho: moon.radius });
    if (!frame) return;
    // At least 4 px across a wide view: true to scale it would be a dot.
    const rm = Math.max(4, moon.radius * frame.pxPerRad), rho = rm / frame.pxPerRad;
    if (rho > moon.radius) frame = discFrame(table, { project: proj, az: moon.az, alt: moon.trueAlt * RAD, rho }) || frame;
    const v = moon.vector, p = { x: frame.x, y: frame.y };
    const toward = (w, d0 = 0.01) => { const d = w[0] * v[0] + w[1] * v[1] + w[2] * v[2], q = [v[0] + d0 * (w[0] - d * v[0]), v[1] + d0 * (w[1] - d * v[1]), v[2] + d0 * (w[2] - d * v[2])], s = project(...q), o = project(...v); return s && o ? Math.atan2(s.y - o.y, s.x - o.x) : 0; };
    // Directions in the disc's own frame (its y axis down the vertical).
    const limb = toward(sun.vector) - frame.angle, north = toward([0, Math.cos(place[0] * RAD), Math.sin(place[0] * RAD)]) - frame.angle;
    const Y = skyY(p.x, p.y), night = Y < 0.25, sky = skyAt(moon), T = discLight(moon), exposure = state.physical.exposure;
    // Krisciunas & Schaefer, as physicalSky: the flux relative to the Sun's,
    // spread over the lit fraction of the disc. Earthshine: ~2.5e-4 of the
    // full Moon's surface brightness when the Earth seen from the Moon is full.
    const scale = (384400 / moon.dist) ** 2, solid = Math.PI * moon.radius ** 2;
    const flux = 2.5e-6 * 10 ** (-0.4 * (0.026 * moon.phase + 4e-9 * moon.phase ** 4)) * scale;
    const lit = T.map((t, k) => sky[k] + exposure * t * ALBEDO[k] * flux / (solid * Math.max(moon.illum, 0.01)));
    const ashen = T.map((t, k) => sky[k] + exposure * t * ALBEDO[k] * 2.5e-4 * (1 - moon.illum) * 2.5e-6 * scale / solid);
    const rgb = c => c.map(x => Math.round(255 * x)).join(',');
    if (night && moon.illum > 0.05) {
      const halo = g.createRadialGradient(p.x, p.y, rm, p.x, p.y, rm * 3 + 26), c = rgb(colourOf(lit));
      halo.addColorStop(0, `rgba(${c},${0.22 * moon.illum + 0.04})`); halo.addColorStop(1, `rgba(${c},0)`);
      g.save(); g.globalCompositeOperation = 'screen'; g.fillStyle = halo; g.beginPath(); g.arc(p.x, p.y, rm * 3 + 26, 0, 2 * Math.PI); g.fill(); g.restore();
    }
    // The disc unrefracted (black = no light): earthshine, the lit part, the
    // maria multiplied into that light.
    const k = Math.min(g.getTransform().a || 1, 1024 / (2 * rm + 4)), size = Math.max(4, Math.ceil((2 * rm + 4) * k));
    if (discCanvas.width !== size || discCanvas.height !== size) { discCanvas.width = size; discCanvas.height = size; }
    const d = discCanvas.getContext('2d', { willReadFrequently: true });
    d.setTransform(1, 0, 0, 1, 0, 0); d.globalCompositeOperation = 'source-over'; d.globalAlpha = 1; d.clearRect(0, 0, size, size);
    d.translate(size / 2, size / 2); d.scale(rm * k, rm * k);
    d.fillStyle = `rgb(${rgb(addedLight(sky, ashen.map((x, i) => x - sky[i])))})`; d.beginPath(); d.arc(0, 0, 1, 0, 2 * Math.PI); d.fill();
    d.save(); d.rotate(limb); d.beginPath();
    for (let i = 0; i <= 24; i++) { const a = -Math.PI / 2 + Math.PI * i / 24; d.lineTo(Math.cos(a), Math.sin(a)); }
    const ci = Math.cos(moon.phase * RAD);
    for (let i = 0; i <= 24; i++) { const a = Math.PI / 2 - Math.PI * i / 24; d.lineTo(-ci * Math.cos(a), Math.sin(a)); }
    d.closePath(); d.restore(); d.clip();
    d.fillStyle = `rgb(${rgb(addedLight(sky, lit.map((x, i) => x - sky[i])))})`; d.fillRect(-1, -1, 2, 2);
    if (moonImage && rm >= 7) {
      d.rotate(north + Math.PI / 2);
      d.globalAlpha = night ? 0.85 : 0.6; d.globalCompositeOperation = 'multiply';
      d.drawImage(moonImage, -1, -1, 2, 2);
    }
    const W = canvas.width / (g.getTransform().a || 1), H = canvas.height / (g.getTransform().a || 1);
    drawRefractedRows(g, table, frame, { alt: moon.trueAlt * RAD, rho, sources: [{ c: 1, canvas: discCanvas, scale: k }], bounds: { W, H }, step: 1 / Math.max(1, g.getTransform().a || 1) });
  }
  // Transmission toward the Moon: along its refracted ray at its centre.
  const discLight = body => {
    const { medium, height } = state.physical, cols = rayColumns(tableFor(body), body.alt * RAD);
    return cols ? columnTransmission(medium, cols, [0, 0, 0]) : sourceTransmission(medium, height, Math.max(Math.sin(body.alt * RAD), -Math.sin(dipOf(height) * RAD) + 2e-4), false, [0, 0, 0]);
  };
  const discCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;

  // The Sun and Moon for the terrain's lighting, as the renderer expects.
  const lighting = () => state && { sun: { az: state.bodies.sun.az, alt: state.bodies.sun.alt }, moon: { az: state.bodies.moon.az, alt: state.bodies.moon.alt, phase: state.bodies.moon.phase }, physical: state.physical, illum: state.bodies.moon.illum };
  return { update, draw, lighting, get state() { return state; } };
}

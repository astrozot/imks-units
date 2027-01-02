// The maps other than the rain: whole fields of a forecast pack as smooth colours.
import { temperatureOf, snowOf, rainOf, stormOf, visibilityOf, groundOf, sunOf, pressureOf, airOf, dustOf, pollenOf, waveOf, speedOf, NONE } from '../terra/weather-pack.js';
import { mixStops } from '../terra/weather-layers.js';
import { sampler, mercatorY, latitudeOf } from './rain.js';
import { warmth, windy, high, heightUnit, stepsOf } from './units.js';

// °C → colour, in clear steps of hue: violet and blue for frost, a pale turn
// at zero, green, yellow from 15, orange and red for heat.
const HEAT = [[-25, 92, 38, 150], [-15, 70, 70, 200], [-8, 48, 122, 226], [-3, 88, 176, 240], [0, 190, 228, 244], [3, 116, 208, 190], [8, 70, 176, 112], [13, 160, 204, 72], [18, 248, 216, 72], [24, 248, 156, 44], [30, 230, 84, 44], [36, 186, 28, 52], [44, 104, 10, 50]];
export const heatColor = (c, theme = 'light') => Number.isNaN(c) ? [0, 0, 0, 0] : [...mixStops(HEAT, c), theme === 'dark' ? 185 : 205];

// cm of snow → colour, by the logarithm: from nothing at 1 cm, so that a thin
// cover melts into the map, to a deep blue; on the dark map to a bright one.
const DEPTH = { light: [[1, 212, 228, 242, 0], [5, 190, 214, 240, 105], [20, 146, 184, 230, 170], [60, 100, 146, 214, 200], [150, 66, 102, 188, 215], [500, 44, 60, 146, 225]],
  dark: [[1, 58, 80, 106, 0], [5, 74, 104, 138, 105], [20, 104, 142, 186, 165], [60, 148, 184, 222, 190], [150, 192, 214, 240, 205], [500, 232, 240, 252, 220]] };
export const depthColor = (cm, theme = 'light') => cm >= 1 ? mixStops(DEPTH[theme], cm, Math.log) : [0, 0, 0, 0];
// Gusts, km/h: nothing for a breeze, then green, yellow from 50, red and violet for a storm.
const BLOW = [[10, 176, 222, 214, 0], [25, 120, 200, 180, 150], [40, 104, 184, 98, 200], [55, 244, 212, 74, 210], [75, 244, 138, 44, 215], [95, 216, 48, 52, 220], [120, 140, 24, 120, 225]];
export const gustColor = kmh => kmh >= 10 ? mixStops(BLOW, kmh) : [0, 0, 0, 0];
// The mean wind under the moving one, km/h: the same colours, sooner.
const BREEZE = [[4, 190, 226, 222, 0], [12, 140, 208, 196, 130], [25, 104, 184, 98, 180], [40, 244, 212, 74, 200], [60, 244, 138, 44, 215], [80, 216, 48, 52, 220], [110, 140, 24, 120, 225]];
export const breezeColor = kmh => kmh >= 4 ? mixStops(BREEZE, kmh) : [0, 0, 0, 0];
// mm of rain in 24 hours: blues up to a wet day, violet and red for floods.
const SOAK = [[.5, 190, 220, 244, 0], [1, 180, 214, 243, 150], [5, 104, 172, 232, 205], [20, 36, 104, 204, 215], [50, 92, 58, 184, 220], [100, 190, 40, 140, 225], [200, 196, 28, 44, 230]];
export const soakColor = mm => mm >= .5 ? mixStops(SOAK, mm, Math.log) : [0, 0, 0, 0];
// cm of fresh snow in 24 hours: as the depth, but sooner.
const FRESH = { light: [[.7, 212, 230, 244, 0], [2, 180, 214, 242, 110], [5, 138, 186, 234, 170], [20, 80, 130, 214, 205], [50, 54, 84, 180, 218], [100, 48, 46, 140, 225]],
  dark: [[.7, 58, 82, 106, 0], [2, 74, 108, 142, 110], [5, 104, 148, 192, 165], [20, 152, 192, 230, 195], [50, 198, 220, 244, 210], [100, 236, 242, 252, 220]] };
export const freshColor = (cm, theme = 'light') => cm >= .7 ? mixStops(FRESH[theme], cm, Math.log) : [0, 0, 0, 0];
// The risk of storms, 1 possible, 2 likely, 3 expected, in Terra's colours.
const RISK = [[.4, 250, 204, 21, 0], [1, 250, 204, 21, 150], [2, 245, 124, 0, 185], [3, 200, 30, 120, 205]];
export const riskColor = level => level >= .4 ? mixStops(RISK, level) : [0, 0, 0, 0];
// The freezing level, m: as the temperature, from frost down in the valleys to summer heat.
const ZERO = [[0, 92, 38, 150], [500, 70, 70, 200], [1000, 48, 122, 226], [1500, 88, 176, 240], [2000, 150, 214, 232], [2500, 96, 192, 150], [3000, 150, 202, 84], [3500, 248, 216, 72], [4000, 248, 156, 44], [4500, 226, 76, 46], [5000, 170, 28, 60]];
export const zeroColor = (m, theme = 'light') => Number.isNaN(m) ? [0, 0, 0, 0] : [...mixStops(ZERO, m), theme === 'dark' ? 175 : 195];
// Hours of sunshine in 24: nothing without, then ever warmer.
const SHINE = [[.3, 253, 240, 176, 0], [1, 253, 236, 160, 90], [3, 252, 224, 110, 165], [6, 250, 204, 56, 205], [9, 246, 170, 32, 215], [12, 238, 130, 24, 222], [16, 214, 84, 24, 228]];
export const shineColor = h => h >= .3 ? mixStops(SHINE, h) : [0, 0, 0, 0];
// Fog: 1 low overcast (hills in cloud), 2 poor visibility, 3 fog; the thicker the stronger.
const FOG = { light: [[.2, 200, 208, 220, 0], [1, 184, 194, 209, 115], [2, 140, 162, 197, 180], [3, 84, 114, 166, 220]],
  dark: [[.2, 70, 82, 98, 0], [1, 84, 98, 120, 120], [2, 122, 145, 180, 178], [3, 178, 202, 238, 215]] };
export const fogColor = (level, theme = 'light') => level >= .2 ? mixStops(FOG[theme], level) : [0, 0, 0, 0];
// Pressure, hPa: a light tint under the lines, blue-grey in the lows, nothing between, amber in the highs.
const TINT = { light: [[975, 84, 92, 156, 150], [995, 116, 140, 194, 105], [1013, 190, 200, 210, 0], [1025, 238, 198, 120, 95], [1045, 214, 134, 56, 150]],
  dark: [[975, 120, 130, 210, 130], [995, 92, 118, 176, 95], [1013, 90, 98, 106, 0], [1025, 176, 134, 66, 85], [1045, 214, 140, 60, 135]] };
export const pressureColor = (hPa, theme = 'light') => Number.isNaN(hPa) ? [0, 0, 0, 0] : mixStops(TINT[theme], hPa);
// The European air quality index, in the colours of its classes (each 20 points), faint where the air is good.
const AIR = [[0, 80, 240, 230, 20], [10, 80, 232, 214, 70], [30, 80, 204, 170, 150], [50, 228, 208, 40, 195], [70, 255, 84, 80, 205], [90, 150, 0, 50, 215], [110, 125, 33, 129, 225]];
export const airColor = index => Number.isNaN(index) ? [0, 0, 0, 0] : mixStops(AIR, index);
// Dust near the ground, µg/m³: from nothing at 5 through sand to brown.
const SAND = { light: [[5, 236, 214, 170, 0], [15, 232, 200, 138, 130], [50, 220, 164, 84, 190], [200, 188, 110, 48, 215], [1000, 112, 56, 28, 230]],
  dark: [[5, 96, 82, 60, 0], [15, 136, 110, 70, 130], [50, 186, 140, 76, 185], [200, 224, 160, 84, 210], [1000, 252, 212, 150, 225]] };
export const dustColor = (v, theme = 'light') => v >= 5 ? mixStops(SAND[theme], v, Math.log) : [0, 0, 0, 0];
// The class of pollen: 1 to 2 weak, to 3 medium, to 4 strong, then very strong.
const POLLEN = [[.8, 214, 214, 110, 0], [1.5, 206, 208, 84, 135], [2.5, 244, 176, 40, 185], [3.5, 226, 84, 44, 205], [4.5, 142, 28, 112, 220]];
export const pollenColor = level => level >= .8 ? mixStops(POLLEN, level) : [0, 0, 0, 0];
// Height of the waves, m: a calm sea pale, then green-blue, blue, violet, red.
const SWELL = [[0, 178, 222, 226, 70], [.5, 128, 206, 212, 140], [1.25, 52, 160, 200, 195], [2.5, 38, 98, 190, 210], [4, 98, 58, 178, 220], [6, 186, 40, 134, 225], [9, 196, 28, 44, 230]];
export const waveColor = m => Number.isNaN(m) ? [0, 0, 0, 0] : mixStops(SWELL, m);
// The sea's surface, °C: finer than the air's, as it changes less.
const BATH = [[0, 70, 60, 160], [5, 48, 112, 206], [10, 70, 172, 220], [14, 96, 200, 176], [18, 172, 210, 92], [22, 248, 208, 72], [26, 244, 134, 48], [30, 204, 44, 48]];
export const seaColor = (c, theme = 'light') => Number.isNaN(c) ? [0, 0, 0, 0] : [...mixStops(BATH, c), theme === 'dark' ? 190 : 210];
// Clouds: a grey veil as dense as the cover, darker for low cloud (the one
// that brings a dull day, or fog on the hills) than for a high veil.
const VEIL = { light: { high: [176, 186, 198], low: [116, 126, 141], most: 215 }, dark: { high: [104, 116, 130], low: [186, 195, 205], most: 200 } };
export function cloudColor(cover, low, theme = 'light') {
  const { high, low: deep, most } = VEIL[theme], q = cover > 0 ? Math.min(1, low / cover) : 0, share = Math.max(0, Math.min(1, (cover - 5) / 95));
  // High cloud alone is thin: it never hides the map as low cloud does.
  return [...high.map((c, i) => Math.round(c + (deep[i] - c) * q)), Math.round(most * share * (.6 + .4 * q))];
}

// The layers' scales, for the legend: its title, [values shown], place 0–1, colour.
const logarithmic = (low, high) => ({ place: v => Math.log(v / low) / Math.log(high / low), value: q => low * (high / low) ** q });
export const SCALES = {
  temperature: { title: 'Temperature, °C', marks: [-20, 0, 10, 20, 30], place: v => (v + 25) / 65, value: q => q * 65 - 25, color: heatColor },
  snow: { title: 'Snow, cm', marks: [1, 10, 50, 200], place: v => Math.log(v) / Math.log(500), value: q => 500 ** q, color: depthColor },
  zero: { title: 'Freezing level, m', marks: [500, 2000, 3500], place: v => v / 5000, value: q => q * 5000, color: zeroColor },
  sun24: { title: 'Sunshine, h', marks: [2, 5, 10, 15], place: v => v / 16, value: q => q * 16, color: shineColor },
  gusts: { title: 'Gusts, km/h', marks: [20, 40, 60, 80, 100], place: v => (v - 10) / 110, value: q => 10 + q * 110, color: gustColor },
  motion: { title: 'Wind, km/h', marks: [20, 40, 60, 80], place: v => v / 100, value: q => q * 100, color: breezeColor },
  rain24: { title: 'Rain, mm', marks: [1, 5, 20, 50, 200], ...logarithmic(1, 280), color: soakColor },
  pressure: { title: 'Pressure, hPa', marks: [985, 1010, 1035], place: v => (v - 970) / 80, value: q => 970 + q * 80, color: pressureColor },
  air: { title: 'Air quality index', marks: [20, 60, 100], place: v => v / 120, value: q => q * 120, color: airColor },
  dust: { title: 'Dust, µg/m³', marks: [10, 50, 200], ...logarithmic(5, 1000), color: dustColor },
  waves: { title: 'Waves, m', marks: [1, 2, 4, 6], place: v => v / 8, value: q => q * 8, color: waveColor },
  sea: { title: 'Sea, °C', marks: [5, 10, 15, 20, 25], place: v => v / 30, value: q => q * 30, color: seaColor },
  fresh24: { title: 'Fresh snow, cm', marks: [1, 5, 20, 100], ...logarithmic(1, 130), color: freshColor },
};
const shade = ([r, g, b, a]) => [r, g, b, (a / 255).toFixed(2)];
export const gradientOf = (layer, theme) => { const { value, color } = SCALES[layer]; return `linear-gradient(90deg,${Array.from({ length: 21 }, (_, i) => `rgba(${shade(color(value(i / 20), theme))}) ${i * 5}%`).join(',')})`; };

const palettes = {}, OF = { temperature: temperatureOf, snow: snowOf, gusts: code => code * 2, motion: code => code * 2, rain24: rainOf, fresh24: snowOf, zero: groundOf, sun24: sunOf, storm: stormOf, fog: stormOf, pressure: pressureOf, air: airOf, dust: dustOf, pollen: pollenOf, waves: waveOf, sea: temperatureOf }, COLOR = { storm: riskColor, fog: fogColor, pollen: pollenColor };
const palette = (layer, theme) => palettes[layer + theme] ||= Array.from({ length: 255 }, (_, code) => (COLOR[layer] ?? SCALES[layer].color)(OF[layer](code), theme));
// A speed (km/h) of the pack's wind as a field like the others, 2 km/h a step: its gusts, or the mean.
const speedField = ({ shape, name, run }, values) => ({ grid: shape, planes: [Float32Array.from(values, v => Number.isNaN(v) ? NONE : Math.min(254, v / 2))], name, run });
export const gustField = wind => speedField(wind, wind.gusts), breezeField = wind => speedField(wind, Float32Array.from(wind.u, (u, i) => Math.hypot(u, wind.v[i])));
// The level of fog, 0 to 3, in Terra's terms (fogLevel) but without steps:
// fog under 1 km, poor visibility to 5, gone at 10; low overcast about 80 % of low cloud.
export function fogLevelOf(visibility, low) {
  const seen = !(visibility < 10e3) ? 0 : visibility >= 5e3 ? 2 - 2 * Math.log2(visibility / 5e3) : 3 - Math.max(0, Math.log(visibility / 1e3) / Math.log(5));
  return Math.max(seen, Math.min(1, Math.max(0, (low - 70) / 20)));
}
// The fog from the low cloud of the finest forecast and the visibility of
// ECMWF (null: none), as a field of levels with room between, like the storms'.
export function fogField(cloud, seen) {
  const { grid, planes: [, low], name, run } = cloud, at = seen && sampler({ grid: seen.grid, codes: seen.planes[0] }), codes = new Uint8Array(low.length);
  for (let j = 0, k = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++, k++) {
    const v = at ? at(grid.west + i * grid.dLon, grid.south + j * grid.dLat) : -1;
    codes[k] = low[k] === NONE ? NONE : Math.round(80 * fogLevelOf(v < 0 ? NaN : visibilityOf(v), low[k]));
  }
  return { grid, planes: [codes], run, name: seen && seen.name !== name ? `${name} + ${seen.name}` : name };
}
// The waves' field as their height and their way, for arrows all alike ({ shape, u, v }, as the wind's).
export function waveFields({ grid, planes: [height, east, north], ...rest }) {
  const u = new Float32Array(height.length), v = new Float32Array(height.length);
  for (let k = 0; k < u.length; k++) {
    if (height[k] === NONE) { u[k] = v[k] = NaN; continue; }
    const x = speedOf(east[k]), y = speedOf(north[k]), long = Math.sqrt(x * x + y * y);
    u[k] = x * 20 / long; v[k] = y * 20 / long;
  }
  return { field: { ...rest, grid, planes: [height] }, way: { shape: { ...grid, east: grid.west + (grid.nx - 1) * grid.dLon, north: grid.south + (grid.ny - 1) * grid.dLat }, u, v } };
}
// The sea's fields end at the coast: there, the mean of the places that have a
// value, and in `share` how much of it (0 to 1) to show.
const seaSampler = ({ grid: { west, south, dLon, dLat, nx, ny }, codes }) => {
  const at = (lon, lat) => {
    const x = (lon - west) / dLon, y = (lat - south) / dLat;
    if (!(x >= 0 && y >= 0 && x < nx - 1 && y < ny - 1)) return -1;
    const i = x | 0, j = y | 0, u = x - i, v = y - j;
    let sum = 0, weight = 0;
    for (let q = 0; q < 4; q++) { const code = codes[(j + (q >> 1)) * nx + i + (q & 1)], w = (q & 1 ? u : 1 - u) * (q >> 1 ? v : 1 - v); if (code !== NONE) { sum += code * w; weight += w; } }
    at.share = Math.min(1, (weight - .25) / .25);
    return at.share > 0 ? sum / weight : -1;
  };
  return at;
};
const AT_SEA = ['waves', 'sea'];
// ---- Two maps together ----
// How each is shown: 'alone', as by itself; 'lines', by lines of equal value;
// 'bare', the moving wind without its colours. Arrows, trails and stations
// leave room for the colours of any other map. Rain and what is in the sky
// go over each other, as they do outside. A map of any model ('more') sees to it by itself. Of two others the later in LINED,
// the smoother or the more used to be read from lines, leaves the colours to the other.
const LINED = ['satellite', 'radar', 'rain', 'cloud', 'fog', 'storm', 'snow', 'pollen', 'fresh24', 'rain24', 'dust', 'sun24', 'gusts', 'air', 'waves', 'sea', 'temperature', 'zero', 'pressure'];
export const SKY = ['satellite', 'cloud', 'fog'], FALLING = ['radar', 'rain'];
export function arrange([first, second]) {
  const alone = { [first]: 'alone', ...(second && { [second]: 'alone' }) }, both = [first, second], one = names => both.some(name => names.includes(name));
  if (!second || one(['wind', 'stations', 'more']) || one(SKY) && one(FALLING)) return alone;
  if (one(['motion'])) return { ...alone, ...(one(['pressure']) ? { pressure: 'lines' } : { motion: 'bare' }) };
  return { ...alone, [LINED.indexOf(first) > LINED.indexOf(second) ? first : second]: 'lines' };
}
// The names of the classes, from 1 on.
export const CLASSES = { storm: ['Possible', 'Likely', 'Expected'], fog: ['Low overcast', 'Poor visibility', 'Fog'], pollen: ['Weak', 'Medium', 'Strong', 'Very strong'] };
// The lines of a map: `value`: a byte as the number shown; `steps`: how far
// apart they can be, or `levels`: those there are; text(level): what is written on one.
const AT = { storm: [.5, 1.5, 2.5], fog: [.95, 1.95, 2.9], pollen: [1, 2, 3, 4], rain: [.5, 2, 10], cloud: [50, 90], snow: [1, 10, 50, 100, 200], rain24: [1, 5, 20, 50, 100, 200], fresh24: [1, 5, 20, 50, 100], dust: [10, 50, 200, 1000] };
const SHOWN = { temperature: warmth, sea: warmth, gusts: windy, zero: high, waves: high };
export function linesOf(layer, t = text => text) {
  const of = layer === 'rain' ? rainOf : layer === 'cloud' ? code => code === NONE ? NaN : code : OF[layer], to = SHOWN[layer] ?? (v => v), words = CLASSES[layer], levels = AT[layer];
  const sign = { temperature: '°', sea: '°', cloud: '%', zero: ` ${heightUnit()}`, waves: ` ${heightUnit()}` }[layer] ?? '';
  return { value: code => to(of(code)), ...(levels ? { levels } : { steps: stepsOf(layer) ?? { air: [10, 20, 40], sun24: [1, 2, 4] }[layer] }), text: level => words ? t(words[levels.indexOf(level)]) : `${level}${sign}`.replace('-', '−') };
}
// The picture (RGBA, W × H) of a view, as paintRain's: `field` from the
// pack ({ grid, planes }).
export function paintField(out, { W, H, bounds: [west, south, east, north], layer, field, theme = 'light' }) {
  out.fill(0);
  const [first, second] = field.planes.map(codes => (AT_SEA.includes(layer) ? seaSampler : sampler)({ grid: field.grid, codes })), colors = second ? null : palette(layer, theme);
  const top = mercatorY(north), tall = mercatorY(south) - top;
  for (let y = 0, o = 0; y < H; y++) {
    const lat = latitudeOf(top + (y + .5) / H * tall);
    for (let x = 0; x < W; x++, o += 4) {
      const lon = west + (x + .5) / W * (east - west), v = first(lon, lat);
      if (v < 0) continue;
      const color = colors ? colors[Math.round(v)] : cloudColor(v, Math.max(0, second(lon, lat)), theme);
      out[o] = color[0]; out[o + 1] = color[1]; out[o + 2] = color[2]; out[o + 3] = color[3] * (first.share ?? 1);
    }
  }
  return out;
}

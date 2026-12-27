// Temperature, clouds, snow, gusts, 24-hour totals and storms on the map: whole fields of a forecast pack
// as smooth colours, and numbers a constant distance apart on them.
import { temperatureOf, snowOf, rainOf, stormOf, NONE } from '../terra/weather-pack.js';
import { mixStops, numbersOf as mapNumbers } from '../terra/weather-layers.js';
import { sampler, mercatorY, latitudeOf } from './rain.js';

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
  gusts: { title: 'Gusts, km/h', marks: [20, 40, 60, 80, 100], place: v => (v - 10) / 110, value: q => 10 + q * 110, color: gustColor },
  motion: { title: 'Wind, km/h', marks: [20, 40, 60, 80], place: v => v / 100, value: q => q * 100, color: breezeColor },
  rain24: { title: 'Rain, mm', marks: [1, 5, 20, 50, 200], ...logarithmic(1, 280), color: soakColor },
  fresh24: { title: 'Fresh snow, cm', marks: [1, 5, 20, 100], ...logarithmic(1, 130), color: freshColor },
};
const shade = ([r, g, b, a]) => [r, g, b, (a / 255).toFixed(2)];
export const gradientOf = (layer, theme) => { const { value, color } = SCALES[layer]; return `linear-gradient(90deg,${Array.from({ length: 21 }, (_, i) => `rgba(${shade(color(value(i / 20), theme))}) ${i * 5}%`).join(',')})`; };

const palettes = {}, OF = { temperature: temperatureOf, snow: snowOf, gusts: code => code * 2, motion: code => code * 2, rain24: rainOf, fresh24: snowOf, storm: stormOf }, COLOR = { storm: riskColor };
const palette = (layer, theme) => palettes[layer + theme] ||= Array.from({ length: 255 }, (_, code) => (COLOR[layer] ?? SCALES[layer].color)(OF[layer](code), theme));
// A speed (km/h) of the pack's wind as a field of bytes, 2 km/h a step: its gusts, or the mean.
const speedField = ({ shape, name, run }, values) => ({ grid: shape, planes: [Uint8Array.from(values, v => Number.isNaN(v) ? NONE : Math.min(254, Math.round(v / 2)))], name, run });
export const gustField = wind => speedField(wind, wind.gusts), breezeField = wind => speedField(wind, Float32Array.from(wind.u, (u, i) => Math.hypot(u, wind.v[i])));
// The numbers on the maps of totals and snow: from one on, and round when large.
export const NUMBERED = ['rain24', 'fresh24', 'snow'];
export const numbersOf = (field, layer, bounds, zoom) => mapNumbers(field, layer, bounds, zoom, { of: OF[layer], text: v => v < 1 ? null : String(v < (layer === 'snow' ? 10 : 20) ? Math.round(v) : Math.round(v / 5) * 5) });
// The picture (RGBA, W × H) of a view, as paintRain's: `field` from the
// pack ({ grid, planes }).
export function paintField(out, { W, H, bounds: [west, south, east, north], layer, field, theme = 'light' }) {
  out.fill(0);
  const [first, second] = field.planes.map(codes => sampler({ grid: field.grid, codes })), colors = second ? null : palette(layer, theme);
  const top = mercatorY(north), tall = mercatorY(south) - top;
  for (let y = 0, o = 0; y < H; y++) {
    const lat = latitudeOf(top + (y + .5) / H * tall);
    for (let x = 0; x < W; x++, o += 4) {
      const lon = west + (x + .5) / W * (east - west), v = first(lon, lat);
      if (v < 0) continue;
      const color = colors ? colors[Math.round(v)] : cloudColor(v, Math.max(0, second(lon, lat)), theme);
      out[o] = color[0]; out[o + 1] = color[1]; out[o + 2] = color[2]; out[o + 3] = color[3];
    }
  }
  return out;
}

// Temperature, clouds and snow on the map: whole fields of a forecast pack
// as smooth colours, and numbers a constant distance apart on them.
import { temperatureOf, snowOf } from '../terra/weather-pack.js';
import { mixStops, heatColor, numbersOf } from '../terra/weather-layers.js';
import { sampler, mercatorY, latitudeOf } from './rain.js';
export { heatColor, numbersOf };

// cm of snow → colour, by the logarithm: visible on pale land from 1 cm.
const DEPTH = [[1, 190, 208, 240], [10, 142, 172, 232], [50, 98, 118, 214], [150, 104, 70, 182], [500, 110, 30, 120]];
export const depthColor = (cm, theme = 'light') => cm >= 1 ? [...mixStops(DEPTH, cm, Math.log), theme === 'dark' ? 190 : 215] : [0, 0, 0, 0];
// Clouds: a grey veil as dense as the cover, darker for low cloud (the one
// that brings a dull day, or fog on the hills) than for a high veil.
const VEIL = { light: { high: [176, 186, 198], low: [116, 126, 141], most: 215 }, dark: { high: [104, 116, 130], low: [186, 195, 205], most: 200 } };
export function cloudColor(cover, low, theme = 'light') {
  const { high, low: deep, most } = VEIL[theme], q = cover > 0 ? Math.min(1, low / cover) : 0, share = Math.max(0, Math.min(1, (cover - 5) / 95));
  // High cloud alone is thin: it never hides the map as low cloud does.
  return [...high.map((c, i) => Math.round(c + (deep[i] - c) * q)), Math.round(most * share * (.6 + .4 * q))];
}

// The layers' scales, for the legend: [values shown], place 0–1, colour.
export const SCALES = {
  temperature: { marks: [-20, -10, 0, 10, 20, 30], place: v => (v + 25) / 65, value: q => q * 65 - 25, color: heatColor },
  snow: { marks: [1, 10, 50, 200], place: v => Math.log(v) / Math.log(500), value: q => 500 ** q, color: depthColor },
};
export const gradientOf = (layer, theme) => { const { value, color } = SCALES[layer]; return `linear-gradient(90deg,${Array.from({ length: 21 }, (_, i) => `rgb(${color(value(i / 20), theme).slice(0, 3)}) ${i * 5}%`).join(',')})`; };

const palettes = {}, OF = { temperature: temperatureOf, snow: snowOf };
const palette = (layer, theme) => palettes[layer + theme] ||= Array.from({ length: 255 }, (_, code) => SCALES[layer].color(OF[layer](code), theme));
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

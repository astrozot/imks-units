// The snow on the ground around a place from Open-Meteo's open data (omweather.js), for snowLineFrom in weather.js: of the
// finest model that has the place, then, past its last hour, of ECMWF's, each place with the elevation of that model's own ground.
import { omWeather } from './omweather.js';
import { byteSource } from './omfile.js';

const HOUR = 3600e3, MODELS = ['meteoswiss_icon_ch2', 'italia_meteo_arpae_icon_2i', 'ecmwf_ifs'], FREEZING = new Set(MODELS.slice(0, 2));
let weather = null;
// `points`: [lat, lon]; from two days ago to a week ahead, every three hours. Gives forecasts as
// loadForecastGrid's: { place, elevation, time (s), snowDepth (m), freezingLevel (m) }.
export async function openSnow(points, { from = weather ||= omWeather({ source: byteSource({ tries: 2, room: 4e6 }) }), now = Date.now() } = {}) {
  const start = Math.floor(now / 864e5) * 864e5 - 48 * HOUR, until = start + 9 * 24 * HOUR, out = []; let after = start; // each goes on from the last hour of the one before
  for (const model of MODELS) {
    const cells = await from.cellsAt(model, points); if (cells.length < points.length * (model === 'ecmwf_ifs' ? .1 : 1) * .8) continue;
    const [heights, snow, zero] = await Promise.all([from.heightsAt(model, cells), from.seriesAt({ model, variable: 'snow_depth', cells, from: after, until }), FREEZING.has(model) ? from.seriesAt({ model, variable: 'freezing_level_height', cells, from: after, until }) : null]);
    // The times that most cells have a value at.
    const kept = snow.times.map((t, i) => i).filter(i => snow.times[i] % (3 * HOUR) === 0 && snow.values.filter(v => v[i] === v[i]).length > cells.length / 2); if (!kept.length) continue;
    const tidy = (v, digits) => v === v ? +v.toFixed(digits) : null;
    cells.forEach((_, n) => { if (heights[n] > -400) out.push({ place: points[Math.min(n, points.length - 1)], elevation: Math.round(heights[n]), time: kept.map(i => snow.times[i] / 1000), snowDepth: kept.map(i => tidy(snow.values[n][i], 2)), freezingLevel: kept.map(i => zero ? tidy(zero.values[n][i] ?? NaN, 0) : null) }); });
    after = snow.times[kept.at(-1)]; if (model !== 'ecmwf_ifs' && after >= until - HOUR) break;
  }
  if (!out.length) throw new Error('No snow forecast here');
  return out;
}

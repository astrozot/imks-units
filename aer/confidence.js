// How far what will be measured may lie from the forecast of a place: the
// intervals that hold it 68 and 95 times in 100. Not the lowest and the highest
// of the models: those held it from 80 times in 100 to 30, the fewer
// the models the less. The width grows with how much the models differ and how far
// ahead the hour is, and is larger in the Alps; its size, and how lopsided it is,
// are those of the forecasts of 2026 at stations. See ACCURACY.md.
//
// Every interval is [lowest of 95 %, lowest of 68 %, highest of 68 %, highest of 95 %].
import { inAlps } from '../js/terraintemperature.js';
import { median } from '../js/weather.js';

// The newest run of a model is some hours old when its forecast is fetched.
const DAY = 864e5, RUN_AGE = 5 * 36e5;
// `width`: the logarithm of it at once, its growth (logarithm, power of the days), the part more
// in the Alps, the weight of the models' spread; `at`: the four ends, in widths.
// Wind and gusts are in square roots: a strong wind is off by more.
const FITS = {
  temperature: { width: [-.3355, -2.3786, .3999, .1744, .5742], at: [-2.5673, -1.1065, 1.1919, 2.4543] },
  wind: { root: true, width: [-.776, -2.741, .1358, .4938, .733], at: [-1.732, -.6035, 1.5762, 2.9627] },
  gusts: { root: true, width: [-.7376, -2.7374, .2553, .3688, .4234], at: [-1.9539, -.7239, 1.4865, 2.8788] },
};
// Rain, of an hour or of a whole day: the square root of the amount has a logistic
// distribution, cut at zero. `middle`: a constant, then what multiplies the mean of the models'
// roots, the share of them that have rain, and their spread; `width`: the same
// with the days ahead and the summer (showers) too.
const RAIN = {
  hour: { middle: [-1.0625, .9987, .7455, .0195], width: [-1.3293, -.0051, .5832, .0202, .1359, -.0881], at: [-3.7032, -1.6886, 1.6309, 3.5783] },
  day: { middle: [-1.0774, .9765, .9029, -.0485], width: [-1.3096, .0165, .3059, .0809, .0733, -.1116], at: [-3.6829, -1.6714, 1.6576, 3.7002] },
};
const DRY = .05;
const root = v => Math.sqrt(Math.max(0, v)), mean = values => values.reduce((sum, v) => sum + v, 0) / values.length;
const spreadOf = values => { const m = mean(values); return Math.sqrt(values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1)); };
const numbers = values => Object.values(values ?? {}).filter(Number.isFinite);
// The days from the run of the models, fetched at `fetched`, to `t` (both ms).
export const daysAhead = (t, fetched) => Math.max(0, t - fetched + RUN_AGE) / DAY;

// Of 'temperature' (°C), 'wind' or 'gusts' (km/h): `value`, the forecast;
// `models`: { id: value }; `alps`: 0 to 1. Null with fewer than two models.
export function intervalOf(what, value, models, days, alps = 0) {
  const { root: rooted, width: [size, growth, power, more, weight], at } = FITS[what], scale = rooted ? root : v => v, all = numbers(models).map(scale);
  if (all.length < 2 || !Number.isFinite(value)) return null;
  const width = Math.hypot(Math.exp(size) * (1 + Math.exp(growth) * days ** Math.exp(power)) * (1 + more * alps), weight * spreadOf(all));
  return at.map(z => { const v = scale(value) + z * width; return rooted ? Math.max(0, v) ** 2 : v; });
}
// Of the precipitation (mm) of an 'hour' or a 'day' at `t`, from the models' amounts.
export function rainInterval(what, models, days, t) {
  const all = numbers(models), { middle: [a, b, c, d], width: w, at } = RAIN[what];
  if (all.length < 2) return null;
  const roots = all.map(root), m = mean(roots), spread = spreadOf(roots), wet = all.filter(v => v >= .1).length / all.length;
  const summer = Math.max(0, Math.cos((new Date(t).getUTCMonth() - 6.5) * Math.PI / 6));
  const middle = a + b * m + c * wet + d * spread, width = Math.max(.02, Math.exp(w[0]) + w[1] * m + w[2] * spread + w[3] * days + w[4] * summer * (m + .1) + w[5] * wet);
  // Never without the amount that is shown, the median.
  return holding(at.map(z => { const v = middle + z * width; return v < root(DRY) ? 0 : v * v; }), median(all));
}
// An interval stretched, where it must, to a value shown with it.
export const holding = (interval, value) => interval && interval.map((v, i) => i < 2 ? Math.min(v, value) : Math.max(v, value));

// Those of each hour of a forecast (withMedian), for the models fetched at
// `fetched`: [{ temperature, wind, gusts, precipitation }], without those that cannot be told.
export function intervals(forecast, [lat, lon], fetched) {
  const alps = inAlps(lat, lon);
  return forecast.time.map((s, i) => {
    const t = s * 1000, days = daysAhead(t, fetched), out = { precipitation: rainInterval('hour', forecast.amounts[i], days, t) };
    for (const [what, models] of [['temperature', forecast.models[i]], ['wind', forecast.winds[i]], ['gusts', forecast.blows[i]]]) out[what] = intervalOf(what, forecast[what]?.[i], models, days, alps);
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
  });
}

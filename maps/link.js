// The links of maps.open-meteo.com, which this page understands and writes too:
//   ?domain=<model>&time=2027-01-02T0300&model_run=2027-01-01T1800 and one of variable=<name>, chart=<one of CHARTS>,
//   sources=<name>:<how>,<name>:<how> (from the lowest map up) #zoom/latitude/longitude
// `how`: r colours, c lines, a wind in motion. Ours besides: s for still arrows, and @<model> after a map of another model than the page's.
import { describe } from '../js/omcatalog.js';

const tint = (r, g, b) => ({ unit: '%', stops: [[0, r, g, b, 0], [15, r, g, b, 20], [100, r, g, b, 210]] });
// A map: [variable, how, more].
export const CHARTS = {
  mslp: ['Pressure at sea level', ['pressure_msl', 'rc']],
  t2m_wind10m: ['Temperature and wind', ['temperature_2m', 'r'], ['wind_speed_10m', 'a']],
  t2m_mslp: ['Temperature and pressure', ['temperature_2m', 'r'], ['pressure_msl', 'c']],
  wind100m_mslp: ['Wind at 100 m and pressure', ['wind_speed_100m', 'ra'], ['pressure_msl', 'c']],
  wind10m_gusts: ['Gusts and wind', ['wind_gusts_10m', 'r'], ['wind_speed_10m', 'a']],
  cape_mslp: ['CAPE and pressure', ['cape', 'r'], ['pressure_msl', 'c']],
  tcwv_mslp: ['Water vapour and pressure', ['total_column_integrated_water_vapour', 'r'], ['pressure_msl', 'c']],
  cloud_cover: ['Low, middle and high clouds', ['cloud_cover_low', 'r', { scale: tint(200, 70, 60) }], ['cloud_cover_mid', 'r', { scale: tint(70, 160, 80) }], ['cloud_cover_high', 'r', { scale: tint(60, 100, 210) }]],
  rain_mslp: ['Precipitation and pressure', ['precipitation', 'r'], ['pressure_msl', 'c']],
  snowfall_mslp: ['Snowfall and pressure', ['snowfall', 'r'], ['pressure_msl', 'c']],
  cloud_rain: ['Clouds and precipitation', ['cloud_cover', 'r'], ['precipitation', 'r']],
  wind_cloud_rain: ['Wind, clouds and precipitation', ['wind_speed_10m', 'a'], ['cloud_cover', 'r'], ['precipitation', 'r']],
  freezing_level_mslp: ['Freezing level and pressure', ['freezing_level_height', 'r'], ['pressure_msl', 'c']],
  z500_t850: ['Temperature at 850 hPa, height of 500 hPa', ['temperature_850hPa', 'r'], ['geopotential_height_500hPa', 'c']],
  z500_mslp: ['Height of 500 hPa and pressure', ['geopotential_height_500hPa', 'r'], ['pressure_msl', 'c']],
  z500_t500: ['Temperature and height of 500 hPa', ['temperature_500hPa', 'r'], ['geopotential_height_500hPa', 'c']],
  z300_wind300: ['Wind and height of 300 hPa', ['wind_speed_300hPa', 'ra'], ['geopotential_height_300hPa', 'c']],
  wind200_mslp: ['Jet stream (200 hPa) and pressure', ['wind_speed_200hPa', 'ra'], ['pressure_msl', 'c']],
  wind850_mslp: ['Wind at 850 hPa and pressure', ['wind_speed_850hPa', 'ra'], ['pressure_msl', 'c']],
  rh700_z500: ['Humidity at 700 hPa, height of 500 hPa', ['relative_humidity_700hPa', 'r'], ['geopotential_height_500hPa', 'c']],
  vvel500_z500: ['Rising air and height of 500 hPa', ['vertical_velocity_500hPa', 'r'], ['geopotential_height_500hPa', 'c']],
  t850_z850: ['Temperature and height of 850 hPa', ['temperature_850hPa', 'r'], ['geopotential_height_850hPa', 'c']],
};
const HOW = { r: 'colors', c: 'lines', a: 'motion', s: 'arrows' }, waysOf = text => [...text].map(c => HOW[c]).filter(Boolean), lettersOf = as => Object.keys(HOW).filter(k => as.includes(HOW[k])).join('');
// Every part of a wind shows the wind.
const plain = name => describe(name).kind === 'wind' ? name.replace(/^wind_(speed|direction|u_component|v_component)_/, 'wind_speed_') : name;
export const waysFor = name => describe(name).kind === 'wind' ? ['colors', 'motion'] : ['colors'];
export const mapsOfChart = id => CHARTS[id]?.slice(1).map(([variable, how, more]) => ({ variable, as: waysOf(how), ...more }));
// What a chart asks for, of a list of variables: whether all of it is there.
export const chartFits = (id, names) => CHARTS[id].slice(1).every(([v]) => names.has(v));
const DEFAULT = { model: 'ecmwf_ifs', variable: 'temperature_2m', view: [3, 45, 10] };
const stamp = ms => new Date(ms).toISOString().slice(0, 16).replace(/:/g, ''), msOf = text => { const m = text?.match(/^(\d{4}-\d\d-\d\d)T(\d\d):?(\d\d)/), t = m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}Z`) : NaN; return Number.isNaN(t) ? null : t; };
// { model, maps: [{ variable, as, model? }], chart, time, run (ms or null), view: [zoom, latitude, longitude] }
export function readLink(search, hash = '') {
  const q = new URLSearchParams(search), model = q.get('domain')?.replace(/\W/g, '') || DEFAULT.model, chart = q.get('chart'); let maps = null;
  if (q.get('sources')) maps = q.get('sources').split(',').map(s => { const [, name, how = '', own] = s.match(/^(\w+)(?::(\w*))?(?:@(\w+))?$/) ?? []; if (!name) return null; const as = waysOf(how); return { variable: plain(name), as: as.length ? as : waysFor(name), ...(own && own !== model && { model: own }) }; }).filter(Boolean);
  if (!maps?.length && chart && Object.hasOwn(CHARTS, chart)) maps = mapsOfChart(chart);
  if (!maps?.length) { const name = plain(q.get('variable')?.replace(/\W/g, '') || DEFAULT.variable); maps = [{ variable: name, as: waysFor(name) }]; }
  const [z, lat, lon] = hash.replace(/^#/, '').split('/').map(parseFloat), view = [z, lat, lon].every(Number.isFinite) && Math.abs(lat) <= 90 ? [Math.max(0, Math.min(14, z)), lat, lon] : DEFAULT.view;
  return { model, maps, time: msOf(q.get('time')), run: msOf(q.get('model_run')), view };
}
const same = (a, b) => a.length === b.length && a.every((m, i) => m.variable === b[i].variable && !m.model && lettersOf(m.as) === lettersOf(b[i].as));
export const chartOf = maps => Object.keys(CHARTS).find(id => same(maps, mapsOfChart(id))) ?? null;
export function writeLink({ model, maps, time, run, view: [z, lat, lon] }) {
  const q = [`domain=${model}`], chart = chartOf(maps); if (time !== null) q.push(`time=${stamp(time)}`); if (run) q.push(`model_run=${stamp(run)}`);
  if (chart) q.push(`chart=${chart}`); else if (same(maps, [{ variable: maps[0]?.variable, as: waysFor(maps[0]?.variable ?? '') }])) q.push(`variable=${maps[0].variable}`);
  else if (maps.length) q.push(`sources=${maps.map(m => `${m.variable}:${lettersOf(m.as)}${m.model ? `@${m.model}` : ''}`).join()}`);
  return `?${q.join('&')}#${+z.toFixed(2)}/${+lat.toFixed(3)}/${+lon.toFixed(3)}`;
}

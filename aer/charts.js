// Maps that say more together, each [title, [variable, how, more], …] from the lowest: `how` r colours, c lines, a moving wind.
// The same sets as those of maps.open-meteo.com, but for those of ECMWF's weeks and of the forecasts of an ensemble.
const HOW = { r: 'colors', c: 'lines', a: 'motion' }, tint = (r, g, b) => ({ unit: '%', stops: [[0, r, g, b, 0], [15, r, g, b, 20], [100, r, g, b, 210]] });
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
  weeks_t_mslp: ['Warmth and pressure compared with the usual', ['temperature_2m_anomaly', 'r'], ['pressure_msl_anomaly', 'c']],
  weeks_rain_mslp: ['Precipitation and pressure compared with the usual', ['precipitation_anomaly', 'r'], ['pressure_msl_anomaly', 'c']],
  members_mslp: ['Pressure and its uncertainty', ['pressure_msl_members_spread', 'r'], ['pressure_msl_members_median', 'c']],
  t850_z850: ['Temperature and height of 850 hPa', ['temperature_850hPa', 'r'], ['geopotential_height_850hPa', 'c']],
};
// Its maps, and whether all of them are among the variables there are (a Set).
export const mapsOfChart = id => CHARTS[id].slice(1).map(([variable, how, more]) => ({ variable, as: [...how].map(c => HOW[c]), ...more }));
export const chartFits = (id, names) => CHARTS[id].slice(1).every(([variable]) => names.has(variable));

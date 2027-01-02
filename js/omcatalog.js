// What the variables and models of Open-Meteo's open data are called, in which units they are and the colours to show them
// in. Any variable has an entry: what is not known by its name takes its colours from the values on the map.

// ---- Colours ----
// A scale: { stops: [[value, r, g, b, a = 255], …], unit, by: how values run between stops ('log' for amounts) }.
const scale = (unit, text, more = {}) => ({ unit, ...more, stops: text.trim().split(/\s+/).map(s => { const [v, hex] = s.split('#'); return [+v, ...[0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)), hex.length > 6 ? parseInt(hex.slice(6, 8), 16) : 255]; }) });
const SCALES = {
  temperature: scale('°C', '-50#4a1a4f -40#7b2f8f -30#8a4fc0 -20#5b52cf -10#4f8fe8 -5#7fbdf0 0#c3e4ef 5#8fd0b0 10#7cc268 15#b9d45c 20#f2d35a 25#f4a845 30#e8693c 35#c9333f 40#8f1b45 50#4f0f2f'),
  wind: scale('m/s', '0#eef3f200 1#dfeeea60 3#a9dccc 6#6fc08a 9#a6cf5f 12#f0d55c 15#f2a848 19#e8693c 24#cf3350 30#a02a86 40#5d1f7a'),
  rain: scale('mm', '0.1#a9d4f500 0.11#a9d4f5 0.5#7ab2ec 1#4f90e0 2#3a70cc 4#2f9a78 7#86c552 10#f2d350 20#f0913c 50#d8343f 100#9a2a86 200#4f1a5f', { by: 'log' }),
  snow: scale('cm', '0.1#cfe6fa00 0.5#cfe6fa 2#9fcaf4 10#6f9fe6 25#5f74d4 50#7a52c4 100#9a3fb0 200#b83a86 400#6f1f4f', { by: 'log' }),
  percent: scale('%', '0#ffffff00 10#e6ebef50 50#b7c1ca 100#7f8b97'),
  humidity: scale('%', '0#a5672a 20#d6a35c 40#f0e2b4 60#b4dcc4 80#5fb0b0 100#2f6fa8'),
  chance: scale('%', '0#9fd0f500 5#cfe6fa80 30#8fc0f0 60#4f8fe0 90#3a52b8 100#5f2f9f'),
  pressure: scale('hPa', '940#4f4a9a 970#7f86c4 990#b4c6e0 1005#e6eef2 1013#ffffff 1020#fbeccb 1035#ecbc80 1060#b86f3a'),
  sun: scale('W/m²', '0#26324f00 20#5f5f7f90 100#a08f7f 300#e0c070 600#f7e08a 900#fff3c4 1100#ffffff'),
  cape: scale('J/kg', '50#fff3c400 200#f7e6a0 500#f4cf66 1000#f0a044 2000#e0603c 3000#c0305a 5000#7a2a86'),
  height: scale('m', '0#5f52b8 500#5f8fe0 1500#8fd0c4 2500#c4dc7f 3500#f2cf66 4500#e8844a 6000#a8324f'),
  visibility: scale('m', '50#4f5f9f 1000#8f9fc8 5000#c4cedf 10000#e6ebf290 20000#ffffff00', { by: 'log' }),
  waves: scale('m', '0#dff3f5 0.5#a9dce6 1#6fb8dc 2#4f86d0 3#5f5fc0 5#a04fb8 8#d83f86 12#f2a05c'),
  seconds: scale('s', '0#f2f5f0 4#b4dcd0 8#6fb0cf 12#5f78c4 16#8f4fb0 22#c8386f'),
  air: scale('µg/m³', '0#7fd0c4 10#a6d67f 25#f2dc66 50#f09f48 100#dc4f4a 200#9a3f8f 400#5f2f4f'),
  dust: scale('µg/m³', '1#f7edd000 10#f0dfae 50#e0b870 200#c4863f 1000#8a4f2a 3000#4f2a1f', { by: 'log' }),
  pollen: scale('/m³', '0.5#e6f2c400 1#dcecaa 10#f2dc66 50#f09a48 200#d8484a 500#8f2f6f', { by: 'log' }),
  direction: scale('°', '0#c8384f 90#f2c84f 180#4fa87a 270#4f7fd0 360#c8384f'),
  uv: scale('', '0#8fc46f 3#f2dc5c 6#f09a48 8#dc4a48 11#9a4fb0 14#5f2f8a'),
  warmer: scale('°C', '-10#3f2f8f -6#3a6fc0 -3#7fb4e4 -1#c9e2f2 0#f7f7f7 1#f8dcc4 3#f0a06a 6#d8503f 10#8f1b45'),
  wetter: scale('mm', '-60#8a5220 -30#c08a48 -10#e6cf9f 0#f7f7f7 10#b4dfd0 30#4fa8a8 60#1f5f8f'),
  sunnier: scale('h', '-25#4f5f8f -12#8f9fc8 -4#d0d8e8 0#f7f7f7 4#fbecb4 12#f4c850 25#e0902a'),
  higher: scale('hPa', '-15#5a4a9f -8#8f88cc -3#cfcfe8 0#f7f7f7 3#f6e0bc 8#e8b070 15#b0662f'),
  sunHours: scale('h', '0#8f9fb8 15#c4ccd4 35#f2e6b0 60#f6cf5c 90#ee9a34'),
  unsure: scale('', '0#eef3f200 1#dcecd8 2#f2e29a 4#f0a850 7#c8406a 12#6a2a86'),
  rarer: scale('', '-1#8a5220 -0.5#dcb878 0#f7f7f7 0.5#7fc4c0 1#1f5f8f'),
  change: scale('', '-1#3a5fb0 -0.5#8fb4e0 0#f7f7f7 0.5#f0ae8a 1#b0323f'),
};
// From the smallest to the largest value there is, when nothing better is known.
const AUTO = ['26466d', '3b82a0', '64b6a0', 'b5d97c', 'f4d35e', 'ee964b', 'c8384f'];
export function autoScale(low, high, unit = '') { const span = high - low || 1; return { unit, stops: AUTO.map((hex, i) => [low + span * i / (AUTO.length - 1), ...[0, 2, 4].map(k => parseInt(hex.slice(k, k + 2), 16)), 255]) }; }

// ---- Variables ----
// [pattern, title, scale or null (from the values), { unit, factor, kind }]: `factor`: from the file's unit to that of the scale; the first that fits.
const KINDS = [
  [/_(anomaly|efi|sot\d+|anomaly_\w+)$/, null, null], [/_spread$/, null, null],
  [/^wind_gusts/, 'Wind gusts', 'wind'], [/^wind_(speed|direction|u_component|v_component)/, 'Wind', 'wind', { kind: 'wind' }],
  [/^(temperature|surface_temperature|dew_point|soil_temperature|sea_surface_temperature|wet_bulb)/, null, 'temperature'],
  [/^relative_humidity/, 'Relative humidity', 'humidity'], [/^cloud_(cover|fraction)/, null, 'percent'], [/probability/, null, 'chance'],
  [/^(precipitation|rain|showers|hail)(_member\d+|_mean)?$/, null, 'rain'], [/^precipitation_type|^weather_code|^categorical/, null, null],
  [/^snowfall(_member\d+)?$/, 'Snowfall', 'snow'], [/^snowfall_water_equivalent/, 'Snowfall (as water)', 'rain'], [/^snow_depth_water/, 'Snow on the ground (as water)', 'rain'], [/^snow_depth/, 'Snow on the ground', 'snow', { factor: 100 }],
  [/^vertical_velocity/, 'Vertical velocity', null, { unit: 'm/s' }], [/^(pressure_msl|surface_pressure)/, null, 'pressure', { lines: 4 }], [/^geopotential_height/, 'Geopotential height', null, { unit: 'm', lines: 40 }],
  [/radiation|_heat_flux/, null, 'sun'], [/^sunshine_duration/, 'Sunshine', null, { unit: 'min', factor: 1 / 60 }], [/^cape/, 'CAPE', 'cape'], [/^convective_inhibition/, null, null, { unit: 'J/kg' }],
  [/^(freezing_level|snowfall_height|cloud_(base|top|ceiling)|convective_cloud|boundary_layer)/, null, 'height'], [/^visibility/, 'Visibility', 'visibility'],
  [/wave_height/, null, 'waves'], [/wave.*period/, null, 'seconds'], [/direction/, null, 'direction'], [/^dust/, 'Dust', 'dust'], [/_pollen$/, null, 'pollen'],
  [/^(pm|nitrogen|ozone|sulphur|ammonia|carbon_monoxide|.*aerosol$|.*carbon$|.*matter$)/, null, null, { unit: 'µg/m³' }], [/^uv_index/, null, 'uv'],
  [/^sea_level_height|^sea_ice_thickness/, null, null, { unit: 'm' }], [/^lightning_potential/, null, null, { unit: 'J/kg' }], [/^ocean_[uv]_current/, null, null, { unit: 'm/s' }], [/^soil_moisture/, null, null, { unit: 'm³/m³' }], [/^vertical_velocity|^updraft/, null, null, { unit: 'm/s' }], [/water_vapour|column_water/, null, null, { unit: 'kg/m²' }],
];
// Names that say more than a quantity: ECMWF's weeks, and what all forecasts of an ensemble say together (`…_members_…`, made in
// omweather.js). [pattern, title, scale, { level, unit, factor, lines, like: the variable whose colours it has, difference: between two
// temperatures, group: 'weeks' or 'members' }]; `$1` in a level is from the name.
const WEEKS = { group: 'weeks' }, ALL = { group: 'members' };
const SPECIAL = [
  [/^temperature_2m_anomaly$/, 'Warmer or colder than usual', 'warmer', { ...WEEKS, difference: true }], [/^precipitation_anomaly$/, 'Wetter or drier than usual', 'wetter', WEEKS],
  [/^sunshine_duration_anomaly$/, 'More or less sunshine than usual', 'sunnier', { ...WEEKS, factor: 1 / 3600 }], [/^pressure_msl_anomaly$/, 'Higher or lower pressure than usual', 'higher', { ...WEEKS, lines: 2 }],
  [/^snow_depth_water_equivalent_anomaly$/, 'More or less snow on the ground than usual (as water)', 'wetter', WEEKS], [/^sea_surface_temperature_anomaly$/, 'Sea warmer or colder than usual', 'warmer', { ...WEEKS, difference: true }],
  [/^temperature_2m_anomaly_gt(\d)$/, 'Chance of warmer than usual', 'chance', { ...WEEKS, level: '> $1 °C', difference: true }], [/^temperature_2m_anomaly_ltm(\d)$/, 'Chance of colder than usual', 'chance', { ...WEEKS, level: '> $1 °C', difference: true }],
  [/^precipitation_anomaly_gt(\d+)$/, 'Chance of wetter than usual', 'chance', { ...WEEKS, level: '> $1 mm' }],
  [/^temperature_2m_efi$/, 'How unusual the temperature is', 'change', WEEKS], [/^precipitation_efi$/, 'How unusual the precipitation is', 'rarer', WEEKS],
  [/^temperature_2m_mean$/, 'Mean temperature', 'temperature', { ...WEEKS, like: 'temperature_2m' }], [/^precipitation_mean$/, 'Precipitation of the week', 'rain', { ...WEEKS, like: 'precipitation' }],
  [/^snowfall_water_equivalent_mean$/, 'Snowfall of the week (as water)', 'rain', WEEKS], [/^sunshine_duration_mean$/, 'Sunshine of the week', 'sunHours', { ...WEEKS, factor: 1 / 3600 }],
  [/^pressure_msl_mean$/, 'Mean pressure', 'pressure', { ...WEEKS, lines: 4, like: 'pressure_msl' }], [/^sea_surface_temperature_mean$/, 'Mean sea temperature', 'temperature', { ...WEEKS, like: 'sea_surface_temperature' }],
  [/^wind_(?:speed|direction|u_component|v_component)_(10m|100m)_mean$/, 'Prevailing wind', 'wind', { ...WEEKS, kind: 'wind', level: '$1', like: 'wind_speed_10m' }],
  ...[['temperature_2m', 'Temperature of all forecasts', 'temperature'], ['pressure_msl', 'Pressure of all forecasts', 'pressure', { lines: 4 }], ['wind_gusts_10m', 'Gusts of all forecasts', 'wind']].flatMap(([name, title, colours, more]) =>
    [['median', 'Middle of the forecasts'], ['low', '1 in 10 is lower'], ['high', '1 in 10 is higher']].map(([of, level]) => [new RegExp(`^${name}_members_${of}$`), title, colours, { ...ALL, ...more, level, like: name }])),
  [/^temperature_2m_members_spread$/, 'Uncertainty of the temperature', 'unsure', { ...ALL, unit: '°C', difference: true }], [/^pressure_msl_members_spread$/, 'Uncertainty of the pressure', 'unsure', { ...ALL, unit: 'hPa' }],
  [/^temperature_2m_members_below_(\d+)$/, 'Chance of frost', 'chance', { ...ALL, level: '< $1 °C' }], [/^temperature_2m_members_above_(\d+)$/, 'Chance of heat', 'chance', { ...ALL, level: '> $1 °C' }],
  [/^wind_gusts_10m_members_above_(\d+)$/, 'Chance of strong gusts', 'chance', { ...ALL, level: '> $1 km/h' }], [/^precipitation_members_above_(\d+)_24h$/, 'Chance of precipitation in 24 hours', 'chance', { ...ALL, level: '> $1 mm', day: true }],
];
// What can be made of the members among a model's variables; totals of 24 hours only of a model with steps of 6, as they take all of them.
const OF_MEMBERS = { temperature_2m: ['median', 'low', 'high', 'spread', 'below_0', 'above_30', 'above_35'], pressure_msl: ['median', 'low', 'high', 'spread'], wind_gusts_10m: ['median', 'low', 'high', 'above_50', 'above_75', 'above_100'] };
export function ofMembers(names, step = 0) {
  const have = new Set(names), out = Object.entries(OF_MEMBERS).filter(([n]) => have.has(`${n}_member01`)).flatMap(([n, all]) => all.map(of => `${n}_members_${of}`));
  return have.has('precipitation_member01') && step === 6 * 36e5 ? [...out, ...[1, 10, 30, 50].map(mm => `precipitation_members_above_${mm}_24h`)] : out;
}
const PM = { pm10: 'PM10', pm2_5: 'PM2.5', cape: 'CAPE', uv_index: 'UV index', pressure_msl: 'Pressure at sea level' };
const words = name => PM[name] ?? name.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
// The level at the end of a name: '10m', '850hPa', '0 to 7 cm'; and the forecast of an ensemble.
const LEVEL = /_(\d+(?:_to_\d+)?(?:m|hPa|cm))(?=_|$)/, MEMBER = /_member(\d+)$/;
// A variable as shown: { name, title, level, member, unit, factor, scale (null: autoScale), kind: 'wind' or 'plain', lines: the step between its lines, if it is often shown so }.
// Of the SPECIAL ones also `special` (their group), `like`, `difference` and `day` (of the 24 hours that follow).
export function describe(name) {
  for (const [pattern, title, colours, { level = null, unit, factor = 1, lines = null, kind = 'plain', group, like = null, difference = false, day = false }] of SPECIAL) {
    const m = name.match(pattern); if (m) return { name, kind, level: level?.replace('$1', m[1]) ?? null, member: null, title, unit: unit ?? SCALES[colours].unit, factor, scale: SCALES[colours], lines, special: group, like, difference, day };
  }
  const level = name.match(LEVEL)?.[1] ?? null, member = name.match(MEMBER)?.[1] ?? null, bare = name.replace(MEMBER, '').replace(LEVEL, '');
  const [, title = null, colours = null, { kind = 'plain', unit, factor = 1, lines = null } = {}] = KINDS.find(([p]) => p.test(name)) ?? [];
  const found = colours ? SCALES[colours] : null;
  return { name, kind, level: level?.replaceAll('_to_', '–') ?? null, member: member === null ? null : +member, title: title ?? words(bare), unit: unit ?? found?.unit ?? '', factor, scale: found, lines };
}
// The variables of a list for choosing: winds once for each level, sorted by title and level (from the ground up). [{ title, options: [{ name, level, member }] }].
export function choices(names) {
  const groups = new Map(), height = l => l === null ? 0 : /^[<>]/.test(l) ? parseFloat(l.slice(2)) : /hPa/.test(l) ? 2000 - parseFloat(l) : /cm/.test(l) ? -parseFloat(l) : parseFloat(l);
  for (const name of names) {
    const d = describe(name), wind = d.kind === 'wind' && name.replace(/^wind_(speed|direction|u_component|v_component)_/, 'wind_speed_'); if (!groups.has(d.title)) groups.set(d.title, new Map());
    groups.get(d.title).set(wind || name, { name: wind || name, level: d.level, member: d.member });
  }
  return [...groups].map(([title, all]) => ({ title, options: [...all.values()].sort((a, b) => height(a.level) - height(b.level) || (a.member ?? -1) - (b.member ?? -1)) })).sort((a, b) => a.title.localeCompare(b.title));
}
// 1024 colours from a scale's first to its last value, and where a value is among them.
export const SHADES = 1024;
export function shades({ stops, by }) {
  const log = by === 'log', to = v => log ? Math.log(v) : v, low = to(stops[0][0]), high = to(stops.at(-1)[0]), out = new Uint8Array(SHADES * 4);
  for (let i = 0, k = 1; i < SHADES; i++) {
    const x = low + (high - low) * i / (SHADES - 1); while (k < stops.length - 1 && x > to(stops[k][0])) k++;
    const a = stops[k - 1], b = stops[k], q = Math.max(0, Math.min(1, (x - to(a[0])) / (to(b[0]) - to(a[0]) || 1)));
    for (let c = 0; c < 4; c++) out[4 * i + c] = (a[c + 1] ?? 255) + ((b[c + 1] ?? 255) - (a[c + 1] ?? 255)) * q;
  }
  return { colors: out, low, high, log };
}

// ---- Models ----
const WHO = { cams: 'CAMS', chmi: 'ČHMÚ', cma: 'CMA', cmc: 'Environment Canada', dmi: 'DMI', dwd: 'DWD', ecmwf: 'ECMWF', geosphere: 'GeoSphere Austria', italia: 'ItaliaMeteo–ARPAE', jma: 'JMA', kma: 'KMA', knmi: 'KNMI', meteofrance: 'Météo-France', meteoswiss: 'MeteoSwiss', metno: 'MET Norway', ncep: 'NOAA', ukmo: 'Met Office', bom: 'BOM', google: 'Google', glofas: 'GloFAS' };
const TITLES = { ecmwf_ifs: 'ECMWF IFS HRES', ecmwf_ec46_weekly: 'ECMWF, weeks 1 to 6', ecmwf_ifs_europe_ensemble: 'ECMWF IFS, 51 forecasts', ecmwf_aifs_europe_ensemble: 'ECMWF AIFS, 51 forecasts' };
export const makerOf = model => WHO[model.split('_')[0]] ?? model.split('_')[0].toUpperCase();
export function modelTitle(model) {
  if (COMPOSITES[model]) return COMPOSITES[model].title; if (TITLES[model]) return TITLES[model];
  const rest = model.replace(/^(italia_meteo_arpae|[a-z]+)_/, '').replace(/(\D)0(\d{1,3})(?=_|$)/, '$1 0.$2°').replaceAll('_', ' ').replace(/\b(icon|ifs|aifs|wam|gfs|gefs|hrrr|nam|nbm|rrfs|arome|arpege|gem|gdps|rdps|hrdps|geps|msm|gsm|ch1|ch2|2i|eps|ruc|d2|eu|pp|uk|us|ec46|aigfs|aigefs|hgefs|claef|gfswave|aicon|hd|cz|ewam|gwam)\b/g, w => w.toUpperCase()).replace(/(^| )([a-z])/g, w => w.toUpperCase());
  return `${makerOf(model)} ${rest}`.replace(/ +/g, ' ');
}
// Models of one service shown as one, the finest first: where it has no value the next one does.
export const COMPOSITES = {
  dwd_icon_seamless: { title: 'DWD ICON seamless', models: ['dwd_icon_d2_native', 'dwd_icon_eu_native', 'dwd_icon_global_native'] },
  meteoswiss_icon_seamless: { title: 'MeteoSwiss ICON seamless', models: ['meteoswiss_icon_ch1', 'meteoswiss_icon_ch2'] },
  meteofrance_seamless: { title: 'Météo-France seamless', models: ['meteofrance_arome_france_hd', 'meteofrance_arome_france0025', 'meteofrance_arpege_europe', 'meteofrance_arpege_world025'] },
  cmc_gem_seamless: { title: 'Environment Canada seamless', models: ['cmc_gem_hrdps', 'cmc_gem_rdps_10km', 'cmc_gem_gdps_15km'] },
  ncep_gfs_seamless: { title: 'NOAA seamless', models: ['ncep_hrrr_conus', 'ncep_gfs013', 'ncep_gfs025'] },
  ukmo_seamless: { title: 'Met Office seamless', models: ['ukmo_uk_deterministic_2km', 'ukmo_global_deterministic_10km'] },
  jma_seamless: { title: 'JMA seamless', models: ['jma_msm', 'jma_gsm'] },
  knmi_seamless: { title: 'KNMI seamless', models: ['knmi_harmonie_arome_netherlands', 'knmi_harmonie_arome_europe', 'ecmwf_ifs'] },
  chmi_seamless: { title: 'ČHMÚ seamless', models: ['chmi_aladin_cz_1km', 'chmi_aladin_central_europe_2km'] },
  aer: { title: 'Alps, Italy, world', models: ['meteoswiss_icon_ch1', 'italia_meteo_arpae_icon_2i', 'ecmwf_ifs'] },
};
export const modelsOf = model => COMPOSITES[model]?.models ?? [model];

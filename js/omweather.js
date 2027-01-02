// The forecasts of Open-Meteo's open data on AWS (CC BY 4.0, https://github.com/open-meteo/open-data), read
// straight from the files, without a server of ours or a request limit: any variable of any model there,
// at any of its times, over a piece of the world as a regular grid of latitudes and longitudes.
//
//   const weather = omWeather(), meta = await weather.latest('ecmwf_ifs');
//   const grid = await weather.grid('ecmwf_ifs'), lattice = latticeFor(grid, { bounds, zoom });
//   const values = await weather.field({ model: 'ecmwf_ifs', run: meta.run, time: meta.times[5], variable: 'temperature_2m', lattice });
//
// A model needs no entry here: its files say what they hold and where (omgrid.js). Values are
// those of the files: °C, mm, %, hPa, m and, for the wind, m/s.
import { openOm, byteSource } from './omfile.js';
import { gridOf, needsCoordinates } from './omgrid.js';

export const BUCKET = 'https://openmeteo.s3.amazonaws.com';
const RAD = Math.PI / 180, FRESH = 5 * 60e3;
export const runFolder = run => { const t = new Date(run).toISOString(); return `${t.slice(0, 10).replaceAll('-', '/')}/${t.slice(11, 13)}${t.slice(14, 16)}Z`; };
export const fileUrl = (model, run, time, base = BUCKET) => `${base}/data_spatial/${model}/${runFolder(run)}/${new Date(time).toISOString().slice(0, 16).replace(':', '')}.om`;
// Things remembered, the least recently used forgotten first; a promise that fails is forgotten at once.
export function recent(most) {
  const kept = new Map();
  return { kept, get(key, make) {
    let v = kept.get(key); kept.delete(key);
    if (v === undefined) { v = make(); v?.catch?.(() => { if (kept.get(key) === v) kept.delete(key); }); }
    kept.set(key, v); while (kept.size > most) kept.delete(kept.keys().next().value);
    return v;
  } };
}

// ---- Lattices: { west, south, dLon, dLat, nx, ny }, rows south to north ----
const NICE = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128], BLOCK = 16;
// The lattice to read a grid on for a view { bounds: [w, s, e, n], zoom (of tiles of 512 pixels) }: on the grid's own places where it has
// rows and columns of equal latitude and longitude, otherwise about as far apart; fewer where the view is so wide that
// they would be closer than `px` pixels, or more than `cap`. It reaches beyond the view by `margin` of its size (and `least` degrees), and its edges
// are at round numbers of places, so that it stays the same while the map moves a little.
export function latticeFor(grid, { bounds: [w, s, e, n], zoom = null }, { px = 1.5, cap = 6e5, margin = .25, least = 0 } = {}) {
  const LIMIT = 85, span = Math.min(360, Math.max(1e-6, e - w)), turnTo = grid.global ? 0 : 360 * Math.round(((grid.bounds[0] + grid.bounds[2]) / 2 - (w + e) / 2) / 360);
  w += turnTo; e += turnTo; s = Math.max(-LIMIT, s); n = Math.min(LIMIT, n);
  const middle = Math.max(-80, Math.min(80, (s + n) / 2)), cos = Math.cos(middle * RAD), pixel = zoom === null ? span / 1000 : 360 / (512 * 2 ** zoom);
  const plain = grid.kind === 'plain', dLat = plain ? Math.abs(grid.dy) : grid.cell, dLon = plain ? Math.abs(grid.dx) : grid.cell * 2 ** Math.max(0, Math.floor(Math.log2(1 / cos) + .25));
  const east = Math.max(least, (e - w) * margin), north = Math.max(least, (n - s) * margin), x0 = plain ? grid.x0 : 0, y0 = plain ? grid.y0 : 0;
  const times = wanted => NICE.find(k => k >= wanted - .35) ?? NICE.at(-1);
  for (let step = px; ; step *= 1.15) {
    const kx = times(step * pixel / dLon), ky = times(step * pixel * cos / dLat), X = dLon * kx, Y = dLat * ky;
    // In places from the grid's first one.
    let i0 = Math.floor((w - east - x0) / X / BLOCK) * BLOCK, i1 = Math.ceil((e + east - x0) / X / BLOCK) * BLOCK, j0 = Math.floor((s - north - y0) / Y / BLOCK) * BLOCK, j1 = Math.ceil((n + north - y0) / Y / BLOCK) * BLOCK;
    const low = Math.max(-LIMIT, grid.bounds[1]), high = Math.min(LIMIT, grid.bounds[3]), e6 = 1e-6;
    j0 = Math.max(j0, Math.ceil((low - y0) / Y - e6)); j1 = Math.min(j1, Math.floor((high - y0) / Y + e6));
    if (!grid.global) { i0 = Math.max(i0, Math.ceil((grid.bounds[0] - x0) / X - e6)); i1 = Math.min(i1, Math.floor((grid.bounds[2] - x0) / X + e6)); }
    // All around: one place more, so that it closes.
    else if ((i1 - i0) * X > 360) { const around = Math.ceil(360 / X - e6), half = Math.floor(around / 2); i0 = Math.floor(((w + e) / 2 - x0) / X / BLOCK) * BLOCK - half; i1 = i0 + around; }
    i1 = Math.max(i0 + 1, i1); j1 = Math.max(j0 + 1, j1);
    const nx = i1 - i0 + 1, ny = j1 - j0 + 1;
    if (nx * ny > cap && kx < NICE.at(-1)) continue;
    const round = v => Math.round(v * 1e7) / 1e7;
    return { west: round(x0 + i0 * X), south: round(y0 + j0 * Y), dLon: round(X), dLat: round(Y), nx, ny };
  }
}
export const latticeKey = ({ west, south, dLon, dLat, nx, ny }) => [west, south, dLon, dLat, nx, ny].join();

// ---- What to read of a field for a lattice, and how to put it together ----
// { chunks: their numbers, in order; at: for each place `points` positions in what OmArray.read gives for them (−1: none); weight: of 65535 }.
// `array`: of the chunks' layout. Far apart places, and those that are the grid's own, take the nearest value, others those around it in proportion.
export function planFor(grid, array, lattice) {
  const { west, south, dLon, dLat, nx, ny } = lattice, on = (v, v0, step) => { const q = (v - v0) / step; return Math.abs(q - Math.round(q)) < .01; }, own = grid.kind === 'plain' && on(south, grid.y0, grid.dy) && on(west, grid.x0, grid.dx) && on(dLat, 0, grid.dy) && on(dLon, 0, grid.dx), points = own || dLat > grid.cell * 1.4 ? 1 : grid.points, total = nx * ny;
  const at = new Int32Array(total * points).fill(-1), weight = points > 1 ? new Uint16Array(total * points) : null, where = new Float64Array(grid.points), share = new Float64Array(grid.points);
  const { cy, cx, columns, size } = array, wide = array.nx, tall = array.ny, slot = new Int32Array(columns * Math.ceil(tall / cy)).fill(-1);
  for (let j = 0, o = 0; j < ny; j++) for (let i = 0; i < nx; i++, o += points) {
    const n = grid.locate(west + i * dLon, south + j * dLat, where, share);
    if (!n) continue;
    if (points === 1) { let b = 0; for (let q = 1; q < n; q++) if (share[q] > share[b]) b = q; at[o] = where[b]; }
    else for (let q = 0; q < n; q++) { const v = Math.round(share[q] * 65535); if (v) { at[o + q] = where[q]; weight[o + q] = v; } }
  }
  const chunkOf = k => { const y = Math.floor(k / wide); return Math.floor(y / cy) * columns + Math.floor((k - y * wide) / cx); };
  for (let o = 0; o < at.length; o++) if (at[o] >= 0) slot[chunkOf(at[o])] = 0;
  const chunks = []; slot.forEach((v, c) => { if (v === 0) { slot[c] = chunks.length; chunks.push(c); } });
  for (let o = 0; o < at.length; o++) {
    const k = at[o]; if (k < 0) continue;
    const y = Math.floor(k / wide), x = k - y * wide, c = Math.floor(y / cy) * columns + Math.floor(x / cx);
    at[o] = slot[c] * size + y % cy * Math.min(cx, wide - Math.floor(x / cx) * cx) + x % cx;
  }
  return { chunks, at, weight, points, total };
}
// The values of a lattice's places. Those without a value do not count; where they are most of it there is none.
export function gather({ at, weight, points, total }, data) {
  const out = new Float32Array(total);
  if (points === 1) { for (let k = 0; k < total; k++) out[k] = at[k] < 0 ? NaN : data[at[k]]; return out; }
  for (let k = 0, o = 0; k < total; k++) {
    let sum = 0, all = 0;
    for (const end = o + points; o < end; o++) { if (at[o] < 0) continue; const v = data[at[o]]; if (v === v) { sum += v * weight[o]; all += weight[o]; } }
    out[k] = all > 32767 ? sum / all : NaN;
  }
  return out;
}

// ---- Variables made from others ----
// The part of a wind's name after its kind: 'wind_speed_10m' → ['speed', '10m'].
const windName = name => name.match(/^wind_(speed|direction|u_component|v_component)_(.+)$/)?.slice(1) ?? null;
const MAGNUS = [17.625, 243.04], damp = t => Math.exp(MAGNUS[0] * t / (MAGNUS[1] + t));
const DERIVED = [
  [/^relative_humidity_(.+)$/, l => [`temperature_${l}`, `dew_point_${l}`], (t, d) => Math.min(100, 100 * damp(d) / damp(t))],
  [/^dew_point_(.+)$/, l => [`temperature_${l}`, `relative_humidity_${l}`], (t, h) => { const g = Math.log(Math.max(h, .1) / 100) + MAGNUS[0] * t / (MAGNUS[1] + t); return MAGNUS[1] * g / (MAGNUS[0] - g); }],
  [/^snowfall$/, () => ['snowfall_water_equivalent'], mm => mm * .7],
  [/^rain$/, () => ['precipitation', 'snowfall_water_equivalent'], (all, snow) => Math.max(0, all - snow)],
];
// The variables that can be had from those of a model's list, besides them.
export function derivable(names) {
  // Not from differences from the usual and the like.
  const have = new Set(names), out = new Set();
  for (const name of names) {
    if (/_(anomaly|spread|efi|sot\d+)(_|$)/.test(name)) continue;
    const [kind, level] = windName(name) ?? [];
    if (kind && (have.has(`wind_u_component_${level}`) && have.has(`wind_v_component_${level}`) || have.has(`wind_speed_${level}`) && have.has(`wind_direction_${level}`))) for (const k of ['speed', 'direction', 'u_component', 'v_component']) out.add(`wind_${k}_${level}`);
    if (name.startsWith('temperature_')) { const l = name.slice(12); if (have.has(`dew_point_${l}`)) out.add(`relative_humidity_${l}`); if (have.has(`relative_humidity_${l}`)) out.add(`dew_point_${l}`); }
  }
  if (have.has('snowfall_water_equivalent')) { out.add('snowfall'); if (have.has('precipitation')) out.add('rain'); }
  return [...out].filter(n => !have.has(n)).sort();
}

// Where the coordinates of DWD's cells are, by how many there are.
const CELLS = { 542040: 'dwd_icon_d2_native', 768608: 'dwd_icon_eu_native', 2949120: 'dwd_icon_global_native', 1310720: 'dwd_icon_global_eps_native' };
export class Missing extends Error {}
// Not all models keep to the units of the others: some pressures are in Pa, JMA's heights in tens of metres, and where
// there is no freezing level some have ±100,000 m.
export function righted(model, variable, values) {
  if (/^(pressure_msl|surface_pressure)/.test(variable)) return values.some(v => v > 2e3) ? values.map(v => v / 100) : values;
  if (/^jma_/.test(model) && /^geopotential_height_/.test(variable)) return values.map(v => v * 10);
  if (/^(freezing_level_height|snowfall_height)/.test(variable) && values.some(v => Math.abs(v) > 2e4)) return values.map(v => Math.abs(v) > 2e4 ? NaN : v);
  if (/^sea_surface_temperature(_mean)?$/.test(variable) && values.some(v => v > 200)) return values.map(v => v - 273.15);
  return values;
}
// What all forecasts of an ensemble say together: 'temperature_2m_members_spread' → the variable, what of it, a limit (of winds in
// km/h), and whether of the total of the 24 hours that follow.
const membersOf = name => { const m = name?.match(/^(.+)_members_(median|low|high|spread|above|below)(?:_(\d+))?(_24h)?$/); return m && { of: m[1], what: m[2], limit: +m[3] / (/^wind_/.test(m[1]) ? 3.6 : 1), day: !!m[4] }; };
// `all`: an array for each forecast; only the numbers `at` are needed.
function together(all, { what, limit }, at) {
  const size = all[0].length, out = new Float32Array(size).fill(NaN), many = all.length, one = new Float32Array(many), rank = { median: .5, low: .1, high: .9 }[what] * (many - 1), low = Math.floor(rank), share = rank - low, done = new Uint8Array(size);
  for (const k of at) {
    if (k < 0 || done[k]) continue; done[k] = 1;
    let sum = 0, more = 0, less = 0; for (let m = 0; m < many; m++) { const v = one[m] = all[m][k]; sum += v; if (v > limit) more++; if (v < limit) less++; }
    if (sum !== sum) continue;
    if (what === 'above') out[k] = 100 * more / many; else if (what === 'below') out[k] = 100 * less / many;
    else if (what === 'spread') { const mean = sum / many; let far = 0; for (let m = 0; m < many; m++) far += (one[m] - mean) ** 2; out[k] = Math.sqrt(far / (many - 1)); }
    else { one.sort(); out[k] = one[low] + share * ((one[low + 1] ?? one[low]) - one[low]); }
  }
  return out;
}

export function omWeather({ source = byteSource(), fetch: get = (...a) => fetch(...a), base = BUCKET, now = () => Date.now() } = {}) {
  const metas = new Map(), files = recent(80), statics = recent(6), grids = new Map(), plans = recent(6), orders = new Map();
  const orderOf = model => { if (!orders.has(model)) orders.set(model, new Map()); return orders.get(model); };
  async function json(url, signal) {
    for (let n = 1; ; n++) {
      let response;
      try { response = await get(url, { cache: 'no-cache', signal }); } catch (error) { if (signal?.aborted || n > 2) throw error; await new Promise(r => setTimeout(r, 500 * n)); continue; }
      if (response.ok) return response.json();
      if (n > 2 || response.status < 500 && response.status !== 429) throw Object.assign(new Error(`Forecast HTTP ${response.status}`), { status: response.status });
      await new Promise(r => setTimeout(r, 500 * n));
    }
  }
  // A model's description of its files by place, asked for again after some minutes.
  const descriptions = new Map();
  function metaOf(url) {
    const old = descriptions.get(url); if (old && now() - old.asked < FRESH) return old.promise;
    const entry = { asked: now(), promise: json(url) }; descriptions.set(url, entry); entry.promise.catch(() => { if (descriptions.get(url) === entry) descriptions.delete(url); });
    return entry.promise;
  }
  const metaFrom = m => ({ run: Date.parse(m.reference_time), times: m.valid_times.map(t => Date.parse(t)).sort((a, b) => a - b), variables: m.variables, wkt: m.crs_wkt, made: Date.parse(m.last_modified_time) });
  // Once for all who ask at the same time; a run never changes, the newest is asked for again after some minutes.
  function meta(url, lasting) {
    const old = metas.get(url);
    if (old && (lasting || now() - old.asked < FRESH)) return old.promise;
    const entry = { asked: now(), promise: json(url).then(metaFrom) };
    metas.set(url, entry); entry.promise.catch(() => { if (metas.get(url) === entry) metas.delete(url); });
    return entry.promise;
  }
  // A file by place: it changes in place, so its name has a mark of the time for what is remembered of it.
  const chunkFile = (model, variable, c, options) => { const url = `${base}/data/${model}/${variable}/chunk_${c}.om?${Math.floor(now() / FRESH)}`; return files.get(url, () => openOm(url, source, options)); };
  async function shapeOf(model, variable) {
    if (!variable) return (await weather.still(model, 'HSURF')).root;
    const { chunk_time_length: long, temporal_resolution_seconds: step } = await metaOf(`${base}/data/${model}/static/meta.json`), { root } = await chunkFile(model, variable, Math.floor(now() / 1000 / step / long));
    return { ny: root.dims[0], nx: root.dims[1] };
  }
  const weather = {
    source, base,
    // The names of all models there are.
    async models() {
      const response = await get(`${base}/?list-type=2&prefix=data_spatial/&delimiter=/`); if (!response.ok) throw new Error(`Forecast HTTP ${response.status}`);
      return [...(await response.text()).matchAll(/<Prefix>data_spatial\/([^/<]+)\/<\/Prefix>/g)].map(m => m[1]);
    },
    // The runs there are of a model in the last days, newest first (ms).
    async runs(model, days = 3) {
      const { run: newest } = await weather.latest(model), all = await Promise.all(Array.from({ length: days }, async (_, d) => {
        const day = runFolder(newest - d * 864e5).slice(0, 10), response = await get(`${base}/?list-type=2&prefix=data_spatial/${model}/${day}/&delimiter=/`); if (!response.ok) return [];
        return [...(await response.text()).matchAll(/<Prefix>data_spatial\/[^/<]+\/(\d{4})\/(\d\d)\/(\d\d)\/(\d\d)(\d\d)Z\/<\/Prefix>/g)].map(([, y, m, d, h, min]) => Date.UTC(y, m - 1, d, h, min));
      }));
      return [...new Set(all.flat())].filter(t => t <= newest).sort((a, b) => b - a);
    },
    // A model's newest complete run, or a given one: { run, times (ms), variables, wkt }.
    latest: model => meta(`${base}/data_spatial/${model}/latest.json`),
    run: (model, run) => meta(`${base}/data_spatial/${model}/${runFolder(run)}/meta.json`, true),
    file: (model, run, time, options = {}) => { const url = fileUrl(model, run, time, base); return files.get(url, () => openOm(url, source, { order: orderOf(model), ahead: options.ahead })); },
    still: (model, name, options) => { const url = `${base}/data/${model}/static/${name}.om`; return statics.get(url, () => openOm(url, source, options)); },
    // The grid of an array with a description.
    gridFor(wkt, array) {
      const key = [wkt, array.ny, array.nx].join('|');
      if (!grids.has(key)) {
        const made = (async () => {
          let coordinates = null;
          if (needsCoordinates(wkt)) {
            const of = CELLS[array.ny * array.nx]; if (!of) throw new Missing('The places of this model are not known');
            const file = await openOm(`${base}/data/${of}/static/coordinates.om`, source), [lats, lons] = await Promise.all(['lat', 'lon'].map(async n => (await file.get(n)).whole()));
            coordinates = { lats, lons };
          }
          return gridOf(wkt, [array.ny, array.nx], coordinates);
        })();
        grids.set(key, made); made.catch(() => grids.delete(key));
      }
      return grids.get(key);
    },
    // That of a model's newest run.
    async grid(model, variable = null) {
      const { run, times, variables, wkt } = await weather.latest(model), file = await weather.file(model, run, times[Math.min(1, times.length - 1)]);
      for (const name of [variable, ...variables].filter(Boolean)) { const array = await file.get(name); if (array?.read) return weather.gridFor(array.wkt ?? wkt, array); }
      throw new Missing(`Nothing in ${model}`);
    },
    // The chunks of a variable that a lattice needs: { plan, data }, or null when the file has no such variable.
    async part({ model, run, time, variable, lattice, still = null, ...options }) {
      const file = await (still ? weather.still(model, still) : weather.file(model, run, time, options)), array = still ? file.root : await file.get(variable, options);
      options.signal?.throwIfAborted();
      if (!array?.read) return null;
      if (array.deep) throw new Missing(`${variable} has more than two dimensions`);
      const wkt = await file.get('crs_wkt', options) ?? (await (run ? weather.run(model, run) : weather.latest(model))).wkt, grid = await weather.gridFor(wkt, array);
      const plan = plans.get([wkt, array.ny, array.nx, array.cy, array.cx, latticeKey(lattice)].join('|'), () => planFor(grid, array, lattice));
      return { plan, data: (await array.read(plan.chunks, options)).data };
    },
    async has(model, run, time, variable) { return !!(await (await weather.file(model, run, time)).get(variable))?.read; },
    // A variable over a lattice, as the file has it or made from others. Fails with Missing when there is neither.
    field: async job => righted(job.model, job.variable ?? '', await weather.filed(job)),
    // The same as in the file.
    async filed({ variable, ...what }) {
      const members = membersOf(variable); if (members) return weather.members({ ...members, ...what });
      const part = await weather.part({ variable, ...what });
      // Directions are blended as arrows: between 350° and 10° is north.
      if (part && /(^|_)direction(_|$)/.test(variable ?? '')) { const [x, y] = [Math.sin, Math.cos].map(of => gather(part.plan, part.data.map(d => of(d * RAD)))); return x.map((v, k) => { const d = Math.atan2(v, y[k]) / RAD; return d < 0 ? d + 360 : d; }); }
      if (part) return gather(part.plan, part.data);
      const [kind, level] = windName(variable ?? '') ?? [];
      if (kind) {
        const { u, v } = await weather.wind({ level, ...what, from: kind.endsWith('component') ? 'speed' : 'u' });
        if (kind === 'u_component') return u; if (kind === 'v_component') return v;
        return u.map(kind === 'speed' ? (x, k) => Math.hypot(x, v[k]) : (x, k) => { const d = Math.atan2(-x, -v[k]) / RAD; return d < 0 ? d + 360 : d; });
      }
      for (const [pattern, from, of] of DERIVED) {
        const m = variable?.match(pattern); if (!m) continue;
        const parts = await Promise.all(from(m[1]).map(name => weather.part({ variable: name, ...what })));
        if (parts.every(Boolean)) { const all = parts.map(p => gather(p.plan, p.data)); return all[0].map((_, k) => of(...all.map(a => a[k]))); }
      }
      throw new Missing(`No ${variable} at this time`);
    },
    // All forecasts of an ensemble together, reckoned where the model has its values and only then over the lattice.
    async members({ of, what, limit, day, model, run, time, ...rest }) {
      const { times, variables } = await weather.run(model, run), names = variables.filter(n => n === of || n.startsWith(`${of}_member`) && /^\d+$/.test(n.slice(of.length + 7))), until = time + 864e5, at = day ? times.filter(t => t > time && t <= until) : [time];
      if (names.length < 3) throw new Missing(`No ensemble of ${of}`); if (day && at.at(-1) !== until) throw new Missing(`No ${of} at this time`);
      let plan = null;
      // The forecasts of one variable are side by side in a file: read in few large pieces first, where little else is between them.
      await Promise.all(at.map(async time => {
        const first = await weather.part({ model, run, time, variable: names[0], ...rest }), file = await weather.file(model, run, time), arrays = []; if (!first) return;
        for (const n of names) { const a = await file.get(n, rest); if (a?.read) arrays.push(a); }
        const { chunks } = first.plan, options = { ...rest, gap: 16 }; await source.read(file.url, arrays.flatMap(a => a.tableOf(chunks)), options);
        await source.read(file.url, (await Promise.all(arrays.map(a => a.where(chunks, rest)))).flat(), options);
      }));
      const all = await Promise.all(names.map(async variable => {
        const parts = await Promise.all(at.map(time => weather.part({ model, run, time, variable, ...rest }))); if (!parts.every(Boolean)) throw new Missing(`No ${variable} at this time`);
        plan = parts[0].plan; const sum = Float32Array.from(parts[0].data); for (const { data } of parts.slice(1)) for (let k = 0; k < sum.length; k++) sum[k] += data[k];
        return righted(model, of, sum);
      }));
      return gather(plan, together(all, { what, limit }, plan.at));
    },
    // The wind at a level ('10m', '850hPa'): { u, v }, east and north in m/s, whichever way the file has it (`from`: the way to try first).
    async wind({ level, from = 'u', ...what }) {
      for (const way of from === 'u' ? ['u', 'speed'] : ['speed', 'u']) {
        const [a, b] = await Promise.all((way === 'u' ? ['u_component', 'v_component'] : ['speed', 'direction']).map(kind => weather.part({ variable: `wind_${kind}_${level}`, ...what })));
        if (!a || !b) continue;
        // Directions do not mix as numbers: turned into components before.
        if (way === 'speed') for (let k = 0; k < a.data.length; k++) { const speed = a.data[k], to = b.data[k] * RAD; a.data[k] = -speed * Math.sin(to); b.data[k] = -speed * Math.cos(to); }
        return { u: gather(a.plan, a.data), v: gather(b.plan, b.data) };
      }
      throw new Missing(`No wind at ${level}`);
    },
    // The elevations (m) of a model's ground.
    heights: ({ model, lattice, ...options }) => weather.field({ model, lattice, still: 'HSURF', ...options }),
    // What latticeFor needs to know of a model's grid, without the grid.
    async outline(model, variable = null) { const { kind, cell, bounds, global, x0, y0, dx, dy } = await weather.grid(model, variable); return { kind, cell, bounds, global, x0, y0, dx, dy }; },
    // A variable of one model or of several, the finest first, each where those before have no value: [values], or [u, v] of a `wind`'s level.
    // `from`: [{ model, run, time }]. What one of several does not have is left to the others.
    async planes({ from, variable = null, wind = null, ...what }) {
      let out = null, failed = null;
      for (const one of from) {
        if (out && !out[0].some(Number.isNaN)) break;
        let got; try { got = wind ? await weather.wind({ ...one, ...what, level: wind }).then(({ u, v }) => [u, v]) : [await weather.field({ ...one, ...what, variable })]; } catch (error) { if (what.signal?.aborted) throw error; failed = error; continue; }
        if (!out) out = got; else for (let k = 0; k < out[0].length; k++) if (Number.isNaN(out[0][k])) out.forEach((plane, p) => { plane[k] = got[p][k]; });
      }
      if (!out) throw failed;
      return out;
    },
    // ---- Files by place ----
    // Open-Meteo also has each variable as files of some days each, with all times of a place together. They hold the
    // newest forecast for each time, of any run.
    // The cells of a model nearest to some places ([lat, lon]), each once: their numbers; none outside it.
    // `variable`: of which there are files, for a model whose ground is not there (ensembles).
    async cellsAt(model, places, variable = null) {
      const { crs_wkt: wkt } = await metaOf(`${base}/data/${model}/static/meta.json`), grid = await weather.gridFor(wkt, await shapeOf(model, variable)), at = [], share = [], found = new Set();
      for (const [lat, lon] of places) { const n = grid.locate(lon, lat, at, share); if (n) { let b = 0; for (let q = 1; q < n; q++) if (share[q] > share[b]) b = q; found.add(at[b]); } }
      return [...found];
    },
    // The elevations (m) of cells.
    async heightsAt(model, cells, options) {
      const { root } = await weather.still(model, 'HSURF'), { nx, ny, cy, cx, columns } = root, chunkOf = k => Math.floor(Math.floor(k / nx) / cy) * columns + Math.floor(k % nx / cx), chunks = [...new Set(cells.map(chunkOf))], { data, size } = await root.read(chunks, options);
      return cells.map(k => { const y = Math.floor(k / nx), x = k % nx; return data[chunks.indexOf(chunkOf(k)) * size + y % cy * Math.min(cx, nx - Math.floor(x / cx) * cx) + x % cx]; });
    },
    // A variable in cells from `from` to `until` (ms): { times (ms), values: of each cell, NaN where there is none }.
    async seriesAt({ model, variable, cells, from, until, ...options }) {
      const { chunk_time_length: long, temporal_resolution_seconds: step } = await metaOf(`${base}/data/${model}/static/meta.json`), first = Math.ceil(from / 1000 / step), last = Math.floor(until / 1000 / step), many = Math.max(0, last - first + 1);
      const times = Array.from({ length: many }, (_, i) => (first + i) * step * 1000), values = cells.map(() => new Float32Array(many).fill(NaN)), jobs = [];
      for (let c = Math.floor(first / long); many && c * long <= last; c++) jobs.push((async () => {
        let file; try { file = await chunkFile(model, variable, c, options); } catch (error) { if (error.status === 404) return; throw error; }
        const { root } = file; if (root?.dims.length !== 3) throw new Missing(`${model} has no series of ${variable}`);
        const [, nx, steps] = root.dims, [cy, cx, ct] = root.chunks, across = Math.ceil(nx / cx), deep = Math.ceil(steps / ct), chunks = new Map();
        cells.forEach((k, n) => { const y = Math.floor(k / nx), x = k % nx, i = Math.floor(y / cy) * across + Math.floor(x / cx); if (!chunks.has(i)) chunks.set(i, []); chunks.get(i).push([n, y % cy * Math.min(cx, nx - Math.floor(x / cx) * cx) + x % cx]); });
        await Promise.all([...chunks].flatMap(([i, places]) => Array.from({ length: deep }, async (_, t) => {
          const t0 = c * long + t * ct - first, wide = Math.min(ct, steps - t * ct); if (t0 + wide <= 0 || t0 >= many) return;
          const data = await root.readAt(i * deep + t, options);
          for (const [n, at] of places) for (let q = Math.max(0, -t0); q < wide && t0 + q < many; q++) values[n][t0 + q] = data[at * wide + q];
        })));
      })());
      await Promise.all(jobs);
      return { times, values };
    },
    // A variable at one place over time, [{ time, value }]. `around`: the mean of so many cells each way, twice over (as around() in
    // ../terra/live-fields.js), instead of the nearest. Nothing outside the model.
    async series({ model, place, around = 0, ...what }) {
      const [cell] = await weather.cellsAt(model, [place], what.variable); if (cell === undefined) return [];
      const { nx, ny } = await shapeOf(model, what.variable), y0 = Math.floor(cell / nx), x0 = cell % nx, reach = 2 * around, cells = [], mass = [];
      // Two means over squares are one with weights that fall off from the middle.
      for (let y = Math.max(0, y0 - reach); y <= Math.min(ny - 1, y0 + reach); y++) for (let x = Math.max(0, x0 - reach); x <= Math.min(nx - 1, x0 + reach); x++) { cells.push(y * nx + x); mass.push((reach + 1 - Math.abs(y - y0)) * (reach + 1 - Math.abs(x - x0))); }
      const { times, values } = await weather.seriesAt({ model, cells, ...what });
      return times.map((time, t) => { let sum = 0, all = 0; values.forEach((v, n) => { if (v[t] === v[t]) { sum += v[t] * mass[n]; all += mass[n]; } }); return { time, value: sum / all }; }).filter(p => !Number.isNaN(p.value));
    },
  };
  return weather;
}

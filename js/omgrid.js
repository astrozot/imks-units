// The grids of weather models: where the values of a field are on Earth. Made from
// what Open-Meteo's files say of themselves, the grid's description (`crs_wkt`) and the
// field's dimensions, so that a model needs no entry here.
//
// A grid: { kind, nx, ny, count, chunk, cell (degrees of latitude between places), bounds [west, south,
//   east, north], global, points, locate(lon, lat, at, weight) }. `locate` writes at most
//   `points` indices of places (row × nx + column) around a position, with weights that
//   sum to 1, and returns how many: 0 outside.
// Kinds: 'plain' (latitudes and longitudes), 'turned' (the same about another pole), 'conic' (Lambert's
// conformal), 'equal-area' (Lambert's azimuthal), 'reduced' (Gaussian, rows of different lengths, of ECMWF), 'cells' (DWD's
// triangles, from the coordinates of their centres).
const RAD = Math.PI / 180;
const turn = lon => ((lon + 180) % 360 + 360) % 360 - 180;

// ---- Projections: [x, y] of a place ----
// About another pole: latitudes and longitudes such that (lat0, lon0) is their origin.
export function turnedAbout(lat0, lon0) {
  const s0 = Math.sin(lat0 * RAD), c0 = Math.cos(lat0 * RAD);
  return (lon, lat) => {
    const s = Math.sin(lat * RAD), c = Math.cos(lat * RAD), l = (lon - lon0) * RAD;
    return [Math.atan2(c * Math.sin(l), s0 * s + c0 * c * Math.cos(l)) / RAD, Math.asin(Math.max(-1, Math.min(1, c0 * s - s0 * c * Math.cos(l)))) / RAD];
  };
}
// Lambert's conformal cone on a sphere.
export function conic(radius, lat1, lat2, lat0, lon0) {
  const tan = lat => Math.tan(Math.PI / 4 + lat * RAD / 2), same = Math.abs(lat1 - lat2) < 1e-9;
  const n = same ? Math.sin(lat1 * RAD) : Math.log(Math.cos(lat1 * RAD) / Math.cos(lat2 * RAD)) / Math.log(tan(lat2) / tan(lat1));
  const f = Math.cos(lat1 * RAD) * tan(lat1) ** n / n, r0 = radius * f / tan(lat0) ** n;
  return (lon, lat) => { const r = radius * f / tan(lat) ** n, a = n * turn(lon - lon0) * RAD; return [r * Math.sin(a), r0 - r * Math.cos(a)]; };
}
// Lambert's azimuthal equal-area on a sphere.
export function equalArea(radius, lat0, lon0) {
  const s0 = Math.sin(lat0 * RAD), c0 = Math.cos(lat0 * RAD);
  return (lon, lat) => {
    const s = Math.sin(lat * RAD), c = Math.cos(lat * RAD), l = (lon - lon0) * RAD, k = radius * Math.sqrt(2 / (1 + s0 * s + c0 * c * Math.cos(l)));
    return [k * c * Math.sin(l), k * (c0 * s - s0 * c * Math.cos(l))];
  };
}

// ---- Regular grids in any of them ----
// (x0, y0): of the first place; dx, dy: to the next column and row (dy < 0: rows from the north).
function regular(kind, { nx, ny, x0, y0, dx, dy, project, around = 0, bounds, cell }) {
  return { kind, nx, ny, count: nx * ny, cell, bounds, global: around === nx, points: 4, x0, y0, dx, dy,
    locate(lon, lat, at, weight) {
      let x, y;
      if (project) { [x, y] = project(lon, lat); x = (x - x0) / dx; } else { x = (lon - x0) / dx; y = lat; if (around) x -= Math.floor(x / around) * around; }
      y = (y - y0) / dy;
      if (around) { // the whole circle: the last column is beside the first; rows end at the poles
        if (x >= nx && x < around) x = x - nx < around - x ? nx - 1 : 0;
        if (y > -1 && y < ny) y = Math.max(0, Math.min(ny - 1, y));
      }
      const e = 1e-6;
      if (!(x >= -e && y >= -e && y <= ny - 1 + e && (around ? x < around : x <= nx - 1 + e))) return 0;
      x = Math.max(0, x); y = Math.max(0, Math.min(ny - 1, y));
      const i = around ? Math.floor(x) % nx : Math.min(nx - 2, Math.floor(x)), j = Math.min(ny - 2, Math.floor(y)), u = around ? x - Math.floor(x) : x - i, v = y - j, next = around ? (i + 1) % nx : i + 1;
      at[0] = j * nx + i; at[1] = j * nx + next; at[2] = at[0] + nx; at[3] = at[1] + nx;
      weight[0] = (1 - u) * (1 - v); weight[1] = u * (1 - v); weight[2] = (1 - u) * v; weight[3] = u * v;
      return 4;
    } };
}
// The box of latitudes and longitudes around the edge of a projected grid, found by walking it.
function boxOf(locates, [[lat0, lon0], [lat1, lon1]]) {
  // Inward from a generous box, until an edge meets the grid.
  const at = [0, 0, 0, 0], weight = [0, 0, 0, 0], mid = turn(lon0 + ((lon1 - lon0) % 360 + 360) % 360 / 2), N = 360;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (let j = 0; j <= N / 2; j++) for (let i = 0; i <= N; i++) { const lat = -90 + j, lon = mid - 180 + i; if (locates(lon, lat, at, weight)) { w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat); } }
  if (!(w <= e)) return [Math.min(lon0, lon1), Math.min(lat0, lat1), Math.max(lon0, lon1), Math.max(lat0, lat1)];
  return [w - 1, Math.max(-90, s - 1), e + 1, Math.min(90, n + 1)];
}

// ---- Gaussian grids ----
// From the north; the south's are the same. Newton's steps double the right digits, so that after a small one there is nothing left to do.
export function gaussianLatitudes(n) {
  const out = new Float64Array(2 * n);
  for (let k = 0; k < n; k++) {
    let x = Math.cos(Math.PI * (k + .75) / (2 * n + .5)) * (1 - (2 * n - 1) / (64 * n ** 3));
    for (let turns = 0, step = 1; turns < 6 && Math.abs(step) > 1e-11; turns++) {
      let a = 1, b = x;
      for (let m = 2; m <= 2 * n; m++) { const c = ((2 * m - 1) * x * b - (m - 1) * a) / m; a = b; b = c; }
      step = b * (x * x - 1) / (2 * n * (x * b - a)); x -= step;
    }
    out[k] = Math.asin(x) / RAD; out[2 * n - 1 - k] = -out[k];
  }
  return out;
}
// The places in the rows of ECMWF's older grid N320, from the pole to the equator ("18x2": two rows of 18).
const N320 = '18 25 36 40 45 50 60 64 72x2 75 81 90 96 100 108 120x2 125 135 144x2 150 160 180x3 192x2 200 216x3 225 240x3 250 256 270x2 288x3 300x2 320x3 324 360x6 375x2 384x2 400x2 405 432x4 450x3 480x5 486 500x3 512x2 540x5 576x6 600x4 640x7 648x2 675x4 720x9 729 750x4 768x4 800x6 810x2 864x11 900x8 960x14 972x2 1000x8 1024x6 1080x14 1125x14 1152x9 1200x18 1215x7 1280x74';
const rowsOf = (type, n) => {
  if (type === 'O') return k => 4 * Math.min(k, 2 * n - 1 - k) + 20;
  if (n !== 320) throw new Error(`Unknown grid ${type}${n}`);
  const half = N320.split(' ').flatMap(run => { const [places, times = 1] = run.split('x').map(Number); return Array(times).fill(places); });
  return k => half[Math.min(k, 2 * n - 1 - k)];
};
// The grid O<n> (octahedral: 20, 24, … places a row from the poles) or N<n>, rows from the north, places from 0° east. `area`
// [west, south, east, north]: only the places within it, those west of 0° first.
export function reduced(n, area = null, type = 'O') {
  const all = gaussianLatitudes(n), placesIn = rowsOf(type, n), rows = [];
  let count = 0;
  all.forEach((lat, k) => {
    const places = placesIn(k), step = 360 / places;
    if (!area) { rows.push({ lat, places, first: 0, n: places, start: count }); count += places; return; }
    if (lat < area[1] - 1e-3 || lat > area[3] + 1e-3) return;
    const first = Math.ceil(area[0] / step - 1e-6), last = Math.floor(area[2] / step + 1e-6);
    rows.push({ lat, places, first, n: last - first + 1, start: count }); count += last - first + 1;
  });
  const top = rows[0].lat, step = (top - rows.at(-1).lat) / (rows.length - 1);
  // The two places beside a longitude in a row; whether there are any.
  const beside = (row, lon, at, weight, o, share) => {
    const x = lon / 360 * row.places - row.first, i = Math.floor(x), u = x - i;
    if (area) { const a = Math.max(0, Math.min(row.n - 1, i)), b = Math.max(0, Math.min(row.n - 1, i + 1)); if (x < -1 || x > row.n) return false; at[o] = row.start + a; at[o + 1] = row.start + b; }
    else { const p = row.places; at[o] = row.start + (i % p + p) % p; at[o + 1] = row.start + ((i + 1) % p + p) % p; }
    weight[o] = (1 - u) * share; weight[o + 1] = u * share;
    return true;
  };
  return { kind: 'reduced', nx: count, ny: 1, count, cell: step, bounds: area ?? [-180, -90, 180, 90], global: !area, points: 4, rows,
    locate(lon, lat, at, weight) {
      let y = (top - lat) / step;
      if (area) { if (y < -.5 || y > rows.length - .5) return 0; lon = turn(lon); }
      y = Math.max(0, Math.min(rows.length - 1, y));
      const j = Math.min(rows.length - 2, Math.floor(y)), v = y - j;
      return beside(rows[j], lon, at, weight, 0, 1 - v) && beside(rows[j + 1], lon, at, weight, 2, v) ? 4 : 0;
    } };
}

// ---- Cells of any shape, from the coordinates of their centres (degrees) ----
// A position takes the cells around it by nearness: smooth, as the cells are equally large.
export function cells(lats, lons) {
  const count = lats.length;
  let south = Infinity, north = -Infinity;
  for (let k = 0; k < count; k++) { if (lats[k] < south) south = lats[k]; if (lats[k] > north) north = lats[k]; }
  let west = Infinity, east = -Infinity;
  for (let k = 0; k < count; k++) { const l = turn(lons[k]); if (l < west) west = l; if (l > east) east = l; }
  const global = east - west > 350 && north - south > 170;
  // The mean area of a cell gives the distance between them (degrees), and the squares they are sorted in.
  const area = global ? 4 * Math.PI / RAD ** 2 : (() => { // what is covered of the box: squares with a cell in them
    const M = Math.max(1, Math.min(64, Math.floor(Math.sqrt(count / 8)))), seen = new Uint8Array(M * M); let sum = 0;
    for (let k = 0; k < count; k++) seen[Math.min(M - 1, Math.floor((lats[k] - south) / (north - south) * M)) * M + Math.min(M - 1, Math.floor((turn(lons[k]) - west) / (east - west) * M))] = 1;
    for (let j = 0; j < M; j++) { const c = Math.cos((south + (j + .5) / M * (north - south)) * RAD); for (let i = 0; i < M; i++) sum += seen[j * M + i] * c; }
    return sum * (north - south) * (east - west) / M / M;
  })();
  const side = Math.sqrt(area / count), reach = side * 1.75, tall = Math.max(1, Math.ceil((north - south) / side) + 1), rowStart = new Int32Array(tall + 1), wide = new Int32Array(tall);
  for (let j = 0; j < tall; j++) { wide[j] = Math.max(1, Math.round(360 * Math.cos(Math.min(89.9, Math.abs(south + (j + .5) * side)) * RAD) / side)); rowStart[j + 1] = rowStart[j] + wide[j]; }
  const boxes = rowStart[tall], row = lat => Math.max(0, Math.min(tall - 1, Math.floor((lat - south) / side))), box = (lon, j) => rowStart[j] + Math.min(wide[j] - 1, Math.floor((turn(lon) + 180) / 360 * wide[j]));
  const first = new Int32Array(boxes + 1), sorted = new Int32Array(count);
  for (let k = 0; k < count; k++) first[box(lons[k], row(lats[k])) + 1]++;
  for (let b = 0; b < boxes; b++) first[b + 1] += first[b];
  const used = first.slice(0, boxes); for (let k = 0; k < count; k++) { const b = box(lons[k], row(lats[k])); sorted[used[b]++] = k; }
  const POINTS = 12;
  return { kind: 'cells', nx: count, ny: 1, count, cell: side, bounds: global ? [-180, -90, 180, 90] : [west, south, east, north], global, points: POINTS,
    locate(lon, lat, at, weight) {
      if (!global && (lat < south - side || lat > north + side)) return 0;
      const c = Math.cos(lat * RAD), base = Math.floor((lat - south) / side); let n = 0, sum = 0;
      for (let j = Math.max(0, base - 2); j <= Math.min(tall - 1, base + 2); j++) {
        const w = wide[j], middle = Math.floor((turn(lon) + 180) / 360 * w), span = Math.min(Math.floor((w - 1) / 2), 2);
        for (let i = -span; i <= span; i++) {
          const b = rowStart[j] + ((middle + i) % w + w) % w;
          for (let q = first[b]; q < first[b + 1]; q++) {
            const k = sorted[q], dx = turn(lons[k] - lon) * c, dy = lats[k] - lat, near = 1 - (dx * dx + dy * dy) / (reach * reach);
            if (near <= 0) continue;
            const mass = near * near * near;
            if (n < POINTS) { at[n] = k; weight[n++] = mass; sum += mass; }
            else { let least = 0; for (let p = 1; p < n; p++) if (weight[p] < weight[least]) least = p; if (weight[least] < mass) { sum += mass - weight[least]; at[least] = k; weight[least] = mass; } }
          }
        }
      }
      // Nearly nothing there: past the edge.
      if (sum < .15) return 0;
      for (let p = 0; p < n; p++) weight[p] /= sum;
      return n;
    } };
}

// ---- From a description ----
// `dims`: [rows, places]. `coordinates`: { lats, lons } of a grid of cells, which has no description of its own.
const number = (wkt, name) => { const m = wkt.match(new RegExp(`PARAMETER\\["${name}",\\s*(-?[\\d.eE+-]+)`)); if (!m) throw new Error(`No ${name} in the grid's description`); return +m[1]; };
export const needsCoordinates = wkt => /ICON Native Grid/.test(wkt);
export function gridOf(wkt, [ny, nx], coordinates = null) {
  if (needsCoordinates(wkt)) { if (coordinates?.lats.length !== nx * ny) throw new Error('This grid needs the coordinates of its cells'); return cells(coordinates.lats, coordinates.lons); }
  const box = wkt.match(/BBOX\[([^\]]+)\]/)?.[1].split(',').map(Number);
  if (box?.length !== 4 || !box.every(Number.isFinite)) throw new Error('Unknown kind of grid');
  const [lat0, lon0, lat1, lon1] = box, gauss = wkt.match(/Reduced Gaussian Grid (\w)(\d+)( Area)?/);
  if (gauss) {
    const grid = reduced(+gauss[2], gauss[3] ? [lon0, lat0, lon1, lat1] : null, gauss[1]);
    if (grid.count !== nx * ny) throw new Error(`A grid of ${nx * ny} places, not ${grid.count}`);
    return grid;
  }
  const radius = +(wkt.match(/ELLIPSOID\["[^"]*",\s*([\d.]+)/)?.[1] ?? 6371229);
  let project = null, kind = 'plain', metres = false;
  if (/ob_tran/.test(wkt)) {
    const pole = number(wkt, 'o_lat_p'), lon = number(wkt, 'lon_0');
    kind = 'turned'; project = pole > 0 ? turnedAbout(90 - pole, lon) : turnedAbout(90 + pole, lon + 180);
  } else if (/Lambert Conic Conformal/.test(wkt)) {
    kind = 'conic'; metres = true; project = conic(radius, number(wkt, 'Latitude of 1st standard parallel'), number(wkt, 'Latitude of 2nd standard parallel'), number(wkt, 'Latitude of false origin'), number(wkt, 'Longitude of false origin'));
  } else if (/Lambert Azimuthal Equal-Area/.test(wkt)) {
    kind = 'equal-area'; metres = true; project = equalArea(radius, number(wkt, 'Latitude of natural origin'), number(wkt, 'Longitude of natural origin'));
  } else if (/PROJCRS|DERIVINGCONVERSION/.test(wkt)) throw new Error('Unknown projection');
  if (!project) {
    const dx = (lon1 - lon0) / (nx - 1), dy = (lat1 - lat0) / (ny - 1), around = Math.abs(Math.round(360 / dx) * dx - 360) < dx * .1 && nx >= Math.round(360 / dx) - 1 ? Math.round(360 / dx) : 0;
    return regular(kind, { nx, ny, x0: lon0, y0: lat0, dx: around ? 360 / around : dx, dy, around, cell: Math.abs(dy), bounds: [lon0, Math.min(lat0, lat1), around ? lon0 + 360 : lon1, Math.max(lat0, lat1)] });
  }
  const [x0, y0] = project(lon0, lat0), [x1, y1] = project(lon1, lat1), dx = (x1 - x0) / (nx - 1), dy = (y1 - y0) / (ny - 1);
  const grid = regular(kind, { nx, ny, x0, y0, dx, dy, project, cell: Math.abs(dy) * (metres ? 180 / Math.PI / radius : 1) });
  grid.bounds = boxOf(grid.locate, [[lat0, lon0], [lat1, lon1]]);
  return grid;
}

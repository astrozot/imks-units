// Navigation arithmetic: distances and courses, positions in degrees and
// minutes, speed and course over ground from fixes, depths from the depth
// tiles, and routes (legs, times, the shallowest water along them).
const RAD = Math.PI / 180, NM = 1852, R = 6371008.8;

export const distance = (a, b) => {
  const p = a[0] * RAD, q = b[0] * RAD, h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
};
// Initial true course from a to b (degrees).
export const bearing = (a, b) => {
  const p = a[0] * RAD, q = b[0] * RAD, d = (b[1] - a[1]) * RAD;
  return (Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d)) / RAD + 360) % 360;
};
export const destination = ([lat, lon], course, metres) => {
  const d = metres / R, t = course * RAD, p = lat * RAD;
  const q = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(t));
  return [q / RAD, lon + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(q)) / RAD];
};
export const formatNm = m => m < 0.2 * NM ? `${Math.round(m)} m` : `${(m / NM).toFixed(m < 10 * NM ? 2 : 1)} M`;
export const formatCourse = deg => `${String(Math.round(deg) % 360).padStart(3, '0')}°`;
export const formatKn = ms => ms == null ? '–' : `${(ms * 3600 / NM).toFixed(1)} kn`;
const dm = (value, pos, neg, width) => {
  const a = Math.abs(value), d = Math.floor(a), m = (a - d) * 60;
  return `${String(d).padStart(width, '0')}°${m.toFixed(3).padStart(6, '0')}′${value < 0 ? neg : pos}`;
};
export const formatPosition = ([lat, lon]) => `${dm(lat, 'N', 'S', 2)} ${dm(lon, 'E', 'W', 3)}`;
export const formatDuration = hours => { if (!Number.isFinite(hours)) return '–'; const m = Math.round(hours * 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };

// Speed and course over ground: the receiver's own when it gives them, else
// from the fixes of the last 10–60 s once the boat moved beyond their noise.
export function motion() {
  const fixes = [];
  return {
    add(position) {
      const c = position.coords, fix = { time: position.timestamp || Date.now(), lat: c.latitude, lon: c.longitude, accuracy: c.accuracy || 20, speed: c.speed, heading: c.heading };
      fixes.push(fix);
      while (fixes.length > 2 && fix.time - fixes[0].time > 60000) fixes.shift();
      if (Number.isFinite(c.speed) && c.speed !== null) {
        const moving = c.speed > 0.3;
        return { sog: c.speed, cog: moving && Number.isFinite(c.heading) ? c.heading : this.course(), fix };
      }
      return { ...this.estimate(), fix };
    },
    estimate() {
      const last = fixes.at(-1);
      for (const old of fixes) {
        const dt = (last.time - old.time) / 1000, d = distance([old.lat, old.lon], [last.lat, last.lon]);
        if (dt < 10) break;
        if (d > Math.max(10, (old.accuracy + last.accuracy) / 2)) return { sog: d / dt, cog: bearing([old.lat, old.lon], [last.lat, last.lon]) };
        if (dt <= 60) return { sog: d / dt < 0.3 ? 0 : d / dt, cog: null };
      }
      return { sog: null, cog: null };
    },
    course() { return this.estimate().cog; },
    clear() { fixes.length = 0; },
  };
}

// Depth (m below the sea, positive; null on land or without data) at a
// point, from the z10 depth tiles (through the service worker).
const DEPTH_ZOOM = 10, tiles = new Map();
function depthTile(x, y, url) {
  const id = `${x}/${y}`;
  let found = tiles.get(id);
  if (!found) {
    found = (async () => {
      const response = await fetch(url.replace('{z}', DEPTH_ZOOM).replace('{x}', x).replace('{y}', y));
      if (!response.ok) return null;
      const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(bitmap, 0, 0); const out = { size: bitmap.width, data: g.getImageData(0, 0, bitmap.width, bitmap.height).data }; bitmap.close();
      return out;
    })();
    tiles.set(id, found);
    found.then(t => { if (!t) tiles.delete(id); }, () => tiles.delete(id));
    if (tiles.size > 40) tiles.delete(tiles.keys().next().value);
  }
  return found;
}
export async function depthAt([lat, lon], url) {
  if (!url) return null;
  const n = 2 ** DEPTH_ZOOM, fx = (lon + 180) / 360 * n, fy = (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * n;
  const x = Math.floor(fx), y = Math.floor(fy);
  let tile;
  try { tile = await depthTile(x, y, url); } catch { return null; }
  if (!tile) return null;
  const { size, data } = tile, px = Math.min(size - 1.001, Math.max(0, (fx - x) * size - .5)), py = Math.min(size - 1.001, Math.max(0, (fy - y) * size - .5));
  const h = (i, j) => { const k = (j * size + i) * 4; return data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768; };
  const i = Math.floor(px), j = Math.floor(py), u = px - i, v = py - j;
  const corners = [h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1)];
  // Land is +1 m in the tiles; sea level (0 m) is water. Next to land the
  // corners disagree: the shallowest sea corner, else land.
  if (corners.some(c => c > 0)) { const sea = corners.filter(c => c <= 0); return sea.length ? -Math.max(...sea) : null; }
  const value = (corners[0] * (1 - u) + corners[1] * u) * (1 - v) + (corners[2] * (1 - u) + corners[3] * u) * v;
  return Math.max(0, -value);
}

// A route's legs: course, distance, and the shallowest water on each leg
// (sampled every ~100 m), compared with the safety depth.
export function legs(points) {
  const out = [];
  for (let i = 1; i < points.length; i++) out.push({ from: points[i - 1], to: points[i], course: bearing(points[i - 1], points[i]), distance: distance(points[i - 1], points[i]) });
  return out;
}
// unknown(p) marks points whose depth the model cannot give (harbour basins):
// they count neither as land nor as shoal water.
export async function shoalCheck(points, url, { step = 100, signal, unknown = () => false } = {}) {
  const result = [];
  for (const leg of legs(points)) {
    const n = Math.max(2, Math.min(400, Math.ceil(leg.distance / step))), course = leg.course;
    let shallow = Infinity, at = null, land = 0, known = 0, blind = 0;
    for (let k = 0; k <= n; k++) {
      signal?.throwIfAborted();
      const p = destination(leg.from, course, leg.distance * k / n);
      if (unknown(p)) { blind++; continue; }
      const d = await depthAt(p, url);
      if (d === null) { land++; continue; }
      known++;
      if (d < shallow) { shallow = d; at = p; }
    }
    result.push({ ...leg, shallow: known ? shallow : null, at, land: land / (n + 1), unknown: blind / (n + 1) });
  }
  return result;
}

// Keeping what is around you, so that recently viewed places work without a
// connection as a saved area does. The map asks for the tiles of its own zoom
// only; walking on (zooming in), routing and tracing a trip need the most
// detailed ones (z14, with elevations at z12). So, while online, those of the
// places you look at closely, and around your position, are asked for quietly;
// the service worker (`?keep=1`) downloads the ones it does not have and keeps
// them with the recently viewed tiles. Bounded: a saved area is still the only
// one that is guaranteed.
const RAD = Math.PI / 180, BASE = 14, DEM = 12;
// From this zoom a view is a place you look at; at most this many map tiles each time.
export const LOOK_ZOOM = 12, MOST = 48;
// Around your position (m), again once you have moved this far.
export const REACH = 2500, MOVED = 800;
const xOf = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z), yOf = (lat, z) => Math.floor((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z);

// The tiles ('base/14/x/y', 'dem/12/x/y') of a box [west, south, east, north],
// the nearest to its middle first, at most `most` map tiles.
export function tilesToKeep([west, south, east, north], most = MOST) {
  const list = [], middle = [(west + east) / 2, (south + north) / 2], cx = (middle[0] + 180) / 360 * 2 ** BASE - .5, cy = (1 - Math.asinh(Math.tan(middle[1] * RAD)) / Math.PI) / 2 * 2 ** BASE - .5;
  // (Not a whole country: only what is near the middle can be among the nearest.)
  const half = Math.ceil(Math.sqrt(most)) + 1, from = (v, c) => Math.max(v, Math.floor(c) - half), to = (v, c) => Math.min(v, Math.ceil(c) + half);
  for (let x = from(xOf(west, BASE), cx); x <= to(xOf(east, BASE), cx); x++) for (let y = from(yOf(north, BASE), cy); y <= to(yOf(south, BASE), cy); y++) list.push([Math.hypot(x - cx, y - cy), x, y]);
  const near = list.sort((a, b) => a[0] - b[0]).slice(0, most), out = near.map(([, x, y]) => `base/${BASE}/${x}/${y}`), d = BASE - DEM;
  return [...new Set([...out, ...near.map(([, x, y]) => `dem/${DEM}/${x >> d}/${y >> d}`)])];
}
export function boxAround([lat, lon], metres = REACH) {
  const dy = metres / 111195, dx = dy / Math.cos(lat * RAD);
  return [lon - dx, lat - dy, lon + dx, lat + dy];
}

// `url(tile)`: the tile's address, or null while the service worker is not there.
export function keeper({ url, allowed = () => navigator.onLine && !navigator.connection?.saveData, parallel = 2, wait = 1500 }) {
  const asked = new Set();
  let queue = [], running = 0, timer = 0, place = null;
  async function run() {
    if (running >= parallel) return;
    running++;
    try {
      while (queue.length && allowed()) {
        const tile = queue.shift(), address = url(tile);
        if (!address || asked.has(tile)) continue;
        asked.add(tile);
        // (One that did not come is asked for again when it is next in view.)
        const response = await fetch(address, { priority: 'low' }).catch(() => null);
        if (!response?.ok) asked.delete(tile);
      }
    } finally { running--; }
  }
  function want(box) {
    if (!allowed()) return;
    // (The service worker is not there yet: a little later.)
    if (!url('base/14/0/0')) { clearTimeout(timer); timer = setTimeout(() => want(box), 3000); return; }
    // The latest first; what was waiting from places left behind goes.
    queue = [...tilesToKeep(box).filter(tile => !asked.has(tile)), ...queue].slice(0, 150);
    for (let i = 0; i < parallel; i++) run();
  }
  return {
    // The map came to rest on `box`: kept if it stays there a moment.
    looked(box, zoom) { clearTimeout(timer); if (zoom >= LOOK_ZOOM) timer = setTimeout(() => want(box), wait); },
    at(lat, lon) {
      if (!allowed() || !url('base/14/0/0')) return;
      const moved = place ? Math.hypot((lat - place[0]) * 111195, (lon - place[1]) * 111195 * Math.cos(lat * RAD)) : Infinity;
      if (moved < MOVED) return;
      place = [lat, lon]; want(boxAround(place));
    },
  };
}

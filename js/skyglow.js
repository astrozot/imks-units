// The light pollution of a place, from David Lorenz's Light Pollution Atlas
// (https://djlorenz.github.io/astronomy/lp/): the artificial brightness of
// the sky at the zenith over the natural one, every 1/120° from 65° S to
// 75° N, modelled from a year of VIIRS satellite images (Earth Observation
// Group, Colorado School of Mines). A tile of 5° (some 100 kB) is fetched when
// a place in it is first chosen and kept in Cache Storage
// (imks-data-skyglow, left alone by the apps' updates).
const YEAR = 2025, CACHE = "imks-data-skyglow", SIDE = 600, DEGREES = 5;
export const SKYGLOW_YEAR = YEAR;
const tileURL = (x, y) => `https://djlorenz.github.io/astronomy/binary_tiles/${YEAR}/binary_tile_${x}_${y}.dat.gz`;

// The tile of a place and the cell in it, from its south-west corner; null
// beyond the atlas
export function skyglowCell(lat, lon) {
  const x = (((lon + 180) % 360) + 360) % 360, y = lat + 65;
  if (!(y >= 0 && y < 140) || !Number.isFinite(x)) return null;
  const tx = Math.floor(x / DEGREES), ty = Math.floor(y / DEGREES), cell = (v) => Math.min(SIDE - 1, Math.floor((v % DEGREES) * SIDE / DEGREES));
  return { tile: [tx + 1, ty + 1], column: cell(x), row: cell(y) };
}

// Artificial over natural brightness in a cell. The tile holds the first
// value in two bytes, then the change from the cell to the south along the
// first column, and from the cell to the west along each row.
export function skyglowRatio(bytes, { column, row }) {
  if (bytes.length !== SIDE * SIDE + 1) throw new Error("not a tile of the atlas");
  let value = 128 * bytes[0] + bytes[1];
  for (let i = 1; i <= row; i++) value += bytes[SIDE * i + 1];
  for (let i = 1; i <= column; i++) value += bytes[SIDE * row + 1 + i];
  return Math.max(0, 5 / 195 * (Math.exp(0.0195 * value) - 1));
}

// Magnitudes per square arcsecond at the zenith; 22.0 with no artificial light
export const skyBrightness = (ratio) => 22 - 2.5 * Math.log10(1 + ratio);

// The app's setting (0 to 9) that takes as much from the faintest visible star
// as this sky does by Schaefer's relation between the two (PASP 102, 212, 1990):
// skyLight() lowers it by 3.8 √pollution, atmosphericState() has the scale.
const faintest = (brightness) => 7.93 - 5 * Math.log10(1 + 10 ** (4.316 - brightness / 5));
export function pollutionLevel(ratio) {
  const loss = faintest(22) - faintest(skyBrightness(Math.max(0, ratio)));
  const level = Math.log10(1 + (loss / 3.8) ** 2 * (10 ** 1.44 - 1)) / 0.16;
  return Math.round(Math.min(9, level) * 10) / 10;
}

async function unzip(buffer) {
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  // (a server may already have unpacked it)
  if (head[0] !== 0x1f || head[1] !== 0x8b) return new Int8Array(buffer);
  return new Int8Array(await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
async function fetchTile(url) {
  const cache = await globalThis.caches?.open(CACHE).catch(() => null), kept = await cache?.match(url).catch(() => null);
  if (kept) {
    try { const bytes = await unzip(await kept.arrayBuffer()); if (bytes.length === SIDE * SIDE + 1) return bytes; } catch { /* fetched again */ }
  }
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer(), bytes = await unzip(buffer.slice(0));
    if (bytes.length !== SIDE * SIDE + 1) throw new Error("not a tile of the atlas");
    await cache?.put(url, new Response(buffer, { headers: { "content-type": "application/gzip" } })).catch(() => {});
    return bytes;
  } catch (e) {
    throw new Error(`Could not reach the Light Pollution Atlas (${e.name === "AbortError" ? "timed out" : e.message})`);
  } finally { clearTimeout(timer); }
}

// { ratio, brightness, level } at a place, null beyond the atlas
const tiles = new Map();
export async function skyglowAt([lat, lon]) {
  const cell = skyglowCell(lat, lon);
  if (!cell) return null;
  const url = tileURL(...cell.tile);
  if (!tiles.has(url)) {
    if (tiles.size > 3) tiles.delete(tiles.keys().next().value);
    const tile = fetchTile(url);
    tiles.set(url, tile);
    tile.catch(() => { if (tiles.get(url) === tile) tiles.delete(url); });
  }
  const ratio = skyglowRatio(await tiles.get(url), cell);
  return { ratio, brightness: skyBrightness(ratio), level: pollutionLevel(ratio) };
}

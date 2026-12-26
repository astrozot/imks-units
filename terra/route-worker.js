// On-device routing worker. Tiles are read through Terra's service worker
// (saved areas first; no network requests while offline), decoded once and
// kept for the next legs.
import { decodeTransportation, buildGraph, route, legTiles, tileBounds, RouteError } from './route-graph.js';

const decoded = new Map(), LIMIT = 700;
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
async function bytes(response) {
  const data = new Uint8Array(await response.arrayBuffer());
  // Tiles normally arrive decompressed; be safe with gzip-stored ones.
  if (data[0] === 0x1f && data[1] === 0x8b && typeof DecompressionStream === 'function') return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return data;
}
async function tile(template, t) {
  const key = `${t.x}/${t.y}`;
  if (decoded.has(key)) { const v = decoded.get(key); decoded.delete(key); decoded.set(key, v); return v; }
  const response = await fetch(template.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y));
  if (!response.ok) throw new Error(`Map tile unavailable (${response.status})`);
  const missing = response.headers.get('x-terra-missing') === '1';
  const data = missing ? null : decodeTransportation(await bytes(response));
  // Missing tiles are not remembered: the area may be saved or come online later.
  if (!missing) { decoded.set(key, data); if (decoded.size > LIMIT) decoded.delete(decoded.keys().next().value); }
  return data;
}
async function load(template, list) {
  const out = new Array(list.length); let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (next < list.length) { const i = next++; out[i] = { ...list[i], data: await tile(template, list[i]) }; } }));
  return out;
}
async function routeLeg({ mode, from, to, template, allowed, maxTiles, avoid }) {
  let lastError = null;
  for (const [margin, minimum] of [[.3, 1500], [1, 5000]]) {
    let list = legTiles(from, to, margin, minimum);
    if (allowed) list = list.filter(t => allowed.some(b => overlaps(tileBounds(t), b)));
    if (!list.length) throw new RouteError('no-data', 'This leg is outside your offline areas');
    if (list.length > maxTiles) { if (lastError) break; throw new RouteError('too-long', 'This leg is too long to route on the device: add points in between'); }
    const tiles = await load(template, list);
    const missing = tiles.filter(t => !t.data).length;
    try {
      const result = route(buildGraph(tiles, mode, avoid), from, to);
      return { ...result, tiles: tiles.length, missing };
    } catch (error) {
      if (!(error instanceof RouteError)) throw error;
      lastError = missing && error.code === 'no-way' ? new RouteError('no-data', `${error.message} in the saved map data`) : error;
      if (error.code === 'no-way') break;
    }
  }
  throw lastError;
}
self.onmessage = async ({ data }) => {
  try { self.postMessage({ id: data.id, result: await routeLeg(data) }); }
  catch (error) { self.postMessage({ id: data.id, error: error.message, code: error.code || 'error' }); }
};

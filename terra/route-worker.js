// On-device routing worker. Tiles are read through Terra's service worker
// (saved areas first; no network requests while offline), decoded once and
// kept for the next legs.
import { decodeTransportation, tileBytes, buildGraph, route, legTiles, tileBounds, RouteError } from './route-graph.js';
import { routeLine, lineTiles, routeTurns, pointAt } from './follow-turns.js';
import { wayBack, backTurns } from './follow-back.js';
import { matchTrace, matchRows } from './trail-match.js';

const decoded = new Map(), LIMIT = 700;
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
async function tile(template, t) {
  const key = `${t.x}/${t.y}`;
  if (decoded.has(key)) { const v = decoded.get(key); decoded.delete(key); decoded.set(key, v); return v; }
  const response = await fetch(template.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y));
  if (!response.ok) throw new Error(`Map tile unavailable (${response.status})`);
  const missing = response.headers.get('x-terra-missing') === '1';
  const data = missing ? null : decodeTransportation(await tileBytes(response));
  // Missing tiles are not remembered: the area may be saved or come online later.
  if (!missing) { decoded.set(key, data); if (decoded.size > LIMIT) decoded.delete(decoded.keys().next().value); }
  return data;
}
// (`partial`: a tile that cannot be read is left out.)
async function load(template, list, partial = false) {
  const out = new Array(list.length); let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (next < list.length) { const i = next++; out[i] = { ...list[i], data: await tile(template, list[i]).catch(error => { if (partial) return null; throw error; }) }; } }));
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
// The turns of a route being followed (follow-ui.js). `missing`: tiles that
// could not be read, where no turn is known.
async function turnsOf({ parts, mode, template, allowed, maxTiles, tolerance }) {
  const line = routeLine(parts), all = lineTiles(line);
  const list = all.filter(t => !allowed || allowed.some(b => overlaps(tileBounds(t), b))).slice(0, maxTiles);
  const tiles = await load(template, list, true);
  const read = tiles.filter(t => t.data);
  return { turns: read.length ? routeTurns(buildGraph(read, mode), line, { tolerance }) : [], missing: all.length - read.length, tiles: all.length };
}
// The way back to a route being followed ({ at, place }), with its turns; null
// when none is known: first in the tiles around, then a little further.
async function backTo({ back: { at, place }, parts, mode, template, allowed, maxTiles, tolerance, avoid = [] }) {
  const line = routeLine(parts), left = pointAt(line, at);
  for (const [margin, minimum] of [[.3, 1000], [1, 3000]]) {
    const list = legTiles(place, left, margin, minimum).filter(t => !allowed || allowed.some(b => overlaps(tileBounds(t), b)));
    if (!list.length || list.length > maxTiles) return null;
    const read = (await load(template, list, true)).filter(t => t.data);
    const found = read.length ? wayBack(buildGraph(read, mode, avoid), line, at, place, { tolerance }) : null;
    if (found?.direct) return found;
    // (Its turns from a fresh graph: the search added a node where you are.)
    if (found) return { ...found, turns: backTurns(buildGraph(read, mode, avoid), line, found, { tolerance }) };
  }
  return null;
}
// The trails walked between recorded positions (trail-match.js): for each pair
// { coords, length }, or null where they do not tell (or the map is not known).
const graphs = new Map();
async function matchOf({ match: fixes, maxKmh, mode, template, allowed }) {
  const { rows, pairTiles } = matchRows(fixes), legs = new Array(Math.max(0, fixes.length - 1)).fill(null);
  for (const row of rows) {
    const list = [...row.tiles.values()].filter(t => !allowed || allowed.some(b => overlaps(tileBounds(t), b)));
    const read = (await load(template, list, true)).filter(t => t.data), have = new Set(read.map(t => `${t.x}/${t.y}`));
    // (A growing track stays on the same tiles: its graph is kept.)
    const key = `${mode}|${[...have].sort()}`, graph = graphs.get(key) || buildGraph(read, mode);
    graphs.delete(key); graphs.set(key, graph); if (graphs.size > 4) graphs.delete(graphs.keys().next().value);
    const usable = pairTiles.slice(row.start, row.end).map(tiles => tiles.every(t => have.has(`${t.x}/${t.y}`)));
    matchTrace(graph, fixes.slice(row.start, row.end + 1), maxKmh, usable).forEach((leg, i) => { legs[row.start + i] = leg; });
  }
  return { legs };
}
self.onmessage = async ({ data }) => {
  try { self.postMessage({ id: data.id, result: data.match ? await matchOf(data) : data.back ? await backTo(data) : data.parts ? await turnsOf(data) : await routeLeg(data) }); }
  catch (error) { self.postMessage({ id: data.id, error: error.message, code: error.code || 'error' }); }
};

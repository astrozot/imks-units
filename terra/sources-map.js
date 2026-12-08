// The map of data sources: where Terra uses data beyond OpenStreetMap and
// Mapterhorn. Official trail grades (TerraTrails.SOURCES, outlines in
// trail-coverage.js), national aerial photos (TerraAerial.NATIONAL, outlines
// in aerial-coverage.js) and the areas the trail cells cover (signed routes
// and difficulty from OpenStreetMap). Pure: builds GeoJSON and list rows.
import './aerial-coverage.js';
import './aerial.js';
import './trail-coverage.js';
import './trails.js';

export const SOURCE_KINDS = Object.freeze({
  trails: { title: 'Official trail grades', color: '#d9480f' },
  aerial: { title: 'National aerial photos', color: '#1971c2' },
  routes: { title: 'Signed routes & difficulty (OpenStreetMap)', color: '#2b8a3e' },
});
// Areas of the trail cells (tools/trails/build.sh), as trail-coverage.js keys.
const ROUTE_AREAS = [['italy', 'Italy'], ['switzerland', 'Switzerland and Liechtenstein'], ['austria', 'Austria'], ['norway', 'Norway'], ['new-zealand', 'New Zealand']];

// Flat [lon, lat, …] rings (holes listed as rings too) → polygons with their holes:
// a ring inside another ring of the same area is a hole of it.
function polygons(rings) {
  const pts = rings.map(r => { const out = []; for (let i = 0; i < r.length; i += 2) out.push([r[i], r[i + 1]]); return out; });
  const inside = (ring, [x, y]) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > y) !== (ring[j][1] > y) && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit; return hit; };
  const holeOf = pts.map((ring, i) => pts.findIndex((other, j) => j !== i && inside(other, ring[0])));
  return pts.map((ring, i) => holeOf[i] >= 0 ? null : [ring, ...pts.filter((_, j) => holeOf[j] === i)]).filter(Boolean);
}
const ringArea = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
function boundsOf(rings) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings) for (let i = 0; i < r.length; i += 2) { b[0] = Math.min(b[0], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[2] = Math.max(b[2], r[i]); b[3] = Math.max(b[3], r[i + 1]); }
  return b;
}
// A label point: the centre of the largest polygon's box, nudged inside it.
function labelPoint(polys) {
  const outer = polys.map(p => p[0]).sort((a, b) => ringArea(b) - ringArea(a))[0];
  const xs = outer.map(p => p[0]), ys = outer.map(p => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

// { geojson, groups: [{ kind, title, color, items: [{ key, name, detail, link, bounds }] }] }
export function dataSources() {
  const { SOURCES } = globalThis.TerraTrails, { NATIONAL, ESRI } = globalThis.TerraAerial;
  const trailRings = globalThis.TERRA_TRAIL_COVERAGE || {}, aerialRings = globalThis.TERRA_AERIAL_COVERAGE || {};
  const features = [], groups = [];
  const add = (kind, key, name, rings) => {
    const polys = polygons(rings || []);
    if (!polys.length) return null;
    features.push({ type: 'Feature', properties: { kind, key, name }, geometry: { type: 'MultiPolygon', coordinates: polys } });
    if (kind !== 'routes') features.push({ type: 'Feature', properties: { kind, key, name, label: 1 }, geometry: { type: 'Point', coordinates: labelPoint(polys) } });
    return boundsOf(rings);
  };
  groups.push({ kind: 'trails', ...SOURCE_KINDS.trails, items: Object.entries(SOURCES).map(([key, s]) => ({ key: `trails:${key}`, name: s.area, detail: `${s.name} · ${s.licence}`, link: s.link, bounds: add('trails', `trails:${key}`, s.area, trailRings[key]) })) });
  groups.push({ kind: 'aerial', ...SOURCE_KINDS.aerial, items: [
    ...NATIONAL.map(s => ({ key: `aerial:${s.id}`, name: s.place, detail: `${s.name} · ${s.credit}`, link: s.link, bounds: add('aerial', `aerial:${s.id}`, s.place, aerialRings[s.id]) })),
    { key: 'aerial:esri', name: 'Everywhere else', detail: `${ESRI.name} · online only`, link: ESRI.link, bounds: null },
  ] });
  groups.push({ kind: 'routes', ...SOURCE_KINDS.routes, items: ROUTE_AREAS.map(([key, name]) => ({ key: `routes:${key}`, name, detail: 'OpenStreetMap route relations, sac_scale, via ferratas', link: null, bounds: add('routes', `routes:${key}`, name, trailRings[key]) })) });
  return { geojson: { type: 'FeatureCollection', features }, groups };
}

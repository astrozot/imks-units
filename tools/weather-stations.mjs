// Three small tables for Aer's weather stations (aer/stations.js, station-records.js):
//
//   node tools/weather-stations.mjs
//
// aer/station-heights.json  the altitude of the stations of EUMETNET's MeteoGate,
//   which gives none: { WIGOS id: metres }, from Meteostat's list (by WMO number)
//   or WMO's OSCAR; where neither has it, from the terrain (EU-DEM, Open Topo Data), and then
//   in `terrain` rather than `heights`. In `italy` those of ItaliaMeteo's MeteoHub, all
//   from the terrain: { 'latitude,longitude': metres }.
// aer/station-records.json  the stations of NOAA's GHCN-Daily with highest and
//   lowest temperatures for at least YEARS years and still going:
//   [id, latitude, longitude, metres, first year, last year, name].
// aer/station-history.json  the national stations whose hours Meteostat has, for the past,
//   without the airports (which have their own network): [id, latitude, longitude, metres, first year, name].
//
// To be run again now and then, as stations come and go. No key is needed.
import { writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const YEARS = 15, OUT = new URL('../aer/', import.meta.url), GHCN = 'https://noaa-ghcn-pds.s3.amazonaws.com/';
const TERRITORIES = 'NOR FIN SWE DNK ISL EST LVA LTU POL DEU NLD BEL LUX FRA GBR IRL ESP PRT ITA CHE AUT CZE SVK HUN SVN HRV BIH SRB MNE MKD ALB GRC BGR ROU MDA UKR TUR CYP MLT ISR'.split(' ');
const get = async (url, as = 'json') => {
  for (let tries = 0; ; tries++) try {
    const r = await fetch(url, { signal: AbortSignal.timeout(40e3) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r[as]();
  } catch (error) { if (tries === 2) throw new Error(`${url}: ${error.message}`); }
};

const meteostat = get('https://bulk.meteostat.net/v2/stations/lite.json.gz', 'arrayBuffer').then(b => { const u = new Uint8Array(b); return JSON.parse(u[0] === 31 ? gunzipSync(u) : Buffer.from(u)); });
async function history() {
  const since = String(new Date().getUTCFullYear() - 2);
  const rows = (await meteostat).filter(s => !s.identifiers.icao && s.inventory?.hourly?.start && s.inventory.hourly.end >= since)
    .map(s => [s.id, +s.location.latitude.toFixed(3), +s.location.longitude.toFixed(3), s.location.elevation ?? null, +s.inventory.hourly.start.slice(0, 4), s.name.en]);
  await writeFile(new URL('station-history.json', OUT), JSON.stringify(rows).replaceAll('],[', '],\n['));
  console.log(`${rows.length} stations with hours of the past`);
}

async function heights() {
  const found = {}, terrain = {};
  const time = h => new Date(Date.now() - h * 36e5).toISOString().slice(0, 16).replace('T', ' ');
  const italian = get(`https://meteohub.agenziaitaliameteo.it/api/observations?q=reftime: >=${time(3)},<=${time(0)};license:CCBY_COMPLIANT&lonmin=6&latmin=35&lonmax=19&latmax=47.5&onlySummaryStats=true`).then(d => d.data);
  const [gate, list, ...oscar] = await Promise.all([
    get('https://api.meteogate.eu/eu-eumetnet-surface-observations/collections/observations/locations?bbox=-32,27,46,82'),
    meteostat,
    ...TERRITORIES.map(name => get(`https://oscar.wmo.int/surface/rest/api/search/station?territoryName=${name}`).catch(error => { console.warn(error.message); return {}; })),
  ]);
  const wmo = new Map(list.filter(s => s.identifiers.wmo && s.location.elevation != null).map(s => [s.identifiers.wmo, s.location]));
  const known = new Map(oscar.flatMap(o => o.stationSearchResults ?? []).filter(s => s.elevation != null).flatMap(s => (s.wigosStationIdentifiers ?? []).map(w => [w.wigosStationIdentifier, s])));
  const near = (a, [lon, lat]) => a && Math.abs(a.latitude - lat) < .05 && Math.abs(a.longitude - lon) < .08;
  const missing = [], italy = {};
  for (const { id, geometry: { coordinates: at } } of gate.features) {
    const here = [known.get(id), wmo.get(id.match(/^0-(?:20000|250)-0-(\d{5})$/)?.[1])].find(s => near(s, at));
    if (here) found[id] = Math.round(here.elevation); else missing.push([id, at]);
  }
  for (const { stat: { lat, lon } } of await italian) missing.push([null, [lon, lat]]);
  // At most one request a second.
  console.log(`${missing.length} heights to take from the terrain`);
  for (let i = 0; i < missing.length; i += 100) {
    if (i) await new Promise(done => setTimeout(done, 1100));
    const part = missing.slice(i, i + 100), { results } = await get(`https://api.opentopodata.org/v1/eudem25m,mapzen?locations=${part.map(([, [lon, lat]]) => `${lat.toFixed(5)},${lon.toFixed(5)}`).join('|')}`);
    part.forEach(([id, [lon, lat]], k) => { const m = results[k]?.elevation; if (!Number.isFinite(m)) return; if (id) terrain[id] = Math.round(m); else italy[`${lat.toFixed(3)},${lon.toFixed(3)}`] = Math.round(m); });
  }
  await writeFile(new URL('station-heights.json', OUT), JSON.stringify({ heights: found, terrain, italy }));
  console.log(`${gate.features.length} stations: ${Object.keys(found).length} with an altitude, ${Object.keys(terrain).length} from the terrain; ${Object.keys(italy).length} places in Italy`);
}

async function records() {
  const [stations, inventory] = await Promise.all(['ghcnd-stations.txt', 'ghcnd-inventory.txt'].map(f => get(GHCN + f, 'text')));
  const spans = new Map(), since = new Date().getUTCFullYear() - 2;
  for (const line of inventory.split('\n')) {
    const what = line.slice(31, 35), id = line.slice(0, 11); if (what !== 'TMAX' && what !== 'TMIN') continue;
    const [a, b] = spans.get(id) ?? [0, 9999]; spans.set(id, [Math.max(a, +line.slice(36, 40)), Math.min(b, +line.slice(41, 45)), (spans.get(id)?.[2] ?? 0) + 1]);
  }
  const rows = [];
  for (const line of stations.split('\n')) {
    const id = line.slice(0, 11), [from, to, both] = spans.get(id) ?? [], height = +line.slice(31, 37);
    if (both !== 2 || to < since || to - from < YEARS) continue;
    rows.push([id, +(+line.slice(12, 20)).toFixed(3), +(+line.slice(21, 30)).toFixed(3), height < -900 ? null : Math.round(height), from, to, line.slice(41, 71).trim()]);
  }
  await writeFile(new URL('station-records.json', OUT), JSON.stringify(rows).replaceAll('],[', '],\n['));
  console.log(`${rows.length} long series`);
}
// One of them alone: node tools/weather-stations.mjs history
const MAKE = { heights, records, history }, only = process.argv.slice(2).filter(name => name in MAKE);
await Promise.all((only.length ? only : Object.keys(MAKE)).map(name => MAKE[name]()));

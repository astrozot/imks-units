// The Earth in the past (paleo/, made by tools/terra-paleomaps.py): the map
// nearest to a stretch of geological time, and where a place of today lay on
// it. Loaded with the geology page; the maps and plates are fetched when shown.
import { PALEO_NAMES } from './paleo-maps.js';

export const WIDTH = 720, HEIGHT = 360, OLDEST = 1801;
export const PALEO_TIMES = Object.keys(PALEO_NAMES).map(Number).sort((a, b) => a - b);
// PALEOMAP (Scotese) with coasts up to here; before, Cao et al. 2024: crust only.
export const COASTS = 540;
export const pictureURL = (time, large = false) => new URL(`paleo/${large ? 'large/' : ''}${time}.webp`, import.meta.url).href;
export const creditOf = time => time <= COASTS ? { text: 'C. R. Scotese, N. Wright (PALEOMAP), CC BY 4.0', href: 'https://zenodo.org/records/5460860' } : { text: 'X. Cao et al. 2024, CC BY 4.0', href: 'https://zenodo.org/records/11536686' };
// The map nearest to the middle of a unit of time; null before the oldest one,
// and for whole eons, whose middle would say little.
export function paleoTime({ from, to, rank }) {
  if (rank === 'eon' || from > OLDEST) return null;
  const middle = from < 3 ? 0 : (from + to) / 2;
  return PALEO_TIMES.reduce((best, t) => Math.abs(t - middle) < Math.abs(best - middle) ? t : best);
}
// Mollweide's projection, on a map WIDTH × HEIGHT.
export function project(lat, lon) {
  const rad = Math.PI / 180, target = Math.PI * Math.sin(lat * rad);
  let a = lat * rad;
  for (let i = 0; i < 60; i++) { const d = 2 + 2 * Math.cos(2 * a); if (d < 1e-9) break; a -= (2 * a + Math.sin(2 * a) - target) / d; }
  return [WIDTH / 2 * (1 + lon / 180 * Math.cos(a)), HEIGHT / 2 * (1 - Math.sin(a))];
}
// (And back: [latitude, longitude].)
export function unprojectFlat(x, y) {
  const sine = Math.max(-1, Math.min(1, 1 - 2 * y / HEIGHT)), a = Math.asin(sine), wide = Math.cos(a), deg = 180 / Math.PI;
  return [Math.asin(Math.max(-1, Math.min(1, (2 * a + Math.sin(2 * a)) / Math.PI))) * deg, wide < 1e-6 ? 0 : Math.max(-180, Math.min(180, 180 * (2 * x / WIDTH - 1) / wide))];
}
export function rotate([w, x, y, z], lat, lon) {
  const rad = Math.PI / 180, v = [Math.cos(lat * rad) * Math.cos(lon * rad), Math.cos(lat * rad) * Math.sin(lon * rad), Math.sin(lat * rad)];
  const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  const r = [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]];
  return [Math.asin(Math.max(-1, Math.min(1, r[2]))) / rad, Math.atan2(r[1], r[0]) / rad];
}
// plates.bin, one part per model: kinds of crust (plate, age), times, today's
// plates by quarter degree as runs along rows from the north, rotations.
const COLUMNS = 1440, ROWS = 720;
export function readPlates(buffer) {
  const data = new DataView(buffer), models = [];
  for (let at = 0; at < buffer.byteLength;) {
    const [kinds, plates, count] = [0, 2, 4].map(i => data.getUint16(at + i, true)), runs = data.getUint32(at + 8, true); at += 12;
    const u16 = n => { const list = new Uint16Array(n); for (let i = 0; i < n; i++, at += 2) list[i] = data.getUint16(at, true); return list; };
    const kind = u16(kinds * 2), times = u16(count), run = u16(runs * 2), start = at; at += count * plates * 8;
    models.push({ kind, times, run, rotation: (time, plate) => [0, 2, 4, 6].map(i => data.getInt16(start + (time * plates + plate) * 8 + i, true) / 32767) });
  }
  return models;
}
// Where a place of today was, [lat, lon]; null if its crust did not exist yet
// or nobody knows.
export function positionAt(models, lat, lon, time) {
  if (!time) return [lat, lon];
  const model = models[time > COASTS ? 1 : 0], t = model.times.indexOf(time);
  if (t < 0) return null;
  const cell = Math.min(ROWS - 1, Math.floor((90 - lat) * 4)) * COLUMNS + Math.min(COLUMNS - 1, Math.floor((lon + 180) * 4));
  let end = 0, found = 0;
  for (let i = 0; i < model.run.length; i += 2) { end += model.run[i]; if (cell < end) { found = model.run[i + 1]; break; } }
  if (!found) return null;
  const [plate, age] = model.kind.subarray(found * 2 - 2, found * 2);
  return plate === 65535 || age < time ? null : rotate(model.rotation(t, plate), lat, lon);
}
let plates = null;
export async function placeAt(lat, lon, time) {
  plates ||= fetch(new URL('paleo/plates.bin', import.meta.url)).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); }).then(readPlates).catch(error => { plates = null; throw error; });
  return positionAt(await plates, lat, lon, time);
}
// Names of continents and seas: [English, Italian, French, German, Spanish];
// the others are the same in all.
export const PLACES = {
  'North America': ['North America', 'Nord America', 'Amérique du Nord', 'Nordamerika', 'Norteamérica'], 'South America': ['South America', 'Sud America', 'Amérique du Sud', 'Südamerika', 'Sudamérica'],
  Africa: ['Africa', 'Africa', 'Afrique', 'Afrika', 'África'], Europe: ['Europe', 'Europa', 'Europe', 'Europa', 'Europa'], Asia: ['Asia', 'Asia', 'Asie', 'Asien', 'Asia'], Eurasia: ['Eurasia', 'Eurasia', 'Eurasie', 'Eurasien', 'Eurasia'],
  India: ['India', 'India', 'Inde', 'Indien', 'India'], Australia: ['Australia', 'Australia', 'Australie', 'Australien', 'Australia'], Antarctica: ['Antarctica', 'Antartide', 'Antarctique', 'Antarktis', 'Antártida'],
  Laurasia: ['Laurasia', 'Laurasia', 'Laurasie', 'Laurasia', 'Laurasia'], Pangaea: ['Pangaea', 'Pangea', 'Pangée', 'Pangaea', 'Pangea'], Cimmeria: ['Cimmeria', 'Cimmeria', 'Cimmérie', 'Kimmeria', 'Cimeria'],
  'North China': ['North China', 'Cina del Nord', 'Chine du Nord', 'Nordchina', 'China del Norte'], 'South China': ['South China', 'Cina del Sud', 'Chine du Sud', 'Südchina', 'China del Sur'], Siberia: ['Siberia', 'Siberia', 'Sibérie', 'Sibirien', 'Siberia'],
  Laurussia: ['Laurussia', 'Laurussia', 'Laurussie', 'Laurussia', 'Laurusia'], Laurentia: ['Laurentia', 'Laurentia', 'Laurentia', 'Laurentia', 'Laurencia'], Baltica: ['Baltica', 'Baltica', 'Baltica', 'Baltica', 'Báltica'], Avalonia: ['Avalonia', 'Avalonia', 'Avalonia', 'Avalonia', 'Avalonia'],
  'West Africa': ['West Africa', 'Africa occid.', 'Afrique occid.', 'Westafrika', 'África occid.'], Amazonia: ['Amazonia', 'Amazzonia', 'Amazonie', 'Amazonia', 'Amazonia'],
  'Pacific Ocean': ['Pacific Ocean', 'Oceano Pacifico', 'Océan Pacifique', 'Pazifik', 'O. Pacífico'], 'Atlantic Ocean': ['Atlantic Ocean', 'O. Atlantico', 'O. Atlantique', 'Atlantik', 'O. Atlántico'], 'Indian Ocean': ['Indian Ocean', 'O. Indiano', 'O. Indien', 'Ind. Ozean', 'O. Índico'],
  Tethys: ['Tethys', 'Tetide', 'Téthys', 'Tethys', 'Tetis'], 'Paleo-Tethys': ['Paleo-Tethys', 'Paleotetide', 'Paléotéthys', 'Paläotethys', 'Paleotetis'], Iapetus: ['Iapetus', 'Giapeto', 'Iapetus', 'Iapetus', 'Jápeto'],
};
export const namesAt = (time, language = 0) => PALEO_NAMES[time].map(([name, x, y, sea]) => ({ name: PLACES[name]?.[language] || name, x, y, sea: !!sea }));

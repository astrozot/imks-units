// The user's telescopes, eyepieces, Barlows, binoculars and cameras, for the
// framing (framing.js): each piece is saved once, by name, on this device, and
// combined with the others at a tap.
import { FRAMING_RANGES as RANGES, SENSORS, framingSettings, framingField } from './framing.js';

const KEY = 'imks-coelum-equipment', MOST = 80;
// [type, heading]: a telescope serves for the eye and as a camera's lens
export const EQUIPMENT = [['telescope', 'Telescopes and lenses'], ['eyepiece', 'Eyepieces'], ['barlow', 'Barlows and reducers'], ['binoculars', 'Binoculars'], ['camera', 'Cameras']];
// The settings each type fills, by kind of framing: { setting: the piece's value }
const FILLS = {
  eyepiece: { telescope: { telescope: 'focal', aperture: 'aperture' }, eyepiece: { eyepiece: 'focal', apparent: 'apparent' }, barlow: { barlow: 'factor' } },
  binoculars: { binoculars: { binoculars: 'field' } },
  camera: { telescope: { lens: 'focal' }, camera: { sensor: 'sensor', width: 'width', height: 'height' }, barlow: { reducer: 'factor' } },
};
const LIMITS = { telescope: { focal: RANGES.lens }, eyepiece: { focal: RANGES.eyepiece, apparent: RANGES.apparent }, barlow: { factor: RANGES.barlow }, binoculars: { field: RANGES.binoculars }, camera: { width: RANGES.width, height: RANGES.height } };
export const typesFor = (kind) => Object.keys(FILLS[kind]);

const cleanName = (name) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 40) : '');
const same = (a, b) => a.type === b.type && a.name.toLowerCase() === b.name.toLowerCase();
function piece(value) {
  const limits = LIMITS[value?.type], name = cleanName(value?.name);
  if (!limits || !Object.hasOwn(LIMITS, value.type) || !name) return null;
  const out = { type: value.type, name };
  for (const [key, [min, max]] of Object.entries(limits)) {
    if (typeof value[key] !== 'number' || !(value[key] >= min && value[key] <= max)) return null;
    out[key] = value[key];
  }
  // a telescope's aperture (mm) may be left out
  if (out.type === 'telescope' && typeof value.aperture === 'number' && value.aperture >= RANGES.aperture[0] && value.aperture <= RANGES.aperture[1]) out.aperture = value.aperture;
  if (out.type === 'camera') out.sensor = SENSORS.some(([sensor, w, h]) => sensor === value.sensor && w === out.width && h === out.height) ? value.sensor : 'custom';
  return out;
}
// By size, as they are used: longer eyepieces (lower powers) first
const size = (p) => (p.type === 'eyepiece' ? -p.focal : p.focal ?? p.factor ?? -(p.field ?? p.width * p.height));
// A saved list, with only what makes sense; the last of a name counts
export function equipmentList(value) {
  const list = [];
  for (const p of (Array.isArray(value) ? value : []).map(piece)) {
    if (!p) continue;
    const i = list.findIndex((q) => same(p, q));
    if (i >= 0) list[i] = p; else if (list.length < MOST) list.push(p);
  }
  return list.sort((a, b) => size(a) - size(b) || a.name.localeCompare(b.name));
}
export function storedEquipment() {
  try { return equipmentList(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { return []; }
}
export function storeEquipment(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; }
}

// What a piece changes in the settings, null where it does not fit them (a
// 24 mm lens is no telescope)
export function pieceSettings(p, kind) {
  const fills = FILLS[kind][p.type];
  if (!fills) return null;
  for (const [setting, key] of Object.entries(fills)) if (RANGES[setting] && key !== 'aperture' && !(p[key] >= RANGES[setting][0] && p[key] <= RANGES[setting][1])) return null;
  return Object.fromEntries(Object.entries(fills).map(([setting, key]) => [setting, p[key] ?? 0]));
}
export const inUse = (p, framing) => { const s = pieceSettings(p, framing.kind); return Boolean(s) && Object.entries(s).every(([key, x]) => framing[key] === x); };
export const piecesFor = (list, type, kind) => list.filter((p) => p.type === type && pieceSettings(p, kind));
// The piece in the settings now, to save under a name; and a name for it
export function pieceNow(framing, type, name) {
  const fills = FILLS[framing.kind][type];
  return fills ? piece({ type, name, ...Object.fromEntries(Object.entries(fills).map(([setting, key]) => [key, framing[setting]])) }) : null;
}
export function suggestedName(framing, type, list = []) {
  const p = pieceNow(framing, type, '-');
  // an aperture added to a telescope saved without: the same telescope
  const known = p?.aperture && list.find((q) => q.type === type && q.focal === p.focal && !q.aperture);
  if (known) return known.name;
  return !p ? '' : type === 'telescope' ? `${p.focal} mm` : type === 'eyepiece' ? `${p.focal} mm ${p.apparent}°` : type === 'barlow' ? `${p.factor}×` : type === 'binoculars' ? `${p.field}°`
    : p.sensor === 'custom' ? `${p.width} × ${p.height} mm` : p.sensor;
}
// The settings with a piece; the Barlow in use is taken off instead
export const withPiece = (p, framing) => framingSettings(p.type === 'barlow' && inUse(p, framing) ? { barlow: 1, reducer: 1, [framing.kind === 'camera' ? 'barlow' : 'reducer']: framing[framing.kind === 'camera' ? 'barlow' : 'reducer'] } : pieceSettings(p, framing.kind) || {}, framing);

// What the switch over the sky goes through: eyepieces, binoculars, or for a
// camera the lenses, or the cameras of a single one
export function switchable(list, framing) {
  for (const type of { eyepiece: ['eyepiece', 'telescope'], binoculars: ['binoculars'], camera: ['telescope', 'camera'] }[framing.kind]) {
    const pieces = piecesFor(list, type, framing.kind);
    if (pieces.length > 1) return pieces;
  }
  return [];
}
export function nextPiece(pieces, framing, step) {
  const i = pieces.findIndex((p) => inUse(p, framing));
  return pieces[i < 0 ? (step > 0 ? 0 : pieces.length - 1) : (i + step + pieces.length) % pieces.length];
}

// Which binoculars, or which eyepiece (and Barlow, if it is worth the change)
// at a telescope, suits a view of { field, least, most, size, pupil } (wantedView in
// tonight.js): { name, settings, field, power, beyond }, or null without any.
// beyond: the object is larger than the field.
export function bestSetup(list, aid, view, telescope = null) {
  const kind = aid === 'telescope' ? 'eyepiece' : 'binoculars';
  const setup = (pieces) => {
    const settings = Object.assign(kind === 'eyepiece' ? { kind, barlow: 1 } : { kind }, ...pieces.map((p) => pieceSettings(p, kind)));
    const { width, power } = framingField(framingSettings(settings));
    return { name: pieces.filter((p) => p.type !== 'telescope').map((p) => p.name).join(' + '), settings, field: width, power, beyond: (view.size || 0) > width };
  };
  if (aid !== 'telescope') {
    const all = piecesFor(list, 'binoculars', kind).map((p) => setup([p])).sort((a, b) => a.field - b.field);
    return all.find((s) => s.field >= view.field) || all.at(-1) || null;
  }
  if (!telescope) return null;
  const eyepieces = piecesFor(list, 'eyepiece', kind), barlows = piecesFor(list, 'barlow', kind).filter((p) => p.factor !== 1);
  // pupil: the narrowest exit pupil (mm) worth using, where the aperture is known
  const most = Math.min(view.most, telescope.aperture ? telescope.aperture / (view.pupil || 0.5) : Infinity), least = Math.min(view.least || 0, most);
  // the lowest power that is enough where one is asked for, or the highest
  // the field and the object allow; failing that, whatever comes nearest
  const best = (all) => {
    const up = [...all].sort((a, b) => a.power - b.power || a.field - b.field), fits = up.filter((s) => s.field >= view.field), usable = fits.filter((s) => s.power <= most);
    if (usable.length) return (least && usable.find((s) => s.power >= least)) || usable.at(-1);
    return fits[0] || [...up].sort((a, b) => b.field - a.field)[0] || null;
  };
  // how far a setup is from what is wanted, as a factor
  const lack = (s) => Math.max(1, view.field / s.field) * Math.max(1, s.power / most) * Math.max(1, (least || most) / s.power);
  const plain = best(eyepieces.map((p) => setup([telescope, p]))), changed = best(eyepieces.flatMap((p) => barlows.map((b) => setup([telescope, p, b]))));
  // (never more power at the price of an object that no longer fits)
  const cuts = changed && changed.field < view.field && changed.field < plain.field;
  return changed && !cuts && lack(plain) > 1.25 * lack(changed) ? changed : plain;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// The rows of the panel. saving: { type, name } while a name is typed;
// removing: the list is being tidied up
export function equipmentMarkup(list, framing, { saving = null, removing = false } = {}) {
  const types = typesFor(framing.kind), any = types.some((type) => piecesFor(list, type, framing.kind).length);
  const rows = types.map((type) => {
    const pieces = piecesFor(list, type, framing.kind), current = pieces.some((p) => inUse(p, framing));
    const nothing = type === 'barlow' && framing[framing.kind === 'camera' ? 'reducer' : 'barlow'] === 1;
    const chips = pieces.map((p) => (removing
      ? `<button type="button" class="coelum-chip coelum-equipment-remove" data-equipment="remove" data-type="${type}" data-name="${esc(p.name)}" aria-label="Remove ${esc(p.name)}"><span translate="no">${esc(p.name)}</span><span aria-hidden="true"> ×</span></button>`
      : `<button type="button" class="coelum-chip" data-equipment="use" data-type="${type}" data-name="${esc(p.name)}" aria-pressed="${inUse(p, framing)}"><span translate="no">${esc(p.name)}</span></button>`)).join('');
    const save = saving?.type === type
      ? `<span class="coelum-equipment-name"><input type="text" maxlength="40" autocomplete="off" data-equipment-name aria-label="Name of this item" value="${esc(saving.name)}"><button type="button" class="coelum-chip" data-equipment="save">Save</button><button type="button" class="coelum-chip" data-equipment="cancel">Cancel</button></span>`
      : removing || current || nothing ? '' : `<button type="button" class="coelum-chip coelum-equipment-add" data-equipment="add" data-type="${type}"><span aria-hidden="true">+ </span><span>Save</span> <span translate="no">${esc(suggestedName(framing, type, list))}</span></button>`;
    return chips || save ? `<div class="coelum-equipment-row" role="group" aria-label="${EQUIPMENT.find(([t]) => t === type)[1]}"><h4>${EQUIPMENT.find(([t]) => t === type)[1]}</h4>${chips}${save}</div>` : '';
  }).join('');
  return `<h3>My equipment</h3>${rows}${any ? `<button type="button" class="coelum-chip coelum-equipment-edit" data-equipment="edit" aria-pressed="${removing}">${removing ? 'Done' : 'Remove items…'}</button>` : ''}`;
}

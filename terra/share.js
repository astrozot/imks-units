// Links that open a place or a route in Terra. All they carry is after the
// `#`, which browsers never send to the server: what is shared stays between
// the two of you. Pure but for sendLink(); tested in Node.
//   #place=45.86724,10.85986&name=…&type=alpine_hut&ele=2034
//   #route=<points>&straight=0.3&loop=1&name=…&mode=hike   (routed again)
//   #track=<part>.<part>&name=…&mode=hike                  (the line itself)
//   #friend=<id>.<key>&name=…                 (friends.js; older links)
//   #join=KTRM-4829                           (groups.js: an invitation)
// The mode comes last: a link cut short on its way is told from a whole one.
import { simplify } from './track-file.js';
import { readCode, showCode } from './groups.js';

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const UNIT = 1e5, MODES = ['hike', 'bike', 'car'];
const MAX_POINTS = 60, MAX_TRACK = 400, MAX_READ = 5000, MAX_NAME = 80;

// Points [lon, lat] as differences in 1e-5 degrees (about a metre), five bits
// to a letter, the sixth telling that more follow.
export function packLine(coords) {
  let out = '', previous = [0, 0];
  for (const [lon, lat] of coords) {
    const now = [Math.round(lat * UNIT), Math.round(lon * UNIT)];
    now.forEach((value, i) => {
      const d = value - previous[i]; let v = d < 0 ? -2 * d - 1 : 2 * d;
      do { out += DIGITS[(v % 32) + (v > 31 ? 32 : 0)]; v = Math.floor(v / 32); } while (v);
    });
    previous = now;
  }
  return out;
}
// Null when the text is not a whole line on the globe.
export function unpackLine(text) {
  const values = []; let v = 0, scale = 1;
  for (const letter of text) {
    const digit = DIGITS.indexOf(letter);
    if (digit < 0 || scale > 2 ** 30) return null;
    v += (digit % 32) * scale;
    if (digit > 31) scale *= 32; else { values.push(v % 2 ? -(v + 1) / 2 : v / 2); v = 0; scale = 1; }
  }
  if (scale > 1 || !values.length || values.length % 2 || values.length > 2 * MAX_READ) return null;
  const coords = []; let lat = 0, lon = 0;
  for (let i = 0; i < values.length; i += 2) {
    lat += values[i]; lon += values[i + 1];
    if (Math.abs(lat) > 90 * UNIT || Math.abs(lon) > 180 * UNIT) return null;
    coords.push([lon / UNIT, lat / UNIT]);
  }
  return coords;
}

const cleanName = name => [...String(name || '').replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}]+/gu, ' ').trim()].slice(0, MAX_NAME).join('');
const named = name => cleanName(name) ? `&name=${encodeURIComponent(cleanName(name)).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}` : '';

export const joinLink = (base, code) => `${base}#join=${showCode(code)}`;
// Where a friend's position is read, with its key: a secret between you.
export const friendLink = (base, { id, key, name }) => `${base}#friend=${id}.${key}${named(name)}`;
// { lat, lon, name, type, elevation }: type is the map's own ("alpine_hut").
export function placeLink(base, { lat, lon, name, type, elevation }) {
  return `${base}#place=${lat.toFixed(5)},${lon.toFixed(5)}${named(name)}${type ? `&type=${type}` : ''}${Number.isFinite(elevation) ? `&ele=${Math.round(elevation)}` : ''}`;
}
// { mode, name, points: [[lon, lat, 1 when straight to the next]], loop } or
// { mode, name, parts: [[[lon, lat], …], …] } → { url, tolerance }, tolerance
// being how far (m) a long track was simplified to fit in a link.
export function routeLink(base, { mode, name, points, loop, parts }) {
  const end = `${named(name)}&mode=${mode}`;
  if (!parts) {
    const straight = points.flatMap((p, i) => p[2] === 1 ? [i] : []);
    return { url: `${base}#route=${packLine(points)}${straight.length ? `&straight=${straight.join('.')}` : ''}${loop ? '&loop=1' : ''}${end}`, tolerance: 0 };
  }
  let tolerance = 2, lines = parts.map(p => simplify(p, tolerance));
  const count = () => lines.reduce((n, l) => n + l.length, 0);
  while (count() > MAX_TRACK && tolerance < 1e4) { tolerance *= 1.3; lines = parts.map(p => simplify(p, tolerance)); }
  return { url: `${base}#track=${lines.map(packLine).join('.')}${end}`, tolerance };
}

// What a link (or a message holding one) shares: { kind: 'place', … },
// { kind: 'route', … }, { kind: 'friend', … }, { kind: 'join', code }, { kind: 'broken' }, or null when it is no such link.
export function readLink(text) {
  const found = String(text).match(/#((?:place|route|track|friend|join)=[^\s<>"]*)/);
  if (!found) return null;
  // (In a message, the full stop or bracket after the link is not part of it.)
  const p = new URLSearchParams(found[1].replace(/[).,;:!?\]]+$/, '')), name = cleanName(p.get('name')), broken = { kind: 'broken' };
  if (p.has('place')) {
    const at = p.get('place').match(/^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/);
    if (!at || Math.abs(+at[1]) > 90 || Math.abs(+at[2]) > 180) return broken;
    const ele = /^-?\d{1,4}$/.test(p.get('ele') || '') ? +p.get('ele') : null;
    return { kind: 'place', lat: +at[1], lon: +at[2], name, type: /^[a-z_]{1,40}$/.test(p.get('type') || '') ? p.get('type') : '', elevation: ele };
  }
  if (p.has('join')) { const code = readCode(`#join=${p.get('join')}`); return code ? { kind: 'join', code } : broken; }
  if (p.has('friend')) {
    const secret = p.get('friend').match(/^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})$/);
    return secret ? { kind: 'friend', id: secret[1], key: secret[2], name } : broken;
  }
  const mode = p.get('mode');
  if (!MODES.includes(mode)) return broken;
  if (p.has('route')) {
    const points = unpackLine(p.get('route'));
    if (!points || points.length < 2 || points.length > MAX_POINTS) return broken;
    for (const i of (p.get('straight') || '').split('.')) if (i !== '' && points[+i]) points[+i].push(1);
    return { kind: 'route', mode, name, points, loop: p.get('loop') === '1' };
  }
  const parts = p.get('track').split('.').map(unpackLine);
  if (parts.some(l => !l || l.length < 2) || parts.reduce((n, l) => n + l.length, 0) > MAX_READ) return broken;
  return { kind: 'route', mode, name, parts };
}

// Sends a link with the phone's own share sheet, or copies it. To be called
// in a tap. Resolves to 'shared', 'copied', 'cancelled' or 'failed'.
// `text`: said before the link.
export async function sendLink(url, title, text) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, url, ...(text ? { text } : {}) }); return 'shared'; } catch (error) { if (error.name === 'AbortError') return 'cancelled'; }
  }
  try { await navigator.clipboard.writeText(text ? `${text}\n${url}` : url); return 'copied'; } catch { return 'failed'; }
}

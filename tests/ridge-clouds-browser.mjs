// Clouds and town lights at a ridge (js/terrainrender.js): no line along it,
// where the clouds' coarser picture is cut by the land, at any scale; a lamp
// stands before the clouds, and shows through rain and snow; snow is brighter.
// PLAYWRIGHT=…/playwright-core CHROME=… node tests/ridge-clouds-browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT ? `${process.env.PLAYWRIGHT}/index.mjs` : 'playwright');
const root = fileURLToPath(new URL('../', import.meta.url)), server = http.createServer((req, res) => {
  const name = path.join(root, new URL(req.url, 'http://localhost').pathname);
  if (!name.startsWith(root) || !fs.existsSync(name) || fs.statSync(name).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': name.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(fs.readFileSync(name));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage(); await page.goto(`http://127.0.0.1:${server.address().port}/coelum/index.html`);
  const out = await page.evaluate(async () => {
    const { createTerrainRenderer } = await import('/js/terrainrender.js'), { lookAt } = await import('/js/coelum.js'), { makeRing } = await import('/js/terrainmesh.js'), { createSky } = await import('/terra/sky.js');
    const sky = createSky(), result = { bare: {}, error: 0 };
    // A mountain to the north, its top sloping from left to right.
    const hill = (lat, lon) => { const n = lat * 110574, e = lon * 111320; return n < 1000 ? -2 : Math.min(1, (n - 1000) / 1500) * (700 - e * .2); };
    // A sky of pure magenta, which the clouds cover whole.
    const back = document.createElement('canvas'); back.width = back.height = 8; const g2 = back.getContext('2d'); g2.fillStyle = '#f0f'; g2.fillRect(0, 0, 8, 8);
    const make = () => { const c = document.createElement('canvas'), r = createTerrainRenderer(c); r.setMeshes([makeRing({ place: [0, 0, 0], sample: hill, extent: 4000, divisions: 128, gridSize: 256 })]); r.setCover([{ size: 256, classes: new Uint8Array(65536).fill(3) }]); return { c, r }; };
    const overcast = { layers: [{ kind: 'stratus', level: 850, base: 1500, top: 2500, cover: 1, wind: [0, 0] }], origin: [0, 0], drift: null, cover: null };
    const look = ({ c, r }, when, alt, more = {}) => {
      sky.update(new Date(when), [0, 0], 0, null, null, null); const physical = sky.lighting().physical;
      const i = r.draw({ W: 600, H: 400, radius: 500, rotation: lookAt(0, 10), sun: { az: 180, alt }, moon: { az: 0, alt: -40, phase: 0 }, flux: 0, exposure: 2 ** .7, nearField: 0, shadows: false, eyeElevation: 0, lift: 0, sky: { physical, zenith: [.1, .3, .7], horizon: [.6, .7, .9] }, backdrop: { canvas: back, version: 1 }, clouds: overcast, ...more });
      const g = c.getContext('webgl2'), p = new Uint8Array(c.width * c.height * 4); g.readPixels(0, 0, c.width, c.height, g.RGBA, g.UNSIGNED_BYTE, p); result.error ||= i.glError;
      return { w: c.width, h: c.height, p };
    };
    const magenta = ({ p }) => { let n = 0; for (let k = 0; k < p.length; k += 4) if (Math.min(p[k], p[k + 2]) - p[k + 1] > 40) n++; return n; };
    const noon = '2026-12-21T12:00:00Z', midnight = '2026-12-21T00:00:00Z', plain = make();
    result.sky = magenta(look(plain, noon, 60, { clouds: null }));
    for (const resolution of [1, 1.25, 1.5, 2]) result.bare[resolution] = magenta(look(plain, noon, 60, { resolution }));
    // By night, a lamp before the sky and one before the mountain, equally far.
    const lit = make(), lamp = (e, n, z) => [e, n, z, 300, 0, -2, 0, 0];
    lit.r.setLights(Object.assign(Float32Array.from([...lamp(20, 40, 14), ...lamp(-20, 40, 14)]), { toward: Float32Array.of(0, 0) }), null);
    const night = more => { const s = look(lit, midnight, -60, { resolution: 1, lights: true, streets: 'off', ...more }), red = { left: 0, right: 0, ground: 0 }; for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const v = s.p[(y * s.w + x) * 4]; if (y > s.h * .45) red[x < s.w / 2 ? 'left' : 'right'] += v; else if (y < s.h * .2) red.ground += v; } return red; };
    const falling = { active: true, rain: 0, snow: 0, visibility: 1500 }, black = document.createElement('canvas'); black.width = black.height = 8; black.getContext('2d').fillRect(0, 0, 8, 8);
    const dark = { backdrop: { canvas: black, version: 2 } };
    result.clear = night({ ...dark, clouds: null }); result.cloudy = night(dark); result.low = night({ ...dark, clouds: { ...overcast, layers: [{ ...overcast.layers[0], base: 60, top: 400 }] } });
    result.rain = night({ ...dark, precipitation: { ...falling, rain: 3 } }); result.snow = night({ ...dark, snow: { line: -500, width: 60, south: 0 } });
    // The same clear night again, after one with clouds: the lamps' pass leaves the ground's classes, integers, where the clouds' texture was.
    lit.c.getContext('webgl2').getError(); result.cleared = night({ ...dark, clouds: null }); result.clearedError = lit.c.getContext('webgl2').getError();
    // Fog: the mean light of the sky and of the mountain on either side of the ridge, and how much the picture varies there.
    const white = document.createElement('canvas'); white.width = white.height = 8; const gw = white.getContext('2d'); gw.fillStyle = '#4060ff'; gw.fillRect(0, 0, 8, 8);
    const fog = (visibility, more = {}, scene = plain, when = noon, alt = 60, across = .1) => { const s = look(scene, when, alt, { resolution: 1.5, clouds: null, backdrop: { canvas: white, version: 3 }, precipitation: { active: false, rain: 0, snow: 0, visibility }, ...more }), rows = []; for (let y = s.h * .45 | 0; y < s.h * .75; y++) { const o = (y * s.w + (s.w * across | 0)) * 4; rows.push([s.p[o], s.p[o + 1], s.p[o + 2]]); } let jump = 0; for (let k = 1; k < rows.length; k++) jump = Math.max(jump, ...rows[k].map((v, c) => Math.abs(v - rows[k - 1][c]))); return { jump, middle: rows[rows.length >> 1] }; };
    result.fog = { none: fog(null), ten: fog(10e3), mist: fog(4000), thick: fog(300), above: fog(300, { lift: 900 }) };
    // Low cloud before the mountain and over the sky, dry and in rain and snow.
    const hidden = { clouds: { ...overcast, layers: [{ ...overcast.layers[0], base: 60, top: 1500 }] } };
    result.hidden = { dry: fog(null, hidden).jump, rain: fog(null, { ...hidden, precipitation: { ...falling, rain: 3 } }).jump, snow: fog(null, { ...hidden, precipitation: { ...falling, snow: 2 } }).jump };
    // By night, lamps at 60 to 420 m: the sky lit by them, how bright each shows, and the light on the ground under two of them.
    const far = make(), row = [60, 120, 240, 420]; far.r.setLights(Object.assign(Float32Array.from(row.flatMap((d, k) => lamp((k - 1.5) * .25 * d, d, 14))), { toward: new Float32Array(row.length * 2), fixtures: new Float32Array(row.length * 3).fill(0) }), null);
    const lamps = visibility => { const s = look(far, midnight, -60, { ...dark, clouds: null, resolution: 1, lights: true, streets: 'off', precipitation: { active: false, rain: 0, snow: 0, visibility } }), k = s.w / 600, turn = lookAt(0, 10), dot = (v, j) => v[0] * turn[j] + v[1] * turn[j + 1] + v[2] * turn[j + 2];
      const at = (e, n, z, r) => { const d = Math.hypot(e, n, z), w = d + dot([e, n, z], 6), x = Math.round((300 - 500 * dot([e, n, z], 0) / w) * k), y = Math.round((200 + 500 * dot([e, n, z], 3) / w) * k); let best = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const X = x + i, Y = y + j; for (const X2 of [X, s.w - X]) if (X2 >= 0 && X2 < s.w && Y >= 0 && Y < s.h) best = Math.max(best, s.p[(Y * s.w + X2) * 4]); } return best; };
      return { sky: s.p[(Math.round(s.h * .9) * s.w + 5) * 4], lamps: row.map((d, j) => at((j - 1.5) * .25 * d, d, 14, 2)), ground: row.slice(0, 3).map((d, j) => at((j - 1.5) * .25 * d, d, -2, 1)) }; };
    result.lamps = { clear: lamps(null), fog: lamps(300) };
    return result;
  });
  const text = JSON.stringify(out);
  assert.equal(out.error, 0, text); assert(out.sky > 1000, `the sky shows without clouds (${text})`);
  for (const [scale, n] of Object.entries(out.bare)) assert.equal(n, 0, `no bare sky along the ridge at ${scale}× (${text})`);
  assert.equal(out.clearedError, 0, `a clear night after a cloudy one is drawn (${text})`); assert.deepEqual(out.cleared, out.clear, `and as before it (${text})`);
  for (const k of ['cloudy', 'low']) for (const side of ['left', 'right']) assert(out[k][side] > out.clear[side] * .85, `the lamps before the clouds (${k}, ${side}: ${text})`);
  for (const side of ['left', 'right']) assert(out.rain[side] > out.clear[side] * .9, `and in rain, with a wider glow (${side}: ${text})`);
  assert(out.snow.ground > out.cloudy.ground * 1.15, `snow throws back more light (${text})`);
  const fog = out.fog; assert.deepEqual(fog.ten, fog.none, `no fog from 10 km on (${text})`);
  assert(fog.none.jump > 40 && fog.mist.jump < fog.none.jump && fog.thick.jump <= 6, `the mountain fades into it (${text})`);
  assert(fog.above.jump > fog.thick.jump + 10, `but not over it (${text})`);
  for (const k of ['rain', 'snow']) assert(out.hidden[k] <= out.hidden.dry + 3, `cloud that hides a mountain looks as that of the sky in ${k} too (${text})`);
  const { clear, fog: foggy } = out.lamps, kept = k => foggy.lamps[k] / clear.lamps[k];
  assert(foggy.sky > clear.sky, `the lamps light the fog (${text})`);
  for (const k of [1, 2, 3]) assert(kept(k) < kept(k - 1), `the farther a lamp, the more fog hides it (${k}: ${text})`);
  console.log('ridge and clouds passed', text);
} finally { await browser.close(); server.close(); }

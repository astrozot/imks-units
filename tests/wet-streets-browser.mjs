// Streets wet with rain (js/terrainrender.js, streetWet): darker, with the sky
// in them by day and the street lamps, in their colour, by night.
// PLAYWRIGHT=…/playwright-core CHROME=… node tests/wet-streets-browser.mjs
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
    const c = document.createElement('canvas'), r = createTerrainRenderer(c), sky = createSky(), N = 256, extent = 500;
    r.setMeshes([makeRing({ place: [0, 0, 0], sample: () => -2, extent, divisions: 64, gridSize: 256 })]);
    r.setCover([{ size: N, classes: new Uint8Array(N * N).fill(3) }]);
    // A street 30 m wide to the north, of a material.
    const street = material => { const data = new Uint8Array(N * N * 16); for (let j = 0; j < N * 4; j++) for (let i = 0; i < N * 4; i++) if (Math.abs((i + .5) / (N * 4) * 2 * extent - extent) < 15) data[j * N * 4 + i] = material << 5 | 31; r.setStreets([{ size: N * 4, data }]); };
    const lamp = Object.assign(Float32Array.from([0, 60, 6, 300, 0, -2, 0, 0]), { toward: Float32Array.of(Math.PI / 2) });
    const look = (when, alt, streetWet, more = {}) => {
      sky.update(new Date(when), [0, 0], 0, null, null, null); const physical = sky.lighting().physical;
      const i = r.draw({ W: 600, H: 400, radius: 500, rotation: lookAt(0, -4), sun: { az: 180, alt }, moon: { az: 0, alt: -40, phase: 0 }, flux: 0, exposure: 2 ** .7, nearField: 0, shadows: false, eyeElevation: 0, lift: 0, sky: { physical, zenith: [.1, .3, .7], horizon: [.6, .7, .9] }, streetWet, ...more });
      const g = c.getContext('webgl2'), p = new Uint8Array(c.width * c.height * 4); g.readPixels(0, 0, c.width, c.height, g.RGBA, g.UNSIGNED_BYTE, p);
      // The street's middle at altitude a, and the grass beside it.
      const at = (x, y) => { const s = [0, 0, 0]; let n = 0; for (let j = -4; j <= 4; j++) for (let k = -2; k <= 2; k++) { const o = (Math.round(y * c.height) + j) * c.width * 4 + (Math.round(x * c.width) + k) * 4; for (let q = 0; q < 3; q++) s[q] += p[o + q]; n++; } return s.map(v => Math.round(v / n)); };
      return { street: at(.5, .34), near: at(.5, .05), beside: at(.97, .36), error: i.glError, all: p };
    };
    const noon = '2026-12-21T12:00:00Z', dusk = '2026-12-21T18:05:00Z', midnight = '2026-12-21T00:00:00Z', plain = o => ({ ...o, all: undefined }), result = {};
    street(1); result.dry = look(noon, 60, 0); result.again = look(noon, 60, 0).all.every((v, k) => v === result.dry.all[k]); result.dry = plain(result.dry); result.wet = plain(look(noon, 60, 1));
    result.duskDry = plain(look(dusk, -2.5, 0)); result.duskWet = plain(look(dusk, -2.5, 1));
    street(3); result.gravelDry = plain(look(noon, 60, 0)); result.gravelWet = plain(look(noon, 60, 1));
    street(1); r.setLights(lamp, null); result.nightDry = plain(look(midnight, -60, 0)); result.nightWet = plain(look(midnight, -60, 1)); result.off = plain(look(midnight, -60, 1, { streets: 'off' }));
    street(3); result.nightGravel = plain(look(midnight, -60, 1));
    return result;
  });
  const text = JSON.stringify(out), sum = v => v[0] + v[1] + v[2];
  for (const v of Object.values(out)) if (v.error !== undefined) assert.equal(v.error, 0, text);
  assert(out.again, 'dry, always the same');
  assert(sum(out.wet.near) < sum(out.dry.near) * .97, `darker right below (${text})`);
  assert(sum(out.duskWet.street) / sum(out.duskDry.street) > sum(out.duskWet.near) / sum(out.duskDry.near) + .1, `the sky in it at dusk (${text})`);
  assert(sum(out.gravelWet.street) < sum(out.gravelDry.street), `gravel only darkens (${text})`);
  assert(out.nightWet.street[0] > out.nightDry.street[0] + 40, `the lamp in the street (${text})`);
  assert(out.nightWet.street[1] < out.nightWet.street[0] * .8, `in its colour (${text})`);
  for (const k of ['off', 'nightGravel']) assert(out[k].street[0] <= out.nightDry.street[0] + 12, `none without asphalt (${k}, ${text})`);
  console.log('wet streets passed', text);
} finally { await browser.close(); server.close(); }

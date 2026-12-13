// Surf (js/terrainrender.js waterSurf): a sea north of a gently shelving
// beach, seen from above it. Swell from the open sea breaks along the beach
// (white foam near the shore); none in calm, in an offshore wind, or with
// swell coming from the land's side (no exposure); far away the surf zone,
// narrower than a pixel, still whitens the shoreline. Moderate onshore
// wind also leaves white breakers visible from sea/lake beach level, with
// OSM shorelines and no marine swell. No network.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let type;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { type = (await import(name))[process.env.TERRAIN_BROWSER || 'chromium']; break; } catch {} }
if (!type) throw new Error('Playwright required');
const root = fileURLToPath(new URL('../', import.meta.url)), server = http.createServer((req, res) => {
  const name = path.join(root, new URL(req.url, 'http://localhost').pathname);
  if (!name.startsWith(root) || !fs.existsSync(name) || fs.statSync(name).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': name.endsWith('.js') ? 'text/javascript' : 'text/html' }); fs.createReadStream(name).pipe(res);
}); await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await type.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/coelum/index.html`);
  const r = await page.evaluate(async () => {
    const { createTerrainRenderer } = await import('/js/terrainrender.js'), { lookAt } = await import('/js/coelum.js'), { makeRing } = await import('/js/terrainmesh.js');
    const c = document.createElement('canvas'), renderer = createTerrainRenderer(c), metres = 111195;
    // Sea (0 m) north of latitude 44; the beach rises 3 % from 0.6 m.
    const g = c.getContext('webgl2');
    const scene = (back, eye, { level = 0, osm = false } = {}) => {
      const sample = lat => { const y = (44 - lat) * metres; return level + (y <= 0 ? 0 : (osm ? 0 : 0.6) + 0.03 * y); };
      const rings = [[1000, 512, 512], [4000, 256, 2048]].map(([extent, divisions, gridSize]) => makeRing({ place: [44 - back / metres, 9, level + eye], sample, extent, divisions, gridSize }));
      rings.forEach(m => {
        m.water = { size: 64, levels: new Float32Array(64 * 64).fill(-eye) };
        if (osm) {
          const size = 512, coverage = new Uint8Array(size * size);
          for (let j = 0; j < size; j++) coverage.fill(((j + 0.5) / size * 2 * m.extent - m.extent) > back ? 255 : 0, j * size, (j + 1) * size);
          m.water.osm = { size, coverage };
        }
      });
      renderer.setMeshes(rings);
    };
    const shot = ({ eye, look, radius, W, H, wind = 0, dir = 0, swell = 0, swellDir = 0 }) => {
      renderer.draw({ W, H, radius, rotation: lookAt(0, look), sun: { az: 200, alt: 35 }, moon: { az: 0, alt: -30, phase: 0 }, flux: 0, exposure: 2 ** .7, nearField: 3, shadows: true, eyeElevation: eye, wind: { speed: wind, direction: dir }, sea: swell ? { swell: { height: swell, period: 9, direction: swellDir }, windWavePeriod: 4 } : null });
      const p = new Uint8Array(c.width * c.height * 4); g.readPixels(0, 0, c.width, c.height, g.RGBA, g.UNSIGNED_BYTE, p);
      return { p, w: c.width, h: c.height };
    };
    // From 150 m above the beach, 100 m inland, looking down at the shore:
    // foam-white pixels (every channel above 185) in the lower two thirds.
    scene(100, 150);
    const near = o => { const { p, w, h } = shot({ eye: 150, look: -50, radius: 500, W: 600, H: 400, ...o }); let n = 0; for (let j = 0; j < Math.round(h * 2 / 3); j++) for (let i = 0; i < w; i++) { const k = (j * w + i) * 4; if (p[k] > 185 && p[k + 1] > 185 && p[k + 2] > 185) n++; } return n; };
    const out = { swell: near({ swell: 1.5, wind: 2 }), calm: near({}), offshore: near({ wind: 12, dir: 180 }), landward: near({ swell: 1.5, swellDir: 180 }), onshore: near({ wind: 12, dir: 0 }) };
    // From 1.5 km inland, 120 m up: the brightest pixel down a column
    // through the shoreline.
    scene(1500, 120);
    const far = o => { const { p, w, h } = shot({ eye: 120, look: -3, radius: 900, W: 600, H: 400, ...o }); const x = Math.round(w / 2); let best = 0; for (let j = 0; j < h; j++) { const k = (j * w + x) * 4; if (p[k] < 250 || p[k + 1] < 250) best = Math.max(best, Math.min(p[k], p[k + 1], p[k + 2])); } return best; };
    out.farSwell = far({ swell: 1.5, wind: 2 }); out.farCalm = far({});
    // Two metres above a gently sloping beach, just 5 m from the water:
    // use OSM shorelines, as the app does nearby. A moderate onshore wind
    // must produce some white, resolved breakers, including on a lake
    // without marine swell. Previously only the distant mean looked white.
    for (const [name, level] of [['sea', 0], ['lake', 65]]) {
      const eye = 2 + 0.03 * 5;
      scene(5, eye, { level, osm: true });
      const white = o => {
        const { p } = shot({ eye: level + eye, look: -8, radius: 500, W: 600, H: 400, ...o });
        let n = 0;
        for (let k = 0; k < p.length; k += 4) if (p[k] > 185 && p[k + 1] > 185 && p[k + 2] > 185) n++;
        return n;
      };
      out[name + 'Close'] = { calm: white({}), offshore: white({ wind: 6, dir: 180 }), onshore: white({ wind: 6, dir: 0 }) };
    }
    return out;
  });
  assert.deepEqual(errors, []);
  const s = JSON.stringify(r);
  assert.ok(r.swell > 300 && r.swell > 10 * (r.calm + 5), `Swell breaks along the beach: ${s}`);
  assert.ok(r.offshore < 2 * r.calm + 20, `No surf in an offshore wind: ${s}`);
  assert.ok(r.landward < 2 * r.calm + 20, `No surf from swell coming off the land: ${s}`);
  assert.ok(r.onshore > 2 * r.calm + 20, `An onshore wind raises some surf: ${s}`);
  assert.ok(r.farSwell > r.farCalm + 15, `Far away the surf whitens the shoreline: ${s}`);
  for (const name of ['sea', 'lake']) {
    const close = r[name + 'Close'];
    assert.ok(close.onshore > 100 && close.onshore > 5 * (close.calm + close.offshore + 1), `White breakers visible from the ${name} beach in moderate onshore wind: ${s}`);
  }
  console.log('Surf browser: exposed swell; calm/offshore/sheltered controls; distant shoreline; beach-level sea/lake breakers in moderate wind', s);
} finally { await browser.close(); server.close(); }

// Resolved waves (js/terrainrender.js waterWaves): an open sea seen from
// 20 m into a low Sun. Wind waves break the near water into facets (rows
// vary across) while calm water stays smooth; far away the same waves are
// smeared (rows even); swell adds structure under a light wind; strong wind
// raises whitecaps, white patches away from the Sun. No network.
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
    const c = document.createElement('canvas'), renderer = createTerrainRenderer(c), W = 600, H = 400, radius = 470;
    const ring = makeRing({ place: [44, 9, 20], sample: () => 0, extent: 8000, divisions: 256, gridSize: 1024 });
    ring.water = { size: 64, levels: new Float32Array(64 * 64).fill(-20) }; renderer.setMeshes([ring]);
    // Statistics of the row at elevation e (°) over the middle third.
    const shot = ({ wind, sea = null, az = 0, sunAz = 0, sunAlt = 8 }) => {
      renderer.draw({ W, H, radius, rotation: lookAt(az, -3), sun: { az: sunAz, alt: sunAlt }, moon: { az: 0, alt: -30, phase: 0 }, flux: 0, exposure: 2 ** .7, nearField: 3, shadows: true, eyeElevation: 20, wind, sea });
      const g = c.getContext('webgl2'), p = new Uint8Array(c.width * c.height * 4); g.readPixels(0, 0, c.width, c.height, g.RGBA, g.UNSIGNED_BYTE, p);
      const k = c.height / H;
      return e => {
        const j = c.height - 1 - Math.round((H / 2 - radius * Math.tan((e + 3) * Math.PI / 360)) * k), v = [];
        for (let x = Math.round(c.width / 3); x < Math.round(2 * c.width / 3); x++) { const i = (j * c.width + x) * 4; v.push((p[i] + p[i + 1] + p[i + 2]) / 3); }
        // Texture: the mean difference between neighbouring pixels (the
        // glitter column's broad shape does not count); white: well above the row.
        const mean = v.reduce((a, b) => a + b) / v.length;
        let texture = 0; for (let i = 1; i < v.length; i++) texture += Math.abs(v[i] - v[i - 1]);
        return { mean, std: texture / (v.length - 1), white: v.filter(x => x > mean + 30).length };
      };
    };
    const calm = shot({ wind: { speed: 0, direction: 270 } }), windy = shot({ wind: { speed: 6, direction: 270 } });
    const light = shot({ wind: { speed: 1.5, direction: 270 }, sea: { swell: { height: 0.05, period: 9, direction: 200 } } }), swell = shot({ wind: { speed: 1.5, direction: 270 }, sea: { swell: { height: 2.5, period: 8, direction: 200 } } });
    const away = speed => shot({ wind: { speed, direction: 270 }, az: 180, sunAz: 0, sunAlt: 60 });
    const breeze = away(6), gale = away(14);
    // Swell crests run across the view: banding from row to row, in the
    // glitter near the horizon (its slopes, ~1°, barely change the sky seen).
    const banding = rows => { const m = []; for (let e = -1; e >= -4; e -= 0.05) m.push(rows(e).mean); let d = 0; for (let i = 1; i < m.length; i++) d += Math.abs(m[i] - m[i - 1]); return d / (m.length - 1); };
    const rowsOf = []; for (let e = -1.5; e >= -12; e -= 0.25) rowsOf.push(e);
    const out = { calm: calm(-12), near: windy(-12), far: windy(-1.2), light: banding(light), swell: banding(swell),
      foam6: rowsOf.reduce((s, e) => s + breeze(e).white, 0), foam14: rowsOf.reduce((s, e) => s + gale(e).white, 0) };
    // Sideways tilt: from 250 m, a 1200 m cliff 600 m north fills only the
    // east half (its edge straight ahead). Its reflection's edge is a
    // straight column on calm water; waves sloping sideways turn the mirrored
    // views (≈ 2·slope·tan g: seen this steeply, by a few pixels), so under
    // wind the edge zigzags from row to row.
    const metres = 111195, cliff = makeRing({ place: [44, 9, 250], sample: (lat, lon) => lat > 44 + 600 / metres && lon > 9 ? 1200 : 0, extent: 8000, divisions: 256, gridSize: 1024 });
    cliff.water = { size: 64, levels: new Float32Array(64 * 64).fill(-250) }; renderer.setMeshes([cliff]);
    const edges = speed => {
      renderer.draw({ W, H, radius, rotation: lookAt(0, -28), sun: { az: 190, alt: 25 }, moon: { az: 0, alt: -30, phase: 0 }, flux: 0, exposure: 2 ** 2.5, nearField: 3, shadows: true, eyeElevation: 250, wind: { speed, direction: 270 } });
      const g = c.getContext('webgl2'), p = new Uint8Array(c.width * c.height * 4); g.readPixels(0, 0, c.width, c.height, g.RGBA, g.UNSIGNED_BYTE, p);
      // Per row of the reflection (25–35° below the horizon), the column of
      // the steepest step near the middle: the reflected edge.
      const k = c.height / H, mid = Math.round(c.width / 2), reach = Math.round(15 * k), cols = [];
      for (let e = -25; e >= -35; e -= 0.1) {
        const j = c.height - 1 - Math.round((H / 2 - radius * Math.tan((e + 28) * Math.PI / 360)) * k), v = x => { const i = (j * c.width + x) * 4; return p[i] + p[i + 1] + p[i + 2]; };
        let best = 0, at = mid; for (let x = mid - reach; x <= mid + reach; x++) { const d = v(x - 1) - v(x + 1); if (d > best) { best = d; at = x; } }
        cols.push(at / k);
      }
      // Mean jump of the edge from one row to the next.
      let jump = 0; for (let i = 1; i < cols.length; i++) jump += Math.abs(cols[i] - cols[i - 1]);
      return { rows: cols.length, jump: jump / (cols.length - 1) };
    };
    out.edgeCalm = edges(0); out.edgeWindy = edges(6);
    return out;
  });
  assert.deepEqual(errors, []);
  assert.ok(r.near.std > 3 * r.calm.std + 1, `Wind waves break up the near water: ${JSON.stringify(r)}`);
  assert.ok(r.far.std < r.near.std * 0.6, `Far away the waves are smeared, not resolved: ${JSON.stringify(r)}`);
  assert.ok(r.swell > 1.4 * r.light, `Swell shows under a light wind: ${JSON.stringify(r)}`);
  assert.ok(r.foam14 > 8 && r.foam14 > 3 * r.foam6, `Strong wind raises whitecaps: ${JSON.stringify(r)}`);
  // (Calm water's edge jumps ≈0.03 px per row on a GPU, ≈0.05 in SwiftShader
  // headless shells; wind makes it ≈0.29: a margin, not a sum, keeps both.)
  assert.ok(r.edgeWindy.jump > r.edgeCalm.jump + 0.2 && r.edgeWindy.jump > 3 * r.edgeCalm.jump, `Waves sloping sideways break a reflected vertical edge: ${JSON.stringify(r)}`);
  console.log('Waves browser: resolved wind waves near, smeared far; swell; whitecaps in strong wind; reflected edges zigzag', JSON.stringify(r));
} finally { await browser.close(); server.close(); }

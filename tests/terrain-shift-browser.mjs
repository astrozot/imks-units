// The renderer's shift: a surface drawn from an eye moved horizontally (and
// lifted) must match the same terrain meshed around the new place. The
// terrain is analytic (no provider), so both meshes sample the same ground.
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
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await type.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const page = await browser.newPage(); await page.goto(`http://127.0.0.1:${server.address().port}/coelum/index.html`);
  const results = await page.evaluate(async () => {
    const { createTerrainRenderer } = await import('/js/terrainrender.js'), { lookAt } = await import('/js/coelum.js'), { makeRing, shiftedLift, EYE_HEIGHT } = await import('/js/terrainmesh.js'), { destination } = await import('/js/terrainmodel.js');
    const M = 111194.9, canvas = document.createElement('canvas'), r = createTerrainRenderer(canvas);
    // Hills of 1.3–9 km around (45, 10); two rings, so that a seam is crossed.
    const height = (lat, lon) => { const x = (lon - 10) * M * Math.SQRT1_2, y = (lat - 45) * M; return 500 + 150 * Math.sin(x / 210) * Math.cos(y / 260) + 700 * (1 - Math.exp(-(x * x + y * y) / 9e7)) * (1 + Math.sin(x / 1400 + 1) * Math.cos(y / 1100)); };
    const build = at => { const eye = height(...at) + EYE_HEIGHT, place = [...at, eye]; return { place, eye, meshes: [makeRing({ place, sample: height, extent: 1000, divisions: 256, gridSize: 512 }), makeRing({ place, sample: height, extent: 16000, inner: 1000, divisions: 512, gridSize: 1024 })] }; };
    const pixels = () => { const g = canvas.getContext('webgl2'), p = new Uint8Array(canvas.width * canvas.height * 4); g.readPixels(0, 0, canvas.width, canvas.height, g.RGBA, g.UNSIGNED_BYTE, p); return p; };
    const base = build([45, 10]), out = [];
    for (const [x, y] of [[0, 0], [60, -80], [-150, 130]]) {
      const at = destination(45, 10, Math.atan2(x, y) * 180 / Math.PI, Math.hypot(x, y)), own = build(at), lift = shiftedLift(base, x, y);
      for (const az of [30, 210]) {
        const o = { W: 600, H: 400, radius: 500, rotation: lookAt(az, 2), sun: { az: az + 70, alt: 25 }, moon: { az: 0, alt: -90 }, flux: 0, exposure: 1.6, nearField: 30, outlines: false, profile: true };
        r.setMeshes(own.meshes); r.draw({ ...o, eyeElevation: own.eye, noiseOrigin: [x, y] }); const a = pixels();
        r.setMeshes(base.meshes); const info = r.draw({ ...o, eyeElevation: base.eye + lift, lift, shift: [x, y] }), b = pixels();
        // The same mesh without the shift: how much the move itself changes.
        r.draw({ ...o, eyeElevation: base.eye }); const c = pixels();
        const W = canvas.width, H = canvas.height, top = (p, i) => { let j = H - 1; while (j >= 0 && p[(j * W + i) * 4 + 3] < 128) j--; return j; };
        const compare = (p, q) => { let sum = 0, n = 0, sky = 0; for (let k = 0; k < p.length; k += 4) if (p[k + 3] && q[k + 3]) { n += 3; for (let j = 0; j < 3; j++) sum += Math.abs(p[k + j] - q[k + j]); } for (let i = 0; i < W; i++) sky += Math.abs(top(p, i) - top(q, i)); return { colour: sum / n, skyline: sky / W }; };
        out.push({ x, y, az, eyes: Math.abs(base.eye + lift - own.eye), shifted: compare(a, b), still: compare(a, c), error: info.glError });
      }
    }
    return out;
  });
  for (const r of results) {
    console.log(JSON.stringify(r));
    assert.equal(r.error, 0);
    assert.ok(r.eyes < 0.5, `The eye keeps its height above the ground (${r.eyes} m off)`);
    assert.ok(r.shifted.skyline < 0.5, `The skyline matches the terrain built there: ${r.shifted.skyline} px`);
    assert.ok(r.shifted.colour < 3, `So does the shading: ${r.shifted.colour}/255`);
    if (r.x) assert.ok(r.still.skyline > 4 * r.shifted.skyline && r.still.colour > 2 * r.shifted.colour, 'The move is visible, and the shift accounts for it');
  }
  console.log('Terrain shift: a moved eye sees what a surface built there shows');
} finally { await browser.close(); server.close(); }

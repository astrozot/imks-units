import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { ({ chromium } = await import(name)); break; } catch { /* next */ }
}
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT');
const root = fileURLToPath(new URL('../', import.meta.url));
const server = http.createServer((req, res) => {
  const file = path.join(root, new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.setHeader('content-type', path.extname(file) === '.js' ? 'text/javascript' : 'text/html');
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**', route => route.abort());
  await page.goto(`http://localhost:${server.address().port}/coelum/`);
  const results = await page.evaluate(async () => {
    const { skyFrame, diskRadius } = await import('/js/coelum.js');
    const { skyScene, skyRadius } = await import('/js/coelumsky.js');
    const W = 640, H = 480, R = Math.PI / 180;
    const frame = skyFrame(Date.parse('2026-11-20T00:00:00Z') / 1000, [42, 12, 0]);
    frame.stars = []; frame.deep = []; frame.constellations = []; frame.barycenters = [];
    const bodies = frame.bodies, results = [];
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    for (const body of ['sun', 'moon', 'mars', 'jupiter', 'saturn']) {
      const original = bodies.find(o => o.body === body);
      const angular = body === 'sun' ? Math.asin(695700 / original.dist) / R
        : body === 'moon' ? Math.asin(1737.4 / original.dist) / R : diskRadius(original);
      const source = { ...original, alt: 10, az: 180, phase: 0, shadow: null,
        north: { alt: 11, az: 180 }, light: { alt: 10, az: 181 } };
      const sun = { ...bodies[0], alt: -80, az: 0, hidden: true };
      frame.bodies = body === 'sun' ? [source] : [sun, source];
      const view = { az: 180, alt: 10, scale: 48 / (skyRadius(W, H, 1) / 2 * angular * R) };
      const base = { atmosphere: false, milkyway: false, labels: false, horizon: 'terrain' };
      for (const [kind, offset, slope, visible] of [
        ['upper limb', 0.5, 0, true],
        ['side limb', 1.2, 2, true],
        ['fully hidden', 3, 0, false],
        ...(body === 'sun' ? [['glow hidden', 10, 0, false]] : []),
      ]) {
        const terrain = az => 10 + offset * angular + slope * (((az - 180 + 540) % 360) - 180);
        const layers = { ...base, terrain };
        source.hidden = true;
        skyScene(frame, W, H, layers, view, ctx);
        const background = ctx.getImageData(0, 0, W, H).data;
        source.hidden = false;
        const scene = skyScene(frame, W, H, layers, view, ctx);
        const pixels = ctx.getImageData(0, 0, W, H).data;
        let changed = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (Math.max(...[0, 1, 2].map(k => Math.abs(pixels[i + k] - background[i + k]))) > 8) changed++;
        }
        results.push({ body, kind, expected: visible, listed: scene.objects.some(o => o.body === body), changed,
          lightVisible: visible || body === 'sun' && kind === 'fully hidden' });
        if (kind === 'upper limb') {
          // A star in the exposed part of a nearby disk must still be masked.
          frame.stars = [{ name: 'behind limb', alt: 10 + 0.75 * angular, az: 180, mag: -2, type: 'star' }];
          const masked = skyScene(frame, W, H, layers, view, ctx);
          results.push({ body, kind: 'foreground mask', expected: false,
            listed: masked.objects.some(o => o.name === 'behind limb') });
          frame.stars = [];
          // Terrain covers the centre, even though the upper limb is drawn.
          const at = 4 * (Math.round(H / 2) * W + Math.round(W / 2));
          results.push({ body, kind: 'covered centre', difference: Math.max(...[0, 1, 2].map(k => Math.abs(pixels[at + k] - background[at + k]))) });
        }
      }
      if (body === 'sun') {
        // Aim at the skyline with the disk below the viewport: its glow
        // must still reach the visible sky. A star beside the disk remains
        // visible through the halo, which must not become an opaque mask.
        const terrain = () => 10 + 3 * angular;
        frame.stars = [{ name: 'through glow', alt: 10 + 4 * angular, az: 180, mag: -2, type: 'star' }];
        const haloView = { ...view, alt: terrain() + 4 * angular };
        source.hidden = true;
        skyScene(frame, W, H, { ...base, terrain }, haloView, ctx);
        const background = ctx.getImageData(0, 0, W, H).data;
        source.hidden = false;
        const halo = skyScene(frame, W, H, { ...base, terrain }, haloView, ctx);
        const pixels = ctx.getImageData(0, 0, W, H).data;
        let changed = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i] - background[i] > 8) changed++;
        }
        results.push({ body, kind: 'halo above terrain', expected: false,
          listed: halo.objects.some(o => o.body === body), changed, lightVisible: true });
        results.push({ body, kind: 'star through halo', expected: true,
          listed: halo.objects.some(o => o.name === 'through glow') });
        frame.stars = [];
      }
      if (body === 'moon') {
        // Lunar atmospheric scattering is part of the sky background and
        // must survive even when the entire lunar disk is terrain-hidden.
        const layers = { ...base, atmosphere: true, terrain: () => 10 + 3 * angular };
        skyScene(frame, W, H, layers, view, ctx);
        const full = ctx.getImageData(0, 0, W, H).data;
        source.hidden = true;
        skyScene(frame, W, H, layers, view, ctx);
        const hidden = ctx.getImageData(0, 0, W, H).data;
        source.hidden = false;
        source.phase = 180;
        skyScene(frame, W, H, layers, view, ctx);
        const unlit = ctx.getImageData(0, 0, W, H).data;
        source.phase = 0;
        let difference = 0, moonlight = 0;
        for (let i = 0; i < full.length; i++) {
          difference = Math.max(difference, Math.abs(full[i] - hidden[i]));
          moonlight = Math.max(moonlight, full[i] - unlit[i]);
        }
        results.push({ body, kind: 'lunar halo independent of disk', difference });
        results.push({ body, kind: 'lunar halo still illuminates sky', moonlight });
      }
      const off = skyScene(frame, W, H, { ...base, terrain: () => 90, ground: false }, view, ctx);
      results.push({ body, kind: 'ground disabled', expected: true, listed: off.objects.some(o => o.body === body) });
    }
    return results;
  });
  for (const result of results) {
    const label = `${result.body}: ${result.kind}`;
    if ('expected' in result) assert.equal(result.listed, result.expected, label);
    if ('changed' in result) assert.equal(result.changed > 0, result.lightVisible, `${label} pixels: ${result.changed}`);
    if ('moonlight' in result) assert.ok(result.moonlight > 8, `${label}: ${result.moonlight}`);
    if ('difference' in result) assert.ok(result.difference <= 8, `${label}: ${result.difference}`);
  }
  assert.deepEqual(errors, []);
  console.log('Extended bodies retain visible upper/side limbs, terrain clipping and foreground masks');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}

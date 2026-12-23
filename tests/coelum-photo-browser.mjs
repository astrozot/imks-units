// Coelum's Stars in a photo (js/coelumphoto.js, js/platesolveworker.js):
// synthetic star fields drawn in the page from the catalog, opened through
// the panel, solved in the worker and shown with the sky drawn over them.
// A 26 mm field of Orion with the built-in stars; a 260 mm (10×) field of
// Cygnus, which needs the star catalog to magnitude 8 and "up to 10×".
// Same PLAYWRIGHT/CHROME options as browser.mjs.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { ({ chromium } = await import(name)); break; } catch { /* try next */ }
}
if (!chromium) { console.log('Skipped: Playwright is not installed'); process.exit(0); }
const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const filename = path.join(root, new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!filename.startsWith(root) || !fs.existsSync(filename)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(filename)] || 'application/octet-stream' });
  fs.createReadStream(filename).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
let browser;
try {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: 'Europe/Rome' });
  await context.route('https://**', (route) => route.abort());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${server.address().port}/coelum/`);
  await page.waitForSelector('[data-action="photo"]');

  // A PNG of the sky: J2000 pointing (degrees), 35 mm-equivalent focal
  // length, the faintest magnitude drawn; stars from the chart and, with
  // `file`, from data/stars-8.bin.
  const field = (ra, dec, mm, faintest, file = false) => page.evaluate(async ({ ra, dec, mm, faintest, file }) => {
    const { catalogStars, j2000Sky, project } = await import('/js/platesolve.js');
    const { CHART_STARS } = await import('/js/stardata.js');
    const { readStars } = await import('/js/coelum.js');
    const stars = catalogStars({ chart: CHART_STARS, file: file ? readStars(await (await fetch('/data/stars-8.bin')).arrayBuffer()) : null, limit: faintest });
    const W = 1200, H = 900, RAD = Math.PI / 180, v = (a, d) => [Math.cos(d * RAD) * Math.cos(a * RAD), Math.cos(d * RAD) * Math.sin(a * RAD), Math.sin(d * RAD)];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => a.map((x) => x / Math.hypot(...a));
    const f = v(ra, dec), up = unit(v(ra, dec + 90)), left = cross(up, f);
    const cam = { W, H, cx: W / 2, cy: H / 2, f: mm / Math.hypot(36, 24) * Math.hypot(W, H), k1: 0, k2: 0, R: [...left, ...up, ...f] };
    const lin = new Float32Array(W * H), s = 1.4;
    for (const st of j2000Sky(stars)) {
      const p = project(cam, st.e);
      if (!p || p[0] < -5 || p[1] < -5 || p[0] > W + 5 || p[1] > H + 5) continue;
      const F = 60 * 10 ** (-0.4 * (st.m - faintest)) / (2 * Math.PI * s * s);
      for (let y = Math.max(0, Math.floor(p[1]) - 7); y <= Math.min(H - 1, Math.floor(p[1]) + 7); y++)
        for (let x = Math.max(0, Math.floor(p[0]) - 7); x <= Math.min(W - 1, Math.floor(p[0]) + 7); x++)
          lin[y * W + x] += F * Math.exp(-((x + 0.5 - p[0]) ** 2 + (y + 0.5 - p[1]) ** 2) / (2 * s * s));
    }
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d'), img = g.createImageData(W, H);
    let seed = 3;
    for (let i = 0; i < W * H; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const value = Math.min(255, Math.round(255 * Math.min(1, (lin[i] + 12 + 4 * seed / 2 ** 32) / 255) ** (1 / 2.2)));
      img.data.set([value, value, value, 255], 4 * i);
    }
    g.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { ra, dec, mm, faintest, file });
  const openPanel = async () => {
    if (!(await page.locator('[data-photo-open]').isVisible())) await page.evaluate(() => document.querySelector('[data-action="photo"]').click());
    await page.waitForSelector('[data-photo-open]');
  };
  const solve = async (png, name) => {
    await openPanel();
    await page.setInputFiles('[data-photo-file]', { name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForFunction(() => document.querySelector('.coelum-photo') || /No match|Only|could not|stopped/.test(document.querySelector('[data-photo-status]')?.textContent || ''), null, { timeout: 120000 });
    return (await page.locator('.coelum-photo').count()) ? page.locator('[data-photo-summary]').innerText() : null;
  };

  // Orion at 26 mm: no photo data, the built-in stars.
  await openPanel();
  assert.equal(await page.locator('[data-photo-zoom="5"]').getAttribute('aria-pressed'), 'true');
  assert.ok(await page.locator('[data-photo-zoom="10"]').isDisabled(), 'no 10× without the catalog');
  const orionPng = await field(84, 0, 26, 5.5), orion = await solve(orionPng, 'orion.png');
  assert.ok(orion, await page.locator('[data-photo-status]').textContent());
  assert.match(orion, /Centre RA 5h 3\dm, Dec [−+]0° \d\d′/);
  assert.match(orion, /lens 26 mm/);
  assert.match(orion, /No time in the photo/);
  assert.ok(await page.locator('[data-photo-panel], .coelum-panel[data-panel="photo"]').first().isHidden(), 'the panel closes');
  // Saving: the photo itself (a PNG: its own bytes, an XMP chunk added),
  // then the picture as shown (a JPEG with EXIF), both with AVM for the
  // field: the lens axis is the frame's middle, at RA 84°, Dec 0°.
  const saved = async (act) => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator(`[data-photo-act="${act}"]`).click()]);
    return { name: download.suggestedFilename(), bytes: fs.readFileSync(await download.path()) };
  };
  const value = (xmp, key) => xmp.match(new RegExp(`<avm:${key.replace('.', '\\.')}>([\\s\\S]*?)</avm:`))[1].match(/<rdf:li>[^<]*/g).map((li) => Number(li.slice(8)));
  const xmpOf = (bytes) => { const s = bytes.toString('latin1'); return s.slice(s.indexOf('<x:xmpmeta'), s.indexOf('</x:xmpmeta>')); };
  {
    const { name, bytes } = await saved('save-avm');
    assert.equal(name, 'orion-avm.png');
    const at = bytes.indexOf('iTXt') - 4, length = bytes.readUInt32BE(at);
    assert.ok(Buffer.concat([bytes.subarray(0, at), bytes.subarray(at + 12 + length)]).equals(Buffer.from(orionPng, 'base64')), 'the photo’s own bytes');
    const xmp = xmpOf(bytes), [ra, dec] = value(xmp, 'Spatial.ReferenceValue');
    assert.ok(Math.abs(ra - 84) < 0.1 && Math.abs(dec) < 0.1, `${ra} ${dec}`);
    assert.deepEqual(value(xmp, 'Spatial.ReferenceDimension'), [1200, 900]);
    const [x, y] = value(xmp, 'Spatial.ReferencePixel');
    assert.ok(Math.abs(x - 600.5) < 3 && Math.abs(y - 450.5) < 3, `${x} ${y}`);
    // Degrees per pixel at the lens axis: 1 / f.
    const scale = value(xmp, 'Spatial.Scale');
    assert.ok(scale[0] < 0 && Math.abs(-scale[0] / scale[1] - 1) < 0.01 && Math.abs(scale[1] - 180 / Math.PI / (26 / Math.hypot(36, 24) * Math.hypot(1200, 900))) < 0.01 * scale[1]);
  }
  {
    const { name, bytes } = await saved('save-shown');
    assert.equal(name, 'orion-coelum.jpg');
    assert.ok(bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes.includes(Buffer.from('Exif\0\0')));
    assert.deepEqual(value(xmpOf(bytes), 'Spatial.ReferenceDimension'), [1200, 900]);
  }
  // The layers, with the sky view's symbols: no Alt/Az grid nor horizon
  // without the photo's time and place; the grids of the sky view.
  assert.deepEqual(await page.locator('[data-photo-layer]').evaluateAll((b) => b.map((x) => x.dataset.photoLayer)), ['constellations', 'labels', 'deep', 'equatorial', 'galactic', 'matches']);
  assert.equal(await page.locator('[data-photo-layer] svg').count(), 6);
  for (const key of ['equatorial', 'galactic']) await page.locator(`[data-photo-layer="${key}"]`).click();
  assert.equal(await page.locator('[data-photo-layer="galactic"]').getAttribute('aria-pressed'), 'true');
  // Show in the sky: the view turns to the photo, the viewer closes; with
  // WebGL the photo stays pinned on the sky view, its opacity adjustable,
  // until taken away.
  const webgl = await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl')));
  await page.locator('[data-photo-act="sky"]').click();
  await page.waitForFunction(() => !document.querySelector('.coelum-photo'));
  if (webgl) {
    await page.waitForSelector('.coelum-photo-pin');
    assert.equal(await page.locator('#coelum').getAttribute('data-mode'), 'sky');
    await page.locator('.coelum-photo-pin input').fill('30');
    await page.locator('.coelum-photo-pin button').click();
    await page.waitForFunction(() => !document.querySelector('.coelum-photo-pin'));
  }

  // Cygnus at 260 mm: the catalog to magnitude 8, stored as Coelum keeps it.
  await page.evaluate(async () => {
    const data = await (await fetch('/data/stars-8.bin')).arrayBuffer();
    await (await caches.open('imks-data-stars')).put(new URL('/coelum-faint-stars.bin', location.href).href, new Response(data, { headers: { 'x-variant': '8' } }));
  });
  // Not loaded by the explorer yet (as while a large catalog is still being
  // read): the panel finds it stored, and the worker reads it from there.
  const cygnus = await field(305, 38, 260, 7.5, true);
  await openPanel();
  await page.waitForFunction(() => !document.querySelector('[data-photo-zoom="10"]').disabled, null, { timeout: 5000 });
  assert.ok(await page.locator('[data-photo-zoom="20"]').isDisabled(), 'no 20× without magnitude 10');
  // Up to 5×: no match, and the hint to solve up to 10×.
  assert.equal(await solve(cygnus, 'cygnus.png'), null);
  assert.match(await page.locator('[data-photo-status]').textContent(), /solve up to 10×/);
  await page.locator('[data-photo-zoom="10"]').click();
  const deep = await solve(cygnus, 'cygnus.png');
  assert.ok(deep, await page.locator('[data-photo-status]').textContent());
  assert.match(deep, /Centre RA 20h 2\dm, Dec \+38° \d\d′/);
  assert.match(deep, /lens 2(59|60|61) mm/);
  await page.locator('[data-photo-act="close"]').click();
  await page.waitForFunction(() => !document.querySelector('.coelum-photo'));
  assert.deepEqual(errors, []);
  console.log('coelum photo browser: ok');
} finally {
  await browser?.close();
  server.close();
}

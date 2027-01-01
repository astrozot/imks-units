// The panorama's play button: time runs evenly and the shadows with it, from
// one day to the next, until paused, dragged or sent back to now. The terrain
// is made up and no request leaves the machine. Drawn by the graphics card: in
// software each picture takes so long that the names never get their turn.
// PLAYWRIGHT and CHROME as terra-browser.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname), types = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + '/')) throw new Error('Outside repository');
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream'); res.end(await fs.readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 500 }, locale: 'en-GB', timezoneId: 'Europe/Rome', permissions: ['geolocation'], geolocation: { latitude: 45.89, longitude: 10.84, accuracy: 10 } });
  let tile = null;
  await context.route(url => url.origin !== origin, route => new URL(route.request().url()).hostname === 'tiles.mapterhorn.com' && tile ? route.fulfill({ contentType: 'image/png', body: tile, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.abort());
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(30000); page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${origin}/terra/`); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
  // Hills, as Terrarium heights, the same in every tile.
  tile = Buffer.from((await page.evaluate(() => {
    const c = document.createElement('canvas'), n = c.width = c.height = 512, g = c.getContext('2d'), d = g.createImageData(n, n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const h = 32768 + 900 + 300 * Math.sin(x * 4 * Math.PI / n) * Math.cos(y * 2 * Math.PI / n), o = (y * n + x) * 4; d.data[o] = h >> 8; d.data[o + 1] = h & 255; d.data[o + 2] = h % 1 * 256; d.data[o + 3] = 255; }
    g.putImageData(d, 0, 0); return c.toDataURL('image/png').split(',')[1];
  })), 'base64');
  await page.waitForFunction(() => !document.querySelector('#open-mountains').disabled); await page.click('#open-mountains');
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.ready === 'true' && document.querySelector('#mountain-canvas').dataset.state === 'ready');
  await page.click('#mountain-time');
  const set = minutes => page.evaluate(v => { const s = document.querySelector('#time-slider'); s.value = v; for (const type of ['input', 'change']) s.dispatchEvent(new Event(type, { bubbles: true })); }, minutes);
  const state = () => page.evaluate(() => ({ minutes: +document.querySelector('#time-slider').value, label: document.querySelector('#time-label').textContent, button: document.querySelector('#time-play').getAttribute('aria-label'), day: +document.querySelector('#time-days [aria-pressed="true"]').dataset.day }));
  const still = async () => { const a = await state(); await page.waitForTimeout(500); assert.deepEqual(await state(), a); return a; };
  await set(600); assert.equal((await still()).button, 'Play');
  // It runs, forwards only, and pauses where it is.
  await page.click('#time-play'); assert.equal((await state()).button, 'Pause');
  const seen = await page.evaluate(async () => { const all = [], s = document.querySelector('#time-slider'); while (+s.value < 680) { await new Promise(requestAnimationFrame); all.push(+s.value); } return all; });
  assert.ok(seen.length > 5 && seen.every((v, i) => !i || v >= seen[i - 1] && v - seen[i - 1] <= 7), seen.join());
  await page.click('#time-play'); const paused = await still(); assert.ok(paused.button === 'Play' && paused.minutes >= 680 && / · Sun/.test(paused.label), JSON.stringify(paused));
  // From there again, with the panel closed too, and over midnight.
  await set(1400); await page.click('#time-play'); await page.click('#mountain-time'); assert.ok(await page.isHidden('#time-panel'));
  await page.waitForFunction(() => document.querySelector('#time-days [aria-pressed="true"]').dataset.day === '1'); await page.click('#mountain-time');
  const next = await state(); assert.ok(next.button === 'Pause' && next.minutes < 1300, JSON.stringify(next));
  // Dragging takes over; Now stops it.
  await set(700); assert.equal((await still()).minutes, 700);
  await page.click('#time-play'); await page.click('#time-now'); const now = await still(); assert.ok(now.button === 'Play' && now.day === 0);
  // The last day ends it.
  await page.click('[data-day="6"]'); await set(1425); await page.click('#time-play'); await page.waitForFunction(() => document.querySelector('#time-play').getAttribute('aria-label') === 'Play'); assert.deepEqual([(await state()).minutes, (await state()).day], [1439, 6]);
  // Closing the panorama stops it.
  await set(600); await page.click('#time-play'); await page.click('#mountain-close'); assert.equal((await state()).button, 'Play');
  assert.deepEqual(errors, []);
  console.log('Terra play: runs, pauses, crosses midnight, stops at the end.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

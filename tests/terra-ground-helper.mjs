// What the Terra tests "on the ground" share: a site, a phone with a position
// that can be moved, and synthetic map sources that can fail or be slow.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fixtures, layer } from './terra-fixtures.mjs';
import { toLonLat } from '../terra/route-graph.js';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname), trail = { class: 'path', subclass: 'path' };
// In every z14 tile a path along local y = 2000, and one along x = 2000.
const fixture = fixtures(layer('transportation', [[2, [[0, 2000], [2000, 2000], [4096, 2000]], trail], [2, [[2000, 0], [2000, 2000], [2000, 4096]], trail]]));
export const at = (x, y) => toLonLat(8686 * 4096 + x, 5837 * 4096 + y);
export async function onTheGround(run, { zoom = 14, store = {} } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
      if (!file.startsWith(root + '/')) throw new Error('Invalid path');
      if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
      res.setHeader('content-type', ({ '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' })[path.extname(file)] || 'application/octet-stream');
      res.end(await fs.readFile(file));
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  try {
    const start = at(1000, 2000), context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['geolocation'], geolocation: { longitude: start[0], latitude: start[1], accuracy: 5 } });
    const net = { routed: 0, tiles: new Set(), delay: 0 }, cors = { 'Access-Control-Allow-Origin': '*' };
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin || url.protocol === 'blob:') return route.continue();
      if (url.href === 'https://tiles.openfreemap.org/planet') return route.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/planet/20260101_000000_pt/{z}/{x}/{y}.pbf'] }, headers: cors });
      if (url.hostname === 'tiles.openfreemap.org' && url.pathname.endsWith('.pbf')) { net.tiles.add(url.pathname.split('/').slice(-3).join('/').replace('.pbf', '')); return route.fulfill({ contentType: 'application/x-protobuf', body: fixture.vectorTile, headers: cors }).catch(() => {}); }
      if (url.hostname === 'tiles.mapterhorn.com') return route.fulfill({ contentType: 'image/png', body: fixture.demTile, headers: cors }).catch(() => {});
      if (url.hostname.includes('brouter')) {
        net.routed++; if (net.delay) await new Promise(resolve => setTimeout(resolve, net.delay));
        const [a, b] = url.searchParams.get('lonlats').split('|').map(p => p.split(',').map(Number));
        return route.fulfill({ json: { features: [{ geometry: { coordinates: [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + .00007], b].map(p => [...p, 700]) }, properties: { 'total-time': 600 } }] }, headers: cors }).catch(() => {});
      }
      return route.abort();
    });
    await context.addInitScript(({ camera, store }) => {
      if (localStorage.getItem('terra:camera')) return;
      for (const [key, value] of Object.entries({ camera, 'offline-tip': true, ...store })) localStorage.setItem(`terra:${key}`, JSON.stringify(value));
    }, { camera: { center: start, zoom }, store });
    const page = await context.newPage(), errors = []; page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    const ready = async () => { await page.waitForFunction(() => !document.querySelector('#open-packs').disabled); await page.evaluate(async () => { window.terraTestMap = (await import('/terra/app.js')).map; }); };
    const text = (id, pattern) => page.waitForFunction(([id, source]) => new RegExp(source).test(document.querySelector(id).textContent), [id, pattern.source]).catch(async error => { throw new Error(`${id} ${pattern}: ${await page.textContent(id)} | ${await page.textContent('#notice')} (${error.message.split('\n')[0]})`); });
    const stand = (x, y, accuracy = 5) => context.setGeolocation({ longitude: at(x, y)[0], latitude: at(x, y)[1], accuracy });
    const log = () => page.evaluate(() => JSON.parse(localStorage.getItem('terra:log') || '[]'));
    const shot = name => process.env.TERRA_GROUND_SCREENSHOT ? page.screenshot({ path: `${process.env.TERRA_GROUND_SCREENSHOT}-${name}.png` }) : null;
    await page.goto(`${origin}/terra/`); await ready();
    // (The first visit starts without the service worker: a reload has it from the start.)
    await page.waitForFunction(() => navigator.serviceWorker.controller); await page.reload(); await ready();
    await run({ page, context, net, text, stand, log, shot, ready });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.close(); }
}

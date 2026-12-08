// Decoded elevation tiles are cached (js/terrainheights.js): a repeated build
// decodes nothing and yields the identical surface; only the last builds'
// heights stay. WebKit hides caches first created in a worker, so the page opens
// them (openTerrainCaches); set WEBKIT_PLAYWRIGHT=<dir of a playwright-core
// whose WebKit is installed> to check that engine too.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const load = async dir => { try { return await import(path.join(dir, 'index.mjs')); } catch { return null; } };
let pw = null;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) try { pw = await import(name); break; } catch {}
if (!pw) throw new Error('Playwright required');
const engines = [['chromium', pw.chromium, process.env.CHROME ? { executablePath: process.env.CHROME } : {}]];
const webkit = process.env.WEBKIT_PLAYWRIGHT && await load(process.env.WEBKIT_PLAYWRIGHT);
if (webkit) engines.push(['webkit', webkit.webkit, {}]);
const root = fileURLToPath(new URL('../', import.meta.url));
const server = http.createServer(async (req, res) => { try {
  const name = path.join(root, new URL(req.url, 'http://x').pathname);
  if (!name.startsWith(root)) throw Error('Invalid path');
  if (req.url === '/') { res.end('<!doctype html>'); return; }
  const body = await fs.readFile(name); res.setHeader('content-type', name.endsWith('.js') ? 'text/javascript' : 'application/json'); res.end(body);
} catch { res.writeHead(404); res.end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
try {
  for (const [engine, type, options] of engines) {
    const browser = await type.launch(options);
    try {
      const context = await browser.newContext({ serviceWorkers: 'block' }), page = await context.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      // Four lossless tiles with different relief (Terrarium: R·256 + G + B/256 − 32768 m).
      const images = (await page.evaluate(() => [0, 1, 2, 3].map(k => {
        const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), d = g.createImageData(512, 512);
        for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const i = (y * 512 + x) * 4, v = (x * (k + 1) + y * (4 - k)) % 256; d.data[i] = 129; d.data[i + 1] = v; d.data[i + 2] = (x * 7 + y * 3) % 256; d.data[i + 3] = 255; }
        g.putImageData(d, 0, 0); return c.toDataURL('image/png');
      }))).map(url => Buffer.from(url.split(',')[1], 'base64'));
      await context.route('https://tiles.mapterhorn.com/**', r => { const [, z, x, y] = new URL(r.request().url()).pathname.split('/'); // Bytes after IEND are ignored by decoders but make each tile (and its cache key) unique.
        return r.fulfill({ contentType: 'image/png', body: Buffer.concat([images[(Number(x) + parseInt(y)) % 4], Buffer.from(`${z}/${x}/${y}`)]) }); });
      await context.route('https://planetarycomputer.microsoft.com/**', r => r.abort());
      const result = await page.evaluate(async () => {
        const { openTerrainCaches } = await import('/js/terrainheights.js');
        await openTerrainCaches();
        const build = place => new Promise((resolve, reject) => {
          const w = new Worker('/js/terrainworker.js', { type: 'module' });
          w.onerror = e => { w.terminate(); reject(Error(e.message)); };
          w.onmessage = ({ data: d }) => { if (d.type === 'error') { w.terminate(); reject(Error(d.text)); } if (d.type === 'ready') { w.terminate(); resolve(d.surface); } };
          w.postMessage({ place, options: { divisions: [32, 32, 32, 32, 32] } });
        });
        const digest = async s => { const parts = [s.profile, ...s.meshes.flatMap(m => [m.positions, m.indices, m.grid.heights])]; const bytes = new Uint8Array(parts.reduce((n, a) => n + a.byteLength, 0)); let o = 0; for (const a of parts) { bytes.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o); o += a.byteLength; } return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join(''); };
        // The page opens the heights cache only now: before the builds it would
        // itself be the workaround under test.
        const place = [46.5, 11.45, 400], first = await build(place), second = await build(place);
        const heights = await caches.open('imks-data-terrain-heights'), index = async () => (await (await heights.match('https://imks.invalid/terrain-height-builds'))?.json()) || [];
        const afterTwo = (await heights.keys()).length;
        // Far apart: no shared tiles at the finest zooms, so pruning shows.
        await build([46.2, 10.6, 400]); await build([45.9, 9.8, 400]);
        const builds = await index(), kept = new Set(builds.flat()), entries = (await heights.keys()).map(r => r.url).filter(u => !u.endsWith('terrain-height-builds'));
        return { first: first.metrics.decodedTiles, second: second.metrics.decodedTiles, same: await digest(first) === await digest(second), afterTwo, builds: builds.length, entries: entries.length, stray: entries.filter(u => !kept.has(u)).length };
      });
      assert.ok(result.first.decoded > 50, `${engine}: the first build decodes its tiles`);
      assert.equal(result.second.decoded, 0, `${engine}: a repeated build reads every tile from the heights cache`);
      assert.equal(result.second.cached, result.first.cached + result.first.decoded, `${engine}: same tiles, all cached`);
      assert.ok(result.same, `${engine}: cached heights give the identical surface`);
      assert.ok(result.afterTwo > 50, `${engine}: heights persist between builds (cache shared by page and workers)`);
      assert.equal(result.builds, 2, `${engine}: the index keeps the last two builds`);
      assert.equal(result.stray, 0, `${engine}: heights of older builds are pruned`);
      console.log(`${engine}: ${JSON.stringify(result)}`);
    } finally { await browser.close(); }
  }
  console.log('Terrain heights cache: repeated builds skip decoding, identical surfaces, pruning');
} finally { server.close(); }

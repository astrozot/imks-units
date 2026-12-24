// First visits with old copies of shared files in the browser: from its own
// cache, or from the root app's worker, whose scope covers the other apps.
// PLAYWRIGHT and CHROME as terra-browser.mjs; nothing leaves the machine.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT.');
const root = path.resolve(new URL('..', import.meta.url).pathname), types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
// A site whose terra/weather-pack.js is old (without entryFiles) until `fresh`.
async function site() {
  const it = { fresh: false, workers: true };
  const server = http.createServer(async (req, res) => {
    try {
      const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (url === '/visit.html') { res.setHeader('Content-Type', 'text/html'); return res.end('<title>visit</title>'); }
      if (!it.workers && url === '/aer/sw.js') throw new Error('none');
      let target = path.join(root, url); if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html');
      let body = await fs.readFile(target);
      if (it.next && ['/aer/sw.js', '/aer/config.js', '/files.json'].includes(url)) body = String(body).replace(/aer-v\d+/g, 'aer-v9999').replace(/("aer\/config\.js": *")\w+/, '$1ffffffffffffffff');
      if (url === '/terra/weather-pack.js' && !it.fresh) body = String(body).replace('export const entryFiles', 'const entryFiles');
      res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream'); res.setHeader('Cache-Control', 'max-age=600');
      res.end(body);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return Object.assign(it, { server, origin: `http://127.0.0.1:${server.address().port}` });
}
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] }); // intercepting requests would turn the browser's cache off
const deadline = setTimeout(() => { console.error('Too slow'); process.exit(1); }, 90000);
async function visit(name, run) {
  const s = await site(), context = await browser.newContext(), page = await context.newPage(), errors = [];
  let loads = 0;
  page.setDefaultTimeout(30000); page.on('pageerror', e => errors.push(e.message)); page.on('load', () => loads++);
  try { await run({ s, page, errors, loads: () => loads }); } catch (error) { error.message = `${name}: ${error.message}`; throw error; } finally { await context.close(); s.server.close(); }
}
const oldCopy = (page, s) => page.goto(`${s.origin}/visit.html`).then(() => page.evaluate(async () => (await fetch('/terra/weather-pack.js')).text())).then(text => assert.ok(!text.includes('export const entryFiles')));
const started = page => page.waitForFunction(() => document.querySelector('#place-name')?.textContent);
const mixed = errors => errors.filter(e => /export named/.test(e)).length;
try {
  await Promise.all([
    // An old copy in the browser's cache: the app's own worker repairs it.
    ...[true, false].map(workers => visit(workers ? 'browser cache' : 'browser cache, no worker', async ({ s, page, errors }) => {
      s.workers = workers; await oldCopy(page, s); s.fresh = true;
      await page.goto(`${s.origin}/aer/`); await started(page);
      assert.equal(mixed(errors), 1, 'the mix happened, once'); assert.equal(await page.locator('#error-box', { hasText: 'export named' }).count(), 0, 'and was not shown');
      if (workers) assert.ok(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL.endsWith('/aer/sw.js')));
    })),
    // A new version while the page is open: installed, offered, and there after a tap.
    visit('new version', async ({ s, page, errors }) => {
      s.fresh = true; await page.goto(`${s.origin}/aer/`); await started(page);
      await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/aer/sw.js')); await page.waitForTimeout(500);
      assert.ok(await page.isHidden('#update'), 'nothing to offer at first');
      s.next = true; await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForSelector('#update:not([hidden])'); await Promise.all([page.waitForEvent('load'), page.click('#update-now')]); await started(page);
      assert.equal(await page.evaluate(async () => (await import('/aer/config.js')).APP_SHELL_VERSION), 'aer-v9999'); await page.waitForTimeout(500); assert.ok(await page.isHidden('#update')); assert.deepEqual(errors, []);
    }),
    // A site that is really broken: one repair, then the error shows.
    visit('broken', async ({ s, page, loads }) => {
      await page.goto(`${s.origin}/aer/`); await page.waitForSelector('#error-box');
      assert.match(await page.textContent('#error-box'), /export named/); assert.equal(loads(), 2);
    }),
    // The root app's worker controls the first visit to another app: nothing
    // of it is kept there, and an old copy in the browser is not used.
    visit('root worker', async ({ s, page, errors }) => {
      await page.goto(`${s.origin}/visit.html`);
      await page.evaluate(async () => { const r = await navigator.serviceWorker.register('/sw.js'); while (r.active?.state !== 'activated') await new Promise(done => setTimeout(done, 50)); });
      await oldCopy(page, s); s.fresh = true;
      // The old copy is in the root app's cache now, as any file its own pages ask for.
      await page.goto(`${s.origin}/aer/`); await started(page);
      assert.equal(mixed(errors), 0, 'no mix at all');
      const kept = await page.evaluate(async () => (await (await caches.open((await caches.keys()).find(k => k.startsWith('imks-v')))).keys()).map(r => new URL(r.url).pathname).filter(p => p.startsWith('/aer/')));
      assert.deepEqual(kept, [], 'the root app keeps nothing of Aer');
    }),
  ]);
  console.log('First visits: old copies in the browser or in the root worker are repaired or not used, a real error still shows, and a new version is offered.');
} finally { clearTimeout(deadline); await browser.close(); }

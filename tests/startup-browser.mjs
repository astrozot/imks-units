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
      if (it.next && [it.next.worker, `/${it.next.config}`].includes(url)) body = String(body).replace(/^((?:export )?const (?:APP_SHELL_)?VERSION = ')[^']+/m, `$1${it.next.next}`);
      if (it.next && url === '/files.json') { const list = JSON.parse(body); list.workers[it.next.worker.slice(1)].version = it.next.next; list.files[it.next.config] = 'f'.repeat(16); body = JSON.stringify(list); }
      if (url === '/terra/weather-pack.js' && !it.fresh) body = String(body).replace('export const entryFiles', 'const entryFiles');
      res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream'); res.setHeader('Cache-Control', 'max-age=600');
      res.end(body);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return Object.assign(it, { server, origin: `http://127.0.0.1:${server.address().port}` });
}
// How each app shows it has started, and what a next version changes on the site.
const APPS = {
  aer: { ready: () => document.querySelector('#place-name')?.textContent, worker: '/aer/sw.js', config: 'aer/config.js', next: 'aer-v9999' },
  terra: { ready: () => !document.querySelector('#open-settings').disabled, worker: '/terra/sw.js', config: 'terra/config.js', next: 'terra-v9999' },
  aqua: { ready: () => !document.querySelector('#open-settings').disabled, worker: '/aqua/sw.js', config: 'aqua/config.js', next: 'aqua-v9999' },
  '': { ready: () => document.querySelector('#pages button'), worker: '/sw.js', config: 'js/shellversion.js', next: 'v9999' },
  coelum: { ready: () => document.querySelector('#update'), worker: '/sw.js', config: 'js/shellversion.js', next: 'v9999' },
};
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'] }); // intercepting requests would turn the browser's cache off
const deadline = setTimeout(() => { console.error('Too slow'); process.exit(1); }, 90000);
// ONLY=text runs the visits whose name has it.
async function visit(name, run, options = {}) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  const s = await site(), context = await browser.newContext(options), page = await context.newPage(), errors = [];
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
    ...Object.entries(APPS).map(([app, it]) => visit(`new version of ${app || 'imks'}`, async ({ s, page, errors, loads }) => {
      s.fresh = true; await page.goto(`${s.origin.replace('127.0.0.1', 'localhost')}/${app && `${app}/`}`); await page.waitForFunction(it.ready);
      await page.waitForFunction(worker => navigator.serviceWorker.controller?.scriptURL.endsWith(worker), it.worker); await page.waitForTimeout(500);
      assert.ok(await page.isHidden('#update'), 'nothing to offer at first');
      if (app === 'coelum') await page.click('.coelum-placepanel [data-action="close-panel"]'); // open on a first visit, over the offer
      s.next = it;
      // More than one look: one that overlaps the browser's own check, begun before, gets its old answer.
      await page.evaluate(() => { const look = () => document.dispatchEvent(new Event('visibilitychange')); look(); setInterval(look, 2000); });
      await page.waitForSelector('#update:not([hidden])'); assert.equal(loads(), 1, 'nothing reloads by itself');
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `update-${app || 'imks'}.png`) });
      await Promise.all([page.waitForEvent('load'), page.click('#update button')]); await page.waitForFunction(it.ready);
      assert.equal(await page.evaluate(async config => (await import(`/${config}`)).APP_SHELL_VERSION, it.config), it.next); await page.waitForTimeout(500);
      assert.ok(await page.isHidden('#update')); assert.deepEqual(errors, []);
    }, { viewport: { width: 390, height: 844 }, locale: 'de-DE' })),
    // iMKS, asked in About: up to date, then updated and said there after the restart.
    visit('about imks', async ({ s, page, errors }) => {
      s.fresh = true; await page.goto(`${s.origin.replace('127.0.0.1', 'localhost')}/`); await page.waitForFunction(() => navigator.serviceWorker.controller); await page.waitForTimeout(500);
      await page.click('#btn-about'); await page.click('#about-update'); await page.waitForSelector('#about-status.ok'); assert.match(await page.textContent('#about-status'), /^Up to date \(build \d+\)$/);
      s.next = APPS['']; await Promise.all([page.waitForEvent('load'), page.click('#about-update')]);
      await page.waitForFunction(() => document.querySelector('#about-status')?.textContent === 'Updated to build 9999'); assert.deepEqual(errors, []);
    }, { locale: 'en-GB' }),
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

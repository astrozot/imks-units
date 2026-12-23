// The finer lunar limb in the contact table (js/eventview.js,
// js/lunarlimbtiles.js): fetched by itself, kept for offline use, and never
// in the way when it cannot be had; in Coelum's scope and translated.
// PLAYWRIGHT/CHROME as browser.mjs: node tests/lunar-contacts-browser.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { ({ chromium } = await import(name)); break; } catch { /* next */ }
}
if (!chromium) throw Error('Playwright not found: set PLAYWRIGHT');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json' };
let mode = 'ok', tiles = 0;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/coelum/limb-test') return void res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Limb</title><div id="event"></div>');
  if (url.pathname.startsWith('/data/lunar-limb/')) {
    tiles++;
    if (mode === '404') return void res.writeHead(404).end('no');
    if (mode === 'silent') return; // never answers
    if (mode === 'damaged') return void res.writeHead(200).end(Buffer.alloc(30000, 7));
  }
  const file = path.join(root, decodeURIComponent(url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
let browser;
try {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.workers = [];
    const Native = Worker;
    window.Worker = class extends Native { constructor(url, o) { if (window.noWorkers) throw Error('no workers'); super(url, o); window.workers.push(String(url)); } };
  });
  await page.goto(`http://localhost:${server.address().port}/coelum/limb-test`);
  const mount = (place) => page.evaluate(async (place) => {
    window.view?.destroy();
    const { mountMap } = await import('/js/eventview.js'), { eclipseTrack } = await import('/js/astro.js');
    const t = Date.parse('2024-04-08T18:42:00Z') / 1000;
    window.view = mountMap(document.querySelector('#event'), { ...eclipseTrack(t), place }, { store: { get: () => 'map', set() {} }, utc: true, sky() {} });
    // the table is there at once, whatever the tiles do
    return { rows: document.querySelectorAll('.map-contacts tr[data-limb]').length, note: document.querySelector('.map-limb').textContent };
  }, place);
  const state = () => page.evaluate(() => ({ head: [...document.querySelectorAll('.map-contacts th')].map((x) => x.textContent), cells: [...document.querySelectorAll('.map-contacts tr[data-limb]')].map((r) => r.lastElementChild.textContent), note: document.querySelector('.map-limb').textContent }));
  const until = (pattern) => page.waitForFunction((p) => new RegExp(p).test(document.querySelector('.map-limb')?.textContent), pattern);
  const DALLAS = [32.7767, -96.797, 140];

  // the server fails: the smooth contacts stay and say so
  for (const how of ['404', 'damaged']) {
    mode = how;
    const at = await mount(DALLAS);
    assert.equal(at.rows, 4); assert.match(at.note, /^Contacts for a smooth lunar limb\. · Loading the finer/);
    await until('cannot be loaded now');
    assert.equal((await state()).head.includes('Lunar terrain'), false, how);
  }
  assert.equal(await page.evaluate(async () => (await (await caches.open('imks-data-lunar-limb-v1')).keys()).length), 0, 'nothing bad is kept');
  // tried again when the connection returns
  mode = 'ok';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until('1/32°');
  const fine = await state();
  assert.equal(fine.head.at(-1), 'Lunar terrain'); assert.match(fine.note, /^Lunar terrain: LOLA map at 1\/32° · shifts of the contacts from the smooth limb$/);
  assert.ok(fine.cells.every((c) => /^[−+]\d+\.\d s$/.test(c)), fine.cells.join());
  assert.ok((await page.evaluate(() => window.workers)).every((w) => /\/coelum\/lunarlimbworker\.js$/.test(w)), 'the worker is in the app’s scope');
  // a server that never answers does not hold the table; moving on cancels
  await page.waitForTimeout(300);
  await page.evaluate(() => caches.delete('imks-data-lunar-limb-v1'));
  mode = 'silent';
  assert.equal((await mount([31.5, -97.1, 140])).rows, 4);
  await page.waitForTimeout(500);
  mode = 'ok';
  await mount(DALLAS); await until('1/32°');
  assert.deepEqual((await state()).cells, fine.cells);
  await page.waitForTimeout(300);
  // offline, from the tiles kept
  const count = tiles; mode = '404';
  await mount(DALLAS); await until('1/32°');
  assert.deepEqual((await state()).cells, fine.cells); assert.equal(tiles, count, 'no request for tiles kept');
  // without workers, in the page
  await page.evaluate(() => { window.noWorkers = true; });
  await mount(DALLAS); await until('1/32°');
  assert.deepEqual((await state()).cells, fine.cells);
  // close to the edge the compact Moon is not enough, and it is said
  mode = 'ok';
  await page.evaluate(() => { window.noWorkers = false; });
  await mount([32.21617, -98.20269, 348]); await until('1/32°');
  assert.match((await state()).note, /So near the edge, these times can be several seconds off: choose JPL Ephemeris$/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(errors, []);
  console.log(`Lunar contacts browser checks passed: ${tiles} tile requests; Dallas ${fine.cells.join(' ')}`);
} finally { await browser?.close(); server.closeAllConnections?.(); await new Promise((r) => server.close(r)); }

// Sharing places and routes in the browser: the links made, opened in a Terra
// that has just started or is running, pasted in the search, and damaged. No
// map is needed: every other site is blocked, so legs stay unrouted.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { readLink, routeLink, placeLink } from '../terra/share.js';
const engine = process.env.TERRA_BROWSER || 'chromium';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { browserType = (await import(name))[engine]; break; } catch {} }
if (!browserType) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname), requested = [];
const server = http.createServer(async (req, res) => {
  requested.push(req.url);
  try {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + '/')) throw new Error('Invalid path');
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
    res.setHeader('content-type', ({ '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' })[path.extname(file)] || 'application/octet-stream');
    res.end(await fs.readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`, base = `${origin}/terra/`, shot = process.env.TERRA_SHARE_SCREENSHOT;
const browser = await browserType.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), ...(engine === 'chromium' ? { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] } : {}) });
try {
  // Fine pointer: links are copied (`touch`: given to the phone's share sheet).
  const visit = async (address, { touch = false, setup = {}, platform = 'Linux armv8l' } = {}) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: touch, hasTouch: touch }), outside = [];
    await context.route('**/*', route => { const url = route.request().url(); if (url.startsWith(origin) || url.startsWith('blob:')) return route.continue(); outside.push(url); return route.abort(); });
    await context.addInitScript(platform => Object.defineProperty(navigator, 'platform', { value: platform }), platform);
    await context.addInitScript(setup => {
      if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); for (const [key, value] of Object.entries(setup)) localStorage.setItem(key, value); }
      window.sent = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.sent.push(text); } } });
      Object.defineProperty(navigator, 'share', { value: async data => { window.sent.push(data); } });
    }, setup);
    const page = await context.newPage(), errors = []; page.setDefaultTimeout(20000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(address); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
    return { context, page, errors, outside, text: id => page.locator(id).textContent(), kept: () => page.evaluate(() => JSON.parse(localStorage.getItem('terra:route'))) };
  };
  const points = [[10.86, 45.87], [10.87, 45.88, 1], [10.88, 45.87]], routeURL = routeLink(base, { mode: 'bike', name: 'Giro del lago', points, loop: true }).url;
  const hut = placeLink(base, { lat: 45.87, lon: 10.86, name: 'Rifugio Prova', type: 'alpine_hut', elevation: 1234 });

  const cold = async () => {
    // A new visitor opens a link to a hut, and passes it on unchanged.
    const v = await visit(hut, { platform: 'iPhone' }), symbol = v => v.page.$$eval('#point-share use, #route-share use', all => all.map(use => use.getAttribute('href')).join());
    assert.equal(await symbol(v), '#i-share-apple,#i-share-apple');
    await v.page.waitForFunction(() => !document.querySelector('#point-sheet').hidden);
    assert.equal(await v.text('#point-title'), 'Rifugio Prova'); assert.equal(await v.text('#point-kind'), 'Alpine hut'); assert.match(await v.text('#point-rows'), /1,?234 m/);
    assert.equal(new URL(v.page.url()).hash, '', 'The address is cleaned');
    await v.page.click('#point-share'); assert.deepEqual(await v.page.evaluate(() => window.sent), [hut]); assert.match(await v.text('#notice'), /Link copied/);
    if (shot) await v.page.screenshot({ path: `${shot}-place.png` });
    // Terra is running: another link in the same page.
    await v.page.evaluate(url => { location.href = url; }, routeURL);
    await v.page.waitForFunction(() => !document.querySelector('#route-sheet').hidden);
    if (shot) await v.page.screenshot({ path: `${shot}-route-apple.png` });
    let kept = await v.kept(); assert.equal(kept.mode, 'bike'); assert.equal(kept.name, 'Giro del lago'); assert.equal(kept.loop, true); assert.deepEqual(kept.points, points);
    assert.equal(await v.page.locator('#notice button').count(), 0, 'Nothing was replaced');
    // Pasted in the search, over a route that was not saved: it can be brought back.
    const other = routeLink(base, { mode: 'hike', name: '', points: [[11, 46], [11.01, 46.01]], loop: false }).url;
    await v.page.click('#open-search'); await v.page.fill('#search-input', `Look: ${other}`);
    await v.page.waitForFunction(() => document.querySelector('#search').hidden); assert.equal((await v.kept()).points.length, 2);
    assert.ok(!v.outside.some(url => /photon/.test(url)), 'A pasted link is not looked up');
    await v.page.click('#notice button'); kept = await v.kept(); assert.equal(kept.name, 'Giro del lago'); assert.equal(kept.mode, 'bike');
    // A damaged link changes nothing.
    await v.page.evaluate(url => { location.href = url; }, routeURL.slice(0, -12));
    await v.page.waitForFunction(() => /not complete/.test(document.querySelector('#notice').textContent)); assert.deepEqual((await v.kept()).points, points);
    assert.deepEqual(v.errors, []); await v.context.close();
  };
  const running = async () => {
    // On a phone: the share sheet, with a planned route, then a track without its times.
    const v = await visit(base, { touch: true, setup: { 'imks.terra.language': 'fr', 'terra:route': JSON.stringify({ mode: 'hike', points: points.slice(0, 2), loop: false, name: '' }) } });
    await v.page.click('#open-route'); await v.page.click('#route-share');
    const [{ url, title }] = await v.page.evaluate(() => window.sent); assert.equal(title, 'Terra'); assert.equal(readLink(url).points.length, 2);
    assert.equal(await v.page.locator('#route-share use').getAttribute('href'), '#i-share-link');
    if (shot) await v.page.screenshot({ path: `${shot}-route-fr.png` });
    // The header stays on one line in every language on a narrow phone.
    for (const language of ['en', 'it', 'fr', 'de', 'es']) {
      const over = await v.page.evaluate(async language => {
        (await import('/js/i18n.js')).setLanguage(language); await new Promise(resolve => setTimeout(resolve, 200));
        const head = document.querySelector('#route-sheet .sheet-head'), title = document.querySelector('#route-title');
        return [head.scrollWidth - head.clientWidth, title.scrollWidth - title.clientWidth, title.offsetHeight > 30, ...[...document.querySelectorAll('#route-modes button')].map(b => b.scrollHeight > b.clientHeight || b.scrollWidth > b.clientWidth)];
      }, language);
      assert.ok(over.every(v => !v), `${language}: ${over}`);
    }
    await v.page.click('#route-clear'); await v.page.click('#route-clear'); assert.ok(await v.page.locator('#route-share').isHidden(), 'Nothing to share');
    assert.deepEqual(v.errors, []); await v.context.close();
    const segments = [Array.from({ length: 300 }, (_, i) => [10.86 + i * 1e-4, 45.87 + .002 * Math.sin(i / 9), 900 + i, 1.7e12 + i * 1000])];
    const w = await visit(base, { touch: true, setup: { 'terra:route': JSON.stringify({ mode: 'hike', points: [], loop: false, track: { name: 'Uscita', segments } }) } });
    await w.page.click('#open-route'); await w.page.waitForFunction(() => !document.querySelector('#route-share').hidden); await w.page.click('#route-share');
    const track = (await w.page.evaluate(() => window.sent))[0]; assert.equal(track.title, 'Uscita'); assert.deepEqual(w.errors, []); await w.context.close();
    const x = await visit(track.url); await x.page.waitForFunction(() => !document.querySelector('#route-sheet').hidden);
    const kept = await x.kept(); assert.equal(kept.track.name, 'Uscita'); assert.ok(kept.track.segments[0].length > 20 && kept.track.segments[0].every(p => !p[3])); assert.deepEqual(x.errors, []); await x.context.close();
  };
  await Promise.all([cold(), running()]);
  assert.ok(!requested.some(url => /place=|route=|track=|Prova/.test(url)), 'What is shared never reaches the server');
  console.log(`Sharing in ${engine}: places, routes, tracks, running and new Terra, search and damaged links passed.`);
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

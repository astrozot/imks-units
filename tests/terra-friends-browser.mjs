// Friends in the browser: two people, each in their own Terra, and the relay
// (workers/terra-share) run here. One sends a link and walks; the other sees it
// on the map, until the first one stops. Every other site is blocked.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { readLink } from '../terra/share.js';
import { SHARE_RELAY } from '../terra/config.js';
import { shareRelay } from './terra-fixtures.mjs';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname);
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
const origin = `http://127.0.0.1:${server.address().port}`, base = `${origin}/terra/`, shot = process.env.TERRA_FRIENDS_SCREENSHOT, positions = shareRelay();
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
const visit = async (address, { at, language = 'en', dark = false } = {}) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, colorScheme: dark ? 'dark' : 'light', ...(at ? { geolocation: { latitude: at[0], longitude: at[1], accuracy: 8 }, permissions: ['geolocation'] } : {}) });
  const asked = [];
  await context.route('**/*', async route => {
    const request = route.request(), url = request.url();
    if (url.startsWith(origin) || url.startsWith('blob:')) return route.continue();
    if (!url.startsWith(SHARE_RELAY)) return route.abort();
    asked.push(request.method());
    const response = await positions.fetch(new Request(url, { method: request.method(), headers: { ...request.headers(), origin }, body: request.postData() ?? undefined }));
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await context.addInitScript(language => {
    if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); localStorage.setItem('imks.terra.language', language); }
    window.sent = []; window.refuse = false;
    Object.defineProperty(navigator, 'share', { value: async data => { if (window.refuse) throw new DOMException('', 'AbortError'); window.sent.push(data); } });
  }, language);
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message));
  await page.goto(address); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
  return { context, page, errors, asked, text: id => page.textContent(id), stored: key => page.evaluate(key => JSON.parse(localStorage.getItem(`terra:${key}`)), key) };
};
const said = (page, id, pattern) => page.waitForFunction(([id, pattern]) => new RegExp(pattern).test(document.querySelector(id).textContent), [id, pattern]);
try {
  const anna = await visit(base, { at: [45.867241, 10.859863] }), a = anna.page;
  await a.click('#open-settings'); await a.click('#open-friends');
  assert.ok(await a.locator('#friends-seen').isHidden()); assert.ok(await a.locator('#share-chip').isHidden());
  // A name is needed; a link not sent shares nothing.
  await a.click('#share-start'); await said(a, '#notice', 'Write your name');
  await a.fill('#share-name', 'Anna'); await a.fill('#share-label', 'Climbing group'); await a.evaluate(() => { window.refuse = true; }); await a.click('#share-start');
  await a.waitForFunction(() => !document.querySelector('#share-start').disabled); assert.equal(await a.locator('#shares-list li').count(), 0); assert.deepEqual(anna.asked, []);
  await a.evaluate(() => { window.refuse = false; }); await a.click('#share-start');
  await said(a, '#shares-list', 'Climbing group.*Until .*\\d.*Sent just now'); await said(a, '#share-chip-text', 'Sharing your position');
  assert.ok(await a.evaluate(() => { const r = document.querySelector('#shares-list .log-remove').getBoundingClientRect(); return r.top >= document.querySelector('#friends-sheet .sheet-head').getBoundingClientRect().bottom && r.bottom <= innerHeight; }), 'Stop is in sight');
  const [{ url }] = await a.evaluate(() => window.sent), link = readLink(url); assert.equal(link.name, 'Anna'); assert.ok(url.startsWith(`${base}#friend=`));
  assert.equal(positions.objects.size, 1); assert.ok(positions.objects.has(link.id));
  if (shot) await a.screenshot({ path: `${shot}-share.png` });

  // Her friend opens it: she is on the map and in the list.
  const bruno = await visit(url, { dark: true }), b = bruno.page;
  assert.equal(new URL(b.url()).hash, '', 'The address is cleaned');
  await b.waitForSelector('.friend'); await said(b, '#friends-list', 'Anna.*just now.*Until .*\\d'); assert.equal(await b.textContent('.friend-dot'), 'A');
  const seen = await b.evaluate(() => { const m = document.querySelector('.friend').getBoundingClientRect(), s = document.querySelector('#friends-sheet').getBoundingClientRect(); return [m.top, m.bottom, s.top]; });
  assert.ok(seen[0] > 40 && seen[1] < seen[2], `She is above the sheet: ${seen}`);
  if (shot) await b.screenshot({ path: `${shot}-friend.png` });
  await b.click('.friend'); await said(b, '#point-title', '^Anna$'); await said(b, '#point-rows', '45\\.867.*Seen(Just now|. min ago) · ± 8 m');
  if (shot) await b.screenshot({ path: `${shot}-place.png` });
  // She walks on (sent at most every 30 s).
  await a.waitForTimeout(21000); await anna.context.setGeolocation({ latitude: 45.869, longitude: 10.861, accuracy: 6 });
  for (const until = Date.now() + 25000; anna.asked.filter(m => m === 'PUT').length < 2;) { assert.ok(Date.now() < until, 'Sent again after moving'); await a.waitForTimeout(500); }
  await b.click('#point-sheet [data-close]'); await b.click('#open-settings'); await b.click('#open-friends');
  await b.waitForFunction(() => JSON.parse(localStorage.getItem('terra:friends'))[0].last?.lat === 45.869);
  // Opened again after a reload, on both sides.
  await a.reload(); await a.waitForFunction(() => !document.querySelector('#share-chip').hidden);
  await b.reload(); await b.waitForSelector('.friend');
  // Her own link is not a friend's.
  await a.evaluate(url => { location.href = url; }, url); await said(a, '#notice', 'your own link'); assert.equal((await anna.stored('friends'))?.length ?? 0, 0);
  // Stopped: gone from the relay, and from her friend's Terra.
  await a.click('#shares-list .log-remove'); await a.waitForFunction(() => document.querySelector('#share-chip').hidden && JSON.parse(localStorage.getItem('terra:shares-ending')).length === 0);
  assert.equal(positions.objects.get(link.id).data.size, 0);
  await b.click('#open-settings'); await b.click('#open-friends'); await said(b, '#friends-list', 'No longer sharing'); await b.waitForFunction(() => !document.querySelector('.friend')); assert.equal((await bruno.stored('friends'))[0].last, null);
  // Removed, and back.
  await b.click('#friends-list .log-remove'); assert.ok(await b.locator('#friends-seen').isHidden()); await b.click('#notice button'); assert.equal((await bruno.stored('friends')).length, 1);
  // The panel fits in every language.
  for (const language of ['en', 'it', 'fr', 'de', 'es']) {
    const wide = await b.evaluate(async language => { (await import('/js/i18n.js')).setLanguage(language); await new Promise(r => setTimeout(r, 200)); const body = document.querySelector('#friends-sheet .sheet-body'); return [body.scrollWidth - body.clientWidth, document.querySelector('#share-start').textContent]; }, language);
    assert.ok(wide[0] <= 0, `${language}: ${wide}`); if (shot && language === 'it') await b.screenshot({ path: `${shot}-it.png` });
  }
  assert.deepEqual(anna.errors, []); assert.deepEqual(bruno.errors, []);
} finally { await browser.close(); server.close(); }
console.log('Terra friends in the browser: a link sent, followed on the map, moved, reloaded, stopped and removed passed.');

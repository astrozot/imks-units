// Friends in the browser: three people, each in their own Terra, and the relay
// (workers/terra-share) run here. Two friends connect with a code, then a group
// with a link; who is seen, hidden, stopped and removed; and a link of the
// earlier kind. Every other site is blocked.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { friendLink, readLink } from '../terra/share.js';
import { newShare, relay } from '../terra/friends.js';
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
const friendsPanel = async page => { await page.click('#open-settings'); await page.click('#open-friends'); };
const inSight = (page, selector) => page.evaluate(selector => { const r = document.querySelector(selector).getBoundingClientRect(), s = document.querySelector('#friends-sheet .sheet-body').getBoundingClientRect(); return r.top >= s.top && r.bottom <= innerHeight; }, selector);
try {
  const anna = await visit(base, { at: [45.867241, 10.859863] }), a = anna.page;
  await friendsPanel(a); if (shot) await a.screenshot({ path: `${shot}-empty.png` });
  // One friend: a name, and there is the code. No group in sight.
  await a.click('#friend-new'); assert.ok(await a.locator('#setup-group-label').isHidden());
  await a.click('#setup-go'); await said(a, '#notice', 'Write your name'); assert.deepEqual(anna.asked, []);
  await a.fill('#setup-name', 'Anna'); if (shot) await a.screenshot({ path: `${shot}-setup.png` });
  await a.click('#setup-go'); await a.waitForSelector('.friends-invite');
  const code = await a.textContent('.friends-invite b'); assert.match(code, /^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  await said(a, '#friends-cards', 'Waiting for your friend'); assert.doesNotMatch(await a.textContent('#friends-cards'), /group/i);
  assert.ok(await inSight(a, '.friends-invite .qr') && await inSight(a, '.friends-invite b'), 'The invitation is in sight'); assert.ok(await a.locator('#share-chip').isHidden(), 'nothing shared yet');
  if (shot) await a.screenshot({ path: `${shot}-invite.png` });
  await a.click('.friends-invite button'); const [message] = await a.evaluate(() => window.sent); assert.ok(message.text.includes(code)); assert.equal(message.url, `${base}#join=${code}`);

  // He types the code.
  const bruno = await visit(base, { at: [45.8712, 10.8651], dark: true }), b = bruno.page;
  await friendsPanel(b); await b.click('#code-open'); await b.fill('#code-text', 'nonsense!'); await b.press('#code-text', 'Enter'); await said(b, '#notice', 'not an invitation');
  await b.fill('#code-text', '0000 0000'); await b.press('#code-text', 'Enter'); await said(b, '#notice', 'no longer good');
  await b.fill('#code-text', code.toLowerCase().replace('-', ' ')); await b.press('#code-text', 'Enter'); await said(b, '#setup-title', '^Anna invites you to see each other’s position$');
  await b.fill('#setup-name', 'Bruno'); if (shot) await b.screenshot({ path: `${shot}-accept.png` });
  await b.click('#setup-go'); await said(b, '#friends-cards', 'Anna'); await said(b, '#share-chip-text', 'Sharing your position');
  // Both are on each other's map.
  await said(a, '#notice', 'Bruno has accepted'); await a.waitForSelector('.friend'); await said(a, '#friends-cards', 'Bruno(just now|. min ago).*m');
  await b.waitForFunction(() => { document.dispatchEvent(new Event('visibilitychange')); return document.querySelector('.friend'); }, null, { polling: 5000 });
  assert.equal(await b.textContent('.friend-dot'), 'A'); await said(b, '#friends-cards', 'Anna(just now|. min ago)');
  if (shot) { await a.screenshot({ path: `${shot}-pair.png` }); await b.screenshot({ path: `${shot}-pair-dark.png` }); }
  await b.click('.friends-who'); await said(b, '#point-title', '^Anna$'); await said(b, '#point-rows', '45\\.867.*Seen.* · ± 8 m'); await b.click('#point-sheet [data-close]');
  // Hidden and shown; everybody.
  await a.click('.friends-eye'); await a.waitForFunction(() => !document.querySelector('.friend')); assert.equal(await a.getAttribute('.friends-eye', 'aria-pressed'), 'false');
  await a.reload(); await a.waitForFunction(() => !document.querySelector('#share-chip').hidden); assert.equal(await a.locator('.friend').count(), 0, 'still hidden');
  await friendsPanel(a); await a.click('#friends-all'); await a.waitForSelector('.friend'); assert.ok(await a.locator('#friends-sheet').isHidden());
  // Stopped: gone at the relay at once, and from her map.
  await friendsPanel(b); await b.click('.friends-share .switch'); await b.waitForFunction(() => document.querySelector('#share-chip').hidden && JSON.parse(localStorage.getItem('terra:groups'))[0].posted === false);
  assert.equal([...positions.groups.values()][0].data.size, 4, 'the group, its invitations and two members'); assert.equal([...positions.groups.values()][0].data.values().filter(v => v.data).toArray().length, 1);
  await friendsPanel(a).catch(() => {}); await a.waitForFunction(() => { document.dispatchEvent(new Event('visibilitychange')); return !document.querySelector('.friend'); }, null, { polling: 3000 }); await said(a, '#friends-cards', 'Not sharing now');

  // A camera is refused; one that sees another QR code, then hers.
  await b.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError'); }; }); await b.click('#scan-open'); await said(b, '#notice', 'Camera access was not allowed'); assert.ok(await b.locator('#friends-scan').isHidden());
  await a.click('#friend-new'); await a.click('#setup-go'); await a.waitForSelector('.friends-invite .qr'); if (shot) await a.screenshot({ path: `${shot}-qr.png` });
  // (As it shows on her screen, not as it was drawn.)
  const drawing = `data:image/png;base64,${(await a.locator('.friends-invite .qr').screenshot()).toString('base64')}`;
  await b.evaluate(async drawing => {
    const { qrDrawing } = await import('/terra/qr.js'), canvas = document.createElement('canvas'), pen = canvas.getContext('2d'); canvas.width = 640; canvas.height = 480;
    const image = src => new Promise(done => { const i = new Image(); i.onload = () => done(i); i.src = src; });
    let picture = await image(`data:image/svg+xml,${encodeURIComponent(qrDrawing('https://example.test/').replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" '))}`); const hers = await image(drawing); window.hers = () => { picture = hers; }; window.tracks = [];
    setInterval(() => { pen.fillStyle = '#777'; pen.fillRect(0, 0, 640, 480); pen.save(); pen.translate(320, 240); pen.rotate(.2); pen.drawImage(picture, -140, -140, 280, 280); pen.restore(); }, 60);
    navigator.mediaDevices.getUserMedia = async () => { const s = canvas.captureStream(15); window.tracks.push(...s.getTracks()); return s; };
  }, drawing);
  const off = () => b.waitForFunction(() => window.tracks.length && window.tracks.every(t => t.readyState === 'ended'));
  await b.click('#scan-open'); await said(b, '#notice', 'not an invitation from Terra'); if (shot) await b.screenshot({ path: `${shot}-scan.png` });
  await b.click('#friends-sheet [data-close]'); await off(); await friendsPanel(b); assert.ok(await b.locator('#friends-main').isVisible()); // Closed: the camera is off.
  await b.click('#scan-open'); await b.evaluate(() => window.hers()); await said(b, '#setup-title', '^Anna invites you'); await off(); await b.click('#setup-cancel');
  await a.click('[data-group]:last-child .friends-out');

  // A group, by link, for three; Bruno only watches.
  await a.click('#group-new'); await a.click('#setup-go'); await said(a, '#notice', 'Give the group a name'); await a.fill('#setup-group', 'Grigna Sunday'); await a.click('#setup-go'); await said(a, '#friends-cards', 'Grigna Sunday.*Nobody else yet');
  const link = `${base}#join=${await a.textContent('[data-group]:last-child .friends-invite b')}`; assert.equal(readLink(link).kind, 'join');
  const carla = await visit(link, { at: [45.8655, 10.8702] }), c = carla.page; assert.equal(new URL(c.url()).hash, '', 'The address is cleaned');
  await said(c, '#setup-title', 'Anna invites you to the group “Grigna Sunday”'); await c.fill('#setup-name', 'Carla'); await c.click('#setup-go'); await said(c, '#friends-cards', 'Grigna Sunday.*Anna');
  await b.evaluate(url => { location.href = url; }, link); await said(b, '#setup-title', 'Grigna Sunday'); await b.selectOption('#setup-hours', 'no'); await b.click('#setup-go'); await said(b, '#friends-cards', 'Grigna Sunday.*Anna.*Carla');
  await a.waitForFunction(() => { document.dispatchEvent(new Event('visibilitychange')); return /Carla.*Bruno.*Not sharing/.test(document.querySelector('[data-group]:last-child').textContent); }, null, { polling: 3000 });
  await b.waitForFunction(() => { document.dispatchEvent(new Event('visibilitychange')); return document.querySelectorAll('.friend').length === 2; }, null, { polling: 3000 }); // Anna, in both, once.
  if (shot) { await a.screenshot({ path: `${shot}-group-invite.png` }); await b.locator('[data-group]:last-child').scrollIntoViewIfNeeded(); await b.screenshot({ path: `${shot}-group.png` }); }
  // Her own invitation; one already accepted.
  await a.evaluate(url => { location.href = url; }, link); await said(a, '#notice', 'your own invitation'); await c.evaluate(url => { location.href = url; }, link); await said(c, '#notice', 'already in');
  // The panel fits in every language.
  for (const language of ['en', 'it', 'fr', 'de', 'es']) {
    const wide = await a.evaluate(async language => { (await import('/js/i18n.js')).setLanguage(language); await new Promise(r => setTimeout(r, 200)); const body = document.querySelector('#friends-sheet .sheet-body'); return body.scrollWidth - body.clientWidth; }, language);
    assert.ok(wide <= 0, `${language}: ${wide}`); if (shot && language === 'de') await a.screenshot({ path: `${shot}-de.png` });
  }
  await a.evaluate(async () => (await import('/js/i18n.js')).setLanguage('en'));
  // Carla is removed (two taps), and told.
  if (!await a.locator('[data-key^="out-"]').count()) await a.click('[data-group]:last-child .friends-foot button');
  const out = a.locator('.friends-row:has-text("Carla") .friends-out'); await out.click(); await said(a, '#friends-cards', 'Tap again'); await out.click(); await a.waitForFunction(() => !/Carla/.test(document.querySelector('#friends-cards').textContent));
  await c.waitForFunction(() => { document.dispatchEvent(new Event('visibilitychange')); return /no longer in this group/.test(document.querySelector('#friends-cards').textContent); }, null, { polling: 3000 }); assert.equal(await c.locator('.friend').count(), 0); assert.ok(await c.locator('#share-chip').isHidden());
  // Bruno ends the friendship.
  const quit = b.locator('[data-group]:first-child [data-key^="leave-"]'); await quit.click(); await quit.click(); await b.waitForFunction(() => document.querySelectorAll('[data-group]').length === 1 && JSON.parse(localStorage.getItem('terra:groups-leaving')).length === 0);
  await a.waitForFunction(() => { document.dispatchEvent(new Event('visibilitychange')); return /Bruno.*No longer connected/.test(document.querySelector('[data-group]').textContent); }, null, { polling: 3000 });

  // A link of the earlier kind still works.
  const share = await newShare(3); await relay('https://relay.test', (url, { cache, signal, headers, ...o }) => positions.fetch(new Request(url, { ...o, headers: { Origin: 'https://astrozot.github.io', ...headers } }))).send(share, { lat: 45.87, lon: 10.86, accuracy: 9, time: Date.now() });
  await c.evaluate(url => { location.href = url; }, friendLink(base, { ...share, name: 'Dora' })); await c.waitForSelector('.friend'); await said(c, '#friends-cards', 'Dora');
  for (const { errors } of [anna, bruno, carla]) assert.deepEqual(errors, []);
} finally { await browser.close(); server.close(); }
console.log('Terra friends in the browser: a friend by code, a QR code scanned, a group by link, on the map, hidden, stopped, removed, and an earlier link passed.');

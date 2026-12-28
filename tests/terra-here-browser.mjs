// The "Where am I" panel in the browser: its three ways in, what it sends, the
// contacts, and no location. Every other site is blocked: no map tiles.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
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
const origin = `http://127.0.0.1:${server.address().port}`, base = `${origin}/terra/`, shot = process.env.TERRA_HERE_SCREENSHOT;
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
const visit = async ({ setup = {}, allowed = true, dark = false } = {}) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, colorScheme: dark ? 'dark' : 'light', ...(allowed ? { geolocation: { latitude: 45.867241, longitude: 10.859863, accuracy: 12 }, permissions: ['geolocation'] } : {}) });
  await context.route('**/*', route => { const url = route.request().url(); return url.startsWith(origin) || url.startsWith('blob:') ? route.continue() : route.abort(); });
  await context.addInitScript(setup => {
    if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); for (const [key, value] of Object.entries(setup)) localStorage.setItem(key, value); }
    window.sent = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.sent.push(text); } } });
    Object.defineProperty(navigator, 'share', { value: async data => { window.sent.push(data); } });
  }, setup);
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message));
  await page.goto(base); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
  const opened = () => page.waitForFunction(() => !document.querySelector('#here-sheet').hidden);
  const close = () => page.click('#here-sheet [data-close]'), dot = () => page.evaluate(() => { const b = document.querySelector('.me').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  const settled = async () => { let was; for (let i = 0; i < 60; i++) { const now = String(await dot()); if (now === was) return; was = now; await page.waitForTimeout(150); } throw new Error('The map keeps moving'); };
  return { context, page, errors, opened, close, dot, settled };
};
try {
  const v = await visit(), { page } = v;
  // From Options, with the location off: found, shown above the sheet.
  await page.click('#open-settings'); await page.click('#open-here'); await v.opened();
  await page.waitForFunction(() => document.querySelector('#here-place').textContent === '45.86724, 10.85986');
  await page.waitForSelector('.me'); await page.waitForTimeout(700); await v.settled();
  const top = await page.evaluate(() => document.querySelector('#here-sheet').getBoundingClientRect().top), [, y] = await v.dot();
  assert.ok(y > 50 && y < top, `The dot (${y}) is above the sheet (${top})`);
  // The next fix leaves it there.
  await v.context.setGeolocation({ latitude: 45.867251, longitude: 10.859863, accuracy: 12 }); await page.waitForFunction(() => /45\.86725/.test(document.querySelector('#here-place').textContent)); await page.waitForTimeout(700); await v.settled();
  assert.ok((await v.dot())[1] < top, 'Still above the sheet');
  await v.context.setGeolocation({ latitude: 45.867241, longitude: 10.859863, accuracy: 12 }); await page.waitForFunction(() => /45\.86724/.test(document.querySelector('#here-place').textContent));
  assert.match(await page.textContent('#here-state'), /± 12 m · just now/);
  await page.click('#here-copy'); await page.click('#here-share');
  const [copied, shared] = await page.evaluate(() => window.sent); assert.equal(copied, '45.86724, 10.85986'); assert.match(shared.text, /^I am here at \d\d:\d\d: 45\.86724, 10\.85986, \+\/-12 m\. https/);
  assert.equal(await page.getAttribute('#here-call', 'href'), 'tel:112');
  const link = () => page.getAttribute('#here-sms', 'href'); assert.match(await link(), /^sms:\?body=I%20am%20here/);
  // Contacts: a wrong number, two right ones, one unticked, one removed and back.
  await page.click('#here-add'); await page.fill('#here-name', 'Name'); await page.fill('#here-number', 'abc'); await page.click('#here-form [type=submit]');
  assert.match(await page.textContent('#notice'), /not a phone number/); assert.equal(await page.locator('#here-people li').count(), 0);
  await page.fill('#here-number', '+39 333 1234567'); await page.click('#here-form [type=submit]');
  await page.click('#here-add'); await page.fill('#here-number', '+39 0464 123456'); await page.click('#here-form [type=submit]');
  assert.match(await link(), /^sms:\+393331234567,\+390464123456\?body=/);
  await page.locator('#here-people input').first().uncheck(); assert.match(await link(), /^sms:\+390464123456\?body=/);
  await page.locator('#here-people li button').nth(1).click(); assert.match(await link(), /^sms:\?body=/);
  await page.click('#notice button'); assert.match(await link(), /^sms:\+390464123456\?/);
  await page.evaluate(() => { document.querySelector('#here-sheet .sheet-body').scrollTop = 0; });
  if (shot) await page.screenshot({ path: `${shot}-panel.png` });
  // The same contacts in Options, where they can be entered beforehand.
  await v.close(); await page.click('#open-settings'); assert.equal(await page.textContent('#sos-count'), '2');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#open-here')).backgroundColor), 'rgb(195, 54, 45)');
  await page.click('#sos-contacts summary'); await page.click('#sos-add'); assert.ok(await page.isHidden('#here-form'));
  await page.fill('#sos-name', 'Third'); await page.fill('#sos-number', '+39 02 1234567'); if (shot) await page.screenshot({ path: `${shot}-options.png` });
  await page.click('#sos-form [type=submit]'); assert.equal(await page.locator('#sos-people li').count(), 3); assert.equal(await page.locator('#here-people li').count(), 3);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('terra:sms-contacts')).length), 3);
  await page.locator('#sos-people li button').nth(2).click(); assert.equal(await page.locator('#here-people li').count(), 2);
  if (shot) await page.screenshot({ path: `${shot}-options-list.png` });
  await page.click('#open-here'); await v.opened(); assert.match(await link(), /^sms:\+390464123456\?/);
  // Tapping the dot; away from it, the place as before.
  await v.close(); await page.waitForTimeout(300); let [x, d] = await v.dot(); await page.mouse.click(x, d); await v.opened(); await v.close();
  await page.mouse.click(x - 70, d + 40); await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden); await page.click('#point-sheet [data-close]');
  // The top bar: the place when the cross is elsewhere, the panel when it is on the dot.
  if (await page.isHidden('#center-readout')) await page.evaluate(() => { const c = document.querySelector('#center'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.click('#center-readout'); await page.waitForFunction(() => !document.querySelector('#point-sheet').hidden); await page.click('#point-sheet [data-close]');
  await page.click('#locate'); await page.waitForTimeout(900); await v.settled(); await page.click('#center-readout'); await v.opened();
  // In every language nothing is wider than the phone.
  for (const language of ['it', 'fr', 'de', 'es', 'en']) {
    const over = await page.evaluate(async language => {
      (await import('/js/i18n.js')).setLanguage(language); await new Promise(resolve => setTimeout(resolve, 150));
      return [...document.querySelectorAll('#here-sheet .sheet-body, #here-sheet .actions :is(a, button)')].filter(el => el.offsetWidth && el.scrollWidth > el.clientWidth + 1).map(el => el.textContent.trim().slice(0, 40));
    }, language);
    assert.deepEqual(over, [], language);
    if (shot) await page.screenshot({ path: `${shot}-${language}.png` });
  }
  await v.close();
  // With the route sheet open a tap on the dot still adds a point.
  await page.click('#open-route'); await page.waitForTimeout(400); const before = await page.evaluate(() => JSON.parse(localStorage.getItem('terra:route') || '{"points":[]}').points.length);
  const [rx, ry] = await v.dot(), sheet = await page.evaluate(() => document.querySelector('#route-sheet').getBoundingClientRect().top);
  if (ry < sheet - 12) { await page.mouse.click(rx, ry); await page.waitForFunction(n => JSON.parse(localStorage.getItem('terra:route') || '{"points":[]}').points.length > n, before); assert.ok(await page.isHidden('#here-sheet')); }
  assert.deepEqual(v.errors, []); await v.context.close();

  // No location allowed: the last known position, and said to be so; or none.
  const old = await visit({ allowed: false, dark: true, setup: { 'terra:last-position': JSON.stringify({ lat: 46.1, lon: 11.2, accuracy: 20, time: Date.now() - 3 * 36e5 }) } });
  await old.page.click('#open-settings'); await old.page.click('#open-here'); await old.opened();
  assert.equal(await old.page.textContent('#here-place'), '46.10000, 11.20000'); assert.match(await old.page.textContent('#here-state'), /Last known position · ± 20 m · 3 h ago/);
  assert.match(await old.page.getAttribute('#here-sms', 'href'), /body=I%20was%20here/); if (shot) await old.page.screenshot({ path: `${shot}-old.png` });
  assert.deepEqual(old.errors, []); await old.context.close();
  const none = await visit({ allowed: false });
  await none.page.click('#open-settings'); await none.page.click('#open-here'); await none.opened();
  await none.page.waitForFunction(() => /denied|unavailable/.test(document.querySelector('#here-state').textContent));
  assert.equal(await none.page.getAttribute('#here-sms', 'href'), null); assert.ok(await none.page.isDisabled('#here-copy')); assert.equal(await none.page.getAttribute('#here-call', 'href'), 'tel:112');
  assert.deepEqual(none.errors, []); await none.context.close();
  console.log('Where am I in the browser: dot, top bar, Options, contacts, SMS, languages and no location passed.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }

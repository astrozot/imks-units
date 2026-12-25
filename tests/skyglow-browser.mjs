// The light pollution of the place: from the atlas by default, the sky, Tonight, by hand, offline and translation.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import {gzipSync} from 'node:zlib';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const {chromium} = await import(path.join(process.env.PLAYWRIGHT, 'index.mjs'));
const root = fileURLToPath(new URL('../', import.meta.url));
const server = http.createServer((req, res) => {
  const file = path.join(root, new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch(process.env.CHROME ? {executablePath: process.env.CHROME} : {});
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, serviceWorkers: 'block'});
  // a tile of one brightness everywhere, set by the test: ratio 5/195 (e^(0.0195 v) − 1)
  const tile = value => { const b = Buffer.alloc(360001); b[0] = Math.floor(value / 128); b[1] = value % 128; return gzipSync(b); };
  let asked = [], online = true;
  await context.route(/^https:/, r => { const url = r.request().url(), headers = {'access-control-allow-origin': '*'};
    if (!online) return r.abort();
    if (!/djlorenz/.test(url)) return r.fulfill({contentType: 'application/json', body: '[]', headers});
    asked.push(url); return r.fulfill({contentType: 'application/gzip', body: tile(/_38_23/.test(url) ? 398 : 0), headers}); });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/coelum/`);
  await page.waitForSelector('.coelum-full');
  const mount = () => page.evaluate(async () => {
    document.querySelector('#coelum').remove();
    const root = document.createElement('main'); root.id = 'coelum'; root.className = 'coelum-explorer'; document.body.append(root);
    const {mountCoelum} = await import('/js/coelumui.js');
    window.explorer = mountCoelum(root, {t: Date.parse('2027-01-07T21:00Z') / 1000, place: [45.5, 9.2, 120], label: 'Milan'}, t => new Date(t * 1000).toISOString(), {standalone: true, timeZone: () => 'Europe/Rome'});
  });
  await page.waitForTimeout(500); asked = []; // (the app's own start, at its first place)
  await mount();
  const settled = () => page.waitForTimeout(900), level = () => page.evaluate(() => explorer.airSettings.lightPollution);
  const shot = async name => { if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', `-${name}.png`)}); };
  const note = page.locator('[data-pollution-note]').first(), auto = page.locator('[data-pollution-auto]').first(), slider = page.locator('[data-atmosphere-setting="lightPollution"]').first();
  const open = async () => {
    if (!await page.locator('.coelum-layerbar').isVisible()) await page.click('[data-action="layers"]');
    const b = await page.locator('[data-toggle-layer="atmosphere"]').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up();
    await auto.waitFor(); await auto.scrollIntoViewIfNeeded();
  };
  await page.click('[data-view="sky"]'); await settled();
  assert.deepEqual([...new Set(asked)].map(u => u.split('/').at(-1)), ['binary_tile_38_23.dat.gz']);
  assert.equal(asked.length, 1, 'one tile, once');
  const city = await level();
  assert.ok(city > 7.5 && city < 8.2, `a city: ${city}`);
  await shot('city');
  await open();
  assert.ok(await auto.isChecked()); assert.ok(await slider.isDisabled()); assert.equal(Number(await slider.inputValue()), city);
  assert.match(await note.textContent(), /^Night sky at the zenith here: about 17\.\d mag\/arcsec² .*Light Pollution Atlas 2025, D\. Lorenz/);
  await shot('settings');
  // by hand, from the place's value; kept when the place changes
  await auto.click(); assert.equal(await slider.isDisabled(), false); assert.equal(await level(), city); assert.equal(await note.isVisible(), false);
  await slider.fill('2'); assert.equal(await level(), 2);
  await auto.click(); await settled(); assert.equal(await level(), city);
  await page.keyboard.press('Escape');
  // Tonight without a telescope: M33 needs a dark sky
  const tonight = async () => { await page.click('[data-action="almanac"]'); await page.click('[data-tonight-aid="binoculars"]'); await page.locator('[data-tonight-name]').first().waitFor({timeout: 60000}); if (await page.locator('[data-tonight-more]').count()) await page.click('[data-tonight-more]'); await page.waitForTimeout(500); const names = await page.locator('[data-tonight-name]').evaluateAll(list => list.map(e => e.dataset.tonightName)); await page.evaluate(() => explorer.closePanel()); return names; };
  const inCity = await tonight();
  await page.evaluate(() => explorer.setPlace({name: 'Mountain', lat: 44.2, lon: 7.1, h: 1800})); await settled();
  assert.equal(await level(), 0);
  await shot('dark');
  const inMountains = await tonight();
  assert.ok(!inCity.includes('M33') && inMountains.includes('M33'), `${inCity} | ${inMountains}`);
  // beyond the atlas, the value set applies
  await page.evaluate(() => explorer.setPlace({name: 'Longyearbyen', lat: 78.2, lon: 15.6, h: 20})); await settled(); await open();
  assert.match(await note.textContent(), /outside the atlas/); assert.equal(await slider.isDisabled(), false); assert.equal(await level(), 2);
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it', {persist: false})); await settled();
  assert.match(await note.textContent(), /fuori dall’atlante.*Vale il valore/);
  assert.doesNotMatch(await page.locator('.coelum-topic-dialog').textContent(), /Light pollution of/);
  // offline, the tile kept
  online = false; await page.reload(); await page.waitForSelector('.coelum-full'); await mount(); await settled();
  assert.equal(await level(), city, 'offline');
  // a value set before the choice existed is kept
  await page.evaluate(() => { localStorage.removeItem('imks-coelum-light-pollution'); localStorage.setItem('imks-coelum-atmosphere', JSON.stringify({lightPollution: 5})); });
  await page.reload(); await page.waitForSelector('.coelum-full'); await mount(); await settled();
  assert.equal(await level(), 5); assert.equal(await auto.isChecked(), false);
  assert.deepEqual(errors, []);
  console.log('Light pollution: atlas, sky, Tonight, by hand, outside, offline and translation passed');
} finally { await browser?.close(); server.close(); }

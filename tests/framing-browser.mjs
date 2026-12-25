// Framing: the layer, its settings, both views, dragging, zoom, saving and translation.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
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
  await context.route('https://**', r => r.fulfill({contentType: 'application/json', body: '[]'}));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/coelum/`);
  await page.waitForSelector('.coelum-full');
  await page.evaluate(async () => {
    document.querySelector('#coelum').remove();
    const root = document.createElement('main'); root.id = 'coelum'; root.className = 'coelum-explorer'; document.body.append(root);
    const {mountCoelum} = await import('/js/coelumui.js');
    window.explorer = mountCoelum(root, {t: Date.parse('2026-12-25T21:00Z') / 1000, place: [45.5, 9.2, 120], label: 'Milan'}, t => new Date(t * 1000).toISOString(), {standalone: true, timeZone: () => 'Europe/Rome'});
  });
  const layer = page.locator('.coelum-framing'), toggle = page.locator('[data-toggle-layer="framing"]'), text = layer.locator('text');
  const reach = () => layer.evaluate(e => Number(e.dataset.reach));
  const setting = key => page.locator(`[data-framing="${key}"]`);
  const hold = async () => {
    if (!await page.locator('.coelum-layerbar').isVisible()) await page.click('[data-action="layers"]');
    await toggle.scrollIntoViewIfNeeded();
    const b = await toggle.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up();
    await page.waitForSelector('[data-framing="kind"]:visible');
  };
  const settled = () => page.waitForTimeout(900);
  await page.evaluate(() => explorer.focus('M42', {fit: true}));
  await settled();
  assert.equal(await layer.isVisible(), false);
  await page.click('[data-action="layers"]');
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  assert.ok(await layer.isVisible());
  assert.equal(await text.textContent(), '25 mm · 40× · 1.25°');
  const r = await reach();
  assert.ok(r > 40 && r < 195, `a frame of a useful size (${r} px)`);
  // the circle against the scale of the view: 1.25° across
  const perDegree = await page.evaluate(async () => { const {chartRadius} = await import('/js/coelum.js'), svg = document.querySelector('.coelum-full'), [, , w, h] = svg.getAttribute('viewBox').split(' ').map(Number); return chartRadius(w, h, Number(svg.dataset.scale)) / 90; });
  assert.ok(Math.abs(2 * r / perDegree - 1.25) < 0.01, `${2 * r / perDegree}° on the chart`);
  await hold();
  await setting('kind').selectOption('camera');
  assert.equal(await setting('telescope').isVisible(), false);
  await setting('lens').fill('400');
  await setting('sensor').selectOption('APS-C');
  await setting('angle').fill('30');
  assert.equal(await page.locator('[data-framing-result]').textContent(), '400 mm · 3.37° × 2.23°');
  assert.equal(await setting('width').isVisible(), false);
  await setting('lens').fill('0');
  assert.match(await page.locator('[data-framing-result]').textContent(), /^400 mm/, 'a senseless number changes nothing');
  await setting('lens').fill('400');
  if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', '-settings.png')});
  await page.click('[data-framing-zoom]');
  assert.equal(await page.locator('.coelum-topic-dialog').isVisible(), false);
  const line = page.locator('.coelum-framing-line').first(), turned = await line.getAttribute('d');
  assert.match(turned, /^M.*L.*Z$/);
  if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT});
  // the sky moves under a frame that stays (it only turns with north)
  const before = await page.locator('.coelum-full').getAttribute('data-time'), centre = async () => (await line.boundingBox());
  const c0 = await centre();
  await page.mouse.move(195, 400); await page.mouse.down(); await page.mouse.move(240, 440, {steps: 4}); await page.mouse.up();
  await settled();
  const c1 = await centre();
  assert.ok(Math.abs(c0.x + c0.width / 2 - c1.x - c1.width / 2) < 1 && Math.abs(c0.y + c0.height / 2 - c1.y - c1.height / 2) < 1);
  assert.equal(await page.locator('.coelum-full').getAttribute('data-time'), before);
  // the same frame in the sky view, level with the horizon for a tripod
  await page.locator('[data-view="sky"]').click();
  await settled();
  assert.ok(await layer.isVisible());
  await hold();
  await setting('up').selectOption('zenith'); await setting('angle').fill('0'); await setting('lens').fill('24'); await setting('sensor').selectOption('Full frame');
  await page.click('[data-framing-zoom]');
  await settled();
  assert.match(await text.textContent(), /^24 mm · 73\.7° × 53\.1°$/);
  if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', '-sky.png')});
  // kept on this device; every label translated
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('imks-coelum-framing')).lens), 24);
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it', {persist: false}));
  await hold();
  const italian = await page.locator('.coelum-topic-dialog').textContent();
  assert.doesNotMatch(italian, /Framing|Equipment|Camera|field|focal length|Rotation|Top of|frame |Zoom to|Custom/, italian);
  await page.keyboard.press('Escape');
  await page.click('[data-action="layers"]');
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  assert.equal(await layer.isVisible(), false);
  assert.deepEqual(errors, []);
  console.log('Framing: layer, size, settings, zoom, dragging, sky view, saving and translation passed');
} finally { await browser?.close(); server.close(); }

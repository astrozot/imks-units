// The saved equipment: saving, switching in the panel and over the sky, removing, reloading and translation.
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
  await context.route(/^https:/, r => r.fulfill({contentType: 'application/json', body: '[]'}));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/coelum/`);
  await page.waitForSelector('.coelum-full');
  const mount = () => page.evaluate(async () => {
    document.querySelector('#coelum').remove();
    const root = document.createElement('main'); root.id = 'coelum'; root.className = 'coelum-explorer'; document.body.append(root);
    const {mountCoelum} = await import('/js/coelumui.js');
    window.explorer = mountCoelum(root, {t: Date.parse('2026-12-25T21:00Z') / 1000, place: [45.5, 9.2, 120], label: 'Milan'}, t => new Date(t * 1000).toISOString(), {standalone: true, timeZone: () => 'Europe/Rome'});
  });
  await mount();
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
  const box = page.locator('[data-equipment-list]'), bar = page.locator('.coelum-framing-bar'), name = bar.locator('[data-equipment="open"]');
  const piece = label => box.locator('[data-equipment="use"]', {hasText: label}), add = type => box.locator(`[data-equipment="add"][data-type="${type}"]`);
  const shot = async n => { if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', `-${n}.png`)}); };
  const save = async (type, label, fields) => {
    for (const [key, value] of Object.entries(fields)) await setting(key).fill(String(value));
    await add(type).click();
    const input = box.locator('[data-equipment-name]');
    assert.ok(await input.evaluate(e => e === document.activeElement && e.selectionEnd === e.value.length && e.value.length > 0), 'a name is offered, selected');
    if (label) await input.fill(label);
    await input.press('Enter');
    assert.equal(await piece(label).getAttribute('aria-pressed'), 'true');
  };
  await page.evaluate(() => explorer.focus('M42', {fit: true})); await settled();
  await page.click('[data-action="layers"]'); await toggle.scrollIntoViewIfNeeded(); await toggle.click();
  assert.equal(await bar.isVisible(), false, 'no bar without equipment');
  await hold();
  await save('telescope', 'C8 <main>', {telescope: 2032});
  await save('telescope', 'ED80', {telescope: 600});
  await save('eyepiece', 'Nagler 31', {eyepiece: 31, apparent: 82});
  await save('eyepiece', 'Plössl 10', {eyepiece: 10, apparent: 50});
  await save('barlow', 'Barlow 2×', {barlow: 2});
  assert.equal(await box.locator('[data-equipment="add"]').count(), 0);
  assert.equal(await page.locator('[data-framing-result]').textContent(), '10 mm · 120× · 25′');
  await shot('panel');
  // combined at a tap; the fields follow, and the Barlow comes off
  await piece('Barlow').click(); await piece('C8').click(); await piece('Nagler').click();
  assert.equal(await page.locator('[data-framing-result]').textContent(), '31 mm · 66× · 1.25°');
  assert.equal(await setting('telescope').inputValue(), '2032'); assert.equal(await setting('barlow').inputValue(), '1');
  assert.ok(await piece('Nagler').evaluate(e => e === document.activeElement), 'the focus stays');
  // cancelling saves nothing
  await setting('eyepiece').fill('17'); await add('eyepiece').click(); await box.locator('[data-equipment="cancel"]').click();
  assert.equal(await box.locator('[data-equipment="use"][data-type="eyepiece"]').count(), 2);
  await piece('Nagler').click();
  await page.keyboard.press('Escape'); await settled();
  // over the sky: the arrows, at one scale, and the name opens the panel
  await page.click('[data-framing-zoom]', {timeout: 500}).catch(() => {});
  assert.equal(await name.textContent(), 'Nagler 31');
  const scale = () => page.locator('.coelum-full').getAttribute('data-scale'), before = await scale(), wide = await reach();
  await bar.locator('[data-equipment="next"]').click(); await settled();
  assert.equal(await name.textContent(), 'Plössl 10'); assert.equal(await text.textContent(), '10 mm · 203× · 15′');
  const factor = Number(await scale()) / Number(before);
  assert.ok(Math.abs(await reach() / wide / factor - 50 / 203.2 / (82 * 31 / 2032)) < 0.01, 'a smaller field');
  await shot('bar');
  await bar.locator('[data-equipment="next"]').click(); assert.equal(await name.textContent(), 'Nagler 31');
  await bar.locator('[data-equipment="previous"]').click(); assert.equal(await name.textContent(), 'Plössl 10');
  // the bars do not cover each other
  await page.click('[data-action="layers"]'); await page.locator('[data-action="measure"]').click();
  const [a, b] = [await page.locator('.coelum-measure-bar').boundingBox(), await bar.boundingBox()];
  assert.ok(a.y + a.height <= b.y, 'below the measure'); await page.click('[data-action="measure-end"]');
  // a camera takes the same telescopes
  await name.click(); await setting('kind').waitFor(); await setting('kind').selectOption('camera');
  await piece('ED80').click(); assert.equal(await setting('lens').inputValue(), '600');
  assert.equal(await box.locator('[data-type="eyepiece"]').count(), 0);
  // removing, one at a time
  await box.locator('[data-equipment="edit"]').click(); await box.locator('[data-equipment="remove"][data-name^="C8"]').click();
  assert.equal(await box.locator('[data-equipment="remove"]').count(), 2);
  await box.locator('[data-equipment="edit"]').click(); assert.equal(await box.locator('[data-equipment="use"]').count(), 2);
  await setting('kind').selectOption('eyepiece');
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it', {persist: false})); await settled();
  const italian = await box.textContent();
  assert.match(italian, /I miei strumenti.*Telescopi.*ED80.*Oculari.*Nagler 31/s); assert.doesNotMatch(italian, /Eyepieces|Remove|Save|equipment/);
  await page.keyboard.press('Escape');
  // kept after a reload, and after the settings are reset
  await page.reload(); await page.waitForSelector('.coelum-full'); await mount(); await settled();
  assert.equal(await page.locator('[data-equipment-list] [data-equipment="use"]').count(), 4);
  await page.evaluate(() => document.querySelector('[data-action="reset-configuration"]').click()); await settled();
  assert.equal(await page.locator('[data-equipment-list] [data-equipment="use"]').count(), 4, 'reset keeps the list');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('imks-coelum-equipment')).length), 4);
  assert.deepEqual(errors, []);
  console.log('Equipment: saving, combining, switching over the sky, removing, reloading and translation passed');
} finally { await browser?.close(); server.close(); }

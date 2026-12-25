// Angular distance: objects and free points, both views, refraction, playback, the card, ending and translation.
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
  const layer = page.locator('.coelum-measure'), bar = page.locator('.coelum-measure-bar'), text = bar.locator('p'), line = layer.locator('path');
  const settled = () => page.waitForTimeout(900);
  const shot = async name => { if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', `-${name}.png`)}); };
  // where an object is drawn, with refraction in the sky view
  const spot = name => page.evaluate(async name => {
    const c = await import('/js/coelum.js'), k = await import('/js/coelumsky.js'), svg = document.querySelector('.coelum-full'), box = svg.getBoundingClientRect(), [, , w, h] = svg.getAttribute('viewBox')?.split(' ').map(Number) || [0, 0, box.width, box.height];
    const sky = document.querySelector('[data-view="sky"]').getAttribute('aria-pressed') === 'true', scale = Number(svg.dataset.scale), v = c.pointVector(c.findObject(c.skyFrame(explorer.time, explorer.place), name));
    const rotation = svg.dataset.rotation ? svg.dataset.rotation.split(',').map(Number) : c.lookAt(Number(svg.dataset.az), Number(svg.dataset.alt));
    const q = c.projectVector(sky ? c.refractVector(v, explorer.place[2], explorer.airSettings) : v, rotation, sky), r = (sky ? k.skyRadius : c.chartRadius)(box.width, box.height, scale);
    return {x: box.x + box.width / 2 + q.x * r, y: box.y + box.height / 2 + q.y * r};
  }, name);
  const tap = async p => { await page.waitForTimeout(350); await page.mouse.click(p.x, p.y); await page.waitForTimeout(80); };
  const truth = (a, b) => page.evaluate(async ([a, b]) => {
    const c = await import('/js/coelum.js'), d = await import('/js/angulardistance.js'), f = c.skyFrame(explorer.time, explorer.place), [u, v] = [a, b].map(n => c.pointVector(c.findObject(f, n)));
    return `${d.separationText(d.separation(u, v))} · PA\u00a0${d.positionAngleText(d.positionAngle(u, v, c.horizonToJ2000(f).slice(6)))}`;
  }, [a, b]);
  const start = async () => { if (!await page.locator('.coelum-layerbar').isVisible()) await page.click('[data-action="layers"]'); await page.click('[data-action="measure"]'); };
  for (const view of ['chart', 'sky']) {
    await page.click(`[data-view="${view}"]`);
    await page.evaluate(() => { explorer.focus('Bellatrix', {fit: true, field: 30}); });
    await settled();
    await page.evaluate(() => document.querySelector('[data-action="deselect"]').click());
    assert.equal(await layer.isVisible(), false); assert.equal(await bar.isVisible(), false);
    await start();
    assert.equal(await page.locator('.coelum-layerbar').isVisible(), false);
    assert.match(await text.textContent(), /^Tap the first/);
    await tap(await spot('Betelgeuse'));
    assert.match(await text.textContent(), /^Betelgeuse: tap the second/);
    await tap(await spot('Betelgeuse'));
    assert.match(await text.textContent(), /^Betelgeuse: tap the second/, 'the same object is no distance');
    const rigel = await spot('Rigel');
    await tap(rigel);
    assert.equal(await text.textContent(), `Betelgeuse – Rigel: ${await truth('Betelgeuse', 'Rigel')}`);
    assert.match(await text.textContent(), /18° 3\d′ · PA\s21\d°$/);
    assert.equal(await page.locator('.coelum-show-detail').count(), 0, 'no card opens');
    // the ring sits on the star
    const ring = await layer.locator('circle').nth(1).boundingBox();
    assert.ok(Math.hypot(ring.x + ring.width / 2 - rigel.x, ring.y + ring.height / 2 - rigel.y) < 1.5, `${view}: ring on Rigel`);
    assert.match(await line.getAttribute('d'), /^M.*L/);
    await shot(view);
    // a free point stays under the finger (refraction undone and put back)
    const free = {x: 300, y: 330};
    await tap(free);
    assert.match(await text.textContent(), /^Betelgeuse – Point: \d/);
    const dot = await layer.locator('circle').nth(1).boundingBox();
    assert.ok(Math.hypot(dot.x + dot.width / 2 - free.x, dot.y + dot.height / 2 - free.y) < 0.5, `${view}: the point where tapped`);
    // dragging moves the sky, not the ends
    const said = await text.textContent();
    await page.mouse.move(150, 500); await page.mouse.down(); await page.mouse.move(180, 530, {steps: 4}); await page.mouse.up();
    await settled();
    assert.equal(await text.textContent(), said);
    await page.keyboard.press('Escape');
    if (await bar.isVisible()) await page.click('[data-action="measure-end"]');
    assert.equal(await layer.isVisible(), false);
  }
  // from the card, and followed in time: the Moon moves among the stars
  await page.click('[data-view="chart"]');
  await page.evaluate(() => explorer.focus('Moon', {fit: true, field: 60}));
  await settled();
  await tap(await spot('Moon'));
  await page.waitForSelector('.coelum-show-detail [data-action="measure-from"]');
  await shot('card');
  await page.click('[data-action="measure-from"]');
  assert.equal(await page.locator('.coelum-show-detail').count(), 0);
  assert.match(await text.textContent(), /^Moon: tap/);
  await tap(await spot('Jupiter'));
  const now = await text.textContent();
  assert.equal(now, `Moon – Jupiter: ${await truth('Moon', 'Jupiter')}`);
  await page.evaluate(() => explorer.setTime(explorer.time + 7200));
  await settled();
  assert.notEqual(await text.textContent(), now);
  assert.equal(await text.textContent(), `Moon – Jupiter: ${await truth('Moon', 'Jupiter')}`);
  // a double tap resets the view and keeps the ends
  const kept = await text.textContent();
  await page.waitForTimeout(350);
  await page.mouse.dblclick(200, 300);
  await settled();
  assert.equal(await text.textContent(), kept);
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it', {persist: false}));
  await settled();
  assert.match(await text.textContent(), /^Luna – Giove: .* · AP\s\d+°$/);
  await page.click('[data-action="measure-end"]');
  assert.equal(await bar.isVisible(), false);
  assert.deepEqual(errors, []);
  console.log('Angular distance: objects, free points, both views, playback, card, double tap and translation passed');
} finally { await browser?.close(); server.close(); }

// The Tonight list with the saved equipment: suggestions, telescopes, the view, hints and translation.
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
  const mount = kit => page.evaluate(async kit => {
    localStorage.setItem('imks-coelum-equipment', JSON.stringify(kit));
    document.querySelector('#coelum').remove();
    const root = document.createElement('main'); root.id = 'coelum'; root.className = 'coelum-explorer'; document.body.append(root);
    const {mountCoelum} = await import('/js/coelumui.js');
    window.explorer = mountCoelum(root, {t: Date.parse('2026-12-25T21:00Z') / 1000, place: [45.5, 9.2, 120], label: 'Milan'}, t => new Date(t * 1000).toISOString(), {standalone: true, timeZone: () => 'Europe/Rome'});
  }, kit);
  const box = page.locator('[data-almanac-tonight]'), rows = page.locator('[data-tonight-name]'), setups = page.locator('[data-tonight-setup]');
  const aid = async name => { const before = await box.textContent(); await page.click(`[data-tonight-aid="${name}"]`); await page.waitForFunction(b => document.querySelector('[data-almanac-tonight]').textContent !== b, before); };
  const open = async () => { await page.click('[data-action="almanac"]'); await rows.first().waitFor({timeout: 60000}); };
  const setup = name => page.locator('.almanac-tonight-item', {has: page.locator(`[data-tonight-name="${name}"]`)}).locator('[data-tonight-setup]');
  const still = () => page.waitForTimeout(1200);
  const shot = async n => { if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', `-${n}.png`)}); };
  await mount([]); await open(); await aid('telescope');
  assert.equal(await setups.count(), 0); assert.match(await box.textContent(), /Save your telescope and eyepieces/);
  await mount([{type: 'telescope', name: 'C8', focal: 2032}, {type: 'telescope', name: 'ED80', focal: 600}, {type: 'eyepiece', name: 'Nagler 31', focal: 31, apparent: 82}, {type: 'eyepiece', name: 'Plössl 10', focal: 10, apparent: 50}, {type: 'barlow', name: 'Barlow 2×', factor: 2}, {type: 'binoculars', name: '10×50', field: 6.5}]);
  await open(); if (await page.locator('[data-tonight-aid="telescope"]').getAttribute('aria-pressed') !== 'true') await aid('telescope');
  assert.equal(await setups.count(), await rows.count(), 'one for each');
  assert.equal(await page.locator('[data-tonight-telescope="ED80"]').getAttribute('aria-pressed'), 'true');
  assert.match(await setup('Jupiter').textContent(), /Plössl 10 \+ Barlow 2×.*120× · 25′/);
  const order = await rows.evaluateAll(all => all.map(e => e.dataset.tonightName));
  await page.click('[data-tonight-telescope="C8"]');
  await page.waitForFunction(() => document.activeElement?.dataset.tonightTelescope === 'C8' && document.activeElement.getAttribute('aria-pressed') === 'true');
  const fill = focal => page.locator(`[data-tonight-telescope="${focal}"]`).evaluate(e => getComputedStyle(e).backgroundColor);
  assert.notEqual(await fill('C8'), await fill('ED80'), 'the chosen telescope stands out');
  assert.deepEqual(await rows.evaluateAll(all => all.map(e => e.dataset.tonightName)), order, 'the order stays');
  assert.match(await setup('Jupiter').textContent(), /Nagler 31 \+ Barlow 2×.*131× · 38′/);
  await page.locator('.almanac-tonight').scrollIntoViewIfNeeded(); await shot('list');
  for (const width of [320, 390, 900]) {
    await page.setViewportSize({width, height: 844});
    assert.ok(await page.locator('[data-panel="almanac"]').evaluate(e => e.scrollWidth <= e.clientWidth), `fits ${width}px`);
  }
  await page.setViewportSize({width: 390, height: 844});
  // a tap: the object, at its time, in that eyepiece, in both views
  for (const [mode, name] of [['chart', 'Jupiter'], ['chart', 'Castor'], ['sky', 'M42']]) {
    if (!await page.locator('[data-panel="almanac"]').isVisible()) { await page.evaluate(m => explorer.focus('M42', {mode: m}), mode); await still(); await open(); }
    if (!await setup(name).count() && await page.locator('[data-tonight-more]').count()) { await page.click('[data-tonight-more]'); await setup(name).first().waitFor().catch(() => {}); }
    if (!await setup(name).count()) { console.log(`(${name} is not in the list)`); continue; }
    const time = Number(await page.locator(`[data-tonight-name="${name}"]`).getAttribute('data-tonight-time')), wanted = await setup(name).textContent();
    await setup(name).click(); await still();
    assert.equal(await page.locator('[data-panel="almanac"]').isVisible(), false);
    assert.equal(await page.evaluate(() => explorer.time), time); assert.equal(await page.evaluate(() => explorer.mode), mode);
    assert.equal(await page.locator('.coelum-full').getAttribute('data-selected'), name);
    const text = await page.locator('.coelum-framing text').textContent();
    assert.ok(text && wanted.includes(text.split(' · ').slice(1).join(' · ')), `${name}: ${wanted} / ${text}`);
    const reach = Number(await page.locator('.coelum-framing').getAttribute('data-reach'));
    assert.ok(await page.locator('.coelum-framing').isVisible() && reach > 100 && reach < 195, `${name}: the frame fills the view (${reach})`);
    await shot(name);
  }
  // an aperture, added in the panel to the telescope saved without one
  await page.evaluate(() => explorer.useEquipment({kind: 'eyepiece', telescope: 2032, aperture: 0}));
  await page.locator('.coelum-framing-bar [data-equipment="open"]').click();
  const field = page.locator('[data-framing="aperture"]'), pupil = page.locator('[data-framing-pupil]');
  assert.equal(await field.inputValue(), ''); assert.equal(await pupil.isVisible(), false);
  await field.fill('203'); assert.match(await pupil.textContent(), /^Exit pupil \d\.\d mm$/); await pupil.scrollIntoViewIfNeeded(); await shot('aperture');
  await field.fill(''); await field.blur(); assert.equal(await field.inputValue(), ''); assert.equal(await pupil.isVisible(), false, 'it can be taken back');
  await field.fill('203'); await page.locator('[data-equipment="add"][data-type="telescope"]').click();
  assert.equal(await page.locator('[data-equipment-name]').inputValue(), 'C8', 'the same telescope'); await page.locator('[data-equipment-name]').press('Enter');
  assert.deepEqual(await page.evaluate(() => explorer.equipment.pieces.filter(p => p.type === 'telescope').map(p => [p.name, p.aperture ?? null])), [['ED80', null], ['C8', 203]]);
  await page.keyboard.press('Escape');
  const all = async () => { if (await page.locator('[data-tonight-more]').count()) { await page.click('[data-tonight-more]'); await page.waitForFunction(() => !document.querySelector('[data-tonight-more]')); } return rows.evaluateAll(all => all.map(e => e.dataset.tonightName)); };
  await open(); assert.match(await box.textContent(), /The list is for the aperture/); const more = await all();
  await page.click('[data-tonight-telescope="ED80"]'); await page.waitForFunction(() => /Save the aperture/.test(document.querySelector('[data-almanac-tonight]').textContent));
  const fewer = await all(); assert.ok(fewer.length < more.length && more.some(name => !fewer.includes(name)), 'more within reach of a known, larger aperture'); assert.equal(await field.inputValue(), '');
  await aid('binoculars');
  assert.match(await setups.first().textContent(), /10×50 6\.50°/); assert.equal(await page.locator('[data-tonight-telescope]').count(), 0);
  await aid('eye'); assert.equal(await setups.count(), 0);
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it', {persist: false}));
  await aid('telescope'); await still();
  assert.doesNotMatch(await page.locator('.almanac-tonight').textContent(), /Under|equipment|larger|field|highest|aperture/);
  await mount([]); await open(); await still();
  assert.doesNotMatch(await box.textContent(), /Save|Framing/);
  assert.deepEqual(errors, []);
  console.log('Tonight with my equipment: suggestions, telescopes, widths, views, hints and translation passed');
} finally { await browser?.close(); server.close(); }

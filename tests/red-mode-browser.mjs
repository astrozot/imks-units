// Red night mode: no green or blue in any pixel, page or dialog.
// ENGINE=webkit tests Safari's engine (its program in CHROME, if set).
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const engines = await import(path.join(process.env.PLAYWRIGHT, 'index.mjs'));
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
  browser = await engines[process.env.ENGINE || 'chromium'].launch(process.env.CHROME ? {executablePath: process.env.CHROME} : {});
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, serviceWorkers: 'block'});
  await context.route('https://**', r => r.fulfill({contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: '[]'}));
  await context.addInitScript(() => { if (!localStorage.getItem('imks.settings')) localStorage.setItem('imks.settings', JSON.stringify({location: {lat: 45.5, lon: 9.2, h: 120, name: 'Milan'}})); });
  const page = await context.newPage(), reader = await context.newPage(), errors = [];
  // (WebKit reports a download cut off by a reload as refused access)
  page.on('pageerror', e => { if (!/due to access control checks/.test(e.message)) errors.push(e.message); });
  const url = `http://127.0.0.1:${server.address().port}/coelum/`;
  await page.goto(url);
  await page.waitForSelector('.coelum-full');
  // the brightest red, green and blue of the screen, or of an element
  const brightest = async (name, target = page) => {
    const png = await target.screenshot();
    if (process.env.SCREENSHOTS) fs.writeFileSync(path.join(process.env.SCREENSHOTS, `red-${name}.png`), png);
    return reader.evaluate(async data => {
      const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
      const p = ctx.getImageData(0, 0, c.width, c.height).data, max = [0, 0, 0];
      for (let i = 0; i < p.length; i += 4) for (let k = 0; k < 3; k++) if (p[i + k] > max[k]) max[k] = p[i + k];
      return max;
    }, png.toString('base64'));
  };
  // (Safari's rounding leaves up to 6 of 255, 0.2% of full light)
  const allRed = async (name, target) => {
    const [r, g, b] = await brightest(name, target);
    assert.ok(g <= 6 && b <= 6, `${name}: only red (${r}, ${g}, ${b})`);
    assert.ok(r > 200, `${name}: still bright enough to read (${r})`);
  };
  assert.ok((await brightest('off'))[2] > 200, 'colours before');
  const button = page.locator('[data-action="red-mode"]');
  await page.click('[data-action="layers"]');
  assert.ok(await button.isVisible());
  await button.click();
  assert.equal(await button.getAttribute('aria-pressed'), 'true');
  await allRed('chart');
  await page.click('[data-action="configure-layers"]');
  await allRed('configuration');
  await page.click('[data-action="close-panel"]:visible');
  await page.click('[data-action="almanac"]');
  await page.waitForSelector('[data-tonight-name]');
  await allRed('almanac');
  await page.locator('[data-almanac-date]').click();
  await page.waitForSelector('[data-almanac-wheels][open]');
  await allRed('date', page.locator('[data-almanac-wheels]'));
  await allRed('date-page');
  await page.keyboard.press('Escape');
  await page.locator('.almanac-planet').nth(4).click();
  await page.waitForSelector('[data-almanac-dialog][open]');
  await allRed('planet', page.locator('[data-almanac-dialog]'));
  await page.keyboard.press('Escape');
  // kept, and there before any module has run
  await page.route('**/js/coelumapp.js', r => r.abort());
  await page.goto(url);
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('coelum-red')), 'red from the first paint');
  await page.unroute('**/js/coelumapp.js');
  await page.goto(url);
  await page.waitForSelector('.coelum-full');
  await page.evaluate(() => [...document.querySelectorAll('button')].find(b => /^Sky$/.test(b.textContent.trim())).click());
  await page.waitForFunction(() => document.querySelector('#coelum').dataset.mode === 'sky' || document.querySelector('.coelum-full').dataset.mode === 'sky');
  await allRed('sky');
  await page.click('[data-action="layers"]');
  assert.equal(await button.getAttribute('aria-pressed'), 'true');
  await button.click();
  assert.ok((await brightest('off-again'))[2] > 200, 'colours after');
  await page.goto(url);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('coelum-red')), false);
  assert.deepEqual(errors, []);
  console.log(`Red night mode (${process.env.ENGINE || 'chromium'}): chart, sky, panels, dialogs, first paint and turning off passed`);
} finally { await browser?.close(); server.close(); }

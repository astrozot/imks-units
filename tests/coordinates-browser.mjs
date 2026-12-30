import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT.');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer(async (req, res) => {
  try {
    let target = path.join(root, new URL(req.url, 'http://localhost').pathname);
    if (!target.startsWith(root + path.sep)) throw new Error('Outside root');
    if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html');
    res.setHeader('content-type', ({ '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' })[path.extname(target)] || 'application/octet-stream');
    res.end(await fs.readFile(target));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  for (const app of ['terra', 'aqua']) {
    const context = await browser.newContext();
    context.setDefaultTimeout(15000);
    const requests = [], errors = [];
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url.includes('photon.komoot.io')) requests.push(url);
      return url.startsWith(origin) || url.startsWith('blob:') ? route.continue() : route.abort();
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copiedCoordinates = text; } } });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/${app}/`);
    // Map initialization must complete before opening the shared search.
    await page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
    for (const scope of ['near', 'world']) {
      for (const online of [true, false]) {
        await context.setOffline(!online);
        for (const [query, expected] of [
          ['46.028394 11.101640', `46°01'42.2"N 11°06'05.9"E`],
          [`46°01'42.2"N 11°06'05.9"E`, `46°01'42.2"N 11°06'05.9"E`],
          ['-33.8568 151.2153', `33°51'24.5"S 151°12'55.1"E`],
          ['8FQFF57R+MQ', `45°27'51.1"N 9°11'31.0"E`],
        ]) {
          await page.click('#open-search');
          const button = page.locator('#search-scope');
          if ((await button.getAttribute('aria-pressed') === 'true') !== (scope === 'world')) await button.click();
          await page.fill('#search-input', query);
          assert.equal(await page.locator('#search-results button').count(), 1);
          await page.locator('#search-input').press('Enter');
          await page.locator('#point-copy').click();
          assert.equal(await page.evaluate(() => window.copiedCoordinates), expected, `${app}: ${scope}, online=${online}`);
        }
      }
    }
    assert.deepEqual(requests, [], 'Coordinate searches must not call the geocoder');
    // A short Plus Code asks for its town alone, in either scope, and lists namesakes.
    await context.setOffline(false);
    const town = (name, state, lon, lat) => ({ properties: { osm_type: 'N', osm_id: lon, osm_key: 'place', osm_value: 'city', name, state }, geometry: { coordinates: [lon, lat] } });
    await context.route('https://photon.komoot.io/**', route => { requests.push(route.request().url()); return route.fulfill({ json: { features: [town('Milano', 'Texas', -96.86, 30.71), town('Milano', 'Lombardy', 9.19, 45.46)] } }); });
    for (const scope of ['near', 'world']) {
      await page.click('#open-search');
      const button = page.locator('#search-scope');
      if ((await button.getAttribute('aria-pressed') === 'true') !== (scope === 'world')) await button.click();
      await page.fill('#search-input', 'F57R+MQ Milano, Lombardy, Italy');
      await page.waitForFunction(() => document.querySelectorAll('#search-results button').length === 2);
      assert.match(await page.locator('#search-results button').first().innerText(), /Milano, Lombardy/);
      await page.locator('#search-input').press('Enter');
      await page.locator('#point-copy').click();
      assert.equal(await page.evaluate(() => window.copiedCoordinates), `45°27'51.1"N 9°11'31.0"E`, `${app}: short code, ${scope}`);
    }
    assert.ok(requests.length && requests.every(url => new URL(url).searchParams.get('q') === 'Milano'), 'Only the town is looked up');
    assert.deepEqual(errors, [], app);
    await context.close();
    console.log(`${app}: decimal/DMS search and DMS clipboard passed in both scopes, online and offline.`);
  }
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }

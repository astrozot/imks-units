// "Nature here" and the rock guide in the place sheet, in Italian: species with
// photos and credits, the park, a tapped species, another place, a failure and
// another try; the rock's picture and text. Every outside service is mocked
// (LIVE=1: the real ones, for a look; SHOTS=folder saves pictures).
// CHROME=… PLAYWRIGHT=… node tests/terra-nature-browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname), live = !!process.env.LIVE;
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.webp': 'image/webp' };
const server = http.createServer(async (req, res) => {
  try {
    let target = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!target.startsWith(root + path.sep)) throw new Error('Outside root');
    if ((await fs.stat(target)).isDirectory()) target = path.join(target, 'index.html');
    res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream');
    res.end(await fs.readFile(target));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const PLACES = { cime: [46.6187, 12.3027, 'Cima Prova'], stelvio: [46.53, 10.42, 'Monte Altro'] };
const json = body => ({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const taxon = (id, name, kind, license_code = 'cc-by') => ({ count: 50 - id, taxon: { id, name: `Latinus nomen${id}`, preferred_common_name: name, iconic_taxon_name: kind, default_photo: { license_code, attribution_name: 'Anna Foto', url: `https://inaturalist-open-data.s3.amazonaws.com/photos/${id}/square.jpeg` } } });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'it-IT' });
  // (A blocked service worker is never "ready", and the app waits for it: without the API it starts at once.)
  await context.addInitScript(() => { delete Navigator.prototype.serviceWorker; globalThis.IMKS_NATURE_ONLINE = globalThis.IMKS_GEOLOGY_ONLINE = true; });
  const asked = []; let failing = false;
  const outside = /inaturalist|overpass|sinacloud|geo\.admin|geosphere|macrostrat\.org\/api|wikipedia\.org\/w\/api/;
  await context.route('**/*', route => { const url = route.request().url(); return url.startsWith(origin) || url.startsWith('blob:') || (live && outside.test(url)) ? route.continue() : route.abort(); });
  await context.route('**/weather-data/**', route => route.fulfill({ status: 404 }));
  await context.route('https://photon.komoot.io/**', route => {
    const [lat, lon, name] = /altro/i.test(new URL(route.request().url()).searchParams.get('q')) ? PLACES.stelvio : PLACES.cime;
    route.fulfill(json({ features: [{ geometry: { coordinates: [lon, lat] }, properties: { name, osm_key: 'natural', osm_value: 'peak', osm_id: 1, osm_type: 'N' } }] }));
  });
  if (!live) {
    await context.route('https://api.inaturalist.org/**', route => {
      const url = new URL(route.request().url()); asked.push(url);
      if (failing) { route.abort(); return; }
      route.fulfill(json({ results: url.searchParams.get('iconic_taxa') === 'Plantae' ? [taxon(1, 'Papavero alpino', 'Plantae'), taxon(2, 'Camedrio alpino', 'Plantae', 'cc-by-nd'), taxon(3, 'Animals', 'Plantae'), taxon(4, 'Silene', 'Plantae')] : [taxon(11, 'Gracchio alpino', 'Aves'), taxon(12, 'Marmotta', 'Mammalia'), taxon(13, 'Camoscio', 'Mammalia'), taxon(14, 'Pafia', 'Insecta')] }));
    });
    await context.route('https://inaturalist-open-data.s3.amazonaws.com/**', route => route.fulfill({ contentType: 'image/png', body: pixel }));
    await context.route('https://overpass-api.de/**', route => route.fulfill(json({ elements: [{ tags: { name: 'Parco Prova', boundary: 'national_park', wikipedia: 'it:Parco Prova' } }] })));
    await context.route('https://sinacloud.isprambiente.it/**', route => route.fulfill(json(/Geologia25k/.test(route.request().url()) ? { features: [] } : { results: [{ layerId: 14, attributes: { NOME_FORMAZIONE: 'dolomia principale', ETA_FORMAZIONE: 'norico', LEGENDA: 'Dolomie bianche.' } }] })));
    await context.route('https://it.wikipedia.org/**', route => route.fulfill(json({ query: { pages: { 1: { title: 'Dolomia Principale', extract: 'sedimenti' } } } })));
  }
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(live ? 25000 : 15000);
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.TERRA_DEBUG) page.on('console', m => console.log(m.type(), m.text()));
  const shot = name => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
  let opened = 0;
  const open = async name => {
    if (await page.locator('#point-sheet').isVisible()) await page.locator('#point-sheet [data-close]').click();
    await page.click('#open-search'); if (!opened++) await page.click('#search-scope'); // worldwide, then kept
    await page.locator('input[type="search"]:visible').fill(name);
    await page.locator(`button:visible:has-text("${name}")`).first().click();
    await page.waitForFunction(n => document.querySelector('#point-title').textContent === n, name);
  };
  await page.goto(`${origin}/terra/`); await page.waitForFunction(async () => (await import('/terra/app.js')).map);
  await open(PLACES.cime[2]);

  // --- Rock
  await page.locator('dd.rock summary').waitFor();
  assert.match(await page.locator('dd.rock summary').textContent(), /Dolomia/);
  assert.equal(await page.locator('.rock-guide *').count(), 0, 'nothing loaded before it is opened');
  await page.locator('dd.rock summary').click();
  await page.locator('.rock-guide .rock-text').nth(1).waitFor();
  assert.match(await page.locator('.rock-guide .rock-text').first().textContent(), /magnesio/, 'in Italian');
  assert.match(await page.locator('.rock-guide .rock-text').nth(1).textContent(), /Pangea/);
  await page.waitForFunction(() => document.querySelector('.rock-guide img')?.naturalWidth > 0);
  assert.match(await page.locator('.rock-guide figcaption').textContent(), /Un esempio tipico, non questo luogo.+(CC|Public domain)/);
  await page.locator('.rock-guide a[href="https://it.wikipedia.org/wiki/Dolomia_Principale"]').waitFor();
  await page.locator('.rock-guide').scrollIntoViewIfNeeded(); await shot('rock');
  await page.locator('dd.rock summary').click();

  // --- Nature
  assert.equal(asked.length, 0, 'nothing asked before it is opened');
  await page.locator('#point-nature summary').click();
  await page.locator('.species-card').first().waitFor();
  if (live) {
    console.log(await page.locator('#point-nature').innerText());
    await page.waitForTimeout(3000); await page.locator('#point-nature').evaluate(e => e.scrollIntoView()); await shot('nature');
    await page.locator('.species-card').first().click(); await page.waitForTimeout(2000); await shot('species');
    await open(PLACES.stelvio[2]); await page.locator('#point-nature summary').click(); await page.locator('.species-card').first().waitFor(); await page.waitForTimeout(9000);
    console.log('Stelvio:', await page.locator('.nature-areas').textContent());
  } else {
    assert.deepEqual(await page.locator('.nature-body h3').allTextContents(), ['Fiori e alberi visti spesso in questa stagione', 'Animali visti spesso in questa stagione']);
    assert.equal(await page.locator('.species-card').count(), 8);
    assert.equal(await page.locator('.species-card').nth(2).textContent(), 'Animals', 'names are never translated');
    assert.equal(await page.locator('.species-card img.whole').count(), 1, 'a no-derivatives photo is not cropped');
    await page.locator('.nature-areas a[href="https://it.wikipedia.org/wiki/Parco_Prova"]').waitFor();
    for (const url of asked) assert.equal(`${url.searchParams.get('lat')},${url.searchParams.get('lng')}`, '46.62,12.30', 'a rounded position');
    const card = page.locator('.species-card').first(), more = page.locator('.species-more').first();
    await card.click();
    assert.match(await more.textContent(), /Papavero alpino.*Latinus nomen1.*Altro su iNaturalist.*Anna Foto · CC BY/);
    await page.locator('.species-card').nth(1).click();
    assert.equal(await more.isVisible(), false, 'one open at a time'); assert.equal(await page.locator('.species-more:visible').count(), 1);
    await page.locator('#point-nature').evaluate(e => e.scrollIntoView()); await shot('nature');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
    // Another place starts closed and empty; a failure can be tried again.
    failing = true; await open(PLACES.stelvio[2]);
    assert.equal(await page.locator('#point-nature').evaluate(e => e.open), false); assert.equal(await page.locator('.species-card').count(), 0);
    await page.locator('#point-nature summary').click();
    await page.locator('.nature-body .hint', { hasText: 'Non disponibile al momento' }).waitFor();
    failing = false;
    await page.locator('#point-nature summary').click(); await page.waitForFunction(() => !document.querySelector('.nature-body').childElementCount);
    await page.locator('#point-nature summary').click(); await page.locator('.species-card').first().waitFor();
    // Kept: the first place again asks nothing.
    const before = asked.length; await open(PLACES.cime[2]); await page.locator('#point-nature summary').click(); await page.locator('.species-card').first().waitFor();
    assert.equal(asked.length, before);
  }
  assert.deepEqual(errors, []);
  console.log('terra-nature-browser: ok');
} finally { await browser.close(); server.close(); }

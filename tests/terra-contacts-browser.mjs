// The place panel's contacts in the browser: a hut's numbers from OpenStreetMap
// and Overture, confirming, deleting (with Undo), adding, all kept after a
// reload; its website; the links to other maps; a peak's Wikipedia link.
// Every outside service is mocked. CHROME=… PLAYWRIGHT=… node tests/terra-contacts-browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' };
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
const HUT = { lat: 45.786, lon: 10.8864, name: 'Rifugio Prova' }, PEAK = { lat: 46.4345, lon: 11.8513, name: 'Punta Penia' };
const units = ({ lat, lon }) => [Math.round((lon + 180) / 360 * 2 ** 26), Math.round((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** 26)];
const [x, y] = units(HUT), json = body => ({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  // No service worker, so the hut tiles can be mocked here.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'en-GB' });
  await context.route('**/*', route => route.request().url().startsWith(origin) || route.request().url().startsWith('blob:') ? route.continue() : route.abort());
  await context.route('**/weather-data/**', route => route.fulfill({ status: 404 }));
  await context.route('**/tiles/auto/huts/8/**', route => route.fulfill(json([{ kind: 1, ele: 1500, name: HUT.name, phone: '+39 0464 391450', x, y }])));
  await context.route('**/hut-phones.json*', route => route.fulfill(json({ huts: [[x, y, '+393331234567']] })));
  await context.route('https://photon.komoot.io/**', route => {
    const q = new URL(route.request().url()).searchParams.get('q') || '', p = /penia/i.test(q) ? PEAK : HUT;
    route.fulfill(json({ features: [{ geometry: { coordinates: [p.lon, p.lat] }, properties: { name: p.name, osm_key: p === PEAK ? 'natural' : 'tourism', osm_value: p === PEAK ? 'peak' : 'alpine_hut', osm_id: 1, osm_type: 'N' } }] }));
  });
  const asked = [];
  await context.route('https://nominatim.openstreetmap.org/**', route => {
    const url = new URL(route.request().url()); asked.push(url);
    route.fulfill(json(/penia/i.test(url.searchParams.get('q')) ? [{ category: 'natural', type: 'peak', lat: PEAK.lat, lon: PEAK.lon, name: PEAK.name, extratags: { wikidata: 'Q3925700' } }]
      : [{ category: 'tourism', type: 'alpine_hut', lat: HUT.lat, lon: HUT.lon, name: HUT.name, extratags: { website: 'www.rifugioprova.it' }, address: { postcode: '38060', city: 'Brentonico' } }]));
  });
  await context.route('https://www.wikidata.org/**', route => route.fulfill(json({ entities: { Q3925700: { sitelinks: { enwiki: { url: 'https://en.wikipedia.org/wiki/Punta_Penia' } } } } })));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.TERRA_DEBUG) page.on('console', m => console.log(m.type(), m.text()));
  const open = async name => {
    if (await page.locator('#point-sheet').isVisible()) await page.locator('#point-sheet [data-close]').click();
    await page.click('#open-search');
    await page.locator('input[type="search"]:visible').fill(name);
    await page.locator(`button:visible:has-text("${name}")`).first().click();
    await page.waitForFunction(n => document.querySelector('#point-title').textContent === n, name);
  };
  const load = async () => { await page.goto(origin + '/terra/'); await page.waitForFunction(async () => (await import('/terra/app.js')).map); };
  const numbers = () => page.$$eval('.phone', all => all.map(p => [p.querySelector('a').getAttribute('href'), p.querySelector('small').textContent, p.querySelector('.phone-ok').getAttribute('aria-pressed')].join(' ')));
  const OSM = 'tel:+390464391450 OpenStreetMap', OVERTURE = 'tel:+393331234567 Overture', MINE = 'tel:+39067654321 Your own';
  await load();
  await open(HUT.name);
  await page.waitForSelector('a.website');
  assert.deepEqual(await numbers(), [`${OSM} false`, `${OVERTURE} false`], 'numbers that differ are both shown');
  assert.equal(await page.getAttribute('a.website', 'href'), 'https://www.rifugioprova.it/');
  assert.match(await page.getAttribute('#point-google', 'href'), /search\/Rifugio%20Prova\/@45\.78[56]/);
  assert.ok(await page.locator('#point-apple').isVisible() && await page.locator('#point-wikipedia').isHidden());
  await page.locator('.phone').nth(1).locator('.phone-ok').click();
  assert.deepEqual(await numbers(), [`${OVERTURE} true`, `${OSM} false`], 'the confirmed one comes first');
  await page.locator('.phone').nth(1).getByLabel('Delete this number').click();
  assert.deepEqual(await numbers(), [`${OVERTURE} true`]);
  await page.locator('#notice button').click();
  assert.equal((await numbers()).length, 2, 'Undo');
  await page.locator('.phone').nth(1).getByLabel('Delete this number').click();
  await page.click('text=Add a number');
  await page.fill('.phone-form input', 'abc'); await page.keyboard.press('Enter');
  assert.equal(await page.locator('.phone-form').count(), 1, 'not a number: still asking');
  await page.fill('.phone-form input', '+39 06 7654321'); await page.keyboard.press('Enter');
  assert.deepEqual(await numbers(), [`${OVERTURE} true`, `${MINE} false`]);
  const box = await page.$$eval('.phones, .phone, .phone button', all => all.every(e => e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth + 1));
  assert.ok(box, 'the row fits a phone');
  // Lines of one place's numbers are closer than the rows of the panel.
  const [line, pitch] = await page.evaluate(() => { const top = s => [...document.querySelectorAll(s)].map(e => e.getBoundingClientRect().top), p = top('.phone'), dt = top('#point-rows dt'); return [p[1] - p[0], dt.at(-1) - dt.at(-2)]; });
  assert.ok(line < pitch, `numbers ${line} px apart, rows ${pitch}`);
  if (process.env.TERRA_CONTACTS_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_CONTACTS_SCREENSHOT });
  await load();
  await open(HUT.name);
  await page.waitForSelector('a.website');
  assert.deepEqual(await numbers(), [`${OVERTURE} true`, `${MINE} false`], 'remembered after a reload');
  assert.equal(asked.length, 1, 'the website too');
  await page.click('text=Restore deleted');
  assert.equal((await numbers()).length, 3);
  await open(PEAK.name);
  await page.waitForSelector('#point-wikipedia:not([hidden])');
  assert.equal(await page.getAttribute('#point-wikipedia', 'href'), 'https://en.wikipedia.org/wiki/Punta_Penia');
  assert.match(await page.getAttribute('#point-google', 'href'), /api=1&query=46\.434\d+%2C11\.851\d+$/);
  assert.equal(await page.locator('.phones').count(), 0, 'no phone row on a peak');
  if (process.env.TERRA_CONTACTS_SCREENSHOT) await page.screenshot({ path: process.env.TERRA_CONTACTS_SCREENSHOT.replace('.png', '-peak.png') });
  assert.deepEqual(errors, []);
  console.log('Terra contacts browser: both numbers, confirm, delete, undo, add, reload, website, map and Wikipedia links passed.');
} finally { await browser.close(); server.close(); }

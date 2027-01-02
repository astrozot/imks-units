// "Nature here" and the rock guide in the place sheet, in Italian: species at
// the place's altitude with photos and credits, the park, a tapped species and
// its details, another place, a failure and another try; the rock's picture,
// titled texts and map description; the geology page. Every outside service is mocked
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
const NAMES = { 1: 'Papavero alpino', 2: 'Camedrio alpino', 3: 'Animals', 4: 'Silene', 5: 'Genziana', 6: 'Sassifraga', 7: 'Vulneraria', 9: 'Palma', 11: 'Gracchio alpino', 12: 'Marmotta', 13: 'Camoscio', 14: 'Pafia' }, KINDS = { 11: 'Aves', 12: 'Mammalia', 13: 'Mammalia', 14: 'Insecta' };
const taxon = id => ({ id, name: `Latinus nomen${id}`, preferred_common_name: NAMES[id], iconic_taxon_name: KINDS[id] || 'Plantae', default_photo: { license_code: id === 2 ? 'cc-by-nd' : 'cc-by', attribution_name: 'Anna Foto', url: `https://inaturalist-open-data.s3.amazonaws.com/photos/${id}/square.jpeg` } });
// Each species seen by fewer people than the one before it; 9 grows only low, in the next tile west.
const sightings = (ids, lat, lon) => ids.flatMap((id, i) => Array.from({ length: 12 - i }, (_, who) => ({ location: `${lat},${id === 9 ? lon - .4 : lon}`, user: { id: who }, taxon: { id, rank: 'species', ancestor_ids: [id], iconic_taxon_name: KINDS[id] || 'Plantae' } })));
// Terrain: 2300 m in the tiles of the two places, 1000 m in the others.
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'it-IT' });
  // Forecasts for the maps from a pack of this test's (or none), not from the open data.
  await context.addInitScript(() => { globalThis.WEATHER_PACK = '/terra/weather-data/'; });
  // (A blocked service worker is never "ready", and the app waits for it: without the API it starts at once.)
  await context.addInitScript(() => { delete Navigator.prototype.serviceWorker; globalThis.IMKS_NATURE_ONLINE = globalThis.IMKS_GEOLOGY_ONLINE = true; });
  const asked = []; let failing = false;
  const outside = /mapterhorn|inaturalist|overpass|sinacloud|geo\.admin|geosphere|macrostrat\.org\/api|wikipedia\.org\/w\/api/;
  await context.route('**/*', route => { const url = route.request().url(); return url.startsWith(origin) || url.startsWith('blob:') || (live && outside.test(url)) ? route.continue() : route.abort(); });
  await context.route('**/weather-data/**', route => route.fulfill({ status: 404 }));
  await context.route('https://photon.komoot.io/**', route => {
    const [lat, lon, name] = /altro/i.test(new URL(route.request().url()).searchParams.get('q')) ? PLACES.stelvio : PLACES.cime;
    route.fulfill(json({ features: [{ geometry: { coordinates: [lon, lat] }, properties: { name, osm_key: 'natural', osm_value: 'peak', osm_id: 1, osm_type: 'N' } }] }));
  });
  if (!live) {
    const tile = async metres => { const page = await context.newPage(); const data = await page.evaluate(m => { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); const v = m + 32768; g.fillStyle = `rgb(${v >> 8},${v & 255},0)`; g.fillRect(0, 0, 512, 512); return c.toDataURL('image/png').split(',')[1]; }, metres); await page.close(); return Buffer.from(data, 'base64'); };
    const high = await tile(2300), low = await tile(1000);
    await context.route(/mapterhorn/, route => {
      const m = /\/(\d+)\/(\d+)\/\d+\.webp/.exec(route.request().url()); if (!m) { route.abort(); return; }
      const west = m[2] / 2 ** m[1] * 360 - 180, at = [12.3027, 10.42].some(lon => lon >= west && lon < west + 360 / 2 ** m[1]);
      route.fulfill({ contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: at ? high : low });
    });
    await context.route('https://api.inaturalist.org/**', route => {
      const url = new URL(route.request().url()); asked.push(url);
      if (failing) { route.abort(); return; }
      const get = k => url.searchParams.get(k), ids = url.pathname.split('/').pop();
      if (url.pathname.endsWith('/histogram')) route.fulfill(json({ results: { month_of_year: { 6: 20, 7: 40, 8: 25 } } }));
      else if (url.pathname.endsWith('/observations')) { const list = sightings(get('iconic_taxa') === 'Plantae' ? [9, 1, 2, 3, 4, 5, 6, 7] : [11, 12, 13, 14], +get('lat'), +get('lng')); route.fulfill(json({ total_results: list.length, results: list })); }
      else if (get('fields').includes('wikipedia_summary')) route.fulfill(json({ results: [{ ancestors: [{ rank: 'class', name: 'Magnoliopsida', preferred_common_name: 'dicotiledoni' }, { rank: 'family', name: 'Papaveraceae' }], conservation_statuses: [{ iucn: 10, authority: 'IUCN Red List' }], wikipedia_summary: 'Una <b>pianta</b> di montagna.' }] }));
      else route.fulfill(json({ results: ids.split(',').map(id => taxon(+id)) }));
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
  assert.deepEqual(await page.locator('.rock-guide .rock-title').allTextContents(), ['Dolomia', 'Periodo: Triassico']);
  assert.match(await page.locator('dd.rock').textContent(), /Dalla carta geologica.*Descrizione: Dolomie bianche/, 'the map’s own words');
  await page.waitForFunction(() => document.querySelector('.rock-guide img')?.naturalWidth > 0);
  assert.match(await page.locator('.rock-guide figcaption').textContent(), /Un esempio tipico, non questo luogo.+(CC|Public domain)/);
  await page.locator('.rock-guide a[href="https://it.wikipedia.org/wiki/Dolomia_Principale"]').waitFor();
  await page.locator('.rock-guide').scrollIntoViewIfNeeded(); await shot('rock');
  // The geology page: the rock, then the time scale with its age marked.
  await page.locator('.rock-guide button', { hasText: 'Minerali e composizione' }).click();
  const book = page.locator('#geology-page'); await book.locator('h2', { hasText: 'Dolomia' }).waitFor();
  assert.match(await book.textContent(), /Dolomite \(minerale\).*CaMg\(CO₃\)₂.*trigonale romboedrico/); assert.equal(await book.locator('.geo-body img, .geo-body svg').count(), 1, 'its picture; the shapes are linked, not drawn'); await shot('book-rock');
  // From a mineral to its shape, and back.
  await book.locator('.mineral .crystal button').first().click();
  assert.match(await book.locator('.scheme:has(.chosen)').textContent(), /Torna alla roccia.*Trigonale romboedrico.*Dolomite \(minerale\)a = 6,01.Åα = 47,1°.*a = b = 4,8.Å, c = 16.Å/); assert.ok(await book.locator('.scheme:has(.chosen) img').isVisible());
  await page.waitForFunction(() => { const all = [...document.querySelectorAll('.scheme img')]; return all.length === 15 && all.every(i => i.naturalWidth > 0); }); await shot('book-crystals');
  // Quantities in italics in the text too, and only they ("e" is a word).
  assert.equal(await book.locator('.geo-body > div > p').first().locator('i.axis').allTextContents().then(all => all.join('')), 'abcαbcβacγab'); assert.doesNotMatch(await book.locator('.geo-body').textContent(), /\*/);
  await book.locator('.scheme-back').click(); assert.equal(await book.locator('[aria-selected=true]').textContent(), 'Rocce');
  await book.locator('[role=tab]', { hasText: 'Tempo geologico' }).click();
  assert.deepEqual(await book.locator('button.here > span').allTextContents(), ['Fanerozoico', 'Mesozoico', 'Triassico', 'Triassico superiore']);
  assert.equal(await book.locator('.time-bar').count(), 5, 'the whole, then each part enlarged'); assert.equal(await book.locator('.time-mark b').count(), 5, 'the rock’s age on each');
  assert.equal(await book.locator('.time-info a').first().getAttribute('href'), 'https://it.wikipedia.org/wiki/Triassico_superiore');
  await book.locator('.time-bar button[title=Norico]').click(); assert.match(await book.locator('.time-info').textContent(), /Età: Norico.*Triassico superiore.*Dolomia Principale/);
  // The Earth then, with this place on it.
  await book.locator('.paleo-mark').waitFor(); await page.waitForFunction(() => document.querySelector('.paleo-map img').naturalWidth === 720);
  assert.match(await book.locator('.paleo').textContent(), /^Il mondo 215 milioni di anni fa.*Pangea.*Panthalassa.*Qui$/);
  assert.equal(await book.locator('.paleo button').count(), 1, 'the map alone'); assert.ok(await book.locator('.paleo-open').isVisible()); await book.locator('.paleo').scrollIntoViewIfNeeded(); await shot('book-paleo');
  assert.match(await page.locator('#credits-sheet').textContent(), /Mappe della Terra nel passato:.*Scotese.*fino a 540.*Cao et al.*ridisegnate/);
  // Over the whole screen: zoom, pan, two taps; the slider; the film; back to a period.
  const world = page.locator('.world-view'), wide = () => world.locator('.world-map').evaluate(e => [e.offsetWidth, e.offsetLeft]), pictureShown = part => page.waitForFunction(p => [...document.querySelectorAll('.world-map img')].at(-1)?.src.endsWith(p), part);
  await book.locator('button.paleo-map').click(); await pictureShown('/paleo/215.webp');
  assert.match(await world.textContent(), /215 milioni di anni fa.*Mesozoico › Triassico › Triassico superiore.*Pangea.*Qui.*latitudine nord.*CC BY 4\.0/); await page.waitForTimeout(500); await shot('world');
  assert.deepEqual(await wide(), [390, 0]);
  await world.locator('[title="Ingrandisci"]').click(); await world.locator('[title="Ingrandisci"]').click(); await pictureShown('/paleo/large/215.webp');
  const stage = await world.locator('.world-stage').boundingBox(), cx = stage.x + stage.width / 2, cy = stage.y + stage.height / 2, [w1, x1] = await wide(); assert.ok(w1 > 900);
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 60, cy, { steps: 4 }); await page.mouse.up(); assert.ok(Math.abs((await wide())[1] - x1 - 60) <= 1, 'dragged'); await shot('world-zoomed');
  await page.waitForTimeout(400); await page.mouse.dblclick(cx, cy); assert.deepEqual(await wide(), [390, 0], 'two taps: all of it');
  await page.mouse.wheel(0, -300); await page.waitForFunction(() => document.querySelector('.world-map').offsetWidth > 500); await page.mouse.wheel(0, 3000); await page.waitForFunction(() => document.querySelector('.world-map').offsetWidth === 390);
  // (Two fingers.)
  await world.locator('.world-stage').evaluate((stage, [x, y]) => { stage.setPointerCapture = () => {}; const send = (type, id, dx) => stage.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x + dx, clientY: y, bubbles: true })); send('pointerdown', 11, -40); send('pointerdown', 12, 40); send('pointermove', 11, -80); send('pointermove', 12, 80); send('pointerup', 11, -80); send('pointerup', 12, 80); }, [cx, cy]);
  assert.ok(Math.abs((await wide())[0] - 780) <= 1, 'twice as large');
  // The globe and the grid: the same colours at the same places, as computed on the flat map; the place in the middle.
  await world.locator('[title="Riduci"]').click(); await world.locator('[title="Riduci"]').click(); await world.locator('[title="Reticolo"]').click(); assert.ok(await world.locator('.world-degrees').innerText().then(s => /30° N[^]*Equatore[^]*30° S/.test(s) || /Equatore/.test(s))); await shot('world-grid');
  const wrong = await page.evaluate(async () => {
    const { createGlobe } = await import('/terra/paleo-globe.js'), { project, WIDTH, HEIGHT } = await import('/terra/paleo.js'), { unproject } = await import('/js/orthographic.js');
    const img = new Image(); img.src = '/terra/paleo/215.webp'; await img.decode();
    const flat = document.createElement('canvas'); flat.width = WIDTH; flat.height = HEIGHT; const f = flat.getContext('2d'); f.drawImage(img, 0, 0); const colors = f.getImageData(0, 0, WIDTH, HEIGHT).data;
    const globe = createGlobe(), size = 300, dpr = Math.min(3, devicePixelRatio); let bad = 0, all = 0, holes = 0;
    globe.show(img);
    for (const [lat0, lon0] of [[0, 0], [30, 175], [-90, 0], [85, -60]]) {
      globe.draw({ width: size, height: size, radius: 140, lat0, lon0 });
      const copy = document.createElement('canvas'); copy.width = copy.height = size * dpr; const c = copy.getContext('2d'); c.drawImage(globe.canvas, 0, 0); const seen = c.getImageData(0, 0, size * dpr, size * dpr).data;
      for (let y = 12; y < size; y += 7) for (let x = 12; x < size; x += 7) {
        const place = unproject({ lat0, lon0, s: 140 }, size, size, x, y), i = (Math.floor(y * dpr) * size * dpr + Math.floor(x * dpr)) * 4, r = Math.hypot(x - size / 2, y - size / 2) / 140; if (!place || r > .9) continue;
        const shade = .8 + .2 * Math.sqrt(Math.sqrt(1 - r * r)), [u, v] = project(...place), j = (Math.min(HEIGHT - 1, Math.floor(v)) * WIDTH + Math.min(WIDTH - 1, Math.floor(u))) * 4; if (seen[i + 3] < 250 || seen[i] + seen[i + 1] + seen[i + 2] < 200) holes++;
        if (colors[j + 3] < 250) continue; all++; if ([0, 1, 2].some(k => Math.abs(seen[i + k] - colors[j + k] * shade) > 30)) bad++;
      }
    }
    globe.close(); return { bad: bad / all, all, holes };
  });
  assert.ok(wrong.all > 3000 && wrong.bad < .06 && !wrong.holes, JSON.stringify(wrong));
  await world.locator('[title="Globo"]').click(); await world.locator('.world-globe').waitFor(); await page.waitForTimeout(700); await shot('world-globe');
  const spotOf = key => world.locator(key).evaluate(e => { const a = e.getBoundingClientRect(), b = document.querySelector('.world-stage').getBoundingClientRect(); return [a.left - b.left - b.width / 2, a.top - b.top - b.height / 2]; });
  const first = await spotOf('.you'); assert.ok(Math.hypot(...first) < 2, `the place in the middle: ${first}`);
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 60, cy + 20, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(100);
  const later = await spotOf('.you'); assert.ok(Math.abs(later[0] - 60) < 8 && Math.abs(later[1] - 20) < 8, `it follows the finger: ${later}`); await page.waitForTimeout(400);
  await world.locator('[title="Ingrandisci"]').click(); await page.waitForTimeout(300); await shot('world-globe-near'); await world.locator('[title="Riduci"]').click();
  await world.locator('[title="Avvia"]').click(); await world.locator('[title="Pausa"]').waitFor();
  await page.waitForFunction(() => /^(20|19)\d milioni/.test(document.querySelector('.world-when b').textContent)); await world.locator('[title="Pausa"]').click(); await shot('world-globe-film');
  const held = await world.locator('.world-when b').textContent(); await page.waitForTimeout(1200); assert.equal(await world.locator('.world-when b').textContent(), held, 'paused');
  await world.locator('input').fill('99'); assert.match(await world.textContent(), /^OggiCenozoico › Quaternario/); await world.locator('[title="Mappa precedente"]').click(); assert.match(await world.locator('.world-when b').textContent(), /^5 milioni/);
  await world.locator('.world-units button', { hasText: 'Neogene' }).click(); await world.waitFor({ state: 'detached' }); assert.match(await book.locator('.time-info').textContent(), /Periodo: Neogene/);
  // The film from the beginning, on a phone held sideways.
  await page.setViewportSize({ width: 844, height: 390 }); await book.locator('button.paleo-map').click(); await world.locator('input').fill('0'); await world.locator('[title="Avvia"]').click(); assert.match(await world.locator('.world-when b').textContent(), /^1[.]?700 milioni/);
  await world.locator('.world-globe').waitFor(); assert.equal(await world.locator('[title="Reticolo"]').getAttribute('aria-pressed'), 'true', 'both remembered');
  await page.waitForFunction(() => /^580/.test(document.querySelector('.world-when b').textContent)); await page.waitForTimeout(500); await shot('world-wide');
  assert.ok(await world.locator('.world-map span:not(.sea):visible').count() > 1, 'the continents are kept in view');
  await world.locator('[title="Mappa piana"]').click(); assert.equal(await world.locator('.world-globe').count(), 0); assert.ok((await wide())[0] > 300); await page.waitForTimeout(800); await shot('world-back');
  await page.keyboard.press('Escape'); await world.waitFor({ state: 'detached' }); assert.ok(await book.isVisible(), 'back to the page'); await page.setViewportSize({ width: 390, height: 844 });
  // The chosen part of a bar is always named, also where the bar has no room.
  await book.locator('.time-table button', { hasText: 'Ediacarano' }).click();
  assert.deepEqual(await book.locator('.time-link b').allTextContents(), ['Neoproterozoico']); assert.match(await book.locator('.paleo').textContent(), /580 milioni.*Gondwana/); assert.equal(await book.locator('.paleo-mark').count(), 0, 'not marked');
  await book.locator('button', { hasText: /^Eocene/ }).click(); assert.match(await book.locator('.time-info').textContent(), /Epoca: Eocene.*Cenozoico › Paleogene.*Bolca/);
  assert.ok(await book.evaluate(e => e.scrollWidth <= e.clientWidth)); await shot('book-time');
  await book.locator('[data-geo-close]').click(); assert.equal(await book.isVisible(), false);
  await page.locator('dd.rock summary').click();
  // Straight to the time scale: that tab is chosen, and no ring is on another.
  await page.locator('dd.rock summary').click(); await page.locator('.rock-guide button', { hasText: 'Scala' }).click(); await book.locator('.time-table').waitFor();
  assert.equal(await book.locator('[aria-selected=true]').textContent(), 'Tempo geologico'); assert.equal(await page.evaluate(() => document.activeElement.className), 'geo-body'); await shot('book-direct');
  // From a rock to all of them, to another, to what that one was.
  await book.locator('[role=tab]', { hasText: 'Rocce' }).click(); await book.locator('.scheme-back').click(); assert.match(await book.locator('h3').first().textContent(), /La roccia qui/);
  await book.locator('[data-geo-close]').click(); await page.locator('dd.rock summary').click(); await page.locator('#point-sheet [data-close]').click();
  // Without a place, from the options.
  await page.click('#open-settings'); await page.locator('#open-geology').click(); await book.locator('.rock-card').first().waitFor(); assert.equal(await book.locator('.rock-card').count(), 46); await page.waitForFunction(() => document.querySelector('.rock-card img').naturalWidth > 0); await shot('book-list');
  await book.locator('.rock-card', { hasText: 'Marmo' }).click(); assert.equal(await book.locator('h2').textContent(), 'Marmo'); await page.waitForFunction(() => document.querySelector('.rock-picture img').naturalWidth > 0); await shot('book-marble');
  await book.locator('.geo-link').first().click(); assert.equal(await book.locator('h2').textContent(), 'Calcare');
  await book.locator('[role=tab]', { hasText: 'Tempo' }).click(); assert.equal(await book.locator('.time-mark b').count(), 0, 'no rock, no age'); await book.locator('[role=tab]', { hasText: 'Cristalli' }).click(); assert.equal(await book.locator('.scheme').count(), 15);
  await book.locator('[data-geo-close]').click(); await page.locator('#settings-dialog [data-close]').click(); await open(PLACES.cime[2]);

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
    const heads = await page.locator('.nature-body h3').allTextContents();
    assert.match(heads[0], /^Fiori e alberi tra 2100 e 2500 m · in questa stagione · entro 5 km$/); assert.match(heads[1], /^Animali tra 2100/);
    assert.equal(await page.locator('.species-card').count(), 10);
    await page.locator('.species-all').click(); assert.equal(await page.locator('.species-card').count(), 11);
    assert.equal(await page.locator('.species-card', { hasText: 'Palma' }).count(), 0, 'the most seen, but down in the valley');
    assert.equal(await page.locator('.species-card').nth(2).textContent(), 'Animals', 'names are never translated');
    assert.equal(await page.locator('.species-card img.whole').count(), 1, 'a no-derivatives photo is not cropped');
    await page.locator('.nature-areas a[href="https://it.wikipedia.org/wiki/Parco_Prova"]').waitFor();
    for (const url of asked.filter(u => u.searchParams.has('lat'))) assert.equal(`${url.searchParams.get('lat')},${url.searchParams.get('lng')}`, '46.62,12.30', 'a rounded position');
    const card = page.locator('.species-card').first(), more = page.locator('.species-more').first();
    await card.click();
    assert.match(await more.textContent(), /Papavero alpino.*Latinus nomen1.*Altro su iNaturalist.*Anna Foto · CC BY/);
    await more.locator('.months').waitFor();
    assert.match(await more.textContent(), /Una pianta di montagna\..*2300 m.*11 persone.*Dicotiledoni \(Magnoliopsida\).*Papaveraceae.*giu – ago/);
    await shot('species'); await page.locator('.species-card').nth(1).click();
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

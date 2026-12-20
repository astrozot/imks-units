// Terrain magnifier integration: restored offline terrain and real pointer gestures.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean))
  try { browserType = (await import(name))[process.env.TERRAIN_BROWSER || 'chromium']; break; } catch {}
if (!browserType) throw new Error('Playwright required');
const root = fileURLToPath(new URL('../', import.meta.url));
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/data/terrain-names/')) {
    res.end(JSON.stringify({ version: 2, tileDegrees: 10, tiles: {} })); return;
  }
  if (url.pathname === '/') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><body style="margin:0;background:#15202a">'); return; }
  const name = path.resolve(root, '.' + url.pathname.replace(/\/$/, '/index.html'));
  if (!name.startsWith(root) || !fs.existsSync(name)) { res.writeHead(404); res.end(); return; }
  res.setHeader('content-type', name.endsWith('.css') ? 'text/css' : name.endsWith('.js') ? 'text/javascript' : name.endsWith('.json') ? 'application/json' : 'application/octet-stream');
  fs.createReadStream(name).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await browserType.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: process.env.TERRAIN_MOBILE ? { width: 390, height: 844 } : { width: 900, height: 600 }, hasTouch: true });
  await context.route('https://**', route => route.abort());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.addStyleTag({ url: '/styles.css' });
  await page.evaluate(async () => {
    const { makeRing, meshHorizon, TERRAIN_SURFACE_VERSION } = await import('/js/terrainmesh.js');
    const { terrainKey, restoreTerrain, terrainAppearance } = await import('/js/skyterrain.js');
    const place = [0,0,0], mesh = makeRing({ place: [0,0,2], sample: (lat,lon) => Math.max(0, 900 - Math.abs(lat * 111195 - 2000) * .5), extent: 10000, divisions: 128, zoom: 14, gridSize: 128 });
    const surface = { version: TERRAIN_SURFACE_VERSION, place, eye: 2, meshes: Array(5).fill(mesh), metrics: { nearField: 2 }, profile: meshHorizon([mesh]) };
    await restoreTerrain(place);
    await new Promise((resolve,reject) => {
      const request = indexedDB.open('imks-terrain-surfaces-v2',2);
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction('surfaces','readwrite');
        tx.objectStore('surfaces').put({ key: terrainKey(place), time: Date.now(), surface });
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error);
      };
    });
    localStorage.setItem('imks-coelum-horizon','terrain');
    localStorage.setItem('imks-coelum-mode','sky');
    terrainAppearance({ style:'natural', shadows:false, peakNames:false });
    const host = document.createElement('div'); host.className = 'coelum-explorer';
    document.body.replaceChildren(host);
    const { mountCoelum } = await import('/js/coelumui.js');
    window.terrainExplorer = mountCoelum(host, { t: Date.parse('2026-06-21T12:00Z')/1000, place, label:'Test terrain' }, String,
      { standalone:true, onPlace: place => { window.movedObserver = place; } });
  });
  await page.waitForFunction(() => document.querySelector('.coelum-canvas').dataset.terrainSurface === 'true');
  const svg = page.locator('.coelum-full'), lens = page.locator('.coelum-terrain-lens');
  const share = page.locator('.coelum-terrain-share');
  const move = page.locator('.coelum-terrain-move');
  const iconPixels = (selector = '.coelum-terrain-share') => lens.evaluate((canvas, selector) => {
    const button = document.querySelector(selector);
    const ratio = canvas.width / canvas.getBoundingClientRect().width;
    const x = parseFloat(button.style.left) / 100 * canvas.width + 12 * ratio;
    const y = parseFloat(button.style.top) / 100 * canvas.height + 4 * ratio;
    const { data } = canvas.getContext('2d').getImageData(Math.round(x), Math.round(y), Math.round(20 * ratio), Math.round(28 * ratio));
    let white = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 220 && data[i+1] > 220 && data[i+2] > 220 && data[i+3] > 220) white++;
    return white;
  }, selector);
  await page.evaluate(() => { window.copiedCoordinates = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.copiedCoordinates.push(text); } } }); });
  const box = await svg.boundingBox();
  // Terrain fills the bottom of the default view.
  const p = { x: box.x + box.width/2, y: box.y + box.height*.8 };
  const view = await svg.getAttribute('data-az');
  await page.mouse.move(p.x,p.y); await page.mouse.down();
  await page.waitForTimeout(650);
  assert.equal(await lens.isVisible(),true,'A hold on an unnamed slope opens the lens');
  assert.equal(await share.isVisible(),false,'Copy is available only after release');
  assert.equal(await move.isVisible(),false,'Moving is available only after release');
  assert.ok(await iconPixels() > 15,'The share glyph is painted in the label while holding, rather than leaving a blank slot');
  assert.ok(await iconPixels('.coelum-terrain-move') > 15,'The location pin is painted in the label');
  assert.ok(Number(await lens.getAttribute('data-distance')) > 2);
  assert.match(await lens.getAttribute('aria-label'),/Elevation.*m.*Distance.*km/);
  const oldDistance = await lens.getAttribute('data-distance');
  await page.mouse.move(p.x + 30,p.y - 20);
  assert.notEqual(await lens.getAttribute('data-distance'),oldDistance,'Dragging measures the new centre');
  assert.equal(await svg.getAttribute('data-az'),view,'Dragging the active lens does not pan');
  const heldReading = await lens.getAttribute('aria-label');
  await page.mouse.up(); assert.equal(await lens.isVisible(),true,'Releasing keeps the lens visible');
  await page.waitForTimeout(200);
  assert.equal(await lens.getAttribute('aria-label'),heldReading,'The retained lens keeps its centre measurement');
  assert.equal(await share.isVisible(),true,'The share icon appears beside the retained readings');
  assert.equal(await move.isVisible(),true,'The Move here action appears beside Share');
  assert.equal(await move.getAttribute('aria-label'),'Move here');
  assert.ok(await iconPixels() > 15,'The share glyph remains painted after release');
  const coordinates = await share.getAttribute('data-copy-coordinates');
  assert.match(coordinates,/^-?\d+\.\d{6}, -?\d+\.\d{6}$/);
  const [lat,lon] = coordinates.split(',').map(Number);
  const metres = Math.hypot(lat,lon) * Math.PI / 180 * 6371008.8;
  assert.ok(Math.abs(metres - Number(await lens.getAttribute('data-distance'))) < .2,'Copied coordinates identify the measured centre');
  await share.click();
  assert.deepEqual(await page.evaluate(() => window.copiedCoordinates),[coordinates],'The share icon copies coordinates to the clipboard');
  assert.equal(await lens.isVisible(),true,'Copying leaves the magnifier visible');
  await page.screenshot({ path:`/private/tmp/imks-terrain-lens-${process.env.TERRAIN_MOBILE ? 'phone' : 'desktop'}.png` });
  const actionLeft = parseFloat(await share.evaluate(el => el.style.left));
  await page.mouse.move(p.x,p.y); await page.mouse.down();
  await page.mouse.move(p.x+30,p.y,{steps:4});
  await page.waitForFunction(old => document.querySelector('.coelum-full').getAttribute('data-az') !== old,view);
  assert.equal(await lens.isVisible(),true,'Panning the image keeps the magnifier open');
  await page.mouse.up();
  assert.equal(await lens.isVisible(),true,'The magnifier remains after finishing the pan');
  assert.equal(await share.isVisible(),true,'Copy remains available after panning');
  assert.equal(await move.isVisible(),true,'Move here remains available after panning');
  assert.equal(await share.getAttribute('data-copy-coordinates'),coordinates,'Panning preserves the selected geographical position');
  assert.equal(await lens.getAttribute('aria-label'),heldReading,'Panning preserves elevation and distance');
  assert.ok(Math.abs(parseFloat(await share.evaluate(el => el.style.left))-actionLeft) > .5,'The magnifier moves with the landscape instead of staying in the window');
  await svg.dispatchEvent('wheel',{ deltaY:-80, bubbles:true, cancelable:true });
  await page.waitForTimeout(250);
  assert.equal(await share.getAttribute('data-copy-coordinates'),coordinates,'Zooming preserves the geographical anchor');
  assert.equal(await lens.getAttribute('aria-label'),heldReading,'Zooming preserves the measurements');
  // Panning the point offscreen only hides it temporarily; reversing the
  // same drag restores its original geographic target and actions.
  await page.mouse.move(p.x,p.y); await page.mouse.down();
  await page.mouse.move(p.x+box.width+100,p.y,{steps:10});
  await page.waitForTimeout(150);
  assert.equal(await lens.isVisible(),false,'An offscreen anchor is temporarily hidden');
  await page.mouse.move(p.x,p.y,{steps:10}); await page.mouse.up();
  await page.waitForTimeout(150);
  assert.equal(await lens.isVisible(),true,'Returning the same terrain point restores its magnifier');
  assert.equal(await share.getAttribute('data-copy-coordinates'),coordinates,'An offscreen excursion does not change the target');
  const afterPanView = await svg.getAttribute('data-az');
  await page.mouse.click(p.x,p.y);
  assert.equal(await lens.isVisible(),false,'A subsequent tap dismisses the lens');
  assert.equal(await share.isVisible(),false,'Dismissing also hides the share icon');
  assert.equal(await move.isVisible(),false,'Dismissing also hides Move here');
  assert.equal(await svg.getAttribute('data-az'),afterPanView,'Dismissing does not reset or pan the view');
  // Cancellation and additional fingers leave the magnifier open.
  const dispatch = (type, pointerId, x=p.x, y=p.y) => svg.dispatchEvent(type,{ pointerId, isPrimary:pointerId===10, pointerType:'touch', clientX:x, clientY:y, bubbles:true });
  await dispatch('pointerdown',10); await page.waitForTimeout(650);
  assert.equal(await lens.isVisible(),true);
  await dispatch('pointercancel',10); assert.equal(await lens.isVisible(),true);
  const pinchCoordinates = await share.getAttribute('data-copy-coordinates');
  await dispatch('pointerdown',10); await page.waitForTimeout(650);
  await dispatch('pointerdown',11,p.x+50,p.y); assert.equal(await lens.isVisible(),true);
  await dispatch('pointermove',11,p.x+70,p.y);
  assert.equal(await lens.isVisible(),true,'Pinching keeps the magnifier open');
  await dispatch('pointercancel',10); await dispatch('pointercancel',11);
  assert.equal(await share.getAttribute('data-copy-coordinates'),pinchCoordinates,'Pinching preserves the geographic point');
  await page.mouse.click(p.x,p.y);
  assert.equal(await lens.isVisible(),false,'A tap still dismisses after a pinch');
  await page.mouse.move(p.x,box.y+box.height*.3); await page.mouse.down();
  await page.waitForTimeout(650);
  assert.equal(await lens.isVisible(),false,'Holding on the sky does not open a terrain lens');
  await page.mouse.up();
  // Moving before the hold timeout keeps the existing pan gesture.
  await page.mouse.move(p.x,p.y); await page.mouse.down();
  await page.mouse.move(p.x+60,p.y); await page.waitForTimeout(650);
  assert.equal(await lens.isVisible(),false); await page.mouse.up();
  // What aligned here: the Sun, the Moon and bright stars rising or setting
  // at the lens' azimuth, in the dialog; a match goes to its best year
  const align = page.locator('.coelum-terrain-align');
  // toward the south-east: at the equator, the far southern stars
  const q = { x: box.x + box.width*.2, y: p.y };
  await page.mouse.move(q.x,q.y); await page.mouse.down();
  await page.waitForTimeout(650);
  assert.equal(await align.isVisible(),false,'The alignment search waits for the release');
  await page.mouse.up();
  assert.equal(await align.isVisible(),true,'What aligned here appears with the retained lens');
  const alignBox = await align.boundingBox(), viewBox = await svg.boundingBox();
  assert.ok(alignBox.x >= viewBox.x - 1 && alignBox.y >= viewBox.y - 1 && alignBox.x + alignBox.width <= viewBox.x + viewBox.width + 1 && alignBox.y + alignBox.height <= viewBox.y + viewBox.height + 1,'The alignment chip stays in the view');
  await align.click();
  const dialog = page.locator('.coelum-topic-dialog');
  await dialog.waitFor({ state: 'visible' });
  assert.equal(await dialog.locator('h3').textContent(),'What aligned here');
  const note = await dialog.locator('.coelum-align > .coelum-panel-note').first().textContent();
  const [, az, alt, dec, rises] = note.match(/Azimuth (\d+\.\d\d)°, horizon ([+−]\d+\.\d\d)°: declination ([+−]\d+\.\d\d)° ± \d\.\d\d°, where bodies (rise|set)\. Years 1026 to 3026\./).map((x) => x.replace('−', '-'));
  // at the equator, sin δ = cos A cos h (h less the refraction, a fraction of a degree)
  const rad = Math.PI / 180;
  assert.ok(Math.abs(Math.asin(Math.cos(az * rad) * Math.cos(alt * rad)) / rad - dec) < .7, note);
  assert.equal(rises, Number(az) < 180 ? 'rise' : 'set');
  assert.match(await dialog.textContent(),/not evidence of intent/);
  // the skyline's declinations: two charts, the lens' azimuth marked, and
  // where the skyline crosses each line of reference
  const charts = dialog.locator('.coelum-skyline-chart');
  assert.equal(await charts.count(),2,'East and west charts');
  assert.equal(await dialog.locator('.coelum-skyline-chart .marker').count(),1,'The lens azimuth is marked on its half');
  assert.ok((await dialog.locator('.coelum-skyline-chart').first().locator('path.skyline').getAttribute('d')).length > 100,'The skyline is drawn');
  assert.equal(await dialog.locator('.coelum-skyline-crossings tr').count(),9,'Five lines of the Sun, four of the Moon');
  // at the equator over a level skyline the equinoxes are near due east and west
  const equinoxes = await dialog.locator('.coelum-skyline-crossings tr').nth(2).locator('[data-skyline-az]').evaluateAll((bs) => bs.map((b) => Number(b.dataset.skylineAz)));
  assert.equal(equinoxes.length,2);
  assert.ok(Math.abs(equinoxes[0] - 90) < 1 && Math.abs(equinoxes[1] - 270) < 1,`equinoxes at ${equinoxes}`);
  // a crossing chooses its azimuth, the dialog kept open
  await dialog.locator('.coelum-skyline-crossings tr').nth(4).locator('[data-skyline-az]').first().click();
  const solstice = await dialog.locator('.coelum-align > .coelum-panel-note').first().textContent();
  assert.match(solstice,/where bodies rise/);
  assert.ok(await dialog.locator('.coelum-align-row', { hasText: 'December solstice sunrise' }).count() === 1,`the December solstice sunrise: ${solstice}`);
  // a tap on the west chart chooses a setting azimuth
  await charts.nth(1).scrollIntoViewIfNeeded();
  const west = await charts.nth(1).boundingBox();
  await page.mouse.click(west.x + west.width * .5, west.y + west.height * .5);
  const tapped = await dialog.locator('.coelum-align > .coelum-panel-note').first().textContent();
  const tappedAz = Number(tapped.match(/Azimuth (\d+\.\d\d)°/)[1]);
  assert.ok(tappedAz > 240 && tappedAz < 300 && /where bodies set/.test(tapped),tapped);
  assert.equal(await charts.nth(1).locator('.marker').count(),1,'The tapped azimuth is marked');
  // the profile as CSV
  await dialog.locator('[data-skyline-csv]').click();
  const csv = await page.evaluate(() => window.copiedCoordinates.at(-1));
  assert.match(csv,/^azimuth \(deg\),skyline altitude \(deg\),declination \(deg\),Moon declination \(deg\)\n0\.00,/);
  assert.equal(csv.trim().split('\n').length,1801);
  // back to the lens' azimuth for the matches below
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
  await page.mouse.move(q.x,q.y); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
  await align.click(); await dialog.waitFor({ state: 'visible' });
  const matches = dialog.locator('.coelum-align-row');
  assert.ok(await matches.count() > 2,'Bright southern stars rose there');
  assert.match(await matches.first().textContent(),/rises \(magnitude .*\)\d+ to \d+ · best \d+$/);
  const before = await page.evaluate(() => window.terrainExplorer.time);
  const bestYear = Number((await matches.first().textContent()).match(/best (\d+)$/)[1]);
  await matches.first().click();
  await dialog.waitFor({ state: 'hidden' });
  assert.notEqual(await page.evaluate(() => window.terrainExplorer.time),before,'A match sets the time to its best year');
  assert.equal(await page.evaluate(() => new Date(window.terrainExplorer.time * 1000).getUTCFullYear()),bestYear,'The best year of the match');
  assert.equal(await lens.isVisible(),false,'Going to a match dismisses the lens');
  assert.equal(await dialog.locator('[data-topic-content] .coelum-align').count(),0,'The alignment list is removed on closing');
  await page.evaluate((t) => window.terrainExplorer.setTime(t), before);
  // from the Horizon settings: the charts alone, until an azimuth is chosen
  await page.evaluate(() => document.querySelector('[data-terrain="declinations"]').click());
  await dialog.waitFor({ state: 'visible' });
  assert.equal(await dialog.locator('h3').textContent(),'Skyline declinations');
  assert.equal(await charts.count(),2);
  assert.equal(await dialog.locator('.coelum-align-row').count(),0,'No azimuth chosen yet');
  assert.equal(await dialog.locator('.coelum-skyline-chart .marker').count(),0);
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
  // Move uses the precise centre and model elevation through the normal
  // place-change path, which notifies the host and refreshes the terrain.
  await page.mouse.move(p.x,p.y); await page.mouse.down();
  await page.waitForTimeout(650); await page.mouse.up();
  assert.equal(await move.isVisible(),true);
  const target = (await share.getAttribute('data-copy-coordinates')).split(',').map(Number);
  const elevation = Number(await lens.getAttribute('data-elevation'));
  const time = await page.evaluate(() => window.terrainExplorer.time);
  await move.click();
  await page.waitForFunction(() => window.movedObserver);
  const changed = await page.evaluate(() => ({ place: window.terrainExplorer.place, notified: window.movedObserver, time: window.terrainExplorer.time }));
  assert.ok(Math.abs(changed.place[0]-target[0]) < .00000051 && Math.abs(changed.place[1]-target[1]) < .00000051,'The observer moves to the measured coordinates');
  assert.equal(changed.place[2],elevation,'The observer uses the measured ground elevation');
  assert.deepEqual(changed.notified,changed.place,'The host receives the new observer position');
  assert.equal(changed.time,time,'Moving preserves the observation time');
  assert.equal(await lens.isVisible(),false,'Moving dismisses the old magnifier');
  assert.equal(await move.isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('Terrain magnifier browser gestures passed');
} finally { await browser.close(); await new Promise(r => server.close(r)); }

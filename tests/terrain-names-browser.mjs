// Browser integration of explicit gzip assets, worker visibility, projection,
// picking keys and independent label/ground switches. No external traffic.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean))
  try { browserType = (await import(name))[process.env.TERRAIN_BROWSER || 'chromium']; break; } catch {}
if (!browserType) throw new Error('Playwright required');
const root = fileURLToPath(new URL('../', import.meta.url));
const rows = [[1, 'Near summit', .018, 0, 400, 'PK', 'G'], [2, 'Hidden summit', .045, 0, null, 'MT', 'G']];
const body = JSON.stringify(rows), sha256 = createHash('sha256').update(body).digest('hex');
const manifest = { version: 2, tileDegrees: 10, tiles: { '9-18': { count: rows.length, sha256 } } };
let requests = 0;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/data/terrain-names/')) {
    requests++;
    // Deliberately omit Content-Encoding, as on ordinary static hosting.
    const group = url.pathname.split('/')[3];
    const code = { settlements: 'PPL', water: 'LK', cabins: 'HUT' }[group];
    const content = code ? JSON.stringify([[{ PPL: 101, LK: 102, HUT: 103 }[code], `Near ${group}`, .018, 0, null, code, 'G']]) : body;
    const info = code ? { version: 2, tileDegrees: 5, tiles: { '18-36': { count: 1, sha256: createHash('sha256').update(content).digest('hex') } } } : manifest;
    res.end(url.pathname.endsWith('index.json') ? JSON.stringify(info) : gzipSync(content)); return;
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
  const result = await page.evaluate(async () => {
    const { makeRing, meshHorizon } = await import('/js/terrainmesh.js');
    const { prepareTerrainNames } = await import('/js/terrainnames.js');
    let workers = 0;
    const NativeWorker = globalThis.Worker;
    globalThis.Worker = class extends NativeWorker { constructor(...args) { super(...args); workers++; } };
    const { skyFrame } = await import('/js/coelum.js'), { skyScene } = await import('/js/coelumsky.js');
    const sample = (lat, lon) => Math.max(0, 400 - Math.abs(lat * 111195 - 2000) * .4 - Math.abs(lon * 111195) * .1);
    const place = [0, 0, sample(0, 0)], eye = place[2] + 2;
    const mesh = makeRing({ place: [0, 0, eye], sample, extent: 10000, divisions: 128, zoom: 14, gridSize: 128 });
    const surface = { place, eye, meshes: [mesh], metrics: { nearField: 2 }, profile: meshHorizon([mesh]) };
    const started = performance.now(), names = await prepareTerrainNames(surface), ms = performance.now() - started;
    await prepareTerrainNames(surface);
    const reusedWorkers = workers;
    const first = mesh.positions[0]; mesh.positions[0] += 1;
    await prepareTerrainNames(surface);
    const changedWorkers = workers;
    mesh.positions[0] = first;
    globalThis.Worker = NativeWorker;
    const frame = skyFrame(Date.parse('2026-06-21T12:00Z') / 1000, place);
    const canvas = document.createElement('canvas'); canvas.width = 900; canvas.height = 600; document.body.append(canvas);
    const layers = { ground: true, horizon: 'terrain', terrainSurface: surface, terrain: () => 80,
      terrainFeatures: names.features, terrainAppearance: { peakNames: true, style: 'natural', shadows: false }, milkyway: false, satellites: false, labels: true };
    const view = { az: 0, alt: 10, scale: 1.5, labelHistory: new Map() }, ctx = canvas.getContext('2d');
    const shown = skyScene(frame, 900, 600, layers, view, ctx);
    const refracted = skyScene(frame, 900, 600, { ...layers, atmosphere: true }, view, ctx);
    const hidden = ['peakNames', 'ground'].map(key => {
      const opts = key === 'peakNames' ? { ...layers, terrainAppearance: { ...layers.terrainAppearance, peakNames: false } } : { ...layers, [key]: false };
      return skyScene(frame, 900, 600, opts, view, ctx).terrainFeatures.length;
    });
    // Camera movement uses existing geometry/visibility, never the provider.
    for (const az of [-10, 10, 0]) skyScene(frame, 900, 600, layers, { ...view, az }, ctx);
    const nightFrame = skyFrame(Date.parse('2026-06-21T00:00Z') / 1000, place);
    const night = skyScene(nightFrame, 900, 600, layers, view, ctx);
    const selectedNight = skyScene(nightFrame, 900, 600, { ...layers, terrainAppearance: { ...layers.terrainAppearance, peakLabels: false } }, { ...view, selected: names.features[0].key }, ctx);
    window.peakTest = { surface, layers, view, frame, canvas, skyScene };
    return { targetAlt: names.features[0].alt, night: night.terrainFeatures.length, selectedNight: selectedNight.terrainFeatures.length, selectedNightLabels: selectedNight.hitLabels.filter(l => l.name.startsWith('terrain:')).length, names: names.features.map(f => f.name), persisted: names.persisted, total: names.total, ms, reusedWorkers, changedWorkers,
      labels: shown.hitLabels.filter(f => f.name.startsWith('terrain:')), visible: shown.terrainFeatures.length, hidden,
      position: shown.terrainFeatures.map(f => [f.x, f.y]), refracted: refracted.terrainFeatures.map(f => [f.x, f.y]), bufferLength: mesh.positions.length };
  });
  assert.deepEqual(result.names, ['Near summit']);
  assert.equal(result.total, 2);
  assert.equal(result.persisted, true);
  assert.equal(result.reusedWorkers, 1, 'The same surface reuses saved visibility without a new worker');
  assert.equal(result.changedWorkers, 2, 'Changing actual mesh content invalidates cached visibility');
  assert.equal(result.night, 0, 'Automatic peak labels are hidden at night');
  assert.equal(result.selectedNight, 1, 'A searched summit stays marked at night');
  assert.equal(result.selectedNightLabels, 1, 'Selected summit keeps its label in positions-only mode');
  assert.equal(result.visible, 1, 'A visible surface point can be below the sky horizon');
  assert.equal(result.labels[0]?.name, 'terrain:geonames:1', 'Labels retain a pickable terrain key');
  assert.deepEqual(result.position, result.refracted, 'Astronomical refraction does not move the terrestrial anchor');
  assert.deepEqual(result.hidden, [0, 0]);
  assert.ok(result.bufferLength > 1000, 'Worker calculation does not detach the renderer buffers');
  assert.equal(requests, 2, 'Only the index and nearby tile were downloaded, with no requests during camera movement');
  const featureColors = await page.evaluate(() => {
    const { frame, layers, view, canvas, skyScene } = peakTest, ctx = canvas.getContext('2d');
    const original = layers.terrainFeatures[0], results = [];
    for (const [code, key, expected] of [['PK', 'peakNames', '#7fbf8f'], ['HUT', 'cabinNames', '#ed8585'], ['LK', 'waterNames', '#6f95e6'], ['PPL', 'settlementNames', '#c2a0d7']]) {
      for (const custom of [false, true]) {
        const color = custom ? '#7ccbd1' : expected, fills = [], texts = [];
        const fill = ctx.fill, fillText = ctx.fillText;
        ctx.fill = function (...args) { fills.push(this.fillStyle); return fill.apply(this, args); };
        ctx.fillText = function (text, ...args) { if (text === original.name) texts.push(this.fillStyle); return fillText.call(this, text, ...args); };
        try {
          skyScene(frame, 900, 600, { ...layers, terrainFeatures: [{ ...original, code }], terrainAppearance: { ...layers.terrainAppearance, [key]: true }, layerColors: custom ? { [key]: color } : {} }, { ...view, labelHistory: new Map() }, ctx);
          results.push({ code, custom, marker: fills.includes(color), text: texts.includes(color) });
        } finally { ctx.fill = fill; ctx.fillText = fillText; }
      }
    }
    return results;
  });
  assert.ok(featureColors.every(result => result.marker && result.text), `Markers and names share category defaults and custom colours: ${JSON.stringify(featureColors)}`);
  await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  const offline = await page.evaluate(async () => {
    const { prepareTerrainNames } = await import('/js/terrainnames.js');
    try { return (await prepareTerrainNames(window.peakTest.surface)).features.map(f => f.name); }
    catch (e) {
      const cache = await caches.open('imks-data-terrain-names-v2'), entries = [];
      for (const request of await cache.keys()) {
        try { entries.push([request.url, (await (await cache.match(request)).arrayBuffer()).byteLength]); }
        catch (e) { entries.push([request.url, e.message]); }
      }
      return { error: String(e), entries };
    }
  });
  assert.deepEqual(offline, ['Near summit']);
  assert.equal(requests, 2);
  await context.setOffline(false);
  const categories = await page.evaluate(async () => {
    const { prepareTerrainNames } = await import('/js/terrainnames.js');
    const { surface, frame, layers, view, canvas, skyScene } = peakTest;
    const posted = [], NativeWorker = globalThis.Worker;
    globalThis.Worker = class extends NativeWorker { postMessage(data, ...args) { posted.push(data.groups); return super.postMessage(data, ...args); } };
    const names = await prepareTerrainNames(surface, { groups: ['settlements', 'water', 'cabins'] });
    const only = {};
    for (const [group, key] of [['settlements', 'settlementNames'], ['water', 'waterNames'], ['cabins', 'cabinNames']]) {
      const opts = { ...layers, terrainFeatures: names.features, terrainAppearance: { ...layers.terrainAppearance, peakNames: false, peakLabels: false, [key]: true } };
      const shown = skyScene(frame, 900, 600, opts, { ...view, labelHistory: new Map() }, canvas.getContext('2d'));
      only[group] = { names: shown.terrainFeatures.map(f => f.name), labels: shown.hitLabels.filter(l => l.name.startsWith('terrain:')).length };
    }
    const all = await prepareTerrainNames(surface, { groups: ['peaks', 'cabins', 'water', 'settlements'] });
    const warmWorkers = posted.length;
    // Summit grids affect peak anchoring; changing one invalidates peaks only.
    const first = surface.meshes[0].grid.heights[0];
    surface.meshes[0].grid.heights[0]++;
    await prepareTerrainNames(surface, { groups: ['peaks', 'cabins'] });
    surface.meshes[0].grid.heights[0] = first;
    globalThis.Worker = NativeWorker;
    return { only, fixed: names.features.every(f => f.snap === 0), count: names.features.length, all: all.features.length, warmWorkers, posted };
  });
  assert.equal(categories.count, 3);
  assert.equal(categories.all, 4);
  assert.equal(categories.warmWorkers, 1, 'Combining cached categories starts no worker and reuses their independent sightlines');
  assert.deepEqual(categories.posted, [['settlements', 'water', 'cabins'], ['peaks']], 'Only uncached or invalidated categories are sent to the worker');
  assert.equal(categories.fixed, true, 'Worker candidates preserve all non-summit positions');
  for (const group of ['settlements', 'water', 'cabins']) {
    assert.deepEqual(categories.only[group].names, [`Near ${group}`]);
    assert.equal(categories.only[group].labels, 1, 'Optional labels work when peak markers and labels are off');
  }
  await context.setOffline(true);
  assert.equal(await page.evaluate(async () => (await (await import('/js/terrainnames.js')).prepareTerrainNames(peakTest.surface, { groups: ['settlements', 'water', 'cabins'] })).features.length), 3);
  await context.setOffline(false);
  // Exercise the actual search field using an offline surface restored from IDB.
  await page.addStyleTag({ url: '/styles.css' });
  await page.evaluate(async () => {
    const { TERRAIN_SURFACE_VERSION } = await import('/js/terrainmesh.js');
    const { terrainKey, restoreTerrain, terrainAppearance } = await import('/js/skyterrain.js');
    const surface = { ...window.peakTest.surface, version: TERRAIN_SURFACE_VERSION };
    surface.meshes = Array(5).fill(surface.meshes[0]);
    await restoreTerrain(surface.place); // Create the production database schema.
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('imks-terrain-surfaces-v2', 2);
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction('surfaces', 'readwrite');
        tx.objectStore('surfaces').put({ key: terrainKey(surface.place), time: Date.now(), surface });
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });
    localStorage.setItem('imks-coelum-horizon', 'terrain');
    localStorage.setItem('imks-coelum-mode', 'chart');
    terrainAppearance({ style: 'natural', shadows: false, peakNames: true, peakLabels: false });
    const host = document.createElement('div'); host.className = 'coelum-explorer'; host.style.cssText = 'position:fixed;inset:0';
    document.body.replaceChildren(host);
    const { mountCoelum } = await import('/js/coelumui.js');
    window.peakTest.explorer = mountCoelum(host, { t: Date.parse('2026-06-21T00:00Z') / 1000, place: surface.place, label: 'Test terrain' }, String, { standalone: true });
  });
  const search = page.locator('.coelum-search input');
  const settings = page.locator('[data-settings-section="peakNames"]');
  assert.deepEqual(await settings.locator('[data-terrain-setting]').evaluateAll(els => els.map(el => [el.dataset.terrainSetting, el.nextElementSibling.textContent])), [
    ['peakNames', 'Peak names'], ['cabinNames', 'Mountain cabins'], ['waterNames', 'Lakes and seas'], ['settlementNames', 'Villages and cities'],
  ]);
  assert.equal(await settings.locator('.coelum-colors').count(), 4, 'One colour palette per category');
  for (const [key, color] of [['peakNames', '#7fbf8f'], ['cabinNames', '#ed8585'], ['waterNames', '#6f95e6'], ['settlementNames', '#c2a0d7']]) {
    assert.equal(await settings.locator(`[data-layer-color="${key}"]:checked`).inputValue(), color);
    await settings.locator(`[data-layer-color="${key}"][value="#7ccbd1"]`).evaluate(el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem('imks-coelum-layer-settings')).colors[key], key), '#7ccbd1', 'A single category colour is saved');
  }
  assert.equal(await settings.locator('[data-layer-color="peakPositions"], [data-layer-color="peakLabels"]').count(), 0);

  // Exercise configuration events and persistence with peaks off.
  await page.evaluate(() => {
    const box = document.querySelector('[data-terrain-setting="peakNames"]'); box.checked = false; box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.evaluate(async () => {
    await caches.delete('imks-data-terrain-visibility-v2');
    window.queuedGroups = [];
    window.namesNativeWorker = globalThis.Worker;
    globalThis.Worker = class extends namesNativeWorker { postMessage(data, ...args) { queuedGroups.push(data.groups); return super.postMessage(data, ...args); } };
    // All three switches change while the first category is still loading.
    for (const key of ['settlementNames', 'waterNames', 'cabinNames']) {
      const el = document.querySelector(`[data-terrain-setting="${key}"]`); el.checked = true; el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  for (const [group, key] of [['settlements', 'settlementNames'], ['water', 'waterNames'], ['cabins', 'cabinNames']]) {
    await search.fill(`Near ${group}`);
    await page.waitForFunction(name => [...document.querySelectorAll('.coelum-result-name')].some(el => el.textContent === name), `Near ${group}`);
    assert.equal(await page.evaluate(async key => (await import('/js/skyterrain.js')).terrainAppearance()[key], key), true, 'Category selection is saved');
  }
  const queued = await page.evaluate(() => { globalThis.Worker = namesNativeWorker; return queuedGroups; });
  assert.deepEqual(queued.flat().sort(), ['cabins', 'settlements', 'water'], 'Rapid switches process each category once without restarting active work');
  assert.ok(queued.length <= 2, 'Rapid additional categories are batched');
  assert.equal(await page.evaluate(async () => (await import('/js/skyterrain.js')).terrainAppearance().peakNames), false, 'Optional settings keep peaks disabled');
  await page.evaluate(() => {
    for (const key of ['settlementNames', 'waterNames', 'cabinNames']) {
      const el = document.querySelector(`[data-terrain-setting="${key}"]`); el.checked = false; el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const box = document.querySelector('[data-terrain-setting="peakNames"]'); box.checked = true; box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await search.fill('');
  await search.fill('Near summit');
  await page.waitForFunction(() => document.querySelector('.coelum-results')?.textContent.includes('Near summit'));
  assert.match(await page.locator('.coelum-results').innerText(), /Terrain feature/);
  await search.press('Enter');
  await page.waitForFunction(() => document.querySelector('.coelum-detail h3')?.textContent === 'Near summit');
  assert.equal(await page.locator('.coelum-explorer').getAttribute('data-mode'), 'sky');
  assert.ok(await page.locator('.coelum-explorer').evaluate(el => el.classList.contains('coelum-show-detail')));
  assert.match(await page.locator('.coelum-detail').innerText(), /400/);
  const goWithoutScrolling = await page.locator('.coelum-detail').evaluate(panel => {
    panel.scrollTop = 0;
    const link = panel.querySelector('[data-terrain-go]'), box = link.getBoundingClientRect(), clip = panel.getBoundingClientRect();
    return !!link.closest('.coelum-object-head') && box.top >= clip.top && box.bottom <= clip.bottom && box.left >= clip.left && box.right <= clip.right;
  });
  assert.ok(goWithoutScrolling,'Go there is visible beside the heading without scrolling the detail panel');
  await page.evaluate(() => {
    window.peakCopies = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { peakCopies.push(text); } } });
  });
  const coordinateButtons = page.locator('.coelum-detail [data-copy-coordinates]');
  assert.equal(await coordinateButtons.count(), 2, 'Both peak coordinates are tappable');
  const peakCoordinates = await coordinateButtons.first().getAttribute('data-copy-coordinates');
  assert.match(peakCoordinates, /^-?\d+\.\d{6}, -?\d+\.\d{6}$/);
  await coordinateButtons.nth(0).click(); await coordinateButtons.nth(1).click();
  assert.deepEqual(await page.evaluate(() => peakCopies), [peakCoordinates, peakCoordinates], 'Tapping either coordinate copies the full latitude/longitude pair');
  assert.equal(await page.locator('.coelum-detail [data-terrain-go]').innerText(), 'Go there');
  assert.ok(Math.abs(Number(await page.locator('.coelum-full').getAttribute('data-az'))) < .01, 'Search centres the summit bearing');
  await search.fill('Near summit');
  await page.locator('.coelum-results [role="option"]').filter({ hasText: 'Near summit' }).click();
  await page.waitForFunction(() => document.querySelector('.coelum-detail h3')?.textContent === 'Near summit');
  // Synthetic sensors start pointing away from the summit. Searching must
  // guide toward its fixed terrain vector without moving or recalibrating us.
  // The compass is magnetic: following adds the place's declination (as
  // coelumui.js does), so the sensor reads true bearings minus it.
  await page.evaluate(async () => {
    DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted');
    const { declination } = await import('/js/geomag.js'), place = peakTest.explorer.place;
    window.peakDeclination = declination(place[0], place[1], { height: place[2] || 0 });
    window.magneticHeading = bearing => ((bearing - peakDeclination) % 360 + 360) % 360;
    window.peakSensor = { heading: magneticHeading(180), alt: 0 };
    window.emitPeakSensor = () => {
      const event = new Event('deviceorientation');
      Object.defineProperties(event, { alpha: { value: 0 }, beta: { value: 90 + peakSensor.alt }, gamma: { value: 0 }, webkitCompassHeading: { value: peakSensor.heading }, webkitCompassAccuracy: { value: 2 } });
      dispatchEvent(event);
    };
  });
  const orient = page.locator('[data-action="orient"]'), canvas = page.locator('.coelum-full');
  const guide = page.locator('.coelum-follow-guide');
  await orient.click();
  await page.evaluate(() => { emitPeakSensor(); window.peakSensorTimer = setInterval(emitPeakSensor, 16); });
  await page.waitForFunction(() => Math.abs(Number(document.querySelector('.coelum-full').dataset.az) - 180) < .01);
  const rotation = await canvas.getAttribute('data-rotation'), scale = await canvas.getAttribute('data-scale');
  await search.fill('Near summit'); await search.press('Enter');
  await guide.waitFor({ state: 'visible' });
  assert.equal(await orient.getAttribute('aria-pressed'), 'true', 'Peak search keeps gyro mode active');
  assert.equal(await canvas.getAttribute('data-rotation'), rotation, 'Peak search preserves phone calibration');
  assert.equal(await canvas.getAttribute('data-scale'), scale, 'Peak search preserves zoom');
  assert.match(await guide.getAttribute('aria-label'), /Near summit/);
  assert.equal(await guide.getAttribute('data-acquired'), 'false', 'An offscreen peak has a direction arrow');
  assert.equal(await page.locator('.coelum-explorer').evaluate(el => el.classList.contains('coelum-show-detail')), false, 'Guided search keeps the details closed');
  await page.waitForTimeout(350);
  assert.ok(await page.locator('.coelum-explorer').evaluate(el => el.classList.contains('coelum-has-selection')), 'A guided peak stays selected while outside the view');
  // Restart aimed at the peak, so the guide should acquire it at its actual
  // terrain altitude, with no extra astronomical refraction.
  await orient.click();
  await page.evaluate(alt => { peakSensor.heading = magneticHeading(0); peakSensor.alt = alt; }, result.targetAlt);
  await orient.click();
  await search.fill('Near summit'); await search.press('Enter');
  await page.waitForFunction(() => document.querySelector('.coelum-follow-guide').dataset.acquired === 'true');
  assert.ok(Number(await guide.getAttribute('data-angle')) < .03, 'The guide targets the terrain anchor without adding refraction');
  assert.equal(await orient.getAttribute('aria-pressed'), 'true');
  await page.locator('[data-view="chart"]').click();
  const chartRotation = await canvas.getAttribute('data-rotation'), chartScale = await canvas.getAttribute('data-scale');
  await search.fill('Near summit'); await search.press('Enter');
  assert.equal(await page.locator('.coelum-explorer').getAttribute('data-mode'), 'chart', 'Gyro peak search preserves the current view');
  assert.equal(await canvas.getAttribute('data-rotation'), chartRotation);
  assert.equal(await canvas.getAttribute('data-scale'), chartScale);
  assert.ok(await guide.isVisible(), 'The peak guide also works in Chart');
  await page.locator('.coelum-search-clear').click();
  assert.ok(await guide.isHidden(), 'Clearing search dismisses the peak guide');
  await page.evaluate(() => clearInterval(peakSensorTimer));
  await orient.click();
  await search.fill('Near summit'); await search.press('Enter');
  await page.waitForFunction(() => document.querySelector('.coelum-explorer').classList.contains('coelum-show-detail'));
  await page.screenshot({ path: process.env.TERRAIN_NAMES_SCREENSHOT || '/tmp/coelum-peak-names.png' });
  const observationTime = await page.evaluate(() => peakTest.explorer.time);
  await page.locator('.coelum-detail [data-terrain-go]').click();
  await page.waitForFunction(() => Math.abs(peakTest.explorer.place[0]) > .001);
  const destination = await page.evaluate(() => ({ place: peakTest.explorer.place, time: peakTest.explorer.time, name: peakTest.explorer.placeLabel }));
  const [lat, lon] = peakCoordinates.split(',').map(Number);
  assert.ok(Math.abs(destination.place[0] - lat) < .00000051 && Math.abs(destination.place[1] - lon) < .00000051, 'Go there moves the observer to the peak coordinates');
  assert.equal(destination.place[2], 400, 'Go there uses the peak elevation');
  assert.equal(destination.name, 'Near summit');
  assert.equal(destination.time, observationTime, 'Going to a peak preserves the observation time');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ status: 'passed', browser: browser.version(), ...result, offline: true }));
  await context.close();
} finally { await browser.close(); await new Promise(r => server.close(r)); }

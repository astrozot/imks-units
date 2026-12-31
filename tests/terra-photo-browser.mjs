// Photo outline in Terra's panorama (terra/pano-photo.js), end to end on a
// synthetic landscape: four Gaussian summits east of a plain, served as
// terrain tiles and names. A photo "taken" at TRUE with a known camera:
//  1. without location (as iOS's picker gives it): opened from Options
//     on the map, no panorama computed until the place is chosen, the map
//     1.5 km away taken as the rough place; turned by dragging, then three
//     summits pinned onto where the camera saw them: the place is found by
//     resection and the view is built again there; closing returns to the map;
//  2. with location and heading (exact): turned onto one summit, fixed there by
//     a tap, then sized and tilted about it onto another, and the third falls on
//     its place in the photo; zooming and lifting fingers move nothing; undo;
//  3. saved: a JPEG of the photo's own size, and the photo is closed;
//  4. names added and removed one by one, by a tap and in the list, all off,
//     and the photo saved without anything drawn;
//  5. the shutter over the live camera (a synthetic one): its frame opens
//     with the camera's attitude and lens, turns by dragging, is saved with
//     place and direction, and closing it returns to the camera.
//  7. a trip's photo: its outline kept as data, shown again after a reload,
//     hidden, and lined up further from where it was left;
//  6. the panorama's search: only what is visible; an arrow with the
//     camera or the Compass, else the view turns to the place, ringed.
// CHROME=… PLAYWRIGHT=… node tests/terra-photo-browser.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fixtures } from './terra-fixtures.mjs';
import { destination } from '../js/terrainmodel.js';
import { terrainFeaturePosition } from '../js/terrainfeatures.js';
import { readPhotoMeta } from '../js/photometa.js';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { ({ chromium } = await import(name)); break; } catch {} }
if (!chromium) throw new Error('Playwright is required.');

const RAD = Math.PI / 180;
const near = (a, b, eps, what = '') => assert.ok(Math.abs(a - b) < eps, `${what} ${a} vs ${b}`);
// --- The landscape: a plain at 500 m, four summits (σ 1.2 km).
const TRUE = [45.9, 10.8], ROUGH = destination(...TRUE, 300, 1500);
const PEAKS = [['Alpha', 80, 12000, 2300], ['Bravo', 100, 20000, 2700], ['Charlie', 118, 9000, 1900], ['Delta', 95, 34000, 3000]]
  .map(([name, az, d, rise], i) => { const [lat, lon] = destination(...TRUE, az, d); return { id: i + 1, name, lat, lon, elevation: 500 + rise }; });
const heightAt = (lat, lon) => {
  let h = 500;
  for (const p of PEAKS) {
    const dx = (lon - p.lon) * 111320 * Math.cos(lat * RAD), dy = (lat - p.lat) * 110574;
    h += (p.elevation - 500) * Math.exp(-(dx * dx + dy * dy) / (2 * 1200 ** 2));
  }
  return h;
};
// Terrarium PNG tiles (512 px), encoded here.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xFFFFFFFF; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const chunk = (type, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data]))); return Buffer.concat([head, data, tail]); };
const tileCache = new Map();
function tile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const n = 512, raw = Buffer.alloc(n * (1 + n * 3));
  for (let j = 0; j < n; j++) {
    raw[j * (1 + n * 3)] = 0;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + .5) / n) / 2 ** z))) / RAD;
    for (let i = 0; i < n; i++) {
      const lon = (x + (i + .5) / n) / 2 ** z * 360 - 180, v = heightAt(lat, lon) + 32768, o = j * (1 + n * 3) + 1 + i * 3;
      raw[o] = Math.floor(v / 256); raw[o + 1] = Math.floor(v) % 256; raw[o + 2] = Math.floor((v % 1) * 256);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 2;
  const png = Buffer.concat([Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
  tileCache.set(key, png);
  return png;
}

// --- The photo: a JPEG (from the page's canvas) with an EXIF block.
function exif({ gps }) {
  const w16 = v => [v >> 8, v & 255], w32 = v => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  // A tiny big-endian TIFF writer: IFDs laid out in order, data after each.
  const bytes = [77, 77, 0, 42, 0, 0, 0, 8];
  const ifd = entries => {
    const at = bytes.length; bytes.push(...w16(entries.length), ...new Array(12 * entries.length + 4).fill(0));
    entries.forEach(([tag, type, value], i) => {
      const e = at + 2 + 12 * i;
      let payload, count;
      if (typeof value === 'function') { payload = w32(value()); count = 1; }
      else if (type === 2) { payload = [...Buffer.from(value + '\0')]; count = payload.length; }
      else if (type === 3) { payload = value.flatMap(w16); count = value.length; }
      else if (type === 5) { payload = value.flatMap(v => [...w32(Math.round(v * 10000)), ...w32(10000)]); count = value.length; }
      bytes.splice(e, 8, ...w16(tag), ...w16(typeof value === 'function' ? 4 : type), ...w32(count));
      if (payload.length <= 4) bytes.splice(e + 8, 4, ...payload, ...new Array(4 - payload.length).fill(0));
      else { bytes.splice(e + 8, 4, ...w32(bytes.length)); bytes.push(...payload); }
    });
    return at;
  };
  const dms = v => { const d = Math.floor(v), m = Math.floor((v - d) * 60); return [d, m, ((v - d) * 60 - m) * 60]; };
  ifd([[0x0112, 3, [1]], [0x8769, 4, () => ifd([[0x9003, 2, '2026:08:14 11:29:58'], [0x9011, 2, '+02:00'], [0xA405, 3, [26]]])],
    ...(gps ? [[0x8825, 4, () => ifd([[1, 2, 'N'], [2, 5, dms(gps[0])], [3, 2, 'E'], [4, 5, dms(gps[1])], [0x10, 2, 'T'], [0x11, 5, [gps[2]]]])]] : [])]);
  const app1 = Buffer.concat([Buffer.from([0xFF, 0xE1]), Buffer.from(w16(bytes.length + 8)), Buffer.from('Exif\0\0', 'binary'), Buffer.from(bytes)]);
  return app1;
}
const withExif = (jpeg, app1) => Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
const jpegSize = buf => { for (let i = 2; i < buf.length;) { const m = buf[i + 1], len = buf.readUInt16BE(i + 2); if (m >= 0xC0 && m <= 0xC2) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)]; i += 2 + len; } return null; };

// --- Server and network.
const root = path.resolve(new URL('..', import.meta.url).pathname), fixture = fixtures();
const server = http.createServer(async (req, res) => {
  try {
    let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + '/')) throw new Error('Outside repository');
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
    res.setHeader('Content-Type', ({ '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' })[path.extname(file)] || 'application/octet-stream');
    res.end(await fs.readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, geolocation: { latitude: ROUGH[0], longitude: ROUGH[1], accuracy: 10 } });
  await context.grantPermissions(['geolocation'], { origin });
  // The map starts at the rough place (the Panorama button opens at its centre).
  await context.addInitScript(([lat, lon]) => { if (!localStorage.getItem('terra:camera')) localStorage.setItem('terra:camera', JSON.stringify({ center: [lon, lat], zoom: 12 })); }, ROUGH);
  // A phone held upright, facing east, 3° up; its camera a drawn canvas.
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement('canvas'); c.width = 1200; c.height = 900;
      const g = c.getContext('2d'), paint = () => { g.fillStyle = '#ff0000'; g.fillRect(0, 0, 1200, 450); g.fillStyle = '#0000ff'; g.fillRect(0, 450, 1200, 450); };
      paint(); setInterval(paint, 40); return c.captureStream(25);
    };
    navigator.mediaDevices.enumerateDevices = async () => [];
    DeviceOrientationEvent.requestPermission = DeviceMotionEvent.requestPermission = async () => 'granted';
    setInterval(() => { if (window.phoneMoves) dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: window.phoneAlpha ?? 262, beta: window.phoneBeta ?? 93, gamma: 0, absolute: true })); }, 40);
  });
  const rows = Buffer.from(JSON.stringify(PEAKS.map(p => [p.id, p.name, p.lat, p.lon, p.elevation, 'PK', 'O']))), checksum = crypto.createHash('sha256').update(rows).digest('hex');
  // For the search only: a locality on Charlie's near slope, one behind Bravo.
  const spots = [['Prato Fiorito', 118, 7200], ['Valle Scura', 100, 22600]].map(([name, az, d], i) => [i + 101, name, ...destination(...TRUE, az, d), null, 'LOC', 'O']);
  const spotRows = Buffer.from(JSON.stringify(spots)), spotSum = crypto.createHash('sha256').update(spotRows).digest('hex');
  let grass;
  await context.route('**/*', async route => {
    const url = new URL(route.request().url()), pathname = url.pathname;
    if (url.origin === origin) {
      if (pathname.includes('/terrain-names/localities/')) return route.fulfill(pathname.endsWith('/index.json') ? { json: { version: 2, tileDegrees: 10, tiles: { '13-19': { count: spots.length, sha256: spotSum } } } } : { contentType: 'application/json', body: spotRows });
      if (pathname.includes('/terrain-names/')) {
        if (pathname.endsWith('/index.json')) return route.fulfill({ json: { version: 2, tileDegrees: 10, tiles: pathname.endsWith('/terrain-names/index.json') ? { '13-19': { count: PEAKS.length, sha256: checksum } } : {} } });
        return route.fulfill({ contentType: 'application/json', body: rows });
      }
      return route.continue();
    }
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (url.hostname === 'terra-tiles.marco-lombardi.workers.dev') {
      if (pathname === '/tilejson') return route.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/planet/photo_test/{z}/{x}/{y}.pbf'] }, headers: cors });
      return route.fulfill({ contentType: 'application/x-protobuf', body: fixture.vectorTile, headers: cors });
    }
    if (url.hostname === 'tiles.mapterhorn.com') {
      const [z, x, y] = pathname.slice(1).replace(/\.\w+$/, '').split('/').map(Number);
      return route.fulfill({ contentType: 'image/png', body: tile(z, x, y), headers: cors });
    }
    if (url.hostname === 'planetarycomputer.microsoft.com' && grass) return route.fulfill({ contentType: 'image/png', body: grass, headers: cors });
    return route.abort();
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.TERRA_DEBUG) page.on('console', message => console.log(message.type(), message.text()));
  await page.goto(origin + '/terra/');
  await page.waitForFunction(() => !document.querySelector("#open-mountains").disabled).catch(error => { throw new Error(`Terra did not start: ${errors.join("; ") || error.message}`); });
  grass = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = 'rgb(30,30,30)'; g.fillRect(0, 0, 512, 512); return c.toDataURL(); })).split(',')[1], 'base64');
  const jpeg = Buffer.from((await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900;
    const g = c.getContext('2d'), sky = g.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, '#5d8bc7'); sky.addColorStop(1, '#c9d6e0');
    g.fillStyle = sky; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#56624f'; g.fillRect(0, 560, 1200, 340);
    return c.toDataURL('image/jpeg', .9);
  })).split(',')[1], 'base64');
  const photoFile = gps => ({ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: withExif(jpeg, exif({ gps })) });

  // The camera that took the photo: heading 100°, 3° up, level, 26 mm.
  const trueCamera = await page.evaluate(async () => {
    const { photoRotation } = await import('/js/photometa.js');
    const down = [0, -Math.cos(3 * Math.PI / 180), -Math.sin(3 * Math.PI / 180)];
    return { rotation: photoRotation(100, down), focal: 26 / Math.hypot(36, 24) * Math.hypot(1200, 900) / 1200 };
  });
  // Where a summit lies in the photo (canvas pixels, for the current layout).
  const truePixel = (peak, state) => page.evaluate(async ({ peak, camera, place, eye, screen }) => {
    const { landmarkDirection, picturePoint } = await import('/js/resection.js');
    const u = picturePoint(camera.rotation, camera.focal, landmarkDirection(place, eye, [peak.lat, peak.lon, peak.elevation]));
    return [screen.cx + u[0] * screen.scale, screen.cy + u[1] * screen.scale];
  }, { peak, camera: trueCamera, place: TRUE, eye: heightAt(...TRUE) + 2, screen: state.screen });
  // A photo picked from Options › Outline a photo… (on the map).
  const pickPhoto = async gps => {
    await page.click('#open-settings');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#outline-photo')]);
    await chooser.setFiles(photoFile(gps));
    await page.waitForSelector('.photo-sheet:not([hidden])');
    assert.equal(await page.locator('#settings-dialog').isHidden(), true, 'Options closed');
  };
  let canvasBox;
  // The photo's state (the viewer keeps a test hook on its dialog).
  await page.evaluate(() => { window.terraPhotoState = () => document.querySelector('#mountain-dialog').photoState?.(); });
  const state = () => page.evaluate(() => window.terraPhotoState() ?? undefined);
  // (A drag counts from where it is more than a tap, 8 px away here; the finger
  // rests before it is lifted.)
  const drag = async (from, to, steps = 12) => {
    await page.mouse.move(canvasBox.x + from[0], canvasBox.y + from[1]); await page.mouse.down(); await page.mouse.move(canvasBox.x + from[0] + 8, canvasBox.y + from[1]);
    await page.mouse.move(canvasBox.x + to[0] + 8, canvasBox.y + to[1], { steps }); await page.waitForTimeout(120); await page.mouse.up();
  };
  const dotOf = async name => { const s = await state(), dot = s.dots.find(d => d.name === name); assert.ok(dot, `${name}'s dot is drawn (${s.dots.map(d => d.name)})`); return [dot.x, dot.y]; };
  const tapAt = async ([x, y]) => { await page.waitForTimeout(350); await page.mouse.click(canvasBox.x + x, canvasBox.y + y); };
  const settled = () => page.waitForFunction(() => { const s = window.terraPhotoState(); return s && !s.rebuilding && s.labels > 0 && s.dots.length > 0; }, null, { timeout: 45000 });
  const pin = async name => {
    const s = await state(), dot = s.dots.find(d => d.name === name);
    if (!dot && process.env.TERRA_DEBUG) console.log(JSON.stringify({ name, pins: s.pins.map(p => [p.name, p.u]), place: s.place, focal: s.focal, fit: s.fit, labels: s.labels, screen: s.screen, want: await truePixel(PEAKS.find(p => p.name === name), s) }));
    assert.ok(dot, `${name}'s dot is drawn (${s.dots.map(d => d.name)})`);
    await drag([dot.x, dot.y], await truePixel(PEAKS.find(p => p.name === name), s));
  };

  // Exact place: turned onto Alpha, fixed there, then sized and tilted onto Bravo.
  const lineUp = async () => {
    await pin('Alpha'); await tapAt(await dotOf('Alpha')); assert.deepEqual((await state()).pins.map(p => p.name), ['Alpha']);
    await pin('Bravo');
  };
  const closed = () => page.waitForFunction(() => !window.terraPhotoState());

  // --- 1. No location: from the panorama 1.5 km away, found by three pins.
  await pickPhoto(null);
  assert.equal(await page.locator('#mountain-canvas').getAttribute('data-place'), null, 'no panorama before the place is chosen');
  canvasBox = await page.locator('#mountain-canvas').boundingBox();
  const sheet = await page.locator('.photo-sheet').textContent();
  assert.match(sheet, /No location/); assert.doesNotMatch(sheet, /Where the photo says/);
  assert.equal(await page.locator('.photo-exact input').isChecked(), false, 'a rough place is approximate');
  await page.click('.photo-sheet [data-act="go"]');
  await page.waitForFunction(() => window.terraPhotoState()?.stage === 'align');
  let s = await state();
  assert.ok(s.focalKnown, 'lens from the photo');
  const opened = s.place;
  assert.ok(terrainFeaturePosition(opened, ...ROUGH).distance < 30, `starts from the map's centre (${Math.round(terrainFeaturePosition(opened, ...ROUGH).distance)} m off)`);
  assert.ok(terrainFeaturePosition(s.place, ...TRUE).distance > 1000, `starts ${Math.round(terrainFeaturePosition(s.place, ...TRUE).distance)} m away`);
  // No heading: the outline faces north. Turn it east by dragging left.
  for (let i = 0; i < 3; i++) await drag([800, 300], [400, 300], 8);
  // Dragging keeps the outline's horizon level, even on long and slanted drags.
  await drag([300, 450], [900, 150], 10); await drag([900, 150], [300, 450], 10);
  const roll = V => Math.atan2(V[2], V[5]) * 180 / Math.PI;
  assert.ok(Math.abs(roll((await state()).rotation)) < .05, `roll ${roll((await state()).rotation)} after dragging`);
  await settled();
  for (const name of ['Alpha', 'Bravo', 'Charlie']) await pin(name);
  s = await state();
  assert.equal(s.pins.length, 3);
  await page.waitForFunction(() => { const s = window.terraPhotoState(); return s.rounds > 0 && !s.rebuilding; }, null, { timeout: 240000 });
  await settled();
  s = await state();
  const off = terrainFeaturePosition(s.place, ...TRUE).distance;
  assert.ok(off < 150, `found ${Math.round(off)} m from where the photo was taken (fit ${JSON.stringify({ rms: s.fit?.rms, uncertainty: s.fit?.uncertainty })})`);
  assert.ok(terrainFeaturePosition(s.built, ...s.place).distance < 40, 'the view was built at the place found');
  assert.match(await page.locator('.photo-status').textContent(), /place/);
  // Changed: leaving asks first.
  await page.click('#mountain-close'); assert.ok(await page.locator('.photo-confirm[aria-label^=Leave]').isVisible());
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'confirm.png') });
  await page.click('[data-confirm="stay"]'); assert.ok(await page.locator('.photo-confirm[aria-label^=Leave]').isHidden()); assert.equal((await state()).pins.length, 3);
  await page.keyboard.press('Escape'); assert.ok(await page.locator('.photo-confirm[aria-label^=Leave]').isVisible()); await page.click('[data-confirm="leave"]');
  assert.equal(await state(), undefined);
  assert.equal(await page.locator('#mountain-dialog').isHidden(), true, 'back on the map');

  // --- 2. With location and heading: exact; two pins fix the camera.
  await pickPhoto([...TRUE, 97]);
  assert.match(await page.locator('.photo-sheet').textContent(), /Where the photo says/);
  assert.equal(await page.locator('.photo-exact input').isChecked(), true);
  await page.click('.photo-sheet [data-act="go"]');
  await settled();
  s = await state();
  const same = (a, b, what) => { near(a.focal, b.focal, 1e-9, `${what}: size`); a.rotation.forEach((v, i) => near(v, b.rotation[i], 1e-9, `${what}: direction`)); };
  // Looking closer (wheel, or two fingers) leaves the outline where it is on the photo.
  await page.mouse.move(canvasBox.x + 420, canvasBox.y + 200); await page.mouse.wheel(0, -900);
  await page.waitForFunction(() => window.terraPhotoState().zoom > 2); same(await state(), s, 'wheel');
  await page.mouse.dblclick(canvasBox.x + 420, canvasBox.y + 200); await page.waitForFunction(() => window.terraPhotoState().zoom === 1); same(await state(), s, 'double tap'); assert.equal((await state()).dirty, false);
  const touch = await context.newCDPSession(page), finger = (type, ...points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x: canvasBox.x + x, y: canvasBox.y + y, id })) });
  await finger('touchStart', [450, 300]); await finger('touchMove', [462, 300]); await finger('touchStart', [462, 300], [560, 300]);
  for (let i = 1; i <= 8; i++) await finger('touchMove', [462 - 15 * i, 300], [560 + 15 * i, 300 + 5 * i]);
  // One finger is lifted; the other still slides: nothing jumps or turns.
  await finger('touchEnd', [342, 300]); const pinched = await state(); assert.ok(pinched.zoom > 1.8, `zoom ${pinched.zoom}`);
  await finger('touchMove', [380, 340]); await finger('touchEnd'); const after = await state();
  same(after, s, 'pinch'); assert.deepEqual(after.screen, pinched.screen); assert.equal(after.undo, 0);
  // Zoomed in, one finger turns the outline; a slip as it is lifted does not count.
  await finger('touchStart', [500, 300]); await finger('touchMove', [510, 300]); await finger('touchMove', [560, 310]); await page.waitForTimeout(150); const placed = await state();
  await finger('touchMove', [566, 314]); await finger('touchEnd'); same(await state(), placed, 'slip'); assert.equal((await state()).undo, 1);
  await page.click('.photo-panel [data-act="undo"]'); same(await state(), s, 'undone'); assert.ok(await page.locator('.photo-panel [data-act="undo"]').isDisabled());
  await tapAt([500, 200]); await page.mouse.click(canvasBox.x + 500, canvasBox.y + 200); await page.waitForFunction(() => window.terraPhotoState().zoom === 1);
  // Any point of the outline can be fixed, and freed.
  const middle = (await state()).line.filter(p => p[0] > 300 && p[0] < 700).sort((a, b) => Math.abs(a[0] - 640) - Math.abs(b[0] - 640))[0];
  await tapAt(middle); let fixed = await state(); assert.equal(fixed.pins.length, 1); same(fixed, s, 'fixing moves nothing');
  await drag([420, 300], [400, 250]); let swung = await state(); assert.ok(Math.abs(roll(swung.rotation)) > 1, 'tilted'); assert.ok(Math.abs(swung.focal / s.focal - 1) > .02, 'sized'); assert.deepEqual(swung.pins[0].u, fixed.pins[0].u);
  if (process.env.SHOTS) { await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(process.env.SHOTS, 'pivot.png') }); await page.setViewportSize({ width: 1000, height: 800 }); await page.waitForTimeout(300); }
  await tapAt([swung.screen.cx + swung.pins[0].u[0] * swung.screen.scale, swung.screen.cy + swung.pins[0].u[1] * swung.screen.scale]); assert.equal((await state()).pins.length, 0, 'freed');
  await page.click('.photo-panel [data-act="reset"]'); near((await state()).focal, s.focal, 1e-9); near(roll((await state()).rotation), roll(s.rotation), 1e-6);
  assert.ok(terrainFeaturePosition(s.built, ...TRUE).distance < 5, 'built where the photo says');
  await lineUp();
  s = await state();
  const charlie = PEAKS.find(p => p.name === 'Charlie'), seen = s.dots.find(d => d.name === 'Charlie'), want = await truePixel(charlie, s);
  assert.ok(seen && Math.hypot(seen.x - want[0], seen.y - want[1]) < 6, `Charlie ${seen && Math.hypot(seen.x - want[0], seen.y - want[1]).toFixed(1)} px from its place`);
  assert.ok(terrainFeaturePosition(s.place, ...TRUE).distance < 1, 'an exact place stays');

  // --- 3. Saved: the photo's own size, as a JPEG.
  const download = page.waitForEvent('download');
  await page.click('.photo-save'); await closed();
  assert.equal(await page.locator('#mountain-dialog').isHidden(), true, 'saved: back on the map'); await page.getByText('Image saved in your downloads').waitFor();
  const saved = await fs.readFile(await (await download).path());
  assert.deepEqual(jpegSize(saved), [1200, 900]);
  // Its metadata: the photo's own place (taken as exact), the terrain
  // model's eye elevation (the photo had none), the direction the outline
  // gives (true north, the camera's 100° rather than the photo's 97°), the
  // original time and lens, and a note of what Terra found.
  const m = readPhotoMeta(saved);
  near(m.gps.lat, TRUE[0], 1e-6); near(m.gps.lon, TRUE[1], 1e-6); assert.equal(m.orientation, 1);
  assert.ok(Math.abs(m.gps.altitude - (heightAt(...TRUE) + 2)) < 5, `altitude ${m.gps.altitude}`);
  assert.equal(m.gps.headingRef, 'T'); assert.ok(Math.abs(m.gps.heading - 100) < .3, `heading ${m.gps.heading}`);
  assert.equal(m.taken.local, '2026-08-14T11:29:58'); assert.equal(m.focal35, 26);
  assert.match(saved.toString('latin1'), /Terra outline: view 100\.\d deg from true north, 3\.\d deg up, roll -?0\.\d deg; ground \d+ m \(terrain model\); place from the photo; phone compass 97\.0 deg true\./);

  // --- 4. Names one by one.
  const saveNow = async () => {
    const wait = page.waitForEvent('download'); await page.click('.photo-save');
    const file = await wait; return { name: file.suggestedFilename(), bytes: await fs.readFile(await file.path()) };
  };
  const drawn = async () => Object.fromEntries((await state()).dots.map(d => [d.name, d.named ? 'name' : 'dot']));
  const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await pickPhoto([...TRUE, 97]); await page.click('.photo-sheet [data-act="go"]'); await settled(); await lineUp();
  await page.click('.photo-panel [data-stage="view"]'); await frames();
  const before = await drawn();
  assert.equal(before.Alpha, 'name'); assert.equal(before.Bravo, 'name');
  const placeBefore = (await state()).rotation;
  await tapAt(await dotOf('Alpha')); await frames();
  assert.equal((await drawn()).Alpha, 'dot'); assert.equal((await drawn()).Bravo, 'name');
  assert.deepEqual((await state()).rotation, placeBefore, 'a tap does not turn the outline');
  await tapAt(await dotOf('Alpha')); await frames(); assert.equal((await drawn()).Alpha, 'name');
  await tapAt(await dotOf('Alpha')); await frames(); assert.equal((await drawn()).Alpha, 'dot');
  await page.click('.photo-panel [data-act="choose"]');
  const listed = await page.locator('.photo-row:not(.all) b').allTextContents();
  assert.ok(listed.indexOf('Alpha') < listed.indexOf('Bravo') && listed.indexOf('Bravo') < listed.indexOf('Charlie'), `from left to right (${listed})`);
  const row = name => page.locator('.photo-row', { has: page.locator('b', { hasText: name }) });
  assert.equal(await row('Alpha').locator('[data-mode="off"]').getAttribute('aria-pressed'), 'true');
  await row('Bravo').locator('[data-mode="off"]').click(); await frames();
  assert.equal((await drawn()).Bravo, 'dot');
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'names.png') });
  await page.locator('.photo-row.all [data-mode="off"]').click(); await frames();
  const names = async () => Object.entries(await drawn()).filter(e => e[1] === 'name').map(e => e[0]);
  assert.deepEqual(await names(), []);
  await row('Charlie').locator('[data-mode="name"]').click(); await frames();
  assert.deepEqual(await names(), ['Charlie']);
  await row('Charlie').locator('[data-mode="off"]').click();
  await page.click('.photo-panel [data-act="outline"]'); await frames();
  // A share sheet refused (the tap too long ago) asks for a new tap; one that never
  // tells it was closed does not block Save.
  await page.evaluate(() => { window.shares = []; navigator.canShare = () => true; navigator.share = async () => { window.shares.push(1); if (window.shares.length === 1) throw new DOMException('', 'NotAllowedError'); if (window.shares.length === 2) return new Promise(() => {}); throw new DOMException('', 'InvalidStateError'); }; });
  await page.click('.photo-save'); await page.click('[data-ready="yes"]'); await page.waitForFunction(() => window.shares.length === 2); assert.ok(await state(), 'still open');
  const plain = await saveNow();
  assert.equal(plain.name, 'IMG_0001.jpg', 'nothing drawn: the photo itself');
  assert.ok(Math.abs(readPhotoMeta(plain.bytes).gps.heading - 100) < .3); await closed();
  await page.evaluate(() => { delete navigator.canShare; delete navigator.share; });

  // --- 5. The shutter.
  await page.evaluate(() => { window.phoneMoves = true; });
  await page.click('#open-mountains');
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.labels > 0, null, { timeout: 180000 });
  assert.equal(await page.locator('#pano-shutter').isHidden(), true, 'no shutter without the camera');
  await page.click('#pano-camera');
  await page.waitForSelector('#pano-shutter:not([hidden])', { timeout: 12000 }).catch(async error => {
    throw new Error(`No shutter: ${JSON.stringify(await page.evaluate(() => { const v = document.querySelector('.mountain-scene video'); return { camera: document.querySelector('#mountain-dialog').dataset.camera, message: document.querySelector('#mountain-progress').dataset.message, video: v && [v.videoWidth, v.videoHeight, v.readyState, v.paused] }; }))}; ${error.message.split('\n')[0]}`);
  });
  await page.waitForTimeout(1500);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'camera.png') });
  const bearing = Number((await page.locator('#mountain-bearing').textContent()).match(/(\d+)°/)[1]);
  assert.ok(Math.abs(bearing - 100) < 8, `the phone looks east (${bearing}°)`);
  await page.click('#pano-shutter');
  await settled();
  s = await state();
  assert.equal(s.shot, true); assert.equal(s.stage, 'align'); assert.deepEqual(s.size, [1200, 900]);
  const look = V => [(Math.atan2(V[6], V[7]) / RAD + 360) % 360, Math.asin(V[8]) / RAD];
  near(look(s.rotation)[0], bearing, .6, 'heading'); near(look(s.rotation)[1], 3, .5, 'tilt');
  assert.equal(await page.locator('#mountain-dialog').getAttribute('data-camera'), 'off', 'the camera rests');
  await drag([500, 300], [560, 300]);
  const turned = (look((await state()).rotation)[0] - look(s.rotation)[0] + 540) % 360 - 180;
  assert.ok(turned < -1 && turned > -15, `dragging right turns the outline (${turned}°)`);
  await page.click('.photo-panel [data-stage="view"]'); await frames();
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'shot.png') });
  const now = await state(), shotFile = await saveNow(), sm = readPhotoMeta(shotFile.bytes);
  assert.match(shotFile.name, /^terra-\d{4}-\d\d-\d\d-\d{6}-outline\.jpg$/);
  assert.deepEqual(jpegSize(shotFile.bytes), [1200, 900]);
  near(sm.gps.lat, now.place[0], 1e-5); near(sm.gps.lon, now.place[1], 1e-5); near(sm.gps.heading, look(now.rotation)[0], .05);
  assert.ok(Math.abs(sm.taken.ms - Date.now()) < 600000, 'the time it was taken');
  // The frame is upright and uncropped: red above, blue below.
  const colours = await page.evaluate(async data => {
    const image = await createImageBitmap(await (await fetch(data)).blob()), c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
    const g = c.getContext('2d'); g.drawImage(image, 0, 0); return [[5, 5], [5, 890]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data]);
  }, `data:image/jpeg;base64,${shotFile.bytes.toString('base64')}`);
  assert.ok(colours[0][0] > 200 && colours[0][2] < 60 && colours[1][2] > 200 && colours[1][0] < 60, JSON.stringify(colours));
  await page.waitForSelector('#pano-shutter:not([hidden])');
  assert.equal(await state(), undefined);

  // --- 6. The search. Over the camera (the phone looks at 100°) an arrow.
  const pano = name => page.locator('#mountain-canvas').getAttribute(`data-${name}`), hint = () => page.textContent('#search-hint');
  const find = async query => {
    await page.click('#pano-search'); await page.fill('#search-input', query);
    await page.waitForFunction(() => !document.querySelector('#search-hint').textContent.startsWith('Checking'), null, { timeout: 60000 });
    return page.locator('#search-results button b').allTextContents();
  };
  assert.deepEqual(await find('valle'), [], 'a locality behind a summit is not offered');
  assert.equal(await hint(), 'Not visible: no summit, place or hut called “valle” can be seen from here.');
  await page.fill('#search-input', '45.9, 10.8');
  assert.match(await hint(), /^Not visible/, 'nor are coordinates');
  await page.fill('#search-input', 'charlie');
  await page.locator('#search-results button', { hasText: 'Charlie' }).click();
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.guide);
  assert.match(await page.locator('#mountain-progress').getAttribute('data-message'), /^Point the phone toward Charlie\. Follow the red arrow/);
  assert.equal(await page.locator('#pano-card').isHidden(), true, 'no card over the camera');
  assert.ok(Math.abs(Number(await pano('guide'))) < 45, `Charlie is to the right (${await pano('guide')}°)`);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'guide.png') });
  // The phone turns toward it: in view.
  const from = JSON.parse(await pano('place')), aim = terrainFeaturePosition(from, PEAKS[2].lat, PEAKS[2].lon), heading = async () => Number((await page.textContent('#mountain-bearing')).match(/(\d+)°/)[1]);
  const turn = await heading() + 262 - aim.az, lift = Math.atan2(PEAKS[2].elevation - 502, aim.distance) / RAD;
  await page.evaluate(([alpha, beta]) => { window.phoneAlpha = alpha; window.phoneBeta = beta; }, [turn, 90 + lift]);
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.guide === 'acquired', null, { timeout: 10000 }).catch(async () => { throw new Error(`Not acquired: ${await pano('guide')}, ${await page.textContent('#mountain-bearing')}`); });
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'acquired.png') });
  // Looking the other way, the arrow still leads there.
  await page.evaluate(() => { window.phoneAlpha = 60; });
  await page.waitForFunction(() => ![undefined, 'acquired'].includes(document.querySelector('#mountain-canvas').dataset.guide));
  // With the Compass alone too: it stays on, and the arrow leads there.
  await page.click('#pano-camera'); await page.click('#mountain-compass');
  await page.waitForFunction(() => document.querySelector('#mountain-compass').getAttribute('aria-pressed') === 'true');
  assert.deepEqual(await find('prato'), ['Prato Fiorito'], 'a locality without a label');
  await page.press('#search-input', 'Enter');
  await page.waitForFunction(() => document.querySelector('#mountain-canvas').dataset.target === 'terrain:osm:101' && document.querySelector('#mountain-canvas').dataset.guide);
  assert.equal(await page.locator('#mountain-compass').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#pano-card').isHidden(), true);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'compass.png') });
  // Without either the view turns there.
  await page.click('#mountain-compass');
  await find('prato'); await page.press('#search-input', 'Enter'); await frames();
  assert.equal(await pano('guide'), null); assert.equal(await pano('target'), 'terrain:osm:101');
  near(await heading(), terrainFeaturePosition(from, spots[0][2], spots[0][3]).az, 1, 'the view turns to the place');
  assert.match(await page.textContent('#pano-card'), /Prato Fiorito.*Locality/);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'target.png') });
  await page.click('#pano-card .close');
  assert.equal(await pano('target'), null, 'closing the card ends the highlight');
  await page.click('#mountain-close');
  assert.equal(await page.locator('#mountain-dialog').isHidden(), true);

  // --- 7. A trip's photo.
  await page.evaluate(([lat, lon, start]) => { window.phoneMoves = false; localStorage.setItem('terra:log', JSON.stringify([0, 20, 40].map(m => [start + m * 60000, lon + m * 1e-4, lat, 8, start, 0]))); }, [...TRUE, Date.UTC(2026, 7, 14, 9, 10)]);
  // As Safari: a Blob read from the store cannot be written again (here: none at all).
  await context.addInitScript(() => { const put = window.realPut = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (value, ...key) { if (value.thumb instanceof Blob) throw new DOMException('Error preparing Blob/File data', 'UnknownError'); return put.call(this, value, ...key); }; });
  const openTripPhoto = async () => {
    await page.reload(); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled);
    await page.evaluate(() => { window.terraPhotoState = () => document.querySelector('#mountain-dialog').photoState?.(); });
    await page.click('#open-track'); await page.locator('#log-list .log-trip').first().click(); await page.waitForSelector('#trip-photos:not([hidden])');
  };
  await openTripPhoto(); await page.setInputFiles('#trip-photo-file', photoFile([...TRUE, 100]));
  const pressed = () => page.getAttribute('#photo-view-outline', 'aria-pressed');
  // Framed once the photo has an outline, shown or not.
  const framed = () => page.evaluate(() => getComputedStyle(document.querySelector('#photo-view-outline')).boxShadow !== 'none');
  const painted = () => page.evaluate(() => { const c = document.querySelector('#photo-view-overlay'); if (!c.width) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 100) n++; return n; });
  const drawnOver = on => page.waitForFunction(on => { const c = document.querySelector('#photo-view-overlay'); return on ? c.width > 0 : c.width === 0; }, on);
  await page.locator('#trip-photo-strip button').first().click(); assert.equal(await pressed(), 'false'); assert.equal(await framed(), false);
  await page.click('#photo-view-outline'); await page.waitForSelector('.photo-sheet:not([hidden])'); await page.click('.photo-sheet [data-act="go"]');
  // Until the names have come, their tab breathes and there is nothing to save yet.
  const early = await page.evaluate(() => { const s = window.terraPhotoState(); return { labels: s.labels, busy: document.querySelector('.photo-panel [data-stage="view"]').getAttribute('aria-busy'), save: document.querySelector('.photo-save').disabled }; });
  if (!early.labels) assert.deepEqual(early, { labels: 0, busy: 'true', save: true }); await settled(); await page.waitForSelector('.photo-save:enabled');
  canvasBox = await page.locator('#mountain-canvas').boundingBox();
  await pin('Alpha'); await tapAt(await dotOf('Alpha')); await page.click('.photo-panel [data-stage="view"]'); await page.click('.photo-panel [data-act="choose"]'); await row('Bravo').locator('[data-mode="off"]').click(); await row('Charlie').locator('[data-mode="name"]').click();
  assert.equal(await page.getAttribute('.photo-panel [data-stage="view"]', 'aria-busy'), 'false'); if (process.env.SHOTS) { await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(process.env.SHOTS, 'names-tab.png') }); await page.click('.photo-panel [data-stage="align"]'); await page.waitForTimeout(300); await page.screenshot({ path: path.join(process.env.SHOTS, 'align-tab.png') }); await page.setViewportSize({ width: 1000, height: 800 }); }
  // Closer, a name added by a tap; a save that fails says so, over everything.
  for (const tab of ['align', 'view']) await page.click(`.photo-panel [data-stage="${tab}"]`); await frames(); await page.mouse.move(canvasBox.x + 500, canvasBox.y + 330); await page.mouse.wheel(0, -700); await page.waitForFunction(() => window.terraPhotoState().zoom > 1.9); await frames();
  const named = async () => (await state()).dots.filter(d => d.named).map(d => d.name).sort(), names0 = await named(), more = (await state()).dots.find(d => !d.named);
  if (more) { await tapAt([more.x, more.y]); await frames(); assert.deepEqual(await named(), [...names0, more.name].sort(), 'only that name is added'); }
  await page.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { IDBObjectStore.prototype.put = put; throw new DOMException('no room', 'QuotaExceededError'); }; });
  await page.click('.photo-save'); await page.waitForFunction(() => document.querySelector('#mountain-progress').textContent === 'The outline could not be saved. (no room)');
  assert.ok(await page.evaluate(() => { const r = document.querySelector('#mountain-busy').getBoundingClientRect(), p = document.querySelector('.photo-panel').getBoundingClientRect(); return r.height > 20 && r.bottom < p.top; }), 'the message is seen');
  const left = await state(); await page.click('.photo-save');
  await page.waitForFunction(() => document.querySelector('#photo-view').open && document.querySelector('#mountain-dialog').hidden); assert.equal(await pressed(), 'true'); await drawnOver(true); await frames(); assert.ok(await painted() > 500, `drawn over the photo (${await painted()})`);
  { const r = await page.locator('#photo-view-image').boundingBox(); near(r.width, left.screen.scale, 2, 'same zoom'); near(r.x + r.width / 2, canvasBox.x + left.screen.cx, 2, 'same place across'); near(r.y + r.height / 2, canvasBox.y + left.screen.cy, 2, 'same place down'); }
  { const [file] = await Promise.all([page.waitForEvent('download'), page.click('#photo-view-share')]), bytes = await fs.readFile(await file.path()); assert.match(file.suggestedFilename(), /-outline\.jpg$/); assert.equal(jpegSize(bytes)[0], 1000); if (process.env.SHOTS) await fs.writeFile(path.join(process.env.SHOTS, 'shared.jpg'), bytes); }
  // After a reload: still shown; hidden, it stays hidden.
  await openTripPhoto(); await page.locator('#trip-photo-strip button').first().click(); assert.equal(await pressed(), 'true'); await drawnOver(true); await page.waitForTimeout(300);
  if (process.env.SHOTS) { await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(process.env.SHOTS, 'kept.png') }); await page.click('#photo-view-full'); await page.waitForTimeout(300); await page.screenshot({ path: path.join(process.env.SHOTS, 'kept-full.png') }); await page.click('#photo-view-full'); await page.setViewportSize({ width: 1000, height: 800 }); }
  await page.click('#photo-view-outline'); assert.equal(await pressed(), 'false'); await drawnOver(false); assert.equal(await framed(), true); assert.equal(await page.locator('#photo-view-adjust').isHidden(), true); await page.waitForTimeout(200);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'framed.png') });
  await openTripPhoto(); await page.locator('#trip-photo-strip button').first().click(); assert.equal(await pressed(), 'false'); await page.click('#photo-view-outline'); assert.equal(await pressed(), 'true');
  // Adjusted from where it was left; closed without saving, it stays as kept.
  await page.click('#photo-view-adjust'); await settled(); const resumed = await state();
  assert.equal(resumed.stage, 'align'); left.rotation.forEach((v, i) => near(resumed.rotation[i], v, 1e-9, 'rotation')); near(resumed.focal, left.focal, 1e-9); assert.deepEqual(resumed.pins, left.pins); assert.deepEqual(resumed.chosen, left.chosen);
  await page.click('#mountain-close'); await page.waitForFunction(() => document.querySelector('#photo-view').open); assert.equal(await pressed(), 'true');
  // A photo of before, its thumb a Blob, is saved again and again.
  await page.evaluate(() => new Promise((done, fail) => { const open = indexedDB.open('terra-photos', 1); open.onsuccess = () => { const tx = open.result.transaction('photos', 'readwrite'), store = tx.objectStore('photos'), all = store.getAll(); all.onsuccess = () => { for (const p of all.result) window.realPut.call(store, { ...p, thumb: new Blob([p.thumb], { type: 'image/jpeg' }) }); }; tx.oncomplete = () => { open.result.close(); done(); }; tx.onabort = () => fail(tx.error); }; }));
  await openTripPhoto(); await page.locator('#trip-photo-strip button').first().click();
  assert.ok(await page.evaluate(async () => { const img = document.querySelector('#trip-photo-strip img'); await img.decode(); return img.naturalWidth > 50; }), 'its thumb is shown');
  for (let n = 0; n < 3; n++) {
    await page.click('#photo-view-adjust'); await settled(); await page.waitForSelector('.photo-save:enabled'); await page.click('.photo-panel [data-stage="view"]'); await frames();
    const { x, y } = (await state()).dots[0]; await tapAt([x, y]); const { chosen } = await state(); await page.click('.photo-save');
    await page.waitForFunction(() => document.querySelector('#photo-view').open && document.querySelector('#mountain-dialog').hidden);
    assert.deepEqual(await page.evaluate(() => new Promise(done => { const open = indexedDB.open('terra-photos', 1); open.onsuccess = () => { const all = open.result.transaction('photos').objectStore('photos').getAll(); all.onsuccess = () => { open.result.close(); done(all.result[0].outline.chosen); }; }; })), chosen, `saved ${n + 1} times`);
  }
  await page.click('#photo-view-close');

  assert.deepEqual(errors, []);
  console.log(`terra photo outline: ok (place found ${Math.round(off)} m from the truth, from ${Math.round(terrainFeaturePosition(opened, ...TRUE).distance)} m away)`);
} finally { await browser.close(); server.close(); }

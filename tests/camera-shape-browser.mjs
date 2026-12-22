// The camera frame's shape against the screen, with a fake camera that
// behaves as iOS Safari seemed to (2026-12-22): in portrait, the size asked
// for is taken the other way round (a portrait request brings a landscape
// frame). The camera must learn to ask for the other shape, keep it, and
// use it at once on the next start; in landscape, requests are plain.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { ({ chromium } = await import(name)); break; } catch {}
}
if (!chromium) throw new Error('Install Playwright or set PLAYWRIGHT');
const root = fileURLToPath(new URL('../', import.meta.url));
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/blank.html') { res.setHeader('content-type', 'text/html'); res.end('<!DOCTYPE html><div id="box" style="position:fixed;inset:0"></div>'); return; }
  const file = path.join(root, pathname);
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.setHeader('content-type', ({ '.js': 'text/javascript', '.html': 'text/html' })[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
let browser;
try {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    window.requests = [];
    const portrait = () => matchMedia('(orientation: portrait)').matches;
    // The frame for a request: swapped in portrait, as asked in landscape.
    const shape = ({ width, height }) => {
      let w = width?.ideal || 640, h = height?.ideal || 480;
      if (portrait()) [w, h] = [h, w];
      return [w / 8, h / 8];
    };
    navigator.mediaDevices.enumerateDevices = () => Promise.resolve([{ kind: 'videoinput', deviceId: 'main', label: 'Back Camera', groupId: '' }]);
    navigator.mediaDevices.getUserMedia = async ({ video }) => {
      requests.push({ kind: 'open', asked: video.height.ideal > video.width.ideal ? 'P' : 'L' });
      const c = document.createElement('canvas'); [c.width, c.height] = shape(video);
      const g = c.getContext('2d'), timer = setInterval(() => { g.fillStyle = `hsl(${performance.now() / 10 % 360} 50% 50%)`; g.fillRect(0, 0, c.width, c.height); }, 33);
      const stream = c.captureStream(30), track = stream.getVideoTracks()[0];
      let constraints = { ...video };
      track.getSettings = () => ({ deviceId: 'main', width: c.width, height: c.height });
      track.getConstraints = () => constraints;
      track.applyConstraints = async next => {
        constraints = next; requests.push({ kind: 'apply', asked: next.height.ideal > next.width.ideal ? 'P' : 'L' });
        [c.width, c.height] = shape(next);
      };
      const stop = track.stop.bind(track); track.stop = () => { clearInterval(timer); stop(); };
      return stream;
    };
  });
  const page = await context.newPage();
  page.on('pageerror', error => { throw error; });
  await page.goto(`http://127.0.0.1:${server.address().port}/blank.html`);
  const start = () => page.evaluate(async () => {
    const { PhoneCamera } = await import('/js/phonecamera.js');
    window.camera?.stop();
    const camera = window.camera = new PhoneCamera(document.getElementById('box'), () => {});
    requests.length = 0;
    await camera.start();
    return { width: camera.video.videoWidth, height: camera.video.videoHeight, requests: [...requests], swapped: JSON.parse(localStorage.getItem('imks-camera-lens-v2')).swapped };
  });
  // First start in portrait: the portrait request brings a landscape frame;
  // the landscape request, the portrait one, kept and learnt.
  let r = await start();
  assert.ok(r.height > r.width, `portrait frame ${r.width}×${r.height} ${JSON.stringify(r.requests)}`);
  assert.deepEqual(r.swapped, { portrait: true });
  assert.equal(r.requests.at(-1).asked, 'L');
  // Next start: the landscape request at once, no reshaping.
  r = await start();
  assert.ok(r.height > r.width);
  assert.deepEqual(r.requests, [{ kind: 'open', asked: 'L' }]);
  // Turned to landscape: a landscape frame (plain requests there).
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => camera.video.videoWidth > camera.video.videoHeight, null, { timeout: 5000 });
  await page.waitForTimeout(1500);
  assert.ok(await page.evaluate(() => camera.video.videoWidth > camera.video.videoHeight), 'landscape frame after turning');
  // And back to portrait: portrait again, by the learnt request.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => camera.video.videoHeight > camera.video.videoWidth, null, { timeout: 5000 });
  await page.waitForTimeout(1500);
  assert.ok(await page.evaluate(() => camera.video.videoHeight > camera.video.videoWidth), 'portrait frame after turning back');
  console.log('Camera frame shape: swapped requests learnt in portrait, kept on restart and across turns.');
} finally {
  await browser?.close(); server.close();
}

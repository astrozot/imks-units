// Season temperatures for lake ice offline (js/weather.js
// loadSeasonTemperatures): without a saved season for the place itself,
// the nearest saved one of the same season within 40 km (a saved Terra
// area's) is used; farther ones, or another season's, are not.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let type;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) { try { type = (await import(name))[process.env.TERRAIN_BROWSER || 'chromium']; break; } catch {} }
if (!type) { console.log('Lake ice browser: skipped (no Playwright)'); process.exit(0); }
const root = fileURLToPath(new URL('../', import.meta.url)), server = http.createServer((req, res) => {
  const name = path.join(root, new URL(req.url, 'http://localhost').pathname);
  if (!name.startsWith(root) || !fs.existsSync(name) || fs.statSync(name).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': name.endsWith('.js') ? 'text/javascript' : 'text/html' }); fs.createReadStream(name).pipe(res);
}); await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await type.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/coelum/index.html`);
  const result = await page.evaluate(async () => {
    const { loadSeasonTemperatures, WEATHER_CACHE } = await import('/js/weather.js'), { seasonStart } = await import('/js/lakeice.js');
    const date = Date.UTC(2026, 11, 13), start = seasonStart(date), cache = await caches.open(WEATHER_CACHE);
    const put = (k, v) => cache.put(`https://weather.imks.invalid/v1/${k}`, new Response(JSON.stringify({ format: 1, fetched: Date.now() - 864e5, start, temps: [-3, -4], elevation: 1500, ...v })));
    await put('season-area-a', { lat: 46.70, lon: 12.10 });
    await put('season-area-b', { lat: 46.90, lon: 12.10, temps: [9, 9] });
    await put('season-area-old', { lat: 46.69, lon: 12.08, start: start - 365 * 864e5 });
    const near = await loadSeasonTemperatures([46.69, 12.08], { elevation: 1496, date, offline: true });
    const far = await loadSeasonTemperatures([45.5, 11.0], { elevation: 100, date, offline: true });
    return { near: near && { lat: near.lat, temps: near.temps }, far };
  });
  assert.deepEqual(result.near, { lat: 46.70, temps: [-3, -4] }, `The nearest saved season of the same winter: ${JSON.stringify(result)}`);
  assert.equal(result.far, null, 'None within 40 km: no ice history');
  console.log('Lake ice browser: offline season temperatures from the nearest saved area');
} finally { await browser.close(); server.close(); }

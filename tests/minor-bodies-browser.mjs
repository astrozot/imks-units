// Minor planets beyond the dates of their orbital elements, in the app:
// not drawn in either view, found by the search with the reason, explained
// by their card, and drawn again within the dates.
// node tests/minor-bodies-browser.mjs. PLAYWRIGHT/CHROME as browser.mjs.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { ({ chromium } = await import(name)); break; } catch { /* try next */ }
}
if (!chromium) { console.log('Skipped: Playwright is not installed'); process.exit(0); }
const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://localhost:${server.address().port}/coelum/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 }, locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block' });
  await context.route('https://**', route => route.abort());
  // Ceres below the horizon is not drawn either: the times are when it is up
  const { skyFrame } = await import('../js/coelum.js');
  const place = [45.4642, 9.19, 120], up = (name, day) => {
    for (let h = 0; h < 24; h++) {
      const t = Date.parse(`${day}T00:00:00Z`) / 1000 + h * 3600, f = skyFrame(t, place), o = f.bodies.find(b => b.name === name);
      if (o.alt > 25 && f.bodies[0].alt < -12) return new Date(t * 1000);
    }
    throw new Error(`${name} is not up at night on ${day}`);
  };
  const night = (name, year) => { for (let m = 0; m < 12; m++) try { return up(name, `${year}-${String(m + 1).padStart(2, '0')}-15`); } catch { /* next month */ } throw new Error(`${name} ${year}`); };
  for (const [name, near, far, years] of [['Ceres', 2027, 1990, '2016–2040'], ['Ceres', 2027, 2060, '2016–2040'], ['Vesta', 2026, 2055, '2016–2040']]) {
    const open = async (date, mode) => {
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.clock.setFixedTime(date);
      await page.addInitScript(([place]) => {
        window.drawnTexts = [];
        const fillText = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) { window.drawnTexts.push(String(text)); return fillText.call(this, text, ...rest); };
        localStorage.setItem('imks.coelum.language', 'en');
        localStorage.setItem('imks.coelumPlace', JSON.stringify({ name: 'Milan', lat: place[0], lon: place[1], elevation: place[2] }));
      }, [place]);
      await page.goto(url); await page.waitForSelector('.coelum-full');
      if (await page.locator('.coelum-placepanel').isVisible()) await page.locator('.coelum-placepanel [data-action="close-panel"]').click();
      await page.evaluate(m => document.querySelector(`[data-view="${m}"]`)?.click(), mode);
      return { page, errors };
    };
    const find = async (page) => {
      const input = page.locator('.coelum-search input');
      await input.fill(name);
      const row = page.locator('[role="option"]').filter({ hasText: name }).first();
      await row.waitFor();
      const label = await row.getAttribute('aria-label');
      await input.press('Enter');
      return label;
    };
    // its label among all the texts drawn since the page opened
    const drawn = page => page.evaluate(n => window.drawnTexts.some(text => text.includes(n)) || [...document.querySelectorAll('.coelum-full text')].some(t => t.textContent.includes(n)), name);
    for (const mode of ['chart', 'sky']) {
      const a = await open(night(name, far), mode);
      const label = await find(a.page);
      assert.match(label, new RegExp(`Not displayed: orbital elements for ${years}`), `${name} ${far} ${mode}: ${label}`);
      await a.page.waitForFunction(n => document.querySelector('.coelum-detail')?.textContent.includes(n), name);
      const card = await a.page.locator('.coelum-detail').textContent();
      assert.match(card, new RegExp(`Orbital elements for ${years}: not shown at this date`), `${name} ${far} ${mode}: ${card.slice(0, 300)}`);
      await a.page.waitForTimeout(1200);
      assert.equal(await drawn(a.page), false, `${name} is not labelled in ${far}`);
      assert.deepEqual(a.errors, []); await a.page.close();
      const b = await open(night(name, near), mode), within = await find(b.page);
      assert.doesNotMatch(within, /orbital elements/, within);
      await b.page.waitForFunction(n => document.querySelector('.coelum-detail')?.textContent.includes(n), name);
      assert.doesNotMatch(await b.page.locator('.coelum-detail').textContent(), /not shown at this date/);
      await b.page.waitForTimeout(1200); // the flight to it
      assert.equal(await drawn(b.page), true, `${name} is labelled in ${near}, ${mode}`);
      assert.deepEqual(b.errors, []); await b.page.close();
    }
  }
  console.log('Minor bodies beyond their dates: search, card and drawing passed');
} finally { await browser.close(); server.close(); }

// Calendar and ΔT settings: node tests/coelum-calendar-browser.mjs.
// PLAYWRIGHT/CHROME as browser.mjs; BROWSER=webkit and BROWSER_EXECUTABLE
// select another engine. The historical calendar dates days before
// 15 October 1582 in the Julian calendar; the ΔT shift moves the modelled
// Earth rotation by multiples of its uncertainty and is shown on the status.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeMode } from './timezone-controls.mjs';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { browserType = (await import(name))[process.env.BROWSER || 'chromium']; break; } catch { /* try next */ }
}
if (!browserType) { console.log('Skipped: Playwright is not installed'); process.exit(0); }
const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const filename = path.join(root, new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!filename.startsWith(root) || !fs.existsSync(filename)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(filename)] || 'application/octet-stream' });
  fs.createReadStream(filename).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://localhost:${server.address().port}/coelum/`;
let browser;
try {
  const executable = process.env.BROWSER_EXECUTABLE || (process.env.BROWSER !== 'webkit' && process.env.CHROME);
  browser = await browserType.launch(executable ? { executablePath: executable } : {});
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'Europe/Rome', serviceWorkers: 'block', hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => localStorage.setItem('imks.coelum.language', 'en'));
  await context.clock.setFixedTime(new Date('2026-11-22T12:34:56Z'));
  await context.route('https://celestrak.org/**', route => route.fulfill({ json: [] }));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url); await page.waitForSelector('.coelum-full');
  const instant = async () => Number(await page.locator('.coelum-full').getAttribute('data-time'));
  const openSettings = async () => {
    await page.evaluate(() => document.querySelector('[data-action="configure-layers"]').click());
    await page.evaluate(() => { const d = document.querySelector('[data-settings-section="calendar"]'); d.open = true; d.dispatchEvent(new Event('toggle')); });
  };
  const closeSettings = () => page.evaluate(() => document.querySelector('[id$="-layers"] [data-action="close-panel"]').click());
  const openTime = async () => { if (!await page.locator('[data-time-input]').isVisible()) await page.click('[data-action="time"]'); };
  const typeDate = async (value) => {
    await openTime();
    const input = page.locator('[data-time-input]');
    if (await input.evaluate(el => el.readOnly)) await page.click('[data-time-date-mode]');
    await input.fill(value); await input.dispatchEvent('change');
    return input;
  };

  // Proleptic Gregorian by default: a Julian-only leap day is invalid
  await openTime();
  await setTimeMode(page, 'utc');
  let input = await typeDate('1500-02-29 12:00:00');
  assert.equal(await input.evaluate(el => el.checkValidity()), false, 'No 29 February 1500 in the Gregorian calendar');
  input = await typeDate('1500-03-10 12:00:00');
  const gregorian = await instant();
  assert.equal(gregorian, Date.UTC(1500, 2, 10, 12) / 1000);

  // The historical calendar renames the same day, ten days earlier: Julian 29 February 1500
  await openSettings();
  await page.selectOption('[data-calendar]', 'historical');
  assert.equal(await instant(), gregorian, 'Changing the calendar keeps the instant');
  assert.match(await page.locator('[data-delta-t-note]').textContent(), /^At the chart’s date ΔT is .+ ± .+\.$/);
  await closeSettings();
  await openTime();
  assert.equal(await page.locator('[data-time-input]').inputValue(), '1500-02-29 12:00:00');
  assert.match(await page.locator('[data-action="time"]').getAttribute('aria-label'), /\(Julian calendar\)$/);
  input = await typeDate('1500-03-01 12:00:00');
  assert.equal(await instant(), gregorian + 86400);
  input = await typeDate('1500-02-29 12:00:00');
  assert.equal(await input.evaluate(el => el.checkValidity()), true, 'Julian leap day');
  assert.equal(await instant(), gregorian);
  // The ten days dropped by the reform do not exist; its eve and morrow do
  input = await typeDate('1582-10-10 12:00:00');
  assert.equal(await input.evaluate(el => el.checkValidity()), false, 'No 10 October 1582');
  input = await typeDate('1582-10-04 12:00:00');
  const eve = await instant();
  input = await typeDate('1582-10-15 12:00:00');
  assert.equal(await instant() - eve, 86400, 'Thursday 4 October was followed by Friday 15 October 1582');
  assert.doesNotMatch(await page.locator('[data-action="time"]').getAttribute('aria-label'), /Julian/);
  // The wheels count February 1500 with 29 days
  input = await typeDate('1500-02-10 12:00:00');
  await input.press('Enter');
  assert.equal(await input.evaluate(el => el.readOnly), true);
  await input.click();
  const wheels = page.locator('[data-time-wheels]');
  assert.equal(await wheels.isVisible(), true);
  assert.equal(await wheels.locator('[data-date-wheel="day"] [data-wheel-value]').count(), 29);
  assert.match(await wheels.locator('[data-wheel-calendar]').textContent(), /Julian calendar before 15 October 1582/);
  await wheels.locator('[data-wheel-close]').click();

  // ΔT shifted by one standard uncertainty: the same instant of universal
  // time, with the Moon and the planets moved, and the events shifted
  input = await typeDate('-0500-06-21 04:00:00');
  const ancient = await instant(), condition = page.locator('.coelum-condition');
  assert.doesNotMatch(await condition.textContent(), /ΔT/);
  const sky = () => page.evaluate(async () => {
    const astro = await import('/js/astro.js');
    return { deltaT: astro.deltaT(-500), sigma: astro.deltaTError(-500) };
  });
  const events = () => page.locator('.coelum-events').innerText();
  const model = await sky(), modelEvents = await events();
  await openSettings();
  await page.selectOption('[data-delta-t]', '1');
  assert.match(await page.locator('[data-delta-t-note]').textContent(), /; in use, \+σ: /);
  await closeSettings();
  assert.equal(await instant(), ancient);
  assert.match(await condition.textContent(), / · ΔT \+σ$/);
  const shifted = await sky();
  assert.ok(Math.abs(shifted.deltaT - model.deltaT - model.sigma) < 1e-6, 'The page computes with ΔT + σ');
  await openTime();
  assert.notEqual(await events(), modelEvents, 'The events of the day move with ΔT');

  // Both settings persist, and Reset all restores the defaults
  await page.reload(); await page.waitForSelector('.coelum-full');
  assert.match(await condition.textContent(), / · ΔT \+σ$/);
  await openSettings();
  assert.equal(await page.locator('[data-calendar]').inputValue(), 'historical');
  assert.equal(await page.locator('[data-delta-t]').inputValue(), '1');
  await page.click('[data-action="reset-configuration"]');
  assert.equal(await page.locator('[data-calendar]').inputValue(), 'gregorian');
  assert.equal(await page.locator('[data-delta-t]').inputValue(), '0');
  assert.doesNotMatch(await condition.textContent(), /ΔT/);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('Calendar and ΔT settings passed: Julian dates before the reform, the dropped days, leap days, wheels, ΔT shift on the status, persistence and reset');
} finally {
  await browser?.close();
  server.close();
}
